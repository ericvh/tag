class_name CastPage
extends Control
## The Cast tab: make people up, give them lines, record the lines, and pass a cast about as a code.
## The web game's site/castui.js, laid out for a laser. The people themselves are kept by CastStore.

var main
var menu: Menu
var store: CastStore
var sel := ""                    # id of the one being edited
var part := "look"               # look, lines, move
var rec: Recorder

var _group: Label
var _list: VBoxContainer
var _restore: Button
var _name: LineEdit
var _me: Button
var _mid: Control
var _parts := {}
var _scroll: ScrollContainer
var _view: SubViewport
var _stand: Node3D
var _fig: Figure
var _still := Sim.Agent.new()
var _stale := false
var _wait := 0.0
var _turn := 0.0
var _hear: AudioStreamPlayer
var _rec_at := []                # [character id, line key, n] of the recording under way
var _rec_btn: Button
var _del_armed := false
var _dirty := false

func setup(main_) -> void:
	main = main_; menu = main.menu; store = main.store
	rec = Recorder.new(); add_child(rec)
	rec.finished.connect(_recorded)
	_hear = AudioStreamPlayer.new(); add_child(_hear)
	_build()
	_first()
	menu.add_tab("cast", "Cast", self)

func who():
	var c = store.find(sel)
	return c if c != null and c.group == store.group else null

func _first() -> void:
	var p := store.people(store.group)
	sel = p[0].id if p.size() else ""

func _at(c: Control, x: float, y: float, w: float, h: float, parent: Control = self) -> Control:
	c.position = Vector2(x, y); c.size = Vector2(w, h); c.custom_minimum_size = Vector2(w, h)
	parent.add_child(c)
	return c

func _button(text: String, act: Callable, size_ := 21) -> Button:
	var b := Button.new()
	b.text = text; b.focus_mode = Control.FOCUS_NONE
	b.add_theme_font_size_override("font_size", size_)
	if act.is_valid(): b.pressed.connect(act)
	return b

func _build() -> void:
	# left: the groups and who is in this one
	_at(_button("<", _step_group.bind(-1)), 30, 10, 44, 46)
	_group = Look.label("", 21)
	_group.horizontal_alignment = HORIZONTAL_ALIGNMENT_CENTER; _group.vertical_alignment = VERTICAL_ALIGNMENT_CENTER; _group.clip_text = true
	_at(_group, 76, 10, 182, 46)
	_at(_button(">", _step_group.bind(1)), 260, 10, 44, 46)
	var ng := LineEdit.new()
	ng.placeholder_text = "a new group"; ng.max_length = 24
	ng.add_theme_font_size_override("font_size", 20)
	_at(ng, 30, 62, 186, 44); Keys.attach(ng, menu.root)
	_at(_button("Start", func() -> void: _new_group(ng)), 222, 62, 82, 44)
	var sc := ScrollContainer.new()
	sc.horizontal_scroll_mode = ScrollContainer.SCROLL_MODE_DISABLED
	_at(sc, 30, 116, 274, 440)
	_list = VBoxContainer.new()
	_list.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	sc.add_child(_list)
	_restore = _button("Bring back who is missing", _bring_back, 18)
	_at(_restore, 30, 566, 274, 42)
	_at(_button("Add someone", _add), 30, 616, 274, 50)
	# middle: the person, turning slowly under a lamp
	_mid = _at(Control.new(), 324, 0, 300, 676)
	_view = SubViewport.new()
	_view.size = Vector2i(300, 470); _view.own_world_3d = true; _view.transparent_bg = true
	_view.msaa_3d = Viewport.MSAA_4X
	_view.render_target_update_mode = SubViewport.UPDATE_DISABLED
	add_child(_view)
	_light_stage()
	var pic := TextureRect.new()
	pic.texture = _view.get_texture(); pic.mouse_filter = Control.MOUSE_FILTER_STOP
	pic.gui_input.connect(func(e: InputEvent) -> void:
		if e is InputEventMouseMotion and e.button_mask & MOUSE_BUTTON_MASK_LEFT: _turn += e.relative.x * 0.012)
	_at(pic, 0, 8, 300, 470, _mid)
	_name = LineEdit.new()
	_name.max_length = 18; _name.placeholder_text = "Their name"
	_name.text_changed.connect(func(t: String) -> void:
		var c = who()
		if c != null: c.name = CastKit.clean_name(t); _changed(false); _draw_list())
	_at(_name, 0, 486, 300, 48, _mid); Keys.attach(_name, menu.root)
	_me = _button("", _toggle_me)
	_at(_me, 0, 542, 300, 46, _mid)
	_at(_button("Copy person", _copy_person, 19), 0, 616, 146, 50, _mid)
	_at(_button("Remove", _remove, 19), 154, 616, 146, 50, _mid)
	# right: looks, lines, moving
	var x := 644.0
	for q in [["look", "Looks"], ["lines", "Lines"], ["move", "Codes"]]:
		var b := _button(q[1], func() -> void: part = q[0]; _draw_part())
		_parts[q[0]] = b
		_at(b, x, 10, 196, 46); x += 204
	_scroll = ScrollContainer.new()
	_scroll.horizontal_scroll_mode = ScrollContainer.SCROLL_MODE_DISABLED
	_at(_scroll, 644, 66, 612, 606)

