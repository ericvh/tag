// people.js — realistic people for the players: a body, face, hair and clothes worked out from a cast look, moved by the
// simple figure that world.js already animates. That figure stays as the skeleton of the game: it says where the arms and
// weapons go, it is what is drawn until a person has loaded, and it is what is drawn when they cannot load at all.
// The people themselves come from people/lib (the Avatar workshop's library) and people/data.

import * as THREE from 'three';
import { Avatar, loadHumanPackage } from './people/lib/avatar.js';
import { Fur } from './people/lib/fur.js';
import { HAIRCOL } from './cast.js';

const V = (x, y, z) => new THREE.Vector3(x, y, z), Q = () => new THREE.Quaternion(), M = THREE.MathUtils, DOWN = V(0, -1, 0), X = V(1, 0, 0);
const css = n => '#' + n.toString(16).padStart(6, '0');
const rand = seed => () => { seed ^= seed << 13; seed >>>= 0; seed ^= seed >>> 17; seed ^= seed << 5; seed >>>= 0; return seed / 4294967296; };
const hash = s => { let h = 2166136261; for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619); return (h >>> 0) || 1; };

/** Bears and bunnies keep the simple figure. */
export const canBePerson = L => !L.creature || L.creature === 'none';

// ---- from a cast look to a person ---------------------------------------------------------
const TONES = ['tan', 'chestnut', 'light', 'brown', 'caramel', 'warm', 'mocha', 'fair', 'deep'];      // in the order of SKIN
const HAIRS = { crop: 'short02', shag: ['short03', 'culturalibre_hair_02'], curly: 'afro01', long: ['long01', 'culturalibre_hair_01'], bob: 'toigo_curled_under_bob', pony: 'ponytail01', longpony: 'ponytail01', bun: 'rehmanpolanski_hair_bun_brown', braids: 'braid01', buzz: 'buzz', mohawk: 'buzz', bald: 'none' };
const COVERED = { beanie: 1, hood: 1, widehat: 1 };
const BLACKS = ['#0f0f12', '#121216', '#0d0e10', '#141316', '#0c0d0f', '#17171b'];

/** The Avatar workshop's kind of look for a cast look, and what they wear. The same face number always gives the same face. */
export function lookToPerson(L, num) {
  const r = rand(hash('face ' + (L.face ?? num))), f = L.sex === 'f', vary = (a, b = 0) => Math.round(b + (r() + r() - 1) * a);
  const dark = L.skin === 1 || L.skin === 3 || L.skin === 6 || L.skin === 8, east = !dark && r() < 0.3;
  const hair = COVERED[L.hair] ? (f ? 'long01' : 'short02') : HAIRS[L.hair], coat = L.outfit === 'trench' || L.outfit === 'robe' || L.outfit === 'layers';
  const out = {
    sex: L.sex, height: L.height, muscle: vary(26, f ? 46 : 52), age: Math.round(19 + r() * r() * 26), tone: TONES[L.skin % TONES.length], african: dark ? 85 : 6, asian: east ? 80 : 8, european: dark ? 15 : east ? 14 : 90,
    eyes: dark || east ? 'brown' : ['brown', 'brownlight', 'green', 'blue', 'grey', 'bluegreen'][(r() * 6) | 0], brows: 'eyebrow0' + ['01', '02', '05', '08', '10', '12'][(r() * 6) | 0], lipK: f ? 22 : 0, lip: ['#8f4a44', '#7c3b3c', '#96504a'][(r() * 3) | 0],
    hair: Array.isArray(hair) ? hair[(f ? 0 : 1)] : hair, hairColor: L.hairColor === 6 ? '#96928b' : css(HAIRCOL[L.hairColor % HAIRCOL.length]), length: L.hair === 'longpony' ? 150 : L.hair === 'crop' ? 92 : 100, volume: 100,
    beard: !f && L.beard === 'full' ? 62 : !f && L.beard === 'chin' ? 24 : !f ? Math.round(r() * 14) : 0,
    face: Object.fromEntries(['headWidth', 'headHeight', 'faceFat', 'jaw', 'chinWidth', 'chinHeight', 'chinProminence', 'cheekBones', 'cheekVolume', 'eyeSize', 'eyeSpacing', 'eyeTilt', 'browHeight', 'browAngle', 'noseWidth', 'noseLength', 'noseBridge', 'noseHump', 'noseTip', 'mouthWidth', 'upperLip', 'lowerLip', 'earSize', 'foreheadHeight'].map(k => [k, vary(k === 'noseHump' ? 40 : 62)])),
    outfit: '', shoes: 'shoes07', shoeColor: '#17171b', bust: 50, top: BLACKS[(r() * 6) | 0], bottom: BLACKS[(r() * 6) | 0],
  };
  if (f) { out.face.jaw -= 25; out.face.eyeSize += 12; out.face.upperLip += 15; out.face.lowerLip += 12; }
  if (L.outfit === 'none' && !f) Object.assign(out, { muscle: 100, shoulders: 55, chest: 45, waist: -25 });             // somebody who goes without tends to have the figure for it
  const fine = L.fine || {}; for (const k in fine) if (k === 'face') Object.assign(out.face, fine.face); else out[k] = fine[k];
  if (COVERED[L.hair] && (out.hair === 'none' || out.hair === 'buzz')) out.hair = 'none';
  const s = f ? 'f' : 'm', legs = L.legs === 'shorts' ? `shorts_${s}` : L.legs === 'skirt' && !coat ? 'skirt' : `jeans_${s}`;
  const top = { tee: `tee_${s}`, tank: `tank_${s}`, long: 'long', hoodie: 'long', jacket: 'jacket', trench: 'jacket', robe: 'long', layers: 'jacket' }[L.outfit] || `tee_${s}`;
  return { look: out, garments: L.outfit === 'none' ? ['shoes07'] : [top, legs, 'shoes07'] };
}

