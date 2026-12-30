class_name CastKit
extends RefCounted
## People: how they look, what they say, and moving them about as codes. A port of the data half of
## site/cast.js, same names, same limits, so that a cast code works in the web game and here. Whatever
## arrives from a code, a file or another player goes through the clean functions before anything uses it.
## test/cast-parity.mjs compares the two.

const SKIN := [0xc9a183, 0x8a6248, 0xe0b99a, 0x6b4a36, 0xb98a68, 0xd7ad8c, 0x7a5540, 0xeccdb4, 0x54382a]
const HAIRCOL := [0x0d0b0a, 0x1c130d, 0x2a1d14, 0x3d2817, 0x6b4a2a, 0xa98a55, 0xc8c4bc, 0x8a2a20, 0x5a1a1a, 0x1c2a5a, 0x4a1c5a, 0x2a5a3a]
const HAIRCOL_NAMES := ["Black", "Near black", "Dark brown", "Brown", "Light brown", "Blond", "White", "Red", "Dyed crimson", "Dyed blue", "Dyed purple", "Dyed green"]
const HAIR := [["crop", "Short crop"], ["buzz", "Buzz cut"], ["shag", "Shaggy"], ["curly", "Curly"], ["long", "Long and straight"], ["bob", "Bob"], ["pony", "Ponytail"], ["longpony", "Long ponytail"], ["bun", "Bun"], ["braids", "Two braids"], ["mohawk", "Mohawk"], ["bald", "Bald"], ["beanie", "Beanie"], ["hood", "Hood up"], ["widehat", "Giant wide-brimmed hat"]]
const OUTFITS := [["tee", "T-shirt"], ["tank", "Tank top"], ["long", "Long sleeves"], ["hoodie", "Hoodie"], ["jacket", "Jacket"], ["trench", "Trench coat"], ["robe", "Long robe"], ["layers", "Far too many layers"], ["none", "Nothing (censored)"]]
const LEGS := [["jeans", "Jeans"], ["shorts", "Shorts"], ["skirt", "Skirt and tights"], ["checker", "Checkered trousers"], ["glitter", "Glitter trousers"]]
const CREATURES := [["none", "A person"], ["bear", "A bear"], ["bunny", "A stuffed bunny"]]
const FUR := [0x5a3a22, 0x3a2616, 0x17171a, 0xa87838, 0xdad6cc, 0x77787e, 0x6a2fa0, 0xd978a8, 0x2f5fa8, 0x3f8a52]
const FUR_NAMES := ["Brown", "Dark brown", "Black", "Honey", "White", "Grey", "Purple", "Pink", "Blue", "Green"]
const BEARDS := [["none", "None"], ["full", "Full beard"], ["chin", "Long thin chin beard"]]
const EMBLEMS := [["moon", "Crescent moon"], ["bat", "Bat"], ["skull", "Skull"], ["bolt", "Lightning bolt"], ["star", "Star"], ["web", "Spider web"], ["coffin", "Coffin"], ["eye", "Eye"], ["stake", "Crossed stakes"], ["flame", "Flame"]]
const HEIGHT := [140, 205]
const WEIGHT := [38, 140]
## What the web game lets you set by hand about its realistic people. The figures here don't show any of
## it; it is kept and cleaned so that a cast that passes through this app comes back whole.
const FINE_NUMBERS := { age = [18, 85], muscle = [0, 100], shoulders = [-100, 100], chest = [-100, 100], bust = [0, 100], waist = [-100, 100], hips = [-100, 100], belly = [0, 100], seat = [-100, 100], neck = [-100, 100], african = [0, 100], asian = [0, 100], european = [0, 100], lipK = [0, 100], length = [55, 160], volume = [80, 130], beard = [0, 100] }
const FINE_COLOURS := ["hairColor", "lip", "shoeColor"]
const FINE_NAMES := ["tone", "eyes", "brows", "hair"]
const NOT_FACE := ["toString", "toLocaleString", "valueOf", "constructor", "hasOwnProperty", "isPrototypeOf", "propertyIsEnumerable"]      # names JavaScript already gives every object, which the web game refuses
const MAX_VARIANTS := 3
const MAX_LINE := 90
const GROUP_SIZE := 14
const MAX_GROUPS := 8

static var _lines := []          # the line table, from data/cast.json
static var _teams := []

static func _load() -> void:
	if _lines.size(): return
	var d: Dictionary = JSON.parse_string(FileAccess.get_file_as_string("res://data/cast.json"))
	_lines = d.lines; _teams = d.teams

## Every moment that has a line: { key, when, text, style, fixed?, optional? }
static func lines() -> Array:
	_load(); return _lines

static func line(key: String) -> Dictionary:
	for l in lines():
		if l.key == key: return l
	return {}

