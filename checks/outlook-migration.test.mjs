import test from 'node:test'
import assert from 'node:assert/strict'
import {DatabaseSync} from 'node:sqlite'
import {randomBytes} from 'node:crypto'
import {mkdtempSync,rmSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {openDesk} from '../rollout/inbox/store.mjs'
import {conversations} from '../rollout/inbox/threads.mjs'
test('R4.7 card pool migration preserves old Codex stock and adds independent Outlook stock',t=>{
 const dir=mkdtempSync(join(tmpdir(),'mw-migration-'))
 const old=new DatabaseSync(join(dir,'consult.sqlite'))
 old.exec("CREATE TABLE card_pool(id INTEGER PRIMARY KEY,fingerprint TEXT NOT NULL UNIQUE,payload TEXT,added INTEGER NOT NULL,added_by TEXT NOT NULL,issued INTEGER,CHECK((issued IS NULL)=(payload IS NOT NULL))); INSERT INTO card_pool VALUES(1,'original','encrypted-old',1,'super',NULL);")
 old.close()
 const store=openDesk({INBOX_KEY:randomBytes(32).toString('hex'),INBOX_DIR:dir})
 t.after(()=>{store.db.close();rmSync(dir,{recursive:true,force:true,maxRetries:3})})
 const box=conversations(store),supervisor={name:'boss',role:'super'}
 assert.deepEqual(box.pool.stats(supervisor),{available:1,issued:0})
 assert.deepEqual(box.pool.stats(supervisor,'outlook-mail'),{available:0,issued:0})
 assert.equal(store.get('SELECT product FROM card_pool WHERE id=1').product,'codex-otp')
 assert.deepEqual(box.pool.importLinks(supervisor,{product:'outlook-mail',links:'https://example.org/fixture'}),{available:1,issued:0,added:1,duplicates:0})
 assert.deepEqual(box.pool.stats(supervisor),{available:1,issued:0})
})
