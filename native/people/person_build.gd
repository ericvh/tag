class_name PersonBuild
extends RefCounted
## Works out everything there is to draw of one realistic person, as plain arrays, so that it can be done off the
## main thread: the body, eyes, eyebrows, hair and shoes fitted to their shape, and one mesh of everything they wear
## (clothes, hats, glasses, coats, capes). Ported from ../site/people.js (Person) and ../site/people/lib/runtime.js
## (reshape). What is left out to keep a headset fast: the pictures on cloth and all normal maps, the layers of short
## fur (a beard or a buzz cut is painted on the skin instead), eyelashes, teeth, and every expression but a slight smile.

const UP := Vector3(0, 1, 0)
const DOWN := Vector3(0, -1, 0)

static func lin(hex: String) -> Color: return Color.html(hex).srgb_to_linear()
static func v3(c: Color) -> Vector3: return Vector3(c.r, c.g, c.b)
static func ease(t: float) -> float: return t * t * (3 - 2 * t)

## One mesh being put together.
class Part:
	var pos := PackedVector3Array()
	var nor := PackedVector3Array()
	var uv := PackedVector2Array()
	var col := PackedColorArray()
	var bones := PackedInt32Array()
	var weights := PackedFloat32Array()
	var rest := PackedFloat32Array()      # CUSTOM0: where the point is at rest, and what it is
	var index := PackedInt32Array()

	func arrays(k: float, with_uv: bool, with_col: bool) -> Array:
		var a := []
		a.resize(Mesh.ARRAY_MAX)
		var p := pos.duplicate()
		for i in p.size(): p[i] *= k
		a[Mesh.ARRAY_VERTEX] = p; a[Mesh.ARRAY_NORMAL] = nor
		if with_uv: a[Mesh.ARRAY_TEX_UV] = uv
		if with_col: a[Mesh.ARRAY_COLOR] = col
		if rest.size(): a[Mesh.ARRAY_CUSTOM0] = rest
		a[Mesh.ARRAY_BONES] = bones; a[Mesh.ARRAY_WEIGHTS] = weights; a[Mesh.ARRAY_INDEX] = index
		return a

## Triangles as three.js winds them, turned the way Godot wants them.
static func flipped(idx: PackedInt32Array) -> PackedInt32Array:
	var out := idx.duplicate()
	for i in range(0, out.size(), 3):
		var t := out[i + 1]; out[i + 1] = out[i + 2]; out[i + 2] = t
	return out

## A normal for every point, from the triangles that meet there (three.js computeVertexNormals).
static func normals(pos: PackedVector3Array, idx: PackedInt32Array) -> PackedVector3Array:
	var n := PackedVector3Array(); n.resize(pos.size())
	for i in range(0, idx.size(), 3):
		var a := idx[i]; var b := idx[i + 1]; var c := idx[i + 2]
		var f := (pos[c] - pos[b]).cross(pos[a] - pos[b])
		n[a] += f; n[b] += f; n[c] += f
	for i in n.size(): n[i] = n[i].normalized()
	return n

## Sizes of the head and trunk with the body at rest.
class Measure:
	var P: PackedVector3Array
	var joints := {}
	var eye := Vector3.ZERO
	var top := 0.0
	var chin := Vector3(0, 0, -9)
	var brow := {}
	func J(n: String) -> Vector3: return joints[n]
	func ring(y: float, dy: float, mx: float = 9.0) -> Dictionary:
		var x := 0.0; var z0 := 9.0; var z1 := -9.0
		for i in HumanKit.BODY:
			var p := P[i]
			if absf(p.y - y) < dy and absf(p.x) < mx:
				x = maxf(x, absf(p.x)); z0 = minf(z0, p.z); z1 = maxf(z1, p.z)
		return { x = x, z0 = z0, z1 = z1 }
	func at(y: float, mx: float = 9.0) -> Dictionary: return ring(y, 0.02, mx)

