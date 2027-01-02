import sys; sys.path.insert(0,'.'); from common import *; import numpy as np, time
RES=int(sys.argv[1]); SPP=int(sys.argv[2]); WHAT=sys.argv[3].split(',')
D=np.load('./mouse.npz')
COL={'black':dict(body=(.05,.053,.052),btn=(.058,.0615,.06),wheel=(.012,.013,.0125),rough=.42),'white':dict(body=(.72,.735,.73),btn=(.76,.775,.77),wheel=(.05,.053,.052),rough=.38),'mask':dict(body=(.5,)*3,btn=(.78,)*3,wheel=(.78,)*3,rough=.45)}
def build(c):
    C=COL[c]; b=mat('b',C['body'],C['rough'],0,.0,.5); k=mat('k',C['btn'],C['rough']-.04,0,.0,.5); rub=mat('r',C['wheel'],.62); rim=mat('m',(.3,.32,.31),.28,1); O={}
    for n,m in(('shell',b),('left',k),('right',k),('back',k),('fwd',k)):
        o=mesh(n,[tuple(map(float,p)) for p in D[n+'_v']],[tuple(map(int,t)) for t in D[n+'_f'][:,::-1]],m); s=o.modifiers.new('s','SMOOTH'); s.iterations=4; s.factor=.5; O[n]=o
    # 휠: 고무 트레드와 금속 테
    R,w=11.2,5.2; n=160; prof=[(-w/2,R-2.2),(-w/2+.15,R-.7),(-w/2+.8,R),(w/2-.8,R),(w/2-.15,R-.7),(w/2,R-2.2)]; v=[];f=[]
    for i in range(n):
        a=2*math.pi*i/n; g=.42 if (i%8)<2 else 0
        for x,r in prof: rr=r-(g if r>=R-.1 else 0); v.append((x,rr*math.cos(a),rr*math.sin(a)))
    L=len(prof)
    for i in range(n):
        for j in range(L-1): q=i*L+j; q2=((i+1)%n)*L+j; f.append((q,q+1,q2+1,q2))
    W=mesh('wheel',v,f,rub); W.data.shade_flat(); W.location=(0,33.5,20.6); O['wheel']=W
    for s in(-1,1):
        d=lathe('rim',[(R-2.3,-.3),(R-2.3,.25),(R-3.2,.35),(.001,.35)],rim,96); d.rotation_euler=(0,s*math.pi/2,0); d.location=(s*w/2,33.5,20.6); O['rim%d'%s]=d
    return O
def hero():
    from mathutils import Matrix
    o=camera((-215,-78,330),(0,0,14),139); f=(Vector((0,0,14))-o.location).normalized(); up=Vector((.26,1,0)); r=f.cross(up).normalized(); u=r.cross(f); o.rotation_euler=Matrix((r,u,-f)).transposed().to_euler()
def under(O,c):
    dark=mat('d',(.01,.011,.0105),.35); ptfe=mat('p',(.62,.64,.63) if c!='white' else (.9,.91,.905),.5,0,0,.4); met=mat('mm',(.5,.52,.51),.25,1); glass=mat('g',(.02,.03,.03),.05,0,1); btn=mat('ub',COL[c]['btn'] if c=='mask' else (.05,.053,.052) if c=='black' else (.5,.51,.505),.35)
    A=[curve('sk',[rsquare(18,3.4,3.3,0,49)],-.05,.5,.2,ptfe),curve('sk',[rsquare(15.5,3.4,3.3,0,-46.5)],-.05,.5,.2,ptfe),curve('sk',[circle(10.2,0,6),circle(6.6,0,6)],-.05,.5,.2,ptfe),curve('hole',[circle(6.3,0,6)],.05,.1,.0,dark),curve('ring',[circle(4.6,0,6),circle(3.6,0,6)],-.1,.3,.1,met),lathe('lens',[(3.5,0),(3.2,-.25),(2.2,-.5),(.001,-.65)],glass),
       curve('swb',[rsquare(7.2,3.1,3,0,27)],.0,.25,.05,dark),curve('sw',[rsquare(3.2,2.3,2.2,-3.2,27)],-.45,.9,.25,met),curve('dpr',[circle(5.4,0,-19),circle(4.25,0,-19)],.0,.25,.05,dark)]
    for o in A: O['u_'+o.name]=o
    O['lens2']=A[5]; A[5].location=(0,6,-.05); O['dpi']=curve('dpi',[circle(4.1,0,-19)],-.55,1.1,.3,btn)
    for x in(-1,1): O['g%d'%x]=curve('g',[rsquare(.55,15,.5,x*19.5,2)],.02,.14,.04,dark)
def below(): camera((0,0,-500),(0,0,0),134,ortho=True); bpy.context.scene.camera.rotation_euler=(0,math.pi,0)
def light(k=1):
    area((-60,190,210),120,620000*k,(0,10,15)); area((-260,-20,90),130,560000*k,(0,0,18),color=(.9,.97,1)); area((230,-60,130),90,160000*k,(0,0,15)); area((90,-230,70),110,260000*k,(0,0,12)); area((250,90,40),90,260000*k,(0,0,12)); area((-150,-210,30),100,260000*k,(0,-20,12))
    world_ring(.55*k,((0,.03),(.45,.08),(.6,.3),(.8,.5),(1,.9)))
for w in WHAT:
    t=time.time(); c,*part=w.split(':'); reset(RES,SPP); O=build(c); low='under' in part; part=[p for p in part if p!='under']
    if low: under(O,c); below(); k=1 if c!='white' else .6; world_ring(.9*k,((0,.9),(.18,.6),(.3,.25),(.5,.1),(1,.02))); area((-170,150,-230),120,520000*k); area((200,-60,-160),80,160000*k)
    else: hero(); light(1 if c!='white' else .62)
    if part:
        keep={'wheel':['wheel']}.get(part[0],[part[0]])
        for n,o in O.items():
            if n not in keep: o.is_holdout=True
        bpy.context.scene.cycles.samples=min(SPP,64)
    render(f'./out/m_{w.replace(":","_")}.png'); print(w,round(time.time()-t,1),'s',flush=True)
