#!/usr/bin/env python3
"""Offline tests for the iCalendar helpers in scripts/caldav-tasks.

python3 -I tests/ics_test.py

No network, no `pass`: fetch/put are replaced with in-memory fakes.
"""
import datetime as dt
import importlib.machinery
import importlib.util
import os
import pathlib
import time
import types
import unittest

# Pin the local zone before loading: the helper converts to local time.
os.environ["TZ"] = "Europe/Berlin"
time.tzset()

# Never read the user's real settings file: point the helper at a path that
# does not exist, so resolution falls back to the flags a test passes.
import tempfile
os.environ["CALDAV_TASKS_CONFIG"] = os.path.join(tempfile.mkdtemp(prefix="caldav-tasks-test-"), "caldav-tasks.json")

ROOT = pathlib.Path(__file__).resolve().parent.parent
_loader = importlib.machinery.SourceFileLoader("caldav_tasks", str(ROOT / "scripts" / "caldav-tasks"))
_spec = importlib.util.spec_from_loader("caldav_tasks", _loader)
m = importlib.util.module_from_spec(_spec)
_loader.exec_module(m)

HREF = "/caldav/MzU/abc.ics"

SAMPLE = "\r\n".join([
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//test//EN",
    "BEGIN:VTODO",
    "UID:abc",
    "DTSTAMP:20261201T100000Z",
    "SUMMARY:Grade essays\\, part 1",
    "DESCRIPTION:Line one\\nLine two",
    "DTSTART;VALUE=DATE:20261210",
    "DUE;VALUE=DATE:20261215",
    "PRIORITY:5",
    "STATUS:NEEDS-ACTION",
    "X-MOZ-GENERATION:3",
    "CATEGORIES:work,teaching",
    "BEGIN:VALARM",
    "ACTION:DISPLAY",
    "DESCRIPTION:Alarm text",
    "TRIGGER:-PT15M",
    "END:VALARM",
    "END:VTODO",
    "END:VCALENDAR",
]) + "\r\n"


def lines_of(ics):
    return m.unfold(ics)


def vtodo_props(ics):
    """Top-level VTODO lines (outside nested components)."""
    out, inside, depth = [], False, 0
    for line in m.unfold(ics):
        if line == "BEGIN:VTODO":
            inside = True
            continue
        if not inside:
            continue
        if line.startswith("BEGIN:"):
            depth += 1
        elif line.startswith("END:"):
            if depth == 0:
                break
            depth -= 1
        elif depth == 0 and line:
            out.append(line)
    return out


def names(props):
    return [m.split_prop(p)[0] for p in props]


class Fold(unittest.TestCase):
    def test_short_line_untouched(self):
        line = "SUMMARY:" + "a" * 67  # 75 octets
        self.assertEqual(m.fold(line), line)

    def test_long_ascii_folds_within_limit(self):
        line = "DESCRIPTION:" + "x" * 300
        folded = m.fold(line)
        parts = folded.split("\r\n")
        self.assertGreater(len(parts), 1)
        for p in parts:
            self.assertLessEqual(len(p.encode("utf-8")), 75)
        self.assertTrue(all(p.startswith(" ") for p in parts[1:]))
        self.assertEqual(m.unfold(folded), [line])

    def test_multibyte_never_split(self):
        line = "SUMMARY:" + "ñandú café " * 20
        folded = m.fold(line)
        for p in folded.split("\r\n"):
            p.encode("utf-8")  # each chunk is valid UTF-8 on its own
            self.assertLessEqual(len(p.encode("utf-8")), 75)
        self.assertEqual(m.unfold(folded), [line])

    def test_unfold_line_endings(self):
        for sep in ("\r\n", "\n", "\r"):
            text = sep.join(["A:1", "B:long", " er", "\tst", "C:3"])
            self.assertEqual(m.unfold(text), ["A:1", "B:longerst", "C:3"])


class Escape(unittest.TestCase):
    def test_round_trip(self):
        for s in ["plain", "a,b;c", "back\\slash", "two\nlines", "crlf\r\nline", "\\n literal", ""]:
            expected = s.replace("\r\n", "\n")
            self.assertEqual(m.unescape(m.escape(s)), expected, s)

    def test_escape_output(self):
        self.assertEqual(m.escape("a,b;c\\d\ne"), "a\\,b\\;c\\\\d\\ne")

    def test_literal_backslash_n_not_newline(self):
        self.assertEqual(m.unescape(m.escape("C:\\new")), "C:\\new")

    def test_unescape_capital_n(self):
        self.assertEqual(m.unescape("a\\Nb"), "a\nb")


