// Phase 2B: Planare Gebiets-Teilung fuer Cluster, Viertel und Bloecke.
// Konvexe Polygone werden per Linien-Splits (BSP-artig) rekursiv geteilt.
// Gemeinsame Kanten bleiben als planare Nachbarschaft erhalten; neue
// Schnittpunkte werden an allen angrenzenden Flaechen nachgefuehrt.
// Reine Geometrie- und Datenlogik ohne Three.js/DOM/Legacy-Bezug.
import {
  TAU,
  clamp,
  dist,
  lerp,
  polygonArea,
  polygonCentroid,
  polygonSignedArea,
  distancePointToSegment,
  segmentsIntersect,
  pointInPolygon,
} from './geometry.js'
import { createRng } from '../core/rng.js'

function mkRngFrom(seedLike) {
  if (typeof seedLike === 'function') return seedLike
  if (typeof seedLike === 'number') {
    const r = createRng(seedLike >>> 0)
    return () => r.next()
  }
  const r = createRng(1)
  return () => r.next()
}

export function createPlanarPartition(clusters) {
  const vertices = []
  const buckets = new Map()
  const bucketSize = 3.0
  let nextFaceSeq = 0
  const faces = new Map()

  const cellKey = (ix, iz) => ix + '|' + iz
  const nearbyVertex = (p, tol = 0.024) => {
    const ix = Math.floor(p.x / bucketSize)
    const iz = Math.floor(p.z / bucketSize)
    const reach = Math.max(1, Math.ceil(tol / bucketSize))
    let best = -1
    let bestD = tol
    for (let dx = -reach; dx <= reach; dx++) {
      for (let dz = -reach; dz <= reach; dz++) {
        const list = buckets.get(cellKey(ix + dx, iz + dz))
        if (!list) continue
        for (const id of list) {
          const v = vertices[id]
          const d = Math.hypot(v.x - p.x, v.z - p.z)
          if (d <= bestD) { bestD = d; best = id }
        }
      }
    }
    return best
  }
  const getOrAddVertex = (p) => {
    const existing = nearbyVertex(p)
    if (existing >= 0) return existing
    const id = vertices.length
    vertices.push({ id, x: p.x, z: p.z })
    const ix = Math.floor(p.x / bucketSize)
    const iz = Math.floor(p.z / bucketSize)
    const key = cellKey(ix, iz)
    if (!buckets.has(key)) buckets.set(key, [])
    buckets.get(key).push(id)
    return id
  }
  const face = (kind, clusterIndex, districtIndex, nodeIds, extra = {}) => {
    const id = 'f-' + (nextFaceSeq++)
    const f = { id, kind, clusterIndex, districtIndex, nodeIds: nodeIds.slice(), ...extra }
    faces.set(id, f)
    return f
  }
  for (let ci = 0; ci < clusters.length; ci++) {
    const poly = clusters[ci].polygon
    const ids = poly.map(p => getOrAddVertex(p))
    // Duplikate durch Rundung entfernen.
    const cleaned = []
    for (const id of ids) {
      if (!cleaned.length || cleaned[cleaned.length - 1] !== id) cleaned.push(id)
    }
    if (cleaned.length > 2 && cleaned[0] === cleaned[cleaned.length - 1]) cleaned.pop()
    face('cluster', ci, null, cleaned)
  }

  const part = {
    vertices,
    faces,
    nextFaceSeq: () => nextFaceSeq++,
    getOrAddVertex,
    addFace: face,
    polygonOf(faceOrId) {
      const f = typeof faceOrId === 'string' ? faces.get(faceOrId) : faceOrId
      return f.nodeIds.map(id => ({ x: vertices[id].x, z: vertices[id].z }))
    },
    faceIds() {
      return [...faces.keys()]
    },
    activeFaces() {
      return [...faces.values()]
    },
  }
  return part
}

function dedupePoints(points, tol = 0.024) {
  const out = []
  for (const p of points) {
    if (!out.length || Math.hypot(out[out.length - 1].x - p.x, out[out.length - 1].z - p.z) > tol) out.push(p)
  }
  if (out.length > 1 && Math.hypot(out[0].x - out[out.length - 1].x, out[0].z - out[out.length - 1].z) <= tol) out.pop()
  return out
}

