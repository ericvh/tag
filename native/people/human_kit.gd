class_name HumanKit
extends RefCounted
## The data and the arithmetic behind the realistic people: a body at rest, the shapes that can be added to it
## (taller, heavier, older, a wider jaw), and what a cast look comes to as one of these people. Ported from the web
## game: ../site/people.js (lookToPerson) and ../site/people/lib (avatar.js, runtime.js). Change one, change both;
## `node test/people-parity.mjs` compares them. The data is data/people, written by tools/people/to-native.mjs.

const DIR := "res://data/people/"
const BODY := 13380               # the first so many points of a shape are skin; the rest are helpers for joints and clothes
const TONES := ["tan", "chestnut", "light", "brown", "caramel", "warm", "mocha", "fair", "deep"]      # in the order of CastKit.SKIN
const HAIRS := { crop = "short02", shag = ["short03", "culturalibre_hair_02"], curly = "afro01", long = ["long01", "culturalibre_hair_01"], bob = "toigo_curled_under_bob", pony = "ponytail01", longpony = "ponytail01", bun = "rehmanpolanski_hair_bun_brown", braids = "braid01", buzz = "buzz", mohawk = "buzz", bald = "none" }
const COVERED := ["beanie", "hood", "widehat"]
const BLACKS := ["#0f0f12", "#121216", "#0d0e10", "#141316", "#0c0d0f", "#17171b"]
const FACE := ["headWidth", "headHeight", "faceFat", "jaw", "chinWidth", "chinHeight", "chinProminence", "cheekBones", "cheekVolume", "eyeSize", "eyeSpacing", "eyeTilt", "browHeight", "browAngle", "noseWidth", "noseLength", "noseBridge", "noseHump", "noseTip", "mouthWidth", "upperLip", "lowerLip", "earSize", "foreheadHeight"]
const BASE_LOOK := { height = 170, build = 50, muscle = 50, age = 27, shoulders = 0, chest = 0, bust = 50, waist = 0, hips = 0, belly = 0, seat = 0, neck = 0, legs = 0,
	african = 0, asian = 0, european = 100, tone = "fair", eyes = "brownlight", brows = "eyebrow001", browColor = null, lashes = "eyelashes01", lip = "#a8433f", lipK = 0,
	hair = "short02", hairColor = "#3d2618", length = 100, volume = 100, beard = 0, beardColor = null, outfit = "", top = null, bottom = null, shoes = "shoes01", shoeColor = "#17171b" }
const WOMAN := { sex = "f", height = 168, build = 46, hair = "long01", lipK = 30, outfit = "female_casualsuit01", top = "#7a2f3a", shoes = "shoes05", lashes = "eyelashes02" }
const MAN := { sex = "m", height = 181, beard = 12, outfit = "male_casualsuit04", top = "#2b3a4f", shoes = "shoes04" }
const RANGE := { height = [145, 205], build = [0, 100], muscle = [0, 100], age = [18, 85], length = [55, 160], volume = [80, 130], beard = [0, 100], bust = [0, 100], lipK = [0, 100], african = [0, 100], asian = [0, 100], european = [0, 100] }

static var man := {}
static var base := PackedVector3Array()
static var bone_i := {}                 # name -> index
static var _shapes := PackedByteArray()
static var _meta := {}
static var _morphs := {}
static var _meshes := {}
static var _sliders := {}
static var _lock := Mutex.new()

## True once the data is in. False if it is not there to be had, and then nobody can be a person.
static func load_data() -> bool:
	_lock.lock()
	if man.is_empty() and FileAccess.file_exists(DIR + "people.json"):
		var m = JSON.parse_string(FileAccess.get_file_as_string(DIR + "people.json"))
		var b := FileAccess.get_file_as_bytes(DIR + "shapes.bin")
		if m is Dictionary and b.size() > 0:
			var n := int(m.vertexCount)
			var o := int(m.base.offset)
			base.resize(n)
			for i in n:
				base[i] = Vector3(m.base.min[0] + b.decode_u16(o + i * 2) * m.base.scale[0], m.base.min[1] + b.decode_u16(o + (n + i) * 2) * m.base.scale[1], m.base.min[2] + b.decode_u16(o + (2 * n + i) * 2) * m.base.scale[2])
			for q in m.morphs: _meta[q.name] = q
			for i in m.bones.size(): bone_i[m.bones[i].name] = i
			for s in m.sliders: _sliders[s.id] = s
			_shapes = b; man = m
	_lock.unlock()
	return not man.is_empty()

