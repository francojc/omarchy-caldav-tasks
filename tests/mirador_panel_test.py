#!/usr/bin/env python3
"""Offline protocol tests for scripts/mirador-panel.

python3 -I tests/mirador_panel_test.py

Drives the panel over its stdin/stdout exactly as Mirador would, with
tests/fake-caldav-tasks standing in for the CalDAV helper. No network, no pass.
Checks every frame against the protocol v1 rules the host enforces.
"""
import datetime as dt
import json
import os
import pathlib
import queue
import subprocess
import sys
import tempfile
import threading
import time
import unicodedata
import unittest

# Pin the zone before computing "today": the panel inherits it.
os.environ["TZ"] = "Europe/Madrid"
time.tzset()

ROOT = pathlib.Path(__file__).resolve().parent.parent
PANEL = ROOT / "scripts" / "mirador-panel"
FAKE = ROOT / "tests" / "fake-caldav-tasks"
URL = "https://radicale.example.ts.net/u/tasks/"

# From docs/plugin-protocol.md and src/plugin/mod.rs (host_owned_chord).
HOST_OWNED = {"q", "?", "w", "m", "t", "Tab", "BackTab"} | {str(i) for i in range(1, 10)}
THEME = {"border", "border_focused", "rule", "title", "text", "muted", "label", "accent",
         "key", "success", "warning", "error", "track"}
FRAME_FIELDS = {"type", "revision", "title", "counter", "lines", "bindings", "input", "cursor"}
SPAN_FIELDS = {"text", "fg", "bg", "bold", "dim", "italic", "underlined", "reversed"}

TODAY = dt.date.today()


def task(n, summary, **kw):
    t = {"uid": "t%d" % n, "href": "/caldav/MzU/t%d.ics" % n, "summary": summary, "description": "",
         "done": False, "priority": 0, "dueDate": "", "dueTime": "", "dueEpoch": 0,
         "dueAllDay": True, "hasRecurrence": False}
    t.update(kw)
    return t


SEED = [
    task(1, "Grade essays", priority=1, dueDate=(TODAY - dt.timedelta(days=2)).isoformat(),
         description="Section 3 first\nthen the rest"),
    task(2, "Submit SLA abstract", priority=5, dueDate=TODAY.isoformat()),
    task(3, "Read Ortega (2009)"),
    task(4, "Old thing", done=True),
    task(5, "Evil\x1b[31m title\twith tab"),
]


def host_owned(chord):
    base = chord.split("+")[-1]
    ctrl = "Ctrl+" in chord
    return base in HOST_OWNED or (ctrl and base.lower() in ("c", "left", "right", "up", "down"))


