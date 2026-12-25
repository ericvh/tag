extends SceneTree
# The real game with a second line to the relay, for tests (test/rooms-native.mjs): it evaluates the
# expressions sent to  vtest.<name>  and answers on  vtest.<name>.re . Only for a relay on this machine.
#   godot --headless --xr-mode off --path native --script tests/room_driver.gd -- --name=Nat --relay=ws://localhost:9222
var line := Nats.new()
var main: Node

func _initialize() -> void:
	var name := ""
	var url := ""
	for a in OS.get_cmdline_user_args():
		if a.begins_with("--name="): name = a.substr(7)
		if a.begins_with("--relay="): url = a.substr(8)
	if not (url.begins_with("ws://localhost:") or url.begins_with("ws://127.0.0.1:")):
		print("room_driver: only with a relay on this machine"); quit(1); return
	main = load("res://main.tscn").instantiate()
	root.add_child(main)
	line.subscribe("vtest." + name, func(_s: String, m) -> void:
		var e := Expression.new()
		var out = null
		var err := ""
		if e.parse(m.x, ["main", "rooms", "me", "g"]) != OK: err = e.get_error_text()
		else:
			out = e.execute([main, main.rooms, main.me, main.g], main)
			if e.has_execute_failed(): err = e.get_error_text()
		line.publish("vtest.%s.re" % name, { id = m.id, v = out, err = err }))
	line.connect_to(url)

func _process(_dt: float) -> bool:
	line.poll()
	return false
