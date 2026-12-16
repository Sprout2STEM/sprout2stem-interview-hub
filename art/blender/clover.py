"""Sprout2STEM hero scene: a white clover patch with a four-leaf clover, built procedurally in
Blender (Cycles), lit for a time of day and a sky, so the site can show the visitor's own weather.

  blender --background --factory-startup --python clover.py -- --out sky-golden-clear.png --width 3840 --samples 320 --time golden --sky clear
  blender --background --factory-startup --python clover.py -- --out clover-2.png --frame card --aspect 1.3333 --width 1600 --stage 2

--time  dawn | day | golden | dusk | night
--sky   clear | overcast | snow
--stage 0 seed, 1 sprout, 2 young clover, 3 clover in bloom (the hero is stage 3)
--frame hero (wide, the clover on the right third, room for the headline on the left) | card

Prints "POINTS {...}": where the roots, stem, leaves and bloom of the four-leaf clover land in the
image (percent from the top left), for the site's callouts. GPU (OptiX); about half a minute at
1280 wide on an RTX 4050.
"""
import bpy, bmesh, math, random, sys, json
from mathutils import Vector, Euler, Matrix
from bpy_extras.object_utils import world_to_camera_view

argv = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []
def arg(name, default):
    return type(default)(argv[argv.index(name) + 1]) if name in argv else default
OUT = arg("--out", "clover.png")
WIDTH = arg("--width", 1280)
ASPECT = arg("--aspect", 16 / 9)
SAMPLES = arg("--samples", 128)
STAGE = arg("--stage", 3)
TIME = arg("--time", "golden")
SKY = arg("--sky", "clear")
FRAME = arg("--frame", "hero")
OPEN = arg("--open", 1.0)  # the flower head: 1 in full bloom, 0 a closed bud (the hero opens it on hover)
CROP = arg("--crop", "")    # "flower": render only the flower head's patch of the hero frame
MAP = arg("--map", "")      # a file: instead of rendering, write the hero's surface map there (see the end)
PX = 0.0  # where the four-leaf clover stands
random.seed(11)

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
scene.cycles.max_bounces = 8; scene.cycles.volume_bounces = 1
scene.render.resolution_x = WIDTH; scene.render.resolution_y = round(WIDTH / ASPECT)
scene.render.image_settings.file_format = "PNG"; scene.render.image_settings.color_mode = "RGB"
try:
    scene.view_settings.view_transform = "AgX"; scene.view_settings.look = "AgX - Medium High Contrast"
except Exception:
    pass

def principled(name, **inputs):
    m = bpy.data.materials.new(name); m.use_nodes = True
    b = m.node_tree.nodes.get("Principled BSDF")
    for k, v in inputs.items():
        if k in b.inputs:
            b.inputs[k].default_value = v
    return m, b

# ───────────── Time of day and sky ─────────────
# top / horizon colours of the backdrop, the sun (colour, strength, height in degrees), exposure.
LOOKS = {
    "dawn":   dict(top=(0.03, 0.035, 0.09), horizon=(0.5, 0.24, 0.2), sun=(1.0, 0.64, 0.5), power=3.2, height=7, exposure=0.1, rim=(0.55, 0.6, 0.95)),
    "day":    dict(top=(0.13, 0.22, 0.36), horizon=(0.42, 0.48, 0.5), sun=(1.0, 0.95, 0.88), power=4.2, height=48, exposure=-0.4, rim=(0.6, 0.75, 0.95)),
    "golden": dict(top=(0.05, 0.05, 0.08), horizon=(0.6, 0.32, 0.1), sun=(1.0, 0.6, 0.26), power=4.6, height=9, exposure=0.0, rim=(0.35, 0.8, 0.85)),
    "dusk":   dict(top=(0.012, 0.018, 0.06), horizon=(0.26, 0.11, 0.2), sun=(1.0, 0.45, 0.3), power=0.0, height=-4, exposure=0.6, rim=(0.4, 0.45, 0.9)),
    "night":  dict(top=(0.002, 0.004, 0.012), horizon=(0.012, 0.022, 0.04), sun=(0.6, 0.72, 1.0), power=0.35, height=38, exposure=1.0, rim=(0.45, 0.6, 1.0)),
}[TIME]
OVERCAST = SKY in ("overcast", "snow")
if OVERCAST:  # flatter, greyer light
    grey = lambda c, k: tuple(v * (1 - k) + (sum(c) / 3) * k for v in c)
    LOOKS["top"] = grey(LOOKS["top"], 0.7); LOOKS["horizon"] = grey(LOOKS["horizon"], 0.75)
    LOOKS["exposure"] += -0.45 if SKY == "snow" else 0.25
