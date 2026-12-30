extends SceneTree
# Works the field designer and the cast editor with simulated clicks:
#   godot --headless --path native --script tests/make_check.gd -- --autoplay --lobby --panel --secs=999 [--shot-dir=/tmp]
# It keeps its files in user://, so it puts back whatever was there before.
var main
var bad := 0
var kept := {}
const FILES := ["user://fields.json", "user://cast.json", "user://settings.json"]

func _init() -> void: _run.call_deferred()
func frames(n: int) -> void:
	for i in n: await process_frame
func check(what: String, ok: bool) -> void:
	print("ok   " if ok else "FAIL ", what)
	if not ok: bad += 1

func mouse(px: Vector2, down: bool) -> void:
	var m: Menu = main.menu
	var at: Vector3 = m.to_global(Vector3((px.x / Menu.SIZE.x - 0.5) * Menu.WIDE, (0.5 - px.y / Menu.SIZE.y) * Menu.WIDE * Menu.SIZE.y / Menu.SIZE.x, 0))
	var from: Vector3 = m.global_position + m.global_basis.z * 1.4 + m.global_basis.x * 0.2
	m.point(from, (at - from).normalized(), down)
	await frames(1)
func click(px: Vector2) -> void:
	await mouse(px, false); await mouse(px, true); await mouse(px, false); await frames(1)
func press(text: String, from: Node = null) -> bool:
	for b in (from if from != null else main.menu.root).find_children("*", "Button", true, false):
		if b.is_visible_in_tree() and b.text.strip_edges() == text and not b.disabled:
			await click(b.get_global_rect().get_center()); return true
	check("a button called " + text, false)
	return false
func settled(P: FieldsPage) -> void:
	await frames(2)
	for i in 900:
		if P._checker < 0 and P._task < 0 and P._check_in < 0: return
		await process_frame
func shot(name: String) -> void:
	for a in OS.get_cmdline_user_args():
		if a.begins_with("--shot-dir="):
			await frames(3); root.get_texture().get_image().save_png(a.get_slice("=", 1) + "/" + name + ".png")

func _run() -> void:
	for p in FILES:
		if FileAccess.file_exists(p):
			kept[p] = FileAccess.get_file_as_bytes(p); DirAccess.remove_absolute(p)
	main = load("res://main.tscn").instantiate()
	root.add_child(main)
	await frames(5)
	main.store.keep = true
	await _fields()
	await _cast()
	for p in FILES:
		if FileAccess.file_exists(p): DirAccess.remove_absolute(p)
		if kept.has(p):
			var fa := FileAccess.open(p, FileAccess.WRITE); fa.store_buffer(kept[p]); fa.close()
	for n in ["vampire-tag-night-shift.json", "crest.png", "noise.jpg"]: DirAccess.remove_absolute(Files.folder().path_join(n))
	print("make_check: ", "all good" if bad == 0 else "%d failed" % bad)
	quit(1 if bad else 0)

func _fields() -> void:
	await press("Field designer")
	var P: FieldsPage = main.menu._pages["design"].control
	await settled(P)
	check("the designer opens on a field that can be played", P.visible and not P.fatal and P._checks.text != "")
	await shot("design")
	var cell := func(x: int, z: int) -> Vector2: return P.map.get_global_rect().position + (Vector2(x, z) + Vector2(0.5, 0.5)) * P.map.size.x / 22
	await press("Clear"); await settled(P)
	check("an empty field cannot be played", P.fatal and P._play.disabled and P.f.t.count(0) == 484)
	await press("Deck"); await press("+")
	# a drag across, in big jumps: every cell on the way is filled
	await mouse(cell.call(3, 4), false); await mouse(cell.call(3, 4), true); await mouse(cell.call(12, 4), true); await mouse(cell.call(12, 9), true); await mouse(cell.call(12, 9), false)
	check("a stroke lays a run of deck", P.f.t.count(Sim.T.DECK) == 15 and P.f.l[4 * 22 + 7] == 2)
	await press("Ramp / net"); await click(cell.call(2, 4)); var r0: int = P.f.r[4 * 22 + 2]
	await click(cell.call(2, 4)); check("touching a ramp again turns it", P.f.r[4 * 22 + 2] == (r0 + 1) % 4)
	await press("Catacomb, low"); await click(cell.call(5, 4)); check("a catacomb is dug", P.f.u[4 * 22 + 5] == Sim.U_LOWER)
	await press("Hatch"); await click(cell.call(5, 4)); check("and a hatch", P.f.u[4 * 22 + 5] == (Sim.U_LOWER | Sim.U_HATCH))
	await press("Rub out"); await click(cell.call(12, 9)); check("rubbed out", P.f.t[9 * 22 + 12] == 0)
	await press("Undo"); check("and undone", P.f.t[9 * 22 + 12] == Sim.T.DECK)
	await settled(P)
	check("the checks caught up", P._checks.text.contains("Just 1") and not P.F.is_empty())
	await click(P._name.get_global_rect().get_center()); await frames(2)
	check("the keyboard comes up", Keys._up != null)
	await press("Clear", Keys._up); await press("H" if Keys._up._shift else "h", Keys._up); await press("i", Keys._up)
	await shot("keys"); await press("Done", Keys._up)
	check("a name is typed", P.f.name.to_lower() == "hi" and Keys._up == null)
	await press("Random")
	await settled(P)
	check("a random field, ready to play", not P.fatal and P.f.name.begins_with("Community build"))
	var code := FieldKit.encodeField(P.f)
	await press("Keep it"); check("kept, and on the Game page", P.slots.size() == 1 and main.fields[-1].code == code)
	await shot("design-random")
	P._code.text = "VT2~nope"; await press("Load"); check("a bad code is refused", FieldKit.encodeField(P.f) == code)
	P._code.text = main.fields[1].code; await press("Load"); check("a good one loads", P.f.name == main.fields[1].name)
	await settled(P); await press("Play on this field"); check("and is played on", main.menu.current == "game" and main._field().name == main.fields[1].name and main._field().get("own", false))

