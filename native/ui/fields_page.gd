class_name FieldsPage
extends Control
## The field designer: paint pieces on a map, dig under them, check that it can be played, keep it, and
## pass it on as a code. The web game's designer (site/main.js), laid out for a laser.

const KEEP := "user://fields.json"         # { work, slots: [{ name, code }], played: { name, code } }
const MAX_SLOTS := 12

var main
var menu: Menu
var f := {}
var F := {}
var slots: Array = []
var played = null            # the field last played from here, which need not be a kept one
var undo: Array = []
var tool_t: int = Sim.T.DECK
var tool_l := 1
var tool_r := 0
var tool_under := 0          # one of Sim.U_*, when digging
var erase := false
var digging := true
var fatal := false

var map: FieldMap
var _tools := []             # [button, key]
var _level: Label
var _turn: Button
var _undo: Button
var _tip: Label
var _checks: Label
var _name: LineEdit
var _code: LineEdit
var _slot_box: VBoxContainer
var _play: Button
var _check_in := -1.0
var _task := -1
var _made := {}
var _checker := -1
var _checked := {}
var _again := false          # changed while it was being checked

func _exit_tree() -> void:
	for t in [_task, _checker]:
		if t >= 0: WorkerThreadPool.wait_for_task_completion(t)

func setup(main_) -> void:
	main = main_; menu = main.menu
	_load()
	_build()
	# saved fields can be played from the Game page as well
	if played != null: _offer(played)
	for s in slots: _offer(s)
	menu.add_tab("design", "Field designer", self)

## A saved field joins the list on the Game page.
func _offer(s: Dictionary) -> void:
	for q in main.fields:
		if q.get("own", false) and q.name == s.name:
			q.code = s.code; return
	main.fields.append({ name = s.name, code = s.code, own = true })

func _load() -> void:
	var d = JSON.parse_string(FileAccess.get_file_as_string(KEEP)) if FileAccess.file_exists(KEEP) else null
	if d is Dictionary:
		for s in d.get("slots", []):
			if s is Dictionary and s.get("code") is String and not Sim.decodeField(s.code).has("error"): slots.append({ name = str(s.get("name", "Untitled")), code = s.code })
		var q = d.get("played")
		if q is Dictionary and q.get("code") is String and not Sim.decodeField(q.code).has("error"): played = { name = str(q.get("name", "Untitled")), code = q.code }
		if d.get("work") is String:
			var w := Sim.decodeField(d.work)
			if not w.has("error"): f = w
	if f.is_empty(): f = Sim.decodeField(main.fields[0].code)

func _save() -> void:
	var fa := FileAccess.open(KEEP, FileAccess.WRITE)
	if fa == null: menu.status("This could not be saved. Copy the field code instead.", true); return
	fa.store_string(JSON.stringify({ work = FieldKit.encodeField(f), slots = slots, played = played }))

# =============================== the page ===============================

func _at(c: Control, x: float, y: float, w: float, h: float) -> Control:
	c.position = Vector2(x, y); c.size = Vector2(w, h); c.custom_minimum_size = Vector2(w, h)
	add_child(c)
	return c

func _button(text: String, x: float, y: float, w: float, act: Callable, h := 48.0) -> Button:
	var b := Button.new()
	b.text = text; b.focus_mode = Control.FOCUS_NONE; b.clip_text = true
	b.add_theme_font_size_override("font_size", 22)
	b.pressed.connect(act)
	return _at(b, x, y, w, h)