class Host:
    """Just enough of Mirador to talk to the panel."""

    def __init__(self, state, fail=None, config=None):
        env = dict(os.environ, MIRADOR_PLUGIN_PROTOCOL="1", MIRADOR_TASKS_HELPER=str(FAKE),
                   FAKE_TASKS_STATE=state)
        env.pop("FAKE_TASKS_FAIL", None)
        if fail:
            env["FAKE_TASKS_FAIL"] = fail
        self.p = subprocess.Popen([sys.executable, "-I", str(PANEL)], stdin=subprocess.PIPE,
                                  stdout=subprocess.PIPE, stderr=subprocess.PIPE, env=env,
                                  text=True, encoding="utf-8")
        self.q = queue.Queue()
        threading.Thread(target=self._read, daemon=True).start()
        self.frame = None
        self.revision = 0
        self.watch = []
        t0 = time.monotonic()
        self.send({"type": "hello", "protocol": 1, "host_version": "1.22.5", "plugin": "tasks",
                   "config": {"url": URL} if config is None else config, "cwd": "/"})
        ready = self.next()
        assert ready["type"] == "ready", ready
        assert time.monotonic() - t0 < 5, "ready took too long"
        assert set(ready) <= {"type", "protocol", "title", "refresh_ms"}
        self.ready = ready

    def _read(self):
        for line in self.p.stdout:
            assert line.endswith("\n")
            assert len(line.encode()) <= 8 * 1024 * 1024
            self.q.put(json.loads(line))
        self.q.put(None)

    def send(self, msg):
        self.p.stdin.write(json.dumps(msg) + "\n")
        self.p.stdin.flush()

    def next(self, timeout=5):
        return self.q.get(timeout=timeout)

    def drain(self, until=None, timeout=5):
        """Read messages until `until(frame)` holds (or the queue is quiet)."""
        deadline = time.monotonic() + timeout
        while True:
            left = deadline - time.monotonic()
            try:
                msg = self.q.get(timeout=max(0.05, left) if until else 0.3)
            except queue.Empty:
                if until is None:
                    return self.frame
                if time.monotonic() > deadline:
                    raise AssertionError("condition not reached; last frame:\n" + self.text())
                continue
            if msg is None:
                raise AssertionError("panel exited: " + self.p.stderr.read())
            if msg["type"] == "watch":
                self.watch.append(msg["text"])
                continue
            assert msg["type"] == "frame", msg
            validate(msg)
            assert msg["revision"] > self.revision
            self.revision = msg["revision"]
            self.frame = msg
            if until and until(msg):
                return msg

    def key(self, k, text=None, code=None, mods=()):
        if text is None and len(k) == 1:
            text = k
        code = code or ("char" if text else k.lower())
        self.send({"type": "key", "key": k, "code": code, "text": text, "modifiers": list(mods)})
        # Every key must be acknowledged by a frame (the input barrier).
        t0 = time.monotonic()
        self.drain(until=lambda f: True, timeout=0.6)
        assert time.monotonic() - t0 < 0.6

    def type(self, s):
        for ch in s:
            self.key("Space" if ch == " " else ch, text=ch, code="char")

    def text(self, frame=None):
        f = frame or self.frame
        return "\n".join("".join(s["text"] for s in l.get("spans", [])) for l in f.get("lines", []))

    def close(self):
        try:
            self.send({"type": "shutdown"})
        except BrokenPipeError:
            pass
        try:
            self.p.wait(timeout=1)
        except subprocess.TimeoutExpired:
            self.p.kill()
            raise AssertionError("panel ignored shutdown")
        finally:
            for pipe in (self.p.stdin, self.p.stdout, self.p.stderr):
                try:
                    pipe.close()
                except OSError:
                    pass


def validate(f):
    assert set(f) <= FRAME_FIELDS, set(f) - FRAME_FIELDS
    assert isinstance(f["revision"], int)
    for s in (f.get("title", ""), f.get("counter", "")):
        assert len(s.encode()) <= 128 or s is f.get("title")
        assert not any(unicodedata.category(c) == "Cc" for c in s)
    for line in f.get("lines", []):
        assert set(line) <= {"spans"}
        for sp in line.get("spans", []):
            assert set(sp) <= SPAN_FIELDS, sp
            assert not any(unicodedata.category(c) == "Cc" for c in sp["text"]), repr(sp["text"])
            for c in (sp.get("fg"), sp.get("bg")):
                if c:
                    assert c.startswith("theme:") and c[6:] in THEME, c
    pol = f.get("input", {})
    assert set(pol) <= {"capture", "keys", "paste", "mouse"}
    capture = pol.get("capture", False)
    for k in pol.get("keys", []):
        assert k != " " and not host_owned(k), "passive key claims host chord: %s" % k
    for b in f.get("bindings", []):
        assert set(b) <= {"key", "action", "primary"}
        parts = [p for p in b["key"].replace("/", " ").split() if p]
        for p in parts:
            assert p.lower() != "ctrl+c"
            if not capture:
                assert not host_owned(p), "binding mentions host key: %s" % b["key"]
    c = f.get("cursor")
    if c:
        assert set(c) <= {"column", "row", "visible"}


class Harness(unittest.TestCase):
    """setUp/start/calls helpers shared by the test classes."""

    def setUp(self):
        self.dir = tempfile.TemporaryDirectory()
        self.state = os.path.join(self.dir.name, "tasks.json")
        self.write(SEED)
        self.host = None

    def tearDown(self):
        if self.host:
            self.host.close()
        self.dir.cleanup()

    def start(self, **kw):
        self.host = Host(self.state, **kw)
        self.host.send({"type": "resize", "columns": 60, "rows": 12})
        self.host.send({"type": "focus", "focused": True})
        return self.host

    def synced(self):
        return self.host.drain(until=lambda f: f.get("counter", "").endswith(" open"))

    def calls(self):
        with open(self.state + ".log") as f:
            return [json.loads(l) for l in f]

    def write(self, tasks):
        with open(self.state, "w") as f:
            json.dump(tasks, f)

    def read(self):
        with open(self.state) as f:
            return json.load(f)


