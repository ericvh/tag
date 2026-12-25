extends Node3D
## Vampire Tag for a headset (Meta Quest, through OpenXR), with a keyboard-and-mouse mode for
## trying it at a desk. Everything is built in code: the rules are sim/sim.gd, the playground is
## world/field_view.gd, the players are world/figure.gd. This file is the glue: the lobby, the
## controls, the events (sound, speech, words on screen) and the game loop.

## Features that live in files of their own. Each is made with .new(), added to the tree if it is a Node that
## has no parent yet, and given setup(main). A file that is not there is passed over.
const PARTS: Array[String] = [
	"res://ui/fields_page.gd",
	"res://ui/cast_page.gd",
]

const STEP_DT := 1.0 / 60
const PLAYER_SPEED := 3.5
const SNAP := PI / 6
const FOG_END := { moonlit = 30.0, dark = 21.0, pitch = 14.0 }
const SAY := {      # speech styles: [pitch, rate] for the device's own text-to-speech
  price = [0.45, 0.7], vamp = [0.5, 0.75], human = [1.5, 1.3], ghost = [1.6, 0.9], hero = [0.95, 0.95], scream = [1.6, 1.25], plain = [1.0, 1.1],
}
const SAID := { "Stake up!": "stakeUp", "Cross up!": "crossUp", "Touch this.": "touch" }

# ---- what the lobby chooses ----
var fields: Array = []
var cast := {}
var field_i := 0
var players := 8
var team_on = true:          # who plays: false for strangers, or the name of a group (true: the first built-in cast)
	set(v):
		team_on = v
		if store != null: me_i = store.me_index(v)
var me_i := -1:              # which member of the team is you; -1 for a stranger. The cast remembers it, group by group
	set(v):
		me_i = v
		if store != null: store.set_me(team_on, v)
var store: CastStore         # the people kept on this device
var start_as := "deal"       # deal, human, vampire
var hightower := "off"       # off, npc, you
var dark := "dark"           # moonlit, dark, pitch

var skill := "normal"        # easy, normal, hard
var conceal := true          # hidden identities
var sunrise := 120
var ground := "mulch"        # mulch, lava
var spoken := true
var vignette := false        # darken the edges of sight while the stick moves you
const KEEP: Array[String] = ["field_i", "players", "team_on", "start_as", "hightower", "dark", "skill", "conceal", "sunrise", "ground", "spoken", "vignette"]

# ---- a game in progress ----
var paused := false
var can_pause := true        # a room carries on without you
var over_info := {}
var howls := 0
var menu: Menu
var pages: GamePages
var parts: Array = []
var aims: Array[XRController3D] = []     # where each controller points, for the menu's laser
var mode := "lobby"
var F := {}
var g := {}
var me: Sim.Agent
var chars: Array = []        # the cast member each agent is, or null
var figures: Array[Figure] = []
var weapon_nodes: Array[Node3D] = []
var acc := 0.0
var slow := 0.0
var pending := {}            # one-shot inputs, used by the next step and then forgotten
var line_t := {}
var log_lines: Array = []
var banner_text := ""
var banner_until := 0.0
var now := 0.0

# ---- the rig ----
var env: Environment
var field_view: FieldView
var origin: XROrigin3D
var cam: XRCamera3D
var hands: Array[XRController3D] = []
var xr := false
var hud: Label3D
var wrist: Label3D
var flat_hud: Label
var yaw := 0.0
var pitch := 0.0
var sneak := false
var duck_steps := 0          # crouching asked for with the stick or a key, on top of whatever the head is doing
var stand_h := 1.6           # the wearer's standing head height, learned as they play
var last_head := Vector3.ZERO
var grip := [false, false]
var grip_at := [Vector3.ZERO, Vector3.ZERO]
var grip_vel := [Vector3.ZERO, Vector3.ZERO]
var was := {}                # last frame's buttons, to catch presses
var orbit := 0.0
var sfx := {}
var players3d: Array[AudioStreamPlayer3D] = []
var tts_voice := ""
var auto := false
var auto_secs := 6.0
var auto_shot := ""
var rooms: Node               # playing together: net/rooms.gd

func _ready() -> void:
	var fd: Dictionary = JSON.parse_string(FileAccess.get_file_as_string("res://data/fields.json"))
	fields = fd.presets + fd.random
	cast = JSON.parse_string(FileAccess.get_file_as_string("res://data/cast.json"))
	Figure.load_data()
	var args := OS.get_cmdline_user_args()
	store = CastStore.new()
	store.keep = not args.has("--autoplay")
	store.load_all()
	team_on = team_on
	if not args.has("--autoplay"): _load_settings()
	_build_rig()
	_build_sounds()
	menu = Menu.new()
	add_child(menu)
	menu.setup(self, xr or args.has("--panel"))
	pages = GamePages.new()
	pages.setup(self)
	for path in PARTS:
		if not ResourceLoader.exists(path): continue
		var part = load(path).new()
		parts.append(part)
		part.setup(self)
		if part is Node and part.get_parent() == null: add_child(part)
	for i in fields.size():                # the designer adds fields, so the one chosen last time is found by name
		if _field_was != "" and fields[i].name == _field_was: field_i = i
	_show_field()
	rooms = load("res://net/rooms.gd").new()
	add_child(rooms)
	rooms.setup(self)
	menu.open("game")
	# for checking without a person: `-- --autoplay [seconds] [--shot=file.png]` starts a game, wanders about, and quits
	if args.has("--autoplay"):
		for a in args:
			if a.begins_with("--field="): field_i = int(a.get_slice("=", 1))
			if a.begins_with("--me="): me_i = int(a.get_slice("=", 1))
			if a.begins_with("--secs="): auto_secs = float(a.get_slice("=", 1))
			if a.begins_with("--shot="): auto_shot = a.get_slice("=", 1)
			if a.begins_with("--players="): players = int(a.get_slice("=", 1))
			if a.begins_with("--card="): start_as = a.get_slice("=", 1)
		if args.has("--lineup"): _lineup()
		elif not args.has("--lobby"):
			_show_field(); start_game()
		auto = true

