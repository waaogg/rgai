/* Public edition. The private editor and demo login have no routes on this host. */
import {prices} from '../inbox/intake.mjs';
import assert from 'node:assert/strict';

// Only the public portal is paused. The private editor and stored entries stay intact.
const pauseLearningAndJournal=true;
function pauseSections(html){
 const status='<span class="portal-status"><svg aria-hidden="true" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"><rect x="5" y="10" width="14" height="11" rx="3"/><path d="M8 10V7a4 4 0 0 1 8 0v3m-4 5v2"/></svg>暂未开放</span>';
 const style=`<style id="portal-paused">
 .hero .doors .portal-paused{pointer-events:none;color:var(--muted)}
 .hero .doors .portal-paused .spot{color:inherit}
 .portal-status{display:inline-flex;gap:.4em;align-items:center;white-space:nowrap;font-weight:500;font-size:clamp(12px,1vw,15px);letter-spacing:.04em}
 .portal-status svg{width:1.2em;height:1.2em}
 </style>`;
 const route='if(Object.hasOwn(legacy,path))path=legacy[path];';
 const guard=`if(['learn','growth','ai','study'].includes(path.split('/')[0])){
  path='home';history.replaceState(history.state,'','#home');
 }`;
 const out=html
  .replace(/<a href="#(learn|growth)"><span class="spot">([\s\S]*?<\/strong>)<small>[^<]*<\/small><\/span><svg class="go-in"[^>]*>[\s\S]*?<\/svg>/g,
   (_,key,iconAndTitle)=>'<a class="portal-paused" role="link" aria-disabled="true"><span class="spot">'+iconAndTitle+
    '<small>'+(key==='learn'?'实操示例与练习':'记录用 AI 做成的小事')+'</small></span>'+status)
  .replace(/<a (?:class="textlink" )?href="#(?:learn|growth)">[^<]*<\/a>/g,'')
  .replace("noteDialog.querySelector('a').onclick=()=>noteDialog.close();",'')
  .replace('aria-label="喵喵屋三个入口"','aria-label="喵喵屋栏目"')
  .replace('<section id="community"','<section hidden id="community"')
  .replace(route,route+'\n '+guard)
  .replace('</head>',style+'</head>');
 assert.equal(out.split('class="portal-paused"').length,3,'expected two paused portals');
 assert(out.includes(guard)&&!out.includes("noteDialog.querySelector('a')"),'check public route and notebook');
 assert(!/href="#(?:learn|growth|ai|study)(?:\/|")/.test(out),'active link to a paused section');
 return out;
}