func _light_stage() -> void:
	_stand = Node3D.new(); _view.add_child(_stand)
	var we := WorldEnvironment.new()
	var e := Environment.new()
	e.background_mode = Environment.BG_COLOR; e.background_color = Color("1d2747")
	e.ambient_light_source = Environment.AMBIENT_SOURCE_COLOR; e.ambient_light_color = Color("aec4ff"); e.ambient_light_energy = 0.7
	we.environment = e; _view.add_child(we)
	var sun := DirectionalLight3D.new()
	sun.light_color = Color("ffe6c4"); sun.light_energy = 1.5; sun.rotation = Vector3(-0.7, 0.6, 0); _view.add_child(sun)
	var cam := Camera3D.new()
	cam.fov = 34; cam.position = Vector3(0, 1.08, 3.9); _view.add_child(cam); cam.make_current()

func opened() -> void:
	_view.render_target_update_mode = SubViewport.UPDATE_ALWAYS
	_draw_all()

func closed() -> void:
	rec.cancel(); _rec_at = []; _hear.stop()
	_view.render_target_update_mode = SubViewport.UPDATE_DISABLED
	if _dirty: store.save(); _dirty = false
	main.cast_changed()

func _process(dt: float) -> void:
	if not is_visible_in_tree(): return
	_wait -= dt
	if _stale and _wait <= 0:
		_stale = false; _wait = 0.12                      # a slider being dragged asks for a new body many times a second
		if _fig != null: _fig.drop_person(); _fig.queue_free(); _fig = null
		var c = who()
		if c != null:
			_fig = Figure.from_look(c.look, 1 + store.people(store.group).find(c))
			_stand.add_child(_fig)
			_fig.want_person()
			for s in 2:
				_fig.joints["elbow%d" % s].rotation.x = -0.22; _fig.joints["arm%d" % s].rotation.z = -0.06 if s else 0.06
	if _dirty and _wait <= -1.0:
		_dirty = false; _wait = 0.0
		if not store.save(): menu.status("This could not be saved. Copy the cast code to keep it.", true)
	_turn += dt * 0.5
	_stand.rotation.y = _turn
	if _fig != null and _fig.person != null: _fig.person.follow(_fig, _still, 0.0)
	if rec.on and _rec_btn != null and is_instance_valid(_rec_btn): _rec_btn.text = "Stop " + "|".repeat(1 + int(rec.level * 5))

## Something about the person changed: keep it, and dress them again if it shows.
func _changed(shows := true) -> void:
	_dirty = true
	if shows: _stale = true

# =============================== who ===============================

func _draw_all() -> void:
	_del_armed = false
	_group.text = "%s (%d)" % [CastStore.label(store.group), store.people(store.group).size()]
	_draw_list()
	var c = who()
	_mid.visible = c != null
	if c != null:
		_name.text = c.name
		_me.text = "This one is me" if c.me else "Make this one me"
		menu._light(_me, c.me)
	_restore.visible = store.is_team(store.group) and CastKit.teams().any(func(t): return t.name == store.group and t.members.any(func(m): return store.find(m.id) == null))
	_stale = true
	_draw_part()