# =============================== the rig and the scenery ===============================

func _build_rig() -> void:
	env = Environment.new()
	env.background_mode = Environment.BG_COLOR
	env.background_color = Color("050a18")
	env.ambient_light_source = Environment.AMBIENT_SOURCE_COLOR
	env.ambient_light_color = Color("6f7fa8")
	env.ambient_light_energy = 0.55
	env.fog_enabled = true
	env.fog_light_color = Color("050a18")
	env.fog_mode = Environment.FOG_MODE_DEPTH
	env.fog_depth_begin = 1.5
	env.fog_depth_end = 60.0
	var we := WorldEnvironment.new()
	we.environment = env
	add_child(we)
	var moon := DirectionalLight3D.new()
	moon.light_color = Color("aebfe6")
	moon.light_energy = 0.7
	moon.rotation = Vector3(-0.9, 0.7, 0)
	add_child(moon)
	field_view = FieldView.new()
	add_child(field_view)

	origin = XROrigin3D.new()
	add_child(origin)
	cam = XRCamera3D.new()
	cam.near = 0.05
	cam.far = 120.0
	origin.add_child(cam)
	for i in 2:
		var h := XRController3D.new()
		h.tracker = &"left_hand" if i == 0 else &"right_hand"
		h.pose = &"grip"
		origin.add_child(h)
		hands.append(h)
		var aim := XRController3D.new()
		aim.tracker = h.tracker
		aim.pose = &"aim"
		origin.add_child(aim)
		aims.append(aim)
		# a plain glove, so you can see where your hands are
		var mi := MeshInstance3D.new()
		var bm := BoxMesh.new()
		bm.size = Vector3(0.07, 0.03, 0.12)
		var m := StandardMaterial3D.new()
		m.albedo_color = Color("26262c")
		bm.material = m
		mi.mesh = bm
		h.add_child(mi)

	var iface := XRServer.find_interface("OpenXR")
	if iface != null and iface.is_initialized():
		xr = true
		iface.pose_recentered.connect(func() -> void: menu.recenter())
		get_viewport().use_xr = true
		DisplayServer.window_set_vsync_mode(DisplayServer.VSYNC_DISABLED)
	else:
		for h in hands: h.visible = false

	hud = Label3D.new()
	hud.font_size = 40
	hud.pixel_size = 0.0011
	hud.outline_size = 10
	hud.no_depth_test = true
	hud.render_priority = 10
	hud.width = 900
	hud.autowrap_mode = TextServer.AUTOWRAP_WORD_SMART
	hud.position = Vector3(0, -0.2, -1.0)
	cam.add_child(hud)
	wrist = Label3D.new()
	wrist.font_size = 32
	wrist.pixel_size = 0.0007
	wrist.outline_size = 8
	wrist.width = 520
	wrist.autowrap_mode = TextServer.AUTOWRAP_WORD_SMART
	wrist.position = Vector3(0, 0.07, 0.02)
	wrist.rotation = Vector3(-1.1, 0, 0)
	hands[0].add_child(wrist)
	wrist.visible = xr
	if not xr:
		hud.visible = false
		var layer := CanvasLayer.new()
		add_child(layer)
		flat_hud = Label.new()
		flat_hud.set_anchors_preset(Control.PRESET_FULL_RECT)
		flat_hud.horizontal_alignment = HORIZONTAL_ALIGNMENT_CENTER
		flat_hud.vertical_alignment = VERTICAL_ALIGNMENT_BOTTOM
		flat_hud.add_theme_font_size_override("font_size", 20)
		flat_hud.add_theme_constant_override("outline_size", 6)
		flat_hud.autowrap_mode = TextServer.AUTOWRAP_WORD_SMART
		layer.add_child(flat_hud)
	if DisplayServer.has_feature(DisplayServer.FEATURE_TEXT_TO_SPEECH):
		var vs := DisplayServer.tts_get_voices_for_language("en")
		if vs.size(): tts_voice = vs[0]

## For looking the cast over: everyone in a row beside the field, lit, with the camera in front of them.
func _lineup() -> void:
	mode = "lineup"
	var team: Array = cast.teams[0].members
	var n := team.size() + 2
	var a := Sim.Agent.new()
	for i in n:
		var f := Figure.create(team[i].id if i < team.size() else "", i + 1)
		add_child(f)
		a.x = (i - (n - 1) / 2.0) * 0.85; a.y = 0.0; a.z = F.bz + 6.0; a.yaw = 0.0; a.id = i
		f.pose(a, 1.0, 0.0, false, false)
		if i < team.size(): f.say(team[i].name, Color("e4e9f5"), 99.0, 0.0)
	var lamp := OmniLight3D.new()
	lamp.position = Vector3(0, 3.0, F.bz + 10.0); lamp.omni_range = 16.0; lamp.light_energy = 2.5
	add_child(lamp)
	cam.global_position = Vector3(0, 1.3, F.bz + 12.5)
	cam.look_at(Vector3(0, 1.0, F.bz + 6.0))

# =============================== options ===============================

