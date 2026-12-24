// sim.js — the game itself: field geometry, stay-on-the-wood physics, the rules
// of Vampire Tag and the computer players. No DOM and no three.js, so whole
// games can be run under Node (see test/run.mjs).

import { T, U, DX, DZ, CELL, LVL, mulberry, generateField, canHaveCatacomb } from './fields.js';

export const STEP = 0.55;        // rise anyone can step up while on wood (one level)
export const SCRAMBLE = 1.05;    // rise you can haul yourself up from the ground
export const AGENT_R = 0.22;
export const GRAV = 13, JUMP_V = 4.6;
export const STUN_T = 10, GRACE_T = 10, FLEE_T = 10;
// "The game is afoot" takes a few seconds to say. Nothing is live until it has been said: no weapon
// may be picked up, and nobody tagged, while the words are still coming out.
export const CALL_T = 4;
// Running: half again as fast, for about six seconds flat out. Breath comes back slowly on the move
// and three times as fast standing or crouching still. Run yourself empty and you must get a
// quarter of it back before you can run again.
export const RUN = 1.5, RUN_DRAIN = 1 / 6, REST_MOVING = 1 / 15, REST_STILL = 1 / 5;
// Hanging by your hands (off the side of a deck, from the monkey bars, or gripping in a headset) costs
// breath too, at under half the rate of running: about fourteen seconds from full. Out of breath, you lose your grip.
export const HANG_DRAIN = 1 / 14;
function hangBreath(a, dt) { a.running = false; a.stam -= HANG_DRAIN * dt; if (a.stam <= 0) { a.stam = 0; a.winded = true; } return a.winded; }
export function breathe(a, dt, running, moving) {
  if (running) { a.stam -= RUN_DRAIN * dt; if (a.stam <= 0) { a.stam = 0; a.winded = true; } }
  else { a.stam = Math.min(1, a.stam + (moving ? REST_MOVING : REST_STILL) * dt); if (a.winded && a.stam >= 0.25) a.winded = false; }
  a.running = running;
}
// Sneaking: under half walking pace, and nearly silent.
export const SNEAK = 0.4, SNEAK_MAX = 1.9;
// How far away footsteps carry, in metres: who is listening does not need to see you.
export function loudness(a) {
  if (!a.moving || a.ghost || a.bat || a.stun > 0 || !(a.grounded || a.onBars || a.cling)) return 0;
  return a.cling || a.post === 2 || a.sneak ? 1.5 : a.running ? 10 : a.onBars || a.post === 1 ? 3.5 : 6;
}
const canRun = a => !a.winded && a.stam > 0 && !(a.post > 0) && !a.onBars && a.stun <= 0 && (a.grounded || a.running);
export const DEAL_T = 3.5;        // seconds looking at your card
export const HIDE_T = 120;        // then up to two minutes to hide before the call, less if everyone says they are ready
export const SIGHT = { moonlit: 14, dark: 11, pitch: 8 };   // metres a figure can be made out, by how dark the night is
export const REACH = 0.95;       // a vampire's arm
export const PICKUP = 1.4;

const FLAT = t => t === T.DECK || t === T.BRIDGE || t === T.TUNNEL || t === T.TOWER || t === T.TURRET || t === T.NET;
export const UF = 0.1, CEIL = 0.12;                    // a catacomb's floor height, and how thick the floor above it is
export const POST_H = [1.7, 1.0, 0.5];                 // room needed standing, crouched, on your belly
export const POST_SPEED = [1, 0.55, 0.3];
export const POST_EYE = [1.62, 0.95, 0.32];
const EYE = [1.5, 0.9, 0.3], BODY = [1.3, 0.8, 0.25], ZONE = [1, 0.62, 0.3];
const postureFor = room => (room >= POST_H[0] ? 0 : room >= POST_H[1] ? 1 : 2);
const SLOPE = t => t === T.RAMP || t === T.SLIDE;
const NARROW = t => t === T.BEAM || t === T.STUMPS;

// =============================== field ===============================

function nb(F, c, d) {
  const x = c % F.w + DX[d], z = ((c / F.w) | 0) + DZ[d];
  return (x < 0 || z < 0 || x >= F.w || z >= F.h) ? -1 : z * F.w + x;
}

export function cellAt(F, x, z) {
  const cx = Math.floor((x - F.ox) / CELL), cz = Math.floor((z - F.oz) / CELL);
  return (cx < 0 || cz < 0 || cx >= F.w || cz >= F.h) ? -1 : cz * F.w + cx;
}

export const cellX = (F, c) => F.ox + (c % F.w + 0.5) * CELL;
export const cellZ = (F, c) => F.oz + (((c / F.w) | 0) + 0.5) * CELL;

// Height of the surface you would stand on at (x, z). Sets F.sWood (is it wood?)
// and F.sCell (which cell). Ground is height 0 and never wood.
// Give y, the height of the feet asking, and a deck with catacombs under it answers with
// whichever floor those feet are on or over: then F.sLayer says which catacomb (-1 for the
// deck itself) and F.sCeil how high the ceiling is.
export function surfH(F, x, z, y) {
  const gx = (x - F.ox) / CELL, gz = (z - F.oz) / CELL;
  const cx = Math.floor(gx), cz = Math.floor(gz);
  F.sWood = false; F.sCell = -1; F.sLayer = -1; F.sCeil = 1e9;
  if (cx < 0 || cz < 0 || cx >= F.w || cz >= F.h) return 0;
  const c = cz * F.w + cx, t = F.t[c];
  F.sCell = c;
  if (!t || t === T.BARS) return 0;
  if (t === T.SWING) {                                   // the tire is a perch
    if (Math.hypot(gx - cx - 0.5, gz - cz - 0.5) * CELL <= 0.36) { F.sWood = true; return 0.9; }
    return 0;
  }
  if (y !== undefined && F.fl[c]) {
    const fl = F.fl[c];
    for (let k = 0; k < fl.length; k++) {
      const next = F.ct[c][k];
      if (y < next - CEIL - 0.3) { F.sWood = true; F.sLayer = k; F.sCeil = next - CEIL; return fl[k]; }
    }
  }
  if (FLAT(t)) { F.sWood = true; return F.l[c] * LVL; }
  if (SLOPE(t)) {
    const fx = gx - cx, fz = gz - cz, r = F.r[c];
    const u = r === 0 ? 1 - fz : r === 1 ? fx : r === 2 ? fz : 1 - fx;
    F.sWood = true;
    return F.hB[c] + (F.hF[c] - F.hB[c]) * u;
  }
  if (NARROW(t)) {
    const lat = ((F.r[c] & 1) ? gz - cz : gx - cx) - 0.5;
    if (Math.abs(lat) * CELL <= (t === T.BEAM ? 0.22 : 0.4)) { F.sWood = true; return F.l[c] * LVL; }
    return 0;
  }
  F.sWood = true;
  return (F.l[c] + 4) * LVL;     // hut: solid. Nobody walks onto it, but a climber can stand on top
}

function edgeH(F, c, d) {
  if (F.t[c] === T.BARS) {                               // monkey bars: you hang with your feet at deck height, and only along them
    F.sWood = (d & 1) === (F.r[c] & 1); F.sCell = c;
    return F.sWood ? F.l[c] * LVL : 0;
  }
  return surfH(F, F.ox + (c % F.w + 0.5 + DX[d] * 0.46) * CELL, F.oz + (((c / F.w) | 0) + 0.5 + DZ[d] * 0.46) * CELL);
}

export function compileField(f) {
  const w = f.w, h = f.h, n = w * h;
  const F = {
    f, w, h, n, ox: -w * CELL / 2, oz: -h * CELL / 2, bx: w * CELL / 2 + 4, bz: h * CELL / 2 + 4,
    t: f.t, l: f.l, r: f.r, u: f.u || new Uint8Array(n), fl: new Array(n).fill(null), ct: new Array(n).fill(null), hatch: new Uint8Array(n),
    uopen: new Uint8Array(n * 8), unode: new Int16Array(n * 2).fill(-1), sLayer: -1, sCeil: 1e9,
    hB: new Float32Array(n), hF: new Float32Array(n), slide: new Uint8Array(n),
    rail: new Uint8Array(n * 4), railBase: new Float32Array(n * 4), trun: new Int16Array(n),
    node: new Int16Array(n).fill(-1), nodes: [], entries: [], sWood: false, sCell: -1, stats: null,
  };
  const { t, l, r } = F;
  // catacombs: floors under a deck. Lower one just above the mulch; upper one half way up, under tall decks only.
  for (let c = 0; c < n; c++) {
    const bits = F.u[c];
    if (!(bits & 3) || !canHaveCatacomb(t[c], l[c])) continue;
    // ct is the top of the slab over each room. Under a tall deck the lower room always stops at
    // the half-way floor, whether or not there is an upper room: nobody stands up down there.
    const fl = [], ct = [], top = l[c] * LVL, mid = (top + UF) / 2;
    if (bits & U.LOWER) { fl.push(UF); ct.push(l[c] >= 4 ? mid : top); }
    if ((bits & U.UPPER) && l[c] >= 4) { fl.push(mid); ct.push(top); }
    if (fl.length) { F.fl[c] = fl; F.ct[c] = ct; F.hatch[c] = bits & U.HATCH ? 1 : 0; }
  }
  // slopes: a ramp climbs from its back neighbour to its front one; a slide drops the same way
  for (let c = 0; c < n; c++) if (t[c] === T.RAMP) {
    const fr = nb(F, c, r[c]);
    F.hF[c] = fr >= 0 && FLAT(t[fr]) ? l[fr] * LVL : l[c] * LVL;
  }
  for (let pass = 0; pass < 3; pass++) for (let c = 0; c < n; c++) if (t[c] === T.RAMP) {
    const bk = nb(F, c, (r[c] + 2) & 3);
    F.hB[c] = bk < 0 ? 0 : FLAT(t[bk]) ? l[bk] * LVL : (t[bk] === T.RAMP && r[bk] === r[c]) ? F.hF[bk] : NARROW(t[bk]) && (r[bk] & 1) === (r[c] & 1) ? l[bk] * LVL : 0;
  }
  for (let c = 0; c < n; c++) if (t[c] === T.SLIDE) {
    const fr = nb(F, c, r[c]), bk = nb(F, c, (r[c] + 2) & 3);
    F.hB[c] = bk >= 0 && FLAT(t[bk]) ? l[bk] * LVL : l[c] * LVL;
    F.hF[c] = fr >= 0 && FLAT(t[fr]) ? l[fr] * LVL : 0;
    F.slide[c] = F.hB[c] > F.hF[c] + 0.2 ? 1 : 0;
  }
  // railings. 1 picket rail, 2 tunnel wall, 3 battlement, 4 rope
  for (let c = 0; c < n; c++) {
    const tc = t[c];
    if (!FLAT(tc) && !SLOPE(tc)) continue;
    for (let d = 0; d < 4; d++) {
      const my = edgeH(F, c, d);
      const nc = nb(F, c, d);
      let nh = 0, nW = false, nt = 0;
      if (nc >= 0) { nt = t[nc]; nh = edgeH(F, nc, (d + 2) & 3); nW = F.sWood; }
      F.railBase[c * 4 + d] = my;
      if (nt === T.WALL) continue;
      const drop = my - nh, perp = (d & 1) !== (r[c] & 1);
      let rt = 0;
      if (tc === T.BRIDGE && perp) rt = 4;
      else if (tc === T.TUNNEL && perp) rt = 2;
      else if (tc === T.TURRET) { if (!(nW && Math.abs(drop) <= LVL + 0.01)) rt = 3; }
      else if (tc === T.SLIDE && perp) rt = 1;
      else if (tc === T.RAMP && perp) { if (Math.max(F.hB[c], F.hF[c]) - nh >= 3 * LVL - 0.01) rt = 1; }
      else if (drop >= 3 * LVL - 0.01) rt = 1;
      F.rail[c * 4 + d] = rt;
    }
  }
  // tunnel runs, for line of sight
  let run = 0;
  for (let c = 0; c < n; c++) if (t[c] === T.TUNNEL && !F.trun[c]) {
    run++;
    const st = [c]; F.trun[c] = run;
    while (st.length) {
      const k = st.pop();
      for (const d of (r[k] & 1) ? [1, 3] : [0, 2]) {
        const m = nb(F, k, d);
        if (m >= 0 && t[m] === T.TUNNEL && !F.trun[m] && (r[m] & 1) === (r[k] & 1)) { F.trun[m] = run; st.push(m); }
      }
    }
  }
  buildNav(F);
  return F;
}

function railBlocks(F, c, d, y) {
  const rt = F.rail[c * 4 + d];
  if (!rt) return false;
  const base = F.railBase[c * 4 + d];
  return y > base - 1.1 && y < base + (rt === 2 ? 1.9 : rt === 3 ? 1.15 : 1.0);
}

export function barrier(F, c0, c1, d, y) {
  return (c0 >= 0 && railBlocks(F, c0, d, y)) || (c1 >= 0 && railBlocks(F, c1, (d + 2) & 3, y));
}