## Everything of one person. L: a clean cast look. Returns {} if a part of them is not to be had.
static func build(L: Dictionary, num: int) -> Dictionary:
	if not HumanKit.load_data(): return {}
	var man := HumanKit.man
	var made := HumanKit.look_to_person(L, num)
	var look := HumanKit.clean(made.look)
	var garments: Array = made.garments
	var fit := HumanKit.Fit.new(HumanKit.config(look))
	var mass := fit.build_for(L.weight * ((1.08 if L.outfit == "layers" else 1.0) * 1.05), look.height)
	var hs := fit.height_for(mass, look.height)
	var P := fit.finish(mass, hs[0])
	var k: float = hs[1]
	var f: bool = L.sex == "f"
	var bare: bool = L.outfit == "none"

	# joints, and the skeleton at rest: each bone runs from its head to its tail, +Y down the bone
	var m := Measure.new(); m.P = P
	var rest_world: Array[Transform3D] = []
	for b in man.bones:
		var h := Vector3.ZERO; var t := Vector3.ZERO
		for i in b.head: h += P[i]
		for i in b.tail: t += P[i]
		h /= b.head.size(); t /= b.tail.size()
		m.joints[b.name] = h
		rest_world.append(Transform3D(Basis(Quaternion(UP, (t - h).normalized())), h))

	# a slight smile, which the face keeps
	var Pf := P.duplicate()
	for unit in man.expressions:
		var w: float = { mouthSmile = 0.6, mouthPress = 0.3, eyeSquintLeft = 0.3, eyeSquintRight = 0.3 }.get(man.expressions[unit], 0.0)
		HumanKit.add(Pf, "expr/" + unit, w * 0.3)

	# what is worn, shoes first: high tops shape the trousers over them
	var want := [["eyes", "high-poly"], ["eyebrows", look.brows]]
	if look.hair != "none" and look.hair != "buzz": want.append(["hair", look.hair])
	for g in garments: want.append(["clothes", g])
	var parts := {}                    # slot -> { meta, pos, nor, src }
	var hidden := PackedByteArray(); hidden.resize(P.size())
	var order := []
	for q in want:
		var meta = HumanKit.proxy(q[0], q[1])
		if meta == null:
			if q[0] == "clothes": return {}
			continue
		var src := HumanKit.mesh(meta.file)
		if src.is_empty(): return {}
		for sp in meta.get("deleteVerts", []):
			for i in range(int(sp[0]), int(sp[1]) + 1): hidden[i] = 1
		var slot: String = q[0] if q[0] != "clothes" else ("shoes" if q[1].begins_with("shoes") else meta.get("cloth", "top"))
		parts[slot] = { meta = meta, src = src }
		if slot == "shoes": order.push_front(slot)
		else: order.append(slot)
	for slot in order:
		var part: Dictionary = parts[slot]
		var meta: Dictionary = part.meta
		var src: Dictionary = part.src
		var from := Pf if slot == "eyebrows" else P
		var s := Vector3.ONE
		for c in 3: s[c] = absf(P[int(meta.scale[c][0])][c] - P[int(meta.scale[c][1])][c]) / meta.scale[c][2]
		var r: PackedInt32Array = src.refs
		var w: PackedFloat32Array = src.refw
		var o: PackedFloat32Array = src.offs
		var n := r.size() / 3
		var pos := PackedVector3Array(); pos.resize(n)
		for i in n:
			var j := i * 3
			pos[i] = from[r[j]] * w[j] + from[r[j + 1]] * w[j + 1] + from[r[j + 2]] * w[j + 2] + Vector3(o[j], o[j + 1], o[j + 2]) * s
		if slot == "hair": _hang(pos, look, m.J("Head"))
		elif slot == "top" or slot == "bottom": _cuffs(pos, parts.get("shoes"))
		part.pos = pos
		var nor := normals(pos, src.index)
		if slot == "hair": _round_normals(pos, nor, m.J("Head"))
		if slot == "top" or slot == "bottom":
			_seams(src, nor)
			var puff: float = ({ hoodie = 0.006, trench = 0.006, robe = 0.007, layers = 0.014 }.get(L.outfit, 0.0) if slot == "top" else (0.007 if meta.id == "skirt" else (0.006 if L.outfit == "layers" else 0.0)))
			if puff > 0:
				for i in n: pos[i] += nor[i] * puff
			part.pos = pos
		part.nor = nor
	if not parts.has("eyes"): return {}

	# the eyes, measured
	var ep: PackedVector3Array = parts.eyes.pos
	var en := 0
	for p in ep:
		if p.x > 0:
			m.eye.x += p.x; m.eye.y += p.y; m.eye.z = maxf(m.eye.z, p.z); en += 1
	m.eye.x /= en; m.eye.y /= en
	var H := m.J("Head")
	for i in HumanKit.BODY:
		var p := P[i]
		m.top = maxf(m.top, p.y)
		if absf(p.x) < 0.012 and p.y > H.y - 0.07 and p.y < m.eye.y - 0.075 and p.z - p.y * 0.9 > m.chin.z - m.chin.y * 0.9: m.chin = Vector3(0, p.y, p.z)
	m.brow = m.ring(m.eye.y + 0.062, 0.012)

	# ---- the body: skin wholly under cloth is not drawn, and skin near a collar draws in a little ----
	var B := HumanKit.mesh("body.bin")
	var mh: PackedInt32Array = B.mh
	var full: PackedInt32Array = B.index
	var acc := PackedVector3Array(); acc.resize(P.size())
	for i in range(0, full.size(), 3):
		var a := mh[full[i]]; var b := mh[full[i + 1]]; var c := mh[full[i + 2]]
		var fn := (Pf[b] - Pf[a]).cross(Pf[c] - Pf[a])
		acc[a] += fn; acc[b] += fn; acc[c] += fn
	var A := m.J("LeftArm")
	var Kn := m.J("LeftLeg")
	var U := m.J("LeftUpLeg")
	var garb: String = garments[0]
	var arm_w := 1 if L.outfit == "tank" else (0 if (garb == "jacket" or bare) else 2)
	var skin_hem: float = (Kn.y + 0.075) if (not bare and L.legs == "shorts" and not f) else 9.0
	var skin := Part.new()
	var nb := mh.size()
	skin.pos.resize(nb); skin.nor.resize(nb); skin.rest.resize(nb * 4)
	var under := PackedByteArray(); under.resize(nb)
	for i in nb:
		var p := Pf[mh[i]]
		var nn := acc[mh[i]].normalized()
		var ax := absf(p.x)
		skin.rest[i * 4] = p.x; skin.rest[i * 4 + 1] = p.y; skin.rest[i * 4 + 2] = p.z
		var u := hidden[mh[i]] == 1
		if arm_w == 2 and p.y > A.y - 0.42 and p.y < A.y + (0.16 if ax > 0.1 else 0.06) and ax < A.x + 0.02 and (ax > 0.078 or p.y < A.y - 0.012): u = true
		if arm_w == 1 and p.y > A.y - 0.42 and ax < A.x - 0.014 and Vector2(ax - A.x - 0.045, p.y - A.y + 0.02).length() > 0.096 and ((p.y < A.y + 0.02) if nn.z < 0 else (Vector2(p.x, p.y - A.y - 0.075).length() > 0.103 and p.y < A.y + 0.05)): u = true
		if p.y > skin_hem and p.y < A.y - 0.42 and ax < A.x + 0.03: u = true
		under[i] = 1 if u else 0
		if arm_w > 0: p -= nn * 0.007 * (1.0 - smoothstep(A.y + 0.04, A.y + 0.085, p.y)) * smoothstep(A.y - 0.46, A.y - 0.42, p.y) * (1.0 - smoothstep(A.x, A.x + 0.05, ax))
		skin.pos[i] = p; skin.nor[i] = nn
	var kept := PackedInt32Array()
	for i in range(0, full.size(), 3):
		if not (under[full[i]] == 1 and under[full[i + 1]] == 1 and under[full[i + 2]] == 1): kept.append_array([full[i], full[i + 2], full[i + 1]])
	skin.index = kept; skin.bones = B.joints; skin.weights = B.weights

	# ---- everything worn, in one mesh ----
	var top_c := lin(look.top) if look.top != null else Color(0.005, 0.005, 0.006)
	var bot_c := lin(look.bottom) if look.bottom != null else top_c
	var cloth := Part.new()
	for slot in ["top", "bottom"]:
		if not parts.has(slot): continue
		var part: Dictionary = parts[slot]
		var pos: PackedVector3Array = part.pos
		var nor: PackedVector3Array = part.nor
		var base := cloth.pos.size()
		var c := top_c if slot == "top" else (bot_c * 0.6 if part.meta.id == "skirt" else bot_c)
		cloth.pos.append_array(pos); cloth.nor.append_array(nor)
		cloth.bones.append_array(part.src.joints); cloth.weights.append_array(part.src.weights)
		for i in pos.size():
			cloth.col.append(c)
			cloth.rest.append_array([pos[i].x, pos[i].y, pos[i].z, (2.0 if nor[i].z > 0 else 1.0) if slot == "top" else 3.0])
		var idx: PackedInt32Array = part.src.index
		for i in range(0, idx.size(), 3): cloth.index.append_array([base + idx[i], base + idx[i + 2], base + idx[i + 1]])
	var extra := Extras.new(cloth, m, rest_world)
	extra.all(L, look, f, num)

	var out := { k = k, look = look, L = L, num = num, tall = look.height / 100.0, rest = [], parents = [], names = [] }
	for i in man.bones.size():
		var t := rest_world[i]; t.origin *= k
		out.rest.append(t); out.parents.append(int(man.bones[i].parent)); out.names.append(man.bones[i].name)
	out.skin = skin.arrays(k, false, false); out.skin[Mesh.ARRAY_TEX_UV] = _uv(B.uv)
	out.cloth = cloth.arrays(k, false, true) if cloth.pos.size() else []
	for slot in ["eyes", "eyebrows", "hair", "shoes"]:
		if not parts.has(slot): continue
		var part: Dictionary = parts[slot]
		var q := Part.new()
		q.pos = part.pos; q.nor = part.nor; q.bones = part.src.joints; q.weights = part.src.weights; q.index = flipped(part.src.index)
		out[slot] = q.arrays(k, false, false); out[slot][Mesh.ARRAY_TEX_UV] = _uv(part.src.uv)
		out[slot + "_tex"] = part.meta.get("texture", "")
	# how each surface is to be coloured
	var tone: Dictionary = man.tones[1]
	for q in man.tones:
		if q.id == look.tone: tone = q
	var hair_c := lin(look.hairColor)
	var short := 0.0 if (look.hair == "buzz" or look.hair == "none") else 1.0
	out.skin_set = { skin = "skins/%s.webp" % fit.c.skin, tint = v3(lin(tone.tint)), lip = v3(lin(look.lip)), lip_k = look.lipK / 100.0, fur = v3(lin(look.beardColor if look.beardColor != null else look.hairColor) * 0.75),
		stubble = ((0.92 if look.beard > 18 else look.beard / 40.0) if not f else 0.0), scalp = 0.25 if L.hair == "mohawk" else (0.0 if look.hair == "none" else (0.92 if look.hair == "buzz" else 0.8 * short)),
		mask = Vector4(m.eye.y, m.eye.x, m.eye.z, 1.0 if L.mask else 0.0),
		censor = Vector4(U.y - 0.15, U.y + 0.075, extra.bust_at() if f else -9.0, A.x + 0.03) if bare else Vector4(),
		tights = (U.y - 0.02) if parts.has("bottom") and parts.bottom.meta.id == "skirt" else -9.0 }
	out.hair_c = v3(hair_c)
	out.brow_c = v3(lin(look.browColor) if look.browColor != null else hair_c * 0.62)
	out.eyes_pic = "eyes/%s.webp" % (look.eyes if look.eyes in man.eyes else "brown")
	out.shoe_c = v3(lin(look.shoeColor))
	out.cloth_set = { pattern = { checker = 1.0, glitter = 2.0 }.get(L.legs, 0.0) if parts.has("bottom") else 0.0, leg = Vector3(U.x, U.z, 0), hem = (Kn.y + 0.045) if (parts.has("bottom") and parts.bottom.meta.id == "shorts_m") else -9.0, arm = Vector4(A.x, A.y, 0, 1.0 if (L.outfit == "tank" and not bare) else 0.0) }
	# what hangs on them that is not part of a mesh: the number, a shirt's picture or words, eyes that glow, a shield
	var chest := A.y - 0.095
	var plain: bool = L.logo.kind != "none" and not (L.outfit in ["jacket", "trench", "layers"]) and not bare
	var signs := []
	var puffed: float = { hoodie = 0.006, trench = 0.006, robe = 0.007, layers = 0.014 }.get(L.outfit, 0.0)
	var front := func(x: float, y: float) -> float: return m.at(y, absf(x) + 0.05).z1 + 0.016 + puffed
	if bare:
		var y := U.y - 0.035
		var w := m.at(y, 0.26)
		signs.append({ kind = "number", bone = "Hips", at = Vector3(0, y, w.z1 + 0.028) * k, size = 0.065 * k, back = false })
		signs.append({ kind = "number", bone = "Hips", at = Vector3(0, y, w.z0 - 0.028) * k, size = 0.065 * k, back = true })
	else:
		var at := Vector3(-0.085, chest - 0.2, 0.038) if plain else (Vector3(0.088, chest + 0.005, 0.034) if garb == "jacket" else Vector3(0, chest, 0.07))
		signs.append({ kind = "number", bone = "Spine2" if at.y > chest - 0.1 else "Spine", at = Vector3(at.x, at.y, front.call(at.x, at.y)) * k, size = at.z * k, back = false })
		signs.append({ kind = "number", bone = "Spine2", at = Vector3(0, chest + 0.03, m.at(chest + 0.03, 0.08).z0 - 0.016) * k, size = 0.07 * k, back = true })
		if plain: signs.append({ kind = "logo", bone = "Spine2", at = Vector3(0, chest + 0.005, front.call(0.0, chest + 0.005)) * k, size = 0.1 * k, back = false })
	out.signs = signs
	out.glow = [Vector3(-m.eye.x, m.eye.y, m.eye.z - 0.0045) * k, Vector3(m.eye.x, m.eye.y, m.eye.z - 0.0045) * k]
	var fa := extra.along("Left")
	fa.origin *= k
	out.shield_at = fa
	out.tris = { skin = kept.size() / 3, cloth = cloth.index.size() / 3 }
	return out

