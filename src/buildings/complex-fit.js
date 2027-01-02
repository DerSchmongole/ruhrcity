// CityGen 1.2.1 / Building-Plan 1.2.2: Reine Grundriss- und Passlogik fuer
// mehrteilige Hallen- und Einrichtungsgebaeude.
//
// Das Modul ist ohne DOM, Three.js oder Spielbezug und deterministisch. Es
// besitzt die Kandidatenachsen (Grundstuecksfront und Hauptachsen des
// Baufensters), die mehrteiligen Grundrisse im lokalen Gebaeuderaster, die
// exakte aeussere Huelle (Vereinigung der Teile, keine konvexe Huelle mit
// Luecken), die Verbindungspruefung und die funktionalen Flaechenobergrenzen
// je Einrichtungsart. Alle Teile bleiben achsenparallel im Rahmen; gedreht
// wird das gesamte Gebaeude ueber den Rahmen.
import {
  clamp,
  polygonArea,
  polygonBoundingBox,
  polygonCentroid,
  pointInPolygon,
  pointToPolygonEdgesDistance,
  distancePointToSegment,
} from '../city/geometry.js'

// Funktionale Obergrenzen je Einrichtungsart (Vorschlag Abschnitt 4.2).
// Kein Planziel, sondern eine harte Decke gegen kuenstliche Vergroesserung.
export const FACILITY_AREA_CAPS = Object.freeze({
  hospital: 4200,
  university: 4200,
  school: 2600,
  kindergarten: 900,
  station: 2400,
  administration: 2200,
  supermarket: 2600,
  mall: 3600,
  logisticsHub: 10000,
  industryPark: 8000,
})

// Additive Typologien je Layout. `shape` bleibt einer der sechs oeffentlichen
// Formnamen (CityGen-1.3-Kompatibilitaet); `layout` beschreibt die Bauweise.
export const LAYOUT_DEFS = Object.freeze({
  hallRect: Object.freeze({ geom: 'rect', shape: 'rect', label: 'Rechteckhalle' }),
  hallL: Object.freeze({ geom: 'lWing', shape: 'lShape', label: 'L-Halle' }),
  hallT: Object.freeze({ geom: 'tWing', shape: 'tShape', label: 'T-Halle' }),
  hallU: Object.freeze({ geom: 'uWing', shape: 'uShape', label: 'U-Halle mit offenem Ladehof' }),
  hallStepped: Object.freeze({ geom: 'stepped', shape: 'lShape', label: 'Gestufte Halle' }),
  hallTwin: Object.freeze({ geom: 'twin', shape: 'rect', label: 'Doppelhalle mit gemeinsamer Wand' }),
  hallComplex: Object.freeze({ geom: 'complex', shape: 'uShape', label: 'Hallenkomplex mit zwei Anbauten' }),
  rect: Object.freeze({ geom: 'rect', shape: 'rect', label: 'Rechteck' }),
  lWing: Object.freeze({ geom: 'lWing', shape: 'lShape', label: 'L-Fluegel' }),
  tWing: Object.freeze({ geom: 'tWing', shape: 'tShape', label: 'T-Fluegel' }),
  uWing: Object.freeze({ geom: 'uWing', shape: 'uShape', label: 'U-Fluegel' }),
  stepped: Object.freeze({ geom: 'stepped', shape: 'lShape', label: 'Gestufter Fluegel' }),
  twin: Object.freeze({ geom: 'twin', shape: 'rect', label: 'Doppeltrakt' }),
  complex: Object.freeze({ geom: 'complex', shape: 'uShape', label: 'Komplex mit zwei Anbauten' }),
  campusWing: Object.freeze({ geom: 'complex', shape: 'campus', label: 'Campus aus Hauptbau und verbundenen Fluegeln' }),
  campusBasic: Object.freeze({ geom: 'campusBasic', shape: 'campus', label: 'Campus mit Hauptbau, Gang und Pavillon' }),
  campusTwin: Object.freeze({ geom: 'campusTwin', shape: 'campus', label: 'Campus mit Hauptbau, Gang und zwei Fluegeln' }),
  courtyard: Object.freeze({ geom: 'courtyard', shape: 'courtyard', label: 'Vierfluegel mit umbautem Innenhof' }),
})

export const COMPLEX_LAYOUTS = Object.freeze(Object.keys(LAYOUT_DEFS))
// Deklarationsreihenfolge der Layout-Familien fuer Metadaten/Manifest und
// Tests. Die konkrete, deterministische Suchreihenfolge je Gebaeudetyp (mit
// Wiederholungen und Parametervarianten) erzeugt complexPreferences().
export const HALL_LAYOUT_ORDER = Object.freeze(['hallRect', 'hallL', 'hallT', 'hallU', 'hallStepped', 'hallTwin', 'hallComplex'])
export const FACILITY_LAYOUT_ORDER = Object.freeze(['rect', 'lWing', 'tWing', 'uWing', 'stepped', 'twin', 'complex', 'campusWing', 'campusBasic', 'campusTwin', 'courtyard'])

// ---------------------------------------------------------------------------
// Rechteck- und Verbindungshelfer (lokal, achsenparallel)
// ---------------------------------------------------------------------------
export function rectLocal(x0, z0, w, d) {
  return [
    { x: x0, z: z0 },
    { x: x0 + w, z: z0 },
    { x: x0 + w, z: z0 + d },
    { x: x0, z: z0 + d },
  ]
}

export function rectPoly(r) {
  return rectLocal(r.x0, r.z0, r.w, r.d)
}

export function builtAreaOfParts(parts) {
  let s = 0
  for (const p of parts) s += p.w * p.d
  return s
}

function interiorOverlapRects(a, b) {
  const ox = Math.min(a.x0 + a.w, b.x0 + b.w) - Math.max(a.x0, b.x0)
  const oz = Math.min(a.z0 + a.d, b.z0 + b.d) - Math.max(a.z0, b.z0)
  return ox > 1e-4 && oz > 1e-4
}

// Laenge der gemeinsamen Wand zweier achsenparalleler Rechtecke (0, wenn sie
// sich nur an einer Ecke beruehren oder auseinander liegen).
export function sharedWallLength(a, b) {
  const eps = 1e-4
  const ax1 = a.x0 + a.w, az1 = a.z0 + a.d
  const bx1 = b.x0 + b.w, bz1 = b.z0 + b.d
  let best = 0
  if (Math.abs(ax1 - b.x0) < eps || Math.abs(bx1 - a.x0) < eps) {
    const o = Math.min(az1, bz1) - Math.max(a.z0, b.z0)
    if (o > best) best = o
  }
  if (Math.abs(az1 - b.z0) < eps || Math.abs(bz1 - a.z0) < eps) {
    const o = Math.min(ax1, bx1) - Math.max(a.x0, b.x0)
    if (o > best) best = o
  }
  return Math.max(0, best)
}

