// CityGen 1.2: Organische Gebaeudeplatzierung und Stadtbebauung.
//
// Additive Planungsschicht auf dem bestehenden Stadtmodell (Stadtgenerierung
// 1.0.0) und dem Grundstuecksplan (Parcel-Plan 1.1). Die Grundstuecke selbst
// werden NICHT veraendert. Fuer jedes bebaubare Grundstueck (utility 'building'
// oder 'facility') wird ein Gebaeude erzeugt, dessen Baukoerper vollstaendig
// innerhalb des Grundstuecks (und innerhalb des Baufensters) liegen.
//
// Aufbau je Gebaeude:
//   - parts:      rechteckige Baukoerper (lokales Grundstuecksraster, an der
//                 Strassenfront ausgerichtet) als eigene Polygone
//   - footprint:  aeussere Gebaeudehuelle (z. B. L-, T-, U-Form, Blockrand mit
//                 Innenhof oder Campus-Huelle) als eigenes Polygon
//   - courtyard:  Innenhof / offener Hof (Flaeche innerhalb der Huelle, die
//                 nicht ueberbaut ist) als eigenes Polygon
//   - parking:    Parkflaeche (eigenes Polygon, nicht ueberbaut)
//   - driveway:   Zufahrt von der Grundstuecksfront (eigenes Polygon)
// Grundstuecksflaeche (parcel.polygon), Baufenster (parcel.envelope) und
// Gebaeudeflaechen bleiben getrennte Daten und Geometrien.
//
// Reine Datenlogik ohne Three.js/DOM/Spielbezug; deterministisch je Seed.
import { createRng } from '../core/rng.js'
import { deriveSeed } from '../city/city-parameters.js'
import {
  clamp,
  lerp,
  polygonArea,
  polygonCentroid,
  polygonBoundingBox,
  pointInPolygon,
  distancePointToSegment,
  pointToPolygonEdgesDistance,
  convexHull,
} from '../city/geometry.js'
import { attachParcelPlan, FACILITY_TYPES } from '../parcels/parcel-generator.js'

export const BUILDING_PLAN_VERSION = 'building-plan-1.2'
export const BUILDING_PLAN_ID = 'ruhrcity-buildings-1.2'

// Gebaeudetypen (Anforderung: Einfamilienhaeuser, Mehrfamilienhaeuser,
// Wohnbloecke, Buerogebaeude, Geschaefte, Supermaerkte, Industriehallen,
// Lagerhallen und oeffentliche Gebaeude).
export const BUILDING_TYPES = Object.freeze({
  singleFamilyHouse: Object.freeze({ label: 'Einfamilienhaus', category: 'residential', color: '#e7c9a0' }),
  apartmentHouse: Object.freeze({ label: 'Mehrfamilienhaus', category: 'residential', color: '#d2b08a' }),
  apartmentBlock: Object.freeze({ label: 'Wohnblock', category: 'residential', color: '#c2ae96' }),
  officeBuilding: Object.freeze({ label: 'Bürogebäude', category: 'commercial', color: '#8fa6bd' }),
  shop: Object.freeze({ label: 'Geschäft', category: 'commercial', color: '#c9b79c' }),
  supermarket: Object.freeze({ label: 'Supermarkt', category: 'retail', color: '#d8d2c6' }),
  industrialHall: Object.freeze({ label: 'Industriehalle', category: 'industrial', color: '#9aa7b2' }),
  warehouse: Object.freeze({ label: 'Lagerhalle', category: 'logistics', color: '#b8bcc0' }),
  publicBuilding: Object.freeze({ label: 'Öffentliches Gebäude', category: 'public', color: '#e0d2b8' }),
})
export const BUILDING_TYPE_ORDER = Object.freeze(Object.keys(BUILDING_TYPES))

export const PUBLIC_BUILDING_SUBTYPES = Object.freeze({
  university: 'Universität',
  hospital: 'Krankenhaus',
  school: 'Schule',
  kindergarten: 'Kindergarten',
  station: 'Bahnhof',
  administration: 'Verwaltung',
})

// Zonen- und typabhaengige Platzierungsregeln.
// aspect: Breite (parallel zur Strasse) zu Tiefe; fill: Anteil des zulaessigen
// Baufensters (maxFootprintArea), der als Bauflaeche angestrebt wird;
// frontSetback/sideSetback: gewuenschte Abstaende zur Grundstuecksgrenze
// (Rueckfall auf das Baufenster in der kompakten Stufe);
// parkingDepth: im Vorfeld reservierte Tiefe fuer Parkflaechen (nur Stufe A).
const TYPE_SPECS = Object.freeze({
  singleFamilyHouse: Object.freeze({ aspect: [1.0, 1.55], maxAspect: 2.6, fill: [0.62, 0.9], minArea: 50, maxArea: 160, frontSetback: 4.5, sideSetback: 2.4, minPartDim: 4.2, parkingDepth: 0, parking: 'optional', driveway: 'always', storeyHeight: 2.95, roof: 'gabled' }),
  apartmentHouse: Object.freeze({ aspect: [1.15, 1.75], maxAspect: 4.0, fill: [0.68, 0.92], minArea: 110, maxArea: 520, frontSetback: 3.4, sideSetback: 2.4, minPartDim: 4.5, parkingDepth: 0, parking: 'optional', driveway: 'often', storeyHeight: 3.0, roof: 'mixed' }),
  apartmentBlock: Object.freeze({ aspect: [1.1, 1.65], maxAspect: 4.6, fill: [0.72, 0.94], minArea: 200, maxArea: 1800, frontSetback: 2.6, sideSetback: 2.0, minPartDim: 4.5, parkingDepth: 0, parking: 'optional', driveway: 'often', storeyHeight: 3.25, roof: 'flat' }),
  officeBuilding: Object.freeze({ aspect: [1.15, 1.8], maxAspect: 4.6, fill: [0.7, 0.94], minArea: 160, maxArea: 2200, frontSetback: 2.4, sideSetback: 1.8, minPartDim: 4.8, parkingDepth: 4.5, parking: 'preferred', driveway: 'often', storeyHeight: 3.65, roof: 'flat' }),
  shop: Object.freeze({ aspect: [1.25, 2.1], maxAspect: 5.5, fill: [0.68, 0.92], minArea: 110, maxArea: 3600, frontSetback: 2.4, sideSetback: 1.8, minPartDim: 4.8, parkingDepth: 5.5, parking: 'preferred', driveway: 'often', storeyHeight: 3.9, roof: 'flat' }),
  supermarket: Object.freeze({ aspect: [1.45, 2.3], maxAspect: 5.5, fill: [0.74, 0.93], minArea: 320, maxArea: 2600, frontSetback: 4.6, sideSetback: 3.0, minPartDim: 5.5, parkingDepth: 9.5, parking: 'required', driveway: 'always', storeyHeight: 5.6, roof: 'flat' }),
  industrialHall: Object.freeze({ aspect: [1.35, 2.25], maxAspect: 8.0, fill: [0.72, 0.93], minArea: 380, maxArea: 5200, frontSetback: 5.0, sideSetback: 3.4, minPartDim: 5.5, parkingDepth: 7.0, parking: 'required', driveway: 'always', storeyHeight: 7.2, roof: 'flat' }),
  warehouse: Object.freeze({ aspect: [1.5, 2.6], maxAspect: 8.5, fill: [0.74, 0.94], minArea: 520, maxArea: 6500, frontSetback: 5.8, sideSetback: 3.8, minPartDim: 5.8, parkingDepth: 9.0, parking: 'required', driveway: 'always', storeyHeight: 8.0, roof: 'flat' }),
  publicBuilding: Object.freeze({ aspect: [1.2, 1.9], maxAspect: 6.0, fill: [0.66, 0.9], minArea: 140, maxArea: 4200, frontSetback: 3.4, sideSetback: 2.8, minPartDim: 4.8, parkingDepth: 5.0, parking: 'preferred', driveway: 'always', storeyHeight: 3.6, roof: 'flat' }),
})

const TYPE_MIN_AREA = Object.freeze({
  singleFamilyHouse: 50,
  apartmentHouse: 110,
  apartmentBlock: 220,
  officeBuilding: 170,
  shop: 120,
  supermarket: 340,
  industrialHall: 380,
  warehouse: 560,
  publicBuilding: 260,
})

const SUBTYPE_SPECS = Object.freeze({
  university: Object.freeze({ minArea: 520, storeyHeight: 3.95, aspect: [1.15, 1.85], fill: [0.62, 0.86], parkingDepth: 6.0, frontSetback: 4.2, sideSetback: 3.2 }),
  hospital: Object.freeze({ minArea: 540, storeyHeight: 3.8, aspect: [1.15, 1.85], fill: [0.64, 0.88], parkingDepth: 6.5, frontSetback: 4.0, sideSetback: 3.0 }),
  school: Object.freeze({ minArea: 270, storeyHeight: 3.55, aspect: [1.25, 2.0], fill: [0.62, 0.86], parkingDepth: 4.5, frontSetback: 3.6, sideSetback: 2.8 }),
  kindergarten: Object.freeze({ minArea: 130, storeyHeight: 3.35, aspect: [1.1, 1.7], fill: [0.58, 0.82], parkingDepth: 3.5, frontSetback: 3.2, sideSetback: 2.5 }),
  station: Object.freeze({ minArea: 330, storeyHeight: 5.4, aspect: [1.9, 3.1], fill: [0.66, 0.88], parkingDepth: 5.0, frontSetback: 3.0, sideSetback: 2.6 }),
  administration: Object.freeze({ minArea: 240, storeyHeight: 3.65, aspect: [1.15, 1.75], fill: [0.68, 0.9], parkingDepth: 4.5, frontSetback: 2.8, sideSetback: 2.2 }),
  retailMall: Object.freeze({ minArea: 760, storeyHeight: 5.0, aspect: [1.45, 2.2], fill: [0.7, 0.9], parkingDepth: 10.0, frontSetback: 4.8, sideSetback: 3.2 }),
  logisticsHub: Object.freeze({ minArea: 840, storeyHeight: 8.6, aspect: [1.5, 2.5], fill: [0.74, 0.93], parkingDepth: 9.5, frontSetback: 5.8, sideSetback: 3.8 }),
  industryPark: Object.freeze({ minArea: 340, storeyHeight: 7.4, aspect: [1.35, 2.2], fill: [0.7, 0.92], parkingDepth: 7.0, frontSetback: 5.0, sideSetback: 3.4 }),
})