function buildNav(F) {
  const { n, t } = F, nodes = F.nodes;
  for (let c = 0; c < n; c++) {
    if (!(FLAT(t[c]) || SLOPE(t[c]) || NARROW(t[c]) || t[c] === T.BARS)) continue;
    const x = cellX(F, c), z = cellZ(F, c);
    F.node[c] = nodes.length;
    nodes.push({ i: nodes.length, c, x, z, y: t[c] === T.BARS ? F.l[c] * LVL + 0.05 : surfH(F, x, z), flat: FLAT(t[c]), narrow: NARROW(t[c]) || t[c] === T.BARS, under: false, hide: t[c] === T.TUNNEL ? 2 : (t[c] === T.TOWER || t[c] === T.TURRET) ? 1 : 0, out: [], comp: -1, dead: false });
  }
  const hasEdge = (a, b) => nodes[a].out.some(e => e.to === b);
  for (const a of nodes) for (let d = 0; d < 4; d++) {
    const c = a.c, m = nb(F, c, d);
    if (m < 0 || F.node[m] < 0) continue;
    const ea = edgeH(F, c, d), aW = F.sWood, eb = edgeH(F, m, (d + 2) & 3), bW = F.sWood;
    if (!aW || !bW) continue;
    if (F.rail[c * 4 + d] || F.rail[m * 4 + ((d + 2) & 3)]) continue;
    if (F.slide[m] && d !== F.r[m]) continue;
    if (F.slide[c] && d !== F.r[c]) continue;
    if (eb - ea > STEP) continue;
    let cost = 1;
    if (SLOPE(t[m])) cost += Math.abs(F.hF[m] - F.hB[m]) * 0.6;
    if (t[m] === T.BRIDGE) cost += 0.25;
    if (NARROW(t[m])) cost += 0.4;
    if (t[m] === T.BARS) cost += 1.5;
    if (t[m] === T.NET) cost += 1.2;
    if (ea - eb > STEP) cost += 0.5;
    a.out.push({ to: F.node[m], cost, jump: false, d });
  }
  // jumps over a one-cell gap
  for (const a of nodes) for (let d = 0; d < 4; d++) {
    const c = a.c, m = nb(F, c, d);
    if (m < 0) continue;
    const far = nb(F, m, d);
    if (far < 0 || F.node[far] < 0 || F.slide[c] || F.slide[far] || t[m] === T.WALL) continue;
    if (F.node[m] >= 0 && hasEdge(a.i, F.node[m])) continue;
    const ea = edgeH(F, c, d), aW = F.sWood, eb = edgeH(F, far, (d + 2) & 3), bW = F.sWood;
    if (!aW || !bW) continue;
    if (F.rail[c * 4 + d] || F.rail[far * 4 + ((d + 2) & 3)] || F.rail[m * 4 + d] || F.rail[m * 4 + ((d + 2) & 3)]) continue;
    if (t[m] === T.BARS) continue;
    if (t[m] !== T.SWING && surfH(F, cellX(F, m), cellZ(F, m)) > Math.min(ea, eb) - 0.2 && F.sWood) continue;   // a swing in the gap can be cleared
    if (eb > ea + 0.3 || ea - eb > 1.3) continue;
    a.out.push({ to: F.node[far], cost: 3.2, jump: true, d });
  }
  // the catacombs: a node for every floor, joined to the floors next door, to any deck or ramp
  // that meets it within a step (a doorway), and up and down through hatches
  const upperCount = nodes.length;
  for (let c = 0; c < n; c++) {
    const fl = F.fl[c]; if (!fl) continue;
    for (let k = 0; k < fl.length; k++) {
      const room = F.ct[c][k] - CEIL - fl[k];
      F.unode[c * 2 + k] = nodes.length;
      nodes.push({ i: nodes.length, c, k, x: cellX(F, c), z: cellZ(F, c), y: fl[k], flat: false, narrow: false, under: true, room, hide: 1.5, out: [], comp: -1, dead: false });
    }
  }
  const crawl = room => (room >= POST_H[0] ? 1 : room >= POST_H[1] ? 1.8 : 3.2);
  for (let c = 0; c < n; c++) {
    const fl = F.fl[c]; if (!fl) continue;
    for (let k = 0; k < fl.length; k++) {
      const me = nodes[F.unode[c * 2 + k]];
      for (let d = 0; d < 4; d++) {
        const m = nb(F, c, d); if (m < 0) continue;
        let joined = false;
        if (F.fl[m]) for (let k2 = 0; k2 < F.fl[m].length; k2++) if (Math.abs(F.fl[m][k2] - fl[k]) <= STEP) {
          const o = nodes[F.unode[m * 2 + k2]];
          me.out.push({ to: o.i, cost: crawl(Math.min(me.room, o.room)), jump: false, d }); joined = true;
        }
        if (!joined && F.node[m] >= 0 && t[m] !== T.BARS) {
          const eh = edgeH(F, m, (d + 2) & 3);
          const eW = F.sWood, inK = eW && (surfH(F, cellX(F, c), cellZ(F, c), eh), F.sLayer === k);
          if (inK && Math.abs(eh - fl[k]) <= STEP && !F.rail[m * 4 + ((d + 2) & 3)] && !(F.slide[m])) {
            const o = nodes[F.node[m]];
            me.out.push({ to: o.i, cost: 1, jump: false, d }); o.out.push({ to: me.i, cost: crawl(me.room), jump: false, d: (d + 2) & 3 }); joined = true;
          }
        }
        if (joined) F.uopen[(c * 4 + d) * 2 + k] = 1;
      }
    }
    if (F.hatch[c]) {
      const chain = fl.map((_, k) => F.unode[c * 2 + k]).concat([F.node[c]]);
      for (let i = 0; i + 1 < chain.length; i++) { nodes[chain[i]].out.push({ to: chain[i + 1], cost: 2.5, jump: false, hatch: true }); nodes[chain[i + 1]].out.push({ to: chain[i], cost: 2.5, jump: false, hatch: true }); }
    }
  }
  F.upN = upperCount;
  // a slide with no way off its bottom is a trap, not a route
  for (const a of nodes) if (!a.under && SLOPE(t[a.c]) && F.slide[a.c] && !a.out.length) a.dead = true;
  for (const a of nodes) a.out = a.out.filter(e => !nodes[e.to].dead);
  // connected groups
  let comps = 0; const size = [];
  for (const a of nodes) {
    if (a.comp >= 0 || a.dead) continue;
    a.comp = comps; let cnt = 0; const st = [a.i];
    while (st.length) {
      const k = st.pop(); cnt++;
      for (const e of nodes[k].out) if (nodes[e.to].comp < 0) { nodes[e.to].comp = comps; st.push(e.to); }
      for (const b of nodes) if (b.comp < 0 && !b.dead && b.out.some(e => e.to === k)) { b.comp = comps; st.push(b.i); }
    }
    size.push(cnt); comps++;
  }
  let main = 0; for (let i = 1; i < size.length; i++) if (size[i] > size[main]) main = i;
  F.mainComp = main;
  // how much of the field can you walk to from each cell? A slide into a dead-end pocket scores low.
  F.maxReach = 0;
  const mark = new Int32Array(nodes.length).fill(-1);
  for (const a of nodes) {
    if (a.dead) { a.reach = 0; continue; }
    let cnt = 0; const st = [a.i]; mark[a.i] = a.i;
    while (st.length) { const k = st.pop(); cnt++; for (const e of nodes[k].out) if (mark[e.to] !== a.i) { mark[e.to] = a.i; st.push(e.to); } }
    a.reach = cnt; if (cnt > F.maxReach) F.maxReach = cnt;
  }
  for (const a of nodes) a.open = a.reach >= F.maxReach * 0.5;
  // places where someone on the ground can get back onto wood
  for (const a of nodes) {
    if (a.dead || a.under) continue;
    for (let d = 0; d < 4; d++) {
      const c = a.c, m = nb(F, c, d);
      if (m >= 0 && (t[m] === T.WALL || F.node[m] >= 0 && !NARROW(t[m]))) continue;
      const ea = edgeH(F, c, d);
      if (!F.sWood || ea > SCRAMBLE || F.rail[c * 4 + d]) continue;
      if (m >= 0 && edgeH(F, m, (d + 2) & 3) > 0.3) continue;
      F.entries.push({ node: a.i, gx: a.x + DX[d] * (CELL * 0.5 + 0.5), gz: a.z + DZ[d] * (CELL * 0.5 + 0.5), wx: a.x + DX[d] * (CELL * 0.5 - 0.4), wz: a.z + DZ[d] * (CELL * 0.5 - 0.4) });
    }
  }
  const all = nodes.filter(a => !a.dead), live = all.filter(a => !a.under), crypt = all.filter(a => a.under);
  const upMain = live.filter(a => a.comp === main).length;
  F.stats = {
    wood: live.length, groups: new Set(live.map(a => a.comp)).size, mainSize: upMain,
    mainFrac: live.length ? upMain / live.length : 0,
    crypt: crypt.length, sealed: crypt.filter(a => !a.open || a.comp !== main).length,
    spawn: live.filter(a => a.flat && a.open).length,
    pockets: live.filter(a => !a.open && a.comp === main).length,
    entries: F.entries.length,
    deadSlides: nodes.filter(a => a.dead).length,
    groundSlides: nodes.filter(a => !a.under && F.slide[a.c] && F.hF[a.c] < 0.2).length,
  };
}

// The checks the designer shows before a field is played.
export function fieldProblems(F, players) {
  const s = F.stats, out = [];
  if (s.spawn < players) out.push({ fatal: true, text: `Only ${s.spawn} flat deck cells are joined up. ${players} players need at least ${players}; aim for 40 or more.` });
  else if (s.wood < 40) out.push({ fatal: false, text: `Just ${s.wood} cells of wood. Games on small fields end fast.` });
  if (!s.entries) out.push({ fatal: true, text: 'Nothing is low enough to climb back onto from the ground. Add a deck at level 1 or 2, or a ramp down to the mulch.' });
  if (s.groups > 1 && s.wood - s.mainSize > 0) out.push({ fatal: false, text: `${s.wood - s.mainSize} cells in ${s.groups - 1} separate group${s.groups > 2 ? 's' : ''} can only be reached over the ground. Fine for Bat, lonely otherwise.` });
  if (s.pockets) out.push({ fatal: false, text: `${s.pockets} cell${s.pockets > 1 ? 's are' : ' is'} a one-way pocket: easy to drop into, no way out but over the ground.` });
  if (s.sealed) out.push({ fatal: false, text: `${s.sealed} catacomb cell${s.sealed > 1 ? 's have' : ' has'} no way in. Put a hatch above, or a low deck or ramp foot beside ${s.sealed > 1 ? 'them' : 'it'}.` });
  if (s.groundSlides) out.push({ fatal: false, text: `${s.groundSlides} slide${s.groundSlides > 1 ? 's end' : ' ends'} in the mulch. Riders are stunned at the bottom.` });
  return out;
}

export function generatePlayable(seed) {
  for (let k = 0; k < 60; k++) {
    const f = generateField(seed + k * 7919);
    let F = compileField(f);
    if (F.stats.sealed) {                                  // a crawl nobody can get into is no use: fill it in
      for (const nd of F.nodes) if (nd.under && (!nd.open || nd.comp !== F.mainComp)) f.u[nd.c] &= nd.k === 0 && (f.u[nd.c] & U.LOWER) ? ~U.LOWER : ~U.UPPER;
      for (let c = 0; c < f.u.length; c++) if (!(f.u[c] & 3)) f.u[c] = 0;
      F = compileField(f);
    }
    const s = F.stats;
    if (s.mainFrac >= 0.97 && s.wood >= 190 && s.spawn >= 120 && s.entries >= 3 && !s.pockets && !s.sealed) return f;
  }
  return generateField(seed);
}

// Which catacomb, if any, is a point inside?
function spaceOf(F, c, y) {
  const fl = c >= 0 ? F.fl[c] : null;
  if (!fl) return -1;
  for (let k = 0; k < fl.length; k++) if (y >= fl[k] - 0.05 && y < F.ct[c][k] - CEIL) return k;
  return -1;
}

// Can an eye at a see a point at b? Decks are solid underneath, tunnels hide what is inside,
// and a catacomb can only be seen into or out of through its doorways.
export function los(F, ax, ay, az, bx, by, bz) {
  const dx = bx - ax, dy = by - ay, dz = bz - az;
  const n = Math.max(1, Math.ceil(Math.hypot(dx, dz) / 0.45));
  const ca = cellAt(F, ax, az), cb = cellAt(F, bx, bz);
  const ra = ca >= 0 ? F.trun[ca] : 0, rb = cb >= 0 ? F.trun[cb] : 0;
  let pc = ca, pk = spaceOf(F, ca, ay);
  for (let i = 1; i <= n; i++) {
    const s = i / n, y = ay + dy * s;
    const h = surfH(F, ax + dx * s, az + dz * s), c = F.sCell, k = spaceOf(F, c, y);
    if (c !== pc || k !== pk) {
      if (pk >= 0 || k >= 0) {
        if (c === pc || c < 0 || pc < 0) return false;             // through a floor, or out through the skirting
        const sx = c % F.w - pc % F.w, sz = ((c / F.w) | 0) - ((pc / F.w) | 0);
        if (Math.abs(sx) + Math.abs(sz) !== 1) return false;
        const d = sx === 1 ? 1 : sx === -1 ? 3 : sz === 1 ? 2 : 0;
        if ((pk >= 0 && !F.uopen[(pc * 4 + d) * 2 + pk]) || (k >= 0 && !F.uopen[(c * 4 + ((d + 2) & 3)) * 2 + k])) return false;
      }
      pc = c; pk = k;
    }
    if (k >= 0 || i === n) continue;
    if (c >= 0 && F.t[c] === T.TUNNEL && F.trun[c] !== ra && F.trun[c] !== rb) { if (y < h + 1.75) return false; continue; }
    if (y < h - 0.05) return false;
  }
  return true;
}

// =============================== movement ===============================

// Feet at a.y cross from cell c0 (catacomb k0, or -1 for on top) toward d into cell c1.
// Which level do they arrive on? A catacomb's index, -1 for the deck, -2 for no way through.
function arrive(F, a, c0, k0, c1, d, tol) {
  const fl1 = c1 >= 0 ? F.fl[c1] : null, back = (d + 2) & 3;
  if (k0 >= 0) {                                           // inside: out only through a doorway
    if (!F.uopen[(c0 * 4 + d) * 2 + k0]) return -2;
    if (fl1) { const y = F.fl[c0][k0]; for (let k = 0; k < fl1.length; k++) if (Math.abs(fl1[k] - y) <= STEP && F.uopen[(c1 * 4 + back) * 2 + k]) return k; }
    return -1;
  }
  if (!fl1) return -1;
  let k = -1;
  for (let i = 0; i < fl1.length; i++) if (a.y < F.ct[c1][i] - CEIL - 0.3) { k = i; break; }
  // skirting on this side makes it just the side of a deck. So does a deck low enough to step
  // onto, unless you are down on your belly to slide in under it.
  if (k < 0 || !F.uopen[(c1 * 4 + back) * 2 + k]) return -1;
  if ((a.post || 0) < 2 && F.l[c1] * LVL <= a.y + tol) return -1;
  return k;
}
const layerOf = (F, a, c) => (a.layer >= 0 && c >= 0 && F.fl[c] && a.layer < F.fl[c].length ? a.layer : -1);
// For anyone put somewhere without walking there: work out the level from the height alone.
export function relayer(F, a) { surfH(F, a.x, a.z, a.y + 0.01); a.layer = F.sLayer; }

function tryAxis(F, a, dx, dz) {
  if (!dx && !dz) return true;
  const nx = a.x + dx, nz = a.z + dz;
  const lx = nx + Math.sign(dx) * AGENT_R, lz = nz + Math.sign(dz) * AGENT_R;
  const c0 = cellAt(F, a.x, a.z), c1 = cellAt(F, lx, lz), cN = cellAt(F, nx, nz);
  const tol = a.ghost ? 9 : a.grounded ? (a.onWood ? STEP : SCRAMBLE) : 0.12;
  const d = dx > 0 ? 1 : dx < 0 ? 3 : dz > 0 ? 2 : 0;
  const k0 = layerOf(F, a, c0);
  let k1 = k0;
  if (c1 !== c0) {
    k1 = arrive(F, a, c0, k0, c1, d, tol);
    if (k1 === -2) return false;
    if (k0 < 0 && k1 < 0 && barrier(F, c0, c1, d, a.y + (a.hang ? 0.55 : 0))) return false;   // hanging by the hands, legs swing over a rail
  }
  const hs = k1 >= 0 ? F.fl[c1][k1] : surfH(F, lx, lz), room = k1 >= 0 ? F.ct[c1][k1] - CEIL - hs : 1e9;
  if (hs > a.y + tol) return false;
  if (!a.ghost && room < POST_H[a.post || 0]) { a.duck = 0.4; return false; }   // too low: get down first
  if (Math.abs(nx) > F.bx || Math.abs(nz) > F.bz) return false;
  if (cN !== c0) {                                         // the body itself crosses over: this is where the level changes
    const kN = cN === c1 ? k1 : arrive(F, a, c0, k0, cN, d, tol);
    if (kN === -2) return false;
    a.layer = kN;
  }
  a.x = nx; a.z = nz;
  return true;
}

