class_name Cine
extends RefCounted
## The cinematic look, and the way back from it (Graphics: Cinematic or Plain on the Game page).
## Everything is done in the materials and the lights: no pass over the whole picture, which a headset cannot afford.
##   contrast    a film tone curve; less even fill and a brighter moon; a soft dark patch under each player
##   rim         a moon-coloured edge on people, and a fainter one on the wood (the lamp gives its own, warm, where it reaches)
##   air         a second, paler line of trees; mist drifting outside the field; a glow round the lamp.
##               The web game also colours its fog by direction (paler towards the moon). Not here: this renderer
##               does not carry a sky's colour into its fog (tried with fog_aerial_perspective: a wall lost in the
##               fog stood out against the sky by 80 parts in 765), and that would show where people are hiding.
##   surfaces    relief from the grain of the wood and the wood chips; worn wood that catches the moon
## How far anyone can see is not touched: the fog begins and ends where it did and is the colour of the sky, so
## what is lost in it cannot be told from what is behind it (tests/cine_check.gd measures that).


static var on := true
static var _mats: Array = []          # [WeakRef to a material, its kind]
static var _relief := {}              # texture -> its normal map

## Hands a material to the look. kind: "wood", "ground", "field" (anything else on the field) or "body".
static func dress(m: StandardMaterial3D, kind: String) -> StandardMaterial3D:
	_mats.append([weakref(m), kind])
	_apply(m, kind)
	return m

static func _apply(m: StandardMaterial3D, kind: String) -> void:
	var relief := on and kind in ["wood", "ground"] and m.albedo_texture != null
	m.normal_enabled = relief
	m.normal_texture = _normal(m.albedo_texture) if relief else null
	m.normal_scale = 0.55 if kind == "wood" else 0.9
	# worn wood catches the moon; fresh wood, and everything in Plain, is matte
	var worn := on and kind == "wood" and m.albedo_texture != null
	m.roughness_texture = m.albedo_texture if worn else null
	m.roughness_texture_channel = BaseMaterial3D.TEXTURE_CHANNEL_RED
	m.rim_enabled = on
	if kind == "body":
		m.roughness = 0.7 if on else 0.95       # the edge is drawn tighter the smoother the surface
		m.rim = 0.45; m.rim_tint = 0.3
	else:
		m.roughness = (0.62 if worn else 0.85) if on else 1.0
		m.metallic_specular = (0.35 if worn else 0.0) if on else 0.0
		m.rim = 0.22; m.rim_tint = 0.3

## A height picture (the grain, the wood chips) as a normal map.
static func _normal(t: Texture2D) -> Texture2D:
	if not _relief.has(t):
		var img := t.get_image()
		if img == null: _relief[t] = null; return null
		if img.is_compressed(): img.decompress()
		img.convert(Image.FORMAT_RGBA8)
		img.bump_map_to_normal_map(6.0)
		img.generate_mipmaps(true)              # far away the bumps average out to flat, so nothing crawls
		_relief[t] = ImageTexture.create_from_image(img)
	return _relief[t]

## Turns the look on or off, for everything already made and everything made later.
static func use(cinematic: bool, env: Environment, scenery: Scenery) -> void:
	on = cinematic
	var live := []
	for q in _mats:
		var m = q[0].get_ref()
		if m != null: _apply(m, q[1]); live.append(q)
	_mats = live
	env.tonemap_mode = Environment.TONE_MAPPER_AGX if on else Environment.TONE_MAPPER_LINEAR
	env.tonemap_exposure = 1.15 if on else 1.0
	env.ambient_light_energy = 0.3 if on else 0.55
	People.rim(on)
	if scenery != null: scenery.cinematic(on)
