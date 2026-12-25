class_name Sim
extends RefCounted
## The game itself: field geometry, stay-on-the-wood physics, the rules of Vampire Tag and the
## computer players. A port of site/sim.js, kept in the same order and with the same names so the
## two can be read side by side. No nodes and no rendering, so whole games run headless
## (see tests/). Objects from the JavaScript are Dictionaries here, read with the same dot syntax.

# ---- the field data model (site/fields.js) ----
const GW := 22
const GH := 22
const CELL := 1.5        # metres per cell
const LVL := 0.5         # metres per height level
const MAXL := 7
enum T { EMPTY, DECK, RAMP, SLIDE, BRIDGE, TUNNEL, TOWER, TURRET, BEAM, STUMPS, WALL, SWING, NET, BARS }
const U_LOWER := 1
const U_UPPER := 2
const U_HATCH := 4
const DX: Array[int] = [0, 1, 0, -1]     # 0 north (-z), 1 east (+x), 2 south (+z), 3 west (-x)
const DZ: Array[int] = [-1, 0, 1, 0]

static func canHaveCatacomb(t: int, l: int) -> bool:
  return (t == 1 or t == 6 or t == 7) and l >= 2

## The same generator as the web game, so a seed gives the same game in both.
class Rng:
  var s: int
  func _init(sd: int) -> void:
    s = sd & 0xFFFFFFFF
  static func imul(a: int, b: int) -> int:
    return ((a & 0xFFFFFFFF) * (b & 0xFFFFFFFF)) & 0xFFFFFFFF
  func next() -> float:
    s = (s + 0x6D2B79F5) & 0xFFFFFFFF
    var t: int = imul(s ^ (s >> 15), 1 | s)
    t = ((t + imul(t ^ (t >> 7), 61 | t)) & 0xFFFFFFFF) ^ t
    return float((t ^ (t >> 14)) & 0xFFFFFFFF) / 4294967296.0

static func blankField(name: String = "Untitled playground") -> Dictionary:
  var n := GW * GH
  var f := { name = name, w = GW, h = GH, t = PackedByteArray(), l = PackedByteArray(), r = PackedByteArray(), u = PackedByteArray() }
  f.t.resize(n); f.l.resize(n); f.r.resize(n); f.u.resize(n)
  return f

static func setUnder(f: Dictionary, x: int, z: int, bits: int) -> void:
  if x < 0 or z < 0 or x >= f.w or z >= f.h: return
  var c: int = z * f.w + x
  if not canHaveCatacomb(f.t[c], f.l[c]): return
  if f.l[c] < 4: bits &= ~U_UPPER
  f.u[c] = (bits & 7) if (bits & 3) else 0

static func _b36(s: String) -> int:
  var v := 0
  for ch in s.to_lower():
    var k := "0123456789abcdefghijklmnopqrstuvwxyz".find(ch)
    if k < 0: return -1
    v = v * 36 + k
  return v if s.length() else -1

## Reads a "VT2~name~22x22~data" share code (and the older VT1). Returns {} and sets `why` on a bad one.
static func decodeField(code: String) -> Dictionary:
  var parts := code.strip_edges().split("~")
  if parts.size() != 4 or (parts[0] != "VT1" and parts[0] != "VT2"): return { error = "That is not a Vampire tag field code. Codes start with VT2~" }
  if parts[2] != "%dx%d" % [GW, GH]: return { error = "This build only reads %dx%d fields; the code says %s." % [GW, GH, parts[2]] }
  var f := blankField(parts[1] if parts[1] != "" else "Imported playground")
  var base := 12 if parts[0] == "VT1" else 16
  var d: String = parts[3]
  var c := 0
  var under := 0
  var i := 0
  var n: int = f.t.size()
  while i < d.length() and c < n:
    if d[i] == "_":
      c += maxi(0, _b36(d.substr(i + 1, 2))); i += 3; continue
    if d[i] == "!":
      under = d.substr(i + 1, 1).to_int() & 7; i += 2; continue
    var v := _b36(d.substr(i, 2)); i += 2
    if v < 0: return { error = "The field code is damaged part way through." }
    var t := v % base
    var rest := (v - t) / base
    if t > 13: return { error = "The field code names a piece this build does not know." }
    f.t[c] = t
    f.l[c] = clampi(rest % 8, 1, MAXL) if t else 0
    f.r[c] = ((rest >> 3) & 3) if t else 0
    if under:
      setUnder(f, c % GW, c / GW, under); under = 0
    c += 1
  return f

# ---- constants (site/sim.js) ----
const STEP := 0.55        # rise anyone can step up while on wood (one level)
const SCRAMBLE := 1.05    # rise you can haul yourself up from the ground
const AGENT_R := 0.22
const GRAV := 13.0
const JUMP_V := 4.6
const STUN_T := 10.0
const GRACE_T := 10.0
const FLEE_T := 10.0
const CALL_T := 4.0       # "The game is afoot" takes a few seconds to say; nothing is live until it has been said
const RUN := 1.5
const RUN_DRAIN := 1.0 / 6
const REST_MOVING := 1.0 / 15
const REST_STILL := 1.0 / 5
const HANG_DRAIN := 1.0 / 14
const SNEAK := 0.4
const SNEAK_MAX := 1.9
const DEAL_T := 3.5
const HIDE_T := 120.0
const SIGHT := { moonlit = 14.0, dark = 11.0, pitch = 8.0 }
const REACH := 0.95
const PICKUP := 1.4
const UF := 0.1
const CEIL := 0.12
const POST_H: Array[float] = [1.7, 1.0, 0.5]
const POST_SPEED: Array[float] = [1.0, 0.55, 0.3]
const POST_EYE: Array[float] = [1.62, 0.95, 0.32]
const EYE: Array[float] = [1.5, 0.9, 0.3]
const BODY: Array[float] = [1.3, 0.8, 0.25]
const ZONE: Array[float] = [1.0, 0.62, 0.3]

static func hyp(a: float, b: float) -> float:
  return sqrt(a * a + b * b)

static func hangBreath(a: Agent, dt: float) -> bool:
  a.running = false
  a.stam -= HANG_DRAIN * dt
  if a.stam <= 0:
    a.stam = 0.0; a.winded = true
  return a.winded

static func breathe(a: Agent, dt: float, running: bool, moving: bool) -> void:
  if running:
    a.stam -= RUN_DRAIN * dt
    if a.stam <= 0:
      a.stam = 0.0; a.winded = true
  else:
    a.stam = minf(1.0, a.stam + (REST_MOVING if moving else REST_STILL) * dt)
    if a.winded and a.stam >= 0.25: a.winded = false
  a.running = running

## How far away footsteps carry, in metres: who is listening does not need to see you.
static func loudness(a: Agent) -> float:
  if not a.moving or a.ghost or a.bat != null or a.stun > 0 or not (a.grounded or a.onBars or a.cling != null): return 0.0
  if a.cling != null or a.post == 2 or a.sneak: return 1.5
  if a.running: return 10.0
  return 3.5 if (a.onBars or a.post == 1) else 6.0

static func canRun(a: Agent) -> bool:
  return not a.winded and a.stam > 0 and not (a.post > 0) and not a.onBars and a.stun <= 0 and (a.grounded or a.running)

static func FLAT(t: int) -> bool:
  return t == T.DECK or t == T.BRIDGE or t == T.TUNNEL or t == T.TOWER or t == T.TURRET or t == T.NET
static func postureFor(room: float) -> int:
  return 0 if room >= POST_H[0] else (1 if room >= POST_H[1] else 2)
static func SLOPE(t: int) -> bool:
  return t == T.RAMP or t == T.SLIDE
static func NARROW(t: int) -> bool:
  return t == T.BEAM or t == T.STUMPS

# =============================== field ===============================

static func nb(F: Dictionary, c: int, d: int) -> int:
  var x: int = c % F.w + DX[d]
  var z: int = c / F.w + DZ[d]
  return -1 if (x < 0 or z < 0 or x >= F.w or z >= F.h) else z * F.w + x

static func cellAt(F: Dictionary, x: float, z: float) -> int:
  var cx := floori((x - F.ox) / CELL)
  var cz := floori((z - F.oz) / CELL)
  return -1 if (cx < 0 or cz < 0 or cx >= F.w or cz >= F.h) else cz * F.w + cx

static func cellX(F: Dictionary, c: int) -> float:
  return F.ox + (c % F.w + 0.5) * CELL
static func cellZ(F: Dictionary, c: int) -> float:
  return F.oz + (c / F.w + 0.5) * CELL

## Height of the surface you would stand on at (x, z). Sets F.sWood (is it wood?) and F.sCell.
## Ground is height 0 and never wood. Give y, the height of the feet asking, and a deck with
## catacombs under it answers with whichever floor those feet are on or over: then F.sLayer says
## which catacomb (-1 for the deck itself) and F.sCeil how high the ceiling is.
static func surfH(F: Dictionary, x: float, z: float, y = null) -> float:
  var gx: float = (x - F.ox) / CELL
  var gz: float = (z - F.oz) / CELL
  var cx := floori(gx)
  var cz := floori(gz)
  F.sWood = false; F.sCell = -1; F.sLayer = -1; F.sCeil = 1e9
  if cx < 0 or cz < 0 or cx >= F.w or cz >= F.h: return 0.0
  var c: int = cz * F.w + cx
  var t: int = F.t[c]
  F.sCell = c
  if t == 0 or t == T.BARS: return 0.0
  if t == T.SWING:                                   # the tire is a perch
    if hyp(gx - cx - 0.5, gz - cz - 0.5) * CELL <= 0.36:
      F.sWood = true; return 0.9
    return 0.0
  if y != null and F.fl[c] != null:
    var fl: Array = F.fl[c]
    for k in fl.size():
      var next: float = F.ct[c][k]
      if y < next - CEIL - 0.3:
        F.sWood = true; F.sLayer = k; F.sCeil = next - CEIL; return fl[k]
  if FLAT(t):
    F.sWood = true; return F.l[c] * LVL
  if SLOPE(t):
    var fx := gx - cx
    var fz := gz - cz
    var r: int = F.r[c]
    var u: float = (1 - fz) if r == 0 else (fx if r == 1 else (fz if r == 2 else 1 - fx))
    F.sWood = true
    return F.hB[c] + (F.hF[c] - F.hB[c]) * u
  if NARROW(t):
    var lat: float = ((gz - cz) if (F.r[c] & 1) else (gx - cx)) - 0.5
    if absf(lat) * CELL <= (0.22 if t == T.BEAM else 0.4):
      F.sWood = true; return F.l[c] * LVL
    return 0.0
  F.sWood = true
  return (F.l[c] + 4) * LVL     # hut: solid. Nobody walks onto it, but a climber can stand on top

static func edgeH(F: Dictionary, c: int, d: int) -> float:
  if F.t[c] == T.BARS:                               # monkey bars: you hang with your feet at deck height, and only along them
    F.sWood = (d & 1) == (F.r[c] & 1); F.sCell = c
    return F.l[c] * LVL if F.sWood else 0.0
  return surfH(F, F.ox + (c % F.w + 0.5 + DX[d] * 0.46) * CELL, F.oz + (c / F.w + 0.5 + DZ[d] * 0.46) * CELL)

static func _bytes(n: int) -> PackedByteArray:
  var a := PackedByteArray(); a.resize(n); return a
static func _f32(n: int) -> PackedFloat32Array:
  var a := PackedFloat32Array(); a.resize(n); return a
static func _ints(n: int, v: int = 0) -> PackedInt32Array:
  var a := PackedInt32Array(); a.resize(n); a.fill(v); return a
static func _nulls(n: int) -> Array:
  var a := []; a.resize(n); return a

static func compileField(f: Dictionary) -> Dictionary:
  var w: int = f.w
  var h: int = f.h
  var n := w * h
  var F := {
    f = f, w = w, h = h, n = n, ox = -w * CELL / 2, oz = -h * CELL / 2, bx = w * CELL / 2 + 4, bz = h * CELL / 2 + 4,
    t = f.t, l = f.l, r = f.r, u = f.u if f.has("u") and f.u.size() == n else _bytes(n), fl = _nulls(n), ct = _nulls(n), hatch = _bytes(n),
    uopen = _bytes(n * 8), unode = _ints(n * 2, -1), sLayer = -1, sCeil = 1e9,
    hB = _f32(n), hF = _f32(n), slide = _bytes(n),
    rail = _bytes(n * 4), railBase = _f32(n * 4), trun = _ints(n),
    node = _ints(n, -1), nodes = [], entries = [], sWood = false, sCell = -1, stats = null,
  }
  var t: PackedByteArray = F.t
  var l: PackedByteArray = F.l
  var r: PackedByteArray = F.r
  # catacombs: floors under a deck. Lower one just above the mulch; upper one half way up, under tall decks only.
  for c in n:
    var bits: int = F.u[c]
    if not (bits & 3) or not canHaveCatacomb(t[c], l[c]): continue
    var fl := []
    var ct := []
    var top := l[c] * LVL
    var mid := (top + UF) / 2
    if bits & U_LOWER:
      fl.append(UF); ct.append(mid if l[c] >= 4 else top)
    if (bits & U_UPPER) and l[c] >= 4:
      fl.append(mid); ct.append(top)
    if fl.size():
      F.fl[c] = fl; F.ct[c] = ct; F.hatch[c] = 1 if bits & U_HATCH else 0
  # slopes: a ramp climbs from its back neighbour to its front one; a slide drops the same way
  for c in n:
    if t[c] == T.RAMP:
      var fr := nb(F, c, r[c])
      F.hF[c] = l[fr] * LVL if (fr >= 0 and FLAT(t[fr])) else l[c] * LVL
  for ps in 3:
    for c in n:
      if t[c] == T.RAMP:
        var bk := nb(F, c, (r[c] + 2) & 3)
        var v := 0.0
        if bk < 0: v = 0.0
        elif FLAT(t[bk]): v = l[bk] * LVL
        elif t[bk] == T.RAMP and r[bk] == r[c]: v = F.hF[bk]
        elif NARROW(t[bk]) and (r[bk] & 1) == (r[c] & 1): v = l[bk] * LVL
        F.hB[c] = v
  for c in n:
    if t[c] == T.SLIDE:
      var fr := nb(F, c, r[c])
      var bk := nb(F, c, (r[c] + 2) & 3)
      F.hB[c] = l[bk] * LVL if (bk >= 0 and FLAT(t[bk])) else l[c] * LVL
      F.hF[c] = l[fr] * LVL if (fr >= 0 and FLAT(t[fr])) else 0.0
      F.slide[c] = 1 if F.hB[c] > F.hF[c] + 0.2 else 0
  # railings. 1 picket rail, 2 tunnel wall, 3 battlement, 4 rope
  for c in n:
    var tc: int = t[c]
    if not FLAT(tc) and not SLOPE(tc): continue
    for d in 4:
      var my := edgeH(F, c, d)
      var nc := nb(F, c, d)
      var nh := 0.0
      var nW := false
      var nt := 0
      if nc >= 0:
        nt = t[nc]; nh = edgeH(F, nc, (d + 2) & 3); nW = F.sWood
      F.railBase[c * 4 + d] = my
      if nt == T.WALL: continue
      var drop := my - nh
      var perp := (d & 1) != (r[c] & 1)
      var rt := 0
      if tc == T.BRIDGE and perp: rt = 4
      elif tc == T.TUNNEL and perp: rt = 2
      elif tc == T.TURRET:
        if not (nW and absf(drop) <= LVL + 0.01): rt = 3
      elif tc == T.SLIDE and perp: rt = 1
      elif tc == T.RAMP and perp:
        if maxf(F.hB[c], F.hF[c]) - nh >= 3 * LVL - 0.01: rt = 1
      elif drop >= 3 * LVL - 0.01: rt = 1
      F.rail[c * 4 + d] = rt
  # tunnel runs, for line of sight
  var run := 0
  for c in n:
    if t[c] == T.TUNNEL and not F.trun[c]:
      run += 1
      var st := [c]
      F.trun[c] = run
      while st.size():
        var k: int = st.pop_back()
        for d in ([1, 3] if (r[k] & 1) else [0, 2]):
          var m := nb(F, k, d)
          if m >= 0 and t[m] == T.TUNNEL and not F.trun[m] and (r[m] & 1) == (r[k] & 1):
            F.trun[m] = run; st.append(m)
  buildNav(F)
  return F