function clipHalf(points, sign, origin, normal, eps = 0.002) {
  const out = []
  const n = points.length
  for (let i = 0; i < n; i++) {
    const a = points[i]
    const b = points[(i + 1) % n]
    const da = sign * ((a.x - origin.x) * normal.x + (a.z - origin.z) * normal.z)
    const db = sign * ((b.x - origin.x) * normal.x + (b.z - origin.z) * normal.z)
    const aIn = da >= -eps
    const bIn = db >= -eps
    if (aIn) out.push({ x: a.x, z: a.z })
    if (((da > eps && db < -eps) || (da < -eps && db > eps))) {
      const t = da / (da - db)
      out.push({ x: lerp(a.x, b.x, t), z: lerp(a.z, b.z, t) })
    }
  }
  return dedupePoints(out)
}

function polygonMinEdgeLength(points) {
  let min = Infinity
  for (let i = 0; i < points.length; i++) {
    const d = dist(points[i], points[(i + 1) % points.length])
    if (d < min) min = d
  }
  return min
}

function polygonLongestEdge(points) {
  let max = 0
  for (let i = 0; i < points.length; i++) {
    const d = dist(points[i], points[(i + 1) % points.length])
    if (d > max) max = d
  }
  return max
}

// Minimale Breite eines Polygons (kleinste Ausdehnung ueber alle Kanten-
// Normalen). Verhindert extrem schmale Split-Kinder, die fuer Fusswege oder
// Bebauung nicht nutzbar waeren.
function polygonMinWidth(points) {
  if (!points || points.length < 3) return 0
  let best = Infinity
  for (let i = 0; i < points.length; i++) {
    const a = points[i]
    const b = points[(i + 1) % points.length]
    const dx = b.x - a.x
    const dz = b.z - a.z
    const len = Math.hypot(dx, dz)
    if (len < 1e-6) continue
    const nx = -dz / len
    const nz = dx / len
    let mn = Infinity
    let mx = -Infinity
    for (const p of points) {
      const v = p.x * nx + p.z * nz
      if (v < mn) mn = v
      if (v > mx) mx = v
    }
    best = Math.min(best, mx - mn)
  }
  return Number.isFinite(best) ? best : 0
}

function orientPolygonCCW(points) {
  return polygonSignedArea(points) < 0 ? points.slice().reverse() : points
}

function cyclicRingPath(ring, startIdx, endIdx) {
  const out = []
  let i = startIdx
  for (let guard = 0; guard <= ring.length; guard++) {
    out.push(ring[i])
    if (i === endIdx) return out
    i = (i + 1) % ring.length
  }
  return null
}

// Schneidet ein einfaches Polygon entlang einer Linie in zwei zusammenhaengende
// einfache Teilpolygone. Anders als reines Halbebenen-Clipping funktioniert das
// auch bei nicht-konvexen Polygonen mit mehreren Randdurchgaengen: aus den
// Innenintervallen der Linie wird die Teilungssehne mit der ausgewogensten
// Flaeche gewaehlt.
function clipByChord(pts, line, options = {}) {
  const eps = 0.002
  const n = pts.length
  const sd = p => (p.x - line.origin.x) * line.normal.x + (p.z - line.origin.z) * line.normal.z
  const ring = []
  for (let i = 0; i < n; i++) {
    const a = pts[i]
    const b = pts[(i + 1) % n]
    const da = sd(a)
    const db = sd(b)
    // Linie genau entlang einer Polygonseite: kein sauberer Querschnitt.
    if (Math.abs(da) <= eps && Math.abs(db) <= eps && dist(a, b) > eps) return null
    ring.push({ x: a.x, z: a.z })
    if ((da > eps && db < -eps) || (da < -eps && db > eps)) {
      const t = da / (da - db)
      ring.push({ x: lerp(a.x, b.x, t), z: lerp(a.z, b.z, t) })
    }
  }
  const rawCross = ring.filter(p => Math.abs(sd(p)) <= eps * 2)
  const crossing = []
  for (const p of rawCross) {
    if (!crossing.some(c => Math.hypot(c.x - p.x, c.z - p.z) < 0.03)) crossing.push(p)
  }
  if (crossing.length < 2) return null
  const dir = { x: -line.normal.z, z: line.normal.x }
  crossing.sort((a, b) => ((a.x - line.origin.x) * dir.x + (a.z - line.origin.z) * dir.z) - ((b.x - line.origin.x) * dir.x + (b.z - line.origin.z) * dir.z))
  let best = null
  for (let i = 0; i + 1 < crossing.length; i++) {
    const pA = crossing[i]
    const pB = crossing[i + 1]
    if (dist(pA, pB) < 1e-4) continue
    const mid = { x: (pA.x + pB.x) / 2, z: (pA.z + pB.z) / 2 }
    if (!pointInPolygon(mid, pts)) continue
    const idxA = ring.findIndex(p => Math.hypot(p.x - pA.x, p.z - pA.z) < 0.03)
    const idxB = ring.findIndex(p => Math.hypot(p.x - pB.x, p.z - pB.z) < 0.03)
    if (idxA < 0 || idxB < 0 || idxA === idxB) continue
    const path1 = cyclicRingPath(ring, idxA, idxB)
    const path2 = cyclicRingPath(ring, idxB, idxA)
    if (!path1 || !path2 || path1.length < 3 || path2.length < 3) continue
    const area1 = Math.abs(polygonSignedArea(path1))
    const area2 = Math.abs(polygonSignedArea(path2))
    if (area1 < 1e-6 || area2 < 1e-6) continue
    const balance = Math.min(area1, area2)
    if (!best || balance > best.balance) {
      best = {
        plusPts: orientPolygonCCW(path1.length >= path2.length ? path1 : path2),
        minusPts: orientPolygonCCW(path1.length >= path2.length ? path2 : path1),
        balance,
        cutVertices: [pA, pB],
      }
    }
  }
  return best
}