// Zusammenhang eines mehrteiligen Grundrisses: gemeinsame Wand >= 6 m oder
// Verbindungsgang (Rolle 'gang', Breite >= 4 m, Flaeche >= 80 m2) zwischen
// zwei Teilen. Ein Gang zaehlt selbst als Teil.
export function checkPartsConnectivity(parts) {
  const n = parts.length
  if (n <= 1) return { connected: true, edges: [], sharedWalls: [] }
  const isGang = i => {
    const p = parts[i]
    return p.role === 'gang' && Math.min(p.w, p.d) >= 4 - 1e-3 && p.w * p.d >= 80 - 1e-3
  }
  const edges = []
  const sharedWalls = []
  for (let i = 0; i < n; i++) {
    for (let j = i + 1; j < n; j++) {
      const sw = sharedWallLength(parts[i], parts[j])
      if (sw <= 0) continue
      sharedWalls.push({ i, j, length: sw })
      if (sw >= 6 - 1e-3) edges.push([i, j])
      else if ((isGang(i) || isGang(j)) && sw >= 4 - 1e-3) edges.push([i, j])
    }
  }
  const seen = new Set([0])
  const queue = [0]
  while (queue.length) {
    const cur = queue.shift()
    for (const [a, b] of edges) {
      const nxt = a === cur ? b : b === cur ? a : -1
      if (nxt >= 0 && !seen.has(nxt)) { seen.add(nxt); queue.push(nxt) }
    }
  }
  return { connected: seen.size === n, edges, sharedWalls }
}

// Exakte aeussere Kontur der Vereinigung achsenparalleler Rechtecke ueber ein
// komprimiertes Raster. Liefert den groessten Randzug (aeussere Huelle), nicht
// die konvexe Huelle; Luecken zwischen nicht verbundenen Teilen bleiben offen.
export function unionOutline(parts) {
  if (!parts || !parts.length) return []
  const uniq = arr => {
    const s = arr.slice().sort((a, b) => a - b)
    const out = []
    for (const v of s) if (!out.length || Math.abs(v - out[out.length - 1]) > 1e-6) out.push(v)
    return out
  }
  const xs = uniq(parts.flatMap(p => [p.x0, p.x0 + p.w]))
  const zs = uniq(parts.flatMap(p => [p.z0, p.z0 + p.d]))
  const nx = xs.length - 1
  const nz = zs.length - 1
  if (nx < 1 || nz < 1) return []
  const occ = new Uint8Array(nx * nz)
  for (let iz = 0; iz < nz; iz++) {
    const cz = (zs[iz] + zs[iz + 1]) / 2
    for (let ix = 0; ix < nx; ix++) {
      const cx = (xs[ix] + xs[ix + 1]) / 2
      let inside = false
      for (const p of parts) {
        if (cx > p.x0 + 1e-9 && cx < p.x0 + p.w - 1e-9 && cz > p.z0 + 1e-9 && cz < p.z0 + p.d - 1e-9) { inside = true; break }
      }
      occ[iz * nx + ix] = inside ? 1 : 0
    }
  }
  const edges = []
  const add = (ax, az, bx, bz) => edges.push({ a: { x: ax, z: az }, b: { x: bx, z: bz } })
  for (let iz = 0; iz < nz; iz++) {
    for (let ix = 0; ix < nx; ix++) {
      if (!occ[iz * nx + ix]) continue
      if (iz === 0 || !occ[(iz - 1) * nx + ix]) add(xs[ix], zs[iz], xs[ix + 1], zs[iz])
      if (iz === nz - 1 || !occ[(iz + 1) * nx + ix]) add(xs[ix + 1], zs[iz + 1], xs[ix], zs[iz + 1])
      if (ix === 0 || !occ[iz * nx + ix - 1]) add(xs[ix], zs[iz + 1], xs[ix], zs[iz])
      if (ix === nx - 1 || !occ[iz * nx + ix + 1]) add(xs[ix + 1], zs[iz], xs[ix + 1], zs[iz + 1])
    }
  }
  const key = p => Math.round(p.x * 1e4) + ':' + Math.round(p.z * 1e4)
  const outMap = new Map()
  for (let i = 0; i < edges.length; i++) {
    const k = key(edges[i].a)
    if (!outMap.has(k)) outMap.set(k, [])
    outMap.get(k).push(i)
  }
  const used = new Uint8Array(edges.length)
  let bestLoop = []
  let bestArea = -Infinity
  for (let start = 0; start < edges.length; start++) {
    if (used[start]) continue
    const loop = []
    let curIdx = start
    let guard = 0
    while (curIdx >= 0 && !used[curIdx] && guard++ < edges.length + 5) {
      used[curIdx] = 1
      const e = edges[curIdx]
      loop.push(e.a)
      const cand = outMap.get(key(e.b)) || []
      let next = -1
      for (const ci of cand) {
        if (used[ci]) continue
        next = ci
        break
      }
      curIdx = next
    }
    if (loop.length < 4) continue
    const simplified = []
    for (let i = 0; i < loop.length; i++) {
      const prev = loop[(i - 1 + loop.length) % loop.length]
      const cur = loop[i]
      const nxt = loop[(i + 1) % loop.length]
      const collinear = (Math.abs(prev.x - cur.x) < 1e-6 && Math.abs(cur.x - nxt.x) < 1e-6) ||
        (Math.abs(prev.z - cur.z) < 1e-6 && Math.abs(cur.z - nxt.z) < 1e-6)
      if (!collinear) simplified.push(cur)
    }
    if (simplified.length < 4) continue
    const area = polygonArea(simplified)
    if (area > bestArea) { bestArea = area; bestLoop = simplified }
  }
  return bestLoop
}

// ---------------------------------------------------------------------------
// Rahmenkandidaten: Grundstuecksfront und Hauptachsen des Baufensters
// ---------------------------------------------------------------------------
function frameFromEdge(a, b, len, meta, center, parcelPoly, frontEdgeIndex = -1) {
  const ux = (b.x - a.x) / len
  const uz = (b.z - a.z) / len
  let nx = -uz
  let nz = ux
  if ((center.x - a.x) * nx + (center.z - a.z) * nz < 0) { nx = -nx; nz = -nz }
  if (frontEdgeIndex < 0 && parcelPoly && parcelPoly.length) {
    for (let i = 0; i < parcelPoly.length; i++) {
      const p = parcelPoly[i]
      const q = parcelPoly[(i + 1) % parcelPoly.length]
      if (distancePointToSegment(a, p, q).distance < 0.08 && distancePointToSegment(b, p, q).distance < 0.08) {
        frontEdgeIndex = i
        break
      }
    }
  }
  const toLocal = p => ({
    x: (p.x - a.x) * ux + (p.z - a.z) * uz,
    z: (p.x - a.x) * nx + (p.z - a.z) * nz,
  })
  const toWorld = p => ({
    x: a.x + ux * p.x + nx * p.z,
    z: a.z + uz * p.x + nz * p.z,
  })
  return {
    origin: { x: a.x, z: a.z },
    u: { x: ux, z: uz },
    v: { x: nx, z: nz },
    len,
    roadId: meta.roadId || null,
    roadName: meta.roadName || '',
    roadClass: meta.roadClass || null,
    isFrontage: !!meta.isFrontage,
    frontEdgeIndex,
    toLocal,
    toWorld,
    angle: Math.atan2(-uz, ux),
    axisKind: meta.axisKind || (meta.isFrontage ? 'frontage' : 'edge'),
  }
}

