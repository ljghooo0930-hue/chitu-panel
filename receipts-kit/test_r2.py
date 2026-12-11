"""Isolated tests for the shipped Tokyo CLI and supervisor copy."""
from contextlib import closing
import json
import os
from pathlib import Path
import re
import shutil
import sqlite3
import subprocess
import sys
import tempfile
import unittest


KIT = Path(__file__).resolve().parent
PS = shutil.which("powershell.exe")
FAKE_SUBMIT = """\
import json
from pathlib import Path
import sys

data = Path(sys.argv[1])
event = json.load(sys.stdin.buffer)
with (data / "attempts.jsonl").open("a", encoding="utf-8") as log:
    log.write(json.dumps(event) + "\\n")
if (data / "offline").exists():
    sys.exit(1)
count = len((data / "attempts.jsonl").read_bytes().splitlines())
print(json.dumps(dict(seq=count, committed_at=event["at"], error=None, bridge_receipt="fake")))
"""


class Fixture(unittest.TestCase):
    def setUp(self):
        temp = tempfile.TemporaryDirectory(prefix="receipt r2 ")
        self.addCleanup(temp.cleanup)
        self.root = Path(temp.name)
        self.log = self.root / "attempts.jsonl"
        self.queue = self.root / "pending.sqlite3"
        self.config = self.root / "submit.json"
        self.env = os.environ.copy()
        self.env.pop("CHITU_RECEIPT_CONFIG", None)
        self.env.update(CHITU_RECEIPT_QUEUE=str(self.queue), CHITU_RECEIPT_PYTHON=sys.executable,
                        CHITU_RECEIPT_DEVICE="fixture")
        self.stage = self.root / "receipts-kit"
        self.stage.mkdir()
        shutil.copy2(KIT / "receipt.py", self.stage)
        shutil.copytree(KIT.parent / "platform", self.root / "platform", ignore=shutil.ignore_patterns("__pycache__"))
        submit = self.root / "fake-submit.py"
        submit.write_text(FAKE_SUBMIT, encoding="utf-8")
        self.config.write_text(json.dumps({"submit": [sys.executable, str(submit), str(self.root)]}),
                               encoding="utf-8")

    def run_command(self, *args):
        result = subprocess.run(args, env=self.env, capture_output=True, timeout=35)
        self.assertEqual(result.returncode, 0, (result.stdout, result.stderr))
        return result

    def events(self):
        return [json.loads(line) for line in self.log.read_text(encoding="utf-8").splitlines()]

    def pending(self):
        with closing(sqlite3.connect(self.queue)) as db:
            return [json.loads(payload) for (payload,) in db.execute("SELECT event FROM pending ORDER BY id")]


class TokyoTests(Fixture):
    def test_four_kinds_with_seat_default_config(self):
        tokyo = self.stage / "tokyo"
        tokyo.mkdir()
        shutil.copy2(KIT / "tokyo" / "receipt.py", tokyo)
        shutil.copy2(self.config, tokyo / "submit.json")
        for seq, kind in enumerate(("start", "progress", "stuck", "done"), 1):
            extra = ["--result-ref", "delivery.md"] if kind == "done" else []
            result = self.run_command(sys.executable, "-B", str(tokyo / "receipt.py"),
                                      "--ticket", "1201", "--kind", kind, "--device", "tokyo",
                                      "--seat", "A", "--note", "已核验", *extra)
            self.assertEqual(result.stdout.strip(), str(seq).encode())
        self.assertEqual([e["kind"] for e in self.events()], ["start", "progress", "stuck", "done"])
        self.assertEqual(self.events()[-1]["result_ref"], "delivery.md")
        for event in self.events():
            self.assertEqual((event["ticket_no"], event["by_device"], event["by_seat"], event["note"]),
                             ("1201", "tokyo", "A", "已核验"))


