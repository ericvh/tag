class_name Voice
extends Node
## Voice between everyone in a room, peer to peer. The handshakes are the web game's (site/voice.js)
## and travel over the relay the same way. Godot's WebRTC carries data channels and no audio
## tracks, so the sound itself goes over a data channel, both sides of which are agreed beforehand:
## number 1, called "voice", unordered, no resending. Opening it, a headset says so with the text
## {"voice":"mulaw16"}; a browser that hears that sends its microphone the same way. Each packet is
## two bytes of sequence number and 20 ms of 16 kHz mono sound, one mu-law byte a sample.

signal changed

const RATE := 16000
const CHUNK := 320
const BUFFER := 0.4                          # seconds of sound a speaker's buffer can hold
const LEAD := 0.06                           # and how much to hold back, so that late packets are not gaps
const LATE := 0.25                           # more than this waiting and it is thrown away to catch up
const DEFAULT_ICE := [{ urls = ["stun:stun.l.google.com:19302"] }]

var my_cid := ""
var send := Callable()                       # send.call(to_cid, message) delivers a handshake message
var ice: Array = DEFAULT_ICE
var on := false
var muted := false
var peers := {}                              # cid -> { pc, dc, out, play, state, queued, remote, hello, got }
var level := 0.0                             # how loud I am, for a meter
var fake_mic := false                        # for tests: a tone in place of the microphone
var _pcm := PackedFloat32Array()             # my microphone at 16 kHz, waiting to fill a packet
var _phase := 0.0
var _hold := 0.0
var _held := 0
var _seq := 0
var _tone_t := 0.0
static var _up: PackedVector2Array           # mu-law byte -> a stereo frame

## Is the WebRTC extension in this build? (native/tools/get-addons.sh fetches it.)
static func available() -> bool:
	return ClassDB.class_exists("WebRTCLibPeerConnection")

static func encode(v: float) -> int:
	var s := int(clampf(v, -1.0, 1.0) * 32635.0)
	var sign_ := 0
	if s < 0:
		sign_ = 0x80; s = -s
	s += 132
	var e := 7
	var mask := 0x4000
	while e > 0 and not (s & mask):
		e -= 1; mask >>= 1
	return ~(sign_ | (e << 4) | ((s >> (e + 3)) & 15)) & 0xFF

static func decode(b: int) -> float:
	b = ~b & 0xFF
	var s := ((((b & 15) << 3) + 132) << ((b >> 4) & 7)) - 132
	return (-s if b & 0x80 else s) / 32768.0

func _ready() -> void:
	if _up.is_empty():
		for i in 256: _up.append(Vector2.ONE * decode(i))

## Turns the microphone on. "" when it worked, "asking" while the headset asks the wearer, or what went wrong.
func enable() -> String:
	if on: return ""
	if not available(): return "This build has no voice in it."
	if OS.get_name() == "Android" and not OS.get_granted_permissions().has("android.permission.RECORD_AUDIO"):
		OS.request_permission("android.permission.RECORD_AUDIO")
		return "asking"
	if not fake_mic:
		var err := AudioServer.set_input_device_active(true)
		if err != OK: return "The microphone would not start."
	on = true; changed.emit()
	return ""

func _peer(cid: String) -> Dictionary:
	if peers.has(cid): return peers[cid]
	var pc := WebRTCPeerConnection.new()
	pc.initialize({ iceServers = ice })
	var p := { pc = pc, dc = null, out = null, play = null, state = "new", queued = [], remote = false, hello = false, got = 0, sent = 0 }
	peers[cid] = p
	pc.session_description_created.connect(func(type: String, sdp: String) -> void:
		pc.set_local_description(type, sdp)
		send.call(cid, { t = type, sdp = sdp }))
	pc.ice_candidate_created.connect(func(mid: String, index: int, line: String) -> void:
		send.call(cid, { t = "ice", c = { candidate = line, sdpMid = mid, sdpMLineIndex = index } }))
	p.dc = pc.create_data_channel("voice", { negotiated = true, id = 1, ordered = false, maxRetransmits = 0 })
	var s := AudioStreamGenerator.new()
	s.mix_rate = RATE; s.buffer_length = BUFFER
	var a := AudioStreamPlayer3D.new()
	a.stream = s; a.unit_size = 2.5; a.max_distance = 60.0; a.volume_db = 4.0; a.attenuation_filter_cutoff_hz = 20500.0
	add_child(a)
	a.play()
	p.out = a; p.play = a.get_stream_playback()
	return p

## Both sides learn about each other at about the same time; the one with the smaller id makes the call.
func meet(cid: String) -> void:
	if not on or cid == my_cid or peers.has(cid) or not (my_cid < cid): return
	_peer(cid).pc.create_offer()

