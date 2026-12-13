"""Sprout2STEM hero scene, built procedurally in Blender (Cycles).

A young plant in dark soil, lit by a warm amber lamp from the upper left with a cool teal rim, a
little haze, shallow focus, and the plant on the right third so the left stays dark for text.

  blender --background --factory-startup --python sprout.py -- --out hero.png --width 3840 --samples 384 --stage 3
  blender --background --factory-startup --python sprout.py -- --out stage-1.png --frame card --aspect 1.3333 --width 1600 --stage 1

Frames: "hero" (wide, the plant on the right third, room for the headline on the left) or "card"
(the plant centred, the camera's distance matched to how tall it is at that stage).
Rendered on the GPU with Cycles (OptiX); about 20 seconds at 1280 wide on an RTX 4050.

Stages: 0 seed in soil, 1 sprout, 2 young plant, 3 plant with a bud (the hero).
Prints a JSON line "POINTS {...}" with where the roots, stem, leaves and bud land in the image
(percent from the top left), for the site's callouts.
"""
import bpy, bmesh, math, random, sys, json
from mathutils import Vector, Euler
from bpy_extras.object_utils import world_to_camera_view

argv = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []
def arg(name, default):
    return type(default)(argv[argv.index(name) + 1]) if name in argv else default
OUT = arg("--out", "hero.png")
WIDTH = arg("--width", 1920)
ASPECT = arg("--aspect", 16 / 9)
SAMPLES = arg("--samples", 192)
STAGE = arg("--stage", 3)
PLANT_X = arg("--plant-x", 0.0)   # where the plant stands (scene units, camera looks along +Y)
TRANSPARENT = arg("--transparent", 0)
FRAME = arg("--frame", "hero")
random.seed(7)

scene = bpy.context.scene
for o in list(bpy.data.objects):
    bpy.data.objects.remove(o, do_unlink=True)

# ───────────── Render ─────────────
scene.render.engine = "CYCLES"
prefs = bpy.context.preferences.addons["cycles"].preferences
prefs.compute_device_type = "OPTIX"
prefs.get_devices()
for d in prefs.devices:
    d.use = d.type == "OPTIX"
scene.cycles.device = "GPU"
scene.cycles.samples = SAMPLES
scene.cycles.use_adaptive_sampling = True
scene.cycles.use_denoising = True
scene.cycles.denoiser = "OPTIX"
scene.cycles.max_bounces = 8
scene.cycles.volume_bounces = 1
scene.render.resolution_x = WIDTH
scene.render.resolution_y = round(WIDTH / ASPECT)
scene.render.film_transparent = bool(TRANSPARENT)
scene.render.image_settings.file_format = "PNG"
scene.render.image_settings.color_mode = "RGBA" if TRANSPARENT else "RGB"
try:
    scene.view_settings.view_transform = "AgX"
    scene.view_settings.look = "AgX - Medium High Contrast"
except Exception:
    pass

def principled(name, **inputs):
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    b = m.node_tree.nodes.get("Principled BSDF")
    for k, v in inputs.items():
        if k in b.inputs:
            b.inputs[k].default_value = v
    return m, b

# ───────────── World: near-black teal ─────────────
world = bpy.data.worlds.new("night")
scene.world = world
world.use_nodes = True
wn = world.node_tree; bg = wn.nodes["Background"]
wtc = wn.nodes.new("ShaderNodeTexCoord"); wsep = wn.nodes.new("ShaderNodeSeparateXYZ")
inv = wn.nodes.new("ShaderNodeMath"); inv.operation = "SUBTRACT"; inv.inputs[0].default_value = 1.0
glow = wn.nodes.new("ShaderNodeMath"); glow.operation = "MULTIPLY"
wn.links.new(wtc.outputs["Window"], wsep.inputs[0]); wn.links.new(wsep.outputs["X"], inv.inputs[1])
wn.links.new(inv.outputs[0], glow.inputs[0]); wn.links.new(wsep.outputs["Y"], glow.inputs[1])
wr = wn.nodes.new("ShaderNodeValToRGB")
wr.color_ramp.elements[0].position = 0.15; wr.color_ramp.elements[0].color = (0.003, 0.011, 0.012, 1)
wr.color_ramp.elements[1].position = 0.95; wr.color_ramp.elements[1].color = (0.06, 0.03, 0.009, 1)
wn.links.new(glow.outputs[0], wr.inputs["Fac"]); wn.links.new(wr.outputs["Color"], bg.inputs["Color"])
bg.inputs["Strength"].default_value = 1.0

