import sys; sys.path.insert(0,'.'); from common import *; import time
RES=int(sys.argv[1]) if len(sys.argv)>1 else 640; SPP=int(sys.argv[2]) if len(sys.argv)>2 else 96; WHAT=sys.argv[3].split(',') if len(sys.argv)>3 else ['fan','rotor','rad','pump','impeller']
W=12.4; HOLE=5.44; RING=5.62; HUB=2.5; TIP=5.3
def cam(): camera((0,0,62),(0,0,0),W*(62-1.25)/(62) if False else W)
def blades(m,n=9):
    vs,fs=[],[]; R,C=28,26
    for b in range(n):
        base=len(vs)
        for i in range(R+1):
            t=i/R; r=HUB-.15+(TIP-HUB+.15)*t; sweep=math.radians(-6-34*t**1.35); w=math.radians(39-5*t); w*=1-.42*max(0,(t-.86)/.14)**2.6; H=1.95-.75*t
            for k in range(C+1):
                u=k/C-.5; a=2*math.pi*b/n+sweep+u*w+math.radians(7)*max(0,(t-.8)/.2)**2*(1 if u>0 else .2)*.4
                z=-.05-u*H+.34*(1-4*u*u)*(1-.3*t); vs.append((r*math.cos(a),r*math.sin(a),z))
        for i in range(R):
            for k in range(C): q=base+i*(C+1)+k; fs.append((q,q+1,q+C+2,q+C+1))
    o=mesh('blades',vs,fs,m); s=o.modifiers.new('s','SOLIDIFY'); s.thickness=.1; s.offset=0; b=o.modifiers.new('b','BEVEL'); b.width=.03; b.segments=2; b.limit_method='ANGLE'; return o
def hub(m,m2,z=.95): 
    a=lathe('hub',[(HUB,-.9),(HUB,z-.16),(HUB-.05,z-.05),(HUB-.16,z),(HUB-.34,z),(HUB-.38,z-.05),(HUB-.46,z-.05)],m); b=lathe('cap',[(HUB-.46,z-.05),(HUB-.5,z-.02),(1.2,z+.03),(0.001,z+.04)],m2); return [a,b]
def frame(kind):
    body=mat('body',(.03,.0325,.0315),.4,noise=9); edge=mat('edge',(.1,.108,.104),.3); pad=mat('pad',(.02,.022,.021),.62); dark=mat('dark',(.006,.007,.0065),.6); steel=mat('steel',(.42,.44,.43),.28,1)
    holes=[circle(.24,x*5.25,y*5.25,32) for x in(1,-1) for y in(1,-1)]
    if kind=='pump': holes=[]
    objs=[curve('flange',[rsquare(6,6,.95),circle(HOLE)]+holes,1.0,.5,.07,body)]
    objs.append(lathe('tube',[(HOLE,1.2),(HOLE-.02,.6),(HOLE-.05,-1.2)],edge)); objs.append(curve('back',[rsquare(5.95,5.95,.95),circle(HOLE)],-1.0,.4,.05,body))
    g=lathe('channel',[(RING-.085,1.335),(RING-.075,1.345),(RING-.06,1.31),(RING+.06,1.31),(RING+.075,1.345),(RING+.085,1.335)],dark); objs.append(g)
    for x in(1,-1):
        for y in(1,-1):
            if kind=='pump':
                objs.append(curve('bolt',[circle(.36,x*5.2,y*5.2,48),circle(.17,x*5.2,y*5.2,6)],1.42,.3,.05,steel)); objs.append(curve('in',[circle(.2,x*5.2,y*5.2,24)],1.3,.05,.0,dark))
            else:
                import itertools
                a0={(1,1):0,(-1,1):90,(-1,-1):180,(1,-1):270}[(x,y)]; c=.95; pts=[]
                # 모서리 고무 패드
                pts+=[(x*6-x*c+.9*c*math.cos(math.radians(a0+90*k/14)),y*6-y*c+.9*c*math.sin(math.radians(a0+90*k/14))) for k in range(15)]
                inner=[(6.03*math.cos(math.radians(a0+72-54*k/14)),6.03*math.sin(math.radians(a0+72-54*k/14))) for k in range(15)]
                objs.append(curve('pad',[pts+inner,circle(.34,x*5.25,y*5.25,32)],1.27,.06,.035,pad)); objs.append(curve('ins',[circle(.34,x*5.25,y*5.25,32),circle(.22,x*5.25,y*5.25,32)],1.24,.1,.02,edge))
    if kind in('fan',):
        objs.append(curve('motor',[circle(2.35)],-1.1,.25,.05,body))
        for k in range(4):
            a=math.radians(45+90*k+9); p=[]
            for s in(1,-1):
                for r in((2.2,5.6) if s>0 else (5.6,2.2)): q=a+math.radians(12)*(r-2.2)/3.4; p.append((r*math.cos(q)-s*.17*math.sin(q),r*math.sin(q)+s*.17*math.cos(q)))
            objs.append(curve('strut',[p],-1.1,.25,.05,body))
    if kind=='rad':
        tube=mat('tubem',(.12,.125,.122),.35); fin=mat('fin',(.62,.64,.63),.42,.6)
        v,f=[],[]; 
        for c in range(-5,5):
            x=c*1.08+.54; objs.append(curve('t',[rsquare(.11,5.7,.1,x,0,6)],-1.75,.9,.03,tube))
            y=-5.7; side=0
            while y<5.7:
                xa,xb=(x+.1,x+.98) if side==0 else (x+.98,x+.1); b=len(v); v+=[(xa,y,-1.3),(xb,y+.16,-1.35),(xb,y+.16,-2.2),(xa,y,-2.2)]; f.append((b,b+1,b+2,b+3)); y+=.16; side^=1
        o=mesh('fins',v,f,fin,False); s=o.modifiers.new('s','SOLIDIFY'); s.thickness=.022; objs.append(o)
    if kind=='pump':
        floor=mat('floor',(.016,.02,.019),.22,0,.6); rim=mat('rim',(.35,.37,.36),.3,1)
        objs.append(lathe('bowl',[(HOLE,1.1),(HOLE-.1,.2),(HOLE-.35,-.55),(HOLE-.9,-.8),(.001,-.8)],floor)); objs.append(lathe('rim',[(HOLE-.02,1.18),(HOLE-.1,1.24),(HOLE-.2,1.24),(HOLE-.27,1.16),(HOLE-.27,.9)],rim))
    return objs
