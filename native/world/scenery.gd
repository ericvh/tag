class_name Scenery
extends Node3D
## What stands round the lot: moonlight and the moon, stars, a dark line of trees, and one sodium lamp at the
## corner. The same things in the same places as the web game.

const FAR := 150.0
const MOON_PLAIN := 0.83

var moon_light: DirectionalLight3D
var extras: Node3D                 # what only the cinematic look has: far trees, mist, the lamp's glow
var blobs: MultiMesh               # the dark patch under each player
var _mist: Array = []
var in_sky: Array[Node3D] = []     # the moon, its halo and the stars: the things fog does not touch

func _init() -> void:
	var rng := RandomNumberGenerator.new()
	rng.seed = 12345
	var dir := Vector3(-0.45, 0.62, -0.64).normalized()
	var light := DirectionalLight3D.new()
	light.light_color = Color("c6d4ff"); light.light_energy = 0.83
	light.basis = Basis.looking_at(-dir, Vector3.UP)
	add_child(light)
	moon_light = light
	# the lamp
	var post := MeshInstance3D.new()
	var c := CylinderMesh.new()
	c.top_radius = 0.07; c.bottom_radius = 0.09; c.height = 5.2; c.radial_segments = 8; c.rings = 1
	post.mesh = c; post.position = Vector3(19.5, 2.6, 19.5); post.material_override = _lit(Color("30343c"))
	add_child(post)
	var head := _ball(0.22, Color("ffc98a"))
	head.position = Vector3(19.5, 5.2, 19.5)
	add_child(head)
	var lamp := OmniLight3D.new()
	lamp.light_color = Color("ffb060"); lamp.light_energy = 45.0; lamp.omni_range = 34.0; lamp.omni_attenuation = 1.8; lamp.light_specular = 0.0
	lamp.position = head.position
	add_child(lamp)
	# the moon and its halo
	var moon := _ball(4.5, Color("eef2ff"))
	moon.position = dir * FAR
	add_child(moon)
	in_sky.append(moon)
	var halo := Sprite3D.new()
	var glow := GradientTexture2D.new()
	var gr := Gradient.new()
	gr.offsets = PackedFloat32Array([0.0, 0.3, 1.0]); gr.colors = PackedColorArray([Color(1, 1, 1, 1), Color(1, 1, 1, 0.35), Color(1, 1, 1, 0)])
	glow.gradient = gr; glow.fill = GradientTexture2D.FILL_RADIAL; glow.fill_from = Vector2(0.5, 0.5); glow.fill_to = Vector2(1.0, 0.5); glow.width = 128; glow.height = 128
	halo.texture = glow
	var hm := StandardMaterial3D.new()
	hm.shading_mode = BaseMaterial3D.SHADING_MODE_UNSHADED; hm.transparency = BaseMaterial3D.TRANSPARENCY_ALPHA; hm.disable_fog = true
	hm.albedo_texture = glow; hm.albedo_color = Color(Color("9db2ff"), 0.35); hm.billboard_mode = BaseMaterial3D.BILLBOARD_ENABLED
	halo.material_override = hm; halo.pixel_size = 55.0 / 128; halo.position = dir * (FAR - 5)
	add_child(halo)
	in_sky.append(halo)
	# stars
	var pos := PackedVector3Array()
	for i in 700:
		var a := rng.randf() * TAU
		var e := asin(0.04 + rng.randf() * 0.96)
		pos.append(Vector3(cos(a) * cos(e), sin(e), sin(a) * cos(e)) * (FAR + 10))
	var arr := []
	arr.resize(Mesh.ARRAY_MAX); arr[Mesh.ARRAY_VERTEX] = pos
	var am := ArrayMesh.new()
	am.add_surface_from_arrays(Mesh.PRIMITIVE_POINTS, arr)
	var stars := MeshInstance3D.new()
	stars.mesh = am
	var sm := StandardMaterial3D.new()
	sm.shading_mode = BaseMaterial3D.SHADING_MODE_UNSHADED; sm.albedo_color = Color("cfd8ff"); sm.use_point_size = true; sm.point_size = 2.0; sm.disable_fog = true
	stars.material_override = sm
	add_child(stars)
	in_sky.append(stars)
	# the trees
	var cone := CylinderMesh.new()
	cone.top_radius = 0.0; cone.bottom_radius = 1.0; cone.height = 1.0; cone.radial_segments = 7; cone.rings = 1; cone.cap_bottom = false
	cone.material = _lit(Color("0d1a16"))
	var mm := MultiMesh.new()
	mm.transform_format = MultiMesh.TRANSFORM_3D; mm.mesh = cone; mm.instance_count = 90
	for i in 90:
		var a := i / 90.0 * TAU + rng.randf() * 0.05
		var r := 40.0 + rng.randf() * 22
		var h := 8.0 + rng.randf() * 10
		mm.set_instance_transform(i, Transform3D(Basis.from_scale(Vector3(2.2 + rng.randf() * 2.2, h, 2.2 + rng.randf() * 2.2)), Vector3(cos(a) * r, h / 2, sin(a) * r)))
	var trees := MultiMeshInstance3D.new()
	trees.multimesh = mm
	add_child(trees)
	_extras(rng, glow)