# ───────────── Soil ─────────────
bpy.ops.mesh.primitive_grid_add(x_subdivisions=900, y_subdivisions=900, size=7, location=(PLANT_X, 1.4, 0))
soil = bpy.context.object
soil.name = "soil"
bpy.ops.mesh.primitive_grid_add(x_subdivisions=200, y_subdivisions=200, size=60, location=(0, 20, -0.012))
far_soil = bpy.context.object; far_soil.name = "far_soil"
tex = bpy.data.textures.new("soil_clouds", "CLOUDS")
tex.noise_scale = 0.35
disp = soil.modifiers.new("lumps", "DISPLACE")
disp.texture = tex
disp.strength = 0.06
fine = bpy.data.textures.new("soil_fine", "CLOUDS"); fine.noise_scale = 0.04; fine.noise_depth = 2
disp2 = soil.modifiers.new("crumbly", "DISPLACE"); disp2.texture = fine; disp2.strength = 0.018
# A gentle mound where the plant stands.
bm = bmesh.new(); bm.from_mesh(soil.data)
for v in bm.verts:
    wx, wy = v.co.x + PLANT_X, v.co.y + 1.4
    r = math.hypot(wx - PLANT_X, wy)
    v.co.z += 0.09 * math.exp(-(r / 0.55) ** 2)
bm.to_mesh(soil.data); bm.free()
bpy.ops.object.shade_smooth()
soil_mat, sb = principled("soil", **{"Base Color": (0.028, 0.02, 0.014, 1), "Roughness": 0.96})
nt = soil_mat.node_tree
noise = nt.nodes.new("ShaderNodeTexNoise"); noise.inputs["Scale"].default_value = 90; noise.inputs["Detail"].default_value = 12
vor = nt.nodes.new("ShaderNodeTexVoronoi"); vor.inputs["Scale"].default_value = 420
mix = nt.nodes.new("ShaderNodeMath"); mix.operation = "ADD"
nt.links.new(noise.outputs["Fac"], mix.inputs[0]); nt.links.new(vor.outputs["Distance"], mix.inputs[1])
bump = nt.nodes.new("ShaderNodeBump"); bump.inputs["Strength"].default_value = 0.5; bump.inputs["Distance"].default_value = 0.01
nt.links.new(mix.outputs[0], bump.inputs["Height"]); nt.links.new(bump.outputs["Normal"], sb.inputs["Normal"])
ramp = nt.nodes.new("ShaderNodeValToRGB")
ramp.color_ramp.elements[0].color = (0.012, 0.009, 0.007, 1)
ramp.color_ramp.elements[1].color = (0.06, 0.043, 0.03, 1)
nt.links.new(noise.outputs["Fac"], ramp.inputs["Fac"]); nt.links.new(ramp.outputs["Color"], sb.inputs["Base Color"])
soil.data.materials.append(soil_mat)
far_soil.data.materials.append(soil_mat)
fd = far_soil.modifiers.new("lumps", "DISPLACE"); fd.texture = tex; fd.strength = 0.06
bpy.context.view_layer.objects.active = far_soil; bpy.ops.object.shade_smooth()

# Pebbles and crumbs around the plant.
pebble_mat, _ = principled("pebble", **{"Base Color": (0.06, 0.055, 0.05, 1), "Roughness": 0.7})
for i in range(70):
    a = random.uniform(0, 2 * math.pi); r = random.uniform(0.12, 1.4) ** 1.3
    x, y = PLANT_X + r * math.cos(a), r * math.sin(a) * 0.8
    s = random.uniform(0.012, 0.045)
    bpy.ops.mesh.primitive_ico_sphere_add(subdivisions=2, radius=s, location=(x, y, 0.06 * math.exp(-(math.hypot(x - PLANT_X, y) / 0.55) ** 2) + s * 0.3))
    p = bpy.context.object
    p.scale = (1, random.uniform(0.6, 1.0), random.uniform(0.45, 0.8))
    p.rotation_euler = Euler((random.random() * 3, random.random() * 3, random.random() * 3))
    p.data.materials.append(pebble_mat)
    bpy.ops.object.shade_smooth()

