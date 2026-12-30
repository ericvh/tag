extends SceneTree
# Figures as native/world/figure_parts.gd builds them, for test/figures-parity.mjs to compare.
func _init() -> void:
	var args := OS.get_cmdline_user_args()
	var out := []
	for q in JSON.parse_string(FileAccess.get_file_as_string(args[0])):
		out.append(FigureParts.build(CastKit.clean_look(q.look) if q.look != null else null, int(q.num)))
	var f := FileAccess.open(args[1], FileAccess.WRITE)
	f.store_string(JSON.stringify(out, "", false, true)); f.close()
	quit()
