import { PRESETS, blankField, setCell, T } from '../site/fields.js';
import { compileField, createGame, stepGame, botCounts, fieldProblems, surfH, moveAgent } from '../site/sim.js';
const ok = (name, cond, extra = '') => console.log((cond ? 'PASS ' : 'FAIL ') + name + (extra ? '  ' + extra : ''));
const F = compileField(PRESETS[0].make());
const mk = (opts = {}, seed = 5) => { const g = createGame(F, Object.assign({ players: 8, skill: 'normal', conceal: true, sunrise: 120, startAs: 'human' }, opts), seed); while (g.phase !== 'play') stepGame(g, 1 / 60, { ready: true }); g.events.length = 0; return g; };
const run = (g, secs, inp) => { const evs = []; for (let i = 0; i < secs * 60; i++) { stepGame(g, 1 / 60, typeof inp === 'function' ? inp(i) : inp); evs.push(...g.events); g.events.length = 0; if (g.phase === 'over') break; } return evs; };
const freeze = g => { for (const a of g.agents) if (!a.isPlayer) { a.stun = 99; } for (const w of g.weapons) { if (w.holder) w.holder.held = []; w.holder = null; w.fly = null; } };
const put = (a, b, d, face = true) => { b.x = a.x + Math.sin(a.yaw) * d; b.z = a.z + Math.cos(a.yaw) * d; b.y = a.y; if (face) b.yaw = a.yaw + Math.PI; };

