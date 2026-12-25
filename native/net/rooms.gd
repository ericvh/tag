extends Node
## Rooms, as the rest of the game sees them: joining and hosting, seating people when the cards are
## dealt, a guest's copy of the game, voices, and the menu page. The messages are net/room.gd, the
## sound is net/voice.gd. main.gd calls in here at a few places; with no room open, those calls
## change nothing.

const RELAY := "wss://demo.nats.io:8443"      # the public demo relay the web game starts with
const SAVE := "user://rooms.json"
const MAX_LINE := 90

var main: Node3D
var room: Room = null
var voice: Voice = null
var status := ""
var bad := false
var my_name := ""
var code := ""
var url := RELAY
var token := ""
var ice_text := ""
var seat_of := {}                              # cid -> seat, for this game
var want_voice := false                        # voice asked for, waiting for the headset's permission
var _leaving: Array[Room] = []                 # rooms saying goodbye
var _guest_acc := 0.0

func setup(m: Node3D) -> void:
	main = m
	main.rooms = self
	if FileAccess.file_exists(SAVE):
		var d = JSON.parse_string(FileAccess.get_file_as_string(SAVE))
		if d is Dictionary:
			my_name = str(d.get("name", "")); code = Room.clean_code(str(d.get("room", ""))); url = str(d.get("url", RELAY)); ice_text = str(d.get("ice", ""))
	main.get_tree().on_request_permissions_result.connect(_on_permission)
	main.menu.add_page("rooms", "Play together", _page)
	# from a command line: -- --host=CODE or --join=CODE, with --relay=ws://... and --name=...
	var go := ""
	for a in OS.get_cmdline_user_args():
		var v := a.get_slice("=", 1)
		if a.begins_with("--relay="): url = a.substr(8)
		elif a.begins_with("--name="): my_name = v
		elif a.begins_with("--host=") or a.begins_with("--join="):
			code = Room.clean_code(v); go = a.left(6)
	if go != "": open(go == "--host")

func _save() -> void:
	var f := FileAccess.open(SAVE, FileAccess.WRITE)
	if f != null: f.store_string(JSON.stringify({ name = my_name, room = code, url = url, ice = ice_text }))

func _say(text: String, is_bad := false) -> void:
	status = text; bad = is_bad
	main.can_pause = room == null                  # a room carries on without you
	_refresh()

func _refresh() -> void:
	if main.menu.current == "rooms" or main.menu.current == "pause": main.menu.refresh()

# =============================== opening and leaving ===============================

func open(host: bool) -> void:
	if room != null: return
	code = Room.clean_code(code)
	if code == "":
		if not host:
			_say("Type the room code the host gave you.", true); return
		code = Room.random_code()
	if url.strip_edges() == "": url = RELAY
	_save()
	var r := Room.new()
	room = r
	r.field_name = main._field().name
	r.who = _my_character
	r.joined.connect(func() -> void: _describe(); _refresh())
	r.failed.connect(func(why: String) -> void: room = null; _leaving.append(r); _say(why, true))
	r.roster_changed.connect(_on_roster)
	r.started.connect(_on_start)
	r.snapped.connect(_on_snap)
	r.happened.connect(func(list: Array) -> void:
		if _copy(): main.g.events.append_array(Room.clean_events(main.g, list)))
	r.lost.connect(leave)
	r.rtc.connect(func(from: String, m: Dictionary) -> void:
		if voice != null: voice.signal_from(from, m))
	r.peer_gone.connect(_on_gone)
	_say("Reaching the relay...")
	r.open(url.strip_edges(), token, code, my_name, host)

func leave(reason := "") -> void:
	var r := room
	if r == null: return
	room = null
	voice_off()
	r.leave(); _leaving.append(r)
	if main.mode == "play" and (main.g.get("guest", false) or r.role == "host"): main.end_game()
	_say(reason if reason != "" else "You left the room.", reason != "")

func _exit_tree() -> void:
	if room != null:
		room.leave()
		for i in 5: room.relay.poll()

func in_room() -> bool:
	return room != null and room.ready

func _describe() -> void:
	if not in_room(): return
	if room.role == "host": _say("Hosting room %s. %s" % [room.code, "Deal when everyone is in." if room.roster.size() else "Give the others the code."])
	elif room.state == "play" and not _copy(): _say("In room %s. A game is on; you are in the next deal." % room.code)
	else: _say("In room %s. Waiting for %s to deal." % [room.code, room.host_name if room.host_name != "" else "the host"])

