// How skin, hair and cloth take the light. Three shaders, each a MeshStandardMaterial with a few lines changed,
// so they work with any lights, shadows, fog and environment a scene already has.
import { CanvasTexture, Color, DoubleSide, MeshStandardMaterial, RepeatWrapping, ShaderChunk, Vector2 } from 'three';

const PHYS = ShaderChunk.lights_physical_pars_fragment;
const IRR = 'vec3 irradiance = dotNL * directLight.color;', DIFF = 'reflectedLight.directDiffuse += irradiance * BRDF_Lambert( material.diffuseColor );';
/** Light that wraps past the edge of the shadow, a different amount for red, green and blue: what makes skin look like flesh and not plastic. */
const wrapped = (r, g, b) => PHYS.replace(IRR, `${IRR}\n\tvec3 wrapK = vec3( ${r}, ${g}, ${b} ); vec3 soft = clamp( ( dot( geometryNormal, directLight.direction ) + wrapK ) / ( 1.0 + wrapK ), 0.0, 1.0 ); soft = soft * soft * ( 3.0 - 2.0 * soft ) * 0.35 + soft * 0.65;`)
  .replace(DIFF, 'reflectedLight.directDiffuse += soft * directLight.color * BRDF_Lambert( material.diffuseColor );');
const FRAME = `vec3 dp0 = dFdx( - vViewPosition ), dp1 = dFdy( - vViewPosition ); vec2 du0 = dFdx( vMapUv ), du1 = dFdy( vMapUv );
	vec3 c1 = cross( dp1, normal ), c0 = cross( normal, dp0 );`;

let pores;
/** Tiling skin grain: pores and fine creases as a normal map, drawn once in the page. */
function poreMap() {
  if (pores) return pores;
  const N = 256, h = new Float32Array(N * N), rnd = ((s) => () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296))(7);
  const dot = (x, y, r, d) => { for (let j = -Math.ceil(r); j <= r; j++) for (let i = -Math.ceil(r); i <= r; i++) { const q = Math.hypot(i, j) / r; if (q < 1) h[((y + j + N) % N) * N + ((x + i + N) % N)] -= d * (1 - q * q); } };
  for (let i = 0; i < 1500; i++) dot((rnd() * N) | 0, (rnd() * N) | 0, 1.5 + rnd() * 1.8, 0.5 + rnd() * 0.6);
  for (let i = 0; i < 260; i++) { let x = rnd() * N, y = rnd() * N, a = rnd() * 6.28; for (let k = 0; k < 16; k++) { dot(x | 0, y | 0, 1.2, 0.18); x += Math.cos(a); y += Math.sin(a); a += (rnd() - 0.5) * 0.7; x = (x + N) % N; y = (y + N) % N; } }
  const c = document.createElement('canvas'); c.width = c.height = N; const g = c.getContext('2d'), im = g.createImageData(N, N);
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
    const dx = h[y * N + ((x + 1) % N)] - h[y * N + ((x + N - 1) % N)], dy = h[((y + 1) % N) * N + x] - h[((y + N - 1) % N) * N + x], o = (y * N + x) * 4;
    im.data[o] = 127.5 - dx * 60; im.data[o + 1] = 127.5 - dy * 60; im.data[o + 2] = 128 + h[y * N + x] * 60; im.data[o + 3] = 255;
  }
  g.putImageData(im, 0, 0); pores = new CanvasTexture(c); pores.wrapS = pores.wrapT = RepeatWrapping; pores.anisotropy = 4;
  return pores;
}

/** Skin. uniforms: lip colour and amount, hair colour on the scalp, stubble. masks: R lips, G beard, B scalp. */
export function skinMaterial(masks) {
  const m = new MeshStandardMaterial({ roughness: 0.56, metalness: 0 });
  const u = m.userData.u = { masks: { value: masks }, pores: { value: poreMap() }, lip: { value: new Color('#a8433f') }, lipK: { value: 0 }, fur: { value: new Color('#2a1d14') }, stubble: { value: 0 }, scalp: { value: 0 }, grain: { value: 0.35 }, warm: { value: 0 } };
  m.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, u);
    s.fragmentShader = s.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform sampler2D masks, pores; uniform vec3 lip, fur; uniform float lipK, stubble, scalp, grain;')
      .replace('#include <lights_physical_pars_fragment>', wrapped('0.38', '0.15', '0.09'))
      .replace('#include <map_fragment>', `#include <map_fragment>
	vec3 zone = texture2D( masks, vMapUv ).rgb; vec4 gr = texture2D( pores, vMapUv * 15.0 ); float speck = texture2D( pores, vMapUv * 7.3 ).b;
	float lum = dot( diffuseColor.rgb, vec3( 0.3, 0.59, 0.11 ) );
	diffuseColor.rgb = mix( diffuseColor.rgb, lip * ( 0.45 + lum * 1.3 ), zone.r * lipK );
	diffuseColor.rgb = mix( diffuseColor.rgb, fur, clamp( zone.g * stubble + zone.b * scalp, 0.0, 0.94 ) * ( 0.72 + 0.5 * ( 0.5 - speck ) * 2.0 ) );`)
      .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>
	roughnessFactor = mix( roughnessFactor + ( 0.5 - gr.b ) * 0.12, 0.36, zone.r * 0.8 );`)
      .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
	{ ${FRAME} vec3 T = c1 * du0.x + c0 * du1.x, B = c1 * du0.y + c0 * du1.y; float k = max( dot( T, T ), dot( B, B ) ); float inv = k == 0.0 ? 0.0 : inversesqrt( k );
	vec2 g = ( gr.xy * 2.0 - 1.0 ) * grain * ( 1.0 - zone.r * 0.5 ); normal = normalize( normal + ( T * g.x + B * g.y ) * inv * faceDirection ); }`);
  };
  m.customProgramCacheKey = () => 'avatar-skin';
  return m;
}

