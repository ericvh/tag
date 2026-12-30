// node tools/people/to-native.mjs            writes native/data/people from site/people/data
// node tools/people/to-native.mjs --check    fails if native/data/people is not what this would write
// The headset game draws the same people as the web game, from the same data. Godot cannot read the web game's files as
// they are (meshes as base64 in JSON, numbers packed by bytes), so this unpacks them into plain arrays it can take whole:
//   people.json   bones, garments, shapes, sliders and skin tones
//   shapes.bin    the body at rest and every shape that can be added to it, as 16 and 8 bit numbers
//   *.bin         a mesh: a length, a JSON list of its arrays, then the arrays as 32 bit floats and integers
//   *.webp        the pictures, each with the .import file that tells Godot to pack it for a headset
// Normal maps and the cloth pictures are left behind: the headset game does not use them.
import fs from 'node:fs'; import path from 'node:path'; import os from 'node:os'; import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { DETAIL_SLIDERS } from '../../site/people/lib/sliders.js';
import { HUMAN_SKIN_TONES } from '../../site/people/lib/catalog.js';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '../..'), SRC = path.join(ROOT, 'site/people/data'), DEST = path.join(ROOT, 'native/data/people');
const check = process.argv.includes('--check'), OUT = check ? fs.mkdtempSync(path.join(os.tmpdir(), 'people-')) : DEST;
const T = { 5120: Int8Array, 5121: Uint8Array, 5122: Int16Array, 5123: Uint16Array, 5125: Uint32Array, 5126: Float32Array }, N = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4 }, MAX = { 5120: 127, 5121: 255, 5122: 32767, 5123: 65535 };
const read = (f) => Buffer.from(JSON.parse(fs.readFileSync(path.join(SRC, f))).data, 'base64');
function glb(f) {
  const b = read(f), n = b.readUInt32LE(12), j = JSON.parse(b.subarray(20, 20 + n)), at = 28 + n;
  const acc = (i) => { const a = j.accessors[i], v = j.bufferViews[a.bufferView], k = N[a.type], C = T[a.componentType], out = new Float64Array(a.count * k), dv = new DataView(b.buffer, b.byteOffset + at + (v.byteOffset || 0) + (a.byteOffset || 0)), st = v.byteStride || k * C.BYTES_PER_ELEMENT, get = 'get' + C.name.replace('Array', ''), m = a.normalized ? MAX[a.componentType] : 1;
    for (let e = 0; e < a.count; e++) for (let c = 0; c < k; c++) out[e * k + c] = Math.max(-1e9, dv[get](e * st + c * C.BYTES_PER_ELEMENT, true) / m); return out; };
  const p = j.meshes[0].primitives[0]; return { at: Object.fromEntries(Object.entries(p.attributes).map(([k, i]) => [k, acc(i)])), index: acc(p.indices) };
}
const put = (f, data) => { const to = path.join(OUT, f); fs.mkdirSync(path.dirname(to), { recursive: true }); fs.writeFileSync(to, data); };
/** arrays: { name: [numbers, 'f' or 'i'] } */
function mesh(f, arrays) {
  const head = {}, parts = []; let at = 0;
  for (const [name, [a, kind]] of Object.entries(arrays)) { const t = kind === 'f' ? Float32Array.from(a) : Int32Array.from(a); head[name] = [at, t.length, kind]; parts.push(Buffer.from(t.buffer)); at += t.byteLength; }
  let js = Buffer.from(JSON.stringify(head)); js = Buffer.concat([js, Buffer.alloc((4 - js.length % 4) % 4, 32)]); const len = Buffer.alloc(4); len.writeUInt32LE(js.length);
  put(f, Buffer.concat([len, js, ...parts]));
}
/** A resource id as Godot writes it: base 34, a to y then 0 to 8. */
const uid = (n) => { let s = ''; do { const c = Number(n % 34n); s = (c < 25 ? String.fromCharCode(97 + c) : String(c - 25)) + s; n /= 34n; } while (n > 0n); return s; };
const IMPORT = (f) => { const id = crypto.createHash('md5').update(f).digest('hex'), res = `res://data/people/${f}`, to = `res://.godot/imported/${path.basename(f)}-${crypto.createHash('md5').update(res).digest('hex')}`;
  return `[remap]\n\nimporter="texture"\ntype="CompressedTexture2D"\nuid="uid://${uid(BigInt('0x' + id.slice(0, 15)))}"\npath.s3tc="${to}.s3tc.ctex"\npath.etc2="${to}.etc2.ctex"\nmetadata={\n"imported_formats": ["s3tc_bptc", "etc2_astc"],\n"vram_texture": true\n}\n\n[deps]\n\nsource_file="${res}"\ndest_files=["${to}.s3tc.ctex", "${to}.etc2.ctex"]\n\n[params]\n\ncompress/mode=2\ncompress/high_quality=false\ncompress/high_quality_mode=0\ncompress/lossy_quality=0.7\ncompress/uastc_level=0\ncompress/rdo_quality_loss=0.0\ncompress/hdr_compression=1\ncompress/normal_map=0\ncompress/channel_pack=0\nmipmaps/generate=true\nmipmaps/limit=-1\nmipmaps/preserve_alpha_test_coverage=${/hair|eyebrows/.test(f)}\nmipmaps/alpha_test_threshold=0.5\nroughness/mode=0\nroughness/src_normal=""\nprocess/channel_remap/red=0\nprocess/channel_remap/green=1\nprocess/channel_remap/blue=2\nprocess/channel_remap/alpha=3\nprocess/fix_alpha_border=true\nprocess/premult_alpha=false\nprocess/normal_map_invert_y=false\nprocess/hdr_as_srgb=false\nprocess/hdr_clamp_exposure=false\nprocess/size_limit=0\ndetect_3d/compress_to=0\n`; };
