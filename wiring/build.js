// Builds the v4.6 keyboard: runs Ergogen on config.yaml + footprints/, writes everything it
// makes, builds the right half's cases from a mirrored run, and draws the handwiring guide.
// The RP2040-Zero (USB to the computer) sits in a pod off the inner column's top key, its port
// out of the top wall. The USB-C breakout (the link between the halves) sits under the right-most
// thumb key, its port out through the wall at the board's edge there (no pod, just an opening).
//   output/outlines, output/cases       everything Ergogen makes (left half)
//   output/cases/*_right.jscad          the same cases from a mirrored run (right half)
//   output/wiring/wiring_<half>.svg     wiring guide, seen from below (as you wire it)
//   output/wiring/report_<half>.md      pin map, assembly steps, wire lengths
//
// The build is handwired, as in the Scotto44: there is no PCB. Each switch's diode and the
// row and column wires (18 AWG solid copper) are soldered straight onto its pins.
//
// CLI:    node wiring/build.js        (same as `npm run build`)
// Module: require('./wiring/build').build() -> Promise<{ code, clashes, log }>
//   code 1 if Ergogen or the guide step fails (clashes is always 0; kept for the viewer).

const fs = require('fs')
const path = require('path')
const G = require('./geom')
const Inlay = require('../art/inlay')

const ROOT = path.resolve(__dirname, '..')
const OUT = path.join(ROOT, 'output')
const EG = fs.realpathSync(path.join(ROOT, 'node_modules', 'ergogen', 'src'))
const egRequire = require('module').createRequire(path.join(EG, 'cli.js'))
const makerjs = egRequire('makerjs')
const ergogen = require(path.join(EG, 'ergogen.js'))
const io = require(path.join(EG, 'io.js'))
const anchor = require(path.join(EG, 'anchor.js')).parse

// ---------- switch, diode and wiring geometry (key frame, seen from the front, mm) ----------
const PIN_COL = [-4.4, -4.7]     // Gateron LP KS-33 pin wired to the column
const PIN_DIO = [2.6, -5.75]     // the other pin: the diode's anode leg
const DIODE_X = 7.2             // 1N4148 body runs up beside the switch, in the gap to the next key
const ANODE = [DIODE_X, -5.75]   // anode leg bends over to PIN_DIO
const CATHODE = [DIODE_X, 4.41]  // cathode leg meets the row wire here
const MCU_LEG = 15               // extra wire to reach the MCU from a net's end, beyond the straight line

// Pin map (both halves wire the same, so one firmware matrix serves both)
const PINS = { C0: 'GP29', C1: 'GP28', C2: 'GP27', C3: 'GP13', C4: 'GP12', C5: 'GP10', R0: 'GP26', R1: 'GP15', R2: 'GP14', R3: 'GP11' }

// ---------- Ergogen ----------
const listJs = (dir, base = '') => fs.readdirSync(dir, { withFileTypes: true }).flatMap(e =>
  e.isDirectory() ? listJs(path.join(dir, e.name), base + e.name + '/') : e.name.endsWith('.js') ? [base + e.name] : [])

const injectFootprints = () => {
  const dir = path.join(ROOT, 'footprints')
  if (!fs.existsSync(dir)) return
  for (const rel of listJs(dir)) {
    const name = rel.replace(/\.js$/, '')
    const text = fs.readFileSync(path.join(dir, rel), 'utf8')
    const mod = new Function('require', 'const module = {};\n\n' + text + '\n\nreturn module.exports;')(io.fake_require(name))
    ergogen.inject('footprint', name, mod)
  }
}

const writeErgogenOutputs = results => {
  fs.rmSync(OUT, { recursive: true, force: true })
  const put = (rel, data) => {
    const abs = path.join(OUT, rel)
    fs.mkdirSync(path.dirname(abs), { recursive: true })
    fs.writeFileSync(abs, data)
  }
  for (const [name, o] of Object.entries(results.outlines)) if (!name.startsWith('_')) put(`outlines/${name}.dxf`, o.dxf)
  writeCases(results.cases, '', put)
  return put
}
// The standoffs' radius at the top of the floor: standoff_r under the plate, widening
// downwards at standoff_flare degrees a side
const standoffBase = U => U.standoff_r + (U.plate_z - U.case_floor) * Math.tan(U.standoff_flare * Math.PI / 180)