/** Hair on cards. Two highlights that run across the strands (Kajiya and Kay), darker at the roots, soft at the tips. */
export function hairMaterial(map, normalMap, tips) {
  const m = new MeshStandardMaterial({ map, normalMap, metalness: 0, roughness: 0.62, side: DoubleSide });
  if (normalMap) m.normalScale = new Vector2(0.5, 0.5);
  if (tips) { m.alphaTest = 0.04; m.transparent = true; m.depthWrite = false; } else { m.alphaTest = 0.5; m.alphaToCoverage = true; }
  m.onBeforeCompile = (s) => {
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nattribute vec3 strand; varying vec3 vStrand;')
      .replace('#include <skinnormal_vertex>', '#include <skinnormal_vertex>\n\tvStrand = normalMatrix * mat3( skinMatrix ) * strand;');
    s.fragmentShader = s.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vStrand; vec3 strand; float vary = 0.5;')
      .replace('#include <lights_physical_pars_fragment>', wrapped('0.45', '0.42', '0.40').replace(/reflectedLight\.directSpecular \+= irradiance \* BRDF_GGX\([^;]*;/, `
	vec3 Hh = normalize( directLight.direction + geometryViewDir ), t1 = normalize( strand + geometryNormal * ( ( vary - 0.5 ) * 0.55 - 0.08 ) ), t2 = normalize( strand + geometryNormal * ( ( vary - 0.5 ) * 0.55 + 0.14 ) );
	float d1 = dot( t1, Hh ), d2 = dot( t2, Hh ), lit = smoothstep( -0.15, 0.5, dot( geometryNormal, directLight.direction ) );
	reflectedLight.directSpecular += lit * directLight.color * ( vec3( 0.03 ) * pow( max( 1.0 - d1 * d1, 0.0 ), 60.0 ) + material.diffuseColor * 0.42 * pow( max( 1.0 - d2 * d2, 0.0 ), 12.0 ) );`))
      .replace('#include <map_fragment>', `#include <map_fragment>
	vary = dot( sampledDiffuseColor.rgb, vec3( 0.333 ) ); diffuseColor.rgb = diffuse * 0.62 * ( 0.42 + 0.72 * smoothstep( 0.0, 0.75, vary ) ) * mix( 0.45, 1.0, smoothstep( 0.05, 0.85, diffuseColor.a ) );`)
      .replace('#include <normal_fragment_begin>', '#include <normal_fragment_begin>\n\tnormal = normalize( vNormal ); strand = normalize( vStrand );');
  };
  m.customProgramCacheKey = () => 'avatar-hair';
  return m;
}

/** Cloth that can be dyed: a mask says which part is the top and which the trousers, and each keeps its folds, seams and wear. */
export function clothMaterial(params, mask, lum) {
  const m = new MeshStandardMaterial(params);
  if (!mask) return m;
  const u = m.userData.u = { region: { value: mask }, dyeA: { value: new Color() }, dyeB: { value: new Color() }, dyeK: { value: new Vector2() }, regionLum: { value: new Vector2(lum[0] || 1, lum[1] || 1) } };
  m.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, u);
    s.fragmentShader = s.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform sampler2D region; uniform vec3 dyeA, dyeB; uniform vec2 dyeK, regionLum;')
      .replace('#include <map_fragment>', `#include <map_fragment>
	{ vec2 z = texture2D( region, vMapUv ).rg * dyeK; float l = dot( diffuseColor.rgb, vec3( 0.2126, 0.7152, 0.0722 ) );
	diffuseColor.rgb = mix( diffuseColor.rgb, dyeA * pow( l / regionLum.x, 0.8 ), z.x ); diffuseColor.rgb = mix( diffuseColor.rgb, dyeB * pow( l / regionLum.y, 0.8 ), z.y ); }`);
  };
  m.customProgramCacheKey = () => 'avatar-cloth';
  return m;
}
/** Dye the top and the trousers. null keeps the cloth's own colour. */
export function dye(m, top, bottom) {
  const u = m.userData.u; if (!u) return;
  u.dyeK.value.set(top ? 1 : 0, bottom ? 1 : 0); if (top) u.dyeA.value.set(top); if (bottom) u.dyeB.value.set(bottom);
}
