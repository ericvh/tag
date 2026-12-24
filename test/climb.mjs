import { PRESETS, blankField, setCell, T } from '../site/fields.js';
import { compileField, createGame, stepGame, movePlayer, handTouch, surfH } from '../site/sim.js';
const ok = (n, c, x = '') => console.log((c ? 'PASS ' : 'FAIL ') + n + (x ? '  ' + x : ''));
const F = compileField(PRESETS[0].make());
const cx = x => F.ox + (x + 0.5) * 1.5, cz = z => F.oz + (z + 0.5) * 1.5;
const g = createGame(F, { players: 8, startAs: 'human' }, 5); while (g.phase !== 'play') stepGame(g, 1 / 60, { ready: true }); for (const a of g.agents) if (!a.isPlayer) a.stun = 9999;
const me = g.agents[0];
const put = (x, z, y, yaw) => { me.x = x; me.z = z; me.y = y; me.yaw = yaw; me.grounded = true; me.onWood = true; me.vy = 0; me.stun = 0; me.groundFree = 0; me.climb = null; me.cling = null; me.hang = false; me.mx = me.mz = 0; };
const run = (secs, f) => { let stunned = false; for (let i = 0; i < secs * 60; i++) { stepGame(g, 1 / 60, f(i)); if (me.stun > 0) stunned = true; g.events.length = 0; } return stunned; };
// 1. courtyard (10,8) level 1 -> north: the cargo net cell (10,7)... use (12,8) -> (12,7) level 1 then wall-walk (12,6) level 4 (1.5 m up, railed)
put(cx(12), cz(7) - 0.3, 0.5, Math.PI);         // facing north (-z): yaw pi
let st = run(1.2, i => ({ yaw: Math.PI, jump: i === 0 }));
ok('a jump at a 1.5 m ledge takes hold of it: a half climb', !!me.cling && Math.abs(me.cling.lip - 2) < 0.01 && !me.grounded && !st, `y=${me.y.toFixed(2)}`);
st = run(2.5, i => ({ yaw: Math.PI, wx: 0, wz: -3.5 })) || st;      // push toward the wall: up and over
ok('mantle up 1.5 m and over the railing onto the wall-walk', Math.abs(me.y - 2) < 0.01 && me.onWood && me.z < F.oz + 7 * 1.5 && !st, `y=${me.y.toFixed(2)} cellz=${((me.z - F.oz) / 1.5).toFixed(2)}`);
// 2. from the wall-walk, vault the outer railing northwards and drop to the ground (stunned on landing)
put(cx(12), cz(6) - 0.4, 2, Math.PI);
st = run(2.5, i => ({ yaw: Math.PI, jump: i === 0 }));
ok('over a railing with a drop beyond leaves you hanging on the outside', !!me.cling && me.z < F.oz + 6 * 1.5 && Math.abs(me.y - 0.45) < 0.02 && !st, `y=${me.y.toFixed(2)} facing ${me.cling && me.cling.d}`);
st = run(2.5, i => ({ yaw: Math.PI, lower: i === 0 }));
ok('vault a railing and drop off the far side', me.y === 0 && me.z < F.oz + 6 * 1.5 && st, `y=${me.y.toFixed(2)} stunned=${st}`);
// 3. the keep (10,10) is level 5 = 2.5 m; from the courtyard at level 1 that is a 2 m rise: out of reach
put(cx(10), cz(9) + 0.4, 0.5, 0);
run(1.5, i => ({ yaw: 0, jump: i === 0 }));
ok('2 m is out of reach from a standing start: you just jump', me.y < 0.6 && me.z < F.oz + 10 * 1.5, `y=${me.y.toFixed(2)}`);
// 4. no ledge ahead: an ordinary jump
put(cx(9), cz(12), 0.5, 0); let maxY = 0; for (let i = 0; i < 40; i++) { stepGame(g, 1 / 60, { yaw: 0, jump: i === 0 }); maxY = Math.max(maxY, me.y); }
ok('with nothing to climb, jump is still a jump', maxY > 1.1 && !me.climb, 'peak ' + maxY.toFixed(2));
// 5. hand over hand: hang beside the wall-walk, pull up, swing over
ok('a hand on a deck top, a railing or the ground can hold; one in mid-air cannot', handTouch(F, cx(12), 2.02, cz(6), 0.08) && handTouch(F, cx(12), 2.6, cz(6) - 0.72, 0.08) && handTouch(F, cx(12), 0.03, cz(18.5), 0.08) && !handTouch(F, cx(12), 3.4, cz(6), 0.08));
put(cx(12), cz(7) - 0.45, 0.5, Math.PI);
st = false; for (let i = 0; i < 90; i++) { stepGame(g, 1 / 60, { yaw: Math.PI, hang: true, pull: { x: 0, y: 0.025, z: 0 } }); if (me.stun > 0) st = true; g.events.length = 0; }
ok('pulling down on a hold lifts you, and hanging is not touching the ground', me.y > 2.6 && !me.grounded && !st, 'y=' + me.y.toFixed(2));
for (let i = 0; i < 40; i++) { stepGame(g, 1 / 60, { yaw: Math.PI, hang: true, pull: { x: 0, y: 0, z: -0.03 } }); g.events.length = 0; }
ok('legs swing over the rail once you are high enough', me.z < F.oz + 7 * 1.5 - 0.3, 'cellz=' + ((me.z - F.oz) / 1.5).toFixed(2));
run(1, () => ({ yaw: Math.PI }));
ok('let go and you land on the deck', me.grounded && me.onWood && Math.abs(me.y - 2) < 0.01, 'y=' + me.y.toFixed(2));
// 6. fling
put(cx(9), cz(12), 0.5, 0);
stepGame(g, 1 / 60, { hang: true, pull: { x: 0, y: 0.05, z: 0 } }); stepGame(g, 1 / 60, { fling: { x: 0, y: 5, z: 3 } }); const z0 = me.z; let top = 0; for (let i = 0; i < 60 && !me.grounded; i++) { stepGame(g, 1 / 60, {}); top = Math.max(top, me.y); }
ok('letting go mid-swing throws you', top > 1.3 && me.z - z0 > 1.5, `peak ${top.toFixed(2)} m, carried ${(me.z - z0).toFixed(2)} m`);
