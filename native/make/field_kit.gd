class_name FieldKit
extends RefCounted
## Making fields: writing share codes, placing pieces, the checks the designer shows, and the random
## generator. A port of the parts of site/fields.js and site/sim.js that sim.gd did not need, in the
## same order as there, so that a seed or a code gives the same field in both. test/fields-parity.mjs
## checks that it does.

const T := Sim.T

## dir: 0 = no rotation, 2 = two orientations (axis), 4 = four (arrow)
const PIECES := [
	{ t = Sim.T.DECK, name = "Deck", dir = 0, tip = "Flat platform. One level up or down is a step anyone can take." },
	{ t = Sim.T.RAMP, name = "Ramp / net", dir = 4, tip = "Climbs toward the arrow. Gentle rises get cleats. Steep ones are netting, a preacher trap on a slope, and slow going." },
	{ t = Sim.T.SLIDE, name = "Slide", dir = 4, tip = "One way, down the arrow. End it on wood or riders land in the mulch." },
	{ t = Sim.T.BRIDGE, name = "Wobbly bridge", dir = 2, tip = "Rope rails on both sides and slower footing." },
	{ t = Sim.T.TUNNEL, name = "Tunnel", dir = 2, tip = "Walled crawl-through. Nobody outside can see in." },
	{ t = Sim.T.TOWER, name = "Tower", dir = 0, tip = "Roofed lookout with a spire." },
	{ t = Sim.T.TURRET, name = "Castle turret", dir = 0, tip = "Battlements all round, open only where a walkway meets it." },
	{ t = Sim.T.BEAM, name = "Balance beam", dir = 2, tip = "Narrow. Step off the side and you are on the ground." },
	{ t = Sim.T.STUMPS, name = "Stump walk", dir = 2, tip = "Log rounds in a row, a little wider than a beam." },
	{ t = Sim.T.WALL, name = "Hut", dir = 0, tip = "Solid block. Stops movement and sight." },
	{ t = Sim.T.SWING, name = "Tire swing", dir = 2, tip = "An obstacle on the mulch. The tire is a perch you can jump to and from, and the frame can be climbed by hand." },
	{ t = Sim.T.BARS, name = "Monkey bars", dir = 2, tip = "Nothing underfoot. You cross hanging by your hands, slowly, between decks of the same level." },
	{ t = Sim.T.NET, name = "Preacher trap", dir = 0, tip = "A floor of netting. It holds you up and slows everyone who crosses it to a wade." },
]

static func piece_of(t: int) -> Dictionary:
	for p in PIECES:
		if p.t == t: return p
	return {}

static func cloneField(f: Dictionary) -> Dictionary:
	return { name = f.name, w = f.w, h = f.h, t = f.t.duplicate(), l = f.l.duplicate(), r = f.r.duplicate(), u = f.u.duplicate() }

static func setCell(f: Dictionary, x: int, z: int, t: int, l: int = 1, r: int = 0) -> void:
	if x < 0 or z < 0 or x >= f.w or z >= f.h: return
	var c: int = z * f.w + x
	f.t[c] = t
	f.l[c] = clampi(l, 1, Sim.MAXL) if t else 0
	f.r[c] = (r & 3) if t else 0
	if not Sim.canHaveCatacomb(t, f.l[c]): f.u[c] = 0                  # whatever was under it goes with it
	elif f.l[c] < 4: f.u[c] &= ~Sim.U_UPPER
	if not (f.u[c] & 3): f.u[c] = 0

# ---- share codes ----

static func _d2(v: int) -> String:
	return String.num_int64(v, 36).lpad(2, "0")

static func encodeField(f: Dictionary) -> String:
	var out := PackedStringArray()
	var run := 0
	var n: int = f.t.size()
	for c in n + 1:
		if c < n and not f.t[c]:
			run += 1; continue
		while run > 0:
			var k := mini(run, 1295)
			out.append("_" + _d2(k)); run -= k
		if c == n: break
		if f.u[c]: out.append("!" + str(f.u[c] & 7))
		out.append(_d2(f.t[c] + 16 * (f.l[c] + 8 * f.r[c])))
	return "VT2~%s~%dx%d~%s" % [clean_name(f.name), f.w, f.h, "".join(out)]

