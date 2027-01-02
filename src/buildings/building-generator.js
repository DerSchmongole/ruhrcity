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
} from '../city/geometry.js'
import { attachParcelPlan, FACILITY_TYPES } from '../parcels/parcel-generator.js'
import { rowProfile, pickRowStoreys, chooseSingleFamilySubtype, singleFamilyAreaRange, villaStyle } from '../morphology/profiles.js'
import {
  candidateFrames,
  makeLayoutShape,
  validateComplexShape,
  complexPreferences,
  layoutAreaFactor,
  adaptiveComplexShapes,
  unionOutline,
  rectPoly,
  builtAreaOfParts,
  FACILITY_AREA_CAPS,
  LAYOUT_DEFS,
} from './complex-fit.js'

export const BUILDING_PLAN_VERSION = 'building-plan-1.2.2'
export const BUILDING_PLAN_ID = 'ruhrcity-buildings-1.2.2'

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
  singleFamilyHouse: Object.freeze({ aspect: [1.0, 1.55], maxAspect: 2.6, fill: [0.78, 0.94], minArea: 50, maxArea: 490, frontSetback: 4.0, sideSetback: 2.2, minPartDim: 4.2, parkingDepth: 0, parking: 'optional', driveway: 'always', storeyHeight: 2.95, roof: 'gabled' }),
  apartmentHouse: Object.freeze({ aspect: [1.15, 1.75], maxAspect: 4.0, fill: [0.70, 0.88], minArea: 110, maxArea: 520, frontSetback: 2.6, sideSetback: 2.0, minPartDim: 4.5, parkingDepth: 0, parking: 'optional', driveway: 'often', storeyHeight: 3.0, roof: 'mixed' }),
  apartmentBlock: Object.freeze({ aspect: [1.1, 1.65], maxAspect: 4.6, fill: [0.72, 0.90], minArea: 200, maxArea: 1800, frontSetback: 2.0, sideSetback: 1.6, minPartDim: 4.5, parkingDepth: 0, parking: 'optional', driveway: 'often', storeyHeight: 3.25, roof: 'flat' }),
  officeBuilding: Object.freeze({ aspect: [1.15, 1.8], maxAspect: 4.6, fill: [0.80, 0.95], minArea: 160, maxArea: 2200, frontSetback: 1.8, sideSetback: 1.0, minPartDim: 4.8, parkingDepth: 0, parking: 'preferred', driveway: 'often', storeyHeight: 3.65, roof: 'flat' }),
  shop: Object.freeze({ aspect: [1.25, 2.1], maxAspect: 5.5, fill: [0.80, 0.95], minArea: 110, maxArea: 3600, frontSetback: 1.8, sideSetback: 1.0, minPartDim: 4.8, parkingDepth: 0, parking: 'preferred', driveway: 'often', storeyHeight: 3.9, roof: 'flat' }),
  supermarket: Object.freeze({ aspect: [1.45, 2.3], maxAspect: 5.5, fill: [0.80, 0.94], minArea: 320, maxArea: 2600, frontSetback: 2.5, sideSetback: 1.5, minPartDim: 5.5, parkingDepth: 0, parking: 'required', driveway: 'always', storeyHeight: 5.6, roof: 'flat' }),
  industrialHall: Object.freeze({ aspect: [1.3, 2.35], maxAspect: 8.0, fill: [0.93, 0.98], minArea: 380, maxArea: 8000, frontSetback: 1.2, sideSetback: 0.8, minPartDim: 5.5, parkingDepth: 0, parking: 'required', driveway: 'always', storeyHeight: 7.2, roof: 'flat' }),
  warehouse: Object.freeze({ aspect: [1.4, 2.75], maxAspect: 8.5, fill: [0.93, 0.98], minArea: 520, maxArea: 10000, frontSetback: 1.2, sideSetback: 0.8, minPartDim: 5.8, parkingDepth: 0, parking: 'required', driveway: 'always', storeyHeight: 8.0, roof: 'flat' }),
  publicBuilding: Object.freeze({ aspect: [1.2, 1.9], maxAspect: 6.0, fill: [0.76, 0.93], minArea: 140, maxArea: 4200, frontSetback: 2.4, sideSetback: 1.5, minPartDim: 4.8, parkingDepth: 0, parking: 'preferred', driveway: 'always', storeyHeight: 3.6, roof: 'flat' }),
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
  compactHouse: Object.freeze({ minArea: 60, maxArea: 135, aspect: [1.0, 1.45], fill: [0.72, 0.92], frontSetback: 3.5, sideSetback: 2.0, storeyHeight: 2.95 }),
  townhouse: Object.freeze({ minArea: 80, maxArea: 155, aspect: [1.05, 1.55], fill: [0.72, 0.92], frontSetback: 3.8, sideSetback: 2.2, storeyHeight: 2.95 }),
  house: Object.freeze({ minArea: 120, maxArea: 360, aspect: [1.05, 1.65], fill: [0.68, 0.9], frontSetback: 4.5, sideSetback: 2.4, storeyHeight: 2.95 }),
  villa: Object.freeze({ minArea: 190, maxArea: 490, aspect: [1.08, 1.75], fill: [0.82, 0.95], frontSetback: 4.5, sideSetback: 2.4, parkingDepth: 0, storeyHeight: 3.15, roof: 'gabled' }),
  urbanBlock: Object.freeze({ minArea: 220, maxArea: 1800, fill: [0.72, 0.9] }),
  rowHouse: Object.freeze({ minArea: 70, maxArea: 320, storeyHeight: 3.05 }),
  // Reihenladen teilen die Shop-Basisspezifikation; die Werte stehen hier
  // ausdruecklich, damit der Untertyp im Manifest dokumentiert ist.
  rowShop: Object.freeze({ minArea: 110, maxArea: 3600, aspect: [1.25, 2.1], fill: [0.8, 0.95], frontSetback: 1.8, sideSetback: 1.0, storeyHeight: 3.9 }),
  university: Object.freeze({ minArea: 520, storeyHeight: 3.95, aspect: [1.15, 1.85], fill: [0.76, 0.93], parkingDepth: 0, frontSetback: 2.4, sideSetback: 1.4 }),
  hospital: Object.freeze({ minArea: 540, storeyHeight: 3.8, aspect: [1.15, 1.85], fill: [0.76, 0.93], parkingDepth: 0, frontSetback: 2.4, sideSetback: 1.4 }),
  school: Object.freeze({ minArea: 270, storeyHeight: 3.55, aspect: [1.25, 2.0], fill: [0.76, 0.93], parkingDepth: 0, frontSetback: 2.2, sideSetback: 1.4 }),
  kindergarten: Object.freeze({ minArea: 130, storeyHeight: 3.35, aspect: [1.1, 1.7], fill: [0.72, 0.91], parkingDepth: 0, frontSetback: 2.0, sideSetback: 1.2 }),
  station: Object.freeze({ minArea: 330, storeyHeight: 5.4, aspect: [1.9, 3.1], fill: [0.76, 0.93], parkingDepth: 0, frontSetback: 2.0, sideSetback: 1.2 }),
  administration: Object.freeze({ minArea: 240, storeyHeight: 3.65, aspect: [1.15, 1.75], fill: [0.78, 0.94], parkingDepth: 0, frontSetback: 1.8, sideSetback: 1.0 }),
  retailMall: Object.freeze({ minArea: 760, storeyHeight: 5.0, aspect: [1.45, 2.2], fill: [0.84, 0.95], parkingDepth: 0, frontSetback: 2.0, sideSetback: 1.2 }),
  logisticsHub: Object.freeze({ minArea: 840, storeyHeight: 8.6, aspect: [1.5, 2.5], fill: [0.82, 0.95], parkingDepth: 0, frontSetback: 1.5, sideSetback: 1.0 }),
  industryPark: Object.freeze({ minArea: 340, storeyHeight: 7.4, aspect: [1.35, 2.2], fill: [0.82, 0.95], parkingDepth: 0, frontSetback: 1.5, sideSetback: 1.0 }),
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

// Robuste innere Ueberlappung auch fuer konkave Hullen (z. B. U-Form mit
// offenem Ladehof): Kantenschnitt oder ein echt innenliegender Punkt.
function polygonsInteriorOverlap(a, b) {
  const ba = polygonBoundingBox(a)
  const bb = polygonBoundingBox(b)
  if (ba.maxX < bb.minX - 1e-4 || bb.maxX < ba.minX - 1e-4 || ba.maxZ < bb.minZ - 1e-4 || bb.maxZ < ba.minZ - 1e-4) return false
  for (let i = 0; i < a.length; i++) {
    for (let j = 0; j < b.length; j++) {
      if (properCross(a[i], a[(i + 1) % a.length], b[j], b[(j + 1) % b.length])) return true
    }
  }
  for (const p of a) if (strictInteriorPoint(p, b)) return true
  for (const p of b) if (strictInteriorPoint(p, a)) return true
  const ca = polygonCentroid(a)
  if (strictInteriorPoint(ca, a) && strictInteriorPoint(ca, b)) return true
  const cb = polygonCentroid(b)
  if (strictInteriorPoint(cb, b) && strictInteriorPoint(cb, a)) return true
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
    // Offener Innenhof der U-Form (Bestand fuer Wohnbloecke). Bei Hallen und
    // Einrichtungen wird er als Freiflaeche/Yard ausserhalb der Huelle gefuehrt
    // und in placeOne nicht als Gebaeudehof gezaehlt.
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
    // Verbundener Campus: Hauptriegel plus anliegender Pavillon (bzw. zwei
    // anliegende Pavillons). Die Huelle ist die exakte Vereinigung der Teile,
    // keine konvexe Huelle mit leeren Luecken.
    const mainD = d * params.mainF
    const remD = d - mainD
    if (mainD < 4.6 || remD < 4.2 || w < 11) return null
    const parts = [{ x0, z0, w, d: mainD }]
    if (params.count === 1) {
      const pavW = Math.max(4.4, w * params.pavF)
      const px = params.align === 0 ? x0 : params.align === 1 ? x0 + w - pavW : x0 + (w - pavW) / 2
      parts.push({ x0: px, z0: z0 + mainD, w: pavW, d: remD })
    } else {
      const splitF = params.splitF || 0.5
      const p1W = w * splitF
      const p2W = w - p1W
      if (p1W < 4.2 || p2W < 4.2) return null
      parts.push({ x0, z0: z0 + mainD, w: p1W, d: remD })
      parts.push({ x0: x0 + p1W, z0: z0 + mainD, w: p2W, d: remD })
    }
    const footprintLocal = unionOutline(parts)
    if (footprintLocal.length < 4) return null
    return { shape: name, parts, footprintLocal, courtyardLocal: null }
  }
  return null
}

function builtAreaOf(parts) {
  let s = 0
  for (const p of parts) s += p.w * p.d
  return s
}

function minDistanceToEdges(p, edges) {
  let best = Infinity
  for (let i = 0; i < edges.length; i++) {
    const d = distancePointToSegment(p, edges[i].a, edges[i].b).distance
    if (d < best) best = d
  }
  return best
}

function parcelEdgesLocal(parcelLocal) {
  const out = []
  for (let i = 0; i < parcelLocal.length; i++) out.push({ a: parcelLocal[i], b: parcelLocal[(i + 1) % parcelLocal.length] })
  return out
}

// Frontkanten des Grundstuecks in lokalen Koordinaten (echte Strassenfront).
function frontEdgesLocalOf(parcel, frame) {
  const edges = []
  const fr = parcel.frontage && Array.isArray(parcel.frontage.edges) ? parcel.frontage.edges : []
  for (const e of fr) {
    if (e && e.a && e.b && Number.isFinite(e.a.x) && Number.isFinite(e.b.x)) {
      edges.push({ a: frame.toLocal(e.a), b: frame.toLocal(e.b) })
    }
  }
  if (edges.length) return edges
  const poly = parcel.polygon
  if (frame.frontEdgeIndex >= 0 && frame.frontEdgeIndex < poly.length) {
    edges.push({ a: frame.toLocal(poly[frame.frontEdgeIndex]), b: frame.toLocal(poly[(frame.frontEdgeIndex + 1) % poly.length]) })
    return edges
  }
  // Rueckfall: Kante mit dem kuerzesten Abstand zum Zugangspunkt.
  if (parcel.access && Number.isFinite(parcel.access.x)) {
    const acc = frame.toLocal({ x: parcel.access.x, z: parcel.access.z })
    let best = null
    for (let i = 0; i < poly.length; i++) {
      const a = frame.toLocal(poly[i])
      const b = frame.toLocal(poly[(i + 1) % poly.length])
      const d = distancePointToSegment(acc, a, b).distance
      if (!best || d < best.d) best = { a, b, d }
    }
    if (best) edges.push({ a: best.a, b: best.b })
  }
  return edges
}

// Prueft einen Bauentwurf vollstaendig in lokalen Koordinaten. Front- und
// Seitenabstaende werden gegen die echte Parzellenfront bzw. die uebrigen
// Parzellenkanten gemessen, nicht gegen lokales z = 0. So funktioniert die
// Pruefung auch bei gedrehtem Gebaeuderahmen.
function validateLocal(cfg, shape, opts = {}) {
  const { parcelLocal, envLocal, maxBuilt, coverageCap, minBuilt, minPartDim, frontSetback, sideSetback } = cfg
  const frontEdges = cfg.frontEdgesLocal && cfg.frontEdgesLocal.length ? cfg.frontEdgesLocal : null
  const allEdges = cfg.parcelEdges && cfg.parcelEdges.length ? cfg.parcelEdges : parcelEdgesLocal(parcelLocal)
  const fail = () => false
  if (!shape || !shape.parts.length) return fail('shape')
  const built = builtAreaOf(shape.parts)
  if (built < minBuilt - 0.01 || built > maxBuilt + 0.008 || built > coverageCap + 0.008) return fail('built')
  if (opts.maxBuiltHard !== undefined && built > opts.maxBuiltHard + 0.5) return fail('hard')
  const footprintArea = polygonArea(shape.footprintLocal)
  if (footprintArea < built - 0.05 || footprintArea > cfg.envArea + 0.05) return fail('fpArea')
  if (shape.complex) {
    const complexCheck = validateComplexShape(shape)
    if (!complexCheck.ok) return fail('complex:' + complexCheck.reason)
  }
  const step = opts.step || 1.3
  const frontTag = allEdges.map(e => (frontEdges || []).some(fe =>
    (Math.abs(fe.a.x - e.a.x) < 0.01 && Math.abs(fe.a.z - e.a.z) < 0.01 && Math.abs(fe.b.x - e.b.x) < 0.01 && Math.abs(fe.b.z - e.b.z) < 0.01) ||
    (Math.abs(fe.a.x - e.b.x) < 0.01 && Math.abs(fe.a.z - e.b.z) < 0.01 && Math.abs(fe.b.x - e.a.x) < 0.01 && Math.abs(fe.b.z - e.a.z) < 0.01)))
  const taggedFront = frontEdges && frontTag.some(Boolean) ? true : false
  const sideLim2 = Math.max(0, sideSetback - 0.04) ** 2
  const frontLim2 = Math.max(0, frontSetback - 0.04) ** 2
  const segDist2 = (px, pz, ax, az, bx, bz) => {
    const dx = bx - ax, dz = bz - az
    const len2 = dx * dx + dz * dz
    let t = len2 > 1e-12 ? ((px - ax) * dx + (pz - az) * dz) / len2 : 0
    if (t < 0) t = 0; else if (t > 1) t = 1
    const qx = ax + dx * t - px, qz = az + dz * t - pz
    return qx * qx + qz * qz
  }
  const checkSamples = (poly) => {
    const samples = localSamples(poly, step)
    const c = polygonCentroid(poly)
    if (poly.length >= 3 && pointInPolygon(c, poly)) samples.push(c)
    for (const s of samples) {
      const sp = () => 'env/x=' + s.x.toFixed(1) + '/z=' + s.z.toFixed(1)
      const inEnv = pointInPolygon(s, envLocal)
      // Enge Toleranz (1,2 cm): Baukoerper muessen auch nach Welt-Rundung
      // eindeutig im Baufenster und Grundstueck liegen (Pruefung 2 cm).
      if (!inEnv && pointToPolygonEdgesDistance(s, envLocal).distance > 0.012) return fail('notEnv:' + sp())
      if (!inEnv && !pointInPolygon(s, parcelLocal) && pointToPolygonEdgesDistance(s, parcelLocal).distance > 0.012) return fail('notParcel:' + sp())
      if (taggedFront) {
        for (let ei = 0; ei < allEdges.length; ei++) {
          const e = allEdges[ei]
          const d2 = segDist2(s.x, s.z, e.a.x, e.a.z, e.b.x, e.b.z)
          if (d2 < sideLim2) return fail('side:' + sp())
          if (frontTag[ei] && d2 < frontLim2) return fail('front:' + sp())
        }
      } else if (frontEdges) {
        let fd2 = Infinity
        for (let ei = 0; ei < frontEdges.length; ei++) {
          const e = frontEdges[ei]
          const d2 = segDist2(s.x, s.z, e.a.x, e.a.z, e.b.x, e.b.z)
          if (d2 < fd2) fd2 = d2
        }
        if (fd2 < frontLim2) return fail('front:' + sp())
        for (let ei = 0; ei < allEdges.length; ei++) {
          const e = allEdges[ei]
          if (segDist2(s.x, s.z, e.a.x, e.a.z, e.b.x, e.b.z) < sideLim2) return fail('side:' + sp())
        }
      } else {
        if (s.z < frontSetback - 0.04) return fail('frontZ:' + sp())
        for (let ei = 0; ei < allEdges.length; ei++) {
          const e = allEdges[ei]
          if (segDist2(s.x, s.z, e.a.x, e.a.z, e.b.x, e.b.z) < sideLim2) return fail('side:' + sp())
        }
      }
    }
    return true
  }
  for (const part of shape.parts) {
    if (part.role === 'gang') {
      if (part.w < 4 - 0.01 || part.d < 4 - 0.01) return fail('gangDim')
    } else if (part.w < minPartDim - 0.01 || part.d < minPartDim - 0.01) return fail('partDim')
    const rp = rectLocal(part.x0, part.z0, part.w, part.d)
    if (!checkSamples(rp)) return false
  }
  if (!checkSamples(shape.footprintLocal)) return false
  // Jeder Baukoerper liegt innerhalb der aeusseren Huelle.
  for (const part of shape.parts) {
    const rp = rectLocal(part.x0, part.z0, part.w, part.d)
    for (const s of localSamples(rp, 1.8)) if (!pointInsideOrOn(s, shape.footprintLocal)) return fail('partNotInFp')
  }
  // Baukoerper ueberlappen sich nicht (gemeinsame Kanten sind erlaubt).
  for (let i = 0; i < shape.parts.length; i++) {
    const a = rectCornersLocal(shape.parts[i])
    for (let j = i + 1; j < shape.parts.length; j++) {
      if (interiorOverlap(a, rectCornersLocal(shape.parts[j]))) return fail('overlap')
    }
  }
  if (shape.courtyardLocal) {
    const ca = polygonArea(shape.courtyardLocal)
    if (ca < 16) return fail('courtyard')
  }
  if (cfg.avoid && cfg.avoid.length) {
    for (const av of cfg.avoid) {
      if (!av) continue
      if (polygonsInteriorOverlap(shape.footprintLocal, av)) return fail('avoidFp')
      for (const part of shape.parts) if (polygonsInteriorOverlap(rectCornersLocal(part), av)) return fail('avoidPart')
    }
  }
  return true
}

