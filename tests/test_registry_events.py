"""registry_events 单测：全用临时库和临时收件夹，不碰真登记处。
跑法：python3 -m unittest discover -s tests -p 'test_*.py'
"""
import json
import os
import sqlite3
import sys
import tempfile
import unittest

sys.path.insert(0, os.path.join(os.path.dirname(__file__), "..", "tools"))
import registry_events as RE  # noqa: E402

SCHEMA = """
CREATE TABLE 登记表(号 INTEGER PRIMARY KEY, 标题 TEXT NOT NULL, 发件 TEXT NOT NULL, 状态 TEXT NOT NULL, 认领槽 TEXT,
  截止 TEXT, 停放条件 TEXT, 凭据指针 TEXT, 文件名 TEXT NOT NULL UNIQUE, 发号时刻 TEXT NOT NULL, 认领时刻 TEXT, 象限 TEXT,
  回 INTEGER, 补记时刻 TEXT, 完工时刻 TEXT, 补记人 TEXT);
CREATE TABLE 状态变更(序号 INTEGER PRIMARY KEY, 号 INTEGER NOT NULL, 原状态 TEXT NOT NULL, 新状态 TEXT NOT NULL,
  认领槽 TEXT NOT NULL, 凭据指针 TEXT NOT NULL, 修改时刻 TEXT NOT NULL);
"""
NOW = "2026-12-04 05:00:00"


class Fixture:
    def __init__(self):
        self.dir = tempfile.mkdtemp()
        self.db = os.path.join(self.dir, "登记表.sqlite")
        self.con = sqlite3.connect(self.db)
        self.con.executescript(SCHEMA)

    def letter(self, no, title, at, recipient=None, state="已发号", slot=None, claimed=None, quad="重要不紧急", reply=None):
        name = "%d-%s.md" % (no, title)
        with open(os.path.join(self.dir, name), "w", encoding="utf-8") as fh:
            fh.write("档位：绿\n" + ("收件：%s\n" % recipient if recipient is not None else "") + "正文\n")
        self.con.execute("insert into 登记表(号,标题,发件,状态,认领槽,文件名,发号时刻,认领时刻,象限,回) values(?,?,?,?,?,?,?,?,?,?)",
                         (no, title, "宰相", state, slot, name, at, claimed, quad, reply))

    def change(self, seq, no, new, slot, at, old="已认领"):
        self.con.execute("insert into 状态变更 values(?,?,?,?,?,?,?)", (seq, no, old, new, slot, "{}", at))

    def sweep(self, text):
        path = os.path.join(self.dir, "sweep-log.jsonl")
        with open(path, "w", encoding="utf-8") as fh:
            fh.write(text)
        return path

    def run(self, now=NOW, sweep=None):
        self.con.commit()
        return RE.compute(self.db, self.dir, now, sweep)


