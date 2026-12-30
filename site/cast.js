// Vampire tag: the cast. People you make up (or remember): how they look, what they say, and
// recordings of them saying it. Plain data and browser storage; no three.js in here.
//
// A character:
//   { id, name, group, me, look, prompt, lines: { key: [text, ...] } }
// group is the cast they belong to ('' is "My cast"); one person in each group can be me.
// A look:
//   { sex: 'f'|'m', height (cm), weight (kg), skin, hair, hairColor, outfit, legs, glasses,
//     beard: 'none'|'full'|'chin', cape, mask, streamers, shield (the words on it, '' for none),
//     face (0 to 999: which made-up face they have), logo: { kind: 'none'|'emblem'|'text'|'image', emblem, text, img },
//     fine (optional: what has been set by hand about a realistic person, by the names the Avatar workshop uses; see FINE) }
// Recordings are kept apart from the rest, in IndexedDB, under "<character id>:<line key>:<n>".

import { TEAMS } from './teams.js';

export const SKIN = [0xc9a183, 0x8a6248, 0xe0b99a, 0x6b4a36, 0xb98a68, 0xd7ad8c, 0x7a5540, 0xeccdb4, 0x54382a];
export const HAIRCOL = [0x0d0b0a, 0x1c130d, 0x2a1d14, 0x3d2817, 0x6b4a2a, 0xa98a55, 0xc8c4bc, 0x8a2a20, 0x5a1a1a, 0x1c2a5a, 0x4a1c5a, 0x2a5a3a];
export const HAIRCOL_NAMES = ['Black', 'Near black', 'Dark brown', 'Brown', 'Light brown', 'Blond', 'White', 'Red', 'Dyed crimson', 'Dyed blue', 'Dyed purple', 'Dyed green'];
export const HAIR = [['crop', 'Short crop'], ['buzz', 'Buzz cut'], ['shag', 'Shaggy'], ['curly', 'Curly'], ['long', 'Long and straight'], ['bob', 'Bob'], ['pony', 'Ponytail'], ['longpony', 'Long ponytail'], ['bun', 'Bun'], ['braids', 'Two braids'], ['mohawk', 'Mohawk'], ['bald', 'Bald'], ['beanie', 'Beanie'], ['hood', 'Hood up'], ['widehat', 'Giant wide-brimmed hat']];
export const OUTFITS = [['tee', 'T-shirt'], ['tank', 'Tank top'], ['long', 'Long sleeves'], ['hoodie', 'Hoodie'], ['jacket', 'Jacket'], ['trench', 'Trench coat'], ['robe', 'Long robe'], ['layers', 'Far too many layers'], ['none', 'Nothing (censored)']];
export const LEGS = [['jeans', 'Jeans'], ['shorts', 'Shorts'], ['skirt', 'Skirt and tights'], ['checker', 'Checkered trousers'], ['glitter', 'Glitter trousers']];
// Not everyone who plays is a person. A bear is a bear; a bunny is a stuffed one. They come in fur, not skin.
export const CREATURES = [['none', 'A person'], ['bear', 'A bear'], ['bunny', 'A stuffed bunny']];
export const FUR = [0x5a3a22, 0x3a2616, 0x17171a, 0xa87838, 0xdad6cc, 0x77787e, 0x6a2fa0, 0xd978a8, 0x2f5fa8, 0x3f8a52];
export const FUR_NAMES = ['Brown', 'Dark brown', 'Black', 'Honey', 'White', 'Grey', 'Purple', 'Pink', 'Blue', 'Green'];
export const BEARDS = [['none', 'None'], ['full', 'Full beard'], ['chin', 'Long thin chin beard']];
// Shirt emblems: all drawn here, none of them anyone's trademark.
export const EMBLEMS = [['moon', 'Crescent moon'], ['bat', 'Bat'], ['skull', 'Skull'], ['bolt', 'Lightning bolt'], ['star', 'Star'], ['web', 'Spider web'], ['coffin', 'Coffin'], ['eye', 'Eye'], ['stake', 'Crossed stakes'], ['flame', 'Flame']];

