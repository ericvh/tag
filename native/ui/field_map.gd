class_name FieldMap
extends Control
## The field from above, drawn as the web game's designer draws it (drawPiece and drawMap in site/main.js),
## and the place to paint on it. It only reports the cells touched; the page decides what that means.

signal touched(cell: int, first: bool)
signal lifted

var f := {}
var F := {}
var lava := false
var hover := -1
var _down := false
var _last := -1

static func wood(l: int) -> Color:
	# hsl(38 32% (22 + 7l)%)
	var li := (22 + l * 7) / 100.0
	var v := li + 0.32 * minf(li, 1 - li)
	return Color.from_hsv(38 / 360.0, 2 * (1 - li / v), v)

func show_field(f_: Dictionary, F_: Dictionary) -> void:
	f = f_; F = F_
	queue_redraw()

func _cell(at: Vector2) -> int:
	var x := floori(at.x / size.x * Sim.GW)
	var z := floori(at.y / size.y * Sim.GH)
	return -1 if (x < 0 or z < 0 or x >= Sim.GW or z >= Sim.GH) else z * Sim.GW + x

func _gui_input(e: InputEvent) -> void:
	if e is InputEventMouseButton and e.button_index == MOUSE_BUTTON_LEFT:
		accept_event()
		if e.pressed:
			_down = true; _last = _cell(e.position)
			if _last >= 0: touched.emit(_last, true)
		elif _down:
			_down = false; lifted.emit()
	elif e is InputEventMouseMotion:
		var c := _cell(e.position)
		if _down and c >= 0 and c != _last:
			# a quick stroke skips cells between two reports: fill in the line
			var a := Vector2i(_last % Sim.GW, _last / Sim.GW) if _last >= 0 else Vector2i(c % Sim.GW, c / Sim.GW)
			var b := Vector2i(c % Sim.GW, c / Sim.GW)
			var n := maxi(absi(b.x - a.x), absi(b.y - a.y))
			for i in range(1, n + 1):
				var p := Vector2(a).lerp(Vector2(b), float(i) / n).round()
				touched.emit(int(p.y) * Sim.GW + int(p.x), false)
			_last = c
		if c != hover:
			hover = c; queue_redraw()

func _notification(what: int) -> void:
	if what == NOTIFICATION_MOUSE_EXIT and hover >= 0:
		hover = -1; queue_redraw()