## One shape that can be added: [which points, how far each moves], or [] if there is none of that name.
static func morph(name: String) -> Array:
	_lock.lock()
	var got = _morphs.get(name)
	_lock.unlock()
	if got != null: return got
	var out := []
	if _meta.has(name):
		var m: Dictionary = _meta[name]
		var n := int(m.count)
		var o := int(m.offset)
		var sc: float = m.scale
		var b := _shapes
		var idx := PackedInt32Array(); idx.resize(n)
		var d := PackedVector3Array(); d.resize(n)
		var o1 := o + n * 2
		if int(m.bits) == 16:
			for i in n:
				idx[i] = b.decode_u16(o + i * 2)
				d[i] = Vector3(b.decode_s16(o1 + i * 2), b.decode_s16(o1 + (n + i) * 2), b.decode_s16(o1 + (2 * n + i) * 2)) * sc
		else:
			for i in n:
				idx[i] = b.decode_u16(o + i * 2)
				d[i] = Vector3(b.decode_s8(o1 + i), b.decode_s8(o1 + n + i), b.decode_s8(o1 + 2 * n + i)) * sc
		out = [idx, d]
	_lock.lock(); _morphs[name] = out; _lock.unlock()
	return out

## A mesh file as its arrays, by name.
static func mesh(file: String) -> Dictionary:
	_lock.lock()
	var got = _meshes.get(file)
	_lock.unlock()
	if got != null: return got
	var b := FileAccess.get_file_as_bytes(DIR + file)
	var out := {}
	if b.size() > 4:
		var n := b.decode_u32(0)
		var head: Dictionary = JSON.parse_string(b.slice(4, 4 + n).get_string_from_utf8())
		for k in head:
			var part := b.slice(4 + n + int(head[k][0]), 4 + n + int(head[k][0]) + int(head[k][1]) * 4)
			out[k] = part.to_float32_array() if head[k][2] == "f" else part.to_int32_array()
	_lock.lock(); _meshes[file] = out; _lock.unlock()
	return out

static func proxy(kind: String, id: String):
	for p in man.proxies:
		if p.kind == kind and p.id == id: return p
	return null

# ---- numbers made up the way the web game makes them up -------------------------------------------------
class Rand:
	var s: int
	func _init(seed_: int) -> void: s = seed_
	func next() -> float:
		s ^= (s << 13) & 0xFFFFFFFF
		s ^= s >> 17
		s ^= (s << 5) & 0xFFFFFFFF
		return s / 4294967296.0

static func hash32(text: String) -> int:
	var h := 2166136261
	for i in text.length(): h = ((h ^ text.unicode_at(i)) * 16777619) & 0xFFFFFFFF
	return h if h != 0 else 1

static func _round(v: float) -> int: return floori(v + 0.5)
static func _css(n: int) -> String: return "#%06x" % n

## Bears and bunnies keep the simple figure.
static func can_be_person(L) -> bool:
	return L is Dictionary and L.get("creature", "none") == "none"

