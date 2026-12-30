class_name Hand
extends Node3D
## One of the wearer's own hands, drawn at the controller's grip pose: the hand lies round the handle, which
## runs along z with the thumb end at -z, the fingers forward (-y) and the wrist behind (+y). It opens and
## closes with the trigger (first finger) and the grip (the rest), or closes round whatever it holds.
## Everything is one capsule drawn many times, so a hand is a single draw call.

const N := 23
const FZ: Array[float] = [-0.031, -0.0105, 0.0105, 0.0305]        # first finger to little finger, along the handle
const FL: Array[float] = [0.95, 1.05, 1.0, 0.8]                   # and how long each is

var side := 1                       # 1 right, -1 left
var _mm: MultiMesh
var _mat: StandardMaterial3D
var _i := 0
var _curl: Array[float] = [-1.0, -1.0]
var skin := Color("c9a183")
var sleeve := Color("131318")

static func make(which: int) -> Hand:
	var h := Hand.new()
	h.side = 1 if which == 1 else -1
	var c := CapsuleMesh.new()
	c.radius = 1.0; c.height = 4.0; c.radial_segments = 10; c.rings = 4
	h._mat = StandardMaterial3D.new()
	h._mat.vertex_color_use_as_albedo = true; h._mat.vertex_color_is_srgb = true; h._mat.roughness = 0.8
	# a little light of their own, so you never lose your hands in the dark
	h._mat.emission_enabled = true; h._mat.emission = Color("2a2f3c"); h._mat.emission_energy_multiplier = 0.35
	c.material = h._mat
	h._mm = MultiMesh.new()
	h._mm.transform_format = MultiMesh.TRANSFORM_3D; h._mm.use_colors = true; h._mm.mesh = c; h._mm.instance_count = N
	var mi := MultiMeshInstance3D.new()
	mi.multimesh = h._mm
	h.add_child(mi)
	h.pose(0.0, 0.0, false)
	return h

func dress(skin_: Color, sleeve_: Color) -> void:
	skin = skin_; sleeve = sleeve_
	_curl = [-1.0, -1.0]

## index and rest: 0 open, 1 closed. holding: closed round a weapon whatever the buttons say.
func pose(index: float, rest: float, holding: bool) -> void:
	var a := 0.86 if holding else index
	var b := 0.9 if holding else rest
	a = lerpf(maxf(_curl[0], 0.0), a, 0.4); b = lerpf(maxf(_curl[1], 0.0), b, 0.4)
	if absf(a - _curl[0]) < 0.002 and absf(b - _curl[1]) < 0.002: return
	_curl = [a, b]
	_i = 0
	for f in 4:
		var c: float = a if f == 0 else b
		var z := FZ[f]
		var knuckle := Vector3(0.034, -0.03 + absf(f - 1) * 0.003, z)
		_bone(Vector3(0.038, 0.058, z * 0.62), knuckle, 0.0128, skin)                   # through the palm
		var p := knuckle
		var ang := 0.0
		var lens: Array[float] = [0.043 * FL[f], 0.029 * FL[f], 0.021 * FL[f]]
		var lo: Array[float] = [0.18, 0.2, 0.15]
		var hi: Array[float] = [0.85, 1.45, 1.15]
		for s in 3:
			ang += lerpf(lo[s], hi[s], c)
			var q := p + Vector3(-sin(ang), -cos(ang), (0.0 if c > 0.5 else (f - 1.5) * 0.06 * (1 - c * 2))) * lens[s]
			_bone(p, q, 0.0105 - s * 0.0011, skin)
			p = q
	# the heel of the hand, and the thumb
	_bone(Vector3(0.03, 0.045, 0.012), Vector3(0.03, 0.0, 0.026), 0.0145, skin)
	var t0 := Vector3(0.03, 0.046, -0.02)
	var t1 := Vector3(0.017, 0.012, -0.052).lerp(Vector3(0.012, 0.01, -0.047), b)
	var t2 := Vector3(0.006, -0.016, -0.072).lerp(Vector3(-0.012, -0.012, -0.05), b)
	var t3 := Vector3(-0.002, -0.038, -0.082).lerp(Vector3(-0.022, -0.03, -0.04), b)
	_bone(t0, t1, 0.0145, skin); _bone(t1, t2, 0.0118, skin); _bone(t2, t3, 0.0105, skin)
	# wrist and sleeve
	_bone(Vector3(0.038, 0.05, 0.0), Vector3(0.04, 0.092, 0.024), 0.0225, skin)
	_bone(Vector3(0.04, 0.118, 0.042), Vector3(0.042, 0.205, 0.105), 0.034, sleeve)
	_bone(Vector3(0.04, 0.104, 0.032), Vector3(0.04, 0.11, 0.036), 0.031, sleeve.lightened(0.12))
	while _i < N:
		_mm.set_instance_transform(_i, Transform3D(Basis.from_scale(Vector3.ONE * 0.0001), Vector3(0.036, 0.05, 0))); _i += 1

func _bone(a: Vector3, b: Vector3, r: float, col: Color) -> void:
	a.x *= side; b.x *= side
	var d := b - a
	var l := d.length()
	var y := d / l
	var x := y.cross(Vector3(0, 0, 1))
	if x.length() < 0.01: x = Vector3(1, 0, 0)
	x = x.normalized()
	var z := x.cross(y)
	# the capsule is 4 long with caps of 1: scaled by r across, its length is set so the caps' centres sit on a and b
	_mm.set_instance_transform(_i, Transform3D(Basis(x * r, y * (l / 2 + r) / 2, z * r), (a + b) / 2))
	_mm.set_instance_color(_i, col)
	_i += 1
