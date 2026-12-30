shader_type spatial;
// Skin: the picture of it, tinted; lips, stubble and the shadow of hair on the scalp by a mask; and, by where each
// bit is on the body at rest, a bandit's mask, tights, and the censor's black.
uniform sampler2D skin : source_color, filter_linear_mipmap, repeat_disable;
uniform sampler2D zones : filter_linear_mipmap, repeat_disable;      // R lips, G beard, B scalp
uniform vec3 tint = vec3(1.0);
uniform vec3 lip = vec3(0.4, 0.1, 0.1);
uniform float lip_k = 0.0;
uniform vec3 fur = vec3(0.02);
uniform float stubble = 0.0;
uniform float scalp = 0.0;
uniform vec4 mask = vec4(0.0);        // eye height, eye x, eye z, on
uniform vec4 censor = vec4(0.0);      // from y, to y, chest y, half width
uniform float tights = -9.0;
uniform float rim = 0.0;
varying vec3 rest;

void vertex() { rest = CUSTOM0.xyz; }

void fragment() {
	vec3 c = texture(skin, UV).rgb * tint;
	vec3 zone = texture(zones, UV).rgb;
	float lum = dot(c, vec3(0.3, 0.59, 0.11));
	c = mix(c, lip * (0.45 + lum * 1.3), zone.r * lip_k);
	c = mix(c, fur, clamp(zone.g * stubble + zone.b * scalp, 0.0, 0.94) * 0.72);
	if (mask.w > 0.0 && rest.z > mask.z - 0.13 && abs(rest.y - mask.x) < 0.017 + 0.009 * smoothstep(0.06, 0.0, abs(abs(rest.x) - mask.y))) c = vec3(0.004);
	if (abs(rest.x) < censor.w && ((rest.y > censor.x && rest.y < censor.y) || abs(rest.y - censor.z) < 0.062)) c = vec3(0.004);
	if (rest.y < tights) c = vec3(0.009, 0.009, 0.011) + c * 0.05;
	ALBEDO = c;
	ROUGHNESS = mix(0.56, 0.36, zone.r * 0.8);
	RIM = rim; RIM_TINT = 0.3;
}
