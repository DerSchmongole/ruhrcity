// CityGen 1.1: Organische Grundstuecks- und Bauflaechengenerierung.
//
// Additive Planungsschicht auf dem bestehenden Stadtmodell (Stadtgenerierung
// 1.0.0): Bloecke, Viertel, Strassen und Kreuzungen werden unveraendert
// uebernommen und NICHT neu erzeugt. Jeder bebaubare Block wird in organische
// Grundstuecke (Parzellen) geteilt; Grenzen folgen den Block- und
// Strassenkanten, jede Parzelle behaelt einen direkten Strassenanschluss.
// Grossstadt-Einrichtungen (Universitaet, Kliniken, Schulen, Kitas, Bahnhoefe,
// Einzelhandel, Verwaltung, Logistik/Industrie) werden vorab auf geeigneten
// Bloecken reserviert. Grundstuecksflaeche (Parzelle) und spaetere
// Gebaeudegrundflaeche (Baufenster/Envelope) sind strikt getrennt.
//
// Reine Datenlogik ohne Three.js/DOM/Spielbezug; deterministisch je Seed.
import { createRng } from '../core/rng.js'
import { deriveSeed } from '../city/city-parameters.js'
import {
  clamp,
  lerp,
  dist,
  polygonSignedArea,
  polygonArea,
  polygonCentroid,
  polygonBoundingBox,
  pointInPolygon,
  distancePointToSegment,
} from '../city/geometry.js'

export const PARCEL_PLAN_VERSION = 'parcel-plan-1.1'
export const PARCEL_PLAN_ID = 'ruhrcity-parcels-1.1'

// Farben und Beschriftungen der Flaechenarten (Grundstueckskategorien).
export const PARCEL_KINDS = Object.freeze({
  downtown: Object.freeze({ label: 'Innenstadtgrundstück', area: 'Dichte Innenstadt', color: '#f472b6' }),
  commercial: Object.freeze({ label: 'Gewerbegrundstück', area: 'Gewerbe- und Mischgebiet', color: '#60a5fa' }),
  residential: Object.freeze({ label: 'Wohngrundstück', area: 'Wohnviertel', color: '#4ade80' }),
  singleFamily: Object.freeze({ label: 'Einfamilienhausgrundstück', area: 'Einfamilienhausgebiet', color: '#bef264' }),
  industrial: Object.freeze({ label: 'Industriegrundstück', area: 'Gewerbe- und Industriegebiet', color: '#fb923c' }),
  logistics: Object.freeze({ label: 'Hafen- und Logistikgrundstück', area: 'Hafen- und Logistikbereich', color: '#f59e0b' }),
  park: Object.freeze({ label: 'Parkgrundstück', area: 'Parkanlage', color: '#22c55e' }),
  green: Object.freeze({ label: 'Grünfläche', area: 'Grünfläche', color: '#86efac' }),
  square: Object.freeze({ label: 'Stadtplatz', area: 'Öffentlicher Platz', color: '#fde68a' }),
  infrastructure: Object.freeze({ label: 'Infrastrukturgrundstück', area: 'Technische Infrastruktur', color: '#94a3b8' }),
  civic: Object.freeze({ label: 'Gemeinbedarfsgrundstück', area: 'Öffentliche und institutionelle Fläche', color: '#a78bfa' }),
  retail: Object.freeze({ label: 'Einzelhandelsgrundstück', area: 'Großer Einzelhandel', color: '#e879f9' }),
  transport: Object.freeze({ label: 'Verkehrsgrundstück', area: 'Bahnhof und Verkehrsknoten', color: '#22d3ee' }),
})

export const PARCEL_KIND_ORDER = Object.freeze(Object.keys(PARCEL_KINDS))

// Grossstadt-Einrichtungen: Beschriftung und Flaechenart der reservierten
// Grundstuecke. Die Auswahl erfolgt ueber Eignungskriterien (Lage, Groesse,
// Strassenanschluss, Viertelbezug), nicht zufaellig.
export const FACILITY_TYPES = Object.freeze({
  university: Object.freeze({ label: 'Universität', kind: 'civic', coverage: 0.45, storeys: 4 }),
  hospital: Object.freeze({ label: 'Krankenhaus', kind: 'civic', coverage: 0.5, storeys: 5 }),
  school: Object.freeze({ label: 'Schule', kind: 'civic', coverage: 0.45, storeys: 3 }),
  kindergarten: Object.freeze({ label: 'Kindergarten', kind: 'civic', coverage: 0.4, storeys: 1 }),
  station: Object.freeze({ label: 'Bahnhof', kind: 'transport', coverage: 0.6, storeys: 3 }),
  supermarket: Object.freeze({ label: 'Supermarkt', kind: 'retail', coverage: 0.55, storeys: 1 }),
  mall: Object.freeze({ label: 'Einkaufszentrum', kind: 'retail', coverage: 0.6, storeys: 2 }),
  administration: Object.freeze({ label: 'Verwaltung', kind: 'civic', coverage: 0.55, storeys: 5 }),
  logisticsHub: Object.freeze({ label: 'Logistikzentrum', kind: 'logistics', coverage: 0.55, storeys: 1 }),
  industryPark: Object.freeze({ label: 'Industriepark', kind: 'industrial', coverage: 0.55, storeys: 1 }),
})

export const FACILITY_TYPE_ORDER = Object.freeze(Object.keys(FACILITY_TYPES))

// Zonenprofile der regulaeren Grundstuecksaufteilung. Groessen in m², Fronten
// in m. Die Aufteilung ist organisch: Schnittlinien folgen der Blockausrichtung
// mit variabler Neigung und variablen Teilungsverhaeltnissen, sodass
// unregelmaessige Vierecke, Fuenfecke und Sechsecke entstehen.
export const PARCEL_ZONES = Object.freeze({
  downtownCore: Object.freeze({ kind: 'downtown', minArea: 110, maxArea: 560, splitMin: 120, minFrontage: 7, ratioMin: 0.34, ratioMax: 0.66, coverage: 0.85, storeys: [5, 8], jitterRad: 0.14, compactMin: 0.26 }),
  commercial: Object.freeze({ kind: 'commercial', minArea: 180, maxArea: 950, splitMin: 190, minFrontage: 9, ratioMin: 0.3, ratioMax: 0.7, coverage: 0.72, storeys: [3, 5], jitterRad: 0.17, compactMin: 0.24 }),
  residential: Object.freeze({ kind: 'residential', minArea: 240, maxArea: 1250, splitMin: 250, minFrontage: 10, ratioMin: 0.3, ratioMax: 0.7, coverage: 0.5, storeys: [3, 4], jitterRad: 0.19, compactMin: 0.22 }),
  singleFamily: Object.freeze({ kind: 'singleFamily', minArea: 300, maxArea: 1000, splitMin: 310, minFrontage: 12, ratioMin: 0.32, ratioMax: 0.68, coverage: 0.33, storeys: [2, 2], jitterRad: 0.21, compactMin: 0.22 }),
  industrial: Object.freeze({ kind: 'industrial', minArea: 1100, maxArea: 5200, splitMin: 850, minFrontage: 18, ratioMin: 0.28, ratioMax: 0.72, coverage: 0.55, storeys: [1, 2], jitterRad: 0.12, compactMin: 0.2 }),
  logistics: Object.freeze({ kind: 'logistics', minArea: 2000, maxArea: 9000, splitMin: 1500, minFrontage: 24, ratioMin: 0.28, ratioMax: 0.72, coverage: 0.6, storeys: [1, 1], jitterRad: 0.1, compactMin: 0.18 }),
})

export const PARCEL_SETTINGS = Object.freeze({
  streetGap: 0.2,          // m Abstand der Grundstuecksgrenze zum Gehwegrand
  intersectionGap: 0.6,    // m Abstand zum Kreuzungsradius
  envelopeSetback: 1.5,    // m Baufenster-Einzug innerhalb der Parzelle
  frontageMinEdge: 2.0,    // m minimale Frontlaenge einer Strassenkante
  minCoreArea: 45,         // m² kleinste nutzbare Blockkernflaeche
  defaultSidewalk: 1.8,
  defaultRoadWidth: 7.0,
  curbLength: 6.0,         // m Standardbreite einer Zufahrt
  miterLimit: 4.0,         // max. Miter-Laenge an spitzen Ecken (Vielfaches des Abstands)
  residualMinEnvelope: 100, // m² Mindest-Baufenster je Parzelle (bzw. 30 % der Zonen-Mindestflaeche)
})

// ---------------------------------------------------------------------------
// Geometrie-Helfer (ebene Polygone in x/z, CCW = positive Flaeche)
// ---------------------------------------------------------------------------
function mkRng(seed) {
  const r = createRng(seed)
  return () => r.next()
}

function ensureCCW(points) {
  const pts = points.map(p => ({ x: p.x, z: p.z }))
  return polygonSignedArea(pts) < 0 ? pts.reverse() : pts
}

