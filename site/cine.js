// The cinematic look: a film tone curve, a brighter moon against less fill, moon shadows, an edge of light on
// people, air with a direction, and relief on wood and ground. It is one switch (Graphics: Cinematic or Plain),
// and Plain is the game exactly as it was drawn before.
//
// Almost all of it lives in the materials, by adding to three.js's own shader chunks, so every material in the
// game gets it without being touched: the old figures, the realistic people, weapons, the field. The additions
// are inside `#ifdef TONE_MAPPING`, which three.js defines only while a tone curve is on. Turning the curve off
// is therefore the way back, and three.js recompiles the shaders by itself when it changes.
//
// What must not change is how far anyone can see. The fog's density is not touched. Its colour now depends on
// the direction you look, and the sky behind is drawn with the very same function, so something lost in the
// fog is still exactly the colour of what is behind it. test/cine.mjs measures that distance in both looks.
import * as THREE from 'https://cdn.jsdelivr.net/npm/three@0.160.0/build/three.module.js';

const MOON = new THREE.Vector3(-0.45, 0.62, -0.64).normalize();
const LAMP = new THREE.Vector3(19.5, 5.2, 19.5);
const v3 = v => `vec3(${v.x.toFixed(4)}, ${v.y.toFixed(4)}, ${v.z.toFixed(4)})`;

const FOG_PARS = `
#ifdef USE_FOG
	varying vec3 vCineDir;
	#ifdef TONE_MAPPING
	// The colour the dark has in one direction: paler low down and towards the moon, near black away from it and overhead.
	vec3 cineFog( vec3 base, vec3 viewDir ) {
		vec3 d = normalize( ( vec4( viewDir, 0.0 ) * viewMatrix ).xyz );
		float low = 1.0 - smoothstep( 0.0, 0.5, abs( d.y ) );
		float toward = max( dot( normalize( vec3( d.x, 0.0, d.z ) + vec3( 1e-5 ) ), normalize( vec3( ${MOON.x.toFixed(4)}, 0.0, ${MOON.z.toFixed(4)} ) ) ), 0.0 );
		return base * ( 0.5 + 0.4 * low + 0.8 * toward * toward * toward * ( 0.35 + 0.65 * low ) );
	}
	#endif
#endif
`;
const FOG_FRAGMENT = `
#ifdef USE_FOG
	#ifdef FOG_EXP2
		float fogFactor = 1.0 - exp( - fogDensity * fogDensity * vFogDepth * vFogDepth );
	#else
		float fogFactor = smoothstep( fogNear, fogFar, vFogDepth );
	#endif
	#ifdef TONE_MAPPING
		gl_FragColor.rgb = mix( gl_FragColor.rgb, cineFog( fogColor, vCineDir ), fogFactor );
	#else
		gl_FragColor.rgb = mix( gl_FragColor.rgb, fogColor, fogFactor );
	#endif
#endif
`;
// After the lights have been added up, for every lit material. `normal` is the surface, relief included.
const LIGHTS_END = `
#ifdef TONE_MAPPING
{
	vec3 cineV = normalize( vViewPosition );                                  // towards the eye
	vec3 cineMoon = normalize( ( viewMatrix * vec4( ${v3(MOON)}, 0.0 ) ).xyz );
	vec3 cineAt = cameraPosition + ( vec4( - vViewPosition, 0.0 ) * viewMatrix ).xyz;   // where this is in the world
	float cineEdge = pow( 1.0 - saturate( dot( normal, cineV ) ), 3.0 );
	#ifdef CINE_FIELD
		float cineRim = 0.22;
		#ifdef USE_MAP
			// worn wood catches the moon and fresh wood does not; and dirt gathers low down, at the feet of posts
			float cineWear = smoothstep( 0.35, 0.95, texture2D( map, vMapUv ).r );
			float cineNear = 1.0 - smoothstep( 6.0, 18.0, 1.0 / gl_FragCoord.w );
			float cineSpec = pow( saturate( dot( normal, normalize( cineMoon + cineV ) ) ), 28.0 ) * cineWear * cineNear;
			reflectedLight.directDiffuse += vec3( 0.55, 0.62, 0.8 ) * cineSpec * 0.5;
			float cineGrime = mix( 0.62, 1.0, smoothstep( 0.0, 0.45, cineAt.y ) );
			reflectedLight.directDiffuse *= cineGrime; reflectedLight.indirectDiffuse *= cineGrime;
		#endif
	#else
		float cineRim = 1.0;
	#endif
	// the moon's edge: strongest with the moon behind, and only on the side that could catch it
	float cineBack = 0.3 + 0.7 * saturate( - dot( cineV, cineMoon ) );
	float cineFace = saturate( dot( normal, cineMoon ) * 0.5 + 0.6 );
	vec3 cineTint = mix( vec3( 0.5 ), diffuseColor.rgb, 0.35 );
	reflectedLight.directDiffuse += vec3( 0.62, 0.72, 1.0 ) * cineTint * cineEdge * cineBack * cineFace * cineRim * 1.5;
	// and a warm one from the lamp, near it
	vec3 cineToLamp = ${v3(LAMP)} - cineAt;
	float cineLamp = saturate( 1.0 - length( cineToLamp ) / 16.0 );
	vec3 cineL = normalize( ( viewMatrix * vec4( cineToLamp, 0.0 ) ).xyz );
	reflectedLight.directDiffuse += vec3( 1.0, 0.6, 0.28 ) * cineTint * cineEdge * cineLamp * cineLamp * saturate( dot( normal, cineL ) * 0.5 + 0.6 ) * saturate( 0.3 - 0.7 * dot( cineV, cineL ) + 0.4 ) * cineRim * 2.2;
}
#endif
`;

