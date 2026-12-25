extends SceneTree
func _init() -> void:
	var v := Basis.from_euler(Vector3(0.3, 0.5, 0.7), EULER_ORDER_XYZ) * (Vector3(1, 2, 3) * Vector3(1, 2, 3)) + Vector3(0.1, 0.2, 0.3)
	print("%.5f %.5f %.5f" % [v.x, v.y, v.z])
	Figure.load_data()
	for id in ["tfbucknaked", "tfglitterpants", "tfthrashbunny", ""]:
		var f := Figure.create(id, 3)
		var meshes := 0; var tris := 0
		for n in f.find_children("*", "MeshInstance3D", true, false):
			meshes += 1
			if n.mesh is ArrayMesh: tris += n.mesh.surface_get_array_len(0) / 3
		print(id, " joints ", f.joints.size(), " meshes ", meshes, " tris ", tris, " labels ", f.labels.size())
		var g := Sim.createGame(Sim.compileField(Sim.decodeField(JSON.parse_string(FileAccess.get_file_as_string("res://data/fields.json")).presets[0].code)), { players = 5, botsOnly = true }, 3)
		f.pose(g.agents[0], 0.016, 1.0, false, false)
		f.free()
	quit()