func _load_settings() -> void:
	if not FileAccess.file_exists("user://settings.json"): return
	var d = JSON.parse_string(FileAccess.get_file_as_string("user://settings.json"))
	if not (d is Dictionary): return
	for k in KEEP:
		if not d.has(k): continue
		var v = d[k]
		if get(k) is int and v is float: v = int(v)
		if typeof(v) == typeof(get(k)) or (k == "team_on" and v is String): set(k, v)
	_field_was = str(d.get("field", ""))
	field_i = clampi(field_i, 0, fields.size() - 1)
	players = clampi(players, 5, 14)

var _field_was := ""
func save_settings() -> void:
	var d := {}
	for k in KEEP: d[k] = get(k)
	d.field = _field().name
	var f := FileAccess.open("user://settings.json", FileAccess.WRITE)
	if f != null: f.store_string(JSON.stringify(d))

## The options of tonight's game, as Sim.createGame wants them.
func game_opts() -> Dictionary:
	return { players = players, humans = 1, skill = skill, conceal = conceal, sunrise = sunrise, dark = dark, hightower = hightower, startAs = start_as }

func team_choices() -> Array:
	if team_on is bool and team_on: team_on = cast.teams[0].name
	if team_on is String and store.people(team_on).is_empty(): team_on = false        # an emptied group plays as strangers
	var out := []
	for q in store.groups():
		if store.people(q).size(): out.append([q, CastStore.label(q)])
	return out + [[false, "Strangers"]]

## The Cast page has been at work: who is "me" may have changed, or the group that plays may be gone.
func cast_changed() -> void:
	team_choices()
	me_i = store.me_index(team_on)
	save_settings()

## Play on a field from somewhere else: the designer, or a code typed in. A name already used by such a field is replaced.
func use_field(name: String, code: String) -> void:
	var at := -1
	for i in fields.size():
		if fields[i].get("own", false) and fields[i].name == name: at = i
	if at < 0:
		at = fields.size(); fields.append({})
	fields[at] = { name = name, code = code, own = true }
	field_i = at
	_show_field()
	save_settings()
	menu.refresh()

func _field() -> Dictionary:
	return fields[field_i % fields.size()]

func _show_field() -> void:
	F = Sim.compileField(Sim.decodeField(_field().code))
	field_view.build(F, ground)
	env.fog_depth_end = 90.0

# =============================== sound and speech ===============================

func _tone(dur: float, fn: Callable) -> AudioStreamWAV:
	var rate := 22050
	var n := int(dur * rate)
	var data := PackedByteArray()
	data.resize(n * 2)
	for i in n:
		var v: float = clampf(fn.call(float(i) / rate), -1.0, 1.0)
		data.encode_s16(i * 2, int(v * 32000))
	var w := AudioStreamWAV.new()
	w.format = AudioStreamWAV.FORMAT_16_BITS
	w.mix_rate = rate
	w.data = data
	return w

func _build_sounds() -> void:
	# a wolf's howl: the pitch climbs, holds with a waver, and falls away
	var pts := [[0.0, 175.0], [0.5, 330.0], [0.95, 425.0], [1.5, 440.0], [2.1, 452.0], [2.7, 380.0], [3.2, 270.0], [3.6, 205.0]]
	var ph := [0.0]
	sfx.howl = _tone(3.6, func(t: float) -> float:
		var f := 205.0
		for i in range(1, pts.size()):
			if t <= pts[i][0]:
				f = lerpf(pts[i - 1][1], pts[i][1], (t - pts[i - 1][0]) / (pts[i][0] - pts[i - 1][0])); break
		f *= 1.0 + sin(t * 31.0) * 0.012
		ph[0] += f / 22050.0 * TAU
		var e := minf(1.0, t / 0.35) * minf(1.0, (3.6 - t) / 0.9)
		return (sin(ph[0]) * 0.6 + sin(ph[0] * 2.0) * 0.22 + sin(ph[0] * 3.0) * 0.1) * e * 0.8)
	sfx.thunk = _tone(0.22, func(t: float) -> float: return sin(t * TAU * (90.0 + 60.0 * exp(-t * 30.0))) * exp(-t * 18.0))
	sfx.blip = _tone(0.15, func(t: float) -> float: return sin(t * TAU * 700.0) * exp(-t * 20.0) * 0.5)
	sfx.buzz = _tone(0.5, func(t: float) -> float: return signf(sin(t * TAU * 110.0)) * exp(-t * 5.0) * 0.3)
	sfx.chime = _tone(0.9, func(t: float) -> float: return (sin(t * TAU * 880.0) + sin(t * TAU * 1320.0) * 0.5) * exp(-t * 4.0) * 0.35)
	sfx.whoosh = _tone(0.5, func(t: float) -> float: return (randf() * 2.0 - 1.0) * sin(t / 0.5 * PI) * 0.35)
	for i in 8:
		var p := AudioStreamPlayer3D.new()
		p.unit_size = 6.0
		p.max_distance = 60.0
		add_child(p)
		players3d.append(p)

func play_at(sound: String, at: Vector3) -> void:
	for p in players3d:
		if not p.playing:
			p.stream = sfx[sound]; p.global_position = at; p.play(); return

func _far(a: Sim.Agent) -> float:
	return Sim.hyp(a.x - me.x, a.z - me.z) if me != null else 0.0

func _lines_for(a: Sim.Agent, key: String) -> Array:
	var ch = chars[a.id] if a.id < chars.size() else null
	if ch != null and ch.lines.has(key) and ch.lines[key].size(): return ch.lines[key]
	for l in cast.lines:
		if l.key == key: return l.text if l.text is Array else [l.text]
	return []

func _style(key: String) -> String:
	for l in cast.lines:
		if l.key == key: return l.style
	return "plain"