// Entfernt doppelte und kollineare Punkte, liefert null bei < 3 Punkten.
function cleanPolygon(points, eps = 0.06) {
  let pts = points.map(p => ({ x: p.x, z: p.z }))
  let changed = true
  let guard = 0
  while (changed && guard++ < 8) {
    changed = false
    const out = []
    for (const p of pts) {
      if (!out.length || dist(out[out.length - 1], p) > eps) out.push(p)
      else changed = true
    }
    if (out.length > 1 && dist(out[0], out[out.length - 1]) <= eps) {
      out.pop()
      changed = true
    }
    const m = out.length
    if (m < 3) return null
    const kept = []
    for (let i = 0; i < m; i++) {
      const a = out[(i - 1 + m) % m]
      const b = out[i]
      const c = out[(i + 1) % m]
      const cross = (b.x - a.x) * (c.z - b.z) - (b.z - a.z) * (c.x - b.x)
      const dot = (b.x - a.x) * (c.x - b.x) + (b.z - a.z) * (c.z - b.z)
      const base = dist(a, c)
      if (dot >= 0 && Math.abs(cross) / Math.max(1e-6, base) < 0.03) {
        changed = true
        continue
      }
      kept.push(b)
    }
    pts = kept
  }
  if (pts.length < 3) return null
  return ensureCCW(pts)
}

// Haelt die Halbebene dot(p - origin, normal) >= 0 (Sutherland-Hodgman).
function clipHalfPlane(points, origin, normal) {
  const n = points.length
  if (n < 3) return null
  const eps = 1e-7
  const ds = new Array(n)
  for (let i = 0; i < n; i++) ds[i] = (points[i].x - origin.x) * normal.x + (points[i].z - origin.z) * normal.z
  const out = []
  const push = p => {
    if (!out.length || dist(out[out.length - 1], p) > 1e-6) out.push(p)
  }
  for (let i = 0; i < n; i++) {
    const a = points[i]
    const b = points[(i + 1) % n]
    const da = ds[i]
    const db = ds[(i + 1) % n]
    if (da >= -eps) push(a)
    if ((da > eps && db < -eps) || (da < -eps && db > eps)) {
      const t = da / (da - db)
      push({ x: a.x + (b.x - a.x) * t, z: a.z + (b.z - a.z) * t })
    }
  }
  if (out.length > 1 && dist(out[0], out[out.length - 1]) <= 1e-6) out.pop()
  if (out.length < 3) return null
  return out
}

// Echter Schnittpunkt zweier Segmente (ohne Endpunkte) oder null.
function segmentHit(a, b, c, d) {
  const rx = b.x - a.x
  const rz = b.z - a.z
  const sx = d.x - c.x
  const sz = d.z - c.z
  const den = rx * sz - rz * sx
  if (Math.abs(den) < 1e-9) return null
  const t = ((c.x - a.x) * sz - (c.z - a.z) * sx) / den
  const u = ((c.x - a.x) * rz - (c.z - a.z) * rx) / den
  if (t <= 1e-6 || t >= 1 - 1e-6 || u <= 1e-6 || u >= 1 - 1e-6) return null
  return { x: a.x + rx * t, z: a.z + rz * t }
}

// Prueft, ob ein Polygon einfach (ueberschneidungsfrei) ist.
function isSimplePolygon(points) {
  const n = points.length
  if (n < 3) return false
  for (let i = 0; i < n; i++) {
    const a = points[i]
    const b = points[(i + 1) % n]
    if (dist(a, b) < 1e-4) return false
    for (let j = i + 2; j < n; j++) {
      if (i === 0 && j === n - 1) continue
      const c = points[j]
      const d = points[(j + 1) % n]
      if (segmentHit(a, b, c, d)) return false
    }
  }
  return true
}

function polygonCompactness(area, points) {
  let per = 0
  for (let i = 0; i < points.length; i++) per += dist(points[i], points[(i + 1) % points.length])
  return per > 1e-9 ? (4 * Math.PI * area) / (per * per) : 0
}

// Teilt ein Polygon entlang einer Geraden (Richtung dir durch p0) in zwei
// Teile. Liefert null, wenn die Gerade den Rand nicht in genau zwei Punkten
// trifft (konkave Mehrfachtreffer) oder ein Teil entartet.
function splitPolygonByLine(points, p0, dir) {
  const nx = -dir.z
  const nz = dir.x
  const plus = clipHalfPlane(points, p0, { x: nx, z: nz })
  if (!plus) return null
  const minus = clipHalfPlane(points, p0, { x: -nx, z: -nz })
  if (!minus) return null
  const aPlus = cleanPolygon(plus)
  const aMinus = cleanPolygon(minus)
  if (!aPlus || !aMinus) return null
  if (!isSimplePolygon(aPlus) || !isSimplePolygon(aMinus)) return null
  const areaIn = polygonArea(points)
  const areaPlus = polygonArea(aPlus)
  const areaMinus = polygonArea(aMinus)
  if (areaPlus < 1 || areaMinus < 1) return null
  // Flaechentreue: beide Teile zusammen muessen das Ausgangspolygon ergeben.
  if (Math.abs(areaPlus + areaMinus - areaIn) > Math.max(0.5, areaIn * 0.01)) return null
  return { plus: aPlus, minus: aMinus }
}

// Rahmen eines Polygons: laengengewichtete Hauptrichtung (mod 90 Grad) aus
// den Blockkanten. Schnittlinien werden an dieser Ausrichtung gespiegelt.
function principalFrame(polygon) {
  let sx = 0
  let sz = 0
  for (let i = 0; i < polygon.length; i++) {
    const a = polygon[i]
    const b = polygon[(i + 1) % polygon.length]
    const dx = b.x - a.x
    const dz = b.z - a.z
    const len = Math.hypot(dx, dz)
    if (len < 1e-6) continue
    const ang = Math.atan2(dz, dx)
    sx += Math.cos(4 * ang) * len
    sz += Math.sin(4 * ang) * len
  }
  let theta = 0
  if (Math.hypot(sx, sz) > 1e-6) theta = Math.atan2(sz, sx) / 4
  return {
    theta,
    u: { x: Math.cos(theta), z: Math.sin(theta) },
    v: { x: -Math.sin(theta), z: Math.cos(theta) },
  }
}

function extentAlong(points, origin, unit) {
  let lo = Infinity
  let hi = -Infinity
  for (const p of points) {
    const t = (p.x - origin.x) * unit.x + (p.z - origin.z) * unit.z
    if (t < lo) lo = t
    if (t > hi) hi = t
  }
  return { lo, hi, span: hi - lo }
}

// ---------------------------------------------------------------------------
// Strassenbezug: Abstand, Front und Zufahrt je Block
// ---------------------------------------------------------------------------
function buildBlockInfo(city, block, ctx) {
  const roads = block.edgeRoadIds.map(id => ctx.roadsById.get(id) || null)
  const styles = block.edgeRoadIds.map(id => (ctx.styleByRoadId && ctx.styleByRoadId[id]) || null)
  const clearances = []
  const edges = []
  for (let i = 0; i < block.edges.length; i++) {
    const e = block.edges[i]
    const road = roads[i]
    const style = styles[i]
    const width = road && Number.isFinite(road.width) ? road.width : PARCEL_SETTINGS.defaultRoadWidth
    const sidewalk = style && Number.isFinite(style.sidewalkWidth) ? style.sidewalkWidth : PARCEL_SETTINGS.defaultSidewalk
    const dx = e.b.x - e.a.x
    const dz = e.b.z - e.a.z
    const len = Math.hypot(dx, dz)
    if (len < 1e-6) continue
    edges.push({
      index: i,
      a: e.a,
      b: e.b,
      len,
      ux: dx / len,
      uz: dz / len,
      nx: -dz / len,          // Einwaertsnormale (CCW-Polygon)
      nz: dx / len,
      roadId: e.roadId,
      road: road || null,
      hierarchy: road ? road.hierarchy || road.type || 'local' : 'local',
      speedLimit: road && Number.isFinite(road.speedLimit) ? road.speedLimit : 30,
      width,
      sidewalk,
      clearance: width / 2 + sidewalk + PARCEL_SETTINGS.streetGap,
    })
    clearances.push(width / 2 + sidewalk + PARCEL_SETTINGS.streetGap)
  }
  // Kreuzungen im Umfeld des Blocks (Kreis kann den Block beruehren).
  const nearIntersections = []
  const reach = (block.radius || 0) + 14
  for (const ix of ctx.intersections) {
    if (!Number.isFinite(ix.radius)) continue
    if (Math.hypot(ix.x - block.centroid.x, ix.z - block.centroid.z) <= reach + ix.radius) nearIntersections.push(ix)
  }
  // Alle Strassen im Umfeld des Blocks (auch solche, die nur an einer
  // Blockecke enden und deren Fahrbahn in den Block hineinreicht).
  const nearRoads = []
  const roadReach = (block.radius || 0) + 18
  for (const r of ctx.roads) {
    if (!r || !Number.isFinite(r.width)) continue
    const d = distancePointToSegment(block.centroid, r.start, r.end).distance
    if (d <= roadReach + r.width / 2) nearRoads.push(r)
  }
  const sidewalkOf = r => {
    const st = ctx.styleByRoadId && ctx.styleByRoadId[r.id]
    return st && Number.isFinite(st.sidewalkWidth) ? st.sidewalkWidth : PARCEL_SETTINGS.defaultSidewalk
  }
  // Eckenkreise: an jeder Blockecke kann eine breitere Strasse enden; die
  // Ecke muss daher mindestens bis zu deren Gehwegrand freigehalten werden.
  const circles = nearIntersections.map(ix => ({ x: ix.x, z: ix.z, r: ix.radius + PARCEL_SETTINGS.intersectionGap, ix: true }))
  const corners = []
  for (const e of edges) {
    for (const v of [e.a, e.b]) {
      if (!corners.some(c => Math.hypot(c.x - v.x, c.z - v.z) < 0.5)) corners.push({ x: v.x, z: v.z })
    }
  }
  for (const v of corners) {
    let rmax = 0
    for (const r of nearRoads) {
      if (Math.hypot(r.start.x - v.x, r.start.z - v.z) <= 0.6 || Math.hypot(r.end.x - v.x, r.end.z - v.z) <= 0.6) {
        rmax = Math.max(rmax, r.width / 2 + sidewalkOf(r) + PARCEL_SETTINGS.streetGap)
      }
    }
    if (rmax > 0) circles.push({ x: v.x, z: v.z, r: rmax + PARCEL_SETTINGS.intersectionGap, ix: false })
  }
  // Strassenqualitaet fuer die Einrichtungsauswahl.
  let roadQuality = 0
  let bestRoad = null
  for (const e of edges) {
    const rank = e.hierarchy === 'main' ? 4 : e.hierarchy === 'collector' ? 2 : e.hierarchy === 'local' ? 0.6 : 0.2
    const q = rank * 10 + Math.min(80, e.speedLimit) / 10 + e.width / 5
    if (q > roadQuality) {
      roadQuality = q
      bestRoad = e
    }
  }
  const hasMain = edges.some(e => e.hierarchy === 'main')
  const hasCollector = edges.some(e => e.hierarchy === 'collector')
  let nearRoundabout = false
  for (const ra of ctx.roundabouts) {
    for (const v of block.polygon) {
      if (Math.hypot(ra.x - v.x, ra.z - v.z) <= ra.radius + 14) { nearRoundabout = true; break }
    }
    if (nearRoundabout) break
  }
  return { edges, clearances, nearIntersections, nearRoads, circles, roadQuality, bestRoad, hasMain, hasCollector, nearRoundabout }
}

