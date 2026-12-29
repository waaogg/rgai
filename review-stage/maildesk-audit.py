"""Publish only aggregate review and link counts from local, read-only databases."""

from contextlib import closing
import json
import os
from pathlib import Path
import sqlite3
import tempfile
import time


SOURCE = Path("/var/lib/maildesk")
TARGET = Path("/run/rgai-mail-audit/overview.json")


def _readonly(path):
    return path.resolve().as_uri() + "?mode=ro"


def _unchanged(row):
    try:
        snapshot = json.loads(row["snapshot"])
    except (TypeError, ValueError, RecursionError):
        return False
    if not isinstance(snapshot, dict):
        return False
    # Only pending accounts enter this comparison, so a manual mark means false.
    expected = {
        "manualUsage": False if row["usageMarked"] else None,
        "signal": "review",
        "status": row["status"],
        "revision": row["revision"],
        "mailRevision": row["mailRevision"],
        "historyCheckedAt": row["historyCheckedAt"],
    }
    return all(
        key in snapshot and type(snapshot[key]) is type(value) and snapshot[key] == value
        for key, value in expected.items()
    )


def overview(source, now):
    with closing(sqlite3.connect(_readonly(source / "live.sqlite"), uri=True)) as db:
        db.row_factory = sqlite3.Row
        db.execute("PRAGMA trusted_schema=OFF")
        db.execute("PRAGMA temp_store=MEMORY")
        db.execute("PRAGMA query_only=ON")
        db.execute("ATTACH DATABASE ? AS reviews", (_readonly(source / "history-review.sqlite"),))
        db.execute("ATTACH DATABASE ? AS links", (_readonly(source / "customer-links.sqlite"),))
        db.execute("BEGIN")
        accounts = db.execute("""
            SELECT count(*) AS total,
                   count(CASE WHEN historyCheckedAt > 0 THEN 1 END) AS checked,
                   count(CASE WHEN used=0 AND historySignal='review' THEN 1 END) AS pending,
                   count(CASE WHEN used=0 AND historySignal='likely' THEN 1 END) AS flagged,
                   count(CASE WHEN used=1 THEN 1 END) AS markedUsed,
                   coalesce(min(CASE WHEN historyCheckedAt > 0 THEN historyCheckedAt END), 0)
                       AS oldestCheckAt
              FROM main.accounts
        """).fetchone()
        # Mirror Maildesk's latest-by-rowid rule. Missing or invalid snapshots
        # count as a recorded review, but never as unchanged.
        reviews = db.execute("""
            SELECT a.usageMarked, a.status, a.revision, a.mailRevision, a.historyCheckedAt,
                   r.inspected_at, r.snapshot
              FROM main.accounts a
              JOIN reviews.history_reviews r ON r.rowid=(
                  SELECT max(h.rowid) FROM reviews.history_reviews h WHERE h.account_id=a.id
              )
             WHERE a.used=0 AND a.historySignal='review'
        """)
        reviewed = unchanged = latest = 0
        for row in reviews:
            reviewed += 1
            unchanged += int(_unchanged(row))
            latest = max(latest, row["inspected_at"] or 0)
        links = db.execute("""
            SELECT count(*) AS links, count(activated_at) AS opened, count(closed_at) AS closed,
                   count(CASE WHEN closed_at IS NULL AND expires_at <= ? THEN 1 END) AS expired
              FROM links.customer_links
        """, (now,)).fetchone()
    result = dict(schema=1, generatedAt=now, **accounts, reviewed=reviewed,
                  unchanged=unchanged, latestReviewAt=latest, **links)
    if not all(type(value) is int and 0 <= value <= 2**53-1 for value in result.values()):
        raise ValueError("Invalid aggregate values")
    return result


def publish(source, target, now):
    data = overview(source, now)
    # Service manager owns the runtime directory and the reader group.
    file = tempfile.NamedTemporaryFile(
        mode="w", encoding="utf-8", dir=target.parent, prefix=".overview-", delete=False
    )
    try:
        with file:
            json.dump(data, file, separators=(",", ":"))
            file.write("\n")
            file.flush()
            os.fsync(file.fileno())
            os.chmod(file.name, 0o640)
        os.replace(file.name, target)
    finally:
        Path(file.name).unlink(missing_ok=True)


if __name__ == "__main__":
    publish(SOURCE, TARGET, time.time_ns() // 1_000_000)
