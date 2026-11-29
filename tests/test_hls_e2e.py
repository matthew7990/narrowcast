import json,os,subprocess,time,urllib.request,urllib.error,signal,sys
from pathlib import Path
BIN=os.environ.get('TVCAST_BIN',str(Path(__file__).resolve().parents[1]/'bin'/'tvcast'))
root=Path('/tmp/tvcast-hls-e2e'); media=root/'media'; state=root/'state'
for d in (media,state): d.mkdir(parents=True,exist_ok=True)
for f in media.glob('*'): f.unlink()
ffmpeg=subprocess.Popen(['ffmpeg','-loglevel','error','-f','lavfi','-i','testsrc=size=320x240:rate=25','-f','lavfi','-i','sine=frequency=1000:sample_rate=44100','-c:v','libx264','-preset','veryfast','-g','50','-keyint_min','50','-sc_threshold','0','-c:a','aac','-f','hls','-hls_time','2','-hls_list_size','5','-hls_flags','delete_segments',str(media/'live.m3u8')],stdout=subprocess.DEVNULL,stderr=subprocess.PIPE)
web=None; server=None; result={'root':str(root)}
try:
 deadline=time.time()+10
 while time.time()<deadline and not (media/'live.m3u8').exists(): time.sleep(.1)
 if not (media/'live.m3u8').exists(): raise RuntimeError('ffmpeg did not create playlist')
 try: os.symlink('live.m3u8',media/'live')
 except FileExistsError: pass
 web=subprocess.Popen([sys.executable,'-m','http.server','9100','--bind','127.0.0.1'],cwd=media,stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL)
 time.sleep(.3)
 token='e2e0123456789abcde'
 mux={'video':'http://127.0.0.1:9100/live','audio':None,'headers':{}}
 (state/'tvcast').mkdir(parents=True,exist_ok=True)
 (state/'tvcast'/'media.json').write_text(json.dumps({token:{'mux':mux,'mime':'video/mpeg','live':False,'created':time.time()}}))
 env=dict(os.environ,XDG_STATE_HOME=str(state),TVCAST_PORT='9765')
 def start_server(extra=None):
  e=dict(env); e.update(extra or {})
  return subprocess.Popen([BIN,'serve'],env=e,stdout=(state/'server.log').open('ab'),stderr=subprocess.STDOUT)
 def measure():
  t=time.monotonic()
  try:
   with urllib.request.urlopen('http://127.0.0.1:9765/m/%s/stream.ts'%token,timeout=8) as r:
    first=r.read(752)
    dt=time.monotonic()-t
    spawned=ffmpeg_for_test()
    return {'seconds':dt,'status':r.status,'sample_bytes':len(first),'sync':bool(first and first[0]==0x47),'spawned_ffmpeg':spawned}
  except Exception as e: return {'error':type(e).__name__+': '+str(e)}
 def ffmpeg_for_test():
  ps=subprocess.run(['pgrep','-af','ffmpeg'],capture_output=True,text=True).stdout
  return '127.0.0.1:9100/live' in ps
 time.sleep(2.2)  # ensure at least one complete media segment exists
 server=start_server()
 time.sleep(.5)
 result['fast']=measure(); result['fast_spawned_ffmpeg']=result['fast'].get('spawned_ffmpeg')
 server.terminate(); server.wait(timeout=3)
 server=start_server({'TVCAST_NO_FAST_HLS':'1'})
 time.sleep(.5)
 result['fallback']=measure(); result['fallback_spawned_ffmpeg']=result['fallback'].get('spawned_ffmpeg')
 # Probe the extensionless local HLS URL directly, bypassing the persistent cache by key difference.
 sys.path.insert(0,'')
 import importlib.machinery
 os.environ['XDG_STATE_HOME']=str(state/'probe-state'); Path(os.environ['XDG_STATE_HOME'],'tvcast').mkdir(parents=True,exist_ok=True)
 m=importlib.machinery.SourceFileLoader('tve2e',BIN).load_module()
 t=time.monotonic(); probe=m.probe_hls_fast(mux['video'],{})
 result['extensionless_probe']={'seconds':time.monotonic()-t,'result':probe}
 result['candidate_extensionless']=m.fast_hls_candidate({'video':mux['video'],'audio':None,'headers':{}})
 result['candidate_mp4_rejected']=not m.fast_hls_candidate({'video':'http://x.test/video.mp4','audio':None,'headers':{}})
 result['ok']=all([result['fast'].get('sync'),result['fast'].get('sample_bytes')==752,not result['fast_spawned_ffmpeg'],result['fallback'].get('sync'),result['fallback_spawned_ffmpeg'],probe and probe.get('ok'),result['candidate_extensionless'],result['candidate_mp4_rejected']])
finally:
 for p in (server,web,ffmpeg):
  if p and p.poll() is None:
   p.terminate()
   try:p.wait(timeout=2)
   except: p.kill()
print(json.dumps(result,indent=2))
(root/'result.json').write_text(json.dumps(result,indent=2))
sys.exit(0 if result.get('ok') else 1)
