class_name Scenery
extends Node3D
## What stands round the lot: moonlight and the moon, stars, a dark line of trees, and one sodium lamp at the
## corner. The same things in the same places as the web game.

const FAR := 150.0

func _init() -> void:
	var rng := RandomNumberGenerator.new()
	rng.seed = 12345
	var dir := Vector3(-0.45, 0.62, -0.64).normalized()
	var light := DirectionalLight3D.new()
	light.light_color = Color("c6d4ff"); light.light_energy = 0.83
	light.basis = Basis.looking_at(-dir, Vector3.UP)
	add_child(light)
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