## One of a player's lines, out loud if they are near enough. False if nothing here can speak.
func say_line(key: String, a: Sim.Agent, rng: float, bubble := true, everywhere := false) -> bool:
	var list := _lines_for(a, key)
	if list.is_empty(): return false
	var n := randi() % list.size()
	var text: String = list[n]
	var d := 0.0 if everywhere else _far(a)
	if bubble and d <= rng * 1.5: figures[a.id].say(text, Color("e4e9f5"), 2.4, now)
	if d > rng: return false
	var ch = chars[a.id] if a.id < chars.size() else null
	var clip: AudioStreamWAV = store.clip(ch.id, key, n) if (spoken and ch != null and ch.get("id", "") != "") else null
	if clip != null:                       # someone recorded this one
		for p in players3d:
			if p.playing: continue
			p.stream = clip; p.global_position = Vector3(me.x, me.y + 1.6, me.z) if everywhere else Vector3(a.x, a.y + 1.5, a.z); p.play()
			return true
	return speak("The game, is afoot!" if key == "call" else text, _style(key), 1.0 - d / (rng * 1.2))

func speak(text: String, style: String, vol: float) -> bool:
	if tts_voice == "" or not spoken: return false
	var s: Array = SAY.get(style, SAY.plain)
	DisplayServer.tts_speak(text, tts_voice, int(clampf(vol, 0.2, 1.0) * 100), s[0], s[1])
	return true

## Something in character, unprompted by the rules. Only people from the cast do this, and not all the time.
func quip(key: String, a: Sim.Agent, rng: float, chance: float) -> void:
	if a == null or a.id >= chars.size() or chars[a.id] == null or a.ghost: return
	if now - line_t.get(a.id, -99.0) < 6.0 or randf() > chance: return
	line_t[a.id] = now
	say_line(key, a, rng)

func _later(secs: float, what: Callable) -> void:
	var game := g
	get_tree().create_timer(secs).timeout.connect(func() -> void:
		if mode == "play" and is_same(g, game): what.call())

func note(text: String) -> void:
	log_lines.append([text, now + 8.0])
	if log_lines.size() > 4: log_lines.pop_front()

func banner(text: String, secs: float) -> void:
	banner_text = text; banner_until = now + secs

func tag(a: Sim.Agent) -> String:
	return "#%d%s" % [a.num, (" " + a.name) if a.name != "" else ""]

# =============================== starting and ending a game ===============================

func _team() -> Array:
	return store.team(team_on)

func start_game() -> void:
	if not rooms.may_deal(): return              # in someone else's room, only the host deals
	var o := game_opts()
	var team := _team()
	var mine = team[me_i] if (me_i >= 0 and me_i < team.size()) else null
	var others := []
	for i in team.size():
		if i != me_i: others.append(team[i])
	var room := players - 1
	while others.size() > room: others.remove_at(randi() % others.size())      # more people than places: a different few each game
	chars = [mine]
	for i in range(1, players): chars.append(others[i - 1] if i - 1 < others.size() else null)
	o.names = chars.map(func(c): return c.name if c != null else "")
	rooms.seat(o)
	var game := Sim.createGame(F, o, randi())
	rooms.dealt(game)
	enter_game(game, 0)
	show_card()

## Put this player into a game: a real one, or a guest's copy of the host's (see net/rooms.gd).
func enter_game(game: Dictionary, my_id: int) -> void:
	g = game
	me = g.agents[my_id]
	for f in figures: f.queue_free()
	figures.clear()
	for a in g.agents:
		var ch = chars[a.id]
		var f := Figure.from_look(ch.look if ch != null else null, a.num)
		add_child(f)
		figures.append(f)
	figures[my_id].visible = false           # you do not see your own body
	for w in weapon_nodes: w.queue_free()
	weapon_nodes.clear()
	for w in g.weapons:
		var n := _weapon_node(w.kind)
		add_child(n)
		weapon_nodes.append(n)
	env.fog_depth_end = FOG_END.get(g.opts.get("dark", "dark"), 21.0)
	menu.close()
	can_pause = rooms.room == null               # nobody stops the game for a whole room
	paused = false; howls = 0; over_info = {}
	mode = "play"; acc = 0.0; slow = 0.0; pending.clear(); line_t.clear(); log_lines.clear(); duck_steps = 0; sneak = false
	grip = [false, false]
	face_player()
	if Input.mouse_mode != Input.MOUSE_MODE_CAPTURED and not xr and DisplayServer.get_name() != "headless": Input.mouse_mode = Input.MOUSE_MODE_CAPTURED

func face_player() -> void:
	yaw = me.yaw; pitch = 0.0
	if xr:
		# turn the room so that the wearer faces the way their player does
		origin.rotation.y = 0.0
		var head_yaw := atan2(-cam.global_basis.z.x, -cam.global_basis.z.z)
		origin.rotation.y = me.yaw - head_yaw
		last_head = cam.position

func show_card() -> void:
	var vamp: bool = g.head == me.id
	banner("You drew %s. %s" % ["the ACE: you are the vampire" if vamp else "a plain card: you are human", "Nobody knows yet." if vamp else "One of the other %d is not." % (g.N - 1)], 6.0)
	note("You are number %d%s." % [me.num, (", " + me.name) if me.name != "" else ""])

## The menu button: stop everything (or, in a room, only yourself) and offer the way out.
func time_out() -> void:
	if mode != "play" or g.phase == "over": return
	paused = can_pause
	Input.mouse_mode = Input.MOUSE_MODE_VISIBLE
	menu.open("pause")

func resume() -> void:
	paused = false
	menu.close()
	if not xr and DisplayServer.get_name() != "headless": Input.mouse_mode = Input.MOUSE_MODE_CAPTURED

