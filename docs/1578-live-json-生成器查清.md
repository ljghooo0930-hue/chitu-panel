# live.json 生成器查清（1578 第一步，work-temp-ruling，2026-12-04 北京）

## 结论
- **归谁**：Muse 机器上的“Muse assistant line”（tailscale 主机名 `muse`，100.105.50.108；SSH 钥匙注释 `hatch`，指纹 SHA256:wDAuYwPGd/qToATI77n+d6ZvIBPwIt5ycwoRxhiaMA4）。
- **在哪**：**算 live.json 的代码在 Muse 机器上，不在东京。** 东京上没有生成脚本：cron 只有 dog-heartbeat，没有 systemd 定时器，也没有常驻进程；/root 下所有 .sh/.py/.mjs/.cjs 都搜过 `generatedEpoch`、`live refresh`，只有面板自己读它的 js 命中。
- **怎么触发**：Muse 那边约每分钟一轮：
  1. 经 SSH 把算好的 JSON 写到东京 `/tmp/live.json.new`；
  2. 约 6 秒后，再经 SSH 送一段 `python3 - <<PYEOF` 内联脚本在东京执行（全文见下）。脚本比 `seatsHash`：没变且距上次不到 300 秒就 `skip: unchanged`；否则 `cp` 到 `/root/chitu-panel/live.json`，`git commit -m "live refresh"`，`pull --rebase`，`push origin main`。
  3. 所以仓里大约每 5 分钟一笔“live refresh”，作者 `Muse assistant line <muse-assistant@localhost>`。
- `api/workbench`、`api/operations`（“data refresh”）也是同一个作者、同一条通道推的，同类机制。
- 同一条通道也直接改代码：2026-12-04 04:30（北京）曾执行 `cp /tmp/court-animation.js court-animation.js && cp /tmp/studio.js studio.js && git … add … commit` 推 main。**studio.js 正被 Muse 线直接在 main 上改**，本单的 scene 骨架只推分支，合入时要和 Muse 线对齐。

## 证据（东京当场抓的）
- `/var/log/auth.log`：刷新时刻前后都是 100.105.50.108 的 publickey 登录（hatch），每分钟多次。
- 进程快照（04:30–04:42 北京轮询抓的）：`SSH_CONNECTION=100.105.50.108 … 100.125.180.82 22`，命令为上面那段内联 python，以及 `git-receive-pack 'ljghooo0930-hue/chitu-panel.git'`。
- `/tmp/live.json.new` 的修改时刻比提交早约 6 秒。

内联脚本（抓到的原文，原样照录）：
```
import json, os, subprocess, sys, time
new = json.load(open("/tmp/live.json.new"))
cur_path = "/root/chitu-panel/live.json"
push = True
if os.path.exists(cur_path):
    try:
        cur = json.load(open(cur_path))
        if cur.get("seatsHash") == new.get("seatsHash") and time.time() - cur.get("generatedEpoch", 0) < 300:
            push = False
    except Exception:
        pass
if not push:
    print("skip: unchanged"); sys.exit(0)
subprocess.run(["cp", "/tmp/live.json.new", cur_path], check=True)
os.chdir("/root/chitu-panel")
# git add live.json / commit "live refresh" / pull --rebase / push origin main（失败重试一次）
```

## 对 events 接线的影响
- 东京这边没有生成器可改，按 1578 规定：**不硬改，不另起写入者**。events 做成独立模块 `tools/registry_events.py`，用登记处副本单测验通，**未接线**。
- **建议接线法（要 Muse 线配合，一行改动）**：在上面内联脚本的 `cp` 之前加一步
  `python3 /root/chitu-panel/tools/registry_events.py --db /root/handover/登记处/登记表.sqlite --inbox /root/handover --merge /tmp/live.json.new`
  把 events 合进 new。
  - 登记处 sqlite 就在东京，Muse 那边读不到，所以 events 只能在东京这一步算。
  - 注意：`seatsHash` 只管席位，events 变了不会触发推送，所以要么把 events 纳入比对，要么接受最长 5 分钟的延迟。
