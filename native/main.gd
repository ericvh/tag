extends Node3D
## Vampire Tag for a headset (Meta Quest or Steam Frame, through OpenXR), with a keyboard-and-mouse mode for
## trying it at a desk. Everything is built in code: the rules are sim/sim.gd, the playground is
## world/field_view.gd, the players are world/figure.gd. This file is the glue: the lobby, the
## controls, the events (sound, speech, words on screen) and the game loop.

## Features that live in files of their own. Each is made with .new(), added to the tree if it is a Node that
## has no parent yet, and given setup(main). A file that is not there is passed over.
const PARTS: Array[String] = [
	"res://ui/comfort_page.gd",
	"res://net/rooms.gd",
	"res://ui/fields_page.gd",
	"res://ui/cast_page.gd",
]

const STEP_DT := 1.0 / 60
const PLAYER_SPEED := 3.5
const SMOOTH := 1.9              # smooth turning, radians a second with the stick right over
const FOG_END := { moonlit = 30.0, dark = 21.0, pitch = 14.0 }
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
var graphics := "cinematic"  # cinematic, plain (world/cine.gd)
var people := "real":        # real, simple: realistic people, or the simple figures alone, which are faster (people/)
	set(v): people = v; People.on = v != "simple"; _people_changed()
var scenery: Scenery
var spoken := true

# ---- comfort: ui/comfort_page.gd is where these are set ----
var turning := "30"          # degrees a push of the stick turns you: "30" or "45", or "smooth"
var vignette := 0            # darken the edges of sight while the stick moves you: 0 not at all, 1 a little, 2 a lot
var lefty := false           # the two sticks change places
var seated := false          # sitting down: eyes are raised to standing height
var sit_h := 1.2             # head height when sitting up, set from the Comfort page
var lift_cm := 0             # and a little more or less than that, for anyone
var words := 1               # how big the words in front of you are: 0 small, 1 normal, 2 large
var words_at := 1            # and where: 0 low, 1 lower than the middle, 2 near the middle
var body := true             # see your own body when you look down
var show_meter := false:     # frame time and the like, on the wrist and in the log
	set(v): show_meter = v; meter.on = v; meter.line = ""
const KEEP: Array[String] = ["field_i", "players", "team_on", "start_as", "hightower", "dark", "skill", "conceal", "sunrise", "ground", "graphics", "people", "spoken", "turning", "vignette", "lefty", "seated", "sit_h", "lift_cm", "words", "words_at", "body", "show_meter"]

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
var _lined := []                 # --lineup: [figure, where they stand]
var weapon_nodes: Array[WeaponModel] = []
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
var hud: Hud
var card: DealtCard
var markers: Markers
var gloves: Array[Hand] = []
var sounds: Sounds
var voice: Speech
var bare: BareHands
var hand_menu: HandMenu
var meter := Meter.new()
var yaw := 0.0
var pitch := 0.0
var sneak := false
var duck_steps := 0          # how low the right stick has asked for: 0 standing, 1 crouched, 2 on the belly
var stand_h := 1.6           # the wearer's standing head height, learned as they play
var last_head := Vector3.ZERO
var grip := [false, false]
var grip_at := [Vector3.ZERO, Vector3.ZERO]
var grip_vel := [Vector3.ZERO, Vector3.ZERO]
var was := {}                # last frame's buttons, to catch presses
var orbit := 0.0
var count_line := ""         # "Vampire count: 1 2 3"
var wood_at = null           # where to go after a count on the ground, or null
var _bat_t := 0.0
var _phys := 0               # how low the head really is: 0 standing, 1 crouched, 2 lying down
var _vel := Vector3.ZERO     # how fast a climbing pull is moving you, for the fling when you let go
var auto := false
var auto_secs := 6.0
var auto_shot := ""
var rooms: Node               # playing together: net/rooms.gd, which puts itself here

func _ready() -> void:
	var fd: Dictionary = JSON.parse_string(FileAccess.get_file_as_string("res://data/fields.json"))
	fields = fd.presets + fd.random
	cast = JSON.parse_string(FileAccess.get_file_as_string("res://data/cast.json"))
	Figure.load_data()
	var args := OS.get_cmdline_user_args()
	_checking = args.has("--autoplay") or args.has("--check")      # neither reads nor keeps your settings
	store = CastStore.new()
	store.keep = not _checking
	store.load_all()
	team_on = team_on
	if not _checking: _load_settings()
	_build_rig()
	bare = BareHands.new()
	bare.setup(self)
	add_child(bare)
	hand_menu = HandMenu.new()
	hand_menu.setup(self)
	add_child(hand_menu)
	sounds = Sounds.new()
	add_child(sounds)
	voice = Speech.new()
	voice.sounds = sounds
	add_child(voice)
	menu = Menu.new()
	add_child(menu)
	menu.setup(self, xr or args.has("--panel"))
	hud = Hud.new()
	add_child(hud)
	hud.setup(self, xr or args.has("--panel"))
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
	menu.open("game")
	# for checking without a person: `-- --autoplay [seconds] [--shot=file.png]` starts a game, wanders about, and quits
	if args.has("--meter"): show_meter = true
	if args.has("--autoplay"):
		for a in args:
			if a.begins_with("--field="): field_i = int(a.get_slice("=", 1))
			if a.begins_with("--me="): me_i = int(a.get_slice("=", 1))
			if a.begins_with("--secs="): auto_secs = float(a.get_slice("=", 1))
			if a.begins_with("--shot="): auto_shot = a.get_slice("=", 1)
			if a.begins_with("--players="): players = int(a.get_slice("=", 1))
			if a.begins_with("--card="): start_as = a.get_slice("=", 1)
			if a.begins_with("--people="): people = a.get_slice("=", 1)
		if args.has("--lineup"): _lineup()
		elif not args.has("--lobby"):
			_show_field(); start_game()
		auto = true