class SplitProp(unittest.TestCase):
    def test_simple(self):
        self.assertEqual(m.split_prop("summary:Hi: there"), ("SUMMARY", "", "Hi: there"))

    def test_params(self):
        self.assertEqual(m.split_prop("DUE;TZID=Europe/Berlin:20261231T090000"),
                         ("DUE", "TZID=Europe/Berlin", "20261231T090000"))

    def test_quoted_colon_in_param(self):
        self.assertEqual(m.split_prop('ATTENDEE;CN="Doe: J";ROLE=X:mailto:j@x'),
                         ("ATTENDEE", 'CN="Doe: J";ROLE=X', "mailto:j@x"))

    def test_no_value(self):
        self.assertEqual(m.split_prop("garbage"), ("GARBAGE", "", ""))

    def test_param_lookup(self):
        self.assertEqual(m.param('value=DATE;TZID="Europe/Berlin"', "TZID"), "Europe/Berlin")
        self.assertEqual(m.param("VALUE=DATE", "VALUE"), "DATE")
        self.assertEqual(m.param("", "TZID"), "")


class IcalDate(unittest.TestCase):
    def test_all_day(self):
        d, t, ms, all_day = m.parse_ical_date("VALUE=DATE", "20261231")
        self.assertEqual((d, t, all_day), ("2026-12-31", "", True))
        self.assertEqual(ms, int(dt.datetime(2026, 12, 31).timestamp() * 1000))

    def test_bare_date_without_value_param(self):
        self.assertEqual(m.parse_ical_date("", "20261231")[3], True)

    def test_utc(self):
        d, t, ms, all_day = m.parse_ical_date("", "20261231T080000Z")
        self.assertEqual((d, t, all_day), ("2026-12-31", "09:00", False))  # Berlin = UTC+1 in winter
        self.assertEqual(ms, int(dt.datetime(2026, 12, 31, 8, tzinfo=dt.timezone.utc).timestamp() * 1000))

    def test_tzid(self):
        d, t, _, _ = m.parse_ical_date("TZID=America/New_York", "20261231T090000")
        self.assertEqual((d, t), ("2026-12-31", "15:00"))

    def test_tzid_crosses_midnight(self):
        d, t, _, _ = m.parse_ical_date("TZID=America/Los_Angeles", "20261231T200000")
        self.assertEqual((d, t), ("2027-01-01", "05:00"))

    def test_unknown_tzid_falls_back_to_local(self):
        d, t, _, _ = m.parse_ical_date("TZID=Not/AZone", "20261231T090000")
        self.assertEqual((d, t), ("2026-12-31", "09:00"))

    def test_floating(self):
        self.assertEqual(m.parse_ical_date("", "20261231T090000")[:2], ("2026-12-31", "09:00"))

    def test_malformed(self):
        for v in ("2026-12-31", "nope", "20261331", "20261231T250000Z"):
            self.assertIsNone(m.parse_ical_date("", v), v)


class DueInput(unittest.TestCase):
    def day(self, n):
        return (dt.date.today() + dt.timedelta(days=n)).strftime("%Y%m%d")

    def test_empty_clears(self):
        for v in ("", "   ", None):
            self.assertIsNone(m.parse_due_input(v))

    def test_words(self):
        for word, n in [("today", 0), ("HOY", 0), ("tomorrow", 1), ("Mañana", 1), ("manana", 1), (" today ", 0)]:
            self.assertEqual(m.parse_due_input(word), ("DUE;VALUE=DATE", self.day(n)), word)

    def test_plus_days(self):
        self.assertEqual(m.parse_due_input("+3"), ("DUE;VALUE=DATE", self.day(3)))
        self.assertEqual(m.parse_due_input("+10d"), ("DUE;VALUE=DATE", self.day(10)))
        self.assertEqual(m.parse_due_input("+0"), ("DUE;VALUE=DATE", self.day(0)))

    def test_date(self):
        self.assertEqual(m.parse_due_input("2026-1-5"), ("DUE;VALUE=DATE", "20260105"))

    def test_datetime_is_utc(self):
        self.assertEqual(m.parse_due_input("2026-12-31 14:00"), ("DUE", "20261231T130000Z"))
        self.assertEqual(m.parse_due_input("2026-07-01T14:00"), ("DUE", "20260701T120000Z"))  # summer time

    def test_impossible_dates(self):
        for v in ("2026-02-30", "2026-13-01", "2026-12-31 25:00", "2026-12-31 10:61"):
            with self.assertRaises(m.Fail) as cm:
                m.parse_due_input(v)
            self.assertEqual(cm.exception.kind, "input", v)

    def test_junk(self):
        for v in ("next week", "+1000", "-1", "31/12/2026", "+3w"):
            with self.assertRaises(m.Fail) as cm:
                m.parse_due_input(v)
            self.assertEqual(cm.exception.kind, "input", v)


