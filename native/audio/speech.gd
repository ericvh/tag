class_name Speech
extends Node
## Lines spoken by the device's own text-to-speech, acted as far as that allows, after `speech` in site/main.js.
## A vampire lets each word drop, with a pause before the last; a human blurts the first word and gets faster and
## higher; each has a bed of sound under them (audio/sounds.gd), placed where they stand. One line at a time, with
## a short queue, and a line that has waited too long is dropped.

const STYLES := {
	# pitch and rate go from the first piece to the last; gap is the pause between pieces, in seconds
	price = { pitch = [0.32, 0.12], rate = [0.74, 0.62], gap = 0.52, bed = "dread" },
	vamp = { pitch = [0.28, 0.05], rate = [0.8, 0.6], gap = 0.38, bed = "dread" },
	human = { pitch = [1.65, 1.95], rate = [1.55, 1.35], gap = 0.06, bed = "panic" },
	ghost = { pitch = [1.8, 1.45], rate = [1.2, 0.8], gap = 0.22, bed = "breath" },
	hero = { pitch = [0.95, 0.95], rate = [0.95, 0.95], gap = 0.0, bed = "" },
	scream = { pitch = [1.7, 1.7], rate = [1.3, 1.3], gap = 0.0, bed = "" },
	plain = { pitch = [], rate = [1.15, 1.15], gap = 0.0, bed = "" },
}
const CUTS := {
	"The game, is afoot!": ["The game", "is afoot."],
	"Throw it.": ["Throw", "it."], "Bat!": ["Bat."], "Snatch!": ["Snatch."],
	"Flee, evil hellspawn!": ["Flee!", "Flee, evil hellspawn!"], "I was human!": ["No. No!", "I was human!"],
	"Stake up!": ["Stake!", "Stake up!"], "Cross up!": ["Cross!", "Cross up!"], "Touch this.": ["Touch this!", "Touch it!"],
}

var sounds: Sounds
var voices: PackedStringArray = []
var on := true
var _q: Array = []
var _busy := false
var _line := {}
var _part := 0
var _parts: Array = []
var _guard := 0.0
var _id := 1
var _wait := -1.0                 # until the next piece is said

func _ready() -> void:
	if not DisplayServer.has_feature(DisplayServer.FEATURE_TEXT_TO_SPEECH): return
	voices = DisplayServer.tts_get_voices_for_language("en")
	DisplayServer.tts_set_utterance_callback(DisplayServer.TTS_UTTERANCE_ENDED, func(id: int) -> void: _ended.call_deferred(id))
	DisplayServer.tts_set_utterance_callback(DisplayServer.TTS_UTTERANCE_CANCELED, func(id: int) -> void: _ended.call_deferred(id))

func ready_to_speak() -> bool: return on and voices.size() > 0

static func cut(text: String, style: String) -> Array:
	if CUTS.has(text): return CUTS[text]
	var words := text.split(" ", false)
	if words.is_empty(): return [text]
	var last := words[words.size() - 1].replace("!", ".")
	if style == "vamp": return [" ".join(words.slice(0, -1)), last] if words.size() > 1 else [last]
	if style == "human" and words.size() > 1: return [words[0].rstrip(".,!") + "!", (text.left(-1) + "!") if text.ends_with(".") else text]
	return [text]

## True if the line will be heard (now or shortly), so that the caller can leave out its stand-in sound.
## who: the speaker's number, for a voice of their own. at: where they are, or null for at your ear.
func say(text: String, style: String, who: int, vol: float, at, prio := 1, bare := false) -> bool:
	if not ready_to_speak(): return false
	var l := { text = text, style = style, who = who, vol = vol, at = at, prio = prio, bare = bare, born = Time.get_ticks_msec() }
	if _busy:
		if prio == 0: _q = _q.filter(func(x): return x.prio > 0)          # only the newest count number waits
		if _q.size() >= 2:
			var low := -1
			for i in _q.size():
				if _q[i].prio < prio and low < 0: low = i
			if low < 0: return true
			_q.remove_at(low)
		_q.append(l)
		return true
	_speak(l)
	return true

func _speak(l: Dictionary) -> void:
	_busy = true; _line = l; _part = 0; _parts = cut(l.text, l.style); _guard = 9.0; _wait = -1.0
	var P: Dictionary = STYLES.get(l.style, STYLES.plain)
	if P.bed != "" and not l.bare and sounds != null:
		var secs: float = (_parts.size() - 1) * P.gap
		for i in _parts.size(): secs += (0.25 + _parts[i].length() * 0.07) / _mix(P.rate, i)
		var here = l.at if l.at != null else get_viewport().get_camera_3d().global_position
		sounds.bed(P.bed, here, secs, l.vol * (0.8 if l.style == "price" else 1.0))
	_say_part()

func _mix(r: Array, i: int) -> float: return lerpf(r[0], r[1], (float(i) / (_parts.size() - 1)) if _parts.size() > 1 else 1.0)

func _say_part() -> void:
	var l := _line
	var P: Dictionary = STYLES.get(l.style, STYLES.plain)
	var lean: float = ((l.who * 37) % 7) / 6.0         # each speaker leans their own way, so two vampires do not sound like one
	var pitch: float = 0.8 + ((l.who * 37) % 60) / 100.0
	if P.pitch.size(): pitch = _mix(P.pitch, _part) + (lean * 0.14 if l.style == "vamp" else ((lean - 0.5) * 0.3 if l.style == "human" else 0.0))
	var rate: float = _mix(P.rate, _part) * ((0.94 + lean * 0.12) if l.style == "human" else 1.0)
	var voice := voices[0] if l.style == "price" else voices[(l.who * 7 + 3) % voices.size()]
	_id += 1
	DisplayServer.tts_speak(_parts[_part], voice, int(clampf(l.vol, 0.15, 1.0) * 100), clampf(pitch, 0.05, 2.0), clampf(rate, 0.1, 10.0), _id)

func _ended(id: int) -> void:
	if not _busy or id != _id: return
	if _part + 1 < _parts.size():
		_part += 1
		_wait = STYLES.get(_line.style, STYLES.plain).gap
	else: _done()

func _done() -> void:
	_busy = false; _wait = -1.0
	while _q.size():
		var n: Dictionary = _q.pop_front()
		if Time.get_ticks_msec() - n.born < 2500:
			_speak(n); return

func _process(dt: float) -> void:
	if not _busy: return
	if _wait >= 0:
		_wait -= dt
		if _wait < 0: _wait = -1.0; _say_part()
		return
	_guard -= dt
	if _guard < 0: _done()

func stop() -> void:
	_q.clear()
	if _busy: DisplayServer.tts_stop()
	_busy = false; _wait = -1.0