// Prueft einen Linien-Split auf einer Polygonpunktliste, ohne den Zustand zu veraendern.
export function previewClipSplit(pts, line, options = {}) {
  const minArea = options.minArea ?? 400
  const minEdge = options.minEdge ?? 5
  const chord = clipByChord(pts, line, options)
  if (!chord) return null
  const plusPts = chord.plusPts
  const minusPts = chord.minusPts
  if (plusPts.length < 3 || minusPts.length < 3) return null
  const plusArea = Math.abs(polygonSignedArea(plusPts))
  const minusArea = Math.abs(polygonSignedArea(minusPts))
  if (plusArea < minArea || minusArea < minArea) return null
  // Bereits im Ausgangspolygon vorhandene kurze Kanten duerfen den Schnitt
  // nicht blockieren; nur neue Kanten muessen die Mindestlaenge einhalten.
  const inheritedMinEdge = Math.min(minEdge, polygonMinEdgeLength(pts) * 0.98)
  if (polygonMinEdgeLength(plusPts) < inheritedMinEdge || polygonMinEdgeLength(minusPts) < inheritedMinEdge) return null
  const minWidth = options.minWidth ?? 0
  if (minWidth > 0 && (polygonMinWidth(plusPts) < minWidth || polygonMinWidth(minusPts) < minWidth)) return null
  const total = plusArea + minusArea
  const original = polygonArea(pts)
  const outsideFraction = Math.abs(total - original) / Math.max(1, original)
  if (outsideFraction > (options.maxOutsideFraction ?? 0.03)) return null
  const cutLength = dist(chord.cutVertices[0], chord.cutVertices[1])
  if (cutLength < (options.minCutLength ?? 8)) return null
  return {
    plusPts,
    minusPts,
    plusArea,
    minusArea,
    totalArea: total,
    areaRatio: plusArea / Math.max(1e-9, total),
    cutLength,
    cutVertices: chord.cutVertices,
  }
}

// Prueft einen Linien-Split, ohne den Zustand zu veraendern.
export function previewSplit(part, faceId, line, options = {}) {
  const f = part.faces.get(faceId)
  if (!f) return null
  const pts = part.polygonOf(f)
  const res = previewClipSplit(pts, line, options)
  if (!res) return null
  return { faceId, ...res }
}

function sharedCutVertices(plusPts, minusPts) {
  const shared = []
  for (const p of plusPts) {
    for (const q of minusPts) {
      if (Math.hypot(p.x - q.x, p.z - q.z) < 0.03) {
        if (!shared.some(s => Math.hypot(s.x - p.x, s.z - p.z) < 0.03)) shared.push(p)
        break
      }
    }
  }
  return shared
}

