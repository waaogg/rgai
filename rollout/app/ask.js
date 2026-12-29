(function customerPane(){
 'use strict';
 if(document.querySelector('#miaSupport'))return;
 const box=document.createElement('dialog');box.id='miaSupport';box.setAttribute('aria-labelledby','msTitle');
 box.innerHTML=`<header><img src="/entry/mark.webp" alt=""><div class="msHeadMeta"><div class="msTitleRow"><h2 id="msTitle">咨询工单</h2><button type="button" id="msCopyCode" hidden>复制单号</button></div><small id="msState">客服将在站内回复</small></div><button aria-label="关闭咨询" id="msClose" type="button">×</button></header>
 <div class="msTabs" role="navigation" aria-label="工单操作"><button type="button" id="msMine">我的工单</button><button type="button" id="msFindNew">找回工单</button><button type="button" id="msAskAI" hidden>返回 AI 对话</button><button type="button" id="msLatest" hidden>新回复 ↓</button><button type="button" id="msUUOpen" hidden>UU 远程</button><button type="button" id="msNew">＋ 新建工单</button></div>
 <section id="msTickets" hidden>
  <div class="msHistoryBar"><select id="msHistoryFilter" aria-label="记录类型"><option value="">全部工单</option><option value="orders">服务订单</option><option value="bookings">预约记录</option><option value="cards">收款卡记录</option></select><button type="button" id="msRestore">换设备找回</button></div>
  <p role="status" id="msHistoryNote" class="msGuide"></p><div id="msRows"></div><button id="msMoreHistory" type="button" hidden>加载更多记录</button>
  <p class="msGuide">凭联系方式和找回码，可找回最后更新在 30 天内的关联工单和订单。</p></section>
 <div id="msBody">
  <div id="msIdentity" hidden><small id="msMasked"></small><button type="button" id="msBackup"></button></div>
  <div id="msOrderList" hidden></div>
  <details id="msBrief" hidden><summary>已填信息 · 点此展开</summary><dl id="msBriefList"></dl></details>
  <details id="msAIInfo" class="msAiOption" hidden><summary id="msAISummary">客服 AI 辅助</summary>
   <p id="msAIDisclosure"></p><button class="msInline" type="button" id="msAIChange"></button></details>
  <details id="msUUPrep" class="msUUHelp" hidden><summary>预约前准备 · 安装并登录网易 UU 远程</summary></details>
  <div id="msLog" aria-live="polite" role="log"></div>
 </div>
 <div id="msPlan" hidden>
  <div class="msPlanHead"><b id="msPlanTitle"></b><span id="msPlanTime"></span></div>
  <div class="msPlanActions"><button type="button" id="msPlanHelp">UU 准备教程</button><button type="button" id="msAccept">就定这个时间</button><button type="button" id="msChange">换个时间</button><button type="button" id="msCancelBook">取消预约</button></div>
 </div>
 <form id="msSend">
  <div id="msFields">
   <p class="msGuide" id="msSource" hidden>已带入最近的问题，可直接修改。仅提交本页内容，AI 回复不会随单发送。</p>
   <label for="msNickname" id="msNicknameRow"><span>称呼 <small>必填</small></span><input id="msNickname" required maxlength="48" autocomplete="off" placeholder="怎么称呼你？昵称即可，最多 24 个字"></label>
   <div id="msContactRow">
    <div class="msContactGroup"><span>联系方式 <small>选填</small></span><select id="msKind" aria-label="联系方式类型"><option value="phone">手机号</option><option value="wechat">微信号</option><option value="qq">QQ 号</option><option value="email">邮箱</option></select><input id="msContact" aria-label="联系方式（选填）" maxlength="150" autocomplete="off" spellcheck="false" placeholder="请输入手机号"></div>
    <p class="msGuide" id="msContactTip">支持手机号、微信号、QQ 号、邮箱，用于联系和换设备找回。</p>
    <div id="msLinkOptions" hidden>
     <p class="msGuide">提交后请保存找回码。换设备后请先点「找回工单」，可找回最后更新在 30 天内的关联工单和订单。只有接待客服可查看联系方式。</p>
     <label><input type="checkbox" id="msIncludeOld">一并关联本设备近 30 天未绑定的工单和订单</label>
    </div>
   </div>
   <details id="msUUFirst" class="msUUHelp" hidden><summary>预约前请先下载安装并登录 UU 远程 · 查看教程</summary></details>
   <label for="msInput" id="msAsk"></label>
   <textarea id="msInput" rows="3" maxlength="1200" aria-label="工单消息" placeholder="比如，已有会员还需要支付哪些费用？"></textarea>
   <details id="msFold"><summary id="msAuto"></summary>
   <div id="msCatRow">
    <div id="msCatPills" role="group" aria-label="工单类型">
     <button type="button" class="msPill" data-topic="选择和费用" aria-pressed="true">选方案</button>
     <button type="button" class="msPill" data-topic="安装核对" aria-pressed="false">查电脑</button>
     <button type="button" class="msPill" data-topic="预约咨询" aria-pressed="false">约时间</button>
     <button type="button" class="msPill" data-topic="售后排查" aria-pressed="false">修报错</button>
     <button type="button" class="msPill" data-topic="其他问题" aria-pressed="false">其他</button>
    </div>
    <select id="msCat" class="msSrOnly" aria-label="工单类型"><option>选择和费用</option><option>安装核对</option><option>预约咨询</option><option>售后排查</option><option>其他问题</option></select>
   </div>
   <div id="msIntake">
    <div id="msDetails"></div><p id="msContext" class="msGuide" hidden></p><button type="button" class="msInline" id="msCheckInstead" hidden>改为安装核对</button>
   </div>
   </details>
   <div id="msPick"></div>
   <div id="msAIAsk" class="msAiOption">
    <label><input type="checkbox" id="msAITicket">允许客服用 AI 阅读本单并起草回复（可选）</label>
    <details><summary>会用到哪些内容？</summary><p id="msAIText">勾选后，接待人员可让 OpenCode Go 的 DeepSeek 处理本单历史及后续对话、已填信息、预约和附件提取文字。内容会做隐私过滤，可能在境外处理。请先遮住账号、密钥、个人与付款信息。仅用于起草，由客服复核发送。可在工单里随时关闭，不影响人工服务。未开启时只使用公开服务和概括的话题，不传原文或附件。</p></details>
   </div>
   <div class="msRow" id="msPrefs"><label id="msUrgentLabel"><input type="checkbox" id="msUrgent">需要优先接手</label><small id="msCount">0 / 1200</small></div>
  </div>
  <div id="msFooterBar">
   <div id="msConsentBox">
    <label id="msConsentLabel"><input type="checkbox" required id="msConsent"><span>我同意将本工单的信息、后续消息和附件发给客服及接待邮箱</span></label>
    <p class="msGuide msPrivacyHint">请遮住账号、密码和验证码。工单通常在最后更新 30 天后清理，邮件副本另存。联系方式、找回码和 UU 邀请不进通知邮件。</p>
   </div>
   <p class="msGuide" id="msEnded" hidden>工单已结束。问题仍然存在时，可以重新打开并继续补充。</p>
   <p id="msError" role="status"></p>
   <div class="msRow msFoot"><button type="button" id="msRefresh">刷新回复</button><button type="button" id="msResolve" hidden>结束工单</button><button type="submit" id="msSubmit">提交工单</button></div>
   <p class="msGuide" id="msReturn">请在当前浏览器查看，关联后可凭联系方式和找回码恢复。</p>
  </div>
 </form>
 <dialog id="msHistoryDialog" aria-labelledby="msHistoryTitle">
  <div class="msUUHeader"><h2 id="msHistoryTitle">找回工单和订单</h2><button type="button" id="msHistoryClose" aria-label="关闭找回窗口">×</button></div>
  <form id="msRecoverForm" autocomplete="off">
   <p id="msRecoveryHelp" class="msGuide"></p>
   <div id="msRecoveryFields"><label for="msRecoverContact">联系方式</label><div class="msRecoverRow"><select id="msRecoverKind" aria-label="原联系方式类型"></select><input id="msRecoverContact" maxlength="150" required autocomplete="off" spellcheck="false"></div></div>
   <div id="msBindOptions">
    <label><input type="checkbox" id="msBindOld">一并关联本设备近 30 天未绑定的其他工单和订单</label>
   </div>
   <label for="msRecoveryCode" id="msCodeLabel">专属找回码</label>
   <input id="msRecoveryCode" maxlength="60" type="password" spellcheck="false" autocomplete="off" placeholder="输入原设备保存的 MWK 找回码">
   <div id="msViewCode"><code id="msSavedCode" tabindex="0"></code><button type="button" id="msCopyKey">复制找回码</button></div>
   <p id="msFindError" role="status"></p>
   <div class="msUUActions"><button type="button" id="msUnlink">解除本单关联</button><button type="submit" id="msHistoryConfirm">验证并找回</button></div>
  </form>
 </dialog>
 <dialog id="msUUDialog" aria-labelledby="msUUTitle">
  <div class="msUUHeader"><h2 id="msUUTitle">UU 远程协助</h2><button type="button" id="msUUDismiss" aria-label="关闭远程协助">×</button></div>
  <p id="msUUStatus"></p><div id="msUUSteps" class="msUUHelp"><ol>
   <li>在需要协助的电脑上<a href="https://uuyc.163.com/download/" target="_blank" rel="noopener noreferrer" referrerpolicy="no-referrer">官网下载网易 UU 远程 ↗</a>，安装后按提示登录。已显示设备信息时可直接继续。</li>
   <li>打开「远程协助」，按提示允许协助，点「复制并分享」。请使用临时验证码。</li>
   <li>到约定时间再把邀请粘贴到工单的「UU 远程」中，核对后共享。保持 UU 打开。</li>
  </ol></div>
  <div id="msUUForm">
   <label for="msUUInput">在网易 UU 远程复制协助邀请，整段粘贴到这里</label>
   <textarea id="msUUInput" maxlength="600" rows="4" autocomplete="off" spellcheck="false" placeholder="整段粘贴，或填写「设备 ID：… 设备验证码：…」。链接可选"></textarea>
   <label class="msUUConsent"><input type="checkbox" id="msUUConsent">我同意仅向当前接待客服共享本次邀请，允许对方发起远程协助。</label>
  </div>
  <p class="msGuide">请先关闭隐私窗口。连接信息不会放进聊天、邮件或 AI。站内 10 分钟后停止展示。撤回不能收回已复制的信息，结束协助请在 UU 内断开连接并更换验证码。</p>
  <p id="msUUError" role="status"></p>
  <div class="msUUActions"><button type="button" id="msUURevoke">撤回共享</button><button type="button" id="msUUShare">共享 10 分钟</button></div>
 </dialog>`;
 document.body.append(box);
 const q=id=>box.querySelector('#'+id),show=(id,on)=>q(id).hidden=!on;
 const node=(tag,cls,text)=>{const n=document.createElement(tag);n.className=cls;n.textContent=text||'';return n};
 const date=new Intl.DateTimeFormat('zh-CN',{month:'numeric',day:'numeric',hour:'2-digit',minute:'2-digit',hour12:false,timeZone:'Asia/Shanghai'});
 const states={waiting:'待接手',urgent:'优先接待',claimed:'客服已接手',replied:'已回复',closed:'已结束'};
 const dayBJ=(offset=0)=>new Date(Date.now()+8*3600000+offset*86400000).toISOString().slice(0,10);
 let active=null,mode='new',ready=false,writing=false,busy=false,timer=null,epoch=0,request='',signature='',prior='',scroll=true;
 let dirty=false,seen='',recover=null,copyTimer=null;
 const error=message=>q('msError').textContent=message||'';
 const text=q('msInput'),consent=q('msConsent'),nick=q('msNickname');
 nick.oninput=()=>{dirty=true;nick.setCustomValidity('');error('')};
 q('msUUFirst').append(q('msUUSteps').firstElementChild.cloneNode(true));
 q('msUUPrep').append(q('msUUSteps').firstElementChild.cloneNode(true));
 const uuDialog=q('msUUDialog'),uuInput=q('msUUInput'),allowUU=q('msUUConsent');
 const looksUU=value=>/uuyc\s*\.\s*163\s*\.\s*com|(?:设备\s*(?:ID|验证码|码|编号)|连接码)\s*:?\s*[\w-]{4,}|网易\s*UU\s*远程.*(?:本消息|开始协助)/i.test(value.normalize('NFKC'));
 let sharingRef='';
 function closeUU(){
  if(uuDialog.open)uuDialog.close();
  sharingRef='';uuInput.value='';allowUU.checked=false;q('msUUError').textContent=''
 }
 function syncUU(t){
  const info=t?.uu;
  show('msUUOpen',!!t&&t.status!=='closed');
  q('msUUOpen').textContent=info?.state==='shared'?'UU 共享中':info?.state==='requested'?'发送 UU 邀请':'UU 远程';
  q('msUUOpen').classList.toggle('requested',info?.state==='requested');
  if(!uuDialog.open)return;
  if(sharingRef!==(info?.ref||'')){closeUU();error('共享状态已变化，请重新打开 UU 远程核对。');return}
  const shared=info?.state==='shared';
  q('msUUStatus').textContent=!info?'请等待客服接手，再回来共享邀请。':shared?
   (info.viewed?'接待客服已查看。':'等待接待客服查看。')+'站内共享截止至 '+date.format(info.expires)+'（北京时间）。':
   info.state==='requested'?'客服邀请你提供 UU 远程协助信息。你可以自行决定是否共享。':'仅在已与客服约好远程协助时使用。';
  show('msUUSteps',!shared);
  show('msUUForm',!!info&&!shared);show('msUUShare',!!info&&!shared);
  show('msUURevoke',shared||info?.state==='requested');
  q('msUURevoke').textContent=shared?'撤回共享':'暂不共享'
 }
 function openUU(value=''){
  if(!active||active.status==='closed'||mode!=='ticket')return error('请先提交工单。客服接手后，可通过「UU 远程」单独共享。');
  sharingRef=active.uu?.ref||'';
  if(!uuDialog.open)uuDialog.showModal();
  syncUU(active);
  if(!q('msUUForm').hidden){uuInput.value=value;uuInput.focus()}
 }
 function moveInvite(){
  const value=text.value;text.value='';recover=null;count();openUU(value)
 }
 text.addEventListener('paste',e=>{
  const value=e.clipboardData?.getData('text/plain')||'';
  if(looksUU(value)){e.preventDefault();if(!writing)openUU(value)}
 });
 q('msPlanHelp').onclick=q('msUUOpen').onclick=()=>openUU();
 q('msUUDismiss').onclick=()=>{if(!writing)closeUU()};
 uuDialog.addEventListener('cancel',e=>{e.preventDefault();if(!writing)closeUU()});
 uuDialog.addEventListener('close',()=>{if(!uuDialog.open)closeUU()});
 window.addEventListener('pagehide',closeUU);
 async function changeUU(share){
  if(writing||!active||!sharingRef||sharingRef!==active.uu?.ref)return;
  const status=q('msUUError');
  if(share&&(!allowUU.checked||!uuInput.value.trim())){status.textContent='请粘贴完整邀请并确认授权。';(!uuInput.value.trim()?uuInput:allowUU).focus();return}
  const data={id:active.id,version:active.version,action:share?'shareUU':'revokeUU',ref:sharingRef,request:crypto.randomUUID()};
  if(share){data.invite=uuInput.value.trim();data.consent=true}
  const buttons=[q('msUUShare'),q('msUURevoke'),q('msUUDismiss'),uuInput,allowUU];
  buttons.forEach(b=>b.disabled=true);
  status.textContent='正在提交…';writing=true;epoch++;busy=false;working();
  try{
   const {thread}=await api('update',data);
   closeUU();scroll=true;redraw(thread,true);
   error(share?'邀请已单独共享。点「UU 共享中」查看状态或撤回。':'已停止共享。如已连接，请在 UU 中断开。')
  }catch(e){status.textContent=e.message}
  finally{delete data.invite;buttons.forEach(b=>b.disabled=false);writing=false;working()}
 }
 q('msUUShare').onclick=()=>changeUU(true);
 q('msUURevoke').onclick=()=>changeUU(false);
 q('msAIDisclosure').textContent=q('msAIText').textContent;
 q('msAIChange').onclick=()=>{
  if(!active||writing)return;
  if(!active.aiAllowed&&!confirm(q('msAIText').textContent+'\n\n同意对本工单开启 AI 辅助？'))return;
  transmit('aiConsent')
 };
 const {intake,policyName}=/*INTAKE*/null;
 const cache=new Map();
 let initialFields={},currentTopic='',fromAdvisor=false,manualTopic=false,device={},manualFold=false,fromOffer=false,seed='';
 const manualFields=new Set();
 const defaults={system:'其他或不确定',member:'其他或不确定',stage:'其他或不确定'};
 function fillKnown(known){
  for(const f of q('msDetails').querySelectorAll('[data-field]')){
   const k=f.dataset.field;
   if(manualFields.has(k)||initialFields[k])continue;
   if(k==='version'&&manualFields.has('system')&&known.system!==q('msField-system')?.value)continue;
   if(known[k]&&f.tagName==='SELECT'&&![...f.options].some(o=>o.value===known[k]))continue;
   if(known[k])f.value=known[k];
  }
 }
 function suggest(){
  if(active||mode!=='new'||writing||!box.open||looksUU(text.value))return;
  // A visitor editing a prepared appointment need not repeat the word “预约”.
  if(currentTopic==='预约咨询'&&manualTopic){
   const times=window.MiaoConsult.appointment(text.value);
   for(const k of ['date','period'])if(times[k]&&!manualFields.has(k))q('msField-'+k).value=times[k];
  }
  if(fromAdvisor&&manualTopic){
   // A correction in the message takes precedence over the automatic summary.
   const {known}=window.MiaoConsult.analyze(text.value.split('\n'),{},window.MiaoPrices);
   for(const k of ['system','member','product','stage','access']){
    const f=q('msField-'+k);
    if(f&&known[k]&&!manualFields.has(k))f.value=known[k];
   }
   if(known.system&&!manualFields.has('system')&&!manualFields.has('version')&&q('msField-version'))
    q('msField-version').value=known.version;
   fieldHint();return
  }
  const plan=window.MiaoConsult.analyze([text.value],device,window.MiaoPrices);
  if(!manualTopic&&!manualFields.size){
   const incomplete=plan.kind==='booking'&&(!plan.known.date||!plan.known.period);
   const topic=incomplete?'其他问题':plan.explicit?plan.topic:'选择和费用';
   if(topic!==currentTopic){q('msCat').value=topic;guide()}
  }
  if(!manualFields.size&&!manualTopic){
   // Recompute on edits instead of keeping obsolete guesses from earlier keystrokes.
   for(const f of q('msDetails').querySelectorAll('[data-field]')){
    const k=f.dataset.field;
    if(initialFields[k])continue;
    f.value=defaults[k]||(k==='product'?(currentTopic==='售后排查'?'不确定':'还没选好'):'');
   }
  }
  fillKnown(plan.known);fieldHint();
  if(!manualFold&&!manualFields.size&&!manualTopic)
   q('msFold').open=currentTopic==='预约咨询'&&(!plan.known.date||!plan.known.period);
 }
 function collect(){
  return Object.fromEntries([...q('msDetails').querySelectorAll('[data-field]')].filter(f=>f.value.trim()).map(f=>[f.dataset.field,f.value.trim()]));
 }
 function syncPills(){
  const val=q('msCat').value;
  for(const b of q('msCatPills').querySelectorAll('.msPill')){
   const on=b.dataset.topic===val;
   b.classList.toggle('active',on);
   b.setAttribute('aria-pressed',String(on));
  }
 }
 function makeField(f,known){
  const isPeriod=currentTopic==='预约咨询'&&f.key==='period';
  const isDate=currentTopic==='预约咨询'&&f.key==='date';
  const long=['goal','tried'].includes(f.key)||isPeriod||isDate;
  const wrap=node('div','msItem'+(long?' long':''));
  const id='msField-'+f.key;
  const line=node('label','msItemLabel',f.label);line.htmlFor=id;
  if(!f.needed)line.append(node('small','','选填'));
  const input=node(f.values?'select':'input','msValue');input.id=id;input.dataset.field=f.key;
  input.required=!!f.needed;
  if(f.values){
   input.add(new Option(f.needed?'请选择':'未填写',''));
   for(const v of f.values)input.add(new Option(v,v));
   const val=known[f.key]||defaults[f.key]||(f.key==='product'?(currentTopic==='售后排查'?'不确定':'还没选好'):'');
   if(f.values.includes(val))input.value=val;
  }else{
   input.type=f.key==='date'?'date':'text';input.placeholder=f.hint;input.maxLength=f.max;
   if(f.key==='date'){
    input.min=dayBJ(0);input.max=dayBJ(30);
   }
   input.value=String(known[f.key]||'').slice(0,f.max);
  }
  let syncChips=null;
  input.oninput=()=>{
   if(f.key==='product'&&fromOffer&&text.value===seed&&input.value){
    const product=Object.values(window.MiaoPrices.items||{}).find(i=>i.label===input.value);
    seed=(currentTopic==='预约咨询'?'我想预约':'我想咨询')+(product?'「'+product.name+'」（'+product.fee+'）':input.value)+'。';
    text.value=seed;count()
   }
   manualFields.add(f.key);
   // An inferred chip/build belongs to the previous selection. Keep explicit edits.
   if(f.key==='system'&&!manualFields.has('version')&&q('msField-version'))q('msField-version').value='';
   dirty=true;recover=null;error('');syncChips?.();fieldHint()
  };
  input.oninvalid=()=>{
   const details=input.closest('details');if(details)details.open=true;
   error('请补充'+f.label.replace(/？$/,'')+'。');input.scrollIntoView({block:'nearest'})
  };
  wrap.append(line,input);
  if(isDate){
   const chips=node('div','msQuickRow');
   const opts=[['明天',dayBJ(1)],['后天',dayBJ(2)],['3 天后',dayBJ(3)]];
   const btns=opts.map(([lbl,val])=>{
    const b=node('button','msQuickChip',lbl);b.type='button';b.dataset.quick=val;
    b.onclick=e=>{e.preventDefault();if(input.disabled)return;input.value=val;input.dispatchEvent(new Event('input',{bubbles:true}))};
    chips.append(b);return b
   });
   syncChips=()=>{for(const b of btns)b.classList.toggle('active',input.value===b.dataset.quick)};
   syncChips();wrap.append(chips);
  }
  if(isPeriod){
   const chips=node('div','msQuickRow');
   const opts=['上午','下午','晚上','19:00-21:00'];
   const btns=opts.map(val=>{
    const b=node('button','msQuickChip',val);b.type='button';b.dataset.quick=val;
    b.onclick=e=>{e.preventDefault();if(input.disabled)return;input.value=val;input.dispatchEvent(new Event('input',{bubbles:true}))};
    chips.append(b);return b
   });
   syncChips=()=>{for(const b of btns)b.classList.toggle('active',input.value.trim()===b.dataset.quick)};
   syncChips();wrap.append(chips);
  }
  return wrap;
 }
 function guide(){
  const topic=q('msCat').value;
  const fields=intake[topic];
  show('msUUFirst',topic==='预约咨询'&&!active);
  syncPills();
  const direct=fromOffer&&topic==='预约咨询';
  show('msCatRow',!direct);
  if(fromOffer){
   q('msTitle').textContent=direct?'预约远程服务':'人工咨询';
   q('msState').textContent=direct?'选择北京时间，客服会在工单中确认':'提交后可在「我的工单」查看回复';
  }
  q('msAsk').textContent=direct?'预约内容（可修改）':manualTopic?fields.ask:'有什么想问的？';
  text.placeholder=manualTopic?fields.sample:'直接描述需求或报错，系统会帮你整理。';
  if(currentTopic===topic)return;
  if(currentTopic)cache.set(currentTopic,collect());
  const known=cache.get(topic)||initialFields;
  currentTopic=topic;
  const form=q('msDetails');form.replaceChildren();
  const primary=[],secondary=[];
  for(const f of fields.fields){
   if(direct&&['product','system'].includes(f.key))secondary.push(f);
   else if(f.needed||(topic==='其他问题'&&f.key==='goal'))primary.push(f);
   else secondary.push(f);
  }
  for(const f of primary)form.append(makeField(f,known));
  if(secondary.length){
   const more=node('details','msMore');
   const sum=node('summary','',direct?'修改套餐或电脑信息':'补充电脑或背景信息（选填，填了回复更快）');
   const grid=node('div','msMoreGrid');
   let hasKnown=false;
   for(const f of secondary){
    if(String(known[f.key]||'').trim())hasKnown=true;
    grid.append(makeField(f,known));
   }
   if(direct?known.system==='Windows 7 / 8 / 8.1':hasKnown||topic==='售后排查')more.open=true;
   more.append(sum,grid);form.append(more);
  }
  fieldHint()
 }
 function fieldHint(){
  const fields=collect(),sys=fields.system;
  const booking=currentTopic==='预约咨询',blocked=booking&&sys==='Windows 7 / 8 / 8.1';
  const summary=[fields.product,sys,fields.stage||fields.member,fields.version,fields.date,fields.period].filter(v=>v&&v!=='其他或不确定'&&v!=='还没选好'&&v!=='不确定');
  const lesson=currentTopic==='其他问题'&&fields.context==='使用方法';
  q('msAuto').textContent=lesson?'咨询类型 · 使用教学':summary.length?[currentTopic,...summary].join(' · '):'咨询类型 · '+currentTopic;
  const hint=sys==='Windows 10'?'Windows 10 需现场核对。按 Win + R，输入 winver，请填版本和内部版本号，或附上窗口截图。':
    sys==='Windows 7 / 8 / 8.1'?'当前安装方案不支持 Windows 7、8 和 8.1。可先咨询系统升级或网页版。':
    sys?.startsWith('Mac')?'点左上角苹果菜单，打开“关于本机”查看芯片和系统版本。':
    currentTopic==='售后排查'?'建议附上报错窗口，先遮住账号和密钥。':'';
  const guideText=[hint,booking&&!blocked?'时段是你的意向，客服确认后生效。':''].filter(Boolean).join(' ');
  q('msContext').textContent=guideText;show('msContext',!!guideText);show('msCheckInstead',blocked);
  working()
 }
 q('msCatPills').onclick=e=>{
  const b=e.target.closest('.msPill');if(!b||writing||active)return;
  if(q('msCat').value===b.dataset.topic)return;
  q('msCat').value=b.dataset.topic;
  q('msCat').dispatchEvent(new Event('change'));
 };
 q('msCheckInstead').onclick=()=>{
  const fields=collect();
  cache.set('安装核对',{...cache.get('安装核对'),...fields});
  q('msCat').value='安装核对';q('msCat').dispatchEvent(new Event('change'));
  if(!text.value.trim()){text.value='这台电脑能否升级系统，或使用网页版？';count()}
  text.focus()
 };
 q('msCat').onchange=()=>{manualTopic=true;dirty=true;error('');guide();suggest();q('msFields').scrollTop=0;working()};
 q('msAuto').onclick=()=>{manualFold=true};
 q('msCopyCode').onclick=async()=>{
  if(!active?.code)return;
  const code=active.code,btn=q('msCopyCode');
  let ok=false;
  try{await navigator.clipboard.writeText(code);ok=true}
  catch{
   try{const ta=document.createElement('textarea');ta.value=code;ta.style.cssText='position:fixed;opacity:0';box.append(ta);ta.select();ok=document.execCommand('copy');ta.remove()}catch{}
  }
  clearTimeout(copyTimer);
  btn.textContent=ok?'已复制 ✓':'单号 '+code;
  error(ok?'已复制工单号 '+code+'，建议保存并在当前浏览器查看回复。':'请手动记录工单号 '+code+'，并在当前浏览器查看回复。');
  copyTimer=setTimeout(()=>{if(btn)btn.textContent='复制单号'},2200);
 };
 function summaryView(t){
  const rows=q('msBriefList');rows.replaceChildren();
  show('msBrief',!!(t?.details?.length||t?.nickname));
  if(t?.nickname)rows.append(node('dt','','称呼'),node('dd','',t.nickname));
  for(const f of t?.details||[])rows.append(node('dt','',f.label),node('dd','',f.value));
  const b=t?.booking;
  show('msPlan',!!b);show('msPlanHelp',!!b&&['requested','confirmed','proposed'].includes(b.state)&&t.status!=='closed');
  show('msUUPrep',!!t&&t.status!=='closed'&&['requested','proposed','confirmed'].includes(b?.state));
  if(!b)return;
  const start=new Intl.DateTimeFormat('zh-CN',{year:'numeric',month:'numeric',day:'numeric',hour:'2-digit',minute:'2-digit',hour12:false,timeZone:'Asia/Shanghai'});
  const end=new Intl.DateTimeFormat('zh-CN',{hour:'2-digit',minute:'2-digit',hour12:false,timeZone:'Asia/Shanghai'});
  const label={requested:'预约已提交，等待客服安排',proposed:'客服邀请你确认预约时间',confirmed:'预约时间已确认',cancelled:'预约已取消',done:'服务已完成'};
  q('msPlan').dataset.state=b.state||'';
  q('msPlanTitle').textContent=label[b.state];
  q('msPlanTime').textContent=b.starts?start.format(b.starts)+' 至 '+end.format(b.ends)+'（北京）':'';
  show('msAccept',b.state==='proposed'&&t.status!=='closed');
  show('msChange',b.starts&&['confirmed','proposed'].includes(b.state)&&t.status!=='closed');
  show('msCancelBook',['requested','confirmed','proposed'].includes(b.state)&&t.status!=='closed');
 }
 for(const [id,action,msg] of [['msAccept','acceptTime','确认按这个时间预约服务？'],['msChange','reschedule','释放当前时段并请客服重新安排？'],['msCancelBook','cancelBooking','确认取消这次预约？工单记录会保留。']]){
  q(id).onclick=()=>{if(active&&!writing&&confirm(msg))transmit(action)}
 }
 const picker=window.MiaowuFiles.picker(q('msPick'),text,()=>{dirty=!!text.value||!!picker.count||manualFields.size>0;error('');recover=null},error,'ms');
 const count=()=>{q('msCount').textContent=text.value.length+' / 1200'};
 function working(){
  const closed=active?.status==='closed';
 for(const name of ['msMine','msNew','msClose','msAskAI'])q(name).disabled=writing;
  q('msRefresh').disabled=busy||writing;show('msRefresh',!!active||!ready||!!recover);
  q('msResolve').disabled=writing||busy;
  q('msSubmit').disabled=writing||!ready||(!active&&currentTopic==='预约咨询'&&!q('msCheckInstead').hidden);
  q('msCheckInstead').disabled=writing;
  q('msSubmit').textContent=writing?(picker.count?'正在上传…':'正在提交…'):closed?'重新打开':active?'发送补充':q('msCat').value==='预约咨询'?'提交预约申请':'提交工单';
  q('msAITicket').disabled=writing||!!active;
  for(const id of ['msKind','msContact','msIncludeOld','msFindNew','msBackup','msRestore'])q(id).disabled=writing||!!active&&['msKind','msContact'].includes(id);
  nick.required=!active;nick.disabled=writing||!!active;
  q('msUUOpen').disabled=writing;
  q('msAIChange').disabled=writing||busy;
  q('msConsent').disabled=writing||!!active;q('msConsent').required=!active;
  for(const f of q('msDetails').querySelectorAll('[data-field]'))f.disabled=!!active||writing;
  for(const b of q('msDetails').querySelectorAll('.msQuickChip'))b.disabled=!!active||writing;
  for(const b of q('msCatPills').querySelectorAll('.msPill'))b.disabled=!!active||writing;
  for(const b of q('msPlan').querySelectorAll('button'))b.disabled=writing;
  for(const name of ['msInput','msCat','msUrgent'])q(name).disabled=writing||closed;
  picker.lock(writing||!!closed)
 }
 function atLatest(){
  const pane=q('msBody');
  return pane.scrollHeight-pane.scrollTop-pane.clientHeight<75
 }
 function markVisible(){
  if(mode!=='ticket'||!active||!box.open||document.visibilityState!=='visible'||!atLatest())return;
  show('msLatest',false);
  const last=active.messages.findLast(m=>m.speaker==='staff');
  if(!last||seen===active.id+last.seq)return;
  seen=active.id+last.seq;api('seen',{id:active.id,seq:last.seq}).catch(()=>{seen=''})
 }
 function toLatest(){q('msBody').scrollTop=q('msBody').scrollHeight;markVisible()}
 // Fetch the private URL only on demand. Never load it as a preview or store it in history.
 function deliveryCard(line,id,seq){
  const card=node('div','msDelivery'),reveal=node('button','msRevealDelivery','查看单次链接');
  reveal.type='button';line.append(card);card.append(reveal);
  const valid=()=>box.open&&mode==='ticket'&&active?.id===id&&card.isConnected;
  reveal.onclick=async()=>{
   if(!valid()||reveal.disabled)return;
   reveal.disabled=true;
   try{
    const {url}=await api('delivery',{id,seq});
    if(!valid()||!reveal.isConnected)return;
    const dest=new URL(url);
    if(dest.protocol!=='https:')throw Error('链接不可用，请联系本单客服。');
    const open=node('a','','打开链接 ↗'),copy=node('button','msCopyDelivery','复制链接');
    open.href=dest.href;open.target='_blank';open.rel='noopener noreferrer nofollow';open.referrerPolicy='no-referrer';
    copy.type='button';
    copy.onclick=async()=>{
     try{await navigator.clipboard.writeText(dest.href);copy.textContent='已复制 ✓'}
     catch{
      if(!valid()||!copy.isConnected)return;
      const field=node('input','');field.readOnly=true;field.value=dest.href;
      field.setAttribute('aria-label','请手动复制单次链接');copy.replaceWith(field);field.select()
     }
    };
    card.replaceChildren(node('small','',dest.hostname+' · 请勿转发'),open,copy);
    card.scrollIntoView({block:'nearest'});open.focus({preventScroll:true})
   }catch(e){if(valid())error(e.message)}
   finally{reveal.disabled=false}
  }
 }
 function forgetDelivery(){
  if(q('msLog').querySelector('.msDelivery')){q('msLog').replaceChildren();prior=''}
 }
 window.addEventListener('pagehide',forgetDelivery);
 box.addEventListener('close',forgetDelivery);
 q('msLatest').onclick=toLatest;
 q('msBody').addEventListener('scroll',markVisible,{passive:true});
 document.addEventListener('visibilitychange',markVisible);
 function redraw(t,force=false){
  const key=t?t.id+':'+t.version+':'+(t.uu?.state||'')+':'+(t.uu?.viewed||''):'new';
  if(!force&&key===prior)return;
  const prevId=active?.id||'';
  const auto=scroll||prevId!==t?.id||atLatest();
  if(finder.open&&finding!=='restore'&&active?.id!==t?.id)dismissHistory();
  if(!t||auto)show('msLatest',false);
  else if(t.messages.at(-1)?.speaker==='staff'&&active?.messages.at(-1)?.seq!==t.messages.at(-1)?.seq)show('msLatest',true);
  window.MiaowuFiles.syncCards(t);
  scroll=false;prior=key;active=t;mode=t?'ticket':'new';
  box.dataset.mode=mode;show('msBody',!!t);show('msSend',true);show('msTickets',false);
  show('msNew',!!t);show('msMine',true);show('msAskAI',fromAdvisor&&!t);show('msCopyCode',!!t);
  if(t&&t.id!==prevId){q('msBrief').open=false;q('msCopyCode').textContent='复制单号'}
  q('msTitle').textContent=t?t.code:fromAdvisor?'转人工客服':'新建咨询工单';
  q('msState').textContent=t?t.topic+' · '+states[t.status]:fromAdvisor?'尚未提交 · 客服将在站内回复':'客服将在站内回复';
  show('msSource',fromAdvisor&&!t);show('msFold',!t);show('msAsk',!t);
  show('msContactRow',!t);show('msFindNew',!t);show('msUUFirst',false);drawHistoryTools(t);
  show('msNicknameRow',!t);syncUU(t);show('msAIAsk',!t);show('msAIInfo',!!t);
  if(t){
   if(prevId!==t.id){q('msAIInfo').open=false;q('msUUPrep').open=false}
   q('msAISummary').textContent=t.aiAllowed?'客服 AI 辅助已开启 · 管理':'客服 AI 辅助 · 管理';
   q('msAIChange').textContent=t.aiAllowed?'关闭本单 AI 阅读':'允许 AI 阅读本单'
  }
  const closed=t?.status==='closed';
  show('msRefresh',!!t);show('msIntake',!t);show('msCatRow',!t);show('msConsentBox',!t);show('msFields',!closed);
  show('msResolve',!!t&&!closed&&!['requested','confirmed','proposed'].includes(t.booking?.state));show('msEnded',closed);
  show('msUrgentLabel',!t||t.status==='waiting');if(q('msUrgentLabel').hidden)q('msUrgent').checked=false;
  if(t)text.placeholder='继续补充，或附上图片、文件…';else guide();
  summaryView(t);
  if(!t)q('msFields').scrollTop=0;
  const log=q('msLog');log.replaceChildren();
  for(const m of t?.messages||[]){
   const line=node('div',m.speaker==='staff'?'msIn':'msOut');
   line.append(node('small','',(m.speaker==='staff'?'客服':'我')+'　'+date.format(m.at)));
   if(m.text)line.append(node('p','',m.text));
   if(m.card)window.MiaowuFiles.showCard(line,m.card);
   if(m.delivery)deliveryCard(line,t.id,m.seq);
   window.MiaowuFiles.display(line,m.files);log.append(line)
  }
  if(t)remember(true);
  working();
  if(auto)requestAnimationFrame(()=>{if(active===t)toLatest()})
 }
 // Recovery keys stay in the dialog only. Never place a contact or key in a URL or browser storage.
 const finder=q('msHistoryDialog'),keyField=q('msRecoveryCode'),contact=q('msContact');
 const orderStates={open:'已登记',done:'已完成',cancelled:'已取消'};
 let finding='',historyEpoch=0,historyBusy=false,visibleHistory=[],pageCount=1,moreKey=0,keyTimer;
 for(const op of q('msKind').options)q('msRecoverKind').add(op.cloneNode(true));
 function contactType(select,input){
  const kind=select.value;
  input.inputMode=kind==='email'?'email':kind==='phone'?'tel':kind==='qq'?'numeric':'text';
  input.placeholder='请输入'+select.selectedOptions[0].textContent;
  input.autocapitalize='none'
 }
 q('msKind').onchange=()=>contactType(q('msKind'),contact);
 q('msRecoverKind').onchange=()=>contactType(q('msRecoverKind'),q('msRecoverContact'));
 contact.oninput=()=>{
  show('msLinkOptions',!!contact.value.trim());dirty=true;recover=null;error('')
 };
 function resetContact(){
  contact.value='';q('msKind').value='phone';q('msKind').onchange();
  q('msIncludeOld').checked=false;show('msLinkOptions',false)
 }
 resetContact();
 function drawHistoryTools(t){
  const row=q('msOrderList');row.replaceChildren();
  show('msOrderList',!!t?.orders?.length);
  show('msIdentity',!!t&&(!!t.contact||t.original));
  q('msMasked').textContent=t?.contact?t.contact.label+' '+t.contact.masked:'换设备也能找回';
  q('msBackup').textContent=t?.contact?'查看找回码':'关联联系方式';
  for(const o of t?.orders||[]){
   const element=node('div','msService');
   element.append(node('b','',o.service+' · '+o.price),node('small','',o.code+' · '+orderStates[o.state]+' · '+date.format(o.changed)));
   row.append(element)
  }
 }
 function dismissHistory(){
  historyEpoch++;clearTimeout(keyTimer);if(finder.open)finder.close();finding='';
  q('msSavedCode').textContent=keyField.value=q('msRecoverContact').value=q('msFindError').textContent='';
  q('msBindOld').checked=false;
  q('msRecoveryHelp').textContent='';q('msCopyKey').textContent='复制找回码'
 }
 function findingBusy(v){
  historyBusy=v;
  for(const id of ['msHistoryClose','msHistoryConfirm','msRecoverKind','msRecoverContact','msRecoveryCode','msBindOld','msUnlink'])q(id).disabled=v
 }
 async function showHistoryDialog(kind){
  const t=active;if(kind!=='restore'&&!t)return;
  finding=kind;const seq=++historyEpoch;
  const backup=kind==='backup',binding=kind==='bind';
  clearTimeout(keyTimer);findingBusy(false);q('msFindError').textContent='';
  q('msSavedCode').textContent=keyField.value=q('msRecoverContact').value='';
  q('msHistoryTitle').textContent=backup?'保存专属找回码':binding?'为本单设置找回':'找回工单和订单';
  q('msRecoveryHelp').textContent=backup?'正在核对关联记录…':binding?'请填写本人的联系方式，用于接待联系和换设备找回。仅可关联最后更新在 30 天内的记录。已有记录请先找回。':'用原联系方式和找回码，找回最后更新在 30 天内的关联工单和订单。可在原设备的工单中查看找回码。请勿在公用电脑上操作。';
  show('msRecoveryFields',!backup);show('msBindOptions',binding);show('msViewCode',backup);
  show('msCodeLabel',kind==='restore');show('msRecoveryCode',kind==='restore');
  show('msUnlink',backup&&t.original);q('msCopyKey').disabled=true;
  keyField.required=kind==='restore';q('msRecoverContact').required=!backup;
  q('msHistoryConfirm').textContent=backup?'我已保存':binding?'关联并获取找回码':'验证并找回';
  q('msRecoverKind').value=q('msKind').value;q('msRecoverKind').onchange();
  if(!finder.open)finder.showModal();
  if(!backup){q('msRecoverContact').focus();return}
  try{
   const info=await api('history',{id:t.id,action:'backup'});
   if(seq!==historyEpoch||t.id!==active?.id||!finder.open)return;
   q('msRecoveryHelp').textContent=info.label+' '+info.masked+' · 已关联 '+info.total+' 张工单。换设备后，凭联系方式和下方找回码，可找回最后更新在 30 天内的关联工单和订单。请自己保存，不要发给任何人。';
   q('msSavedCode').textContent=info.code;q('msCopyKey').disabled=false;
   keyTimer=setTimeout(dismissHistory,90000)
  }catch(e){if(seq===historyEpoch)q('msFindError').textContent=e.message}
 }
 q('msRestore').onclick=q('msFindNew').onclick=()=>showHistoryDialog('restore');
 q('msBackup').onclick=()=>showHistoryDialog(active.contact?'backup':'bind');
 q('msHistoryClose').onclick=dismissHistory;
 finder.oncancel=e=>{e.preventDefault();if(!historyBusy)dismissHistory()};
 window.addEventListener('pagehide',dismissHistory);
 document.addEventListener('visibilitychange',()=>{
  if(document.hidden){if(finding==='backup')dismissHistory()}
  else if(box.open&&mode==='ticket'&&active&&!active.original&&!busy&&!writing)load(active.id)
 });
 q('msCopyKey').onclick=async()=>{
  const area=q('msSavedCode');if(!area.textContent)return;
  try{await navigator.clipboard.writeText(area.textContent);q('msCopyKey').textContent='已复制'}
  catch{const range=document.createRange();range.selectNodeContents(area);const selected=window.getSelection();selected.removeAllRanges();selected.addRange(range);q('msFindError').textContent='已选中找回码，请手动复制。'}
 };
 async function updateContact(remove){
  const t=active;if(!t||historyBusy)return;
  if(remove&&!confirm('解除后，其他设备将无法通过此联系方式查看本单及订单。继续吗？'))return;
  const data={action:remove?'unlinkContact':'bindContact',id:t.id,version:t.version,request:crypto.randomUUID()};
  if(!remove)data.contact={kind:q('msRecoverKind').value,value:q('msRecoverContact').value.trim(),includeOld:q('msBindOld').checked,allow:true};
  const seq=historyEpoch;findingBusy(true);busy=false;writing=true;epoch++;working();
  try{
   const {thread}=await api('update',data);
   if(seq!==historyEpoch||active?.id!==t.id)return;
   redraw(thread,true);
   if(remove){dismissHistory();error('已解除本单关联。')}
   else await showHistoryDialog('backup')
  }catch(e){if(seq===historyEpoch)q('msFindError').textContent=e.message}
  finally{findingBusy(false);writing=false;working()}
 }
 q('msUnlink').onclick=()=>updateContact(true);
 q('msRecoverForm').onsubmit=async e=>{
  e.preventDefault();if(historyBusy)return;
  if(finding==='backup')return dismissHistory();
  if(finding==='bind')return updateContact(false);
  if(finding!=='restore')return;
  if(mode==='new'&&dirty&&!confirm('找回成功后会进入历史列表，未提交的草稿会清空。继续吗？'))return;
  const seq=historyEpoch;findingBusy(true);q('msFindError').textContent='正在核对…';
  try{
   const result=await api('history',{action:'restore',contact:{kind:q('msRecoverKind').value,value:q('msRecoverContact').value.trim()},code:keyField.value.trim()});
   if(seq!==historyEpoch||!finder.open)return;
   dismissHistory();clear();remember(true);q('msHistoryFilter').value='';pageCount=1;
   q('msHistoryNote').textContent='已找回 '+result.total+' 张关联工单，可按类型查看订单、预约和收款记录。';
   paintList([]);busy=false;await history()
  }catch(e){if(seq===historyEpoch)q('msFindError').textContent=e.message}
  finally{findingBusy(false)}
 };
 q('msHistoryFilter').onchange=()=>paintList(visibleHistory);
 q('msMoreHistory').onclick=()=>{if(busy||!moreKey)return;pageCount++;history()};
 function paintList(items){
  forgetDelivery();
  visibleHistory=items;show('msMoreHistory',!!moreKey);
  const filter=q('msHistoryFilter').value;
  items=items.filter(t=>filter==='orders'?t.orderCount:filter==='bookings'?t.booked:filter==='cards'?t.paymentCards:true);
  show('msFindNew',false);show('msUUOpen',false);show('msLatest',false);mode=box.dataset.mode='list';show('msAskAI',false);show('msPlan',false);show('msTickets',true);show('msBody',false);show('msSend',false);show('msMine',false);show('msNew',true);show('msCopyCode',false);
  q('msTitle').textContent='我的工单';
  const open=visibleHistory.filter(i=>i.status!=='closed').length;
  q('msState').textContent='进行中 '+open+' · 已结束 '+(visibleHistory.length-open);
  const rows=q('msRows');rows.replaceChildren();
  if(!items.length&&filter)rows.append(node('p','msBlank','暂无这类记录。'));
  else if(!items.length)rows.append(node('p','msBlank','暂时没有工单。可以新建工单，附上问题或截图。'));
  for(const t of items){
   const btn=node('button','msTicket'+(t.unread?' unread':''));btn.type='button';btn.dataset.ticket=t.id;
   const line=node('span','msTicketLine');line.append(node('b','',t.code),node('small','',t.unread?'客服有新回复':states[t.status]));
   btn.append(line,node('strong','',(t.nickname?t.nickname+' · ':'')+t.title),node('small','',t.topic+(t.total_files?' · 附件 '+t.total_files:'')+' · '+date.format(t.modified)));
   if(t.booked&&(!filter||filter==='bookings')){
    const name={requested:'待安排',proposed:'待你确认',confirmed:'已确认',done:'已完成',cancelled:'已取消'}[t.booked];
    btn.append(node('small','msHistoryLine','预约 · '+name+(t.booking?.starts?' · '+date.format(t.booking.starts)+'（北京）':'')))
   }
   if(t.paymentCards&&(!filter||filter==='cards'))btn.append(node('small','msHistoryLine','收款卡记录 '+t.paymentCards+' 条 · 到账请与客服核对'));
   if(!filter||filter==='orders')for(const o of t.orders||[])btn.append(node('small','msHistoryLine',o.code+' · '+o.service+' · '+o.price+' · '+orderStates[o.state]));
   rows.append(btn)
  }
  working()
 }
 async function api(route,body,file=false){
  const ctrl=new AbortController(),timer=setTimeout(()=>ctrl.abort(),file?85000:15000);
  try{
   const options={signal:ctrl.signal,cache:'no-store',credentials:'same-origin'};
   if(body){
    options.method='POST';
    if(file)options.body=picker.form(body);
    else {options.headers={'Content-Type':'application/json'};options.body=JSON.stringify(body)}
   }
   const r=await fetch('/support/api/'+route,options);
   const j=await r.json().catch(()=>null);
   if(!r.ok||!j)throw Object.assign(Error(j?.error||(r.status===413?'内容过大，请分开发送。':'暂时没有收到回执，请刷新核实。')),{status:r.status,uncertain:r.status>=500||r.ok});
   return j;
  }catch(e){
   const lost=['AbortError','TypeError'].includes(e.name)||e.uncertain;
   if(lost&&body?.request&&body.action!=='receipt'){
    const check=await api('update',{action:'receipt',request:body.request,id:body.id}).catch(()=>null);
    if(check?.recorded)return check
   }
   throw Object.assign(Error(lost?'连接暂时中断，请刷新核实后再试。':e.message),{status:e.status})
  }
  finally{clearTimeout(timer)}
 }
 function clear(){
  resetContact();nick.value='';nick.setCustomValidity('');closeUU();
  manualFields.clear();manualTopic=false;manualFold=false;fromAdvisor=false;text.style.removeProperty('height');
  cache.clear();fromOffer=false;seed='';delete box.dataset.offering;initialFields={};currentTopic='';q('msDetails').replaceChildren();picker.clear();text.value='';q('msUrgent').checked=false;consent.checked=false;q('msAITicket').checked=false;signature='';recover=null;dirty=false;count()
 }
 function keep(){
  if(dirty&&!confirm('切换工单会清掉未发出的内容，继续吗？'))return false;
  clear();error('');return true
 }
 function fresh(value='',category='选择和费用',known={},handoff=false,offer=false){
  fromOffer=offer;seed=offer?value:'';box.toggleAttribute('data-offering',offer);
  initialFields=known;currentTopic='';fromAdvisor=handoff;manualTopic=!!value;
  q('msFold').open=category==='预约咨询'&&(!known.date||!known.period);
  epoch++;busy=false;ready=true;active=null;prior='';scroll=true;
  q('msCat').value=Object.hasOwn(intake,category)?category:'选择和费用';text.value=value.slice(0,1200);count();dirty=!!text.value&&!offer;consent.checked=false;q('msAITicket').checked=false;
  redraw(null,true);
  if(handoff){
   if(!text.value)show('msSource',false);
   else requestAnimationFrame(()=>{if(!active&&fromAdvisor)text.style.height=Math.min(text.scrollHeight+3,165)+'px'});
  }
  if(!handoff&&!value)window.MiaoRules.detect().then(h=>{device=window.MiaoConsult.hints(h);suggest()});
  if(value.length>1200)error('仅带入前 1200 字，请核对后发送。')
 }
 async function load(id='',manual=false){
  if(busy||writing||!box.open)return;
  const rev=++epoch;busy=true;working();if(manual)error('');
  try{
   const {thread:t}=await api('current'+(id?'?id='+encodeURIComponent(id):''));
   if(rev!==epoch||!box.open||writing)return;
   ready=true;
   if(!id&&mode==='new'&&finder.open)return;
   if(!id&&t&&mode==='new'&&dirty&&!recover)return;
   if(recover&&t?.messages.some(m=>m.seq>recover.seq&&m.speaker==='guest'&&m.text===recover.text&&m.files.length===recover.files)){
    clear();error('已核实，上一条消息已送达。')
   }
   if(!t&&id){clear();error('原工单已清理，请重新创建。')}
   if(t?.messages.at(-1)?.speaker==='staff'&&(t?.id!==active?.id||t?.version!==active?.version))error('');
   if(t&&active&&active.id===t.id&&active.status==='closed'&&t.status!=='closed')error('工单已重新打开。');
   redraw(t,manual)
  }catch(e){
   if(rev!==epoch)return;
   if(e.status===401||e.status===404&&active?.id===id){
    dismissHistory();clear();active=null;visibleHistory=[];moreKey=0;ready=true;
    q('msRows').replaceChildren();q('msBriefList').replaceChildren();q('msLog').replaceChildren();
    for(const d of document.querySelectorAll('dialog.mwPicture[open]'))d.close();
    fresh();if(e.status===401){ready=false;working()}
    error(e.status===401?'当前会话已到期，请刷新后找回工单。':'此设备不再有权查看该工单，或记录已清理。');return
   }
   if(mode==='list'){q('msState').textContent=e.message;return}
   error(e.message)
  }finally{if(rev===epoch){busy=false;working()}}
 }
 async function history(){
  if(writing||!box.open)return;
  const rev=++epoch;busy=true;working();
  try{
   const records=[];let next=0;
   for(let n=0;n<pageCount;n++){
    const result=await api('list'+(next?'?before='+next:''));
    if(rev!==epoch||!box.open)return;
    records.push(...result.items);next=result.next;if(!next)break
   }
   moreKey=next;paintList(records.sort((a,b)=>b.modified-a.modified))
  }
  catch(e){if(rev===epoch){if(mode==='list')q('msState').textContent=e.message;else error(e.message)}}
  finally{if(rev===epoch){busy=false;working()}}
 }
 async function transmit(action='send'){
  if(!ready||writing)return;
  const send=action==='send';
  const isBooking=!active&&q('msCat').value==='预约咨询';
  if(send&&looksUU(text.value)){moveInvite();return}
  if(send&&!active&&(!nick.value.trim()||[...nick.value.normalize('NFKC').trim()].length>24)){
   nick.setCustomValidity('请填写 1 至 24 个字的称呼，昵称即可。');nick.reportValidity();return
  }
  if(send&&!isBooking&&!text.value.trim()&&!picker.count){text.focus();return error('请填写具体问题，或附上截图和文件。')}
  if(send&&!active&&!consent.checked)return error('请先勾选下方的提交同意选项。');
  const data=send?{source:location.pathname.startsWith('/install')?'friend':'full',id:active?.id||'',text:text.value.trim()||(isBooking&&!picker.count?'希望预约安装，请核对意向时段。':''),topic:active?.topic||q('msCat').value,urgent:q('msUrgent').checked,...active?{}:{nickname:nick.value.trim(),consent:true,disclosure:policyName,details:collect()}}:{id:active.id,version:active.version,action};
  if(send&&!active&&q('msContact').value.trim())data.contact={kind:q('msKind').value,value:q('msContact').value.trim(),includeOld:q('msIncludeOld').checked,allow:true};
  if(send&&!active&&fromAdvisor)data.fromAdvisor=true;
  if(send&&!active&&q('msAITicket').checked)data.aiConsent=true;
  if(action==='aiConsent')data.allow=!active.aiAllowed;
  const key=JSON.stringify(data)+'|'+picker.version;
  if(key!==signature){request=crypto.randomUUID();signature=key}
  writing=true;epoch++;busy=false;error('');working();
  try{
   const {thread:t}=await api(send?'send':'update',{...data,request},send&&picker.count>0);
   if(send){if(data.fromAdvisor)window.MiaoAdvisor?.reset();clear();document.querySelector('#installCheck[open]')?.close()}
   scroll=true;redraw(t,true);
   if(send&&data.contact&&t.contact)showHistoryDialog('backup');
   if(action==='aiConsent')error(t.aiAllowed?'已允许客服 AI 阅读本单。':'已关闭，后续不再向模型提供本单原文。');
   else error(send?(isBooking?'预约已提交，客服会在这里确认时间。':'已提交成功，可点上方单号复制留存。'):action==='close'?'工单已结束。':action==='reopen'?'已重新打开，可继续补充。':'预约信息已更新。')
  }catch(e){
   if(send)recover={text:data.text,files:picker.count,seq:active?.messages?.at(-1)?.seq||0};
   if(isBooking)q('msFold').open=true;
   error(e.message)
  }finally{writing=false;working()}
 }
 q('msSend').onsubmit=e=>{e.preventDefault();transmit(active?.status==='closed'?'reopen':'send')};
 q('msResolve').onclick=()=>{if(confirm('确认结束这张工单？保留期内可以重新打开。')&&keep())transmit('close')};
 q('msMine').onclick=()=>{if(keep()){q('msHistoryNote').textContent='';q('msHistoryFilter').value='';pageCount=1;history()}};
 q('msAskAI').onclick=()=>{if(!writing){box.close();window.MiaoAdvisor.open()}};
 q('msNew').onclick=()=>{if(keep())fresh()};
 q('msRows').onclick=e=>{const id=e.target.closest('[data-ticket]')?.dataset.ticket;if(id){epoch++;busy=false;scroll=true;load(id,true)}};
 q('msRefresh').onclick=()=>{if(mode==='new'&&ready&&!recover){error('提交工单后可以在这里查看回复。');return}load(active?.id||'',true)};
 text.oninput=()=>{if(looksUU(text.value)){moveInvite();return}dirty=!!contact.value||!!nick.value||!!text.value||!!picker.count||manualFields.size>0;recover=null;count();error('');suggest()};
 q('msClose').onclick=()=>box.close();box.addEventListener('cancel',e=>{if(writing)e.preventDefault()});
 box.addEventListener('close',()=>{dismissHistory();closeUU();clearInterval(timer);clearTimeout(copyTimer);epoch++;busy=false;document.body.classList.toggle('lock',!!document.querySelector('dialog[open]'))});
 function open(value='',category='选择和费用',known={},options={}){
  if(box.open||writing)return false;
  const normal=value.trim();
  if((normal||options.fromAdvisor||options.history)&&dirty&&!confirm('切换会清掉当前未发送的草稿和附件，继续吗？'))return false;
  error('');box.showModal();document.body.classList.add('lock');
  if(options.history){clear();q('msHistoryNote').textContent='';q('msHistoryFilter').value='';pageCount=1;paintList([]);history()}
  else if(normal||options.fromAdvisor){
   clear();
   if(options.fromAdvisor)device=options.device||{};
   fresh(normal,category,normal?known:{},!!options.fromAdvisor,!!options.fromOffer)
  }
  else if(dirty&&mode!=='list'){if(active)load(active.id,true);else redraw(null,true)}
  else{
   clear();fresh();ready=false;working();
   load('',true)
  }
  clearInterval(timer);timer=setInterval(()=>{if(document.hidden||writing||busy)return;if(mode==='ticket')load(active.id);else if(mode==='list')history()},4100);
  if(!options.history&&!text.value&&!active&&!nick.value)nick.focus({preventScroll:true});
  return true
 }
 function remember(yes){try{if(yes)localStorage.setItem('miaowu.replyMarker','1');else localStorage.removeItem('miaowu.replyMarker')}catch{}}
 let checking=false;
 async function check(){
  if(checking||box.open||document.hidden)return;
  try{if(!localStorage.getItem('miaowu.replyMarker'))return}catch{return}
  checking=true;
  try{
   const {items}=await api('list');if(box.open)return;
   const on=items.some(t=>t.unread);if(!items.length)remember(false);
   for(const b of document.querySelectorAll('[data-ask-store]')){
    b.classList.toggle('hasNote',on);
    const caption=b.querySelector('.deskCaption');
    if(caption){
     caption.textContent=on?'新回复':'人工客服';
     if(on)b.setAttribute('aria-label','客服有新回复，打开查看');
     else b.removeAttribute('aria-label')
    }
    else if(b.lastChild?.nodeType===3)b.lastChild.textContent=on?'客服有新回复':'人工客服 · 看回复'
   }
  }catch{}finally{checking=false}
 }
 document.addEventListener('click',e=>{if(e.target.closest('[data-ask-store]'))open()});
 document.getElementById('msOldContact')?.addEventListener('click',()=>{
  const fields=['sel','device','message'].map(k=>document.getElementById(k).value.trim()).filter(Boolean);
  const lesson=fields[0]==='使用教学';
  open(fields.join('\n'),lesson?'其他问题':fields[0]==='问题排查'?'售后排查':'安装核对',lesson?{context:'使用方法'}:{})
 });
 document.addEventListener('visibilitychange',()=>{if(document.hidden)return;if(!box.open)check();else if(mode==='ticket')load(active.id,true)});
 setInterval(check,12000);check();
 window.MiaoSupport=Object.freeze({open})
})();
