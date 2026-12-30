class_name Menu
extends Node3D
## The menu. It is an ordinary tree of Controls, 1280 by 800. In the headset it is shown on a panel in
## front of you and either controller points at it with a laser: the trigger is a click, and holding it
## drags, and the right stick scrolls. At a desk the same tree lies over the picture and takes the mouse.
##
## Pages are added from outside, so that a feature can bring its own:
##   menu.add_page(id, title, build)    `build` gets an empty VBoxContainer to fill, each time the page is shown or refreshed
##   menu.add_tab(id, title, control)   a whole page of your own, laid out for 1280 by 728; opened() and closed() are called if it has them
## and the helpers at the end (heading, text, button, choice, stepper, toggle, field) make rows that look alike.

const SIZE := Vector2i(1280, 800)
const TAB_H := 72
const WIDE := 1.7                    # metres across, in the headset
const AWAY := 1.55                   # and how far off it stands

signal page_shown(id: String)

var main
var root: Control
var is_open := false
var current := ""

var _pages := {}                     # id -> { title, build, control, tab, hidden }
var _order: Array[String] = []
var _tabs: HBoxContainer
var _area: Control
var _scroll: ScrollContainer
var _box: VBoxContainer
var _status: Label
var _status_until := 0.0
var _in_world := false
var _view: SubViewport
var _panel: MeshInstance3D
var _dot: MeshInstance3D
var _beams: Array[MeshInstance3D] = []
var _layer: CanvasLayer
var _hand := 1                       # which controller is doing the pointing
var _down := false
var _at := Vector2(-1, -1)
var _trig := [false, false]
var _stale := false

func setup(main_, in_world: bool) -> void:
	main = main_
	_in_world = in_world
	_build_root()
	if in_world: _build_panel()
	else:
		_layer = CanvasLayer.new()
		_layer.layer = 5
		add_child(_layer)
		_layer.add_child(root)
		get_viewport().size_changed.connect(_fit)
		_fit()
	visible = false
	if _layer != null: _layer.visible = false

func _build_root() -> void:
	root = Control.new()
	root.theme = Look.theme()
	root.size = SIZE
	root.custom_minimum_size = SIZE
	var back := Panel.new()
	back.add_theme_stylebox_override("panel", Look.box(Color(Look.PANEL, 0.96), Look.LINE, 22, 0))
	back.set_anchors_preset(Control.PRESET_FULL_RECT)
	root.add_child(back)
	_tabs = HBoxContainer.new()
	_tabs.position = Vector2(18, 10); _tabs.size = Vector2(SIZE.x - 36, TAB_H - 14)
	_tabs.add_theme_constant_override("separation", 8)
	root.add_child(_tabs)
	_area = Control.new()
	_area.position = Vector2(0, TAB_H); _area.size = Vector2(SIZE.x, SIZE.y - TAB_H)
	_area.clip_contents = true
	root.add_child(_area)
	_scroll = ScrollContainer.new()
	_scroll.position = Vector2(36, 12); _scroll.size = Vector2(SIZE.x - 60, SIZE.y - TAB_H - 62)
	_scroll.horizontal_scroll_mode = ScrollContainer.SCROLL_MODE_DISABLED
	_area.add_child(_scroll)
	_status = Look.label("", 23, Look.TAPE)
	_status.position = Vector2(36, SIZE.y - 46); _status.size = Vector2(SIZE.x - 72, 36)
	root.add_child(_status)

