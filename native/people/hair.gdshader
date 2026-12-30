shader_type spatial;
render_mode cull_disabled;
// Hair on cards: the picture gives the strands and where they end; the colour is the person's own.
uniform sampler2D cards : source_color, filter_linear_mipmap, repeat_disable;
uniform vec3 colour = vec3(0.05);
uniform float rim = 0.0;

void fragment() {
	vec4 t = texture(cards, UV);
	float vary = dot(t.rgb, vec3(0.333));
	ALBEDO = colour * 0.62 * (0.42 + 0.72 * smoothstep(0.0, 0.75, vary)) * mix(0.45, 1.0, smoothstep(0.05, 0.85, t.a));
	ALPHA = t.a; ALPHA_SCISSOR_THRESHOLD = 0.5;
	ROUGHNESS = 0.62;
	RIM = rim * 0.6; RIM_TINT = 0.3;
}