// ---- cloth: prints on shirts, patterns on trousers, hems and armholes ------------------------
const blank = (() => { const t = new THREE.DataTexture(new Uint8Array(4), 1, 1); t.needsUpdate = true; return t; })();
/** Adds to a material the place each bit of it has on the body at rest, and things drawn or cut by that place. */
function tailor(m, kind, vert, frag, uniforms) {
  const before = m.onBeforeCompile, key = m.customProgramCacheKey ? m.customProgramCacheKey() : '';
  m.onBeforeCompile = (s, r) => {
    before.call(m, s, r); Object.assign(s.uniforms, uniforms);
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vRest, vRestN;' + vert[0]).replace('#include <begin_vertex>', '#include <begin_vertex>\n\tvRest = position; vRestN = normal;' + vert[1]);
    s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec3 vRest, vRestN;' + frag[0]).replace('#include <color_fragment>', '#include <color_fragment>' + frag[1]);
  };
  m.customProgramCacheKey = () => `${key}-${kind}`; m.needsUpdate = true;
}
const CLOTH = [`
uniform sampler2D bib, logo; uniform vec4 bibAt, logoAt, arm; uniform float hem, pattern, bibBack; uniform vec3 leg, black;
float spot3( vec3 p ) { return fract( sin( dot( floor( p ), vec3( 12.9898, 78.233, 37.719 ) ) ) * 43758.5453 ); }`, `
	if ( vRest.y < hem ) discard;
	{ float l = dot( diffuseColor.rgb, vec3( 0.3, 0.59, 0.11 ) ), c = max( diffuseColor.r, max( diffuseColor.g, diffuseColor.b ) ) - l; diffuseColor.rgb = black.r > 0.0 ? black * clamp( pow( l / 0.04, 0.7 ), 0.4, 2.5 ) : mix( diffuseColor.rgb, vec3( min( l, 0.16 ) * 0.5 ), smoothstep( 0.03, 0.06, l ) ); }
	if ( arm.w > 0.0 ) { float ax = abs( vRest.x ); if ( ax > arm.x || length( vec2( ax - arm.x - 0.045, vRest.y - arm.y + 0.02 ) ) < 0.09 || ( vRestN.z > 0.0 && length( vec2( vRest.x, vRest.y - arm.y - 0.075 ) ) < 0.098 ) ) discard; }
	if ( pattern > 0.0 ) {
		float side = vRest.x < 0.0 ? -1.0 : 1.0, fold = clamp( dot( diffuseColor.rgb, vec3( 0.333 ) ) * 30.0, 0.55, 1.35 ); float around = atan( vRest.x - side * leg.x, vRest.z - leg.y ) * 0.0955;
		if ( pattern < 1.5 ) { vec2 c = floor( vec2( around, vRest.y ) / 0.05 ); diffuseColor.rgb = ( mod( c.x + c.y, 2.0 ) < 0.5 ? vec3( 0.62, 0.60, 0.55 ) : vec3( 0.006 ) ) * fold; }
		else { float a = spot3( vRest * 420.0 ), b = spot3( vRest * 420.0 + floor( vViewPosition * 9.0 ) ); diffuseColor.rgb = vec3( 0.23, 0.24, 0.29 ) * fold * ( 0.6 + 0.9 * a ); totalEmissiveRadiance += ( 0.03 + 0.75 * pow( b, 14.0 ) ) * mix( vec3( 0.8, 0.86, 1.0 ), vec3( 1.0, 0.85, 0.75 ), a ); }
	}
	if ( bibAt.z > 0.0 ) {
		float front = step( 0.0, vRestN.z ); vec2 q = front > 0.5 ? ( vRest.xy - bibAt.xy ) / bibAt.z : vec2( - vRest.x, vRest.y - bibBack ) / 0.07; q = q * 0.5 + 0.5;
		if ( all( greaterThan( q, vec2( 0.0 ) ) ) && all( lessThan( q, vec2( 1.0 ) ) ) ) { vec4 t = texture2D( bib, q ); diffuseColor.rgb = mix( diffuseColor.rgb, vec3( 0.24 ), t.a ); }
		q = ( vRest.xy - logoAt.xy ) / logoAt.z * 0.5 + 0.5;
		if ( logoAt.z > 0.0 && front > 0.5 && all( greaterThan( q, vec2( 0.0 ) ) ) && all( lessThan( q, vec2( 1.0 ) ) ) ) { vec4 t = texture2D( logo, q ); diffuseColor.rgb = mix( diffuseColor.rgb, t.rgb * 0.6, t.a ); }
	}`];
const PLAIN = ['', ''];
/** Skin draws in a little under a collar, so that it does not show through. */
const TUCKED = ['\nuniform vec4 arm;', `
	if ( arm.w > 0.0 ) transformed -= objectNormal * 0.007 * smoothstep( arm.y + 0.085, arm.y + 0.04, position.y ) * smoothstep( arm.y - 0.46, arm.y - 0.42, position.y ) * smoothstep( arm.x + 0.05, arm.x, abs( position.x ) );`];
const SKINNED = [`
uniform vec4 mask, arm, censor; uniform float tights, hem;`, `
	// skin well inside a shirt or shorts stays out of sight
	if ( arm.w > 1.5 && vRest.y > arm.y - 0.42 && vRest.y < arm.y + ( abs( vRest.x ) > 0.1 ? 0.16 : 0.06 ) && abs( vRest.x ) < arm.x + 0.02 && ( abs( vRest.x ) > 0.078 || vRest.y < arm.y - 0.012 ) ) discard;
	if ( arm.w == 1.0 && vRest.y > arm.y - 0.42 && abs( vRest.x ) < arm.x - 0.014 && length( vec2( abs( vRest.x ) - arm.x - 0.045, vRest.y - arm.y + 0.02 ) ) > 0.096 && ( vRestN.z < 0.0 ? vRest.y < arm.y + 0.02 : length( vec2( vRest.x, vRest.y - arm.y - 0.075 ) ) > 0.103 && vRest.y < arm.y + 0.05 ) ) discard;
	if ( vRest.y > hem && vRest.y < arm.y - 0.42 && abs( vRest.x ) < arm.x + 0.03 ) discard;
	if ( mask.w > 0.0 && vRest.z > mask.z - 0.13 && abs( vRest.y - mask.x ) < 0.017 + 0.009 * smoothstep( 0.06, 0.0, abs( abs( vRest.x ) - mask.y ) ) ) diffuseColor.rgb = vec3( 0.004 );
	// nothing on: solid black where it matters, whatever the pose, with the bars from accessories() over it
	if ( abs( vRest.x ) < censor.w && ( ( vRest.y > censor.x && vRest.y < censor.y ) || abs( vRest.y - censor.z ) < 0.062 ) ) diffuseColor.rgb = vec3( 0.004 );
	if ( vRest.y < tights ) diffuseColor.rgb = vec3( 0.009, 0.009, 0.011 ) + diffuseColor.rgb * 0.05;`];

