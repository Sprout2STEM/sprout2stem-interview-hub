"""Sprout2STEM "Watch it grow": a white clover growing from a seed, seen through the glass side of a
soil cut-away (like an ant farm), in the hero's golden-hour look. One number drives the whole growth:

  blender --background --factory-startup --python grow.py -- --out grow-040.png --width 2560 --samples 128 --grow 0.48
  blender --background --factory-startup --python grow.py -- --out grow-8k.png --width 7680 --samples 256 --grow 1

--grow 0 a seed in the soil · 0.03-0.12 it swells, its coat cracks · 0.06-0.45 the root reaches down
and branches, root hairs in a band behind each tip · 0.12-0.34 the hooked shoot climbs, breaks the
surface and straightens · 0.32-0.44 the seed leaves open · 0.40-0.85 the true leaves unfold, the
four-leaf clover in front · 0.78-1 the flower stalk rises and the white clover flower blooms.

Prints "BEATS {...}": where the root tip, shoot, leaves and flower are in the frame (percent), for the
captions on the website. Each frame is its own run; the layout is fixed (seeded), only the growth moves.
"""
import bpy, bmesh, math, random, sys, json
from mathutils import Vector, Euler, Matrix
from bpy_extras.object_utils import world_to_camera_view

argv = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []
def arg(name, default):
    return type(default)(argv[argv.index(name) + 1]) if name in argv else default
OUT = arg("--out", "grow.png")
WIDTH = arg("--width", 1280)
SAMPLES = arg("--samples", 96)
G = max(0.0, min(1.0, arg("--grow", 1.0)))
OFF = set(arg("--off", "").split(",")) - {""}   # for finding what causes what: --off world,glass,Sun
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
scene.view_settings.exposure = 0.15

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

# ───────────── Sky: the hero's golden hour ─────────────
TOP, HORIZON, SUN = (0.05, 0.05, 0.08), (0.62, 0.33, 0.11), (1.0, 0.6, 0.26)
world = bpy.data.worlds.new("sky"); scene.world = world; world.use_nodes = True
wn = world.node_tree; bg = wn.nodes["Background"]
wtc = wn.nodes.new("ShaderNodeTexCoord"); wsep = wn.nodes.new("ShaderNodeSeparateXYZ")
wn.links.new(wtc.outputs["Window"], wsep.inputs[0])
wr = wn.nodes.new("ShaderNodeValToRGB")
wr.color_ramp.elements[0].position = 0.5; wr.color_ramp.elements[0].color = (*HORIZON, 1)
wr.color_ramp.elements[1].position = 1.0; wr.color_ramp.elements[1].color = (*TOP, 1)
wn.links.new(wsep.outputs["Y"], wr.inputs["Fac"]); wn.links.new(wr.outputs["Color"], bg.inputs["Color"])

# ───────────── Where things are ─────────────
PX = 0.15            # the plant, a little right of centre (captions sit on the left)
YR = -0.110          # the plane roots grow in, against the glass
FACE = -0.096        # the cut face of the soil
GLASS = -0.122       # the glass
SEED = Vector((PX, YR, -0.075))

