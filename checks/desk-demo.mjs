// Local-only harness. Never reads production secrets or starts a mail worker.
import {randomBytes,randomUUID} from 'node:crypto';
import {spawn} from 'node:child_process';
import {once} from 'node:events';
import {createServer} from 'node:net';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {openDesk} from '../rollout/dist-live/inbox/store.mjs';
import {conversations} from '../rollout/dist-live/inbox/threads.mjs';
import {prepareAccounts} from '../rollout/dist-live/inbox/accounts.mjs';
import {items} from '../rollout/dist-live/inbox/offers.mjs';
import {policyName} from '../rollout/dist-live/inbox/intake.mjs';
export {items};
export const request=(body={})=>({request:randomUUID(),consent:true,source:'full',nickname:'演示客户',disclosure:policyName,topic:'选择和费用',
 details:{product:items.office.label,member:'没有会员',goal:'每周整理 Excel 表格'},text:'我是初学者，能教我整理几张表格吗？',...body});
export async function demo(){
 const dir=mkdtempSync(join(tmpdir(),'mw-qa-staff-'));
 const probe=createServer().listen(0,'127.0.0.1');await once(probe,'listening');const port=probe.address().port;
 await new Promise(resolve=>probe.close(resolve));
 const origin='http://127.0.0.1:'+port;
 const env=Object.fromEntries(['SystemRoot','SystemDrive','PATH','TEMP','TMP','HOME','LANG','COMSPEC','WINDIR'].filter(k=>process.env[k]).map(k=>[k,process.env[k]]));
 Object.assign(env,{APP_ORIGIN:origin,INBOX_DIR:dir,TEST_PORT:String(port),VISITOR_KEY:randomBytes(32).toString('hex'),
  RGAI_AI_ENABLED:'0',RGAI_DESK_AI_ENABLED:'0',INBOX_KEY:randomBytes(32).toString('hex')});
 const s=openDesk(env),box=conversations(s);
 const users=['xiaoyu','xiaoyu2'].map((name,i)=>({name,email:name+'@example.invalid',role:i?'admin':'super',secret:randomUUID()}));
 const seed=await prepareAccounts(s,users);
 s.tx(seed);s.run('UPDATE desk_users SET must_change=0');
 const path=fileURLToPath(new URL('../rollout/dist-live/server.mjs',import.meta.url));
 const server=spawn(process.execPath,[path],{env,stdio:['ignore','pipe','inherit'],windowsHide:true});
 const close=async()=>{if(server.exitCode===null&&server.signalCode===null){const end=once(server,'exit');server.kill();await end}
  s.db.close();rmSync(dir,{recursive:true,force:true,maxRetries:4})};
 await Promise.race([once(server.stdout,'data'),once(server,'exit').then(()=>{throw Error('local server exited before startup')})]);
 return {origin,box,s,users,close}
}
