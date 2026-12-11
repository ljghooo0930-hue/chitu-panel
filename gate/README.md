# 门核心

从仓库根目录运行。任务书按监工的 UTF-8 口径验单，验单始终使用原书字节。投递副本在第一行之后注入一行 `JW=<登记号>`（落在前十行内，供监工回执对票）；原书前十行已有 `JW=` 行时改为替换该行，不出现两行。第一句正文仍是正文第一句。投递与东京 `publish.py` 的字节数均按注入后的副本核对。可选的第二个位置参数是分派提示。五步逐一输出，失败返回 1。

**席位命名**：老板电脑两席以云台/监工回执的 CO（inbox-codex）与 WO（inbox-wb）为准，devices.json 键名与兜底返回一律用这两个名字；东京机与本机的席位名不动。AI 若返回旧名 Codex/WB，门按设备白名单归一到 CO/WO 后再验席位合法性并落票——旧名指的是同一物理席位，归一后落票、回执、面板三处口径一致，也不会因一次模型旧名回退把可派的单整单丢掉；其他陌生席位名仍按非法分派拒绝。

**预览**使用关键词兜底并显示目标路径和字节数。配置设备根目录后可查看完整 inbox 路径。东京文件名在预览中使用登记号占位。

    py -3 -B gate/gate.py "D:/待验/任务书.md" "写代码" --dry-run

**真跑**由纪委验收后手动执行。

    py -3 -B gate/gate.py "D:/待派/任务书.md" "写代码"

## 配置

| 环境变量 | 用途 |
| --- | --- |
| GATE_FROM_LINE | 发件线，必填 |
| GATE_QUAD | 必填，取 重要且紧急、重要不紧急、紧急不重要、不紧急不重要 之一 |
| GATE_TITLE | 可选标题，默认用任务书文件名去扩展名 |
| GATE_JW_COMMAND | 可选 JSON 命令数组。Windows 默认用本机 Python 运行 %LOCALAPPDATA%/jw-registry/jw-remote.py。其他平台需配置能调用东京登记处 jw 的命令 |
| GATE_LEDGER_JSONL | JSONL 路径，先建好父目录 |
| GATE_LEDGER_SUBMIT | 如配置，使用云台共同台账提交后端。值为 JSON 命令数组，回执遵循 platform/README.md |
| GATE_FINISH_DEADLINE | 可选完工期限，带时区的 ISO 8601 时间 |
| GATE_AI_URL、GATE_AI_KEY、GATE_AI_MODEL | 完整的 Chat Completions 地址、Bearer 密钥和模型名。三项齐全才调用。模型输出 device、seat、reason。等待上限 5 秒 |
| GATE_BOSS_INBOX_ROOT | 老板电脑监工的绝对根目录，包含 inbox-codex 和 inbox-wb |
| GATE_LOCAL_INBOX_ROOT | 本机投递根目录，须由纪委确认并指向本机提供的 inbox-codex 的父目录 |
| GATE_TOKYO_SSH | JSON 命令数组，含 SSH 可执行程序、批处理模式、禁止分配终端、指定身份、严格主机校验、known_hosts 和目标用户地址等实参，按现场补齐端口和代理参数。门附加远程命令并通过标准输入传任务书 |

发号调用 jw new，不传正文。登记处返回的第一行是票号，第二行是登记文件名。监工用原任务书文件名去扩展名作任务名，发布为 .txt。东京用登记文件名发布到 /root/handover/，然后追加一行 gate-delivery.jsonl。两路都经同目录 .tmp 写入、核对字节数，再改名。

兜底先匹配东京施工关键词，再匹配代码施工关键词，其余分派本机。本机登记项复用 inbox 适配器，实际接收路径须由纪委确认。预览跳过登记处、模型调用、落票及文件发布，真跑的 AI 分派可能与预览不同。

登记处和外部后端的写入可能已经生效，即使响应在传输中断开。遇超时或后续步骤失败，先核对登记号、云台和目标通道。东京发布后如果日志追加失败，按报错路径核对文件和记录。门不自动重试，也不回滚已经发出的号或已经落下的票。

## 离线自测

    py -3 -B -m unittest discover -s gate -v
