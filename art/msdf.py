import numpy as np, time
from scipy.ndimage import gaussian_filter
from skimage.measure import marching_cubes
from scipy.interpolate import PchipInterpolator as P
VX=.34
xs=np.arange(-38,38,VX,dtype=np.float32); ys=np.arange(-66,66,VX,dtype=np.float32); zs=np.arange(-3,44,VX,dtype=np.float32)
X,Y,Z=np.meshgrid(xs,ys,zs,indexing='ij')
def smax(a,b,k): h=np.clip(.5+.5*(a-b)/k,0,1); return b*(1-h)+a*h+k*h*(1-h)
def smin(a,b,k): return -smax(-a,-b,k)
L0,L1=-61.,60.
W=P([-61,-45,-28,-8,10,28,46,60],[29.5,31.2,31.5,30.2,29.2,29.8,31.0,31.2]); H=P([-61,-50,-36,-18,-2,16,34,48,60],[20,28.5,35.5,38.6,37.4,32.6,26.2,21.4,17.5])
yc=(L0+L1)/2; hl=(L1-L0)/2
def planw(y):
    t=(y-yc)/hl; n=np.where(t>0,4.6,2.55); return W(np.clip(y,L0,L1))*np.clip(1-np.abs(t)**n,1e-4,1)**(1/n)
w1=planw(ys).astype(np.float32); h1=H(np.clip(ys,L0,L1)).astype(np.float32)
tz=np.clip(zs/20,0,1); taper=(.90+.10*(tz*tz*(3-2*tz))).astype(np.float32)
w=w1[None,:,None]*taper[None,None,:]; h=h1[None,:,None]
# 단면: 옆은 곧고 위는 둥글다
t_=(ys-yc)/hl; n_=np.where(t_>0,4.6,2.55); end=(np.abs(t_)**n_).astype(np.float32)[None,:,None]
wf=(W(np.clip(ys,L0,L1)).astype(np.float32))[None,:,None]*taper[None,None,:]
p=(np.abs(X)/wf); planr=(p**2.9+end*1.0)
F=(planr**1.25+np.clip(Z/h,0,None)**2.35)
F=F**(1/2.6)-1
G=np.sqrt(sum(g*g for g in np.gradient(F,VX)))+1e-5
body=F/np.clip(G,.012,None); body=np.clip(body,-9,9)
body=smax(body,-(Z-.2),2.2)               # 바닥
def seg(d,g): return np.abs(d)-g          # 이음매
SEAMY=-4.0
def seamY(x): return SEAMY-5.5*(1-(np.abs(x)/32)**2)   # 뒤로 둥글게 휜 가로 이음매
GAP=.42; R=.55
sY=(Y-seamY(X))                            # >0 앞쪽(버튼)
side=Z-(h*0.0+P([-61,-10,12,30,46,60],[27.6,27.2,26.0,23.6,18.6,13.0])(np.clip(ys,-61,60)).astype(np.float32)[None,:,None])  # 버튼 아래쪽 선
cen=3.1+0*X
slot=np.maximum(np.abs(X)-5.0,np.abs(Y-33.5)-15.5); slot=np.hypot(np.maximum(np.abs(X)-2.2,0),np.maximum(np.abs(Y-33.5)-13.2,0))-2.9
deep=body+3.4                              # 겉에서 3.4mm 안쪽
def button(sgn):
    reg=smax(smax(-sY+GAP,-(sgn*X-1.0),R),-(side-GAP),R); reg=smax(reg,-(slot-GAP),R)
    b=smax(body-.15,reg,R); return smax(b,-(body+3.0),.3)
LB=button(-1); RB=button(1)
# 옆 버튼 두 개 (왼쪽)
def pill(y0,y1,z0,z1,r):
    zc=(z0+z1)/2+np.interp(ys,[y0,y1],[0,-1.2]).astype(np.float32)[None,:,None]; dy=np.abs(Y-(y0+y1)/2)-((y1-y0)/2-r); dz=np.abs(Z-zc)-((z1-z0)/2-r)
    return np.hypot(np.maximum(dy,0),np.maximum(dz,0))+np.minimum(np.maximum(dy,dz),0)-r
S1=pill(-11.5,7.0,17.6,23.8,2.5); S2=pill(8.6,27.2,16.6,22.4,2.5)
left=X+6
def sb(S): return smax(smax(smax(body-1.35,S+.1,1.0),left,R),-(body+3),.3)
SB1=sb(S1); SB2=sb(S2)
# 몸통: 버튼 자리를 3.4mm 깊이로 파낸다
cut=np.minimum(smax(smax(-sY-GAP*.2,-(side+GAP*.2),.2),np.zeros_like(X)-9,.1),9)
shell=smax(body,-smax(cut,-(body+3.4),.3),.45)
sb_cut=smax(np.minimum(S1,S2)-.5,left,.3); shell=smax(shell,-smax(sb_cut,-(body+3.4),.3),.4)
# 버튼 사이 가운데 골, 휠 구멍
shell=smax(shell,-(smax(slot-1.3,-(Z-6),.3)),.5)
np.seterr(all='ignore'); out={}
for n,f in dict(shell=shell,left=LB,right=RB,back=SB1,fwd=SB2).items():
    f=gaussian_filter(np.clip(f,-3,3),.9); v,t,_,_=marching_cubes(f,0); v=v*VX+np.array([xs[0],ys[0],zs[0]]); out[n+'_v']=v.astype(np.float32); out[n+'_f']=t.astype(np.int32); print(n,len(v))
np.savez('mouse.npz',**out)