# =============================== the rig and the scenery ===============================

func _build_rig() -> void:
	env = Environment.new()
	env.background_mode = Environment.BG_COLOR
	env.background_color = Color("070c1c")
	env.ambient_light_source = Environment.AMBIENT_SOURCE_COLOR
	env.ambient_light_color = Color("7a8bb8")
	env.ambient_light_energy = 0.55
	env.fog_enabled = true
	env.fog_light_color = Color("070c1c")
	env.fog_mode = Environment.FOG_MODE_DEPTH
	env.fog_depth_begin = 1.5
	env.fog_depth_end = 60.0
	var we := WorldEnvironment.new()
	we.environment = env
	add_child(we)
	scenery = Scenery.new()
	add_child(scenery)
	Cine.use(graphics != "plain", env, scenery)
	field_view = FieldView.new()
	add_child(field_view)

	origin = XROrigin3D.new()
	add_child(origin)
	cam = XRCamera3D.new()
	cam.near = 0.05
	cam.far = 200.0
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
		var glove := Hand.make(i)
		h.add_child(glove)
		gloves.append(glove)

	var iface := XRServer.find_interface("OpenXR")
	if iface != null and iface.is_initialized():
		xr = true
		iface.pose_recentered.connect(_recentred)
		get_viewport().use_xr = true
		_steady_rate(iface)
		DisplayServer.window_set_vsync_mode(DisplayServer.VSYNC_DISABLED)
	else:
		for h in hands: h.visible = false

	markers = Markers.new()
	add_child(markers)

## Ask for the calmest refresh rate the headset offers from 72 up. A rate that is held is easier on the eyes than a higher one that is missed.
func _steady_rate(iface: XRInterface) -> void:
	if not iface.has_method("get_available_display_refresh_rates"): return
	var rates: Array = iface.get_available_display_refresh_rates().filter(func(q): return q >= 71.5)
	if rates.size(): iface.display_refresh_rate = rates.min()

## For looking the cast over: everyone in a row beside the field, lit, with the camera in front of them.
func _lineup() -> void:
	mode = "lineup"
	var team: Array = cast.teams[0].members
	var n := team.size() + 2
	for i in n:
		var a := Sim.Agent.new()
		var f := Figure.create(team[i].id if i < team.size() else "", i + 1)
		add_child(f)
		if i < team.size(): f.look = CastKit.clean_look(team[i].look)
		f.want_person()
		_lined.append([f, a])
		a.x = (i - (n - 1) / 2.0) * 0.85; a.y = 0.0; a.z = F.bz + 6.0; a.yaw = 0.0; a.id = i
		f.pose(a, 1.0, 0.0, false, false)
		if i < team.size(): f.say(team[i].name, Color("e4e9f5"), 99.0, 0.0)
	var lamp := OmniLight3D.new()
	lamp.position = Vector3(0, 3.0, F.bz + 10.0); lamp.omni_range = 16.0; lamp.light_energy = 2.5
	add_child(lamp)
	cam.global_position = Vector3(0, 1.3, F.bz + 12.5)
	cam.look_at(Vector3(0, 1.0, F.bz + 6.0))

## Steam Frame controllers in the hands, here or through a PC: the buttons are not where a Quest has them.
func frame_pads() -> bool:
	if OS.has_feature("steam_frame"): return true
	var t := XRServer.get_tracker(&"right_hand") as XRPositionalTracker
	if t == null: return false
	return "frame_controller" in t.profile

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

var _checking := false
var _field_was := ""

func save_settings() -> void:
	if _checking: return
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

func play_at(sound: String, at: Vector3, vol := 1.0) -> void:
	sounds.play(sound, at, vol)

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
func say_line(key: String, a: Sim.Agent, rng: float, bubble := true, everywhere := false, prio := 1, color := Look.MOON, secs := 2.4) -> bool:
	var list := _lines_for(a, key)
	if list.is_empty(): return false
	return say_text(list[randi() % list.size()], key, a, rng, bubble, everywhere, prio, color, secs)

func say_text(text: String, key: String, a: Sim.Agent, rng: float, bubble := true, everywhere := false, prio := 1, color := Look.MOON, secs := 2.4) -> bool:
	var d := 0.0 if everywhere else _far(a)
	if bubble and d <= rng * 1.5: figures[a.id].say(text, color, secs, now)
	if d > rng: return false
	var ch = chars[a.id] if a.id < chars.size() else null
	if spoken and ch != null and ch.get("id", "") != "":
		var clip := store.clip(ch.id, key, _lines_for(a, key).find(text))
		if clip != null:                       # someone recorded this one
			sounds.clip(clip, Vector3(me.x, me.y + 1.6, me.z) if everywhere else Vector3(a.x, a.y + 1.5, a.z))
			return true
	return speak("The game, is afoot!" if key == "call" else text, _style(key), 1.0 if rng > 30 else maxf(0.15, 1.0 - d / rng), a, prio, everywhere)