# ───────────── Soil: the cut face, the surface, the distance ─────────────
def soil_material(name, face):
    m, b = principled(name, **{"Base Color": (0.03, 0.022, 0.015, 1), "Roughness": 0.92})
    t = m.node_tree
    # World position, so the texture isn't stretched by the planes' scaling.
    geo = t.nodes.new("ShaderNodeNewGeometry"); sep = t.nodes.new("ShaderNodeSeparateXYZ")
    t.links.new(geo.outputs["Position"], sep.inputs[0])
    nz = t.nodes.new("ShaderNodeTexNoise"); nz.inputs["Scale"].default_value = 60; nz.inputs["Detail"].default_value = 14
    t.links.new(geo.outputs["Position"], nz.inputs["Vector"])
    vor = t.nodes.new("ShaderNodeTexVoronoi"); vor.inputs["Scale"].default_value = 380
    t.links.new(geo.outputs["Position"], vor.inputs["Vector"])
    # Layers down the cut face: dark crumbly topsoil, brown subsoil, paler sandy clay deeper down.
    strata = t.nodes.new("ShaderNodeValToRGB")
    cr = strata.color_ramp
    cr.elements[0].position = 0.0; cr.elements[0].color = (0.17, 0.11, 0.065, 1)
    cr.elements[1].position = 0.5; cr.elements[1].color = (0.1, 0.064, 0.038, 1)
    e = cr.elements.new(0.82); e.color = (0.058, 0.039, 0.025, 1)
    e = cr.elements.new(1.0); e.color = (0.04, 0.028, 0.018, 1)
    depth = t.nodes.new("ShaderNodeMapRange")
    depth.inputs["From Min"].default_value = -0.62; depth.inputs["From Max"].default_value = 0.0
    wobble = t.nodes.new("ShaderNodeMath"); wobble.operation = "MULTIPLY_ADD"; wobble.inputs[1].default_value = 0.08
    t.links.new(nz.outputs["Fac"], wobble.inputs[0]); t.links.new(sep.outputs["Z"], wobble.inputs[2])
    t.links.new(wobble.outputs[0], depth.inputs["Value"]); t.links.new(depth.outputs["Result"], strata.inputs["Fac"])
    mott = t.nodes.new("ShaderNodeMix"); mott.data_type = "RGBA"; mott.blend_type = "MULTIPLY"; mott.inputs["Factor"].default_value = 0.55
    grain = t.nodes.new("ShaderNodeValToRGB"); grain.color_ramp.elements[0].color = (0.55, 0.55, 0.55, 1); grain.color_ramp.elements[1].color = (1.25, 1.2, 1.15, 1)
    t.links.new(vor.outputs["Distance"], grain.inputs["Fac"])
    t.links.new(strata.outputs["Color"] if face else strata.outputs["Color"], mott.inputs[6]); t.links.new(grain.outputs["Color"], mott.inputs[7])
    t.links.new(mott.outputs[2], b.inputs["Base Color"])
    add = t.nodes.new("ShaderNodeMath"); add.operation = "ADD"
    t.links.new(nz.outputs["Fac"], add.inputs[0]); t.links.new(vor.outputs["Distance"], add.inputs[1])
    bump = t.nodes.new("ShaderNodeBump"); bump.inputs["Strength"].default_value = 0.6; bump.inputs["Distance"].default_value = 0.006
    t.links.new(add.outputs[0], bump.inputs["Height"]); t.links.new(bump.outputs["Normal"], b.inputs["Normal"])
    if not face:
        strata.color_ramp.elements[0].color = (0.03, 0.022, 0.015, 1); strata.color_ramp.elements[1].color = (0.045, 0.032, 0.021, 1)
    return m

bpy.ops.mesh.primitive_grid_add(x_subdivisions=700, y_subdivisions=160, size=1, location=(0, FACE, -0.3))
face = bpy.context.object; face.name = "soil_face"; face.scale = (3.4, 0.64, 1); face.rotation_euler = (math.radians(90), 0, 0)
lumps = bpy.data.textures.new("face_lumps", "CLOUDS"); lumps.noise_scale = 0.03; lumps.noise_depth = 3
dm = face.modifiers.new("lumps", "DISPLACE"); dm.texture = lumps; dm.strength = 0.005; dm.direction = "Z"
face.data.materials.append(soil_material("soil_face", True))
bpy.ops.object.shade_smooth()

