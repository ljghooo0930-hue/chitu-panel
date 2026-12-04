#!/usr/bin/env python3
"""清道夫扫除记录写入端 · 钩子（纪委接口规矩第四节第 1 件）。

清理动作的执行方在每次清理完成后跑一次，把一行真记录追加进 sweep-log.jsonl。
用法（东京机上）：
  python3 /root/chitu-panel/tools/sweep-log-append.py --seat work4 --count 3
  python3 /root/chitu-panel/tools/sweep-log-append.py --seat work3-new --count 1

规矩（违反就拒绝写、退出码 2，不许硬写）：
  - seat 只许白名单十个：work、work3-new、work4、work4-new、work5、专席、CO、ZZ、宰相、纪委。
    work-new 不在表里、它的清理别调这个脚本，先报纪委；无对应槽的任务树
    （fill-tags、muse-*、wo-*、cl-* 等）也不写记录——清完直接跳过，不调脚本。
  - count 必须是正整数、必须是本次真清出的件数，不许编；一次清理、一个槽调一次，
    一次清了两个槽调两次，不许并成一行。
  - at 取调用时刻的北京时间；id 按 sw-YYYYMMDD-HHMMSS-序号生成（同一秒内多次调用序号递增），全局唯一。
  - 只追加、不改旧行；文件不存在时新建。写完把写进去的那行原样打印到 stdout 供核对。
"""
import argparse
import datetime as dt
import json
import os
import re
import sys

BJ = dt.timezone(dt.timedelta(hours=8))
SEATS = {"work", "work3-new", "work4", "work4-new", "work5", "专席", "CO", "ZZ", "宰相", "纪委"}
DEFAULT_LOG = "/root/chitu-panel/sweep-log.jsonl"
FMT = "%Y-%m-%d %H:%M:%S"
ID_PREFIX = re.compile(r"^sw-(\d{8})-(\d{6})-(\d+)$")


def main(argv=None):
    ap = argparse.ArgumentParser()
    ap.add_argument("--seat", required=True, help="被清理的槽（白名单十个之一）")
    ap.add_argument("--count", required=True, type=int, help="本次实际清出的件数（正整数）")
    ap.add_argument("--log", default=DEFAULT_LOG, help="扫除记录文件（默认 /root/chitu-panel/sweep-log.jsonl）")
    a = ap.parse_args(argv)
    if a.seat not in SEATS:
        print("拒绝写入：seat %r 不在白名单十个里（work-new 与无对应槽的任务树不写记录，先报纪委）"
              % a.seat, file=sys.stderr)
        return 2
    if a.count < 1:
        print("拒绝写入：count 必须是正整数真数，不许编", file=sys.stderr)
        return 2
    now = dt.datetime.now(BJ)
    stamp = now.strftime("%Y%m%d-%H%M%S")
    seq = 1
    if os.path.exists(a.log):
        try:
            with open(a.log, encoding="utf-8") as fh:
                for line in fh:
                    try:
                        rid = json.loads(line).get("id", "")
                    except ValueError:
                        continue
                    m = ID_PREFIX.match(rid or "")
                    if m and m.group(1) + "-" + m.group(2) == stamp:
                        seq = max(seq, int(m.group(3)) + 1)
        except OSError as e:
            print("拒绝写入：读记录文件失败：%s" % e, file=sys.stderr)
            return 2
    record = {"id": "sw-%s-%02d" % (stamp, seq), "seat": a.seat, "count": a.count,
              "at": now.strftime(FMT), "title": "清道夫清理 %s 清出 %d 项" % (a.seat, a.count)}
    try:
        with open(a.log, "a", encoding="utf-8") as fh:
            fh.write(json.dumps(record, ensure_ascii=False) + "\n")
    except OSError as e:
        print("拒绝写入：追加记录文件失败：%s" % e, file=sys.stderr)
        return 2
    print(json.dumps(record, ensure_ascii=False))
    return 0


if __name__ == "__main__":
    sys.exit(main())