class RegistryEventsTest(unittest.TestCase):
    def setUp(self):
        self.f = Fixture()
        # 一个已知席位：work4 认领过东西
        self.f.letter(1, "旧令", "2026-12-01 10:00:00", "work4", state="完成", slot="work4", claimed="2026-12-01 10:05:00")

    def test_done_change_in_window_has_seq_and_slot(self):
        self.f.letter(2, "某令", "2026-12-04 03:00:00", "work4", state="完成", slot="work4", claimed="2026-12-04 03:10:00")
        self.f.change(10, 2, "完成", "work4", "2026-12-04 04:50:00")
        ev = self.f.run()
        done = [e for e in ev["recent"] if e["kind"] == "done"]
        self.assertEqual(done, [{"key": "chg:10", "seq": 10, "no": 2, "kind": "done", "seat": "work4",
                                 "at": "2026-12-04 04:50:00", "title": "某令", "closes": None}])
        self.assertEqual(ev["cursor"], 10)

    def test_window_is_30_minutes(self):
        self.f.letter(2, "某令", "2026-12-04 03:00:00", "work4", state="完成", slot="work4")
        self.f.change(11, 2, "完成", "work4", "2026-12-04 04:29:59")
        self.f.change(12, 2, "完成", "work4", "2026-12-04 04:30:00")
        keys = [e["key"] for e in self.f.run()["recent"]]
        self.assertNotIn("chg:11", keys)
        self.assertIn("chg:12", keys)

    def test_cursor_counts_all_changes_even_outside_window(self):
        self.f.change(99, 1, "完成", "work4", "2026-12-01 11:00:00")
        ev = self.f.run()
        self.assertEqual(ev["cursor"], 99)
        self.assertEqual([e for e in ev["recent"] if e["key"] == "chg:99"], [])

    def test_issue_and_claim_come_from_registry_timestamps(self):
        self.f.letter(3, "新令", "2026-12-04 04:40:00", "work4", state="已认领", slot="work4", claimed="2026-12-04 04:45:00")
        kinds = {(e["key"], e["kind"], e["seat"]) for e in self.f.run()["recent"]}
        self.assertIn(("issue:3", "issue", "work4"), kinds)
        self.assertIn(("claim:3", "claim", "work4"), kinds)

    def test_reject_by_title_and_by_void(self):
        self.f.letter(4, "生图核查打回-自己修", "2026-12-04 04:41:00", "work4", reply=1)
        self.f.letter(5, "某件", "2026-12-04 01:00:00", "work4", state="作废", slot="work4")
        self.f.change(13, 5, "作废", "work4", "2026-12-04 04:42:00")
        by = {e["key"]: e for e in self.f.run()["recent"]}
        self.assertEqual((by["issue:4"]["kind"], by["issue:4"]["seat"]), ("reject", "work4"))
        self.assertEqual(by["chg:13"]["kind"], "reject")

    def test_receipt_mentioning_reject_is_not_reject_and_not_piled(self):
        self.f.letter(6, "回执-回4-打回已修", "2026-12-04 04:43:00", "宰相", reply=4)
        ev = self.f.run()
        by = {e["key"]: e for e in ev["recent"]}
        self.assertEqual(by["issue:6"]["kind"], "issue")
        self.assertNotIn("宰相", ev["pile"])

    def test_pile_counts_unclaimed_named_letters_with_oldest(self):
        self.f.letter(7, "甲", "2026-12-04 01:00:00", "work4")
        self.f.letter(8, "乙", "2026-12-03 22:00:00", "work4（东京空槽，纪委直递）")
        self.f.letter(9, "丙", "2026-12-04 02:00:00", "work4", state="已认领", slot="work4")
        self.assertEqual(self.f.run()["pile"]["work4"], {"count": 2, "oldestAt": "2026-12-03 22:00:00"})

    def test_any_slot_unknown_or_missing_recipient_is_null(self):
        self.f.letter(10, "甲", "2026-12-04 04:50:00", "CL（任一空槽落锤）")
        self.f.letter(11, "乙", "2026-12-04 04:50:00", "东京任一空槽")
        self.f.letter(12, "丙", "2026-12-04 04:50:00", "演习池")
        self.f.letter(13, "丁", "2026-12-04 04:50:00", None)
        ev = self.f.run()
        seats = {e["no"]: e["seat"] for e in ev["recent"] if e["kind"] == "issue"}
        self.assertEqual([seats[n] for n in (10, 11, 12, 13)], [None, None, None, None])
        # 补件 1：收件解析不出的信进中央公案桶，不凭空消失。
        self.assertEqual(ev["pile"], {"公案": {"count": 4, "oldestAt": "2026-12-04 04:50:00"}})

    def test_recipient_before_cc_only(self):
        self.f.letter(14, "令-甲", "2026-12-04 04:50:00", "宰相；抄 work4")  # 1581：宰相桌只算行动件，标题带「令」
        self.assertEqual(self.f.run()["pile"], {"宰相": {"count": 1, "oldestAt": "2026-12-04 04:50:00"}})

    def test_zaixiang_pile_counts_only_action_originals(self):
        # 1581 第一段：宰相桌混入无回字段的汇报件，只数要宰相办的原件，oldestAt 也只取原件。
        self.f.letter(30, "里程碑1-D1零花费完工已推", "2026-12-03 01:00:00", "宰相")        # 无回字段汇报件（最老）
        self.f.letter(31, "核对回执-储备活6-只核不改", "2026-12-03 02:00:00", "宰相")      # 无回字段汇报件
        self.f.letter(32, "开工报-续跑全量回归", "2026-12-03 02:30:00", "宰相")            # 无回字段汇报件
        self.f.letter(33, "判卷结论", "2026-12-03 02:40:00", "宰相", reply=1)              # 有回字段
        self.f.letter(34, "请宰相裁-合入三处语义冲突", "2026-12-03 05:00:00", "宰相")      # 需认领原件
        self.f.letter(35, "令-某线开工", "2026-12-03 06:00:00", "宰相")                    # 需认领原件
        self.f.letter(36, "说明一件事", "2026-12-03 00:30:00", "宰相")                    # 无回复标记也无行动标记：不算
        self.f.letter(37, "里程碑2-已推", "2026-12-03 03:00:00", "work4")                 # 其他席位口径不变：照算
        pile = self.f.run()["pile"]
        self.assertEqual(pile["宰相"], {"count": 2, "oldestAt": "2026-12-03 05:00:00"})
        self.assertEqual(pile["work4"], {"count": 1, "oldestAt": "2026-12-03 03:00:00"})

    def test_urgent_only_new_unclaimed_urgent(self):
        self.f.letter(15, "急", "2026-12-04 04:55:00", "work4", quad="重要且紧急")
        self.f.letter(16, "急但已认领", "2026-12-04 04:55:00", "work4", quad="重要且紧急", state="已认领", slot="work4")
        self.f.letter(17, "急但旧", "2026-12-04 03:00:00", "work4", quad="重要且紧急")
        self.f.letter(18, "不急", "2026-12-04 04:55:00", "work4")
        self.assertEqual(self.f.run()["urgent"], [{"no": 15, "seat": "work4", "at": "2026-12-04 04:55:00"}])

    def test_future_rows_ignored_and_recent_sorted(self):
        self.f.letter(19, "晚", "2026-12-04 04:59:00", "work4")
        self.f.letter(20, "早", "2026-12-04 04:31:00", "work4")
        self.f.letter(21, "未来", "2026-12-04 05:10:00", "work4")
        keys = [e["key"] for e in self.f.run()["recent"]]
        self.assertEqual(keys, ["issue:20", "issue:19"])

    def test_merge_keeps_other_fields_and_reads_db_read_only(self):
        live = os.path.join(self.f.dir, "live.json.new")
        with open(live, "w", encoding="utf-8") as fh:
            json.dump({"generatedAt": "x", "seats": [{"name": "work4"}], "seatsHash": "h"}, fh)
        self.f.con.commit()
        os.chmod(self.f.db, 0o444)
        RE.main(["--db", self.f.db, "--inbox", self.f.dir, "--now", NOW, "--merge", live])
        data = json.load(open(live, encoding="utf-8"))
        self.assertEqual((data["seats"], data["seatsHash"]), ([{"name": "work4"}], "h"))
        self.assertEqual(sorted(data["events"]), ["cursor", "generatedAt", "issueCursor", "pile",
                                                 "recent", "rejectToday", "urgent", "windowMinutes"])