func _draw() -> void:
	draw_rect(Rect2(Vector2.ZERO, size), Color("2b100b") if lava else Color("231b14"))
	if f.is_empty(): return
	var s := size.x / Sim.GW
	for z in range(1, Sim.GH):
		for x in range(1, Sim.GW): draw_rect(Rect2(x * s - 1, z * s - 1, 2, 2), Color(0.894, 0.914, 0.961, 0.14))
	var font := Look.font("bold")
	var n: int = f.t.size()
	for c in n:
		if f.t[c]: piece(self, Vector2(c % Sim.GW, c / Sim.GW) * s, s, f.t[c], f.l[c], f.r[c])
	draw_set_transform_matrix(Transform2D.IDENTITY)
	for c in n:
		var t: int = f.t[c]
		if not t: continue
		var o := Vector2(c % Sim.GW, c / Sim.GW) * s
		# what is underneath: a bar along the bottom for the lower catacomb, one above it for the upper, a ring for a hatch
		var u: int = f.u[c]
		if u:
			var k := 0
			if u & Sim.U_LOWER:
				draw_rect(Rect2(o + Vector2(2, s * 0.8 - 1), Vector2(s - 4, s * 0.2)), _dug(c, k)); draw_rect(Rect2(o + Vector2(2, s - 3), Vector2(s - 4, 2)), Color("d6ee58")); k += 1
			if (u & Sim.U_UPPER) and f.l[c] >= 4:
				draw_rect(Rect2(o + Vector2(2, s * 0.56 - 1), Vector2(s - 4, s * 0.2)), _dug(c, k)); draw_rect(Rect2(o + Vector2(2, s * 0.76 - 3), Vector2(s - 4, 2)), Color("9fd0ff"))
			if u & Sim.U_HATCH:
				draw_rect(Rect2(o + Vector2(s * 0.56, s * 0.1), Vector2(s, s) * 0.34), Color("0d0906")); draw_rect(Rect2(o + Vector2(s * 0.56, s * 0.1), Vector2(s, s) * 0.34), Color("d6ee58"), false, 2.0)
		if t != Sim.T.SWING and t != Sim.T.WALL: draw_string(font, o + Vector2(3, s * 0.42), str(f.l[c]), HORIZONTAL_ALIGNMENT_LEFT, -1, int(s * 0.42), Color(0.08, 0.055, 0.03, 0.85) if f.l[c] > 4 else Color(1, 0.98, 0.92, 0.85))
		if F.is_empty(): continue
		for d in 4:
			var rt: int = F.rail[c * 4 + d]
			if not rt: continue
			var a: Vector2 = o + [Vector2(1, 1.5), Vector2(s - 1.5, 1), Vector2(1, s - 1.5), Vector2(1.5, 1)][d]
			var b: Vector2 = a + (Vector2(s - 2, 0) if d % 2 == 0 else Vector2(0, s - 2))
			var col: Color = [Color.WHITE, Color("f3e2b3"), Color("0d0906"), Color("e4e9f5"), Color("f3e2b3")][rt]
			if rt >= 3: draw_dashed_line(a, b, col, 2.0, 4.0)
			else: draw_line(a, b, col, 3.0 if rt == 2 else 2.0)
	if hover >= 0: draw_rect(Rect2(Vector2(hover % Sim.GW, hover / Sim.GW) * s + Vector2.ONE, Vector2(s - 2, s - 2)), Color("d6ee58"), false, 2.0)

## Dark, or red if nobody can get into it.
func _dug(c: int, k: int) -> Color:
	if not F.is_empty():
		var u: int = F.unode[c * 2 + k]
		if u >= 0 and (not F.nodes[u].open or F.nodes[u].comp != F.mainComp): return Color("d2504a")
	return Color("0d0906")

