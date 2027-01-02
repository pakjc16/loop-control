import bpy, math
from mathutils import Vector
def reset(res=640, spp=96):
    bpy.ops.wm.read_factory_settings(use_empty=True)
    s=bpy.context.scene; s.render.engine='CYCLES'; s.cycles.device='CPU'; s.cycles.samples=spp; s.cycles.use_denoising=True; s.cycles.use_adaptive_sampling=True; s.cycles.adaptive_threshold=0.02
    s.render.resolution_x=s.render.resolution_y=res; s.render.film_transparent=True; s.render.image_settings.file_format='PNG'; s.render.image_settings.color_mode='RGBA'
    s.view_settings.view_transform='AgX'; s.view_settings.look='AgX - Medium High Contrast'
    s.cycles.max_bounces=6; return s
def mat(name,color,rough=.4,metal=0,coat=0,spec=.5,emit=None,trans=0,noise=0,aniso=0):
    m=bpy.data.materials.new(name); m.use_nodes=True; b=m.node_tree.nodes['Principled BSDF']; i=b.inputs
    i['Base Color'].default_value=(*color,1); i['Roughness'].default_value=rough; i['Metallic'].default_value=metal; i['Coat Weight'].default_value=coat; i['Coat Roughness'].default_value=.12; i['Specular IOR Level'].default_value=spec; i['Transmission Weight'].default_value=trans; i['Anisotropic'].default_value=aniso
    if emit: i['Emission Color'].default_value=(*emit,1); i['Emission Strength'].default_value=1
    if noise:
        n=m.node_tree.nodes.new('ShaderNodeTexNoise'); n.inputs['Scale'].default_value=noise; n.inputs['Detail'].default_value=4; bp=m.node_tree.nodes.new('ShaderNodeBump'); bp.inputs['Strength'].default_value=.06; bp.inputs['Distance'].default_value=.02
        m.node_tree.links.new(n.outputs['Fac'],bp.inputs['Height']); m.node_tree.links.new(bp.outputs['Normal'],i['Normal'])
    return m
def world_ring(strength=1.0, stops=((0,.02),(.52,.05),(.6,.9),(.74,1.3),(.82,.25),(.95,.15),(1,.5))):
    """축을 중심으로 대칭인 조명: 팬 날개를 돌려도 빛이 어색하지 않다"""
    w=bpy.data.worlds.new('w'); bpy.context.scene.world=w; w.use_nodes=True; t=w.node_tree; bg=t.nodes['Background']; tc=t.nodes.new('ShaderNodeTexCoord'); sp=t.nodes.new('ShaderNodeSeparateXYZ'); mr=t.nodes.new('ShaderNodeMapRange'); mr.inputs[1].default_value=-1; cr=t.nodes.new('ShaderNodeValToRGB')
    t.links.new(tc.outputs['Generated'],sp.inputs[0]); t.links.new(sp.outputs['Z'],mr.inputs[0]); t.links.new(mr.outputs[0],cr.inputs[0]); t.links.new(cr.outputs[0],bg.inputs[0]); bg.inputs[1].default_value=strength
    e=cr.color_ramp.elements
    while len(e)>1: e.remove(e[-1])
    e[0].position=stops[0][0]; e[0].color=(*(stops[0][1],)*3,1)
    for p,v in stops[1:]: x=e.new(p); x.color=(v,v*1.01,v*1.03,1)
def area(loc,size,power,target=(0,0,0),color=(1,1,1),sy=None):
    l=bpy.data.lights.new('a','AREA'); l.energy=power; l.size=size; l.color=color
    if sy: l.shape='RECTANGLE'; l.size_y=sy
    o=bpy.data.objects.new('a',l); o.location=loc; o.rotation_euler=(Vector(target)-Vector(loc)).to_track_quat('-Z','Y').to_euler(); bpy.context.collection.objects.link(o); return o
def camera(loc,target,width=None,lens=None,ortho=False,roll=0):
    c=bpy.data.cameras.new('c'); o=bpy.data.objects.new('c',c); o.location=loc; d=Vector(target)-Vector(loc); q=d.to_track_quat('-Z','Y'); o.rotation_euler=q.to_euler()
    if roll: o.rotation_euler.rotate_axis('Z',roll)
    c.clip_end=5000
    if ortho: c.type='ORTHO'; c.ortho_scale=width
    else: c.angle=2*math.atan(width/2/d.length)
    bpy.context.collection.objects.link(o); bpy.context.scene.camera=o; return o
def curve(name,loops,z,depth,bevel,m,res=24):
    """2D 닫힌 선들(첫째가 바깥, 나머지는 구멍)을 두께와 모따기가 있는 판으로"""
    c=bpy.data.curves.new(name,'CURVE'); c.dimensions='2D'; c.fill_mode='BOTH'; c.extrude=depth/2; c.bevel_depth=bevel; c.bevel_resolution=4; c.offset=-bevel
    for pts in loops:
        s=c.splines.new('POLY'); s.points.add(len(pts)-1); s.use_cyclic_u=True
        for p,(x,y) in zip(s.points,pts): p.co=(x,y,0,1)
    o=bpy.data.objects.new(name,c); o.location=(0,0,z); c.materials.append(m); bpy.context.collection.objects.link(o); return o
def circle(r,x=0,y=0,n=128): return [(x+r*math.cos(2*math.pi*k/n),y+r*math.sin(2*math.pi*k/n)) for k in range(n)]
def rsquare(hw,hh,r,x=0,y=0,n=16):
    out=[]
    for cx,cy,a in((hw-r,hh-r,0),(-hw+r,hh-r,90),(-hw+r,-hh+r,180),(hw-r,-hh+r,270)):
        out+=[(x+cx+r*math.cos(math.radians(a+90*k/n)),y+cy+r*math.sin(math.radians(a+90*k/n))) for k in range(n+1)]
    return out
def mesh(name,v,f,m,smooth=True):
    d=bpy.data.meshes.new(name); d.from_pydata(v,[],f); d.update(); o=bpy.data.objects.new(name,d); d.materials.append(m); bpy.context.collection.objects.link(o)
    if smooth: d.shade_smooth()
    return o
def lathe(name,prof,m,n=160):
    v=[(r*math.cos(2*math.pi*k/n),r*math.sin(2*math.pi*k/n),z) for r,z in prof for k in range(n)]; L=len(prof)
    f=[(i*n+k,i*n+(k+1)%n,(i+1)*n+(k+1)%n,(i+1)*n+k) for i in range(L-1) for k in range(n)]
    o=mesh(name,v,f,m); return o
def render(path,show=None):
    if show is not None:
        for o in bpy.context.scene.objects:
            if o.type in('MESH','CURVE'): o.hide_render=o not in show
    bpy.context.scene.render.filepath=path; bpy.ops.render.render(write_still=True)