func _build_panel() -> void:
	_view = SubViewport.new()
	_view.size = SIZE
	_view.transparent_bg = true
	_view.disable_3d = true
	_view.gui_embed_subwindows = true
	_view.render_target_update_mode = SubViewport.UPDATE_DISABLED
	add_child(_view)
	_view.add_child(root)
	_panel = MeshInstance3D.new()
	var q := QuadMesh.new()
	q.size = Vector2(WIDE, WIDE * SIZE.y / SIZE.x)
	_panel.mesh = q
	_panel.material_override = _flat_mat(20)
	_panel.material_override.albedo_texture = _view.get_texture()
	_panel.material_override.texture_filter = BaseMaterial3D.TEXTURE_FILTER_LINEAR
	add_child(_panel)
	_dot = MeshInstance3D.new()
	var s := SphereMesh.new()
	s.radius = 0.008; s.height = 0.016; s.radial_segments = 10; s.rings = 5
	_dot.mesh = s
	_dot.material_override = _flat_mat(22)
	_dot.material_override.albedo_color = Look.TAPE
	_dot.top_level = true
	add_child(_dot)
	for i in 2:
		var b := MeshInstance3D.new()
		var bm := BoxMesh.new()
		bm.size = Vector3(0.004, 0.004, 1.0)
		b.mesh = bm
		b.material_override = _flat_mat(21)
		b.top_level = true
		add_child(b)
		_beams.append(b)

static func _flat_mat(prio: int) -> StandardMaterial3D:
	var m := StandardMaterial3D.new()
	m.shading_mode = BaseMaterial3D.SHADING_MODE_UNSHADED
	m.transparency = BaseMaterial3D.TRANSPARENCY_ALPHA
	m.no_depth_test = true; m.disable_fog = true; m.render_priority = prio
	return m

func _fit() -> void:
	var win := get_viewport().get_visible_rect().size
	var k: float = minf(win.x / SIZE.x, win.y / SIZE.y) * 0.96
	root.scale = Vector2(k, k)
	root.position = Vector2((win.x - SIZE.x * k) / 2, (win.y - SIZE.y * k) / 2)

# =============================== pages ===============================

func add_page(id: String, title: String, build: Callable, hidden := false) -> void:
	_add(id, { title = title, build = build, control = null, hidden = hidden })

func add_tab(id: String, title: String, control: Control, hidden := false) -> void:
	if control.get_parent() != null: control.get_parent().remove_child(control)
	control.position = Vector2.ZERO; control.size = _area.size
	control.visible = false
	_area.add_child(control)
	_add(id, { title = title, build = Callable(), control = control, hidden = hidden })

func _add(id: String, p: Dictionary) -> void:
	if _pages.has(id):
		if _pages[id].tab != null: _pages[id].tab.queue_free()
	else: _order.append(id)
	p.tab = null
	_pages[id] = p
	if not p.hidden:
		var b := Button.new()
		b.text = p.title
		b.focus_mode = Control.FOCUS_NONE
		b.size_flags_horizontal = Control.SIZE_EXPAND_FILL
		b.pressed.connect(show_page.bind(id))
		p.tab = b
		_tabs.add_child(b)
	_mark_tabs()

func _mark_tabs() -> void:
	for id in _order:
		var b: Button = _pages[id].tab
		if b == null: continue
		var on := id == current
		b.add_theme_color_override("font_color", Look.MOON if on else Look.DIM)
		b.add_theme_stylebox_override("normal", Look.box(Look.RAISE if on else Color(Look.RAISE, 0.35), Look.WOOD if on else Color.TRANSPARENT))

## Go to a page (opening the menu if it is shut).
func show_page(id: String) -> void:
	if not _pages.has(id): return
	if current != id:
		_leave()
		current = id
		_scroll.scroll_vertical = 0
	# a hidden page is a dialogue, such as the time out: no tabs to wander off by, nor from anywhere else during a game
	_tabs.visible = not _pages[id].hidden and main.mode != "play"
	_mark_tabs()
	if not is_open:
		_set_open(true)
	var c: Control = _pages[id].control
	_scroll.visible = c == null
	if c != null:
		c.visible = true
		if c.has_method("opened"): c.opened()
	else: _rebuild()
	page_shown.emit(id)

func _leave() -> void:
	if current == "" or not _pages.has(current): return
	var c: Control = _pages[current].control
	if c != null and c.visible:
		c.visible = false
		if c.has_method("closed"): c.closed()

