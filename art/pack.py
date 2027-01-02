"""렌더 결과를 앱이 쓰는 WebP와 버튼 영역(renderer/mouse-hit.js)으로 만든다: python3 pack.py <loop-control 폴더>"""
import sys, numpy as np, json, os
from PIL import Image
from skimage.measure import find_contours, approximate_polygon
OUT=sys.argv[1]+'/renderer/art/'; os.makedirs(OUT,exist_ok=True); d=os.path.dirname(os.path.abspath(__file__))+'/out/'
I=lambda n:Image.open(d+n+'.png').convert('RGBA'); save=lambda im,n,q=88: im.save(OUT+n+'.webp',quality=q,method=6,alpha_quality=92)
for n in('fan','rad','pump','rotor','impeller'): save(I(n).resize((640,640),Image.LANCZOS),n)
for n,period in(('rotor',20),('impeller',24)): # 빠르게 돌 때 겹쳐 보일 번짐
    im=I(n).resize((480,480),Image.LANCZOS); a=np.asarray(im).astype(np.float32); pre=a.copy(); pre[...,:3]*=a[...,3:]/255; P=[Image.fromarray(pre[...,c]) for c in range(4)]
    N=24; acc=sum(np.stack([np.asarray(p.rotate(period*(k/(N-1)-.5),Image.BICUBIC)) for p in P],-1) for k in range(N))/N
    acc[...,:3]/=np.maximum(acc[...,3:]/255,1e-3); save(Image.fromarray(np.clip(acc,0,255).astype(np.uint8)),n+'-blur',80)
# 마우스: 위에서 본 것과 바닥을 각각 같은 틀로 자른다
def box(n): b=I(n).getchannel('A').point(lambda v:255 if v>8 else 0).getbbox(); p=14; return (b[0]-p,b[1]-p,b[2]+p,b[3]+p)
T,U=box('m_black'),box('m_black_under'); hit={}
for c in('black','white'): save(I('m_'+c).crop(T),'mouse-'+c,90); save(I(f'm_{c}_under').crop(U),'under-'+c,90)
for i,n in enumerate(['left','right','wheel','back','fwd','under_dpi']):
    B=U if n=='under_dpi' else T; im=I('m_mask_'+n).crop(B); save(im,'lit-%d'%i,86)
    a=np.pad(np.asarray(im.getchannel('A')).astype(float)/255,1); c=max(find_contours(a,.5),key=len); c=approximate_polygon(c,1.1)-1; hit[i]='M'+'L'.join(f'{x:.0f} {y:.0f}' for y,x in c[:-1])+'Z'
size=lambda b:[b[2]-b[0],b[3]-b[1]]
open(sys.argv[1]+'/renderer/mouse-hit.js','w').write('/* art/pack.py가 만든 파일: 마우스 그림 크기와 버튼 영역 */\nexport const TOP = %s, UNDER = %s, HIT = %s;\n'%(size(T),size(U),json.dumps(hit)))