bpy.ops.mesh.primitive_grid_add(x_subdivisions=600, y_subdivisions=500, size=1, location=(0, FACE + 1.6, 0))
top = bpy.context.object; top.name = "soil_top"; top.scale = (4.0, 3.2, 1)
tl = bpy.data.textures.new("top_lumps", "CLOUDS"); tl.noise_scale = 0.08
tm = top.modifiers.new("lumps", "DISPLACE"); tm.texture = tl; tm.strength = 0.012
top_mat = soil_material("soil_top", False); top.data.materials.append(top_mat)
bpy.ops.object.shade_smooth()
bpy.ops.mesh.primitive_grid_add(x_subdivisions=120, y_subdivisions=120, size=80, location=(0, 43, -0.01))
far = bpy.context.object; far.name = "far_soil"; far.data.materials.append(top_mat)

# Stones half-buried in the cut face, and old dark roots of other plants: the detail of real soil.
stone_mat, _ = principled("stone", **{"Base Color": (0.09, 0.08, 0.07, 1), "Roughness": 0.55})
quartz_mat, _ = principled("quartz", **{"Base Color": (0.5, 0.46, 0.4, 1), "Roughness": 0.3, "Coat Weight": 0.3})
for i in range(70):
    x = random.uniform(-1.0, 1.05); z = -random.uniform(0.015, 0.6) ** 1.1
    if abs(x - PX) < 0.05 and z > -0.47: continue  # keep the root's path clear
    s = random.uniform(0.003, 0.018) * (1.4 if z < -0.3 else 1)
    bpy.ops.mesh.primitive_ico_sphere_add(subdivisions=3, radius=s, location=(x, FACE - s * 0.25, z))
    p = bpy.context.object; p.scale = (1, random.uniform(0.5, 0.8), random.uniform(0.55, 0.9))
    p.rotation_euler = Euler((random.random() * 3, random.random() * 3, random.random() * 3))
    p.data.materials.append(quartz_mat if random.random() < 0.18 else stone_mat); bpy.ops.object.shade_smooth()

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

old_root_mat, _ = principled("old_root", **{"Base Color": (0.06, 0.04, 0.025, 1), "Roughness": 0.7})
olds = []
for i in range(14):
    x0 = random.uniform(-1.0, 1.0)
    if abs(x0 - PX) < 0.25: x0 += 0.5 * (1 if x0 > PX else -1)
    pts, rads, z, x = [], [], -random.uniform(0.0, 0.1), x0
    for k in range(30):
        pts.append(Vector((x, FACE - 0.0012, z))); rads.append(1 - k / 34)
        x += random.uniform(-0.012, 0.012); z -= random.uniform(0.006, 0.016)
    olds.append((pts, rads))
curve_object("old_roots", olds, 0.0012, old_root_mat)

# ───────────── The glass, its rim, and condensation ─────────────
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
glass_mat, gb = principled("glass", **{"Base Color": (0.93, 0.97, 0.95, 1), "Roughness": 0.015, "IOR": 1.47, "Transmission Weight": 1.0})
see_through(glass_mat)
bpy.ops.mesh.primitive_cube_add(size=1, location=(0, GLASS, -0.3))
glass = bpy.context.object; glass.name = "glass"; glass.scale = (3.4, 0.005, 0.62); glass.data.materials.append(glass_mat)
rim_mat, _ = principled("rim", **{"Base Color": (0.32, 0.22, 0.12, 1), "Metallic": 1.0, "Roughness": 0.32})
bpy.ops.mesh.primitive_cylinder_add(radius=0.0045, depth=3.4, location=(0, GLASS, 0.012), rotation=(0, math.radians(90), 0))
bpy.context.object.data.materials.append(rim_mat)
water_mat, _ = principled("water", **{"Base Color": (1, 1, 1, 1), "Roughness": 0.0, "IOR": 1.33, "Transmission Weight": 1.0})
see_through(water_mat)
for i in range(190):
    x = random.uniform(-0.98, 1.05); z = -random.uniform(0.01, 0.42) ** 1.25
    r = random.uniform(0.0011, 0.0045) * (1.6 if random.random() < 0.08 else 1)
    bpy.ops.mesh.primitive_uv_sphere_add(segments=16, ring_count=8, radius=r, location=(x, GLASS - 0.0025 - r * 0.45, z))
    d = bpy.context.object; d.name = "drop"; d.scale = (1, 0.45, 1.08); d.data.materials.append(water_mat); bpy.ops.object.shade_smooth()

