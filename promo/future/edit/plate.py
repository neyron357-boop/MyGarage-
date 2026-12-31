# положение таблички на бампере в каждом кадре въезда → edit/plate.json: {кадр: [x0,y0,x1,y1]}
import numpy as np,json
from PIL import Image
K=[(28,(668,1212,722,1240)),(35,(651,1225,707,1255)),(50,(607,1258,680,1293)),(65,(546,1307,633,1348)),(75,(514,1350,617,1400)),(90,(478,1430,612,1497)),(121,(465,1472,615,1547))]
def pred(f):
    for (a,p),(b,q) in zip(K,K[1:]):
        if a<=f<=b:k=(f-a)/(b-a);return [u+(v-u)*k for u,v in zip(p,q)]
R={}
for f in range(28,122):
    a=np.asarray(Image.open(f'fr/c/{f:04d}.jpg').convert('L').resize((1080,1920)),float);x0,y0,x1,y1=pred(f);cx=int((x0+x1)/2);cy=int((y0+y1)/2);h=max(3,int((y1-y0)*.18));w=max(5,int((x1-x0)*.2))
    row=a[cy-h:cy+h].mean(0);lev=row[cx-w:cx+w].mean()*.72;l=cx
    while row[l]>lev and l>cx-160:l-=1
    r=cx
    while row[r]>lev and r<cx+160:r+=1
    col=a[:,(l+r)//2-w:(l+r)//2+w].mean(1);t=cy
    while col[t]>lev and t>cy-90:t-=1
    R[f]=[l,t,r,t+(r-l)*.5]
m={f:[float(np.median([R[g][i] for g in range(max(28,f-2),min(121,f+2)+1)])) for i in range(4)] for f in R}
s={f:[round(float(np.mean([m[g][i] for g in range(max(28,f-1),min(121,f+1)+1)])),1) for i in range(4)] for f in R}
json.dump(s,open('../edit/plate.json','w'));[print(f,s[f],[round(x) for x in pred(f)]) for f in range(28,122,8)]
