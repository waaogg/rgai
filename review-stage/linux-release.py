"""Server-side, release-specific deployment. No credentials or ticket content are returned."""
from pathlib import Path,PurePosixPath
from contextlib import closing
import hashlib,json,os,subprocess,shutil,tempfile,sqlite3,tarfile,re,time,sys,stat,pwd,fcntl
from datetime import datetime,timezone
os.umask(0o077)
base=Path('/opt/rgai-live')
backup=Path(__file__).resolve().parent
old=base/'releases/r4.8-outlook-20261229-a83ad326'
new=base/'releases'/backup.name
current=base/'current'
dbfile=Path('/var/lib/rgai-live/consult.sqlite')
proxy=Path('/opt/1panel/apps/openresty/openresty/conf/conf.d/rgai.waaogg.cn.conf')
nginx='4994fcfc10a5c1d4a00427312777a414f59a3a0f738ac6bc11d69a8f79955a72'
node='/usr/local/bin/node'
web='rgai-live.service'
mail='rgai-live-mail.service'
socket='rgai-live.socket'
host='rgai.waaogg.cn'
drop=Path('/etc/systemd/system/rgai-live-mail.service.d/rgai-reply-ai.conf')
config="[Service]\nEnvironmentFile=-/etc/rgai-live-ai.env\nEnvironment=RGAI_MAIL_AI_ENABLED=1\nEnvironment=RGAI_MAIL_AI_DAILY_LIMIT=500\n"
extras=('case_people','customer_profiles','case_profiles','customer_access','service_orders','uu_shares','mail_reviews','mail_analysis','mail_authors','past_bookings')
minimal={'PATH':'/usr/local/bin:/usr/bin:/bin','LANG':'C.UTF-8','HOME':'/nonexistent','RGAI_AI_ENABLED':'0'}
def now():return datetime.now(timezone.utc).isoformat()
def say(key,**fields):print(json.dumps(dict(check=key,utc=now(),**fields),ensure_ascii=True),flush=True)
def check(cond,reason):
 if not cond:raise RuntimeError(reason)
def sha(data):return hashlib.sha256(data).hexdigest()
def hashfile(f):return sha(f.read_bytes())
def rel(name):
 p=PurePosixPath(name)
 return p.as_posix()==name and not p.is_absolute() and '..' not in p.parts and '\\' not in name and bool(p.parts)
def listing(f):
 lines=(backup/f).read_text().splitlines()
 mapping={p:h for h,p in [s.split('  ',1) for s in lines]}
 check(len(lines)==len(mapping) and all(rel(p) and re.fullmatch('[a-f0-9]{64}',h) for p,h in mapping.items()),'invalid manifest')
 return mapping
def filemap(root):
 check(root.is_dir() and not root.is_symlink(),'release must be an actual directory')
 values={}
 for p in root.rglob('*'):
  check(not p.is_symlink(),'release contains links')
  if p.is_file():values[p.relative_to(root).as_posix()]=hashfile(p)
 return values
def verifytree(root,manifest):
 files=filemap(root)
 diff=[p for p in set(files)|set(manifest) if files.get(p)!=manifest.get(p)]
 if diff:say('unexpected-files',count=len(diff),known=[p for p in diff if p in manifest][:6])
 check(not diff,'release mismatch')
 say('verified-release',release=root.name,files=len(files))
def unpack(archive,root,digests=None):
 found=set()
 with tarfile.open(backup/archive,'r:gz') as t:
  for item in t:
   name=item.name
   check(item.isfile() and rel(name) and name not in found and 0<item.size<4*1024*1024,'archive entries')
   data=t.extractfile(item).read();found.add(name)
   if digests is not None:check(sha(data)==digests.get(name),'payload checksum')
   else:check(name.startswith(('checks/','temp/assist-fixtures/')),'test payload location')
   dest=root/name
   dest.parent.mkdir(parents=True,exist_ok=True)
   check(dest.resolve().is_relative_to(root.resolve()) and not dest.is_symlink(),'unsafe location')
   dest.write_bytes(data);dest.chmod(0o644)
 if digests is not None:check(found==set(digests),'missing inputs')
def execok(args,*,cwd=None,env=None,timeout=60,as_test=False):
 kwargs={}
 if as_test:
  u=pwd.getpwnam('nobody')
  kwargs=dict(user=u.pw_uid,group=u.pw_gid,extra_groups=[])
 r=subprocess.run(args,cwd=cwd,env=env if env is not None else minimal,capture_output=True,timeout=timeout,**kwargs)
 check(r.returncode==0,'command failed: '+Path(args[0]).name+' / '+str(r.returncode))
 return r.stdout.decode('utf8','replace').strip()
