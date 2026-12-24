// fields.js — the field data model: piece types, share codes, the preset
// playgrounds and the random "community build" generator.
// Pure data code: no DOM, no three.js, so it also runs under Node for tests.

export const GW = 22, GH = 22;      // grid size in cells
export const CELL = 1.5;            // metres per cell
export const LVL = 0.5;             // metres per height level
export const MAXL = 7;              // highest deck level (3.5 m)

export const T = { EMPTY: 0, DECK: 1, RAMP: 2, SLIDE: 3, BRIDGE: 4, TUNNEL: 5, TOWER: 6, TURRET: 7, BEAM: 8, STUMPS: 9, WALL: 10, SWING: 11, NET: 12, BARS: 13 };

// What lies under a deck, as bits in f.u: a lower catacomb (floor just above the mulch), an upper
// catacomb (floor half way up, only under decks of level 4 or more), and a hatch with a ladder
// that joins every level in that cell.
export const U = { LOWER: 1, UPPER: 2, HATCH: 4 };
export const canHaveCatacomb = (t, l) => (t === 1 || t === 6 || t === 7) && l >= 2;

// Directions: 0 = north (-z), 1 = east (+x), 2 = south (+z), 3 = west (-x)
export const DX = [0, 1, 0, -1], DZ = [-1, 0, 1, 0];

// dir: 0 = no rotation, 2 = two orientations (axis), 4 = four (arrow)
export const PIECES = [
  { t: T.DECK, name: 'Deck', dir: 0, tip: 'Flat platform. One level up or down is a step anyone can take.' },
  { t: T.RAMP, name: 'Ramp / net', dir: 4, tip: 'Climbs toward the arrow. Gentle rises get cleats. Steep ones are netting, a preacher trap on a slope, and slow going.' },
  { t: T.SLIDE, name: 'Slide', dir: 4, tip: 'One way, down the arrow. End it on wood or riders land in the mulch.' },
  { t: T.BRIDGE, name: 'Wobbly bridge', dir: 2, tip: 'Rope rails on both sides and slower footing.' },
  { t: T.TUNNEL, name: 'Tunnel', dir: 2, tip: 'Walled crawl-through. Nobody outside can see in.' },
  { t: T.TOWER, name: 'Tower', dir: 0, tip: 'Roofed lookout with a spire.' },
  { t: T.TURRET, name: 'Castle turret', dir: 0, tip: 'Battlements all round, open only where a walkway meets it.' },
  { t: T.BEAM, name: 'Balance beam', dir: 2, tip: 'Narrow. Step off the side and you are on the ground.' },
  { t: T.STUMPS, name: 'Stump walk', dir: 2, tip: 'Log rounds in a row, a little wider than a beam.' },
  { t: T.WALL, name: 'Hut', dir: 0, tip: 'Solid block. Stops movement and sight.' },
  { t: T.SWING, name: 'Tire swing', dir: 2, tip: 'An obstacle on the mulch. The tire is a perch you can jump to and from, and the frame can be climbed by hand.' },
  { t: T.BARS, name: 'Monkey bars', dir: 2, tip: 'Nothing underfoot. You cross hanging by your hands, slowly, between decks of the same level.' },
  { t: T.NET, name: 'Preacher trap', dir: 0, tip: 'A floor of netting. It holds you up and slows everyone who crosses it to a wade.' },
];

export function mulberry(seed) {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6D2B79F5) | 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function blankField(name = 'Untitled playground') {
  const n = GW * GH;
  return { name, w: GW, h: GH, t: new Uint8Array(n), l: new Uint8Array(n), r: new Uint8Array(n), u: new Uint8Array(n) };
}

export function cloneField(f) {
  return { name: f.name, w: f.w, h: f.h, t: f.t.slice(), l: f.l.slice(), r: f.r.slice(), u: f.u.slice() };
}

export function setCell(f, x, z, t, l = 1, r = 0) {
  if (x < 0 || z < 0 || x >= f.w || z >= f.h) return;
  const c = z * f.w + x;
  f.t[c] = t;
  f.l[c] = t ? Math.max(1, Math.min(MAXL, l)) : 0;
  f.r[c] = t ? r & 3 : 0;
  if (!canHaveCatacomb(t, f.l[c])) f.u[c] = 0;                     // whatever was under it goes with it
  else if (f.l[c] < 4) f.u[c] &= ~U.UPPER;
  if (!(f.u[c] & 3)) f.u[c] = 0;
}
export function setUnder(f, x, z, bits) {
  if (x < 0 || z < 0 || x >= f.w || z >= f.h) return;
  const c = z * f.w + x;
  if (!canHaveCatacomb(f.t[c], f.l[c])) return;
  if (f.l[c] < 4) bits &= ~U.UPPER;
  f.u[c] = (bits & 3) ? bits & 7 : 0;
}