class SweepTest(unittest.TestCase):
    """扫除记录写入端：sweep-log.jsonl 只取 30 分钟窗口内、白名单席位的行拼进 recent。"""
    NOW = "2026-12-04 05:00:00"

    def setUp(self):
        self.f = Fixture()
        self.f.letter(1, "旧令", "2026-12-01 10:00:00", "work4", state="完成", slot="work4",
                      claimed="2026-12-01 10:05:00")

    def sweep_run(self, text, now=None):
        return self.f.run(now or self.NOW, self.f.sweep(text))

    def test_sweep_in_window_exact_shape(self):
        ev = self.sweep_run(
            '{"id": "sw-20261204-045000-01", "seat": "work4", "count": 12,'
            ' "at": "2026-12-04 04:50:00", "title": "清道夫清理 work4 清出 12 项"}\n')
        sw = [e for e in ev["recent"] if e["kind"] == "sweep"]
        self.assertEqual(sw, [{"key": "sweep:sw-20261204-045000-01", "seq": None, "no": None,
                               "kind": "sweep", "seat": "work4", "at": "2026-12-04 04:50:00",
                               "title": "清道夫清理 work4 清出 12 项", "count": 12}])

    def test_sweep_window_edges(self):
        ev = self.sweep_run("\n".join([
            '{"id": "s1", "seat": "work4", "count": 1, "at": "2026-12-04 04:29:59",'
            ' "title": "清道夫清理 work4 清出 1 项"}',
            '{"id": "s2", "seat": "work4", "count": 1, "at": "2026-12-04 04:30:00",'
            ' "title": "清道夫清理 work4 清出 1 项"}',
            '{"id": "s3", "seat": "work4", "count": 1, "at": "2026-12-04 05:00:00",'
            ' "title": "清道夫清理 work4 清出 1 项"}',
            '{"id": "s4", "seat": "work4", "count": 1, "at": "2026-12-04 05:00:01",'
            ' "title": "清道夫清理 work4 清出 1 项"}',
        ]) + "\n")
        keys = {e["key"] for e in ev["recent"] if e["kind"] == "sweep"}
        self.assertEqual(keys, {"sweep:s2", "sweep:s3"})

    def test_sweep_same_id_emitted_once(self):
        ev = self.sweep_run("\n".join([
            '{"id": "dup", "seat": "work4", "count": 3, "at": "2026-12-04 04:40:00",'
            ' "title": "清道夫清理 work4 清出 3 项"}',
            '{"id": "dup", "seat": "work4", "count": 3, "at": "2026-12-04 04:41:00",'
            ' "title": "清道夫清理 work4 清出 3 项"}',
        ]) + "\n")
        self.assertEqual([e for e in ev["recent"] if e["key"] == "sweep:dup"],
                         [{"key": "sweep:dup", "seq": None, "no": None, "kind": "sweep",
                           "seat": "work4", "at": "2026-12-04 04:40:00",
                           "title": "清道夫清理 work4 清出 3 项", "count": 3}])

    def test_sweep_bad_rows_skipped_without_crashing(self):
        ev = self.sweep_run("\n".join([
            '{"id": "bad-seat", "seat": "work-new", "count": 5, "at": "2026-12-04 04:45:00",'
            ' "title": "清道夫清理 work-new 清出 5 项"}',
            '{"seat": "work4", "count": 2, "at": "2026-12-04 04:45:00",'
            ' "title": "清道夫清理 work4 清出 2 项"}',
            'not json at all',
            '{"id": "no-count", "seat": "work4", "at": "2026-12-04 04:40:00",'
            ' "title": "清道夫清理 work4 清出 4 项"}',
        ]) + "\n")
        sw = [e for e in ev["recent"] if e["kind"] == "sweep"]
        self.assertEqual(sw, [{"key": "sweep:no-count", "seq": None, "no": None, "kind": "sweep",
                               "seat": "work4", "at": "2026-12-04 04:40:00",
                               "title": "清道夫清理 work4 清出 4 项"}])

    def test_sweep_leaves_other_outputs_untouched(self):
        self.f.letter(2, "某令", "2026-12-04 03:00:00", "work4", state="完成", slot="work4",
                      claimed="2026-12-04 03:10:00")
        self.f.change(10, 2, "完成", "work4", "2026-12-04 04:50:00")
        base = self.f.run()
        ev = self.sweep_run(
            '{"id": "sw1", "seat": "work4", "count": 7, "at": "2026-12-04 04:55:00",'
            ' "title": "清道夫清理 work4 清出 7 项"}\n')
        for k in ("cursor", "issueCursor", "pile", "urgent", "rejectToday"):
            self.assertEqual(ev[k], base[k], k)
        self.assertEqual([e for e in ev["recent"] if e["kind"] != "sweep"], base["recent"])
        self.assertEqual([e["key"] for e in ev["recent"] if e["kind"] == "sweep"], ["sweep:sw1"])

    def test_sweep_missing_file_no_crash(self):
        ev = self.f.run(sweep=os.path.join(self.f.dir, "no-such-sweep.jsonl"))
        self.assertEqual([e for e in ev["recent"] if e["kind"] == "sweep"], [])


if __name__ == "__main__":
    unittest.main()
