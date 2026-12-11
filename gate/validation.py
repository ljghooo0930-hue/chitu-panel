"""Match the machine gate in muse-dispatch/run-task.ps1, lines 388–470."""
import re

HEADER = re.compile(r"^(?:(?:WTREE|WTREE2|WTBRANCH|MODE|JW)=|克隆理由：)", re.I)
FIRST = "非必要不拉整棵树。"
BANNED = ("从 GitHub 远端取回", "从 GitHub 取回分支再检出", "取回这条分支",
          "克隆母本", "整仓克隆", "从GitHub拉", "克隆")
SIGNALS = re.compile(r"基点|分支|检出|克隆|仓库|提交号|git |worktree", re.I)


def validate_book(raw):
    text = raw.decode("utf-8-sig")
    lines = re.split(r"\r?\n", text)
    body = [line for index, line in enumerate(lines)
            if index >= 10 or not HEADER.match(line.strip())]
    first = next((line.strip() for line in body if line.strip()), "")
    if not first.startswith(FIRST):
        raise ValueError("正文第一句不是「非必要不拉整棵树。」")

    body_text = "\n".join(body)
    for word in BANNED:
        if word in body_text:
            raise ValueError(f"含禁用写法：{word}")
    if re.search(r"git clone", body_text, re.I | re.ASCII):
        raise ValueError("含禁用写法：git clone")

    refs = {}
    exempt = False
    write = False
    for index, line in enumerate(lines[:10]):
        line = line.strip()
        ref = re.fullmatch(r"(WTREE2?)=(.+)", line, re.I)
        if ref:
            refs[ref[1].upper()] = ref[2].strip()
        if re.fullmatch(r"克隆理由：\s*\S.*", line):
            exempt = True
        if index < 8 and line.lower() == "mode=workspace-write":
            write = True

    for key in ("WTREE", "WTREE2"):
        if refs.get(key) and not re.fullmatch(r"[0-9a-fA-F]{40}", refs[key]):
            raise ValueError(f"WTREE_INVALID_REF：{key} 须为完整 40 位提交号")
    if not refs.get("WTREE") and not exempt and write and SIGNALS.search(body_text):
        raise ValueError("WTREE_MISSING：任务书缺 WTREE 行且无克隆理由")
    return text
