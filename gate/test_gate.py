"""Offline gate checks. All commands, services, and destinations are fixtures."""
from contextlib import redirect_stderr, redirect_stdout
from datetime import datetime, timedelta
from http.server import BaseHTTPRequestHandler, HTTPServer
import io
import json
from pathlib import Path
import subprocess
import sys
import tempfile
import threading
import unittest
from unittest.mock import patch

import gate
import ledger_issue
from validation import FIRST, validate_book


class ValidationTests(unittest.TestCase):
    def test_valid_books(self):
        sha = "a" * 40
        for book in (
            FIRST + " 查一下灯。",
            "MODE=workspace-write\r\nWTREE=" + sha + "\r\n" + FIRST + "检查仓库。",
            "MODE=workspace-write\n克隆理由：克隆由现行流程豁免。\n" + FIRST + "复核分支。",
            "JW=git CLONE\n" + FIRST,
        ):
            with self.subTest(book=book):
                self.assertEqual(validate_book(book.encode("utf-8-sig")), book)

    def test_invalid_books(self):
        for book, reason in (
            ("MODE=workspace-write\n检查代码。", "第一句"),
            (FIRST + "\n请整仓克隆。", "整仓克隆"),
            (FIRST + "\n请执行 GIT ClOnE。", "git clone"),
            ("MODE=workspace-write\n" + FIRST + "切分支。", "WTREE_MISSING"),
            ("WTREE2=main\n" + FIRST, "WTREE_INVALID_REF"),
            (FIRST + "\n" * 10 + "克隆理由：区域之外", "克隆"),
        ):
            with self.subTest(book=book):
                with self.assertRaisesRegex(ValueError, reason):
                    validate_book(book.encode())


class InjectionTests(unittest.TestCase):
    def test_injection_position_and_byte_count(self):
        payload = (FIRST + "查灯。\r\n后续。\r\n").encode("utf-8")
        delivered = gate.inject_ticket(payload, "777")
        lines = delivered.decode("utf-8").splitlines()
        self.assertEqual(lines[0], FIRST + "查灯。")
        self.assertEqual(lines[1], "JW=777")
        self.assertTrue(lines[2].startswith("后续"))
        self.assertEqual(len(delivered), len(payload) + len(b"JW=777\r\n"))
        self.assertEqual(validate_book(payload), payload.decode("utf-8"))

    def test_existing_jw_replaced_without_duplicate(self):
        payload = ("JW=999\r\n" + FIRST + "查灯。\r\nJW=888\r\n结束。\r\n").encode("utf-8")
        delivered = gate.inject_ticket(payload, "777")
        text = delivered.decode("utf-8")
        self.assertEqual(text.count("JW="), 1)
        self.assertEqual(text, "JW=777\r\n" + FIRST + "查灯。\r\n\r\n结束。\r\n")
        self.assertTrue(text.splitlines()[1].startswith(FIRST))

    def test_first_sentence_unchanged_in_body(self):
        payload = ("MODE=workspace-write\n克隆理由：由流程豁免。\n"
                   + FIRST + "复核。\n").encode("utf-8")
        delivered = gate.inject_ticket(payload, "321")
        lines = delivered.decode("utf-8").splitlines()
        self.assertEqual(lines[:3], ["MODE=workspace-write", "JW=321", "克隆理由：由流程豁免。"])
        self.assertTrue(lines[3].startswith(FIRST))
        self.assertEqual(validate_book(payload), payload.decode("utf-8"))
        self.assertEqual(validate_book(delivered).splitlines()[3], lines[3])

    def test_tokyo_size_uses_injected_bytes(self):
        payload = (FIRST + "查灯。\n").encode("utf-8-sig")
        entry = {"channel": "tokyo", "directory": "/root/handover",
                 "log": "/tmp/gate-delivery.jsonl", "ssh_env": "FAKE_SSH"}
        env = {"FAKE_SSH": json.dumps([sys.executable, "-c", "pass"])}
        seen = {}

        def fake_run(argv, input=None, **kwargs):
            seen["argv"] = argv
            seen["input"] = input
            return subprocess.CompletedProcess(argv, 0, b"", b"")

        with patch.object(gate.subprocess, "run", side_effect=fake_run):
            gate.deliver(env, entry, "默认", "fixture", "777-fixture.md", "777", payload, False)
        delivered = gate.inject_ticket(payload, "777")
        self.assertEqual(seen["input"], delivered)
        self.assertIn(str(len(delivered)), seen["argv"][-1])


