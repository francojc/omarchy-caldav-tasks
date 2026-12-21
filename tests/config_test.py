#!/usr/bin/env python3
"""Offline tests for the connection layer in scripts/caldav-tasks.

python3 -I tests/config_test.py

No network, no keyring, no `pass`: `secret-tool`, `pass`, PROPFIND and the
CalDAV client are replaced with in-memory fakes, and every run points the
helper at a throwaway settings file.
"""
import contextlib
import importlib.machinery
import importlib.util
import io
import json
import os
import pathlib
import stat
import tempfile
import types
import unittest

ROOT = pathlib.Path(__file__).resolve().parent.parent
_loader = importlib.machinery.SourceFileLoader("caldav_tasks", str(ROOT / "scripts" / "caldav-tasks"))
_spec = importlib.util.spec_from_loader("caldav_tasks", _loader)
m = importlib.util.module_from_spec(_spec)
_loader.exec_module(m)

URL = "https://server.test/me/list/"


def run_cli(argv, stdin=""):
    """m.main with stdout captured and stdin faked. Returns (code, payload)."""
    out = io.StringIO()
    old = m.sys.stdin
    m.sys.stdin = io.StringIO(stdin)
    try:
        with contextlib.redirect_stdout(out):
            code = m.main(argv)
    finally:
        m.sys.stdin = old
    text = out.getvalue().strip()
    payload = json.loads(text) if text else {}
    return code, payload


class TempConfig(unittest.TestCase):
    def setUp(self):
        self.dir = tempfile.mkdtemp(prefix="caldav-tasks-config-")
        self.path = os.path.join(self.dir, "caldav-tasks.json")

    def write(self, data):
        with open(self.path, "w", encoding="utf-8") as f:
            f.write(json.dumps(data))
        os.chmod(self.path, 0o600)   # as the plugin writes it
        return self.path

    def read(self):
        with open(self.path, encoding="utf-8") as f:
            return json.load(f)

    @staticmethod
    def text(path):
        with open(path, encoding="utf-8") as f:
            return f.read()


class SettingsFile(TempConfig):
    def test_missing_file_is_empty(self):
        self.assertEqual(m.read_config(self.path), {})

    def test_write_is_private_and_atomic(self):
        m.write_config({"url": URL, "username": "me", "auth": "file",
                        "credentials": {"password": "s3cret"}}, self.path)
        mode = stat.S_IMODE(os.stat(self.path).st_mode)
        self.assertEqual(mode, 0o600)
        self.assertEqual(json.loads(self.text(self.path))["version"], m.CONFIG_VERSION)
        leftovers = [f for f in os.listdir(self.dir) if ".tmp." in f]
        self.assertEqual(leftovers, [])

    def test_bad_json_is_an_input_error(self):
        with open(self.path, "w", encoding="utf-8") as f:
            f.write("{not json")
        with self.assertRaises(m.Fail) as cm:
            m.read_config(self.path)
        self.assertEqual(cm.exception.kind, "input")

    def test_newer_version_is_refused(self):
        self.write({"version": m.CONFIG_VERSION + 1})
        with self.assertRaises(m.Fail):
            m.read_config(self.path)

    def test_redaction_hides_the_password(self):
        cfg = {"url": URL, "username": "me", "credentials": {"password": "s3cret"}}
        shown = m.redacted_config(cfg)
        self.assertEqual(shown["credentials"]["password"], "********")
        self.assertEqual(cfg["credentials"]["password"], "s3cret")  # the original is untouched