// ---------------------------------------------------------------------------
// Typauswahl und Formpraeferenzen
// ---------------------------------------------------------------------------
function chooseTypeInfo(parcel, rng, forced = null) {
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
    case 'singleFamily': {
      const sub = forced && forced.subtype ? forced.subtype : chooseSingleFamilySubtype(parcel.area, rng)
      const info = { type: 'singleFamilyHouse', subtype: sub, name: null, facilityType: null }
      if (sub === 'villa') info.villaStyle = villaStyle(parcel.variant || 'standard', rng)
      return info
    }
    case 'residential':
      if (parcel.area >= 900 ? r < 0.82 : (parcel.area >= 450 && r < 0.18)) return { type: 'apartmentBlock', subtype: 'urbanBlock', name: null, facilityType: null }
      return { type: 'apartmentHouse', subtype: 'house', name: null, facilityType: null }
    case 'downtownCore':
      if (r < 0.42) return { type: 'officeBuilding', subtype: 'office', name: null, facilityType: null }
      // Wohnblock erst ab 450 m2 (Regel 2.5 C: kein apartmentBlock < 450 m2).
      if (r < 0.8 && parcel.area >= 450) return { type: 'apartmentBlock', subtype: 'block', name: null, facilityType: null }
      if (r < 0.92 || parcel.area < 450) return { type: 'shop', subtype: 'mixed', name: null, facilityType: null }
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
    if (sub === 'villa') {
      const style = typeInfo.villaStyle || null
      const order = [style && style.shape, 'lShape', 'uShape', 'tShape', 'campus', 'rect'].filter(Boolean)
      const seenV = new Set()
      for (const name of order) {
        if (seenV.has(name)) continue
        seenV.add(name)
        if (name === 'rect') add('rect', { aspect: aspect(1.08, 1.55) })
        else if (name === 'lShape') add('lShape', { aspect: aspect(1.08, 1.65), side: rng() < 0.5 ? 0 : 1, cwF: 0.34 + rng() * 0.12, cdF: 0.34 + rng() * 0.14 })
        else if (name === 'uShape') add('uShape', { aspect: aspect(1.1, 1.6), barF: 0.38 + rng() * 0.08, wingF: 0.28 + rng() * 0.06 })
        else if (name === 'tShape') add('tShape', { aspect: aspect(1.1, 1.6), barF: 0.42 + rng() * 0.1, stemF: 0.42 + rng() * 0.1, shift: 0.3 + rng() * 0.4 })
        else if (name === 'campus') add('campus', { aspect: aspect(1.1, 1.55), mainF: 0.44 + rng() * 0.1, gap: 2.8 + rng() * 1.0, count: 1, pavF: 0.5 + rng() * 0.16, align: Math.floor(rng() * 3), splitF: 0.45 })
      }
      add('rect', { aspect: aspect(1.05, 1.5) })
    } else {
      const pick = Math.floor(rng() * 4)
      if (pick === 0) add('rect', { aspect: aspect(1.0, 1.35) })
      else if (pick === 1) add('lShape', { aspect: aspect(1.05, 1.6), side: rng() < 0.5 ? 0 : 1, cwF: 0.36 + rng() * 0.14, cdF: 0.36 + rng() * 0.14 })
      else if (pick === 2) add('rect', { aspect: aspect(1.25, 1.6) })
      else add('lShape', { aspect: aspect(1.0, 1.5), side: rng() < 0.5 ? 0 : 1, cwF: 0.34 + rng() * 0.16, cdF: 0.34 + rng() * 0.16 })
      add('rect', { aspect: aspect(1.0, 1.5) })
    }
  } else if (t === 'apartmentHouse') {
    // Mehrfamilienhaeuser koennen einen offenen U-Hof ausbilden (Licht, Eingang,
    // gemeinsamer Freiraum); die uebrigen Formen bleiben bevorzugt.
    if (rng() < 0.34) add('uShape', { aspect: aspect(1.12, 1.65), barF: 0.4 + rng() * 0.1, wingF: 0.28 + rng() * 0.08 })
    if (rng() < 0.22) add('tShape', { aspect: aspect(1.15, 1.7), barF: 0.42 + rng() * 0.14, stemF: 0.42 + rng() * 0.12, shift: 0.2 + rng() * 0.6 })
    add('lShape', { aspect: aspect(1.15, 1.7), side: rng() < 0.5 ? 0 : 1, cwF: 0.34 + rng() * 0.14, cdF: 0.34 + rng() * 0.16 })
    add('rect', { aspect: aspect(1.2, 1.8) })
    add('tShape', { aspect: aspect(1.15, 1.7), barF: 0.42 + rng() * 0.14, stemF: 0.42 + rng() * 0.12, shift: 0.2 + rng() * 0.6 })
  } else if (t === 'apartmentBlock') {
    // Geschlossene Hoefe: kraeftige Ringtiefe, damit auch grosse Stadtbloecke
    // ihre Zielflaeche im Hofgrundriss erreichen koennen.
    if (rng() < 0.62) add('courtyard', { aspect: aspect(1.12, 1.55), wingT: 4.8 + rng() * 4.2 })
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
      // Kompakterer Campus (hoeherer Bauanteil), damit die 55-75 % des
      // Baufensters (2.4 A/2.5 E) auch bei unregelmaessigen Grundstuecken
      // erreichbar bleiben.
      add('campus', { aspect: aspect(1.15, 1.8), mainF: 0.56 + rng() * 0.1, gap: 2.8 + rng() * 1.4, count: rng() < 0.55 ? 1 : 2, pavF: 0.62 + rng() * 0.18, align: Math.floor(rng() * 3), splitF: 0.42 + rng() * 0.08 })
      add('campus', { aspect: aspect(1.15, 1.7), mainF: 0.58 + rng() * 0.08, gap: 2.6 + rng() * 1.2, count: 1, pavF: 0.64 + rng() * 0.14, align: rng() < 0.5 ? 0 : 1, splitF: 0.45 })
      add('lShape', { aspect: aspect(1.2, 1.8), side: rng() < 0.5 ? 0 : 1, cwF: 0.3 + rng() * 0.12, cdF: 0.28 + rng() * 0.12 })
      add('uShape', { aspect: aspect(1.15, 1.7), barF: 0.42 + rng() * 0.1, wingF: 0.27 + rng() * 0.08 })
      add('rect', { aspect: aspect(1.2, 1.8) })
    } else if (sub === 'school') {
      add('lShape', { aspect: aspect(1.25, 1.9), side: rng() < 0.5 ? 0 : 1, cwF: 0.3 + rng() * 0.12, cdF: 0.3 + rng() * 0.12 })
      add('uShape', { aspect: aspect(1.2, 1.8), barF: 0.42 + rng() * 0.1, wingF: 0.27 + rng() * 0.08 })
      add('campus', { aspect: aspect(1.25, 1.9), mainF: 0.56 + rng() * 0.08, gap: 2.8 + rng() * 1.2, count: 1, pavF: 0.62 + rng() * 0.14, align: Math.floor(rng() * 3), splitF: 0.45 })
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
// Parkflaechen und Zufahrten (lokal, strassenbezogen auch bei gedrehtem Rahmen)
// ---------------------------------------------------------------------------
function strictInteriorPoint(p, rp) {
  return pointInPolygon(p, rp) && pointToPolygonEdgesDistance(p, rp).distance > 0.1
}

function rectInsideAndClear(rect, ctx) {
  const { parcelLocal, envLocal, parts, footprintLocal } = ctx
  const rp = rectLocal(rect.x0, rect.z0, rect.w, rect.d)
  const samples = localSamples(rp, 1.2)
  samples.push(polygonCentroid(rp))
  for (const s of samples) {
    if (!pointInPolygon(s, envLocal)) return false
    if (!pointInPolygon(s, parcelLocal)) return false
  }
  // Zugangspunkt bleibt frei.
  if (ctx.accessLocal && strictInteriorPoint(ctx.accessLocal, rp)) return false
  // Keine Ueberlappung mit Baukoerpern oder der aeusseren Gebaeudehuelle.
  if (interiorOverlap(rp, footprintLocal)) return false
  for (const p of parts) if (interiorOverlap(rp, rectCornersLocal(p))) return false
  for (const s of samples) if (pointInPolygon(s, footprintLocal)) return false
  if (ctx.extraObstacles) for (const o of ctx.extraObstacles) {
    if (!o) continue
    if (interiorOverlap(rp, o)) return false
    for (const s of samples) if (pointInPolygon(s, o)) return false
  }
  return true
}

// Parkflaeche rund um das Gebaeude, bevorzugt auf der Strassenseite und an
// der Zufahrtsachse (ctx.accessLocal). Funktioniert in jedem gedrehten Rahmen.
function placeParking(shape, ctx, spec, rng) {
  const { envBounds, footprintBounds } = ctx
  const envMinX = envBounds.minX + 0.25
  const envMaxX = envBounds.maxX - 0.25
  const envMinZ = envBounds.minZ + 0.2
  const envMaxZ = envBounds.maxZ - 0.2
  const envW = envMaxX - envMinX
  const envH = envMaxZ - envMinZ
  if (envW < 4.2 || envH < 4.2) return null
  const f = footprintBounds
  const fw = f.maxX - f.minX
  const fh = f.maxZ - f.minZ
  const accessLocal = ctx.accessLocal || null
  const fcx = (f.minX + f.maxX) / 2
  const fcz = (f.minZ + f.maxZ) / 2
  const cands = []
  const addCand = (x0, z0, w, d) => {
    if (w < 4 || d < 4 || w * d < 16) return
    cands.push({ x0, z0, w, d })
  }
  // Horizontale Baender (entlang x) oberhalb/unterhalb des Fussabdrucks.
  const lowDepth = f.minZ - envMinZ - 0.3
  if (lowDepth >= 4) {
    const d = Math.min(lowDepth, 14)
    const baseW = clamp(Math.max(fw, 4) * (0.55 + rng() * 0.35), 4.4, envW)
    const cx = clamp(fcx, envMinX + baseW / 2, envMaxX - baseW / 2)
    addCand(cx - baseW / 2, envMinZ, baseW, d)
    if (accessLocal) {
      const wA = clamp(Math.max(baseW, 5), 4.4, envW)
      addCand(clamp(accessLocal.x - wA / 2, envMinX, envMaxX - wA), envMinZ, wA, d)
    }
    if (envW - baseW > 4.4) {
      addCand(envMinX, envMinZ, Math.min(envW, 6.5), Math.min(d, 9))
      addCand(envMaxX - Math.min(envW, 6.5), envMinZ, Math.min(envW, 6.5), Math.min(d, 9))
    }
  }
  const highDepth = envMaxZ - f.maxZ - 0.3
  if (highDepth >= 4) {
    const d = Math.min(highDepth, 14)
    const baseW = clamp(Math.max(fw, 4) * (0.55 + rng() * 0.35), 4.4, envW)
    const cx = clamp(fcx, envMinX + baseW / 2, envMaxX - baseW / 2)
    addCand(cx - baseW / 2, f.maxZ + 0.3, baseW, d)
    if (accessLocal) {
      const wA = clamp(Math.max(baseW, 5), 4.4, envW)
      addCand(clamp(accessLocal.x - wA / 2, envMinX, envMaxX - wA), f.maxZ + 0.3, wA, d)
    }
  }
  // Vertikale Baender (entlang z) links/rechts des Fussabdrucks.
  const leftW = f.minX - envMinX - 0.3
  if (leftW >= 4) {
    const w = Math.min(leftW, 9.5)
    const d = Math.min(envH, Math.max(4, fh * (0.7 + rng() * 0.3)))
    const cz = clamp(fcz, envMinZ + d / 2, envMaxZ - d / 2)
    addCand(envMinX, cz - d / 2, w, d)
    if (accessLocal) {
      const dA = clamp(Math.max(d, 5), 4, envH)
      addCand(envMinX, clamp(accessLocal.z - dA / 2, envMinZ, envMaxZ - dA), w, dA)
    }
  }
  const rightW = envMaxX - f.maxX - 0.3
  if (rightW >= 4) {
    const w = Math.min(rightW, 9.5)
    const d = Math.min(envH, Math.max(4, fh * (0.7 + rng() * 0.3)))
    const cz = clamp(fcz, envMinZ + d / 2, envMaxZ - d / 2)
    addCand(envMaxX - w, cz - d / 2, w, d)
    if (accessLocal) {
      const dA = clamp(Math.max(d, 5), 4, envH)
      addCand(envMaxX - w, clamp(accessLocal.z - dA / 2, envMinZ, envMaxZ - dA), w, dA)
    }
  }
  if (!cands.length) return null
  // Strassenrichtung: Vektor vom Gebaeudezentrum zum Zugangspunkt (bzw. zur
  // lokalen Front, wenn kein Zugang vorliegt).
  let dir = { x: 0, z: -1 }
  if (accessLocal) {
    const dx = accessLocal.x - fcx, dz = accessLocal.z - fcz
    const len = Math.hypot(dx, dz)
    if (len > 0.5) dir = { x: dx / len, z: dz / len }
  }
  let best = null
  for (const c of cands) {
    const cx = c.x0 + c.w / 2, cz = c.z0 + c.d / 2
    const dx = cx - fcx, dz = cz - fcz
    const len = Math.max(0.1, Math.hypot(dx, dz))
    const dot = (dx / len) * dir.x + (dz / len) * dir.z
    const placement = dot > 0.35 ? 'front' : dot < -0.35 ? 'rear' : 'side'
    const accessDist = accessLocal ? Math.hypot(cx - accessLocal.x, cz - accessLocal.z) : 0
    const align = accessLocal && (Math.abs(cx - accessLocal.x) <= c.w / 2 + 0.5 || Math.abs(cz - accessLocal.z) <= c.d / 2 + 0.5) ? -8 : 0
    const score = accessDist + align - Math.min(18, c.w * c.d * 0.012)
    const r = { x0: c.x0, z0: c.z0, w: c.w, d: c.d }
    if (!rectInsideAndClear(r, ctx)) continue
    if (!best || score < best.score) best = { rect: r, placement, score }
  }
  return best ? { rect: best.rect, placement: best.placement } : null
}

// Rueckfall fuer gedrehte oder unregelmaessige Baufenster: sucht achsenparallel
// im Rahmen ein freies Rechteck im Baufenster (ohne Ueberlappung mit Gebaeude,
// Parken, Yard, Dienstband oder Ladezone) und bevorzugt grosse, nahe der
// Zufahrt liegende Flaechen. Deterministisch, ohne RNG-Verbrauch.
function placeParkingFallback(shape, ctx, spec, rng) {
  const { envBounds, footprintBounds } = ctx
  const envMinX = envBounds.minX + 0.25
  const envMaxX = envBounds.maxX - 0.25
  const envMinZ = envBounds.minZ + 0.2
  const envMaxZ = envBounds.maxZ - 0.2
  const envW = envMaxX - envMinX
  const envH = envMaxZ - envMinZ
  if (envW < 4.2 || envH < 4.2) return null
  const accessLocal = ctx.accessLocal || null
  const f = footprintBounds
  const fcx = (f.minX + f.maxX) / 2
  const fcz = (f.minZ + f.maxZ) / 2
  let dir = { x: 0, z: -1 }
  if (accessLocal) {
    const dx = accessLocal.x - fcx, dz = accessLocal.z - fcz
    const len = Math.hypot(dx, dz)
    if (len > 0.5) dir = { x: dx / len, z: dz / len }
  }
  const sizes = [[20, 7], [15, 5.5], [11, 4.8], [8, 4.3], [5, 4.0]]
  for (const [sw, sd] of sizes) {
    const dims = [[sw, sd]]
    if (Math.abs(sw - sd) > 0.4 && sd <= envW + 1e-6 && sw <= envH + 1e-6) dims.push([sd, sw])
    let best = null
    for (const [w, d] of dims) {
      if (w > envW + 1e-6 || d > envH + 1e-6) continue
      const maxX = envMaxX - w
      const maxZ = envMaxZ - d
      if (maxX < envMinX - 1e-6 || maxZ < envMinZ - 1e-6) continue
      const stepX = Math.max(1.0, (maxX - envMinX) / 40)
      const stepZ = Math.max(1.0, (maxZ - envMinZ) / 40)
      const nx = Math.max(1, Math.round((maxX - envMinX) / stepX) + 1)
      const nz = Math.max(1, Math.round((maxZ - envMinZ) / stepZ) + 1)
      for (let iz = 0; iz < nz; iz++) {
        const z0 = Math.min(maxZ, envMinZ + (maxZ - envMinZ) * (nz === 1 ? 0 : iz / (nz - 1)))
        for (let ix = 0; ix < nx; ix++) {
          const x0 = Math.min(maxX, envMinX + (maxX - envMinX) * (nx === 1 ? 0 : ix / (nx - 1)))
          const r = { x0, z0, w, d }
          if (!rectInsideAndClear(r, ctx)) continue
          const cx = x0 + w / 2, cz = z0 + d / 2
          const dx = cx - fcx, dz = cz - fcz
          const len = Math.max(0.1, Math.hypot(dx, dz))
          const dot = (dx / len) * dir.x + (dz / len) * dir.z
          const placement = dot > 0.35 ? 'front' : dot < -0.35 ? 'rear' : 'side'
          const accessDist = accessLocal ? Math.hypot(cx - accessLocal.x, cz - accessLocal.z) : 0
          const align = accessLocal && (Math.abs(cx - accessLocal.x) <= w / 2 + 0.5 || Math.abs(cz - accessLocal.z) <= d / 2 + 0.5) ? -8 : 0
          const score = accessDist + align - Math.min(18, w * d * 0.012)
          if (!best || score < best.score) best = { rect: r, placement, score }
        }
      }
    }
    if (best) return { rect: best.rect, placement: best.placement }
  }
  return null
}

function rectClearOfObstacles(rect, parcelLocal, obstacles, accessLocal, opts = {}) {
  const rp = rectLocal(rect.x0, rect.z0, rect.w, rect.d)
  const samples = localSamples(rp, 1.2)
  samples.push(polygonCentroid(rp))
  for (const s of samples) {
    if (!pointInPolygon(s, parcelLocal) && pointToPolygonEdgesDistance(s, parcelLocal).distance > (opts.edgeTol ?? 0.02)) return false
  }
  if (opts.envLocal) {
    for (const s of samples) if (!pointInPolygon(s, opts.envLocal) && pointToPolygonEdgesDistance(s, opts.envLocal).distance > 0.02) return false
  }
  if (accessLocal && strictInteriorPoint(accessLocal, rp)) return false
  for (const o of obstacles || []) {
    if (!o) continue
    if (interiorOverlap(rp, o)) return false
    for (const s of samples) if (pointInPolygon(s, o)) return false
  }
  return true
}

// Zufahrt von der tatsaechlichen Parzellenfront (Zugangspunkt) bis zur
// Parkflaeche oder zum Gebaeude. Achsenparallel im Rahmen; je nach Rahmen-
// drehung wird die lokale x- oder z-Achse gewaehlt. Die Breite darf an einer
// schraegen Front innerhalb eines kleinen Korridors seitlich versetzt werden,
// damit der Schacht nicht ueber die Parzellengrenze hinausragt.
function placeDriveway(parcel, frame, local, shape, parking, ctx, spec, width) {
  const access = parcel && parcel.access
  if (!access || access.type !== 'street') return null
  const a = { x: access.x, z: access.z }
  const pA = ctx.accessLocal || local.toLocal(a)
  const f = ctx.footprintBounds
  const obstacles = [shape.footprintLocal, ...shape.parts.map(rectCornersLocal)]
  if (ctx.extraObstacles) for (const o of ctx.extraObstacles) if (o) obstacles.push(o)
  const parkingRect = parking ? rectLocal(parking.rect.x0, parking.rect.z0, parking.rect.w, parking.rect.d) : null
  const partPolys = shape.parts.map(rectCornersLocal)
  const targets = []
  if (parking) targets.push({ kind: 'parking', x0: parking.rect.x0, x1: parking.rect.x0 + parking.rect.w, z0: parking.rect.z0, z1: parking.rect.z0 + parking.rect.d, polys: [parkingRect] })
  targets.push({ kind: 'footprint', x0: f.minX, x1: f.maxX, z0: f.minZ, z1: f.maxZ, polys: [shape.footprintLocal, ...partPolys] })
  const parcelEdges = ctx.parcelEdges || parcelEdgesLocal(ctx.parcelLocal)
  const pointPolyGap = (pt, poly) => pointInPolygon(pt, poly) ? 0 : distancePointToPolygonEdges(pt, poly)
  const distancePointToPolygonEdges = (pt, poly) => {
    let best = Infinity
    for (let i = 0; i < poly.length; i++) {
      const d = distancePointToSegment(pt, poly[i], poly[(i + 1) % poly.length]).distance
      if (d < best) best = d
    }
    return best
  }
  const rectPolyGap = (rp, poly) => {
    let best = Infinity
    for (const p of rp) {
      const d = pointPolyGap(p, poly)
      if (d < best) best = d
      if (d === 0) return 0
    }
    for (const p of poly) {
      const d = distancePointToPolygonEdges(p, rp)
      if (d < best) best = d
      if (d === 0) return 0
    }
    return best
  }
  const candidates = []
  const contactLimit = Math.max(1.5, width * 0.65 + 0.6)
  const tryRect = (r, axis, target) => {
    const rp = rectLocal(r.x0, r.z0, r.w, r.d)
    if (r.w < 1 || r.d < 1) return
    const x0 = r.x0, x1 = r.x0 + r.w, z0 = r.z0, z1 = r.z0 + r.d
    // Schnelle Vorabpruefung: Zielkontakt und Gebaeudeueberlappung per Box.
    if (x1 < target.x0 - 0.6 || x0 > target.x1 + 0.6 || z1 < target.z0 - 0.6 || z0 > target.z1 + 0.6) return
    if (x0 < f.maxX && x1 > f.minX && z0 < f.maxZ && z1 > f.minZ) {
      if (interiorOverlap(rp, shape.footprintLocal)) return
      for (const part of partPolys) if (interiorOverlap(rp, part)) return
    }
    if (parkingRect && x1 > parkingRect[0].x && x0 < parkingRect[2].x && z1 > parkingRect[0].z && z0 < parkingRect[2].z) {
      if (interiorOverlap(rp, parkingRect)) return
    }
    const contactDist = Math.min(
      distancePointToSegment(pA, rp[0], rp[1]).distance,
      distancePointToSegment(pA, rp[1], rp[2]).distance,
      distancePointToSegment(pA, rp[2], rp[3]).distance,
      distancePointToSegment(pA, rp[3], rp[0]).distance,
    )
    if (contactDist > contactLimit) return
    // Beginn an der Parzellenfront: mindestens eine Ecke nahe der Grenze.
    let boundaryDist = Infinity
    for (const q of rp) {
      for (let ei = 0; ei < parcelEdges.length; ei++) {
        const e = parcelEdges[ei]
        const d = distancePointToSegment(q, e.a, e.b).distance
        if (d < boundaryDist) boundaryDist = d
      }
      if (boundaryDist === 0) break
    }
    if (boundaryDist > 1.2) return
    // Kontakt zur Parkflaeche oder zum Gebaeude (mindestens 0,5 m Ueberdeckung
    // entlang einer Kante); fuer Gebaeude zaehlen die echten Teile.
    let gap = Infinity
    for (const poly of target.polys) {
      const g = rectPolyGap(rp, poly)
      if (g < gap) gap = g
      if (gap <= 0.6) break
    }
    if (gap > 0.6) return
    const samples = localSamples(rp, 0.8)
    samples.push(polygonCentroid(rp))
    for (const s of samples) {
      if (!(pointInPolygon(s, ctx.parcelLocal) || pointToPolygonEdgesDistance(s, ctx.parcelLocal).distance <= 0.015)) return
    }
    for (const o of obstacles) if (o && interiorOverlap(rp, o)) return
    for (const s of samples) {
      if (parkingRect && pointInPolygon(s, parkingRect)) return
      for (const o of obstacles) if (o && pointInPolygon(s, o)) return
    }
    const length = axis === 'z' ? r.d : r.w
    const centerDist = Math.hypot(r.x0 + r.w / 2 - pA.x, r.z0 + r.d / 2 - pA.z)
    const score = contactDist * 1.8 + boundaryDist * 2 + length * 0.06 + (target.kind === 'parking' ? -2.5 : 0) + centerDist * 0.04
    candidates.push({ rect: r, width, length, score })
  }
  const edgesOffsets = [0.04, 0.15, 0.35, 0.7, 1.1, 1.6, 2.2, 3.0, 4.0]
  for (const tgt of targets) {
    const tcx = (tgt.x0 + tgt.x1) / 2, tcz = (tgt.z0 + tgt.z1) / 2
    // Achse z: Schacht in x, Laenge in z.
    if (tgt.z0 >= pA.z || tgt.z1 <= pA.z) {
      const dir = tgt.z0 >= pA.z ? 1 : -1
      const edge = dir > 0 ? tgt.z0 : tgt.z1
      const xCenters = unique3([pA.x, pA.x - width / 2, pA.x + width / 2, pA.x - width * 0.8, pA.x + width * 0.8, tcx, (pA.x + tcx) / 2])
      for (const xc of xCenters) {
        const x0 = xc - width / 2, x1 = xc + width / 2
        if (Math.min(x1, tgt.x1) - Math.max(x0, tgt.x0) < 0.5) continue
        for (const off of edgesOffsets) {
          const start = pA.z + dir * off
          const end = edge - dir * 0.16
          const len = (end - start) * dir
          if (len < 0.5) continue
          const z0 = dir > 0 ? start : end
          tryRect({ x0, z0, w: width, d: len }, 'z', tgt)
        }
      }
    }
    // Achse x: Schacht in z, Laenge in x.
    if (tgt.x0 >= pA.x || tgt.x1 <= pA.x) {
      const dir = tgt.x0 >= pA.x ? 1 : -1
      const edge = dir > 0 ? tgt.x0 : tgt.x1
      const zCenters = unique3([pA.z, pA.z - width / 2, pA.z + width / 2, pA.z - width * 0.8, pA.z + width * 0.8, tcz, (pA.z + tcz) / 2])
      for (const zc of zCenters) {
        const z0 = zc - width / 2, z1 = zc + width / 2
        if (Math.min(z1, tgt.z1) - Math.max(z0, tgt.z0) < 0.5) continue
        for (const off of edgesOffsets) {
          const start = pA.x + dir * off
          const end = edge - dir * 0.16
          const len = (end - start) * dir
          if (len < 0.5) continue
          const x0 = dir > 0 ? start : end
          tryRect({ x0, z0, w: len, d: width }, 'x', tgt)
        }
      }
    }
  }
  if (!candidates.length) return null
  candidates.sort((x, y) => x.score - y.score)
  const best = candidates[0]
  return { rect: best.rect, width, length: best.length }
}

// ---------------------------------------------------------------------------
// Gebaeude eines Grundstuecks platzieren
// ---------------------------------------------------------------------------
function pickRoof(typeInfo, spec, rng) {
  if (typeInfo.type === 'singleFamilyHouse' && typeInfo.subtype === 'villa' && typeInfo.villaStyle) return typeInfo.villaStyle.roof
  if (spec.roof === 'gabled') return rng() < 0.82 ? 'gabled' : 'hip'
  if (spec.roof === 'mixed') return rng() < 0.55 ? 'gabled' : (rng() < 0.25 ? 'hip' : 'flat')
  if (typeInfo.type === 'publicBuilding' && (typeInfo.subtype === 'school' || typeInfo.subtype === 'kindergarten') && rng() < 0.45) return 'gabled'
  return 'flat'
}

function pickStoreys(typeInfo, parcel, rng, forcedStoreys = null) {
  const t = typeInfo.type
  const z = Math.max(1, Math.round(parcel.storeys || 1))
  const variant = parcel.variant || 'standard'
  if (t === 'singleFamilyHouse') {
    if (typeInfo.subtype === 'villa') {
      if (forcedStoreys) return forcedStoreys
      return parcel.area >= 1400 ? (rng() < 0.22 ? 3 : 2) : (rng() < 0.12 ? 3 : 2)
    }
    return 2
  }
  if (t === 'apartmentHouse') {
    if (parcel.zone === 'residential' && variant === 'gardenCity') return rng() < 0.52 ? 2 : 3
    if (parcel.zone === 'residential' && variant === 'metropolis') return rng() < 0.55 ? 3 : 4
    return 2 + Math.floor(rng() * 3)
  }
  if (t === 'apartmentBlock') {
    if (parcel.zone === 'residential') {
      if (variant === 'gardenCity') return rng() < 0.58 ? 3 : 2
      return 4 + Math.floor(rng() * 3)
    }
    if (variant === 'gardenCity') return clamp(z, 2, 4)
    if (variant === 'metropolis') return clamp(z, 3, 8)
    return clamp(z, 3, 6)
  }
  if (t === 'officeBuilding') {
    if (variant === 'gardenCity') return clamp(z, 3, 4)
    if (variant === 'metropolis') return clamp(z, 3, 8)
    return clamp(z, 3, 6)
  }
  if (t === 'shop') return typeInfo.subtype === 'mall' ? 2 : clamp(z, 1, 4)
  if (t === 'supermarket') return 1
  if (t === 'industrialHall') return clamp(z, 1, 2)
  if (t === 'warehouse') return 1
  if (t === 'publicBuilding') return clamp(z, 1, 6)
  return Math.max(1, z)
}

// ---------------------------------------------------------------------------
// Reihen-/Blockrandgebaeude (Kern): volle Grundstuecksbreite bis zur
// Parteiwand, gemeinsame Frontlinie, Tiefe aus dem Profil.
// ---------------------------------------------------------------------------
function rowFrameFor(parcel) {
  const edges = (parcel.frontage && parcel.frontage.edges) || []
  let best = null
  for (const e of edges) {
    if (!e.a || !e.b) continue
    const len = Math.hypot(e.b.x - e.a.x, e.b.z - e.a.z)
    if (!best || len > best.len) best = { a: e.a, b: e.b, len, e }
  }
  if (!best) return null
  const center = parcel.centroid || polygonCentroid(parcel.polygon)
  return frameFromEdge(best.a, best.b, best.len, { isFrontage: true, roadId: best.e.roadId, roadName: best.e.roadName, roadClass: best.e.roadClass }, center, parcel.polygon)
}

function insideOrOnLocal(s, poly) {
  return pointInPolygon(s, poly) || pointToPolygonEdgesDistance(s, poly).distance < 0.07
}

function rowShapeValid(shape, envLocal, parcelLocal, maxBuilt, coverageCap) {
  const built = builtAreaOf(shape.parts)
  if (built < 30 || built > maxBuilt + 0.01 || built > coverageCap + 0.01) return false
  for (const part of shape.parts) {
    if (part.w < 3.6 || part.d < 3.6) return false
    const rp = rectLocal(part.x0, part.z0, part.w, part.d)
    for (const s of localSamples(rp, 1.4)) {
      if (!insideOrOnLocal(s, envLocal) || !insideOrOnLocal(s, parcelLocal)) return false
    }
  }
  const fpSamples = localSamples(shape.footprintLocal, 1.4)
  fpSamples.push(polygonCentroid(shape.footprintLocal))
  for (const s of fpSamples) if (!insideOrOnLocal(s, envLocal) || !insideOrOnLocal(s, parcelLocal)) return false
  for (const s of localSamples(shape.footprintLocal, 2)) if (!insideOrOnLocal(s, envLocal)) return false
  return true
}

function chooseRowTypeInfo(variant, storeys, rng) {
  const r = rng()
  const two = storeys <= 2
  const apt = { type: 'apartmentHouse', subtype: 'rowHouse', name: null, facilityType: null }
  const town = { type: 'singleFamilyHouse', subtype: 'townhouse', name: null, facilityType: null }
  const shop = { type: 'shop', subtype: 'rowShop', name: null, facilityType: null }
  const office = { type: 'officeBuilding', subtype: 'office', name: null, facilityType: null }
  const block = { type: 'apartmentBlock', subtype: 'urbanBlock', name: null, facilityType: null }
  if (variant === 'metropolis') {
    if (two) return r < 0.62 ? apt : shop
    if (r < 0.34) return office
    if (r < 0.64) return block
    if (r < 0.90) return apt
    return shop
  }
  if (variant === 'gardenCity') {
    if (two) return r < 0.58 ? apt : r < 0.82 ? town : shop
    if (r < 0.38) return apt
    if (r < 0.60) return town
    if (r < 0.75) return shop
    if (r < 0.88) return block
    return office
  }
  if (variant === 'industryHub') {
    if (two) return r < 0.5 ? apt : r < 0.8 ? town : shop
    if (r < 0.34) return apt
    if (r < 0.58) return block
    if (r < 0.78) return shop
    if (r < 0.96) return office
    return town
  }
  if (two) return r < 0.48 ? apt : r < 0.78 ? shop : town
  if (r < 0.32) return apt
  if (r < 0.50) return shop
  if (r < 0.72) return block
  if (r < 0.93) return office
  return town
}

function placeRowBuilding(parcel, rng, forced = null) {
  const variant = parcel.variant || 'standard'
  const prof = rowProfile(variant)
  const frame = rowFrameFor(parcel)
  if (!frame) return { typeInfo: null, unplaced: true, reason: 'keine Strassenfront fuer Reihe' }
  const toLocal = frame.toLocal
  const parcelLocal = parcel.polygon.map(toLocal)
  const envLocal = parcel.envelope.polygon.map(toLocal)
  const envBounds = polygonBoundingBox(envLocal)
  const maxBuilt = parcel.maxFootprintArea
  const coverageCap = round2(parcel.area * parcel.coverage)
  const lowRiseMode = forced && typeof forced.rowLowRise === 'boolean' ? forced.rowLowRise : null
  const storeys = pickRowStoreys(variant, rng, lowRiseMode)
  const typeInfo = chooseRowTypeInfo(variant, storeys, rng)
  const spec = specFor(typeInfo, parcel)
  let chosen = null
  // 2.4 A: Zeilenbauten fuellen das Baufenster als geschlossenes Rechteck.
  // Die L-Form (mit ausgespartem Eck) nur als Rueckfall, wenn das Rechteck
  // auf einem schraegen Grundstueck nicht passt; sie senkt die Zeilendeckung.
  const shapeOrder = ['rect', 'lShape']
  // Volle nutzbare Breite bis zur Parteiwand (Toleranz 0.06 m). Gelingt die
  // volle Breite nicht (z. B. schraege Eckgrundstuecke), wird das Gebaeude
  // als freistehendes Kerngebaeude geplant statt mit einer Luecke in der Reihe.
  for (const name of shapeOrder) {
    const w = Math.max(4, (envBounds.maxX - envBounds.minX) - 0.02)
    // 2.4 A: Frontabstand 0,3-0,8 m auch an Eckparzellen mit abweichendem
    // Rahmen sichern; die Tiefe bleibt so gross wie im Baufenster moeglich.
    const z0 = Math.max(envBounds.minZ + 0.012, 0.31)
    const d = Math.max(4, envBounds.maxZ - z0 - 0.02)
    // 2.4 A: Eine Zeile braucht 11-16 m Bautiefe. Reicht ein zugeschnittenes
    // Eck-Baufenster nicht fuer 11 m, wird das Grundstueck als regulaeres
    // Kerngebaeude (ohne Zeilenbindung) geplant statt als zu flaches
    // Zeilenhaus mit verletzter Zeilentiefe.
    if (d < 11.0 - 0.03) return null
    const pref = name === 'lShape'
      ? { name, side: rng() < 0.5 ? 0 : 1, cwF: 0.26 + rng() * 0.08, cdF: 0.26 + rng() * 0.08 }
      : { name: 'rect' }
    const box = { x0: envBounds.minX + 0.012, z0, w, d }
    const shape = makeShape(name, pref, box)
    if (shape && rowShapeValid(shape, envLocal, parcelLocal, maxBuilt, coverageCap)) {
      chosen = { shape, pref, tier: { name: 'row', front: prof.frontSetback, side: 0 }, footprintBounds: polygonBoundingBox(shape.footprintLocal) }
      break
    }
  }
  if (!chosen) return null
  const shape = chosen.shape
  const toWorld = frame.toWorld
  const partsWorld = shape.parts.map(p => rectLocal(p.x0, p.z0, p.w, p.d).map(toWorld))
  const footprintWorld = shape.footprintLocal.map(toWorld)
  const builtArea = builtAreaOf(shape.parts)
  const footprintArea = polygonArea(shape.footprintLocal)
  const storeyHeight = spec.storeyHeight
  const height = round1(Math.max(2.6, storeys * storeyHeight * (0.96 + rng() * 0.07)))
  const roofType = pickRoof(typeInfo, spec, rng)
  const roofHeight = roofType === 'flat' ? 0.35 : round1(typeInfo.type === 'singleFamilyHouse' ? 2.2 + rng() * 0.8 : 1.7 + rng() * 0.8)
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
  const access = parcel.access || null
  const openSpaceArea = round2(parcel.area - builtArea)
  const gardenArea = category === 'residential' ? round2(Math.max(0, parcel.area - builtArea)) : 0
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
    label: typeInfo.subtype === 'rowHouse' ? 'Reihenhaus' : typeInfo.subtype === 'urbanBlock' ? 'Stadtblock' : typeInfo.subtype === 'townhouse' ? 'Stadthaus' : BUILDING_TYPES[typeInfo.type].label,
    category,
    subtype: typeInfo.subtype,
    shape: shape.shape,
    layout: shape.shape,
    name: null,
    facility: null,
    storeys,
    storeyHeight: Math.round(storeyHeight * 100) / 100,
    height,
    roof: { type: roofType, height: roofHeight },
    footprint: footprintWorld,
    parts: partsWorld,
    footprintArea: round2(footprintArea),
    builtArea: round2(builtArea),
    courtyard: null,
    courtyardArea: 0,
    parking: null,
    driveway: null,
    yard: null,
    garage: null,
    terrace: null,
    balconies: [],
    outdoorUse: [],
    parcelArea: parcel.area,
    maxFootprintArea: parcel.maxFootprintArea,
    coverage: Math.round((builtArea / parcel.area) * 1000) / 1000,
    gfa: round2(builtArea * storeys),
    openSpaceArea,
    openSpaceShare: Math.round((openSpaceArea / parcel.area) * 1000) / 1000,
    gardenArea,
    targetBuiltArea: round2(builtArea),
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
    placement: { tier: 'row', frontSetback: round2(prof.frontSetback), sideSetback: 0 },
    entrance: access && Number.isFinite(access.x) ? { x: round2(access.x), z: round2(access.z), roadId: access.roadId || null } : null,
    colors: { wall, roof: roofColor, glass },
    morphology: parcel.morphology || 'coreRow',
    lotClass: parcel.lotClass || null,
    row: {
      groupId: (parcel.rowGroup && parcel.rowGroup.groupId) || (parcel.blockId + '-row'),
      side: parcel.rowGroup ? parcel.rowGroup.side : null,
      position: parcel.rowGroup ? parcel.rowGroup.position : 0,
      length: parcel.rowGroup ? parcel.rowGroup.count : 1,
      depth: round2(chosen.footprintBounds.maxZ - chosen.footprintBounds.minZ),
      partyWalls: ['left', 'right'],
    },
  }
  return { typeInfo, building }
}