// The case's standoffs and their heat-set insert holes. Each standoff is a cone from
// standoffBase on the floor up to standoff_r under the plate. Each hole is insert_r at the
// standoff's top, narrowing at insert_taper degrees a side down to insert_r_min, then
// straight down to the top of the floor. A standoff is trimmed where it would reach into a
// module's pocket (`pockets`, outlines), so the module still lies flat on the floor.
// The lip round the inside of the case wall that the plate's edge rests on: its top at the
// plate's underside (plate_z), lip_w wide there, and its underside sloping at 45 degrees back
// to the wall, so it prints without supports. `inner` is the wall's inside outline (points);
// the lip is a closed mesh of triangles, its outer face 0.2 mm inside the wall so it joins it.
// The USB openings (`notches`, outlines) are cut back out of it. Returns JSCAD source.
const lipSource = (inner, notches, U) => {
  // (its top 0.01 mm under the standoffs' tops: faces exactly level with theirs upset the CSG
  // union, which then leaves holes)
  const w = U.lip_w, z1 = U.plate_z - 0.01, z0 = z1 - w - 0.2
  const P = Inlay.inset(inner, -0.2), Q = Inlay.inset(inner, w)   // the same corners, in the same order
  const tris = []
  const V = (p, z) => [p[0], p[1], z]
  for (let i = 0; i < P.length; i++) {
    const j = (i + 1) % P.length
    const a = V(P[i], z0), b = V(P[j], z0), c = V(P[j], z1), d = V(P[i], z1), e = V(Q[j], z1), g = V(Q[i], z1)
    tris.push([a, b, c], [a, c, d])          // the outer face, in the wall
    tris.push([d, c, e], [d, e, g])          // the top, under the plate
    tris.push([g, e, b], [g, b, a])          // the 45 degree underside
  }
  // each opening's cut is the opening's rectangle, run on inward (toward the case's inside, whichever
  // way the opening faces) past the lip's width, so no strip of lip is left across it, and stays the
  // opening's width
  const inside = (p, poly) => { let r = false; for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) { const a = poly[j], b = poly[i]; if ((a[1] > p[1]) !== (b[1] > p[1]) && p[0] < (b[0] - a[0]) * (p[1] - a[1]) / (b[1] - a[1]) + a[0]) r = !r } return r }
  const cut = notches.map(n => {
    const c = [n.reduce((s, p) => s + p[0], 0) / n.length, n.reduce((s, p) => s + p[1], 0) / n.length]
    // the opening's long axis: its longest edge's direction
    let u = null, best = 0
    for (let i = 0; i < n.length; i++) { const q = n[(i + 1) % n.length], dx = q[0] - n[i][0], dy = q[1] - n[i][1], l = Math.hypot(dx, dy); if (l > best) { best = l; u = [dx / l, dy / l] } }
    const v = [-u[1], u[0]]
    const t = n.map(p => (p[0] - c[0]) * u[0] + (p[1] - c[1]) * u[1]), s = n.map(p => (p[0] - c[0]) * v[0] + (p[1] - c[1]) * v[1])
    let t0 = Math.min(...t), t1 = Math.max(...t)
    const s0 = Math.min(...s), s1 = Math.max(...s)
    // the end that's inside the case is the one whose far side is inside the wall's inner outline
    const probe = sg => [c[0] + sg * u[0] * ((t1 - t0) / 2 + w + 1), c[1] + sg * u[1] * ((t1 - t0) / 2 + w + 1)]
    if (inside(probe(1), inner)) t1 += w + 2; else t0 -= w + 2
    const at = (tt, ss) => [c[0] + u[0] * tt + v[0] * ss, c[1] + u[1] * tt + v[1] * ss]
    return `${Inlay.polyExpr([at(t0, s0), at(t1, s0), at(t1, s1), at(t0, s1)])}.extrude({ offset: [0, 0, ${U.case_h + 2}] }).translate([0, 0, -1])`
  })
  return `CSG.fromPolygons(${JSON.stringify(tris)}.map(p => new CSG.Polygon(p.map(v => new CSG.Vertex(new CSG.Vector3D(v[0], v[1], v[2]))))))` +
    (cut.length ? `.subtract([${cut.join(', ')}])` : '')
}

// Grip treads: round bumps of radius U.tread_r all round `outline` (the case's outer outline,
// points, a closed loop), each a vertical cylinder centred on the wall's outside face (so a
// half-round stands out of it) over the wall's full height. They're spaced evenly along the
// outline, about U.tread_pitch apart, except at the USB openings (`notches`, outlines): no bump
// comes within U.tread_margin of an opening's edge, and the bumps either side of each gap are
// spaced evenly between the gaps. At a tight inside corner, a bump that would come closer than
// 2 tread_r + 0.3 to the last one kept is left out. Returns JSCAD expressions, mirrored by `fx`.
const treadBumps = (outline, notches, U, fx, say) => {
  const n = outline.length, r = U.tread_r
  // arc length to each point, round the loop
  const at = [0]
  for (let i = 1; i <= n; i++) at.push(at[i - 1] + G.dist(outline[i - 1], outline[i % n]))
  const total = at[n]
  const pointAt = s => {
    s = ((s % total) + total) % total
    let i = 0
    while (i < n - 1 && at[i + 1] < s) i++
    const a = outline[i], b = outline[(i + 1) % n], l = at[i + 1] - at[i]
    return l > 0 ? G.add(a, G.mul(G.sub(b, a), (s - at[i]) / l)) : a
  }
  // blocked: a bump there would come within tread_margin of an opening (or inside it)
  const blocked = p => notches.some(q => { const { d, inside } = G.pointPoly(p, q); return inside || d < r + U.tread_margin })
  // the runs of the loop that are clear, found in 0.1 mm steps, starting just past an opening
  // (so no run is split where the loop starts)
  const step = 0.1, N = Math.ceil(total / step)
  let s0 = 0
  while (s0 < total && !blocked(pointAt(s0))) s0 += step
  if (s0 >= total) s0 = 0                                    // no openings: one closed run
  else while (blocked(pointAt(s0))) s0 += step
  const runs = []
  let cur = null
  for (let k = 0; k <= N; k++) {
    const s = s0 + Math.min(k * step, total), free = k < N && !blocked(pointAt(s))
    if (free && !cur) cur = { a: s }
    if (!free && cur) { cur.b = s - step; runs.push(cur); cur = null }
  }
  if (cur) { cur.b = s0 + total; runs.push(cur) }
  const pts = []
  for (const run of runs) {
    const L = run.b - run.a, closed = runs.length === 1 && L > total - 1
    if (closed) { const m = Math.round(total / U.tread_pitch); for (let k = 0; k < m; k++) pts.push(pointAt(run.a + k * total / m)); continue }
    const m = Math.max(1, Math.round(L / U.tread_pitch) + 1)
    for (let k = 0; k < m; k++) pts.push(pointAt(m > 1 ? run.a + k * L / (m - 1) : (run.a + run.b) / 2))
  }
  const kept = []
  for (const p of pts) if (!kept.some(q => G.dist(p, q) < 2 * r + 0.3)) kept.push(p)
  say(`treads: ${kept.length} bumps round the ${total.toFixed(1)} mm outline, about ${U.tread_pitch} mm apart, in ${runs.length} run${runs.length === 1 ? '' : 's'} between the USB openings${pts.length > kept.length ? ` (${pts.length - kept.length} left out at tight corners)` : ''}`)
  // each bump's foot follows the case's bottom chamfer: at height z under case_chamfer, the
  // wall's face is inset by case_chamfer - z, and so is the bump's radius (a 45 degree cone
  // from r - case_chamfer at the bottom up to r), then straight to the top
  const c = Math.min(U.case_chamfer || 0, r - 0.05)
  return kept.map(q => {
    const p = fx(q), x = p[0].toFixed(4), y = p[1].toFixed(4)
    const straight = `CSG.cylinder({ start: [${x}, ${y}, ${c}], end: [${x}, ${y}, ${U.case_h}], radius: ${r}, resolution: 24 })`
    return c > 0 ? `CSG.cylinder({ start: [${x}, ${y}, 0], end: [${x}, ${y}, ${c + 0.01}], radiusStart: ${(r - c).toFixed(4)}, radiusEnd: ${(r + 0.01).toFixed(4)}, resolution: 24 }).union(${straight})` : straight
  })
}