class Resolution(TempConfig):
    def setUp(self):
        super().setUp()
        self.patched = []

    def patch(self, name, value):
        self.patched.append((name, getattr(m, name)))
        setattr(m, name, value)

    def tearDown(self):
        for name, value in reversed(self.patched):
            setattr(m, name, value)

    def file_cfg(self, **extra):
        cfg = {"version": 1, "url": URL, "username": "me", "auth": "file",
               "credentials": {"password": "file-pass"}}
        cfg.update(extra)
        return cfg

    def test_file_source(self):
        conn = m.resolve_connection(URL, "me", "file", self.file_cfg())
        self.assertEqual((conn.source, conn.password), ("file", "file-pass"))

    def test_pass_source(self):
        self.patch("pass_show", lambda entry: {"u": "me", "p": "pass-pass"}[entry])
        cfg = {"pass": {"user": "u", "password": "p"}}
        conn = m.resolve_connection(URL, "", "pass", cfg)
        self.assertEqual((conn.source, conn.username, conn.password), ("pass", "me", "pass-pass"))

    def test_keyring_source(self):
        self.patch("keyring_lookup", lambda url, user: "keyring-pass")
        conn = m.resolve_connection(URL, "me", "keyring", {})
        self.assertEqual((conn.source, conn.password), ("keyring", "keyring-pass"))

    def test_auto_prefers_file_then_keyring_then_pass(self):
        self.patch("pass_show", lambda entry: "pass-pass")
        self.patch("keyring_lookup", lambda url, user: "keyring-pass")
        self.assertEqual(m.resolve_connection(URL, "me", "auto", self.file_cfg()).source, "file")
        self.assertEqual(m.resolve_connection(URL, "me", "auto", {"pass": {"user": "u", "password": "p"}}).source,
                         "keyring")
        self.patch("keyring_lookup", lambda url, user: None)
        conn = m.resolve_connection(URL, "me", "auto", {"pass": {"user": "u", "password": "p"}})
        self.assertEqual((conn.source, conn.password), ("pass", "pass-pass"))

    def test_explicit_override_beats_every_source(self):
        self.patch("keyring_lookup", lambda url, user: "keyring-pass")
        conn = m.resolve_connection(URL, "me", "auto", self.file_cfg(), password_override="typed")
        self.assertEqual((conn.source, conn.password), ("given", "typed"))

    def test_missing_url_is_setup(self):
        with self.assertRaises(m.Fail) as cm:
            m.resolve_connection("", "me", "file", {})
        self.assertEqual(cm.exception.kind, "setup")
        self.assertIn("settings", str(cm.exception))

    def test_missing_password_is_auth(self):
        with self.assertRaises(m.Fail) as cm:
            m.resolve_connection(URL, "me", "file", {"credentials": {}})
        self.assertEqual(cm.exception.kind, "auth")

    def test_legacy_flags_force_pass_mode(self):
        args = types.SimpleNamespace(config=self.path, url="", username="", auth="",
                                     user_entry="U", pass_entry="P")
        self.patch("pass_show", lambda entry: {"U": "me", "P": "legacy-pass"}[entry])
        self.write({"version": 1, "url": URL, "username": "me", "auth": "keyring"})
        conn = m.resolve(args)
        self.assertEqual((conn.source, conn.password), ("pass", "legacy-pass"))


class SecretNeverOnArgv(TempConfig):
    """The password reaches the helper on stdin and leaves it by stdin or a file."""

    def test_config_set_keeps_the_password_off_every_argv(self):
        seen_argv, seen_calls = [], []

        def fake_run(argv, *a, **kw):
            seen_argv.append(list(argv))
            seen_calls.append(kw)
            return types.SimpleNamespace(returncode=0, stdout="", stderr="")

        patch = (m.subprocess.run, pseudo := None)
        old_run, old_which = m.subprocess.run, m.shutil.which
        m.subprocess.run, m.shutil.which = fake_run, lambda name: "/usr/bin/secret-tool"
        old_kr = m.keyring_store
        stored = {}
        m.keyring_store = lambda url, user, pw: stored.update({"password": pw}) or True
        try:
            code, payload = run_cli(["--config", self.path, "config", "set",
                                     "--url", URL, "--username", "me", "--password-stdin"],
                                    stdin="top-secret\n")
        finally:
            m.subprocess.run, m.shutil.which = old_run, old_which
            m.keyring_store = old_kr
        self.assertEqual(code, 0, payload)
        secret = "top-secret"
        for argv in seen_argv:
            self.assertNotIn(secret, " ".join(argv))
        for call in seen_calls:
            self.assertNotIn(secret, json.dumps({k: v for k, v in call.items() if k == "args"}, default=str))
        self.assertEqual(stored.get("password"), secret)
        config = self.read()
        self.assertNotIn("credentials", config)  # kept in the keyring, not in the file
        self.assertEqual(config["auth"], "keyring")


