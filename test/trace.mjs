// Prints a trace of a computer-players-only game, for comparing the native (Godot) port of the
// rules engine against this one: node test/trace.mjs <field index> <seed> <players> <steps>
import fs from 'node:fs';
import { decodeField, mulberry } from '../site/fields.js';
import { compileField, createGame, stepGame, botCounts } from '../site/sim.js';
const [fi, seed, players, steps, pseed] = process.argv.slice(2).map(Number);   // with a fifth number, agent 0 is a player fed made-up input
const data = JSON.parse(fs.readFileSync('native/data/fields.json', 'utf8')), all = data.presets.concat(data.random);
const F = compileField(decodeField(all[fi].code));
const g = createGame(F, { players, botsOnly: !pseed, humans: 1, startAs: pseed % 2 ? 'vampire' : 'human', skill: 'normal', conceal: true, sunrise: 120, dark: 'dark', hightower: fi % 2 ? 'npc' : 'off' }, seed);
const out = [`nodes ${F.nodes.length} entries ${F.entries.length} head ${g.head} nums ${g.agents.map(a => a.num).join(',')}`];
const f3 = v => (Math.round(v * 1000) / 1000).toFixed(3).replace('-0.000', '0.000');
const pr = mulberry(pseed || 1); let yaw = 0, mag = 0, run = false, sneak = false;
for (let i = 1; i <= steps && g.phase !== 'over'; i++) {
  let inp = null;
  if (pseed) {
    if (i % 20 === 1) { yaw = pr() * 6.283; mag = pr() < 0.8 ? 3.2 : 0; run = pr() < 0.3; sneak = pr() < 0.15; }
    const r = [pr(), pr(), pr(), pr(), pr(), pr(), pr(), pr(), pr()];
    inp = { yaw, wx: Math.sin(yaw) * mag, wz: Math.cos(yaw) * mag, run, sneak, ready: true, anyHand: true, jump: r[0] < 0.03, lower: r[1] < 0.01, use: r[2] < 0.05, grab: r[3] < 0.03 ? 0 : null,
      invoke: r[4] < 0.005, count: r[5] < 0.002, snatch: r[6] < 0.01, mes: r[7] < 0.01, bat: r[8] < 0.005 ? yaw : null };
  }
  stepGame(g, 1 / 60, inp);
  if (i % 120 === 0) botCounts(g);
  for (const e of g.events) out.push(`${i} ev ${e.type} ${e.a ?? ''} ${e.b ?? e.by ?? e.kind ?? e.n ?? ''}`.trimEnd());
  g.events.length = 0;
  if (i % 30 === 0) out.push(`${i} ${g.phase} ` + g.agents.map(a => `${a.role[0]}${a.post}${a.layer}${a.cling ? 'C' : ''}${a.climb ? 'M' : ''}${a.onBars ? 'B' : ''}${a.stun > 0 ? 'S' : ''} ${f3(a.stam)} ${f3(a.x)} ${f3(a.y)} ${f3(a.z)}`).join(' | '));
}
out.push(`end ${g.phase} ${g.over ? g.over.result : '-'} t ${f3(g.t)}`);
console.log(out.join('\n'));