// Move with wish velocity (wx, wz) for dt seconds. Shared by players and bots.
export function moveAgent(F, a, wx, wz, dt, jump) {
  const c = cellAt(F, a.x, a.z), pf = POST_SPEED[a.post || 0] * (a.onBars ? 0.5 : 1);
  wx *= pf; wz *= pf;
  if (a.post > 0 || a.onBars) jump = false;
  if (c >= 0 && a.grounded) {
    const t = F.t[c];
    if (F.slide[c] && a.onWood) { const r = F.r[c]; wx = DX[r] * 5.5 + wx * 0.15; wz = DZ[r] * 5.5 + wz * 0.15; }
    else if (t === T.BRIDGE) { wx *= 0.8; wz *= 0.8; }
    else if (t === T.NET && a.layer < 0) { wx *= 0.42; wz *= 0.42; }             // a preacher trap: netting underfoot
    else if (t === T.RAMP && Math.abs(F.hF[c] - F.hB[c]) > 1.05 && a.onWood) { wx *= 0.6; wz *= 0.6; }
  }
  a.vx = wx; a.vz = wz;
  if (jump && a.grounded) { a.vy = JUMP_V; a.grounded = false; a.jumped = true; }
  if (!tryAxis(F, a, wx * dt, 0)) a.vx = 0;
  if (!tryAxis(F, a, 0, wz * dt)) a.vz = 0;
  // monkey bars: with a hand free you catch them and hang, feet at deck height, nothing underfoot
  const cb = cellAt(F, a.x, a.z);
  if (cb >= 0 && F.t[cb] === T.BARS && a.autoHang !== false && a.stun <= 0 && !(a.barsOff > 0)) {
    const lat = Math.abs((((F.r[cb] & 1) ? (a.z - F.oz) : (a.x - F.ox)) / CELL) % 1 - 0.5) * CELL, hy = F.l[cb] * LVL + 0.05;
    if (lat <= 0.42 && (a.onBars || Math.abs(a.y - hy) < 0.75)) { a.onBars = true; a.y = hy; a.vy = 0; a.grounded = false; a.onWood = false; a.layer = -1; return; }
  }
  a.onBars = false;
  settle(F, a, dt);
}

function settle(F, a, dt) {
  const c = cellAt(F, a.x, a.z);
  let g, wood;
  if (layerOf(F, a, c) >= 0) { g = F.fl[c][a.layer]; wood = true; a.room = F.ct[c][a.layer] - CEIL - g; }
  else { a.layer = -1; g = surfH(F, a.x, a.z); wood = F.sWood; a.room = 1e9; }
  if (a.grounded) {
    if (g >= a.y || a.y - g <= STEP + 0.05) a.y = g;
    else { a.grounded = false; a.vy = 0; }
  }
  if (!a.grounded) {
    a.vy -= GRAV * dt; a.y += a.vy * dt;
    if (a.y <= g) { a.y = g; a.vy = 0; a.grounded = true; }
  }
  a.onWood = a.grounded && wood;
}

// =============================== path finding ===============================

export function dijkstra(F, srcs, costs, wantPrev) {
  const nodes = F.nodes, n = nodes.length;
  const dist = new Float64Array(n).fill(Infinity);
  const prev = wantPrev ? new Int16Array(n).fill(-1) : null;
  const hk = [], hv = [];
  const push = (k, v) => {
    let i = hk.length; hk.push(k); hv.push(v);
    while (i > 0) { const p = (i - 1) >> 1; if (hk[p] <= k) break; hk[i] = hk[p]; hv[i] = hv[p]; i = p; }
    hk[i] = k; hv[i] = v;
  };
  const pop = () => {
    const v = hv[0], lk = hk.pop(), lv = hv.pop(), m = hk.length;
    if (m) {
      let i = 0;
      for (;;) { let ch = i * 2 + 1; if (ch >= m) break; if (ch + 1 < m && hk[ch + 1] < hk[ch]) ch++; if (hk[ch] >= lk) break; hk[i] = hk[ch]; hv[i] = hv[ch]; i = ch; }
      hk[i] = lk; hv[i] = lv;
    }
    return v;
  };
  for (let i = 0; i < srcs.length; i++) { const s = srcs[i]; if (s < 0) continue; const c0 = costs ? costs[i] : 0; if (c0 < dist[s]) { dist[s] = c0; push(c0, s); } }
  while (hk.length) {
    const k = hk[0], u = pop();
    if (k > dist[u]) continue;
    for (const e of nodes[u].out) {
      const nd = k + e.cost;
      if (nd < dist[e.to]) { dist[e.to] = nd; if (prev) prev[e.to] = u; push(nd, e.to); }
    }
  }
  return { dist, prev };
}

export function nodeOf(F, x, z, y) {
  const c = cellAt(F, x, z);
  if (y !== undefined && c >= 0 && F.fl[c]) { surfH(F, x, z, y); if (F.sLayer >= 0) return F.unode[c * 2 + F.sLayer]; }
  if (c >= 0 && F.node[c] >= 0 && !F.nodes[F.node[c]].dead) return F.node[c];
  let best = -1, bd = 2.6 * 2.6;
  for (const nd of F.nodes) { if (nd.dead || nd.under) continue; const d = (nd.x - x) ** 2 + (nd.z - z) ** 2; if (d < bd) { bd = d; best = nd.i; } }
  return best;
}

// Turn a list of nodes into points to walk through. Narrow pieces and jumps
// get an extra point so nobody cuts a corner over open ground.
function waypoints(F, from, path, rng, skill) {
  const wps = []; let u = from;
  for (const v of path) {
    const A = F.nodes[u], Bn = F.nodes[v];
    const e = A.out.find(o => o.to === v);
    if (e && e.jump) {
      wps.push({ x: A.x, z: A.z, jump: false });
      wps.push({ x: Bn.x, z: Bn.z, jump: true });
    } else if (e && e.hatch) {
      wps.push({ x: A.x, z: A.z, jump: false });
      wps.push({ x: Bn.x, z: Bn.z, jump: false, hatch: true, toY: Bn.y, under: Bn.under });
    } else {
      const bars = F.t[A.c] === T.BARS || F.t[Bn.c] === T.BARS;
      if (!A.under && !Bn.under && (A.narrow || Bn.narrow || SLOPE(F.t[A.c]) || SLOPE(F.t[Bn.c]))) wps.push({ x: (A.x + Bn.x) / 2, z: (A.z + Bn.z) / 2, jump: false, bars });
      wps.push({ x: Bn.x, z: Bn.z, jump: false, bars, under: Bn.under });
    }
    u = v;
  }
  return wps;
}

// =============================== game ===============================

const dist2 = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);
const angDiff = (a, b) => { let d = a - b; while (d > Math.PI) d -= 2 * Math.PI; while (d < -Math.PI) d += 2 * Math.PI; return d; };
// is b within `deg` degrees of the way a is facing?
function facing(a, b, deg) {
  const want = Math.atan2(b.x - a.x, b.z - a.z);
  return Math.abs(angDiff(want, a.yaw)) <= deg * Math.PI / 180;
}
export const functional = a => (a.held.length === 1 ? a.held[0] : null);   // the two-weapon rule
const holds = (a, kind) => { const w = functional(a); return w && w.kind === kind ? w : null; };

const SKILL = {
  easy: { speed: 0.9, jump: 0.88, react: 0.7, stake: 0.45 },
  normal: { speed: 1, jump: 0.95, react: 0.5, stake: 0.62 },
  hard: { speed: 1.07, jump: 0.985, react: 0.34, stake: 0.8 },
};

export function createGame(F, opts, seed) {
  const rng = mulberry(seed);
  const N = Math.max(5, Math.min(14, opts.players | 0));
  const g = {
    F, opts, rng, N, t: 0, phase: 'deal', agents: [], weapons: [], events: [], vis: new Uint8Array(N * N),
    percT: 0, count: null, lastCount: -99, over: null, sunriseT: 0, sunriseOf: -1, uniformT: 0, uniformDelay: 6 + rng() * 6,
    mes: null, skill: SKILL[opts.skill] || SKILL.normal, startHumans: N - 1, sight: SIGHT[opts.dark] || SIGHT.dark,
  };
  const humans = opts.botsOnly ? 0 : Math.max(1, Math.min(N, opts.humans | 0 || 1));
  g.humans = humans;
  const pool = F.nodes.filter(nd => nd.flat && !nd.dead && nd.open);
  for (let i = pool.length - 1; i > 0; i--) { const j = (rng() * (i + 1)) | 0; [pool[i], pool[j]] = [pool[j], pool[i]]; }
  const spots = [];
  for (let gap = 5; spots.length < N && gap >= 0; gap -= 1.25)
    for (const nd of pool) { if (spots.length >= N) break; if (!spots.includes(nd) && spots.every(s => dist2(s, nd) >= gap)) spots.push(nd); }
  while (spots.length < N) spots.push(pool[(rng() * pool.length) | 0]);
  const nums = Array.from({ length: N }, (_, i) => i + 1);
  for (let i = N - 1; i > 0; i--) { const j = (rng() * (i + 1)) | 0; [nums[i], nums[j]] = [nums[j], nums[i]]; }
  for (let i = 0; i < N; i++) {
    const nd = spots[i];
    g.agents.push({
      id: i, num: nums[i], isPlayer: i < humans, name: (opts.names && opts.names[i]) || '', look: (opts.looks && opts.looks[i]) || null, tp: 0, role: 'human', ghost: false,
      x: nd.x, y: nd.y, z: nd.z, vx: 0, vy: 0, vz: 0, yaw: rng() * 6.283, grounded: true, onWood: true, jumped: false,
      stun: 0, groundFree: 0, grace: 0, held: [], powers: { bat: false, snatch: false, mes: false },
      flee: 0, fleeX: 0, fleeZ: 0, bat: null, shield: false, windup: 0, windTarget: -1, reachT: 0, ward: null,
      know: new Uint8Array(N), seenT: new Float32Array(N).fill(-99), seenX: new Float32Array(N), seenZ: new Float32Array(N), seenY: new Float32Array(N),
      post: 0, layer: -1, room: 1e9, onBars: false, autoHang: true, barsOff: 0, duck: 0, stam: 1, winded: false, running: false, sneak: false, toWood: null, cling: null,
      windSnatch: false, waveT: 0, tossLock: new Map(), tags: 0, stakes: 0, haunt: -1, sayCd: 0, presentT: 0, presentTo: -1, tipCd: 0,
      speed: 3.2, moving: false,
      ai: { think: rng() * 0.4, wps: null, wi: 0, mode: 'idle', face: -1, hold: false, direct: -1, entry: null, stage: 0, stuckT: 0, lx: nd.x, lz: nd.z, wander: 0, shieldT: 0, mesCd: 0, stuckN: 0, hideUntil: 0, wardT: 0, crossT: 0, noJump: 0, backOff: 0, fleeTo: -1, strandT: 0, crossUntil: 0 },
    });
  }
  let head = (rng() * N) | 0;
  if (humans === 1) {
    if (opts.startAs === 'vampire') head = 0;
    else if (opts.startAs === 'human') head = 1 + ((rng() * (N - 1)) | 0);
  }
  g.head = head;
  const stakes = N > 10 ? 3 : 2, crosses = N > 10 ? 2 : 1;
  for (let i = 0; i < stakes + crosses; i++) {
    const w = { id: i, kind: i < stakes ? 'stake' : 'cross', x: 0, y: 0, z: 0, holder: null, hand: 0, fly: null, node: -1 };
    const s = randomSpot(g, 0, 0, 0, 99);
    w.x = s.x; w.y = s.y; w.z = s.z; w.node = nodeOf(F, w.x, w.z, w.y);
    g.weapons.push(w);
  }
  g.ht = opts.hightower === true ? 'you' : opts.hightower || 'off';
  g.playAt = DEAL_T + HIDE_T + CALL_T; g.called = false; g.tower = null;
  if (g.ht === 'npc') setupTower(g);
  return g;
}

// Hightower, computer players' edition: one of them screams the question, the nearest
// other one answers, and the two climb to the highest spot they can both reach in time,
// face each other and raise clasped hands. Who they are has nothing to do with who drew
// the vampire card: that is the gamble.
function setupTower(g) {
  const F = g.F, bots = g.agents.filter(a => !a.isPlayer);
  if (bots.length < 2) return;
  const a = bots[(g.rng() * bots.length) | 0], na = nodeOf(F, a.x, a.z, a.y);
  const da = dijkstra(F, [na], null, false).dist;
  let b = null, bd = Infinity;
  for (const o of bots) { if (o === a) continue; const d = da[nodeOf(F, o.x, o.z, o.y)]; if (d < bd) { bd = d; b = o; } }
  if (!b) return;
  const db = dijkstra(F, [nodeOf(F, b.x, b.z, b.y)], null, false).dist;
  let best = null, bs = -Infinity;
  for (const n of F.nodes) {
    if (!n.flat || n.dead || !(da[n.i] <= 15)) continue;
    for (const e of n.out) {
      const m = F.nodes[e.to];
      if (e.jump || !m.flat || m.y !== n.y || !(db[m.i] <= 15) || !m.out.some(o => o.to === n.i)) continue;
      const sc = n.y * 3 + (n.hide === 1 || m.hide === 1 ? 1.5 : 0) - Math.max(da[n.i], db[m.i]) * 0.22 + g.rng() * 0.5;
      if (sc > bs) { bs = sc; best = [n, m]; }
    }
  }
  if (!best) return;
  const [n, m] = best, mx = (n.x + m.x) / 2, mz = (n.z + m.z) / 2;
  // 0.6 m apart, so raised arms meet in the middle
  g.tower = { a, b, na: n.i, nb: m.i, ax: mx + (n.x - mx) * 0.4, az: mz + (n.z - mz) * 0.4, bx: mx + (m.x - mx) * 0.4, bz: mz + (m.z - mz) * 0.4, said: 0, held: 0 };
}

function ev(g, type, data) { g.events.push(Object.assign({ type, t: g.t }, data)); }

function randomSpot(g, x, z, minD, maxD, woodOnly) {
  const F = g.F, rng = g.rng;
  for (let k = 0; k < 40; k++) {
    let px, pz;
    if (maxD > 50) { const nd = F.nodes[(rng() * F.upN) | 0]; px = nd.x + (rng() - 0.5); pz = nd.z + (rng() - 0.5); }
    else { const a = rng() * 6.283, d = minD + rng() * (maxD - minD); px = x + Math.sin(a) * d; pz = z + Math.cos(a) * d; }
    if (Math.abs(px) > F.w * CELL / 2 - 0.3 || Math.abs(pz) > F.h * CELL / 2 - 0.3) continue;
    const h = surfH(F, px, pz), c = F.sCell;
    if (c >= 0 && (F.t[c] === T.WALL || F.t[c] === T.SWING || SLOPE(F.t[c]))) continue;
    if (F.sWood) return { x: px, y: h, z: pz };
    // on the mulch is allowed now and then, but only within arm's reach of wood
    if (!woodOnly && k > 8 && nodeNear(F, px, pz, 1.1)) return { x: px, y: 0, z: pz };
  }
  const nd = F.nodes[(rng() * F.nodes.length) | 0];
  return { x: nd.x, y: nd.y, z: nd.z };
}
function nodeNear(F, x, z, d) { for (const nd of F.nodes) if (!nd.dead && Math.abs(nd.x - x) < CELL / 2 + d && Math.abs(nd.z - z) < CELL / 2 + d) return true; return false; }

