import re,sys
from pathlib import Path
html=(Path(__file__).resolve().parents[1]/'chrome-extension'/'popup.html').read_text()
values=re.findall(r'data-cmd="volume"[^>]*data-value="([^"]+)"',html)
print({'volume_values':values,'ok':values==['-1','+1']})
sys.exit(0 if values==['-1','+1'] else 1)
