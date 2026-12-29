"""R4.9 -> R4.10. Publish only the reviewed main-site delta and an isolated summary producer."""
from pathlib import Path,PurePosixPath
import os,sys,tarfile,json,re,hashlib,stat,shlex,subprocess,tempfile,io,time
from datetime import datetime,timezone
here=Path(__file__).resolve().parent
base=here.parent
out=base/'rollout/dist-live'
previous=base/'review-stage/deploy/release.sha256'
baseline='b757ce49d448a4324f739bfbcceda5f68118c0becec7eba4374f53b784c69a6a'
prior_version='r4.9-mail-audit-20261229-b757ce49'
allowed={'inbox/'+name for name in ('desk.html','desk.js','workbench.js','workbench.css','mail-audit.mjs','mail-admin.js','mail-admin.css','http.mjs')}
if not __debug__:raise RuntimeError('Release checks require Python without -O')
original=previous.parent
bundle=here/'deploy'
sha=lambda d:hashlib.sha256(d).hexdigest()
digest=lambda f:sha(f.read_bytes())
def read(f):
 rows=[line.split('  ',1) for line in f.read_text('utf8').splitlines()]
 return {p:h for h,p in rows}
def content(m):
 return ''.join(m[p]+'  '+p+'\n' for p in sorted(m)).encode()
def safe(rel):
 return not PurePosixPath(rel).is_absolute() and '..' not in PurePosixPath(rel).parts and not '\\' in rel
def addtar(t,rel,f):
 assert safe(rel) and f.is_file() and not f.is_symlink()
 data=f.read_bytes()
 if f.suffix in {'.js','.py','.mjs','.cjs','.css','.html','.json'}:
  assert not re.search(rb'-----BEGIN [\w ]*PRIVATE KEY-----|MWR4-[0-9a-f]{40}|sk-[a-zA-Z0-9]{30,}|OPENCODE_GO_API_KEY\s*=\s*["\x27][^"\x27]{12}',data),rel
 info=tarfile.TarInfo(rel); info.size=len(data);info.mode=0o644;info.mtime=0
 t.addfile(info,io.BytesIO(data))
def package():
 assert digest(previous)==baseline and (original/'version').read_text('ascii').strip()==prior_version
 prior=read(previous)
 deps={p:h for p,h in prior.items() if '/node_modules/' in p}
 portable={p:h for p,h in prior.items() if p not in deps}
 assert len(prior)==3267 and len(portable)==135 and portable==read(original/'portable.sha256')
 local={p.relative_to(out).as_posix():digest(p) for p in out.rglob('*') if p.is_file() and 'node_modules' not in p.parts}
 assert portable.keys()<=local.keys()
 diff={p:h for p,h in local.items() if portable.get(p)!=h}
 assert {'inbox/mail-admin.js','inbox/mail-admin.css','inbox/mail-audit.mjs','inbox/http.mjs','inbox/desk.html'}<=set(diff)<=allowed,sorted(diff)
 assert all(safe(p) for p in diff)
 assert not any('/orders/' in p or '.env' in p or '.sqlite' in p for p in local)
 assert local['inbox/pdf-reader.zip']=='dc623c08f4ef0e9816f7e04697136f3ecf8478b860fd125c8ded625734705fdc'
 for p in allowed:assert digest(base/'rollout'/p)==local[p],p
 assert b'overview-v2.json' in (here/'maildesk-audit.py').read_bytes()
 bundle.mkdir(exist_ok=True)
 full={**deps,**local}
 for name,entries in [('release',full),('prior',prior),('delta',diff),('portable',local)]:
  (bundle/(name+'.sha256')).write_bytes(content(entries))
 ver='r4.10-mail-admin-20261229-'+sha(content(full))[:8]
 (bundle/'version').write_text(ver,encoding='ascii')
 with tarfile.open(bundle/'delta.tar.gz','w:gz') as tar:
  for p in sorted(diff):addtar(tar,p,out/p)
 with tarfile.open(bundle/'qa.tar.gz','w:gz') as tar:
  names=['mail-audit.test.mjs','workbench.test.mjs','card-pool.test.mjs','outlook-migration.test.mjs','advisor.test.mjs','brevo-inbound.mjs','assist-canary.mjs','units.mjs','reception.test.mjs','reply-canary.mjs']
  for f in ['maildesk-audit.py','test_audit.py']:addtar(tar,'checks/'+f,here/f)
  for f in names:addtar(tar,'checks/'+f,base/'checks'/f)
  addtar(tar,'checks/w10cn.png',base/'rollout/ocr/fixtures/w10cn.png')
  with tarfile.open(base.parent/'商品发卡-2026-12-29/deploy/qa.tar.gz','r:gz') as oldqa:
   for kind in ['docx','pptx','xlsx','pdf']:
    name='temp/assist-fixtures/fixture.'+kind
    data=oldqa.extractfile(name).read();info=tarfile.TarInfo(name);info.size=len(data);info.mode=0o644;info.mtime=0;tar.addfile(info,io.BytesIO(data))
 print(ver,len(local),'portable',len(diff),'changed',len(full),'files on Linux')
 print('\n'.join(sorted(diff)))
