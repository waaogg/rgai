/* Supervisor-only view. Maildesk provides numeric summaries, never messages or secrets. */
'use strict';
window.createMailAdmin=function createMailAdmin({$,el,api,bench,fmt,guarded,isBusy,active}){
 const root=$('mailAudit'),heartbeat=$('heartbeat');
 const folders=[['inbox','收件箱'],['junk','垃圾箱'],['sent','已发送'],['drafts','草稿'],['archive','归档'],['deleted','已删除']];
 const button=(name,fn,cls='')=>{const b=el('button',name,cls);b.type='button';b.onclick=fn;return b};
 const label=(name,value,cls='')=>{
  const row=el('div','','maRow '+cls);
  row.append(el('span',name),el('b',String(value)));return row
 };
 const makeTable=(heading,names,rows)=>{
  const table=el('table',''),head=table.createTHead().insertRow(),body=table.createTBody();
  table.setAttribute('aria-label',heading);
  for(const name of names){const th=el('th',name);th.scope='col';head.append(th)}
  for(const line of rows){
   const row=body.insertRow();
   for(const cell of line)row.append(el('td',String(cell)))
  }
  return table
 };
 const section=(title,extra)=>{
  const part=el('section','','maSheet'),head=el('div','','maHead');
  head.append(el('h2',title));if(extra)head.append(extra);
  part.append(head);return part
 };
 let session=0,request=0,historyRequest=0,timer,ui,holdDialog,receivedAt=0,snapshot;
 let query='',page=1;
 function live(n){return n===session&&active()}
 function leave(){
  session++;request++;historyRequest++;clearInterval(timer);
  if(holdDialog?.open)holdDialog.close();
  holdDialog=null;root.replaceChildren();ui=null;snapshot=null;receivedAt=0;
  page=1;query='';$('refresh').disabled=false;
 }
 function historyView(){
  const form=el('form','','maSearch'),input=el('input',''),find=button('查询'),clear=button('清除',()=>{
   input.value='';history(1,'');input.focus()
  });
  input.placeholder='订单号';input.type='search';input.id='maOrder';input.autocomplete='off';input.maxLength=15;
  input.setAttribute('aria-label','按完整订单号查询');find.type='submit';clear.hidden=true;
  form.setAttribute('role','search');form.append(input,find,clear);
  form.onsubmit=e=>{e.preventDefault();history(1,input.value.trim())};
  input.oninput=()=>{clear.hidden=!input.value&&!query};
  const part=section('发卡记录',form),grid=el('div','','maOrders'),foot=el('div','','maPages');
  const count=el('span',''),back=button('上一页',()=>history(page-1,query)),forward=button('下一页',()=>history(page+1,query));
  count.setAttribute('role','status');foot.append(count,back,forward);foot.hidden=true;
  part.classList.add('maRecord');part.append(grid,foot);
  return {part,grid,foot,count,back,forward,clear,input,find}
 }
 function drawHistory(data){
  const list=ui.list;
  page=data.page;
  list.grid.replaceChildren(data.items.length?
   makeTable('Outlook 发卡记录',['订单号','发卡时间（北京时间）'],data.items.map(item=>[item.order||'订单已归档',fmt(item.at)])):
   el('p',query?'未找到对应的 Outlook 发卡记录。':'暂无发卡记录。','maBlank'));
  const pages=Math.ceil(data.total/data.limit);
  list.count.textContent='共 '+data.total+' 条'+(pages>1?'　'+page+' / '+pages+' 页':'');
  list.back.hidden=list.forward.hidden=pages<=1;
  list.back.disabled=page<=1;list.forward.disabled=page>=pages;
  list.foot.hidden=!data.items.length;list.find.disabled=false;
  list.grid.removeAttribute('aria-busy');list.clear.hidden=!query&&!list.input.value
 }
 async function history(index,filter){
  if(!active()||!ui)return;
  const id=++historyRequest,token=session,list=ui.list;
  query=filter;
  list.find.disabled=true;list.grid.setAttribute('aria-busy','true');list.foot.hidden=true;
  list.clear.hidden=!filter&&!list.input.value;
  try{
   const params=new URLSearchParams({page:String(index),order:filter});
   const data=await api('outlook-history?'+params);
   if(live(token)&&id===historyRequest)drawHistory(data)
  }catch(err){
   if(!live(token)||id!==historyRequest)return;
   list.grid.replaceChildren(el('p',err.message,'maBlank'));list.grid.removeAttribute('aria-busy');
   list.find.disabled=false
  }
 }
 function showPause(){
  if(!snapshot||!active()||isBusy()||holdDialog?.open)return;
  const token=session,previousAt=snapshot.hold?.at||0;
  const dialog=el('dialog','','maConfirm'),title=el('h2','暂停 Outlook 发卡 24 小时？');
  holdDialog=dialog;title.id='maConfirmTitle';dialog.setAttribute('aria-labelledby',title.id);
  const note=el('p','所有客服将暂停发放新的 Outlook 邮箱卡。已发链接和其他商品不受影响。');
  const check=el('input',''),ack=el('label',''),actions=el('div','','maActions');
  const cancel=button('取消',()=>dialog.close()),submit=button('确认暂停',()=>{
   if(!check.checked||submit.disabled||isBusy()||!live(token))return;
   guarded(async()=>{
    submit.disabled=check.disabled=cancel.disabled=true;
    try{
     const result=await api('outlook-hold',{action:'hold24h',confirm:true,previousAt});
     if(!live(token))return;
     bench.setMailHold(result.until);dialog.close();await refresh()
    }catch(e){
     if(!live(token))return;
     error.textContent=e.message;cancel.disabled=false
    }
   })
  },'danger'),error=el('p','','maError');
  dialog.oncancel=e=>{if(cancel.disabled)e.preventDefault()};
  dialog.onclose=()=>{dialog.remove();if(holdDialog===dialog)holdDialog=null};
  check.type='checkbox';check.id='holdAck';ack.append(check,'我了解暂停后不能提前恢复，24 小时后自动结束。');
  check.onchange=()=>{submit.disabled=!check.checked};submit.id='holdConfirm';submit.disabled=true;
  error.setAttribute('role','alert');actions.append(cancel,submit);dialog.append(title,note,ack,error,actions);
  root.append(dialog);dialog.showModal()
 }
 function folderView(d){
  const when=d.latestAuditAt?'最近检查 '+fmt(d.latestAuditAt):'尚无检查时间';
  const part=section('文件夹审计',el('small',when));
  part.id='maFolders';
  const state=el('div','','maCoverage');
  for(const [name,value] of [['六类均完成',d.completeAudits],['检查不完整',d.audited-d.completeAudits],['未检查',d.total-d.audited]]){
   const stat=el('span',name+' ');stat.append(el('strong',String(value)));state.append(stat)
  }
  part.append(state);
  if(d.audited){
   const rows=folders.map(([key,name])=>{
    const done=d[key+'Done'];
    return [name,done+' / '+d.audited,done?d[key+'Count']+' 封':'—']
   });
   part.append(makeTable('各文件夹的历史审计汇总',['文件夹','完成 / 已检查','检查时邮件数'],rows));
   part.append(el('p','邮件数只合计已完成的文件夹。'+(d.externalEvidence?
    '有 '+d.externalEvidence+' 个邮箱出现微软通知域以外的发件域，可能包括自己发出的邮件。':'已保存的报告中未发现微软通知域以外的发件域。')+
    '发件域未经验证，不能据此判断邮箱是否用过。','maNote'))
  }else part.append(el('p','邮栈尚未保存全文件夹审计结果。','maBlank'));
  return part
 }
 function connectionView(d){
  const part=section('邮箱连接',el('small','共 '+d.total+' 个'));
  part.id='maConnection';
  const meter=el('progress','');
  meter.max=Math.max(1,d.total);meter.value=d.healthy;
  meter.setAttribute('aria-label','连接正常的邮箱数');
  part.append(label('连接正常',d.healthy+' / '+d.total),meter,
   label('授权待检查',d.reauth,d.reauth?'maFlag':''),label('同步异常',d.syncErrors,d.syncErrors?'maFlag':''));
  const other=d.total-d.reauth-d.syncErrors-d.healthy;
  if(other)part.append(label('其他连接状态',other));
  if(d.invalidGrant)part.append(el('p',d.invalidGrant+' 个邮箱的诊断标记为 invalid_grant，具体原因仍需核实。','maNote'));
  return part
 }
 function reviewView(d){
  const part=section('使用情况复核',el('small','收件箱历史检查'));
  part.append(label('待核实',d.pending,'maPending'),label('有使用迹象',d.flagged),label('人工标记已使用',d.markedUsed));
  const detail=el('details','');
  detail.append(el('summary','查看复核依据'),label('检查过收件箱',d.checked+' / '+d.total),
   label('已查看复核详情',d.reviewed),label('查看后状态未变',d.unchanged));
  if(d.oldestCheckAt)detail.append(label('最早检查',fmt(d.oldestCheckAt)));
  if(d.latestReviewAt)detail.append(label('最近复核',fmt(d.latestReviewAt)));
  detail.append(el('p','这里统计已保存的检查记录，可能与邮栈实时列表不同。六类文件夹的审计结果单独显示。','maNote'));
  detail.open=!!ui.side.querySelector('details[open]');part.append(detail);return part
 }
 function linkView(d){
  const part=section('链接状态',el('small','共 '+d.links+' 条'));
  part.append(label('未撤销且未过期',d.links-d.closed-d.expired),label('已撤销',d.closed),
   label('已过期且未撤销',d.expired),label('绑定或连接待检查',d.linkedIssues,d.linkedIssues?'maFlag':''),
   el('p','曾打开的链接按条去重。邮栈链接和主站发卡记录分开统计，无法逐单对应。','maNote'));
  return part
 }
 function paint(data){
  const summary=data.summary,d=summary&&!summary.stale?summary:null;
  const held=!!data.hold&&data.hold.until>data.asOf;
  heartbeat.replaceChildren(el('span','主站更新 '+fmt(data.asOf)));
  if(summary)heartbeat.append(el('span','邮栈汇总 '+fmt(summary.generatedAt)));
  bench.setMailHold(held?data.hold.until:0);bench.setCardStock(data.available,'outlook-mail');
  ui.pause.hidden=held;
  ui.hold.hidden=!held;
  ui.hold.textContent=held?data.hold.actor+' 已暂停新发卡，暂停将于 '+fmt(data.hold.until)+' 结束。':'';
  ui.pause.title=data.hold&&!held?'上次暂停已于 '+fmt(data.hold.until)+' 结束':'暂停新的 Outlook 发卡 24 小时';
  ui.stats.replaceChildren();
  for(const [name,n] of [['未发库存',data.available],['累计已发',data.issued],['曾打开的链接',d?.opened],['待核实邮箱',d?.pending]]){
   const block=el('div','');block.append(el('span',name),el('b',n==null?'—':String(n)));ui.stats.append(block)
  }
  const warnings=[];
  if(!d)warnings.push(summary?'邮栈汇总已超过 5 分钟，暂时隐藏旧数据。':'邮栈汇总暂不可用，请稍后刷新。');
  else{
   if(d.linkedIssues)warnings.push('有 '+d.linkedIssues+' 条未撤销且未过期的链接需要检查邮箱绑定或连接状态。');
   if(d.links!==data.issued+data.available||d.opened>data.issued)warnings.push('主站和邮栈的记录数量不一致，请核对更新时间。');
   if(d.audited>d.completeAudits)warnings.push('有 '+(d.audited-d.completeAudits)+' 份文件夹审计未完成。')
  }
  ui.notice.textContent=warnings.join(' ');ui.notice.hidden=!warnings.length;
  const focus=document.activeElement===ui.side.querySelector('summary');
  if(d){
   ui.folders.replaceChildren(folderView(d));
   ui.side.replaceChildren(connectionView(d),reviewView(d),linkView(d));
   if(focus)ui.side.querySelector('summary').focus({preventScroll:true})
  }else{
   ui.folders.replaceChildren();
   ui.side.replaceChildren(el('p','邮箱连接、复核和文件夹审计暂时无法显示。主站发卡记录仍可查询。','maSheet maQuiet'))
  }
 }
 async function refresh(){
  if(!ui||!active()||holdDialog?.open)return;
  const token=session,id=++request,h=historyRequest;
  $('refresh').disabled=true;
  try{
   const data=await api('outlook-audit');
   if(!live(token)||id!==request)return;
   snapshot=data;receivedAt=Date.now();
   ui.error.hidden=true;ui.content.hidden=false;paint(data);
   if(h===historyRequest){
    if(query||page!==1)await history(page,query);
    else drawHistory({page:1,total:data.issued,limit:8,items:data.recent})
   }
  }catch(e){
   if(!live(token)||id!==request)return;
   snapshot=null;ui.content.hidden=true;ui.error.hidden=false;
   ui.error.textContent=e.message+' 请刷新重试。';heartbeat.textContent='读取失败'
  }finally{if(live(token)&&id===request)$('refresh').disabled=false}
 }
 function check(){
  if(active()&&!document.hidden&&!$('refresh').disabled&&Date.now()-receivedAt>=120000)refresh()
 }
 function enter(){
  if(!active())return;
  if(ui){refresh();return}
  leave();heartbeat.textContent='正在读取发卡记录…';
  const error=el('div','','maAlert'),content=el('div',''),stats=el('div','','maStats');
  error.hidden=content.hidden=true;error.setAttribute('role','alert');
  const banner=el('div','','maBanner'),controls=el('div','','maActions');
  const manage=button('Outlook 卡池',()=>bench.outlookPool()),pause=button('暂停新发卡',showPause);
  manage.id='maPool';manage.setAttribute('aria-haspopup','dialog');
  pause.id='maPause';pause.setAttribute('aria-haspopup','dialog');controls.append(manage,pause);banner.append(stats,controls);
  const hold=el('div','','maAlert'),notice=el('div','','maAlert');
  hold.setAttribute('role','status');notice.setAttribute('role','status');
  const layout=el('div','','maLayout'),primary=el('div','','maColumn'),side=el('div','','maColumn');
  const list=historyView(),folders=el('div','');
  primary.append(list.part,folders);layout.append(primary,side);content.append(banner,hold,notice,layout);
  root.append(error,content);ui={error,content,stats,hold,notice,pause,list,folders,side};
  timer=setInterval(check,15000);refresh()
 }
 $('workDialog').addEventListener('mail-stock-changed',refresh);
 document.addEventListener('visibilitychange',check);
 window.addEventListener('pagehide',leave);
 return {enter,refresh,leave}
};