scene.view_settings.exposure = LOOKS["exposure"]

world = bpy.data.worlds.new("sky"); scene.world = world; world.use_nodes = True
wn = world.node_tree; bg = wn.nodes["Background"]
wtc = wn.nodes.new("ShaderNodeTexCoord"); wsep = wn.nodes.new("ShaderNodeSeparateXYZ")
wn.links.new(wtc.outputs["Window"], wsep.inputs[0])
wr = wn.nodes.new("ShaderNodeValToRGB")  # horizon (bottom of frame) to top
wr.color_ramp.elements[0].position = 0.25; wr.color_ramp.elements[0].color = (*LOOKS["horizon"], 1)
wr.color_ramp.elements[1].position = 1.0; wr.color_ramp.elements[1].color = (*LOOKS["top"], 1)
wn.links.new(wsep.outputs["Y"], wr.inputs["Fac"]); wn.links.new(wr.outputs["Color"], bg.inputs["Color"])
bg.inputs["Strength"].default_value = 1.8 if OVERCAST else 1.0

# ───────────── Ground ─────────────
bpy.ops.mesh.primitive_grid_add(x_subdivisions=900, y_subdivisions=900, size=7, location=(PX, 1.4, 0))
soil = bpy.context.object; soil.name = "soil"
bpy.ops.mesh.primitive_grid_add(x_subdivisions=200, y_subdivisions=200, size=80, location=(0, 40, -0.012))
far = bpy.context.object; far.name = "far_soil"
tex = bpy.data.textures.new("soil_clouds", "CLOUDS"); tex.noise_scale = 0.35
fine = bpy.data.textures.new("soil_fine", "CLOUDS"); fine.noise_scale = 0.04; fine.noise_depth = 2
for ob, strength in ((soil, 0.06), (far, 0.06)):
    m = ob.modifiers.new("lumps", "DISPLACE"); m.texture = tex; m.strength = strength
soil.modifiers.new("crumbly", "DISPLACE").texture = fine; soil.modifiers["crumbly"].strength = 0.018
for ob in (soil, far):
    bpy.context.view_layer.objects.active = ob; ob.select_set(True); bpy.ops.object.shade_smooth()
wet = SKY == "overcast"
soil_mat, sb = principled("soil", **{"Base Color": (0.028, 0.02, 0.014, 1), "Roughness": 0.55 if wet else 0.96})
nt = soil_mat.node_tree
noise = nt.nodes.new("ShaderNodeTexNoise"); noise.inputs["Scale"].default_value = 90; noise.inputs["Detail"].default_value = 12
vor = nt.nodes.new("ShaderNodeTexVoronoi"); vor.inputs["Scale"].default_value = 420
add = nt.nodes.new("ShaderNodeMath"); add.operation = "ADD"
nt.links.new(noise.outputs["Fac"], add.inputs[0]); nt.links.new(vor.outputs["Distance"], add.inputs[1])
bump = nt.nodes.new("ShaderNodeBump"); bump.inputs["Strength"].default_value = 0.5; bump.inputs["Distance"].default_value = 0.01
nt.links.new(add.outputs[0], bump.inputs["Height"]); nt.links.new(bump.outputs["Normal"], sb.inputs["Normal"])
ramp = nt.nodes.new("ShaderNodeValToRGB")
dark = 0.7 if wet else 1.0
ramp.color_ramp.elements[0].color = (0.012 * dark, 0.009 * dark, 0.007 * dark, 1)
ramp.color_ramp.elements[1].color = (0.06 * dark, 0.043 * dark, 0.03 * dark, 1)
nt.links.new(noise.outputs["Fac"], ramp.inputs["Fac"]); nt.links.new(ramp.outputs["Color"], sb.inputs["Base Color"])
soil.data.materials.append(soil_mat); far.data.materials.append(soil_mat)

