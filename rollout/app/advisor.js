(function advisor(){
 'use strict';
 if(document.getElementById('aiConsult'))return;
 const rules=window.MiaoConsult,prices=window.MiaoPrices;
 // The launcher stays outside the page sections. No message, model call or
 // device lookup is triggered by rendering it or moving it to the other edge.
 const dock=document.createElement('div');dock.id='aiDock';
 dock.innerHTML=`<button type="button" id="aiBubble" data-ai-consult aria-haspopup="dialog" aria-controls="aiConsult" aria-expanded="false" aria-label="打开 AI 咨询">
  <svg class="aiMark" viewBox="0 0 48 48" fill="none" stroke="currentColor" stroke-width="1.95" stroke-linejoin="round" stroke-linecap="round" aria-hidden="true">
   <path d="M31.7 10.9c-2.6-.8-5.2-1.1-8.1-1.1C13.1 9.8 6 15.4 6 24.1c0 4.5 2 8.1 5.8 10.5l-1.1 6 7.8-3.6c1.8.4 3.6.6 5.5.6 10.3 0 17.2-5.7 17.2-13.7 0-2.5-.5-4.8-1.7-6.7"/>
   <path d="m14.5 29 4.7-11.3h1.4L25.1 29m-8.9-3.6h7.3M28.2 17.7h5m-2.5 0V29m-2.5 0h5" stroke-width="2.35"/>
   <path fill="currentColor" stroke-width=".85" d="M37.1 3.7c.9 4.6 1.7 5.6 6.3 6.5-4.6 1-5.4 2-6.3 6.6-1-4.6-1.9-5.6-6.5-6.6 4.6-.9 5.5-1.9 6.5-6.5Z"/>
  </svg>
  <svg class="aiDown" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m5 9 7 7 7-7"/></svg>
  <span class="aiHint" aria-hidden="true">AI 咨询</span>
 </button>`;
 const bubble=dock.firstElementChild;
 document.body.append(dock);
 const box=document.createElement('dialog');
 box.id='aiConsult';box.setAttribute('aria-labelledby','aiTitle');
 box.innerHTML=[
  '<div class="aiHead"><img src="/entry/mark.webp" alt="" width="40" height="40"><div><h2 id="aiTitle" tabindex="-1">AI 小助手</h2><small id="aiMode">喵喵屋 · 安装与售后</small></div>',
  '<button type="button" id="aiStaff">转人工</button><button type="button" id="aiClose" aria-label="收起 AI 咨询" title="收起并保留对话"><svg width="21" height="21" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m5 9 7 7 7-7"/></svg></button></div>',
  '<div id="aiFlow" tabindex="0" aria-label="咨询记录"><div id="aiWelcome">',
  '<h3>想了解哪一步？</h3><p>选个问题，或直接说说你想做的事。</p>',
  '<div id="aiStarters"><button type="button">这台电脑能装吗？</button><button type="button">安装怎么收费？</button>',
  '<button type="button">想写代码，选哪款？</button><button type="button">登录失败怎么办？</button></div><button type="button" id="aiVideo" hidden><svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" aria-hidden="true"><circle cx="12" cy="12" r="9.5"/><path d="m10 8 6 4-6 4Z" fill="currentColor" stroke="none"/></svg>32 秒看懂套餐</button></div>',
  '<div id="aiLog" role="log" aria-live="polite" aria-relevant="additions text"></div></div>',
  '<div class="aiComposer"><div class="aiTools"><button type="button" id="aiDevice" hidden></button>',
  '<button type="button" id="aiHistory">我的工单</button><button type="button" id="aiClear" hidden>清空</button></div>',
  '<form id="aiSend"><textarea id="aiQuestion" aria-label="咨询问题" aria-describedby="aiNotice" rows="1" maxlength="360" placeholder="输入你的问题…" enterkeyhint="send"></textarea>',
  '<button type="submit" id="aiSubmit">发送</button></form><p id="aiError" role="alert" hidden></p>',
  '<p id="aiNotice"></p></div>'
 ].join('');
 document.body.append(box);
 const $=id=>box.querySelector('#'+id);
 const input=$('aiQuestion'),log=$('aiLog'),flow=$('aiFlow');
 const line=(tag,cls,text)=>{const el=document.createElement(tag);el.className=cls;el.textContent=text;return el};
 let session='',questions=[],modelQuestions=[],device={},useHint=true,hintRead,run=null,ready=null,checking=false,latest=null;
 const context=()=>useHint?device:{};
 const analyze=qs=>rules.analyze(qs,context(),prices);
 function note(msg=''){$('aiError').textContent=msg;$('aiError').hidden=!msg}
 function privacy(){
  $('aiMode').textContent=ready===false?'站内解答':'喵喵屋 · 安装与售后';
  $('aiNotice').textContent=ready===false?'当前仅使用站内规则。请勿填写账号、密码或联系方式。':
    '发送后，OpenCode Go 的 DeepSeek 可处理最近 4 条提问'+(useHint?'及系统与架构提示':'')+'。此咨询窗口不传工单和附件。人工工单另行设置，请勿填写隐私。';
 }
 function displayDevice(){
  const label=rules.describe(device),b=$('aiDevice');
  const described=rules.describe(analyze(questions).device);
  b.hidden=!label;
  b.textContent=useHint?(described&&described!==label?'按提问 · '+described:'本机可能是 '+label)+' ×':'使用本机提示';
  b.setAttribute('aria-pressed',String(useHint));b.title=useHint?'不用这台电脑的信息':'使用浏览器提供的系统和架构提示';
  privacy()
 }
 function tail(){flow.scrollTop=$('aiWelcome').hidden?flow.scrollHeight:0}
 function compose(){
  input.style.height='auto';input.style.height=Math.min(input.scrollHeight,96)+'px';
  $('aiSubmit').disabled=!run&&!input.value.trim();
  $('aiSubmit').textContent=run?'停止':'发送';
  $('aiClear').hidden=!questions.length&&!run;
 }
 function finish(job,result){
  if(run!==job)return;
  clearTimeout(job.timer);run=null;
  const {body,label,question,plan}=job;
  if(result?.source==='model'&&!rules.consistent(plan,result.answer))result=null;
  const ai=result?.source==='model';
  latest=result||null;
  questions=[...questions,question].slice(-4);
  displayDevice();
  if(ai)modelQuestions=[...modelQuestions,question].slice(-3);
  label.textContent=ai?'DeepSeek · 仅供参考':result?.reason==='busy'?'AI 繁忙 · 站内解答':
   result?.reason==='disabled'?'站内解答':result?.reason==='staff'?'人工服务':result?.reason==='stop'?'已停止 · 站内解答':'AI 暂不可用 · 站内解答';
  body.removeAttribute('aria-busy');body.replaceChildren(label);
  const tip=result?.reason==='staff'?result.tip:plan.tip;
  if(ai&&result.answer)body.append(line('p','aiText',result.answer));
  if(!ai||plan.blocked||plan.offer||['plan','cost','booking','device'].includes(plan.kind))
   body.append(line('p',ai?'aiRule':'aiText',tip));
  const act=line('div','aiActions','');
  function offer(text,action){
   const button=line('button','',text);button.type='button';button.onclick=action;act.append(button)
  }
  if(plan.kind==='device'&&!plan.blocked)offer('核对电脑',()=>{box.close();window.InstallCheck.open('consult',plan.key,plan.device)});
  if(window.MiaoOffers&&!plan.staff&&!plan.existing&&['cost','plan'].includes(plan.kind)&&!document.querySelector('dialog[open]:not(#aiConsult)')){
   offer(plan.offer?'看服务详情':'查看套餐',()=>{box.close();window.MiaoOffers.view(plan.offer||plan.section)})
  }
  if(plan.existing||result?.existing)offer('查看我的工单',history);
  else offer(plan.kind==='booking'?'填写预约意向':result?.handoff?'请客服接手':'转人工',()=>handoff(plan.kind==='booking'));
  body.append(act);compose();tail();
  if(!box.open&&result?.reason!=='stop')bubbleState(false,true);
 }
 function stop(){
  if(!run)return;
  const job=run;job.ctrl.abort();finish(job,{reason:'stop'})
 }
 function reset(){
  stop();session='';questions=[];modelQuestions=[];latest=null;input.value='';useHint=true;
  $('aiWelcome').hidden=false;log.replaceChildren();note();displayDevice();compose()
 }
 function history(){
  if(window.MiaoSupport.open('','选择和费用',{},{history:true}))box.close()
 }
 function handoff(requestSlot=false){
  // The visitor can transfer a draft, including a question still in progress.
  // Keep the current conversation if they cancel replacing an unsent ticket.
  const extra=input.value.trim();
  if(extra&&rules.privateText(extra)){note(rules.privacyHint);input.focus();return}
  const recent=[...questions,run?.question,extra].filter(Boolean).slice(-4);
  const plan=analyze(recent);
  let topic=(!extra&&!run&&!plan.explicit&&latest?.topic)||plan.topic;
  if(topic==='预约咨询'&&!requestSlot&&(!plan.known.date||!plan.known.period))topic='其他问题';
  const useful=recent.filter(s=>!/^(?:转接?|找|请|我要)?(?:人工|客服|人工客服|真人)[。！!？?]*$/.test(s.trim()));
  const text=useful.slice(-3).join('\n');
  if(window.MiaoSupport.open(text,topic,plan.known,{fromAdvisor:true,device:context()})){
   stop();box.close()
  }
 }
 async function submit(){
  if(run)return stop();
  const question=input.value.trim();
  if(!question)return input.focus();
  note();
  if(rules.history(question))return history();
  if(rules.privateText(question)){note(rules.privacyHint);input.focus();return}
  if(rules.needsStaff(question))return handoff();
  const recent=[...modelQuestions,question],plan=analyze(ready===false?[...questions,question].slice(-4):recent);
  const mine=line('p','aiMine',question),body=line('div','aiReply',''),label=line('small','aiLabel','正在整理建议…');
  const job={ctrl:new AbortController(),question,body,label,plan};run=job;
  $('aiWelcome').hidden=true;
  log.querySelectorAll('.aiActions').forEach(el=>el.remove());
  body.setAttribute('aria-busy','true');body.append(label);
  if(plan.explicit)body.append(line('p','aiText',plan.tip));
  log.append(mine,body);input.value='';compose();tail();
  if(plan.staff)return finish(job,{reason:'staff',tip:plan.tip,handoff:true});
  if(ready===false)return finish(job,{reason:'disabled'});
  job.timer=setTimeout(()=>job.ctrl.abort(),19000);
  try{
   // Do not wait for a slow UA implementation before showing or accepting input.
   await Promise.race([hintRead,new Promise(resolve=>setTimeout(resolve,150))]);
   if(run!==job)return;
   job.plan=analyze(recent);
   const res=await fetch('/support/api/consult',{method:'POST',credentials:'same-origin',cache:'no-store',
    signal:job.ctrl.signal,headers:{'Content-Type':'application/json'},
    body:JSON.stringify({questions:recent,device:['device','booking','support'].includes(job.plan.kind)?context():{},session,allowModel:true})});
   const result=await res.json();
   if(run!==job)return;
   if(!res.ok&&[400,413,422].includes(res.status)){
    clearTimeout(job.timer);run=null;mine.remove();body.remove();
    if(!input.value)input.value=question;
    $('aiWelcome').hidden=!!questions.length;note(result.error);compose();input.focus();return
   }
   finish(job,res.ok&&result?.source?result:{reason:res.status===429?'busy':'unavailable'});
  }catch{finish(job,null)}
 }
 function open(draft=''){
  if(box.open)return;
  if(draft&&!input.value.trim())input.value=draft.slice(0,360);
  session||=crypto.randomUUID();
  document.querySelectorAll('video').forEach(v=>v.pause());
  const nested=!!document.querySelector('dialog[open]'),modal=compact.matches||nested||matchMedia('(pointer:coarse)').matches;
  $('aiVideo').hidden=nested||!document.getElementById('watchDifference');
  box.toggleAttribute('data-sheet',modal);bubbleState(true);
  // Touch users can choose a shortcut before summoning the keyboard.
  const typing=!compact.matches&&!matchMedia('(pointer:coarse)').matches;
  input.toggleAttribute('autofocus',typing);
  $('aiTitle').toggleAttribute('autofocus',!typing);
  if(modal){box.showModal();document.body.classList.add('lock')}else box.show();
  (typing?input:$('aiTitle')).focus({preventScroll:true});
  compose();displayDevice();alignPanel();tail();
  hintRead||=window.MiaoRules.detect().then(h=>{
   device=rules.hints(h);displayDevice();
   if(h.mobile)$('aiStarters').firstElementChild.textContent='我的电脑能装吗？'
  });
  if(ready===null&&!checking){
   checking=true;
   fetch('/support/api/consult',{cache:'no-store',credentials:'same-origin'})
    .then(r=>r.ok?r.json():null).then(data=>{if(data){ready=data.enabled;privacy()}})
    .catch(()=>{}).finally(()=>{checking=false})
  }
 }
 $('aiSend').onsubmit=e=>{e.preventDefault();submit()};
 input.oninput=()=>{note();compose()};
 input.onkeydown=e=>{
  if(e.key==='Enter'&&!e.isComposing&&e.keyCode!==229&&!e.shiftKey){e.preventDefault();if(!run)submit()}
 };
 $('aiStarters').onclick=e=>{if(e.target.tagName==='BUTTON'&&!run){input.value=e.target.textContent;submit()}};
 $('aiStaff').onclick=()=>handoff();$('aiHistory').onclick=history;
 $('aiDevice').onclick=()=>{useHint=!useHint;displayDevice()};
 $('aiClear').onclick=()=>{reset();session=crypto.randomUUID();input.focus()};
 $('aiClose').onclick=()=>{box.close();if(!document.querySelector('dialog[open]'))bubble.focus({preventScroll:true})};
 $('aiVideo').onclick=()=>{box.close();document.getElementById('watchDifference')?.click()};
 const compact=matchMedia('(max-width:680px), (max-height:480px)');
 const book=document.getElementById('openBook');
 let pin=null,drag=null,skipClick=false,queued=false;
 function bubbleState(open,unread=false){
  bubble.setAttribute('aria-expanded',String(open));
  bubble.toggleAttribute('data-new',unread);
  bubble.setAttribute('aria-label',open?'收起 AI 咨询':unread?'AI 咨询有新回复，打开对话':'打开 AI 咨询');
  bubble.querySelector('.aiHint').textContent=open?'收起对话':unread?'查看新回复':'AI 咨询'
 }
 function alignPanel(){
  if(!box.open||box.matches(':modal'))return;
  const r=bubble.getBoundingClientRect(),bounds=dock.getBoundingClientRect();
  const w=box.offsetWidth,h=box.offsetHeight;
  const left=dock.dataset.edge==='left'?bounds.left:bounds.right-w;
  // The usual position is just above the bubble. A dragged launcher can
  // move up the screen; keep both it and the panel controls in reach.
  let x=left,y=r.top-h-12;
  if(y<12){
   y=Math.max(12,Math.min(innerHeight-h-12,r.top-h/2));
   x=dock.dataset.edge==='left'?r.right+12:r.left-w-12;
  }
  box.style.setProperty('--ai-left',Math.round(Math.max(10,Math.min(innerWidth-w-10,x)))+'px');
  box.style.setProperty('--ai-top',Math.round(y)+'px')
 }
 function place(){
  queued=false;
  if(drag)return;
  const bounds=dock.getBoundingClientRect(),size=bubble.offsetWidth;
  if(!size)return;
  const span=Math.max(0,bounds.height-size);
  const home=document.body.classList.contains('on-home');
  let edge=pin?.edge||'right',offset=pin?pin.y*span:span;
  // The notebook is a real link at a different position in each painting.
  // Also leave the three doors alone on short landscape screens.
  // Measure the actual controls, not their full-width rows. On a short
  // phone the empty space either side of the contact button is valuable.
  const controls=home?'.doors a':[
   '#fv-intent button','#appChoices a','#projects .ic-switch button','.install-help button',
   '#match','#watchDifference','.mo-actions button','.mo-support button','.mo-name','.mo-for','.mo-copy li','.mo-line-text','.mo-line .mo-cost','.mo-tabs button','#moCompare','.mo-note','.mo-tag','.mo-home','.stage-card .fact','.stage-card .stage-title > *','.stage-card .stage-mini','.stage-card .stage-cta',
   '.channelnav a','.tabs button','#try','#copyPrompt','.club-modes button',
   '.film-cover-action','footer a','footer button'
  ].join(',');
  const blocks=[...document.querySelectorAll('body>header a,body>header button,'+controls)];
  if(home&&book)blocks.push(book);
  const gap=home?9:4;
  const rects=blocks.map(node=>node.getBoundingClientRect()).filter(r=>r.width&&r.height&&r.bottom>=0&&r.top<=bounds.bottom+gap);
  const blocked=(side,y)=>{
   const x=side==='right'?bounds.right-size:bounds.left,top=bounds.top+y;
   return rects.some(r=>x<r.right+gap&&x+size>r.left-gap&&top<r.bottom+gap&&top+size>r.top-gap)
  };
  if(blocked(edge,offset)){
   // Find the closest free edge. A 1px search need only consider the
   // boundaries of the obstructions, including narrow gaps on phones.
   const other=edge==='left'?'right':'left';
   const options=[offset,0,span];
   for(const r of rects){
    options.push(Math.floor(r.top-bounds.top-size-gap),Math.ceil(r.bottom-bounds.top+gap))
   }
   options.sort((a,b)=>Math.abs(a-offset)-Math.abs(b-offset));
   for(const y of options){
    if(y<0||y>span)continue;
    if(!blocked(edge,y)){offset=y;break}
    if(!blocked(other,y)){edge=other;offset=y;break}
   }
  }
  dock.dataset.edge=edge;
  bubble.style.setProperty('--ai-offset',Math.round(offset)+'px');
  bubble.style.removeProperty('--ai-drag');
  alignPanel()
 }
 function schedulePlace(){if(!queued){queued=true;requestAnimationFrame(place)}}
 const updateVideo=()=>{
  dock.toggleAttribute('data-playing',[...document.querySelectorAll('video')].some(v=>!v.paused&&!v.ended&&v.getClientRects().length));
  schedulePlace()
 };
 // A closing video dialog can detach its media before the queued pause event bubbles.
 for(const evt of ['play','pause','ended','emptied','close'])document.addEventListener(evt,updateVideo,true);
 window.addEventListener('resize',schedulePlace);
 window.addEventListener('pageshow',updateVideo);
 window.addEventListener('hashchange',()=>{if(box.open)box.close();requestAnimationFrame(updateVideo)});
 window.addEventListener('scroll',()=>{if(!box.open)schedulePlace()},{passive:true});
 if('ResizeObserver' in window){
  const sizes=new ResizeObserver(schedulePlace);
  for(const el of [dock,book,document.querySelector('main'),document.getElementById('projects'),...document.querySelectorAll('#projects .mo-panel')])if(el)sizes.observe(el)
 }
 if(book)new MutationObserver(schedulePlace).observe(book,{attributes:true,attributeFilter:['style']});
 bubble.addEventListener('pointerdown',e=>{
  if(!e.isPrimary||e.button!==0||box.open)return;
  const r=bubble.getBoundingClientRect();
  drag={id:e.pointerId,x:e.clientX,y:e.clientY,dx:e.clientX-r.left,dy:e.clientY-r.top,moved:false};
  skipClick=false;bubble.setPointerCapture(e.pointerId)
 });
 bubble.addEventListener('pointermove',e=>{
  if(!drag||drag.id!==e.pointerId)return;
  if(!drag.moved&&Math.hypot(e.clientX-drag.x,e.clientY-drag.y)<8)return;
  drag.moved=true;dock.setAttribute('data-moving','');
  const bounds=dock.getBoundingClientRect(),size=bubble.offsetWidth;
  const x=Math.max(0,Math.min(bounds.width-size,e.clientX-drag.dx-bounds.left));
  const y=Math.max(0,Math.min(bounds.height-size,e.clientY-drag.dy-bounds.top));
  bubble.style.setProperty('--ai-drag',x+'px');bubble.style.setProperty('--ai-offset',y+'px');
  drag.pin={edge:x+size/2<bounds.width/2?'left':'right',y:y/Math.max(1,bounds.height-size)}
 });
 function drop(e){
  if(!drag||drag.id!==e.pointerId)return;
  if(drag.moved){
   if(e.type==='pointerup')pin=drag.pin;
   skipClick=true
  }
  drag=null;dock.removeAttribute('data-moving');place()
 }
 for(const evt of ['pointerup','pointercancel','lostpointercapture'])bubble.addEventListener(evt,drop);
 bubble.addEventListener('click',e=>{
  if(skipClick&&e.detail){skipClick=false;return}
  if(box.open)box.close();else open()
 });
 function dismissOutside(e){
  if(box.open&&!box.matches(':modal')&&!box.contains(e.target)&&!bubble.contains(e.target))box.close()
 }
 document.addEventListener('pointerdown',dismissOutside,true);
 document.addEventListener('focusin',dismissOutside,true);
 document.addEventListener('keydown',e=>{
  if(e.key==='Escape'&&box.open&&!e.isComposing){
   e.preventDefault();box.close();if(!document.querySelector('dialog[open]'))bubble.focus({preventScroll:true})
  }
 });
 box.addEventListener('click',e=>{
  if(e.target!==box)return;
  const r=box.getBoundingClientRect();
  if(e.clientX<r.left||e.clientX>r.right||e.clientY<r.top||e.clientY>r.bottom)box.close()
 });
 box.addEventListener('close',()=>{
  if(box.open)return;
  bubbleState(false,bubble.hasAttribute('data-new'));
  document.body.classList.toggle('lock',!!document.querySelector('dialog[open]:modal'));
  schedulePlace()
 });
 compact.addEventListener?.('change',()=>{
  // A rotation or on-screen keyboard should never dismiss a conversation.
  // Keep open sheets modal until the visitor dismisses them.
  if(compact.matches&&box.open&&!box.matches(':modal')){
   box.close();box.setAttribute('data-sheet','');box.showModal();document.body.classList.add('lock')
  }
  schedulePlace()
 });
 place();
 // Some phones resize only the visual viewport when showing the keyboard.
 const viewport=window.visualViewport;
 if(viewport){
  const fit=()=>{
   const small=viewport.scale<=1.01&&viewport.height<innerHeight-80;
   for(const dialog of [box,document.getElementById('miaSupport')]){
    dialog.toggleAttribute('data-keyboard',small);
    if(small){
     dialog.style.setProperty('--keyboard-top',Math.round(viewport.offsetTop+4)+'px');
     dialog.style.setProperty('--keyboard-height',Math.max(100,Math.floor(viewport.height-8))+'px');
    }
   }
  };
  viewport.addEventListener('resize',fit);viewport.addEventListener('scroll',fit);
  fit();
 }
 window.MiaoAdvisor=Object.freeze({open,reset});
})();