func _draw_list() -> void:
	for q in _list.get_children():
		_list.remove_child(q); q.queue_free()
	var p := store.people(store.group)
	if p.is_empty(): menu.text(_list, "Nobody in this group yet.", Look.DIM, 20)
	for c in p:
		var b := _button(c.name + ("  (you)" if c.me else ""), func() -> void: sel = c.id; _draw_all())
		b.alignment = HORIZONTAL_ALIGNMENT_LEFT; b.clip_text = true; b.custom_minimum_size.y = 42
		menu._light(b, c.id == sel)
		_list.add_child(b)

func _step_group(step: int) -> void:
	var g := store.groups()
	_go_group(g[posmod(g.find(store.group) + step, g.size())])

func _go_group(g: String) -> void:
	store.group = g; store.save(); _first(); _draw_all()

func _new_group(e: LineEdit) -> void:
	var g := CastKit.clean_group(e.text)
	if g == "": menu.status("Give the group a name first.", true); return
	if not store.groups().has(g) and store.groups().size() >= CastKit.MAX_GROUPS: menu.status("Eight groups is the limit. Empty one out first.", true); return
	e.text = ""; _go_group(g)

func _bring_back() -> void:
	var n := store.restore(store.group)
	store.save()
	if who() == null: _first()
	_draw_all(); menu.status("%d back in %s." % [n, store.group])

func _full() -> bool:
	if store.people(store.group).size() < CastKit.GROUP_SIZE: return false
	menu.status("Fourteen is a full game. Start another group for more.", true)
	return true

func _add() -> void:
	if _full(): return
	var n := store.people(store.group).size()
	var c := CastKit.new_character("Player %d" % (n + 1) if (n or store.group != "") else "Me", CastKit.look_for(3 + n * 7 + randi() % 90), store.group)
	c.me = n == 0 and store.group == ""
	store.cast.append(c); sel = c.id; store.save(); _draw_all()

func _copy_person() -> void:
	var c = who()
	if c == null or _full(): return
	var d := CastKit.clean_character(c)
	d.me = false; d.name = (c.name + " 2").left(18)
	store.cast.append(d); sel = d.id; store.save(); _draw_all()

func _remove() -> void:
	var c = who()
	if c == null: return
	if not _del_armed:
		_del_armed = true; menu.status("Press Remove again to take %s out, recordings and all." % c.name, true); return
	store.remove(c); _first(); _draw_all(); menu.status("%s is gone." % c.name)

func _toggle_me() -> void:
	var c = who()
	if c == null: return
	var on: bool = not c.me
	for o in store.people(store.group): o.me = false
	c.me = on; store.save(); _draw_all()

# =============================== looks ===============================

func _draw_part() -> void:
	for k in _parts: menu._light(_parts[k], k == part)
	var keep := _scroll.scroll_vertical
	for q in _scroll.get_children():
		if q is VBoxContainer: _scroll.remove_child(q); q.queue_free()
	var box := VBoxContainer.new()
	box.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	box.add_theme_constant_override("separation", 8)
	_scroll.add_child(box)
	if part == "move": _codes(box)
	elif who() == null: menu.text(box, "Add someone to begin." if store.people(store.group).is_empty() else "Pick someone from the list.")
	elif part == "look": _looks(box, who())
	else: _lines(box, who())
	_scroll.set_deferred("scroll_vertical", keep)

func _row(box: Container, label: String) -> HBoxContainer:
	var r := HBoxContainer.new()
	r.add_theme_constant_override("separation", 6)
	box.add_child(r)
	var l := Look.label(label, 21, Look.DIM)
	l.custom_minimum_size = Vector2(142, 46); l.vertical_alignment = VERTICAL_ALIGNMENT_CENTER
	r.add_child(l)
	return r

