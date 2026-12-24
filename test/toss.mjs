import { PRESETS } from '../site/fields.js';
import { compileField, createGame, stepGame, botCounts, generatePlayable, surfH } from '../site/sim.js';
let tosses = 0, offWood = 0, near = 0, minD = 99, maxD = 0;
for (let s = 0; s < 30; s++) {
  const F = compileField(s % 5 === 4 ? generatePlayable(s * 13) : PRESETS[s % 4].make());
  const g = createGame(F, { players: 9, botsOnly: true, sunrise: 120 }, 300 + s); let tick = 0; const flying = new Map();
  while (g.phase !== 'over' && g.t < 400) {
    stepGame(g, 1 / 30, null); if (++tick % 60 === 0) botCounts(g);
    for (const e of g.events) { if (e.type === 'toss') { const a = g.agents[e.a]; flying.set(e.w, [a.x, a.z]); } if (e.type === 'land' && flying.has(e.w)) { const w = g.weapons[e.w], from = flying.get(e.w); flying.delete(e.w); tosses++; surfH(F, w.x, w.z); if (!F.sWood) offWood++; const d = Math.hypot(w.x - from[0], w.z - from[1]); if (d < 3) near++; minD = Math.min(minD, d); maxD = Math.max(maxD, d); } }
    g.events.length = 0;
  }
}
console.log(`thrown after use: ${tosses}, landed off wood: ${offWood}, landed within 3 m: ${near}, distance ${minD.toFixed(1)} to ${maxD.toFixed(1)} m`);