func _cast() -> void:
	await press("Cast")
	var P: CastPage = main.menu._pages["cast"].control
	var S: CastStore = main.store
	check("the built-in cast is there", P.visible and S.people("Team Fiasco").size() == main.cast.teams[0].members.size())
	await frames(4); await shot("cast-look")
	var ng: LineEdit = P.find_children("*", "LineEdit", true, false).filter(func(e): return e.placeholder_text == "a new group")[0]
	ng.text = "Night  shift"; await press("Start"); check("a new group", S.group == "Night shift" and not P._mid.visible)
	await press("Add someone"); await press("Add someone"); check("two people in it", S.people("Night shift").size() == 2 and P._mid.visible)
	var c = P.who()
	c.look.fine = { bust = 40, waist = 5 }
	await press("Woman"); check("a look changes", c.look.sex == "f"); check("and wins over the finer points", c.look.fine == { waist = 5 })
	await press("A bear"); await frames(3); check("a bear", c.look.creature == "bear")
	await press("Make this one me"); check("that one is me", c.me)
	await frames(12); await shot("cast-bear")
	check("the figure is built", P._fig != null and P._fig.joints.has("knee1"))
	await press("Lines"); await frames(2)
	var e: LineEdit = P._scroll.find_children("*", "LineEdit", true, false).filter(func(q): return q.placeholder_text == "Got one!")[0]
	P._scroll.ensure_control_visible(e); await frames(2)
	await click(e.get_global_rect().get_center()); check("the keyboard for a line", Keys._up != null)
	e.text = "Mine, chief."; await press("Done", Keys._up); await frames(3)
	check("a line is kept", c.lines.get("gotWeapon", []) == ["Mine, chief."])
	# a pretend recording: half a second of silence, a quiet tone, silence
	var d := PackedFloat32Array(); d.resize(44100 * 2)
	for i in range(22050, 66150): d[i] = sin(i * 0.06) * 0.2
	var w := Recorder.make(d, 44100.0)
	check("a recording is trimmed and lifted", w != null and absf(w.get_length() - 1.14) < 0.02 and w.data.decode_s16(2 * 20000 + 2) != 0)
	check("silence is refused", Recorder.make(PackedFloat32Array([0, 0, 0, 0]), 44100.0) == null)
	P._rec_at = [c.id, "gotWeapon", 0]; P._recorded(w, ""); S._clips.clear()
	check("and read back from its file", S.clip(c.id, "gotWeapon", 0) != null and absf(S.clip(c.id, "gotWeapon", 0).get_length() - w.get_length()) < 0.01)
	P._draw_part(); await frames(2); await shot("cast-lines")
	await press("Codes"); await frames(2); await shot("cast-codes")
	var code := CastKit.encode_cast(S.people("Night shift")).replace("VTC1~", "VTC1~")
	P.load_code(code); check("the same people are updated, not doubled", S.people("Night shift").size() == 2 and S.clip(c.id, "gotWeapon", 0) != null)
	P.load_code("VTC1~!!"); check("a bad cast code is refused", S.people("Night shift").size() == 2)
	# a cast file: the people and their recordings, as the web game writes them
	var saved := CastFile.save(S, "Night shift")
	check("a cast file is saved, recording and all", saved.get("people", 0) == 2 and saved.get("clips", 0) == 1 and FileAccess.file_exists(saved.get("path", "")))
	var file: Dictionary = JSON.parse_string(FileAccess.get_file_as_string(saved.path))
	check("in the web game's own shape", file.vampireTagCast == 1 and file.cast.size() == 2 and str(file.clips.get(c.id + ":gotWeapon:0", "")).begins_with("data:audio/wav;base64,UklGR"))
	check("and is listed to load", Files.listed(["json"]).has(saved.path))
	for q in file.cast: q.group = "Day shift"
	file.clips[c.id + ":gotWeapon:1"] = "data:audio/webm;base64,GkXfo59ChoEBQveBAULygQQ="
	file.clips["nobody:gotWeapon:0"] = file.clips[c.id + ":gotWeapon:0"]
	file.clips[c.id + ":../../x:0"] = file.clips[c.id + ":gotWeapon:0"]
	var back := CastFile.take(S, JSON.stringify(file))
	var twin = S.people("Day shift").filter(func(q): return q.name == c.name)
	check("it loads as new people", S.people("Day shift").size() == 2 and twin.size() == 1 and twin[0].id != c.id)
	check("with the recording, and only that", twin.size() == 1 and S.clip(twin[0].id, "gotWeapon", 0) != null and absf(S.clip(twin[0].id, "gotWeapon", 0).get_length() - w.get_length()) < 0.01 and Array(DirAccess.get_files_at(CastStore.CLIPS)).filter(func(n): return n.begins_with(twin[0].id)).size() == 1)
	check("and says what it could not play", back.get("said", "").contains("1 recording") and back.said.contains("1 more is in a format"))
	check("something else is not a cast file", CastFile.take(S, "{\"cast\":[]}").has("error") and CastFile.take(S, "nope").has("error"))
	await press("Codes"); await frames(2)
	check("the file can be loaded from the page", P._scroll.find_children("*", "Button", true, false).any(func(b): return b.text == "Load " + saved.path.get_file()))
	await shot("cast-files")
	for q in S.people("Day shift").duplicate(): S.remove(q)
	# a picture of your own for the shirt
	var pic := Image.create(300, 120, false, Image.FORMAT_RGB8); pic.fill(Color(0.9, 0.2, 0.1))
	var pp := Files.folder().path_join("crest.png"); pic.save_png(pp)
	var url := CastFile.shirt_picture(pp)
	var lk := CastKit.clean_look({ logo = { kind = "image", img = url } })
	check("a picture is fitted to the shirt", url.begins_with("data:image/png;base64,") and url.length() < 60000 and lk.logo.kind == "image" and lk.logo.img == url)
	var im := Image.new(); im.load_png_from_buffer(Marshalls.base64_to_raw(url.get_slice(",", 1)))
	check("whole, and in a square", im.get_size() == Vector2i(96, 96) and im.get_pixel(48, 48).r > 0.8 and im.get_pixel(48, 5).a < 0.1)
	var noise := Image.create(400, 400, false, Image.FORMAT_RGB8)
	for y in 400: for x in 400: noise.set_pixel(x, y, Color(randf(), randf(), randf()))
	var np := Files.folder().path_join("noise.jpg"); noise.save_jpg(np, 0.95)
	check("a busy one still fits", CastFile.shirt_picture(np).length() in range(100, 60000))
	check("something that is no picture is refused", CastFile.shirt_picture(saved.path) == "")
	c = S.find(c.id); P.sel = c.id; P._draw_all(); await press("Looks"); await frames(2)
	c.look.creature = "none"; c.look.outfit = "tee"; c.look.logo.kind = "image"; P._draw_part(); await frames(2)
	var pb: Array = P._scroll.find_children("*", "Button", true, false).filter(func(b): return b.text == "crest.png")
	check("pictures in the folder are offered", pb.size() == 1)
	if pb.size(): pb[0].pressed.emit(); await frames(14)
	check("and one press puts it on the shirt", c.look.logo.img == url)
	await shot("cast-shirt")
	c.look.creature = "bear"
	await press("Game"); await frames(2)
	main.team_on = "Night shift"; main.menu.refresh(); await frames(3)
	check("the group can play, with me as me", main._team().size() == 2 and main._team()[main.me_i].id == c.id)
	await shot("game-group")
	await press("Deal the cards"); await frames(3)
	check("and is dealt in", main.mode == "play" and main.chars[0].id == c.id and main.chars[1] != null and main.chars[2] == null)
	main.say_line("gotWeapon", main.me, 20.0, false)
	check("the recording is what is heard", main.sounds.playing(S.clip(c.id, "gotWeapon", 0)))
	main.end_game(); await frames(2)
	var T := CastStore.new(); T.load_all()
	check("all of it is there next time", T.people("Night shift").size() == 2 and T.find(c.id).lines.gotWeapon[0] == "Mine, chief." and T.me_index("Night shift") == S.me_index("Night shift"))
	await press("Cast"); P.sel = c.id; P._draw_all(); await press("Remove"); check("asked twice before removing", S.find(c.id) != null)
	await press("Remove"); check("gone, recording and all", S.find(c.id) == null and not FileAccess.file_exists(CastStore._file(c.id, "gotWeapon", 0)))
