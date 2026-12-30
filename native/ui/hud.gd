class_name Hud
extends Node3D
## Words and gauges during a game. What to say is worked out once (`_read`), as the web game's updateHud does;
## it is shown over the picture at a desk, and in the headset on two small panels: one low in view for what
## matters now (a banner, the count when stunned, what you can do here, your breath), and one on the left wrist
## for who you are, what you hold and what has happened.

var main
var _front: Control               # the panel in view, or the whole screen at a desk
var _wrist: Control               # the wrist panel, or a corner of the screen
var _front_view: SubViewport
var _front_mesh: MeshInstance3D
var _wrist_view: SubViewport
var _wrist_mesh: MeshInstance3D
var _layer: CanvasLayer
var _veil: ColorRect
var _edge: MeshInstance3D         # darkens the edges of sight while moving, for those who want it
var _edge_a := 0.0
var _banner: Label
var _stun: Label
var _stun_small: Label
var _prompt: Label
var _breath: Array = []           # [row, label, bar] for each place it is shown
var _chip: Label
var _status: Label
var _powers: HBoxContainer
var _gait: Label
var _log: Label
var _key := ""

const FRONT := Vector2i(960, 400)
const WRIST := Vector2i(640, 460)

func setup(main_, in_world: bool) -> void:
	main = main_
	_front = _make_front()
	_wrist = _make_wrist()
	if in_world:
		_front_view = _viewport(FRONT, _front); _front_mesh = _quad(_front_view, 0.86, 12)
		_front_mesh.position = Vector3(0, -0.3, -1.05); _front_mesh.rotation.x = -0.28
		main.cam.add_child(_front_mesh)
		_wrist_view = _viewport(WRIST, _wrist); _wrist_mesh = _quad(_wrist_view, 0.21, 11)
		# over the back of the left forearm, tipped towards the eyes, like a large watch
		_wrist_mesh.position = Vector3(-0.03, 0.09, 0.06); _wrist_mesh.rotation = Vector3(-0.9, 0.25, 0)
		main.hands[0].add_child(_wrist_mesh)
		_edge = MeshInstance3D.new()
		var q := QuadMesh.new(); q.size = Vector2(2, 2); _edge.mesh = q
		var sh := Shader.new()
		sh.code = "shader_type spatial;\nrender_mode unshaded, depth_test_disabled, depth_draw_never, fog_disabled, cull_disabled;\nuniform float amount = 0.0;\nvoid vertex(){ POSITION = vec4(VERTEX.xy, 1.0, 1.0); }\nvoid fragment(){ float d = length(UV - vec2(0.5)) * 2.0; ALBEDO = vec3(0.0); ALPHA = smoothstep(0.55, 0.95, d) * amount; }"
		var m := ShaderMaterial.new(); m.shader = sh; m.render_priority = 8; _edge.material_override = m
		_edge.extra_cull_margin = 1000.0; _edge.visible = false
		main.cam.add_child(_edge)
	else:
		_layer = CanvasLayer.new()
		_layer.layer = 2
		add_child(_layer)
		_veil = ColorRect.new()
		_veil.color = Color(0.015, 0.02, 0.05, 0.93); _veil.visible = false; _veil.set_anchors_preset(Control.PRESET_FULL_RECT); _veil.mouse_filter = Control.MOUSE_FILTER_IGNORE
		_layer.add_child(_veil)
		_layer.add_child(_front); _layer.add_child(_wrist)
		_front.resized.connect(_fit); get_viewport().size_changed.connect(_fit)
		_fit()
	hide_all()

## As big, and as low, as the wearer asked for on the Comfort page.
func _place() -> void:
	var k: float = [0.8, 1.0, 1.3][clampi(main.words, 0, 2)]
	if _front_mesh.scale.x == k and _at == main.words_at: return
	_at = main.words_at
	_front_mesh.scale = Vector3.ONE * k; _wrist_mesh.scale = Vector3.ONE * k
	_front_mesh.position = Vector3(0, [-0.42, -0.3, -0.14][clampi(_at, 0, 2)], -1.05)
	_front_mesh.rotation.x = [-0.38, -0.28, -0.13][clampi(_at, 0, 2)]

var _at := -1

func _viewport(size: Vector2i, c: Control) -> SubViewport:
	var v := SubViewport.new()
	v.size = size; v.transparent_bg = true; v.disable_3d = true
	add_child(v); v.add_child(c)
	return v

