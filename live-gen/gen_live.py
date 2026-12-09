#!/usr/bin/env python3
# 赤兔 · 实时值班表数据生成器。每轮算一份 live.json，只认一手信号：
#   东京 7 槽 —— 同一框面的工作状态、Claude 进程和对应会话的真实产出。
#   老板电脑 CO/WO —— pc3src 快照 outbox 的 status 文件：START 无 END，且该任务
#   status/result/err 三件文件的最新 mtime（最后动静）在 30 分钟内＝在干（长任务
#   中途有动静就不翻空闲）；三件 mtime 都取不到时回退按 START 时刻计时；
#   WorkBuddy 席位 wb1..wb8 —— 同一份 outbox 里 WO 线的在跑单（同一口径），按开始先后占席，其余空闲；
#   老板电脑 ZZ —— pc3src 快照 launches 的 launch-info（codex-started 无 codex-ended 且 30 分钟内＝在干）；
#   本机助理线 —— ~/dispatch-clockstamp/input/local-lines/*.json（每文件一线，席位由
#   数据动态生成）：未 done 且心跳在 10 分钟内＝在干。写入工具 tools/local-line-status.py。
#   小叶线 —— 传话通道台账 ~/.nats/inbox-ledger.jsonl 里大哥（ye-muse）的接单回执与
#   报告：已接/已收且未见他的 -done 完工报告＝在办，按接单先后占小叶 Codex#1..#6；
#   他的 ack「已完」是接单时同秒发的、不算完工（2026-12-05 实测钉死，见 scan_ye_tasks）。
#   嘉豪线 —— SSH 探针逐轮现读嘉豪机监工 outbox 的 status 文件（START 无 END＝在干、
#   END＝完工，口径与小叶井一致，见 scan_jh_tasks）；探针全失败整组报未知，不编空闲。
import json, os, re, subprocess, sys, hashlib
from datetime import datetime, timezone, timedelta

from local_bridge_health import receipts

CST = timezone(timedelta(hours=8))
HERE = os.path.dirname(os.path.abspath(__file__))
# The bridge must retain task-artifacts.json and process-details.json at the
# root of the extracted current snapshot, beside outbox/ and launches/.
PC3 = os.path.expanduser(os.environ.get("CHITU_PC3_CURRENT", "~/dispatch-clockstamp/input/pc3src/current"))
LOCAL_BRIDGE_LOG = os.path.expanduser(os.environ.get(
    "CHITU_LOCAL_BRIDGE_LOG", "~/dispatch-clockstamp/bridge-run.log"
))
BRIDGE_FRESH = 600
LOCAL_LINES_DIR = os.path.expanduser("~/dispatch-clockstamp/input/local-lines")
SSH = ["ssh", "-i", "/home/hatch/.ssh/id_ed25519", "-o", "IdentitiesOnly=yes",
       "-o", "UserKnownHostsFile=/home/hatch/.ssh/known_hosts",
       "-o", "ProxyCommand=python3 /home/hatch/workspace/tools/ts_connect.py %h %p",
       "root@100.125.180.82", "python3", "-"]

TOKYO_ORDER = ["work", "work-new", "work3-new", "work4", "work4-new", "work5", "work-temp-ruling"]
TOKYO_LABEL = {"work": "work（主会话）", "work-new": "work-new", "work3-new": "work3-new",
               "work4": "work4", "work4-new": "work4-new", "work5": "work5",
               "work-temp-ruling": "专席（work-temp-ruling）"}
PC_WINDOW = 1800   # PC 任务最后动静在 30 分钟内且无 END＝在干（动静取不到回退按 START 计时）
LOCAL_FRESH = 600  # 本机助理线心跳 10 分钟内且未 done＝在干
YE_LEDGER = os.path.expanduser("~/.nats/inbox-ledger.jsonl")
YE_INBOX = os.path.expanduser("~/.nats/inbox")
# 小叶线在干窗口：在办单最后动静 3 小时内。实测他最长一单（p12e3）跑约 2 小时、
# 中途静默约 112 分钟，窗口须盖住；超窗仍未交 done 报告按空闲，不许无限期挂在干。
YE_WINDOW = 3 * 3600
YE_SEATS = 6
JH_SSH = ["ssh", "-i", "/home/hatch/.ssh/id_ed25519", "-o", "IdentitiesOnly=yes",
          "-o", "UserKnownHostsFile=/home/hatch/.ssh/known_hosts",
          "-o", "ConnectTimeout=15",
          "-o", "ProxyCommand=python3 /home/hatch/workspace/tools/ts_connect.py %h %p",
          "Administrator@100.70.239.118", "python", "-"]
