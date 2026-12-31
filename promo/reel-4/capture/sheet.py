"""python3 sheet.py <клип> [n] [t0 t1] — лист кадров клипа для просмотра."""
import json,sys
from PIL import Image,ImageDraw
import os
R=os.path.join(os.path.dirname(os.path.abspath(__file__)),'..','build')
n=int(sys.argv[2]) if len(sys.argv)>2 else 8
c=json.load(open(f'{R}/clips/{sys.argv[1]}/clip.json'));a,b=(float(sys.argv[3]),float(sys.argv[4])) if len(sys.argv)>4 else (0,c['ms'])
W=390;H=844;S=Image.new('RGB',(W*n+10*(n-1),H+30),'#fff');d=ImageDraw.Draw(S)
for i in range(n):
  t=a+(b-a)*i/(n-1);f=max((x for x in c['frames'] if x[0]<=t),default=c['frames'][0],key=lambda x:x[0])
  S.paste(Image.open(f"{R}/clips/{sys.argv[1]}/{f[1]}").convert('RGB').resize((W,H)),(i*(W+10),30));d.text((i*(W+10)+5,8),f'{t:.0f} ms',fill='#000')
S.save(f'{R}/sheet-{sys.argv[1]}.png')