func signal_from(from: String, m: Dictionary) -> void:
	if not on: return
	match m.get("t"):
		"offer":
			if not (m.get("sdp") is String): return
			if peers.has(from): drop(from)
			elif peers.size() >= 13: return
			var p := _peer(from)
			p.pc.set_remote_description("offer", m.sdp)          # the answer comes back as a signal
			_remote_in(p)
		"answer":
			if peers.has(from) and m.get("sdp") is String and not peers[from].remote:
				peers[from].pc.set_remote_description("answer", m.sdp); _remote_in(peers[from])
		"ice":
			var c = m.get("c")
			if not peers.has(from) or not (c is Dictionary and c.get("candidate") is String): return
			if peers[from].remote: _add_ice(peers[from], c)
			elif peers[from].queued.size() < 64: peers[from].queued.append(c)

func _remote_in(p: Dictionary) -> void:
	p.remote = true
	for c in p.queued: _add_ice(p, c)
	p.queued.clear()

func _add_ice(p: Dictionary, c: Dictionary) -> void:
	if c.candidate == "": return                                # "that was the last one"
	p.pc.add_ice_candidate(str(c.get("sdpMid", "0")), int(c.get("sdpMLineIndex", 0)) if c.get("sdpMLineIndex") != null else 0, c.candidate)

func drop(cid: String) -> void:
	var p = peers.get(cid)
	if p == null: return
	peers.erase(cid)
	p.pc.close(); p.out.queue_free()
	changed.emit()

## Where to hear this person from.
func place(cid: String, at: Vector3) -> void:
	if peers.has(cid): peers[cid].out.global_position = at

func set_muted(m: bool) -> void:
	muted = m; changed.emit()

func connected() -> int:
	return peers.values().filter(func(p): return p.state == "connected").size()

func close() -> void:
	for cid in peers.keys(): drop(cid)
	if on and not fake_mic: AudioServer.set_input_device_active(false)
	on = false; _pcm.clear()

func _process(dt: float) -> void:
	if not on: return
	for cid in peers.keys():
		var p: Dictionary = peers[cid]
		p.pc.poll()
		if not peers.has(cid): continue
		var cs: int = p.pc.get_connection_state()
		var open: bool = p.dc != null and p.dc.get_ready_state() == WebRTCDataChannel.STATE_OPEN
		var st := "connected" if open else ("failed" if (cs == WebRTCPeerConnection.STATE_FAILED or cs == WebRTCPeerConnection.STATE_CLOSED) else "connecting")
		if st == "failed":
			drop(cid); continue
		if st != p.state:
			p.state = st; changed.emit()
		if not open: continue
		if not p.hello:
			p.hello = true
			p.dc.set_write_mode(WebRTCDataChannel.WRITE_MODE_TEXT)
			p.dc.put_packet('{"voice":"mulaw16"}'.to_utf8_buffer())
			p.dc.set_write_mode(WebRTCDataChannel.WRITE_MODE_BINARY)
		while p.dc.get_available_packet_count() > 0:
			var b: PackedByteArray = p.dc.get_packet()
			if not p.dc.was_string_packet(): _hear(p, b)
	_listen(dt)
	while _pcm.size() >= CHUNK:
		var pack := PackedByteArray()
		pack.resize(CHUNK + 2)
		pack.encode_u16(0, _seq & 0xFFFF); _seq += 1
		var loud := 0.0
		for i in CHUNK:
			pack[i + 2] = encode(_pcm[i]); loud = maxf(loud, absf(_pcm[i]))
		_pcm = _pcm.slice(CHUNK)
		level = maxf(loud, level * 0.85)
		if muted: continue
		for p in peers.values():
			if p.hello and p.dc.get_buffered_amount() < 16000:
				p.dc.put_packet(pack); p.sent += 1

func _hear(p: Dictionary, b: PackedByteArray) -> void:
	if b.size() < 3 or b.size() > 2000: return
	p.got += 1
	var play: AudioStreamGeneratorPlayback = p.play
	var cap := nearest_po2(int(BUFFER * RATE)) - 1
	var waiting := cap - play.get_frames_available()
	if waiting > LATE * RATE: return
	var out := PackedVector2Array()
	if waiting < 32: out.resize(int(LEAD * RATE))               # it had run dry: start again a little behind
	for i in range(2, b.size()): out.append(_up[b[i]])
	p.peak = 0.0
	for i in range(2, b.size(), 4): p.peak = maxf(p.peak, absf(_up[b[i]].x))
	if play.can_push_buffer(out.size()): play.push_buffer(out)

## Whatever the microphone has heard since last time, averaged down to 16 kHz.
func _listen(dt: float) -> void:
	if fake_mic:
		_tone_t += dt * RATE
		while _tone_t >= 1:
			_tone_t -= 1; _phase += TAU * 440.0 / RATE; _pcm.append(sin(_phase) * 0.4)
		return
	var n := AudioServer.get_input_frames_available()
	if n <= 0: return
	var frames := AudioServer.get_input_frames(n)
	var step := RATE / maxf(1.0, AudioServer.get_input_mix_rate())
	for f in frames:
		_hold += (f.x + f.y) * 0.5; _held += 1; _phase += step
		if _phase >= 1.0:
			_phase -= 1.0; _pcm.append(_hold / _held); _hold = 0.0; _held = 0