# ───────────── Plant materials ─────────────
def leaf_material(name):
    m, b = principled(name, **{"Base Color": (0.05, 0.2, 0.07, 1), "Roughness": 0.6, "Subsurface Weight": 0.3,
                               "Subsurface Radius": (0.02, 0.06, 0.01), "Subsurface Scale": 0.04, "Coat Weight": 0.03, "Coat Roughness": 0.4})
    t = m.node_tree
    tc = t.nodes.new("ShaderNodeTexCoord"); sep = t.nodes.new("ShaderNodeSeparateXYZ")
    t.links.new(tc.outputs["Generated"], sep.inputs[0])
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
    base.color_ramp.elements[0].color = (0.03, 0.13, 0.045, 1); base.color_ramp.elements[1].color = (0.08, 0.26, 0.085, 1)
    t.links.new(nz.outputs["Fac"], base.inputs["Fac"])
    mix = t.nodes.new("ShaderNodeMix"); mix.data_type = "RGBA"; mix.inputs[7].default_value = (0.2, 0.33, 0.18, 1)
    mul = t.nodes.new("ShaderNodeMath"); mul.operation = "MULTIPLY"; mul.inputs[1].default_value = 0.55
    t.links.new(band.outputs["Result"], mul.inputs[0]); t.links.new(mul.outputs[0], mix.inputs["Factor"])
    t.links.new(base.outputs["Color"], mix.inputs[6]); t.links.new(mix.outputs[2], b.inputs["Base Color"])
    # Veins: a fine branching relief (voronoi edges) over a gentle wave along the leaflet.
    vor = t.nodes.new("ShaderNodeTexVoronoi"); vor.feature = "DISTANCE_TO_EDGE"; vor.inputs["Scale"].default_value = 26
    wave = t.nodes.new("ShaderNodeTexWave"); wave.inputs["Scale"].default_value = 24; wave.inputs["Distortion"].default_value = 4
    vm = t.nodes.new("ShaderNodeMath"); vm.operation = "MULTIPLY_ADD"; vm.inputs[1].default_value = 0.6
    t.links.new(vor.outputs["Distance"], vm.inputs[0]); t.links.new(wave.outputs["Fac"], vm.inputs[2])
    bp = t.nodes.new("ShaderNodeBump"); bp.inputs["Strength"].default_value = 0.22
    t.links.new(vm.outputs[0], bp.inputs["Height"]); t.links.new(bp.outputs["Normal"], b.inputs["Normal"])
    tr = t.nodes.new("ShaderNodeBsdfTranslucent"); tr.inputs["Color"].default_value = (0.24, 0.52, 0.08, 1)
    ms = t.nodes.new("ShaderNodeMixShader"); ms.inputs["Fac"].default_value = 0.28
    t.links.new(b.outputs["BSDF"], ms.inputs[1]); t.links.new(tr.outputs["BSDF"], ms.inputs[2])
    t.links.new(ms.outputs[0], t.nodes["Material Output"].inputs["Surface"])
    return m

leaf_mat = leaf_material("leaflet")
coty_mat, _ = principled("cotyledon", **{"Base Color": (0.16, 0.36, 0.1, 1), "Roughness": 0.5, "Subsurface Weight": 0.35,
                                        "Subsurface Radius": (0.03, 0.06, 0.01), "Subsurface Scale": 0.03})
stem_mat, _ = principled("stem", **{"Base Color": (0.14, 0.3, 0.1, 1), "Roughness": 0.42, "Subsurface Weight": 0.4,
                                   "Subsurface Radius": (0.02, 0.05, 0.01), "Subsurface Scale": 0.02})
