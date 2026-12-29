/* Ticket-only interaction layer. No secrets, files or drafts in browser storage. */
'use strict';
window.createWorkbench=function createWorkbench({$,show,el,api,guarded,renderThread,flash,fmt,upload,getUser,getThread,isBusy,preview}){
 const dialog=$('workDialog'),body=$('workBody'),box=$('reply');
 const retained=new Map();
 let privacyTimer=null;
 let draft=null,ticket=null,channels=[],generation=0,previousUrl='',activeTask=false,stage='',mode='reply';
 const supervisor=()=>getUser()?.role==='super';
 const mine=t=>t&&t.assignee===getUser()?.name;
 const writeable=t=>t&&t.status!=='closed'&&(!t.assignee||mine(t));
 const activeCard=t=>t?.messages.find(m=>m.card?.active)?.card;
 const fmtAgo=at=>{const mins=Math.max(0,Math.floor((Date.now()-at)/60000));return mins<1?'刚刚':mins<60?mins+' 分钟':mins<1440?Math.floor(mins/60)+' 小时':Math.floor(mins/1440)+' 天'};
 function overdue(t){
  if(!t.waiting||t.status==='closed'||t.status==='replied')return false;
  const threshold=!t.assignee&&t.status==='urgent'?3:t.assignee&&t.claimedAt&&t.waiting<=t.claimedAt?2:5;
  return Date.now()-Math.max(t.waiting,t.assignee?t.claimedAt||0:0)>=threshold*60000
 }
 const label=t=>t.status==='closed'&&!t.assignee?'已归档':t.assignee?(mine(t)?'我接待':t.assignee+' 接待'):'待接手';
 const labelWait=t=>{
  if(!t.waiting||t.status==='closed'||t.status==='replied')return '';
  const age=fmtAgo(t.waiting);
  return (t.status==='urgent'?'优先 · ':overdue(t)?'超时 · ':age==='刚刚'?'':'已等 ')+age
 };
 const button=(txt,fn,cls='')=>{const b=el('button',txt,cls);b.type='button';b.onclick=fn;return b};
 function cleanupURL(){if(previousUrl)URL.revokeObjectURL(previousUrl);previousUrl=''}
 function close(){
  clearTimeout(privacyTimer);
  generation++;stage='';if(dialog.open)dialog.close();
  body.replaceChildren();cleanupURL();warn('');activeTask=false
 }
 function warn(msg){$('workError').textContent=msg;show('workError',!!msg)}
 function pop(title,type){
  generation++;stage=type;body.replaceChildren();cleanupURL();warn('');$('workTitle').textContent=title;
  if(!dialog.open)dialog.showModal();
  dialog.scrollTop=0;return generation
 }
 $('workClose').onclick=close;
 dialog.oncancel=e=>{e.preventDefault();close()};
 dialog.addEventListener('click',ev=>{if(ev.target===dialog&&ev.clientX!==0){
  const r=dialog.getBoundingClientRect();
  if(ev.clientX<r.left||ev.clientX>r.right||ev.clientY<r.top||ev.clientY>r.bottom)close()
 }});
 function reset(){
  mailHold=0;
  close();for(const d of retained.values())clearTimeout(d.timer);
  retained.clear();draft=null;ticket=null;channels=[];box.disabled=false;
  $('serviceArt').removeAttribute('src');$('serviceName').textContent='';
  for(const n of ['customerName','orderItems','reviewMail','privateTrail','cashPanel','quickReplies','draftState','draftWarning'])$(n).replaceChildren();
  show('draftAlert',false);show('customerPanel',false);$('threads').classList.remove('hasCase');
  show('cashSettings',false);show('poolSettings',false);show('outlookPoolSettings',false);drawDispatch(null)
 }
 function identity(t){return getUser().name+'/'+t.id+'/'+t.cycle}
 function draftFor(t){
  const k=identity(t),remote=t.draft;
  let d=retained.get(k);
  if(!d){
   d={key:k,id:t.id,cycle:t.cycle,text:remote.text,basis:remote.text?remote.basis:t.version,rev:remote.draftRev,dirty:false,conflict:null};
   retained.set(k,d)
  }else if(!d.saving&&remote.draftRev!==d.rev){
   if(d.dirty||d.text&&d.text!==remote.text)d.conflict=remote;
   else {d.rev=remote.draftRev;d.text=remote.text;d.basis=remote.text?remote.basis:t.version;d.conflict=null}
  }
  return d
 }
 function stale(){
  return !!draft&&(!!draft.conflict||!!(draft.text||upload.count)&&ticket&&draft.basis!==ticket.version)
 }
 function paintDraft(){
  if(!draft||!ticket)return;
  const conflict=!!draft.conflict,changed=stale(),ok=writeable(ticket),locked=!ok||!!draft.sending;
  box.disabled=locked;upload.lock(locked);
  $('sendReply').disabled=locked||changed;
  $('counter').textContent=box.value.length+' / 1200';
  for(const id of ['assistReply','chooseReply'])$(id).disabled=locked;
  for(const b of $('quickReplies').querySelectorAll('button'))b.disabled=locked;
  $('closeCase').disabled=!mine(ticket)||ticket.status!=='replied';
  $('draftWarning').textContent=conflict?'另一页面保存了新稿。请先对比再选用。':'对话或状态有更新，请先核对草稿。';
  show('draftAlert',changed&&ok);show('useOther',conflict);show('confirmDraft',!conflict);
  box.placeholder=ok?(innerWidth<=600?'写下回复，或用 AI 帮我回':'写下回复，或用 AI 帮我回。Ctrl + Enter 发送'):'由 '+ticket.assignee+' 接待，可留内部备注';
  $('draftState').textContent=!ok?'同事接待中':draft.problem?'未能保存':draft.saving?'保存中…':draft.dirty?'待保存':draft.text?'草稿已保存':'客户可见';
  $('draftState').title=draft.problem||'按账号保存文字草稿 24 小时。附件需重新选择。';
  $('draftState').classList.toggle('workError',!!draft.problem);
  $('take').disabled=false
 }
 function changed(){
  if(!draft)return;
  if(!draft.text&&!upload.count||!box.value&&!upload.count)draft.basis=ticket.version;
  draft.text=box.value;draft.dirty=true;draft.problem='';
  const d=draft;clearTimeout(d.timer);d.timer=setTimeout(()=>save(d,false),880);paintDraft()
 }
 async function save(d,strict=true){
  if(!d)return;
  clearTimeout(d.timer);
  if(d.saving){await d.saving;if(!d.dirty)return}
  if(d.conflict){if(strict)throw Error('请先核对另一页面的草稿。');return}
  if(!d.dirty||!getUser()||retained.get(d.key)!==d)return;
  const text=d.text,basis=d.basis;
  const input={action:'draft',id:d.id,cycle:d.cycle,basis,draftRev:d.rev,text};
  d.saving=api('act',input).then(r=>{
   d.rev=r.draftRev;d.problem='';d.dirty=d.text!==text||d.basis!==basis
  }).catch(async e=>{
   d.problem=e.message;
   if(e.message.includes('其他页面')&&getUser()){
    try{const r=await api('read',{id:d.id,mark:false});d.conflict=r.thread.draft}catch{}
   }
  }).finally(()=>{d.saving=null;if(draft===d)paintDraft()});
  paintDraft();await d.saving;
  if(strict&&d.problem)throw Error('草稿未保存。'+d.problem);
  if(strict&&d.dirty)return save(d,true)
 }
 function checkFiles(){
  if(draft&&!draft.text&&!upload.count)draft.basis=ticket.version;
  paintDraft()
 }
 async function beforeSwitch(id){
  if(!ticket||ticket.id===id)return true;
  if(upload.count&&!confirm('切换后需重新选择未发送的附件。文字草稿会保留，继续吗？'))return false;
  if(draft?.dirty||draft?.saving)await save(draft,true);
  return true
 }
 async function sending(){
  if(!writeable(ticket)||stale())throw Error('请先核对最新对话和接待人。');
  const d=draft;d.sending=true;clearTimeout(d.timer);paintDraft();
  if(d.saving)await d.saving;
  if(d.conflict||d!==draft||stale())throw Error('草稿版本有变化，请先核对。');
  return d.rev
 }
 function afterSend(ok){
  if(!draft)return;
  draft.sending=false;
  if(ok){clearTimeout(draft.timer);retained.delete(draft.key);draft=null}
  else{paintDraft();if(draft.dirty)save(draft,false)}
 }
 function use(text){
  if(!writeable(ticket)||!draft||box.disabled)return;
  const next=box.value.trimEnd()+(box.value.trim()?'\n':'')+text;
  if(next.length>1200||new TextEncoder().encode(next).length>3600){
   const msg='加入后会超过字数上限，请先精简草稿。';
   if(dialog.open)warn(msg);else flash(msg);return
  }
  if(dialog.open)close();box.value=next;changed();box.focus();box.setSelectionRange(next.length,next.length)
 }
 box.oninput=changed;
 box.onkeydown=e=>{if(e.key==='Enter'&&(e.ctrlKey||e.metaKey)&&!e.isComposing){e.preventDefault();$('sendReply').click()}};
 $('confirmDraft').onclick=()=>{if(!draft||draft.conflict)return;draft.basis=ticket.version;changed();box.focus()};
 $('useOther').onclick=()=>{
  const r=draft?.conflict;if(!r)return;
  pop('核对两份草稿','draft');
  const choose=other=>{
   draft.rev=r.draftRev;draft.conflict=null;
   if(other){box.value=r.text;draft.basis=r.basis}
   close();changed()
  };
  body.append(el('b','当前草稿'),el('p',draft.text||'空','previewText'),el('b','另一页面的草稿'),el('p',r.text||'空','previewText'));
  const row=el('div','','workButtons');
  row.append(button('保留当前草稿',()=>choose(false)),button('使用另一份',()=>choose(true),'primary'));body.append(row)
 };
 window.addEventListener('beforeunload',e=>{if(draft?.dirty||draft?.saving||upload.count){e.preventDefault();e.returnValue=''}});
 document.addEventListener('visibilitychange',()=>{if(document.hidden&&draft?.dirty)save(draft,false)});
 function fastReplies(t){
  const list=$('quickReplies'),selection=t.templates.filter(x=>x.enabled).slice(0,3);
  const confirmed=t.templates.find(x=>x.id==='R14');
  if(confirmed.enabled&&!selection.includes(confirmed))selection[2]=confirmed;
  list.replaceChildren();
  for(const s of selection){
   const b=button(s.title,()=>use(s.text),'chip');b.title=s.text;b.dataset.quick=s.text;
   if(s.id==='R14')b.id='confirmedReply';
   list.append(b)
  }
  if(!confirmed.enabled){const b=button('',null);b.hidden=true;b.id='confirmedReply';list.append(b)}
 }
 function quick(){
  pop('快捷回复 · '+ticket.templates.length+' 条','templates');
  const find=document.createElement('input'),groups=el('div','','workChips'),list=el('div','','templateList');
  find.type='search';find.placeholder='搜索，如截图、时段、付款';find.setAttribute('aria-label','搜索快捷回复');
  let group='全部';
  function draw(){
   const q=find.value.trim().toLowerCase();list.replaceChildren();
   for(const b of groups.children)b.setAttribute('aria-pressed',String(b.textContent===group));
   for(const s of ticket.templates){
    if(group!=='全部'&&group!==s.group||![s.title,s.group,s.when,s.text].join(' ').toLowerCase().includes(q))continue;
    const b=button('',()=>use(s.text));b.disabled=!s.enabled;b.dataset.template=s.id;
    b.append(el('b',s.title),el('small',s.enabled?s.group:'需满足 · '+s.when),el('span',s.text));
    list.append(b)
   }
   if(!list.children.length)list.append(el('p','没有匹配的话术，试试其他关键词。','workMuted'))
  }
  for(const g of ['全部','接待','售前','安装','预约','收款','售后'])groups.append(button(g,()=>{group=g;draw()}));
  find.oninput=draw;body.append(find,groups,list);draw();find.focus()
 }
 $('chooseReply').onclick=quick;
 async function assist(next='reply'){
  const t=ticket;if(!writeable(t))return;
  mode=next;
  const turn=pop('AI 帮我回','assist');
  const kinds=el('div','','workChips'),result=el('div','正在整理对话和服务资料…','previewText');
  const note=el('p',t.aiAllowed?'本单已授权。读取对话、客户资料、预约和附件可读文字。':'本单未开启原文阅读。仅使用服务、预约状态和概括的话题。','workMuted');
  const foot=el('div','','workButtons');
  const accept=button('加入草稿',()=>use(result.textContent),'primary');
  accept.id='adoptReply';accept.disabled=true;result.id='suggestion';result.setAttribute('role','status');
  for(const [key,label] of Object.entries({reply:'建议回复',warm:'更亲切',ask:'追问要点',brief:'更简短'})){
   const b=button(label,()=>assist(key));b.dataset.mode=key;b.setAttribute('aria-pressed',String(key===mode));b.disabled=true;kinds.append(b)
  }
  const origin=el('p','','workMuted');
  foot.append(button('选用预设',quick),button('重新生成',()=>assist(mode)),accept);foot.children[1].disabled=true;
  body.append(note,kinds,result,origin,el('p','仅供客服参考。核实费用、预约等事实后手动发送。','workMuted'),foot);
  try{
   const r=await api('assist',{id:t.id,version:t.version,privateRev:t.privateRev,mode});
   if(turn!==generation)return;
   if(ticket.id!==t.id||ticket.version!==r.version||ticket.privateRev!==t.privateRev)throw Error('对话已更新，请重新生成。');
   result.textContent=r.text;accept.disabled=false;
   const info=r.info;
   const hints={busy:'请求较多',review:'需要人工核对',timeout:'模型超时',disabled:'模型未启用',unavailable:'模型暂不可用'};
   const scope=info.consent?info.messages+' 条对话'+(info.files?' · 附件提取 '+info.read+'/'+info.files:'')+(info.truncated?' · 部分为摘录':''):'概括模式';
   origin.textContent=r.source==='model'?'AI 生成 · '+scope:'本地预设 · '+(hints[r.reason]||'请核对');
   if(r.source==='local'){
    const fallback=el('div','','workChips');
    for(const s of t.templates.filter(x=>x.enabled&&x.text!==r.text).slice(0,3))fallback.append(button(s.title,()=>use(s.text)));
    body.append(fallback)
   }
  }catch(e){if(turn===generation){result.textContent='未取得可用建议。可直接使用快捷回复。';warn(e.message)}}
  finally{if(turn===generation){for(const b of kinds.children)b.disabled=false;foot.children[1].disabled=false}}
 }
 $('assistReply').onclick=()=>assist();
 function mutate(t,data,message){
  if(isBusy()||t.id!==ticket?.id||t.version!==ticket.version)return;
  const input={...data,id:t.id,version:t.version,request:crypto.randomUUID()};
  return guarded(async()=>{
   const from=dialog.open?generation:0;
   try{
    const {thread}=await api('act',input);
    if(ticket?.id!==t.id)return;
    if(from&&generation===from)close();
    renderThread(thread);flash(message,true)
   }catch(e){if(from&&generation===from)warn(e.message);else throw e}
  })
 }
 function openNote(transfer=false){
  const t=ticket;if(!t||t.status==='closed')return;
  const taking=transfer&&!mine(t);
  pop(!transfer?'内部备注':taking?'接管工单':'交接工单','note');
  const input=document.createElement('textarea'),select=document.createElement('select');
  input.id='privateText';input.rows=4;input.maxLength=transfer?280:1200;
  input.placeholder=transfer?'请说明交接原因和下一步安排':'写给同事的提醒，客户看不到。';
  input.setAttribute('aria-label',transfer?'交接原因':'内部备注');
  if(transfer&&!taking){
   select.id='toStaff';select.setAttribute('aria-label','交给哪位同事');
   for(const n of t.team)if(n!==getUser().name)select.add(new Option(n,n));
   if(!select.options.length){body.append(el('p','没有其他已完成首次登录的接待账号。'));return}
   body.append(el('b','交给'),select)
  }
  const confirm=button(!transfer?'保存备注':taking?'确认接管':'确认转交',()=>{
   if(!input.value.trim())return warn(transfer?'请填写交接原因。':'请填写内部备注。');
   if(!transfer)mutate(t,{action:'note',text:input.value.trim()},'备注已保存，仅接待人员可见。');
   else mutate(t,{action:taking?'takeover':'transfer',to:select.value,reason:input.value.trim()},taking?'已由你接管。':'已交给 '+select.value+'。')
  },'primary');confirm.id='confirmPrivate';
  const footer=el('div','','workButtons');footer.append(button('取消',close),confirm);
  body.append(el('p',t.code+' · 仅接待人员可见，不会发送给客户或用于 AI 起草。','workMuted'),input,footer);
  input.focus()
 }
 $('addNote').onclick=$('noteHere').onclick=()=>openNote();
 $('handover').onclick=()=>openNote(true);
 const reasons={changed:'审核时工单再次变化',review:'自动复核未通过，请检查原文和当前工单',private:'存在敏感字段，需要手动核对',unavailable:'AI 暂时不可用',limit:'邮件过长或识别次数已用完',other:'另一位客服已经回复',newer:'客户有更新的留言',owner:'接待人或分工已变化'};
 $('reviewMail').onclick=()=>{
  const t=ticket;if(!t?.reviews?.length)return;
  pop('回信异常','review');
  body.append(el('p','以下内容尚未发给客户。请对照原邮件，移除签名和引用。附件请在邮箱核对后另行上传。','workMuted'));
  for(const r of t.reviews){
   const row=el('div','','mailCheck'),actions=el('div','','workButtons');
   row.append(el('b',reasons[r.reason]||'需要核对'),el('p',fmt(r.at)+' · '+r.actor,'workMuted'));
   if(r.text)row.append(el('p',r.text,'previewText'));
   if(writeable(t)){
    actions.append(button('标为已核对',()=>mutate(t,{action:'resolveMail',event:r.event},'已标记为核对完成。')));
    if(r.text)actions.append(button('填入草稿',()=>use(r.text),'primary'))
   }
   row.append(actions);body.append(row)
  }
 };
 function privateValue(label,value,scope,id){
  const line=el('div','','privateValue'),code=el('code',value);
  code.tabIndex=0;code.id=id;
  const copy=button('复制',()=>copyText(value,copy,scope));
  copy.setAttribute('aria-label','复制'+label);copy.id=id+'Copy';
  line.append(el('span',label),code,copy);
  return line
 }
 async function copyText(value,btn,scope){
  if(scope!==generation||!dialog.open)return;
  try{await navigator.clipboard.writeText(value);
   if(scope===generation)btn.textContent='已复制'
  }catch{
   if(scope!==generation)return;
   const area=document.createElement('textarea');area.value=value;area.readOnly=true;area.setAttribute('aria-label','手动复制');body.append(area);area.select();
   if(document.execCommand('copy')){area.remove();btn.textContent='已复制'}else warn('请手动复制选中的内容。')
  }
 }
 function hidePrivate(){if(stage==='private')close()}
 window.addEventListener('pagehide',hidePrivate);
 document.addEventListener('visibilitychange',()=>{if(document.hidden)hidePrivate()});
 async function reveal(t,uu){
  if(!mine(t)||isBusy()||t.id!==ticket?.id)return;
  const gen=pop(uu?'UU 远程邀请':'客户联系方式','private');
  body.append(el('p','正在核对访问权限…'));
  try{
   const v=await api('act',{id:t.id,action:uu?'viewUU':'viewContact',ref:uu?t.uu.ref:undefined});
   if(gen!==generation||document.hidden||!mine(ticket)||ticket?.id!==t.id)return;
   if(uu&&(v.expires<=Date.now()||ticket?.uu?.ref!==v.ref)){close();return flash('邀请已更新或过期，请刷新。')}
   privacyTimer=setTimeout(hidePrivate,uu?Math.min(60000,v.expires-Date.now()):60000);
   body.replaceChildren(el('p',[t.nickname,t.code].filter(Boolean).join(' · '),'workMuted'));
   if(!uu){
    body.append(privateValue(v.label,v.value,gen,'contactValue'),el('p','由客户自行填写，尚未核验。仅限本单接待使用，1 分钟后隐藏。','workMuted'));return
   }
   const actions=el('div','','workButtons');
   const link=v.url&&/^https:\/\/uuyc\.163\.com\/invite\/[a-z0-9]{20,80}$/.test(v.url)?v.url:'';
   const message='【网易UU远程】\n设备ID：'+v.device+'\n设备验证码：'+v.code+(link?'\n点击链接可直接发起远程协助：'+link:'');
   body.append(privateValue('设备码',v.device,gen,'uuDevice'),privateValue('连接码',v.code,gen,'uuCode'));
   if(link)body.append(privateValue('邀请链接',link,gen,'uuAddress'));
   const copy=button('复制整段邀请',()=>copyText(message,copy,gen));copy.id='uuCopyAll';actions.append(copy);
   if(link){
    const visit=button('打开 UU 邀请 ↗',()=>{
     if(gen!==generation||v.expires<=Date.now()||ticket?.uu?.ref!==v.ref)return close();
     window.open(link,'_blank','noopener,noreferrer')
    },'primary');
    visit.id='uuVisit';actions.append(visit)
   }
   const stop=button('结束共享',()=>{
    if(confirm('停止在站内展示此次邀请？已开始的连接需在 UU 内断开。'))mutate(ticket,{action:'revokeUU',ref:v.ref},'已停止共享。')
   });stop.id='uuStop';
   actions.append(stop);
   body.append(el('p','设备码对应设备 ID，连接码对应设备验证码。展示 1 分钟，最迟在 '+fmt(v.expires)+' 隐藏。请勿转发，结束后请双方断开 UU 连接。','workMuted'),actions)
  }catch(e){if(gen===generation){body.replaceChildren();warn(e.message)}}
 }
 $('uuButton').onclick=()=>{
  const t=ticket;if(!writeable(t))return;
  if(t.uu?.state==='shared'&&t.uu.expires>Date.now())return reveal(t,true);
  const waiting=t.uu?.state==='requested'&&t.uu.expires>Date.now();
  pop('UU 远程协助','uuAsk');
  body.append(el('p',waiting?'已发送操作引导，等待客户授权。':'客户会收到下载、登录和发送邀请的引导。只有你能查看本次邀请。转交、撤回或 10 分钟后停止展示。'),
   el('p',[t.nickname,t.code,!t.assignee?'发送后由你接手':''].filter(Boolean).join(' · '),'workMuted'));
  const actions=el('div','','workButtons');
  const ask=button(waiting?'取消请求':'请客户发送 UU 邀请',()=>mutate(t,waiting?{action:'revokeUU',ref:t.uu.ref}:{action:'requestUU'},waiting?'已取消请求。':'已向客户发送远程协助引导。'),'primary');
  ask.id='confirmUU';actions.append(button('返回',close),ask);body.append(actions)
 };
 function customer(t){
  const info=$('customerName');info.replaceChildren();
  show('customerName',!!t.nickname||!!t.contact);
  if(t.nickname)info.append(el('b',t.nickname));
  if(t.contact){
   info.append(el('small',t.contact.label+' · '+t.contact.masked));
   if(mine(t)&&t.status!=='closed'){
    const read=button('查看联系方式',()=>reveal(t,false));read.id='viewContact';info.append(read)
   }
  }
  show('reviewMail',!!t.reviews?.length);
  $('reviewMail').textContent=t.reviews?.length?'有 '+t.reviews.length+' 封回信未能自动发布 · 查看':''; 
  const shared=t.uu?.state==='shared'&&t.uu.expires>Date.now(),asked=t.uu?.state==='requested'&&t.uu.expires>Date.now();
  $('uuButton').textContent=shared?'查看 UU 邀请':asked?'等待 UU':'UU 远程';
  $('uuButton').classList.toggle('newShare',shared);
  $('uuButton').disabled=!writeable(t);
  if(stage==='private'&&(!mine(t)||t.status==='closed'||body.querySelector('#uuDevice')&&(!shared||ticket?.uu?.ref!==t.uu.ref)))hidePrivate();
  const orders=$('orderItems');orders.replaceChildren();
  const can=mine(t)&&t.status!=='closed',pending=t.orders?.some(o=>o.state==='open');
  show('orderPanel',can||!!t.orders?.length);
  show('recordOrder',can&&!pending);
  for(const order of t.orders||[]){
   const line=el('div','','serviceOrder');
   line.append(el('b',order.service+' · '+order.price),el('small',order.code+' · '+({open:'已登记',done:'已完成',cancelled:'已取消'})[order.state]+' · '+fmt(order.changed)));
   if(can&&order.state==='open')for(const [action,title] of [['finishOrder','完成订单'],['cancelOrder','取消订单']]){
    line.append(button(title,()=>{if(confirm('确认'+title+' '+order.code+' 并通知客户？此操作仅更新服务记录。'))mutate(t,{action,number:order.number},'订单状态已更新。')}))
   }
   orders.append(line)
  }
 }
 $('recordOrder').onclick=()=>{
  const t=ticket;if(!mine(t)||t.status==='closed')return;
  pop('登记服务订单','order');
  const service=el('input',''),amount=el('input','');
  service.id='orderName';service.maxLength=60;service.value=t.serviceInfo?.label.split(' · ')[0]||'';
  const label=el('label','服务项目');label.htmlFor='orderName';const fee=el('label','约定金额（元，可选）');fee.htmlFor='orderFee';
  amount.id='orderFee';amount.type='text';amount.maxLength=9;amount.inputMode='decimal';amount.placeholder='核实后填写，最多两位小数';
  if(t.delivery)amount.value=t.delivery.product==='outlook-mail'?'5.99':'9.90';
  const actions=el('div','','workButtons');
  const create=button('登记并通知客户',()=>mutate(t,{action:'recordOrder',service:service.value.trim(),amount:amount.value.trim()},'已登记订单并通知客户。'),'primary');
  create.id='saveOrder';
  actions.append(button('取消',close),create);
  body.append(el('p','请核对双方约定的服务内容。登记会发到工单，不触发扣款或确认到账。','workMuted'),label,service,fee,amount,actions)
 };
 function trail(t){
  const root=$('privateTrail');root.replaceChildren();
  const labels={issueCard:'发送单次链接',viewContact:'查看了客户联系方式',recordOrder:'登记订单',finishOrder:'标记服务完成',cancelOrder:'取消订单',mailDone:'核对回信',viewUU:'查看 UU 邀请',requestUU:'请客户共享 UU 邀请',revokeUU:'停止 UU 共享',claim:'已接手',transfer:'转交给',takeover:'接管自',release:'释放已停用账号的工单',note:'备注',sendCode:'发送收款码',revokeCode:'撤回收款码',mailHold:'回信未自动发布',mailAuto:'已自动复核回信'};
  for(const ev of [...t.trail].reverse()){
   const r=el('div','','privateItem');
   r.append(el('small',fmt(ev.at)),el('b',ev.actor+' · '+(labels[ev.kind]||ev.kind)+(ev.target?' '+ev.target:'')));
   if(ev.text)r.append(el('p',ev.text));
   if(ev.kind==='mailHold')r.classList.add('workError');
   root.append(r)
  }
  if(!root.children.length)root.append(el('p','暂时没有接待记录。','workMuted'))
 }
 // Eligibility comes from the structured product on the server, never from the chat or order text.
 let issuing=null,mailHold=0;
 function setMailHold(until){
  if(!Number.isSafeInteger(until)||mailHold===until)return;
  mailHold=until;
  if(ticket?.delivery?.product==='outlook-mail')drawDispatch(ticket)
 }
 function drawDispatch(t){
  const d=t?.delivery,send=$('sendCard');
  show('cardDispatch',!!d);
  if(!d){
   send.disabled=true;$('dispatchTitle').textContent='';$('dispatchHint').textContent='';return
  }
  const pending=issuing===t;
  const reason=d.issued?'本单已发卡。再次购买请新建咨询工单。':
   d.product==='outlook-mail'&&mailHold?(mailHold<0?'暂停状态异常，请联系超级管理员。':'邮箱发卡已暂停至 '+fmt(mailHold)+'。'):
   t.status==='closed'?'工单已结束。':!t.assignee?'请先接手工单，再核实到账。':
   !mine(t)?'仅本单接待人可发卡。':d.blocked||(!(d.available>0)?
    (supervisor()?'暂无库存，请到对应商品卡池导入链接。':'暂无库存，请联系超级管理员补充链接。'):'');
  $('dispatchTitle').textContent=t.serviceInfo?.label||'Codex 接验证码';
  $('dispatchHint').textContent='剩余 '+d.available+' 条 · '+(reason||'核实到账后点击，发送链接并完成订单。');
  send.disabled=pending||!!reason;
  send.textContent=d.issued?'已发卡':pending?'发卡中…':'一键发卡'
 }
 function setCardStock(available,product='codex-otp'){
  if(!ticket?.delivery||(ticket.delivery.product||'codex-otp')!==product||!Number.isSafeInteger(available)||ticket.delivery.available===available)return;
  ticket.delivery.available=available;drawDispatch(ticket)
 }
 $('sendCard').onclick=async()=>{
  if(!ticket?.delivery||isBusy()||$('sendCard').disabled)return;
  issuing=ticket;drawDispatch(ticket);
  try{await mutate(ticket,{action:'issueCard'},'已在本单发送单次链接，服务订单已完成。')}
  finally{issuing=null;drawDispatch(ticket)}
 };
 window.addEventListener('pagehide',()=>{if(stage==='pool')close()});
 async function poolSettings(product='codex-otp'){
  if(!supervisor())return;
  const outlook=product==='outlook-mail';
  const turn=pop(outlook?'Outlook 卡池':'Codex 卡池','pool');
  body.append(el('p','正在读取库存…','workMuted'));
  let stock;
  try{stock=await api('card-pool?product='+encodeURIComponent(product))}
  catch(e){
   if(turn===generation){body.replaceChildren(button('重新读取',()=>poolSettings(product)));warn(e.message)}
   return
  }
  if(turn!==generation||!supervisor())return;
  const summary=el('div','','poolSummary'),available=el('b',''),issued=el('b','');
  for(const [title,total] of [[outlook?'未发库存':'剩余可发',available],['累计已发',issued]]){
   const item=el('div','');item.append(el('span',title),total);summary.append(item)
  }
  function update(data){
   available.textContent=data.available+' 条';issued.textContent=data.issued+' 条';setCardStock(data.available,product)
  }
  update(stock);
  const form=el('form',''),label=el('label',product==='outlook-mail'?'导入邮箱专属链接':'导入单次验证码链接'),links=el('textarea','');
  form.autocomplete='off';label.htmlFor=links.id='poolLinks';
  links.required=true;links.rows=5;links.spellcheck=false;links.autocapitalize='none';links.autocomplete='off';
  links.setAttribute('autocorrect','off');links.setAttribute('aria-describedby','poolHelp');
  links.placeholder='每行粘贴一条 HTTPS 链接';
  const help=el('p','每批最多 100 条，每条最长 2048 个字符。重复链接会自动跳过，入库后不再显示原文。','workMuted');
  help.id='poolHelp';
  const footer=el('div','','workButtons'),total=el('small','待导入 0 条'),submit=button('导入卡池',null,'primary');
  const result=el('p','');result.id='poolResult';result.setAttribute('role','status');
  submit.id='importCards';submit.type='submit';submit.disabled=true;
  footer.append(total,button('关闭',close),submit);
  form.append(label,links,help,footer,result);
  body.replaceChildren(summary,form);
  links.oninput=()=>{
   const count=links.value.split('\n').filter(line=>line.trim()).length;
   total.textContent='待导入 '+count+' 条';submit.disabled=!count||count>100;
   result.textContent='';warn(count>100?'每批最多 100 条，请分批导入。':'')
  };
  form.onsubmit=e=>{
   e.preventDefault();if(!supervisor()||isBusy()||submit.disabled)return;
   guarded(async()=>{
    links.readOnly=true;submit.disabled=true;submit.textContent='导入中…';warn('');
    try{
     const data=await api('act?pool=import',{action:'importCards',links:links.value,product});
     if(turn!==generation)return;
     update(data);links.value='';links.oninput();
     if(outlook)dialog.dispatchEvent(new Event('mail-stock-changed'));
     result.textContent='已导入 '+data.added+' 条，跳过重复链接 '+data.duplicates+' 条。'
    }catch(err){if(turn===generation){warn(err.message);submit.disabled=false}}
    finally{links.readOnly=false;submit.textContent='导入卡池'}
   })
  }
 }
 $('poolSettings').onclick=()=>poolSettings('codex-otp');
 function drawCash(place,t){
  place.replaceChildren();const card=activeCard(t);
  place.append(el('h3','收款码'));
  if(card){
   place.append(el('p',card.method+' · '+card.merchant),el('p','已发到本单，请人工核实到账。','workMuted'));
   if(mine(t)||supervisor())place.append(button('撤回本单收款码',()=>{
    if(confirm('从本工单隐藏收款码？已保存的图片无法收回。请先核对是否有在途付款。'))
     mutate(t,{action:'revokeCode',seq:card.seq},'收款卡已撤回，客户已保存的图片仍可能使用。')
   },'warnAction'));
   return
  }
  if(t.status==='closed'){place.append(el('p','工单已结束。','workMuted'));return}
  const configured=channels.some(c=>c.ready);
  place.append(el('p',!configured?'尚未配置图片，暂不可发送。':!mine(t)?'请由本单接待人发送。':'核实约定金额和收款方后，点击即发。','workMuted'));
  for(const c of channels){
   const b=button(c.ready?'发'+c.label+'收款码':c.label+' · 未配置',()=>{
    if(!mine(t)||!c.ready||isBusy())return;
    mutate(t,{action:'sendCode',channel:c.channel,channelVersion:c.version},c.label+'收款卡已发送，请人工核对到账。')
   },c.ready&&mine(t)?'channelBtn enabled':'channelBtn');
   b.disabled=!c.ready||!mine(t);b.dataset.pay=c.channel;
   if(c.ready)b.append(el('small',c.merchant));
   place.append(b)
  }
  if(supervisor())place.append(button('管理收款码',settings,'linkAction'))
 }
 $('cashMenu').onclick=()=>{
  pop('发送到 '+ticket.code,'cash');
  const content=el('div','','cashPanel');drawCash(content,ticket);body.append(content)
 };
 function setChannels(next){
  if(JSON.stringify(channels)===JSON.stringify(next))return;
  channels=next||[];
  if(ticket)drawCash($('cashPanel'),ticket);
  if(stage==='cash')close()
 }
 function channelView(c){
  const row=el('section','','channelSetting'),head=el('div','','head');
  head.append(el('b',c.label+'收款码'),el('span',c.ready?'已启用':'未配置',c.ready?'readyMark':'workMuted'));row.append(head);
  if(c.ready){
   const img=new Image();img.src='/desk/api/channel?channel='+c.channel+'&v='+encodeURIComponent(c.version);
   img.alt=c.label+'收款码预览';row.append(img,el('p','收款方　'+c.merchant),el('small','更新于 '+fmt(c.updated)))
  }else row.append(el('p','上传并核对后，接待人可在工单内发送。','workMuted'));
  const edit=button(c.ready?'更换图片':'上传图片',()=>configure(c,false));edit.dataset.configure=c.channel;row.append(edit);
  if(c.ready)row.append(button('停用',()=>configure(c,true),'warnAction'));
  return row
 }
 async function settings(){
  if(!supervisor())return;
  const turn=pop('管理收款码','settings');
  body.append(el('p','正在读取渠道…','workMuted'));
  try{
   const r=await api('channels');if(generation!==turn)return;
   setChannels(r.channels);
   body.replaceChildren(el('p','仅使用可用于本站线上业务的商户收款码。更换或停用后，旧工单中的对应图片将失效。客户已保存的图片无法收回。','workMuted'));
   const grid=el('div','','channelGrid');for(const c of channels)grid.append(channelView(c));body.append(grid)
  }catch(e){if(turn===generation)warn(e.message)}
 }
 $('cashSettings').onclick=settings;
 function configure(c,remove){
  const turn=pop((remove?'停用':'设置')+c.label+'收款码','configure');
  const form=document.createElement('form'),name=el('input',''),file=el('input',''),verified=el('input',''),password=el('input','');
  function field(title,input){const l=el('label',title);l.append(input);form.append(l)}
  form.className='cashForm';
  form.append(el('p',remove?'停用会从历史工单隐藏对应图片，请先核对未完成的付款。':'请用手机先核对实际收款方。上传的是商户收款图片，请勿上传客户付款码。','workMuted'));
  if(!remove){
   name.id='merchantName';name.type='text';name.value=c.merchant;name.maxLength=48;name.required=true;name.autocomplete='off';name.placeholder='填写支付界面实际显示的商户名称';
   field('收款方',name);file.id='merchantFile';file.type='file';file.accept='.png,.jpg,.jpeg,.webp';file.required=true;
   field('收款图片 · PNG、JPG、WebP，最大 3 MB',file);
   const img=new Image();img.alt='待保存的图片预览';img.hidden=true;form.append(img);
   file.onchange=()=>{
    img.hidden=true;verified.checked=false;cleanupURL();warn('');
    const f=file.files[0];if(!f)return;
    if(f.size>3*1024*1024||!/\.(png|webp|jpe?g)$/i.test(f.name)){file.value='';return warn('请选择不超过 3 MB 的收款图片。')}
    previousUrl=URL.createObjectURL(f);img.src=previousUrl;img.hidden=false
   };
   verified.id='merchantCheck';verified.type='checkbox';verified.required=true;
   const label=el('label','','checkMerchant');
   label.append(verified,el('span','已核对'+c.label+'商户名称、收款码和线上使用范围。'));form.append(label)
  }
  if(!preview()){
   const login=el('input','');login.type='text';login.hidden=true;login.autocomplete='username';login.value=getUser().name;form.append(login);
   password.type='password';password.id='cashPassword';password.required=true;password.autocomplete='current-password';password.maxLength=128;
   field('输入当前管理员密码确认',password)
  }
  const footer=el('div','','workButtons'),back=button('返回',settings),submit=button(remove?'确认停用':'保存并启用',null,'primary');
  submit.id='saveChannel';submit.type='submit';footer.append(back,submit);form.append(footer);body.append(form);
  form.onsubmit=async e=>{
   e.preventDefault();if(activeTask||!supervisor())return;
   const entry={action:'configureCode',channel:c.channel,channelVersion:c.version,remove,merchant:name.value.trim(),current:password.value,confirmed:verified.checked};
   password.value='';let data=entry;
   if(!remove){data=new FormData();data.append('entry',JSON.stringify(entry));data.append('uploads',file.files[0])}
   submit.disabled=true;activeTask=true;warn('');
   try{
    const r=await api('act',data);if(generation!==turn)return;
    setChannels(r.channels);await settings()
   }catch(e){if(turn===generation)warn(e.message)}
   finally{submit.disabled=false;activeTask=false}
  }
 }
 function render(t,ownClaim=false){
  if(stage==='private'&&(t.id!==ticket?.id||t.uu?.ref!==ticket?.uu?.ref||t.contact?.masked!==ticket?.contact?.masked))hidePrivate();
  if(dialog.open&&['review','uuAsk','order','assist','cash','templates','note','draft'].includes(stage)&&
    (t.id!==ticket?.id||t.version!==ticket.version||t.privateRev!==ticket.privateRev)){
   close();flash('工单有更新，请核对最新内容。')
  }
  const different=t.id!==ticket?.id||t.cycle!==ticket?.cycle;
  ticket=t;channels=t.channels;show('customerPanel',true);$('threads').classList.add('hasCase');
  if(t.status==='closed'){
   if(draft&&draft.id===t.id){clearTimeout(draft.timer);retained.delete(draft.key)}
   draft=null;box.value=''
  }else{
   draft=draftFor(t);
   if(ownClaim&&draft.basis===t.version-1){draft.basis=t.version;if(draft.text){draft.dirty=true;save(draft,false)}}
   if(!draft.text&&!upload.count)draft.basis=t.version;
   if(box.value!==draft.text)box.value=draft.text
  }
  const active=t.status!=='closed';
  show('take',active&&!t.assignee);show('handover',active&&!!t.assignee&&(mine(t)||supervisor()));
  $('handover').textContent=mine(t)?'转交':'接管';
  show('noteHere',active);show('replyArea',active);
  $('meta').textContent+=(active?' · '+label(t):'')+(labelWait(t)?' · '+labelWait(t):'');
  customer(t);fastReplies(t);paintDraft();drawDispatch(t);drawCash($('cashPanel'),t);trail(t);
  show('itemCover',!!t.serviceInfo);
  if(t.serviceInfo){
   $('serviceName').textContent=t.serviceInfo.label;
   const path='/offers/'+t.serviceInfo.art+'-sm.webp';
   if($('serviceArt').getAttribute('src')!==path){$('serviceArt').hidden=false;$('serviceArt').onerror=e=>e.target.hidden=true;$('serviceArt').src=path}
  }
  if(different)$('customerPanel').scrollTop=0
 }
 function detached(){
  ticket=null;draft=null;box.value='';upload.clear();close();show('customerPanel',false);$('threads').classList.remove('hasCase')
 }
 $('toQueue').onclick=()=>$('queueColumn').scrollIntoView({block:'start'});
 $('toDetails').onclick=()=>$('customerPanel').scrollIntoView({block:'start'});
 $('toChat').onclick=()=>$('focus').scrollIntoView({block:'start'});
 return {outlookPool:()=>poolSettings('outlook-mail'),reset,render,beforeSwitch,sending,afterSend,save:()=>save(draft),stale,setChannels,setCardStock,setMailHold,checkFiles,detached,label,labelWait,overdue,
  canAct:mine,canReply:writeable,hasDraft:id=>[...retained.values()].some(d=>d.id===id&&!!d.text)}
};