const knit = (() => { let t; return () => { if (t) return t; const c = document.createElement('canvas'); c.width = c.height = 32; const g = c.getContext('2d'), im = g.createImageData(32, 32); for (let y = 0; y < 32; y++) for (let x = 0; x < 32; x++) { const v = 128 + 110 * Math.sin((x / 32) * 6.283) * (0.75 + 0.25 * Math.sin((y / 16) * 6.283 + (x > 15 ? 3 : 0))); im.data.set([v, v, v, 255], (y * 32 + x) * 4); } g.putImageData(im, 0, 0); t = new THREE.CanvasTexture(c); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(46, 12); return t; }; })();
/** A sheet from rows of points. */
function sheet(rows, closed) {
  const n = rows[0].length, g = new THREE.BufferGeometry(), I = [], uv = [];
  rows.forEach((r, i) => r.forEach((_, j) => { uv.push(j / (n - 1), i / (rows.length - 1)); if (i && j) { const a = (i - 1) * n + j - 1, b = a + 1, c = i * n + j - 1, d = c + 1; I.push(a, c, b, b, c, d); } }));
  g.setAttribute('position', new THREE.Float32BufferAttribute(rows.flat().flatMap(p => [p.x, p.y, p.z]), 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g.setIndex(I); g.computeVertexNormals();
  if (closed) { const N = g.attributes.normal; for (let i = 0; i < rows.length; i++) { const a = i * n, b = a + n - 1, v = V(N.getX(a) + N.getX(b), N.getY(a) + N.getY(b), N.getZ(a) + N.getZ(b)).normalize(); N.setXYZ(a, v.x, v.y, v.z); N.setXYZ(b, v.x, v.y, v.z); } }
  return g;
}
const arc = (from, to, n, f) => Array.from({ length: n }, (_, i) => f(from + (to - from) * i / (n - 1)));
const EASE = t => t * t * (3 - 2 * t);
const HOLDS = [[0, 'Right'], [1, 'Left']];              // the simple figure's arm on +x is the person's left

export class Person {
  constructor(pkg, L, num, art) {
    this.L = L; this.num = num; this.art = art; this.av = new Avatar(pkg, { light: true }); this.av.human.textureSize = '1k'; this.av.human.anisotropy = 2; this.root = new THREE.Group(); this.root.add(this.av.group); this.extra = []; this.own = []; this.fade = 0; this.key = '';
    this.grips = [new THREE.Group(), new THREE.Group()]; this.root.add(...this.grips); this.t = Math.random() * 60;
  }
  async build() {
    const { look, garments } = lookToPerson(this.L, this.num), av = this.av, L = this.L; av.garments = garments;
    av.mass = av.buildFor(look, L.weight * ((L.outfit === 'layers' ? 1.08 : 1) * 1.05)); this.look = look; await av.wear(look);
    if (!garments.every(id => av.human.proxies.has(`clothes:${id}`)) || !av.human.skinMat.map) throw new Error('part of a person did not load');
    av.mood('smiling', 0.3); av.human.proxies.get('eyes').mesh.material.color.set('#a5a19d'); this.measure(); this.dress(); this.accessories(); av.human.group.traverse(o => { if (o.isMesh) o.castShadow = o.receiveShadow = false; });
    this.tips = []; av.group.traverse(o => { if (o.isMesh && (/tips$|eyebrows/.test(o.name) || o.renderOrder === 1)) this.tips.push(o); });
    return this;
  }
  /** Sizes of the head and trunk with the body at rest. */
  measure() {
    const h = this.av.human, P = h.positions, H = h.joint('Head'), e = h.proxies.get('eyes').mesh.geometry.getAttribute('position'), eye = V(0, 0, 0); let n = 0;
    for (let i = 0; i < e.count; i++) if (e.getX(i) > 0) { eye.x += e.getX(i); eye.y += e.getY(i); eye.z = Math.max(eye.z, e.getZ(i)); n++; } eye.x /= n; eye.y /= n;
    const ring = (y, dy, max = 9) => { const b = { x: 0, z0: 9, z1: -9 }; for (let i = 0; i < 13380 * 3; i += 3) if (Math.abs(P[i + 1] - y) < dy && Math.abs(P[i]) < max) { b.x = Math.max(b.x, Math.abs(P[i])); b.z0 = Math.min(b.z0, P[i + 2]); b.z1 = Math.max(b.z1, P[i + 2]); } return b; };
    let top = 0, chin = V(0, 0, -9); for (let i = 0; i < 13380 * 3; i += 3) { top = Math.max(top, P[i + 1]); if (Math.abs(P[i]) < 0.012 && P[i + 1] > H.y - 0.07 && P[i + 1] < eye.y - 0.075 && P[i + 2] - P[i + 1] * 0.9 > chin.z - chin.y * 0.9) chin.set(0, P[i + 1], P[i + 2]); }
    this.m = { H, eye, top, chin, brow: ring(eye.y + 0.062, 0.012), at: (y, max) => ring(y, 0.02, max), J: n2 => h.joint(n2) };
  }
  anchor(bone) {                                                       // hang things on a bone, in the place they have on the body at rest
    const h = this.av.human, k = h.bones.findIndex(b => b.name.replace(/^mixamorig:?/, '') === bone), g = new THREE.Group(); h.restWorld[k].clone().invert().decompose(g.position, g.quaternion, g.scale); h.bones[k].add(g); this.extra.push(g); return g;
  }
  fabric(color, o = {}) { const m = new THREE.MeshStandardMaterial({ color, roughness: 0.92, side: THREE.DoubleSide, ...o }); this.own.push(m); return m; }
  hang(parent, geo, mat) { const m = new THREE.Mesh(geo, mat); m.frustumCulled = false; parent.add(m); this.own.push(geo); return m; }

  dress() {
    const { L, m, av, art } = this, h = av.human, A = m.J('LeftArm'), garb = av.garments[0], K = m.J('LeftLeg'), U = m.J('LeftUpLeg'), chest = A.y - 0.095, bare = L.outfit === 'none', plain = L.logo && L.logo.kind !== 'none' && !['jacket', 'trench', 'layers'].includes(L.outfit);
    this.logoTex = plain ? art.logo(L.logo) : null;
    for (const [slot, p] of h.proxies) {
      const c = p.meta.cloth, mat = p.mesh.material; if (!c && !(slot === 'hair' && COVERED[L.hair])) continue;
      if (c) {
        const g = p.mesh.geometry, puff = c === 'top' ? { hoodie: 0.006, trench: 0.006, robe: 0.007, layers: 0.014 }[L.outfit] || 0 : p.meta.id === 'skirt' ? 0.007 : L.outfit === 'layers' ? 0.006 : 0;
        if (puff) { const P = g.getAttribute('position'), N = g.getAttribute('normal'); for (let i = 0; i < P.count; i++) P.setXYZ(i, P.getX(i) + N.getX(i) * puff, P.getY(i) + N.getY(i) * puff, P.getZ(i) + N.getZ(i) * puff); P.needsUpdate = true; }
        tailor(mat, 'tailored', PLAIN, CLOTH, {
          black: { value: p.meta.id === 'skirt' ? new THREE.Color(this.look.bottom) : V(0, 0, 0) },
          bib: { value: c === 'top' ? art.number(this.num) : blank }, logo: { value: this.logoTex || blank }, bibBack: { value: chest + 0.03 }, leg: { value: V(U.x, U.z, 0) },
          bibAt: { value: c === 'top' ? plain ? new THREE.Vector4(-0.085, chest - 0.2, 0.038, 0) : garb === 'jacket' ? new THREE.Vector4(0.088, chest + 0.005, 0.034, 0) : new THREE.Vector4(0, chest, 0.07, 0) : new THREE.Vector4() }, logoAt: { value: plain && c === 'top' ? new THREE.Vector4(0, chest + 0.005, 0.1, 0) : new THREE.Vector4() },
          arm: { value: new THREE.Vector4(A.x, A.y, 0, c === 'top' && L.outfit === 'tank' ? 1 : 0) }, hem: { value: p.meta.id === 'shorts_m' ? K.y + 0.045 : -9 }, pattern: { value: c === 'bottom' ? { checker: 1, glitter: 2 }[L.legs] || 0 : 0 },
        });
      } else {                                                         // hair under a hat: nothing above the brim
        const y = L.hair === 'beanie' ? m.eye.y + 0.05 : L.hair === 'widehat' ? m.eye.y + 0.075 : m.top + 0.006;
        for (const q of [p.mesh, p.soft]) if (q) tailor(q.material, 'capped', PLAIN, ['\nuniform vec3 brim;', '\n\tif ( vRest.y > brim.x + ( vRest.z - brim.y ) * brim.z ) discard;'], { brim: { value: V(y, m.brow.z1, L.hair === 'hood' ? 0 : 0.3) } });
      }
    }
    const legs = h.proxies.get('clothes:skirt') ? U.y - 0.02 : -9;
    tailor(h.skinMat, 'masked', TUCKED, SKINNED, { arm: { value: new THREE.Vector4(A.x, A.y, 0, L.outfit === 'tank' ? 1 : garb === 'jacket' || bare ? 0 : 2) }, censor: { value: bare ? new THREE.Vector4(U.y - 0.15, U.y + 0.075, L.sex === 'f' ? this.bustAt() : -9, A.x + 0.03) : new THREE.Vector4() }, hem: { value: !bare && L.legs === 'shorts' && L.sex === 'm' ? K.y + 0.075 : 9 }, mask: { value: new THREE.Vector4(m.eye.y, m.eye.x, m.eye.z, L.mask ? 1 : 0) }, tights: { value: legs } });
    if (L.hair === 'mohawk') {                                         // a strip of standing hair down the middle of a shaved head
      const src = av.fur.buzz; h.skinMat.userData.u.scalp.value = 0.25; if (src) src.mesh.visible = false;
      const pk = av.pkg, f = this.crest = new Fur(h.body.geometry, pk.patches.buzz, pk.skinMasks, 2, 30); f.follow(h.body.geometry); f.mesh.bind(h.skeleton, h.body.bindMatrix);
      tailor(f.mat, 'crest', PLAIN, ['', '\n\tif ( abs( vRest.x ) > 0.021 - vShell * 0.012 ) discard;'], {}); f.style(0.075, new THREE.Color(this.look.hairColor).multiplyScalar(1.6), 1.5); h.group.add(f.mesh); this.own.push(f);
    }
  }

  accessories() {
    const { L, m, av, art } = this, h = av.human, { eye, brow, top, chin } = m, zc = (brow.z0 + brow.z1) / 2, zr = (brow.z1 - brow.z0) / 2, black = this.look.top, TAU = Math.PI * 2;
    const head = () => this.anchor('Head');
    if (L.glasses) {
      const g = head(), frame = this.fabric('#15151a', { roughness: 0.35 }), z = eye.z + 0.012, r = 0.0225;
      for (const s of [-1, 1]) {
        const ring = this.hang(g, new THREE.TorusGeometry(r, 0.0016, 6, 28), frame); ring.position.set(s * (eye.x + 0.001), eye.y - 0.002, z); ring.scale.set(1.08, 0.88, 1); ring.rotation.y = s * 0.12;
        const from = V(s * (eye.x + r * 1.05), eye.y + 0.004, z - 0.003), to = V(s * (brow.x + 0.004), eye.y + 0.006, zc - 0.005), arm = this.hang(g, new THREE.BoxGeometry(0.0022, 0.0036, from.distanceTo(to)), frame); arm.position.copy(from).lerp(to, 0.5); arm.lookAt(0, 0, 0); arm.quaternion.setFromUnitVectors(V(0, 0, 1), to.clone().sub(from).normalize());
      }
      const br = this.hang(g, new THREE.CapsuleGeometry(0.0014, Math.max(0.004, 2 * (eye.x - r)), 3, 6), frame); br.rotation.z = Math.PI / 2; br.position.set(0, eye.y + 0.004, z + 0.001);
    }
    if (L.hair === 'beanie') {
      const y0 = eye.y + 0.043, rx = brow.x + 0.009, rz = zr + 0.011, hgt = top - y0 + 0.022, g = head(), c = V(0, y0, zc), tilt = p => p.add(V(0, (p.z - zc - zr) * 0.27, 0));
      const mat = this.fabric(black, { bumpMap: knit(), bumpScale: 2.2, roughness: 1 }), rows = [];
      for (let i = 0; i <= 12; i++) { const a = i / 12 * Math.PI / 2, k = Math.cos(a) ** 0.62, y = Math.sin(a) ** 1.1; rows.push(arc(0, TAU, 33, q => tilt(V(Math.sin(q) * rx * k * (1 + 0.012 * Math.sin(q * 5 + i)), y * hgt, Math.cos(q) * rz * k - y * 0.012).add(c)))); }
      this.hang(g, sheet(rows.reverse(), true), mat);
      const fold = [[-0.006, 0.0005], [-0.004, 0.0045], [0.012, 0.0062], [0.030, 0.0058], [0.036, 0.003], [0.036, -0.002]]; this.hang(g, sheet(fold.map(([y, o]) => arc(0, TAU, 33, q => tilt(V(Math.sin(q) * (rx + o), y, Math.cos(q) * (rz + o)).add(c)))).reverse(), true), mat);
    }
    if (L.hair === 'hood') {
      const N = m.J('Neck'), g = this.anchor('Head'), mat = this.fabric(black), rx = brow.x + 0.028, rows = [], S = [[top + 0.030, 0.10, 0.25], [top + 0.022, 0.55, 0.62], [top + 0.002, 0.82, 0.86], [eye.y + 0.055, 1, 0.98], [eye.y, 1.05, 0.98], [eye.y - 0.06, 1.02, 0.9], [N.y + 0.02, 1.02, 0.86], [N.y - 0.015, 1.25, 0.95], [N.y - 0.045, 1.55, 1.05]];
      S.forEach(([y, kx, kz], i) => { const open = [0.75, 0.82, 0.80, 0.78, 0.76, 0.72, 0.62, 0.42, 0.26][i]; rows.push(arc(open, TAU - open, 31, q => { const near = Math.min(q - open, TAU - open - q); return V(Math.sin(q) * rx * kx, y - (i > 6 ? 0.03 * Math.max(0, Math.cos(q)) : 0), Math.cos(q) * (zr + 0.034) * kz + zc - 0.006 - (i > 5 ? 0.012 * (i - 5) : 0) + 0.010 * Math.exp(-near * 9)); })); });
      this.hang(g, sheet(rows), mat);
    } else if (L.outfit === 'hoodie') {                                // the hood, down: a soft roll behind the neck
      const N = m.J('Neck'), g = this.anchor('Spine2'), mat = this.fabric(black), rows = [], w = 0.092;
      for (const a of arc(0.55, TAU - 0.55, 27, v => v)) { const back = (1 - Math.cos(a)) / 2, r = 0.017 + 0.026 * back ** 1.5; rows.push(arc(0, TAU, 11, b => V(Math.sin(a) * (w + 0.01 * back + Math.cos(b) * r), N.y - 0.018 - 0.045 * (1 - back) - 0.02 * back + Math.sin(b) * r * (1 + 0.5 * back) - 0.028 * back * back, Math.cos(a) * (w * 0.80 + Math.cos(b) * r) + N.z + 0.006 - 0.02 * back))); }
      this.hang(g, sheet(rows, true), mat);
      const cord = this.fabric('#77797f'); for (const s of [-1, 1]) { const b = m.at(N.y - 0.12, 0.05), c = this.hang(g, new THREE.CapsuleGeometry(0.0028, 0.10, 3, 6), cord); c.position.set(s * 0.028, N.y - 0.135, b.z1 + 0.021); c.rotation.x = -0.32; c.rotation.z = s * 0.05; }
    }
    if (L.hair === 'widehat') {
      const g = head(), felt = this.fabric('#131317', { roughness: 1 }), band = this.fabric('#3a3a42'), y0 = eye.y + 0.05, rx = brow.x + 0.011, rz = zr + 0.012, all = new THREE.Group(); all.position.set(0, y0, zc); all.rotation.x = -0.10; all.rotation.z = 0.03; g.add(all);
      const at = (r, y, wave = 0) => arc(0, TAU, 49, q => V(Math.sin(q) * (rx + r), y + wave * (0.022 * Math.sin(q * 2 + 0.6) + 0.010 * Math.sin(q * 3)), Math.cos(q) * (rz + r)));
      this.hang(all, sheet([at(-rx + 0.004, 0.118), at(-0.04, 0.124), at(-0.012, 0.118), at(-0.006, 0.10), at(0, 0.03), at(0.002, 0.004), at(0.02, -0.002, 0.1), at(0.12, 0.002, 0.5), at(0.22, -0.004, 1), at(0.27, -0.018, 1.2), at(0.268, -0.021, 1.2), at(0.12, -0.003, 0.5), at(0.002, -0.006)], true), felt);
      this.hang(all, sheet([at(0.0015, 0.032), at(0.0035, 0.030), at(0.0045, 0.006), at(0.003, 0.004)], true), band);
    }
    if (L.beard === 'chin') {
      const g = head(), mat = this.fabric(new THREE.Color(this.look.hairColor).multiplyScalar(1.3), { roughness: 0.8 }), rows = []; for (let i = 0; i <= 12; i++) { const t = i / 12, r = 0.0105 * (1 - t) ** 0.7 * (0.85 + 0.3 * Math.sin(t * 3)) + 0.0006; rows.push(arc(0, TAU, 21, q => V(chin.x + Math.sin(q) * r * (1 + 0.3 * Math.sin(q * 5 + t * 6)), chin.y + 0.004 - t * 0.15, chin.z - 0.010 + Math.cos(q) * r + 0.012 * Math.sin(t * 2.4)))); }
      this.hang(g, sheet(rows, true), mat);
    }
    // coats, robes and capes: cloth that hangs from the trunk and goes with the thighs
    const H = m.J('Hips'), K = m.J('LeftLeg'), F = m.J('LeftFoot'), skirt = (y0, y1, flare, color, extra = 0) => {
      const w = m.at(y0, 0.26), hipR = m.at(H.y - 0.06, 0.28), rows = [], n = 12; for (let i = 0; i <= n; i++) { const t = i / n, y = y0 + (y1 - y0) * t, k = EASE(Math.min(1, t * 3)); const rx = M.lerp(w.x, hipR.x + 0.012, k) + 0.016 + extra + flare * t, z1 = M.lerp(w.z1, hipR.z1, k), z0 = M.lerp(w.z0, hipR.z0, k), rr = (z1 - z0) / 2 + 0.018 + extra + flare * t * 0.9, zm = (z0 + z1) / 2; rows.push(arc(0.10, TAU - 0.04, 45, q => { const f = 1 + 0.055 * t * Math.sin(q * 9) + 0.03 * t * Math.sin(q * 4 + 1); return V(Math.sin(q) * rx * f, y, Math.cos(q) * rr * f + zm + (q < 0.4 ? 0.008 : 0)); })); }
      return this.drape(rows, color, (t, p) => { const s = M.clamp(p.x / 0.16 + 0.5, 0, 1), k = 0.88 * EASE(M.clamp(t * 1.5, 0, 1)); return [['Hips', 1 - k], ['LeftUpLeg', k * s], ['RightUpLeg', k * (1 - s)]]; });
    };
    if (L.outfit === 'trench') skirt(H.y + 0.09, K.y - 0.03, 0.055, black);
    if (L.outfit === 'robe') { skirt(H.y + 0.10, F.y + 0.07, 0.085, black, 0.004); for (const s of ['Left', 'Right']) this.cuff(s, black); }
    if (L.outfit === 'layers') { skirt(H.y + 0.07, K.y + 0.10, 0.05, black, 0.014); skirt(H.y + 0.02, K.y + 0.24, 0.035, '#1d1d22', 0.024); this.scarf(); }
    if (L.outfit === 'trench' || L.outfit === 'robe') { const w = m.at(H.y + 0.085, 0.26), g = this.anchor('Spine'), belt = []; for (const [y, o] of [[0.022, 0.024], [0.018, 0.034], [-0.018, 0.034], [-0.022, 0.024]]) belt.push(arc(0, TAU, 37, q => V(Math.sin(q) * (w.x + o), H.y + 0.095 + y, Math.cos(q) * ((w.z1 - w.z0) / 2 + o) + (w.z0 + w.z1) / 2))); this.hang(g, sheet(belt, true), this.fabric('#2a2a30')); }
    if (L.cape) {
      const A = m.J('LeftArm'), S = m.at(A.y, 0.3), rows = [], y0 = A.y + 0.055, y1 = K.y - 0.16, out = L.outfit === 'layers' ? 0.02 : 0;
      for (let i = 0; i <= 15; i++) { const t = i / 15, y = i < 2 ? y0 - i * 0.02 : y0 - 0.02 + (y1 - y0) * (i - 1) / 14, open = 1.18 - 0.12 * t, rx = i === 0 ? 0.095 : M.lerp(A.x + 0.035 + out, A.x + 0.115 + out, t), rz = i === 0 ? 0.07 : M.lerp(0.10, 0.24, t) + out; rows.push(arc(open, TAU - open, 41, q => { const f = 1 + 0.07 * t * Math.sin(q * 11) + 0.03 * t * Math.sin(q * 5); return V(Math.sin(q) * rx * f, y + (i === 0 ? 0.012 : -0.05 * Math.abs(Math.sin(q)) ** 3 * Math.min(1, i / 2) * (1 - t)), Math.cos(q) * rz * f + (S.z0 + 0.075) - 0.05 * t); })); }
      this.drape(rows, '#101014', (t, p) => { const a = M.clamp(1 - t * 2.4, 0, 1), k = 0.55 * EASE(M.clamp((t - 0.45) * 1.8, 0, 1)), s = M.clamp(p.x / 0.4 + 0.5, 0, 1); return [['Spine2', a], ['Hips', (1 - a) * (1 - k)], ['LeftUpLeg', (1 - a) * k * s], ['RightUpLeg', (1 - a) * k * (1 - s)]]; });
      const g = this.anchor('Spine2'), z = m.at(A.y + 0.02, 0.06).z1, tie = this.hang(g, new THREE.TorusGeometry(0.075, 0.004, 6, 20, Math.PI), this.fabric('#101014')); tie.rotation.z = Math.PI; tie.position.set(0, A.y + 0.052, z - 0.004); tie.scale.y = 0.45;
    }
    if (L.streamers) for (const [s, k] of [['Left', 1], ['Right', -1]]) {
      const g = this.along(s), r = 0.031, cols = ['#c9ccd4', '#8a8c90', '#e6e3da'], cuffM = this.fabric('#1a1a1e'); this.hang(g, sheet([[-0.012, r], [-0.012, r + 0.003], [0.012, r + 0.003], [0.012, r]].map(([y, q]) => arc(0, TAU, 17, a => V(Math.sin(a) * q, y, Math.cos(a) * q))), true), cuffM);
      for (let i = 0; i < 9; i++) { const a = i * 0.698 + k, len = 0.15 + (i % 3) * 0.035, rows = arc(0, 1, 7, t => { const o = r + 0.004 + 0.035 * t + 0.008 * Math.sin(t * 7 + i), c = V(Math.sin(a) * o, -t * len, Math.cos(a) * o), w = V(Math.cos(a), 0, -Math.sin(a)).multiplyScalar(0.005); return [c.clone().sub(w), c.clone().add(w)]; }); this.hang(g, sheet(rows), this.fabric(cols[i % 3], { roughness: 0.4 })); }
    }
    if (L.outfit === 'none') {                                         // the censor's black bars
      const ink = new THREE.MeshBasicMaterial({ color: 0x050506 }), y = m.J('LeftUpLeg').y - 0.035, w = m.at(y, 0.26), g = this.anchor('Hips'), bar = (to, wide, high, at, z) => this.hang(to, new THREE.BoxGeometry(wide, high, 0.008), ink).position.set(0, at, z); this.own.push(ink);
      bar(g, w.x * 2 + 0.07, 0.15, y, w.z1 + 0.022); bar(g, w.x * 2 + 0.07, 0.15, y, w.z0 - 0.022);
      const no = new THREE.MeshBasicMaterial({ map: art.number(this.num), color: 0x9a9da6, transparent: true }), size = new THREE.PlaneGeometry(0.13, 0.13); this.own.push(no); for (const s of [1, -1]) { const p = this.hang(g, size, no); p.position.set(0, y, s > 0 ? w.z1 + 0.027 : w.z0 - 0.027); if (s < 0) p.rotation.y = Math.PI; }   // with no shirt to wear it on
      if (L.sex === 'f') { const at = this.bustAt(), c = m.at(at, 0.17); bar(this.anchor('Spine2'), c.x * 2 + 0.05, 0.12, at, c.z1 + 0.02); }
    }
    // eyes that glow, for the easy game
    { const g = head(), geo = new THREE.SphereGeometry(0.0075, 10, 8); this.glow = []; for (const s of [-1, 1]) { const o = this.hang(g, geo, art.eye); o.position.set(s * eye.x, eye.y, eye.z - 0.0045); o.visible = false; this.glow.push(o); } }
  }
  /** How high the fullest part of the chest is. */
  bustAt() { const A = this.m.J('LeftArm').y; let best = -9, y = A - 0.12; for (let q = A - 0.2; q < A - 0.05; q += 0.01) { const z = this.m.at(q, 0.15).z1; if (z > best) { best = z; y = q; } } return y; }
  along(side) { const A = this.m.J(`${side}ForeArm`), B = this.m.J(`${side}Hand`), g = new THREE.Group(); g.position.copy(A).lerp(B, 0.93); g.quaternion.setFromUnitVectors(DOWN, B.clone().sub(A).normalize()); this.anchor(`${side}ForeArm`).add(g); return g; }
  cuff(side, color) { const g = this.along(side), TAU = Math.PI * 2; this.hang(g, sheet([[0.17, 0.05], [0.06, 0.062], [-0.03, 0.085], [-0.032, 0.082], [0.05, 0.055]].map(([y, r]) => arc(0, TAU, 25, a => V(Math.sin(a) * r, y - 0.02 * Math.max(0, -Math.cos(a)), Math.cos(a) * r * 1.1))), true), this.fabric(color)); }
  scarf() {
    const N = this.m.J('Neck'), g = this.anchor('Spine2'), mat = this.fabric('#3a3a42', { bumpMap: knit(), bumpScale: 2 }), TAU = Math.PI * 2;
    for (const [y, r, k] of [[-0.005, 0.082, 0.024], [0.026, 0.074, 0.022]]) this.hang(g, sheet(arc(0, TAU, 31, a => arc(0, TAU, 11, b => V(Math.sin(a) * (r + Math.cos(b) * k), N.y + y + Math.sin(b) * k + 0.006 * Math.sin(a * 3) - 0.018 * Math.cos(a), Math.cos(a) * (r * 0.95 + Math.cos(b) * k) + N.z + 0.012))), true), mat);
    const z = this.m.at(N.y - 0.14, 0.08).z1 + 0.034; this.hang(g, sheet(arc(0, 1, 9, t => arc(-1, 1, 5, x => V(0.045 + x * 0.036 + t * 0.012, N.y - 0.02 - t * 0.30, z - 0.02 * (1 - t) ** 2 + 0.004 * Math.cos(x * 5))))), mat);
  }
  /** Loose cloth on the skeleton. weights(t, p): [[bone, how much], ...] for a point t of the way down. */
  drape(rows, color, weights) {
    const h = this.av.human, g = sheet(rows), si = [], sw = [], id = b => h.bones.findIndex(q => q.name.replace(/^mixamorig:?/, '') === b);
    rows.forEach((r, i) => r.forEach(p => { const w = weights(i / (rows.length - 1), p); for (let k = 0; k < 4; k++) { si.push(w[k] ? id(w[k][0]) : 0); sw.push(w[k] ? w[k][1] : 0); } }));
    g.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(si, 4)); g.setAttribute('skinWeight', new THREE.Float32BufferAttribute(sw, 4));
    const m = new THREE.SkinnedMesh(g, this.fabric(color)); m.frustumCulled = false; m.bind(h.skeleton, h.body.bindMatrix); h.group.add(m); this.own.push(g); return m;
  }

  // ---- every frame ------------------------------------------------------------------------
  /** v: the simple figure, already posed; a: the player; far: metres from the viewer. */
  follow(v, a, dt, far) {
    const av = this.av, P = av.poser, h = av.human, B = h.bones, down = a.stun > 0, mv = !!a.moving && !down, post = down ? 0 : a.post || 0, hung = a.cling || a.clinging || a.onBars || a.climb || a.hang || a.climbing; this.t += dt;
    this.root.scale.set(1 / v.g.scale.x, 1 / v.g.scale.y, 1 / v.g.scale.z);
    if (far > 14 && (this.skip = !this.skip)) return;                    // far off, every other frame will do
    const pose = hung ? 'hung' : post === 2 ? (mv ? 'crawl' : 'prone') : post === 1 ? (mv ? 'sneak' : 'crouch') : mv ? (a.running ? 'run' : a.sneak ? 'sneak' : 'walk') : 'stand';
    const held = a.held ? a.held.length : 0, use = [hung || down || a.pose || a.shield || (held > 1 && post < 2), hung || down || a.pose || a.reachT > 0 || a.waveT > 0 || (held > 0 && post < 2)];   // whose arms the simple figure decides
    const key = `${pose}${a.sneak ? 's' : ''}${+!!use[0]}${+!!use[1]}`;
    if (key !== this.key) { if (this.key) { this.from = B.map(b => b.quaternion.clone()); this.fromY = B[0].position.clone(); this.fade = 1; } this.key = key; }
    // how far each part of the simple figure has turned
    const q = (...o) => o.reduce((s, n) => s.multiply(n.quaternion), Q()), trunk = q(v.fig, v.hip, v.body), over = P.over = {}, rest = (s, n, m) => Q().setFromUnitVectors(P.dir(s + n, s + m), DOWN);
    HOLDS.forEach(([i, s]) => { if (!use[i]) return; const arm = v.arms[i], up = trunk.clone().multiply(arm.p.quaternion), lo = up.clone().multiply(arm.elbow.quaternion); over[`${s}Arm`] = up.multiply(rest(s, 'Arm', 'ForeArm')); over[`${s}ForeArm`] = lo.multiply(rest(s, 'ForeArm', 'Hand')); });
    let blink;
    if (pose === 'hung') {
      const hip = q(v.fig, v.hip), D = {}; Object.assign(over, { Hips: hip, Spine: hip.clone().slerp(trunk, 0.33), Spine1: hip.clone().slerp(trunk, 0.66), Spine2: trunk, Neck: trunk.clone(), Head: trunk.clone().multiply(v.head.quaternion) });
      [['Right', 0], ['Left', 1]].forEach(([s, i]) => { const up = hip.clone().multiply(v.legs[i].p.quaternion), lo = up.clone().multiply(v.legs[i].knee.quaternion); over[`${s}Foot`] = lo.clone().multiply(Q().setFromAxisAngle(X, a.onBars ? 0.5 : -0.1)); over[`${s}UpLeg`] = up.multiply(rest(s, 'UpLeg', 'Leg')); over[`${s}Leg`] = lo.multiply(rest(s, 'Leg', 'Foot')); });
      P.apply(D, {}, null); B[0].position.y = P.at('Hips').y * v.hip.position.y / 0.88; blink = P.blink(this.t, {});
    } else blink = P.update(this.t, pose, { phase: mv ? v.phase : undefined, high: post === 0 });
    P.over = null;
    // fists close round what they hold
    HOLDS.forEach(([i, s]) => { if (!(held > (i ? 0 : 1)) && !hung) return; const k = s === 'Left' ? 1 : -1, across = P.at(`${s}HandPinky1`).clone().sub(P.at(`${s}HandIndex1`)).normalize().multiplyScalar(k); for (const f of ['Index', 'Middle', 'Ring', 'Pinky']) for (const n of [1, 2, 3]) { const b = P.i[`${s}Hand${f}${n}`], w = P.world[b].q; B[b].quaternion.copy(P.local[b].q).multiply(w.clone().invert().multiply(Q().setFromAxisAngle(across, n === 1 ? 1.0 : 1.35)).multiply(w)); } });
    if (this.fade > 0) { this.fade = Math.max(0, this.fade - dt / 0.24); const k = EASE(1 - this.fade); B.forEach((b, i) => { b.quaternion.copy(this.from[i].clone().slerp(b.quaternion, k)); }); B[0].position.lerpVectors(this.fromY, B[0].position.clone(), k); }
    if (blink !== av.lid) { h.setExpression('eyeBlinkLeft', blink); h.setExpression('eyeBlinkRight', blink); av.lid = blink; }
    const near = far < 7; if (near !== this.near) { this.near = near; for (const o of this.tips) o.visible = near; }
    // where the palms are, for weapons
    if (held) {
      B[0].updateWorldMatrix(true, true); const inv = this.root.matrixWorld.clone().invert(), at = n => V().setFromMatrixPosition(B[P.i[n]].matrixWorld).applyMatrix4(inv);
      HOLDS.forEach(([i, s]) => { const W = at(`${s}Hand`), K = at(`${s}HandMiddle1`), fore = W.clone().sub(at(`${s}ForeArm`)).normalize();
        const up = Math.abs(fore.y) > 0.9 ? V(0, 0, 1) : V(0, 1, 0); up.addScaledVector(fore, -up.dot(fore)).normalize(); const g = this.grips[i]; g.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(up.clone().cross(fore), up, fore)); g.position.copy(W).lerp(K, 0.82).addScaledVector(up, -0.028); });
    }
  }
  /** kind: 0 none, otherwise the eyes shine. */
  shine(k) { if (k !== this.lit) { this.lit = k; for (const o of this.glow) o.visible = !!k; } }
  /** Only a ghost looks like one: pale, and seen through. */
  haunt() {
    if (this.ghost) return; this.ghost = true; const pale = new THREE.MeshLambertMaterial({ color: 0xcfe0ff, emissive: 0x33415f, transparent: true, opacity: 0.3 }); this.own.push(pale);
    this.root.traverse(o => { if (!o.isMesh || this.grips.some(g => { let p = o; while (p) { if (p === g) return true; p = p.parent; } return false; })) return; if (this.glow.includes(o)) return; if (/^hair/.test(o.name)) { const m = new THREE.MeshLambertMaterial({ color: 0xcfe0ff, emissive: 0x33415f, map: o.material.map, alphaTest: 0.4, transparent: true, opacity: 0.4 }); this.own.push(m); o.material.dispose(); o.material = m; if (/tips$/.test(o.name)) o.visible = false; } else if (o.renderOrder === 1 || /^eyebrows/.test(o.name)) { o.visible = false; } else o.material = pale; });
    this.tips = [];
  }
  dispose() { this.root.removeFromParent(); for (const o of this.own) o.dispose(); if (this.logoTex) this.logoTex.dispose(); this.av.dispose(); }
}

