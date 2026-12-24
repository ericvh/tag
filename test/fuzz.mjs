// A random "player" mashing every control, to shake out crashes in the player code paths.
import { PRESETS, mulberry } from '../site/fields.js';
import { compileField, createGame, stepGame, botCounts, generatePlayable } from '../site/sim.js';
let games = 0, over = 0, nan = 0; const seen = {}; const roles = {};
for (let s = 0; s < 40; s++) {
  const f = s % 5 === 4 ? generatePlayable(s * 31) : PRESETS[s % 4].make();
  const F = compileField(f);
  const rnd = mulberry(s * 977 + 5);
  const g = createGame(F, { players: 5 + (s % 10), skill: ['easy', 'normal', 'hard'][s % 3], conceal: s % 2 === 0, sunrise: 60, startAs: ['deal', 'human', 'vampire'][s % 3], hightower: s % 4 === 0 }, 4000 + s);
  const me = g.agents[0]; let yaw = 0, wx = 0, wz = 0, tick = 0;
  while (g.phase !== 'over' && g.t < 400) {
    if (tick % 20 === 0) {
      // head for the nearest other player half the time, wander otherwise
      let best = null, bd = 1e9; for (const a of g.agents) { if (a === me || a.ghost) continue; const d = Math.hypot(a.x - me.x, a.z - me.z); if (d < bd) { bd = d; best = a; } }
      yaw = best && rnd() < 0.6 ? Math.atan2(best.x - me.x, best.z - me.z) : rnd() * 6.283;
      const sp = rnd() < 0.8 ? 3.5 : 0; wx = Math.sin(yaw) * sp; wz = Math.cos(yaw) * sp;
    }
    const r = rnd();
    const inp = { ready: true, invoke: r > 0.95, yaw, wx, wz, jump: r < 0.02, use: r > 0.9, grab: r > 0.8 && r < 0.84 ? 0 : null, anyHand: true, snatch: r > 0.6 && r < 0.62, mes: r > 0.5 && r < 0.52, count: r > 0.4 && r < 0.402, bat: r > 0.3 && r < 0.31 ? yaw : null, shield: r > 0.2 && r < 0.25,
      hands: [{ x: me.x + Math.sin(yaw) * 0.5, y: me.y + 1.4, z: me.z + Math.cos(yaw) * 0.5 }], tips: [{ x: me.x + Math.sin(yaw) * 0.9, y: me.y + 1.2, z: me.z + Math.cos(yaw) * 0.9 }], rdx: (rnd() - 0.5) * 0.01, rdz: (rnd() - 0.5) * 0.01 };
    stepGame(g, 1 / 60, inp); tick++;
    if (tick % 120 === 0) botCounts(g);
    for (const e of g.events) seen[e.type] = (seen[e.type] || 0) + 1;
    g.events.length = 0;
    for (const a of g.agents) if (!Number.isFinite(a.x + a.y + a.z + a.yaw)) nan++;
  }
  games++; if (g.over) over++; roles[me.role] = (roles[me.role] || 0) + 1;
}
console.log(`games=${games} finished=${over} nan=${nan}`); console.log('player ended as', JSON.stringify(roles)); console.log('events', JSON.stringify(seen));