static func _uv(a: PackedFloat32Array) -> PackedVector2Array:
	var out := PackedVector2Array(); out.resize(a.size() / 2)
	for i in out.size(): out[i] = Vector2(a[i * 2], a[i * 2 + 1])
	return out

## Longer or shorter, fuller or flatter: moves the hair's own points (avatar.js #hang).
static func _hang(P: PackedVector3Array, look: Dictionary, H: Vector3) -> void:
	var y0 := H.y + 0.01
	var length: float = look.length / 100.0
	var vol: float = look.volume / 100.0
	var low := 9.0
	for p in P: low = minf(low, p.y)
	var hangs := y0 - low > 0.05
	var c := Vector3(H.x, H.y + 0.085, H.z + 0.015)
	var lift := (vol - 1) + (0.0 if hangs else (length - 1) * 0.16)
	if not hangs and lift == 0.0: return
	for i in P.size():
		var p := P[i]
		if hangs and p.y < y0:
			var d := y0 - p.y
			var kk := clampf(d / 0.08, 0, 1)
			p.y = y0 - d * (1 + (length - 1) * kk)
			if length > 1 and p.z < H.z: p.z -= (length - 1) * d * 0.10
		var up := clampf((p.y - H.y - 0.02) / 0.12, 0, 1) * (0.55 if p.z > H.z + 0.07 else 1.0)
		if up > 0 and lift != 0.0: p += (p - c) * lift * up * Vector3(0.8, 1.1, 0.8)
		P[i] = p

