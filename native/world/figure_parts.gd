class_name FigureParts
extends RefCounted
## Works out the body for any look: the lists of simple shapes that figure.gd bakes into meshes.
## This is makeAgent() from site/world.js, in the same order and with the same numbers, and it gives
## the same data that test/export-figures.mjs writes out. test/figures-parity.mjs checks that, part by
## part, over the whole cast, every stranger and a few hundred made-up looks. Change one, change both.

const BLACKS := [0x0c0c0f, 0x111114, 0x0e0f13, 0x141316, 0x0b0d10, 0x17181c]
const RUBBER := 0xd9d6cc
const CANVAS := 0x101013
const INK := 0x08080a

## A colour made lighter or darker the way three.js does it: in linear light.
static func dark(c: int, k: float) -> int:
	var out := 0
	for sh in [16, 8, 0]:
		var v: float = ((c >> sh) & 255) / 255.0
		v = v * 0.0773993808 if v < 0.04045 else pow(v * 0.9478672986 + 0.0521327014, 2.4)
		v *= k
		v = v * 12.92 if v < 0.0031308 else 1.055 * pow(v, 0.41666) - 0.055
		out |= floori(clampf(v * 255.0, 0.0, 255.0) + 0.5) << sh
	return out

static func _group(parent, name := "", x := 0.0, y := 0.0, z := 0.0) -> Dictionary:
	var d := { p = [x, y, z], r = [0.0, 0.0, 0.0], s = [1.0, 1.0, 1.0], c = [] }
	if name != "": d.name = name
	if parent != null: parent.c.append(d)
	return d

static func _mesh(parent: Dictionary, parts: Array, mat := "body") -> Dictionary:
	var d := _group(parent)
	d.mat = mat
	for p in parts:
		while p.size() < 11: p.append(1.0 if p.size() in [5, 6, 7] else 0.0)
	d.parts = parts
	return d