def system(*args):return execok(['systemctl',*args],timeout=105)
def health():
 check(system('is-active',socket,web,mail).split()==['active']*3,'inactive unit')
 pids=[int(system('show',service,'--property=MainPID','--value')) for service in (web,mail)]
 check(all(pid>0 for pid in pids),'main pid missing')
 roots=[(Path('/proc')/str(pid)/'cwd').resolve().name for pid in pids]
 check(roots==[current.resolve().name]*2,'incorrect running directory')
 return pids
def basecheck(expected):
 check(backup.parent==base/'backups' and re.fullmatch(r'r4\.9-mail-audit-20261229-[a-f0-9]{8}',backup.name),'unexpected release path')
 check(backup.name.endswith(hashfile(backup/'release.sha256')[:8]),'release id mismatch')
 check(current.is_symlink() and current.resolve()==expected and expected in (old,new),'active version mismatch')
 check(hashfile(proxy)==nginx,'OpenResty configuration changed')
 check(dbfile.is_file() and dbfile.stat().st_size>1024,'database missing')
 check(shutil.disk_usage(base).free>1024**3,'disk space')
 check(os.geteuid()==0 and backup.stat().st_mode&0o077==0,'release permissions')
 return health()
def dbread(file=dbfile):
 return sqlite3.connect('file:'+str(file)+'?mode=ro',uri=True,timeout=8)
def integrity(db):
 check(db.execute('PRAGMA quick_check').fetchone()==('ok',),'database integrity')
 check(not db.execute('PRAGMA foreign_key_check').fetchone(),'database references')
def measures(db,full=False):
 tables=('cases','messages','ticket_info','bookings','attachments','desk_users','intake','mail_receipts')
 result={t:db.execute('SELECT count(*) FROM '+t).fetchone()[0] for t in tables}
 result['bytes']=db.execute('SELECT coalesce(sum(bytes),0) FROM attachments').fetchone()[0]
 result['status']=dict(db.execute('SELECT status,count(*) FROM cases GROUP BY status'))
 result['mail_pending']=db.execute("SELECT count(*) FROM jobs WHERE status IN ('pending','retry','sending')").fetchone()[0]
 result['verified_mail']=db.execute("SELECT count(*) FROM settings WHERE verified=1 AND enabled=1").fetchone()[0]
 result['card_pool']=db.execute('SELECT count(*) FROM card_pool').fetchone()[0]
 result['card_deliveries']=db.execute('SELECT count(*) FROM card_deliveries').fetchone()[0]
 result['brevo_active']=db.execute('SELECT count(*) FROM brevo_incoming WHERE active_at IS NOT NULL').fetchone()[0]
 result['enabled_super']=db.execute("SELECT count(*) FROM desk_users WHERE enabled=1 AND role='super'").fetchone()[0]
 if full:
  for table in ('staff_work','staff_feed','cash_channels','cash_cards','staff_actions','staff_authors','staff_drafts',*extras):
   result[table]=db.execute('SELECT count(*) FROM '+table).fetchone()[0]
  result['assigned']=db.execute('SELECT count(*) FROM staff_work WHERE assignee IS NOT NULL').fetchone()[0]
  result['allowed']=db.execute('SELECT count(*) FROM staff_work WHERE ai_allowed=1').fetchone()[0]
  check(result['cases']==result['staff_work']==result['staff_feed']==result['ticket_info'],'case totals out of sync')
 return result
def snapshot(directory):
 directory.mkdir(mode=0o700,exist_ok=False)
 target=directory/'consult.sqlite'
 with closing(dbread()) as src,closing(sqlite3.connect(target)) as db:
  src.backup(db,pages=256,sleep=.05)
  db.commit();integrity(db);data=measures(db,True)
 check(target.stat().st_mode&0o077==0,'backup permissions')
 (directory/'manifest.json').write_text(json.dumps({'saved':now(),'sha256':hashfile(target),'aggregates':data}))
 return data
