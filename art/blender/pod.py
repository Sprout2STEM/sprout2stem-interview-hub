"""Sprout2STEM "Watch it grow", the growth pod: a clover growing from a seed inside a glass pod of
clear gel in a dark lab, in light. The roots grow down through the gel as glowing cyan lines (the side
roots stepping like circuit traces, with glowing nodes), light travels along them, a scan of light
rises up the stem, the leaves' veins glow faintly, and the white flower blooms. One number drives the
whole growth (as art/blender/grow.py, whose layout and camera it keeps, so the page's strips and
captions line up):

  blender --background --factory-startup --python pod.py -- --out pod-040.png --width 2560 --samples 128 --grow 0.48
  blender --background --factory-startup --python pod.py -- --out pod-8k.png --width 7680 --samples 256 --grow 1

Prints "BEATS {...}" (where the root tip, shoot, leaves and flower are, percent of the frame) for the
page's leader lines. Only the plant (and what it lights inside the pod) changes with --grow; the lab,
the pod and the lights hold still, so the page can send each frame as its strip around the plant.
--off name,name hides objects whose names start so (for finding what causes what).
"""
import bpy, bmesh, math, random, sys, json
from mathutils import Vector, Euler, Matrix
from bpy_extras.object_utils import world_to_camera_view

argv = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []
def arg(name, default):
    return type(default)(argv[argv.index(name) + 1]) if name in argv else default
OUT = arg("--out", "pod.png")
WIDTH = arg("--width", 1280)
SAMPLES = arg("--samples", 96)
G = max(0.0, min(1.0, arg("--grow", 1.0)))
OFF = set(arg("--off", "").split(",")) - {""}
random.seed(7)

def ramp(a, b):
    """0 before a, 1 after b, smooth between."""
    t = max(0.0, min(1.0, (G - a) / (b - a)))
    return t * t * (3 - 2 * t)

scene = bpy.context.scene
for o in list(bpy.data.objects):
    bpy.data.objects.remove(o, do_unlink=True)

# ───────────── Render ─────────────
scene.render.engine = "CYCLES"
prefs = bpy.context.preferences.addons["cycles"].preferences
prefs.compute_device_type = "OPTIX"; prefs.get_devices()
for d in prefs.devices:
    d.use = d.type == "OPTIX"
scene.cycles.device = "GPU"; scene.cycles.samples = SAMPLES; scene.cycles.use_adaptive_sampling = True
scene.cycles.use_denoising = True; scene.cycles.denoiser = "OPTIX"
scene.cycles.max_bounces = 10; scene.cycles.transmission_bounces = 8; scene.cycles.volume_bounces = 1
scene.cycles.caustics_reflective = False; scene.cycles.caustics_refractive = False
scene.render.resolution_x = WIDTH; scene.render.resolution_y = round(WIDTH * 9 / 16)
scene.render.image_settings.file_format = "PNG"; scene.render.image_settings.color_mode = "RGB"
try:
    scene.view_settings.view_transform = "AgX"; scene.view_settings.look = "AgX - Medium High Contrast"
except Exception:
    pass
scene.view_settings.exposure = 0.1

def principled(name, **inputs):
    m = bpy.data.materials.new(name); m.use_nodes = True
    b = m.node_tree.nodes.get("Principled BSDF")
    for k, v in inputs.items():
        if k in b.inputs:
            b.inputs[k].default_value = v
    return m, b

def link(ob):
    scene.collection.objects.link(ob)
    return ob

CYAN = (0.22, 0.95, 0.92)
AMBER = (1.0, 0.56, 0.16)

# ───────────── The lab: near-black teal ─────────────
world = bpy.data.worlds.new("lab"); scene.world = world; world.use_nodes = True
world.node_tree.nodes["Background"].inputs["Color"].default_value = (0.004, 0.009, 0.011, 1)

PX = 0.15            # the plant, a little right of centre (captions sit on the left)
PY = 0.0             # the plane the roots grow in: the pod's middle
R = 0.27             # the pod's radius
TOP = 0.0            # the gel's surface
SEED = Vector((PX, PY, -0.075))

# Back wall: plant cells drawn in faint light, far out of focus.
bpy.ops.mesh.primitive_plane_add(size=1, location=(0.3, 4.2, 0.2), rotation=(math.radians(90), 0, 0))
wall = bpy.context.object; wall.name = "wall"; wall.scale = (14, 6, 1)
wm, wb = principled("cells", **{"Base Color": (0.006, 0.014, 0.016, 1), "Roughness": 0.6})
wt = wm.node_tree
geo = wt.nodes.new("ShaderNodeNewGeometry")
vor = wt.nodes.new("ShaderNodeTexVoronoi"); vor.feature = "DISTANCE_TO_EDGE"; vor.inputs["Scale"].default_value = 1.7
wt.links.new(geo.outputs["Position"], vor.inputs["Vector"])
edge = wt.nodes.new("ShaderNodeMapRange"); edge.inputs["From Min"].default_value = 0.0; edge.inputs["From Max"].default_value = 0.022
edge.inputs["To Min"].default_value = 1.0; edge.inputs["To Max"].default_value = 0.0
wt.links.new(vor.outputs["Distance"], edge.inputs["Value"])
sep = wt.nodes.new("ShaderNodeSeparateXYZ"); wt.links.new(geo.outputs["Position"], sep.inputs[0])
fade = wt.nodes.new("ShaderNodeMapRange"); fade.inputs["From Min"].default_value = -0.9; fade.inputs["From Max"].default_value = 1.4
fade.inputs["To Min"].default_value = 0.25; fade.inputs["To Max"].default_value = 1.0
wt.links.new(sep.outputs["Z"], fade.inputs["Value"])
mul = wt.nodes.new("ShaderNodeMath"); mul.operation = "MULTIPLY"
wt.links.new(edge.outputs["Result"], mul.inputs[0]); wt.links.new(fade.outputs["Result"], mul.inputs[1])
strength = wt.nodes.new("ShaderNodeMath"); strength.operation = "MULTIPLY"; strength.inputs[1].default_value = 0.075
wt.links.new(mul.outputs[0], strength.inputs[0])
wb.inputs["Emission Color"].default_value = (0.08, 0.5, 0.46, 1)
wt.links.new(strength.outputs[0], wb.inputs["Emission Strength"])
wall.data.materials.append(wm)


