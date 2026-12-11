# Muse 本机各线写云台回执

在纪委选定的工具目录按仓内布局放置 `receipts-kit/receipt.py` 和基点的 `platform/model.py`、`platform/store.py`，使用 Python 3.11。纪委另定云台配置文件路径。下方以 `~/dispatch-clockstamp/platform-receipt-config.json` 举例，沿用现行桥接配置的 `submit` 数组形状，现行 `bridge-alert-config.json` 仍供原通道使用。

```json
{
  "submit": [
    "/usr/bin/ssh",
    "-i", "<纪委批准的身份文件>",
    "-o", "UserKnownHostsFile=<纪委批准的主机密钥文件>",
    "-o", "StrictHostKeyChecking=yes",
    "<纪委批准的东京 SSH 目标>",
    "/usr/bin/python3",
    "<待纪委开通后替换为云台专库提交入口>",
    "submit"
  ]
}
```

部署时填入实际身份文件、主机密钥文件和 SSH 目标，按批准的链路补上代理参数，并换成专库入口的实际路径和参数。提交进程从 stdin 接收一条 UTF-8 回执 JSON，stdout 回传正整数 `seq`、非空 `committed_at` 和 `bridge_receipt`，以及值为 null 的 `error`。

在工具目录运行，示例中的票号、设备、席位和成果引用换成实际值。无席位时省略 `--seat`。

```sh
export CHITU_RECEIPT_CONFIG="$HOME/dispatch-clockstamp/platform-receipt-config.json"
python3 receipts-kit/receipt.py --ticket 1201 --kind start --device muse --seat CO --note '已认领'
python3 receipts-kit/receipt.py --ticket 1201 --kind progress --device muse --seat CO --note '已完成隔离自测'
python3 receipts-kit/receipt.py --ticket 1201 --kind stuck --device muse --seat CO --note '等待专库入口'
python3 receipts-kit/receipt.py --ticket 1201 --kind done --device muse --seat CO --note '已交付' --result-ref 'delivery.md'
python3 receipts-kit/receipt.py flush
```

也可用 `--config` 指定配置。未确认重试一次，再失败进入 `~/.chitu-receipts/pending.sqlite3`。若同账户向多个专库写入，各库使用自己通过 `--queue` 或 `CHITU_RECEIPT_QUEUE` 指定的队列。恢复时用原配置和原队列补发。开通后由纪委用专库验活票写一条回执，拿到序号后在专库回读完整字段。