pebble_mat, _ = principled("pebble", **{"Base Color": (0.06, 0.055, 0.05, 1), "Roughness": 0.35 if wet else 0.7})
for i in range(60):
    a = random.uniform(0, 2 * math.pi); r = random.uniform(0.15, 1.5) ** 1.3
    x, y = PX + r * math.cos(a), r * math.sin(a) * 0.8
    s = random.uniform(0.012, 0.04)
    bpy.ops.mesh.primitive_ico_sphere_add(subdivisions=2, radius=s, location=(x, y, s * 0.3))
    p = bpy.context.object; p.scale = (1, random.uniform(0.6, 1.0), random.uniform(0.45, 0.8))
    p.rotation_euler = Euler((random.random() * 3, random.random() * 3, random.random() * 3))
    p.data.materials.append(pebble_mat); bpy.ops.object.shade_smooth()

if SKY == "snow":  # a soft layer of snow, drifting up against the clover
    bpy.ops.mesh.primitive_grid_add(x_subdivisions=500, y_subdivisions=500, size=9, location=(PX, 2.0, 0.035))
    snow = bpy.context.object; snow.name = "snow"
    st = bpy.data.textures.new("drifts", "CLOUDS"); st.noise_scale = 0.6
    sd = snow.modifiers.new("drifts", "DISPLACE"); sd.texture = st; sd.strength = 0.07
    bpy.ops.object.shade_smooth()
    snow_mat, snb = principled("snow", **{"Base Color": (0.82, 0.86, 0.92, 1), "Roughness": 0.45, "Subsurface Weight": 0.6,
                                          "Subsurface Radius": (0.4, 0.5, 0.7), "Subsurface Scale": 0.05})
    sparkle = snow_mat.node_tree.nodes.new("ShaderNodeTexVoronoi"); sparkle.inputs["Scale"].default_value = 900
    sbump = snow_mat.node_tree.nodes.new("ShaderNodeBump"); sbump.inputs["Strength"].default_value = 0.25
    snow_mat.node_tree.links.new(sparkle.outputs["Distance"], sbump.inputs["Height"])
    snow_mat.node_tree.links.new(sbump.outputs["Normal"], snb.inputs["Normal"])
    snow.data.materials.append(snow_mat)
    far.data.materials.clear(); far.data.materials.append(snow_mat)