class GateTests(unittest.TestCase):
    def _write_issue_module(self, body="return '123'"):
        """假发号驱动：只记调用、不碰任何主账；body 可注入失败路径。"""
        path = self.root / "fake_issue.py"
        call_log = str(self.root / "issue_calls.jsonl")
        path.write_text(
            "import json, pathlib\n"
            f"CALL_LOG = {call_log!r}\n"
            "def issue(title, sender, priority, content_file, **kwargs):\n"
            "    with pathlib.Path(CALL_LOG).open('a', encoding='utf-8') as stream:\n"
            "        stream.write(json.dumps(dict(title=title, sender=sender, priority=priority,\n"
            "                                     content_file=content_file, kwargs=kwargs),\n"
            "                                ensure_ascii=False) + '\\n')\n"
            f"    {body}\n",
            encoding="utf-8",
        )
        self.env["GATE_LEDGER_ISSUE_MODULE"] = str(path)
        return self.root / "issue_calls.jsonl"

    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.root = Path(tmp.name)
        self.book = self.root / "fixture.md"
        self.payload = (FIRST + "写代码。\r\n").encode("utf-8-sig")
        self.book.write_bytes(self.payload)
        self.inbox = self.root / "inbox-codex"
        self.inbox.mkdir()
        (self.root / "inbox-wb").mkdir()
        self.ledger = self.root / "tickets.jsonl"
        self.env = {
            "GATE_FROM_LINE": "fixture", "GATE_QUAD": "重要且紧急",
            "GATE_BOSS_INBOX_ROOT": str(self.root),
            "GATE_LEDGER_JSONL": str(self.ledger),
            # 双保险：即便假驱动漏用，也只能碰隔离目录，绝不碰生产主账。
            "GATE_LEDGER_SERVICE_DIR": str(self.root),
            "GATE_LEDGER_DATA_FILE": str(self.root / "isolated_main_ledger.json"),
        }
        self.issue_calls = self._write_issue_module()

    def run_gate(self, *args):
        output = io.StringIO()
        with redirect_stdout(output), redirect_stderr(output):
            exit_code = gate.main([str(self.book), *args], self.env)
        return exit_code, output.getvalue().splitlines()

    def test_fallback_and_jsonl_and_inbox_bytes(self):
        real_publish = gate.publish

        def verify_order(target, payload, size):
            self.assertTrue(self.ledger.exists())
            real_publish(target, payload, size)

        with patch.object(gate, "publish", side_effect=verify_order):
            code, lines = self.run_gate()
        self.assertEqual(code, 0, lines)
        self.assertEqual(len(lines), 5)
        self.assertEqual(list(self.inbox.iterdir()), [self.inbox / "fixture.txt"])
        delivered = gate.inject_ticket(self.payload, "123")
        self.assertEqual((self.inbox / "fixture.txt").read_bytes(), delivered)
        self.assertEqual(self.book.read_bytes(), self.payload)
        ticket = json.loads(self.ledger.read_text(encoding="utf-8"))
        for key, value in {
            "type": "ticket", "ticket_no": "123", "title": "fixture",
            "from_line": "fixture", "device": "老板电脑", "seat": "CO",
            "task_ref": str(self.book.resolve()), "routing_source": "fallback",
            "finish_deadline": None,
        }.items():
            self.assertEqual(ticket[key], value, key)
        self.assertEqual(datetime.fromisoformat(ticket["start_deadline"])
                         - datetime.fromisoformat(ticket["created_at"]), timedelta(minutes=3))

    def test_model_service_and_submit_backend(self):
        class Model(BaseHTTPRequestHandler):
            def do_POST(self):
                body = json.loads(self.rfile.read(int(self.headers["Content-Length"])))
                route = {"device": "老板电脑", "seat": "WO", "reason": "改用 WO"}
                if body["model"] != "fixture" or self.headers["Authorization"] != "Bearer fixture":
                    self.send_error(400)
                    return
                self.send_response(200)
                self.end_headers()
                self.wfile.write(json.dumps({"choices": [{"message": {
                    "content": json.dumps(route)}}]}).encode())

            def log_message(self, *args):
                pass

        server = HTTPServer(("127.0.0.1", 0), Model)
        worker = threading.Thread(target=server.serve_forever, daemon=True)
        worker.start()
        self.addCleanup(server.server_close)
        self.addCleanup(worker.join)
        self.addCleanup(server.shutdown)
        submitted = self.root / "submitted.json"
        submit_script = (
            "import json,pathlib,sys; pathlib.Path(sys.argv[1]).write_bytes(sys.stdin.buffer.read()); "
            "print(json.dumps(dict(seq=1,committed_at='2026-12-10T00:00:00Z',"
            "bridge_receipt='fixture',error=None)))"
        )
        self.env.update(GATE_AI_URL=f"http://127.0.0.1:{server.server_port}/",
                        GATE_AI_KEY="fixture", GATE_AI_MODEL="fixture",
                        GATE_LEDGER_SUBMIT=json.dumps([sys.executable, "-c", submit_script, str(submitted)]))
        code, lines = self.run_gate()
        self.assertEqual(code, 0, lines)
        ticket = json.loads(submitted.read_bytes())
        self.assertEqual((ticket["seat"], ticket["routing_source"]), ("WO", "ai"))
        self.assertFalse(self.ledger.exists())
        self.assertEqual((self.root / "inbox-wb/fixture.txt").read_bytes(),
                         gate.inject_ticket(self.payload, "123"))

    def test_model_failure_and_timeout_use_fallback(self):
        env = dict(GATE_AI_URL="http://127.0.0.1:1", GATE_AI_KEY="fixture", GATE_AI_MODEL="fixture")
        devices = json.loads((gate.HERE / "devices.json").read_text(encoding="utf-8"))
        with patch.object(gate, "urlopen", side_effect=OSError("fixture")):
            result = gate.route_task(env, devices, FIRST + "写代码。", None)
        self.assertEqual((result[0], result[3]), ("老板电脑", "fallback"))
        self.assertIn("模型调用失败", result[2])
        release = threading.Event()
        completed = threading.Event()

        def block(*args, **kwargs):
            release.wait()
            completed.set()
            raise OSError("fixture")

        with patch.object(gate, "urlopen", side_effect=block), patch.object(gate, "MODEL_TIMEOUT", 0.05):
            try:
                result = gate.route_task(env, devices, FIRST + "检查灯。", None)
            finally:
                release.set()
            self.assertTrue(completed.wait(1))
        self.assertEqual((result[0], result[3]), ("本机", "fallback"))
        self.assertIn("模型超时", result[2])

    def test_ai_legacy_seat_names_are_normalized(self):
        devices = json.loads((gate.HERE / "devices.json").read_text(encoding="utf-8"))
        self.assertEqual(list(devices["老板电脑"]["seats"]), ["CO", "WO"])
        self.assertEqual(gate.normalize_seat("老板电脑", "Codex"), "CO")
        self.assertEqual(gate.normalize_seat("老板电脑", "WB"), "WO")
        self.assertEqual(gate.normalize_seat("本机", "Codex"), "Codex")  # 别的设备不动
        env = dict(GATE_AI_URL="http://fixture/", GATE_AI_KEY="fixture", GATE_AI_MODEL="fixture")
        for legacy, canonical in (("Codex", "CO"), ("WB", "WO")):
            with self.subTest(legacy=legacy):
                route = {"device": "老板电脑", "seat": legacy, "reason": "旧名回退"}

                class FakeResponse:
                    def __enter__(self):
                        return self

                    def __exit__(self, *args):
                        return False

                    def read(self, _size):
                        return json.dumps({"choices": [{"message": {"content": json.dumps(route)}}]}).encode()

                with patch.object(gate, "urlopen", return_value=FakeResponse()):
                    advice, failure = gate.consult(env, devices, "任务书", None)
                self.assertEqual(failure, "")
                self.assertEqual((advice[0], advice[1]), ("老板电脑", canonical))

    def test_ledger_failure_stops_delivery(self):
        self.env["GATE_LEDGER_JSONL"] = str(self.root / "missing" / "tickets.jsonl")
        code, lines = self.run_gate()
        self.assertEqual(code, 1)
        self.assertIn("落票失败", lines[-1])
        self.assertEqual(list(self.inbox.iterdir()), [])

    def test_ledger_issue_failure_stops_before_routing(self):
        self._write_issue_module('raise ValueError("主账建票失败 fixture")')
        with patch.object(gate, "route_task") as route:
            code, lines = self.run_gate()
        self.assertEqual(code, 1)
        self.assertIn("发号失败", lines[-1])
        self.assertIn("主账建票失败", lines[-1])
        route.assert_not_called()
        self.assertFalse(self.ledger.exists())
        self.assertEqual(list(self.inbox.iterdir()), [])
        self.assertFalse((self.root / "isolated_main_ledger.json").exists())

    def test_dry_run_inbox_and_tokyo(self):
        with patch.object(gate, "issue") as issue, patch.object(gate, "publish") as publish:
            for hint, destination in (("代码", "inbox-codex"), ("东京施工", "/root/handover/")):
                code, lines = self.run_gate(hint, "--dry-run")
                self.assertEqual(code, 0, lines)
                self.assertIn(destination, lines[-1])
                self.assertIn(f"{len(self.payload)} 字节", lines[-1])
            issue.assert_not_called()
            publish.assert_not_called()
        self.assertFalse(self.ledger.exists())

    def test_tokyo_adapter_with_fake_ssh(self):
        fake = self.root / "fake_ssh.py"
        fake.write_text(
            "import shlex, subprocess, sys\n"
            "args = shlex.split(sys.argv[1])\n"
            "assert args[0] == 'python3'\n"
            "raise SystemExit(subprocess.call([sys.executable, *args[1:]]))\n",
            encoding="utf-8",
        )
        log = self.root / "delivery.jsonl"
        entry = {"channel": "tokyo", "directory": self.root.as_posix(),
                 "log": str(log), "ssh_env": "FAKE_SSH"}
        env = {"FAKE_SSH": json.dumps([sys.executable, str(fake)])}
        filename = "123-fixture-fixture.md"
        gate.deliver(env, entry, "默认", "fixture", filename, "123", self.payload, False)
        delivered = gate.inject_ticket(self.payload, "123")
        self.assertEqual((self.root / filename).read_bytes(), delivered)
        self.assertFalse((self.root / filename).with_suffix(".tmp").exists())
        self.assertEqual(json.loads(log.read_bytes())["bytes"], len(delivered))

    def test_existing_destination_is_preserved(self):
        target = self.inbox / "fixture.txt"
        target.write_bytes(b"previous")
        code, lines = self.run_gate()
        self.assertEqual(code, 1)
        self.assertIn("投递失败", lines[-1])
        self.assertEqual(target.read_bytes(), b"previous")
        self.assertFalse(target.with_suffix(".tmp").exists())

    def test_quadrant_mapping_to_main_ledger(self):
        for quad, priority in (("重要且紧急", "Q1"), ("重要不紧急", "Q2"),
                               ("紧急不重要", "Q3"), ("不紧急不重要", "Q4")):
            with self.subTest(quad=quad):
                (self.inbox / "fixture.txt").unlink(missing_ok=True)
                self.ledger.unlink(missing_ok=True)
                self.env["GATE_QUAD"] = quad
                code, lines = self.run_gate()
                self.assertEqual(code, 0, lines)
                call = json.loads(self.issue_calls.read_text(encoding="utf-8").splitlines()[-1])
                self.assertEqual((call["title"], call["sender"], call["priority"]),
                                 ("fixture", "fixture", priority))
                self.assertTrue(call["content_file"].endswith("fixture.md"))
                self.assertEqual(call["kwargs"]["data_file"],
                                 str(self.root / "isolated_main_ledger.json"))

    def test_invalid_quadrant_rejected_before_issue(self):
        with self.assertRaisesRegex(ValueError, "四象限无效"):
            gate.issue(self.env, "t", "s", "无效象限", str(self.book))

    def test_non_numeric_ticket_number_stops_gate(self):
        self._write_issue_module("return 'JW-123'")
        with patch.object(gate, "route_task") as route:
            code, lines = self.run_gate()
        self.assertEqual(code, 1)
        self.assertIn("发号失败", lines[-1])
        self.assertIn("纯数字", lines[-1])
        route.assert_not_called()

    def test_wo_keyword_fallback_priority(self):
        devices = json.loads((gate.HERE / "devices.json").read_text(encoding="utf-8"))
        self.assertEqual(devices["老板电脑"]["seats"]["WO"], "inbox-wb")
        env = dict(GATE_AI_URL="http://127.0.0.1:1", GATE_AI_KEY="fixture", GATE_AI_MODEL="fixture")
        with patch.object(gate, "consult", return_value=(None, "模型调用失败")):
            for text, expected in (
                (FIRST + "用 WorkBuddy 处理。", ("老板电脑", "WO")),
                (FIRST + "用 wb 处理。", ("老板电脑", "WO")),
                (FIRST + "WorkBuddy 写代码。", ("老板电脑", "WO")),
                (FIRST + "东京施工 WorkBuddy。", ("东京机", "默认")),
                (FIRST + "写代码。", ("老板电脑", "CO")),
                (FIRST + "检查灯。", ("本机", "默认")),
            ):
                with self.subTest(text=text):
                    device, seat, reason, source = gate.route_task(env, devices, text, None)
                    self.assertEqual((device, seat, source), (*expected, "fallback"))
                    self.assertIn("模型调用失败", reason)


