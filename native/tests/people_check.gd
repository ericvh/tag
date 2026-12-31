extends SceneTree
# Realistic people: that everyone who can be one is made, stands on the ground, holds things in their hands, turns
# into a ghost, and gives way to the simple figure again; and what all that costs.
#   godot --headless --path native --script tests/people_check.gd
var bad := 0
func check(what: String, ok: bool) -> void:
	print("ok   " if ok else "FAIL ", what)
	if not ok: bad += 1

func _init() -> void: _run.call_deferred()
func _run() -> void:
	check("the people data is in the game", HumanKit.load_data())
	var base := CastKit.default_look()
	var asks := [{}, { sex = "f", hair = "bob", outfit = "tank", legs = "skirt", logo = { kind = "emblem", emblem = "skull" } }, { hair = "beanie", outfit = "long", logo = { kind = "text", text = "Night shift crew" }, glasses = true, skin = 3 }, { outfit = "none", hair = "mohawk", cape = true, mask = true },
		{ sex = "f", outfit = "none", hair = "pony", legs = "shorts", skin = 1 }, { sex = "m", outfit = "jacket", hair = "buzz", beard = "full", legs = "shorts", skin = 4 }, { sex = "f", outfit = "robe", hair = "braids", glasses = true, height = 150 }, { outfit = "layers", hair = "widehat", weight = 120, shield = "KEEP OUT", legs = "checker", beard = "chin" },
		{ outfit = "hoodie", hair = "hood", streamers = true, legs = "glitter", height = 204 }, { sex = "f", outfit = "trench", hair = "long", weight = 40 }, { hair = "bald", outfit = "tank", weight = 140, height = 140 }, { hair = "curly", legs = "shorts", fine = { age = 80, belly = 90, tone = "olive", hair = "short04", face = { jaw = 100 } } },
		{ creature = "bear", fur = 3 }]
	var world := Node3D.new(); root.add_child(world)
	var g := Sim.createGame(Sim.compileField(Sim.decodeField(JSON.parse_string(FileAccess.get_file_as_string("res://data/fields.json")).presets[0].code)), { players = 14, botsOnly = true }, 3)
	var figs: Array[Figure] = []
	for i in asks.size():
		var l := base.duplicate(true); l.merge(asks[i], true)
		var f := Figure.from_look(CastKit.clean_look(l), i + 1)
		world.add_child(f); f.want_person(); figs.append(f)
	var stranger := Figure.from_look(null, 7)
	world.add_child(stranger); stranger.want_person(); figs.append(stranger)
	check("nobody is a person before they have been worked out", figs.all(func(f): return f.person == null and f.joints.fig.visible))
	var t0 := Time.get_ticks_msec()
	People.finish()
	var took := Time.get_ticks_msec() - t0
	var people := figs.filter(func(f): return f.person != null)
	check("everyone who can be a person is one (%d of %d)" % [people.size(), figs.size()], people.size() == figs.size() - 1)
	check("a bear keeps the simple figure", figs[12].person == null and figs[12].joints.fig.visible)
	check("the simple figure is not drawn under a person", people.all(func(f): return not f.joints.fig.visible))
	var lo := 1 << 30; var hi := 0; var surfaces := 0
	for f in people:
		lo = mini(lo, f.person.triangles); hi = maxi(hi, f.person.triangles); surfaces = maxi(surfaces, f.person.body.mesh.get_surface_count())
	check("a person is between 12,000 and 26,000 triangles (%d to %d) in at most 6 surfaces (%d)" % [lo, hi, surfaces], lo > 12000 and hi < 26000 and surfaces <= 6)
	check("with a skeleton of 52 bones", people.all(func(f): return f.person.skel.get_bone_count() == 52))
	check("someone with nothing on wears only shoes, and the censor's bars", figs[3].person._surf.has("cloth") and figs[4].person._surf.has("cloth") and not figs[3].person.signs.is_empty())
	check("the shield went with the person", figs[7].shield() == null and figs[7].person.shield_home.get_child_count() == 1)

	# standing, walking, crouching: the lower foot is on the ground, whatever their build
	var worst := 0.0
	for mode in 4:
		for step in 40:
			for i in people.size():
				var f: Figure = people[i]
				var a: Sim.Agent = g.agents[i]
				a.x = i; a.y = 0.0; a.z = 0.0; a.yaw = 0.3; a.moving = mode == 1 or mode == 2; a.running = mode == 2; a.post = 1 if mode == 3 else 0
				f.pose(a, 0.03, step * 0.03, false, false)
		for f in people:
			var p: Person = f.person
			var low := 9.0
			for s in ["Left", "Right"]: low = minf(low, minf(p.skel.get_bone_global_pose(p._i[s + "Foot"]).origin.y - p._heel, p.skel.get_bone_global_pose(p._i[s + "ToeBase"]).origin.y - p._toe))
			worst = maxf(worst, absf(low))
	check("feet are on the ground standing, walking, running and crouching (within %.1f mm)" % (worst * 1000), worst < 0.004)
	# lying down, hanging: nothing is not a number
	var sound := true
	for mode in 2:
		for step in 30:
			for i in people.size():
				var a: Sim.Agent = g.agents[i]
				a.post = 2 if mode == 0 else 0; a.hang = mode == 1; a.moving = step > 15
				people[i].pose(a, 0.03, step * 0.03, true, false)
		for f in people:
			for b in f.person.skel.get_bone_count():
				if not f.person.skel.get_bone_global_pose(b).is_finite(): sound = false
	check("lying down and hanging leave every bone somewhere", sound)
	check("with identities shown, eyes glow", people[0].person.glow[0].visible and people[0].person.glow[0].material_override == people[0].eye_mat)
	# something held is in the hand
	var a0: Sim.Agent = g.agents[0]
	a0.post = 0; a0.hang = false; a0.moving = false; a0.held = [g.weapons[0]]
	for step in 20: people[0].pose(a0, 0.03, 0.0, false, false)
	var hand: Vector3 = people[0].person.skel.get_bone_global_pose(people[0].person._i["LeftHand"]).origin
	check("what is held hangs in the hand, which has closed round it", people[0].hold(1) == people[0].person.grips[1] and people[0].hold(1).position.distance_to(hand) < 0.12 and people[0].person._fist[1] and not people[0].person._fist[0])
	a0.held = []
	# ghosts
	a0.ghost = true; people[0].pose(a0, 0.03, 0.0, false, false)
	check("a ghost is pale and seen through", people[0].person.ghost and people[0].person.body.get_surface_override_material(0) is StandardMaterial3D)
	a0.ghost = false

	# what it costs
	var n := 0
	var t1 := Time.get_ticks_usec()
	for step in 200:
		for i in people.size():
			people[i].person.follow(people[i], g.agents[i], 2.0); n += 1
	var each := float(Time.get_ticks_usec() - t1) / n
	print("cost: %d people worked out in %d ms (%.0f ms each, on another thread); following a figure takes %.0f microseconds a person a frame" % [people.size(), took, float(took) / people.size(), each])

	# back to simple figures, and back again without working anyone out twice
	var was: Person = figs[1].person
	var made := People.made
	figs[1].drop_person(); figs[7].drop_person()
	check("the simple figure comes back, shield and all", figs[1].person == null and figs[1].joints.fig.visible and figs[7].shield() != null)
	figs[1].want_person()
	check("someone who has been here before is back at once", figs[1].person == was and People.made == made and People.waiting() == 0)
	People.on = false
	figs[7].want_person(); People.finish()
	check("with simple figures chosen nobody is worked out", figs[7].person == null and People.made == made)
	People.on = true
	print("people check: ", "FAILED (%d)" % bad if bad else "all good")
	quit(1 if bad else 0)
