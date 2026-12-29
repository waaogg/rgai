import {brevoFile} from './brevo.mjs';
import {conversations} from '../inbox/threads.mjs';
import {chinaTime,slotLabel} from '../inbox/booking.mjs';
const mark=text=>String(text).replace(/[&<>"']/g,ch=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[ch]));
const htmlText=s=>mark(s).replace(/\n/g,'<br>');
const states={waiting:'待接手',urgent:'优先处理',claimed:'已接手',replied:'已回复',closed:'已结束'};
const bookStates={requested:'等客服安排',proposed:'等访客确认',confirmed:'时间已确认',cancelled:'已取消',done:'已完成'};
const formatSize=bytes=>bytes>=1048576?(bytes/1048576).toFixed(1)+' MB':Math.max(1,Math.ceil(bytes/1024))+' KB';
const filename=f=>f.name+'（'+formatSize(f.bytes)+'）';
const titles={first:'新工单',urgent:'请优先接待',followup:'访客追问',supplement:'访客补充',unclaimed:'尚未接手',noanswer:'等待答复',bookUpdate:'预约有变化'};
export function composeTicket(store,job,origin,provider,now=Date.now(),channel='',brevoReplies=false){
 const {get,run,sign}=store;
 const t=get('SELECT t.policy,t.cycle,c.last_guest,c.source,COALESCE(f.synthetic,0) AS demo FROM ticket_info t JOIN cases c ON c.id=t.case_id LEFT JOIN intake_flags f ON f.case_id=t.case_id WHERE t.case_id=?',job.case_id);
 if(!t||t.policy<3)return null;
 const inbox=conversations(store);
 const thread=inbox.current(undefined,job.case_id);
 const {code,topic,details,status,booking}=thread;
 const messages=thread.messages.filter(m=>!m.card);
 const target=get('SELECT target_seq FROM mail_targets WHERE job_id=?',job.id)?.target_seq;
 const focus=messages.find(m=>m.seq===target&&m.speaker==='guest')||messages.findLast(m=>m.speaker==='guest');
 const tag=sign('mail-routing-v1',job.version+'/'+job.uniq).slice(0,40);
 const getInbound=get("SELECT healthy,result FROM mail_cursor WHERE version=?",job.version);
 const reply=brevoReplies||provider==='netease'&&getInbound?.healthy>now-120000&&getInbound?.result==='ready';
 const title=(t.demo?'回复联调 · ':'')+(titles[job.kind]||'新进展')+' · '+topic;
 const link=origin+'/desk/#'+code;
 const info=[['接待状态',states[status]],['提交时间',chinaTime(thread.born)+'（北京时间）'],['来源',(t.source==='full'?'喵喵屋首页':'安装方案')+(thread.fromAdvisor?' · AI 转人工':'')],...details.map(d=>[d.label,d.value])];
 if(thread.nickname)info.unshift(['客户称呼',thread.nickname]);
 if(booking)info.push(['预约',bookStates[booking.state]+(booking.starts?' · '+slotLabel(booking):'')]);
 // Attach files from the new visitor message once. Escalation notices never repeat file payloads.
 const files=target&&focus?.seq===target?focus.files:[];
 const eligible=channel==='brevo_api'?files.filter(f=>brevoFile(f.name)):files;
 const attachments=eligible.map(f=>{
  const part=inbox.files.fetch(f.id,null,false);
  return {filename:part.name,content:part.body,contentType:part.mime,contentDisposition:'attachment'};
 });
 const relevant=[...new Set([messages[0],...messages.slice(-6),focus])].filter(Boolean).sort((a,b)=>a.seq-b.seq);
 const lines=relevant.map(m=>({by:(m.speaker==='guest'?'访客':'客服')+'　'+chinaTime(m.at),body:m.text||'已发送附件',names:m.files.map(filename).join('、')}));
 const omitted=messages.length>lines.length;
 const replyHint=reply?'直接点“回复”，可连续补充多条。请保留主题和原信引用，有新留言时请回复最新通知。AI 会自动审核并同步你新写的正文。有异常时请在工作台查看「回信异常」。请勿转发。':'请点击下方管理面板链接，在站内回复。';
 const alert=t.demo?'这是一张经授权的模拟工单，可直接回复一句示例文字。':'附件来自访客，打开文件前请核实来源。';
 const receipt=reply?'工单关联码 MWR4-'+tag:'';
 const head='【喵喵屋】'+code+' '+title;
 const siteOnly=files.length-attachments.length;
 const attachNote=(attachments.length?'随信附上 '+attachments.length+' 个文件。'+alert:(t.demo?alert:''))+
  (siteOnly?'有 '+siteOnly+' 个文件仅在管理面板提供。请打开工单查看完整附件。':'');
 const text=['--- 请在此行上方回复 ---',head,replyHint,'',...info.map(([a,b])=>a+'　'+b),'',omitted?'首条问题与最近对话，完整记录见管理面板':'工单对话',
 ...lines.flatMap(m=>[m.by,m.body,m.names?'附件　'+m.names:'','']),attachNote,'管理面板 '+link,receipt].join('\n');
 const rows=info.map(([k,v])=>'<tr><td style="padding:6px 12px 6px 0;width:35%;color:#547068;vertical-align:top">'+mark(k)+'</td><td style="padding:6px 0;word-break:break-word">'+mark(v)+'</td></tr>').join('');
 const history=lines.map(m=>'<div style="margin:0 0 14px;padding:12px 16px;background:#f0f6f2;border-left:3px solid #337461;border-radius:5px"><small style="color:#4e6a60">'+mark(m.by)+'</small><div style="padding-top:4px;line-height:1.65;word-break:break-word">'+htmlText(m.body)+'</div>'+(m.names?'<p style="margin:6px 0 0;font-size:13px">附件　'+mark(m.names)+'</p>':'')+'</div>').join('');
 const html='<!doctype html><html lang="zh-CN"><body style="background:#f2f5f0;margin:0;color:#153b32;font-family:system-ui,sans-serif">'+
 '<div style="margin:0 auto;max-width:610px;background:#fff;line-height:1.65"><div style="padding:9px 22px;color:#536760;font-size:12px">--- 请在此行上方回复 ---</div>'+
 '<div style="padding:20px 24px;background:#133b31;color:#fff7df"><div style="font-size:14px">喵喵屋　'+mark(code)+'</div><h1 style="font-size:22px;line-height:1.4;margin:5px 0">'+mark(title)+'</h1></div>'+
 '<div style="padding:18px 24px"><div style="margin:0 0 14px;color:#6b4e17">'+mark(replyHint)+'</div><table role="presentation" width="100%" style="border-top:1px solid #cbdad2;font-size:15px;table-layout:fixed">'+rows+'</table>'+
 '<h2 style="font-size:17px;margin:16px 0 10px">'+(omitted?'首条问题与最近对话':'工单对话')+'</h2>'+history+
 (attachNote?'<p style="font-size:13px">'+mark(attachNote)+'</p>':'')+
 '<a href="'+mark(link)+'" style="display:inline-block;background:#165944;color:white;padding:10px 18px;border-radius:22px;font-weight:600;text-decoration:none">在管理面板查看 '+mark(code)+'</a>'+
 '<div style="font-size:11px;word-break:break-all;color:#61776e;margin-top:20px">'+mark(receipt)+'</div></div></div></body></html>';
 if(reply){
  run(`INSERT INTO mail_refs(job_id,tag,cycle,guest_seq,created) VALUES(?,?,?,?,?)
    ON CONFLICT(job_id) DO UPDATE SET cycle=excluded.cycle,guest_seq=excluded.guest_seq,created=excluded.created`,
   job.id,sign('mail-ref',tag),t.cycle,t.last_guest,now);
 }
 return {subject:head,text,html,attachments,reply,mid:reply?'mwr4-'+tag:undefined};
}