const WALL_PALETTES = Object.freeze({
  singleFamilyHouse: ['#e7c9a0', '#d9b38c', '#f0dcc0', '#c9a37f', '#e3d2b8'],
  apartmentHouse: ['#d6b690', '#c9a27e', '#e2c7a5', '#cdb59b'],
  apartmentBlock: ['#c7b299', '#b8a48e', '#d4c0a8', '#b7b0a4'],
  officeBuilding: ['#8fa6bd', '#7d96b0', '#9db2c6', '#a7b7c4'],
  shop: ['#c9b79c', '#b9a58c', '#d8c5a8', '#a8b4c2'],
  supermarket: ['#d8d2c6', '#c9c4b8', '#e3ded2', '#cfd3d6'],
  industrialHall: ['#9aa7b2', '#8d9aa6', '#a9b3ba', '#8a949c'],
  warehouse: ['#b8bcc0', '#a9aeb3', '#c4c7ca', '#b2b6ba'],
  publicBuilding: ['#e0d2b8', '#d6c7ac', '#e6dcc8', '#cdbfa6'],
})

const ROOF_PALETTES = Object.freeze({
  singleFamilyHouse: ['#9c4a3c', '#7a3b32', '#5b4a44', '#8a5a44'],
  apartmentHouse: ['#8b4338', '#6f4a40', '#514b4a'],
  apartmentBlock: ['#5a5652', '#4c4a48', '#605a54'],
  officeBuilding: ['#4b5a6b', '#3f4c5a', '#56636f'],
  shop: ['#55504b', '#494540', '#5e5953'],
  supermarket: ['#7a4a44', '#5c5a58', '#6a6460'],
  industrialHall: ['#64707a', '#58636b', '#6f7a82'],
  warehouse: ['#7a8086', '#6b7075', '#82878b'],
  publicBuilding: ['#7b5a4a', '#5a5e66', '#8a6a50', '#4f5560'],
})

const GLASS_COLORS = Object.freeze({
  residential: '#3d4d5c',
  commercial: '#3a5872',
  retail: '#40607a',
  industrial: '#51687a',
  logistics: '#586d7c',
  public: '#3e5870',
})

// ---------------------------------------------------------------------------
// Kleine Helfer
// ---------------------------------------------------------------------------
function mkRng(seed) {
  const r = createRng(seed)
  return () => r.next()
}

function round2(v) {
  return Math.round(v * 100) / 100
}

function round1(v) {
  return Math.round(v * 10) / 10
}

function hashText(text, hash = 0x811c9dc5) {
  let h = hash >>> 0
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i)
    h = Math.imul(h, 16777619) >>> 0
  }
  return h >>> 0
}

// Geometrie in lokalen Grundstueckskoordinaten (x = entlang der Strasse,
// z = Tiefe ab Strassenfront nach innen; die Frontlinie liegt bei z = 0).
function rectLocal(x0, z0, w, d) {
  return [
    { x: x0, z: z0 },
    { x: x0 + w, z: z0 },
    { x: x0 + w, z: z0 + d },
    { x: x0, z: z0 + d },
  ]
}

function rectCornersLocal(r) {
  return rectLocal(r.x0, r.z0, r.w, r.d)
}

function localSamples(poly, step = 1.5) {
  const out = []
  for (let i = 0; i < poly.length; i++) {
    const a = poly[i]
    const b = poly[(i + 1) % poly.length]
    out.push(a)
    const len = Math.hypot(b.x - a.x, b.z - a.z)
    const n = Math.max(1, Math.ceil(len / step))
    for (let k = 1; k < n; k++) {
      const t = k / n
      out.push({ x: a.x + (b.x - a.x) * t, z: a.z + (b.z - a.z) * t })
    }
  }
  return out
}

function properCross(a, b, c, d) {
  const rx = b.x - a.x
  const rz = b.z - a.z
  const sx = d.x - c.x
  const sz = d.z - c.z
  const den = rx * sz - rz * sx
  if (Math.abs(den) < 1e-9) return false
  const t = ((c.x - a.x) * sz - (c.z - a.z) * sx) / den
  const u = ((c.x - a.x) * rz - (c.z - a.z) * rx) / den
  return t > 1e-4 && t < 1 - 1e-4 && u > 1e-4 && u < 1 - 1e-4
}

// Punkt innerhalb oder auf dem Rand eines Polygons (toleranter Rand).
function pointInsideOrOn(p, poly) {
  return pointInPolygon(p, poly) || pointToPolygonEdgesDistance(p, poly).distance < 0.06
}

// Echte innere Ueberlappung zweier einfacher Polygone; gemeinsame Kanten
// (z. B. aneinanderliegende Fluegel eines Wohnblocks) gelten nicht als
// Ueberlappung.
function interiorOverlap(a, b) {
  const ba = polygonBoundingBox(a)
  const bb = polygonBoundingBox(b)
  if (ba.maxX < bb.minX - 1e-4 || bb.maxX < ba.minX - 1e-4 || ba.maxZ < bb.minZ - 1e-4 || bb.maxZ < ba.minZ - 1e-4) return false
  for (let i = 0; i < a.length; i++) {
    for (let j = 0; j < b.length; j++) {
      if (properCross(a[i], a[(i + 1) % a.length], b[j], b[(j + 1) % b.length])) return true
    }
  }
  const ca = polygonCentroid(a)
  const cb = polygonCentroid(b)
  if (pointInPolygon(ca, b) || pointInPolygon(cb, a)) return true
  return false
}

// Abstand eines lokalen Punktes zu den Nicht-Front-Kanten des Grundstuecks.
function distanceToNonFrontEdges(p, edges, side) {
  for (let i = 0; i < edges.length; i++) {
    const e = edges[i]
    if (distancePointToSegment(p, e.a, e.b).distance < side - 0.02) return false
  }
  return true
}