// A used weapon is thrown over the shoulder, well away, and always comes down on wood.
function toss(g, w, from) {
  const s = randomSpot(g, from.x, from.z, 5, 12, true);
  ev(g, 'toss', { a: from.id, w: w.id });
  if (w.holder) { w.holder.held = w.holder.held.filter(o => o !== w); w.holder.tossLock.set(w.id, g.t + 7); }
  w.holder = null;
  w.fly = { x0: from.x, y0: from.y + 1.6, z0: from.z, x1: s.x, y1: s.y, z1: s.z, t: 0, dur: 1.25 };
  w.node = nodeOf(g.F, s.x, s.z);
}
function dropAll(g, a) {
  for (const w of a.held) { w.holder = null; w.x = a.x; w.y = a.y; w.z = a.z; w.fly = null; w.node = nodeOf(g.F, a.x, a.z, a.y); }
  a.held = [];
}
function pickup(g, a, w, hand = 0) {
  if (w.holder || w.fly || a.role !== 'human' || a.held.length >= 2) return false;
  w.holder = a; w.hand = hand; a.held.push(w);
  ev(g, 'pickup', { a: a.id, kind: w.kind, two: a.held.length === 2 });
  return true;
}

// ---- who knows what -------------------------------------------------------
// know[j]: 0 unknown, 1 human, 2 vampire, 3 ghost

function witnesses(g, a, radius, fn) {
  for (const o of g.agents) {
    if (o === a) continue;
    const d = dist2(o, a);
    if (d <= radius || (g.vis[o.id * g.N + a.id] && d <= g.sight)) fn(o);
  }
}

function turn(g, a, role, by) {
  a.role = role; a.grace = GRACE_T; a.stun = 0; a.groundFree = 0; a.flee = 0; a.windup = 0; a.bat = null; a.ward = null; a.shield = false;
  a.ai.wps = null; a.ai.mode = 'idle'; a.ai.direct = -1;
  if (role === 'vampire') {
    dropAll(g, a);
    a.powers = { bat: true, snatch: true, mes: true };
    ev(g, 'howl', { a: a.id, by: by ? by.id : -1 });
    for (const o of g.agents) {
      if (o === a) continue;
      // everyone hears a howl; only those close enough know whose voice it was
      if (dist2(o, a) <= 22 || g.vis[o.id * g.N + a.id]) o.know[a.id] = 2;
      else for (let k = 0; k < g.N; k++) if (o.know[k] === 1 && !g.vis[o.id * g.N + k] && !g.agents[k].held.length) o.know[k] = 0;
    }
    if (by) { a.know[by.id] = 2; by.know[a.id] = 2; witnesses(g, by, 0, o => { o.know[by.id] = 2; }); }
  } else {
    a.powers = { bat: false, snatch: false, mes: false };
    ev(g, 'thanks', { a: a.id, by: by ? by.id : -1 });
    witnesses(g, a, 10, o => { o.know[a.id] = 1; if (by) o.know[by.id] = 1; });
    if (by) by.know[a.id] = 1;
  }
}

function tryTag(g, v, h, snatch) {
  if (g.phase !== 'play' || v.role !== 'vampire' || v.grace > 0 || v.flee > 0 || v.stun > 0 || h === v) return 'no';
  if ((v.layer >= 0 || h.layer >= 0) && !g.vis[v.id * g.N + h.id]) return 'no';       // not through a floor or the skirting
  if (h.role === 'vampire') {
    if (v.know[h.id] !== 2 || h.know[v.id] !== 2) { v.know[h.id] = 2; h.know[v.id] = 2; ev(g, 'vshake', { a: v.id, b: h.id }); }
    return 'vampire';
  }
  if (h.role !== 'human' || h.grace > 0 || h.bat) return 'no';
  if (!snatch && holds(h, 'stake') && facing(h, v, 75)) { h.know[v.id] = 2; ev(g, 'blocked', { a: v.id, b: h.id }); return 'blocked'; }
  if (snatch) { v.powers.snatch = false; ev(g, 'snatch', { a: v.id, b: h.id }); }
  turn(g, h, 'vampire', v); v.tags++;
  return 'ok';
}

function tryStake(g, h, target, sx, sz) {
  const st = holds(h, 'stake');
  if (g.phase !== 'play' || !st || h.stun > 0 || target === h || target.ghost || target.grace > 0 || target.bat) return 'no';
  if ((h.layer >= 0 || target.layer >= 0) && !g.vis[h.id * g.N + target.id]) return 'no';
  // front or back of the torso only: the sides do not count
  const rel = Math.abs(angDiff(Math.atan2(sx - target.x, sz - target.z), target.yaw)) * 180 / Math.PI;
  if (rel > 62 && rel < 118) { ev(g, 'side', { a: h.id, b: target.id }); return 'side'; }
  ev(g, 'say', { a: h.id, text: 'Stake up!' });
  toss(g, st, h);
  if (target.role === 'vampire') { turn(g, target, 'human', h); h.stakes++; return 'ok'; }
  // staking a human makes a ghost
  target.role = 'ghost'; target.ghost = true; target.haunt = h.id; target.stun = 0; target.grace = 0; target.ai.mode = 'haunt'; target.ai.wps = null;
  dropAll(g, target);
  for (const o of g.agents) o.know[target.id] = 3;
  ev(g, 'ghosted', { a: target.id, by: h.id });
  return 'ghost';
}

function invoke(g, h) {
  const cr = holds(h, 'cross');
  if (g.phase !== 'play' || !cr || h.stun > 0) return false;
  let n = 0;
  for (const v of g.agents) {
    if (v.role !== 'vampire' || v.grace > 0) continue;
    if (dist2(v, h) > 16 || !g.vis[h.id * g.N + v.id] || !facing(h, v, 70)) continue;
    v.flee = FLEE_T; v.fleeX = h.x; v.fleeZ = h.z; v.windup = 0; v.ai.wps = null; n++;
    witnesses(g, v, 0, o => { o.know[v.id] = 2; }); h.know[v.id] = 2;
  }
  ev(g, 'invoke', { a: h.id, n });
  ev(g, 'say', { a: h.id, text: 'Cross up!' });
  toss(g, cr, h);
  return true;
}

function startMes(g, v, h) {
  if (g.mes || !v.powers.mes || v.grace > 0 || v.stun > 0 || h.role !== 'human' || !h.held.length) return false;
  if (dist2(v, h) > 11 || !g.vis[v.id * g.N + h.id] || !facing(h, v, 85)) return false;
  g.mes = { v: v.id, h: h.id, t: 0.9 };
  ev(g, 'meswarn', { a: v.id, b: h.id });
  return true;
}

// Bat: a straight run over the ground to the first piece of wood in that direction.
export function batLanding(g, a, yaw) {
  const F = g.F, sx = Math.sin(yaw), sz = Math.cos(yaw);
  let overGround = false;
  for (let d = 0.3; d < 26; d += 0.15) {
    const x = a.x + sx * d, z = a.z + sz * d;
    if (Math.abs(x) > F.bx || Math.abs(z) > F.bz) return null;
    const h = surfH(F, x, z);
    if (!F.sWood) { if (h > 0.5) return null; overGround = true; continue; }
    if (!overGround) continue;
    if (h > 1.05) return null;                      // too high to land on
    const c = F.sCell, px = x - sx * 0.2, pz = z - sz * 0.2, c0 = cellAt(F, px, pz);
    const dd = Math.abs(sx) > Math.abs(sz) ? (sx > 0 ? 1 : 3) : (sz > 0 ? 2 : 0);
    if (c0 !== c && barrier(F, c0, c, dd, h)) return null;
    const lx = x + sx * 0.3, lz = z + sz * 0.3;
    const h2 = surfH(F, lx, lz);
    return F.sWood ? { x: lx, y: h2, z: lz, d } : { x, y: h, z, d };
  }
  return null;
}
function startBat(g, a, yaw) {
  if (g.phase !== 'play' || a.role !== 'vampire' || !a.powers.bat || a.stun > 0 || a.bat) return false;
  const L = batLanding(g, a, yaw);
  if (!L) return false;
  a.powers.bat = false;
  a.bat = { x0: a.x, y0: a.y, z0: a.z, x1: L.x, y1: L.y, z1: L.z, t: 0, dur: Math.max(0.35, L.d / 9) };
  a.yaw = yaw;
  ev(g, 'bat', { a: a.id });
  return true;
}

function startCount(g, a) {
  if (g.phase !== 'play' || g.count || g.t - g.lastCount < 8 || a.ghost) return false;
  g.count = { kind: a.role, by: a.id, next: 1, timer: 1.2 };
  ev(g, 'countcall', { a: a.id, kind: a.role });
  return true;
}

// =============================== step ===============================

// inp is one player's input (for agent 0), or { byId: { agentId: input } } when several people are playing.
const NO_INPUT = {};
export function stepGame(g, dt, inp) {
  if (g.phase === 'over') return;
  g.t += dt;
  const opts = g.opts;
  if (g.phase === 'deal' && g.t >= DEAL_T) { g.phase = 'place'; ev(g, 'place', {}); }
  const tw = g.tower;
  if (tw && g.phase === 'place') {
    if (tw.said === 0 && g.t >= 3.9) { tw.said = 1; ev(g, 'towercall', { a: tw.a.id }); }
    if (tw.said === 1 && g.t >= 5.0) { tw.said = 2; ev(g, 'toweryes', { a: tw.b.id }); }
    const up = tw.said === 2 && Math.hypot(tw.a.x - tw.ax, tw.a.z - tw.az) < 0.3 && Math.hypot(tw.b.x - tw.bx, tw.b.z - tw.bz) < 0.3;
    tw.a.pose = tw.b.pose = up;
    if (up) tw.held += dt; else tw.held = 0;
  }
  if (g.phase === 'place') {
    // "The game is afoot" is called once every person has said they are ready (computer players always are),
    // and any tower has had its chance to go up. Otherwise it is called when the two minutes run out.
    let waiting = 0; for (const a of g.agents) if (a.isPlayer && !a.ready) waiting++;
    const towerDone = !tw || tw.held > 1.6 || g.t > DEAL_T + 16;
    if (!waiting && towerDone && !g.called && g.playAt > g.t + 0.5 + CALL_T) g.playAt = g.t + 0.5 + CALL_T;
    if (!g.called && g.t >= g.playAt - CALL_T) { g.called = true; ev(g, 'gameon', { a: (g.agents.find(o => o.num === 1) || g.agents[0]).id }); }   // number one makes the call
  }
  if (g.phase === 'place' && g.t >= g.playAt) {
    g.phase = 'play';
    const h = g.agents[g.head];
    h.role = 'vampire'; h.powers = { bat: true, snatch: true, mes: true }; h.grace = 0;
    if (tw) {
      const p = tw.a, q = tw.b, up = p.pose && q.pose; p.pose = q.pose = false; p.ai.wps = q.ai.wps = null; p.ai.hold = q.ai.hold = false;
      if (up) {
        const hit = p === h || q === h;
        if (hit) turn(g, p === h ? q : p, 'vampire', null);
        // everyone who could see the arch now knows what both of them are
        for (const o of g.agents) {
          if (o === p || o === q) continue;
          if (g.vis[o.id * g.N + p.id] || g.vis[o.id * g.N + q.id] || Math.min(dist2(o, p), dist2(o, q)) <= g.sight) o.know[p.id] = o.know[q.id] = hit ? 2 : 1;
        }
        p.know[q.id] = q.know[p.id] = hit ? 2 : 1;
        ev(g, 'hightower', { a: p.id, b: q.id, hit });
      }
    } else if (g.ht === 'you' && g.N > 2) {
      // two players raise an arch on the high ground; if either drew the vampire card, both are
      const p = g.agents[0], q = g.agents[1];
      if (p === h || q === h) { const other = p === h ? q : p; turn(g, other, 'vampire', null); other.know[h.id] = 2; h.know[other.id] = 2; }
      else ev(g, 'hightower', { a: 0, b: 1, hit: false });
    }
    ev(g, 'live', {});
  }
  if (g.phase === 'deal') return;

  g.percT -= dt;
  if (g.percT <= 0) { g.percT = 0.2; perceive(g); }

  for (const a of g.agents) {
    a.sayCd -= dt; a.tipCd -= dt;
    if (a.reachT > 0) a.reachT -= dt;
    if (a.waveT > 0) a.waveT -= dt;
    if (a.barsOff > 0) a.barsOff -= dt;
    if (a.duck > 0) a.duck -= dt;
    if (a.grace > 0) a.grace -= dt;
    if (a.flee > 0) a.flee -= dt;
    if (a.stun > 0) {
      a.stun -= dt;
      if (a.stun <= 0 && !a.onWood) {                      // counted to ten: now straight to the nearest wood, and nowhere else
        const e = nearestWood(g.F, a.x, a.z), d = e ? Math.hypot(e.gx - a.x, e.gz - a.z) : 0;
        a.toWood = e ? { x: e.wx, z: e.wz, gx: e.gx, gz: e.gz, best: d } : null;
        a.groundFree = 4 + d / 2.2;
      }
    }
    if (a.isPlayer) stepPlayer(g, a, dt, (inp && inp.byId ? inp.byId[a.id] : a.id === 0 ? inp : null) || NO_INPUT);
    else stepBot(g, a, dt);
    // touch the ground and you are stunned for ten seconds
    if (a.onWood) { a.groundFree = 0; a.toWood = null; }
    else if (a.grounded && !a.ghost && !a.bat && a.grace <= 0 && a.stun <= 0 && g.phase === 'play') {
      let strayed = false;
      if (a.toWood && a.isPlayer) { const d = Math.hypot(a.toWood.gx - a.x, a.toWood.gz - a.z); if (d < a.toWood.best) a.toWood.best = d; else if (d > a.toWood.best + 2.5) strayed = true; }
      if (a.groundFree > 0 && !strayed) a.groundFree -= dt;
      else { a.stun = STUN_T; a.windup = 0; a.toWood = null; ev(g, 'stun', { a: a.id, again: strayed }); }
    }
  }

  for (const w of g.weapons) {
    if (w.fly) {
      const f = w.fly; f.t += dt; const s = Math.min(1, f.t / f.dur);
      w.x = f.x0 + (f.x1 - f.x0) * s; w.z = f.z0 + (f.z1 - f.z0) * s;
      w.y = f.y0 + (f.y1 - f.y0) * s + Math.sin(s * Math.PI) * 3.2;
      if (s >= 1) { w.fly = null; w.x = f.x1; w.y = f.y1; w.z = f.z1; ev(g, 'land', { w: w.id }); }
    } else if (w.holder) { w.x = w.holder.x; w.y = w.holder.y + 1.1; w.z = w.holder.z; }
  }

  if (g.mes) {
    g.mes.t -= dt;
    if (g.mes.t <= 0) {
      const v = g.agents[g.mes.v], h = g.agents[g.mes.h]; g.mes = null;
      const ok = v.role === 'vampire' && h.role === 'human' && h.held.length && !h.shield && facing(h, v, 85) && g.vis[v.id * g.N + h.id];
      if (ok) { v.powers.mes = false; h.know[v.id] = 2; for (const w of h.held.slice()) toss(g, w, h); }
      else v.ai.mesCd = g.t + 5;
      ev(g, 'mes', { a: v.id, b: h.id, ok: !!ok });
    }
  }

  if (g.phase !== 'play') return;
  stepCount(g, dt);
  if (g.over) return;

  // who is left
  let H = 0, V = 0, lastH = null, lastV = null;
  for (const a of g.agents) { if (a.role === 'human') { H++; lastH = a; } else if (a.role === 'vampire') { V++; lastV = a; } }
  if (H === 0 || V === 0) {
    // the game is over in fact, but nobody knows until a count runs all the way through
    g.uniformT += dt;
    if (!g.count && g.uniformT > g.uniformDelay) {
      const kind = H ? 'human' : 'vampire';
      const callers = g.agents.filter(a => a.role === kind && !a.isPlayer);
      const by = callers.length ? callers[(g.rng() * callers.length) | 0] : g.agents.find(a => a.role === kind);
      if (by) { g.lastCount = -99; startCount(g, by); }
    }
  } else {
    g.uniformT = 0;
    // Sunrise: the last one of a kind stays out of sight long enough
    const cand = H === 1 ? lastH : V === 1 ? lastV : null;
    if (!cand || cand.id !== g.sunriseOf) { g.sunriseOf = cand ? cand.id : -1; g.sunriseT = 0; }
    else {
      let seen = false;
      for (const o of g.agents) if (o !== cand && !o.ghost && o.role !== cand.role && g.vis[o.id * g.N + cand.id]) { seen = true; break; }
      if (!seen) g.sunriseT += dt;
      if (g.sunriseT >= opts.sunrise) { g.phase = 'over'; g.over = { result: 'sunrise', agent: cand.id, kind: cand.role, t: g.t }; ev(g, 'over', g.over); }
    }
  }
}