class TaskFromIcs(unittest.TestCase):
    def test_sample(self):
        t = m.task_from_ics(HREF, '"e1"', SAMPLE)
        self.assertEqual(t["summary"], "Grade essays, part 1")
        self.assertEqual(t["description"], "Line one\nLine two")  # not the VALARM's
        self.assertEqual(t["uid"], "abc")
        self.assertEqual(t["priority"], 5)
        self.assertEqual(t["status"], "NEEDS-ACTION")
        self.assertFalse(t["done"])
        self.assertEqual((t["dueDate"], t["dueAllDay"]), ("2026-12-15", True))
        self.assertFalse(t["hasRecurrence"])

    def test_no_vtodo(self):
        self.assertIsNone(m.task_from_ics(HREF, "", "BEGIN:VCALENDAR\r\nEND:VCALENDAR\r\n"))

    def test_status_and_priority_normalised(self):
        def ics(extra):
            return "BEGIN:VCALENDAR\r\nBEGIN:VTODO\r\nUID:x\r\n" + extra + "END:VTODO\r\nEND:VCALENDAR\r\n"
        self.assertEqual(m.task_from_ics(HREF, "", ics("STATUS:weird\r\n"))["status"], "NEEDS-ACTION")
        self.assertTrue(m.task_from_ics(HREF, "", ics("STATUS:cancelled\r\n"))["done"])
        self.assertEqual(m.task_from_ics(HREF, "", ics("PRIORITY:high\r\n"))["priority"], 0)
        self.assertEqual(m.task_from_ics(HREF, "", ics("PRIORITY:42\r\n"))["priority"], 9)
        self.assertTrue(m.task_from_ics(HREF, "", ics("RRULE:FREQ=WEEKLY\r\n"))["hasRecurrence"])

    def test_first_property_wins(self):
        ics = "BEGIN:VTODO\r\nUID:x\r\nSUMMARY:first\r\nSUMMARY:second\r\nEND:VTODO\r\n"
        self.assertEqual(m.task_from_ics(HREF, "", ics)["summary"], "first")

    def test_length_caps(self):
        ics = "BEGIN:VTODO\r\nUID:x\r\n" + m.fold("SUMMARY:" + "s" * 900) + "\r\n" + \
              m.fold("DESCRIPTION:" + "d" * 9000) + "\r\nEND:VTODO\r\n"
        t = m.task_from_ics(HREF, "", ics)
        self.assertEqual(len(t["summary"]), m.MAX_SUMMARY)
        self.assertEqual(len(t["description"]), m.MAX_DESCRIPTION)


class EditVtodo(unittest.TestCase):
    def test_replace_keeps_everything_else(self):
        out = m.edit_vtodo(SAMPLE, {"SUMMARY": "SUMMARY:New"})
        before, after = vtodo_props(SAMPLE), vtodo_props(out)
        self.assertEqual(names(before), names(after))  # same order, nothing lost
        self.assertIn("SUMMARY:New", after)
        self.assertIn("X-MOZ-GENERATION:3", after)
        self.assertIn("CATEGORIES:work,teaching", after)
        for line in ("BEGIN:VALARM", "TRIGGER:-PT15M", "DESCRIPTION:Alarm text", "END:VALARM"):
            self.assertIn(line, lines_of(out))
        self.assertTrue(lines_of(out)[0] == "BEGIN:VCALENDAR")

    def test_insert_before_end_vtodo(self):
        out = m.edit_vtodo(SAMPLE, {"COMPLETED": "COMPLETED:20261206T120000Z"})
        ls = lines_of(out)
        i = ls.index("COMPLETED:20261206T120000Z")
        self.assertEqual(ls[i + 1], "END:VTODO")
        self.assertLess(ls.index("END:VALARM"), i)  # not inside the alarm

    def test_remove(self):
        out = m.edit_vtodo(SAMPLE, {}, remove=["description", "DUE"])
        props = names(vtodo_props(out))
        self.assertNotIn("DESCRIPTION", props)
        self.assertNotIn("DUE", props)
        self.assertIn("DESCRIPTION:Alarm text", lines_of(out))  # VALARM untouched

    def test_change_to_none_removes(self):
        out = m.edit_vtodo(SAMPLE, {"PRIORITY": None})
        self.assertNotIn("PRIORITY", names(vtodo_props(out)))

    def test_duplicates_collapse_to_one(self):
        ics = "BEGIN:VCALENDAR\r\nBEGIN:VTODO\r\nUID:x\r\nSUMMARY:a\r\nSUMMARY:b\r\nEND:VTODO\r\nEND:VCALENDAR\r\n"
        out = m.edit_vtodo(ics, {"SUMMARY": "SUMMARY:c"})
        self.assertEqual([p for p in vtodo_props(out) if p.startswith("SUMMARY")], ["SUMMARY:c"])

    def test_output_folded_crlf(self):
        long = "DESCRIPTION:" + m.escape("ñ" * 200)
        out = m.edit_vtodo(SAMPLE, {"DESCRIPTION": long})
        self.assertTrue(out.endswith("\r\n"))
        self.assertNotIn("\n", out.replace("\r\n", ""))
        for raw in out.split("\r\n"):
            self.assertLessEqual(len(raw.encode("utf-8")), 75)
        self.assertIn(long, lines_of(out))

    def test_folded_input_survives(self):
        folded = SAMPLE.replace("X-MOZ-GENERATION:3", "X-LONG:" + "y" * 70 + "\r\n " + "z" * 10)
        out = m.edit_vtodo(folded, {"SUMMARY": "SUMMARY:New"})
        self.assertIn("X-LONG:" + "y" * 70 + "z" * 10, lines_of(out))

    def test_lf_input(self):
        out = m.edit_vtodo(SAMPLE.replace("\r\n", "\n"), {"SUMMARY": "SUMMARY:New"})
        self.assertIn("SUMMARY:New", vtodo_props(out))
        self.assertIn("TRIGGER:-PT15M", lines_of(out))


