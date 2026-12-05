#!/usr/bin/env python3
"""赤兔面板 live.json 的 events 段（1578，照施工图 1506 柱 1）。

只读登记处 sqlite（登记表、状态变更），算出：
  cursor       状态变更最大序号（页面按它去重；首次加载只记游标不补放）
  issueCursor  登记表最大号（issue/claim 事件不在状态变更里，页面去重用 key）
  recent       最近 30 分钟事件 [{key, seq, no, kind, seat, at, title}]；done 事件另带 closes
               （被翻完成的那封是回执时＝它关的原件号，原件翻完成＝null，补件 2）；
               issue 事件认得出老板直派时另带 fromBoss=true（补件 4）；
               sweep 事件另见 read_sweep_log（扫除记录写入端）：读 sweep-log.jsonl，
               只取 at 落在 30 分钟窗口内、seat 在白名单里的行，按 at 排进 recent
  pile         {席位: {count, oldestAt}}，未认领、指名给该席的信（宰相桌只算要宰相办的原件，见 needs_claim_by_report_seat）；
               收件人解析不出、又挂不到任何已立案头（「回」为空或指向不存在的号）的信另进 pile["公案"] 桶（同 {count, oldestAt} 形状），面板画到中央公案上（第二批补件 1；公案口径纪委定：能挂到原案的回信归原案、不进公案）
  urgent       [{no, seat, at}]，30 分钟内新发号、重要且紧急、还没认领
  rejectToday  {day, count}，当日（北京自然日）封驳总数：状态变更进作废＋新发号标题带封驳词（补件 3）
  pile         {席位: {count, oldestAt}}，未认领、指名给该席的信（宰相桌只算要宰相办的原件，见 needs_claim_by_report_seat）；
               收件人解析不出、又挂不到任何已立案头（「回」为空或指向不存在的号）的信另进 pile["公案"] 桶（同 {count, oldestAt} 形状），面板画到中央公案上（第二批补件 1；公案口径纪委定：能挂到原案的回信归原案、不进公案）
  urgent       [{no, seat, at}]，30 分钟内新发号、重要且紧急、还没认领
  rejectToday  {day, count}，当日（北京自然日）封驳总数：状态变更进作废＋新发号标题带封驳词（补件 3）

kind：
  done    状态变更 新状态=完成（seat=变更行的认领槽）
  claim   登记表 认领时刻落在窗口里（认领不进状态变更表，只能从这里取）
  issue   登记表 发号时刻落在窗口里
  reject  状态变更进了「作废/重复件作废」；或新发号的信标题含「打回/驳回/封驳/退回」（seat=收件人，即被打回的一方）
seat 取认领槽；没有就从信正文「收件：」行解析；解析不出、写「任一空槽」、或收件不是已知席位的记 null（页面不上桌）。

用法：
  registry_events.py --db 登记表.sqlite --inbox /root/handover            # 打印 events JSON
  registry_events.py --db … --inbox … --merge /tmp/live.json.new          # 合进 live.json（原子替换）
  --now "2026-12-04 04:30:00"  指定北京时间（测试用）
  --sweep /path/to/sweep-log.jsonl  指定扫除记录文件（不给时默认取本脚本所在仓根下的
  sweep-log.jsonl，即东京 /root/chitu-panel/sweep-log.jsonl；文件不存在则无 sweep 事件）
时间一律北京时间字符串 "YYYY-MM-DD HH:MM:SS"，与登记处一致。
"""
import argparse
import datetime as dt
import json
import os
import re
import sqlite3
import sys
import tempfile

WINDOW_MIN = 30
REJECT_WORDS = ("打回", "驳回", "封驳", "退回")
VOID_STATES = ("作废", "重复件作废")
FIXED_SEATS = {"宰相", "纪委", "老板", "CL", "CO", "ZZ", "主聊天", "work"}
# 扫除记录写入端（纪委接口规矩第三节）：seat 只许面板认得的这十个；不在表里的不演、不猜。
SWEEP_SEATS = {"work", "work3-new", "work4", "work4-new", "work5", "专席", "CO", "ZZ", "宰相", "纪委"}
FMT = "%Y-%m-%d %H:%M:%S"
BJ = dt.timezone(dt.timedelta(hours=8))
RECIPIENT = re.compile(r"^\s*(?:-\s*)?收件\s*[：:]\s*(.*)$")