function stepCount(g, dt) {
  const c = g.count;
  if (!c) return;
  c.timer -= dt;
  if (c.timer > 0) return;
  c.timer = 0.62;
  const a = g.agents.find(o => o.num === c.next);
  if (a && (a.role === c.kind || a.ghost)) {
    ev(g, 'countsay', { a: a.id, n: c.next });
    if (!a.ghost) for (const o of g.agents) o.know[a.id] = c.kind === 'human' ? 1 : 2;
    c.next++;
    if (c.next > g.N) { g.count = null; g.phase = 'over'; g.over = { result: c.kind === 'human' ? 'humans' : 'vampires', t: g.t }; ev(g, 'over', g.over); }
  } else {
    ev(g, 'countstop', { n: c.next, kind: c.kind });
    g.count = null; g.lastCount = g.t;
  }
}

function perceive(g) {
  const { agents, N, F, vis } = g;
  for (let i = 0; i < N; i++) for (let j = i + 1; j < N; j++) {
    const a = agents[i], b = agents[j];
    const d = dist2(a, b);
    const s = d <= g.sight && los(F, a.x, a.cling ? a.cling.lip + 0.1 : a.y + EYE[a.post || 0], a.z, b.x, b.cling ? b.cling.lip - 0.45 : b.y + BODY[b.post || 0], b.z) ? 1 : 0;
    vis[i * N + j] = s; vis[j * N + i] = s;
  }
  for (const a of agents) {
    a.ward = null;
    for (const o of agents) {
      if (o === a) continue;
      if (vis[a.id * N + o.id]) {
        a.seenT[o.id] = g.t; a.seenX[o.id] = o.x; a.seenZ[o.id] = o.z; a.seenY[o.id] = o.y;
        if (o.held.length) a.know[o.id] = 1;       // only humans can hold the weapons
      } else if (g.phase === 'play' && dist2(a, o) <= loudness(o) && Math.abs(o.y - a.y) < 3) {
        // heard, not seen: footsteps say where someone is, round a corner or under the boards, but not what they are
        a.seenT[o.id] = g.t; a.seenX[o.id] = o.x; a.seenZ[o.id] = o.z; a.seenY[o.id] = o.y;
      }
      if (!g.opts.conceal) a.know[o.id] = o.ghost ? 3 : o.role === 'vampire' ? 2 : 1;
      // the cross: vampires in front of it and in sight cannot approach
      if (a.role === 'vampire' && o.role === 'human' && holds(o, 'cross') && vis[a.id * N + o.id] && dist2(a, o) <= 7 && facing(o, a, o.waveT > 0 ? 85 : 55)) a.ward = o;   // waved about, it covers more
    }
    if (a.ghost && a.haunt >= 0) {
      // a ghost gives away whoever it haunts
      const hd = agents[a.haunt];
      for (const o of agents) if (o !== hd) { o.seenT[hd.id] = g.t; o.seenX[hd.id] = hd.x; o.seenZ[hd.id] = hd.z; o.seenY[hd.id] = hd.y; }
    }
  }
  // the human handshake: hold out a weapon and a human will touch it, a vampire cannot
  for (const a of agents) {
    const w = functional(a);
    if (!w || a.role !== 'human' || a.stun > 0) { a.presentT = 0; a.presentTo = -1; continue; }
    let tgt = null, bd = 2.0;
    for (const o of agents) {
      if (o === a || o.ghost || a.know[o.id] !== 0 || !vis[a.id * N + o.id] || Math.abs(o.y - a.y) > 1.2) continue;
      const d = dist2(a, o);
      if (d < bd && facing(a, o, 55)) { bd = d; tgt = o; }
    }
    if (!tgt) { a.presentT = 0; a.presentTo = -1; continue; }
    if (a.presentTo !== tgt.id) { a.presentTo = tgt.id; a.presentT = 0; if (a.sayCd <= 0) { ev(g, 'say', { a: a.id, text: 'Touch this.' }); a.sayCd = 3; } }
    a.presentT += 0.2;
    if (tgt.role === 'human' && a.presentT >= 0.8 && tgt.stun <= 0) { a.know[tgt.id] = 1; tgt.know[a.id] = 1; ev(g, 'hshake', { a: a.id, b: tgt.id, ok: true }); a.presentT = 0; }
    else if (tgt.role === 'vampire' && a.presentT >= 1.4) { a.know[tgt.id] = 2; ev(g, 'hshake', { a: a.id, b: tgt.id, ok: false }); a.presentT = 0; }
  }
}

// =============================== the player ===============================

// Is a hand at this point on something it could hold: a deck, a wall, the ground, a railing?
export function handTouch(F, x, y, z, m) {
  if (y < -0.25) return false;
  const h = surfH(F, x, z), tc = F.sCell >= 0 ? F.t[F.sCell] : 0;
  if (y < h + m) return true;
  if (tc === T.BARS) { const hb = F.l[F.sCell] * LVL + 2.0; if (Math.abs(y - hb) < 0.1 + m) return true; }
  if (tc === T.SWING) {
    const ox = x - cellX(F, F.sCell), oz = z - cellZ(F, F.sCell), along = (F.r[F.sCell] & 1) ? ox : oz, across = (F.r[F.sCell] & 1) ? oz : ox, rr = Math.hypot(ox, oz);
    if (Math.abs(y - 2.5) < 0.12 + m && Math.abs(across) < 0.12 + m && Math.abs(along) < 0.8) return true;      // the top beam
    if (rr < 0.45 + m && y > 0.6 && y < 1.0 + m) return true;                                                 // the tire
    if (rr < 0.22 + m && y >= 1.0 && y < 2.5) return true;                                                    // the chains
    if (Math.abs(Math.abs(along) - 0.62) < 0.1 + m && Math.abs(across) < 0.1 + m && y < 2.55) return true;       // the posts
  }
  const gx = (x - F.ox) / CELL, gz = (z - F.oz) / CELL, cx = Math.floor(gx), cz = Math.floor(gz), fx = gx - cx, fz = gz - cz;
  const ci = (px, pz) => (px < 0 || pz < 0 || px >= F.w || pz >= F.h) ? -1 : pz * F.w + px;
  const near = [fz, 1 - fx, 1 - fz, fx];
  for (let d = 0; d < 4; d++) {
    if (near[d] * CELL > 0.1 + m) continue;
    for (const [cc, dd] of [[ci(cx, cz), d], [ci(cx + DX[d], cz + DZ[d]), (d + 2) & 3]]) {
      if (cc < 0) continue;
      const rt = F.rail[cc * 4 + dd]; if (!rt) continue;
      const base = F.railBase[cc * 4 + dd];
      if (y > base - 0.05 && y < base + (rt === 2 ? 1.9 : rt === 3 ? 1.15 : 1.05) + m) return true;
    }
  }
  return false;
}

// Jump while facing a ledge or a railing within reach and you climb it instead:
// up to about 1.8 m of rise, over a railing, or over a railing and down the other side.
// ---- the half climb: hanging on the side of something -------------------------------------
// Jump at a ledge too high to step onto and you take hold of its edge and hang there, chest to
// the boards, eyes just over the lip. From there you can edge along sideways, round corners
// both ways, pull yourself up and over, or let go. Climb over a railing with a drop beyond and
// you end up hanging on the outside of it the same way.
const CL_OFF = AGENT_R + 0.04, CL_HANG = 1.55, CL_MIN = 1.2, CL_REACH = 0.6;
export const CL_SPEED = 1.25;
// The height of a top edge hands can hold: decks, bridges, tunnels, towers, turrets, netting, huts.
function lipOf(F, c) { if (c < 0) return -1; const t = F.t[c]; return FLAT(t) ? F.l[c] * LVL : t === T.WALL ? (F.l[c] + 4) * LVL : -1; }
// Where a body hangs from cell c facing direction d, s metres along the face. Null if there is no room.
function clingSpot(F, c, d, s, lip) {
  const r = (d + 1) & 3, H = CELL / 2;
  const x = cellX(F, c) - DX[d] * (H + CL_OFF) + DX[r] * s, z = cellZ(F, c) - DZ[d] * (H + CL_OFF) + DZ[r] * s;
  if (Math.abs(x) > F.bx || Math.abs(z) > F.bz) return null;
  const floor = surfH(F, x, z);
  if (floor > lip - CL_MIN) return null;                  // too close to whatever is underneath to hang
  return { x, z, y: Math.max(lip - CL_HANG, floor + 0.15) };
}
const along = (F, a, c, d) => { const r = (d + 1) & 3, H = CELL / 2; return Math.max(-H, Math.min(H, (a.x - cellX(F, c)) * DX[r] + (a.z - cellZ(F, c)) * DZ[r])); };
// For reaching and being reached, someone hanging counts as standing a little below the lip: their hands and head are right there.
const reachY = a => (a.cling ? a.cling.lip - 0.85 : a.y);

function clingStep(g, a, inp, dt, jump) {
  const F = g.F, cl = a.cling, d = cl.d, r = (d + 1) & 3, H = CELL / 2;
  cl.t += dt;
  const wx = inp.wx || 0, wz = inp.wz || 0, fwd = wx * DX[d] + wz * DZ[d], side = wx * DX[r] + wz * DZ[r];
  a.grounded = false; a.onWood = false; a.vy = 0; a.vx = a.vz = 0; a.mx = a.mz = 0; a.layer = -1; a.post = 0; a.onBars = false; a.hang = false; a.groundFree = 0; a.toWood = null; a.moving = false;
  if (a.stun > 0 || inp.lower || (fwd < -1.5 && -fwd > Math.abs(side))) { a.cling = null; return; }             // let go
  let sideways = Math.abs(side) > 1 && Math.abs(side) >= Math.abs(fwd) ? (side > 0 ? 1 : -1) : 0;
  if (cl.t > 0.25 && (jump || cl.up || (fwd > 1.5 && fwd > Math.abs(side)))) {                              // up and over
    if (Math.abs(cl.s) > H) { cl.up = true; sideways = cl.s > 0 ? -1 : 1; }                                    // out on a corner: get back onto the face first
    else {
      const yaw = a.yaw; a.cling = null; a.yaw = Math.atan2(DX[d], DZ[d]);
      const went = tryMantle(g, a, true); a.yaw = yaw;
      if (went) return;
      a.cling = cl; cl.up = false;
    }
  }
  let c = cl.c, dd = d, s = cl.s, lip = cl.lip, go = false;
  if (sideways) {
    const dir = sideways, td = dir > 0 ? r : (r + 2) & 3;
    const out = nb(F, c, (d + 2) & 3), o2 = out >= 0 ? nb(F, out, td) : -1;
    s += dir * CL_SPEED * dt; go = true;
    if (o2 >= 0 && dir * s + AGENT_R > H && surfH(F, cellX(F, o2), cellZ(F, o2)) > a.y + 0.1) {
      // something in the way ahead. If its top is within reach it is an inside corner: take hold of it. Otherwise stop.
      const lo = lipOf(F, o2);
      go = false; s = cl.s;
      if (lo >= 0 && Math.abs(lo - lip) <= CL_REACH) { const ns = along(F, a, o2, td); if (clingSpot(F, o2, td, ns, lo)) { c = o2; dd = td; s = ns; lip = lo; go = true; } }
    } else if (dir * s > H) {
      const c2 = nb(F, c, td), l2 = lipOf(F, c2), top2 = c2 >= 0 ? surfH(F, cellX(F, c2), cellZ(F, c2)) : 0;
      if (l2 >= 0 && Math.abs(l2 - lip) <= CL_REACH) { c = c2; s -= dir * CELL; lip = l2; }           // the wall carries on: so do you
      else if (top2 > lip + CL_REACH) { go = false; s = cl.s; }                                       // it steps up out of reach
      else if (dir * s >= H + CL_OFF) {                                                               // an outside corner: round it, if there is somewhere to hang on the far face
        const nd = (td + 2) & 3;
        if (clingSpot(F, c, nd, -dir * (H - 0.05), lip)) { dd = nd; s = -dir * (H + CL_OFF); } else { go = false; s = cl.s; }
      }
    }
  }
  const sp = clingSpot(F, c, dd, s, lip);
  if (sp && go) { cl.c = c; cl.d = dd; cl.s = s; cl.lip = lip; a.x = sp.x; a.z = sp.z; a.moving = true; } else cl.up = false;
  const ty = sp && go ? sp.y : (clingSpot(F, cl.c, cl.d, cl.s, cl.lip) || { y: a.y }).y;
  a.y += Math.max(-2 * dt, Math.min(2 * dt, ty - a.y));
  if (hangBreath(a, dt)) a.cling = null;                   // arms gave out
}