function edgeFrameCandidates(parcel) {
  const poly = parcel.polygon
  const center = parcel.centroid || polygonCentroid(poly)
  const envPoly = parcel.envelope && parcel.envelope.polygon && parcel.envelope.polygon.length >= 3 ? parcel.envelope.polygon : poly
  const frontEdges = (parcel.frontage && Array.isArray(parcel.frontage.edges)) ? parcel.frontage.edges : []
  const cands = []
  const seen = new Set()
  const addCand = (a, b, meta) => {
    if (!a || !b) return
    const len = Math.hypot(b.x - a.x, b.z - a.z)
    if (len < 0.5) return
    const key = [a.x, a.z, b.x, b.z].map(v => Math.round(v * 10)).sort((x, y) => x - y).join(':')
    if (seen.has(key)) {
      if (meta.isFrontage) {
        const ex = cands.find(c => c.key === key)
        if (ex) ex.isFrontage = true
      }
      return
    }
    seen.add(key)
    cands.push({ a, b, len, key, roadId: meta.roadId || null, roadName: meta.roadName || '', roadClass: meta.roadClass || null, isFrontage: !!meta.isFrontage })
  }
  for (const e of frontEdges) if (e && e.a && e.b && Number.isFinite(e.a.x) && Number.isFinite(e.b.x)) addCand(e.a, e.b, { isFrontage: true, roadId: e.roadId, roadName: e.roadName, roadClass: e.roadClass })
  for (let i = 0; i < poly.length; i++) addCand(poly[i], poly[(i + 1) % poly.length], { isFrontage: false })
  let best = null
  let bestScore = -Infinity
  for (const c of cands) {
    const frame = frameFromEdge(c.a, c.b, c.len, c, center, poly)
    const envLocal = envPoly.map(frame.toLocal)
    const bb = polygonBoundingBox(envLocal)
    const boxArea = Math.max(1e-6, (bb.maxX - bb.minX) * (bb.maxZ - bb.minZ))
    const fill = polygonArea(envLocal) / boxArea
    const score = fill + (c.isFrontage ? 0.14 : 0) + Math.min(0.08, c.len / 8000)
    if (score > bestScore + 1e-9) { bestScore = score; best = frame }
  }
  return { best, envPoly, center }
}

// Alle Rahmenkandidaten fuer ein Grundstueck. Reihenfolge: heutige Frontachse
// (bevorzugt), laengste Kante des Baufensters, Hauptrichtung mit bester
// Bounding-Box-Fuellung. Achsen mit gleicher Orientierung (modulo 90 Grad)
// werden zusammengefasst, weil achsenparallele Teile im 90-Grad-Raster gleich
// bleiben. Deterministisch.
export function candidateFrames(parcel) {
  const poly = parcel.polygon
  const envPoly = parcel.envelope && parcel.envelope.polygon && parcel.envelope.polygon.length >= 3 ? parcel.envelope.polygon : poly
  const center = parcel.centroid || polygonCentroid(poly)
  const best = edgeFrameCandidates(parcel).best
  if (!best) return []
  best.axisKind = 'frontage'
  const list = [best]
  const sameOrientation = (a, b) => {
    const step = Math.PI / 90 // 2 Grad
    let diff = Math.abs(a - b) % (Math.PI / 2)
    if (diff > Math.PI / 4) diff = Math.PI / 2 - diff
    return diff < step
  }
  const tryAdd = fr => {
    if (!fr) return
    if (list.some(x => sameOrientation(x.angle, fr.angle))) return
    list.push(fr)
  }
  // Laengste Kante des Baufensters.
  let longest = null
  let bestFill = null
  let bestFillScore = -Infinity
  for (let i = 0; i < envPoly.length; i++) {
    const a = envPoly[i]
    const b = envPoly[(i + 1) % envPoly.length]
    const len = Math.hypot(b.x - a.x, b.z - a.z)
    if (len < 2) continue
    if (!longest || len > longest.len) longest = { a, b, len }
    const fr = frameFromEdge(a, b, len, { isFrontage: false, axisKind: 'envelopeBest' }, center, poly, -1)
    const envLocal = envPoly.map(fr.toLocal)
    const bb = polygonBoundingBox(envLocal)
    const boxArea = Math.max(1e-6, (bb.maxX - bb.minX) * (bb.maxZ - bb.minZ))
    const fill = polygonArea(envLocal) / boxArea
    if (fill > bestFillScore) { bestFillScore = fill; bestFill = { a, b, len } }
  }
  if (longest) {
    const fr = frameFromEdge(longest.a, longest.b, longest.len, { isFrontage: false, axisKind: 'envelopeLongest' }, center, poly, -1)
    tryAdd(fr)
  }
  if (bestFill) {
    const fr = frameFromEdge(bestFill.a, bestFill.b, bestFill.len, { isFrontage: false, axisKind: 'envelopeBest' }, center, poly, -1)
    tryAdd(fr)
  }
  // Metadaten der Front auf die gedrehten Kandidaten uebertragen (ohne
  // isFrontage zu setzen: die Front liegt raeumlich an derselben Kante).
  const access = parcel.access
  for (const fr of list) {
    if (!fr.roadId && access && access.roadId) fr.roadId = access.roadId
    if (!fr.roadName && access && access.roadName) fr.roadName = access.roadName
  }
  return list.slice(0, 3)
}

// ---------------------------------------------------------------------------
// Mehrteilige Grundrisse (alle Teile achsenparallel im Rahmen)
// ---------------------------------------------------------------------------
const PART = (x0, z0, w, d, role) => ({ x0, z0, w, d, role })