// Magnet recesses: the two halves fold together floor to floor for transport, held by magnets
// (U.magnet_l x magnet_w x magnet_t) lying flat in pockets cut down into the floor from the
// inside, each leaving U.magnet_skin of floor under it. The right half's pockets are the left's,
// mirrored, so each lands on its partner when one half is flipped onto the other.
// Plans U.magnet_n pockets, each beside a standoff: for each standoff, every spot and angle
// within a few mm of it is tried, and the nearest one that clears the switch pins, diodes, wires,
// the module seats and modules, the wall and every standoff is kept; the standoffs that got a
// spot are then thinned to the U.magnet_n furthest apart. Returns [{ c, ang, corners }] (the
// pocket's centre, its long axis' angle in degrees, and its corners, with clearance added).
const magnetPlan = (g, L, U, results, wallInner, say) => {
  const rb = standoffBase(U)
  const segs = polys => polys.flatMap(p => p.slice(1).map((q, i) => [p[i], q]))
  const closed = p => [...p, p[0]]
  const chainsOf = name => makerjs.model.findChains(results.outlines[name].yaml).map(c => closed(makerjs.chain.toKeyPoints(c, 0.5)))
  const pins = g.keys.flatMap(k => [k.col, k.dio])
  const things = [
    ['a switch pin', 1.0, null, pins],
    ['a diode', 0.8, segs(g.keys.map(k => closed(k.diode))), null],
    ['a wire', 0.5, segs(g.nets.map(n => n.pts)), null],
    ['a module seat', 1.0, segs(chainsOf('module_seats')), null],
    ['a module', 1.0, segs(chainsOf('modules')), null],
    ['the wall', 1.5, segs([closed(wallInner)]), null],
  ]
  const hl = U.magnet_l / 2 + U.magnet_clear, hw = U.magnet_w / 2 + U.magnet_clear
  const place = (c, ang) => {
    const co = Math.cos(ang), si = Math.sin(ang)
    return [[hl, hw], [-hl, hw], [-hl, -hw], [hl, -hw]].map(([x, y]) => [c[0] + x * co - y * si, c[1] + x * si + y * co])
  }
  // the smallest margin (distance less the clearance wanted) over everything, and what it is
  const margin = rect => {
    let worst = { m: Infinity, what: '' }
    for (const [what, want, ss, pts] of things) {
      let d = Infinity
      if (pts) for (const p of pts) { const q = G.pointPoly(p, rect); d = Math.min(d, q.inside ? 0 : q.d) }
      else for (const [a, b] of ss) d = Math.min(d, G.segPoly(a, b, rect))
      if (d - want < worst.m) worst = { m: d - want, what }
    }
    if (!rect.every(p => G.pointPoly(p, wallInner).inside)) worst = { m: -1, what: 'outside the wall' }
    for (const h of L.mountHoles) { const q = G.pointPoly(h, rect), d = q.inside ? 0 : q.d; if (d - rb - 0.8 < worst.m) worst = { m: d - rb - 0.8, what: 'a standoff' } }
    return worst
  }
  const found = []
  for (const h of L.mountHoles) {
    let pick = null
    for (let deg = 0; deg < 360; deg += 15) for (const along of [false, true]) for (let extra = 0; extra <= 6; extra += 0.5) {
      const th = deg * Math.PI / 180, ang = along ? th : th + Math.PI / 2
      const e = along ? hl : hw
      const c = [h[0] + Math.cos(th) * (rb + 0.8 + e + extra), h[1] + Math.sin(th) * (rb + 0.8 + e + extra)]
      const rect = place(c, ang), w = margin(rect)
      if (w.m >= 0 && (!pick || extra < pick.extra)) pick = { c, ang, rect, extra, h, w }
    }
    if (pick) found.push(pick)
  }
  // thin to the U.magnet_n furthest apart: start with the most separated pair, then add the one furthest from those chosen
  const chosen = []
  if (found.length <= U.magnet_n) chosen.push(...found)
  else {
    let bp = null
    for (let i = 0; i < found.length; i++) for (let j = i + 1; j < found.length; j++) { const d = G.dist(found[i].c, found[j].c); if (!bp || d > bp.d) bp = { d, i, j } }
    chosen.push(found[bp.i], found[bp.j])
    while (chosen.length < U.magnet_n) {
      let best = null
      for (const f of found) if (!chosen.includes(f)) { const d = Math.min(...chosen.map(c => G.dist(c.c, f.c))); if (!best || d > best.d) best = { d, f } }
      chosen.push(best.f)
    }
  }
  say(`magnets: ${chosen.length} of ${U.magnet_n} recesses placed (${found.length} of ${L.mountHoles.length} standoffs have room for one), each ${(U.magnet_l).toFixed(0)} x ${U.magnet_w} mm, ${(U.case_floor - U.magnet_skin).toFixed(1)} mm deep into the floor`)
  if (chosen.length < U.magnet_n) say('magnets: WARNING: fewer recesses than asked for fit clear of everything; free some room or lower magnet_n')
  for (const p of chosen) say(`  recess at (${p.c[0].toFixed(1)}, ${p.c[1].toFixed(1)}), long axis ${((p.ang * 180 / Math.PI) % 180).toFixed(0)} degrees, ${p.extra.toFixed(1)} mm clear of the standoff at (${p.h[0].toFixed(1)}, ${p.h[1].toFixed(1)}); tightest: ${p.w.m.toFixed(2)} mm over its margin, ${p.w.what}`)
  return chosen.map(p => ({ c: p.c, ang: p.ang, corners: p.rect }))
}

