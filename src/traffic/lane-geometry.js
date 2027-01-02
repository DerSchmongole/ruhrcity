// Geometrie-Cache fuer Fahrspuren: Laengen, Stuetzpunkte, Abtastung,
// Hoehenprofil (y) und Kruemmungsgrenzen. Reine Datenlogik ohne Three.js/DOM.

export function buildLaneInfo(lane) {
  const points = Array.isArray(lane.polyline) && lane.polyline.length >= 2
    ? lane.polyline.map(p => ({ x: p.x, z: p.z }))
    : [{ x: lane.start.x, z: lane.start.z }, { x: lane.end.x, z: lane.end.z }]
  const cumulative = [0]
  let total = 0
  for (let i = 0; i < points.length - 1; i++) {
    total += Math.hypot(points[i + 1].x - points[i].x, points[i + 1].z - points[i].z)
    cumulative.push(total)
  }
  const length = total > 1e-6 ? total : Math.max(1e-6, lane.length || 0)
  const startY = Number.isFinite(lane.startY) ? lane.startY : null
  const endY = Number.isFinite(lane.endY) ? lane.endY : startY
  return {
    laneId: lane.id,
    layer: lane.layer,
    points,
    cumulative,
    length,
    startY,
    endY,
    rise: startY !== null && endY !== null ? endY - startY : 0,
    slope: startY !== null && endY !== null ? Math.abs(endY - startY) / Math.max(1e-6, length) : 0,
    minX: Math.min(...points.map(p => p.x)),
    maxX: Math.max(...points.map(p => p.x)),
    minZ: Math.min(...points.map(p => p.z)),
    maxZ: Math.max(...points.map(p => p.z)),
  }
}

// Liefert Punkt und Richtung an der Bogenlaenge s (Meter vom Spurenstart).
export function sampleLaneInfo(info, s) {
  const pts = info.points
  const len = info.length
  const clamped = s <= 0 ? 0 : s >= len ? len : s
  let i = 0
  while (i < pts.length - 2 && info.cumulative[i + 1] < clamped) i++
  const a = pts[i]
  const b = pts[i + 1] || pts[i]
  const segLen = Math.max(1e-9, (info.cumulative[i + 1] ?? len) - info.cumulative[i])
  const t = Math.max(0, Math.min(1, (clamped - info.cumulative[i]) / segLen))
  const dx = b.x - a.x
  const dz = b.z - a.z
  const dl = Math.hypot(dx, dz) || 1
  let y = 0
  if (Number.isFinite(info.startY)) {
    y = info.startY + ((info.endY ?? info.startY) - info.startY) * (clamped / len)
  }
  return {
    x: a.x + dx * t,
    y,
    z: a.z + dz * t,
    dirX: dx / dl,
    dirZ: dz / dl,
    s: clamped,
  }
}

// Projiziert einen Punkt auf die Spur; liefert Abstand und Bogenlaenge s.
export function projectOnLaneInfo(info, point) {
  const pts = info.points
  let best = { distance: Infinity, s: 0, x: 0, z: 0 }
  for (let i = 0; i < pts.length - 1; i++) {
    const a = pts[i]
    const b = pts[i + 1]
    const dx = b.x - a.x
    const dz = b.z - a.z
    const len2 = dx * dx + dz * dz
    let t = len2 > 1e-12 ? ((point.x - a.x) * dx + (point.z - a.z) * dz) / len2 : 0
    t = t < 0 ? 0 : t > 1 ? 1 : t
    const px = a.x + dx * t
    const pz = a.z + dz * t
    const d = Math.hypot(point.x - px, point.z - pz)
    if (d < best.distance) {
      const segLen = Math.hypot(dx, dz)
      best = { distance: d, s: info.cumulative[i] + t * segLen, x: px, z: pz }
    }
  }
  if (Number.isFinite(info.startY)) {
    best.y = info.startY + ((info.endY ?? info.startY) - info.startY) * (best.s / Math.max(1e-6, info.length))
  } else {
    best.y = 0
  }
  return best
}

