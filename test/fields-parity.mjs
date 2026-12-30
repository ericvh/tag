// Field codes, the designer's checks and the random generator: the web game's and the native one's,
// compared line by line.   node test/fields-parity.mjs /path/to/godot
import fs from 'node:fs'; import { execFileSync } from 'node:child_process';
import { PRESETS, encodeField, decodeField, generateField, blankField, setCell, setUnder } from '../site/fields.js';
import { compileField, fieldProblems, generatePlayable } from '../site/sim.js';
import os from 'node:os';
import path from 'node:path';
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'vt-')), tmp = f => path.join(dir, f); process.on('exit', () => fs.rmSync(dir, { recursive: true, force: true }));
const godot = process.argv[2]; if (!godot) { console.error('give the path to the Godot binary'); process.exit(2); }
const codes = PRESETS.map(p => encodeField(p.make()));
let s = 99; const r = n => { s = (Math.imul(s, 1103515245) + 12345) >>> 0; return (s >>> 8) % n; };
// scribbles: pieces put down anywhere, the way nobody would build but anybody could draw
for (let i = 0; i < 60; i++) { const f = blankField('Scribble ' + i); for (let k = 0, n = 1 + r(420); k < n; k++) { const x = r(22), z = r(22); setCell(f, x, z, r(14), 1 + r(7), r(4)); if (r(3) === 0) setUnder(f, x, z, r(8)); } codes.push(encodeField(f)); }
codes.push(encodeField(blankField('Empty')), 'VT1~Old one~22x22~_3g1p1p_aa1p', 'VT2~~22x22~_dg', 'VT2~x~9x9~_00', 'hello', 'VT2~x~22x22~1h$$');
const out = [], GEN = 300, PLAY = 40;
for (const code of codes) {
  let f; try { f = decodeField(code); } catch (e) { out.push('bad ' + e.message); continue; }
  const F = compileField(f), q = F.stats; out.push(encodeField(f), [q.wood, q.groups, q.mainSize, q.crypt, q.sealed, q.spawn, q.pockets, q.entries, q.groundSlides].join(' '));
  for (const p of fieldProblems(F, 14)) out.push((p.fatal ? 'fatal ' : 'note ') + p.text);
}
for (let i = 0; i < GEN; i++) out.push(encodeField(generateField(i * 7368787 + 5)));
for (let i = 0; i < PLAY; i++) out.push(encodeField(generatePlayable(i * 49979687 + 9)));
fs.writeFileSync(tmp('vt-codes.txt'), codes.join('\n'));
console.log(execFileSync(godot, ['--headless', '--xr-mode', 'off', '--path', 'native', '--script', 'tests/fields_dump.gd', '--', tmp('vt-codes.txt'), String(GEN), String(PLAY), tmp('vt-fields.txt')], { encoding: 'utf8', timeout: 60000 }).split('\n').filter(l => /random playable|ERROR/.test(l)).join('\n'));
const got = fs.readFileSync(tmp('vt-fields.txt'), 'utf8').trimEnd().split('\n');
let bad = 0; for (let i = 0; i < Math.max(out.length, got.length); i++) if (out[i] !== got[i] && bad++ < 5) console.log(`line ${i}\n  web:    ${out[i]}\n  native: ${got[i]}`);
console.log(`${codes.length} codes, ${GEN} random fields, ${PLAY} playable ones: ${bad ? bad + ' lines differ' : 'all the same'}`); process.exit(bad ? 1 : 0);