# 嘉豪线在干窗口：与小叶井同口径 3 小时——他监工的长单中途静默（status 只在
# START/END 两头落字），窗口太短会把在跑的长单中途翻空闲；完工只认 END 行，
# 窗口只防死单无限期挂在干。
JH_WINDOW = 3 * 3600
JH_SEATS = 6


def fmt(epoch):
    if epoch is None:
        return None
    return datetime.fromtimestamp(epoch, CST).strftime("%Y-%m-%d %H:%M:%S")


def tokyo_probe():
    with open(os.path.join(HERE, "tokyo_probe.py"), "rb") as f:
        src = f.read()
    p = subprocess.run(SSH, input=src, capture_output=True, timeout=45)
    if p.returncode != 0:
        raise RuntimeError("ssh probe failed: " + p.stderr.decode("utf-8", "replace")[:300])
    return json.loads(p.stdout.decode("utf-8"))


TS_RE = re.compile(r"(\d{4})-(\d{2})-(\d{2})[T ](\d{2}):(\d{2}):(\d{2})")


def parse_ts(s):
    m = TS_RE.search(s)
    if not m:
        return None
    y, mo, d, h, mi, sec = (int(x) for x in m.groups())
    return int(datetime(y, mo, d, h, mi, sec, tzinfo=CST).timestamp())


def load_task_artifacts():
    try:
        with open(os.path.join(PC3, "task-artifacts.json"), encoding="utf-8-sig") as stream:
            data = json.load(stream)
    except (OSError, ValueError):
        return {}
    return data if isinstance(data, dict) else {}


def task_last_activity(outdir, task, artifacts):
    """Use the original result/error timestamps when the bridge carries a summary."""
    record = artifacts.get("outbox/" + task)
    if isinstance(record, dict):
        times = []
        for kind in ("result", "error"):
            item = record.get(kind)
            if isinstance(item, dict) and item.get("state") == "present":
                stamp = item.get("modifiedEpoch")
                if type(stamp) is int and stamp > 0:
                    times.append(stamp)
        return max(times, default=None)
    # Older bridge versions lack summaries. Retain their existing activity estimate.
    latest = None
    for suffix in (".status.txt", ".result.txt", ".err.txt"):
        try:
            mt = os.path.getmtime(os.path.join(outdir, task + suffix))
        except Exception:
            continue
        latest = mt if latest is None else max(latest, mt)
    return latest


def pc_task_running(starts, ends, activity, now):
    """PC 席在干判定。starts/ends 为 status 里的 START/END 时刻列，activity 为最后动静 mtime。
    有动静可取：按最后动静计时（≤PC_WINDOW，容 300 秒时钟偏差）；取不到：回退按 START 计时。"""
    if not starts:
        return False
    st = starts[-1]
    if ends and max(ends) >= st:
        return False
    if activity is not None:
        return activity - now <= 300 and now - activity <= PC_WINDOW
    return 0 <= now - st <= PC_WINDOW


def scan_outbox(now, artifacts):
    """返回 {线: (在干任务名, 启动时刻, 最后动静时刻)}；线为 CO / WO。"""
    running = {}
    last_any = {}
    outdir = os.path.join(PC3, "outbox")
    try:
        names = os.listdir(outdir)
    except Exception:
        return running, last_any
    for name in names:
        if not name.endswith(".status.txt"):
            continue
        task = name[: -len(".status.txt")]
        try:
            text = open(os.path.join(outdir, name), encoding="utf-8-sig", errors="replace").read()
        except Exception:
            continue
        line = "WO" if ("SessionStart" in text or task.startswith(("wb-", "wo-"))) else "CO"
        starts = [parse_ts(l) for l in text.splitlines() if l.startswith("START ")]
        ends = [parse_ts(l) for l in text.splitlines() if l.startswith("END ")]
        starts = [s for s in starts if s]
        ends = [e for e in ends if e]
        all_ts = [t for t in (parse_ts(l) for l in text.splitlines()) if t and t <= now + 300]
        if all_ts:
            last_any[line] = max(last_any.get(line, 0), max(all_ts))
        if starts:
            st = starts[-1]
            act = task_last_activity(outdir, task, artifacts)
            act = max(st, act) if act is not None else st
            if pc_task_running(starts, ends, act, now):
                if line not in running or st > running[line][1]:
                    running[line] = (task, st, int(act) if act is not None else st)
    return running, last_any


