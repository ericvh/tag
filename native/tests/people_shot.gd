extends SceneTree
# A picture of realistic people, built on the device:
#   xvfb-run godot --rendering-driver opengl3 --path native --script tests/people_shot.gd -- out.png [close|face|poses|cast] [simple]
func _init() -> void: _run.call_deferred()
func _run() -> void:
	var args := OS.get_cmdline_user_args()
	var what: String = args[1] if args.size() > 1 else ""
	var world := Node3D.new(); root.add_child(world)
	var env := WorldEnvironment.new(); env.environment = Environment.new()
	env.environment.background_mode = Environment.BG_COLOR; env.environment.background_color = Color("33405f")
	env.environment.ambient_light_source = Environment.AMBIENT_SOURCE_COLOR; env.environment.ambient_light_color = Color.WHITE; env.environment.ambient_light_energy = 0.9
	world.add_child(env)
	var sun := DirectionalLight3D.new(); sun.rotation = Vector3(-0.6, 0.4, 0); world.add_child(sun)
	var base := CastKit.default_look()
	var asks := [{}, { sex = "f", hair = "bob", outfit = "tank", legs = "skirt", logo = { kind = "emblem", emblem = "skull" } }, { hair = "beanie", outfit = "long", logo = { kind = "text", text = "Night shift crew" }, glasses = true, skin = 3 }, { outfit = "none", hair = "mohawk", cape = true, mask = true },
		{ sex = "f", outfit = "tank", hair = "pony", legs = "shorts", skin = 1, hairColor = 0 }, { sex = "m", outfit = "jacket", hair = "buzz", beard = "full", legs = "shorts", skin = 4 }, { sex = "f", outfit = "robe", hair = "braids", glasses = true, height = 150 }, { outfit = "layers", hair = "widehat", weight = 120, shield = "KEEP OUT", legs = "checker", beard = "chin" }, { outfit = "hoodie", hair = "hood", streamers = true, legs = "glitter", height = 204 }, { sex = "f", outfit = "trench", hair = "long", hairColor = 7, skin = 7 }]
	if what == "close": asks = asks.slice(0, 4)
	if what == "face": asks = [asks[0], asks[1], asks[5]]
	var figs := []
	var g := Sim.createGame(Sim.compileField(Sim.decodeField(JSON.parse_string(FileAccess.get_file_as_string("res://data/fields.json")).presets[0].code)), { players = 12, botsOnly = true }, 3)
	People.on = not args.has("simple")
	if what == "cast":
		asks = []
		for c in CastKit.teams()[0].members: asks.append(c.look)
	for i in asks.size():
		var l := base.duplicate(true); l.merge(asks[i], true)
		l = CastKit.clean_look(l)
		var f := Figure.from_look(l, i + 1)
		world.add_child(f); f.want_person(); figs.append(f)
	var t0 := Time.get_ticks_msec()
	People.finish()
	print("people made: ", People.made, " in ", Time.get_ticks_msec() - t0, " ms")
	var wide := 0.55 if what == "close" else (0.3 if what == "face" else 0.85)
	for step in 30:
		for i in figs.size():
			var a: Sim.Agent = g.agents[i]
			a.x = (i - (figs.size() - 1) / 2.0) * wide; a.y = 0.0; a.z = 0.0; a.yaw = 0.0; a.post = 0; a.moving = false; a.running = false; a.stun = 0.0
			if what == "poses":
				a.yaw = 0.6
				match i:
					1: a.moving = true
					2: a.moving = true; a.running = true
					3: a.post = 1
					4: a.post = 2
					5: a.post = 1; a.moving = true
					6: a.stun = 3.0
					7: a.shield = true
					8: a.reachT = 0.15
					9: a.hang = true; a.y = 0.4
			figs[i].pose(a, 0.05, step * 0.05, i % 4 == 1, false)
	var cam := Camera3D.new(); world.add_child(cam); cam.fov = 48; cam.make_current()
	cam.position = Vector3(0, 1.55, 1.25) if what == "close" else Vector3(0, 1.0, 0.47 * asks.size())
	if what == "face": cam.position = Vector3(0, 1.62, 0.55)
	if what == "poses": cam.position = Vector3(0, 1.3, 5.2); cam.look_at(Vector3(0, 0.8, 0))
	for i in 6: await process_frame
	for f in figs:
		if f.person != null: print(f.num, " triangles ", f.person.triangles, " surfaces ", f.person.body.mesh.get_surface_count())
	root.get_texture().get_image().save_png(args[0]); quit()
