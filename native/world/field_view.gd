class_name FieldView
extends Node3D
## The playground, drawn from the same compiled field the rules use, so that what is solid to the
## rules is what you see. Everything is boxes (and pyramids for roofs) in two MultiMeshes: two
## draw calls for the whole field, which is what a headset wants.

const C_TOP := Color("7a5c3a")
const C_TOP2 := Color("6e5334")
const C_SIDE := Color("4b3724")
const C_POST := Color("37281a")
const C_RAIL := Color("6a5133")
const C_ROPE := Color("b09a62")
const C_ROOF := [Color("2f4b78"), Color("2f6b4a"), Color("7a3a2c")]
const C_TUNNEL := Color("4e3e2b")
const C_NET := Color("b8b196")
const C_METAL := Color("8a8c90")
const C_TIRE := Color("131316")
const C_SLIDE := Color("8f99a6")
const C_HUT := Color("5a4530")
const C_FLOOR := Color("2b2118")
const C_HATCH := Color("17110c")

var _xf: Array[Transform3D] = []
var _col: Array[Color] = []
var _rxf: Array[Transform3D] = []
var _rcol: Array[Color] = []

func _box(center: Vector3, size: Vector3, color: Color, basis := Basis.IDENTITY) -> void:
	_xf.append(Transform3D(basis.scaled_local(size), center)); _col.append(color)

func _roof(center: Vector3, width: float, height: float, color: Color) -> void:
	# the pyramid mesh is one high, with a base one across
	_rxf.append(Transform3D(Basis.IDENTITY.scaled(Vector3(width, height, width)), center + Vector3(0, height / 2, 0))); _rcol.append(color)

static func _top_of(F: Dictionary, c: int, d: int) -> float:
	# how high the neighbouring cell stands along the edge it shares with us
	if c < 0: return 0.0
	var t: int = F.t[c]
	if Sim.FLAT(t): return F.l[c] * Sim.LVL
	if t == Sim.T.WALL: return (F.l[c] + 4) * Sim.LVL
	if Sim.SLOPE(t): return Sim.edgeH(F, c, d)
	return 0.0

func _edge(x: float, z: float, d: int, y0: float, y1: float, thick: float, color: Color, inset := 0.03, length := Sim.CELL) -> void:
	if y1 - y0 < 0.02: return
	var off: float = Sim.CELL / 2 - inset
	var size := Vector3(length, y1 - y0, thick) if (d & 1) == 0 else Vector3(thick, y1 - y0, length)
	_box(Vector3(x + Sim.DX[d] * off, (y0 + y1) / 2, z + Sim.DZ[d] * off), size, color)

