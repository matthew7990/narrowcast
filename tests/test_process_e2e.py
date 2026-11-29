import json,os,subprocess,time,urllib.request,sys
from pathlib import Path
BIN=os.environ.get('TVCAST_BIN',str(Path(__file__).resolve().parents[1]/'bin'/'tvcast'))
root=Path('/tmp/tvcast-process-e2e'); state=root/'state'
state.mkdir(parents=True,exist_ok=True)
token='c0c0123456789abcde'
cmd=['ffmpeg','-hide_banner','-loglevel','error','-f','lavfi','-i','testsrc=size=320x240:rate=15','-c:v','libx264','-preset','veryfast','-tune','zerolatency','-pix_fmt','yuv420p','-an','-muxdelay','0','-f','mpegts','pipe:1']
mux={'video':'capture://test','audio':None,'headers':{},'process_cmd':cmd,'env':{}}
(state/'tvcast').mkdir(parents=True,exist_ok=True)
(state/'tvcast'/'media.json').write_text(json.dumps({token:{'mux':mux,'mime':'video/mpeg','live':True,'created':time.time()}}))
env=dict(os.environ,XDG_STATE_HOME=str(state),TVCAST_PORT='9766')
server=subprocess.Popen([BIN,'serve'],env=env,stdout=(state/'server.log').open('ab'),stderr=subprocess.STDOUT)
result={}
try:
 time.sleep(.5)
 t=time.monotonic()
 with urllib.request.urlopen('http://127.0.0.1:9766/m/%s/stream.ts'%token,timeout=8) as r:
  sample=r.read(752)
  ps=subprocess.run(['pgrep','-af','testsrc=size=320x240'],capture_output=True,text=True).stdout
  result['process_started']='testsrc=size=320x240' in ps
 result.update(seconds=time.monotonic()-t,status=r.status,sample_bytes=len(sample),sync=bool(sample and sample[0]==0x47))
 # Stale HLS/progressive detection must not intercept local capture commands.
 import importlib.machinery
 os.environ['XDG_STATE_HOME']=str(state/'probe-state'); Path(os.environ['XDG_STATE_HOME'],'tvcast').mkdir(parents=True,exist_ok=True)
 m=importlib.machinery.SourceFileLoader('tvproc',BIN).load_module()
 result['capture_not_hls_candidate']=not m.fast_hls_candidate({'video':'capture://test','audio':None,'headers':{}})
 result['ok']=all([result['status']==200,result['sync'],result['sample_bytes']==752,result['process_started'],result['capture_not_hls_candidate']])
finally:
 if server.poll() is None:
  server.terminate()
  try: server.wait(timeout=3)
  except Exception: server.kill()
print(json.dumps(result,indent=2))
(root/'result.json').write_text(json.dumps(result,indent=2))
sys.exit(0 if result.get('ok') else 1)
