// Writes the data the native (Godot) game reads, from the web game's own modules, so that fields,
// the cast and the lines have one source: run `node test/export-native.mjs` after changing them.
import fs from 'node:fs';
import { PRESETS, encodeField } from '../site/fields.js';
import { generatePlayable } from '../site/sim.js';
import { TEAMS } from '../site/teams.js';
import { LINES, cleanLook, lookFor, SKIN, HAIRCOL, FUR } from '../site/cast.js';
const presets = PRESETS.map(p => ({ id: p.id, name: p.name, code: encodeField(p.make()) }));
const random = []; for (let s = 1; random.length < 40; s++) { const f = generatePlayable(1000 + s * 104729); random.push({ name: f.name, code: encodeField(f) }); }
fs.mkdirSync('native/data', { recursive: true });
fs.writeFileSync('native/data/fields.json', JSON.stringify({ presets, random }));
const strangers = []; for (let n = 0; n <= 99; n++) strangers.push(lookFor(n));
fs.writeFileSync('native/data/cast.json', JSON.stringify({
  teams: TEAMS.map(t => ({ name: t.name, members: t.members.map(m => ({ id: m.id, name: m.name, look: cleanLook(m.look), prompt: m.prompt, lines: m.lines })) })),
  lines: LINES, strangers, skin: SKIN, hairColors: HAIRCOL, fur: FUR,
}, null, 1));
console.log(`fields: ${presets.length} presets, ${random.length} random; cast: ${TEAMS.map(t => t.name + ' ' + t.members.length).join(', ')}`);