// ---------------------------------------------------------------------------
// Funktionale Freiflaechen (Yard) und Villen-Ausstattung
// ---------------------------------------------------------------------------
function rectPolyLocal(r) {
  return rectLocal(r.x0, r.z0, r.w, r.d)
}

// Strenge Grundstueckspruefung fuer Yard-Rechtecke: alle Kantenpunkte und
// Ecken muessen im Grundstueck liegen (Toleranz 1 cm), damit kein Yard-Teil
// ueber eine schraege oder konkave Grundstuecksgrenze hinausragt.
function rectStrictlyInsideParcel(rect, parcelLocal) {
  const rp = rectPolyLocal(rect)
  const ok = s => pointInPolygon(s, parcelLocal) || pointToPolygonEdgesDistance(s, parcelLocal).distance <= 0.01
  for (const s of localSamples(rp, 0.5)) if (!ok(s)) return false
  return ok(polygonCentroid(rp))
}

function localRectClear(rect, parcelLocal, obstacles, minDim = 2.0) {
  if (!(rect.w >= minDim) || !(rect.d >= minDim)) return false
  const rp = rectPolyLocal(rect)
  const samples = localSamples(rp, 1.2)
  samples.push(polygonCentroid(rp))
  for (const s of samples) {
    if (!insideOrOnLocal(s, parcelLocal)) return false
  }
  for (const o of obstacles) {
    if (o && interiorOverlap(rp, o)) return false
  }
  return true
}

