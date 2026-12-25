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
	await _fields()
	if has_method("_cast"): await call("_cast")
	for p in FILES:
		if FileAccess.file_exists(p): DirAccess.remove_absolute(p)
		if kept.has(p):
			var fa := FileAccess.open(p, FileAccess.WRITE); fa.store_buffer(kept[p]); fa.close()
	print("make_check: ", "all good" if bad == 0 else "%d failed" % bad)
	quit(1 if bad else 0)

func _fields() -> void:
	await press("Field designer")
	var P: FieldsPage = main.menu._pages["design"].control
	check("the designer opens on a field that can be played", P.visible and not P.fatal and P._checks.text != "")
	await shot("design")
	var cell := func(x: int, z: int) -> Vector2: return P.map.get_global_rect().position + (Vector2(x, z) + Vector2(0.5, 0.5)) * P.map.size.x / 22
	await press("Clear"); await frames(2)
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
	await create_timer(0.5).timeout
	check("the checks caught up", P._checks.text.contains("Just 1") and not P.F.is_empty())
	await click(P._name.get_global_rect().get_center()); await frames(2)
	check("the keyboard comes up", Keys._up != null)
	await press("Clear", Keys._up); await press("H" if Keys._up._shift else "h", Keys._up); await press("i", Keys._up)
	await shot("keys"); await press("Done", Keys._up)
	check("a name is typed", P.f.name.to_lower() == "hi" and Keys._up == null)
	await press("Random")
	for i in 600:
		if P._task < 0: break
		await process_frame
	check("a random field, ready to play", not P.fatal and P.f.name.begins_with("Community build"))
	var code := FieldKit.encodeField(P.f)
	await press("Keep it"); check("kept, and on the Game page", P.slots.size() == 1 and main.fields[-1].code == code)
	await shot("design-random")
	P._code.text = "VT2~nope"; await press("Load"); check("a bad code is refused", FieldKit.encodeField(P.f) == code)
	P._code.text = main.fields[1].code; await press("Load"); check("a good one loads", P.f.name == main.fields[1].name)
	await press("Play on this field"); check("and is played on", main.menu.current == "game" and main._field().name == main.fields[1].name and main._field().get("own", false))
