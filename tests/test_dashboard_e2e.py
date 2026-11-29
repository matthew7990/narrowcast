import json,os,subprocess,tempfile,time,urllib.request,urllib.error,sys
from pathlib import Path
BIN=os.environ.get('TVCAST_BIN',str(Path(__file__).resolve().parents[1]/'bin'/'tvcast'))
state=tempfile.mkdtemp(prefix='tvcast-dash-test-')
os.makedirs(os.path.join(state,'tvcast','dashboard'),exist_ok=True)
open(os.path.join(state,'tvcast','dashboard','index.html'),'w').write('<html>narrowcast test</html>')
env=dict(os.environ,XDG_STATE_HOME=state,TVCAST_PORT='9767',TVCAST_WATCH='0')
server=subprocess.Popen([BIN,'serve'],env=env,stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL)
result={}
try:
 time.sleep(.5)
 with urllib.request.urlopen('http://127.0.0.1:9767/dashboard/index.html',timeout=3) as r:
  body=r.read().decode()
 result.update(status=r.status,mime=r.headers.get_content_type(),body_ok='narrowcast test' in body)
 try:
  urllib.request.urlopen('http://127.0.0.1:9767/dashboard/../media.json',timeout=3)
  result['traversal_blocked']=False
 except urllib.error.HTTPError as e:
  result['traversal_blocked']=e.code in (403,404)
 result['ok']=all([result['status']==200,result['mime']=='text/html',result['body_ok'],result['traversal_blocked']])
finally:
 if server.poll() is None:
  server.terminate()
  try:server.wait(timeout=2)
  except Exception:server.kill()
print(json.dumps(result,indent=2))
sys.exit(0 if result.get('ok') else 1)