hypo_mat, _ = principled("hypocotyl", **{"Base Color": (0.55, 0.5, 0.36, 1), "Roughness": 0.45, "Subsurface Weight": 0.5,
                                        "Subsurface Radius": (0.06, 0.05, 0.03), "Subsurface Scale": 0.02})
root_mat, _ = principled("root", **{"Base Color": (0.8, 0.73, 0.6, 1), "Roughness": 0.45, "Subsurface Weight": 0.55,
                                   "Subsurface Radius": (0.08, 0.06, 0.04), "Subsurface Scale": 0.01, "Coat Weight": 0.15})
tip_mat, _ = principled("root_tip", **{"Base Color": (0.93, 0.9, 0.82, 1), "Roughness": 0.35, "Subsurface Weight": 0.6,
                                      "Subsurface Radius": (0.1, 0.08, 0.06), "Subsurface Scale": 0.01})
hair_mat, _ = principled("root_hair", **{"Base Color": (0.95, 0.94, 0.9, 1), "Roughness": 0.4, "Alpha": 0.75, "Subsurface Weight": 0.3})
seed_mat, _ = principled("seed_coat", **{"Base Color": (0.48, 0.32, 0.09, 1), "Roughness": 0.28, "Coat Weight": 0.6, "Coat Roughness": 0.15})
kernel_mat, _ = principled("seed_inside", **{"Base Color": (0.72, 0.7, 0.36, 1), "Roughness": 0.5, "Subsurface Weight": 0.4})
floret_mat, fb = principled("floret", **{"Base Color": (0.93, 0.92, 0.86, 1), "Roughness": 0.4, "Subsurface Weight": 0.5,
                                        "Subsurface Radius": (0.2, 0.18, 0.15), "Subsurface Scale": 0.01})
old_floret_mat, _ = principled("old_floret", **{"Base Color": (0.62, 0.45, 0.38, 1), "Roughness": 0.6})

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
    """Points of a gently curving stalk from base to top."""
    out = []
    for k in range(n):
        t = k / (n - 1)
        out.append(base.lerp(top, t) + sway * math.sin(math.pi * t))
    return out

def orient(d, normal):
    """Rotation that points a leaflet along `d` with its upper face toward `normal`."""
    y = d.normalized()
    z = normal - y * normal.dot(y)
    if z.length < 1e-4:
        z = Vector((0, -1, 0)) - y * y.y
    z.normalize()
    return Matrix((y.cross(z), y, z)).transposed().to_euler()

def clover_leaf(name, base, height, size, grow, open_, count=3, yaw=0.0, tilt=Vector((0, -1.5, 1)), sway=Vector((0.02, 0, 0))):
    """A leaf growing: the stalk rises to `height`·grow; the leaflets grow and unfold (`open_` 0 folded up, 1 open).
    Open leaflets spread in a plane facing `tilt` (toward the viewer and the light), so the camera, level with
    the ground, sees their faces rather than their edges."""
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
        folded = (out * 0.18 + Vector((0, 0, 1))).normalized()   # in the bud the leaflets stand up, folded together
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
    if G < 0.86:  # a small green bud on the rising stalk
        fb.inputs["Base Color"].default_value = (0.42, 0.56, 0.3, 1)
    else:
        k = e
        fb.inputs["Base Color"].default_value = tuple(g + (w - g) * k for g, w in zip((0.46, 0.6, 0.33), (0.93, 0.92, 0.86))) + (1,)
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
        f.data.materials.append(old_floret_mat if z < -0.35 and t > 0.8 else floret_mat)  # the lowest brown first
        bpy.ops.object.shade_smooth()

beats = {}