// Innen-Offset eines CCW-Polygons mit kantenspezifischem Abstand: konvexe
// Ecken als Miter (mit Miter-Limit), konkave Ecken und zu spitze Ecken als
// Bevel. Selbstueberschneidungen (bei konkaven Bloecken) werden durch
// Schleifenentfernung bereinigt.
function buildOffsetPolygon(polygon, clearances, miterLimit = PARCEL_SETTINGS.miterLimit) {
  const n = polygon.length
  if (n < 3) return null
  const edges = []
  for (let i = 0; i < n; i++) {
    const a = polygon[i]
    const b = polygon[(i + 1) % n]
    const dx = b.x - a.x
    const dz = b.z - a.z
    const len = Math.hypot(dx, dz)
    if (len < 1e-6) return null
    const ux = dx / len
    const uz = dz / len
    edges.push({ a, b, ux, uz, nx: -uz, nz: ux, c: clearances[i], len })
  }
  const raw = []
  const push = p => {
    if (!raw.length || dist(raw[raw.length - 1], p) > 1e-5) raw.push(p)
  }
  for (let i = 0; i < n; i++) {
    const prev = edges[(i - 1 + n) % n]
    const cur = edges[i]
    const v = cur.a
    const aEnd = { x: v.x + prev.nx * prev.c, z: v.z + prev.nz * prev.c }
    const bStart = { x: v.x + cur.nx * cur.c, z: v.z + cur.nz * cur.c }
    const cross = prev.ux * cur.uz - prev.uz * cur.ux
    let mitered = false
    if (Math.abs(cross) > 1e-6) {
      const den = prev.ux * cur.uz - prev.uz * cur.ux
      const t = ((bStart.x - aEnd.x) * cur.uz - (bStart.z - aEnd.z) * cur.ux) / den
      const ip = { x: aEnd.x + prev.ux * t, z: aEnd.z + prev.uz * t }
      const miter = dist(ip, v)
      // Miter auch an konkaven Ecken: der Schnittpunkt der beiden versetzten
      // Geraden ist dort die korrekte, abstandstreue Eckloesung. Bevel nur bei
      // fast parallelen Kanten bzw. ueberlangem Miter.
      if (miter <= miterLimit * Math.max(prev.c, cur.c) + 0.5) {
        push(ip)
        mitered = true
      }
    }
    if (!mitered) {
      push(aEnd)
      push(bStart)
    }
  }
  if (raw.length < 3) return null
  // Schleifenbereinigung: echte Kantenkreuzungen erzeugen kleine Schleifen;
  // es wird jeweils die kleinste Schleife entfernt.
  let poly = raw
  for (let pass = 0; pass < 48; pass++) {
    if (!poly || poly.length < 3) return null
    const m = poly.length
    let best = null
    for (let i = 0; i < m; i++) {
      const a = poly[i]
      const b = poly[(i + 1) % m]
      for (let j = i + 2; j < m; j++) {
        if (i === 0 && j === m - 1) continue
        const hit = segmentHit(a, b, poly[j], poly[(j + 1) % m])
        if (!hit) continue
        // Schleife i+1..j (geschlossen ueber hit)
        const loop = [hit, ...poly.slice(i + 1, j + 1)]
        const loopArea = loop.length >= 3 ? Math.abs(polygonSignedArea(loop)) : 0
        if (!best || loopArea < best.loopArea) best = { i, j, hit, loopArea }
      }
    }
    if (!best) break
    const { i, j, hit } = best
    const candA = [...poly.slice(0, i + 1), hit, ...poly.slice(j + 1)]
    const candB = [hit, ...poly.slice(i + 1, j + 1)]
    const aA = candA.length >= 3 ? polygonSignedArea(candA) : -Infinity
    const aB = candB.length >= 3 ? polygonSignedArea(candB) : -Infinity
    // Bevorzugt die grosse Flaeche behalten (kleine Schleife entfernen).
    poly = aA >= aB ? candA : candB
  }
  poly = cleanPolygon(poly)
  if (!poly) return null
  return isSimplePolygon(poly) ? poly : null
}

function edgeHitsCircle(ix, r, a, b) {
  // Liegt ein Teil der Strecke a-b naeher als r am Punkt ix?
  const d = distancePointToSegment(ix, a, b)
  return d.distance <= r
}

// Dichte Randabtastung eines Polygons (Ecken + Punkte alle ~step Meter).
function boundarySamples(polygon, step = 1.4) {
  const out = []
  for (let i = 0; i < polygon.length; i++) {
    const a = polygon[i]
    const b = polygon[(i + 1) % polygon.length]
    const len = dist(a, b)
    const n = Math.max(1, Math.ceil(len / step))
    for (let k = 0; k < n; k++) out.push({ x: a.x + (b.x - a.x) * (k / n), z: a.z + (b.z - a.z) * (k / n) })
  }
  return out
}

// Validierung des Blockkerns gegen das Original: einfach, innerhalb des
// Blocks, Mindestabstand zu allen Strassenkanten und ausserhalb aller
// Kreuzungsradien (dicht abgetastet, nicht nur Ecken).
function validateCore(core, block, info, opts = {}) {
  if (!core || !isSimplePolygon(core)) return false
  const area = polygonArea(core)
  if (area < (opts.minCoreArea ?? PARCEL_SETTINGS.minCoreArea)) return false
  const diag = opts.diag || null
  const samples = boundarySamples(core)
  samples.push(polygonCentroid(core))
  for (const s of samples) {
    if (!pointInPolygon(s, block.polygon)) {
      if (diag) diag.push('outside')
      return false
    }
    for (const e of info.edges) {
      const hit = distancePointToSegment(s, e.a, e.b)
      if (hit.t > 0.02 && hit.t < 0.98) {
        // Innerhalb der Kantenspanne: voller Gehwegabstand (Toleranz 0.35 m).
        if (hit.distance < e.clearance - 0.35) {
          if (diag) diag.push('edge ' + e.index + ' ' + hit.distance.toFixed(2) + '/' + e.clearance.toFixed(2) + ' t' + hit.t.toFixed(2))
          return false
        }
      } else if (hit.distance < e.width / 2 + 0.25) {
        // Im Eckschnittbereich: mindestens ausserhalb der Fahrbahn.
        if (diag) diag.push('corner ' + e.index + ' ' + hit.distance.toFixed(2) + '/' + (e.width / 2).toFixed(2))
        return false
      }
    }
    // Keine Strassenfahrbahn im Umfeld (auch nicht von Strassen, die nur an
    // einer Ecke enden oder seitlich vorbeifuehren).
    for (const r of info.nearRoads) {
      const hit = distancePointToSegment(s, r.start, r.end)
      if (hit.distance < r.width / 2 + 0.2) {
        if (diag) diag.push('road ' + r.id + ' ' + hit.distance.toFixed(2) + '/' + (r.width / 2).toFixed(2) + ' t' + hit.t.toFixed(2))
        return false
      }
    }
    for (const c of info.circles) {
      const rr = c.r - 0.45
      const d = Math.hypot(s.x - c.x, s.z - c.z)
      if (rr > 0 && d < rr) {
        if (diag) diag.push((c.ix ? 'ix ' : 'corner ') + 'd' + d.toFixed(2) + '/r' + rr.toFixed(2) + ' s@' + s.x.toFixed(0) + ',' + s.z.toFixed(0))
        return false
      }
    }
  }
  return true
}

