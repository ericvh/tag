class_name Room
extends RefCounted
## Playing together through a NATS relay: a port of site/net.js, speaking the same messages, so
## headsets and browsers can share a room. That file says what each message is for. One player hosts
## and runs the whole game; guests move themselves, report in, and draw what the host says.

signal joined                         # the relay answered and the room is ours, or has let us in
signal failed(reason: String)         # joining did not work
signal roster_changed
signal started(msg: Dictionary)
signal snapped(msg: Dictionary)
signal happened(list: Array)
signal lost(reason: String)
signal rtc(from: String, msg: Dictionary)
signal peer_gone(cid: String, seat: int)

const MAX_GUESTS := 13

var relay: Nats
var cid := ""
var code := ""
var name := ""
var role := "guest"
var state := "lobby"
var host_cid := ""
var host_name := ""
var field_name := ""
var roster := {}                      # cid -> { cid, name, voice, last, seat, ch }, in order of arrival
var voice := false
var ready := false
var closed := false
var in_room := false
var clash := false
var inputs := {}                      # host: each seat's latest input, and presses not used yet
var pend := {}
var snap_t := 0
var in_t := 0
var who := Callable()                 # gives the character I play, or null
var _pre := ""
var _last_host := 0
var _lobby_t := -100000
var _hello_t := -100000
var _hello_n := 0
var _decide_at := 0
var _heard_lobby := false

static func clean_code(s: String) -> String:
	var out := ""
	for ch in s.to_upper():
		if (ch >= "A" and ch <= "Z") or (ch >= "0" and ch <= "9"): out += ch
	return out.left(8)

static func random_code() -> String:
	return _pick("ABCDEFGHJKLMNPQRSTUVWXYZ", 4)

static func _pick(letters: String, n: int) -> String:
	var out := ""
	for i in n: out += letters[randi() % letters.length()]
	return out

static func clean_text(s, n: int) -> String:
	var out := ""
	for ch in str(s if s != null else ""):
		if ch.unicode_at(0) >= 32 and ch != "<" and ch != ">": out += ch
	return out.strip_edges().left(n)

static func clean_name(s) -> String:
	var out := clean_text(s, 16)
	return out if out != "" else "Player"

func open(url: String, token: String, room: String, my_name: String, host: bool) -> void:
	cid = _pick("abcdefghjkmnpqrstuvwxyz23456789", 6)
	code = room; name = clean_name(my_name); role = "host" if host else "guest"
	if host: host_cid = cid
	_pre = "vtag.%s." % room
	relay = Nats.new()
	relay.opened.connect(func() -> void:
		relay.subscribe(_pre + ">", _on_msg)
		# is anyone already hosting this code? Listen for a moment before deciding.
		_decide_at = Time.get_ticks_msec() + (1300 if host else 2600))
	relay.closed.connect(func(why: String) -> void:
		if closed: return
		if ready: lost.emit("The connection to the relay dropped.")
		else: _fail("Could not reach the relay: %s." % why))
	relay.connect_to(url, token)

func _fail(why: String) -> void:
	closed = true; relay.close(); failed.emit(why)

func pub(kind: String, obj: Dictionary) -> void:
	relay.publish(_pre + kind, obj)