func _build() -> void:
	map = FieldMap.new()
	map.touched.connect(_paint)
	map.lifted.connect(_save)
	_at(map, 30, 8, 616, 616)
	# the palette, three across
	var px := 684.0
	var keys := []
	for p in FieldKit.PIECES: keys.append([str(p.t), p.name])
	keys.append_array([["u1", "Catacomb, low"], ["u2", "Catacomb, up"], ["u4", "Hatch"], ["erase", "Rub out"]])
	for i in keys.size():
		var b := PieceButton.new()
		b.key = keys[i][0]
		b.focus_mode = Control.FOCUS_NONE
		b.text = keys[i][1]; b.alignment = HORIZONTAL_ALIGNMENT_LEFT; b.clip_text = true
		b.add_theme_font_size_override("font_size", 18)
		b.pressed.connect(_pick.bind(keys[i][0]))
		_at(b, px + (i % 3) * 192, 8 + (i / 3) * 47, 186, 42)
		_tools.append([b, keys[i][0]])
	var y := 296.0
	_button("-", px, y, 48, _raise.bind(-1))
	_level = Look.label("", 22)
	_level.horizontal_alignment = HORIZONTAL_ALIGNMENT_CENTER; _level.vertical_alignment = VERTICAL_ALIGNMENT_CENTER
	_at(_level, px + 50, y, 136, 48)
	_button("+", px + 188, y, 48, _raise.bind(1))
	_turn = _button("Turn", px + 246, y, 110, _rotate)
	_undo = _button("Undo", px + 366, y, 96, _undo_one)
	_button("Clear", px + 472, y, 98, func() -> void: _take(Sim.blankField(f.name)))
	_tip = Look.label("", 18, Look.DIM)
	_tip.autowrap_mode = TextServer.AUTOWRAP_WORD_SMART; _tip.clip_text = true
	_at(_tip, px, y + 52, 570, 70)
	y = 422
	_name = LineEdit.new()
	_name.max_length = 40; _name.placeholder_text = "Name this field"
	_name.text_changed.connect(func(t: String) -> void:
		f.name = FieldKit.clean_name(t).strip_edges()
		if f.name == "": f.name = "Untitled playground"
		_code.text = FieldKit.encodeField(f); _save())
	_at(_name, px, y, 336, 48)
	Keys.attach(_name, menu.root)
	_button("Keep it", px + 346, y, 106, _keep)
	_button("Random", px + 462, y, 108, _random)
	y += 54
	_code = LineEdit.new()
	_code.placeholder_text = "A field code: VT2~…"
	_code.select_all_on_focus = true
	_at(_code, px, y, 276, 48)
	Keys.attach(_code, menu.root)
	_button("Load", px + 286, y, 80, _load_code.bind(false))
	_button("Paste", px + 372, y, 94, _load_code.bind(true))
	_button("Copy", px + 472, y, 98, _copy)
	# kept fields
	var sc := ScrollContainer.new()
	sc.horizontal_scroll_mode = ScrollContainer.SCROLL_MODE_DISABLED
	_at(sc, px, y + 56, 570, 116)
	_slot_box = VBoxContainer.new()
	_slot_box.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	sc.add_child(_slot_box)
	_checks = Look.label("", 18, Look.DIM)
	_checks.autowrap_mode = TextServer.AUTOWRAP_WORD_SMART; _checks.clip_text = true
	_checks.vertical_alignment = VERTICAL_ALIGNMENT_CENTER
	_at(_checks, 30, 628, 616, 50)
	var foot := HBoxContainer.new()
	_at(foot, px + 330, 650, 240, 52)
	_play = menu.button(foot, "Play on this field", _use, true)
	_play.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	_pick(str(tool_t)); _draw_slots(); _undo.disabled = true

func opened() -> void:
	map.lava = main.ground == "lava"
	_name.text = f.name
	_recompile()

func closed() -> void:
	_save()

func _process(dt: float) -> void:
	# working out whether a field can be played takes a moment, so it waits for a pause in the painting
	if _check_in >= 0:
		_check_in -= dt
		if _check_in < 0: _recompile()
	if _checker >= 0 and WorkerThreadPool.is_task_completed(_checker):
		WorkerThreadPool.wait_for_task_completion(_checker); _checker = -1
		if _again: _recompile()
		elif _check_in < 0: _verdict()
	if _task >= 0 and WorkerThreadPool.is_task_completed(_task):
		WorkerThreadPool.wait_for_task_completion(_task); _task = -1
		_take(_made)
		menu.status("A new one, drawn at random.")

## Show the field now, and work out off to the side whether it can be played: on the headset that takes
## long enough to make the picture stutter. The railings and the verdict follow a moment later.
func _recompile() -> void:
	_check_in = -1.0
	map.show_field(f, {})
	_code.text = FieldKit.encodeField(f)
	_code.caret_column = 0
	_play.disabled = true
	if _checker >= 0: _again = true; return
	_again = false
	var g := FieldKit.cloneField(f)
	_checked = {}
	_checker = WorkerThreadPool.add_task(func() -> void:
		var G := Sim.compileField(g)
		_checked = { F = G, stats = FieldKit.stats(G) })