func _quad(v: SubViewport, wide: float, prio: int) -> MeshInstance3D:
	var mi := MeshInstance3D.new()
	var q := QuadMesh.new()
	q.size = Vector2(wide, wide * v.size.y / v.size.x)
	mi.mesh = q
	mi.material_override = Menu._flat_mat(prio)
	mi.material_override.albedo_texture = v.get_texture()
	return mi

func _fit() -> void:
	var win := get_viewport().get_visible_rect().size
	var k := win.y / 900.0
	_front.scale = Vector2(k, k); _front.position = Vector2((win.x - FRONT.x * k) / 2, win.y - (FRONT.y + 10) * k)
	_wrist.scale = Vector2(k, k) * 0.8; _wrist.position = Vector2(12, 12) * k

func _text(size: int, color: Color, which := "body") -> Label:
	var l := Look.label("", size, color, which)
	l.autowrap_mode = TextServer.AUTOWRAP_WORD_SMART
	l.add_theme_constant_override("outline_size", 10); l.add_theme_color_override("font_outline_color", Color(0.02, 0.03, 0.07, 0.85))
	return l

func _make_front() -> Control:
	var v := VBoxContainer.new()
	v.size = FRONT; v.custom_minimum_size = FRONT; v.mouse_filter = Control.MOUSE_FILTER_IGNORE
	v.alignment = BoxContainer.ALIGNMENT_END
	v.add_theme_constant_override("separation", 8)
	_banner = _text(50, Look.MOON, "display")
	_stun = _text(110, Look.TAPE, "display"); _stun_small = _text(26, Look.MOON)
	_prompt = _text(28, Look.TAPE)
	for l in [_banner, _stun, _stun_small, _prompt]:
		l.horizontal_alignment = HORIZONTAL_ALIGNMENT_CENTER
		v.add_child(l)
	_stun.add_theme_constant_override("line_spacing", -30)
	v.add_child(_make_breath(true))
	return v

func _make_breath(centre: bool) -> HBoxContainer:
	var r := HBoxContainer.new()
	r.alignment = BoxContainer.ALIGNMENT_CENTER if centre else BoxContainer.ALIGNMENT_BEGIN
	r.add_theme_constant_override("separation", 12)
	var l := _text(24, Look.MOON); l.autowrap_mode = TextServer.AUTOWRAP_OFF; l.text = "Breath"
	r.add_child(l)
	var b := ProgressBar.new()
	b.show_percentage = false; b.max_value = 1.0; b.step = 0.001; b.custom_minimum_size = Vector2(300, 18)
	b.size_flags_vertical = Control.SIZE_SHRINK_CENTER
	b.add_theme_stylebox_override("background", Look.box(Color(0.05, 0.08, 0.17, 0.8), Color(Look.MOON, 0.35), 8, 0, 1))
	r.add_child(b)
	_breath.append([r, l, b])
	return r

func _make_wrist() -> Control:
	var p := PanelContainer.new()
	p.size = WRIST; p.custom_minimum_size.x = WRIST.x; p.mouse_filter = Control.MOUSE_FILTER_IGNORE
	p.add_theme_stylebox_override("panel", Look.box(Color(Look.NIGHT, 0.72), Look.LINE, 20, 18))
	var v := VBoxContainer.new()
	v.add_theme_constant_override("separation", 6)
	p.add_child(v)
	var top := HBoxContainer.new()
	top.add_theme_constant_override("separation", 18)
	v.add_child(top)
	_chip = _text(42, Look.HUMAN, "display"); _chip.autowrap_mode = TextServer.AUTOWRAP_OFF
	_gait = _text(24, Look.DIM); _gait.autowrap_mode = TextServer.AUTOWRAP_OFF; _gait.size_flags_vertical = Control.SIZE_SHRINK_CENTER
	top.add_child(_chip); top.add_child(_gait)
	_status = _text(26, Look.MOON); v.add_child(_status)
	_powers = HBoxContainer.new(); _powers.add_theme_constant_override("separation", 10); v.add_child(_powers)
	v.add_child(_make_breath(false))
	_log = _text(24, Color("c3cbe0")); v.add_child(_log)
	return p

func hide_all() -> void:
	if _layer != null: _layer.visible = false
	else:
		_front_mesh.visible = false; _wrist_mesh.visible = false; _edge.visible = false
		_front_view.render_target_update_mode = SubViewport.UPDATE_DISABLED; _wrist_view.render_target_update_mode = SubViewport.UPDATE_DISABLED

