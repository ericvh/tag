// the half climb: hanging on the side of something, edging along it, corners, up, down, and who can reach you
import { blankField, setCell, T } from '../site/fields.js';
import { compileField, createGame, stepGame, los, CL_SPEED } from '../site/sim.js';
let fails = 0; const ok = (n, c, x = '') => { if (!c) fails++; console.log((c ? 'PASS ' : 'FAIL ') + n + (x ? '  ' + x : '')); };
const f = blankField('t');
const deck = (x0, z0, x1, z1, l, t = T.DECK) => { for (let z = z0; z <= z1; z++) for (let x = x0; x <= x1; x++) setCell(f, x, z, t, l, 0); };
deck(6, 6, 8, 8, 3);            // a block 1.5 m high: mulch to the west, north and south
deck(9, 6, 9, 8, 1);            // a low deck along its east side
deck(5, 6, 5, 6, 3);            // one more cell sticking out west at the north end: an inside corner
deck(12, 6, 13, 8, 4); deck(14, 6, 15, 8, 1); deck(10, 7, 11, 7, 1);   // a 2 m block with a low deck beside it, joined on
deck(6, 12, 7, 13, 3); deck(10, 12, 11, 13, 3);                          // two blocks 3 m apart
deck(6, 16, 8, 16, 3); deck(9, 16, 10, 16, 4);                           // a wall that steps up half a metre
const F = compileField(f);
const cx = x => F.ox + (x + 0.5) * 1.5, cz = z => F.oz + (z + 0.5) * 1.5, cell = (x, z) => z * 22 + x;
const g = createGame(F, { players: 4, startAs: 'human' }, 5); while (g.phase !== 'play') stepGame(g, 1 / 60, { ready: true });
for (const a of g.agents) if (!a.isPlayer) { a.stun = 9999; a.x = cx(14); a.z = cz(7); a.y = 0.5; }
const me = g.agents[0];
const put = (x, z, y, yaw, wood = true) => { Object.assign(me, { x, z, y, yaw, grounded: true, onWood: wood, vy: 0, stun: 0, groundFree: 0, climb: null, cling: null, hang: false, mx: 0, mz: 0, post: 0, layer: -1, grace: wood ? 0 : 99, role: 'human' }); };
const run = (secs, fn) => { let st = false; for (let i = 0; i < secs * 60; i++) { stepGame(g, 1 / 60, fn(i)); if (me.stun > 0) st = true; g.events.length = 0; } return st; };
const DX = [0, 1, 0, -1], DZ = [-1, 0, 1, 0];
const side = dir => () => { const r = (me.cling.d + 1) & 3; return { yaw: me.yaw, wx: DX[r] * 3.5 * dir, wz: DZ[r] * 3.5 * dir }; };   // hold "right" (dir 1) or "left" (-1), as a player facing the wall would
const fwd = () => (me.cling ? { yaw: me.yaw, wx: DX[me.cling.d] * 3.5, wz: DZ[me.cling.d] * 3.5 } : { yaw: me.yaw });
const E = Math.PI / 2, W = -Math.PI / 2, N = Math.PI, S = 0;