# Lights out of focus: cyan and amber points behind the pod.
rnd = random.Random(11)
for i in range(26):
    x = rnd.uniform(-1.6, 2.1); y = rnd.uniform(0.9, 2.2); z = rnd.uniform(-0.55, 0.85)
    if abs(x - PX) < 0.45 and y < 1.3: continue
    bpy.ops.mesh.primitive_uv_sphere_add(radius=rnd.uniform(0.009, 0.02), location=(x, y, z))
    b = bpy.context.object; b.name = "bokeh"
    em = bpy.data.materials.new(f"bokeh{i}"); em.use_nodes = True; e = em.node_tree.nodes["Principled BSDF"]
    col = AMBER if rnd.random() < 0.3 else CYAN if rnd.random() < 0.8 else (0.85, 0.95, 1.0)
    e.inputs["Base Color"].default_value = (0, 0, 0, 1)
    e.inputs["Emission Color"].default_value = (*col, 1); e.inputs["Emission Strength"].default_value = rnd.uniform(6, 16)
    b.data.materials.append(em)

# ───────────── The pod: glass, gel, a lit collar, holographic rings ─────────────
def see_through(m):
    """Glass that still lets light through to what's behind it (Cycles otherwise blocks direct light through glass)."""
    t = m.node_tree
    out = t.nodes["Material Output"]; bsdf = t.nodes["Principled BSDF"]
    lp = t.nodes.new("ShaderNodeLightPath"); tr = t.nodes.new("ShaderNodeBsdfTransparent")
    mix = t.nodes.new("ShaderNodeMixShader")
    t.links.new(lp.outputs["Is Shadow Ray"], mix.inputs["Fac"])
    t.links.new(bsdf.outputs["BSDF"], mix.inputs[1]); t.links.new(tr.outputs["BSDF"], mix.inputs[2])
    t.links.new(mix.outputs[0], out.inputs["Surface"])
    return m

# The glass wall: an open tube with a little thickness.
bpy.ops.mesh.primitive_cylinder_add(vertices=128, radius=R, depth=0.9, location=(PX, PY, TOP - 0.43 + 0.04))
tube = bpy.context.object; tube.name = "glass"
bm = bmesh.new(); bm.from_mesh(tube.data)
for f in [f for f in bm.faces if abs(f.normal.z) > 0.9]:
    bm.faces.remove(f)
bm.to_mesh(tube.data); bm.free()
bpy.ops.object.shade_smooth()
glass_mat, _ = principled("glass", **{"Base Color": (0.9, 0.98, 1.0, 1), "Roughness": 0.02, "IOR": 1.05, "Transmission Weight": 1.0})
tube.data.materials.append(see_through(glass_mat))

# The gel: clear, faintly cyan, a little hazy so the roots' light glows in it (no refraction: the
# roots stay where Blender says they are, for the page's leader lines).
bpy.ops.mesh.primitive_cylinder_add(vertices=128, radius=R - 0.006, depth=0.9, location=(PX, PY, TOP - 0.45 - 0.004))
gel = bpy.context.object; gel.name = "gel"
gm = bpy.data.materials.new("gel"); gm.use_nodes = True; gn = gm.node_tree; gn.nodes.remove(gn.nodes["Principled BSDF"])
tr = gn.nodes.new("ShaderNodeBsdfTransparent"); tr.inputs["Color"].default_value = (0.94, 1.0, 0.99, 1)
gn.links.new(tr.outputs[0], gn.nodes["Material Output"].inputs["Surface"])
gv = gn.nodes.new("ShaderNodeVolumePrincipled"); gv.inputs["Color"].default_value = (0.5, 0.95, 0.9, 1)
gv.inputs["Density"].default_value = 0.12; gv.inputs["Anisotropy"].default_value = 0.35
gv.inputs["Absorption Color"].default_value = (0.55, 0.85, 0.82, 1)
gn.links.new(gv.outputs[0], gn.nodes["Material Output"].inputs["Volume"])
gel.data.materials.append(gm)

# Bubbles held in the gel (still).
bub_mat, _ = principled("bubble", **{"Base Color": (1, 1, 1, 1), "Roughness": 0.0, "IOR": 1.0, "Transmission Weight": 1.0, "Coat Weight": 0.6})
see_through(bub_mat)
rb = random.Random(3)
for i in range(46):
    a = rb.uniform(0, 2 * math.pi); r = R * math.sqrt(rb.uniform(0.05, 0.85))
    x, y = PX + r * math.cos(a), PY + r * math.sin(a)
    z = rb.uniform(-0.62, -0.02)
    if abs(x - PX) < 0.06 and y < PY + 0.05: continue   # keep clear of the root's path
    bpy.ops.mesh.primitive_uv_sphere_add(segments=16, ring_count=8, radius=rb.uniform(0.0015, 0.006), location=(x, y, z))
    bb = bpy.context.object; bb.name = "bubble"; bb.data.materials.append(bub_mat); bpy.ops.object.shade_smooth()