func _verdict() -> void:
	F = _checked.F
	map.show_field(f, F)
	var s: Dictionary = _checked.stats
	var list := FieldKit.problems(s, main.players)
	fatal = false
	var said := PackedStringArray()
	list.sort_custom(func(a, b): return a.fatal and not b.fatal)
	for p in list:
		if p.fatal: fatal = true
		said.append(p.text)
	if list.is_empty(): said.append("Ready to play: %d cells of wood, all joined up, %d ways back up from the ground." % [s.wood, s.entries])
	_checks.text = "\n".join(said)
	_checks.add_theme_color_override("font_color", Look.VAMPIRE if fatal else (Look.TAPE if list.is_empty() else Look.DIM))
	_play.disabled = fatal

# =============================== painting ===============================

func _pick(key: String) -> void:
	tool_under = 0; erase = false
	if key.begins_with("u"): tool_under = int(key.substr(1))
	elif key == "erase": erase = true
	else: tool_t = int(key)
	_refresh_tool()

func _raise(step: int) -> void:
	tool_l = clampi(tool_l + step, 1, Sim.MAXL); _refresh_tool()

func _rotate() -> void:
	var p := FieldKit.piece_of(tool_t)
	if p.dir: tool_r = (tool_r + 1) & (3 if p.dir == 4 else 1)
	_refresh_tool()

func _refresh_tool() -> void:
	var now := "u%d" % tool_under if tool_under else ("erase" if erase else str(tool_t))
	for q in _tools: menu._light(q[0], q[1] == now)
	_level.text = "Level %d, %.1f m" % [tool_l, tool_l * Sim.LVL]
	var p := FieldKit.piece_of(tool_t)
	_turn.disabled = erase or tool_under or not p.dir
	_turn.text = "Turn" if _turn.disabled else "Turn " + (["up", "right", "down", "left"][tool_r & 3] if p.dir == 4 else ("across" if tool_r & 1 else "up"))
	_turn.add_theme_font_size_override("font_size", 18 if _turn.text.length() > 7 else 22)
	if tool_under == Sim.U_LOWER: _tip.text = "A crawl under a deck, tower or turret of level 2 or more. Doorways open by themselves wherever a low deck or the foot of a ramp meets it. Touch it again to fill it in."
	elif tool_under == Sim.U_UPPER: _tip.text = "A second storey, half way up, under decks of level 4 or more. Reach it from a deck about a metre high beside it, or by a hatch."
	elif tool_under == Sim.U_HATCH: _tip.text = "A trapdoor and ladder joining the deck to every catacomb under it. Needs a catacomb in that cell."
	elif erase: _tip.text = "Touch or drag over cells to clear them back to mulch."
	else: _tip.text = p.tip + (" Touch a placed one again to turn it." if p.dir else "")

func _push_undo() -> void:
	undo.append(FieldKit.cloneField(f))
	if undo.size() > 60: undo.pop_front()
	_undo.disabled = false

func _undo_one() -> void:
	if undo.is_empty(): return
	f = undo.pop_back(); _undo.disabled = undo.is_empty()
	_name.text = f.name; _recompile(); _save()

func _take(g: Dictionary) -> void:
	_push_undo()
	f = g; _name.text = f.name; _recompile(); _save()

func _paint(c: int, first: bool) -> void:
	if first: _push_undo()
	var x := c % Sim.GW
	var z := c / Sim.GW
	if tool_under:
		# the first cell touched decides whether this stroke digs or fills in
		if first: digging = not (f.u[c] & tool_under) or (tool_under == Sim.U_UPPER and f.l[c] < 4)
		var why := ""
		if not Sim.canHaveCatacomb(f.t[c], f.l[c]): why = "Catacombs go under decks, towers and turrets of level 2 or more."
		elif tool_under == Sim.U_UPPER and f.l[c] < 4: why = "An upper catacomb needs a deck of level 4 or more above it."
		elif tool_under == Sim.U_HATCH and not (f.u[c] & 3): why = "Dig a catacomb under this cell first."
		if why != "":
			if first: menu.status(why, true)
			return
		Sim.setUnder(f, x, z, f.u[c] | tool_under if digging else f.u[c] & ~tool_under)
	elif erase: FieldKit.setCell(f, x, z, 0)
	else:
		var p := FieldKit.piece_of(tool_t)
		if first and f.t[c] == tool_t and p.dir and (f.l[c] == tool_l or tool_t == Sim.T.SWING):
			tool_r = (f.r[c] + 1) & (3 if p.dir == 4 else 1); _refresh_tool()
		FieldKit.setCell(f, x, z, tool_t, tool_l, tool_r)
	map.show_field(f, {})                 # railings and checks catch up when the hand stops
	_play.disabled = true
	_check_in = 0.35