static func railBlocks(F: Dictionary, c: int, d: int, y: float) -> bool:
  var rt: int = F.rail[c * 4 + d]
  if not rt: return false
  var base: float = F.railBase[c * 4 + d]
  return y > base - 1.1 and y < base + (1.9 if rt == 2 else (1.15 if rt == 3 else 1.0))

static func barrier(F: Dictionary, c0: int, c1: int, d: int, y: float) -> bool:
  return (c0 >= 0 and railBlocks(F, c0, d, y)) or (c1 >= 0 and railBlocks(F, c1, (d + 2) & 3, y))

static func _edge(to: int, cost: float, jump: bool, d: int, hatch: bool = false) -> Dictionary:
  return { to = to, cost = cost, jump = jump, d = d, hatch = hatch }

static func _crawl(room: float) -> float:
  return 1.0 if room >= POST_H[0] else (1.8 if room >= POST_H[1] else 3.2)

static func buildNav(F: Dictionary) -> void:
  var n: int = F.n
  var t: PackedByteArray = F.t
  var nodes: Array = F.nodes
  for c in n:
    if not (FLAT(t[c]) or SLOPE(t[c]) or NARROW(t[c]) or t[c] == T.BARS): continue
    var x := cellX(F, c)
    var z := cellZ(F, c)
    F.node[c] = nodes.size()
    nodes.append({ i = nodes.size(), c = c, k = -1, x = x, z = z, y = (F.l[c] * LVL + 0.05) if t[c] == T.BARS else surfH(F, x, z), flat = FLAT(t[c]), narrow = NARROW(t[c]) or t[c] == T.BARS, under = false, room = 0.0,
      hide = 2.0 if t[c] == T.TUNNEL else (1.0 if (t[c] == T.TOWER or t[c] == T.TURRET) else 0.0), out = [], comp = -1, dead = false, reach = 0, open = false })
  for a in nodes:
    for d in 4:
      var c: int = a.c
      var m := nb(F, c, d)
      if m < 0 or F.node[m] < 0: continue
      var ea := edgeH(F, c, d)
      var aW: bool = F.sWood
      var eb := edgeH(F, m, (d + 2) & 3)
      var bW: bool = F.sWood
      if not aW or not bW: continue
      if F.rail[c * 4 + d] or F.rail[m * 4 + ((d + 2) & 3)]: continue
      if F.slide[m] and d != F.r[m]: continue
      if F.slide[c] and d != F.r[c]: continue
      if eb - ea > STEP: continue
      var cost := 1.0
      if SLOPE(t[m]): cost += absf(F.hF[m] - F.hB[m]) * 0.6
      if t[m] == T.BRIDGE: cost += 0.25
      if NARROW(t[m]): cost += 0.4
      if t[m] == T.BARS: cost += 1.5
      if t[m] == T.NET: cost += 1.2
      if ea - eb > STEP: cost += 0.5
      a.out.append(_edge(F.node[m], cost, false, d))
  # jumps over a one-cell gap
  for a in nodes:
    for d in 4:
      var c: int = a.c
      var m := nb(F, c, d)
      if m < 0: continue
      var far := nb(F, m, d)
      if far < 0 or F.node[far] < 0 or F.slide[c] or F.slide[far] or t[m] == T.WALL: continue
      if F.node[m] >= 0:
        var nm: int = F.node[m]
        if a.out.any(func(e): return e.to == nm): continue
      var ea := edgeH(F, c, d)
      var aW: bool = F.sWood
      var eb := edgeH(F, far, (d + 2) & 3)
      var bW: bool = F.sWood
      if not aW or not bW: continue
      if F.rail[c * 4 + d] or F.rail[far * 4 + ((d + 2) & 3)] or F.rail[m * 4 + d] or F.rail[m * 4 + ((d + 2) & 3)]: continue
      if t[m] == T.BARS: continue
      if t[m] != T.SWING and surfH(F, cellX(F, m), cellZ(F, m)) > minf(ea, eb) - 0.2 and F.sWood: continue   # a swing in the gap can be cleared
      if eb > ea + 0.3 or ea - eb > 1.3: continue
      a.out.append(_edge(F.node[far], 3.2, true, d))
  # the catacombs: a node for every floor, joined to the floors next door, to any deck or ramp
  # that meets it within a step (a doorway), and up and down through hatches
  var upperCount := nodes.size()
  for c in n:
    if F.fl[c] == null: continue
    var fl: Array = F.fl[c]
    for k in fl.size():
      var room: float = F.ct[c][k] - CEIL - fl[k]
      F.unode[c * 2 + k] = nodes.size()
      nodes.append({ i = nodes.size(), c = c, k = k, x = cellX(F, c), z = cellZ(F, c), y = fl[k], flat = false, narrow = false, under = true, room = room, hide = 1.5, out = [], comp = -1, dead = false, reach = 0, open = false })
  for c in n:
    if F.fl[c] == null: continue
    var fl: Array = F.fl[c]
    for k in fl.size():
      var me: Dictionary = nodes[F.unode[c * 2 + k]]
      for d in 4:
        var m := nb(F, c, d)
        if m < 0: continue
        var joined := false
        if F.fl[m] != null:
          for k2 in F.fl[m].size():
            if absf(F.fl[m][k2] - fl[k]) <= STEP:
              var o: Dictionary = nodes[F.unode[m * 2 + k2]]
              me.out.append(_edge(o.i, _crawl(minf(me.room, o.room)), false, d)); joined = true
        if not joined and F.node[m] >= 0 and t[m] != T.BARS:
          var eh := edgeH(F, m, (d + 2) & 3)
          var eW: bool = F.sWood
          var inK := false
          if eW:
            surfH(F, cellX(F, c), cellZ(F, c), eh); inK = F.sLayer == k
          if inK and absf(eh - fl[k]) <= STEP and not F.rail[m * 4 + ((d + 2) & 3)] and not F.slide[m]:
            var o: Dictionary = nodes[F.node[m]]
            me.out.append(_edge(o.i, 1.0, false, d)); o.out.append(_edge(me.i, _crawl(me.room), false, (d + 2) & 3)); joined = true
        if joined: F.uopen[(c * 4 + d) * 2 + k] = 1
    if F.hatch[c]:
      var chain := []
      for k in fl.size(): chain.append(F.unode[c * 2 + k])
      chain.append(F.node[c])
      for i in chain.size() - 1:
        nodes[chain[i]].out.append(_edge(chain[i + 1], 2.5, false, -1, true)); nodes[chain[i + 1]].out.append(_edge(chain[i], 2.5, false, -1, true))
  F.upN = upperCount
  # a slide with no way off its bottom is a trap, not a route
  for a in nodes:
    if not a.under and SLOPE(t[a.c]) and F.slide[a.c] and not a.out.size(): a.dead = true
  for a in nodes: a.out = a.out.filter(func(e): return not nodes[e.to].dead)
  # connected groups (either direction), using who-points-at-whom lists
  var rev := []
  for a in nodes: rev.append([])
  for a in nodes:
    for e in a.out: rev[e.to].append(a.i)
  var comps := 0
  var sizes := []
  for a in nodes:
    if a.comp >= 0 or a.dead: continue
    a.comp = comps
    var cnt := 0
    var st := [a.i]
    while st.size():
      var k: int = st.pop_back()
      cnt += 1
      for e in nodes[k].out:
        if nodes[e.to].comp < 0:
          nodes[e.to].comp = comps; st.append(e.to)
      for bi in rev[k]:
        var b: Dictionary = nodes[bi]
        if b.comp < 0 and not b.dead:
          b.comp = comps; st.append(bi)
    sizes.append(cnt); comps += 1
  var main := 0
  for i in range(1, sizes.size()):
    if sizes[i] > sizes[main]: main = i
  F.mainComp = main
  # how much of the field can you walk to from each cell? A slide into a dead-end pocket scores low.
  F.maxReach = 0
  var mark := _ints(nodes.size(), -1)
  for a in nodes:
    if a.dead:
      a.reach = 0; continue
    var cnt := 0
    var st := [a.i]
    mark[a.i] = a.i
    while st.size():
      var k: int = st.pop_back()
      cnt += 1
      for e in nodes[k].out:
        if mark[e.to] != a.i:
          mark[e.to] = a.i; st.append(e.to)
    a.reach = cnt
    if cnt > F.maxReach: F.maxReach = cnt
  for a in nodes: a.open = a.reach >= F.maxReach * 0.5
  # places where someone on the ground can get back onto wood
  for a in nodes:
    if a.dead or a.under: continue
    for d in 4:
      var c: int = a.c
      var m := nb(F, c, d)
      if m >= 0 and (t[m] == T.WALL or (F.node[m] >= 0 and not NARROW(t[m]))): continue
      var ea := edgeH(F, c, d)
      if not F.sWood or ea > SCRAMBLE or F.rail[c * 4 + d]: continue
      if m >= 0 and edgeH(F, m, (d + 2) & 3) > 0.3: continue
      F.entries.append({ node = a.i, gx = a.x + DX[d] * (CELL * 0.5 + 0.5), gz = a.z + DZ[d] * (CELL * 0.5 + 0.5), wx = a.x + DX[d] * (CELL * 0.5 - 0.4), wz = a.z + DZ[d] * (CELL * 0.5 - 0.4) })
  # how many separate islands of wood there are (the vampires' patrols use it)
  var groups := {}
  for a in nodes:
    if not a.dead and not a.under: groups[a.comp] = true
  F.stats = { groups = groups.size() }

static func spaceOf(F: Dictionary, c: int, y: float) -> int:
  if c < 0 or F.fl[c] == null: return -1
  var fl: Array = F.fl[c]
  for k in fl.size():
    if y >= fl[k] - 0.05 and y < F.ct[c][k] - CEIL: return k
  return -1

## Can an eye at a see a point at b? Decks are solid underneath, tunnels hide what is inside,
## and a catacomb can only be seen into or out of through its doorways.
static func los(F: Dictionary, ax: float, ay: float, az: float, bx: float, by: float, bz: float) -> bool:
  var dx := bx - ax
  var dy := by - ay
  var dz := bz - az
  var n := maxi(1, ceili(hyp(dx, dz) / 0.45))
  var ca := cellAt(F, ax, az)
  var cb := cellAt(F, bx, bz)
  var ra: int = F.trun[ca] if ca >= 0 else 0
  var rb: int = F.trun[cb] if cb >= 0 else 0
  var pc := ca
  var pk := spaceOf(F, ca, ay)
  for i in range(1, n + 1):
    var s := float(i) / n
    var y := ay + dy * s
    var h := surfH(F, ax + dx * s, az + dz * s)
    var c: int = F.sCell
    var k := spaceOf(F, c, y)
    if c != pc or k != pk:
      if pk >= 0 or k >= 0:
        if c == pc or c < 0 or pc < 0: return false             # through a floor, or out through the skirting
        var sx: int = c % F.w - pc % F.w
        var sz: int = c / F.w - pc / F.w
        if absi(sx) + absi(sz) != 1: return false
        var d := 1 if sx == 1 else (3 if sx == -1 else (2 if sz == 1 else 0))
        if (pk >= 0 and not F.uopen[(pc * 4 + d) * 2 + pk]) or (k >= 0 and not F.uopen[(c * 4 + ((d + 2) & 3)) * 2 + k]): return false
      pc = c; pk = k
    if k >= 0 or i == n: continue
    if c >= 0 and F.t[c] == T.TUNNEL and F.trun[c] != ra and F.trun[c] != rb:
      if y < h + 1.75: return false
      continue
    if y < h - 0.05: return false
  return true

# =============================== movement ===============================

## Feet at a.y cross from cell c0 (catacomb k0, or -1 for on top) toward d into cell c1.
## Which level do they arrive on? A catacomb's index, -1 for the deck, -2 for no way through.
static func arrive(F: Dictionary, a: Agent, c0: int, k0: int, c1: int, d: int, tol: float) -> int:
  var fl1 = F.fl[c1] if c1 >= 0 else null
  var back := (d + 2) & 3
  if k0 >= 0:                                           # inside: out only through a doorway
    if not F.uopen[(c0 * 4 + d) * 2 + k0]: return -2
    if fl1 != null:
      var y: float = F.fl[c0][k0]
      for k in fl1.size():
        if absf(fl1[k] - y) <= STEP and F.uopen[(c1 * 4 + back) * 2 + k]: return k
    return -1
  if fl1 == null: return -1
  var k := -1
  for i in fl1.size():
    if a.y < F.ct[c1][i] - CEIL - 0.3:
      k = i; break
  # skirting on this side makes it just the side of a deck. So does a deck low enough to step
  # onto, unless you are down on your belly to slide in under it.
  if k < 0 or not F.uopen[(c1 * 4 + back) * 2 + k]: return -1
  if a.post < 2 and F.l[c1] * LVL <= a.y + tol: return -1
  return k

static func layerOf(F: Dictionary, a: Agent, c: int) -> int:
  return a.layer if (a.layer >= 0 and c >= 0 and F.fl[c] != null and a.layer < F.fl[c].size()) else -1

## For anyone put somewhere without walking there: work out the level from the height alone.
static func relayer(F: Dictionary, a: Agent) -> void:
  surfH(F, a.x, a.z, a.y + 0.01); a.layer = F.sLayer

static func tryAxis(F: Dictionary, a: Agent, dx: float, dz: float) -> bool:
  if dx == 0 and dz == 0: return true
  var nx: float = a.x + dx
  var nz: float = a.z + dz
  var lx := nx + signf(dx) * AGENT_R
  var lz := nz + signf(dz) * AGENT_R
  var c0 := cellAt(F, a.x, a.z)
  var c1 := cellAt(F, lx, lz)
  var cN := cellAt(F, nx, nz)
  var tol: float = 9.0 if a.ghost else ((STEP if a.onWood else SCRAMBLE) if a.grounded else 0.12)
  var d := 1 if dx > 0 else (3 if dx < 0 else (2 if dz > 0 else 0))
  var k0 := layerOf(F, a, c0)
  var k1 := k0
  if c1 != c0:
    k1 = arrive(F, a, c0, k0, c1, d, tol)
    if k1 == -2: return false
    if k0 < 0 and k1 < 0 and barrier(F, c0, c1, d, a.y + (0.55 if a.hang else 0.0)): return false   # hanging by the hands, legs swing over a rail
  var hs: float = F.fl[c1][k1] if k1 >= 0 else surfH(F, lx, lz)
  var room: float = (F.ct[c1][k1] - CEIL - hs) if k1 >= 0 else 1e9
  if hs > a.y + tol: return false
  if not a.ghost and room < POST_H[a.post]:
    a.duck = 0.4; return false   # too low: get down first
  if absf(nx) > F.bx or absf(nz) > F.bz: return false
  if cN != c0:                                         # the body itself crosses over: this is where the level changes
    var kN := k1 if cN == c1 else arrive(F, a, c0, k0, cN, d, tol)
    if kN == -2: return false
    a.layer = kN
  a.x = nx; a.z = nz
  return true