func _on_msg(subject: String, m) -> void:
	if closed or not (m is Dictionary): return
	var kind := subject.substr(_pre.length())
	var t := Time.get_ticks_msec()
	var from := str(m.get("cid", ""))
	if kind.begins_with("rtc."):
		if kind.substr(4) == cid and m.get("from") is String: rtc.emit(m.from, m)
		return
	if not ready:
		if kind == "lobby": _heard_lobby = true
		elif kind != "end": return
	if role == "host":
		match kind:
			"hello":
				if from == "": return
				if not roster.has(from):
					if roster.size() >= MAX_GUESTS: return
					roster[from] = { cid = from, name = "", voice = false, seat = -1, ch = null, last = t }
					_lobby_t = -100000
				var p: Dictionary = roster[from]
				var nm := clean_name(m.get("name"))
				var v := _truthy(m.get("voice"))
				var changed: bool = p.name != nm or p.voice != v
				p.name = nm; p.voice = v; p.last = t
				if m.has("ch"): p.ch = m.ch if m.ch is Dictionary else null        # the character they play; checked before it is used
				if changed:
					_lobby_t = -100000; roster_changed.emit()
			"bye":
				if roster.has(from): _drop(from)
			"in":
				var p = roster.get(from)
				if p != null and p.seat > 0:
					inputs[p.seat] = m; p.last = t
			"act":
				var p = roster.get(from)
				if p != null and p.seat > 0 and m.get("e") is Dictionary:
					var e: Dictionary = pend.get(p.seat, {})
					e.merge(m.e, true); pend[p.seat] = e
			"lobby":
				if m.get("host") != cid: clash = true                              # someone else is hosting this code
		return
	match kind:
		"lobby":
			_last_host = t; host_cid = str(m.get("host", "")); host_name = clean_name(m.get("name")); state = str(m.get("state", "lobby")); field_name = str(m.get("field", "")).left(40)
			roster.clear()
			if m.get("players") is Array:
				for p in m.players:
					if p is Dictionary and p.get("cid") is String and roster.size() < 14:
						roster[p.cid] = { cid = p.cid, name = clean_name(p.get("name")), voice = _truthy(p.get("voice")), seat = _int(p.get("seat"), -1) }
			in_room = roster.has(cid); roster_changed.emit()
		"start":
			_last_host = t; state = "play"; started.emit(m)
		"snap":
			_last_host = t; snapped.emit(m)
		"ev":
			if m.get("l") is Array: happened.emit(m.l)
		"end": lost.emit("The host closed the room.")
		"bye":
			if from != "": peer_gone.emit(from, -1)

static func _truthy(v) -> bool:
	return v is bool and v or (v is float or v is int) and v != 0

static func _int(v, or_else := 0) -> int:
	return int(v) if (v is float or v is int) else or_else

func _drop(id: String) -> void:
	var seat: int = roster[id].seat
	roster.erase(id); _lobby_t = -100000
	peer_gone.emit(id, seat); roster_changed.emit()

## Call every frame.
func tick() -> void:
	relay.poll()
	if closed: return
	var t := Time.get_ticks_msec()
	if not ready:
		if _decide_at == 0 or t < _decide_at: return
		if role == "host" and _heard_lobby: _fail("Room %s already has a host on this relay. Join it, or pick another code." % code); return
		if role == "guest" and host_cid == "": _fail("Nobody is hosting room %s on this relay yet." % code); return
		ready = true; joined.emit()
		if closed: return
	if role == "host":
		for id in roster.keys():
			if t - roster[id].last > 8000: _drop(id)
		if t - _lobby_t > 1000:
			_lobby_t = t
			pub("lobby", { host = cid, name = name, state = state, field = field_name, players = everyone().map(func(p): return { cid = p.cid, name = p.name, voice = p.voice, seat = p.seat }) })
	else:
		if t - _hello_t > 2000:
			# the character rides along on the first hello and every fifth after, in case the host missed it
			_hello_t = t
			var h := { cid = cid, name = name, voice = voice }
			if _hello_n % 5 == 0:
				var ch = who.call() if who.is_valid() else null
				h.ch = ch if (ch != null and JSON.stringify(ch).length() < 60000) else null
			_hello_n += 1
			pub("hello", h)
		if t - _last_host > 9000: lost.emit("Lost touch with the host.")

func everyone() -> Array:
	if role == "host": return [{ cid = cid, name = name, voice = voice, seat = 0, ch = null }] + roster.values()
	return roster.values()

func set_voice(on: bool) -> void:
	voice = on; _hello_t = -100000; _lobby_t = -100000

func set_state(s: String) -> void:
	state = s; _lobby_t = -100000

func leave() -> void:
	if closed: return
	closed = true
	pub("end" if role == "host" else "bye", { cid = cid })
	relay.close()

# =============================== what goes over the wire ===============================