def ring(name, z, radius, thick, strength, dashes=0):
    bpy.ops.mesh.primitive_torus_add(major_radius=radius, minor_radius=thick, major_segments=192, minor_segments=8, location=(PX, PY, z))
    t = bpy.context.object; t.name = name
    m = bpy.data.materials.new(name); m.use_nodes = True; n = m.node_tree; n.nodes.remove(n.nodes["Principled BSDF"])
    em = n.nodes.new("ShaderNodeEmission"); em.inputs["Color"].default_value = (*CYAN, 1); em.inputs["Strength"].default_value = strength
    out = em.outputs[0]
    if dashes:
        # Broken into dashes round the ring: a holographic look.
        tc = n.nodes.new("ShaderNodeTexCoord"); sep = n.nodes.new("ShaderNodeSeparateXYZ"); n.links.new(tc.outputs["Object"], sep.inputs[0])
        at = n.nodes.new("ShaderNodeMath"); at.operation = "ARCTAN2"; n.links.new(sep.outputs["Y"], at.inputs[0]); n.links.new(sep.outputs["X"], at.inputs[1])
        sc = n.nodes.new("ShaderNodeMath"); sc.operation = "MULTIPLY"; sc.inputs[1].default_value = dashes / (2 * math.pi); n.links.new(at.outputs[0], sc.inputs[0])
        fr = n.nodes.new("ShaderNodeMath"); fr.operation = "FRACT"; n.links.new(sc.outputs[0], fr.inputs[0])
        gt = n.nodes.new("ShaderNodeMath"); gt.operation = "LESS_THAN"; gt.inputs[1].default_value = 0.62; n.links.new(fr.outputs[0], gt.inputs[0])
        tr2 = n.nodes.new("ShaderNodeBsdfTransparent"); mix = n.nodes.new("ShaderNodeMixShader")
        n.links.new(gt.outputs[0], mix.inputs["Fac"]); n.links.new(tr2.outputs[0], mix.inputs[1]); n.links.new(em.outputs[0], mix.inputs[2])
        out = mix.outputs[0]
    n.links.new(out, n.nodes["Material Output"].inputs["Surface"])
    t.data.materials.append(m)
    t.visible_diffuse = False; t.visible_glossy = False  # glows to the eye, lights nothing (it holds still)
    return t

# The collar at the gel's top: a dark metal band with a lit line.
bpy.ops.mesh.primitive_cylinder_add(vertices=128, radius=R + 0.012, depth=0.026, location=(PX, PY, TOP + 0.002))
collar = bpy.context.object; collar.name = "collar"
bm = bmesh.new(); bm.from_mesh(collar.data)
for f in [f for f in bm.faces if abs(f.normal.z) > 0.9]:
    bm.faces.remove(f)
bm.to_mesh(collar.data); bm.free()
collar.modifiers.new("wall", "SOLIDIFY").thickness = 0.012
cm, _ = principled("collar", **{"Base Color": (0.05, 0.06, 0.065, 1), "Metallic": 1.0, "Roughness": 0.28})
collar.data.materials.append(cm); bpy.ops.object.shade_smooth()
# Two lit rails down the pod's sides, so its shape reads in the dark.
for a in (math.radians(-58), math.radians(58)):
    x, y = PX + (R + 0.01) * math.sin(a), PY - (R + 0.01) * math.cos(a)
    bpy.ops.mesh.primitive_cylinder_add(vertices=16, radius=0.006, depth=0.9, location=(x, y, TOP - 0.44))
    rl = bpy.context.object; rl.name = "rail"; rl.data.materials.append(cm); bpy.ops.object.shade_smooth()
    bpy.ops.mesh.primitive_cylinder_add(vertices=8, radius=0.0014, depth=0.9, location=(x - 0.004 * math.sin(a), y - 0.007, TOP - 0.44))
    led = bpy.context.object; led.name = "rail_led"
    lm = bpy.data.materials.new("rail_led"); lm.use_nodes = True; ln = lm.node_tree; ln.nodes.remove(ln.nodes["Principled BSDF"])
    le = ln.nodes.new("ShaderNodeEmission"); le.inputs["Color"].default_value = (*CYAN, 1); le.inputs["Strength"].default_value = 6
    ln.links.new(le.outputs[0], ln.nodes["Material Output"].inputs["Surface"]); led.data.materials.append(lm)
ring("collar_line", TOP + 0.016, R + 0.013, 0.0016, 9)
ring("holo_ring1", TOP + 0.075, R + 0.07, 0.0011, 5, dashes=48)
ring("holo_ring2", TOP + 0.24, R + 0.1, 0.0008, 3, dashes=96)

# ───────────── Plant materials: alive, and lit from within ─────────────
def emitter(name, base, glow, strength, **more):
    m, b = principled(name, **{"Base Color": (*base, 1), "Roughness": 0.4, **more})
    b.inputs["Emission Color"].default_value = (*glow, 1); b.inputs["Emission Strength"].default_value = strength
    return m, b

root_mat, _ = emitter("root", (0.55, 0.85, 0.85), CYAN, 2.2, **{"Subsurface Weight": 0.3})
tip_mat, _ = emitter("root_tip", (0.9, 1.0, 1.0), (0.75, 1.0, 1.0), 9.0)
hair_mat, _ = emitter("root_hair", (0.6, 0.9, 0.9), CYAN, 1.1, **{"Alpha": 0.7})
node_mat, _ = emitter("root_node", (0.9, 1.0, 1.0), (0.6, 1.0, 0.95), 7.0)
pulse_mat, _ = emitter("pulse", (1, 1, 1), (0.85, 1.0, 1.0), 16.0)
seed_mat, _ = emitter("seed_coat", (0.45, 0.25, 0.06), AMBER, 1.6, **{"Roughness": 0.25, "Coat Weight": 0.7, "Coat Roughness": 0.1})
kernel_mat, _ = emitter("seed_inside", (0.9, 0.7, 0.3), (1.0, 0.7, 0.3), 3.0)