// ---- share codes ---------------------------------------------------------
// "VT2~name~22x22~data": each cell is two base-36 digits of t + 16*(l + 8*r), with "!" and one
// digit in front when there is a catacomb under it; a run of empty cells is "_" plus two
// base-36 digits of its length. Older "VT1" codes (12 piece types, no catacombs) still load.

export function encodeField(f) {
  let out = '', run = 0;
  const flush = () => { while (run > 0) { const k = Math.min(run, 1295); out += '_' + k.toString(36).padStart(2, '0'); run -= k; } };
  for (let c = 0; c < f.t.length; c++) {
    if (!f.t[c]) { run++; continue; }
    flush();
    if (f.u[c]) out += '!' + (f.u[c] & 7);
    out += (f.t[c] + 16 * (f.l[c] + 8 * f.r[c])).toString(36).padStart(2, '0');
  }
  flush();
  return `VT2~${String(f.name).replace(/[~\n\r]/g, ' ').slice(0, 40)}~${f.w}x${f.h}~${out}`;
}

export function decodeField(code) {
  const parts = String(code).trim().split('~');
  if (parts.length !== 4 || (parts[0] !== 'VT1' && parts[0] !== 'VT2')) throw new Error('That is not a Vampire tag field code. Codes start with VT2~');
  if (parts[2] !== `${GW}x${GH}`) throw new Error(`This build only reads ${GW}x${GH} fields; the code says ${parts[2]}.`);
  const f = blankField(parts[1] || 'Imported playground'), base = parts[0] === 'VT1' ? 12 : 16;
  const d = parts[3];
  let c = 0, under = 0;
  for (let i = 0; i < d.length && c < f.t.length;) {
    if (d[i] === '_') { c += parseInt(d.substr(i + 1, 2), 36) || 0; i += 3; continue; }
    if (d[i] === '!') { under = parseInt(d[i + 1], 10) & 7; i += 2; continue; }
    const v = parseInt(d.substr(i, 2), 36); i += 2;
    if (!Number.isFinite(v)) throw new Error('The field code is damaged part way through.');
    const t = v % base, rest = (v - t) / base;
    if (t > 13) throw new Error('The field code names a piece this build does not know.');
    f.t[c] = t; f.l[c] = t ? Math.max(1, Math.min(MAXL, rest % 8)) : 0; f.r[c] = t ? (rest >> 3) & 3 : 0;
    if (under) { setUnder(f, c % f.w, (c / f.w) | 0, under); under = 0; }
    c++;
  }
  return f;
}

// ---- builder used by presets and the generator -----------------------------

function B(name) {
  const f = blankField(name);
  const line = (t, x0, z0, x1, z1, l) => {
    const r = z0 === z1 ? 1 : 0;   // axis pieces: r odd = runs east-west
    for (let z = Math.min(z0, z1); z <= Math.max(z0, z1); z++)
      for (let x = Math.min(x0, x1); x <= Math.max(x0, x1); x++) setCell(f, x, z, t, l, r);
  };
  return {
    f,
    deck: (x0, z0, x1, z1, l) => { for (let z = z0; z <= z1; z++) for (let x = x0; x <= x1; x++) setCell(f, x, z, T.DECK, l, 0); },
    clear: (x, z) => setCell(f, x, z, 0),
    tower: (x, z, l) => setCell(f, x, z, T.TOWER, l, 0),
    turret: (x, z, l) => setCell(f, x, z, T.TURRET, l, 0),
    wall: (x, z, l) => setCell(f, x, z, T.WALL, l, 0),
    swing: (x, z, r = 1) => setCell(f, x, z, T.SWING, 1, r),
    ramp: (x, z, dir, l) => setCell(f, x, z, T.RAMP, l, dir),     // climbs toward dir, top level l
    slide: (x, z, dir, l) => setCell(f, x, z, T.SLIDE, l, dir),   // rides toward dir, top level l
    bridge: (x0, z0, x1, z1, l) => line(T.BRIDGE, x0, z0, x1, z1, l),
    tunnel: (x0, z0, x1, z1, l) => line(T.TUNNEL, x0, z0, x1, z1, l),
    beam: (x0, z0, x1, z1, l) => line(T.BEAM, x0, z0, x1, z1, l),
    stumps: (x0, z0, x1, z1, l) => line(T.STUMPS, x0, z0, x1, z1, l),
    bars: (x0, z0, x1, z1, l) => line(T.BARS, x0, z0, x1, z1, l),
    net: (x0, z0, x1, z1, l) => { for (let z = z0; z <= z1; z++) for (let x = x0; x <= x1; x++) setCell(f, x, z, T.NET, l, 0); },
    under: (x0, z0, x1, z1, bits) => { for (let z = z0; z <= z1; z++) for (let x = x0; x <= x1; x++) setUnder(f, x, z, f.u[z * f.w + x] | bits); },
    hatch: (x, z) => setUnder(f, x, z, f.u[z * f.w + x] | U.HATCH),
  };
}