def rehearsal():
 with tempfile.TemporaryDirectory(dir=backup,prefix='rehearsal-') as temp:
  folder=Path(temp);original=folder/'snapshot'
  before=snapshot(original)
  restored=folder/'restored';restored.mkdir()
  with closing(dbread(original/'consult.sqlite')) as src,closing(sqlite3.connect(restored/'consult.sqlite')) as test:
   src.backup(test);test.commit();integrity(test)
  script="import {openDesk} from './inbox/store.mjs';const s=openDesk({INBOX_DIR:process.argv[1],INBOX_KEY:process.env.INBOX_KEY});s.db.close();"
  for _ in range(2):
   execok([node,'--env-file=/etc/rgai-live-db.env','--input-type=module','-e',script,str(restored)],cwd=new,timeout=20)
  with closing(dbread(restored/'consult.sqlite')) as migrated:
   integrity(migrated);after=measures(migrated,True)
   check(all(after[k]==v for k,v in before.items()),'restored aggregates differ')
   check(all(before[n]==after[n] for n in extras),'changed persisted data')
   with closing(dbread(original/'consult.sqlite')) as old_db:
    for sql in ('SELECT case_id,assignee,waiting,ai_allowed,ai_at,private_rev FROM staff_work ORDER BY case_id','SELECT * FROM cash_channels ORDER BY channel','SELECT * FROM cash_cards ORDER BY seq','SELECT * FROM desk_users ORDER BY name','SELECT * FROM bookings ORDER BY case_id','SELECT * FROM settings ORDER BY id'):
     check(migrated.execute(sql).fetchall()==old_db.execute(sql).fetchall(),'previous rows changed')
   with closing(dbread(original/'consult.sqlite')) as old_db:
    for sql in ('SELECT * FROM card_pool ORDER BY id','SELECT * FROM card_deliveries ORDER BY case_id'):
     check(migrated.execute(sql).fetchall()==old_db.execute(sql).fetchall(),'card stock changed')
   check(not migrated.execute("SELECT 1 FROM card_pool WHERE product NOT IN ('codex-otp','outlook-mail')").fetchone(),'existing stock product mismatch')
   check(after['enabled_super'] and after['verified_mail'],'missing previous service state')
  say('restore-and-migrate',integrity=True,foreign_keys=True,counts_preserved=True,passes=2,permissions_preserved=True,channels=after['cash_channels'],mail_preserved=True,existing_rows_compared=True)
def qa():
 with tempfile.TemporaryDirectory(prefix='mw-check-') as tmp:
  root=Path(tmp)
  unpack('qa.tar.gz',root)
  (root/'rollout').symlink_to(new,target_is_directory=True)
  for f in [root,*root.rglob('*')]:
   if f.is_dir() and not f.is_symlink():f.chmod(0o755)
  # Only synthetic fixtures and public runtime files are readable in the QA directory.
  for name in delta:
   if name.endswith(('.js','.mjs')):execok([node,'--check',str(new/name)],cwd=root,as_test=True)
  execok(['/usr/bin/python3','-I','-B','checks/test_audit.py'],cwd=root,as_test=True)
  say('audit-publisher-tests',synthetic=True,permissions=True)
  for name,options in [('mail-audit.test.mjs',['--test']),('card-pool.test.mjs',['--test']),('outlook-migration.test.mjs',['--test']),('workbench.test.mjs',['--test']),('advisor.test.mjs',['--test']),('reception.test.mjs',['--test']),('reply-canary.mjs',[]),('units.mjs',[]),('brevo-inbound.mjs',[])]:
   out=subprocess.run([node,*options,'checks/'+name],cwd=root,capture_output=True,timeout=40,env=minimal,user='nobody',group=pwd.getpwnam('nobody').pw_gid,extra_groups=[])
   say('node-check',file=name,exit=out.returncode)
   if out.returncode!=0:
    (backup/('synthetic-'+name+'.log')).write_bytes(out.stdout+out.stderr)
    raise RuntimeError('synthetic test failed: '+name)
  env=dict(minimal)
  proc=subprocess.run([node,'checks/assist-canary.mjs','--ocr'],cwd=root,capture_output=True,timeout=37,env=env,user='nobody',group=pwd.getpwnam('nobody').pw_gid,extra_groups=[])
  check(proc.returncode==0,'reader error')
  readers=[json.loads(line)['reader'] for line in proc.stdout.decode().splitlines() if line.startswith('{') and 'reader' in line]
  check(len(readers)==1 and all(readers[0].get(k) for k in ('pdf','docx','xlsx','pptx','png')),'reader regression')
  say('document-readers',pdf=True,office=True,ocr=True)