{ // ghost: stake a human
  const g = mk(); const me = g.agents[0]; freeze(g); const w = g.weapons.find(w => w.kind === 'stake'); w.holder = me; me.held.push(w);
  const h = g.agents.find(a => a !== me && a.role === 'human'); me.yaw = 0; put(me, h, 1.0);
  const evs = run(g, 0.1, i => ({ yaw: 0, use: i === 0 }));
  ok('staking a human makes a ghost', h.ghost && evs.some(e => e.type === 'ghosted') && !me.held.length);
}
{ // stake a vampire from the front, and the side does not count
  const g = mk(); const me = g.agents[0]; freeze(g); const v = g.agents[g.head]; const w = g.weapons.find(w => w.kind === 'stake'); w.holder = me; me.held.push(w);
  me.yaw = 0; put(me, v, 1.0); v.yaw = me.yaw + Math.PI / 2;
  let evs = run(g, 0.1, i => ({ yaw: 0, use: i === 0 }));
  ok('side of the torso does not count', v.role === 'vampire' && evs.some(e => e.type === 'side'));
  v.yaw = me.yaw + Math.PI; evs = run(g, 0.1, i => ({ yaw: 0, use: i === 0 }));
  ok('front stake turns vampire human', v.role === 'human' && v.grace > 9 && evs.some(e => e.type === 'thanks') && me.stakes === 1);
}
{ // two-weapon rule + stake guard
  const g = mk({ startAs: 'vampire' }); const me = g.agents[0]; freeze(g); const h = g.agents[1];
  const st = g.weapons.find(w => w.kind === 'stake'), cr = g.weapons.find(w => w.kind === 'cross'); st.holder = h; h.held.push(st);
  me.yaw = 0; put(me, h, 0.9);
  let evs = run(g, 0.1, i => ({ yaw: 0, use: i === 0 }));
  ok('cannot reach round a stake held at you', h.role === 'human' && evs.some(e => e.type === 'blocked'));
  cr.holder = h; h.held.push(cr);
  evs = run(g, 0.1, i => ({ yaw: 0, use: i === 0 }));
  ok('two weapons: neither works, tag lands', h.role === 'vampire' && evs.some(e => e.type === 'howl') && !h.held.length && h.powers.bat);
}
{ // snatch goes past a stake; tag from behind works
  const g = mk({ startAs: 'vampire' }); const me = g.agents[0]; freeze(g); const h = g.agents[1], h2 = g.agents[2];
  const st = g.weapons.find(w => w.kind === 'stake'); st.holder = h; h.held.push(st);
  me.yaw = 0; put(me, h, 1.2); h2.x = 99;
  run(g, 0.1, i => ({ yaw: 0, snatch: i === 0 }));
  ok('snatch beats the stake and is used up', h.role === 'vampire' && !me.powers.snatch);
  const st2 = g.weapons.filter(w => w.kind === 'stake')[1]; st2.holder = h2; st2.fly = null; h2.held.push(st2); put(me, h2, 0.9, false); h2.yaw = me.yaw;
  run(g, 0.1, i => ({ yaw: 0, use: i === 0 }));
  ok('tag from behind a stake holder', h2.role === 'vampire');
}
{ // cross: invoke sends vampires in view running, ward blocks approach
  const g = mk(); const me = g.agents[0]; freeze(g); const v = g.agents[g.head]; const cr = g.weapons.find(w => w.kind === 'cross'); cr.holder = me; me.held.push(cr);
  me.x = F.nodes[60].x; me.z = F.nodes[60].z; me.y = F.nodes[60].y; me.yaw = 0; put(me, v, 3);
  run(g, 0.5, { yaw: 0 });
  ok('vampire in front of the cross is warded', v.ward === me);
  let wv = run(g, 0.3, i => ({ yaw: 0, use: i === 0 })); ok('a click waves the cross without spending it', me.held.length === 1 && me.waveT > 0.5 && !wv.some(e => e.type === 'invoke'));
  const evs = run(g, 0.1, i => ({ yaw: 0, invoke: i === 0 }));
  ok('invoke makes them flee and throws the cross', v.flee > 9 && !me.held.length && evs.some(e => e.type === 'invoke' && e.n === 1));
}
{ // ground stun and getting back on
  const g = mk(); const me = g.agents[0]; freeze(g); me.x = 0; me.z = 15; me.y = 0; me.grounded = true; me.onWood = false;
  let evs = run(g, 0.1, {}); ok('touching the ground stuns for ten seconds', me.stun > 9.8 && evs.some(e => e.type === 'stun'));
  const x0 = me.x; run(g, 1, { wx: 3 }); ok('stunned players cannot move', Math.abs(me.x - x0) < 1e-6);
  run(g, 9.2, {}); ok('stun ends, with a few seconds to get back on', me.stun <= 0 && me.groundFree > 3);
}
{ // grace: nothing for ten seconds
  const g = mk({ startAs: 'vampire' }); const me = g.agents[0]; freeze(g); const h = g.agents[1]; h.grace = 5; me.yaw = 0; put(me, h, 0.9, false);
  run(g, 0.1, i => ({ yaw: 0, use: i === 0 })); ok('someone just turned cannot be tagged', h.role === 'human');
}
{ // mesmerize and the arm over the eyes
  const g = mk({ startAs: 'vampire' }); const me = g.agents[0]; for (const a of g.agents) if (a !== me) { a.x += 0; } const h = g.agents[1];
  const st = g.weapons.find(w => w.kind === 'stake'); st.holder = h; h.held.push(st); for (const a of g.agents) if (a !== me && a !== h) a.x = 90;
  me.x = F.nodes[60].x; me.z = F.nodes[60].z; me.y = F.nodes[60].y; me.yaw = 0; put(me, h, 4); h.stun = 99; h.shield = false;
  run(g, 0.4, { yaw: 0 });
  let evs = run(g, 1.2, i => ({ yaw: 0, mes: i === 0 }));
  ok('mesmerize makes an armed human throw it', !h.held.length && !me.powers.mes && evs.some(e => e.type === 'mes' && e.ok), JSON.stringify(evs.map(e => e.type)));
}
{ // bat
  const g = mk({ startAs: 'vampire' }); const me = g.agents[0]; freeze(g);
  // stand on the west column deck (2,11) facing south over the gap at (2,12)
  me.x = F.ox + 2.5 * 1.5; me.z = F.oz + 11.5 * 1.5; me.y = 0.5; me.yaw = 0;
  const evs = run(g, 1.2, i => ({ yaw: 0, bat: i === 0 ? 0 : null }));
  ok('bat crosses the gap to the next wood', evs.some(e => e.type === 'bat') && me.z > F.oz + 13 * 1.5 && me.onWood && !me.powers.bat && me.stun <= 0, `z=${me.z.toFixed(2)}`);
}
{ // count that runs through ends the game
  const g = mk({ startAs: 'vampire' }); for (const a of g.agents) { a.role = 'vampire'; }
  const evs = run(g, 30, i => ({ count: i === 0 }));
  ok('a full count ends the game', g.over && g.over.result === 'vampires' && evs.filter(e => e.type === 'countsay').length === 8);
}
{ // sunrise
  const g = mk({ startAs: 'human', sunrise: 5 }); const me = g.agents[0]; for (const a of g.agents) if (a !== me) { a.role = 'vampire'; a.stun = 999; a.x = F.nodes[0].x; a.z = F.nodes[0].z; }
  me.x = F.nodes[F.nodes.length - 1].x; me.z = F.nodes[F.nodes.length - 1].z; me.y = F.nodes[F.nodes.length - 1].y;
  run(g, 8, {}); ok('sunrise for the last human out of sight', g.over && g.over.result === 'sunrise' && g.over.agent === 0, JSON.stringify(g.over));
}
{ // islands: bots cross the ground to reach prey
  const f = blankField('islands'); for (let z = 3; z < 9; z++) for (let x = 3; x < 9; x++) setCell(f, x, z, T.DECK, 1); for (let z = 13; z < 19; z++) for (let x = 13; x < 19; x++) setCell(f, x, z, T.DECK, 2);
  const Fi = compileField(f); console.log('  islands stats', JSON.stringify(Fi.stats), fieldProblems(Fi, 6).map(p => p.text));
  let done = 0, tot = 0;
  for (let s = 0; s < 6; s++) { const g = createGame(Fi, { players: 6, skill: 'normal', conceal: true, sunrise: 120, botsOnly: true }, 77 + s); let t = 0; while (g.phase !== 'over' && g.t < 600) { stepGame(g, 1 / 30, null); if (++t % 60 === 0) botCounts(g); g.events.length = 0; } if (g.over) done++; tot += g.t; }
  ok('games on two islands still finish', done === 6, `finished ${done}/6 avg ${(tot / 6).toFixed(0)}s`);
}
{ // physics: rails and steps
  const a = { x: F.ox + 10.5 * 1.5, z: F.oz + 6.5 * 1.5, y: 2, vx: 0, vy: 0, vz: 0, grounded: true, onWood: true };   // north wall-walk (10,6), level 4
  for (let i = 0; i < 120; i++) moveAgent(F, a, 0, -3, 1 / 60, false);
  ok('a railing stops you walking off a high deck', a.y === 2 && a.z > F.oz + 6 * 1.5);
  for (let i = 0; i < 120; i++) moveAgent(F, a, 0, -3, 1 / 60, i % 30 === 0);
  ok('and you cannot jump over it', a.z > F.oz + 6 * 1.5 && a.y >= 2);
  const b = { x: F.ox + 2.5 * 1.5, z: F.oz + 9.5 * 1.5, y: 0.5, vx: 0, vy: 0, vz: 0, grounded: true, onWood: true };   // (2,9) level 1 going north to level 2, 2, 3
  for (let i = 0; i < 150; i++) moveAgent(F, b, 0, -3, 1 / 60, false);
  ok('one-level steps are walkable', Math.abs(b.y - 1.5) < 1e-6, `y=${b.y}`);
  const c = { x: F.ox + 2.5 * 1.5, z: F.oz + 11.2 * 1.5, y: 0.5, vx: 0, vy: 0, vz: 0, grounded: true, onWood: true };  // run and jump the gap at (2,12)
  let jumped = false; for (let i = 0; i < 90; i++) { surfH(F, c.x, c.z + 0.34); const j = !F.sWood && c.grounded && !jumped; if (j) jumped = true; moveAgent(F, c, 0, 3.5, 1 / 60, j); }
  ok('a running jump clears a one-cell gap', c.onWood && c.z > F.oz + 13 * 1.5, `z cell ${((c.z - F.oz) / 1.5).toFixed(2)} y=${c.y}`);
}