## Move with wish velocity (wx, wz) for dt seconds. Shared by players and bots.
static func moveAgent(F: Dictionary, a: Agent, wx: float, wz: float, dt: float, jump: bool) -> void:
  var c := cellAt(F, a.x, a.z)
  var pf: float = POST_SPEED[a.post] * (0.5 if a.onBars else 1.0)
  wx *= pf; wz *= pf
  if a.post > 0 or a.onBars: jump = false
  if c >= 0 and a.grounded:
    var t: int = F.t[c]
    if F.slide[c] and a.onWood:
      var r: int = F.r[c]
      wx = DX[r] * 5.5 + wx * 0.15; wz = DZ[r] * 5.5 + wz * 0.15
    elif t == T.BRIDGE:
      wx *= 0.8; wz *= 0.8
    elif t == T.NET and a.layer < 0:             # a preacher trap: netting underfoot
      wx *= 0.42; wz *= 0.42
    elif t == T.RAMP and absf(F.hF[c] - F.hB[c]) > 1.05 and a.onWood:
      wx *= 0.6; wz *= 0.6
  a.vx = wx; a.vz = wz
  if jump and a.grounded:
    a.vy = JUMP_V; a.grounded = false; a.jumped = true
  if not tryAxis(F, a, wx * dt, 0.0): a.vx = 0.0
  if not tryAxis(F, a, 0.0, wz * dt): a.vz = 0.0
  # monkey bars: with a hand free you catch them and hang, feet at deck height, nothing underfoot
  var cb := cellAt(F, a.x, a.z)
  if cb >= 0 and F.t[cb] == T.BARS and a.autoHang and a.stun <= 0 and not (a.barsOff > 0):
    var lat: float = absf(fmod(((a.z - F.oz) if (F.r[cb] & 1) else (a.x - F.ox)) / CELL, 1.0) - 0.5) * CELL
    var hy: float = F.l[cb] * LVL + 0.05
    if lat <= 0.42 and (a.onBars or absf(a.y - hy) < 0.75):
      a.onBars = true; a.y = hy; a.vy = 0.0; a.grounded = false; a.onWood = false; a.layer = -1
      return
  a.onBars = false
  settle(F, a, dt)

static func settle(F: Dictionary, a: Agent, dt: float) -> void:
  var c := cellAt(F, a.x, a.z)
  var g := 0.0
  var wood := false
  if layerOf(F, a, c) >= 0:
    g = F.fl[c][a.layer]; wood = true; a.room = F.ct[c][a.layer] - CEIL - g
  else:
    a.layer = -1; g = surfH(F, a.x, a.z); wood = F.sWood; a.room = 1e9
  if a.grounded:
    if g >= a.y or a.y - g <= STEP + 0.05: a.y = g
    else:
      a.grounded = false; a.vy = 0.0
  if not a.grounded:
    a.vy -= GRAV * dt; a.y += a.vy * dt
    if a.y <= g:
      a.y = g; a.vy = 0.0; a.grounded = true
  a.onWood = a.grounded and wood

# =============================== path finding ===============================

## Shortest walking cost from any of srcs to every node. Returns { dist, prev }.
static func dijkstra(F: Dictionary, srcs: Array, costs, wantPrev: bool) -> Dictionary:
  var nodes: Array = F.nodes
  var n := nodes.size()
  var dist := PackedFloat64Array(); dist.resize(n); dist.fill(INF)
  var prev := _ints(n if wantPrev else 0, -1)
  var hk: Array[float] = []
  var hv: Array[int] = []
  for i in srcs.size():
    var s: int = srcs[i]
    if s < 0: continue
    var c0: float = costs[i] if costs != null else 0.0
    if c0 < dist[s]:
      dist[s] = c0; _hpush(hk, hv, c0, s)
  while hk.size():
    var k := hk[0]
    var u := _hpop(hk, hv)
    if k > dist[u]: continue
    for e in nodes[u].out:
      var nd: float = k + e.cost
      if nd < dist[e.to]:
        dist[e.to] = nd
        if wantPrev: prev[e.to] = u
        _hpush(hk, hv, nd, e.to)
  return { dist = dist, prev = prev }

static func _hpush(hk: Array[float], hv: Array[int], k: float, v: int) -> void:
  var i := hk.size()
  hk.append(k); hv.append(v)
  while i > 0:
    var p := (i - 1) >> 1
    if hk[p] <= k: break
    hk[i] = hk[p]; hv[i] = hv[p]; i = p
  hk[i] = k; hv[i] = v

static func _hpop(hk: Array[float], hv: Array[int]) -> int:
  var v := hv[0]
  var lk: float = hk.pop_back()
  var lv: int = hv.pop_back()
  var m := hk.size()
  if m:
    var i := 0
    while true:
      var ch := i * 2 + 1
      if ch >= m: break
      if ch + 1 < m and hk[ch + 1] < hk[ch]: ch += 1
      if hk[ch] >= lk: break
      hk[i] = hk[ch]; hv[i] = hv[ch]; i = ch
    hk[i] = lk; hv[i] = lv
  return v

static func nodeOf(F: Dictionary, x: float, z: float, y = null) -> int:
  var c := cellAt(F, x, z)
  if y != null and c >= 0 and F.fl[c] != null:
    surfH(F, x, z, y)
    if F.sLayer >= 0: return F.unode[c * 2 + F.sLayer]
  if c >= 0 and F.node[c] >= 0 and not F.nodes[F.node[c]].dead: return F.node[c]
  var best := -1
  var bd := 2.6 * 2.6
  for nd in F.nodes:
    if nd.dead or nd.under: continue
    var d: float = (nd.x - x) * (nd.x - x) + (nd.z - z) * (nd.z - z)
    if d < bd:
      bd = d; best = nd.i
  return best

static func _wp(x: float, z: float, jump: bool, bars: bool = false, under: bool = false, hatch: bool = false, toY: float = 0.0) -> Dictionary:
  return { x = x, z = z, jump = jump, bars = bars, under = under, hatch = hatch, toY = toY, off = false }

## Turn a list of nodes into points to walk through. Narrow pieces and jumps
## get an extra point so nobody cuts a corner over open ground.
static func waypoints(F: Dictionary, from: int, path: Array) -> Array:
  var wps := []
  var u := from
  for v in path:
    var A: Dictionary = F.nodes[u]
    var Bn: Dictionary = F.nodes[v]
    var e = null
    for o in A.out:
      if o.to == v:
        e = o; break
    if e != null and e.jump:
      wps.append(_wp(A.x, A.z, false))
      wps.append(_wp(Bn.x, Bn.z, true))
    elif e != null and e.hatch:
      wps.append(_wp(A.x, A.z, false))
      wps.append(_wp(Bn.x, Bn.z, false, false, Bn.under, true, Bn.y))
    else:
      var bars: bool = F.t[A.c] == T.BARS or F.t[Bn.c] == T.BARS
      if not A.under and not Bn.under and (A.narrow or Bn.narrow or SLOPE(F.t[A.c]) or SLOPE(F.t[Bn.c])): wps.append(_wp((A.x + Bn.x) / 2, (A.z + Bn.z) / 2, false, bars))
      wps.append(_wp(Bn.x, Bn.z, false, bars, Bn.under))
    u = v
  return wps

# =============================== game ===============================

## One player, human or computer. Everything the rules and the computer players keep about them.
class Agent:
  var id := 0
  var num := 0
  var isPlayer := false
  var name := ""
  var look = null
  var tp := 0.0
  var role := "human"
  var ghost := false
  var x := 0.0
  var y := 0.0
  var z := 0.0
  var vx := 0.0
  var vy := 0.0
  var vz := 0.0
  var yaw := 0.0
  var grounded := true
  var onWood := true
  var jumped := false
  var stun := 0.0
  var groundFree := 0.0
  var grace := 0.0
  var held: Array = []            # Weapon
  var powers := { bat = false, snatch = false, mes = false }
  var flee := 0.0
  var fleeX := 0.0
  var fleeZ := 0.0
  var bat = null
  var shield := false
  var windup := 0.0
  var windTarget := -1
  var reachT := 0.0
  var ward = null
  var know: PackedByteArray       # what this one believes about each other: 0 unknown, 1 human, 2 vampire, 3 ghost
  var seenT: PackedFloat32Array
  var seenX: PackedFloat32Array
  var seenZ: PackedFloat32Array
  var seenY: PackedFloat32Array
  var post := 0                   # 0 standing, 1 crouched, 2 on the belly
  var layer := -1                 # which catacomb, -1 for on top
  var room := 1e9
  var onBars := false
  var autoHang := true
  var barsOff := 0.0
  var duck := 0.0
  var stam := 1.0
  var winded := false
  var running := false
  var sneak := false
  var toWood = null
  var cling = null
  var windSnatch := false
  var waveT := 0.0
  var tossLock := {}
  var tags := 0
  var stakes := 0
  var haunt := -1
  var sayCd := 0.0
  var presentT := 0.0
  var presentTo := -1
  var tipCd := 0.0
  var speed := 3.2
  var moving := false
  var ai := {}
  var hang := false
  var ready := false
  var pose := false               # arms raised for a Hightower arch
  var mx := 0.0                   # momentum in the air
  var mz := 0.0
  var away := false               # their own machine has stopped answering (rooms)
  var noGrabT := 0.0
  var climb = null
  var extra := {}                 # anything the page or headset wants to hang on a player

class Weapon:
  var id := 0
  var kind := "stake"
  var x := 0.0
  var y := 0.0
  var z := 0.0
  var holder: Agent = null
  var hand := 0
  var fly = null
  var node := -1

static func dist2(a, b) -> float:
  return hyp(a.x - b.x, a.z - b.z)

static func angDiff(a: float, b: float) -> float:
  var d := a - b
  while d > PI: d -= 2 * PI
  while d < -PI: d += 2 * PI
  return d

## is b within `deg` degrees of the way a is facing?
static func facing(a: Agent, b, deg: float) -> bool:
  var want := atan2(b.x - a.x, b.z - a.z)
  return absf(angDiff(want, a.yaw)) <= deg * PI / 180

## The two-weapon rule: with one in each hand, neither works.
static func functional(a: Agent) -> Weapon:
  return a.held[0] if a.held.size() == 1 else null

static func holds(a: Agent, kind: String) -> Weapon:
  var w := functional(a)
  return w if (w != null and w.kind == kind) else null

const SKILL := {
  easy = { speed = 0.9, jump = 0.88, react = 0.7, stake = 0.45 },
  normal = { speed = 1.0, jump = 0.95, react = 0.5, stake = 0.62 },
  hard = { speed = 1.07, jump = 0.985, react = 0.34, stake = 0.8 },
}

static func createGame(F: Dictionary, opts: Dictionary, seed_: int) -> Dictionary:
  var rng := Rng.new(seed_)
  var N := clampi(int(opts.get("players", 8)), 5, 14)
  var g := {
    F = F, opts = opts, rng = rng, N = N, t = 0.0, phase = "deal", agents = [], weapons = [], events = [], vis = _bytes(N * N),
    percT = 0.0, count = null, lastCount = -99.0, over = null, sunriseT = 0.0, sunriseOf = -1, uniformT = 0.0, uniformDelay = 6 + rng.next() * 6,
    mes = null, skill = SKILL.get(opts.get("skill", "normal"), SKILL.normal), startHumans = N - 1, sight = SIGHT.get(opts.get("dark", "dark"), SIGHT.dark),
    humans = 0, head = 0, ht = "off", playAt = 0.0, called = false, tower = null,
  }
  var hm := int(opts.get("humans", 1))
  var humans := 0 if opts.get("botsOnly", false) else clampi(hm if hm else 1, 1, N)
  g.humans = humans
  var pool: Array = F.nodes.filter(func(nd): return nd.flat and not nd.dead and nd.open)
  for i in range(pool.size() - 1, 0, -1):
    var j := int(rng.next() * (i + 1))
    var tmp = pool[i]; pool[i] = pool[j]; pool[j] = tmp
  var spots := []
  var gap := 5.0
  while spots.size() < N and gap >= 0:
    for nd in pool:
      if spots.size() >= N: break
      var okay := true
      for s in spots:
        if s.i == nd.i or dist2(s, nd) < gap:
          okay = false; break
      if okay: spots.append(nd)
    gap -= 1.25
  while spots.size() < N: spots.append(pool[int(rng.next() * pool.size())])
  var nums := []
  for i in N: nums.append(i + 1)
  for i in range(N - 1, 0, -1):
    var j := int(rng.next() * (i + 1))
    var tmp = nums[i]; nums[i] = nums[j]; nums[j] = tmp
  var names: Array = opts.get("names", [])
  var looks: Array = opts.get("looks", [])
  for i in N:
    var nd: Dictionary = spots[i]
    var a := Agent.new()
    a.id = i; a.num = nums[i]; a.isPlayer = i < humans
    a.name = str(names[i]) if (i < names.size() and names[i]) else ""
    a.look = looks[i] if i < looks.size() else null
    a.x = nd.x; a.y = nd.y; a.z = nd.z; a.yaw = rng.next() * 6.283
    a.know = _bytes(N)
    a.seenT = _f32(N); a.seenT.fill(-99.0); a.seenX = _f32(N); a.seenZ = _f32(N); a.seenY = _f32(N)
    a.ai = { think = rng.next() * 0.4, wps = null, wi = 0, mode = "idle", face = -1, hold = false, direct = -1, entry = null, stage = 0, stuckT = 0.0, lx = nd.x, lz = nd.z, wander = 0.0, shieldT = 0.0, mesCd = 0.0, stuckN = 0, hideUntil = 0.0, wardT = 0.0, crossT = 0.0, noJump = 0.0, backOff = 0.0, fleeTo = -1, strandT = 0.0, crossUntil = 0.0, idleT = 0.0, close = false, runOK = false }
    g.agents.append(a)
  var head := int(rng.next() * N)
  if humans == 1:
    if opts.get("startAs", "") == "vampire": head = 0
    elif opts.get("startAs", "") == "human": head = 1 + int(rng.next() * (N - 1))
  g.head = head
  var stakes := 3 if N > 10 else 2
  var crosses := 2 if N > 10 else 1
  for i in stakes + crosses:
    var w := Weapon.new()
    w.id = i; w.kind = "stake" if i < stakes else "cross"
    var s := randomSpot(g, 0, 0, 0, 99)
    w.x = s.x; w.y = s.y; w.z = s.z; w.node = nodeOf(F, w.x, w.z, w.y)
    g.weapons.append(w)
  var ht = opts.get("hightower", "off")
  g.ht = "you" if (ht is bool and ht) else (str(ht) if (ht is String and ht != "") else "off")
  g.playAt = DEAL_T + HIDE_T + CALL_T; g.called = false; g.tower = null
  if g.ht == "npc": setupTower(g)
  return g

## Hightower, computer players' edition: one of them screams the question, the nearest
## other one answers, and the two climb to the highest spot they can both reach in time,
## face each other and raise clasped hands. Who they are has nothing to do with who drew
## the vampire card: that is the gamble.
static func setupTower(g: Dictionary) -> void:
  var F: Dictionary = g.F
  var bots: Array = g.agents.filter(func(o): return not o.isPlayer)
  if bots.size() < 2: return
  var a: Agent = bots[int(g.rng.next() * bots.size())]
  var na := nodeOf(F, a.x, a.z, a.y)
  var da: PackedFloat64Array = dijkstra(F, [na], null, false).dist
  var b: Agent = null
  var bd := INF
  for o in bots:
    if o == a: continue
    var d := da[nodeOf(F, o.x, o.z, o.y)]
    if d < bd:
      bd = d; b = o
  if b == null: return
  var db: PackedFloat64Array = dijkstra(F, [nodeOf(F, b.x, b.z, b.y)], null, false).dist
  var best = null
  var bs := -INF
  for n in F.nodes:
    if not n.flat or n.dead or not (da[n.i] <= 15): continue
    for e in n.out:
      var m: Dictionary = F.nodes[e.to]
      if e.jump or not m.flat or m.y != n.y or not (db[m.i] <= 15): continue
      var ni: int = n.i
      if not m.out.any(func(o): return o.to == ni): continue
      var sc: float = n.y * 3 + (1.5 if (n.hide == 1 or m.hide == 1) else 0.0) - maxf(da[n.i], db[m.i]) * 0.22 + g.rng.next() * 0.5
      if sc > bs:
        bs = sc; best = [n, m]
  if best == null: return
  var n: Dictionary = best[0]
  var m: Dictionary = best[1]
  var mx: float = (n.x + m.x) / 2
  var mz: float = (n.z + m.z) / 2
  # 0.6 m apart, so raised arms meet in the middle
  g.tower = { a = a, b = b, na = n.i, nb = m.i, ax = mx + (n.x - mx) * 0.4, az = mz + (n.z - mz) * 0.4, bx = mx + (m.x - mx) * 0.4, bz = mz + (m.z - mz) * 0.4, said = 0.0, held = 0.0 }