export const LIMITS = { height: [140, 205], weight: [38, 140] };
const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
const pickOf = (list, v, dflt) => (list.some(o => o[0] === v) ? v : dflt);

// The look a computer player gets when nobody has designed one: decided by their number, so it is
// the same on every screen. About half women and half men, and not in number order.
export function lookFor(num) {
  let hs = ((num * 2654435761) >>> 0) || 1;
  const rnd = () => { hs ^= hs << 13; hs >>>= 0; hs ^= hs >>> 17; hs ^= hs << 5; hs >>>= 0; return hs / 4294967296; };
  const pick = arr => arr[(rnd() * arr.length) | 0];
  const f = num % 2 === 0 ? rnd() < 0.82 : rnd() < 0.18;
  const height = Math.round((f ? 158 : 170) + rnd() * 19), bmi = 19 + rnd() * 7;
  return {
    sex: f ? 'f' : 'm', height, weight: Math.round(bmi * (height / 100) ** 2),
    skin: (rnd() * SKIN.length) | 0, hairColor: pick([0, 0, 1, 2, 3, 4, 5, 8, 9, 10, 6, 7]),
    hair: f ? pick(['long', 'long', 'pony', 'pony', 'bun', 'bob', 'bob', 'braids', 'crop', 'curly', 'beanie', 'hood', 'mohawk']) : pick(['crop', 'crop', 'buzz', 'buzz', 'curly', 'long', 'pony', 'mohawk', 'bald', 'beanie', 'beanie', 'hood', 'shag']),
    outfit: pick(['tee', 'tee', 'long', 'hoodie', 'hoodie', 'jacket']), legs: f ? pick(['jeans', 'jeans', 'shorts', 'skirt', 'skirt']) : pick(['jeans', 'jeans', 'jeans', 'shorts']),
    glasses: rnd() < 0.2, beard: !f && rnd() < 0.3 ? 'full' : 'none', cape: false, mask: false, streamers: false, shield: '', creature: 'none', fur: 0, face: (num * 7919) % 1000, logo: { kind: 'none', emblem: 'moon', text: '', img: '' },
  };
}
export const defaultLook = () => ({ sex: 'm', height: 175, weight: 70, skin: 0, hair: 'crop', hairColor: 2, outfit: 'tee', legs: 'jeans', glasses: false, beard: 'none', cape: false, mask: false, streamers: false, shield: '', creature: 'none', fur: 0, face: 0, logo: { kind: 'emblem', emblem: 'moon', text: '', img: '' } });