function makeGeom(geom, params, box) {
  const { x0, z0, w, d } = box
  if (!(w > 0) || !(d > 0)) return null
  const P = params || {}
  if (geom === 'rect') {
    return { parts: [PART(x0, z0, w, d, 'main')] }
  }
  if (geom === 'lWing') {
    const cw = w * (P.cwF ?? 0.34)
    const cd = d * (P.cdF ?? 0.34)
    const mainD = d - cd
    const side = P.side === 1 ? 1 : 0
    if (Math.min(w, mainD) < 12 - 1e-6) return null
    if (Math.min(cw, cd) < 6 - 1e-6 || cw * cd < 80 - 1e-6) return null
    if (cw < 6 - 1e-6) return null
    const wingX = side === 0 ? x0 + w - cw : x0
    return { parts: [PART(x0, z0, w, mainD, 'main'), PART(wingX, z0 + mainD, cw, cd, 'wing')] }
  }
  if (geom === 'tWing') {
    const barD = d * (P.barF ?? 0.55)
    const stemW = w * (P.stemF ?? 0.4)
    const restD = d - barD
    const free = w - stemW
    if (free < 0) return null
    if (Math.min(w, barD) < 12 - 1e-6) return null
    if (Math.min(stemW, restD) < 6 - 1e-6 || stemW * restD < 80 - 1e-6) return null
    if (stemW < 6 - 1e-6) return null
    const xs = x0 + free * clamp(P.shift ?? 0.5, 0, 1)
    return { parts: [PART(x0, z0, w, barD, 'main'), PART(xs, z0 + barD, stemW, restD, 'wing')] }
  }
  if (geom === 'uWing') {
    const barD = d * (P.barF ?? 0.5)
    const wingW = w * (P.wingF ?? 0.3)
    const wingD = d - barD
    const notchW = w - 2 * wingW
    if (Math.min(w, barD) < 12 - 1e-6) return null
    if (Math.min(wingW, wingD) < 6 - 1e-6 || wingW * wingD < 80 - 1e-6) return null
    if (wingW < 6 - 1e-6 || notchW < 6 - 1e-6) return null
    return {
      parts: [
        PART(x0, z0, w, barD, 'main'),
        PART(x0, z0 + barD, wingW, wingD, 'wing'),
        PART(x0 + w - wingW, z0 + barD, wingW, wingD, 'wing'),
      ],
    }
  }
  if (geom === 'stepped') {
    const splitF = P.splitF ?? 0.5
    const stepF = P.stepF ?? 0.6
    const alignF = clamp(P.alignF ?? 0, 0, 1)
    const side = P.side === 1 ? 1 : 0
    const cutW = w * splitF
    const restW = w - cutW
    const deepD = d
    const shallowD = d * stepF
    if (Math.min(cutW, deepD) < 12 - 1e-6) return null
    if (Math.min(restW, shallowD) < 6 - 1e-6 || restW * shallowD < 80 - 1e-6) return null
    if (shallowD < 6 - 1e-6) return null
    const wingZ = z0 + (d - shallowD) * alignF
    if (side === 0) return { parts: [PART(x0, z0, cutW, deepD, 'main'), PART(x0 + cutW, wingZ, restW, shallowD, 'wing')] }
    return { parts: [PART(x0 + restW, z0, cutW, deepD, 'main'), PART(x0, wingZ, restW, shallowD, 'wing')] }
  }
  if (geom === 'twin') {
    const splitF = P.splitF ?? 0.5
    const leftW = w * splitF
    const rightW = w - leftW
    if (Math.min(leftW, d) < 12 - 1e-6) return null
    if (Math.min(rightW, d) < 6 - 1e-6 || rightW * d < 80 - 1e-6) return null
    if (d < 6 - 1e-6) return null
    return { parts: [PART(x0, z0, leftW, d, 'main'), PART(x0 + leftW, z0, rightW, d, 'wing')] }
  }
  if (geom === 'complex') {
    // Hauptkoerper ueber die volle Tiefe, links und rechts je ein Anbau mit
    // eigener Tiefe und Verschiebung entlang der gemeinsamen Wand. Deckt
    // keilfoermige, gestufte und breite Baufenster zusammenhaengend ab.
    const mainWF = clamp(P.mainWF ?? 0.42, 0.24, 0.7)
    const leftWF = clamp(P.leftWF ?? ((1 - mainWF) * 0.5), 0, 1 - mainWF)
    const rightWF = Math.max(0, 1 - mainWF - leftWF)
    const mainW = w * mainWF
    const mainX = x0 + w * leftWF
    if (Math.min(mainW, d) < 12 - 1e-6 || d < 12 - 1e-6) return null
    const parts = [PART(mainX, z0, mainW, d, 'main')]
    const addWing = (wx, wf, dFKey, zFKey, role) => {
      const ww = w * wf
      if (ww < 6 - 1e-6) return false
      const dd = d * clamp(P[dFKey] ?? 0.5, 0.22, 0.95)
      if (dd < 6 - 1e-6 || ww * dd < 80 - 1e-6) return false
      const zz = z0 + (d - dd) * clamp(P[zFKey] ?? 0.5, 0, 1)
      parts.push(PART(wx, zz, ww, dd, role || 'wing'))
      return true
    }
    if (leftWF > 1e-6) {
      const ok = addWing(x0, leftWF, 'leftDF', 'leftZ')
      if (!ok) return null
    }
    if (rightWF > 1e-6) {
      const ok = addWing(x0 + w * (leftWF + mainWF), rightWF, 'rightDF', 'rightZ')
      if (!ok) return null
    }
    if (parts.length < 2) return null
    return { parts }
  }
  if (geom === 'campusBasic') {
    const mainD = d * (P.mainF ?? 0.48)
    // Verbindungsgang: mindestens 4 m breit und als eigener Teil >= 80 m2.
    const gap = Math.max(d * (P.gapF ?? 0.24), 8)
    const pavD = d - mainD - gap
    const pavW = w * (P.pavF ?? 0.66)
    if (Math.min(w, mainD) < 12 - 1e-6) return null
    if (pavW < 6 - 1e-6 || pavD < 6 - 1e-6 || pavW * pavD < 80 - 1e-6) return null
    const align = P.align === 1 ? 1 : P.align === 2 ? 2 : 0
    const pavX = align === 0 ? x0 : align === 1 ? x0 + w - pavW : x0 + (w - pavW) / 2
    const gw = clamp(Math.max(w * (P.gangWF ?? 0.15), 80 / gap), 4, 10)
    if (gap < 4 - 1e-6 || gw * gap < 80 - 1e-6 || gw < 4 - 1e-6 || gw > pavW - 1e-6) return null
    const gx = pavX + clamp((pavW - gw) * 0.5, 0, Math.max(0, pavW - gw))
    const gang = PART(gx, z0 + mainD, Math.min(gw, pavW), gap, 'gang')
    if (gang.w * gang.d < 80 - 1e-6) return null
    return { parts: [PART(x0, z0, w, mainD, 'main'), gang, PART(pavX, z0 + mainD + gap, pavW, pavD, 'wing')] }
  }
  if (geom === 'campusTwin') {
    const mainD = d * (P.mainF ?? 0.48)
    const gap = Math.max(d * (P.gapF ?? 0.24), 8)
    const pavD = d - mainD - gap
    const splitF = P.splitF ?? 0.5
    const leftW = w * splitF
    const rightW = w - leftW
    if (Math.min(w, mainD) < 12 - 1e-6) return null
    if (Math.min(leftW, pavD) < 6 - 1e-6 || leftW * pavD < 80 - 1e-6) return null
    if (Math.min(rightW, pavD) < 6 - 1e-6 || rightW * pavD < 80 - 1e-6) return null
    if (pavD < 6 - 1e-6 || gap < 4 - 1e-6) return null
    const gw = clamp(Math.max(w * (P.gangWF ?? 0.15), 80 / gap), 4, 10)
    if (gw * gap < 80 - 1e-6 || gw < 4 - 1e-6 || gw > leftW - 1e-6) return null
    const gx = x0 + clamp((leftW - gw) * 0.5, 0, Math.max(0, leftW - gw))
    const gang = PART(gx, z0 + mainD, gw, gap, 'gang')
    if (gang.w * gang.d < 80 - 1e-6) return null
    return {
      parts: [
        PART(x0, z0, w, mainD, 'main'), gang,
        PART(x0, z0 + mainD + gap, leftW, pavD, 'wing'),
        PART(x0 + leftW, z0 + mainD + gap, rightW, pavD, 'wing'),
      ],
    }
  }
  if (geom === 'courtyard') {
    const tF = P.tF ?? 0.3
    const t = Math.max(12, Math.min(w, d) * tF)
    if (w < 2 * t + 6 - 1e-6 || d < 2 * t + 6 - 1e-6) return null
    const innerW = w - 2 * t
    const innerD = d - 2 * t
    if (innerW * innerD < 16 - 1e-6) return null
    if (t * innerD < 80 - 1e-6) return null
    return {
      parts: [
        PART(x0, z0, w, t, 'main'),
        PART(x0, z0 + d - t, w, t, 'wing'),
        PART(x0, z0 + t, t, d - 2 * t, 'wing'),
        PART(x0 + w - t, z0 + t, t, d - 2 * t, 'wing'),
      ],
      courtyardLocal: rectLocal(x0 + t, z0 + t, innerW, innerD),
    }
  }
  return null
}