# ───────────── Clover materials ─────────────
def leaf_material(name, frost=False):
    m, b = principled(name, **{"Base Color": (0.05, 0.2, 0.07, 1), "Roughness": 0.62, "Subsurface Weight": 0.3,
                               "Subsurface Radius": (0.02, 0.06, 0.01), "Subsurface Scale": 0.04, "Coat Weight": 0.02, "Coat Roughness": 0.4})
    t = m.node_tree
    tc = t.nodes.new("ShaderNodeTexCoord"); sep = t.nodes.new("ShaderNodeSeparateXYZ")
    t.links.new(tc.outputs["Generated"], sep.inputs[0])
    # The pale "V" that white clover leaflets carry: a band where Y ≈ 0.42 + 0.55·|X − 0.5|.
    xa = t.nodes.new("ShaderNodeMath"); xa.operation = "SUBTRACT"; xa.inputs[1].default_value = 0.5
    t.links.new(sep.outputs["X"], xa.inputs[0])
    ab = t.nodes.new("ShaderNodeMath"); ab.operation = "ABSOLUTE"; t.links.new(xa.outputs[0], ab.inputs[0])
    sc = t.nodes.new("ShaderNodeMath"); sc.operation = "MULTIPLY_ADD"; sc.inputs[1].default_value = 0.55; sc.inputs[2].default_value = 0.42
    t.links.new(ab.outputs[0], sc.inputs[0])
    df = t.nodes.new("ShaderNodeMath"); df.operation = "SUBTRACT"; t.links.new(sep.outputs["Y"], df.inputs[0]); t.links.new(sc.outputs[0], df.inputs[1])
    da = t.nodes.new("ShaderNodeMath"); da.operation = "ABSOLUTE"; t.links.new(df.outputs[0], da.inputs[0])
    band = t.nodes.new("ShaderNodeMapRange"); band.inputs["From Min"].default_value = 0.02; band.inputs["From Max"].default_value = 0.08
    band.inputs["To Min"].default_value = 1.0; band.inputs["To Max"].default_value = 0.0
    t.links.new(da.outputs[0], band.inputs["Value"])
    nz = t.nodes.new("ShaderNodeTexNoise"); nz.inputs["Scale"].default_value = 7
    base = t.nodes.new("ShaderNodeValToRGB")
    base.color_ramp.elements[0].color = (0.03, 0.13, 0.045, 1); base.color_ramp.elements[1].color = (0.07, 0.24, 0.08, 1)
    t.links.new(nz.outputs["Fac"], base.inputs["Fac"])
    mix = t.nodes.new("ShaderNodeMix"); mix.data_type = "RGBA"
    mix.inputs[7].default_value = (0.2, 0.33, 0.18, 1) if not frost else (0.55, 0.62, 0.6, 1)
    mul = t.nodes.new("ShaderNodeMath"); mul.operation = "MULTIPLY"; mul.inputs[1].default_value = 0.55
    t.links.new(band.outputs["Result"], mul.inputs[0]); t.links.new(mul.outputs[0], mix.inputs["Factor"])
    t.links.new(base.outputs["Color"], mix.inputs[6]); t.links.new(mix.outputs[2], b.inputs["Base Color"])
    # Fine veins as bump, light through the leaf from behind.
    wave = t.nodes.new("ShaderNodeTexWave"); wave.inputs["Scale"].default_value = 30; wave.inputs["Distortion"].default_value = 5
    bp = t.nodes.new("ShaderNodeBump"); bp.inputs["Strength"].default_value = 0.18
    t.links.new(wave.outputs["Fac"], bp.inputs["Height"]); t.links.new(bp.outputs["Normal"], b.inputs["Normal"])
    tr = t.nodes.new("ShaderNodeBsdfTranslucent"); tr.inputs["Color"].default_value = (0.22, 0.5, 0.08, 1)
    ms = t.nodes.new("ShaderNodeMixShader"); ms.inputs["Fac"].default_value = 0.25
    t.links.new(b.outputs["BSDF"], ms.inputs[1]); t.links.new(tr.outputs["BSDF"], ms.inputs[2])
    t.links.new(ms.outputs[0], t.nodes["Material Output"].inputs["Surface"])
    return m

leaf_mat = leaf_material("leaflet", frost=SKY == "snow")
stem_mat, _ = principled("petiole", **{"Base Color": (0.12, 0.28, 0.09, 1), "Roughness": 0.4, "Subsurface Weight": 0.4,
                                      "Subsurface Radius": (0.02, 0.05, 0.01), "Subsurface Scale": 0.02})
floret_mat, fb = principled("floret", **{"Base Color": (0.93, 0.92, 0.86, 1), "Roughness": 0.4, "Subsurface Weight": 0.5,
                                        "Subsurface Radius": (0.2, 0.18, 0.15), "Subsurface Scale": 0.01})
old_floret_mat, _ = principled("old_floret", **{"Base Color": (0.55, 0.42, 0.3, 1), "Roughness": 0.6})
if OPEN < 1:  # a head still opening is paler, greener
    _k = OPEN * OPEN * (3 - 2 * OPEN)
    fb.inputs["Base Color"].default_value = tuple(g + (w - g) * _k for g, w in zip((0.46, 0.6, 0.33), (0.93, 0.92, 0.86))) + (1,)

def leaflet_mesh(name, length, width):
    """An obovate leaflet with a shallow notch at the tip, slightly folded along the midrib."""
    rows, cols = 22, 12
    verts, faces = [], []
    for i in range(rows + 1):
        t = i / rows
        w = width * (t ** 0.5) * max(0.0, 1 - t ** 5) ** 0.45
        for j in range(cols + 1):
            u = j / cols * 2 - 1
            x = u * w
            y = t * length - 0.1 * length * (1 - abs(u)) ** 6 * t ** 10      # the notch
            z = 0.12 * width * abs(u) - 0.05 * length * t * t                 # folded, tip dipping
            verts.append((x, y, z))
    for i in range(rows):
        for j in range(cols):
            a = i * (cols + 1) + j
            faces.append((a, a + 1, a + cols + 2, a + cols + 1))
    me = bpy.data.meshes.new(name); me.from_pydata(verts, [], faces); me.update()
    ob = bpy.data.objects.new(name, me); scene.collection.objects.link(ob)
    ob.modifiers.new("smooth", "SUBSURF").levels = 1
    ob.modifiers["smooth"].render_levels = 2
    ob.modifiers.new("thick", "SOLIDIFY").thickness = 0.004
    for p in ob.data.polygons:
        p.use_smooth = True
    ob.data.materials.append(leaf_mat)
    return ob