class FakeServer:
    """Stands in for fetch/put so update/toggle logic runs offline."""

    def __init__(self, ics):
        self.ics, self.puts = ics, []

    def __enter__(self):
        self._orig = m.fetch, m.put
        m.fetch = lambda dav, href: (self.ics, '"e1"')
        m.put = lambda dav, href, ics, etag=None, create=False: self.puts.append((href, ics, etag, create))
        return self

    def __exit__(self, *exc):
        m.fetch, m.put = self._orig


def args(**kw):
    base = dict(href=HREF, etag='"e1"', summary=None, description=None, due=None, priority=None)
    base.update(kw)
    return types.SimpleNamespace(**base)


class ConditionalWrites(unittest.TestCase):
    class Dav:
        path = "/caldav/MzU/"

        def __init__(self):
            self.calls = []

        def href_url(self, href):
            return "https://dav.example" + href

        def request(self, method, url, body=None, headers=None):
            self.calls.append((method, url, headers or {}))

    def test_no_unconditional_write(self):
        dav = self.Dav()
        for tag in (None, "", "*", 'W/"abc"', '"abc", "def"', "abc"):
            with self.assertRaises(m.Fail):
                m.put(dav, HREF, "X", etag=tag)
            with self.assertRaises(m.Fail):
                m.delete_one(dav, HREF, tag)
        self.assertFalse(dav.calls)

    def test_put_update_uses_if_match(self):
        dav = self.Dav()
        m.put(dav, HREF, "X", etag='"e1"')
        h = dav.calls[0][2]
        self.assertEqual(h.get("If-Match"), '"e1"')
        self.assertNotIn("If-None-Match", h)

    def test_put_create_uses_if_none_match(self):
        dav = self.Dav()
        m.put(dav, HREF, "X", create=True)
        h = dav.calls[0][2]
        self.assertEqual(h.get("If-None-Match"), "*")
        self.assertNotIn("If-Match", h)

    def test_href_must_be_inside_collection(self):
        dav = m.Dav("https://dav.example/caldav/MzU", "u", "p")
        self.assertEqual(dav.href_url(HREF), "https://dav.example" + HREF)
        for bad in ("/caldav/other/a.ics", "/caldav/MzU/../x.ics", "/caldav/MzU/a/b.ics", "/caldav/MzU/a.txt", None):
            with self.assertRaises(m.Fail):
                dav.href_url(bad)

    def test_non_https_rejected(self):
        with self.assertRaises(m.Fail):
            m.Dav("http://dav.example/caldav/MzU/", "u", "p")


class GuardedEdits(unittest.TestCase):
    def test_stale_missing_weak_and_noop(self):
        with FakeServer(SAMPLE) as s:
            for tag in (None, "", "*", 'W/"e1"', '"past"'):
                with self.assertRaises(m.Fail):
                    m.update_task(None, args(etag=tag, summary="mine"))
            m.update_task(None, args())
            self.assertEqual(s.puts, [])

    def test_overflow_not_silently_truncated(self):
        class Report:
            url = "https://dummy.invalid/"
            count = m.MAX_TASKS

            def request(self, *args, **kw):
                row = ("<d:response><d:href>/l/t.ics</d:href><c:calendar-data>" +
                       SAMPLE + "</c:calendar-data></d:response>")
                body = ('<d:multistatus xmlns:d="DAV:" xmlns:c="urn:ietf:params:xml:ns:caldav">' +
                        row * self.count + "</d:multistatus>")
                return 207, {}, body.encode()
        report = Report()
        self.assertEqual(len(m.list_tasks(report)), m.MAX_TASKS)
        report.count += 1
        with self.assertRaises(m.Fail):
            m.list_tasks(report)

    def test_412_between_get_and_put(self):
        from unittest.mock import patch
        import urllib.error
        dav = m.Dav("https://dav.example/caldav/MzU/", "u", "p")
        rejected = urllib.error.HTTPError("https://dav.example", 412, "changed", {}, None)
        with patch.object(m, "fetch", return_value=(SAMPLE, '"e1"')), \
                patch.object(m.urllib.request, "urlopen", side_effect=rejected) as request, \
                self.assertRaises(m.Fail) as cm:
            m.update_task(dav, args(summary="mine"))
        self.assertEqual(cm.exception.kind, "conflict")
        self.assertEqual(request.call_count, 1)
        self.assertEqual(request.call_args.args[0].get_header("If-match"), '"e1"')

    def test_clipped_notes_and_raw_fields_survive_rename(self):
        notes = "é" * 8100
        due = "DUE;TZID=Europe/Madrid:20261215T101500"
        source = SAMPLE.replace("Line one\\nLine two", notes).replace(
            "DUE;VALUE=DATE:20261215", due).replace("PRIORITY:5", "PRIORITY:3")
        with FakeServer(source) as s:
            self.assertTrue(m.task_from_ics(HREF, "", source)["descriptionClipped"])
            with self.assertRaises(m.Fail):
                m.update_task(None, args(description=""))
            self.assertFalse(s.puts)
            m.update_task(None, args(summary="mine"))
            for line in ("DESCRIPTION:" + notes, due, "PRIORITY:3", "BEGIN:VALARM"):
                self.assertIn(line, m.unfold(s.puts[0][1]))


