# 通用回执命令

阶段交货。当前可用标准库和假提交命令离线验证。生产部署需由纪委提供符合 platform/README.md 的回执入口。已核查的东京旧入口仅保存旧事件字段，直接提交云台回执会被拒绝。

## 配置与运行

将 receipts-kit/ 与基点的 platform/ 并列放在设备的工具目录，使用 Python 3.11。提交配置用 UTF-8 JSON，含一个 submit 参数数组，首项为程序路径，其余各项为独立参数。程序从标准输入读取一条完整回执 JSON，标准输出返回 platform/README.md 约定的确认对象。

```sh
python3 receipts-kit/receipt.py --config /path/to/approved.json --ticket T1 --kind start --device D1 --seat A --note '已开工'
python3 receipts-kit/receipt.py --config /path/to/approved.json --ticket T1 --kind progress --device D1 --seat A --note '完成隔离自测'
python3 receipts-kit/receipt.py --config /path/to/approved.json --ticket T1 --kind stuck --device D1 --seat A --note '等待回执入口'
python3 receipts-kit/receipt.py --config /path/to/approved.json --ticket T1 --kind done --device D1 --seat A --note '已交付' --result-ref 'deliverable.md'
python3 receipts-kit/receipt.py flush --config /path/to/approved.json
```

开工在认领后写，进展在有新证据时写，卡住写具体原因，完工附成果引用。无席位时省略 --seat。可用 CHITU_RECEIPT_CONFIG 指定配置，也可通过 --queue 或 CHITU_RECEIPT_QUEUE 指定本地待发文件，默认是用户目录下的 .chitu-receipts/pending.sqlite3。各独立台账使用各自的待发文件。

标准输出的每行数字为已确认的 seq。首次未确认会重试一次，两次未确认后回执保留原始时刻与正文，进入本地 SQLite 待发文件，退出码为 1。恢复后用相同配置及队列运行 flush，按待发顺序处理。暂时失败（传输超时、连接失败、无确认回执）保留当前及后续条目并停队等下轮；云台明确返回校验错误（`receipt precedes ticket`、`chronological order`、字段校验失败等）属永久拒绝，把该行连同拒绝原因和移入时刻写入同库 `dead_letter` 表并从待发删除，继续处理下一行。拿不准一律按暂时失败处理（宁停不丢）。若接收端明确返回了已提交 seq 但送达失败，保留待发项和远端序号，主管按原序号恢复送达，再核销对应待发条目。确认丢失且接收端没有给出 seq 时，现有 store 接口无法查询或去重，重试和补发存在重复追加的可能。对账时按原票号、时刻及正文核对。输入错误或队列操作失败返回 2。

## 隔离验活

在工作树根运行 `python3 -B -m unittest discover -s receipts-kit -v`。Windows 可改用 `py -3 -B`。测试各自创建临时配置、假提交程序和待发文件。