def stage():
 basecheck(old);verifytree(old,previous)
 check(hashfile(backup/'prior.sha256')=='a83ad326e0d88e11be391950ad4fd3749194e8dfc8bc776f3a7b52d31d2b19be','R4.8 baseline mismatch')
 check(all(not os.path.lexists(p) for p in audit_files()),'reporter files already exist')
 check(len(previous)==3266 and len(release)>=len(previous) and previous.keys()<=release.keys(),'inventories')
 check({k:v for k,v in release.items() if v!=previous.get(k)}==delta,'delta does not match')
 check(not any('/node_modules/' in k or k.startswith('/') for k in delta),'unexpected dependency')
 if not new.exists():
  with tempfile.TemporaryDirectory(prefix='.cards-',dir=new.parent) as d:
   part=Path(d)/'site';shutil.copytree(old,part,symlinks=True)
   unpack('delta.tar.gz',part,delta)
   check(filemap(part)==release,'candidate does not match expected release')
   check(not new.exists(),'version already exists')
   part.rename(new)
 verifytree(new,release)
 (backup/'prior').write_text(str(old)+'\n')
 qa();rehearsal()
 basecheck(old)
 (backup/'prepared').write_text(now())
 say('staged',new=new.name,active=current.resolve().name,proxy_unchanged=True)
reporter=base/('rgai-mail-audit-'+backup.name[-8:]+'.py')
unit=Path('/etc/systemd/system/rgai-mail-audit.service')
timer=unit.with_suffix('.timer')
report=Path('/run/rgai-mail-audit/overview.json')
def audit_files():
 with tarfile.open(backup/'qa.tar.gz','r:gz') as tar:
  script=tar.extractfile('checks/maildesk-audit.py').read()
 service=f"""[Unit]
Description=Publish numeric Maildesk audit summary for RGAI
After=maildesk.service

[Service]
Type=oneshot
User=maildesk
Group=rgai-live
ExecStart=/usr/bin/python3 -I -B {reporter}
RuntimeDirectory=rgai-mail-audit
RuntimeDirectoryMode=0750
RuntimeDirectoryPreserve=yes
UMask=0027
NoNewPrivileges=yes
ProtectSystem=strict
ReadOnlyPaths=/var/lib/maildesk
InaccessiblePaths=/var/lib/rgai-live
ProtectHome=yes
PrivateDevices=yes
PrivateTmp=yes
PrivateNetwork=yes
RestrictAddressFamilies=AF_UNIX
CapabilityBoundingSet=
TimeoutStartSec=20
"""
 timer_data="""[Unit]
Description=Update Maildesk audit summary every two minutes

[Timer]
OnBootSec=30s
OnUnitActiveSec=2min
AccuracySec=5s

[Install]
WantedBy=timers.target
"""
 return {reporter:script,unit:service.encode(),timer:timer_data.encode()}
def install_reporter():
 targets=audit_files()
 check(base.stat().st_uid==0 and base.stat().st_mode&0o022==0,'unsafe reporter parent directory')
 check(not os.path.lexists(report.parent) and all(not os.path.lexists(f) for f in targets),'audit path already exists')
 (backup/'audit-start').write_text(now())
 for f,payload in targets.items():
  with f.open('xb') as target:target.write(payload)
  f.chmod(0o644)
 system('daemon-reload')
 system('start',unit.name)
 system('enable','--now',timer.name)
 verify_report()
def remove_reporter():
 if not (backup/'audit-start').exists():return
 targets=audit_files()
 for f,payload in targets.items():
  if os.path.lexists(f):check(not f.is_symlink() and f.read_bytes()==payload,'changed reporter file')
 if timer.exists():system('disable','--now',timer.name)
 if unit.exists():system('stop',unit.name)
 for f in targets:f.unlink(missing_ok=True)
 system('daemon-reload')
 if report.is_file() and not report.is_symlink() and not report.parent.is_symlink():report.unlink()
 if report.parent.is_dir() and not report.parent.is_symlink() and not any(report.parent.iterdir()):report.parent.rmdir()
