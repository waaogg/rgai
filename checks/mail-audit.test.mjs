// Entirely synthetic local data. No inbox connections, URLs or service settings.
import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync,writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {randomBytes} from 'node:crypto';
import {day,minute,openDesk} from '../rollout/inbox/store.mjs';
import {mailAudit,mailHistory,mailHoldUntil,mailHoldForDesk,readMailSummary,suspendMail} from '../rollout/inbox/mail-audit.mjs';
import {cardPool} from '../rollout/inbox/card-pool.mjs';

const boss={role:'super',name:'test-supervisor'}, agent={role:'admin',name:'test-agent'};
const confirm={action:'hold24h',confirm:true,previousAt:0};
const now=Date.now();
const report={schema:2,generatedAt:now,total:9,checked:8,pending:4,flagged:1,markedUsed:1,
 reviewed:3,unchanged:2,oldestCheckAt:now-day,latestReviewAt:now-minute,
 links:5,opened:3,closed:2,expired:1,healthy:7,reauth:1,syncErrors:1,invalidGrant:1,linkedIssues:2,
 audited:4,completeAudits:3,latestAuditAt:now-2*minute,externalEvidence:1,
 inboxDone:4,inboxCount:16,junkDone:3,junkCount:0,sentDone:4,sentCount:1,
 draftsDone:4,draftsCount:0,archiveDone:4,archiveCount:3,deletedDone:4,deletedCount:1};

function fixture(t){
 const dir=mkdtempSync(join(tmpdir(),'rgai-mail-audit-')), file=join(dir,'overview-v2.json');
 const env={INBOX_DIR:dir,INBOX_KEY:randomBytes(32).toString('hex')}, databases=[];
 function connect(){const store=openDesk(env);databases.push(store.db);return store}
 t.after(()=>{
  for(const db of databases)db.close();
  rmSync(dir,{recursive:true,force:true,maxRetries:3});
 });
 function write(data){writeFileSync(file,typeof data==='string'?data:JSON.stringify(data))}
 return {file,write,connect};
}

test('mail audit, order history and holds require a supervisor before parsing input or touching storage',()=>{
 for(const who of [null,undefined,agent,{role:'supervisor'},{role:'Super'}]){
  assert.throws(()=>mailAudit(null,who,now,null),{publicStatus:403});
  assert.throws(()=>mailHistory(null,who,null),{publicStatus:403});
  assert.throws(()=>suspendMail(null,who,confirm,now),{publicStatus:403});
  assert.throws(()=>suspendMail(null,who,null,now),{publicStatus:403});
 }
});

test('missing, malformed, unexpected or inconsistent reports are discarded in full',t=>{
 const {file,write}=fixture(t);
 assert.equal(readMailSummary(now,file),null);
 const {total,...missing}=report;
 for(const bad of ['{','null','[]','{}',JSON.stringify(report)+' '.repeat(2048),missing,
  {...report,subject:'DO-NOT-EXPOSE'}, {...missing,other:total},
  ...[{schema:1},{schema:3},{generatedAt:0},{generatedAt:now+minute+1},{pending:4.5},{closed:-1},
   {links:'5'},{links:Number.MAX_SAFE_INTEGER+1},{opened:true},{flagged:null},
   {checked:10},{markedUsed:5},{reviewed:5},{unchanged:4},{opened:6},{expired:4},
   {latestReviewAt:0},{oldestCheckAt:0},{latestReviewAt:now+minute+1},{oldestCheckAt:now+minute+1}]
   .map(change=>({...report,...change}))]){
  write(bad);
  assert.equal(readMailSummary(now,file),null,JSON.stringify(bad).slice(0,180));
 }
});

test('summary freshness changes immediately after five minutes and zero counts are valid',t=>{
 const {file,write}=fixture(t);
 write(report);
 assert.deepEqual(readMailSummary(now+5*minute,file),{...report,stale:false});
 assert.deepEqual(readMailSummary(now+5*minute+1,file),{...report,stale:true});
 const empty={...Object.fromEntries(Object.keys(report).map(key=>[key,0])),schema:2,generatedAt:now};
 write(empty);
 assert.deepEqual(readMailSummary(now,file),{...empty,stale:false});
});

test('v2 distinguishes unaudited mailboxes from completed folders with zero messages',t=>{
 const {file,write}=fixture(t);
 const unseen={...report,completeAudits:0,audited:0,latestAuditAt:0,externalEvidence:0};
 for(const kind of ['inbox','junk','sent','drafts','archive','deleted']){
  unseen[kind+'Done']=0;unseen[kind+'Count']=0;
 }
 write(unseen);
 assert.deepEqual(readMailSummary(now,file),{...unseen,stale:false});
 write({...unseen,latestAuditAt:now});
 assert.equal(readMailSummary(now,file),null);
 write(report);
 const data=readMailSummary(now,file);
 assert.equal(data.junkDone,3);
 assert.equal(data.junkCount,0);
 assert.equal(data.audited-data.completeAudits,1);
 assert.equal(data.total-data.audited,5);
 assert.equal(data.latestAuditAt,now-2*minute);
});