static func teams() -> Array:
	_load(); return _teams

# ---- cleaning ----

static func _int(v) -> int:
	if v is int or v is bool: return int(v)
	if v is String and v.strip_edges().is_valid_float(): v = v.strip_edges().to_float()
	return int(v) if v is float and is_finite(v) else 0

static func _num(v, dflt: float) -> float:       # JavaScript's  +v || dflt
	var n := 0.0
	if v is int or v is float or v is bool: n = float(v)
	elif v is String and v.strip_edges().is_valid_float(): n = v.strip_edges().to_float()
	return n if (n != 0.0 and not is_nan(n)) else dflt

static func _truthy(v) -> bool:
	if v == null: return false
	if v is Array or v is Dictionary: return true
	if v is bool: return v
	return v != "" if v is String else v != 0

static func _str(v) -> String:
	if v == null or (v is bool and not v): return ""
	if v is Dictionary: return "[object Object]"                          # what JavaScript makes of it
	if v is Array: return ",".join(v.map(_str))
	if v is float and v == floorf(v) and absf(v) < 1e15: return str(int(v)) if v != 0 else ""
	return str(v)

static func _pick(list: Array, v, dflt: String) -> String:
	if v is String:
		for o in list:
			if o[0] == v: return v
	return dflt

## Control characters and the given marks become spaces.
static func _plain(s: String, marks: String) -> String:
	var out := ""
	for ch in s: out += " " if (ch.unicode_at(0) < 32 or marks.contains(ch)) else ch
	return out

static func _one_space(s: String) -> String:
	var out := ""
	for ch in s:
		var sp := ch == " " or ch == "\u00a0" or ch == "\u2028" or ch == "\u2029" or ch == "\u3000" or ch == "\ufeff"
		if sp and out.ends_with(" "): continue
		out += " " if sp else ch
	return out.strip_edges()

static func clean_group(g) -> String: return _one_space(_plain(_str(g), "<>~")).left(24)
static func clean_line(t) -> String: return _one_space(_plain(_str(t), "<>")).left(MAX_LINE)
static func clean_name(n) -> String:
	var s := _plain(_str(n) if _truthy(n) else "Someone", "<>~").strip_edges().left(18)
	return s if s != "" else "Someone"

static func _b64_ok(s: String) -> bool:
	for i in s.length():
		var c := s.unicode_at(i)
		if not ((c >= 65 and c <= 90) or (c >= 97 and c <= 122) or (c >= 48 and c <= 57) or c == 43 or c == 47 or c == 61): return false
	return s.length() > 0

static func _clean_img(v) -> String:
	if not (v is String) or v.length() >= 60000: return ""
	for kind in ["png", "jpeg", "webp"]:
		var head := "data:image/%s;base64," % kind
		if v.begins_with(head): return v if _b64_ok(v.substr(head.length())) else ""
	return ""

static func default_look() -> Dictionary:
	return { sex = "m", height = 175, weight = 70, skin = 0, hair = "crop", hairColor = 2, outfit = "tee", legs = "jeans", glasses = false, beard = "none", cape = false, mask = false, streamers = false, shield = "", creature = "none", fur = 0, face = 0, logo = { kind = "emblem", emblem = "moon", text = "", img = "" } }

static func _finite(v) -> bool: return v is int or (v is float and is_finite(v))
static func _round_in(v, lo: float, hi: float) -> int: return floori(clampf(v, lo, hi) + 0.5)

## Every character of the text is a letter, or one of the others allowed.
static func _made_of(s: String, others: String) -> bool:
	for i in s.length():
		var c := s.unicode_at(i)
		if not ((c >= 65 and c <= 90) or (c >= 97 and c <= 122) or others.contains(s[i])): return false
	return true

static func clean_fine(f) -> Dictionary:
	var out := {}
	if f is Array: f = { length = f.size() }                              # a list has a length in JavaScript, and that is a hair length there
	if not (f is Dictionary): return out
	for k in FINE_NUMBERS:
		if _finite(f.get(k)): out[k] = _round_in(f[k], FINE_NUMBERS[k][0], FINE_NUMBERS[k][1])
	for k in FINE_COLOURS:
		var v = f.get(k)
		if v is String and v.length() == 7 and v[0] == "#" and v.substr(1).is_valid_hex_number(): out[k] = v
	for k in FINE_NAMES:
		var v = f.get(k)
		if v is String and v.length() >= 1 and v.length() <= 60 and _made_of(v, "0123456789_-"): out[k] = v
	if f.get("face") is Dictionary:
		var face := {}
		for k in f.face.keys().slice(0, 60):
			if k is String and k.length() >= 2 and k.length() <= 24 and k[0] >= "a" and k[0] <= "z" and _made_of(k, "") and k not in NOT_FACE and _finite(f.face[k]): face[k] = _round_in(f.face[k], -100, 100)
		if face.size(): out.face = face
	return out

