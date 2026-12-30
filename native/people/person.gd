class_name Person
extends Node3D
## One realistic person: a skeleton, and a mesh on it with a surface each for skin, eyes, eyebrows, hair, shoes and
## everything worn. The simple figure (world/figure.gd) stays as the one the rules move; follow() copies its pose
## onto this skeleton every frame, so a person stands, crouches, crawls, climbs and holds things exactly as the
## figure does, and costs a headset sixteen bones' worth of sums. (The web game also gives people a gait of their
## own, site/people/lib/pose.js; that is not here.)

const DRIVEN := ["Hips", "Spine", "Spine1", "Spine2", "Neck", "Head", "RightUpLeg", "RightLeg", "RightFoot", "LeftUpLeg", "LeftLeg", "LeftFoot", "RightArm", "RightForeArm", "LeftArm", "LeftForeArm"]
const LIMB := { RightUpLeg = "RightLeg", RightLeg = "RightFoot", LeftUpLeg = "LeftLeg", LeftLeg = "LeftFoot", RightArm = "RightForeArm", RightForeArm = "RightHand", LeftArm = "LeftForeArm", LeftForeArm = "LeftHand" }
const SIDES := ["Right", "Left"]                  # the simple figure's arm 0 and leg 0 are the person's right
const SHADERS := { skin = preload("res://people/skin.gdshader"), hair = preload("res://people/hair.gdshader"), part = preload("res://people/part.gdshader"),
	cloth = preload("res://people/cloth.gdshader"), cloth_cut = preload("res://people/cloth_cut.gdshader"), cloth_pattern = preload("res://people/cloth_pattern.gdshader") }
static var _pale: StandardMaterial3D
static var _gone: ShaderMaterial
static var _ball: SphereMesh

var key := ""
var skel := Skeleton3D.new()
var body := MeshInstance3D.new()
var grips: Array[Node3D] = [Node3D.new(), Node3D.new()]
var glow: Array[MeshInstance3D] = []
var shield_home := Node3D.new()
var signs: Array[Node3D] = []
var ghost := false
var triangles := 0
var _surf := {}                       # name -> surface number
var _rim: Array[ShaderMaterial] = []
var _wq: Array[Quaternion] = []       # each bone at rest: which way it faces, where it is
var _wp: Array[Vector3] = []
var _lq: Array[Quaternion] = []       # and as its parent sees it
var _i := {}
var _driven := PackedInt32Array()
var _up := PackedInt32Array()         # for each driven bone: which driven bone is the nearest above it (-1: none)
var _pq: Array[Quaternion] = []       # and how its parent faces at rest
var _limb: Array = []                 # for each driven bone: the turn that lays it straight down, or null
var _abs: Array[Quaternion] = []
var _fist := [false, false]
var _skip := false
var _heel := 0.0
var _toe := 0.0

static func tex(file: String) -> Texture2D:
	return load(HumanKit.DIR + file) if file != "" and ResourceLoader.exists(HumanKit.DIR + file) else null

