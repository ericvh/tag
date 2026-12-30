class_name FieldView
extends Node3D
## The playground, drawn from the same compiled field the rules use, so that what is solid to the rules is what
## you see. A port of buildField in site/world.js, piece for piece: planks, picket rails, netting, posts, roofs.
## Everything is one of seven simple shapes, and all of a shape are drawn together (a MultiMesh), so the whole
## field is seven draw calls and the ground.

const H2 := Sim.CELL / 2

var _lists := {}                    # shape -> [transforms, colours]
var _F: Dictionary
var _ground_mat: StandardMaterial3D
var _lava := false
static var _meshes := {}

func _process(dt: float) -> void:
	# lava creeps; it gives no light of its own, so the night stays dark
	if _lava and _ground_mat != null:
		_ground_mat.uv1_offset.x = fposmod(_ground_mat.uv1_offset.x + dt * 0.006, 1.0); _ground_mat.uv1_offset.y = fposmod(_ground_mat.uv1_offset.y + dt * 0.0035, 1.0)

static func _hex(c: int) -> Color: return Color.hex((c << 8) | 0xFF).srgb_to_linear()

static func _wood(k: float, dark := 1.0) -> Color:
	var h := sin(k * 12.9898) * 43758.5453
	var f := h - floorf(h)
	return Color((0.52 + f * 0.16) * dark, (0.40 + f * 0.13) * dark, (0.24 + f * 0.08) * dark)

func _put(list: String, at: Vector3, size: Vector3, col: Color, yaw := 0.0, pitch := 0.0) -> void:
	_lists[list][0].append(Transform3D(Basis.from_euler(Vector3(pitch, yaw, 0), EULER_ORDER_YXZ) * Basis.from_scale(size), at)); _lists[list][1].append(col)

## Placed by its own axes, which may lean: anything that follows a slope.
func _lean(list: String, at: Vector3, ax: Vector3, ay: Vector3, az: Vector3, size: Vector3, col: Color) -> void:
	_lists[list][0].append(Transform3D(Basis(ax * size.x, ay * size.y, az * size.z), at)); _lists[list][1].append(col)

## Something `along` long that lies along an axis piece, and `across` wide.
static func _lie(ew: bool, along: float, high: float, across: float) -> Vector3: return Vector3(along, high, across) if ew else Vector3(across, high, along)

func _nbr(c: int, d: int) -> int: return Sim.nb(_F, c, d)

func _edge_h(c: int, d: int) -> float:
	return Sim.surfH(_F, _F.ox + (c % int(_F.w) + 0.5 + Sim.DX[d] * 0.46) * Sim.CELL, _F.oz + (c / int(_F.w) + 0.5 + Sim.DZ[d] * 0.46) * Sim.CELL)

func _planks(x: float, z: float, h: float, along_x: bool, k: int, n := 5, sag := 0.0) -> void:
	var w := Sim.CELL / n
	for i in n:
		var o := -H2 + w * (i + 0.5)
		var y := h - 0.03 - (sag * sin(PI * (i + 0.5) / n))
		if along_x: _put("box", Vector3(x, y, z + o), Vector3(Sim.CELL, 0.06, w - 0.025), _wood(k * 7 + i))
		else: _put("box", Vector3(x + o, y, z), Vector3(w - 0.025, 0.06, Sim.CELL), _wood(k * 7 + i))

func build(F: Dictionary, ground: String) -> void:
	for ch in get_children(): ch.queue_free()
	_F = F
	for k in ["box", "panel", "net", "cyl", "pyr", "cone", "tire"]: _lists[k] = [[] as Array[Transform3D], [] as Array[Color]]
	for c in F.n:
		if F.t[c] != 0: _cell(F, c)
	_posts(F)
	# border timbers
	var bw: float = F.w * Sim.CELL + 1.2
	var bh: float = F.h * Sim.CELL + 1.2
	for s in [-1, 1]:
		_put("box", Vector3(0, 0.1, s * bh / 2), Vector3(bw, 0.2, 0.2), _wood(s, 0.7)); _put("box", Vector3(s * bw / 2, 0.1, 0), Vector3(0.2, 0.2, bh), _wood(s + 2, 0.7))
	for k in _lists:
		if _lists[k][0].size(): add_child(_multi(k, _lists[k][0], _lists[k][1]))
	add_child(_ground(ground))
	_lists.clear()