def scan_material(name, base):
    """Stems: green, with a band of light rising through the plant (its height set per frame)."""
    m, b = principled(name, **{"Base Color": (*base, 1), "Roughness": 0.42, "Subsurface Weight": 0.4,
                               "Subsurface Radius": (0.02, 0.05, 0.01), "Subsurface Scale": 0.02})
    t = m.node_tree
    geo = t.nodes.new("ShaderNodeNewGeometry"); sep = t.nodes.new("ShaderNodeSeparateXYZ"); t.links.new(geo.outputs["Position"], sep.inputs[0])
    d = t.nodes.new("ShaderNodeMath"); d.operation = "SUBTRACT"; d.inputs[1].default_value = SCAN_Z
    t.links.new(sep.outputs["Z"], d.inputs[0])
    ab = t.nodes.new("ShaderNodeMath"); ab.operation = "ABSOLUTE"; t.links.new(d.outputs[0], ab.inputs[0])
    band = t.nodes.new("ShaderNodeMapRange"); band.inputs["From Min"].default_value = 0.0; band.inputs["From Max"].default_value = 0.022
    band.inputs["To Min"].default_value = 3.5; band.inputs["To Max"].default_value = 0.25
    t.links.new(ab.outputs[0], band.inputs["Value"])
    b.inputs["Emission Color"].default_value = (0.4, 1.0, 0.75, 1)
    t.links.new(band.outputs["Result"], b.inputs["Emission Strength"])
    return m

# The scan of light climbs the plant five times over the growth.
_plant_top = 0.01 + 0.13 * ramp(0.12, 0.34) + 0.25 * ramp(0.48, 0.72) + 0.25 * ramp(0.78, 0.9)
SCAN_Z = -0.08 + ((G * 5.0) % 1.0) * (_plant_top + 0.12)
stem_mat = scan_material("stem", (0.12, 0.3, 0.1))
hypo_mat = scan_material("hypocotyl", (0.5, 0.55, 0.36))

def leaf_material(name):
    m, b = principled(name, **{"Base Color": (0.05, 0.2, 0.07, 1), "Roughness": 0.55, "Subsurface Weight": 0.3,
                               "Subsurface Radius": (0.02, 0.06, 0.01), "Subsurface Scale": 0.04, "Coat Weight": 0.15, "Coat Roughness": 0.25})
    t = m.node_tree
    tc = t.nodes.new("ShaderNodeTexCoord"); sep = t.nodes.new("ShaderNodeSeparateXYZ")
    t.links.new(tc.outputs["Generated"], sep.inputs[0])
    # The pale "V" of white clover leaflets.
    xa = t.nodes.new("ShaderNodeMath"); xa.operation = "SUBTRACT"; xa.inputs[1].default_value = 0.5; t.links.new(sep.outputs["X"], xa.inputs[0])
    ab = t.nodes.new("ShaderNodeMath"); ab.operation = "ABSOLUTE"; t.links.new(xa.outputs[0], ab.inputs[0])
    sc = t.nodes.new("ShaderNodeMath"); sc.operation = "MULTIPLY_ADD"; sc.inputs[1].default_value = 0.55; sc.inputs[2].default_value = 0.42
    t.links.new(ab.outputs[0], sc.inputs[0])
    df = t.nodes.new("ShaderNodeMath"); df.operation = "SUBTRACT"; t.links.new(sep.outputs["Y"], df.inputs[0]); t.links.new(sc.outputs[0], df.inputs[1])
    da = t.nodes.new("ShaderNodeMath"); da.operation = "ABSOLUTE"; t.links.new(df.outputs[0], da.inputs[0])
    band = t.nodes.new("ShaderNodeMapRange"); band.inputs["From Min"].default_value = 0.02; band.inputs["From Max"].default_value = 0.08
    band.inputs["To Min"].default_value = 1.0; band.inputs["To Max"].default_value = 0.0; t.links.new(da.outputs[0], band.inputs["Value"])
    nz = t.nodes.new("ShaderNodeTexNoise"); nz.inputs["Scale"].default_value = 7
    base = t.nodes.new("ShaderNodeValToRGB")
    base.color_ramp.elements[0].color = (0.03, 0.14, 0.06, 1); base.color_ramp.elements[1].color = (0.07, 0.27, 0.1, 1)
    t.links.new(nz.outputs["Fac"], base.inputs["Fac"])
    mix = t.nodes.new("ShaderNodeMix"); mix.data_type = "RGBA"; mix.inputs[7].default_value = (0.22, 0.4, 0.26, 1)
    mul = t.nodes.new("ShaderNodeMath"); mul.operation = "MULTIPLY"; mul.inputs[1].default_value = 0.55
    t.links.new(band.outputs["Result"], mul.inputs[0]); t.links.new(mul.outputs[0], mix.inputs["Factor"])
    t.links.new(base.outputs["Color"], mix.inputs[6]); t.links.new(mix.outputs[2], b.inputs["Base Color"])
    # Veins that glow faintly: the voronoi edges, lit.
    vor = t.nodes.new("ShaderNodeTexVoronoi"); vor.feature = "DISTANCE_TO_EDGE"; vor.inputs["Scale"].default_value = 14
    vein = t.nodes.new("ShaderNodeMapRange"); vein.inputs["From Min"].default_value = 0.0; vein.inputs["From Max"].default_value = 0.03
    vein.inputs["To Min"].default_value = 0.45; vein.inputs["To Max"].default_value = 0.0
    t.links.new(vor.outputs["Distance"], vein.inputs["Value"])
    glow = t.nodes.new("ShaderNodeMath"); glow.operation = "MULTIPLY_ADD"; glow.inputs[2].default_value = 0.0
    glow.inputs[1].default_value = 1.0
    t.links.new(vein.outputs["Result"], glow.inputs[0])
    b.inputs["Emission Color"].default_value = (0.3, 1.0, 0.7, 1)
    t.links.new(glow.outputs[0], b.inputs["Emission Strength"])
    wave = t.nodes.new("ShaderNodeTexWave"); wave.inputs["Scale"].default_value = 24; wave.inputs["Distortion"].default_value = 4
    vm = t.nodes.new("ShaderNodeMath"); vm.operation = "MULTIPLY_ADD"; vm.inputs[1].default_value = 0.6
    t.links.new(vor.outputs["Distance"], vm.inputs[0]); t.links.new(wave.outputs["Fac"], vm.inputs[2])
    bp = t.nodes.new("ShaderNodeBump"); bp.inputs["Strength"].default_value = 0.22
    t.links.new(vm.outputs[0], bp.inputs["Height"]); t.links.new(bp.outputs["Normal"], b.inputs["Normal"])
    trn = t.nodes.new("ShaderNodeBsdfTranslucent"); trn.inputs["Color"].default_value = (0.2, 0.55, 0.12, 1)
    ms = t.nodes.new("ShaderNodeMixShader"); ms.inputs["Fac"].default_value = 0.25
    t.links.new(b.outputs["BSDF"], ms.inputs[1]); t.links.new(trn.outputs["BSDF"], ms.inputs[2])
    t.links.new(ms.outputs[0], t.nodes["Material Output"].inputs["Surface"])
    return m

