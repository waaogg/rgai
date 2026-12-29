(function management(){
 'use strict';
 const $=id=>document.getElementById(id),show=(id,v)=>$(id).hidden=!v;
 const upload=window.MiaowuFiles.picker($('deskPick'),$('reply'),()=>{flash();bench.checkFiles()},msg=>flash(msg),'desk');
 const fmt=at=>new Intl.DateTimeFormat('zh-CN',{month:'numeric',day:'numeric',hour:'2-digit',minute:'2-digit',second:'2-digit',hour12:false,timeZone:'Asia/Shanghai'}).format(at);
 const labels={waiting:'待接手',claimed:'已接手',urgent:'优先接待',closed:'已结束',replied:'已回复'};
 const kinds={supplement:'访客补充',bookUpdate:'预约变化',test:'验证邮件',first:'首次咨询',urgent:'请求接手',followup:'顾客回复',unclaimed:'尚未接手',noanswer:'接手后未回复'};
 const results={api_auth:'API 密钥未通过验证，请核对 Brevo API 密钥',api_denied:'API 请求被拒，请检查发信权限和允许的服务器地址',api_limit:'服务商限流，请稍后再试',api_rejected:'发信服务拒绝了请求，请核对发件人、额度和附件',route:'请使用可公开解析的 SMTP 域名',partial:'只有部分地址被接受，请核对各邮箱的收件情况',auth:'发件服务未通过认证，请核实服务状态',auth_hold:'认证受阻，等待同一配置恢复',auth_cooldown:'发信登录暂时受阻，将核对收信状态后重试一次',waiting_relay:'等待发信服务恢复',merged:'已合并到该工单的新提醒',auth_ready:'服务已恢复，准备重试',temporary_auth:'认证暂时不可用',rejected:'服务拒收，请核对地址与发送权限',tls:'加密连接校验失败',network:'未连上发件服务器',temporary:'服务暂时不可用',uncertain:'状态不确定，请先核实收件箱',hourly_limit:'达到小时限额',stale:'状态已改变',settings_changed:'已停用原配置',expired:'已过期'};
 const status={pending:'等待发送',preview:'当时未启用',sending:'发送中',accepted:'邮件服务已接收',failed:'发送失败',cancelled:'已取消',unknown:'状态待核实',retry:'稍后重试'};
 const el=(tag,txt,cls='')=>{const e=document.createElement(tag);e.textContent=txt;e.className=cls;return e};
 let me=null,preview=false,memberAction=null;
 const superUser=()=>me?.role==='super';
 let initialized=false,ok=false,which='threads',items=[],current=null,config=null,editing=false,busy=false,refreshing=false,serial=0,chosen='',skey='',request=null;
 let cursor=0,feedId='',page=0;
 const bench=window.createWorkbench({$,show,el,api,guarded,renderThread,flash,fmt,upload,getUser:()=>me,getThread:()=>current,isBusy:()=>busy,preview:()=>preview});
 const calendar=window.createCalendar({$,el,show,entries:()=>items,user:()=>me,open:jumpTo,active:()=>ok&&which==='calendar'});
 const mailAdmin=window.createMailAdmin({$,el,api,bench,fmt,guarded,isBusy:()=>busy,
  active:()=>ok&&superUser()&&which==='mailAudit'});
 let flashTimer,arranging='';
 function flash(message='',good=false){
  clearTimeout(flashTimer);$('flash').textContent=message;$('flash').className=good?'good':'';show('flash',!!message);
  if(good&&message)flashTimer=setTimeout(()=>flash(),4200)
 }
 // Alerts are opt-in, local to the logged-in tab. No visitor text reaches the desktop.
 const notify=$('notify'),canNotify=window.isSecureContext&&typeof window.Notification==='function'&&typeof window.Notification.requestPermission==='function';
 let alerting=false,notification=null,alerts=new Map(),checkingAlerts=false,watchEpoch=0;
 function renderAlerts(){
  show('notify',canNotify);show('notifyHelp',canNotify);
  notify.setAttribute('aria-pressed',String(alerting));
  notify.textContent=alerting?'关闭桌面提醒':'开启桌面提醒';
 }
 function stopAlerts(){
  alerting=false;watchEpoch++;alerts.clear();notification?.close();notification=null;renderAlerts();
 }
 function checkChanges(list){
  if(!ok||!alerting)return;
  if(Notification.permission!=='granted'){stopAlerts();flash('桌面通知权限已关闭，请在管理面板查看新工单。');return}
  const pending=list.filter(i=>(i.unread===undefined||i.unread)&&i.status!=='closed');
  const updates=pending.filter(i=>(alerts.get(i.code)||0)<i.revision);
  if(!updates.length)return;
  for(const t of updates)alerts.set(t.code,t.revision);
  if(alerts.size>800)alerts=new Map([...alerts].slice(-400));
  const code=updates[0].code,epoch=watchEpoch;
  try{
   notification?.close();
   const item=new Notification('喵喵屋 · 工单有新消息',{body:code+(updates.length>1?' 等 '+updates.length+' 张工单':'')+'，点击回管理面板处理。',tag:'miaowu-inbox',icon:'/entry/mark.webp'});
   notification=item;
   item.onclick=()=>{item.close();if(!ok||!alerting||epoch!==watchEpoch)return;window.focus();fromLink=code;load()};
   item.onclose=()=>{if(notification===item)notification=null};
   item.onerror=()=>{if(notification===item){stopAlerts();flash('浏览器未能显示桌面提醒，请检查权限或保持管理面板可见。')}};
  }catch{stopAlerts();flash('当前浏览器无法显示桌面提醒，请在管理面板查看。')}
 }
 notify.onclick=async()=>{
  if(!canNotify||!ok)return;
  if(alerting){stopAlerts();return flash('此页面的桌面提醒已关闭。',true)}
  const e=++watchEpoch;notify.disabled=true;
  try{
   const p=Notification.permission==='default'?await Notification.requestPermission():Notification.permission;
   if(!ok||watchEpoch!==e)return;
   if(p!=='granted'){flash('通知权限未开启。可在浏览器的本网站设置里允许通知。');return}
   alerts=new Map(items.map(i=>[i.code,i.revision]));alerting=true;renderAlerts();
   flash('已开启，关闭或刷新管理面板、退出登录后本次提醒停止。',true);
  }catch{flash('浏览器不支持桌面提醒。请查看管理面板收件箱。')}finally{notify.disabled=false}
 };
 async function backgroundAlerts(){
  if(!alerting||!ok||busy||refreshing||checkingAlerts)return;
  const e=watchEpoch;checkingAlerts=true;
  try{const data=await api('alerts');if(ok&&e===watchEpoch&&document.hidden)checkChanges(data.items)}
  catch{}finally{checkingAlerts=false}
 }
 renderAlerts();
 function clearDraft(){
  upload.clear();$('reply').value='';$('counter').textContent='';skey='';request=null;
 }
 function resetSession(){
  mailAdmin.leave();show('mailAudit',false);
  calendar.leave(true);bench.reset();arranging='';cursor=0;feedId='';page=0;emailAttempt=0;
  stopAlerts();ok=false;initialized=false;serial++;current=null;items=[];config=null;chosen='';editing=false;
  me=null;preview=false;memberAction=null;
  show('profile',false);show('memberConfirm',false);show('initialForm',false);show('loginForm',true);
  for(const id of ['initialForm','passwordForm','memberConfirm','relayForm'])$(id).reset();
  $('relayTools').open=false;$('brevoInboxInfo').textContent='';show('brevoInboxCard',false);$('activeSender').textContent='';$('verifyTip').textContent='';
  for(const id of ['accountName','accountEmail','accountRole','memberList','initialHint','pendingAddress'])$(id).replaceChildren();
  $('initialName').value='';$('passwordName').value='';$('signError').textContent='';
  show('app',false);show('sign',true);show('nav',false);$('loginForm').reset();$('configForm').reset();$('verifyForm').reset();
  for(const panel of document.querySelectorAll('dialog.mwPicture[open]'))panel.close();
  for(const x of ['messages','items','jobs','inboundRows','senderSaved','targetSaved','timeline','subject','meta','intakeList','bookSlot','bookingState','bookQuickSlots','slotWarning','reviewQueue','heartbeat','mailState','readerState','senderState','incomingStatus'])$(x).replaceChildren();
  clearDraft();flash();show('notice',false);$('bookStart').value='';$('searchTicket').value='';$('filter').value='open';resetReport();reportKey='';renderReport();
  show('conversation',false);show('empty',true);document.title='喵喵屋 · 管理面板'
 }
 async function api(path,data,withFile=false){
  const multipart=withFile||data instanceof FormData;
  const timer=new AbortController(),handle=setTimeout(()=>timer.abort(),multipart?85000:path==='assist'?15500:15000);
  const headers=me?{'X-Desk-Actor':me.name}:{};
  if(data&&!multipart)headers['Content-Type']='application/json';
  try{
   const res=await fetch('/desk/api/'+path,{headers,signal:timer.signal,cache:'no-store',credentials:'same-origin',
    ...data?{method:'POST',body:withFile?upload.form(data):multipart?data:JSON.stringify(data)}:{}});
   const body=await res.json().catch(()=>null);
   if(!res.ok||!body){
    if(res.status===401)resetSession();
    throw Object.assign(Error(body?.error||(res.status===413?'内容太长，请缩短文字或更换小图。':'未拿到回执，请刷新核实。')),{uncertain:res.status>=500||res.ok});
   }
   return body;
  }catch(e){
   const lost=e.name==='AbortError'||e.name==='TypeError'||e.uncertain;
   if(lost&&ok&&path==='act'&&data?.request){
    // The write may already have committed. Check its scoped receipt before offering a retry.
    const check=await api('read',{action:'receipt',id:data.id,request:data.request}).catch(()=>null);
    if(check?.recorded)return check
   }
   throw Error(lost?'网络连接中断，请刷新核实结果。':e.message)
  }
  finally{clearTimeout(handle)}
 }
 function selectTab(k,date){
  if((k==='settings'||k==='mailAudit')&&!superUser()||k==='profile'&&preview)return;
  if(which==='settings'||k==='settings')emailAttempt=0;
  if(k!=='calendar')calendar.leave();
  if(which==='mailAudit'&&k!=='mailAudit')mailAdmin.leave();
  const target=k==='calendar'?'#calendar':k==='mailAudit'?'#outlook-audit':'';
  if(target&&location.hash!==target)history.replaceState(null,'',target);
  else if(!target&&['#calendar','#outlook-audit'].includes(location.hash))history.replaceState(null,'',location.pathname+location.search);
  which=k;flash();show('notice',false);
  if(k!=='settings'){$('senderAuth').value='';$('auth').value=''}
  if(k!=='profile'){$('passwordForm').reset();$('memberConfirm').reset();show('memberConfirm',false);memberAction=null}
  for(const [page,id] of [['threads','inboxTab'],['calendar','calendarTab'],['mailAudit','outlookPoolSettings'],['settings','mailTab'],['profile','accountTab']]){show(page,page===k);$(id).setAttribute('aria-pressed',String(k===page))}
  $('pageName').textContent=k==='threads'?'咨询工单':k==='calendar'?'预约日历':k==='profile'?'账号管理':k==='mailAudit'?'邮箱发卡管理':'邮箱提醒';
  if(k==='mailAudit')mailAdmin.enter();
  else $('heartbeat').textContent='正在同步…';
  window.scrollTo(0,0);renderSettings();if(k==='calendar')calendar.enter(date);
 }
 const bookingNames={requested:'待安排',confirmed:'已确认',proposed:'待访客确认',done:'安装完成',cancelled:'已取消'};
 const bj=v=>new Date(v+8*3600000).toISOString().slice(0,16);
 function bjSlot(dayOffset,hour,minute=0){
  const bjNow=new Date(Date.now()+8*3600000);
  const targetBj=Date.UTC(bjNow.getUTCFullYear(),bjNow.getUTCMonth(),bjNow.getUTCDate()+dayOffset,hour,minute,0,0);
  return {ms:targetBj-8*3600000,iso:new Date(targetBj).toISOString().slice(0,16)};
 }
 function syncQuickSlotState(){
  const val=$('bookStart').value;
  const start=Date.parse(val+':00+08:00'),end=start+Number($('bookDuration').value)*60000;
  const conflicts=items.filter(item=>item.id!==chosen&&['confirmed','proposed'].includes(item.booking?.state)&&start<item.booking.ends&&end>item.booking.starts);
  show('slotWarning',conflicts.length>0);
  $('slotWarning').textContent=conflicts.length?'时段重叠 · '+conflicts.map(x=>(x.nickname||x.code)+'（'+bookingNames[x.booked]+'）').join('、'):'';
  for(const b of $('bookQuickSlots').querySelectorAll('button[data-slot]'))b.setAttribute('aria-pressed',String(b.dataset.slot===val));
 }
 function renderQuickSlots(){
  const bar=$('bookQuickSlots');bar.replaceChildren();
  const minFuture=Date.now()+5*60000;
  const tonight=bjSlot(0,20);
  const slots=tonight.ms>minFuture
   ?[['今晚 20:00',tonight],['明天 14:00',bjSlot(1,14)],['明天 20:00',bjSlot(1,20)]]
   :[['明天 10:00',bjSlot(1,10)],['明天 14:00',bjSlot(1,14)],['明天 20:00',bjSlot(1,20)]];
  for(const [label,slot] of slots){
   const btn=el('button',label,'chip');btn.type='button';btn.dataset.slot=slot.iso;btn.dataset.ms=String(slot.ms);
   bar.append(btn);
  }
  syncQuickSlotState();
 }
 function showDetails(t,change){
  const rows=$('intakeList');rows.replaceChildren();show('intakeView',!!t.details?.length);
  for(const d of t.details||[])rows.append(el('dt',d.label),el('dd',d.value));
  const b=t.booking||{};
  const active=t.status!=='closed',pending=['requested','proposed','confirmed'].includes(b.state);
  const canArrange=active&&bench.canReply(t);
  const launched=arranging===t.id;
  show('bookingPanel',!!t.booking||active);
  $('bookingState').textContent=b.state?'服务预约 · '+bookingNames[b.state]:'服务预约';
  $('bookSlot').textContent=b.starts?bj(b.starts).replace('T',' ')+' 至 '+bj(b.ends).slice(11)+'（北京）':pending?'请核对客户的意向日期和方便时间。':'可以直接邀请客户选择服务时间。';
  const edit=canArrange&&(launched||pending&&bench.canAct(t));
  show('bookActions',edit);show('bookLaunch',canArrange&&!edit);
  $('bookLaunch').textContent=pending?'安排时间':b.state?'再次预约':'主动预约';
  $('startBooking').disabled=!canArrange;
  $('bookHint').textContent=(!t.assignee?'提交后自动接手。':'')+'按北京时间安排。发出邀约后由客户确认。双方已约好时，可直接确认并占用时段。';
  if(!canArrange)return;
  $('bookStart').min=bj(Date.now());$('bookStart').max=bj(Date.now()+31*86400000);
  if(change){
   $('bookStart').value=pending&&b.starts?bj(b.starts):'';
   const date=t.details?.find(x=>x.label==='方便的日期')?.value,part=t.details?.find(x=>x.label.includes('方便时间'))?.value;
   const m=part?.match(/^(\d{1,2}):(\d\d)/);
   if(!b.starts&&pending&&date&&m&&b.changed===t.born)$('bookStart').value=date+'T'+m[1].padStart(2,'0')+':'+m[2];
   $('bookDuration').value=pending&&b.starts?String((b.ends-b.starts)/60000):'60'
  }
  renderQuickSlots();
  show('bookComplete',b.state==='confirmed'&&bench.canAct(t));
  show('bookCancel',pending&&bench.canAct(t));
  $('bookComplete').disabled=b.starts>Date.now();
  $('bookConfirm').textContent=b.state==='confirmed'?'确认改期':'确认预约';
  $('bookAdjust').textContent=pending?'建议新时间':'发起邀约'
 }
 function beginBooking(day){
  if(!current||!bench.canReply(current))return;
  arranging=current.id;showDetails(current,false);
  if(day){
   const slot=day===bj(Date.now()).slice(0,10)?bj(Math.ceil((Date.now()+10*60000)/1800000)*1800000):day+'T10:00';
   $('bookStart').value=slot.slice(0,10)===day?slot:'';
   syncQuickSlotState()
  }
  $('bookingPanel').scrollIntoView({block:'center'});
  $('bookStart').focus({preventScroll:true})
 }
 $('bookLaunch').onclick=$('startBooking').onclick=()=>beginBooking();
 $('bookCalendar').onclick=()=>{
  const b=current?.booking,date=b?.starts?bj(b.starts).slice(0,10):b?.changed===current?.born?current.details.find(d=>d.label==='方便的日期')?.value:'';
  selectTab('calendar',date);load()
 };
 $('bookQuickSlots').onclick=e=>{
  const btn=e.target.closest('button[data-slot]');if(!btn||busy)return;
  const now=Date.now(),ms=Number(btn.dataset.ms);
  if(!Number.isFinite(ms)||ms<=now){renderQuickSlots();return flash('该快捷时段已过，已自动刷新可选时段。')}
  $('bookStart').min=bj(now);$('bookStart').max=bj(now+31*86400000);
  $('bookStart').value=btn.dataset.slot;
  syncQuickSlotState();
  $('bookStart').focus();
 };
 $('bookStart').oninput=$('bookDuration').onchange=syncQuickSlotState;
 const actions={bookConfirm:['confirmTime','确定占用此服务时段并在工单内通知访客？'],bookAdjust:['proposeTime','将建议时间发给访客？如果此前已确认，将释放原时段。'],bookCancel:['cancelBooking','取消这次预约并在工单内通知访客？'],bookComplete:['finishBooking','确认这次预约服务已完成？']};
 for(const [button,[action,prompt]] of Object.entries(actions))$(button).onclick=()=>{
  if(!current||busy)return;
  const at=$('bookStart').value,minutes=Number($('bookDuration').value);
  if(['proposeTime','confirmTime'].includes(action)&&(!at||!$('bookStart').checkValidity())){$('bookStart').focus();return flash('请在未来 31 天内选择有效的服务时间。')}
  const launch=action==='proposeTime'&&!['proposed','confirmed','requested'].includes(current.booking?.state);
  const check=launch?'向客户发起预约邀请，等对方确认时间？':action==='confirmTime'?'双方已约好这个时段，确定直接确认并通知客户？':prompt;
  const when=['proposeTime','confirmTime'].includes(action)?at.replace('T',' ')+'（北京时间） · '+minutes+' 分钟\n':'';
  if(!confirm((!current.assignee?'将由你接手此工单。\n':'')+when+check))return;
  const payload={id:current.id,version:current.version,request:crypto.randomUUID(),action,at,minutes};
  guarded(async()=>{const response=await api('act',payload);arranging='';renderThread(response.thread);flash('已更新预约，结果已发到访客工单。',true)})
 };
 let fromLink=location.hash.match(/^#(MW-\d{6,12})$/)?.[1];
 function jumpTo(code,appointmentDay){
  guarded(async()=>{
   if(!await bench.beforeSwitch(items.find(i=>i.code===code)?.id))return;
   resetReport();$('searchTicket').value=code;$('filter').value='all';selectTab('threads');resetPage();
   await selectThread({code});
   if(appointmentDay)beginBooking(appointmentDay)
  })
 }
 window.addEventListener('hashchange',()=>{fromLink=location.hash.match(/^#(MW-\d{6,12})$/)?.[1];if(ok&&fromLink){const code=fromLink;fromLink=null;jumpTo(code)}});
 const receiptNames={held:'自动审核未通过，未发给客户',duplicate:'已自动去重，没有重复发送',posted:'回复已发到站内',unverified:'未通过发件校验，请在管理面板回复',files:'附件不符合限制，请在管理面板发送',outdated:'接待情况有变化，已转异常处理',closed:'工单已结束或已重新打开',empty:'未提取到新回复',sensitive:'回复包含需要移除的私人信息',invalid:'请在站内核对回复内容与文件'};
 function ticketLink(row,n,at){
  row.append(el('small',fmt(at)));
  if(n){const code='MW-'+String(n).padStart(6,'0'),b=el('button',code,'mailJump');b.type='button';b.onclick=()=>jumpTo(code);row.append(b)}
 }
 const isBrevoReader=c=>!!(c.enabled&&c.relay?.kind==='brevo_api'&&c.brevoInbox?.currentRoute&&c.brevoInbox.active_at);
 function brevoReadout(c){
  const info=c.brevoInbox,ready=isBrevoReader(c);
  show('brevoInboxCard',!!info&&c.enabled&&c.relay?.kind==='brevo_api'&&c.relay.from.toLowerCase()==='support@waaogg.cn'&&!editing);
  if(!info)return;
  const waiting=['waiting','unknown'].includes(info.result)&&info.expires>Date.now();
  const state=info.result==='failed'?'测试信发送失败，请检查发件设置。':info.result==='expired'||!waiting&&['waiting','unknown'].includes(info.result)?'测试邮件未在 15 分钟内返回，请核对转发设置。':
   waiting?'正在等待测试邮件回到网站。':info.result==='paused'?'已切回 163 收信。':!info.direct_at?'等待收信接口验证。':'收信接口已验证，等待转发测试。';
  $('brevoInboxInfo').textContent=ready?'当前收发地址均为 support@waaogg.cn。'+(info.last_received?' 最近回信于 '+fmt(info.last_received)+'。':'')+(info.result==='active'?'':state):state+' 当前由 163 收取工单回信。';
  $('inboxProbe').disabled=!info.direct_at||!!(waiting&&info.checked>Date.now()-120000);
  $('inboxProbe').textContent=ready?'再测一次收信':'测试转发并启用';
  show('stopInbox',ready);show('brevoRouteHelp',!ready)
 }
 function incoming(c){
  const live=c.incoming,s=$('incomingStatus');
  const recent=live?.healthy>Date.now()-120000;
  s.textContent=!c.enabled?'提醒未开启':c.provider!=='netease'?'当前仅支持网易 163 收取回信':recent&&live.result==='ready'?'已连接 · '+fmt(live.healthy):live?.result==='login'?'收信登录失败，请核对 IMAP 设置':recent?'正在恢复收信连接':'等待收信连接';
  if(isBrevoReader(c))s.textContent='Brevo 已验证 · '+fmt(c.brevoInbox.active_at);
  brevoReadout(c);
  const view=$('inboundRows');view.replaceChildren();
  if(!c.receipts?.length)view.append(el('p','还没有收到工单回信。'));
  for(const m of c.receipts||[]){
   const row=el('div','','job');ticketLink(row,m.number,m.received);
   const method=({ai:'AI 自动审核',audit:'AI 自动复核',legacy:'兼容模式',review:'识别存疑',unavailable:'AI 暂不可用',private:'含敏感信息',limit:'已达限制'})[m.method];
   row.append(el('span',(receiptNames[m.result]||'需要核实')+(method?' · '+method:''),['posted','duplicate'].includes(m.result)?'':'bad'));view.append(row);
  }
 }

 // Counts describe the authenticated work list, never sales or revenue.
 const unassigned='其他或未选套餐';
 const serviceOf=i=>i.service||unassigned;
 const phase=i=>i.booked==='done'?'done':i.booked==='cancelled'?'cancelled':i.booked?'ongoing':'other';
 let reportKey='';
 function resetReport(){
  $('orderService').value='';$('orderPhase').value='';
  $('orderReport').open=false
 }
 function renderReport(){
  const totals=new Map();
  let active=0,done=0;
  for(const i of items){
   const label=serviceOf(i),row=totals.get(label)||{total:0,ongoing:0,done:0,cancelled:0,other:0};
   row.total++;row[phase(i)]++;
   if(phase(i)==='ongoing')active++;
   if(phase(i)==='done')done++;
   totals.set(label,row)
  }
  const list=[...totals].sort((a,b)=>b[1].ongoing-a[1].ongoing||b[1].total-a[1].total||a[0].localeCompare(b[0],'zh'));
  const key=JSON.stringify(list);
  if(reportKey===key)return;
  reportKey=key;
  $('orderCounts').textContent='预约中 '+active+'　已完成 '+done;
  const select=$('orderService'),before=select.value,body=$('orderRows');
  select.replaceChildren(new Option('全部服务',''));body.replaceChildren();
  for(const [label,r] of list){
   select.add(new Option(label,label));
   const tr=el('tr',''),name=el('th',label);name.scope='row';
   tr.append(name,...[r.total,r.ongoing,r.done,r.cancelled].map(n=>el('td',String(n))));
   body.append(tr)
  }
  if(totals.has(before))select.value=before;
  $('orderSize').textContent='按当前清单的 '+items.length+' 张工单统计。预约中包含待安排、待确认和已确认。每张工单只计一次。'
 }
 function reportFilter(){
  $('filter').value='all';$('searchTicket').value='';resetPage()
 }
 $('orderService').onchange=$('orderPhase').onchange=reportFilter;
 $('clearOrderFilter').onclick=()=>{resetReport();reportFilter()};
 function renderList(){
  renderReport();calendar.render();
  const service=$('orderService').value,stage=$('orderPhase').value;
  const reportFilterActive=!!(service||stage);
  show('clearOrderFilter',reportFilterActive);
  $('clearOrderFilter').textContent=reportFilterActive?[service,stage&&$('orderPhase').selectedOptions[0].textContent,'清除筛选 ×'].filter(Boolean).join(' · '):'';
  const filter=$('filter').value,key=$('searchTicket').value.trim().toLowerCase();
  const expiring=i=>i.status!=='closed'&&!!i.reviewBy&&i.reviewBy<Date.now()+2*86400000;
  const matches=(i,f)=>{
   if(f==='all')return true;
   if(f==='open')return i.status!=='closed';
   if(f==='waiting')return !i.assignee&&i.status!=='closed';
   if(f==='mine')return bench.canAct(i)&&i.status!=='closed';
   if(f==='myDue')return bench.canAct(i)&&i.waiting&&i.status!=='closed';
   if(f==='unread')return i.unread;
   if(f==='mailReview')return i.mailPending>0;
   if(f==='late')return bench.overdue(i);
   if(f==='expiring')return expiring(i);
   return f===i.status
  };
  const exact=/^mw-\d{6,12}$/.test(key);
  const visible=items.filter(i=>exact?i.code.toLowerCase()===key:
   (!service||service===serviceOf(i))&&(!stage||stage===i.booked||stage===phase(i))&&matches(i,filter)&&(!key||[i.code,i.nickname||'',i.topic,i.title,i.assignee||'',i.service||'',bookingNames[i.booked]||'',i.fromAdvisor?'AI 转人工':''].join(' ').toLowerCase().includes(key)));
  const rank=i=>i.status==='closed'?5:i.status==='urgent'||i.mailPending?0:i.waiting?1:i.unread?2:3;
  visible.sort((a,b)=>rank(a)-rank(b)||(a.waiting&&b.waiting?a.waiting-b.waiting:b.modified-a.modified)||b.code.localeCompare(a.code));
  const unread=items.filter(i=>i.unread).length;
  const pendingMail=items.filter(i=>i.mailPending>0).length;
  $('filter').querySelector('[value=mailReview]').textContent='回信异常'+(pendingMail?' '+pendingMail:'');
  show('reviewQueue',pendingMail>0);$('reviewQueue').textContent='回信异常 '+pendingMail+' 张';
  const due=items.filter(expiring).length;
  $('filter').querySelector('[value=expiring]').textContent='临近清理'+(due?' '+due:'');
  document.title=(unread?'('+unread+') ':'')+'喵喵屋 · 管理面板';
  $('inboxTab').textContent=unread?'收件箱 '+unread:'收件箱';
  for(const [k,id] of [['waiting','waitingCount'],['myDue','mineCount'],['late','lateCount']])$(id).textContent=items.filter(i=>matches(i,k)).length;
  for(const b of $('fastQueue').children)b.setAttribute('aria-pressed',String(filter===b.dataset.scope));
  const pages=Math.max(1,Math.ceil(visible.length/30));
  page=Math.max(0,Math.min(page,pages-1));
  $('prevTickets').disabled=page===0;$('nextTickets').disabled=page===pages-1;
  $('queueInfo').textContent=visible.length+' 张'+(pages>1?' · '+(page+1)+' / '+pages:'');
  show('queuePager',pages>1);
  const scroll=$('items').scrollTop;
  const rows=document.createDocumentFragment();
  if(!visible.length)rows.append(el('p',filter==='open'&&!key?'目前没有待处理的咨询。':'没有符合条件的咨询。'));
  for(const i of visible.slice(page*30,page*30+30)){
   const b=el('button','',chosen===i.id?'active':'');b.dataset.thread=i.id;b.type='button';
   if(i.id===chosen)b.setAttribute('aria-current','true');
   const head=el('div','','inside'),title=el('b',i.nickname||i.service?.split(' · ')[0]||i.topic);
   if(i.unread)title.prepend(el('i',''));
   const timing=bench.labelWait(i);
   const chip=el('span',timing||labels[i.status],bench.overdue(i)||i.status==='urgent'?'hot':'');
   head.append(title,chip);
   b.append(head,el('span',i.title,'subjectLine'));
   const extra=[i.nickname?(i.service||i.topic):i.service?.split(' · ').slice(1).join(' · '),bookingNames[i.booked],i.fromAdvisor?'AI 转人工':''].filter(Boolean);
   if(extra.length)b.append(el('span',extra.join(' · '),'serviceLine'));
   if(i.mailPending)b.append(el('small','有 '+i.mailPending+' 封回信未能自动发布','reviewSoon'));
   if(expiring(i))b.append(el('small','临近保留期限，请尽快处理','reviewSoon'));
   b.append(el('small',i.code+' · '+bench.label(i)+(i.total_files?' · 附件 '+i.total_files:'')+(bench.hasDraft(i.id)?' · 草稿':'')));
   b.title=i.topic+' · '+fmt(i.modified);
   rows.append(b)
  }
  $('items').replaceChildren(rows);$('items').scrollTop=scroll
 }
 function resetPage(){page=0;$('items').scrollTop=0;renderList()}
 $('prevTickets').onclick=()=>{page--;$('items').scrollTop=0;renderList()};
 $('nextTickets').onclick=()=>{page++;$('items').scrollTop=0;renderList()};
 $('fastQueue').onclick=e=>{
  const b=e.target.closest('[data-scope]');if(!b)return;
  $('filter').value=$('filter').value===b.dataset.scope?'open':b.dataset.scope;
  $('searchTicket').value='';resetReport();resetPage()
 };
 const chatLog=$('messages');
 let stickToEnd=true;
 function chatPosition(){
  if(!chatLog.clientHeight)return;
  stickToEnd=chatLog.scrollHeight-chatLog.clientHeight-chatLog.scrollTop<58;
  show('latestMessage',!stickToEnd)
 }
 function latest(){chatLog.scrollTop=chatLog.scrollHeight;stickToEnd=true;show('latestMessage',false)}
 chatLog.addEventListener('scroll',chatPosition,{passive:true});
 chatLog.addEventListener('load',()=>{if(stickToEnd)latest()},true);
 $('latestMessage').onclick=latest;
 new ResizeObserver(()=>{if(stickToEnd)latest();else chatPosition()}).observe(chatLog);
 function renderThread(t,ownClaim=false){
  const changed=chosen!==t.id;
  if(changed)arranging='';
  const log=$('messages'),lastTop=log.scrollTop;
  const toEnd=changed||ownClaim||busy||stickToEnd;
  const updated=!changed&&current?.messages.at(-1)?.seq!==t.messages.at(-1)?.seq;
  if(changed||updated)$('latestMessage').textContent=updated?'有新消息 ↓':'回到最新 ↓';
  window.MiaowuFiles.syncCards(t);
  showDetails(t,chosen!==t.id||t.booking?.changed!==current?.booking?.changed||t.status!==current?.status);current=t;chosen=t.id;show('empty',false);show('conversation',true);
  $('subject').textContent=(t.nickname?t.nickname+' · ':'')+t.code+' · '+t.topic;
  const origin=t.source;
  $('meta').textContent=labels[t.status]+' · '+(origin==='full'?'首页':'安装页')+(t.fromAdvisor?' · AI 转人工':'')+' · 北京时间';
  $('timeline').replaceChildren();
  const names={issueCard:'发放单次链接',shareUU:'共享 UU 邀请',revokeUU:'停止 UU 共享',advisorHandoff:'AI 转人工',confirmTime:'确认预约时间',proposeTime:'发出预约邀约',acceptTime:'同意新时间',cancelBooking:'取消预约',finishBooking:'完成服务',reschedule:'请求改期',emailReply:'通过邮件回复',created:'提交工单',priority:'申请优先接待',claimed:'接手工单',closed:'结束工单',reopened:'重新打开'};
  const trail=t.events.some(ev=>ev.event==='created')?t.events:[{event:'created',speaker:'guest',at:t.born},...t.events];
  for(const ev of trail)$('timeline').append(el('li',fmt(ev.at)+'　'+(ev.speaker==='staff'?'客服':'访客')+' · '+names[ev.event]));
  if(current?.status==='closed')upload.clear();
  const take=['waiting','urgent'].includes(t.status);
  show('take',take);show('replyArea',t.status!=='closed');$('closeCase').disabled=t.status!=='replied';
  $('messages').replaceChildren();
  for(const m of t.messages){
   const wrap=el('div','','message '+m.speaker);
   const caption=m.speaker==='guest'?(t.nickname||'访客'):(m.author===me.name?'我':m.author||'客服')+(m.viaMail?' · 邮件回复':'');
   wrap.append(el('small',caption+'　'+fmt(m.at)+(m.speaker==='staff'&&m.seq<=t.seen?'　客户已打开':'')));
   if(m.card)window.MiaowuFiles.showCard(wrap,m.card,true);
   if(m.text)wrap.append(el('p',m.text));
   window.MiaowuFiles.display(wrap,m.files,true);
   $('messages').append(wrap)
  }
  bench.render(t,ownClaim);
  log.scrollTop=toEnd?log.scrollHeight:lastTop;
  if(toEnd){latest();requestAnimationFrame(()=>{if(current===t)latest()})}else chatPosition();
  const i=items.find(x=>x.id===chosen);if(i){i.unread=0;i.status=t.status;i.revision=t.version;i.modified=t.modified;i.privateRev=t.privateRev;i.assignee=t.assignee;i.waiting=t.waiting;i.seen=t.seen;i.mailPending=t.reviews?.length||0;i.booked=t.booking?.state;i.booking=t.booking?.changed===i.booking?.changed?i.booking:t.booking}
  renderList()
 }
 function relayFields(){
  const collapsed=!!config?.configured&&!editing;
  const custom=$('provider').value==='custom',brevo=$('provider').value==='brevo';
  show('customRelay',!collapsed&&custom);$('relayHost').required=!collapsed&&custom;
  show('relayIdentity',!collapsed&&(custom||brevo));$('relayUser').required=!collapsed&&brevo;
  $('relayUser').placeholder=brevo?'从 Brevo 复制 SMTP login':'留空时使用发件邮箱';
  $('userHint').textContent=brevo?'Brevo SMTP 登录名':'SMTP 用户名（选填）';
  $('authLabel').textContent=brevo?'Brevo SMTP 密钥':'SMTP 授权码或专用密码';
  $('authHint').textContent=brevo?'请使用 SMTP key，勿填 API key 或网页登录密码。保存后不再显示。':'在发件邮箱设置中开启 SMTP，生成本服务专用的授权码。由服务器加密保存，保存后不再显示。';
  show('brevoHint',!collapsed&&(custom||brevo));show('presetBrevo',!brevo);
  $('brevoNote').textContent=brevo?'smtp-relay.brevo.com · 465（TLS）。请核对账号里的发件地址。':'填入参数不会保存设置或发信。'
 }
 function chooseProvider(){
  $('auth').value='';$('relayUser').value='';
  if($('provider').value==='brevo')$('from').placeholder='填写已验证的发件地址';
  relayFields()
 }
 $('provider').onchange=chooseProvider;
 $('presetBrevo').onclick=()=>{$('provider').value='brevo';chooseProvider();$('relayUser').focus()};
 const relayNames={netease:'163',qq:'QQ 邮箱',brevo:'Brevo SMTP',brevo_api:'Brevo API',resend:'Resend'};
 const senderLink=()=>location.hash==='#brevo-api'?'brevo_api':location.hash==='#brevo'?'brevo':'';
 let landing='';
 function openSender(){
  if(!superUser()||!senderLink())return false;
  landing=senderLink();selectTab('settings');load();return true
 }
 window.addEventListener('hashchange',()=>{
  if(!ok||$('workDialog').open)return;
  if(location.hash==='#calendar'){selectTab('calendar');load()}
  else if(location.hash==='#outlook-audit'&&superUser())selectTab('mailAudit');
  else if(!openSender()&&which==='mailAudit'&&!location.hash){selectTab('threads');load()}
 });
 function relaySelection(){
  const kind=$('senderKind').value,usesFrom=kind!=='netease',usesLogin=kind==='brevo';
  show('senderAddressRow',usesFrom);$('senderAddress').required=usesFrom;$('senderAddress').disabled=!usesFrom;
  show('senderUserRow',usesLogin);$('senderLogin').required=usesLogin;$('senderLogin').disabled=!usesLogin;
  show('senderLinks',usesLogin||kind==='brevo_api');
  $('brevoKeyLink').href=usesLogin?'https://app.brevo.com/settings/keys/smtp':'https://help.brevo.com/hc/en-us/articles/40159485019794-Create-and-manage-your-API-keys';
  $('brevoKeyLink').textContent=usesLogin?'查看 SMTP 登录名和密钥':'如何创建 API 密钥';
  $('senderAuthLabel').textContent=kind==='brevo_api'?'Brevo API 密钥':kind==='resend'?'Resend 发信 API 密钥':usesLogin?'Brevo SMTP 密钥':'发信授权码';
  $('senderGuide').textContent=({netease:'沿用当前 163 邮箱。仅替换发信使用的授权码，收信授权保持原样。',
   resend:'先在 Resend 验证发信域名，再填写该域名下的地址和发信密钥。',
   brevo:'请填写已验证的发件人、SMTP 登录名和 SMTP 密钥。无需修改收件邮箱。',
   brevo_api:'使用已验证的发件人和具有事务邮件发送权限的 Brevo API 密钥。每位接待人员单独收信。WebP、日志、Markdown 和 JSON 附件请在管理面板查看。',
   qq:'使用可发信的 QQ 邮箱和客户端授权码，请勿填写 QQ 密码。'})[kind]
 }
 $('senderKind').onchange=()=>{$('senderAuth').value='';relaySelection()};
 function renderSettings(){
  if(!config)return;
  const c=config,alive=c.health&&Math.abs(Date.now()-c.health)<70000;
  const mode=c.enabled?'提醒已启用':c.verified?'已验证 · 暂停':c.configured?'待验证':'尚未配置';
  $('mode').textContent=mode;
  $('mode').className=c.enabled?'modeBadge on':c.verified?'modeBadge ready':'modeBadge';
  // A retry expires after a day. Its failure is still the last known SMTP outcome
  // until we see a newer result for the same settings.
  const checked=c.jobs.filter(j=>j.sameConfig&&j.checked&&['accepted','retry','failed','unknown'].includes(j.status)).sort((a,b)=>b.checked-a.checked);
  const last=checked[0],since=Date.now()-86400000;
  const authIssue=['auth_cooldown','auth','auth_hold','temporary_auth','api_auth','api_denied'].includes(last?.result);
  const readerIssue=c.enabled&&!isBrevoReader(c)&&c.provider==='netease'&&(c.incoming?.result!=='ready'||c.incoming.healthy<Date.now()-120000);
  const needsReview=checked.some(j=>(j===last||j.checked>since)&&j.status!=='accepted');
  const warning=!c.enabled?'邮箱提醒尚未启用。当前只接收站内留言。':
   !alive?'发信进程暂时未响应，消息已留在站内。':
   authIssue?'上次发信登录受阻（'+fmt(last.checked)+'），请直接在管理面板接待。':
   readerIssue?'邮件回信连接异常，请暂时在站内回复。':
   needsReview?'有邮件需要核实，请查看提醒记录。':'';
  $('mailState').textContent=warning;show('notice',which==='threads'&&!!warning);
  $('worker').textContent=alive?'发信进程正常':'等待发信进程';
  if(which!=='settings')return;
  incoming(c);
  const senderBad=c.enabled&&(!alive||authIssue||['failed','retry','unknown'].includes(last?.status));
  const senderOk=c.enabled&&alive&&last?.status==='accepted'&&last.checked>since;
  const readerOk=isBrevoReader(c)||c.enabled&&c.provider==='netease'&&c.incoming?.result==='ready'&&c.incoming?.healthy>Date.now()-120000;
  $('senderState').textContent=!c.enabled?'提醒未启用':!alive?'进程未响应':authIssue?'上次登录受阻 · '+fmt(last.checked):!last?'暂无发信结果':(status[last.status]||'待核实')+' · '+fmt(last.checked);
  $('senderState').className='statusBadge '+(senderBad?'bad':senderOk?'ok':'idle');
  $('readerState').textContent=$('incomingStatus').textContent;
  $('readerState').className='statusBadge '+(readerIssue?'bad':readerOk?'ok':'idle');
  $('settings').classList.toggle('isConfigured',!!c.configured&&!editing);
  $('verifyCard').classList.toggle('doneCard',!!c.verified&&!c.pendingTo&&!c.trial&&!editing);
  if(c.configured&&!editing)$('mailGuide').open=false;
  if(!initialized&&!c.configured){$('to').value=c.to;initialized=true}
  relayFields();
  show('configForm',!c.configured||editing);show('saved',c.configured&&!editing);show('cancelEdit',c.configured&&editing);
  const canRelay=c.provider==='netease'&&c.verified&&c.enabled&&!editing;
  show('relayTools',canRelay);show('restoreSender',!!c.relay&&!c.trial);
  if(canRelay){
   if(landing){
    $('senderKind').value=landing;$('senderAuth').value='';landing='';
    $('relayTools').open=!c.awaiting;
    requestAnimationFrame(()=>$(c.awaiting?'verifyCard':'relayTools').scrollIntoView({block:'start'}))
   }
   relaySelection();
   $('activeSender').textContent='收信邮箱 · '+(isBrevoReader(c)?c.relay.from:c.from);
   $('trySender').disabled=!alive||c.awaiting;
  }
  $('senderSaved').textContent=c.relay?relayNames[c.relay.kind]+' · '+c.relay.from:c.from?c.from+(c.provider==='brevo'?' · Brevo':''):'';$('targetSaved').textContent=(c.activeTo||c.to||'').replaceAll(',', '、');
  $('verifyHeading').textContent=c.trial?'确认新通道':'验证收件';
  show('pendingAddress',!!c.pendingTo&&!c.trial);
  const latest=c.jobs[0],candidate=latest?.testedSender&&!latest.sameConfig&&!c.trial;
  const failed=candidate&&latest.status==='failed'&&latest.checked>Date.now()-86400000;
  show('relayFeedback',!!(c.trial||failed)&&!editing);
  $('relayFeedback').classList.toggle('bad',!!failed);
  $('relayFeedback').textContent=failed?relayNames[latest.testedSender]+' 测试失败。'+(results[latest.result]||'请核对发信设置')+'。原通道保持不变。':
   c.trial?(c.trial.status==='unknown'?'投递结果待确认，请先检查收件箱。':
    c.trial.status==='accepted'?'发信服务已接收测试邮件，确认前仍使用原通道。':'测试已排队，确认前仍使用原通道。'):'';
  $('pendingAddress').textContent=c.pendingTo?'待验证收件邮箱 · '+c.pendingTo+'。验证前不接收工单和附件。':'';
  show('testMail',!c.trial);
  $('testMail').disabled=!c.configured||editing||!alive||c.jobs.some(j=>j.kind==='test'&&['sending','pending'].includes(j.status));
  $('testMail').textContent=c.pendingTo?'向新邮箱发送验证邮件':c.verified?'再发一封验证邮件':'发送一封验证邮件';
  $('verifyTip').textContent=c.pendingTo?'只向新地址发送确认码。验证通过后加入提醒，原收件人保持不变。':c.verified?'收件地址已验证。若需要检查投递，可重新发送。':c.awaiting?'请到收件邮箱查看并填写确认码。收不到时请看下方投递记录。':'保存后需要你主动发送一次验证邮件。每分钟最多一封。';
  if(c.trial)$('verifyTip').textContent='正在验证 '+relayNames[c.trial.kind]+' 发信。请填写 '+c.trial.verifyTo+' 收到的确认码，提交后切换。';
  $('verifyForm').querySelector('button').textContent=c.trial?'确认并切换':'确认收件';
  show('verifyForm',c.awaiting&&!editing);
  const two=!c.trial&&!c.pendingTo&&c.to.includes(',');
  show('bothRow',two);$('both').required=!!c.awaiting&&two;
  $('toggleMail').disabled=!c.verified||editing;
  $('toggleMail').textContent=c.enabled?'暂停提醒':'启用新咨询提醒';
  $('toggleMail').className=c.enabled?'':'primary';
  $('switchHelp').textContent=c.enabled?'当前已开启。暂停后仍可在站内处理所有咨询。':'通过验证后需要单独启用。启用前的旧咨询不会补发。';
  $('jobs').replaceChildren();
  if(!c.jobs.length)$('jobs').append(el('p','还没有提醒记录。'));
  for(const job of c.jobs){
   const row=el('div','','job');
   row.append(el('strong',job.testedSender?relayNames[job.testedSender]+' 测试':kinds[job.kind]||'工单提醒'));ticketLink(row,job.number,job.at);
   let detail=(job.result==='auth_hold'?'暂缓发送':status[job.status])+(results[job.result]?' · '+results[job.result]:'');
   if(job.result==='auth_hold')detail+='，截至 '+fmt(job.due);else if(job.status==='retry'||job.status==='pending'&&job.due>Date.now())detail+=' · '+fmt(job.due);
   row.append(el('span',detail,['unknown','retry','failed'].includes(job.status)?'bad':''));
   if(c.enabled&&alive&&job.retryable&&job.at>Date.now()-86400000&&job.checked<=Date.now()-120000){
    const again=el('button','重试发信','mailJump');again.type='button';
    again.onclick=()=>{if(confirm('仅对这次登录被拒、尚未投递的工单提醒重试。将向当前接待邮箱发送工单详情和本次附件，确定继续吗？'))mail({action:'retryAuth',id:job.id,confirmed:true},'已提交重试，请查看投递记录。')};
    row.append(again);
   }
   $('jobs').append(row)
  }
 }
 let emailLoading=false,emailAttempt=0;
 function mailSummary(){
  if(!superUser()||emailLoading||which!=='settings'&&Date.now()-emailAttempt<26000)return;
  const account=me;
  emailLoading=true;emailAttempt=Date.now();
  api('mail').then(settings=>{
   if(!ok||me!==account)return;
   config=settings;renderSettings()
  }).catch(e=>{
   if(!ok||me!==account)return;
   $('mailState').textContent='邮箱设置暂不可用，站内工单可继续接待。';
   show('notice',which==='threads');if(which==='settings')flash(e.message)
  }).finally(()=>{emailLoading=false;if(ok&&!emailAttempt)mailSummary()})
 }
 async function load(manual=false){
  if(!ok||busy)return;
  if(manual)emailAttempt=0;
  if(refreshing){if(!emailAttempt)mailSummary();return}
  refreshing=true;const rev=serial;
  try{
   mailSummary();
   let more=true,latest,newCursor=cursor,gen=feedId,map=new Map(items.map(i=>[i.id,i]));
   while(more){
    latest=await api('list?since='+newCursor+'&generation='+encodeURIComponent(gen));
    if(rev!==serial||!ok)return;
    if(latest.reset)map.clear();
    for(const row of latest.items)map.set(row.id,row);
    newCursor=latest.since;gen=latest.generation;more=latest.more
   }
   cursor=newCursor;feedId=gen;items=[...map.values()];
   bench.setChannels(latest.channels);
   bench.setCardStock(latest.cardStock);
   bench.setMailHold(latest.outlookHoldUntil);
   checkChanges(items);renderList();
   if(which!=='mailAudit')$('heartbeat').textContent='待接手 '+$('waitingCount').textContent+' · 待我回复 '+$('mineCount').textContent+' · '+fmt(Date.now()).split(' ').at(-1)+' 已同步';
   if(fromLink){const code=fromLink;fromLink=null;jumpTo(code);return}
   if(current?.booking?.state==='confirmed')$('bookComplete').disabled=current.booking.starts>Date.now();
   const t=map.get(chosen);
   if(manual)flash();
   if(chosen&&!t){
    // An expired case must not silently clear a draft or redirect it to another customer.
    if($('reply').value||upload.count){$('sendReply').disabled=true;flash('工单已不可用。请先保留或清空未发草稿。')}
    else{show('conversation',false);show('empty',true);bench.detached();current=null;chosen=''}
   }else if(!document.hidden&&which==='threads'&&t&&!busy&&(t.revision!==current?.version||t.privateRev!==current?.privateRev||t.seen!==current?.seen||current?.uu?.expires<=Date.now()||manual)){
    const j=await api('read',{id:t.id});
    if(ok&&serial===rev&&chosen===j.thread.id)renderThread(j.thread)
   }
  }catch(e){if(ok&&which!=='mailAudit'){$('heartbeat').textContent='同步中断，正在重试';if(manual)flash(e.message)}}
  finally{refreshing=false}
 }
 async function guarded(fn){
  if(busy)return;busy=true;serial++;flash();
  try{await fn()}
  catch(e){if(ok)flash(e.message);else $('signError').textContent=e.message}
  finally{busy=false;if(ok)load()}
 }
 function enter(session){
  if(session.mustChange){
   resetSession();
   show('loginForm',false);show('initialForm',true);
   $('initialName').value=session.name;
   $('initialHint').textContent=session.name+'，首次登录请设置自己的密码。成功后即可查看工单和预约。';
   $('initialNext').focus();return
  }
  if(!session.authenticated||!session.user){resetSession();return}
  me=session.user;preview=!!session.preview;
  ok=true;show('sign',false);show('app',true);show('nav',true);$('signError').textContent='';
  $('loginForm').reset();$('initialForm').reset();
  show('cashSettings',superUser());show('poolSettings',superUser());show('outlookPoolSettings',superUser());show('mailTab',superUser());show('accountTab',!preview);show('membersCard',superUser()&&!preview);
  $('accountName').textContent=me.name;$('passwordName').value=me.name;
  $('accountRole').textContent=superUser()?'超级管理员':'管理员';
  $('accountEmail').textContent='绑定邮箱 · '+me.email;
  if(!openSender()) {landing='';selectTab(location.hash==='#calendar'?'calendar':location.hash==='#outlook-audit'&&superUser()?'mailAudit':'threads');load()}
 }
 function password(next,repeat){
  const value=$(next).value;
  if(value!==$(repeat).value)throw Error('两次输入的新密码不一致。');
  return value
 }
 $('loginForm').onsubmit=e=>{
  e.preventDefault();$('signError').textContent='';
  guarded(async()=>{
   try{enter(await api('login',{username:$('username').value,secret:$('secret').value}))}
   finally{$('secret').value=''}
  })
 };
 $('initialForm').onsubmit=e=>{
  e.preventDefault();$('signError').textContent='';
  guarded(async()=>{enter(await api('password',{next:password('initialNext','initialRepeat')}))})
 };
 $('logout').onclick=$('initialExit').onclick=()=>guarded(async()=>{
  if(ok)await bench.save().catch(()=>{});
  await api('logout',{});resetSession()
 });
 $('passwordForm').onsubmit=e=>{
  e.preventDefault();guarded(async()=>{
   const next=password('passwordNext','passwordRepeat');
   await api('password',{current:$('passwordOld').value,next});$('passwordForm').reset();
   flash('密码已更新。其他设备需要重新登录。',true)
  })
 };
 function drawMembers(data){
  $('memberList').replaceChildren();
  for(const u of data.items){
   const row=el('article',''),label=el('div','','accountIdentity');
   label.append(el('b',u.name),el('span',u.role==='super'?'超级管理员':'管理员'));
   row.append(label,el('p',u.email),el('p',!u.enabled?'已停用':u.mustChange?'待首次登录':'已启用'));
   if(u.role==='admin'){
    const btn=el('button',u.enabled?'停用账号':'启用账号');btn.type='button';
    btn.onclick=()=>{
     memberAction={name:u.name,enabled:!u.enabled};$('memberConfirm').reset();
     $('memberAction').textContent='确认'+(u.enabled?'停用':'启用')+' '+u.name+(u.enabled?'？该账号将立即退出。':'？');
     show('memberConfirm',true);$('memberPassword').focus()
    };
    row.append(btn)
   }
   $('memberList').append(row)
  }
 }
 $('accountTab').onclick=()=>guarded(async()=>{
  selectTab('profile');
  if(superUser()){
   const data=await api('accounts');if(ok&&which==='profile')drawMembers(data)
  }
 });
 $('memberCancel').onclick=()=>{memberAction=null;show('memberConfirm',false);$('memberConfirm').reset()};
 $('memberConfirm').onsubmit=e=>{
  e.preventDefault();if(!memberAction)return;
  guarded(async()=>{
   const result=await api('accounts',{...memberAction,current:$('memberPassword').value});
   $('memberCancel').click();drawMembers(result);flash('账号状态已更新。',true)
  })
 };
 $('filter').onchange=resetPage;$('searchTicket').oninput=resetPage;
 $('reviewQueue').onclick=()=>{resetReport();$('searchTicket').value='';$('filter').value='mailReview';resetPage()};
 $('calendarTab').onclick=()=>{selectTab('calendar');load()};
 $('inboxTab').onclick=()=>{selectTab('threads');load()};
 $('outlookPoolSettings').onclick=()=>selectTab('mailAudit');
 $('mailTab').onclick=$('goSettings').onclick=()=>{selectTab('settings');load()};
 $('refresh').onclick=()=>which==='mailAudit'?mailAdmin.refresh():load(true);
 async function selectThread(selector){
  const d=await api('read',selector);
  if(d.thread.id!==chosen)clearDraft();
  renderThread(d.thread);
  if(innerWidth<=880)$('focus').scrollIntoView({block:'start'})
 }
 $('items').onclick=e=>{
  const id=e.target.closest('button[data-thread]')?.dataset.thread;if(!id)return;
  guarded(async()=>{if(await bench.beforeSwitch(id))await selectThread({id})})
 };
 function act(action){
  if(!current||busy)return;
  if(action==='reply'&&(!bench.canReply(current)||bench.stale()))return flash('请先核对草稿、接待人和新消息。');
  if(action==='reply'&&!$('reply').value.trim()&&!upload.count)return flash('请填写回复，或选择图片和文件。');
  if(action==='close'&&($('reply').value.trim()||upload.count))return flash('还有未发送的回复，请先发送或清空草稿。');
  const autoClaim=action==='reply'&&!current.assignee;
  const data={id:current.id,version:current.version,action,...action==='reply'?{text:$('reply').value.trim()}:{}};
  guarded(async()=>{
   let d;
   $('take').disabled=true;
   try{
    if(action==='reply')data.draftRev=await bench.sending();
    const k=JSON.stringify(data)+upload.version;if(k!==skey){skey=k;request=crypto.randomUUID()}
    d=await api('act',{...data,request},action==='reply'&&!!upload.count)
   }finally{
    $('take').disabled=false;
    if(action==='reply')bench.afterSend(!!d)
   }
   if(action==='reply')clearDraft();
   renderThread(d.thread,action==='claim');flash(action==='reply'?(autoClaim?'已接手并发送站内回复。':'已发送站内回复。'):action==='claim'?'已由你接手。':'咨询已结束。',true)
  })
 }
 $('take').onclick=()=>act('claim');$('sendReply').onclick=()=>act('reply');$('closeCase').onclick=()=>{if(confirm('确认结束工单？有效收款卡将撤回，访客仍可在保留期内查阅和重开。'))act('close')};
 function mail(data,msg,then){
  guarded(async()=>{
   config=await api('mail',data);then?.();renderSettings();flash(msg,true);
   if(data.action==='senderTest'){ $('verifyCard').scrollIntoView({block:'start'});$('proof').focus({preventScroll:true}) }
   else $('flash').scrollIntoView({block:'nearest'})
  })
 }
 $('relayForm').onsubmit=e=>{
  e.preventDefault();if(!confirm('只向 '+(me.email||config.activeTo.split(',')[0])+' 发送一封通道验证邮件，继续吗？'))return;
  const kind=$('senderKind').value;
  const data={action:'senderTest',kind,auth:$('senderAuth').value.trim(),confirmed:true};
  if(kind!=='netease')data.from=$('senderAddress').value.trim();
  if(kind==='brevo')data.user=$('senderLogin').value.trim();
  $('senderAuth').value='';
  mail(data,'通道测试已排队。请确认收件后再切换。',()=>{$('relayTools').open=false;$('verifyForm').reset()})
 };
 $('inboxProbe').onclick=()=>{
  if(confirm('给 support@waaogg.cn 发一封无工单内容的测试信？网站收到并验证后，会自动将工单回信切换到 Brevo。'))mail({action:'inboxProbe',confirmed:true},'已发起收信测试，结果会自动更新。')
 };
 $('stopInbox').onclick=()=>{
  if(confirm('恢复使用 163 收取后续工单回信？发信服务不变。'))mail({action:'inboxStop',confirmed:true},'已恢复 163 收信，请检查收信状态。')
 };
 $('restoreSender').onclick=()=>{
  if(confirm('恢复原先的 163 发件设置？当前独立发信凭据将被移除。'))mail({action:'restoreSender',confirmed:true},'已恢复原 163 发件设置。')
 };
 $('configForm').onsubmit=e=>{
  e.preventDefault();if(editing&&!confirm('更换后会暂停原有发送配置，需验证新收件地址。确认保存吗？'))return;
  mail({action:'save',from:$('from').value.trim(),to:$('to').value.trim(),provider:$('provider').value,host:$('relayHost').value.trim(),port:Number($('relayPort').value),user:$('relayUser').value.trim(),auth:$('auth').value},'配置已保存，没有发出邮件。',()=>{editing=false;initialized=false;$('configForm').reset();$('verifyForm').reset()})
 };
 $('editMail').onclick=()=>{editing=true;$('provider').value=config.provider;$('relayHost').value=config.host;$('relayPort').value=config.port;$('relayUser').value=config.user;$('from').value=config.from;$('to').value=config.to;$('auth').value='';renderSettings()};
 $('cancelEdit').onclick=()=>{editing=false;$('configForm').reset();renderSettings()};
 $('clearMail').onclick=()=>{if(confirm('清除服务器保存的发件授权和收件地址？未发送的新提醒将停止，已交给邮件服务的邮件无法撤回。'))mail({action:'clear',confirmed:true},'已清除邮箱设置。',()=>{initialized=false;$('configForm').reset();$('verifyForm').reset()})};
 $('testMail').onclick=()=>{if(confirm('只向 '+(config.pendingTo||config.to)+' 发送一封验证邮件，继续吗？'))mail({action:'test',confirmed:true},'已加入发信队列。请查看投递状态，收到邮件后再确认。',()=>$('verifyForm').reset())};
 $('verifyForm').onsubmit=e=>{e.preventDefault();mail({action:'verify',code:$('proof').value,both:$('both').checked,sender:!!config.trial},config.trial?'新发信通道已启用。':'收件验证成功。',()=>$('verifyForm').reset())};
 $('toggleMail').onclick=()=>{
  const yes=config.enabled;
  if(confirm(yes?'暂停后不再发出新的提醒，正在投递的邮件可能仍会收到。继续暂停吗？':'将给 '+(config.activeTo||config.to)+' 发新咨询提醒，不补发旧记录。确认启用吗？'))mail({action:yes?'pause':'enable',confirmed:true},yes?'已暂停提醒。':'新咨询邮箱提醒已开启。')
 };
 api('session').then(enter).catch(e=>{resetSession();$('signError').textContent=e.message});
 setInterval(()=>{if(!document.hidden)load();else backgroundAlerts()},4500);
 document.addEventListener('visibilitychange',()=>{if(!document.hidden)load()});
 window.addEventListener('pageshow',e=>{if(e.persisted)location.reload()});
})();
