class_name Meter
extends RefCounted
## How hard the headset is working: frame time, what the rules cost, and draw calls. Switched on from the Comfort
## page or with `-- --meter`, it stands at the top of the left wrist and is printed every five seconds, which on a
## headset reads with:  adb logcat -s godot | grep perf:

var on := false
var line := ""
var _frames := 0
var _spent := 0.0
var _worst := 0.0
var _rules := 0
var _rules_worst := 0
var _steps := 0
var _clock := 0.0
var _said := 0.0
var _began := 0

func begin() -> void: _began = Time.get_ticks_usec()

func ended(steps: int) -> void:
	var t := Time.get_ticks_usec() - _began
	_rules += t; _rules_worst = maxi(_rules_worst, t); _steps += steps

func frame(dt: float, players: int, seen: int) -> void:
	_frames += 1; _spent += dt; _worst = maxf(_worst, dt); _clock += dt; _said += dt
	if _clock < 1.0: return
	line = "%d fps, worst %.1f ms · rules %.1f ms a frame, worst %.1f · %d draws · %d of %d players drawn" % [roundi(_frames / _spent), _worst * 1000,
		_rules / 1000.0 / _frames, _rules_worst / 1000.0, Performance.get_monitor(Performance.RENDER_TOTAL_DRAW_CALLS_IN_FRAME), seen, players]
	if _said >= 5.0:
		_said = 0.0; print("perf: ", line)
	_frames = 0; _spent = 0.0; _worst = 0.0; _rules = 0; _rules_worst = 0; _steps = 0; _clock = 0.0