leaf_mat = leaf_material("leaflet")
coty_mat, _ = emitter("cotyledon", (0.16, 0.38, 0.12), (0.4, 1.0, 0.6), 0.35, **{"Subsurface Weight": 0.35})
floret_mat, fb = emitter("floret", (0.93, 0.95, 0.92), (0.8, 1.0, 0.95), 0.25, **{"Subsurface Weight": 0.5, "Subsurface Radius": (0.2, 0.18, 0.15), "Subsurface Scale": 0.01})
old_floret_mat, _ = emitter("old_floret", (0.62, 0.48, 0.42), (0.9, 0.6, 0.4), 0.15)

# ───────────── Shapes (as grow.py) ─────────────
def curve_object(name, splines, radius, material, end=1.0):
    """One curve object from poly splines [(points, radii)], drawn up to `end` (0-1) of its length."""
    c = bpy.data.curves.new(name, "CURVE"); c.dimensions = "3D"
    for pts, rads in splines:
        s = c.splines.new("POLY"); s.points.add(len(pts) - 1)
        for p, co, r in zip(s.points, pts, rads):
            p.co = (co.x, co.y, co.z, 1); p.radius = r
    c.bevel_depth = radius; c.bevel_resolution = 4; c.use_fill_caps = True
    c.bevel_factor_mapping_end = "SPLINE"; c.bevel_factor_end = max(0.0, min(1.0, end))
    ob = link(bpy.data.objects.new(name, c)); ob.data.materials.append(material)
    return ob

def leaflet_mesh(name, length, width, material=None, notch=True):
    rows, cols = 22, 12
    verts, faces = [], []
    for i in range(rows + 1):
        t = i / rows
        w = width * (t ** 0.5) * max(0.0, 1 - t ** 5) ** 0.45
        for j in range(cols + 1):
            u = j / cols * 2 - 1
            x = u * w
            y = t * length - (0.1 * length * (1 - abs(u)) ** 6 * t ** 10 if notch else 0)
            z = 0.12 * width * abs(u) - 0.05 * length * t * t
            verts.append((x, y, z))
    for i in range(rows):
        for j in range(cols):
            a = i * (cols + 1) + j
            faces.append((a, a + 1, a + cols + 2, a + cols + 1))
    me = bpy.data.meshes.new(name); me.from_pydata(verts, [], faces); me.update()
    ob = link(bpy.data.objects.new(name, me))
    ob.modifiers.new("smooth", "SUBSURF").levels = 1; ob.modifiers["smooth"].render_levels = 2
    ob.modifiers.new("thick", "SOLIDIFY").thickness = 0.003
    for p in ob.data.polygons:
        p.use_smooth = True
    ob.data.materials.append(material or leaf_mat)
    return ob

def stalk(name, pts, radius, material, end=1.0):
    return curve_object(name, [(pts, [1 - 0.3 * k / max(1, len(pts) - 1) for k in range(len(pts))])], radius, material, end)

def bent(base, top, sway, n=14):
    out = []
    for k in range(n):
        t = k / (n - 1)
        out.append(base.lerp(top, t) + sway * math.sin(math.pi * t))
    return out

def orient(d, normal):
    y = d.normalized()
    z = normal - y * normal.dot(y)
    if z.length < 1e-4:
        z = Vector((0, -1, 0)) - y * y.y
    z.normalize()
    return Matrix((y.cross(z), y, z)).transposed().to_euler()

def clover_leaf(name, base, height, size, grow, open_, count=3, yaw=0.0, tilt=Vector((0, -1.5, 1)), sway=Vector((0.02, 0, 0))):
    if grow <= 0.001:
        return None
    topp = base + Vector((sway.x * 0.3, sway.y * 0.3, height * grow))
    stalk(name + "_stalk", bent(base, topp, sway * grow), 0.0055, stem_mat)
    up = tilt.normalized()
    side = up.cross(Vector((0, 1, 0))).normalized() if abs(up.y) < 0.95 else Vector((1, 0, 0))
    fwd = side.cross(up).normalized()
    s = size * (0.25 + 0.75 * grow)
    centre = None
    for k in range(count):
        a = yaw + k * 2 * math.pi / count
        out = (side * math.cos(a) + fwd * math.sin(a)).normalized()
        opened = (out * math.cos(math.radians(8)) - up * math.sin(math.radians(8))).normalized()
        folded = (out * 0.18 + Vector((0, 0, 1))).normalized()
        d = folded.lerp(opened, open_).normalized()
        lf = leaflet_mesh(f"{name}_{k}", s, s * 0.68 * (0.55 + 0.45 * open_))
        lf.location = topp
        lf.rotation_euler = orient(d, (-out).lerp(up, open_))
        if k == count - 1:
            centre = topp + d * s * 0.55
    return topp, centre