func _pick(box: Container, label: String, options: Array, now, change: Callable) -> void:
	var r := _row(box, label)
	var at := [0]
	for i in options.size():
		if options[i][0] == now: at[0] = i
	if options.size() <= 3:
		var made := []
		for o in options:
			var b := _button(o[1], func() -> void:
				for m in made: menu._light(m[0], m[1] == o[0])
				change.call(o[0]), 19)
			b.size_flags_horizontal = Control.SIZE_EXPAND_FILL
			made.append([b, o[0]]); menu._light(b, o[0] == now); r.add_child(b)
		return
	var out := Look.label(options[at[0]][1], 22)
	out.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	out.horizontal_alignment = HORIZONTAL_ALIGNMENT_CENTER; out.vertical_alignment = VERTICAL_ALIGNMENT_CENTER
	var go := func(step: int) -> void:
		at[0] = posmod(at[0] + step, options.size()); out.text = options[at[0]][1]; change.call(options[at[0]][0])
	for step in [-1, 1]:
		var b := _button("<" if step < 0 else ">", go.bind(step))
		b.custom_minimum_size.x = 60; r.add_child(b)
		if step < 0: r.add_child(out)

func _swatches(box: Container, label: String, colours: Array, now: int, change: Callable) -> void:
	var r := _row(box, label)
	var made := []
	var ring := func(b: Button, i: int, on: bool) -> void:
		for s in ["normal", "hover", "pressed"]: b.add_theme_stylebox_override(s, Look.box(Color.hex((int(colours[i]) << 8) | 0xFF), Look.TAPE if on else (Look.MOON if s == "hover" else Look.LINE), 6, 4, 4 if on else 2))
	for i in colours.size():
		var b := _button("", func() -> void:
			for k in made.size(): ring.call(made[k], k, k == i)
			change.call(i))
		b.custom_minimum_size = Vector2(26, 42); b.size_flags_horizontal = Control.SIZE_EXPAND_FILL
		made.append(b); ring.call(b, i, i == now); r.add_child(b)

func _slider(box: Container, label: String, lo: int, hi: int, now: int, say: Callable, change: Callable) -> void:
	var r := _row(box, label)
	var s := HSlider.new()
	s.min_value = lo; s.max_value = hi; s.step = 1; s.value = now; s.focus_mode = Control.FOCUS_NONE
	s.size_flags_horizontal = Control.SIZE_EXPAND_FILL; s.size_flags_vertical = Control.SIZE_FILL
	s.scrollable = false
	r.add_child(s)
	var out := Look.label(say.call(now), 20)
	out.custom_minimum_size.x = 176; out.horizontal_alignment = HORIZONTAL_ALIGNMENT_RIGHT; out.vertical_alignment = VERTICAL_ALIGNMENT_CENTER
	r.add_child(out)
	s.value_changed.connect(func(v: float) -> void: out.text = say.call(int(v)); change.call(int(v)))

func _word(box: Container, label: String, now: String, longest: int, hint: String, change: Callable) -> void:
	var r := _row(box, label)
	var e := LineEdit.new()
	e.text = now; e.max_length = longest; e.placeholder_text = hint
	e.add_theme_font_size_override("font_size", 22); e.custom_minimum_size.y = 46
	e.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	e.text_changed.connect(change)
	r.add_child(e); Keys.attach(e, menu.root)

