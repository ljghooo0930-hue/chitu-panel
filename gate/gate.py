"""Command-line dispatch gate."""
import argparse
from datetime import datetime, timedelta, timezone
import json
import os
from pathlib import Path, PurePosixPath
import queue
import re
import shlex
import subprocess
import sys
import threading
from urllib.request import Request, urlopen

from publish import publish
from validation import validate_book

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE.parent / "platform"))
from store import CommonLedgerStore, JsonlStore

QUADS = ("重要且紧急", "重要不紧急", "紧急不重要", "不紧急不重要")
# 门中文四象限 → 调度台主账四象限。顺序与 QUADS 一一对应，写清口径避免歧义。
GATE_QUAD_TO_PRIORITY = {
    "重要且紧急": "Q1",     # 重要且紧急 → Q1
    "重要不紧急": "Q2",     # 重要不紧急 → Q2
    "紧急不重要": "Q3",     # 紧急但不重要 → Q3
    "不紧急不重要": "Q4",   # 不紧急不重要 → Q4
}
MODEL_TIMEOUT = 5
# 老板电脑两席位以云台/监工回执的 CO/WO 为准。已上线的模型提示词仍可能吐旧名
# Codex/WB；按设备白名单把这两个确切旧名归一到 CO/WO，理由：旧名是同一物理席位，
# 归一后落票、回执、面板三处口径一致，也不会因一次模型回退把可派的单整单丢掉。
# 只映射老板电脑；东京机/本机席位名保持不动。
BOSS_SEAT_ALIASES = {"Codex": "CO", "WB": "WO"}


def normalize_seat(device, seat):
    if device == "老板电脑":
        return BOSS_SEAT_ALIASES.get(seat, seat)
    return seat


def command(env, name):
    value = json.loads(env[name])
    if not isinstance(value, list) or not value or not all(
        isinstance(part, str) and part for part in value
    ):
        raise ValueError(f"{name} 须为非空 JSON 命令数组")
    return value


def load_issue_module(env):
    """加载主账发号模块。GATE_LEDGER_ISSUE_MODULE 仅用于测试/假驱动替换。"""
    import importlib.util
    override = env.get("GATE_LEDGER_ISSUE_MODULE")
    path = Path(override) if override else HERE / "ledger_issue.py"
    if not path.is_file():
        raise ValueError(f"主账发号模块不存在：{path}")
    spec = importlib.util.spec_from_file_location("chitu_gate_issue", path)
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


def issue(env, title, sender, quadrant, content_file):
    """发号＝在主账建票拿号；不再向已退役的东京登记处发号。"""
    if quadrant not in GATE_QUAD_TO_PRIORITY:
        raise ValueError(f"四象限无效：{quadrant}")
    module = load_issue_module(env)
    number = module.issue(
        title, sender, GATE_QUAD_TO_PRIORITY[quadrant], content_file,
        data_file=env.get("GATE_LEDGER_DATA_FILE"),
        service_dir=env.get("GATE_LEDGER_SERVICE_DIR"),
        registry_max=env.get("GATE_REGISTRY_MAX"),
    )
    number = str(number).strip()
    if not re.fullmatch(r"[1-9][0-9]*", number):  # 监工从任务书前十行取 JW=，票号必须纯数字
        raise ValueError(f"主账票号不是纯数字：{number}")
    safe = lambda part: re.sub(r"[/\\\x00-\x1f]", "_", str(part))
    filename = f"{number}-{safe(title)}-{safe(sender) or '发件线'}.md"
    return number, filename