func speak(text: String, style: String, vol: float, a: Sim.Agent = null, prio := 1, near_ear := false, bare := false) -> bool:
	voice.on = spoken
	if spoken and not voice.ready_to_speak(): return _say_clip(text, style, vol, a, near_ear, bare)
	return voice.say(text, style, a.id if a != null else 0, vol, null if (a == null or a == me or near_ear) else Vector3(a.x, a.y + 1.5, a.z), prio, bare)

## With no voice on the device: the clip that came with the game, if these are words it has. False if not.
func _say_clip(text: String, style: String, vol: float, a: Sim.Agent, near_ear: bool, bare: bool) -> bool:
	var w := Clips.find(text, style)
	if w == null: return false
	var ear := cam.global_position
	var at := ear if (a == null or a == me or near_ear) else Vector3(a.x, a.y + 1.5, a.z)
	# a voice of their own, as far as one recording goes: each speaker a little higher or lower
	sounds.clip(w, at, linear_to_db(clampf(vol, 0.15, 1.0)) + 3.0, 0.93 + ((a.id * 37) % 7) * 0.025 if a != null else 1.0)
	var bed: String = Speech.STYLES.get(style, Speech.STYLES.plain).bed
	if bed != "" and not bare: sounds.bed(bed, at, w.get_length(), vol * (0.8 if style == "price" else 1.0))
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
	if rooms != null and not rooms.may_deal(): return              # in someone else's room, only the host deals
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

## How people look was changed: everyone on the field changes with it.
func _people_changed() -> void:
	for f in figures:
		if People.on:
			if figures.find(f) != (me.id if me != null else -1): f.want_person()
		else: f.drop_person()

func _clear_figures() -> void:
	for f in figures:
		f.drop_person(); f.queue_free()
	figures.clear()

## Put this player into a game: a real one, or a guest's copy of the host's (see net/rooms.gd).
func enter_game(game: Dictionary, my_id: int) -> void:
	g = game
	me = g.agents[my_id]
	_clear_figures()
	for a in g.agents:
		var ch = chars[a.id]
		var f := Figure.from_look(ch.look if ch != null else null, a.num)
		add_child(f)
		figures.append(f)
		if a.id != my_id: f.want_person()
	figures[my_id].own()
	_dress_hands()
	for w in weapon_nodes: w.queue_free()
	weapon_nodes.clear()
	for w in g.weapons:
		var n := WeaponModel.make(w.kind)
		add_child(n)
		weapon_nodes.append(n)
	env.fog_depth_end = FOG_END.get(g.opts.get("dark", "dark"), 21.0)
	menu.close()
	can_pause = rooms.room == null               # nobody stops the game for a whole room
	paused = false; howls = 0; over_info = {}
	mode = "play"; acc = 0.0; slow = 0.0; pending.clear(); line_t.clear(); log_lines.clear(); duck_steps = 0; sneak = false
	grip = [false, false]; count_line = ""; wood_at = null; _vel = Vector3.ZERO; banner_until = 0.0
	hand_menu.bat_ready = false
	sounds.new_game()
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
	if card != null: card.queue_free()
	card = DealtCard.new()
	cam.add_child(card)
	card.deal(g.head == me.id, me.num, g.N - 1)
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
	_clear_figures()
	for w in weapon_nodes: w.queue_free()
	weapon_nodes.clear()
	g = {}; me = null
	hand_menu.visible = false
	voice.stop(); markers.clear(); hud.hide_all(); wood_at = null
	if card != null: card.queue_free(); card = null
	Input.mouse_mode = Input.MOUSE_MODE_VISIBLE
	env.fog_depth_end = 90.0
	if xr: origin.rotation.y = 0.0
	if rooms != null: rooms.game_left()
	menu.open("game")

## Hands to match the player: skin or fur, bare arms or sleeves, gloves on someone wearing everything they own.
func _dress_hands() -> void:
	var look: Dictionary = {}
	if chars[me.id] != null: look = chars[me.id].get("look", {})
	elif cast.strangers.size(): look = cast.strangers[me.num % cast.strangers.size()]
	var skins: Array = cast.skin
	var col := Color.hex((int(skins[int(look.get("skin", 0)) % skins.size()]) << 8) | 0xFF)
	var fur: Array = cast.get("fur", [])
	if look.get("creature", "none") != "none" and fur.size(): col = Color.hex((int(fur[int(look.get("fur", 0)) % fur.size()]) << 8) | 0xFF)
	if look.get("outfit", "") == "layers": col = Color("17171b")
	_skin = [col, col if look.get("outfit", "") in ["none", "tank", "tee"] else Color("131318")]
	_hands_as = ""
	for s in _on_arm: if is_instance_valid(s): s.queue_free()
	_on_arm.clear()
	# someone who carries a shield has it on their own left arm too
	var sh := figures[me.id].shield()
	if sh != null and xr:
		sh.reparent(gloves[0], false)
		sh.basis = Basis(Vector3(0, 0, 1), Vector3(0, 1, 0), Vector3(-1, 0, 0)).scaled(Vector3.ONE * figures[me.id].tall)      # facing out from the back of the arm
		sh.position = Vector3(-0.1, 0.17, 0.08)
		_on_arm.append(sh)

var _skin := [Color.WHITE, Color.WHITE]
var _hands_as := ""
var _on_arm: Array[Node3D] = []