def scan_wb_tasks(now, artifacts):
    """WB 席位：所有 WO 线在跑单（START 无 END 且最后动静 30 分钟内），按开始先后排序，最多 8 个。"""
    outdir = os.path.join(PC3, "outbox")
    tasks = []
    try:
        names = os.listdir(outdir)
    except Exception:
        return tasks
    for name in names:
        if not name.endswith(".status.txt"):
            continue
        task = name[: -len(".status.txt")]
        try:
            text = open(os.path.join(outdir, name), encoding="utf-8-sig", errors="replace").read()
        except Exception:
            continue
        if not ("SessionStart" in text or task.startswith(("wb-", "wo-"))):
            continue
        starts = [s for s in (parse_ts(l) for l in text.splitlines() if l.startswith("START ")) if s]
        ends = [e for e in (parse_ts(l) for l in text.splitlines() if l.startswith("END ")) if e]
        if not starts:
            continue
        st = starts[-1]
        act = task_last_activity(outdir, task, artifacts)
        act = max(st, act) if act is not None else st
        if pc_task_running(starts, ends, act, now):
            tasks.append((task, st, int(act) if act is not None else st))
    tasks.sort(key=lambda item: item[1])
    return tasks[:8]


def load_process_details():
    try:
        with open(os.path.join(PC3, "process-details.json"), encoding="utf-8-sig") as stream:
            rows = json.load(stream)
    except (OSError, ValueError):
        return None
    return rows if isinstance(rows, list) else []


def bridge_sample_epoch(rows, now):
    return max(
        (row["sampledEpoch"] for row in rows if isinstance(row, dict)
         and type(row.get("sampledEpoch")) is int and 0 < row["sampledEpoch"] <= now),
        default=None,
    )


def bridge_pull_epoch(now):
    path = os.environ.get("CHITU_PC3_PULL_RECEIPT") or os.path.join(
        os.path.dirname(PC3), "last-pull.json"
    )
    try:
        with open(path, encoding="utf-8") as stream:
            receipt = json.load(stream)
    except (OSError, ValueError):
        return None
    stamp = receipt.get("completedEpoch") if isinstance(receipt, dict) else None
    return stamp if type(stamp) is int and 0 < stamp <= now else None


def local_bridge_epoch(now):
    try:
        with open(LOCAL_BRIDGE_LOG, encoding="utf-8", errors="replace") as stream:
            stamps = (int(row["at"].timestamp()) for row in receipts(stream))
            return max((stamp for stamp in stamps if stamp <= now), default=None)
    except OSError:
        return None


def codex_processes(rows, sampled, now):
    if sampled is None:
        return None
    if now - sampled >= BRIDGE_FRESH:
        return {}
    return {
        row["pid"]: row.get("startedEpoch") for row in rows
        if isinstance(row, dict) and type(row.get("pid")) is int
        and str(row.get("name")).casefold() == "codex.exe"
        and row.get("sampledEpoch") == sampled
    }


def scan_launches(now, processes=None):
    """ZZ：codex-started 无 codex-ended 且 30 分钟内＝在干。返回 (在干任务名, 启动时刻, 最后动静)。"""
    running = None
    last_any = 0
    ldir = os.path.join(PC3, "launches")
    try:
        names = os.listdir(ldir)
    except Exception:
        return None, last_any
    for name in names:
        info = os.path.join(ldir, name, "launch-info.txt")
        try:
            text = open(info, encoding="utf-8-sig", errors="replace").read()
        except Exception:
            continue
        start_lines = [line for line in text.splitlines() if line.startswith("codex-started")]
        started = [(stamp, line) for line in start_lines if (stamp := parse_ts(line))]
        ended = [parse_ts(l) for l in text.splitlines() if l.startswith("codex-ended")]
        ended = [e for e in ended if e]
        for t in [stamp for stamp, _ in started] + ended:
            last_any = max(last_any, t)
        if started:
            st, line = started[-1]
            pid = re.search(r"\bpid=([1-9][0-9]*)\b", line)
            if processes is None:
                active = 0 <= now - st <= PC_WINDOW
            else:
                created = processes.get(int(pid[1])) if pid else None
                # Match the process instance, not a recycled PID or the desktop host.
                active = type(created) is int and abs(created - st) <= 5 and st <= now
            if active and (not ended or max(ended) < st):
                if running is None or st > running[1]:
                    running = (name, st)
    return running, last_any