## What a cast look comes to: { look, garments }. The same face number always gives the same face.
static func look_to_person(L: Dictionary, num: int) -> Dictionary:
	var r := Rand.new(hash32("face " + str(int(L.face) if L.has("face") else num)))
	var f: bool = L.sex == "f"
	var vary := func(a: float, b: float = 0.0) -> int: return _round(b + (r.next() + r.next() - 1.0) * a)
	var skin := int(L.skin)
	var dark := skin == 1 or skin == 3 or skin == 6 or skin == 8
	var east := not dark and r.next() < 0.3
	var hair = (("long01" if f else "short02") if L.hair in COVERED else HAIRS[L.hair])
	var coat: bool = L.outfit in ["trench", "robe", "layers"]
	var out := { sex = L.sex, height = L.height }
	out.muscle = vary.call(26, 46 if f else 52)
	var a1 := r.next()
	out.age = _round(19 + a1 * r.next() * 26)
	out.tone = TONES[skin % TONES.size()]
	out.african = 85 if dark else 6; out.asian = 80 if east else 8; out.european = 15 if dark else (14 if east else 90)
	out.eyes = "brown" if (dark or east) else ["brown", "brownlight", "green", "blue", "grey", "bluegreen"][int(r.next() * 6)]
	out.brows = "eyebrow0" + ["01", "02", "05", "08", "10", "12"][int(r.next() * 6)]
	out.lipK = 22 if f else 0
	out.lip = ["#8f4a44", "#7c3b3c", "#96504a"][int(r.next() * 3)]
	out.hair = hair[0 if f else 1] if hair is Array else hair
	out.hairColor = "#96928b" if int(L.hairColor) == 6 else _css(CastKit.HAIRCOL[int(L.hairColor) % CastKit.HAIRCOL.size()])
	out.length = 150 if L.hair == "longpony" else (92 if L.hair == "crop" else 100)
	out.volume = 100
	out.beard = (62 if L.beard == "full" else (24 if L.beard == "chin" else _round(r.next() * 14))) if not f else 0
	var face := {}
	for k in FACE: face[k] = vary.call(40 if k == "noseHump" else 62)
	out.face = face
	out.outfit = ""; out.shoes = "shoes07"; out.shoeColor = "#17171b"; out.bust = 50
	out.top = BLACKS[int(r.next() * 6)]
	out.bottom = BLACKS[int(r.next() * 6)]
	if f:
		face.jaw -= 25; face.eyeSize += 12; face.upperLip += 15; face.lowerLip += 12
	if L.outfit == "none" and not f: out.merge({ muscle = 100, shoulders = 55, chest = 45, waist = -25 }, true)      # somebody who goes without tends to have the figure for it
	var fine: Dictionary = L.get("fine", {})
	for k in fine:
		if k == "face": face.merge(fine.face, true)
		else: out[k] = fine[k]
	if L.hair in COVERED and (out.hair == "none" or out.hair == "buzz"): out.hair = "none"
	var s := "f" if f else "m"
	var legs: String = ("shorts_" + s) if L.legs == "shorts" else ("skirt" if (L.legs == "skirt" and not coat) else "jeans_" + s)
	var top: String = { tee = "tee_" + s, tank = "tank_" + s, long = "long", hoodie = "long", jacket = "jacket", trench = "jacket", robe = "long", layers = "jacket" }.get(L.outfit, "tee_" + s)
	return { look = out, garments = ["shoes07"] if L.outfit == "none" else [top, legs, "shoes07"] }

static func _hex(v, d):
	if v is String and v.length() == 7 and v[0] == "#" and v.substr(1).is_valid_hex_number(): return v
	return d

static func _word(v) -> bool:
	if not (v is String) or v.length() < 1 or v.length() > 60: return false
	for i in v.length():
		var c: int = v.unicode_at(i)
		if not ((c >= 65 and c <= 90) or (c >= 97 and c <= 122) or (c >= 48 and c <= 57) or c == 95 or c == 45): return false
	return true

## Anything that is to be a person, made safe to use (avatar.js cleanLook).
static func clean(l: Dictionary) -> Dictionary:
	var d := BASE_LOOK.duplicate()
	d.merge(MAN if l.get("sex") == "m" else WOMAN, true)
	var out := d.duplicate()
	out.face = {}
	for k in d:
		if k == "sex": continue
		var v = l.get(k)
		if d[k] is int or d[k] is float:
			if CastKit._finite(v):
				var lim: Array = RANGE.get(k, [-100, 100])
				out[k] = clampf(v, lim[0], lim[1])
		elif k in ["browColor", "beardColor", "top", "bottom"]:
			if l.has(k): out[k] = _hex(v, null)
		elif k in ["hairColor", "lip", "shoeColor"]: out[k] = _hex(v, d[k])
		elif _word(v): out[k] = v
	if l.get("face") is Dictionary:
		for k in l.face.keys().slice(0, 80):
			if CastKit._finite(l.face[k]): out.face[k] = clampf(l.face[k], -100, 100)
	elif not l.has("face"): out.face = { jaw = -30, chinWidth = -20, eyeSize = 18, eyeOpening = 10, upperLip = 25, lowerLip = 20, browHeight = 25, noseWidth = -20, cheekBones = 15 } if out.sex == "f" else {}
	return out

static func skin_for(tone_base: String, age: float, male: bool) -> String:
	var eth := tone_base.trim_suffix("2")
	var g := "male" if male else "female"
	var ages := ["young", "middleage", "old"] if age < 0.24 else (["middleage", "young", "old"] if age < 0.52 else ["old", "middleage", "young"])
	for a in ages:
		var id := "%s_%s_%s" % [a, eth, g]
		if id in man.skins: return id
	return man.skins[0]