## From what PersonBuild.build worked out. On the main thread.
static func make(d: Dictionary, with_key: String) -> Person:
	var p := Person.new()
	p.key = with_key
	p._i = HumanKit.bone_i
	p.add_child(p.skel)
	for i in d.names.size():
		p.skel.add_bone(d.names[i])
		var w: Transform3D = d.rest[i]
		p._wq.append(w.basis.get_rotation_quaternion()); p._wp.append(w.origin)
	for i in d.names.size():
		var par: int = d.parents[i]
		if par >= 0: p.skel.set_bone_parent(i, par)
		var local: Transform3D = d.rest[i] if par < 0 else d.rest[par].affine_inverse() * d.rest[i]
		p.skel.set_bone_rest(i, local)
		p._lq.append(local.basis.get_rotation_quaternion())
	p.skel.reset_bone_poses()
	for n in DRIVEN:
		var k: int = p._i[n]
		p._driven.append(k)
		var par: int = d.parents[k]
		p._pq.append(p._wq[par] if par >= 0 else Quaternion())
		var a := par
		while a >= 0 and p._driven.find(a) < 0: a = d.parents[a]
		p._up.append(p._driven.find(a) if a >= 0 else -1)
		p._limb.append(Quaternion((p._wp[p._i[LIMB[n]]] - p._wp[k]).normalized(), Vector3.DOWN) if LIMB.has(n) else null)
		p._abs.append(Quaternion())
	p._heel = p._wp[p._i["LeftFoot"]].y
	p._toe = minf(p._wp[p._i["LeftToeBase"]].y, p._wp[p._i["RightToeBase"]].y)

	var mesh := ArrayMesh.new()
	var custom := Mesh.ARRAY_CUSTOM_RGBA_FLOAT << Mesh.ARRAY_FORMAT_CUSTOM0_SHIFT
	var add := func(name: String, arrays: Array, mat: Material, flags: int = 0) -> void:
		if arrays.is_empty() or arrays[Mesh.ARRAY_INDEX].size() == 0: return
		p._surf[name] = mesh.get_surface_count()
		mesh.add_surface_from_arrays(Mesh.PRIMITIVE_TRIANGLES, arrays, [], {}, flags)
		mesh.surface_set_material(mesh.get_surface_count() - 1, mat)
		p.triangles += arrays[Mesh.ARRAY_INDEX].size() / 3
	var sm := func(kind: String, set_: Dictionary, rim: bool = false) -> ShaderMaterial:
		var m := ShaderMaterial.new()
		m.shader = SHADERS[kind]
		for k in set_: m.set_shader_parameter(k, set_[k])
		if rim: p._rim.append(m)
		return m
	var s: Dictionary = d.skin_set.duplicate()
	s.skin = tex(s.skin); s.zones = tex("masks/skin.webp")
	add.call("skin", d.skin, sm.call("skin", s, true), custom)
	if d.has("eyes"): add.call("eyes", d.eyes, sm.call("part", { picture = tex(d.eyes_pic), tint = PersonBuild.v3(PersonBuild.lin("#a5a19d")), rough = 0.12, cut = 0.5 }))
	if d.has("eyebrows"): add.call("eyebrows", d.eyebrows, sm.call("part", { picture = tex(d.eyebrows_tex), tint = d.brow_c, rough = 0.9, cut = 0.35, flat_colour = 1.0 }))
	if d.has("hair"): add.call("hair", d.hair, sm.call("hair", { cards = tex(d.hair_tex), colour = d.hair_c }, true))
	if d.has("shoes"): add.call("shoes", d.shoes, sm.call("part", { picture = tex(d.shoes_tex), region = tex("masks/shoes07.webp"), dye = d.shoe_c, dye_k = 1.0, dye_lum = 0.3074, rough = 0.8, cut = 0.0 }))
	var cs: Dictionary = d.cloth_set
	add.call("cloth", d.cloth, sm.call("cloth_pattern" if cs.pattern > 0 else ("cloth_cut" if (cs.hem > 0 or cs.arm.w > 0) else "cloth"), cs, true), custom)
	p.body.mesh = mesh
	p.skel.add_child(p.body)
	p.body.skeleton = NodePath("..")
	p.body.skin = p.skel.create_skin_from_rest_transforms()
	p.body.custom_aabb = AABB(Vector3(-2.3, -0.6, -2.3), Vector3(4.6, 3.4, 4.6))      # wherever the pose takes them
	for g in p.grips: p.add_child(g)

	# what hangs on a bone: the number, a shirt's picture or words, eyes that glow, a shield
	var hang := func(bone: String, at: Transform3D) -> Node3D:
		var b := BoneAttachment3D.new()
		b.bone_name = bone
		p.skel.add_child(b)
		var n := Node3D.new()
		n.transform = d.rest[p._i[bone]].affine_inverse() * at
		b.add_child(n)
		return n
	for q in d.signs:
		var at := Transform3D(Basis(Vector3.UP, PI) if q.back else Basis(), q.at)
		var n: Node3D
		if q.kind == "number":
			var l := Label3D.new()
			l.text = str(d.num); l.font_size = 64; l.pixel_size = q.size * 1.5 / 64.0; l.modulate = Color.html("#868686"); l.outline_size = 0
			l.shaded = true; l.double_sided = false; l.alpha_cut = Label3D.ALPHA_CUT_DISCARD
			n = l
		elif d.L.logo.kind == "text":
			n = Figure._shirt_words(d.L.logo.text); n.scale = Vector3.ONE * (q.size * 2 / 0.14)
		else:
			var mi := MeshInstance3D.new()
			var quad := QuadMesh.new(); quad.size = Vector2.ONE * q.size * 2; mi.mesh = quad
			var m := StandardMaterial3D.new()
			m.albedo_texture = Figure._logo_tex(d.L.logo); m.transparency = BaseMaterial3D.TRANSPARENCY_ALPHA_SCISSOR; m.albedo_color = Color.html("#b9bcc4"); m.roughness = 0.9
			mi.material_override = m; n = mi
		if n is GeometryInstance3D: n.visibility_range_end = 14.0
		hang.call(q.bone, at).add_child(n)
		p.signs.append(n)
	if _ball == null:
		_ball = SphereMesh.new(); _ball.radius = 0.0075; _ball.height = 0.015; _ball.radial_segments = 10; _ball.rings = 6
	for at in d.glow:
		var e := MeshInstance3D.new()
		e.mesh = _ball; e.visible = false
		hang.call("Head", Transform3D(Basis(), at)).add_child(e)
		p.glow.append(e)
	hang.call("LeftForeArm", d.shield_at).add_child(p.shield_home)
	for side in 2: p._grip(side, false)
	p.rim(Cine.on)
	return p