class ConfigSet(TempConfig):
    def setUp(self):
        super().setUp()
        self.old = (m.keyring_store, m.keyring_lookup, m.shutil.which, m.check_connection)
        self.real_keyring_store = m.keyring_store
        m.shutil.which = lambda name: "/usr/bin/secret-tool"
        m.keyring_store = lambda url, user, pw: True
        m.keyring_lookup = lambda url, user: None

    def tearDown(self):
        (m.keyring_store, m.keyring_lookup, m.shutil.which, m.check_connection) = self.old

    def test_file_mode_when_asked(self):
        code, payload = run_cli(["--config", self.path, "config", "set", "--url", URL,
                                 "--username", "me", "--auth", "file", "--password-stdin"],
                                stdin="in-file\n")
        self.assertEqual(code, 0, payload)
        config = self.read()
        self.assertEqual(config["auth"], "file")
        self.assertEqual(config["credentials"]["password"], "in-file")
        self.assertEqual(stat.S_IMODE(os.stat(self.path).st_mode), 0o600)

    def test_falls_back_to_the_file_without_secret_tool(self):
        m.shutil.which = lambda name: None
        m.keyring_store = self.real_keyring_store   # which finds no secret-tool
        code, payload = run_cli(["--config", self.path, "config", "set", "--url", URL,
                                 "--username", "me", "--password-stdin"], stdin="no-keyring\n")
        self.assertEqual(code, 0, payload)
        self.assertEqual(payload["storedIn"], "file")
        self.assertEqual(self.read()["auth"], "file")

    def test_pass_mode_refuses_a_password_on_stdin(self):
        code, payload = run_cli(["--config", self.path, "config", "set", "--url", URL,
                                 "--username", "me", "--auth", "pass", "--password-stdin"],
                                stdin="nope\n")
        self.assertEqual(code, 1)
        self.assertEqual(payload["kind"], "input")
        self.assertFalse(os.path.exists(self.path))

    def test_http_is_refused(self):
        code, payload = run_cli(["--config", self.path, "config", "set", "--url", "http://server.test/x/",
                                 "--username", "me"], stdin="")
        self.assertEqual(code, 1)
        self.assertIn("https", payload["error"])

    def test_a_failed_test_writes_nothing(self):
        m.check_connection = lambda conn: {"ok": False, "kind": "auth", "error": "nope", "login": False,
                                           "collection": None, "reason": "", "suggestedUrl": "", "suggestions": []}
        code, payload = run_cli(["--config", self.path, "config", "set", "--url", URL, "--username", "me",
                                 "--password-stdin", "--test"], stdin="wrong\n")
        self.assertEqual(code, 1)
        self.assertFalse(payload["ok"])
        self.assertFalse(os.path.exists(self.path))

    def test_a_passing_test_writes(self):
        m.check_connection = lambda conn: {"ok": True, "kind": "", "error": "", "login": True,
                                           "collection": {"name": "Tasks", "href": "/me/list/", "url": URL},
                                           "reason": "", "suggestedUrl": "", "suggestions": []}
        code, payload = run_cli(["--config", self.path, "config", "set", "--url", URL, "--username", "me",
                                 "--password-stdin", "--test"], stdin="right\n")
        self.assertEqual(code, 0, payload)
        self.assertEqual(payload["collection"]["name"], "Tasks")
        self.assertTrue(os.path.exists(self.path))

    def test_show_never_prints_the_password(self):
        m.keyring_store = lambda url, user, pw: False  # force the file
        run_cli(["--config", self.path, "config", "set", "--url", URL, "--username", "me",
                 "--password-stdin"], stdin="hidden\n")
        code, payload = run_cli(["--config", self.path, "config", "show"])
        self.assertEqual(code, 0)
        self.assertNotIn("hidden", json.dumps(payload))


class Discovery(TempConfig):
    def setUp(self):
        super().setUp()
        self.old = m.propfind_collections

    def tearDown(self):
        m.propfind_collections = self.old

    def fake(self, tables):
        calls = []

        def propfind(dav, url, depth):
            calls.append((url, depth))
            return 207, tables.get(url, [])

        m.propfind_collections = propfind
        return calls

    def test_lists_returns_only_task_collections(self):
        dav = types.SimpleNamespace(url=URL, path="/me/list/", origin="https://server.test")
        tasks = {"href": "/me/list/", "name": "Tasks", "comps": ["VTODO"]}
        events = {"href": "/me/work/", "name": "Work", "comps": ["VEVENT"]}
        self.fake({URL: [events, tasks]})
        found = m.discover_task_lists(dav)
        self.assertEqual([(f["name"], f["url"]) for f in found], [("Tasks", URL)])

    def test_lists_climbs_to_the_server_root(self):
        dav = types.SimpleNamespace(url="https://server.test/", path="/", origin="https://server.test")
        tasks = {"href": "/me/tasks/", "name": "Tasks", "comps": ["VTODO"]}
        self.fake({"https://server.test/": [tasks]})
        found = m.discover_task_lists(dav)
        self.assertEqual(found[0]["url"], "https://server.test/me/tasks/")

    def test_duplicates_are_dropped(self):
        dav = types.SimpleNamespace(url=URL, path="/me/list/", origin="https://server.test")
        task = {"href": "/me/list/", "name": "Tasks", "comps": ["VTODO"]}
        self.fake({URL: [task], "https://server.test/me/": [task], "https://server.test/": [task]})
        self.assertEqual(len(m.discover_task_lists(dav)), 1)


