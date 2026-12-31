"""Лист кадров из build/look → build/look.png"""
from PIL import Image, ImageDraw; import glob, os
R=os.path.join(os.path.dirname(os.path.abspath(__file__)),'..','build'); f=sorted(glob.glob(R+'/look/*.jpg')); W,H,N=360,640,min(7,len(f)); S=Image.new('RGB',(N*(W+8),((len(f)-1)//N+1)*(H+26)),'#fff'); d=ImageDraw.Draw(S)
for i,x in enumerate(f): S.paste(Image.open(x).resize((W,H)),(i%N*(W+8),i//N*(H+26)+22)); d.text((i%N*(W+8)+4,i//N*(H+26)+5),os.path.basename(x)[:-4],fill='#000')
S.save(R+'/look.png')