## Build the current page again, after something it shows has changed. Safe to call from a button on it.
func refresh() -> void:
	if not is_open or _stale: return
	_stale = true
	_rebuild_soon.call_deferred()

func _rebuild_soon() -> void:
	if not _stale: return
	if is_open and _pages.has(current) and _pages[current].control == null: _rebuild()
	_stale = false

func _rebuild() -> void:
	_stale = false
	if _box != null:
		_scroll.remove_child(_box); _box.queue_free()
	_box = VBoxContainer.new()
	_box.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	_box.add_theme_constant_override("separation", 12)
	_scroll.add_child(_box)
	_pages[current].build.call(_box)

func open(id := "") -> void:
	show_page(id if id != "" else (current if current != "" else _order[0]))
	recenter()

func close() -> void:
	if not is_open: return
	_leave()
	_set_open(false)

func _set_open(on: bool) -> void:
	is_open = on
	visible = on
	if _layer != null: _layer.visible = on
	if _view != null: _view.render_target_update_mode = SubViewport.UPDATE_ALWAYS if on else SubViewport.UPDATE_DISABLED
	if on: recenter()
	else:
		_let_go()
		for b in _beams: b.visible = false
		if _dot != null: _dot.visible = false

## A line at the foot of the menu, for a few seconds.
func status(text: String, bad := false, secs := 8.0) -> void:
	_status.text = text
	_status.add_theme_color_override("font_color", Look.VAMPIRE if bad else Look.TAPE)
	_status_until = Time.get_ticks_msec() / 1000.0 + secs

## Put the panel in front of wherever the wearer is looking now.
func recenter() -> void:
	if not _in_world: return
	var cam: Camera3D = main.cam
	var fwd := -cam.global_basis.z
	fwd.y = 0.0
	if fwd.length() < 0.01: fwd = Vector3(0, 0, -1)
	fwd = fwd.normalized()
	global_position = cam.global_position + fwd * AWAY + Vector3(0, -0.12, 0)
	global_basis = Basis.looking_at(fwd, Vector3.UP)

# =============================== pointing ===============================

func _process(_dt: float) -> void:
	if not is_open: return
	if _status.text != "" and Time.get_ticks_msec() / 1000.0 > _status_until: _status.text = ""
	if not _in_world or not main.xr: return
	# whichever hand last pulled its trigger does the pointing
	var hands: Array = main.hands
	for i in 2:
		var pull: float = hands[i].get_float("trigger")
		var on: bool = pull > (0.4 if _trig[i] else 0.6)
		if on and not _trig[i] and _hand != i:
			_let_go(); _hand = i
		_trig[i] = on
	for i in 2: _beams[i].visible = false
	var h: XRController3D = main.aims[_hand]
	if h == null or not h.get_has_tracking_data():
		_dot.visible = false; _let_go(); return
	var stick: Vector2 = hands[0 if main.lefty else 1].get_vector2("primary")
	point(h.global_position, -h.global_basis.z, _trig[_hand], stick.y if absf(stick.y) > 0.4 else 0.0)