class Operations(unittest.TestCase):
    def test_update_sends_etag_and_keeps_alarm(self):
        with FakeServer(SAMPLE) as s:
            m.update_task(None, args(summary="Renamed, again"))
        href, ics, etag, create = s.puts[0]
        self.assertEqual((href, etag, create), (HREF, '"e1"', False))
        self.assertIn("SUMMARY:Renamed\\, again", vtodo_props(ics))
        self.assertIn("TRIGGER:-PT15M", lines_of(ics))
        self.assertIn("CATEGORIES:work,teaching", vtodo_props(ics))

    def test_categories_escaped_repeated_and_cleared(self):
        import json
        categories = ["research, design", "a;b", "c\\", "ñ"]
        line = m.category_line(json.dumps(categories))
        self.assertEqual(list(m.category_values(line.split(":", 1)[1])), categories)
        sample = SAMPLE.replace("CATEGORIES:work,teaching", "CATEGORIES:work,teaching\r\n" + line)
        self.assertEqual(m.task_from_ics(HREF, "", sample)["categories"], ["work", "teaching"] + categories)
        with FakeServer(sample) as s:
            m.update_task(None, args(categories=json.dumps(categories)))
            updated = s.puts[0][1]
            self.assertEqual(m.task_from_ics(HREF, "", updated)["categories"], categories)
            self.assertIn("PRIORITY:5", updated)
            self.assertIn("BEGIN:VALARM", updated)
            m.update_task(None, args(categories="[]"))
            self.assertNotIn("CATEGORIES", s.puts[-1][1])
            m.update_task(None, args(summary="New"))
            self.assertEqual(s.puts[-1][1].count("CATEGORIES:"), 2)
        with self.assertRaises(m.Fail):
            m.category_line('["x\\r\\nSTATUS:COMPLETED"]')

    def test_capture_with_due_and_category(self):
        with Store({}) as st:
            m.create_task(st, args(summary="Call", due="2026-12-21 16:30", categories='["personal"]'))
            saved = next(iter(st.tasks().values()))
            self.assertEqual((saved["summary"], saved["dueDate"], saved["dueTime"], saved["categories"]),
                             ("Call", "2026-12-21", "16:30", ["personal"]))

    def test_tomorrow_month_rollover_and_dst(self):
        task = m.task_from_ics(HREF, "", SAMPLE)
        self.assertEqual(m.tomorrow_due(task, dt.date(2026, 12, 31)), ("DUE;VALUE=DATE", "20270101"))
        task["dueTime"] = "14:30"
        for today, expected in [(dt.date(2026, 3, 28), "20260329T123000Z"),
                                (dt.date(2026, 10, 24), "20261025T133000Z")]:
            self.assertEqual(m.tomorrow_due(task, today), ("DUE", expected))
        task["dueTime"] = "02:30"
        with self.assertRaises(m.Fail):
            m.tomorrow_due(task, dt.date(2026, 3, 28))

    def test_tomorrow_guard_and_due_only_write(self):
        original = vtodo("x", "Undated", ["PRIORITY:3", "CATEGORIES:a,b"])
        with FakeServer(original) as s:
            with self.assertRaises(m.Fail):
                m.update_task(None, args(tomorrow=True, etag='"old"'))
            self.assertFalse(s.puts)
            m.update_task(None, args(tomorrow=True))
            lines = vtodo_props(s.puts[0][1])
            self.assertIn("DUE;VALUE=DATE:" + (dt.date.today() + dt.timedelta(days=1)).strftime("%Y%m%d"), lines)
            self.assertIn("PRIORITY:3", lines)
            self.assertIn("CATEGORIES:a,b", lines)
        for extra in (["RRULE:FREQ=WEEKLY"], ["RDATE:20261012"], ["DTSTART;VALUE=DATE:29990101"]):
            with FakeServer(vtodo("x", "Skip", extra)) as s, self.assertRaises(m.Fail):
                m.update_task(None, args(tomorrow=True))
            self.assertFalse(s.puts)

    def test_update_clears_fields(self):
        with FakeServer(SAMPLE) as s:
            m.update_task(None, args(description="", due="", priority=""))
        props = names(vtodo_props(s.puts[0][1]))
        for n in ("DESCRIPTION", "DUE", "PRIORITY"):
            self.assertNotIn(n, props)

    def test_update_due_before_start_drops_start(self):
        with FakeServer(SAMPLE) as s:  # DTSTART 2026-12-10
            m.update_task(None, args(due="2026-12-08"))
        props = vtodo_props(s.puts[0][1])
        self.assertIn("DUE;VALUE=DATE:20261208", props)
        self.assertNotIn("DTSTART", names(props))

    def test_update_due_after_start_keeps_start(self):
        with FakeServer(SAMPLE) as s:
            m.update_task(None, args(due="2026-12-20 09:30"))
        props = vtodo_props(s.puts[0][1])
        self.assertIn("DUE:20261220T083000Z", props)
        self.assertIn("DTSTART;VALUE=DATE:20261210", props)

    def test_update_rejects_empty_title(self):
        with FakeServer(SAMPLE) as s, self.assertRaises(m.Fail):
            m.update_task(None, args(summary="   "))
        self.assertEqual(s.puts, [])

    def test_toggle_round_trip(self):
        with FakeServer(SAMPLE) as s:
            m.toggle_task(None, args())
            done = s.puts[-1][1]
            self.assertTrue(m.task_from_ics(HREF, "", done)["done"])
            self.assertIn("PERCENT-COMPLETE:100", vtodo_props(done))
            self.assertIn("COMPLETED", names(vtodo_props(done)))
            s.ics = done
            m.toggle_task(None, args())
            undone = s.puts[-1][1]
        self.assertFalse(m.task_from_ics(HREF, "", undone)["done"])
        self.assertNotIn("COMPLETED", names(vtodo_props(undone)))
        self.assertIn("TRIGGER:-PT15M", lines_of(undone))

    def test_create(self):
        dav = types.SimpleNamespace(path="/caldav/MzU/")
        with FakeServer("") as s:
            m.create_task(dav, args(summary="Café; notes", description="a\nb", due="tomorrow", priority="1"))
        href, ics, etag, create = s.puts[0]
        self.assertTrue(create)
        self.assertRegex(href, r"^/caldav/MzU/[0-9a-f-]{36}\.ics$")
        t = m.task_from_ics(href, "", ics)
        self.assertEqual((t["summary"], t["description"], t["priority"]), ("Café; notes", "a\nb", 1))
        self.assertTrue(t["dueAllDay"])



