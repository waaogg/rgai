import {token,textField,same,deny,minute,day} from './store.mjs';
import {normalizeIntake,displayIntake,policyName,prices} from './intake.mjs';
const offeredLabels=new Set(Object.values(prices.items).map(p=>p.label));
import {checkRequest,bookingAction} from './booking.mjs';
import {fileStore} from '../files/attachments.mjs';
import {customerHistory,visibleCase} from './contacts.mjs';
import {serviceOrders} from './orders.mjs';
import {cardPool} from './card-pool.mjs';
import {uuService,inviteText} from './uu.mjs';
import {mailActivity,isRepeat} from './mail-activity.mjs';
import {staffWork} from './work.mjs';
import {offerFor,templatesFor} from './templates.mjs';
const topics=new Set(['选择和费用','安装核对','预约咨询','售后排查','其他问题']);
const origins=new Set(['friend','full']);
const idOK=x=>typeof x==='string'&&/^[0-9a-f]{36}$/.test(x);
export function conversations(store){
 const {get,run,all,tx,queue,encrypt,decrypt,sign,throttle}=store;
 const files=fileStore(store),work=staffWork(store),uu=uuService(store,work),history=customerHistory(store),orders=serviceOrders(store,work);
 const pool=cardPool(store,work,orders);
 const row=id=>idOK(id)?get('SELECT c.*,t.number,t.cycle,t.consent_at,t.policy,t.seen FROM cases c JOIN ticket_info t ON t.case_id=c.id WHERE c.id=?',id):null;
 const code=n=>'MW-'+String(n).padStart(6,'0');
 const activity=(id,event,speaker,at)=>run('INSERT INTO milestones(case_id,event,speaker,at) VALUES(?,?,?,?)',id,event,speaker,at);
 const titles=(text,name)=>[...(text||name||'附件咨询').replace(/\s+/g,' ')].slice(0,46).join('');
 function brief(id,topic){
  const f=get('SELECT payload FROM intake WHERE case_id=?',id);
  return f?displayIntake(topic,JSON.parse(decrypt('details/'+id,f.payload))):[];
 }
 function nickname(raw){
  const v=typeof raw==='string'?raw.normalize('NFKC').trim():'';
  if(!v||!v.isWellFormed()||[...v].length>24||!/[\p{L}\p{N}\p{Extended_Pictographic}]/u.test(v)||/[\p{C}<>@:/\\\r\n]|(?:\d[ .-]*){7,}|(?:www\.|\w+\.(?:cn|com|org|net)\b)|MW-\d{6}/iu.test(v))deny(422,'请填写 1 至 24 个字的称呼，昵称即可，请勿填写联系方式。');
  return textField(v)
 }
 const booking=id=>get('SELECT state,starts,ends,changed FROM bookings WHERE case_id=?',id)||null;
 const fields='(SELECT nickname FROM case_people p WHERE p.case_id=c.id) nick,c.id,c.source,c.topic,c.status,c.born,c.modified,c.urgentAt,c.claimedAt,c.answeredAt,c.revision,(SELECT state FROM bookings b WHERE b.case_id=c.id) booked,t.number,t.seen,c.last_guest>c.last_read AS unread,'+
  "EXISTS(SELECT 1 FROM milestones m WHERE m.case_id=c.id AND m.event='advisorHandoff') fromAdvisor,"+
  '(SELECT m.private_text FROM messages m WHERE m.case_id=c.id AND speaker=\'guest\' ORDER BY seq LIMIT 1) first_text,'+
  '(SELECT max(seq) FROM messages m WHERE m.case_id=c.id AND speaker=\'staff\') last_staff,'+
  '(SELECT count(*) FROM messages m JOIN attachments a ON a.seq=m.seq WHERE m.case_id=c.id) total_files';
 function listing(owner,actor=null,feed=null,before=0){
  // Authenticated desks fetch a snapshot in bounded pages, then only newer rows.
  // Never expose a teammate, read cursor, note, private draft or channel config to a visitor.
  const extra=owner?', (SELECT count(*) FROM service_orders so WHERE so.case_id=c.id) orderCount, (SELECT count(*) FROM cash_cards k WHERE k.case_id=c.id) paymentCards,b.starts AS startAt,b.ends AS endAt,b.changed AS bookedAt':', b.starts AS startAt,b.ends AS endAt,b.changed AS bookedAt,(SELECT json_group_array(json_object(\'state\',h.state,\'starts\',h.starts,\'ends\',h.ends,\'changed\',h.changed)) FROM past_bookings h WHERE h.case_id=c.id) past, (SELECT payload FROM intake i WHERE i.case_id=c.id) details_payload,w.assignee,w.waiting,w.private_rev AS privateRev,c.last_guest AS lastGuest,t.policy AS retentionPolicy,(SELECT count(*) FROM mail_reviews mr WHERE mr.case_id=c.id AND mr.resolved IS NULL) mailPending'+
   (actor?',COALESCE(r.seq,0) readSeq':'')+(feed?',f.n AS changeNo':'');
  const from=' FROM cases c JOIN ticket_info t ON c.id=t.case_id '+(owner?' LEFT JOIN bookings b ON b.case_id=c.id WHERE '+visibleCase+(before?' AND t.number<? ':' '):
   'JOIN staff_work w ON w.case_id=c.id LEFT JOIN bookings b ON b.case_id=c.id '+(actor?'LEFT JOIN staff_reads r ON r.case_id=c.id AND r.actor=? ':'')+
   (feed?'JOIN staff_feed f ON f.case_id=c.id WHERE f.n>? ':''));
  const order=owner?'ORDER BY t.number DESC LIMIT 100':feed?'ORDER BY f.n LIMIT 101':
    "ORDER BY c.status='closed',c.status='urgent' DESC,c.modified DESC,t.number DESC";
  const rows=all('SELECT '+fields+extra+from+order,...owner?[owner,owner,...before?[before]:[]]:actor?[actor.name,...feed?[feed.since]:[]]:[]);
  if(feed){feed.more=rows.length===101;if(feed.more)rows.pop()}
  return rows.map(({nick,startAt,endAt,bookedAt,past,first_text,number,seen,last_staff,unread,details_payload,readSeq,retentionPolicy,...i})=>{
   const item={...i,code:code(number),title:titles(first_text&&decrypt('message/'+i.id+'/guest',first_text)),unread:owner?Number(last_staff>seen):actor?Number(i.status!=='closed'&&i.lastGuest>readSeq):unread};
   if(nick)item.nickname=decrypt('nickname/'+i.id,nick);
   if(i.booked)item.booking={state:i.booked,starts:startAt,ends:endAt,changed:bookedAt};
   if(owner){
    item.contact=history.brief(i.id);
    if(i.orderCount)item.orders=orders.list(i.id);
   }else{
    if(past&&past!=='[]')item.pastBookings=JSON.parse(past);
    item.seen=seen;
    item.reviewBy=i.modified+(retentionPolicy<3?7:30)*day;
    if(details_payload){
     const {product,date,period}=JSON.parse(decrypt('details/'+i.id,details_payload));
     if(date&&i.booked==='requested'&&bookedAt===i.born)Object.assign(item.booking,{date,period});
     if(offeredLabels.has(product))item.service=product
    }
   }
   return item
  })
 }
 function deskList(actor,query){
  const generation=get("SELECT v FROM meta WHERE k='desk-generation'").v;
  const prev=Number(query.get('since'));
  const reset=query.get('generation')!==generation||!Number.isSafeInteger(prev)||prev<0;
  const feed={since:reset?0:prev,more:false};
  const items=listing(null,actor,feed);
  return {items,generation,reset,more:feed.more,since:items.at(-1)?.changeNo??feed.since,channels:work.channelList(),cardStock:pool.available()}
 }
 function alerts(actor){
  return all(`SELECT printf('MW-%06d',t.number) code,c.revision FROM cases c JOIN ticket_info t ON t.case_id=c.id
   LEFT JOIN staff_reads r ON c.id=r.case_id AND r.actor=?
   WHERE c.status<>'closed' AND c.last_guest>COALESCE(r.seq,0) ORDER BY c.modified DESC,t.number DESC LIMIT 500`,actor.name)
 }
 function byCode(code){
  if(typeof code!=='string'||!/^MW-\d{6,12}$/.test(code))deny(400,'请核对工单号。');
  const r=get('SELECT case_id FROM ticket_info WHERE number=?',Number(code.slice(3)));
  if(!r)deny(404,'未找到工单，可能已经清理。');
  return r.case_id
 }
 function lookup(id,owner){
  const item=row(id);
  if(!item||(owner!==undefined&&item.owner!==owner&&!get('SELECT 1 FROM cases c WHERE c.id=? AND '+visibleCase,id,owner,owner)))deny(404,'未找到可访问的咨询。');
  return item;
 }
 function read(id,owner){
  const t=lookup(id,owner);
  const grouped=files.list(id),cards=work.cardList(id);
  const messages=all('SELECT m.*,EXISTS(SELECT 1 FROM mail_receipts r WHERE r.posted_seq=m.seq) via_mail FROM messages m WHERE m.case_id=? ORDER BY m.seq',id)
    .map(m=>({seq:m.seq,speaker:m.speaker,viaMail:!!m.via_mail,...cards.has(m.seq)?{card:cards.get(m.seq)}:{},at:m.at,files:grouped.get(m.seq)||[],text:decrypt('message/'+id+'/'+m.speaker,m.private_text)}));
  if(owner){
   const sent=get('SELECT seq FROM card_deliveries WHERE case_id=?',id);
   const message=sent&&messages.find(m=>m.seq===sent.seq);
   if(message)message.delivery=true
  }
  const events=all('SELECT event,speaker,at FROM milestones WHERE case_id=? ORDER BY id',id);
  const person=get('SELECT nickname FROM case_people WHERE case_id=?',id);
  return {id,contact:history.brief(id),...owner?{original:t.owner===owner}:{},orders:orders.list(id),uu:uu.info(t),nickname:person?decrypt('nickname/'+id,person.nickname):'',aiAllowed:!!work.work(id).ai_allowed,topic:t.topic,fromAdvisor:events.some(e=>e.event==='advisorHandoff'),details:brief(id,t.topic),booking:booking(id),mailDetails:t.policy>=3,code:code(t.number),title:titles(messages[0]?.text,messages[0]?.files[0]?.name),consented:!!t.consent_at,status:t.status,born:t.born,modified:t.modified,version:t.revision,messages,events};
 }
 function current(owner,id=''){
  if(id)return read(id,owner);
  const t=get("SELECT c.id FROM cases c JOIN ticket_info t ON t.case_id=c.id WHERE "+visibleCase+" ORDER BY EXISTS(SELECT 1 FROM messages m WHERE m.case_id=c.id AND m.speaker='staff' AND m.seq>t.seen) DESC,c.modified DESC,t.number DESC LIMIT 1",owner,owner);
  return t?read(t.id,owner):null
 }
 const list=actor=>listing(null,actor);
 function acknowledge(owner,id,seq){
  lookup(id,owner);
  if(Number.isSafeInteger(seq)&&get("SELECT 1 FROM messages WHERE case_id=? AND seq=? AND speaker='staff'",id,seq))
   run("UPDATE ticket_info SET seen=max(seen,?) WHERE case_id=?",seq,id);
 }
 function once(scope,data,cb,uploads=[]){
  const req=data.request;
  if(typeof req!=='string'||!/^[a-f0-9-]{32,40}$/.test(req))deny(400,'操作编号无效，请重新打开。');
  const fingerprint=sign('request',JSON.stringify(uploads.length?[data,uploads.map(f=>[f.name,f.signature])]:data));
  return tx(()=>{
   const prior=get('SELECT * FROM requests WHERE scope=? AND req=?',scope,req);
   if(prior){
    if(!same(prior.fingerprint,fingerprint))deny(409,'请求内容有变化，请刷新后核实。');
    return prior.case_id;
   }
   const id=cb();
   run('INSERT INTO requests VALUES(?,?,?,?,?)',scope,req,fingerprint,id,Date.now());
   return id;
  })
 }
 function receipt({request,id},actor,owner){
  if(typeof request!=='string'||!/^[a-f0-9-]{32,40}$/.test(request)||(!actor&&!owner))deny(400,'未找到有效回执。');
  const saved=get('SELECT case_id FROM requests WHERE scope=? AND req=?',actor?'staff/'+actor.name:owner,request);
  if(!saved||id&&saved.case_id!==id)return {recorded:false};
  return {recorded:true,thread:actor?staffRead(saved.case_id,actor,false):read(saved.case_id,owner)}
 }
 function append(id,speaker,text,now,uploads=[],event=false){
  // Limits are per day, not lifetime. A long case can always change/cancel its booking.
  if(!event&&get('SELECT 1 FROM messages WHERE case_id=? ORDER BY seq LIMIT 1 OFFSET 118',id))
   throttle('long/'+id+'/'+speaker,240,day,now);
  if(speaker==='guest')run('UPDATE staff_work SET waiting=coalesce(waiting,?) WHERE case_id=?',now,id);
  const seq=run('INSERT INTO messages(case_id,private_text,speaker,at) VALUES(?,?,?,?)',id,encrypt('message/'+id+'/'+speaker,text),speaker,now).lastInsertRowid;
  files.attach(id,seq,uploads);
  if(speaker==='guest')run('UPDATE cases SET last_guest=? WHERE id=?',seq,id);
  return seq;
 }
 function suppress(id,kinds){
  for(const k of kinds)run("UPDATE jobs SET status='cancelled',result='stale' WHERE case_id=? AND kind=? AND status IN ('pending','retry','preview')",id,k);
 }
 function guest(owner,data,now=Date.now(),uploads=[]){
  if(data.fromAdvisor!==undefined&&(data.id||data.fromAdvisor!==true||data.disclosure!==policyName))deny(400,'请从咨询窗口核对后新建工单。');
  if(!data.id&&data.consent!==true)deny(400,'请勾选同意将这张工单的消息和附件交给站内接待人员。');
  const id=once(owner,data,()=>{
   const text=uploads.length&&!data.text?.trim?.()?'':textField(data.text);
   throttle('msg/'+owner,12,minute,now);
   let item;
   const fresh=!data.id;
   if(fresh){
    if(!topics.has(data.topic)||!origins.has(data.source))deny(400,'请选择咨询类型。');
    if(get("SELECT count(*) n FROM cases c WHERE "+visibleCase+" AND c.status<>'closed'",owner,owner).n>=5)deny(409,'最多同时进行 5 张工单，请先结束已解决的工单。');
    throttle('new/'+owner,8,day,now);
    throttle('site:new',60,minute,now);
    const name=token();
    run('INSERT INTO cases(id,owner,source,topic,status,born,modified) VALUES(?,?,?,?,?,?,?)',name,owner,data.source,data.topic,'waiting',now,now);
    const detailed=data.disclosure===policyName;
    if(!detailed&&(data.details||data.disclosure))deny(422,'工单授权说明已更新，请刷新后再确认。');
    run('INSERT INTO ticket_info(case_id,consent_at,policy) VALUES(?,?,?)',name,now,detailed?3:2);
    if(detailed||data.nickname!==undefined)run('INSERT INTO case_people VALUES(?,?)',name,encrypt('nickname/'+name,nickname(data.nickname)));
    if(detailed){
     const clean=normalizeIntake(data.topic,data.details);
     if(data.topic==='预约咨询')checkRequest(clean,now);
     run('INSERT INTO intake VALUES(?,?)',name,encrypt('details/'+name,JSON.stringify(clean)));
     if(data.topic==='预约咨询')run("INSERT INTO bookings(case_id,state,changed) VALUES(?,'requested',?)",name,now);
    }
    if(detailed&&data.contact)history.link(name,owner,data.contact,now);
    if(detailed&&data.aiConsent===true)run('UPDATE staff_work SET ai_allowed=1,ai_at=? WHERE case_id=?',now,name);
    activity(name,'created','guest',now);
    if(data.fromAdvisor)activity(name,'advisorHandoff','guest',now);
    item=lookup(name,owner);
   }else{
    item=lookup(data.id,owner);
    if(!item.consent_at)deny(409,'请先确认工单授权。');
    if(item.status==='closed')deny(409,'工单已结束，请先重新打开。');
   }
   const seq=append(item.id,'guest',text,now,uploads);
   const urgent=data.urgent===true&&!item.urgentAt&&!item.claimedAt;
   if(urgent){
    run("UPDATE cases SET status='urgent',urgentAt=? WHERE id=?",now,item.id);
    activity(item.id,'priority','guest',now);
    suppress(item.id,['first','followup']);
    queue('urgent',item.id+'/urgent/'+item.cycle,item.id,now,now,null,seq);
    queue('unclaimed',item.id+'/unclaimed/'+item.cycle,item.id,now,now+3*minute);
   }else if(fresh){
    queue('first',item.id+'/first',item.id,now,now,null,seq);
   }else if(item.answeredAt&&item.last_read>=item.last_guest){
    run("UPDATE cases SET status='claimed',answeredAt=NULL,claimedAt=? WHERE id=?",now,item.id);
    queue('followup',item.id+'/follow/'+seq,item.id,now,now,null,seq);
    if(work.work(item.id).assignee)queue('noanswer',item.id+'/late/'+seq,item.id,now,now+5*minute);
   }else if(item.policy>=3){
    const combined=uploads.length?null:get("SELECT j.id FROM jobs j JOIN mail_targets t ON t.job_id=j.id WHERE j.case_id=? AND j.kind='supplement' AND j.status='pending' AND j.at>? AND NOT EXISTS(SELECT 1 FROM attachments WHERE seq=t.target_seq) ORDER BY j.id DESC LIMIT 1",item.id,now-20000);
    if(combined)run("UPDATE mail_targets SET target_seq=? WHERE job_id=?",seq,combined.id);
    else queue('supplement',item.id+'/more/'+seq,item.id,now,uploads.length?now:now+20000,null,seq);
   }
   run('UPDATE cases SET revision=revision+1,modified=? WHERE id=?',now,item.id);
   return item.id;
  },uploads);
  return read(id,owner)
 }
 function transition(owner,input,now=Date.now()){
  const id=once(owner,input,()=>{
   const t=lookup(input.id,owner);
   if(t.revision!==input.version)deny(409,'工单有新消息，请刷新后再试。');
   throttle('state/'+owner,20,minute,now);
   if(input.action==='bindContact'){
    history.bind(t,owner,input,now)
   }else if(input.action==='unlinkContact'){
    history.unlink(t,owner,now)
   }else if(input.action==='aiConsent'&&typeof input.allow==='boolean'){
    run('UPDATE staff_work SET ai_allowed=?,ai_at=? WHERE case_id=?',+input.allow,now,t.id);
    run('UPDATE cases SET revision=revision+1 WHERE id=?',t.id);
   }else if(input.action==='shareUU'){
    uu.share(t,input,now);
    append(t.id,'guest','已通过 UU 远程专用入口共享协助邀请，请在工作台查看当前状态。',now,[],true);
    run("UPDATE cases SET status='claimed',answeredAt=NULL,modified=?,revision=revision+1 WHERE id=?",now,t.id);
    activity(t.id,'shareUU','guest',now)
   }else if(input.action==='revokeUU'){
    uu.revoke(t,input.ref,now);
    activity(t.id,'revokeUU','guest',now);
    run('UPDATE cases SET revision=revision+1,modified=? WHERE id=?',now,t.id)
   }else if(['acceptTime','reschedule','cancelBooking'].includes(input.action)){
    const {body}=bookingAction(store,t,input,'guest',now);
    const seq=append(t.id,'guest',body,now,[],true);
    run("UPDATE cases SET status=CASE WHEN claimedAt IS NULL THEN status ELSE 'claimed' END,answeredAt=NULL,modified=?,revision=revision+1 WHERE id=?",now,t.id);
    activity(t.id,input.action,'guest',now);
    queue('bookUpdate',t.id+'/book/'+seq,t.id,now,now,null,seq);
   }else if(input.action==='close'&&t.status!=='closed'){
    if(get("SELECT 1 FROM service_orders WHERE case_id=? AND state='open'",t.id))deny(409,'还有进行中的订单，请先联系接待客服完成或取消订单。');
    if(['proposed','confirmed','requested'].includes(booking(t.id)?.state))deny(409,'还有进行中的预约，请先确认服务完成或取消预约。');
    run("UPDATE cases SET status='closed',last_read=last_guest,modified=?,revision=revision+1 WHERE id=?",now,t.id);
    suppress(t.id,['first','urgent','followup','unclaimed','noanswer','supplement','bookUpdate']);
    onClose(t.id,'guest',now);
    activity(t.id,'closed','guest',now);
   }else if(input.action==='reopen'&&t.status==='closed'){
    if(get("SELECT count(*) n FROM cases c WHERE "+visibleCase+" AND c.status<>'closed'",owner,owner).n>=5)deny(409,'同时进行的工单已达上限。');
    throttle('reopen/'+owner,5,day,now);
    run('UPDATE ticket_info SET cycle=cycle+1 WHERE case_id=?',t.id);
    run("UPDATE cases SET status='waiting',last_read=0,urgentAt=NULL,claimedAt=NULL,answeredAt=NULL,modified=?,revision=revision+1 WHERE id=?",now,t.id);
    run('UPDATE staff_work SET assignee=NULL,waiting=? WHERE case_id=?',now,t.id);
    activity(t.id,'reopened','guest',now);
    queue('first',t.id+'/reopen/'+t.revision,t.id,now);
   }else deny(409,'工单状态已改变，请刷新。');
   return t.id
  });
  return read(id,owner)
 }
 function admin(input,now=Date.now(),uploads=[],actor=null){
  if(uploads.length&&input.action!=='reply')deny(400,'只有工单回复可以添加附件。');
  const id=once(actor?'staff/'+actor.name:'staff',input,()=>{
   const {action,id,version}=input,t=lookup(id);
   if(t.status==='closed'||t.revision!==version)deny(409,'会话已更新，请刷新后再处理。');
   const mine=work.work(id).assignee;
   if(action==='resolveMail'&&actor){
    work.requireMine(id,actor,true);
    if(!Number.isSafeInteger(input.event)||!run('UPDATE mail_reviews SET resolved=? WHERE case_id=? AND action_id=? AND resolved IS NULL',now,id,input.event).changes)deny(409,'该回信已核对，请刷新。');
    work.log(id,actor.name,'mailDone',now);return id
   }
   if(action==='note'&&actor){
    throttle('note/'+actor.name,20,minute,now);
    work.log(id,actor.name,'note',now,null,textField(input.text));
    return id
   }
   if(actor&& !['takeover','transfer','revokeCode'].includes(action))work.requireMine(id,actor,['claim','reply','proposeTime','confirmTime','requestUU'].includes(action));
   let seq;
   if(action==='claim'){
    if(actor?mine:t.claimedAt)deny(409,'该咨询已接手。');
    if(actor)work.own(t,actor.name,now);
    run("UPDATE cases SET status=CASE WHEN answeredAt IS NULL THEN 'claimed' ELSE 'replied' END,claimedAt=?,last_read=last_guest WHERE id=?",now,id);
    activity(id,'claimed','staff',now);
    suppress(id,['first','urgent','unclaimed']);
    if(!t.answeredAt)queue('noanswer',id+'/reply/'+t.revision,id,now,now+2*minute);
   }else if(['takeover','transfer'].includes(action)&&actor){
    work.shift(t,actor,input,now)
   }else if(['recordOrder','finishOrder','cancelOrder','issueCard'].includes(action)&&actor){
    if(action==='issueCard'){
     const offer=offerFor({details:brief(id,t.topic)});
     seq=pool.issue(t,offer,actor,now,append)
    }else seq=append(id,'staff',orders.change(t,actor,input,now),now,[],true);
    run("UPDATE cases SET status='replied',answeredAt=?,last_read=last_guest WHERE id=?",now,id);
    suppress(id,['followup','noanswer','unclaimed','first','urgent','supplement','bookUpdate'])
   }else if(action==='requestUU'&&actor){
    if(!t.consent_at)deny(409,'当前工单还没有共享授权，请让客户重新开单。');
    if(!mine){work.own(t,actor.name,now);activity(id,'claimed','staff',now)}
    uu.request(t,actor,now);
    seq=append(id,'staff',inviteText,now,[],true);
    run("UPDATE cases SET status='replied',claimedAt=COALESCE(claimedAt,?),answeredAt=?,last_read=last_guest WHERE id=?",now,now,id);
    suppress(id,['followup','noanswer','unclaimed','first','urgent','supplement','bookUpdate'])
   }else if(action==='revokeUU'&&actor){
    uu.revoke(t,input.ref,now);work.log(id,actor.name,'revokeUU',now);activity(id,'revokeUU','staff',now)
   }else if(action==='sendCode'&&actor){
    work.sendCard(t,actor,input,now,append)
   }else if(action==='revokeCode'&&actor){
    work.revoke(t,actor,input,now)
   }else if(['confirmTime','proposeTime','finishBooking','cancelBooking'].includes(action)){
    if(actor&&!mine&&['proposeTime','confirmTime'].includes(action)){
     work.own(t,actor.name,now);
     activity(id,'claimed','staff',now);
     run('UPDATE cases SET claimedAt=? WHERE id=?',now,id);
    }else if(!t.claimedAt)deny(409,'请先接手工单。');
    const {body}=bookingAction(store,t,input,'staff',now);
    seq=append(id,'staff',body,now,[],true);
    activity(id,action,'staff',now);
    run("UPDATE cases SET status='replied',answeredAt=?,last_read=last_guest WHERE id=?",now,id);
    suppress(id,['followup','noanswer','unclaimed','first','urgent','supplement','bookUpdate']);
   }else if(action==='reply'){
    if(actor&&Object.hasOwn(input,'draftRev')){
     const d=get('SELECT draft_rev,updated FROM staff_drafts WHERE case_id=? AND actor=? AND cycle=?',id,actor.name,t.cycle);
     if((d&&d.updated>=now-day?d.draft_rev:0)!==input.draftRev)deny(409,'另一页面已变更草稿，请刷新并核对。')
    }
    if(!t.claimedAt)activity(id,'claimed','staff',now);
    if(actor)work.own(t,actor.name,now);
    seq=append(id,'staff',uploads.length&&!input.text?.trim?.()?'':textField(input.text),now,uploads);
    run("UPDATE cases SET status='replied',claimedAt=COALESCE(claimedAt,?),answeredAt=?,last_read=last_guest WHERE id=?",now,now,id);
    if(actor)run('UPDATE staff_drafts SET content=NULL,draft_rev=?,updated=? WHERE case_id=? AND actor=? AND cycle=? AND draft_rev=?',token(),now,id,actor.name,t.cycle,input.draftRev||'');
    suppress(id,['followup','noanswer','unclaimed','first','urgent','supplement','bookUpdate']);
   }else if(action==='close'){
    if(get("SELECT 1 FROM service_orders WHERE case_id=? AND state='open'",id))deny(409,'请先完成或取消本工单的订单。');
    if(['requested','confirmed','proposed'].includes(booking(id)?.state))deny(409,'还有进行中的预约，请先完成或取消预约。');
    if(!t.answeredAt)deny(409,'请先回复当前留言。');
    run("UPDATE cases SET status='closed',last_read=last_guest WHERE id=?",id);
    onClose(id,actor?.name||'staff',now);
    activity(id,'closed','staff',now);
    suppress(id,['first','urgent','followup','unclaimed','noanswer','supplement','bookUpdate']);
   }else deny(400,'不支持的操作。');
   if(seq){
    run('UPDATE staff_work SET waiting=NULL WHERE case_id=?',id);
    if(actor)run('INSERT INTO staff_authors VALUES(?,?)',seq,actor.name)
   }
   if(actor)work.mark(id,actor.name,t.last_guest);
   run('UPDATE cases SET revision=revision+1,modified=? WHERE id=?',now,id);
   return id;
  },uploads);
  return actor?staffRead(id,actor,false):read(id);
 }
 function onClose(id,who,now){
  run('DELETE FROM uu_shares WHERE case_id=?',id);
  run('UPDATE mail_reviews SET resolved=? WHERE case_id=? AND resolved IS NULL',now,id);
  run('UPDATE staff_work SET waiting=NULL WHERE case_id=?',id);
  run('UPDATE cash_cards SET revoked=?,revoked_by=? WHERE case_id=? AND revoked IS NULL',now,who,id);
  run('DELETE FROM staff_drafts WHERE case_id=?',id)
 }
 function staffRead(id,actor=null,mark=true){
  const t=lookup(id),thread=read(id);
  if(actor){
   if(mark)work.mark(id,actor.name,t.last_guest);
   const offer=offerFor(thread);
   const reviews=all("SELECT r.action_id AS event,r.reason,a.at,a.actor,a.content FROM mail_reviews r JOIN staff_actions a ON a.id=r.action_id WHERE r.case_id=? AND r.resolved IS NULL ORDER BY r.action_id LIMIT 30",id)
    .map(({content,...v})=>({...v,text:content?decrypt('private-note/'+id+'/'+v.actor,content):''}));
   return {...work.detail(t,thread,actor),reviews,templates:templatesFor(thread),delivery:pool.status(t,offer),
    serviceInfo:offer?{art:offer.art,label:offer.label}:null}
  }
  if(mark&&t.last_guest)run('UPDATE cases SET last_read=max(last_read,?) WHERE id=?',t.last_guest,id);
  return thread
 }
 function saveDraft(input,actor){
  return tx(()=>work.saveDraft(lookup(input.id),actor.name,input))
 }
 // Caller holds the SQLite transaction that also records the inbound message.
 function emailReply(ref,text,uploads,now=Date.now(),emailId=null,decision={}){
  const t=lookup(ref.case_id);
  if(t.policy<3||t.cycle!==ref.cycle||t.status==='closed')return {result:'closed'};
  const member=emailId&&get("SELECT 1 FROM sqlite_master WHERE type='table' AND name='desk_users'")?
   get('SELECT name,enabled,must_change FROM desk_users WHERE email_id=?',emailId):null;
  if(member&&(!member.enabled||member.must_change))return {result:'unverified'};
  // Verified mailboxes are independent of staff accounts. A mailbox may not impersonate an assignee.
  const assigned=work.work(t.id).assignee;
  function hold(reason,result='held'){
   const message=decision.hold?decision.preview:text;
   const action=work.log(t.id,member?.name||'接待邮箱','mailHold',now,null,message||null);
   run('INSERT INTO mail_reviews(action_id,case_id,reason) VALUES(?,?,?)',action,t.id,reason);
   return {result}
  }
  const changes=mailActivity(store,ref);
  if(!changes)return {result:'closed'};
  // An automated decision is scoped to one observed revision. Re-check the
  // owner and assignment inside this transaction even if the AI approved.
  if(decision.method==='audit'&&decision.basis!==t.revision)return hold('changed','outdated');
  if(changes.needsAudit&&decision.method!=='audit'&&!decision.hold)return hold('newer','outdated');
  if((assigned&&assigned!==member?.name)||get("SELECT 1 FROM staff_actions WHERE case_id=? AND kind IN ('transfer','takeover','release') AND at>=?",t.id,ref.created||now)){
   return hold('owner')
  }
  // Different message IDs from the same verified person are independent replies.
  // For a shared queue without individual desk accounts, don't let another recipient talk over them.
  if((t.answeredAt||t.status==='replied')&&!assigned){
   const prev=get("SELECT a.email_id FROM messages m LEFT JOIN mail_authors a ON a.seq=m.seq WHERE m.case_id=? AND m.speaker='staff' ORDER BY m.seq DESC LIMIT 1",t.id);
   if(!emailId||prev?.email_id!==emailId)return hold('other','outdated')
  }
  if(decision.method==='duplicate'){
   // Confirm the match against the current message window under the write lock.
   // Even a changed or malformed duplicate decision can never become a reply.
   if(decision.hold&&!uploads.length&&decision.basis===t.revision&&typeof decision.match==='string'&&
    isRepeat(store,ref,decision.match,changes.needsAudit?t.last_guest:ref.guest_seq))return {result:'duplicate'};
   return hold('changed','outdated')
  }
  if(decision.hold)return hold(decision.method||'review');
  if(!uploads.length&&isRepeat(store,ref,text,changes.needsAudit&&!decision.retrospective?t.last_guest:ref.guest_seq))return {result:'duplicate'};
  if(member)work.own(t,member.name,now);
  if(!t.claimedAt)activity(t.id,'claimed','staff',now);
  const seq=append(t.id,'staff',uploads.length&&!text?'':textField(text),now,uploads);
  run('UPDATE staff_work SET waiting=NULL WHERE case_id=?',t.id);
  if(emailId)run('INSERT INTO mail_authors VALUES(?,?)',seq,emailId);
  if(member){run('INSERT INTO staff_authors VALUES(?,?)',seq,member.name);work.mark(t.id,member.name,t.last_guest)}
  activity(t.id,'emailReply','staff',now);
  run("UPDATE cases SET status='replied',claimedAt=COALESCE(claimedAt,?),answeredAt=?,last_read=last_guest,modified=?,revision=revision+1 WHERE id=?",now,now,now,t.id);
  suppress(t.id,['followup','noanswer','unclaimed','first','urgent','supplement','bookUpdate']);
  return {result:'posted',seq};
 }
 function restore(owner,ip,input){return history.restore(owner,ip,input)}
 function backup(owner,input){return history.backup(lookup(input.id,owner),owner,Date.now())}
 function revealContact({id},actor){return history.reveal(lookup(id),actor,work)}
 function revealUU({id,ref},actor,now=Date.now()){return uu.reveal(lookup(id),actor,ref,now)}
 return {current,guest,restore,backup,revealContact,revealUU,pool,revealDelivery:pool.reveal,staffRead,admin,receipt,list,transition,listing,deskList,byCode,alerts,saveDraft,work,acknowledge,files,brief,emailReply,check:(owner,id)=>lookup(id,owner)};
}

