import {deny,day,minute} from './store.mjs';
export const chinaDate=t=>new Date(t+8*3600000).toISOString().slice(0,10);
export const chinaTime=t=>new Date(t+8*3600000).toISOString().slice(0,16).replace('T',' ');
export function slotLabel(b){return chinaTime(b.starts)+' 至 '+chinaTime(b.ends).slice(11)+'（北京时间）'}
export function checkRequest(fields,now){
 const {date,period}=fields;
 if(fields.system==='Windows 7 / 8 / 8.1')deny(422,'当前方案无法在 Windows 7、8 或 8.1 上安装，请改为「安装核对」咨询可用方案。');
 if(!date||!/^\d{4}-\d\d-\d\d$/.test(date)||!period)deny(422,'请选择希望安装的日期并填写方便的时间。');
 const at=Date.parse(date+'T00:00:00+08:00');
 if(!Number.isFinite(at)||chinaDate(at)!==date||date<chinaDate(now)||date>chinaDate(now+30*day))deny(422,'请选择今天至未来 30 天内的有效日期。');
 const t=period.match(/^(\d{1,2}):(\d\d)(?:\s*(?:至|-|–|—|~)\s*(\d{1,2}):(\d\d))?$/);
 const limit=({上午:12*60,下午:18*60,晚上:24*60})[period];
 if(t){
  const a=Number(t[1])*60+Number(t[2]),b=t[3]?Number(t[3])*60+Number(t[4]):a;
  if(a>=1440||b>=1440||Number(t[2])>=60||Number(t[4])>=60||(t[3]&&b<=a)||at+a*minute<=now)deny(422,'请核对安装时间，开始时间须晚于现在，结束时间须晚于开始时间。');
 }else if(limit&&now>=at+limit*minute)deny(422,'这个时段已过，请换一个时间。');
}
export function bookingAction(store,t,input,role,now){
 const {get,run}=store;
 const prev=get('SELECT * FROM bookings WHERE case_id=?',t.id);
 const {action}=input,guest=role==='guest';
 const fresh=!prev||['cancelled','done'].includes(prev.state);
 if(t.status==='closed'||fresh&&(guest||!['confirmTime','proposeTime'].includes(action)))deny(409,'这张工单没有进行中的预约。');
 let starts=prev?.starts,ends=prev?.ends,state,body;
 if(action==='cancelBooking'){
  state='cancelled';body=guest?'我已取消这次预约。':'本次预约已取消。需要重新安排时请再联系客服。';
 }else if(guest&&action==='reschedule'&&['proposed','confirmed'].includes(prev.state)){
  state='requested';body='我想换个服务时间，请重新安排。';starts=null;ends=null;
 }else if(guest&&action==='acceptTime'&&prev.state==='proposed'){
  state='confirmed';body='我已确认预约时间。'+slotLabel(prev);
 }else if(!guest&&['proposeTime','confirmTime'].includes(action)){
  const date=input.at,length=Number(input.minutes);
  if(typeof date!=='string'||!/^\d{4}-\d\d-\d\dT\d\d:\d\d$/.test(date)||![30,60,90,120].includes(length))deny(422,'请选择服务时间和预计时长。');
  starts=Date.parse(date+':00+08:00');ends=starts+length*minute;
  if(!Number.isFinite(starts)||chinaTime(starts)!==date.replace('T',' ')||chinaDate(starts)!==chinaDate(ends)||starts>now+31*day)deny(422,'请在 31 天内选择当天能完成的有效时间。');
  state=action==='confirmTime'?'confirmed':'proposed';
  body=(state==='confirmed'?'服务预约已确认。':(fresh?'客服邀请你预约以下时段。':'建议改到以下时间。')+'请点击「就定这个时间」或「换个时间」。\n')+slotLabel({starts,ends});
 }else if(!guest&&action==='finishBooking'&&prev.state==='confirmed'&&starts<=now){
  state='done';body='本次服务已完成，有问题还可以在这张工单里继续提问。';
 }else deny(409,'预约状态已经变化，请刷新后核对。');
 if(['confirmed','proposed'].includes(state)){
  if(starts<=now)deny(409,'这个时段已开始，请重新安排。');
  if(get("SELECT 1 FROM bookings WHERE state='confirmed' AND case_id<>? AND starts<? AND ends>? LIMIT 1",t.id,ends,starts))deny(409,'这个时段已有确认的预约，请换个时间。');
 }
 if(fresh&&prev?.starts)run('INSERT INTO past_bookings(case_id,state,starts,ends,changed) VALUES(?,?,?,?,?)',t.id,prev.state,prev.starts,prev.ends,prev.changed);
 run('INSERT INTO bookings(case_id,state,starts,ends,changed) VALUES(?,?,?,?,?) ON CONFLICT(case_id) DO UPDATE SET state=excluded.state,starts=excluded.starts,ends=excluded.ends,changed=excluded.changed',t.id,state,starts,ends,now);
 return {body,state};
}
