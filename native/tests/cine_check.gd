extends SceneTree
# The cinematic look beside the plain one, in pictures and numbers. It has to be drawn, so it is run by hand:
#   xvfb-run godot --rendering-driver opengl3 --xr-mode off --path native --script tests/cine_check.gd -- --check --shot-dir=/tmp/shots
# It checks that what the fog has swallowed is exactly the colour of the sky behind it, in every direction, and
# finds how far off a person is lost in the dark in both looks, at each darkness.
var main
var bad := 0

func _init() -> void: _run.call_deferred()
func frames(n: int) -> void:
	for i in n: await process_frame
func check(what: String, ok: bool) -> void:
	print("ok   " if ok else "FAIL ", what)
	if not ok: bad += 1
func grab() -> Image:
	await frames(4)
	return root.get_texture().get_image()
func shot(name: String) -> void:
	for a in OS.get_cmdline_user_args():
		if a.begins_with("--shot-dir="): (await grab()).save_png(a.get_slice("=", 1) + "/" + name + ".png")

## The most any pixel in the middle of the picture differs, out of 765.
static func differs(a: Image, b: Image) -> int:
	var worst := 0
	var w := a.get_width()
	var h := a.get_height()
	for y in range(h / 4, h * 3 / 4, 2):
		for x in range(w / 3, w * 2 / 3, 2):
			var p := a.get_pixel(x, y)
			var q := b.get_pixel(x, y)
			worst = maxi(worst, roundi((absf(p.r - q.r) + absf(p.g - q.g) + absf(p.b - q.b)) * 255))
	return worst

func look(yaw: float, high: bool) -> void:
	var me = main.me
	if high: me.x = 0.0; me.z = 0.0; me.y = 40.0
	me.yaw = yaw; main.yaw = yaw; main.pitch = 0.0
	for a in main.g.agents:
		if a != me: a.x = 300.0; a.z = 300.0

func _run() -> void:
	main = load("res://main.tscn").instantiate()
	root.add_child(main)
	await frames(3)
	main.menu.close()
	var wall := MeshInstance3D.new()
	var box := BoxMesh.new(); box.size = Vector3(6, 6, 0.2); wall.mesh = box
	var wm := StandardMaterial3D.new(); wm.albedo_color = Color.WHITE; wall.material_override = wm
	main.add_child(wall); wall.visible = false
	var moonward := atan2(-0.45, -0.64)
	var quick := OS.get_cmdline_user_args().has("--quick")        # pictures only, of one darkness
	for dark in (["moonlit"] if quick else ["moonlit", "dark", "pitch"]):
		main.dark = dark; main.start_as = "human"; main.hightower = "off"; main.players = 8; main.field_i = 0
		main.start_game(); await frames(3)
		if main.card != null: main.card.queue_free(); main.card = null
		main.g.t = main.g.playAt; main.g.called = true; main.g.phase = "place"; await frames(3)
		main.paused = true
		var home := Vector3(main.me.x, main.me.y, main.me.z)
		var end: float = main.FOG_END[dark]
		var lost := {}
		for mode in ["plain", "cinematic"]:
			Cine.use(mode == "cinematic", main.env, main.scenery)
			main.env.fog_depth_end = end
			var worst := 0
			var far := 0.0
			for q in ([] if quick else [["towards the moon", moonward], ["away from it", moonward + PI], ["across", moonward + PI / 2]]):
				look(q[1], true)
				var d := Vector3(sin(q[1]), 0, cos(q[1]))
				wall.visible = false
				for n in main.scenery.in_sky: n.visible = false      # they are behind the wall, and hiding them is no fault of the fog
				var bare := await grab()
				# something white, just past where the fog is complete, must not show at all
				wall.visible = true; wall.position = Vector3(0, 41.6, 0) + d * (end + 0.6); wall.rotation.y = q[1]
				worst = maxi(worst, differs(await grab(), bare))
				wall.visible = false
				for n in main.scenery.in_sky: n.visible = true
				var empty := await grab()
				# and a person: the nearest distance at which they change no pixel by more than 6 in 765
				var b = main.g.agents[1]
				var lo := 2.0
				var hi := end + 2.0
				for i in 7:
					var mid := (lo + hi) / 2
					b.x = d.x * mid; b.z = d.z * mid; b.y = 40.7; b.yaw = q[1] + PI; b.grounded = false
					if differs(await grab(), empty) > 6: lo = mid
					else: hi = mid
				far = maxf(far, hi)
				b.x = 300.0; b.z = 300.0
			lost[mode] = far
			if not quick: check("%s, %s: what the fog has swallowed cannot be told from the sky (off by %d in 765)" % [dark, mode, worst], worst <= 3)
			# the same view from where a player stands, with four people in front
			var me = main.me
			me.x = home.x; me.y = home.y; me.z = home.z; look(0.5, false)
			var i := 0
			for a in main.g.agents:
				if a == me: continue
				var dist := 2.2 + i * 2.4
				var side := (1 if i % 2 else -1) * (0.5 + i * 0.25)
				a.x = me.x + sin(0.5) * dist + cos(0.5) * side; a.z = me.z + cos(0.5) * dist - sin(0.5) * side; a.y = me.y; a.yaw = 0.5 + PI + (i - 2) * 0.3; a.grounded = true
				i += 1
				if i > 4: break
			await frames(3)
			print("cost %s %s: %d draw calls, %d objects" % [dark, mode, RenderingServer.get_rendering_info(RenderingServer.RENDERING_INFO_TOTAL_DRAW_CALLS_IN_FRAME), RenderingServer.get_rendering_info(RenderingServer.RENDERING_INFO_TOTAL_OBJECTS_IN_FRAME)])
			await shot("cine-%s-%s" % [dark, mode])
		if not quick: check("%s: a person is lost at %.1f m plain, %.1f m cinematic" % [dark, lost.plain, lost.cinematic], absf(lost.plain - lost.cinematic) <= lost.plain * 0.1)
		main.end_game(); await frames(2)
	Cine.use(true, main.env, main.scenery)
	await shot("cine-lobby-cinematic")
	Cine.use(false, main.env, main.scenery)
	await shot("cine-lobby-plain")
	print("cine_check: ", "all good" if bad == 0 else "%d failed" % bad)
	quit(1 if bad else 0)