def consult(env, devices, book, hint):
    url, key, model = (env.get(k) for k in ("GATE_AI_URL", "GATE_AI_KEY", "GATE_AI_MODEL"))
    if not all((url, key, model)):
        return None, "模型未配齐"
    allowed = {name: list(entry["seats"]) for name, entry in devices.items()}
    request_data = {
        "model": model,
        "messages": [
            {"role": "system", "content": "分派任务。只返回包含 device、seat、reason 的 JSON 对象。"
             "reason 为一句话。设备及席位必须来自 " + json.dumps(allowed, ensure_ascii=False)},
            {"role": "user", "content": json.dumps({"任务书": book, "目标提示": hint}, ensure_ascii=False)},
        ],
    }
    result = queue.Queue(maxsize=1)

    def call():
        try:
            request = Request(url, json.dumps(request_data).encode("utf-8"),
                              {"Authorization": "Bearer " + key, "Content-Type": "application/json"})
            with urlopen(request, timeout=MODEL_TIMEOUT) as response:
                output = json.loads(response.read(65536))
            route = json.loads(output["choices"][0]["message"]["content"])
            device, seat, reason = (route[field] for field in ("device", "seat", "reason"))
            seat = normalize_seat(device, seat)
            if seat not in allowed[device] or not reason.strip() or len(reason.splitlines()) != 1:
                raise ValueError("非法分派")
            result.put(((device, seat, reason), ""))
        except Exception:
            result.put((None, "模型调用失败或分派无效"))

    threading.Thread(target=call, daemon=True).start()
    try:
        return result.get(timeout=MODEL_TIMEOUT)
    except queue.Empty:
        return None, "模型超时"


def route_task(env, devices, book, hint):
    advice, failure = consult(env, devices, book, hint)
    if advice:
        return *advice, "ai"
    text = f"{hint or ''}\n{book}"
    # 兜底优先序：东京机 > 老板电脑 WO > 老板电脑 CO > 本机默认。
    # 东京机是异地设备先判；WorkBuddy/WB 是 WO 席位的显式信号，比泛代码关键词更具体；
    # 两者都不命中才用原代码/Codex 关键词落 CO；其余仍走本机默认。
    if re.search(r"东京(?:机|施工|部署|服务器)|/root/handover/", text):
        return "东京机", "默认", failure + "，命中东京施工", "fallback"
    if re.search(r"\bWorkBuddy\b|\bWB\b", text, re.I):
        return "老板电脑", "WO", failure + "，命中 WorkBuddy/WB", "fallback"
    if re.search(r"写代码|改代码|代码|编程|开发|修复|worktree|git |Python|Codex", text, re.I):
        return "老板电脑", "CO", failure + "，命中代码施工", "fallback"
    return "本机", "默认", failure + "，采用默认设备", "fallback"


JW_HEADER = re.compile(rb"^\s*JW=\d+\s*$", re.I)


def _line_ending(line):
    """Return the trailing newline bytes of a single split line."""
    if line.endswith(b"\r\n"):
        return b"\r\n"
    if line.endswith(b"\n") or line.endswith(b"\r"):
        return line[-1:]
    return b""


def inject_ticket(payload, number):
    """Return the delivery copy carrying JW=<number> inside the first ten lines.

    The original bytes stay untouched (validation still uses them). The JW line
    is placed right after the first line, or replaces an existing JW line in the
    header. The supervisor only reads the first ten lines for JW=, so this keeps
    the marker in range without moving the first body sentence.
    """
    if number is None:
        return payload
    token = str(number).encode("ascii")
    if not re.fullmatch(rb"[1-9][0-9]*", token):
        raise ValueError(f"票号无效，不能注入 JW 行：{number}")
    marker = b"JW=" + token

    bom = b"\xef\xbb\xbf" if payload.startswith(b"\xef\xbb\xbf") else b""
    lines = payload[len(bom):].splitlines(keepends=True)
    if not lines:
        lines = [b""]
    header = min(10, len(lines))
    found = False
    for index in range(header):
        ending = _line_ending(lines[index])
        content = lines[index][:len(lines[index]) - len(ending)]
        if JW_HEADER.match(content):
            lines[index] = marker + ending
            # A second JW line in the header would leave two markers; drop it.
            for other in range(index + 1, header):
                other_ending = _line_ending(lines[other])
                other_content = lines[other][:len(lines[other]) - len(other_ending)]
                if JW_HEADER.match(other_content):
                    lines[other] = other_ending
            found = True
            break
    if not found:
        first_ending = _line_ending(lines[0]) or b"\n"
        first_content = lines[0][:len(lines[0]) - len(_line_ending(lines[0]))]
        lines[0] = first_content + first_ending
        lines.insert(1, marker + first_ending)
    return bom + b"".join(lines)


