extends SceneTree
func _init() -> void:
  var codes: Dictionary = JSON.parse_string(FileAccess.get_file_as_string("res://data/fields.json"))
  var f := Sim.decodeField(codes.presets[0].code)
  var F := Sim.compileField(f)
  print("nodes ", F.nodes.size(), " entries ", F.entries.size())
  var g := Sim.createGame(F, { players = 8, botsOnly = true, skill = "normal", conceal = true, sunrise = 120, dark = "dark" }, 5)
  var t0 := Time.get_ticks_usec()
  for i in 6000: Sim.stepGame(g, 1.0 / 60)
  print("phase ", g.phase, " t ", g.t, " usec/step ", (Time.get_ticks_usec() - t0) / 6000.0)
  quit()
