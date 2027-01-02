// Rampensystem: Hoehenprofile, Kurvengeometrie, Steigungsgrenzen und
// Validierung von Ebenenverbindungen. Reine Datenlogik ohne Three.js/DOM.
import { layerElevation, polylineLength, distance2 } from './network-types.js'
import { getLaneSurface } from './width-model.js'

export const RAMP_LIMITS = Object.freeze({
  maxSlope: 0.16,        // erstrebenswerte Obergrenze fuer erzeugte Rampen
  hardMaxSlope: 0.20,    // harte Obergrenze fuer Validierung
  minLaneWidth: 2.25,    // m, Mindestspurbreite
  maxHeightGap: 0.75,    // m, zulaessiger Hoehensprung an Spurenubergaben
})

export function normalizeDir(dir, fallback = { x: 1, z: 0 }) {
  if (!dir) return { ...fallback }
  const len = Math.hypot(dir.x, dir.z)
  if (!(len > 1e-9)) return { ...fallback }
  return { x: dir.x / len, z: dir.z / len }
}

export function cubicBezierPoint(p0, c1, c2, p3, t) {
  const u = 1 - t
  const a = u * u * u
  const b = 3 * u * u * t
  const c = 3 * u * t * t
  const d = t * t * t
  return {
    x: a * p0.x + b * c1.x + c * c2.x + d * p3.x,
    z: a * p0.z + b * c1.z + c * c2.z + d * p3.z,
  }
}

// Kubische Bezier-Polylinie mit exakten Start-/Endpunkten. Die Tangenten an
// Start und Ende werden ueber die Griffpunkte vorgegeben, damit Spuren
// stetig an Aisles oder Kreuzungen anschliessen.
export function createBezierPath({ start, end, startDir, endDir, startHandle = 18, endHandle = 18, steps = 10, bulgeDir = null, bulge = 0 }) {
  const sd = normalizeDir(startDir, { x: end.x - start.x, z: end.z - start.z })
  const ed = normalizeDir(endDir, { x: end.x - start.x, z: end.z - start.z })
  const bx = bulgeDir ? bulgeDir.x * bulge : 0
  const bz = bulgeDir ? bulgeDir.z * bulge : 0
  const c1 = { x: start.x + sd.x * startHandle + bx, z: start.z + sd.z * startHandle + bz }
  const c2 = { x: end.x - ed.x * endHandle + bx, z: end.z - ed.z * endHandle + bz }
  const n = Math.max(4, Math.min(48, Math.round(steps)))
  const polyline = []
  for (let i = 0; i <= n; i++) {
    const t = i / n
    const p = cubicBezierPoint(start, c1, c2, end, t)
    if (i === 0) polyline.push({ x: start.x, z: start.z })
    else if (i === n) polyline.push({ x: end.x, z: end.z })
    else polyline.push(p)
  }
  return { polyline, length: polylineLength(polyline), chordLength: distance2(start, end), startDir: sd, endDir: ed }
}

// Sucht eine ausreichend lange Kurve fuer eine Rampe mit vorgegebenem
// Hoehenunterschied. Laengere Griffpunkte erhoehen die Fahrlaenge und senken
// die Steigung, ohne die Endpunkte zu veraendern.
export function fitRampCurve({ start, end, startDir, endDir, rise, maxSlope = 0.14, minHandle = 8, maxHandle = 60, steps = 12, bulgeDir = null, bulge = 0 }) {
  const needed = Math.abs(rise) / Math.max(0.01, maxSlope)
  let handle = minHandle
  let path = null
  for (let i = 0; i < 24; i++) {
    path = createBezierPath({ start, end, startDir, endDir, startHandle: handle, endHandle: handle, steps, bulgeDir, bulge })
    if (path.length >= needed) return { ...path, handle }
    handle = Math.min(maxHandle, handle * 1.14 + 1)
  }
  const fallback = path || createBezierPath({ start, end, startDir, endDir, startHandle: maxHandle, endHandle: maxHandle, steps, bulgeDir, bulge })
  return { ...fallback, handle: maxHandle, tooSteep: fallback.length < needed }
}

// Setzt das Hoehenprofil einer Rampe. startY/endY werden explizit gesetzt;
// die Spur erhaelt damit einen kontinuierlichen linearen Hoehenverlauf.
export function setRampElevation(lane, startY, endY) {
  if (!lane || typeof lane.setElevation !== 'function') throw new Error('setRampElevation: Spur erforderlich')
  lane.setElevation(startY, endY)
  return { laneId: lane.id, startY, endY, rise: endY - startY, slope: Math.abs(endY - startY) / Math.max(1e-6, lane.length) }
}

export function rampMetrics(lane) {
  if (!lane) return null
  const startY = Number.isFinite(lane.startY) ? lane.startY : layerElevation(lane.layer)
  const endY = Number.isFinite(lane.endY) ? lane.endY : startY
  const length = lane.length || polylineLength(lane.polyline || [])
  const rise = endY - startY
  const slope = Math.abs(rise) / Math.max(1e-6, length)
  return {
    laneId: lane.id,
    layer: lane.layer,
    length,
    startY,
    endY,
    rise,
    slope,
    sloped: Math.abs(rise) > 0.01,
  }
}

