// Calendar dates are civil dates in Beijing, including when staff are abroad.
'use strict';
window.createCalendar=function({$,el,show,entries,user,open,active}){
 const day=86400000,iso=ms=>new Date(ms).toISOString().slice(0,10);
 const stamp=value=>Date.parse(value+'T00:00:00Z');
 const shift=(value,n)=>iso(stamp(value)+n*day);
 const beijing=ms=>new Date(ms+8*3600000).toISOString();
 const today=()=>beijing(Date.now()).slice(0,10);
 const time=ms=>beijing(ms).slice(11,16);
 const weekStart=d=>shift(d,-((new Date(stamp(d)).getUTCDay()+6)%7));
 const monthStart=d=>d.slice(0,7)+'-01';
 const offsetMonth=(d,n)=>{const date=new Date(stamp(monthStart(d)));date.setUTCMonth(date.getUTCMonth()+n);return iso(+date)};
 const pretty=d=>Number(d.slice(5,7))+' 月 '+Number(d.slice(-2))+' 日';
 const labels={confirmed:'已确认',proposed:'待客户确认',requested:'待安排',done:'已完成',cancelled:'已取消'};
 const display=(i)=>i.nickname||i.code;
 const service=i=>i.service?.split(' · ')[0]||i.topic;
 const span=b=>b.starts?time(b.starts)+' – '+time(b.ends):b.period||'时间待定';
 const valid=d=>typeof d==='string'&&/^\d{4}-\d\d-\d\d$/.test(d)&&d>='2000-01-01'&&d<='2100-12-31'&&Number.isFinite(stamp(d))&&iso(stamp(d))===d;
 const keyFor=b=>b.starts?beijing(b.starts).slice(0,10):valid(b.date)?b.date:'';
 let selected=today(),mode='month',signature='',lastDate='',timer=null;
 function updateOwners(){
  const selector=$('calOwner'),keep=selector.value;
  const team=[...new Set(entries().filter(i=>i.booking&&i.assignee&&i.assignee!==user()?.name).map(i=>i.assignee))].sort();
  const old=[...selector.querySelectorAll('[data-owner]')];
  if(old.length===team.length&&old.every((o,n)=>o.textContent===team[n]))return;
  old.forEach(o=>o.remove());
  for(const name of team){
   const item=new Option(name,'staff/'+name);item.dataset.owner='1';selector.add(item)
  }
  selector.value=keep.startsWith('staff/')&&!team.includes(keep.slice(6))?'':keep
 }
 function allRows(){
  const rows=[];
  const filter=$('calFilter').value,owner=$('calOwner').value;
  for(const i of entries()){
   if(owner==='my'&&user()?.name!==i.assignee||owner==='free'&&i.assignee||owner.startsWith('staff/')&&owner.slice(6)!==i.assignee)continue;
   for(const b of [...(i.pastBookings||[]),i.booking]){
    if(!b||!labels[b.state])continue;
    if(filter==='active'?['done','cancelled'].includes(b.state):filter&&b.state!==filter)continue;
    const k=keyFor(b);
    if(!k&&b.state!=='requested')continue;
    rows.push({k,i,b})
   }
  }
  return rows.sort((a,b)=>a.k.localeCompare(b.k)||(a.b.starts||Infinity)-(b.b.starts||Infinity)||a.i.code.localeCompare(b.i.code))
 }
 function agendaItem({i,b}){
  const btn=el('button','','calEvent');btn.type='button';btn.dataset.case=i.code;
  const header=el('span','','calEventHead');
  header.append(el('strong',span(b)),el('span',labels[b.state],'calMark '+b.state));
  const extra=[i.nickname&&i.code,service(i),i.assignee||'未接手'].filter(Boolean).join(' · ');
  btn.append(header,el('b',display(i)),el('small',extra));
  btn.onclick=()=>open(i.code);
  return btn
 }
 function set(date,focus=false){
  if(!valid(date))return;
  selected=date;render(true);
  if(focus)$('calDays').querySelector('[data-day="'+date+'"]')?.focus({preventScroll:true})
 }
 function move(n){set(mode==='week'?shift(selected,n*7):offsetMonth(selected,n))}
 function render(force=false){
  if(!active())return;
  updateOwners();
  const rows=allRows(),now=today();
  const key=JSON.stringify([now,mode,selected,$('calOwner').value,$('calFilter').value,rows.map(r=>[r.i.code,r.i.assignee,r.i.nickname,r.i.service,r.b])]);
  if(!force&&key===signature)return;
  signature=key;
  const start=mode==='month'?monthStart(selected):weekStart(selected);
  const from=weekStart(start);
  const until=mode==='month'?offsetMonth(start,1):shift(start,7);
  const len=mode==='week'?7:Math.ceil((stamp(until)-stamp(from))/day/7)*7;
  const map=new Map(),counts={};
  for(const row of rows){
   if(!map.has(row.k))map.set(row.k,[]);
   map.get(row.k).push(row);
   if(row.k>=start&&row.k<until)counts[row.b.state]=(counts[row.b.state]||0)+1
  }
  $('calMonth').textContent=mode==='month'?start.slice(0,4)+' 年 '+Number(start.slice(5,7))+' 月':pretty(start)+' – '+pretty(shift(start,6));
  $('calDate').value=selected;
  $('calGridMode').setAttribute('aria-pressed',String(mode==='month'));
  $('calWeekMode').setAttribute('aria-pressed',String(mode==='week'));
  $('calSummary').replaceChildren(...Object.entries(labels).map(([k,v])=>el('span',v+' '+(counts[k]||0),'calMark '+k)));
  const grid=$('calDays'),prior=document.activeElement?.dataset?.day;
  grid.className=mode;grid.replaceChildren();
  for(let n=0;n<len;n++){
   const d=shift(from,n),bookings=map.get(d)||[];
   const cell=el('button','','calCell'+(d<start||d>=until?' away':'')+(d===now?' today':''));
   cell.type='button';cell.dataset.day=d;
   cell.setAttribute('aria-pressed',String(selected===d));
   cell.setAttribute('aria-label',d+(d===now?' 今天':'')+'，'+bookings.length+' 项安排');
   if(d===now)cell.setAttribute('aria-current','date');
   cell.tabIndex=selected===d?0:-1;
   const top=el('span','','calNumber');top.append(el('b',String(Number(d.slice(-2)))));
   if(bookings.length)top.append(el('small',String(bookings.length)));
   cell.append(top);
   const showMax=mode==='week'?12:2;
   const dots=el('span','','calDots');
   for(const {i,b} of bookings.slice(0,showMax)){
    const event=el('span','','calChip '+b.state);
    event.append(el('b',b.starts?time(b.starts):'意向'),el('span',display(i)));
    event.title=span(b)+' · '+display(i)+' · '+labels[b.state];cell.append(event)
   }
   for(const state of [...new Set(bookings.map(x=>x.b.state))])dots.append(el('i','','calDot '+state));
   cell.append(dots);
   if(bookings.length>showMax)cell.append(el('span','另有 '+(bookings.length-showMax)+' 项','calMore'));
   cell.onclick=()=>set(d,true);
   grid.append(cell)
  }
  if(prior)grid.querySelector('[data-day="'+prior+'"]')?.focus({preventScroll:true});
  const list=map.get(selected)||[],loose=map.get('')||[];
  $('calSelected').textContent=pretty(selected)+'  周'+'日一二三四五六'[new Date(stamp(selected)).getUTCDay()]+(selected===now?' · 今天':'');
  const minutes=list.filter(r=>r.b.state==='confirmed').reduce((sum,r)=>sum+(r.b.ends-r.b.starts)/60000,0);
  $('calCount').textContent=list.length+' 项安排'+(minutes?' · 已排 '+minutes+' 分钟':'');
  $('calAgenda').replaceChildren(...list.map(agendaItem));
  if(!list.length){
   const empty=el('div','','calEmpty');
   empty.append(el('b',$('calFilter').value||$('calOwner').value?'当天没有符合筛选的预约':'这天还没有预约'),
    el('p','选择标有时间的日期查看安排，也可以从工单发起邀约。'));
   $('calAgenda').append(empty)
  }
  show('calWaiting',loose.length>0);
  $('calFloating').replaceChildren(...loose.map(agendaItem));
  $('calAdd').disabled=selected<now||selected>shift(now,31);
  $('calAdd').title=$('calAdd').disabled?'请选择今天至未来 31 天内的日期':'为当前日期选择工单';
  clock()
 }
 function clock(){
  const now=Date.now();
  $('calClock').textContent=time(now);
  const d=today();
  if(lastDate&&lastDate!==d){lastDate=d;render(true)}
  lastDate=d
 }
 function closePicker(){
  if($('calPicker').open)$('calPicker').close();
  $('calMatches').replaceChildren();$('calFind').value=''
 }
 function search(){
  const word=$('calFind').value.trim().toLowerCase();
  const choices=entries().filter(i=>i.status!=='closed'&&(!i.assignee||i.assignee===user()?.name)&&
   [i.code,i.nickname,i.service,i.topic,i.title].filter(Boolean).join(' ').toLowerCase().includes(word))
   .sort((a,b)=>Number(b.booked==='requested')-Number(a.booked==='requested')||b.modified-a.modified);
  $('calPickerTip').textContent=pretty(selected)+' · 仅列出未接手或由你接待的进行中工单。选择后可核对时间。';
  const rows=$('calMatches');rows.replaceChildren();
  for(const i of choices.slice(0,60)){
   const link=el('button','','calPickRow');link.type='button';link.dataset.code=i.code;
   link.append(el('strong',display(i)+' · '+service(i)),el('small',[i.code,i.assignee||'未接手',labels[i.booked]].filter(Boolean).join(' · ')));
   link.onclick=()=>{closePicker();open(i.code,selected)};
   rows.append(link)
  }
  if(!choices.length)rows.append(el('p','没有可预约的工单，请检查关键词或先接手工单。'));
  if(choices.length>60)rows.append(el('p','这里只显示前 60 张，输入称呼或工单号可缩小范围。'))
 }
 function enter(date){
  if(valid(date))selected=date;
  clearInterval(timer);timer=setInterval(clock,15000);render(true)
 }
 function leave(reset=false){
  clearInterval(timer);timer=null;closePicker();
  if(reset){
   signature='';selected=today();mode='month';
   for(const id of ['calDays','calAgenda','calFloating','calSummary','calCount'])$(id).replaceChildren();
   $('calFilter').value='';$('calOwner').value='';$('calOwner').querySelectorAll('[data-owner]').forEach(o=>o.remove())
  }
 }
 $('calDays').onkeydown=e=>{
  const offset={ArrowLeft:-1,ArrowRight:1,ArrowDown:7,ArrowUp:-7}[e.key];
  if(offset){e.preventDefault();set(shift(selected,offset),true)}
 };
 $('calPrev').onclick=()=>move(-1);$('calNext').onclick=()=>move(1);$('calToday').onclick=()=>set(today());
 $('calGridMode').onclick=()=>{mode='month';render(true)};
 $('calWeekMode').onclick=()=>{mode='week';render(true)};
 $('calDate').onchange=()=>{if($('calDate').checkValidity())set($('calDate').value)};
 $('calOwner').onchange=$('calFilter').onchange=()=>render(true);
 $('calFind').oninput=search;
 $('calAdd').onclick=()=>{search();$('calPicker').showModal();$('calFind').focus()};
 $('calPickerClose').onclick=closePicker;
 $('calPicker').oncancel=e=>{e.preventDefault();closePicker()};
 return {enter,leave,render}
}
