import importlib.machinery,json,os,tempfile,threading,time
from pathlib import Path
os.environ['XDG_STATE_HOME']=tempfile.mkdtemp(prefix='tvcast-reg-')
BIN=os.environ.get('TVCAST_BIN',str(Path(__file__).resolve().parents[1]/'bin'/'tvcast'))
m=importlib.machinery.SourceFileLoader('tvreg',BIN).load_module()
os.makedirs(m.STATE,exist_ok=True)
out={}
# Probe cache concurrency and corrupt entries.
def wr(i):
 for j in range(8): m.probe_cache_set('k%d'%i,{'ok':True,'streams':[]})
ts=[threading.Thread(target=wr,args=(i,)) for i in range(4)];[x.start() for x in ts];[x.join() for x in ts]
out['cache_concurrent_entries']=len(json.load(open(m.PROBE_CACHE_FILE)))
json.dump({'bad':{'at':'bad','result':{'ok':True}}},open(m.PROBE_CACHE_FILE,'w'))
out['cache_corrupt_safe']=m.probe_cache_get('bad') is None
# Watchdog live/VOD reissue behavior.
tv={'ip':'192.168.1.99','name':'fake','av_url':'','rc_url':''}
json.dump({'tvs':[tv],'last':tv['ip']},open(m.TVS_FILE,'w'))
reg={}
for tok,live in [('abcdef0123456789abcd',True),('abcdef0123456789abce',False)]:
 reg[tok]={'mux':{'video':'https://example.test/x.m3u8','audio':None,'headers':{}},'mime':'video/mpeg','live':live}
json.dump(reg,open(m.REG_FILE,'w'))
seen=[]
m.set_and_play=lambda tv,url,title,mime,live=False:seen.append(url)
def tick(tok,live):
 stream='http://192.168.1.6:8765/m/'+tok+'/stream.ts'
 m.watch_publish(tv,tok,stream,'fake','video/mpeg',live=False)
 def arm(d):
  s=d['sessions'][tv['ip']];s['grace_until']=0;s['next_attempt_at']=0;s['last_source_pos']=500;return s
 m.watch_update(arm)
 m.tv_status=lambda tv,light=False:{'online':True,'raw_state':'ERROR_OCCURRED','transport_status':'ERROR_OCCURRED','position':0,'uri':stream}
 m.watch_tick(tv['ip'],{})
 return stream
s1=tick('abcdef0123456789abcd',True); s2=tick('abcdef0123456789abce',False)
out['watchdog_live_offset0']=seen[0]==s1
out['watchdog_vod_resume']=seen[1]==s2+'?t=498'
out['mime_ts']=m.dlna_file_mime('x.ts')
out['mime_mkv']=m.dlna_file_mime('x.mkv')
out['ok']=out['cache_concurrent_entries']==4 and out['cache_corrupt_safe'] and out['watchdog_live_offset0'] and out['watchdog_vod_resume']
print(json.dumps(out,indent=2))
raise SystemExit(0 if out['ok'] else 1)