## Fingers: loosely curled, or closed round what they hold.
func _grip(side: int, fist: bool) -> void:
	var s: String = SIDES[side]
	var k := 1.0 if s == "Left" else -1.0
	var across := (_wp[_i[s + "HandPinky1"]] - _wp[_i[s + "HandIndex1"]]).normalized() * k
	var fingers := ["Index", "Middle", "Ring", "Pinky"]
	for j in 4:
		for q in [1, 2, 3]:
			var b: int = _i["%sHand%s%d" % [s, fingers[j], q]]
			var a := ((1.0 if q == 1 else 1.35) if fist else 0.36 * (0.72 + j * 0.14) * (0.75 if q == 1 else 1.0))
			skel.set_bone_pose_rotation(b, _lq[b] * (_wq[b].inverse() * Quaternion(across, a) * _wq[b]))
	for q in [[2, 0.25], [3, 0.35]]:
		var b: int = _i["%sHandThumb%d" % [s, q[0]]]
		skel.set_bone_pose_rotation(b, _lq[b] * (_wq[b].inverse() * Quaternion(across, (0.9 if fist else 0.36) * q[1]) * _wq[b]))
	_fist[side] = fist

## v: the simple figure, already posed; a: the player; far: metres from the viewer.
func follow(v: Figure, a: Sim.Agent, far: float) -> void:
	scale = Vector3.ONE / v.scale
	if far > 14.0:                                             # far off, every other frame will do
		_skip = not _skip
		if _skip: return
	var J := v.joints
	var fq: Quaternion = J.fig.quaternion
	var hip: Quaternion = fq * J.hip.quaternion
	var trunk: Quaternion = hip * J.body.quaternion
	var A := _abs
	A[0] = hip; A[1] = hip.slerp(trunk, 0.33); A[2] = hip.slerp(trunk, 0.66); A[3] = trunk; A[4] = trunk; A[5] = trunk * J.head.quaternion
	for s in 2:
		var up: Quaternion = hip * J["leg%d" % s].quaternion
		var lo: Quaternion = up * J["knee%d" % s].quaternion
		A[6 + s * 3] = up * _limb[6 + s * 3]; A[7 + s * 3] = lo * _limb[7 + s * 3]; A[8 + s * 3] = lo * Quaternion(Vector3.RIGHT, 0.5 if a.onBars else -0.1)
		up = trunk * J["arm%d" % s].quaternion
		lo = up * J["elbow%d" % s].quaternion
		A[12 + s * 2] = up * _limb[12 + s * 2]; A[13 + s * 2] = lo * _limb[13 + s * 2]
	for n in _driven.size():
		var k := _driven[n]
		var above := A[_up[n]] if _up[n] >= 0 else Quaternion()
		skel.set_bone_pose_rotation(k, ((above * _pq[n]).inverse() * (A[n] * _wq[k])).normalized())
	# the hips: where the figure's are, in this body's own proportions; then, on their feet, the lower foot on the ground
	var prone := clampf(v.pk - 1.0, 0.0, 1.0)
	var at: Vector3 = J.fig.position * v.scale + fq * Vector3(0, _wp[0].y * J.hip.position.y / 0.88, 0)
	if a.cling == null and a.climb == null and not a.hang and not a.onBars and prone < 1.0:
		var low := 9.0
		for s in 2:
			var b := _driven[6 + s * 3]
			var foot := A[0] * (_wp[b] - _wp[0]) + A[6 + s * 3] * (_wp[b + 1] - _wp[b]) + A[7 + s * 3] * (_wp[b + 2] - _wp[b + 1])
			var toe_b: int = _i[SIDES[s] + "ToeBase"]
			var toe := foot + A[8 + s * 3] * (_wp[toe_b] - _wp[b + 2])
			low = minf(low, minf(foot.y - _heel, toe.y - _toe))
		at.y += (-low - at.y) * (1.0 - prone)
	skel.set_bone_pose_position(0, at)
	var held := a.held.size()
	for i in 2:
		var fist := held > (1 if i == 0 else 0)
		if fist != _fist[i]: _grip(i, fist)
		if not fist: continue
		var s: String = SIDES[i]
		var W := skel.get_bone_global_pose(_i[s + "Hand"]).origin
		var K := skel.get_bone_global_pose(_i[s + "HandMiddle1"]).origin
		var fore := (W - skel.get_bone_global_pose(_i[s + "ForeArm"]).origin).normalized()
		var up := Vector3(0, 0, 1) if absf(fore.y) > 0.9 else Vector3(0, 1, 0)
		up = (up - fore * up.dot(fore)).normalized()
		grips[i].transform = Transform3D(Basis(up.cross(fore), up, fore), W.lerp(K, 0.82) - up * 0.028)