## A vampire's hands are pale and cold, so that reaching for a shoulder looks like it. Only you ever see your hands.
func _hands_match() -> void:
	var to: String = "ghost" if me.ghost else me.role
	if to == _hands_as or g.phase == "deal": return
	_hands_as = to
	var skin: Color = _skin[0]
	if to == "vampire": skin = skin.lerp(Color("8fa0a8"), 0.55)
	elif to == "ghost": skin = Color("cfe0ff")
	for h in gloves: h.dress(skin, skin if _skin[1] == _skin[0] else _skin[1])

func _buzz(hand: int, strength := 0.5, secs := 0.08) -> void:
	if not xr: return
	for i in 2:
		if hand < 0 or hand == i: hands[i].trigger_haptic_pulse("haptic", 0.0, strength, secs, 0.0)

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
	if g.phase == "deal" and card != null and (k == KEY_SPACE or k == KEY_ENTER): card.put_away()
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

## This frame's input for the rules, from the headset and its controllers. The layout is the web game's.
## Left stick moves (less than half way sneaks, clicked in runs). Right stick turns; down on it gets lower (or
## goes down a hatch), up on it rises (or goes up one, or jumps). A jumps. A trigger says you are ready, stabs,
## tags, or invokes the cross in that hand. Grip picks up a weapon or drops the one held, and with an empty hand
## takes hold of anything solid, to climb by. X snatches, Y mesmerizes, B is Bat, aimed with the right hand, and
## the right stick clicked calls a count. An empty hand held before the face covers the eyes. Menu is a time out.
## A Steam Frame has X, Y and Menu on the right hand and a d-pad on the left: "x_button", "y_button" and
## "start_button" are those, bound for no other controller, and the d-pad's down and up stand in for X and Y.
func _input_xr(dt: float) -> Dictionary:
	var inp := {}
	var head := cam.position
	if seated: stand_h = sit_h
	else: stand_h = maxf(stand_h - dt * 0.004, head.y)             # the tallest they have stood lately
	var fwd := -cam.global_basis.z
	yaw = atan2(fwd.x, fwd.z)
	inp.yaw = yaw
	var mover := hands[1 if lefty else 0]
	var turner := hands[0 if lefty else 1]
	var l := mover.get_vector2("primary")
	var r := turner.get_vector2("primary")
	if l.length() < 0.15: l = Vector2.ZERO
	inp.wx = (sin(yaw) * l.y - cos(yaw) * l.x) * PLAYER_SPEED
	inp.wz = (cos(yaw) * l.y + sin(yaw) * l.x) * PLAYER_SPEED
	inp.run = mover.is_button_pressed("primary_click")
	if turning == "smooth":
		if absf(r.x) > 0.2 and absf(r.x) > absf(r.y): _snap(-signf(r.x) * (absf(r.x) - 0.2) / 0.8 * SMOOTH * dt)
	else:
		var step := deg_to_rad(float(turning))
		if _pressed("turn+", r.x > 0.6): _snap(-step)
		if _pressed("turn-", r.x < -0.6): _snap(step)
	# posture comes from how high the head is; the stick can take you lower still
	var frac := head.y / maxf(0.6, stand_h)
	var before := _phys
	_phys = 0 if frac > 0.72 else (1 if frac > 0.42 else 2)
	if _pressed("duck", r.y < -0.7):
		pending.lower = true; duck_steps = mini(2, maxi(duck_steps, _phys) + 1)
	if _pressed("rise", r.y > 0.7):
		if duck_steps > 0 and not _on_hatch(): duck_steps -= 1
		else: pending.jump = true
	inp.post = maxi(duck_steps, _phys)
	if bare.on: _input_bare(inp, before)
	else: hand_menu.visible = false; hand_menu.bat_ready = false
	# steps taken in the room
	var d := origin.global_basis * (head - last_head)
	last_head = head
	if d.length() > 0.5 or _still > 0: d = Vector3.ZERO            # that was the tracking being set again, not a step
	_still = maxi(0, _still - 1)
	inp.rdx = d.x; inp.rdz = d.z
	if _pressed("jump", hands[1].is_button_pressed("ax_button")): pending.jump = true
	if _pressed("menu", hands[0].is_button_pressed("menu_button") or hands[1].is_button_pressed("start_button")): time_out()
	if _pressed("bat", hands[1].is_button_pressed("by_button")): pending.bat = bat_aim()
	if _pressed("snatch", hands[0].is_button_pressed("ax_button") or hands[1].is_button_pressed("x_button")): pending.snatch = true
	if _pressed("mes", hands[0].is_button_pressed("by_button") or hands[1].is_button_pressed("y_button")): pending.mes = true
	if _pressed("count", turner.is_button_pressed("primary_click")): pending.count = true
	inp.shield = false
	var tips := []
	var palms := []
	for i in 2:
		var h := hands[i]
		var squeezing := h.get_float("grip") > 0.6
		var pulled := h.get_float("trigger") > 0.6
		if not h.get_has_tracking_data():
			grip[i] = false; continue
		var at := h.global_position
		palms.append({ x = at.x, y = at.y, z = at.z })
		var held: Sim.Weapon = null
		for w in me.held:
			if w.hand == i: held = w
		if held != null and held.kind == "stake":
			var tip := at - h.global_basis.z * WeaponModel.TIP
			tips.append({ x = tip.x, y = tip.y, z = tip.z })
		if held == null and me.role == "human" and at.distance_to(cam.global_position) < 0.28: inp.shield = true
		if _pressed("trig%d" % i, pulled) and not (bare.on and i == 0):
			if g.phase == "deal" and card != null: card.put_away()
			elif g.phase == "place": pending.ready = true
			elif bare.on and hand_menu.bat_ready:
				hand_menu.bat_ready = false; pending.bat = bat_aim()
			else:
				pending.use = true
				var w := Sim.functional(me)
				if w != null and w.kind == "cross": pending.invoke = true      # the waving you do yourself
		if _pressed("grip%d" % i, squeezing):
			var near := false
			for w: Sim.Weapon in g.weapons:
				if w.holder == null and w.fly == null and at.distance_to(Vector3(w.x, w.y, w.z)) < 0.7: near = true
			if held == null and not (near and me.role == "human") and me.stun <= 0 and Sim.handTouch(F, at.x, at.y, at.z, 0.1):
				grip[i] = true; grip_at[i] = at; _buzz(i, 0.3, 0.04)
			else: pending.grab = i
		if grip[i] and (not squeezing or me.stun > 0): grip[i] = false
	# climbing: the body goes wherever the gripping hands push it
	var pull := Vector3.ZERO
	var n := 0
	for i in 2:
		if grip[i]: pull += grip_at[i] - hands[i].global_position; n += 1
	if n:
		pull /= n
		inp.hang = true
		inp.pull = { x = pull.x, y = pull.y, z = pull.z }
		_vel = _vel.lerp(pull / maxf(dt, 1.0 / 120), 0.45)
		_was_hang = true
	else:
		if _was_hang: pending.fling = { x = _vel.x * 1.1, y = _vel.y * 1.1, z = _vel.z * 1.1 }    # let go mid-swing and you keep going
		_vel = Vector3.ZERO; _was_hang = false
	inp.autoHang = bare.on                                           # with controllers the monkey bars are yours to grab
	if tips.size(): inp.tips = tips
	inp.hands = palms
	return inp