// ---- presets -----------------------------------------------------------------

function castleKeep() {
  const b = B('Castle keep');
  b.deck(7, 7, 14, 14, 1);                                   // courtyard
  b.deck(7, 6, 14, 6, 4); b.deck(7, 15, 14, 15, 4);          // wall-walks
  b.deck(6, 7, 6, 14, 4); b.deck(15, 7, 15, 14, 4);
  b.turret(6, 6, 5); b.turret(15, 6, 5); b.turret(6, 15, 5); b.turret(15, 15, 5);
  b.deck(15, 10, 15, 11, 1);                                 // east gate through the wall
  b.ramp(10, 7, 0, 4); b.ramp(11, 14, 2, 4);                 // cargo nets up to the walls
  b.deck(10, 10, 11, 11, 5); b.tower(10, 10, 5); b.tower(11, 11, 5); // the keep
  b.deck(13, 10, 13, 11, 3); b.ramp(12, 10, 3, 5); b.ramp(13, 12, 0, 3);
  b.slide(9, 11, 3, 5);                                      // keep to courtyard
  b.bridge(11, 7, 11, 9, 5);                                 // keep to the north wall
  b.bridge(16, 10, 17, 10, 1);                               // drawbridge
  b.deck(18, 8, 20, 13, 1); b.wall(20, 8, 1); b.wall(20, 13, 1); // outer bailey
  // north-west lookout, joined to the castle by a tunnel
  b.deck(1, 1, 3, 3, 3); b.tower(2, 2, 4); b.deck(2, 4, 2, 6, 3);
  b.tunnel(3, 6, 5, 6, 4);
  b.ramp(4, 2, 3, 3); b.deck(5, 2, 9, 2, 1);
  b.stumps(10, 2, 13, 2, 1);
  b.deck(14, 1, 16, 3, 2); b.tower(15, 2, 3);
  b.deck(17, 2, 18, 2, 2); b.deck(18, 3, 18, 7, 1); b.clear(18, 5); // a gap to jump
  // south side
  b.deck(19, 14, 19, 16, 1); b.deck(18, 17, 20, 19, 2); b.tower(19, 18, 3);
  b.beam(15, 18, 17, 18, 2); b.deck(13, 18, 14, 18, 2);
  b.stumps(10, 18, 12, 18, 1);
  b.deck(7, 17, 9, 19, 1); b.ramp(8, 16, 0, 4);
  b.beam(4, 18, 6, 18, 1); b.deck(1, 16, 3, 19, 1);
  // west side back up to the lookout
  b.deck(2, 9, 2, 15, 1); b.clear(2, 12); b.deck(2, 7, 2, 8, 2);
  b.swing(5, 20); b.swing(12, 20); b.swing(20, 4, 0);
  // under the walls: a crypt reached from the gate or down a hatch; a crawl under the keep and the lookout
  b.under(7, 6, 14, 6, U.LOWER); b.under(7, 15, 14, 15, U.LOWER); b.under(6, 7, 6, 14, U.LOWER); b.under(15, 7, 15, 9, U.LOWER); b.under(15, 12, 15, 14, U.LOWER);
  b.under(6, 6, 6, 6, U.LOWER); b.under(15, 6, 15, 6, U.LOWER); b.under(6, 15, 6, 15, U.LOWER); b.under(15, 15, 15, 15, U.LOWER);
  b.hatch(6, 6); b.hatch(15, 15); b.hatch(12, 15);
  b.under(10, 10, 11, 11, U.LOWER | U.UPPER); b.hatch(11, 10);
  b.under(1, 1, 3, 3, U.LOWER); b.hatch(2, 2); b.under(2, 4, 2, 6, U.LOWER);
  b.net(8, 12, 9, 13, 1);                                    // a preacher trap in the courtyard
  return b.f;
}