// Sucht eine zusammenhaengende funktionale Freiflaeche (Lager/Rangieren/Laden)
// im Grundstueck ausserhalb von Gebaeude, Parken und Zufahrt. Die Flaeche ist
// ein Rechteck im Grundstuecksraster und wird bevorzugt rueckwaertig/seitlich
// an das Gebaeude angeschlossen.
function placeYard(parcel, frame, shape, ctx, parking, driveway, rng) {
  const parcelLocal = ctx.parcelLocal
  const pb = polygonBoundingBox(parcelLocal)
  const fb = ctx.footprintBounds
  const obstacles = [shape.footprintLocal, ...shape.parts.map(rectCornersLocal)]
  if (parking) obstacles.push(rectPolyLocal(parking.rect))
  if (driveway) obstacles.push(rectPolyLocal(driveway.rect))
  const openArea = Math.max(0, parcel.area - builtAreaOf(shape.parts))
  const desired = clamp(openArea * 0.72, 300, parcel.area * 0.62)
  const regions = [
    { x0: pb.minX + 0.4, z0: fb.maxZ + 0.8, w: pb.maxX - pb.minX - 0.8, d: pb.maxZ - 0.35 - (fb.maxZ + 0.8), name: 'rear' },
    { x0: pb.minX + 0.4, z0: pb.minZ + 0.5, w: pb.maxX - pb.minX - 0.8, d: fb.minZ - 0.8 - (pb.minZ + 0.5), name: 'front' },
    { x0: pb.minX + 0.4, z0: fb.minZ, w: fb.minX - 0.8 - (pb.minX + 0.4), d: fb.maxZ - fb.minZ, name: 'side' },
    { x0: fb.maxX + 0.8, z0: fb.minZ, w: pb.maxX - 0.4 - (fb.maxX + 0.8), d: fb.maxZ - fb.minZ, name: 'side' },
  ]
  let best = null
  for (const region of regions) {
    if (region.w < 5 || region.d < 5) continue
    for (const wf of [1, 0.9, 0.78, 0.66, 0.55, 0.45, 0.36, 0.28, 0.2, 0.14]) {
      const w = region.w * wf
      if (w < 5) continue
      const dWant = clamp(desired / w, 5, region.d)
      const depths = [dWant, region.d, ...[1, 0.85, 0.7, 0.56, 0.44, 0.34, 0.25, 0.17, 0.11].map(f => clamp(region.d * f, 5, region.d))]
      for (const d of [...new Set(depths)]) {
        if (d < 5 || d > region.d + 1e-6) continue
        const xs = [region.x0, region.x0 + (region.w - w) / 2, region.x0 + region.w - w]
        for (const x0 of xs) {
          const rect = { x0, z0: region.z0, w, d }
          if (!localRectClear(rect, parcelLocal, obstacles)) continue
          const area = w * d
          const score = Math.min(area, desired * 1.08) + (region.name === 'rear' ? 60 : region.name === 'side' ? 40 : 0)
          const targetArea = Math.min(desired, area)
          if (!best || score > best.score) best = { rect, placement: region.name, area: targetArea, score }
        }
      }
    }
  }
  if (!best) return null
  const minArea = parcel.area > 2500 ? Math.min(300, parcel.area * 0.12) : 80
  if (best.area < minArea) return null
  return { rect: best.rect, placement: best.placement, area: best.rect.w * best.rect.d }
}

// Packt die nutzbaren Freiflaechen als mehrere zusammenhaengende Rechtecke
// (Lager, Rangieren, Laden) in den freien Grundstuecksflaechen. Vermeidet
// nutzlose Reststreifen, indem nur Rechtecke ab 4 m Kantenlaenge vergeben
// werden und die groessten zusammenhaengenden Flaechen zuerst gefuellt werden.
function packYardParts(parcel, frame, shape, ctx, parking, driveway, targetArea, bounds = null, minDim = 2.2) {
  const parcelLocal = ctx.parcelLocal
  const obstacles = [shape.footprintLocal, ...shape.parts.map(rectCornersLocal)]
  if (parking) obstacles.push(rectPolyLocal(parking.rect))
  if (driveway) obstacles.push(rectPolyLocal(driveway.rect))
  if (ctx.extraObstacles) for (const o of ctx.extraObstacles) if (o) obstacles.push(o)
  const pb = bounds
    ? { minX: bounds.minX, maxX: bounds.maxX, minZ: bounds.minZ, maxZ: bounds.maxZ }
    : polygonBoundingBox(parcelLocal)
  if (!(pb.maxX - pb.minX > 4) || !(pb.maxZ - pb.minZ > 4)) return []
  let step = 0.8
  const maxSpan = Math.max(pb.maxX - pb.minX, pb.maxZ - pb.minZ)
  if (maxSpan / step > 200) step = maxSpan / 200
  const nx = Math.ceil((pb.maxX - pb.minX) / step)
  const nz = Math.ceil((pb.maxZ - pb.minZ) / step)
  if (!nx || !nz || nx * nz > 60000) return []
  const margin = 0.06
  const grid = new Uint8Array(nx * nz)
  for (let iz = 0; iz < nz; iz++) {
    for (let ix = 0; ix < nx; ix++) {
      const x0 = pb.minX + ix * step
      const z0 = pb.minZ + iz * step
      const xa = x0 + margin, xb = x0 + step - margin, za = z0 + margin, zb = z0 + step - margin
      const xm = (xa + xb) / 2, zm = (za + zb) / 2
      const probes = [[xa, za], [xm, za], [xb, za], [xb, zm], [xb, zb], [xm, zb], [xa, zb], [xa, zm], [xm, zm]]
      let ok = probes.every(([x, z]) => pointInPolygon({ x, z }, parcelLocal) || pointToPolygonEdgesDistance({ x, z }, parcelLocal).distance <= 0.01)
      if (ok) {
        const cell = rectLocal(xa, za, xb - xa, zb - za)
        if (ctx.accessLocal && strictInteriorPoint(ctx.accessLocal, cell)) ok = false
        for (const o of obstacles) {
          if (!ok) break
          if (!o) continue
          if (interiorOverlap(cell, o) || pointInPolygon({ x: xm, z: zm }, o)) { ok = false; break }
        }
      }
      grid[iz * nx + ix] = ok ? 1 : 0
    }
  }
  const largestRect = () => {
    const heights = new Int32Array(nx)
    let best = null
    for (let iz = 0; iz < nz; iz++) {
      for (let ix = 0; ix < nx; ix++) heights[ix] = grid[iz * nx + ix] ? heights[ix] + 1 : 0
      const stack = []
      for (let ix = 0; ix <= nx; ix++) {
        const h = ix < nx ? heights[ix] : 0
        while (stack.length && heights[stack[stack.length - 1]] >= h) {
          const hi = stack.pop()
          const height = heights[hi]
          const start = stack.length ? stack[stack.length - 1] + 1 : 0
          const width = ix - start
          const area = width * height
          if (height >= 2 && width >= 2 && (!best || area > best.area)) best = { ix0: start, ix1: ix - 1, iz1: iz, iz0: iz - height + 1, area }
        }
        stack.push(ix)
      }
    }
    return best
  }
  const parts = []
  let total = 0
  const fb = ctx.footprintBounds
  for (let iter = 0; iter < 48 && total < targetArea; iter++) {
    let r = largestRect()
    let rect = null
    for (let tries = 0; tries < 8 && r; tries++) {
      // Rechteck exakt auf den geprueften Innenzellen (gleicher Rand wie die
      // Rasterpruefung), damit keine Ueberlappung mit Gebaeude/Parken entsteht.
      const x0 = pb.minX + r.ix0 * step + margin
      const z0 = pb.minZ + r.iz0 * step + margin
      const w = (r.ix1 - r.ix0 + 1) * step - 2 * margin
      const d = (r.iz1 - r.iz0 + 1) * step - 2 * margin
      const cand = { x0, z0, w, d }
      if (w >= minDim && d >= minDim && w * d >= 5 && rectStrictlyInsideParcel(cand, parcelLocal) && localRectClear(cand, parcelLocal, obstacles, Math.min(2.0, minDim))) { rect = cand; break }
      // Ungueltiges Rasterrechteck sperren und naechstes suchen.
      for (let iz = r.iz0; iz <= r.iz1; iz++) for (let ix = r.ix0; ix <= r.ix1; ix++) grid[iz * nx + ix] = 0
      r = largestRect()
    }
    if (!rect) break
    const area = rect.w * rect.d
    if (area < 8) break
    const rear = fb.maxZ <= rect.z0 + 0.01
    const front = rect.z0 + rect.d <= fb.minZ + 0.01
    const placement = rear ? 'rear' : front ? 'front' : 'side'
    const use = rear ? 'lager' : front ? 'ladezone' : 'rangieren'
    parts.push({ rect, area, placement, use })
    total += area
    // Alle Rasterzellen leeren, die sich flaechig mit dem vergebenen Rechteck
    // ueberlappen (nicht nur Zellmitten), damit kein spaeteres Yard-Teil mit
    // diesem Rechteck ueberlappen kann.
    const r0 = rect.x0, r1 = rect.x0 + rect.w, rz0 = rect.z0, rz1 = rect.z0 + rect.d
    const ix0 = Math.max(0, Math.floor((r0 - pb.minX) / step) - 1)
    const ix1 = Math.min(nx - 1, Math.ceil((r1 - pb.minX) / step) + 1)
    const iz0 = Math.max(0, Math.floor((rz0 - pb.minZ) / step) - 1)
    const iz1 = Math.min(nz - 1, Math.ceil((rz1 - pb.minZ) / step) + 1)
    for (let iz = iz0; iz <= iz1; iz++) {
      const z0 = pb.minZ + iz * step, z1 = z0 + step
      if (z1 <= rz0 + 1e-6 || z0 >= rz1 - 1e-6) continue
      for (let ix = ix0; ix <= ix1; ix++) {
        const x0 = pb.minX + ix * step, x1 = x0 + step
        if (x1 <= r0 + 1e-6 || x0 >= r1 - 1e-6) continue
        grid[iz * nx + ix] = 0
      }
    }
  }
  return parts
}

// Garage, Terrasse und Balkone fuer Villen (alles innerhalb des Grundstuecks,
// ohne Ueberlappung mit Gebaeude, Parken, Zufahrt).
function placeVillaExtras(parcel, frame, shape, ctx, parking, driveway, rng, style) {
  const parcelLocal = ctx.parcelLocal
  const pb = polygonBoundingBox(parcelLocal)
  const fb = ctx.footprintBounds
  const obstacles = [shape.footprintLocal, ...shape.parts.map(rectCornersLocal)]
  if (parking) obstacles.push(rectPolyLocal(parking.rect))
  if (driveway) obstacles.push(rectPolyLocal(driveway.rect))
  let garageRect = null
  if (style && style.garage) {
    const gw = 3.6
    const gd = 5.8
    const cands = [
      { x0: fb.maxX + 0.8, z0: Math.max(pb.minZ + 0.6, fb.minZ), w: gw, d: gd },
      { x0: fb.minX - 0.8 - gw, z0: Math.max(pb.minZ + 0.6, fb.minZ), w: gw, d: gd },
      { x0: fb.maxX + 0.8, z0: pb.minZ + 0.7, w: gw, d: gd },
      { x0: Math.max(pb.minX + 0.6, fb.maxX - gw), z0: pb.minZ + 0.7, w: gw, d: gd },
      { x0: Math.max(pb.minX + 0.6, fb.minX), z0: pb.minZ + 0.7, w: gw, d: gd },
    ]
    for (const c of cands) {
      if (localRectClear(c, parcelLocal, obstacles)) { garageRect = c; break }
    }
  }
  const obstacles2 = garageRect ? [...obstacles, rectPolyLocal(garageRect)] : obstacles
  let terraceRect = null
  if (style && style.terrace) {
    const tw = clamp((fb.maxX - fb.minX) * 0.46, 5, 12)
    const td = 3.4
    const z0 = fb.maxZ + 0.5
    const cands = [
      { x0: pb.minX + 0.6, z0, w: tw, d: td },
      { x0: pb.maxX - 0.6 - tw, z0, w: tw, d: td },
      { x0: fb.minX, z0, w: tw, d: td },
      { x0: fb.minX - 0.6, z0: pb.minZ + 0.7, w: td, d: tw },
    ]
    for (const c of cands) {
      if (localRectClear(c, parcelLocal, obstacles2)) { terraceRect = c; break }
    }
  }
  const obstacles3 = terraceRect ? [...obstacles2, rectPolyLocal(terraceRect)] : obstacles2
  const balconies = []
  const count = style ? style.balconies : 0
  const bw = Math.min(4.8, Math.max(2.6, (fb.maxX - fb.minX) * 0.34))
  const bd = 0.95
  for (let k = 0; k < count && k < 2; k++) {
    const x0 = fb.minX + (fb.maxX - fb.minX) * (0.1 + k * 0.44)
    const z0 = fb.minZ - bd
    const rect = { x0, z0, w: bw, d: bd }
    const rp = rectPolyLocal(rect)
    if (!localSamples(rp, 1.0).every(s => insideOrOnLocal(s, parcelLocal))) continue
    if (obstacles3.some(o => o && interiorOverlap(rp, o))) continue
    balconies.push({ rect, level: k + 1 })
  }
  return { garageRect, terraceRect, balconies }
}