@unittest.skipUnless(PS, "requires Windows PowerShell")
class SupervisorTests(Fixture):
    def run_task(self, process_body, header="JW=1201\n", line="codex"):
        supervisor = self.stage / "supervisor"
        supervisor.mkdir()
        shutil.copy2(KIT / "supervisor" / "receipt.ps1", supervisor)
        shutil.copy2(self.config, supervisor / "submit.json")
        source = (KIT / "supervisor" / "run-task.ps1").read_text(encoding="utf-8-sig")
        # Replace only external dependencies in a disposable copy. Fail closed on source drift.
        source, count = re.subn(r"(?m)^\$base\s*= .+$", "$base = $PSScriptRoot", source)
        self.assertEqual(count, 1)
        source, count = re.subn(r"(?m)^\$ledgerHook = .+$", "$ledgerHook = Join-Path $base 'absent.ps1'", source)
        self.assertEqual(count, 1)
        source, count = re.subn(r"(?ms)^function Start-DispatchProcess\(\$arguments\) \{.*?^\}",
                                lambda _: "function Start-DispatchProcess($arguments) {\n" + process_body + "\n}",
                                source)
        self.assertEqual(count, 1)
        source, count = re.subn(r"(?m)^\$WBTimeoutSeconds = 7200$", "$WBTimeoutSeconds = -1", source)
        self.assertEqual(count, 1)
        # Timeout handling must never call the machine's taskkill.
        source, count = re.subn(r"(?m)^ +try \{ Start-Process -FilePath 'taskkill\.exe'.+$",
                                "                # Fixture process has no child tree.", source)
        self.assertEqual(count, 1)
        runner = self.root / "run-task.ps1"
        runner.write_text(source, encoding="utf-8-sig")
        for name in ("outbox", "done", "logs"):
            (self.root / name).mkdir()
        task = self.root / "fake-task.txt"
        task.write_text(header + "非必要不拉整棵树。\n", encoding="utf-8")
        self.run_command(PS, "-NoProfile", "-NonInteractive", "-File", str(runner),
                         "-Line", line, "-TaskPath", str(task))
        self.assertTrue((self.root / "done" / task.name).exists())

    PROCESS = """
    $fake = [pscustomobject]@{ Id = 42; HasExited = $true; ExitCode = EXIT_CODE }
    $fake | Add-Member ScriptMethod WaitForExit { }
    $fake | Add-Member ScriptMethod Refresh { }
    return $fake
"""

    def test_claim_and_done(self):
        self.run_task("""
    if (-not (Test-Path (Join-Path $base 'attempts.jsonl'))) { throw 'start was not submitted before launch' }
    [IO.File]::WriteAllText($eventsPath, '{"type":"item.completed","item":{"type":"agent_message","text":"delivered"}}' + "`n")
""" + self.PROCESS.replace("EXIT_CODE", "0"))
        start, done = self.events()
        self.assertEqual((start["kind"], start["ticket_no"], start["by_seat"]), ("start", "1201", "CO"))
        self.assertEqual((done["kind"], done["ticket_no"]), ("done", "1201"))
        self.assertEqual(Path(done["result_ref"]).name, "fake-task.result.txt")
        self.assertEqual(Path(done["result_ref"]).read_text(encoding="utf-8"), "delivered")

    def test_nonzero_with_filename_fallback(self):
        self.run_task(self.PROCESS.replace("EXIT_CODE", "17"), header="")
        start, stuck = self.events()
        self.assertEqual((start["kind"], start["ticket_no"]), ("start", "fake-task"))
        self.assertEqual((stuck["kind"], stuck["ticket_no"]), ("stuck", "fake-task"))
        self.assertIn("code 17", stuck["note"])

    def test_exception_once_with_quotes_and_unicode(self):
        self.run_task('    throw \'模拟 "异常" C:\\fixture\\\'')
        start, stuck = self.events()
        self.assertEqual((start["kind"], stuck["kind"]), ("start", "stuck"))
        self.assertEqual(stuck["note"], 'Exception: 模拟 "异常" C:\\fixture\\')

    def test_timeout_once(self):
        self.run_task(self.PROCESS.replace("EXIT_CODE", "0").replace("$true", "$false"), line="wb")
        start, stuck = self.events()
        self.assertEqual((start["kind"], start["by_seat"], stuck["kind"]), ("start", "WO", "stuck"))
        self.assertIn("Timeout", stuck["note"])

    def test_retry_queue_and_flush(self):
        offline = self.root / "offline"
        offline.touch()
        self.run_task(self.PROCESS.replace("EXIT_CODE", "0"))
        events = self.events()
        self.assertEqual([e["kind"] for e in events], ["start", "start", "done", "done"])
        self.assertEqual(events[0], events[1])
        self.assertEqual(events[2], events[3])
        self.assertEqual(self.pending(), [events[0], events[2]])
        offline.unlink()
        writer = self.stage / "supervisor" / "receipt.ps1"
        result = self.run_command(PS, "-NoProfile", "-NonInteractive", "-File", str(writer), "-Flush")
        self.assertEqual(result.stdout.splitlines(), [b"5", b"6"])
        self.assertEqual(self.events()[4:], [events[0], events[2]])
        self.assertEqual(self.pending(), [])


if __name__ == "__main__":
    unittest.main()
