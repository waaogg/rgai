import {items} from '../inbox/offers.mjs';
import {strict as assert} from 'node:assert';

const svg=path=>'<svg viewBox="0 0 24 24" width="21" height="21" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" stroke-width="1.6" aria-hidden="true">'+path+'</svg>';
const icons={
 play:'<circle cx="12" cy="12" r="9.5"/><path d="m10 8 6 4-6 4Z" fill="currentColor" stroke="none"/>',
 compass:'<circle cx="12" cy="12" r="9"/><path d="m16.6 7.4-3 6.2-6.2 3 3-6.2Zm-5 4.2.8.8"/>',
 screen:'<rect x="2" y="4" width="20" height="13" rx="2"/><path d="M12 17v3m-5 0h10M6 8h6m-6 4h10"/>',
 book:'<path d="M12 6Q7 3 2 5v14q5-2 10 1 5-3 10-1V5q-5-2-10 1v14M5 9h4M5 12h4"/>',
 plug:'<path d="m14 6 3-3m1 7 3-3M10 5l9 9M6 14l-4 4 4 4 4-4M11 7l-3 3a5 5 0 0 0 7 7l3-3"/>',
 blocks:'<rect x="3" y="3" width="7" height="7" rx="1.5"/><rect x="3" y="14" width="7" height="7" rx="1.5"/><rect x="14" y="14" width="7" height="7" rx="1.5"/><path d="M17.5 3v7M14 6.5h7"/>',
 user:'<circle cx="10" cy="8" r="4"/><path d="M2 21a8 8 0 0 1 13-6m1 3 2 2 4-5"/>',
 otp:'<rect x="2" y="4" width="20" height="15" rx="3"/><path d="M7 11.5h.01m5 0h.01m5 0h.01" stroke-width="3"/>',
 chat:'<path d="M20 16a2 2 0 0 1-2 2H9l-6 3V6a2 2 0 0 1 2-2h13a2 2 0 0 1 2 2zM7 9h9m-9 4h5"/>',
 tool:'<path d="M21 6a6 6 0 0 1-7.7 7.6L6 21a2.2 2.2 0 0 1-3-3l7.4-7.3A6 6 0 0 1 18 3l-4 4 3 3Z"/>',
 arrow:'<path d="M5 12h14m-6-6 6 6-6 6"/>',
 compare:'<rect x="3" y="4" width="18" height="16" rx="2"/><path d="M3 10h18M12 4v16m-6-2.8h3m6-3h3"/>',
 tick:'<path d="m5 12 4.5 4.5L19 7"/>'
};
const icon=k=>svg(icons[k]);
const fee=p=>`<strong class="mo-cost"><span>¥</span>${p.amount}${p.unit?'<small>'+p.unit+'</small>':''}</strong>`;
const picture=p=>`<img class="mo-shot" loading="lazy" width="600" height="338" src="/offers/${p.art}-sm.webp" srcset="/offers/${p.art}-sm.webp 600w, /offers/${p.art}.webp 1056w" sizes="(min-width: 1060px) ${p.section==='plus'?'32vw':'24vw'}, (min-width: 690px) 45vw, 38vw" alt="${p.alt}">`;
const service=(p)=>`<li><button class="mo-line" type="button" data-mo-detail="${p.id}" aria-haspopup="dialog"><span class="mo-line-icon">${icon(p.icon)}</span><span class="mo-line-text"><b>${p.name}</b><span>${p.summary}</span></span>${fee(p)}${icon('arrow')}</button></li>`;
const card=p=>`<article class="mo-tile mo-${p.id}" data-item="${p.id}">
 <button type="button" class="mo-photo" data-mo-detail="${p.id}" aria-label="了解${p.name}" aria-haspopup="dialog">${picture(p)}${p.tag?'<span class="mo-tag">'+p.tag+'</span>':''}</button>
 <div class="mo-copy">
  <div class="mo-name"><h3>${p.name}</h3>${fee(p)}</div>
  <p class="mo-for">${p.goal}</p>
  <ul>${[p.summary,p.result,p.support].map(t=>'<li>'+icon('tick')+'<span>'+t+'</span></li>').join('')}</ul>
  <div class="mo-actions">
   <button type="button" class="mo-info" data-mo-detail="${p.id}" aria-label="${p.name}服务详情" aria-haspopup="dialog">看详情</button>
   <button type="button" class="mo-main" ${p.bookable?'data-book':'data-ask'}="${p.id}" aria-haspopup="dialog">${p.bookable?(p.id==='clock'?'预约沟通':'预约安装'):'咨询授权'}${icon('arrow')}</button>
  </div>
 </div>
</article>`;
const notes={
 start:'入门套餐均含一台电脑安装。仅 '+items.pair.fee+' 套餐含首月 Go，其他订阅、续费和额外用量另付。提供代充支持。',
 single:'教学按时长收费，排查按问题收费。原套餐答疑期内，原交付范围的问题不重复收费。',
 plus:'预约前请确认设备、使用地区和订阅权益。密码和验证码由本人输入。Claude 服务仅在平台明确授权供号时受理。'
};
const groups=[['start','入门套餐'],['single','单项服务'],['plus','高阶套餐']];
const inGroup=key=>Object.values(items).filter(i=>i.section===key);
const panel=key=>{
 const list=inGroup(key);
 if(key==='single'){
  const columns=['工具接入、资料与排查','账号服务、答疑与教学'];
  return `<div class="mo-menu">${columns.map((name,i)=>`<section><h3>${name}</h3><ul>${(i?list.slice(4):list.slice(0,4)).map(service).join('')}</ul></section>`).join('')}</div>`
 }
 return `<div class="mo-grid">${list.map(card).join('')}</div>`;
};
function markup(full){
 return `<section id="projects" class="mo-store" aria-labelledby="moTitle" hidden>
 <div class="mo-scene">
  <div class="mo-intro">
   <h1 id="moTitle" tabindex="-1">AI 安装与入门教学</h1>
   <p id="moLead">从你想做的事开始，选一款适合你的远程服务。</p>
   <div class="mo-film-tools"><button id="watchDifference" type="button" aria-haspopup="dialog">${icon('play')}看套餐介绍 <small>32 秒</small></button>
   <button type="button" id="match" aria-haspopup="dialog">${icon('compass')}帮我选</button></div>
  </div>
 </div>
 <div class="mo-body">
  <div class="mo-bar">
   <div role="tablist" aria-label="服务分类" class="mo-tabs">${groups.map(([id,name],i)=>`<button type="button" role="tab" id="moTab-${id}" aria-selected="${!i}" aria-controls="moPanel-${id}" tabindex="${i?-1:0}" data-group="${id}">${name}<small>${inGroup(id).length}</small></button>`).join('')}</div>
   <button class="mo-compare" type="button" aria-haspopup="dialog" id="moCompare">${icon('compare')}<span>对比四款</span></button>
  </div>
  ${groups.map(([id],i)=>`<div class="mo-panel" id="moPanel-${id}" role="tabpanel" aria-labelledby="moTab-${id}"${i?' hidden':''}>${panel(id)}<p class="mo-note">${notes[id]}</p></div>`).join('')}
  <div class="mo-bottom">
    <img loading="lazy" src="/offers/help-sm.webp" width="112" height="76" alt="湖边书房的黑猫与客服耳机">
    <div><strong>还不确定电脑能不能装？</strong><p>先核对设备，或把想做的事告诉客服。</p></div>
    <div class="mo-support"><button type="button" id="moCheck" aria-haspopup="dialog">${icon('screen')}核对设备</button><button type="button" id="diagnose" aria-haspopup="dialog">${icon('tool')}问题排查</button>
    <button type="button" data-ask-store aria-haspopup="dialog" class="mo-human">${icon('chat')}<span class="deskCaption">人工客服</span><span class="deskHint"> · 看回复</span></button></div>
  </div>
  ${full?'':'<a class="mo-home" href="/">回到首页</a>'}
 </div>
</section>
<dialog id="moDialog" aria-labelledby="moDialogTitle"><div class="mo-dialog-shell"><button class="mo-x" type="button" aria-label="关闭" data-dismiss><svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="m6 6 12 12M6 18 18 6"/></svg></button><div id="moContent"></div></div></dialog>
`;
}
// Replace only the public storefront. Preserve the homepage picture, learning,
// journal, scene selector, help window and the signed visitor identity.
export function storefront(source,full){
 let s=source;
 const start=s.indexOf('<section id="projects"'),end=s.indexOf('<section id="edition"',start);
 assert(start>0&&end>start,'missing storefront root');
 s=s.slice(0,start)+markup(full)+s.slice(end);
 const old=s.indexOf('(function installConsultation('),tail='})(lineUp,showroomAssets);';
 const last=s.indexOf(tail,old);
 assert(old>0&&last>old,'missing former storefront script');
 s=s.slice(0,old)+s.slice(last+tail.length);
 // Legacy product URLs resolve through the new catalogue. Do not start the retired film.
 const path='let path=location.hash.slice(1);';
 assert(s.includes(path));
 s=s.replace(path,path+"\n if(event?.type==='hashchange' && document.body.dataset.installView==='projects' && (path==='install'||path.startsWith('install/')))return;\n if(path.startsWith('install/'))path='install';");
 if(full){
  s=s.replace("$('#match').onclick=()=>startGuide('',3);",'').replace("$('#diagnose').onclick=()=>startGuide('',2);",'')
    .replace('一次性安装费　入门版 ¥99　·　进阶版 ¥299','<a href="#install">远程安装与教学 · 查看全部套餐</a>')
    .replace('服务费和工具费分开算','安装、教学和售后')
    .replace('安装费按版本一次收取，模型用量费或会员订阅费另计。','选择你需要的服务，预约远程安装和教学。')
    .replace(/<meta name="description" content="[^"]+">/,'<meta name="description" content="喵喵屋提供 AI 远程安装、办公与编程实操教学、单项支持、预约和售后服务。">');
 }else{
  s=s.replace('RGAI 喵喵屋 · AI 安装</title>','AI 安装与教学套餐 · 喵喵屋</title>')
     .replace('<meta name="robots" content="noindex,nofollow">','<meta name="robots" content="noindex,nofollow"><meta name="description" content="对比喵喵屋 AI 安装与教学套餐，选择单机快装、办公实操、双软件订阅、编程实操或单项服务。">')
     .replace('<a class="brand" href="#install"','<a class="brand" href="/"').replace('RGAI 喵喵屋，返回 AI 安装方案对比','RGAI 喵喵屋，返回首页');
 }
 s=s.replace('</head>','<link rel="stylesheet" href="/installation/offers.css"></head>');
 return s.replace(/<\/body>\s*<\/html>\s*$/i,'<script src="/installation/offers.js"></script></body></html>');
}
