# 云台记录合同 v1

使用 Python 3.11 自测。在仓库根目录运行 `py -3 -B -m unittest discover -s platform -v`，其他平台可用 `python3`。调用方将本目录加入模块搜索路径，例如在独立进程设置 `PYTHONPATH` 为本目录的绝对路径，按下列示例导入模块。

## 门写票

```python
from store import JsonlStore

ledger = JsonlStore("events.jsonl")
ledger.append({
    "type": "ticket", "ticket_no": "T1", "title": "验灯", "from_line": "门",
    "device": "dev-1", "seat": "A", "created_at": "2026-12-10T09:00:00+08:00",
    "start_deadline": "2026-12-10T09:05:00+08:00", "finish_deadline": None,
    "task_ref": "tasks/T1.md",
})
```

票号由门分配。无席位时用 `None`，回执的 `by_seat` 同理。时刻须带时区，按实际时刻比较，同刻以追加顺序为准。JSONL 后端在同一文件锁内校验顺序和票号后追加 UTF-8 记录，返回从 1 开始的事件序号。预先创建文件所在目录。

共同台账提交方用 `CommonLedgerStore({"submit": [程序路径, 参数]})` 替换 `ledger`。命令从标准输入读一条 UTF-8 JSON，标准输出须返回正整数 `seq`、非空 `committed_at`、非空 `bridge_receipt` 和 `error: null`。和现行提交脚本一致，若已拿到确认回执，随后出现的传输错误仍算送达。其余失败抛出 `SubmissionError`，可查 `receipt`，重试前先核对是否已落账。提交适配器做单事件校验。全局票号、顺序、纠错引用由共同台账接入方验收。读取方从接入方取得按序排列的云台事件。

## 设备写回执

```python
ledger.append({
    "type": "receipt", "ticket_no": "T1", "kind": "start",
    "at": "2026-12-10T09:01:00+08:00", "by_device": "dev-1",
    "by_seat": "A", "note": "开始验灯", "result_ref": None,
})
```

`done` 必须填成果引用。字段错误抛出 `model.ValidationError`。写错时追加 `{"type": "correction", "at": 更正时间, "replaces": 云台流内序号, "replacement": 完整替换事件}`。流内序号从 1 开始，引用当前有效记录，同票号同类型。若再次更正，引用上次更正的序号。更正票保留发票时刻，更正回执用更正时刻，作为该票最新回执生效。历史原文保留。

## 面板读状态

```python
from datetime import timedelta
from state import project

view = project(ledger.read(), "2026-12-10T09:02:00+08:00",
               stale_after=timedelta(days=1), seats=[("dev-1", "A"), ("dev-1", "B")])
```

输出含 `tickets`、`devices` 和 `seats`。票状态值为 `issued`、`working`、`stuck`、`done`、`start_overdue`、`finish_overdue`。最后回执为卡住或完工时优先显示该状态。两个期限同时超时，主状态显示开工超时，两个期限标志分别保留。灯按票的分配席位汇总，亮优先于卡住。最新回执仍为开工或进展时，票的期限标志和在干标志可同时成立。灯值为 `on`、`stuck`、`off`、`gray`。调用方传入闲置阈值与已知席位清单，阈值示例为一天。未出现过或已达到闲置阈值的席位显示灰。设备灯应用相同规则。

## 盯守产出待报清单

```python
from watch import scan

reported_keys = set()  # 调用方从已报记录恢复
batch = scan(ledger.read(), "2026-12-10T09:11:00+08:00", reported_keys)
pending = batch["pending"]
active_keys = batch["active_keys"]
```

清单每项包含票号、类别、原因、关键时刻和去重键。追加事件后即可扫描，时间推进时也要扫描。以 `active_keys` 更新未销账告警，告警条件解除即从活动清单移除。调用方仅在确认处理待报项后保存其 `dedup_key` 到已报记录，跨轮保留以保证同票同类只报一次。骨架仅返回待报数据。