static func r2(v: float) -> float:
	return roundf(v * 100) / 100

static func r1(v: float) -> float:
	return maxf(0.0, roundf(v * 10) / 10)

static func encode_start(g: Dictionary, field_code: String, seats: Dictionary, people: Array) -> Dictionary:
	return {
		field = field_code,
		opts = { conceal = g.opts.get("conceal", true), sunrise = g.opts.get("sunrise", 120), dark = g.opts.get("dark", "dark"), ground = g.opts.get("ground", "lava"), hightower = g.opts.get("hightower", "off"), skill = g.opts.get("skill", "normal") },
		n = g.N, seats = seats, agents = g.agents.map(func(a): return [a.num, a.name, 1 if a.isPlayer else 0]), weapons = g.weapons.map(func(w): return w.kind),
		cast = people,           # who each seat is: { look, lines } or 0 for a stranger
	}

const CLING_YAW := [PI, PI / 2, 0.0, -PI / 2]        # someone hanging on a wall is drawn facing it

static func encode_snap(g: Dictionary) -> Dictionary:
	var p := {}
	var list := []
	for a: Sim.Agent in g.agents:
		if a.isPlayer and a.id != 0:
			var tl := []
			for k in a.tossLock:
				if a.tossLock[k] > g.t: tl.append([k, r1(a.tossLock[k] - g.t)])
			p[str(a.id)] = { k = Array(a.know), pw = (1 if a.powers.bat else 0) | (2 if a.powers.snatch else 0) | (4 if a.powers.mes else 0), wd = a.ward.id if a.ward != null else -1, fx = r2(a.fleeX), fz = r2(a.fleeZ), tg = a.tags, sk = a.stakes, tl = tl }
		list.append([r2(a.x), r2(a.y), r2(a.z), r2(CLING_YAW[a.cling.d & 3] if a.cling != null else a.yaw), 2 if a.ghost else (1 if a.role == "vampire" else 0),
			(1 if a.moving else 0) | (2 if a.shield else 0) | (16 if a.bat != null else 0) | (64 if a.isPlayer else 0) | (128 if a.pose else 0) | (256 if a.ready else 0) | (512 if a.waveT > 0 else 0) | (1024 if (a.climb != null or a.hang) else 0) | ((a.post & 3) << 11) | (8192 if a.onBars else 0) | (16384 if a.running else 0) | (32768 if a.cling != null else 0) | (65536 if a.sneak else 0),
			r1(a.grace), r1(a.stun), r1(a.flee), r2(a.reachT) if a.reachT > 0 else 0, a.tp])
	return {
		t = r2(g.t), ph = g.phase, hd = g.head, pa = r2(g.playAt), c = [g.count.kind, g.count.next] if g.count != null else 0,
		a = list, w = g.weapons.map(func(w): return [r2(w.x), r2(w.y), r2(w.z), w.holder.id if w.holder != null else -1, w.hand, 1 if w.fly != null else 0]), p = p,
	}

## A guest's stand-in for the game: the same shape as the real thing, filled from snapshots.
## Returns {} if the message makes no sense.
static func make_guest_game(F: Dictionary, m: Dictionary, my_id: int) -> Dictionary:
	if not (m.get("agents") is Array and m.get("weapons") is Array and m.get("opts") is Dictionary): return {}
	var n: int = m.agents.size()
	if n < 2 or n > 14 or my_id < 0 or my_id >= n: return {}
	var opts: Dictionary = m.opts.duplicate()
	opts.merge({ conceal = true, dark = "dark", ground = "lava" })
	var g := { F = F, opts = opts, N = n, t = 0.0, phase = "deal", head = -1, playAt = 127.5, count = null, over = null, events = [], guest = true, my_id = my_id, fresh = true, snap_every = 90.0, last_snap = 0,
		agents = [], weapons = [], ht = str(opts.get("hightower", "off")), tower = null, called = false }
	for i in n:
		var v = m.agents[i]
		if not (v is Array and v.size() >= 3): return {}
		var a := Sim.Agent.new()
		a.id = i; a.num = _int(v[0], i + 1); a.name = clean_text(v[1], 18) if v[1] is String else ""; a.isPlayer = _truthy(v[2])
		a.know = PackedByteArray(); a.know.resize(n)
		a.extra = { i0 = Vector3.ZERO, i1 = Vector3.ZERO, y0 = 0.0, y1 = 0.0, it = 0 }
		g.agents.append(a)
	for i in m.weapons.size():
		var w := Sim.Weapon.new()
		w.id = i; w.kind = "cross" if m.weapons[i] == "cross" else "stake"
		g.weapons.append(w)
	g.w_at = m.weapons.map(func(_k): return { i0 = Vector3.ZERO, i1 = Vector3.ZERO, it = 0 })
	return g