## { tall, tree } for a look, or for a stranger's number when look is null.
static func build(look, num: int) -> Dictionary:
	var given: bool = look != null
	var L: Dictionary = look if given else CastKit.look_for(num)
	var R := CastKit.Shift.new(num)
	var creature: String = L.creature if L.get("creature", "none") != "none" else ""
	var f: bool = L.sex == "f" and creature == ""
	var skin: int = CastKit.FUR[int(L.fur) % CastKit.FUR.size()] if creature != "" else CastKit.SKIN[int(L.skin) % CastKit.SKIN.size()]
	var hairC: int = CastKit.HAIRCOL[int(L.hairColor) % CastKit.HAIRCOL.size()]
	var top0: int = R.pick(BLACKS)
	var bottom0: int = R.pick(BLACKS)
	var lip: int = R.pick([0x6a3a36, 0x7a4038, 0x241014, 0x4a1c22])
	# weight against height sets the build: 1 is medium, 0.8 slight, 1.5 very heavy. Limbs thicken less than the trunk does.
	var outfit: String = L.outfit
	var bmi: float = L.weight / (L.height / 100.0) ** 2
	var build := maxf(0.8, minf(1.55, 1 + (bmi - 22) * 0.032)) * (1.16 if outfit == "layers" else 1.0)
	var lb := 1 + (build - 1) * 0.6
	var top := skin if outfit == "none" else top0
	var bottom := skin if (outfit == "none" or creature != "") else bottom0      # fur all the way down
	var sw := (0.168 if f else 0.192) * (1 + (lb - 1) * 0.25)              # half shoulder width
	var tzs := (0.6 if f else 0.64) * build * (1 + (bmi - 26) * 0.012 if bmi > 26 else 1.0)   # how deep the chest is
	var style: String = L.hair
	var legwear: String = "jeans" if creature != "" else L.legs
	var nude := outfit == "none"
	var tank := outfit == "tank"
	var coat := outfit in ["trench", "robe", "layers"]
	var bundled := outfit == "layers"
	var sleeves := not (outfit == "tee" or tank or nude)
	var glasses: bool = L.glasses
	var mood := (R.next() - 0.5) * 0.5
	var beard: bool = L.beard == "full" and style != "hood"
	var glitter := legwear == "glitter" and not nude
	var checker := (legwear == "checker" or glitter) and not nude
	var cloth := "glitter" if glitter else "check"
	var g := _group(null, "g")
	var fig := _group(g, "fig")
	var hip := _group(fig, "hip", 0, 0.88)
	var body := _group(hip, "body", 0, 0.12)
	var head := _group(body, "head", 0, 0.56 if f else 0.57)
	var sfx := "1" if f else "0"

	# pelvis, belt, and a skirt for some
	var hipZ := (0.094 if f else 0.104) * build
	var pel := []
	if not nude and creature == "": pel = [["cyl", 0x1d1d21, 0, 0.105, 0, (0.132 if f else 0.146) * build, 0.035, hipZ], ["box", 0x6c6f76, 0, 0.105, hipZ, 0.034, 0.028, 0.008]]
	if nude and creature == "":
		for s in [-1, 1]: pel.append(["box", INK, 0, -0.015, s * (hipZ + 0.05), 0.36 * build, 0.15, 0.012])      # nothing on, so: a black bar, fore and aft
	if creature == "bunny": pel.append(["sph", 0xf0eef2, 0, 0.0, -(hipZ + 0.06), 0.07, 0.07, 0.07])
	if creature == "bear": pel.append(["sph", skin, 0, 0.03, -(hipZ + 0.04), 0.045, 0.045, 0.045])
	if checker: _mesh(hip, [["pelvis" + sfx, 0xffffff, 0, 0, 0, build, 1, 0.7 * build]], cloth).wrap = [10, 0.055]
	else: pel.append(["pelvis" + sfx, bottom, 0, 0, 0, build, 1, 0.7 * build])
	if legwear == "skirt" and not nude and not coat: pel.append(["skirt", top, 0, -0.13, 0, 0.27 * build, 0.3, 0.215 * build])
	# long coats and robes hang from the waist over the legs
	if outfit == "trench": pel.append_array([["skirt", top, 0, -0.245, 0, 0.255 * build, 0.55, 0.2 * build], ["cyl", 0x232327, 0, 0.1, 0, (0.14 if f else 0.154) * build, 0.04, hipZ + 0.012], ["box", 0x6c6f76, 0.02, 0.1, hipZ + 0.012, 0.04, 0.034, 0.008], ["box", 0x232327, 0.07, 0.02, hipZ + 0.02, 0.03, 0.14, 0.008, 0, 0, -0.25]])
	if outfit == "robe": pel.append_array([["skirt", top, 0, -0.375, 0, 0.29 * build, 0.82, 0.24 * build], ["cyl", 0x34343a, 0, 0.09, 0, (0.142 if f else 0.156) * build, 0.07, hipZ + 0.014], ["box", 0x34343a, -0.06, -0.06, hipZ + 0.03, 0.05, 0.26, 0.01, 0, 0, 0.06]])
	if bundled: pel.append_array([["skirt", top, 0, -0.17, 0, 0.27 * build, 0.4, 0.215 * build], ["skirt", 0x1b1b20, 0, -0.1, 0, 0.275 * build, 0.24, 0.222 * build]])
	_mesh(hip, pel)

	# torso
	var chestZ := (0.168 if f else 0.188) * tzs + 0.004
	var tor := [["torso" + sfx, top, 0, 0, 0, build, 1, tzs], ["cyl", skin, 0, 0.535, 0, 0.05, 0.1, 0.05]]
	if f:
		for s in [-1, 1]: tor.append(["sph", top, s * 0.06, 0.3, chestZ - 0.062, 0.064 * lb, 0.058, 0.05 * lb])
	if bmi > 26.5: tor.append(["sph", top, 0, 0.11, chestZ - 0.1, 0.15 * build, 0.15, 0.085 + (bmi - 26.5) * 0.011])
	if outfit == "hoodie":
		tor.append_array([["box", dark(top, 1.25), 0, 0.09, chestZ - 0.045, 0.2, 0.1, 0.02], ["box", 0x8a8c90, -0.03, 0.36, chestZ - 0.008, 0.006, 0.12, 0.006], ["box", 0x8a8c90, 0.03, 0.36, chestZ - 0.008, 0.006, 0.12, 0.006]])
		if style != "hood": tor.append(["sph", top, 0, 0.46, -0.085, 0.13, 0.085, 0.07])
	elif outfit == "jacket":
		tor.append_array([["box", 0x232327, 0, 0.24, chestZ - 0.012, 0.07, 0.4, 0.012], ["box", top, -0.062, 0.455, chestZ - 0.03, 0.07, 0.022, 0.05, 0, 0, 0.5], ["box", top, 0.062, 0.455, chestZ - 0.03, 0.07, 0.022, 0.05, 0, 0, -0.5]])
		tor.append(["box", 0x6c6f76, 0.006, 0.24, chestZ - 0.004, 0.006, 0.38, 0.004])
	elif outfit == "tee": tor.append(["ring", skin, 0, 0.5, 0, 0.062, 0.062, 0.05, PI / 2, 0, 0])
	elif tank:
		tor.append_array([["sph", skin, 0, 0.47, chestZ - 0.075, 0.085, 0.075, 0.05], ["sph", skin, 0, 0.475, -chestZ + 0.085, 0.09, 0.06, 0.05]])
		for s in [-1, 1]: tor.append(["sph", skin, s * sw * 0.86 * build, 0.435, 0, 0.06, 0.07, 0.085 * tzs])
	elif outfit == "trench" or bundled:
		# lapels, a turned-up collar, buttons down the front
		tor.append_array([["box", 0x232327, 0, 0.22, chestZ - 0.012, 0.09, 0.44, 0.012], ["box", top, -0.07, 0.44, chestZ - 0.022, 0.09, 0.024, 0.05, 0, 0, 0.6], ["box", top, 0.07, 0.44, chestZ - 0.022, 0.09, 0.024, 0.05, 0, 0, -0.6]])
		for s in [-1, 1]: tor.append(["box", top, s * 0.085, 0.53, -0.02, 0.02, 0.1, 0.15, 0, 0, s * -0.2])
		tor.append(["box", top, 0, 0.53, -0.09, 0.17, 0.1, 0.02])
		for i in 3:
			for s in [-1, 1]: tor.append(["lo", 0x6c6f76, s * 0.035, 0.34 - i * 0.1, chestZ, 0.011, 0.011, 0.006])
		if bundled: tor.append_array([["ring", 0x3a3a42, 0, 0.515, 0, 0.082, 0.082, 0.22, PI / 2, 0, 0], ["box", 0x3a3a42, 0.06, 0.36, chestZ + 0.012, 0.07, 0.3, 0.02, 0, 0, 0.06], ["box", 0x2c2c33, 0.06, 0.2, chestZ + 0.014, 0.074, 0.02, 0.022, 0, 0, 0.06], ["sph", top, 0, 0.46, -0.1, 0.14, 0.1, 0.08]])
	elif outfit == "robe":
		# the robe crosses over at the chest
		tor.append_array([["box", 0x34343a, -0.02, 0.36, chestZ - 0.012, 0.024, 0.36, 0.012, 0, 0, -0.5], ["box", 0x34343a, 0.04, 0.38, chestZ - 0.014, 0.024, 0.3, 0.012, 0, 0, 0.5], ["sph", skin, 0, 0.49, chestZ - 0.07, 0.05, 0.05, 0.03]])
	# a pale belly on a bear; a seam and a patch on something stuffed
	if creature == "bear" and nude: tor.append(["sph", dark(skin, 1.5), 0, 0.2, chestZ - 0.075, 0.12 * build, 0.17, 0.085])
	if creature == "bunny":
		tor.append(["sph", 0xf0eef2, 0, 0.49, chestZ - 0.07, 0.06, 0.05, 0.03])
		if nude: tor.append_array([["box", dark(skin, 0.55), 0, 0.24, chestZ + 0.002, 0.006, 0.44, 0.006], ["box", dark(skin, 0.7), 0.07, 0.14, chestZ - 0.002, 0.07, 0.06, 0.01, 0, 0, 0.2]])
	if nude and f: tor.append(["box", INK, 0, 0.3, chestZ + 0.035, 0.34 * build, 0.1, 0.012])
	# the cape is drawn twice: once for its outside, and once mirrored so that its lining shows from the front
	if L.cape: tor.append_array([["cape", 0x0a0a0d, 0, -0.07, -0.015, 0.37 * build, 1.06, 0.34 * tzs / 0.62], ["cape", 0x1a1a22, 0, -0.07, -0.015, -0.37 * build, 1.06, 0.34 * tzs / 0.62], ["cape", 0x1c1c24, 0, 0.475, -0.01, 0.33 * build, 0.07, 0.3 * tzs / 0.62], ["lo", 0x8a8c90, 0, 0.47, chestZ - 0.03, 0.018, 0.018, 0.01], ["box", 0x0a0a0d, 0, 0.475, chestZ - 0.045, 0.3 * build, 0.03, 0.012]])
	_mesh(body, tor)
	var bib := _group(body, "", 0, 0.27, chestZ + 0.004)
	bib.mat = "bib"
	if L.logo.kind != "none" and not (outfit in ["jacket", "trench"]) and not bundled and not nude:
		# whatever is on the shirt goes on the chest; the number drops to the hem
		var lm := _group(body, "", 0, 0.31, chestZ + (0.014 if f else 0.006))
		lm.mat = "logo"; lm.logo = L.logo; lm.s = [1.45, 1.45, 1.45]
		bib.s = [0.55, 0.55, 0.55]; bib.p = [-0.075 * build, 0.1, chestZ - 0.012 + (0.03 if bmi > 26.5 else 0.0)]
	var back := _group(body, "", 0, 0.3, -(0.172 if f else 0.19) * tzs - 0.004)
	back.mat = "bib"; back.r[1] = PI

	# head: skull, jaw, ears, nose, eyes, brows, mouth, then hair
	var hp := [["sph", skin, 0, 0.088, 0, 0.094, 0.112, 0.103], ["sph", skin, 0, 0.04, 0.012, 0.068 if f else 0.076, 0.07, 0.078], ["cone4", skin, 0, 0.066, 0.104, 0.014, 0.04, 0.02, PI / 2, 0, 0],
		["box", lip, 0, 0.026, 0.083, 0.04, 0.008, 0.01]]
	var eyeZ := 0.016 if L.mask else 0.0                                     # eyes show through the holes in a mask
	for s in [-1, 1]:
		hp.append_array([["lo", skin, s * 0.094, 0.075, -0.004, 0.012, 0.027, 0.018], ["lo", 0xd6d4cc, s * 0.036, 0.088, 0.085 + eyeZ, 0.017, 0.011, 0.01]])
		if style != "bald" or R.next() < 0.7: hp.append(["box", hairC, s * 0.036, 0.111, 0.092, 0.036, 0.007, 0.012, 0, 0, s * mood])
		if glasses: hp.append_array([["ring", 0x2a2a30, s * 0.036, 0.088, 0.1, 0.021, 0.019, 0.02], ["box", 0x2a2a30, s * 0.077, 0.09, 0.05, 0.004, 0.006, 0.1]])
	if glasses: hp.append(["box", 0x2a2a30, 0, 0.092, 0.101, 0.02, 0.005, 0.005])
	if beard: hp.append_array([["sph", hairC, 0, 0.03, 0.014, 0.08, 0.062, 0.082], ["box", hairC, 0, 0.042, 0.092, 0.05, 0.01, 0.012]])
	if L.beard == "chin":
		hp.append_array([["cap", hairC, 0, -0.085, 0.074, 0.011, 0.024, 0.011, 0.1, 0, 0], ["cone4", hairC, 0, -0.175, 0.064, 0.011, 0.05, 0.011, PI + 0.1, 0, 0]])
		for s in [-1, 1]: hp.append(["cap", hairC, s * 0.03, 0.002, 0.086, 0.005, 0.012, 0.005, 0, 0, s * 0.25])
	if L.mask: hp.append_array([["sph", INK, 0, 0.09, 0.003, 0.098, 0.03, 0.1045], ["box", INK, 0, 0.09, -0.108, 0.03, 0.05, 0.012], ["box", INK, 0.02, 0.05, -0.112, 0.016, 0.07, 0.008, 0, 0, 0.3], ["box", INK, -0.02, 0.05, -0.112, 0.016, 0.07, 0.008, 0, 0, -0.3]])
	const RX := 0.094
	const RY := 0.112
	const RZ := 0.103
	const cy := 0.088
	var crown := func(k: float, tilt := -0.32) -> void: hp.append(["crown", hairC, 0, cy, -0.004, RX + k, RY + k, RZ + k, tilt, 0, 0])
	var shell := func(y: float, k: float, tilt: float) -> void: hp.append(["shell", hairC, 0, y, -0.004, RX + k, RY + k, RZ + k, tilt, 0, 0])
	match style:
		"buzz": crown.call(0.004, -0.2)
		"crop":
			crown.call(0.012); hp.append(["box", hairC, 0.015, 0.178, 0.07, 0.11, 0.03, 0.06, 0.35, 0, 0.12])
		"shag":
			crown.call(0.016); shell.call(cy, 0.014, 0.0)
			for s in [-1, 1]: hp.append(["lo", hairC, s * 0.05, 0.168, 0.075, 0.05, 0.03, 0.04])
		"curly":
			hp.append(["sph", hairC, 0, cy + 0.03, -0.014, 0.125, 0.118, 0.125])
			for i in 9:
				var an := i / 9.0 * 6.283
				hp.append(["lo", hairC, cos(an) * 0.105, cy + 0.035 + (i % 3) * 0.03, -0.02 + sin(an) * 0.1, 0.05, 0.05, 0.05])
		"long":
			crown.call(0.014); shell.call(cy, 0.012, 0.0); hp.append(["box", hairC, 0, -0.12, -0.085, 0.2, 0.3, 0.05, 0.12, 0, 0])
			for s in [-1, 1]: hp.append(["box", hairC, s * 0.092, -0.07, 0.0, 0.035, 0.24, 0.09])
		"bob":
			crown.call(0.016); hp.append_array([["shell", hairC, 0, cy - 0.012, -0.004, RX + 0.022, RY + 0.026, RZ + 0.02, 0, 0, 0], ["box", hairC, 0, 0.165, 0.086, 0.15, 0.03, 0.03, 0.2, 0, 0]])
		"pony":
			crown.call(0.012); shell.call(cy + 0.02, 0.008, 0.25)
			hp.append_array([["lo", hairC, 0, 0.15, -0.115, 0.03, 0.03, 0.03], ["cap", hairC, 0, 0.03, -0.165, 0.028, 0.028, 0.028, 0.5, 0, 0]])
		"longpony":
			crown.call(0.012); shell.call(cy + 0.02, 0.008, 0.25)
			hp.append_array([["lo", hairC, 0, 0.14, -0.115, 0.032, 0.032, 0.032], ["lo", 0x8a8c90, 0, 0.1, -0.135, 0.02, 0.014, 0.02], ["cap", hairC, 0, -0.1, -0.165, 0.026, 0.066, 0.026, 0.13, 0, 0], ["cone4", hairC, 0, -0.33, -0.196, 0.024, 0.07, 0.024, PI + 0.13, 0, 0]])
		"widehat":
			shell.call(cy - 0.006, 0.012, 0.0)
			hp.append_array([["cyl", 0x0b0b0e, 0, cy + 0.066, -0.004, 0.37, 0.014, 0.37, -0.07, 0, 0.04], ["cyl", 0x0d0d11, 0, cy + 0.125, -0.008, 0.102, 0.12, 0.11, -0.07, 0, 0.04], ["cyl", 0x3a3a42, 0, cy + 0.088, -0.006, 0.105, 0.03, 0.113, -0.07, 0, 0.04], ["sph", 0x0d0d11, 0, cy + 0.185, -0.012, 0.1, 0.03, 0.108]])
		"bun":
			crown.call(0.012); shell.call(cy + 0.02, 0.008, 0.25); hp.append(["sph", hairC, 0, 0.205, -0.065, 0.048, 0.044, 0.048])
		"braids":
			crown.call(0.014); shell.call(cy + 0.01, 0.01, 0.1)
			for s in [-1, 1]: hp.append_array([["cap", hairC, s * 0.098, -0.07, 0.02, 0.021, 0.036, 0.021, 0.1, 0, s * -0.08], ["lo", 0x8a8c90, s * 0.105, -0.165, 0.03, 0.014, 0.014, 0.014]])
		"mohawk":
			crown.call(0.003, -0.2); hp[-1][1] = dark(hairC, 0.6)
			for i in 6:
				var an := -0.5 + i * 0.5
				hp.append(["box", hairC, 0, cy + cos(an) * 0.135, sin(an) * -0.118 + 0.01, 0.022, 0.085, 0.075, an, 0, 0])
		"beanie":
			hp.append_array([["crown", top, 0, cy + 0.008, -0.004, RX + 0.012, RY + 0.012, RZ + 0.012, -0.18, 0, 0], ["cyl", dark(top, 1.4), 0, cy + 0.03, -0.006, RX + 0.014, 0.034, RZ + 0.014, -0.18, 0, 0]])
			if R.next() < 0.6 or given: hp.append(["shell", hairC, 0, cy - 0.03, -0.004, RX + 0.01, RY - 0.01, RZ + 0.008, 0, 0, 0])      # hair shows under it, always for someone designed
		"hood":
			hp.append(["hood", top, 0, cy, -0.012, RX + 0.03, RY + 0.03, RZ + 0.034, -0.1, 0, 0]); crown.call(0.006, -0.25)
	if creature != "":
		# not a person's head at all: everything above is set aside
		hp = []
		var pale := dark(skin, 1.45)
		const NOSE := 0x0a0a0c
		if creature == "bear":
			hp.append_array([["sph", skin, 0, 0.095, 0, 0.118, 0.115, 0.118], ["sph", pale, 0, 0.06, 0.088, 0.058, 0.046, 0.055], ["lo", NOSE, 0, 0.078, 0.14, 0.021, 0.015, 0.012], ["box", NOSE, 0, 0.046, 0.138, 0.004, 0.03, 0.004]])
			for s in [-1, 1]: hp.append_array([["sph", skin, s * 0.088, 0.196, -0.005, 0.042, 0.042, 0.02], ["sph", pale, s * 0.088, 0.194, 0.009, 0.025, 0.025, 0.012]])
		else:
			const PINK := 0xe58fb3
			const WHITE := 0xf0eef2
			var seam := dark(skin, 0.5)
			hp.append_array([["sph", skin, 0, 0.095, 0, 0.112, 0.118, 0.112], ["lo", PINK, 0, 0.074, 0.12, 0.015, 0.011, 0.01], ["box", WHITE, 0, 0.022, 0.11, 0.028, 0.032, 0.008], ["box", 0x9a98a0, 0, 0.022, 0.1145, 0.002, 0.032, 0.002]])
			for s in [-1, 1]: hp.append(["sph", WHITE, s * 0.028, 0.055, 0.09, 0.035, 0.03, 0.031])
			# one ear up, one bent over; a seam over the top of the head and a patch, because it has been through a few pits
			hp.append_array([["cap", skin, -0.052, 0.37, -0.012, 0.032, 0.054, 0.014, -0.1, 0, 0.12], ["cap", PINK, -0.052, 0.37, 0.001, 0.017, 0.042, 0.008, -0.1, 0, 0.12]])
			hp.append_array([["cap", skin, 0.05, 0.285, -0.012, 0.032, 0.03, 0.014, -0.1, 0, -0.12], ["cap", skin, 0.125, 0.385, 0.0, 0.032, 0.028, 0.014, 0.1, 0, -1.25], ["cap", PINK, 0.125, 0.382, 0.012, 0.017, 0.02, 0.008, 0.1, 0, -1.25]])
			hp.append(["box", dark(skin, 0.7), -0.062, 0.155, 0.082, 0.045, 0.04, 0.012, -0.35, -0.6, 0.2])
			for i in 5: hp.append(["box", seam, 0, 0.212 - i * i * 0.004, 0.02 + i * 0.02, 0.018, 0.004, 0.004, 0, 0, 0.5 if i % 2 else -0.5])
	_mesh(head, hp)
	var pupils := []
	for s in [-1, 1]:
		pupils.append(["lo", 0xffffff, s * 0.046, 0.11, 0.105, 0.013, 0.014, 0.008] if creature == "bear" else (["lo", 0xffffff, s * 0.044, 0.112, 0.097, 0.018, 0.018, 0.008] if creature != "" else ["lo", 0xffffff, s * 0.036, 0.088, 0.0915 + eyeZ, 0.0085, 0.0095, 0.006]))
	_mesh(head, pupils, "eye")

	# arms: shoulder, sleeve, forearm, a hand with a thumb
	var ua := (0.041 if f else 0.048) * lb
	var fa := (0.034 if f else 0.04) * lb
	var th := (0.074 if f else 0.072) * lb
	var sh := (0.048 if f else 0.052) * (1 + (lb - 1) * 0.7)
	for i in 2:
		var s := -1 if i == 0 else 1
		var p := _group(body, "arm%d" % i, s * (sw + 0.012) * build, 0.405)
		var up := [["sph", skin if tank else top, 0, 0, 0, ua + 0.007, ua + 0.006, ua + 0.007], ["cap", top if sleeves else skin, 0, -0.14, 0, ua, ua * 1.02, ua]]
		if not sleeves and not tank and not nude: up.append(["cyl", top, 0, -0.07, 0, ua + 0.007, 0.14, ua + 0.007])
		var thick := 0.008 if outfit in ["hoodie", "jacket", "trench", "robe"] else (0.02 if bundled else 0.0)
		if thick > 0:
			up[1][5] = ua + thick; up[1][7] = ua + thick; up[0][5] = ua + thick + 0.006; up[0][7] = ua + thick + 0.006
		_mesh(p, up)
		var elbow := _group(p, "elbow%d" % i, 0, -0.28)
		var fat := thick * 0.9 if sleeves else 0.0
		var hand := 0x17171b if bundled else skin                        # gloves, on someone wearing everything
		var lowp := [["cap", top if sleeves else skin, 0, -0.115, 0, fa + fat, fa * 0.95, fa + fat], ["box", hand, 0, -0.268, 0.004, 0.064, 0.074, 0.026], ["box", hand, 0, -0.325, 0.008, 0.058, 0.05, 0.02, 0.25, 0, 0], ["cap", hand, s * -0.036, -0.268, 0.02, 0.011, 0.008, 0.011, 0.5, 0, s * 0.5]]
		if outfit == "robe": lowp.append(["skirt", top, 0, -0.16, 0, fa + 0.05, 0.17, fa + 0.05])                # wide sleeves
		elif sleeves: lowp.append(["cyl", dark(top, 1.3), 0, -0.225, 0, fa + fat + 0.004, 0.03, fa + fat + 0.004])
		elif not nude and not L.streamers and R.next() < 0.4: lowp.append(["cyl", 0x1a1a1e, 0, -0.215, 0, fa + 0.004, 0.035, fa + 0.004])      # a wristband
		if L.streamers:
			# handlebar streamers, tied on at the wrist
			lowp.append(["cyl", 0x1a1a1e, 0, -0.215, 0, fa + 0.005, 0.03, fa + 0.005])
			for k in 7:
				var an := k * 0.9 + s
				var r := fa + 0.012
				lowp.append(["box", [0xc9ccd4, 0x8a8c90, 0xe6e3da][k % 3], cos(an) * r + s * 0.015, -0.3 - (k % 3) * 0.012, sin(an) * r - 0.015, 0.007, 0.15 + (k % 2) * 0.04, 0.012, (k % 3 - 1) * 0.12, an, s * 0.16])
		_mesh(elbow, lowp)
		if L.shield != "" and s == 1:
			# carried on the left forearm, facing forward: a black board with the words on it
			var sg := _group(elbow, "", 0.03, -0.1, fa + 0.055)
			const SW := 0.46
			var sp := [["shield", 0x4a4b54, 0, 0, -0.004, SW + 0.04, SW + 0.04, 0.018], ["shield", INK, 0, 0.002, 0.004, SW, SW, 0.022], ["box", 0x26262c, 0, 0.02, -0.03, 0.05, 0.14, 0.04]]
			for q in [[-0.4, 0.4], [0.4, 0.4], [-0.38, 0.0], [0.38, 0.0], [0, -0.56]]: sp.append(["lo", 0x8a8c90, q[0] * SW, q[1] * SW, 0.016, 0.011, 0.011, 0.006])
			_mesh(sg, sp)
			var wp := _group(sg, "", 0, 0.085, 0.017)
			wp.mat = "word"; wp.text = L.shield.to_upper(); wp.s = [2.7, 1.35, 1.0]
		_group(elbow, "hold%d" % i, 0, -0.275).r[0] = PI / 2

		# legs, and the sneakers: canvas upper to the ankle, rubber sole and toe cap, laces
		var lp := _group(hip, "leg%d" % i, s * 0.085 * build)
		var bare := legwear == "shorts" and not nude
		var tights := legwear == "skirt" and not nude
		var puff := 0.014 if bundled else 0.0
		var legC := skin if bare else (0x18181c if tights else bottom)
		if checker: _mesh(lp, [["cap", 0xffffff, 0, -0.21, 0, th, th * 1.02, th], ["sph", 0xffffff, 0, -0.42, 0.004, sh + 0.012, sh + 0.014, sh + 0.014]], cloth).wrap = [6, 0.07]
		else:
			var thi := [["cap", legC, 0, -0.21, 0, th + puff, th * 1.02, th + puff], ["sph", legC, 0, -0.42, 0.004, sh + 0.012 + puff, sh + 0.014, sh + 0.014 + puff]]
			if bare: thi.append(["cyl", bottom, 0, -0.12, 0, th + 0.012, 0.26, th + 0.012])
			_mesh(lp, thi)
		var knee := _group(lp, "knee%d" % i, 0, -0.42)
		if checker: _mesh(knee, [["cap", 0xffffff, 0, -0.19, 0, sh, sh * 1.2, sh]], cloth).wrap = [6, 0.07]
		var shin := [["lo", CANVAS, 0, -0.3, 0, 0.01, 0.01, 0.01] if checker else ["cap", legC, 0, -0.19, 0, sh + puff, sh * 1.2, sh + puff],
			["box", RUBBER, 0, -0.447, 0.045, 0.098, 0.026, 0.27], ["box", 0x1a1a1c, 0, -0.436, 0.045, 0.1, 0.006, 0.272],        # sole, with the stripe round it
			["box", CANVAS, 0, -0.405, 0.02, 0.088, 0.062, 0.2], ["sph", CANVAS, 0, -0.41, 0.115, 0.044, 0.036, 0.06],            # the upper
			["sph", RUBBER, 0, -0.418, 0.148, 0.045, 0.03, 0.036],                                                           # toe cap
			["cyl", CANVAS, 0, -0.33, -0.004, 0.05, 0.11, 0.056], ["cyl", RUBBER, 0, -0.277, -0.004, 0.052, 0.008, 0.058],         # the high top, and its rim
			["box", CANVAS, 0, -0.35, 0.05, 0.04, 0.09, 0.02, -0.5, 0, 0]]                                                   # tongue
		for k in 4: shin.append(["box", RUBBER, 0, -0.378 + k * 0.022, 0.075 - k * 0.013, 0.06, 0.006, 0.008, -0.5, 0, 0.25 if k & 1 else -0.25])   # laces
		if bare: shin.append(["cyl", R.pick([0x0e0e11, 0xcfcdc6]), 0, -0.255, -0.002, sh + 0.004, 0.06, sh + 0.006])          # a sock showing
		_mesh(knee, shin)
	var tall: float = L.height / 175.5                                      # the figure as modelled stands 1.755 m
	g.s = [tall, tall, tall]
	return { tall = tall, tree = g }
