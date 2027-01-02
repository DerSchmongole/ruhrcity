// 2D-Geometriehelfer fuer den organischen Stadtgenerator.
// Koordinaten sind (x, z) in Metern; Winkel laufen mathematisch in der
// x/z-Ebene. Ein lokales Frame (origin, angle) nutzt dieselbe Drehung wie
// Three.js um die Y-Achse: U = (cos a, -sin a), V = (sin a, cos a).
export const TAU = Math.PI * 2

export function clamp(v, min, max) {
  return v < min ? min : v > max ? max : v
}

export function lerp(a, b, t) {
  return a + (b - a) * t
}

export function dist(a, b) {
  return Math.hypot(a.x - b.x, a.z - b.z)
}

export function polygonSignedArea(points) {
  let sum = 0
  for (let i = 0; i < points.length; i++) {
    const a = points[i]
    const b = points[(i + 1) % points.length]
    sum += a.x * b.z - b.x * a.z
  }
  return sum / 2
}

export function polygonArea(points) {
  return Math.abs(polygonSignedArea(points))
}

export function polygonCentroid(points) {
  if (!points.length) return { x: 0, z: 0 }
  let twice = 0
  let cx = 0
  let cz = 0
  for (let i = 0; i < points.length; i++) {
    const a = points[i]
    const b = points[(i + 1) % points.length]
    const f = a.x * b.z - b.x * a.z
    twice += f
    cx += (a.x + b.x) * f
    cz += (a.z + b.z) * f
  }
  if (Math.abs(twice) < 1e-9) {
    let sx = 0
    let sz = 0
    for (const p of points) {
      sx += p.x
      sz += p.z
    }
    return { x: sx / points.length, z: sz / points.length }
  }
  return { x: cx / (3 * twice), z: cz / (3 * twice) }
}

export function polygonBoundingBox(points) {
  let minX = Infinity
  let maxX = -Infinity
  let minZ = Infinity
  let maxZ = -Infinity
  for (const p of points) {
    if (p.x < minX) minX = p.x
    if (p.x > maxX) maxX = p.x
    if (p.z < minZ) minZ = p.z
    if (p.z > maxZ) maxZ = p.z
  }
  return { minX, maxX, minZ, maxZ }
}

export function distancePointToSegment(p, a, b) {
  const dx = b.x - a.x
  const dz = b.z - a.z
  const len2 = dx * dx + dz * dz
  let t = len2 > 1e-12 ? ((p.x - a.x) * dx + (p.z - a.z) * dz) / len2 : 0
  t = clamp(t, 0, 1)
  const x = a.x + dx * t
  const z = a.z + dz * t
  return { distance: Math.hypot(p.x - x, p.z - z), t, x, z }
}

export function pointOnSegmentDistance(p, a, b) {
  return distancePointToSegment(p, a, b).distance
}

// Kuerzester Abstand eines Punktes zu den Kanten eines Polygons.
export function pointToPolygonEdgesDistance(p, polygon) {
  let best = Infinity
  let closest = null
  for (let i = 0; i < polygon.length; i++) {
    const a = polygon[i]
    const b = polygon[(i + 1) % polygon.length]
    const d = distancePointToSegment(p, a, b)
    if (d.distance < best) {
      best = d.distance
      closest = { edgeIndex: i, x: d.x, z: d.z, t: d.t, distance: d.distance }
    }
  }
  return best === Infinity ? { edgeIndex: -1, x: 0, z: 0, t: 0, distance: Infinity } : closest
}

export function pointInPolygon(point, polygon) {
  if (!polygon || polygon.length < 3) return false
  const edgeDist = pointToPolygonEdgesDistance(point, polygon)
  if (edgeDist.distance <= 1e-7) return true
  let inside = false
  for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i++) {
    const a = polygon[i]
    const b = polygon[j]
    const intersects = ((a.z > point.z) !== (b.z > point.z)) &&
      (point.x < ((b.x - a.x) * (point.z - a.z)) / (b.z - a.z) + a.x)
    if (intersects) inside = !inside
  }
  return inside
}

function cross(a, b, c) {
  return (b.x - a.x) * (c.z - a.z) - (b.z - a.z) * (c.x - a.x)
}