## Something happened that the page should show or sound. data's keys ride along with type and t.
static func ev(g: Dictionary, type: String, data: Dictionary = {}) -> void:
  data.type = type; data.t = g.t
  g.events.append(data)

static func randomSpot(g: Dictionary, x: float, z: float, minD: float, maxD: float, woodOnly: bool = false) -> Dictionary:
  var F: Dictionary = g.F
  var rng: Rng = g.rng
  for k in 40:
    var px := 0.0
    var pz := 0.0
    if maxD > 50:
      var nd: Dictionary = F.nodes[int(rng.next() * F.upN)]
      px = nd.x + (rng.next() - 0.5); pz = nd.z + (rng.next() - 0.5)
    else:
      var an := rng.next() * 6.283
      var d := minD + rng.next() * (maxD - minD)
      px = x + sin(an) * d; pz = z + cos(an) * d
    if absf(px) > F.w * CELL / 2 - 0.3 or absf(pz) > F.h * CELL / 2 - 0.3: continue
    var h := surfH(F, px, pz)
    var c: int = F.sCell
    if c >= 0 and (F.t[c] == T.WALL or F.t[c] == T.SWING or SLOPE(F.t[c])): continue
    if F.sWood: return { x = px, y = h, z = pz }
    # on the mulch is allowed now and then, but only within arm's reach of wood
    if not woodOnly and k > 8 and nodeNear(F, px, pz, 1.1): return { x = px, y = 0.0, z = pz }
  var nd: Dictionary = F.nodes[int(rng.next() * F.nodes.size())]
  return { x = nd.x, y = nd.y, z = nd.z }

static func nodeNear(F: Dictionary, x: float, z: float, d: float) -> bool:
  for nd in F.nodes:
    if not nd.dead and absf(nd.x - x) < CELL / 2 + d and absf(nd.z - z) < CELL / 2 + d: return true
  return false

## A used weapon is thrown over the shoulder, well away, and always comes down on wood.
static func toss(g: Dictionary, w: Weapon, from: Agent) -> void:
  var s := randomSpot(g, from.x, from.z, 5, 12, true)
  ev(g, "toss", { a = from.id, w = w.id })
  if w.holder != null:
    w.holder.held.erase(w); w.holder.tossLock[w.id] = g.t + 7
  w.holder = null
  w.fly = { x0 = from.x, y0 = from.y + 1.6, z0 = from.z, x1 = s.x, y1 = s.y, z1 = s.z, t = 0.0, dur = 1.25 }
  w.node = nodeOf(g.F, s.x, s.z)

static func dropAll(g: Dictionary, a: Agent) -> void:
  for w in a.held:
    w.holder = null; w.x = a.x; w.y = a.y; w.z = a.z; w.fly = null; w.node = nodeOf(g.F, a.x, a.z, a.y)
  a.held = []

static func pickup(g: Dictionary, a: Agent, w: Weapon, hand: int = 0) -> bool:
  if w.holder != null or w.fly != null or a.role != "human" or a.held.size() >= 2: return false
  w.holder = a; w.hand = hand; a.held.append(w)
  ev(g, "pickup", { a = a.id, kind = w.kind, two = a.held.size() == 2 })
  return true

# ---- who knows what -------------------------------------------------------
# know[j]: 0 unknown, 1 human, 2 vampire, 3 ghost

static func witnesses(g: Dictionary, a: Agent, radius: float, fn: Callable) -> void:
  for o in g.agents:
    if o == a: continue
    var d := dist2(o, a)
    if d <= radius or (g.vis[o.id * g.N + a.id] and d <= g.sight): fn.call(o)

static func turn(g: Dictionary, a: Agent, role: String, by: Agent) -> void:
  a.role = role; a.grace = GRACE_T; a.stun = 0.0; a.groundFree = 0.0; a.flee = 0.0; a.windup = 0.0; a.bat = null; a.ward = null; a.shield = false
  a.ai.wps = null; a.ai.mode = "idle"; a.ai.direct = -1
  if role == "vampire":
    dropAll(g, a)
    a.powers = { bat = true, snatch = true, mes = true }
    ev(g, "howl", { a = a.id, by = by.id if by != null else -1 })
    for o in g.agents:
      if o == a: continue
      # everyone hears a howl; only those close enough know whose voice it was
      if dist2(o, a) <= 22 or g.vis[o.id * g.N + a.id]: o.know[a.id] = 2
      else:
        for k in g.N:
          if o.know[k] == 1 and not g.vis[o.id * g.N + k] and not g.agents[k].held.size(): o.know[k] = 0
    if by != null:
      a.know[by.id] = 2; by.know[a.id] = 2
      var bid := by.id
      witnesses(g, by, 0, func(o): o.know[bid] = 2)
  else:
    a.powers = { bat = false, snatch = false, mes = false }
    ev(g, "thanks", { a = a.id, by = by.id if by != null else -1 })
    var aid := a.id
    var bid := by.id if by != null else -1
    witnesses(g, a, 10, func(o):
      o.know[aid] = 1
      if bid >= 0: o.know[bid] = 1)
    if by != null: by.know[a.id] = 1

static func tryTag(g: Dictionary, v: Agent, h: Agent, snatch: bool = false) -> String:
  if g.phase != "play" or v.role != "vampire" or v.grace > 0 or v.flee > 0 or v.stun > 0 or h == v: return "no"
  if (v.layer >= 0 or h.layer >= 0) and not g.vis[v.id * g.N + h.id]: return "no"       # not through a floor or the skirting
  if h.role == "vampire":
    if v.know[h.id] != 2 or h.know[v.id] != 2:
      v.know[h.id] = 2; h.know[v.id] = 2; ev(g, "vshake", { a = v.id, b = h.id })
    return "vampire"
  if h.role != "human" or h.grace > 0 or h.bat != null: return "no"
  if not snatch and holds(h, "stake") != null and facing(h, v, 75):
    h.know[v.id] = 2; ev(g, "blocked", { a = v.id, b = h.id }); return "blocked"
  if snatch:
    v.powers.snatch = false; ev(g, "snatch", { a = v.id, b = h.id })
  turn(g, h, "vampire", v); v.tags += 1
  return "ok"

static func tryStake(g: Dictionary, h: Agent, target: Agent, sx: float, sz: float) -> String:
  var st := holds(h, "stake")
  if g.phase != "play" or st == null or h.stun > 0 or target == h or target.ghost or target.grace > 0 or target.bat != null: return "no"
  if (h.layer >= 0 or target.layer >= 0) and not g.vis[h.id * g.N + target.id]: return "no"
  # front or back of the torso only: the sides do not count
  var rel := absf(angDiff(atan2(sx - target.x, sz - target.z), target.yaw)) * 180 / PI
  if rel > 62 and rel < 118:
    ev(g, "side", { a = h.id, b = target.id }); return "side"
  ev(g, "say", { a = h.id, text = "Stake up!" })
  toss(g, st, h)
  if target.role == "vampire":
    turn(g, target, "human", h); h.stakes += 1; return "ok"
  # staking a human makes a ghost
  target.role = "ghost"; target.ghost = true; target.haunt = h.id; target.stun = 0.0; target.grace = 0.0; target.ai.mode = "haunt"; target.ai.wps = null
  dropAll(g, target)
  for o in g.agents: o.know[target.id] = 3
  ev(g, "ghosted", { a = target.id, by = h.id })
  return "ghost"

static func invoke(g: Dictionary, h: Agent) -> bool:
  var cr := holds(h, "cross")
  if g.phase != "play" or cr == null or h.stun > 0: return false
  var n := 0
  for v in g.agents:
    if v.role != "vampire" or v.grace > 0: continue
    if dist2(v, h) > 16 or not g.vis[h.id * g.N + v.id] or not facing(h, v, 70): continue
    v.flee = FLEE_T; v.fleeX = h.x; v.fleeZ = h.z; v.windup = 0.0; v.ai.wps = null; n += 1
    var vid: int = v.id
    witnesses(g, v, 0, func(o): o.know[vid] = 2)
    h.know[v.id] = 2
  ev(g, "invoke", { a = h.id, n = n })
  ev(g, "say", { a = h.id, text = "Cross up!" })
  toss(g, cr, h)
  return true

static func startMes(g: Dictionary, v: Agent, h: Agent) -> bool:
  if g.mes != null or not v.powers.mes or v.grace > 0 or v.stun > 0 or h.role != "human" or not h.held.size(): return false
  if dist2(v, h) > 11 or not g.vis[v.id * g.N + h.id] or not facing(h, v, 85): return false
  g.mes = { v = v.id, h = h.id, t = 0.9 }
  ev(g, "meswarn", { a = v.id, b = h.id })
  return true

## Bat: a straight run over the ground to the first piece of wood in that direction. null if there is none.
static func batLanding(g: Dictionary, a: Agent, yaw: float):
  var F: Dictionary = g.F
  var sx := sin(yaw)
  var sz := cos(yaw)
  var overGround := false
  var d := 0.3
  while d < 26:
    var x := a.x + sx * d
    var z := a.z + sz * d
    if absf(x) > F.bx or absf(z) > F.bz: return null
    var h := surfH(F, x, z)
    if not F.sWood:
      if h > 0.5: return null
      overGround = true; d += 0.15; continue
    if not overGround:
      d += 0.15; continue
    if h > 1.05: return null                      # too high to land on
    var c: int = F.sCell
    var px := x - sx * 0.2
    var pz := z - sz * 0.2
    var c0 := cellAt(F, px, pz)
    var dd := (1 if sx > 0 else 3) if absf(sx) > absf(sz) else (2 if sz > 0 else 0)
    if c0 != c and barrier(F, c0, c, dd, h): return null
    var lx := x + sx * 0.3
    var lz := z + sz * 0.3
    var h2 := surfH(F, lx, lz)
    return { x = lx, y = h2, z = lz, d = d } if F.sWood else { x = x, y = h, z = z, d = d }
  return null

static func startBat(g: Dictionary, a: Agent, yaw: float) -> bool:
  if g.phase != "play" or a.role != "vampire" or not a.powers.bat or a.stun > 0 or a.bat != null: return false
  var L = batLanding(g, a, yaw)
  if L == null: return false
  a.powers.bat = false
  a.bat = { x0 = a.x, y0 = a.y, z0 = a.z, x1 = L.x, y1 = L.y, z1 = L.z, t = 0.0, dur = maxf(0.35, L.d / 9) }
  a.yaw = yaw
  ev(g, "bat", { a = a.id })
  return true

static func startCount(g: Dictionary, a: Agent) -> bool:
  if g.phase != "play" or g.count != null or g.t - g.lastCount < 8 or a.ghost: return false
  g.count = { kind = a.role, by = a.id, next = 1, timer = 1.2 }
  ev(g, "countcall", { a = a.id, kind = a.role })
  return true

# =============================== step ===============================

static func _num(g: Dictionary, n: int) -> Agent:
  for o in g.agents:
    if o.num == n: return o
  return null

## One tick of the game. inp is one player's input (for agent 0), or { byId = { agentId: input } }
## when several people are playing. An input is a Dictionary; see stepPlayer for its keys.
static func stepGame(g: Dictionary, dt: float, inp = null) -> void:
  if g.phase == "over": return
  g.t += dt
  var opts: Dictionary = g.opts
  if g.phase == "deal" and g.t >= DEAL_T:
    g.phase = "place"; ev(g, "place")
  var tw = g.tower
  if tw != null and g.phase == "place":
    if tw.said == 0 and g.t >= 3.9:
      tw.said = 1; ev(g, "towercall", { a = tw.a.id })
    if tw.said == 1 and g.t >= 5.0:
      tw.said = 2; ev(g, "toweryes", { a = tw.b.id })
    var up: bool = tw.said == 2 and hyp(tw.a.x - tw.ax, tw.a.z - tw.az) < 0.3 and hyp(tw.b.x - tw.bx, tw.b.z - tw.bz) < 0.3
    tw.a.pose = up; tw.b.pose = up
    if up: tw.held += dt
    else: tw.held = 0.0
  if g.phase == "place":
    # "The game is afoot" is called once every person has said they are ready (computer players always are),
    # and any tower has had its chance to go up. Otherwise it is called when the two minutes run out.
    var waiting := 0
    for a in g.agents:
      if a.isPlayer and not a.ready: waiting += 1
    var towerDone: bool = tw == null or tw.held > 1.6 or g.t > DEAL_T + 16
    if not waiting and towerDone and not g.called and g.playAt > g.t + 0.5 + CALL_T: g.playAt = g.t + 0.5 + CALL_T
    if not g.called and g.t >= g.playAt - CALL_T:
      g.called = true
      var one := _num(g, 1)
      ev(g, "gameon", { a = (one if one != null else g.agents[0]).id })   # number one makes the call
  if g.phase == "place" and g.t >= g.playAt:
    g.phase = "play"
    var h: Agent = g.agents[g.head]
    h.role = "vampire"; h.powers = { bat = true, snatch = true, mes = true }; h.grace = 0.0
    if tw != null:
      var p: Agent = tw.a
      var q: Agent = tw.b
      var up: bool = p.pose and q.pose
      p.pose = false; q.pose = false; p.ai.wps = null; q.ai.wps = null; p.ai.hold = false; q.ai.hold = false
      if up:
        var hit := p == h or q == h
        if hit: turn(g, q if p == h else p, "vampire", null)
        # everyone who could see the arch now knows what both of them are
        for o in g.agents:
          if o == p or o == q: continue
          if g.vis[o.id * g.N + p.id] or g.vis[o.id * g.N + q.id] or minf(dist2(o, p), dist2(o, q)) <= g.sight:
            o.know[p.id] = 2 if hit else 1; o.know[q.id] = 2 if hit else 1
        p.know[q.id] = 2 if hit else 1; q.know[p.id] = 2 if hit else 1
        ev(g, "hightower", { a = p.id, b = q.id, hit = hit })
    elif g.ht == "you" and g.N > 2:
      # two players raise an arch on the high ground; if either drew the vampire card, both are
      var p: Agent = g.agents[0]
      var q: Agent = g.agents[1]
      if p == h or q == h:
        var other := q if p == h else p
        turn(g, other, "vampire", null); other.know[h.id] = 2; h.know[other.id] = 2
      else: ev(g, "hightower", { a = 0, b = 1, hit = false })
    ev(g, "live")
  if g.phase == "deal": return

  g.percT -= dt
  if g.percT <= 0:
    g.percT = 0.2; perceive(g)

  for a: Agent in g.agents:
    a.sayCd -= dt; a.tipCd -= dt
    if a.reachT > 0: a.reachT -= dt
    if a.waveT > 0: a.waveT -= dt
    if a.barsOff > 0: a.barsOff -= dt
    if a.duck > 0: a.duck -= dt
    if a.grace > 0: a.grace -= dt
    if a.flee > 0: a.flee -= dt
    if a.stun > 0:
      a.stun -= dt
      if a.stun <= 0 and not a.onWood:                      # counted to ten: now straight to the nearest wood, and nowhere else
        var e = nearestWood(g.F, a.x, a.z)
        var d: float = hyp(e.gx - a.x, e.gz - a.z) if e != null else 0.0
        a.toWood = { x = e.wx, z = e.wz, gx = e.gx, gz = e.gz, best = d } if e != null else null
        a.groundFree = 4 + d / 2.2
    if a.isPlayer:
      var mine = null
      if inp != null:
        if inp.has("byId"): mine = inp.byId.get(a.id)
        elif a.id == 0: mine = inp
      stepPlayer(g, a, dt, mine if mine != null else {})
    else: stepBot(g, a, dt)
    # touch the ground and you are stunned for ten seconds
    if a.onWood:
      a.groundFree = 0.0; a.toWood = null
    elif a.grounded and not a.ghost and a.bat == null and a.grace <= 0 and a.stun <= 0 and g.phase == "play":
      var strayed := false
      if a.toWood != null and a.isPlayer:
        var d := hyp(a.toWood.gx - a.x, a.toWood.gz - a.z)
        if d < a.toWood.best: a.toWood.best = d
        elif d > a.toWood.best + 2.5: strayed = true
      if a.groundFree > 0 and not strayed: a.groundFree -= dt
      else:
        a.stun = STUN_T; a.windup = 0.0; a.toWood = null; ev(g, "stun", { a = a.id, again = strayed })

  for w: Weapon in g.weapons:
    if w.fly != null:
      var f: Dictionary = w.fly
      f.t += dt
      var s := minf(1.0, f.t / f.dur)
      w.x = f.x0 + (f.x1 - f.x0) * s; w.z = f.z0 + (f.z1 - f.z0) * s
      w.y = f.y0 + (f.y1 - f.y0) * s + sin(s * PI) * 3.2
      if s >= 1:
        w.fly = null; w.x = f.x1; w.y = f.y1; w.z = f.z1; ev(g, "land", { w = w.id })
    elif w.holder != null:
      w.x = w.holder.x; w.y = w.holder.y + 1.1; w.z = w.holder.z

  if g.mes != null:
    g.mes.t -= dt
    if g.mes.t <= 0:
      var v: Agent = g.agents[g.mes.v]
      var h: Agent = g.agents[g.mes.h]
      g.mes = null
      var ok: bool = v.role == "vampire" and h.role == "human" and h.held.size() > 0 and not h.shield and facing(h, v, 85) and g.vis[v.id * g.N + h.id]
      if ok:
        v.powers.mes = false; h.know[v.id] = 2
        for w in h.held.duplicate(): toss(g, w, h)
      else: v.ai.mesCd = g.t + 5
      ev(g, "mes", { a = v.id, b = h.id, ok = ok })

  if g.phase != "play": return
  stepCount(g, dt)
  if g.over != null: return

  # who is left
  var H := 0
  var V := 0
  var lastH: Agent = null
  var lastV: Agent = null
  for a in g.agents:
    if a.role == "human":
      H += 1; lastH = a
    elif a.role == "vampire":
      V += 1; lastV = a
  if H == 0 or V == 0:
    # the game is over in fact, but nobody knows until a count runs all the way through
    g.uniformT += dt
    if g.count == null and g.uniformT > g.uniformDelay:
      var kind := "human" if H else "vampire"
      var callers: Array = g.agents.filter(func(a): return a.role == kind and not a.isPlayer)
      var by: Agent = null
      if callers.size(): by = callers[int(g.rng.next() * callers.size())]
      else:
        for a in g.agents:
          if a.role == kind:
            by = a; break
      if by != null:
        g.lastCount = -99.0; startCount(g, by)
  else:
    g.uniformT = 0.0
    # Sunrise: the last one of a kind stays out of sight long enough
    var cand: Agent = lastH if H == 1 else (lastV if V == 1 else null)
    if cand == null or cand.id != g.sunriseOf:
      g.sunriseOf = cand.id if cand != null else -1; g.sunriseT = 0.0
    else:
      var seen := false
      for o in g.agents:
        if o != cand and not o.ghost and o.role != cand.role and g.vis[o.id * g.N + cand.id]:
          seen = true; break
      if not seen: g.sunriseT += dt
      if g.sunriseT >= opts.get("sunrise", 120):
        g.phase = "over"; g.over = { result = "sunrise", agent = cand.id, kind = cand.role, t = g.t }; ev(g, "over", g.over.duplicate())

