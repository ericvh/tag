class_name ComfortPage
extends RefCounted
## The Comfort page: turning, moving, sitting down, the words in front of you. Everything it sets lives in main.gd,
## takes effect at once, and is kept with the other settings.

var main
var menu: Menu

func setup(main_) -> void:
	main = main_
	menu = main.menu
	menu.add_page("comfort", "Comfort", _page)

func _keep(key: String) -> Callable:
	return func(v) -> void:
		main.set(key, v)
		main.save_settings()

func _page(box: VBoxContainer) -> void:
	if main.mode == "play": menu.button(box, "Back to the time out", func() -> void: menu.show_page("pause"), true)
	menu.choice(box, "Turning", [["30", "30° steps"], ["45", "45° steps"], ["smooth", "Smooth"]], main.turning, _keep("turning"),
		"What the stick does when you push it sideways. Steps are easier on the stomach. Turning yourself round always works.")
	menu.choice(box, "Darker edges while moving", [[0, "Off"], [1, "Light"], [2, "Strong"]], main.vignette, _keep("vignette"),
		"Narrows your sight while a stick moves you, which some people find easier on the stomach.")
	menu.choice(box, "Sticks", [[false, "Left moves, right turns"], [true, "Right moves, left turns"]], main.lefty, func(v) -> void:
		_keep("lefty").call(v))
	menu.choice(box, "Playing", [[false, "Standing"], [true, "Sitting down"]], main.seated, func(v) -> void:
		_keep("seated").call(v)
		if main.xr: main.set_height()
		menu.refresh(), "Sitting down, you see from standing height, and crouch by leaning down or with the stick.")
	if main.seated and main.xr:
		menu.button(box, "I am sitting up straight now", func() -> void:
			menu.status("Set: your eyes are %d cm from the floor when you sit up." % roundi(main.set_height() * 100)))
	var tall := []
	for cm in range(-30, 31, 5): tall.append([cm, "As you are" if cm == 0 else "%d cm %s" % [absi(cm), "higher" if cm > 0 else "lower"]])
	menu.choice(box, "Eye height", tall, main.lift_cm, _keep("lift_cm"))
	menu.choice(box, "Size of the words", [[0, "Small"], [1, "Normal"], [2, "Large"]], main.words, _keep("words"), "The words in front of you in a game, and those on your left wrist.")
	menu.choice(box, "Where the words are", [[0, "Low"], [1, "Below the middle"], [2, "Near the middle"]], main.words_at, _keep("words_at"))
	menu.toggle(box, "See your own body", main.body, _keep("body"))
	menu.toggle(box, "Show the frame rate", main.show_meter, _keep("show_meter"), "On your left wrist, with what the rules cost and how much is drawn.")
	if main.xr: menu.button(box, "Recentre", func() -> void: main.recentre(), false)
	else: menu.text(box, "Most of these are for a headset, and do nothing at a desk.")
