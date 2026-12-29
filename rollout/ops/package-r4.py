"""Build the handoff from an explicit source allowlist; never ship live settings."""
from pathlib import Path
import zipfile,re,tempfile,subprocess,os,hashlib,sys,shutil,json
root=Path(__file__).resolve().parents[2]
os.chdir(root)
target=root/'喵喵屋-正式站R4.7-2026-12-29.zip'
runtime='正式站构建清单.sha256'
protected=[]
if os.environ.get('OPENCODE_GO_API_KEY'):protected.append(os.environ.pop('OPENCODE_GO_API_KEY').strip().encode())
os.environ['RGAI_AI_ENABLED']='0'
os.environ['RGAI_MAIL_AI_ENABLED']='0'
assert all(len(k)>=10 for k in protected)
sensitive=re.compile(rb'-----BEGIN (?:OPENSSH |RSA |ENCRYPTED |EC |DSA )?PRIVATE KEY-----|MWR4-[0-9a-f]{40}|/orders/wechat.jpg":[ ]*"[A-Za-z0-9+/]{200}',re.I)
def emit(z,f,arc=None,data=None):
 f=Path(f)
 assert f.is_file() and not f.is_symlink()
 data=f.read_bytes() if data is None else data
 assert all(x not in data for x in protected),str(f)
 assert not sensitive.search(data),str(f)
 assert not f.name.lower().endswith(('.key','.pem','.sqlite','.env','.db','.bak','.tar','.tgz','.log')),f
 if f.as_posix()=='rollout/inbox/pdf-reader.zip':
  assert hashlib.sha256(data).hexdigest()=='dc623c08f4ef0e9816f7e04697136f3ecf8478b860fd125c8ded625734705fdc'
  with zipfile.ZipFile(f) as library:
   assert library.testzip() is None and 'LICENSE' in library.namelist()
   assert all(n in ('LICENSE','METADATA') or (n.startswith('pypdf/') and n.endswith('.py') and '..' not in n) for n in library.namelist())
 elif f.name.lower().endswith('.zip'):
  assert f.as_posix().startswith('rollout/mail/node_modules/thread-stream/test/')
  assert hashlib.sha256(data).hexdigest() in ('40a729852142d96aa9d48c34b296ca81b595425469dfa885345024349472ad9f','73d8900730e949ec07ad939237f65d601012381051624d075f66a896180bc3e5')
  with zipfile.ZipFile(f)as fixture:
   assert fixture.namelist()==['worker.js']and not sensitive.search(fixture.read('worker.js'))
 z.writestr(arc or f.as_posix(),data)
manifest_path=root/runtime
if not manifest_path.is_file():raise RuntimeError('Release manifest required')
def treehash(d):
 return {p.relative_to(d).as_posix():hashlib.sha256(p.read_bytes()).hexdigest()for p in d.rglob('*') if p.is_file() and p.name!='.package-lock.json'}
def command(cmd,cwd,timeout=190,env=None):
 p=subprocess.run(cmd,cwd=cwd,text=True,errors='replace',encoding='utf-8',capture_output=True,timeout=timeout,env=env)
 if p.returncode:
  print('Failed',cmd[0:3],(p.stderr or p.stdout)[-450:],flush=True)
  raise RuntimeError('Verification error')
 print('PASS',' '.join(str(x)for x in cmd[0:4]),flush=True)