def impeller():
    m=mat('imp',(.8,.83,.815),.28,0,.5); rim=mat('imr',(.34,.35,.345),.28,.9); d=mat('ims',(.07,.074,.072),.36,0,.3); o=[lathe('disc',[(4.55,-.42),(4.55,-.3),(4.48,-.25),(0.001,-.25)],d)]
    vs,fs=[],[]
    for b in range(7):
        base=len(vs); N=26
        for i in range(N+1):
            t=i/N; r=HUB-.1+(4.45-HUB+.1)*t; a=2*math.pi*b/7-math.radians(50)*t**1.1; th=.2*(1-.25*t)
            dx,dy=-math.sin(a+.55),math.cos(a+.55)
            for s in(-1,1):
                for z in(-.3,.42-.1*t): vs.append((r*math.cos(a)+s*th*dx,r*math.sin(a)+s*th*dy,z))
        for i in range(N):
            q=base+i*4; fs+= [(q,q+1,q+5,q+4),(q+1,q+3,q+7,q+5),(q+3,q+2,q+6,q+7)]
        q=base; fs.append((q,q+2,q+3,q+1)); q=base+N*4; fs.append((q,q+1,q+3,q+2))
    v=mesh('vanes',vs,fs,m); bv=v.modifiers.new('b','BEVEL'); bv.width=.05; bv.segments=3; bv.limit_method='ANGLE'; o.append(v); return o+hub(rim,mat('ic',(.016,.017,.0165),.42),.62)
def key(k=1): area((-26,30,40),12,9000*k); area((34,-20,22),8,3800*k,color=(.85,.94,1)); area((0,40,9),14,1800*k)
for w in WHAT:
    t=time.time(); s=reset(RES,SPP); cam(); world_ring(1.25)
    if w in('fan','rad','pump'): frame(w); key(.8)
    elif w=='rotor': blades(mat('bl',(.15,.158,.154),.36,0,.3)); hub(mat('hr',(.34,.35,.345),.28,.9),mat('hc',(.018,.0195,.019),.5))
    elif w=='impeller': impeller()
    render(f'./out/{w}.png'); print(w,round(time.time()-t,1),'s')