def vtodo(uid, summary="T", extra=(), done=False):
    return "\r\n".join(["BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//test//EN", "BEGIN:VTODO",
                         "UID:" + uid, "SUMMARY:" + summary,
                         "STATUS:" + ("COMPLETED" if done else "NEEDS-ACTION")] + list(extra) +
                        ["END:VTODO", "END:VCALENDAR"]) + "\r\n"


class RelatedTo(unittest.TestCase):
    def parent_of(self, *extra):
        return m.task_from_ics(HREF, "", vtodo("c", extra=extra))["parentUid"]

    def test_bare_value_is_parent(self):  # what Tasks.org writes
        self.assertEqual(self.parent_of("RELATED-TO:p1"), "p1")

    def test_reltype_parent(self):
        self.assertEqual(self.parent_of("RELATED-TO;RELTYPE=PARENT:p1"), "p1")
        self.assertEqual(self.parent_of("RELATED-TO;RELTYPE=parent:p1"), "p1")

    def test_sibling_and_child_are_not_parent(self):
        self.assertEqual(self.parent_of("RELATED-TO;RELTYPE=SIBLING:s1"), "")
        self.assertEqual(self.parent_of("RELATED-TO;RELTYPE=CHILD:k1"), "")

    def test_several_lines_first_parent_wins(self):
        self.assertEqual(self.parent_of("RELATED-TO;RELTYPE=SIBLING:s1", "RELATED-TO:p1",
                                        "RELATED-TO;RELTYPE=PARENT:p2"), "p1")

    def test_none(self):
        t = m.task_from_ics(HREF, "", vtodo("c"))
        self.assertEqual(t["parentUid"], "")
        self.assertEqual(t["_childUids"], [])

    def test_nested_component_ignored(self):
        ics = vtodo("c", extra=["BEGIN:VALARM", "RELATED-TO:nope", "END:VALARM"])
        self.assertEqual(m.task_from_ics(HREF, "", ics)["parentUid"], "")

    def test_capped(self):
        self.assertEqual(len(self.parent_of("RELATED-TO:" + "x" * 500)), 200)

    def test_child_link_applied_to_child(self):
        a = m.task_from_ics("/l/a.ics", "", vtodo("a", extra=["RELATED-TO;RELTYPE=CHILD:b"]))
        b = m.task_from_ics("/l/b.ics", "", vtodo("b"))
        c = m.task_from_ics("/l/c.ics", "", vtodo("c", extra=["RELATED-TO:x"]))
        a["_childUids"].append("c")  # c already has its own parent: kept
        out = m.link_children([a, b, c])
        self.assertEqual([t["parentUid"] for t in out], ["", "a", "x"])
        self.assertTrue(all("_childUids" not in t for t in out))

    def test_edit_keeps_link(self):
        ics = vtodo("c", extra=["RELATED-TO:p1", "X-APPLE-SORT-ORDER:5"])
        out = m.edit_vtodo(ics, {"SUMMARY": "SUMMARY:New", "STATUS": "STATUS:COMPLETED"}, ["DESCRIPTION"])
        self.assertIn("RELATED-TO:p1", vtodo_props(out))
        self.assertEqual(m.task_from_ics(HREF, "", out)["parentUid"], "p1")


