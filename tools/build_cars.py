"""Builds every car as a game-ready GLB. Run:
   blender -b --factory-startup -P tools/build_cars.py -- [car ids...] [--preview | --draft]
Axes while building: x = car left/right, u = forward, z = up (Blender y = -u, so glTF forward is +Z)."""
import bpy, bmesh, math, os, random, sys
from mathutils import Vector, Matrix

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT = os.environ.get('CARS_OUT') or os.path.join(ROOT, 'frontend', 'public', 'models')
PREV = os.path.join(ROOT, 'docs', 'cars')

def lin(h):
    h = h.lstrip('#'); c = [int(h[i:i+2], 16)/255 for i in (0, 2, 4)]
    return [x/12.92 if x <= .04045 else ((x+.055)/1.055)**2.4 for x in c] + [1]

MATS = {  # name: (hex, roughness, metallic, emission)
    'Paint': ('#b3202a', .38, 0, 0), 'Paint2': ('#efe9dc', .45, 0, 0), 'Glass': ('#1f3440', .12, 0, 0),
    'Trim': ('#23262a', .7, 0, 0), 'Rubber': ('#1b1b1d', .95, 0, 0), 'Rim': ('#d9d7d0', .4, .1, 0),
    'Chrome': ('#b9bcc0', .3, .5, 0), 'Headlight': ('#fff3d0', .3, 0, 1.2), 'Taillight': ('#d31a1a', .4, 0, .7),
    'Signal': ('#f08a1c', .4, 0, .3), 'Cargo': ('#5b6147', .9, 0, 0), 'Cargo2': ('#8a6a43', .9, 0, 0),
    'Decal': ('#ffffff', .6, 0, 0), 'Plate': ('#f1efe6', .6, 0, 0), 'Ink': ('#100e10', 1, 0, 0),
}
M, parts, ST = {}, [], []  # ST: stations of the body being built

def reset():
    bpy.ops.wm.read_factory_settings(use_empty=True)
    M.clear(); parts.clear()
    for n, (h, r, m, e) in MATS.items():
        mt = bpy.data.materials.new(n); mt.use_nodes = True
        b = next(x for x in mt.node_tree.nodes if x.type == 'BSDF_PRINCIPLED')
        b.inputs['Base Color'].default_value = lin(h)
        b.inputs['Roughness'].default_value = r; b.inputs['Metallic'].default_value = m
        if e:
            b.inputs['Emission Color'].default_value = lin(h); b.inputs['Emission Strength'].default_value = e
        mt.use_backface_culling = True
        M[n] = mt

def P(x, u, z): return Vector((x, -u, z))

def mesh(name, verts, faces, mats, fm=None, bevel=0, ink=True, seg=2, reg=True):
    me = bpy.data.meshes.new(name)
    me.from_pydata([P(*v) for v in verts], [], faces)
    for m in ([mats] if isinstance(mats, str) else mats): me.materials.append(M[m])
    if fm:
        for p, i in zip(me.polygons, fm): p.material_index = i
    bm = bmesh.new(); bm.from_mesh(me); bmesh.ops.recalc_face_normals(bm, faces=bm.faces); bm.to_mesh(me); bm.free()
    ob = bpy.data.objects.new(name, me); bpy.context.scene.collection.objects.link(ob)
    if reg: parts.append(dict(ob=ob, bevel=bevel, ink=ink, seg=seg))
    return ob

BOXF = [(0,1,2,3),(4,7,6,5),(0,4,5,1),(1,5,6,2),(2,6,7,3),(3,7,4,0)]
def box(name, c, s, mat, bevel=.012, ink=True, tilt=0, taper=1, reg=True):
    x, u, z = c; a, b, h = (k/2 for k in s); vs = []
    for dz, t in ((-h, 1), (h, taper)):
        for dx, du in ((-a,-b),(a,-b),(a,b),(-a,b)):
            du *= t; dx2 = dx*t
            uu = du*math.cos(tilt) - dz*math.sin(tilt); zz = du*math.sin(tilt) + dz*math.cos(tilt)
            vs.append((x+dx2, u+uu, z+zz))
    return mesh(name, vs, BOXF, mat, bevel=bevel, ink=ink, reg=reg)

def sym(fn, name, c, *a, **k):
    for s, t in ((1,'L'),(-1,'R')): fn(f'{name}_{t}', (c[0]*s, c[1], c[2]), *a, **k)

def tube(name, a, b, r, mat, n=6, ink=False):
    a, b = Vector(a), Vector(b); d = (b-a).normalized()
    s = d.orthogonal().normalized(); t = d.cross(s); vs = []
    for p in (a, b):
        for i in range(n):
            g = 2*math.pi*i/n; vs.append(tuple(p + s*math.cos(g)*r + t*math.sin(g)*r))
    fs = [(i,(i+1)%n,n+(i+1)%n,n+i) for i in range(n)] + [tuple(range(n))[::-1], tuple(range(n,2*n))]
    return mesh(name, vs, fs, mat, ink=ink)

def disc(name, c, r, depth, mat, n=14, ink=True, axis='u', reg=True):
    x, u, z = c; d = {'u':(0,depth/2,0),'x':(depth/2,0,0),'z':(0,0,depth/2)}[axis]; vs = []
    for s in (-1, 1):
        for i in range(n):
            g = 2*math.pi*i/n; p, q = math.cos(g)*r, math.sin(g)*r
            o = {'u':(p,0,q),'x':(0,p,q),'z':(p,q,0)}[axis]
            vs.append((x+o[0]+s*d[0], u+o[1]+s*d[1], z+o[2]+s*d[2]))
    fs = [(i,(i+1)%n,n+(i+1)%n,n+i) for i in range(n)] + [tuple(range(n))[::-1], tuple(range(n,2*n))]
    return mesh(name, vs, fs, mat, ink=ink, reg=reg)

def apply_mods(ob):
    dg = bpy.context.evaluated_depsgraph_get(); dg.update()
    me = bpy.data.meshes.new_from_object(ob.evaluated_get(dg)); ob.modifiers.clear(); ob.data = me

def cut(ob, cutter):
    m = ob.modifiers.new('cut', 'BOOLEAN'); m.operation = 'DIFFERENCE'; m.object = cutter; m.solver = 'EXACT'
    m.material_mode = 'TRANSFER'
    apply_mods(ob); bpy.data.objects.remove(cutter)

# ---------------------------------------------------------------- body
def body(st, band, axles, r, ww, track, bed=None, mats=('Paint','Paint2','Trim')):
    """st: stations rear->front (u, half width, z bottom, z shoulder, z top, top width factor); band: livery stripe heights 0..1"""
    vs, fs, fm = [], [], []; ST[:] = st
    for u, hw, zb, zs, zt, tf in st:
        h = zs-zb-.09
        half = [(hw*.86, zb), (hw, zb+.09), (hw, zb+.09+h*band[0]), (hw, zb+.09+h*band[1]), (hw, zs), (hw*tf, zt)]
        vs += [(x,u,z) for x,z in half] + [(-x,u,z) for x,z in reversed(half)]
    n = 12
    for i in range(len(st)-1):
        for j in range(n):
            a, b = i*n+j, i*n+(j+1)%n
            fs.append((a,b,b+n,a+n)); fm.append({0:2,10:2,2:1,8:1,11:2}.get(j, 0))
    fs += [tuple(range(n)), tuple(range(len(vs)-n, len(vs)))[::-1]]; fm += [0, 0]
    ob = mesh('Body', vs, fs, mats, fm, bevel=.022)
    for u in axles:
        for s in (1, -1):
            cut(ob, disc('cut', (s*(track+.05), u, r), r+.065, ww+.16, 'Trim', n=22, axis='x', reg=False))
    if bed:
        u0, u1, hw, z0, z1 = bed
        cut(ob, box('cut', (0,(u0+u1)/2,(z0+z1)/2+.2), (hw*2,u1-u0,z1-z0+.4), 'Trim', reg=False))
    return ob

def flares(axles, r, x, w, mat, th=.035):
    n = 12
    for k, u in enumerate(axles):
        for s in (1,-1):
            vs = []
            for i in range(n+1):
                g = math.radians(-8 + 196*i/n)
                for rr, xx in ((r+.06,x-.06),(r+.06,x+w),(r+.06+th,x+w),(r+.06+th+.04,x-.06)):
                    vs.append((s*xx, u+math.cos(g)*rr, r+math.sin(g)*rr))
            fs = [(i*4+j, i*4+(j+1)%4, i*4+4+(j+1)%4, i*4+4+j) for i in range(n) for j in range(4)]
            fs += [(0,1,2,3), tuple(n*4+q for q in (3,2,1,0))]
            mesh(f'Flare_{k}_{s}', vs, fs, mat)

def lerp(a, b, t): return tuple(x+(y-x)*t for x, y in zip(a, b))
def bil(q, s, t): return lerp(lerp(q[0], q[1], s), lerp(q[3], q[2], s), t)

