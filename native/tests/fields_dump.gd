extends SceneTree
# What the native game makes of fields, to be compared with the web game's by test/fields-parity.mjs.
# Reads a file of codes, one to a line; writes one line for each, then the generator's fields.
func _init() -> void:
	var args := OS.get_cmdline_user_args()
	var out := PackedStringArray()
	for code in FileAccess.get_file_as_string(args[0]).split("\n", false):
		var f := Sim.decodeField(code)
		if f.has("error"):
			out.append("bad " + f.error); continue
		var s := FieldKit.stats(Sim.compileField(f))
		out.append(FieldKit.encodeField(f))
		out.append("%d %d %d %d %d %d %d %d %d" % [s.wood, s.groups, s.mainSize, s.crypt, s.sealed, s.spawn, s.pockets, s.entries, s.groundSlides])
		for p in FieldKit.problems(s, 14): out.append("%s %s" % ["fatal" if p.fatal else "note", p.text])
	for i in int(args[1]): out.append(FieldKit.encodeField(FieldKit.generateField(i * 7368787 + 5)))
	var t0 := Time.get_ticks_msec()
	var worst := 0
	for i in int(args[2]):
		var t1 := Time.get_ticks_msec()
		out.append(FieldKit.encodeField(FieldKit.generatePlayable(i * 49979687 + 9)))
		worst = maxi(worst, Time.get_ticks_msec() - t1)
	var fa := FileAccess.open(args[3], FileAccess.WRITE)
	fa.store_string("\n".join(out) + "\n"); fa.close()
	print("random playable field: %d ms on average, %d at worst" % [(Time.get_ticks_msec() - t0) / maxi(1, int(args[2])), worst])
	quit()
