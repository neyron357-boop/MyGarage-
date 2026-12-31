# «3D-модель» из кадров арки: контуры машины светлым на графите → fr/dm
import numpy as np,sys
from PIL import Image,ImageFilter
from multiprocessing import Pool
yy,xx=np.mgrid[0:1920,0:1080]
def one(n):
    im=Image.open(f'fr/d/{n:04d}.jpg').convert('L');a=np.asarray(im.filter(ImageFilter.GaussianBlur(1.6)),float);gx=np.zeros_like(a);gy=np.zeros_like(a);gx[:,1:-1]=a[:,2:]-a[:,:-2];gy[1:-1]=a[2:]-a[:-2]
    e=np.clip((np.hypot(gx,gy)-5)/34,0,1)**.8;cx=390-(n-60)*.6;m=np.clip(1.35-np.hypot((xx-cx)/470,(yy-1215)/330),0,1)**1.1;m=np.clip(m*2.2,0,1)
    e=e*(.10+.9*m);body=(a/255)**1.3*m*46;grid=((xx%60<2)|(yy%60<2))*7*(1-m*.8)
    o=np.stack([28+body+grid+e*212,28+body+grid+e*208,31+body*1.06+grid+e*204],-1);Image.fromarray(np.clip(o,0,255).astype('uint8')).save(f'fr/dm/{n:04d}.jpg',quality=92)
if __name__=='__main__':
    with Pool(4) as p:p.map(one,range(60,122))