static func stepCount(g: Dictionary, dt: float) -> void:
  if g.count == null: return
  var c: Dictionary = g.count
  c.timer -= dt
  if c.timer > 0: return
  c.timer = 0.62
  var a := _num(g, c.next)
  if a != null and (a.role == c.kind or a.ghost):
    ev(g, "countsay", { a = a.id, n = c.next })
    if not a.ghost:
      for o in g.agents: o.know[a.id] = 1 if c.kind == "human" else 2
    c.next += 1
    if c.next > g.N:
      g.count = null; g.phase = "over"; g.over = { result = "humans" if c.kind == "human" else "vampires", t = g.t }; ev(g, "over", g.over.duplicate())
  else:
    ev(g, "countstop", { n = c.next, kind = c.kind })
    g.count = null; g.lastCount = g.t

static func perceive(g: Dictionary) -> void:
  var agents: Array = g.agents
  var N: int = g.N
  var F: Dictionary = g.F
  var vis: PackedByteArray = g.vis
  for i in N:
    for j in range(i + 1, N):
      var a: Agent = agents[i]
      var b: Agent = agents[j]
      var d := dist2(a, b)
      var s := 1 if (d <= g.sight and los(F, a.x, (a.cling.lip + 0.1) if a.cling != null else a.y + EYE[a.post], a.z, b.x, (b.cling.lip - 0.45) if b.cling != null else b.y + BODY[b.post], b.z)) else 0
      vis[i * N + j] = s; vis[j * N + i] = s
  g.vis = vis
  for a: Agent in agents:
    a.ward = null
    for o: Agent in agents:
      if o == a: continue
      if vis[a.id * N + o.id]:
        a.seenT[o.id] = g.t; a.seenX[o.id] = o.x; a.seenZ[o.id] = o.z; a.seenY[o.id] = o.y
        if o.held.size(): a.know[o.id] = 1       # only humans can hold the weapons
      elif g.phase == "play" and dist2(a, o) <= loudness(o) and absf(o.y - a.y) < 3:
        # heard, not seen: footsteps say where someone is, round a corner or under the boards, but not what they are
        a.seenT[o.id] = g.t; a.seenX[o.id] = o.x; a.seenZ[o.id] = o.z; a.seenY[o.id] = o.y
      if not g.opts.get("conceal", false): a.know[o.id] = 3 if o.ghost else (2 if o.role == "vampire" else 1)
      # the cross: vampires in front of it and in sight cannot approach
      if a.role == "vampire" and o.role == "human" and holds(o, "cross") != null and vis[a.id * N + o.id] and dist2(a, o) <= 7 and facing(o, a, 85 if o.waveT > 0 else 55): a.ward = o   # waved about, it covers more
    if a.ghost and a.haunt >= 0:
      # a ghost gives away whoever it haunts
      var hd: Agent = agents[a.haunt]
      for o: Agent in agents:
        if o != hd:
          o.seenT[hd.id] = g.t; o.seenX[hd.id] = hd.x; o.seenZ[hd.id] = hd.z; o.seenY[hd.id] = hd.y
  # the human handshake: hold out a weapon and a human will touch it, a vampire cannot
  for a: Agent in agents:
    var w := functional(a)
    if w == null or a.role != "human" or a.stun > 0:
      a.presentT = 0.0; a.presentTo = -1; continue
    var tgt: Agent = null
    var bd := 2.0
    for o: Agent in agents:
      if o == a or o.ghost or a.know[o.id] != 0 or not vis[a.id * N + o.id] or absf(o.y - a.y) > 1.2: continue
      var d := dist2(a, o)
      if d < bd and facing(a, o, 55):
        bd = d; tgt = o
    if tgt == null:
      a.presentT = 0.0; a.presentTo = -1; continue
    if a.presentTo != tgt.id:
      a.presentTo = tgt.id; a.presentT = 0.0
      if a.sayCd <= 0:
        ev(g, "say", { a = a.id, text = "Touch this." }); a.sayCd = 3.0
    a.presentT += 0.2
    if tgt.role == "human" and a.presentT >= 0.8 and tgt.stun <= 0:
      a.know[tgt.id] = 1; tgt.know[a.id] = 1; ev(g, "hshake", { a = a.id, b = tgt.id, ok = true }); a.presentT = 0.0
    elif tgt.role == "vampire" and a.presentT >= 1.4:
      a.know[tgt.id] = 2; ev(g, "hshake", { a = a.id, b = tgt.id, ok = false }); a.presentT = 0.0

# =============================== the player ===============================

## Is a hand at this point on something it could hold: a deck, a wall, the ground, a railing?
static func handTouch(F: Dictionary, x: float, y: float, z: float, m: float) -> bool:
  if y < -0.25: return false
  var h := surfH(F, x, z)
  var sc: int = F.sCell
  var tc: int = F.t[sc] if sc >= 0 else 0
  if y < h + m: return true
  if tc == T.BARS:
    var hb: float = F.l[sc] * LVL + 2.0
    if absf(y - hb) < 0.1 + m: return true
  if tc == T.SWING:
    var ox := x - cellX(F, sc)
    var oz := z - cellZ(F, sc)
    var along: float = ox if (F.r[sc] & 1) else oz
    var across: float = oz if (F.r[sc] & 1) else ox
    var rr := hyp(ox, oz)
    if absf(y - 2.5) < 0.12 + m and absf(across) < 0.12 + m and absf(along) < 0.8: return true      # the top beam
    if rr < 0.45 + m and y > 0.6 and y < 1.0 + m: return true                                       # the tire
    if rr < 0.22 + m and y >= 1.0 and y < 2.5: return true                                          # the chains
    if absf(absf(along) - 0.62) < 0.1 + m and absf(across) < 0.1 + m and y < 2.55: return true       # the posts
  var gx: float = (x - F.ox) / CELL
  var gz: float = (z - F.oz) / CELL
  var cx := floori(gx)
  var cz := floori(gz)
  var fx := gx - cx
  var fz := gz - cz
  var near := [fz, 1 - fx, 1 - fz, fx]
  for d in 4:
    if near[d] * CELL > 0.1 + m: continue
    for pair in [[_ci(F, cx, cz), d], [_ci(F, cx + DX[d], cz + DZ[d]), (d + 2) & 3]]:
      var cc: int = pair[0]
      var dd: int = pair[1]
      if cc < 0: continue
      var rt: int = F.rail[cc * 4 + dd]
      if not rt: continue
      var base: float = F.railBase[cc * 4 + dd]
      if y > base - 0.05 and y < base + (1.9 if rt == 2 else (1.15 if rt == 3 else 1.05)) + m: return true
  return false

static func _ci(F: Dictionary, px: int, pz: int) -> int:
  return -1 if (px < 0 or pz < 0 or px >= F.w or pz >= F.h) else pz * F.w + px

# ---- the half climb: hanging on the side of something -------------------------------------
# Jump at a ledge too high to step onto and you take hold of its edge and hang there, chest to
# the boards, eyes just over the lip. From there you can edge along sideways, round corners
# both ways, pull yourself up and over, or let go. Climb over a railing with a drop beyond and
# you end up hanging on the outside of it the same way.
const CL_OFF := AGENT_R + 0.04
const CL_HANG := 1.55
const CL_MIN := 1.2
const CL_REACH := 0.6
const CL_SPEED := 1.25

## The height of a top edge hands can hold: decks, bridges, tunnels, towers, turrets, netting, huts.
static func lipOf(F: Dictionary, c: int) -> float:
  if c < 0: return -1.0
  var t: int = F.t[c]
  return F.l[c] * LVL if FLAT(t) else ((F.l[c] + 4) * LVL if t == T.WALL else -1.0)

## Where a body hangs from cell c facing direction d, s metres along the face. null if there is no room.
static func clingSpot(F: Dictionary, c: int, d: int, s: float, lip: float):
  var r := (d + 1) & 3
  var H := CELL / 2
  var x := cellX(F, c) - DX[d] * (H + CL_OFF) + DX[r] * s
  var z := cellZ(F, c) - DZ[d] * (H + CL_OFF) + DZ[r] * s
  if absf(x) > F.bx or absf(z) > F.bz: return null
  var floor_ := surfH(F, x, z)
  if floor_ > lip - CL_MIN: return null                  # too close to whatever is underneath to hang
  return { x = x, z = z, y = maxf(lip - CL_HANG, floor_ + 0.15) }

static func alongFace(F: Dictionary, a: Agent, c: int, d: int) -> float:
  var r := (d + 1) & 3
  var H := CELL / 2
  return clampf((a.x - cellX(F, c)) * DX[r] + (a.z - cellZ(F, c)) * DZ[r], -H, H)

## For reaching and being reached, someone hanging counts as standing a little below the lip: their hands and head are right there.
static func reachY(a: Agent) -> float:
  return (a.cling.lip - 0.85) if a.cling != null else a.y

static func _cling(c: int, d: int, s: float, lip: float) -> Dictionary:
  return { c = c, d = d, s = s, lip = lip, t = 0.0, up = false }

static func clingStep(g: Dictionary, a: Agent, inp: Dictionary, dt: float, jump: bool) -> void:
  var F: Dictionary = g.F
  var cl: Dictionary = a.cling
  var d: int = cl.d
  var r := (d + 1) & 3
  var H := CELL / 2
  cl.t += dt
  var wx: float = inp.get("wx", 0.0)
  var wz: float = inp.get("wz", 0.0)
  var fwd := wx * DX[d] + wz * DZ[d]
  var side := wx * DX[r] + wz * DZ[r]
  a.grounded = false; a.onWood = false; a.vy = 0.0; a.vx = 0.0; a.vz = 0.0; a.mx = 0.0; a.mz = 0.0; a.layer = -1; a.post = 0; a.onBars = false; a.hang = false; a.groundFree = 0.0; a.toWood = null; a.moving = false
  if a.stun > 0 or inp.get("lower", false) or (fwd < -1.5 and -fwd > absf(side)):             # let go
    a.cling = null; return
  var sideways := (1 if side > 0 else -1) if (absf(side) > 1 and absf(side) >= absf(fwd)) else 0
  if cl.t > 0.25 and (jump or cl.up or (fwd > 1.5 and fwd > absf(side))):                              # up and over
    if absf(cl.s) > H:                                    # out on a corner: get back onto the face first
      cl.up = true; sideways = -1 if cl.s > 0 else 1
    else:
      var yaw := a.yaw
      a.cling = null; a.yaw = atan2(DX[d], DZ[d])
      var went := tryMantle(g, a, true)
      a.yaw = yaw
      if went: return
      a.cling = cl; cl.up = false
  var c: int = cl.c
  var dd := d
  var s: float = cl.s
  var lip: float = cl.lip
  var go := false
  if sideways:
    var dir := sideways
    var td := r if dir > 0 else (r + 2) & 3
    var out := nb(F, c, (d + 2) & 3)
    var o2 := nb(F, out, td) if out >= 0 else -1
    s += dir * CL_SPEED * dt; go = true
    if o2 >= 0 and dir * s + AGENT_R > H and surfH(F, cellX(F, o2), cellZ(F, o2)) > a.y + 0.1:
      # something in the way ahead. If its top is within reach it is an inside corner: take hold of it. Otherwise stop.
      var lo := lipOf(F, o2)
      go = false; s = cl.s
      if lo >= 0 and absf(lo - lip) <= CL_REACH:
        var ns := alongFace(F, a, o2, td)
        if clingSpot(F, o2, td, ns, lo) != null:
          c = o2; dd = td; s = ns; lip = lo; go = true
    elif dir * s > H:
      var c2 := nb(F, c, td)
      var l2 := lipOf(F, c2)
      var top2 := surfH(F, cellX(F, c2), cellZ(F, c2)) if c2 >= 0 else 0.0
      if l2 >= 0 and absf(l2 - lip) <= CL_REACH:           # the wall carries on: so do you
        c = c2; s -= dir * CELL; lip = l2
      elif top2 > lip + CL_REACH:                          # it steps up out of reach
        go = false; s = cl.s
      elif dir * s >= H + CL_OFF:                          # an outside corner: round it, if there is somewhere to hang on the far face
        var nd := (td + 2) & 3
        if clingSpot(F, c, nd, -dir * (H - 0.05), lip) != null:
          dd = nd; s = -dir * (H + CL_OFF)
        else:
          go = false; s = cl.s
  var sp = clingSpot(F, c, dd, s, lip)
  if sp != null and go:
    cl.c = c; cl.d = dd; cl.s = s; cl.lip = lip; a.x = sp.x; a.z = sp.z; a.moving = true
  else: cl.up = false
  var ty: float = a.y
  if sp != null and go: ty = sp.y
  else:
    var sp0 = clingSpot(F, cl.c, cl.d, cl.s, cl.lip)
    if sp0 != null: ty = sp0.y
  a.y += clampf(ty - a.y, -2 * dt, 2 * dt)
  if hangBreath(a, dt): a.cling = null                   # arms gave out