// Strassenkern eines Blocks: Blockpolygon eingezogen um Gehwegrand je Kante
// und zurueckgeschnitten an Kreuzigungsradien. Grundstuecke liegen vollstaendig
// in diesem Kern und ueberlappen daher weder Strassen noch Kreuzungen.
function trimBlockCore(block, info, ctx, opts = {}) {
  const gap = opts.streetGap ?? PARCEL_SETTINGS.streetGap
  const cGap = opts.intersectionGap ?? PARCEL_SETTINGS.intersectionGap
  const minArea = opts.minCoreArea ?? PARCEL_SETTINGS.minCoreArea
  const base = ensureCCW(block.polygon)
  const clearances = info.edges.map(e => e.clearance - PARCEL_SETTINGS.streetGap + gap)
  let poly = buildOffsetPolygon(base, clearances, opts.miterLimit ?? PARCEL_SETTINGS.miterLimit)
  if (!poly) return null
  // Kreuzungskreise lokal abschneiden: jeder Kernpunkt, der naeher als
  // Radius + Rand an einer Kreuzung liegt, wird durch eine Tangentialebene
  // an der Kreuzung zurueckgeschnitten (lokal, ohne ganze Blockfluegel zu
  // entfernen).
  for (let pass = 0; pass < 3; pass++) {
    let changed = false
    for (const c of info.circles) {
      const r = c.r + (c.ix ? 0 : (cGap - PARCEL_SETTINGS.intersectionGap))
      for (let iter = 0; iter < 16; iter++) {
        // Naechstgelegenen verletzenden Randpunkt (dicht abgetastet) suchen.
        let anchor = null
        let worstD = r - 1e-6
        for (const s of boundarySamples(poly, 1.0)) {
          const d = Math.hypot(s.x - c.x, s.z - c.z)
          if (d < worstD) { worstD = d; anchor = s }
        }
        if (!anchor) break
        let dx = anchor.x - c.x
        let dz = anchor.z - c.z
        const len = Math.hypot(dx, dz)
        if (len < 1e-6) break
        dx /= len
        dz /= len
        const cut = clipHalfPlane(poly, { x: c.x + dx * r, z: c.z + dz * r }, { x: dx, z: dz })
        const cleaned = cut ? cleanPolygon(cut) : null
        if (!cleaned) break
        poly = cleaned
        changed = true
      }
    }
    if (!changed) break
  }
  poly = cleanPolygon(poly)
  if (!poly) return null
  if (polygonArea(poly) < minArea) {
    if (opts.diag) opts.diag.push('core-too-small')
    return null
  }
  if (!validateCore(poly, block, info, { minCoreArea: minArea, diag: opts.diag })) {
    if (opts.diag) opts.diag.push('validate-failed')
    return null
  }
  return poly
}

// Frontanteile (Strassenseite) eines Polygons innerhalb eines Blockkerns.
// Eine Polygonseite zaehlt nur dann als Strassenfront, wenn sie parallel zur
// Blockkante auf deren Versatzlinie liegt. Der Anschlusspunkt wird exakt auf
// der Polygonseite (Mitte des ueberlappenden Frontabschnitts) bestimmt.
function frontageOf(polygon, info) {
  const items = []
  for (let i = 0; i < polygon.length; i++) {
    const p = polygon[i]
    const q = polygon[(i + 1) % polygon.length]
    const len = dist(p, q)
    if (len < 0.5) continue
    const ux = (q.x - p.x) / len
    const uz = (q.z - p.z) / len
    let best = null
    for (const e of info.edges) {
      // Parallelitaet zur Blockkante (Schnittkanten an Ecken sind keine Front).
      const cross = ux * e.uz - uz * e.ux
      if (Math.abs(cross) > 0.05) continue
      const dp = (p.x - e.a.x) * e.nx + (p.z - e.a.z) * e.nz
      const dq = (q.x - e.a.x) * e.nx + (q.z - e.a.z) * e.nz
      if (Math.abs(dp - e.clearance) > 0.22 || Math.abs(dq - e.clearance) > 0.22) continue
      const tp = ((p.x - e.a.x) * e.ux + (p.z - e.a.z) * e.uz) / e.len
      const tq = ((q.x - e.a.x) * e.ux + (q.z - e.a.z) * e.uz) / e.len
      if (Math.abs(tq - tp) < 1e-9) continue
      // Abschnitt der Polygonseite, der auf die Blockkante (t in [0,1]) faellt.
      const sa = (0 - tp) / (tq - tp)
      const sb = (1 - tp) / (tq - tp)
      const s0 = Math.max(0, Math.min(sa, sb))
      const s1 = Math.min(1, Math.max(sa, sb))
      if (s1 - s0 < 1e-6) continue
      const cover = (s1 - s0) * len
      if (cover < PARCEL_SETTINGS.frontageMinEdge) continue
      if (!best || cover > best.cover) {
        const sm = (s0 + s1) / 2
        const tm = tp + sm * (tq - tp)
        best = {
          edgeIndex: i,
          roadId: e.roadId,
          roadName: e.road ? e.road.name || '' : '',
          roadClass: e.hierarchy,
          roadWidth: e.width,
          speedLimit: e.speedLimit,
          cover,
          tm,
          anchor: { x: p.x + (q.x - p.x) * sm, z: p.z + (q.z - p.z) * sm },
          blockEdge: e,
        }
      }
    }
    if (best) items.push(best)
  }
  let length = 0
  for (const it of items) length += it.cover
  const roadIds = [...new Set(items.map(it => it.roadId).filter(Boolean))]
  return { length, items, roadIds }
}

// Zufahrt: Punkt auf der Grundstuecksgrenze (Gehwegrand) und am Fahrbahnrand
// (Curb). Waehlt die beste Front (Laenge + Strassenrang).
function buildAccess(frontage) {
  if (!frontage.items.length) return { type: 'none', x: 0, z: 0, curbX: 0, curbZ: 0, roadId: null, roadName: '', roadClass: null, curbLength: 0 }
  let best = null
  let bestScore = -Infinity
  for (const it of frontage.items) {
    const rank = it.roadClass === 'main' ? 6 : it.roadClass === 'collector' ? 3 : 0
    const score = Math.min(it.cover, 24) + rank + it.speedLimit / 40
    if (score > bestScore) {
      bestScore = score
      best = it
    }
  }
  const e = best.blockEdge
  const px = e.a.x + e.ux * e.len * best.tm
  const pz = e.a.z + e.uz * e.len * best.tm
  return {
    type: 'street',
    x: best.anchor.x,
    z: best.anchor.z,
    curbX: px + e.nx * (e.width / 2),
    curbZ: pz + e.nz * (e.width / 2),
    roadId: best.roadId,
    roadName: best.roadName,
    roadClass: best.roadClass,
    speedLimit: best.speedLimit,
    curbLength: Math.round(clamp(best.cover, 2.5, PARCEL_SETTINGS.curbLength) * 10) / 10,
  }
}

function insetPolygon(polygon, setback) {
  let poly = polygon
  for (let i = 0; i < polygon.length; i++) {
    const a = polygon[i]
    const b = polygon[(i + 1) % polygon.length]
    const dx = b.x - a.x
    const dz = b.z - a.z
    const len = Math.hypot(dx, dz)
    if (len < 1e-6) continue
    const nx = -dz / len
    const nz = dx / len
    poly = clipHalfPlane(poly, { x: a.x + nx * setback, z: a.z + nz * setback }, { x: nx, z: nz })
    if (!poly) return null
  }
  poly = cleanPolygon(poly)
  if (!poly || polygonArea(poly) < 4) return null
  return poly
}

// Baufenster (spaetere Gebaeudegrundflaeche): Einzug innerhalb der Parzelle.
function buildEnvelope(polygon, area) {
  let env = insetPolygon(polygon, PARCEL_SETTINGS.envelopeSetback)
  if (env && polygonArea(env) >= area * 0.12) return { polygon: env, area: polygonArea(env), setback: PARCEL_SETTINGS.envelopeSetback }
  env = insetPolygon(polygon, PARCEL_SETTINGS.envelopeSetback * 0.66)
  if (env && polygonArea(env) >= area * 0.1) return { polygon: env, area: polygonArea(env), setback: Math.round(PARCEL_SETTINGS.envelopeSetback * 0.66 * 100) / 100 }
  // Fallback fuer stark unregelmaessige Parzellen: zentrische Schrumpfung.
  const c = polygonCentroid(polygon)
  const shrunk = polygon.map(p => ({ x: c.x + (p.x - c.x) * 0.78, z: c.z + (p.z - c.z) * 0.78 }))
  const sa = polygonArea(shrunk)
  return { polygon: shrunk, area: sa, setback: 0, scaled: 0.78 }
}

// ---------------------------------------------------------------------------
// Einrichtungsplanung (Großstadt): gezielte Auswahl geeigneter Bloecke
// ---------------------------------------------------------------------------
function facilityNames(type, districtName, rank) {
  const dn = districtName || 'Stadt'
  switch (type) {
    case 'university': return 'Universität ' + dn
    case 'hospital': return (rank === 0 ? 'Klinikum ' : 'Krankenhaus ') + dn
    case 'school': return 'Schule ' + dn
    case 'kindergarten': return 'Kindergarten ' + dn
    case 'station': return rank === 0 ? 'Hauptbahnhof' : 'Bahnhof ' + dn
    case 'supermarket': return 'Supermarkt ' + dn
    case 'mall': return 'Einkaufszentrum ' + dn
    case 'administration': return rank === 0 ? 'Rathaus' : 'Bezirksverwaltung ' + dn
    case 'logisticsHub': return 'Logistikzentrum ' + dn + (rank > 0 ? ' ' + (rank + 1) : '')
    case 'industryPark': return 'Industriepark ' + dn
    default: return (FACILITY_TYPES[type] ? FACILITY_TYPES[type].label : type) + ' ' + dn
  }
}

