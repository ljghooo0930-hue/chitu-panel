# 东京席位的进程、框面和会话凭据。
import json, os, re, subprocess
from datetime import datetime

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
        out = subprocess.run(["tmux", "list-panes", "-a", "-F", "#{session_name}|#{pane_pid}|#{pane_id}|#{pane_active}"],
                             capture_output=True, text=True, timeout=10).stdout
    except Exception:
        return {}
    d = {}
    for line in out.strip().splitlines():
        fields = line.split("|")
        if len(fields) == 4 and fields[1].isdigit() and fields[3] == "1":
            session, pid, pane, _ = fields
            d.setdefault(session, []).append((int(pid), pane))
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

INTERRUPT = re.compile(r"(?:esc to interrupt|[^\n]+ · esc to interrupt)")
BOX_RULE = re.compile(r"─{5,}")
IDLE_FOOTER = re.compile(r"(?:⏵⏵\s*)?.*\(shift\+tab to cycle\)(?:\s+·\s+.*)?")


def pane_busy(pane):
    result = subprocess.run(["tmux", "capture-pane", "-p", "-t", pane],
                            capture_output=True, text=True, timeout=10)
    if result.returncode:
        return None
    lines = [line.strip() for line in result.stdout.splitlines() if line.strip()]
    # The live Claude footer follows its boxed input. Output can contain old
    # controls above that box, including copied "esc to interrupt" lines.
    for index in range(len(lines) - 1, max(1, len(lines) - 5), -1):
        if (BOX_RULE.fullmatch(lines[index])
                and lines[index - 1].startswith("❯")
                and BOX_RULE.fullmatch(lines[index - 2])):
            footer = lines[index + 1:]
            if any(INTERRUPT.fullmatch(line) for line in footer):
                return True
            if not footer or all(IDLE_FOOTER.fullmatch(line) for line in footer):
                return False
            return None
    return None


def session_output(path, session):
    name, output = "", None
    with open(path, encoding="utf-8") as stream:
        for line in stream:
            try:
                entry = json.loads(line)
            except ValueError:
                continue
            if entry.get("sessionId") != session or entry.get("isSidechain"):
                continue
            message = entry.get("message") or {}
            if entry.get("type") == "user":
                content = message.get("content")
                if isinstance(content, str) and content.strip() and not entry.get("isMeta"):
                    name = entry.get("slug") or ""
                    output = None
            elif entry.get("type") == "assistant":
                if message.get("stop_reason") == "end_turn":
                    output = None
                    continue
                content = message.get("content") or []
                if name and any(block.get("type") in {"text", "tool_use"} for block in content):
                    try:
                        output = int(datetime.fromisoformat(entry["timestamp"].replace("Z", "+00:00")).timestamp())
                    except (KeyError, ValueError):
                        continue
    return name, output


def main():
    panes = pane_pids()
    cmap = children_map()
    result = {}
    for slot, (proj, sid) in SLOTS.items():
        row = {"session": False, "proc": False, "sessionId": sid,
               "busy": None, "task": "", "outputEpoch": None}
        candidates = panes.get(slot, [])
        if len(candidates) == 1:
            pid, pane = candidates[0]
            row["session"] = True
            cpid, cmd = find_claude(pid, cmap)
            if cpid is not None:
                row["proc"] = True
                match = re.search(r"--resume\x00([0-9a-f]{8}-[0-9a-f-]{27,})", cmd)
                if match:
                    row["sessionId"] = match.group(1)
                path = os.path.join(BASE, proj, row["sessionId"] + ".jsonl")
                try:
                    row["busy"] = pane_busy(pane)
                    row["task"], row["outputEpoch"] = session_output(path, row["sessionId"])
                except (OSError, subprocess.TimeoutExpired):
                    pass
        result[slot] = row
    print(json.dumps(result))

main()