static func _put(l: Label, t: String) -> void:
	if l.text != t: l.text = t
	l.visible = t != ""

func update(dt: float) -> void:
	var g: Dictionary = main.g
	var me: Sim.Agent = main.me
	var show_front := false
	var dealing: bool = g.phase == "deal"
	# who you are
	var amHead: bool = g.head == me.id
	var role: String = me.role
	if g.phase == "deal" or g.phase == "place": role = "vampire" if amHead else "human"
	var chip := "Ghost" if me.ghost else "%s #%d" % [role.capitalize(), me.num]
	var color := Color.WHITE if me.ghost else (Look.VAMPIRE if role == "vampire" else Look.HUMAN)
	if me.grace > 0:
		chip = "Nothing for %d" % ceili(me.grace); color = Look.TAPE
	_put(_chip, chip)
	if _chip.get_theme_color("font_color") != color: _chip.add_theme_color_override("font_color", color)
	# how you stand
	var status := ""
	if me.ghost: status = "Out of the game. Walk where you like and watch."
	elif me.grace > 0: status = "Just turned: nobody can touch you and the ground is safe."
	elif me.role == "human" and g.phase == "play":
		status = "Holding two weapons: neither works." if me.held.size() == 2 else ("Holding the %s." % me.held[0].kind if me.held.size() else "Empty hands. Look for the glint of tape.")
	_put(_status, status)
	var vamp: bool = me.role == "vampire" and g.phase == "play" and me.grace <= 0 and not me.ghost
	_powers.visible = vamp
	if vamp:
		var key := "%s%s%s" % [me.powers.bat, me.powers.snatch, me.powers.mes]
		if key != _key:
			_key = key
			for c in _powers.get_children(): c.queue_free()
			for p in [["bat", "Bat"], ["snatch", "Snatch"], ["mes", "Mesmerize"]]:
				var on: bool = me.powers[p[0]]
				var l := RichTextLabel.new()
				l.bbcode_enabled = true; l.fit_content = true; l.autowrap_mode = TextServer.AUTOWRAP_OFF; l.scroll_active = false; l.mouse_filter = Control.MOUSE_FILTER_IGNORE
				l.add_theme_font_size_override("normal_font_size", 26)
				l.text = p[1] if on else "[color=#6b7590][s]%s[/s][/color]" % p[1]
				_powers.add_child(l)
	_put(_gait, "Sneaking" if me.sneak and not me.ghost else "")
	# breath
	var show_b: bool = not dealing and g.phase != "over" and not me.ghost and (me.stam < 0.995 or me.running)
	for b in _breath:
		b[0].visible = show_b
		if not show_b: continue
		b[2].value = me.stam
		var w: bool = me.winded
		if b[1].get_meta("w", -1) != int(w):
			b[1].set_meta("w", int(w)); b[1].text = "Winded" if w else "Breath"
			b[2].add_theme_stylebox_override("fill", Look.box(Look.BLOOD if w else Look.TAPE, Color.TRANSPARENT, 8, 0))
	# what matters now
	var ban: String = main.banner_text if main.now < main.banner_until else ""
	if g.phase == "over" or dealing: ban = ""
	_put(_banner, ban)
	var stunned: bool = me.stun > 0 and g.phase != "over"
	_put(_stun, str(mini(10, floori(10 - me.stun) + 1)) if stunned else "")
	_put(_stun_small, "one-thousand. You touched the ground: rooted until ten." if stunned else "")
	var pr := prompt() if not dealing and g.phase != "over" else ""
	_put(_prompt, pr)
	while main.log_lines.size() and main.log_lines[0][1] < main.now: main.log_lines.pop_front()
	_put(_log, "\n".join(([main.meter.line] if (main.show_meter and main.meter.line != "") else []) + main.log_lines.map(func(l): return l[0])))
	_wrist.size = Vector2(WRIST.x, 0)          # no taller than its words
	show_front = ban != "" or stunned or pr != "" or show_b
	if _layer != null:
		_layer.visible = not main.menu.is_open
		_veil.visible = me.shield
	else:
		var on: bool = not main.menu.is_open
		_front_mesh.visible = show_front and on
		_front_view.render_target_update_mode = SubViewport.UPDATE_ALWAYS if _front_mesh.visible else SubViewport.UPDATE_DISABLED
		_wrist_mesh.visible = on and not dealing
		_wrist_view.render_target_update_mode = SubViewport.UPDATE_ALWAYS if _wrist_mesh.visible else SubViewport.UPDATE_DISABLED
		_place()
		var want: float = [0.0, 0.6, 0.97][clampi(main.vignette, 0, 2)] if (me.moving and not me.stun > 0) else 0.0
		_edge_a = move_toward(_edge_a, want, dt * 5.0)
		_edge.visible = _edge_a > 0.01
		_edge.material_override.set_shader_parameter("amount", _edge_a)