function planFacilities(city, blocks, blockInfos, cores, ctx) {
  const rng = mkRng(deriveSeed(city.params.seed, 'parcels:facilities'))
  const center = city.layout.center
  const outerRadius = Math.max(1, city.layout.outerRadius || 1)
  const variant = city.variant || 'standard'
  const districts = city.districts || []
  const districtById = new Map(districts.map(d => [d.id, d]))
  const roundabout = new Set(ctx.roundabouts.map(r => r.nodeId).filter(Boolean))
  const candidates = []
  for (const block of blocks) {
    if (block.usage !== 'urban') continue
    const core = cores.get(block.id)
    if (!core) continue
    const d0 = districtById.get(block.districtId) || null
    if (!d0) continue
    const info = blockInfos.get(block.id)
    candidates.push({
      block,
      core,
      coreArea: polygonArea(core),
      info,
      district: d0,
      t: clamp(dist(block.centroid, center) / outerRadius, 0, 1.5),
      roundaboutNear: info.nearRoundabout || block.nodeIds.some(id => roundabout.has(id)),
    })
  }
  const used = new Set()
  const planned = []
  const reserve = (type, rank, cand, reason) => {
    used.add(cand.block.id)
    planned.push({
      type,
      rank,
      label: FACILITY_TYPES[type].label,
      name: facilityNames(type, cand.district.name, rank),
      blockId: cand.block.id,
      districtId: cand.district.id,
      districtType: cand.district.type,
      area: cand.coreArea,
      reason,
    })
  }
  const pick = (type, filter, scoreFn, reason, rank = 0) => {
    let best = null
    let bestScore = -Infinity
    for (const cand of candidates) {
      if (used.has(cand.block.id)) continue
      if (!filter(cand)) continue
      const s = scoreFn(cand) + rng() * 0.25
      if (s > bestScore) { bestScore = s; best = cand }
    }
    if (best) reserve(type, rank, best, reason)
    return best
  }
  // Sanfte Zielgroesse: bevorzugt Bloecke nahe der Wunschgroesse.
  const nearArea = (target, spread) => c => -Math.abs(c.coreArea - target) / spread
  const roadBonus = c => (c.info.hasMain ? 3.2 : 0) + (c.info.hasCollector ? 1.6 : 0)

  // 1. Universitaet: grosser Block in Zentrumsnaehe mit guter Anbindung.
  pick('university',
    c => c.coreArea >= 3600 && c.t >= 0.1 && c.t <= 0.7 && (c.district.type === 'downtown' || c.district.type === 'commercial' || c.district.type === 'residential'),
    c => c.coreArea / 1200 + roadBonus(c) - Math.abs(c.t - 0.32) * 9,
    'Großer Block nahe dem Zentrum mit guter Strassenanbindung')
    || pick('university',
      c => c.coreArea >= 2600 && c.t <= 0.85,
      c => c.coreArea / 1000 + roadBonus(c) - Math.abs(c.t - 0.35) * 7,
      'Groesster verfuegbarer Block in Zentrumsnaehe')

  // 2. Kliniken: verteilt in Wohn-/Mischvierteln, nicht im Kern, gute Anbindung.
  const hospitalTarget = variant === 'gardenCity' ? 1 : Math.max(1, Math.round(districts.length / 6))
  const hospitals = []
  for (let k = 0; k < hospitalTarget; k++) {
    const got = pick('hospital',
      c => c.coreArea >= 2400 && c.district.type !== 'industrial' && c.t >= 0.14 && c.t <= 0.9 &&
        hospitals.every(h => h.district.id !== c.district.id && dist(h.block.centroid, c.block.centroid) >= outerRadius * 0.28),
      c => c.coreArea / 1100 + roadBonus(c) - Math.abs(c.t - 0.48) * 5,
      'Erreichbarer Block ausserhalb des dichtesten Kerns mit guter Strassenanbindung')
    if (got) hospitals.push(got)
    else break
  }

  // 3. Schulen und Kindergaerten: je Wohnviertel eine Schule und ein Kindergarten,
  //    zusaetzlich eine Schule je Geschaeftsviertel (Berufs-/Weiterfuehrende Schule).
  const residentialDistricts = districts.filter(d => d.type === 'residential')
  const commercialDistricts = districts.filter(d => d.type === 'commercial')
  const inDistrict = (d, minArea) => c => c.district.id === d.id && c.coreArea >= minArea
  const districtCenterScore = c => -dist(c.block.centroid, c.district.centroid) / 45 + c.coreArea / 2500 + roadBonus(c) * 0.5
  for (const d of residentialDistricts) {
    pick('school', inDistrict(d, 1700), c => districtCenterScore(c) + nearArea(3400, 1800)(c) * 2, 'Schule im Wohnviertel, zentral im Viertel gelegen') ||
      pick('school', inDistrict(d, 1100), c => districtCenterScore(c) + nearArea(2600, 1300)(c) * 2, 'Schule im Wohnviertel (kleineres, zentrales Grundstueck)')
    pick('kindergarten', inDistrict(d, 800), c => -dist(c.block.centroid, c.district.centroid) / 30 + nearArea(1500, 700)(c) * 4, 'Kindergarten im Wohnviertel, nahe der Viertelmitte') ||
      pick('kindergarten', inDistrict(d, 520), c => -dist(c.block.centroid, c.district.centroid) / 30 + nearArea(1100, 550)(c) * 4, 'Kindergarten im Wohnviertel (kleineres Grundstueck nahe der Viertelmitte)')
  }
  for (const d of commercialDistricts) {
    pick('school', inDistrict(d, 1600), c => districtCenterScore(c) + nearArea(3200, 1600)(c) * 2, 'Schule im Geschaeftsviertel fuer Berufs- und Weiterbildung') ||
      pick('school', inDistrict(d, 1000), c => districtCenterScore(c) + nearArea(2400, 1200)(c) * 2, 'Schule im Geschaeftsviertel (kleineres, zentrales Grundstueck)')
  }

  // 4. Bahnhoefe: Hauptbahnhof zentrumsnah an Hauptstrasse/Knoten, dazu ein
  //    Bezirksbahnhof in einem anderen Viertel.
  const stationCandidates = []
  const firstStation = pick('station',
    c => c.coreArea >= 2200 && (c.info.hasMain || c.roundaboutNear) && c.t <= 0.6 && c.district.type !== 'industrial',
    c => roadBonus(c) + (c.roundaboutNear ? 3.5 : 0) + c.coreArea / 1500 - c.t * 5,
    'Zentrumsnaher Block an Hauptstrasse oder Verkehrsknoten')
  if (firstStation) stationCandidates.push(firstStation)
  const districtStationFilter = allowIndustrial => c => c.coreArea >= 1800 && c.coreArea <= 12000 &&
    (c.info.hasMain || c.info.hasCollector || c.roundaboutNear) && c.t >= 0.2 && c.t <= 0.95 &&
    (allowIndustrial || c.district.type !== 'industrial') &&
    stationCandidates.every(s => s.district.id !== c.district.id && dist(s.block.centroid, c.block.centroid) >= outerRadius * 0.3)
  const districtStationScore = c => roadBonus(c) + (c.roundaboutNear ? 2.5 : 0) + nearArea(3600, 2000)(c) * 2 - Math.abs(c.t - 0.55) * 3
  pick('station', districtStationFilter(false), districtStationScore, 'Bezirksbahnhof an Haupt- oder Sammelstrasse ausserhalb des Kerns', 1) ||
    pick('station', districtStationFilter(true), districtStationScore, 'Bezirksbahnhof an Haupt- oder Sammelstrasse ausserhalb des Kerns', 1)

  // 5. Supermaerkte: je Wohn- und Geschaeftsviertel einer an gut erreichbarer Strasse.
  for (const d of [...residentialDistricts, ...commercialDistricts]) {
    pick('supermarket',
      c => c.district.id === d.id && c.coreArea >= 1000,
      c => roadBonus(c) * 1.5 + nearArea(2400, 1200)(c) * 2.5 - dist(c.block.centroid, c.district.centroid) / 70,
      'Grundstueck an gut erreichbarer Strasse zur Versorgung des Viertels') ||
      pick('supermarket',
        c => c.district.id === d.id && c.coreArea >= 600,
        c => roadBonus(c) * 1.5 + nearArea(1500, 800)(c) * 2.5 - dist(c.block.centroid, c.district.centroid) / 70,
        'Kleineres Grundstueck an gut erreichbarer Strasse zur Versorgung des Viertels')
  }

  // 6. Einkaufszentrum: grosser Block in einem Geschaeftsviertel mit guter Anbindung.
  if (commercialDistricts.length) {
    pick('mall',
      c => c.district.type === 'commercial' && c.coreArea >= 3600,
      c => c.coreArea / 1400 + roadBonus(c) + (c.roundaboutNear ? 2 : 0),
      'Grosser Block im Geschaeftsviertel mit guter Strassenanbindung')
      || pick('mall',
        c => c.district.type === 'commercial' && c.coreArea >= 2200,
        c => c.coreArea / 1000 + roadBonus(c),
        'Grosser Block im Geschaeftsviertel')
  }

  // 7. Verwaltung: Rathaus nahe der Stadtmitte, Bezirksverwaltung in einem anderen Viertel.
  const plaza = (city.openSpaces || []).find(o => o.kind === 'centralPlaza')
  let plazaBlock = null
  if (plaza) {
    for (const b of blocks) {
      if (plazaBlock && dist(b.centroid, city.layout.center) >= dist(plazaBlock.centroid, city.layout.center)) continue
      if (b.id === plaza.blockId) continue
      plazaBlock = b
    }
  }
  const townHall = pick('administration',
    c => c.coreArea >= 2000 && (c.district.type === 'downtown' || c.district.type === 'commercial') && c.t <= 0.75,
    c => roadBonus(c) + c.coreArea / 1500 + (plazaBlock ? -dist(c.block.centroid, plazaBlock.centroid) / 70 : -c.t * 4),
    'Zentraler Block in der Innenstadt nahe dem Stadtzentrum')
  if (townHall) {
    pick('administration',
      c => c.coreArea >= 1500 && c.t >= 0.15 && c.t <= 0.95 && c.district.id !== townHall.district.id &&
        (c.district.type === 'residential' || c.district.type === 'commercial' || c.district.type === 'downtown'),
      c => -dist(c.block.centroid, c.district.centroid) / 50 + roadBonus(c) + nearArea(2400, 1200)(c) * 2,
      'Bezirksverwaltung zentral im jeweiligen Viertel', 1)
  }

  // 8. Logistik und Industrie: grosse Bloecke in Industrievierteln, Logistik
  //    bevorzugt am Stadtrand/an Hauptstrassen.
  const industrialDistricts = districts.filter(d => d.type === 'industrial')
  const logisticsTarget = Math.max(1, Math.min(3, industrialDistricts.length + (variant === 'industryHub' ? 1 : 0)))
  for (let k = 0; k < logisticsTarget; k++) {
    pick('logisticsHub',
      c => c.district.type === 'industrial' && c.coreArea >= 4200 && (k > 0 || c.info.hasMain || c.t >= 0.35),
      c => c.coreArea / 1500 + roadBonus(c) + c.t * 2.5,
      'Grosser Industrieblock mit Hauptstrassen- oder Stadtrandlage', k)
  }
  pick('industryPark',
    c => c.district.type === 'industrial' && c.coreArea >= 2800 && (c.info.hasMain || c.info.hasCollector),
    c => c.coreArea / 1200 + roadBonus(c),
    'Industrieblock mit guter Strassenanbindung')
    || pick('industryPark',
      c => c.district.type === 'industrial' && c.coreArea >= 1600,
      c => c.coreArea / 1000 + roadBonus(c),
      'Industrieblock mit guter Strassenanbindung')

  const byBlock = new Map(planned.map(f => [f.blockId, f]))
  return { planned, byBlock }
}