def pane(name, q, s0, s1, t0, t1, mat='Glass', off=.008, ink=False, uv=False):
    """Panel floating just above quad q (br, bl, tl, tr as seen from outside)."""
    q = (q[1], q[0], q[3], q[2]); s0, s1 = 1-s1, 1-s0
    c = [Vector(bil(q, s, t)) for s, t in ((s0,t0),(s1,t0),(s1,t1),(s0,t1))]
    nn = (P(*c[1])-P(*c[0])).cross(P(*c[3])-P(*c[0])).normalized()
    nn = Vector((nn.x, -nn.y, nn.z)); vs = [tuple(v+nn*off) for v in c]
    me = bpy.data.meshes.new(name); me.from_pydata([P(*v) for v in vs], [], [(0,1,2,3)]); me.materials.append(M[mat])
    lay = me.uv_layers.new(name='UVMap')
    for l, co in zip(lay.data, ((0,0),(1,0),(1,1),(0,1))): l.uv = co
    ob = bpy.data.objects.new(name, me); bpy.context.scene.collection.objects.link(ob)
    parts.append(dict(ob=ob, bevel=0, ink=ink, seg=1, flat=True))
    return ob

def cabin(rb, rt, ft, fb, zb, zr, hb, hr, wins, pillar=.07, roof='Paint', mat='Paint', rear=True):
    v = [(hb,rb,zb-.06),(-hb,rb,zb-.06),(-hb,fb,zb-.06),(hb,fb,zb-.06),(hr,rt,zr),(-hr,rt,zr),(-hr,ft,zr),(hr,ft,zr)]
    v += [(hr*.86,rt+.07,zr+.035),(-hr*.86,rt+.07,zr+.035),(-hr*.86,ft-.07,zr+.035),(hr*.86,ft-.07,zr+.035)]
    fs = [(0,1,5,4),(1,2,6,5),(2,3,7,6),(3,0,4,7),(4,5,9,8),(5,6,10,9),(6,7,11,10),(7,4,8,11),(8,9,10,11),(0,3,2,1)]
    mesh('Cabin', v, fs, (mat, roof), [0,0,0,0,1,1,1,1,1,0], bevel=.018)
    t0 = .16; t1 = .9
    pane('Glass_Front', (v[3],v[2],v[6],v[7])[::1], .06, .94, t0, .93)
    if rear: pane('Glass_Rear', (v[1],v[0],v[4],v[5]), .08, .92, t0+.04, .9)
    L = (v[0],v[3],v[7],v[4]); R = (v[2],v[1],v[5],v[6])
    for i, (a, b) in enumerate(wins):
        pane(f'Glass_L{i}', L, a, b, t0, t1); pane(f'Glass_R{i}', R, 1-b, 1-a, t0, t1)
    pane('Decal_Roof', (v[9],v[8],v[11],v[10]), .22, .78, .2, .2+.56*2*hr*.86/max(.3,(ft-rt-.14)), 'Decal', .012)
    return v

def door_decal(x, u, z, s=.46, h=None):
    h = h or s
    pane('Decal_DoorL', ((x,u-s/2,z-h/2),(x,u+s/2,z-h/2),(x,u+s/2,z+h/2),(x,u-s/2,z+h/2)), 0,1,0,1,'Decal',.012)
    pane('Decal_DoorR', ((-x,u+s/2,z-h/2),(-x,u-s/2,z-h/2),(-x,u-s/2,z+h/2),(-x,u+s/2,z+h/2)), 0,1,0,1,'Decal',.012)

def wheel(r, w, spokes, style, mat='Rim'):
    """One wheel mesh around the origin, axle along x, outer face at +x."""
    n = 22; prof = [(-w/2+.02,r*.62),(-w/2,r*.72),(-w/2,r*.9),(-w/2+.035,r),(w/2-.035,r),(w/2,r*.9),(w/2,r*.72),(w/2-.02,r*.64)]
    bm = bmesh.new()
    def ring(pr, mi, closed=False):
        rows = [[bm.verts.new((x, math.cos(2*math.pi*i/n)*q, math.sin(2*math.pi*i/n)*q)) for i in range(n)] for x, q in pr]
        for a, b in zip(rows, rows[1:]):
            for i in range(n):
                f = bm.faces.new((a[i],a[(i+1)%n],b[(i+1)%n],b[i])); f.material_index = mi; f.smooth = True
        return rows
    ring(prof, 0)
    ring([(w/2-.02,r*.64),(w/2-.005,r*.655),(w/2-.012,r*.6),(w/2-.06,r*.57),(-w/2+.02,r*.57)], 1)
    back = ring([(-w/2+.05,r*.57),(-w/2+.05,.001)], 2)
    def slab(pts, x0, x1, mi):
        a = [bm.verts.new((x0,p,q)) for p,q in pts]; b = [bm.verts.new((x1,p,q)) for p,q in pts]; k = len(pts)
        fs = [bm.faces.new(b)] + [bm.faces.new((a[i],a[(i+1)%k],b[(i+1)%k],b[i])) for i in range(k)]
        for f in fs: f.material_index = mi
    slab([(math.cos(2*math.pi*i/16)*r*.4, math.sin(2*math.pi*i/16)*r*.4) for i in range(16)], -.03, .0, 3)
    for i in range(spokes):
        g = 2*math.pi*i/spokes; c, s = math.cos(g), math.sin(g)
        a, b = (.05,.035) if style == 'thin' else (.032,.058) if style == 'star' else (.042,.046)
        a *= r/.33; b *= r/.33
        slab([(c*p-s*q, s*p+c*q) for p,q in ((.03,-a),(r*.6,-b),(r*.6,b),(.03,a))], w/2-.085, w/2-.035, 1)
    slab([(math.cos(2*math.pi*i/10)*r*.17, math.sin(2*math.pi*i/10)*r*.17) for i in range(10)], w/2-.08, w/2-.015, 3)
    for i in range(20):  # tread blocks, alternating halves
        g = 2*math.pi*i/20
        for sx in (-1, 1):
            gg = g + (.08 if sx > 0 else -.08); x0 = sx*w*.04; x1 = sx*(w/2-.02); vs = []
            for rr in (r-.015, r+.014):
                for x, d in ((x0,-.075),(x1,-.03),(x1,.1),(x0,.055)):
                    vs.append(bm.verts.new((x, math.cos(gg+d)*rr, math.sin(gg+d)*rr)))
            for f in ((4,5,6,7),(0,1,5,4),(1,2,6,5),(2,3,7,6),(3,0,4,7)): bm.faces.new([vs[q] for q in f]).material_index = 0
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    base = list(bm.faces)
    hull = [(-w/2,r*.9),(-w/2-.012,r*1.0),(-w/2+.02,r+.03),(w/2-.02,r+.03),(w/2+.012,r*1.0),(w/2+.005,r*.66)]
    before = set(bm.faces); ring(hull, 4); new = [f for f in bm.faces if f not in before]
    for f in new:  # hull faces look inward so only the far side shows as an outline
        c = f.calc_center_median(); f.normal_update()
        if f.normal.dot(Vector((0 if abs(c.x) < w/2-.01 else c.x*4, c.y, c.z))) > 0: f.normal_flip()
    me = bpy.data.meshes.new('Wheel'); bm.to_mesh(me); bm.free()
    for m in ('Rubber', mat, 'Trim', 'Chrome', 'Ink'): me.materials.append(M[m])
    return me

# ---------------------------------------------------------------- finishing
def sharp(me, deg=35):
    bm = bmesh.new(); bm.from_mesh(me); bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=1e-4)
    for e in bm.edges: e.smooth = not (len(e.link_faces) != 2 or e.calc_face_angle(0) > math.radians(deg))
    for f in bm.faces: f.smooth = True
    bm.to_mesh(me); bm.free()

def creases(me, out, rnd, r=.0052, deg=38):
    bm = bmesh.new(); bm.from_mesh(me); bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=1e-4)
    for e in bm.edges:
        if len(e.link_faces) != 2 or e.calc_length() < .03 or e.calc_face_angle(0) < math.radians(deg): continue
        a, b = e.verts[0].co.copy(), e.verts[1].co.copy(); d = (b-a).normalized()
        if e.calc_length() > .15: a -= d*rnd.uniform(0,.016); b += d*rnd.uniform(0,.016)
        s = d.orthogonal().normalized(); t = d.cross(s); k = len(out[0])
        for p in (a, b):
            for i in range(3): out[0].append(p + (s*math.cos(i*2.0944)+t*math.sin(i*2.0944))*r)
        out[1].extend([(k+i, k+(i+1)%3, k+3+(i+1)%3, k+3+i) for i in range(3)])
    bm.free()

def hull(me, th=.014):
    bm = bmesh.new(); bm.from_mesh(me); bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=1e-3)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces); bm.normal_update()
    for v, c in [(v, v.co + v.normal*th) for v in bm.verts]: v.co = c
    bmesh.ops.reverse_faces(bm, faces=bm.faces); o = bpy.data.meshes.new('h'); bm.to_mesh(o); bm.free()
    o.materials.clear(); o.materials.append(M['Ink'])
    for p in o.polygons: p.material_index = 0; p.use_smooth = True
    return o