static func clean_name(s: String) -> String:
	return s.replace("~", " ").replace("\n", " ").replace("\r", " ").left(40)

# ---- the checks the designer shows before a field is played ----

## What site/sim.js keeps in F.stats, worked out from the compiled field.
static func stats(F: Dictionary) -> Dictionary:
	var s := { wood = 0, groups = 0, mainSize = 0, mainFrac = 0.0, crypt = 0, sealed = 0, spawn = 0, pockets = 0, entries = F.entries.size(), deadSlides = 0, groundSlides = 0 }
	var comps := {}
	for a in F.nodes:
		if not a.under and F.slide[a.c] and F.hF[a.c] < 0.2: s.groundSlides += 1
		if a.dead:
			s.deadSlides += 1; continue
		if a.under:
			s.crypt += 1
			if not a.open or a.comp != F.mainComp: s.sealed += 1
			continue
		s.wood += 1
		comps[a.comp] = true
		if a.comp == F.mainComp:
			s.mainSize += 1
			if not a.open: s.pockets += 1
		if a.flat and a.open: s.spawn += 1
	s.groups = comps.size()
	if s.wood: s.mainFrac = float(s.mainSize) / s.wood
	return s

static func problems(s: Dictionary, players: int) -> Array:
	var out := []
	if s.spawn < players: out.append({ fatal = true, text = "Only %d flat deck cells are joined up. %d players need at least %d; aim for 40 or more." % [s.spawn, players, players] })
	elif s.wood < 40: out.append({ fatal = false, text = "Just %d cells of wood. Games on small fields end fast." % s.wood })
	if not s.entries: out.append({ fatal = true, text = "Nothing is low enough to climb back onto from the ground. Add a deck at level 1 or 2, or a ramp down to the mulch." })
	if s.groups > 1 and s.wood - s.mainSize > 0: out.append({ fatal = false, text = "%d cells in %d separate group%s can only be reached over the ground. Fine for Bat, lonely otherwise." % [s.wood - s.mainSize, s.groups - 1, "s" if s.groups > 2 else ""] })
	if s.pockets: out.append({ fatal = false, text = "%d cell%s a one-way pocket: easy to drop into, no way out but over the ground." % [s.pockets, "s are" if s.pockets > 1 else " is"] })
	if s.sealed: out.append({ fatal = false, text = "%d catacomb cell%s no way in. Put a hatch above, or a low deck or ramp foot beside %s." % [s.sealed, "s have" if s.sealed > 1 else " has", "them" if s.sealed > 1 else "it"] })
	if s.groundSlides: out.append({ fatal = false, text = "%d slide%s in the mulch. Riders are stunned at the bottom." % [s.groundSlides, "s end" if s.groundSlides > 1 else " ends"] })
	return out

# ---- the random "community build" generator ----

static func _fill(f: Dictionary, t: int, x0: int, z0: int, x1: int, z1: int, l: int) -> void:
	for z in range(z0, z1 + 1):
		for x in range(x0, x1 + 1): setCell(f, x, z, t, l, 0)

static func _in_hub(hubs: Array, x: int, z: int) -> bool:
	for h in hubs:
		if absi(h.x - x) <= h.s and absi(h.z - z) <= h.s: return true
	return false

static func _find(par: Array, i: int) -> int:
	while par[i] != i: i = par[i]
	return i

