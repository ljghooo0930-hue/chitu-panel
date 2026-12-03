#!/usr/bin/env python3
# 赤兔 · 实时值班表数据生成器。每轮算一份 live.json，只认一手信号：
#   东京 7 槽 —— SSH 探针读各槽 Claude 会话 jsonl 的最近写入时刻（3 分钟内有写入＝在干；
#   或框面显示后台 shell 在跑＝在干，治回合已结束但手里的活还在后台跑的盲区）；
#   老板电脑 CO/WO —— pc3src 快照 outbox 的 status 文件（START 无 END 且 30 分钟内＝在干）；
#   WorkBuddy 席位 wb1..wb8 —— 同一份 outbox 里 WO 线的在跑单，按开始先后占席，其余空闲；
#   老板电脑 ZZ —— pc3src 快照 launches 的 launch-info（codex-started 无 codex-ended 且 30 分钟内＝在干）。
# 不读现行 workbench 槽位账。「在办什么」只从槽位进度账最新一轮对，对不上留空，不编。
import json, os, re, subprocess, sys, hashlib
from datetime import datetime, timezone, timedelta

CST = timezone(timedelta(hours=8))
HERE = os.path.dirname(os.path.abspath(__file__))
PC3 = os.path.expanduser("~/dispatch-clockstamp/input/pc3src/current")
LEDGER = os.path.expanduser(
    "~/workspace/goals/hei-hou-hei-mini-program-audit-and-membership-design/hidden_files/slot-progress-ledger.md")
SSH = ["ssh", "-i", "/home/hatch/.ssh/id_ed25519", "-o", "IdentitiesOnly=yes",
       "-o", "UserKnownHostsFile=/home/hatch/.ssh/known_hosts",
       "-o", "ProxyCommand=python3 /home/hatch/workspace/tools/ts_connect.py %h %p",
       "root@100.125.180.82", "python3", "-"]

TOKYO_ORDER = ["work", "work-new", "work3-new", "work4", "work4-new", "work5", "work-temp-ruling"]
TOKYO_LABEL = {"work": "work（主会话）", "work-new": "work-new", "work3-new": "work3-new",
               "work4": "work4", "work4-new": "work4-new", "work5": "work5",
               "work-temp-ruling": "专席（work-temp-ruling）"}
FRESH = 180        # jsonl 3 分钟内有写入＝在干
PC_WINDOW = 1800   # PC 任务 START 在 30 分钟内且无 END＝在干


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


def ledger_hints():
    """槽位进度账里每个槽最后一轮的「在办什么」短名；对不上/未确认返回空。"""
    hints = {}
    try:
        text = open(LEDGER, encoding="utf-8").read()
    except Exception:
        return hints
    blocks = re.split(r"^### ", text, flags=re.M)[1:]
    for b in blocks:
        head = b.split("\n", 1)[0]
        for slot in TOKYO_ORDER:
            if head.startswith(slot):
                m = re.search(r"^- 在办什么：(.+)$", b, flags=re.M)
                if not m:
                    hints[slot] = ""
                    continue
                line = m.group(1).strip()
                if "未确认" in line or "无此槽" in line:
                    hints[slot] = ""
                    continue
                bold = re.search(r"\*\*(.+?)\*\*", line)
                name = bold.group(1) if bold else line
                name = re.sub(r"[（(].*?[）)]", "", name).strip(" ：:，,。")
                hints[slot] = name[:42]
    return hints


TS_RE = re.compile(r"(\d{4})-(\d{2})-(\d{2})[T ](\d{2}):(\d{2}):(\d{2})")


def parse_ts(s):
    m = TS_RE.search(s)
    if not m:
        return None
    y, mo, d, h, mi, sec = (int(x) for x in m.groups())
    return int(datetime(y, mo, d, h, mi, sec, tzinfo=CST).timestamp())


def scan_outbox(now):
    """返回 {线: (在干任务名, 启动时刻, 本线最后动静时刻)}；线为 CO / WO。"""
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
            if (not ends or max(ends) < st) and 0 <= now - st <= PC_WINDOW:
                if line not in running or st > running[line][1]:
                    running[line] = (task, st)
    return running, last_any


def scan_wb_tasks(now):
    """WB 席位：所有 WO 线在跑单（START 无 END 且 30 分钟内），按开始先后排序，最多 8 个。"""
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
        if (not ends or max(ends) < st) and 0 <= now - st <= PC_WINDOW:
            tasks.append((task, st))
    tasks.sort(key=lambda item: item[1])
    return tasks[:8]


