extends SceneTree
# Plays the headset controls with a make-believe headset: two controller trackers and a head, moved from here.
#   godot --headless --path native --script tests/xr_check.gd -- --check --panel [--shot-dir=/tmp]
var main
var bad := 0
var ctl: Array[XRControllerTracker] = []

func _init() -> void: _run.call_deferred()

func frames(n: int) -> void:
	for i in n: await process_frame

func secs(t: float) -> void:
	var until: float = main.now + t
	while main.now < until: await process_frame

func check(what: String, ok: bool) -> void:
	print("ok   " if ok else "FAIL ", what)
	if not ok: bad += 1

func shot(name: String) -> void:
	for a in OS.get_cmdline_user_args():
		if a.begins_with("--shot-dir="):
			await frames(3)
			root.get_texture().get_image().save_png(a.get_slice("=", 1) + "/" + name + ".png")

## Put a hand somewhere in the room (metres, from the middle of the play space), pointing along dir.
func hand(i: int, at: Vector3, dir := Vector3(0, 1.4, -1)) -> void:
	var t := Transform3D(Basis.looking_at(dir.normalized(), Vector3.UP), at)
	for p in ["grip", "aim"]: ctl[i].set_pose(p, t, Vector3.ZERO, Vector3.ZERO, XRPose.XR_TRACKING_CONFIDENCE_HIGH)

func world_hand(i: int, at: Vector3) -> void: hand(i, main.origin.global_transform.affine_inverse() * at)

func press(i: int, key: String, hold := 3) -> void:
	ctl[i].set_input(key, true if not key in ["trigger", "grip"] else 1.0); await frames(hold)
	ctl[i].set_input(key, false if not key in ["trigger", "grip"] else 0.0); await frames(2)

func stick(i: int, v: Vector2, n := 3) -> void:
	ctl[i].set_input("primary", v); await frames(n)
	ctl[i].set_input("primary", Vector2.ZERO); await frames(2)

func put(c: int, y := -1.0) -> void:                 # stand the player on a cell
	var me: Sim.Agent = main.me
	me.x = Sim.cellX(main.F, c); me.z = Sim.cellZ(main.F, c); me.y = Sim.surfH(main.F, me.x, me.z) if y < 0 else y
	me.vx = 0; me.vz = 0; me.vy = 0; me.climb = null; me.cling = null; me.stun = 0.0; me.grounded = true; me.layer = -1; me.post = 0; me.room = 1e9; me.duck = 0.0
	main.duck_steps = 0

## Every action the game reads must be bound for the Steam Frame's controllers, on the hand it is read from, to inputs they have.
func _frame_profile() -> void:
	var path := "/interaction_profiles/valve/frame_controller_valve"
	var map: OpenXRActionMap = load("res://openxr_action_map.tres")
	var p := map.find_interaction_profile(path)
	check("the action map has the Steam Frame's controllers", p != null)
	if p == null: return
	var got := {}
	for i in p.get_binding_count():
		var b := p.get_binding(i)
		var hand_i := 0 if b.binding_path.begins_with("/user/hand/left/") else 1
		if not map.get_action_set(0).actions.has(b.action): check("  %s is an action in the set" % b.binding_path, false)
		got["%d %s" % [hand_i, b.action.resource_name]] = b.binding_path
	var need := ["0 menu_button", "0 ax_button", "0 by_button", "1 ax_button", "1 by_button", "1 x_button", "1 y_button", "1 start_button"]
	for i in 2:
		for k in ["trigger", "grip", "primary", "primary_click", "grip_pose", "aim_pose", "haptic"]: need.append("%d %s" % [i, k])
	var lost := need.filter(func(k): return not got.has(k))
	check("everything the game reads is bound for them" + ("" if lost.is_empty() else ", but not: " + ", ".join(lost)), lost.is_empty())