// Fuehrt einen Linien-Split aus. Neue Schnittpunkte werden in allen anderen
// Flaechen auf den dortigen Kanten eingefuegt.
export function splitFaceByLine(part, faceId, line, options = {}) {
  const preview = previewSplit(part, faceId, line, options)
  if (!preview) return null
  const f = part.faces.get(faceId)
  const plusIds = preview.plusPts.map(p => part.getOrAddVertex(p))
  const minusIds = preview.minusPts.map(p => part.getOrAddVertex(p))
  const buildPolygonIds = ids => {
    const cleaned = []
    for (const id of ids) {
      if (!cleaned.length || cleaned[cleaned.length - 1] !== id) cleaned.push(id)
    }
    if (cleaned.length > 2 && cleaned[0] === cleaned[cleaned.length - 1]) cleaned.pop()
    return cleaned
  }
  const plusPoly = buildPolygonIds(plusIds)
  const minusPoly = buildPolygonIds(minusIds)
  if (plusPoly.length < 3 || minusPoly.length < 3) return null
  // Orientierung beibehalten (CCW).
  const orient = ids => {
    const poly = ids.map(id => ({ x: part.vertices[id].x, z: part.vertices[id].z }))
    return polygonSignedArea(poly) < 0 ? ids.slice().reverse() : ids
  }
  const plusNodeIds = orient(plusPoly)
  const minusNodeIds = orient(minusPoly)
  const meta = { clusterIndex: f.clusterIndex, districtIndex: f.districtIndex, ...(f.meta || {}) }
  part.faces.delete(faceId)
  const plusFace = part.addFace(f.kind, meta.clusterIndex, meta.districtIndex, plusNodeIds, { ...meta, splitDepth: (f.splitDepth || 0) + 1 })
  const minusFace = part.addFace(f.kind, meta.clusterIndex, meta.districtIndex, minusNodeIds, { ...meta, splitDepth: (f.splitDepth || 0) + 1 })
  // Neue Knoten an bestehenden Kanten anderer Flaechen nachfuehren.
  const newVertices = []
  for (const id of [...plusPoly, ...minusPoly]) {
    if (!newVertices.includes(id)) newVertices.push(id)
  }
  propagateVerticesOnEdges(part, newVertices, [plusFace.id, minusFace.id])
  return {
    plusFaceId: plusFace.id,
    minusFaceId: minusFace.id,
    plusArea: preview.plusArea,
    minusArea: preview.minusArea,
    areaRatio: preview.areaRatio,
    cutLength: preview.cutLength,
    cutVertices: sharedCutVertices(preview.plusPts, preview.minusPts),
  }
}

function pointOnSegmentStrict(p, a, b, tol = 0.03) {
  const info = distancePointToSegment(p, a, b)
  if (info.distance > tol) return false
  const len = Math.hypot(b.x - a.x, b.z - a.z)
  if (len < 1e-6) return false
  const t = ((p.x - a.x) * (b.x - a.x) + (p.z - a.z) * (b.z - a.z)) / (len * len)
  return t > 0.015 && t < 0.985
}

// Fuegt einen Vertex in alle Flaechen ein, auf deren Kante er strikt liegt.
export function propagateVerticesOnEdges(part, vertexIds, excludeFaceIds = []) {
  const exclude = new Set(excludeFaceIds)
  for (const vid of vertexIds) {
    const v = part.vertices[vid]
    if (!v) continue
    for (const f of part.faces.values()) {
      if (exclude.has(f.id)) continue
      if (f.nodeIds.includes(vid)) continue
      let inserted = false
      const out = []
      for (let i = 0; i < f.nodeIds.length; i++) {
        const aId = f.nodeIds[i]
        const bId = f.nodeIds[(i + 1) % f.nodeIds.length]
        out.push(aId)
        if (inserted) continue
        const a = part.vertices[aId]
        const b = part.vertices[bId]
        if (pointOnSegmentStrict(v, a, b)) {
          // Nur einfuegen, wenn der Vertex wirklich auf der Kante liegt und die
          // Kante nicht bereits durch einen anderen benachbarten Vertex geteilt ist.
          out.push(vid)
          inserted = true
        }
      }
      if (inserted) f.nodeIds = out
    }
  }
}

// Fuegt einen Punkt auf einer Kante einer Flaeche ein und teilt die Kante in
// allen angrenzenden Flaechen (fuer Korridore, Zufahrten und Ausfallstrassen).
export function insertPointOnFaceEdge(part, faceId, edgeIndex, point, options = {}) {
  const f = part.faces.get(faceId)
  if (!f) throw new Error('insertPointOnFaceEdge: Flaeche ' + faceId + ' fehlt')
  const n = f.nodeIds.length
  const aId = f.nodeIds[((edgeIndex % n) + n) % n]
  const bId = f.nodeIds[(((edgeIndex + 1) % n) + n) % n]
  const a = part.vertices[aId]
  const b = part.vertices[bId]
  const dx = b.x - a.x
  const dz = b.z - a.z
  const len2 = dx * dx + dz * dz
  if (len2 < 1e-9) throw new Error('insertPointOnFaceEdge: Kante hat Laenge 0')
  let t = ((point.x - a.x) * dx + (point.z - a.z) * dz) / len2
  const edgeLen = Math.sqrt(len2)
  const minPointDistance = options.minPointDistance ?? 12
  // Sehr kurze Kanten nicht kuenstlich zerteilen: an den naechsten Knoten schnappen.
  if (edgeLen <= minPointDistance * 2) {
    const snapId = t <= 0.5 ? aId : bId
    const snapV = part.vertices[snapId]
    return { vertexId: snapId, point: { x: snapV.x, z: snapV.z }, faceId, edgeIndex }
  }
  const margin = Math.max(options.edgeMargin ?? 0.03, minPointDistance / edgeLen)
  t = clamp(t, margin, 1 - margin)
  const proj = { x: a.x + dx * t, z: a.z + dz * t }
  const vid = part.getOrAddVertex(proj)
  const v = part.vertices[vid]
  // Falls der Vertex schon existiert und bereits auf der Kante liegt, nur sicherstellen,
  // dass er in allen angrenzenden Flaechen als Knoten vorkommt.
  propagateVerticesOnEdges(part, [vid], [])
  return { vertexId: vid, point: { x: v.x, z: v.z }, faceId, edgeIndex }
}