// Lokales Frame einer Grundstueckskante: U zeigt entlang der Kante, V
// (lokales z) zeigt ins Grundstuecksinnere. Bevorzugt werden Strassenfronten;
// bei stark schraegen Grundstuecken wird die Kante gewaehlt, entlang der das
// Baufenster am besten ausgerichtet ist (maximale Fuellung der Bounding-Box,
// mit Bonus fuer echte Strassenfronten). So bleiben Gebaeude an Grundstuecks-
// und Strassenkanten orientiert, auch wenn die Frontkante kurz ist.
function frameFromEdge(a, b, len, meta, center, poly) {
  const ux = (b.x - a.x) / len
  const uz = (b.z - a.z) / len
  let nx = -uz
  let nz = ux
  if ((center.x - a.x) * nx + (center.z - a.z) * nz < 0) {
    nx = -nx
    nz = -nz
  }
  let frontEdgeIndex = -1
  for (let i = 0; i < poly.length; i++) {
    const p = poly[i]
    const q = poly[(i + 1) % poly.length]
    if (distancePointToSegment(a, p, q).distance < 0.08 && distancePointToSegment(b, p, q).distance < 0.08) {
      frontEdgeIndex = i
      break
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
  return { origin: { x: a.x, z: a.z }, u: { x: ux, z: uz }, v: { x: nx, z: nz }, len, roadId: meta.roadId || null, roadName: meta.roadName || '', roadClass: meta.roadClass || null, isFrontage: !!meta.isFrontage, frontEdgeIndex, toLocal, toWorld, angle: Math.atan2(-uz, ux) }
}

function frontFrame(parcel) {
  const poly = parcel.polygon
  const center = parcel.centroid || polygonCentroid(poly)
  const cands = []
  const seen = new Set()
  const addCand = (a, b, meta) => {
    if (!a || !b) return
    const len = Math.hypot(b.x - a.x, b.z - a.z)
    if (len < 0.5) return
    const key = [Math.round(a.x * 10), Math.round(a.z * 10), Math.round(b.x * 10), Math.round(b.z * 10)].sort((x, y) => x - y).join(':')
    const revKey = [Math.round(b.x * 10), Math.round(b.z * 10), Math.round(a.x * 10), Math.round(a.z * 10)].sort((x, y) => x - y).join(':')
    if (seen.has(key) || seen.has(revKey)) {
      if (meta.isFrontage) {
        const existing = cands.find(c => c.key === key || c.key === revKey)
        if (existing) existing.isFrontage = true
      }
      return
    }
    const entry = { a, b, len, roadId: meta.roadId || null, roadName: meta.roadName || '', roadClass: meta.roadClass || null, isFrontage: !!meta.isFrontage, key, revKey }
    cands.push(entry)
    seen.add(key)
    seen.add(revKey)
  }
  const frontEdges = (parcel.frontage && Array.isArray(parcel.frontage.edges)) ? parcel.frontage.edges : []
  for (const e of frontEdges) {
    if (e && e.a && e.b && Number.isFinite(e.a.x) && Number.isFinite(e.b.x)) addCand(e.a, e.b, { isFrontage: true, roadId: e.roadId, roadName: e.roadName, roadClass: e.roadClass })
  }
  for (let i = 0; i < poly.length; i++) {
    const a = poly[i]
    const b = poly[(i + 1) % poly.length]
    if (Math.hypot(b.x - a.x, b.z - a.z) >= Math.min(8, (parcel.frontage && parcel.frontage.length) || 8)) addCand(a, b, { isFrontage: false })
  }
  if (!cands.length) {
    for (let i = 0; i < poly.length; i++) addCand(poly[i], poly[(i + 1) % poly.length], { isFrontage: false })
  }
  let best = null
  let bestScore = -Infinity
  const envPoly = parcel.envelope && parcel.envelope.polygon ? parcel.envelope.polygon : poly
  for (const c of cands) {
    const frame = frameFromEdge(c.a, c.b, c.len, c, center, poly)
    const envLocal = envPoly.map(frame.toLocal)
    const bb = polygonBoundingBox(envLocal)
    const boxArea = Math.max(1e-6, (bb.maxX - bb.minX) * (bb.maxZ - bb.minZ))
    const fill = polygonArea(envLocal) / boxArea
    const lenBonus = Math.min(0.08, c.len / 8000)
    const score = fill + (c.isFrontage ? 0.14 : 0) + lenBonus
    if (score > bestScore + 1e-9 || (Math.abs(score - bestScore) <= 1e-9 && c.isFrontage && best && !best.isFrontage)) {
      bestScore = score
      best = frame
    }
  }
  return best
}

// ---------------------------------------------------------------------------
// Baukoerperformen (lokal): rechteckige Teile + aeussere Huelle + Hof
// ---------------------------------------------------------------------------
function makeShape(name, params, box) {
  const { x0, z0, w, d } = box
  if (!(w > 0) || !(d > 0)) return null
  if (name === 'rect') {
    const parts = [{ x0, z0, w, d }]
    return { shape: name, parts, footprintLocal: rectLocal(x0, z0, w, d), courtyardLocal: null }
  }
  if (name === 'lShape') {
    const cw = w * params.cwF
    const cd = d * params.cdF
    if (cw < 2.2 || cd < 2.2 || w - cw < 3 || d - cd < 3) return null
    const parts = [
      { x0, z0, w, d: d - cd },
      params.side === 0 ? { x0: x0 + w - cw, z0: z0 + d - cd, w: cw, d: cd } : { x0, z0: z0 + d - cd, w: cw, d: cd },
    ]
    const footprintLocal = params.side === 0
      ? [
          { x: x0, z: z0 }, { x: x0 + w, z: z0 }, { x: x0 + w, z: z0 + d },
          { x: x0 + w - cw, z: z0 + d }, { x: x0 + w - cw, z: z0 + d - cd }, { x: x0, z: z0 + d - cd },
        ]
      : [
          { x: x0, z: z0 }, { x: x0 + w, z: z0 }, { x: x0 + w, z: z0 + d - cd },
          { x: x0 + cw, z: z0 + d - cd }, { x: x0 + cw, z: z0 + d }, { x: x0, z: z0 + d },
        ]
    return { shape: name, parts, footprintLocal, courtyardLocal: null }
  }
  if (name === 'tShape') {
    const barD = d * params.barF
    const stemW = w * params.stemF
    const free = w - stemW
    if (barD < 3.2 || d - barD < 3.2 || stemW < 3.2 || free < 1.5) return null
    const xs = x0 + free * clamp(params.shift, 0, 1)
    const parts = [
      { x0, z0, w, d: barD },
      { x0: xs, z0: z0 + barD, w: stemW, d: d - barD },
    ]
    const footprintLocal = [
      { x: x0, z: z0 }, { x: x0 + w, z: z0 }, { x: x0 + w, z: z0 + barD },
      { x: xs + stemW, z: z0 + barD }, { x: xs + stemW, z: z0 + d }, { x: xs, z: z0 + d },
      { x: xs, z: z0 + barD }, { x: x0, z: z0 + barD },
    ]
    return { shape: name, parts, footprintLocal, courtyardLocal: null }
  }
  if (name === 'uShape') {
    const barD = d * params.barF
    const wing = w * params.wingF
    const notchW = w - 2 * wing
    const notchD = d - barD
    if (barD < 3.6 || wing < 3.2 || notchW < 3.6 || notchD < 3.6) return null
    const parts = [
      { x0, z0, w, d: barD },
      { x0, z0: z0 + barD, w: wing, d: notchD },
      { x0: x0 + w - wing, z0: z0 + barD, w: wing, d: notchD },
    ]
    const footprintLocal = [
      { x: x0, z: z0 }, { x: x0 + w, z: z0 }, { x: x0 + w, z: z0 + d },
      { x: x0 + w - wing, z: z0 + d }, { x: x0 + w - wing, z: z0 + barD },
      { x: x0 + wing, z: z0 + barD }, { x: x0 + wing, z: z0 + d }, { x: x0, z: z0 + d },
    ]
    const courtyardLocal = rectLocal(x0 + wing, z0 + barD, notchW, notchD)
    return { shape: name, parts, footprintLocal, courtyardLocal }
  }
  if (name === 'courtyard') {
    const t = params.wingT
    if (w < 2 * t + 6.4 || d < 2 * t + 6.4) return null
    const parts = [
      { x0, z0, w, d: t },
      { x0, z0: z0 + d - t, w, d: t },
      { x0, z0: z0 + t, w: t, d: d - 2 * t },
      { x0: x0 + w - t, z0: z0 + t, w: t, d: d - 2 * t },
    ]
    const courtyardLocal = rectLocal(x0 + t, z0 + t, w - 2 * t, d - 2 * t)
    return { shape: name, parts, footprintLocal: rectLocal(x0, z0, w, d), courtyardLocal }
  }
  if (name === 'campus') {
    const mainD = d * params.mainF
    const gap = params.gap
    const remD = d - mainD - gap
    if (mainD < 4.6 || remD < 4.2 || w < 11 || gap < 2.4) return null
    const parts = []
    // Hauptriegel an der Strasse (etwas schmaler als die Huelle, damit die
    // Huelle nicht nur ein Rechteck ist).
    parts.push({ x0, z0, w, d: mainD })
    if (params.count === 1) {
      const pavW = Math.max(4.4, w * params.pavF)
      const px = params.align === 0 ? x0 : params.align === 1 ? x0 + w - pavW : x0 + (w - pavW) / 2
      parts.push({ x0: px, z0: z0 + mainD + gap, w: pavW, d: remD })
    } else {
      const gapMid = Math.max(2.4, w * 0.1)
      const p1W = w * params.splitF
      const p2W = w - p1W - gapMid
      if (p2W < 4.2) return null
      parts.push({ x0, z0: z0 + mainD + gap, w: p1W, d: remD })
      parts.push({ x0: x0 + p1W + gapMid, z0: z0 + mainD + gap, w: p2W, d: remD })
    }
    const pts = parts.flatMap(rectCornersLocal)
    const footprintLocal = convexHull(pts)
    if (footprintLocal.length < 3) return null
    return { shape: name, parts, footprintLocal, courtyardLocal: null }
  }
  return null
}

function builtAreaOf(parts) {
  let s = 0
  for (const p of parts) s += p.w * p.d
  return s
}

// Prueft einen Bauentwurf vollstaendig in lokalen Koordinaten.
function validateLocal(cfg, shape) {
  const { parcelLocal, envLocal, nonFrontEdges, maxBuilt, coverageCap, minBuilt, minPartDim, frontSetback, sideSetback } = cfg
  if (!shape || !shape.parts.length) return false
  const built = builtAreaOf(shape.parts)
  if (built < minBuilt - 0.01 || built > maxBuilt + 0.008 || built > coverageCap + 0.008) return false
  const footprintArea = polygonArea(shape.footprintLocal)
  if (footprintArea < built - 0.05 || footprintArea > cfg.envArea + 0.05) return false
  const checkSamples = (poly, what) => {
    const samples = localSamples(poly, 1.3)
    const c = polygonCentroid(poly)
    if (poly.length >= 3) samples.push(c)
    for (const s of samples) {
      if (!pointInPolygon(s, envLocal)) return false
      if (!pointInPolygon(s, parcelLocal)) return false
      if (s.z < frontSetback - 0.025) return false
      if (nonFrontEdges.length && !distanceToNonFrontEdges(s, nonFrontEdges, sideSetback)) return false
    }
    return true
  }
  for (const part of shape.parts) {
    if (part.w < minPartDim - 0.01 || part.d < minPartDim - 0.01) return false
    const rp = rectLocal(part.x0, part.z0, part.w, part.d)
    if (!checkSamples(rp, 'part')) return false
  }
  if (!checkSamples(shape.footprintLocal, 'footprint')) return false
  // Jeder Baukoerper liegt innerhalb der aeusseren Huelle.
  for (const part of shape.parts) {
    const rp = rectLocal(part.x0, part.z0, part.w, part.d)
    for (const s of localSamples(rp, 1.8)) if (!pointInsideOrOn(s, shape.footprintLocal)) return false
  }
  // Baukoerper ueberlappen sich nicht (gemeinsame Kanten sind erlaubt).
  for (let i = 0; i < shape.parts.length; i++) {
    const a = rectCornersLocal(shape.parts[i])
    for (let j = i + 1; j < shape.parts.length; j++) {
      if (interiorOverlap(a, rectCornersLocal(shape.parts[j]))) return false
    }
  }
  if (shape.courtyardLocal) {
    const ca = polygonArea(shape.courtyardLocal)
    if (ca < 16) return false
  }
  return true
}

// ---------------------------------------------------------------------------
// Typauswahl und Formpraeferenzen
// ---------------------------------------------------------------------------
function chooseTypeInfo(parcel, rng) {
  const facility = parcel.facility || null
  if (parcel.utility === 'facility' && facility) {
    switch (facility.type) {
      case 'university': return { type: 'publicBuilding', subtype: 'university', name: facility.name, facilityType: facility.type }
      case 'hospital': return { type: 'publicBuilding', subtype: 'hospital', name: facility.name, facilityType: facility.type }
      case 'school': return { type: 'publicBuilding', subtype: 'school', name: facility.name, facilityType: facility.type }
      case 'kindergarten': return { type: 'publicBuilding', subtype: 'kindergarten', name: facility.name, facilityType: facility.type }
      case 'station': return { type: 'publicBuilding', subtype: 'station', name: facility.name, facilityType: facility.type }
      case 'administration': return { type: 'publicBuilding', subtype: 'administration', name: facility.name, facilityType: facility.type }
      case 'supermarket': return { type: 'supermarket', subtype: 'facility', name: facility.name, facilityType: facility.type }
      case 'mall': return { type: 'shop', subtype: 'mall', name: facility.name, facilityType: facility.type }
      case 'logisticsHub': return { type: 'warehouse', subtype: 'logisticsHub', name: facility.name, facilityType: facility.type }
      case 'industryPark': return { type: 'industrialHall', subtype: 'industryPark', name: facility.name, facilityType: facility.type }
      default: return null
    }
  }
  if (parcel.utility !== 'building') return null
  const r = rng()
  switch (parcel.zone) {
    case 'singleFamily':
      return { type: 'singleFamilyHouse', subtype: 'detached', name: null, facilityType: null }
    case 'residential':
      if (parcel.area >= 620 && parcel.storeys >= 4 && r < 0.72) return { type: 'apartmentBlock', subtype: 'block', name: null, facilityType: null }
      return { type: 'apartmentHouse', subtype: 'house', name: null, facilityType: null }
    case 'downtownCore':
      if (r < 0.42) return { type: 'officeBuilding', subtype: 'office', name: null, facilityType: null }
      if (r < 0.8 && parcel.area >= 340) return { type: 'apartmentBlock', subtype: 'block', name: null, facilityType: null }
      if (r < 0.92) return { type: 'shop', subtype: 'mixed', name: null, facilityType: null }
      return { type: 'apartmentBlock', subtype: 'block', name: null, facilityType: null }
    case 'commercial':
      if (r < 0.36) return { type: 'officeBuilding', subtype: 'office', name: null, facilityType: null }
      if (r < 0.64) return { type: 'shop', subtype: 'shop', name: null, facilityType: null }
      if (r < 0.86) return { type: 'apartmentHouse', subtype: 'house', name: null, facilityType: null }
      if (parcel.area >= 1300 && parcel.maxFootprintArea >= 480) return { type: 'supermarket', subtype: 'store', name: null, facilityType: null }
      return { type: 'shop', subtype: 'shop', name: null, facilityType: null }
    case 'industrial':
      return r < 0.68 ? { type: 'industrialHall', subtype: 'hall', name: null, facilityType: null } : { type: 'warehouse', subtype: 'warehouse', name: null, facilityType: null }
    case 'logistics':
      return r < 0.82 ? { type: 'warehouse', subtype: 'warehouse', name: null, facilityType: null } : { type: 'industrialHall', subtype: 'hall', name: null, facilityType: null }
    default:
      return { type: 'shop', subtype: 'shop', name: null, facilityType: null }
  }
}

function specFor(typeInfo, parcel) {
  const base = TYPE_SPECS[typeInfo.type]
  let spec = { ...base, ...(SUBTYPE_SPECS[typeInfo.subtype] || {}) }
  if (typeInfo.facilityType && SUBTYPE_SPECS[typeInfo.facilityType]) spec = { ...base, ...SUBTYPE_SPECS[typeInfo.facilityType] }
  let minArea = spec.minArea || TYPE_MIN_AREA[typeInfo.type] || 100
  if (typeInfo.facilityType && SUBTYPE_SPECS[typeInfo.facilityType]) minArea = SUBTYPE_SPECS[typeInfo.facilityType].minArea
  if (typeInfo.type === 'shop' && typeInfo.subtype === 'mall') { spec = { ...base, ...SUBTYPE_SPECS.retailMall }; minArea = SUBTYPE_SPECS.retailMall.minArea }
  return { ...spec, minArea, aspect: spec.aspect || base.aspect, fill: spec.fill || base.fill, frontSetback: spec.frontSetback !== undefined ? spec.frontSetback : base.frontSetback, sideSetback: spec.sideSetback !== undefined ? spec.sideSetback : base.sideSetback, parkingDepth: spec.parkingDepth !== undefined ? spec.parkingDepth : base.parkingDepth, storeyHeight: spec.storeyHeight || base.storeyHeight }
}

function shapePreferences(typeInfo, rng) {
  const t = typeInfo.type
  const sub = typeInfo.subtype
  const out = []
  const add = (name, extra = {}) => out.push({ name, ...extra })
  const aspect = (lo, hi) => clamp(lo + (hi - lo) * rng(), 0.8, 3.5)
  if (t === 'singleFamilyHouse') {
    const pick = Math.floor(rng() * 4)
    if (pick === 0) add('rect', { aspect: aspect(1.0, 1.35) })
    else if (pick === 1) add('lShape', { aspect: aspect(1.05, 1.6), side: rng() < 0.5 ? 0 : 1, cwF: 0.36 + rng() * 0.14, cdF: 0.36 + rng() * 0.14 })
    else if (pick === 2) add('rect', { aspect: aspect(1.25, 1.6) })
    else add('lShape', { aspect: aspect(1.0, 1.5), side: rng() < 0.5 ? 0 : 1, cwF: 0.34 + rng() * 0.16, cdF: 0.34 + rng() * 0.16 })
    add('rect', { aspect: aspect(1.0, 1.5) })
  } else if (t === 'apartmentHouse') {
    add('lShape', { aspect: aspect(1.15, 1.7), side: rng() < 0.5 ? 0 : 1, cwF: 0.34 + rng() * 0.14, cdF: 0.34 + rng() * 0.16 })
    add('rect', { aspect: aspect(1.2, 1.8) })
    add('tShape', { aspect: aspect(1.15, 1.7), barF: 0.42 + rng() * 0.14, stemF: 0.42 + rng() * 0.12, shift: 0.2 + rng() * 0.6 })
  } else if (t === 'apartmentBlock') {
    if (rng() < 0.62) add('courtyard', { aspect: aspect(1.12, 1.55), wingT: 4.3 + rng() * 1.5 })
    add('uShape', { aspect: aspect(1.15, 1.65), barF: 0.38 + rng() * 0.1, wingF: 0.27 + rng() * 0.08 })
    add('lShape', { aspect: aspect(1.2, 1.7), side: rng() < 0.5 ? 0 : 1, cwF: 0.34 + rng() * 0.14, cdF: 0.34 + rng() * 0.14 })
    add('rect', { aspect: aspect(1.2, 1.7) })
  } else if (t === 'officeBuilding') {
    const pick = Math.floor(rng() * 3)
    if (pick === 0) add('rect', { aspect: aspect(1.2, 1.8) })
    else if (pick === 1) add('lShape', { aspect: aspect(1.15, 1.75), side: rng() < 0.5 ? 0 : 1, cwF: 0.34 + rng() * 0.12, cdF: 0.34 + rng() * 0.14 })
    else add('tShape', { aspect: aspect(1.15, 1.75), barF: 0.42 + rng() * 0.12, stemF: 0.42 + rng() * 0.12, shift: 0.15 + rng() * 0.7 })
    add('rect', { aspect: aspect(1.2, 1.8) })
  } else if (t === 'shop') {
    if (sub === 'mall') add('rect', { aspect: aspect(1.5, 2.2) })
    else add(rng() < 0.6 ? 'rect' : 'lShape', { aspect: aspect(1.3, 2.1), side: rng() < 0.5 ? 0 : 1, cwF: 0.32 + rng() * 0.12, cdF: 0.34 + rng() * 0.14 })
    add('rect', { aspect: aspect(1.25, 2.1) })
  } else if (t === 'supermarket') {
    add('rect', { aspect: aspect(1.5, 2.3) })
    add('lShape', { aspect: aspect(1.45, 2.2), side: rng() < 0.5 ? 0 : 1, cwF: 0.3 + rng() * 0.12, cdF: 0.3 + rng() * 0.12 })
  } else if (t === 'industrialHall') {
    add(rng() < 0.6 ? 'rect' : 'lShape', { aspect: aspect(1.4, 2.25), side: rng() < 0.5 ? 0 : 1, cwF: 0.3 + rng() * 0.12, cdF: 0.32 + rng() * 0.14 })
    add('rect', { aspect: aspect(1.35, 2.2) })
  } else if (t === 'warehouse') {
    const r = rng()
    if (r < 0.45) add('rect', { aspect: aspect(1.55, 2.6) })
    else if (r < 0.8) add('lShape', { aspect: aspect(1.5, 2.4), side: rng() < 0.5 ? 0 : 1, cwF: 0.28 + rng() * 0.12, cdF: 0.3 + rng() * 0.14 })
    else add('tShape', { aspect: aspect(1.5, 2.3), barF: 0.4 + rng() * 0.1, stemF: 0.45 + rng() * 0.12, shift: 0.2 + rng() * 0.6 })
    add('rect', { aspect: aspect(1.5, 2.5) })
  } else {
    // Oeffentliche Gebaeude: Form folgt der Einrichtung.
    if (sub === 'university' || sub === 'hospital') {
      add('campus', { aspect: aspect(1.15, 1.8), mainF: 0.42 + rng() * 0.12, gap: 2.8 + rng() * 1.4, count: rng() < 0.55 ? 1 : 2, pavF: 0.52 + rng() * 0.2, align: Math.floor(rng() * 3), splitF: 0.42 + rng() * 0.08 })
      add('campus', { aspect: aspect(1.15, 1.7), mainF: 0.44 + rng() * 0.1, gap: 2.6 + rng() * 1.2, count: 1, pavF: 0.55 + rng() * 0.15, align: rng() < 0.5 ? 0 : 1, splitF: 0.45 })
      add('lShape', { aspect: aspect(1.2, 1.8), side: rng() < 0.5 ? 0 : 1, cwF: 0.32 + rng() * 0.12, cdF: 0.3 + rng() * 0.12 })
      add('uShape', { aspect: aspect(1.15, 1.7), barF: 0.36 + rng() * 0.1, wingF: 0.27 + rng() * 0.08 })
      add('rect', { aspect: aspect(1.2, 1.8) })
    } else if (sub === 'school') {
      add('uShape', { aspect: aspect(1.2, 1.8), barF: 0.36 + rng() * 0.1, wingF: 0.27 + rng() * 0.08 })
      add('lShape', { aspect: aspect(1.25, 1.9), side: rng() < 0.5 ? 0 : 1, cwF: 0.32 + rng() * 0.12, cdF: 0.32 + rng() * 0.12 })
      add('campus', { aspect: aspect(1.25, 1.9), mainF: 0.44 + rng() * 0.1, gap: 2.8 + rng() * 1.2, count: 1, pavF: 0.5 + rng() * 0.16, align: Math.floor(rng() * 3), splitF: 0.45 })
      add('rect', { aspect: aspect(1.3, 2.0) })
    } else if (sub === 'kindergarten') {
      add('lShape', { aspect: aspect(1.1, 1.6), side: rng() < 0.5 ? 0 : 1, cwF: 0.32 + rng() * 0.12, cdF: 0.32 + rng() * 0.12 })
      add('rect', { aspect: aspect(1.15, 1.7) })
    } else if (sub === 'station') {
      add('lShape', { aspect: aspect(1.9, 3.0), side: rng() < 0.5 ? 0 : 1, cwF: 0.24 + rng() * 0.1, cdF: 0.34 + rng() * 0.12 })
      add('rect', { aspect: aspect(1.9, 3.1) })
    } else {
      add('rect', { aspect: aspect(1.15, 1.75) })
      add('lShape', { aspect: aspect(1.15, 1.75), side: rng() < 0.5 ? 0 : 1, cwF: 0.32 + rng() * 0.12, cdF: 0.32 + rng() * 0.12 })
      add('uShape', { aspect: aspect(1.15, 1.65), barF: 0.36 + rng() * 0.1, wingF: 0.27 + rng() * 0.08 })
    }
    if (sub !== 'university' && sub !== 'hospital' && sub !== 'school' && sub !== 'kindergarten' && sub !== 'station' && sub !== 'administration') {
      add('rect', { aspect: aspect(1.2, 1.8) })
    }
  }
  // Doppelte Namen entfernen (Reihenfolge bleibt erhalten).
  const seen = new Set()
  return out.filter(e => {
    const key = e.name + ':' + (e.side ?? '') + ':' + String(e.aspect).slice(0, 4)
    if (seen.has(key)) return false
    seen.add(key)
    return true
  })
}

function shapeAreaFactor(pref, w, d) {
  if (pref.name === 'rect') return 1
  if (pref.name === 'lShape') return 1 - pref.cwF * pref.cdF
  if (pref.name === 'tShape') return pref.barF + (1 - pref.barF) * pref.stemF
  if (pref.name === 'uShape') return pref.barF + 2 * pref.wingF * (1 - pref.barF)
  if (pref.name === 'courtyard') {
    const t = pref.wingT
    if (!(w > 2 * t) || !(d > 2 * t)) return 0.1
    return 1 - ((w - 2 * t) * (d - 2 * t)) / (w * d)
  }
  if (pref.name === 'campus') {
    return pref.count === 1 ? pref.mainF + (1 - pref.mainF - 0.08) * pref.pavF : pref.mainF + (1 - pref.mainF - 0.08) * 0.9
  }
  return 1
}

// ---------------------------------------------------------------------------
// Parkflaechen und Zufahrten (lokal)
// ---------------------------------------------------------------------------
function rectInsideAndClear(rect, ctx) {
  const { parcelLocal, envLocal, parts, footprintLocal } = ctx
  const rp = rectLocal(rect.x0, rect.z0, rect.w, rect.d)
  const samples = localSamples(rp, 1.2)
  samples.push(polygonCentroid(rp))
  for (const s of samples) {
    if (!pointInPolygon(s, envLocal)) return false
    if (!pointInPolygon(s, parcelLocal)) return false
  }
  // Keine Ueberlappung mit Baukoerpern oder der aeusseren Gebaeudehuelle.
  if (interiorOverlap(rp, footprintLocal)) return false
  for (const p of parts) if (interiorOverlap(rp, rectCornersLocal(p))) return false
  for (const s of samples) if (pointInPolygon(s, footprintLocal)) return false
  return true
}

function placeParking(shape, ctx, spec, rng) {
  const { envBounds, footprintBounds } = ctx
  const envMinX = envBounds.minX + 0.25
  const envMaxX = envBounds.maxX - 0.25
  const envMinZ = envBounds.minZ + 0.2
  const envMaxZ = envBounds.maxZ - 0.2
  const envW = envMaxX - envMinX
  if (envW < 4.2) return null
  const cands = []
  // 1) Vorfeld (zwischen Strasse und Gebaeude)
  const frontStart = envMinZ
  const frontEnd = footprintBounds.minZ - 0.55
  const frontDepth = frontEnd - frontStart
  if (frontDepth >= 4.0) {
    const wMax = Math.min(envW, Math.max(0, footprintBounds.maxX - footprintBounds.minX) * 1.15)
    const w = clamp(wMax * (0.55 + rng() * 0.35), 4.4, envW)
    const cx = clamp((footprintBounds.minX + footprintBounds.maxX) / 2, envMinX + w / 2, envMaxX - w / 2)
    cands.push({ x0: cx - w / 2, z0: frontStart, w, d: Math.min(frontDepth, 14), placement: 'front' })
    if (envW - w > 4.4) {
      cands.push({ x0: envMinX, z0: frontStart, w: Math.min(envW, 6.5), d: Math.min(frontDepth, 9), placement: 'front' })
      cands.push({ x0: envMaxX - Math.min(envW, 6.5), z0: frontStart, w: Math.min(envW, 6.5), d: Math.min(frontDepth, 9), placement: 'front' })
    }
  }
  // 2) Seitliche Hof-/Gassenflaeche
  const fz0 = Math.max(envMinZ, footprintBounds.minZ)
  const fz1 = Math.min(envMaxZ, footprintBounds.maxZ)
  const sideD = Math.min(15, fz1 - fz0)
  if (sideD >= 4.0) {
    const leftW = footprintBounds.minX - envMinX - 0.5
    if (leftW >= 4.0) cands.push({ x0: envMinX, z0: fz0, w: Math.min(leftW, 9.5), d: sideD, placement: 'side' })
    const rightW = envMaxX - footprintBounds.maxX - 0.5
    if (rightW >= 4.0) cands.push({ x0: envMaxX - Math.min(rightW, 9.5), z0: fz0, w: Math.min(rightW, 9.5), d: sideD, placement: 'side' })
  }
  // 3) Rueckflaeche (Hinterhof)
  const rearStart = footprintBounds.maxZ + 0.55
  const rearDepth = envMaxZ - rearStart
  if (rearDepth >= 4.0) {
    const fw = footprintBounds.maxX - footprintBounds.minX
    const w = clamp(fw * (0.45 + rng() * 0.3), 4.4, envW)
    const cx = clamp((footprintBounds.minX + footprintBounds.maxX) / 2, envMinX + w / 2, envMaxX - w / 2)
    cands.push({ x0: cx - w / 2, z0: rearStart, w, d: Math.min(rearDepth, 12), placement: 'rear' })
  }
  // Reihenfolge leicht mischen (deterministisch), Vorfeld bleibt bevorzugt.
  for (let i = 0; i < cands.length; i++) {
    if (rng() < 0.3 && i + 1 < cands.length) {
      const tmp = cands[i]; cands[i] = cands[i + 1]; cands[i + 1] = tmp
    }
  }
  for (const c of cands) {
    if (c.w < 4.0 || c.d < 4.0 || c.w * c.d < 16) continue
    const r = { x0: c.x0, z0: c.z0, w: c.w, d: c.d }
    if (rectInsideAndClear(r, ctx)) {
      return { rect: r, placement: c.placement }
    }
  }
  return null
}

function placeDriveway(parcel, frame, local, shape, parking, ctx, spec, width) {
  const access = parcel && parcel.access
  if (!access || access.type !== 'street') return null
  const a = { x: access.x, z: access.z }
  const pA = local.toLocal(a)
  // Fahrbahn beginnt am vorderen Grundstuecksrand (nicht in der Strasse).
  const startZ = 0.4
  let endZ
  if (parking) endZ = parking.rect.z0 - 0.15
  else endZ = ctx.footprintBounds.minZ - 0.2
  if (endZ - startZ < (parking ? 0.5 : 1.2)) return null
  const w = width
  const tryCenters = [pA.x, pA.x - 0.6, pA.x + 0.6]
  for (const uc of tryCenters) {
    const r = { x0: uc - w / 2, z0: startZ, w, d: endZ - startZ }
    const rp = rectLocal(r.x0, r.z0, r.w, r.d)
    const samples = localSamples(rp, 1.2)
    samples.push(polygonCentroid(rp))
    let ok = true
    for (const s of samples) {
      if (!pointInPolygon(s, ctx.parcelLocal)) { ok = false; break }
    }
    if (!ok) continue
    if (interiorOverlap(rp, shape.footprintLocal)) continue
    for (const part of shape.parts) if (interiorOverlap(rp, rectCornersLocal(part))) { ok = false; break }
    if (!ok) continue
    for (const s of samples) {
      if (pointInPolygon(s, shape.footprintLocal)) { ok = false; break }
    }
    if (!ok) continue
    if (parking && interiorOverlap(rp, rectLocal(parking.rect.x0, parking.rect.z0, parking.rect.w, parking.rect.d))) continue
    // Ueberstandene Teile vor der Grundstuecksgrenze abschneiden: Rect bleibt
    // innerhalb des Grundstuecks (oben geprueft); Zufahrtbreite mindestens 2.5 m.
    return { rect: r, width: w, length: endZ - startZ }
  }
  return null
}

// ---------------------------------------------------------------------------
// Gebaeude eines Grundstuecks platzieren
// ---------------------------------------------------------------------------
function pickRoof(typeInfo, spec, rng) {
  if (spec.roof === 'gabled') return 'gabled'
  if (spec.roof === 'mixed') return rng() < 0.55 ? 'gabled' : 'flat'
  if (typeInfo.type === 'publicBuilding' && (typeInfo.subtype === 'school' || typeInfo.subtype === 'kindergarten') && rng() < 0.45) return 'gabled'
  return 'flat'
}

function pickStoreys(typeInfo, parcel) {
  const t = typeInfo.type
  const z = Math.max(1, Math.round(parcel.storeys || 1))
  if (t === 'singleFamilyHouse') return 2
  if (t === 'apartmentHouse') return Math.max(3, z)
  if (t === 'apartmentBlock') return Math.max(3, z)
  if (t === 'officeBuilding') return Math.max(3, z)
  if (t === 'shop') return typeInfo.subtype === 'mall' ? 2 : clamp(z, 1, 4)
  if (t === 'supermarket') return 1
  if (t === 'industrialHall') return clamp(z, 1, 2)
  if (t === 'warehouse') return 1
  if (t === 'publicBuilding') return clamp(z, 1, 6)
  return Math.max(1, z)
}

function placeOne(parcel, rng, dbg = null) {
  const typeInfo = chooseTypeInfo(parcel, rng)
  if (!typeInfo) return null
  const spec = specFor(typeInfo, parcel)
  const frame = frontFrame(parcel)
  const toLocal = frame.toLocal
  const parcelLocal = parcel.polygon.map(toLocal)
  const envLocal = parcel.envelope.polygon.map(toLocal)
  const envBounds = polygonBoundingBox(envLocal)
  const envArea = polygonArea(envLocal)
  const nonFrontEdges = []
  for (let i = 0; i < parcelLocal.length; i++) {
    if (i === frame.frontEdgeIndex) continue
    nonFrontEdges.push({ a: parcelLocal[i], b: parcelLocal[(i + 1) % parcelLocal.length] })
  }
  const maxBuilt = parcel.maxFootprintArea
  if (!(maxBuilt > 5) || !(envArea > 5)) return { typeInfo, unplaced: true, reason: 'kein Baufenster' }
  const prefList = shapePreferences(typeInfo, rng)
  const targetBase = clamp(lerp(spec.fill[0], spec.fill[1], rng()) * maxBuilt, Math.min(spec.minArea * 0.55, maxBuilt * 0.5), Math.min(maxBuilt * 0.955, spec.maxArea || maxBuilt))
  const floorMin = typeInfo.facilityType ? Math.min(spec.minArea || 100, 160) : 48
  const minBuilt = Math.min(spec.minArea || 100, Math.max(maxBuilt * 0.2, targetBase * 0.35, floorMin))
  const minPartDim = spec.minPartDim || 4.5
  const envSetback = parcel.envelope && Number.isFinite(parcel.envelope.setback) ? parcel.envelope.setback : 1.0
  const tiers = [
    { name: 'desired', front: Math.max(envBounds.minZ + 0.2, spec.frontSetback + (spec.parkingDepth || 0)), side: spec.sideSetback, reserve: spec.parkingDepth || 0 },
    { name: 'street', front: Math.max(envBounds.minZ + 0.2, spec.frontSetback), side: spec.sideSetback, reserve: 0 },
    { name: 'compact', front: Math.max(envBounds.minZ + 0.15, Math.min(spec.frontSetback, envSetback + 0.25)), side: 0.3, reserve: 0 },
  ]
  let chosen = null
  const availW = envBounds.maxX - envBounds.minX - 0.36
  const envCenterX = (envBounds.minX + envBounds.maxX) / 2
  const parkRoll = rng()
  const wantsParking = spec.parking === 'required' || (spec.parking === 'preferred' && parkRoll < 0.85) || (spec.parking === 'optional' && parkRoll < (typeInfo.type === 'singleFamilyHouse' ? 0.4 : 0.6))
  const anchorList = (ww, dd, startZ) => {
    const minX = envBounds.minX + 0.16
    const maxX = envBounds.maxX - 0.16 - ww
    const minZ = Math.max(startZ, envBounds.minZ + 0.16)
    const maxZ = envBounds.maxZ - 0.16 - dd
    if (maxX < minX - 1e-6 || maxZ < minZ - 1e-6) return []
    const xs = [...new Set([minX, maxX, (minX + maxX) / 2, lerp(minX, maxX, 0.2), lerp(minX, maxX, 0.4), lerp(minX, maxX, 0.6), lerp(minX, maxX, 0.8)].map(v => Math.round(v * 1000) / 1000))]
    const zs = [...new Set([minZ, maxZ, (minZ + maxZ) / 2, lerp(minZ, maxZ, 0.2), lerp(minZ, maxZ, 0.4), lerp(minZ, maxZ, 0.6), lerp(minZ, maxZ, 0.8)].map(v => Math.round(v * 1000) / 1000))]
    const out = []
    for (const z0 of zs) for (const x0 of xs) out.push({ x0, z0 })
    out.sort((a, b) => (a.z0 - b.z0) || (Math.abs(a.x0 + ww / 2 - envCenterX) - Math.abs(b.x0 + ww / 2 - envCenterX)))
    return out
  }
  for (const tier of tiers) {
    const startZ = tier.front
    const availD = envBounds.maxZ - startZ - 0.22
    if (availW < 4 || availD < 4) continue
    const reserve = wantsParking ? (tier.reserve || 0) : 0
    for (const pref of prefList) {
      const maxAsp = spec.maxAspect || 4.5
      const minAsp = 0.6
      const baseAspect = pref.aspect || 1.4
      // Erst das geplante Seitenverhaeltnis, danach (nur wenn noetig) schmale
      // oder breite Varianten fuer keilfoermige / lange schmale Grundstuecke.
      const aspectList = pref.name === 'courtyard'
        ? [baseAspect]
        : [baseAspect, ...[0.62, 0.85, 1.2, 1.75, 2.4, 3.4, 4.8, 6.8].filter(a => a <= maxAsp + 1e-6 && Math.abs(a - baseAspect) > 0.12)]
      for (const aspect of aspectList) {
        let w0
        let d0
        if (pref.name === 'courtyard') {
          const t = pref.wingT
          const dg = Math.sqrt(targetBase / aspect)
          const wg = aspect * dg
          if (wg < 2 * t + 6.4 || dg < 2 * t + 6.4) continue
          const f = shapeAreaFactor(pref, wg, dg)
          if (f < 0.15) continue
          const sc = Math.sqrt(targetBase / (f * wg * dg))
          w0 = wg * sc
          d0 = dg * sc
        } else {
          const af0 = Math.max(0.25, shapeAreaFactor(pref, 20, 15))
          d0 = Math.sqrt(targetBase / (aspect * af0))
          w0 = aspect * d0
        }
        const afBox = pref.name === 'courtyard' ? shapeAreaFactor(pref, 20, 15) : Math.max(0.25, shapeAreaFactor(pref, 20, 15))
        const boxTarget = targetBase / afBox
        let w = Math.min(w0, availW)
        let d = Math.min(d0, availD)
        // Flaeche entlang der freien Achse nachfuellen (lange schmale Grundstuecke):
        if (w * d < boxTarget * 0.97) {
          w = Math.min(availW, Math.max(w, boxTarget / d))
          d = Math.min(availD, Math.max(d, boxTarget / w))
        }
        if (w > d * maxAsp) w = d * maxAsp
        if (d > w / minAsp) d = w / minAsp
        if (w > availW) { d *= availW / w; w = availW }
        if (d > availD) { w *= availD / d; d = availD }
        const minBox = tier.name === 'compact' ? 3.4 : 3.8
        if (w < minBox || d < minBox) continue
        const cfg = {
          parcelLocal, envLocal, envArea, nonFrontEdges, maxBuilt,
          coverageCap: parcel.area * parcel.coverage, minBuilt: tier.name === 'compact' ? Math.min(minBuilt, Math.max((spec.minArea || 100) * 0.75, maxBuilt * 0.15, 45)) : minBuilt, minPartDim: tier.name === 'compact' ? Math.min(minPartDim, 3.8) : minPartDim,
          frontSetback: tier.front, sideSetback: tier.side,
        }
        let scale = 1
        for (let k = 0; k < 12; k++) {
          const ww = w * scale
          const dd = d * scale
          if (ww < minBox || dd < minBox) break
          if (ww > availW + 1e-6 || dd > availD + 1e-6) { scale *= 0.88; continue }
          const probe = makeShape(pref.name, pref, { x0: 0, z0: 0, w: ww, d: dd })
          if (!probe) {
            if (dbg) dbg.push(pref.name + ':shapeNull@' + ww.toFixed(1) + 'x' + dd.toFixed(1))
            if (pref.name === 'courtyard' || pref.name === 'campus') break
            scale *= 0.86
            continue
          }
          const probeBuilt = builtAreaOf(probe.parts)
          if (probeBuilt < cfg.minBuilt - 0.01) break
          if (probeBuilt > maxBuilt + 0.008 || probeBuilt > parcel.area * parcel.coverage + 0.008) { scale *= 0.88; continue }
          const anchors = anchorList(ww, dd, startZ)
          if (dbg && !anchors.length) dbg.push(pref.name + ':noAnchors@' + ww.toFixed(1) + 'x' + dd.toFixed(1))
          for (const anchor of anchors) {
            const box = { x0: anchor.x0, z0: anchor.z0, w: ww, d: dd }
            const shape = makeShape(pref.name, pref, box)
            if (!shape) continue
            if (!validateLocal(cfg, shape)) { if (dbg) dbg.push(pref.name + ':invalid@' + ww.toFixed(1) + 'x' + dd.toFixed(1)); continue }
            const ctx = {
              parcelLocal, envLocal, envBounds,
              footprintBounds: polygonBoundingBox(shape.footprintLocal),
              parts: shape.parts, footprintLocal: shape.footprintLocal,
            }
            let parking = null
            if (wantsParking) parking = placeParking(shape, ctx, spec, rng)
            if (reserve > 0 && !parking) { if (dbg) dbg.push(pref.name + ':reserveParkingFail@' + ww.toFixed(1) + 'x' + dd.toFixed(1)); continue }
            chosen = { shape, footprintLocal: shape.footprintLocal, parts: shape.parts, parking, tier, pref, ctx, footprintBounds: ctx.footprintBounds }
            break
          }
          if (chosen) break
          scale *= 0.86
        }
        if (chosen) break
      }
      if (chosen) break
    }
    if (chosen) break
  }
  if (!chosen) return { typeInfo, unplaced: true, reason: 'keine passende Form im Baufenster' }

  // Zweite Parkrunde fuer Stufen ohne Vorfeldreserve (Seiten-/Rueckflaeche).
  const shape = chosen.shape
  const ctx = chosen.ctx
  let parking = chosen.parking
  if (!parking && wantsParking) parking = placeParking(shape, ctx, spec, rng)
  const dwWidth = typeInfo.type === 'singleFamilyHouse' ? 2.8 : (typeInfo.type === 'supermarket' || typeInfo.type === 'warehouse' || typeInfo.type === 'industrialHall' ? 5.5 : 3.4)
  let driveway = null
  const dwMode = spec.driveway
  const wantDrive = dwMode === 'always' || (dwMode === 'often' && rng() < 0.72)
  if (wantDrive) driveway = placeDriveway(parcel, frame, { toLocal }, shape, parking, ctx, spec, dwWidth)

  const toWorld = frame.toWorld
  const partsWorld = shape.parts.map(p => rectLocal(p.x0, p.z0, p.w, p.d).map(toWorld))
  const footprintWorld = shape.footprintLocal.map(toWorld)
  const courtyardWorld = shape.courtyardLocal ? shape.courtyardLocal.map(toWorld) : null
  const parkingWorld = parking ? rectLocal(parking.rect.x0, parking.rect.z0, parking.rect.w, parking.rect.d).map(toWorld) : null
  const drivewayWorld = driveway ? rectLocal(driveway.rect.x0, driveway.rect.z0, driveway.rect.w, driveway.rect.d).map(toWorld) : null

  const builtArea = builtAreaOf(shape.parts)
  const footprintArea = polygonArea(shape.footprintLocal)
  const courtyardArea = courtyardWorld ? polygonArea(shape.courtyardLocal) : 0
  const storeys = pickStoreys(typeInfo, parcel)
  const sh = spec.storeyHeight
  const height = round1(Math.max(2.6, storeys * sh * (0.96 + rng() * 0.07)))
  const roofType = pickRoof(typeInfo, spec, rng)
  const roofHeight = roofType === 'gabled'
    ? round1(typeInfo.type === 'singleFamilyHouse' ? 2.3 + rng() * 0.9 : 1.7 + rng() * 0.9)
    : 0.35
  // Abstaende: Vorgarten (Fassade zur Frontlinie) und minimaler Grenzabstand.
  let frontDist = Infinity
  let boundaryDist = Infinity
  for (const part of shape.parts) {
    const rp = rectLocal(part.x0, part.z0, part.w, part.d)
    for (const s of localSamples(rp, 1.5)) {
      if (s.z < frontDist) frontDist = s.z
      let minD = Infinity
      for (let i = 0; i < parcelLocal.length; i++) {
        const dd = distancePointToSegment(s, parcelLocal[i], parcelLocal[(i + 1) % parcelLocal.length]).distance
        if (dd < minD) minD = dd
      }
      if (minD < boundaryDist) boundaryDist = minD
    }
  }
  const palette = WALL_PALETTES[typeInfo.type] || WALL_PALETTES.shop
  const roofPalette = ROOF_PALETTES[typeInfo.type] || ROOF_PALETTES.shop
  const wall = palette[Math.floor(rng() * palette.length) % palette.length]
  const roofColor = roofPalette[Math.floor(rng() * roofPalette.length) % roofPalette.length]
  const category = BUILDING_TYPES[typeInfo.type].category
  const glass = GLASS_COLORS[category] || '#3d4d5c'
  const label = typeInfo.type === 'publicBuilding' && PUBLIC_BUILDING_SUBTYPES[typeInfo.subtype]
    ? 'Öffentliches Gebäude · ' + PUBLIC_BUILDING_SUBTYPES[typeInfo.subtype]
    : BUILDING_TYPES[typeInfo.type].label
  const access = parcel.access || null
  const openSpaceArea = round2(parcel.area - builtArea)
  const building = {
    id: 'bldg-' + parcel.id,
    parcelId: parcel.id,
    blockId: parcel.blockId,
    districtId: parcel.districtId,
    districtType: parcel.districtType,
    zone: parcel.zone,
    kind: parcel.kind,
    type: typeInfo.type,
    typeLabel: BUILDING_TYPES[typeInfo.type].label,
    label,
    category,
    subtype: typeInfo.subtype,
    shape: shape.shape || chosen.pref.name,
    name: typeInfo.name || null,
    facility: parcel.facility ? { type: parcel.facility.type, label: parcel.facility.label, name: parcel.facility.name, rank: parcel.facility.rank } : null,
    storeys,
    storeyHeight: Math.round(sh * 100) / 100,
    height,
    roof: { type: roofType, height: roofHeight },
    footprint: footprintWorld,
    parts: partsWorld,
    footprintArea: round2(footprintArea),
    builtArea: round2(builtArea),
    courtyard: courtyardWorld,
    courtyardArea: round2(courtyardArea),
    parking: parkingWorld ? { polygon: parkingWorld, area: round2(parking.rect.w * parking.rect.d), spaces: Math.max(1, Math.floor((parking.rect.w * parking.rect.d) / 12.5)), placement: parking.placement } : null,
    driveway: drivewayWorld ? { polygon: drivewayWorld, width: round2(driveway.width), length: round2(driveway.length), area: round2(driveway.width * driveway.length) } : null,
    parcelArea: parcel.area,
    maxFootprintArea: parcel.maxFootprintArea,
    coverage: Math.round((builtArea / parcel.area) * 1000) / 1000,
    gfa: round2(builtArea * storeys),
    openSpaceArea,
    openSpaceShare: Math.round((openSpaceArea / parcel.area) * 1000) / 1000,
    setbacks: { front: round2(frontDist), boundary: round2(boundaryDist) },
    frame: {
      origin: { x: round2(frame.origin.x), z: round2(frame.origin.z) },
      u: { x: Math.round(frame.u.x * 1e6) / 1e6, z: Math.round(frame.u.z * 1e6) / 1e6 },
      v: { x: Math.round(frame.v.x * 1e6) / 1e6, z: Math.round(frame.v.z * 1e6) / 1e6 },
      angle: Math.round(frame.angle * 1e5) / 1e5,
      frontageEdgeIndex: frame.frontEdgeIndex,
      isFrontage: !!frame.isFrontage,
      frontageRoadId: frame.roadId,
      frontageRoadName: frame.roadName,
      frontageLength: round2(frame.len),
    },
    placement: { tier: chosen.tier.name, frontSetback: round2(chosen.tier.front), sideSetback: round2(chosen.tier.side) },
    entrance: access && Number.isFinite(access.x) ? { x: round2(access.x), z: round2(access.z), roadId: access.roadId || null } : null,
    colors: { wall, roof: roofColor, glass },
  }
  return { typeInfo, building }
}

// ---------------------------------------------------------------------------
// Gesamtplan
// ---------------------------------------------------------------------------
function emptyCounts(keys) {
  const o = {}
  for (const k of keys) o[k] = 0
  return o
}

function computeBuildingSignature(city, plan) {
  let h = 0x811c9dc5
  const feed = value => { h = hashText(JSON.stringify(value), h) }
  const r1 = v => Math.round(v * 10) / 10
  feed(BUILDING_PLAN_VERSION)
  feed(city.params.seed)
  feed(plan.sourceParcelSignature)
  feed(plan.buildings.map(b => [
    b.id, b.type, b.subtype, b.storeys, r1(b.height),
    b.footprint.map(p => [r1(p.x), r1(p.z)]),
    b.parts.map(part => part.map(p => [r1(p.x), r1(p.z)])),
    b.parking ? b.parking.polygon.map(p => [r1(p.x), r1(p.z)]) : null,
    b.driveway ? b.driveway.polygon.map(p => [r1(p.x), r1(p.z)]) : null,
  ]))
  return 'build-' + (h >>> 0).toString(16).padStart(8, '0')
}

export function planBuildings(city) {
  if (!city || !Array.isArray(city.blocks)) throw new Error('planBuildings: gueltige Stadt erforderlich')
  const parcelPlan = city.parcelPlan
  if (!parcelPlan || !Array.isArray(parcelPlan.parcels)) throw new Error('planBuildings: Grundstuecksplan (CityGen 1.1) erforderlich')
  const variant = city.variant || 'standard'
  const seed = city.params.seed
  const buildings = []
  const unplaced = []
  const counts = {
    parcelsTotal: parcelPlan.parcels.length,
    buildableParcels: 0,
    builtParcels: 0,
    unbuiltParcels: 0,
    facilityParcels: 0,
    facilitiesBuilt: 0,
    withParking: 0,
    parkingSpaces: 0,
    withDriveway: 0,
    withCourtyard: 0,
    gabledRoofs: 0,
    flatRoofs: 0,
    nonRectangular: 0,
  }
  const byType = emptyCounts(BUILDING_TYPE_ORDER)
  const byCategory = emptyCounts(['residential', 'commercial', 'retail', 'industrial', 'logistics', 'public'])
  const byShape = emptyCounts(['rect', 'lShape', 'tShape', 'uShape', 'courtyard', 'campus'])
  const publicBuildings = emptyCounts(Object.keys(PUBLIC_BUILDING_SUBTYPES))
  const byZone = {}
  const builtAreaByType = emptyCounts(BUILDING_TYPE_ORDER)
  let builtArea = 0
  let footprintArea = 0
  let gfa = 0
  let courtyardArea = 0
  let openSpaceArea = 0
  let storeysMin = Infinity
  let storeysMax = 0
  let heightMin = Infinity
  let heightMax = 0
  let heightSum = 0
  const builtByParcel = new Map()
  for (const parcel of parcelPlan.parcels) {
    const buildable = parcel.utility === 'building' || parcel.utility === 'facility'
    if (parcel.utility === 'facility') counts.facilityParcels++
    if (!buildable) { counts.unbuiltParcels++; continue }
    counts.buildableParcels++
    const rng = mkRng(deriveSeed(seed, 'buildings:' + parcel.id))
    const result = placeOne(parcel, rng)
    if (!result || result.unplaced || !result.building) {
      counts.unbuiltParcels++
      unplaced.push({ parcelId: parcel.id, zone: parcel.zone, kind: parcel.kind, facility: parcel.facility ? parcel.facility.type : null, reason: result && result.reason ? result.reason : 'nicht platzierbar' })
      continue
    }
    const b = result.building
    buildings.push(b)
    builtByParcel.set(parcel.id, b)
    counts.builtParcels++
    if (parcel.utility === 'facility') counts.facilitiesBuilt++
    // Zaehlung
    byType[b.type]++
    byCategory[b.category]++
    byShape[b.shape] = (byShape[b.shape] || 0) + 1
    if (b.shape !== 'rect') counts.nonRectangular++
    if (b.type === 'publicBuilding' && b.subtype && publicBuildings[b.subtype] !== undefined) publicBuildings[b.subtype]++
    if (!byZone[b.zone]) byZone[b.zone] = 0
    byZone[b.zone]++
    if (b.parking) { counts.withParking++; counts.parkingSpaces += b.parking.spaces }
    if (b.driveway) counts.withDriveway++
    if (b.courtyard) counts.withCourtyard++
    if (b.roof.type === 'gabled') counts.gabledRoofs++
    else counts.flatRoofs++
    builtArea += b.builtArea
    footprintArea += b.footprintArea
    gfa += b.gfa
    courtyardArea += b.courtyardArea
    openSpaceArea += b.openSpaceArea
    builtAreaByType[b.type] += b.builtArea
    storeysMin = Math.min(storeysMin, b.storeys)
    storeysMax = Math.max(storeysMax, b.storeys)
    heightMin = Math.min(heightMin, b.height)
    heightMax = Math.max(heightMax, b.height)
    heightSum += b.height
  }
  // Jede Einrichtung (utility 'facility') muss ein Gebaeude erhalten; nicht
  // platzierte Einrichtungsgrundstuecke werden gesondert gezaehlt.
  const stats = {
    ...counts,
    unplacedBuildable: unplaced.length,
    unplacedFacilities: unplaced.filter(u => u.facility).length,
    unplacedByReason: unplaced.reduce((acc, u) => { acc[u.reason] = (acc[u.reason] || 0) + 1; return acc }, {}),
    buildings: buildings.length,
    builtArea: round2(builtArea),
    footprintArea: round2(footprintArea),
    gfa: round2(gfa),
    courtyardArea: round2(courtyardArea),
    openSpaceArea: round2(openSpaceArea),
    builtShareOfParcels: round2((builtArea / Math.max(1, parcelPlan.stats.totalArea)) * 1000) / 1000,
    coverageOfEnvelope: Math.round((builtArea / Math.max(1, parcelPlan.stats.envelopeArea)) * 1000) / 1000,
    byType,
    byCategory,
    byShape,
    byZone,
    publicBuildings,
    builtAreaByType,
    storeysMin: storeysMin === Infinity ? 0 : storeysMin,
    storeysMax,
    heightMin: heightMin === Infinity ? 0 : heightMin,
    heightMax,
    heightAvg: buildings.length ? round1(heightSum / buildings.length) : 0,
    signatures: { city: city.signature || null, parcel: parcelPlan.signature, buildings: '' },
  }
  const plan = {
    id: BUILDING_PLAN_ID,
    version: BUILDING_PLAN_VERSION,
    seed,
    variant,
    sourceCitySignature: city.signature || null,
    sourceParcelSignature: parcelPlan.signature,
    buildings,
    unplaced,
    stats,
    signature: '',
  }
  plan.signature = computeBuildingSignature(city, plan)
  stats.signatures.buildings = plan.signature
  return plan
}

// Haengt den Gebaeudeplan an ein bestehendes Stadtmodell an (idempotent).
// Aendert weder Stadt- noch Grundstuecksdaten; die bestehenden Felder
// (city.buildings der Stadtgenerierung 1.0.0, city.parcelPlan, city.parcels)
// bleiben unveraendert.
export function attachBuildingPlan(city) {
  if (!city || !Array.isArray(city.blocks)) return null
  if (city.buildingPlan) return city.buildingPlan
  if (!city.parcelPlan) attachParcelPlan(city)
  const plan = planBuildings(city)
  city.buildingPlan = plan
  city.placedBuildings = plan.buildings
  if (city.stats && typeof city.stats === 'object') {
    city.stats.placedBuildings = plan.stats.buildings
    city.stats.placedBuildingArea = plan.stats.builtArea
    city.stats.placedBuildingGfa = plan.stats.gfa
  }
  if (city.features && typeof city.features === 'object') {
    city.features.buildingTypes = { ...plan.stats.byType }
    city.features.buildingPlanSignature = plan.signature
  }
  return plan
}

export function describeBuildingPlan(plan) {
  if (!plan) return 'Keine Gebaeudeplanung vorhanden.'
  const s = plan.stats
  return 'Gebaeudeplan ' + plan.version + ' (' + plan.signature + '): ' + s.buildings + ' Gebaeude auf ' +
    s.builtParcels + ' von ' + s.buildableParcels + ' bebaubaren Grundstuecken, ' +
    Math.round(s.builtArea).toLocaleString('de-DE') + ' m² Bauflaeche, ' +
    Math.round(s.gfa).toLocaleString('de-DE') + ' m² Geschossflaeche.'
}

export { TYPE_SPECS, SUBTYPE_SPECS, FACILITY_TYPES }