var _was_hang := false

## With no controllers (xr/bare_hands.gd): pinch left to walk where you look, both to jump, the left palm turned to
## the face for a vampire's powers and a count (xr/hand_menu.gd); weapons are picked up by walking over them; and getting down or up for real on a hatch goes through it.
func _input_bare(inp: Dictionary, before: int) -> void:
	var l := hands[0].get_float("trigger") > 0.6
	var r := hands[1].get_float("trigger") > 0.6
	if _pressed("palm", l and bare.palm_menu): time_out(); return
	if l and not bare.palm_menu:
		inp.wx = sin(yaw) * PLAYER_SPEED; inp.wz = cos(yaw) * PLAYER_SPEED
	hand_menu.step(bare.palm_menu and not menu.is_open, hands[0].global_position, origin.global_transform * bare.finger, cam.global_position)
	if _pressed("both", l and r): pending.jump = true
	if _phys > before: pending.lower = true
	elif _phys < before and me.layer >= 0: pending.jump = true
	if me.role == "human" and me.held.is_empty() and g.phase == "play":
		for w: Sim.Weapon in g.weapons:
			if w.holder == null and w.fly == null and Sim.hyp(w.x - me.x, w.z - me.z) < 0.9 and me.tossLock.get(w.id, 0.0) <= g.t: pending.grab = 1

func _on_hatch() -> bool:
	var c := Sim.cellAt(F, me.x, me.z)
	return c >= 0 and F.hatch[c] and me.layer >= 0 and Sim.hyp(me.x - Sim.cellX(F, c), me.z - Sim.cellZ(F, c)) < 0.6

## Which way Bat would go: where the right hand points, or at a desk where you look.
func bat_aim() -> float:
	if not xr: return yaw
	var d := -aims[1].global_basis.z
	return atan2(d.x, d.z)

## How far above their place in the room the wearer's eyes are put: someone sitting down sees from standing height.
func eye_lift() -> float:
	return (Sim.POST_EYE[0] - sit_h if seated else 0.0) + lift_cm / 100.0

## From the Comfort page: this is me, sitting (or standing) up straight.
func set_height() -> float:
	var h := clampf(cam.position.y, 0.6, 2.2)
	if seated: sit_h = h
	stand_h = h
	duck_steps = 0
	save_settings()
	return h

## Bring the room to where the wearer is now.
func recentre() -> void:
	XRServer.center_on_hmd(XRServer.RESET_BUT_KEEP_TILT, true)
	_recentred()

var _still := 0              # frames for which a move of the head is not a step

## The tracking has a new middle. In a game you stay where you are, facing the way you faced.
func _recentred() -> void:
	_still = 4
	var faced := yaw
	for i in 2: await get_tree().process_frame
	if mode == "play" and xr:
		var f := -cam.global_basis.z
		_snap(Sim.angDiff(faced, atan2(f.x, f.z)))
	else: _faced = false
	menu.recenter()

func _snap(turn: float) -> void:
	# turn the room about the head, so the wearer stays where they are
	var head := cam.global_position
	origin.rotate_y(turn)
	origin.global_position += head - cam.global_position

# =============================== the loop ===============================