class Store:
    """In-memory collection: fetch/put/list_tasks and DELETE all hit one dict.

    conflict_on: hrefs whose DELETE answers like a 412.
    """

    path = "/l/"

    def __init__(self, items, conflict_on=()):
        self.items = dict(items)  # href -> ics
        self.deleted, self.puts = [], []
        self.conflict_on = set(conflict_on)

    def href_url(self, href):
        return href

    def request(self, method, url, body=None, headers=None, ok=()):
        assert method == "DELETE", method
        if url in self.conflict_on:
            raise m.Fail("conflict", "Task changed on the server; refreshed, try again")
        del self.items[url]
        self.deleted.append(url)
        return 204, {}, b""

    def __enter__(self):
        self._orig = m.fetch, m.put
        m.fetch = lambda dav, href: (self.items[href], '"e"')

        def put(dav, href, ics, etag=None, create=False):
            if create:
                assert href not in self.items
            self.items[href] = ics
            self.puts.append(href)
        m.put = put
        return self

    def __exit__(self, *exc):
        m.fetch, m.put = self._orig

    def tasks(self):
        return {t["uid"]: t for t in m.link_children(
            [m.task_from_ics(h, "", ics) for h, ics in self.items.items()])}


# list_tasks talks HTTP; route it through the store instead.
_orig_list = m.list_tasks


def store_list(dav):
    return m.link_children([m.task_from_ics(h, '"e"', ics) for h, ics in dav.items.items()])


def tree():
    """p ─┬ c1 ─ g1
          └ c2 (done)
       x (unrelated)"""
    return {
        "/l/p.ics": vtodo("p", "Parent"),
        "/l/c1.ics": vtodo("c1", "Child 1", ["RELATED-TO:p"]),
        "/l/g1.ics": vtodo("g1", "Grandchild", ["RELATED-TO;RELTYPE=PARENT:c1"]),
        "/l/c2.ics": vtodo("c2", "Child 2", ["RELATED-TO:p"], done=True),
        "/l/x.ics": vtodo("x", "Other"),
    }


def parent_args(**kw):
    scope = {"/l/" + uid + ".ics": '"e"' for uid in ("c1", "c2", "g1")}
    return args(href="/l/p.ics", etag='"e"', scope=scope, **kw)