// How close the lip's inner edge comes to the switches hanging under the plate (each switch's
// 14 mm body, square round its key), on the left half (the right is its mirror image)
const lipCheck = (L, g, inner, U, say) => {
  const Q = Inlay.inset(inner, U.lip_w)
  let worst = null
  for (const k of g.keys) for (let i = 0; i < Q.length; i++) {
    const a = Q[i], b = Q[(i + 1) % Q.length]
    for (const c of k.body) { const d = G.pointSeg(c, a, b); if (!worst || d < worst.d) worst = { d, key: k.name } }
    for (let j = 0; j < k.body.length; j++) { const d = Math.min(G.pointSeg(a, k.body[j], k.body[(j + 1) % k.body.length])); if (d < worst.d) worst = { d, key: k.name } }
  }
  const inside = g.keys.some(k => Q.some(p => G.pointPoly(p, k.body).inside))
  say(`lip: ${U.lip_w} mm wide; its inner edge comes ${inside ? 'INTO a switch body' : `${worst.d.toFixed(2)} mm from a switch body`} (${worst.key})`)
}

const withInserts = (src, holes, pockets, U, lip = null) => {
  const f = v => Math.round(v * 1e4) / 1e4
  const top = U.plate_z + 0.01, bottom = U.case_floor
  const trim = pockets.map(p => `${Inlay.polyExpr(p)}.extrude({ offset: [0, 0, ${f(U.plate_z + 1)}] })`)
  const posts = holes.map(([x, y]) =>
    `CSG.cylinder({ start: [${f(x)}, ${f(y)}, ${f(bottom - 0.01)}], end: [${f(x)}, ${f(y)}, ${f(U.plate_z)}], radiusStart: ${f(standoffBase(U))}, radiusEnd: ${f(U.standoff_r)}, resolution: 64 })` +
    (trim.length ? `.subtract([${trim.join(', ')}])` : ''))
  if (lip) posts.push(lip)
  const taper = Math.min((U.insert_r - U.insert_r_min) / Math.tan(U.insert_taper * Math.PI / 180), top - bottom)
  const rEnd = U.insert_r - taper * Math.tan(U.insert_taper * Math.PI / 180)
  const cuts = holes.flatMap(([x, y]) => [
    `CSG.cylinder({ start: [${f(x)}, ${f(y)}, ${f(top - taper)}], end: [${f(x)}, ${f(y)}, ${f(top)}], radiusStart: ${f(rEnd)}, radiusEnd: ${f(U.insert_r)}, resolution: 48 })`,
    ...(top - taper > bottom ? [`CSG.cylinder({ start: [${f(x)}, ${f(y)}, ${f(bottom)}], end: [${f(x)}, ${f(y)}, ${f(top - taper + 0.01)}], radius: ${f(rEnd)}, resolution: 48 })`] : []),
  ])
  // (cut before the bottom is rebuilt, which leaves main() in the form caseWith expects)
  const m = src.match(/function main\(\)\s*\{\s*return (\w+)\(\);\s*\}/)
  if (!m) throw new Error('no main() in the case source')
  return src.replace(m[0], 'function main() { return tapped(); }') + `
function tapped() {
  return ${m[1]}().union([
    ${posts.join(',\n    ')}
  ]).subtract([
    ${cuts.join(',\n    ')}
  ]);
}
`
}

// How close the flared standoffs' bases come to what's on the floor round them: the switch
// pins, diodes and row and column wires (taken at their centrelines), the module seats and
// the wall. The halves are mirror images, so the left one is checked.
const standoffCheck = (g, L, U, results, say) => {
  const rb = standoffBase(U)
  const segs = polys => polys.flatMap(p => p.slice(1).map((q, i) => [p[i], q]))
  const closed = p => [...p, p[0]]
  const chainsOf = name => makerjs.model.findChains(results.outlines[name].yaml).map(c => closed(makerjs.chain.toKeyPoints(c, 0.5)))
  const things = [
    ['a switch pin', g.keys.flatMap(k => [[k.col, k.col], [k.dio, k.dio]])],
    ['a diode', segs(g.keys.map(k => closed(k.diode)))],
    ['a wire', segs(g.nets.map(n => n.pts))],
    ['a module seat', segs(chainsOf('module_seats'))],
    ['a module', segs(chainsOf('modules'))],
  ]
  const wall = segs([closed(L.outline)])
  say(`standoffs: ${(2 * rb).toFixed(1)} mm across at the floor`)
  for (const [what, ss] of [...things, ['the wall', wall]]) {
    let worst = null
    for (const h of L.mountHoles) for (const [a, b] of ss) {
      const gap = what === 'the wall' ? G.pointSeg(h, a, b) + U.case_clear - rb : G.pointSeg(h, a, b) - rb
      if (!worst || gap < worst.gap) worst = { gap, h }
    }
    const at = `(${worst.h[0].toFixed(1)}, ${worst.h[1].toFixed(1)})`
    if (what === 'a module' && worst.gap < U.seat_tol) say(`  the base at ${at} is trimmed clear of a module's pocket`)
    else if ((what === 'a module seat' || what === 'the wall') && worst.gap < 0) say(`  the base at ${at} joins ${what}`)
    else if (worst.gap < 0.5) say(`standoff warning: the base at ${at} is ${worst.gap.toFixed(1)} mm from ${what}`)
    else say(`  closest to ${what}: ${worst.gap.toFixed(1)} mm, at ${at}`)
  }
}

const writeCases = (cases, suffix, put) => {
  for (const [name, c] of Object.entries(cases)) if (!name.startsWith('_')) put(`cases/${name}${suffix}.jscad`, c.jscad || c)
}

// The right half: the same config with every point mirrored (x -> -x, rotations negated).
const mirroredRun = text => {
  const req = n => require(path.join(EG, n))
  let [config] = io.interpret(text, () => {})
  const prep = req('prepare.js')
  config = prep.parameterize(prep.inherit(prep.unnest(config)))
  // the board is not mirrored: tells the config to flip back the shifts that must not mirror
  config.units = Object.assign({}, config.units, { mirror_sign: -1 })
  const units = req('units.js').parse(config)
  const points = req('points.js').parse(config.points, units)
  for (const p of Object.values(points)) {
    p.x = -p.x
    p.r = -p.r
    p.meta.mirrored = true
  }
  const outlines = req('outlines.js').parse(config.outlines || {}, points, units)
  const cases = req('cases.js').parse(config.cases || {}, outlines, units)
  return { cases, outlines }
}

