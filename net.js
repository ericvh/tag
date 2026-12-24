// net.js — playing together through a NATS relay.
//
// One player hosts: their browser runs the whole game (sim.js) and publishes
// snapshots. Guests move themselves, tell the host where they are and what
// they did, and draw what the host says is happening. Everything travels as
// JSON on subjects under  vtag.<room>.
//
//   hello   guest -> all    I am here (repeated as a heartbeat)
//   lobby   host  -> all    who is in the room, and whether a game is on
//   start   host  -> all    the field, the options and who has which seat
//   in      guest -> host   where I am, which way I face (15 a second)
//   act     guest -> host   something I pressed: ready, tag, grab, a power
//   snap    host  -> all    where everyone and everything is (12 a second)
//   ev      host  -> all    things that just happened: howls, stakings, counts
//   bye     guest -> all    I have left
//   end     host  -> all    the room is closed
//   rtc.<id> any -> one     WebRTC offers, answers and candidates for voice
//
// The relay is only ever used through openRelay(), so another pub/sub service
// could be dropped in by writing one more function with the same four methods.

const NATS_LIB = 'https://cdn.jsdelivr.net/npm/nats.ws@1.30.3/esm/nats.js';

export async function openRelay(url, token) {
  const { connect, JSONCodec } = await import(NATS_LIB);
  const opts = { servers: url, name: 'vampire-tag', noEcho: true, maxReconnectAttempts: 8, reconnectTimeWait: 800, timeout: 6000 };
  if (token) opts.token = token;
  const nc = await connect(opts);
  const jc = JSONCodec();
  return {
    publish(subject, obj) { try { nc.publish(subject, jc.encode(obj)); } catch { /* closed */ } },
    subscribe(pattern, fn) {
      const sub = nc.subscribe(pattern);
      (async () => { for await (const m of sub) { let o; try { o = jc.decode(m.data); } catch { continue; } try { fn(m.subject, o); } catch (e) { console.error(e); } } })();
      return () => sub.unsubscribe();
    },
    closed: nc.closed(),
    close() { return nc.close().catch(() => {}); },
  };
}

