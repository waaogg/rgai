import templates from './templates.json' with {type:'json'};
import {items} from './offers.mjs';
import {slotLabel} from './booking.mjs';
export const offerFor=t=>Object.values(items).find(p=>p.label===t.details.find(d=>d.label==='套餐或软件')?.value);
const idTitle={R01:'收到问题',R04:'费用范围',R08:'系统截图',R09:'Win 版本',R11:'远程准备',R14:'预约已确认',R18:'报错定位',R19:'请复测'};
export function templatesFor(t){
 const offer=offerFor(t),b=t.booking;
 const question=t.messages.findLast(m=>m.speaker==='guest')?.text||'';
 const machine=t.details.find(d=>d.label==='要装的电脑')?.value||question;
 const hasCard=t.messages.some(m=>m.card?.active);
 const enabled={
  R04:offer?.section==='start',R05:offer?.id==='office',R06:offer?.id==='pair',R07:offer?.id==='clock',
  R09:!/Mac|苹果/i.test(machine),R10:!/Windows|win\d/i.test(machine),
  R12:!b||['requested','cancelled'].includes(b.state),R13:b?.state==='proposed',R14:b?.state==='confirmed',
  R15:hasCard,R16:hasCard||/付款|已付|转了|转账|支付/.test(question),R17:hasCard||/金额|付错|差额|多付|少付/.test(question),
  R18:t.topic==='售后排查'||/报错|故障|异常|问题/.test(question),
  R20:t.topic==='售后排查'||/售后|上次|之前|再次/.test(question)
 };
 const priority=[b?.state==='confirmed'?'R14':b?.state==='proposed'?'R13':'',
  hasCard&&/付|转账/.test(question)?'R16':'',/多少|费|价格/.test(question)?'R04':'',
  t.topic==='售后排查'?'R18':t.topic==='安装核对'?'R08':t.topic==='预约咨询'?'R12':'R02',
  ({office:'R05',pair:'R06',clock:'R07'})[offer?.id],/Mac|苹果/i.test(machine)?'R10':'R09','R08','R11','R19'];
 const choices=offer?.id==='codex-otp'?[
  {id:'otpPrice',title:'价格与购买',group:'售前',body:offer.name+' '+offer.fee+'，每条链接可接收 1 条短信。请先确认账号支持短信验证，核实收款后我会在这张工单里发链接。'},
  {id:'otpHelp',title:'换号与售后',group:'售后',body:'请求短信后请等 30–60 秒。每隔 1 分钟可换号，最多换 6 次。仍未收到可在本工单申请售后。请勿发送链接、密码或验证码。'}
 ]:[];
 return choices.concat(templates).map(s=>{
  const text=s.body.replace('{服务}',offer?.name||'').replace('{金额}',offer?.fee||'').replace('{费用说明}',offer?.cover||'')
   .replace('{预约时间}',b?.starts&&b.ends?slotLabel(b).replace('（北京时间）',''):'');
  const ok=enabled[s.id]!==false&&!/[{}]/.test(text);
  const rank=priority.indexOf(s.id);
  return {id:s.id,title:idTitle[s.id]||s.title,group:s.group,when:s.when,enabled:ok,text:ok?text:s.body,
   rank:!ok?100:s.id==='otpPrice'?-2:s.id==='otpHelp'?-1:s.id==='R01'?0:rank<0?40:rank+1}
 }).sort((a,b)=>a.rank-b.rank)
}