def _epoch_of(v):
    """json 里的时刻字段 → epoch 秒；数字/数字串可，ISO 串走 parse_ts，其余 None。"""
    if isinstance(v, (int, float)):
        return int(v)
    if isinstance(v, str):
        try:
            return int(float(v))
        except ValueError:
            return parse_ts(v)
    return None


def scan_local_lines(now, dirpath=None):
    """本机助理线：local-lines/*.json 每文件一线，席位由数据动态生成（代码不写死名单）。
    未 done 且心跳 ≤LOCAL_FRESH＝在干；其余空闲，最后动静＝心跳时刻。坏文件跳过不炸。"""
    dirpath = dirpath or LOCAL_LINES_DIR
    rows = []
    try:
        names = sorted(os.listdir(dirpath))
    except Exception:
        return rows
    for name in names:
        if not name.endswith(".json"):
            continue
        try:
            data = json.load(open(os.path.join(dirpath, name), encoding="utf-8"))
        except Exception:
            continue
        if not isinstance(data, dict):
            continue
        lname = str(data.get("name") or name[: -len(".json")]).strip()
        if not lname:
            continue
        hb = _epoch_of(data.get("heartbeat_at"))
        started = _epoch_of(data.get("started_at"))
        done = data.get("done") is True
        working = (not done and hb is not None
                   and hb - now <= 300 and now - hb <= LOCAL_FRESH)
        row = {"name": lname, "group": "本机 · 纪委助理线",
               "status": "在干" if working else "空闲",
               "task": "", "plain": "", "queue": [],
               "lastActive": fmt(hb), "lastActiveEpoch": hb,
               # 对话归属（桥按 chat_id 记在线文件里）：页面按它认人——如唐伯虎的线
               # 聚合到他本人席位。旧文件没这字段时为空串，页面用标题兜底。
               "chatId": str(data.get("bridge_chat_id") or ""),
               "chat": str(data.get("bridge_chat") or "")}
        if working:
            row["task"] = str(data.get("task") or "")[:42]
            row["plain"] = plain_of(row["task"])
            if row["task"] and not re.search(r"[一-鿿]", row["plain"]):
                row["plain"] = "在干活"
        rows.append((started or 0, lname, row))
    rows.sort(key=lambda item: (item[0], item[1]))
    return [r for _, _, r in rows]


YE_ACK_RE = re.compile(r"^ye-ack-(已收|已接|已完|已读)-muse-\d{8}-ye-(.+)$")
YE_REPORT_RE = re.compile(r"^ye-\d{8}-(.+)-(done|ack|reply)\d*$")


def _ye_summary(files, inbox_dir):
    """小叶线一单的人话名：取他最近一封 ack/reply 报告正文的第一句（他自报在办什么，
    如「已接。works-entry 分支解冲突今晚必完……」）；读不到返回空，调用方兜底。"""
    for fname in files:
        try:
            data = json.load(open(os.path.join(inbox_dir, fname), encoding="utf-8"))
            body = (data.get("envelope") or {}).get("body") or ""
        except Exception:
            continue
        body = re.sub(r"^(已接|已收|已读)[。．.、，,]?\s*", "", body.strip())
        body = body.split("——")[0].strip()
        for clause in re.split(r"[。；;，,：]|(?<!\d):|:(?!\d)", body):
            clause = re.sub(r"[\s　]+", " ", clause).strip()
            clause = re.sub(r"^说明一下", "", clause).strip()
            if len(clause) >= 4 and clause not in ("已接已回",):
                return clause[:42]
    return ""