func _on_roster() -> void:
	if not in_room(): return
	if voice != null and voice.on:
		for p in room.everyone():
			if p.voice: voice.meet(p.cid)
	if room.role == "guest" and room.state == "lobby" and _copy() and main.g.phase != "over": main.end_game()
	var was := status
	_describe()
	if status == was: _refresh()

func _on_gone(cid: String, seat: int) -> void:
	if voice != null: voice.drop(cid)
	# a guest who drops out mid-game is played by the computer from then on
	if room != null and room.role == "host" and main.mode == "play" and seat > 0 and seat < main.g.agents.size():
		main.g.agents[seat].isPlayer = false; main.g.agents[seat].ai.think = 0.0
	if room != null: room.inputs.erase(seat); room.pend.erase(seat)

func _process(_dt: float) -> void:
	for r in _leaving.duplicate():
		r.tick()
		if r.relay.done(): _leaving.erase(r)
	if room == null: return
	if main.mode != "play" and room.role == "host": room.field_name = main._field().name
	room.tick()
	if voice == null or room == null: return
	# voices come from where their owners are standing; in the lobby everyone is at your ear
	var ear: Vector3 = main.cam.global_position
	for cid in voice.peers:
		var s: int = seat_of.get(cid, -1)
		if main.mode == "play" and s >= 0 and s < main.g.agents.size():
			var a: Sim.Agent = main.g.agents[s]
			voice.place(cid, Vector3(a.x, a.y + 1.5, a.z))
		else: voice.place(cid, ear - main.cam.global_basis.z * 0.5)

# =============================== who is who ===============================

func _my_character():
	var team: Array = main._team()
	if main.me_i < 0 or main.me_i >= team.size(): return null
	return { name = team[main.me_i].name, look = _public_look(team[main.me_i].look), lines = team[main.me_i].lines }

## A look as another screen needs it: any picture on the shirt only if it is small.
func _public_look(look: Dictionary) -> Dictionary:
	var l := look.duplicate(true)
	if l.get("logo") is Dictionary and str(l.logo.get("img", "")).length() >= 16000: l.logo.img = ""
	return l

## Someone described by another player, checked before anything uses it. Their figure is drawn from
## the built-in cast when it is one of them; anyone else is drawn as the stranger of that number.
func _character(raw, name: String):
	if not (raw is Dictionary and raw.get("look") is Dictionary): return null
	var id := ""
	for t in main.cast.teams:
		for m in t.members:
			if _same_look(m.look, raw.look): id = m.id
	var lines := {}
	if raw.get("lines") is Dictionary:
		for l in main.cast.lines:
			if l.get("fixed", false) or not (raw.lines.get(l.key) is Array): continue
			var got := []
			for t in raw.lines[l.key].slice(0, 3):
				var s := Room.clean_text(t, MAX_LINE)
				if s != "": got.append(s)
			if got.size(): lines[l.key] = got
	return { id = id, name = name, look = raw.look, lines = lines }

func _same_look(a: Dictionary, b: Dictionary) -> bool:
	for k in a:
		if k != "logo" and a[k] != b.get(k): return false
	return true

# =============================== hosting a game ===============================

func hosting() -> bool:
	return in_room() and room.role == "host"

func may_deal() -> bool:
	return room == null or hosting()

## The cards are about to be dealt: people take the first seats, in the order they arrived.
func seat(o: Dictionary) -> void:
	seat_of = {}
	if not hosting(): return
	var people := room.everyone().slice(0, 14)
	var mine = main.chars[0]
	var bots: Array = main.chars.slice(1).filter(func(c): return c != null)
	o.players = maxi(maxi(int(o.players), people.size()), 5)
	o.humans = people.size(); o.startAs = "deal"
	var chars := [mine]
	for i in people.size():
		seat_of[people[i].cid] = i
		if i > 0:
			room.roster[people[i].cid].seat = i
			chars.append(_character(people[i].ch, people[i].name))
	while chars.size() < o.players: chars.append(bots.pop_front() if bots.size() else null)
	main.chars = chars
	o.names = []
	for i in chars.size(): o.names.append(people[i].name if i < people.size() else (chars[i].name if chars[i] != null else ""))

func dealt(g: Dictionary) -> void:
	if not hosting(): return
	room.field_name = main._field().name
	room.inputs.clear(); room.pend.clear(); room.set_state("play")
	var people: Array = main.chars.map(func(c): return { look = _public_look(c.look), lines = c.get("lines", {}) } if c != null else 0)
	room.pub("start", Room.encode_start(g, main._field().code, seat_of, people))
	room.pub("snap", Room.encode_snap(g))

func inputs(step: Dictionary, first: bool) -> Dictionary:
	return room.host_inputs(step, first) if hosting() else step