// ---------------------------------------------------------------------------
// Komplexe Hallen/Einrichtungen: Rahmen, Dienstband, Ladezone, Suchlauf
// ---------------------------------------------------------------------------
function unique3(vals) {
  const out = []
  for (const v of vals) {
    const r = Math.round(v * 1000) / 1000
    if (!out.some(x => Math.abs(x - r) < 0.002)) out.push(r)
  }
  return out
}

function placementLabel(ctx, rect) {
  const f = ctx.footprintBounds
  const fcx = (f.minX + f.maxX) / 2, fcz = (f.minZ + f.maxZ) / 2
  const rcx = rect.x0 + rect.w / 2, rcz = rect.z0 + rect.d / 2
  let dir = { x: 0, z: -1 }
  if (ctx.accessLocal) {
    const dx = ctx.accessLocal.x - fcx, dz = ctx.accessLocal.z - fcz
    const len = Math.hypot(dx, dz)
    if (len > 0.5) dir = { x: dx / len, z: dz / len }
  }
  const dx = rcx - fcx, dz = rcz - fcz
  const len = Math.max(0.1, Math.hypot(dx, dz))
  const dot = (dx / len) * dir.x + (dz / len) * dir.z
  return dot > 0.35 ? 'front' : dot < -0.35 ? 'rear' : 'side'
}

function makeLocalContext(parcel, frame) {
  const toLocal = frame.toLocal
  const parcelLocal = parcel.polygon.map(toLocal)
  const envLocal = parcel.envelope.polygon.map(toLocal)
  const envBounds = polygonBoundingBox(envLocal)
  const envArea = polygonArea(envLocal)
  const parcelEdges = parcelEdgesLocal(parcelLocal)
  const frontEdgesLocal = frontEdgesLocalOf(parcel, frame)
  const accessLocal = parcel.access && Number.isFinite(parcel.access.x) ? toLocal({ x: parcel.access.x, z: parcel.access.z }) : null
  return { parcelLocal, envLocal, envBounds, envArea, parcelEdges, frontEdgesLocal, accessLocal }
}

// Dienstband-Kandidaten (Rueckseite/Seite, von der Strasse abgewandt) im
// Baufenster. Wird vor der Hallenform reserviert; passt keines, greift der
// Rueckfall mit nachtraeglichem Yard-Packen.
function serviceBandOptions(local, targetAreaWanted = 0) {
  const envB = local.envBounds
  const spanX = envB.maxX - envB.minX
  const spanZ = envB.maxZ - envB.minZ
  if (spanX < 12 || spanZ < 12) return []
  const envArea = local.envArea
  const envC = polygonCentroid(local.envLocal)
  const acc = local.accessLocal || null
  let away = { x: 0, z: 1 }
  if (acc) {
    const dx = envC.x - acc.x, dz = envC.z - acc.z
    const l = Math.hypot(dx, dz)
    if (l > 0.5) away = { x: dx / l, z: dz / l }
  }
  const baseD = clamp(Math.min(spanX, spanZ) * 0.28, 5.6, 10.5)
  const targetArea = clamp(targetAreaWanted > 0 ? targetAreaWanted : envArea * 0.09, 110, envArea * 0.36)
  const rawDepths = [baseD, baseD * 1.25, baseD * 1.6, Math.min(16, Math.min(spanX, spanZ) * 0.38)]
  const depths = [...new Set(rawDepths.map(v => Math.round(v * 10) / 10).filter(v => v >= 5.4 && v <= Math.min(spanX, spanZ) - 0.4))]
  if (!depths.length) depths.push(Math.max(5.4, Math.min(spanX, spanZ) - 1))
  const fracs = [0, 0.12, 0.24, 0.36, 0.48, 0.6, 0.72, 0.84, 1]
  const cands = []
  for (const horizontal of [true, false]) {
    const spanAlong = horizontal ? spanX : spanZ
    const spanDepth = horizontal ? spanZ : spanX
    if (spanAlong < 12 || spanDepth < 7) continue
    for (const depRaw of depths) {
      const dep = Math.min(depRaw, spanDepth - 0.3)
      if (dep < 6.4) continue
      const lTarget = clamp(targetArea / dep, 14, spanAlong - 0.4)
      const lengths = [...new Set([lTarget, lTarget * 0.8, lTarget * 1.15, spanAlong * 0.55, spanAlong * 0.38, spanAlong * 0.74].map(v => Math.round(clamp(v, 12, spanAlong - 0.4) * 10) / 10))].filter(v => v >= 12 && v <= spanAlong - 0.3)
      for (const len of lengths) {
        const maxAlong0 = horizontal ? envB.maxX - 0.15 - len : envB.maxZ - 0.15 - len
        const minAlong0 = horizontal ? envB.minX + 0.15 : envB.minZ + 0.15
        const maxDep0 = horizontal ? envB.maxZ - 0.15 - dep : envB.maxX - 0.15 - dep
        const minDep0 = horizontal ? envB.minZ + 0.15 : envB.minX + 0.15
        if (maxAlong0 < minAlong0 - 1e-6 || maxDep0 < minDep0 - 1e-6) continue
        for (const fa of fracs) {
          const a0 = lerp(minAlong0, maxAlong0, fa)
          for (const fd of fracs) {
            const d0 = lerp(minDep0, maxDep0, fd)
            const rect = horizontal ? { x0: a0, z0: d0, w: len, d: dep } : { x0: d0, z0: a0, w: dep, d: len }
            const rp = rectPolyLocal(rect)
            // Schnelle Vorpruefung der vier Ecken (und Mitte) gegen das Baufenster.
            const probes = [...rp, { x: rp[0].x + rect.w / 2, z: rp[0].z + rect.d / 2 }]
            let ok = true
            for (const p of probes) {
              if (!pointInPolygon(p, local.envLocal) && pointToPolygonEdgesDistance(p, local.envLocal).distance > 0.02) { ok = false; break }
            }
            if (!ok) continue
            if (acc && (strictInteriorPoint(acc, rp) || pointToPolygonEdgesDistance(acc, rp).distance < 0.8)) continue
            if (!rectClearOfObstacles(rect, local.parcelLocal, [], acc, { envLocal: local.envLocal })) continue
            const c = { x: rect.x0 + rect.w / 2, z: rect.z0 + rect.d / 2 }
            const distAcc = acc ? pointToPolygonEdgesDistance(acc, rp).distance : 12
            const awayDot = (c.x - envC.x) * away.x + (c.z - envC.z) * away.z
            const area = rect.w * rect.d
            if (area > targetArea * 1.45 || area < targetArea * 0.55) continue
            const areaScore = area <= targetArea * 1.18 ? area : targetArea * 1.18 - (area - targetArea * 1.18) * 0.45
            // Bevorzugt zusammenhaengende, ausreichend grosse Bänder auf der
            // vom Zugang abgewandten Seite; keine Zufahrt ueber die Halle.
            const score = areaScore + Math.max(-60, Math.min(90, awayDot * 0.8)) + Math.min(70, distAcc * 0.45)
            cands.push({ rect, horiz: horizontal, score, area })
          }
        }
      }
    }
  }
  if (!cands.length) return []
  cands.sort((a, b) => b.score - a.score || (b.area - a.area) || a.rect.x0 - b.rect.x0 || a.rect.z0 - b.rect.z0)
  const out = []
  for (const c of cands) {
    if (out.length >= 3) break
    const cx = c.rect.x0 + c.rect.w / 2, cz = c.rect.z0 + c.rect.d / 2
    if (out.some(o => Math.hypot(cx - (o.rect.x0 + o.rect.w / 2), cz - (o.rect.z0 + o.rect.d / 2)) < Math.max(5, Math.min(spanX, spanZ) * 0.22))) continue
    const side = c.horiz
      ? (cz > (envB.minZ + envB.maxZ) / 2 ? 'maxZ' : 'minZ')
      : (cx > (envB.minX + envB.maxX) / 2 ? 'maxX' : 'minX')
    out.push({ side, rect: c.rect })
  }
  return out
}


// Ladezone direkt an einer Hallenwand: Streifen <= 1 m Abstand zur Wand,
// mindestens 12 m lang (Ausnahme >= 6 m, wenn die Wand nicht mehr hergibt),
// bis zu 4 m tief, innerhalb des Grundstuecks und optional innerhalb des
// reservierten Dienstbands.
function placeLoadingZone(shape, ctx, obstacles, bandRect, accessLocal) {
  const bandPoly = bandRect ? rectLocal(bandRect.x0, bandRect.z0, bandRect.w, bandRect.d) : null
  const entries = []
  for (const part of shape.parts) {
    const sides = [
      { horiz: true, dir: 1, edge: part.z0 + part.d, len: part.w, base: part.x0 },
      { horiz: true, dir: -1, edge: part.z0, len: part.w, base: part.x0 },
      { horiz: false, dir: 1, edge: part.x0 + part.w, len: part.d, base: part.z0 },
      { horiz: false, dir: -1, edge: part.x0, len: part.d, base: part.z0 },
    ]
    for (const s of sides) {
      if (s.len < 6 - 1e-6) continue
      const cx = s.horiz ? s.base + s.len / 2 : s.edge
      const cz = s.horiz ? s.edge : s.base + s.len / 2
      const dd = accessLocal ? Math.hypot(cx - accessLocal.x, cz - accessLocal.z) : 0
      entries.push({ part, s, away: dd, area: part.w * part.d })
    }
  }
  entries.sort((a, b) => (b.away - a.away) || (b.area - a.area))
  let best = null
  for (const e of entries) {
    const s = e.s
    const lengths = [...new Set([Math.min(s.len, 14), 12, 6].filter(v => v <= s.len + 1e-6 && v >= 6 - 1e-6))].sort((a, b) => b - a)
    for (const L of lengths) {
      const avail = s.len - L
      const starts = [...new Set([avail * 0.5, 0, avail])]
      for (const gap of [0.2, 0.45, 0.75, 0.95]) {
        for (const depth of [4, 3, 2.5]) {
          for (const st of starts) {
            let rect
            if (s.horiz) {
              const x0 = s.base + st
              const z0 = s.dir > 0 ? s.edge + gap : s.edge - gap - depth
              rect = { x0, z0, w: L, d: depth }
            } else {
              const z0 = s.base + st
              const x0 = s.dir > 0 ? s.edge + gap : s.edge - gap - depth
              rect = { x0, z0, w: depth, d: L }
            }
            if (!rectClearOfObstacles(rect, ctx.parcelLocal, obstacles, accessLocal, bandPoly ? { envLocal: bandPoly } : {})) continue
            const cand = { rect, length: L, depth, gap, exception: L < 12 - 1e-6, area: rect.w * rect.d }
            if (!best || cand.length > best.length + 1e-6 || (Math.abs(cand.length - best.length) <= 1e-6 && (cand.depth > best.depth + 1e-6 || (Math.abs(cand.depth - best.depth) <= 1e-6 && cand.gap < best.gap)))) best = cand
            if (L >= 12 - 1e-6 && depth >= 4 - 1e-6) return best
          }
        }
      }
    }
  }
  return best
}

function buildYardForChosen(parcel, frame, shape, ctx, parking, driveway, targetYard, band, preloading, funcFloorArea = 0) {
  const obstacles = [shape.footprintLocal, ...shape.parts.map(rectCornersLocal)]
  if (parking) obstacles.push(rectPolyLocal(parking.rect))
  if (driveway) obstacles.push(rectPolyLocal(driveway.rect))
  const lade = preloading || placeLoadingZone(shape, ctx, obstacles, null, ctx.accessLocal)
  const yardParts = []
  if (lade) {
    yardParts.push({
      rect: lade.rect,
      area: lade.rect.w * lade.rect.d,
      placement: placementLabel(ctx, lade.rect),
      use: 'ladezone',
    })
  }
  const prevExtra = ctx.extraObstacles || []
  const ladeExtra = lade ? [rectPolyLocal(lade.rect)] : []
  const ladeArea = lade ? lade.rect.w * lade.rect.d : 0
  let remTarget = Math.max(0, targetYard - ladeArea)
  const bandRect = band ? band.rect : null
  const bounds = bandRect ? { minX: bandRect.x0, maxX: bandRect.x0 + bandRect.w, minZ: bandRect.z0, maxZ: bandRect.z0 + bandRect.d } : null
  ctx.extraObstacles = [...prevExtra, ...ladeExtra]
  let packed = remTarget > 10 ? packYardParts(parcel, frame, shape, ctx, parking, driveway, remTarget, bounds) : []
  if (bandRect) {
    // Das Dienstband ist zuerst fuer Laden/Rangieren/Lager reserviert. Reicht
    // seine Flaeche fuer das Funktionsziel nicht, wird der Rest wie bisher in
    // den uebrigen freien Grundstuecksflaechen ergaenzt.
    const inBandArea = packed.reduce((s, p) => s + p.area, 0)
    remTarget = Math.max(0, remTarget - inBandArea)
    const bandPoly = rectPolyLocal(bandRect)
    ctx.extraObstacles = [...prevExtra, ...ladeExtra, ...packed.map(p => rectPolyLocal(p.rect)), bandPoly]
    if (remTarget > 10) {
      const extraPacked = packYardParts(parcel, frame, shape, ctx, parking, driveway, remTarget, null)
      if (extraPacked.length) packed = [...packed, ...extraPacked]
    }
  }
  // Reicht die normale Packung trotz freier Flaeche nicht fuer die
  // Funktionszielgroesse (55 % der unbebauten Flaeche), ergaenzt ein zweiter
  // Lauf schmale Lagerstreifen (mindestens 1,4 m) entlang der Restkanten.
  // Die Ladezone bleibt davon unberuehrt.
  const currentArea = ladeArea + packed.reduce((s, p) => s + p.area, 0)
  if (funcFloorArea > 0 && currentArea < funcFloorArea) {
    ctx.extraObstacles = [...prevExtra, ...ladeExtra, ...packed.map(p => rectPolyLocal(p.rect))]
    const tight = packYardParts(parcel, frame, shape, ctx, parking, driveway, funcFloorArea - currentArea, null, 1.4)
    if (tight.length) packed = [...packed, ...tight.map(p => ({ ...p, tight: true }))]
  }
  ctx.extraObstacles = prevExtra
  if (packed.length) {
    const ref = lade
      ? { x: lade.rect.x0 + lade.rect.w / 2, z: lade.rect.z0 + lade.rect.d / 2 }
      : { x: (ctx.footprintBounds.minX + ctx.footprintBounds.maxX) / 2, z: (ctx.footprintBounds.minZ + ctx.footprintBounds.maxZ) / 2 }
    packed = packed.map(p => ({ ...p, placement: placementLabel(ctx, p.rect), dist: Math.hypot(p.rect.x0 + p.rect.w / 2 - ref.x, p.rect.z0 + p.rect.d / 2 - ref.z) }))
    packed.sort((a, b) => a.dist - b.dist)
    for (let i = 0; i < packed.length; i++) {
      if (packed[i].tight) packed[i].use = 'lager'
      else if (packed.length === 1) packed[i].use = packed[i].area >= 140 ? 'lager' : 'rangieren'
      else packed[i].use = i === 0 ? 'rangieren' : 'lager'
      delete packed[i].dist
      delete packed[i].tight
    }
    yardParts.push(...packed)
  }
  // Jeder Hallenhof braucht neben Laden und Lager eine nutzbare Rangierflaeche.
  // In engen Restflaechen bestand die Packung nur aus schmalen Lagerstreifen;
  // dann wird der groesste geeignete Teil zur Rangierflaeche, sofern genug
  // weitere Teile fuer das Lager verbleiben.
  if (lade && !yardParts.some(p => p.use === 'rangieren')) {
    const others = yardParts.filter(p => p.use !== 'ladezone')
    if (others.length >= 2) {
      const good = others.filter(p => p.area >= 20 && Math.min(p.rect.w, p.rect.d) >= 4)
      const pool = good.length ? good : others
      const pick = pool.slice().sort((a, b) => b.area - a.area)[0]
      if (pick) pick.use = 'rangieren'
    }
  }
  return { yardParts, loading: lade || null, exception: !!(lade && lade.exception), missing: !lade }
}

// Schnelle Vorpruefung fuer einen Entwurf: alle Teilecken, Teilmitten und
// Huelleinecken muessen im Baufenster und Grundstueck liegen. Die volle
// Abtastpruefung (validateLocal) entscheidet danach ueber Kanten und Abstaende.
function quickShapeInside(cfg, shape) {
  const { envLocal, parcelLocal, frontSetback, sideSetback } = cfg
  const frontEdges = cfg.frontEdgesLocal && cfg.frontEdgesLocal.length ? cfg.frontEdgesLocal : null
  const allEdges = cfg.parcelEdges && cfg.parcelEdges.length ? cfg.parcelEdges : parcelEdgesLocal(parcelLocal)
  const inPoly = (p, poly) => pointInPolygon(p, poly) || pointToPolygonEdgesDistance(p, poly).distance < 0.012
  const check = p => {
    if (!inPoly(p, envLocal) || !inPoly(p, parcelLocal)) return false
    if (minDistanceToEdges(p, allEdges) < sideSetback - 0.06) return false
    if (frontEdges) {
      if (minDistanceToEdges(p, frontEdges) < frontSetback - 0.06) return false
    } else if (p.z < frontSetback - 0.06) return false
    return true
  }
  if (cfg.avoid && cfg.avoid.length) {
    for (const av of cfg.avoid) {
      if (!av) continue
      if (polygonsInteriorOverlap(shape.footprintLocal, av)) return false
      for (const part of shape.parts) if (polygonsInteriorOverlap(rectCornersLocal(part), av)) return false
    }
  }
  for (const part of shape.parts) {
    const x0 = part.x0, z0 = part.z0, x1 = x0 + part.w, z1 = z0 + part.d
    for (const p of [{ x: x0, z: z0 }, { x: x1, z: z0 }, { x: x1, z: z1 }, { x: x0, z: z1 }, { x: (x0 + x1) / 2, z: (z0 + z1) / 2 }]) {
      if (!check(p)) return false
    }
  }
  for (const p of shape.footprintLocal) if (!check(p)) return false
  return true
}