## The plain controls win over anything finer said about the same thing.
static func forget_fine(look: Dictionary, keys: Array) -> void:
	if not look.has("fine"): return
	for k in keys: look.fine.erase(k)
	if look.fine.is_empty(): look.erase("fine")

static func clean_look(src) -> Dictionary:
	var d := default_look()
	var l: Dictionary = src if src is Dictionary else {}
	var lg: Dictionary = l.logo if l.get("logo") is Dictionary else {}
	var img := _clean_img(lg.get("img"))
	var kind: String = lg.kind if lg.get("kind") is String and lg.kind in ["none", "emblem", "text", "image"] else "none"
	if kind == "image" and img == "": kind = "none"
	var beard = l.get("beard")
	var height := clampi(floori(_num(l.get("height"), d.height) + 0.5), HEIGHT[0], HEIGHT[1])
	var weight := clampi(floori(_num(l.get("weight"), d.weight) + 0.5), WEIGHT[0], WEIGHT[1])
	var face = l.get("face")
	var has_face: bool = _finite(face) and face == floorf(face) and face >= 0 and face < 1000
	var fine := clean_fine(l.get("fine"))
	var out := {
		sex = "f" if l.get("sex") is String and l.sex == "f" else "m",
		height = height, weight = weight,
		skin = clampi(_int(l.get("skin")), 0, SKIN.size() - 1), hair = _pick(HAIR, l.get("hair"), d.hair), hairColor = clampi(_int(l.get("hairColor")), 0, HAIRCOL.size() - 1),
		outfit = _pick(OUTFITS, l.get("outfit"), d.outfit), legs = _pick(LEGS, l.get("legs"), d.legs), glasses = _truthy(l.get("glasses")),
		beard = "full" if (beard is bool and beard) or (beard is String and beard == "full") else ("chin" if beard is String and beard == "chin" else "none"),
		cape = _truthy(l.get("cape")), mask = _truthy(l.get("mask")), streamers = _truthy(l.get("streamers")), shield = _plain(_str(l.get("shield")), "<>").strip_edges().left(10),
		creature = _pick(CREATURES, l.get("creature"), "none"), fur = clampi(_int(l.get("fur")), 0, FUR.size() - 1),
		face = int(face) if has_face else (height * 31 + weight * 17 + _int(l.get("skin")) * 101) % 1000,      # someone made before there were faces is given one, and keeps it
		logo = { kind = kind, emblem = _pick(EMBLEMS, lg.get("emblem"), "moon"), text = _str(lg.get("text")).left(28), img = img },
	}
	if fine.size(): out.fine = fine
	return out

static func clean_lines(src) -> Dictionary:
	var out := {}
	if not (src is Dictionary): return out
	for l in lines():
		if l.get("fixed", false) or not (src.get(l.key) is Array): continue
		var got := []
		for t in src[l.key]:
			var s := clean_line(t)
			if s != "" and got.size() < MAX_VARIANTS: got.append(s)
		if got.size(): out[l.key] = got
	return out

## The ways a character has of saying a line: their own if they have any, else the stock one.
static func variants(ch, key: String) -> Array:
	var l := line(key)
	if l.is_empty(): return []
	if l.get("fixed", false): return [l.text]
	if ch != null and ch.get("lines", {}).has(key) and ch.lines[key].size(): return ch.lines[key]
	return l.text

# ---- characters ----

static var _seq := 0
static func new_id() -> String:
	_seq += 1
	return "c" + String.num_int64(int(Time.get_unix_time_from_system() * 1000), 36) + String.num_int64(_seq, 36) + String.num_int64(randi() % 1000000, 36)

static func _id_ok(id) -> bool:
	if not (id is String) or id.length() < 4 or id.length() > 40: return false
	for i in id.length():
		var c: int = id.unicode_at(i)
		if not ((c >= 97 and c <= 122) or (c >= 48 and c <= 57)): return false
	return true

static func new_character(name: String, look = null, group := "") -> Dictionary:
	return { id = new_id(), name = name if name != "" else "Someone", group = clean_group(group), me = false, look = clean_look(look if look != null else default_look()), prompt = "", lines = {} }

static func clean_character(src, keep_id := false) -> Dictionary:
	var c: Dictionary = src if src is Dictionary else {}
	return { id = c.id if keep_id and _id_ok(c.get("id")) else new_id(), name = clean_name(c.get("name")), group = clean_group(c.get("group")), me = _truthy(c.get("me")),
		look = clean_look(c.get("look")), prompt = _str(c.get("prompt")).left(1200), lines = clean_lines(c.get("lines")) }