// ---------------------------------------------------------------------------
// Organische Blockaufteilung in Parzellen
// ---------------------------------------------------------------------------
function zoneOfUrbanBlock(block, ctx) {
  const type = block.districtType || 'residential'
  if (type === 'downtown') return 'downtownCore'
  if (type === 'commercial') return 'commercial'
  if (type === 'industrial') return ctx.logisticsBlocks.has(block.id) ? 'logistics' : 'industrial'
  if (type === 'residential') return ctx.singleFamilyBlocks.has(block.id) ? 'singleFamily' : 'residential'
  return 'residential'
}

function minEnvelopeFor(zoneCfg) {
  return Math.max(PARCEL_SETTINGS.residualMinEnvelope, zoneCfg.minArea * 0.3)
}

// Regelkonforme Parzelle: Mindestflaeche, Kompaktheit und nutzbares Baufenster.
function leafAllowed(polygon, zoneCfg, minArea) {
  if (!polygon) return false
  const area = polygonArea(polygon)
  if (area < minArea) return false
  if (polygonCompactness(area, polygon) < zoneCfg.compactMin) return false
  return buildEnvelope(polygon, area).area >= minEnvelopeFor(zoneCfg) - 1e-6
}

// Ungeteilte Restparzelle: nur behalten, wenn sie eine Zufahrt, eine brauchbare
// Front und ein nutzbares Baufenster besitzt. Sehr kleine oder spitze Restkerne
// ohne bebaubare Flaeche werden verworfen und als Restflaeche ausgewiesen.
function residualLeafAllowed(polygon, area, frontage, zone) {
  if (!frontage || frontage.items.length === 0 || frontage.length < PARCEL_SETTINGS.frontageMinEdge) return false
  if (frontage.length < Math.max(4, zone.minFrontage * 0.5)) return false
  return buildEnvelope(polygon, area).area >= minEnvelopeFor(zone) - 1e-6
}

// Teilt einen Blockkern rekursiv in Parzellen. Jeder Schnitt muss auf beiden
// Seiten eine Strassenfront behalten, daher hat jede Parzelle eine direkte
// Zufahrt und es entstehen keine Innenlieger ohne Anschluss. Zellen, die den
// Zonenvorgaben entsprechen, werden als Parzelle uebernommen; Zellen, die
// nicht (mehr) regelkonform teilbar sind, nur dann als Restparzelle, wenn ein
// nutzbares Baufenster bleibt. Rueckgabe: { leaves, droppedArea, droppedCells }.
function partitionBlock(block, core, zoneKey, rng, info) {
  const zone = PARCEL_ZONES[zoneKey] || PARCEL_ZONES.residential
  const frame = principalFrame(block.polygon)
  const leaves = []
  let droppedArea = 0
  let droppedCells = 0
  const residual = cell => {
    if (residualLeafAllowed(cell.polygon, cell.area, cell.frontage, zone)) { leaves.push(cell); return }
    droppedArea += cell.area
    droppedCells++
  }
  const stack = [{ polygon: core, depth: 0, frontage: frontageOf(core, info), area: polygonArea(core) }]
  let guard = 0
  while (stack.length && guard++ < 4000) {
    const cell = stack.pop()
    if (!cell.frontage.items.length) continue
    const targetMax = lerp(zone.maxArea * 0.85, zone.maxArea * 1.3, rng())
    const cellArea = cell.area
    const fitsZone = leafAllowed(cell.polygon, zone, zone.minArea) && cell.frontage.length >= zone.minFrontage
    if (cell.depth >= 14 || cellArea <= targetMax) {
      if (fitsZone) { leaves.push(cell); continue }
      if (cell.depth >= 14) { residual(cell); continue }
      // Zelle verfehlt das Zonenprofil (zu klein oder zu schmale Front): erst
      // einen regulaeren Schnitt versuchen, sonst als Restparzelle pruefen.
    }
    const minPart = Math.max(zone.minArea, Math.min(zone.splitMin, cellArea * 0.3))
    const c = polygonCentroid(cell.polygon)
    const extU = extentAlong(cell.polygon, c, frame.u)
    const extV = extentAlong(cell.polygon, c, frame.v)
    // Lange Achse bestimmen; der Schnitt laeuft quer dazu (Richtung kurze Achse).
    const longIsU = extU.span >= extV.span
    const longUnit = longIsU ? frame.u : frame.v
    const longExt = longIsU ? extU : extV
    const shortUnit = longIsU ? frame.v : frame.u
    let best = null
    for (let attempt = 0; attempt < 12; attempt++) {
      const ratio = lerp(zone.ratioMin, zone.ratioMax, rng())
      const jitter = (rng() * 2 - 1) * zone.jitterRad
      const cos = Math.cos(jitter)
      const sin = Math.sin(jitter)
      // Schnittrichtung = kurze Achse, um jitter gedreht.
      const dir = { x: shortUnit.x * cos - shortUnit.z * sin, z: shortUnit.x * sin + shortUnit.z * cos }
      const shift = longExt.lo + longExt.span * ratio
      const p0 = { x: c.x + longUnit.x * shift, z: c.z + longUnit.z * shift }
      const split = splitPolygonByLine(cell.polygon, p0, dir)
      if (!split) continue
      const parts = [split.plus, split.minus].map(poly => {
        const area = polygonArea(poly)
        const front = frontageOf(poly, info)
        return { polygon: poly, area, frontage: front }
      })
      if (!parts.every(p => leafAllowed(p.polygon, zone, minPart))) continue
      if (!parts.every(p => p.frontage.items.length > 0 && p.frontage.length >= zone.minFrontage)) continue
      const maxRatio = Math.max(parts[0].area, parts[1].area) / cellArea
      if (maxRatio > 0.8) continue
      const score = -Math.abs(maxRatio - 0.58)
      if (!best || score > best.score) best = { score, parts }
      if (score > -0.02) break
    }
    if (!best) {
      if (fitsZone) leaves.push(cell)
      else residual(cell)
      continue
    }
    for (const part of best.parts) {
      stack.push({ polygon: part.polygon, depth: cell.depth + 1, frontage: part.frontage, area: part.area })
    }
  }
  return { leaves, droppedArea, droppedCells }
}

// ---------------------------------------------------------------------------
// Parzellenobjekt
// ---------------------------------------------------------------------------
function storeysFor(zone, rng) {
  const [lo, hi] = zone.storeys
  return hi > lo ? lo + Math.floor(rng() * (hi - lo + 1)) : lo
}