// Sucht auf einer Flaeche eine Kante, auf der der Punkt nahe am Rand liegt.
export function findBoundaryEdgeForPoint(part, faceId, point) {
  const f = part.faces.get(faceId)
  const pts = part.polygonOf(f)
  let best = { edgeIndex: -1, distance: Infinity, projected: null }
  for (let i = 0; i < pts.length; i++) {
    const a = pts[i]
    const b = pts[(i + 1) % pts.length]
    const info = distancePointToSegment(point, a, b)
    if (info.distance < best.distance) {
      const dx = b.x - a.x
      const dz = b.z - a.z
      const len2 = dx * dx + dz * dz || 1
      const t = clamp(((point.x - a.x) * dx + (point.z - a.z) * dz) / len2, 0.02, 0.98)
      best = { edgeIndex: i, distance: info.distance, projected: { x: a.x + dx * t, z: a.z + dz * t } }
    }
  }
  return best
}

// Findet die Kante einer Flaeche, die dem Punkt am naechsten liegt, und
// schaetzt einen Punkt auf der Kante entlang eines Zielstrahls.
export function edgePointToward(part, faceId, origin, target) {
  const f = part.faces.get(faceId)
  const pts = part.polygonOf(f)
  const dx = target.x - origin.x
  const dz = target.z - origin.z
  let best = null
  for (let i = 0; i < pts.length; i++) {
    const a = pts[i]
    const b = pts[(i + 1) % pts.length]
    const ex = b.x - a.x
    const ez = b.z - a.z
    const den = dx * ez - dz * ex
    if (Math.abs(den) < 1e-9) continue
    const t = ((a.x - origin.x) * ez - (a.z - origin.z) * ex) / den
    const u = ((a.x - origin.x) * dz - (a.z - origin.z) * dx) / den
    if (t > 1e-5 && t <= 1.0001 && u >= -1e-5 && u <= 1 + 1e-5) {
      if (!best || t < best.t) {
        best = { t, edgeIndex: i, point: { x: origin.x + dx * t, z: origin.z + dz * t } }
      }
    }
  }
  return best
}