def finish(spec, preview):
    rnd = random.Random(7); lines = ([], []); solids = []
    for p in parts:
        ob = p['ob']
        if p.get('flat'): solids.append(ob); continue
        if p['ink']: creases(ob.data, lines, rnd)
        if p['bevel']:
            m = ob.modifiers.new('b', 'BEVEL'); m.width = p['bevel']; m.segments = p['seg']; m.limit_method = 'ANGLE'; m.angle_limit = math.radians(32)
            apply_mods(ob)
        if p['ink']:
            h = bpy.data.objects.new('Hull', hull(ob.data)); bpy.context.scene.collection.objects.link(h); solids.append(h)
        sharp(ob.data); solids.append(ob)
    me = bpy.data.meshes.new('Ink'); me.from_pydata(lines[0], [], lines[1]); me.materials.append(M['Ink'])
    ob = bpy.data.objects.new('InkLines', me); bpy.context.scene.collection.objects.link(ob); solids.append(ob)
    names = len(parts)
    for o in solids:
        if not o.data.uv_layers: o.data.uv_layers.new(name='UVMap')
    bpy.ops.object.select_all(action='DESELECT')
    for o in solids: o.select_set(True)
    bpy.context.view_layer.objects.active = solids[0]; bpy.ops.object.join()
    b = bpy.context.view_layer.objects.active; b.name = 'CarBody'
    wm = wheel(*spec['wheel'])
    r = spec['wheel'][0]; wo = []
    for tag, u in (('F', spec['axles'][1]), ('R', spec['axles'][0])):
        for s, side in ((1,'L'),(-1,'R')):
            w = bpy.data.objects.new(f'Wheel_{tag}{side}', wm); w.location = P(s*spec['track'], u, r)
            if s < 0: w.rotation_euler = (0, 0, math.pi)
            bpy.context.scene.collection.objects.link(w); wo.append(w)
    path = os.path.join(OUT, spec['id']+'.glb')
    bpy.ops.export_scene.gltf(filepath=path, export_format='GLB', export_apply=True, export_yup=True, export_animations=False)
    tris = sum(len(p.vertices)-2 for p in b.data.polygons) + 4*sum(len(p.vertices)-2 for p in wm.polygons)
    print(f"BUILT {spec['id']} parts={names} tris={tris} kb={os.path.getsize(path)//1024}")
    if preview: render(spec, [b]+wo)

def render(spec, obs):
    draft = '--draft' in sys.argv; sc = bpy.context.scene; sc.render.engine = 'CYCLES'; sc.cycles.samples = 6 if draft else 40; sc.cycles.use_denoising = True
    sc.render.resolution_x, sc.render.resolution_y = 1080, 1350; sc.render.resolution_percentage = 45 if draft else 100; sc.view_settings.view_transform = 'Standard'
    nt = M['Ink'].node_tree; nt.nodes.clear()
    o = nt.nodes.new('ShaderNodeOutputMaterial'); mx = nt.nodes.new('ShaderNodeMixShader'); g = nt.nodes.new('ShaderNodeNewGeometry')
    e = nt.nodes.new('ShaderNodeEmission'); e.inputs[0].default_value = lin('#100e10'); t = nt.nodes.new('ShaderNodeBsdfTransparent')
    lp = nt.nodes.new('ShaderNodeLightPath'); mth = nt.nodes.new('ShaderNodeMath'); mth.operation = 'SUBTRACT'; mth.use_clamp = True
    nt.links.new(lp.outputs['Is Camera Ray'], mth.inputs[0]); nt.links.new(g.outputs['Backfacing'], mth.inputs[1])
    nt.links.new(mth.outputs[0], mx.inputs[0]); nt.links.new(t.outputs[0], mx.inputs[1]); nt.links.new(e.outputs[0], mx.inputs[2]); nt.links.new(mx.outputs[0], o.inputs[0])
    M['Paint'].node_tree.nodes['Principled BSDF'].inputs['Base Color'].default_value = lin(spec['color'])
    bpy.ops.mesh.primitive_plane_add(size=60); fl = bpy.context.object; fm = bpy.data.materials.new('F'); fm.use_nodes = True
    fm.node_tree.nodes['Principled BSDF'].inputs['Base Color'].default_value = lin('#d8cbb4'); fm.node_tree.nodes['Principled BSDF'].inputs['Roughness'].default_value = 1; fl.data.materials.append(fm)
    w = bpy.data.worlds.new('W'); sc.world = w; w.use_nodes = True; w.node_tree.nodes['Background'].inputs[0].default_value = lin('#e8e4da'); w.node_tree.nodes['Background'].inputs[1].default_value = .75
    s = bpy.data.lights.new('S', 'SUN'); s.energy = 3; s.angle = .1; so = bpy.data.objects.new('S', s); so.rotation_euler = (.75, .15, .7); sc.collection.objects.link(so)
    c = bpy.data.cameras.new('C'); c.lens = 50; co = bpy.data.objects.new('C', c); sc.collection.objects.link(co); sc.camera = co
    tgt = Vector((0, 0, .6))
    for tag, d in (('front', Vector((.75,-1,.42))), ('rear', Vector((-.8,1,.6)))):
        co.location = tgt + d.normalized()*10.5; co.rotation_euler = (tgt-co.location).to_track_quat('-Z','Y').to_euler()
        sc.render.filepath = os.path.join(PREV, f"{spec['id']}_{tag}.png"); bpy.ops.render.render(write_still=True)

# ---------------------------------------------------------------- shared dress-up
def face_front(u, hw, z, lamp=(.3,.13), grille=True, round_=False, plate_z=None):
    if round_: sym(disc, 'Lamp', (hw-.19,u+.012,z), lamp[1], .05, 'Headlight', n=16)
    else: sym(box, 'Lamp', (hw-.06-lamp[0]/2,u+.01,z), (lamp[0],.05,lamp[1]), 'Headlight', .008)
    if grille:
        w = 2*(hw-.12-(lamp[1]*2+.05 if round_ else lamp[0])); box('Grille', (0,u+.004,z), (w,.03,lamp[1]*(1.4 if round_ else 1)), 'Trim', .005)
        for i in (-1,0,1): box(f'Slat{i}', (0,u+.022,z+i*lamp[1]*.28), (w*.94,.012,.012), 'Chrome', 0, False)
def face_rear(u, hw, z, lamp=(.34,.13), vertical=False):
    sym(box, 'Tail', (hw-.05-lamp[0]/2,u-.01,z), (lamp[0],.05,lamp[1]), 'Taillight', .008)
    if not vertical: sym(box, 'Sig', (hw-.05-lamp[0]*.14,u-.022,z), (lamp[0]*.28,.05,lamp[1]*.9), 'Signal', .004, False)
def bumper(u, hw, z, h=.16, d=.14, mat='Trim', plate=1):
    box(f'Bumper{u:.1f}', (0,u,z), (hw*2+.04,d,h), mat, .03)
    box(f'Plate{u:.1f}', (0,u+math.copysign(d/2+.008,u),z), (.42,.012,.11), 'Plate', 0, True)
def mirrors(x, u, z, mat='Paint'): sym(box, 'Mirror', (x+.09,u,z), (.17,.1,.11), mat, .02)
def flaps(axle, x, r, mat='Trim'): sym(box, 'Flap', (x,axle-r-.1,r*.62), (.24,.018,r*.95), mat, 0)
def pods(u, z, xs, r=.085):
    for i, x in enumerate(xs):
        disc(f'Pod{i}', (x,u,z), r, .08, 'Trim', n=14); disc(f'PodL{i}', (x,u+.045,z), r*.82, .015, 'Headlight', n=14, ink=False)
def wing(u, z, w, chord=.24, posts=.5, zb=None, mat='Paint', tilt=-.12):
    box('Wing', (0,u,z), (w,chord,.035), mat, .008, tilt=tilt)
    sym(box, 'WingEnd', (w/2,u,z-.02), (.025,chord+.06,.14), mat, .004)
    if zb is not None: sym(box, 'WingPost', (posts,u+.03,(z+zb)/2), (.035,.12,z-zb), 'Trim', .004)
def top(u):
    for a, b in zip(ST, ST[1:]):
        if a[0] <= u <= b[0]: return a[4]+(b[4]-a[4])*(u-a[0])/(b[0]-a[0])
    return ST[-1][4]
def hood(u0, u1, w, bulge=True, vents=True, stripe='Paint2'):
    """Bonnet dressing: power bulge, twin stripes, louvred vents and lock pins, laid on the body's own slope. w: half width of the flat top."""
    lean = lambda u: math.atan2(top(u+.05)-top(u-.05), .1)
    if stripe:
        cuts = [u0]+[p[0] for p in ST if u0 < p[0] < u1]+[u1]
        for sx in (1, -1):
            for a, b in zip(cuts, cuts[1:]): x0, x1 = sorted((sx*w*.33, sx*w*.46)); pane('Stripe', ((x0,a,top(a)),(x1,a,top(a)),(x1,b,top(b)),(x0,b,top(b))), 0,1,0,1, stripe, .009)
    if bulge:
        u = u0+(u1-u0)*.46; L = (u1-u0)*.72; box('Bulge', (0,u,top(u)+.018), (w*.56,L,.075), 'Paint', .02, tilt=lean(u), taper=.84)
        box('BulgeMouth', (0,u0+.06,top(u0+.06)+.034), (w*.4,.05,.03), 'Trim', .004, tilt=lean(u))
    if vents:
        u = u0+(u1-u0)*.4; t = lean(u); sym(box, 'Vent', (w*.68,u,top(u)+.004), (w*.3,.3,.02), 'Trim', .004, tilt=t)
        for i in (-1,0,1): sym(box, 'Louvre', (w*.68,u+i*.085,top(u+i*.085)+.02), (w*.28,.035,.012), 'Paint', 0, False, tilt=t-.35)
    for a in (u0+.1, u1-.08): sym(disc, 'Pin', (w*.86,a,top(a)+.008), .024, .02, 'Chrome', n=8, axis='z'); sym(box, 'PinClip', (w*.86,a,top(a)+.022), (.055,.012,.008), 'Signal', 0, False)
