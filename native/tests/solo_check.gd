extends SceneTree
# Puts a desk game into every state the screen has something to say about, and fires every kind of event.
#   godot --headless --path native --script tests/solo_check.gd -- --check [--shot-dir=/tmp] [--panel]
var main
var bad := 0

func _init() -> void: _run.call_deferred()

func frames(n: int) -> void:
	for i in n: await process_frame

func check(what: String, ok: bool) -> void:
	print("ok   " if ok else "FAIL ", what)
	if not ok: bad += 1

func shot(name: String) -> void:
	for a in OS.get_cmdline_user_args():
		if a.begins_with("--shot-dir="):
			await frames(3)
			root.get_texture().get_image().save_png(a.get_slice("=", 1) + "/" + name + ".png")

func to_play() -> void:                       # straight to the part where things happen
	main.g.t = main.g.playAt; main.g.called = true; main.g.phase = "place"
	await frames(3)

func _run() -> void:
	main = load("res://main.tscn").instantiate()
	root.add_child(main)
	await frames(3)
	main.menu.close(); await shot("lobby")
	# with no voice on the device, the calls and stock lines come from the recordings in the game
	check("a call has a recording", Clips.find("Stake up!", "price") != null and Clips.find("Vampire count!", "price") != null and Clips.find("7!", "human") != null)
	check("something never recorded has none", Clips.find("Pass the salt.", "plain") == null)
	if not main.voice.ready_to_speak():
		check("and it is what is heard when there is no voice", main.speak("The game, is afoot!", "price", 1.0) and not main.speak("Pass the salt.", "plain", 1.0))

	# the cinematic look, and the way back
	var wood: StandardMaterial3D = FieldView._mat("grain")
	check("the cinematic look is on to begin with", Cine.on and main.env.tonemap_mode == Environment.TONE_MAPPER_AGX and wood.normal_enabled and wood.normal_texture != null and wood.rim_enabled and main.scenery.extras.visible)
	var fog := [main.env.fog_depth_begin, main.env.fog_light_color, main.env.background_color]
	Cine.use(false, main.env, main.scenery)
	check("Plain puts everything back", main.env.tonemap_mode == Environment.TONE_MAPPER_LINEAR and is_equal_approx(main.env.ambient_light_energy, 0.55) and not wood.normal_enabled and not wood.rim_enabled and wood.roughness == 1.0 and wood.metallic_specular == 0.0
		and not main.scenery.extras.visible and is_equal_approx(main.scenery.moon_light.light_energy, Scenery.MOON_PLAIN))
	Cine.use(true, main.env, main.scenery)
	check("neither look touches the fog", fog == [main.env.fog_depth_begin, main.env.fog_light_color, main.env.background_color] and main.env.background_mode == Environment.BG_COLOR)
	main.dark = "moonlit"; main.start_as = "human"; main.hightower = "npc"
	main.start_game()
	check("a card is held up", main.card != null)
	main.card.step(1.2); await shot("human-card")
	main.g.t = Sim.DEAL_T; await frames(2)
	check("the hiding prompt", main.hud.prompt().begins_with("Hide."))
	await shot("place")
	await to_play()
	await frames(2); check("a dark patch lies under everyone standing", main.scenery.blobs.visible_instance_count >= 1)
	check("the game is live", main.g.phase == "play")
	var me: Sim.Agent = main.me
	Sim.pickup(main.g, me, main.g.weapons[0], 0); me.stam = 0.4; me.winded = true
	await frames(2); check("the weapon is named", "takes" in main.hud.prompt() or "stab" in main.hud.prompt() or "wave" in main.hud.prompt())
	await shot("armed")
	var other: Sim.Agent = main.g.agents[1]
	for e in [["howl", { a = 1, by = 2 }], ["thanks", { a = 1, by = 0 }], ["stun", { a = 0, again = true }], ["blocked", { a = 1, b = 0 }], ["side", { a = 0 }], ["ghosted", { a = 1, by = 0 }], ["invoke", { a = 0, n = 2 }], ["say", { a = 1, text = "Stake up!" }], ["say", { a = 1, text = "Hello." }],
		["toss", { a = 1, w = 0 }], ["land", { w = 0 }], ["pickup", { a = 0, kind = "stake", two = false }], ["drop", { a = 0, kind = "stake" }], ["meswarn", { a = 1, b = 0 }], ["mes", { a = 1, b = 0, ok = true }], ["mes", { a = 0, b = 1, ok = false }], ["bat", { a = 1 }], ["snatch", { a = 1, b = 0 }],
		["vshake", { a = 0, b = 1 }], ["hshake", { a = 0, b = 1, ok = true }], ["hshake", { a = 1, b = 0, ok = false }], ["hint", { a = 0, text = "A hint." }], ["countcall", { a = 1, kind = "human" }], ["countsay", { a = 1, n = 1 }], ["countstop", { n = 2, kind = "human" }],
		["towercall", { a = 1 }], ["toweryes", { a = 2 }], ["hightower", { a = 1, b = 2, hit = false }], ["hightower", { a = 1, b = 0, hit = true }], ["ready", { a = 1 }]]:
		Sim.ev(main.g, e[0], e[1]); await frames(1)
	check("every event was dealt with", main.g.events.is_empty() and main.howls >= 1)
	me.held.clear(); main.g.weapons[0].holder = null
	Sim.ev(main.g, "stun", { a = 0, again = false }); me.stun = 6.0; await frames(2); await shot("stunned")
	me.stun = 0.0; Sim.turn(main.g, me, "vampire", other); me.grace = 0.0; me.powers.snatch = false
	await frames(3); check("a vampire's prompt", main.hud.prompt() != "")
	await shot("vampire")
	Sim.ev(main.g, "over", { result = "vampires", t = main.g.t }); main.g.phase = "over"
	main._events(); await frames(3); check("the end", main.menu.current == "over" and main.over_info.stats.size() == 4)
	await frames(60)
	print("solo_check: ", "all good" if bad == 0 else "%d failed" % bad)
	quit(1 if bad else 0)