static func _nums(v, n: int) -> bool:
	if not (v is Array and v.size() >= n): return false
	for i in n:
		if not (v[i] is float or v[i] is int) or not is_finite(v[i]): return false
	return true

static func apply_snap(g: Dictionary, s: Dictionary) -> void:
	var now := Time.get_ticks_msec()
	var me: Sim.Agent = g.agents[g.my_id]
	if not (s.get("a") is Array and s.get("w") is Array and (s.get("t") is float or s.get("t") is int)): return
	if absf(g.t - s.t) > 0.3 or g.fresh: g.t = float(s.t)
	g.phase = str(s.get("ph", "deal")); g.head = _int(s.get("hd"), -1)
	if _truthy(s.get("pa")): g.playAt = float(s.pa)
	g.count = { kind = str(s.c[0]), next = _int(s.c[1]) } if (s.get("c") is Array and s.c.size() >= 2) else null
	if g.last_snap > 0: g.snap_every += (minf(300.0, now - g.last_snap) - g.snap_every) * 0.2
	g.last_snap = now
	for i in mini(s.a.size(), g.agents.size()):
		var v = s.a[i]
		if not _nums(v, 11): continue
		var a: Sim.Agent = g.agents[i]
		var bits := int(v[5])
		var at := Vector3(v[0], v[1], v[2])
		a.ghost = int(v[4]) == 2
		a.role = "ghost" if a.ghost else ("vampire" if int(v[4]) == 1 else "human")
		var batting := (bits & 16) != 0
		a.isPlayer = (bits & 64) != 0; a.pose = (bits & 128) != 0; a.ready = (bits & 256) != 0
		if bits & 512: a.waveT = maxf(a.waveT, 0.25)
		a.grace = v[6]; a.stun = v[7]; a.flee = v[8]; a.reachT = maxf(a.reachT, v[9])
		if a == me:
			# I move myself; the host only places me at the deal and when a power carries me
			if g.fresh or batting or float(v[10]) != a.tp:
				a.x = at.x; a.y = at.y; a.z = at.z; a.vy = 0.0; a.grounded = true; a.onWood = true; a.layer = -1; a.onBars = false; a.climb = null; a.cling = null
				if g.fresh: a.yaw = v[3]
			a.bat = { remote = true } if batting else null
			a.tp = v[10]
		else:
			a.moving = (bits & 1) != 0; a.shield = (bits & 2) != 0; a.hang = (bits & 1024) != 0; a.post = mini(2, (bits >> 11) & 3); a.onBars = (bits & 8192) != 0; a.running = (bits & 16384) != 0; a.sneak = (bits & 65536) != 0
			a.cling = { lip = at.y + 1.6, d = _cling_dir(v[3]) } if (bits & 32768) else null
			a.extra.i0 = at if g.fresh else Vector3(a.x, a.y, a.z); a.extra.y0 = v[3] if g.fresh else a.yaw
			a.extra.i1 = at; a.extra.y1 = v[3]; a.extra.it = now
			if g.fresh:
				a.x = at.x; a.y = at.y; a.z = at.z; a.yaw = v[3]
		a.held.clear()
	for i in mini(s.w.size(), g.weapons.size()):
		var v = s.w[i]
		if not _nums(v, 6): continue
		var w: Sim.Weapon = g.weapons[i]
		var h := int(v[3])
		w.holder = g.agents[h] if (h >= 0 and h < g.agents.size()) else null
		w.hand = clampi(int(v[4]), 0, 1); w.fly = { remote = true } if v[5] != 0 else null
		if w.holder != null: w.holder.held.append(w)
		var at := Vector3(v[0], v[1], v[2])
		g.w_at[i] = { i0 = at if g.fresh else Vector3(w.x, w.y, w.z), i1 = at, it = now }
	var mine = s.p.get(str(g.my_id)) if s.get("p") is Dictionary else null
	if mine is Dictionary:
		if mine.get("k") is Array:
			for i in mini(mine.k.size(), g.N): me.know[i] = clampi(_int(mine.k[i]), 0, 3)
		var pw := _int(mine.get("pw"))
		me.powers = { bat = (pw & 1) != 0, snatch = (pw & 2) != 0, mes = (pw & 4) != 0 }
		var wd := _int(mine.get("wd"), -1)
		me.ward = g.agents[wd] if (wd >= 0 and wd < g.agents.size()) else null
		if _nums([mine.get("fx"), mine.get("fz")], 2):
			me.fleeX = mine.fx; me.fleeZ = mine.fz
		me.tags = _int(mine.get("tg")); me.stakes = _int(mine.get("sk"))
		me.tossLock.clear()
		if mine.get("tl") is Array:
			for e in mine.tl:
				if _nums(e, 2): me.tossLock[int(e[0])] = g.t + e[1]
	g.fresh = false