// ---- everybody ----------------------------------------------------------------------------
/** art: { number(n), logo(l), eye }: pictures the game already has. */
export class People {
  constructor(art, url = './people/data') { this.art = art; this.url = url; this.queue = []; this.kept = new Map(); this.busy = false; }
  load() { return this.pkg ??= loadHumanPackage(this.url).catch(e => { this.pkg = null; throw e; }); }
  /** Someone for this look: at once if they have been here before, otherwise when they are ready. done(person) or, if it cannot be, done(null). Returns a way to call it off. */
  ask(L, num, eye, done) {
    const key = JSON.stringify([L, num]), was = this.kept.get(key), job = { L, num, key, eye, done }; if (was) { this.kept.delete(key); for (const o of was.glow) o.material = eye; done(was); return () => {}; }
    this.queue.push(job); this.run(); return () => { job.off = true; };
  }
  async run() {
    if (this.busy) return; this.busy = true;
    while (this.queue.length) {
      const j = this.queue.shift(); if (j.off) continue; let p = null;
      try { const pkg = await this.load(); p = new Person(pkg, j.L, j.num, { ...this.art, eye: j.eye }); p.key0 = j.key; await p.build(); } catch (e) { console.warn('people: ' + (e && e.message)); if (p) p.dispose(); p = null; }
      if (j.off) { if (p) this.give(p); } else j.done(p);
      await new Promise(r => setTimeout(r, 16));                         // let the game draw between one person and the next
    }
    this.busy = false;
  }
  /** What someone with an Avatar workshop look would weigh, kg. */
  async kilos(look) { const a = new Avatar(await this.load(), { light: true }), kg = a.kgFor(look); a.dispose(); return Math.round(kg); }
  /** Done with someone: kept for the next game, unless there are many already. */
  give(p) { p.root.removeFromParent(); if (p.ghost || this.kept.has(p.key0)) { p.dispose(); return; } this.kept.set(p.key0, p); if (this.kept.size > 20) { const [k, old] = this.kept.entries().next().value; this.kept.delete(k); old.dispose(); } }
}