function tryMantle(g, a, over) {
  if (a.layer >= 0 || a.post > 0 || a.onBars) return false;
  const F = g.F, fx = Math.sin(a.yaw), fz = Math.cos(a.yaw);
  const d = Math.abs(fx) > Math.abs(fz) ? (fx > 0 ? 1 : 3) : (fz > 0 ? 2 : 0);
  const gx = (a.x - F.ox) / CELL, gz = (a.z - F.oz) / CELL;
  const ed = (d === 1 ? 1 - (gx - Math.floor(gx)) : d === 3 ? gx - Math.floor(gx) : d === 2 ? 1 - (gz - Math.floor(gz)) : gz - Math.floor(gz)) * CELL;   // metres to the edge ahead
  if (ed > 0.8) return false;
  const c0 = cellAt(F, a.x, a.z), tx = a.x + DX[d] * (ed + 0.42), tz = a.z + DZ[d] * (ed + 0.42);
  if (Math.abs(tx) > F.bx || Math.abs(tz) > F.bz) return false;
  const hs = surfH(F, tx, tz), wood = F.sWood, c1 = F.sCell, rise = hs - a.y;
  if (rise > 1.8) return false;
  let top = -1;
  for (const [cc, dd] of [[c0, d], [c1, (d + 2) & 3]]) {
    if (cc < 0 || !F.rail[cc * 4 + dd]) continue;
    if (F.rail[cc * 4 + dd] === 2) return false;                 // a tunnel's wall and roof: no way over
    top = Math.max(top, F.railBase[cc * 4 + dd] + (F.rail[cc * 4 + dd] === 3 ? 1.15 : 1.0));
  }
  const rail = top > Math.min(a.y, hs) - 1.1 && top > Math.max(a.y, hs);
  if (!rail && rise <= (a.grounded ? STEP : 0.12) + 0.01) return false;      // nothing to climb: an ordinary jump
  if (rail && top - a.y > 2.6) return false;                 // a railing on top of a 1.5 m deck is the limit
  const clear = rail ? Math.max(a.y, hs, top + 0.03) : Math.max(a.y, hs);
  const back = Math.max(0, ed - AGENT_R - 0.03), up = Math.max(0, clear - a.y);
  if (!over) {
    // a ledge well above you, or one caught in mid-air: take hold and hang
    if (!a.winded && lipOf(F, c1) === hs && hs > 0 && (rise >= 1.1 || (!a.grounded && rise >= 0.4))) {
      const cs = along(F, a, c1, d), sp = clingSpot(F, c1, d, cs, hs);
      if (sp) {
        a.climb = { t: 0, land: false, wood: false, cling: { c: c1, d, s: cs, lip: hs, t: 0 }, pts: [[a.x, a.y, a.z, 0], [sp.x, sp.y, sp.z, 0.2 + Math.abs(sp.y - a.y) * 0.3]] };
        a.grounded = false; a.onWood = false; a.vy = 0;
        return true;
      }
    }
    // over a railing with a drop beyond: finish hanging on the outside of what you were standing on
    const lip0 = lipOf(F, c0);
    if (!a.winded && rail && lip0 > 0 && Math.abs(a.y - lip0) < 0.1 && hs <= lip0 - CL_MIN) {
      const bd = (d + 2) & 3, cs = along(F, a, c0, bd), sp = clingSpot(F, c0, bd, cs, lip0);
      if (sp) {
        a.climb = { t: 0, land: false, wood: false, cling: { c: c0, d: bd, s: cs, lip: lip0, t: 0 },
          pts: [[a.x, a.y, a.z, 0], [a.x + DX[d] * back, clear, a.z + DZ[d] * back, 0.22 + up * 0.5], [sp.x, clear, sp.z, 0.34], [sp.x, sp.y, sp.z, 0.4]] };
        a.grounded = false; a.onWood = false; a.vy = 0;
        return true;
      }
    }
  }
  a.climb = { t: 0, land: clear - hs < 0.06, wood,
    pts: [[a.x, a.y, a.z, 0], [a.x + DX[d] * back, clear, a.z + DZ[d] * back, 0.22 + up * 0.5], [tx, clear, tz, 0.32]] };
  a.grounded = false; a.onWood = false; a.vy = 0;
  return true;
}
function advanceClimb(a, dt) {
  const cl = a.climb; cl.t += dt;
  let t = cl.t;
  for (let i = 1; i < cl.pts.length; i++) {
    const p = cl.pts[i - 1], q = cl.pts[i];
    if (t <= q[3] || i === cl.pts.length - 1) {
      const u = Math.min(1, t / q[3]), e = u * u * (3 - 2 * u);
      a.x = p[0] + (q[0] - p[0]) * e; a.y = p[1] + (q[1] - p[1]) * e; a.z = p[2] + (q[2] - p[2]) * e;
      if (i === cl.pts.length - 1 && u >= 1) { a.climb = null; a.vy = 0; a.grounded = cl.land; a.onWood = cl.land && cl.wood; a.layer = cl.layer === undefined ? -1 : cl.layer; a.room = cl.room === undefined ? 1e9 : cl.room; if (cl.cling) { a.cling = cl.cling; a.cling.t = 0; } }
      break;
    }
    t -= q[3];
  }
  a.moving = true;
}

// One player's own movement. Runs on whichever machine that player is sitting at:
// in a room, each guest moves themselves and tells the host where they are.
export function movePlayer(g, a, dt, inp) {
  const F = g.F;
  if (a.climb) { if (a.stun > 0) a.climb = null; else { advanceClimb(a, dt); return; } }
  if (a.cling && (inp.hang || a.bat || a.ghost)) a.cling = null;
  if (a.cling) { clingStep(g, a, inp, dt, !!inp.jump && a.stun <= 0); return; }
  if (inp.hang && a.stun <= 0 && !a.winded && !hangBreath(a, dt)) {
    // hand over hand: the body goes wherever the gripping hands push it
    a.hang = true; a.grounded = false; a.vy = 0; a.moving = true;
    const pl = inp.pull;
    if (pl) {
      const lim = v => Math.max(-0.6, Math.min(0.6, v));
      tryAxis(F, a, lim(pl.x), 0); tryAxis(F, a, 0, lim(pl.z));
      a.y += lim(pl.y);
    }
    if (inp.rdx || inp.rdz) { tryAxis(F, a, inp.rdx || 0, 0); tryAxis(F, a, 0, inp.rdz || 0); }
    relayer(F, a); a.onBars = false;
    const floor = surfH(F, a.x, a.z, a.y);
    if (a.y <= floor) { a.y = floor; a.grounded = true; a.onWood = F.sWood; } else a.onWood = false;
    return;
  }
  if (a.hang) {
    // let go: keep whatever speed the swing had
    a.hang = false;
    const f = inp.fling, cap = v => Math.max(-7, Math.min(7, v || 0));
    if (f) { a.vy = cap(f.y); a.mx = cap(f.x); a.mz = cap(f.z); }
  }
  a.autoHang = inp.autoHang !== false;
  let jump = !!inp.jump && a.stun <= 0;
  if (a.stun <= 0) {
    const fits = p => (a.layer >= 0 ? a.room : 1e9) >= POST_H[p];
    if (inp.lower && a.onBars) { a.onBars = false; a.barsOff = 0.8; }
    // a hatch: down with "lower", up with "jump", one level at a time
    const hc = cellAt(F, a.x, a.z);
    if (hc >= 0 && F.hatch[hc] && a.grounded && Math.hypot(a.x - cellX(F, hc), a.z - cellZ(F, hc)) < 0.6 && (inp.lower || jump)) {
      const fl = F.fl[hc], idx = layerOf(F, a, hc) < 0 ? fl.length : a.layer, to = inp.lower ? idx - 1 : idx + 1;
      if (to >= 0 && to <= fl.length && (a.layer >= 0 || Math.abs(a.y - F.l[hc] * LVL) < 0.05)) {
        const ty = to < fl.length ? fl[to] : F.l[hc] * LVL;
        a.climb = { t: 0, land: true, wood: true, layer: to < fl.length ? to : -1, room: to < fl.length ? F.ct[hc][to] - CEIL - ty : 1e9, pts: [[a.x, a.y, a.z, 0], [cellX(F, hc), ty, cellZ(F, hc), 0.75]] };
        a.grounded = false; a.onWood = false; a.vy = 0;
        a.post = to < fl.length ? postureFor(F.ct[hc][to] - CEIL - ty) : 0;
        return;
      }
    }
    // posture: a headset reports it from how high your head is; otherwise "lower" goes down a step and "jump" comes back up one
    let want = a.post || 0;
    if (inp.post !== undefined && inp.post !== null) want = inp.post;
    else { if (inp.lower) want = Math.min(2, want + 1); if (jump && want > 0) { want--; jump = false; } }
    while (want < (a.post || 0) && !fits(want)) want++;                    // no room to rise that far
    a.post = want;
    if (jump && a.layer >= 0) jump = false;                                // no jumping about in the catacombs
  }
  if (jump && tryMantle(g, a)) return;
  let wx = inp.wx || 0, wz = inp.wz || 0;
  if (a.stun > 0) { wx = 0; wz = 0; }
  const going = Math.hypot(wx, wz) > 0.5, running = !!inp.run && going && canRun(a);
  if (running) { wx *= RUN; wz *= RUN; }
  else if (inp.sneak) { wx *= SNEAK; wz *= SNEAK; }
  // quiet is a matter of how fast you go: the sneak key, or a stick pushed less than half way, comes to the same thing
  const sneaking = going && !running && Math.hypot(wx, wz) < SNEAK_MAX;
  if (a.onBars) { if (hangBreath(a, dt)) { a.onBars = false; a.barsOff = 0.8; } }
  else breathe(a, dt, running, going || !a.grounded);
  a.sneak = sneaking;
  if (a.grounded) { a.mx = 0; a.mz = 0; }
  else if (a.mx || a.mz) { wx = wx * 0.4 + a.mx; wz = wz * 0.4 + a.mz; a.mx *= 1 - dt * 0.5; a.mz *= 1 - dt * 0.5; }
  // the cross, and being driven off by it
  const push = a.role === 'vampire' ? (a.flee > 0 ? { x: a.fleeX, z: a.fleeZ } : a.ward) : null;
  if (push) {
    const dx = push.x - a.x, dz = push.z - a.z, d = Math.hypot(dx, dz) || 1;
    const toward = (wx * dx + wz * dz) / d;
    if (toward > 0) { wx -= dx / d * toward; wz -= dz / d * toward; }
  }
  a.moving = Math.hypot(wx, wz) > 0.5;
  moveAgent(F, a, wx, wz, dt, jump);
  if (!a.grounded) { if (a.vx === 0) a.mx = 0; if (a.vz === 0) a.mz = 0; }      // flew into something
  if (inp.rdx || inp.rdz) {                            // room-scale steps taken in the headset
    tryAxis(F, a, inp.rdx || 0, 0); tryAxis(F, a, 0, inp.rdz || 0); settle(F, a, 0);
  }
}

function stepPlayer(g, a, dt, inp) {
  const F = g.F;
  if (inp.yaw !== undefined) a.yaw = inp.yaw;
  a.shield = !!inp.shield && a.role === 'human';
  if (a.bat) { glide(a, dt); if (!a.bat) a.tp++; return; }
  if (inp.pos) {
    // a guest in the room: take their word for where they are standing
    const p = inp.pos;
    if (Number.isFinite(p.x + p.y + p.z) && Math.abs(p.x) <= F.bx && Math.abs(p.z) <= F.bz && inp.tp === a.tp) {
      a.x = p.x; a.y = p.y; a.z = p.z;
      relayer(F, a); if (inp.layer !== undefined && inp.layer !== null) a.layer = inp.layer | 0;
      const lc = cellAt(F, a.x, a.z), h = layerOf(F, a, lc) >= 0 ? F.fl[lc][a.layer] : (a.layer = -1, surfH(F, a.x, a.z)); a.grounded = a.y - h < 0.08; a.onWood = a.grounded && (a.layer >= 0 || F.sWood);
    }
    a.moving = !!inp.moving; a.post = Math.max(0, Math.min(2, inp.post | 0)); a.onBars = !!inp.onBars; a.running = !!inp.running; a.sneak = !!inp.sneakNow; a.cling = inp.clingLip === undefined || inp.clingLip === null ? null : { lip: +inp.clingLip, d: inp.clingD | 0 };
    if (a.onBars || a.cling) { a.grounded = false; a.onWood = false; }
  } else if (!a.away) movePlayer(g, a, dt, inp);
  if (inp.ready && g.phase === 'place' && !a.ready) { a.ready = true; ev(g, 'ready', { a: a.id }); }
  if (g.phase === 'place' && inp.grab !== undefined && inp.grab !== null && !(a.noGrabT > g.t)) { a.noGrabT = g.t + 4; ev(g, 'hint', { a: a.id, text: 'No weapons until the game is afoot.' }); }
  if (g.phase !== 'play' || a.stun > 0 || a.ghost) return;

  if (inp.count) { if (!startCount(g, a)) ev(g, 'hint', { a: a.id, text: g.count ? 'A count is already running.' : 'Give it a few seconds before the next count.' }); }

  if (a.role === 'human') {
    if (inp.grab !== undefined && inp.grab !== null) {
      const hand = inp.grab | 0;
      const inHand = a.held.find(w => w.hand === hand) || (inp.anyHand ? a.held[a.held.length - 1] : null);
      let best = null, bd = PICKUP;
      for (const w of g.weapons) {
        if (w.holder || w.fly || (a.tossLock.get(w.id) || 0) > g.t) continue;
        const d = Math.hypot(w.x - a.x, w.z - a.z);
        if (d < bd && Math.abs(w.y - a.y) < 1.9) { bd = d; best = w; }
      }
      if (best && (!inHand || inp.anyHand) && a.held.length < 2) pickup(g, a, best, inp.anyHand ? a.held.length : hand);
      else if (inHand) { a.held = a.held.filter(w => w !== inHand); inHand.holder = null; inHand.x = a.x; inHand.y = a.y; inHand.z = a.z; inHand.node = nodeOf(F, a.x, a.z, a.y); a.tossLock.set(inHand.id, g.t + 1.2); ev(g, 'drop', { a: a.id, kind: inHand.kind }); }
      else if (!best) ev(g, 'hint', { a: a.id, text: 'Nothing within reach.' });
    }
    const w = functional(a);
    if (inp.invoke) {
      if (w && w.kind === 'cross') invoke(g, a);
      else ev(g, 'hint', { a: a.id, text: a.held.length === 2 ? 'Two weapons: neither works. Drop one.' : 'You need the cross in your hand to invoke it.' });
    }
    if (inp.use) {
      a.reachT = 0.3;                                    // the stab, whether or not anyone is there
      if (a.held.length === 2) ev(g, 'hint', { a: a.id, text: 'Two weapons: neither works. Drop one.' });
      else if (w && w.kind === 'cross') a.waveT = 1.1;   // brandish it
      else if (w && w.kind === 'stake') {
        let best = null, bd = 1.55;
        for (const o of g.agents) {
          if (o === a || o.ghost || Math.abs(reachY(o) - reachY(a)) > 1.2) continue;
          const d = dist2(a, o);
          if (d < bd && facing(a, o, 42)) { bd = d; best = o; }
        }
        if (best) tryStake(g, a, best, a.x, a.z);
      }
    }
    if (w && w.kind === 'stake' && inp.tips && a.tipCd <= 0) {
      for (const p of inp.tips) for (const o of g.agents) {
        if (o === a || o.ghost) continue;
        if (Math.hypot(p.x - o.x, p.z - o.z) <= 0.4 && p.y > o.y + 0.8 * ZONE[o.post || 0] && p.y < o.y + 1.5 * ZONE[o.post || 0]) { a.tipCd = 0.8; tryStake(g, a, o, p.x, p.z); return; }
      }
    }
  } else if (a.role === 'vampire') {
    if (a.grace > 0 || a.flee > 0) return;
    if (inp.use) {
      a.reachT = 0.3;
      let best = null, bd = 1.4;
      for (const o of g.agents) {
        if (o === a || o.ghost || Math.abs(reachY(o) - reachY(a)) > 1.3) continue;
        const d = dist2(a, o);
        if (d < bd && facing(a, o, 48)) { bd = d; best = o; }
      }
      if (best) tryTag(g, a, best, false);
    }
    if (inp.hands && a.tipCd <= 0) {
      for (const p of inp.hands) for (const o of g.agents) {
        if (o === a || o.ghost) continue;
        if (Math.hypot(p.x - o.x, p.z - o.z) <= 0.42 && p.y > o.y + 0.95 * ZONE[o.post || 0] && p.y < o.y + 1.8 * ZONE[o.post || 0]) { a.tipCd = 0.6; tryTag(g, a, o, false); return; }
      }
    }
    if (inp.snatch) {
      if (!a.powers.snatch) ev(g, 'hint', { a: a.id, text: 'Snatch is spent until you are turned again.' });
      else {
        let best = null, bd = 1.7;
        for (const o of g.agents) {
          if (o === a || o.role !== 'human' || Math.abs(o.y - a.y) > 1.8) continue;
          const d = dist2(a, o);
          if (d < bd && facing(a, o, 65)) { bd = d; best = o; }
        }
        if (!best || tryTag(g, a, best, true) !== 'ok') ev(g, 'hint', { a: a.id, text: 'Nobody close enough to snatch.' });
      }
    }
    if (inp.mes) {
      if (!a.powers.mes) ev(g, 'hint', { a: a.id, text: 'Mesmerize is spent until you are turned again.' });
      else {
        let best = null, bd = 11;
        for (const o of g.agents) {
          if (o === a || o.role !== 'human' || !o.held.length) continue;
          const d = dist2(a, o);
          if (d < bd && facing(a, o, 25) && g.vis[a.id * g.N + o.id]) { bd = d; best = o; }
        }
        if (!best || !startMes(g, a, best)) ev(g, 'hint', { a: a.id, text: 'Mesmerize needs an armed human looking your way. Not used up.' });
      }
    }
    if (inp.bat !== undefined && inp.bat !== null) {
      if (!a.powers.bat) ev(g, 'hint', { a: a.id, text: 'Bat is spent until you are turned again.' });
      else if (!startBat(g, a, inp.bat)) ev(g, 'hint', { a: a.id, text: 'No low wood to land on that way. Not used up.' });
    }
  }
}