def scan_launches(now):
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
        started = [parse_ts(l) for l in text.splitlines() if l.startswith("codex-started")]
        ended = [parse_ts(l) for l in text.splitlines() if l.startswith("codex-ended")]
        started = [s for s in started if s]
        ended = [e for e in ended if e]
        for t in started + ended:
            last_any = max(last_any, t)
        if started:
            st = started[-1]
            if (not ended or max(ended) < st) and 0 <= now - st <= PC_WINDOW:
                if running is None or st > running[1]:
                    running = (name, st)
    return running, last_any


def clean_task(task):
    t = re.sub(r"-\d{8}$", "", task)
    t = re.sub(r"^(co|wb|wo|zz)-", "", t)
    return t[:42]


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
    hints = ledger_hints()
    for slot in TOKYO_ORDER:
        row = {"name": TOKYO_LABEL[slot], "group": "东京 · 亲爹线", "status": "未知",
               "task": "", "plain": "", "queue": [], "lastActive": None, "lastActiveEpoch": None}
        if probe is not None:
            p = probe.get(slot) or {}
            mt = p.get("mtime")
            if mt:
                row["lastActive"] = fmt(mt)
                row["lastActiveEpoch"] = mt
                if now - mt <= FRESH or p.get("shell") is True:
                    row["status"] = "在干"
                    row["task"] = hints.get(slot, "")
                    row["plain"], row["queue"] = plain_fields(row["task"])
                else:
                    row["status"] = "空闲"
            elif not p.get("session"):
                row["status"] = "未知"
        seats.append(row)
    # ---- 老板电脑 ----
    running, last_any = scan_outbox(now)
    zz_run, zz_last = scan_launches(now)
    for line, label in (("CO", "CO（小老婆）"), ("WO", "WO（WorkBuddy）")):
        row = {"name": label, "group": "老板电脑", "status": "空闲", "task": "", "plain": "",
               "queue": [], "lastActive": None, "lastActiveEpoch": None}
        if line in running:
            task, st = running[line]
            row["status"] = "在干"
            row["task"] = clean_task(task)
            row["plain"] = plain_of(row["task"])
            row["lastActive"] = fmt(st)
            row["lastActiveEpoch"] = st
        elif last_any.get(line):
            row["lastActive"] = fmt(last_any[line])
            row["lastActiveEpoch"] = last_any[line]
        seats.append(row)
    # ---- WorkBuddy 席位 wb1..wb8（张小龙团队）：在跑单按开始先后占席，其余空闲 ----
    wb_tasks = scan_wb_tasks(now)
    for i in range(8):
        row = {"name": "wb%d" % (i + 1), "group": "老板电脑 · WorkBuddy", "status": "空闲",
               "task": "", "plain": "", "queue": [], "lastActive": None, "lastActiveEpoch": None}
        if i < len(wb_tasks):
            task, st = wb_tasks[i]
            row["status"] = "在干"
            row["task"] = clean_task(task)
            row["plain"] = plain_of(row["task"])
            # WB 单名多是英文代号（jw-stamp2 之类），任务族与清洗都映射不到时 plain 会原样
            # 剩个代号，名牌上等于没说人话——这类一律给「在干活」，原文仍留在 task 里挂悬停。
            if not re.search(r"[一-鿿]", row["plain"]):
                row["plain"] = "在干活"
            row["lastActive"] = fmt(st)
            row["lastActiveEpoch"] = st
        seats.append(row)
    zz = {"name": "ZZ（亲妈）", "group": "老板电脑", "status": "空闲", "task": "", "plain": "",
          "queue": [], "lastActive": None, "lastActiveEpoch": None}
    if zz_run:
        zz["status"] = "在干"
        zz["task"] = clean_task(zz_run[0])
        zz["plain"] = plain_of(zz["task"])
        zz["lastActive"] = fmt(zz_run[1])
        zz["lastActiveEpoch"] = zz_run[1]
    elif zz_last:
        zz["lastActive"] = fmt(zz_last)
        zz["lastActiveEpoch"] = zz_last
    seats.append(zz)

    payload = {"generatedAt": fmt(now), "generatedEpoch": now,
               "probeError": probe_err, "seats": seats}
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
