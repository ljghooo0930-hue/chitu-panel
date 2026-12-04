#!/usr/bin/env bash
# 实时值班表流水线：生成 live.json → 有变化才经东京克隆提交推送。
# 变化口径：席位状态哈希变了就推；没变但线上那份已超过 5 分钟旧，也推一份保鲜。
set -euo pipefail
cd "$(dirname "$0")"
python3 gen_live.py --out live.json >/dev/null

./tokyo.sh scp live.json root@100.125.180.82:/tmp/live.json.new >/dev/null
./tokyo.sh ssh 'python3 - <<PYEOF
import hashlib, json, os, subprocess, sys, time
# 1581 接线：先在东京用登记处真数据算 events 段合进 new，再算 eventsHash 一并纳入变化比对
subprocess.run(["python3", "/root/chitu-panel/tools/registry_events.py",
                "--db", "/root/handover/登记处/登记表.sqlite",
                "--inbox", "/root/handover",
                "--merge", "/tmp/live.json.new"], check=True)
new = json.load(open("/tmp/live.json.new"))
ev = {k: v for k, v in (new.get("events") or {}).items() if k != "generatedAt"}
new["eventsHash"] = hashlib.sha256(json.dumps(ev, ensure_ascii=False, sort_keys=True).encode("utf-8")).hexdigest()
with open("/tmp/live.json.new", "w", encoding="utf-8") as fh:
    json.dump(new, fh, ensure_ascii=False, indent=1)
cur_path = "/root/chitu-panel/live.json"
push = True
if os.path.exists(cur_path):
    try:
        cur = json.load(open(cur_path))
        if cur.get("seatsHash") == new.get("seatsHash") and cur.get("eventsHash") == new.get("eventsHash") and time.time() - cur.get("generatedEpoch", 0) < 300:
            push = False
    except Exception:
        pass
if not push:
    print("skip: unchanged")
    sys.exit(0)
subprocess.run(["cp", "/tmp/live.json.new", cur_path], check=True)
os.chdir("/root/chitu-panel")
def git(*a):
    return subprocess.run(["git", "-c", "user.name=Muse assistant line",
                           "-c", "user.email=muse-assistant@localhost", *a],
                          capture_output=True, text=True)
git("add", "live.json")
r = git("commit", "-m", "live refresh")
git("pull", "--rebase", "origin", "main")
r = git("push", "origin", "main")
if r.returncode != 0:
    git("pull", "--rebase", "origin", "main")
    r = git("push", "origin", "main")
    if r.returncode != 0:
        print("push failed:", r.stderr[-300:]); sys.exit(1)
print("pushed")
PYEOF'

# 第二批接线（1581 events 段的下行）：把东京已合好 events 段的 live.json 拉回本机
# public/，4173 的朝堂页 fetch("./live.json") 才吃得到 seats+events。拉失败只警告，
# 不许拖垮已完成的推送；页面侧有 10 分钟过期口径，旧文件不会被当新鲜数用。
./tokyo.sh scp root@100.125.180.82:/root/chitu-panel/live.json ../public/live.json >/dev/null \
  || echo "warn: live.json pull-back failed" >&2
