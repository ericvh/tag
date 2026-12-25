class_name Markers
extends Node3D
## Two things only you see: the ring where Bat would put you down, and the pole on the nearest wood after a
## count on the ground.

var bat: MeshInstance3D
var wood: Node3D

func _init() -> void:
	bat = _ring(0.32, 0.42, Color("c8443c"))
	add_child(bat)
	wood = Node3D.new()
	add_child(wood)
	var r := _ring(0.3, 0.4, Look.TAPE)
	r.position.y = 0.05
	wood.add_child(r)
	var pole := MeshInstance3D.new()
	var c := CylinderMesh.new()
	c.top_radius = 0.02; c.bottom_radius = 0.02; c.height = 2.4; c.radial_segments = 6; c.rings = 1
	pole.mesh = c; pole.position.y = 1.2; pole.material_override = r.material_override
	wood.add_child(pole)
	clear()

func clear() -> void:
	bat.visible = false; wood.visible = false

func _ring(inner: float, outer: float, color: Color) -> MeshInstance3D:
	var mi := MeshInstance3D.new()
	var t := TorusMesh.new()
	t.inner_radius = inner; t.outer_radius = outer; t.rings = 24; t.ring_segments = 4
	mi.mesh = t; mi.scale.y = 0.15
	var m := Menu._flat_mat(6)
	m.albedo_color = Color(color, 0.85)
	mi.material_override = m
	return mi
