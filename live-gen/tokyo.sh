#!/usr/bin/env bash
# 东京通道封装：ssh/scp 统一走既有 Tailscale 代理（ProxyCommand 必须整段引号）。
set -euo pipefail
KEY=/home/hatch/.ssh/id_ed25519
KH=/home/hatch/.ssh/known_hosts
PX="python3 /home/hatch/workspace/tools/ts_connect.py %h %p"
case "$1" in
  ssh)
    shift
    exec ssh -i "$KEY" -o IdentitiesOnly=yes -o UserKnownHostsFile="$KH" -o "ProxyCommand=$PX" root@100.125.180.82 "$@"
    ;;
  scp)
    shift
    exec scp -i "$KEY" -o IdentitiesOnly=yes -o UserKnownHostsFile="$KH" -o "ProxyCommand=$PX" "$@"
    ;;
esac