function glide(a, dt) {
  const b = a.bat; b.t += dt; const s = Math.min(1, b.t / b.dur);
  a.x = b.x0 + (b.x1 - b.x0) * s; a.z = b.z0 + (b.z1 - b.z0) * s;
  a.y = b.y0 + (b.y1 - b.y0) * s + Math.sin(s * Math.PI) * 0.6;
  if (s >= 1) { a.bat = null; a.y = b.y1; a.grounded = true; a.onWood = true; a.vy = 0; }
}

// =============================== the bots ===============================

function planTo(g, a, me, target) {
  const ai = a.ai;
  if (target < 0 || me < 0) { ai.wps = null; return Infinity; }
  if (target === me) { const nd = g.F.nodes[me]; ai.wps = [{ x: nd.x, z: nd.z, jump: false }]; ai.wi = 0; return 0; }
  const { dist, prev } = dijkstra(g.F, [me], null, true);
  if (!isFinite(dist[target])) { ai.wps = null; return Infinity; }
  const path = [];
  for (let k = target; k !== me && k >= 0; k = prev[k]) path.push(k);
  path.reverse();
  ai.wps = waypoints(g.F, me, path, g.rng, g.skill.jump); ai.wi = 0;
  return dist[target];
}

function fleeFrom(g, a, me, srcs, costs) {
  const F = g.F;
  const dm = dijkstra(F, [me], null, true), dth = dijkstra(F, srcs, costs, false).dist;
  let best = -1, bs = -1e9;
  for (const nd of F.nodes) {
    const d = dm.dist[nd.i];
    if (!isFinite(d) || d > 16) continue;
    const th = Math.min(dth[nd.i], 40);
    if (d > th + 0.6 && nd.i !== me) continue;           // they would get there first
    let s = th - d * 0.55 + Math.min(nd.out.length, 3) * 0.5 + nd.hide * 0.4;
    if (nd.i === a.ai.fleeTo) s += 1.5;                   // do not dither between two escapes
    if (s > bs) { bs = s; best = nd.i; }
  }
  if (best < 0 || best === me) {
    // cornered: take whichever next step puts most distance between you
    let far = -1e9; best = -1;
    for (const e of F.nodes[me].out) { const v = Math.min(dth[e.to], 40) - (e.jump ? 0.5 : 0); if (v > far) { far = v; best = e.to; } }
    if (best < 0 || far <= Math.min(dth[me], 40)) { a.ai.wps = null; a.ai.fleeTo = -1; return; }
  }
  a.ai.fleeTo = best;
  const path = [];
  for (let k = best; k !== me && k >= 0; k = dm.prev[k]) path.push(k);
  path.reverse();
  a.ai.wps = waypoints(F, me, path, g.rng, g.skill.jump); a.ai.wi = 0;
}

function seenRecently(g, a, o, secs) { return g.t - a.seenT[o.id] < secs; }

function thinkHuman(g, a, me) {
  const F = g.F, ai = a.ai, N = g.N;
  let nearV = null, dV = 1e9, nearU = null, dU = 1e9, crowd = 0;
  const srcs = [], costs = [];
  for (const o of g.agents) {
    if (o === a || o.ghost || !seenRecently(g, a, o, 5)) continue;
    const d = Math.hypot(a.seenX[o.id] - a.x, a.seenZ[o.id] - a.z), k = a.know[o.id];
    if (k === 2) {
      if (d < dV) { dV = d; nearV = o; }
      if (d < 6.5) crowd++;
      srcs.push(nodeOf(F, a.seenX[o.id], a.seenZ[o.id], a.seenY[o.id])); costs.push(0);
    } else if (k === 0) {
      if (d < dU) { dU = d; nearU = o; }
      if (d < 7) { srcs.push(nodeOf(F, a.seenX[o.id], a.seenZ[o.id], a.seenY[o.id])); costs.push(3.5); }
    }
  }
  const w = functional(a);
  ai.face = -1; ai.hold = false; ai.direct = -1;
  // cover your eyes now and then when a vampire is watching and you have something to lose
  if (g.t > ai.shieldT) { ai.shieldT = g.t + 1.5; a.shield = !!w && !!nearV && dV < 9 && g.rng() < (g.opts.skill === 'hard' ? 0.5 : g.opts.skill === 'easy' ? 0.12 : 0.3); }
  if (a.grace > 0 && nearV) { fleeFrom(g, a, me, srcs, costs); ai.mode = 'flee'; return; }

  if (w && w.kind === 'stake') {
    if (nearV && dV < 8 && nearV.grace <= 2) {
      ai.mode = 'hunt'; ai.face = nearV.id;
      planTo(g, a, me, nodeOf(F, a.seenX[nearV.id], a.seenZ[nearV.id], a.seenY[nearV.id]));
      if (dV < 2.2 && g.vis[a.id * N + nearV.id]) ai.direct = nearV.id;
      if (dV < 1.45 && Math.abs(nearV.y - a.y) < 1.1 && a.windup <= 0 && nearV.grace <= 0 && g.vis[a.id * N + nearV.id]) { a.windup = g.skill.react * 0.7; a.windTarget = nearV.id; a.reachT = a.windup + 0.15; }
      return;
    }
    if (nearU && dU < 8) {
      ai.mode = 'present'; ai.face = nearU.id;
      if (dU > 1.7) planTo(g, a, me, nodeOf(F, a.seenX[nearU.id], a.seenZ[nearU.id], a.seenY[nearU.id])); else { ai.hold = true; }
      return;
    }
    wander(g, a, me, 7); ai.mode = 'guard'; return;
  }
  if (w && w.kind === 'cross') {
    if (nearV && dV < 10) {
      ai.face = nearV.id; ai.mode = 'ward'; a.waveT = 0.7;
      ai.crossT += 0.37;
      // drive them off when they press close, come in numbers, or the stand-off drags on
      if ((dV < 3.4 || crowd >= 2 || ai.crossT > 7) && g.vis[a.id * N + nearV.id] && facing(a, nearV, 60)) { ai.crossT = 0; invoke(g, a); return; }
      if (dV < 6) fleeFrom(g, a, me, srcs, costs); else ai.hold = true;
      return;
    }
    wander(g, a, me, 9); ai.mode = 'guard'; return;
  }
  // unarmed: is there a weapon worth going for?
  const threat = dV < 9 || dU < 5;
  let bestW = null, bd = 1e9, dm = null;
  for (const wp of g.weapons) {
    if (wp.holder || wp.fly || wp.node < 0 || (a.tossLock.get(wp.id) || 0) > g.t) continue;
    const nd = F.nodes[wp.node];
    if (Math.hypot(nd.x - wp.x, nd.z - wp.z) > PICKUP - 0.2) continue;
    if (!dm) dm = dijkstra(F, [me], null, false).dist;
    const d = dm[wp.node];
    if (d < bd) { bd = d; bestW = wp; }
  }
  if (bestW && isFinite(bd) && (!threat || bd < dV / CELL * 0.8) && bd < 30) {
    ai.mode = 'fetch';
    if (Math.hypot(bestW.x - a.x, bestW.z - a.z) < PICKUP - 0.1 && Math.abs(bestW.y - a.y) < 1.8) { if (g.phase === 'play') pickup(g, a, bestW); else ai.hold = true; }
    else planTo(g, a, me, bestW.node);
    return;
  }
  if (threat) { fleeFrom(g, a, me, srcs, costs); ai.mode = 'flee'; return; }
  if (!F.nodes[me].open && !nearV) { ai.strandT += 0.37; if (ai.strandT > 12 && crossGround(g, a, me, (g.rng() - 0.5) * 20, (g.rng() - 0.5) * 20)) { ai.strandT = 0; return; } }
  // otherwise find somewhere dark and keep still
  if (g.t > ai.hideUntil || ai.mode !== 'hide') {
    ai.hideUntil = g.t + 12 + g.rng() * 16; ai.mode = 'hide';
    let best = -1, bs = -1e9;
    const d0 = dijkstra(F, [me], null, false).dist;
    for (let k = 0; k < 14; k++) {
      const nd = F.nodes[(g.rng() * F.nodes.length) | 0];
      if (nd.dead || !isFinite(d0[nd.i]) || d0[nd.i] > 14) continue;
      const s = nd.hide * 3 + g.rng() * 3 - d0[nd.i] * 0.15 + (nd.out.length > 1 ? 1 : 0);
      if (s > bs) { bs = s; best = nd.i; }
    }
    if (best >= 0) planTo(g, a, me, best);
  }
}

function wander(g, a, me, span) {
  const ai = a.ai;
  if (ai.wps && ai.wi < ai.wps.length && g.t < ai.wander) return;
  ai.wander = g.t + span + g.rng() * span;
  for (let k = 0; k < 8; k++) {
    const nd = g.F.nodes[(g.rng() * g.F.nodes.length) | 0];
    if (!nd.dead && nd.comp === g.F.nodes[me].comp && isFinite(planTo(g, a, me, nd.i))) return;
  }
}

function thinkVampire(g, a, me) {
  const F = g.F, ai = a.ai, N = g.N;
  ai.face = -1; ai.hold = false; ai.direct = -1;
  if (a.flee > 0) { fleeFrom(g, a, me, [nodeOf(F, a.fleeX, a.fleeZ, a.y)], [0]); ai.mode = 'flee'; return; }
  if (a.ward && ai.wardT > 1.2) { ai.wardT = 0; ai.backOff = g.t + 2.5; }
  if (g.t < ai.backOff && a.ward) {
    if (a.powers.mes && g.t > ai.mesCd && startMes(g, a, a.ward)) { ai.hold = true; return; }
    fleeFrom(g, a, me, [nodeOf(F, a.ward.x, a.ward.z, a.ward.y)], [0]); ai.mode = 'evade'; return;
  }
  const dm = dijkstra(F, [me], null, true);
  let prey = null, bs = 1e9, danger = null, dd = 1e9;
  for (const o of g.agents) {
    if (o === a || o.ghost || a.know[o.id] === 2 || !seenRecently(g, a, o, 6)) continue;
    const d = Math.hypot(a.seenX[o.id] - a.x, a.seenZ[o.id] - a.z);
    const armed = o.role === 'human' && holds(o, 'stake') && g.vis[a.id * N + o.id];
    if (armed && d < dd) { dd = d; danger = o; }
    const nd = nodeOf(F, a.seenX[o.id], a.seenZ[o.id], a.seenY[o.id]);
    let pd = nd >= 0 ? dm.dist[nd] : Infinity;
    if (!isFinite(pd)) pd = 30 + d;
    let s = pd * (o.stun > 0 ? 0.5 : 1) + (armed && facing(o, a, 75) ? 9 : 0) + (a.ward === o ? 14 : 0) + (o.grace > 0 ? 6 : 0);
    if (s < bs) { bs = s; prey = o; }
  }
  // someone with a stake is close and looking at you: you are defenceless, apart from the powers
  if (danger && dd < 4.6 && facing(danger, a, 80)) {
    if (a.powers.snatch && a.grace <= 0 && dd < 1.5 && Math.abs(danger.y - a.y) < 1.7) { if (a.windup <= 0) { a.windup = g.skill.react; a.windTarget = danger.id; a.windSnatch = true; a.reachT = g.skill.react + 0.15; } ai.hold = true; ai.face = danger.id; return; }
    if (a.powers.mes && g.t > ai.mesCd && startMes(g, a, danger)) { ai.hold = true; ai.face = danger.id; return; }
    fleeFrom(g, a, me, [nodeOf(F, danger.x, danger.z, danger.y)], [0]); ai.mode = 'evade'; return;
  }
  if (!prey) {
    ai.mode = 'patrol';
    if (!F.nodes[me].open) { ai.strandT += 0.37; if (ai.strandT > 3 && crossGround(g, a, me, (g.rng() - 0.5) * 20, (g.rng() - 0.5) * 20)) { ai.strandT = 0; return; } }
    // nobody about on this part of the field: go over the ground and try another
    if (F.stats.groups > 1) {
      ai.idleT = (ai.idleT || 0) + 0.37;
      if (ai.idleT > 14) {
        const other = F.nodes.filter(nd => !nd.dead && nd.comp !== F.nodes[me].comp);
        const nd = other[(g.rng() * other.length) | 0];
        if (nd && crossGround(g, a, me, nd.x, nd.z)) { ai.idleT = 0; return; }
      }
    }
    if (!(ai.wps && ai.wi < ai.wps.length && g.t < ai.wander)) {
      ai.wander = g.t + 10;
      // go and look where somebody was last seen, or just somewhere else
      let tgt = -1, ts = 20;
      for (const o of g.agents) if (o !== a && a.know[o.id] !== 2 && !o.ghost && g.t - a.seenT[o.id] < ts) { ts = g.t - a.seenT[o.id]; tgt = nodeOf(F, a.seenX[o.id], a.seenZ[o.id], a.seenY[o.id]); }
      if (tgt < 0 || tgt === me || g.rng() < 0.3) { ai.wander = 0; wander(g, a, me, 6); }
      else planTo(g, a, me, tgt);
    }
    return;
  }
  ai.mode = 'chase'; ai.face = prey.id; ai.idleT = 0;
  const d = dist2(a, prey), seeing = g.vis[a.id * N + prey.id];
  const pn = nodeOf(F, a.seenX[prey.id], a.seenZ[prey.id], a.seenY[prey.id]);
  const pd = pn >= 0 ? dm.dist[pn] : Infinity;
  const guarded = holds(prey, 'stake') && facing(prey, a, 75) && seeing;
  if ((guarded || a.ward === prey) && seeing) {
    if (guarded && a.powers.snatch && a.grace <= 0 && d < 1.5 && Math.abs(prey.y - a.y) < 1.7) { if (a.windup <= 0) { a.windup = g.skill.react; a.windTarget = prey.id; a.windSnatch = true; a.reachT = g.skill.react + 0.15; } ai.hold = true; return; }
    if (a.powers.mes && g.t > ai.mesCd && startMes(g, a, prey)) { ai.hold = true; return; }
    if (d < 4.5 && guarded) { fleeFrom(g, a, me, [nodeOf(F, prey.x, prey.z, prey.y)], [0]); ai.mode = 'evade'; }
    else ai.hold = true;
    return;
  }
  // Bat: prey is close as the crow flies but a long way round
  if (a.powers.bat && seeing && a.grace <= 0 && d > 2.5 && d < 9 && pd > d / CELL * 2.2 + 5) {
    const yaw = Math.atan2(prey.x - a.x, prey.z - a.z);
    const L = batLanding(g, a, yaw);
    if (L && Math.hypot(L.x - prey.x, L.z - prey.z) < 2.4 && startBat(g, a, yaw)) return;
  }
  if (isFinite(pd) && pn >= 0) {
    const path = [];
    for (let k = pn; k !== me && k >= 0; k = dm.prev[k]) path.push(k);
    path.reverse();
    ai.wps = path.length ? waypoints(F, me, path, g.rng, g.skill.jump) : null; ai.wi = 0; ai.strandT = 0;
  } else {
    ai.wps = null; ai.strandT += 0.37;
    if (ai.strandT > 3 && a.grace <= 0 && crossGround(g, a, me, a.seenX[prey.id], a.seenZ[prey.id])) { ai.strandT = 0; return; }
  }
  ai.close = seeing && d < 9 && prey.running;            // keep up with someone who runs; otherwise save it
  if (seeing && d < 2.4 && Math.abs(reachY(prey) - a.y) < (prey.cling ? 0.95 : 0.6)) ai.direct = prey.id;
  if (seeing && d < REACH + 0.1 && Math.abs(reachY(prey) - a.y) < 1.3 && a.windup <= 0 && a.grace <= 0 && g.phase === 'play') { a.windup = g.skill.react; a.windTarget = prey.id; a.reachT = g.skill.react + 0.15; }
}