// Ankerpositionen im nutzbaren Bereich: 5x5-Stuetzstellen, nach Naehe zur
// Bereichsmitte und zum Zugangspunkt sortiert. So werden bei unregelmaessigen
// Baufenstern auch verschobene, nicht nur mittige Rechtecke gefunden.
function translateLayoutProbe(probe, dx, dz) {
  return {
    ...probe,
    parts: probe.parts.map(p => ({ ...p, x0: p.x0 + dx, z0: p.z0 + dz })),
    footprintLocal: probe.footprintLocal.map(q => ({ x: q.x + dx, z: q.z + dz })),
    courtyardLocal: probe.courtyardLocal ? probe.courtyardLocal.map(q => ({ x: q.x + dx, z: q.z + dz })) : null,
  }
}

function complexAnchors(buildBounds, w, d, accessLocal) {
  const maxX0 = buildBounds.maxX - w
  const maxZ0 = buildBounds.maxZ - d
  if (maxX0 < buildBounds.minX - 1e-6 || maxZ0 < buildBounds.minZ - 1e-6) return []
  const fracs = [0, 0.2, 0.4, 0.6, 0.8, 1]
  const xs = unique3(fracs.map(f => lerp(buildBounds.minX, maxX0, f)))
  const zs = unique3(fracs.map(f => lerp(buildBounds.minZ, maxZ0, f)))
  const cx = (buildBounds.minX + buildBounds.maxX) / 2
  const cz = (buildBounds.minZ + buildBounds.maxZ) / 2
  const out = []
  for (const x0 of xs) for (const z0 of zs) {
    const bx = x0 + w / 2, bz = z0 + d / 2
    const centerDist = Math.abs(bx - cx) + Math.abs(bz - cz)
    const accessDist = accessLocal ? Math.hypot(bx - accessLocal.x, bz - accessLocal.z) : 0
    out.push({ x0, z0, score: centerDist + accessDist * 0.12 })
  }
  out.sort((a, b) => a.score - b.score || a.z0 - b.z0 || a.x0 - b.x0)
  return out
}

function searchComplexInBounds(parcel, frame, local, typeInfo, spec, opts, prefs, band, buildBounds, frameIndex) {
  const maxW = buildBounds.maxX - buildBounds.minX
  const maxD = buildBounds.maxZ - buildBounds.minZ
  if (maxW < 8 || maxD < 8) return null
  const fallbackMin = Math.max(45, Math.min(spec.minArea || 100, opts.targetBase * 0.45, opts.effectiveMax))
  const absMin = opts.minBuiltFloor !== undefined ? Math.max(fallbackMin, Math.min(opts.minBuiltFloor, opts.targetBase, opts.effectiveMax)) : Math.min(fallbackMin, opts.effectiveMax)
  const frontSetback = Math.max(1.15, spec.frontSetback || 1.2)
  const sideSetback = Math.max(0.27, spec.sideSetback || 0.5)
  const bandPoly = band ? rectPolyLocal(band.rect) : null
  const cfgBase = {
    parcelLocal: local.parcelLocal, envLocal: local.envLocal, envArea: local.envArea,
    maxBuilt: opts.effectiveMax, coverageCap: opts.coverageCap, minBuilt: absMin,
    minPartDim: opts.minPartDim, frontSetback, sideSetback,
    frontEdgesLocal: local.frontEdgesLocal, parcelEdges: local.parcelEdges,
    avoid: bandPoly ? [bandPoly] : [],
  }
  const hardCap = Math.min(opts.effectiveMax, opts.targetBase * 1.01)
  const scaleList = [1, 0.975, 0.95, 0.925, 0.90, 0.875, 0.85, 0.825, 0.80, 0.775, 0.75, 0.725, 0.70, 0.675, 0.65, 0.60, 0.55, 0.50, 0.45, 0.40, 0.35, 0.30, 0.25, 0.20, 0.15]
  let best = null
  const tryFinalize = (shape, prefObj) => {
    if (!shape) return null
    if (shape.builtArea < absMin - 0.01 || shape.builtArea > opts.effectiveMax + 0.008 || shape.builtArea > opts.coverageCap + 0.008 || shape.builtArea > opts.targetBase * 1.01 + 0.5) return null
    if (!quickShapeInside(cfgBase, shape)) return null
    if (!validateLocal(cfgBase, shape, { maxBuiltHard: Math.min(opts.effectiveMax, opts.targetBase) })) return null
    const ctxC = {
      parcelLocal: local.parcelLocal, envLocal: local.envLocal, envBounds: local.envBounds,
      accessLocal: local.accessLocal, accessX: local.accessLocal ? local.accessLocal.x : null,
      footprintBounds: polygonBoundingBox(shape.footprintLocal), parts: shape.parts,
      footprintLocal: shape.footprintLocal, extraObstacles: bandPoly ? [bandPoly] : [],
    }
    let parking = null
    if (opts.wantsParking || opts.yardBiz || opts.yardFacility) {
      parking = placeParking(shape, ctxC, spec, opts.rng)
    }
    let driveway = null
    if (opts.wantDrive) {
      driveway = placeDriveway(parcel, frame, frame, shape, parking, ctxC, spec, opts.dwWidth)
    }
    if (opts.requireDrive && opts.wantDrive && !driveway) return null
    let loading = null, serviceBand = false
    if (band) {
      const obstacles = [shape.footprintLocal, ...shape.parts.map(rectCornersLocal)]
      if (parking) obstacles.push(rectPolyLocal(parking.rect))
      if (driveway) obstacles.push(rectPolyLocal(driveway.rect))
      loading = placeLoadingZone(shape, ctxC, obstacles, band.rect, local.accessLocal)
      if (!loading) return null
      serviceBand = true
    }
    ctxC.extraObstacles = []
    return {
      shape, footprintLocal: shape.footprintLocal, parts: shape.parts, parking, driveway,
      tier: { name: 'complex', front: frontSetback, side: sideSetback },
      pref: prefObj,
      ctx: ctxC, footprintBounds: ctxC.footprintBounds, layout: prefObj.layout,
      builtArea: shape.builtArea, band, loading, serviceBand, frame, frameIndex,
    }
  }
  for (const pref of prefs) {
    const factor = layoutAreaFactor(pref.layout, pref.params) || 0.5
    const aspectBase = pref.aspect
    const targetBoxArea = Math.min(opts.targetBase, hardCap) / Math.max(0.12, factor)
    let aspectList
    if (maxW * maxD >= targetBoxArea && targetBoxArea > 0) {
      // Zulaessige Seitenverhaeltnisse fuer eine Box mit Zielflaeche in den
      // nutzbaren Grenzen: von sehr tief bis sehr breit. So kann ein Entwurf
      // der keilfoermigen Baufensterform folgen, ohne Flaeche zu verschenken.
      const lo = Math.max(0.35, targetBoxArea / (maxD * maxD))
      const hi = Math.min(10, (maxW * maxW) / targetBoxArea)
      const ratios = [aspectBase, aspectBase * 1.35, aspectBase * 0.74, 2.2, 2.8, 3.6, 4.6, 5.8, 7.5, maxW / maxD]
      aspectList = []
      for (const r of ratios) {
        const a = clamp(r, lo, hi)
        if (!aspectList.some(x => Math.abs(x - a) < 0.05)) aspectList.push(a)
      }
      aspectList.sort((a, b) => Math.abs(Math.log(a / aspectBase)) - Math.abs(Math.log(b / aspectBase)))
    } else {
      aspectList = [clamp(Math.min(aspectBase, maxW / Math.max(1, maxD)), 0.35, 10)]
    }
    let prefBest = null
    for (let ai = 0; ai < aspectList.length; ai++) {
      const aspect = aspectList[ai]
      const targetFit = maxW * maxD < targetBoxArea
      let w0, d0
      if (targetFit) {
        w0 = maxW
        d0 = maxD
      } else {
        w0 = Math.sqrt(targetBoxArea * aspect)
        d0 = targetBoxArea / w0
        // Sicherheitskorrektur fuer Randfaelle.
        if (w0 > maxW + 1e-6) { w0 = maxW; d0 = targetBoxArea / w0 }
        if (d0 > maxD + 1e-6) { d0 = maxD; w0 = targetBoxArea / d0 }
      }
      if (!(w0 > 8 && d0 > 8)) continue
      if (w0 * d0 * Math.max(0.12, factor) < absMin * 0.98) continue
      for (const lf of scaleList) {
        const w = w0 * lf
        const d = d0 * lf
        if (w < 8 || d < 8) break
        const probe = makeLayoutShape(pref.layout, pref.params, { x0: 0, z0: 0, w, d })
        if (!probe) break
        const built = probe.builtArea
        if (built > hardCap + 0.5 || built > opts.coverageCap + 0.008) continue
        if (built < absMin - 0.01) break
        const anchors = complexAnchors(buildBounds, w, d, local.accessLocal)
        if (!anchors.length) continue
        let found = null
        for (const anchor of anchors) {
          const shape = translateLayoutProbe(probe, anchor.x0, anchor.z0)
          if (!shape) continue
          if (shape.builtArea < absMin - 0.01 || shape.builtArea > opts.effectiveMax + 0.008 || shape.builtArea > opts.coverageCap + 0.008 || shape.builtArea > opts.targetBase * 1.01 + 0.5) continue
          const res = tryFinalize(shape, { name: pref.layout, layout: pref.layout, params: pref.params })
          if (res) { found = res; break }
        }
        if (found) {
          if (!prefBest || found.builtArea > prefBest.builtArea + 1e-6) prefBest = found
          break
        }
      }
      if (prefBest && prefBest.builtArea >= opts.targetBase * 0.985) break
    }
    if (prefBest && (!best || prefBest.builtArea > best.builtArea + 1e-6)) {
      best = prefBest
      // Bevorzugte Campus-Grundrisse fuer grosse Einrichtungen (Hauptbau,
      // Gang, Pavilion(e)) werden angenommen, wenn sie die Zielflaeche zu
      // mindestens 85 % erreichen; der schmale Verbindungsgang kostet gegenueber
      // kompakten Komplexen etwas Flaeche. Andere Layouts muessen weiterhin
      // 98,5 % erreichen, damit die Baufensterausnutzung hoch bleibt.
      const campusPref = pref.layout === 'campusBasic' || pref.layout === 'campusTwin'
      if (best.builtArea >= opts.targetBase * (campusPref ? 0.85 : 0.985)) break
    }
  }
  const campusAccepted = !!(best && (best.layout === 'campusBasic' || best.layout === 'campusTwin') && best.builtArea >= opts.targetBase * 0.85)
  if (!campusAccepted && (!best || best.builtArea < opts.targetBase * 0.985)) {
    // Adaptive zusammenhaengende Komplexe fuer keilfoermige / unregelmaessige
    // Baufenster, die die festen Typologien nicht ausfuellen.
    const adaptShapes = adaptiveComplexShapes(parcel, frame, local, typeInfo, spec, { ...opts, minBuiltFloor: absMin, hardCap }, band)
    for (const ad of adaptShapes) {
      const res = tryFinalize(ad, { name: ad.layout, layout: ad.layout, params: {} })
      if (res && (!best || res.builtArea > best.builtArea + 1e-6)) best = res
      if (best && best.builtArea >= opts.targetBase * 0.985) break
    }
  }
  return best
}

function searchComplexDesign(parcel, typeInfo, spec, opts) {
  const frames = candidateFrames(parcel)
  if (!frames.length) return null
  const prefs = complexPreferences(typeInfo, opts.targetBase, opts.rng)
  const useBands = opts.yardBiz || opts.yardFacility
  let best = null
  for (let fi = 0; fi < frames.length; fi++) {
    const frame = frames[fi]
    const local = makeLocalContext(parcel, frame)
    if (!(local.envArea > 5)) continue
    let frameBest = null
    const bounds = {
      minX: local.envBounds.minX + 0.16, maxX: local.envBounds.maxX - 0.16,
      minZ: local.envBounds.minZ + 0.16, maxZ: local.envBounds.maxZ - 0.16,
    }
    if (useBands) {
      // Dienstband zuerst reservieren (Rueckseite/Seite); die Halle wird
      // danach im verbleibenden Baufenster eingepasst (Band als Hindernis).
      // Groesse des Bands: genug zusammenhaengende Flaeche fuer Laden,
      // Rangieren und Lager, ohne die Halle unter 60 % Baufenster zu draengen.
      const openEst = Math.max(0, parcel.area - Math.max(opts.targetBase * 0.88, 0.60 * local.envArea))
      const bandNeed = clamp(openEst * 0.55 * 0.35, 100, 0.22 * local.envArea)
      const bandFloor = Math.max(45, Math.min(opts.targetBase, Math.max(0.60 * local.envArea, opts.targetBase * 0.75)))
      const bandOpts = { ...opts, minBuiltFloor: bandFloor }
      const bands = serviceBandOptions(local, bandNeed)
      for (const band of bands) {
        const cand = searchComplexInBounds(parcel, frame, local, typeInfo, spec, bandOpts, prefs, band, bounds, fi)
        if (cand) {
          cand.frame = frame
          if (!frameBest || cand.builtArea > frameBest.builtArea + 1e-6) frameBest = cand
          if (frameBest.builtArea >= opts.targetBase * 0.985) break
        }
      }
    }
    // Ohne Band suchen, wenn kein zusammenhaengendes Band mit Hallenform passt
    // (Rueckfall; wird in der Statistik getrennt gezaehlt).
    const needsFallback = !frameBest
    if (needsFallback) {
      const bandlessOpts = { ...opts }
      if (useBands) delete bandlessOpts.minBuiltFloor
      const cand = searchComplexInBounds(parcel, frame, local, typeInfo, spec, bandlessOpts, prefs, null, bounds, fi)
      if (cand) {
        cand.frame = frame
        if (!frameBest || cand.builtArea > frameBest.builtArea * 1.06) frameBest = cand
      }
    }
    if (frameBest) {
      if (!best || frameBest.builtArea > best.builtArea + 1e-6 ||
        (Math.abs(frameBest.builtArea - best.builtArea) <= 1e-6 && frameBest.frameIndex < best.frameIndex)) best = frameBest
      if (best.builtArea >= opts.targetBase * 0.985) break
    }
  }
  return best
}

