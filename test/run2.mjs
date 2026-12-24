// running and stamina; the walk back to the nearest wood
import { PRESETS } from '../site/fields.js';
import { compileField, createGame, stepGame, nearestWood, relayer, RUN } from '../site/sim.js';
let fails = 0; const ok = (n, c, x = '') => { if (!c) fails++; console.log((c ? 'PASS ' : 'FAIL ') + n + (x ? '  ' + x : '')); };
const F = compileField(PRESETS[3].make());            // the labyrinth: flat and low
const cx = x => F.ox + (x + 0.5) * 1.5, cz = z => F.oz + (z + 0.5) * 1.5;
const g = createGame(F, { players: 4, startAs: 'human' }, 5); while (g.phase !== 'play') stepGame(g, 1 / 60, { ready: true });
for (const a of g.agents) if (!a.isPlayer) a.stun = 9999;
const me = g.agents[0];
const put = (x, z, y, wood = true) => { Object.assign(me, { x, z, y, grounded: true, onWood: wood, vy: 0, stun: 0, climb: null, hang: false, mx: 0, mz: 0, post: 0, groundFree: 0, toWood: null, grace: 0 }); relayer(F, me); };
const run = (secs, fn) => { const ev = []; for (let i = 0; i < secs * 60; i++) { stepGame(g, 1 / 60, fn(i)); ev.push(...g.events.splice(0)); } return ev; };
// a long straight: find the longest east-west run of level 1 deck
let best = null; for (let z = 0; z < 22; z++) { let s = -1; for (let x = 0; x <= 22; x++) { const c = z * 22 + x, okc = x < 22 && F.t[c] === 1 && F.l[c] === 1; if (okc && s < 0) s = x; if (!okc && s >= 0) { if (!best || x - s > best.n) best = { z, x0: s, n: x - s }; s = -1; } } }
console.log('     straight of', best.n, 'cells at row', best.z);
put(cx(best.x0), cz(best.z), 0.5); me.stam = 1; me.winded = false;
let x0 = me.x; run(1, () => ({ wx: 3.5, wz: 0 })); const walk = me.x - x0;
put(cx(best.x0), cz(best.z), 0.5); x0 = me.x; run(1, () => ({ wx: 3.5, wz: 0, run: true })); const sprint = me.x - x0;
ok('running is half again as fast', Math.abs(sprint / walk - RUN) < 0.03, `${walk.toFixed(2)} m against ${sprint.toFixed(2)} m in a second`);
ok('and it costs breath', me.stam < 0.86 && me.stam > 0.8, 'stamina ' + me.stam.toFixed(2));
// run it dry going back and forth
let t = 0, dir = 1; while (!me.winded && t < 20) { if (me.x > cx(best.x0 + best.n - 2)) dir = -1; if (me.x < cx(best.x0 + 1)) dir = 1; stepGame(g, 1 / 60, { wx: 3.5 * dir, wz: 0, run: true }); g.events.length = 0; t += 1 / 60; }
ok('about six seconds flat out', me.winded && t > 4.6 && t < 5.6, t.toFixed(1) + ' s more');
x0 = me.x; run(0.5, () => ({ wx: 3.5 * dir, wz: 0, run: true }));
ok('winded: shift does nothing', Math.abs(Math.abs(me.x - x0) - 1.75) < 0.1 && me.winded);
me.stam = 0; me.winded = true; run(1.25, () => ({}));
const still = me.stam; ok('standing still, a quarter comes back in about a second and a quarter', Math.abs(still - 0.25) < 0.02, still.toFixed(2));
run(0.1, () => ({})); ok('and then you can run again', !me.winded);
me.stam = 0; me.winded = true; run(1.25, i => ({ wx: (i % 60 < 30 ? 1 : -1) * 2, wz: 0 }));
ok('on the move it comes back a third as fast', Math.abs(me.stam - still / 3) < 0.02 && me.winded, me.stam.toFixed(2));
me.stam = 0; me.winded = true; me.post = 1; run(1.25, () => ({}));
ok('crouching still rests you just as well', Math.abs(me.stam - still) < 0.02);
me.post = 1; me.stam = 1; me.winded = false; x0 = me.x; run(0.5, () => ({ wx: 3.5 * dir, wz: 0, run: true }));
ok('no running in a crouch', Math.abs(me.x - x0) < 1.1 && me.stam > 0.99);
// the ground
const gx = F.ox - 1.2, gz = cz(10);
put(gx, gz, 0, false); let ev = run(0.2, () => ({}));
ok('touch the ground: a ten count', me.stun > 9 && ev.some(e => e.type === 'stun'));
ev = run(10.2, () => ({}));
const tw = me.toWood, nw = nearestWood(F, gx, gz);
ok('after the count you are pointed at the nearest wood', me.stun <= 0 && tw && Math.abs(tw.gx - nw.gx) < 0.01 && Math.abs(tw.gz - nw.gz) < 0.01 && Math.abs(me.x - gx) < 0.01, tw ? `${Math.hypot(tw.gx - gx, tw.gz - gz).toFixed(1)} m away` : 'none');
// walk straight there
ev = []; for (let i = 0; i < 600 && !me.onWood; i++) { const T = me.toWood || tw, onG = Math.hypot(T.gx - me.x, T.gz - me.z) > 0.25, tx = onG && !me.near ? T.gx : T.x, tz = onG && !me.near ? T.gz : T.z; if (!onG) me.near = true; const d = Math.hypot(tx - me.x, tz - me.z) || 1; stepGame(g, 1 / 60, { wx: (tx - me.x) / d * 3.5, wz: (tz - me.z) / d * 3.5 }); ev.push(...g.events.splice(0)); }
ok('go straight there and you are back in the game', me.onWood && !ev.some(e => e.type === 'stun') && me.toWood === null, `y=${me.y.toFixed(2)}`);
// wander off instead
put(gx, gz, 0, false); me.near = false; run(10.4, () => ({}));
ev = run(3, () => ({ wx: -3.5, wz: 0 }));
ok('head anywhere else and the count starts again', ev.some(e => e.type === 'stun' && e.again) && me.stun > 0, 'after ' + (Math.abs(me.x - gx)).toFixed(1) + ' m');
console.log(fails ? `${fails} FAILED` : 'all passed');
// ---- sneaking, and what the computer players can hear
{
  const { loudness, SNEAK, HANG_DRAIN, RUN_DRAIN } = await import('../site/sim.js');
  const ok2 = (n, c, x = '') => { if (!c) fails++; console.log((c ? 'PASS ' : 'FAIL ') + n + (x ? '  ' + x : '')); };
  put(cx(best.x0), cz(best.z), 0.5); me.stam = 1; me.winded = false; me.cling = null;
  let x0 = me.x; run(1, () => ({ wx: 3.5, wz: 0, sneak: true })); const crept = me.x - x0;
  ok2('sneaking is well under half walking pace', Math.abs(crept / walk - SNEAK) < 0.03 && me.sneak, `${crept.toFixed(2)} m in a second`);
  const lSneak = loudness(me);
  run(0.3, () => ({ wx: -3.5, wz: 0 })); const lWalk = loudness(me);
  run(0.3, () => ({ wx: 3.5, wz: 0, run: true })); const lRun = loudness(me);
  run(0.3, () => ({})); const lStill = loudness(me);
  ok2('footsteps carry by gait: running far, walking less, sneaking hardly at all, standing not at all', lRun === 10 && lWalk === 6 && lSneak === 1.5 && lStill === 0, `${lRun} / ${lWalk} / ${lSneak} / ${lStill} m`);
  put(cx(best.x0), cz(best.z), 0.5); run(0.5, () => ({ wx: 1.6, wz: 0 }));
  ok2('a stick pushed less than half way is a sneak too', me.sneak && loudness(me) === 1.5);
  // a listener four metres away behind a hut-high wall of nothing: no line of sight needed. Use a bot placed out of sight range instead: shrink sight.
  const b = g.agents[1]; b.stun = 0; const sight = g.sight; g.sight = 0.01;
  const hear = inp => { put(cx(best.x0 + 1), cz(best.z), 0.5); b.x = me.x + 4; b.z = me.z; b.y = me.y; b.seenT[me.id] = -99; for (let i = 0; i < 40; i++) { b.x = me.x + 4; b.z = me.z; b.stun = 0; stepGame(g, 1 / 60, inp(i)); g.events.length = 0; } const heard = b.seenT[me.id] > g.t - 1; b.stun = 9999; return heard; };
  const hWalk = hear(i => ({ wx: (i % 20 < 10 ? 1 : -1) * 3.5, wz: 0 })), hSneak = hear(i => ({ wx: (i % 20 < 10 ? 1 : -1) * 3.5, wz: 0, sneak: true })), hStill = hear(() => ({}));
  g.sight = sight;
  ok2('a computer player four metres off hears you walk without seeing you, but not sneak or stand', hWalk && !hSneak && !hStill, `walk ${hWalk} sneak ${hSneak} still ${hStill}`);
  ok2('hanging costs breath at under half the rate of running', HANG_DRAIN < RUN_DRAIN / 2 && HANG_DRAIN > 0);
  console.log(fails ? `${fails} FAILED` : 'all passed');
}