def flower(name, at, t, base):
    tc = max(0.0, min(1.0, t))
    e = tc * tc * (3 - 2 * tc)
    radius = 0.07 * (0.5 + 0.5 * e)
    stalk(name + "_stalk", bent(base, at - Vector((0, 0, radius * 0.6)), Vector((0.03, 0.01, 0))), 0.0062, stem_mat)
    if t < 0.0:
        return
    if G < 0.86:
        fb.inputs["Base Color"].default_value = (0.42, 0.6, 0.34, 1)
    else:
        fb.inputs["Base Color"].default_value = tuple(g + (w - g) * e for g, w in zip((0.46, 0.62, 0.35), (0.93, 0.95, 0.92))) + (1,)
    for i in range(90):
        z = 1 - (i + 0.5) / 90 * 1.6
        if z < -0.6:
            continue
        r = math.sqrt(max(0.0, 1 - z * z)); a = i * 2.39996
        d = Vector((r * math.cos(a), r * math.sin(a), z)).normalized()
        bpy.ops.mesh.primitive_uv_sphere_add(segments=8, ring_count=6, radius=0.0115, location=at + d * radius * 0.75)
        f = bpy.context.object; f.name = name + "_floret"
        f.scale = (0.55, 0.55, 1.3 + 1.1 * e)
        shut = Vector((d.x * 0.25, d.y * 0.25, 1.0)).normalized()
        f.rotation_euler = shut.lerp(d, e).normalized().to_track_quat("Z", "Y").to_euler()
        f.data.materials.append(old_floret_mat if z < -0.35 and t > 0.8 else floret_mat)
        bpy.ops.object.shade_smooth()

beats = {}

# ───────────── The seed: an amber capsule that cracks ─────────────
swell = 1 + 0.18 * ramp(0.02, 0.1)
crack = ramp(0.04, 0.12)
for side in (-1, 1):
    bpy.ops.mesh.primitive_uv_sphere_add(segments=48, ring_count=24, radius=0.012, location=SEED)
    half = bpy.context.object; half.name = f"seed_half{side}"
    bm = bmesh.new(); bm.from_mesh(half.data)
    for v in [v for v in bm.verts if v.co.x * side < -0.0002]:
        bm.verts.remove(v)
    bm.to_mesh(half.data); bm.free()
    half.scale = (swell, 0.72 * swell, 0.82 * swell)
    half.rotation_euler = (0, math.radians(side * 26 * crack), math.radians(18))
    half.location = SEED + Vector((side * 0.004 * crack, 0, 0.002 * crack))
    half.data.materials.append(seed_mat); bpy.ops.object.shade_smooth()
    half.modifiers.new("shell", "SOLIDIFY").thickness = 0.0012
if crack > 0.05:
    bpy.ops.mesh.primitive_uv_sphere_add(segments=32, ring_count=16, radius=0.0095 * swell, location=SEED)
    kern = bpy.context.object; kern.scale = (1, 0.7, 0.8); kern.data.materials.append(kernel_mat); bpy.ops.object.shade_smooth()

# ───────────── Roots: the main root, and side roots stepping like circuit traces ─────────────
def root_path(start, length, heading, n, wiggle, gravity, seed):
    rnd = random.Random(seed)
    pts = [start.copy()]
    d = heading.normalized()
    step = length / (n - 1)
    for k in range(1, n):
        d = (d + Vector((rnd.uniform(-wiggle, wiggle), 0, 0)) + Vector((0, 0, -gravity))).normalized()
        d.y = 0
        d = d.normalized()
        p = pts[-1] + d * step
        p.y = PY + 0.0015 * math.sin(k * 0.9 + seed)
        pts.append(p)
    return pts

def circuit_path(start, length, side, seed):
    """A side root as a circuit trace: runs at 45° and straight down in turn, bending at nodes."""
    rnd = random.Random(seed)
    pts, bends = [start.copy()], []
    p = start.copy(); left = length
    diag = Vector((side, 0, -1)).normalized(); down = Vector((0, 0, -1)); flat = Vector((side, 0, -0.08)).normalized()
    kinds = [flat if rnd.random() < 0.35 else diag]
    while len(kinds) < 8:
        kinds.append(down if kinds[-1] is not down else (diag if rnd.random() < 0.75 else flat))
    for d in kinds:
        if left <= 0: break
        seg = min(left, rnd.uniform(0.018, 0.045))
        steps = max(2, int(seg / 0.003))
        for k in range(1, steps + 1):
            q = p + d * (seg * k / steps); q.y = PY
            pts.append(q)
        p = pts[-1].copy(); left -= seg
        bends.append((p.copy(), (length - left) / length))
    return pts, bends[:-1]

def at_fraction(pts, f):
    if f <= 0: return pts[0], (pts[1] - pts[0]).normalized()
    if f >= 1: return pts[-1], (pts[-1] - pts[-2]).normalized()
    # By length, so it matches the curve's own growth (bevel factor mapped to the spline's length).
    seglen = [(pts[i + 1] - pts[i]).length for i in range(len(pts) - 1)]
    total = sum(seglen); want = f * total; run = 0.0
    for i, s in enumerate(seglen):
        if run + s >= want:
            t = (want - run) / s if s else 0
            return pts[i].lerp(pts[i + 1], t), (pts[i + 1] - pts[i]).normalized()
        run += s
    return pts[-1], (pts[-1] - pts[-2]).normalized()

