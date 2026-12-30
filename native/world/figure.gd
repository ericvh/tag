class_name Figure
extends Node3D
## One player's body. The web game builds its figures from lists of simple shapes; it writes those
## lists out (data/figures.json, see test/export-figures.mjs) and this puts them back together, so
## a figure here is the same figure. pose() is the web game's posing, ported from site/world.js.

static var _shapes := {}          # name -> [PackedVector3Array positions, PackedVector3Array normals]
static var _data := {}
static var _body_mat: StandardMaterial3D
static var _check_tex: ImageTexture
static var _glitter_tex: ImageTexture

var joints := {}                  # g fig hip body head arm0 arm1 elbow0 elbow1 hold0 hold1 leg0 leg1 knee0 knee1
var tall := 1.0
var phase := randf() * 6.0
var pk := 0.0
var num := 0
var eye_mat: StandardMaterial3D
var body_mats: Array[StandardMaterial3D] = []
var labels: Array[Label3D] = []
var bubble: Label3D
var bubble_until := 0.0
var is_ghost := false
var look = null                   # the look this figure was made from (null: a stranger's, by number)
var person: Person                # the realistic person drawn in this figure's place, once there is one (people/)
var _job = null
var _shield_from: Node
var _shield_at: Transform3D

static func load_data() -> void:
	if not _data.is_empty(): return
	_data = JSON.parse_string(FileAccess.get_file_as_string("res://data/figures.json"))
	for k in _data.shapes:
		var p: Array = _data.shapes[k].p
		var n: Array = _data.shapes[k].n
		var pv := PackedVector3Array()
		var nv := PackedVector3Array()
		pv.resize(p.size() / 3); nv.resize(p.size() / 3)
		for i in pv.size():
			pv[i] = Vector3(p[i * 3], p[i * 3 + 1], p[i * 3 + 2]); nv[i] = Vector3(n[i * 3], n[i * 3 + 1], n[i * 3 + 2])
		_shapes[k] = [pv, nv]

## The figure for a member of the cast (by id), or for a stranger (by the number on their shirt), as the web game exported them.
static func create(cast_id: String, number: int) -> Figure:
	load_data()
	return _make(_data.figures[cast_id] if _data.figures.has(cast_id) else _data.strangers[clampi(number, 1, 14)], number)

## The figure for any look at all (clean it with CastKit.clean_look first if it came from outside), or for a stranger if look is null.
static func from_look(look, number: int) -> Figure:
	load_data()
	var f := _make(FigureParts.build(look, number), number)
	f.look = look
	return f

static func _make(d: Dictionary, number: int) -> Figure:
	var f := Figure.new()
	f.num = number
	f.tall = d.tall
	f.eye_mat = StandardMaterial3D.new()
	f.eye_mat.shading_mode = BaseMaterial3D.SHADING_MODE_UNSHADED
	f.eye_mat.albedo_color = Color.html("#0c0c10")
	var root := f._build(d.tree, f)
	f.joints["g"] = f
	f.scale = Vector3(d.tree.s[0], d.tree.s[1], d.tree.s[2])
	for c in root: f.add_child(c)
	f.bubble = Label3D.new()
	f.bubble.billboard = BaseMaterial3D.BILLBOARD_ENABLED
	f.bubble.font_size = 56; f.bubble.pixel_size = 0.0034; f.bubble.outline_size = 14
	f.bubble.position.y = 2.05; f.bubble.visible = false; f.bubble.no_depth_test = false
	f.add_child(f.bubble)
	for l in f.labels: l.visibility_range_end = 14.0        # each number and word is a draw call of its own, and unreadable from there
	return f

func _build(t: Dictionary, owner_fig: Figure) -> Array:
	# returns the built children of this tree node (the top node is the figure itself)
	var out: Array = []
	for c in t.get("c", []):
		var n: Node3D = _node(c)
		if n != null:
			out.append(n)
			for k in _build(c, owner_fig): n.add_child(k)
	return out

