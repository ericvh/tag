class_name Keys
extends PanelContainer
## A keyboard on the menu panel, because a headset has none to hand. Keys.attach(edit, host) makes it come
## up whenever that LineEdit or TextEdit takes the focus. At a desk the real keyboard works as well.

const ROWS := [["1234567890", "qwertyuiop", "asdfghjkl'", "zxcvbnm,.?"], ["1234567890", "!@#$%&*()+", "-_=:;/\\\"[]", "~<>{}|,.?!"]]

static var _up: Keys

var edit: Control
var _shift := false
var _marks := false
var _grid: VBoxContainer
var _show: Label

static func attach(e: Control, host: Control) -> void:
	e.focus_entered.connect(func() -> void: Keys.open(e, host))

static func open(e: Control, host: Control) -> void:
	if _up != null and is_instance_valid(_up):
		if _up.edit == e: return
		_up.queue_free()
	_up = Keys.new()
	_up._start(e)
	host.add_child(_up)
	# at the foot of the panel, unless that would hide what is being typed into
	var box := e.get_global_rect()
	var top: float = (box.position.y - host.get_global_rect().position.y) / maxf(0.01, host.get_global_transform().get_scale().y)
	_up.size = Vector2(1000, 350)
	_up.position = Vector2(140, 440 if top < 400 else 40)
	# a long page scrolls away under the finger, and pages come and go: when the box does, so does this
	e.tree_exiting.connect(_up.done)
	e.visibility_changed.connect(func() -> void:
		if not e.is_visible_in_tree() and _up != null and is_instance_valid(_up) and _up.edit == e: _up.done())

func done() -> void:
	if edit != null and is_instance_valid(edit) and edit.is_inside_tree() and edit.has_focus(): edit.release_focus()
	edit = null
	if _up == self: _up = null
	queue_free()

func _start(e: Control) -> void:
	edit = e
	_shift = e is LineEdit and e.text == ""
	add_theme_stylebox_override("panel", Look.box(Look.NIGHT, Look.WOOD, 14, 16))
	mouse_filter = Control.MOUSE_FILTER_STOP
	var v := VBoxContainer.new()
	v.add_theme_constant_override("separation", 6)
	add_child(v)
	_show = Look.label("", 24, Look.TAPE)
	_show.clip_text = true; _show.text_overrun_behavior = TextServer.OVERRUN_TRIM_ELLIPSIS
	v.add_child(_show)
	_grid = VBoxContainer.new()
	_grid.add_theme_constant_override("separation", 6)
	v.add_child(_grid)
	_draw_keys()

func _process(_dt: float) -> void:
	if edit != null and is_instance_valid(edit):
		var t: String = edit.text
		_show.text = t.right(70) if t != "" else " "

func _key(row: HBoxContainer, label: String, wide: float, act: Callable) -> Button:
	var b := Button.new()
	b.text = label; b.focus_mode = Control.FOCUS_NONE
	b.size_flags_horizontal = Control.SIZE_EXPAND_FILL; b.size_flags_stretch_ratio = wide
	b.custom_minimum_size.y = 50
	b.pressed.connect(act)
	row.add_child(b)
	return b

func _draw_keys() -> void:
	for c in _grid.get_children():
		_grid.remove_child(c); c.queue_free()
	for line in ROWS[1 if _marks else 0]:
		var r := HBoxContainer.new()
		r.add_theme_constant_override("separation", 6)
		_grid.add_child(r)
		for ch in line:
			var c: String = ch.to_upper() if _shift else ch
			_key(r, c, 1, func() -> void:
				_type(c)
				if _shift:
					_shift = false; _draw_keys.call_deferred())
	var r := HBoxContainer.new()
	r.add_theme_constant_override("separation", 6)
	_grid.add_child(r)
	_key(r, "abc" if _marks else "#+=", 1.3, func() -> void:
		_marks = not _marks; _draw_keys.call_deferred())
	_key(r, "SHIFT" if _shift else "Shift", 1.5, func() -> void:
		_shift = not _shift; _draw_keys.call_deferred())
	_key(r, "Space", 3.4, _type.bind(" "))
	_key(r, "Delete", 1.6, _rub)
	_key(r, "Clear", 1.4, func() -> void: _put(""))
	_key(r, "Paste", 1.4, func() -> void: _type(DisplayServer.clipboard_get()))
	_key(r, "Done", 1.5, done).add_theme_stylebox_override("normal", Look.box(Look.LINE, Look.TAPE))

func _type(s: String) -> void:
	if edit == null or not is_instance_valid(edit): return
	if edit is LineEdit:
		if edit.has_selection(): edit.delete_text(edit.get_selection_from_column(), edit.get_selection_to_column())
		var was: String = edit.text
		edit.insert_text_at_caret(s.replace("\n", " "))
		if edit.text != was: edit.text_changed.emit(edit.text)
	else: edit.insert_text_at_caret(s)

func _rub() -> void:
	if edit == null or not is_instance_valid(edit): return
	if edit is LineEdit:
		if edit.has_selection(): edit.delete_text(edit.get_selection_from_column(), edit.get_selection_to_column())
		elif edit.caret_column > 0: edit.delete_char_at_caret()
		else: return
		edit.text_changed.emit(edit.text)
	else: edit.backspace()

func _put(s: String) -> void:
	if edit == null or not is_instance_valid(edit): return
	edit.text = s
	if edit is LineEdit: edit.text_changed.emit(s)
	else: edit.text_changed.emit()
