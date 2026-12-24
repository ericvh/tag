// whole games with nothing but computer players, watching how they use the catacombs, bars and nets
import { PRESETS, T } from '../site/fields.js';
import { compileField, createGame, stepGame, botCounts, generatePlayable, surfH, POST_H } from '../site/sim.js';
const G = +process.argv[2] || 8;
const fields = PRESETS.map(p => p.make()).concat([generatePlayable(11), generatePlayable(222), generatePlayable(3333), generatePlayable(44444)]);
let bad = 0;
for (const f of fields) {
  const F = compileField(f);
  const r = { humans: 0, vampires: 0, sunrise: 0, timeout: 0 };
  let agentTicks = 0, under = 0, bars = 0, net = 0, tooTall = 0, nan = 0, stuns = 0, tot = 0, tagsUnder = 0, idleMax = 0, climbs = 0, belly = 0;
  for (let s = 0; s < G; s++) {
    const g = createGame(F, { players: 10, skill: 'normal', conceal: true, sunrise: 180, botsOnly: true, hightower: false }, 500 + s * 31);
    const last = g.agents.map(a => ({ x: a.x, z: a.z, t: 0 }));
    let tick = 0;
    while (g.phase !== 'over' && g.t < 900) {
      stepGame(g, 1 / 30, null); tick++;
      if (tick % 60 === 0) botCounts(g);
      for (const e of g.events) { if (e.type === 'stun') stuns++; if (e.type === 'howl') { const v = g.agents[e.by ?? e.id ?? 0]; if (v && v.layer >= 0) tagsUnder++; } }
      g.events.length = 0;
      if (g.phase !== 'play') continue;
      for (const a of g.agents) {
        if (!Number.isFinite(a.x + a.y + a.z)) nan++;
        if (a.ghost || a.bat) continue;
        agentTicks++;
        if (a.climb) { climbs++; continue; }
        if (a.layer >= 0) { under++; if (a.post === 2) belly++; if (a.room < POST_H[a.post] - 0.01) tooTall++; }
        if (a.onBars) bars++;
        const c = F.sCell; surfH(F, a.x, a.z, a.y); if (F.sCell >= 0 && F.t[F.sCell] === T.NET && a.grounded) net++;
        const L = last[a.id];
        if (Math.hypot(a.x - L.x, a.z - L.z) > 1.5) { L.x = a.x; L.z = a.z; L.t = g.t; } else if (a.moving) idleMax = Math.max(idleMax, g.t - L.t);
      }
    }
    if (g.phase !== 'over') r.timeout++; else { const w = g.over?.result || '?'; r[w] = (r[w] || 0) + 1; }
    tot += g.t;
  }
  const pc = v => (100 * v / Math.max(1, agentTicks)).toFixed(1) + '%';
  if (r.timeout || nan || tooTall) bad++;
  console.log(`${f.name.padEnd(22)} ${JSON.stringify(r)} avg ${(tot / G).toFixed(0)} s | in catacombs ${pc(under)} (belly ${pc(belly)}) ladders ${pc(climbs)} bars ${pc(bars)} nets ${pc(net)} | stuns ${stuns} tooTall ${tooTall} nan ${nan} longest walk-on-the-spot ${idleMax.toFixed(0)} s`);
}
console.log(bad ? 'PROBLEMS' : 'ok');