def scan_ye_tasks(now, ledger_path=None, inbox_dir=None):
    """小叶线（大哥 ye-muse 调度、他那边的 Codex 线施工）：真源＝传话通道台账
    ~/.nats/inbox-ledger.jsonl 里大哥的回执与报告（本机现行通道，逐条带时刻）。
    口径（2026-12-05 实测钉死）：他的 ack 里「已完」与「已接」同秒发出，只算接单，
    不算完工——完工只认他事后发的 -done 报告；已接/已收且未见 done 报告＝在办。
    在办单按接单先后占小叶 Codex#1..#6（与 WB 席同一占法），在干还须最后动静
    ≤YE_WINDOW。小叶机器上的监工 outbox 本机够不着（Tailscale 代理拒连、直连
    不通，2026-12-05 实测），不许假装在读；台账读不到时整组空闲，不编。"""
    ledger_path = ledger_path or YE_LEDGER
    inbox_dir = inbox_dir or YE_INBOX
    tasks = {}
    try:
        lines = open(ledger_path, encoding="utf-8").read().splitlines()
    except Exception:
        lines = []
    for line in lines:
        try:
            entry = json.loads(line)
        except Exception:
            continue
        if entry.get("from") != "ye":
            continue
        mid = entry.get("msgId") or ""
        ts = parse_ts(entry.get("sender_ts") or "") or _epoch_of(entry.get("file_mtime"))
        if ts is None:
            continue
        m = YE_ACK_RE.match(mid)
        if m:
            t = tasks.setdefault(m.group(2),
                                 {"acked": None, "done": None, "last": None, "files": []})
            if m.group(1) in ("已收", "已接"):
                t["acked"] = ts if t["acked"] is None else min(t["acked"], ts)
            t["last"] = ts if t["last"] is None else max(t["last"], ts)
            continue
        m = YE_REPORT_RE.match(mid)
        if m:
            t = tasks.setdefault(m.group(1),
                                 {"acked": None, "done": None, "last": None, "files": []})
            if m.group(2) == "done":
                t["done"] = ts if t["done"] is None else min(t["done"], ts)
            else:
                t["files"].append((ts, entry.get("file") or ""))
            t["last"] = ts if t["last"] is None else max(t["last"], ts)
    open_tasks = []
    for slug, t in tasks.items():
        if t["acked"] is None:
            continue
        if t["done"] is not None and t["done"] >= t["acked"]:
            continue
        if not (t["last"] - now <= 300 and now - t["last"] <= YE_WINDOW):
            continue
        open_tasks.append((t["acked"], slug, t))
    open_tasks.sort(key=lambda item: (item[0], item[1]))
    rows = []
    for i in range(YE_SEATS):
        row = {"name": "小叶 Codex#%d" % (i + 1), "group": "小叶线", "status": "空闲",
               "task": "", "plain": "", "queue": [], "lastActive": None, "lastActiveEpoch": None}
        if i < len(open_tasks):
            _, slug, t = open_tasks[i]
            files = [f for _, f in sorted(t["files"], reverse=True) if f]
            row["status"] = "在干"
            row["task"] = _ye_summary(files, inbox_dir) or slug
            row["plain"] = plain_of(row["task"])
            if not re.search(r"[一-鿿]", row["plain"]):
                row["plain"] = "在干活"
            row["lastActive"] = fmt(t["last"])
            row["lastActiveEpoch"] = t["last"]
        rows.append(row)
    return rows


def jiahao_probe():
    """SSH 探针读嘉豪机监工 outbox（jiahao_probe.py 在他机上以 python 跑，与东京
    探针同一路子）。他的 Tailscale 链路会抖，带 3 次重试；全失败抛错，调用方
    按「未知」处理，不许拿上一轮的旧数顶这一轮。"""
    with open(os.path.join(HERE, "jiahao_probe.py"), "rb") as f:
        src = f.read()
    last_err = None
    for _ in range(3):
        try:
            p = subprocess.run(JH_SSH, input=src, capture_output=True, timeout=30)
            if p.returncode == 0:
                return json.loads(p.stdout.decode("utf-8"))
            last_err = RuntimeError(
                "jiahao probe rc=%s: %s" % (p.returncode,
                                             p.stderr.decode("utf-8", "replace")[:200]))
        except Exception as e:
            last_err = e
    raise last_err if last_err is not None else RuntimeError("jiahao probe failed")


