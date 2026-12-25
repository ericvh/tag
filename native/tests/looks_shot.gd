extends SceneTree
# A picture of made-up looks, built on the device:  xvfb-run godot --rendering-driver opengl3 --path native --script tests/looks_shot.gd -- out.png
func _init() -> void: _run.call_deferred()
func _run() -> void:
	var world := Node3D.new(); root.add_child(world)
	var env := WorldEnvironment.new(); env.environment = Environment.new()
	env.environment.background_mode = Environment.BG_COLOR; env.environment.background_color = Color("33405f")
	env.environment.ambient_light_source = Environment.AMBIENT_SOURCE_COLOR; env.environment.ambient_light_color = Color.WHITE; env.environment.ambient_light_energy = 0.9
	world.add_child(env)
	var sun := DirectionalLight3D.new(); sun.rotation = Vector3(-0.6, 0.4, 0); world.add_child(sun)
	var base := CastKit.default_look()
	var asks := [{}, { sex = "f", hair = "bob", outfit = "tank", legs = "skirt", logo = { kind = "emblem", emblem = "skull" } }, { hair = "beanie", outfit = "long", logo = { kind = "text", text = "Night shift crew" } }, { outfit = "none", hair = "mohawk", cape = true, mask = true },
		{ creature = "bear", fur = 3, outfit = "tee", logo = { kind = "emblem", emblem = "bolt" } }, { creature = "bunny", fur = 7, outfit = "none" }, { sex = "f", outfit = "robe", hair = "braids", glasses = true, height = 150 }, { outfit = "layers", hair = "widehat", weight = 120, shield = "KEEP OUT", legs = "checker" }, { outfit = "hoodie", hair = "hood", streamers = true, legs = "glitter", height = 204 }]
	for i in asks.size():
		var l := base.duplicate(true); l.merge(asks[i], true)
		var f := Figure.from_look(CastKit.clean_look(l), i + 1)
		f.position = Vector3((i - 4) * 0.85, 0, 0); world.add_child(f)
	var cam := Camera3D.new(); world.add_child(cam); cam.position = Vector3(0, 1.1, 4.6); cam.fov = 48; cam.make_current()
	for i in 6: await process_frame
	root.get_texture().get_image().save_png(OS.get_cmdline_user_args()[0]); quit()