def petiole(name, base, top, radius=0.0065):
    c = bpy.data.curves.new(name, "CURVE"); c.dimensions = "3D"
    s = c.splines.new("BEZIER"); s.bezier_points.add(2)
    mid = (base + top) / 2 + Vector((random.uniform(-0.04, 0.04), random.uniform(-0.04, 0.04), 0))
    for bp, co, rad in zip(s.bezier_points, [base, mid, top], [1.0, 0.85, 0.7]):
        bp.co = co; bp.handle_left_type = bp.handle_right_type = "AUTO"; bp.radius = rad
    c.bevel_depth = radius; c.bevel_resolution = 6
    ob = bpy.data.objects.new(name, c); scene.collection.objects.link(ob); ob.data.materials.append(stem_mat)
    return ob

def clover_leaf(name, base, height, size, count=3, yaw=0.0, tilt=Vector((0, 0, 1))):
    """Leaflets spread from the top of a petiole; `tilt` is the leaf's facing (up, or toward the light)."""
    top = base + Vector((random.uniform(-0.05, 0.05), random.uniform(-0.05, 0.05), height))
    petiole(name + "_stalk", base, top)
    up = tilt.normalized()
    side = up.cross(Vector((0, 1, 0))).normalized() if abs(up.y) < 0.95 else Vector((1, 0, 0))
    fwd = side.cross(up).normalized()
    centres = []
    for k in range(count):
        a = yaw + k * 2 * math.pi / count
        out = (side * math.cos(a) + fwd * math.sin(a)).normalized()
        d = (out * math.cos(math.radians(8)) - up * math.sin(math.radians(8))).normalized()  # a little droop
        lf = leaflet_mesh(f"{name}_{k}", size, size * 0.68)
        lf.location = top
        lf.rotation_euler = d.to_track_quat("Y", "Z").to_euler()
        # Roll so the leaflet's face points along `up`.
        lf.rotation_euler = (Matrix.Rotation(0, 4, "Z") @ lf.rotation_euler.to_matrix().to_4x4()).to_euler()
        centres.append(top + d * size * 0.55)
    return top, centres

def flower(name, at, radius=0.075, t=1.0):
    """A white clover head: dozens of florets radiating from a centre, the lowest ones browning.
    t below 1 is the head still opening: smaller, its florets short and gathered upward (0 = a bud)."""
    e = t * t * (3 - 2 * t)
    radius = radius * (0.55 + 0.45 * e)
    petiole(name + "_stalk", Vector((at.x + 0.03, at.y + 0.02, 0.02)), at - Vector((0, 0, radius * 0.6)), radius=0.007)
    for i in range(90):
        # Even spread on a sphere (golden angle), skipping the very bottom.
        z = 1 - (i + 0.5) / 90 * 1.6
        if z < -0.6:
            continue
        r = math.sqrt(max(0.0, 1 - z * z)); a = i * 2.39996
        d = Vector((r * math.cos(a), r * math.sin(a), z)).normalized()
        bpy.ops.mesh.primitive_uv_sphere_add(segments=8, ring_count=6, radius=0.012, location=at + d * radius * 0.75)
        f = bpy.context.object; f.name = name + "_floret"
        f.scale = (0.55, 0.55, 1.4 + 1.0 * e)
        shut = Vector((d.x * 0.25, d.y * 0.25, 1.0)).normalized()  # in the bud every floret points up
        f.rotation_euler = shut.lerp(d, e).normalized().to_track_quat("Z", "Y").to_euler()
        f.data.materials.append(old_floret_mat if z < -0.35 and t > 0.8 else floret_mat)
        bpy.ops.object.shade_smooth()