def lathe(name, x, z, prof, mat, n=18, ink=True):
    vs = [(x+math.cos(6.2832*i/n)*q, u, z+math.sin(6.2832*i/n)*q) for u, q in prof for i in range(n)]
    return mesh(name, vs, [(k*n+i, k*n+(i+1)%n, k*n+n+(i+1)%n, k*n+n+i) for k in range(len(prof)-1) for i in range(n)], mat, ink=ink)
def turbine(x, z, u0, u1, r):
    """Jet engine lying along the car: inlet with fan and spinner at u0, nozzle at u1."""
    L = u0-u1; lathe('Cowl', x, z, [(u0-.22,r*.7),(u0-.03,r*.8),(u0,r*.88),(u0-.05,r*.98),(u0-.3,r*1.06),(u0-L*.55,r*1.06),(u0-L*.72,r*.95)], 'Paint')
    disc('Fan', (x,u0-.2,z), r*.74, .02, 'Trim', n=18, ink=False)
    for i in range(12): g = 6.2832*i/12; tube('Blade', (x+math.cos(g)*r*.14,u0-.17,z+math.sin(g)*r*.14), (x+math.cos(g+.3)*r*.7,u0-.15,z+math.sin(g+.3)*r*.7), .02, 'Chrome', 4)
    lathe('Spinner', x, z, [(u0-.19,r*.24),(u0-.08,r*.17),(u0+.02,.004)], 'Signal', 12)
    lathe('Hot', x, z, [(u0-L*.7,r*.96),(u0-L*.86,r*.9),(u1+.14,r*.8)], 'Chrome'); lathe('Nozzle', x, z, [(u1+.16,r*.86),(u1,r*.7),(u1,r*.6),(u1+.2,r*.62)], 'Trim'); disc('Burner', (x,u1+.17,z), r*.62, .02, 'Signal', n=18, ink=False)
    for t in (.3,.52,.8): u = u0-L*t; q = r*(1.09 if t < .6 else .97); lathe('Band', x, z, [(u-.025,q-.02),(u-.025,q),(u+.025,q),(u+.025,q-.02)], 'Trim', ink=False)
    tube('Fuel', (x,u0-L*.3,z-r*1.1), (x*.8,u0-L*.82,z-r*1.02), .025, 'Signal', 7)
def exhaust(x, u, z, r=.045): disc('Exhaust', (x,u,z), r, .16, 'Chrome', n=10)
def aerial(x, u, z): tube('Aerial', (x,u,z), (x,u-.18,z+.5), .006, 'Trim', 4)
def handles(x, u, z): sym(box, 'Handle', (x+.008,u,z), (.02,.14,.03), 'Trim', 0, False)
def jerry(x, u, z, mat): box('Can', (x,u,z+.15), (.16,.32,.3), mat, .02)

# ---------------------------------------------------------------- the garage
def kestrel():
    ax=(-1.28,1.3); r=.335
    body([(-2.12,.78,.4,.8,.9,.93),(-1.95,.85,.25,.83,.95,.91),(-1.28,.87,.22,.85,.96,.9),(-.75,.83,.2,.85,.94,.92),(.8,.83,.2,.83,.92,.92),(1.3,.87,.22,.77,.85,.9),(1.98,.84,.24,.66,.73,.9),(2.16,.77,.36,.62,.67,.92)],(.42,.56),ax,r,.25,.78)
    flares(ax,r,.83,.055,'Paint'); cabin(-1.62,-.8,.1,.92,.94,1.31,.75,.58,[(.27,.5),(.53,.87)])
    face_front(2.16,.77,.555,(.3,.1)); face_rear(-2.12,.78,.7,(.42,.14)); box('Garnish',(0,-2.125,.7),(.66,.03,.14),'Trim',.004)
    bumper(2.14,.79,.4,.17); bumper(-2.1,.81,.46,.17); mirrors(.78,.62,.98); wing(-1.98,1.14,1.5,zb=.93,posts=.55)
    pods(2.2,.67,(-.3,-.1,.1,.3),.08); flaps(ax[0],.78,r); exhaust(.5,-2.14,.3); aerial(.3,-.5,1.33); handles(.83,-.45,.78); door_decal(.83,.12,.52,.44)
    box('HoodVent',(0,1.35,.86),(.7,.32,.02),'Trim',.004,tilt=-.2)
    hood(1.0,1.94,.74,bulge=False,vents=False)
    return dict(axles=ax,track=.78,wheel=(r,.25,5,'star'))

def otter():
    ax=(-1.2,1.24); r=.33
    body([(-1.92,.78,.38,.84,.95,.95),(-1.8,.84,.24,.86,.96,.93),(-1.2,.86,.22,.87,.96,.92),(-.7,.82,.21,.87,.95,.94),(.75,.82,.21,.86,.94,.94),(1.24,.86,.22,.82,.89,.92),(1.86,.84,.25,.76,.81,.92),(1.95,.79,.34,.74,.78,.93)],(.3,.4),ax,r,.25,.77)
    flares(ax,r,.82,.07,'Trim'); cabin(-1.86,-1.42,.12,.82,.95,1.38,.76,.63,[(.05,.3),(.34,.6),(.64,.9)])
    face_front(1.95,.79,.64,(.12,.1),round_=True); pods(2.03,.64,(-.22,.22),.095); face_rear(-1.92,.78,.74,(.3,.16)); bumper(1.97,.8,.4); bumper(-1.92,.8,.42)
    mirrors(.77,.55,1.0,'Trim'); box('RoofSpoiler',(0,-1.5,1.42),(1.2,.34,.04),'Trim',.01,tilt=.1); box('Scoop',(0,-.05,1.45),(.34,.3,.09),'Paint',.02,taper=.75)
    flaps(ax[0],.78,r,'Paint2'); exhaust(-.45,-1.95,.28); aerial(-.35,-.9,1.4); handles(.82,-.4,.8); door_decal(.82,.1,.56,.42)
    hood(.94,1.78,.74)
    return dict(axles=ax,track=.78,wheel=(r,.25,12,'thin'))

def badger():
    ax=(-1.3,1.36); r=.41
    body([(-2.05,.84,.5,1.06,1.16,.95),(-1.95,.89,.42,1.08,1.17,.94),(-1.3,.91,.4,1.08,1.17,.94),(-.7,.87,.4,1.08,1.16,.95),(.8,.87,.4,1.07,1.15,.95),(1.36,.91,.42,1.04,1.12,.93),(1.95,.89,.46,.98,1.05,.93),(2.05,.84,.52,.95,1.0,.94)],(.45,.62),ax,r,.29,.84)
    flares(ax,r,.87,.08,'Trim',.045); cabin(-1.98,-1.82,.35,.85,1.16,1.76,.8,.71,[(.05,.36),(.4,.63),(.66,.92)],roof='Paint2')
    face_front(2.05,.84,.84,(.14,.115),round_=True); face_rear(-2.05,.86,.84,(.13,.32),True)
    bumper(2.1,.86,.55,.2,.18); bumper(-2.08,.86,.55,.18,.16); mirrors(.82,.7,1.24,'Trim'); flaps(ax[0],.84,r)
    sym(box,'Step',(.92,.05,.44),(.14,1.5,.05),'Chrome',.01)
    disc('Spare',(-.1,-2.2,1.02),.37,.24,'Rubber',n=20); disc('SpareRim',(-.1,-2.33,1.02),.22,.03,'Rim',n=14)
    for i in (-1,1): tube(f'Bar{i}',(i*.32,2.22,.5),(i*.32,2.2,1.02),.035,'Trim',8)
    tube('BarT',(-.55,2.2,.98),(.55,2.2,.98),.035,'Trim',8); pods(2.22,1.1,(-.38,-.13,.13,.38),.1)
    z=1.92
    for a,b in (((-.68,-1.75,z),(-.68,.3,z)),((.68,-1.75,z),(.68,.3,z)),((-.68,-1.75,z),(.68,-1.75,z)),((-.68,.3,z),(.68,.3,z)),((-.68,-1.75,z+.12),(-.68,.3,z+.12)),((.68,-1.75,z+.12),(.68,.3,z+.12)),((-.68,.3,z+.12),(.68,.3,z+.12))): tube('Rack',a,b,.02,'Trim',5)
    for u in (-1.75,-1.05,-.35,.3): sym(lambda n,c: tube(n,(c[0],u,1.76),(c[0],u,z+.12),.018,'Trim',5),'RackP',(.68,0,0)); 
    for u in (-1.4,-.9,-.4,.05): box('RackSlat',(0,u,z),(1.36,.07,.02),'Trim',0,False)
    box('CrateA',(-.3,-1.25,z+.16),(.62,.7,.3),'Cargo',.02); box('CrateB',(.36,-1.3,z+.13),(.5,.6,.24),'Cargo2',.02); jerry(.5,-.55,z+.02,'Cargo'); jerry(.3,-.55,z+.02,'Paint2')
    tube('Roll',(-.55,-.45,z+.13),(.05,-.45,z+.13),.12,'Cargo2',10,True); pods(.36,z+.08,(-.45,-.15,.15,.45),.085)
    aerial(-.6,.6,1.2); handles(.87,-.3,.98); door_decal(.87,.2,.74,.46); tube('Snorkel',(-.82,.95,1.1),(-.78,.42,1.85),.035,'Trim',7,True)
    hood(.98,1.92,.8)
    return dict(axles=ax,track=.86,wheel=(r,.29,6,'wide'))

