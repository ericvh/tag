class_name DealtCard
extends Node3D
## The card you were dealt, held up in front of you while everyone draws: it comes up face down and turns over.
## The ace of spades is the vampire; anyone else gets a plain card that depends on their number.

const SHOWN := 0.19              # metres wide
var _t := 0.0
var _gone := false
var _pivot: Node3D
var _words: Label3D
var _small: Label3D

class Face extends Control:
	var rank := "A"
	var suit := 0                # 0 hearts, 1 diamonds, 2 clubs, 3 spades
	var back := false
	func _ellipse(c: Vector2, r: float, col: Color) -> void: draw_circle(c, r, col)
	func pip(c: Vector2, s: float, col: Color) -> void:
		if suit == 1:
			draw_colored_polygon(PackedVector2Array([c + Vector2(0, -s), c + Vector2(s * 0.72, 0), c + Vector2(0, s), c + Vector2(-s * 0.72, 0)]), col)
		elif suit == 0:
			for k in [-1, 1]: draw_circle(c + Vector2(k * s * 0.42, -s * 0.32), s * 0.48, col, true, -1, true)
			draw_colored_polygon(PackedVector2Array([c + Vector2(-s * 0.84, -s * 0.08), c + Vector2(s * 0.84, -s * 0.08), c + Vector2(0, s)]), col)
		else:
			if suit == 2:
				for o in [Vector2(0, -0.48), Vector2(-0.48, 0.18), Vector2(0.48, 0.18)]: draw_circle(c + o * s, s * 0.44, col, true, -1, true)
			else:
				for k in [-1, 1]: draw_circle(c + Vector2(k * s * 0.42, s * 0.2), s * 0.46, col, true, -1, true)
				draw_colored_polygon(PackedVector2Array([c + Vector2(-s * 0.82, s * 0.0), c + Vector2(0, -s), c + Vector2(s * 0.82, s * 0.0)]), col)
				draw_rect(Rect2(c + Vector2(-s * 0.3, -s * 0.1), Vector2(s * 0.6, s * 0.4)), col)
			draw_colored_polygon(PackedVector2Array([c + Vector2(-s * 0.3, s), c + Vector2(-s * 0.05, s * 0.1), c + Vector2(s * 0.05, s * 0.1), c + Vector2(s * 0.3, s)]), col)
	func _draw() -> void:
		draw_style_box(Look.box(Color("f3ecdc"), Color("cfc4a8"), 26, 0, 3), Rect2(Vector2.ZERO, size))
		if back:
			draw_style_box(Look.box(Color("3a1518"), Color("8c3b34"), 14, 0, 4), Rect2(Vector2(18, 18), size - Vector2(36, 36)))
			var n := 9
			for i in n:
				for j in 13:
					var c := Vector2(18 + (size.x - 36) * (i + 0.5) / n, 18 + (size.y - 36) * (j + 0.5) / 13)
					draw_colored_polygon(PackedVector2Array([c + Vector2(0, -10), c + Vector2(8, 0), c + Vector2(0, 10), c + Vector2(-8, 0)]), Color("8c3b34"))
			return
		var col := Color("b3261e") if suit < 2 else Color("16130f")
		var f := Look.font("display")
		draw_string(f, Vector2(22, 78), rank, HORIZONTAL_ALIGNMENT_LEFT, -1, 72, col)
		pip(Vector2(46, 112), 20, col)
		pip(size / 2 + Vector2(0, 10), 96 if suit == 3 else 74, col)
		draw_set_transform(size, PI)
		draw_string(f, Vector2(22, 78), rank, HORIZONTAL_ALIGNMENT_LEFT, -1, 72, col)
		pip(Vector2(46, 112), 20, col)
		draw_set_transform(Vector2.ZERO)

func deal(vampire: bool, num: int, others: int) -> void:
	_pivot = Node3D.new()
	add_child(_pivot)
	for back in [false, true]:
		var v := SubViewport.new()
		v.size = Vector2i(300, 420); v.transparent_bg = true; v.disable_3d = true; v.render_target_update_mode = SubViewport.UPDATE_ONCE
		add_child(v)
		var f := Face.new()
		f.size = Vector2(300, 420); f.back = back
		if vampire: f.rank = "A"; f.suit = 3
		else: f.rank = ["7", "9", "4", "J", "2", "10", "5", "Q", "3", "8", "6"][num % 11]; f.suit = num % 3
		v.add_child(f)
		var mi := MeshInstance3D.new()
		var q := QuadMesh.new(); q.size = Vector2(SHOWN, SHOWN * 1.4)
		mi.mesh = q
		mi.material_override = Menu._flat_mat(14)
		mi.material_override.cull_mode = BaseMaterial3D.CULL_BACK
		mi.material_override.albedo_texture = v.get_texture()
		mi.material_override.texture_filter = BaseMaterial3D.TEXTURE_FILTER_LINEAR_WITH_MIPMAPS
		if back: mi.rotation.y = PI
		_pivot.add_child(mi)
	_words = _line("You drew the ace of spades." if vampire else "You drew a plain card.", 62, -0.165, "display", Look.VAMPIRE if vampire else Look.HUMAN)
	_small = _line(("You are the vampire, and nobody else knows. You are number %d." % num) if vampire else ("You are human. One of the other %d is not. You are number %d." % [others, num]), 36, -0.218, "body", Look.MOON)
	position = Vector3(0, 0.03, -0.75)
	step(0.0)

func _line(text: String, size: int, y: float, which: String, color: Color) -> Label3D:
	var l := Label3D.new()
	l.text = text; l.font = Look.font(which); l.font_size = size; l.pixel_size = 0.00065; l.outline_size = 14; l.modulate = color
	l.no_depth_test = true; l.render_priority = 15; l.outline_render_priority = 14; l.position.y = y; l.vertical_alignment = VERTICAL_ALIGNMENT_TOP
	add_child(l)
	return l

func put_away() -> void: _gone = true

## Returns false once it has gone.
func step(dt: float) -> bool:
	_t += dt
	var up := 1.0 - pow(1.0 - clampf(_t / 0.45, 0, 1), 3)
	var turn := smoothstep(0.45, 1.0, _t)
	_pivot.position.y = lerpf(-0.45, 0.0, up)
	_pivot.rotation = Vector3(0, PI * (1.0 - turn), 0.05)
	_words.visible = turn > 0.95; _small.visible = _words.visible
	if _gone: position.y -= dt * 1.4
	return position.y > -0.6
