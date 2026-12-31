# лист кадров build/look → build/look.png: python3 sheet.py [в ряд]
import glob,sys
from PIL import Image,ImageDraw
L=sorted(glob.glob('../build/look/*.jpg'));n=int(sys.argv[1]) if len(sys.argv)>1 else 6;w=int(1980/n);h=int(w*16/9);o=Image.new('RGB',(n*w,h*((len(L)+n-1)//n)))
for i,f in enumerate(L):
    m=Image.open(f).resize((w-6,h-6),Image.LANCZOS);ImageDraw.Draw(m).text((w-90,h-44),str(int(f[-9:-4])/100),fill='#ff0',font_size=28,stroke_width=3,stroke_fill='#000');o.paste(m,((i%n)*w,(i//n)*h))
o.save('../build/look.png')