def deliver(env, entry, seat, task_name, ticket_filename, number, payload, dry_run):
    delivered = inject_ticket(payload, number)
    size = len(delivered)
    if entry["channel"] == "inbox":
        setting = entry["inbox_root_env"]
        root = env.get(setting)
        target = Path(root or f"<{setting}>") / entry["seats"][seat] / (task_name + ".txt")
        if not dry_run:
            if not root or not Path(root).is_absolute():
                raise ValueError(f"请配置 {setting} 为目标监工绝对路径")
            publish(target, delivered, size)
    elif entry["channel"] == "tokyo":
        target = PurePosixPath(entry["directory"]) / ticket_filename
        if not dry_run:
            argv = command(env, entry["ssh_env"])
            script = (HERE / "publish.py").read_text(encoding="utf-8")
            remote = shlex.join(["python3", "-c", script, str(target), str(size), entry["log"], number])
            try:
                result = subprocess.run([*argv, remote], input=delivered, capture_output=True, timeout=30)
            except subprocess.TimeoutExpired as error:
                raise ValueError("东京投递超时，请核对远端文件和投递记录") from error
            if result.returncode:
                detail = result.stderr.decode("utf-8", errors="replace").strip()
                raise ValueError(f"东京投递未确认（退出码 {result.returncode}）{detail}。请核对远端")
        target = f"东京:{target}"
    else:
        raise ValueError("设备通道无效")
    return f"{'预览' if dry_run else '已投递'} {target}（{size} 字节）"


def main(argv=None, env=None):
    parser = argparse.ArgumentParser(description="验单 → 发号 → 分派 → 落票 → 投递")
    parser.add_argument("task", type=Path)
    parser.add_argument("target_hint", nargs="?")
    parser.add_argument("--dry-run", action="store_true")
    args = parser.parse_args(argv)
    env = os.environ if env is None else env
    step = "验单"
    number = None
    try:
        payload = args.task.read_bytes()
        book = validate_book(payload)
        title = env.get("GATE_TITLE") or args.task.stem
        sender = env.get("GATE_FROM_LINE", "").strip()
        quadrant = env.get("GATE_QUAD", "")
        if not args.dry_run and (not sender or quadrant not in QUADS):
            raise ValueError("请设置 GATE_FROM_LINE 与 GATE_QUAD（" + "／".join(QUADS) + "）")
        print("验单通过：任务书符合监工机器门", flush=True)

        step = "发号"
        if args.dry_run:
            filename = f"<票号>-{title}-{sender or '<发件线>'}.md"
            print("发号预览：将由调度台主账建票发号", flush=True)
        else:
            number, filename = issue(env, title, sender, quadrant, str(args.task.resolve()))
            created = datetime.now(timezone.utc)
            print(f"发号通过：主账建票 {number}", flush=True)

        step = "分派"
        devices = json.loads((HERE / "devices.json").read_text(encoding="utf-8"))
        routing_env = {} if args.dry_run else env
        device, seat, reason, source = route_task(routing_env, devices, book, args.target_hint)
        print(f"分派{'预览' if args.dry_run else '通过'}：{device} / {seat}（{source}，{reason}）", flush=True)

        step = "落票"
        if args.dry_run:
            print("落票预览：将通过云台 store 写票", flush=True)
        else:
            if "GATE_LEDGER_SUBMIT" in env:
                store = CommonLedgerStore({"submit": command(env, "GATE_LEDGER_SUBMIT")})
            else:
                store = JsonlStore(env["GATE_LEDGER_JSONL"])
            store.append({
                "type": "ticket", "ticket_no": number, "title": title, "from_line": sender,
                "device": device, "seat": seat, "created_at": created.isoformat(),
                "start_deadline": (created + timedelta(minutes=3)).isoformat(),
                "finish_deadline": env.get("GATE_FINISH_DEADLINE") or None,
                "task_ref": str(args.task.resolve()), "routing_source": source,
            })
            print(f"落票通过：云台已接收 {number}", flush=True)

        step = "投递"
        message = deliver(env, devices[device], seat, args.task.stem, filename,
                          number, payload, args.dry_run)
        print(f"投递结果：{message}", flush=True)
    except Exception as error:
        detail = " ".join(str(error).splitlines())
        issued = f"（票号 {number}，请按号核对）" if number else ""
        print(f"{step}失败{issued}：{detail}", file=sys.stderr, flush=True)
        return 1
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