static func _climb(land: bool, wood: bool, pts: Array, cling = null) -> Dictionary:
  return { t = 0.0, land = land, wood = wood, cling = cling, pts = pts, layer = -1, room = 1e9 }

## Jump while facing a ledge or a railing within reach and you climb it instead:
## up to about 1.8 m of rise, over a railing, or over a railing and down the other side.
static func tryMantle(g: Dictionary, a: Agent, over: bool = false) -> bool:
  if a.layer >= 0 or a.post > 0 or a.onBars: return false
  var F: Dictionary = g.F
  var fx := sin(a.yaw)
  var fz := cos(a.yaw)
  var d := (1 if fx > 0 else 3) if absf(fx) > absf(fz) else (2 if fz > 0 else 0)
  var gx: float = (a.x - F.ox) / CELL
  var gz: float = (a.z - F.oz) / CELL
  var ed: float = ((1 - (gx - floorf(gx))) if d == 1 else ((gx - floorf(gx)) if d == 3 else ((1 - (gz - floorf(gz))) if d == 2 else (gz - floorf(gz))))) * CELL   # metres to the edge ahead
  if ed > 0.8: return false
  var c0 := cellAt(F, a.x, a.z)
  var tx := a.x + DX[d] * (ed + 0.42)
  var tz := a.z + DZ[d] * (ed + 0.42)
  if absf(tx) > F.bx or absf(tz) > F.bz: return false
  var hs := surfH(F, tx, tz)
  var wood: bool = F.sWood
  var c1: int = F.sCell
  var rise := hs - a.y
  if rise > 1.8: return false
  var top := -1.0
  for pair in [[c0, d], [c1, (d + 2) & 3]]:
    var cc: int = pair[0]
    var dd: int = pair[1]
    if cc < 0 or not F.rail[cc * 4 + dd]: continue
    if F.rail[cc * 4 + dd] == 2: return false                 # a tunnel's wall and roof: no way over
    top = maxf(top, F.railBase[cc * 4 + dd] + (1.15 if F.rail[cc * 4 + dd] == 3 else 1.0))
  var rail := top > minf(a.y, hs) - 1.1 and top > maxf(a.y, hs)
  if not rail and rise <= (STEP if a.grounded else 0.12) + 0.01: return false      # nothing to climb: an ordinary jump
  if rail and top - a.y > 2.6: return false                 # a railing on top of a 1.5 m deck is the limit
  var clear := maxf(maxf(a.y, hs), top + 0.03) if rail else maxf(a.y, hs)
  var back := maxf(0.0, ed - AGENT_R - 0.03)
  var up := maxf(0.0, clear - a.y)
  if not over:
    # a ledge well above you, or one caught in mid-air: take hold and hang
    if not a.winded and lipOf(F, c1) == hs and hs > 0 and (rise >= 1.1 or (not a.grounded and rise >= 0.4)):
      var cs := alongFace(F, a, c1, d)
      var sp = clingSpot(F, c1, d, cs, hs)
      if sp != null:
        a.climb = _climb(false, false, [[a.x, a.y, a.z, 0.0], [sp.x, sp.y, sp.z, 0.2 + absf(sp.y - a.y) * 0.3]], _cling(c1, d, cs, hs))
        a.grounded = false; a.onWood = false; a.vy = 0.0
        return true
    # over a railing with a drop beyond: finish hanging on the outside of what you were standing on
    var lip0 := lipOf(F, c0)
    if not a.winded and rail and lip0 > 0 and absf(a.y - lip0) < 0.1 and hs <= lip0 - CL_MIN:
      var bd := (d + 2) & 3
      var cs := alongFace(F, a, c0, bd)
      var sp = clingSpot(F, c0, bd, cs, lip0)
      if sp != null:
        a.climb = _climb(false, false, [[a.x, a.y, a.z, 0.0], [a.x + DX[d] * back, clear, a.z + DZ[d] * back, 0.22 + up * 0.5], [sp.x, clear, sp.z, 0.34], [sp.x, sp.y, sp.z, 0.4]], _cling(c0, bd, cs, lip0))
        a.grounded = false; a.onWood = false; a.vy = 0.0
        return true
  a.climb = _climb(clear - hs < 0.06, wood, [[a.x, a.y, a.z, 0.0], [a.x + DX[d] * back, clear, a.z + DZ[d] * back, 0.22 + up * 0.5], [tx, clear, tz, 0.32]])
  a.grounded = false; a.onWood = false; a.vy = 0.0
  return true

static func advanceClimb(a: Agent, dt: float) -> void:
  var cl: Dictionary = a.climb
  cl.t += dt
  var t: float = cl.t
  var n: int = cl.pts.size()
  for i in range(1, n):
    var p: Array = cl.pts[i - 1]
    var q: Array = cl.pts[i]
    if t <= q[3] or i == n - 1:
      var u := minf(1.0, t / q[3])
      var e := u * u * (3 - 2 * u)
      a.x = p[0] + (q[0] - p[0]) * e; a.y = p[1] + (q[1] - p[1]) * e; a.z = p[2] + (q[2] - p[2]) * e
      if i == n - 1 and u >= 1:
        a.climb = null; a.vy = 0.0; a.grounded = cl.land; a.onWood = cl.land and cl.wood; a.layer = cl.layer; a.room = cl.room
        if cl.cling != null:
          a.cling = cl.cling; a.cling.t = 0.0
      break
    t -= q[3]
  a.moving = true

static func _lim(v: float, m: float) -> float:
  return clampf(v, -m, m)

## One player's own movement, from their input. Keys of inp, all optional: wx, wz (wish velocity,
## m/s), jump, lower, run, sneak, post (0-2, from a headset: how high the head is), hang (gripping
## with a hand), pull {x,y,z} (how far the gripping hands pushed the body this tick), fling
## {x,y,z} (speed on letting go), rdx, rdz (room-scale steps), autoHang.
static func movePlayer(g: Dictionary, a: Agent, dt: float, inp: Dictionary) -> void:
  var F: Dictionary = g.F
  if a.climb != null:
    if a.stun > 0: a.climb = null
    else:
      advanceClimb(a, dt); return
  var hanging: bool = inp.get("hang", false)
  if a.cling != null and (hanging or a.bat != null or a.ghost): a.cling = null
  if a.cling != null:
    clingStep(g, a, inp, dt, inp.get("jump", false) and a.stun <= 0); return
  var rdx: float = inp.get("rdx", 0.0)
  var rdz: float = inp.get("rdz", 0.0)
  if hanging and a.stun <= 0 and not a.winded and not hangBreath(a, dt):
    # hand over hand: the body goes wherever the gripping hands push it
    a.hang = true; a.grounded = false; a.vy = 0.0; a.moving = true
    var pl = inp.get("pull")
    if pl != null:
      tryAxis(F, a, _lim(pl.x, 0.6), 0.0); tryAxis(F, a, 0.0, _lim(pl.z, 0.6))
      a.y += _lim(pl.y, 0.6)
    if rdx != 0 or rdz != 0:
      tryAxis(F, a, rdx, 0.0); tryAxis(F, a, 0.0, rdz)
    relayer(F, a); a.onBars = false
    var floor_ := surfH(F, a.x, a.z, a.y)
    if a.y <= floor_:
      a.y = floor_; a.grounded = true; a.onWood = F.sWood
    else: a.onWood = false
    return
  if a.hang:
    # let go: keep whatever speed the swing had
    a.hang = false
    var f = inp.get("fling")
    if f != null:
      a.vy = _lim(f.y, 7.0); a.mx = _lim(f.x, 7.0); a.mz = _lim(f.z, 7.0)
  a.autoHang = inp.get("autoHang", true)
  var jump: bool = inp.get("jump", false) and a.stun <= 0
  var lower: bool = inp.get("lower", false)
  if a.stun <= 0:
    if lower and a.onBars:
      a.onBars = false; a.barsOff = 0.8
    # a hatch: down with "lower", up with "jump", one level at a time
    var hc := cellAt(F, a.x, a.z)
    if hc >= 0 and F.hatch[hc] and a.grounded and hyp(a.x - cellX(F, hc), a.z - cellZ(F, hc)) < 0.6 and (lower or jump):
      var fl: Array = F.fl[hc]
      var idx: int = fl.size() if layerOf(F, a, hc) < 0 else a.layer
      var to := idx - 1 if lower else idx + 1
      if to >= 0 and to <= fl.size() and (a.layer >= 0 or absf(a.y - F.l[hc] * LVL) < 0.05):
        var ty: float = fl[to] if to < fl.size() else F.l[hc] * LVL
        a.climb = _climb(true, true, [[a.x, a.y, a.z, 0.0], [cellX(F, hc), ty, cellZ(F, hc), 0.75]])
        a.climb.layer = to if to < fl.size() else -1
        a.climb.room = (F.ct[hc][to] - CEIL - ty) if to < fl.size() else 1e9
        a.grounded = false; a.onWood = false; a.vy = 0.0
        a.post = postureFor(F.ct[hc][to] - CEIL - ty) if to < fl.size() else 0
        return
    # posture: a headset reports it from how high your head is; otherwise "lower" goes down a step and "jump" comes back up one
    var want := a.post
    if inp.get("post") != null: want = int(inp.post)
    else:
      if lower: want = mini(2, want + 1)
      if jump and want > 0:
        want -= 1; jump = false
    while want < a.post and not ((a.room if a.layer >= 0 else 1e9) >= POST_H[want]): want += 1     # no room to rise that far
    a.post = want
    if jump and a.layer >= 0: jump = false                                # no jumping about in the catacombs
  if jump and tryMantle(g, a): return
  var wx: float = inp.get("wx", 0.0)
  var wz: float = inp.get("wz", 0.0)
  if a.stun > 0:
    wx = 0.0; wz = 0.0
  var going := hyp(wx, wz) > 0.5
  var running: bool = inp.get("run", false) and going and canRun(a)
  if running:
    wx *= RUN; wz *= RUN
  elif inp.get("sneak", false):
    wx *= SNEAK; wz *= SNEAK
  # quiet is a matter of how fast you go: the sneak key, or a stick pushed less than half way, comes to the same thing
  var sneaking := going and not running and hyp(wx, wz) < SNEAK_MAX
  if a.onBars:
    if hangBreath(a, dt):
      a.onBars = false; a.barsOff = 0.8
  else: breathe(a, dt, running, going or not a.grounded)
  a.sneak = sneaking
  if a.grounded:
    a.mx = 0.0; a.mz = 0.0
  elif a.mx != 0 or a.mz != 0:
    wx = wx * 0.4 + a.mx; wz = wz * 0.4 + a.mz; a.mx *= 1 - dt * 0.5; a.mz *= 1 - dt * 0.5
  # the cross, and being driven off by it
  if a.role == "vampire" and (a.flee > 0 or a.ward != null):
    var pushX: float = a.fleeX if a.flee > 0 else a.ward.x
    var pushZ: float = a.fleeZ if a.flee > 0 else a.ward.z
    var dx := pushX - a.x
    var dz := pushZ - a.z
    var d := hyp(dx, dz)
    if d == 0: d = 1.0
    var toward := (wx * dx + wz * dz) / d
    if toward > 0:
      wx -= dx / d * toward; wz -= dz / d * toward
  a.moving = hyp(wx, wz) > 0.5
  moveAgent(F, a, wx, wz, dt, jump)
  if not a.grounded:      # flew into something
    if a.vx == 0: a.mx = 0.0
    if a.vz == 0: a.mz = 0.0
  if rdx != 0 or rdz != 0:                            # room-scale steps taken in the headset
    tryAxis(F, a, rdx, 0.0); tryAxis(F, a, 0.0, rdz); settle(F, a, 0.0)

static func _hint(g: Dictionary, a: Agent, text: String) -> void:
  ev(g, "hint", { a = a.id, text = text })

## A player's turn: movement, then whatever they asked to do. More input keys: yaw, shield, ready,
## count, grab (which hand, or null), anyHand, invoke, use, tips (points of a held stake), hands
## (a vampire's hands), snatch, mes, bat (a heading, or null).
## (Rooms, where a guest reports their own position, are not in this port yet: see site/sim.js.)
static func stepPlayer(g: Dictionary, a: Agent, dt: float, inp: Dictionary) -> void:
  var F: Dictionary = g.F
  if inp.get("yaw") != null: a.yaw = inp.yaw
  a.shield = inp.get("shield", false) and a.role == "human"
  if a.bat != null:
    glide(a, dt)
    if a.bat == null: a.tp += 1
    return
  if not a.away: movePlayer(g, a, dt, inp)
  if inp.get("ready", false) and g.phase == "place" and not a.ready:
    a.ready = true; ev(g, "ready", { a = a.id })
  var grab = inp.get("grab")
  if g.phase == "place" and grab != null and not (a.noGrabT > g.t):
    a.noGrabT = g.t + 4; _hint(g, a, "No weapons until the game is afoot.")
  if g.phase != "play" or a.stun > 0 or a.ghost: return

  if inp.get("count", false):
    if not startCount(g, a): _hint(g, a, "A count is already running." if g.count != null else "Give it a few seconds before the next count.")

  if a.role == "human":
    var anyHand: bool = inp.get("anyHand", false)
    if grab != null:
      var hand := int(grab)
      var inHand: Weapon = null
      for w in a.held:
        if w.hand == hand:
          inHand = w; break
      if inHand == null and anyHand and a.held.size(): inHand = a.held[-1]
      var best: Weapon = null
      var bd := PICKUP
      for w: Weapon in g.weapons:
        if w.holder != null or w.fly != null or a.tossLock.get(w.id, 0.0) > g.t: continue
        var d := hyp(w.x - a.x, w.z - a.z)
        if d < bd and absf(w.y - a.y) < 1.9:
          bd = d; best = w
      if best != null and (inHand == null or anyHand) and a.held.size() < 2: pickup(g, a, best, a.held.size() if anyHand else hand)
      elif inHand != null:
        a.held.erase(inHand); inHand.holder = null; inHand.x = a.x; inHand.y = a.y; inHand.z = a.z; inHand.node = nodeOf(F, a.x, a.z, a.y); a.tossLock[inHand.id] = g.t + 1.2; ev(g, "drop", { a = a.id, kind = inHand.kind })
      elif best == null: _hint(g, a, "Nothing within reach.")
    var w := functional(a)
    if inp.get("invoke", false):
      if w != null and w.kind == "cross": invoke(g, a)
      else: _hint(g, a, "Two weapons: neither works. Drop one." if a.held.size() == 2 else "You need the cross in your hand to invoke it.")
    if inp.get("use", false):
      a.reachT = 0.3                                    # the stab, whether or not anyone is there
      if a.held.size() == 2: _hint(g, a, "Two weapons: neither works. Drop one.")
      elif w != null and w.kind == "cross": a.waveT = 1.1   # brandish it
      elif w != null and w.kind == "stake":
        var best: Agent = null
        var bd := 1.55
        for o: Agent in g.agents:
          if o == a or o.ghost or absf(reachY(o) - reachY(a)) > 1.2: continue
          var d := dist2(a, o)
          if d < bd and facing(a, o, 42):
            bd = d; best = o
        if best != null: tryStake(g, a, best, a.x, a.z)
    var tips = inp.get("tips")
    if w != null and w.kind == "stake" and tips != null and a.tipCd <= 0:
      for p in tips:
        for o: Agent in g.agents:
          if o == a or o.ghost: continue
          if hyp(p.x - o.x, p.z - o.z) <= 0.4 and p.y > o.y + 0.8 * ZONE[o.post] and p.y < o.y + 1.5 * ZONE[o.post]:
            a.tipCd = 0.8; tryStake(g, a, o, p.x, p.z); return
  elif a.role == "vampire":
    if a.grace > 0 or a.flee > 0: return
    if inp.get("use", false):
      a.reachT = 0.3
      var best: Agent = null
      var bd := 1.4
      for o: Agent in g.agents:
        if o == a or o.ghost or absf(reachY(o) - reachY(a)) > 1.3: continue
        var d := dist2(a, o)
        if d < bd and facing(a, o, 48):
          bd = d; best = o
      if best != null: tryTag(g, a, best, false)
    var hands = inp.get("hands")
    if hands != null and a.tipCd <= 0:
      for p in hands:
        for o: Agent in g.agents:
          if o == a or o.ghost: continue
          if hyp(p.x - o.x, p.z - o.z) <= 0.42 and p.y > o.y + 0.95 * ZONE[o.post] and p.y < o.y + 1.8 * ZONE[o.post]:
            a.tipCd = 0.6; tryTag(g, a, o, false); return
    if inp.get("snatch", false):
      if not a.powers.snatch: _hint(g, a, "Snatch is spent until you are turned again.")
      else:
        var best: Agent = null
        var bd := 1.7
        for o: Agent in g.agents:
          if o == a or o.role != "human" or absf(o.y - a.y) > 1.8: continue
          var d := dist2(a, o)
          if d < bd and facing(a, o, 65):
            bd = d; best = o
        if best == null or tryTag(g, a, best, true) != "ok": _hint(g, a, "Nobody close enough to snatch.")
    if inp.get("mes", false):
      if not a.powers.mes: _hint(g, a, "Mesmerize is spent until you are turned again.")
      else:
        var best: Agent = null
        var bd := 11.0
        for o: Agent in g.agents:
          if o == a or o.role != "human" or not o.held.size(): continue
          var d := dist2(a, o)
          if d < bd and facing(a, o, 25) and g.vis[a.id * g.N + o.id]:
            bd = d; best = o
        if best == null or not startMes(g, a, best): _hint(g, a, "Mesmerize needs an armed human looking your way. Not used up.")
    if inp.get("bat") != null:
      if not a.powers.bat: _hint(g, a, "Bat is spent until you are turned again.")
      elif not startBat(g, a, inp.bat): _hint(g, a, "No low wood to land on that way. Not used up.")

