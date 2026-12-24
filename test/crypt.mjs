// catacombs, postures, hatches, preacher traps, monkey bars, swings
import { PRESETS, blankField, setCell, setUnder, T, U, encodeField, decodeField } from '../site/fields.js';
import { compileField, createGame, stepGame, los, surfH, nodeOf, dijkstra, handTouch, relayer, POST_SPEED } from '../site/sim.js';
let fails = 0;
const ok = (n, c, x = '') => { if (!c) fails++; console.log((c ? 'PASS ' : 'FAIL ') + n + (x ? '  ' + x : '')); };
const f = blankField('test');
const deck = (x0, z0, x1, z1, l, t = T.DECK, r = 0) => { for (let z = z0; z <= z1; z++) for (let x = x0; x <= x1; x++) setCell(f, x, z, t, l, r); };
// row z=5: L1 (2..5) | L3 with crawl (6..8) | L1 (9..10) | L2 with crawl (11..13) | L1 (14..16)
deck(2, 5, 5, 5, 1); deck(6, 5, 8, 5, 3); deck(9, 5, 10, 5, 1); deck(11, 5, 13, 5, 2); deck(14, 5, 16, 5, 1);
for (let x = 6; x <= 8; x++) setUnder(f, x, 5, U.LOWER); for (let x = 11; x <= 13; x++) setUnder(f, x, 5, U.LOWER);
// a tall block with two storeys and a hatch: (4..6, 9..11) L5, plus a second L3 block with a hatch (10..12, 9..11)
deck(4, 9, 6, 11, 5); for (let z = 9; z <= 11; z++) for (let x = 4; x <= 6; x++) setUnder(f, x, z, U.LOWER | U.UPPER); setUnder(f, 5, 10, U.LOWER | U.UPPER | U.HATCH);
deck(10, 9, 12, 11, 3); for (let z = 9; z <= 11; z++) for (let x = 10; x <= 12; x++) setUnder(f, x, z, U.LOWER); setUnder(f, 11, 10, U.LOWER | U.HATCH);
deck(13, 10, 14, 10, 1);                                    // a doorway into that crawl from the east
// preacher trap: L1 net (2..7, 14), deck beside it (2..7, 15)
deck(2, 14, 7, 14, 1, T.NET); deck(2, 15, 7, 15, 1);
// monkey bars: L2 deck (10..11,15) bars (12..14,15) deck (15..16,15)
deck(10, 15, 11, 15, 2); deck(12, 15, 14, 15, 2, T.BARS, 1); deck(15, 15, 16, 15, 2);
// swing in a one-cell gap: L1 (10..11, 18) swing (12,18) L1 (13..14, 18)
deck(10, 18, 11, 18, 1); setCell(f, 12, 18, T.SWING, 1, 0); deck(13, 18, 14, 18, 1);
deck(17, 5, 17, 18, 1); deck(16, 18, 16, 18, 1); deck(15, 18, 15, 18, 1); deck(8, 15, 9, 15, 1); deck(8, 16, 8, 18, 1); deck(9, 18, 9, 18, 1);   // tie it together
deck(7, 10, 9, 10, 1); deck(9, 6, 9, 9, 1); deck(2, 6, 2, 13, 1); deck(3, 10, 3, 10, 2);
const rt = decodeField(encodeField(f));
ok('field code round trip keeps catacombs, hatches, nets and bars', rt.t.every((v, i) => v === f.t[i] && rt.u[i] === f.u[i] && rt.l[i] === f.l[i] && rt.r[i] === f.r[i]));
const F = compileField(f);
const cx = x => F.ox + (x + 0.5) * 1.5, cz = z => F.oz + (z + 0.5) * 1.5;
console.log('     stats', JSON.stringify(F.stats));
ok('no sealed catacombs in the test field', F.stats.sealed === 0 && F.stats.crypt === 6 + 18 + 9);
const g = createGame(F, { players: 4, startAs: 'human' }, 5); while (g.phase !== 'play') stepGame(g, 1 / 60, { ready: true });
for (const a of g.agents) if (!a.isPlayer) { a.stun = 9999; a.x = cx(17); a.z = cz(17); a.y = 0.5; }
const me = g.agents[0];
const put = (x, z, y) => { Object.assign(me, { x, z, y, yaw: 0, grounded: true, onWood: true, vy: 0, stun: 0, climb: null, hang: false, mx: 0, mz: 0, post: 0, onBars: false, barsOff: 0 }); me.held.length = 0; relayer(F, me); };
const run = (secs, fn) => { let st = false; for (let i = 0; i < secs * 60; i++) { stepGame(g, 1 / 60, fn(i)); if (me.stun > 0) st = true; g.events.length = 0; } return st; };
const E = { wx: 3.4, wz: 0 }, W = { wx: -3.4, wz: 0 };
// 1. standing: cannot walk into a crawl
put(cx(5), cz(5), 0.5); run(1.5, () => E);
ok('standing, the doorway stops you and asks you to duck', me.x < cx(6) - 0.6 && me.duck > 0 && me.layer < 0, `x cell ${((me.x - F.ox) / 1.5).toFixed(2)}`);
// 2. crouch: in you go, slower
run(0.1, i => ({ lower: i === 0 })); const x0 = me.x; run(1, () => E);
ok('crouched, you fit under a level 3 deck', me.post === 1 && me.layer === 0 && Math.abs(me.y - 0.1) < 0.01 && me.onWood, `y=${me.y.toFixed(2)} layer=${me.layer}`);
ok('crouching is slower', Math.abs((me.x - x0) / 1 - 3.4 * POST_SPEED[1]) < 0.4, `${(me.x - x0).toFixed(2)} m in 1 s`);
run(0.2, i => ({ jump: i === 0 }));
ok('no standing up, or jumping, under there', me.post === 1 && me.y < 0.11);
const stn = run(2.4, () => E);
ok('out the far side onto the boardwalk, never touching ground', me.layer < 0 && Math.abs(me.y - 0.5) < 0.01 && me.x > cx(9) - 0.75 && !stn, `x cell ${((me.x - F.ox) / 1.5).toFixed(2)}`);
// 3. the level 2 deck: crouching is not enough, belly is
me.x = cx(10); run(1.5, () => E);
ok('crouched at a low deck you step up on top of it', Math.abs(me.y - 1.0) < 0.01 && me.layer < 0, `y=${me.y.toFixed(2)}`);
put(cx(10), cz(5), 0.5); run(0.2, i => ({ lower: i === 0 || i === 5 })); const x1 = me.x; run(2, () => E);
ok('on your belly you slide in under it', me.post === 2 && me.layer === 0 && Math.abs(me.y - 0.1) < 0.01, `post=${me.post} y=${me.y.toFixed(2)}`);
ok('belly crawling is slowest', Math.abs((me.x - x1) / 2 - 3.4 * POST_SPEED[2]) < 0.25, `${((me.x - x1) / 2).toFixed(2)} m/s`);
// 4. skirting: from the mulch you cannot walk into a crawl
put(cx(7), cz(4) + 0.2, 0); me.onWood = false; me.post = 2; run(1.5, () => ({ wx: 0, wz: 3.4 }));
ok('the sides are boarded up: no way in from the mulch', me.layer < 0 && me.z < cz(5) - 0.5, `z cell ${((me.z - F.oz) / 1.5).toFixed(2)}`);
// 5. hatches
put(cx(11), cz(10), 1.5); run(1.2, i => ({ lower: i === 0 }));
ok('a hatch takes you down', me.layer === 0 && Math.abs(me.y - 0.1) < 0.01 && me.post === 1, `y=${me.y.toFixed(2)} post=${me.post}`);
run(1.2, i => ({ jump: i === 0 }));
ok('and back up', me.layer < 0 && Math.abs(me.y - 1.5) < 0.01, `y=${me.y.toFixed(2)}`);
put(cx(5), cz(10), 2.5); run(1.2, i => ({ lower: i === 0 }));
const yUp = me.y, lUp = me.layer; run(1.2, i => ({ lower: i === 0 }));
ok('two storeys: one level at a time', lUp === 1 && Math.abs(yUp - 1.3) < 0.01 && me.layer === 0 && Math.abs(me.y - 0.1) < 0.01, `upper y=${yUp.toFixed(2)} then y=${me.y.toFixed(2)}`);
run(1, () => E);
ok('the lower storey stops at the half-way floor', me.post >= 1 && me.layer === 0 && me.x > cx(5) + 0.3 && me.x < cx(6) + 0.75);
// 6. line of sight
const eye = (x, z, y) => [x, y, z];
ok('no seeing down through a deck', !los(F, cx(5), 2.5 + 1.5, cz(10), cx(5), 0.1 + 0.3, cz(10)) && !los(F, cx(4), 2.5 + 1.5, cz(9), cx(6), 1.3 + 0.9, cz(11)));
ok('along a crawl you can see', los(F, cx(6), 0.1 + 0.9, cz(5), cx(8), 0.1 + 0.8, cz(5)));
ok('from the mulch beside the skirting you cannot see in', !los(F, cx(7), 1.5, cz(3), cx(7), 0.1 + 0.8, cz(5)));
ok('through a doorway you can', los(F, cx(4), 0.5 + 0.9, cz(5), cx(7), 0.1 + 0.8, cz(5)));
ok('between storeys you cannot', !los(F, cx(4), 0.1 + 0.3, cz(9), cx(4), 1.3 + 0.3, cz(11)));
// 7. no tag through a floor
const v = g.agents[1]; v.role = 'vampire'; v.stun = 0; v.grace = 0; v.x = cx(7); v.z = cz(5); v.y = 1.5; v.yaw = 0; v.layer = -1; v.grounded = true; v.onWood = true;
put(cx(7), cz(5), 0.1); me.post = 1; me.layer = 0; me.role = 'human';
const roleBefore = me.role; for (let i = 0; i < 30; i++) { stepGame(g, 1 / 60, { byId: { [me.id]: {}, } }); }
ok('a vampire standing on the deck above cannot reach you', me.role === 'human');
v.role = 'human'; v.stun = 9999; v.x = cx(17); v.z = cz(17); v.y = 0.5;
// 8. preacher trap
put(cx(2), cz(14), 0.5); run(1, () => E); const dNet = me.x - cx(2);
put(cx(2), cz(15), 0.5); run(1, () => E); const dDeck = me.x - cx(2);
ok('netting slows you to a wade', dNet / dDeck > 0.35 && dNet / dDeck < 0.5 && me.onWood, `${dNet.toFixed(2)} m against ${dDeck.toFixed(2)} m`);
// 9. monkey bars
put(cx(11), cz(15), 1.0); let minY = 9, hung = 0; const sb = run(3.4, () => { minY = Math.min(minY, me.y); if (me.onBars) hung++; return E; });
ok('monkey bars carry you across hanging by your hands', hung > 60 && minY > 0.95 && !sb && me.x > cx(15) - 0.75 && me.onWood && Math.abs(me.y - 1.0) < 0.01, `hung ${hung} ticks, lowest ${minY.toFixed(2)}`);
put(cx(11), cz(15), 1.0); run(1.4, () => E); const onB = me.onBars; const sd = run(1.5, i => ({ lower: i === 0 }));
ok('let go and you are in the mulch', onB && me.y === 0 && sd);
put(cx(11), cz(15), 1.0); const sv = run(2.5, () => ({ ...E, autoHang: false }));
ok('in a headset nothing catches you: use your hands', me.y === 0 && sv);
ok('hands find the bars, the swing beam and the tire', handTouch(F, cx(13), 1.0 + 2.0, cz(15), 0.08) && !handTouch(F, cx(13), 2.3, cz(15), 0.08) && handTouch(F, cx(12), 2.5, cz(18), 0.08) && handTouch(F, cx(12), 0.9, cz(18) + 0.4, 0.08));
// 10. swing in a gap
put(cx(11), cz(18), 0.5); let peak = 0; const ss = run(1.6, i => { peak = Math.max(peak, me.y); return { ...E, jump: i === 12 }; });
ok('a swing set in a gap can be jumped', me.x > cx(13) - 0.75 && me.onWood && !ss, `x cell ${((me.x - F.ox) / 1.5).toFixed(2)} peak ${peak.toFixed(2)}`);
put(cx(12), cz(18), 1.4); me.grounded = false; me.onWood = false; const st2 = run(1, () => ({}));
ok('the tire is a perch', Math.abs(me.y - 0.9) < 0.01 && me.onWood && !st2, `y=${me.y.toFixed(2)}`);
// 11. routes: the graph goes through crawls, hatches, bars
const from = nodeOf(F, cx(14), cz(10), 0.5), to = nodeOf(F, cx(10), cz(9), 0.1);
const dj = dijkstra(F, [from], null, false);
ok('routes run into the catacombs', F.nodes[to].under && dj.dist[to] < 30, 'cost ' + dj.dist[to].toFixed(1));
const top = nodeOf(F, cx(5), cz(10), 2.5), deep = nodeOf(F, cx(5), cz(10), 0.1);
ok('and through hatches between storeys', F.nodes[deep].under && F.nodes[deep].k === 0 && dijkstra(F, [top], null, false).dist[deep] <= 5.01);
console.log(fails ? `${fails} FAILED` : 'all passed');
