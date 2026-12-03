# 在东京机上运行的探针：输出每个槽的 Claude 会话 jsonl 最近写入时刻（JSON）。
# 槽→会话文件的对应是 2026-12-03 亲验钉死的（凭据见回执）：
#   work-temp-ruling 的 --resume 参数、work-new 的钩子日志起始时刻、登记处旧注记、
#   cl-watch-round.sh 的盯守名单，四路证据交叉对上。
# 每轮仍复核：进程命令行带 --resume 时以它为准（自动纠偏）；文件不存在则报 null。
# 另抓框面尾部的后台 shell 信号（shell/shellEvidence 两字段）：回合结束但手里
# 起的后台活还在跑时 jsonl 不再写入，光看 mtime 会看走眼（2026-12-03 work5 实证）。
import json, os, re, subprocess, sys

SLOTS = {
    "work":            ("-root-handover", "268e3c2d-e139-47ab-9bc4-be70c3fad5b1"),
    "work-new":        ("-root-handover", "3babcbaf-ed2c-44e8-a228-9800678fca83"),
    "work3-new":       ("-root",           "648e80ec-4a99-4f22-8c80-901c740f9719"),
    "work4":           ("-root-work4",    "1b08886c-8180-4992-8076-ddcb3339182c"),
    "work4-new":       ("-root-work4",    "3322e254-7f7c-41d8-ac89-6168da32212b"),
    "work5":           ("-root-work5",    "6806431f-58b8-441c-bddd-a559a31eef7a"),
    "work-temp-ruling":("-root-handover", "dc39164f-9a0c-40b4-b544-fd3247a466a4"),
}
BASE = "/root/.claude/projects"

def pane_pids():
    try:
        out = subprocess.run(["tmux", "list-panes", "-a", "-F", "#{session_name}|#{pane_pid}"],
                             capture_output=True, text=True, timeout=10).stdout
    except Exception:
        return {}
    d = {}
    for line in out.strip().splitlines():
        if "|" in line:
            s, p = line.split("|", 1)
            if p.isdigit():
                d.setdefault(s, int(p))
    return d

def children_map():
    m = {}
    for pid in os.listdir("/proc"):
        if not pid.isdigit():
            continue
        try:
            with open("/proc/%s/stat" % pid) as f:
                ppid = int(f.read().rsplit(")", 1)[1].split()[1])
            m.setdefault(ppid, []).append(int(pid))
        except Exception:
            pass
    return m

def find_claude(root, cmap):
    stack, seen = [root], set()
    while stack:
        p = stack.pop()
        if p in seen:
            continue
        seen.add(p)
        try:
            with open("/proc/%d/comm" % p) as f:
                if f.read().strip() == "claude":
                    with open("/proc/%d/cmdline" % p, "rb") as cf:
                        return p, cf.read().decode("utf-8", "replace")
        except Exception:
            pass
        stack.extend(cmap.get(p, []))
    return None, ""

# 框面后台 shell 信号，匹配以 2026-12-03 work5 框面实样钉死，只认两种写法：
#   状态行「✻ Baked for 6m 59s · done 9:17 AM · 1 shell still running」
#   页脚行「⏵⏵ auto mode on · 1 shell · ↓ to manage」
# 框面抓不到 → (None, "")，上游按 jsonl 原判据走，不猜；抓到但两种都对不上 → (False, "")。
SHELL_RUNNING = re.compile(r"\d+ shells? still running")
SHELL_FOOTER = re.compile(r"·\s*(\d+) shells?\s*·")

def pane_shell(slot):
    try:
        out = subprocess.run(["tmux", "capture-pane", "-p", "-t", slot],
                             capture_output=True, text=True, timeout=10).stdout
    except Exception:
        return None, ""
    if not out:
        return None, ""
    for line in out.strip().splitlines()[-20:]:
        if SHELL_RUNNING.search(line):
            return True, line.strip()
        m = SHELL_FOOTER.search(line)
        if m and int(m.group(1)) >= 1:
            return True, line.strip()
    return False, ""

def main():
    panes = pane_pids()
    cmap = children_map()
    result = {}
    for slot, (proj, sid) in SLOTS.items():
        row = {"session": False, "proc": False, "sessionId": sid, "mtime": None, "corrected": False}
        pid = panes.get(slot)
        if pid is not None:
            row["session"] = True
            cpid, cmd = find_claude(pid, cmap)
            if cpid is not None:
                row["proc"] = True
                m = re.search(r"--resume\x00([0-9a-f]{8}-[0-9a-f-]{27,})", cmd)
                if m and m.group(1) != sid:
                    row["sessionId"] = m.group(1)
                    row["corrected"] = True
        path = os.path.join(BASE, proj, row["sessionId"] + ".jsonl")
        try:
            row["mtime"] = int(os.stat(path).st_mtime)
        except Exception:
            row["mtime"] = None
        row["shell"], row["shellEvidence"] = pane_shell(slot)
        result[slot] = row
    print(json.dumps(result))

main()
