extends SceneTree
# Works the headset menu without a headset: aims rays at the panel and pulls the trigger.
#   godot --headless --path native --script tests/menu_check.gd -- --autoplay --lobby --panel --secs=999 [--shot-dir=/tmp]
var main
var bad := 0

func _init() -> void: _run.call_deferred()

func frames(n: int) -> void:
	for i in n: await process_frame

func check(what: String, ok: bool) -> void:
	print("ok   " if ok else "FAIL ", what)
	if not ok: bad += 1

func find(text: String, from: Node = null) -> Button:
	for b in (from if from != null else main.menu.root).find_children("*", "Button", true, false):
		if b.is_visible_in_tree() and b.text.strip_edges() == text: return b
	return null

func aim(px: Vector2, pull: bool) -> void:
	var m: Menu = main.menu
	var hh := Menu.WIDE * Menu.SIZE.y / Menu.SIZE.x
	var at: Vector3 = m.to_global(Vector3((px.x / Menu.SIZE.x - 0.5) * Menu.WIDE, (0.5 - px.y / Menu.SIZE.y) * hh, 0))
	var from: Vector3 = m.global_position + m.global_basis.z * 1.4 + m.global_basis.x * 0.25 - m.global_basis.y * 0.3
	m.point(from, (at - from).normalized(), pull)

func press(text: String) -> bool:
	var b := find(text)
	if b == null: return false
	var px := b.get_global_rect().get_center()
	aim(px, false); await frames(2)
	aim(px, true); await frames(2)
	aim(px, false); await frames(2)
	return true

func shot(name: String) -> void:
	for a in OS.get_cmdline_user_args():
		if a.begins_with("--shot-dir="):
			await frames(2)
			root.get_texture().get_image().save_png(a.get_slice("=", 1) + "/" + name + ".png")

func _run() -> void:
	main = load("res://main.tscn").instantiate()
	root.add_child(main)
	await frames(5)
	check("the menu opens on the game page", main.menu.is_open and main.menu.current == "game")
	await shot("menu-game")
	var before: int = main.players
	check("found +", await press("+")); check("one more player", main.players == before + 1)
	check("found Strangers", await press("Strangers")); check("strangers play", is_same(main.team_on, false))
	await press(main.team_choices()[0][1]); check("the team is back", not is_same(main.team_on, false))
	await press("Rules"); check("the rules page", main.menu.current == "rules")
	await shot("menu-rules")
	await press("Game")
	check("found the deal", await press("Deal the cards"))
	check("a game is on", main.mode == "play" and not main.menu.is_open)
	await frames(10); await shot("card")
	main.time_out(); await frames(3)
	check("time out", main.paused and main.menu.current == "pause")
	await shot("menu-pause")
	var t: float = main.g.t
	await frames(20); check("time stands still", main.g.t == t)
	await press("Carry on"); await frames(10); check("and goes on", not main.paused and main.g.t > t)
	main.g.phase = "over"; main._over({ result = "sunrise", agent = 0, kind = "human", t = 1.0 })
	await frames(3); check("the end screen", main.menu.current == "over")
	await shot("menu-over")
	await press("Deal again"); await frames(3); check("dealt again", main.mode == "play" and main.g.phase == "deal")
	main.end_game(); await frames(3); check("back in the lobby", main.mode == "lobby" and main.menu.current == "game")
	print("menu_check: ", "all good" if bad == 0 else "%d failed" % bad)
	quit(1 if bad else 0)