// Maximale Kruemmung einer Spur aus den Richtungsaenderungen an den
// Stuetzpunkten; daraus folgt eine konservative Kurvengeschwindigkeit.
export function computeCurveSpeedCap(info, lateralAccelMax = 3.0) {
  const pts = info.points
  if (pts.length < 3) return Infinity
  let maxCurvature = 0
  for (let i = 1; i < pts.length - 1; i++) {
    const ax = pts[i].x - pts[i - 1].x
    const az = pts[i].z - pts[i - 1].z
    const bx = pts[i + 1].x - pts[i].x
    const bz = pts[i + 1].z - pts[i].z
    const la = Math.hypot(ax, az)
    const lb = Math.hypot(bx, bz)
    if (la < 1e-6 || lb < 1e-6) continue
    const cos = Math.max(-1, Math.min(1, (ax * bx + az * bz) / (la * lb)))
    const turn = Math.acos(cos)
    const ds = (la + lb) / 2
    const curvature = turn / ds
    if (curvature > maxCurvature) maxCurvature = curvature
  }
  if (maxCurvature < 1e-5) return Infinity
  return Math.sqrt(lateralAccelMax / maxCurvature)
}

export function buildLaneGeometryCache(network) {
  const infos = new Map()
  for (const lane of network.getAllLanes()) {
    const info = buildLaneInfo(lane)
    info.curveSpeedCap = computeCurveSpeedCap(info, 3.0)
    infos.set(lane.id, info)
  }
  return infos
}

export function laneSample(infos, laneId, s) {
  const info = infos.get(laneId)
  if (!info) return { x: 0, y: 0, z: 0, dirX: 1, dirZ: 0 }
  return sampleLaneInfo(info, s)
}

export function laneProject(infos, laneId, point) {
  const info = infos.get(laneId)
  if (!info) return null
  return projectOnLaneInfo(info, point)
}

export function smoothStep(t) {
  const c = Math.max(0, Math.min(1, t))
  return c * c * (3 - 2 * c)
}

export function lerpPoint(a, b, t) {
  const out = { x: a.x + (b.x - a.x) * t, z: a.z + (b.z - a.z) * t }
  if (Number.isFinite(a.y) || Number.isFinite(b.y)) out.y = (a.y || 0) + ((b.y || 0) - (a.y || 0)) * t
  return out
}

// Minimaler Abstand zweier Polylinien (fuer Konfliktbereiche in Kreuzungen).
export function polylinesWithin(polyA, polyB, threshold) {
  const limit2 = threshold * threshold
  for (let i = 0; i < polyA.length - 1; i++) {
    const a1 = polyA[i]
    const a2 = polyA[i + 1]
    for (let j = 0; j < polyB.length - 1; j++) {
      const b1 = polyB[j]
      const b2 = polyB[j + 1]
      // Schnelle Bounding-Box-Vorpruefung je Segmentpaar.
      const aMinX = Math.min(a1.x, a2.x) - threshold
      const aMaxX = Math.max(a1.x, a2.x) + threshold
      const bMinX = Math.min(b1.x, b2.x)
      const bMaxX = Math.max(b1.x, b2.x)
      if (bMinX > aMaxX || bMaxX < aMinX) continue
      const aMinZ = Math.min(a1.z, a2.z) - threshold
      const aMaxZ = Math.max(a1.z, a2.z) + threshold
      const bMinZ = Math.min(b1.z, b2.z)
      const bMaxZ = Math.max(b1.z, b2.z)
      if (bMinZ > aMaxZ || bMaxZ < aMinZ) continue
      if (pointSegmentDist2(a1, b1, b2) <= limit2) return true
      if (pointSegmentDist2(a2, b1, b2) <= limit2) return true
      if (pointSegmentDist2(b1, a1, a2) <= limit2) return true
      if (pointSegmentDist2(b2, a1, a2) <= limit2) return true
      if (segmentsCross(a1, a2, b1, b2)) return true
    }
  }
  return false
}

function pointSegmentDist2(p, a, b) {
  const dx = b.x - a.x
  const dz = b.z - a.z
  const len2 = dx * dx + dz * dz
  let t = len2 > 1e-12 ? ((p.x - a.x) * dx + (p.z - a.z) * dz) / len2 : 0
  t = t < 0 ? 0 : t > 1 ? 1 : t
  const px = a.x + dx * t
  const pz = a.z + dz * t
  const ex = p.x - px
  const ez = p.z - pz
  return ex * ex + ez * ez
}

function cross(a, b, c) {
  return (b.x - a.x) * (c.z - a.z) - (b.z - a.z) * (c.x - a.x)
}

function segmentsCross(a, b, c, d) {
  const d1 = cross(a, b, c)
  const d2 = cross(a, b, d)
  const d3 = cross(c, d, a)
  const d4 = cross(c, d, b)
  return ((d1 > 0 && d2 < 0) || (d1 < 0 && d2 > 0)) && ((d3 > 0 && d4 < 0) || (d3 < 0 && d4 > 0))
}
