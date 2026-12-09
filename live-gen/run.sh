#!/usr/bin/env bash
# 实时值班表流水线：生成 live.json → 有变化才经东京克隆提交推送。
# 变化口径：席位状态哈希变了就推；没变但线上那份已超过 5 分钟旧，也推一份保鲜。
set -euo pipefail
cd "$(dirname "$0")"
publish_stage=prepare
publish_outcome=failed
publish_log=${CHITU_LIVE_PUBLISH_LOG:-"$PWD/publish-rounds.log"}
release_outcome=not-run
features_outcome=not-run
live_outcome=not-run
log_round() {
    local code=$?
    printf '%s stage=%s outcome=%s exit=%s release=%s live=%s features=%s\n' "$(date -u +%FT%TZ)" \
        "$publish_stage" "$publish_outcome" "$code" \
        "$release_outcome" "$live_outcome" "$features_outcome" >>"$publish_log"
}
trap log_round EXIT
# 发布链 release feed：从登记处原表与终验回执原件生成 operations 的 release 节数据（state/release-feed.json）。
# 失败只警告、沿用上一轮产物（面板按新鲜度口径显示），不许拖垮值班表推送。
if node ../release-feed-gen.mjs; then
    release_outcome=generated
else
    release_outcome=generate-failed
    echo "warn: release feed gen failed" >&2
fi
publish_stage=generate-live
python3 gen_live.py --out live.json >/dev/null

publish_stage=upload-live
./tokyo.sh scp live.json root@100.125.180.82:/tmp/live.json.new >/dev/null
publish_stage=publish-live
live_result=$(./tokyo.sh ssh 'python3 - <<PYEOF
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
        compared = ("seatsHash", "eventsHash", "pc3SampleEpoch", "pc3PullEpoch", "localBridgeEpoch")
        if all(cur.get(key) == new.get(key) for key in compared) and time.time() - cur.get("generatedEpoch", 0) < 300:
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
def checked(stage, *args):
    result = git(*args)
    if result.returncode:
        print(stage + " failed: " + result.stderr[-300:], file=sys.stderr)
        sys.exit(result.returncode)

checked("stage-live", "add", "live.json")
diff = git("diff", "--cached", "--quiet", "--", "live.json")
if diff.returncode == 1:
    checked("commit-live", "commit", "-m", "live refresh", "--", "live.json")
elif diff.returncode != 0:
    sys.exit(diff.returncode)
checked("rebase-live", "pull", "--rebase", "origin", "main")
if git("push", "origin", "main").returncode:
    checked("retry-rebase-live", "pull", "--rebase", "origin", "main")
    checked("retry-push-live", "push", "origin", "main")
print("pushed")
PYEOF')
case "$live_result" in
    pushed) live_outcome=published ;;
    'skip: unchanged') live_outcome=unchanged ;;
    *) publish_stage=validate-publish-receipt; exit 1 ;;
esac

# 第二批接线（1581 events 段的下行）：把东京已合好 events 段的 live.json 拉回本机
# public/，4173 的朝堂页 fetch("./live.json") 才吃得到 seats+events。拉失败只警告，
# 不许拖垮已完成的推送；页面侧有 10 分钟过期口径，旧文件不会被当新鲜数用。
publish_stage=download-live
./tokyo.sh scp root@100.125.180.82:/root/chitu-panel/live.json ../public/live.json >/dev/null

# The Windows main ledger owns publication of panel-feed.json.

# 等你定静态供数（2026-12-05 纪委单）：panel-features 与 /api/panel-features 同源推导
# → public/panel-features.json，与 live.json 同路发 Pages，补纯静态站没有接口时
# 等你定永远空壳的缺口。失败只警告，不许拖垮值班表推送。
# 回滚＝删本段＋删 public/panel-features.json；live.json 链一字未动。
if ! node panel-features-gen.mjs ../public/panel-features.json >/dev/null; then
  features_outcome=generate-failed
elif ! ./tokyo.sh scp ../public/panel-features.json root@100.125.180.82:/tmp/panel-features.json.new >/dev/null; then
  features_outcome=upload-failed
elif features_result=$(./tokyo.sh ssh 'python3 - <<PYEOF
import json, os, subprocess, sys, time
new_path = "/tmp/panel-features.json.new"
cur_path = "/root/chitu-panel/panel-features.json"
def canon(p):
    d = json.load(open(p))
    d.pop("generated_at", None)
    return json.dumps(d, ensure_ascii=False, sort_keys=True).encode("utf-8")
# Validate the incoming file before comparing it or replacing the published copy.
canon(new_path)
push = True
try:
    if os.path.exists(cur_path) and canon(cur_path) == canon(new_path) \
            and time.time() - os.path.getmtime(cur_path) < 600:
        push = False
except Exception:
    pass
if not push:
    print("unchanged"); raise SystemExit(0)
subprocess.run(["cp", new_path, cur_path], check=True)
os.chdir("/root/chitu-panel")
def git(*a):
    return subprocess.run(["git", "-c", "user.name=Muse assistant line",
                           "-c", "user.email=muse-assistant@localhost", *a],
                          capture_output=True, text=True)
def checked(*args):
    result = git(*args)
    if result.returncode:
        print(result.stderr[-300:], file=sys.stderr)
        sys.exit(result.returncode)

checked("add", "panel-features.json")
diff = git("diff", "--cached", "--quiet", "--", "panel-features.json")
if diff.returncode == 1:
    checked("commit", "-m", "panel features refresh", "--", "panel-features.json")
elif diff.returncode != 0:
    sys.exit(diff.returncode)
checked("pull", "--rebase", "origin", "main")
if git("push", "origin", "main").returncode:
    checked("pull", "--rebase", "origin", "main")
    checked("push", "origin", "main")
print("published")
PYEOF'); then
  case "$features_result" in
    published|unchanged) features_outcome=$features_result ;;
    *) features_outcome=invalid-receipt ;;
  esac
else
  features_outcome=publish-failed
fi
case "$features_outcome" in
  published|unchanged) ;;
  *) echo "warn: panel features $features_outcome" >&2 ;;
esac

publish_stage=live
publish_outcome=$live_outcome
