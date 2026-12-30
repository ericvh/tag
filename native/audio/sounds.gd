class_name Sounds
extends Node3D
## Every sound that is not a voice, worked out from arithmetic, the same recipes as `audio` in site/main.js.
## They are made on another thread when the game starts (a second or two on a headset) and played from pools
## of players placed in the world. A sound asked for before it is ready is simply not heard.

const RATE := 22050

var bank := {}
var _pool: Array[AudioStreamPlayer3D] = []
var _feet: Array[AudioStreamPlayer3D] = []
var _beds: Array[AudioStreamPlayer3D] = []
var _task := -1
var _made := {}
var _step_t := {}

func _ready() -> void:
	for i in 10: _pool.append(_player())
	for i in 6: _feet.append(_player())
	for i in 4: _beds.append(_player())
	_task = WorkerThreadPool.add_task(_make_all, false, "sounds")

func _player() -> AudioStreamPlayer3D:
	var p := AudioStreamPlayer3D.new()
	p.unit_size = 3.0; p.max_distance = 70.0; p.attenuation_filter_cutoff_hz = 20500.0
	add_child(p)
	return p

func _process(_dt: float) -> void:
	if _task >= 0 and WorkerThreadPool.is_task_completed(_task):
		WorkerThreadPool.wait_for_task_completion(_task); _task = -1
		bank = _made

func _exit_tree() -> void:
	if _task >= 0: WorkerThreadPool.wait_for_task_completion(_task)

func _from(pool: Array[AudioStreamPlayer3D], name: String, at: Vector3, db: float, pitch := 1.0) -> AudioStreamPlayer3D:
	if not bank.has(name): return null
	for p in pool:
		if p.playing: continue
		p.stream = bank[name]; p.global_position = at; p.volume_db = db; p.pitch_scale = pitch
		p.play()
		return p
	return null

func play(name: String, at: Vector3, vol := 1.0, pitch := 1.0) -> void:
	_from(_pool, name, at, linear_to_db(maxf(0.001, vol)), pitch)

## A line somebody recorded, from where they stand.
func clip(w: AudioStream, at: Vector3, db := 0.0, pitch := 1.0) -> void:
	for p in _pool:
		if p.playing: continue
		p.stream = w; p.global_position = at; p.volume_db = db; p.pitch_scale = pitch
		p.play()
		return

func playing(w: AudioStream) -> bool:
	return _pool.any(func(p): return p.stream == w)

## Footsteps on the boards for everyone near enough to be heard, so you can tell who is running.
func footsteps(g: Dictionary, me: Sim.Agent) -> void:
	for a: Sim.Agent in g.agents:
		if not a.moving or not a.grounded or a.ghost or a.post == 2: continue
		if g.t - _step_t.get(a.id, -1.0) <= (0.24 if a.running else (0.62 if a.sneak else (0.5 if a.post == 1 else 0.34))): continue
		_step_t[a.id] = g.t
		if Sim.hyp(a.x - me.x, a.z - me.z) >= 13: continue
		var loud := 0.1 if a.sneak else (1.3 if a.running else (0.5 if a.post == 1 else 1.0))
		_from(_feet, "step%d" % (randi() % 3), Vector3(a.x, a.y, a.z), linear_to_db((0.35 if a == me else 0.9) * loud), randf_range(0.9, 1.1))

func new_game() -> void: _step_t.clear()

## The bed of sound under a line `secs` long: "dread" under a vampire's, "panic" under a human's, "breath" under a ghost's.
func bed(kind: String, at: Vector3, secs: float, vol: float) -> void:
	var db := linear_to_db(maxf(0.05, vol))
	if kind == "dread": _fade(_from(_beds, "dread", at, db), secs, 0.9)
	else:
		_from(_beds, "gasp", at, db)
		if kind == "panic": _fade(_from(_beds, "heart", at, db), secs + 0.5, 0.25)
		get_tree().create_timer(secs + 0.1).timeout.connect(func() -> void: _from(_beds, "sigh", at, db))

func _fade(p: AudioStreamPlayer3D, after: float, over: float) -> void:
	if p == null: return
	var tw := p.create_tween()
	tw.tween_interval(after); tw.tween_property(p, "volume_db", -60.0, over); tw.tween_callback(p.stop)

# =============================== making them ===============================

## A two-pole filter whose setting may move as it goes (Robert Bristow-Johnson's formulas, as browsers use).
class Biquad:
	var b0 := 0.0
	var b1 := 0.0
	var b2 := 0.0
	var a1 := 0.0
	var a2 := 0.0
	var x1 := 0.0
	var x2 := 0.0
	var y1 := 0.0
	var y2 := 0.0
	func low(f: float, q_db: float) -> Biquad:
		var w := TAU * f / RATE
		var al := sin(w) / (2.0 * pow(10.0, q_db / 20.0))
		var a0 := 1.0 + al
		b1 = (1.0 - cos(w)) / a0; b0 = b1 / 2; b2 = b0; a1 = -2.0 * cos(w) / a0; a2 = (1.0 - al) / a0
		return self
	func band(f: float, q: float) -> Biquad:
		var w := TAU * f / RATE
		var al := sin(w) / (2.0 * q)
		var a0 := 1.0 + al
		b0 = al / a0; b1 = 0.0; b2 = -b0; a1 = -2.0 * cos(w) / a0; a2 = (1.0 - al) / a0
		return self
	func run(x: float) -> float:
		var y := b0 * x + b1 * x1 + b2 * x2 - a1 * y1 - a2 * y2
		x2 = x1; x1 = x; y2 = y1; y1 = y
		return y