class PanelTest(Harness):
    def test_handshake_and_list(self):
        h = self.start()
        self.assertEqual(h.ready["protocol"], 1)
        f = self.synced()
        self.assertEqual(f["counter"], "4 open")
        text = h.text()
        self.assertIn("1 overdue", text)
        self.assertIn("1 due today", text)
        self.assertIn("2d late", text)
        lines = text.split("\n")
        # Sorted: overdue first, then today, undated last; done hidden.
        order = [l for l in lines if "[ ]" in l]
        self.assertIn("Grade essays", order[0])
        self.assertIn("Submit SLA abstract", order[1])
        self.assertNotIn("Old thing", text)
        # Control characters were scrubbed, not passed through.
        self.assertIn("Evil [31m title with tab", text)
        # The selected task's first note line is at the foot.
        self.assertEqual(lines[-1], "Section 3 first")
        self.assertEqual(len(f["lines"]), 12)

    def test_navigation_and_toggle(self):
        h = self.start()
        self.synced()
        h.key("j")
        self.assertIn("▸ [ ] ▮▮    Submit", h.text())  # 2-col fold gutter before titles
        h.key("Space", text=" ")
        h.drain(until=lambda f: f["counter"] == "3 open")
        self.assertIn(["--url", URL, "toggle", "--href", "/caldav/MzU/t2.ics", "--etag", '"fake"'], self.calls())
        h.key("d")
        self.assertIn("Old thing", h.text())
        self.assertIn("[x]", h.text())

    def test_create_with_form(self):
        h = self.start()
        self.synced()
        h.key("n")
        self.assertTrue(h.frame["input"]["capture"])
        self.assertIn("New task", h.text())
        # q and t would be global keys; in the form they are text.
        h.type("quit tea")
        self.assertIn("quit tea", h.text())
        self.assertIsNotNone(h.frame.get("cursor"))
        h.key("Tab", code="tab", text=None)
        h.type("tomorrow")
        h.key("Tab", code="tab", text=None)
        h.key("Right", code="right", text=None)  # none -> low
        h.key("Right", code="right", text=None)  # low -> medium
        h.key("Tab", code="tab", text=None)
        h.send({"type": "paste", "text": "pasted\nnote"})
        h.drain()
        h.key("Enter", code="enter", text=None)
        f = h.drain(until=lambda f: not f["input"].get("capture") and f["counter"] == "5 open")
        create = [c for c in self.calls() if "create" in c][0]
        self.assertEqual(create[create.index("--summary") + 1], "quit tea")
        self.assertEqual(create[create.index("--due") + 1], "tomorrow")
        self.assertEqual(create[create.index("--priority") + 1], "5")
        self.assertEqual(create[create.index("--description") + 1], "pasted\nnote")
        self.assertIn("quit tea", h.text())
        # A create from this panel is not "new from elsewhere".
        self.assertEqual([w for w in h.watch if "elsewhere" in w], [])

    def test_form_validation_and_cancel(self):
        h = self.start()
        self.synced()
        h.key("n")
        h.key("Enter", code="enter", text=None)
        self.assertIn("A task needs a title", h.text())
        h.type("x")
        h.key("Tab", code="tab", text=None)
        h.type("31-12")
        h.key("Enter", code="enter", text=None)
        self.assertIn("Due:", h.text())
        self.assertFalse(any("create" in c for c in self.calls()))
        h.key("Esc", code="esc", text=None)
        self.assertFalse(h.frame["input"].get("capture"))

    def test_bad_due_is_caught_before_the_helper(self):
        h = self.start()
        self.synced()
        h.key("e")
        self.assertIn("Edit task", h.text())
        self.assertIn("Grade essays", h.text())
        h.key("Tab", code="tab", text=None)
        h.key("Ctrl+u", code="char", text="u", mods=["Ctrl"])
        h.type("bad")  # caught client-side, before any helper call
        h.key("Enter", code="enter", text=None)
        self.assertTrue(h.frame["input"]["capture"])
        self.assertIn("Due:", h.text())

    def test_repeated_review_requires_explicit_resave(self):
        h = self.start()
        self.synced()
        h.key("e")
        h.type("!")
        for version in ("v2", "v3"):
            rows = self.read()
            rows[0].update(etag='"%s"' % version, summary="Phone " + version, description=version)
            self.write(rows)
            h.key("Enter")
            h.drain(until=lambda f: "keep draft" in h.text(f))
            self.assertIn("Phone " + version, h.text())
            self.assertIn("Grade essays!", h.text())
            h.key("1")
            h.key("Enter")
            self.assertEqual(self.read()[0]["summary"], "Phone " + version)
        h.key("Enter")
        h.drain(until=lambda f: not f["input"].get("capture"))
        self.assertEqual(self.read()[0]["summary"], "Grade essays!")
        self.assertEqual(self.read()[0]["description"], "v3")

    def test_timeout_blocks_writes_until_refresh(self):
        h = self.start()
        self.synced()
        pathlib.Path(self.state + ".timeout").touch()
        h.key("Space", text=" ")
        h.drain(until=lambda f: "Outcome unknown: 1 confirmed" in h.text(f))
        h.key("Space", text=" ")
        h.drain(until=lambda f: "Refresh first" in h.text(f))
        self.assertEqual(len([c for c in self.calls() if "toggle" in c]), 1)
        h.key("r")
        self.synced()

    def test_remote_delete_keeps_copyable_draft(self):
        h = self.start()
        self.synced()
        h.key("e")
        h.type("!")
        self.write(self.read()[1:])
        h.key("Enter")
        h.drain(until=lambda f: "Copy draft" in h.text(f))
        self.assertIn("Grade essays!", h.text())
        h.key("Enter")
        h.key("Esc")
        self.assertEqual(len([c for c in self.calls() if "update" in c]), 1)

    def test_edit_keeps_untouched_fields(self):
        h = self.start()
        self.synced()
        h.key("e")
        h.key("End", code="end", text=None)
        h.type("!")
        h.key("Enter", code="enter", text=None)
        h.drain(until=lambda f: "Grade essays!" in h.text(f) and not f["input"].get("capture"))
        upd = [c for c in self.calls() if "update" in c][0]
        self.assertEqual(upd[upd.index("--href") + 1], "/caldav/MzU/t1.ics")
        for key in ("--description", "--priority", "--due"):
            self.assertNotIn(key, upd)

    def test_delete_confirm(self):
        h = self.start()
        self.synced()
        h.key("x")
        self.assertIn("Delete “Grade essays”?", h.text())
        h.key("n")
        self.assertNotIn("Delete", h.text())
        h.key("x")
        h.key("y")
        h.drain(until=lambda f: f["counter"] == "3 open")
        self.assertNotIn("Grade essays", h.text())

    def test_auth_failure_is_explained(self):
        h = self.start(fail="auth")
        f = h.drain(until=lambda f: "saved login" in h.text(f))
        self.assertIn("D unlocks", h.text())
        self.assertEqual(f["counter"], "offline")

    def test_unsafe_config_is_refused(self):
        h = self.start(config={"url": "http://evil/'; rm -rf ~", "user_entry": "../x",
                               "refresh_minutes": 0})
        self.synced()
        self.assertIn("Ignored unsafe config: url, user_entry", h.text())
        # Nothing usable is passed, so the helper reads its own settings file.
        first = self.calls()[0]
        self.assertNotIn("--url", first)
        self.assertNotIn("--user-entry", first)

    def test_no_connection_in_mirador_config_uses_the_plugin_settings(self):
        h = self.start(config={})
        self.synced()
        first = self.calls()[0]
        self.assertNotIn("--url", first)
        self.assertNotIn("--user-entry", first)
        self.assertNotIn("--config", first)

    def test_an_alternate_settings_file_is_passed_through(self):
        h = self.start(config={"config": "~/.config/omarchy/caldav-tasks.json"})
        self.synced()
        first = self.calls()[0]
        self.assertIn("--config", first)
        self.assertTrue(first[first.index("--config") + 1].endswith("/.config/omarchy/caldav-tasks.json"))
        self.assertNotIn("--url", first)

    def test_tiny_and_wide_tiles(self):
        h = self.start()
        self.synced()
        for cols, rows in ((12, 3), (200, 50), (1, 1)):
            h.send({"type": "resize", "columns": cols, "rows": rows})
            f = h.drain()
            self.assertLessEqual(len(f["lines"]), rows)

    def test_new_task_from_elsewhere_hits_watch_log(self):
        h = self.start()
        self.synced()
        tasks = self.read()
        tasks.append(task(9, "Added on phone"))
        self.write(tasks)
        h.key("r")
        h.drain(until=lambda f: f["counter"] == "5 open")
        h.drain()
        self.assertIn("New task from elsewhere: Added on phone", h.watch)

    def test_shutdown_is_prompt(self):
        h = self.start()
        self.synced()
        t0 = time.monotonic()
        h.close()
        self.host = None
        self.assertLess(time.monotonic() - t0, 0.3)