func _looks(box: VBoxContainer, c: Dictionary) -> void:
	var L: Dictionary = c.look
	var put := func(k: String) -> Callable: return func(v) -> void: L[k] = v; _changed()
	var over := func(k: String, finer: Array) -> Callable: return func(v) -> void: L[k] = v; CastKit.forget_fine(L, finer); _changed()
	var again := func(k: String) -> Callable: return func(v) -> void: L[k] = v; _changed(); _draw_part.call_deferred()
	var beast: bool = L.creature != "none"
	_pick(box, "They are", CastKit.CREATURES, L.creature, func(v) -> void:
		L.creature = v
		if v == "bunny" and L.fur == 0: L.fur = 6
		_changed(); _draw_part.call_deferred())
	if beast: menu.text(box, "Fur instead of skin, and no hair, beard, glasses, mask or trousers. A top still goes on, if you pick one.", Look.DIM, 19)
	_pick(box, "Gender", [["f", "Woman"], ["m", "Man"]], L.sex, over.call("sex", ["hair", "beard", "bust"]))
	_slider(box, "Height", CastKit.HEIGHT[0], CastKit.HEIGHT[1], L.height, func(v: int) -> String: return "%s, %d cm" % [CastKit.feet(v), v], put.call("height"))
	_slider(box, "Weight", CastKit.WEIGHT[0], CastKit.WEIGHT[1], L.weight, func(v: int) -> String: return "%s, %d kg" % [CastKit.pounds(v), v], put.call("weight"))
	if beast: _swatches(box, "Fur", CastKit.FUR, L.fur, put.call("fur"))
	else:
		_swatches(box, "Skin", CastKit.SKIN, L.skin, over.call("skin", ["tone", "african", "asian", "european"]))
		_pick(box, "Hair", CastKit.HAIR, L.hair, over.call("hair", ["hair", "length"]))
		_swatches(box, "Hair colour", CastKit.HAIRCOL, L.hairColor, over.call("hairColor", ["hairColor"]))
		_pick(box, "Beard", [["none", "None"], ["full", "Full"], ["chin", "Thin chin"]], L.beard, over.call("beard", ["beard"]))
	_pick(box, "Top", CastKit.OUTFITS, L.outfit, again.call("outfit"))
	if not beast: _pick(box, "Legs", CastKit.LEGS, L.legs, put.call("legs"))
	var kinds := [["none", "Nothing"], ["emblem", "An emblem"], ["text", "Words"], ["image", "A picture"]]
	_pick(box, "On the shirt", kinds, L.logo.kind, func(v) -> void: L.logo.kind = v; _changed(); _draw_part.call_deferred())
	if L.logo.kind == "emblem": _pick(box, "Emblem", CastKit.EMBLEMS, L.logo.emblem, func(v) -> void: L.logo.emblem = v; _changed())
	if L.logo.kind == "text": _word(box, "Words", L.logo.text, 28, "a band, a slogan", func(t: String) -> void: L.logo.text = t.left(28); _changed())
	if L.logo.kind == "image": _pictures(box, c)
	if L.logo.kind != "none" and L.outfit in ["jacket", "trench", "layers", "none"]: menu.text(box, "Nothing to show it on with that top. Pick a shirt.", Look.DIM, 19)
	for q in ([["Cape", "cape"], ["Streamers", "streamers"]] if beast else [["Glasses", "glasses"], ["Cape", "cape"], ["Mask", "mask"], ["Streamers", "streamers"]]):
		_pick(box, q[0], [[true, "On"], [false, "Off"]], L[q[1]], put.call(q[1]))
	_word(box, "Shield says", L.shield, 10, "no shield", func(t: String) -> void: L.shield = CastKit.clean_look({ shield = t }).shield; _changed())

## Choosing a picture for the shirt: any in the game's folder, or one from the device's own file chooser.
func _pictures(box: Container, c: Dictionary) -> void:
	var use := func(path: String) -> void:
		var url := CastFile.shirt_picture(path)
		if url == "": menu.status("That picture could not be read. PNG, JPEG and WebP work.", true); return
		c.look.logo.img = url; c.look.logo.kind = "image"
		_changed(); _draw_part.call_deferred(); menu.status("That is on the shirt now.")
	var r := _row(box, "Picture")
	if c.look.logo.img == "": r.add_child(Look.label("none yet", 20, Look.DIM))
	if Files.can_choose():
		var b := _button("Choose a file", func() -> void: Files.choose("*.png,*.jpg,*.jpeg,*.webp;Pictures;image/png,image/jpeg,image/webp", use), 19)
		b.size_flags_horizontal = Control.SIZE_EXPAND_FILL; r.add_child(b)
	var found := Files.listed(["png", "jpg", "jpeg", "webp"])
	for path in found.slice(0, 6):
		var b := _button(path.get_file(), use.bind(path), 19)
		b.alignment = HORIZONTAL_ALIGNMENT_LEFT; b.clip_text = true; box.add_child(b)
	menu.text(box, "Pictures copied into %s show here." % Files.where() if found.is_empty() else "From %s." % Files.where(), Look.DIM, 18)

