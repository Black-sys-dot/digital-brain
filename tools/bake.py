# Bakes the island's lighting with Blender Cycles. Run through tools/bake.sh.
import bpy, json, base64, sys, numpy as np
src, out = sys.argv[sys.argv.index('--') + 1:][:2]
data = json.load(open(src))
bpy.ops.wm.read_factory_settings(use_empty=True)
scene = bpy.context.scene
arr = lambda s, w: np.frombuffer(base64.b64decode(s), np.float32).reshape(-1, w)
yup = lambda p: np.stack([p[:, 0], -p[:, 2], p[:, 1]], 1)

def build(name):
    d = data['meshes'][name]; p = yup(arr(d['p'], 3)); k = len(p)
    me = bpy.data.meshes.new(name); me.from_pydata(p.tolist(), [], np.arange(k).reshape(-1, 3).tolist())
    mat = bpy.data.materials.new(name); mat.use_nodes = True; nt = mat.node_tree; nt.nodes.clear()
    end = nt.nodes.new('ShaderNodeOutputMaterial')
    sh = nt.nodes.new('ShaderNodeEmission' if name == 'glow' else 'ShaderNodeBsdfDiffuse'); nt.links.new(sh.outputs[0], end.inputs[0])
    if 'c' in d:
        c = arr(d['c'], 3); a = me.color_attributes.new('col', 'FLOAT_COLOR', 'CORNER')
        a.data.foreach_set('color', np.concatenate([c, np.ones((k, 1), np.float32)], 1).ravel())
        n = nt.nodes.new('ShaderNodeVertexColor'); n.layer_name = 'col'; nt.links.new(n.outputs[0], sh.inputs[0])
    else: sh.inputs[0].default_value = (*d['flat'], 1)
    if name == 'glow': sh.inputs[1].default_value = 1.6
    if 'uv' in d: me.uv_layers.new(name='uv').data.foreach_set('uv', arr(d['uv'], 2).ravel())
    me.materials.append(mat); ob = bpy.data.objects.new(name, me); scene.collection.objects.link(ob)
    return ob
obs = {n: build(n) for n in data['meshes']}

solid = obs['solid']; bpy.context.view_layer.objects.active = solid; solid.select_set(True)
corners = len(solid.data.loops)
solid.data.attributes.new('corner', 'INT', 'CORNER').data.foreach_set('value', np.arange(corners, dtype=np.int32))
bpy.ops.object.mode_set(mode='EDIT'); bpy.ops.mesh.select_all(action='SELECT')
bpy.ops.mesh.remove_doubles(threshold=1e-5)
bpy.ops.uv.smart_project(angle_limit=1.15, island_margin=0.0012)
bpy.ops.object.mode_set(mode='OBJECT')
# Welding removes zero-size triangles, so match corners by id instead of by position in the list.
left = len(solid.data.loops); ids = np.empty(left, np.int32); got = np.empty(left * 2, np.float32)
solid.data.attributes['corner'].data.foreach_get('value', ids); solid.data.uv_layers.active.data.foreach_get('uv', got)
assert left > corners * 0.97 and len(np.unique(ids)) == left, 'too much geometry changed while welding'
uv = np.zeros((corners, 2), np.float32); uv[ids] = got.reshape(-1, 2); print('baked corners', left, 'of', corners)
(np.clip(uv, 0, 1) * 65535).round().astype('<u2').tofile(out + '/solid-uv.bin')

for l in data['lights']:
    kind = 'SUN' if l['kind'] == 'sun' else 'POINT'
    L = bpy.data.lights.new('l', kind); L.color = l['color']; L.energy = l['energy']
    if kind == 'SUN': L.angle = 0.03
    else: L.shadow_soft_size = l['size']
    o = bpy.data.objects.new('l', L); scene.collection.objects.link(o)
    v = yup(np.array([l['at']], np.float32))[0]; o.location = v
    if kind == 'SUN':
        from mathutils import Vector
        o.rotation_euler = Vector(v).to_track_quat('Z', 'Y').to_euler()
w = bpy.data.worlds.new('w'); scene.world = w; w.use_nodes = True
w.node_tree.nodes['Background'].inputs[0].default_value = (*data['sky'], 1); w.node_tree.nodes['Background'].inputs[1].default_value = 1

scene.render.engine = 'CYCLES'; prefs = bpy.context.preferences.addons['cycles'].preferences
for kind in ('OPTIX', 'CUDA', 'HIP', 'ONEAPI'):
    try: prefs.compute_device_type = kind; prefs.get_devices()
    except Exception: continue
    gpus = [d for d in prefs.devices if d.type == kind]
    if gpus:
        for d in prefs.devices: d.use = d.type == kind
        scene.cycles.device = 'GPU'; break
print('baking on', scene.cycles.device)
scene.cycles.max_bounces = 6; scene.cycles.sample_clamp_indirect = 4
scene.view_settings.view_transform = 'Standard'
for name, res, spp in (('solid', 3072, 320), ('floor', 1024, 400), ('rug', 512, 400)):
    ob = obs[name]; bpy.ops.object.select_all(action='DESELECT'); ob.select_set(True); bpy.context.view_layer.objects.active = ob
    img = bpy.data.images.new(name, res, res, float_buffer=True); nt = ob.data.materials[0].node_tree
    n = nt.nodes.new('ShaderNodeTexImage'); n.image = img; nt.nodes.active = n; scene.cycles.samples = spp
    bpy.ops.object.bake(type='DIFFUSE', pass_filter={'DIRECT', 'INDIRECT'}, margin=6)
    img.filepath_raw = f'{src}.{name}.exr'; img.file_format = 'OPEN_EXR'; img.save(); print('baked', name)
