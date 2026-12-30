// Prints a trace of a computer-players-only game, for comparing the native (Godot) port of the
// rules engine against this one: node test/trace.mjs <field index> <seed> <players> <steps>
import fs from 'node:fs';
import { decodeField, mulberry } from '../site/fields.js';
import { compileField, createGame, stepGame, botCounts } from '../site/sim.js';
const [fi, seed, players, steps, pseed, gseed] = process.argv.slice(2).map(Number);   // with a fifth number, agent 0 is a player fed made-up input; with a sixth, agent 1 is a guest who reports made-up positions, as in a room
const data = JSON.parse(fs.readFileSync('native/data/fields.json', 'utf8')), all = data.presets.concat(data.random);
const F = compileField(decodeField(all[fi].code));
const g = createGame(F, { players, botsOnly: !pseed, humans: gseed ? 2 : 1, startAs: pseed % 2 ? 'vampire' : 'human', skill: 'normal', conceal: true, sunrise: 120, dark: 'dark', hightower: fi % 2 ? 'npc' : 'off' }, seed);
const out = [`nodes ${F.nodes.length} entries ${F.entries.length} head ${g.head} nums ${g.agents.map(a => a.num).join(',')}`];
const f3 = v => (Math.round(v * 1000) / 1000).toFixed(3).replace('-0.000', '0.000');
const pr = mulberry(pseed || 1); let yaw = 0, mag = 0, run = false, sneak = false;
const gr = mulberry(gseed || 1);
for (let i = 1; i <= steps && g.phase !== 'over'; i++) {
  let inp = null;
  if (pseed) {
    if (i % 20 === 1) { yaw = pr() * 6.283; mag = pr() < 0.8 ? 3.2 : 0; run = pr() < 0.3; sneak = pr() < 0.15; }
    const r = [pr(), pr(), pr(), pr(), pr(), pr(), pr(), pr(), pr()];
    inp = { yaw, wx: Math.sin(yaw) * mag, wz: Math.cos(yaw) * mag, run, sneak, ready: true, anyHand: true, jump: r[0] < 0.03, lower: r[1] < 0.01, use: r[2] < 0.05, grab: r[3] < 0.03 ? 0 : null,
      invoke: r[4] < 0.005, count: r[5] < 0.002, snatch: r[6] < 0.01, mes: r[7] < 0.01, bat: r[8] < 0.005 ? yaw : null };
  }
  if (gseed) {
    const r = Array.from({ length: 12 }, () => gr()), a = g.agents[1], cling = r[6] < 0.05;
    const pos = { x: a.x + (r[0] - 0.5) * 0.4, y: Math.max(0, a.y + (r[1] < 0.1 ? (r[2] - 0.5) * 1.5 : 0)), z: a.z + (r[3] - 0.5) * 0.4 };
    inp = { byId: { 0: inp || {}, 1: { pos, tp: r[4] < 0.05 ? a.tp + 1 : a.tp, yaw: r[5] * 6.283, layer: r[7] < 0.5 ? undefined : ((r[7] - 0.5) * 8 | 0) - 1, post: r[8] * 3 | 0, moving: r[9] < 0.7, running: r[9] < 0.2, sneakNow: r[9] > 0.9, onBars: r[6] > 0.95, clingLip: cling ? 1.5 : null, clingD: cling ? r[2] * 4 | 0 : 0,
      ready: true, use: r[10] < 0.1, count: r[10] > 0.999, snatch: r[11] < 0.01, mes: r[11] > 0.99, grab: r[11] > 0.5 && r[11] < 0.55 ? 0 : null, anyHand: true, invoke: r[10] > 0.9 && r[10] < 0.92 } } };
  }
  stepGame(g, 1 / 60, inp);
  if (i % 120 === 0) botCounts(g);
  for (const e of g.events) out.push(`${i} ev ${e.type} ${e.a ?? ''} ${e.b ?? e.by ?? e.kind ?? e.n ?? ''}`.trimEnd());
  g.events.length = 0;
  if (i % 30 === 0) out.push(`${i} ${g.phase} ` + g.agents.map(a => `${a.role[0]}${a.post}${a.layer}${a.cling ? 'C' : ''}${a.climb ? 'M' : ''}${a.onBars ? 'B' : ''}${a.stun > 0 ? 'S' : ''} ${f3(a.stam)} ${f3(a.x)} ${f3(a.y)} ${f3(a.z)}`).join(' | '));
}
out.push(`end ${g.phase} ${g.over ? g.over.result : '-'} t ${f3(g.t)}`);
console.log(out.join('\n'));