let installed = false;
function install() {
  if (installed) return; installed = true;
  const C = THREE.ShaderChunk;
  C.fog_pars_vertex += '\n#ifdef USE_FOG\n\tvarying vec3 vCineDir;\n#endif\n';
  C.fog_vertex += '\n#ifdef USE_FOG\n\tvCineDir = mvPosition.xyz;\n#endif\n';
  C.fog_pars_fragment += FOG_PARS;
  C.fog_fragment = FOG_FRAGMENT;
  C.lights_fragment_end += LIGHTS_END;
  // relief fades out with distance, so that far boards do not crawl
  C.bumpmap_pars_fragment = C.bumpmap_pars_fragment.replace('vec2 dHdxy_fwd() {', 'vec2 dHdxy_fwd() {\n\t\tfloat cineFade = 1.0 - smoothstep( 5.0, 16.0, 1.0 / gl_FragCoord.w );').replace(/bumpScale \* texture2D/g, 'cineFade * bumpScale * texture2D');
}

// How bright the picture is developed, by darkness. Set so that mid-greys sit where they did without the curve.
const EXPOSURE = 1.5;

/**
 * w: { renderer, scene, camera, hemi, moonLight, lamp, ground, tex, M (the field's materials), fogColor }
 * Gives { set(mode), mode(), tick(dt), cost() }.
 */