class CheckConnection(TempConfig):
    def setUp(self):
        super().setUp()
        self.old = (m.propfind_collections, m.Dav)
        m.Dav = lambda url, user, password: types.SimpleNamespace(url=url, path="/me/list/",
                                                                  origin="https://server.test")

    def tearDown(self):
        m.propfind_collections, m.Dav = self.old

    def conn(self):
        return m.Connection(URL, "me", "pw", "file", {})

    def test_a_task_collection_passes(self):
        m.propfind_collections = lambda dav, url, depth: (207, [{"href": "/me/list/", "name": "Tasks",
                                                                  "comps": ["VTODO"]}])
        result = m.check_connection(self.conn())
        self.assertTrue(result["ok"])
        self.assertEqual(result["collection"]["name"], "Tasks")

    def test_a_wrong_collection_suggests_one(self):
        m.propfind_collections = lambda dav, url, depth: (207, [{"href": "/me/list/", "name": "Work",
                                                                  "comps": ["VEVENT"]}])
        result = m.check_connection(self.conn())
        self.assertFalse(result["ok"])
        self.assertIn("VEVENT", result["reason"])
        self.assertTrue(result["login"])


class Export(TempConfig):
    def setUp(self):
        super().setUp()
        self.old = (m.propfind_collections, m.Dav, m.list_tasks)
        m.Dav = lambda url, user, password: types.SimpleNamespace(url=url, path="/me/list/",
                                                                  origin="https://server.test")
        m.propfind_collections = lambda dav, url, depth: (207, [{"href": "/me/list/", "name": "Tasks",
                                                                  "comps": ["VTODO"]}])
        self.out = os.path.join(self.dir, "mirror")

    def tearDown(self):
        m.propfind_collections, m.Dav, m.list_tasks = self.old

    def task(self, uid, summary="Task", due="2026-12-31", done=False, description=""):
        return {"uid": uid, "summary": summary, "dueDate": due, "done": done,
                "description": description, "priority": 0, "href": "/me/list/%s.ics" % uid}

    def export(self, tasks, *extra):
        m.list_tasks = lambda dav: tasks
        self.write({"version": 1, "url": URL, "username": "me", "auth": "file",
                    "credentials": {"password": "pw"}})
        return run_cli(["--config", self.path, "export", "--to", self.out] + list(extra))

    def calendar(self):
        return os.path.join(self.out, "tasks")

    def files(self):
        return sorted(f for f in os.listdir(self.calendar()) if f.endswith(".ics"))

    def test_writes_one_event_per_dated_open_task(self):
        code, payload = self.export([self.task("a"), self.task("b", due="2026-01-02")])
        self.assertEqual(code, 0, payload)
        self.assertEqual(payload["written"], 2)
        self.assertEqual(self.files(), ["a.ics", "b.ics"])
        text = self.text(os.path.join(self.calendar(), "a.ics"))
        self.assertIn("BEGIN:VEVENT", text)
        self.assertIn("DTSTART;VALUE=DATE:20261231", text)
        self.assertIn("UID:a@caldav-tasks", text)
        self.assertNotIn("BEGIN:VTODO", text)
        self.assertEqual(self.text(os.path.join(self.calendar(), "displayname")).strip(),
                         "Tasks (read-only)")

    def test_undated_and_done_tasks_are_skipped(self):
        code, payload = self.export([self.task("a", due=""), self.task("b", done=True), self.task("c")])
        self.assertEqual(code, 0, payload)
        self.assertEqual(payload["written"], 1)
        self.assertEqual(payload["skipped"], 2)
        self.assertEqual(self.files(), ["c.ics"])

    def test_completed_tasks_can_be_included(self):
        code, payload = self.export([self.task("b", done=True)], "--include-completed")
        self.assertEqual(code, 0, payload)
        self.assertEqual(self.files(), ["b.ics"])

    def test_stale_events_are_removed(self):
        self.export([self.task("a"), self.task("b")])
        code, payload = self.export([self.task("a")])
        self.assertEqual(code, 0, payload)
        self.assertEqual(self.files(), ["a.ics"])
        self.assertEqual(payload["removed"], 1)

    def test_other_files_in_the_folder_are_left_alone(self):
        self.export([self.task("a")])
        stranger = os.path.join(self.calendar(), "notes.txt")
        with open(stranger, "w", encoding="utf-8") as f:
            f.write("keep me")
        self.export([self.task("b")])
        self.assertTrue(os.path.exists(stranger))

    def test_description_and_priority_are_carried(self):
        self.export([self.task("a", description="Line one, with a comma")])
        text = self.text(os.path.join(self.calendar(), "a.ics"))
        self.assertIn("DESCRIPTION:Line one\\, with a comma", text)