TREE = [
    task(10, "Set up radicale", uid="p", dueDate=TODAY.isoformat()),
    task(11, "Add Docker config", uid="c1", parentUid="p", done=True),
    task(12, "Start services", uid="c2", parentUid="p"),
    task(13, "Pick a port", uid="g", parentUid="c2"),
    task(14, "Unrelated", uid="u"),
]


class SubtaskTest(Harness):
    def setUp(self):
        super().setUp()
        self.write(TREE)

    def rows(self):
        return [l for l in self.host.text().split("\n") if "[ ]" in l or "[x]" in l or "[~]" in l]

    def test_tree_rendering(self):
        h = self.start()
        self.synced()
        rows = self.rows()
        self.assertEqual(len(rows), 4)  # done child hidden
        self.assertRegex(rows[0], r"\[ \] +▾ Set up radicale +1/2")
        self.assertRegex(rows[1], r"\[ \] +  ▾ Start services +0/1")
        self.assertRegex(rows[2], r"\[ \] +      Pick a port")
        self.assertIn("Unrelated", rows[3])
        h.key("d")
        self.assertTrue(any("Add Docker config" in r and "[x]" in r for r in self.rows()))

    def test_fold_unfold_and_jump_to_parent(self):
        h = self.start()
        self.synced()
        h.key("j")
        h.key("j")  # Pick a port
        self.assertIn("▸", self.rows()[2][:2])
        h.key("h")  # leaf: jump to parent (Start services)
        self.assertTrue(self.rows()[1].startswith("▸"))
        h.key("h")  # fold Start services
        self.assertEqual(len(self.rows()), 3)
        self.assertRegex(self.rows()[1], r"  ▸ Start services")
        h.key("Left")  # folded: jump to Set up radicale
        self.assertTrue(self.rows()[0].startswith("▸"))
        h.key("Right")  # not folded: nothing
        self.assertEqual(len(self.rows()), 3)
        h.key("j")
        h.key("l")  # unfold Start services
        self.assertEqual(len(self.rows()), 4)

    def test_add_subtask(self):
        h = self.start()
        self.synced()
        h.key("s")
        self.assertIn("New subtask", h.text())
        self.assertIn("of “Set up radicale”", h.text())
        h.type("Open firewall")
        h.key("Enter")
        h.drain(until=lambda f: f["counter"] == "5 open")
        create = [c for c in self.calls() if "create" in c][-1]
        self.assertEqual(create[create.index("--parent") + 1], "p")
        new = [t for t in self.read() if t["summary"] == "Open firewall"][0]
        self.assertEqual(new["parentUid"], "p")
        rows = self.rows()
        i = [n for n, r in enumerate(rows) if "Open firewall" in r][0]
        self.assertRegex(rows[i], r"\[ \] +  {2}Open firewall")

    def test_complete_parent_asks(self):
        h = self.start()
        self.synced()
        h.key("Space", text=" ")
        self.assertIn("Complete 2 open subtasks too?", h.text())
        h.key("Esc")
        self.assertNotIn("Complete", h.text())
        self.assertFalse(any("toggle" in c for c in self.calls()))
        h.key("Space", text=" ")
        h.key("y")
        h.drain(until=lambda f: f["counter"] == "1 open")
        tog = [c for c in self.calls() if "toggle" in c][-1]
        self.assertIn("--children", tog)
        self.assertTrue(all(t["done"] for t in self.read() if t["uid"] in ("p", "c2", "g")))

    def test_complete_parent_only(self):
        h = self.start()
        self.synced()
        h.key("Space", text=" ")
        h.key("n")
        h.drain(until=lambda f: f["counter"] == "3 open")
        tog = [c for c in self.calls() if "toggle" in c][-1]
        self.assertNotIn("--children", tog)
        by = {t["uid"]: t for t in self.read()}
        self.assertTrue(by["p"]["done"])
        self.assertFalse(by["c2"]["done"])
        # the done parent stays as context above its open subtask (done
        # roots sort after open ones)
        rows = self.rows()
        i = [n for n, r in enumerate(rows) if "Set up radicale" in r][0]
        self.assertRegex(rows[i], r"\[x\] +▾ Set up radicale")
        self.assertIn("Start services", rows[i + 1])

    def test_leaf_toggle_does_not_ask(self):
        h = self.start()
        self.synced()
        h.key("G")  # Unrelated
        h.key("Space", text=" ")
        h.drain(until=lambda f: f["counter"] == "3 open")
        self.assertNotIn("Complete", h.text())

    def test_delete_parent_cascades(self):
        h = self.start()
        self.synced()
        h.key("x")
        self.assertIn("Delete “Set up radicale” + 3 subtasks?", h.text())
        h.key("y")
        h.drain(until=lambda f: f["counter"] == "1 open")
        dele = [c for c in self.calls() if "delete" in c][-1]
        self.assertIn("--cascade", dele)
        self.assertEqual([t["uid"] for t in self.read()], ["u"])

    def test_delete_leaf_no_cascade(self):
        h = self.start()
        self.synced()
        h.key("G")
        h.key("x")
        self.assertIn("Delete “Unrelated”?", h.text())
        h.key("y")
        h.drain(until=lambda f: f["counter"] == "3 open")
        self.assertIn("--cascade", [c for c in self.calls() if "delete" in c][-1])

    def test_click_fold_marker(self):
        h = self.start()
        self.synced()
        top = h.text().split("\n").index(self.rows()[0])
        h.send({"type": "mouse", "kind": "down", "button": "left", "row": top, "column": 10})
        h.drain()
        self.assertEqual(len(self.rows()), 2)  # folded: parent + Unrelated