function stepBot(g, a, dt) {
  const F = g.F, ai = a.ai;
  if (a.bat) { glide(a, dt); return; }
  if (a.climb) { if (a.stun > 0) a.climb = null; else { advanceClimb(a, dt); a.moving = true; return; } }
  if (a.ghost) {
    // drift after whoever made you a ghost
    const hd = g.agents[a.haunt >= 0 ? a.haunt : 0];
    const dx = hd.x - a.x, dz = hd.z - a.z, d = Math.hypot(dx, dz) || 1;
    if (d > 1.8) { a.x += dx / d * 2.6 * dt; a.z += dz / d * 2.6 * dt; }
    a.y += (surfH(F, a.x, a.z) - a.y) * Math.min(1, dt * 4);
    a.yaw = Math.atan2(dx, dz); a.grounded = true; a.onWood = F.sWood; a.moving = d > 1.8;
    return;
  }
  if (a.stun > 0) { a.moving = false; moveAgent(F, a, 0, 0, dt, false); return; }

  // strikes that were wound up a moment ago
  if (a.windup > 0) {
    a.windup -= dt;
    if (a.windup <= 0) {
      const o = g.agents[a.windTarget];
      if (o && Math.abs(o.y - a.y) < 1.4) {
        if (a.role === 'vampire' && a.windSnatch) { if (dist2(a, o) < 1.7) tryTag(g, a, o, true); }
        else if (a.role === 'vampire' && dist2(a, o) < REACH + 0.25) tryTag(g, a, o, false);
        else if (a.role === 'human' && dist2(a, o) < 1.6) {
          // a bot always offers the handshake first, so it never makes a ghost by mistake
          if (o.role === 'human') { a.know[o.id] = 1; o.know[a.id] = 1; ev(g, 'hshake', { a: a.id, b: o.id, ok: true }); }
          else if (g.rng() < g.skill.stake) tryStake(g, a, o, a.x, a.z);
        }
      }
      a.windSnatch = false;
    }
  }

  // off the wood: get back on
  if (a.grounded && !a.onWood) {
    if (ai.mode !== 'remount' || !ai.entry) { if (ai.mode !== 'cross' || !ai.entry) ai.entry = nearestEntry(g, a, 0); ai.mode = 'remount'; ai.stage = 0; ai.stuckT = 0; }
    const e = ai.entry;
    if (!e) { moveAgent(F, a, 0, 0, dt, false); return; }
    const tx = ai.stage ? e.wx : e.gx, tz = ai.stage ? e.wz : e.gz;
    const dx = tx - a.x, dz = tz - a.z, d = Math.hypot(dx, dz) || 1;
    if (d < 0.3 && !ai.stage) ai.stage = 1;
    const px = a.x, pz = a.z;
    a.yaw = Math.atan2(dx, dz); a.moving = true;
    moveAgent(F, a, dx / d * a.speed, dz / d * a.speed, dt, false);
    if (Math.hypot(a.x - px, a.z - pz) < a.speed * dt * 0.3) { ai.stuckT += dt; if (ai.stuckT > 0.8) { ai.entry = nearestEntry(g, a, 5); ai.stage = 0; ai.stuckT = 0; } }
    return;
  }
  if (ai.mode === 'remount') { ai.mode = 'idle'; ai.wps = null; ai.think = 0; }

  ai.think -= dt;
  if (ai.think <= 0 && (a.grounded || a.onBars)) {
    ai.think = 0.3 + g.rng() * 0.15;
    const me = nodeOf(F, a.x, a.z, a.y);
    const tw = g.tower;
    if (tw && g.phase === 'place' && (a === tw.a || a === tw.b)) {
      const first = a === tw.a, other = first ? tw.b : tw.a, sx = first ? tw.ax : tw.bx, sz = first ? tw.az : tw.bz;
      ai.mode = 'tower'; ai.direct = -1; ai.face = -1; ai.hold = false;
      if (tw.said < 2) { ai.hold = true; ai.face = other.id; }                  // still shouting across the field
      else if (Math.hypot(a.x - sx, a.z - sz) < 0.12) { ai.hold = true; ai.face = other.id; ai.wps = null; }
      else if (me === (first ? tw.na : tw.nb)) { ai.wps = [{ x: sx, z: sz, jump: false }]; ai.wi = 0; }
      else planTo(g, a, me, first ? tw.na : tw.nb);
    }
    else if (ai.mode === 'cross' && g.t < ai.crossUntil && ai.wps && ai.wi < ai.wps.length) { /* on the way down */ }
    else if (me >= 0) { if (a.role === 'human') thinkHuman(g, a, me); else thinkVampire(g, a, me); }
  }

  let wx = 0, wz = 0, jump = false;
  // run for it when chasing someone close or getting away; otherwise save your breath
  const urgent = g.phase === 'play' && (ai.mode === 'flee' || ai.mode === 'evade' || ai.mode === 'hunt' || ai.mode === 'fetch' || ((ai.mode === 'chase' || ai.direct >= 0) && ai.close));
  if (a.winded || a.stam < 0.08) ai.runOK = false; else if (a.stam > 0.45) ai.runOK = true;
  const running = urgent && ai.runOK && canRun(a);
  const sp = a.speed * g.skill.speed * (a.role === 'vampire' ? 1.04 : 1) * (ai.mode === 'guard' || ai.mode === 'hide' ? 0.5 : ai.mode === 'patrol' ? 0.7 : 1) * (running ? RUN : 1);
  let wp = ai.wps && ai.wps[ai.wi];
  if (ai.direct >= 0) {
    const o = g.agents[ai.direct], dx = o.x - a.x, dz = o.z - a.z, d = Math.hypot(dx, dz) || 1;
    if (d > 0.7) { wx = dx / d * sp; wz = dz / d * sp; }
    wp = null;
  } else if (wp && !ai.hold) {
    let dx = wp.x - a.x, dz = wp.z - a.z, d = Math.hypot(dx, dz);
    if (wp.hatch && d < 0.3 && a.grounded && Math.abs(a.y - wp.toY) > 0.15) {          // down, or up, the ladder
      const hc = cellAt(F, wp.x, wp.z), fl = F.fl[hc] || [], to = fl.findIndex(v => Math.abs(v - wp.toY) < 0.02);
      a.climb = { t: 0, land: true, wood: true, layer: to, room: to >= 0 ? F.ct[hc][to] - CEIL - wp.toY : 1e9, pts: [[a.x, a.y, a.z, 0], [wp.x, wp.toY, wp.z, 0.75]] };
      a.grounded = false; a.onWood = false; a.vy = 0;
      a.post = to >= 0 ? postureFor(F.ct[hc][to] - CEIL - wp.toY) : 0;
      return;
    }
    if (d < (ai.mode === 'tower' ? 0.1 : 0.22) && (a.grounded || a.onBars)) { ai.wi++; wp = ai.wps[ai.wi]; if (wp) { dx = wp.x - a.x; dz = wp.z - a.z; d = Math.hypot(dx, dz); } }
    if (wp && d > 0.01) {
      wx = dx / d * sp; wz = dz / d * sp;
      if (wp.jump) {
        const run = Math.max(sp, 3.25);
        wx = dx / d * run; wz = dz / d * run;
        if (a.grounded && g.t > ai.noJump) {
          surfH(F, a.x + dx / d * 0.34, a.z + dz / d * 0.34);
          if (!F.sWood) { if (g.rng() <= g.skill.jump) jump = true; else ai.noJump = g.t + 1.5; }   // now and then someone misjudges it
        }
      }
    }
  }
  // never walk off the wood on purpose
  if (a.grounded && (wx || wz) && !(wp && (wp.jump || wp.off || wp.bars))) {
    const m = Math.hypot(wx, wz);
    const h = surfH(F, a.x + wx / m * 0.42, a.z + wz / m * 0.42, a.y);
    if (!F.sWood || h < a.y - 1.6) { wx = 0; wz = 0; }
  }
  // get as low as the roof here, and just ahead, demands
  {
    let room = a.layer >= 0 ? a.room : 1e9;
    if ((wx || wz) && (a.layer >= 0 || (wp && wp.under))) { const m = Math.hypot(wx, wz); const h = surfH(F, a.x + wx / m * 0.5, a.z + wz / m * 0.5, a.y); if (F.sLayer >= 0) room = Math.min(room, F.sCeil - h); }
    a.post = postureFor(room);
  }
  // the cross holds vampires off
  if (a.role === 'vampire' && a.ward && a.flee <= 0) {
    const dx = a.ward.x - a.x, dz = a.ward.z - a.z;
    if (wx * dx + wz * dz > 0.35 * Math.hypot(wx, wz) * Math.hypot(dx, dz)) { wx = 0; wz = 0; ai.wardT += dt; }
  }
  a.moving = Math.hypot(wx, wz) > 0.4; a.sneak = a.moving && !running && Math.hypot(wx, wz) < SNEAK_MAX;
  if (a.onBars) a.stam = Math.max(0.05, a.stam - HANG_DRAIN * dt);   // costs them breath too, though they are spared the fall
  else breathe(a, dt, running && a.moving, a.moving || !a.grounded);
  let want = a.yaw;
  if (ai.face >= 0) { const o = g.agents[ai.face]; want = Math.atan2(o.x - a.x, o.z - a.z); }
  else if (a.moving) want = Math.atan2(wx, wz);
  a.yaw += Math.max(-9 * dt, Math.min(9 * dt, angDiff(want, a.yaw)));
  const px = a.x, pz = a.z;
  moveAgent(F, a, wx, wz, dt, jump);
  // stuck against something: think again
  if (a.moving && (a.grounded || a.onBars)) {
    if (Math.hypot(a.x - px, a.z - pz) < sp * dt * 0.25 * POST_SPEED[a.post] * (a.onBars ? 0.5 : 1)) { ai.stuckT += dt; if (ai.stuckT > 0.7) { ai.stuckT = 0; ai.wps = null; ai.direct = -1; ai.think = 0; ai.stuckN++; } }
    else ai.stuckT = 0;
  }
  // humans pick up what they are standing next to
  if (a.role === 'human' && !a.held.length && g.phase === 'play') {
    for (const w of g.weapons) if (!w.holder && !w.fly && (a.tossLock.get(w.id) || 0) <= g.t && Math.hypot(w.x - a.x, w.z - a.z) < 0.9 && Math.abs(w.y - a.y) < 1.2) { pickup(g, a, w); break; }
  }
}

// The closest place to get back onto wood from the ground at (x, z): where to stand on the mulch
// (gx, gz) and where you end up on the wood (wx, wz).
export function nearestWood(F, x, z) {
  let best = null, bd = 1e9;
  for (const e of F.entries) { const d = (e.gx - x) ** 2 + (e.gz - z) ** 2; if (d < bd) { bd = d; best = e; } }
  return best;
}

function nearestEntry(g, a, spread, tx, tz) {
  const F = g.F;
  let es = F.entries.filter(e => F.nodes[e.node].open);
  if (!es.length) es = F.entries;
  if (!es.length) return null;
  const toward = tx !== undefined;
  const sorted = es.map(e => ({ e, d: toward ? Math.hypot(e.gx - tx, e.gz - tz) * 1.5 + Math.hypot(e.gx - a.x, e.gz - a.z) * 0.3 : Math.hypot(e.gx - a.x, e.gz - a.z) })).sort((p, q) => p.d - q.d);
  return sorted[Math.min(sorted.length - 1, spread ? (g.rng() * spread) | 0 : 0)].e;
}

// No way to walk there: climb down, take the ten-second count, and go over the ground.
function crossGround(g, a, me, tx, tz) {
  const F = g.F, ai = a.ai;
  const target = nearestEntry(g, a, 0, tx, tz);
  if (!target) return false;
  const dm = dijkstra(F, [me], null, true);
  let exit = null, bs = 1e9;
  for (const e of F.entries) {
    if (!isFinite(dm.dist[e.node])) continue;
    const sc = dm.dist[e.node] + Math.hypot(e.gx - target.gx, e.gz - target.gz) / CELL;
    if (sc < bs) { bs = sc; exit = e; }
  }
  if (!exit) return false;
  const path = [];
  for (let k = exit.node; k !== me && k >= 0; k = dm.prev[k]) path.push(k);
  path.reverse();
  ai.wps = waypoints(F, me, path, g.rng, g.skill.jump);
  ai.wps.push({ x: exit.wx, z: exit.wz, jump: false }, { x: exit.gx, z: exit.gz, jump: false, off: true });
  ai.wi = 0; ai.mode = 'cross'; ai.entry = target; ai.crossUntil = g.t + 25;
  return true;
}

// Let a bot call a count when it thinks everyone is on its side. Called from main at a slow tick.
export function botCounts(g) {
  if (g.phase !== 'play' || g.count || g.t - g.lastCount < 45 || g.t < 60) return;
  for (const a of g.agents) {
    if (a.isPlayer || a.ghost || a.stun > 0) continue;
    const other = a.role === 'vampire' ? 1 : 2;
    let quiet = true;
    for (const o of g.agents) if (o !== a && !o.ghost && (a.know[o.id] === other || a.know[o.id] === 0) && g.t - a.seenT[o.id] < 40) { quiet = false; break; }
    if (quiet && g.rng() < 0.25) { startCount(g, a); return; }
  }
}