static func glide(a: Agent, dt: float) -> void:
  var b: Dictionary = a.bat
  b.t += dt
  var s := minf(1.0, b.t / b.dur)
  a.x = b.x0 + (b.x1 - b.x0) * s; a.z = b.z0 + (b.z1 - b.z0) * s
  a.y = b.y0 + (b.y1 - b.y0) * s + sin(s * PI) * 0.6
  if s >= 1:
    a.bat = null; a.y = b.y1; a.grounded = true; a.onWood = true; a.vy = 0.0

# =============================== the bots ===============================

static func _path(prev: PackedInt32Array, me: int, target: int) -> Array:
  var path := []
  var k := target
  while k != me and k >= 0:
    path.append(k); k = prev[k]
  path.reverse()
  return path

static func planTo(g: Dictionary, a: Agent, me: int, target: int) -> float:
  var ai: Dictionary = a.ai
  if target < 0 or me < 0:
    ai.wps = null; return INF
  if target == me:
    var nd: Dictionary = g.F.nodes[me]
    ai.wps = [_wp(nd.x, nd.z, false)]; ai.wi = 0; return 0.0
  var dj := dijkstra(g.F, [me], null, true)
  var dist: PackedFloat64Array = dj.dist
  if not is_finite(dist[target]):
    ai.wps = null; return INF
  ai.wps = waypoints(g.F, me, _path(dj.prev, me, target)); ai.wi = 0
  return dist[target]

static func fleeFrom(g: Dictionary, a: Agent, me: int, srcs: Array, costs: Array) -> void:
  var F: Dictionary = g.F
  var dm := dijkstra(F, [me], null, true)
  var dmd: PackedFloat64Array = dm.dist
  var dth: PackedFloat64Array = dijkstra(F, srcs, costs, false).dist
  var best := -1
  var bs := -1e9
  for nd in F.nodes:
    var d := dmd[nd.i]
    if not is_finite(d) or d > 16: continue
    var th := minf(dth[nd.i], 40.0)
    if d > th + 0.6 and nd.i != me: continue           # they would get there first
    var s: float = th - d * 0.55 + mini(nd.out.size(), 3) * 0.5 + nd.hide * 0.4
    if nd.i == a.ai.fleeTo: s += 1.5                   # do not dither between two escapes
    if s > bs:
      bs = s; best = nd.i
  if best < 0 or best == me:
    # cornered: take whichever next step puts most distance between you
    var far := -1e9
    best = -1
    for e in F.nodes[me].out:
      var v: float = minf(dth[e.to], 40.0) - (0.5 if e.jump else 0.0)
      if v > far:
        far = v; best = e.to
    if best < 0 or far <= minf(dth[me], 40.0):
      a.ai.wps = null; a.ai.fleeTo = -1; return
  a.ai.fleeTo = best
  a.ai.wps = waypoints(F, me, _path(dm.prev, me, best)); a.ai.wi = 0

static func seenRecently(g: Dictionary, a: Agent, o: Agent, secs: float) -> bool:
  return g.t - a.seenT[o.id] < secs

static func _seenNode(F: Dictionary, a: Agent, o: Agent) -> int:
  return nodeOf(F, a.seenX[o.id], a.seenZ[o.id], a.seenY[o.id])

static func thinkHuman(g: Dictionary, a: Agent, me: int) -> void:
  var F: Dictionary = g.F
  var ai: Dictionary = a.ai
  var N: int = g.N
  var nearV: Agent = null
  var dV := 1e9
  var nearU: Agent = null
  var dU := 1e9
  var crowd := 0
  var srcs := []
  var costs := []
  for o: Agent in g.agents:
    if o == a or o.ghost or not seenRecently(g, a, o, 5): continue
    var d := hyp(a.seenX[o.id] - a.x, a.seenZ[o.id] - a.z)
    var k := a.know[o.id]
    if k == 2:
      if d < dV:
        dV = d; nearV = o
      if d < 6.5: crowd += 1
      srcs.append(_seenNode(F, a, o)); costs.append(0.0)
    elif k == 0:
      if d < dU:
        dU = d; nearU = o
      if d < 7:
        srcs.append(_seenNode(F, a, o)); costs.append(3.5)
  var w := functional(a)
  ai.face = -1; ai.hold = false; ai.direct = -1
  # cover your eyes now and then when a vampire is watching and you have something to lose
  if g.t > ai.shieldT:
    ai.shieldT = g.t + 1.5
    var sk: String = g.opts.get("skill", "normal")
    a.shield = w != null and nearV != null and dV < 9 and g.rng.next() < (0.5 if sk == "hard" else (0.12 if sk == "easy" else 0.3))
  if a.grace > 0 and nearV != null:
    fleeFrom(g, a, me, srcs, costs); ai.mode = "flee"; return

  if w != null and w.kind == "stake":
    if nearV != null and dV < 8 and nearV.grace <= 2:
      ai.mode = "hunt"; ai.face = nearV.id
      planTo(g, a, me, _seenNode(F, a, nearV))
      if dV < 2.2 and g.vis[a.id * N + nearV.id]: ai.direct = nearV.id
      if dV < 1.45 and absf(nearV.y - a.y) < 1.1 and a.windup <= 0 and nearV.grace <= 0 and g.vis[a.id * N + nearV.id]:
        a.windup = g.skill.react * 0.7; a.windTarget = nearV.id; a.reachT = a.windup + 0.15
      return
    if nearU != null and dU < 8:
      ai.mode = "present"; ai.face = nearU.id
      if dU > 1.7: planTo(g, a, me, _seenNode(F, a, nearU))
      else: ai.hold = true
      return
    wander(g, a, me, 7); ai.mode = "guard"; return
  if w != null and w.kind == "cross":
    if nearV != null and dV < 10:
      ai.face = nearV.id; ai.mode = "ward"; a.waveT = 0.7
      ai.crossT += 0.37
      # drive them off when they press close, come in numbers, or the stand-off drags on
      if (dV < 3.4 or crowd >= 2 or ai.crossT > 7) and g.vis[a.id * N + nearV.id] and facing(a, nearV, 60):
        ai.crossT = 0.0; invoke(g, a); return
      if dV < 6: fleeFrom(g, a, me, srcs, costs)
      else: ai.hold = true
      return
    wander(g, a, me, 9); ai.mode = "guard"; return
  # unarmed: is there a weapon worth going for?
  var threat := dV < 9 or dU < 5
  var bestW: Weapon = null
  var bd := 1e9
  var dm = null
  for wp: Weapon in g.weapons:
    if wp.holder != null or wp.fly != null or wp.node < 0 or a.tossLock.get(wp.id, 0.0) > g.t: continue
    var nd: Dictionary = F.nodes[wp.node]
    if hyp(nd.x - wp.x, nd.z - wp.z) > PICKUP - 0.2: continue
    if dm == null: dm = dijkstra(F, [me], null, false).dist
    var d: float = dm[wp.node]
    if d < bd:
      bd = d; bestW = wp
  if bestW != null and is_finite(bd) and (not threat or bd < dV / CELL * 0.8) and bd < 30:
    ai.mode = "fetch"
    if hyp(bestW.x - a.x, bestW.z - a.z) < PICKUP - 0.1 and absf(bestW.y - a.y) < 1.8:
      if g.phase == "play": pickup(g, a, bestW)
      else: ai.hold = true
    else: planTo(g, a, me, bestW.node)
    return
  if threat:
    fleeFrom(g, a, me, srcs, costs); ai.mode = "flee"; return
  if not F.nodes[me].open and nearV == null:
    ai.strandT += 0.37
    if ai.strandT > 12 and crossGround(g, a, me, (g.rng.next() - 0.5) * 20, (g.rng.next() - 0.5) * 20):
      ai.strandT = 0.0; return
  # otherwise find somewhere dark and keep still
  if g.t > ai.hideUntil or ai.mode != "hide":
    ai.hideUntil = g.t + 12 + g.rng.next() * 16; ai.mode = "hide"
    var best := -1
    var bs := -1e9
    var d0: PackedFloat64Array = dijkstra(F, [me], null, false).dist
    for k in 14:
      var nd: Dictionary = F.nodes[int(g.rng.next() * F.nodes.size())]
      if nd.dead or not is_finite(d0[nd.i]) or d0[nd.i] > 14: continue
      var s: float = nd.hide * 3 + g.rng.next() * 3 - d0[nd.i] * 0.15 + (1 if nd.out.size() > 1 else 0)
      if s > bs:
        bs = s; best = nd.i
    if best >= 0: planTo(g, a, me, best)

static func wander(g: Dictionary, a: Agent, me: int, span: float) -> void:
  var ai: Dictionary = a.ai
  if ai.wps != null and ai.wi < ai.wps.size() and g.t < ai.wander: return
  ai.wander = g.t + span + g.rng.next() * span
  for k in 8:
    var nd: Dictionary = g.F.nodes[int(g.rng.next() * g.F.nodes.size())]
    if not nd.dead and nd.comp == g.F.nodes[me].comp and is_finite(planTo(g, a, me, nd.i)): return

static func _windup(g: Dictionary, a: Agent, target: Agent, snatch: bool) -> void:
  if a.windup <= 0:
    a.windup = g.skill.react; a.windTarget = target.id; a.windSnatch = snatch; a.reachT = g.skill.react + 0.15

static func thinkVampire(g: Dictionary, a: Agent, me: int) -> void:
  var F: Dictionary = g.F
  var ai: Dictionary = a.ai
  var N: int = g.N
  ai.face = -1; ai.hold = false; ai.direct = -1
  if a.flee > 0:
    fleeFrom(g, a, me, [nodeOf(F, a.fleeX, a.fleeZ, a.y)], [0.0]); ai.mode = "flee"; return
  if a.ward != null and ai.wardT > 1.2:
    ai.wardT = 0.0; ai.backOff = g.t + 2.5
  if g.t < ai.backOff and a.ward != null:
    if a.powers.mes and g.t > ai.mesCd and startMes(g, a, a.ward):
      ai.hold = true; return
    fleeFrom(g, a, me, [nodeOf(F, a.ward.x, a.ward.z, a.ward.y)], [0.0]); ai.mode = "evade"; return
  var dm := dijkstra(F, [me], null, true)
  var dmd: PackedFloat64Array = dm.dist
  var prey: Agent = null
  var bs := 1e9
  var danger: Agent = null
  var dd := 1e9
  for o: Agent in g.agents:
    if o == a or o.ghost or a.know[o.id] == 2 or not seenRecently(g, a, o, 6): continue
    var d := hyp(a.seenX[o.id] - a.x, a.seenZ[o.id] - a.z)
    var armed: bool = o.role == "human" and holds(o, "stake") != null and g.vis[a.id * N + o.id]
    if armed and d < dd:
      dd = d; danger = o
    var nd := _seenNode(F, a, o)
    var pd := dmd[nd] if nd >= 0 else INF
    if not is_finite(pd): pd = 30 + d
    var s := pd * (0.5 if o.stun > 0 else 1.0) + (9 if (armed and facing(o, a, 75)) else 0) + (14 if a.ward == o else 0) + (6 if o.grace > 0 else 0)
    if s < bs:
      bs = s; prey = o
  # someone with a stake is close and looking at you: you are defenceless, apart from the powers
  if danger != null and dd < 4.6 and facing(danger, a, 80):
    if a.powers.snatch and a.grace <= 0 and dd < 1.5 and absf(danger.y - a.y) < 1.7:
      if a.windup <= 0:
        a.windup = g.skill.react; a.windTarget = danger.id; a.windSnatch = true; a.reachT = g.skill.react + 0.15
      ai.hold = true; ai.face = danger.id; return
    if a.powers.mes and g.t > ai.mesCd and startMes(g, a, danger):
      ai.hold = true; ai.face = danger.id; return
    fleeFrom(g, a, me, [nodeOf(F, danger.x, danger.z, danger.y)], [0.0]); ai.mode = "evade"; return
  if prey == null:
    ai.mode = "patrol"
    if not F.nodes[me].open:
      ai.strandT += 0.37
      if ai.strandT > 3 and crossGround(g, a, me, (g.rng.next() - 0.5) * 20, (g.rng.next() - 0.5) * 20):
        ai.strandT = 0.0; return
    # nobody about on this part of the field: go over the ground and try another
    if F.stats.groups > 1:
      ai.idleT += 0.37
      if ai.idleT > 14:
        var mc: int = F.nodes[me].comp
        var other: Array = F.nodes.filter(func(nd): return not nd.dead and nd.comp != mc)
        var ri := int(g.rng.next() * other.size())
        if ri < other.size() and crossGround(g, a, me, other[ri].x, other[ri].z):
          ai.idleT = 0.0; return
    if not (ai.wps != null and ai.wi < ai.wps.size() and g.t < ai.wander):
      ai.wander = g.t + 10
      # go and look where somebody was last seen, or just somewhere else
      var tgt := -1
      var ts := 20.0
      for o: Agent in g.agents:
        if o != a and a.know[o.id] != 2 and not o.ghost and g.t - a.seenT[o.id] < ts:
          ts = g.t - a.seenT[o.id]; tgt = _seenNode(F, a, o)
      if tgt < 0 or tgt == me or g.rng.next() < 0.3:
        ai.wander = 0.0; wander(g, a, me, 6)
      else: planTo(g, a, me, tgt)
    return
  ai.mode = "chase"; ai.face = prey.id; ai.idleT = 0.0
  var d := dist2(a, prey)
  var seeing: bool = g.vis[a.id * N + prey.id] != 0
  var pn := _seenNode(F, a, prey)
  var pd := dmd[pn] if pn >= 0 else INF
  var guarded := holds(prey, "stake") != null and facing(prey, a, 75) and seeing
  if (guarded or a.ward == prey) and seeing:
    if guarded and a.powers.snatch and a.grace <= 0 and d < 1.5 and absf(prey.y - a.y) < 1.7:
      if a.windup <= 0:
        a.windup = g.skill.react; a.windTarget = prey.id; a.windSnatch = true; a.reachT = g.skill.react + 0.15
      ai.hold = true; return
    if a.powers.mes and g.t > ai.mesCd and startMes(g, a, prey):
      ai.hold = true; return
    if d < 4.5 and guarded:
      fleeFrom(g, a, me, [nodeOf(F, prey.x, prey.z, prey.y)], [0.0]); ai.mode = "evade"
    else: ai.hold = true
    return
  # Bat: prey is close as the crow flies but a long way round
  if a.powers.bat and seeing and a.grace <= 0 and d > 2.5 and d < 9 and pd > d / CELL * 2.2 + 5:
    var yaw := atan2(prey.x - a.x, prey.z - a.z)
    var L = batLanding(g, a, yaw)
    if L != null and hyp(L.x - prey.x, L.z - prey.z) < 2.4 and startBat(g, a, yaw): return
  if is_finite(pd) and pn >= 0:
    var path := _path(dm.prev, me, pn)
    ai.wps = waypoints(F, me, path) if path.size() else null
    ai.wi = 0; ai.strandT = 0.0
  else:
    ai.wps = null; ai.strandT += 0.37
    if ai.strandT > 3 and a.grace <= 0 and crossGround(g, a, me, a.seenX[prey.id], a.seenZ[prey.id]):
      ai.strandT = 0.0; return
  ai.close = seeing and d < 9 and prey.running            # keep up with someone who runs; otherwise save it
  if seeing and d < 2.4 and absf(reachY(prey) - a.y) < (0.95 if prey.cling != null else 0.6): ai.direct = prey.id
  if seeing and d < REACH + 0.1 and absf(reachY(prey) - a.y) < 1.3 and a.windup <= 0 and a.grace <= 0 and g.phase == "play":
    a.windup = g.skill.react; a.windTarget = prey.id; a.reachT = g.skill.react + 0.15

