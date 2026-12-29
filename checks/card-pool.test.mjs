// Synthetic inventory only. These URLs are data, never fetched.
import test from 'node:test';
import a from 'node:assert/strict';
import {randomBytes,randomUUID as uuid} from 'node:crypto';
import {mkdtempSync,readdirSync,readFileSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {openDesk,day} from '../rollout/inbox/store.mjs';
import {conversations} from '../rollout/inbox/threads.mjs';
import {items} from '../rollout/inbox/offers.mjs';
import {policyName} from '../rollout/inbox/intake.mjs';
import {createAssist} from '../rollout/inbox/assist.mjs';
import {composeTicket} from '../rollout/mail/ticket.mjs';

const manager={name:'alice',role:'super'},agent={name:'bruce',role:'admin'};
const offer=items['codex-otp'];
const status=n=>e=>e.publicStatus===n;
const link=i=>'https://stock.example.com/receive?key=synthetic-secret-'+i+'&lang=zh';
const input=(t,action,more={})=>({id:t.id,version:t.version,action,request:uuid(),...more});
function make(ctx){
 const dir=mkdtempSync(join(tmpdir(),'mw-card-pool-'));
 const env={INBOX_KEY:randomBytes(32).toString('hex'),INBOX_DIR:dir};
 const handles=[];
 function connect(){const s=openDesk(env);handles.push(s.db);return s}
 ctx.after(()=>{for(const db of handles)db.close();rmSync(dir,{recursive:true,force:true,maxRetries:3})});
 const s=connect(),box=conversations(s),owner=uuid();
 const start=(more={})=>box.guest(owner,{source:'full',request:uuid(),topic:'选择和费用',consent:true,disclosure:policyName,
  text:'想咨询这项服务。',nickname:'演示客户',details:{product:offer.label,member:'没有会员'},...more});
 const act=(t,k,more={},actor=agent)=>box.admin(input(t,k,more),Date.now(),[],actor);
 const add=links=>box.pool.importLinks(manager,{links});
 const stats=()=>box.pool.stats(manager);
 return {s,box,owner,start,act,add,stats,dir,connect}
}
test('only super admins can manage inventory. Imports validate the entire batch and skip duplicates',ctx=>{
 const {box,stats,add}=make(ctx);
 a.equal(offer.name,'Codex 接验证码');a.equal(offer.amount,9.9);a.equal(offer.bookable,false);
 a.throws(()=>box.pool.stats(agent),status(403));
 a.throws(()=>box.pool.importLinks(agent,{links:link(1)}),status(403));
 for(const invalid of ['no URL','http://stock.example.com/unsafe','https://127.0.0.1/a','https://192.168.2.1/b','https://10.0.0.1/c',
   'https://[::1]/','https://internal.local/a','https://user:pass@stock.example.com/a','javascript:alert(1)']){
  a.throws(()=>add(link(1)+'\n'+invalid),e=>status(422)(e)&&!e.message.includes('synthetic-secret-'))
 }
 a.throws(()=>add(Array.from({length:101},(_,i)=>link(i)).join('\n')),status(422));
 a.deepEqual(stats(),{available:0,issued:0});
 a.deepEqual(add([link(1),link(2),link(1)].join('\r\n')),{available:2,issued:0,added:2,duplicates:1});
 a.deepEqual(add(link(2).replace('stock.example.com','STOCK.example.com:443')),{available:2,issued:0,added:0,duplicates:1})
 a.deepEqual(add(link(1).replace('https:','https\\:')+'\\'),{available:2,issued:0,added:0,duplicates:1})
});
test('requires the actual consultation product, a live ticket, its assignee and available stock',ctx=>{
 const {box,owner,start,act,add,stats}=make(ctx);
 const fresh=start(),claimed=act(fresh,'claim');
 a.equal(claimed.delivery.available,0);
 a.match(claimed.templates[0].text,/¥9\.9\/次/);
 a.match(claimed.templates[1].text,/最多换 6 次/);
 a.throws(()=>act(claimed,'issueCard'),status(409));
 a.equal(box.current(owner,claimed.id).orders.length,0);
 add(link(1));
 const other=act(start({text:offer.label,details:{product:items.office.label,member:'没有会员'}}),'claim');
 a(!other.delivery);
 a.throws(()=>act(other,'issueCard',{product:offer.label}),status(409));
 const afterSale=act(start({topic:'售后排查',details:{product:offer.label,system:'Windows 11',stage:'使用时出错'}}),'claim');
 a(!afterSale.delivery);
 a.throws(()=>act(afterSale,'issueCard'),status(409));
 const unclaimed=start();
 a.throws(()=>act(unclaimed,'issueCard'),status(409));
 a.throws(()=>act(claimed,'issueCard',{},manager),status(409));
 const closed=box.transition(owner,input(claimed,'close'));
 a.throws(()=>act(closed,'issueCard'),status(409));
 a.deepEqual(stats(),{available:1,issued:0})
});
test('one delivery creates one ¥9.90 order. Retries, a second connection and reopening cannot consume another link',ctx=>{
 const {s,box,owner,start,act,add,stats,connect}=make(ctx);
 add(link(1)+'\n'+link(2));
 const t=act(start(),'claim'),id=t.id,second=conversations(connect());
 const issue=input(t,'issueCard'),stale=input(second.staffRead(id,agent,false),'issueCard');
 const sent=box.admin(issue,Date.now(),[],agent),seq=sent.messages.at(-1).seq;
 a.equal(sent.status,'replied');a.equal(sent.waiting,null);a(sent.delivery.issued);a.equal(sent.delivery.available,1);
 a.equal(sent.messages.at(-1).author,agent.name);
 a.equal(sent.orders.length,1);a.equal(sent.orders[0].state,'done');
 a.equal(sent.orders[0].price,'¥9.90');a.equal(sent.orders[0].service,offer.name);
 a.equal(s.get('SELECT payload FROM card_pool WHERE issued IS NOT NULL').payload,null);
 a.equal(s.get('SELECT order_number FROM card_deliveries WHERE case_id=?',id).order_number,sent.orders[0].number);
 const customer=box.current(owner,id);
 a.equal(customer.messages.at(-1).delivery,true);a.equal(customer.delivery,undefined);
 a.equal(box.listing(owner)[0].unread,1);a.equal(box.listing(owner)[0].paymentCards,0);
 a.equal(box.revealDelivery(owner,{id,seq}).url,link(1));
 a.equal(second.admin(issue,Date.now(),[],agent).messages.length,sent.messages.length);
 a.throws(()=>second.admin(stale,Date.now(),[],agent),status(409));
 a.throws(()=>act(sent,'issueCard'),status(409));
 const receipt=box.receipt(issue,agent);
 a(receipt.recorded);a.equal(receipt.thread.messages.at(-1).seq,seq);
 a.equal(box.receipt(issue,manager).recorded,false);
 const closed=act(sent,'close'),again=act(box.transition(owner,input(closed,'reopen')),'claim');
 a.throws(()=>act(again,'issueCard'),status(409));
 a.equal(box.current(owner,id).orders.length,1);
 a.deepEqual(add(link(1)),{available:1,issued:1,added:0,duplicates:1});
 const next=act(act(start(),'claim'),'issueCard');
 a.equal(box.revealDelivery(owner,{id:next.id,seq:next.messages.at(-1).seq}).url,link(2));
 a.deepEqual(stats(),{available:0,issued:2});
 a.equal(s.get('PRAGMA foreign_key_check'),undefined)
});
test('completes the matching order and rejects cancelled, mismatched or unrelated orders',ctx=>{
 const {start,act,add,stats}=make(ctx);
 add(link(1)+'\n'+link(2));
 const order=(amount,service=offer.name)=>act(act(start(),'claim'),'recordOrder',{service,amount});
 const match=order('9.90'),sent=act(match,'issueCard');
 a.equal(sent.orders.length,1);a.equal(sent.orders[0].state,'done');
 a.equal(sent.orders[0].number,match.orders[0].number);
 const pending=order('9.9'),cancelled=act(pending,'cancelOrder',{number:pending.orders[0].number});
 for(const wrong of [cancelled,order('9.99'),order('9.90',items.office.name)]){
  a(wrong.delivery.blocked);a.throws(()=>act(wrong,'issueCard'),status(409))
 }
 a.deepEqual(stats(),{available:1,issued:1})
});
test('a failure writing the final request receipt rolls back the allocation, order and message together',ctx=>{
 const {s,box,owner,start,act,add,stats}=make(ctx);
 add(link(1));
 const before=act(start(),'claim'),req=input(before,'issueCard');
 s.db.exec("CREATE TEMP TRIGGER fail_receipt BEFORE INSERT ON requests BEGIN SELECT RAISE(ABORT,'test receipt failure'); END;");
 a.throws(()=>box.admin(req,Date.now(),[],agent),/test receipt failure/);
 s.db.exec('DROP TRIGGER fail_receipt');
 a.equal(box.receipt(req,agent).recorded,false);
 const after=box.staffRead(before.id,agent,false);
 a.equal(after.version,before.version);a.equal(after.privateRev,before.privateRev);
 a.deepEqual(after.messages,before.messages);a.deepEqual(after.orders,[]);
 a.deepEqual(stats(),{available:1,issued:0});
 const sent=box.admin(req,Date.now(),[],agent);
 a.equal(box.revealDelivery(owner,{id:sent.id,seq:sent.messages.at(-1).seq}).url,link(1));
 a.deepEqual(stats(),{available:0,issued:1})
});
test('only an authorized customer can reveal the matching link. No plaintext in lists, chats, AI, mail or SQLite',async ctx=>{
 const {s,box,owner,start,act,add,dir}=make(ctx);
 const contact={kind:'email',value:'fixture@example.invalid',allow:true};
 add(link(1)+'\n'+link(2));
 const t=act(act(start({contact,aiConsent:true}),'claim'),'issueCard');
 const id=t.id,seq=t.messages.at(-1).seq,ref={id,seq},other=start(),device=uuid();
 for(const get of [()=>box.revealDelivery(device,ref),()=>box.revealDelivery(owner,{id:other.id,seq}),
  ()=>box.revealDelivery(owner,{id,seq:t.messages[0].seq})])a.throws(get,status(404));
 const {code}=box.backup(owner,{id});
 box.restore(device,uuid(),{contact,code});
 a.deepEqual(box.revealDelivery(device,ref),{url:link(1)});
 box.transition(owner,input(t,'unlinkContact'));
 a.throws(()=>box.revealDelivery(device,ref),status(404));
 a.deepEqual(box.revealDelivery(owner,ref),{url:link(1)});
 const desk=box.staffRead(id,agent,false),requests=[];
 const suggest=createAssist(s,box,{env:{RGAI_AI_ENABLED:'1',OPENCODE_GO_API_KEY:'synthetic-only'},
  fetchImpl:async(_,init)=>{requests.push(init.body);return Response.json({choices:[]})}});
 const draft=await suggest(agent,{id,version:desk.version,privateRev:desk.privateRev,mode:'reply'});
 a.equal(requests.length,0);a.equal(draft.source,'local');a.match(draft.text,/单次链接/);
 const mail=composeTicket(s,s.get('SELECT * FROM jobs WHERE case_id=?',id),'https://demo.invalid','netease');
 a(mail?.text);
 for(const view of [t,desk,box.current(owner,id),box.current(undefined,id),box.listing(owner),box.list(manager),mail,requests,draft]){
  a.doesNotMatch(JSON.stringify(view),/synthetic-secret-|stock\.example\.com/)
 }
 for(const file of readdirSync(dir)){
  const bytes=readFileSync(join(dir,file));
  a(!bytes.includes('synthetic-secret-'));a(!bytes.includes('stock.example.com'))
 }
});
test('ticket cleanup revokes access and keeps spent links out of future imports without losing unused stock',ctx=>{
 const {s,box,owner,start,act,add,stats}=make(ctx);
 add(link(1)+'\n'+link(2));
 const t=act(act(start(),'claim'),'issueCard');
 const ref={id:t.id,seq:t.messages.at(-1).seq};
 s.cleanup(Date.now()+31*day);
 a.throws(()=>box.revealDelivery(owner,ref),status(404));
 a.equal(s.get('SELECT COUNT(*) n FROM service_orders').n,0);
 a.equal(s.get('SELECT COUNT(*) n FROM card_deliveries').n,0);
 a.equal(s.get('PRAGMA foreign_key_check'),undefined);
 a.equal(add(link(1)).duplicates,1);a.equal(stats().available,1);
 const next=act(act(start(),'claim'),'issueCard');
 a.equal(box.revealDelivery(owner,{id:next.id,seq:next.messages.at(-1).seq}).url,link(2));
 a.equal(s.get('PRAGMA quick_check').quick_check,'ok')
});
test('Outlook and Codex inventory remain isolated with correct product pricing',ctx=>{
 const {box,owner,start,act,add,stats}=make(ctx);
 const outlook=items['outlook-mail'];
 a.equal(outlook.amount,5.99);a.equal(outlook.consultOnly,true);
 const out=i=>'https://mail.example.org/view/'+i;
 add(link(1));box.pool.importLinks(manager,{links:out(1),product:'outlook-mail'});
 a.deepEqual(stats(),{available:1,issued:0});
 a.deepEqual(box.pool.stats(manager,'outlook-mail'),{available:1,issued:0});
 const ot=act(start({details:{product:outlook.label,member:'没有会员'}}),'claim');
 a.equal(ot.delivery.available,1);a.equal(ot.delivery.product,'outlook-mail');
 const sent=act(ot,'issueCard');
 a.equal(sent.orders[0].price,'¥5.99');a.equal(sent.orders[0].service,outlook.name);
 a.equal(box.revealDelivery(owner,{id:sent.id,seq:sent.messages.at(-1).seq}).url,out(1));
 a.deepEqual(stats(),{available:1,issued:0});
 a.deepEqual(box.pool.stats(manager,'outlook-mail'),{available:0,issued:1});
 const ct=act(start(),'claim');a.equal(ct.delivery.available,1);
 const cs=act(ct,'issueCard');
 a.equal(box.revealDelivery(owner,{id:cs.id,seq:cs.messages.at(-1).seq}).url,link(1));
 a.throws(()=>box.pool.stats(manager,'bogus'),status(422));
});
