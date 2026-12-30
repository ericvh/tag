extends SceneTree
# People as native/people works them out, for test/people-parity.mjs to compare with the web game's.
func _init() -> void:
	var args := OS.get_cmdline_user_args()
	var out := []
	HumanKit.load_data()
	for q in JSON.parse_string(FileAccess.get_file_as_string(args[0])):
		var L: Dictionary = CastKit.clean_look(q.look) if q.look != null else CastKit.look_for(int(q.num))
		var p := HumanKit.look_to_person(L, int(q.num))
		var look := HumanKit.clean(p.look)
		var fit := HumanKit.Fit.new(HumanKit.config(look))
		var mass := fit.build_for(L.weight * ((1.08 if L.outfit == "layers" else 1.0) * 1.05), look.height)
		var h := fit.height_for(mass, look.height)
		var P := fit.finish(mass, h[0])
		var pts := []
		for i in range(0, P.size(), 479): pts.append_array([P[i].x * h[1], P[i].y * h[1], P[i].z * h[1]])
		out.append({ look = p.look, garments = p.garments, mass = mass, slider = h[0], scale = h[1], skin = fit.c.skin, pts = pts })
	var f := FileAccess.open(args[1], FileAccess.WRITE)
	f.store_string(JSON.stringify(out, "", false, true)); f.close()
	quit()