func build(F: Dictionary, ground: String) -> void:
	for ch in get_children(): ch.queue_free()
	_xf.clear(); _col.clear(); _rxf.clear(); _rcol.clear()
	var CELL: float = Sim.CELL
	var LVL: float = Sim.LVL
	for c in F.n:
		var t: int = F.t[c]
		if t == 0: continue
		var x := Sim.cellX(F, c)
		var z := Sim.cellZ(F, c)
		var H: float = F.l[c] * LVL
		var r: int = F.r[c]
		var ew := (r & 1) == 1                 # an axis piece running east-west
		var tint := C_TOP if ((c * 7 + c / F.w * 3) % 3) else C_TOP2
		if Sim.FLAT(t):
			_box(Vector3(x, H - 0.05, z), Vector3(CELL, 0.1, CELL), C_NET if t == Sim.T.NET else (C_TUNNEL if t == Sim.T.TUNNEL else tint))
			var fl = F.fl[c]
			if fl != null:
				for k in fl.size(): _box(Vector3(x, fl[k] - 0.03, z), Vector3(CELL, 0.06, CELL), C_FLOOR)
			for d in 4:
				var nc := Sim.nb(F, c, d)
				var nh := _top_of(F, nc, (d + 2) & 3)
				if fl == null:
					if nh < H - 0.15: _edge(x, z, d, nh, H - 0.1, 0.06, C_SIDE)
				else:
					# boards round a catacomb, except where there is a way in on this level
					for k in fl.size():
						var y0: float = fl[k]
						var y1: float = F.ct[c][k] - Sim.CEIL
						if F.uopen[(c * 4 + d) * 2 + k]: continue
						if nc >= 0 and F.fl[nc] != null and nh >= H - 0.15: continue      # two crypts side by side under one deck with no way between: one wall is enough
						_edge(x, z, d, y0, y1, 0.06, C_SIDE)
					_edge(x, z, d, 0.0, fl[0], 0.06, C_SIDE)
			if F.hatch[c]:
				_box(Vector3(x, H + 0.006, z), Vector3(0.74, 0.012, 0.74), C_HATCH)
				for s in [-0.22, 0.22]: _box(Vector3(x + s, H / 2, z + 0.3), Vector3(0.04, H, 0.04), C_RAIL)
				var ry := 0.25
				while ry < H:
					_box(Vector3(x, ry, z + 0.3), Vector3(0.44, 0.035, 0.035), C_RAIL); ry += 0.28
			if t == Sim.T.TOWER:
				for sx in [-1, 1]:
					for sz in [-1, 1]: _box(Vector3(x + sx * (CELL / 2 - 0.07), H + 1.05, z + sz * (CELL / 2 - 0.07)), Vector3(0.12, 2.1, 0.12), C_POST)
				_roof(Vector3(x, H + 2.1, z), CELL * 1.2, 1.2, C_ROOF[c % 3])
				_box(Vector3(x, H + 3.5, z), Vector3(0.05, 0.5, 0.05), C_POST)
			if t == Sim.T.TUNNEL:
				_box(Vector3(x, H + 1.92, z), Vector3(CELL, 0.08, CELL), C_TUNNEL)
		elif Sim.SLOPE(t):
			var hB: float = F.hB[c]
			var hF: float = F.hF[c]
			var fwd := Vector3(Sim.DX[r] * CELL, hF - hB, Sim.DZ[r] * CELL)
			var L := fwd.length()
			var zaxis := fwd / L
			var xaxis := Vector3.UP.cross(zaxis).normalized()
			var yaxis := zaxis.cross(xaxis)
			var b := Basis(xaxis, yaxis, zaxis)
			var slide := t == Sim.T.SLIDE
			var steep := not slide and absf(hF - hB) > 1.05
			var mid := Vector3(x, (hB + hF) / 2, z)
			_box(mid - yaxis * 0.04, Vector3(1.0 if slide else CELL, 0.08, L), C_SLIDE if slide else (C_NET if steep else tint), b)
			if slide:
				for s in [-1, 1]: _box(mid + xaxis * (s * 0.52) + yaxis * 0.05, Vector3(0.05, 0.2, L), C_METAL, b)
			elif not steep:
				var k := 0.2
				while k < L - 0.1:                                  # cleats
					_box(mid + zaxis * (k - L / 2) + yaxis * 0.02, Vector3(CELL - 0.2, 0.04, 0.05), C_RAIL, b); k += 0.32
			# boarded in underneath: a ramp is as solid as a deck to anyone on the ground
			var lowh := minf(hB, hF)
			if lowh > 0.15: _box(Vector3(x, lowh / 2 - 0.05, z), Vector3(CELL, lowh - 0.1, CELL), C_SIDE)
		elif t == Sim.T.BEAM:
			_box(Vector3(x, H - 0.06, z), Vector3(CELL, 0.12, 0.44) if ew else Vector3(0.44, 0.12, CELL), tint)
			_box(Vector3(x, (H - 0.12) / 2, z), Vector3(0.14, H - 0.12, 0.14), C_POST)
		elif t == Sim.T.STUMPS:
			for s in [-0.5, 0.0, 0.5]: _box(Vector3(x + (s if ew else 0.0), H / 2, z + (0.0 if ew else s)), Vector3(0.46, H, 0.46), C_POST if s == 0.0 else C_SIDE)
		elif t == Sim.T.WALL:
			var hh: float = (F.l[c] + 4) * LVL
			_box(Vector3(x, hh / 2, z), Vector3(CELL, hh, CELL), C_HUT)
			_roof(Vector3(x, hh, z), CELL * 1.1, 0.8, C_ROOF[(c + 1) % 3])
		elif t == Sim.T.SWING:
			var ax := Vector3(1, 0, 0) if ew else Vector3(0, 0, 1)
			var acr := Vector3(0, 0, 1) if ew else Vector3(1, 0, 0)
			for s in [-0.62, 0.62]: _box(Vector3(x, 1.275, z) + ax * s, Vector3(0.12, 2.55, 0.12), C_POST)
			_box(Vector3(x, 2.5, z), Vector3(1.6, 0.12, 0.12) if ew else Vector3(0.12, 0.12, 1.6), C_POST)
			for s in [-0.14, 0.14]: _box(Vector3(x, 1.72, z) + acr * s, Vector3(0.025, 1.56, 0.025), C_METAL)
			_box(Vector3(x, 0.8, z), Vector3(0.72, 0.2, 0.72), C_TIRE)
		elif t == Sim.T.BARS:
			var hb: float = H + 2.0
			var ax := Vector3(1, 0, 0) if ew else Vector3(0, 0, 1)
			var acr := Vector3(0, 0, 1) if ew else Vector3(1, 0, 0)
			for s in [-0.3, 0.3]: _box(Vector3(x, hb, z) + acr * s, (Vector3(CELL, 0.05, 0.05) if ew else Vector3(0.05, 0.05, CELL)), C_METAL)
			for i in 5: _box(Vector3(x, hb, z) + ax * ((i - 2) * 0.3), (Vector3(0.035, 0.035, 0.62) if ew else Vector3(0.62, 0.035, 0.035)), C_METAL)
			for e in [-1, 1]:
				var nc := Sim.nb(F, c, (1 if e > 0 else 3) if ew else (2 if e > 0 else 0))
				if nc >= 0 and F.t[nc] == Sim.T.BARS: continue
				for s in [-0.3, 0.3]: _box(Vector3(x, hb / 2, z) + ax * (e * (CELL / 2 - 0.05)) + acr * s, Vector3(0.07, hb, 0.07), C_METAL)
		# what stands along the edges: 1 picket rail, 2 tunnel wall, 3 battlement, 4 rope
		if Sim.FLAT(t) or Sim.SLOPE(t):
			for d in 4:
				var rt: int = F.rail[c * 4 + d]
				if rt == 0: continue
				var base: float = F.railBase[c * 4 + d]
				if rt == 1:
					_edge(x, z, d, base + 0.94, base + 1.0, 0.06, C_RAIL); _edge(x, z, d, base + 0.45, base + 0.5, 0.04, C_RAIL)
					for i in 5:
						var s := (i - 2) * 0.33
						_box(Vector3(x + Sim.DX[d] * (CELL / 2 - 0.03) + (s if (d & 1) == 0 else 0.0), base + 0.5, z + Sim.DZ[d] * (CELL / 2 - 0.03) + (0.0 if (d & 1) == 0 else s)), Vector3(0.05, 1.0, 0.05), C_RAIL)
				elif rt == 2: _edge(x, z, d, base, base + 1.9, 0.06, C_TUNNEL)
				elif rt == 3:
					_edge(x, z, d, base, base + 0.75, 0.14, C_SIDE, 0.07)
					for s in [-0.5, 0.0, 0.5]: _box(Vector3(x + Sim.DX[d] * (CELL / 2 - 0.07) + (s if (d & 1) == 0 else 0.0), base + 0.95, z + Sim.DZ[d] * (CELL / 2 - 0.07) + (0.0 if (d & 1) == 0 else s)), Vector3(0.3, 0.4, 0.14) if (d & 1) == 0 else Vector3(0.14, 0.4, 0.3), C_SIDE)
				elif rt == 4:
					_edge(x, z, d, base + 0.97, base + 1.0, 0.03, C_ROPE); _edge(x, z, d, base + 0.52, base + 0.55, 0.03, C_ROPE)
					for s in [-1, 1]: _box(Vector3(x + Sim.DX[d] * (CELL / 2 - 0.03) + (s * (CELL / 2 - 0.04) if (d & 1) == 0 else 0.0), base + 0.52, z + Sim.DZ[d] * (CELL / 2 - 0.03) + (0.0 if (d & 1) == 0 else s * (CELL / 2 - 0.04))), Vector3(0.07, 1.05, 0.07), C_POST)
	var wood := StandardMaterial3D.new()
	wood.vertex_color_use_as_albedo = true; wood.roughness = 0.95
	var boxes := BoxMesh.new(); boxes.material = wood
	add_child(_multi(boxes, _xf, _col))
	var pyr := CylinderMesh.new()
	pyr.top_radius = 0.0; pyr.bottom_radius = 0.7071; pyr.height = 1.0; pyr.radial_segments = 4; pyr.rings = 1; pyr.material = wood
	var roofs := _multi(pyr, _rxf, _rcol)
	roofs.rotation.y = 0.0
	add_child(roofs)
	add_child(_ground(F, ground))