// Erzeugt einen vollstaendigen Grundriss fuer eine Layout-Typologie.
// `footprintLocal` ist die exakte aeussere Kontur (Vereinigung der Teile); bei
// `courtyard` ist die Huelle die aeussere Kontur inklusive umbautem Innenhof
// (footprintArea = builtArea + courtyardArea). Offene U-Ladehoefe sind keine
// Innenhoefe (courtyardLocal = null), sondern Freiflaeche ausserhalb der Huelle.
export function makeLayoutShape(layout, params, box) {
  const def = LAYOUT_DEFS[layout]
  if (!def) return null
  const geom = makeGeom(def.geom, params, box)
  if (!geom) return null
  const parts = geom.parts
  const builtArea = builtAreaOfParts(parts)
  let footprintLocal
  let courtyardLocal = geom.courtyardLocal || null
  if (courtyardLocal) {
    footprintLocal = rectLocal(box.x0, box.z0, box.w, box.d)
  } else {
    footprintLocal = unionOutline(parts)
    if (footprintLocal.length < 4) return null
  }
  return {
    shape: def.shape,
    layout,
    complex: true,
    parts,
    footprintLocal,
    courtyardLocal,
    builtArea,
  }
}

// Prueft die strengen Komplexregeln: 1 bis 4 Teile, kein Innenoverlap, ein
// Hauptteil >= 12 x 12 m, Neben-/Verbindungsteile >= 6 m breit (Gang >= 4 m),
// jeder Zusatzteil >= 80 m2, Zusammenhang ueber gemeinsame Wand >= 6 m oder
// Gang >= 4 m, exakte Vereinigung als Huelle, Hofbilanz.
export function validateComplexShape(shape) {
  if (!shape || !Array.isArray(shape.parts) || !shape.parts.length) return { ok: false, reason: 'keine Teile' }
  const parts = shape.parts
  if (parts.length > 4) return { ok: false, reason: 'mehr als 4 Teile' }
  if (shape.complex && parts.length > 1) {
    for (let i = 0; i < parts.length; i++) {
      for (let j = i + 1; j < parts.length; j++) {
        if (interiorOverlapRects(parts[i], parts[j])) return { ok: false, reason: 'Teile ueberlappen' }
      }
    }
    const mainIdx = parts.findIndex(p => p.role === 'main')
    if (mainIdx < 0) return { ok: false, reason: 'kein Hauptteil' }
    for (let i = 0; i < parts.length; i++) {
      const p = parts[i]
      const area = p.w * p.d
      if (i === mainIdx) {
        if (Math.min(p.w, p.d) < 12 - 1e-3) return { ok: false, reason: 'Hauptteil < 12 x 12 m' }
      } else {
        if (area < 80 - 1e-3) return { ok: false, reason: 'Zusatzteil < 80 m2' }
        if (p.role === 'gang') {
          if (Math.min(p.w, p.d) < 4 - 1e-3) return { ok: false, reason: 'Gang < 4 m breit' }
        } else if (Math.min(p.w, p.d) < 6 - 1e-3) {
          return { ok: false, reason: 'Nebenteil < 6 m breit' }
        }
      }
    }
    const conn = checkPartsConnectivity(parts)
    if (!conn.connected) return { ok: false, reason: 'Teile nicht verbunden' }
  }
  const union = unionOutline(parts)
  const unionArea = polygonArea(union)
  const fpArea = polygonArea(shape.footprintLocal)
  const built = builtAreaOfParts(parts)
  if (shape.courtyardLocal) {
    // Umbauter Innenhof: die Huelle ist die aeussere Kontur der Vereinigung
    // (Aussenkante ringfoermig angeordneter Teile), also builtArea + Hof.
    const ca = polygonArea(shape.courtyardLocal)
    if (Math.abs(fpArea - (built + ca)) > 1.5) return { ok: false, reason: 'Hofbilanz' }
    if (Math.abs(unionArea - (built + ca)) > 1.5) return { ok: false, reason: 'Teilvereinigung != Huelle' }
  } else if (Math.abs(fpArea - unionArea) > 1.5 || Math.abs(fpArea - built) > 1.5) {
    return { ok: false, reason: 'Huelle nicht exakte Vereinigung' }
  }
  return { ok: true, parts: parts.length, mainIndex: parts.findIndex(p => p.role === 'main') }
}

// Naeherungsfaktor Flaeche / Boxflaeche fuer die Groessenrechnung. Wird an
// einem grossen Referenzfeld bestimmt; der Generator korrigiert anschliessend
// mit der tatsaechlichen Flaeche.
export function layoutAreaFactor(layout, params) {
  for (const box of [{ x0: 0, z0: 0, w: 72, d: 58 }, { x0: 0, z0: 0, w: 58, d: 72 }, { x0: 0, z0: 0, w: 90, d: 70 }]) {
    const sh = makeLayoutShape(layout, params, box)
    if (sh) return clamp(sh.builtArea / (box.w * box.d), 0.12, 1)
  }
  return 0
}

// ---------------------------------------------------------------------------
// Typologien und Parameterlisten je Gebaeude-/Einrichtungsart
// ---------------------------------------------------------------------------
function hallParams(layout, rng) {
  switch (layout) {
    case 'hallL': return { cwF: 0.26 + rng() * 0.2, cdF: 0.26 + rng() * 0.28, side: rng() < 0.5 ? 0 : 1 }
    case 'hallT': return { barF: 0.42 + rng() * 0.2, stemF: 0.32 + rng() * 0.18, shift: 0.2 + rng() * 0.6 }
    case 'hallU': return { barF: 0.42 + rng() * 0.16, wingF: 0.22 + rng() * 0.14 }
    case 'hallStepped': return { splitF: 0.36 + rng() * 0.2, stepF: 0.32 + rng() * 0.32, alignF: rng(), side: rng() < 0.5 ? 0 : 1 }
    case 'hallTwin': return { splitF: 0.42 + rng() * 0.16 }
    case 'hallComplex': return { mainWF: 0.32 + rng() * 0.16, leftWF: 0.14 + rng() * 0.18, leftDF: 0.34 + rng() * 0.28, rightDF: 0.3 + rng() * 0.32, leftZ: rng(), rightZ: rng() }
    default: return {}
  }
}

function hallAspect(layout, rng) {
  switch (layout) {
    case 'hallL': return 1.35 + rng() * 0.55
    case 'hallT': return 1.4 + rng() * 0.5
    case 'hallU': return 1.35 + rng() * 0.45
    case 'hallStepped': return 1.5 + rng() * 0.7
    case 'hallTwin': return 1.4 + rng() * 0.6
    case 'hallComplex': return 1.4 + rng() * 0.8
    default: return 1.4 + rng() * 1.0
  }
}

function complexParams(rng) {
  const leftWF = rng() < 0.25 ? rng() * 0.18 : 0.12 + rng() * 0.22
  const mainWF = 0.32 + rng() * 0.22
  const rightWF = Math.max(0.1, 1 - mainWF - leftWF)
  return {
    mainWF, leftWF, rightWF,
    leftDF: 0.34 + rng() * 0.34, rightDF: 0.3 + rng() * 0.38,
    leftZ: rng(), rightZ: rng(),
  }
}