## What the cinematic look adds round the lot. Three draw calls, and one more for the patches under people.
func _extras(rng: RandomNumberGenerator, glow: Texture2D) -> void:
	extras = Node3D.new(); add_child(extras)
	# a second line of trees, further off and paler, so the first has something behind it
	var cone := CylinderMesh.new()
	cone.top_radius = 0.0; cone.bottom_radius = 1.0; cone.height = 1.0; cone.radial_segments = 6; cone.rings = 1; cone.cap_bottom = false
	cone.material = _lit(Color("1b2a30"))
	var mm := MultiMesh.new()
	mm.transform_format = MultiMesh.TRANSFORM_3D; mm.mesh = cone; mm.instance_count = 70
	for i in 70:
		var a := i / 70.0 * TAU + rng.randf() * 0.06
		var r := 70.0 + rng.randf() * 22
		var h := 16.0 + rng.randf() * 14
		mm.set_instance_transform(i, Transform3D(Basis.from_scale(Vector3(3.5 + rng.randf() * 3, h, 3.5 + rng.randf() * 3)), Vector3(cos(a) * r, h / 2, sin(a) * r)))
	var far := MultiMeshInstance3D.new(); far.multimesh = mm; extras.add_child(far)
	# mist between the lot and the trees. Never over the field: it must not hide anyone.
	var card := QuadMesh.new(); card.size = Vector2(1, 1)
	var cm := StandardMaterial3D.new()
	cm.shading_mode = BaseMaterial3D.SHADING_MODE_UNSHADED; cm.transparency = BaseMaterial3D.TRANSPARENCY_ALPHA; cm.albedo_texture = glow
	cm.albedo_color = Color(Color("8fa2c8"), 0.085); cm.billboard_mode = BaseMaterial3D.BILLBOARD_FIXED_Y; cm.billboard_keep_scale = true; cm.cull_mode = BaseMaterial3D.CULL_DISABLED
	card.material = cm
	var mist := MultiMesh.new()
	mist.transform_format = MultiMesh.TRANSFORM_3D; mist.mesh = card; mist.instance_count = 12
	for i in 12:
		_mist.append([i / 12.0 * TAU + (i % 3) * 0.2, 31.0 + (i * 7 % 9), 0.9 + (i % 4) * 0.35, Vector3(26.0 + (i % 5) * 4, 3.2 + (i % 3), 1.0), (1 if i % 2 else -1) * (0.004 + (i % 5) * 0.0012)])
	var mi := MultiMeshInstance3D.new(); mi.multimesh = mist; mi.name = "Mist"; extras.add_child(mi)
	drift(0.0)
	# the lamp lights the air round it
	var lg := MeshInstance3D.new()
	var lq := QuadMesh.new(); lq.size = Vector2(7, 7); lg.mesh = lq
	var lm := StandardMaterial3D.new()
	lm.shading_mode = BaseMaterial3D.SHADING_MODE_UNSHADED; lm.transparency = BaseMaterial3D.TRANSPARENCY_ALPHA; lm.blend_mode = BaseMaterial3D.BLEND_MODE_ADD
	lm.albedo_texture = glow; lm.albedo_color = Color(Color("ffa858"), 0.5); lm.billboard_mode = BaseMaterial3D.BILLBOARD_ENABLED
	lg.material_override = lm; lg.position = Vector3(19.5, 5.2, 19.5); extras.add_child(lg)
	# a soft dark patch under each player, so that feet look planted
	var patch := QuadMesh.new(); patch.size = Vector2(1, 1); patch.orientation = PlaneMesh.FACE_Y
	var pm := StandardMaterial3D.new()
	pm.shading_mode = BaseMaterial3D.SHADING_MODE_UNSHADED; pm.transparency = BaseMaterial3D.TRANSPARENCY_ALPHA; pm.albedo_texture = glow; pm.albedo_color = Color(0, 0, 0, 0.75)
	patch.material = pm
	blobs = MultiMesh.new()
	blobs.transform_format = MultiMesh.TRANSFORM_3D; blobs.mesh = patch; blobs.instance_count = 14; blobs.visible_instance_count = 0
	var bi := MultiMeshInstance3D.new(); bi.multimesh = blobs; bi.name = "Patches"; extras.add_child(bi)

func cinematic(on: bool) -> void:
	extras.visible = on
	moon_light.light_energy = MOON_PLAIN * (1.5 if on else 1.0)

## The mist moves a little.
func drift(dt: float) -> void:
	if not extras.visible: return
	var mm: MultiMesh = extras.get_node("Mist").multimesh
	for i in _mist.size():
		var q: Array = _mist[i]
		q[0] += q[4] * dt
		mm.set_instance_transform(i, Transform3D(Basis.from_scale(q[3]), Vector3(cos(q[0]) * q[1], q[2], sin(q[0]) * q[1])))

## Where the patches go: under everyone standing on something, at their feet.
func patches(at: PackedVector3Array) -> void:
	blobs.visible_instance_count = mini(at.size(), 14) if extras.visible else 0
	for i in blobs.visible_instance_count:
		blobs.set_instance_transform(i, Transform3D(Basis.from_scale(Vector3(1.5, 1, 1.5)), at[i] + Vector3(0, 0.02, 0)))

static func _lit(col: Color) -> StandardMaterial3D:
	var m := StandardMaterial3D.new()
	m.albedo_color = col; m.roughness = 1.0; m.metallic_specular = 0.0
	return m

static func _ball(r: float, col: Color) -> MeshInstance3D:
	var mi := MeshInstance3D.new()
	var s := SphereMesh.new()
	s.radius = r; s.height = r * 2; s.radial_segments = 24; s.rings = 12
	mi.mesh = s
	var m := StandardMaterial3D.new()
	m.shading_mode = BaseMaterial3D.SHADING_MODE_UNSHADED; m.albedo_color = col; m.disable_fog = true
	mi.material_override = m
	return mi