func _cell(F: Dictionary, c: int) -> void:
	var CELL := Sim.CELL
	var T := Sim.T
	var t: int = F.t[c]
	var x := Sim.cellX(F, c)
	var z := Sim.cellZ(F, c)
	var h: float = F.l[c] * Sim.LVL
	var r: int = F.r[c]
	var ew := (r & 1) == 1                 # an axis piece running east-west
	var at := Vector3(x, 0, z)
	if t == T.DECK or t == T.TOWER or t == T.TURRET: _planks(x, z, h, (int(F.l[c]) & 1) == 0, c)
	if t == T.BRIDGE: _planks(x, z, h, not ew, c, 7, 0.05)
	if t == T.TUNNEL:
		_planks(x, z, h, ew, c); _planks(x, z, h + 1.78, not ew, c + 3, 4)
		for s in [-1, 1]: _put("box", Vector3(x + (0.0 if ew else s * (H2 - 0.06)), h + 1.69, z + (s * (H2 - 0.06) if ew else 0.0)), _lie(ew, CELL, 0.1, 0.1), _wood(c, 0.8))
	if t == T.TOWER or t == T.TURRET:
		var ph := 2.15 if t == T.TOWER else 2.5
		for sx in [-1, 1]:
			for sz in [-1, 1]: _put("box", Vector3(x + sx * (H2 - 0.09), h + ph / 2, z + sz * (H2 - 0.09)), Vector3(0.12, ph, 0.12), _wood(c + sx + sz * 3, 0.8))
		if t == T.TOWER:
			_put("pyr", Vector3(x, h + ph + 0.6, z), Vector3(CELL * 0.86, 1.2, CELL * 0.86), _hex([0x6a4a3a, 0x4d6278, 0x5a6b4a][c % 3]), PI / 4)
			_put("cone", Vector3(x, h + ph + 1.5, z), Vector3(0.05, 0.7, 0.05), _hex(0x8a8f9a))
			_put("box", Vector3(x + 0.17, h + ph + 1.68, z), Vector3(0.3, 0.17, 0.015), _hex([0xb5483f, 0xd0b04a, 0x4f79b0][c % 3]))
		else:
			_put("cone", Vector3(x, h + ph + 0.85, z), Vector3(CELL * 0.7, 1.7, CELL * 0.7), _hex(0x44546e))
			_put("box", Vector3(x + 0.15, h + ph + 1.9, z), Vector3(0.26, 0.15, 0.015), _hex(0xb5483f))
			_put("cone", Vector3(x, h + ph + 1.85, z), Vector3(0.04, 0.5, 0.04), _hex(0x8a8f9a))
	if t == T.RAMP or t == T.SLIDE: _slope(F, c, t, at, r)
	if t == T.BEAM:
		_put("box", Vector3(x, h - 0.07, z), _lie(ew, CELL, 0.14, 0.32), _wood(c))
		_put("box", Vector3(x, (h - 0.14) / 2, z), Vector3(0.13, maxf(0.05, h - 0.14), 0.13), _wood(c + 1, 0.75))
	if t == T.STUMPS:
		for i in 4:
			var o := -H2 + CELL * (i + 0.5) / 4
			var zz := 0.1 if (i & 1) else -0.1
			var rad := 0.2 + ((c * 3 + i) % 3) * 0.02
			_put("cyl", Vector3(x + (o if ew else zz), h / 2, z + (zz if ew else o)), Vector3(rad, h + ((i * 7 + c) % 3 - 1) * 0.02, rad), _wood(c * 5 + i, 0.9))
	if t == T.WALL:
		var hh: float = (F.l[c] + 4) * Sim.LVL - 0.6
		_put("box", Vector3(x, hh / 2, z), Vector3(CELL * 0.94, hh, CELL * 0.94), _wood(c, 0.72))
		_put("pyr", Vector3(x, hh + 0.35, z), Vector3(CELL * 0.8, 0.7, CELL * 0.8), _hex(0x5b4034), PI / 4)
		_put("box", Vector3(x, hh * 0.55, z + CELL * 0.47), Vector3(0.5, 0.5, 0.03), _hex(0x1a1612))
	if t == T.NET:
		# a preacher trap: a square of cargo netting slung inside a timber frame
		_put("net", Vector3(x, h - 0.07, z), Vector3(CELL - 0.16, CELL - 0.16, 1), Color.WHITE, 0.0, -PI / 2)
		for s in [-1, 1]:
			_put("box", Vector3(x + s * (H2 - 0.05), h - 0.05, z), Vector3(0.1, 0.1, CELL), _wood(c + s, 0.8)); _put("box", Vector3(x, h - 0.05, z + s * (H2 - 0.05)), Vector3(CELL, 0.1, 0.1), _wood(c + s + 5, 0.8))
	if t == T.BARS:
		# two rails overhead with a rung every foot or so, and posts at the ends of the run
		var top := h + 2.05
		for s in [-1, 1]: _put("box", Vector3(x + (0.0 if ew else s * 0.42), top, z + (s * 0.42 if ew else 0.0)), _lie(ew, CELL, 0.07, 0.07), _wood(c + s, 0.8))
		for i in 5:
			var o := -H2 + CELL * (i + 0.5) / 5
			_put("cyl", Vector3(x + (o if ew else 0.0), top, z + (0.0 if ew else o)), Vector3(0.017, 0.84, 0.017), _hex(0x8d9199), 0.0 if ew else PI / 2, PI / 2)
		for e in [-1, 1]:
			var nc := _nbr(c, (1 if e > 0 else 3) if ew else (2 if e > 0 else 0))
			if nc >= 0 and F.t[nc] == T.BARS and (int(F.r[nc]) & 1) == (r & 1): continue
			for s in [-1, 1]: _put("box", Vector3(x + (e * (H2 - 0.05) if ew else s * 0.42), top / 2, z + (s * 0.42 if ew else e * (H2 - 0.05))), Vector3(0.1, top, 0.1), _wood(c + s + e, 0.78))
	if t == T.SWING:
		for s in [-1, 1]:
			_put("box", Vector3(x + (s * 0.62 if ew else 0.0), 1.25, z + (0.0 if ew else s * 0.62)), Vector3(0.13, 2.5, 0.13), _wood(c + s, 0.8))
			_put("box", Vector3(x + (s * 0.16 if ew else 0.0), 1.67, z + (0.0 if ew else s * 0.16)), Vector3(0.02, 1.55, 0.02), _hex(0x6f737a))
		_put("box", Vector3(x, 2.5, z), _lie(ew, 1.5, 0.13, 0.13), _wood(c, 0.8))
		_put("tire", Vector3(x, 0.85, z), Vector3.ONE, _hex(0x1b1d22))
	if F.fl[c] != null: _catacomb(F, c, at, h)
	if Sim.FLAT(t): _edges(F, c, at, h)

