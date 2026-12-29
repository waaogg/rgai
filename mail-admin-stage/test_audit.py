"""Run with python3 -m unittest test_audit.py. Fixtures contain no live data."""

from contextlib import closing
import importlib.util
import json
import os
from pathlib import Path
import sqlite3
import stat
import tempfile
import unittest
from unittest.mock import patch


spec = importlib.util.spec_from_file_location("audit", Path(__file__).with_name("maildesk-audit.py"))
audit = importlib.util.module_from_spec(spec)
spec.loader.exec_module(audit)

NOW = 1_800_000_000_123
EMPTY = dict(schema=2, generatedAt=NOW, total=0, checked=0, pending=0, flagged=0,
             markedUsed=0, reviewed=0, unchanged=0, oldestCheckAt=0, latestReviewAt=0,
             links=0, opened=0, closed=0, expired=0, reauth=0, syncErrors=0, linkedIssues=0,
             invalidGrant=0, healthy=0, audited=0, completeAudits=0, latestAuditAt=0,
             externalEvidence=0, inboxCount=0, inboxDone=0, junkCount=0, junkDone=0,
             sentCount=0, sentDone=0, draftsCount=0, draftsDone=0, archiveCount=0,
             archiveDone=0, deletedCount=0, deletedDone=0)


def example():
    return dict(complete=True, notice="not authenticated", folders=[
        dict(kind=kind, complete=True, count=0, senders=[], recipients=[])
        for kind in ("inbox", "junk", "sent", "drafts", "archive", "deleted")
    ])