// ---------- guide ----------
const r2 = v => Math.round(v * 100) / 100
const COLOURS = { C: '#2b6cb0', R: '#c0392b' }

// Lays out one half's wiring. Everything is computed in the left half's frame; for the
// right half (mirror) each key's own parts are drawn mirrored there (the switches are the
// same part on both halves) and the result is mirrored into place at the end.
const layout = (L, mirror) => {
  const lx = mirror ? -1 : 1
  const fx = p => (mirror ? [-p[0], p[1]] : p)
  const K = (k, [x, y]) => fx(L.K(k, lx * x, y))
  const keys = L.keyNames.map(k => ({ name: k, meta: L.P[k].meta || {} }))
  const group = field => {
    const g = {}
    for (const k of keys) if (k.meta[field]) (g[k.meta[field]] = g[k.meta[field]] || []).push(k.name)
    return g
  }
  const M = fx(L.M), Lk = L.L && fx(L.L)
  // nets: columns through the column pins (bottom to top), rows through the cathodes (outer
  // to inner); each ends at the key nearest the MCU, where its wire to the MCU leaves
  const nets = []
  for (const [net, ks] of Object.entries(group('column_net'))) {
    const pts = ks.map(k => K(k, PIN_COL)).sort((a, b) => a[1] - b[1])
    nets.push({ net, pts })
  }
  for (const [net, ks] of Object.entries(group('row_net'))) {
    const pts = ks.map(k => K(k, CATHODE)).sort((a, b) => fx(a)[0] - fx(b)[0])   // outer first (left-frame x)
    nets.push({ net, pts })
  }
  for (const n of nets) {
    const a = n.pts[0], b = n.pts[n.pts.length - 1]
    n.end = G.dist(a, M) < G.dist(b, M) ? a : b
    n.length = G.polyLength(n.pts) + G.dist(n.end, M) + MCU_LEG
  }
  nets.sort((a, b) => a.net.localeCompare(b.net))
  // crossings: a column passes under a row; sleeve the column there
  const crossings = []
  for (const c of nets.filter(n => n.net[0] === 'C')) for (const r of nets.filter(n => n.net[0] === 'R'))
    for (let i = 1; i < c.pts.length; i++) for (let j = 1; j < r.pts.length; j++) {
      const x = G.segInter(c.pts[i - 1], c.pts[i], r.pts[j - 1], r.pts[j])
      if (x) crossings.push({ p: x, col: c.net, row: r.net })
    }
  return {
    nets, crossings, M, Lk,
    keys: keys.map(k => ({
      name: k.name,
      body: G.rectPoly(0, 0, 14, 14, p => K(k.name, p)),
      col: K(k.name, PIN_COL), dio: K(k.name, PIN_DIO), anode: K(k.name, ANODE), cathode: K(k.name, CATHODE),
      diode: G.rectPoly(DIODE_X, (ANODE[1] + CATHODE[1]) / 2, 1.9, 4, p => K(k.name, p)),
    })),
    outline: L.outline.map(fx),
    holes: L.mountHoles.map(fx),
    mcu: G.rectPoly(0, 0, L.U.mcu_w, L.U.mcu_h, p => G.add(M, p)),
    link: Lk && L.linkPoly.map(fx),   // the breakout, under the thumb key, port out through the wall
  }
}