## Trousers go into high tops: below the top of the shoe the legs are drawn in to fit (avatar.js #cuffs).
static func _cuffs(P: PackedVector3Array, shoe) -> void:
	if shoe == null or not shoe.meta.has("rings"): return
	var S: PackedVector3Array = shoe.pos
	var feet := []
	for foot in shoe.meta.rings:
		var rings := []
		for ring in foot:
			var lo := Vector3(9, 9, 9); var hi := Vector3(-9, -9, -9)
			for v in ring:
				lo = lo.min(S[int(v)]); hi = hi.max(S[int(v)])
			rings.append({ c = (lo + hi) / 2, a = (hi.x - lo.x) / 2, b = (hi.z - lo.z) / 2 })
		feet.append(rings)
	for i in P.size():
		var p := P[i]
		var R: Array = feet[0 if p.x > 0 else 1]
		var top: Dictionary = R[3]
		if p.y > top.c.y + 0.10: continue
		var j := 0
		while j < 2 and p.y > R[j + 1].c.y: j += 1
		var lo: Dictionary = R[j]; var hi: Dictionary = R[j + 1]
		var t := clampf((p.y - lo.c.y) / (hi.c.y - lo.c.y), 0, 1)
		var x: float = lerpf(lo.c.x, hi.c.x, t); var z: float = lerpf(lo.c.z, hi.c.z, t)
		var r := Vector2((p.x - x) / (lerpf(lo.a, hi.a, t) * 0.9), (p.z - z) / (lerpf(lo.b, hi.b, t) * 0.84)).length()
		if r <= 1: continue
		var q := clampf((p.y - top.c.y - 0.008) / 0.09, 0, 1)
		var mm := 1 / r + (1 - 1 / r) * q * q * (3 - 2 * q)
		P[i] = Vector3(x + (p.x - x) * mm, p.y, z + (p.z - z) * mm)

## Hair cards are flat; their normals lean out from the middle of the head so that they shade as one round mass.
static func _round_normals(P: PackedVector3Array, N: PackedVector3Array, h: Vector3) -> void:
	var c := Vector3(h.x, h.y + 0.09, h.z + 0.02)
	for i in P.size():
		var d := P[i] - c
		d.y = maxf(-0.02, d.y)
		var s := -0.35 if N[i].dot(d) < 0 else 0.35
		N[i] = (N[i] * s + d.normalized() * 0.65).normalized()