func _node(t: Dictionary) -> Node3D:
	var n: Node3D
	var mat: String = t.get("mat", "")
	if mat == "":
		n = Node3D.new()
	elif mat == "bib":
		var l := Label3D.new()
		l.text = str(num); l.font_size = 64; l.pixel_size = 0.0016; l.modulate = Color.html("#7d8087"); l.outline_size = 0
		l.shaded = true; l.double_sided = false; l.alpha_cut = Label3D.ALPHA_CUT_DISCARD
		labels.append(l); n = l
	elif mat == "word":
		var l := Label3D.new()
		var text: String = t.get("text", "")
		l.text = text; l.font_size = 48; l.modulate = Color.html("#e9e6dc"); l.outline_size = 0; l.double_sided = false
		l.pixel_size = 0.125 / (maxi(text.length(), 4) * 0.62 * 48.0)      # the board is 0.14 wide before its own scale
		l.shaded = true; l.alpha_cut = Label3D.ALPHA_CUT_DISCARD
		labels.append(l); n = l
	elif mat == "logo" and t.has("logo") and t.logo.kind == "text":
		n = _shirt_words(t.logo.text); labels.append(n)
	elif mat == "logo":
		var mi := MeshInstance3D.new()
		var q := QuadMesh.new(); q.size = Vector2(0.14, 0.14); mi.mesh = q
		var m := StandardMaterial3D.new()
		m.albedo_texture = _logo_tex(t.logo) if t.has("logo") else _picture(t.get("img", ""))
		m.transparency = BaseMaterial3D.TRANSPARENCY_ALPHA; m.albedo_color = Color.html("#b9bcc4"); m.cull_mode = BaseMaterial3D.CULL_BACK
		mi.material_override = m; n = mi
	else:
		var mi := MeshInstance3D.new()
		mi.mesh = _bake(t.parts, t.get("wrap"))
		if mat == "eye": mi.material_override = eye_mat
		elif mat == "check" or mat == "glitter":
			var m := StandardMaterial3D.new()
			m.albedo_texture = _pattern(mat); m.texture_filter = BaseMaterial3D.TEXTURE_FILTER_NEAREST; m.texture_repeat = true
			if mat == "glitter":
				m.emission_enabled = true; m.emission_texture = m.albedo_texture; m.emission_energy_multiplier = 0.3; m.metallic_specular = 1.0; m.roughness = 0.25
			mi.material_override = m; body_mats.append(m)
		else:
			var m := StandardMaterial3D.new()
			m.vertex_color_use_as_albedo = true; m.vertex_color_is_srgb = true; m.roughness = 0.95
			Cine.dress(m, "body")
			mi.material_override = m; body_mats.append(m)
		n = mi
	n.rotation_order = EULER_ORDER_XYZ
	n.position = Vector3(t.p[0], t.p[1], t.p[2])
	n.rotation = Vector3(t.r[0], t.r[1], t.r[2])
	n.scale = Vector3(t.s[0], t.s[1], t.s[2])
	if t.has("name"): joints[t.name] = n
	return n

static var _logo_cache := {}
static func _logo_tex(logo: Dictionary) -> ImageTexture:
	if logo.kind == "image": return _picture(logo.img)
	if _logo_cache.is_empty():
		var d: Dictionary = JSON.parse_string(FileAccess.get_file_as_string("res://data/emblems.json"))
		for k in d: _logo_cache[k] = _picture(d[k])
	return _logo_cache.get(logo.emblem)

## A picture from a data address, fitted into a square. Null if it cannot be read.
static func _picture(url: String) -> ImageTexture:
	if not url.contains(","): return null
	var raw := Marshalls.base64_to_raw(url.get_slice(",", 1))
	var img := Image.new()
	var err := img.load_png_from_buffer(raw) if url.begins_with("data:image/png") else (img.load_jpg_from_buffer(raw) if url.begins_with("data:image/jpeg") else img.load_webp_from_buffer(raw))
	if err != OK or img.is_empty(): return null
	var w := img.get_width()
	var h := img.get_height()
	if w != h:
		img.convert(Image.FORMAT_RGBA8)
		var side := maxi(w, h)
		var sq := Image.create(side, side, false, Image.FORMAT_RGBA8)
		sq.blit_rect(img, Rect2i(0, 0, w, h), Vector2i((side - w) / 2, (side - h) / 2)); img = sq
	return ImageTexture.create_from_image(img)

