/* The browser can prepare the same editable intake offline. Never include raw
 * browser identifiers, files, ticket contents or model output in these fields. */
(function(root,create){
 if(typeof module!=='undefined'&&module.exports)module.exports=create(require('./rules.js'));
 else root.MiaoConsult=create(root.MiaoRules);
})(typeof window==='undefined'?globalThis:window,function(rules){
 'use strict';
 const names={'codex-cc':'Codex · CC 版','claude-cc':'Claude Code · CC 版','codex-original':'ChatGPT + Codex 桌面版','claude-original':'Claude · 官方原版'};
 const topics={device:'安装核对',support:'售后排查',booking:'预约咨询',cost:'选择和费用',plan:'选择和费用',other:'其他问题'};
 const matches=(s,defs)=>defs.find(([,re])=>re.test(s))?.[0]||'';
 const stages=[['登录或授权',/登陆|登录|授权|验证码|认证|sign.?in|login/i],['网络连接',/网络|连不上|超时|断开|timeout/i],['启动或更新',/启动|闪退|更新|打不开|白屏/],['下载或安装',/下载|安装|装不上/],['使用时出错',/使用|报错|出错|故障/]];
 const intents=[
  ['support',/售后|报错|失败|出错|装不上|用不了|打不开|没反应|闪退|白屏|连不上|故障|卡住|卡在|无法|异常|登不|error|failed/i],
  ['booking',/预约|约个?时间|约一下|排期|几点来|什么时候能装|安排安装|明晚|明早/],
  ['cost',/贵|收费|费用|价格|多少钱|多钱|包月|套餐|月费|续费|付费|花费|预算|收费|计费|额外付|[¥￥]|多少元|会员费/],
  ['device',/支持|兼容|能装|可以装|能安装|装得|安装前|核对电脑|能不能|配置|哪种系统|系统版本|这台|这电脑|我的电脑|机器|设备|winver|架构|win(?:dows)?\s*\d|macos|芯片|处理器|内存/i],
  ['plan',/选|推荐|用途|区别|比较|文章|文档|读资料|写作|代码|编程|开发|网页|做图|画图|视频|会员|codex|claude|chatgpt|入门|进阶|按量|\bcc\b|cc\s*版/i]
 ];
 const needsStaff=s=>/转(?:接|到)?(?:人工|客服)|人工(?:服务|客服|处理|接手|帮忙|咨询|接待)|(?:找|叫|联系|让|请|要|换)(?:个|一下|一位)?(?:真人|人工|客服)|^人工[！。!？?]*$|投诉|退款|退费|退钱|扣款|已付|打款|转账|被盗|泄露|纠纷|维权|代付|远程控制|远程连接|真人客服|human agent|real person/i.test(s);
 const history=s=>/我的工单|查.{0,3}(?:工单|进度|回复|预约)|已有工单|看回复|催单|改期|改时间|取消预约|工单号|MW-\d{6,}/i.test(s);
 const privacyHint='请删去联系方式、账号、密码、验证码、链接和工单号，只保留问题描述。';
 function privateText(value){
  const s=value.normalize('NFKC');
  return /https?:|www\.|[\w.+-]+@[\w.-]+|\d(?:[ -]?\d){5,}|[a-z0-9_+/=-]{30,}|[\u200b-\u200f\ufeff]|(?:微信号?|电话号?码?|手机号?|邮箱|账号|帐号|QQ号?|vx|wechat|密码|口令|密钥|授权码|验证码|token|secret|api[ _-]?key)\s*(?:(?:是|为|[=:])\s*(?!什么|否|不是|怎么)\S|[a-z0-9._@!-]{4,})|sk-[a-z0-9_-]{12,}|-----BEGIN [\w ]*PRIVATE KEY/i.test(s);
 }
 const day=(n=0,now=Date.now())=>new Date(now+(8+24*n)*3600000).toISOString().slice(0,10);
 function consistent(plan,s){
  if(/无需再?(?:核对|查|检查)|不用再(?:核对|确认|查)|即可安装|可以放心安装|保证能装/.test(s))return false;
  if(plan.offer==='pair'&&/不限量|无限量|无限使用|各自独立|没有上限/.test(s))return false;
  if(plan.offer==='claude'&&/直接预约|保证账号|包换|随时可买|先下单/.test(s))return false;
  if(plan.variant==='cc'&&/(?:官网|官方|Claude|ChatGPT).{0,7}(?:账号|帐号|账户|订阅|会员|套餐)|(?:购买|开通|登录|核对|检查|确认).{0,8}(?:官网|官方)|(?:登录|核对|确认).{0,6}(?:Claude|ChatGPT)(?:\s|$)/i.test(s))return false;
  if(plan.variant==='original'&&/配置\s*CC\s*Switch|无需官方账号|不用官方账号/i.test(s))return false;
  return true
 }
 function hints(h={}){
  if(h.mobile)return {};
  const only=(key,list)=>list.includes(h[key])?h[key]:'';
  if(h.sys==='win')return {sys:'win',win:only('win',['7','8','8.1','10','11']),arch:only('arch',['x64','arm','x86'])};
  if(h.sys==='mac')return {sys:'mac',mac:only('mac',['12','13','14','15','26','27']),chip:only('chip',['apple','intel'])};
  return {};
 }
 function describe(d){
  if(d.sys==='win')return [('Windows '+(d.win||'')).trim(),{x64:'x64',arm:'ARM64',x86:'32 位'}[d.arch]].filter(Boolean).join(' · ');
  if(d.sys==='mac')return [d.mac?'macOS '+d.mac:'Mac',{apple:'M 系列',intel:'Intel'}[d.chip]].filter(Boolean).join(' · ');
  return '';
 }
 function detectDevice(s,d){
  if(/(?:另|其他).{0,2}(?:台|电脑)|不是本机|不是这台|换台电脑/.test(s))d={};
  // If the visitor corrects a previous guess, the last named system wins.
  const target=[...s.matchAll(/(?:win(?:dows)?|视窗)(?:\s*(11|10|8\.1|8|7)(?!\d))?|mac(?:book|os)?(?:\s*(\d{2})(?!\d))?|苹果(?:电脑|本)|(?:apple\s*)?m[1-9](?!\d)|微软系统/ig)].at(-1);
  if(target){
   const sys=/win|视窗|微软/i.test(target[0])?'win':'mac';
   if(d.sys!==sys)d={sys};
   if(target[1])d.win=target[1];
  }
  if(d.sys==='mac'){
   const major=s.match(/(?:macos|mac\s+os|系统版本)\s*(\d{2})/i)?.[1];
   if(major)d.mac=major;
   d.chip=matches(s,[['apple',/m[1-9](?!\d)|m\s*系列|apple\s*(silicon|芯片)/i],['intel',/intel|英特尔/i]])||d.chip;
  }
  if(d.sys==='win')d.arch=matches(s,[['arm',/arm\s*64|aarch64/i],['x64',/x64|amd64|x86[-_]64/i],['x86',/32\s*位/i]])||d.arch;
  return hints(d);
 }
 // An account question about the CC edition is not a switch to the official edition.
 function edition(s){
  const original=/官方(?!\s*(?:账号|帐号|账户|会员|订阅|套餐|额度|网站|登录|授权))|原版|进阶|桌面版|chatgpt\s*\+\s*codex/i.test(s);
  const cc=/\bcc\b|cc\s*版|入门|按量|cc\s*switch/i.test(s);
  return original&&cc?'compare':original?'original':cc?'cc':'';
 }
 function product(s,prev,variant){
  const claude=/claude|克劳德/i.test(s),gpt=/codex|chatgpt|gpt/i.test(s);
  if(claude&&gpt||variant==='compare')return '';
  const family=gpt?'codex':claude?'claude':prev.split('-')[0];
  if(family&&variant)return family+'-'+variant;
  return family&&prev&&!prev.startsWith(family)?'':prev;
 }
 function schedule(s,known,now){
  const relative=matches(s,[['1',/明天|明晚|明早/],['2',/后天/],['0',/今天|今晚/]]);
  const absolute=s.match(/(?:(20\d\d)[年/-])?(\d{1,2})[月/-](\d{1,2})(?:日|号)?(?!\d)/);
  if(relative)known.date=day(Number(relative),now);
  else if(absolute){
   const [,yr,m,d]=absolute,year=Number(yr||day(0,now).slice(0,4));
   const md='-'+m.padStart(2,'0')+'-'+d.padStart(2,'0');
   const date=(!yr&&year+md<day(0,now)?year+1:year)+md;
   if(date>=day(0,now)&&date<=day(30,now)&&Number.isFinite(Date.parse(date))&&new Date(date).toISOString().startsWith(date))known.date=date;
  }
  const p=matches(s,[['上午',/上午|明早|早上/],['下午',/下午/],['晚上',/今晚|明晚|晚上/]]);
  const clock=(hour,minute)=>String(Number(hour)+((p==='下午'||p==='晚上')&&hour<12?12:0)).padStart(2,'0')+':'+minute;
  const range=s.match(/(?:^|\D)([01]?\d|2[0-3]):([0-5]\d)(?:\s*[-—~至到]\s*([01]?\d|2[0-3]):([0-5]\d))?(?!\d)/);
  const digits='零一二三四五六七八九';
  const spoken=s.replace(/(^|[^一二两三四五六七八九十])(十[一二]?|[一二两三四五六七八九])(?=点)/g,
   (_,prefix,v)=>prefix+String(v[0]==='十'?10+digits.indexOf(v[1]||'零'):v==='两'?2:digits.indexOf(v)));
  const point=spoken.match(/(?:^|\D)([01]?\d|2[0-3])点(?:(半)|([0-5]?\d)分?)?(?!\d)/);
  if(range)known.period=clock(range[1],range[2])+(range[3]?'-'+clock(range[3],range[4]):'');
  else if(point&&(Number(point[1])>=12||p))known.period=clock(point[1],point[2]?'30':(point[3]||'0').padStart(2,'0'));
  else if(p)known.period=p;
 }
 function appointment(text,now=Date.now()){
  const result={};
  for(const part of text.normalize('NFKC').split(/\n|改(?:成|为|到)|换(?:成|到)|更正为/))schedule(part,result,now);
  return result
 }
 // A number alone is only a price in a pricing context. Do not read a time,
 // OS version, ticket number or part of an account as a product choice.
 function catalogueChoice(raw,items){
  if(!items)return '';
  const s=raw.normalize('NFKC').trim().replace(/\s+/g,'').toLowerCase();
  const exact=Object.values(items).filter(p=>s.includes(p.name.replace(/\s+/g,'').toLowerCase()));
  if(exact.length)return exact.length===1?exact[0].id:'all';
  const amounts=new Set([...s.matchAll(/¥(\d+(?:\.\d+)?)(?![\d.])|(?:^|[^\d.])(\d+(?:\.\d+)?)(?:元|块|那款|套餐)/g)].map(m=>Number(m[1]??m[2])));
  const tagged=Object.values(items).filter(p=>amounts.has(p.amount));
  if(tagged.length===1)return tagged[0].id;
  if(tagged.length>1&&new Set(tagged.map(p=>p.amount)).size>1)return 'all';
  if(/(?:有几|所有|全部|对比|比较|区别|分别).{0,3}(?:套餐|方案|款)|套餐有|入门版|套餐对比|几种套餐|套餐怎么选/.test(s)&&!/办公|自动化|编程实操|快装/.test(s))return 'all';
  if(/(?:cc版|官方原版|原版|官方版|codexcc|claudecodecc)/i.test(s))return 'legacy';
  return matches(s,[
   ['outlook-mail',/outlook(?:邮箱|邮件|接收邮件)/i],
   ['codex-otp',/codex(?:接码|收验证码|接收验证码|单次验证码)/],
   ['clock',/hermes|定时|自动(?:化|发|汇总|生成周报)/],
   ['skills',/skills?|技能(?:包|资料|清单)/],
   ['mcp',/mcp/],
   ['api',/ccswitch|接(?:入|个|通)?(?:自备|已有|一个|自己的)?api|api(?:接入|配置)/],
   ['lesson',/共享屏幕|一对一(?:实操|教学)|教我(?:剪辑|剪视频|校对字幕)|字幕校对|视频剪辑/],
   ['answer',/一对一答疑|按题|单题答疑/],
   ['fix',/排查(?:一下|故障|问题|报错)|单次排查|故障排查/],
   ['account',/只.{0,5}注册.{0,5}gpt|(?:注册|开通).{0,4}gpt(?:号|账号|帐号)|gpt(?:注册|账号开通|帐号开通)|(?:协助注册|帮我注册)chatgpt$/],
   ['claude',/(?:claude|克劳德).{0,8}(?:成品|账号|一条龙|安装|价格|套餐)|(?:装|购买|想用)claude/],
   ['gpt',/(?:chatgpt|gptplus).{0,9}(?:codex|一条龙|含首月|套餐|全套)|含首月plus|想用chatgpt和codex/],
   ['pair',/opencodego|首月go|双软件|两款软件|共享额度|含首月订阅|量大管饱|myagents.{0,4}opencode|opencode.{0,4}myagents/],
   ['quick',/快装|已有账号|装一个软件|只(?:想|要)?安装|只(?:想|要)?装一款/],
   ['office',/officecli|办公|excel|合表|整理表格|表格汇总|合并.{0,5}表|word|ppt|修改文档/],
   ['code',/写代码|学编程|编程入门|练习编程|改网页|改一个项目|练习代码|做网站|做网页|改代码/],
   ['quick',/myagents|opencode/]
  ]);
 }
 function summary(prices,section='start'){
  const items=Object.values(prices.items||{});
  const list=items.filter(p=>p.section===section);
  if(!list.length)return '可在套餐页核对服务内容与价格。';
  const fees=list.map(p=>p.name+' '+p.fee).join('、');
  if(section==='plus')return fees+'。Claude 仅在平台明确授权供号时接单，须先核对地区及权益。';
  if(section==='single')return fees+'。原套餐答疑期内，原交付范围不重复收费。';
  const from=group=>Math.min(...items.filter(p=>p.section===group).map(p=>p.amount));
  return '一台电脑的入门套餐有'+fees+'。仅量大管饱含首月 Go，两款软件共享限额。其他订阅、续费和额外用量另付。还可选单项服务（¥'+from('single')+' 起）或高阶套餐（¥'+from('plus')+' 起）。';
 }
 function describeOffer(p){
  return p.label+'。'+p.summary+(p.section==='single'?'':'。'+p.result+'。')+p.note
 }
 function analyze(questions,hint,prices,now=Date.now()){
  let device=hints(hint),key='',variant='',kind='other',stage='',member='',version='',access='',explicit=false;
  const known={};
  let picked='',section='start';
  for(const raw of questions){
   const s=raw.normalize('NFKC').trim();
   const choiceId=catalogueChoice(s,prices.items);
   if(choiceId)picked=choiceId;
   if(/单项服务|单项怎么|价目表/.test(s)){section='single';if(!choiceId)picked='all'}
   else if(/高阶|专项部署/.test(s)){section='plus';if(!choiceId)picked='all'}
   else if(/入门|全部|所有套餐/.test(s))section='start';
   const next=matches(s,intents)||(choiceId||/单项服务|高阶/.test(s)?'plan':'');
   if(next){kind=next;explicit=true}
   if(choiceId==='fix'&&/收费|价格|多少钱|费用|多少元/.test(s))kind='cost';
   const previous=device.sys;
   device=detectDevice(s,device);
   if(device.sys!==previous)version='';
   const title=s.match(/(?:\d{2}H[12](?:\D{1,6}\d{5}(?:\.\d{1,5})?)?|(?:内部版本号?|build)\s*\d{5}(?:\.\d{1,5})?|M[1-9](?:\s*(?:pro|max|ultra))?(?!\d))/i);
   if(title)version=title[0];
   const choice=edition(s);
   variant=choice==='compare'?'':choice||variant;
   key=product(s,key,choice);
   if(kind==='support')stage=matches(s,stages)||stage;
   member=matches(s,[['没有会员',/没(?:有)?(?:买|开通)?(?:过)?(?:任何|任何的)?会员|无会员|不是会员/],['两种都有',/两种都有|两个会员都有/],['ChatGPT 会员',/(?:已有|有|开了|买了|我是).{0,6}gpt\s*(?:plus|pro|会员|订阅)/i],['Claude 会员',/(?:已有|有|开了|买了|我是).{0,6}claude\s*(?:pro|max|会员|订阅)/i]])||member;
   access=matches(s,[['公司或学校电脑',/公司电脑|学校电脑|单位的?电脑/],['需要管理员协助',/没有管理员|需要管理员|没有权限/]])||access;
   if(kind==='booking')Object.assign(known,appointment(s,now));
  }
  const last=questions.at(-1)||'',all=questions.join(' ');
  const staff=needsStaff(last),existing=history(last);
  if(/退款|退费|投诉|扣款|纠纷|远程控制|被盗|泄露/.test(last))kind='other';
  const offer=prices.items?.[picked];
  if(offer&&kind==='device'&&/配置/.test(last)&&!/电脑|win|mac|设备|兼容|能装|可以装|系统|安装前/i.test(last))kind='plan';
  if(offer){
   key=offer.id;section=offer.section;
   variant=key==='api'?'cc':['gpt','claude'].includes(key)?'original':'';
   if(kind==='booking'&&!offer.bookable)kind='plan';
   if(kind==='device'&&offer.consultOnly)kind='plan';
  }else if(picked==='all'){key='';variant=''}
  const check=rules.assess({...device,product:key});
  if(kind==='booking'&&check.key==='no')kind='device';
  const system=device.sys==='win'?(['7','8','8.1'].includes(device.win)?'Windows 7 / 8 / 8.1':device.win?'Windows '+device.win:'Windows 版本不详')
    :device.sys==='mac'?({apple:'Mac · M 系列',intel:'Mac · Intel'}[device.chip]||'Mac 芯片不详'):'';
  const arch={x64:'x64',arm:'ARM64',x86:'32 位'}[device.arch];
  Object.assign(known,{system,version:[device.mac?'macOS '+device.mac:'',version,arch].filter(Boolean).join(' · '),access,member,stage,product:offer?.label||names[key]||''});
  const jobs=[/写作|写文章|读资料|文档|读写|pdf/i.test(all)&&'write',/编程|开发|代码|网页|网站|项目/.test(all)&&'web',/画图|做图|生图|视频/.test(all)&&'art'].filter(Boolean);
  const wishes=[/按量|偶尔|试试|入门|便宜/.test(all)&&'trial',/chatgpt|gpt\s*(plus|会员|官方)/i.test(all)&&'gpt',/claude\s*(官方|会员|pro)|官方.{0,3}claude/i.test(all)&&'claude'].filter(Boolean);
  const plan=rules.recommend({jobs,wishes});
  const fees=offer?describeOffer(offer):summary(prices,section);
  const plainPlan=/写文章|读资料|写作/.test(last)?plan.why:'已有账号可以先看单机快装，想做表格或 PPT 可以选办公实操，想动手改项目可以选编程实操。';
  const basic=variant==='cc';
  const ccTip='CC 版使用 CC Switch 接入按量模型，无需先购买官方会员。安装前请核对安装权限和模型服务的授权。';
  const hardwareKnown=device.sys==='win'?device.win==='11'&&device.arch==='x64':device.chip==='apple'&&!!device.mac;
  const deviceTip=device.win==='10'?check.why+'按 Win + R，输入 winver 并回车即可查看版本号。':
   basic&&hardwareKnown&&check.key!=='no'?ccTip:check.why;
  const guide={
   cost:fees,
   plan:basic&&/账号|帐号|账户|订阅|会员/.test(last)?ccTip:offer||picked==='all'?fees:picked==='legacy'?plan.why:plainPlan,
   device:deviceTip,
   booking:'可以先提交预约意向。请按北京时间填写未来 30 天内的日期和时段，等客服在工单中确认。'+(device.win==='10'?check.why:''),
   support:stage==='登录或授权'?(basic?'先在 CC Switch 核对当前选择的模型服务和授权状态。仅描述报错，不要发送密钥。':'先确认使用的是对应产品的账号，并检查官网能否打开。请勿发送密码、验证码或密钥。'):
    stage==='网络连接'?'先用同一网络打开对应官网，确认是网页也连不上，还是只有应用报错。':
    '记下报错原文和出现的步骤。可在人工工单里附上已遮住账号和密钥的截图。',
   other:'可以直接问安装费用、软件选择、电脑兼容性或售后问题。'
  };
  const tip=existing?'已有工单和预约可在「我的工单」中查看或补充，AI 不能读取原单。':staff?'这件事适合由客服处理。请核对即将交给客服的信息。':guide[kind];
  return {kind,topic:topics[kind],explicit,known,key,variant,device,staff:staff||!!offer?.consultOnly,existing,tip,fees,offer:offer?.id||'',section,blocked:check.key==='no'};
 }
 return Object.freeze({analyze,appointment,describe,hints,topics,needsStaff,history,privateText,privacyHint,consistent,summary});
});
