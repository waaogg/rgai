// Synthetic data only. All external model calls are intercepted in-process.
import test from 'node:test';
import a from 'node:assert/strict';
import {randomBytes,randomUUID as uuid} from 'node:crypto';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {openDesk,day,minute} from '../rollout/inbox/store.mjs';
import {conversations} from '../rollout/inbox/threads.mjs';
import {items} from '../rollout/inbox/offers.mjs';
import {policyName} from '../rollout/inbox/intake.mjs';
import {prepareAccounts} from '../rollout/inbox/accounts.mjs';
import {releaseWork} from '../rollout/inbox/work.mjs';
import {createAssist} from '../rollout/inbox/assist.mjs';
import {chinaDate} from '../rollout/inbox/booking.mjs';
import {validateFiles} from '../rollout/files/attachments.mjs';
const alice={name:'alice',role:'super'},bob={name:'bruce',role:'admin'};
const status=n=>e=>e.publicStatus===n;
const question=(more={})=>({source:'full',consent:true,request:uuid(),topic:'选择和费用',text:'想学习用表格做每月汇总，电脑是 Windows 11。',nickname:'演示客户',disclosure:policyName,
 details:{product:items.office.label,member:'没有会员',goal:'合并春季清单'},...more});
const input=(t,action,more={})=>({id:t.id,version:t.version,action,request:uuid(),...more});
const prompt=(t,mode='reply')=>({id:t.id,version:t.version,privateRev:t.privateRev,mode});
const envAI={OPENCODE_GO_API_KEY:'synthetic-only',RGAI_AI_ENABLED:'1'};
const answer=(reply='可以先用一份样表演示。你的表格列名相同吗？')=>Response.json({choices:[{finish_reason:'stop',message:{content:JSON.stringify({review:false,reply})}}]});
async function make(ctx,staff=false){
 const dir=mkdtempSync(join(tmpdir(),'mw-v45-unit-'));
 const env={INBOX_KEY:randomBytes(32).toString('hex'),INBOX_DIR:dir};
 const s=openDesk(env),box=conversations(s),owner=uuid();
 ctx.after(()=>{s.db.close();rmSync(dir,{recursive:true,force:true,maxRetries:3})});
 if(staff){
  const seed=await prepareAccounts(s,[alice,bob].map(actor=>({...actor,email:actor.name+'@example.invalid',secret:uuid()})));
  s.tx(seed);s.run('UPDATE desk_users SET must_change=0')
 }
 const act=(actor,t,k,more={})=>box.admin(input(t,k,more),Date.now(),[],actor);
 const start=(q={},files=[])=>box.guest(owner,question(q),Date.now(),files);
 return {env,s,box,owner,act,start}
}
test('independent reads, single owner, idempotent response, private note, transfer, mail hold and account release',async ctx=>{
 const {s,box,owner,act,start}=await make(ctx,true);
 let t=start(),id=t.id;
 a.equal(box.staffRead(id,alice).assignee,null);
 a.equal(box.list(alice)[0].unread,0);a.equal(box.list(bob)[0].unread,1);
 a.equal(box.alerts(alice).length,0);a.equal(box.alerts(bob).length,1);
 const first=input(t,'claim');
 t=box.admin(first,Date.now(),[],alice);
 a.equal(t.assignee,'alice');a.equal(t.waiting,t.born);
 a.throws(()=>box.admin(first,Date.now(),[],bob),status(409));
 a.throws(()=>act(bob,t,'reply',{text:'跨客服回复'}),status(409));
 a.throws(()=>act(bob,t,'takeover',{reason:'不允许'}),status(403));
 const note=act(alice,t,'note',{text:'私有便笺甲'});
 a.equal(note.version,t.version);a.equal(note.privateRev,t.privateRev+1);
 a(!s.get("SELECT content FROM staff_actions WHERE kind='note'").content.includes('私有便笺甲'));
 const ref={case_id:id,cycle:t.cycle,guest_seq:t.messages[0].seq,created:Date.now()-1000};
 t=act(alice,note,'transfer',{to:bob.name,reason:'指派乙'});
 a.equal(t.assignee,bob.name);a.equal(t.waiting,t.born);
 const r=s.tx(()=>box.emailReply(ref,'前接待人邮件',[],Date.now(),s.sign('staff-email','alice@example.invalid')));
 a.equal(r.result,'held');
 a.equal(box.staffRead(id,bob).trail.at(-1).kind,'mailHold');
 a.throws(()=>act(alice,t,'reply',{text:'来自旧页面'}),status(409));
 const payload=input(t,'reply',{text:'收到，我会用样表说明。'});
 t=box.admin(payload,Date.now(),[],bob);
 a.equal(t.waiting,null);a.equal(t.messages.length,2);
 a.equal(box.admin(payload,Date.now(),[],bob).messages.length,2);
 a.throws(()=>box.admin({...payload,text:'被改写了'},Date.now(),[],bob),status(409));
 const visitor=box.current(owner,id);
 a.equal(visitor.messages.length,2);
 a.doesNotMatch(JSON.stringify(visitor),/alice|bruce|assignee|trail|私有便笺甲|前接待人邮件|指派乙|draft/);
 const q=box.guest(owner,{id,text:'继续追问一下。',request:uuid()});
 a.equal(q.status,'claimed');a(box.staffRead(id,bob,false).waiting);
 a.equal(s.get("SELECT count(*) n FROM jobs WHERE kind='noanswer' AND case_id=?",id).n,2);
 s.tx(()=>{s.run('UPDATE desk_users SET enabled=0 WHERE name=?',bob.name);releaseWork(s,bob.name,alice.name,Date.now())});
 t=box.staffRead(id,alice);a.equal(t.assignee,null);a.equal(t.status,'waiting');
 t=act(alice,t,'reply',{text:'接手后回复。'});a.equal(t.assignee,alice.name);
 a.equal(t.messages.at(-1).author,'alice')
});
test('draft belongs to one agent and one cycle, detects conflicts, clears on success and close',async ctx=>{
 const {s,box,owner,act,start}=await make(ctx);
 let t=start(),id=t.id;
 const draft={id,cycle:1,draftRev:0,text:'第一份未发话术',basis:t.version};
 const d=box.saveDraft(draft,alice);
 a.equal(box.saveDraft(draft,alice).draftRev,d.draftRev);
 a(!s.get('SELECT content FROM staff_drafts').content.includes(draft.text));
 a.equal(box.staffRead(id,alice).draft.text,draft.text);
 a.equal(box.staffRead(id,bob).draft.text,'');
 a.throws(()=>box.saveDraft({...draft,text:'其他页面'},alice),status(409));
 a.throws(()=>act(alice,t,'reply',{text:'不能清空另一页草稿',draftRev:0}),status(409));
 t=box.guest(owner,{id,request:uuid(),text:'再补充一条。'});
 a.throws(()=>act(alice,{id,version:draft.basis},'reply',{text:'基于旧消息',draftRev:d.draftRev}),status(409));
 t=act(alice,t,'reply',{text:'看过补充了。',draftRev:d.draftRev});
 a.equal(t.draft.text,'');a.equal(t.messages.length,3);
 box.saveDraft({...draft,draftRev:t.draft.draftRev},alice);
 t=act(alice,t,'close');
 t=box.transition(owner,input(t,'reopen'));
 a.equal(box.staffRead(id,alice).draft.text,'');
 a.throws(()=>box.saveDraft(draft,alice),status(409));
 a.equal(s.get('SELECT count(*) n FROM staff_drafts').n,0)
});
test('wechat and alipay only, one active card, owner access, replace / revoke / close invalidates URLs',async ctx=>{
 const {s,box,owner,act,start}=await make(ctx);
 const w=box.work;
 a.deepEqual(w.channelList().map(x=>[x.channel,x.ready]),[['wechat',false],['alipay',false]]);
 const files=[{body:Buffer.from('only-a-unit-fixture'),mime:'image/png'}];
 const setup=(channel,channelVersion='')=>({channel,channelVersion,merchant:'测试商户',confirmed:true});
 a.throws(()=>w.configure(bob,setup('wechat'),files),status(403));
 a.throws(()=>w.configure(alice,setup('other'),files),status(422));
 a.throws(()=>w.configure(alice,{...setup('wechat'),confirmed:false},files),status(422));
 const versions=w.configure(alice,setup('wechat'),files).channels;
 a.throws(()=>w.configure(alice,setup('wechat'),files),status(409));
 const v=w.configure(alice,setup('alipay'),files).channels[1].version;
 a.doesNotMatch(JSON.stringify(s.all('SELECT * FROM cash_channels')),/only-a-unit-fixture|测试商户/);
 let t=start(),id=t.id;
 const ch={channel:'wechat',channelVersion:versions[0].version},ap={channel:'alipay',channelVersion:v};
 a.throws(()=>act(alice,t,'sendCode',ch),status(409));
 t=act(alice,t,'claim');a.throws(()=>act(bob,t,'sendCode',ch),status(409));
 const p=input(t,'sendCode',ch);
 t=box.admin(p,Date.now(),[],alice);a.equal(box.admin(p,Date.now(),[],alice).messages.length,2);
 a.equal(t.status,'claimed');a(t.waiting);a.equal(t.templates.find(q=>q.id==='R15').enabled,true);
 const seq=t.messages.at(-1).seq;
 a.equal(box.current(owner,id).messages.at(-1).card.method,'微信');
 a.deepEqual(w.picture(seq,owner).body,files[0].body);
 a.throws(()=>w.picture(seq,uuid()),status(404));
 a.throws(()=>act(alice,t,'sendCode',ap),status(409));
 a.throws(()=>act(bob,t,'revokeCode',{seq}),status(409));
 t=act(alice,t,'revokeCode',{seq});
 a.throws(()=>w.picture(seq,null),status(404));
 t=act(alice,t,'sendCode',ap);const seq2=t.messages.at(-1).seq;
 w.configure(alice,setup('alipay',v),files);
 a.throws(()=>w.picture(seq2,owner),status(404));a.throws(()=>w.codeImage('alipay',v),status(404));
 t=box.staffRead(id,alice);a(!t.messages.at(-1).card.active);
 a.throws(()=>act(alice,t,'sendCode',ap),status(409));
 t=act(alice,t,'sendCode',ch);
 box.transition(owner,input(t,'close'));a.throws(()=>w.picture(t.messages.at(-1).seq,owner),status(404));
 a.equal(s.get('SELECT count(*) n FROM attachments').n,0)
});
test('authorised AI uses only this conversation and file text, omits staff data and message identifiers, previews only',async ctx=>{
 const {box,owner,act,start,s}=await make(ctx);
 const files=await validateFiles([new File(['列顺序固定。\n联系 case-test@example.invalid\n姓名：林小雨\nhttps://example.invalid/a\n样例结束'],'mock.log')]);
 const t=start({aiConsent:true},files),id=t.id;
 start({text:'其他工单绝不可见'});
 let work=act(alice,t,'reply',{text:'先核对一下列名。'});
 work=act(alice,work,'note',{text:'保密内部信息'});
 box.guest(owner,{id,text:'现在要做第二个月的汇总了。',request:uuid()});
 work=box.staffRead(id,alice);
 a.equal(work.templates.length,20);
 a(work.templates.some(x=>x.id==='R04'&&x.enabled&&x.text.includes('129')));
 a(!work.templates.some(x=>x.enabled&&/[{}]/.test(x.text)));
 const calls=[];
 const suggest=createAssist(s,box,{env:envAI,fetchImpl:async(_,opts)=>{calls.push(JSON.parse(opts.body).messages.at(-1).content);return answer()}});
 const result=await suggest(alice,prompt(work,'warm'));
 a.equal(result.source,'model');a.equal(result.info.read,1);
 for(const phrase of ['列顺序固定','合并春季清单','每月汇总','先核对一下列名','第二个月','办公实操'])a(calls[0].includes(phrase),phrase);
 a.doesNotMatch(calls[0],/alice|bruce|其他工单|林小雨|example.invalid|保密内部信息|case-test|mock.log/);
 a(!calls[0].includes(id));a.equal(box.current(owner,id).messages.length,3);
 await a.rejects(suggest(bob,prompt(work)),status(409));
 await a.rejects(suggest(alice,{...prompt(work),text:'网页输入不可覆盖工单'}),status(400));
 box.transition(owner,input(work,'aiConsent',{allow:false}));work=box.staffRead(id,alice);
 const next=await suggest(alice,prompt(work,'brief'));a.equal(next.info.read,0);
 a.doesNotMatch(calls[1],/合并春季|表格列名|先核对|列顺序|每月汇总|第二个月/);
 a.match(calls[1],/表格操作/);
 a.equal(calls.length,2)
});
test('AI timeout, model unavailable, stale draft and sensitive queries all leave customer untouched',async ctx=>{
 const {box,owner,start,s}=await make(ctx);
 const first=start({aiConsent:true}),t=box.staffRead(first.id,alice);
 const makeAssist=fetchImpl=>createAssist(s,box,{env:envAI,fetchImpl,timeout:90});
 for(const fn of [async()=>answer('保证给你安排，价格 999 元'),async()=>Response.json({}, {status:503}),async()=>{throw Error('offline')},async()=>answer('点击 https://example.invalid')]){
  const out=await makeAssist(fn)(alice,prompt(t));a.equal(out.source,'local');a(out.text?.length)
 }
 const slow=makeAssist(async(_,options)=>new Promise((resolve,reject)=>{
  const timer=setTimeout(()=>resolve(answer()),300);options.signal.addEventListener('abort',()=>{clearTimeout(timer);reject(Error('timeout'))})
 }));
 a.equal((await slow(alice,prompt(t))).reason,'timeout');
 const latest=makeAssist(async()=>{box.transition(owner,input(t,'aiConsent',{allow:false}));return answer()});
 await a.rejects(latest(alice,prompt(t)),status(409));
 const q=box.guest(owner,{id:first.id,text:'已付款，希望核对到账。',request:uuid()});let n=0;
 const safe=await makeAssist(async()=>{n++;return answer()})(alice,prompt(box.staffRead(q.id,alice)));
 a.equal(safe.reason,'review');a.equal(n,0);a.equal(box.current(owner,q.id).messages.length,2)
});
test('121+ message appointment can still be cancelled, answered and closed',async ctx=>{
 const {box,owner,act,start}=await make(ctx);
 const t=start({topic:'预约咨询',details:{product:items.office.label,system:'Windows 11',date:chinaDate(Date.now()+day*2),period:'下午'}});
 let row=act(alice,t,'claim');
 for(let i=0;i<121;i++)row=box.guest(owner,{id:t.id,text:'模拟补充信息 '+i,request:uuid()},Date.now()+(i+1)*minute);
 row=box.transition(owner,input(row,'cancelBooking'));a.equal(row.booking.state,'cancelled');
 row=act(alice,row,'reply',{text:'之后也可以重新申请。'});
 row=act(alice,row,'close');a.equal(row.status,'closed');a.equal(row.messages.length,124)
});
test('incremental pages cover >300 cases, exact lookup, latest delta, reset after retention, additive restart',async ctx=>{
 const {env,box,s}=await make(ctx);
 const ids=[];
 for(let i=0;i<306;i++)ids.push(box.guest(uuid(),question({text:'排队 '+i}),Date.now()-day+i*2000).id);
 const fetchPage=prev=>box.deskList(alice,new URLSearchParams(prev?{since:prev.since,generation:prev.generation}:{}));
 let cursor=null,rows=[];
 do{
  cursor=fetchPage(cursor);a(cursor.items.length<=100);rows.push(...cursor.items)
 }while(cursor.more);
 a.equal(rows.length,306);a.deepEqual(rows.map(x=>x.id),ids);a.equal(box.byCode('MW-000001'),ids[0]);
 a.equal(fetchPage(cursor).items.length,0);
 box.admin(input(box.staffRead(ids[0],alice),'note',{text:'供交接参考'}),Date.now(),[],alice);
 const delta=fetchPage(cursor);a.deepEqual(delta.items.map(x=>x.id),[ids[0]]);
 s.run('DELETE FROM cases WHERE id=?',ids[305]);a(fetchPage(delta).reset);
 const check=openDesk(env);
 try{a.equal(check.get('SELECT count(*) n FROM staff_feed').n,305);a.equal(check.get('PRAGMA integrity_check').integrity_check,'ok');a.equal(check.all('PRAGMA foreign_key_check').length,0)}
 finally{check.db.close()}
});