func end_game() -> void:
	mode = "lobby"; paused = false; _faced = false
	for f in figures: f.queue_free()
	figures.clear()
	for w in weapon_nodes: w.queue_free()
	weapon_nodes.clear()
	g = {}; me = null
	Input.mouse_mode = Input.MOUSE_MODE_VISIBLE
	env.fog_depth_end = 90.0
	if xr: origin.rotation.y = 0.0
	rooms.game_left()
	menu.open("game")

func _weapon_node(kind: String) -> Node3D:
	var n := Node3D.new()
	var wood := StandardMaterial3D.new()
	wood.albedo_color = Color("c9ae7a") if kind == "stake" else Color("d8d6cc")
	wood.emission_enabled = true
	wood.emission = wood.albedo_color
	wood.emission_energy_multiplier = 0.25        # they glint a little, so they can be found in the dark
	var parts := [[Vector3(0, 0.17, 0), Vector3(0.035, 0.34, 0.035)]] if kind == "stake" else [[Vector3(0, 0.17, 0), Vector3(0.03, 0.34, 0.03)], [Vector3(0, 0.24, 0), Vector3(0.2, 0.03, 0.03)]]
	for p in parts:
		var mi := MeshInstance3D.new()
		var bm := BoxMesh.new()
		bm.size = p[1]; bm.material = wood
		mi.mesh = bm; mi.position = p[0]
		n.add_child(mi)
	if kind == "stake":
		var tip := MeshInstance3D.new()
		var cm := CylinderMesh.new()
		cm.top_radius = 0.0; cm.bottom_radius = 0.025; cm.height = 0.1; cm.radial_segments = 4; cm.material = wood
		tip.mesh = cm; tip.position = Vector3(0, 0.39, 0)
		n.add_child(tip)
	return n

# =============================== input ===============================

func _unhandled_input(e: InputEvent) -> void:
	if e is InputEventMouseMotion and mode == "play" and not xr and Input.mouse_mode == Input.MOUSE_MODE_CAPTURED:
		yaw -= e.relative.x * 0.0026
		pitch = clampf(pitch - e.relative.y * 0.0026, -1.4, 1.4)
	if e is InputEventMouseButton and e.pressed and mode == "play" and not xr:
		if Input.mouse_mode != Input.MOUSE_MODE_CAPTURED: Input.mouse_mode = Input.MOUSE_MODE_CAPTURED
		elif e.button_index == MOUSE_BUTTON_LEFT: pending.use = true
	if not (e is InputEventKey and e.pressed and not e.echo): return
	var k: int = e.physical_keycode
	if mode == "lobby":
		if k == KEY_ENTER and menu.current == "game": start_game()
		return
	if k == KEY_ESCAPE:
		if g.phase == "over": end_game()
		elif menu.is_open: resume()
		else: time_out()
		return
	if menu.is_open: return
	match k:
		KEY_SPACE: pending.jump = true
		KEY_X: pending.lower = true
		KEY_Z: sneak = not sneak
		KEY_E: pending.grab = 0; pending.anyHand = true
		KEY_F: pending.use = true
		KEY_V: pending.invoke = true
		KEY_R: pending.ready = true
		KEY_C: pending.count = true
		KEY_1: pending.bat = yaw
		KEY_2: pending.snatch = true
		KEY_3: pending.mes = true

func _pressed(key: String, down: bool) -> bool:
	var before: bool = was.get(key, false)
	was[key] = down
	return down and not before

## This frame's input for the rules, from a keyboard and mouse.
func _input_flat() -> Dictionary:
	var f := float(Input.is_physical_key_pressed(KEY_W)) - float(Input.is_physical_key_pressed(KEY_S))
	var s := float(Input.is_physical_key_pressed(KEY_D)) - float(Input.is_physical_key_pressed(KEY_A))
	var m := Vector2(s, f)
	if m.length() > 1: m = m.normalized()
	if auto: m = Vector2(0, 1)
	var inp := { yaw = yaw, wx = (sin(yaw) * m.y - cos(yaw) * m.x) * PLAYER_SPEED, wz = (cos(yaw) * m.y + sin(yaw) * m.x) * PLAYER_SPEED,
		run = Input.is_physical_key_pressed(KEY_SHIFT), sneak = sneak, shield = Input.is_physical_key_pressed(KEY_Q) }
	return inp