def pip():
    ax=(-1.02,1.02); r=.29
    body([(-1.52,.68,.36,.74,.84,.93),(-1.42,.73,.22,.77,.86,.92),(-1.02,.75,.2,.78,.86,.91),(-.6,.72,.19,.78,.85,.93),(.6,.72,.19,.77,.84,.93),(1.02,.75,.2,.75,.83,.89),(1.45,.73,.22,.68,.76,.86),(1.56,.67,.34,.64,.69,.86)],(.86,.97),ax,r,.23,.67)
    flares(ax,r,.71,.07,'Trim'); cabin(-1.4,-1.12,.22,.68,.85,1.3,.67,.58,[(.06,.42),(.47,.91)],roof='Paint2')
    face_front(1.56,.67,.56,(.12,.125),round_=True); face_rear(-1.52,.69,.62,(.13,.24),True); bumper(1.56,.68,.32,.09,.1,'Chrome'); bumper(-1.52,.69,.32,.09,.1,'Chrome')
    mirrors(.69,.5,.92,'Chrome'); pods(1.66,.52,(-.2,.2),.09); flaps(ax[0],.67,r,'Paint2'); exhaust(0,-1.56,.24)
    for x in (-.17,.17): pane('Stripe',((x-.07,.72,.845),(x+.07,.72,.845),(x+.07,1.4,.775),(x-.07,1.4,.775)),0,1,0,1,'Paint2',.012)
    aerial(.3,.0,1.32); handles(.72,-.35,.72); door_decal(.72,.05,.48,.4)
    hood(.78,1.42,.62,bulge=False,stripe=None)
    return dict(axles=ax,track=.68,wheel=(r,.23,8,'thin'))

def heron():
    ax=(-1.38,1.4); r=.335
    body([(-2.3,.8,.4,.86,.97,.95),(-2.18,.85,.25,.88,.98,.94),(-1.38,.87,.23,.88,.98,.93),(-.85,.84,.21,.88,.97,.94),(.85,.84,.21,.86,.95,.94),(1.4,.87,.22,.82,.9,.92),(2.08,.85,.25,.75,.81,.92),(2.2,.79,.35,.72,.76,.93)],(.0,.3),ax,r,.25,.78,mats=('Paint','Cargo2','Trim'))
    flares(ax,r,.84,.05,'Paint'); cabin(-2.24,-1.9,.2,.92,.97,1.4,.77,.64,[(.04,.32),(.35,.6),(.63,.9)])
    face_front(2.2,.79,.62,(.32,.15)); face_rear(-2.3,.82,.78,(.15,.32),True); bumper(2.2,.81,.42); bumper(-2.28,.82,.42); mirrors(.78,.65,1.02,'Trim')
    sym(lambda n,c: tube(n,(c[0],-1.75,1.5),(c[0],.05,1.5),.018,'Chrome',6),'Rail',(.55,0,0))
    for u in (-1.35,-.35): box('CrossBar',(0,u,1.51),(1.3,.06,.03),'Trim',.004)
    box('Skibox',(.22,-.85,1.62),(.5,1.55,.2),'Trim',.05,taper=.9); tube('Board',(-.3,-1.65,1.56),(-.3,-.1,1.56),.07,'Paint2',8,True)
    pods(2.28,.66,(-.24,.24),.1); flaps(ax[0],.78,r); exhaust(.5,-2.32,.29); handles(.84,-.2,.8); handles(.84,-1.05,.82); door_decal(.84,.3,.6,.4)
    hood(1.04,2.04,.76)
    return dict(axles=ax,track=.79,wheel=(r,.25,5,'wide'))

def lynx():
    ax=(-1.3,1.36); r=.345
    body([(-2.2,.82,.42,.88,.98,.92),(-2.05,.9,.26,.9,1.0,.9),(-1.3,.93,.23,.9,1.0,.87),(-.75,.85,.2,.88,.97,.92),(.8,.85,.2,.86,.94,.92),(1.36,.93,.22,.82,.9,.86),(2.02,.89,.24,.7,.78,.88),(2.2,.8,.36,.64,.69,.9)],(.1,.32),ax,r,.27,.84)
    flares(ax,r,.89,.055,'Paint',.045); cabin(-1.7,-.95,.15,1.0,.98,1.41,.77,.6,[(.2,.52),(.55,.88)])
    face_front(2.2,.8,.58,(.34,.11)); face_rear(-2.2,.84,.8,(.4,.13)); bumper(2.18,.86,.36,.2,.18,'Paint'); bumper(-2.18,.86,.46,.2,.16,'Paint')
    box('Splitter',(0,2.24,.24),(1.7,.22,.03),'Trim',.006); box('Diffuser',(0,-2.2,.29),(1.3,.2,.12),'Trim',.01)
    wing(-2.12,1.42,1.62,.3,.5,.96); box('Wing2',(0,-2.0,1.27),(1.0,.16,.025),'Trim',.004,tilt=-.12); mirrors(.8,.72,1.03)
    box('RoofScoop',(0,.0,1.47),(.36,.36,.08),'Trim',.02,taper=.75); box('HoodScoop',(0,1.3,.92),(.5,.42,.08),'Paint',.03,taper=.8,tilt=-.12)
    flaps(ax[0],.85,r); flaps(ax[1],.85,r); exhaust(-.5,-2.24,.3,.06); aerial(.3,-.7,1.43); handles(.85,-.35,.82); door_decal(.85,.2,.62,.42)
    hood(1.1,1.98,.76,bulge=False)
    return dict(axles=ax,track=.83,wheel=(r,.27,10,'thin'))

def mule():
    ax=(-1.5,1.42); r=.4
    body([(-2.5,.85,.5,.98,1.06,.97),(-2.4,.89,.42,.99,1.07,.96),(-1.5,.91,.4,1.0,1.07,.95),(-.7,.87,.38,1.0,1.07,.95),(.75,.87,.38,1.0,1.07,.95),(1.42,.91,.4,.98,1.05,.93),(2.08,.89,.44,.93,.99,.92),(2.2,.84,.52,.9,.94,.93)],(.55,.72),ax,r,.29,.84,bed=(-2.4,-.78,.74,.68,1.07))
    flares(ax,r,.87,.08,'Trim',.045); cabin(-.68,-.56,.3,.92,1.07,1.63,.79,.68,[(.09,.86)])
    face_front(2.2,.84,.78,(.24,.15)); face_rear(-2.5,.87,.84,(.13,.28),True); bumper(2.22,.87,.55,.2,.18,'Chrome'); bumper(-2.52,.86,.54,.16,.16,'Chrome')
    mirrors(.82,.72,1.18,'Trim'); flaps(ax[0],.84,r); pods(2.32,.76,(-.26,.26),.11)
    z=1.62
    for a,b in (((-.72,-.95,1.05),(-.62,-.9,z)),((.72,-.95,1.05),(.62,-.9,z)),((-.62,-.9,z),(.62,-.9,z)),((-.6,-.9,z-.05),(-.72,-1.9,1.05)),((.6,-.9,z-.05),(.72,-1.9,1.05))): tube('Hoop',a,b,.035,'Trim',8,True)
    pods(-.86,z+.1,(-.42,-.14,.14,.42),.09); disc('BedTyre',(-.1,-1.55,.98),.37,.24,'Rubber',n=20,axis='z'); disc('BedRim',(-.1,-1.55,1.105),.2,.02,'Rim',n=14,axis='z')
    box('Tool',(0,-1.02,.92),(1.36,.32,.34),'Chrome',.02); jerry(.55,-2.1,.7,'Paint2'); jerry(-.55,-2.1,.7,'Cargo'); aerial(.6,.75,1.08); handles(.87,-.2,.92); door_decal(.87,.25,.68,.44)
    hood(1.04,2.04,.8)
    return dict(axles=ax,track=.86,wheel=(r,.29,6,'star'))