# ───────────── The clover ─────────────
points = {}
toward_cam = Vector((0, -0.55, 1))  # leaves turn a little toward the viewer (and the light)
if STAGE == 0:
    seed_mat, sbsdf = principled("seed", **{"Base Color": (0.42, 0.3, 0.1, 1), "Roughness": 0.45, "Coat Weight": 0.2})
    for i in range(5):
        bpy.ops.mesh.primitive_uv_sphere_add(segments=32, ring_count=16, radius=0.016, location=(PX + random.uniform(-0.12, 0.12), random.uniform(-0.08, 0.08), 0.03))
        s = bpy.context.object; s.scale = (1, 0.8, 0.6); s.rotation_euler = (random.random(), random.random(), random.random())
        s.data.materials.append(seed_mat); bpy.ops.object.shade_smooth()
    points = {"roots": Vector((PX, 0, 0.03))}
elif STAGE == 1:
    base = Vector((PX, 0, 0.02))
    petiole("sprout", base, base + Vector((0.01, 0, 0.14)), radius=0.005)
    for k, a in enumerate((0, math.pi)):
        d = Vector((math.cos(a), math.sin(a), 0.35)).normalized()
        lf = leaflet_mesh(f"cotyledon{k}", 0.06, 0.035); lf.location = base + Vector((0.01, 0, 0.14))
        lf.rotation_euler = d.to_track_quat("Y", "Z").to_euler()
    clover_leaf("first", base + Vector((0.03, 0.02, 0)), 0.2, 0.07, count=3, yaw=0.4, tilt=toward_cam)
    points = {"roots": base}
else:
    # The four-leaf clover in front, in focus; the patch around it; the flower behind on the right.
    base = Vector((PX, -0.3, 0.02))
    height = 0.5 if STAGE == 3 else 0.28
    top, centres = clover_leaf("lucky", base, height, 0.24 if STAGE == 3 else 0.14, count=4, yaw=0.78, tilt=Vector((0, -1.5, 1)))
    points = {"roots": base, "stem": base + (top - base) * 0.45, "leaves": centres[3]}
    patch = 30 if STAGE == 3 else 5
    for i in range(patch):
        # A dense, low mat behind and to the right of the four-leaf clover (the left stays clear for the headline).
        a = random.uniform(-0.9, 2.9); r = random.uniform(0.2, 1.1) ** 1.1 if STAGE == 3 else random.uniform(0.1, 0.28)
        b = Vector((PX + 0.1 + r * math.cos(a), 0.05 + abs(r * math.sin(a)) * 0.9, 0.02))
        clover_leaf(f"leaf{i}", b, random.uniform(0.18, 0.42) * (1 if STAGE == 3 else 0.6), random.uniform(0.15, 0.21) * (1 if STAGE == 3 else 0.7),
                    yaw=random.uniform(0, 6.28), tilt=Vector((random.uniform(-0.3, 0.3), random.uniform(-0.6, 0.1), 1)))
    if STAGE == 3:
        head = Vector((PX + 0.32, 0.2, 0.68))
        flower("bloom", head, t=OPEN)
        points["bloom"] = head + Vector((0, 0, 0.06))

# ───────────── Light ─────────────
focus = Vector((PX, 0, 0.45))
h = math.radians(max(LOOKS["height"], 2))
sun_dir = Vector((-0.75 * math.cos(h), -0.45 * math.cos(h), math.sin(h)))  # from the upper left, a little in front
if LOOKS["power"] > 0:
    bpy.ops.object.light_add(type="SUN", location=(0, 0, 5))
    sun = bpy.context.object; sun.data.color = LOOKS["sun"]
    sun.data.energy = LOOKS["power"] * (0.12 if OVERCAST else 1.0)
    sun.data.angle = math.radians(35 if OVERCAST else 1.5)
    sun.rotation_euler = (-sun_dir).to_track_quat("-Z", "Y").to_euler()
def area(name, loc, energy, color, size):
    bpy.ops.object.light_add(type="AREA", location=loc)
    L = bpy.context.object; L.name = name; L.data.energy = energy; L.data.color = color; L.data.size = size
    L.rotation_euler = (focus - Vector(loc)).to_track_quat("-Z", "Y").to_euler()