## Words on a shirt: up to three short rows, in the page's display type.
static func _shirt_words(text: String) -> Label3D:
	var rows := []
	for w in text.strip_edges().to_upper().split(" ", false):
		if rows.size() and (rows[-1] + " " + w).length() <= 9: rows[-1] += " " + w
		else: rows.append(w)
	rows = rows.slice(0, 3)
	var l := Label3D.new()
	l.font = Look.font("display"); l.font_size = 96; l.outline_size = 0; l.modulate = Color.html("#b9b9b0")
	var wide := 1.0
	for r in rows: wide = maxf(wide, l.font.get_string_size(r, HORIZONTAL_ALIGNMENT_LEFT, -1, 96).x)
	l.pixel_size = minf(0.14 / 128 * 40 / 96, 0.129 / wide)
	l.line_spacing = -18; l.text = "\n".join(rows)
	l.shaded = true; l.double_sided = false; l.alpha_cut = Label3D.ALPHA_CUT_DISCARD
	return l

## Parts are [shape, colour, x, y, z, sx, sy, sz, rx, ry, rz]: the shape scaled, turned (X then Y
## then Z, as three.js does) and moved, then all merged into one mesh coloured per vertex.
static func _bake(parts: Array, wrap) -> ArrayMesh:
	var total := 0
	for p in parts: total += _shapes[p[0]][0].size()
	var pos := PackedVector3Array(); pos.resize(total)
	var nor := PackedVector3Array(); nor.resize(total)
	var col := PackedColorArray(); col.resize(total)
	var o := 0
	for p in parts:
		var sp: PackedVector3Array = _shapes[p[0]][0]
		var sn: PackedVector3Array = _shapes[p[0]][1]
		var rot := Basis.from_euler(Vector3(p[8], p[9], p[10]), EULER_ORDER_XYZ)
		var sc := Vector3(p[5], p[6], p[7])
		var inv := Vector3(1.0 / sc.x if sc.x != 0 else 0.0, 1.0 / sc.y if sc.y != 0 else 0.0, 1.0 / sc.z if sc.z != 0 else 0.0)
		var at := Vector3(p[2], p[3], p[4])
		var c := Color.hex((int(p[1]) << 8) | 0xFF)
		for i in range(0, sp.size(), 3):
			# three.js winds its triangles the other way from Godot: swap two corners of each
			for k in 3:
				var src := i + (k if k == 0 else 3 - k)
				pos[o] = rot * (sp[src] * sc) + at
				nor[o] = (rot * (sn[src] * inv)).normalized()
				col[o] = c
				o += 1
	var arrays := []
	arrays.resize(Mesh.ARRAY_MAX)
	arrays[Mesh.ARRAY_VERTEX] = pos; arrays[Mesh.ARRAY_NORMAL] = nor; arrays[Mesh.ARRAY_COLOR] = col
	if wrap != null:
		# patterned cloth: wrapped round the limb by where its surface is
		var uv := PackedVector2Array(); uv.resize(total)
		for i in range(0, total, 3):
			var u := [0.0, 0.0, 0.0]
			for k in 3: u[k] = atan2(pos[i + k].x, pos[i + k].z) / 6.2832
			var hi: float = maxf(u[0], maxf(u[1], u[2]))
			for k in 3:
				if hi - u[k] > 0.5: u[k] += 1.0
				uv[i + k] = Vector2(u[k] * wrap[0] / 2.0, pos[i + k].y / (wrap[1] * 2.0))
		arrays[Mesh.ARRAY_TEX_UV] = uv
	var m := ArrayMesh.new()
	m.add_surface_from_arrays(Mesh.PRIMITIVE_TRIANGLES, arrays)
	return m

static func _pattern(kind: String) -> ImageTexture:
	if kind == "check":
		if _check_tex == null:
			var img := Image.create(32, 32, false, Image.FORMAT_RGB8)
			for y in 32:
				for x in 32: img.set_pixel(x, y, Color.html("#0b0b0e") if ((x < 16) == (y < 16)) else Color.html("#d6d3ca"))
			_check_tex = ImageTexture.create_from_image(img)
		return _check_tex
	if _glitter_tex == null:
		var img := Image.create(64, 64, false, Image.FORMAT_RGB8)
		img.fill(Color.html("#8d8f9c"))
		var h := 7
		var cols := ["#ffffff", "#e8ecff", "#fff3c9", "#c9d2ff", "#ffd9f2", "#5d5f6c"]
		for i in 900:
			var r := []
			for k in 4:
				h = (h * 1103515245 + 12345) & 0xFFFFFFFF; r.append((h >> 8) / 16777216.0)
			var c := Color.html(cols[int(r[0] * 6)])
			var s := 2 if r[1] < 0.2 else 1
			var px := int(r[2] * 64)
			var py := int(r[3] * 64)
			for dy in s:
				for dx in s: img.set_pixel(mini(63, px + dx), mini(63, py + dy), c)
		_glitter_tex = ImageTexture.create_from_image(img)
	return _glitter_tex