# =============================== keeping, codes, playing ===============================

func _random() -> void:
	if _task >= 0: return
	menu.status("Drawing one…")
	var seed_ := randi() % 1000000000
	_task = WorkerThreadPool.add_task(func() -> void: _made = FieldKit.generatePlayable(seed_))

func _keep() -> void:
	var s := { name = f.name, code = FieldKit.encodeField(f) }
	var at := -1
	for i in slots.size():
		if slots[i].name == s.name: at = i
	if at >= 0: slots[at] = s
	else:
		if slots.size() >= MAX_SLOTS:
			menu.status("%d fields are kept already. Delete one first." % MAX_SLOTS, true); return
		slots.push_front(s)
	_offer(s); _save(); _draw_slots()
	menu.status("Kept %s. It is on the Game page too." % s.name)

func _draw_slots() -> void:
	for c in _slot_box.get_children(): c.queue_free()
	if slots.is_empty(): _slot_box.add_child(Look.label("Fields you keep are listed here.", 18, Look.DIM))
	for s in slots:
		var r := HBoxContainer.new()
		_slot_box.add_child(r)
		var l := Look.label(s.name, 20)
		l.size_flags_horizontal = Control.SIZE_EXPAND_FILL; l.clip_text = true
		r.add_child(l)
		for b in [["Open", func() -> void: _take(Sim.decodeField(s.code))], ["Delete", _forget.bind(s)]]:
			var q := menu.button(r, b[0], b[1])
			q.custom_minimum_size.y = 36; q.add_theme_font_size_override("font_size", 18)

func _forget(s: Dictionary) -> void:
	slots.erase(s)
	var chosen: Dictionary = main._field()
	main.fields = main.fields.filter(func(q): return not (q.get("own", false) and q.name == s.name) or q == chosen)
	main.field_i = maxi(0, main.fields.find(chosen))
	_save(); _draw_slots()
	menu.status("Deleted %s." % s.name)

func _load_code(paste: bool) -> void:
	if paste: _code.text = DisplayServer.clipboard_get().strip_edges()
	var g := Sim.decodeField(_code.text)
	if g.has("error"): menu.status(g.error, true); return
	_take(g); menu.status("Loaded %s." % f.name)

func _copy() -> void:
	DisplayServer.clipboard_set(FieldKit.encodeField(f))
	menu.status("Copied. Paste it anywhere; it loads in the web game too.")

func _use() -> void:
	played = { name = f.name, code = FieldKit.encodeField(f) }
	_save()
	main.use_field(played.name, played.code)
	menu.show_page("game")
	menu.status("%s is on the field." % f.name)

## A palette button with a picture of its piece.
class PieceButton extends Button:
	var key := ""
	func _init() -> void:
		for s in ["normal", "hover", "pressed"]: add_theme_constant_override("h_separation", 0)
	func _draw() -> void:
		var o := Vector2(size.x - 38, 5)
		var s := 32.0
		draw_rect(Rect2(o - Vector2(2, 2), Vector2(s + 4, s + 4)), Color("231b14"))
		if key.is_valid_int():
			var p := FieldKit.piece_of(int(key))
			FieldMap.piece(self, o, s, p.t, 3, 1 if p.dir == 2 else 0)
		elif key == "erase":
			draw_line(o + Vector2(5, 5), o + Vector2(s - 5, s - 5), Look.BLOOD, 4); draw_line(o + Vector2(s - 5, 5), o + Vector2(5, s - 5), Look.BLOOD, 4)
		else:
			draw_rect(Rect2(o, Vector2(s, s)), FieldMap.wood(4))
			if key == "u4": draw_rect(Rect2(o + Vector2(8, 8), Vector2(16, 16)), Color("0d0906")); draw_rect(Rect2(o + Vector2(8, 8), Vector2(16, 16)), Look.TAPE, false, 2)
			else:
				var y := 21.0 if key == "u1" else 11.0
				draw_rect(Rect2(o + Vector2(2, y), Vector2(28, 8)), Color("0d0906")); draw_rect(Rect2(o + Vector2(2, y + 7), Vector2(28, 2)), Look.TAPE if key == "u1" else Color("9fd0ff"))