function dragonRun() {
  const b = B('Dragon run');
  b.deck(2, 2, 4, 4, 4); b.turret(3, 3, 5);                   // head
  b.bridge(5, 3, 8, 3, 4);                                    // neck
  b.tower(9, 3, 4); b.deck(9, 4, 9, 4, 3); b.tunnel(9, 5, 9, 7, 3); b.deck(9, 8, 9, 8, 3);
  b.tower(9, 9, 4);
  b.bridge(10, 9, 12, 9, 3); b.deck(13, 9, 15, 9, 3);
  b.tower(16, 9, 4);
  b.deck(16, 8, 16, 8, 3); b.tunnel(16, 5, 16, 7, 3); b.deck(16, 4, 16, 4, 3);
  b.tower(16, 3, 4); b.deck(17, 3, 19, 3, 3);
  b.deck(19, 4, 19, 4, 3); b.deck(19, 5, 19, 14, 2);
  b.tower(19, 15, 3);
  b.beam(16, 15, 18, 15, 2); b.deck(13, 15, 15, 15, 2);
  b.tower(12, 15, 3);
  b.deck(12, 16, 12, 16, 2); b.deck(12, 17, 12, 18, 1);
  b.stumps(8, 18, 11, 18, 1); b.beam(6, 18, 7, 18, 1);        // tail
  b.deck(5, 14, 5, 18, 1); b.deck(5, 11, 5, 12, 1);           // tail tip, with a gap to jump at 5,13
  b.clear(5, 13);
  // legs and feet
  b.ramp(8, 9, 1, 4); b.deck(5, 8, 7, 10, 1);
  b.ramp(16, 10, 0, 4); b.deck(12, 12, 17, 13, 1);
  b.slide(12, 14, 0, 3);
  b.deck(18, 12, 18, 12, 1);
  b.ramp(3, 5, 0, 4); b.deck(2, 6, 4, 7, 1); b.deck(4, 8, 4, 8, 1);
  b.wall(14, 12, 1); b.wall(6, 9, 1);
  b.swing(10, 5); b.swing(13, 20); b.swing(2, 12, 0);
  b.under(2, 2, 4, 4, U.LOWER | U.UPPER); b.hatch(3, 3);     // the skull is hollow, twice over
  b.under(13, 9, 15, 9, U.LOWER); b.under(16, 8, 16, 9, U.LOWER); b.hatch(16, 9); b.under(9, 8, 9, 9, U.LOWER); b.hatch(9, 9);
  b.under(17, 3, 19, 4, U.LOWER); b.under(19, 5, 19, 11, U.LOWER); b.hatch(18, 3); b.hatch(19, 9); b.under(13, 15, 15, 15, U.LOWER); b.hatch(14, 15);
  b.net(12, 12, 13, 13, 1);
  return b.f;
}

function shipwreck() {
  const b = B('Shipwreck cove');
  b.deck(4, 8, 17, 13, 2); b.deck(18, 9, 18, 12, 2); b.deck(19, 10, 19, 11, 2); // hull and bow
  b.beam(20, 10, 21, 10, 2);                                  // bowsprit
  b.deck(4, 8, 7, 13, 4); b.turret(4, 10, 5); b.turret(4, 11, 5); // quarterdeck
  b.ramp(8, 9, 3, 4); b.ramp(8, 12, 3, 4);
  b.tower(11, 10, 6); b.ramp(11, 11, 0, 6);                   // main mast and its net
  b.tower(15, 10, 5); b.ramp(15, 11, 0, 5);                   // fore mast
  b.bridge(12, 10, 14, 10, 5);                                // rigging between the masts
  b.slide(5, 7, 0, 4);
  b.deck(3, 4, 8, 6, 1); b.deck(9, 6, 10, 7, 1);              // dock and gangway
  b.stumps(9, 4, 12, 4, 1);
  b.deck(13, 3, 15, 5, 2); b.deck(16, 4, 16, 4, 3);
  b.deck(17, 4, 19, 6, 3); b.ramp(18, 3, 0, 6); b.turret(18, 2, 6); // lighthouse
  b.bridge(18, 7, 18, 8, 3);
  b.beam(13, 14, 13, 16, 2); b.deck(12, 17, 14, 18, 1);       // the plank and the rowboat
  b.stumps(10, 17, 11, 17, 1); b.deck(7, 16, 9, 18, 1);
  b.beam(9, 14, 9, 15, 2);
  b.wall(16, 13, 2); b.wall(3, 4, 1);
  b.swing(3, 16); b.swing(17, 16); b.swing(1, 9, 0);
  // below decks: a bilge to belly through along the keel, a hold under the quarterdeck, both reached from the gangway
  b.under(8, 10, 17, 11, U.LOWER); b.under(13, 8, 13, 13, U.LOWER); b.under(18, 10, 19, 11, U.LOWER); b.under(17, 9, 17, 9, U.LOWER);
  b.under(4, 8, 7, 13, U.LOWER | U.UPPER); b.hatch(6, 12); b.hatch(13, 12); b.hatch(17, 9);
  b.under(17, 4, 19, 6, U.LOWER); b.hatch(19, 4);
  b.net(12, 8, 14, 9, 2);                                    // cargo netting on the foredeck: a preacher trap
  return b.f;
}

