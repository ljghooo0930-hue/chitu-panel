# 老板电脑监工回执补丁

## 逐处改动

1. 新增 `Write-PlatformReceipt`，按 `CHITU_RECEIPT_DEVICE` 或机器名填写设备，沿用 Codex 为 CO、WorkBuddy 为 WO 的席位映射。异常正文压成一行。将写入器退出码及成功时的序号记入监工日志，提交故障由写入器处理，监工继续执行任务。
2. 认领时保留原 START 状态和共同台账调用。把云台 `start` 接在原任务书读取处，检查前十行的数字 `JW=`，同一首部出现多条时沿用监工取最后一条的规则。缺号或读取失败时用任务文件名去扩展名。云台回执在门禁检查和子进程启动前发出。
3. 门禁拒绝、WTREE 指令拒绝与顶层 catch 将原因交给 END。END 汇总异常、超时、非零退出及 WorkBuddy 缺成功结果，统一写一次 `stuck`。成功写 `done`，引用本次生成的 `outbox/<任务名>.result.txt` 绝对路径。
4. `receipt.ps1` 是 PowerShell 写入及补发入口，调用同包的 r1 Python 核心，由 `platform/store.py` 提交并校验确认，由 SQLite 保存待发回执。Windows PowerShell 5.1 通过显式参数编码传递中文、引号、空格和尾部反斜杠。原监工继续调用现有共同台账记录 START/END。部署只涉及 PowerShell 副本和工具文件，沿用当前启动方式。

## 纪委部署

在监工空档先对照现场版本。交付副本取自 `C:/Users/Administrator/muse-dispatch/run-task.ps1`，原件 SHA-256 为 `732c49a910e3c22dfb706a9d886a3461e475d0d4397cbc6f2d91d607ec836c87`。若现场已演进，将上列接点移植到当时版本。替换前留存现场脚本备份。副本使用 UTF-8 BOM 和 CRLF。

- 将 `receipts-kit/receipt.py`、`receipts-kit/supervisor/receipt.ps1` 与基点的 `platform/model.py`、`platform/store.py` 按仓内相对布局放入监工根目录。部署后的监工副本位于根目录 `run-task.ps1`，从同根 `receipts-kit/supervisor/receipt.ps1` 读取工具。写入器默认用 `py.exe -3`，也可用 `CHITU_RECEIPT_PYTHON` 指定 Python 3.11 可执行文件绝对路径。
- 将本目录 `submit.json` 作为配置样板。默认配置在写入器同目录，也可由监工进程使用 `CHITU_RECEIPT_CONFIG` 或手工调用使用 `-Config` 指定。首项换成实际 Windows OpenSSH 路径，在目标前补齐纪委批准的身份、主机密钥校验及代理参数，再换成实际东京 SSH 目标和新开通的云台专库提交入口。按入口的实际调用方式调整尾部参数。该命令从 stdin 读一条 UTF-8 回执 JSON，在 stdout 返回含正整数 `seq`、非空 `committed_at` 和 `bridge_receipt`、且 `error` 为 null 的确认。
- 写入器默认队列为 `%LOCALAPPDATA%/ChituReceipts/supervisor.sqlite3`。可用 `CHITU_RECEIPT_QUEUE` 或 `-Queue` 指定同一持久文件，并授予监工账户访问权。收到完整确认时退出 0、打印序号。未确认重试一次，仍失败时入队并退出 1。参数或队列操作故障返回 2。已知提交序号但交付异常的记录由纪委按序号核对，避免自动重写该条。
- 恢复后以监工账户运行 `& .\receipts-kit\supervisor\receipt.ps1 -Flush`。使用与监工相同的配置及队列。核验补发输出序号、专库可回读原记录以及待发条目清除。

先用隔离夹具运行 `py -3 -B -m unittest discover -s receipts-kit -v`。开通后用纪委批准的专库验活票核对 `start` 与成功 `done`、成果引用及失败 `stuck`，并核对监工日志的序号、票号与专库记录。保留假通道用于断线与补发试验。