test('v2 rejects impossible authorization, link, coverage and folder aggregates without leaking extra data',t=>{
 const {file,write}=fixture(t);
 const invalid=[{healthy:8},{syncErrors:-1},{reauth:'1'},{invalidGrant:3},{linkedIssues:3},
  {audited:10},{completeAudits:5},{latestAuditAt:now+minute+1},{externalEvidence:5},
  {audited:undefined},{senderDomains:['private.invalid']},{credential:'private'}];
 for(const kind of ['inbox','junk','sent','drafts','archive','deleted']){
  invalid.push({[kind+'Done']:5},{[kind+'Done']:2},{[kind+'Count']:undefined},
   {[kind+'Count']:1.5},{completeAudits:0,[kind+'Done']:0,[kind+'Count']:1});
 }
 for(const change of invalid){
  write({...report,...change});
  assert.equal(readMailSummary(now,file),null,Object.keys(change).join(','));
 }
});

test('only Outlook counts, eight recent times/order references and numeric review totals reach the audit',t=>{
 const {file,write,connect}=fixture(t), s=connect();
 write(report);
 const add=(id,product,at)=>s.run('INSERT INTO card_pool(id,fingerprint,payload,added,added_by,issued,product) VALUES(?,?,?,?,?,?,?)',
  id,'private-fingerprint-'+id,at?null:'private-payload',now-day,'private-owner',at,product);
 for(let i=1;i<=10;i++)add(i,'outlook-mail',now-i);
 add(11,'outlook-mail',null);
 add(12,'codex-otp',now);
 add(13,'codex-otp',null);
 s.run("INSERT INTO cases(id,owner,source,topic,status,born,modified) VALUES('test','private','test','test','closed',?,?)",now-day,now);
 s.run("INSERT INTO messages(seq,case_id,private_text,speaker,at) VALUES(1,'test','private','staff',?)",now-1);
 s.run("INSERT INTO service_orders(number,case_id,service,state,created,changed,actor) VALUES(42,'test','private','done',?,?,'private')",now-day,now-1);
 s.run("INSERT INTO card_deliveries(case_id,seq,order_number,card_id,payload) VALUES('test',1,42,1,'private')");
 const expected={asOf:now,available:1,issued:10,hold:null,summary:{...report,stale:false},
  recent:Array.from({length:8},(_,i)=>({at:now-1-i,order:i===0?'MO-000042':null}))};
 assert.deepEqual(mailAudit(s,boss,now,file),expected);
 write({...report,unexpected:'private'});
 assert.deepEqual(mailAudit(s,boss,now,file),{...expected,summary:null});
});

function historyFixture(t){
 const s=fixture(t).connect();
 const seed=(id,product,at,number)=>{
  s.run('INSERT INTO card_pool(id,fingerprint,payload,added,added_by,issued,product) VALUES(?,?,?,?,?,?,?)',
   id,'private-fingerprint-'+id,at?null:'private-payload',now-day,'private-owner',at,product);
  if(!number)return;
  const key='private-case-'+id;
  s.run("INSERT INTO cases(id,owner,source,topic,status,born,modified) VALUES(?,'private','test','test','closed',?,?)",key,now-day,now);
  s.run("INSERT INTO messages(seq,case_id,private_text,speaker,at) VALUES(?,?,'private-message','staff',?)",id,key,at);
  s.run("INSERT INTO service_orders(number,case_id,service,state,created,changed,actor) VALUES(?,?,'private','done',?,?,'private')",number,key,now-day,at);
  s.run("INSERT INTO card_deliveries(case_id,seq,order_number,card_id,payload) VALUES(?,?,?,?,'private-delivery')",key,id,number,id);
 };
 // Nine tied times straddle the page boundary and a retained ledger row has no surviving order.
 for(let id=1;id<=9;id++)seed(id,'outlook-mail',now,40+id);
 seed(10,'outlook-mail',now-minute,null);
 seed(11,'outlook-mail',null,null);
 seed(12,'codex-otp',now,420);
 const read=method=>(sql,...values)=>{
  assert.doesNotMatch(sql,/\b(?:payload|fingerprint|added_by|cases|messages|owner|private_text)\b|select\s+\*/i);
  return s[method](sql,...values)
 };
 const restricted={get:read('get'),all:read('all')};
 return query=>mailHistory(restricted,boss,new URLSearchParams(query));
}