func _process(dt: float) -> void:
	People.tick()
	now += dt
	if auto:
		if mode == "play" and g.phase != "over":
			pending.ready = true
			if int(now * 2) % 7 == 3: pending.jump = true
			yaw += dt * 0.4
		if now >= auto_secs:
			if auto_shot != "": get_viewport().get_texture().get_image().save_png(auto_shot)
			print("autoplay: mode ", mode, " phase ", g.get("phase", "-"), " t ", g.get("t", 0.0), " figures ", figures.size(), " people ", figures.filter(func(f): return f.person != null).size(), " fps ", Engine.get_frames_per_second(),
				" draws ", Performance.get_monitor(Performance.RENDER_TOTAL_DRAW_CALLS_IN_FRAME), " triangles ", Performance.get_monitor(Performance.RENDER_TOTAL_PRIMITIVES_IN_FRAME))
			get_tree().quit()
	if mode == "lineup":
		for q in _lined: q[0].pose(q[1], dt, 0.0, false, false)
		return
	if mode == "lobby":
		_lobby(dt); return
	var inp := _input_xr(dt) if xr else _input_flat()
	if mode != "play": return
	if menu.is_open and not paused: pending.clear(); inp = { yaw = yaw }      # in a room, busy with the menu
	if paused: acc = 0.0; pending.clear()
	elif rooms.guesting(): rooms.guest_frame(dt, inp)
	elif g.phase != "over":
		acc = minf(acc + dt, 0.1)
		meter.begin()
		var steps := 0
		var first := true
		while acc >= STEP_DT:
			acc -= STEP_DT; steps += 1
			var step := inp.duplicate()
			var fresh := first
			if first:
				step.merge(pending, true); pending.clear(); first = false
			else:
				step.erase("rdx"); step.erase("rdz"); step.erase("pull"); step.erase("fling")
			Sim.stepGame(g, STEP_DT, rooms.inputs(step, fresh))
		meter.ended(steps)
		slow += dt
		if slow > 2.0:
			slow = 0.0; Sim.botCounts(g)
		rooms.host_frame()
		_events()
	if mode != "play": return
	if not paused and g.phase != "over": sounds.footsteps(g, me)
	# everyone where the rules put them
	var seen := 0
	var reach := env.fog_depth_end + 1.0
	var feet := PackedVector3Array()
	scenery.drift(dt)
	for a: Sim.Agent in g.agents:
		if a != me:
			# someone right out in the black is not drawn, nor moved: that is most of a headset's work saved on a big field
			var near := cam.global_position.distance_to(Vector3(a.x, a.y + 1.0, a.z)) < reach
			figures[a.id].visible = near
			if not near: continue
		seen += 1
		if a.grounded and not a.ghost and a.bat == null: feet.append(Vector3(a.x, a.y, a.z))
		figures[a.id].pose(a, dt, g.t, not g.opts.conceal, a == me)
		if a == me: figures[a.id].own_pose(a, dt, body)
	scenery.patches(feet)
	for i in g.weapons.size():
		var w: Sim.Weapon = g.weapons[i]
		var n := weapon_nodes[i]
		var parent: Node = self
		if w.holder != null:
			if w.holder == me: parent = hands[w.hand] if xr else cam
			else: parent = figures[w.holder.id].hold(1 if w.holder.held.find(w) == 0 else 0)
		if n.get_parent() != parent: n.reparent(parent, false)
		if parent == self: n.lie(Vector3(w.x, w.y, w.z), w.fly != null, g.t, i)
		elif w.holder != me: n.seat_in_fist()
		elif xr: n.seat_in_hand()
		else: n.seat_at_desk(me, g.t)
	_look_after(dt)
	# the wearer's eyes
	if xr:
		# ducked with the stick rather than your knees: the whole room sinks so your eyes are where they should be
		var up := eye_lift()
		var sink := minf(0.0, Sim.POST_EYE[me.post] - cam.position.y - up) if duck_steps > _phys else 0.0
		_sink += (sink - _sink) * minf(1.0, dt * 10)
		origin.global_position = Vector3(me.x, me.y + up + _sink, me.z) - origin.global_basis * Vector3(cam.position.x, 0, cam.position.z)
	else:
		cam.global_position = Vector3(me.x, me.y + Sim.POST_EYE[me.post] + (-0.95 if me.cling != null else 0.0) + (0.35 if me.ghost else 0.0), me.z)
		if me.cling != null: cam.global_position.y = me.cling.lip + 0.1
		cam.rotation = Vector3(pitch, yaw + PI, 0)
	if show_meter: meter.frame(dt, g.agents.size(), seen)
	hud.update(dt)

var _sink := 0.0

## The things that follow the game along from frame to frame: the card, the markers, your hands, the dark.
func _look_after(dt: float) -> void:
	if card != null:
		if g.phase != "deal": card.put_away()
		if not paused and not card.step(dt): card.queue_free(); card = null
	_hands_match()
	for i in 2:
		if not xr: break
		var holding := false
		for w in me.held:
			if w.hand == i: holding = true
		gloves[i].pose(hands[i].get_float("trigger"), hands[i].get_float("grip"), holding)
	_bat_t -= dt
	if _bat_t <= 0:
		_bat_t = 0.15
		var at = null
		if me.role == "vampire" and me.powers.bat and g.phase == "play" and me.stun <= 0 and me.bat == null and not me.ghost: at = Sim.batLanding(g, me, bat_aim())
		markers.bat.visible = at != null
		if at != null: markers.bat.position = Vector3(at.x, at.y + 0.06, at.z)
	# after a count on the ground, a marker on the nearest wood
	if me.onWood or me.ghost or me.grace > 0 or g.phase != "play": wood_at = null
	elif me.stun > 0 and wood_at == null and me.grounded:
		var e = Sim.nearestWood(F, me.x, me.z)
		if e != null: wood_at = Vector3(e.wx, F.nodes[e.node].y, e.wz)
	markers.wood.visible = wood_at != null
	if wood_at != null: markers.wood.position = wood_at
	# darker still down in the catacombs
	var reach: float = FOG_END.get(g.opts.get("dark", "dark"), 21.0) * (0.66 if (me.layer >= 0 and not me.ghost) else 1.0)
	env.fog_depth_end = lerpf(env.fog_depth_end, reach, minf(1.0, dt * 4))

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
		if _pressed("menu", hands[0].is_button_pressed("menu_button") or hands[1].is_button_pressed("start_button")): menu.recenter()
	else:
		orbit += dt * 0.12
		var dist: float = F.bz + 14.0
		cam.global_position = Vector3(sin(orbit) * dist, 13.0, cos(orbit) * dist)
		cam.look_at(Vector3(0, 1.2, 0))
		menu.recenter()