function facilityLayoutParams(layout, rng, typeInfo) {
  switch (layout) {
    case 'lWing': return { cwF: 0.26 + rng() * 0.2, cdF: 0.28 + rng() * 0.3, side: rng() < 0.5 ? 0 : 1 }
    case 'tWing': return { barF: 0.46 + rng() * 0.16, stemF: 0.32 + rng() * 0.16, shift: 0.25 + rng() * 0.5 }
    case 'uWing': return { barF: 0.44 + rng() * 0.14, wingF: 0.22 + rng() * 0.12 }
    case 'stepped': return { splitF: 0.36 + rng() * 0.2, stepF: 0.32 + rng() * 0.34, alignF: rng(), side: rng() < 0.5 ? 0 : 1 }
    case 'twin': return { splitF: 0.42 + rng() * 0.16 }
    case 'complex': return complexParams(rng)
    case 'campusWing': return complexParams(rng)
    case 'campusBasic': return { mainF: 0.44 + rng() * 0.12, gapF: 0.14 + rng() * 0.1, pavF: 0.58 + rng() * 0.24, align: Math.floor(rng() * 3), gangWF: 0.14 + rng() * 0.08 }
    case 'campusTwin': return { mainF: 0.44 + rng() * 0.12, gapF: 0.14 + rng() * 0.08, splitF: 0.38 + rng() * 0.18, gangWF: 0.14 + rng() * 0.08 }
    case 'courtyard': return { tF: 0.22 + rng() * 0.12 }
    default: return {}
  }
}

function facilityAspect(layout, rng, typeInfo) {
  const ft = typeInfo.facilityType
  if (ft === 'station') return layout === 'lWing' || layout === 'rect' ? 1.9 + rng() * 0.7 : 1.5 + rng() * 0.4
  if (ft === 'kindergarten') return 1.15 + rng() * 0.45
  if (ft === 'supermarket' || ft === 'mall') return 1.5 + rng() * 0.65
  if (ft === 'hospital' || ft === 'university') return 1.25 + rng() * 0.5
  if (layout === 'rect') return 1.25 + rng() * 0.55
  return 1.25 + rng() * 0.55
}

// Liefert eine deterministische, nach Funktion geordnete Kandidatenliste.
// Hallen: zuerst flexible/gestufte und beidseitig angebaute Grundrisse, dann
// L/T/U und Komplex, zuletzt Rechteck als einfacher Rueckfall. Einrichtungen:
// grosse Typen bevorzugen mehrteilige Komplexe, kleine Typen bleiben kompakt.
export function complexPreferences(typeInfo, targetBase, rng) {
  const out = []
  const add = (layout, params, aspect) => out.push({ layout, params, aspect })
  const isHallType = typeInfo.type === 'industrialHall' || typeInfo.type === 'warehouse'
  const ft = typeInfo.facilityType
  const isFacilityHall = ft === 'logisticsHub' || ft === 'industryPark'
  if (isHallType && (!ft || isFacilityHall)) {
    // Flexible, gestufte und beidseitig angebaute Grundrisse zuerst; die
    // einfachen Formen bleiben bevorzugt, wenn sie die Zielflaeche erreichen.
    add('hallStepped', { splitF: 0.38 + rng() * 0.14, stepF: 0.28 + rng() * 0.2, alignF: rng(), side: rng() < 0.5 ? 0 : 1 }, 1.8 + rng() * 0.8)
    add('hallStepped', { splitF: 0.44 + rng() * 0.16, stepF: 0.42 + rng() * 0.24, alignF: rng(), side: rng() < 0.5 ? 0 : 1 }, 1.8 + rng() * 0.8)
    add('hallL', hallParams('hallL', rng), hallAspect('hallL', rng))
    add('hallTwin', hallParams('hallTwin', rng), hallAspect('hallTwin', rng))
    add('hallComplex', complexParams(rng), 1.8 + rng() * 0.9)
    add('hallT', hallParams('hallT', rng), hallAspect('hallT', rng))
    add('hallU', hallParams('hallU', rng), hallAspect('hallU', rng))
    add('hallComplex', complexParams(rng), 1.8 + rng() * 0.9)
    add('hallRect', {}, hallAspect('hallRect', rng))
    return out
  }
  if (ft) {
    const big = targetBase >= 900
    const addLayout = layout => add(layout, facilityLayoutParams(layout, rng, typeInfo), facilityAspect(layout, rng, typeInfo))
    switch (ft) {
      case 'hospital':
      case 'university': {
        if (big) {
          addLayout('campusBasic')
          addLayout('campusTwin')
          // Verbundene Fluegel bevorzugt als Campus fuehren; dieselbe Geometrie
          // bleibt als komplexer Rueckfall erhalten.
          const wingP = complexParams(rng)
          const wingA = facilityAspect('campusWing', rng, typeInfo)
          add('campusWing', wingP, wingA)
          add('complex', wingP, wingA)
          addLayout('stepped')
          addLayout('complex')
          addLayout('tWing')
          addLayout('uWing')
          addLayout('lWing')
          addLayout('rect')
        } else {
          addLayout('uWing')
          addLayout('lWing')
          addLayout('rect')
        }
        break
      }
      case 'school': {
        if (targetBase >= 600) {
          addLayout('campusBasic')
          const schoolWingP = complexParams(rng)
          const schoolWingA = facilityAspect('campusWing', rng, typeInfo)
          add('campusWing', schoolWingP, schoolWingA)
          add('complex', schoolWingP, schoolWingA)
          addLayout('stepped')
          addLayout('lWing')
          if (targetBase >= 450) addLayout('uWing')
          addLayout('rect')
        } else {
          addLayout('lWing')
          addLayout('uWing')
          addLayout('rect')
        }
        break
      }
      case 'kindergarten': {
        addLayout('lWing')
        addLayout('stepped')
        addLayout('rect')
        break
      }
      case 'station': {
        addLayout('lWing')
        addLayout('stepped')
        if (targetBase >= 600) addLayout('tWing')
        addLayout('complex')
        addLayout('rect')
        break
      }
      case 'administration': {
        if (targetBase >= 800) addLayout('courtyard')
        addLayout('uWing')
        addLayout('lWing')
        addLayout('stepped')
        if (targetBase >= 600) addLayout('complex')
        addLayout('rect')
        break
      }
      case 'supermarket': {
        addLayout('rect')
        addLayout('lWing')
        addLayout('stepped')
        break
      }
      case 'mall': {
        addLayout('rect')
        addLayout('stepped')
        addLayout('lWing')
        addLayout('complex')
        break
      }
      default: {
        addLayout('rect')
        addLayout('lWing')
      }
    }
    return out.slice(0, 9)
  }
  add('rect', {}, 1.5)
  return out
}

// --- Adaptive zusammenhaengende Komplexe fuer unregelmaessige Baufenster ---
// Rastert das nutzbare Baufenster (inkl. Abstaenden und optional Dienstband),
// waehlt das groesste eingepasste Rechteck und ergaenzt bis zu drei
// angrenzende Fluegel mit gemeinsamer Wand >= 6 m. Alle Teile bleiben
// achsenparallel im Rahmen; die Huelle ist die exakte Vereinigung.
// Reine Raster- und Einpasslogik (aus building-generator.js hierher verschoben):
// nutzt nur Baufenster-, Grundstuecks- und Dienstbanddaten sowie die
// Geometriehelfer dieses Moduls; keine Generator- oder DOM-Abhaengigkeiten.
function minDistanceToEdges(p, edges) {
  let best = Infinity
  for (let i = 0; i < edges.length; i++) {
    const d = distancePointToSegment(p, edges[i].a, edges[i].b).distance
    if (d < best) best = d
  }
  return best
}

function polygonEdgesOf(poly) {
  const out = []
  for (let i = 0; i < poly.length; i++) out.push({ a: poly[i], b: poly[(i + 1) % poly.length] })
  return out
}