roots = []   # (points, radius, grown fraction, bends)
primary = root_path(SEED + Vector((0, 0, -0.011)), 0.4, Vector((0.05, 0, -1)), 60, 0.08, 0.03, 1)
p_grow = ramp(0.06, 0.44) if G < 0.44 else 1.0
roots.append((primary, 0.0032, p_grow, []))
rr = random.Random(31)
f, side = 0.08, 1
for i in range(14):
    f += rr.uniform(0.035, 0.085)
    if f > 0.9: break
    side = -side if rr.random() < 0.78 else side
    lr = random.Random(i)
    born = 0.06 + f * 0.38 + 0.02
    grown = max(0.0, min(1.0, (G - born) / lr.uniform(0.18, 0.28)))
    if grown <= 0: continue
    start, _ = at_fraction(primary, f)
    length = (0.17 - f * 0.1) * lr.uniform(0.5, 1.15)
    pts, bends = circuit_path(start, length, side, 10 + i)
    roots.append((pts, 0.0017, grown, bends))
    for j in range(lr.randint(0, 2) if f < 0.7 else 0):
        at = lr.uniform(0.3, 0.8)
        g2 = max(0.0, min(1.0, (grown - at) / 0.45))
        if g2 <= 0: continue
        s2, _ = at_fraction(pts, at)
        p2, b2 = circuit_path(s2, length * lr.uniform(0.25, 0.45), -side if lr.random() < 0.5 else side, 50 + i * 3 + j)
        roots.append((p2, 0.0009, g2, b2))

if G > 0.06:
    for k, (pts, rad, grown, bends) in enumerate(roots):
        curve_object(f"root{k}", [(pts, [1 - 0.5 * t / (len(pts) - 1) for t in range(len(pts))])], rad, root_mat, grown)
        tip, _ = at_fraction(pts, grown)
        bpy.ops.mesh.primitive_uv_sphere_add(segments=16, ring_count=8, radius=rad * 0.75, location=tip)
        cap = bpy.context.object; cap.data.materials.append(tip_mat); bpy.ops.object.shade_smooth()
        # Glowing nodes where a side root turns, once it has grown past them.
        for at, frac in bends:
            if frac <= grown:
                bpy.ops.mesh.primitive_uv_sphere_add(segments=12, ring_count=6, radius=rad * 1.6, location=at)
                nd = bpy.context.object; nd.data.materials.append(node_mat); bpy.ops.object.shade_smooth()
        # Light travelling down the root toward its tip.
        if grown > 0.2:
            for lap in (0.0, 0.5):
                q = ((G * 4.0 + k * 0.37 + lap) % 1.0) * grown
                at_p, _ = at_fraction(pts, q)
                bpy.ops.mesh.primitive_uv_sphere_add(segments=12, ring_count=6, radius=rad * 1.25, location=at_p)
                pl = bpy.context.object; pl.data.materials.append(pulse_mat); bpy.ops.object.shade_smooth()
    # Root hairs: fine glowing filaments just behind each growing tip.
    hairs = []
    rnd = random.Random(99)
    for pts, rad, grown, _ in roots:
        if rad < 0.0015 or grown <= 0.02: continue
        total = sum((pts[i + 1] - pts[i]).length for i in range(len(pts) - 1))
        tip_d = total * grown
        d = tip_d - 0.008
        while d > max(0.0, tip_d - 0.06):
            p, dirn = at_fraction(pts, d / total)
            for s in (-1, 1):
                n = Vector((-dirn.z, 0, dirn.x)) * s
                ln = rnd.uniform(0.004, 0.009) * (1 - (tip_d - d) / 0.08)
                q = p + n * (rad + ln) + Vector((0, rnd.uniform(-0.002, 0.001), 0)) + dirn * rnd.uniform(-0.001, 0.002)
                hairs.append(([p + n * rad * 0.8, q], [1.0, 0.6]))
            d -= 0.0018
    if hairs:
        curve_object("root_hairs", hairs, 0.0002, hair_mat)
    beats["roots"] = at_fraction(primary, p_grow)[0]