// Teilt eine Flaeche in mehrere Teilflaechen mit vorgegebenen Einheiten auf.
// units = Anzahl der gewuenschten Nachfolge-Flaechen.
export function partitionFaceByUnits(part, faceId, units, options = {}) {
  const rng = mkRngFrom(options.rng)
  const queue = [{ faceId, units }]
  const created = []
  let guard = 0
  while (queue.length && guard++ < 400) {
    queue.sort((a, b) => (b.units - a.units) || (polygonArea(part.polygonOf(b.faceId)) - polygonArea(part.polygonOf(a.faceId))))
    const item = queue.shift()
    if (item.units <= 1) { created.push(item); continue }
    const f = part.faces.get(item.faceId)
    if (!f) continue
    const pts = part.polygonOf(f)
    const centroid = polygonCentroid(pts)
    const area = polygonArea(pts)
    let radius = 0
    for (const p of pts) radius = Math.max(radius, dist(centroid, p))
    const preferredAngles = options.preferredAngles && options.preferredAngles.length
      ? options.preferredAngles
      : [rng() * TAU]
    const minArea = options.minArea ?? Math.max(350, area / (item.units * 2.2))
    const minEdge = options.minEdge ?? 6
    const minCutLength = options.minCutLength ?? 8
    // 2B-2: leichte Groessenungleichheit je Teilung, damit Viertel nicht als
    // gleich grosse Sektoren entstehen. Die Einheiten werden weiterhin
    // proportional zur Flaeche verteilt.
    const sizeSkew = clamp(options.sizeSkew ?? 0, 0, 0.22)
    const targetRatio = clamp(0.5 + (rng() - 0.5) * 2 * sizeSkew, 0.28, 0.72)
    let best = null
    const attempts = options.attempts ?? 22
    for (let k = 0; k < attempts; k++) {
      const base = preferredAngles[Math.floor(rng() * preferredAngles.length)] % TAU
      const theta = base + (rng() - 0.5) * (options.angleJitter ?? 0.9)
      const normal = { x: -Math.sin(theta), z: Math.cos(theta) }
      const offsetChoices = [0, 0.1, -0.1, 0.2, -0.2, 0.3, -0.3]
      const offFrac = offsetChoices[Math.floor(rng() * offsetChoices.length)]
      const origin = { x: centroid.x + normal.x * radius * offFrac, z: centroid.z + normal.z * radius * offFrac }
      const line = { origin, normal }
      const splitOptions = { minArea, minEdge, minCutLength }
      const preview = previewSplit(part, item.faceId, line, splitOptions)
      if (!preview) continue
      const unitsA = clamp(Math.round(item.units * preview.areaRatio), 1, item.units - 1)
      const unitsB = item.units - unitsA
      if (unitsA < 1 || unitsB < 1) continue
      // Bei vielen Einheiten duerfen kleine Teilflaechen nicht zu klein werden.
      const perUnitA = preview.plusArea / unitsA
      const perUnitB = preview.minusArea / unitsB
      const minPerUnit = options.minPerUnitArea ?? 0
      if (perUnitA < minPerUnit || perUnitB < minPerUnit) continue
      const score = Math.abs(preview.areaRatio - targetRatio) + Math.abs(unitsA / item.units - preview.areaRatio) * 0.05 + rng() * 0.03
      if (!best || score < best.score) best = { line, preview, unitsA, unitsB, score }
    }
    if (!best) {
      // Fallback: weniger strenge Mindestgroessen.
      let fallback = null
      for (let k = 0; k < 14 && !fallback; k++) {
        const theta = (preferredAngles[Math.floor(rng() * preferredAngles.length)] || rng() * TAU) + (rng() - 0.5) * 1.4
        const normal = { x: -Math.sin(theta), z: Math.cos(theta) }
        const line = { origin: centroid, normal }
        const preview = previewSplit(part, item.faceId, line, { minArea: Math.min(minArea, area * 0.12), minEdge: Math.min(minEdge, 4), minCutLength: Math.min(minCutLength, 4) })
        if (!preview) continue
        const unitsA = clamp(Math.round(item.units * preview.areaRatio), 1, item.units - 1)
        if (unitsA >= 1 && unitsA < item.units) {
          fallback = { line, preview, unitsA, unitsB: item.units - unitsA }
        }
      }
      if (!fallback) { created.push(item); continue }
      best = fallback
    }
    const split = splitFaceByLine(part, item.faceId, best.line, {
      minArea: Math.min(minArea, Math.min(best.preview.plusArea, best.preview.minusArea) * 0.999),
      minEdge: 1,
      minCutLength: 1,
    })
    if (!split) { created.push(item); continue }
    queue.push({ faceId: split.plusFaceId, units: best.unitsA })
    queue.push({ faceId: split.minusFaceId, units: best.unitsB })
  }
  while (queue.length) created.push(queue.shift())
  return created
}