area("rim", (PX + 2.4, 2.6, 2.0), 220 if TIME != "night" else 80, LOOKS["rim"], 1.5)
area("fill", (PX - 1.0, -3.5, 1.4), {"night": 6, "dusk": 10}.get(TIME, 18), (0.7, 0.8, 0.85), 3.0)
if TIME == "dusk":
    area("afterglow", (PX - 4, 3, 0.6), 220, (1.0, 0.5, 0.35), 4.0)

# Haze: morning mist at dawn, damp air under cloud, a trace otherwise.
bpy.ops.mesh.primitive_cube_add(size=1, location=(PX, 36, 3.0))
haze = bpy.context.object; haze.name = "haze"; haze.scale = (90, 80, 6.2)
hm = bpy.data.materials.new("haze"); hm.use_nodes = True; hn = hm.node_tree; hn.nodes.remove(hn.nodes["Principled BSDF"])
vol = hn.nodes.new("ShaderNodeVolumePrincipled")
vol.inputs["Density"].default_value = 0.02 if OVERCAST else (0.016 if TIME == "dawn" else 0.008)
vol.inputs["Color"].default_value = (*[min(1.0, c * 1.6 + 0.25) for c in LOOKS["horizon"]], 1)
hn.links.new(vol.outputs[0], hn.nodes["Material Output"].inputs["Volume"]); haze.data.materials.append(hm)

# Soft lights behind: fireflies at dusk and night, warm motes at dawn and golden hour, a few by day.
specks = {"night": 22, "dusk": 18, "golden": 14, "dawn": 10, "day": 6}[TIME] if SKY == "clear" else 0
for i in range(specks):
    x = PX + (random.uniform(-0.4, 3.0) if random.random() < 0.8 else random.uniform(-2.6, -0.4))
    y = random.uniform(1.5, 6); z = random.uniform(0.3, 2.4)
    bpy.ops.mesh.primitive_uv_sphere_add(radius=random.uniform(0.012, 0.03), location=(x, y, z))
    sp = bpy.context.object; sp.name = f"speck{i}"
    em = bpy.data.materials.new(f"speck{i}"); em.use_nodes = True; e = em.node_tree.nodes["Principled BSDF"]
    glow = (0.85, 1.0, 0.45) if TIME in ("night", "dusk") else (1.0, 0.68, 0.3)
    e.inputs["Emission Color"].default_value = (*glow, 1)
    e.inputs["Emission Strength"].default_value = random.uniform(1.5, 5) * (0.4 if x < PX - 0.4 else 1.0) * (0.5 if TIME == "day" else 1.0)
    sp.data.materials.append(em)

# ───────────── Camera: a little above, looking down onto the clover ─────────────
if FRAME == "card":
    tall = {0: 0.25, 1: 0.4, 2: 0.7, 3: 1.2}[STAGE]
    dist = tall * 2.8
    mid = Vector((PX, 0, tall * 0.35))
    bpy.ops.object.camera_add(location=(PX, -dist, mid.z + dist * 0.42))
    cam = bpy.context.object; scene.camera = cam; cam.data.lens = 50
    cam.rotation_euler = (mid - cam.location).to_track_quat("-Z", "Y").to_euler()
    cam.data.dof.use_dof = True; cam.data.dof.focus_distance = (mid - cam.location).length
    cam.data.dof.aperture_fstop = 0.6 * 5.4 / dist
else:
    bpy.ops.object.camera_add(location=(PX - 0.42, -3.1, 0.92))
    cam = bpy.context.object; scene.camera = cam; cam.data.lens = 50
    look = Vector((PX - 0.42, 0, 0.5))
    cam.rotation_euler = (look - cam.location).to_track_quat("-Z", "Y").to_euler()
    cam.data.dof.use_dof = True
    cam.data.dof.focus_distance = (Vector((PX, -0.3, 0.45)) - cam.location).length
    cam.data.dof.aperture_fstop = 0.9

