import { PRESETS } from '../site/fields.js';
import { compileField, createGame, stepGame, generatePlayable } from '../site/sim.js';
let made = 0, up = 0, hit = 0, miss = 0, games = 0, late = 0; const callAt = [];
for (let s = 0; s < 60; s++) {
  const F = compileField(s % 5 === 4 ? generatePlayable(s) : PRESETS[s % 4].make());
  const g = createGame(F, { players: 8, skill: 'normal', conceal: true, sunrise: 120, hightower: 'npc', startAs: 'human' }, 900 + s);
  games++; if (g.tower) made++;
  let ev = [], posedAtCall = false, fell = 0;
  while (g.phase !== 'play' && g.t < 30) { if (g.tower) posedAtCall = g.tower.a.pose && g.tower.b.pose; stepGame(g, 1 / 60, { ready: g.t > 3.6 }); ev.push(...g.events); g.events.length = 0; for (const a of g.agents) if (!a.onWood && a.grounded) fell++; }
  callAt.push(+g.t.toFixed(1));
  const h = ev.find(e => e.type === 'hightower');
  if (h) { up++; if (h.hit) { hit++; if (g.agents.filter(a => a.role === 'vampire').length !== 2) console.log('BAD: hit but not two vampires', s); } else miss++; } else if (g.tower) late++;
  if (!ev.some(e => e.type === 'towercall') && g.tower) console.log('BAD: no call', s);
  if (g.tower && h) { const d = Math.hypot(g.tower.a.x - g.tower.b.x, g.tower.a.z - g.tower.b.z); if (Math.abs(d - 0.6) > 0.25) console.log('BAD spacing', s, d.toFixed(2)); }
}
console.log(`games=${games} towerPlanned=${made} archUpAtCall=${up} (vampire pair ${hit}, nothing ${miss}) didNotMakeIt=${late}`);
console.log('call came at', callAt.sort((a, b) => a - b).join(' '));