class Subtasks(unittest.TestCase):
    def setUp(self):
        m.list_tasks = store_list

    def tearDown(self):
        m.list_tasks = _orig_list

    def test_descendants_deepest_first(self):
        ts = store_list(Store(tree()))
        self.assertEqual([t["uid"] for t in m.descendants(ts, "p")], ["g1", "c1", "c2"])
        self.assertEqual(m.descendants(ts, "x"), [])

    def test_descendants_cycle_safe(self):
        ts = store_list(Store({"/l/a.ics": vtodo("a", extra=["RELATED-TO:b"]),
                               "/l/b.ics": vtodo("b", extra=["RELATED-TO:a"])}))
        self.assertEqual([t["uid"] for t in m.descendants(ts, "a")], ["b"])

    def test_create_subtask(self):
        with Store(tree()) as st:
            m.create_task(st, types.SimpleNamespace(summary="New sub", description="", due="",
                                                    priority="", parent="c1"))
            new = [t for t in st.tasks().values() if t["summary"] == "New sub"][0]
        self.assertEqual(new["parentUid"], "c1")
        self.assertIn("RELATED-TO;RELTYPE=PARENT:c1", vtodo_props(st.items[new["href"]]))

    def test_create_unknown_parent_rejected(self):
        with Store(tree()) as st, self.assertRaises(m.Fail) as cm:
            m.create_task(st, types.SimpleNamespace(summary="Orphan", description="", due="",
                                                    priority="", parent="gone"))
        self.assertEqual(cm.exception.kind, "input")
        self.assertEqual(st.puts, [])

    def test_create_without_parent_has_no_link(self):
        with Store({}) as st:
            m.create_task(st, types.SimpleNamespace(summary="Top", description="", due="", priority=""))
        self.assertNotIn("RELATED-TO", names(vtodo_props(list(st.items.values())[0])))

    def test_toggle_children_completes_open_descendants(self):
        with Store(tree()) as st:
            m.toggle_task(st, parent_args(children=True))
            ts = st.tasks()
        self.assertTrue(all(ts[u]["done"] for u in ("p", "c1", "g1", "c2")))
        self.assertFalse(ts["x"]["done"])
        self.assertNotIn("/l/c2.ics", st.puts)  # already done: untouched
        self.assertEqual(ts["g1"]["parentUid"], "c1")  # links survive

    def test_toggle_without_children_only_parent(self):
        with Store(tree()) as st:
            m.toggle_task(st, parent_args(children=False))
            ts = st.tasks()
        self.assertTrue(ts["p"]["done"])
        self.assertFalse(ts["c1"]["done"])

    def test_reopen_never_cascades(self):
        items = tree()
        items["/l/p.ics"] = vtodo("p", "Parent", done=True)
        items["/l/c1.ics"] = vtodo("c1", "Child 1", ["RELATED-TO:p"], done=True)
        with Store(items) as st:
            m.toggle_task(st, parent_args(children=True))
            ts = st.tasks()
        self.assertFalse(ts["p"]["done"])
        self.assertTrue(ts["c1"]["done"])

    def test_delete_cascade_leaves_first(self):
        with Store(tree()) as st:
            m.delete_task(st, parent_args(cascade=True))
        self.assertEqual(st.deleted, ["/l/g1.ics", "/l/c1.ics", "/l/c2.ics", "/l/p.ics"])
        self.assertEqual(list(st.items), ["/l/x.ics"])

    def test_delete_without_cascade_only_parent(self):
        with Store(tree()) as st:
            m.delete_task(st, parent_args(cascade=False))
        self.assertEqual(st.deleted, ["/l/p.ics"])

    def test_delete_cascade_stops_on_conflict(self):
        with Store(tree(), conflict_on={"/l/c1.ics"}) as st, self.assertRaises(m.Fail) as cm:
            m.delete_task(st, parent_args(cascade=True))
        self.assertEqual(cm.exception.kind, "conflict")
        self.assertEqual(st.deleted, ["/l/g1.ics"])  # stopped before c1; parent kept
        self.assertIn("/l/p.ics", st.items)

    def test_changed_scope_never_writes(self):
        for key, value in (("etag", '"stale"'), ("scope", {}), ("scope", {"/l/g1.ics": '"past"'})):
            with Store(tree()) as st:
                arg = parent_args(cmd="delete", cascade=True)
                setattr(arg, key, value)
                result = m.operation_result(st, arg)
                self.assertEqual((result["kind"], result["confirmed"]), ("conflict", 0))
                self.assertFalse(st.deleted)

    def test_partial_completion_keeps_parent_open(self):
        with Store(tree()) as st:
            put = m.put

            def stop(dav, href, *rest):
                if href == "/l/c1.ics":
                    raise m.Fail("conflict", "changed")
                put(dav, href, *rest)
            m.put = stop
            result = m.operation_result(st, parent_args(cmd="toggle", children=True))
            self.assertEqual(st.puts, ["/l/g1.ics"])
            self.assertFalse(st.tasks()["p"]["done"])
            self.assertEqual((result["confirmed"], result["refreshed"]), (1, True))

    def test_delete_preserves_failure_if_refresh_fails(self):
        from unittest.mock import patch
        with Store(tree(), conflict_on={"/l/c1.ics"}) as st, patch.object(
                m, "list_tasks", side_effect=[store_list(st), m.Fail("network", "offline")]):
            result = m.operation_result(st, parent_args(cmd="delete", cascade=True))
            self.assertEqual(st.deleted, ["/l/g1.ics"])
            self.assertEqual((result["confirmed"], result["kind"]), (1, "conflict"))
            self.assertFalse(result["refreshed"])
            self.assertEqual(result["refreshError"], "offline")

    def test_lost_delete_response_is_unknown(self):
        with Store(tree()) as st:
            def timeout(*args):
                st.writing = True
                raise m.Fail("network", "timeout")
            st.request = timeout
            result = m.operation_result(st, parent_args(cmd="delete", cascade=False))
            self.assertTrue(result["unknown"])
            self.assertEqual(result["confirmed"], 0)
            self.assertTrue(result["refreshed"])

    def test_cli_flags_parse(self):
        seen = {}
        orig = m.Dav, m.pass_show, m.toggle_task, m.delete_task, m.create_task
        try:
            m.Dav = lambda url, u, p: Store({})
            m.pass_show = lambda e: "x"
            m.toggle_task = lambda dav, a: seen.setdefault("toggle", a.children)
            m.delete_task = lambda dav, a: seen.setdefault("delete", a.cascade)
            m.create_task = lambda dav, a: seen.setdefault("create", a.parent)
            import contextlib, io
            with contextlib.redirect_stdout(io.StringIO()):
                conn = ["--url", "https://h/l/", "--user-entry", "u", "--pass-entry", "p"]
                m.main(conn + ["toggle", "--href", "/l/p.ics", "--etag", '"e"', "--children"])
                m.main(conn + ["delete", "--href", "/l/p.ics", "--etag", '"e"', "--cascade"])
                m.main(conn + ["create", "--summary", "s", "--parent", "p"])
        finally:
            m.Dav, m.pass_show, m.toggle_task, m.delete_task, m.create_task = orig
        self.assertEqual(seen, {"toggle": True, "delete": True, "create": "p"})


if __name__ == "__main__":
    unittest.main(verbosity=1)
