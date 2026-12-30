// The realistic people the native game works out (native/people/human_kit.gd) against the web game's own: what each
// look comes to, the build that gives their weight, and where the points of their body end up.
//   node test/people-parity.mjs /path/to/godot
import { execFileSync } from 'node:child_process';
import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path';
import { TEAMS } from '../site/teams.js';
import { cleanLook, lookFor, HAIR, OUTFITS, LEGS, BEARDS } from '../site/cast.js';
import { lookToPerson } from '../site/people.js';
import { Avatar, cleanLook as cleanPerson } from '../site/people/lib/avatar.js';
import { evaluateShape } from '../site/people/lib/runtime.js';
import { readGlb } from '../site/people/lib/glb.js';

const godot = process.argv[2]; if (!godot) { console.error('give the path to the Godot binary'); process.exit(2); }
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'vt-')), tmp = f => path.join(dir, f); process.on('exit', () => fs.rmSync(dir, { recursive: true, force: true }));
// the package, read as site/people/lib/runtime.js reads it, without a browser
const D = 'site/people/data/', bin = f => { const b = Buffer.from(JSON.parse(fs.readFileSync(D + f)).data, 'base64'); return new Uint8Array(b.buffer, b.byteOffset, b.length); };
const manifest = JSON.parse(fs.readFileSync(D + 'manifest.json')), bytes = bin(manifest.shapes.file), N = manifest.vertexCount, sh = manifest.shapes;
const un16 = (at, n, signed) => { const out = signed ? new Int16Array(n) : new Uint16Array(n); let acc = 0; for (let i = 0; i < n; i++) { acc = (acc + (bytes[at + i] | (bytes[at + n + i] << 8))) & 0xffff; out[i] = acc; } return out; };
const un8 = (at, n) => { const out = new Int16Array(n); let acc = 0; for (let i = 0; i < n; i++) { acc = (acc + bytes[at + i]) & 0xff; out[i] = acc > 127 ? acc - 256 : acc; } return out; };
const base = new Float32Array(N * 3); for (let k = 0; k < 3; k++) { const q = un16(sh.baseOffset + k * N * 2, N, false); for (let i = 0; i < N; i++) base[i * 3 + k] = sh.baseMin[k] + q[i] * sh.baseScale[k]; }
const morphs = new Map(); for (const m of sh.morphs) { const idx = un16(m.offset, m.count, false), d = new Int16Array(m.count * 3); let at = m.offset + m.count * 2; for (let k = 0; k < 3; k++) { const v = m.bits === 8 ? un8(at, m.count) : un16(at, m.count, true); at += m.count * (m.bits === 8 ? 1 : 2); for (let i = 0; i < m.count; i++) d[i * 3 + k] = v[i]; } morphs.set(m.name, { idx, d, scale: m.scale }); }
const body = bin(manifest.body.file), pkg = { manifest, base, morphs, body: readGlb(body.buffer.slice(body.byteOffset, body.byteOffset + body.length)) };

let s = 11; const r = n => { s = (Math.imul(s, 1103515245) + 12345) >>> 0; return (s >>> 8) % n; }, id = l => l[r(l.length)][0];
const asks = TEAMS.flatMap(t => t.members.map((m, i) => ({ look: cleanLook(m.look), num: i + 1 })));
for (let n = 1; n <= 20; n++) asks.push({ look: null, num: n });
for (let i = 0; i < 40; i++) asks.push({ num: 1 + r(99), look: cleanLook({ sex: r(2) ? 'f' : 'm', height: 140 + r(66), weight: 38 + r(103), skin: r(9), hair: HAIR[i % HAIR.length][0], hairColor: r(12), outfit: id(OUTFITS), legs: id(LEGS), beard: id(BEARDS), face: r(1000), ...(i % 5 ? {} : { fine: { age: 20 + r(60), belly: r(100), tone: 'olive', face: { jaw: r(200) - 100 } } }) }) });

const tall = (c, out) => { evaluateShape(pkg, c, out); let top = -9, g = 0; for (let i = 1; i < 13380 * 3; i += 3) top = Math.max(top, out[i]); for (const i of manifest.groundVerts) g += out[i * 3 + 1]; return [top, g / manifest.groundVerts.length]; };
const web = asks.map(a => {
  const L = a.look || lookFor(a.num), p = lookToPerson(L, a.num), av = { pkg, config: Avatar.prototype.config }, look = cleanPerson(p.look);
  av.mass = Avatar.prototype.buildFor.call(av, p.look, L.weight * ((L.outfit === 'layers' ? 1.08 : 1) * 1.05));
  const c = av.config(look), P = new Float32Array(N * 3), want = look.height / 100, size = h => { c.height = h; const [t, g] = tall(c, P); return t - g; };
  let lo = 0, hi = 1; if (size(1) < want) lo = 1; else if (size(0) > want) hi = 0; else for (let i = 0; i < 6; i++) { const m = (lo + hi) / 2; if (size(m) < want) lo = m; else hi = m; }
  const k = want / size((lo + hi) / 2), g = tall(c, P)[1], pts = []; for (let i = 0; i < N; i += 479) pts.push(P[i * 3] * k, (P[i * 3 + 1] - g) * k, P[i * 3 + 2] * k);
  return { look: p.look, garments: p.garments, mass: av.mass, slider: (lo + hi) / 2, scale: k, skin: c.skin, pts };
});
fs.writeFileSync(tmp('asks.json'), JSON.stringify(asks));
execFileSync(godot, ['--headless', '--xr-mode', 'off', '--path', 'native', '--script', 'tests/people_dump.gd', '--', tmp('asks.json'), tmp('out.json')], { stdio: ['ignore', 'ignore', 'inherit'], timeout: 240000 });
const nat = JSON.parse(fs.readFileSync(tmp('out.json'), 'utf8')); let bad = 0, far = 0;
const same = (a, b) => (typeof a === 'number' && typeof b === 'number' ? Math.abs(a - b) < 1e-9 : a && typeof a === 'object' ? b && typeof b === 'object' && Object.keys(a).length === Object.keys(b).length && Object.keys(a).every(k => same(a[k], b[k])) : a === b);
web.forEach((w, i) => {
  const n = nat[i]; let why = '';
  if (!same(w.look, n.look)) why = `look: ${JSON.stringify(w.look)}\n     is ${JSON.stringify(n.look)}`;
  else if (!same(w.garments, n.garments) || w.skin !== n.skin) why = `wears ${w.garments} ${w.skin}, not ${n.garments} ${n.skin}`;
  else if (Math.abs(w.mass - n.mass) > 1) why = `build ${w.mass} is ${n.mass}`;
  else { const d = Math.max(...w.pts.map((v, k) => Math.abs(v - n.pts[k]))); far = Math.max(far, d); if (d > 0.002) why = `a point is ${(d * 1000).toFixed(1)} mm out (slider ${w.slider} is ${n.slider}, scale ${w.scale} is ${n.scale})`; }
  if (why && bad++ < 6) console.log(`person ${i}: ${why}`);
});
console.log(`${web.length} people compared: ${bad ? bad + ' differ' : `all the same (furthest point ${(far * 1000).toFixed(2)} mm out)`}`); process.exit(bad ? 1 : 0);