def verify_report():
 for f,payload in audit_files().items():
  check(not f.is_symlink() and f.read_bytes()==payload and f.stat().st_uid==0,'audit service integrity')
 check(system('is-active',timer.name)=='active' and system('is-enabled',timer.name)=='enabled','audit timer')
 check(system('is-active','maildesk.service')=='active','maildesk service')
 check(report.is_file() and not report.is_symlink() and stat.S_IMODE(report.stat().st_mode)==0o640,'report permissions')
 # Run the exact deployed reader as the website's real unprivileged identity.
 script="""import {readMailSummary} from './inbox/mail-audit.mjs';
 import {accessSync,constants} from 'node:fs';
 const data=readMailSummary();
 if(!data||data.stale)process.exit(5);
 for (const file of ['live','history-review','customer-links']){
  try{accessSync('/var/lib/maildesk/'+file+'.sqlite',constants.R_OK);process.exit(6)}
  catch(e){if(e.code!=='EACCES')process.exit(7)}
 }
 console.log(JSON.stringify(data));"""
 raw=execok(['/usr/sbin/runuser','-u','rgai-live','--',node,'--input-type=module','-e',script],cwd=new)
 d=json.loads(raw)
 say('audit-publisher',fresh=True,source_isolated=True,**{k:d[k] for k in ('generatedAt','checked','total','pending','flagged','markedUsed','reviewed','unchanged','links','opened','closed','expired')})
def curl(path):
 data=subprocess.run(['/usr/bin/curl','-fsS','--max-time','8','--resolve',host+':443:127.0.0.1','https://'+host+path],capture_output=True,timeout=11,env=minimal)
 check(data.returncode==0,'https '+path)
 return data.stdout
def external(version):
 expected=release if version==new else previous
 for path,f in [('/','full.html'),('/install/','friend.html'),('/desk/','inbox/desk.html'),('/desk/app.js','inbox/desk.js'),('/installation/ask.js','static/installation/ask.js')]+([('/installation/offers.js','static/installation/offers.js'),('/desk/workbench.js','inbox/workbench.js'),('/desk/workbench.css','inbox/workbench.css'),('/desk/calendar.css','inbox/calendar.css'),('/desk/calendar.js','inbox/calendar.js'),('/installation/ask.css','static/installation/ask.css')] if version==new else []):
  data=curl(path)
  check(sha(data)==expected[f], 'served bytes differ on '+path)
 check(json.loads(curl('/desk/api/session')).get('authenticated')==False,'invalid guest session')
 if version==new:
  for route,method in [('outlook-audit','GET'),('outlook-hold','POST')]:
   code=execok(['/usr/bin/curl','-sS','-o','/dev/null','-w','%{http_code}','--max-time','8','--resolve',host+':443:127.0.0.1','-X',method,'https://'+host+'/desk/api/'+route])
   check(code=='401','guest route protection '+route)
  say('audit-guest-locked',read=True,hold=True)
 say('https-origin',version=version.name,portal=True,install=True,desk=True,assets=True,session_locked=True)
def live_db(full,after=0,check_idle=False):
 with closing(dbread()) as db:
  db.execute('BEGIN');integrity(db);data=measures(db,full)
  pulse=int(db.execute("SELECT v FROM meta WHERE k='alive'").fetchone()[0])
  check(pulse>=after and time.time()*1000-pulse<48000,'mail pulse')
  check(data['enabled_super'] and data['verified_mail'],'previous mail or account configuration')
  if check_idle:
   check(not db.execute("SELECT 1 FROM jobs WHERE status='sending' LIMIT 1").fetchone(),'outgoing mail in progress')
   check(not db.execute('SELECT 1 FROM brevo_queue LIMIT 1').fetchone(),'incoming mail pending')
  say('production-db',integrity=True,foreign_keys=True,accounts=True,feed=full,mail_enabled=True,mail_pulse_seconds=max(0,int(time.time()-pulse/1000)),configured_channels=data.get('cash_channels',0))
  return data
def state(version,after=0):
 pids=basecheck(version);external(version)
 data=live_db(True,after)
 if version==new:
  verify_report()
  check(drop.is_file() and drop.read_text()==config,'missing reply AI configuration')
  env=(Path('/proc')/str(pids[1])/'environ').read_bytes().split(b'\x00')
  check(b'RGAI_MAIL_AI_ENABLED=1' in env and any(line.startswith(b'OPENCODE_GO_API_KEY=') and len(line)>30 for line in env),'missing worker model')
  with closing(dbread()) as db:
   check(all(db.execute("SELECT 1 FROM sqlite_master WHERE type='table' AND name=?",(k,)).fetchone() for k in extras),'expected tables missing')
   stock=db.execute("SELECT count(*) FILTER (WHERE issued IS NULL),count(issued) FROM card_pool WHERE product='outlook-mail'").fetchone()
   db.execute('SELECT 1 FROM card_deliveries LIMIT 1')
   say('outlook-card-pool-live',available=stock[0],issued=stock[1],mail_ai=True)
 check(health()==pids,'process changed during validation')
 return data