def beijing_now():
    return dt.datetime.now(BJ).strftime(FMT)


def is_reject_title(title):
    return any(w in (title or "") for w in REJECT_WORDS)


def parse_recipient(text, known):
    """「收件：」行 → 席位名或 None。"""
    seg = re.split(r"抄|发件", text, maxsplit=1)[0]
    if "任一" in seg:
        return None
    name = re.split(r"[（(，,。；;、\s]", seg.strip(), maxsplit=1)[0].strip()
    return name if name in known else None


def head_lines(inbox, filename, cache):
    """信正文前 40 行（缓存）；读不到返回 []。"""
    if filename not in cache:
        try:
            with open(os.path.join(inbox, filename), encoding="utf-8") as fh:
                cache[filename] = [line for _, line in zip(range(40), fh)]
        except OSError:
            cache[filename] = []
    return cache[filename]


def recipient_of(inbox, filename, known, cache):
    for line in head_lines(inbox, filename, cache):
        m = RECIPIENT.match(line)
        if m:
            return parse_recipient(m.group(1), known)
    return None


# 1581 第一段（老板定，照纪委建议）：只对收件席位「宰相」——回复/汇报件不算堆，明确要宰相办的原件才算。
REPORT_SEAT = "宰相"
REPORT_MARK = re.compile(r"回执|审结|审冻|裁定|裁\d{3,}|冻结件|复述|判分|判定|判卷|核对|收讫|开工报|总回执|里程碑|已收照办|落锤"
                         r"|(?:^|[-·\s#：:])(?:收|回)\d{3,}")
ACTION_MARK = re.compile(r"请|令|派单|施工单|任务书|核查单|催办|认领|待办")


def head_text(lines):
    """正文开头：去掉空行后的前 5 行。"""
    return "\n".join([l.strip() for l in lines if l.strip()][:5])


def needs_claim_by_report_seat(row, lines):
    """宰相桌：回字段非空、或标题/正文开头带回复汇报标记 → 无须认领（False）；
    没有这些标记、且标题/正文开头明确要求办理的原件 → 计入（True）；两样都没有的也不计入。"""
    if row["回"] is not None:
        return False
    head = head_text(lines)
    if REPORT_MARK.search(row["标题"] or "") or REPORT_MARK.search(head):
        return False
    return bool(ACTION_MARK.search(row["标题"] or "") or ACTION_MARK.search(head))


def is_receipt(row):
    # 回执行（回某号且标题带「回执」）永远停在已发号（1407），不算谁桌上的待收信。
    return row["回"] is not None and "回执" in (row["标题"] or "")


def attaches_to_case(row, rows):
    """回信挂靠原案：登记表「回」非空、且指向登记表里实有的号 → 能挂到原案。
    公案口径（纪委定）：公案只算收件人认不出、又挂不到任何已立案头的信；
    能挂到原案的回信归原案，不进公案。"""
    return row["回"] is not None and row["回"] in rows


def is_boss_direct(row):
    """能认出老板直派的信（补件 4）：登记表「发件」就是老板本人，
    或标题明写「老板原话」（宰相转达老板原话的派单）。认不出不标，不猜。"""
    return row["发件"] == "老板" or "老板原话" in (row["标题"] or "")


def default_sweep_path():
    """扫除记录文件默认位置：本脚本所在仓的根目录下 sweep-log.jsonl。
    东京部署时即 /root/chitu-panel/sweep-log.jsonl。"""
    return os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))),
                        "sweep-log.jsonl")


