from pathlib import Path
import hashlib, sys, re, time
d=Path(__file__).resolve().parent
out=d/'deploy'
prev=d.parent/'mail-admin-stage'/'deploy'
sha=lambda s:hashlib.sha256(s.read_bytes()).hexdigest()
prior='r4.10-mail-admin-20261229-e74fa4d3'
assert __debug__ and sha(prev/'release.sha256')=='e74fa4d32bd6de799c66252af0c6781842a21be4f4f85470b8cd9853a9f22251'
op=sys.argv[1]
if op=='package':
 assert sha(out/'full.html')==sha(d.parent/'rollout/dist-live/full.html')=='9d9ea8e83ac9925fbfeda36c56d5a09e687c371872f26c5fcf34ec8b7fd1db2e'
 for name in ['release','portable']:
  ref=(prev/(name+'.sha256')).read_bytes()
  f=ref.replace(b'c720cb416d0f75113ee78b3f710033af8d703fd5856136a80aab1a6e7d1dd304  full.html',sha(out/'full.html').encode()+b'  full.html')
  assert f!=ref
  (out/(name+'.sha256')).write_bytes(f)
 (out/'version').write_text('r4.10.1-portal-20261229-'+sha(out/'release.sha256')[:8],encoding='ascii')
 print((out/'version').read_text())
 sys.exit()
version=(out/'version').read_text()
assert version=='r4.10.1-portal-20261229-'+sha(out/'release.sha256')[:8]
assert op in ('stage','activate','verify','rollback')
sys.path.insert(0,str(Path.home()/'Desktop/rainyun-vps-ops/scripts'))
import ssh_exec
client=ssh_exec.get_ssh_client(timeout=16)
target='/opt/rgai-live/backups/'+version
files=[out/'release.sha256',out/'full.html',d/'linux-release.py']
def run(cmd):
 stdin,stdout,stderr=client.exec_command(cmd,timeout=120)
 stdin.close()
 data=stdout.read().decode('utf8','replace')
 err=stderr.read().decode('utf8','replace')
 code=stdout.channel.recv_exit_status()
 print(data,err[-500:])
 with (d/'qa'/('server-'+op+'-'+time.strftime('%H%M%S')+'.txt')).open('a',encoding='utf8') as log:log.write(data+err[-500:])
 if code:raise SystemExit(code)
try:
 if op=='stage':
  run('set -eu; test "$(readlink -f /opt/rgai-live/current)" = /opt/rgai-live/releases/'+prior+'; test ! -L '+target+'; umask 077; mkdir -p -m 700 '+target+'; test "$(stat -c %a:%U '+target+')" = 700:root; test ! -e '+target+'/activated')
  with client.open_sftp() as sftp:
   for f in files:
    dest=target+'/'+f.name
    tmp=dest+'.part-'+str(time.time_ns())
    sftp.put(str(f),tmp,confirm=True)
    sftp.chmod(tmp,0o600)
    sftp.posix_rename(tmp,dest)
 pin=' && '.join('test "$(sha256sum '+target+'/'+f.name+' | cut -d " " -f1)" = '+sha(f) for f in files)
 run(pin+' && /usr/bin/python3 -I -B -u '+target+'/linux-release.py '+op)
finally:client.close()
