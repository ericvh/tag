extends SceneTree
# The same trace as test/trace.mjs, from the GDScript port:
#   godot --headless --path native --script tests/trace.gd -- <field index> <seed> <players> <steps>
func f3(v: float) -> String:
	var s := "%.3f" % (roundf(v * 1000) / 1000)
	return "0.000" if s == "-0.000" else s

func _init() -> void:
	var args := OS.get_cmdline_user_args()
	var fi := int(args[0]); var sd := int(args[1]); var players := int(args[2]); var steps := int(args[3])
	var pseed := int(args[4]) if args.size() > 4 else 0   # with a fifth number, agent 0 is a player fed made-up input
	var gseed := int(args[5]) if args.size() > 5 else 0   # with a sixth, agent 1 is a guest who reports made-up positions, as in a room
	var data: Dictionary = JSON.parse_string(FileAccess.get_file_as_string("res://data/fields.json"))
	var all: Array = data.presets + data.random
	var F := Sim.compileField(Sim.decodeField(all[fi].code))
	var g := Sim.createGame(F, { players = players, botsOnly = pseed == 0, humans = 2 if gseed else 1, startAs = "vampire" if pseed % 2 else "human", skill = "normal", conceal = true, sunrise = 120, dark = "dark", hightower = "npc" if fi % 2 else "off" }, sd)
	var nums := []
	for a in g.agents: nums.append(str(a.num))
	var out := PackedStringArray(["nodes %d entries %d head %d nums %s" % [F.nodes.size(), F.entries.size(), g.head, ",".join(nums)]])
	var pr := Sim.Rng.new(pseed if pseed else 1)
	var yaw := 0.0; var mag := 0.0; var run := false; var sneak := false
	var gr := Sim.Rng.new(gseed if gseed else 1)
	var i := 1
	while i <= steps and g.phase != "over":
		var inp = null
		if pseed:
			if i % 20 == 1:
				yaw = pr.next() * 6.283; mag = 3.2 if pr.next() < 0.8 else 0.0; run = pr.next() < 0.3; sneak = pr.next() < 0.15
			var r := []
			for k in 9: r.append(pr.next())
			inp = { yaw = yaw, wx = sin(yaw) * mag, wz = cos(yaw) * mag, run = run, sneak = sneak, ready = true, anyHand = true, jump = r[0] < 0.03, lower = r[1] < 0.01, use = r[2] < 0.05, grab = 0 if r[3] < 0.03 else null,
				invoke = r[4] < 0.005, count = r[5] < 0.002, snatch = r[6] < 0.01, mes = r[7] < 0.01, bat = yaw if r[8] < 0.005 else null }
		if gseed:
			var r := []
			for k in 12: r.append(gr.next())
			var a: Sim.Agent = g.agents[1]
			var cling: bool = r[6] < 0.05
			var pos := { x = a.x + (r[0] - 0.5) * 0.4, y = maxf(0.0, a.y + ((r[2] - 0.5) * 1.5 if r[1] < 0.1 else 0.0)), z = a.z + (r[3] - 0.5) * 0.4 }
			inp = { byId = { 0: inp if inp != null else {}, 1: { pos = pos, tp = a.tp + 1 if r[4] < 0.05 else a.tp, yaw = r[5] * 6.283, layer = null if r[7] < 0.5 else int((r[7] - 0.5) * 8) - 1, post = int(r[8] * 3), moving = r[9] < 0.7, running = r[9] < 0.2, sneakNow = r[9] > 0.9, onBars = r[6] > 0.95, clingLip = 1.5 if cling else null, clingD = int(r[2] * 4) if cling else 0,
				ready = true, use = r[10] < 0.1, count = r[10] > 0.999, snatch = r[11] < 0.01, mes = r[11] > 0.99, grab = 0 if r[11] > 0.5 and r[11] < 0.55 else null, anyHand = true, invoke = r[10] > 0.9 and r[10] < 0.92 } } }
		Sim.stepGame(g, 1.0 / 60, inp)
		if i % 120 == 0: Sim.botCounts(g)
		for e in g.events:
			var second = e.get("b", e.get("by", e.get("kind", e.get("n", ""))))
			out.append(("%d ev %s %s %s" % [i, e.type, str(e.get("a", "")), str(second)]).strip_edges(false, true))
		g.events.clear()
		if i % 30 == 0:
			var parts := []
			for a in g.agents: parts.append("%s%d%d%s%s%s%s %s %s %s %s" % [a.role[0], a.post, a.layer, "C" if a.cling != null else "", "M" if a.climb != null else "", "B" if a.onBars else "", "S" if a.stun > 0 else "", f3(a.stam), f3(a.x), f3(a.y), f3(a.z)])
			out.append("%d %s %s" % [i, g.phase, " | ".join(parts)])
		i += 1
	out.append("end %s %s t %s" % [g.phase, g.over.result if g.over != null else "-", f3(g.t)])
	print("\n".join(out))
	quit()