def locust():
    ax=(-1.2,1.35); r=.4
    body([(-1.55,.42,.5,.74,.82,.9),(-1.1,.55,.4,.76,.86,.9),(-.5,.62,.34,.72,.8,.92),(.6,.62,.34,.7,.78,.9),(1.2,.46,.38,.68,.76,.84),(1.75,.34,.44,.6,.66,.84)],(.35,.55),(),r,.3,.84)
    cut(parts[0]['ob'], box('cut',(0,.0,.75),(.98,1.05,.55),'Trim',reg=False))
    R=.032; t=lambda a,b: tube('Cage',a,b,R,'Paint2',7,True)
    for s in (1,-1):
        t((s*.6,.72,.72),(s*.5,.28,1.42)); t((s*.5,.28,1.42),(s*.5,-.55,1.44)); t((s*.5,-.55,1.44),(s*.58,-.6,.75)); t((s*.5,-.55,1.44),(s*.4,-1.45,.82)); t((s*.61,.68,.92),(s*.57,-.58,.96)); t((s*.61,.6,.72),(s*.84,.0,.4)); t((s*.84,.0,.4),(s*.6,-.6,.5))
        tube('Arm',(s*.36,1.45,.5),(s*.78,1.35,.4),.03,'Trim',6); tube('Arm',(s*.4,1.2,.5),(s*.78,1.35,.4),.03,'Trim',6); tube('Arm',(s*.45,-1.0,.5),(s*.78,-1.2,.4),.035,'Trim',6)
        tube('Shock',(s*.4,1.25,.78),(s*.68,1.33,.45),.045,'Signal',7); tube('Shock',(s*.45,-1.0,1.0),(s*.68,-1.18,.48),.045,'Signal',7)
        box('Seat',(s*.24,-.3,.72),(.4,.14,.6),'Trim',.03,tilt=.2); box('SeatB',(s*.24,-.02,.5),(.4,.45,.12),'Trim',.03)
    t((-.5,.28,1.42),(.5,.28,1.42)); t((-.5,-.55,1.44),(.5,-.55,1.44)); t((-.61,.68,.92),(.61,.68,.92))
    box('Roof',(0,-.14,1.475),(.98,.8,.025),'Paint',.006); pane('Decal_Roof',((-.3,-.44,1.49),(.3,-.44,1.49),(.3,.16,1.49),(-.3,.16,1.49)),0,1,0,1,'Decal',.012)
    box('Engine',(0,-1.35,.9),(.6,.5,.3),'Trim',.02); 
    for i in range(4): sym(lambda n,c: disc(n,c,.05,.26,'Chrome',n=8,axis='z'),'Stack',(.12,-1.2-i*.1,1.08))
    sym(lambda n,c: tube(n,c,(c[0]*1.1,-1.75,1.1),.045,'Chrome',8,True),'Pipe',(.3,-1.3,.7))
    pods(.34,1.55,(-.39,-.13,.13,.39),.095); sym(disc,'Lamp',(.2,1.72,.72),.1,.08,'Headlight',n=14); sym(box,'Tail',(.36,-1.58,.78),(.14,.04,.09),'Taillight',.004)
    tube('Nudge',(-.42,1.86,.5),(.42,1.86,.5),.03,'Paint2',7,True); sym(lambda n,c: tube(n,c,(c[0],1.5,.5),.028,'Paint2',7),'NudgeA',(.3,1.86,.5)); door_decal(.625,.05,.58,.3)
    disc('SteerW',(.24,.42,.92),.15,.03,'Trim',n=12); aerial(-.5,-.55,1.45); tube('Whip',(-.4,-1.4,.85),(-.45,-1.5,2.2),.008,'Trim',4); box('Flag',(-.45,-1.65,2.12),(.01,.3,.17),'Signal',0,False)
    return dict(axles=ax,track=.88,wheel=(r,.31,8,'wide'))

def spike(base, d, r=.04, mat='Chrome', n=6):
    a = Vector(base); d = Vector(d); k = d.normalized(); s = k.orthogonal().normalized(); t = k.cross(s)
    mesh('Spike', [tuple(a+s*math.cos(6.2832*i/n)*r+t*math.sin(6.2832*i/n)*r) for i in range(n)]+[tuple(a+d)], [(i,(i+1)%n,n) for i in range(n)]+[tuple(range(n))[::-1]], mat, ink=False)
def side(name, pts, x0, x1, mat, bevel=.02):
    """Side profile (u, z) extruded from x0 to x1, on both sides of the car. x0 = -x1 makes one central slab."""
    n = len(pts); out = []
    for s in ((1,) if x0 == -x1 else (1,-1)):
        vs = [(s*x0,u,z) for u,z in pts]+[(s*x1,u,z) for u,z in pts]
        out.append(mesh(name, vs, [(i,(i+1)%n,n+(i+1)%n,n+i) for i in range(n)]+[tuple(range(n))[::-1], tuple(range(n,2*n))], mat, bevel=bevel))
    return out
def blower(u, z, w=.4, scoop=True):
    box('BlowBase',(0,u,z+.05),(w*1.1,.62,.12),'Trim',.01); box('BlowCase',(0,u,z+.2),(w*.82,.54,.2),'Chrome',.03)
    for i in range(4): box('BlowRib',(0,u-.2+i*.13,z+.2),(w*.88,.03,.22),'Trim',0,False)
    disc('PulleyA',(0,u+.32,z+.2),.1,.06,'Chrome',n=14); disc('PulleyB',(0,u+.32,z-.02),.08,.06,'Chrome',n=14); box('Belt',(0,u+.32,z+.09),(.15,.035,.2),'Rubber',0,False)
    if scoop: box('Hat',(0,u+.02,z+.4),(w*.95,.42,.17),'Trim',.03,taper=.85); [disc('Eye',(x,u+.23,z+.4),.055,.05,'Signal',n=12) for x in (-.12,0,.12)]

def vortex():
    ax=(-1.25,1.35); r=.345
    body([(-2.08,.86,.42,.88,.98,.95),(-1.95,.95,.28,.9,1.0,.93),(-1.25,.97,.22,.9,1.0,.88),(-.65,.89,.2,.82,.93,.92),(.7,.87,.2,.77,.87,.93),(1.35,.94,.22,.76,.81,.86),(2.05,.88,.24,.53,.58,.9),(2.3,.78,.3,.43,.46,.92)],(.0,.2),ax,r,.29,.84,mats=('Paint','Trim','Trim'))
    flares(ax,r,.92,.045,'Paint',.04); cabin(-1.15,-.5,.0,1.18,.87,1.2,.76,.52,[(.3,.8)],roof='Trim')
    sym(box,'Lamp',(.6,2.0,.6),(.34,.1,.035),'Headlight',.004,tilt=-.3); sym(box,'LampB',(.66,2.26,.4),(.18,.05,.03),'Headlight',.002)
    box('Splitter',(0,2.26,.24),(1.72,.3,.035),'Trim',.006); box('NoseVent',(0,1.66,.735),(.8,.26,.02),'Trim',.004,tilt=-.3)
    side('Intake',[(-.98,.42),(-.98,.8),(-.62,.72),(-.3,.46)],.86,.925,'Trim',.01); side('Strake',[(-.95,.6),(-.95,.64),(-.35,.52),(-.35,.48)],.9,.945,'Paint',.004)
    for i in range(5): box('Louvre',(0,-1.14-i*.17,1.09-i*.02),(1.02-i*.05,.13,.025),'Trim',.004,tilt=-.3)
    side('Buttress',[(-1.95,.98),(-.6,.92),(-.62,1.13),(-1.2,1.08)],.55,.66,'Paint',.012)
    box('TailBar',(0,-2.09,.86),(1.6,.04,.05),'Taillight',.004); box('Mesh',(0,-2.085,.7),(1.44,.04,.2),'Trim',.006); box('Diffuser',(0,-2.12,.34),(1.5,.26,.16),'Trim',.01)
    for x in (-.5,-.25,.25,.5): box('Fin',(x,-2.2,.3),(.025,.24,.2),'Paint',.002,False)
    for x in (-.13,.13): exhaust(x,-2.13,.62,.075)
    wing(-2.02,1.42,1.84,.34,.52,.98,'Trim',-.14); mirrors(.76,.72,.98,'Trim'); door_decal(.885,.1,.52,.36); flaps(ax[0],.86,r); pods(1.94,.69,(-.24,-.08,.08,.24),.065)
    return dict(axles=ax,track=.84,wheel=(r,.29,5,'star','Trim'))

def condor():
    ax=(-1.42,1.46); r=.365
    body([(-2.42,.82,.44,.88,1.0,.94),(-2.28,.9,.3,.92,1.04,.92),(-1.42,.95,.26,.94,1.05,.87),(-.85,.87,.24,.88,.98,.92),(.7,.87,.24,.88,.97,.93),(1.46,.94,.26,.89,.96,.89),(2.25,.9,.3,.83,.89,.92),(2.46,.85,.42,.8,.84,.94)],(.0,.12),ax,r,.3,.82,mats=('Paint','Paint2','Trim'))
    flares(ax,r,.9,.05,'Paint',.04); cabin(-2.0,-.8,-.05,.72,.98,1.39,.77,.62,[(.36,.63),(.66,.92)])
    box('Mouth',(0,2.46,.63),(1.6,.04,.26),'Trim',.01); [sym(disc,'Lamp',(x,2.48,.64),.09,.05,'Headlight',n=16) for x in (.7,.49)]
    for i in range(3): box('Bar',(0,2.49,.55+i*.08),(.74,.02,.016),'Chrome',0,False)
    bumper(2.47,.86,.42,.1,.12,'Chrome'); bumper(-2.43,.84,.46,.12,.12,'Chrome')
    box('TailPanel',(0,-2.42,.78),(1.5,.04,.2),'Trim',.01); [sym(box,'Tail',(x,-2.44,.78),(.12,.04,.14),'Taillight',.006) for x in (.66,.5,.34)]
    box('Duck',(0,-2.36,1.1),(1.66,.26,.05),'Paint',.012,tilt=-.38)
    for x in (-.31,.31):
        for a,za,b,zb in ((.8,.972,1.44,.965),(1.48,.965,2.23,.897)): pane('Stripe',((x-.1,a,za),(x+.1,a,za),(x+.1,b,zb),(x-.1,b,zb)),0,1,0,1,'Paint2',.01)
    blower(1.36,.95); mirrors(.78,.58,1.05,'Chrome'); flaps(ax[0],.84,r); handles(.87,-.35,.84); door_decal(.87,.15,.62,.44)
    for s in (1,-1):
        tube('SidePipe',(s*.94,.95,.3),(s*.94,-.88,.3),.06,'Chrome',10,True)
        for i in range(3): tube('Header',(s*.8,.94-i*.2,.42),(s*.94,.8-i*.2,.31),.035,'Chrome',7)
    hood(.86,2.2,.8,bulge=False,vents=False,stripe=None)
    return dict(axles=ax,track=.82,wheel=(r,.32,5,'star','Chrome'))

