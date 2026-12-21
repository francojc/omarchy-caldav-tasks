#!/usr/bin/env python3
"""Offline tests for scripts/calinator-mirror.

python3 -I tests/calinator_mirror_test.py

The task helper is tests/fake-caldav-tasks and calinator is a stand-in that
only records its arguments, so nothing touches CalDAV, the network or the
person's calendar.
"""
import json
import os
import shlex
import pathlib
import stat
import subprocess
import sys
import tempfile
import unittest

ROOT = pathlib.Path(__file__).resolve().parent.parent
MIRROR = ROOT / "scripts" / "calinator-mirror"
FAKE = ROOT / "tests" / "fake-caldav-tasks"


class MirrorTest(unittest.TestCase):
    def setUp(self):
        self.dir = pathlib.Path(tempfile.mkdtemp(prefix="calinator-mirror-"))
        self.state = str(self.dir / "state.json")
        self.target = str(self.dir / "mirror")
        self.calinator = self.dir / "calinator"
        log = shlex.quote(str(self.dir / "calinator.log"))
        self.calinator.write_text("#!/usr/bin/env bash\necho \"$*\" >> " + log + "\n", encoding="utf-8")
        os.chmod(self.calinator, os.stat(self.calinator).st_mode | stat.S_IXUSR)

    def run_mirror(self, *args, fail=""):
        env = dict(os.environ, CALDAV_TASKS_HELPER=str(FAKE), FAKE_TASKS_STATE=self.state,
                   CALINATOR=str(self.calinator))
        env.pop("FAKE_TASKS_FAIL", None)
        if fail:
            env["FAKE_TASKS_FAIL"] = fail
        done = subprocess.run([sys.executable, "-I", str(MIRROR)] + list(args),
                              capture_output=True, text=True, env=env, timeout=60)
        payload = json.loads(done.stdout.strip() or "null") or {}
        return done.returncode, payload

    def calls(self):
        with open(self.state + ".log", encoding="utf-8") as f:
            return [json.loads(line) for line in f]

    def test_writes_through_the_helper(self):
        code, payload = self.run_mirror("--to", self.target)
        self.assertEqual(code, 0, payload)
        self.assertTrue(payload["ok"])
        self.assertEqual(payload["written"], 2)
        self.assertEqual(payload["calendar"], os.path.join(self.target, "tasks"))
        first = self.calls()[0]
        self.assertEqual(first[:1], ["export"])
        self.assertIn("--to", first)
        self.assertEqual(first[first.index("--to") + 1], self.target)
        self.assertNotIn("--include-completed", first)

    def test_completed_tasks_can_be_included(self):
        code, payload = self.run_mirror("--to", self.target, "--include-completed")
        self.assertEqual(code, 0, payload)
        self.assertIn("--include-completed", self.calls()[0])

    def test_the_default_folder_is_under_the_data_home(self):
        code, payload = self.run_mirror("--include-completed")
        self.assertEqual(code, 0, payload)
        self.assertIn("/omarchy/caldav-tasks/calinator", payload["dir"])

    def test_add_account_calls_calinator_with_the_folder(self):
        code, payload = self.run_mirror("--to", self.target, "--add-account")
        self.assertEqual(code, 0, payload)
        self.assertTrue(payload["account"]["ok"])
        with open(self.dir / "calinator.log", encoding="utf-8") as f:
            line = f.read().strip()
        self.assertEqual(line, "accounts add vdir %s" % self.target)

    def test_the_account_command_is_reported_even_without_calinator(self):
        code, payload = self.run_mirror("--to", self.target)
        self.assertEqual(code, 0, payload)
        self.assertEqual(payload["addAccountCommand"], "calinator accounts add vdir %s" % self.target)

    def test_a_helper_failure_is_passed_through(self):
        code, payload = self.run_mirror("--to", self.target, fail="auth")
        self.assertEqual(code, 1)
        self.assertFalse(payload["ok"])
        self.assertEqual(payload["kind"], "auth")

    def test_a_missing_helper_is_reported_not_raised(self):
        env = dict(os.environ, CALDAV_TASKS_HELPER=str(self.dir / "nope"), MIRROR_OK="1")
        done = subprocess.run([sys.executable, "-I", str(MIRROR), "--to", self.target],
                              capture_output=True, text=True, env=env, timeout=60)
        payload = json.loads(done.stdout.strip() or "null") or {}
        self.assertEqual(done.returncode, 1)
        self.assertFalse(payload.get("ok", False))

    def test_no_secret_is_ever_on_its_argv(self):
        code, payload = self.run_mirror("--to", self.target)
        self.assertEqual(code, 0, payload)
        for argv in self.calls():
            self.assertNotIn("--password-stdin", argv)
            self.assertNotIn("--config", argv)   # connection comes from the plugin's own settings


if __name__ == "__main__":
    unittest.main(verbosity=1)