crumb_mat, _ = principled("crumb", **{"Base Color": (0.02, 0.015, 0.011, 1), "Roughness": 0.9})
bpy.ops.mesh.primitive_ico_sphere_add(subdivisions=1, radius=1)
crumb_src = bpy.context.object; crumb_src.data.materials.append(crumb_mat)
for i in range(520):
    a = random.uniform(0, 2 * math.pi); r = random.uniform(0.04, 1.6) ** 1.5
    x, y = PLANT_X + r * math.cos(a), r * math.sin(a) * 0.8
    c = crumb_src.copy(); c.data = crumb_src.data; scene.collection.objects.link(c)
    s = random.uniform(0.004, 0.016)
    c.scale = (s, s * random.uniform(0.6, 1), s * random.uniform(0.4, 0.8))
    c.location = (x, y, 0.09 * math.exp(-(math.hypot(x - PLANT_X, y) / 0.55) ** 2) + s * 0.2)
    c.rotation_euler = Euler((random.random() * 3, random.random() * 3, random.random() * 3))
bpy.data.objects.remove(crumb_src, do_unlink=True)

# ───────────── Plant ─────────────
STEM_H = {0: 0.0, 1: 0.32, 2: 0.85, 3: 1.55}[STAGE]
leaf_mat, lb = principled("leaf", **{"Base Color": (0.06, 0.24, 0.09, 1), "Roughness": 0.55, "Subsurface Weight": 0.35,
                                     "Subsurface Radius": (0.02, 0.06, 0.01), "Subsurface Scale": 0.05, "Coat Weight": 0.06, "Coat Roughness": 0.35})
lt = leaf_mat.node_tree
# Veins: a soft wave pattern along the leaf, as colour and a little bump.
wave = lt.nodes.new("ShaderNodeTexWave"); wave.wave_type = "BANDS"; wave.inputs["Scale"].default_value = 26; wave.inputs["Distortion"].default_value = 4
lramp = lt.nodes.new("ShaderNodeValToRGB")
lramp.color_ramp.elements[0].color = (0.03, 0.12, 0.045, 1); lramp.color_ramp.elements[1].color = (0.075, 0.25, 0.085, 1)
lnoise = lt.nodes.new("ShaderNodeTexNoise"); lnoise.inputs["Scale"].default_value = 9; lnoise.inputs["Detail"].default_value = 6
lmix = lt.nodes.new("ShaderNodeMix"); lmix.data_type = "RGBA"; lmix.blend_type = "OVERLAY"; lmix.inputs["Factor"].default_value = 0.45
lt.links.new(wave.outputs["Fac"], lramp.inputs["Fac"])
lt.links.new(lramp.outputs["Color"], lmix.inputs[6]); lt.links.new(lnoise.outputs["Color"], lmix.inputs[7])
lt.links.new(lmix.outputs[2], lb.inputs["Base Color"])
lbump = lt.nodes.new("ShaderNodeBump"); lbump.inputs["Strength"].default_value = 0.22
lt.links.new(wave.outputs["Fac"], lbump.inputs["Height"]); lt.links.new(lbump.outputs["Normal"], lb.inputs["Normal"])
# Light through the leaf from behind (translucency), mixed in.
out = lt.nodes["Material Output"]
trans = lt.nodes.new("ShaderNodeBsdfTranslucent"); trans.inputs["Color"].default_value = (0.25, 0.55, 0.08, 1)
mixs = lt.nodes.new("ShaderNodeMixShader"); mixs.inputs["Fac"].default_value = 0.28
lt.links.new(lb.outputs["BSDF"], mixs.inputs[1]); lt.links.new(trans.outputs["BSDF"], mixs.inputs[2]); lt.links.new(mixs.outputs[0], out.inputs["Surface"])

stem_mat, _ = principled("stem", **{"Base Color": (0.1, 0.3, 0.09, 1), "Roughness": 0.38, "Subsurface Weight": 0.4,
                                    "Subsurface Radius": (0.02, 0.06, 0.01), "Subsurface Scale": 0.03})
bud_mat, _ = principled("bud", **{"Base Color": (0.95, 0.55, 0.12, 1), "Roughness": 0.35, "Subsurface Weight": 0.5,
                                  "Subsurface Radius": (0.08, 0.04, 0.01), "Subsurface Scale": 0.06, "Coat Weight": 0.3})
seed_mat, _ = principled("seed", **{"Base Color": (0.32, 0.22, 0.11, 1), "Roughness": 0.5, "Coat Weight": 0.4})

def stem_point(t):
    """A gentle S along the stem, t from 0 (soil) to 1 (top)."""
    return Vector((PLANT_X + 0.07 * math.sin(t * 2.4) - 0.05 * t * t, 0.05 * math.sin(t * 3.1 + 0.4), 0.07 + t * STEM_H))