def transfer(phase):
 assert phase in ('stage','activate','status','verify','rehearse','rollback')
 ver=(bundle/'version').read_text('ascii');assert re.fullmatch(r'r4\.10-mail-admin-20261229-[0-9a-f]{8}',ver)
 assert digest(bundle/'prior.sha256')==baseline
 assert 'issueCard' in (out/'inbox/threads.mjs').read_text('utf8')
 assert 'reviewReply' in (out/'mail/reply-assist.mjs').read_text('utf8') and (out/'inbox/mail-activity.mjs').exists()
 assert 'keep INTEGER' not in (out/'inbox/work-schema.mjs').read_text('utf8')
 assert 'msKeepHistory' not in (out/'static/installation/ask.js').read_text('utf8')
 release=read(bundle/'release.sha256')
 assert ver.endswith(sha(content(release))[:8])
 target='/opt/rgai-live/backups/'+ver
 sys.path.insert(0,str(Path.home()/'Desktop/rainyun-vps-ops/scripts'))
 import ssh_exec
 client=ssh_exec.get_ssh_client(timeout=15)
 def run(command):
  stdin,stdout,stderr=client.exec_command(command,timeout=300)
  stdin.close()
  output=stdout.read().decode('utf8','replace').strip()
  err=stderr.read().decode('utf8','replace').strip()
  code=stdout.channel.recv_exit_status()
  if output:print(output,flush=True)
  if err:print('remote stderr:',err[-360:],flush=True)
  return code,output
 try:
  if phase=='stage':
   code,msg=run('set -eu; test "$(readlink -f /opt/rgai-live/current)" = /opt/rgai-live/releases/'+prior_version+'; test ! -L '+target+'; umask 077; mkdir -p -m 700 '+target+'; test "$(stat -c %a:%U '+target+')" = 700:root; test ! -e '+target+'/activated; test ! -e '+target+'/pre-switch')
   if code:raise RuntimeError('Refused to stage over an unexpected path')
   files=[bundle/f for f in ('prior.sha256','release.sha256','delta.sha256','delta.tar.gz','qa.tar.gz')]+[here/'linux-release.py']
   with client.open_sftp() as sftp:
    for f in files:
     remote=target+'/'+f.name
     try:
      info=sftp.lstat(remote)
      assert stat.S_ISREG(info.st_mode)
      with sftp.open(remote,'rb') as stream:
       stream.prefetch(info.st_size,max_concurrent_requests=16);before=sha(stream.read())
      if before==digest(f):continue
      if f.name not in ('linux-release.py','qa.tar.gz','delta.tar.gz'):raise RuntimeError('Immutable transfer changed: '+f.name)
     except FileNotFoundError:pass
     tmp=remote+'.tmp-'+os.urandom(4).hex()
     sftp.put(str(f),tmp,confirm=True);sftp.chmod(tmp,0o600)
     with sftp.open(tmp,'rb') as stream:
      stream.prefetch(f.stat().st_size,max_concurrent_requests=16);assert sha(stream.read())==digest(f)
     sftp.posix_rename(tmp,remote)
   print('Six release inputs verified via SFTP.',flush=True)
  script=here/'linux-release.py'
  pin=' && '.join('test "$(sha256sum '+target+'/'+f.name+' | cut -d " " -f1)" = '+digest(f) for f in (script,bundle/'prior.sha256',bundle/'release.sha256',bundle/'delta.sha256',bundle/'qa.tar.gz',bundle/'delta.tar.gz'))
  code,msg=run(pin+' && /usr/bin/python3 -I -B -u '+target+'/linux-release.py '+phase)
  (here/'qa').mkdir(exist_ok=True)
  path=here/'qa'/('server-'+phase+'-'+time.strftime('%H%M%S')+'.txt')
  path.write_text(msg+'\n',encoding='utf8')
  with (here/'qa/server-actions.jsonl').open('a',encoding='utf8') as h:
   print(json.dumps(dict(at=datetime.now(timezone.utc).isoformat(),phase=phase,version=ver,code=code,output=path.name),ensure_ascii=False),file=h)
  if code:raise SystemExit(code)
 finally:client.close()
if __name__=='__main__':
 if sys.argv[1]=='package':package()
 else:transfer(sys.argv[1])