def jh_task_running(starts, ends, activity, now):
    """嘉豪席在干判定（与 pc_task_running 同形、窗口换 JH_WINDOW）：有 END 压过
    最后一次 START＝已完工；未完且最后动静在窗口内＝在干；动静取不到回退按
    START 计时。"""
    if not starts:
        return False
    st = starts[-1]
    if ends and max(ends) >= st:
        return False
    if activity is not None:
        return activity - now <= 300 and now - activity <= JH_WINDOW
    return 0 <= now - st <= JH_WINDOW


def scan_jh_tasks(now, probe_data=None):
    """嘉豪线（他机监工的 Codex/WB 两线）：真源＝嘉豪机监工 outbox 的 status
    文件，逐轮 SSH 探针现读（2026-12-05 实测：节点 100.70.239.118 可达、他机
    python 3.12 在位、outbox 在 C:\\Users\\Administrator\\muse-dispatch\\outbox，
    123 单状态文件逐条带 START/END）。口径与小叶井一致：已接单未交（START 无
    END）＝在干、交了（END）才算完、久无回音（最后动静超 JH_WINDOW）＝空闲；
    在干单按开工先后占嘉豪 Codex#1..#6。
    传话台账不作此井的源：他的 ack 已读/已接/已完是接单同秒齐发的（台账实测，
    与 小叶 ack 同病），且没有事后完工报告——单靠台账判不了完工，只记在此。
    探针全失败（节点离线/链路抖断）时整组报「未知」，不拿空闲冒充真状态。"""
    if probe_data is None:
        try:
            probe_data = jiahao_probe()
        except Exception:
            probe_data = None
    running = []
    if probe_data is not None:
        for t in probe_data.get("tasks") or []:
            starts = [s for s in (t.get("starts") or []) if s]
            ends = [e for e in (t.get("ends") or []) if e]
            act = t.get("activity")
            if jh_task_running(starts, ends, act, now):
                running.append((starts[-1], str(t.get("task") or ""),
                                int(act) if act is not None else starts[-1]))
        running.sort(key=lambda item: (item[0], item[1]))
    rows = []
    for i in range(JH_SEATS):
        row = {"name": "嘉豪 Codex#%d" % (i + 1), "group": "嘉豪线",
               "status": "空闲" if probe_data is not None else "未知",
               "task": "", "plain": "", "queue": [],
               "lastActive": None, "lastActiveEpoch": None}
        if i < len(running):
            _, task, act = running[i]
            row["status"] = "在干"
            row["task"] = task
            row["plain"] = plain_of(row["task"])
            if not re.search(r"[一-鿿]", row["plain"]):
                row["plain"] = "在干活"
            row["lastActive"] = fmt(act)
            row["lastActiveEpoch"] = act
        rows.append(row)
    return rows



# ---- 人话版（plain）：页面展示用，把内部原文洗成一句人话；原文保留在 task 里（页面挂悬停） ----
# 任务族明表：一组词全中才算这一族，按顺序先中先赢。要加新族往这张表里加一行，不许散写。
PLAIN_FAMILIES = [
    (("锦囊", "复考"), "在给锦囊导师重新考试"),
    (("锦囊", "重考"), "在给锦囊导师重新考试"),
    (("锦囊", "考试"), "在给锦囊导师重新考试"),
    (("锦囊", "题"), "在给锦囊导师重新考试"),
    (("小红书", "复考"), "在给小红书导师重新考试"),
    (("小红书", "重考"), "在给小红书导师重新考试"),
    (("避坑", "复考"), "在给避坑军师重新考试"),
    (("避坑", "重考"), "在给避坑军师重新考试"),
    (("私域", "复考"), "在给私域导师重新考试"),
    (("小鹿", "复考"), "在给创业参谋小鹿重新考试"),
    (("生图", "上架"), "在做生图功能上架"),
    (("生图",), "在做生图功能"),
    (("备份", "恢复"), "在做备份恢复演练"),
    (("backup",), "在做备份恢复演练"),
    (("bikeng",), "在修避坑军师的问题"),
    (("判卷",), "在给导师考试判卷"),
    (("复考",), "在给导师重新考试"),
    (("重考",), "在给导师重新考试"),
]
# 内部碎片：金额、成本口径、亲令前缀这类不是任务本身的东西，清洗时整段去掉。
PLAIN_FRAGMENTS = ["零花费", "亲令改动", "已做完交", "交货单在分支内"]


