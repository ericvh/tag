// node tools/people/build.mjs <avatar workshop data folder> <out folder>
// Makes the light copy of the Avatar workshop's people that the game loads: outfits cut into a top and trousers that can be
// mixed, meshes with fewer triangles, smaller pictures. Needs `npm i --no-save meshoptimizer sharp` first.
import fs from 'node:fs'; import path from 'node:path';
import { MeshoptSimplifier as S } from 'meshoptimizer'; import sharp from 'sharp';

const [, , SRC, OUT] = process.argv; await S.ready;
const T = { 5120: Int8Array, 5121: Uint8Array, 5122: Int16Array, 5123: Uint16Array, 5125: Uint32Array, 5126: Float32Array }, N = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4 };
const read = (f) => Buffer.from(JSON.parse(fs.readFileSync(path.join(SRC, f))).data, 'base64');
function glb(f) {
  const b = read(f), n = b.readUInt32LE(12), j = JSON.parse(b.subarray(20, 20 + n)), at = 28 + n;
  const acc = (i) => { const a = j.accessors[i], v = j.bufferViews[a.bufferView], k = N[a.type], C = T[a.componentType], out = new C(a.count * k), dv = new DataView(b.buffer, b.byteOffset + at + (v.byteOffset || 0) + (a.byteOffset || 0)), st = v.byteStride || k * C.BYTES_PER_ELEMENT, get = 'get' + C.name.replace('Array', '');
    for (let e = 0; e < a.count; e++) for (let c = 0; c < k; c++) out[e * k + c] = dv[get](e * st + c * C.BYTES_PER_ELEMENT, true); return { a: out, k, n: !!a.normalized, c: a.componentType }; };
  const p = j.meshes[0].primitives[0]; return { at: Object.fromEntries(Object.entries(p.attributes).map(([k, i]) => [k, acc(i)])), I: Uint32Array.from(acc(p.indices).a) };
}
const float = (q) => { const m = q.n ? { 5120: 127, 5121: 255, 5122: 32767, 5123: 65535 }[q.c] : 1; return Float32Array.from(q.a, (v) => v / m); };
function save(f, m) {                                                // keeps only the points the triangles use
  const map = new Map(), I = m.I.map((i) => { if (!map.has(i)) map.set(i, map.size); return map.get(i); }), from = [...map.keys()], bin = [], views = [], accs = [], at = {}; let len = 0;
  const put = (a, k, n, c) => { const b = Buffer.from(a.buffer, a.byteOffset, a.byteLength), pad = (4 - len % 4) % 4; bin.push(Buffer.alloc(pad), b); len += pad; views.push({ buffer: 0, byteOffset: len, byteLength: b.length }); len += b.length; accs.push({ bufferView: views.length - 1, componentType: c, count: a.length / k, type: Object.keys(N).find((q) => N[q] === k), ...(n ? { normalized: true } : {}) }); return accs.length - 1; };
  const small = { _REFW: [65535, Uint16Array, 5123], _WEIGHTS: [255, Uint8Array, 5121], TEXCOORD_0: [65535, Uint16Array, 5123] };
  for (const [name, q] of Object.entries(m.at)) {
    let { a, k, n, c } = q; const pick = (C, fn = (v) => v) => { const o = new C(from.length * k); from.forEach((v, i) => { for (let j = 0; j < k; j++) o[i * k + j] = fn(a[v * k + j]); }); return o; };
    if (name === 'POSITION') { at[name] = put(new Int8Array(from.length * 3), 3, true, 5120); continue; }      // worked out on arrival, from the body
    const s = small[name]; if (s && !n && a.every((v) => v >= -1e-6 && v <= 1.0001)) at[name] = put(pick(s[1], (v) => Math.round(Math.min(1, Math.max(0, v)) * s[0])), k, true, s[2]); else at[name] = put(pick(a.constructor), k, n, c);
  }
  const idx = put(Uint16Array.from(I), 1, false, 5123); let js = Buffer.from(JSON.stringify({ asset: { version: '2.0', generator: 'vampire tag tools/people' }, buffers: [{ byteLength: len }], bufferViews: views, accessors: accs, meshes: [{ primitives: [{ attributes: at, indices: idx }] }] }));
  js = Buffer.concat([js, Buffer.alloc((4 - js.length % 4) % 4, 32)]); const body = Buffer.concat([...bin, Buffer.alloc((4 - len % 4) % 4)]), h = Buffer.alloc(20), h2 = Buffer.alloc(8);
  h.writeUInt32LE(0x46546c67, 0); h.writeUInt32LE(2, 4); h.writeUInt32LE(28 + js.length + body.length, 8); h.writeUInt32LE(js.length, 12); h.writeUInt32LE(0x4e4f534a, 16); h2.writeUInt32LE(body.length, 0); h2.writeUInt32LE(0x004e4942, 4);
  fs.mkdirSync(path.dirname(path.join(OUT, f)), { recursive: true }); fs.writeFileSync(path.join(OUT, f), JSON.stringify({ encoding: 'base64', data: Buffer.concat([h, js, h2, body]).toString('base64') })); return { tris: I.length / 3, map };
}
const man = JSON.parse(fs.readFileSync(path.join(SRC, 'manifest.json'))), sh = man.shapes;
// the body at rest, so that shapes can be measured
const raw = read(sh.file), V = man.vertexCount, base = new Float32Array(V * 3);
const plane = (o, n) => { const q = new Uint16Array(n); let at = 0; for (let i = 0; i < n; i++) q[i] = at = (at + (raw[o + i] | raw[o + n + i] << 8)) & 0xffff; return q; };
for (let k = 0; k < 3; k++) { const q = plane(sh.baseOffset + k * V * 2, V); for (let i = 0; i < V; i++) base[i * 3 + k] = sh.baseMin[k] + q[i] * sh.baseScale[k]; }
if (base.some((v) => v > 2.2 || v < -1)) throw new Error('the base shape did not unpack');
const placed = (m) => { const r = m.at._REFS.a, w = float(m.at._REFW), o = m.at._OFFS.a, P = new Float32Array(r.length); for (let i = 0; i < r.length; i += 3) for (let k = 0; k < 3; k++) P[i + k] = w[i] * base[r[i] * 3 + k] + w[i + 1] * base[r[i + 1] * 3 + k] + w[i + 2] * base[r[i + 2] * 3 + k] + o[i + k]; return P; };
function lighter(m, P, target, err, lock) {
  const uv = float(m.at.TEXCOORD_0); const [I, e] = S.simplifyWithAttributes(m.I, P, 3, uv, 2, [0.15, 0.15], lock || null, Math.min(m.I.length, Math.max(3, Math.round(target) * 3)), err, ['LockBorder']); return { ...m, I };
}
const spans = (a) => { const s = [...a].sort((x, y) => x - y), out = []; for (const v of s) { const l = out.at(-1); if (l && v === l[1] + 1) l[1] = v; else out.push([v, v]); } return out; };
const expand = (s) => s.flatMap(([a, b]) => Array.from({ length: b - a + 1 }, (_, i) => a + i));

