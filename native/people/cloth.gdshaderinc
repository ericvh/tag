// Cloth, and everything else a person wears or carries on them: one mesh, coloured point by point. CUSTOM0 says where
// each point is on the body at rest, and what it is: 0 something worn over, 1 the back of a top, 2 its front, 3 trousers.
uniform float pattern = 0.0;          // trousers: 1 checkered, 2 glitter
uniform vec3 leg = vec3(0.0);         // where a thigh is: x, z
uniform float hem = -9.0;             // trousers end here
uniform vec4 arm = vec4(0.0);         // a shoulder: x, y; w: sleeves off
uniform float rim = 0.0;
varying vec4 rest;

float spot3(vec3 p) { return fract(sin(dot(floor(p), vec3(12.9898, 78.233, 37.719))) * 43758.5453); }

void vertex() { rest = CUSTOM0; }

void fragment() {
	vec3 c = COLOR.rgb;
#ifdef CUT
	if (rest.w > 2.5 && rest.y < hem) discard;
	if (arm.w > 0.0 && rest.w > 0.5 && rest.w < 2.5) {
		float ax = abs(rest.x);
		if (ax > arm.x || length(vec2(ax - arm.x - 0.045, rest.y - arm.y + 0.02)) < 0.09 || (rest.w > 1.5 && length(vec2(rest.x, rest.y - arm.y - 0.075)) < 0.098)) discard;
	}
#endif
#ifdef PATTERN
	if (rest.w > 2.5) {
		float side = rest.x < 0.0 ? -1.0 : 1.0;
		float around = atan(rest.x - side * leg.x, rest.z - leg.y) * 0.0955;
		if (pattern < 1.5) { vec2 q = floor(vec2(around, rest.y) / 0.05); c = mod(q.x + q.y, 2.0) < 0.5 ? vec3(0.62, 0.60, 0.55) : vec3(0.006); }
		else { float a = spot3(rest.xyz * 420.0), b = spot3(rest.xyz * 420.0 + floor(VERTEX * 9.0)); c = vec3(0.23, 0.24, 0.29) * (0.6 + 0.9 * a); EMISSION = (0.03 + 0.75 * pow(b, 14.0)) * mix(vec3(0.8, 0.86, 1.0), vec3(1.0, 0.85, 0.75), a); }
	}
#endif
	ALBEDO = c;
	ROUGHNESS = 0.9;
	RIM = rim; RIM_TINT = 0.3;
}