## Aim a ray at the panel. Kept apart from the controllers so that it can be tried without a headset.
func point(from: Vector3, dir: Vector3, trigger: bool, wheel := 0.0) -> void:
	var beam := _beams[_hand]
	var n := global_basis.z
	var denom := dir.dot(n)
	var px := Vector2(-1, -1)
	var dist := 3.0
	if denom < -0.05:
		dist = (global_position - from).dot(n) / denom
		var p := from + dir * dist
		var l := to_local(p)
		var hh := WIDE * SIZE.y / SIZE.x
		px = Vector2((l.x / WIDE + 0.5) * SIZE.x, (0.5 - l.y / hh) * SIZE.y)
		var inside := dist > 0 and Rect2(Vector2.ZERO, SIZE).has_point(px)
		_dot.visible = inside
		_dot.global_position = p
		if not inside and not _down: px = Vector2(-1, -1)
		if not inside: dist = 3.0
	else: _dot.visible = false
	beam.visible = true
	beam.material_override.albedo_color = Color(Look.TAPE, 0.75 if _dot.visible else 0.2)
	beam.global_transform = Transform3D(Basis.looking_at(dir, Vector3.UP if absf(dir.y) < 0.98 else Vector3.RIGHT).scaled_local(Vector3(1, 1, maxf(0.05, dist - 0.05))), from + dir * (0.05 + maxf(0.05, dist - 0.05) / 2))
	if px.x < 0:
		if _at.x >= 0: _view.notification(NOTIFICATION_VP_MOUSE_EXIT)
		_at = px; return
	px = px.clamp(Vector2.ZERO, Vector2(SIZE) - Vector2.ONE)
	if _at.x < 0: _view.notification(NOTIFICATION_VP_MOUSE_ENTER)
	if px.distance_to(_at) > 0.5 or _at.x < 0:
		var mm := InputEventMouseMotion.new()
		mm.position = px; mm.global_position = px
		mm.relative = px - _at if _at.x >= 0 else Vector2.ZERO
		mm.button_mask = MOUSE_BUTTON_MASK_LEFT if _down else 0
		_view.push_input(mm, true)
		_at = px
	if trigger != _down: _click(trigger)
	if wheel != 0.0 and _wheel_ready():
		for pressed in [true, false]:
			var w := InputEventMouseButton.new()
			w.button_index = MOUSE_BUTTON_WHEEL_UP if wheel > 0 else MOUSE_BUTTON_WHEEL_DOWN
			w.pressed = pressed; w.factor = 0.7; w.position = px; w.global_position = px
			_view.push_input(w, true)

var _wheel_t := 0.0
func _wheel_ready() -> bool:
	var t := Time.get_ticks_msec() / 1000.0
	if t - _wheel_t < 0.07: return false
	_wheel_t = t
	return true

func _click(on: bool) -> void:
	_down = on
	var e := InputEventMouseButton.new()
	e.button_index = MOUSE_BUTTON_LEFT; e.pressed = on; e.position = _at; e.global_position = _at
	e.button_mask = MOUSE_BUTTON_MASK_LEFT if on else 0
	_view.push_input(e, true)
	if on and main.xr: main.hands[_hand].trigger_haptic_pulse("haptic", 0.0, 0.25, 0.02, 0.0)

func _let_go() -> void:
	if _down and _view != null: _click(false)
	_down = false

# =============================== rows that look alike ===============================

func heading(box: Container, text: String) -> Label:
	var l := Look.label(text, 38, Look.MOON, "display")
	box.add_child(l)
	return l

func text(box: Container, words: String, color := Look.DIM, size := 23) -> Label:
	var l := Look.label(words, size, color)
	l.autowrap_mode = TextServer.AUTOWRAP_WORD_SMART
	l.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	l.custom_minimum_size.x = 200
	box.add_child(l)
	return l

func button(box: Container, label: String, pressed: Callable, primary := false) -> Button:
	var b := Button.new()
	b.text = label
	b.focus_mode = Control.FOCUS_NONE
	b.custom_minimum_size.y = 58
	if primary:
		b.add_theme_stylebox_override("normal", Look.box(Look.WOOD, Look.WOOD)); b.add_theme_stylebox_override("hover", Look.box(Look.WOOD.lightened(0.2), Look.MOON)); b.add_theme_stylebox_override("pressed", Look.box(Look.WOOD.darkened(0.2), Look.MOON))
		for c in ["font_color", "font_hover_color", "font_pressed_color"]: b.add_theme_color_override(c, Color("1b1408"))
		b.add_theme_font_override("font", Look.font("bold"))
	b.pressed.connect(func() -> void: pressed.call())
	box.add_child(b)
	return b

func buttons(box: Container, list: Array) -> HBoxContainer:
	var r := HBoxContainer.new()
	r.add_theme_constant_override("separation", 12)
	box.add_child(r)
	for it in list: button(r, it[0], it[1], it.size() > 2 and it[2])
	return r