# ───────────── The seed ─────────────
swell = 1 + 0.18 * ramp(0.02, 0.1)
crack = ramp(0.04, 0.12)
for side in (-1, 1):
    bpy.ops.mesh.primitive_uv_sphere_add(segments=48, ring_count=24, radius=0.012, location=SEED)
    half = bpy.context.object; half.name = f"seed_half{side}"
    # Keep one half of the coat; the halves part as it cracks.
    me = half.data
    bm = bmesh.new(); bm.from_mesh(me)
    for v in [v for v in bm.verts if v.co.x * side < -0.0002]:
        bm.verts.remove(v)
    bm.to_mesh(me); bm.free()
    half.scale = (swell, 0.72 * swell, 0.82 * swell)
    half.rotation_euler = (0, math.radians(side * 26 * crack), math.radians(18))
    half.location = SEED + Vector((side * 0.004 * crack, 0, 0.002 * crack))
    half.data.materials.append(seed_mat); bpy.ops.object.shade_smooth()
    half.modifiers.new("shell", "SOLIDIFY").thickness = 0.0012
if crack > 0.05:
    bpy.ops.mesh.primitive_uv_sphere_add(segments=32, ring_count=16, radius=0.0095 * swell, location=SEED)
    kern = bpy.context.object; kern.scale = (1, 0.7, 0.8); kern.data.materials.append(kernel_mat); bpy.ops.object.shade_smooth()

# ───────────── Roots ─────────────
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
        p.y = YR + 0.0015 * math.sin(k * 0.9 + seed)
        pts.append(p)
    return pts

def at_fraction(pts, f):
    if f <= 0: return pts[0], (pts[1] - pts[0]).normalized()
    if f >= 1: return pts[-1], (pts[-1] - pts[-2]).normalized()
    x = f * (len(pts) - 1); i = int(x); t = x - i
    return pts[i].lerp(pts[i + 1], t), (pts[i + 1] - pts[i]).normalized()

roots = []      # (points, radius, grown fraction)
primary = root_path(SEED + Vector((0, 0, -0.011)), 0.4, Vector((0.05, 0, -1)), 60, 0.1, 0.03, 1)
p_grow = ramp(0.06, 0.44) if G < 0.44 else 1.0
roots.append((primary, 0.0034, p_grow))
# Side roots at uneven spacing, angles and lengths (a regular fishbone looks drawn, not grown).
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
    length = (0.18 - f * 0.11) * lr.uniform(0.45, 1.2)
    lat = root_path(start, length, Vector((side, 0, -lr.uniform(0.25, 0.9))), 30, lr.uniform(0.08, 0.16), lr.uniform(0.02, 0.06), 10 + i)
    roots.append((lat, 0.0018 * lr.uniform(0.75, 1.1), grown))
    for j in range(lr.randint(0, 3) if f < 0.7 else 0):
        at = lr.uniform(0.25, 0.8)
        g2 = max(0.0, min(1.0, (grown - at) / 0.45))
        if g2 <= 0: continue
        s2, _ = at_fraction(lat, at)
        roots.append((root_path(s2, length * lr.uniform(0.2, 0.45), Vector((lr.choice((-1, 1)) * lr.uniform(0.2, 0.8), 0, -1)), 14, 0.16, 0.03, 50 + i * 3 + j), 0.0009, g2))