// Teilt eine Flaeche in vier Teilflaechen um einen zentralen Grad-4-Knoten
// (Kreuz-Split). Wird fuer die Hauptkreuzung im Kerncluster genutzt.
export function crossSplitFace(part, faceId, options = {}) {
  const rng = mkRngFrom(options.rng)
  const f = part.faces.get(faceId)
  if (!f) return null
  const pts = part.polygonOf(f)
  const centroid = polygonCentroid(pts)
  const area = polygonArea(pts)
  const minChild = options.minChildArea ?? 900
  if (area < minChild * 4.05) return null
  const baseAngle = options.angle ?? (rng() * TAU)
  const skew = clamp(options.skew ?? 0, 0, 0.2)
  const cutFractions = [0.5, 0.5 + skew, 0.5 - skew, 0.5 + skew * 0.5, 0.5 - skew * 0.5]
  for (let attempt = 0; attempt < 10; attempt++) {
    const theta = baseAngle + (attempt === 0 ? 0 : (rng() - 0.5) * 1.05)
    const n1 = { x: -Math.sin(theta), z: Math.cos(theta) }
    const line1 = { origin: centroid, normal: n1 }
    const pre1 = previewClipSplit(pts, line1, { minArea: minChild * 1.05, minEdge: 6, minCutLength: 10 })
    if (!pre1) continue
    const cut = pre1.cutVertices
    const cutFrac = cutFractions[attempt % cutFractions.length]
    // 2B-2: die zweite Querachse trifft die erste nicht immer mittig; so
    // entstehen ungleich grosse, organisch geschnittene Kernviertel.
    const cutMid = {
      x: cut[0].x + (cut[1].x - cut[0].x) * cutFrac,
      z: cut[0].z + (cut[1].z - cut[0].z) * cutFrac,
    }
    // 2B-2: Querachse leicht versetzt und schraeg zur ersten Achse, damit die
    // Kernkreuzung nicht wie ein rechtwinkliges Raster wirkt.
    const theta2 = theta + Math.PI / 2 + 0.52 + (rng() - 0.5) * 0.28
    const n2 = { x: -Math.sin(theta2), z: Math.cos(theta2) }
    const line2 = { origin: cutMid, normal: n2 }
    const preA = previewClipSplit(pre1.plusPts, line2, { minArea: minChild, minEdge: 6, minCutLength: 8 })
    if (!preA) continue
    const preB = previewClipSplit(pre1.minusPts, line2, { minArea: minChild, minEdge: 6, minCutLength: 8 })
    if (!preB) continue
    const split1 = splitFaceByLine(part, faceId, line1, { minArea: minChild, minEdge: 6, minCutLength: 8 })
    if (!split1) continue
    const splitA = splitFaceByLine(part, split1.plusFaceId, line2, { minArea: minChild, minEdge: 5, minCutLength: 6 })
    const splitB = splitFaceByLine(part, split1.minusFaceId, line2, { minArea: minChild, minEdge: 5, minCutLength: 6 })
    if (!splitA || !splitB) return null
    const faceIds = [splitA.plusFaceId, splitA.minusFaceId, splitB.plusFaceId, splitB.minusFaceId]
    const centerCandidate = findCrossCenter(part, faceIds)
    return {
      faceIds,
      centerVertexId: centerCandidate,
      center: centerCandidate != null ? { x: part.vertices[centerCandidate].x, z: part.vertices[centerCandidate].z } : cutMid,
      line1,
      line2,
    }
  }
  return null
}

function findCrossCenter(part, faceIds) {
  const counts = new Map()
  for (const fid of faceIds) {
    const f = part.faces.get(fid)
    if (!f) continue
    for (const id of f.nodeIds) counts.set(id, (counts.get(id) || 0) + 1)
  }
  let bestId = null
  let bestCount = 0
  for (const [id, count] of counts) {
    if (count > bestCount) { bestCount = count; bestId = id }
  }
  return bestCount >= 3 ? bestId : null
}