function largestGridRect(free, nx, nz, minDim = 1) {
  const heights = new Int32Array(nx)
  let best = null
  const minSide = Math.max(3, minDim)
  for (let iz = 0; iz < nz; iz++) {
    for (let ix = 0; ix < nx; ix++) heights[ix] = free[iz * nx + ix] ? heights[ix] + 1 : 0
    const st = []
    for (let ix = 0; ix <= nx; ix++) {
      const h = ix < nx ? heights[ix] : 0
      let start = ix
      while (st.length && st[st.length - 1].h > h) {
        const top = st.pop()
        const height = top.h
        const width = ix - top.start
        const area = height * width
        if (height >= minSide && width >= minSide && (!best || area > best.area)) {
          best = { ix0: top.start, ix1: ix - 1, iz0: iz - height + 1, iz1: iz, area }
        }
        start = top.start
      }
      if (!st.length || st[st.length - 1].h < h) st.push({ h, start })
    }
  }
  return best
}

function removeGridRect(free, nx, c) {
  for (let iz = c.iz0; iz <= c.iz1; iz++) for (let ix = c.ix0; ix <= c.ix1; ix++) free[iz * nx + ix] = 0
}

function adaptiveGrid(parcel, local, spec, opts, band) {
  const envB = local.envBounds
  const spanX = envB.maxX - envB.minX
  const spanZ = envB.maxZ - envB.minZ
  if (spanX < 14 || spanZ < 14) return null
  const approx = Math.sqrt((spanX * spanZ) / 5200)
  // Feineres Raster (statt bis 1,5 m): dickere Schnitte am Baufensterrand
  // kosten sonst 3-5 % Flaeche und draengen Hallen unter die 60-%-Schwelle.
  let g = clamp(Math.max(1.0, Math.min(1.15, approx)), 1.0, 1.15)
  if (Math.floor(spanX / g) * Math.floor(spanZ / g) > 11000) g = Math.sqrt((spanX * spanZ) / 11000)
  const nx = Math.floor(spanX / g)
  const nz = Math.floor(spanZ / g)
  if (nx < 4 || nz < 4 || nx * nz > 12000) return null
  const xOrigin = envB.minX + (spanX - nx * g) / 2
  const zOrigin = envB.minZ + (spanZ - nz * g) / 2
  const frontSetback = Math.max(1.15, spec.frontSetback || 1.2)
  const sideSetback = Math.max(0.27, spec.sideSetback || 0.5)
  const frontEdges = local.frontEdgesLocal && local.frontEdgesLocal.length ? local.frontEdgesLocal : null
  const allEdges = local.parcelEdges
  const bandPoly = band ? rectPoly(band.rect) : null
  const bandEdges = band ? polygonEdgesOf(bandPoly) : null
  const free = new Uint8Array(nx * nz)
  const half = g / 2
  for (let iz = 0; iz < nz; iz++) {
    for (let ix = 0; ix < nx; ix++) {
      const cx = xOrigin + (ix + 0.5) * g
      const cz = zOrigin + (iz + 0.5) * g
      // Zellenecken muessen im Baufenster und Grundstueck liegen; so bleibt
      // jede spaetere Rechteckkante sicher innerhalb der Grenzen.
      // Geprueft werden die echten Zellenecken (nicht eingerueckte Punkte),
      // denn die Teile des adaptiven Grundrisses reichen bis zu diesen Ecken.
      // 2 cm Sicherheitsabstand zu Baufenster, Grundstueck und Abstaenden
      // haelt die strenge 1,2-cm-Pruefung nach der Welt-Rundung sicher ein.
      const corners = [
        { x: cx - half, z: cz - half },
        { x: cx + half, z: cz - half },
        { x: cx + half, z: cz + half },
        { x: cx - half, z: cz + half },
      ]
      const mids = [
        { x: cx, z: cz - half }, { x: cx + half, z: cz },
        { x: cx, z: cz + half }, { x: cx - half, z: cz },
      ]
      const safeInside = (p, poly) => pointInPolygon(p, poly) && pointToPolygonEdgesDistance(p, poly).distance > 0.02
      let ok = safeInside({ x: cx, z: cz }, local.envLocal)
      if (ok) for (const p of corners) {
        if (!safeInside(p, local.envLocal) || !safeInside(p, local.parcelLocal)) { ok = false; break }
      }
      if (ok) for (const p of mids) {
        if (!safeInside(p, local.envLocal)) { ok = false; break }
      }
      if (!ok) continue
      const center = { x: cx, z: cz }
      const diag = half * 1.42 + 0.15
      const frontMin = frontSetback + 0.02
      const sideMin = sideSetback + 0.02
      if (frontEdges) {
        const fd = minDistanceToEdges(center, frontEdges)
        if (fd < frontMin) continue
        if (fd < frontMin + diag) {
          let cornerOk = true
          for (const p of corners) if (minDistanceToEdges(p, frontEdges) < frontMin) { cornerOk = false; break }
          if (!cornerOk) continue
        }
      } else if (cz < frontMin + diag) {
        let cornerOk = true
        for (const p of corners) if (p.z < frontMin) { cornerOk = false; break }
        if (!cornerOk) continue
      }
      const sd = minDistanceToEdges(center, allEdges)
      if (sd < sideMin) continue
      if (sd < sideMin + diag) {
        let cornerOk = true
        for (const p of corners) if (minDistanceToEdges(p, allEdges) < sideMin) { cornerOk = false; break }
        if (!cornerOk) continue
      }
      if (bandPoly) {
        if (pointInPolygon({ x: cx, z: cz }, bandPoly)) continue
        let near = false
        for (const be of bandEdges) {
          if (distancePointToSegment({ x: cx, z: cz }, be.a, be.b).distance < half + 0.02) { near = true; break }
        }
        if (near) continue
      }
      if (local.accessLocal && Math.hypot(cx - local.accessLocal.x, cz - local.accessLocal.z) < 0.75) continue
      free[iz * nx + ix] = 1
    }
  }
  return { free, nx, nz, g, xOrigin, zOrigin }
}

