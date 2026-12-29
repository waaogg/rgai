// All R4.5 data is additive. Historical messages have no invented staff identity.
// The queue is a compact change feed with at most one entry per surviving ticket.
export function setupWork(db){
 db.exec(`
 CREATE TABLE IF NOT EXISTS staff_work(
  case_id TEXT PRIMARY KEY REFERENCES cases(id) ON DELETE CASCADE,
  assignee TEXT, waiting INTEGER, ai_allowed INTEGER NOT NULL DEFAULT 0, ai_at INTEGER,
  private_rev INTEGER NOT NULL DEFAULT 0);
 CREATE INDEX IF NOT EXISTS staff_owner ON staff_work(assignee);
 CREATE TABLE IF NOT EXISTS staff_reads(
  case_id TEXT REFERENCES cases(id) ON DELETE CASCADE, actor TEXT NOT NULL, seq INTEGER NOT NULL,
  PRIMARY KEY(case_id,actor));
 CREATE TABLE IF NOT EXISTS staff_actions(
  id INTEGER PRIMARY KEY AUTOINCREMENT, case_id TEXT NOT NULL REFERENCES cases(id) ON DELETE CASCADE,
  actor TEXT NOT NULL, kind TEXT NOT NULL, target TEXT, content TEXT, at INTEGER NOT NULL);
 CREATE INDEX IF NOT EXISTS staff_log ON staff_actions(case_id,id);
 CREATE TABLE IF NOT EXISTS staff_authors(
  seq INTEGER PRIMARY KEY REFERENCES messages(seq) ON DELETE CASCADE, actor TEXT NOT NULL);
 CREATE TABLE IF NOT EXISTS staff_drafts(
  case_id TEXT REFERENCES cases(id) ON DELETE CASCADE, actor TEXT NOT NULL, cycle INTEGER NOT NULL,
  draft_rev TEXT NOT NULL, basis INTEGER NOT NULL, content TEXT, updated INTEGER NOT NULL,
  PRIMARY KEY(case_id,actor,cycle));
 CREATE TABLE IF NOT EXISTS staff_feed(
  n INTEGER PRIMARY KEY AUTOINCREMENT, case_id TEXT UNIQUE NOT NULL REFERENCES cases(id) ON DELETE CASCADE);
 CREATE TABLE IF NOT EXISTS cash_channels(
  channel TEXT PRIMARY KEY CHECK(channel IN ('wechat','alipay')), version TEXT NOT NULL,
  merchant TEXT, image TEXT, mime TEXT, updated INTEGER NOT NULL, actor TEXT NOT NULL);
 CREATE TABLE IF NOT EXISTS cash_cards(
  seq INTEGER PRIMARY KEY REFERENCES messages(seq) ON DELETE CASCADE, case_id TEXT REFERENCES cases(id) ON DELETE CASCADE,
  channel TEXT NOT NULL, version TEXT NOT NULL, merchant TEXT NOT NULL,
  created INTEGER NOT NULL, revoked INTEGER, revoked_by TEXT);
 CREATE INDEX IF NOT EXISTS cash_by_case ON cash_cards(case_id,created);
 CREATE INDEX IF NOT EXISTS cash_versions ON cash_cards(channel,version);
 CREATE TABLE IF NOT EXISTS cash_history(
  id INTEGER PRIMARY KEY, channel TEXT NOT NULL, actor TEXT NOT NULL, action TEXT NOT NULL, version TEXT NOT NULL, at INTEGER NOT NULL);
 -- Separate, additive data so existing tickets and older releases keep their original layout.
 CREATE TABLE IF NOT EXISTS case_people(
  case_id TEXT PRIMARY KEY REFERENCES cases(id) ON DELETE CASCADE, nickname TEXT NOT NULL);
 CREATE TABLE IF NOT EXISTS customer_profiles(
  id TEXT PRIMARY KEY, kind TEXT NOT NULL, contact_hash TEXT NOT NULL, payload TEXT NOT NULL,
  secret_hash TEXT UNIQUE NOT NULL, created INTEGER NOT NULL);
 CREATE INDEX IF NOT EXISTS profile_contact ON customer_profiles(contact_hash);
 CREATE TABLE IF NOT EXISTS customer_access(
  profile TEXT NOT NULL REFERENCES customer_profiles(id) ON DELETE CASCADE,
  owner TEXT NOT NULL, granted INTEGER NOT NULL, PRIMARY KEY(profile,owner));
 CREATE INDEX IF NOT EXISTS access_by_owner ON customer_access(owner,profile);
 CREATE TABLE IF NOT EXISTS case_profiles(
  case_id TEXT PRIMARY KEY REFERENCES cases(id) ON DELETE CASCADE,
  profile TEXT NOT NULL REFERENCES customer_profiles(id) ON DELETE CASCADE);
 CREATE INDEX IF NOT EXISTS profile_history ON case_profiles(profile,case_id);
 CREATE TRIGGER IF NOT EXISTS clear_unused_profile AFTER DELETE ON case_profiles WHEN
  NOT EXISTS (SELECT 1 FROM case_profiles WHERE profile=old.profile) BEGIN
  DELETE FROM customer_profiles WHERE id=old.profile;
 END;
 CREATE TRIGGER IF NOT EXISTS detach_expired_profile BEFORE UPDATE OF modified ON cases
 WHEN new.modified-old.modified>2592000000 BEGIN
  DELETE FROM case_profiles WHERE case_id=old.id;
 END;
 CREATE TABLE IF NOT EXISTS service_orders(
  number INTEGER PRIMARY KEY AUTOINCREMENT, case_id TEXT NOT NULL REFERENCES cases(id) ON DELETE CASCADE,
  service TEXT NOT NULL, cents INTEGER, state TEXT NOT NULL, created INTEGER NOT NULL, changed INTEGER NOT NULL, actor TEXT NOT NULL);
 CREATE INDEX IF NOT EXISTS service_by_case ON service_orders(case_id,number);
 -- A used row retains only a keyed fingerprint and stock metadata. The
 -- customer's encrypted copy follows the ticket's normal deletion policy.
 CREATE TABLE IF NOT EXISTS card_pool(
  id INTEGER PRIMARY KEY, fingerprint TEXT NOT NULL UNIQUE, payload TEXT,
  added INTEGER NOT NULL, added_by TEXT NOT NULL, issued INTEGER,
  CHECK((issued IS NULL) = (payload IS NOT NULL)));
 CREATE INDEX IF NOT EXISTS card_available ON card_pool(id) WHERE issued IS NULL;
 CREATE TABLE IF NOT EXISTS card_deliveries(
  case_id TEXT PRIMARY KEY REFERENCES cases(id) ON DELETE CASCADE,
  seq INTEGER NOT NULL UNIQUE REFERENCES messages(seq) ON DELETE CASCADE,
  order_number INTEGER NOT NULL UNIQUE REFERENCES service_orders(number) ON DELETE CASCADE,
  card_id INTEGER NOT NULL UNIQUE REFERENCES card_pool(id), payload TEXT NOT NULL);
 CREATE TABLE IF NOT EXISTS past_bookings(
  id INTEGER PRIMARY KEY, case_id TEXT NOT NULL REFERENCES cases(id) ON DELETE CASCADE,
  state TEXT NOT NULL, starts INTEGER NOT NULL, ends INTEGER NOT NULL, changed INTEGER NOT NULL);
 CREATE INDEX IF NOT EXISTS booking_history ON past_bookings(case_id,starts);
 CREATE TABLE IF NOT EXISTS uu_shares(
  case_id TEXT PRIMARY KEY REFERENCES cases(id) ON DELETE CASCADE, agent TEXT NOT NULL,
  ref TEXT NOT NULL, expires INTEGER NOT NULL, payload TEXT, viewed INTEGER);
 CREATE INDEX IF NOT EXISTS uu_ttl ON uu_shares(expires);
 CREATE TRIGGER IF NOT EXISTS uu_unassign AFTER UPDATE OF assignee ON staff_work
 WHEN new.assignee IS NOT old.assignee BEGIN
  DELETE FROM uu_shares WHERE case_id=new.case_id;
 END;
 CREATE TABLE IF NOT EXISTS mail_authors(
  seq INTEGER PRIMARY KEY REFERENCES messages(seq) ON DELETE CASCADE, email_id TEXT NOT NULL);
 CREATE TABLE IF NOT EXISTS mail_analysis(
  message_hash TEXT PRIMARY KEY REFERENCES mail_receipts(message_hash) ON DELETE CASCADE, method TEXT NOT NULL);
 CREATE TABLE IF NOT EXISTS mail_reviews(
  action_id INTEGER PRIMARY KEY REFERENCES staff_actions(id) ON DELETE CASCADE,
  case_id TEXT NOT NULL REFERENCES cases(id) ON DELETE CASCADE, reason TEXT NOT NULL, resolved INTEGER);
 CREATE INDEX IF NOT EXISTS review_case ON mail_reviews(case_id,resolved);
 INSERT OR IGNORE INTO meta(k,v) VALUES('desk-generation',lower(hex(randomblob(12))));
 CREATE TRIGGER IF NOT EXISTS desk_open AFTER INSERT ON cases BEGIN
   INSERT INTO staff_work(case_id,waiting) VALUES(new.id,new.born);
   INSERT INTO staff_feed(case_id) VALUES(new.id);
 END;
 CREATE TRIGGER IF NOT EXISTS desk_modified AFTER UPDATE OF revision ON cases
 WHEN new.revision<>old.revision BEGIN
   INSERT OR REPLACE INTO staff_feed(case_id) VALUES(new.id);
 END;
 CREATE TRIGGER IF NOT EXISTS desk_deleted AFTER DELETE ON cases BEGIN
   UPDATE meta SET v=lower(hex(randomblob(12))) WHERE k='desk-generation';
 END;
 CREATE TRIGGER IF NOT EXISTS desk_seen AFTER UPDATE OF seen ON ticket_info
 WHEN new.seen<>old.seen BEGIN
   DELETE FROM staff_feed WHERE case_id=new.case_id;
   INSERT INTO staff_feed(case_id) VALUES(new.case_id);
 END;
 CREATE TRIGGER IF NOT EXISTS desk_read_new AFTER INSERT ON staff_reads BEGIN
   DELETE FROM staff_feed WHERE case_id=new.case_id;
   INSERT INTO staff_feed(case_id) VALUES(new.case_id);
 END;
 CREATE TRIGGER IF NOT EXISTS desk_read_changed AFTER UPDATE OF seq ON staff_reads
 WHEN new.seq<>old.seq BEGIN
   DELETE FROM staff_feed WHERE case_id=new.case_id;
   INSERT INTO staff_feed(case_id) VALUES(new.case_id);
 END;
 CREATE TRIGGER IF NOT EXISTS desk_private AFTER UPDATE OF private_rev ON staff_work BEGIN
   DELETE FROM staff_feed WHERE case_id=new.case_id;
   INSERT INTO staff_feed(case_id) VALUES(new.case_id);
 END;
 INSERT INTO staff_work(case_id,waiting)
 SELECT id,CASE WHEN status NOT IN ('closed','replied') THEN coalesce(
 (SELECT at FROM messages WHERE seq=c.last_guest),born) END
 FROM cases c WHERE NOT EXISTS(SELECT 1 FROM staff_work w WHERE w.case_id=c.id);
 INSERT INTO staff_feed(case_id) SELECT id FROM cases c
 WHERE NOT EXISTS(SELECT 1 FROM staff_feed f WHERE f.case_id=c.id)
 ORDER BY c.modified ASC,c.rowid ASC;
 `);
 const columns=db.prepare('PRAGMA table_info(card_pool)').all();
 if(!columns.some(c=>c.name==='product'))db.exec("ALTER TABLE card_pool ADD COLUMN product TEXT NOT NULL DEFAULT 'codex-otp'");
 db.exec('CREATE INDEX IF NOT EXISTS card_product_available ON card_pool(product,id) WHERE issued IS NULL');
}