// Teilt eine Blockflaeche so lange, bis Zielgroesse und Schlankheit passen.
export function subdivideBlockFace(part, faceId, options = {}) {
  const rng = mkRngFrom(options.rng)
  const targetArea = options.targetArea ?? 5200
  const spreadFactor = options.spreadFactor ?? 0
  const maxFactorOpt = options.maxFactor ?? 1.35
  const minFactor = options.minFactor ?? 0.3
  const minAreaFloor = Math.max(options.minArea ?? 650, targetArea * minFactor)
  const maxAspectEdge = options.maxAspectEdge ?? 2.75
  const preferredAngles = options.preferredAngles && options.preferredAngles.length ? options.preferredAngles : [rng() * TAU]
  const leaves = []
  const queue = [faceId]
  let guard = 0
  while (queue.length && guard++ < 400) {
    const fid = queue.shift()
    const f = part.faces.get(fid)
    if (!f) continue
    const pts = part.polygonOf(f)
    const area = polygonArea(pts)
    const longest = polygonLongestEdge(pts)
    let faceTarget = targetArea
    // 2B-2: optionales oertliches Zielgroessenfeld (Dichteuebergaenge an
    // Viertelgrenzen), das die Blockgroesse weich zwischen Nachbarvierteln blendet.
    if (typeof options.targetAreaFor === 'function') {
      const localTarget = options.targetAreaFor(pts, polygonCentroid(pts))
      if (Number.isFinite(localTarget) && localTarget > 0) faceTarget = localTarget
    }
    if (spreadFactor > 0) {
      const pick = rng()
      if (pick < 0.34) faceTarget = faceTarget * (1 - spreadFactor * 0.50)
      else if (pick > 0.66) faceTarget = faceTarget * (1 + spreadFactor * 0.95)
    }
    const maxArea = faceTarget * maxFactorOpt
    const minArea = Math.max(minAreaFloor, faceTarget * minFactor)
    const tooLarge = area > maxArea
    const tooLong = area > minArea * 1.7 && longest > maxAspectEdge * Math.sqrt(area)
    if (!tooLarge && !tooLong) { leaves.push(fid); continue }
    const centroid = polygonCentroid(pts)
    let radius = 0
    for (const p of pts) radius = Math.max(radius, dist(centroid, p))
    const targetRatio = tooLarge
      ? clamp(faceTarget / area, 0.24, 0.76)
      : 0.5
    let best = null
    const attempts = options.attempts ?? 18
    for (let k = 0; k < attempts; k++) {
      const base = preferredAngles[Math.floor(rng() * preferredAngles.length)] % TAU
      const theta = base + (rng() - 0.5) * (options.angleJitter ?? 1.05)
      const normal = { x: -Math.sin(theta), z: Math.cos(theta) }
      const offsets = [0, 0.08, -0.08, 0.16, -0.16, 0.24, -0.24, 0.32, -0.32, 0.4, -0.4, 0.46, -0.46]
      const offFrac = offsets[Math.floor(rng() * offsets.length)]
      const origin = { x: centroid.x + normal.x * radius * offFrac, z: centroid.z + normal.z * radius * offFrac }
      const line = { origin, normal }
      const preview = previewSplit(part, fid, line, { minArea: minArea, minEdge: options.minEdge ?? 8, minCutLength: options.minCutLength ?? 9, minWidth: options.minWidth ?? 0 })
      if (!preview) continue
      const ratio = preview.areaRatio
      if (ratio < 0.16 || ratio > 0.84) continue
      const score = Math.abs(ratio - targetRatio) + rng() * 0.04
      if (!best || score < best.score) best = { line, preview, score }
    }
    if (!best) {
      // Wenn Schlankheit der Grund war, darf ein etwas kleinerer Schnitt helfen.
      if (tooLong && area > minArea * 1.25) {
        for (let k = 0; k < 10 && !best; k++) {
          const theta = (preferredAngles[Math.floor(rng() * preferredAngles.length)] || rng() * TAU) + Math.PI / 2 + (rng() - 0.5) * 0.7
          const normal = { x: -Math.sin(theta), z: Math.cos(theta) }
          const line = { origin: centroid, normal }
          const preview = previewSplit(part, fid, line, { minArea: Math.min(minArea, area * 0.22), minEdge: 6, minCutLength: 7, minWidth: options.minWidth ?? 0 })
          if (preview) best = { line, preview, score: 0 }
        }
      }
      if (!best) { leaves.push(fid); continue }
    }
    const split = splitFaceByLine(part, fid, best.line, {
      minArea: Math.min(minArea, Math.min(best.preview.plusArea, best.preview.minusArea) * 0.999),
      minEdge: 1,
      minCutLength: 1,
    })
    if (!split) { leaves.push(fid); continue }
    queue.push(split.plusFaceId, split.minusFaceId)
  }
  while (queue.length) leaves.push(queue.shift())
  return leaves
}

// Erzeugt die eindeutige Kantenliste aus allen aktiven Flaechen inklusive
// Nachbarschaftsinformation (welche Flaechen an der Kante liegen).
export function collectFaceEdges(part) {
  const edges = new Map()
  for (const f of part.faces.values()) {
    const n = f.nodeIds.length
    for (let i = 0; i < n; i++) {
      const a = f.nodeIds[i]
      const b = f.nodeIds[(i + 1) % n]
      if (a === b) continue
      const lo = Math.min(a, b)
      const hi = Math.max(a, b)
      const key = lo + '-' + hi
      let edge = edges.get(key)
      if (!edge) {
        edge = { key, a: lo, b: hi, faces: [] }
        edges.set(key, edge)
      }
      edge.faces.push({ faceId: f.id, kind: f.kind, clusterIndex: f.clusterIndex, districtIndex: f.districtIndex, meta: f.meta || {} })
    }
  }
  return [...edges.values()].sort((e1, e2) => (e1.a - e2.a) || (e1.b - e2.b))
}

// Prueft, ob eine Linie ein konvexes Polygon schneidet (fuer Kandidaten).
export function lineCrossesPolygon(line, polygon) {
  let pos = false
  let neg = false
  for (let i = 0; i < polygon.length; i++) {
    const a = polygon[i]
    const b = polygon[(i + 1) % polygon.length]
    const da = (a.x - line.origin.x) * line.normal.x + (a.z - line.origin.z) * line.normal.z
    const db = (b.x - line.origin.x) * line.normal.x + (b.z - line.origin.z) * line.normal.z
    if (da > 0) pos = true
    if (da < 0) neg = true
    if ((da > 0 && db < 0) || (da < 0 && db > 0)) {
      const t = da / (da - db)
      const p = { x: lerp(a.x, b.x, t), z: lerp(a.z, b.z, t) }
      for (let j = 0; j < polygon.length; j++) {
        if (segmentsIntersect(p, p, polygon[j], polygon[(j + 1) % polygon.length])) return true
      }
    }
  }
  return pos && neg
}