def goliath():
    ax=(-1.32,1.36); r=.62
    body([(-2.25,.85,1.12,1.52,1.6,.96),(-2.12,.9,1.02,1.54,1.62,.95),(-1.32,.92,1.0,1.54,1.62,.95),(-.6,.88,.98,1.54,1.62,.95),(.75,.88,.98,1.53,1.61,.95),(1.36,.92,1.0,1.5,1.57,.93),(2.02,.9,1.02,1.42,1.48,.92),(2.16,.85,1.06,1.39,1.43,.94)],(.6,.78),ax,r,.5,1.02,bed=(-2.1,-.7,.74,1.28,1.62),mats=('Paint','Signal','Trim'))
    flares(ax,r,.9,.1,'Trim',.05); cabin(-.6,-.46,.3,.88,1.61,2.14,.8,.68,[(.1,.86)])
    sym(box,'Lamp',(.62,2.165,1.35),(.34,.05,.1),'Headlight',.008); box('Jaw',(0,2.17,1.18),(1.5,.05,.2),'Trim',.01)
    for i in range(9): x=-.64+i*.16; spike((x,2.2,1.275),(0,.03,-.11),.065,'Paint2',4)
    for i in range(8): x=-.56+i*.16; spike((x,2.2,1.085),(0,.03,.1),.06,'Paint2',4)
    face_rear(-2.25,.87,1.36,(.13,.24),True); bumper(-2.26,.84,1.1,.14,.14,'Chrome'); bumper(2.16,.85,1.02,.1,.12,'Chrome',plate=0)
    for s in (1,-1):
        tube('Rail',(s*.36,-2.05,.92),(s*.36,2.0,.92),.055,'Paint2',8,True)
        for u in ax:
            for d in (-.24,.24): tube('Shock',(s*.62,u+d*.6,.66),(s*.44,u+d,1.12),.055,'Signal',8,True); tube('ShockT',(s*.6,u+d*.63,.7),(s*.54,u+d*.75,.86),.075,'Chrome',8)
            tube('Link',(s*.5,u,.55),(s*.3,u-math.copysign(.95,u),.86),.04,'Paint2',7)
    for u in ax: tube('Axle',(-.84,u,r),(.84,u,r),.085,'Trim',10); disc('Diff',(0,u,r),.19,.3,'Chrome',n=12)
    for s in (1,-1):
        for j in (0,1): tube('Stack',(s*(.6-j*.17),-.84,1.35),(s*(.6-j*.17),-.88,2.42+j*.1),.06,'Chrome',10,True)
        tube('Hoop',(s*.66,-1.15,1.5),(s*.56,-1.05,2.2),.04,'Trim',8,True); tube('HoopB',(s*.56,-1.05,2.2),(s*.7,-2.0,1.6),.04,'Trim',8,True)
    tube('HoopT',(-.56,-1.05,2.2),(.56,-1.05,2.2),.04,'Trim',8,True); pods(-.02,2.26,(-.48,-.24,0,.24,.48),.1); blower(1.3,1.55,.42)
    mirrors(.82,.7,1.74,'Trim'); handles(.88,-.25,1.44); door_decal(.88,.2,1.24,.42); aerial(-.6,-2.05,1.62)
    return dict(axles=ax,track=1.02,wheel=(r,.5,8,'wide','Signal'))

def hornet():
    ax=(-1.18,1.2); r=.35
    body([(-1.9,.88,.42,.9,1.02,.95),(-1.78,.95,.28,.92,1.04,.94),(-1.18,.97,.24,.92,1.04,.92),(-.68,.86,.22,.88,.98,.94),(.68,.86,.22,.86,.95,.94),(1.2,.96,.24,.84,.91,.9),(1.84,.92,.26,.72,.78,.92),(2.0,.86,.32,.68,.73,.93)],(.18,.5),ax,r,.29,.85,mats=('Paint','Signal','Trim'))
    flares(ax,r,.93,.06,'Paint',.06); cabin(-1.35,-.95,.12,.86,.97,1.42,.77,.62,[(.2,.52),(.56,.9)])
    face_front(2.0,.86,.6,(.24,.14)); face_rear(-1.9,.88,.8,(.3,.2)); box('Mesh',(0,-1.91,.8),(.9,.04,.24),'Trim',.006); bumper(1.98,.9,.38,.18,.14); bumper(-1.9,.88,.46,.14)
    box('Splitter',(0,2.06,.25),(1.84,.3,.035),'Trim',.006)
    box('Pod',(0,1.98,.86),(1.16,.16,.26),'Paint',.03); pods(2.09,.86,(-.42,-.14,.14,.42),.115)
    wing(-1.75,1.62,1.84,.36,.6,1.03,'Paint',-.16); box('Wing2',(0,-1.8,1.36),(1.5,.24,.03),'Signal',.004,tilt=-.2)
    for u in (-1.62,-1.45,-1.28): box('Louvre',(0,u,1.13+.18*(u+1.62)),(1.02,.1,.025),'Trim',.004,tilt=-.25)
    side('Ear',[(-1.25,1.0),(-1.25,1.34),(-.98,1.36),(-.72,1.02)],.74,.88,'Paint',.02); sym(box,'EarHole',(.81,-.93,1.2),(.1,.2,.2),'Trim',.004,False,tilt=.6)
    box('RoofScoop',(0,-.25,1.5),(.44,.5,.1),'Trim',.02,taper=.8); box('HoodVent',(0,1.32,.92),(.8,.28,.02),'Trim',.004,tilt=-.15)
    sym(box,'Canard',(.96,1.9,.52),(.14,.2,.02),'Trim',0,tilt=.25); mirrors(.79,.66,1.03); flaps(ax[0],.87,r,'Signal'); flaps(ax[1],.87,r,'Signal')
    [exhaust(x,-1.98,.33,.055) for x in (-.5,-.38)]; aerial(.3,-.75,1.45); handles(.86,-.4,.8); door_decal(.86,.12,.62,.44)
    hood(1.0,1.8,.78,bulge=False,vents=False,stripe='Signal')
    return dict(axles=ax,track=.85,wheel=(r,.29,8,'thin','Signal'))

def comet():
    ax=(-1.4,1.46); r=.345
    body([(-2.25,.6,.32,.6,.68,.9),(-1.4,.62,.22,.66,.76,.85),(-.6,.64,.18,.64,.74,.88),(.6,.64,.18,.6,.7,.88),(1.46,.62,.2,.52,.6,.85),(2.1,.6,.22,.38,.44,.85),(2.35,.5,.24,.32,.35,.9)],(.0,.02),(),r,.29,.8)
    F=side('FenderF',[(.62,.3),(.62,.52),(.95,.78),(1.3,.86),(1.6,.84),(2.05,.58),(2.32,.32),(2.32,.26)],.58,.98,'Paint'); R=side('FenderR',[(-2.3,.42),(-2.3,.8),(-1.8,.9),(-1.35,.9),(-.9,.74),(-.55,.52),(-.55,.3)],.58,.98,'Paint')
    for obs,u in ((F,ax[1]),(R,ax[0])):
        for ob,s in zip(obs,(1,-1)): cut(ob, disc('cut',(s*.87,u,r),r+.055,.46,'Trim',n=22,axis='x',reg=False))
    side('Sidepod',[(-.7,.2),(-.7,.52),(.1,.5),(.66,.38),(.66,.2)],.6,.94,'Paint2'); side('PodDuct',[(.2,.26),(.2,.44),(.69,.35),(.69,.24)],.66,.88,'Trim',.004)
    cabin(-1.0,-.35,.12,1.02,.7,1.1,.52,.34,[(.36,.86)])
    side('SharkFin',[(-2.2,.68),(-2.2,1.2),(-1.7,1.2),(-.45,1.1),(-.45,.9),(-1.2,.72)],-.016,.016,'Paint2',.002)
    box('Snorkel',(0,-.3,1.17),(.24,.42,.12),'Trim',.02,taper=.8)
    sym(box,'Lamp',(.78,2.06,.585),(.3,.16,.03),'Headlight',.004,tilt=-.68); sym(box,'LampY',(.78,1.86,.71),(.3,.05,.02),'Signal',.002,False,tilt=-.5)
    box('Splitter',(0,2.3,.17),(1.92,.42,.035),'Trim',.006); box('Floor',(0,0,.19),(1.8,3.6,.03),'Trim',.004); box('Diffuser',(0,-2.24,.3),(1.8,.24,.18),'Trim',.01)
    sym(box,'Tail',(.78,-2.31,.7),(.32,.03,.06),'Taillight',.003); sym(box,'TailV',(.93,-2.31,.6),(.04,.03,.24),'Taillight',.003)
    wing(-2.28,1.24,1.94,.36,.4,.7,'Paint',-.14);
    sym(box,'Mirror',(.84,1.16,.96),(.18,.1,.09),'Paint2',.02); sym(box,'MirrorP',(.8,1.16,.88),(.02,.05,.14),'Trim',0,False); exhaust(.42,-2.3,.5,.06); exhaust(-.42,-2.3,.5,.06); aerial(.12,-.2,1.12); door_decal(.942,-.2,.36,.4,.28)
    return dict(axles=ax,track=.82,wheel=(r,.29,12,'thin','Trim'))