function makeParcel({ id, block, district, zoneKey, kind, label, polygon, frontage, coverage, storeys, utility, facility = null }) {
  const area = polygonArea(polygon)
  const centroid = polygonCentroid(polygon)
  const bbox = polygonBoundingBox(polygon)
  const envelope = buildEnvelope(polygon, area)
  const access = buildAccess(frontage)
  const envelopeArea = envelope.area
  const coverageCap = round2(Math.min(area * coverage, envelopeArea))
  const maxFootprintArea = round2(Math.min(envelopeArea, coverageCap))
  return {
    id,
    blockId: block.id,
    districtId: district ? district.id : block.districtId || null,
    districtType: district ? district.type : block.districtType || null,
    zone: zoneKey,
    kind,
    label,
    utility,
    polygon,
    area: round2(area),
    centroid: { x: round2(centroid.x), z: round2(centroid.z) },
    bbox,
    edgeCount: polygon.length,
    frontage: {
      length: round2(frontage.length),
      roadIds: frontage.roadIds,
      edges: frontage.items.map(it => ({
        a: polygon[it.edgeIndex],
        b: polygon[(it.edgeIndex + 1) % polygon.length],
        roadId: it.roadId,
        roadName: it.roadName,
        roadClass: it.roadClass,
        length: round2(it.cover),
      })),
    },
    access,
    envelope: { polygon: envelope.polygon, area: round2(envelopeArea), setback: envelope.setback, scaled: envelope.scaled || null },
    coverage,
    storeys,
    maxFootprintArea,
    estimatedGfa: round2(maxFootprintArea * storeys),
    facility: facility ? { type: facility.type, label: facility.label, name: facility.name, rank: facility.rank, reason: facility.reason } : null,
  }
}

function round2(v) {
  return Math.round(v * 100) / 100
}

// ---------------------------------------------------------------------------
// Hauptfunktion: Grundstuecksplan aus dem bestehenden Stadtmodell
// ---------------------------------------------------------------------------
function hashText(text, hash = 0x811c9dc5) {
  let h = hash >>> 0
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i)
    h = Math.imul(h, 16777619) >>> 0
  }
  return h >>> 0
}

function computeParcelSignature(city, plan) {
  let h = 0x811c9dc5
  const feed = value => { h = hashText(JSON.stringify(value), h) }
  const r1 = v => Math.round(v * 10) / 10
  feed(PARCEL_PLAN_VERSION)
  feed(city.params.seed)
  feed(plan.parcels.map(p => [p.id, p.blockId, p.kind, p.zone, Math.round(p.area), r1(p.centroid.x), r1(p.centroid.z), p.polygon.map(pt => [r1(pt.x), r1(pt.z)])]))
  feed(plan.facilities.map(f => [f.type, f.name, f.blockId, f.parcelId]))
  return 'parcel-' + (h >>> 0).toString(16).padStart(8, '0')
}