func _row(box: Container, label: String, note: String) -> HBoxContainer:
	var v := VBoxContainer.new()
	v.add_theme_constant_override("separation", 2)
	box.add_child(v)
	var r := HBoxContainer.new()
	r.add_theme_constant_override("separation", 10)
	v.add_child(r)
	var l := Look.label(label)
	l.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	l.vertical_alignment = VERTICAL_ALIGNMENT_CENTER
	r.add_child(l)
	if note != "": text(v, note, Look.DIM, 20)
	return r

## One of a list. Up to four short ones stand side by side; a longer list is stepped through with arrows.
func choice(box: Container, label: String, options: Array, current_value, on_change: Callable, note := "") -> HBoxContainer:
	var r := _row(box, label, note)
	var letters := 0
	for o in options: letters += str(o[1]).length()
	if options.size() <= 4 and letters <= 56:
		var made := []
		for o in options:
			var b := button(r, str(o[1]), func() -> void:
				for m in made: _light(m[0], is_same(m[1], o[0]))
				on_change.call(o[0]))
			made.append([b, o[0]])
			_light(b, is_same(o[0], current_value))
		return r
	var at := [0]
	for i in options.size():
		if is_same(options[i][0], current_value): at[0] = i
	var name_l := Look.label(str(options[at[0]][1]) if options.size() else "")
	name_l.custom_minimum_size.x = 400
	name_l.horizontal_alignment = HORIZONTAL_ALIGNMENT_CENTER; name_l.vertical_alignment = VERTICAL_ALIGNMENT_CENTER
	name_l.clip_text = true
	var go := func(step: int) -> void:
		if options.is_empty(): return
		at[0] = posmod(at[0] + step, options.size())
		name_l.text = str(options[at[0]][1])
		on_change.call(options[at[0]][0])
	button(r, "<", go.bind(-1)).custom_minimum_size.x = 64
	r.add_child(name_l)
	button(r, ">", go.bind(1)).custom_minimum_size.x = 64
	return r

func _light(b: Button, on: bool) -> void:
	b.add_theme_stylebox_override("normal", Look.box(Look.LINE if on else Look.RAISE, Look.TAPE if on else Look.LINE))

func stepper(box: Container, label: String, value: int, lo: int, hi: int, on_change: Callable, note := "") -> HBoxContainer:
	var opts := []
	for i in range(lo, hi + 1): opts.append([i, str(i)])
	var r := _row(box, label, note)
	var now := [clampi(value, lo, hi)]
	var out := Look.label(str(now[0]), 32, Look.MOON, "bold")
	out.custom_minimum_size.x = 90
	out.horizontal_alignment = HORIZONTAL_ALIGNMENT_CENTER; out.vertical_alignment = VERTICAL_ALIGNMENT_CENTER
	var go := func(step: int) -> void:
		var v := clampi(now[0] + step, lo, hi)
		if v == now[0]: return
		now[0] = v; out.text = str(v)
		on_change.call(v)
	button(r, "-", go.bind(-1)).custom_minimum_size.x = 64
	r.add_child(out)
	button(r, "+", go.bind(1)).custom_minimum_size.x = 64
	return r

func toggle(box: Container, label: String, on: bool, on_change: Callable, note := "") -> HBoxContainer:
	return choice(box, label, [[true, "On"], [false, "Off"]], on, on_change, note)

## Something to type in. The change is reported as it is typed.
func field(box: Container, label: String, value: String, on_change: Callable, note := "") -> LineEdit:
	var r := _row(box, label, note)
	var e := LineEdit.new()
	e.text = value
	e.custom_minimum_size = Vector2(560, 58)
	e.text_changed.connect(func(t: String) -> void: on_change.call(t))
	r.add_child(e)
	# the keyboard on the panel, when there is one (ui/keys.gd)
	if ResourceLoader.exists("res://ui/keys.gd"): load("res://ui/keys.gd").attach(e, root)
	return e
