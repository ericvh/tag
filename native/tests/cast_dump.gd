extends SceneTree
# What the native game makes of cast codes, for test/cast-parity.mjs to compare.
func _init() -> void:
	var args := OS.get_cmdline_user_args()
	var d: Dictionary = JSON.parse_string(FileAccess.get_file_as_string(args[0]))
	var out := { casts = [], codes = [], bad = [], strangers = [] }
	for code in d.codes:
		var got := CastKit.decode_cast(code)
		out.casts.append(got.get("cast", [])); out.codes.append(CastKit.encode_cast(got.get("cast", [])))
	for code in d.bad: out.bad.append(CastKit.decode_cast(code).get("error", "accepted"))
	for n in 100: out.strangers.append(CastKit.look_for(n))
	var f := FileAccess.open(args[1], FileAccess.WRITE)
	f.store_string(JSON.stringify(out)); f.close()
	quit()