// Finer points of a realistic person. Anything left out is made up from the rest of the look, and nothing here changes the simple figures.
export const FINE = {
  numbers: { age: [18, 85], muscle: [0, 100], shoulders: [-100, 100], chest: [-100, 100], bust: [0, 100], waist: [-100, 100], hips: [-100, 100], belly: [0, 100], seat: [-100, 100], neck: [-100, 100], african: [0, 100], asian: [0, 100], european: [0, 100], lipK: [0, 100], length: [55, 160], volume: [80, 130], beard: [0, 100] },
  colours: ['hairColor', 'lip', 'shoeColor'], names: ['tone', 'eyes', 'brows', 'hair'],
};
export function cleanFine(f) {
  if (!f || typeof f !== 'object') return null; const out = {};
  for (const [k, [lo, hi]] of Object.entries(FINE.numbers)) if (typeof f[k] === 'number' && Number.isFinite(f[k])) out[k] = Math.round(clamp(f[k], lo, hi));
  for (const k of FINE.colours) if (typeof f[k] === 'string' && /^#[0-9a-f]{6}$/i.test(f[k])) out[k] = f[k];
  for (const k of FINE.names) if (typeof f[k] === 'string' && /^[\w-]{1,60}$/.test(f[k])) out[k] = f[k];
  if (f.face && typeof f.face === 'object') { const face = {}; for (const [k, v] of Object.entries(f.face).slice(0, 60)) if (/^[a-z][A-Za-z]{1,23}$/.test(k) && !(k in {}) && Number.isFinite(v)) face[k] = Math.round(clamp(v, -100, 100)); if (Object.keys(face).length) out.face = face; }
  return Object.keys(out).length ? out : null;
}

// Whatever arrives from storage, a code, a file or another player is made safe here before anything uses it.
export function cleanLook(l) {
  const d = defaultLook(); l = l && typeof l === 'object' ? l : {};
  const lg = l.logo && typeof l.logo === 'object' ? l.logo : {};
  const img = typeof lg.img === 'string' && /^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/=]+$/.test(lg.img) && lg.img.length < 60000 ? lg.img : '';
  const height = clamp(Math.round(+l.height || d.height), ...LIMITS.height), weight = clamp(Math.round(+l.weight || d.weight), ...LIMITS.weight), fine = cleanFine(l.fine);
  return {
    sex: l.sex === 'f' ? 'f' : 'm', height, weight,
    skin: clamp(l.skin | 0, 0, SKIN.length - 1), hairColor: clamp(l.hairColor | 0, 0, HAIRCOL.length - 1),
    hair: pickOf(HAIR, l.hair, d.hair), outfit: pickOf(OUTFITS, l.outfit, d.outfit), legs: pickOf(LEGS, l.legs, d.legs),
    glasses: !!l.glasses, beard: l.beard === true || l.beard === 'full' ? 'full' : l.beard === 'chin' ? 'chin' : 'none',
    cape: !!l.cape, mask: !!l.mask, streamers: !!l.streamers, shield: String(l.shield || '').replace(/[\u0000-\u001f<>]/g, ' ').trim().slice(0, 10),
    creature: pickOf(CREATURES, l.creature, 'none'), fur: clamp(l.fur | 0, 0, FUR.length - 1),
    face: Number.isInteger(l.face) && l.face >= 0 && l.face < 1000 ? l.face : (height * 31 + weight * 17 + (l.skin | 0) * 101) % 1000,      // someone made before there were faces is given one, and keeps it
    logo: { kind: ['none', 'emblem', 'text', 'image'].includes(lg.kind) ? (lg.kind === 'image' && !img ? 'none' : lg.kind) : 'none', emblem: pickOf(EMBLEMS, lg.emblem, 'moon'), text: String(lg.text || '').slice(0, 28), img },
    ...(fine ? { fine } : {}),
  };
}

// ---- lines ----------------------------------------------------------------------------------
// fixed: the words are part of the rules, so they cannot be rewritten, only recorded.
// The rest are in character: up to three ways of saying each, written by hand or by Claude from the prompt.
export const LINES = [
  { key: 'call', when: 'Dealing: the call that starts the game', text: 'The game is afoot!', style: 'price', fixed: true },
  { key: 'tower', when: 'Calling for a tower', text: 'Who wants to form a tower?', style: 'scream', fixed: true },
  { key: 'towerYes', when: 'Answering the tower call', text: 'I do!', style: 'scream', fixed: true },
  { key: 'stakeUp', when: 'Staking someone', text: 'Stake up!', style: 'human', fixed: true },
  { key: 'crossUp', when: 'Raising the cross', text: 'Cross up!', style: 'human', fixed: true },
  { key: 'touch', when: 'Holding a weapon out to be touched', text: 'Touch this.', style: 'human', fixed: true },
  { key: 'flee', when: 'Invoking the cross', text: 'Flee, evil hellspawn!', style: 'human', fixed: true },
  { key: 'thanks', when: 'Staked as a vampire, and human again', text: 'Thank you, blessed mortal.', style: 'hero', fixed: true },
  { key: 'throwIt', when: 'Vampire: mesmerizing someone', text: 'Throw it.', style: 'vamp', fixed: true },
  { key: 'bat', when: 'Vampire: turning into a bat', text: 'Bat!', style: 'vamp', fixed: true },
  { key: 'snatch', when: 'Vampire: the snatch', text: 'Snatch!', style: 'vamp', fixed: true },
  { key: 'turned', when: 'Bitten and turned: said in place of the howl. Leave empty to howl', text: [], style: 'plain', optional: true },
  { key: 'gotWeapon', when: 'Picking up a stake or a cross', text: ['Got one!'], style: 'human' },
  { key: 'tagged', when: 'Vampire: just after biting someone', text: ['Welcome to the night.'], style: 'vamp' },
  { key: 'staked', when: 'Just after staking a vampire', text: ['Back among the living with you!'], style: 'human' },
  { key: 'stunned', when: 'Touching the ground', text: ['Oh, come on!'], style: 'human' },
  { key: 'ghost', when: 'Staked while still human', text: ['I was human!'], style: 'ghost' },
  { key: 'awkward', when: 'After a tower that turned out to be two humans', text: ['Well. That was awkward.'], style: 'plain' },
  { key: 'win', when: 'On the winning side at the end', text: ['Good game.'], style: 'plain' },
  { key: 'lose', when: 'On the losing side at the end', text: ['Next time.'], style: 'plain' },
];
export const LINE = Object.fromEntries(LINES.map(l => [l.key, l]));
export const MAX_VARIANTS = 3, MAX_LINE = 90;
const cleanGroup = g => String(g == null ? '' : g).replace(/[\u0000-\u001f<>~]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 24);
const cleanLine = t => String(t == null ? '' : t).replace(/[\u0000-\u001f<>]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, MAX_LINE);
export function cleanLines(src) {
  const out = {};
  for (const l of LINES) {
    if (l.fixed) continue;
    const got = src && Array.isArray(src[l.key]) ? src[l.key].map(cleanLine).filter(Boolean).slice(0, MAX_VARIANTS) : [];
    if (got.length) out[l.key] = got;
  }
  return out;
}
// The ways a character has of saying a line: their own if they have any, else the stock one.
export function variants(ch, key) {
  const l = LINE[key]; if (!l) return [];
  if (l.fixed) return [l.text];
  const own = ch && ch.lines && ch.lines[key];
  return own && own.length ? own : l.text;
}