static func _wav(s: PackedFloat32Array, peak := 0.0) -> AudioStreamWAV:
	var k := 1.0
	if peak > 0:
		var top := 0.0001
		for v in s: top = maxf(top, absf(v))
		k = peak / top
	var data := PackedByteArray()
	data.resize(s.size() * 2)
	for i in s.size(): data.encode_s16(i * 2, int(clampf(s[i] * k, -1.0, 1.0) * 32000))
	var w := AudioStreamWAV.new()
	w.format = AudioStreamWAV.FORMAT_16_BITS; w.mix_rate = RATE; w.data = data
	return w

static func _tone(dur: float, fn: Callable) -> AudioStreamWAV:
	var s := PackedFloat32Array()
	s.resize(int(dur * RATE))
	for i in s.size(): s[i] = fn.call(float(i) / RATE)
	return _wav(s)

static func _saw(p: float) -> float: return 2.0 * (p - floorf(p + 0.5))
static func _tri(p: float) -> float: return 1.0 - 4.0 * absf(p - floorf(p + 0.5))
## An exponential slide from a to b over 0..1, as a browser's gain and pitch ramps go.
static func _ramp(a: float, b: float, u: float) -> float: return a * pow(b / a, clampf(u, 0.0, 1.0))
static func _env(t: float, dur: float) -> float:          # quick up, long fall
	var up := minf(0.05, dur / 4)
	return _ramp(0.0001, 1.0, t / up) if t < up else _ramp(1.0, 0.0001, (t - up) / (dur - up))

static func _noise_burst(dur: float, freq: float, vol: float) -> PackedFloat32Array:
	var s := PackedFloat32Array()
	s.resize(int(dur * RATE))
	var f := Biquad.new().low(freq, 1.0)
	for i in s.size(): s[i] = f.run((randf() * 2 - 1) * pow(1.0 - float(i) / s.size(), 2)) * vol
	return s

func _make_all() -> void:
	var m := {}
	for i in 3: m["step%d" % i] = _wav(_noise_burst(0.07, 320.0, 1.0), 0.75)
	m.blip = _tone(0.14, func(t: float) -> float: return _tri(t * 700.0) * _env(t, 0.14) * 0.4)
	m.buzz = _tone(0.5, func(t: float) -> float: return signf(sin(t * TAU * _ramp(320, 170, t / 0.5))) * _env(t, 0.5) * 0.25)
	m.chime = _tone(1.4, func(t: float) -> float:
		return sin(t * TAU * 880) * _env(t, 1.2) * 0.35 * float(t < 1.2) + (sin(t * TAU * 1320) * _env(t - 0.06, 1.0) * 0.25 if (t > 0.06 and t < 1.06) else 0.0) + _tri(t * 660) * _env(t, 1.4) * 0.2)
	m.gameon = _tone(0.55, func(t: float) -> float: return (_tri(t * 392) * _env(t, 0.2) * 0.4 if t < 0.2 else 0.0) + (_tri(t * 587) * _env(t - 0.18, 0.35) * 0.4 if (t > 0.18 and t < 0.53) else 0.0))
	var th := _noise_burst(0.2, 500.0, 1.2)
	var ph := 0.0
	for i in th.size():
		var t := float(i) / RATE
		ph += _ramp(140, 60, t / 0.18) / RATE
		if t < 0.18: th[i] += sin(ph * TAU) * _env(t, 0.18) * 0.8
	m.thunk = _wav(th, 0.9)
	m.whoosh = _wav(_noise_burst(0.5, 1800.0, 1.4), 0.6)
	for reply in 2:
		var f: float = 520.0 if reply else 400.0
		var p := [0.0]
		m["shout%d" % reply] = _tone(1.2, func(t: float) -> float:
			var fr := 0.0
			var e := 0.0
			if t < 0.28: fr = _ramp(f, f * 1.5, t / 0.28); e = _env(t, 0.29)
			elif t < 0.71: fr = _ramp(f * 1.5, f * 1.2, (t - 0.26) / 0.45); e = _env(t - 0.26, 0.45)
			elif not reply and t < 1.2: fr = _ramp(f * 1.25, f * 1.9, (t - 0.7) / 0.5); e = _env(t - 0.7, 0.5)
			p[0] += fr / RATE
			return _saw(p[0]) * e * 0.4)
	_made = m.duplicate()
	m.howl = _howl(); m.dread = _dread(); m.heart = _heart()
	m.gasp = _breath(0.24, 600, 2600, false); m.sigh = _breath(0.5, 2000, 900, true)
	_made = m