static func generateField(seed_: int) -> Dictionary:
	var R := Sim.Rng.new(seed_)
	var f := Sim.blankField("Community build %d" % (seed_ % 1000))
	var W: int = f.w
	var hubs := []
	# a loose five-by-five lattice of platforms that fills the lot, with a few left out
	var at := [2, 6, 11, 15, 19]
	var grid := []
	for j in 5:
		for i in 5:
			if R.next() < 0.14:
				grid.append(-1); continue
			var big := R.next() < 0.72
			var jit := 0 if big else int(R.next() * 3) - 1
			grid.append(hubs.size())
			var h := { big = big, s = 1 if big else 0, i = i, j = j }
			h.x = at[i] + (jit if R.next() < 0.5 else 0)
			h.z = at[j] + (0 if R.next() < 0.5 else jit)
			h.l = 1 + int(R.next() * 5)
			h.net = R.next() < 0.1
			hubs.append(h)
	var nets := 0
	for h in hubs:
		var s: int = h.s
		if h.net and h.big:
			if nets >= 2: h.net = false
			nets += 1
		if h.net and h.big:                                              # a preacher trap
			h.l = mini(h.l, 3); _fill(f, T.NET, h.x - s, h.z - s, h.x + s, h.z + s, h.l); continue
		_fill(f, T.DECK, h.x - s, h.z - s, h.x + s, h.z + s, h.l)
		var pick := R.next()
		if pick < 0.4: setCell(f, h.x, h.z, T.TOWER, mini(Sim.MAXL, h.l + 1))
		elif pick < 0.6: setCell(f, h.x, h.z, T.TURRET, mini(Sim.MAXL, h.l + 1))
	# join neighbours on the lattice: a spanning tree first, then about half of what is left, for loops
	var cand := []
	for j in 5:
		for i in 5:
			var a: int = grid[j * 5 + i]
			if a < 0: continue
			for q in [[1, 0], [0, 1], [2, 0], [0, 2]]:
				var ii: int = i + q[0]
				var jj: int = j + q[1]
				if ii > 4 or jj > 4: continue
				var o: int = grid[jj * 5 + ii]
				if o < 0: continue
				if (q[0] == 2 and grid[j * 5 + i + 1] >= 0) or (q[1] == 2 and grid[(j + 1) * 5 + i] >= 0): continue   # only across a hole
				cand.append({ i = a, j = o, w = R.next() + (q[0] + q[1] - 1) * 2, n = cand.size(), used = false, extra = false })
	cand.sort_custom(func(p, q): return p.w < q.w if p.w != q.w else p.n < q.n)
	var par := range(hubs.size())
	var links := []
	for e in cand:
		var a := _find(par, e.i)
		var o := _find(par, e.j)
		if a != o:
			par[a] = o; links.append(e); e.used = true
	for e in cand:
		if not e.used and R.next() < 0.5:
			e.extra = true; links.append(e)
	var kinds := [T.DECK, T.DECK, T.DECK, T.BRIDGE, T.BRIDGE, T.TUNNEL, T.BEAM, T.STUMPS, T.BARS, T.NET]
	for e in links:
		var A: Dictionary = hubs[e.i]
		var B: Dictionary = hubs[e.j]
		var x_first := R.next() < 0.5
		var x: int = A.x
		var z: int = A.z
		var span := []
		for leg in 2:
			if (leg == 0) == x_first:
				while x != B.x:
					x += signi(B.x - x)
					if not _in_hub(hubs, x, z): span.append([x, z, 1])
			else:
				while z != B.z:
					z += signi(B.z - z)
					if not _in_hub(hubs, x, z): span.append([x, z, 0])
		if span.is_empty(): continue
		var kind: int = kinds[int(R.next() * kinds.size())]
		var cl := mini(A.l, B.l)
		var straight := true
		var clear := true
		for c in span:
			if c[2] != span[0][2]: straight = false
			if f.t[c[1] * W + c[0]]: clear = false
		if kind == T.BARS and (A.l != B.l or not straight or not clear): kind = T.DECK      # bars want level ends and a clear run
		if kind == T.BEAM or kind == T.STUMPS: cl = mini(cl, 2)
		# now and then the extra way across is a one-cell gap with a swing set planted in it: jump it, or climb over
		if e.extra and span.size() == 1 and A.l == B.l and A.l <= 3 and not (A.net and A.big) and not (B.net and B.big) and not f.t[span[0][1] * W + span[0][0]] and R.next() < 0.6:
			setCell(f, span[0][0], span[0][1], T.SWING, 1, span[0][2] ^ 1); continue
		for k in span.size():
			var cx: int = span[k][0]
			var cz: int = span[k][1]
			var ax: int = span[k][2]
			if f.t[cz * W + cx]: continue                                     # keep whatever is already built there
			var corner: bool = (k > 0 and span[k - 1][2] != ax) or (k + 1 < span.size() and span[k + 1][2] != ax)
			setCell(f, cx, cz, T.DECK if corner else kind, cl, ax)
			if (corner or kind == T.DECK) and cl >= 2 and R.next() < 0.7: Sim.setUnder(f, cx, cz, Sim.U_LOWER)   # a crawl under the walkway
		# where a span meets a much higher platform, the last cell becomes a ramp or net
		for end in [[span[0], A], [span[-1], B]]:
			var hub: Dictionary = end[1]
			if hub.l - cl < 2: continue
			var cx: int = end[0][0]
			var cz: int = end[0][1]
			for d in 4:
				var nx: int = cx + Sim.DX[d]
				var nz: int = cz + Sim.DZ[d]
				if _in_hub(hubs, nx, nz) and absi(hub.x - nx) <= 1 and absi(hub.z - nz) <= 1:
					setCell(f, cx, cz, T.RAMP, hub.l, d); break
	# catacombs under the taller platforms, each with a hatch; two storeys under the tallest
	for h in hubs:
		if h.l < 2 or (h.net and h.big) or R.next() < 0.25: continue
		var s: int = h.s
		var bits := Sim.U_LOWER
		if h.l >= 4 and R.next() < 0.7: bits |= Sim.U_UPPER
		for zz in range(h.z - s, h.z + s + 1):
			for xx in range(h.x - s, h.x + s + 1):
				if xx < W and zz < f.h: Sim.setUnder(f, xx, zz, f.u[zz * W + xx] | bits)
		Sim.setUnder(f, h.x, h.z, f.u[h.z * W + h.x] | Sim.U_HATCH)
	# a slide off a tall platform, wherever one can land on lower wood that is already there
	var slides := 0
	var tallest := []
	for l in range(5, 0, -1):                                               # tallest first, otherwise in the order they were made
		for h in hubs:
			if h.l == l: tallest.append(h)
	for h in tallest:
		if h.l < 3 or slides >= 4: continue
		var s: int = h.s
		var done := false
		for d in 4:
			for off in range(-s, s + 1):
				if done: break
				var sx: int = h.x + Sim.DX[d] * (s + 1) + (0 if Sim.DX[d] else off)
				var sz: int = h.z + Sim.DZ[d] * (s + 1) + (0 if Sim.DZ[d] else off)
				var lx: int = sx + Sim.DX[d]
				var lz: int = sz + Sim.DZ[d]
				if sx < 0 or sz < 0 or sx >= W or sz >= f.h or lx < 0 or lz < 0 or lx >= W or lz >= f.h: continue
				var lc := lz * W + lx
				if not f.t[sz * W + sx] and f.t[lc] in [T.DECK, T.TOWER, T.TURRET] and f.l[lc] <= h.l - 2:
					setCell(f, sx, sz, T.SLIDE, h.l, d); slides += 1; done = true
	var placed := 0
	for k in 60:
		if placed >= 2: break
		var x := 1 + int(R.next() * 20)
		var z := 1 + int(R.next() * 20)
		var clear := true
		for dz in range(-1, 2):
			for dx in range(-1, 2):
				if f.t[(z + dz) * W + x + dx]: clear = false
		if clear:
			setCell(f, x, z, T.SWING, 1, int(R.next() * 2)); placed += 1
	return f

static func generatePlayable(seed_: int) -> Dictionary:
	for k in 60:
		var f := generateField(seed_ + k * 7919)
		var F := Sim.compileField(f)
		var s := stats(F)
		if s.sealed:                                                       # a crawl nobody can get into is no use: fill it in
			for nd in F.nodes:
				if nd.under and (not nd.open or nd.comp != F.mainComp): f.u[nd.c] &= ~Sim.U_LOWER if (nd.k == 0 and (f.u[nd.c] & Sim.U_LOWER)) else ~Sim.U_UPPER
			for c in f.u.size():
				if not (f.u[c] & 3): f.u[c] = 0
			s = stats(Sim.compileField(f))
		if s.mainFrac >= 0.97 and s.wood >= 190 and s.spawn >= 120 and s.entries >= 3 and not s.pockets and not s.sealed: return f
	return generateField(seed_)
