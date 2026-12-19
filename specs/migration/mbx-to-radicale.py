#!/usr/bin/env python3
"""One-off copy of VTODOs from the Mailbox.org Tasks list to Radicale.

Reads the source (never writes to it), writes new items to the target with
If-None-Match: *, so nothing on the target is overwritten. Dry run unless
--apply is given.

Each copy gets a fresh UID (so the same task never has one UID in two lists
that both sync to Tasks.org) and an X-MIGRATED-FROM:<old uid> property, which
makes re-runs skip what was already copied. RELATED-TO values are remapped to
the new UIDs when the parent was copied too.

Reuses the stdlib-only CalDAV helpers in the plugin's scripts/caldav-tasks.
Ran once on 2026-12-19 (11 open tasks); kept as a record and for
--include-done if the completed tasks are ever wanted on Radicale.

Usage:
  python3 -I mbx-to-radicale.py [--include-done] [--backup DIR] [--apply]
"""

import argparse
import datetime as dt
import importlib.machinery
import importlib.util
import os
import sys
import uuid

# The plugin's own CalDAV helper, two levels up from specs/migration/.
HELPER = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "..", "scripts", "caldav-tasks")
SRC_URL = "https://dav.mailbox.org/caldav/MzU/"
SRC_USER, SRC_PASS = "MAILBOX/MAILBOX_USER", "MAILBOX/MAILBOX_CALDAV_PASSWORD"
DST_URL = "https://radicale.gerbil-matrix.ts.net/jerid/2658216984933289502/"
DST_USER, DST_PASS = "SELFHOSTED/RADICALE_USER", "SELFHOSTED/RADICALE_PASS"
MARK = "X-MIGRATED-FROM"


def load_helper(path):
    loader = importlib.machinery.SourceFileLoader("mbx_tasks", path)
    spec = importlib.util.spec_from_loader("mbx_tasks", loader)
    mod = importlib.util.module_from_spec(spec)
    loader.exec_module(mod)
    return mod


def rewrite(m, ics, new_uid, old_uid, uid_map):
    """Swap the VTODO's UID, remap RELATED-TO, add the migration marker."""
    out, in_todo, depth = [], False, 0
    for line in m.unfold(ics):
        if line == "":
            continue
        if line == "BEGIN:VTODO" and not in_todo:
            in_todo, depth = True, 0
            out.append(line)
            continue
        if in_todo:
            if line.startswith("BEGIN:"):
                depth += 1
            elif line.startswith("END:") and depth > 0:
                depth -= 1
            elif line == "END:VTODO" and depth == 0:
                out.append("%s:%s" % (MARK, old_uid))
                out.append(line)
                in_todo = False
                continue
            elif depth == 0:
                name, params, value = m.split_prop(line)
                if name == "UID":
                    line = "UID:" + new_uid
                elif name == MARK:
                    continue
                elif name == "RELATED-TO" and value.strip() in uid_map:
                    line = "RELATED-TO" + (";" + params if params else "") + ":" + uid_map[value.strip()]
        out.append(line)
    return "\r\n".join(m.fold(l) for l in out) + "\r\n"


def raw_items(m, dav):
    """[(href, ics)] straight from the REPORT, untouched."""
    import urllib.parse
    import xml.etree.ElementTree as ET
    status, _, body = dav.request("REPORT", dav.url, m.REPORT_BODY, {
        "Depth": "1", "Content-Type": "application/xml; charset=utf-8"}, ok=(207,))
    items = []
    for resp in ET.fromstring(body).findall("d:response", m.NS):
        href = resp.find("d:href", m.NS)
        data = resp.find(".//c:calendar-data", m.NS)
        if href is not None and data is not None and data.text:
            items.append((urllib.parse.unquote(href.text.strip()), data.text))
    return items


def migrated_uids(m, items):
    done = set()
    for _, ics in items:
        for line in m.unfold(ics):
            name, _, value = m.split_prop(line)
            if name == MARK:
                done.add(value.strip())
    return done


def main(argv):
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--include-done", action="store_true", help="copy completed/cancelled tasks too")
    ap.add_argument("--backup", default=os.path.expanduser("~/Work/backups/mailbox-tasks-%s" % dt.date.today().isoformat()),
                    help="write every source .ics here first (default: %(default)s)")
    ap.add_argument("--apply", action="store_true", help="actually write to Radicale")
    ap.add_argument("--helper", default=HELPER)
    a = ap.parse_args(argv)

    m = load_helper(a.helper)
    src = m.Dav(SRC_URL, m.pass_show(SRC_USER), m.pass_show(SRC_PASS))
    dst = m.Dav(DST_URL, m.pass_show(DST_USER), m.pass_show(DST_PASS))

    items = raw_items(m, src)
    print("source: %d tasks at %s" % (len(items), SRC_URL))

    os.makedirs(a.backup, mode=0o700, exist_ok=True)
    for href, ics in items:
        name = href.rsplit("/", 1)[-1]
        with open(os.path.join(a.backup, name), "w", encoding="utf-8") as f:
            f.write(ics)
    print("backup: %d files in %s" % (len(items), a.backup))

    already = migrated_uids(m, raw_items(m, dst))
    plan = []
    for href, ics in items:
        t = m.task_from_ics(href, "", ics)
        if not t or not t["uid"]:
            print("  skip (unreadable): %s" % href)
            continue
        if t["done"] and not a.include_done:
            continue
        if t["uid"] in already:
            print("  skip (already copied): %s" % t["summary"])
            continue
        plan.append((t, ics))

    uid_map = {t["uid"]: str(uuid.uuid4()) for t, _ in plan}
    print("%s %d task(s) to %s%s" % ("copying" if a.apply else "would copy", len(plan), DST_URL,
                                     "" if a.include_done else " (open only; --include-done for all)"))
    failed = 0
    for t, ics in plan:
        new_uid = uid_map[t["uid"]]
        body = rewrite(m, ics, new_uid, t["uid"], uid_map)
        flag = "x" if t["done"] else " "
        print("  [%s] %s%s" % (flag, t["summary"], "  (due %s)" % t["dueDate"] if t["dueDate"] else ""))
        if not a.apply:
            continue
        try:
            m.put(dst, dst.path + new_uid + ".ics", body, create=True)
        except m.Fail as f:
            failed += 1
            print("      FAILED: %s" % f)
    if not a.apply:
        print("dry run: nothing written. Re-run with --apply.")
    elif failed:
        print("%d failed; re-run to retry (copied ones are skipped)." % failed)
    return 1 if failed else 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
