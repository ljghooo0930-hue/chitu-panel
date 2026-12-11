# 东京各席写云台回执

把 `receipts-kit/tokyo/`、`receipts-kit/receipt.py` 与基点的 `platform/model.py`、`platform/store.py` 按仓内相对布局放入纪委选定的工具目录，使用 Python 3.11。把本目录的 `submit.json` 填成纪委开通的云台专库提交命令数组，替换解释器或客户端、入口及命令尾部参数。缺省读取本目录的 `submit.json`，也可通过 `--config` 或 `CHITU_RECEIPT_CONFIG` 指定。命令从 stdin 接收 UTF-8 JSON，在 stdout 返回符合平台契约的确认。

在工具目录运行，替换示例票号、设备、席位、文字及成果引用。认领后写开工，有新增证据时写进展，阻塞时写具体原因，完工时附可查的成果引用。

```sh
python3 receipts-kit/tokyo/receipt.py --ticket 1201 --kind start --device tokyo --seat A --note '已认领'
python3 receipts-kit/tokyo/receipt.py --ticket 1201 --kind progress --device tokyo --seat A --note '已完成配置核对'
python3 receipts-kit/tokyo/receipt.py --ticket 1201 --kind stuck --device tokyo --seat A --note '等待入口开通'
python3 receipts-kit/tokyo/receipt.py --ticket 1201 --kind done --device tokyo --seat A --note '已交付' --result-ref 'delivery.md'
```

输出正整数序号表示确认成功。未确认重试一次，仍失败时进入本地 SQLite 待发文件。默认路径是 `~/.chitu-receipts/pending.sqlite3`。如共用账户但面向不同专库，部署时用 `CHITU_RECEIPT_QUEUE` 或 `--queue` 区分队列。恢复后用相同配置及队列执行 `python3 receipts-kit/tokyo/receipt.py flush`，并按输出序号回读。部署验活由纪委使用专库验活票核对四种回执及完工成果引用。