## The sliders for a clean look; mass is the build that gives their weight (null: the look's own build).
static func config(L: Dictionary, mass = null) -> Dictionary:
	var M: bool = L.sex == "m"
	var t: Dictionary = man.tones[1]
	for q in man.tones:
		if q.id == L.tone: t = q
	var age: float = (L.age - 18) / 72.0
	var s: float = L.african + L.asian + L.european
	if s == 0: s = 1.0
	var c := { gender = 1.0 if M else 0.0, age = age, muscle = L.muscle / 100.0, weight = minf(1.0, (mass if mass != null else L.build) / 100.0), heavy = maxf(0.0, (mass if mass != null else 0.0) - 100.0) / 50.0, height = 0.5, proportions = 0.78,
		cupSize = 0.5 if M else L.bust / 100.0, firmness = 0.62 - age * 0.4, african = L.african / s, asian = L.asian / s, caucasian = L.european / s,
		skin = skin_for(t.base, age, M), skinTint = t.tint }
	var d := { shoulders = L.shoulders, chest = L.chest, waist = L.waist, hips = L.hips, belly = maxf(0.0, L.belly), buttocks = L.seat, neckWidth = L.neck, vShape = L.shoulders * 0.4 if M else 0.0 }
	d.merge(L.face, true)
	for k in d: d[k] = d[k] / 100.0
	c.detail = d
	return c

## How much of each of the big shapes a set of sliders asks for (runtime.js macroWeights).
static func macro_weights(c: Dictionary) -> Dictionary:
	var w := {}
	var g := clampf(c.gender, 0, 1)
	w["macro/sexF"] = maxf(0.0, 1 - 2 * g)
	w["macro/sexM"] = maxf(0.0, 2 * g - 1)
	var split := func(v: float, up: String, down: String) -> void:
		var x := clampf(v, 0, 1)
		var k := up if x >= 0.5 else down
		var amt := (2 * x - 1) if x >= 0.5 else (1 - 2 * x)
		w["macro/%sF" % k] = w.get("macro/%sF" % k, 0.0) + amt * (1 - g)
		w["macro/%sM" % k] = w.get("macro/%sM" % k, 0.0) + amt * g
	split.call(c.muscle, "muscleUp", "muscleDown")
	split.call(c.weight, "weightUp", "weightDown")
	# the heavy end goes past MakeHuman's own limit, which is only a little overweight
	for k in ["macro/weightUpF", "macro/weightUpM"]:
		if w.get(k, 0.0) != 0.0: w[k] *= 1 + 2.1 * maxf(0.0, 2 * clampf(c.weight, 0, 1) - 1) + c.get("heavy", 0.0)
	split.call(0.5 + (clampf(c.height, 0, 1) - 0.5) * 0.36, "heightUp", "heightDown")
	split.call(c.proportions, "proportionsUp", "proportionsDown")
	split.call(c.cupSize, "cupUp", "cupDown")
	split.call(c.firmness, "firmUp", "firmDown")
	var years := 18 + 72 * clampf(c.age, 0, 1)
	if years < 25:
		var t := (25 - years) / 7.0
		w["macro/ageYoungF"] = t * (1 - g); w["macro/ageYoungM"] = t * g
	else:
		var t := (years - 25) / 65.0
		w["macro/ageOldF"] = t * (1 - g); w["macro/ageOldM"] = t * g
	var rs: float = c.african + c.asian + c.caucasian
	if rs == 0: rs = 1.0
	for r in ["african", "asian", "caucasian"]:
		var x: float = c[r] / rs
		w["macro/%sF" % r] = x * (1 - g); w["macro/%sM" % r] = x * g
	return w

static func add(P: PackedVector3Array, name: String, weight: float) -> void:
	if absf(weight) < 1e-4: return
	var m := morph(name)
	if m.is_empty(): return
	var idx: PackedInt32Array = m[0]
	var d: PackedVector3Array = m[1]
	for i in idx.size(): P[idx[i]] += d[i] * weight

## The whole shape for a set of sliders, metres, before it is stood on the ground. Shapes whose names begin with
## one of `skip` are left out (see Fit).
static func shape(c: Dictionary, skip: Array = []) -> PackedVector3Array:
	var P := base.duplicate()
	var w := macro_weights(c)
	for k in w:
		var out := false
		for s in skip:
			if k.begins_with(s): out = true
		if not out: add(P, k, w[k])
	for s in man.sliders:
		var v: float = c.detail.get(s.id, 0.0)
		if v > 0:
			for t in s.pos: add(P, t, v)
		elif v < 0:
			for t in s.neg: add(P, t, -v)
	return P