def leaf_mesh(name, length, width):
    rows, cols = 26, 10
    verts, faces = [], []
    for i in range(rows + 1):
        t = i / rows
        w = width * (math.sin(math.pi * t) ** 0.75) * (1 - 0.25 * t)
        for j in range(cols + 1):
            u = j / cols * 2 - 1
            x = u * w
            z = 0.55 * (x * x) / max(width, 1e-3) - 0.18 * length * t * t  # cupped, tip curling down
            z -= 0.12 * width * max(0.0, 1 - abs(u) * 4) * math.sin(math.pi * t)  # the midrib, a soft crease
            z += 0.012 * width * math.sin(t * 22) * abs(u) ** 3            # a slightly wavy edge
            verts.append((x, t * length, z))
    for i in range(rows):
        for j in range(cols):
            a = i * (cols + 1) + j
            faces.append((a, a + 1, a + cols + 2, a + cols + 1))
    me = bpy.data.meshes.new(name); me.from_pydata(verts, [], faces); me.update()
    ob = bpy.data.objects.new(name, me); scene.collection.objects.link(ob)
    sub = ob.modifiers.new("smooth", "SUBSURF"); sub.levels = 2; sub.render_levels = 2
    sol = ob.modifiers.new("thick", "SOLIDIFY"); sol.thickness = 0.006
    for p in ob.data.polygons:
        p.use_smooth = True
    ob.data.materials.append(leaf_mat)
    return ob

points = {}
if STAGE == 0:
    bpy.ops.mesh.primitive_uv_sphere_add(segments=64, ring_count=32, radius=0.05, location=(PLANT_X, 0, 0.105))
    seed = bpy.context.object; seed.scale = (1, 0.66, 0.52); seed.rotation_euler = (0.25, 0.15, 0.7)
    bpy.ops.object.shade_smooth()
    st = seed_mat.node_tree; sbsdf = st.nodes["Principled BSDF"]
    sbsdf.inputs["Roughness"].default_value = 0.62
    if "Coat Weight" in sbsdf.inputs: sbsdf.inputs["Coat Weight"].default_value = 0.08
    sn = st.nodes.new("ShaderNodeTexNoise"); sn.inputs["Scale"].default_value = 60; sn.inputs["Detail"].default_value = 8
    sr = st.nodes.new("ShaderNodeValToRGB")
    sr.color_ramp.elements[0].position = 0.45; sr.color_ramp.elements[0].color = (0.16, 0.09, 0.04, 1)
    sr.color_ramp.elements[1].position = 0.6; sr.color_ramp.elements[1].color = (0.42, 0.28, 0.14, 1)
    st.links.new(sn.outputs["Fac"], sr.inputs["Fac"]); st.links.new(sr.outputs["Color"], sbsdf.inputs["Base Color"])
    seed.data.materials.append(seed_mat)
    root = bpy.data.curves.new("radicle", "CURVE"); root.dimensions = "3D"
    rs = root.splines.new("BEZIER"); rs.bezier_points.add(2)
    for bp, co, rad in zip(rs.bezier_points, [(0.035, 0.0, 0.11), (0.07, -0.01, 0.085), (0.075, 0.0, 0.05)], [1.0, 0.8, 0.45]):
        bp.co = Vector((PLANT_X + co[0], co[1], co[2])); bp.handle_left_type = bp.handle_right_type = "AUTO"; bp.radius = rad
    root.bevel_depth = 0.0055; root.bevel_resolution = 6
    radicle = bpy.data.objects.new("radicle", root); scene.collection.objects.link(radicle)
    rm, _ = principled("radicle", **{"Base Color": (0.75, 0.68, 0.5, 1), "Roughness": 0.45, "Subsurface Weight": 0.5,
                                    "Subsurface Radius": (0.03, 0.02, 0.01), "Subsurface Scale": 0.01})
    radicle.data.materials.append(rm)
    points = {"roots": stem_point(0)}