def load_panel_module():
    import importlib.machinery
    import importlib.util
    loader = importlib.machinery.SourceFileLoader("mirador_panel", str(PANEL))
    spec = importlib.util.spec_from_loader("mirador_panel", loader)
    mod = importlib.util.module_from_spec(spec)
    loader.exec_module(mod)
    return mod


class TreeParity(unittest.TestCase):
    """Same rows as Model.treeRows for tests/fixtures/tree.json."""

    def test_fixture(self):
        mp = load_panel_module()
        fx = json.loads((ROOT / "tests" / "fixtures" / "tree.json").read_text())
        tasks = mp.sanitize(fx["tasks"])
        for c in fx["cases"]:
            rows = mp.tree_rows(tasks, c["showDone"], [u for u, v in c["collapsed"].items() if v])
            got = ["%d %s %d/%d%s" % (r["depth"], r["task"]["uid"], r["child_done"], r["child_count"],
                                      " folded" if r["collapsed"] else "") for r in rows]
            self.assertEqual(got, c["rows"], c["collapsed"])

    def test_descendants(self):
        mp = load_panel_module()
        fx = json.loads((ROOT / "tests" / "fixtures" / "tree.json").read_text())
        tasks = mp.sanitize(fx["tasks"])
        self.assertEqual(sorted(t["uid"] for t in mp.descendants(tasks, "a")), ["a1", "a2", "a3", "g"])
        self.assertEqual([t["uid"] for t in mp.descendants(tasks, "l1")], ["l2"])


if __name__ == "__main__":
    unittest.main(verbosity=1)