static func _cling_dir(yaw: float) -> int:
	var best := 0
	for d in 4:
		if absf(Sim.angDiff(yaw, CLING_YAW[d])) < absf(Sim.angDiff(yaw, CLING_YAW[best])): best = d
	return best

## Slide everyone else toward where the host last said they were.
static func guest_tick(g: Dictionary, dt: float) -> void:
	g.t += dt
	var now := Time.get_ticks_msec()
	var span := maxf(60.0, g.snap_every)
	for a: Sim.Agent in g.agents:
		if a.reachT > 0: a.reachT -= dt
		if a.waveT > 0: a.waveT -= dt
		if a.id == g.my_id: continue
		var u := minf(1.0, (now - a.extra.it) / span)
		var at: Vector3 = a.extra.i0.lerp(a.extra.i1, u)
		a.x = at.x; a.y = at.y; a.z = at.z
		a.yaw = a.extra.y0 + Sim.angDiff(a.extra.y1, a.extra.y0) * u
	for i in g.weapons.size():
		var e: Dictionary = g.w_at[i]
		var at: Vector3 = e.i0.lerp(e.i1, minf(1.0, (now - e.it) / span))
		g.weapons[i].x = at.x; g.weapons[i].y = at.y; g.weapons[i].z = at.z

## Events from the host, made safe for the page: whole numbers as integers, and nobody who is not there.
static func clean_events(g: Dictionary, list: Array) -> Array:
	var out := []
	for e in list:
		if not (e is Dictionary and e.get("type") is String): continue
		var c := {}
		var good := true
		for k in e:
			var v = e[k]
			if v is float and is_finite(v) and v == floorf(v): v = int(v)
			if (k == "a" or k == "b" or k == "agent") and not (v is int and v >= 0 and v < g.agents.size()): good = false
			if k == "by" and not (v is int and v < g.agents.size()): v = -1
			if k == "w" and not (v is int and v >= 0 and v < g.weapons.size()): good = false
			if k == "text": v = clean_text(v, 120)
			c[k] = v
		if good and _whole(c): out.append(c)
	return out