func _slope(F: Dictionary, c: int, t: int, at: Vector3, r: int) -> void:
	var CELL := Sim.CELL
	var hb: float = F.hB[c]
	var hf: float = F.hF[c]
	var rise := hf - hb
	var run := Vector3(Sim.DX[r], 0, Sim.DZ[r])
	var ax := (run * CELL + Vector3(0, rise, 0))
	var length := ax.length()
	ax /= length                                                          # up the slope
	var az := Vector3(-Sim.DZ[r], 0, Sim.DX[r])                           # across it
	var ay := az.cross(ax).normalized()
	if ay.y < 0: ay = -ay
	var mid := at + Vector3(0, (hb + hf) / 2, 0)
	if t == Sim.T.SLIDE:
		_lean("box", mid - ay * 0.03, ax, ay, az, Vector3(length, 0.05, CELL - 0.34), _hex(0x8796a3))
		for s in [-1, 1]: _lean("box", mid + az * s * (H2 - 0.13) + Vector3(0, 0.12, 0), ax, ay, az, Vector3(length, 0.34, 0.07), _wood(c + s, 0.85))
		return
	if absf(rise) > 1.05:
		# cargo net between two rails
		_lean("net", mid + Vector3(0, 0.02, 0), az, ax, ay, Vector3(CELL - 0.2, length, 1), Color.WHITE)
		for s in [-1, 1]: _lean("box", mid + az * s * (H2 - 0.07) - Vector3(0, 0.04, 0), ax, ay, az, Vector3(length, 0.12, 0.12), _wood(c + s, 0.8))
		for u in [0.02, 0.98]: _lean("box", at + run * (u - 0.5) * CELL + Vector3(0, hb + rise * u - 0.04, 0), ax, ay, az, Vector3(0.1, 0.1, CELL - 0.1), _wood(c + u, 0.8))
	else:
		_lean("box", mid - Vector3(0, 0.03, 0), ax, ay, az, Vector3(length, 0.06, CELL - 0.06), _wood(c))
		for i in range(1, 5):
			var u := i / 5.0
			_lean("box", at + run * (u - 0.5) * CELL + Vector3(0, hb + rise * u + 0.015, 0), ax, ay, az, Vector3(0.05, 0.035, CELL - 0.25), _wood(c + i, 0.8))
	# side rails follow the slope, pickets stay upright
	for s in [-1, 1]:
		var d := (r + (1 if s > 0 else 3)) & 3
		if F.rail[c * 4 + d] != 1: continue
		var o := Vector3(Sim.DX[d], 0, Sim.DZ[d]) * (H2 - 0.04)
		_lean("panel", mid + o + Vector3(0, 0.5, 0), ax, Vector3.UP, az, Vector3(length, 0.9, 1), Color.WHITE)
		_lean("box", mid + o + Vector3(0, 0.98, 0), ax, ay, az, Vector3(length, 0.07, 0.09), _wood(c + d, 0.85))