function labyrinth(seed = 7) {
  const rnd = mulberry(seed);
  const b = B('The labyrinth');
  const f = b.f, W = 21;                       // odd-sized maze inside the 22 grid
  const carved = new Uint8Array(W * W);
  const stack = [[1, 1]]; carved[W + 1] = 1;
  while (stack.length) {
    const [x, z] = stack[stack.length - 1];
    const opts = [];
    for (let d = 0; d < 4; d++) {
      const nx = x + DX[d] * 2, nz = z + DZ[d] * 2;
      if (nx > 0 && nz > 0 && nx < W - 1 && nz < W - 1 && !carved[nz * W + nx]) opts.push(d);
    }
    if (!opts.length) { stack.pop(); continue; }
    const d = opts[(rnd() * opts.length) | 0];
    carved[(z + DZ[d]) * W + x + DX[d]] = 1; carved[(z + DZ[d] * 2) * W + x + DX[d] * 2] = 1;
    stack.push([x + DX[d] * 2, z + DZ[d] * 2]);
  }
  // braid: knock through some walls so there are loops to run
  for (let z = 1; z < W - 1; z++) for (let x = 1; x < W - 1; x++) {
    if (carved[z * W + x] || ((x + z) & 1) === 0) continue;
    const horiz = carved[z * W + x - 1] && carved[z * W + x + 1], vert = carved[(z - 1) * W + x] && carved[(z + 1) * W + x];
    if ((horiz || vert) && rnd() < 0.3) carved[z * W + x] = 1;
  }
  for (let z = 0; z < W; z++) for (let x = 0; x < W; x++) {
    if (carved[z * W + x]) setCell(f, x, z, T.DECK, 1 + (rnd() < 0.12 ? 1 : 0));
    else if (x > 0 && z > 0 && x < W - 1 && z < W - 1 && rnd() < 0.55) setCell(f, x, z, T.WALL, 1);
  }
  for (const [x, z] of [[1, 1], [19, 1], [1, 19], [19, 19], [9, 9], [11, 11]]) setCell(f, x, z, T.TOWER, 2);
  setCell(f, 9, 11, T.TURRET, 2); setCell(f, 11, 9, T.TURRET, 2);
  return f;
}

// Carve a braided maze on an odd-sized lattice; returns a W*W Uint8Array of corridor cells.
function carveMaze(W, rnd, braid) {
  const carved = new Uint8Array(W * W);
  const stack = [[1, 1]]; carved[W + 1] = 1;
  while (stack.length) {
    const [x, z] = stack[stack.length - 1];
    const opts = [];
    for (let d = 0; d < 4; d++) {
      const nx = x + DX[d] * 2, nz = z + DZ[d] * 2;
      if (nx > 0 && nz > 0 && nx < W - 1 && nz < W - 1 && !carved[nz * W + nx]) opts.push(d);
    }
    if (!opts.length) { stack.pop(); continue; }
    const d = opts[(rnd() * opts.length) | 0];
    carved[(z + DZ[d]) * W + x + DX[d]] = 1; carved[(z + DZ[d] * 2) * W + x + DX[d] * 2] = 1;
    stack.push([x + DX[d] * 2, z + DZ[d] * 2]);
  }
  for (let z = 1; z < W - 1; z++) for (let x = 1; x < W - 1; x++) {
    if (carved[z * W + x] || ((x + z) & 1) === 0) continue;
    const horiz = carved[z * W + x - 1] && carved[z * W + x + 1], vert = carved[(z - 1) * W + x] && carved[(z + 1) * W + x];
    if ((horiz || vert) && rnd() < braid) carved[z * W + x] = 1;
  }
  return carved;
}