## Asks for a realistic person to be drawn in place of this figure. Until they are ready, and for bears and bunnies
## always, the figure is what is seen.
func want_person() -> void:
	var L: Dictionary = look if look != null else CastKit.look_for(num)
	if person != null or _job != null or not People.on or not HumanKit.can_be_person(L): return
	_job = People.ask(L, num, _got_person)

func _got_person(p: Person) -> void:
	_job = null
	if p == null: return
	person = p
	add_child(p)
	joints.fig.visible = false
	var sh := shield()
	if sh != null:
		_shield_from = sh.get_parent(); _shield_at = sh.transform
		sh.reparent(p.shield_home, false); sh.position = Vector3(0.02, 0.09, 0.075)

## Back to the simple figure; the person is kept for another time.
func drop_person() -> void:
	if _job != null: _job.off = true; _job = null
	if person == null: return
	if _shield_from != null and person.shield_home.get_child_count() > 0:
		var sh := person.shield_home.get_child(0)
		sh.reparent(_shield_from, false); sh.transform = _shield_at
	_shield_from = null
	People.give(person); person = null
	joints.fig.visible = true

## Where something held in a hand is hung: 1 the weapon hand, 0 the other.
func hold(i: int) -> Node3D:
	return person.grips[i] if person != null else joints["hold%d" % i]

## Words over someone's head for a few seconds.
func say(text: String, color: Color, secs: float, now: float) -> void:
	bubble.text = text; bubble.modulate = color; bubble.visible = true; bubble_until = now + secs

## The wearer's own body, as they see it looking down: no head, and no arms, because their hands are drawn where they
## really are. It hangs a little behind the eyes, and turns after the head and not with it, as a body does.
var _own_yaw := NAN
const OWN_BACK := 0.2

func own() -> void:
	for k in ["head", "arm0", "arm1"]: joints[k].visible = false
	bubble.visible = false

## The shield on the left forearm, or null.
func shield() -> Node3D:
	for c in joints.elbow1.get_children():
		if not (c is MeshInstance3D) and c != joints.hold1: return c
	return null

## After pose(), each frame. Not seen while lying down, climbing or hanging, when a body would be in the way of your eyes.
func own_pose(a: Sim.Agent, dt: float, wanted: bool) -> void:
	visible = wanted and pk < 1.2 and a.cling == null and a.climb == null and not a.hang and not a.onBars and a.bat == null
	bubble.visible = false
	if is_nan(_own_yaw): _own_yaw = a.yaw
	var off := Sim.angDiff(a.yaw, _own_yaw)
	if a.moving: _own_yaw += off * minf(1.0, dt * 6)
	elif absf(off) > 0.8: _own_yaw += off - signf(off) * 0.8
	rotation.y = _own_yaw
	var back := OWN_BACK + 0.16 * clampf(pk, 0.0, 1.0)          # squatting, the chest comes forward over the knees
	position -= Vector3(sin(a.yaw), 0, cos(a.yaw)) * back

func _ease(node: Node3D, axis: int, target: float, k: float) -> void:
	var r := node.rotation
	r[axis] += (target - r[axis]) * k
	node.rotation = r