const picture = (from, to = from) => { put(to, fs.readFileSync(path.join(SRC, from))); put(to + '.import', IMPORT(to)); };

if (!check) fs.rmSync(OUT, { recursive: true, force: true });
const man = JSON.parse(fs.readFileSync(path.join(SRC, 'manifest.json'))), sh = man.shapes, V = man.vertexCount;

// shapes: the web game's file has each array as differences, low bytes then high bytes; here they are the numbers themselves
const raw = read(sh.file), chunks = []; let at = 0;
const plane16 = (o, n) => { const b = Buffer.alloc(n * 2); let acc = 0; for (let i = 0; i < n; i++) { acc = (acc + (raw[o + i] | raw[o + n + i] << 8)) & 0xffff; b.writeUInt16LE(acc, i * 2); } return b; };
const plane8 = (o, n) => { const b = Buffer.alloc(n); let acc = 0; for (let i = 0; i < n; i++) { acc = (acc + raw[o + i]) & 0xff; b[i] = acc; } return b; };
const add = (b) => { const o = at; chunks.push(b); at += b.length; return o; };
const base = { offset: add(Buffer.concat([0, 1, 2].map((k) => plane16(sh.baseOffset + k * V * 2, V)))), min: sh.baseMin, scale: sh.baseScale };
const morphs = sh.morphs.map((m) => { const wide = m.bits !== 8, parts = [plane16(m.offset, m.count)]; let o = m.offset + m.count * 2; for (let k = 0; k < 3; k++) { parts.push(wide ? plane16(o, m.count) : plane8(o, m.count)); o += m.count * (wide ? 2 : 1); } return { name: m.name, offset: add(Buffer.concat(parts)), count: m.count, scale: m.scale, bits: wide ? 16 : 8 }; });
put('shapes.bin', Buffer.concat(chunks));

{ const b = glb(man.body.file); mesh('body.bin', { uv: [b.at.TEXCOORD_0, 'f'], joints: [b.at.JOINTS_0, 'i'], weights: [b.at.WEIGHTS_0, 'f'], mh: [b.at._MH, 'i'], index: [b.index, 'i'] }); }
const proxies = [], done = new Set();
for (const p of man.proxies) {
  const file = p.file.replace(/\.json$/, '.bin');
  if (!done.has(file)) { done.add(file); const m = glb(p.file); mesh(file, { uv: [m.at.TEXCOORD_0, 'f'], joints: [m.at._JOINTS, 'i'], weights: [m.at._WEIGHTS, 'f'], refs: [m.at._REFS, 'i'], refw: [m.at._REFW, 'f'], offs: [m.at._OFFS, 'f'], index: [m.index, 'i'] }); }
  const q = { id: p.id, kind: p.kind, file, scale: p.scale }; for (const k of ['deleteVerts', 'rings', 'cloth']) if (p[k]) q[k] = p[k];
  if (p.kind !== 'clothes' || p.id.startsWith('shoes')) { q.texture = p.texture; if (!done.has(p.texture)) { done.add(p.texture); picture(p.texture); } }
  proxies.push(q);
}
for (const s of man.skins) picture(`skins/${s.id}_1k.webp`, `skins/${s.id}.webp`);
for (const e of man.eyes) picture(`eyes/${e}.webp`);
picture('masks/skin.webp'); picture('masks/shoes07.webp');
put('people.json', JSON.stringify({ from: 'site/people/data, by tools/people/to-native.mjs', vertexCount: V, bodyVerts: man.bodyVertexRange[1] + 1, groundVerts: man.groundVerts, bones: man.bones.map((b) => ({ ...b, name: b.name.replace(/^mixamorig:?/, '') })), base, morphs, proxies,
  skins: man.skins.map((s) => s.id), eyes: man.eyes, expressions: man.expressions, sliders: DETAIL_SLIDERS.map((s) => ({ id: s.id, neg: s.neg, pos: s.pos })), tones: HUMAN_SKIN_TONES.map((t) => ({ id: t.id, base: t.base, tint: t.tint })) }));

const list = (d, at = '') => fs.readdirSync(path.join(d, at), { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? list(d, path.join(at, e.name)) : [path.join(at, e.name)])).sort();
if (check) {
  const a = list(OUT), b = fs.existsSync(DEST) ? list(DEST) : [], bad = a.filter((f) => !b.includes(f) || !fs.readFileSync(path.join(OUT, f)).equals(fs.readFileSync(path.join(DEST, f)))).concat(b.filter((f) => !a.includes(f)));
  fs.rmSync(OUT, { recursive: true, force: true });
  if (bad.length) { console.log(`native/data/people is out of date (${bad.slice(0, 5).join(', ')}${bad.length > 5 ? ', ...' : ''}): run node tools/people/to-native.mjs`); process.exit(1); }
  console.log(`native/data/people matches site/people/data (${a.length} files)`);
} else console.log(`${list(OUT).length} files, ${(list(OUT).reduce((s, f) => s + fs.statSync(path.join(OUT, f)).size, 0) / 1e6).toFixed(1)} MB`);
