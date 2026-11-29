import argparse,importlib.machinery,json,os,subprocess,tempfile,time
from pathlib import Path
os.environ['XDG_STATE_HOME']=tempfile.mkdtemp(prefix='tvcast-media-test-')
BIN=os.environ.get('TVCAST_BIN',str(Path(__file__).resolve().parents[1]/'bin'/'tvcast'))
m=importlib.machinery.SourceFileLoader('tvmedia',BIN).load_module()
root=Path(tempfile.mkdtemp(prefix='tvcast-media-src-'))
out={}
# Slideshow preparation accepts mixed still formats and produces valid MPEG-TS.
images=[]
for name,color in [('a.png','red'),('b.webp','blue')]:
 p=root/name
 subprocess.run(['ffmpeg','-y','-loglevel','error','-f','lavfi','-i','color=%s:s=320x180'%color,'-frames:v','1',str(p)],check=True)
 images.append(str(p))
concat,count=m.prepare_slideshow(images,1,'1280x720')
cmd=m.slideshow_command(concat,1,'1280x720',15)
ts=root/'slides.ts'
with ts.open('wb') as f:
 p=subprocess.Popen(cmd,stdout=f,stderr=subprocess.PIPE)
 time.sleep(1.4)
 p.terminate()
 try:p.wait(timeout=2)
 except Exception:p.kill()
 err=p.stderr.read().decode(errors='replace') if p.stderr else ''
sample=ts.read_bytes()[:376]
out['slideshow']={'count':count,'bytes':ts.stat().st_size,'sync':bool(sample and sample[0]==0x47),'stderr':err[:120]}
# Minimal one-page PDF is rendered through pdftoppm.
def write_pdf(path):
 objs=[b'1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n',b'2 0 obj\n<< /Type /Pages /Kids [3 0 R] /Count 1 >>\nendobj\n',b'3 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 200 200] /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >>\nendobj\n',b'4 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>\nendobj\n']
 stream=b'BT /F1 18 Tf 30 100 Td (Test) Tj ET'; objs.append(b'5 0 obj\n<< /Length '+str(len(stream)).encode()+b' >>\nstream\n'+stream+b'\nendstream\nendobj\n')
 data=b'%PDF-1.4\n'; offsets=[0]
 for obj in objs: offsets.append(len(data)); data+=obj
 xref=len(data); data+=b'xref\n0 6\n0000000000 65535 f \n'
 for off in offsets[1:]: data+=('%010d 00000 n \n'%off).encode()
 data+=b'trailer\n<< /Size 6 /Root 1 0 R >>\nstartxref\n'+str(xref).encode()+b'\n%%EOF\n'
 path.write_bytes(data)
pdf=root/'test.pdf'; write_pdf(pdf)
pages=m.document_images(str(pdf))
out['pdf_pages']=len(pages)
# M3U parsing preserves names and resolves local tracks.
a=root/'a.mp3'; b=root/'b.mp3'
for i,p in enumerate((a,b)):
 subprocess.run(['ffmpeg','-y','-loglevel','error','-f','lavfi','-i','sine=frequency=%d:duration=1'%(440+i*100),'-c:a','libmp3lame',str(p)],check=True)
pl=root/'music.m3u'; pl.write_text('#EXTM3U\n#EXTINF:1,Alpha\na.mp3\n#EXTINF:1,Beta\n%s\n'%b)
entries=m.read_m3u(str(pl))
out['m3u_entries']=[(x['name'],os.path.basename(x['url'])) for x in entries]
# Command construction uses process relays and the correct DLNA MIME/extension.
sent=[]
m.targets=lambda x:[{'ip':'192.0.2.1','name':'fake','av_url':'','rc_url':''}]
m.play_process_mux=lambda tv,mux,title,mime='video/mpeg',ext='ts': sent.append({'mux':mux,'title':title,'mime':mime,'ext':ext})
m.cmd_radio(argparse.Namespace(url='http://radio.example/stream',bitrate=192,header=['Referer: https://radio.example/'],title='Radio',tv=None,all=False))
m.cmd_playlist(argparse.Namespace(playlist=str(pl),bitrate=192,once=False,title='Music',tv=None,all=False))
m.cmd_channels(argparse.Namespace(playlist=str(pl),play=1,limit=100,tv=None,all=False))
out['radio']={'mime':sent[0]['mime'],'ext':sent[0]['ext'],'has_process':bool(sent[0]['mux'].get('process_cmd'))}
out['playlist']={'mime':sent[1]['mime'],'ext':sent[1]['ext'],'title':sent[1]['title']}
out['channel']={'title':sent[2]['title'],'video':sent[2]['mux']['video']}
out['process_not_fast_hls']=not m.fast_hls_candidate({'video':'http://x/live.m3u8','process_cmd':['x'],'audio':None,'headers':{}})
out['ok']=all([out['slideshow']['count']==2,out['slideshow']['bytes']>1000,out['slideshow']['sync'],not out['slideshow']['stderr'],out['pdf_pages']>=1,out['m3u_entries']==[('Alpha','a.mp3'),('Beta','b.mp3')],out['radio']['mime']=='audio/mpeg',out['radio']['ext']=='mp3',out['radio']['has_process'],out['playlist']['mime']=='audio/mpeg',out['channel']['title']=='Alpha',out['process_not_fast_hls']])
print(json.dumps(out,indent=2))
raise SystemExit(0 if out['ok'] else 1)