else:
    curve = bpy.data.curves.new("stem", "CURVE"); curve.dimensions = "3D"
    spline = curve.splines.new("BEZIER"); n = 6; spline.bezier_points.add(n - 1)
    for i, bp in enumerate(spline.bezier_points):
        t = i / (n - 1)
        bp.co = stem_point(t); bp.handle_left_type = bp.handle_right_type = "AUTO"
        bp.radius = 1.0 - 0.45 * t
    curve.bevel_depth = 0.012 + 0.003 * STAGE; curve.bevel_resolution = 8
    stem = bpy.data.objects.new("stem", curve); scene.collection.objects.link(stem)
    stem.data.materials.append(stem_mat)
    # Leaves, alternating up the stem, tilted up, bigger lower down.
    leaf_specs = {1: [(0.92, 0, 0.16, 0.07), (0.92, math.pi, 0.16, 0.07)],
                  2: [(0.45, 0.4, 0.34, 0.13), (0.62, math.pi + 0.5, 0.32, 0.12), (0.92, 1.2, 0.22, 0.09)],
                  3: [(0.3, -0.25, 0.56, 0.2), (0.46, math.pi + 0.3, 0.52, 0.19), (0.66, 1.0, 0.4, 0.15), (0.8, math.pi + 1.9, 0.32, 0.12)]}[STAGE]
    for k, (t, yaw, length, width) in enumerate(leaf_specs):
        base = stem_point(t)
        lf = leaf_mesh(f"leaf{k}", length, width)
        d = Vector((0, 0, 1))
        elev = math.radians(38 - 5 * k)
        d = Vector((math.cos(yaw) * math.cos(elev), math.sin(yaw) * math.cos(elev), math.sin(elev)))
        lf.location = base + Vector((math.cos(yaw), math.sin(yaw), 0)) * 0.012
        lf.rotation_euler = d.to_track_quat("Y", "Z").to_euler()
        if k == 0 or STAGE == 1:
            points.setdefault("leaves", base + d * (length * 0.5))
    points["roots"] = stem_point(0)
    points["stem"] = stem_point(0.2)
    if STAGE == 3:
        top = stem_point(1.0)
        bpy.ops.mesh.primitive_uv_sphere_add(segments=64, ring_count=32, radius=0.068, location=top + Vector((0, 0, 0.09)))
        bud = bpy.context.object; bpy.ops.object.shade_smooth()
        bm = bmesh.new(); bm.from_mesh(bud.data)
        for v in bm.verts:
            h = min(1.0, max(0.0, (v.co.z / 0.068 + 1) / 2))  # 0 at the bottom, 1 at the top
            ang = math.atan2(v.co.y, v.co.x)
            taper = (1 - 0.82 * h ** 1.6) * (1 + 0.07 * math.cos(5 * ang))   # teardrop with five petal ridges
            v.co.x *= taper; v.co.y *= taper; v.co.z *= 1.75
        bm.to_mesh(bud.data); bm.free()
        bt = bud_mat.node_tree; bb = bt.nodes["Principled BSDF"]
        gc = bt.nodes.new("ShaderNodeTexCoord"); sep = bt.nodes.new("ShaderNodeSeparateXYZ")
        br = bt.nodes.new("ShaderNodeValToRGB")
        br.color_ramp.elements[0].position = 0.35; br.color_ramp.elements[0].color = (0.12, 0.3, 0.08, 1)
        br.color_ramp.elements[1].position = 0.75; br.color_ramp.elements[1].color = (0.95, 0.52, 0.1, 1)
        bt.links.new(gc.outputs["Generated"], sep.inputs[0]); bt.links.new(sep.outputs["Z"], br.inputs["Fac"]); bt.links.new(br.outputs["Color"], bb.inputs["Base Color"])
        bud.data.materials.append(bud_mat)
        for s in range(5):  # sepals hugging the bud
            sp = leaf_mesh(f"sepal{s}", 0.1, 0.035)
            a = s * 2 * math.pi / 5
            d2 = Vector((math.cos(a) * 0.35, math.sin(a) * 0.35, 0.94)).normalized()
            sp.location = top + Vector((math.cos(a), math.sin(a), 0)) * 0.012
            sp.rotation_euler = d2.to_track_quat("Y", "Z").to_euler()
        points["bud"] = top + Vector((0, 0, 0.17))

# ───────────── Light ─────────────
def area(name, loc, target, energy, color, size):
    bpy.ops.object.light_add(type="AREA", location=loc)
    L = bpy.context.object; L.name = name
    L.data.energy = energy; L.data.color = color; L.data.size = size
    L.rotation_euler = (Vector(target) - Vector(loc)).to_track_quat("-Z", "Y").to_euler()
    return L