// ---- characters -----------------------------------------------------------------------------
let seq = 0;
const newId = () => 'c' + Date.now().toString(36) + (seq++).toString(36) + Math.floor(Math.random() * 1e6).toString(36);
export function newCharacter(name, look, group) { return { id: newId(), name: name || 'Someone', group: cleanGroup(group), me: false, look: cleanLook(look || defaultLook()), prompt: '', lines: {} }; }
export function cleanCharacter(c, keepId) {
  c = c && typeof c === 'object' ? c : {};
  return {
    id: keepId && typeof c.id === 'string' && /^[a-z0-9]{4,40}$/.test(c.id) ? c.id : newId(),
    name: String(c.name || 'Someone').replace(/[\u0000-\u001f<>~]/g, ' ').trim().slice(0, 18) || 'Someone',
    group: cleanGroup(c.group),
    me: !!c.me, look: cleanLook(c.look), prompt: String(c.prompt || '').slice(0, 1200), lines: cleanLines(c.lines),
  };
}
// Fourteen to a group, since that is a full game; eight groups; and one "me" in each.
export const GROUP_SIZE = 14, MAX_GROUPS = 8;
export function cleanCast(list, keepIds) {
  const out = [], n = new Map(), me = new Set(), ids = new Set();
  for (const raw of (Array.isArray(list) ? list : []).slice(0, 400)) {
    const c = cleanCharacter(raw, keepIds);
    if (!n.has(c.group) && n.size >= MAX_GROUPS) continue;
    if ((n.get(c.group) || 0) >= GROUP_SIZE) continue;
    if (ids.has(c.id)) c.id = newId();
    if (c.me && me.has(c.group)) c.me = false;
    if (c.me) me.add(c.group);
    n.set(c.group, (n.get(c.group) || 0) + 1); ids.add(c.id); out.push(c);
  }
  return out;
}
// The groups in a cast, in the order they first appear, "My cast" first.
export const groupsOf = cast => { const g = ['']; for (const c of cast) if (!g.includes(c.group)) g.push(c.group); return g; };
export const groupLabel = g => g || 'My cast';
export const inGroup = (cast, g) => cast.filter(c => c.group === g);