## Put the body where the rules say this player is, standing, creeping, crawling, hanging or climbing.
func pose(a: Sim.Agent, dt: float, time: float, show_roles: bool, is_me: bool) -> void:
	position = Vector3(a.x, a.y + ((0.25 + sin(time * 2 + a.id) * 0.08) if a.ghost else 0.0), a.z)
	rotation.y = [PI, PI / 2, 0.0, -PI / 2][a.cling.d & 3] if a.cling != null else a.yaw
	# Nobody's eyes give them away. Only with hidden identities switched off do eyes glow.
	var k := (3 if a.ghost else (2 if a.role == "vampire" else 1)) if (show_roles and not is_me) else 0
	eye_mat.albedo_color = Color.html("#ff2a1a") if k == 2 else (Color.html("#9fd0ff") if k == 1 else (Color.WHITE if k == 3 else Color.html("#0c0c10")))
	if a.ghost and not is_ghost:
		is_ghost = true
		for m in body_mats:
			m.vertex_color_use_as_albedo = false; m.albedo_texture = null; m.albedo_color = Color(0.81, 0.88, 1.0, 0.3); m.transparency = BaseMaterial3D.TRANSPARENCY_ALPHA
		for l in labels: l.modulate.a = 0.5
	var hip: Node3D = joints.hip
	var body: Node3D = joints.body
	var head: Node3D = joints.head
	var fig: Node3D = joints.fig
	# posture: 0 standing, 1 a deep crouch, 2 flat on the belly. pk follows it smoothly.
	var post := 0 if a.stun > 0 else a.post
	var kk := minf(1.0, dt * 14)
	pk += (post - pk) * minf(1.0, dt * 9)
	var cr := minf(1.0, pk)
	var pr := maxf(0.0, pk - 1)
	# gait: thighs swing, each knee folds as its leg comes forward, the body leans into a run
	var run := 1.0 if (a.moving and a.stun <= 0) else 0.0
	var fast := 1.0 if a.running else 0.0
	if run > 0: phase += dt * (6.0 if post == 2 else (8.0 if post == 1 else (15.0 if fast > 0 else (5.5 if a.sneak else 11.0))))
	var sw := sin(phase) * (0.95 if fast > 0 else 0.75) if run > 0 else 0.0
	var cph := cos(phase)
	var bars := a.onBars
	var lT := sw
	var rT := -sw
	var lK := (0.18 + maxf(0.0, -cph) * (1.05 + fast * 0.4)) if run > 0 else 0.04
	var rK := (0.18 + maxf(0.0, cph) * (1.05 + fast * 0.4)) if run > 0 else 0.04
	var lean := (0.13 + fast * 0.16) if run > 0 else 0.0
	var hipY := 0.88
	var headX := 0.0
	if bars:
		lT = sin(phase) * 0.18; rT = -lT; lK = 0.35; rK = 0.35; lean = 0.0
	if a.sneak and run > 0 and post == 0 and not bars:       # creeping: knees soft, weight forward, short steps
		lT *= 0.6; rT *= 0.6; lK += 0.25; rK += 0.25; lean = 0.3; hipY = 0.8
	var cling := a.cling != null
	if cling:                                                # knees up, feet against the boards
		lT = -0.75 + (sin(phase) * 0.25 if run > 0 else 0.0); rT = -0.75 - (sin(phase) * 0.25 if run > 0 else 0.0); lK = 1.25; rK = 1.25; lean = -0.06
	if cr > 0.01:                                            # squat: thighs forward, shins folded under, chest down over the knees
		var q := cr * (1 - pr)
		lT += (-1.7 + sw * 0.3 - lT) * q; rT += (-1.7 - sw * 0.3 - rT) * q; lK += (2.3 - lK) * q; rK += (2.3 - rK) * q
		lean += (0.85 - lean) * q; hipY += (0.36 - hipY) * q; headX = -0.55 * q
	if pr > 0.01:                                            # belly crawl: flat out, knees and elbows working
		lT = lT * (1 - pr) + pr * (maxf(0.0, sin(phase)) * -0.5 if run > 0 else -0.05); rT = rT * (1 - pr) + pr * (maxf(0.0, -sin(phase)) * -0.5 if run > 0 else -0.05)
		lK = lK * (1 - pr) + pr * (maxf(0.0, sin(phase)) * 0.9 if run > 0 else 0.1); rK = rK * (1 - pr) + pr * (maxf(0.0, -sin(phase)) * 0.9 if run > 0 else 0.1)
		lean *= 1 - pr; hipY += (0.88 - hipY) * pr; headX = headX * (1 - pr) - 1.05 * pr
	fig.rotation.x = pr * PI / 2; fig.position = Vector3(0, pr * 0.14, -pr * 0.95)
	hip.position.y += (hipY - hip.position.y) * kk
	_ease(joints.leg0, 0, lT, kk); _ease(joints.leg1, 0, rT, kk)
	_ease(joints.knee0, 0, lK, kk); _ease(joints.knee1, 0, rK, kk)
	_ease(body, 0, lean, kk); _ease(head, 0, headX, kk)
	body.position.y = 0.12 + (absf(sin(phase)) * 0.03 if (run > 0 and post == 0 and not bars) else 0.0)
	bubble.position.y = 2.05 - cr * 0.85 - pr * 0.55
	var crouch := 0.86 if a.stun > 0 else 1.0
	scale.y += (tall * crouch - scale.y) * minf(1.0, dt * 8)
	# arms: shoulder and elbow bend for the weapon arm (r) and the other (l)
	var rArm := -sw * 0.6
	var lArm := sw * 0.6
	var rEl := 0.25 + run * (0.75 + fast * 0.5)
	var lEl := rEl
	var lz := 0.0
	var rz := 0.0
	var held := a.held.size()
	var jab := sin(minf(1.0, (0.3 - a.reachT) / 0.3) * PI) if a.reachT > 0 else 0.0
	if cr > 0.5 and pr < 0.5:                                # hands forward for balance
		rArm = -0.9 - sw * 0.3; lArm = -0.9 + sw * 0.3; rEl = 1.2; lEl = 1.2
	if pr >= 0.5:                                            # elbows out, dragging along
		rArm = -2.7 + (sin(phase) * 0.35 if run > 0 else 0.0); lArm = -2.7 - (sin(phase) * 0.35 if run > 0 else 0.0); rEl = 1.25; lEl = 1.25; rz = -0.5; lz = 0.5
	if held > 0 and pr < 0.5:                                # carried upright in front
		rArm = -0.75; rEl = 0.95
	if held > 1 and pr < 0.5:
		lArm = -0.75; lEl = 0.95
	if a.reachT > 0:                                         # the stab, or a hand out for a shoulder
		if held > 0:
			rArm = -0.75 - jab * 0.8 - pr * 1.6; rEl = 0.95 - jab * 0.9
		else:
			rArm = -1.2 - jab * 0.4 - pr * 1.4; rEl = 0.5 - jab * 0.45
	if a.waveT > 0 and held == 1:                            # the cross, swept side to side
		rArm = -1.35 - pr * 1.2; rEl = 0.55; rz = sin(time * 13) * 0.7
	if a.shield:                                             # forearm across the eyes
		lArm = -1.9; lEl = 1.7; lz = -0.55
	if a.climb != null or a.hang:                            # hauling themselves up
		rArm = -2.9; lArm = -2.9; rEl = 0.25; lEl = 0.25; lz = 0.0; rz = 0.0
	if cling:                                                # elbows bent, hands on the lip, shuffling sideways
		var sh := sin(phase) * 0.3 if run > 0 else 0.0
		rArm = -1.6; lArm = -1.6; rEl = 1.45; lEl = 1.45; rz = -0.12 - maxf(0.0, sh); lz = 0.12 + maxf(0.0, -sh)
	if bars:                                                 # hand over hand along the bars
		rArm = -3.0 + maxf(0.0, sin(phase)) * 0.3; lArm = -3.0 + maxf(0.0, -sin(phase)) * 0.3; rEl = 0.12; lEl = 0.12; lz = 0.0; rz = 0.0
	if a.pose:                                               # Hightower: both arms up to meet the partner's
		rArm = -2.5; lArm = -2.5; rEl = 0.05; lEl = 0.05; lz = 0.0; rz = 0.0
	if a.stun > 0:                                           # hands on head, counting
		rArm = -2.5; lArm = -2.5; rEl = 1.5; lEl = 1.5
	_ease(joints.arm1, 0, rArm, kk); _ease(joints.arm0, 0, lArm, kk)
	_ease(joints.elbow1, 0, -rEl, kk); _ease(joints.elbow0, 0, -lEl, kk)
	joints.arm0.rotation.z = lz; joints.arm1.rotation.z = rz
	if person != null:
		if a.ghost: person.haunt()
		person.shine(k != 0, eye_mat)
		var cam := get_viewport().get_camera_3d() if is_inside_tree() else null
		person.follow(self, a, cam.global_position.distance_to(global_position) if cam != null else 0.0)
	if a.stun > 0 and not is_me: say("%d one-thousand" % mini(10, floori(10 - a.stun) + 1), Color.html("#d6ee58"), 0.3, time)
	if time > bubble_until: bubble.visible = false