def clean_fragments(t):
    t = t or ""
    t = re.sub(r"老板\s*\d{1,2}:\d{2}\s*", "", t)          # 「老板 15:16」这类时间戳前缀
    t = re.sub(r"¥\s*\d+(?:\.\d+)?", "", t)               # 金额（¥74.29、¥ 10）
    t = re.sub(r"¥", "", t)                               # 截断剩下的孤 ¥
    t = re.sub(r"(?<!\d)\d{3,4}(?!\d)", "", t)            # 信件编号（1199、1203 这类纯数字）
    for frag in PLAIN_FRAGMENTS:
        t = t.replace(frag, "")
    t = re.sub(r"[\s　]+", " ", t).strip(" ：:，,。；;、—-")
    # 结尾半截话收口：洗完还吊着一个残词（跟在标点后或空格后的单字动词）就回退到上一个标点处
    m = re.match(r"^(.*[，。；、])(.{0,3})$", t)
    if m and m.group(2) and not re.search(r"[。！？]$", t):
        t = m.group(1).rstrip("，。；、")
    return t.strip()


def plain_of(text):
    """内部原文 → 一句人话。先查任务族明表，再走核查类句式，最后兜底清洗原文。"""
    t = text or ""
    if not t:
        return ""
    for keys, phrase in PLAIN_FAMILIES:
        if all(k in t for k in keys):
            return phrase
    if "核查" in t or "复核" in t:
        obj = clean_fragments(re.split(r"核查|复核", t, maxsplit=1)[1] if re.search(r"核查|复核", t) else "")
        return "在核查" + obj if obj else "在核查问题"
    return clean_fragments(t)


def plain_fields(task):
    """席位原文 → (plain, queue)。槽位账的「在办什么」一格里常把整队待办用分号拼成一串，
    整串当一条标题洗只会洗出分号碎片（2026-12-03 晚任务卡实测）。先按分号拆条：
    第一条是正在做的 → plain（一句人话）；其余是排队待办 → queue 逐条各自洗，页面放次要位置。"""
    items = [p.strip() for p in re.split(r"[；;]", task or "") if p.strip()]
    plains = [p for p in (plain_of(it) for it in items) if p]
    if not plains:
        return "", []
    return plains[0], plains[1:]


