class_name Look
extends RefCounted
## The one visual style for everything flat: the menu, the words in the headset, the dealt card.
## The colours and the two typefaces are the web page's.

const NIGHT := Color("080d1c")
const PANEL := Color("111930")
const RAISE := Color("1a2442")
const LINE := Color("2a3558")
const MOON := Color("e4e9f5")
const DIM := Color("9aa5c2")
const WOOD := Color("c9ae7a")
const BLOOD := Color("d2504a")
const TAPE := Color("d6ee58")
const HUMAN := Color("bfe0ff")
const VAMPIRE := Color("ff8d84")

static var _fonts := {}
static var _theme: Theme

## "body", "bold" or "display". Falls back to the engine's own font when the project has not been imported yet.
static func font(which: String) -> Font:
	if not _fonts.has(which):
		var path := "res://fonts/%s.woff2" % which
		_fonts[which] = load(path) if ResourceLoader.exists(path) else ThemeDB.fallback_font
	return _fonts[which]

static func box(fill: Color, edge := Color.TRANSPARENT, radius := 10, pad := 12, thick := 2) -> StyleBoxFlat:
	var s := StyleBoxFlat.new()
	s.bg_color = fill; s.border_color = edge
	s.set_border_width_all(thick if edge.a > 0 else 0)
	s.set_corner_radius_all(radius)
	s.content_margin_left = pad; s.content_margin_right = pad; s.content_margin_top = pad * 0.5; s.content_margin_bottom = pad * 0.5
	return s

static func theme() -> Theme:
	if _theme != null: return _theme
	var t := Theme.new()
	t.default_font = font("body"); t.default_font_size = 26
	t.set_color("font_color", "Label", MOON)
	for c in ["Button", "LineEdit"]:
		t.set_stylebox("normal", c, box(RAISE, LINE)); t.set_stylebox("hover", c, box(RAISE.lightened(0.12), WOOD))
		t.set_stylebox("focus", c, box(Color.TRANSPARENT, TAPE)); t.set_stylebox("disabled", c, box(Color(RAISE, 0.4), Color(LINE, 0.4)))
		t.set_color("font_color", c, MOON)
	t.set_stylebox("pressed", "Button", box(LINE, WOOD)); t.set_stylebox("read_only", "LineEdit", box(Color(RAISE, 0.4), LINE))
	t.set_color("font_hover_color", "Button", MOON); t.set_color("font_pressed_color", "Button", MOON)
	t.set_color("font_disabled_color", "Button", Color(DIM, 0.5)); t.set_color("font_placeholder_color", "LineEdit", Color(DIM, 0.7)); t.set_color("caret_color", "LineEdit", TAPE)
	# a scroll bar wide enough to hit with a laser
	var track := box(Color(NIGHT, 0.5), Color.TRANSPARENT, 8, 11)
	t.set_stylebox("scroll", "VScrollBar", track)
	for s in ["grabber", "grabber_highlight", "grabber_pressed"]: t.set_stylebox(s, "VScrollBar", box(LINE if s == "grabber" else WOOD, Color.TRANSPARENT, 8, 11))
	_theme = t
	return t

static func label(text: String, size := 26, color := MOON, which := "body") -> Label:
	var l := Label.new()
	l.text = text
	l.add_theme_font_override("font", font(which)); l.add_theme_font_size_override("font_size", size); l.add_theme_color_override("font_color", color)
	l.mouse_filter = Control.MOUSE_FILTER_IGNORE
	return l