// Mecca: a terraced plateau with two storeys of catacombs under it. The lower maze is entered
// from the boardwalk that rings the plateau, the upper one from the four bastions, and hatches
// join both to the top. Under the outer terrace there is only room to go on your belly.
function mecca() {
  const b = B('Mecca'), f = b.f;
  const rot = k => (x, z) => { for (let i = 0; i < k; i++) [x, z] = [21 - z, x]; return [x, z]; };
  b.deck(3, 3, 18, 18, 1);                                   // the ring boardwalk (its middle is built over next)
  b.deck(4, 4, 17, 17, 4); b.deck(6, 6, 15, 15, 5); b.deck(9, 9, 12, 12, 6);   // three terraces
  b.tower(10, 10, 7); b.tower(11, 11, 7);
  for (const [x, z] of [[4, 4], [17, 4], [4, 17], [17, 17]]) b.turret(x, z, 5);
  for (let k = 0; k < 4; k++) {
    const R = rot(k), P = (x, z) => R(x, z), put = (x, z, t, l, r = 0) => { const [X, Z] = P(x, z); setCell(f, X, Z, t, l, r); };
    const dir = d => (d + k) & 3;
    // a bastion: half way up, with a doorway into the upper catacombs and cleats on to the top
    for (const [x, z] of [[2, 10], [2, 11], [2, 12], [3, 10], [3, 11]]) put(x, z, T.DECK, 2);
    put(3, 12, T.RAMP, 4, dir(1)); put(2, 13, T.DECK, 1);
    // a steep net straight up the side, from its own landing
    for (const z of [5, 6, 7]) put(2, z, T.DECK, 1);
    put(3, 6, T.RAMP, 4, dir(1));
    // a slide back down
    for (const z of [14, 15, 16]) put(2, z, T.DECK, 1);
    put(3, 15, T.SLIDE, 4, dir(3));
    // corner outpost, with monkey bars along the edge to a perch above the net landing
    for (let z = 0; z <= 2; z++) for (let x = 0; x <= 2; x++) put(x, z, T.DECK, 2);
    put(1, 1, T.TOWER, 3); put(3, 2, T.DECK, 1);
    put(1, 3, T.BARS, 2, dir(0) & 1); put(1, 4, T.BARS, 2, dir(0) & 1); put(1, 5, T.DECK, 2);
    // preacher traps on the corners of the ring
    put(3, 3, T.NET, 1); put(3, 4, T.NET, 1); put(4, 3, T.NET, 1);
    if (k & 1) put(3, 8, T.SWING, 1, dir(0) & 1);             // a swing set in the way: over it, or round by the mulch
  }
  // the catacombs
  const low = carveMaze(13, mulberry(11), 0.22), up = carveMaze(13, mulberry(23), 0.3);
  const L = (x, z) => setUnder(f, x, z, f.u[z * f.w + x] | U.LOWER), Up = (x, z) => setUnder(f, x, z, f.u[z * f.w + x] | U.UPPER);
  for (let z = 0; z < 13; z++) for (let x = 0; x < 13; x++) {
    if (low[z * 13 + x]) L(x + 4, z + 4);
    if (up[z * 13 + x]) Up(x + 5, z + 5);
  }
  for (let k = 0; k < 4; k++) {
    const R = rot(k);
    for (const [x, z] of [[4, 9], [5, 9]]) L(...R(x, z));                  // lower doorways off the ring
    for (const [x, z] of [[4, 10], [4, 11], [5, 10], [5, 11], [6, 11]]) Up(...R(x, z));   // upper doorways off the bastions
  }
  for (const [x, z] of [[5, 5], [15, 5], [5, 15], [15, 15], [9, 7], [11, 13], [7, 11], [13, 9], [10, 10]]) {
    // a hatch near each of these, wherever both storeys happen to cross
    let best = null;
    for (let dz = -2; dz <= 2; dz++) for (let dx = -2; dx <= 2; dx++) {
      const c = (z + dz) * f.w + x + dx, d = Math.abs(dx) + Math.abs(dz);
      if ((f.u[c] & 3) === 3 && !(f.u[c] & U.HATCH) && (!best || d < best.d)) best = { x: x + dx, z: z + dz, d };
    }
    if (best) b.hatch(best.x, best.z);
  }
  return f;
}