# =============================== lines and recordings ===============================

func _lines(box: VBoxContainer, c: Dictionary) -> void:
	menu.text(box, "Who they are and how they talk", Look.DIM, 20)
	_word(box, "Description", c.prompt, 1200, "for whoever writes their lines", func(t: String) -> void: c.prompt = t.left(1200); _changed(false))
	menu.text(box, "Having Claude write the lines from this works only in the copy of the web game inside Claude. Lines written there come over in a cast code.", Look.DIM, 19)
	menu.text(box, "Up to three ways of saying each. Record one and the game plays the recording instead of the computer's voice.", Look.DIM, 19)
	for def in CastKit.lines():
		menu.text(box, def.when, Look.WOOD, 20)
		if def.get("fixed", false):
			_say_row(box, c, def, 0, def.text, def.text); continue
		var own: Array = c.lines.get(def.key, [])
		for n in mini(own.size() + 1, CastKit.MAX_VARIANTS):
			var typed: String = own[n] if n < own.size() else ""
			# with nothing typed, the first row stands for the stock line, which can be recorded as it is
			_say_row(box, c, def, n, typed, typed if typed != "" else (def.text[0] if (n == 0 and def.text.size()) else ""))

func _say_row(box: Container, c: Dictionary, def: Dictionary, n: int, typed: String, spoken: String) -> void:
	var r := HBoxContainer.new()
	r.add_theme_constant_override("separation", 6)
	box.add_child(r)
	if def.get("fixed", false):
		var l := Look.label("“%s”" % typed, 21)
		l.size_flags_horizontal = Control.SIZE_EXPAND_FILL; l.vertical_alignment = VERTICAL_ALIGNMENT_CENTER; l.clip_text = true
		r.add_child(l)
	else:
		var e := LineEdit.new()
		e.text = typed; e.max_length = CastKit.MAX_LINE
		e.placeholder_text = "another way of saying it" if n else (spoken if spoken != "" else "nothing: they howl")
		e.add_theme_font_size_override("font_size", 20); e.custom_minimum_size.y = 44
		e.size_flags_horizontal = Control.SIZE_EXPAND_FILL
		r.add_child(e); Keys.attach(e, menu.root)
		# taken when they have finished with the box, because it can add or close up a row
		e.focus_exited.connect(func() -> void: _set_line(c, def.key, n, e.text))
		e.text_submitted.connect(func(_t: String) -> void: e.release_focus())
	if spoken == "": return
	var clip := store.clip(c.id, def.key, n)
	var rb := _button("Again" if clip else "Record", Callable(), 18)
	rb.custom_minimum_size.x = 84
	rb.pressed.connect(func() -> void: _record(c.id, def.key, n, rb))
	r.add_child(rb)
	var pb := _button("Play" if clip else "Hear", func() -> void: _listen_to(c, def, n, spoken), 18)
	pb.custom_minimum_size.x = 62; r.add_child(pb)
	if clip:
		var xb := _button("Forget", func() -> void: store.forget_clip(c.id, def.key, n); _draw_part(), 18)
		xb.custom_minimum_size.x = 74; r.add_child(xb)

func _set_line(c: Dictionary, key: String, n: int, text: String) -> void:
	var was: Array = c.lines.get(key, [])
	var t := CastKit.clean_line(text)
	if t == (was[n] if n < was.size() else ""): return
	var arr := was.duplicate()
	if t == "":
		# the ways after it move up one, and their recordings with them
		arr.remove_at(n)
		store.forget_clip(c.id, key, n)
		for k in range(n + 1, was.size()):
			var w := store.clip(c.id, key, k)
			if w != null: store.put_clip(c.id, key, k - 1, w); store.forget_clip(c.id, key, k)
	else:
		if n < arr.size(): arr[n] = t
		else: arr.append(t)
		if store.clip(c.id, key, n) != null:
			store.forget_clip(c.id, key, n); menu.status("The words changed, so the old recording of them is gone.")
	if arr.is_empty(): c.lines.erase(key)
	else: c.lines[key] = arr
	_changed(false); _draw_part.call_deferred()

