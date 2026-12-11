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
            "GATE_JW_COMMAND": json.dumps([sys.executable, "-c",
                "import sys; assert sys.argv[1:] == ['new','--title=fixture',"
                "'--from=fixture','--quad=重要且紧急']; print('123\\n123-fixture-fixture.md')"]),
            "GATE_FROM_LINE": "fixture", "GATE_QUAD": "重要且紧急",
            "GATE_BOSS_INBOX_ROOT": str(self.root),
            "GATE_LEDGER_JSONL": str(self.ledger),
        }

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

    def test_registry_failure_stops_before_routing(self):
        self.env["GATE_JW_COMMAND"] = json.dumps([sys.executable, "-c", "print('bad')"])
        with patch.object(gate, "route_task") as route:
            code, lines = self.run_gate()
        self.assertEqual(code, 1)
        self.assertIn("发号失败", lines[-1])
        route.assert_not_called()
        self.assertFalse(self.ledger.exists())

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


if __name__ == "__main__":
    unittest.main()