class DoctorBySource(TempConfig):
    def setUp(self):
        super().setUp()
        self.old = (m.Dav, m.propfind_collections, m.keyring_lookup, m.pass_show, m.shutil.which)
        m.Dav = lambda url, user, password: types.SimpleNamespace(url=url, path="/me/list/",
                                                                  origin="https://server.test")
        m.propfind_collections = lambda dav, url, depth: (207, [{"href": "/me/list/", "name": "Tasks",
                                                                  "comps": ["VTODO"]}])
        m.keyring_lookup = lambda url, user: "keyring-pass"
        m.pass_show = lambda entry: "pass-value"
        m.shutil.which = lambda name: "/usr/bin/" + name

    def tearDown(self):
        (m.Dav, m.propfind_collections, m.keyring_lookup, m.pass_show, m.shutil.which) = self.old

    def doctor(self, cfg):
        self.write(cfg)
        return run_cli(["--config", self.path, "doctor", "--json"])

    def ids(self, payload):
        return {c["id"]: c["status"] for c in payload["checks"]}

    def test_file_source_has_no_pass_checks(self):
        code, payload = self.doctor({"version": 1, "url": URL, "username": "me", "auth": "file",
                                     "credentials": {"password": "pw"}})
        self.assertEqual(code, 0, payload)
        checks = self.ids(payload)
        self.assertEqual(checks["auth"], "ok")
        self.assertNotIn("pass", checks)
        self.assertNotIn("gpg", checks)

    def test_keyring_source_checks_secret_tool(self):
        code, payload = self.doctor({"version": 1, "url": URL, "username": "me", "auth": "keyring"})
        self.assertEqual(code, 0, payload)
        self.assertEqual(self.ids(payload)["keyring"], "ok")

    def test_keyring_missing_is_reported(self):
        m.shutil.which = lambda name: None if name == "secret-tool" else "/usr/bin/" + name
        m.keyring_lookup = lambda url, user: None
        code, payload = self.doctor({"version": 1, "url": URL, "username": "me", "auth": "keyring"})
        self.assertEqual(code, 1)
        checks = self.ids(payload)
        self.assertEqual(checks["auth"], "fail")
        self.assertIn("settings", payload["checks"][2]["fix"].lower())

    def test_pass_source_keeps_the_pass_battery(self):
        code, payload = self.doctor({"version": 1, "url": URL, "username": "me", "auth": "pass",
                                     "pass": {"user": "U", "password": "P"}})
        self.assertEqual(code, 0, payload)
        checks = self.ids(payload)
        self.assertEqual(checks["pass"], "ok")
        self.assertEqual(checks["passUser"], "ok")

    def test_nothing_saved_points_at_the_settings(self):
        code, payload = self.doctor({})
        self.assertEqual(code, 1)
        auth = next(c for c in payload["checks"] if c["id"] == "auth")
        self.assertIn("settings", auth["fix"].lower() + auth["detail"].lower())

    def test_a_wrong_collection_offers_a_list_to_pick(self):
        m.propfind_collections = lambda dav, url, depth: (207, [{"href": "/me/list/", "name": "Work",
                                                                  "comps": ["VEVENT"]}])
        code, payload = self.doctor({"version": 1, "url": URL, "username": "me", "auth": "file",
                                     "credentials": {"password": "pw"}})
        self.assertEqual(code, 1)
        collection = next(c for c in payload["checks"] if c["id"] == "collection")
        self.assertIn("VEVENT", collection["detail"])


if __name__ == "__main__":
    unittest.main(verbosity=1)