focus = Vector((PLANT_X, 0, 0.75))
area("key_amber", (PLANT_X - 3.2, -2.2, 3.6), focus, 520, (1.0, 0.6, 0.27), 1.0)
area("rim_teal", (PLANT_X + 2.6, 2.4, 2.2), focus, 260, (0.35, 0.8, 0.85), 1.2)
area("fill", (PLANT_X + 0.5, -4.5, 1.2), focus, 8, (0.6, 0.8, 0.8), 3.0)
bpy.ops.object.light_add(type="SPOT", location=(PLANT_X - 3.6, -1.2, 5.2))
spot = bpy.context.object; spot.data.energy = 1800; spot.data.color = (1.0, 0.66, 0.32)
spot.data.spot_size = math.radians(26); spot.data.spot_blend = 0.6; spot.data.shadow_soft_size = 0.25
spot.rotation_euler = (focus - spot.location).to_track_quat("-Z", "Y").to_euler()

# Haze: a faint volume, so the lamp shows as a beam.
bpy.ops.mesh.primitive_cube_add(size=1, location=(PLANT_X - 0.5, 1.0, 2.6))
haze = bpy.context.object; haze.scale = (12, 10, 5.2)
hm = bpy.data.materials.new("haze"); hm.use_nodes = True
hn = hm.node_tree; hn.nodes.remove(hn.nodes["Principled BSDF"])
vol = hn.nodes.new("ShaderNodeVolumePrincipled"); vol.inputs["Density"].default_value = 0.0035
vol.inputs["Color"].default_value = (0.75, 0.85, 0.85, 1)
hn.links.new(vol.outputs[0], hn.nodes["Material Output"].inputs["Volume"])
haze.data.materials.append(hm)

# Out-of-focus specks behind the plant, warm and teal, for depth.
for i in range(16):
    # Mostly behind and right of the plant: the left of the frame stays calm for the headline.
    x = PLANT_X + (random.uniform(-0.6, 3.2) if random.random() < 0.8 else random.uniform(-3.0, -0.6)); y = random.uniform(2.0, 6.5); z = random.uniform(0.5, 3.0)
    bpy.ops.mesh.primitive_uv_sphere_add(radius=random.uniform(0.02, 0.045), location=(x, y, z))
    sp = bpy.context.object
    em = bpy.data.materials.new(f"speck{i}"); em.use_nodes = True
    e = em.node_tree.nodes["Principled BSDF"]
    warm = random.random() < 0.6
    e.inputs["Emission Color"].default_value = (1.0, 0.62, 0.25, 1) if warm else (0.4, 0.85, 0.8, 1)
    e.inputs["Emission Strength"].default_value = random.uniform(0.6, 2.4) * (0.45 if x < PLANT_X - 0.6 else 1.0)
    sp.data.materials.append(em)

# ───────────── Camera ─────────────
if FRAME == "card":
    # The whole plant at this stage fills about three quarters of the frame's height.
    tall = {0: 0.2, 1: 0.55, 2: 1.15, 3: 1.85}[STAGE]
    dist = tall * 2.6
    mid = Vector((PLANT_X, 0, 0.1)) if STAGE == 0 else Vector((PLANT_X, 0, 0.04 + tall * 0.48))
    bpy.ops.object.camera_add(location=(PLANT_X, -dist, mid.z + tall * 0.12))
    cam = bpy.context.object; scene.camera = cam
    cam.data.lens = 50
    cam.rotation_euler = (mid - cam.location).to_track_quat("-Z", "Y").to_euler()
    cam.data.dof.use_dof = True
    cam.data.dof.focus_distance = (mid - cam.location).length
    cam.data.dof.aperture_fstop = 0.6 * 5.4 / dist
else:
    bpy.ops.object.camera_add(location=(PLANT_X - 0.62, -5.4, 1.0))
    cam = bpy.context.object; scene.camera = cam
    cam.data.lens = 50
    look = Vector((PLANT_X - 0.62, 0, 0.92))  # straight ahead, left of the plant: it sits on the right third
    cam.rotation_euler = (look - cam.location).to_track_quat("-Z", "Y").to_euler()
    cam.data.dof.use_dof = True
    cam.data.dof.focus_distance = (Vector((PLANT_X, 0, 0.8)) - cam.location).length
    cam.data.dof.aperture_fstop = 0.6

bpy.context.view_layer.update()
proj = {}
for k, p in points.items():
    c = world_to_camera_view(scene, cam, p)
    proj[k] = {"x": round(c.x * 100, 1), "y": round((1 - c.y) * 100, 1)}
print("POINTS " + json.dumps(proj))

scene.render.filepath = OUT
bpy.ops.render.render(write_still=True)
print("RENDERED " + OUT)