## This frame's input for the rules, from the headset and its controllers.
## Left stick moves (push it less than half way to creep), click it to run. Right stick turns, and
## down or up on it ducks or rises for anyone playing seated. Triggers use what is in the hand.
## Grips take hold: of a weapon within reach, or of anything solid, to climb by. A jumps. B and Y say
## ready before the call; after it they drop what that hand holds, or with the hand empty, Y calls a
## count and B invokes the cross (or, for a vampire, mesmerizes). X is the shield (or snatch). Click the
## right stick to go as a bat. The menu button leaves the game.
func _input_xr(dt: float) -> Dictionary:
	var inp := {}
	var head := cam.position
	stand_h = maxf(stand_h * 0.9995, head.y)                       # the tallest they have stood lately
	var fwd := -cam.global_basis.z
	yaw = atan2(fwd.x, fwd.z)
	inp.yaw = yaw
	var l := hands[0].get_vector2("primary")
	var r := hands[1].get_vector2("primary")
	if l.length() < 0.15: l = Vector2.ZERO
	inp.wx = (sin(yaw) * l.y - cos(yaw) * l.x) * PLAYER_SPEED
	inp.wz = (cos(yaw) * l.y + sin(yaw) * l.x) * PLAYER_SPEED
	inp.run = hands[0].is_button_pressed("primary_click")
	if _pressed("turn+", r.x > 0.6): _snap(-SNAP)
	if _pressed("turn-", r.x < -0.6): _snap(SNAP)
	if _pressed("duck", r.y < -0.7): duck_steps = mini(2, duck_steps + 1)
	if _pressed("rise", r.y > 0.7): duck_steps = maxi(0, duck_steps - 1)
	# posture comes from how high the head is, and from the stick for anyone who would rather not get down on the floor
	var frac := head.y / maxf(1.0, stand_h)
	inp.post = mini(2, (0 if frac > 0.72 else (1 if frac > 0.42 else 2)) + duck_steps)
	# steps taken in the room
	var d := origin.global_basis * (head - last_head)
	last_head = head
	inp.rdx = clampf(d.x, -0.5, 0.5); inp.rdz = clampf(d.z, -0.5, 0.5)
	if _pressed("jump", hands[1].is_button_pressed("ax_button")): pending.jump = true
	if _pressed("menu", hands[0].is_button_pressed("menu_button")): time_out()
	if _pressed("bat", hands[1].is_button_pressed("primary_click")): pending.bat = yaw
	inp.shield = hands[0].is_button_pressed("ax_button") and me.role == "human"
	if _pressed("snatch", hands[0].is_button_pressed("ax_button")) and me.role == "vampire": pending.snatch = true
	var tips := []
	var palms := []
	for i in 2:
		var h := hands[i]
		var at := h.global_position
		palms.append({ x = at.x, y = at.y, z = at.z })
		var held: Sim.Weapon = null
		for w in me.held:
			if w.hand == i: held = w
		if held != null and held.kind == "stake":
			var tip := at - h.global_basis.z * 0.3
			tips.append({ x = tip.x, y = tip.y, z = tip.z })
		if _pressed("trig%d" % i, h.get_float("trigger") > 0.6): pending.use = true
		if _pressed("by%d" % i, h.is_button_pressed("by_button")):
			if g.phase == "place": pending.ready = true
			elif held != null: pending.grab = i
			elif i == 0: pending.count = true
			elif me.role == "vampire": pending.mes = true
			else: pending.invoke = true
		var squeezing := h.get_float("grip") > 0.6
		if _pressed("grip%d" % i, squeezing):
			var near: Sim.Weapon = null
			for w: Sim.Weapon in g.weapons:
				if w.holder == null and w.fly == null and at.distance_to(Vector3(w.x, w.y + 0.1, w.z)) < 0.7: near = w
			if near != null and held == null and me.role == "human" and g.phase == "play": pending.grab = i
			elif Sim.handTouch(F, at.x, at.y, at.z, 0.12):
				grip[i] = true; grip_at[i] = h.position; grip_vel[i] = Vector3.ZERO
		if grip[i] and not squeezing:
			grip[i] = false
			if not grip[1 - i]: inp.fling = { x = -grip_vel[i].x, y = -grip_vel[i].y, z = -grip_vel[i].z }
	# climbing: the body goes wherever the gripping hands push it
	var pull := Vector3.ZERO
	var n := 0
	for i in 2:
		if not grip[i]: continue
		var move: Vector3 = origin.global_basis * (hands[i].position - grip_at[i])
		grip_at[i] = hands[i].position
		grip_vel[i] = grip_vel[i].lerp(move / maxf(dt, 0.001), 0.5)
		pull -= move; n += 1
	if n:
		inp.hang = true
		inp.pull = { x = pull.x / n, y = pull.y / n, z = pull.z / n }
	inp.autoHang = false
	if tips.size(): inp.tips = tips
	if me.role == "vampire": inp.hands = palms
	return inp

func _snap(turn: float) -> void:
	# turn the room about the head, so the wearer stays where they are
	var head := cam.global_position
	origin.rotate_y(turn)
	origin.global_position += head - cam.global_position

# =============================== the loop ===============================

