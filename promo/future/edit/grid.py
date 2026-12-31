# лист кадров с сеткой 100 px: python3 grid.py out.png a/0040 c/0080 …
import sys
from PIL import Image,ImageDraw
L=sys.argv[2:];w=640;o=Image.new('RGB',(w*min(3,len(L)),int(w*16/9)*((len(L)+2)//3)))
for n,f in enumerate(L):
    m=Image.open(f'fr/{f}.jpg').convert('RGB');d=ImageDraw.Draw(m)
    for x in range(100,1080,100):d.line((x,0,x,1920),fill=(255,60,60) if x%500==0 else (90,200,255),width=2);d.text((x+3,3),str(x),fill='yellow',font_size=30)
    for y in range(100,1920,100):d.line((0,y,1080,y),fill=(255,60,60) if y%500==0 else (90,200,255),width=2);d.text((3,y+3),str(y),fill='yellow',font_size=30)
    d.text((400,1850),f,fill='red',font_size=50);o.paste(m.resize((w,int(w*16/9))),((n%3)*w,(n//3)*int(w*16/9)))
o.save(sys.argv[1])