bpy.context.view_layer.update()
proj = {k: {"x": round(c.x * 100, 1), "y": round((1 - c.y) * 100, 1)} for k, c in ((k, world_to_camera_view(scene, cam, p)) for k, p in points.items())}
print("POINTS " + json.dumps(proj))
if CROP == "flower" and STAGE == 3 and FRAME == "hero":
    # Only the flower head's patch (the open head plus a margin), on whole pixels, so the hero can lay
    # these frames exactly over the full render. Prints where the patch sits, in pixels from the top left.
    W, H = scene.render.resolution_x, scene.render.resolution_y
    cs = [world_to_camera_view(scene, cam, head + Vector((dx, dy, dz))) for dx in (-0.15, 0.15) for dy in (-0.15, 0.15) for dz in (-0.15, 0.15)]
    x0, x1 = math.floor(min(c.x for c in cs) * W), math.ceil(max(c.x for c in cs) * W)
    y0, y1 = math.floor(min(c.y for c in cs) * H), math.ceil(max(c.y for c in cs) * H)
    scene.render.use_border = True; scene.render.use_crop_to_border = True
    scene.render.border_min_x, scene.render.border_max_x = x0 / W, x1 / W
    scene.render.border_min_y, scene.render.border_max_y = y0 / H, y1 / H
    print("CROP " + json.dumps({"x": x0, "y": H - y1, "w": x1 - x0, "h": y1 - y0, "W": W, "H": H}))
if MAP and FRAME == "hero":
    # The hero's surface map, for the live weather on the website (rain that lands on the leaves, snow that
    # settles, dew that slides): one ray per cell of a 640 x 360 grid through the camera's frame. Each cell:
    #   R  depth along the ray as inverse depth, 0 = the nearest surface, 254 = the farthest; 255 = sky
    #   G  kind in the top 3 bits (0 sky, 1 ground, 2 leaf, 3 stem, 4 flower), how much the surface faces
    #      up in the low 5 bits (0-31)
    #   B  which way it tilts on screen: 128 level, above 128 facing right, below facing left
    # Written as a binary PPM; scripts/build-art.mjs turns it into public/art/clover-map.png.
    MW, MH = 640, 360
    dg = bpy.context.evaluated_depsgraph_get()
    tr, br, bl, tl = [cam.matrix_world @ v for v in cam.data.view_frame(scene=scene)]
    right = (cam.matrix_world.to_3x3() @ Vector((1, 0, 0))).normalized()
    def kind_of(name):
        if name.startswith(("soil", "far_soil", "snow", "Icosphere")):
            return 1
        if name.endswith("_stalk"):
            return 3
        if "_floret" in name:
            return 4
        return 2
    cells = []
    for j in range(MH):
        for i in range(MW):
            u, v = (i + 0.5) / MW, (j + 0.5) / MH
            p = tl + (tr - tl) * u + (bl - tl) * v
            d = (p - cam.location).normalized()
            o, hit = cam.location.copy(), None
            for _ in range(6):
                ok, loc, nrm, _idx, ob, _m = scene.ray_cast(dg, o, d)
                if not ok:
                    break
                if ob.name.startswith(("speck", "haze")):
                    o = loc + d * 1e-4
                    continue
                if nrm.dot(d) > 0:
                    nrm = -nrm
                hit = ((loc - cam.location).length, kind_of(ob.name), max(0.0, nrm.z), nrm.dot(right))
                break
            cells.append(hit)
    dists = [c[0] for c in cells if c]
    near, far_ = min(dists), max(dists)
    out = bytearray()
    for c in cells:
        if not c:
            out += bytes((255, 0, 128))
        else:
            dist, kind, up, side = c
            # Inverse depth (like a z-buffer): fine steps near the camera where the clover is, coarse far away.
            out += bytes((min(254, round((1 / near - 1 / dist) / (1 / near - 1 / far_) * 254)), (kind << 5) | min(31, round(up * 31)), max(0, min(255, round(128 + side * 127)))))
    with open(MAP, "wb") as fh:
        fh.write(b"P6 %d %d 255\n" % (MW, MH)); fh.write(bytes(out))
    print("MAP " + json.dumps({"file": MAP, "near": round(near, 3), "far": round(far_, 3), "w": MW, "h": MH}))
else:
    scene.render.filepath = OUT
    bpy.ops.render.render(write_still=True)
    print("RENDERED " + OUT)