func _process(dt: float) -> void:
	now += dt
	if auto:
		if mode == "play" and g.phase != "over":
			pending.ready = true
			if int(now * 2) % 7 == 3: pending.jump = true
			yaw += dt * 0.4
		if now >= auto_secs:
			if auto_shot != "": get_viewport().get_texture().get_image().save_png(auto_shot)
			print("autoplay: mode ", mode, " phase ", g.get("phase", "-"), " t ", g.get("t", 0.0), " figures ", figures.size(), " fps ", Engine.get_frames_per_second())
			get_tree().quit()
	if mode == "lineup": return
	if mode == "lobby":
		_lobby(dt); return
	var inp := _input_xr(dt) if xr else _input_flat()
	if mode != "play": return            # left the game from the menu
	if menu.is_open and not paused: pending.clear(); inp = { yaw = yaw }      # in a room, busy with the menu
	if paused: acc = 0.0; pending.clear()
	elif rooms.guesting(): rooms.guest_frame(dt, inp)
	elif g.phase != "over":
		acc = minf(acc + dt, 0.1)
		var first := true
		while acc >= STEP_DT:
			acc -= STEP_DT
			var step := inp.duplicate()
			var fresh := first
			if first:
				step.merge(pending, true); pending.clear(); first = false
			else:
				step.erase("rdx"); step.erase("rdz"); step.erase("pull"); step.erase("fling")
			Sim.stepGame(g, STEP_DT, rooms.inputs(step, fresh))
		slow += dt
		if slow > 2.0:
			slow = 0.0; Sim.botCounts(g)
		rooms.host_frame()
		_events()
	if mode != "play": return
	# everyone where the rules put them
	for a: Sim.Agent in g.agents:
		figures[a.id].pose(a, dt, g.t, not g.opts.conceal, a == me)
	for i in g.weapons.size():
		var w: Sim.Weapon = g.weapons[i]
		var n := weapon_nodes[i]
		var parent: Node = self
		if w.holder != null:
			if w.holder == me: parent = hands[w.hand] if xr else cam
			else: parent = figures[w.holder.id].joints["hold1" if w.holder.held.find(w) == 0 else "hold0"]
		if n.get_parent() != parent: n.reparent(parent, false)
		if parent == self:
			n.position = Vector3(w.x, w.y + (0.0 if w.fly != null else 0.06), w.z)
			n.rotation = Vector3(g.t * 14 if w.fly != null else 0.0, i * 1.3, g.t * 5 if w.fly != null else PI / 2 - 0.12)
		elif w.holder == me:
			n.position = Vector3.ZERO if xr else Vector3(0.22 if w.hand == 0 else -0.22, -0.22, -0.45)
			n.rotation = Vector3(-PI / 2, 0, 0) if xr else Vector3(-0.3, 0, 0)
		else:
			n.position = Vector3.ZERO; n.rotation = Vector3.ZERO
	# the wearer's eyes
	if xr:
		origin.global_position = Vector3(me.x, me.y - duck_steps * 0.45, me.z) - origin.global_basis * Vector3(cam.position.x, 0, cam.position.z)
	else:
		cam.global_position = Vector3(me.x, me.y + Sim.POST_EYE[me.post] + (-0.95 if me.cling != null else 0.0) + (0.35 if me.ghost else 0.0), me.z)
		if me.cling != null: cam.global_position.y = me.cling.lip + 0.1
		cam.rotation = Vector3(pitch, yaw + PI, 0)
	_hud()

var _faced := false          # the room has been turned so that the wearer looks at the field

func _lobby(dt: float) -> void:
	if xr:
		var at := Vector3(0, 0, F.bz + 4.0)
		if not _faced and cam.position.length() > 0.2:
			_faced = true
			origin.rotation.y = 0.0
			var f := -cam.global_basis.z
			origin.rotation.y = -atan2(-f.x, -f.z)
			origin.global_position = at - origin.global_basis * Vector3(cam.position.x, 0, cam.position.z)
			menu.recenter()
		if _pressed("menu", hands[0].is_button_pressed("menu_button")): menu.recenter()
	else:
		orbit += dt * 0.12
		var dist: float = F.bz + 14.0
		cam.global_position = Vector3(sin(orbit) * dist, 13.0, cos(orbit) * dist)
		cam.look_at(Vector3(0, 1.2, 0))
		menu.recenter()
	_show("")

func _show(text: String) -> void:
	if xr: hud.text = text
	else: flat_hud.text = text

func _hud() -> void:
	var lines := PackedStringArray()
	if g.phase == "over":
		pass
	else:
		if now < banner_until: lines.append(banner_text + "\n")
		if me.stun > 0: lines.append("%d one-thousand. You touched the ground: rooted until ten." % mini(10, floori(10 - me.stun) + 1))
		elif me.toWood != null: lines.append("Straight to the nearest wood.")
		var held := ", ".join(me.held.map(func(w): return w.kind))
		var st := "%s  ·  %s" % ["Ghost" if me.ghost else me.role.capitalize(), ("holding the " + held) if held != "" else ("hide" if g.phase == "place" else "")]
		if g.phase == "place": st += "  ·  " + ("waiting for the call" if me.ready else "say when you are ready (R, or B)")
		if me.stam < 0.995 or me.running: st += "  ·  breath %d%%%s" % [int(me.stam * 100), " (winded)" if me.winded else ""]
		if me.sneak: st += "  ·  sneaking"
		lines.append(st)
	while log_lines.size() and log_lines[0][1] < now: log_lines.pop_front()
	var logt := "\n".join(log_lines.map(func(l): return l[0]))
	if xr:
		hud.text = "\n".join(lines) if (now < banner_until or g.phase == "over" or me.stun > 0) else ""
		wrist.text = "\n".join(lines) + "\n" + logt
	else:
		flat_hud.text = logt + "\n\n" + "\n".join(lines) + "\n"

func whereabouts(a: Sim.Agent) -> String:
	var d := _far(a)
	return "close by" if d < 6 else ("not far off" if d < 14 else "across the field")

# =============================== what happened ===============================