function onSegment(a, b, p, eps = 1e-7) {
  return p.x >= Math.min(a.x, b.x) - eps && p.x <= Math.max(a.x, b.x) + eps &&
    p.z >= Math.min(a.z, b.z) - eps && p.z <= Math.max(a.z, b.z) + eps
}

export function segmentsIntersect(a, b, c, d) {
  const d1 = cross(a, b, c)
  const d2 = cross(a, b, d)
  const d3 = cross(c, d, a)
  const d4 = cross(c, d, b)
  const eps = 1e-9
  if (((d1 > eps && d2 < -eps) || (d1 < -eps && d2 > eps)) &&
      ((d3 > eps && d4 < -eps) || (d3 < -eps && d4 > eps))) return true
  if (Math.abs(d1) <= eps && onSegment(a, b, c)) return true
  if (Math.abs(d2) <= eps && onSegment(a, b, d)) return true
  if (Math.abs(d3) <= eps && onSegment(c, d, a)) return true
  if (Math.abs(d4) <= eps && onSegment(c, d, b)) return true
  return false
}

export function segmentDistance(a, b, c, d) {
  if (segmentsIntersect(a, b, c, d)) return 0
  return Math.min(
    distancePointToSegment(a, c, d).distance,
    distancePointToSegment(b, c, d).distance,
    distancePointToSegment(c, a, b).distance,
    distancePointToSegment(d, a, b).distance,
  )
}

function bboxOverlap(a, b, eps = 1e-7) {
  return a.minX <= b.maxX + eps && a.maxX >= b.minX - eps &&
    a.minZ <= b.maxZ + eps && a.maxZ >= b.minZ - eps
}

export function polygonsOverlap(a, b) {
  if (!a || !b || a.length < 3 || b.length < 3) return false
  if (!bboxOverlap(polygonBoundingBox(a), polygonBoundingBox(b))) return false
  for (let i = 0; i < a.length; i++) {
    const a1 = a[i]
    const a2 = a[(i + 1) % a.length]
    for (let j = 0; j < b.length; j++) {
      const b1 = b[j]
      const b2 = b[(j + 1) % b.length]
      if (segmentsIntersect(a1, a2, b1, b2)) return true
    }
  }
  return pointInPolygon(a[0], b) || pointInPolygon(b[0], a)
}

export function polygonDistance(a, b) {
  if (polygonsOverlap(a, b)) return 0
  let best = Infinity
  for (let i = 0; i < a.length; i++) {
    const a1 = a[i]
    const a2 = a[(i + 1) % a.length]
    for (let j = 0; j < b.length; j++) {
      const b1 = b[j]
      const b2 = b[(j + 1) % b.length]
      const d = segmentDistance(a1, a2, b1, b2)
      if (d < best) best = d
    }
  }
  return best
}

export function localToWorld(origin, angle, u, v) {
  const c = Math.cos(angle)
  const s = Math.sin(angle)
  return {
    x: origin.x + u * c + v * s,
    z: origin.z - u * s + v * c,
  }
}

export function worldToLocal(origin, angle, p) {
  const c = Math.cos(angle)
  const s = Math.sin(angle)
  const dx = p.x - origin.x
  const dz = p.z - origin.z
  return {
    u: dx * c - dz * s,
    v: dx * s + dz * c,
  }
}

export function transformPolygon(origin, angle, localPoints) {
  return localPoints.map(p => localToWorld(origin, angle, p.u, p.v))
}

// Rechteck um center mit Breite (lokal u) und Tiefe (lokal v).
export function rectPolygon(center, width, depth, angle) {
  const hw = width / 2
  const hd = depth / 2
  return transformPolygon(center, angle, [
    { u: -hw, v: -hd },
    { u: hw, v: -hd },
    { u: hw, v: hd },
    { u: -hw, v: hd },
  ])
}