if G > 0.06:
    for k, (pts, rad, grown) in enumerate(roots):
        curve_object(f"root{k}", [(pts, [1 - 0.55 * t / (len(pts) - 1) for t in range(len(pts))])], rad, root_mat, grown)
        tip, _ = at_fraction(pts, grown)
        bpy.ops.mesh.primitive_uv_sphere_add(segments=16, ring_count=8, radius=rad * 0.62, location=tip)
        cap = bpy.context.object; cap.data.materials.append(tip_mat); bpy.ops.object.shade_smooth()
    # Root hairs: a fuzzy band just behind each growing tip, where real roots grow them.
    hairs = []
    rnd = random.Random(99)
    for pts, rad, grown in roots:
        if rad < 0.0015 or grown <= 0.02: continue
        total = sum((pts[i + 1] - pts[i]).length for i in range(len(pts) - 1))
        tip_d = total * grown
        d = tip_d - 0.008
        while d > max(0.0, tip_d - 0.07):
            p, dirn = at_fraction(pts, d / total)
            for side in (-1, 1):
                n = Vector((-dirn.z, 0, dirn.x)) * side
                ln = rnd.uniform(0.004, 0.009) * (1 - (tip_d - d) / 0.09)
                q = p + n * (rad + ln) + Vector((0, rnd.uniform(-0.002, 0.001), 0)) + dirn * rnd.uniform(-0.001, 0.002)
                hairs.append(([p + n * rad * 0.8, q], [1.0, 0.6]))
            d -= 0.0016
    if hairs:
        curve_object("root_hairs", hairs, 0.00022, hair_mat)
    beats["roots"] = at_fraction(primary, p_grow)[0]

# ───────────── The shoot: hooked as it climbs, straightening once it's out ─────────────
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
    # Seed leaves: folded down along the hook, then opening to either side above ground.
    open_c = ramp(0.32, 0.44)
    for side in (-1, 1):
        lf = leaflet_mesh(f"cotyledon{side}", 0.03 * (0.6 + 0.4 * open_c), 0.02, coty_mat, notch=False)
        lf.location = shoot_top
        closed = shoot_dir.normalized()
        opened = Vector((side * 0.85, -0.25, 0.5)).normalized()
        lf.rotation_euler = orient(closed.lerp(opened, open_c), Vector((-side * 0.6, -1, 0.4)).lerp(Vector((0, -0.7, 1)), open_c))
    # Crumbs of soil lifted where it breaks through.
    burst = ramp(0.24, 0.32)
    if burst > 0:
        rnd = random.Random(5)
        for i in range(9):
            a = rnd.uniform(0, math.pi); r = rnd.uniform(0.008, 0.02)
            s = rnd.uniform(0.003, 0.007)
            pos = Vector((PX + math.cos(a) * (r + 0.012 * burst) * (1 if i % 2 else -1), YR + rnd.uniform(0.004, 0.03), 0.004 + 0.012 * burst * math.sin(a)))
            bpy.ops.mesh.primitive_ico_sphere_add(subdivisions=2, radius=s, location=pos)
            c = bpy.context.object; c.scale = (1, 0.8, 0.7); c.data.materials.append(top_mat); bpy.ops.object.shade_smooth()

# ───────────── True leaves: the first, the four-leaf clover, two more ─────────────
crown = Vector((PX, YR + 0.03, 0.01))
leaves = []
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

# A meadow behind, out of focus.
rnd = random.Random(21)
for i in range(16):
    a = rnd.uniform(0, math.pi); r = rnd.uniform(1.4, 3.6)
    b = Vector((PX - 0.2 + r * math.cos(a) * 1.3, FACE + 0.9 + r * math.sin(a), 0.0))
    clover_leaf(f"meadow{i}", b, rnd.uniform(0.12, 0.3), rnd.uniform(0.1, 0.16), 1.0, 1.0, yaw=rnd.uniform(0, 6.28),
                tilt=Vector((rnd.uniform(-0.3, 0.3), rnd.uniform(-0.6, 0.1), 1)), sway=Vector((rnd.uniform(-0.04, 0.04), 0, 0)))

# ───────────── Light: golden hour from the upper left, raking across the glass ─────────────
h = math.radians(10)
sun_dir = Vector((-0.8 * math.cos(h), -0.38 * math.cos(h), math.sin(h)))
bpy.ops.object.light_add(type="SUN", location=(0, 0, 5))
sun = bpy.context.object; sun.data.color = SUN; sun.data.energy = 4.6; sun.data.angle = math.radians(1.8)
sun.rotation_euler = (-sun_dir).to_track_quat("-Z", "Y").to_euler()
focus = Vector((PX, 0, 0.05))
def area(name, loc, energy, color, size, aim=focus):
    bpy.ops.object.light_add(type="AREA", location=loc)
    L = bpy.context.object; L.name = name; L.data.energy = energy; L.data.color = color; L.data.size = size
    L.rotation_euler = (aim - Vector(loc)).to_track_quat("-Z", "Y").to_euler()
    # Light the scene, never show up in it: not to the camera, and not mirrored in the glass (glass counts
    # its reflections as transmission, so hiding them from glossy alone left a pale band of each light).
    L.visible_glossy = False; L.visible_camera = False; L.visible_transmission = False
