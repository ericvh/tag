class_name CastFile
extends RefCounted
## Cast files, exactly as the web game writes and reads them (site/castui.js): one group's people, and the
## recordings of their lines, which a cast code cannot carry.
##   { "vampireTagCast": 1, "cast": [ people ], "clips": { "<id>:<line key>:<n>": "data:audio/wav;base64,..." } }
## Recordings travel as WAV. A browser can read that whatever it records in itself, and the web game saves them
## that way too; a file from an older copy of the web game may hold a format this game cannot play, and says so.

const MAX_BYTES := 40_000_000
const MAX_CLIP := 5_000_000

## Writes a group to a file in the game's folder. Gives { path, people, clips } or { error }.
static func save(store: CastStore, group: String) -> Dictionary:
	var who := store.people(group)
	if who.is_empty(): return { error = "Nobody is in this group yet." }
	var clips := {}
	for c in who:
		for l in CastKit.lines():
			for n in CastKit.MAX_VARIANTS:
				var p := CastStore._file(c.id, l.key, n)
				if FileAccess.file_exists(p): clips["%s:%s:%d" % [c.id, l.key, n]] = "data:audio/wav;base64," + Marshalls.raw_to_base64(FileAccess.get_file_as_bytes(p))
	var path := Files.folder().path_join("vampire-tag-%s.json" % Files.tidy(CastStore.label(group)))
	var f := FileAccess.open(path, FileAccess.WRITE)
	if f == null: return { error = "The file could not be written." }
	f.store_string(JSON.stringify({ vampireTagCast = 1, cast = who, clips = clips }))
	return { path = path, people = who.size(), clips = clips.size() }

## Takes in a cast file. Gives { said, group } or { error }.
static func load_file(store: CastStore, path: String) -> Dictionary:
	var f := FileAccess.open(path, FileAccess.READ)
	if f == null: return { error = "That file could not be opened." }
	if f.get_length() > MAX_BYTES: return { error = "That file is too big to be a cast." }
	return take(store, f.get_as_text())

static func take(store: CastStore, text: String) -> Dictionary:
	var j := JSON.new()
	if j.parse(text) != OK or not (j.data is Dictionary) or int(j.data.get("vampireTagCast", 0)) != 1 or not (j.data.get("cast") is Array): return { error = "That is not a cast file." }
	var raws: Array = j.data.cast.slice(0, 120)
	var people := raws.map(func(x): return CastKit.clean_character(x))
	var said := store.take_in(people)
	var got := 0
	var odd := 0
	var clips: Dictionary = j.data.clips if j.data.get("clips") is Dictionary else {}
	for i in raws.size():
		var id = store.took[i]
		var old = raws[i].get("id") if raws[i] is Dictionary else null
		if id == null or not (old is String) or old == "": continue
		for k in clips:
			var url = clips[k]
			if not (k is String and k.begins_with(old + ":") and url is String) or url.length() > MAX_CLIP or not url.begins_with("data:audio/") or not url.contains(";base64,"): continue
			var rest: PackedStringArray = k.substr(old.length() + 1).split(":")
			if rest.size() != 2 or not rest[1] in ["0", "1", "2"] or not CastKit.lines().any(func(l): return l.key == rest[0]): continue
			var w := sound(Marshalls.base64_to_raw(url.get_slice(";base64,", 1)))
			if w == null: odd += 1
			elif store.put_clip(id, rest[0], int(rest[1]), w): got += 1
	said += ", with %d recording%s" % [got, "" if got == 1 else "s"]
	if odd: said += ". %d more %s in a format this game cannot play: save the cast file again from the web game as it is now" % [odd, "is" if odd == 1 else "are"]
	return { said = said, group = people[0].group if people.size() else "" }

## A recording from its bytes, if it is a WAV with something in it and no longer than a line can be.
static func sound(bytes: PackedByteArray) -> AudioStreamWAV:
	if bytes.size() < 44 or bytes.slice(0, 4).get_string_from_ascii() != "RIFF" or bytes.slice(8, 12).get_string_from_ascii() != "WAVE": return null
	var w := AudioStreamWAV.load_from_buffer(bytes)
	if w == null or w.data.is_empty() or w.get_length() > 12.0: return null
	return w

## A picture for a shirt, from a file: fitted into a square 96 across, as a data address a look can hold. "" if it cannot be read.
static func shirt_picture(path: String) -> String:
	var bytes := FileAccess.get_file_as_bytes(path)
	if bytes.is_empty() or bytes.size() > 30_000_000: return ""
	var img := Image.new()
	var err := ERR_FILE_UNRECOGNIZED
	if bytes.slice(0, 4) == PackedByteArray([0x89, 0x50, 0x4E, 0x47]): err = img.load_png_from_buffer(bytes)
	elif bytes.slice(0, 2) == PackedByteArray([0xFF, 0xD8]): err = img.load_jpg_from_buffer(bytes)
	elif bytes.slice(0, 4).get_string_from_ascii() == "RIFF": err = img.load_webp_from_buffer(bytes)
	if err != OK or img.is_empty(): return ""
	img.convert(Image.FORMAT_RGBA8)
	var k := 96.0 / maxi(img.get_width(), img.get_height())
	img.resize(maxi(1, roundi(img.get_width() * k)), maxi(1, roundi(img.get_height() * k)), Image.INTERPOLATE_LANCZOS)
	var sq := Image.create(96, 96, false, Image.FORMAT_RGBA8)
	sq.blit_rect(img, Rect2i(0, 0, img.get_width(), img.get_height()), Vector2i((96 - img.get_width()) / 2, (96 - img.get_height()) / 2))
	var url := "data:image/png;base64," + Marshalls.raw_to_base64(sq.save_png_to_buffer())
	if url.length() >= 60000: url = "data:image/jpeg;base64," + Marshalls.raw_to_base64(sq.save_jpg_to_buffer(0.8))     # a busy photograph: smaller, at the cost of its clear edges
	return url if url.length() < 60000 else ""