## A floor for every storey, boards on every side that is not a doorway, and a trapdoor and ladder at a hatch.
func _catacomb(F: Dictionary, c: int, at: Vector3, h: float) -> void:
	var CELL := Sim.CELL
	var fl: Array = F.fl[c]
	for k in fl.size():
		var lo: float = fl[k]
		var hi: float = F.ct[c][k]
		var lid: bool = hi < h - 0.01 and not (k + 1 < fl.size())
		_put("box", at + Vector3(0, lo - 0.035, 0), Vector3(CELL, 0.07, CELL), _wood(c * 3 + k, 0.13))
		if lid: _put("box", at + Vector3(0, hi - 0.05, 0), Vector3(CELL, 0.1, CELL), _wood(c * 3 + k + 1, 0.08))
		for d in 4:
			var ns := (d & 1) == 0
			var out := Vector3(Sim.DX[d], 0, Sim.DZ[d])
			var e := at + out * (H2 - 0.025)
			var yaw := 0.0 if ns else PI / 2
			var nc := _nbr(c, d)
			if lid and (_edge_h(nc, (d + 2) & 3) if nc >= 0 else 0.0) < h - 0.3: _put("box", e + Vector3(0, (hi + h - 0.13) / 2, 0), Vector3(CELL, h - 0.13 - hi, 0.05), _wood(c * 4 + d + 7, 0.66), yaw)
			if not F.uopen[(c * 4 + d) * 2 + k]:                      # boards: weathered outside, black as a cellar inside
				_put("box", e + out * 0.012 + Vector3(0, (lo + hi) / 2 - 0.05, 0), Vector3(CELL, hi - lo + 0.1, 0.025), _wood(c * 4 + d + k, 0.66), yaw)
				_put("box", e - out * 0.012 + Vector3(0, (lo + hi) / 2 - 0.05, 0), Vector3(CELL, hi - lo + 0.1, 0.025), _wood(c * 4 + d + k, 0.07), yaw)
			elif not (nc >= 0 and F.fl[nc] != null):
				for s in [-1, 1]: _put("box", e + Vector3(s * (H2 - 0.06) if ns else 0.0, (lo + hi) / 2 - 0.06, 0.0 if ns else s * (H2 - 0.06)), Vector3(0.1, hi - lo - 0.1, 0.1), _wood(c + d + s, 0.7))
	if not F.hatch[c]: return
	_put("box", at + Vector3(0, h + 0.012, 0), Vector3(0.74, 0.02, 0.74), _hex(0x16110d))
	for s in [-1, 1]:
		_put("box", at + Vector3(s * 0.39, h + 0.02, 0), Vector3(0.05, 0.05, 0.83), _wood(c + s, 0.6)); _put("box", at + Vector3(0, h + 0.02, s * 0.39), Vector3(0.83, 0.05, 0.05), _wood(c + s + 2, 0.6))
	_put("cyl", at + Vector3(0, h + 0.03, 0.26), Vector3(0.05, 0.012, 0.05), _hex(0x8d9199))
	var lb: float = fl[0]
	var lt := h - 0.06
	for s in [-1, 1]: _put("box", at + Vector3(s * 0.2, (lb + lt) / 2, -0.3), Vector3(0.05, lt - lb, 0.05), _wood(c + s + 9, 0.8))
	var y := lb + 0.25
	while y < lt - 0.05:
		_put("box", at + Vector3(0, y, -0.3), Vector3(0.4, 0.04, 0.04), _wood(c + y * 10, 0.85)); y += 0.28