def main():
    out_path = sys.argv[sys.argv.index("--out") + 1] if "--out" in sys.argv else os.path.join(HERE, "live.json")
    now = int(datetime.now(CST).timestamp())
    seats = []
    # ---- 东京 ----
    probe, probe_err = None, None
    try:
        probe = tokyo_probe()
    except Exception as e:
        probe_err = str(e)
    for slot in TOKYO_ORDER:
        row = {"name": TOKYO_LABEL[slot], "group": "东京 · 亲爹线", "status": "未知",
               "task": "", "plain": "", "queue": [], "lastActive": None, "lastActiveEpoch": None}
        if probe is not None:
            p = probe.get(slot) or {}
            output_at = p.get("outputEpoch")
            if p.get("proc") and p.get("busy") is True and p.get("task") and output_at:
                row["status"] = "在干"
                row["task"] = p["task"]
                row["plain"], row["queue"] = plain_fields(row["task"])
                row["lastActive"] = fmt(output_at)
                row["lastActiveEpoch"] = output_at
            elif p.get("session") and p.get("busy") is False:
                row["status"] = "空闲"
        seats.append(row)
    # ---- 老板电脑 ----
    artifacts = load_task_artifacts()
    running, last_any = scan_outbox(now, artifacts)
    process_details = load_process_details() or []
    bridge_sample = bridge_sample_epoch(process_details, now)
    bridge_pull = bridge_pull_epoch(now)
    # A fresh pull can still carry a stopped exporter. Evaluate both clocks.
    windows_stale = any(
        stamp is not None and now - stamp >= BRIDGE_FRESH
        for stamp in (bridge_pull, bridge_sample)
    )
    zz_run, zz_last = scan_launches(now, codex_processes(process_details, bridge_sample, now))
    for line, label in (("CO", "CO（小老婆）"), ("WO", "WO（WorkBuddy）")):
        row = {"name": label, "group": "老板电脑", "status": "空闲", "task": "", "plain": "",
               "queue": [], "lastActive": None, "lastActiveEpoch": None}
        if line in running:
            task, st, act = running[line]
            row["status"] = "在干"
            row["task"] = task
            row["plain"] = plain_of(row["task"])
            row["lastActive"] = fmt(act)
            row["lastActiveEpoch"] = act
        elif last_any.get(line):
            row["lastActive"] = fmt(last_any[line])
            row["lastActiveEpoch"] = last_any[line]
        seats.append(row)
    # ---- WorkBuddy 席位 wb1..wb8（张小龙团队）：在跑单按开始先后占席，其余空闲 ----
    wb_tasks = scan_wb_tasks(now, artifacts)
    for i in range(8):
        row = {"name": "wb%d" % (i + 1), "group": "老板电脑 · WorkBuddy", "status": "空闲",
               "task": "", "plain": "", "queue": [], "lastActive": None, "lastActiveEpoch": None}
        if i < len(wb_tasks):
            task, st, act = wb_tasks[i]
            row["status"] = "在干"
            row["task"] = task
            row["plain"] = plain_of(row["task"])
            # WB 单名多是英文代号（jw-stamp2 之类），任务族与清洗都映射不到时 plain 会原样
            # 剩个代号，名牌上等于没说人话——这类一律给「在干活」，原文仍留在 task 里挂悬停。
            if not re.search(r"[一-鿿]", row["plain"]):
                row["plain"] = "在干活"
            row["lastActive"] = fmt(act)
            row["lastActiveEpoch"] = act
        seats.append(row)
    # ---- 小叶线（大哥调度）：在办单按接单先后占小叶 Codex#1..#6，其余空闲 ----
    seats.extend(scan_ye_tasks(now))
    # ---- 嘉豪线：探针现读他机监工 outbox，在干单按开工先后占嘉豪 Codex#1..#6 ----
    seats.extend(scan_jh_tasks(now))
    zz = {"name": "ZZ（亲妈）", "group": "老板电脑", "status": "空闲", "task": "", "plain": "",
          "queue": [], "lastActive": None, "lastActiveEpoch": None}
    if zz_run:
        zz["status"] = "在干"
        zz["task"] = zz_run[0]
        zz["plain"] = plain_of(zz["task"])
        zz["lastActive"] = fmt(zz_run[1])
        zz["lastActiveEpoch"] = zz_run[1]
    elif zz_last:
        zz["lastActive"] = fmt(zz_last)
        zz["lastActiveEpoch"] = zz_last
    seats.append(zz)
    if windows_stale:
        for row in seats:
            if row["group"] in {"老板电脑", "老板电脑 · WorkBuddy"}:
                row.update(status="未知", task="", plain="", queue=[])
    # ---- 本机助理线（席位由 local-lines 数据动态生成） ----
    local_bridge = local_bridge_epoch(now)
    local_seats = scan_local_lines(now)
    if local_bridge is not None and now - local_bridge >= LOCAL_FRESH:
        for row in local_seats:
            row.update(status="??", task="", plain="", queue=[])
    seats.extend(local_seats)

    payload = {"generatedAt": fmt(now), "generatedEpoch": now,
               "probeError": probe_err, "seats": seats,
               "pc3SampleEpoch": bridge_sample, "pc3SampleAt": fmt(bridge_sample),
               "pc3PullEpoch": bridge_pull, "pc3PullAt": fmt(bridge_pull),
               "localBridgeEpoch": local_bridge, "localBridgeAt": fmt(local_bridge)}
    payload["seatsHash"] = hashlib.sha256(
        json.dumps(seats, ensure_ascii=False, sort_keys=True).encode()).hexdigest()
    with open(out_path, "w", encoding="utf-8") as f:
        json.dump(payload, f, ensure_ascii=False, indent=1)
    print("generated", payload["generatedAt"], "hash", payload["seatsHash"][:12],
          "probeError", probe_err)
    for s in seats:
        print(" ", s["name"], s["status"], s["task"], s["lastActive"])


if __name__ == "__main__":
    main()