export function createCine(w) {
  install();
  const { renderer, scene, camera } = w;
  const plain = { hemi: w.hemi.intensity, hemiSky: w.hemi.color.getHex(), moon: w.moonLight.intensity, background: scene.background };
  const phone = window.matchMedia && window.matchMedia('(pointer: coarse)').matches;
  let mode = 'plain';

  // --- the sky: the fog's own colour in every direction, so that the far dark and the sky are one thing.
  // three.js mixes fog in after the tone curve, as it is, so the sky is written the same way: no curve.
  const sky = new THREE.Mesh(new THREE.SphereGeometry(390, 24, 12), new THREE.ShaderMaterial({
    side: THREE.BackSide, depthWrite: false, depthTest: false, fog: true,
    uniforms: THREE.UniformsUtils.merge([THREE.UniformsLib.fog]),
    vertexShader: 'varying vec3 vCineDir;\nvoid main() {\n\tvec4 mvPosition = modelViewMatrix * vec4( position, 1.0 );\n\tvCineDir = mvPosition.xyz;\n\tgl_Position = projectionMatrix * mvPosition;\n}',
    fragmentShader: `#include <common>\nuniform vec3 fogColor;\n${FOG_PARS}\nvoid main() {\n\t#ifdef TONE_MAPPING\n\t\tgl_FragColor = vec4( cineFog( fogColor, vCineDir ), 1.0 );\n\t#else\n\t\tgl_FragColor = vec4( fogColor, 1.0 );\n\t#endif\n}`,
  }));
  sky.renderOrder = -10; sky.frustumCulled = false; sky.visible = false; scene.add(sky);

  // --- a second, paler line of trees behind the first, for distance
  const far = new THREE.InstancedMesh(new THREE.ConeGeometry(1, 1, 6), new THREE.MeshLambertMaterial({ color: 0x1b2a30 }), 70);
  {
    let s = 4321; const rnd = () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; };
    const m = new THREE.Matrix4(), q = new THREE.Quaternion(), p = new THREE.Vector3(), sc = new THREE.Vector3();
    for (let i = 0; i < 70; i++) { const a = i / 70 * 6.283 + rnd() * 0.06, r = 70 + rnd() * 22, h = 16 + rnd() * 14; p.set(Math.cos(a) * r, h / 2, Math.sin(a) * r); sc.set(3.5 + rnd() * 3, h, 3.5 + rnd() * 3); far.setMatrixAt(i, m.compose(p, q, sc)); }
  }
  far.visible = false; scene.add(far);

  // --- mist that drifts between the lot and the trees (never over the field: it must not hide anyone), and the lamp's glow in the air
  const mist = new THREE.Group(); mist.visible = false; scene.add(mist);
  const cards = [];
  for (let i = 0; i < (phone ? 8 : 16); i++) {
    const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: w.tex.glow, color: 0x8fa2c8, transparent: true, opacity: 0.085, depthWrite: false }));
    const a = i / 16 * 6.283 + (i % 3) * 0.2, r = 31 + (i * 7 % 9);
    sp.position.set(Math.cos(a) * r, 0.9 + (i % 4) * 0.35, Math.sin(a) * r); sp.scale.set(26 + (i % 5) * 4, 3.2 + (i % 3), 1);
    cards.push({ sp, a, r, speed: (i % 2 ? 1 : -1) * (0.004 + (i % 5) * 0.0012) }); mist.add(sp);
  }
  const lampGlow = new THREE.Sprite(new THREE.SpriteMaterial({ map: w.tex.glow, color: 0xffa858, transparent: true, opacity: 0.5, depthWrite: false, blending: THREE.AdditiveBlending }));
  lampGlow.position.copy(LAMP); lampGlow.scale.set(7, 7, 1); mist.add(lampGlow);

  // --- moon shadows: one map over the whole lot
  const sh = w.moonLight.shadow;
  sh.mapSize.set(2048, 2048); sh.bias = -0.0006; sh.normalBias = 0.04;
  Object.assign(sh.camera, { left: -34, right: 34, top: 34, bottom: -34, near: 1, far: 130 }); sh.camera.updateProjectionMatrix();
  w.moonLight.position.copy(MOON).multiplyScalar(60);
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  let swept = 0;
  /** Everything solid throws and takes a shadow. New things arrive all the time, so this looks again now and then. */
  function sweep() {
    scene.traverse(o => {
      if (!o.isMesh || o.userData.cineSeen) return; o.userData.cineSeen = true;
      const m = o.material; if (!m || Array.isArray(m) || m.transparent || !m.isMeshLambertMaterial && !m.isMeshStandardMaterial && !m.isMeshPhongMaterial) return;
      if (o === w.ground) { o.receiveShadow = true; return; }
      if (o === far) return;
      o.castShadow = true; o.receiveShadow = true;
    });
  }

  for (const k of ['wood', 'panel', 'net', 'plain', 'tire']) { const m = w.M[k]; m.defines = { ...(m.defines || {}), CINE_FIELD: 1 }; }
  w.ground.material.defines = { CINE_FIELD: 1 };

  function set(to) {
    mode = to === 'plain' ? 'plain' : 'cinematic';
    const on = mode === 'cinematic';
    renderer.toneMapping = on ? THREE.ACESFilmicToneMapping : THREE.NoToneMapping;
    renderer.toneMappingExposure = on ? EXPOSURE : 1;
    // from about two to one between the lit side and the unlit, to about six to one
    w.hemi.intensity = on ? plain.hemi * 0.55 : plain.hemi; w.hemi.color.setHex(on ? 0x7f98e0 : plain.hemiSky);
    w.moonLight.intensity = on ? plain.moon * 1.7 : plain.moon;
    sky.visible = far.visible = mist.visible = on;
    scene.background = on ? null : plain.background;
    setShadows(on && !phone && !tooSlow);
    { }
    // relief: the grain and the wood chips are their own height maps
    w.M.wood.bumpMap = on ? w.tex.grain : null; w.M.wood.bumpScale = 0.45; w.M.wood.needsUpdate = true;
    setGround();
  }
  // The shadow map is the one dear thing here. A machine that cannot keep up with it (under about 26 frames a
  // second for three seconds running) goes on without shadows, and keeps everything else.
  let tooSlow = false, pace = 1 / 60, watched = 0;
  function setShadows(yes) {
    if (renderer.shadowMap.enabled === yes) return;
    renderer.shadowMap.enabled = yes; w.moonLight.castShadow = yes; pace = 1 / 60; watched = 0;
    scene.traverse(o => { if (o.material && !Array.isArray(o.material)) o.material.needsUpdate = true; });
  }
  function setGround() {
    const m = w.ground.material; m.bumpMap = mode === 'cinematic' ? m.map : null; m.bumpScale = 2.2; m.needsUpdate = true;
  }
  function tick(dt) {
    if (mode !== 'cinematic') return;
    sky.position.setFromMatrixPosition(camera.matrixWorld);      // as it stood at the last picture: asking the camera to work it out afresh here would move the game's own sums
    for (const c of cards) { c.a += c.speed * dt; c.sp.position.x = Math.cos(c.a) * c.r; c.sp.position.z = Math.sin(c.a) * c.r; }
    if ((swept -= dt) <= 0) { swept = 0.5; sweep(); }
    if (renderer.shadowMap.enabled && dt < 0.25 && !renderer.xr.isPresenting) {
      pace += (dt - pace) * 0.05; watched += dt;
      if (watched > 3 && pace > 1 / 26) { tooSlow = true; setShadows(false); }
    }
  }
  return { set, mode: () => mode, shadows: () => renderer.shadowMap.enabled, tick, setGround, cost: () => ({ calls: renderer.info.render.calls, triangles: renderer.info.render.triangles }) };
}
