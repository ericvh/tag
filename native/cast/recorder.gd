class_name Recorder
extends Node
## Records a line from the microphone. start() begins; finished gives the sound, trimmed to the words and
## evened out in loudness as the web game does it, or null with a reason. It stops by itself after six seconds.

signal finished(clip: AudioStreamWAV, why: String)

const LONGEST := 6.0
var on := false
var level := 0.0
var _heard := PackedFloat32Array()
var _rate := 44100.0
var _t := 0.0
var _asked := false

func _ready() -> void:
	get_tree().on_request_permissions_result.connect(func(permission: String, granted: bool) -> void:
		if _asked and permission.contains("RECORD_AUDIO"):
			_asked = false
			finished.emit(null, "Now press Record again and say the line." if granted else "The microphone was not allowed. It can be turned on in the headset's settings, under this app's permissions."))

func start() -> String:
	if on: return ""
	if OS.get_name() == "Android" and not OS.get_granted_permissions().has("android.permission.RECORD_AUDIO"):
		_asked = true
		OS.request_permission("android.permission.RECORD_AUDIO")
		return "Allow the microphone, then press Record again."
	if AudioServer.set_input_device_active(true) != OK: return "No microphone could be started."
	var n := AudioServer.get_input_frames_available()
	if n > 0: AudioServer.get_input_frames(n)                         # whatever was waiting from before
	_rate = maxf(8000.0, AudioServer.get_input_mix_rate())
	_heard.clear(); _t = 0.0; level = 0.0; on = true
	return ""

func stop() -> void:
	if not on: return
	_listen()
	on = false
	AudioServer.set_input_device_active(false)
	var w := make(_heard, _rate)
	_heard.clear()
	finished.emit(w, "" if w != null else "That recording sounds empty. Try again, closer to the microphone.")

func cancel() -> void:
	if not on: return
	on = false; _heard.clear()
	AudioServer.set_input_device_active(false)

func _process(dt: float) -> void:
	if not on: return
	_listen()
	_t += dt
	if _t >= LONGEST: stop()

func _listen() -> void:
	var n := AudioServer.get_input_frames_available()
	if n <= 0: return
	var peak := 0.0
	for f in AudioServer.get_input_frames(n):
		var v := (f.x + f.y) * 0.5
		_heard.append(v); peak = maxf(peak, absf(v))
	level = maxf(peak, level * 0.8)

## Trims the silent ends, lifts a quiet voice (four times at most) and packs it as 16-bit mono. Null if there is nothing in it.
static func make(d: PackedFloat32Array, rate: float) -> AudioStreamWAV:
	var a := 0
	var b := d.size() - 1
	while a < b and absf(d[a]) < 0.02: a += 1
	while b > a and absf(d[b]) < 0.02: b -= 1
	if b - a < rate * 0.05: return null
	var peak := 0.0
	for i in range(a, b + 1): peak = maxf(peak, absf(d[i]))
	var gain := minf(4.0, 0.8 / maxf(0.05, peak))
	a = maxi(0, a - int(rate * 0.04)); b = mini(d.size() - 1, b + int(rate * 0.1))
	var data := PackedByteArray()
	data.resize((b - a + 1) * 2)
	for i in range(a, b + 1): data.encode_s16((i - a) * 2, int(clampf(d[i] * gain, -1.0, 1.0) * 32000))
	var w := AudioStreamWAV.new()
	w.format = AudioStreamWAV.FORMAT_16_BITS; w.mix_rate = int(rate); w.data = data
	return w