export function planParcels(city) {
  const params = city.params
  const seed = params.seed
  const blocks = city.blocks || []
  const districts = city.districts || []
  const districtById = new Map(districts.map(d => [d.id, d]))
  const allRoads = city.network && typeof city.network.getAllRoads === 'function' ? city.network.getAllRoads() : []
  const roadsById = new Map(allRoads.map(r => [r.id, r]))
  const styleByRoadId = city.roadStyles && city.roadStyles.styleByRoadId ? city.roadStyles.styleByRoadId : null
  const intersections = (city.intersections || []).filter(ix => Number.isFinite(ix.x) && Number.isFinite(ix.z))
  const ctx = {
    roads: allRoads,
    roadsById,
    styleByRoadId,
    intersections,
    roundabouts: intersections.filter(ix => ix.type === 'roundabout'),
  }
  const center = city.layout.center
  const outerRadius = Math.max(1, city.layout.outerRadius || 1)

  // Blockinfos und Strassenkerne einmalig berechnen.
  const blockInfos = new Map()
  const cores = new Map()
  for (const block of blocks) {
    const info = buildBlockInfo(city, block, ctx)
    blockInfos.set(block.id, info)
    let core = trimBlockCore(block, info, ctx)
    if (!core) {
      // Zweiter Versuch mit schmalerem Gehwegrand (sehr enge Bloecke).
      core = trimBlockCore(block, info, ctx, { streetGap: 0.05, intersectionGap: 0.2, minCoreArea: block.usage === 'urban' ? 30 : 20 })
    }
    if (core) {
      // Nur Kerne mit direkter Strassenfront sind erschliessbar. Schmale
      // Restkerne (z. B. Dreiecksbloecke an Kreuzungen), deren Kanten nach dem
      // Kreuzungsbeschnitt nicht mehr parallel zur Blockkante liegen, wuerden
      // jedes Grundstueck ohne Zufahrt zuruecklassen; sie werden verworfen,
      // damit auch keine Einrichtung auf einem nicht erschlossenen Block
      // reserviert wird.
      const front = frontageOf(core, info)
      if (front.items.length > 0 && front.length >= PARCEL_SETTINGS.frontageMinEdge) cores.set(block.id, core)
    }
  }

  // Einrichtungsplanung auf den bebauten (urbanen) Bloecken.
  const facilityPlan = planFacilities(city, blocks, blockInfos, cores, ctx)

  // Zonen fuer Wohnbloecke: Einfamilienhausgebiete am Stadtrand (bzw. in der
  // Gartenstadt) und Logistikbloecke in den grossen/aeusseren Industriebloecken.
  const variant = city.variant || 'standard'
  const sfThreshold = variant === 'gardenCity' ? 0.34 : variant === 'metropolis' ? 0.5 : variant === 'industryHub' ? 0.5 : 0.46
  const singleFamilyBlocks = new Set()
  const residentialBlocks = blocks.filter(b => b.usage === 'urban' && b.districtType === 'residential' && cores.has(b.id) && !facilityPlan.byBlock.has(b.id))
  const residentialRanked = residentialBlocks.slice().sort((a, b) => (dist(b.centroid, center) / outerRadius) - (dist(a.centroid, center) / outerRadius) || (a.id < b.id ? -1 : 1))
  const sfTarget = Math.max(1, Math.round(residentialBlocks.length * (variant === 'gardenCity' ? 0.6 : 0.36)))
  for (let i = 0; i < residentialRanked.length; i++) {
    const b = residentialRanked[i]
    const t = dist(b.centroid, center) / outerRadius
    if (i < sfTarget && (t >= sfThreshold || i < Math.ceil(sfTarget * 0.5))) singleFamilyBlocks.add(b.id)
  }
  const logisticsBlocks = new Set()
  const industrialBlocks = blocks.filter(b => b.usage === 'urban' && b.districtType === 'industrial' && cores.has(b.id) && !facilityPlan.byBlock.has(b.id))
  const industrialRanked = industrialBlocks.slice().sort((a, b) => (b.area / 1000 + dist(b.centroid, center) / outerRadius * 6) - (a.area / 1000 + dist(a.centroid, center) / outerRadius * 6) || (a.id < b.id ? -1 : 1))
  const logisticsTarget = Math.max(1, Math.round(industrialBlocks.length * (variant === 'industryHub' ? 0.45 : 0.34)))
  for (let i = 0; i < industrialRanked.length && i < logisticsTarget; i++) logisticsBlocks.add(industrialRanked[i].id)
  if (!logisticsBlocks.size && industrialBlocks.length) logisticsBlocks.add(industrialRanked[0].id)

  const zoneCtx = { singleFamilyBlocks, logisticsBlocks }
  const openByBlock = new Map()
  for (const o of city.openSpaces || []) if (o.blockId) openByBlock.set(o.blockId, o)
  const infraById = new Map((city.infrastructure || []).map(i => [i.id, i]))

  const parcels = []
  const facilities = []
  const blockPlans = []

  for (const block of blocks) {
    const info = blockInfos.get(block.id)
    const district = districtById.get(block.districtId) || null
    const core = cores.get(block.id)
    if (!core) {
      blockPlans.push({ blockId: block.id, districtId: block.districtId || null, districtType: block.districtType || null, usage: block.usage || 'urban', zone: null, parcelIds: [], coreArea: 0, parcelArea: 0 })
      continue
    }
    const rng = mkRng(deriveSeed(seed, 'parcels:' + block.id))
    const blockParcels = []
    const pushParcel = (opts) => {
      const parcel = makeParcel(opts)
      // Grundstuecke ohne Strassenfront waeren nicht erschlossen: verwerfen.
      if (parcel.access.type !== 'street') return null
      blockParcels.push(parcel)
      parcels.push(parcel)
      return parcel
    }
    if (block.usage === 'openSpace') {
      const open = openByBlock.get(block.id) || null
      const openKind = open ? open.kind : 'green'
      const kind = openKind === 'park' ? 'park' : openKind === 'centralPlaza' || openKind === 'square' ? 'square' : 'green'
      const zoneKey = kind === 'park' ? 'park' : kind === 'square' ? 'square' : 'green'
      const frontage = frontageOf(core, info)
      pushParcel({
        id: block.id + '-parcel-0', block, district, zoneKey, kind, label: PARCEL_KINDS[kind].label, polygon: core, frontage,
        coverage: 0.05, storeys: 1, utility: 'open',
      })
      blockPlans.push({ blockId: block.id, districtId: block.districtId || null, districtType: block.districtType || null, usage: 'openSpace', zone: zoneKey, parcelIds: blockParcels.map(p => p.id), coreArea: round2(polygonArea(core)), parcelArea: round2(blockParcels.reduce((s, p) => s + p.area, 0)) })
      continue
    }
    if (block.usage === 'infrastructure') {
      const ids = block.infrastructureIds || []
      const entries = ids.map(id => infraById.get(id)).filter(Boolean)
      const kinds = [...new Set(entries.map(e => e.label || e.kind).filter(Boolean))]
      const mainKind = entries[0] ? entries[0].kind : 'infrastructure'
      const label = kinds.length ? 'Infrastruktur: ' + kinds.join(', ') : PARCEL_KINDS.infrastructure.label
      const frontage = frontageOf(core, info)
      const p = pushParcel({
        id: block.id + '-parcel-0', block, district, zoneKey: 'infrastructure', kind: 'infrastructure', label, polygon: core, frontage,
        coverage: 0.8, storeys: 1, utility: 'infrastructure',
      })
      // Infrastrukturbloecke sind keine Einrichtungsgrundstuecke im engeren Sinn.
      if (p) {
        p.infrastructureKinds = entries.map(e => e.kind)
        p.infrastructureMainKind = mainKind || 'infrastructure'
      }
      blockPlans.push({ blockId: block.id, districtId: block.districtId || null, districtType: block.districtType || null, usage: 'infrastructure', zone: 'infrastructure', parcelIds: blockParcels.map(x => x.id), coreArea: round2(polygonArea(core)), parcelArea: round2(blockParcels.reduce((s, x) => s + x.area, 0)) })
      continue
    }
    const facility = facilityPlan.byBlock.get(block.id) || null
    if (facility) {
      const def = FACILITY_TYPES[facility.type]
      const frontage = frontageOf(core, info)
      const parcel = pushParcel({
        id: block.id + '-parcel-0', block, district, zoneKey: 'civic', kind: def.kind,
        label: def.label + ' (reserviert)', polygon: core, frontage,
        coverage: def.coverage, storeys: def.storeys, utility: 'facility', facility,
      })
      if (!parcel) {
        blockPlans.push({ blockId: block.id, districtId: block.districtId || null, districtType: block.districtType || null, usage: 'urban', zone: 'facility', parcelIds: [], coreArea: round2(polygonArea(core)), parcelArea: 0, facilityType: facility.type })
        continue
      }
      facilities.push({
        id: 'facility-' + facility.type + '-' + facilities.length,
        type: facility.type,
        label: facility.label,
        name: facility.name,
        parcelId: parcel.id,
        blockId: block.id,
        districtId: facility.districtId,
        districtType: facility.districtType,
        area: parcel.area,
        kind: def.kind,
        roadId: parcel.access.roadId,
        roadName: parcel.access.roadName,
        roadClass: parcel.access.roadClass,
        reason: facility.reason,
        rank: facility.rank,
      })
      blockPlans.push({ blockId: block.id, districtId: block.districtId || null, districtType: block.districtType || null, usage: 'urban', zone: 'facility', parcelIds: [parcel.id], coreArea: round2(polygonArea(core)), parcelArea: parcel.area, facilityType: facility.type })
      continue
    }
    // Regelmaessige urbane Parzellierung nach Zonenprofil.
    const zoneKey = zoneOfUrbanBlock(block, zoneCtx)
    const zone = PARCEL_ZONES[zoneKey] || PARCEL_ZONES.residential
    const part = partitionBlock(block, core, zoneKey, rng, info)
    const leaves = part.leaves
    leaves.sort((a, b) => {
      const ca = polygonCentroid(a.polygon)
      const cb = polygonCentroid(b.polygon)
      return (ca.x - cb.x) || (ca.z - cb.z)
    })
    let idx = 0
    for (const leaf of leaves) {
      pushParcel({
        id: block.id + '-parcel-' + idx++, block, district, zoneKey, kind: zone.kind, label: PARCEL_KINDS[zone.kind].label,
        polygon: leaf.polygon, frontage: leaf.frontage,
        coverage: zone.coverage, storeys: storeysFor(zone, rng), utility: 'building',
      })
    }
    blockPlans.push({ blockId: block.id, districtId: block.districtId || null, districtType: block.districtType || null, usage: 'urban', zone: zoneKey, parcelIds: blockParcels.map(p => p.id), coreArea: round2(polygonArea(core)), parcelArea: round2(blockParcels.reduce((s, p) => s + p.area, 0)), droppedArea: round2(part.droppedArea), droppedCells: part.droppedCells })
  }

  // Kennzahlen.
  const parcelsByKind = {}
  const parcelsByZone = {}
  const facilityCounts = {}
  const facilityAreaByType = {}
  let totalArea = 0
  let envelopeArea = 0
  let gfa = 0
  let withAccess = 0
  let facadeSum = 0
  const areas = []
  for (const p of parcels) {
    parcelsByKind[p.kind] = (parcelsByKind[p.kind] || 0) + 1
    parcelsByZone[p.zone] = (parcelsByZone[p.zone] || 0) + 1
    totalArea += p.area
    envelopeArea += p.envelope.area
    gfa += p.estimatedGfa
    if (p.access.type === 'street') withAccess++
    facadeSum += p.frontage.length
    areas.push(p.area)
  }
  areas.sort((a, b) => a - b)
  for (const f of facilities) {
    facilityCounts[f.type] = (facilityCounts[f.type] || 0) + 1
    facilityAreaByType[f.type] = round2((facilityAreaByType[f.type] || 0) + f.area)
  }
  const capacity = {
    residentialGfa: round2(parcels.filter(p => p.kind === 'residential' || p.kind === 'singleFamily').reduce((s, p) => s + p.estimatedGfa, 0)),
    nonResidentialGfa: round2(parcels.filter(p => (p.utility === 'building' || p.utility === 'facility') && p.kind !== 'residential' && p.kind !== 'singleFamily').reduce((s, p) => s + p.estimatedGfa, 0)),
  }
  capacity.estimatedResidents = Math.round(capacity.residentialGfa / 38)
  capacity.estimatedJobs = Math.round(capacity.nonResidentialGfa / 32)
  const blocksWithoutParcels = blockPlans.filter(bp => bp.parcelIds.length === 0).length
  const stats = {
    parcels: parcels.length,
    blocks: blocks.length,
    blocksWithParcels: blockPlans.filter(bp => bp.parcelIds.length > 0).length,
    blocksWithoutParcels,
    droppedResidualArea: round2(blockPlans.reduce((s, bp) => s + (bp.droppedArea || 0), 0)),
    droppedResidualCells: blockPlans.reduce((s, bp) => s + (bp.droppedCells || 0), 0),
    totalArea: round2(totalArea),
    envelopeArea: round2(envelopeArea),
    groundFloorCapacity: round2(parcels.reduce((s, p) => s + p.maxFootprintArea, 0)),
    estimatedGfa: round2(gfa),
    parcelsByKind,
    parcelsByZone,
    facilityCounts,
    facilityAreaByType,
    facilities: facilities.length,
    withStreetAccess: withAccess,
    withEnvelope: parcels.filter(p => p.envelope.area > 0).length,
    facadeLength: round2(facadeSum),
    minArea: areas.length ? round2(areas[0]) : 0,
    medianArea: areas.length ? round2(areas[Math.floor(areas.length / 2)]) : 0,
    maxArea: areas.length ? round2(areas[areas.length - 1]) : 0,
    capacity,
  }
  const plan = {
    id: PARCEL_PLAN_ID,
    version: PARCEL_PLAN_VERSION,
    seed,
    variant,
    sourceCitySignature: city.signature || null,
    blocks: blockPlans,
    parcels,
    facilities,
    stats,
    signature: '',
  }
  plan.signature = computeParcelSignature(city, plan)
  return plan
}

// Haengt den Grundstuecksplan an ein bestehendes Stadtmodell an (idempotent).
// Aendert keine vorhandenen Felder des Stadtmodells; die bestehenden
// Gebaeude, Grundstuecke (plots) und Kennzahlen der Stadtgenerierung bleiben
// unveraendert.
export function attachParcelPlan(city) {
  if (!city || !Array.isArray(city.blocks)) return null
  if (city.parcelPlan) return city.parcelPlan
  const plan = planParcels(city)
  city.parcelPlan = plan
  city.parcels = plan.parcels
  if (city.stats && typeof city.stats === 'object') {
    city.stats.parcels = plan.stats.parcels
    city.stats.parcelArea = plan.stats.totalArea
    city.stats.parcelFacilities = plan.facilities.length
  }
  if (city.features && typeof city.features === 'object') {
    city.features.parcelKinds = plan.stats.parcelsByKind
    city.features.facilityTypes = plan.stats.facilityCounts
  }
  return plan
}

export function describeParcelPlan(plan) {
  if (!plan) return 'Keine Grundstuecksplanung vorhanden.'
  const s = plan.stats
  return 'Grundstuecksplan ' + plan.version + ' (' + plan.signature + '): ' + s.parcels + ' Grundstuecke auf ' +
    s.blocksWithParcels + ' von ' + s.blocks + ' Bloecken, ' + s.facilities + ' Einrichtungsgrundstuecke, ' +
    Math.round(s.totalArea) + ' m² Grundstuecksflaeche.'
}