# ───────────── The shoot: hooked as it climbs, straightening once it's out of the gel ─────────────
shoot_len = 0.13 * ramp(0.12, 0.34)
if shoot_len > 0.002:
    hook = math.radians(150) * (1 - ramp(0.3, 0.4))
    base = SEED + Vector((0, 0, 0.01))
    straight = max(0.0, shoot_len - 0.03)
    pts = [base + Vector((0, 0, straight * k / 10)) for k in range(11)]
    arc = min(0.03, shoot_len)
    p = pts[-1].copy(); d = Vector((0, 0, 1))
    for k in range(1, 11):
        ang = hook * k / 10
        d = Vector((-math.sin(ang), 0, math.cos(ang)))
        p = p + d * (arc / 10)
        pts.append(p.copy())
    stalk("hypocotyl", pts, 0.0032, hypo_mat)
    shoot_top, shoot_dir = pts[-1], d
    beats["stem"] = pts[len(pts) // 2]
    open_c = ramp(0.32, 0.44)
    for side in (-1, 1):
        lf = leaflet_mesh(f"cotyledon{side}", 0.03 * (0.6 + 0.4 * open_c), 0.02, coty_mat, notch=False)
        lf.location = shoot_top
        closed = shoot_dir.normalized()
        opened = Vector((side * 0.85, -0.25, 0.5)).normalized()
        lf.rotation_euler = orient(closed.lerp(opened, open_c), Vector((-side * 0.6, -1, 0.4)).lerp(Vector((0, -0.7, 1)), open_c))
    # Bubbles freed as it breaks the gel's surface.
    burst = ramp(0.24, 0.34)
    if burst > 0:
        rnd = random.Random(5)
        for i in range(10):
            a = rnd.uniform(0, 2 * math.pi); r = rnd.uniform(0.006, 0.03)
            s = rnd.uniform(0.0015, 0.004)
            pos = Vector((PX + math.cos(a) * r, PY + math.sin(a) * r * 0.6, TOP - 0.004 + 0.02 * burst * rnd.uniform(0.2, 1.0)))
            bpy.ops.mesh.primitive_uv_sphere_add(segments=12, ring_count=6, radius=s * (1 - 0.5 * burst), location=pos)
            c = bpy.context.object; c.data.materials.append(bub_mat); bpy.ops.object.shade_smooth()

# ───────────── True leaves: the first, the four-leaf clover, two more ─────────────
crown = Vector((PX, PY + 0.03, TOP + 0.01))
first = clover_leaf("first", crown + Vector((-0.01, 0.01, 0)), 0.11, 0.045, ramp(0.38, 0.5), ramp(0.44, 0.56), yaw=0.3, sway=Vector((-0.02, 0.01, 0)))
lucky = clover_leaf("lucky", crown, 0.3, 0.17, ramp(0.48, 0.72), ramp(0.6, 0.8), count=4, yaw=0.78, tilt=Vector((0, -1.5, 1)), sway=Vector((0.03, -0.01, 0)))
clover_leaf("second", crown + Vector((0.05, 0.08, 0)), 0.22, 0.12, ramp(0.6, 0.78), ramp(0.68, 0.84), yaw=1.9, tilt=Vector((0.3, -0.8, 1)), sway=Vector((0.04, 0.02, 0)))
clover_leaf("third", crown + Vector((-0.07, 0.1, 0)), 0.17, 0.1, ramp(0.64, 0.82), ramp(0.72, 0.88), yaw=4.0, tilt=Vector((-0.4, -0.8, 1)), sway=Vector((-0.04, 0.02, 0)))
if lucky:
    beats["leaves"] = lucky[1]

# ───────────── The flower ─────────────
stalk_up = ramp(0.78, 0.9)
if stalk_up > 0:
    head = crown + Vector((0.15, 0.07, 0.04 + 0.36 * stalk_up))
    flower("bloom", head, ramp(0.86, 0.98) if G >= 0.86 else -1 if stalk_up < 0.5 else 0.0, crown + Vector((0.02, 0.04, 0)))
    beats["bloom"] = head + Vector((0, 0, 0.06))

# ───────────── Light: cool from above, a cyan rim, the site's amber low behind ─────────────
focus = Vector((PX, PY, 0.05))
def area(name, loc, energy, color, size, aim=focus):
    bpy.ops.object.light_add(type="AREA", location=loc)
    L = bpy.context.object; L.name = name; L.data.energy = energy; L.data.color = color; L.data.size = size
    L.rotation_euler = (aim - Vector(loc)).to_track_quat("-Z", "Y").to_euler()
    # Light the scene, never show up in it: not to the camera, and not mirrored in the glass.
    L.visible_glossy = False; L.visible_camera = False; L.visible_transmission = False; L.visible_volume_scatter = False
area("key", (PX - 1.2, -1.8, 1.5), 140, (0.85, 0.95, 1.0), 1.4)
area("rim", (PX + 1.5, 1.6, 0.9), 320, (0.3, 0.9, 1.0), 1.2)
area("amber", (PX - 1.7, 1.3, -0.1), 160, (1.0, 0.58, 0.22), 1.4)
area("fill", (PX + 0.3, -2.2, -0.2), 16, (0.5, 0.65, 0.75), 2.5)

for sx in (-1, 1):
    bpy.ops.mesh.primitive_plane_add(size=1, location=(PX + sx * 1.3, -2.6, -0.1), rotation=(math.radians(90), 0, math.radians(sx * 28)))
    st = bpy.context.object; st.name = "strip"; st.scale = (0.22, 2.4, 1)
    sm = bpy.data.materials.new("strip"); sm.use_nodes = True; sn = sm.node_tree; sn.nodes.remove(sn.nodes["Principled BSDF"])
    se = sn.nodes.new("ShaderNodeEmission"); se.inputs["Color"].default_value = (0.7, 0.95, 1.0, 1); se.inputs["Strength"].default_value = 14.0
    sn.links.new(se.outputs[0], sn.nodes["Material Output"].inputs["Surface"]); st.data.materials.append(sm)
    # Seen only in reflections: the glass's bright edges.
    st.visible_camera = False; st.visible_diffuse = False; st.visible_transmission = False; st.visible_volume_scatter = False

# A soft cyan light under the pod, filling the gel from below (it holds still).
bpy.ops.object.light_add(type="POINT", location=(PX, PY, -0.8))
under = bpy.context.object; under.name = "pod_light"; under.data.energy = 6; under.data.color = (0.35, 0.95, 0.9); under.data.shadow_soft_size = 0.2
under.visible_glossy = False; under.visible_transmission = False

# ───────────── Camera: level with the gel's surface ─────────────
bpy.ops.object.camera_add(location=(0.04, -2.75, 0.16))
cam = bpy.context.object; scene.camera = cam; cam.data.lens = 50
look = Vector((0.04, 0, 0.02))
cam.rotation_euler = (look - cam.location).to_track_quat("-Z", "Y").to_euler()
cam.data.dof.use_dof = True
cam.data.dof.focus_distance = abs(PY - cam.location.y)
cam.data.dof.aperture_fstop = 1.9

for o in scene.objects:
    if any(o.name.startswith(n) for n in OFF):
        o.hide_render = True
bpy.context.view_layer.update()
proj = {k: {"x": round(c.x * 100, 1), "y": round((1 - c.y) * 100, 1)} for k, c in ((k, world_to_camera_view(scene, cam, p)) for k, p in beats.items())}
print("BEATS " + json.dumps(proj))
scene.render.filepath = OUT
bpy.ops.render.render(write_still=True)
print("RENDERED " + OUT)