class AuditTests(unittest.TestCase):
    def setUp(self):
        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.root = Path(temp.name)
        self.path = self.root / "overview-v2.json"
        self.sql("live", """CREATE TABLE accounts(
            id TEXT PRIMARY KEY, used INTEGER, historySignal TEXT, historyCheckedAt INTEGER,
            usageMarked INTEGER, status TEXT, revision INTEGER, mailRevision INTEGER, error TEXT)""")
        self.sql("live", """CREATE TABLE full_history_audits(
            accountId TEXT PRIMARY KEY, checkedAt INTEGER, report TEXT)""")
        self.sql("history-review", """CREATE TABLE history_reviews(
            account_id TEXT, inspected_at INTEGER, snapshot TEXT)""")
        self.sql("customer-links", """CREATE TABLE customer_links(
            id TEXT PRIMARY KEY, mailbox_id TEXT NOT NULL UNIQUE,
            activated_at INTEGER, closed_at INTEGER, expires_at INTEGER)""")
        self.sql("customer-links", """CREATE TABLE customer_binding(
            link_id TEXT PRIMARY KEY, account_id TEXT NOT NULL, address_hash TEXT NOT NULL UNIQUE)""")

    def links(self, rows):
        self.sql("customer-links", "INSERT INTO customer_links VALUES (?,?,?,?,?)",
                 [("link-"+key, "addr-"+key, *dates) for key, *dates in rows])
        self.sql("customer-links", "INSERT INTO customer_binding VALUES (?,?,?)",
                 [("link-"+key, key, "addr-"+key) for key, *_ in rows])

    def sql(self, name, statement, rows=None):
        with closing(sqlite3.connect(self.root / (name + ".sqlite"))) as db:
            if rows is None:
                db.execute(statement)
            else:
                db.executemany(statement, rows)
            db.commit()

    def account(self, key, signal="review", used=0, checked=NOW-5000, manual=0, status="ok", error=""):
        self.sql("live", "INSERT INTO accounts VALUES (?,?,?,?,?,?,?,?,?)",
                 [(key, used, signal, checked, manual, status, 3, 8, error)])

    def report(self, key, data, when=NOW-1000):
        self.sql("live", "INSERT INTO full_history_audits VALUES (?,?,?)",
                 [(key, when, json.dumps(data))])

    def review(self, key, when, **override):
        snapshot = dict(id=key, manualUsage=None, signal="review", status="ok",
                        revision=3, mailRevision=8, historyCheckedAt=NOW-5000)
        snapshot.update(override)
        self.sql("history-review", "INSERT INTO history_reviews VALUES (?,?,?)",
                 [(key, when, json.dumps(snapshot))])

    def test_empty(self):
        self.assertEqual(audit.overview(self.root, NOW), EMPTY)

    def test_counts_privacy_and_latest_revision(self):
        self.account("private-id-1")
        self.account("private-id-2", manual=1)
        self.account("missing")
        self.account("likely", "likely")
        self.account("marked", used=1, checked=NOW-7000)
        self.account("none", "none", checked=None)
        self.account("unchecked", "none", checked=0)
        self.review("private-id-1", NOW-10)
        self.review("private-id-1", NOW-450, mailRevision=7)
        self.review("private-id-2", NOW-500, manualUsage=False)
        self.review("marked", NOW-2)
        self.review("likely", NOW-1)
        self.review("orphan", NOW)
        self.links([
            ("none", None, None, None), ("marked", NOW-800, NOW-10, NOW-500),
            ("missing", NOW-200, None, NOW), ("likely", None, None, NOW-1),
            ("unchecked", NOW-800, None, NOW+1)
        ])
        before = {p: p.read_bytes() for p in self.root.glob("*.sqlite")}
        audit.publish(self.root, self.path, NOW)
        data = json.loads(self.path.read_text(encoding="utf-8"))
        self.assertEqual(data, dict(EMPTY, total=7, checked=5, pending=3, flagged=1,
                         markedUsed=1, reviewed=2, unchanged=1, oldestCheckAt=NOW-7000,
                         latestReviewAt=NOW-450, links=5, opened=3, closed=1, expired=2, healthy=7))
        self.assertTrue(all(type(value) is int for value in data.values()))
        self.assertNotIn("private-id", self.path.read_text(encoding="utf-8"))
        self.assertEqual(before, {p: p.read_bytes() for p in self.root.glob("*.sqlite")})
        if os.name == "posix":
            self.assertEqual(stat.S_IMODE(self.path.stat().st_mode), 0o640)

    def test_all_snapshot_fields_and_invalid_evidence(self):
        for index, difference in enumerate([
            dict(revision=4), dict(mailRevision=9), dict(historyCheckedAt=NOW-100),
            dict(manualUsage=False), dict(signal="none"), dict(status="error"),
        ]):
            self.account(str(index))
            self.review(str(index), NOW, **difference)
        self.account("broken")
        self.account("missing-field")
        self.sql("history-review", "INSERT INTO history_reviews VALUES (?,?,?)",
                 [("broken", NOW, "not-json"), ("missing-field", NOW, "{}")])
        result = audit.overview(self.root, NOW)
        self.assertEqual((result["reviewed"], result["unchanged"]), (8, 0))

    def test_issues_exclude_closed_expired_and_normal_links(self):
        self.account("reauth", status="reauth", error="检查（invalid_grant AADSTS70000）。")
        self.account("error", status="error", error="INVALID_GRANT")
        self.account("closed", status="error", error="not_invalid_grant")
        self.account("expired", status="reauth", error="invalid_grant_extra")
        self.account("normal", error="invalid_grant")
        self.account("pending", status="pending")
        self.links([
            ("reauth", None, None, None), ("error", NOW-1, None, NOW+1),
            ("closed", NOW-1, NOW, None), ("expired", None, None, NOW),
            ("orphan", None, None, None), ("normal", None, None, None),
            ("pending", None, None, None)
        ])
        row = audit.overview(self.root, NOW)
        self.assertEqual((row["healthy"], row["reauth"], row["syncErrors"], row["invalidGrant"]),
                         (1, 2, 2, 2))
        self.assertEqual((row["links"], row["opened"], row["closed"], row["expired"], row["linkedIssues"]),
                         (7, 2, 1, 1, 4))

    def test_links_use_account_bindings_and_flag_missing_or_mismatched_bindings(self):
        for i in range(10):
            self.account(str(i), status="ok" if i < 8 else "reauth")
        self.links([(str(i), None, None, None) for i in range(10)])
        self.assertEqual(audit.overview(self.root, NOW)["linkedIssues"], 2)
        self.sql("customer-links", "DELETE FROM customer_binding WHERE link_id='link-0'")
        self.sql("customer-links", "UPDATE customer_binding SET address_hash='other' WHERE link_id='link-1'")
        self.assertEqual(audit.overview(self.root, NOW)["linkedIssues"], 4)

    def test_partial_audits_count_only_completed_folders(self):
        first, second = example(), example()
        first["folders"][0].update(count=4, senders=[
            dict(domain="accountprotection.microsoft.com", claimedMicrosoft=True, count=4)])
        first["folders"][2].update(count=2, recipients=[
            dict(domain="private.example", claimedMicrosoft=False, count=2)])
        second["complete"] = False
        second["folders"][0].update(count=3, senders=[
            dict(domain="microsoft.com.private.example", claimedMicrosoft=False, count=1),
            dict(domain="private.example", claimedMicrosoft=False, count=2)])
        second["folders"][1].update(count=7, complete=False, reason="changed-during-audit")
        second["folders"][3].update(count=1)
        self.account("private-id-a")
        self.account("private-id-b")
        self.report("private-id-a", first)
        self.report("private-id-b", second, NOW-500)
        self.report("orphan", first, NOW)
        audit.publish(self.root, self.path, NOW)
        result = json.loads(self.path.read_text(encoding="utf-8"))
        self.assertEqual(result, dict(EMPTY, total=2, checked=2, pending=2, healthy=2,
                         oldestCheckAt=NOW-5000, audited=2, completeAudits=1, latestAuditAt=NOW-500,
                         externalEvidence=1, inboxCount=7, inboxDone=2, junkDone=1, sentCount=2,
                         sentDone=2, draftsDone=2, draftsCount=1, archiveDone=2, deletedDone=2))
        self.assertTrue(all(type(n) is int for n in result.values()))
        self.assertNotIn("private", self.path.read_text(encoding="utf-8"))

    def test_corrupt_reports_remain_incomplete(self):
        cases = [None, {}, [], {"complete": True, "folders": []}]
        for invalid in ({"kind": "inbox"}, {"count": -1}, {"count": True}, {"count": 1.1},
                        {"count": 100001}, {"complete": "true"}, {"complete": False},
                        {"senders": [None]}, {"senders": [] , "reason": "time-limit"},
                        {"count": 1, "senders": [dict(domain="outside.example", count=1,
                                                     claimedMicrosoft=True)]}):
            record = example()
            record["folders"][-1].update(invalid)
            cases.append(record)
        for i, invalid in enumerate(cases):
            self.account(str(i))
            self.report(str(i), invalid)
        self.account("broken")
        self.sql("live", "INSERT INTO full_history_audits VALUES (?,?,?)",
                 [("broken", NOW, "not json")])
        self.account("bad-time")
        self.report("bad-time", example(), NOW+60001)
        result = audit.overview(self.root, NOW)
        self.assertEqual(result["audited"], len(cases)+2)
        self.assertEqual(result["latestAuditAt"], NOW)
        self.assertEqual(result["completeAudits"], 0)
        self.assertEqual(result["externalEvidence"], 0)
        self.assertEqual(result["inboxDone"], 0)

    def test_failure_preserves_existing_snapshot(self):
        self.path.write_text("previous", encoding="utf-8")
        with patch.object(audit.os, "replace", side_effect=OSError):
            with self.assertRaises(OSError):
                audit.publish(self.root, self.path, NOW)
        self.assertFalse(list(self.root.glob(".overview-*")))
        missing = self.root / "history-review.sqlite"
        missing.unlink()
        with self.assertRaises(sqlite3.OperationalError):
            audit.publish(self.root, self.path, NOW)
        self.assertFalse(missing.exists())
        self.assertEqual(self.path.read_text(encoding="utf-8"), "previous")


if __name__ == "__main__":
    unittest.main()
