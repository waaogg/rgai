// A UU invitation is not a chat message. No password, device ID or private URL in the
// timeline, AI context, mail, search or file store. Reading needs a live assignment.
import {deny,minute,token} from './store.mjs';
export function parseInvite(value){
 if(typeof value!=='string'||value.length>600)deny(422,'请完整粘贴 UU 远程的协助邀请。');
 const s=value.normalize('NFKC').replace(/\\(?=:|\r?\n)/g,'').trim();
 const ids=[...s.matchAll(/设备\s*(?:ID|编号|码)\s*[:：]?\s*(\d{6,12})(?![\da-z])/ig)];
 const codes=[...s.matchAll(/(?:设备\s*)?(?:验证码|连接码)\s*[:：]?\s*([a-z0-9]{6,12})(?![\da-z])/ig)];
 const urls=[...s.matchAll(/https?:\/\/[^\s，。<>]+/ig)];
 const url=urls[0]?.[0]||'';
 if(ids.length!==1||codes.length!==1||urls.length>1||url&&!/^https:\/\/uuyc\.163\.com\/invite\/[a-z0-9]{20,80}$/.test(url))
  deny(422,'请核对设备 ID 和设备验证码。链接可留空，仅支持一个网易 UU 官方邀请链接。');
 return {device:ids[0][1],code:codes[0][1],url}
}
export const inviteText='如你愿意接受远程协助，请先关闭涉及隐私的窗口，在需要协助的电脑上安装并打开网易 UU 远程，按提示登录，进入「远程协助」复制设备 ID 和验证码，再点工单里的「UU 远程」粘贴并确认。请勿发送账号密码或短信验证码。你可以随时在 UU 中断开。';
export function uuService(store,work){
 const {run,get,sign,encrypt,decrypt,throttle,tx}=store;
 const key=(id,agent,ref)=>'uu-invite/'+id+'/'+agent+'/'+ref;
 const clear=id=>run('DELETE FROM uu_shares WHERE case_id=?',id);
 function info(t,now=Date.now()){
  const agent=work.work(t.id)?.assignee;
  if(!agent||t.status==='closed')return null;
  const share=get('SELECT ref,expires,viewed,payload IS NOT NULL AS active FROM uu_shares WHERE case_id=? AND agent=? AND expires>?',t.id,agent,now);
  if(!share)return {state:'ready',ref:sign('uu-target',t.id+'/'+agent+'/'+t.cycle+'/'+t.claimedAt).slice(0,32)};
  return {state:share.active?'shared':'requested',ref:share.ref,expires:share.expires,viewed:!!share.viewed}
 }
 function request(t,actor,now){
  throttle('uu-ask/'+t.id,4,10*minute,now);
  const state=info(t,now)?.state;
  if(state==='shared')deny(409,'已有待使用的邀请，请先结束本次共享。');
  if(state==='requested')deny(409,'已邀请客户发送 UU 信息。');
  run('INSERT OR REPLACE INTO uu_shares(case_id,agent,ref,expires) VALUES(?,?,?,?)',t.id,actor.name,token(),now+30*minute);
  work.log(t.id,actor.name,'requestUU',now)
 }
 function share(t,input,now){
  if(!t.consent_at||input.consent!==true)deny(422,'请确认只向当前接待客服共享本次邀请。');
  const active=info(t,now);
  if(!active||active.ref!==input.ref)deny(409,'接待人或共享状态已变化，请刷新后重新确认。');
  throttle('uu-share/'+t.id,5,10*minute,now);
  const item=parseInvite(input.invite),agent=work.work(t.id).assignee,ref=token();
  run('INSERT OR REPLACE INTO uu_shares(case_id,agent,ref,expires,payload) VALUES(?,?,?,?,?)',
   t.id,agent,ref,now+10*minute,encrypt(key(t.id,agent,ref),JSON.stringify(item)))
 }
 function revoke(t,ref,now){
  const state=info(t,now);
  if(!state||state.ref!==ref||state.state==='ready')deny(409,'该共享已失效。');
  clear(t.id);
 }
 function reveal(t,actor,ref,now=Date.now()){
  return tx(()=>{
   work.requireMine(t.id,actor);
   throttle('uu-read/'+actor.name,20,minute,now);
   if(typeof ref!=='string'||t.status==='closed')deny(409,'请重新核对共享状态。');
   const row=get("SELECT u.* FROM uu_shares u JOIN cases c ON c.id=u.case_id WHERE c.status<>'closed' AND u.case_id=? AND u.ref=? AND u.agent=? AND u.expires>? AND u.payload IS NOT NULL",t.id,ref,actor.name,now);
   if(!row)deny(409,'邀请已撤回、已替换或已过期。');
   if(!row.viewed){
    run('UPDATE uu_shares SET viewed=? WHERE case_id=?',now,t.id);
   }
   work.log(t.id,actor.name,'viewUU',now);
   return {ref,expires:row.expires,...JSON.parse(decrypt(key(t.id,actor.name,ref),row.payload))}
  })
 }
 return {info,request,share,revoke,reveal}
}