// 1. from the mulch, west of the block, facing it
put(F.ox + 6 * 1.5 - 0.5, cz(7), 0, E, false);
run(0.8, i => ({ yaw: E, jump: i === 0 }));
ok('jump at the side of a 1.5 m deck: you hang from its edge', me.cling && me.cling.c === cell(6, 7) && me.cling.d === 1 && Math.abs(me.y - 0.15) < 0.01 && !me.grounded, `y=${me.y.toFixed(2)}`);
me.grace = 0; let st = run(3, () => ({ yaw: E }));
ok('hanging is not touching the ground: no count, and you stay put', !st && me.cling && Math.abs(me.y - 0.15) < 0.01);
// 2. edge along south (to the right, facing east), round the outside corner onto the south face
const z0 = me.z; run(0.5, side(1)); const sp = (me.z - z0) / 0.5;
ok('sideways edges you along the wall', Math.abs(sp - CL_SPEED) < 0.1 && me.cling.d === 1, sp.toFixed(2) + ' m/s');
st = run(1.6, side(1));
ok('round an outside corner onto the next face', me.cling && me.cling.c === cell(6, 8) && me.cling.d === 0 && me.z > cz(8) + 0.75 && !st, `facing ${me.cling.d}, z cell ${((me.z - F.oz) / 1.5).toFixed(2)}`);
st = run(6, side(1));
ok('carry on along three cells to the far corner, and stop where there is no room to hang over the low deck', me.cling && me.cling.c === cell(8, 8) && me.cling.d === 0 && me.z > cz(8) + 0.75 && me.x > cx(8) + 0.75 && !st, `x cell ${((me.x - F.ox) / 1.5).toFixed(2)} z cell ${((me.z - F.oz) / 1.5).toFixed(2)} facing ${me.cling && me.cling.d}`);
// 3. up and over from the hang
st = run(3, fwd);
ok('push toward the wall: up, over the railing, onto the deck', !me.cling && me.onWood && Math.abs(me.y - 1.5) < 0.01 && !st, `y=${me.y.toFixed(2)}`);
// 4. back over the railing: hang outside; then go north along the west face to the inside corner
put(cx(6) - 0.3, cz(7), 1.5, W);
run(1.6, i => ({ yaw: W, jump: i === 0 }));
ok('climb over the railing and you hang on the outside of it', me.cling && me.cling.c === cell(6, 7) && me.cling.d === 1 && Math.abs(me.y - 0.15) < 0.02 && me.x < F.ox + 6 * 1.5, `y=${me.y.toFixed(2)}`);
st = false; for (let i = 0; i < 300 && me.cling && me.cling.c !== cell(5, 6); i++) st = run(1 / 60, side(-1)) || st;
ok('an inside corner: take hold of the wall ahead and keep going', me.cling && me.cling.c === cell(5, 6) && me.cling.d === 0 && !st, `holding ${me.cling.c % 22},${(me.cling.c / 22) | 0} facing ${me.cling.d}`);
for (let i = 0; i < 400 && me.cling && me.cling.d !== 1; i++) st = run(1 / 60, side(-1)) || st;
ok('and on round the end of it', me.cling && me.cling.c === cell(5, 6) && me.cling.d === 1 && !st, `facing ${me.cling.d}`);
// 5. let go
st = run(1.5, i => ({ yaw: me.yaw, lower: i === 0 }));
ok('let go and you drop to the mulch, and count', !me.cling && me.y === 0 && st);
put(F.ox + 6 * 1.5 - 0.5, cz(7), 0, E, false); run(0.8, i => ({ yaw: E, jump: i === 0 })); me.grace = 0;
st = run(1.2, () => ({ yaw: E, wx: -3.5, wz: 0 }));
ok('pulling back lets go too', !me.cling && st);
// 6. low things are still climbed straight over, and a ledge 1.5 m above a low deck can be hung from with knees up
put(cx(9), cz(7), 0.5, W); st = run(1.5, i => ({ yaw: W, jump: i === 0 }));
ok('a step of a metre is climbed straight onto, as before', !me.cling && Math.abs(me.y - 1.5) < 0.01 && me.onWood, `y=${me.y.toFixed(2)}`);
put(cx(11) + 0.3, cz(7), 0.5, E); run(1, i => ({ yaw: E, jump: i === 0 }));
ok('1.5 m above a low deck: hang with your feet tucked clear of it', me.cling && Math.abs(me.cling.lip - 2) < 0.01 && Math.abs(me.y - 0.65) < 0.01 && !me.grounded, `y=${me.y.toFixed(2)}`);
// 7. catching a ledge in mid-air
put(F.ox + 10 * 1.5 - 0.45, cz(12), 0.9, E, false); me.grounded = false; me.vy = -1;
run(0.7, i => ({ yaw: E, jump: i === 0 }));
ok('falling short of the far side, you can catch its edge', me.cling && me.cling.c === cell(10, 12) && Math.abs(me.y - 0.15) < 0.02, `y=${me.y.toFixed(2)}`);
// 8. a wall that steps up half a metre: you follow it
put(F.ox + 7.5 * 1.5, cz(16) + 0.75 + 0.5, 0, N, false); run(0.8, i => ({ yaw: N, jump: i === 0 })); me.grace = 0;
const d8 = me.cling && me.cling.d; st = run(4, side(1));
ok('where the wall steps up within reach, you go up with it', d8 === 0 && me.cling && (me.cling.c === cell(9, 16) || me.cling.c === cell(10, 16)) && Math.abs(me.cling.lip - 2) < 0.01 && Math.abs(me.y - 0.45) < 0.03 && !st, me.cling ? `holding ${me.cling.c % 22}, lip ${me.cling.lip}, y=${me.y.toFixed(2)}` : 'fell');
// 9. who can see and reach you
put(cx(6) - 0.3, cz(7), 1.5, W); run(1.6, i => ({ yaw: W, jump: i === 0 }));
ok('hidden from the middle of the deck, seen from its edge', !los(F, cx(8), 1.5 + 1.5, cz(7), me.x, me.cling.lip - 0.45, me.z) && los(F, cx(6) - 0.2, 1.5 + 1.5, cz(7), me.x, me.cling.lip - 0.45, me.z));
const v = g.agents[1]; Object.assign(v, { role: 'vampire', stun: 0, grace: 0, flee: 0, x: cx(7), z: cz(7), y: 1.5, grounded: true, onWood: true, layer: -1 }); v.know[me.id] = 1;
let t9 = 0; while (me.role === 'human' && t9 < 12) { stepGame(g, 1 / 60, { yaw: me.yaw }); g.events.length = 0; t9 += 1 / 60; }
ok('a vampire on the deck above can reach down and tag you', me.role === 'vampire', `after ${t9.toFixed(1)} s, vampire at x cell ${((v.x - F.ox) / 1.5).toFixed(2)}`);
console.log(fails ? `${fails} FAILED` : 'all passed');
// hanging costs breath; when it is gone you drop
{
  const { HANG_DRAIN } = await import('../site/sim.js');
  put(F.ox + 6 * 1.5 - 0.5, cz(7), 0, E, false); me.stam = 1; me.winded = false; me.role = 'human'; g.agents[1].stun = 9999; g.agents[1].x = cx(14);
  run(0.8, i => ({ yaw: E, jump: i === 0 })); me.grace = 0; const s0 = me.stam;
  run(3, () => ({ yaw: E })); const used = (s0 - me.stam) / 3;
  const ok2 = (n, c, x = '') => { if (!c) fails++; console.log((c ? 'PASS ' : 'FAIL ') + n + (x ? '  ' + x : '')); };
  ok2('hanging uses breath, slower than running', me.cling && Math.abs(used - HANG_DRAIN) < 0.004, `${(used * 100).toFixed(1)}% a second`);
  let t = 0; while (me.cling && t < 30) { stepGame(g, 1 / 60, { yaw: E }); g.events.length = 0; t += 1 / 60; }
  ok2('out of breath, your grip goes and you drop', !me.cling && me.winded && t > 8 && t < 12, `after ${t.toFixed(1)} s more`);
  run(1.5, () => ({ yaw: E })); me.stun = 0; me.grace = 99; me.grounded = true; me.stam = 0.1; me.winded = true;
  run(0.8, i => ({ yaw: E, jump: i === 0 }));
  ok2('winded, you cannot take hold again until some breath is back', !me.cling);
  console.log(fails ? `${fails} FAILED` : 'all passed');
}
