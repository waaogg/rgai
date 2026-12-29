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
EMPTY = dict(schema=1, generatedAt=NOW, total=0, checked=0, pending=0, flagged=0,
             markedUsed=0, reviewed=0, unchanged=0, oldestCheckAt=0, latestReviewAt=0,
             links=0, opened=0, closed=0, expired=0)


class AuditTests(unittest.TestCase):
    def setUp(self):
        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.root = Path(temp.name)
        self.path = self.root / "overview.json"
        self.sql("live", """CREATE TABLE accounts(
            id TEXT PRIMARY KEY, used INTEGER, historySignal TEXT, historyCheckedAt INTEGER,
            usageMarked INTEGER, status TEXT, revision INTEGER, mailRevision INTEGER)""")
        self.sql("history-review", """CREATE TABLE history_reviews(
            account_id TEXT, inspected_at INTEGER, snapshot TEXT)""")
        self.sql("customer-links", """CREATE TABLE customer_links(
            activated_at INTEGER, closed_at INTEGER, expires_at INTEGER)""")

    def sql(self, name, statement, rows=None):
        with closing(sqlite3.connect(self.root / (name + ".sqlite"))) as db:
            if rows is None:
                db.execute(statement)
            else:
                db.executemany(statement, rows)
            db.commit()

    def account(self, key, signal="review", used=0, checked=NOW-5000, manual=0):
        self.sql("live", "INSERT INTO accounts VALUES (?,?,?,?,?,?,?,?)",
                 [(key, used, signal, checked, manual, "ok", 3, 8)])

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
        self.sql("customer-links", "INSERT INTO customer_links VALUES (?,?,?)", [
            (None, None, None), (NOW-800, NOW-10, NOW-500), (NOW-200, None, NOW),
            (None, None, NOW-1), (NOW-800, None, NOW+1)
        ])
        before = {p: p.read_bytes() for p in self.root.glob("*.sqlite")}
        audit.publish(self.root, self.path, NOW)
        data = json.loads(self.path.read_text(encoding="utf-8"))
        self.assertEqual(data, dict(EMPTY, total=7, checked=5, pending=3, flagged=1,
                         markedUsed=1, reviewed=2, unchanged=1, oldestCheckAt=NOW-7000,
                         latestReviewAt=NOW-450, links=5, opened=3, closed=1, expired=2))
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