// ---- casts that come with the game ----------------------------------------------------------
export const TEAM_NAMES = TEAMS.map(t => t.name);
// Put a built-in cast's people back, leaving alone any who are still there (and whatever was changed about them).
export function restoreTeam(cast, name) {
  const t = TEAMS.find(x => x.name === name); if (!t) return cast;
  const add = t.members.filter(m => !cast.some(c => c.id === m.id)).map(m => Object.assign({}, m, { group: t.name }));
  return cleanCast(cast.concat(add), true);
}
// The first time a built-in cast is seen it is added; after that it is the owner's to edit or remove.
// A copy made before a correction to the team gets that correction, and nothing else is touched.
const SEEDED = 'vt-cast-teams', REVS = 'vt-cast-team-rev';
export function fixTeam(cast, t, from) {
  for (const f of t.fixes || []) {
    if (f.rev <= from) continue;
    const c = cast.find(x => x.id === f.id);
    if (c && f.apply) { if (c.group === t.name) f.apply(c); }
    else if (!c && f.add) { const m = t.members.find(x => x.id === f.id); if (m) cast = cast.concat([Object.assign({}, m, { group: t.name })]); }   // someone who has joined since
  }
  return cleanCast(cast, true);
}
export function seedTeams(cast) {
  let done = [], revs = {};
  try { done = JSON.parse(localStorage.getItem(SEEDED) || '[]'); revs = JSON.parse(localStorage.getItem(REVS) || '{}'); } catch { /* none yet */ }
  if (!Array.isArray(done)) done = []; if (!revs || typeof revs !== 'object') revs = {};
  for (const t of TEAMS) {
    if (!done.includes(t.name)) { cast = restoreTeam(cast, t.name); done.push(t.name); }
    else if ((revs[t.name] || 1) < t.rev) cast = fixTeam(cast, t, revs[t.name] || 1);
    revs[t.name] = t.rev;
  }
  try { localStorage.setItem(SEEDED, JSON.stringify(done)); localStorage.setItem(REVS, JSON.stringify(revs)); } catch { /* it will be done again next visit, which does no harm */ }
  return cast;
}
// What another screen needs to draw and voice a character: no id, no prompt, and a picture only if it is small.
export const publicCharacter = c => (c ? { name: c.name, look: Object.assign({}, c.look, { logo: Object.assign({}, c.look.logo, { img: c.look.logo.img.length < 16000 ? c.look.logo.img : '' }) }), lines: c.lines } : null);

const KEY = 'vt-cast-v1';
export function loadCast() { let c = []; try { c = cleanCast(JSON.parse(localStorage.getItem(KEY) || '[]'), true); } catch { c = []; } const before = JSON.stringify(c); c = seedTeams(c); if (JSON.stringify(c) !== before) saveCast(c); return c; }   // what seeding added or corrected is kept straight away
export function saveCast(cast) { try { localStorage.setItem(KEY, JSON.stringify(cast)); return true; } catch { return false; } }

// A cast as a line of text to paste somewhere else (looks, names, prompts and lines; not the recordings).
const b64 = { enc: s => btoa(unescape(encodeURIComponent(s))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, ''), dec: s => decodeURIComponent(escape(atob(s.replace(/-/g, '+').replace(/_/g, '/')))) };
export const encodeCast = cast => 'VTC1~' + b64.enc(JSON.stringify(cast.map(c => ({ name: c.name, group: c.group, me: c.me, look: c.look, prompt: c.prompt, lines: c.lines }))));
export function decodeCast(code) {
  const s = String(code).trim();
  if (!s.startsWith('VTC1~')) throw new Error('That is not a cast code. They start with VTC1~');
  let list; try { list = JSON.parse(b64.dec(s.slice(5))); } catch { throw new Error('The cast code is damaged.'); }
  if (!Array.isArray(list)) throw new Error('The cast code is damaged.');
  return cleanCast(list, false);
}