## With hidden identities switched off, eyes shine: the simple figure's eye colour says how.
func shine(on: bool, mat: Material) -> void:
	for e in glow:
		e.visible = on; e.material_override = mat

## An edge of light, in the cinematic look.
func rim(on: bool) -> void:
	for m in _rim: m.set_shader_parameter("rim", 0.45 if on else 0.0)

## Only a ghost looks like one: pale, and seen through.
func haunt() -> void:
	if ghost: return
	ghost = true
	if _pale == null:
		_pale = StandardMaterial3D.new()
		_pale.albedo_color = Color(0.81, 0.88, 1.0, 0.3); _pale.emission_enabled = true; _pale.emission = Color.html("#33415f"); _pale.transparency = BaseMaterial3D.TRANSPARENCY_ALPHA
		_gone = ShaderMaterial.new(); _gone.shader = SHADERS.part; _gone.set_shader_parameter("cut", 2.0)
	for name in _surf:
		if name == "hair":
			var m := _pale.duplicate()
			m.albedo_texture = (body.mesh.surface_get_material(_surf[name]) as ShaderMaterial).get_shader_parameter("cards")
			m.albedo_color.a = 0.4; m.transparency = BaseMaterial3D.TRANSPARENCY_ALPHA_SCISSOR; m.alpha_scissor_threshold = 0.4; m.cull_mode = BaseMaterial3D.CULL_DISABLED
			body.set_surface_override_material(_surf[name], m)
		else: body.set_surface_override_material(_surf[name], _gone if name == "eyebrows" else _pale)
	for n in signs: n.visible = false
