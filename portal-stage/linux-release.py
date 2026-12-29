"""R4.10.1 is an HTML-only sibling release. The source release stays intact."""
from pathlib import Path
import hashlib, sys, os, time, shutil, tempfile, fcntl, runpy
base=Path('/opt/rgai-live')
prior='r4.10-mail-admin-20261229-e74fa4d3'
here=Path(__file__).resolve().parent
def require(ok,reason):
 if not ok: raise RuntimeError(reason)
def sha(p):return hashlib.sha256(p.read_bytes()).hexdigest()
def manifest(p):return {s[66:]:s[:64] for s in p.read_text().splitlines()}
def run():
 require(here.parent==base/'backups' and here.name=='r4.10.1-portal-20261229-'+sha(here/'release.sha256')[:8],'release path')
 require(here.stat().st_uid==0 and (here.stat().st_mode&0o077)==0,'ownership')
 prev=base/'backups'/prior
 script=prev/'linux-release.py'
 require(sha(script)=='865a0c6c7c0fe9f12d14647950c3186030ce5371e5da98083f4f1dae55d56575','previous helper changed')
 require(sha(prev/'release.sha256')=='e74fa4d32bd6de799c66252af0c6781842a21be4f4f85470b8cd9853a9f22251','previous manifest changed')
 v=runpy.run_path(str(script))
 old=base/'releases'/prior
 new=base/'releases'/here.name
 current=base/'current'
 before,after=manifest(prev/'release.sha256'),manifest(here/'release.sha256')
 require(before.keys()==after.keys() and [s for s in before if before[s]!=after[s]]==['full.html'],'unexpected changes')
 require(sha(here/'full.html')==after['full.html'],'page mismatch')
 verify=v['verifytree']
 def live(dest):
  require(current.is_symlink() and current.resolve()==dest,'current release changed')
  v['health']()
  for url,f in [('/','full.html'),('/full/','full.html'),('/install/','friend.html'),('/desk/','inbox/desk.html'),('/installation/offers.js','static/installation/offers.js')]:
   require(v['sha'](v['curl'](url))==(after if dest==new else before)[f],'response mismatch '+url)
  print('OK public HTML, install page, desk, offers and 3 services',dest.name)
 def switch(dest):
  tmp=base/('.current-'+here.name+'-'+os.urandom(4).hex())
  os.symlink(dest,tmp)
  os.replace(tmp,current)
  v['restart']()
  time.sleep(2)
  live(dest)
 def rollback():
  require(current.is_symlink() and current.resolve()==new,'rollback would overwrite another release')
  verify(old,before)
  switch(old)
  (here/'rolled-back').write_text(v['now']())
  print('Previous version restored')
 op=sys.argv[1]
 if op=='stage':
  v['basecheck'](old)
  live(old)
  verify(old,before)
  if not new.exists():
   with tempfile.TemporaryDirectory(dir=base/'releases') as root:
    part=Path(root)/'site'
    shutil.copytree(old,part,symlinks=True)
    verify(part,before)
    shutil.copyfile(here/'full.html',part/'full.html')
    verify(part,after)
    os.rename(part,new)
  verify(new,after)
  back=here/'rollback.sh'
  back.write_text('#!/bin/sh\nset -eu\nexec /usr/bin/python3 -I -B -u '+str(here/'linux-release.py')+' rollback\n')
  back.chmod(0o700)
  print('Staged full.html. No other release files changed.')
 elif op=='activate':
  require(not (here/'activated').exists() and (here/'rollback.sh').is_file(),'not staged or already activated')
  verify(old,before)
  verify(new,after)
  live(old)
  v['basecheck'](old)
  v['live_db'](False,check_idle=True)
  try:
   require(current.resolve()==old,'prior version changed')
   switch(new)
   v['live_db'](False)
   (here/'activated').write_text(v['now']())
   print('Activated',new.name,'rollback',here/'rollback.sh')
  except BaseException:
   if current.resolve()==new:rollback()
   raise
 elif op=='rollback':rollback()
 elif op=='verify':
  live(new)
  verify(new,after)
  v['live_db'](False)
 else: raise ValueError(op)
if __name__=='__main__':
 os.umask(0o077)
 with (here/'operation.lock').open('a') as fd:
  fcntl.flock(fd,fcntl.LOCK_EX|fcntl.LOCK_NB)
  run()