def read_sweep_log(path, since, now, seats=SWEEP_SEATS):
    """读扫除记录（append-only jsonl，一行一个对象），拼成 sweep 事件。
    只取 at 落在 30 分钟窗口 [since, now] 内、seat 在白名单里的行；同一 id 只吐一次
    （取文件里第一次出现的那行）；count 是整数才带进事件，缺了面板按标题「清出 N 项」兜底。
    文件不存在、行坏了、字段不全，都跳过不炸——扫除记录永不拖垮 events 生成。"""
    events = []
    if not path:
        return events
    try:
        fh = open(path, encoding="utf-8")
    except OSError:
        return events
    seen = set()
    with fh:
        for line in fh:
            line = line.strip()
            if not line:
                continue
            try:
                row = json.loads(line)
            except ValueError:
                continue
            if not isinstance(row, dict):
                continue
            rid = row.get("id")
            seat = row.get("seat")
            at = row.get("at")
            title = row.get("title")
            if not rid or not isinstance(rid, str) or rid in seen:
                continue
            if seat not in seats:
                continue
            if not at or not isinstance(at, str) or not (since <= at <= now):
                continue
            if not title or not isinstance(title, str):
                continue
            seen.add(rid)
            event = {"key": "sweep:" + rid, "seq": None, "no": None, "kind": "sweep",
                     "seat": seat, "at": at, "title": title}
            count = row.get("count")
            if isinstance(count, int) and not isinstance(count, bool):
                event["count"] = count
            events.append(event)
    return events


def compute(db_path, inbox, now=None, sweep_path=None, ledger_sweep_path=None):
    now = now or beijing_now()
    since = (dt.datetime.strptime(now, FMT) - dt.timedelta(minutes=WINDOW_MIN)).strftime(FMT)
    con = sqlite3.connect("file:" + db_path + "?mode=ro", uri=True)
    con.row_factory = sqlite3.Row
    try:
        rows = {r["号"]: r for r in con.execute("select * from 登记表")}
        changes = list(con.execute("select * from 状态变更 where 修改时刻>=? and 修改时刻<=? order by 序号", (since, now)))
        cursor = con.execute("select coalesce(max(序号),0) from 状态变更").fetchone()[0]
        # 补件 3：当日封驳计数要全天口径，30 分钟窗口给不了，单独按自然日查状态变更。
        day_start = now[:10] + " 00:00:00"
        day_voids = con.execute(
            "select count(*) from 状态变更 where 修改时刻>=? and 修改时刻<=? and 新状态 in (%s)"
            % ",".join("?" * len(VOID_STATES)), (day_start, now, *VOID_STATES)).fetchone()[0]
    finally:
        con.close()
    known = FIXED_SEATS | {r["认领槽"] for r in rows.values() if r["认领槽"]}
    cache = {}

    def seat_of(row):
        return row["认领槽"] or recipient_of(inbox, row["文件名"], known, cache)

    recent = []
    for c in changes:
        row = rows.get(c["号"])
        if c["新状态"] == "完成":
            kind = "done"
        elif c["新状态"] in VOID_STATES:
            kind = "reject"
        else:
            continue
        event = {"key": "chg:%d" % c["序号"], "seq": c["序号"], "no": c["号"], "kind": kind,
                 "seat": c["认领槽"] or (seat_of(row) if row else None), "at": c["修改时刻"],
                 "title": row["标题"] if row else ""}
        if kind == "done":
            # 补件 2：被翻完成的那封若是回执（登记表「回」非空），带上它关的原件号；
            # 原件翻完成 closes=null。面板据此判原件/回执，不再靠标题猜。
            event["closes"] = row["回"] if row else None
        recent.append(event)
    for no, r in rows.items():
        if since <= (r["发号时刻"] or "") <= now:
            kind = "reject" if is_reject_title(r["标题"]) and not is_receipt(r) else "issue"
            seat = recipient_of(inbox, r["文件名"], known, cache) if kind == "reject" else seat_of(r)
            event = {"key": "issue:%d" % no, "seq": None, "no": no, "kind": kind,
                     "seat": seat, "at": r["发号时刻"], "title": r["标题"]}
            if kind == "issue" and is_boss_direct(r):
                event["fromBoss"] = True
            recent.append(event)
        if r["认领时刻"] and since <= r["认领时刻"] <= now:
            recent.append({"key": "claim:%d" % no, "seq": None, "no": no, "kind": "claim",
                           "seat": r["认领槽"], "at": r["认领时刻"], "title": r["标题"]})
    # 扫除记录写入端：sweep 事件只追加进 recent；pile/urgent/rejectToday/cursor/issueCursor
    # 一字不动（扫除不减信堆）。sweep_path 为 None 时不读扫除记录（库调用方默认无 sweep 事件；
    # 命令行入口 main() 会代入 default_sweep_path()）。
    recent.extend(read_sweep_log(sweep_path, since, now))
    # The timeout executor is a system producer without a human seat.
    recent.extend(read_sweep_log(ledger_sweep_path, since, now, seats={None}))
    recent.sort(key=lambda e: (e["at"], e["key"]))

    pile, urgent = {}, []
    for no, r in sorted(rows.items()):
        if r["状态"] != "已发号" or is_receipt(r):
            continue
        seat = recipient_of(inbox, r["文件名"], known, cache)
        if seat is None and attaches_to_case(r, rows):
            # 收件人虽解析不出，但这封是回信、「回」能挂到登记表里实有的原案：
            # 归原案，不进公案（纪委公案口径：只算认不出又挂不到案头的信）。
            continue
        if seat is None:
            # 收件人解析不出（写「任一空槽」、收件名不在已知席位里）、又挂不到
            # 任何已立案头：进中央公案桶，不许凭空消失（第二批补件 1，纪委已裁）。
            p = pile.setdefault("公案", {"count": 0, "oldestAt": r["发号时刻"]})
            p["count"] += 1
            p["oldestAt"] = min(p["oldestAt"], r["发号时刻"])
        elif seat != REPORT_SEAT or needs_claim_by_report_seat(r, head_lines(inbox, r["文件名"], cache)):
            p = pile.setdefault(seat, {"count": 0, "oldestAt": r["发号时刻"]})
            p["count"] += 1
            p["oldestAt"] = min(p["oldestAt"], r["发号时刻"])
        if r["象限"] == "重要且紧急" and since <= (r["发号时刻"] or "") <= now:
            urgent.append({"no": no, "seat": seat, "at": r["发号时刻"]})
    # 补件 3：当日封驳＝今日状态变更进作废 ＋ 今日新发号标题带封驳词（非回执），
    # 与 recent 里 reject 事件同口径、只是窗口放全天。
    reject_today = day_voids + sum(
        1 for r in rows.values()
        if day_start <= (r["发号时刻"] or "") <= now and is_reject_title(r["标题"]) and not is_receipt(r))
    return {"generatedAt": now, "windowMinutes": WINDOW_MIN, "cursor": cursor,
            "issueCursor": max(rows) if rows else 0, "recent": recent, "pile": pile, "urgent": urgent,
            "rejectToday": {"day": now[:10], "count": reject_today}}