## What you can do where you are, in the web game's words.
func prompt() -> String:
	var g: Dictionary = main.g
	var me: Sim.Agent = main.me
	var xr: bool = main.xr
	var out := ""
	if g.phase == "place":
		var left := maxf(0.0, g.playAt - Sim.CALL_T - g.t)
		var clock := "%d:%02d" % [int(left / 60), int(left) % 60]
		var people := 0
		var ready := 0
		for a: Sim.Agent in g.agents:
			if a.isPlayer:
				people += 1
				if a.ready: ready += 1
		if left <= 0: out = "Hands off: nothing is live until the call has been said."
		elif left < 2: out = "Here it comes..."
		elif not me.ready: out = "Hide. %s when you are set%s. The call comes in %s regardless." % ["Pull a trigger" if xr else "Press R", " (%d of %d ready)" % [ready, people] if people > 1 else "", clock]
		elif people > ready: out = "Ready. Waiting for %d more, or %s." % [people - ready, clock]
		else: out = "Ready. Waiting for the tower." if g.tower != null else "Ready."
	elif g.phase == "play" and not me.ghost and me.stun <= 0:
		if main.wood_at != null and not me.onWood and me.grounded and me.grace <= 0: out = "Now straight to the nearest wood: the marker shows where. Anywhere else and you count again."
		elif g.count != null: out = main.count_line
		elif me.role == "vampire":
			if me.flee > 0: out = "Driven off by the cross for %d." % ceili(me.flee)
			elif me.ward != null: out = "A cross is held against you. You cannot go closer."
			elif me.grace <= 0: out = "Touch a shoulder to turn them." if xr else "Click when you are at arm's length."
		elif me.grace <= 0:
			var near: Sim.Weapon = null
			if me.held.size() < 2:
				for w: Sim.Weapon in g.weapons:
					if w.holder == null and w.fly == null and Sim.hyp(w.x - me.x, w.z - me.z) < Sim.PICKUP and absf(w.y - me.y) < 1.9 and me.tossLock.get(w.id, 0.0) <= g.t: near = w
			var w := Sim.functional(me)
			if near != null: out = "%s: pick up the %s." % ["Grip" if xr else "E", near.kind]
			elif w != null and w.kind == "stake": out = "Stab: touch a chest or back with the padded end." if xr else "Click to stab: chest or back only. Wait for a stranger to touch it first."
			elif w != null and w.kind == "cross": out = "Wave it to hold them off. The trigger invokes it: every vampire you can see runs." if xr else "Click to wave it and hold them off. V invokes it: every vampire you can see runs."
	if me.ghost or me.stun > 0: return out
	# getting about: ducking, hatches, edges, bars
	var F: Dictionary = g.F
	var hc := Sim.cellAt(F, me.x, me.z)
	var hatch: bool = hc >= 0 and F.hatch[hc] and Sim.hyp(me.x - Sim.cellX(F, hc), me.z - Sim.cellZ(F, hc)) < 0.6
	var stick := "left stick" if main.lefty else "right stick"
	var down := stick + " down" if xr else "X"
	var up := stick.capitalize().replace("Stick", "stick") + " up" if xr else "Space"
	if me.duck > 0:
		if me.post == 0: return "Too low to walk in. %s to get down." % ("Crouch, or push the %s down" % stick if xr else "Press X")
		return "Lower still: %s." % ("get on your belly, or push the %s down again" % stick if xr else "press X again")
	if hatch and me.layer < 0: return "A hatch. %s to climb down into the catacombs." % ("Push the %s down" % stick if xr else "Press X")
	if hatch: return "The ladder. %s goes up%s." % [up, (", " + down + " goes down") if me.layer > 0 else ""]
	if me.cling != null: return "Hanging on. Stick sideways to edge along, forward or A to climb up, back to drop." if xr else "Hanging on. A D edge along, W or Space climbs up and over, S or X lets go."
	if me.onBars: return "" if xr else "Hanging from the monkey bars. Keep moving, or X to let go."
	if me.layer >= 0 and out == "" and g.phase == "play": return "On your belly in the catacombs." if me.post == 2 else "In the catacombs."
	return out
