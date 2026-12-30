class_name GamePages
extends RefCounted
## The menu pages the single-player game brings: tonight's game, the rules, the time out, and how it ended.

var main
var menu: Menu

func setup(main_) -> void:
	main = main_
	menu = main.menu
	menu.add_page("game", "Game", _game)
	menu.add_page("rules", "Rules", _rules)
	menu.add_page("pause", "Time out", _pause, true)
	menu.add_page("over", "The end", _over, true)

func _put(key: String, value) -> void:
	main.set(key, value)
	main.save_settings()

func _game(box: VBoxContainer) -> void:
	var top := HBoxContainer.new()
	box.add_child(top)
	var names := []
	for i in main.fields.size(): names.append([i, main.fields[i].name])
	var title := menu.heading(top, main._field().name)
	title.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	menu.button(top, "   Deal the cards   ", main.start_game, true)
	menu.choice(box, "Playground", names, main.field_i, func(v) -> void:
		main.field_i = v; title.text = main._field().name; main._show_field(); main.save_settings())
	menu.stepper(box, "Players, you included", main.players, 5, 14, func(v) -> void: _put("players", v),
		"Two stakes and a cross are thrown onto the field; three stakes and two crosses with more than ten players.")
	var team: Array = main._team()
	menu.choice(box, "Who is playing", main.team_choices(), main.team_on, func(v) -> void:
		_put("team_on", v); menu.refresh())
	if team.size():
		var who := [[-1, "A stranger"]]
		for i in team.size(): who.append([i, team[i].name])
		menu.choice(box, "You are", who, main.me_i, func(v) -> void: _put("me_i", v))
	menu.choice(box, "Your card", [["deal", "Deal me one"], ["human", "Human"], ["vampire", "The vampire"]], main.start_as, func(v) -> void: _put("start_as", v))
	menu.choice(box, "Darkness", [["moonlit", "Moonlit"], ["dark", "Dark"], ["pitch", "Pitch dark"]], main.dark, func(v) -> void: _put("dark", v),
		"A black fog closes in once the game starts, and the computer players see no further than you do.")
	menu.choice(box, "Computer players", [["easy", "Easy going"], ["normal", "Evenly matched"], ["hard", "Sharp"]], main.skill, func(v) -> void: _put("skill", v))
	menu.toggle(box, "Hidden identities", main.conceal, func(v) -> void: _put("conceal", v),
		"On: vampires look exactly like everyone else. Off is the easy game: eyes glow, red for vampires and blue for humans.")
	menu.choice(box, "Sunrise after", [[60, "1 minute"], [120, "2 minutes"], [180, "3 minutes"], [300, "5 minutes"]], main.sunrise, func(v) -> void: _put("sunrise", v),
		"The last human or last vampire wins alone by staying out of sight this long.")
	menu.choice(box, "Hightower", [["off", "Off"], ["npc", "Computer players"], ["you", "You and another"]], main.hightower, func(v) -> void: _put("hightower", v),
		"Before the call, a pair raise an arch of clasped hands. If either drew the vampire card, both start as vampires.")
	menu.choice(box, "Ground", [["mulch", "Wood chips"], ["lava", "Lava"]], main.ground, func(v) -> void:
		_put("ground", v); main._show_field())
	menu.choice(box, "Graphics", [["cinematic", "Cinematic"], ["plain", "Plain"]], main.graphics, func(v) -> void:
		_put("graphics", v); Cine.use(v != "plain", main.env, main.scenery),
		"Cinematic: a brighter moon and deeper dark, an edge of light on people, mist, and grain in the wood. How far you can see is the same in both.")
	menu.choice(box, "How people look", [["real", "Realistic"], ["simple", "Simple figures"]], main.people, func(v) -> void: _put("people", v),
		"Realistic people take a moment each to appear. Simple figures are faster: try them if the game stutters. Bears and bunnies are always simple figures.")
	menu.toggle(box, "Spoken lines", main.spoken, func(v) -> void: _put("spoken", v))

func _pause(box: VBoxContainer) -> void:
	menu.heading(box, "Time out")
	menu.text(box, "Everyone stays where they are." if main.paused else "The others are still playing.")
	menu.button(box, "Carry on", main.resume, true)
	main.rooms.pause_buttons(box)
	menu.toggle(box, "Spoken lines", main.spoken, func(v) -> void: _put("spoken", v))
	menu.button(box, "Comfort", func() -> void: menu.show_page("comfort"))
	menu.heading(box, "Controls")
	_controls(box)

func _over(box: VBoxContainer) -> void:
	var o: Dictionary = main.over_info
	if o.is_empty(): return
	menu.heading(box, o.title)
	menu.text(box, o.text, Look.MOON, 26)
	var row := HBoxContainer.new()
	row.add_theme_constant_override("separation", 60)
	box.add_child(row)
	for s in o.stats:
		var v := VBoxContainer.new()
		row.add_child(v)
		v.add_child(Look.label(str(s[0]), 52, Look.WOOD, "display"))
		v.add_child(Look.label(s[1], 21, Look.DIM))
	if main.rooms.may_deal(): menu.buttons(box, [["Deal again", main.start_game, true], ["Back to the field", main.end_game]])
	else:
		menu.text(box, "The host deals the next one.")
		menu.button(box, "Back to the lobby", main.end_game)