func _multi(mesh: Mesh, xf: Array[Transform3D], col: Array[Color]) -> MultiMeshInstance3D:
	var mm := MultiMesh.new()
	mm.transform_format = MultiMesh.TRANSFORM_3D; mm.use_colors = true; mm.mesh = mesh; mm.instance_count = xf.size()
	var turn := Basis(Vector3.UP, PI / 4) if mesh is CylinderMesh else Basis.IDENTITY       # square the pyramid up with the grid
	for i in xf.size():
		mm.set_instance_transform(i, Transform3D(xf[i].basis * turn, xf[i].origin)); mm.set_instance_color(i, col[i])
	var mi := MultiMeshInstance3D.new()
	mi.multimesh = mm
	return mi

func _ground(F: Dictionary, kind: String) -> MeshInstance3D:
	var plane := PlaneMesh.new()
	plane.size = Vector2(F.bx * 2 + 60, F.bz * 2 + 60)
	var noise := FastNoiseLite.new()
	noise.noise_type = FastNoiseLite.TYPE_CELLULAR; noise.frequency = 0.045; noise.seed = 7
	var grad := Gradient.new()
	if kind == "lava":      # cooled black crust with dull red in the cracks: lava that does not glow
		grad.offsets = PackedFloat32Array([0.0, 0.5, 0.8, 1.0]); grad.colors = PackedColorArray([Color("5e1c10"), Color("2a0f0a"), Color("17100e"), Color("0f0c0b")])
	else:
		grad.offsets = PackedFloat32Array([0.0, 0.5, 1.0]); grad.colors = PackedColorArray([Color("2a1c12"), Color("4a3422"), Color("5a422c")])
	var tex := NoiseTexture2D.new()
	tex.noise = noise; tex.color_ramp = grad; tex.width = 512; tex.height = 512; tex.seamless = true
	var m := StandardMaterial3D.new()
	m.albedo_texture = tex; m.uv1_scale = Vector3(9, 9, 1); m.roughness = 1.0
	plane.material = m
	var mi := MeshInstance3D.new()
	mi.mesh = plane; mi.position.y = -0.01
	return mi