export const PRESETS = [
  { id: 'castle', name: 'Castle keep', make: castleKeep, note: 'Walled courtyard, four turrets, a keep with a slide and a drawbridge. A crypt under the walls.' },
  { id: 'dragon', name: 'Dragon run', make: dragonRun, note: 'One long serpent of bridges and tunnels with feet you can climb, and a hollow skull.' },
  { id: 'ship', name: 'Shipwreck cove', make: shipwreck, note: 'A ship with two masts, a plank to walk, a lighthouse, and a bilge to belly through.' },
  { id: 'maze', name: 'The labyrinth', make: () => labyrinth(7), note: 'Low boardwalk maze. Short sight lines, plenty of corners.' },
  { id: 'mecca', name: 'Mecca', make: mecca, note: 'A terraced plateau over two storeys of catacombs. Bring your elbows.' },
];
export function generateField(seed) {
  const rnd = mulberry(seed);
  const b = B('Community build ' + (seed % 1000));
  const f = b.f, hubs = [];
  // a loose five-by-five lattice of platforms that fills the lot, with a few left out
  const at = [2, 6, 11, 15, 19], grid = [];
  for (let j = 0; j < 5; j++) for (let i = 0; i < 5; i++) {
    if (rnd() < 0.14) { grid.push(-1); continue; }
    const big = rnd() < 0.72, jit = big ? 0 : ((rnd() * 3) | 0) - 1;
    grid.push(hubs.length);
    hubs.push({ x: at[i] + (rnd() < 0.5 ? jit : 0), z: at[j] + (rnd() < 0.5 ? 0 : jit), l: 1 + ((rnd() * 5) | 0), big, i, j, net: rnd() < 0.1 });
  }
  const inHub = (x, z) => hubs.some(h => Math.abs(h.x - x) <= (h.big ? 1 : 0) && Math.abs(h.z - z) <= (h.big ? 1 : 0));
  let nets = 0;
  for (const h of hubs) {
    const s = h.big ? 1 : 0;
    if (h.net && h.big && nets++ >= 2) h.net = false;
    if (h.net && h.big) { h.l = Math.min(h.l, 3); b.net(h.x - s, h.z - s, h.x + s, h.z + s, h.l); continue; }   // a preacher trap
    b.deck(h.x - s, h.z - s, h.x + s, h.z + s, h.l);
    const pick = rnd();
    if (pick < 0.4) b.tower(h.x, h.z, Math.min(MAXL, h.l + 1));
    else if (pick < 0.6) b.turret(h.x, h.z, Math.min(MAXL, h.l + 1));
  }
  // join neighbours on the lattice: a spanning tree first, then about half of what is left, for loops
  const cand = [];
  for (let j = 0; j < 5; j++) for (let i = 0; i < 5; i++) {
    const a = grid[j * 5 + i]; if (a < 0) continue;
    for (const [di, dj] of [[1, 0], [0, 1], [2, 0], [0, 2]]) {
      const ii = i + di, jj = j + dj; if (ii > 4 || jj > 4) continue;
      const o = grid[jj * 5 + ii]; if (o < 0) continue;
      if ((di === 2 && grid[j * 5 + i + 1] >= 0) || (dj === 2 && grid[(j + 1) * 5 + i] >= 0)) continue;   // only across a hole
      cand.push({ i: a, j: o, w: rnd() + (di + dj - 1) * 2 });
    }
  }
  cand.sort((p, q) => p.w - q.w);
  const par = hubs.map((_, i) => i), find = i => (par[i] === i ? i : (par[i] = find(par[i])));
  const links = [];
  for (const e of cand) { const a = find(e.i), o = find(e.j); if (a !== o) { par[a] = o; links.push(e); e.used = true; } }
  for (const e of cand) if (!e.used && rnd() < 0.5) { e.extra = true; links.push(e); }
  const kinds = [T.DECK, T.DECK, T.DECK, T.BRIDGE, T.BRIDGE, T.TUNNEL, T.BEAM, T.STUMPS, T.BARS, T.NET];
  for (const { i, j, extra } of links) {
    const A = hubs[i], Bh = hubs[j];
    const cells = [];
    const xFirst = rnd() < 0.5;
    let x = A.x, z = A.z;
    const walkX = () => { while (x !== Bh.x) { x += Math.sign(Bh.x - x); cells.push([x, z, 1]); } };
    const walkZ = () => { while (z !== Bh.z) { z += Math.sign(Bh.z - z); cells.push([x, z, 0]); } };
    if (xFirst) { walkX(); walkZ(); } else { walkZ(); walkX(); }
    const span = cells.filter(([cx, cz]) => !inHub(cx, cz));
    if (!span.length) continue;
    let kind = kinds[(rnd() * kinds.length) | 0];
    let cl = Math.min(A.l, Bh.l);
    const straight = span.every(c => c[2] === span[0][2]);
    if (kind === T.BARS && (A.l !== Bh.l || !straight || span.some(([cx, cz]) => f.t[cz * f.w + cx]))) kind = T.DECK;   // bars want level ends and a clear run
    if (kind === T.BEAM || kind === T.STUMPS) cl = Math.min(cl, 2);
    // now and then the extra way across is a one-cell gap with a swing set planted in it: jump it, or climb over
    if (extra && span.length === 1 && A.l === Bh.l && A.l <= 3 && !(A.net && A.big) && !(Bh.net && Bh.big) && !f.t[span[0][1] * f.w + span[0][0]] && rnd() < 0.6) {
      setCell(f, span[0][0], span[0][1], T.SWING, 1, span[0][2] ^ 1); continue;
    }
    span.forEach(([cx, cz, ax], k) => {
      if (f.t[cz * f.w + cx]) return;                          // keep whatever is already built there
      const prev = span[k - 1], next = span[k + 1];
      const corner = (prev && prev[2] !== ax) || (next && next[2] !== ax);
      setCell(f, cx, cz, corner ? T.DECK : kind, cl, ax);
      if ((corner || kind === T.DECK) && cl >= 2 && rnd() < 0.7) setUnder(f, cx, cz, U.LOWER);   // a crawl under the walkway
    });
    // where a span meets a much higher platform, the last cell becomes a ramp or net
    const fix = (cell, hub) => {
      if (!cell || hub.l - cl < 2) return;
      const [cx, cz] = cell;
      for (let d = 0; d < 4; d++) {
        if (inHub(cx + DX[d], cz + DZ[d]) && Math.abs(hub.x - cx - DX[d]) <= 1 && Math.abs(hub.z - cz - DZ[d]) <= 1) {
          setCell(f, cx, cz, T.RAMP, hub.l, d); return;
        }
      }
    };
    fix(span[0], A); fix(span[span.length - 1], Bh);
  }
  // catacombs under the taller platforms, each with a hatch; two storeys under the tallest
  for (const h of hubs) {
    if (h.l < 2 || (h.net && h.big) || rnd() < 0.25) continue;
    const s = h.big ? 1 : 0, bits = U.LOWER | (h.l >= 4 && rnd() < 0.7 ? U.UPPER : 0);
    b.under(h.x - s, h.z - s, h.x + s, h.z + s, bits);
    b.hatch(h.x, h.z);
  }
  // a slide off a tall platform, wherever one can land on lower wood that is already there
  const flatT = t => t === T.DECK || t === T.TOWER || t === T.TURRET;
  let slides = 0;
  for (const h of hubs.slice().sort((p, q) => q.l - p.l)) {
    if (h.l < 3 || slides >= 4) continue;
    const s = h.big ? 1 : 0;
    let done = false;
    for (let d = 0; d < 4 && !done; d++) for (let off = -s; off <= s && !done; off++) {
      const sx = h.x + DX[d] * (s + 1) + (DX[d] ? 0 : off), sz = h.z + DZ[d] * (s + 1) + (DZ[d] ? 0 : off);
      const lx = sx + DX[d], lz = sz + DZ[d];
      if (sx < 0 || sz < 0 || sx >= f.w || sz >= f.h || lx < 0 || lz < 0 || lx >= f.w || lz >= f.h) continue;
      const lc = lz * f.w + lx;
      if (!f.t[sz * f.w + sx] && flatT(f.t[lc]) && f.l[lc] <= h.l - 2) { setCell(f, sx, sz, T.SLIDE, h.l, d); slides++; done = true; }
    }
  }
  for (let k = 0, placed = 0; k < 60 && placed < 2; k++) {
    const x = 1 + ((rnd() * 20) | 0), z = 1 + ((rnd() * 20) | 0);
    let clear = true;
    for (let dz = -1; dz <= 1; dz++) for (let dx = -1; dx <= 1; dx++) if (f.t[(z + dz) * f.w + x + dx]) clear = false;
    if (clear) { setCell(f, x, z, T.SWING, 1, (rnd() * 2) | 0); placed++; }
  }
  return f;
}