func _controls(box: VBoxContainer) -> void:
	var frame: bool = main.xr and main.frame_pads()
	var look := "left" if main.lefty else "right"
	var rows := [
		["Move", ("Right" if main.lefty else "Left") + " stick. Push it less than half way to sneak; click it in to run.", "W A S D and the mouse. Shift runs, Z sneaks."],
		["Turn", "Turn round, or %s stick left and right." % look, "Mouse"],
		["Hidden and ready", "Trigger", "R"],
		["Jump, climb a ledge", "A", "Space"],
		["Get down, get up", "Really crouch or lie down, or %s stick down and up. The same to use a hatch." % look, "X, and Space to rise"],
		["Climb", "Grip a deck, rail or rung and pull. Let go mid-swing to fling yourself.", "Space, facing it"],
		["Pick up a weapon", "Grip, near it. Grip again with that hand to drop it.", "E"],
		["Stab, wave, tag", "Do it with your hand, or pull a trigger.", "Click, or F"],
		["Invoke the cross", "Trigger, with the cross in hand", "V"],
		["Cover your eyes", "Hold an empty hand in front of your face", "Q"],
		["Bat, Snatch, Mesmerize", "B, aimed with the right hand; X or d-pad down; Y or d-pad up" if frame else "B, aimed with the right hand; X; Y", "1, 2, 3"],
		["Call a count", "Click the %s stick" % look, "C"],
		["Time out", "View button, left hand, or Menu button, right hand" if frame else "Menu button, left hand", "Esc"],
	]
	var grid := GridContainer.new()
	grid.columns = 2
	grid.add_theme_constant_override("h_separation", 24); grid.add_theme_constant_override("v_separation", 8)
	box.add_child(grid)
	for r in rows:
		var l := Look.label(r[0], 22, Look.DIM)
		l.custom_minimum_size.x = 300
		grid.add_child(l)
		menu.text(grid, r[1] if main.xr else r[2], Look.MOON, 22)
	if main.xr and not frame: menu.text(box, "With no controllers: pinch left to walk where you look, pinch right to act, both to jump. Walk over a weapon to pick it up, make a fist to take hold and climb, and turn your left palm to your face for Bat, Snatch, Mesmerize and Count: poke one with your other hand. Bat then goes where you point and pinch. Pinch the left hand while its palm faces you for a time out.", Look.DIM, 22)

const RULES := [
	["Night, wood, five or more.", "Everyone draws a card, and whoever holds the ace of spades starts as the vampire. Nobody else knows who. Then everyone has up to two minutes to go and hide. The call, \"the game is afoot\", comes as soon as every person has said they are ready."],
	["Stay on the wood.", "Touch the ground and you are stunned for ten seconds: rooted, counting out loud, and fair game. At ten you go straight to the nearest wood, and nowhere else, or you count again."],
	["Under the decks are the catacombs.", "You crouch to get through them, and under the low decks you go on your belly. Nobody can see in except through a doorway. Hatches join the levels."],
	["Netting is a preacher trap.", "It holds you up and slows you to a wade, vampire or not."],
	["You can run, but not for long.", "Breath comes back slowly on the move and quickly if you keep still. Hanging by your hands costs breath as well."],
	["You can sneak.", "Footsteps carry. The computer players hear running from about ten metres, walking from six, and sneaking only from a step or two away."],
	["Nothing is live until the call has been said.", "No weapon may be picked up, and nobody tagged, until then."],
	["Vampires tag", "with a light hand on the shoulder. The new vampire has to howl."],
	["Humans have the weapons,", "padded and taped so they glint. Vampires may never touch them."],
	["The stake", "turns a vampire human again when it touches chest or back. The sides do not count. It has one use, then it is thrown over the shoulder. A vampire cannot reach round a stake that is pointed at them, so they come from behind."],
	["Stake a human and you make a ghost,", "out of the game and free to haunt you. So offer the handshake first: hold the weapon out. A human will touch it. A vampire cannot."],
	["The cross", "keeps back every vampire in front of you and in sight. Invoke it and they must run for ten seconds, then it is thrown away too."],
	["Two weapons at once", "and neither works."],
	["Just turned, either way,", "you are nothing for ten seconds. Nobody can touch you and the ground is safe."],
	["Three powers, once each per time you are turned.", "Bat: point at wood and run to it straight over the ground. Snatch: grab an arm or an ankle, stake or no stake. Mesmerize: order a human who is looking your way to throw their weapon. An arm over the eyes blocks it."],
	["Counts.", "Think the whole field is on your side? Call a count and your side counts off in order. If it stops, someone is still out there. If it runs to the end, the game is over."],
	["Sunrise.", "The last one of a kind who hides long enough wins alone."],
	["Hightower, if you want it.", "Before the call, two players stand somewhere high and raise clasped hands. If either drew the vampire card, both start as vampires. If neither did, everyone watching has just learned two humans."],
]

func _rules(box: VBoxContainer) -> void:
	menu.heading(box, "How it is played")
	for i in RULES.size():
		var r := HBoxContainer.new()
		r.add_theme_constant_override("separation", 14)
		box.add_child(r)
		var n := Look.label(str(i + 1), 26, Look.WOOD, "display")
		n.custom_minimum_size.x = 36
		n.size_flags_vertical = Control.SIZE_SHRINK_BEGIN
		r.add_child(n)
		var v := VBoxContainer.new()
		v.size_flags_horizontal = Control.SIZE_EXPAND_FILL
		v.add_theme_constant_override("separation", 0)
		r.add_child(v)
		v.add_child(Look.label(RULES[i][0], 24, Look.MOON, "bold"))
		menu.text(v, RULES[i][1], Look.DIM, 22)
	menu.heading(box, "Controls")
	_controls(box)
	menu.text(box, "Rules after kslawson's 2000 write-up, Vampire Tag, on Everything2.")
