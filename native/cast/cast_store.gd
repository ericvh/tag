class_name CastStore
extends RefCounted
## The people kept on this device: everyone in every group, which group is being edited, who is "me" in
## each, and the recordings of their lines. The keeping half of site/cast.js and site/castui.js.
##   user://cast.json                  { cast, group, seeded }
##   user://clips/<id>_<key>_<n>.wav   someone saying their n-th way of a line

const KEEP := "user://cast.json"
const CLIPS := "user://clips"

var cast: Array = []
var group := ""                  # the one being edited
var seeded: Array = []           # built-in casts already added once; after that they are the owner's to change
var keep := true                 # false while the game is being tried out by a script
var took: Array = []             # after take_in: the id each arrival ended up with, or null if there was no room
var _clips := {}                 # file name -> AudioStreamWAV, or null when there is none

func load_all() -> void:
	var d = JSON.parse_string(FileAccess.get_file_as_string(KEEP)) if FileAccess.file_exists(KEEP) else null
	if d is Dictionary:
		cast = CastKit.clean_cast(d.get("cast"), true)
		group = CastKit.clean_group(d.get("group", ""))
		if d.get("seeded") is Array: seeded = d.seeded
	else: group = CastKit.teams()[0].name if CastKit.teams().size() else ""
	for t in CastKit.teams():
		if not seeded.has(t.name):
			restore(t.name); seeded.append(t.name)

## False if it could not be written.
func save() -> bool:
	if not keep: return true
	var f := FileAccess.open(KEEP, FileAccess.WRITE)
	if f == null: return false
	f.store_string(JSON.stringify({ cast = cast, group = group, seeded = seeded }))
	return true

func groups() -> Array:
	var g := [""]
	for c in cast:
		if not g.has(c.group): g.append(c.group)
	if not g.has(group): g.append(group)
	return g

static func label(g: String) -> String: return g if g != "" else "My cast"

func people(g: String) -> Array: return cast.filter(func(c): return c.group == g)

func find(id: String):
	for c in cast:
		if c.id == id: return c
	return null

## The group that plays, as main.team_on names it: false for strangers, true for the first built-in cast, or a group's name.
func team(which) -> Array:
	if which is bool: return people(CastKit.teams()[0].name) if (which and CastKit.teams().size()) else []
	return people(which)

func me_index(which) -> int:
	var t := team(which)
	for i in t.size():
		if t[i].me: return i
	return -1

func set_me(which, i: int) -> void:
	if i == me_index(which): return
	var t := team(which)
	for k in t.size(): t[k].me = k == i
	save()

func is_team(g: String) -> bool:
	return CastKit.teams().any(func(t): return t.name == g)

## Put a built-in cast's people back, leaving alone any who are still there and whatever was changed about them.
func restore(name: String) -> int:
	var before := cast.size()
	for t in CastKit.teams():
		if t.name != name: continue
		var add := []
		for m in t.members:
			if find(m.id) == null:
				var c: Dictionary = m.duplicate(true)
				c.group = t.name; add.append(c)
		cast = CastKit.clean_cast(cast + add, true)
	return cast.size() - before

## People arriving from a code: the same name in the same group is that person, updated, so that their
## recordings stay with them; anyone else is new. Says what happened.
func take_in(list: Array) -> String:
	var fresh := 0
	var updated := 0
	var left := 0
	took = []
	for c in list:
		var old = null
		for o in cast:
			if o.group == c.group and o.name.to_lower() == c.name.to_lower(): old = o
		if old != null:
			old.look = c.look; old.prompt = c.prompt; old.lines = c.lines; updated += 1; took.append(old.id); continue
		if people(c.group).any(func(o): return o.me): c.me = false
		var n := cast.size()
		cast = CastKit.clean_cast(cast + [c], true)
		if cast.size() > n: fresh += 1; took.append(cast[-1].id)
		else: left += 1; took.append(null)
	save()
	var said := PackedStringArray()
	if fresh: said.append("%d added" % fresh)
	if updated: said.append("%d updated" % updated)
	if left: said.append("%d left out: a group holds fourteen, and there can be eight groups" % left)
	return ", ".join(said) if said.size() else "Nobody in it"

func remove(c: Dictionary) -> void:
	cast.erase(c)
	for l in CastKit.lines():
		for n in CastKit.MAX_VARIANTS: forget_clip(c.id, l.key, n)
	save()

# ---- recordings ----

static func _file(id: String, key: String, n: int) -> String: return "%s/%s_%s_%d.wav" % [CLIPS, id, key, n]

## The recording of someone's n-th way of saying a line, or null.
func clip(id: String, key: String, n: int) -> AudioStreamWAV:
	var p := _file(id, key, n)
	if not _clips.has(p): _clips[p] = AudioStreamWAV.load_from_file(p) if FileAccess.file_exists(p) else null
	return _clips[p]

func put_clip(id: String, key: String, n: int, w: AudioStreamWAV) -> bool:
	var p := _file(id, key, n)
	_clips[p] = w
	DirAccess.make_dir_recursive_absolute(CLIPS)
	return w.save_to_wav(p) == OK

func forget_clip(id: String, key: String, n: int) -> void:
	var p := _file(id, key, n)
	_clips.erase(p)
	if FileAccess.file_exists(p): DirAccess.remove_absolute(p)