// Prueft alle Hoehenuebergaenge des Netzes (Rampen und Ebenenverbindungen).
export function validateRampSystem(network) {
  const lanes = network.getAllLanes ? network.getAllLanes() : [...network.lanes.values()]
  const connections = network.getAllConnections ? network.getAllConnections() : [...network.connections.values()]
  const laneById = new Map(lanes.map(l => [l.id, l]))
  const issues = []
  const ramps = []
  for (const lane of lanes) {
    const m = rampMetrics(lane)
    if (!Number.isFinite(lane.startY) || !Number.isFinite(lane.endY)) {
      issues.push({ code: 'INVALID_ELEVATION', laneId: lane.id, message: 'Hoehenwerte muessen endlich sein' })
      continue
    }
    if (m.sloped) {
      ramps.push(m)
      if (m.slope > RAMP_LIMITS.hardMaxSlope + 1e-9) {
        issues.push({ code: 'SLOPE_TOO_STEEP', laneId: lane.id, slope: m.slope, message: 'Steigung ' + (m.slope * 100).toFixed(1) + '% ueber ' + (RAMP_LIMITS.hardMaxSlope * 100) + '%' })
      }
    }
  }
  for (const conn of connections) {
    if (conn.kind !== 'successor' && conn.kind !== 'layerTransition') continue
    const from = laneById.get(conn.fromLaneId)
    const to = laneById.get(conn.toLaneId)
    if (!from || !to) continue
    const gap = Math.abs((from.endY ?? 0) - (to.startY ?? 0))
    if (gap > RAMP_LIMITS.maxHeightGap + 1e-9) {
      issues.push({ code: 'ELEVATION_DISCONTINUITY', connectionId: conn.id, fromLaneId: from.id, toLaneId: to.id, gap, message: 'Hoehensprung ' + gap.toFixed(2) + ' m an ' + conn.id })
    }
    if (conn.kind === 'layerTransition') {
      const expectedFrom = from.endY ?? layerElevation(from.layer)
      const expectedTo = to.startY ?? layerElevation(to.layer)
      if (expectedFrom - expectedTo > RAMP_LIMITS.maxHeightGap) {
        issues.push({ code: 'ELEVATION_DISCONTINUITY', connectionId: conn.id, message: 'Rampenende liegt unter Zielniveau' })
      }
    }
  }
  return {
    valid: issues.length === 0,
    issues,
    ramps,
    rampCount: ramps.length,
    layerTransitions: connections.filter(c => c.kind === 'layerTransition').length,
    layers: [...new Set(lanes.map(l => l.layer))].sort((a, b) => a - b),
  }
}

// Liefert 3D-Punkte einer Rampe (Polylinie mit kontinuierlichem y).
// G1-A2b: Optionales widthModel liefert laneWidth/widthProfile aus width-v1;
// ohne Modell bleibt das Legacy-Feld lane.width ?? null unveraendert.
// Das Hoehenmodell (G2) wird hier nicht umgestellt.
export function rampGeometry3D(lane, options = {}) {
  if (!lane) return null
  const pts = Array.isArray(lane.polyline) && lane.polyline.length >= 2 ? lane.polyline : [lane.start, lane.end]
  const len = lane.length || polylineLength(pts)
  let travelled = 0
  const points = []
  for (let i = 0; i < pts.length; i++) {
    if (i > 0) travelled += distance2(pts[i - 1], pts[i])
    const t = len > 1e-9 ? travelled / len : 0
    points.push({ x: pts[i].x, y: (lane.startY ?? 0) + ((lane.endY ?? lane.startY ?? 0) - (lane.startY ?? 0)) * t, z: pts[i].z })
  }
  const base = {
    laneId: lane.id,
    laneWidth: lane.width ?? null,
    startY: lane.startY,
    endY: lane.endY,
    slope: Math.abs((lane.endY ?? 0) - (lane.startY ?? 0)) / Math.max(1e-6, len),
    points,
  }
  const widthModel = options && options.widthModel ? options.widthModel : null
  if (!widthModel) return base
  const surface = getLaneSurface(widthModel, lane.id)
  if (!surface) throw new Error('rampGeometry3D: WidthModel liefert keine Spurbreite fuer "' + lane.id + '"')
  return {
    ...base,
    laneWidth: surface.maxWidthM,
    widthMinM: surface.minWidthM,
    widthMaxM: surface.maxWidthM,
    widthResolved: surface.resolved,
    widthProvenance: surface.provenance,
    widthProfile: surface.stations.map(st => ({
      s: st.s,
      leftHalfWidthM: st.leftHalfWidthM,
      rightHalfWidthM: st.rightHalfWidthM,
      widthM: st.leftHalfWidthM + st.rightHalfWidthM,
    })),
  }
}
