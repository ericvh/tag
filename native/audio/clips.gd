class_name Clips
extends RefCounted
## The calls of the game and the stock lines, said by a computer voice and shipped with the game (audio/clips,
## made by tools/clips/make.py), for a headset that has no text-to-speech voice. Then the game is never silent:
## what the rules make people say is heard, and only lines someone typed in themselves stay as words over a head.

static var _index := {}
static var _loaded := {}

## The clip that says these words, or null. A count is said low by vampires and brightly by humans.
static func find(text: String, style := "") -> AudioStream:
	if _index.is_empty():
		var d = JSON.parse_string(FileAccess.get_file_as_string("res://audio/clips/index.json"))
		_index = d if d is Dictionary else { "": {} }
	var e = _index.get(text)
	if e == null: return null
	var file: String = e.human if (style == "human" and e.has("human")) else e.file
	if not _loaded.has(file):
		var path := "res://audio/clips/%s.wav" % file
		_loaded[file] = load(path) if ResourceLoader.exists(path) else null
	return _loaded[file]

static func style_of(text: String) -> String:
	return _index.get(text, {}).get("style", "plain")