test('history pages contain only Outlook issue times and order references with stable tie ordering and no stock rows',t=>{
 const read=historyFixture(t);
 assert.deepEqual(read(''),{page:1,limit:8,total:10,items:
  ['49','48','47','46','45','44','43','42'].map(n=>({at:now,order:'MO-0000'+n}))});
 const last={page:2,limit:8,total:10,items:[{at:now,order:'MO-000041'},{at:now-minute,order:null}]};
 assert.deepEqual(read('page=2'),last);
 assert.deepEqual(read('page=9999999'),last);
});

test('order search accepts exact normalized order references and cannot reveal a different product or a partial number',t=>{
 const read=historyFixture(t);
 const item={page:1,limit:8,total:1,items:[{at:now,order:'MO-000042'}]};
 for(const order of ['42','000042','MO-000042',' mo-42 '])assert.deepEqual(read({page:'2',order}),item);
 for(const order of ['4','420','000000000999'])assert.deepEqual(read({order}),{page:1,limit:8,total:0,items:[]});
});

test('invalid or duplicated filters fail before any database query',()=>{
 for(const query of ['page=0','page=-1','page=01','page=1.5','page=10000000','page=1&page=2',
  'order=MO-','order=MO-1a','order=42&order=43','order=1234567890123','order=MW-42','order=4%25','order=42+OR+1']){
  assert.throws(()=>mailHistory(null,boss,new URLSearchParams(query)),{publicStatus:400},query)
 }
});

test('explicit 24-hour confirmation is required and invalid requests never start a hold',t=>{
 const {connect}=fixture(t),s=connect();
 for(const request of [null,{},...[
  {confirm:undefined},{confirm:false},{confirm:'true'},{confirm:1},{action:'other'},
  {previousAt:undefined},{previousAt:'0'},{previousAt:0.5}
 ].map(change=>({...confirm,...change}))]){
  assert.throws(()=>suspendMail(s,boss,request,now),{publicStatus:400});
 }
 assert.equal(mailHoldUntil(s.get,now),0);
});

test('damaged pause record blocks Outlook without breaking unrelated polling',()=>{
 for(const v of ['{','null','[]','0','{"at":0}']){
  const get=()=>({v});
  assert.equal(mailHoldForDesk(get),-1);
  assert.throws(()=>mailHoldUntil(get),{publicStatus:503});
 }
});

test('two connections observing the same hold cannot renew, overwrite or replay it, even after expiry',t=>{
 const {connect,file}=fixture(t),a=connect(),b=connect(),other={role:'super',name:'second-supervisor'};
 for(const s of [a,b])assert.equal(mailAudit(s,boss,now,file).hold,null);
 assert.deepEqual(suspendMail(a,boss,confirm,now),{until:now+day});
 const current={...confirm,previousAt:now};
 for(const [s,who,data,time] of [[a,boss,confirm,now],[b,other,confirm,now+1],
  [b,other,current,now+day-1],[b,other,confirm,now+day]]){
  assert.throws(()=>suspendMail(s,who,data,time),{publicStatus:409});
 }
 assert.deepEqual(mailAudit(b,boss,now,file).hold,{actor:boss.name,at:now,until:now+day});
 assert.equal(mailHoldUntil(b.get,now+day-1),now+day);
 assert.equal(mailHoldUntil(a.get,now+day),0);
 assert.deepEqual(suspendMail(b,other,current,now+day),{until:now+2*day});
 assert.equal(mailHoldUntil(a.get,now+day),now+2*day);
 assert.throws(()=>suspendMail(a,boss,current,now+day+1),{publicStatus:409});
});

test('a hold is enforced before any stock read, dispatch, charge or write, without changing unrelated status',t=>{
 const {connect}=fixture(t),s=connect(),writer=connect();
 const ticket={id:'synthetic',topic:'选择和费用'}, unrelated={id:'codex-otp'};
 const forbidden=()=>assert.fail('Unexpected dispatch side effect');
 const checked=[];
 const pool=cardPool({...s,get:(sql,...args)=>{checked.push(sql);return s.get(sql,...args)},
  run:forbidden,throttle:forbidden,encrypt:forbidden,decrypt:forbidden},
  {requireMine:()=>{},log:forbidden},{deliveryOrder:()=>({blocked:''}),completeDelivery:forbidden});
 const before=pool.status(ticket,unrelated);
 assert.deepEqual(before,{available:0,issued:false,blocked:''});
 suspendMail(writer,boss,confirm,now);
 for(const who of [boss,agent]){
  checked.length=0;
  assert.throws(()=>s.tx(()=>pool.issue(ticket,{id:'outlook-mail'},who,now,forbidden)),
   {publicStatus:409,message:/暂停/});
  assert.ok(!checked.some(sql=>/\bcard_pool\b/i.test(sql)));
 }
 assert.deepEqual(pool.status(ticket,unrelated),before);
 assert.equal(pool.status(ticket,{id:'unrelated'}),undefined);
 assert.equal(s.get('SELECT count(*) n FROM card_deliveries').n,0);
 assert.equal(s.get('SELECT count(*) n FROM service_orders').n,0);
});