func _run() -> void:
	for i in 2:
		var c := XRControllerTracker.new()
		c.name = "left_hand" if i == 0 else "right_hand"
		c.type = XRServer.TRACKER_CONTROLLER
		c.hand = XRPositionalTracker.TRACKER_HAND_LEFT if i == 0 else XRPositionalTracker.TRACKER_HAND_RIGHT
		XRServer.add_tracker(c); ctl.append(c)
	for a in OS.get_cmdline_user_args():
		if a.begins_with("--seed="): seed(int(a.get_slice("=", 1)))
	main = load("res://main.tscn").instantiate()
	root.add_child(main)
	main.xr = true
	for h in main.hands: h.visible = true
	main.cam.position = Vector3(0, 1.65, 0)
	hand(0, Vector3(-0.22, 1.2, -0.35)); hand(1, Vector3(0.22, 1.2, -0.35))
	await frames(5)
	check("controllers are seen", main.hands[1].get_has_tracking_data())
	# a hatch to try: the first field that has one
	for i in main.fields.size():
		var F: Dictionary = Sim.compileField(Sim.decodeField(main.fields[i].code))
		if (F.hatch as PackedByteArray).has(1): main.field_i = i; break
	main._show_field(); main.dark = "moonlit"; main.start_as = "human"
	main.start_game(); await secs(0.4)
	await shot("xr-card")
	await press(1, "trigger"); main.g.t = Sim.DEAL_T; await frames(3)
	check("hiding", main.g.phase == "place")
	await press(1, "trigger"); check("a trigger says ready", main.me.ready)
	var me: Sim.Agent = main.me
	var x0 := me.x; var z0 := me.z; var y0: float = main.yaw
	await stick(1, Vector2(1, 0)); check("the right stick turns by 30 degrees", absf(absf(Sim.angDiff(main.yaw, y0)) - PI / 6) < 0.02)
	ctl[0].set_input("primary", Vector2(0, 1)); await secs(0.4); ctl[0].set_input("primary", Vector2.ZERO); await frames(2)
	check("the left stick walks", Sim.hyp(me.x - x0, me.z - z0) > 0.3 or me.stun > 0)
	# comfort: other ways of turning, and the sticks the other way round
	main.turning = "45"; y0 = main.yaw
	await stick(1, Vector2(-1, 0)); check("or by 45", absf(absf(Sim.angDiff(main.yaw, y0)) - PI / 4) < 0.02)
	main.turning = "smooth"; y0 = main.yaw
	ctl[1].set_input("primary", Vector2(1, 0)); await frames(2)
	var part: float = Sim.angDiff(main.yaw, y0)
	await frames(2); ctl[1].set_input("primary", Vector2.ZERO); await frames(2)
	check("or smoothly, for as long as the stick is held", part < -0.001 and absf(Sim.angDiff(main.yaw, y0) - part) > 0.001)
	main.turning = "30"; main.lefty = true; y0 = main.yaw; x0 = me.x; z0 = me.z; me.stun = 0.0
	await stick(0, Vector2(1, 0)); check("sticks swapped: the left one turns", absf(absf(Sim.angDiff(main.yaw, y0)) - PI / 6) < 0.02)
	ctl[1].set_input("primary", Vector2(0, 1)); await secs(0.4); ctl[1].set_input("primary", Vector2.ZERO); await frames(2)
	check("and the right one walks", Sim.hyp(me.x - x0, me.z - z0) > 0.3 or me.stun > 0)
	main.lefty = false
	# a hatch, down and up again
	var hc: int = (main.F.hatch as PackedByteArray).find(1)
	put(hc); await frames(4)
	await stick(1, Vector2(0, -1)); await secs(1.4)
	check("right stick down goes down a hatch", me.layer >= 0)
	await shot("xr-catacomb")
	for i in 3:
		if me.layer >= 0: await stick(1, Vector2(0, 1)); await secs(1.4)
	check("right stick up comes back up", me.layer < 0)
	# crouching for real
	put(hc); await frames(3)
	main.cam.position.y = 0.95; await secs(0.4); check("a real crouch is a crouch", me.post == 1)
	main.cam.position.y = 1.65; await secs(0.4); check("and standing up is standing", me.post == 0)
	# sitting down
	main.seated = true; main.cam.position.y = 1.15; await frames(2)
	main.set_height(); await secs(0.4)
	check("sitting up straight is standing in the game", me.post == 0 and absf(main.sit_h - 1.15) < 0.01)
	check("and the eyes are at standing height", absf(main.cam.global_position.y - (me.y + Sim.POST_EYE[0])) < 0.03)
	main.cam.position.y = 0.72; await secs(0.4); check("leaning down in the chair is a crouch", me.post == 1)
	main.lift_cm = 10; main.cam.position.y = 1.15; await secs(0.4)
	check("eye height can be raised", absf(main.cam.global_position.y - (me.y + Sim.POST_EYE[0] + 0.1)) < 0.03)
	main.lift_cm = 0; main.seated = false; main.cam.position.y = 1.65; await secs(0.3)
	check("standing again", me.post == 0 and absf(main.cam.global_position.y - (me.y + 1.65)) < 0.03)
	# your own body
	var mine: Figure = main.figures[me.id]
	check("you have a body below the neck, and no head in your eyes", mine.visible and not mine.joints.head.visible and not mine.joints.arm1.visible and mine.joints.leg0.is_visible_in_tree())
	var behind: Vector3 = mine.global_position - Vector3(me.x, me.y, me.z)
	check("it hangs just behind the eyes", behind.length() > 0.1 and behind.length() < 0.3 and behind.dot(Vector3(sin(me.yaw), 0, cos(me.yaw))) < 0)
	await shot("xr-body-setup"); main.cam.rotation.x = -1.2; await frames(3); await shot("xr-body"); main.cam.rotation.x = 0.0
	main.body = false; await frames(2); check("or not, if you would rather", not mine.visible); main.body = true
	# play begins
	for a: Sim.Agent in main.g.agents:
		if a != me: a.stun = 9999.0; a.x = 12.0 + a.id * 1.5; a.z = 16          # keep the others out of the way
	main.g.t = main.g.playAt; main.g.called = true; await frames(3)
	check("play", main.g.phase == "play")
	var w: Sim.Weapon = null
	for q in main.g.weapons:
		if q.kind == "stake" and w == null: w = q
	put(hc); w.x = me.x + 0.3; w.z = me.z; w.y = me.y; w.holder = null; w.fly = null; await frames(2)
	world_hand(1, Vector3(w.x, w.y + 0.3, w.z)); await press(1, "grip")
	check("grip picks up the stake", me.held.has(w) and w.hand == 1)
	hand(0, Vector3(-0.18, 1.45, -0.45)); hand(1, Vector3(0.18, 1.42, -0.45), Vector3(0.0, 1.0, -1.0)); await frames(10); await shot("xr-stake")
	# stab with the visible point
	var foe: Sim.Agent = main.g.agents[1]
	foe.role = "vampire"; foe.stun = 0.0; foe.grace = 0.0
	for k in 30:
		if foe.role == "human": break
		var tip: Vector3 = main.hands[1].global_position - main.hands[1].global_basis.z * WeaponModel.TIP
		var away := Vector2(tip.x - me.x, tip.z - me.z).normalized() * 0.2       # chest towards you, the point against it
		foe.x = tip.x + away.x; foe.z = tip.z + away.y; foe.y = tip.y - 1.2; foe.yaw = atan2(-away.x, -away.y); foe.stun = 0.0; me.tipCd = 0.0
		await frames(1)
	check("touching with the padded end stakes a vampire", foe.role == "human")
	check("and the stake has gone", not me.held.has(w))
	foe.x = 14; foe.z = 14; foe.stun = 9999.0
	# cover the eyes
	hand(0, Vector3(-0.05, 1.6, -0.15)); await frames(3); check("an empty hand before the face covers the eyes", me.shield)
	hand(0, Vector3(-0.22, 1.2, -0.35)); await frames(3); check("and away again does not", not me.shield)
	# climb: take hold of the deck edge beside the player and pull down
	var c2 := -1
	for c in main.F.n:
		if main.F.t[c] == Sim.T.DECK and main.F.l[c] >= 2 and main.F.fl[c] == null: c2 = c; break
	for q in main.g.weapons: q.x = 14.0; q.z = 14.0; q.fly = null
	if c2 >= 0:
		put(c2); await frames(3)
		var hold := Vector3(me.x, Sim.surfH(main.F, me.x, me.z), me.z)
		world_hand(1, hold); await secs(0.05); world_hand(1, hold); await frames(1)
		ctl[1].set_input("grip", 1.0); await frames(2)
		check("grip takes hold of a deck", main.grip[1])
		var y1 := me.y
		for k in 12:
			hand(1, ctl[1].get_pose("grip").transform.origin + Vector3(0, -0.03, 0)); await secs(0.03)
		check("pulling down lifts you", me.y > y1 + 0.2)
		ctl[1].set_input("grip", 0.0); await frames(3); check("letting go lets go", not main.grip[1])
	# a vampire's powers
	var warm: Color = main.gloves[1].skin
	Sim.turn(main.g, me, "vampire", foe); me.grace = 0.0; hand(1, Vector3(0.22, 1.2, -0.35))
	await frames(3); check("a vampire's hands go pale", main.gloves[1].skin != warm)
	await shot("xr-vampire-hands")
	# far out in the black, nobody is drawn
	var fx := foe.x
	foe.x = 300.0; await frames(2); check("someone beyond the dark is not drawn", not main.figures[foe.id].visible)
	foe.x = me.x + 2.0; await frames(2); check("and is again when near", main.figures[foe.id].visible); foe.x = fx
	main.show_meter = true; await secs(1.2); check("the frame rate can be shown", " fps" in main.meter.line and "draws" in main.meter.line)
	main.show_meter = false
	put(hc); await frames(3)
	await press(1, "primary_click"); check("the right stick clicked calls a count", main.g.count != null or main.g.phase == "over" or main.log_lines.size() > 0)
	await press(0, "ax_button"); check("X tries to snatch", main.log_lines.any(func(q): return "snatch" in q[0].to_lower()) or not me.powers.snatch)
	await press(0, "menu_button"); check("the menu button is a time out", main.paused and main.menu.is_open)
	hand(1, Vector3(0.15, 1.35, -0.2), Vector3(0.0, 0.0, -1)); await frames(4)
	await shot("xr-pause")
	main.resume(); await frames(3)
	# a Steam Frame: X, Y and Menu are on the right hand
	main.log_lines.clear(); main.now += 60.0
	await press(1, "start_button"); check("the right menu button is a time out too", main.paused and main.menu.is_open)
	main.resume(); await frames(3)
	check("Quest controllers are not taken for a Steam Frame's", not main.frame_pads())
	ctl[1].profile = "/interaction_profiles/valve/frame_controller_valve"; check("a Steam Frame's controllers are known", main.frame_pads())
	ctl[1].profile = ""
	_frame_profile()
	# no controllers: hands are seen instead
	for i in 2: XRServer.remove_tracker(ctl[i])
	var bh: Array[XRHandTracker] = []
	for i in 2:
		var h := XRHandTracker.new()
		h.name = "/user/hand_tracker/left" if i == 0 else "/user/hand_tracker/right"
		h.type = XRServer.TRACKER_HAND
		h.hand = XRPositionalTracker.TRACKER_HAND_LEFT if i == 0 else XRPositionalTracker.TRACKER_HAND_RIGHT
		h.hand_tracking_source = XRHandTracker.HAND_TRACKING_SOURCE_UNOBSTRUCTED; h.has_tracking_data = true
		XRServer.add_tracker(h); bh.append(h)
	var base := [Vector3(-0.2, 1.2, -0.35), Vector3(0.2, 1.2, -0.35)]
	var bare := func(i: int, pinch: bool) -> void:           # palm down in front of you, fingers forward
		var s := 1.0 if i == 1 else -1.0
		var o: Vector3 = base[i]
		var J := XRHandTracker
		for q in [[J.HAND_JOINT_WRIST, 0, 0.08], [J.HAND_JOINT_MIDDLE_FINGER_PHALANX_PROXIMAL, 0, 0], [J.HAND_JOINT_INDEX_FINGER_PHALANX_PROXIMAL, -0.02, 0], [J.HAND_JOINT_PINKY_FINGER_PHALANX_PROXIMAL, 0.04, 0.01],
				[J.HAND_JOINT_THUMB_TIP, -0.03, -0.05], [J.HAND_JOINT_INDEX_FINGER_TIP, -0.03, -0.06 if pinch else -0.11], [J.HAND_JOINT_MIDDLE_FINGER_TIP, 0, -0.1], [J.HAND_JOINT_RING_FINGER_TIP, 0.02, -0.09]]:
			bh[i].set_hand_joint_transform(q[0], Transform3D(Basis.IDENTITY, o + Vector3(q[1] * s, 0, q[2])))
	bare.call(0, false); bare.call(1, false); await frames(3)
	check("bare hands stand in for controllers", main.bare.on and main.hands[1].get_has_tracking_data())
	check("a palm-down hand has its back up", main.hands[1].basis.x.y > 0.9 and main.hands[0].basis.x.y < -0.9)
	put(hc); me.role = "human"; await frames(2)
	x0 = me.x; z0 = me.z
	bare.call(0, true); await secs(0.4); bare.call(0, false); await frames(2)
	check("pinch left walks", Sim.hyp(me.x - x0, me.z - z0) > 0.3 or me.stun > 0)
	put(hc); w.holder = null; w.fly = null; w.x = me.x; w.z = me.z; w.y = me.y; me.tossLock.clear(); await secs(0.1)
	check("walking over a weapon picks it up", me.held.has(w))
	# what the buttons did: words beside the left palm, poked with the other hand
	Sim.turn(main.g, me, "vampire", foe); me.grace = 0.0; me.stun = 0.0; me.powers.bat = true; me.powers.snatch = true; put(hc); await frames(3)
	var hm: HandMenu = main.hand_menu
	var J := XRHandTracker
	var o := Vector3(-0.1, 1.5, -0.35)                       # the left hand held up, fingers up, palm to the face
	for q in [[J.HAND_JOINT_WRIST, 0, -0.08], [J.HAND_JOINT_MIDDLE_FINGER_PHALANX_PROXIMAL, 0, 0], [J.HAND_JOINT_INDEX_FINGER_PHALANX_PROXIMAL, -0.02, 0], [J.HAND_JOINT_PINKY_FINGER_PHALANX_PROXIMAL, 0.04, 0],
			[J.HAND_JOINT_THUMB_TIP, -0.07, 0.01], [J.HAND_JOINT_INDEX_FINGER_TIP, -0.02, 0.09], [J.HAND_JOINT_MIDDLE_FINGER_TIP, 0, 0.1], [J.HAND_JOINT_RING_FINGER_TIP, 0.02, 0.09]]:
		bh[0].set_hand_joint_transform(q[0], Transform3D(Basis.IDENTITY, o + Vector3(q[1], q[2], 0)))
	await frames(3)
	check("palm to the face: a vampire is offered the powers and a count", hm.visible and hm._items.filter(func(q): return q[2].visible).size() == 4)
	check("and that is not a time out", not main.paused)
	await shot("xr-hand-menu")
	var poke := func(k: String) -> void:                     # the right first finger, to a word and away again
		var at: Vector3 = (hm._items.filter(func(q): return q[0] == k)[0][2] as Node3D).global_position
		base[1] = main.origin.global_transform.affine_inverse() * at - Vector3(-0.03, 0, -0.11)
		bare.call(1, false); await frames(3)
		base[1] = Vector3(0.2, 1.2, -0.35); bare.call(1, false); await frames(2)
	main.log_lines.clear(); await poke.call("snatch")
	check("poking Snatch snatches", main.log_lines.any(func(q): return "snatch" in q[0].to_lower()) or not me.powers.snatch)
	await poke.call("bat")
	check("Bat waits for somewhere to go", hm.bat_ready and me.bat == null and me.powers.bat)
	main.log_lines.clear(); bare.call(1, true); await frames(3); bare.call(1, false); await frames(2)
	check("and goes on a right pinch", not hm.bat_ready and (me.bat != null or not me.powers.bat or main.log_lines.size() > 0))
	me.role = "human"; me.bat = null; await frames(3)
	check("a human is offered only the count", hm.visible and hm._items.filter(func(q): return q[2].visible).map(func(q): return q[0]) == ["count"])
	print("xr_check: ", "all good" if bad == 0 else "%d failed" % bad)
	quit(1 if bad else 0)