area("rim", (PX + 2.2, 2.4, 1.8), 230, (0.35, 0.8, 0.85), 1.5)
area("fill", (PX - 1.2, -3.2, 1.2), 22, (0.75, 0.8, 0.85), 3.0)
# A warm, low light along the glass so the soil and roots read (like the sun through a window).
# (Kept wholly in front of the glass: a light reaching past it lit the soil in hard-edged bands.)
area("under", (PX - 1.9, -1.3, -0.15), 170, (1.0, 0.74, 0.5), 1.2, aim=Vector((PX, FACE, -0.24)))
area("under_soft", (PX + 0.4, -1.6, -0.35), 40, (0.85, 0.85, 0.9), 2.4, aim=Vector((PX, FACE, -0.3)))

# Haze beyond the plant only, and warm motes in the distance.
bpy.ops.mesh.primitive_cube_add(size=1, location=(0, 42, 3.0))
haze = bpy.context.object; haze.name = "haze"; haze.scale = (90, 80, 6.2)
hm = bpy.data.materials.new("haze"); hm.use_nodes = True; hn = hm.node_tree; hn.nodes.remove(hn.nodes["Principled BSDF"])
vol = hn.nodes.new("ShaderNodeVolumePrincipled"); vol.inputs["Density"].default_value = 0.006
vol.inputs["Color"].default_value = (*[min(1.0, c * 1.3 + 0.12) for c in HORIZON], 1)
hn.links.new(vol.outputs[0], hn.nodes["Material Output"].inputs["Volume"]); haze.data.materials.append(hm)
for i in range(12):
    bpy.ops.mesh.primitive_uv_sphere_add(radius=rnd.uniform(0.008, 0.016), location=(rnd.uniform(-1.5, 2.5), rnd.uniform(2.5, 7), rnd.uniform(0.25, 1.0)))
    sp = bpy.context.object
    em = bpy.data.materials.new(f"mote{i}"); em.use_nodes = True; e = em.node_tree.nodes["Principled BSDF"]
    e.inputs["Emission Color"].default_value = (1.0, 0.68, 0.3, 1); e.inputs["Emission Strength"].default_value = rnd.uniform(0.8, 2.2)
    sp.data.materials.append(em)

# ───────────── Camera: level with the soil surface, looking at the glass ─────────────
bpy.ops.object.camera_add(location=(0.04, -2.75, 0.16))
cam = bpy.context.object; scene.camera = cam; cam.data.lens = 50
look = Vector((0.04, 0, 0.02))
cam.rotation_euler = (look - cam.location).to_track_quat("-Z", "Y").to_euler()
cam.data.dof.use_dof = True
cam.data.dof.focus_distance = abs(YR - cam.location.y)
cam.data.dof.aperture_fstop = 1.6

if "world" in OFF:
    bg.inputs["Strength"].default_value = 0
for o in scene.objects:
    if any(o.name.startswith(n) for n in OFF):
        o.hide_render = True
bpy.context.view_layer.update()
proj = {k: {"x": round(c.x * 100, 1), "y": round((1 - c.y) * 100, 1)} for k, c in ((k, world_to_camera_view(scene, cam, p)) for k, p in beats.items())}
print("BEATS " + json.dumps(proj))
scene.render.filepath = OUT
bpy.ops.render.render(write_still=True)
print("RENDERED " + OUT)