fs.rmSync(OUT, { recursive: true, force: true }); fs.mkdirSync(OUT, { recursive: true });
{ // the body: the face and hands keep most of their detail
  const b = glb(man.body.file), mh = b.at._MH.a, P = new Float32Array(mh.length * 3); mh.forEach((v, i) => { for (let k = 0; k < 3; k++) P[i * 3 + k] = base[v * 3 + k]; });
  const head = [], hands = [], rest = []; for (let i = 0; i < b.I.length; i += 3) { const t = b.I.subarray(i, i + 3), y = Math.min(...Array.from(t, (v) => P[v * 3 + 1])), x = Math.min(...Array.from(t, (v) => Math.abs(P[v * 3]))); (y > 1.43 && x < 0.16 ? head : x > 0.44 ? hands : rest).push(...t); }
  const cut = (I, n, e) => lighter({ ...b, I: Uint32Array.from(I) }, P, n, e).I; const parts = [cut(head, 5200, 0.004), cut(hands, 1900, 0.01), cut(rest, 3600, 0.012)]; b.I = Uint32Array.from(parts.flatMap((q) => [...q]));
  console.log('body', head.length / 3, hands.length / 3, rest.length / 3, '->', parts.map((q) => q.length / 3).join(' '), save('body.json', b).tris);
}
const out = [], pics = new Map(), need = (f, size) => { if (f) pics.set(f, Math.max(size, pics.get(f) || 0)); };
const get = (kind, id) => man.proxies.find((p) => p.kind === kind && p.id === id);
function add(p, m, target, err, more = {}, size = 512, lock) {
  const P = placed(m), l = lighter(m, P, target, err, lock), id = more.id || p.id, file = `proxies/${p.kind}-${id}.json`, r = save(file, l), rec = { ...p, file, triangles: r.tris, ...more }; delete rec.tintable;
  if (p.rings) rec.rings = p.rings.map((f) => f.map((g) => g.filter((v) => r.map.has(v)).map((v) => r.map.get(v))));
  need(rec.texture, size); need(rec.normalTexture, size); need(rec.regionMask, 256); rec.textureSize = size; out.push(rec); console.log(p.kind, id, m.I.length / 3, '->', r.tris);
}
for (const p of man.proxies) {
  const m = p.kind === 'clothes' ? null : glb(p.file);
  if (p.kind === 'eyes') add(p, m, 760, 0.02); else if (p.kind === 'eyebrows') add(p, m, 192, 0, {}, 256);
  else if (p.kind === 'hair' && p.id !== 'bob01' && p.id !== 'sonntag78_junglebook_hair') add(p, m, m.I.length / 3 * 0.62, 0.01);
}
// clothes: a mask says which cloth each point belongs to
const SUITS = { tee_f: ['female_casualsuit01', 0], jeans_f: ['female_casualsuit01', 1], shorts_f: ['female_casualsuit02', 1], skirt: ['female_elegantsuit01', 2], long: ['male_casualsuit02', 0], tee_m: ['male_casualsuit04', 0], jeans_m: ['male_casualsuit04', 1], jacket: ['male_casualsuit05', 0] };
for (const [name, [id, part]] of Object.entries(SUITS)) {
  const p = get('clothes', id), m = glb(p.file), uv = float(m.at.TEXCOORD_0), { data, info } = await sharp(path.join(SRC, p.regionMask)).removeAlpha().raw().toBuffer({ resolveWithObject: true }), P = placed(m);
  const lower = (v) => { const x = Math.min(info.width - 1, uv[v * 2] * info.width | 0), y = Math.min(info.height - 1, uv[v * 2 + 1] * info.height | 0), o = (y * info.width + x) * info.channels; return data[o + 1] - data[o]; };
  // whole pieces of the mesh at a time (a shirt, a pair of trousers), each by a vote
  const par = new Int32Array(P.length / 3).map((_, i) => i), find = (a) => { while (par[a] !== a) a = par[a] = par[par[a]]; return a; }, weld = new Map();
  for (let i = 0; i < par.length; i++) { const k = [0, 1, 2].map((c) => Math.round(P[i * 3 + c] * 5e3)).join(); if (weld.has(k)) par[find(i)] = find(weld.get(k)); else weld.set(k, i); }
  for (let i = 0; i < m.I.length; i += 3) { par[find(m.I[i])] = find(m.I[i + 1]); par[find(m.I[i + 1])] = find(m.I[i + 2]); }
  const vote = new Map(); for (let i = 0; i < par.length; i++) { const r = find(i), q = vote.get(r) || { s: 0, lo: 9, hi: 0, n: 0 }; q.s += lower(i); q.n++; q.lo = Math.min(q.lo, P[i * 3 + 1]); q.hi = Math.max(q.hi, P[i * 3 + 1]); vote.set(r, q); }
  if (process.env.SHOW) console.log(id, [...vote.values()].map((q) => `${q.n}:${q.lo.toFixed(2)}-${q.hi.toFixed(2)}:${(q.s / q.n).toFixed(0)}`).join('  '));
  const isLow = (v) => { const q = vote.get(find(v)); return part === 2 ? (q.lo + q.hi) / 2 < 0.95 : q.s > 0; }, mine = (v) => (part ? isLow(v) : !isLow(v));
  const I = []; for (let i = 0; i < m.I.length; i += 3) if (mine(m.I[i])) I.push(m.I[i], m.I[i + 1], m.I[i + 2]);
  // skin hidden by this half: whatever lies nearer to it than to the other half
  const near = (v, own) => { let b = 9; for (let i = 0; i < par.length; i++) if (mine(i) === own) { const d = (P[i * 3] - base[v * 3]) ** 2 + (P[i * 3 + 1] - base[v * 3 + 1]) ** 2 + (P[i * 3 + 2] - base[v * 3 + 2]) ** 2; if (d < b) b = d; } return b; };
  const hide = expand(p.deleteVerts).filter((v) => v < 13380 && near(v, true) < near(v, false) * 1.2 + 1e-5);
  add(p, { ...m, I: Uint32Array.from(I) }, I.length / 3 * (part === 2 ? 1 : 0.6), 0.01, { id: name, deleteVerts: spans(hide), cloth: part ? 'bottom' : 'top' }, name === 'jacket' ? 1024 : 512);
}
{ const p = get('clothes', 'shoes07'), m = glb(p.file), lock = new Uint8Array(m.at.POSITION.a.length / 3); for (const f of p.rings) for (const r of f) for (const v of r) lock[v] = 1; add(p, m, 4200, 0.01, {}, 512, lock); }
// the same cloth cut shorter: the shader leaves out what lies past the hem or the armhole, and the skin there comes back
const joint = (n) => { const h = man.bones.find((b) => b.name === `mixamorig:${n}`).head, o = [0, 0, 0]; for (const v of h) for (let k = 0; k < 3; k++) o[k] += base[v * 3 + k] / h.length; return o; }, knee = joint('LeftLeg'), arm = joint('LeftArm');
const cutDown = (id, from, gone) => { const p = out.find((q) => q.kind === 'clothes' && q.id === from); out.push({ ...p, id, deleteVerts: spans(expand(p.deleteVerts).filter((v) => !gone(Math.abs(base[v * 3]), base[v * 3 + 1]))) }); };
cutDown('shorts_m', 'jeans_m', (x, y) => y < knee[1] + 0.085); for (const s of ['f', 'm']) cutDown(`tank_${s}`, `tee_${s}`, (x, y) => x > arm[0] - 0.005 || Math.hypot(x - arm[0] - 0.045, y - arm[1] + 0.02) < 0.115 || Math.hypot(x, y - arm[1] - 0.075) < 0.125);
console.log('knee', knee, 'arm', arm);
for (const [f, size] of pics) { const to = path.join(OUT, f); fs.mkdirSync(path.dirname(to), { recursive: true }); await sharp(path.join(SRC, f)).resize(size, size, { withoutEnlargement: true }).webp({ quality: 82, alphaQuality: 90 }).toFile(to); }
fs.mkdirSync(path.join(OUT, 'skins'), { recursive: true });
const skins = man.skins.filter((s) => !/^middleage|2$/.test(s.id)); for (const s of skins) await sharp(path.join(SRC, `skins/${s.id}_2k.webp`)).resize(1024, 1024).webp({ quality: 84 }).toFile(path.join(OUT, `skins/${s.id}_1k.webp`));
for (const d of ['masks/skin.webp', man.shapes.file]) { fs.mkdirSync(path.dirname(path.join(OUT, d)), { recursive: true }); fs.copyFileSync(path.join(SRC, d), path.join(OUT, d)); }
fs.mkdirSync(path.join(OUT, 'eyes'), { recursive: true }); for (const e of fs.readdirSync(path.join(SRC, 'eyes'))) await sharp(path.join(SRC, 'eyes', e)).resize(256, 256).webp({ quality: 85 }).toFile(path.join(OUT, 'eyes', e));
fs.writeFileSync(path.join(OUT, 'manifest.json'), JSON.stringify({ ...man, body: { ...man.body, file: 'body.json' }, proxies: out, skins, mobileTextures: undefined }));