// ---- recordings (IndexedDB) -----------------------------------------------------------------
let dbp = null;
function db() {
  if (!dbp) dbp = new Promise((res, rej) => {
    let rq; try { rq = indexedDB.open('vt-cast', 1); } catch (e) { rej(e); return; }
    rq.onupgradeneeded = () => rq.result.createObjectStore('clips');
    rq.onsuccess = () => res(rq.result); rq.onerror = () => rej(rq.error);
  });
  return dbp;
}
const tx = async (mode, fn) => { const d = await db(); return new Promise((res, rej) => { const t = d.transaction('clips', mode), rq = fn(t.objectStore('clips')); t.oncomplete = () => res(rq && rq.result); t.onerror = t.onabort = () => rej(t.error); }); };
export const clipKey = (id, key, n) => `${id}:${key}:${n}`;
export const putClip = (k, blob) => tx('readwrite', s => s.put(blob, k));
export const delClip = k => tx('readwrite', s => s.delete(k));
export async function allClips() {
  const out = new Map();
  try { const d = await db(); await new Promise((res, rej) => { const rq = d.transaction('clips').objectStore('clips').openCursor(); rq.onsuccess = () => { const c = rq.result; if (c) { out.set(c.key, c.value); c.continue(); } else res(); }; rq.onerror = () => rej(rq.error); }); } catch { /* no storage here: recordings last until the page closes */ }
  return out;
}

// ---- units ----------------------------------------------------------------------------------
export const feet = cm => { const inch = Math.round(cm / 2.54); return `${Math.floor(inch / 12)} ft ${inch % 12} in`; };
export const pounds = kg => `${Math.round(kg * 2.2046)} lb`;

