shader_type spatial;
render_mode cull_disabled;
// Eyes, eyebrows and shoes: a picture, tinted, cut out where it is clear; and for shoes, canvas dyed where a mask says.
uniform sampler2D picture : source_color, filter_linear_mipmap, repeat_disable;
uniform sampler2D region : filter_linear_mipmap, repeat_disable;
uniform vec3 tint = vec3(1.0);
uniform vec3 dye = vec3(0.0);
uniform float dye_k = 0.0;
uniform float dye_lum = 1.0;
uniform float rough = 0.8;
uniform float cut = 0.5;
uniform float flat_colour = 0.0;      // eyebrows: the picture only says where

void fragment() {
	vec4 t = texture(picture, UV);
	vec3 c = mix(t.rgb, vec3(1.0), flat_colour) * tint;
	if (dye_k > 0.0) { float l = dot(c, vec3(0.2126, 0.7152, 0.0722)); c = mix(c, dye * pow(l / dye_lum, 0.8), texture(region, UV).r * dye_k); }
	ALBEDO = c;
	ALPHA = t.a; ALPHA_SCISSOR_THRESHOLD = cut;
	ROUGHNESS = rough;
}