function bestAttachedWing(free, nx, nz, partsCells, g, remainingCells, limits) {
  const minWall = Math.ceil(limits.minWall / g - 1e-6)
  const minWidth = Math.ceil(limits.minWidth / g - 1e-6)
  const minArea = Math.ceil(limits.minArea / (g * g) - 1e-6)
  let best = null
  const consider = (cell, wallCells) => {
    const wCells = cell.ix1 - cell.ix0 + 1
    const dCells = cell.iz1 - cell.iz0 + 1
    const depth = Math.min(wCells, dCells)
    if (depth < minWidth) return
    let c = cell
    let area = wCells * dCells
    if (area > remainingCells) {
      // Flaeche auf das verbleibende Ziel kuerzen: erst Tiefe, dann Laenge.
      const spanningAlongX = wallCells === wCells && wCells >= minWall
      if (spanningAlongX) {
        const nd = Math.floor(remainingCells / wCells)
        if (nd < minWidth) return
        c = { ...cell, iz1: cell.iz0 + nd - 1 }
      } else {
        const nl = Math.floor(remainingCells / dCells)
        if (nl < minWall) return
        c = { ...cell, ix1: cell.ix0 + nl - 1 }
      }
      const nw = c.ix1 - c.ix0 + 1
      const nh = c.iz1 - c.iz0 + 1
      if (Math.min(nw, nh) < minWidth || Math.max(nw, nh) < minWall) return
      area = nw * nh
    }
    if (area < minArea || area > remainingCells) return
    if (!best || area > best.area || (area === best.area && wallCells > best.wallCells)) {
      best = { cell: c, area, wallCells }
    }
  }
  const addHorizontal = (p, dir) => {
    const len = p.iz1 - p.iz0 + 1
    const runs = new Int32Array(len)
    for (let k = 0; k < len; k++) {
      const iz = p.iz0 + k
      let ix = dir > 0 ? p.ix1 + 1 : p.ix0 - 1
      let run = 0
      while (ix >= 0 && ix < nx && free[iz * nx + ix]) { run++; ix += dir }
      runs[k] = run
    }
    for (let a = 0; a < len; a++) {
      let minRun = Infinity
      for (let b = a; b < len; b++) {
        if (runs[b] < minRun) minRun = runs[b]
        const span = b - a + 1
        if (span < minWall || minRun < minWidth) continue
        const depth = Math.min(minRun, Math.floor(remainingCells / span))
        if (depth < minWidth) continue
        const iz0 = p.iz0 + a, iz1 = iz0 + span - 1
        const cell = dir > 0
          ? { ix0: p.ix1 + 1, ix1: p.ix1 + depth, iz0, iz1 }
          : { ix0: p.ix0 - depth, ix1: p.ix0 - 1, iz0, iz1 }
        consider(cell, span)
      }
    }
  }
  const addVertical = (p, dir) => {
    const len = p.ix1 - p.ix0 + 1
    const runs = new Int32Array(len)
    for (let k = 0; k < len; k++) {
      const ix = p.ix0 + k
      let iz = dir > 0 ? p.iz1 + 1 : p.iz0 - 1
      let run = 0
      while (iz >= 0 && iz < nz && free[iz * nx + ix]) { run++; iz += dir }
      runs[k] = run
    }
    for (let a = 0; a < len; a++) {
      let minRun = Infinity
      for (let b = a; b < len; b++) {
        if (runs[b] < minRun) minRun = runs[b]
        const span = b - a + 1
        if (span < minWall || minRun < minWidth) continue
        const depth = Math.min(minRun, Math.floor(remainingCells / span))
        if (depth < minWidth) continue
        const ix0 = p.ix0 + a, ix1 = ix0 + span - 1
        const cell = dir > 0
          ? { ix0, ix1, iz0: p.iz1 + 1, iz1: p.iz1 + depth }
          : { ix0, ix1, iz0: p.iz0 - depth, iz1: p.iz0 - 1 }
        consider(cell, span)
      }
    }
  }
  for (const p of partsCells) {
    addHorizontal(p, 1)
    addHorizontal(p, -1)
    addVertical(p, 1)
    addVertical(p, -1)
  }
  return best
}

export function adaptiveComplexShapes(parcel, frame, local, typeInfo, spec, opts, band) {
  const grid = adaptiveGrid(parcel, local, spec, opts, band)
  if (!grid) return []
  const { free, nx, nz, g, xOrigin, zOrigin } = grid
  const targetGoal = Math.min(opts.targetBase, opts.effectiveMax, opts.coverageCap, opts.hardCap || Infinity)
  const targetCells = Math.floor(targetGoal / (g * g) - 1e-6)
  const minCells = Math.ceil(Math.max(80, Math.min(opts.minBuiltFloor || 0, targetGoal * 0.96)) / (g * g) - 1e-6)
  if (targetCells < 100) return []
  const minMainCells = Math.ceil(12 / g - 1e-6)
  let main = largestGridRect(free, nx, nz, minMainCells)
  let mainQualifies = !!main
  if (!main) {
    main = largestGridRect(free, nx, nz, 1)
    if (!main) return []
  }
  const partsCells = []
  if (main.area >= targetCells) {
    // Groesstes Rechteck auf das Ziel kuerzen (keine kuenstliche Vergroesserung).
    let w = main.ix1 - main.ix0 + 1, d = main.iz1 - main.iz0 + 1
    if (w * d > targetCells) {
      d = Math.max(1, Math.floor(targetCells / w))
      if (w * d > targetCells) w = Math.floor(targetCells / d)
    }
    if (w < Math.ceil(12 / g) || d < Math.ceil(12 / g)) {
      // Ein einzelnes Rechteck darf kompakt sein; fuer mehrteilige Komplexe
      // muss der Hauptteil 12 x 12 m erreichen.
      if (!mainQualifies) return []
    }
    partsCells.push({ ix0: main.ix0, ix1: main.ix0 + w - 1, iz0: main.iz0, iz1: main.iz0 + d - 1 })
  } else {
    partsCells.push(main)
    removeGridRect(free, nx, main)
    let builtCells = main.area
    const maxParts = typeInfo.facilityType === 'kindergarten' ? 2 : 4
    if (mainQualifies) while (partsCells.length < maxParts && builtCells < targetCells * 0.985) {
      const rem = targetCells - builtCells
      if (rem * g * g < 80) break
      const wing = bestAttachedWing(free, nx, nz, partsCells, g, rem, { minWall: 6, minWidth: 6, minArea: 80 })
      if (!wing) break
      partsCells.push(wing.cell)
      removeGridRect(free, nx, wing.cell)
      builtCells += wing.area
    }
  }
  if (partsCells.length < 1) return []
  const parts = partsCells.map((c, idx) => ({
    x0: xOrigin + c.ix0 * g, z0: zOrigin + c.iz0 * g,
    w: (c.ix1 - c.ix0 + 1) * g, d: (c.iz1 - c.iz0 + 1) * g,
    role: idx === 0 ? 'main' : 'wing',
  }))
  const builtArea = builtAreaOfParts(parts)
  if (builtArea < Math.min(opts.minBuiltFloor || 0, opts.targetBase * 0.5) - 0.01 && builtArea < minCells * g * g * 0.99 && parts.length < 2) return []
  const isHall = typeInfo.type === 'industrialHall' || typeInfo.type === 'warehouse' ||
    (typeInfo.facilityType && (typeInfo.facilityType === 'logisticsHub' || typeInfo.facilityType === 'industryPark'))
  let layoutName, shapeName
  const adaptiveCampus = !isHall && parts.length >= 2 &&
    (typeInfo.facilityType === 'hospital' || typeInfo.facilityType === 'university' || typeInfo.facilityType === 'school')
  if (parts.length === 1) {
    layoutName = isHall ? 'hallRect' : 'rect'
    shapeName = 'rect'
  } else if (adaptiveCampus) {
    // Geknickte/keilfoermige Baufenster: verbundene Haupt- und Fluegelteile
    // als Campus (gemeinsame Wand >= 6 m statt starrem Gang-Raster).
    layoutName = 'campusWing'
    shapeName = 'campus'
  } else if (parts.length === 2) {
    layoutName = isHall ? 'hallStepped' : (typeInfo.facilityType === 'kindergarten' ? 'lWing' : 'stepped')
    shapeName = 'lShape'
  } else {
    layoutName = isHall ? 'hallComplex' : 'complex'
    shapeName = 'uShape'
  }
  const footprintLocal = unionOutline(parts)
  if (!footprintLocal || footprintLocal.length < 4) return []
  return [{
    shape: shapeName, layout: layoutName, parts, footprintLocal, courtyardLocal: null,
    builtArea, complex: true, adaptive: true,
  }]
}

export { polygonBoundingBox, pointToPolygonEdgesDistance }
