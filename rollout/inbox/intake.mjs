import {deny,textField} from './store.mjs';
import {priceList,items} from './offers.mjs';
export const prices=priceList;
const choice=(key,label,values,needed=true)=>({key,label,values,needed});
const note=(key,label,hint,max=120)=>({key,label,hint,max});
const product=choice('product','套餐或软件',[...Object.values(items).map(p=>p.label),'Codex · CC 版','Claude Code · CC 版','ChatGPT + Codex 桌面版','Claude · 官方原版','其他软件','还没选好']);
const system=choice('system','要装的电脑',['Windows 11','Windows 10','Windows 7 / 8 / 8.1','Windows 版本不详','Mac · M 系列','Mac · Intel','Mac 芯片不详','其他或不确定']);
const version=note('version','系统版本或芯片','如 Win10 22H2、macOS 15 / M2',75);
export const intake={
 '选择和费用':{
  fields:[product,choice('member','已有会员吗？',['没有会员','ChatGPT 会员','Claude 会员','两种都有','其他或不确定']),note('goal','主要用途','例如写代码、读文档、做图')],
  ask:'想比较什么，或想了解哪笔费用？',sample:'比如，我有 ChatGPT Plus，想在电脑上写代码，还需要付哪些费用？'},
 '安装核对':{
  fields:[{...product,values:product.values.filter(v=>!Object.values(items).some(p=>p.label===v&&p.consultOnly))},system,version,choice('access','电脑使用权限',['个人电脑，可安装软件','公司或学校电脑','需要管理员协助','还不清楚'],false)],
  ask:'最希望确认什么？',sample:'例如能否安装、缺少哪项配置。也可以附上系统信息截图。'},
 '预约咨询':{
  fields:[{...product,values:product.values.filter(v=>!Object.values(items).some(p=>p.label===v&&!p.bookable))},system,{...note('date','方便的日期','如 12 月 27 日',48),needed:true},{...note('period','方便时间（北京）','如 19:00 至 21:00',45),needed:true},version],
  ask:'需要我们提前准备什么？',sample:'可以写备用时段、安装台数或特殊情况。这里只登记意向，客服回复后再确定。'},
 '售后排查':{
  fields:[{...product,label:'套餐或软件',values:[...product.values.slice(0,-1),'不确定']},system,choice('stage','卡在哪一步？',['下载或安装','登录或授权','启动或更新','使用时出错','网络连接','其他或不确定']),version,note('tried','已经试过什么？','例如重启后仍然报错，或还没处理过',180)],
  ask:'当时做了什么，屏幕上出现了什么？',sample:'写下报错原文、出现时间和复现步骤，或者附一张报错截图。'},
 '其他问题':{
  fields:[note('goal','希望我们帮你做什么？','用一句话说明你想达到的效果',160),choice('context','涉及哪个环节？',['选择产品','使用方法','费用或续费','安装或售后','其他'],false)],
  ask:'请补充具体情况',sample:'你现在遇到了什么，想得到什么结果？也可以直接附图。'}
};
export const policyName='ticket-mail-with-files-v1';
export function normalizeIntake(topic,data){
 if(!Object.hasOwn(intake,topic)||!data||typeof data!=='object'||Array.isArray(data))deny(400,'请核对工单类型和信息。');
 const fields=intake[topic].fields;
 if(Object.keys(data).some(k=>!fields.some(f=>k===f.key)))deny(400,'请重新选择工单类型。');
 const clean={};
 for(const {key,label,values,needed,max} of fields){
  const raw=data[key];
  if(raw!==undefined&&typeof raw!=='string')deny(400,'请检查'+label);
  const v=raw?.trim();
  if(!v){if(needed)deny(422,'还有一项需要选择。'+label);continue}
  if(values){if(!values.includes(v))deny(422,'请重新选择。'+label);clean[key]=v}
  else{
   if(v.length>max||/[\r\n]/.test(v))deny(422,'请简要填写。'+label);
   clean[key]=textField(v);
  }
 }
 return clean;
}
export function displayIntake(topic,data){
 return intake[topic].fields.filter(f=>data[f.key]).map(f=>({label:f.label.replace(/[？?]$/,''),value:data[f.key]}));
}