const newId = () => Array.from(crypto.getRandomValues(new Uint8Array(6)), b => 'abcdefghjkmnpqrstuvwxyz23456789'[b % 31]).join('');
export const cleanRoom = s => String(s || '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 8);
export const randomRoom = () => Array.from(crypto.getRandomValues(new Uint8Array(4)), b => 'ABCDEFGHJKLMNPQRSTUVWXYZ'[b % 24]).join('');
const cleanName = s => String(s || '').replace(/[\u0000-\u001f<>]/g, '').trim().slice(0, 16) || 'Player';

// on: { roster(), start(msg), snap(msg), events(list), lost(reason), rtc(from, msg), peerGone(cid) }
export async function joinRoom({ url, token, room, name, host, on, who }) {
  const relay = await openRelay(url, token);
  const cid = newId(), pre = `vtag.${room}.`;
  const net = {
    relay, cid, room, name: cleanName(name), role: host ? 'host' : 'guest', state: 'lobby', hostCid: host ? cid : null, hostName: '',
    roster: new Map(),            // cid -> { cid, name, voice, last, seat }
    voice: false, lastHost: performance.now(), closed: false,
    inputs: new Map(), pend: new Map(),      // host: latest input and unspent presses, by seat
    snapT: 0, inT: 0, lobbyT: 0, helloT: 0, helloN: 0,
    pub: (kind, obj) => relay.publish(pre + kind, obj),
  };
  const seen = [];
  const unsub = relay.subscribe(pre + '>', (subject, m) => {
    const kind = subject.slice(pre.length), now = performance.now();
    if (kind.startsWith('rtc.')) { if (kind.slice(4) === cid && m && m.from) on.rtc(m.from, m); return; }
    if (!net.ready) { seen.push(kind); if (kind !== 'lobby' && kind !== 'end') return; }
    if (net.role === 'host') {
      if (kind === 'hello' && m.cid) {
        let p = net.roster.get(m.cid);
        if (!p) { if (net.roster.size >= 13) return; p = { cid: m.cid, seat: -1 }; net.roster.set(m.cid, p); net.lobbyT = 0; }
        const changed = p.name !== cleanName(m.name) || p.voice !== !!m.voice;
        p.name = cleanName(m.name); p.voice = !!m.voice; p.last = now;
        if (m.ch !== undefined) p.ch = m.ch && typeof m.ch === 'object' ? m.ch : null;   // the character they play; checked before it is used
        if (changed) { net.lobbyT = 0; on.roster(); }
      } else if (kind === 'bye' && net.roster.has(m.cid)) { drop(m.cid); }
      else if (kind === 'in') { const p = net.roster.get(m.cid); if (p && p.seat > 0) { net.inputs.set(p.seat, m); p.last = now; } }
      else if (kind === 'act') { const p = net.roster.get(m.cid); if (p && p.seat > 0 && m.e) net.pend.set(p.seat, Object.assign(net.pend.get(p.seat) || {}, m.e)); }
      else if (kind === 'lobby' && m.host !== cid) net.clash = true;        // someone else is hosting this code
    } else {
      if (kind === 'lobby') {
        net.lastHost = now; net.hostCid = m.host; net.hostName = m.name; net.state = m.state; net.fieldName = m.field;
        net.roster.clear(); for (const p of m.players || []) net.roster.set(p.cid, p);
        net.inRoom = net.roster.has(cid); on.roster();
      } else if (kind === 'start') { net.lastHost = now; net.state = 'play'; on.start(m); }
      else if (kind === 'snap') { net.lastHost = now; on.snap(m); }
      else if (kind === 'ev') on.events(m.l || []);
      else if (kind === 'end') on.lost('The host closed the room.');
      else if (kind === 'bye' && m.cid) on.peerGone(m.cid);
    }
  });
  function drop(id) { const p = net.roster.get(id); net.roster.delete(id); net.lobbyT = 0; on.peerGone(id, p ? p.seat : -1); on.roster(); }

  // Is anyone already hosting this code? Listen for a moment before deciding.
  await new Promise(r => setTimeout(r, host ? 1300 : 2600));
  if (host && seen.includes('lobby')) { unsub(); await relay.close(); throw new Error(`Room ${room} already has a host on this relay. Join it, or pick another code.`); }
  if (!host && !net.hostCid) { unsub(); await relay.close(); throw new Error(`Nobody is hosting room ${room} on this relay yet.`); }
  net.ready = true;
  relay.closed.then(() => { if (!net.closed) on.lost('The connection to the relay dropped.'); });

  // called every frame by the page
  net.tick = (now) => {
    if (net.closed) return;
    if (net.role === 'host') {
      for (const p of [...net.roster.values()]) if (now - p.last > 8000) drop(p.cid);
      if (now - net.lobbyT > 1000) {
        net.lobbyT = now;
        net.pub('lobby', { host: cid, name: net.name, state: net.state, field: net.fieldName || '', players: [{ cid, name: net.name, voice: net.voice, seat: 0 }, ...[...net.roster.values()].map(p => ({ cid: p.cid, name: p.name, voice: p.voice, seat: p.seat }))] });
      }
    } else {
      if (now - net.helloT > 2000) {
        // the character rides along on the first hello and every fifth after, in case the host missed it
        net.helloT = now; const h = { cid, name: net.name, voice: net.voice };
        if (net.helloN++ % 5 === 0) { const ch = who ? who() : null; h.ch = ch && JSON.stringify(ch).length < 60000 ? ch : null; }
        net.pub('hello', h);
      }
      if (now - net.lastHost > 9000) on.lost('Lost touch with the host.');
    }
  };
  net.everyone = () => net.role === 'host'
    ? [{ cid, name: net.name, voice: net.voice, seat: 0 }, ...net.roster.values()]
    : [...net.roster.values()];
  net.setVoice = v => { net.voice = v; net.helloT = 0; net.lobbyT = 0; };
  net.leave = async () => {
    if (net.closed) return; net.closed = true;
    net.pub(net.role === 'host' ? 'end' : 'bye', { cid });
    unsub(); await new Promise(r => setTimeout(r, 60)); await relay.close();
  };
  net.tick(performance.now());
  return net;
}

// =============================== what goes over the wire ===============================

const r2 = v => Math.round(v * 100) / 100, r1 = v => Math.max(0, Math.round(v * 10) / 10);

// host -> everyone, when the cards are dealt
export function encodeStart(g, fieldCode, seats, cast) {
  return {
    field: fieldCode, opts: { conceal: g.opts.conceal, sunrise: g.opts.sunrise, dark: g.opts.dark, ground: g.opts.ground, hightower: g.opts.hightower, skill: g.opts.skill },
    n: g.N, seats, agents: g.agents.map(a => [a.num, a.name || '', a.isPlayer ? 1 : 0]), weapons: g.weapons.map(w => w.kind),
    cast: cast || null,      // who each seat is: { look, lines } or 0 for a stranger
  };
}

const CLING_YAW = [Math.PI, Math.PI / 2, 0, -Math.PI / 2];   // someone hanging on a wall is drawn facing it
export function encodeSnap(g) {
  const p = {};
  for (const a of g.agents) {
    if (!a.isPlayer || a.id === 0) continue;
    const tl = []; for (const [k, v] of a.tossLock) if (v > g.t) tl.push([k, r1(v - g.t)]);
    p[a.id] = { k: Array.from(a.know), pw: (a.powers.bat ? 1 : 0) | (a.powers.snatch ? 2 : 0) | (a.powers.mes ? 4 : 0), wd: a.ward ? a.ward.id : -1, fx: r2(a.fleeX), fz: r2(a.fleeZ), tg: a.tags, sk: a.stakes, tl };
  }
  return {
    t: r2(g.t), ph: g.phase, hd: g.head, pa: r2(g.playAt), c: g.count ? [g.count.kind, g.count.next] : 0,
    a: g.agents.map(a => [r2(a.x), r2(a.y), r2(a.z), r2(a.cling ? CLING_YAW[a.cling.d & 3] : a.yaw), a.ghost ? 2 : a.role === 'vampire' ? 1 : 0,
      (a.moving ? 1 : 0) | (a.shield ? 2 : 0) | (a.bat ? 16 : 0) | (a.isPlayer ? 64 : 0) | (a.pose ? 128 : 0) | (a.ready ? 256 : 0) | (a.waveT > 0 ? 512 : 0) | (a.climb || a.hang || a.climbing ? 1024 : 0) | ((a.post & 3) << 11) | (a.onBars ? 8192 : 0) | (a.running ? 16384 : 0) | (a.cling ? 32768 : 0) | (a.sneak ? 65536 : 0),
      r1(a.grace), r1(a.stun), r1(a.flee), a.reachT > 0 ? r2(a.reachT) : 0, a.tp]),
    w: g.weapons.map(w => [r2(w.x), r2(w.y), r2(w.z), w.holder ? w.holder.id : -1, w.hand, w.fly ? 1 : 0]),
    p,
  };
}

// A guest's stand-in for the game: the same shape as the real thing, filled from snapshots.
export function makeGuestGame(F, m, myId) {
  const N = m.n;
  const g = {
    F, opts: m.opts, N, t: 0, phase: 'deal', head: -1, playAt: 127.5, count: null, over: null, events: [], guest: true, myId, fresh: true, snapEvery: 90,
    agents: m.agents.map(([num, name, human], i) => ({
      id: i, num, name, isPlayer: !!human, role: 'human', ghost: false, x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, yaw: 0, grounded: true, onWood: true, jumped: false,
      stun: 0, grace: 0, flee: 0, fleeX: 0, fleeZ: 0, bat: null, shield: false, reachT: 0, waveT: 0, ward: null, held: [], moving: false, tp: 0,
      powers: { bat: false, snatch: false, mes: false }, know: new Uint8Array(N), tossLock: new Map(), tags: 0, stakes: 0,
      cling: null, sneak: false, post: 0, layer: -1, room: 1e9, onBars: false, autoHang: true, barsOff: 0, duck: 0, stam: 1, winded: false, running: false, toWood: null,
      i0: [0, 0, 0, 0], i1: [0, 0, 0, 0], it: 0,
    })),
    weapons: m.weapons.map((kind, i) => ({ id: i, kind, x: 0, y: 0, z: 0, holder: null, hand: 0, fly: null, i0: [0, 0, 0], i1: [0, 0, 0], it: 0 })),
  };
  return g;
}

export function applySnap(g, s, now) {
  const me = g.agents[g.myId];
  if (Math.abs(g.t - s.t) > 0.3 || g.fresh) g.t = s.t;
  g.phase = s.ph; g.head = s.hd; if (s.pa) g.playAt = s.pa; g.count = s.c ? { kind: s.c[0], next: s.c[1] } : null;
  if (g.lastSnap) g.snapEvery += (Math.min(300, now - g.lastSnap) - g.snapEvery) * 0.2;
  g.lastSnap = now;
  s.a.forEach((v, i) => {
    const a = g.agents[i]; if (!a) return;
    a.role = v[4] === 2 ? 'ghost' : v[4] === 1 ? 'vampire' : 'human'; a.ghost = v[4] === 2;
    const batting = !!(v[5] & 16);
    a.isPlayer = !!(v[5] & 64); a.pose = !!(v[5] & 128); a.ready = !!(v[5] & 256); if (v[5] & 512) a.waveT = Math.max(a.waveT || 0, 0.25);
    a.grace = v[6]; a.stun = v[7]; a.flee = v[8]; a.reachT = Math.max(a.reachT, v[9]);
    if (a === me) {
      // I move myself; the host only places me at the deal and when a power carries me
      if (g.fresh || batting || v[10] !== a.tp) { a.x = v[0]; a.y = v[1]; a.z = v[2]; a.vy = 0; a.grounded = true; a.onWood = true; a.layer = -1; a.onBars = false; a.climb = null; a.cling = null; if (g.fresh) { a.yaw = v[3]; g.spawnYaw = v[3]; } }
      a.bat = batting ? { remote: true } : null; a.tp = v[10];
    } else {
      a.moving = !!(v[5] & 1); a.shield = !!(v[5] & 2); a.climbing = !!(v[5] & 1024); a.post = (v[5] >> 11) & 3; a.onBars = !!(v[5] & 8192); a.running = !!(v[5] & 16384); a.clinging = !!(v[5] & 32768); a.sneak = !!(v[5] & 65536);
      a.i0 = g.fresh ? [v[0], v[1], v[2], v[3]] : [a.x, a.y, a.z, a.yaw]; a.i1 = [v[0], v[1], v[2], v[3]]; a.it = now;
      if (g.fresh) { a.x = v[0]; a.y = v[1]; a.z = v[2]; a.yaw = v[3]; }
    }
    a.held.length = 0;
  });
  s.w.forEach((v, i) => {
    const w = g.weapons[i]; if (!w) return;
    w.holder = v[3] >= 0 ? g.agents[v[3]] : null; w.hand = v[4]; w.fly = v[5] ? { remote: true } : null;
    if (w.holder) w.holder.held.push(w);
    w.i0 = g.fresh ? [v[0], v[1], v[2]] : [w.x, w.y, w.z]; w.i1 = [v[0], v[1], v[2]]; w.it = now;
  });
  const mine = s.p && s.p[g.myId];
  if (mine && me) {
    me.know.set(mine.k); me.powers.bat = !!(mine.pw & 1); me.powers.snatch = !!(mine.pw & 2); me.powers.mes = !!(mine.pw & 4);
    me.ward = mine.wd >= 0 ? g.agents[mine.wd] : null; me.fleeX = mine.fx; me.fleeZ = mine.fz; me.tags = mine.tg; me.stakes = mine.sk;
    me.tossLock.clear(); for (const [k, v] of mine.tl) me.tossLock.set(k, g.t + v);
  }
  g.fresh = false;
}

// Slide everyone else toward where the host last said they were.
export function guestTick(g, dt, now) {
  g.t += dt;
  const me = g.agents[g.myId], span = Math.max(60, g.snapEvery);
  for (const a of g.agents) {
    if (a.reachT > 0) a.reachT -= dt;
    if (a.waveT > 0) a.waveT -= dt;
    if (a === me) continue;
    const u = Math.min(1, (now - a.it) / span);
    a.x = a.i0[0] + (a.i1[0] - a.i0[0]) * u; a.y = a.i0[1] + (a.i1[1] - a.i0[1]) * u; a.z = a.i0[2] + (a.i1[2] - a.i0[2]) * u;
    let d = a.i1[3] - a.i0[3]; while (d > Math.PI) d -= 2 * Math.PI; while (d < -Math.PI) d += 2 * Math.PI;
    a.yaw = a.i0[3] + d * u;
  }
  for (const w of g.weapons) {
    const u = Math.min(1, (now - w.it) / span);
    w.x = w.i0[0] + (w.i1[0] - w.i0[0]) * u; w.y = w.i0[1] + (w.i1[1] - w.i0[1]) * u; w.z = w.i0[2] + (w.i1[2] - w.i0[2]) * u;
  }
}