func _events() -> void:
	var A: Array = g.agents
	for e: Dictionary in g.events:
		var a: Sim.Agent = A[e.a] if e.has("a") else null
		var b: Sim.Agent = A[e.b] if e.has("b") else null
		var at := Vector3(a.x, a.y + 1.4, a.z) if a != null else Vector3.ZERO
		match e.type:
			"place": banner("Go and hide. Nobody touches a weapon until the game is afoot.", 6.0)
			"ready":
				if a == me: note("Ready. Waiting for the call.")
			"gameon":
				banner("THE GAME IS AFOOT", 4.0)
				if not say_line("call", a, 99.0, false, true): play_at("chime", at)
			"live": play_at("blip", Vector3(me.x, me.y + 1.5, me.z))
			"towercall":
				figures[a.id].say("WHO WANTS TO FORM A TOWER?", Color("d6ee58"), 3.4, now); say_line("tower", a, 99.0, false, true); note("%s wants to form a tower." % tag(a))
			"toweryes":
				figures[a.id].say("I DO!", Color("d6ee58"), 2.4, now); say_line("towerYes", a, 99.0, false, true)
			"hightower":
				if e.hit: note("%s and %s raised a tower. One of them drew the ace: both are vampires now." % [tag(a), tag(b)])
				else:
					note("%s and %s raised a tower. Both human." % [tag(a), tag(b)]); say_line("awkward", a, 16.0)
			"howl":
				howls += 1
				var own := _lines_for(a, "turned")
				if own.is_empty() or not say_line("turned", a, 40.0):
					if own.is_empty(): figures[a.id].say("Awoooo!", Color("ff8d84"), 2.6, now)
					play_at("howl", at)
				if a == me: banner("You have been turned. You are a vampire now.", 4.0)
				elif me.know[a.id] == 2: note("%s howls %s: turned." % [tag(a), whereabouts(a)])
				else: note("A howl %s. Someone has been turned." % whereabouts(a))
				if e.by >= 0 and A[e.by] != me:
					var biter: Sim.Agent = A[e.by]
					_later(1.6, quip.bind("tagged", biter, 7.0, 0.8))
			"thanks":
				figures[a.id].say("Thank you, blessed mortal.", Color("bfe0ff"), 3.2, now); play_at("thunk", at); say_line("thanks", a, 20.0, false)
				if a == me: banner("Staked. You are human again.", 4.0)
				else: note("%s is human again." % tag(a))
				if e.by >= 0:
					var saver: Sim.Agent = A[e.by]
					_later(2.6, quip.bind("staked", saver, 14.0, 0.9))
			"stun":
				if a == me:
					play_at("buzz", at)
					if e.again: note("That was not the way to the nearest wood. Count again.")
				if not e.again and g.phase == "play": quip("stunned", a, 12.0, 0.6)
			"ghosted":
				say_line("ghost", a, 20.0); play_at("thunk", at)
				if a == me: banner("You were human. Now you are a ghost.", 5.0)
				else: note("%s was human. A ghost now, and it follows %s." % [tag(a), tag(A[e.by])])
			"invoke":
				figures[a.id].say("Flee, evil hellspawn!", Color("bfe0ff"), 2.6, now)
				if not say_line("flee", a, 30.0, false): play_at("chime", at)
				if me.role == "vampire" and me.flee > 0: banner("The cross! You must flee for ten seconds.", 3.0)
			"say":
				figures[a.id].say(e.text, Color("e4e9f5"), 1.8, now)
				if SAID.has(e.text): say_line(SAID[e.text], a, 14.0, false)
			"pickup":
				if g.phase == "play" and not e.two: quip("gotWeapon", a, 11.0, 0.7)
				if a == me:
					play_at("blip", at); note("You have the %s.%s" % [e.kind, " Two weapons: neither works." if e.two else ""])
			"drop":
				if a == me: note("Dropped the %s." % e.kind)
			"toss": play_at("whoosh", at)
			"land":
				var w: Sim.Weapon = g.weapons[e.w]
				play_at("thunk", Vector3(w.x, w.y, w.z))
			"meswarn":
				figures[a.id].say("Throw it.", Color("ff8d84"), 1.6, now); say_line("throwIt", a, 16.0, false)
				if b == me: banner("A vampire is staring you down. Cover your eyes!", 1.2)
			"mes":
				if b == me: note("Mesmerized: you threw your weapons away." if e.ok else "You kept hold.")
				elif a == me: note("They threw their weapons." if e.ok else "It did not take.")
			"bat":
				play_at("whoosh", at); say_line("bat", a, 16.0, false)
			"snatch":
				figures[a.id].say("Snatch!", Color("ff8d84"), 1.6, now); say_line("snatch", a, 16.0, false)
			"blocked":
				if a == me: note("Blocked by a stake.")
				elif b == me: note("You held %s off with the stake." % tag(a))
			"side":
				if a == me: note("That was the side. Front or back of the torso only.")
			"vshake":
				if a == me or b == me: note("%s is a vampire too." % tag(b if a == me else a))
			"hshake":
				if a == me or b == me: note(("%s touched it: human." if e.ok else "%s would not touch it: vampire!") % tag(b if a == me else a))
			"hint":
				if a == me: note(e.text)
			"countcall":
				figures[a.id].say("%s count!" % e.kind.capitalize(), Color("d6ee58"), 2.0, now); note("%s calls a %s count." % [tag(a), e.kind]); speak("%s count!" % e.kind, "scream", 0.8)
			"countsay":
				figures[a.id].say(str(e.n), Color("d6ee58"), 0.9, now)
			"countstop": note("The count stopped at %d. Not everyone is a %s." % [e.n, e.kind])
			"over": _over(e)
	g.events.clear()

func _over(o: Dictionary) -> void:
	var title := ""
	var text := ""
	if o.result == "sunrise":
		var a: Sim.Agent = g.agents[o.agent]
		title = "Sunrise. You made it." if a == me else "Sunrise for %s." % tag(a)
		text = "The last %s on the field, and nobody found you." % o.kind if a == me else "%s was the last %s and stayed out of sight until dawn." % [tag(a), o.kind]
	elif o.result == "vampires":
		title = "Everyone is a vampire."
		text = "The count ran all the way to %d.%s" % [g.N, " A good night for your side." if me.role == "vampire" else ""]
	else:
		title = "Everyone is human again."
		text = "The count ran all the way to %d. The night belongs to the living." % g.N
	if me.ghost: text += " You watched the end as a ghost."
	var played := maxf(0.0, g.t - g.playAt)
	over_info = { title = title, text = text, stats = [["%d:%02d" % [int(played / 60), int(played) % 60], "game length"], [me.tags, "humans you turned"], [me.stakes, "vampires you staked"], [howls, "howls in all"]] }
	Input.mouse_mode = Input.MOUSE_MODE_VISIBLE
	menu.open("over")
