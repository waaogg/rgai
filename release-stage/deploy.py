"""Scoped R4.7 packaging / transfer. The VPS tool owns SSH authentication."""
from pathlib import Path,PurePosixPath
import os,sys,tarfile,json,re,hashlib,stat,shlex,subprocess,tempfile,io,time
from datetime import datetime,timezone
here=Path(__file__).resolve().parent
base=here.parent
out=base/'rollout/dist-live'
previous=base.parent/'正式发布-2026-12-29/商品发卡-R4.7/正式站构建清单.sha256'
original=previous.parent
bundle=here/'deploy'
bundle.mkdir(exist_ok=True)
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
 assert digest(previous)=='d1154a6c735a9894e276ec55450ea0a7b7028a682391f5ae977cad12fdd6d274'
 prior=read(previous)
 deps={p:h for p,h in prior.items() if '/node_modules/' in p}
 portable={p:h for p,h in prior.items() if p not in deps}
 assert len(prior)==3266 and portable==read(original/'构建结果-不含平台依赖.sha256')
 local={p.relative_to(out).as_posix():digest(p) for p in out.rglob('*') if p.is_file() and 'node_modules' not in p.parts}
 assert portable.keys()<=local.keys()
 diff={p:h for p,h in local.items() if portable.get(p)!=h}
 assert set(diff)=={'friend.html','full.html','inbox/card-pool.mjs','inbox/desk.html','inbox/desk.js','inbox/http.mjs','inbox/offers.mjs','inbox/work-schema.mjs','inbox/workbench.js','rules/consult.js','static/installation/ask.js','static/installation/consult.js'},sorted(diff)
 assert all(safe(p) for p in diff)
 assert not any('/orders/' in p or '.env' in p or '.sqlite' in p for p in local)
 assert local['inbox/pdf-reader.zip']=='dc623c08f4ef0e9816f7e04697136f3ecf8478b860fd125c8ded625734705fdc'
 for p in diff:
  if p.startswith(('inbox/','mail/','files/')):assert digest(base/'rollout'/p)==local[p],p
 full={**deps,**local}
 for name,entries in [('release',full),('prior',prior),('delta',diff),('portable',local)]:
  (bundle/(name+'.sha256')).write_bytes(content(entries))
 ver='r4.8-outlook-20261229-'+sha(content(full))[:8]
 (bundle/'version').write_text(ver,encoding='ascii')
 with tarfile.open(bundle/'delta.tar.gz','w:gz') as tar:
  for p in sorted(diff):addtar(tar,p,out/p)
 with tarfile.open(bundle/'qa.tar.gz','w:gz') as tar:
  names=['workbench.test.mjs','card-pool.test.mjs','outlook-migration.test.mjs','advisor.test.mjs','brevo-inbound.mjs','assist-canary.mjs','units.mjs','reception.test.mjs','reply-canary.mjs']
  for f in names:addtar(tar,'checks/'+f,base/'checks'/f)
  addtar(tar,'checks/w10cn.png',base/'rollout/ocr/fixtures/w10cn.png')
  with tarfile.open(base.parent/'商品发卡-2026-12-29/deploy/qa.tar.gz','r:gz') as oldqa:
   for kind in ['docx','pptx','xlsx','pdf']:
    name='temp/assist-fixtures/fixture.'+kind
    data=oldqa.extractfile(name).read();info=tarfile.TarInfo(name);info.size=len(data);info.mode=0o644;info.mtime=0;tar.addfile(info,io.BytesIO(data))
 print(ver,len(local),'portable',len(diff),'changed',len(full),'files on Linux')
 print('\n'.join(sorted(diff)))
def transfer(phase):
 assert phase in ('stage','activate','status','verify','rehearse')
 ver=(bundle/'version').read_text('ascii');assert re.fullmatch(r'r4\.8-outlook-20261229-[0-9a-f]{8}',ver)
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
   code,msg=run('set -eu; test "$(readlink -f /opt/rgai-live/current)" = /opt/rgai-live/releases/r4.7-card-pool-20261229-d1154a6c; test ! -L '+target+'; umask 077; mkdir -p -m 700 '+target+'; test "$(stat -c %a:%U '+target+')" = 700:root')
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
      if f.name not in ('linux-release.py','qa.tar.gz'):raise RuntimeError('Immutable transfer changed: '+f.name)
     except FileNotFoundError:pass
     tmp=remote+'.tmp-'+os.urandom(4).hex()
     sftp.put(str(f),tmp,confirm=True);sftp.chmod(tmp,0o600)
     with sftp.open(tmp,'rb') as stream:
      stream.prefetch(f.stat().st_size,max_concurrent_requests=16);assert sha(stream.read())==digest(f)
     sftp.posix_rename(tmp,remote)
   print('Six release inputs verified via SFTP.',flush=True)
  script=here/'linux-release.py'
  pin=' && '.join('test "$(sha256sum '+target+'/'+f.name+' | cut -d " " -f1)" = '+digest(f) for f in (script,bundle/'prior.sha256',bundle/'release.sha256',bundle/'delta.sha256',bundle/'qa.tar.gz'))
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
