class_name HandMenu
extends Node3D
## What buttons do with controllers, for someone playing with bare hands. Turn the left palm to your face and a few
## words stand beside it: poke one with the first finger of the other hand. A vampire has Bat, Snatch and Mesmerize;
## anyone can call a count. Bat then waits for a right pinch, and goes where that hand points.
## (Pinching the left hand while its palm is towards you is still a time out.)

const NEAR := 0.032              # a fingertip this close to a word has pressed it
const FAR := 0.06                # and has to come back out this far before it can press again
const GAP := 0.062

var main
var bat_ready := false           # Bat was poked: the next right pinch goes
var _items: Array = []           # [key, Label3D, plate]
var _shown := ""
var _held := true                # the finger is still on a word, or has yet to come from outside

func setup(main_) -> void:
	main = main_
	top_level = true
	for q in [["bat", "Bat"], ["snatch", "Snatch"], ["mes", "Mesmerize"], ["count", "Count"]]:
		var plate := MeshInstance3D.new()
		var m := QuadMesh.new(); m.size = Vector2(0.15, 0.05); plate.mesh = m
		plate.material_override = Menu._flat_mat(13); plate.material_override.albedo_color = Color(Look.PANEL, 0.9)
		var l := Label3D.new()
		l.text = q[1]; l.font = Look.font("bold"); l.font_size = 64; l.pixel_size = 0.0004; l.outline_size = 0; l.modulate = Look.MOON
		l.no_depth_test = true; l.render_priority = 14; l.position.z = 0.002; l.fixed_size = false
		plate.add_child(l); add_child(plate)
		_items.append([q[0], l, plate])
	visible = false

func offered(key: String) -> bool:
	var me: Sim.Agent = main.me
	if me.ghost or main.g.phase != "play" or me.stun > 0: return false
	return true if key == "count" else (me.role == "vampire" and me.grace <= 0 and me.powers[key])

## Each frame of a game. finger is the tip of the right first finger, in the world.
func step(on: bool, palm: Vector3, finger: Vector3, eyes: Vector3) -> void:
	var list := _items.filter(func(q): return offered(q[0]))
	visible = on and list.size() > 0
	if not visible: _held = true; return
	var to := (eyes - palm).normalized()
	var side := Vector3.UP.cross(to).normalized()                      # to the right of the hand, as its owner sees it
	global_transform = Transform3D(Basis(side, to.cross(side), to), palm + side * 0.17 + to * 0.02)
	var near := 9.0
	var at := -1
	for q in _items: q[2].visible = false
	for i in list.size():
		var p: MeshInstance3D = list[i][2]
		p.visible = true
		p.position = Vector3(0, ((list.size() - 1) / 2.0 - i) * GAP, 0)
		var d := p.global_transform.affine_inverse() * finger
		var off := Vector3(maxf(0, absf(d.x) - 0.07), maxf(0, absf(d.y) - 0.02), d.z).length()
		if off < near: near = off; at = i
		list[i][1].modulate = Look.TAPE if off < FAR else Look.MOON
	if near > FAR: _held = false
	elif near < NEAR and not _held:
		_held = true
		press(list[at][0])

func press(key: String) -> void:
	main.sounds.play("blip", global_position, 0.4)
	match key:
		"bat":
			bat_ready = true; main.note("Bat: point at wood with your right hand and pinch.")
		_: main.pending[key] = true
