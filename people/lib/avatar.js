// One person, described by a small piece of plain data (a look) that can be saved, sent to other players and changed.
//
//   const pkg = await loadHumanPackage('./human');
//   const a = new Avatar(pkg);  scene.add(a.group);
//   await a.wear({ sex: 'm', height: 183, hair: 'short02', hairColor: '#3d2618' });
//   a.tick(seconds, 'walk');    // every frame
import { Color, Group, Vector3 } from 'three';
import { HumanAvatar, evaluateShape, macroWeights } from './runtime.js';
import { HUMAN_SKIN_TONES, skinFor, clothingInfo } from './catalog.js';
import { Fur, patch } from './fur.js';
import { Poser } from './pose.js';
import { dye } from './look.js';

export { loadHumanPackage } from './runtime.js';

const base = { v: 1, height: 170, build: 50, muscle: 50, age: 27, shoulders: 0, chest: 0, bust: 50, waist: 0, hips: 0, belly: 0, seat: 0, neck: 0, legs: 0,
  african: 0, asian: 0, european: 100, face: {}, tone: 'fair', eyes: 'brownlight', brows: 'eyebrow001', browColor: null, lashes: 'eyelashes01', lip: '#a8433f', lipK: 0,
  hair: 'short02', hairColor: '#3d2618', length: 100, volume: 100, beard: 0, beardColor: null, outfit: '', top: null, bottom: null, shoes: 'shoes01', shoeColor: '#17171b' };