## Risers, skirts and railings round a flat piece.
func _edges(F: Dictionary, c: int, at: Vector3, h: float) -> void:
	var CELL := Sim.CELL
	var fl = F.fl[c]
	for d in 4:
		var nc := _nbr(c, d)
		var nh := _edge_h(nc, (d + 2) & 3) if nc >= 0 else 0.0
		if nc >= 0 and F.t[nc] == Sim.T.WALL: continue
		var drop := h - nh
		var ns := (d & 1) == 0
		var out := Vector3(Sim.DX[d], 0, Sim.DZ[d])
		var e := at + out * H2
		var yaw := 0.0 if ns else PI / 2
		if drop > 0.03:
			if drop <= 0.56: _put("box", e + Vector3(0, h - drop / 2 - 0.03, 0), Vector3(CELL, maxf(0.05, drop - 0.06), 0.04), _wood(c + d, 0.7), yaw)
			else:
				_put("box", e + Vector3(0, h - 0.13, 0), Vector3(CELL, 0.15, 0.05), _wood(c + d, 0.78), yaw)
				if fl == null: _put("panel", e + Vector3(0, nh + (drop - 0.2) / 2, 0), Vector3(CELL, drop - 0.2, 1), _hex(0xb4b4b4), yaw)
				elif not (int(F.u[c]) & 1) and fl[0] - nh > 0.3: _put("panel", e + Vector3(0, nh + (fl[0] - nh - 0.1) / 2, 0), Vector3(CELL, fl[0] - nh - 0.1, 1), _hex(0xb4b4b4), yaw)   # only an upper room: pickets below it
		var i := at + out * (H2 - 0.04) + Vector3(0, h, 0)
		match int(F.rail[c * 4 + d]):
			1:
				_put("panel", i + Vector3(0, 0.5, 0), Vector3(CELL, 0.9, 1), Color.WHITE, yaw); _put("box", i + Vector3(0, 0.98, 0), Vector3(CELL, 0.07, 0.09), _wood(c + d, 0.85), yaw)
			4:
				_put("net", i + Vector3(0, 0.5, 0), Vector3(CELL, 0.9, 1), Color.WHITE, yaw)
				for yy in [0.5, 0.97]: _put("box", i + Vector3(0, yy, 0), Vector3(CELL, 0.04, 0.04), _hex(0xb9a57a), yaw)
			2:
				for k in 4: _put("box", i + Vector3(0, 0.2 + k * 0.42, 0), Vector3(CELL, 0.3, 0.04), _wood(c * 4 + d + k, 0.82), yaw)
			3:
				_put("box", i + Vector3(0, 0.31, 0), Vector3(CELL, 0.62, 0.1), _wood(c + d, 0.8), yaw)
				for s in [-1, 1]: _put("box", i + Vector3(s * 0.42 if ns else 0.0, 0.81, 0.0 if ns else s * 0.42), Vector3(0.38, 0.38, 0.1) if ns else Vector3(0.1, 0.38, 0.38), _wood(c + d + s, 0.8))

## Posts at the corners of the grid wherever a deck needs holding up.
func _posts(F: Dictionary) -> void:
	var w: int = F.w
	var hgt: int = F.h
	for iz in hgt + 1:
		for ix in w + 1:
			var hi := 0.0
			var lo := 99.0
			var rail := false
			var n := 0
			for q in [[-1, -1, 1, 2], [0, -1, 3, 2], [-1, 0, 1, 0], [0, 0, 3, 0]]:
				var x: int = ix + q[0]
				var z: int = iz + q[1]
				if x < 0 or z < 0 or x >= w or z >= hgt or not Sim.FLAT(F.t[z * w + x]):
					lo = 0.0; continue
				var c := z * w + x
				var hh: float = F.l[c] * Sim.LVL
				n += 1; hi = maxf(hi, hh); lo = minf(lo, hh)
				for d in [q[2], q[3]]:
					if F.rail[c * 4 + d] == 1 or F.rail[c * 4 + d] == 4: rail = true
			if n == 0 or (n == 4 and hi == lo): continue
			var top := hi + (1.1 if rail else 0.02)
			var at := Vector3(F.ox + ix * Sim.CELL, top / 2, F.oz + iz * Sim.CELL)
			_put("box", at, Vector3(0.14, top, 0.14), _wood(ix * 31 + iz, 0.78))
			if rail: _put("pyr", Vector3(at.x, top + 0.05, at.z), Vector3(0.11, 0.1, 0.11), _wood(ix + iz, 0.7), PI / 4)

