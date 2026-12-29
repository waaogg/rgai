"""Publish numeric counts from saved Maildesk records, without contacting any mailbox."""

from contextlib import closing
import json
import os
from pathlib import Path
import re
import sqlite3
import tempfile
import time


SOURCE = Path("/var/lib/maildesk")
TARGET = Path("/run/rgai-mail-audit/overview-v2.json")
FOLDERS = ("inbox", "junk", "sent", "drafts", "archive", "deleted")
MAX_SAFE_INTEGER = 2**53 - 1
HOST = re.compile(r"(?:[a-z0-9](?:[a-z0-9-]*[a-z0-9])?\.)+[a-z]{2,63}")
GRANT = re.compile(r"(?<![a-z0-9_])invalid_grant(?![a-z0-9_])", re.I)


def _readonly(path):
    return path.resolve().as_uri() + "?mode=ro"


def _invalid_grant(value):
    return int(isinstance(value, str) and bool(GRANT.search(value)))


def _unique_keys(items):
    obj = dict(items)
    if len(obj) != len(items):
        raise ValueError("Duplicate report field")
    return obj


def _integer(value, minimum=0, maximum=MAX_SAFE_INTEGER):
    return type(value) is int and minimum <= value <= maximum


def _external(rows):
    # Maildesk stores a count per claimed domain. Claims do not authenticate a sender.
    if not isinstance(rows, list) or len(rows) > 5001:
        raise ValueError("Invalid evidence list")
    seen = set()
    external = False
    for row in rows:
        if not isinstance(row, dict) or not _integer(row.get("count"), 1):
            raise ValueError("Invalid evidence")
        domain = row.get("domain")
        if (not isinstance(domain, str) or len(domain) > 190 or
                not HOST.fullmatch(domain) or domain in seen):
            raise ValueError("Invalid domain")
        seen.add(domain)
        ms = (domain in ("microsoft.com", "microsoftonline.com") or
              domain.endswith((".microsoft.com", ".microsoftonline.com")))
        if row.get("claimedMicrosoft") is not ms:
            raise ValueError("Inconsistent domain label")
        external |= not ms
    return external


def _report(raw):
    data = json.loads(raw, object_pairs_hook=_unique_keys)
    if not isinstance(data, dict) or type(data.get("complete")) is not bool:
        raise ValueError("Invalid report")
    folders = data.get("folders")
    if not isinstance(folders, list) or len(folders) != len(FOLDERS):
        raise ValueError("Invalid folder list")
    seen, completed, external = set(), {}, False
    for folder in folders:
        if not isinstance(folder, dict):
            raise ValueError("Invalid folder")
        kind = folder.get("kind")
        if kind not in FOLDERS or kind in seen:
            raise ValueError("Unexpected or duplicate folder")
        seen.add(kind)
        if type(folder.get("complete")) is not bool or not _integer(folder.get("count"), 0, 100000):
            raise ValueError("Invalid folder count or state")
        external |= _external(folder.get("senders"))
        _external(folder.get("recipients"))
        if folder["complete"]:
            if folder.get("reason") or (not folder["count"] and (folder["senders"] or folder["recipients"])):
                raise ValueError("Inconsistent folder state")
            completed[kind] = folder["count"]
    if data["complete"] != (len(completed) == len(FOLDERS)):
        raise ValueError("Inconsistent audit status")
    return completed, external


def _audits(db, now):
    stats = dict(audited=0, completeAudits=0, latestAuditAt=0, externalEvidence=0)
    for kind in FOLDERS:
        stats[kind + "Count"] = stats[kind + "Done"] = 0
    # Only the latest report per mailbox is stored. Bound parsing to the same
    # byte limit as Maildesk. Malformed records count as attempted, incomplete audits.
    for row in db.execute("""
        SELECT f.checkedAt, CASE WHEN typeof(f.report)='text'
            AND length(cast(f.report AS blob))<=2000000 THEN cast(f.report AS blob) END AS report
          FROM main.full_history_audits f JOIN main.accounts a ON a.id=f.accountId
    """):
        stats["audited"] += 1
        if not _integer(row["checkedAt"], 1, now + 60000):
            continue
        stats["latestAuditAt"] = max(stats["latestAuditAt"], row["checkedAt"])
        try:
            completed, external = _report(row["report"])
        except (TypeError, ValueError, RecursionError):
            continue
        stats["externalEvidence"] += int(external)
        stats["completeAudits"] += int(len(completed) == len(FOLDERS))
        for kind, count in completed.items():
            stats[kind + "Count"] += count
            stats[kind + "Done"] += 1
    return stats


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
        db.create_function("is_invalid_grant", 1, _invalid_grant, deterministic=True)
        db.execute("PRAGMA trusted_schema=OFF")
        db.execute("PRAGMA temp_store=MEMORY")
        db.execute("PRAGMA query_only=ON")
        db.execute("ATTACH DATABASE ? AS reviews", (_readonly(source / "history-review.sqlite"),))
        db.execute("ATTACH DATABASE ? AS links", (_readonly(source / "customer-links.sqlite"),))
        db.execute("BEGIN")
        accounts = db.execute("""
            SELECT count(*) AS total,
                   count(CASE WHEN status='ok' THEN 1 END) AS healthy,
                   count(CASE WHEN status='reauth' THEN 1 END) AS reauth,
                   count(CASE WHEN status='error' THEN 1 END) AS syncErrors,
                   count(CASE WHEN status IN ('error','reauth') AND is_invalid_grant(error)
                       THEN 1 END) AS invalidGrant,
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
        # The mailbox_id column is an address fingerprint. Only the binding table
        # carries an account id. Treat missing or inconsistent bindings as unknown.
        links = db.execute("""
            SELECT count(*) AS links, count(activated_at) AS opened, count(closed_at) AS closed,
                   count(CASE WHEN closed_at IS NULL AND expires_at <= ? THEN 1 END) AS expired,
                   count(CASE WHEN closed_at IS NULL AND (expires_at IS NULL OR expires_at > ?)
                          AND a.status IS NOT 'ok' THEN 1 END) AS linkedIssues
              FROM links.customer_links l
              LEFT JOIN links.customer_binding b ON b.link_id=l.id AND b.address_hash=l.mailbox_id
              LEFT JOIN main.accounts a ON a.id=b.account_id
        """, (now, now)).fetchone()
        audits = _audits(db, now)
    result = dict(schema=2, generatedAt=now, **accounts, reviewed=reviewed,
                  unchanged=unchanged, latestReviewAt=latest, **links, **audits)
    if not all(_integer(value) for value in result.values()):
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