## Fourteen to a group, since that is a full game; eight groups; and one "me" in each.
static func clean_cast(list, keep_ids := false) -> Array:
	var out := []
	var n := {}
	var mine := {}
	var ids := {}
	for raw in (list.slice(0, 400) if list is Array else []):
		var c := clean_character(raw, keep_ids)
		if not n.has(c.group) and n.size() >= MAX_GROUPS: continue
		if n.get(c.group, 0) >= GROUP_SIZE: continue
		if ids.has(c.id): c.id = new_id()
		if c.me and mine.has(c.group): c.me = false
		if c.me: mine[c.group] = true
		n[c.group] = n.get(c.group, 0) + 1
		ids[c.id] = true
		out.append(c)
	return out

## The look a computer player gets when nobody has designed one: decided by their number.
static func look_for(num: int) -> Dictionary:
	var R := Shift.new(num)
	var f := R.next() < 0.82 if num % 2 == 0 else R.next() < 0.18
	var height := floori((158 if f else 170) + R.next() * 19 + 0.5)
	var bmi := 19 + R.next() * 7
	var l := { sex = "f" if f else "m", height = height, weight = floori(bmi * (height / 100.0) ** 2 + 0.5) }
	l.skin = int(R.next() * SKIN.size())
	l.hairColor = R.pick([0, 0, 1, 2, 3, 4, 5, 8, 9, 10, 6, 7])
	l.hair = R.pick(["long", "long", "pony", "pony", "bun", "bob", "bob", "braids", "crop", "curly", "beanie", "hood", "mohawk"] if f else ["crop", "crop", "buzz", "buzz", "curly", "long", "pony", "mohawk", "bald", "beanie", "beanie", "hood", "shag"])
	l.outfit = R.pick(["tee", "tee", "long", "hoodie", "hoodie", "jacket"])
	l.legs = R.pick(["jeans", "jeans", "shorts", "skirt", "skirt"] if f else ["jeans", "jeans", "jeans", "shorts"])
	l.glasses = R.next() < 0.2
	l.beard = "full" if (not f and R.next() < 0.3) else "none"
	l.merge({ cape = false, mask = false, streamers = false, shield = "", creature = "none", fur = 0, face = (num * 7919) % 1000, logo = { kind = "none", emblem = "moon", text = "", img = "" } })
	return l

## The little generator both the strangers' looks and the figure builder use.
class Shift:
	var hs: int
	func _init(num: int) -> void:
		hs = (num * 2654435761) & 0xFFFFFFFF
		if hs == 0: hs = 1
	func next() -> float:
		hs = (hs ^ (hs << 13)) & 0xFFFFFFFF
		hs = hs ^ (hs >> 17)
		hs = (hs ^ (hs << 5)) & 0xFFFFFFFF
		return hs / 4294967296.0
	func pick(arr: Array):
		return arr[int(next() * arr.size())]

# ---- a cast as a line of text ----

static func encode_cast(list: Array) -> String:
	var out := []
	for c in list: out.append({ name = c.name, group = c.group, me = c.me, look = c.look, prompt = c.prompt, lines = c.lines })
	return "VTC1~" + Marshalls.utf8_to_base64(JSON.stringify(out, "", false)).replace("+", "-").replace("/", "_").replace("=", "")

## Returns { cast = [...] } or { error = "..." }.
static func decode_cast(code: String) -> Dictionary:
	var s := code.strip_edges()
	if not s.begins_with("VTC1~"): return { error = "That is not a cast code. They start with VTC1~" }
	var b := ""
	for part in s.substr(5).split(" "): b += part.replace("\n", "").replace("\r", "").replace("\t", "")
	b = b.replace("-", "+").replace("_", "/").rstrip("=")
	if b.length() % 4 == 1 or not _b64_ok(b): return { error = "The cast code is damaged." }
	while b.length() % 4: b += "="
	var j := JSON.new()
	if j.parse(Marshalls.base64_to_utf8(b)) != OK or not (j.data is Array): return { error = "The cast code is damaged." }
	return { cast = clean_cast(j.data) }

## What another screen needs to draw and voice a character: no id, no prompt, and a picture only if it is small.
static func public_character(c):
	if c == null: return null
	var look: Dictionary = c.look.duplicate(true)
	if look.logo.img.length() >= 16000: look.logo.img = ""
	return { name = c.name, look = look, lines = c.lines }

static func feet(cm: int) -> String:
	var inch := roundi(cm / 2.54)
	return "%d ft %d in" % [inch / 12, inch % 12]
static func pounds(kg: int) -> String: return "%d lb" % roundi(kg * 2.2046)