def merge_into(path, events):
    with open(path, encoding="utf-8") as fh:
        data = json.load(fh)
    data["events"] = events
    fd, tmp = tempfile.mkstemp(dir=os.path.dirname(os.path.abspath(path)), prefix=".events-")
    with os.fdopen(fd, "w", encoding="utf-8") as fh:
        json.dump(data, fh, ensure_ascii=False, indent=1)
    os.replace(tmp, path)


def main(argv=None):
    ap = argparse.ArgumentParser()
    ap.add_argument("--db", required=True)
    ap.add_argument("--inbox", required=True)
    ap.add_argument("--now")
    ap.add_argument("--merge")
    ap.add_argument("--sweep", default=None,
                    help="扫除记录文件路径；不给时默认取本脚本所在仓根下的 sweep-log.jsonl")
    a = ap.parse_args(argv)
    sweep_path = a.sweep if a.sweep is not None else default_sweep_path()
    ledger_sweep_path = os.path.join(os.path.dirname(default_sweep_path()),
                                     ".git", "ledger-sweep-log.jsonl")
    events = compute(a.db, a.inbox, a.now, sweep_path, ledger_sweep_path)
    if a.merge:
        merge_into(a.merge, events)
    else:
        json.dump(events, sys.stdout, ensure_ascii=False, indent=1)
        sys.stdout.write("\n")


if __name__ == "__main__":
    main()