## Finding the build that gives a weight and the height slider that gives a height means trying a shape a dozen
## times over. Only two things change between tries, so everything else is worked out once (`still`), and the two
## that change are kept as what they add (`up`, `down`: weight; `tall`, `short`: height).
class Fit:
	var c: Dictionary
	var still: PackedVector3Array
	var d := {}                       # weightUp weightDown heightUp heightDown -> what each adds, for every point
	var tops := PackedInt32Array()    # the points that can be the top of the head
	var body_mh: PackedInt32Array
	var tris: PackedInt32Array

	func _init(conf: Dictionary) -> void:
		c = conf
		still = HumanKit.shape(c, ["macro/weight", "macro/height"])
		var s := "M" if c.gender >= 0.5 else "F"
		for k in ["weightUp", "weightDown", "heightUp", "heightDown"]:
			var z := PackedVector3Array(); z.resize(still.size())
			HumanKit.add(z, "macro/%s%s" % [k, s], 1.0)
			d[k] = z
		var top := -9.0
		for i in HumanKit.BODY: top = maxf(top, still[i].y)
		for i in HumanKit.BODY:
			if still[i].y > top - 0.05: tops.append(i)
		var b := HumanKit.mesh("body.bin")
		body_mh = b.mh; tris = b.index

	## How much of the weight and height shapes the sliders ask for: [which, how much] twice.
	func amounts(mass: float, height: float) -> Array:
		var x := clampf(minf(1.0, mass / 100.0), 0, 1)
		var w := (2 * x - 1) * (1 + 2.1 * maxf(0.0, 2 * x - 1) + maxf(0.0, mass - 100.0) / 50.0) if x >= 0.5 else (1 - 2 * x)
		var h := 0.5 + (clampf(height, 0, 1) - 0.5) * 0.36
		return ["weightUp" if x >= 0.5 else "weightDown", w, "heightUp" if h >= 0.5 else "heightDown", (2 * h - 1) if h >= 0.5 else (1 - 2 * h)]

	## How tall the bare body stands, metres.
	func tall(mass: float, height: float) -> float:
		var a := amounts(mass, height)
		var dw: PackedVector3Array = d[a[0]]
		var dh: PackedVector3Array = d[a[2]]
		var top := -9.0
		for i in tops: top = maxf(top, still[i].y + dw[i].y * a[1] + dh[i].y * a[3])
		var g := 0.0
		for i in HumanKit.man.groundVerts: g += still[i].y + dw[i].y * a[1] + dh[i].y * a[3]
		return top - g / HumanKit.man.groundVerts.size()

	## What a body of this build would weigh at this height in centimetres, kg: its volume at the density of a person.
	func kilos(mass: float, cm: float) -> float:
		var a := amounts(mass, 0.5)
		var dw: PackedVector3Array = d[a[0]]
		var k: float = a[1]
		var P := PackedVector3Array(); P.resize(body_mh.size())
		for i in body_mh.size(): P[i] = still[body_mh[i]] + dw[body_mh[i]] * k
		var v := 0.0
		for i in range(0, tris.size(), 3): v += P[tris[i]].dot(P[tris[i + 1]].cross(P[tris[i + 2]]))
		return absf(v / 6.0) * 1010.0 * pow(cm / 100.0 / tall(mass, 0.5), 3)

	## The build at which they weigh so many kilograms: 0 to 100, and on past it for the heaviest.
	func build_for(kg: float, cm: float) -> int:
		var lo := 0.0
		var hi := 180.0
		for i in 8:
			var m := (lo + hi) / 2
			if kilos(m, cm) < kg: lo = m
			else: hi = m
		return floori((lo + hi) / 2 + 0.5)

	## The height slider that gives these centimetres, and what is left to make up by scaling: [slider, scale].
	func height_for(mass: float, cm: float) -> Array:
		var want := cm / 100.0
		var lo := 0.0
		var hi := 1.0
		if tall(mass, 1.0) < want: lo = 1.0
		elif tall(mass, 0.0) > want: hi = 0.0
		else:
			for i in 6:
				var m := (lo + hi) / 2
				if tall(mass, m) < want: lo = m
				else: hi = m
		return [(lo + hi) / 2, want / tall(mass, (lo + hi) / 2)]

	## The finished shape, standing on the ground.
	func finish(mass: float, height: float) -> PackedVector3Array:
		var a := amounts(mass, height)
		var dw: PackedVector3Array = d[a[0]]
		var dh: PackedVector3Array = d[a[2]]
		var P := still.duplicate()
		for i in P.size(): P[i] += dw[i] * a[1] + dh[i] * a[3]
		var g := 0.0
		for i in HumanKit.man.groundVerts: g += P[i].y
		g /= HumanKit.man.groundVerts.size()
		var down := Vector3(0, g, 0)
		for i in P.size(): P[i] -= down
		return P
