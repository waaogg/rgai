/* Named staff accounts. Only an unprovisioned loopback preview accepts the
   randomly generated local password. Never use DESK_HASH on the live socket. */
import {randomBytes,scrypt} from 'node:crypto';
import {promisify} from 'node:util';
import {releaseWork} from './work.mjs';
import {deny,hash,mailAddress,minute,same,token} from './store.mjs';

const derive=promisify(scrypt);
const cost={N:32768,r:8,p:3,maxmem:64*1024*1024};
const username=v=>typeof v==='string'?v.trim().toLowerCase():'';
const validName=s=>/^[a-z][a-z0-9_-]{2,31}$/.test(s);
const validSecret=s=>typeof s==='string'&&s.length>0&&s.length<=128&&!/[\x00-\x1f\x7f]/.test(s);
let deriving=0;
async function verifier(password,salt=randomBytes(16).toString('hex')){
 if(deriving>=3)deny(429,'正在验证其他登录，请稍后再试。');
 deriving++;
 try{
  const key=await derive(password,Buffer.from(salt,'hex'),32,cost);
  return 's1$'+salt+'$'+key.toString('hex')
 }finally{deriving--}
}
async function matches(password,encoded){
 const trial=await verifier(password,encoded?.split('$')[1]||'0'.repeat(32));
 return !!encoded&&same(trial,encoded)
}
function schema(store){
 store.db.exec(`CREATE TABLE IF NOT EXISTS desk_users(
  name TEXT PRIMARY KEY, role TEXT NOT NULL CHECK(role IN ('super','admin')),
  email TEXT NOT NULL, email_id TEXT NOT NULL UNIQUE, verifier TEXT NOT NULL,
  must_change INTEGER NOT NULL DEFAULT 1, enabled INTEGER NOT NULL DEFAULT 1,
  revision INTEGER NOT NULL DEFAULT 1, created INTEGER NOT NULL, changed INTEGER NOT NULL);
 CREATE TABLE IF NOT EXISTS desk_sessions(
  sid TEXT PRIMARY KEY, name TEXT NOT NULL REFERENCES desk_users(name) ON DELETE CASCADE,
  revision INTEGER NOT NULL, expires INTEGER NOT NULL);
 CREATE INDEX IF NOT EXISTS desk_sessions_user ON desk_sessions(name);
 CREATE TABLE IF NOT EXISTS desk_history(
  id INTEGER PRIMARY KEY, actor TEXT NOT NULL, action TEXT NOT NULL, target TEXT NOT NULL, at INTEGER NOT NULL);`)
}
export async function prepareAccounts(store,users){
 // Only the operator's offline deployment tool calls this function.
 if(!Array.isArray(users)||!users.length||!users.some(u=>u.role==='super'))throw Error('Missing administrator');
 const ready=[];
 for(const user of users){
  const name=username(user.name),email=mailAddress(user.email).toLowerCase();
  if(!validName(name)||!['super','admin'].includes(user.role)||!validSecret(user.secret)||user.secret.length<9)throw Error('Invalid account');
  ready.push([name,user.role,store.encrypt('staff-email/'+name,email),store.sign('staff-email',email),await verifier(user.secret)])
 }
 schema(store);
 return ()=>{
  if(store.get('SELECT 1 FROM desk_users LIMIT 1'))throw Error('Accounts already exist. Refusing to replace passwords.');
  const now=Date.now();
  for(const row of ready)store.run('INSERT INTO desk_users(name,role,email,email_id,verifier,created,changed) VALUES(?,?,?,?,?,?,?)',...row,now,now);
  store.run('DELETE FROM sessions');
  store.run('DELETE FROM desk_sessions')
 }
}
export function staffAccounts(store,{socket,origin,env}){
 schema(store);
 const {get,all,run,tx,throttle,sign}=store;
 const local=!socket&&/^http:\/\/(?:localhost|127\.0\.0\.1):\d+$/.test(origin)&&!get('SELECT 1 FROM desk_users LIMIT 1')&&/^[a-f0-9]{64}$/.test(env.DESK_HASH||'');
 if(!local&&!get("SELECT 1 FROM desk_users WHERE role='super' AND enabled=1"))throw Error('Provision a management account before starting');
 const localUser={name:'local',role:'super',must_change:0,enabled:1};
 const details=u=>({name:u.name,role:u.role,email:u.email?store.decrypt('staff-email/'+u.name,u.email):'',enabled:!!u.enabled,mustChange:!!u.must_change});
 const reply=u=>!u?{authenticated:false}:u.must_change?
  {authenticated:false,mustChange:true,name:u.name}:{authenticated:true,user:details(u),preview:!!local};
 const history=(actor,action,target)=>run('INSERT INTO desk_history(actor,action,target,at) VALUES(?,?,?,?)',actor,action,target,Date.now());
 const account=name=>get('SELECT * FROM desk_users WHERE name=? AND enabled=1',name);
 const resolve=sid=>local?(get('SELECT 1 FROM sessions WHERE sid=? AND expires>?',sid,Date.now())?localUser:null):
  get(`SELECT u.* FROM desk_sessions s JOIN desk_users u ON u.name=s.name
       WHERE s.sid=? AND s.expires>? AND s.revision=u.revision AND u.enabled=1`,sid,Date.now());
 function issue(user,previous){
  const raw=token()+token(),sid=sign('staff',raw),seconds=user.must_change?600:28800,now=Date.now();
  if(local)run('INSERT INTO sessions(sid,expires) VALUES(?,?)',sid,now+seconds*1000);
  else{
   run('DELETE FROM desk_sessions WHERE sid=? OR expires<=?',previous,now);
   run('INSERT INTO desk_sessions(sid,name,revision,expires) VALUES(?,?,?,?)',sid,user.name,user.revision,now+seconds*1000);
  }
  return {raw,seconds,body:reply(user)}
 }
 async function login(data,ip,previous){
  const name=username(data.username),key='admin-login/'+ip;
  throttle(key,8,10*minute);
  const incorrect=()=>deny(401,'账号或密码不正确。');
  if(!validName(name)||!validSecret(data.secret))incorrect();
  const u=local?localUser:account(name);
  if(local){
   if(name!=='local'||!same(hash(data.secret),env.DESK_HASH))incorrect()
  }else{
   throttle('desk-name/'+sign('staff-name',name),20,10*minute);
   if(!await matches(data.secret,u?.verifier))incorrect()
  }
  return tx(()=>{
   if(!local&&account(name)?.revision!==u.revision)incorrect();
   run('DELETE FROM bucket WHERE k=? OR k=?',key,'desk-name/'+sign('staff-name',name));
   return issue(u,previous)
  })
 }
 function live(sid,u){
  const fresh=resolve(sid);
  if(!fresh||!u||fresh.name!==u.name||fresh.revision!==u.revision)deny(401,'登录已失效，请重新登录。')
 }
 async function check(u,current,ip){
  if(local)deny(403,'本机预览使用临时密码。');
  throttle('desk-check/'+ip,8,10*minute);
  if(!validSecret(current)||!await matches(current,u.verifier))deny(400,'当前密码不正确。')
 }
 async function change(u,sid,data,ip){
  if(local)deny(403,'本机预览使用临时密码。');
  throttle('desk-change/'+ip,10,10*minute);
  if(!u.must_change)await check(u,data.current,ip);
  if(!validSecret(data.next)||data.next.trim().length<10||data.next.toLowerCase()===u.name)
   deny(400,'新密码请使用 10 至 128 个字符。');
  if(await matches(data.next,u.verifier))deny(400,'请选择不同于当前密码的新密码。');
  const encoded=await verifier(data.next);
  return tx(()=>{
   live(sid,u);
   run('UPDATE desk_users SET verifier=?,revision=revision+1,must_change=0,changed=? WHERE name=?',encoded,Date.now(),u.name);
   run('DELETE FROM desk_sessions WHERE name=?',u.name);
   history(u.name,u.must_change?'set-password':'change-password',u.name);
   return issue(account(u.name),sid)
  })
 }
 function members(){
  return {items:all("SELECT name,role,email,enabled,must_change FROM desk_users ORDER BY role DESC,name").map(details)}
 }
 async function toggle(u,sid,data,ip){
  const name=username(data.name);
  if(u.role!=='super'||u.must_change||local||typeof data.enabled!=='boolean'||!validName(name)||name===u.name)deny(403,'不能变更此账号。');
  await check(u,data.current,ip);
  return tx(()=>{
   live(sid,u);
   if(!run("UPDATE desk_users SET enabled=?,revision=revision+1,changed=? WHERE name=? AND role='admin'",Number(data.enabled),Date.now(),name).changes)deny(400,'请选择管理员账号。');
   run('DELETE FROM desk_sessions WHERE name=?',name);
   if(!data.enabled)releaseWork(store,name,u.name,Date.now());
   history(u.name,data.enabled?'enable':'disable',name);return members()
  })
 }
 function logout(sid){run(local?'DELETE FROM sessions WHERE sid=?':'DELETE FROM desk_sessions WHERE sid=?',sid)}
 return {local,login,resolve,reply,logout,live,check,change,members,toggle}
}
