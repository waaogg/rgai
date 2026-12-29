(()=>{
 'use strict';
 const $=id=>document.getElementById(id);
 const host=$('projects'),modal=$('moDialog'),content=$('moContent');
 if(!host||!modal)return;
 const plans=window.MiaoPrices.items;
 const labels={
  start:['AI 安装与入门教学','从你想做的事开始，选一款适合你的远程服务。'],
  single:['AI 单项服务','从工具接入到账号服务，按需选择一项，向客服咨询。'],
  plus:['自动化与高阶安装','从定时任务到账号和软件配置，按你的需求选择。']
 };
 const legacy={'basic':'start','advanced':'plus','fees':'compare','compare':'film','codex':'gpt','codex/cc':'api','codex/original':'gpt','claude/cc':'api','claude/original':'claude'};
 const esc=s=>String(s??'').replace(/[&<>"']/g,ch=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[ch]));
 const pic=p=>'<img class="mo-cover" src="/offers/'+p.art+'.webp" alt="'+esc(p.alt||'')+'" width="1056" height="594">';
 const price=p=>'<strong class="mo-cost"><span>¥</span>'+p.amount+(p.unit?'<small>'+esc(p.unit)+'</small>':'')+'</strong>';
 const inOffers=()=>document.body.dataset.installView==='projects'&&!host.hidden;
 const buttons=Array.from(host.querySelectorAll('[role=tab]'));
 const base=(k='start')=>'#install'+(k==='start'?'':'/'+k);
 let group='start',opened='',previous=null,detecting;
 let busy=false;
 const rootLink=()=>base(group);
 const address=key=>key==='compare'?base(group==='start'?'fees':group+'/compare'):base(key);
 const isPlan=k=>Object.hasOwn(plans,k);
 const setUrl=(hash,add=false)=>{
  if(location.hash!==hash)history[add?'pushState':'replaceState'](add?{moDialog:true,returnTo:rootLink(),scroll:scrollY}:history.state,'',hash)
 };
 const sendButton=(p,book=false)=>'<button class="'+(book||!p.bookable?'mo-main':'mo-alt')+'" type="button" data-'+(book?'book':'ask')+'="'+p.id+'">'+(book?(p.id==='clock'?'预约沟通':p.id==='lesson'?'预约教学':'预约安装'):p.consultOnly?'咨询客服购买':p.id==='claude'?'先核对授权':p.bookable?'咨询这款':'咨询这项服务')+'</button>';
 function display(groupKey,record){
  group=groupKey;host.dataset.group=group;
  for(const b of buttons){
   const on=b.dataset.group===group;b.setAttribute('aria-selected',String(on));b.tabIndex=on?0:-1;
   $(b.getAttribute('aria-controls')).hidden=!on
  }
  const [title,lead]=labels[group];
  $('moTitle').textContent=title;$('moLead').textContent=lead;
  $('moCompare').lastElementChild.textContent=group==='single'?'收费说明':group==='plus'?'对比三款':'对比四款';
  document.title=title+' · 喵喵屋';
  if(record)setUrl(rootLink());
 }
 function cleanup(){
  for(const video of content.querySelectorAll('video')){video.pause();video.removeAttribute('src');video.load()}
  content.replaceChildren()
 }
 function dismiss({rewrite=true,focus=true}={}){
  const back=previous;
  if(modal.open)modal.close();
  if(rewrite&&inOffers()&&opened){
   if(history.state?.moDialog&&history.state.returnTo===rootLink()){
    // Back from the modal returns to the same tab. Keep any new ticket open.
    history.back()
   }else history.replaceState(null,'',rootLink());
   document.title=labels[group][0]+' · 喵喵屋'
  }
  opened='';previous=null;
  cleanup();document.body.classList.toggle('lock',!!document.querySelector('dialog[open]'));
  if(focus&&back?.isConnected&&back.getClientRects().length)back.focus({preventScroll:true})
 }
 function show(name,body,title,fromURL=false){
  if(!modal.open)previous=document.activeElement;
  cleanup();opened=name;content.innerHTML=body;
  modal.dataset.mode=isPlan(name)?'info':name;
  if(!modal.open)modal.showModal();
  document.body.classList.add('lock');
  modal.scrollTop=0;content.scrollTop=0;
  $('moDialogTitle')?.focus({preventScroll:true});
  if(!fromURL&&inOffers())setUrl(address(name),!history.state?.moDialog);
  if(inOffers())document.title=title+' · 喵喵屋'
 }
 function details(id,fromURL=false){
  const p=plans[id];if(!p)return;
  if(group!==p.section)display(p.section,false);
  const option=p.choices?'<fieldset class="mo-options"><legend>'+esc(p.choiceTitle)+'<small>可选</small></legend>'+p.choices.map(t=>'<label><input type="radio" name="moChoice" value="'+esc(t)+'"><span>'+esc(t)+'</span></label>').join('')+'</fieldset>':'';
  const scope=(p.scope||[p.summary]).map(t=>'<li>'+esc(t)+'</li>').join('');
  const link=p.link?'<a target="_blank" rel="noopener noreferrer" href="'+p.link[1]+'">'+esc(p.link[0])+' ↗</a>':'';
  const terms=p.terms?'<p class="mo-limits">'+esc(p.terms)+'</p>':'';
  const body='<div class="mo-story">'+pic(p)+'<div class="mo-detail-body">'+
   '<div class="mo-name"><h2 id="moDialogTitle" tabindex="-1">'+esc(p.name)+'</h2>'+price(p)+'</div>'+
   '<p class="mo-intent">'+esc(p.goal)+'</p><ul class="mo-scope">'+scope+'</ul>'+option+
   '<div class="mo-terms"><b>费用与服务范围</b><p>'+esc(p.note)+'</p>'+terms+link+'</div>'+
   '</div></div><div class="mo-foot">'+sendButton(p)+(p.bookable?sendButton(p,true):'')+'</div>';
  show(id,body,p.name,fromURL)
 }
 function compare(fromURL=false){
  const one=group==='single',title=one?'单项服务怎么收费？':group==='plus'?'高阶服务对比':'四款入门套餐对比';
  const rows=Object.values(plans).filter(p=>p.section===group);
  const html=rows.map(p=>'<tr><th scope="row"><button data-mo-detail="'+p.id+'">'+esc(p.name)+'<span>'+esc(p.fee)+'</span></button></th><td>'+esc(one?p.summary:p.goal)+'</td><td>'+esc(one?p.note:p.cover)+'</td></tr>').join('');
  show('compare','<div class="mo-dialog-pad"><h2 tabindex="-1" id="moDialogTitle">'+title+'</h2><table class="mo-table"><thead><tr><th>项目与价格</th><th>适合的需求</th><th>'+(one?'服务范围':'订阅与用量')+'</th></tr></thead><tbody>'+html+'</tbody></table><p class="mo-fine">点项目名查看详情。'+esc($('moPanel-'+group).querySelector('.mo-note').textContent)+'</p></div>',title,fromURL);
 
 }
 function guide(fromURL=false){
  const list=[['quick','已有账号，先装一个软件'],['office','合表、改 Word 或做 PPT'],['pair','装两款软件，想含首月订阅'],['code','练习改网页或小项目'],['single','工具接入、账号服务或答疑'],['clock','自动发简报、整理周报'],['gpt','从注册到用上 ChatGPT 和 Codex'],['claude','了解 Claude Code 安装条件']];
  const singles=Object.values(plans).filter(p=>p.section==='single').length;
  show('choose','<div class="mo-dialog-pad"><h2 id="moDialogTitle" tabindex="-1">你想先做什么？</h2><p class="mo-fine">选一个目标，直接看对应服务。</p><div class="mo-pick">'+list.map(([key,goal])=>{
   const p=plans[key];
   return '<button type="button" data-pick="'+key+'"><img alt="" src="/offers/'+(p?.art||'help')+'-sm.webp" width="72" height="50"><span>'+goal+'<b>'+(p?p.name+'　'+p.fee:'查看 '+singles+' 项单项服务')+'</b></span><span aria-hidden="true">›</span></button>'
  }).join('')+'</div></div>','帮我选',fromURL)
 }
 function film(play){
  if(!play&&opened==='film'&&modal.open)return;
  const chapter=[['单机快装',0],['办公实操',5],['量大管饱',10],['编程实操',15],['单项服务',20],['高阶套餐',25]];
  show('film','<div class="mo-film"><h2 id="moDialogTitle" tabindex="-1">32 秒看懂套餐</h2>'+
  '<video controls playsinline preload="metadata" aria-label="套餐视频介绍，画面含完整字幕" poster="/offers/quick.webp" src="/offers/intro.mp4"></video>'+
  '<div class="mo-chapters">'+chapter.map(([name,sec])=>'<button type="button" data-sec="'+sec+'">'+name+'</button>').join('')+'</div><p class="mo-fine">视频无声，点名称可跳到相应片段。</p></div>','套餐视频介绍',!play);
  const v=content.querySelector('video');
  const current=()=>{for(const b of content.querySelectorAll('[data-sec]'))b.setAttribute('aria-pressed',String(+b.dataset.sec===Math.min(25,Math.floor(v.currentTime/5)*5)))};
  v.addEventListener('timeupdate',current);current();
  v.addEventListener('error',()=>{if(modal.open&&opened==='film')content.querySelector('.mo-fine').textContent='视频暂时无法播放。关闭后可用“对比四款”查看文字介绍。'});
  if(play)v.play().catch(()=>{})
 }
 function detect(){
  return detecting ||= Promise.resolve().then(()=>window.MiaoRules.detect()).then(d=>window.MiaoConsult.analyze([],window.MiaoConsult.hints(d),window.MiaoPrices).known).catch(()=>({}))
 }
 async function diagnose(){
  const marker=location.hash;
  const known=await Promise.race([detect(),new Promise(res=>setTimeout(()=>res({}),550))]);
  if(marker===location.hash)window.MiaoSupport.open('我想排查一个使用问题。','售后排查',{stage:'其他或不确定',system:known.system||'其他或不确定',version:known.version||''},{fromOffer:true})
 }
 async function handoff(id,book=false){
  if(busy||!isPlan(id))return;
  busy=true;
  try{
   const p=plans[id],choice=content.querySelector('[name=moChoice]:checked')?.value;
   const intent=book&&p.bookable;
   const focus=p.id==='claude'?'请先帮我核对使用地区、平台授权和订阅权益。':p.id==='fix'?'我想排查已有软件的问题。':p.id==='clock'?'想确认部署环境和任务范围。':'';
   const text=p.consultOnly?'我想购买「'+p.name+'」（'+p.fee+'），请问有现货吗？':
    (intent?'我想预约':'我想咨询')+'「'+p.name+'」（'+p.fee+'）。'+(choice?'这次想选「'+choice+'」。':'')+focus;
   const marker=location.hash;
   const known=p.consultOnly?{}:await Promise.race([detect(),new Promise(res=>setTimeout(()=>res({}),550))]);
   if(!inOffers()||location.hash!==marker)return;
   const mode=intent?'预约咨询':p.id==='fix'?'售后排查':'选择和费用';
   const fields={product:p.label,system:known.system||'其他或不确定',version:known.version||'',goal:choice||''};
   if(mode==='售后排查')fields.stage='其他或不确定';
   if(window.MiaoSupport.open(text,mode,fields,{fromOffer:true})&&modal.open)dismiss({focus:false})
  }finally{busy=false}
 }
 function navigate(){
  if(!inOffers()){if(opened)dismiss({rewrite:false,focus:false});return}
  const raw=location.hash.replace(/^#install\/?/,'');
  const id=Object.hasOwn(legacy,raw)?legacy[raw]:raw;
  display(isPlan(id)?plans[id].section:Object.hasOwn(labels,id.split('/')[0])?id.split('/')[0]:'start',false);
  if(isPlan(id))details(id,true);
  else if(id==='film')film(false);
  else if(['compare','single/compare','plus/compare'].includes(id))compare(true);
  else if(id==='choose')guide(true);
  else{
   if(opened)dismiss({rewrite:false,focus:false});
   if(raw&&!Object.hasOwn(labels,raw))setUrl(rootLink());
  }
 }
 function act(e){
  const b=e.target.closest('button');
  if(!b)return;
  if(b.dataset.group){display(b.dataset.group,true);return}
  if(b.hasAttribute('data-dismiss')){dismiss();return}
  if(b.dataset.moDetail){details(b.dataset.moDetail);return}
  if(b.dataset.book||b.dataset.ask){handoff(b.dataset.book||b.dataset.ask,!!b.dataset.book);return}
  if(b.dataset.pick){
   const k=b.dataset.pick;
   if(k==='single'){display(k,false);dismiss({focus:false});$('moTab-single').focus()}
   else details(k);
   return
  }
  if(b.dataset.sec!==undefined){const v=content.querySelector('video');v.currentTime=+b.dataset.sec;v.play().catch(()=>{});return}
  if(b.id==='moCompare')compare();
  if(b.id==='match')guide();
  if(b.id==='watchDifference')film(true);
  if(b.id==='moCheck')window.InstallCheck.open('consult','');
  if(b.id==='diagnose')diagnose()
 }
 host.addEventListener('click',act);modal.addEventListener('click',e=>{if(e.target===modal)dismiss();else act(e)});
 modal.addEventListener('cancel',e=>{e.preventDefault();dismiss()});
 modal.addEventListener('close',()=>{if(!modal.open&&opened)dismiss({rewrite:false,focus:false})});
 host.querySelector('.mo-tabs').addEventListener('keydown',e=>{
  if(!['ArrowLeft','ArrowRight','Home','End'].includes(e.key))return;
  e.preventDefault();
  const n=buttons.length,i=e.key==='Home'?0:e.key==='End'?n-1:(buttons.indexOf(e.target)+(e.key==='ArrowRight'?1:-1)+n)%n;
  display(buttons[i].dataset.group,true);buttons[i].focus()
 });
 window.addEventListener('hashchange',navigate);
 window.addEventListener('pageshow',e=>{if(e.persisted)navigate()});
 window.MiaoOffers=Object.freeze({view(id='start'){
  if(!isPlan(id)&&!Object.hasOwn(labels,id))id='start';
  if(!inOffers()){location.hash=base(id);return}
  if(isPlan(id))details(id);
  else{display(id,true);$('moTab-'+id).focus();$('moTab-'+id).scrollIntoView({block:'center'})}
 }});
 window.startGuide=(name='',kind=3)=>{
  if(kind===2)return diagnose();
  if(kind===1)return window.MiaoSupport.open('我想了解一对一实操教学。','其他问题',{context:'使用方法'});
  if(!inOffers())location.hash='install/choose';else guide()
 };
 navigate();
})();