static func stepBot(g: Dictionary, a: Agent, dt: float) -> void:
  var F: Dictionary = g.F
  var ai: Dictionary = a.ai
  if a.bat != null:
    glide(a, dt); return
  if a.climb != null:
    if a.stun > 0: a.climb = null
    else:
      advanceClimb(a, dt); a.moving = true; return
  if a.ghost:
    # drift after whoever made you a ghost
    var hd: Agent = g.agents[a.haunt if a.haunt >= 0 else 0]
    var dx := hd.x - a.x
    var dz := hd.z - a.z
    var d := hyp(dx, dz)
    if d == 0: d = 1.0
    if d > 1.8:
      a.x += dx / d * 2.6 * dt; a.z += dz / d * 2.6 * dt
    a.y += (surfH(F, a.x, a.z) - a.y) * minf(1.0, dt * 4)
    a.yaw = atan2(dx, dz); a.grounded = true; a.onWood = F.sWood; a.moving = d > 1.8
    return
  if a.stun > 0:
    a.moving = false; moveAgent(F, a, 0.0, 0.0, dt, false); return

  # strikes that were wound up a moment ago
  if a.windup > 0:
    a.windup -= dt
    if a.windup <= 0:
      var o: Agent = g.agents[a.windTarget] if (a.windTarget >= 0 and a.windTarget < g.N) else null
      if o != null and absf(o.y - a.y) < 1.4:
        if a.role == "vampire" and a.windSnatch:
          if dist2(a, o) < 1.7: tryTag(g, a, o, true)
        elif a.role == "vampire" and dist2(a, o) < REACH + 0.25: tryTag(g, a, o, false)
        elif a.role == "human" and dist2(a, o) < 1.6:
          # a bot always offers the handshake first, so it never makes a ghost by mistake
          if o.role == "human":
            a.know[o.id] = 1; o.know[a.id] = 1; ev(g, "hshake", { a = a.id, b = o.id, ok = true })
          elif g.rng.next() < g.skill.stake: tryStake(g, a, o, a.x, a.z)
      a.windSnatch = false

  # off the wood: get back on
  if a.grounded and not a.onWood:
    if ai.mode != "remount" or ai.entry == null:
      if ai.mode != "cross" or ai.entry == null: ai.entry = nearestEntry(g, a, 0)
      ai.mode = "remount"; ai.stage = 0; ai.stuckT = 0.0
    var e = ai.entry
    if e == null:
      moveAgent(F, a, 0.0, 0.0, dt, false); return
    var tx: float = e.wx if ai.stage else e.gx
    var tz: float = e.wz if ai.stage else e.gz
    var dx := tx - a.x
    var dz := tz - a.z
    var d := hyp(dx, dz)
    if d == 0: d = 1.0
    if d < 0.3 and not ai.stage: ai.stage = 1
    var px := a.x
    var pz := a.z
    a.yaw = atan2(dx, dz); a.moving = true
    moveAgent(F, a, dx / d * a.speed, dz / d * a.speed, dt, false)
    if hyp(a.x - px, a.z - pz) < a.speed * dt * 0.3:
      ai.stuckT += dt
      if ai.stuckT > 0.8:
        ai.entry = nearestEntry(g, a, 5); ai.stage = 0; ai.stuckT = 0.0
    return
  if ai.mode == "remount":
    ai.mode = "idle"; ai.wps = null; ai.think = 0.0

  ai.think -= dt
  if ai.think <= 0 and (a.grounded or a.onBars):
    ai.think = 0.3 + g.rng.next() * 0.15
    var me := nodeOf(F, a.x, a.z, a.y)
    var tw = g.tower
    if tw != null and g.phase == "place" and (a == tw.a or a == tw.b):
      var first: bool = a == tw.a
      var other: Agent = tw.b if first else tw.a
      var sx: float = tw.ax if first else tw.bx
      var sz: float = tw.az if first else tw.bz
      ai.mode = "tower"; ai.direct = -1; ai.face = -1; ai.hold = false
      if tw.said < 2:                  # still shouting across the field
        ai.hold = true; ai.face = other.id
      elif hyp(a.x - sx, a.z - sz) < 0.12:
        ai.hold = true; ai.face = other.id; ai.wps = null
      elif me == (tw.na if first else tw.nb):
        ai.wps = [_wp(sx, sz, false)]; ai.wi = 0
      else: planTo(g, a, me, tw.na if first else tw.nb)
    elif ai.mode == "cross" and g.t < ai.crossUntil and ai.wps != null and ai.wi < ai.wps.size(): pass   # on the way down
    elif me >= 0:
      if a.role == "human": thinkHuman(g, a, me)
      else: thinkVampire(g, a, me)

  var wx := 0.0
  var wz := 0.0
  var jump := false
  # run for it when chasing someone close or getting away; otherwise save your breath
  var urgent: bool = g.phase == "play" and (ai.mode == "flee" or ai.mode == "evade" or ai.mode == "hunt" or ai.mode == "fetch" or ((ai.mode == "chase" or ai.direct >= 0) and ai.close))
  if a.winded or a.stam < 0.08: ai.runOK = false
  elif a.stam > 0.45: ai.runOK = true
  var running: bool = urgent and ai.runOK and canRun(a)
  var sp: float = a.speed * g.skill.speed * (1.04 if a.role == "vampire" else 1.0) * (0.5 if (ai.mode == "guard" or ai.mode == "hide") else (0.7 if ai.mode == "patrol" else 1.0)) * (RUN if running else 1.0)
  var wp = ai.wps[ai.wi] if (ai.wps != null and ai.wi < ai.wps.size()) else null
  if ai.direct >= 0:
    var o: Agent = g.agents[ai.direct]
    var dx := o.x - a.x
    var dz := o.z - a.z
    var d := hyp(dx, dz)
    if d == 0: d = 1.0
    if d > 0.7:
      wx = dx / d * sp; wz = dz / d * sp
    wp = null
  elif wp != null and not ai.hold:
    var dx: float = wp.x - a.x
    var dz: float = wp.z - a.z
    var d := hyp(dx, dz)
    if wp.hatch and d < 0.3 and a.grounded and absf(a.y - wp.toY) > 0.15:          # down, or up, the ladder
      var hc := cellAt(F, wp.x, wp.z)
      var to := -1
      if hc >= 0 and F.fl[hc] != null:
        for i in F.fl[hc].size():
          if absf(F.fl[hc][i] - wp.toY) < 0.02:
            to = i; break
      a.climb = _climb(true, true, [[a.x, a.y, a.z, 0.0], [wp.x, wp.toY, wp.z, 0.75]])
      a.climb.layer = to
      a.climb.room = (F.ct[hc][to] - CEIL - wp.toY) if to >= 0 else 1e9
      a.grounded = false; a.onWood = false; a.vy = 0.0
      a.post = postureFor(F.ct[hc][to] - CEIL - wp.toY) if to >= 0 else 0
      return
    if d < (0.1 if ai.mode == "tower" else 0.22) and (a.grounded or a.onBars):
      ai.wi += 1
      wp = ai.wps[ai.wi] if ai.wi < ai.wps.size() else null
      if wp != null:
        dx = wp.x - a.x; dz = wp.z - a.z; d = hyp(dx, dz)
    if wp != null and d > 0.01:
      wx = dx / d * sp; wz = dz / d * sp
      if wp.jump:
        var run := maxf(sp, 3.25)
        wx = dx / d * run; wz = dz / d * run
        if a.grounded and g.t > ai.noJump:
          surfH(F, a.x + dx / d * 0.34, a.z + dz / d * 0.34)
          if not F.sWood:
            if g.rng.next() <= g.skill.jump: jump = true
            else: ai.noJump = g.t + 1.5   # now and then someone misjudges it
  # never walk off the wood on purpose
  if a.grounded and (wx != 0 or wz != 0) and not (wp != null and (wp.jump or wp.off or wp.bars)):
    var m := hyp(wx, wz)
    var h := surfH(F, a.x + wx / m * 0.42, a.z + wz / m * 0.42, a.y)
    if not F.sWood or h < a.y - 1.6:
      wx = 0.0; wz = 0.0
  # get as low as the roof here, and just ahead, demands
  var room: float = a.room if a.layer >= 0 else 1e9
  if (wx != 0 or wz != 0) and (a.layer >= 0 or (wp != null and wp.under)):
    var m := hyp(wx, wz)
    var h := surfH(F, a.x + wx / m * 0.5, a.z + wz / m * 0.5, a.y)
    if F.sLayer >= 0: room = minf(room, F.sCeil - h)
  a.post = postureFor(room)
  # the cross holds vampires off
  if a.role == "vampire" and a.ward != null and a.flee <= 0:
    var dx: float = a.ward.x - a.x
    var dz: float = a.ward.z - a.z
    if wx * dx + wz * dz > 0.35 * hyp(wx, wz) * hyp(dx, dz):
      wx = 0.0; wz = 0.0; ai.wardT += dt
  a.moving = hyp(wx, wz) > 0.4
  a.sneak = a.moving and not running and hyp(wx, wz) < SNEAK_MAX
  if a.onBars: a.stam = maxf(0.05, a.stam - HANG_DRAIN * dt)   # costs them breath too, though they are spared the fall
  else: breathe(a, dt, running and a.moving, a.moving or not a.grounded)
  var want := a.yaw
  if ai.face >= 0:
    var o: Agent = g.agents[ai.face]
    want = atan2(o.x - a.x, o.z - a.z)
  elif a.moving: want = atan2(wx, wz)
  a.yaw += clampf(angDiff(want, a.yaw), -9 * dt, 9 * dt)
  var px := a.x
  var pz := a.z
  moveAgent(F, a, wx, wz, dt, jump)
  # stuck against something: think again
  if a.moving and (a.grounded or a.onBars):
    if hyp(a.x - px, a.z - pz) < sp * dt * 0.25 * POST_SPEED[a.post] * (0.5 if a.onBars else 1.0):
      ai.stuckT += dt
      if ai.stuckT > 0.7:
        ai.stuckT = 0.0; ai.wps = null; ai.direct = -1; ai.think = 0.0; ai.stuckN += 1
    else: ai.stuckT = 0.0
  # humans pick up what they are standing next to
  if a.role == "human" and not a.held.size() and g.phase == "play":
    for w: Weapon in g.weapons:
      if w.holder == null and w.fly == null and a.tossLock.get(w.id, 0.0) <= g.t and hyp(w.x - a.x, w.z - a.z) < 0.9 and absf(w.y - a.y) < 1.2:
        pickup(g, a, w); break

## The closest place to get back onto wood from the ground at (x, z): where to stand on the mulch
## (gx, gz) and where you end up on the wood (wx, wz). null on a field with no way up.
static func nearestWood(F: Dictionary, x: float, z: float):
  var best = null
  var bd := 1e9
  for e in F.entries:
    var d: float = (e.gx - x) * (e.gx - x) + (e.gz - z) * (e.gz - z)
    if d < bd:
      bd = d; best = e
  return best

static func nearestEntry(g: Dictionary, a: Agent, spread: int, tx = null, tz = null):
  var F: Dictionary = g.F
  var es: Array = F.entries.filter(func(e): return F.nodes[e.node].open)
  if not es.size(): es = F.entries
  if not es.size(): return null
  # sorted by distance, keeping the original order between equals (as the web game's sort does)
  var sorted := []
  for e in es:
    var d: float = (hyp(e.gx - tx, e.gz - tz) * 1.5 + hyp(e.gx - a.x, e.gz - a.z) * 0.3) if tx != null else hyp(e.gx - a.x, e.gz - a.z)
    var i := sorted.size()
    while i > 0 and sorted[i - 1][0] > d: i -= 1
    sorted.insert(i, [d, e])
  return sorted[mini(sorted.size() - 1, int(g.rng.next() * spread) if spread else 0)][1]

## No way to walk there: climb down, take the ten-second count, and go over the ground.
static func crossGround(g: Dictionary, a: Agent, me: int, tx: float, tz: float) -> bool:
  var F: Dictionary = g.F
  var ai: Dictionary = a.ai
  var target = nearestEntry(g, a, 0, tx, tz)
  if target == null: return false
  var dm := dijkstra(F, [me], null, true)
  var dmd: PackedFloat64Array = dm.dist
  var exit = null
  var bs := 1e9
  for e in F.entries:
    if not is_finite(dmd[e.node]): continue
    var sc: float = dmd[e.node] + hyp(e.gx - target.gx, e.gz - target.gz) / CELL
    if sc < bs:
      bs = sc; exit = e
  if exit == null: return false
  ai.wps = waypoints(F, me, _path(dm.prev, me, exit.node))
  ai.wps.append(_wp(exit.wx, exit.wz, false))
  var last := _wp(exit.gx, exit.gz, false)
  last.off = true
  ai.wps.append(last)
  ai.wi = 0; ai.mode = "cross"; ai.entry = target; ai.crossUntil = g.t + 25
  return true

## Let a bot call a count when it thinks everyone is on its side. Call it at a slow tick.
static func botCounts(g: Dictionary) -> void:
  if g.phase != "play" or g.count != null or g.t - g.lastCount < 45 or g.t < 60: return
  for a: Agent in g.agents:
    if a.isPlayer or a.ghost or a.stun > 0: continue
    var other := 1 if a.role == "vampire" else 2
    var quiet := true
    for o: Agent in g.agents:
      if o != a and not o.ghost and (a.know[o.id] == other or a.know[o.id] == 0) and g.t - a.seenT[o.id] < 40:
        quiet = false; break
    if quiet and g.rng.next() < 0.25:
      startCount(g, a); return