class LedgerIssueTests(unittest.TestCase):
    """真发号模块 + 隔离主账目录；生产 main_ledger.json 全程不参与。"""

    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.root = Path(tmp.name)
        self.data = self.root / "main_ledger.json"
        self.book = self.root / "book.md"
        self.book.write_text(FIRST + "写任务。\n", encoding="utf-8")
        self.pilot, self.accounts = ledger_issue._ledger_modules()

    def _seed(self, number):
        with self.pilot.account_command_lock(str(self.data)):
            acct = ledger_issue._account(self.pilot, self.accounts, str(self.data))
            resp = acct.issue(str(number), "seed", "seed",
                              {"slot": ledger_issue.PLACEHOLDER_SLOT, "line": "LOCAL"}, "Q4",
                              idempotency_key="issue:%s:pilot" % number, content="seed body")
            if not resp or resp.get("code") != 0:
                raise AssertionError(resp)

    def test_numbers_avoid_ledger_and_frozen_registry(self):
        self._seed(ledger_issue.FROZEN_REGISTRY_MAX)
        first = ledger_issue.issue("任务一", "宰相", "Q1", self.book, data_file=str(self.data))
        second = ledger_issue.issue("任务二", "宰相", "Q2", self.book, data_file=str(self.data))
        self.assertEqual(int(first), ledger_issue.FROZEN_REGISTRY_MAX + 1)
        self.assertEqual(int(second), ledger_issue.FROZEN_REGISTRY_MAX + 2)
        check = ledger_issue._account(self.pilot, self.accounts, str(self.data))
        self.assertEqual(check.ledger.tickets[first]["priority_quadrant"], "Q1")
        self.assertEqual(check.ledger.tickets[second]["sender"], "宰相")
        self.assertEqual(check.task_content(first), self.book.read_text(encoding="utf-8-sig").strip())

    def test_registry_max_override_is_honored(self):
        self._seed(9000)
        number = ledger_issue.issue("任务", "宰相", "Q1", self.book,
                                    data_file=str(self.data), registry_max="9005")
        self.assertEqual(int(number), 9006)

    def test_concurrent_issue_gets_distinct_numbers(self):
        results, errors = [], []

        def worker(index):
            try:
                results.append(ledger_issue.issue("并行%d" % index, "宰相", "Q1",
                                                  self.book, data_file=str(self.data)))
            except Exception as error:  # noqa: BLE001 - 收集并发异常统一断言
                errors.append(error)

        threads = [threading.Thread(target=worker, args=(index,)) for index in range(2)]
        for thread in threads:
            thread.start()
        for thread in threads:
            thread.join()
        self.assertFalse(errors, errors)
        self.assertEqual(len(results), 2)
        self.assertNotEqual(results[0], results[1])
        self.assertEqual(sorted(map(int, results)),
                         [ledger_issue.FROZEN_REGISTRY_MAX + 1, ledger_issue.FROZEN_REGISTRY_MAX + 2])

    def test_readback_mismatch_raises(self):
        with patch.object(self.accounts.LocalMainAccount, "task_content", return_value="错误正文"):
            with self.assertRaisesRegex(ValueError, "回读"):
                ledger_issue.issue("任务", "宰相", "Q1", self.book, data_file=str(self.data))

    def test_empty_body_raises_before_issue(self):
        empty = self.root / "empty.md"
        empty.write_text("  \n", encoding="utf-8")
        with self.assertRaisesRegex(ValueError, "正文为空"):
            ledger_issue.issue("任务", "宰相", "Q1", empty, data_file=str(self.data))
        self.assertFalse(self.data.exists())


if __name__ == "__main__":
    unittest.main()