func _howl() -> AudioStreamWAV:
	var dur := 3.6
	var pts := [[0.0, 175.0], [0.5, 330.0], [0.95, 425.0], [1.5, 440.0], [2.1, 452.0], [2.7, 380.0], [3.2, 270.0], [dur, 205.0]]
	var s := PackedFloat32Array()
	s.resize(int(dur * RATE))
	var lp := Biquad.new()
	var oo := Biquad.new().band(520.0, 2.5)
	var br := Biquad.new().band(800.0, 1.2)
	var p := 0.0
	var k := 1
	for i in s.size():
		var t := float(i) / RATE
		while k < pts.size() - 1 and t > pts[k][0]: k += 1
		var f := lerpf(pts[k - 1][1], pts[k][1], (t - pts[k - 1][0]) / (pts[k][0] - pts[k - 1][0]))
		f += sin(t * TAU * 4.6) * 5.0 * clampf(t - 1.0, 0, 1)
		p += f / RATE
		if i % 64 == 0: lp.low(lerpf(700, 1500, t) if t < 1.0 else lerpf(1500, 900, (t - 1.0) / 2.6), 0.7)
		var v := lp.run(_tri(p) * 0.8 + _saw(p * 1.003) * 0.16 + sin(p * 2 * TAU) * 0.09)
		v += oo.run(v) * 1.2                                    # the "oo" of the throat
		v += br.run(randf() * 2 - 1) * 0.05
		var e := _ramp(0.001, 0.5, t / 0.35) if t < 0.35 else (lerpf(0.5, 1.0, (t - 0.35) / 0.55) if t < 0.9 else (1.0 if t < 2.1 else _ramp(1.0, 0.001, (t - 2.1) / 1.5)))
		s[i] = v * e
	return _wav(s, 0.9)

## Under a vampire's words: a growl so low it beats against itself, a breath of hiss drawn in ahead of the
## line, and two notes a semitone apart that sag. Held for five seconds; the player fades it when the line ends.
func _dread() -> AudioStreamWAV:
	var dur := 5.0
	var s := PackedFloat32Array()
	s.resize(int(dur * RATE))
	var lp := Biquad.new()
	var bp := Biquad.new()
	var p := 0.0
	for i in s.size():
		var t := float(i) / RATE
		p += pow(0.94, t / dur) / RATE                          # everything sags a little
		if i % 32 == 0:
			lp.low(230.0 + 70.0 * sin(t * TAU * 5.2), 5.0); bp.band(_ramp(5200, 2400, t / 0.55), 1.4)
		var v := lp.run(_saw(p * 46.2) * 0.9 + _saw(p * 48.9) * 0.9 + sin(p * 65.4 * TAU) * 0.7 + _tri(p * 92.5) * 0.35) * 0.27 * _ramp(0.001, 1.0, t / 0.3)
		var hiss := _ramp(0.0001, 0.16, t / 0.42) if t < 0.42 else (_ramp(0.16, 0.02, (t - 0.42) / 0.33) if t < 0.75 else _ramp(0.02, 0.0001, (t - 0.75) / (dur - 0.75)))
		v += bp.run(randf() * 2 - 1) * hiss
		var q := p * (1.0 - 0.03 * t / dur)
		v += (sin(q * 311.1 * TAU) + sin(q * 329.6 * TAU)) * 0.05 * (_ramp(0.0001, 1.0, t / 0.5) if t < 0.5 else _ramp(1.0, 0.05, (t - 0.5) / (dur - 0.5)))
		s[i] = v
	return _wav(s, 0.85)

## A heart going far too fast.
func _heart() -> AudioStreamWAV:
	var s := PackedFloat32Array()
	s.resize(int(5.0 * RATE))
	var b := 0.12
	while b < 4.7:
		for beat in [[0.0, 72.0, 44.0, 0.1, 0.6], [0.13, 62.0, 40.0, 0.09, 0.4]]:
			var at := int((b + beat[0]) * RATE)
			var p := 0.0
			for i in int(beat[3] * RATE):
				var u: float = float(i) / RATE / beat[3]
				p += _ramp(beat[1], beat[2], u) / RATE
				s[at + i] += sin(p * TAU) * _env(u * beat[3], beat[3]) * beat[4]
		b += 0.35
	return _wav(s, 0.9)

func _breath(dur: float, f0: float, f1: float, shaky: bool) -> AudioStreamWAV:
	var s := PackedFloat32Array()
	s.resize(int(dur * RATE))
	var bp := Biquad.new()
	for i in s.size():
		var u := float(i) / s.size()
		if i % 32 == 0: bp.band(_ramp(f0, f1, u), 1.1)
		var e := _ramp(0.001, 1.0, u / 0.6) if u < 0.6 else _ramp(1.0, 0.001, (u - 0.6) / 0.4)
		if shaky: e *= 1.0 + 0.6 * sin(float(i) / RATE * TAU * 13.0)
		s[i] = bp.run(randf() * 2 - 1) * e
	return _wav(s, 0.3 if shaky else 0.6)