// Show the decision and both kinds of cost before introducing model names.
// Keep the existing card geometry and the different row order in both inputs.
function planOverview(html){
 const names={'工具费':'适合谁','模型':'单款安装费','接入方式':'后续使用费'};
 const facts={'按量计费':'偶尔使用','订阅 / 额度':'有官方账号','DeepSeek 等':prices.basic,'GPT 或 Claude':prices.advanced,'CC Switch':'按量计费','官方账号':'订阅 / 额度'};
 return html.replace(/<span class="fact"><span class="small-fact" aria-hidden="true">([^<]+)<\/span>([^<]+)<\/span>/g,
  (raw,label,value)=>Object.hasOwn(names,label)&&Object.hasOwn(facts,value)?
   '<span class="fact"><span class="small-fact" aria-hidden="true">'+names[label]+'</span>'+facts[value]+'</span>':raw)
  .replace(/<div class="differences" aria-hidden="true">[^\n]*?<\/div>/,block=>block.replace(/>(工具费|模型|接入方式)</g,(_,label)=>'>'+names[label]+'<'))
  .replace('aria-label="入门版。Codex','aria-label="入门版，适合偶尔使用。单款安装费 '+prices.basic+'。Codex')
  .replace('aria-label="进阶版。ChatGPT','aria-label="进阶版，适合有官方账号的用户。单款安装费 '+prices.advanced+'。ChatGPT')
}
export function publish(html,full) {
 let s=html
  .replace(/<form method="post" action="\/leave">[\s\S]*?<\/form>/g,'')
  .replace(/<span>试用不收款<\/span><a class="ic-other"[^>]*>.*?<\/a>/g,full?'':'<a class="ic-other" href="/">回到首页</a>')
  .replaceAll('测试预览 · 文字只存当前标签页，视频只在本次打开期间预览。','手记只保存在当前浏览器。')
  .replaceAll('私人预览 · 同一账号可保存文字和视频。单个视频不超过 80 MB，建议用 MP4。','个人手记只保存在当前浏览器。')
  .replaceAll('测试预览 · 打卡和讨论只存当前标签页，请勿填写私人信息。','仅自己可见，记录保存在当前浏览器。清除站点数据会一并删除。')
  .replaceAll('私人预览','本机记录')
  .replaceAll('想先按量试用','想先按量使用')
  .replaceAll('<span class="small-fact" aria-hidden="true">工具费</span>按用量计费','<span class="small-fact" aria-hidden="true">工具费</span>按量计费')
  .replaceAll('<span class="small-fact" aria-hidden="true">工具费</span>看套餐和额度','<span class="small-fact" aria-hidden="true">工具费</span>订阅 / 额度')
  .replaceAll('好友试用','安装咨询')
  .replaceAll('试用版','安装服务')
  .replaceAll('喵喵屋 · 好友','喵喵屋 · 安装')
  .replaceAll('咨询 AI 安装','安装方案与预约')
  .replaceAll('成长社群','成长手记')
  .replaceAll('让 AI 融入生活，记录成长，展示自己','记录用 AI 做成的每一件小事')
  .replaceAll('社群动态','我的成长记录')
  .replaceAll('发讨论','写心得').replaceAll('保存讨论','保存心得')
  .replaceAll('我 · 讨论','我的心得')
  .replaceAll("document.title=home?'RGAI 喵喵屋 · AI 安装、学习与成长'","document.title=home?'喵喵屋 · AI 安装咨询、预约与售后'")
  .replace('[...s.data.posts,s.data.sample].forEach','[...s.data.posts].forEach')
  .replaceAll("sessionStorage.getItem('rgai-'","localStorage.getItem('rgai-'")
  .replaceAll("sessionStorage.setItem('rgai-'","localStorage.setItem('rgai-'")
  .replaceAll("edit.textContent=study?'写手记':'编辑讲解';","edit.dataset.journal=String(!!study);edit.textContent='写手记';")
  .replace('id="edit">编辑讲解','id="edit">写手记')
  .replace('可以这样问 AI','提示词示例')
  // Use the selected lesson itself as the draft. Keep the old form as a
  // fallback for a page where the support bundle failed to load.
  .replace('$("#try").onclick=()=>{','$("#try").onclick=()=>{if(window.MiaoSupport)return window.MiaoSupport.open("使用教学 · "+examples[selected].learn,"其他问题",{context:"使用方法"});')
  .replaceAll('个人试用','安装咨询')
  .replaceAll('测试站','本站')
  .replaceAll('试用不收款','咨询与预约')
  .replaceAll(' AI 工具这么多，哪一款适合你？',' 选方案、查设备、预约安装')
  .replaceAll('AI 工具这么多，哪一款适合你？','选方案、查设备、预约安装')
  .replaceAll('button id="manageVideo"','button disabled id="manageVideo"');
 s=planOverview(s);
 if(full){
  if(pauseLearningAndJournal)s=pauseSections(s);
  s=s.replace('<div class="topright">','<div class="topright"><button type="button" class="directDesk" data-ask-store aria-haspopup="dialog"><span class="deskCaption">人工客服</span><span class="deskHint"> · 看回复</span></button>')
   .replace('<title>RGAI 喵喵屋 · AI 安装、学习与成长</title>','<title>喵喵屋 · AI 安装咨询、预约与售后</title><meta name="description" content="帮你选择 Codex、Claude Code 等 AI 工具，核对电脑配置，预约安装，跟进售后。">');
 }
 const css='<style id="store-live">'+
 '#manageVideo,#previewClipSwitch,#filmEditor,#edit:not([data-journal=true]),#library:not([data-study]) .saveHint{display:none!important}'+
 'body#home>header .topright{display:flex;align-items:center;gap:10px}body#home>header .directDesk{display:inline-flex;align-items:center;justify-content:center;min-height:40px;padding:7px 17px;border:1px solid #f7e2af70;border-radius:99px;font-size:14px;font-weight:650;color:#18382e;background:#f6e5bf;cursor:pointer;white-space:nowrap}'+
 'body#home>header .directDesk.hasNote:after{content:"";display:inline-block;border-radius:50%;width:7px;height:7px;background:#b34722;margin-left:6px}'+
 ':root[data-scene=dawn] body#home>header .directDesk{color:#fff;background:#145341;border-color:transparent}'+
 '#home .doors a[href="#install"]{background:linear-gradient(100deg,#427b6270,#315d4a35 72%,transparent);border-radius:17px 17px 0 0;padding-inline:16px;margin-inline:-16px;box-shadow:none}#home .doors a[href="#install"] strong{color:#ffedc3}'+
 ':root[data-scene=dawn] #home .doors a[href="#install"]{background:linear-gradient(95deg,#fffcf0d9,#fffce955 70%,transparent);box-shadow:none}:root[data-scene=dawn] #home .doors a[href="#install"] strong{color:#0e493a}'+
 '@media(max-width:1190px){body#home>header .introDuration,body#home>header #showfilm span{display:none}body#home>header #showfilm{min-width:36px;width:38px;height:38px;padding:0;display:inline-flex;justify-content:center;align-items:center}}'+
 '@media(max-width:710px){body#home>header .directDesk{min-height:36px;font-size:13px;padding:5px 12px}body#home>header .topright{gap:6px}}'+
 '@media(max-width:450px){body#home>header .brand b{display:none}body#home>header .brand{gap:4px}body#home>header #showfilm{min-width:29px;width:29px;height:32px;border:none;background:none}body#home>header .directDesk{font-size:12px;padding:4px 10px}body#home>header .topright{gap:5px}}'+
 '@media(max-width:355px){body#home>header .brand span{display:none}}'+
 `body#home>header .directDesk .deskHint{white-space:pre}
 body#home>header .directDesk.hasNote .deskHint{display:none}
 body#home.on-install>header #showfilm{display:none}
 @media(min-width:741px) and (max-width:1130px){
  body#home:not(.on-home)>header #nav{position:static;transform:none}
 }
 @media(max-width:1190px){
  body#home.on-home>header #showfilm{min-width:44px;width:auto;gap:5px;min-height:42px;white-space:nowrap}
  body#home.on-home>header #showfilm span:first-of-type{display:inline;font-size:13px}
 }
 @media(max-width:486px){body#home.on-home>header .directDesk .deskHint{display:none}body#home.on-home>header .topright{gap:10px}}
 @media(max-width:369px){
  body#home.on-install>header .directDesk .deskHint{display:none}
  body#home.on-install>header .topright{gap:8px}
 }
 @media(max-width:359px){
  body#home.on-home>header #showfilm{gap:3px}
  body#home.on-home>header #showfilm span:first-of-type{font-size:12px}
  body#home.on-home>header .directDesk{padding-inline:8px}
 }
 </style>`;
 return s.replace('</head>',css+'</head>');
}