def change(to):
 check(to in [old,new] and to.parent==base/'releases' and not to.is_symlink(),'refuse unknown target')
 tmp=base/('.current-'+backup.name+'-'+os.urandom(4).hex())
 os.symlink(to,tmp);os.replace(tmp,current)
def check_classifier():
 check(drop.is_file() and not drop.is_symlink() and drop.read_text()==config,'mail AI configuration drift')
def restart():
 system('restart',web,mail)
 check(system('is-active',socket)=='active','socket changed')
def rollback():
 basecheck_path=current.resolve()
 check(basecheck_path==new and current.is_symlink(),'rollback target changed')
 # R4.8 had separate inventories but could not enforce a temporary safety hold.
 with closing(dbread()) as db:
  row=db.execute("SELECT v FROM meta WHERE k='outlook-safety-hold'").fetchone()
  check(not row or json.loads(row[0])['at']+86400000<=time.time()*1000,'rollback blocked by an active Outlook hold')
 verifytree(old,previous)
 check_classifier();change(old);restart()
 time.sleep(2)
 state(old);remove_reporter();(backup/'rolled-back').write_text(now())
 say('rolled-back',selected=current.resolve().name,database_preserved=True)
def activate():
 check((backup/'prepared').is_file(),'incomplete staging checks')
 check(not (backup/'activated').exists(),'already activated')
 basecheck(old);verifytree(old,previous);verifytree(new,release)
 external(old)
 check(hashfile(proxy)==nginx,'configuration drift')
 live_db(False,check_idle=True)
 check(not (backup/'pre-switch').exists(),'pre-switch backup already exists')
 rollbackFile=backup/'rollback.sh'
 rollbackFile.write_text('#!/bin/sh\nset -eu\nexec /usr/bin/python3 -I -B -u '+str(backup/'linux-release.py')+' rollback\n')
 rollbackFile.chmod(0o700)
 check_classifier()
 before=snapshot(backup/'pre-switch')
 say('consistent-snapshot',verified=True)
 live_db(False,check_idle=True)
 basecheck(old)
 cutoff=int(time.time()*1000)
 try:
  check_classifier()
  install_reporter()
  change(new);restart()
  # The .socket always remains active. Wait for both workers to reach the candidate.
  for i in range(18):
   with closing(dbread()) as db:
    if int(db.execute("SELECT v FROM meta WHERE k='alive'").fetchone()[0])>=cutoff:break
   time.sleep(.7)
  latest=state(new,cutoff)
  for key in ('cases','messages','attachments','ticket_info','bookings','desk_users','bytes','intake','verified_mail','brevo_active','case_people','service_orders','customer_profiles','mail_reviews','mail_analysis','mail_authors','mail_receipts','card_pool','card_deliveries'):
   check(latest[key]>=before[key],'aggregate changed: '+key)
  check(latest['cash_channels']>=before['cash_channels'] and latest['cash_cards']>=before['cash_cards'],'payment state changed')
  pids=health();time.sleep(3)
  check(pids==health(),'service restarted unexpectedly')
  (backup/'activated').write_text(now())
  say('activated',selected=new.name,old=old.name,data_preserved=True,configured_channels=latest['cash_channels'],rollback_ready=True)
 except BaseException:
  if current.resolve()==new:rollback()
  elif current.resolve()==old:remove_reporter()
  raise
def run():
 global previous,release,delta
 check(len(sys.argv)==2,'one operation required')
 op=sys.argv[1]
 previous,release,delta=[listing(name+'.sha256') for name in ('prior','release','delta')]
 if op=='stage':stage()
 elif op=='rehearse':basecheck(old);verifytree(new,release);rehearsal()
 elif op=='activate':activate()
 elif op=='verify':
  verifytree(new,release);state(new);say('healthy',release=new.name,units=3,proxy_unchanged=True)
 elif op=='status':
  choice=current.resolve();check(choice in (old,new),'unknown current')
  state(choice);say('status',active=choice.name,prepared=(backup/'prepared').exists(),activated=(backup/'activated').exists())
 elif op=='rollback':rollback()
 else:raise RuntimeError('unsupported operation')
if __name__=='__main__':
 try:
  with (backup/'operation.lock').open('a') as lock:
   fcntl.flock(lock,fcntl.LOCK_EX|fcntl.LOCK_NB);run()
 except BaseException as ex:
  say('stopped',error=type(ex).__name__,reason=str(ex)[:120] if isinstance(ex,RuntimeError) else 'release checks did not complete',line=__import__('traceback').extract_tb(ex.__traceback__)[-1].lineno)
  sys.exit(1)