## After the rules have moved on: tell the guests. Anything that just happened goes out with a fresh picture of the field.
func host_frame() -> void:
	if not hosting(): return
	var t := Time.get_ticks_msec()
	var news: Array = main.g.events
	if news.is_empty() and t - room.snap_t <= 80: return
	room.snap_t = t
	room.pub("snap", Room.encode_snap(main.g))
	if news.size(): room.pub("ev", { l = news })

func game_left() -> void:
	seat_of = {}
	if hosting(): room.set_state("lobby")
	if room != null: _describe()

# =============================== being a guest ===============================

func _copy() -> bool:
	return main.mode == "play" and main.g.get("guest", false)

func guesting() -> bool:
	return room != null and _copy()

func _on_start(m: Dictionary) -> void:
	if room.role != "guest" or not (m.get("seats") is Dictionary): return
	var seat := Room._int(m.seats.get(room.cid), -1)
	if seat < 0: return                                     # arrived after the deal: wait for the next one
	var f := Sim.decodeField(str(m.get("field", "")))
	var F := {} if f.has("error") else Sim.compileField(f)
	var g := {} if F.is_empty() else Room.make_guest_game(F, m, seat)
	if g.is_empty():
		_say("The host sent a game this copy cannot read.", true); return
	seat_of = {}
	for cid in m.seats: seat_of[cid] = Room._int(m.seats[cid], -1)
	var chars := []
	for i in g.N:
		var raw = m.cast[i] if (m.get("cast") is Array and i < m.cast.size()) else null
		chars.append(_character(raw, g.agents[i].name))
	main.chars = chars
	main.F = F
	main.field_view.build(F, "mulch" if g.opts.ground == "mulch" else "lava")
	_guest_acc = 0.0
	main.enter_game(g, seat)
	_describe()

func _on_snap(m: Dictionary) -> void:
	if not _copy(): return
	var first: bool = main.g.fresh
	Room.apply_snap(main.g, m)
	if first and not main.g.fresh:
		main.face_player(); main.show_card()

## One frame of a guest's game: I move myself, everyone else goes where the host said.
func guest_frame(dt: float, inp: Dictionary) -> void:
	var g: Dictionary = main.g
	var me: Sim.Agent = main.me
	var pressed: Dictionary = main.pending.duplicate()
	main.pending.clear()
	if g.fresh: return
	_guest_acc = minf(_guest_acc + dt, 0.1)
	var first := true
	if _guest_acc < main.STEP_DT: main.pending = pressed.duplicate()       # nothing moved this frame: keep the presses for the next
	else:
		while _guest_acc >= main.STEP_DT:
			_guest_acc -= main.STEP_DT
			var step := inp.duplicate()
			if first:
				step.merge(pressed, true); first = false
			else:
				step.erase("rdx"); step.erase("rdz"); step.erase("pull"); step.erase("fling")
			if g.phase != "deal" and g.phase != "over" and me.bat == null: Sim.movePlayer(g, me, main.STEP_DT, step)
		me.yaw = inp.get("yaw", me.yaw)
		me.shield = inp.get("shield", false) and me.role == "human"
		room.guest_send(me, inp, pressed)
	Room.guest_tick(g, dt)
	main._events()

# =============================== voice ===============================

func voice_on() -> void:
	if not in_room() or (voice != null and voice.on): return
	if voice == null:
		voice = Voice.new()
		voice.my_cid = room.cid
		var r := room
		voice.send = func(to: String, msg: Dictionary) -> void:
			var m := { from = r.cid }
			m.merge(msg); r.pub("rtc." + to, m)
		voice.changed.connect(_refresh)
		voice.fake_mic = OS.get_cmdline_user_args().has("--fake-mic")
		var j = JSON.parse_string(ice_text) if ice_text.strip_edges() != "" else null
		if j is Array and j.size(): voice.ice = j
		add_child(voice)
	var why := voice.enable()
	if why == "asking":
		want_voice = true; _say("Allow the microphone to talk to the others."); return
	want_voice = false
	if why != "":
		voice_off(); _say("No voice: " + why, true); return
	room.set_voice(true)
	for p in room.everyone():
		if p.voice: voice.meet(p.cid)
	_describe()

func voice_off() -> void:
	want_voice = false
	if voice == null: return
	voice.close(); voice.queue_free(); voice = null
	if room != null: room.set_voice(false)

func _on_permission(permission: String, granted: bool) -> void:
	if not want_voice or not permission.contains("RECORD_AUDIO"): return
	want_voice = false
	if granted: voice_on()
	else:
		voice_off(); _say("No voice: the microphone was not allowed.", true)