function placeOne(parcel, rng, dbg = null, forced = null) {
  if (parcel.utility === 'building' && parcel.morphology === 'coreRow') {
    const row = placeRowBuilding(parcel, rng, forced)
    if (row && row.building) return row
    if (row && row.unplaced) return row
  }
  const typeInfo = chooseTypeInfo(parcel, rng, forced)
  if (!typeInfo) return null
  const spec = specFor(typeInfo, parcel)
  const initialFrame = frontFrame(parcel)
  let frame = initialFrame
  let toLocal = frame.toLocal
  let parcelLocal = parcel.polygon.map(toLocal)
  let envLocal = parcel.envelope.polygon.map(toLocal)
  let envBounds = polygonBoundingBox(envLocal)
  const envArea = polygonArea(envLocal)
  const nonFrontEdges = []
  for (let i = 0; i < parcelLocal.length; i++) {
    if (i === frame.frontEdgeIndex) continue
    nonFrontEdges.push({ a: parcelLocal[i], b: parcelLocal[(i + 1) % parcelLocal.length] })
  }
  const parcelMaxBuilt = parcel.maxFootprintArea
  const facilityCap = typeInfo.facilityType && FACILITY_AREA_CAPS[typeInfo.facilityType] !== undefined ? FACILITY_AREA_CAPS[typeInfo.facilityType] : Infinity
  const maxBuilt = Math.min(parcelMaxBuilt, facilityCap)
  if (!(maxBuilt > 5) || !(envArea > 5)) return { typeInfo, unplaced: true, reason: 'kein Baufenster' }
  const prefList = shapePreferences(typeInfo, rng)
  let targetBase
  const isBigHall = typeInfo.type === 'industrialHall' || typeInfo.type === 'warehouse'
  if (typeInfo.type === 'singleFamilyHouse') {
    const range = singleFamilyAreaRange(typeInfo.subtype, parcel.area)
    const want = lerp(range[0], range[1], rng())
    targetBase = clamp(want, Math.min(45, maxBuilt * 0.5), Math.min(maxBuilt * 0.955, spec.maxArea || maxBuilt))
  } else if (isBigHall) {
    const want = lerp(spec.fill[0], spec.fill[1], rng()) * maxBuilt
    // Einrichtungs-Hallen: Die harten Grenzen (FLAECHENDECKEL, coverage,
    // maxFootprintArea) bleiben unveraendert. Der Zielfaktor bestimmt, welcher
    // Anteil der zulaessigen Funktionsflaeche innerhalb des Baufensters
    // angestrebt wird: 0,50 in Standard/Metropole/Gartenstadt, damit die
    // Freiflaeche deutlich groesser als die Bauflaeche bleibt
    // (Strukturpruefung building-plan.test.mjs), und 0,60 im Industrie- und
    // Hafen-Hub, dessen Hallenparzellen gross sind und wo die festen
    // Funktionsdeckel die nutzbare Flaeche begrenzen. Keine Erhoehung der
    // Deckel und keine Gebaeude ausserhalb der Parzellen/Baufenster.
    const facilityHallFactor = typeInfo.facilityType
      ? ((parcel.variant || 'standard') === 'industryHub' ? 0.60 : 0.50)
      : 0.90
    const wantScaled = want * facilityHallFactor
    targetBase = clamp(wantScaled, Math.min(380, maxBuilt * 0.5), Math.min(maxBuilt * 0.97, spec.maxArea || maxBuilt))
  } else if (typeInfo.facilityType) {
    // 2.4 A / 2.5 E: Einrichtungen streben 55-75 % ihres Baufensters an;
    // maxFootprintArea bleibt die harte Obergrenze.
    const want = lerp(0.64, 0.72, rng()) * envArea
    targetBase = clamp(want, Math.min(spec.minArea || 100, maxBuilt), Math.min(maxBuilt * 0.97, spec.maxArea || maxBuilt))
  } else {
    targetBase = clamp(lerp(spec.fill[0], spec.fill[1], rng()) * maxBuilt, Math.min(spec.minArea * 0.55, maxBuilt * 0.5), Math.min(maxBuilt * 0.955, spec.maxArea || maxBuilt))
  }
  // Einfamilienhaeuser: 2.4 A verlangt 70-130 m2 auf kleinen Grundstuecken;
  // der Zielwert faellt nie unter 72 m2, solange das Baufenster es zulaesst.
  if (typeInfo.type === 'singleFamilyHouse') {
    const minTarget = Math.min(72, maxBuilt * 0.96)
    targetBase = Math.max(targetBase, minTarget)
  }
  // Alle Typen streben ihre Ziel-Bauflaeche an; die Mindestflaeche erzwingt,
  // dass kleine/complexe Formen nicht als vermeintlich gueltige Loesung gelten.
  const minBuilt = typeInfo.type === 'singleFamilyHouse'
    ? Math.min(Math.max(70, targetBase * 0.9), maxBuilt)
    : Math.min(targetBase * 0.86, maxBuilt)
  // Harte Typ-Obergrenze (spec.maxArea, z. B. Einfamilienhaus 490 m2) zusaetzlich
  // zur Grundstuecksgrenze; die Form darf sie auch bei Rundung nicht ueberschreiten.
  const typeMaxBuilt = Math.min(maxBuilt, spec.maxArea || maxBuilt)
  const minPartDim = spec.minPartDim || 4.5
  const envSetback = parcel.envelope && Number.isFinite(parcel.envelope.setback) ? parcel.envelope.setback : 1.0
  // Abstaende sind echte Meter zur Parzellenfront bzw. zu den uebrigen
  // Parzellenkanten (nicht lokales z = 0); so gilt die Pruefung auch bei
  // gedrehtem Gebaeuderahmen.
  const sideBase = Math.max(0.27, spec.sideSetback)
  const tiers = [
    { name: 'desired', front: Math.max(1.15, spec.frontSetback + (spec.parkingDepth || 0)), side: sideBase, reserve: spec.parkingDepth || 0 },
    { name: 'street', front: Math.max(1.15, spec.frontSetback), side: sideBase, reserve: 0 },
    { name: 'compact', front: Math.max(1.15, Math.min(spec.frontSetback, envSetback + 0.25)), side: 0.3, reserve: 0 },
  ]
  if (typeInfo.type === 'singleFamilyHouse') {
    // Vorgartentiefe mindestens 3 m auch in der kompakten Stufe.
    tiers[2].front = 3.05
  }
  if (parcel.morphology === 'commercialLot') {
    // Rechteckige Gewerbegrundstuecke: Baufenster darf fast voll genutzt werden.
    const frontLot = Math.max(1.15, envSetback + 0.35)
    tiers[0].front = frontLot
    tiers[1].front = frontLot
    tiers[0].side = 0.35
    tiers[1].side = 0.35
    tiers[2].front = Math.max(1.15, envSetback + 0.2)
    tiers[2].side = 0.25
  }
  let chosen = null
  let accessLocal = parcel.access && Number.isFinite(parcel.access.x) ? toLocal({ x: parcel.access.x, z: parcel.access.z }) : null
  let accessX = accessLocal ? accessLocal.x : null
  const availW = envBounds.maxX - envBounds.minX - 0.36
  const envH = envBounds.maxZ - envBounds.minZ
  const envCenterX = (envBounds.minX + envBounds.maxX) / 2
  const parkRoll = rng()
  const yardBiz = parcel.utility === 'building' && (parcel.zone === 'industrial' || parcel.zone === 'logistics' || isBigHall)
  const yardFacility = typeInfo.facilityType === 'logisticsHub' || typeInfo.facilityType === 'industryPark'
  // Kein Yard-Vorbehalt mehr im Baufenster: 2.4 A verlangt fill 0,82-0,97 und
  // mindestens 60 % Baufenster fuer Hallen. Der Yard wird danach aus der
  // verbleibenden Freiflaeche gepackt (placeYard/packYardParts).
  const yardReserve = 0
  const wantsParking = !yardBiz && (spec.parking === 'required' || (spec.parking === 'preferred' && parkRoll < 0.85) || (spec.parking === 'optional' && parkRoll < (typeInfo.type === 'singleFamilyHouse' ? 0.4 : 0.6)))
  const dwWidth = typeInfo.type === 'singleFamilyHouse' ? 2.8 : (typeInfo.type === 'supermarket' || typeInfo.type === 'warehouse' || typeInfo.type === 'industrialHall' ? 5.5 : 3.4)
  const dwMode = spec.driveway
  const wantDrive = dwMode === 'always' || (dwMode === 'often' && rng() < 0.72)
  // Hallen und Einrichtungen: gedrehter Rahmen, mehrteilige Grundrisse,
  // funktionale Obergrenze und Dienstband vor der Halle.
  if (isBigHall || typeInfo.facilityType) {
    const complexOpts = {
      targetBase, minBuilt, effectiveMax: maxBuilt, coverageCap: parcel.area * parcel.coverage,
      wantsParking, yardBiz, yardFacility, rng, minPartDim,
      wantDrive, dwWidth, requireDrive: true, facilityType: !!typeInfo.facilityType,
    }
    const complexChosen = searchComplexDesign(parcel, typeInfo, spec, complexOpts)
    if (complexChosen) {
      chosen = complexChosen
      frame = chosen.frame
      toLocal = frame.toLocal
      parcelLocal = parcel.polygon.map(toLocal)
      envLocal = parcel.envelope.polygon.map(toLocal)
      envBounds = polygonBoundingBox(envLocal)
      accessLocal = chosen.ctx.accessLocal || (parcel.access && Number.isFinite(parcel.access.x) ? toLocal({ x: parcel.access.x, z: parcel.access.z }) : null)
      accessX = accessLocal ? accessLocal.x : null
    }
  }
  const anchorList = (ww, dd, startZ, insetX = 0.16) => {
    const minX = envBounds.minX + insetX
    const maxX = envBounds.maxX - insetX - ww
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
  // Mehrere Genauigkeitsstufen: zuerst die volle Zielgroesse erzwingen; nur
  // wenn keine Form sie im (oft unregelmaessigen) Baufenster erreicht, wird
  // schrittweise eine kleinere, aber immer noch moeglichst grosse Form gewaehlt.
  const strictFill = !!typeInfo.facilityType || isBigHall || parcel.zone === 'commercial' || parcel.zone === 'downtownCore'
  // Erst volle Ausnutzung versuchen; erst wenn keine Form sie erreicht, auf
  // kleinere, aber weiterhin moeglichst grosse Formen zurueckfallen. Fuer
  // Hallen und Einrichtungen fein abgestuft (Ziel >= 60 % Baufenster).
  const ratioPasses = (isBigHall || typeInfo.facilityType)
    ? [1, 0.90, 0.80, 0.70, 0.60, 0.50, 0.35, 0.18]
    : strictFill ? [1, 0.94, 0.88, 0.84, 0.78, 0.75, 0.55, 0.36, 0.18] : [1, 0.75, 0.55, 0.36, 0.18]
  if (!chosen) {
  for (const minRatio of ratioPasses) {
  if (chosen) break
  for (const tier of tiers) {
    const startZ = tier.front
    const availD = envBounds.maxZ - startZ - 0.22 - (yardBiz ? yardReserve : 0)
    // Bei commercialLot reicht das Baufenster bis an die Parzellenseiten;
    // der Seitenabstand muss deshalb im Ankerbereich beruecksichtigt werden.
    const sideInset = parcel.morphology === 'commercialLot' ? Math.max(0.16, tier.side + 0.05) : 0.16
    const aw = envBounds.maxX - envBounds.minX - 2 * sideInset
    if (aw < 4 || availD < 4) continue
    const reserve = wantsParking ? (tier.reserve || 0) : 0
    // Rueckfall-Gewerbegrundstuecke (standardLot) sind oft lange, flache oder
    // keilfoermige Streifen. Dort darf der Baukoerper dem Streifen folgen:
    // das zulaessige Seitenverhaeltnis reicht bis zum Verhaeltnis des
    // Baufensters (hoechstens 16:1), damit ein ladenzugartiger Baukoerper
    // das Baufenster zu mindestens 60 % ausfuellen kann. Andere Grundstuecke
    // behalten ihre Typgrenzen unveraendert.
    const linearCommercial = parcel.zone === 'commercial' && parcel.morphology === 'standardLot'
    const envPlanAspect = Math.max(aw / Math.max(4, availD), availD / Math.max(4, aw))
    const commercialMaxAsp = linearCommercial
      ? clamp(envPlanAspect, spec.maxAspect || 4.5, 16)
      : spec.maxAspect || 4.5
    for (const pref of prefList) {
      const maxAsp = commercialMaxAsp
      const minAsp = 0.6
      const baseAspect = pref.aspect || 1.4
      // Erst das geplante Seitenverhaeltnis, danach (nur wenn noetig) schmale
      // oder breite Varianten fuer keilfoermige / lange schmale Grundstuecke.
      const aspectList = pref.name === 'courtyard'
        ? [baseAspect]
        : [...new Set([baseAspect, ...[0.62, 0.85, 1.2, 1.75, 2.4, 3.4, 4.8, 6.8, 8.5, 10, 12, 14, 16]
          .filter(a => a <= maxAsp + 1e-9 && Math.abs(a - baseAspect) > 0.12)])]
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
        let w = Math.min(w0, aw)
        let d = Math.min(d0, availD)
        // Flaeche entlang der freien Achse nachfuellen (lange schmale Grundstuecke):
        if (w * d < boxTarget * 0.97) {
          w = Math.min(aw, Math.max(w, boxTarget / d))
          d = Math.min(availD, Math.max(d, boxTarget / w))
        }
        // Das urspruengliche Typ-Limit bleibt fuer die bisherigen
        // Seitenverhaeltnisse exakt erhalten; nur die zusaetzlichen langen
        // Streifen-Verhaeltnisse duerfen das erweiterte Limit nutzen.
        const aspectMax = aspect <= (spec.maxAspect || 4.5) + 1e-6 ? (spec.maxAspect || 4.5) : maxAsp
        if (w > d * aspectMax) w = d * aspectMax
        if (d > w / minAsp) d = w / minAsp
        if (w > aw) { d *= aw / w; w = aw }
        if (d > availD) { w *= availD / d; d = availD }
        const minBox = tier.name === 'compact' ? 3.4 : 3.8
        if (w < minBox || d < minBox) continue
        // Untergrenze je Typ: kleine Einfamilienhaeuser >= 70 m2 (2.4 A),
        // Hallen >= 60 % Baufenster und Einrichtungen >= 55 % Baufenster
        // (2.5 E), begrenzt durch maxFootprintArea.
        // Die Untergrenze darf das Ziel nie uebersteigen (sonst kann keine
        // Form sie erreichen, z. B. wenn spec.maxArea das Ziel kappt).
        const passTarget = targetBase * minRatio * (tier.name === 'compact' ? 0.88 : 1)
        const floorBase = typeInfo.type === 'singleFamilyHouse'
          ? Math.min(70, targetBase * 0.95, maxBuilt)
          : isBigHall ? Math.min(0.60 * envArea, targetBase * 0.90, maxBuilt * 0.95)
          : typeInfo.facilityType ? Math.min(0.52 * envArea, targetBase * 0.90, maxBuilt * 0.95) : 0
        // Die Untergrenze laesst innerhalb eines Durchgangs 20 % Spielraum
        // (scale-Schritte 0,96), sodass die Durchgaenge 1,0/0,9/0,8/... den
        // Groessenbereich lueckenlos abdecken. Feste Typ-Untergrenzen (Halle
        // 60 % Baufenster, Einrichtung 52 %) greifen, solange sie ueber dem
        // Durchgangsziel liegen; spaetere Durchgaenge erlauben Rueckfall.
        // Kleine Einfamilienhaeuser (< 450 m2) halten die 70-m2-Untergrenze
        // (2.4 A) strikt, solange das Baufenster sie zulaesst.
        const strictSfFloor = typeInfo.type === 'singleFamilyHouse' && parcel.area < 450 && maxBuilt >= 73 ? 70 : 0
        const effFloor = strictSfFloor || Math.min(floorBase, passTarget)
        const passMin = typeInfo.type === 'singleFamilyHouse'
          ? Math.max(45, Math.min(minBuilt, passTarget * 0.92))
          : Math.max(45, passTarget)
        const cfg = {
          parcelLocal, envLocal, envArea, nonFrontEdges, maxBuilt: typeMaxBuilt,
          coverageCap: parcel.area * parcel.coverage,
          minBuilt: Math.min(Math.max(effFloor, Math.min(minBuilt, passMin)), typeMaxBuilt),
          minPartDim: tier.name === 'compact' ? Math.min(minPartDim, 3.8) : minPartDim,
          frontSetback: tier.front, sideSetback: tier.side,
          frontEdgesLocal: frontEdgesLocalOf(parcel, frame), parcelEdges: parcelEdgesLocal(parcelLocal),
        }
        // Hallen/Einrichtungen brauchen feine Schritte, damit die enge
        // zulaessige Flaeche zwischen Untergrenze und maxFootprintArea
        // zuverlaessig getroffen wird; uebrige Typen bleiben unveraendert.
        const precise = isBigHall || !!typeInfo.facilityType
        // Hof- und Campusformen brauchen eine feine Groessenstufe, damit sie
        // in unregelmaessigen Baufenstern noch oberhalb der Mindestflaeche
        // eine passende Groesse finden.
        const fineShaped = precise || pref.name === 'courtyard' || pref.name === 'campus' ||
          ((typeInfo.type === 'apartmentBlock' || typeInfo.type === 'apartmentHouse') && pref.name === 'uShape')
        // Groesse nur fein verkleinern, solange die Bauflaeche ueber
        // maxFootprintArea liegt; passt keine Form ins Baufenster, groeber
        // schrittweise verkleinern (Performance, keine 50x49 Ankerproben).
        const shrinkFine = fineShaped ? 0.98 : 0.88
        const shrinkShape = fineShaped ? 0.95 : 0.86
        let scale = 1
        for (let k = 0; k < (fineShaped ? 32 : 18); k++) {
          const ww = w * scale
          const dd = d * scale
          if (ww < minBox || dd < minBox) break
          if (ww > aw + 1e-6 || dd > availD + 1e-6) { scale *= shrinkFine; continue }
          const probe = makeShape(pref.name, pref, { x0: 0, z0: 0, w: ww, d: dd })
          if (!probe) {
            if (dbg) dbg.push(pref.name + ':shapeNull@' + ww.toFixed(1) + 'x' + dd.toFixed(1))
            // Auch Hof- und Campusformen schrittweise verkleinern, statt nach
            // dem groessten Versuch abzubrechen (kleine Grundstuecke).
            scale *= shrinkShape
            continue
          }
          const probeBuilt = builtAreaOf(probe.parts)
          if (probeBuilt < cfg.minBuilt - 0.01) break
          if (probeBuilt > typeMaxBuilt + 0.008 || probeBuilt > parcel.area * parcel.coverage + 0.008) { scale *= shrinkFine; continue }
          const anchors = anchorList(ww, dd, startZ, sideInset)
          if (dbg && !anchors.length) dbg.push(pref.name + ':noAnchors@' + ww.toFixed(1) + 'x' + dd.toFixed(1))
          for (const anchor of anchors) {
            const box = { x0: anchor.x0, z0: anchor.z0, w: ww, d: dd }
            const shape = makeShape(pref.name, pref, box)
            if (!shape) continue
            if (!validateLocal(cfg, shape)) { if (dbg) dbg.push(pref.name + ':invalid@' + ww.toFixed(1) + 'x' + dd.toFixed(1)); continue }
            const ctx = {
              parcelLocal, envLocal, envBounds, accessX, accessLocal,
              footprintBounds: polygonBoundingBox(shape.footprintLocal),
              parts: shape.parts, footprintLocal: shape.footprintLocal,
            }
            let parking = null
            if (wantsParking) parking = placeParking(shape, ctx, spec, rng)
            if (reserve > 0 && !parking) { if (dbg) dbg.push(pref.name + ':reserveParkingFail@' + ww.toFixed(1) + 'x' + dd.toFixed(1)); continue }
            chosen = { shape, footprintLocal: shape.footprintLocal, parts: shape.parts, parking, tier, pref, ctx, footprintBounds: ctx.footprintBounds, layout: pref.name, band: null, loading: null, serviceBand: false }
            break
          }
          if (chosen) break
          scale *= shrinkShape
        }
        if (chosen) break
      }
      if (chosen) break
    }
    if (chosen) break
  }
  }
  }
  if (!chosen) return { typeInfo, unplaced: true, reason: 'keine passende Form im Baufenster' }

  // Reihenfolge der Freiflaechen: Parken und Zufahrt zuerst, danach werden
  // die nutzbaren Yard-Flaechen (Lager/Rangieren/Laden) in den verbleibenden
  // freien Grundstuecksflaechen gepackt. So bleibt die Zufahrt frei.
  const shape = chosen.shape
  // Offene U-Hoefe von Hallen/Einrichtungen sind Yard, kein umbauter Innenhof.
  if ((isBigHall || typeInfo.facilityType) && shape.courtyardLocal && shape.shape !== 'courtyard') shape.courtyardLocal = null
  const ctx = chosen.ctx
  ctx.accessLocal = ctx.accessLocal || accessLocal
  ctx.extraObstacles = []
  let parking = chosen.parking || null
  if (!parking && (wantsParking || yardBiz || yardFacility)) {
    // Dienstband und vorgeplante Ladezone sind fuer Parken tabu.
    const avoid = []
    if (chosen.serviceBand && chosen.band) avoid.push(rectPolyLocal(chosen.band.rect))
    if (chosen.serviceBand && chosen.loading) avoid.push(rectPolyLocal(chosen.loading.rect))
    // Eine bereits geplante Zufahrt bleibt frei (auch beim Rueckfall-Parken).
    if (chosen.driveway) avoid.push(rectPolyLocal(chosen.driveway.rect))
    ctx.extraObstacles = avoid
    parking = placeParking(shape, ctx, spec, rng) || placeParkingFallback(shape, ctx, spec, rng)
    ctx.extraObstacles = []
  }
  let driveway = chosen.driveway || null
  if (!driveway && wantDrive) driveway = placeDriveway(parcel, frame, { toLocal }, shape, parking, ctx, spec, dwWidth)
  // Einfamilienhaus: Parken ohne freie Zufahrt ist unzulaessig (Regel 2.5 C).
  // Ist die Zufahrt nicht platzierbar, entfaellt die Parkflaeche.
  if (typeInfo.type === 'singleFamilyHouse' && parking && !driveway) parking = null
  let yardParts = []
  let serviceBandUsed = false
  let loadingInfo = null
  if (yardBiz || yardFacility) {
    const builtNow = builtAreaOf(shape.parts)
    const openNow = Math.max(0, parcel.area - builtNow)
    const parkA = parking ? parking.rect.w * parking.rect.d : 0
    const driveA = driveway ? driveway.width * driveway.length : 0
    const targetYard = clamp(openNow * 0.82 - parkA - driveA, parcel.area > 1800 ? 300 : 100, parcel.area * 0.74)
    const band = chosen.serviceBand && chosen.band ? chosen.band : null
    const preload = band ? chosen.loading : null
    const yard = buildYardForChosen(parcel, frame, shape, ctx, parking, driveway, targetYard, band, preload, openNow * 0.565)
    yardParts = yard.yardParts
    loadingInfo = yard.loading
    serviceBandUsed = !!band
    // Reicht der gepackte Yard nicht fuer 55 % der unbebauten Flaeche, wird
    // eine noch freie Parkflaeche im Baufenster ergaenzt (z. B. seitlich statt
    // im Vorfeld). Sie bleibt frei von Gebaeude, Zufahrt und Yard.
    const yardArea = yardParts.reduce((s, p) => s + p.area, 0)
    const driveAreaNow = driveway ? driveway.width * driveway.length : 0
    if (!parking && driveway && (yardArea + driveAreaNow) < openNow * 0.58) {
      const yardPolys = yardParts.map(p => rectPolyLocal(p.rect))
      const avoidExtra = driveway ? [...yardPolys, rectPolyLocal(driveway.rect)] : [...yardPolys]
      if (chosen.serviceBand && chosen.band) avoidExtra.push(rectPolyLocal(chosen.band.rect))
      ctx.extraObstacles = avoidExtra
      const extraParking = placeParking(shape, ctx, spec, rng) || placeParkingFallback(shape, ctx, spec, rng)
      ctx.extraObstacles = []
      if (extraParking) {
        parking = extraParking
        ctx.extraObstacles = yardPolys
      }
    }
    if (yardParts.length) ctx.extraObstacles = yardParts.map(p => rectPolyLocal(p.rect))
  }
  let villaExtras = null
  if (typeInfo.type === 'singleFamilyHouse' && typeInfo.subtype === 'villa') {
    villaExtras = placeVillaExtras(parcel, frame, shape, ctx, parking, driveway, rng, typeInfo.villaStyle)
  }

  const toWorld = frame.toWorld
  const partsWorld = shape.parts.map(p => rectLocal(p.x0, p.z0, p.w, p.d).map(toWorld))
  const footprintWorld = shape.footprintLocal.map(toWorld)
  const courtyardWorld = shape.courtyardLocal ? shape.courtyardLocal.map(toWorld) : null
  const parkingWorld = parking ? rectLocal(parking.rect.x0, parking.rect.z0, parking.rect.w, parking.rect.d).map(toWorld) : null
  const drivewayWorld = driveway ? rectLocal(driveway.rect.x0, driveway.rect.z0, driveway.rect.w, driveway.rect.d).map(toWorld) : null
  const yardWorldParts = yardParts.map(p => {
    const polygon = rectPolyLocal(p.rect).map(toWorld)
    return { polygon, area: round2(p.rect.w * p.rect.d), placement: p.placement, use: p.use }
  })
  const yardPrimary = yardWorldParts[0] || null
  const yardTotalArea = round2(yardWorldParts.reduce((s, p) => s + p.area, 0))
  const garageWorld = villaExtras && villaExtras.garageRect ? rectPolyLocal(villaExtras.garageRect).map(toWorld) : null
  const terraceWorld = villaExtras && villaExtras.terraceRect ? rectPolyLocal(villaExtras.terraceRect).map(toWorld) : null

  const builtArea = builtAreaOf(shape.parts)
  const footprintArea = polygonArea(shape.footprintLocal)
  const courtyardArea = courtyardWorld ? polygonArea(shape.courtyardLocal) : 0
  const storeys = pickStoreys(typeInfo, parcel, rng, forced && forced.storeys ? forced.storeys : null)
  const sh = spec.storeyHeight
  const height = round1(Math.max(2.6, storeys * sh * (0.96 + rng() * 0.07)))
  const roofType = pickRoof(typeInfo, spec, rng)
  const roofHeight = roofType === 'flat' ? 0.35
    : roofType === 'hip' ? round1(typeInfo.type === 'singleFamilyHouse' ? 2.4 + rng() * 0.8 : 1.8 + rng() * 0.7)
    : round1(typeInfo.type === 'singleFamilyHouse' ? 2.3 + rng() * 0.9 : 1.7 + rng() * 0.9)
  const balconyList = villaExtras ? villaExtras.balconies.map(b => ({
    polygon: rectPolyLocal(b.rect).map(toWorld),
    level: b.level,
    y: round2(Math.min(storeys - 0.15, b.level) * sh),
    depth: b.rect.d,
  })).filter(x => x.y > 1.5) : []
  const garageArea = villaExtras && villaExtras.garageRect ? villaExtras.garageRect.w * villaExtras.garageRect.d : 0
  const terraceArea = villaExtras && villaExtras.terraceRect ? villaExtras.terraceRect.w * villaExtras.terraceRect.d : 0
  const parkingArea = parking ? parking.rect.w * parking.rect.d : 0
  const drivewayArea = driveway ? driveway.width * driveway.length : 0
  const gardenArea = BUILDING_TYPES[typeInfo.type].category === 'residential'
    ? round2(Math.max(0, parcel.area - builtArea - parkingArea - drivewayArea - garageArea - terraceArea))
    : 0
  const outdoorUse = []
  for (const yp of yardWorldParts) outdoorUse.push({ type: 'yard', use: yp.use, placement: yp.placement, polygon: yp.polygon, area: yp.area })
  if (parkingWorld) outdoorUse.push({ type: 'parking', polygon: parkingWorld, area: round2(parkingArea) })
  if (drivewayWorld) outdoorUse.push({ type: 'driveway', polygon: drivewayWorld, area: round2(drivewayArea) })
  if (terraceWorld) outdoorUse.push({ type: 'terrace', polygon: terraceWorld, area: round2(terraceArea) })
  // Abstaende: echte Meter zur Parzellenfront und zu allen Parzellenkanten.
  const setbackParcelEdges = parcelEdgesLocal(parcelLocal)
  const setbackFrontEdges = frontEdgesLocalOf(parcel, frame)
  let frontDist = Infinity
  let boundaryDist = Infinity
  for (const part of shape.parts) {
    const rp = rectLocal(part.x0, part.z0, part.w, part.d)
    for (const s of localSamples(rp, 1.5)) {
      if (setbackFrontEdges.length) {
        const fd = minDistanceToEdges(s, setbackFrontEdges)
        if (fd < frontDist) frontDist = fd
      } else if (s.z < frontDist) frontDist = s.z
      const minD = minDistanceToEdges(s, setbackParcelEdges)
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
  // Hallen tragen auch im Rueckfall immer einen Hallen-Layoutnamen.
  let layoutName = chosen.layout || shape.layout || chosen.pref.name
  if (isBigHall && !String(layoutName).startsWith('hall')) {
    const hallMap = { rect: 'hallRect', lShape: 'hallL', tShape: 'hallT', uShape: 'hallU' }
    if (hallMap[layoutName]) layoutName = hallMap[layoutName]
  }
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
    layout: layoutName,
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
    parking: parkingWorld ? { polygon: parkingWorld, area: round2(parkingArea), spaces: Math.max(1, Math.floor(parkingArea / 12.5)), placement: parking.placement } : null,
    driveway: drivewayWorld ? { polygon: drivewayWorld, width: round2(driveway.width), length: round2(driveway.length), area: round2(drivewayArea) } : null,
    yard: yardPrimary ? { polygon: yardPrimary.polygon, area: yardPrimary.area, placement: yardPrimary.placement, use: yardPrimary.use, totalArea: yardTotalArea } : null,
    yardParts: yardWorldParts,
    serviceBand: serviceBandUsed,
    loadingZoneException: !!(loadingInfo && loadingInfo.exception),
    loadingZoneLength: loadingInfo ? round2(loadingInfo.length) : 0,
    loadingZoneMissing: !!(yardBiz || yardFacility) && !loadingInfo,
    garage: garageWorld ? { polygon: garageWorld, area: round2(garageArea), height: 2.6 } : null,
    terrace: terraceWorld ? { polygon: terraceWorld, area: round2(terraceArea) } : null,
    balconies: balconyList,
    outdoorUse,
    gardenArea,
    targetBuiltArea: round2(targetBase),
    morphology: parcel.morphology || null,
    lotClass: parcel.lotClass || null,
    row: null,
    parcelArea: parcel.area,
    maxFootprintArea: parcel.maxFootprintArea,
    coverage: Math.round((builtArea / parcel.area) * 1000) / 1000,
    gfa: round2(builtArea * storeys),
    openSpaceArea,
    openSpaceShare: Math.round((openSpaceArea / parcel.area) * 1000) / 1000,
    functionalOpenShare: openSpaceArea > 0 ? Math.round(((yardTotalArea + parkingArea + drivewayArea) / openSpaceArea) * 1000) / 1000 : 0,
    setbacks: { front: round2(frontDist), boundary: round2(boundaryDist) },
    frame: {
      origin: { x: round2(frame.origin.x), z: round2(frame.origin.z) },
      u: { x: Math.round(frame.u.x * 1e6) / 1e6, z: Math.round(frame.u.z * 1e6) / 1e6 },
      v: { x: Math.round(frame.v.x * 1e6) / 1e6, z: Math.round(frame.v.z * 1e6) / 1e6 },
      angle: Math.round(frame.angle * 1e5) / 1e5,
      axisKind: frame.axisKind || (frame.isFrontage ? 'frontage' : 'edge'),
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
    b.id, b.type, b.subtype, b.layout || b.shape, b.storeys, r1(b.height),
    b.footprint.map(p => [r1(p.x), r1(p.z)]),
    b.parts.map(part => part.map(p => [r1(p.x), r1(p.z)])),
    b.parking ? b.parking.polygon.map(p => [r1(p.x), r1(p.z)]) : null,
    b.driveway ? b.driveway.polygon.map(p => [r1(p.x), r1(p.z)]) : null,
    b.yard ? b.yard.polygon.map(p => [r1(p.x), r1(p.z)]) : null,
    (b.yardParts || []).map(y => [y.use, y.polygon.map(p => [r1(p.x), r1(p.z)])]),
    (b.outdoorUse || []).map(u => [u.type || u.use, u.polygon.map(p => [r1(p.x), r1(p.z)])]),
    b.row ? [b.row.groupId, b.row.side, b.row.position, r1(b.row.length), r1(b.row.depth), (b.row.partyWalls || []).map(e => r1(e))] : null,
    b.garage ? b.garage.polygon.map(p => [r1(p.x), r1(p.z)]) : null,
    b.terrace ? b.terrace.polygon.map(p => [r1(p.x), r1(p.z)]) : null,
    (b.balconies || []).map(bal => bal.polygon.map(p => [r1(p.x), r1(p.z)])),
    b.roof ? b.roof.type : null,
    b.gardenArea ? r1(b.gardenArea) : 0,
    b.targetBuiltArea ? r1(b.targetBuiltArea) : 0,
  ]))
  return 'build-' + (h >>> 0).toString(16).padStart(8, '0')
}