# =============================== the shapes ===============================

static func _tex(name: String) -> Texture2D:
	var path := "res://art/%s.png" % name
	return load(path) if ResourceLoader.exists(path) else null

static func _mat(tex := "", cut := false) -> StandardMaterial3D:
	var m := StandardMaterial3D.new()
	m.vertex_color_use_as_albedo = true; m.roughness = 1.0; m.metallic_specular = 0.0
	m.diffuse_mode = BaseMaterial3D.DIFFUSE_LAMBERT
	m.texture_filter = BaseMaterial3D.TEXTURE_FILTER_LINEAR_WITH_MIPMAPS_ANISOTROPIC if tex == "grain" else BaseMaterial3D.TEXTURE_FILTER_LINEAR_WITH_MIPMAPS
	if tex != "": m.albedo_texture = _tex(tex)
	if cut:
		m.transparency = BaseMaterial3D.TRANSPARENCY_ALPHA_SCISSOR; m.alpha_scissor_threshold = 0.4; m.cull_mode = BaseMaterial3D.CULL_DISABLED
	return Cine.dress(m, "wood" if tex == "grain" else ("ground" if tex in ["mulch", "lava"] else "field"))

## A box one across with the whole picture on every face, as three.js has it.
static func _unit_box() -> ArrayMesh:
	var st := SurfaceTool.new()
	st.begin(Mesh.PRIMITIVE_TRIANGLES)
	for f in [[Vector3.RIGHT, Vector3.BACK], [Vector3.LEFT, Vector3.FORWARD], [Vector3.UP, Vector3.BACK], [Vector3.DOWN, Vector3.FORWARD], [Vector3.BACK, Vector3.LEFT], [Vector3.FORWARD, Vector3.RIGHT]]:
		var n: Vector3 = f[0]
		var u: Vector3 = f[1]
		var v := n.cross(u)
		for q in [[-1, -1], [1, 1], [1, -1], [-1, -1], [-1, 1], [1, 1]]:
			st.set_normal(n); st.set_uv(Vector2(q[0] * 0.5 + 0.5, 0.5 - q[1] * 0.5)); st.add_vertex((n + u * q[0] + v * q[1]) * 0.5)
	return st.commit()

static func _mesh(kind: String) -> Mesh:
	if _meshes.has(kind): return _meshes[kind]
	var m: Mesh
	match kind:
		"box":
			m = _unit_box(); m.surface_set_material(0, _mat("grain"))
		"panel", "net":
			var q := QuadMesh.new(); q.material = _mat("pickets" if kind == "panel" else "net", true); m = q
		"tire":
			var t := TorusMesh.new(); t.inner_radius = 0.19; t.outer_radius = 0.41; t.rings = 16; t.ring_segments = 8; t.material = _mat(); m = t
		_:
			var cy := CylinderMesh.new()
			cy.top_radius = 1.0 if kind == "cyl" else 0.0; cy.bottom_radius = 1.0; cy.height = 1.0; cy.rings = 1
			cy.radial_segments = 9 if kind == "cyl" else (4 if kind == "pyr" else 12); cy.material = _mat("grain" if kind == "cyl" else ""); m = cy
	_meshes[kind] = m
	return m

func _multi(kind: String, xf: Array[Transform3D], col: Array[Color]) -> MultiMeshInstance3D:
	var mm := MultiMesh.new()
	mm.transform_format = MultiMesh.TRANSFORM_3D; mm.use_colors = true; mm.mesh = _mesh(kind); mm.instance_count = xf.size()
	for i in xf.size():
		mm.set_instance_transform(i, xf[i]); mm.set_instance_color(i, col[i])
	var mi := MultiMeshInstance3D.new()
	mi.multimesh = mm
	return mi

func _ground(kind: String) -> MeshInstance3D:
	_lava = kind == "lava"
	var plane := PlaneMesh.new()
	plane.size = Vector2(170, 170)
	var m := _mat("lava" if _lava else "mulch")
	m.vertex_color_use_as_albedo = false
	m.albedo_color = Color("a8a8a8") if _lava else Color("9a9a9a")
	m.uv1_scale = Vector3.ONE * (22 if _lava else 34)
	m.texture_filter = BaseMaterial3D.TEXTURE_FILTER_LINEAR_WITH_MIPMAPS_ANISOTROPIC
	plane.material = m
	_ground_mat = m
	var mi := MeshInstance3D.new()
	mi.mesh = plane
	return mi