func toggle_mic() -> void:
	if voice != null and voice.on: voice.set_muted(not voice.muted)

func _unhandled_key_input(e: InputEvent) -> void:
	if main != null and main.mode == "play" and e.pressed and not e.echo and e.physical_keycode == KEY_M: toggle_mic()

# =============================== for test/rooms-native.mjs ===============================

func has_character(who: String) -> bool:
	return room.roster.values().any(func(p): return p.name == who and p.get("ch") != null)
func debug_agents() -> Array:
	return main.g.agents.map(func(a): return [a.x, a.y, a.z, a.role])
func debug_names() -> Array:
	return main.g.agents.map(func(a): return a.name)
func debug_people() -> int:
	return main.g.agents.filter(func(a): return a.isPlayer).size()
func debug_who(s: int, b: int) -> String:
	var v: Sim.Agent = main.g.agents[s]
	var h: Sim.Agent = main.g.agents[b]
	return "%s stun %.1f wood %s yaw %.2f tags %d, %s stun %.1f, %.2f m and %.2f m up" % [v.role, v.stun, v.onWood, v.yaw, v.tags, h.role, h.stun, Sim.dist2(v, h), h.y - v.y]
func debug_voice() -> Array:
	return voice.peers.values().map(func(p): return [p.got, p.get("peak", 0.0)])
func debug_all(role: String) -> void:
	for a in main.g.agents: a.role = role; a.stun = 0.0
func debug_hold() -> void:                     # nobody but the people acts
	for a in main.g.agents:
		if a.isPlayer: a.stun = 0.0; a.grace = 99.0
		else: a.stun = 600.0
func debug_face(s: int, b: int) -> void:       # s is a vampire with b, a human, standing before them
	var v: Sim.Agent = main.g.agents[s]
	var h: Sim.Agent = main.g.agents[b]
	v.role = "vampire"; v.grace = 0.0; v.stun = 0.0; v.groundFree = 99.0; h.role = "human"; h.grace = 0.0
	h.x = v.x + sin(v.yaw) * 0.9; h.z = v.z + cos(v.yaw) * 0.9; h.y = v.y
	for w in main.g.weapons: w.holder = null
	for a in main.g.agents: a.held.clear()

## On the time out page: the microphone, and the way out. A guest who leaves the game leaves the room.
func pause_buttons(box: VBoxContainer) -> void:
	if voice != null and voice.on: main.menu.button(box, "Unmute my mic" if voice.muted else "Mute my mic", toggle_mic)
	elif in_room() and Voice.available(): main.menu.button(box, "Turn voice on", voice_on)
	if guesting(): main.menu.button(box, "Leave the game and the room", func(): leave())
	else: main.menu.button(box, "End the game for everyone" if hosting() else "Leave the game", main.end_game)

# =============================== the menu page ===============================

func _page(box: VBoxContainer) -> void:
	var u = main.menu
	if room == null:
		u.text(box, "One player hosts and gives the others the code. Browsers and headsets can share a room.")
		u.field(box, "Your name", my_name, func(v): my_name = str(v))
		u.field(box, "Room code", code, func(v): code = Room.clean_code(str(v)))
		u.buttons(box, [["Join a room", func(): open(false)], ["Host a room", func(): open(true)]])
		u.field(box, "Relay", url, func(v): url = str(v).strip_edges())
		u.field(box, "Relay token, if it needs one", token, func(v): token = str(v))
	elif not room.ready: u.button(box, "Stop", func(): leave())
	else:
		u.heading(box, "Room %s" % room.code)
		for p in room.everyone():
			var bits := [Room.clean_name(p.name) + (" (you)" if p.cid == room.cid else "")]
			if p.cid == room.host_cid: bits.append("host")
			if p.voice: bits.append("voice linked" if (voice != null and voice.peers.has(p.cid) and voice.peers[p.cid].state == "connected") else ("voice on" if p.cid == room.cid else "voice"))
			u.text(box, "  ·  ".join(bits))
		if room.role == "host" and main.mode != "play": u.button(box, "Deal to the room", main.start_game, true)
		if voice != null and voice.on: u.button(box, "Unmute my mic" if voice.muted else "Mute my mic", toggle_mic)
		elif Voice.available(): u.button(box, "Turn voice on", voice_on)
		else: u.text(box, "This build has no voice in it.")
		u.button(box, "Close the room" if room.role == "host" else "Leave the room", func(): leave())
	if status != "": u.text(box, status, Look.VAMPIRE if bad else Look.TAPE)