export function polygonInteriorAngles(polygon) {
  const n = polygon.length
  const angles = []
  for (let i = 0; i < n; i++) {
    const prev = polygon[(i - 1 + n) % n]
    const cur = polygon[i]
    const next = polygon[(i + 1) % n]
    const ax = prev.x - cur.x
    const az = prev.z - cur.z
    const bx = next.x - cur.x
    const bz = next.z - cur.z
    const la = Math.hypot(ax, az) || 1
    const lb = Math.hypot(bx, bz) || 1
    const cos = clamp((ax * bx + az * bz) / (la * lb), -1, 1)
    angles.push(Math.acos(cos))
  }
  return angles
}

// Lokales Frame entlang der laengsten Blockkante; Ursprung ist der
// Blockmittelpunkt, die U-Achse zeigt entlang der Kante.
export function polygonLongestEdgeFrame(polygon) {
  let bestI = 0
  let bestLen = -1
  for (let i = 0; i < polygon.length; i++) {
    const a = polygon[i]
    const b = polygon[(i + 1) % polygon.length]
    const len = dist(a, b)
    if (len > bestLen) {
      bestLen = len
      bestI = i
    }
  }
  const a = polygon[bestI]
  const b = polygon[(bestI + 1) % polygon.length]
  const angle = Math.atan2(-(b.z - a.z), b.x - a.x)
  return { angle, edgeIndex: bestI, edgeLength: bestLen, origin: polygonCentroid(polygon) }
}

export function polygonBoundingRadius(polygon, center = polygonCentroid(polygon)) {
  let r = 0
  for (const p of polygon) r = Math.max(r, dist(p, center))
  return r
}

export function sampleSegment(a, b, step) {
  const len = dist(a, b)
  const n = Math.max(1, Math.ceil(len / step))
  const out = []
  for (let i = 0; i <= n; i++) {
    const t = i / n
    out.push({ x: lerp(a.x, b.x, t), z: lerp(a.z, b.z, t) })
  }
  return out
}

export function minDistancePointToPolyline(point, points) {
  let best = Infinity
  for (let i = 0; i < points.length - 1; i++) {
    const d = distancePointToSegment(point, points[i], points[i + 1]).distance
    if (d < best) best = d
  }
  return best === Infinity ? Infinity : best
}

// Prueft, ob ein Polygon vollstaendig innerhalb eines anderen liegt und
// ueberall mindestens clearance von dessen Kanten entfernt ist.
export function polygonInsideWithClearance(inner, outer, clearance, sampleStep = 4) {
  const samples = []
  for (let i = 0; i < inner.length; i++) {
    const a = inner[i]
    const b = inner[(i + 1) % inner.length]
    samples.push(a)
    const len = dist(a, b)
    const n = Math.max(1, Math.ceil(len / sampleStep))
    for (let k = 1; k < n; k++) {
      const t = k / n
      samples.push({ x: lerp(a.x, b.x, t), z: lerp(a.z, b.z, t) })
    }
  }
  for (const p of samples) {
    if (!pointInPolygon(p, outer)) return false
    if (clearance > 0 && pointToPolygonEdgesDistance(p, outer).distance < clearance - 1e-6) return false
  }
  return true
}

export function angleDifference(a, b) {
  let d = (a - b) % TAU
  if (d > Math.PI) d -= TAU
  if (d < -Math.PI) d += TAU
  return d
}

// Konvexe Huelle (Monotone-Kette) fuer Punktmengen in der x/z-Ebene.
export function convexHull(points) {
  const pts = points.map(p => ({ x: p.x, z: p.z })).sort((a, b) => (a.x - b.x) || (a.z - b.z))
  if (pts.length <= 2) return pts
  const cross = (o, a, b) => (a.x - o.x) * (b.z - o.z) - (a.z - o.z) * (b.x - o.x)
  const lower = []
  for (const p of pts) {
    while (lower.length >= 2 && cross(lower[lower.length - 1], lower[lower.length - 2], p) <= 1e-9) lower.pop()
    lower.push(p)
  }
  const upper = []
  for (let i = pts.length - 1; i >= 0; i--) {
    const p = pts[i]
    while (upper.length >= 2 && cross(upper[upper.length - 1], upper[upper.length - 2], p) <= 1e-9) upper.pop()
    upper.push(p)
  }
  lower.pop()
  upper.pop()
  return lower.concat(upper)
}