## One piece, s across, with its corner at o. Used for the map and for the palette's buttons.
static func piece(ci: CanvasItem, o: Vector2, s: float, t: int, l: int, r: int) -> void:
	var T := Sim.T
	var ink := Color(0.08, 0.055, 0.03, 0.55)
	var thin := maxf(1.0, s / 16)
	ci.draw_set_transform(o)
	var turn := func(q: int) -> void: ci.draw_set_transform_matrix(Transform2D(q * PI / 2, o + Vector2(s, s) / 2) * Transform2D(0, Vector2(-s, -s) / 2))
	var line := func(x0: float, y0: float, x1: float, y1: float, col: Color, w: float) -> void: ci.draw_line(Vector2(x0, y0) * s, Vector2(x1, y1) * s, col, w)
	var rect := func(x: float, y: float, w: float, h: float, col: Color) -> void: ci.draw_rect(Rect2(x * s, y * s, w * s, h * s), col)
	match t:
		T.DECK, T.TOWER, T.TURRET, T.RAMP: ci.draw_rect(Rect2(0.5, 0.5, s - 1, s - 1), wood(l))
	match t:
		T.DECK:
			for i in [0.25, 0.5, 0.75]: line.call(0, i, 1, i, ink, thin)
		T.RAMP:
			turn.call(r)
			for y in [0.62, 0.3]: ci.draw_polyline(PackedVector2Array([Vector2(0.22, y + 0.16) * s, Vector2(0.5, y - 0.1) * s, Vector2(0.78, y + 0.16) * s]), Color("1b1408"), maxf(1.5, s / 9))
		T.SLIDE:
			turn.call(r); rect.call(0.14, 0.01, 0.72, 0.98, Color("8796a3"))
			var p := PackedVector2Array()
			for q in [[0.5, 0.14], [0.74, 0.5], [0.58, 0.5], [0.58, 0.86], [0.42, 0.86], [0.42, 0.5], [0.26, 0.5]]: p.append(Vector2(q[0], q[1]) * s)
			ci.draw_colored_polygon(p, Color("1b2530"))
		T.BRIDGE:
			turn.call(r & 1); rect.call(0.1, 0, 0.8, 1, wood(maxi(1, l - 1)))
			for i in 5: line.call(0.1, (i + 0.5) / 5, 0.9, (i + 0.5) / 5, ink, thin)
			for x in [0.08, 0.92]: ci.draw_dashed_line(Vector2(x, 0) * s, Vector2(x, 1) * s, Color("d8c79a"), thin, s / 8)
		T.TUNNEL:
			turn.call(r & 1); rect.call(0, 0, 1, 1, Color("30261b")); rect.call(0, 0, 0.16, 1, wood(l)); rect.call(0.84, 0, 0.16, 1, wood(l)); rect.call(0.4, 0, 0.2, 1, Color(0.894, 0.914, 0.961, 0.16))
		T.TOWER:
			ci.draw_colored_polygon(PackedVector2Array([Vector2(0.5, 0.1) * s, Vector2(0.9, 0.5) * s, Vector2(0.5, 0.9) * s, Vector2(0.1, 0.5) * s]), Color("7a4f3e"))
			line.call(0.1, 0.5, 0.9, 0.5, Color("2a1a12"), thin); line.call(0.5, 0.1, 0.5, 0.9, Color("2a1a12"), thin)
		T.TURRET:
			ci.draw_circle(Vector2(s, s) / 2, s * 0.36, Color("4f6283")); ci.draw_circle(Vector2(s, s) / 2, s * 0.07, Color("e4e9f5"))
			for q in [[0.2, 0.0], [0.62, 0.0], [0.2, 0.86], [0.62, 0.86], [0.0, 0.2], [0.0, 0.62], [0.86, 0.2], [0.86, 0.62]]: rect.call(q[0], q[1], 0.16, 0.14, Color("2a1a12"))
		T.BEAM:
			turn.call(r & 1); rect.call(0.4, 0, 0.2, 1, wood(l + 1))
		T.STUMPS:
			turn.call(r & 1)
			for i in 3: ci.draw_circle(Vector2(0.58 if i & 1 else 0.42, (i + 0.5) / 3) * s, s * 0.15, wood(l + 1))
		T.WALL:
			ci.draw_rect(Rect2(0.5, 0.5, s - 1, s - 1), Color("4a3626")); line.call(0, 0, 1, 1, Color("1d140c"), thin); line.call(1, 0, 0, 1, Color("1d140c"), thin)
		T.NET:
			ci.draw_rect(Rect2(0.5, 0.5, s - 1, s - 1), Color("1b150f"))
			for i in range(0, 4):
				var q := i / 4.0
				line.call(q, 0, 1, 1 - q, Color("d8c79a"), 1.0); line.call(1 - q, 0, 0, 1 - q, Color("d8c79a"), 1.0)
				if i: line.call(0, q, 1 - q, 1, Color("d8c79a"), 1.0); line.call(1, q, q, 1, Color("d8c79a"), 1.0)
			ci.draw_rect(Rect2(s / 18, s / 18, s - s / 9, s - s / 9), wood(l + 1), false, maxf(1.5, s / 9))
		T.BARS:
			turn.call(r & 1)
			for i in 4: line.call(0.24, (i + 0.5) / 4, 0.76, (i + 0.5) / 4, Color("aab0ba"), maxf(1, s / 20))
			for x in [0.24, 0.76]: line.call(x, 0, x, 1, wood(l + 2), maxf(1.5, s / 10))
		T.SWING:
			turn.call(r & 1); line.call(0.5, 0.06, 0.5, 0.94, Color("8a7a5c"), maxf(1, s / 10)); ci.draw_arc(Vector2(s, s) / 2, s * 0.2, 0, TAU, 20, Color("0f1014"), maxf(2, s / 6))
	ci.draw_set_transform_matrix(Transform2D.IDENTITY)