// ---- shirt logos ----------------------------------------------------------------------------
// Drawn pale on clear, 128 px square. Pictures are fitted in asynchronously: onReady says when.
export function drawLogo(logo, onReady) {
  const cv = document.createElement('canvas'); cv.width = cv.height = 128;
  const g = cv.getContext('2d'); if (!logo || logo.kind === 'none') return cv;
  g.fillStyle = g.strokeStyle = '#e9e6dc'; g.lineWidth = 6; g.lineCap = g.lineJoin = 'round';
  if (logo.kind === 'text') {
    const words = String(logo.text || '').trim().toUpperCase().split(/\s+/).filter(Boolean), rows = [];
    for (const w of words) { if (rows.length && (rows[rows.length - 1] + ' ' + w).length <= 9) rows[rows.length - 1] += ' ' + w; else rows.push(w); }
    const shown = rows.slice(0, 3); g.textAlign = 'center'; g.textBaseline = 'middle';
    shown.forEach((r, i) => { let px = 40; do { g.font = `700 ${px}px "Grenze Gotisch", Georgia, serif`; px -= 2; } while (g.measureText(r).width > 118 && px > 12); g.fillText(r, 64, 64 + (i - (shown.length - 1) / 2) * 38); });
  } else if (logo.kind === 'image' && logo.img) {
    const im = new Image(); im.onload = () => { const k = Math.min(128 / im.width, 128 / im.height), w = im.width * k, h = im.height * k; g.drawImage(im, (128 - w) / 2, (128 - h) / 2, w, h); if (onReady) onReady(); }; im.src = logo.img;
  } else if (logo.kind === 'emblem') {
    const P = (...p) => { g.beginPath(); p.forEach(([x, y], i) => (i ? g.lineTo(x, y) : g.moveTo(x, y))); g.closePath(); };
    switch (logo.emblem) {
      case 'moon': g.beginPath(); g.arc(64, 64, 46, 0, 6.3); g.fill(); g.globalCompositeOperation = 'destination-out'; g.beginPath(); g.arc(84, 52, 40, 0, 6.3); g.fill(); g.globalCompositeOperation = 'source-over'; break;
      case 'bat': P([64, 52], [72, 40], [76, 54], [100, 44], [122, 62], [108, 60], [100, 74], [88, 66], [76, 84], [64, 72], [52, 84], [40, 66], [28, 74], [20, 60], [6, 62], [28, 44], [52, 54], [56, 40]); g.fill(); break;
      case 'skull': g.beginPath(); g.arc(64, 54, 38, 0, 6.3); g.fill(); g.fillRect(44, 80, 40, 26); g.globalCompositeOperation = 'destination-out'; g.beginPath(); g.arc(49, 56, 10, 0, 6.3); g.arc(79, 56, 10, 0, 6.3); g.fill(); P([64, 68], [58, 80], [70, 80]); g.fill(); for (const x of [54, 64, 74]) g.fillRect(x - 1.5, 92, 3, 14); g.globalCompositeOperation = 'source-over'; break;
      case 'bolt': P([74, 8], [34, 70], [58, 70], [46, 120], [94, 52], [68, 52]); g.fill(); break;
      case 'star': { const pts = []; for (let i = 0; i < 10; i++) { const r = i % 2 ? 22 : 54, a = -Math.PI / 2 + i * Math.PI / 5; pts.push([64 + Math.cos(a) * r, 66 + Math.sin(a) * r]); } P(...pts); g.fill(); break; }
      case 'web': g.lineWidth = 4; for (let i = 0; i < 8; i++) { const a = i * Math.PI / 4; g.beginPath(); g.moveTo(64, 64); g.lineTo(64 + Math.cos(a) * 58, 64 + Math.sin(a) * 58); g.stroke(); } for (const r of [18, 34, 50]) { g.beginPath(); for (let i = 0; i <= 8; i++) { const a = i * Math.PI / 4, m = a + Math.PI / 8; if (!i) g.moveTo(64 + r, 64); else g.quadraticCurveTo(64 + Math.cos(m - Math.PI / 4) * r * 0.78, 64 + Math.sin(m - Math.PI / 4) * r * 0.78, 64 + Math.cos(a) * r, 64 + Math.sin(a) * r); } g.stroke(); } break;
      case 'coffin': P([48, 8], [80, 8], [98, 40], [82, 120], [46, 120], [30, 40]); g.fill(); g.globalCompositeOperation = 'destination-out'; g.fillRect(60, 30, 8, 50); g.fillRect(46, 44, 36, 8); g.globalCompositeOperation = 'source-over'; break;
      case 'eye': g.beginPath(); g.moveTo(6, 64); g.quadraticCurveTo(64, 10, 122, 64); g.quadraticCurveTo(64, 118, 6, 64); g.fill(); g.globalCompositeOperation = 'destination-out'; g.beginPath(); g.arc(64, 64, 22, 0, 6.3); g.fill(); g.globalCompositeOperation = 'source-over'; g.beginPath(); g.ellipse(64, 64, 6, 18, 0, 0, 6.3); g.fill(); break;
      case 'stake': g.lineWidth = 12; for (const s of [-1, 1]) { g.beginPath(); g.moveTo(64 - s * 44, 16); g.lineTo(64 + s * 30, 96); g.stroke(); P([64 + s * 30 - 8, 92], [64 + s * 30 + 8, 92], [64 + s * 46, 118]); g.fill(); } break;
      case 'flame': g.beginPath(); g.moveTo(64, 6); g.bezierCurveTo(100, 44, 110, 70, 96, 96); g.bezierCurveTo(86, 118, 42, 118, 32, 96); g.bezierCurveTo(20, 70, 44, 56, 46, 34); g.bezierCurveTo(58, 44, 60, 30, 64, 6); g.fill(); g.globalCompositeOperation = 'destination-out'; g.beginPath(); g.moveTo(64, 60); g.bezierCurveTo(82, 82, 80, 104, 64, 108); g.bezierCurveTo(48, 104, 50, 82, 64, 60); g.fill(); g.globalCompositeOperation = 'source-over'; break;
    }
  }
  return cv;
}
// A picture someone chose, shrunk to a small square data address so it can be kept and sent.
export function shrinkImage(file) {
  return new Promise((res, rej) => {
    if (!file || !/^image\//.test(file.type)) { rej(new Error('That is not a picture.')); return; }
    const url = URL.createObjectURL(file), im = new Image();
    im.onload = () => { const cv = document.createElement('canvas'); cv.width = cv.height = 96; const g = cv.getContext('2d'), k = Math.min(96 / im.width, 96 / im.height), w = im.width * k, h = im.height * k; g.drawImage(im, (96 - w) / 2, (96 - h) / 2, w, h); URL.revokeObjectURL(url); res(cv.toDataURL('image/png')); };
    im.onerror = () => { URL.revokeObjectURL(url); rej(new Error('That picture could not be read.')); };
    im.src = url;
  });
}