## Points split only where the picture has a seam share a place: one normal for both, so that no seam shows.
static func _seams(src: Dictionary, N: PackedVector3Array) -> void:
	if not src.has("_seams"):
		var first := {}
		var pairs := PackedInt32Array()
		var r: PackedInt32Array = src.refs; var w: PackedFloat32Array = src.refw; var o: PackedFloat32Array = src.offs
		for i in r.size() / 3:
			var j := i * 3
			var key := [r[j], r[j + 1], r[j + 2], roundi(w[j] * 1e4), roundi(w[j + 1] * 1e4), roundi(w[j + 2] * 1e4), roundi(o[j] * 1e5), roundi(o[j + 1] * 1e5), roundi(o[j + 2] * 1e5)]
			if first.has(key): pairs.append_array([i, first[key]])
			else: first[key] = i
		src["_seams"] = pairs
	var q: PackedInt32Array = src["_seams"]
	for i in range(0, q.size(), 2): N[q[i + 1]] += N[q[i]]
	for i in range(q.size() - 2, -1, -2):
		N[q[i + 1]] = N[q[i + 1]].normalized(); N[q[i]] = N[q[i + 1]]

## Hats, glasses, coats, capes and the rest: sheets of cloth made from rows of points, each hung on a bone (or, if it
## is loose, shared between several), all added to the one mesh of what is worn.
class Extras:
	var c: Part
	var m: Measure
	var rw: Array[Transform3D]
	var L: Dictionary
	var look: Dictionary

	func _init(cloth: Part, measure: Measure, rest_world: Array[Transform3D]) -> void:
		c = cloth; m = measure; rw = rest_world

	static func arc(from: float, to: float, n: int, fn: Callable) -> Array:
		var out := []
		for i in n: out.append(fn.call(from + (to - from) * i / (n - 1)))
		return out

	## A sheet from rows of points. skin: a bone's name, or a function (how far down, the point) giving [[bone, how much], ...].
	func sheet(rows: Array, closed: bool, color: Color, skin, xf: Transform3D = Transform3D.IDENTITY) -> void:
		var n: int = rows[0].size()
		var base := c.pos.size()
		var pos := PackedVector3Array()
		var idx := PackedInt32Array()
		for i in rows.size():
			for j in n:
				pos.append(xf * rows[i][j])
				if i > 0 and j > 0:
					var a := (i - 1) * n + j - 1; var b := a + 1; var cc := i * n + j - 1; var d := cc + 1
					idx.append_array([a, cc, b, b, cc, d])
		var nor := PersonBuild.normals(pos, idx)
		if closed:
			for i in rows.size():
				var a := i * n; var b := a + n - 1
				var v := (nor[a] + nor[b]).normalized()
				nor[a] = v; nor[b] = v
		c.pos.append_array(pos); c.nor.append_array(nor)
		for i in rows.size():
			for j in n:
				var p := pos[i * n + j]
				c.col.append(color)
				c.rest.append_array([p.x, p.y, p.z, 0.0])
				if skin is String:
					c.bones.append_array([HumanKit.bone_i[skin], 0, 0, 0]); c.weights.append_array([1.0, 0.0, 0.0, 0.0])
				else:
					var w: Array = skin.call(float(i) / (rows.size() - 1), rows[i][j])
					for q in 4:
						c.bones.append(HumanKit.bone_i[w[q][0]] if q < w.size() else 0); c.weights.append(w[q][1] if q < w.size() else 0.0)
		for i in range(0, idx.size(), 3): c.index.append_array([base + idx[i], base + idx[i + 2], base + idx[i + 1]])

	## A rod from a to b.
	func rod(a: Vector3, b: Vector3, rx: float, ry: float, sides: int, color: Color, bone: String, xf := Transform3D.IDENTITY) -> void:
		var d := (b - a).normalized()
		var side := d.cross(Vector3(0, 1, 0) if absf(d.y) < 0.9 else Vector3(1, 0, 0)).normalized()
		var up := side.cross(d)
		var rows := []
		for e in [a, b]: rows.append(arc(0, TAU, sides + 1, func(q: float): return e + side * cos(q) * rx + up * sin(q) * ry))
		sheet(rows, true, color, bone, xf)

	func torus(R: float, tube: float, radial: int, tubular: int, sweep: float, color: Color, bone: String, xf: Transform3D) -> void:
		var rows := arc(0, sweep, tubular + 1, func(u: float): return arc(0, TAU, radial + 1, func(v: float): return Vector3((R + tube * cos(v)) * cos(u), (R + tube * cos(v)) * sin(u), tube * sin(v))))
		sheet(rows, true, color, bone, xf)

	func box(size: Vector3, at: Vector3, color: Color, bone: String) -> void:
		var h := size / 2
		sheet([[at + Vector3(-h.x, h.y, h.z), at + Vector3(h.x, h.y, h.z)], [at + Vector3(-h.x, -h.y, h.z), at + Vector3(h.x, -h.y, h.z)]], false, color, bone)
		sheet([[at + Vector3(h.x, h.y, -h.z), at + Vector3(-h.x, h.y, -h.z)], [at + Vector3(h.x, -h.y, -h.z), at + Vector3(-h.x, -h.y, -h.z)]], false, color, bone)

	## Where things on a forearm go: near the wrist, pointing down the arm.
	func along(side: String) -> Transform3D:
		var a := m.J(side + "ForeArm")
		var b := m.J(side + "Hand")
		return Transform3D(Basis(Quaternion(DOWN, (b - a).normalized())), a.lerp(b, 0.93))

	## How high the fullest part of the chest is.
	func bust_at() -> float:
		var ay := m.J("LeftArm").y
		var best := -9.0
		var y := ay - 0.12
		var q := ay - 0.2
		while q < ay - 0.05:
			var z: float = m.at(q, 0.15).z1
			if z > best: best = z; y = q
			q += 0.01
		return y

	func all(look_in: Dictionary, person: Dictionary, f: bool, _num: int) -> void:
		L = look_in; look = person
		var eye := m.eye
		var brow := m.brow
		var top := m.top
		var chin := m.chin
		var zc: float = (brow.z0 + brow.z1) / 2
		var zr: float = (brow.z1 - brow.z0) / 2
		var black := PersonBuild.lin(look.top) if look.top != null else Color(0.005, 0.005, 0.006)
		var hair_c := PersonBuild.lin(look.hairColor)
		if L.glasses:
			var frame := PersonBuild.lin("#15151a")
			var z := eye.z + 0.012
			var r := 0.0225
			for s in [-1.0, 1.0]:
				torus(r, 0.0016, 6, 28, TAU, frame, "Head", Transform3D(Basis.from_euler(Vector3(0, s * 0.12, 0)) * Basis.from_scale(Vector3(1.08, 0.88, 1)), Vector3(s * (eye.x + 0.001), eye.y - 0.002, z)))
				rod(Vector3(s * (eye.x + r * 1.05), eye.y + 0.004, z - 0.003), Vector3(s * (brow.x + 0.004), eye.y + 0.006, zc - 0.005), 0.0011, 0.0018, 4, frame, "Head")
			var half := maxf(0.004, 2 * (eye.x - r)) / 2 + 0.0014
			rod(Vector3(-half, eye.y + 0.004, z + 0.001), Vector3(half, eye.y + 0.004, z + 0.001), 0.0014, 0.0014, 6, frame, "Head")
		if L.hair == "beanie":
			var y0 := eye.y + 0.043
			var rx: float = brow.x + 0.009
			var rz := zr + 0.011
			var hgt := top - y0 + 0.022
			var cen := Vector3(0, y0, zc)
			var tilt := func(p: Vector3) -> Vector3: return p + Vector3(0, (p.z - zc - zr) * 0.27, 0)
			var rows := []
			for i in 13:
				var a := i / 12.0 * PI / 2
				var kk := pow(cos(a), 0.62) if i < 12 else 0.0
				var y := pow(sin(a), 1.1)
				rows.append(arc(0, TAU, 33, func(q: float): return tilt.call(Vector3(sin(q) * rx * kk * (1 + 0.012 * sin(q * 5 + i)), y * hgt, cos(q) * rz * kk - y * 0.012) + cen)))
			rows.reverse()
			sheet(rows, true, black * 1.6, "Head")
			var fold := []
			for q in [[-0.006, 0.0005], [-0.004, 0.0045], [0.012, 0.0062], [0.030, 0.0058], [0.036, 0.003], [0.036, -0.002]]:
				fold.append(arc(0, TAU, 33, func(a: float): return tilt.call(Vector3(sin(a) * (rx + q[1]), q[0], cos(a) * (rz + q[1])) + cen)))
			fold.reverse()
			sheet(fold, true, black * 1.6, "Head")
		var N := m.J("Neck")
		if L.hair == "hood":
			var rx: float = brow.x + 0.028
			var rows := []
			var S := [[top + 0.030, 0.10, 0.25], [top + 0.022, 0.55, 0.62], [top + 0.002, 0.82, 0.86], [eye.y + 0.055, 1, 0.98], [eye.y, 1.05, 0.98], [eye.y - 0.06, 1.02, 0.9], [N.y + 0.02, 1.02, 0.86], [N.y - 0.015, 1.25, 0.95], [N.y - 0.045, 1.55, 1.05]]
			var opens := [0.75, 0.82, 0.80, 0.78, 0.76, 0.72, 0.62, 0.42, 0.26]
			for i in S.size():
				var open: float = opens[i]
				var y: float = S[i][0]; var kx: float = S[i][1]; var kz: float = S[i][2]
				rows.append(arc(open, TAU - open, 31, func(q: float):
					var near := minf(q - open, TAU - open - q)
					return Vector3(sin(q) * rx * kx, y - (0.03 * maxf(0.0, cos(q)) if i > 6 else 0.0), cos(q) * (zr + 0.034) * kz + zc - 0.006 - (0.012 * (i - 5) if i > 5 else 0.0) + 0.010 * exp(-near * 9))))
			sheet(rows, false, black, "Head")
		elif L.outfit == "hoodie":                               # the hood, down: a soft roll behind the neck
			var rows := []
			var w := 0.092
			for a in arc(0.55, TAU - 0.55, 27, func(v: float): return v):
				var back: float = (1 - cos(a)) / 2
				var r := 0.017 + 0.026 * pow(back, 1.5)
				rows.append(arc(0, TAU, 11, func(b: float): return Vector3(sin(a) * (w + 0.01 * back + cos(b) * r), N.y - 0.018 - 0.045 * (1 - back) - 0.02 * back + sin(b) * r * (1 + 0.5 * back) - 0.028 * back * back, cos(a) * (w * 0.80 + cos(b) * r) + N.z + 0.006 - 0.02 * back)))
			sheet(rows, true, black, "Spine2")
			var cord := PersonBuild.lin("#77797f")
			for s in [-1.0, 1.0]:
				var b := m.at(N.y - 0.12, 0.05)
				var at := Vector3(s * 0.028, N.y - 0.135, b.z1 + 0.021)
				var d := Basis.from_euler(Vector3(-0.32, 0, s * 0.05)) * Vector3(0, 0.0528, 0)
				rod(at - d, at + d, 0.0028, 0.0028, 5, cord, "Spine2")
		if L.hair == "widehat":
			var felt := PersonBuild.lin("#131317") * 1.4
			var band := PersonBuild.lin("#3a3a42")
			var rx: float = brow.x + 0.011
			var rz := zr + 0.012
			var xf := Transform3D(Basis.from_euler(Vector3(-0.10, 0, 0.03)), Vector3(0, eye.y + 0.05, zc))
			var at := func(r: float, y: float, wave: float = 0.0) -> Array:
				return arc(0, TAU, 49, func(q: float): return Vector3(sin(q) * (rx + r), y + wave * (0.022 * sin(q * 2 + 0.6) + 0.010 * sin(q * 3)), cos(q) * (rz + r)))
			sheet([at.call(-rx + 0.004, 0.118), at.call(-0.04, 0.124), at.call(-0.012, 0.118), at.call(-0.006, 0.10), at.call(0, 0.03), at.call(0.002, 0.004), at.call(0.02, -0.002, 0.1), at.call(0.12, 0.002, 0.5), at.call(0.22, -0.004, 1), at.call(0.27, -0.018, 1.2), at.call(0.268, -0.021, 1.2), at.call(0.12, -0.003, 0.5), at.call(0.002, -0.006)], true, felt, "Head", xf)
			sheet([at.call(0.0015, 0.032), at.call(0.0035, 0.030), at.call(0.0045, 0.006), at.call(0.003, 0.004)], true, band, "Head", xf)
		if L.hair == "mohawk":                                   # a strip of standing hair down the middle of a shaved head
			var cy := eye.y + 0.035
			var ry := top - cy
			var rows := []
			for i in 15:
				var a := lerpf(0.95, -1.9, i / 14.0)                 # from above the forehead, over the top, down to the nape
				var edge := sin(i / 14.0 * PI)
				var out := Vector3(0, cos(a), sin(a))
				var on := Vector3(0, cy + cos(a) * ry, zc + sin(a) * (zr + 0.004)) - out * 0.006
				var tip := on + out * (0.018 + 0.062 * pow(edge, 0.5))
				rows.append([on + Vector3(-0.016, 0, 0), tip + Vector3(-0.003, 0, 0), tip + Vector3(0.003, 0, 0), on + Vector3(0.016, 0, 0)])
			sheet(rows, false, hair_c * 1.6, "Head")
		if L.beard == "chin":
			var rows := []
			for i in 13:
				var t := i / 12.0
				var r := 0.0105 * pow(1 - t, 0.7) * (0.85 + 0.3 * sin(t * 3)) + 0.0006
				rows.append(arc(0, TAU, 21, func(q: float): return Vector3(chin.x + sin(q) * r * (1 + 0.3 * sin(q * 5 + t * 6)), chin.y + 0.004 - t * 0.15, chin.z - 0.010 + cos(q) * r + 0.012 * sin(t * 2.4))))
			sheet(rows, true, hair_c * 1.3, "Head")
		# coats, robes and capes: cloth that hangs from the trunk and goes with the thighs
		var H := m.J("Hips"); var K := m.J("LeftLeg"); var F := m.J("LeftFoot")
		var skirt := func(y0: float, y1: float, flare: float, color: Color, more: float = 0.0) -> void:
			var w := m.at(y0, 0.26)
			var hip := m.at(H.y - 0.06, 0.28)
			var rows := []
			for i in 13:
				var t := i / 12.0
				var y := y0 + (y1 - y0) * t
				var kk := PersonBuild.ease(minf(1.0, t * 3))
				var rx: float = lerpf(w.x, hip.x + 0.012, kk) + 0.016 + more + flare * t
				var z1: float = lerpf(w.z1, hip.z1, kk); var z0: float = lerpf(w.z0, hip.z0, kk)
				var rr := (z1 - z0) / 2 + 0.018 + more + flare * t * 0.9
				var zm := (z0 + z1) / 2
				rows.append(arc(0.10, TAU - 0.04, 45, func(q: float):
					var ff := 1 + 0.055 * t * sin(q * 9) + 0.03 * t * sin(q * 4 + 1)
					return Vector3(sin(q) * rx * ff, y, cos(q) * rr * ff + zm + (0.008 if q < 0.4 else 0.0))))
			sheet(rows, false, color, func(t: float, p: Vector3) -> Array:
				var s := clampf(p.x / 0.16 + 0.5, 0, 1)
				var kk := 0.88 * PersonBuild.ease(clampf(t * 1.5, 0, 1))
				return [["Hips", 1 - kk], ["LeftUpLeg", kk * s], ["RightUpLeg", kk * (1 - s)]])
		if L.outfit == "trench": skirt.call(H.y + 0.09, K.y - 0.03, 0.055, black)
		if L.outfit == "robe":
			skirt.call(H.y + 0.10, F.y + 0.07, 0.085, black, 0.004)
			for s in ["Left", "Right"]:
				var rows := []
				for q in [[0.17, 0.05], [0.06, 0.062], [-0.03, 0.085], [-0.032, 0.082], [0.05, 0.055]]:
					rows.append(arc(0, TAU, 25, func(a: float): return Vector3(sin(a) * q[1], q[0] - 0.02 * maxf(0.0, -cos(a)), cos(a) * q[1] * 1.1)))
				sheet(rows, true, black, s + "ForeArm", along(s))
		if L.outfit == "layers":
			skirt.call(H.y + 0.07, K.y + 0.10, 0.05, black, 0.014)
			skirt.call(H.y + 0.02, K.y + 0.24, 0.035, PersonBuild.lin("#1d1d22"), 0.024)
			var wool := PersonBuild.lin("#3a3a42")
			for q in [[-0.005, 0.082, 0.024], [0.026, 0.074, 0.022]]:
				sheet(arc(0, TAU, 31, func(a: float): return arc(0, TAU, 11, func(b: float): return Vector3(sin(a) * (q[1] + cos(b) * q[2]), N.y + q[0] + sin(b) * q[2] + 0.006 * sin(a * 3) - 0.018 * cos(a), cos(a) * (q[1] * 0.95 + cos(b) * q[2]) + N.z + 0.012))), true, wool, "Spine2")
			var z: float = m.at(N.y - 0.14, 0.08).z1 + 0.034
			sheet(arc(0, 1, 9, func(t: float): return arc(-1, 1, 5, func(x: float): return Vector3(0.045 + x * 0.036 + t * 0.012, N.y - 0.02 - t * 0.30, z - 0.02 * pow(1 - t, 2) + 0.004 * cos(x * 5)))), false, wool, "Spine2")
		if L.outfit == "trench" or L.outfit == "robe":
			var w := m.at(H.y + 0.085, 0.26)
			var belt := []
			for q in [[0.022, 0.024], [0.018, 0.034], [-0.018, 0.034], [-0.022, 0.024]]:
				belt.append(arc(0, TAU, 37, func(a: float): return Vector3(sin(a) * (w.x + q[1]), H.y + 0.095 + q[0], cos(a) * ((w.z1 - w.z0) / 2 + q[1]) + (w.z0 + w.z1) / 2)))
			sheet(belt, true, PersonBuild.lin("#2a2a30"), "Spine")
		if L.cape:
			var A := m.J("LeftArm")
			var S := m.at(A.y, 0.3)
			var rows := []
			var y0 := A.y + 0.055
			var y1 := K.y - 0.16
			var out := 0.02 if L.outfit == "layers" else 0.0
			for i in 16:
				var t := i / 15.0
				var y := (y0 - i * 0.02) if i < 2 else (y0 - 0.02 + (y1 - y0) * (i - 1) / 14.0)
				var open := 1.18 - 0.12 * t
				var rx := 0.095 if i == 0 else lerpf(A.x + 0.035 + out, A.x + 0.115 + out, t)
				var rz := 0.07 if i == 0 else lerpf(0.10, 0.24, t) + out
				rows.append(arc(open, TAU - open, 41, func(q: float):
					var ff := 1 + 0.07 * t * sin(q * 11) + 0.03 * t * sin(q * 5)
					return Vector3(sin(q) * rx * ff, y + (0.012 if i == 0 else -0.05 * pow(absf(sin(q)), 3) * minf(1.0, i / 2.0) * (1 - t)), cos(q) * rz * ff + (S.z0 + 0.075) - 0.05 * t)))
			var cape_c := PersonBuild.lin("#101014")
			sheet(rows, false, cape_c, func(t: float, p: Vector3) -> Array:
				var a := clampf(1 - t * 2.4, 0, 1)
				var kk := 0.55 * PersonBuild.ease(clampf((t - 0.45) * 1.8, 0, 1))
				var s := clampf(p.x / 0.4 + 0.5, 0, 1)
				return [["Spine2", a], ["Hips", (1 - a) * (1 - kk)], ["LeftUpLeg", (1 - a) * kk * s], ["RightUpLeg", (1 - a) * kk * (1 - s)]])
			var z: float = m.at(A.y + 0.02, 0.06).z1
			torus(0.075, 0.004, 6, 20, PI, cape_c, "Spine2", Transform3D(Basis.from_euler(Vector3(0, 0, PI)) * Basis.from_scale(Vector3(1, 0.45, 1)), Vector3(0, A.y + 0.052, z - 0.004)))
		if L.streamers:
			var cols := [PersonBuild.lin("#c9ccd4"), PersonBuild.lin("#8a8c90"), PersonBuild.lin("#e6e3da")]
			for q in [["Left", 1.0], ["Right", -1.0]]:
				var xf := along(q[0])
				var r := 0.031
				var cuff := []
				for e in [[-0.012, r], [-0.012, r + 0.003], [0.012, r + 0.003], [0.012, r]]: cuff.append(arc(0, TAU, 17, func(a: float): return Vector3(sin(a) * e[1], e[0], cos(a) * e[1])))
				sheet(cuff, true, PersonBuild.lin("#1a1a1e"), q[0] + "ForeArm", xf)
				for i in 9:
					var a: float = i * 0.698 + q[1]
					var length := 0.15 + (i % 3) * 0.035
					var rows := arc(0, 1, 7, func(t: float):
						var o := r + 0.004 + 0.035 * t + 0.008 * sin(t * 7 + i)
						var cen := Vector3(sin(a) * o, -t * length, cos(a) * o)
						var w := Vector3(cos(a), 0, -sin(a)) * 0.005
						return [cen - w, cen + w])
					sheet(rows, false, cols[i % 3], q[0] + "ForeArm", xf)
		if L.outfit == "none":                                   # the censor's black bars
			var ink := Color(0.002, 0.002, 0.002)
			var y := m.J("LeftUpLeg").y - 0.035
			var w := m.at(y, 0.26)
			box(Vector3(w.x * 2 + 0.07, 0.15, 0.008), Vector3(0, y, w.z1 + 0.022), ink, "Hips")
			box(Vector3(w.x * 2 + 0.07, 0.15, 0.008), Vector3(0, y, w.z0 - 0.022), ink, "Hips")
			if f:
				var at := bust_at()
				var cc := m.at(at, 0.17)
				box(Vector3(cc.x * 2 + 0.05, 0.12, 0.008), Vector3(0, at, cc.z1 + 0.02), ink, "Spine2")