## What each kind of event cannot do without.
const NEEDS := { ready = ["a"], gameon = ["a"], towercall = ["a"], toweryes = ["a"], hightower = ["a", "b", "hit"], howl = ["a", "by"], thanks = ["a", "by"], stun = ["a", "again"], ghosted = ["a", "by"], invoke = ["a"], say = ["a", "text"],
	pickup = ["a", "kind", "two"], drop = ["a", "kind"], toss = ["a"], land = ["w"], meswarn = ["a", "b"], mes = ["a", "b", "ok"], bat = ["a"], snatch = ["a"], blocked = ["a", "b"], side = ["a"], vshake = ["a", "b"], hshake = ["a", "b", "ok"], hint = ["a", "text"],
	countcall = ["a", "kind"], countsay = ["a", "n"], countstop = ["n", "kind"], over = ["result"] }
static func _whole(e: Dictionary) -> bool:
	for k in NEEDS.get(e.type, []):
		if not e.has(k): return false
	if e.type == "over" and e.result == "sunrise": return e.has("agent") and e.has("kind")
	return true

# =============================== host: what the guests are doing ===============================

static func _points(v) -> Array:
	var out := []
	for p in v.slice(0, 2):
		if _nums(p, 3): out.append({ x = float(p[0]), y = float(p[1]), z = float(p[2]) })
	return out

## Everyone's input for one step: mine for seat 0, and what each guest last said.
func host_inputs(mine: Dictionary, first: bool) -> Dictionary:
	var by := { 0: mine }
	for p in roster.values():
		if p.seat <= 0: continue
		var m = inputs.get(p.seat)
		var inp := {}
		if m != null and _nums(m.get("p"), 3):
			var cl = m.get("cl")
			inp = { pos = { x = float(m.p[0]), y = float(m.p[1]), z = float(m.p[2]) }, tp = m.get("tp"), yaw = float(m.yw) if _nums([m.get("yw")], 1) else 0.0, moving = _truthy(m.get("m")), shield = _truthy(m.get("s")),
				post = clampi(_int(m.get("ps")), 0, 2), layer = _int(m.ly) if m.has("ly") else null, onBars = _truthy(m.get("ob")), running = _truthy(m.get("rn")), clingLip = cl if _nums([cl], 1) else null, clingD = _int(m.get("cd")), sneakNow = _truthy(m.get("sn")) }
			if m.get("h") is Array: inp.hands = _points(m.h)
			if m.get("k") is Array: inp.tips = _points(m.k)
		if first and pend.has(p.seat):
			var e: Dictionary = pend[p.seat]
			pend.erase(p.seat)
			for k in ["use", "snatch", "mes", "count", "ready", "invoke"]: inp[k] = _truthy(e.get(k))
			if e.has("grab"):
				inp.grab = _int(e.grab); inp.anyHand = _truthy(e.get("anyHand"))
			if _nums([e.get("bat")], 1): inp.bat = float(e.bat)
		by[p.seat] = inp
	return { byId = by }

# =============================== guest: telling the host ===============================

func guest_send(me: Sim.Agent, inp: Dictionary, pressed: Dictionary) -> void:
	var e := {}
	for k in ["ready", "invoke", "use", "snatch", "mes", "count"]:
		if pressed.get(k, false): e[k] = 1
	if pressed.get("grab") != null:
		e.grab = int(pressed.grab)
		if pressed.get("anyHand", false): e.anyHand = 1
	if pressed.get("bat") != null: e.bat = pressed.bat
	if not e.is_empty(): pub("act", { cid = cid, e = e })
	var t := Time.get_ticks_msec()
	if t - in_t < 66: return
	in_t = t
	var m := { cid = cid, p = [r2(me.x), r2(me.y), r2(me.z)], yw = r2(me.yaw), m = int(me.moving), s = int(me.shield), tp = me.tp, ps = me.post, ly = me.layer, ob = int(me.onBars), rn = int(me.running), cl = r2(me.cling.lip) if me.cling != null else null, cd = me.cling.d if me.cling != null else 0, sn = int(me.sneak) }
	if inp.get("hands"): m.h = inp.hands.map(func(h): return [r2(h.x), r2(h.y), r2(h.z)])
	if inp.get("tips"): m.k = inp.tips.map(func(h): return [r2(h.x), r2(h.y), r2(h.z)])
	pub("in", m)