func whereabouts(a: Sim.Agent) -> String:
	var d := _far(a)
	var rel := Sim.angDiff(atan2(a.x - me.x, a.z - me.z), me.yaw)
	var dir := "ahead of you" if absf(rel) < 0.6 else ("behind you" if absf(rel) > 2.5 else ("to your left" if rel > 0 else "to your right"))
	return ("close " if d < 7 else ("far off " if d > 18 else "")) + dir

# =============================== what happened ===============================

func _events() -> void:
	var A: Array = g.agents
	for e: Dictionary in g.events:
		var a: Sim.Agent = A[e.a] if e.has("a") else null
		var b: Sim.Agent = A[e.b] if e.has("b") else null
		var at := Vector3(a.x, a.y + 1.4, a.z) if a != null else Vector3.ZERO
		match e.type:
			"place": banner("Go and hide. Nobody touches a weapon until the game is afoot.", 6.0)
			"ready": note("You are ready." if a == me else "%s is ready." % tag(a))
			"gameon":
				banner("The game is afoot. You are the vampire." if g.head == me.id else "The game is afoot.", 3.5)
				if a != me: figures[a.id].say("THE GAME IS AFOOT!", Look.TAPE, 3.0, now)
				if not say_line("call", a, 99.0, false, true, 3):
					play_at("gameon", Vector3(me.x, me.y + 1.5, me.z))
					if a != me: play_at("shout0", at)
			"live":
				play_at("blip", Vector3(me.x, me.y + 1.5, me.z), 0.5)
				if me.role == "human": note("Weapons are live.")
			"towercall":
				figures[a.id].say("WHO WANTS TO FORM A TOWER?", Look.TAPE, 3.4, now)
				if not say_line("tower", a, 99.0, false, true, 3): play_at("shout0", at)
				note("%s screams %s: who wants to form a tower?" % [tag(a), whereabouts(a)])
			"toweryes":
				figures[a.id].say("I DO!", Look.TAPE, 2.2, now)
				if not say_line("towerYes", a, 99.0, false, true, 3): play_at("shout1", at)
			"hightower":
				if a == me or b == me: note("Hightower: one of you drew the vampire card. Now you both have it." if e.hit else "Hightower: neither of you drew the vampire card.")
				elif me.know[a.id] and me.know[b.id]: note("Hightower: %s and %s are both vampires." % [tag(a), tag(b)] if e.hit else "The tower was for nothing: %s and %s are both human." % [tag(a), tag(b)])
				if not e.hit:
					say_line("awkward", a, 16.0, true, false, 1, Look.MOON, 2.6); figures[b.id].say("...", Look.MOON, 2.0, now)
			"howl":
				howls += 1
				# most people howl; a few have something of their own to say instead, and say it just as loudly
				var own := _lines_for(a, "turned")
				var cry: String = own[randi() % own.size()] if own.size() else ""
				if cry == "":
					figures[a.id].say("Awoooo!", Look.VAMPIRE, 2.6, now); play_at("howl", at, 1.6)
				elif not say_text(cry, "turned", a, 40.0, true, false, 2, Look.VAMPIRE, 2.6): play_at("howl", at, 1.6)
				if a == me:
					banner("You have been turned. You are a vampire now.", 4.0); _buzz(-1, 0.9, 0.4)
				elif me.know[a.id] == 2: note("%s %s: \"%s\" Turned." % [tag(a), whereabouts(a), cry] if cry != "" else "%s howls %s: turned." % [tag(a), whereabouts(a)])
				else: note("\"%s\" %s. Someone has been turned." % [cry, whereabouts(a)] if cry != "" else "A howl %s. Someone has been turned." % whereabouts(a))
				if e.by >= 0 and A[e.by] != me:
					var biter: Sim.Agent = A[e.by]
					_later(1.6, quip.bind("tagged", biter, 7.0, 0.8))      # said low, to the one just bitten
			"thanks":
				figures[a.id].say("Thank you, blessed mortal.", Look.HUMAN, 3.2, now); play_at("thunk", at); say_line("thanks", a, 20.0, false, false, 2)
				if e.by >= 0:
					var saver: Sim.Agent = A[e.by]
					_later(2.6, quip.bind("staked", saver, 14.0, 0.9))
				if a == me:
					banner("Staked. \"Thank you, blessed mortal.\" You are human again.", 4.5); _buzz(-1, 0.9, 0.3)
				elif e.by == me.id:
					note("%s: \"Thank you, blessed mortal.\" Human again. Stake up: you threw it over your shoulder, and it will land on wood somewhere." % tag(a)); _buzz(-1, 0.7, 0.15)
				elif me.know[a.id] == 1: note("%s was staked %s and is human again." % [tag(a), whereabouts(a)])
			"stun":
				if a == me:
					play_at("buzz", at); _buzz(-1, 0.6, 0.25)
					if e.again: note("That was not the way to the nearest wood. Count again.")
				if not e.again and g.phase == "play": quip("stunned", a, 12.0, 0.6)
			"blocked":
				if a == me: note("You cannot reach round the stake. Come from behind.")
				if b == me:
					note("%s reached for you and met the stake: vampire." % tag(a)); _buzz(-1, 0.5, 0.1)
			"side":
				if a == me: note("The sides do not count. Front or back of the torso.")
			"ghosted":
				say_line("ghost", a, 20.0, true, false, 2, Color.WHITE, 3.0); play_at("thunk", at)
				if a == me: banner("You were human. Now you are a ghost.", 5.0)
				elif e.by == me.id: banner("%s was human. They are a ghost now, and they will follow you." % tag(a), 5.0)
			"invoke":
				figures[a.id].say("Flee, evil hellspawn!", Look.TAPE, 2.6, now)
				if not say_line("flee", a, 30.0, false, false, 2): play_at("chime", at)
				if me.role == "vampire" and me.flee > 0: banner("The cross drives you off. Ten seconds.", 3.0)
				elif a == me: note("%d vampire%s sent running. Cross up: you threw it away." % [e.n, "s" if e.n > 1 else ""] if e.n else "No vampire in sight. The cross is gone all the same.")
			"say":
				figures[a.id].say(e.text, Look.MOON, 1.8, now)
				if SAID.has(e.text): say_line(SAID[e.text], a, 14.0, false)
				elif _far(a) < 14: speak(e.text, "human", 1.0 - _far(a) / 14.0, a)
			"toss":
				if _far(a) < 14: play_at("whoosh", at)
			"land":
				var w: Sim.Weapon = g.weapons[e.w]
				play_at("thunk", Vector3(w.x, w.y, w.z), 0.7)
			"pickup":
				if g.phase == "play" and not e.two: quip("gotWeapon", a, 11.0, 0.7)
				if a == me:
					play_at("blip", at, 0.6); note("Two weapons in your hands: neither works until you drop one." if e.two else "You have the %s." % e.kind)
					if me.held.size(): _buzz(me.held[-1].hand, 0.5, 0.08)
			"drop":
				if a == me: note("Dropped the %s." % e.kind)
			"meswarn":
				if b == me:
					banner("A voice in your head. Cover your eyes!", 1.6); _buzz(-1, 0.4, 0.3)
				if a == me: note("You fix %s with a stare..." % tag(b))
				figures[a.id].say("Throw it.", Look.VAMPIRE, 1.6, now); say_line("throwIt", a, 16.0, false, false, 2)
			"mes":
				if e.ok:
					figures[b.id].say("...", Look.MOON, 1.2, now)
					if b == me: note("Mesmerized. You threw your weapons away.")
					if a == me: note("%s throws it away." % tag(b))
				else:
					if a == me: note("%s looked away in time. Mesmerize is not used up." % tag(b))
					if b == me: note("You broke the stare.")
			"bat":
				figures[a.id].say("Bat!", Look.VAMPIRE, 1.4, now); play_at("whoosh", at); say_line("bat", a, 16.0, false)
			"snatch":
				figures[a.id].say("Snatch!", Look.VAMPIRE, 1.6, now); say_line("snatch", a, 16.0, false, false, 2)
				if b == me: note("%s snatched your arm." % tag(a))
			"vshake":
				if a == me or b == me: note("Vampire handshake with %s." % tag(b if a == me else a))
			"hshake":
				if a == me: note("%s touches your %s: human." % [tag(b), me.held[0].kind if me.held.size() else "weapon"] if e.ok else "%s will not touch it: vampire!" % tag(b))
				elif b == me: note("You touch %s's %s. They know you are human." % [tag(a), a.held[0].kind if a.held.size() else "weapon"] if e.ok else "%s held out a weapon and you could not touch it. They know." % tag(a))
			"hint":
				if a == me: note(e.text)
			"countcall":
				count_line = "%s count:" % e.kind.capitalize()
				banner("%s a %s count." % ["You call" if a == me else tag(a) + " calls", e.kind], 2.5); speak("%s count!" % e.kind.capitalize(), "plain", 1.0, a, 2, true)
			"countsay":
				count_line += " %d" % e.n
				figures[a.id].say("%d!" % e.n, Look.TAPE, 0.9, now)
				if not speak("%d!" % e.n, "vamp" if count_line.begins_with("Vampire") else "human", 1.0, a, 0, true, true): sounds.play("blip", at, 0.8, (300.0 + e.n * 35) / 700.0)
			"countstop":
				banner("The count stops at %d. Someone is still out there." % e.n, 3.5); note(count_line + " ... silence."); count_line = ""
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
	_last_words(o)

## At the end, the nearest cast member on each side gets a word in.
func _last_words(o: Dictionary) -> void:
	var near: Array = g.agents.filter(func(a): return chars[a.id] != null and not a.ghost and a != me)
	near.sort_custom(func(p, q): return _far(p) < _far(q))
	var w = null
	var l = null
	for a in near:
		var won: bool = a.id == o.agent if o.result == "sunrise" else true
		if won and w == null: w = a
		if not won and l == null: l = a
	if w != null: _later(1.8, func() -> void: say_line("win", w, 40.0))
	if l != null: _later(4.0, func() -> void: say_line("lose", l, 40.0))
