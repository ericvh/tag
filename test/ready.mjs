// the hide, the Ready button, the call, and when weapons go live
import { PRESETS } from '../site/fields.js';
import { compileField, createGame, stepGame, CALL_T } from '../site/sim.js';
const ok = (n, c, x = '') => console.log((c ? 'PASS ' : 'FAIL ') + n + (x ? '  ' + x : ''));
const F = compileField(PRESETS[0].make());
// runs to the start of play; returns when the call was made and what happened between the call and play
// (events come in order, so anything listed before 'live' happened before play began)
const toPlay = (g, inp) => { let call = -1, early = 0, tags = 0, heldAtCall = -1, live = false; while (g.phase !== 'play' && g.t < 200) { stepGame(g, 1 / 60, inp(g)); for (const e of g.events) { if (e.type === 'live') live = true; if (e.type === 'gameon') { call = g.t; heldAtCall = g.weapons.filter(w => w.holder).length; } if (!live && e.type === 'pickup') early++; if (!live && (e.type === 'turned' || e.type === 'howl')) tags++; } g.events.length = 0; } return { call, early, tags, heldAtCall }; };
{ const g = createGame(F, { players: 8, startAs: 'human' }, 3), r = toPlay(g, () => ({}));
  ok('with nobody ready the call comes two minutes after the cards', Math.abs(r.call - 123.5) < 0.1, 'call at ' + r.call.toFixed(1));
  ok('and nothing is live until it has been said', Math.abs(g.t - r.call - CALL_T) < 0.05, `play ${(g.t - r.call).toFixed(1)} s after the call began`); }
{ const g = createGame(F, { players: 8, startAs: 'human' }, 3); let hinted = 0;
  const r = toPlay(g, gg => { for (const e of gg.events) if (e.type === 'hint' && /afoot/.test(e.text)) hinted++; return { ready: gg.t > 20, grab: 0, anyHand: true }; });
  ok('ready brings the call at once', r.call > 20.4 && r.call < 20.7, 'call at ' + r.call.toFixed(1));
  ok('nobody picked up a weapon before the call or during it, though bots stood over them and you kept grabbing', r.early === 0 && r.heldAtCall === 0 && Math.abs(g.t - r.call - CALL_T) < 0.05, `${r.early} pickups; play began ${(g.t - r.call).toFixed(1)} s after the call`);
  let after = 0, first = -1; for (let i = 0; i < 120; i++) { stepGame(g, 1 / 60, {}); for (const e of g.events) if (e.type === 'pickup') { after++; if (first < 0) first = g.t; } g.events.length = 0; }
  ok('and they are snatched up as soon as it has been said', after >= 1 && first - r.call >= CALL_T, `${after} picked up, the first ${(first - r.call).toFixed(1)} s after the call began`); }
{ const g = createGame(F, { players: 8, humans: 3 }, 4); const rd = { 0: 10, 1: 30, 2: 50 };
  const r = toPlay(g, gg => ({ byId: { 0: { ready: gg.t > rd[0] }, 1: { ready: gg.t > rd[1] }, 2: { ready: gg.t > rd[2] } } }));
  ok('with three people it waits for the last one', r.call > 50.4 && r.call < 50.7, 'call at ' + r.call.toFixed(1)); }
{ // a vampire cannot tag during the call either
  const g = createGame(F, { players: 8, startAs: 'vampire' }, 6);
  const r = toPlay(g, gg => { const me = gg.agents[0], o = gg.agents[1]; if (gg.called) { o.x = me.x + Math.sin(me.yaw) * 0.6; o.z = me.z + Math.cos(me.yaw) * 0.6; o.y = me.y; } return { ready: gg.t > 5, use: true }; });
  ok('and nobody is tagged while the words are still coming out', r.tags === 0 && r.call > 0, `${r.tags} tags while a human stood in reach for ${CALL_T} s`); }
