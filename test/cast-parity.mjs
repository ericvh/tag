// Cast codes, cleaning and the strangers' looks: the web game's and the native one's, compared.
//   node test/cast-parity.mjs /path/to/godot
import fs from 'node:fs'; import { execFileSync } from 'node:child_process';
import { TEAMS } from '../site/teams.js';
import { lookFor, cleanCast, cleanLook, encodeCast, decodeCast, HAIR, OUTFITS, LEGS, BEARDS, CREATURES, EMBLEMS } from '../site/cast.js';
import os from 'node:os';
import path from 'node:path';
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'vt-')), tmp = f => path.join(dir, f); process.on('exit', () => fs.rmSync(dir, { recursive: true, force: true }));
const godot = process.argv[2]; if (!godot) { console.error('give the path to the Godot binary'); process.exit(2); }
let s = 7; const r = n => { s = (Math.imul(s, 1103515245) + 12345) >>> 0; return (s >>> 8) % n; }, one = l => l[r(l.length)], id = l => one(l)[0];
const png = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';
const odd = [undefined, null, '', 'x', 0, -3, 7.6, 1e9, true, false, [], {}, '12', '<b>~ hi  there ', 'Björn “the” ✦\n\tNight'];
const fine = () => ({ age: one([12, 40.5, 99, '30']), muscle: r(120), waist: -r(130) - 0.5, bust: one(odd), length: 40 + r(140), hairColor: one(['#a1B2c3', '#12345', 'red', '#12345g']), lip: '#000000', tone: one(['young_light-2', 'a b', 'x'.repeat(61), '']), eyes: one(odd), hair: 'long01', other: 5, face: one([undefined, [], 'x', {}, { jaw: 12.5, eyeSize: -300, Bad: 1, x: 1, a1: 2, toString: 3, valueOf: 4, nose: '5', ['q'.repeat(24)]: 6, ['q'.repeat(25)]: 7 }, Object.fromEntries(Array.from({ length: 70 }, (_, i) => ['k' + String.fromCharCode(97 + i % 26, 97 + (i / 26 | 0)), i]))]) });
const good = () => ({ ...(r(2) ? { fine: one([fine(), fine(), {}, null, 'x', [1]]) } : {}), face: one([undefined, 0, r(1000), 999, 1000, -1, 4.5, '7', null]), sex: one(['f', 'm']), height: 130 + r(90), weight: 30 + r(120), skin: r(10), hair: id(HAIR), hairColor: r(13), outfit: id(OUTFITS), legs: id(LEGS), glasses: !r(2), beard: id(BEARDS), cape: !r(3), mask: !r(3), streamers: !r(3), shield: one(['', 'NO', ' a very long word ']), creature: id(CREATURES), fur: r(11), logo: { kind: one(['none', 'emblem', 'text', 'image']), emblem: id(EMBLEMS), text: one(['', 'NIGHT ✦ SHIFT', 'x'.repeat(40)]), img: one(['', png, 'javascript:1']) } });
const spoil = o => { for (const k of Object.keys(o)) if (!r(4)) o[k] = one(odd); return o; };
const person = i => ({ name: one(['Ann', 'Björn', 'P' + i, '  <b>Vlad~the~Very~Long~Named~One', '']), group: one(['', '', 'Team  Fiasco', 'G' + r(12), 'a~b<c>']), me: !r(3), look: r(2) ? good() : spoil(good()), prompt: one(['', 'Dry. Says "chief" a lot — and “quotes”.', 'p'.repeat(1500)]), lines: { tagged: ['Shh.', '', 'a<b>c'], gotWeapon: one(odd), call: ['Nope'], staked: ['  x ', 'y'.repeat(120), 'z', 'four'], bogus: ['x'] } });
const raw = [TEAMS[0].members.map(m => ({ ...m, group: TEAMS[0].name }))]; for (let i = 0; i < 120; i++) raw.push(Array.from({ length: 1 + r(30) }, (_, k) => person(k)));
const plain = list => list.map(({ id, ...c }) => c), sort = v => (Array.isArray(v) ? v.map(sort) : v && typeof v === 'object' ? Object.fromEntries(Object.keys(v).sort().map(k => [k, sort(v[k])])) : v);
const b64 = v => 'VTC1~' + Buffer.from(JSON.stringify(v)).toString('base64url');
const codes = raw.map(b64), bad = ['', 'VT2~abc', 'VTC1~!!!', 'VTC1~abcde', b64({ a: 1 }), 'VTC1~' + Buffer.from('[1,').toString('base64url')];
fs.writeFileSync(tmp('vt-cast-in.json'), JSON.stringify({ codes, bad }));
execFileSync(godot, ['--headless', '--xr-mode', 'off', '--path', 'native', '--script', 'tests/cast_dump.gd', '--', tmp('vt-cast-in.json'), tmp('vt-cast-out.json')], { stdio: ['ignore', 'ignore', 'inherit'], timeout: 60000 });
const got = JSON.parse(fs.readFileSync(tmp('vt-cast-out.json'), 'utf8')); let fail = 0;
const same = (a, b, what) => { const x = JSON.stringify(sort(a)), y = JSON.stringify(sort(b)); if (x !== y && fail++ < 6) { let i = 0; while (x[i] === y[i]) i++; console.log(`${what}\n  web:    …${x.slice(Math.max(0, i - 60), i + 60)}\n  native: …${y.slice(Math.max(0, i - 60), i + 60)}`); } };
codes.forEach((c, i) => { const web = decodeCast(c); same(plain(web), plain(got.casts[i]), 'cast ' + i); same(plain(web), plain(decodeCast(got.codes[i])), 'native code read by the web game ' + i); });
bad.forEach((c, i) => { let m = 'accepted'; try { decodeCast(c); } catch (e) { m = e.message; } same(m, got.bad[i], 'bad code ' + i); });
for (let n = 0; n <= 99; n++) same(lookFor(n), got.strangers[n], 'stranger ' + n);
console.log(`${codes.length} casts both ways, ${bad.length} bad codes, 100 strangers: ${fail ? fail + ' differ' : 'all the same'}`); process.exit(fail ? 1 : 0);
