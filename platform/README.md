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

票号由门分配。无席位时用 `None`，回执的 `by_seat` 同理。时刻须带时区，按实际时刻比较，同刻以追加顺序为准。时序只约束同一票号：票在前、回执不早于本票发票时刻、同票回执不倒退；不同票之间不要求全局递增，旧票回执可在本票之后落库。`replay` 按时刻输出有效记录，故乱序到达与按时间排序到达的状态推导一致。JSONL 后端在同一文件锁内校验票号和同票时序后追加 UTF-8 记录，返回从 1 开始的事件序号。预先创建文件所在目录。

专用台账提交方使用 `CommonLedgerStore("sender.json")`。配置文件为 UTF-8 JSON，`submit` 是命令数组，`timeout` 是秒数（默认 25），`queue` 和 `receipts` 分别是待发和确认回执路径（默认 `.pending.jsonl` 和 `.receipts.jsonl`）。队列及回执的相对路径以配置目录为基准，命令建议用绝对路径。预先创建数据目录并赋予提交进程写权限。

命令从标准输入读一条 UTF-8 JSON。只有正整数 `seq`、非空白 `committed_at`、非空白 `bridge_receipt`、`error: null` 齐备才算确认送达，超时和非零退出也采用同一判据。确认回执追加到本地回执文件，日志写入错误由标准错误报告，已确认事件仍按成功处理。未确认事件落盘后抛出 `SubmissionError`。队列有积压时后续事件按顺序入队，由 `flush` 提交。补发时暂时失败（传输超时、连接失败、无确认回执）到首个失败项即停，已确认的队首逐条移除；云台明确返回校验错误的毒行移入同库 `dead_letter` 表（含原事件、拒绝原因、移入时刻）并继续下一行，拿不准按暂时失败处理。各提交进程应共用同一配置和锁文件。若接收端已写入但回执丢失，发送端无法从现有协议判断是否落账，补发前须核对专用库与回执日志。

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

## 命令

以下命令从仓库根目录执行。读取命令默认使用当前系统时刻，测试或回放时可另传 `--now`（带时区的 ISO 8601）。

```sh
python3 -B platform/store.py submit --config /path/to/sender.json < event.json
python3 -B platform/store.py flush --config /path/to/sender.json
python3 -B platform/watch.py --sqlite /path/to/events.sqlite3 --dedup-state /path/to/watch-state.json
python3 -B platform/state.py --sqlite /path/to/events.sqlite3 --output /path/to/platform-state.json
```

读取命令也可用 `--jsonl /path/to/events.jsonl`。SQLite 以只读模式打开，按从 1 开始的连续 `seq` 读取 `raw`，保持更正引用与 JSONL 一致。盯守命令在标准输出生成清单，生成后将本轮待报键记入历史并刷新活动键。历史键跨轮保留，告警解除后自动从活动清单移除。发布命令在输出目录写临时文件后整份替换目标文件。

## 专用库和提交入口

在目标机器用部署方指定的服务账户预建目录和专用 SQLite 数据库，执行以下建表语句：

```sql
CREATE TABLE events(seq INTEGER PRIMARY KEY, raw TEXT NOT NULL, stored_at TEXT NOT NULL);
```

将经过认证的提交入口连接到 `python3 -B /path/to/platform/store.py receive --sqlite /path/to/events.sqlite3`。入口必须原样转交 UTF-8 标准输入和标准输出，诊断写标准错误。接收器对整条流校验并在 SQLite 事务中写入事件，提交事务后才输出确认回执。接收账户需要数据库及所在目录的写权限。盯守和发布用各自的输出目录，事件读取只需读权限。先在隔离库验证票、回执和读回状态，再安排实际入口切换。