def scrapjaw():
    ax=(-1.2,1.5); r=.43
    body([(-1.75,.6,.55,1.0,1.1,.94),(-1.6,.66,.5,1.04,1.14,.94),(-.6,.68,.48,1.04,1.14,.94),(.45,.66,.48,1.02,1.12,.94),(.62,.56,.5,.98,1.06,.92)],(.28,.42),(),r,.34,.9,mats=('Paint','Cargo2','Trim'))
    flares(ax[:1],r,.74,.36,'Trim',.03); cabin(-.95,-.8,.1,.42,1.12,1.5,.6,.52,[(.1,.88)],roof='Trim')
    for s in (1,-1):
        tube('Rail',(s*.34,-1.6,.52),(s*.3,2.05,.5),.05,'Trim',8,True); tube('ArmF',(s*.3,1.3,.5),(s*.78,1.5,.43),.035,'Chrome',7); tube('ArmF',(s*.3,1.75,.5),(s*.78,1.5,.43),.035,'Chrome',7); tube('Shock',(s*.32,1.45,.95),(s*.66,1.5,.5),.05,'Signal',8,True)
        for i in range(4): u=1.28-i*.16; tube('Header',(s*.26,u,.82),(s*.5,u-.03,.88),.035,'Chrome',7); tube('HeaderB',(s*.5,u-.03,.88),(s*.62,u-.22,1.32),.035,'Chrome',7,True)
        for u in (-1.55,-1.2,-.85): spike((s*1.0,u,.93 if u==-1.2 else .82),(s*.12,0,.14),.045)
        for i in range(4): spike((s*.67,-.35+i*.22,.58),(s*.16,0,0),.035)
        for i in range(4): tube('Grid',(s*(.62-.012*i),-.55+i*.2,1.14),(s*(.55-.006*i),-.55+i*.2,1.5),.014,'Chrome',5)
        tube('Tusk',(s*.62,2.2,.62),(s*.5,2.62,.95),.045,'Paint2',7,True); spike((s*.5,2.62,.95),(-s*.1,.16,.2),.045,'Paint2')
    box('Block',(0,1.05,.74),(.46,.78,.4),'Trim',.02); blower(1.05,.92,.44); box('Radiator',(0,1.68,.82),(.62,.1,.56),'Trim',.02); box('Core',(0,1.735,.82),(.5,.02,.44),'Chrome',.004); [box('Fin',(x,1.75,.82),(.02,.02,.46),'Trim',0,False) for x in (-.18,-.09,0,.09,.18)]
    mesh('Plow',[(0,2.42,.2),(0,2.36,.72),(-.98,2.02,.24),(-.92,2.0,.66),(.98,2.02,.24),(.92,2.0,.66),(0,2.32,.2),(0,2.26,.72),(-.98,1.92,.24),(-.92,1.9,.66),(.98,1.92,.24),(.92,1.9,.66)],[(0,2,3,1),(0,1,5,4),(6,7,9,8),(6,10,11,7),(2,8,9,3),(4,5,11,10),(1,3,9,7),(1,7,11,5),(0,6,8,2),(0,4,10,6)],'Cargo2',bevel=.01)
    for i in range(-4,5): spike((i*.2,2.4-abs(i)*.083,.44),(i*.025,.24,.02),.05)
    for i in range(-3,4): spike((i*.14,.02,1.53),(0,.08,.15),.035)
    sym(disc,'Lamp',(.46,1.76,.98),.11,.1,'Headlight',n=14); pods(.16,1.62,(-.3,.3),.09)
    tube('Drum',(-.42,-1.42,1.32),(.42,-1.42,1.32),.2,'Signal',14,True); [disc('Hoop',(x,-1.42,1.32),.212,.03,'Trim',n=14,axis='x') for x in (-.2,.2)]
    disc('Spare',(0,-1.88,.92),.34,.2,'Rubber',n=20); disc('SpareRim',(0,-1.99,.92),.18,.03,'Chrome',n=12); sym(box,'Tail',(.5,-1.77,.8),(.12,.05,.12),'Taillight',.01)
    tube('Whip',(.5,-1.6,1.1),(.56,-1.75,2.3),.01,'Trim',4); box('Flag',(.56,-1.94,2.18),(.012,.36,.22),'Paint',0,False); door_decal(.69,.06,.8,.4,.3)
    return dict(axles=ax,track=.9,wheel=(r,.34,6,'wide','Chrome'))

def thunderjet():
    ax=(-1.45,1.5); r=.74
    body([(-2.45,.86,1.3,1.68,1.76,.96),(-2.3,.92,1.2,1.7,1.78,.95),(-1.45,.94,1.18,1.7,1.78,.94),(-.6,.9,1.14,1.7,1.78,.95),(.85,.9,1.14,1.69,1.77,.94),(1.5,.94,1.18,1.64,1.71,.92),(2.15,.9,1.2,1.5,1.56,.9),(2.36,.82,1.26,1.44,1.48,.92)],(.58,.78),ax,r,.58,1.12,bed=(-2.3,-.62,.76,1.42,1.8),mats=('Paint','Trim','Trim'))
    flares(ax,r,.92,.12,'Trim',.06); cabin(-.55,-.36,.42,1.02,1.77,2.3,.81,.66,[(.12,.86)],roof='Trim')
    for s in (1,-1):
        turbine(s*.5,2.2,-.5,-2.62,.36)
        for u in (-1.0,-1.9): tube('Mount',(s*.5,u,1.86),(s*.62,u,1.5),.05,'Chrome',8,True); tube('MountB',(s*.36,u,1.88),(s*.2,u,1.5),.05,'Chrome',8,True)
        tube('Rail',(s*.38,-2.25,1.06),(s*.38,2.2,1.06),.06,'Signal',8,True)
        for u in ax:
            for d in (-.26,.26): tube('Shock',(s*.68,u+d*.6,.78),(s*.46,u+d,1.3),.062,'Signal',8,True); tube('ShockT',(s*.65,u+d*.63,.83),(s*.58,u+d*.75,1.0),.085,'Chrome',8)
            tube('Link',(s*.55,u,.66),(s*.32,u-math.copysign(1.05,u),1.0),.045,'Chrome',7)
        tube('Tusk',(s*.74,2.3,1.2),(s*.62,2.78,1.5),.055,'Paint2',7,True); spike((s*.62,2.78,1.5),(-s*.1,.2,.26),.055,'Paint2')
        for u in (.2,.0,-.2): box('Gill',(s*.905,u+.02,1.32),(.03,.05,.22),'Signal',.004,False,tilt=.35)
        for i in range(3): tube('Stack',(s*(.88),.98+i*.2,1.34),(s*1.08,.9+i*.2,1.86+i*.04),.045,'Chrome',9,True)
    side('Fin',[(-2.62,2.5),(-2.98,3.12),(-2.6,3.12),(-1.5,2.54)],.48,.53,'Paint',.008); box('Wing',(0,-2.78,3.1),(2.05,.42,.045),'Paint',.01,tilt=-.12); sym(box,'WingEnd',(1.03,-2.78,3.06),(.03,.52,.24),'Signal',.006)
    for u in ax: tube('Axle',(-.92,u,r),(.92,u,r),.095,'Trim',10); disc('Diff',(0,u,r),.21,.32,'Chrome',n=12)
    sym(box,'Lamp',(.58,2.37,1.4),(.36,.05,.075),'Headlight',.008,tilt=-.1); box('LampBar',(0,2.37,1.465),(.74,.04,.022),'Headlight',.002,False); box('Jaw',(0,2.38,1.25),(1.44,.05,.2),'Trim',.01)
    for i in range(9): spike((-.6+i*.15,2.41,1.34),(0,.03,-.115),.062,'Paint2',4)
    for i in range(8): spike((-.525+i*.15,2.41,1.155),(0,.03,.1),.058,'Paint2',4)
    face_rear(-2.45,.88,1.52,(.14,.2),True); bumper(-2.46,.86,1.26,.14,.14,'Trim'); box('Skid',(0,2.28,1.08),(1.2,.4,.05),'Chrome',.01,tilt=.5)
    side('Scoop',[(1.05,1.72),(1.08,1.9),(1.3,1.92),(1.95,1.62),(1.9,1.55)],.17,.42,'Paint',.02); sym(box,'ScoopEye',(.295,1.95,1.625),(.19,.05,.07),'Signal',.004)
    pods(.08,2.43,(-.5,-.25,0,.25,.5),.1); tube('Bar',(-.66,.08,2.35),(.66,.08,2.35),.03,'Trim',8); mirrors(.83,.86,1.9,'Trim'); handles(.9,-.2,1.58); door_decal(.905,.42,1.4,.4); aerial(-.6,-.45,2.3); hood(1.1,2.1,.8,bulge=False,vents=False,stripe=None)
    return dict(axles=ax,track=1.12,wheel=(r,.58,6,'star','Chrome'))

GARAGE = dict(thunderjet=(thunderjet,'#d8401f'), kestrel=(kestrel,'#b3202a'), otter=(otter,'#5c6350'), badger=(badger,'#3f62a3'), pip=(pip,'#2f7a5c'), heron=(heron,'#c9a25a'), lynx=(lynx,'#2b4fa8'), mule=(mule,'#c4622d'), locust=(locust,'#d9a419'),
    vortex=(vortex,'#86b82c'), condor=(condor,'#26282c'), goliath=(goliath,'#5d3f94'), hornet=(hornet,'#efe9dc'), comet=(comet,'#1f8f9c'), scrapjaw=(scrapjaw,'#8f4a2b'))
args = sys.argv[sys.argv.index('--')+1:] if '--' in sys.argv else []
os.makedirs(OUT, exist_ok=True); os.makedirs(PREV, exist_ok=True)
for cid in ([a for a in args if a in GARAGE] or GARAGE):
    reset(); fn, col = GARAGE[cid]; s = fn(); s.update(id=cid, color=col); finish(s, '--preview' in args or '--draft' in args)
