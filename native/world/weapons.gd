class_name WeaponModel
extends Node3D
## The padded stake and the cross, as the web game makes them: cardboard tube, a soft red end, and bright tape
## that shows in the dark. Both stand up from their foot. When held, the hand is HOLD metres up the handle.

const HOLD := 0.13
const TIP := 0.78 - HOLD             # from the hand to the middle of the stake's padded end

var kind := ""
var glint: Sprite3D
static var _glow: GradientTexture2D

static func make(kind_: String) -> WeaponModel:
	var w := WeaponModel.new()
	w.kind = kind_
	var tube := _mat(Color("b89a6a"))
	var pad := _mat(Color("9a4038"))
	var tape := StandardMaterial3D.new()
	tape.albedo_color = Look.TAPE; tape.shading_mode = BaseMaterial3D.SHADING_MODE_UNSHADED
	if kind_ == "stake":
		w._cyl(0.035, 0.75, Vector3(0, 0.375, 0), 0.0, tube)
		w._ball(0.075, Vector3(0, 0.78, 0), pad)
		for y in [0.03, 0.6]: w._cyl(0.038, 0.05, Vector3(0, y, 0), 0.0, tape)
	else:
		w._cyl(0.035, 0.62, Vector3(0, 0.31, 0), 0.0, tube)
		w._cyl(0.035, 0.38, Vector3(0, 0.43, 0), PI / 2, tube)
		for p in [Vector2(0, 0.02), Vector2(0, 0.6), Vector2(-0.17, 0.43), Vector2(0.17, 0.43)]: w._ball(0.043, Vector3(p.x, p.y, 0), tape)
	if _glow == null:
		_glow = GradientTexture2D.new()
		var gr := Gradient.new()
		gr.offsets = PackedFloat32Array([0.0, 0.3, 1.0]); gr.colors = PackedColorArray([Color(1, 1, 1, 1), Color(1, 1, 1, 0.35), Color(1, 1, 1, 0)])
		_glow.gradient = gr; _glow.fill = GradientTexture2D.FILL_RADIAL; _glow.fill_from = Vector2(0.5, 0.5); _glow.fill_to = Vector2(1.0, 0.5); _glow.width = 64; _glow.height = 64
	w.glint = Sprite3D.new()
	w.glint.texture = _glow; w.glint.pixel_size = 0.9 / 64; w.glint.billboard = BaseMaterial3D.BILLBOARD_ENABLED; w.glint.modulate = Color(Look.TAPE, 0.4)
	w.glint.position.y = 0.35; w.glint.shaded = false
	w.add_child(w.glint)
	return w

static func _mat(c: Color) -> StandardMaterial3D:
	var m := StandardMaterial3D.new()
	m.albedo_color = c; m.roughness = 0.9
	return m

func _cyl(r: float, h: float, at: Vector3, turn: float, m: Material) -> void:
	var mi := MeshInstance3D.new()
	var c := CylinderMesh.new()
	c.top_radius = r; c.bottom_radius = r; c.height = h; c.radial_segments = 8; c.rings = 1; c.material = m
	mi.mesh = c; mi.position = at; mi.rotation.z = turn
	add_child(mi)

func _ball(r: float, at: Vector3, m: Material) -> void:
	var mi := MeshInstance3D.new()
	var s := SphereMesh.new()
	s.radius = r; s.height = r * 2; s.radial_segments = 10; s.rings = 6; s.material = m
	mi.mesh = s; mi.position = at
	add_child(mi)

## In the wearer's hand: along the handle, out past the thumb.
func seat_in_hand() -> void:
	position = Vector3(0, 0, HOLD); rotation = Vector3(-PI / 2, 0, 0); glint.visible = false

## In a figure's fist: a stake points out along the forearm, a cross stands up.
func seat_in_fist() -> void:
	rotation = Vector3(PI / 2 if kind == "stake" else 0.0, 0, 0)
	position = rotation_basis() * Vector3(0, -HOLD * 0.6, 0); glint.visible = false

func rotation_basis() -> Basis: return Basis.from_euler(rotation)

func lie(at: Vector3, flying: bool, t: float, i: int) -> void:
	position = at + Vector3(0, 0.0 if flying else 0.06, 0)
	rotation = Vector3(t * 14 if flying else 0.0, i * 1.3, t * 5 if flying else PI / 2 - 0.12)
	glint.visible = true; glint.modulate.a = 0.35 + 0.25 * sin(t * 3 + i)

## In first person at a desk, with the jab and the sweep.
func seat_at_desk(me, t: float) -> void:
	glint.visible = false
	var jab: float = sin(minf(1.0, (0.3 - me.reachT) / 0.3) * PI) if me.reachT > 0 else 0.0
	var lift := minf(1.0, me.waveT * 3) if me.waveT > 0 else 0.0
	var wave := sin(t * 13) * lift
	if kind == "stake":
		position = Vector3(0.3 - jab * 0.22, -0.42 + jab * 0.2, -0.55 - jab * 0.6); rotation = Vector3(-0.5 - jab * 0.95, 0, -0.25 + jab * 0.2)
	else:
		position = Vector3(-0.3 + lift * 0.3 + wave * 0.24, -0.5 + lift * 0.2, -0.6 - lift * 0.1); rotation = Vector3(-0.15, 0, 0.1 - wave * 0.5)