// Deterministische Villenquote je Grundstuecksklasse und 3-Geschoss-Quote.
// Die Quote wird aus der sortierten Parzellenliste gezogen (Seed-Shuffle),
// damit die Anteile 2.5 C auch bei kleinen Klassen sicher eingehalten werden.
function planSingleFamilyOverrides(parcels, seed, variant) {
  const map = new Map()
  const eligible = parcels
    .filter(p => p.utility === 'building' && p.zone === 'singleFamily' && p.area >= 800)
    .sort((a, b) => String(a.id).localeCompare(String(b.id)))
  const classes = [
    { key: 'large', lo: 800, hi: 1400, share: 0.75, minShare: 0.60, maxShare: 0.85 },
    { key: 'estate', lo: 1400, hi: Infinity, share: 0.78, minShare: 0.70, maxShare: 0.90 },
  ]
  const villaIds = []
  for (const cls of classes) {
    const arr = eligible.filter(p => p.area >= cls.lo && p.area < cls.hi)
    const n = arr.length
    if (!n) continue
    const rnd = mkRng(deriveSeed(seed, 'villa-quota:' + variant + ':' + cls.key))
    const order = arr.map((_, i) => i)
    for (let i = order.length - 1; i > 0; i--) {
      const j = Math.floor(rnd() * (i + 1))
      const tmp = order[i]; order[i] = order[j]; order[j] = tmp
    }
    let count = Math.round(cls.share * n)
    const minC = Math.ceil(cls.minShare * n)
    const maxC = Math.floor(cls.maxShare * n)
    if (minC <= maxC) count = clamp(count, minC, maxC)
    for (let k = 0; k < n; k++) {
      const p = arr[order[k]]
      if (k < count) { map.set(p.id, { subtype: 'villa' }); villaIds.push(p.id) } else map.set(p.id, { subtype: 'house' })
    }
  }
  for (const p of eligible) if (!map.has(p.id)) map.set(p.id, { subtype: 'house' })
  villaIds.sort()
  if (villaIds.length) {
    const rnd = mkRng(deriveSeed(seed, 'villa-storeys:' + variant))
    for (let i = villaIds.length - 1; i > 0; i--) {
      const j = Math.floor(rnd() * (i + 1))
      const tmp = villaIds[i]; villaIds[i] = villaIds[j]; villaIds[j] = tmp
    }
    const threeCount = Math.min(Math.floor(villaIds.length * 0.30), Math.round(villaIds.length * 0.20))
    for (let k = 0; k < villaIds.length; k++) {
      const rec = map.get(villaIds[k])
      rec.storeys = k < threeCount ? 3 : 2
    }
  }
  return map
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
    withYard: 0,
    withGarage: 0,
    withTerrace: 0,
    withBalcony: 0,
    withRow: 0,
    gabledRoofs: 0,
    hipRoofs: 0,
    flatRoofs: 0,
    nonRectangular: 0,
    multiPartBuildings: 0,
    rotatedBuildings: 0,
    complexBuildings: 0,
    withServiceBand: 0,
    serviceBandFallback: 0,
    withLoadingZone: 0,
    loadingZoneExceptions: 0,
    loadingZoneMissing: 0,
  }
  const byType = emptyCounts(BUILDING_TYPE_ORDER)
  const bySubtype = {}
  const byCategory = emptyCounts(['residential', 'commercial', 'retail', 'industrial', 'logistics', 'public'])
  const byShape = emptyCounts(['rect', 'lShape', 'tShape', 'uShape', 'courtyard', 'campus'])
  const byLayout = {}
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
  const forcedOverrides = planSingleFamilyOverrides(parcelPlan.parcels, seed, variant)
  // Niedrige Kerngebaeude (2.5 B: 8-20 % mit <= 3 Geschossen) als festes
  // Kontingent ueber die coreRow-Parzellen verteilen: round(n * lowRiseShare)
  // zufaellig (seed-deterministisch) gewaehlte Parzellen erhalten ein niedriges
  // Zeilenprofil, alle uebrigen nur Regelgeschosse (> 3). So bleibt der Anteil
  // auch bei kleinen Kernzahlen (Standard: 13 Kernparzellen) im Zielband.
  const rowParcels = parcelPlan.parcels.filter(p => p.utility === 'building' && p.morphology === 'coreRow')
  const rowProf = rowProfile(variant)
  const lowRiseQuota = Math.min(rowParcels.length, Math.round(rowParcels.length * rowProf.lowRiseShare))
  const lowRiseSet = new Set(lowRiseQuota > 0
    ? rowParcels.map(p => ({ id: p.id, rank: deriveSeed(seed, 'buildings:row-lowrise:' + p.id) }))
      .sort((a, b) => (a.rank - b.rank) || (a.id < b.id ? -1 : 1))
      .slice(0, lowRiseQuota).map(x => x.id)
    : [])
  for (const parcel of parcelPlan.parcels) {
    const buildable = parcel.utility === 'building' || parcel.utility === 'facility'
    if (parcel.utility === 'facility') counts.facilityParcels++
    if (!buildable) { counts.unbuiltParcels++; continue }
    counts.buildableParcels++
    const rng = mkRng(deriveSeed(seed, 'buildings:' + parcel.id))
    const forced = forcedOverrides.get(parcel.id) || (parcel.morphology === 'coreRow' ? { rowLowRise: lowRiseSet.has(parcel.id) } : null)
    const result = placeOne(parcel, rng, null, forced)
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
    const layoutKey = b.layout || b.shape
    byLayout[layoutKey] = (byLayout[layoutKey] || 0) + 1
    if (!['rect', 'lShape', 'tShape', 'uShape', 'courtyard', 'campus'].includes(layoutKey)) counts.complexBuildings++
    if (b.parts && b.parts.length > 1) counts.multiPartBuildings++
    if (b.frame && b.frame.axisKind && b.frame.axisKind !== 'frontage') counts.rotatedBuildings++
    if (b.serviceBand) counts.withServiceBand++
    if (b.loadingZoneException) counts.loadingZoneExceptions++
    if (b.loadingZoneMissing) counts.loadingZoneMissing++
    if (b.yardParts && b.yardParts.some(y => y.use === 'ladezone')) counts.withLoadingZone++
    if (((b.zone === 'industrial' || b.zone === 'logistics') && (b.type === 'industrialHall' || b.type === 'warehouse') ||
      (b.facility && ['logisticsHub', 'industryPark'].includes(b.facility.type))) && !b.serviceBand) counts.serviceBandFallback++
    if (b.shape !== 'rect') counts.nonRectangular++
    if (b.type === 'publicBuilding' && b.subtype && publicBuildings[b.subtype] !== undefined) publicBuildings[b.subtype]++
    if (!byZone[b.zone]) byZone[b.zone] = 0
    byZone[b.zone]++
    if (b.parking) { counts.withParking++; counts.parkingSpaces += b.parking.spaces }
    if (b.driveway) counts.withDriveway++
    if (b.courtyard) counts.withCourtyard++
    if (b.yard || (b.yardParts && b.yardParts.length)) counts.withYard++
    if (b.garage) counts.withGarage++
    if (b.terrace) counts.withTerrace++
    if (b.balconies && b.balconies.length) counts.withBalcony++
    if (b.row) counts.withRow++
    if (b.subtype) bySubtype[b.subtype] = (bySubtype[b.subtype] || 0) + 1
    if (b.roof.type === 'gabled') counts.gabledRoofs++
    else if (b.roof.type === 'hip') counts.hipRoofs++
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
    bySubtype,
    byCategory,
    byShape,
    byLayout,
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

export { TYPE_SPECS, SUBTYPE_SPECS, FACILITY_TYPES, FACILITY_AREA_CAPS, LAYOUT_DEFS }

