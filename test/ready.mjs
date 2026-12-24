import { PRESETS } from '../site/fields.js';
import { compileField, createGame, stepGame } from '../site/sim.js';
const ok = (n, c, x = '') => console.log((c ? 'PASS ' : 'FAIL ') + n + (x ? '  ' + x : ''));
const F = compileField(PRESETS[0].make());
{ const g = createGame(F, { players: 8, startAs: 'human' }, 3); while (g.phase !== 'play' && g.t < 200) { stepGame(g, 1 / 60, {}); g.events.length = 0; }
  ok('with nobody ready the call comes two minutes after the cards', Math.abs(g.t - 123.5) < 0.1, 't=' + g.t.toFixed(1)); }
{ const g = createGame(F, { players: 8, startAs: 'human' }, 3); let picked = 0;
  let held = 0; while (g.phase !== 'play' && g.t < 200) { held = g.weapons.filter(w => w.holder).length; stepGame(g, 1 / 60, { ready: g.t > 20, grab: 0, anyHand: true }); if (g.phase !== 'play') for (const e of g.events) if (e.type === 'pickup') picked++; g.events.length = 0; }
  ok('ready brings the call at once', g.t > 21 && g.t < 22, 't=' + g.t.toFixed(1));
  ok('nobody picked up a weapon before the call, though bots stood over them and you kept grabbing', picked === 0 && held === 0);
  let after = 0; for (let i = 0; i < 120; i++) { stepGame(g, 1 / 60, {}); for (const e of g.events) if (e.type === 'pickup') after++; g.events.length = 0; }
  ok('and they are snatched up as soon as it comes', after >= 1, after + ' picked up in two seconds'); }
{ const g = createGame(F, { players: 8, humans: 3 }, 4); const rd = { 0: 10, 1: 30, 2: 50 };
  while (g.phase !== 'play' && g.t < 200) { stepGame(g, 1 / 60, { byId: { 0: { ready: g.t > rd[0] }, 1: { ready: g.t > rd[1] }, 2: { ready: g.t > rd[2] } } }); g.events.length = 0; }
  ok('with three people it waits for the last one', g.t > 51 && g.t < 52, 't=' + g.t.toFixed(1)); }
