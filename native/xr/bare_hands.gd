class_name BareHands
extends Node
## Playing with no controllers. When the headset sees hands instead, this stands in for the controllers: it works
## out where a controller would sit in each fist and writes that, and a pinch as the trigger and a closed fist as
## the grip, into the same trackers the rest of the game reads. So the menu, touching and climbing work as they are.
## What the buttons did is done as in the web game: pinch left to walk where you look, pinch right to act, both to
## jump, and weapons are picked up by walking over them. Turn the left palm to your face for a
## vampire's powers and a count (hand_menu.gd), and pinch it for a time out.

const PINCH_ON := 0.018
const PINCH_OFF := 0.034

var main
var on := false                  # nobody is holding a controller, and at least one hand is seen
var palm_menu := false           # the left palm is turned to the face
var finger := Vector3.ZERO       # the tip of the right first finger, in the room
var _pinch := [false, false]
var _fist := [false, false]
var _mine: Array = [null, null]  # trackers made here, where the headset offers none
var _aim: Array[Vector3] = [Vector3.ZERO, Vector3.ZERO]

func setup(main_) -> void:
	main = main_
	process_priority = -100      # before anything that reads the controllers

func _process(_dt: float) -> void:
	on = false
	# the hands a Steam Frame reports are worked out from the controllers being held, so they never mean bare hands
	if not main.xr or OS.has_feature("steam_frame"): return
	for i in 2: _hand(i)

func _hand(i: int) -> void:
	var name: StringName = &"left_hand" if i == 0 else &"right_hand"
	var t: XRHandTracker = XRServer.get_tracker("/user/hand_tracker/left" if i == 0 else "/user/hand_tracker/right") as XRHandTracker
	var c: XRPositionalTracker = XRServer.get_tracker(name) as XRPositionalTracker
	# a controller in the hand is reported as a hand too: that one is left alone
	var seen := t != null and t.has_tracking_data and t.hand_tracking_source != XRHandTracker.HAND_TRACKING_SOURCE_CONTROLLER
	if seen and c != null and c != _mine[i]:
		var p := c.get_pose("grip")
		if p != null and p.has_tracking_data and not c.has_meta("bare"): seen = false
	if not seen:
		if c != null and (c == _mine[i] or c.has_meta("bare")):
			for k in ["grip", "aim"]: c.invalidate_pose(k)
			c.set_input("trigger", 0.0); c.set_input("grip", 0.0)
			c.remove_meta("bare")
		_pinch[i] = false; _fist[i] = false
		return
	on = true
	if c == null:
		c = XRControllerTracker.new()
		c.name = name; c.type = XRServer.TRACKER_CONTROLLER
		c.hand = XRPositionalTracker.TRACKER_HAND_LEFT if i == 0 else XRPositionalTracker.TRACKER_HAND_RIGHT
		XRServer.add_tracker(c); _mine[i] = c
	c.set_meta("bare", true)
	# only where the joints are is used, not how they are turned, which engines disagree about
	var at := func(j: int) -> Vector3: return t.get_hand_joint_transform(j).origin
	var wrist: Vector3 = at.call(XRHandTracker.HAND_JOINT_WRIST)
	var mid: Vector3 = at.call(XRHandTracker.HAND_JOINT_MIDDLE_FINGER_PHALANX_PROXIMAL)
	var back := (wrist - mid).normalized()
	var thumbward: Vector3 = at.call(XRHandTracker.HAND_JOINT_INDEX_FINGER_PHALANX_PROXIMAL) - at.call(XRHandTracker.HAND_JOINT_PINKY_FINGER_PHALANX_PROXIMAL)
	var z := -(thumbward - back * thumbward.dot(back)).normalized()
	if back.length() < 0.5 or z.length() < 0.5: return
	var x := back.cross(z)
	var palmward := -x if i == 1 else x
	var b := Basis(x, back, z)
	c.set_pose("grip", Transform3D(b, mid.lerp(wrist, 0.2) + palmward * 0.032), Vector3.ZERO, Vector3.ZERO, XRPose.XR_TRACKING_CONFIDENCE_HIGH)
	# the laser comes from the shoulder through the pinch, which is steadier than following a finger
	var thumb: Vector3 = at.call(XRHandTracker.HAND_JOINT_THUMB_TIP)
	var index: Vector3 = at.call(XRHandTracker.HAND_JOINT_INDEX_FINGER_TIP)
	if i == 1: finger = index
	var head: Transform3D = main.cam.transform
	var flat := Vector3(head.basis.x.x, 0, head.basis.x.z).normalized()
	var shoulder := head.origin + flat * (0.17 if i == 1 else -0.17) + Vector3(0, -0.22, 0)
	var dir: Vector3 = (mid - shoulder).normalized()
	_aim[i] = dir if _aim[i] == Vector3.ZERO else _aim[i].lerp(dir, 0.35).normalized()
	c.set_pose("aim", Transform3D(Basis.looking_at(_aim[i], Vector3.UP if absf(_aim[i].y) < 0.98 else Vector3.RIGHT), (thumb + index) / 2), Vector3.ZERO, Vector3.ZERO, XRPose.XR_TRACKING_CONFIDENCE_HIGH)
	var gap := thumb.distance_to(index)
	_pinch[i] = gap < (PINCH_OFF if _pinch[i] else PINCH_ON)
	# a fist: the other fingertips are down on the palm. It takes hold of things, but never lets a weapon go by itself.
	var curl := 0.0
	for j in [XRHandTracker.HAND_JOINT_MIDDLE_FINGER_TIP, XRHandTracker.HAND_JOINT_RING_FINGER_TIP]: curl += (at.call(j) as Vector3).distance_to(wrist) / 2
	_fist[i] = curl < (0.105 if _fist[i] else 0.085)
	var holding := false
	if main.me != null:
		for w in main.me.held:
			if w.hand == i: holding = true
	c.set_input("trigger", 1.0 if _pinch[i] else 0.0)
	c.set_input("grip", 1.0 if (_fist[i] and not holding and not _pinch[i]) else 0.0)
	if i == 0: palm_menu = palmward.dot((head.origin - mid).normalized()) > 0.75