func _listen_to(c: Dictionary, def: Dictionary, n: int, spoken: String) -> void:
	var clip := store.clip(c.id, def.key, n)
	if clip != null: _hear.stream = clip; _hear.play()
	elif not main.speak("The game, is afoot!" if def.key == "call" else spoken, def.style, 1.0): menu.status("Nothing here can speak. Record the line instead.", true)

func _record(id: String, key: String, n: int, b: Button) -> void:
	if rec.on:
		var same := _rec_at == [id, key, n]
		rec.stop()
		if same: return
		menu.status("Press Record on the next one now."); return
	if main.rooms.voice != null and main.rooms.voice.on: menu.status("The room is using the microphone. Turn voice off first.", true); return
	_hear.stop()
	var why := rec.start()
	if why != "": menu.status(why, true); return
	_rec_at = [id, key, n]; _rec_btn = b
	menu._light(b, true)
	menu.status("Recording. Say the line, then press Stop. It stops by itself after six seconds.")

func _recorded(clip: AudioStreamWAV, why: String) -> void:
	if clip == null: menu.status(why, true)
	elif _rec_at.size() and store.find(_rec_at[0]) != null:
		menu.status("Recorded. Press Play to hear it." if store.put_clip(_rec_at[0], _rec_at[1], _rec_at[2], clip) else "The recording could not be saved.")
	_rec_at = []; _rec_btn = null
	if is_visible_in_tree(): _draw_part()

# =============================== codes ===============================

func _codes(box: VBoxContainer) -> void:
	menu.text(box, "A cast code carries everyone in a group: looks, names, descriptions and lines, but not recordings. It works in the web game too.", Look.DIM, 21)
	menu.button(box, "Copy the code for %s" % CastStore.label(store.group), func() -> void:
		if store.people(store.group).is_empty(): menu.status("Nobody is in this group yet.", true); return
		DisplayServer.clipboard_set(CastKit.encode_cast(store.people(store.group))); menu.status("Copied. Paste it into the web game, or send it to someone."))
	menu.button(box, "Load the code I have copied", func() -> void: load_code(DisplayServer.clipboard_get()), true)
	menu.text(box, "To bring a cast over: open the web game in the headset's own browser, press Copy cast code on its Cast tab, then come back here.", Look.DIM, 19)
	var e := LineEdit.new()
	e.placeholder_text = "or put it here: VTC1~…"; e.custom_minimum_size.y = 48
	box.add_child(e); Keys.attach(e, menu.root)
	menu.button(box, "Load it", func() -> void: load_code(e.text))
	menu.text(box, "A cast file carries the recordings as well. The web game saves and loads the same files.", Look.DIM, 21)
	menu.button(box, "Save a cast file for %s" % CastStore.label(store.group), func() -> void:
		if _dirty: store.save(); _dirty = false
		var got := CastFile.save(store, store.group)
		if got.has("error"): menu.status(got.error, true)
		else:
			menu.status("Saved %s: %d %s, %d recording%s. It is in %s." % [got.path.get_file(), got.people, "person" if got.people == 1 else "people", got.clips, "" if got.clips == 1 else "s", Files.where()], false, 20.0)
			_draw_part.call_deferred())
	if Files.can_choose(): menu.button(box, "Load a cast file from this device", func() -> void: Files.choose("*.json;Cast files;application/json", load_file))
	var found := Files.listed(["json"])
	for path in found.slice(0, 8): menu.button(box, "Load %s" % path.get_file(), load_file.bind(path))
	if found.is_empty(): menu.text(box, "Cast files copied into %s show here." % Files.where(), Look.DIM, 19)

func load_file(path: String) -> void:
	var got := CastFile.load_file(store, path)
	if got.has("error"): menu.status(got.error, true); return
	_go_group(got.group); menu.status(got.said + ".", false, 14.0)


func load_code(code: String) -> void:
	var got := CastKit.decode_cast(code)
	if got.has("error"): menu.status(got.error, true); return
	if got.cast.is_empty(): menu.status("That code has nobody in it.", true); return
	var g: String = got.cast[0].group
	var said := store.take_in(got.cast)
	_go_group(g); menu.status(said + ".")