with tempfile.TemporaryDirectory(prefix='mw4-package-',dir=root/'temp' if (root/'temp').exists() else None) as d:
 tmp=Path(d)
 tmpzip=tmp/target.name
 with zipfile.ZipFile(tmpzip,'w',zipfile.ZIP_DEFLATED,compresslevel=6) as z:
  for name in ('v3','v28'):
   f=Path(name)/'worker/index.js'
   s=f.read_bytes()
   new,k=re.subn(rb'"/orders/wechat.jpg":"[a-zA-Z0-9+/=]+",',b'',s)
   assert (k==1 and len(s)>len(new)+3000)or(k==0 and b'"/orders/wechat.jpg":"'not in new)
   emit(z,f,data=new)
  readme=Path('rollout/README.md')
  emit(z,readme if readme.exists() else Path('README.md'),'README.md')
  emit(z,manifest_path,runtime)
  for f in ['.gitignore','正式站构建清单-R4.1.sha256','正式站构建清单-R4.2.1.sha256','正式站构建清单-R4.3.sha256','正式站构建清单-R4.4.sha256','正式站构建清单-R4.5.sha256','正式站构建清单-R4.6.sha256','正式站构建清单-R4.6.1.sha256',
            '正式站构建清单-R4.6.2.sha256','checks/card-pool.test.mjs','checks/card-pool.cjs',
            '预约与接待图解.html','checks/reception.cjs','checks/reception.test.mjs','checks/reply-canary.mjs',
            '客服工作台图解.html','工单与邮箱操作图解.html','工单与邮箱使用说明.md','服务配置与复测.md','checks/samples.py','checks/tickets.cjs',
            'checks/fixture.py','checks/package.json','checks/package-lock.json','checks/units.mjs','checks/integration.cjs',
            'checks/delivery.mjs','checks/mail-roundtrip.mjs','checks/production.cjs','checks/imap-loopback.mjs',
            'checks/advisor.test.mjs','checks/advisor.cjs','checks/accounts.cjs','checks/brevo-api.mjs','checks/brevo-browser.mjs',
            'checks/brevo-inbound.mjs','checks/bubble.cjs','checks/offers.cjs','checks/relay.mjs','checks/workbench.cjs','checks/workbench.test.mjs',
            'checks/desk-demo.mjs','checks/desk-load.mjs','checks/ai-fixtures.py','checks/assist-canary.mjs','checks/bundle-reader.py']:emit(z,f)
  for name in ['build.mjs','run-local.mjs','ops/package-r4.py','ops/server.mjs','ops/publish.mjs','ops/public.mjs','ops/offers-film.cjs',
               'ocr/reader.js','ocr/package.json','ocr/package-lock.json','ocr/stage.cjs','ocr/verify.cjs','ocr/README.md','tests/layout.cjs','tests/smoke.cjs']:
   emit(z,Path('rollout')/name)
  for folder in ('app','rules','journal','offers','ocr/assets','ocr/fixtures','inbox','mail','files','ops/production'):
   for f in sorted((Path('rollout')/folder).rglob('*')):
    if f.is_file() and f.name not in ('.package-lock.json','verified.json') and not f.is_symlink():emit(z,f)
 extracted=tmp/'clean'
 with zipfile.ZipFile(tmpzip)as z:
  print('ZIP entries',len(z.namelist()),flush=True)
  assert z.testzip()is None and len(set(z.namelist()))==len(z.namelist())
  z.extractall(extracted)
 command(['node','rollout/build.mjs','--live'],extracted)
 output=extracted/'rollout/dist-live'
 hashes=treehash(output)
 current=root/'rollout/dist-live'
 if current.exists():
  assert hashes==treehash(current),'Local and unpacked production builds differ'
  print('PASS Identical local and rebuilt files',len(hashes),flush=True)
 linux=root/'temp/linux-files'
 manifest={f:h for h,f in [ln.split('  ',1) for ln in (extracted/runtime).read_text('utf-8').splitlines()]}
 portable={k:v for k,v in hashes.items() if not k.startswith('files/node_modules/')}
 check={k:v for k,v in manifest.items() if not k.startswith('files/node_modules/')}
 if linux.exists():
  assert (linux/'package-lock.json').read_bytes()==(output/'files/package-lock.json').read_bytes()
  portable.update({'files/node_modules/'+k:v for k,v in treehash(linux/'node_modules').items()})
  check=manifest
 assert len(check)>300 and portable==check,sorted(k for k in set(check)|set(portable) if check.get(k)!=portable.get(k))[:5]
 print('PASS Linux manifest',len(portable),'files',flush=True)
 if '--full' in sys.argv:
  env={**os.environ,'NODE_PATH':str(extracted/'checks/node_modules'),'TEST_URL':'','PYTHONUTF8':'1'}
  for var in ('TRIAL_PASS','TRIAL_SIGNING_KEY','INBOX_DIR','APP_ORIGIN','DESK_HASH','VISITOR_KEY','INBOX_KEY','RECEIVE_MAIL','LISTEN_FDS'):env.pop(var,None)
  npm=shutil.which('npm.cmd' if os.name=='nt' else 'npm')
  command([npm,'ci','--prefix','checks','--ignore-scripts','--no-audit','--no-fund','--offline' if '--offline'in sys.argv else '--prefer-offline'],extracted,env=env)
  for f in ('fixture','samples','ai-fixtures'):command([sys.executable,'checks/'+f+'.py'],extracted,env=env)
  command(['node','rollout/build.mjs'],extracted,env=env)
  command(['node','--test','rollout/rules/rules.test.mjs'],extracted,env=env)
  command(['node','--test','checks/imap-loopback.mjs','checks/advisor.test.mjs','checks/workbench.test.mjs','checks/reception.test.mjs','checks/card-pool.test.mjs'],extracted,env=env)
  command(['node','checks/card-pool.cjs'],extracted,env=env)
  command(['node','checks/advisor.cjs'],extracted,env=env)
  for f in ('checks/units.mjs','checks/delivery.mjs','checks/accounts.cjs','checks/brevo-api.mjs','checks/brevo-browser.mjs','checks/brevo-inbound.mjs','checks/relay.mjs','checks/offers.cjs','checks/workbench.cjs','checks/reception.cjs','checks/reply-canary.mjs','checks/assist-canary.mjs','checks/desk-load.mjs','checks/integration.cjs','checks/tickets.cjs','checks/mail-roundtrip.mjs','checks/production.cjs','rollout/tests/smoke.cjs','rollout/ocr/verify.cjs','rollout/journal/test.mjs'):
   command(['node',f],extracted,env=env)
 digest=hashlib.sha256(tmpzip.read_bytes()).hexdigest()
 shutil.copyfile(tmpzip,target)
 assert hashlib.sha256(target.read_bytes()).hexdigest()==digest
 target.with_suffix('.zip.sha256').write_text(digest+'  '+target.name+'\n',encoding='utf-8')
 print('ZIP verified',target.stat().st_size,'sha256',digest)