// Seen from below: mirrored left-right, as the board lies when you wire it.
const svgGuide = (g, title) => {
  const xs = g.outline.map(p => p[0]), ys = g.outline.map(p => p[1])
  const pad = 8
  const minX = Math.min(...xs) - pad, maxX = Math.max(...xs) + pad, minY = Math.min(...ys) - pad, maxY = Math.max(...ys) + pad
  const W = maxX - minX, H = maxY - minY
  const tx = p => maxX - p[0], ty = p => maxY - p[1]
  const P = p => `${r2(tx(p))},${r2(ty(p))}`
  const poly = (pts, attrs) => `<polygon points="${pts.map(P).join(' ')}" ${attrs}/>`
  const line = (a, b, attrs) => `<line x1="${r2(tx(a))}" y1="${r2(ty(a))}" x2="${r2(tx(b))}" y2="${r2(ty(b))}" ${attrs}/>`
  const text = (p, t, size = 1.6, attrs = '') => `<text x="${r2(tx(p))}" y="${r2(ty(p))}" font-size="${size}" font-family="sans-serif" text-anchor="middle" ${attrs}>${t}</text>`
  const s = []
  s.push(poly(g.outline, 'fill="#f4efe6" stroke="#555" stroke-width="0.3"'))
  for (const h of g.holes) s.push(`<circle cx="${r2(tx(h))}" cy="${r2(ty(h))}" r="1.1" fill="#fff" stroke="#888" stroke-width="0.2"/>`)
  for (const k of g.keys) s.push(poly(k.body, 'fill="#e6e0d4" stroke="#999" stroke-width="0.2"'))
  // wires to the MCU first, so the module boxes cover their ends
  for (const n of g.nets) s.push(line(n.end, g.M, `stroke="${COLOURS[n.net[0]]}" stroke-width="0.5" stroke-dasharray="1.2 0.8" stroke-opacity="0.7"`))
  if (g.Lk) s.push(line(g.M, g.Lk, 'stroke="#2a9d4a" stroke-width="0.6" stroke-dasharray="1.2 0.8"'))
  s.push(poly(g.mcu, 'fill="#3a3a3a" stroke="#000" stroke-width="0.2"'))
  if (g.link) s.push(poly(g.link, 'fill="#5a5a5a" stroke="#000" stroke-width="0.2"'))
  s.push(text(G.add(g.M, [0, 2]), 'RP2040-Zero', 2.2, 'fill="#fff"'), text(G.add(g.M, [0, -1.5]), 'wire by the pin', 1.5, 'fill="#ddd"'), text(G.add(g.M, [0, -3.5]), 'labels on the module', 1.5, 'fill="#ddd"'))
  if (g.Lk) s.push(text(g.Lk, 'USB-C', 2, 'fill="#fff"'), text(G.add(g.Lk, [0, -2.5]), 'V, G, D+', 1.5, 'fill="#ddd"'))
  for (const n of g.nets) s.push(`<polyline points="${n.pts.map(P).join(' ')}" fill="none" stroke="${COLOURS[n.net[0]]}" stroke-width="${n.net[0] === 'C' ? 1.1 : 0.9}" stroke-linejoin="round"/>`)
  for (const c of g.crossings) s.push(`<circle cx="${r2(tx(c.p))}" cy="${r2(ty(c.p))}" r="1.4" fill="#f1c40f" fill-opacity="0.8"/>`)
  for (const k of g.keys) {
    s.push(poly(k.diode, 'fill="#e67e22" stroke="#000" stroke-width="0.15"'))
    s.push(line(k.anode, k.dio, 'stroke="#555" stroke-width="0.35"'))
    // cathode band at the row end
    s.push(line(G.add(k.cathode, G.mul(G.sub(k.anode, k.cathode), 0.37)), G.add(k.cathode, G.mul(G.sub(k.anode, k.cathode), 0.33)), 'stroke="#000" stroke-width="1.8"'))
    s.push(`<circle cx="${r2(tx(k.col))}" cy="${r2(ty(k.col))}" r="0.8" fill="#fff" stroke="#000" stroke-width="0.25"/>`)
    s.push(`<circle cx="${r2(tx(k.dio))}" cy="${r2(ty(k.dio))}" r="0.8" fill="#fff" stroke="#000" stroke-width="0.25"/>`)
    s.push(`<circle cx="${r2(tx(k.cathode))}" cy="${r2(ty(k.cathode))}" r="0.5" fill="#c0392b"/>`)
  }
  for (const n of g.nets) s.push(text(G.add(n.end, n.net[0] === 'C' ? [0, 2.2] : [0, 1.6]), `${n.net} ${PINS[n.net]}`, 1.7, `font-weight="bold" fill="${COLOURS[n.net[0]]}"`))
  const legend = [[COLOURS.C, 'column wire, on the switches\' column pins (heat shrink it)'], [COLOURS.R, 'row wire, on the diodes\' cathode legs (bare)'], ['#e67e22', '1N4148: anode leg to the other pin, band towards the row'], ['#f1c40f', 'column passes a row: keep the heat shrink here'], ['#2a9d4a', 'MCU to breakout: 5V to V, GND to G, GP8 to D+']]
  const lg = legend.map(([c, t], i) => `<rect x="2" y="${H + 10 + i * 4}" width="6" height="2.4" fill="${c}"/><text x="10" y="${H + 12 + i * 4}" font-size="2.4" font-family="sans-serif">${t}</text>`).join('\n')
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${r2(W)} ${r2(H + 32)}" width="${r2(W * 5)}" height="${r2((H + 32) * 5)}">
<rect width="100%" height="100%" fill="#fff"/>
<text x="2" y="5" font-size="3.4" font-family="sans-serif" font-weight="bold">${title}: seen from below (switch plate face down, as you wire it)</text>
<g transform="translate(0,7)">
${s.join('\n')}
</g>
${lg}
</svg>`
}

const ASSEMBLY = half => `1. Print \`stl/switchplate${half === 'right' ? '_right' : ''}.stl\` plate side down, then clip a switch into every cutout from the top. Lay the plate face down.
2. Fit a 1N4148 on every switch: the anode leg (the end without the band) bent over to the switch pin nearer the middle of the key and soldered there, the body standing beside the switch, and the cathode leg pointing along the row. The band faces the row wire.
3. Rows: lay a bare 18 AWG wire along each row over the cathode legs (red on the guide) and solder each leg to it. Trim the legs.
4. Columns: cut each column wire to length, slide heat shrink over every stretch between two switches (the yellow marks show where it passes over a row), strip it at each column pin and solder it to the pins (blue).
5. Put the RP2040-Zero in its seat in the pod by the inner column and the USB-C breakout in its seat under the right-most thumb key, both component side up with their ports at the wall, on double-sided tape.
6. Wire each row and column from its end (labelled on the guide) to its MCU pin, going by the pin labels printed on the module, and 5V to the breakout's V, GND to G and GP8 to D+ (these three run across the half, from pod to pod). Keep every wire low, under the plate's standoff height.
7. Check every key (press it) for continuity from its column's MCU pin to its row's MCU pin, and the rows and columns for shorts to each other.
8. Press a piece of clear 1.75 mm filament, about 4.5 mm long, into the tube under the plate over the RP2040-Zero's LED, from the top, and cut or sand it flush with the plate. It is the status-light pipe.
9. Screw the switch plate onto the standoffs (M2 into heat-set inserts). It covers both pods.`

const report = (g, half) => `# BirdBoard v4.6 wiring guide: ${half} half

Generated by \`wiring/build.js\`. Guide: \`wiring/wiring_${half}.svg\` (seen from below, as you wire it).

Handwired, as in the Scotto44: the switches clip into the printed plate, and the diodes and the 18 AWG solid copper rows and columns are soldered straight onto the switch pins.

## MCU pin map

Both halves are wired the same (component side up):

| net | RP2040-Zero pin | runs |
|---|---|---|
${g.nets.map(n => `| ${n.net} | ${PINS[n.net]} | ${n.net[0] === 'C' ? 'column' : 'row'} |`).join('\n')}
| 5V | 5V | to the breakout's V |
| GND | GND | to the breakout's G |
| LINK | GP8 | to the breakout's D+ (serial between the halves) |

## Assembly order

${ASSEMBLY(half)}

## Parts

- ${g.keys.length} switches (Gateron LP KS-33), ${g.keys.length} 1N4148 diodes
- heat shrink for the column wires: ${g.crossings.length} places where a column passes a row

## Wires

Lengths run along the guide from switch to switch, plus the stretch to the MCU and ${MCU_LEG} mm to spare.

| net | MCU pin | keys | length (mm) |
|---|---|---|---|
${g.nets.map(n => `| ${n.net} | ${PINS[n.net]} | ${n.pts.length} | ${n.length.toFixed(0)} |`).join('\n')}
`

// ---------- assembled view ----------
// Where each case sits when the keyboard is put together, for the viewer (the STLs stay in
// their print positions): the plate on the standoffs, and the right half (mirrored about
// x = 0 by the build) moved across so the two inner edges face each other HALF_GAP apart. The
// keycap holders go in front of them, the left's, then the right's under it.
const HALF_GAP = 40
const assembledShift = ext => ({ dx: 2 * ext.high[0] + HALF_GAP, dy: 0 })
const placement = (results, U, caps) => {
  const ext = makerjs.measure.modelExtents(results.outlines.case_outer.yaml)
  const { dx, dy } = assembledShift(ext)
  const z = { switchplate: U.plate_z }
  const out = {}
  for (const name of Object.keys(results.cases)) {
    if (name.startsWith('_')) continue
    out[`cases/${name}.stl`] = [0, 0, z[name] || 0]
    out[`cases/${name}_right.stl`] = [dx, dy, z[name] || 0]
  }
  // the keycap holder, in front of the keyboard
  out['cases/keycap_holder.stl'] = [ext.low[0] + 20, ext.low[1] - 15, 0]
  out['cases/keycap_holder_right.stl'] = [ext.low[0] + 20, ext.low[1] - 15 - caps.holder.H - 15, 0]
  // the Chicago keycaps on their keys, { instances: [a column-major 4 x 4 transform for each
  // copy] }, and the flat ones left out, { hidden: true } (art/keycaps.js, assembledCaps)
  Object.assign(out, caps.assembled || {})
  return out
}

// ---------- main ----------
const build = async ({ echo = false } = {}) => {
  const log = []
  const say = s => { log.push(s); if (echo) console.log(s) }
  let results, text
  try {
    injectFootprints()
    text = fs.readFileSync(path.join(ROOT, 'config.yaml'), 'utf8')
    results = await ergogen.process(text, { debug: true }, s => say(s))
    // Ergogen's offset of the inside outline (the wall's inner edge, case_clear out) is touchy: a
    // pod that leaves a hairline gap or sliver against the key area makes it come out empty. When
    // it does, try nearby settings (a little more case_clear, then the breakout turned a different
    // amount) and use the first that works, saying which.
    const offsetOk = r => { const c = makerjs.model.findChains(r.outlines._case_inner.yaml) || []; return c.length === 1 }
    if (!offsetOk(results)) {
      say('case: the wall offset failed on config.yaml as it stands, trying nearby settings')
      const rot = /^(\s*link_rot:\s*)(-?[\d.]+)/m
      let found = null
      for (const lr of [null, -30, -10, -40, -5, -25, -15]) for (const cc of [0.06, 0.07, 0.08, 0.1, 0.12, 0.15, 0.2, 0.3]) {
        if (lr === null && cc === 0.06) continue
        let t = text.replace(/^(\s*case_clear:\s*)[\d.]+/m, `$1${cc}`)
        if (lr !== null) t = t.replace(rot, `$1${lr}`)
        try {
          const r = await ergogen.process(t, { debug: true }, () => {})
          if (offsetOk(r)) { found = { t, r, lr, cc }; break }
        } catch (e) { /* next */ }
      }
      if (found) {
        say(`case: the wall offset works with case_clear ${found.cc}${found.lr !== null ? ` and link_rot ${found.lr}` : ''}: using that (set them in config.yaml to make it permanent)`)
        text = found.t; results = found.r
      }
    }
  } catch (err) {
    say(String(err && err.stack || err))
    return { code: 1, clashes: 0, log: log.join('\n') }
  }
  const put = writeErgogenOutputs(results)
  try {
    const P = results.points, U = results.units
    const K = (k, x, y) => {
      const p = P[k]
      const [rx, ry] = G.rot([x, y], p.r)
      return [p.x + rx, p.y + ry]
    }
    const at = spec => { const p = anchor(spec, 'wiring', P)(U); return [p.x, p.y] }
    const mountHoles = []
    makerjs.model.walk(results.outlines.mount_holes.yaml, { onPath: w => { if (w.pathContext.type === 'circle') mountHoles.push(makerjs.point.add(w.pathContext.origin, w.offset)) } })
    const chains = makerjs.model.findChains(results.outlines._inside.yaml)
    const outline = makerjs.chain.toKeyPoints(chains.sort((a, b) => b.pathLength - a.pathLength)[0], 0.5)
    // the breakout's outline, from Ergogen's `modules` (the chain nearest the right-most thumb key)
    let linkMod = null
    if (results.outlines.usb_notch_link) {
      const t = P.thumbfan_home_thumb
      const polys = makerjs.model.findChains(results.outlines.modules.yaml).map(c => makerjs.chain.toKeyPoints(c, 0.5))
      const cen = p => [p.reduce((s, q) => s + q[0], 0) / p.length, p.reduce((s, q) => s + q[1], 0) / p.length]
      const best = polys.map(p => ({ poly: p, c: cen(p) })).sort((a, b) => G.dist(a.c, [t.x, t.y]) - G.dist(b.c, [t.x, t.y]))[0]
      linkMod = best
      const inside = best.poly.filter(q => G.pointPoly(q, outline).inside).length
      const edge = Math.min(...best.poly.map(q => G.pointPoly(q, outline).d))
      say(`USB breakout: centre (${best.c[0].toFixed(1)}, ${best.c[1].toFixed(1)}), ${best.c ? G.dist(best.c, [t.x, t.y]).toFixed(1) : '?'} mm from the thumb key's centre; ${inside} of ${best.poly.length} corners inside the board outline, nearest ${edge.toFixed(2)} mm from the edge`)
      if (inside < best.poly.length) say('USB breakout warning: part of the module is outside the board outline (check its orientation in the viewer)')
    }
    const L = {
      P, U, K, keyNames: Object.keys(P), mountHoles, outline,
      M: at([{ ref: 'matrix_inner_top', shift: ['mcu_cx', 'mcu_cy'] }]),
      L: linkMod ? linkMod.c : null, linkPoly: linkMod ? linkMod.poly : null,
    }
    for (const [half, mirror] of [['left', false], ['right', true]]) {
      const g = layout(L, mirror)
      if (!mirror) standoffCheck(g, L, U, results, say)
      put(`wiring/wiring_${half}.svg`, svgGuide(g, `BirdBoard v4.6 wiring, ${half} half`))
      put(`wiring/report_${half}.md`, report(g, half))
      say(`wiring ${half}: ${g.keys.length} keys, ${g.nets.length} nets, ${g.crossings.length} column/row crossings`)
    }
    const right = mirroredRun(text)
    // The wall's inner edge (_case_inner) is the inside outline grown by case_clear. Ergogen's
    // offset can fold back on itself on awkward geometry (a loop half as long again as the
    // outline it came from), and the case then comes out solid: stop the build if it does.
    for (const [half, r] of [['left', results], ['right', right]]) {
      // (Ergogen's results hold each outline's model in .yaml; mirroredRun's are the models)
      const loops = name => makerjs.model.findChains(r.outlines[name].yaml || r.outlines[name]) || []
      const inside = loops('_inside'), inner = loops('_case_inner')
      if (!inner.length) throw new Error(`case (${half}): Ergogen could not offset the inside outline by case_clear (the case's inner outline came out empty); a pod probably leaves a sliver or a hairline gap against the key area. _inside is ${inside.map(c => c.pathLength.toFixed(1)).join(' + ')} mm round`)
      const d = inner.length === 1 && inside.length === 1 ? inner[0].pathLength - inside[0].pathLength : NaN
      if (!(d >= 0 && d < 2 * Math.PI * U.case_clear + 0.5)) throw new Error(`case (${half}): _case_inner is ${inner.map(c => c.pathLength.toFixed(1)).join(' + ')} mm round against _inside's ${inside.map(c => c.pathLength.toFixed(1)).join(' + ')} mm: the case_clear offset went wrong and the case would be solid; nudge case_clear`)
    }
    writeCases(right.cases, '_right', put)
    const caseChains = makerjs.model.findChains(results.outlines.case_outer.yaml)
    const caseOutline = makerjs.chain.toKeyPoints(caseChains.sort((a, b) => b.pathLength - a.pathLength)[0], 0.5)
    // The case's bottom, rebuilt in 0.1 mm slices up to the top of the chamfer: the floor's
    // outline in each slice, inset by what the 45 degree chamfer takes at the slice's middle
    const dzs = 0.1, hi = U.case_chamfer
    const slicesAt = mirror => Array.from({ length: Math.round(hi / dzs) }, (_, i) => {
      const z0 = i * dzs, z1 = (i + 1) * dzs, d = U.case_chamfer - (z0 + z1) / 2
      return { z0, z1, footprint: d > 0 ? Inlay.polyExpr(Inlay.inset(caseOutline, d).map(p => (mirror ? [-p[0], p[1]] : p))) : 'case_outer_2d()' }
    })
    // the modules' pockets in their seats: each module and its clearance
    const pockets = makerjs.model.findChains(results.outlines.modules.yaml).map(c => Inlay.inset(makerjs.chain.toKeyPoints(c, 0.5), -U.seat_tol))
    // the lip the plate rests on: along the wall's inside, less the USB openings
    const longest = name => makerjs.chain.toKeyPoints(makerjs.model.findChains(results.outlines[name].yaml).sort((a, b) => b.pathLength - a.pathLength)[0], 0.5)
    const caseInner = longest('_case_inner')
    const notches = ['usb_notch_mcu', 'usb_notch_link'].filter(n => results.outlines[n]).flatMap(n => makerjs.model.findChains(results.outlines[n].yaml).map(c => makerjs.chain.toKeyPoints(c, 0.5)))
    lipCheck(L, layout(L, false), caseInner, U, say)
    const fxc = mirror => p => (mirror ? [-p[0], p[1]] : p)
    const magnets = magnetPlan(layout(L, false), L, U, results, caseInner, say)
    for (const [suffix, mirror, base] of [['', false, results.cases.keyboard_case.jscad], ['_right', true, right.cases.keyboard_case.jscad || right.cases.keyboard_case]]) {
      // no art on the case: the inlay only rebuilds its chamfered bottom
      const inlay = Inlay.build({ art: [], holes: [], depth: 0, outline: caseOutline, mirror, edge: U.case_chamfer })
      const fx = fxc(mirror)
      // the grip bumps and the magnet recesses go on after the chamfered bottom is rebuilt (which would
      // otherwise fill in the recesses' bottom 0.8 mm and trim the bumps)
      const depth = U.case_floor - U.magnet_skin
      const rec = magnets.map(m => `${Inlay.polyExpr(m.corners.map(fx))}.extrude({ offset: [0, 0, ${Math.round((depth + 0.5) * 1e3) / 1e3}] }).translate([0, 0, ${Math.round(U.magnet_skin * 1e3) / 1e3}])`)
      put(`cases/keyboard_case${suffix}.jscad`, inlay.caseWith(Inlay.with2d(withInserts(base, mountHoles.map(fx), pockets.map(p => p.map(fx)), U, lipSource(caseInner.map(fx), notches.map(n => n.map(fx)), U)), 'case_outer'), slicesAt(mirror), { cut: false, union: treadBumps(caseOutline, notches, U, fx, m => say(`${suffix ? 'right' : 'left'} ${m}`)), subtract: rec }))
    }
    // keycaps, the keymap planner's layout, the legend holder and the UV print files
    const ext = makerjs.measure.modelExtents(results.outlines.case_outer.yaml)
    const caps = require('../art/keycaps').build({ results, right, U, put, say, dx: 2 * ext.high[0] + HALF_GAP, shift: assembledShift(ext) })
    put('cases/placement.json', JSON.stringify(placement(results, U, caps), null, 2))
    return { code: 0, clashes: 0, log: log.join('\n') }
  } catch (err) {
    say(String(err && err.stack || err))
    return { code: 1, clashes: 0, log: log.join('\n') }
  }
}

module.exports = { build }

if (require.main === module) build({ echo: true }).then(({ code }) => process.exit(code))
