"""调度台主账发号入口（门用，独立文件，不改 pilot_driver 既有命令语义）。

只从 GATE_LEDGER_SERVICE_DIR（默认 D:\\chitu-panel-dev\\chitu-ledger-service）
导入既有主账模块，调用既有的 issue 语义建票。号码分配与建票在同一个主账锁内
一次完成，因此两个门同时发号不会拿到同一个号码；号码同时避开主账现有票号和
登记处冻结前的历史号。建票后从磁盘回读核对，任何不一致都抛错，由门停在「发号」。

任务书正文经 content_file 交给主账；建票期分派结果未知，使用已登记的占位槽，
理由见 gate/README.md。

单独自测：py -3 -B gate/ledger_issue.py
"""
from __future__ import annotations

import os
from pathlib import Path
import re
import sys

DEFAULT_SERVICE_DIR = r"D:\chitu-panel-dev\chitu-ledger-service"
# 登记处 2026-12-05 冻结；本机 backup.log 记录 max=1640，到 2026-12-11 未再增长。
# 历史号全部 <= 此值，从 max(此值, 主账现有最大号)+1 起发号即不与历史号相撞。
FROZEN_REGISTRY_MAX = 1640
PLACEHOLDER_SLOT = "local-slot-1"  # config/stations.json 已登记，发号期分派结果未知
PRIORITIES = ("Q1", "Q2", "Q3", "Q4")
NUMERIC = re.compile(r"[0-9]+\Z")


def _ledger_modules(service_dir=None):
    """从配置的主账服务目录导入既有模块；不改它们、不缓存错目录。"""
    service = Path(service_dir or os.environ.get("GATE_LEDGER_SERVICE_DIR") or DEFAULT_SERVICE_DIR)
    if not service.is_dir():
        raise ValueError(f"主账服务目录不存在：{service}")
    path = str(service.resolve())
    if path not in sys.path:
        sys.path.insert(0, path)
    try:
        import pilot_driver
        import main_account
    except ImportError as error:
        raise ValueError(f"主账服务目录缺少 pilot_driver/main_account：{service}（{error}）") from error
    return pilot_driver, main_account


def _registry_max(override=None):
    if override in (None, ""):
        return FROZEN_REGISTRY_MAX
    value = int(str(override).strip())  # 非法值直接抛错，门停在发号
    if value < 1:
        raise ValueError("GATE_REGISTRY_MAX 须为正整数")
    return value


def _account(pilot_driver, main_account, data_file):
    return main_account.LocalMainAccount(
        data_file, config=pilot_driver.pilot_config(), clock=pilot_driver.RealClock()
    )


def issue(title, sender, priority, content_file, data_file=None,
          service_dir=None, registry_max=None):
    """在主账建票并返回纯数字票号；分配与建票同锁完成，建后回读核对。"""
    pilot_driver, main_account = _ledger_modules(service_dir)
    data_file = os.path.abspath(data_file or pilot_driver.DATA_FILE)
    title = str(title).strip()
    sender = str(sender).strip()
    if not title or not sender:
        raise ValueError("标题与发件线不能为空")
    if priority not in PRIORITIES:
        raise ValueError(f"四象限优先级无效：{priority}")
    reg_max = _registry_max(registry_max)
    body = Path(content_file).read_text(encoding="utf-8-sig").strip()
    if not body:
        raise ValueError("任务书正文为空，不能建票")

    # 锁覆盖「看现有号 → 算新号 → 建票 → 回读」全过程：两门并发必串行。
    with pilot_driver.account_command_lock(data_file):
        acct = _account(pilot_driver, main_account, data_file)
        used = set(acct.ledger.tickets)
        ledger_max = max((int(n) for n in used if NUMERIC.fullmatch(str(n))), default=0)
        number = str(max(ledger_max, reg_max) + 1)
        target = {"slot": PLACEHOLDER_SLOT, "line": "LOCAL"}
        response = acct.issue(
            number, title, sender, target, priority,
            idempotency_key=f"issue:{number}:pilot", content=body,
        )
        if not isinstance(response, dict) or response.get("code") != 0:
            raise ValueError(f"主账建票失败：{response}")

        # 回读必须换一个 account 实例从磁盘重新加载，确认真的落账且字段一致。
        check = _account(pilot_driver, main_account, data_file)
        row = check.ledger.tickets.get(number)
        recorded_body = check.task_content(number)
        expected = {"title": title, "sender": sender, "priority_quadrant": priority}
        if not row or any(row.get(k) != v for k, v in expected.items()) or recorded_body != body:
            raise ValueError(f"主账回读对不上：{number}")
    return number


def selftest():
    """独立自测：隔离目录里的假主账，证明防撞号与回读，不碰生产数据。"""
    import tempfile

    with tempfile.TemporaryDirectory(prefix="gate-ledger-issue-") as folder:
        root = Path(folder)
        data = root / "main_ledger.json"
        book = root / "book.md"
        book.write_text("# 任务\n正文\n", encoding="utf-8")
        pilot_driver, main_account = _ledger_modules()
        # 先占住登记处冻结号，证明新号不会和历史号/已占号相撞。
        with pilot_driver.account_command_lock(str(data)):
            acct = _account(pilot_driver, main_account, str(data))
            seeded = acct.issue(
                str(FROZEN_REGISTRY_MAX), "seed", "seed",
                {"slot": PLACEHOLDER_SLOT, "line": "LOCAL"}, "Q4",
                idempotency_key=f"issue:{FROZEN_REGISTRY_MAX}:pilot", content="seed",
            )
            if not seeded or seeded.get("code") != 0:
                raise ValueError(f"自测建票失败：{seeded}")
        first = issue("任务一", "宰相", "Q1", book, data_file=str(data))
        second = issue("任务二", "宰相", "Q2", book, data_file=str(data))
        if (first, second) != (str(FROZEN_REGISTRY_MAX + 1), str(FROZEN_REGISTRY_MAX + 2)):
            raise ValueError(f"自测发号不符：{first}, {second}")
        print(f"selftest OK: {first}, {second}")


if __name__ == "__main__":
    selftest()