export const WOMAN = { ...base, sex: 'f', height: 168, build: 46, hair: 'long01', lipK: 30, outfit: 'female_casualsuit01', top: '#7a2f3a', bottom: null, shoes: 'shoes05', brows: 'eyebrow001', face: { jaw: -30, chinWidth: -20, eyeSize: 18, eyeOpening: 10, upperLip: 25, lowerLip: 20, browHeight: 25, noseWidth: -20, cheekBones: 15 }, lashes: 'eyelashes02' };
export const MAN = { ...base, sex: 'm', height: 181, build: 50, muscle: 50, hair: 'short02', beard: 12, outfit: 'male_casualsuit04', top: '#2b3a4f', bottom: null, shoes: 'shoes04', lashes: 'eyelashes01' };
/** The middle and half widths of a ring of points. */
const span = (P, v) => { const lo = [9, 9, 9], hi = [-9, -9, -9]; for (const i of v) for (let k = 0; k < 3; k++) { lo[k] = Math.min(lo[k], P[i * 3 + k]); hi[k] = Math.max(hi[k], P[i * 3 + k]); } return { x: (lo[0] + hi[0]) / 2, y: (lo[1] + hi[1]) / 2, z: (lo[2] + hi[2]) / 2, a: (hi[0] - lo[0]) / 2, b: (hi[2] - lo[2]) / 2 }; };
/** Shoes worn over the trousers. */
export const HIGH = new Set(['shoes07']);
/** Outfits that leave the lower legs bare. */
export const BARE_LEGS = new Set(['female_casualsuit02', 'female_elegantsuit01', 'toigo_shift_dress', 'toigo_female_suit']);
export const RANGE = { height: [145, 205], build: [0, 100], muscle: [0, 100], age: [18, 85], length: [55, 160], volume: [80, 130], beard: [0, 100], bust: [0, 100], lipK: [0, 100] };
const clamp = (v, a, b) => Math.min(b, Math.max(a, v)), hex = (v, d) => (typeof v === 'string' && /^#[0-9a-f]{6}$/i.test(v) ? v : d);

/** Make anything that arrives from storage or another player safe to use. */
export function cleanLook(l) {
  l = l && typeof l === 'object' ? l : {}; const d = l.sex === 'm' ? MAN : WOMAN, out = { ...d, face: l.face ? {} : { ...d.face } };
  for (const k in d) {
    if (k === 'v' || k === 'sex' || k === 'face') continue; const v = l[k];
    if (typeof d[k] === 'number') { if (Number.isFinite(v)) out[k] = clamp(v, ...(RANGE[k] || (['african', 'asian', 'european'].includes(k) ? [0, 100] : [-100, 100]))); }
    else if (['browColor', 'beardColor', 'top', 'bottom'].includes(k)) { if (k in l) out[k] = hex(v, null); }
    else if (['hairColor', 'lip', 'shoeColor'].includes(k)) out[k] = hex(v, d[k]);
    else if (typeof v === 'string' && /^[\w-]{1,60}$/.test(v)) out[k] = v;
  }
  if (l.face && typeof l.face === 'object') for (const [k, v] of Object.entries(l.face).slice(0, 80)) if (/^\w{1,24}$/.test(k) && Number.isFinite(v)) out.face[k] = clamp(v, -100, 100);
  return out;
}

export class Avatar {
  /** opts.light: a cheaper figure, for a crowd. */
  constructor(pkg, opts) {
    this.pkg = pkg; this.group = new Group(); const h = this.human = new HumanAvatar(pkg, opts); this.group.add(h.group); this.fur = {}; this.look = null;
    h.group.traverse((o) => { if (o.isMesh) { o.castShadow = o.receiveShadow = true; } });
    h.hang = (p, P) => this.#hang(P);
    h.tuck = (p, P) => this.#tuck(P); h.cuffs = (p, P) => this.#cuffs(P);
    h.onReshape = () => { this.poser ??= new Poser(h); this.poser.rest(); for (const f of Object.values(this.fur)) { f.follow(h.body.geometry); f.mesh.bind(h.skeleton, h.body.bindMatrix); } };
  }

  /** Longer or shorter, fuller or flatter: moves the hair's own vertices. */
  #hang(P) {
    const L = this.look; if (!L) return; const H = this.human.joint('Head'), y0 = H.y + 0.01, len = L.length / 100, vol = L.volume / 100;
    let min = 9; for (let i = 1; i < P.length; i += 3) min = Math.min(min, P[i]);
    const hangs = y0 - min > 0.05, c = [H.x, H.y + 0.085, H.z + 0.015], lift = (vol - 1) + (hangs ? 0 : (len - 1) * 0.16);
    for (let i = 0; i < P.length; i += 3) {
      if (hangs && P[i + 1] < y0) { const d = y0 - P[i + 1], k = clamp(d / 0.08, 0, 1); P[i + 1] = y0 - d * (1 + (len - 1) * k); if (len > 1 && P[i + 2] < H.z) P[i + 2] -= (len - 1) * d * 0.10; }
      const up = clamp((P[i + 1] - H.y - 0.02) / 0.12, 0, 1) * (P[i + 2] > H.z + 0.07 ? 0.55 : 1); if (up <= 0 || !lift) continue;
      for (let j = 0; j < 3; j++) P[i + j] += (P[i + j] - c[j]) * lift * up * (j === 1 ? 1.1 : 0.8);
    }
  }

  /** Trousers go into high tops: below the top of the shoe the legs are drawn in to fit. */
  #cuffs(P) {
    if (!HIGH.has(this.look?.shoes)) return; const shoe = [...this.human.proxies.values()].find((p) => p.meta.id === this.look.shoes); if (!shoe) return;
    const S = shoe.mesh.geometry.getAttribute('position').array, feet = shoe.meta.rings.map((f) => f.map((v) => span(S, v)));   // rings of the shoe's own points, up the ankle
    for (let i = 0; i < P.length; i += 3) {
      const R = feet[P[i] > 0 ? 0 : 1], y = P[i + 1], top = R[3]; if (y > top.y + 0.10) continue;
      let k = 0; while (k < 2 && y > R[k + 1].y) k++; const lo = R[k], hi = R[k + 1], t = clamp((y - lo.y) / (hi.y - lo.y), 0, 1), at = (n) => lo[n] + (hi[n] - lo[n]) * t;
      const x = at('x'), z = at('z'), r = Math.hypot((P[i] - x) / (at('a') * 0.9), (P[i + 2] - z) / (at('b') * 0.84)); if (r <= 1) continue;
      const q = clamp((y - top.y - 0.008) / 0.09, 0, 1), m = 1 / r + (1 - 1 / r) * q * q * (3 - 2 * q); P[i] = x + (P[i] - x) * m; P[i + 2] = z + (P[i + 2] - z) * m;
    }
  }

  /** Socks go inside long trousers instead of through them. */
  #tuck(P) {
    if (!this.look || HIGH.has(this.look.shoes) || BARE_LEGS.has(this.look.outfit)) return; const h = this.human;
    for (const s of ['Left', 'Right']) { const f = h.joint(`${s}Foot`), k = h.joint(`${s}Leg`); for (let i = 0; i < P.length; i += 3) { if (P[i] * f.x < 0) continue; const y = P[i + 1] - f.y - 0.012; if (y <= 0) continue; const t = y / (k.y - f.y), q = clamp(y / 0.03, 0, 1) * 0.45; P[i] += (f.x + (k.x - f.x) * t - P[i]) * q; P[i + 2] += (f.z + (k.z - f.z) * t - P[i + 2]) * q; } }
  }

  config(L) {
    const M = L.sex === 'm', t = HUMAN_SKIN_TONES.find((q) => q.id === L.tone) || HUMAN_SKIN_TONES[1], age = (L.age - 18) / 72, s = L.african + L.asian + L.european || 1;
    const c = { gender: M ? 1 : 0, age, muscle: L.muscle / 100, weight: Math.min(1, (this.mass ?? L.build) / 100), heavy: Math.max(0, (this.mass ?? 0) - 100) / 50, height: 0.5, proportions: 0.78, cupSize: M ? 0.5 : L.bust / 100, firmness: 0.62 - age * 0.4,
      african: L.african / s, asian: L.asian / s, caucasian: L.european / s,
      skin: skinFor(this.pkg.manifest.skins.map((q) => q.id), t.base, age, M ? 1 : 0), skinTint: t.tint, eyes: L.eyes, eyebrows: L.brows, eyebrowColor: L.browColor || new Color(L.hairColor).multiplyScalar(0.62).getStyle(), eyelashes: L.lashes,
      hair: L.hair === 'none' || L.hair === 'buzz' ? null : L.hair, hairColor: L.hairColor, clothes: this.garments || [L.outfit, L.shoes].filter(Boolean), garmentColors: L.top ? { outfit: L.top } : {} };
    const d = { shoulders: L.shoulders, chest: L.chest, waist: L.waist, hips: L.hips, belly: Math.max(0, L.belly), buttocks: L.seat, neckWidth: L.neck, vShape: M ? L.shoulders * 0.4 : 0, ...L.face };
    for (const q of this.human ? Object.keys(this.human.getConfig().detail) : []) d[q] ??= 0;
    c.detail = Object.fromEntries(Object.entries(d).map(([k, v]) => [k, v / 100]));
    return c;
  }

  /** Dress and shape. Takes a whole look or just what changes. */
  async wear(patchLook) {
    const L = this.look = cleanLook({ ...(patchLook.sex && patchLook.sex !== this.look?.sex ? {} : this.look), ...patchLook }), c = this.config(L), v = (this.ver = (this.ver || 0) + 1);
    const key = JSON.stringify([L.height, c]), want = L.height / 100, size = (h) => { c.height = h; return tall(this.pkg, c); };     // find the height slider that gives these centimetres
    if (key !== this.sized) {
    let lo = 0, hi = 1; if (size(1) < want) lo = 1; else if (size(0) > want) hi = 0; else for (let i = 0; i < 6; i++) { const m = (lo + hi) / 2; if (size(m) < want) lo = m; else hi = m; }
    const got = size((lo + hi) / 2); this.group.scale.setScalar(want / got); this.kg = weigh(this.pkg, this.#shape) * (want / got) ** 3; this.fit = [c.height, want / got]; this.sized = key; }
    c.height = this.fit[0];
    await this.human.setConfig(c); if (v !== this.ver) return false;
    const h = this.human, u = h.skinMat.userData.u, short = L.hair === 'buzz' || L.hair === 'none' ? 0 : 1, hidden = L.outfit && clothingInfo(L.outfit).slot === 'headwear';
    u.lip.value.set(L.lip); u.lipK.value = L.lipK / 100; u.fur.value.set(L.beardColor || L.hairColor).multiplyScalar(0.75); u.scalp.value = L.hair === 'none' || hidden ? 0 : L.hair === 'buzz' ? 0.92 : 0.8 * short; u.grain.value = L.sex === 'm' ? 0.17 : 0.10;
    u.stubble.value = L.sex === 'm' ? L.beard > 18 ? 0.92 : L.beard / 40 : 0;
    this.#patch('beard', 1, L.sex === 'm' && L.beard > 18, 0.002 + 0.020 * Math.max(0, (L.beard - 18) / 82) ** 1.15, L.beardColor || L.hairColor, 1);
    this.#patch('buzz', 2, L.hair === 'buzz', 0.0045 * (L.length / 100) ** 2, L.hairColor, 0.95);
    for (const [slot, p] of h.proxies) { p.mesh.castShadow = p.mesh.receiveShadow = !/^eye|teeth|tongue/.test(slot); if (slot === `clothes:${L.outfit}` || (this.garments && p.meta.cloth)) dye(p.mesh.material, L.top, L.bottom); if (slot === `clothes:${L.shoes}`) dye(p.mesh.material, L.shoeColor, null); if (slot === 'eyes') p.mesh.material.color.set('#dcd8d4'); }
    return true;
  }
  get #shape() { return scratch; }
  /** What a look weighs, kg. */
  kgFor(look) { const L = cleanLook(look), c = this.config(L); c.height = 0.5; const got = tall(this.pkg, c); return weigh(this.pkg, scratch) * (L.height / 100 / got) ** 3; }
  /** The build at which a look weighs so many kilograms: 0 to 100, and on past what the slider allows for the heaviest people. Set avatar.mass to it. */
  buildFor(look, kg) {
    const L = cleanLook(look), keep = this.mass; let lo = 0, hi = 180;
    for (let i = 0; i < 8; i++) { this.mass = (lo + hi) / 2; const c = this.config(L); c.height = 0.5; const got = tall(this.pkg, c); if (weigh(this.pkg, scratch) * (L.height / 100 / got) ** 3 < kg) lo = this.mass; else hi = this.mass; }
    this.mass = keep; return Math.round((lo + hi) / 2);
  }

  #patch(name, ch, on, long, color, dense) {
    let f = this.fur[name]; const h = this.human;
    if (!on) { if (f) { h.group.remove(f.mesh); f.dispose(); delete this.fur[name]; } return; }
    if (!f) {
      const m = (this.pkg.patches ??= {}), uv = h.body.geometry.getAttribute('uv').array; m[name] ??= patch({ uv, index: h.fullIndex }, this.pkg.maskPixels, ch);
      f = this.fur[name] = new Fur(h.body.geometry, m[name], this.pkg.skinMasks, ch); f.follow(h.body.geometry); f.mesh.bind(h.skeleton, h.body.bindMatrix); if (ch === 1) f.mesh.morphTargetInfluences = h.body.morphTargetInfluences; h.group.add(f.mesh);
    }
    f.style(long, new Color(color).multiplyScalar(1.6), dense);
  }

  /** Every frame: seconds since the start, the pose, and { look, still }. */
  tick(t, pose, o) { if (!this.poser) return; const b = this.poser.update(t, pose, o), h = this.human; if (b !== this.lid) { h.setExpression('eyeBlinkLeft', b); h.setExpression('eyeBlinkRight', b); this.lid = b; } }
  mood(m, k = 1) { this.human.setMood(m, k); this.lid = -1; }
  get headY() { return (this.human.joint('Head').y + 0.075) * this.group.scale.y; }
  /** Top of the hair, near enough, for framing. */
  get topY() { return (this.human.joint('Head').y + 0.24) * this.group.scale.y; }
  get triangles() { let n = 0; this.human.group.traverse((o) => { if (o.isMesh && o.visible) n += o.geometry.index.count / 3; }); return Math.round(n); }
  dispose() { for (const f of Object.values(this.fur)) f.dispose(); this.human.dispose(); }
}

let scratch;
/** Height of the bare body in metres for a configuration; leaves the shape in scratch. */
function tall(pkg, c) {
  scratch = evaluateShape(pkg, c, scratch); let top = -9, g = 0; for (let i = 1; i < 13380 * 3; i += 3) top = Math.max(top, scratch[i]);
  for (const i of pkg.manifest.groundVerts) g += scratch[i * 3 + 1]; return top - g / pkg.manifest.groundVerts.length;
}
/** What a body of this shape would weigh, kg: its volume at the density of a person. */
function weigh(pkg, P) {
  const I = pkg.body.index, mh = pkg.body.attributes._MH.array; let v = 0;
  for (let i = 0; i < I.length; i += 3) { const a = mh[I[i]] * 3, b = mh[I[i + 1]] * 3, c = mh[I[i + 2]] * 3; v += P[a] * (P[b + 1] * P[c + 2] - P[c + 1] * P[b + 2]) + P[a + 1] * (P[b + 2] * P[c] - P[c + 2] * P[b]) + P[a + 2] * (P[b] * P[c + 1] - P[c] * P[b + 1]); }
  return Math.abs(v / 6) * 1010;
}
