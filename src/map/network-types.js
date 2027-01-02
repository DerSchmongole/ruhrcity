// Grundtypen und kleine Geometrie-Helfer fuer das datenbasierte Strassennetz.
// Dieses Modul ist unabhaengig vom Legacy-Spiel, von Three.js und vom 38-m-Raster.

export const ROAD_TYPES = Object.freeze({
  MAIN: 'main',
  SIDE: 'side',
  RESIDENTIAL: 'residential',
  INDUSTRIAL: 'industrial',
  ACCESS: 'access',
  RAMP: 'ramp',
  PARKING: 'parking',
  UNDERGROUND: 'underground',
})

export const ROAD_TYPE_LIST = Object.freeze(Object.values(ROAD_TYPES))

// Standardwerte je Strassentyp. Breite wird aus Spuranzahl * Spurbreite abgeleitet,
// sofern beim Anlegen keine Breite angegeben wird.
export const ROAD_TYPE_INFO = Object.freeze({
  main: { label: 'Hauptstrasse', laneWidth: 3.5, speedLimit: 50 },
  side: { label: 'Nebenstrasse', laneWidth: 3.25, speedLimit: 40 },
  residential: { label: 'Wohnstrasse', laneWidth: 3.0, speedLimit: 30 },
  industrial: { label: 'Industriestrasse', laneWidth: 3.75, speedLimit: 40 },
  access: { label: 'Zufahrtsstrasse', laneWidth: 3.0, speedLimit: 30 },
  ramp: { label: 'Rampenstrasse', laneWidth: 3.5, speedLimit: 30 },
  parking: { label: 'Parkhausstrasse', laneWidth: 3.0, speedLimit: 20 },
  underground: { label: 'Unterirdische Strasse', laneWidth: 3.25, speedLimit: 40 },
})

export const LANE_TYPES = Object.freeze({
  STRAIGHT: 'straight',
  LEFT: 'left',
  RIGHT: 'right',
  COMBINED: 'combined',
  ENTRY: 'entry',
  EXIT: 'exit',
  RAMP: 'ramp',
  PARKING: 'parking',
})

export const LANE_TYPE_LIST = Object.freeze(Object.values(LANE_TYPES))

export const LANE_TYPE_LABELS = Object.freeze({
  straight: 'Geradeaus',
  left: 'Linksabbieger',
  right: 'Rechtsabbieger',
  combined: 'Kombinierte Abbiegespur',
  entry: 'Einfahrt',
  exit: 'Ausfahrt',
  ramp: 'Rampenspur',
  parking: 'Parkhausspur',
})

// Fahrmanoever einer Spur. 'laneChange' und 'layerTransition' sind Wechsel,
// keine Abbiegebewegungen im engeren Sinn.
export const MANEUVERS = Object.freeze({
  STRAIGHT: 'straight',
  LEFT: 'left',
  RIGHT: 'right',
  LANE_CHANGE: 'laneChange',
  LAYER_TRANSITION: 'layerTransition',
})

export const TURN_MANEUVERS = Object.freeze(['straight', 'left', 'right'])
export const ALL_MANEUVERS = Object.freeze(Object.values(MANEUVERS))

export const CONNECTION_KINDS = Object.freeze({
  SUCCESSOR: 'successor',
  LANE_CHANGE: 'laneChange',
  LAYER_TRANSITION: 'layerTransition',
})

export const CONNECTION_KIND_LIST = Object.freeze(Object.values(CONNECTION_KINDS))

export const TRAVEL_DIRECTIONS = Object.freeze({ FORWARD: 'forward', REVERSE: 'reverse' })

export const INTERSECTION_TYPES = Object.freeze({
  T_JUNCTION: 'tJunction',
  FOUR_WAY: 'fourWay',
  LARGE: 'largeIntersection',
  MULTI_TURN: 'turnIntersection',
  MULTI_WAY: 'multiWay',
  ROUNDABOUT: 'roundabout',
  RAMP_JUNCTION: 'rampJunction',
})

export const INTERSECTION_TYPE_LIST = Object.freeze(Object.values(INTERSECTION_TYPES))

export const INTERSECTION_LABELS = Object.freeze({
  tJunction: 'T-Kreuzung',
  fourWay: '4-Wege-Kreuzung',
  largeIntersection: 'Grosse mehrspurige Kreuzung',
  turnIntersection: 'Mehrspurige Abbiegekreuzung',
  multiWay: 'Mehrarmige Kreuzung',
  roundabout: 'Kreisverkehr',
  rampJunction: 'Rampenkreuzung',
})

// Globale Ebenenkennung: -2 optionales zweites Untergeschoss, -1 Untergeschoss,
// 0 Erdgeschoss, 1 Obergeschoss, 2+ weitere Ebenen. Nach oben offen.
export const MIN_LAYER = -2

export function isValidLayer(layer) {
  return Number.isInteger(layer) && layer >= MIN_LAYER
}

export function assertValidLayer(layer, context = 'layer') {
  if (!isValidLayer(layer)) {
    throw new Error(context + ': ungueltige Ebene "' + layer + '" (Integer >= ' + MIN_LAYER + ' erwartet)')
  }
}

// Rein darstellende Hoehe in Metern. Die Fahr-/Kollisionslogik nutzt diese
// Funktion nicht; sie dient nur der Visualisierung und spaeteren Rampenlogik.
export function layerElevation(layer) {
  assertValidLayer(layer)
  if (layer === -2) return -8
  if (layer === -1) return -4
  if (layer === 0) return 0
  if (layer === 1) return 5
  return 5 * layer
}

export function isRoadType(type) {
  return ROAD_TYPE_LIST.includes(type)
}

export function isLaneType(type) {
  return LANE_TYPE_LIST.includes(type)
}

export function isManeuver(value) {
  return ALL_MANEUVERS.includes(value)
}

export function isIntersectionType(type) {
  return INTERSECTION_TYPE_LIST.includes(type)
}

export function defaultLaneWidth(type) {
  return (ROAD_TYPE_INFO[type] || ROAD_TYPE_INFO.side).laneWidth
}

export function defaultSpeedLimit(type) {
  return (ROAD_TYPE_INFO[type] || ROAD_TYPE_INFO.side).speedLimit
}

export function isFiniteNumber(v) {
  return typeof v === 'number' && Number.isFinite(v)
}

export function assertPoint(p, context = 'point') {
  if (!p || !isFiniteNumber(p.x) || !isFiniteNumber(p.z)) {
    throw new Error(context + ': Punkt mit endlichen x/z-Werten erwartet')
  }
  return p
}

export function distance2(a, b) {
  return Math.hypot(a.x - b.x, a.z - b.z)
}

export function normalize2(x, z) {
  const len = Math.hypot(x, z)
  if (!(len > 1e-9)) return null
  return { x: x / len, z: z / len }
}

export function directionBetween(a, b) {
  return normalize2(b.x - a.x, b.z - a.z)
}

export function dot2(a, b) {
  return a.x * b.x + a.z * b.z
}

// Rechtsvektor zu einer Fahrtrichtung (x nach Osten, z nach Sueden im Bild).
export function rightOf(dir) {
  return { x: -dir.z, z: dir.x }
}

// Klassifiziert eine Abbiegung von fromDir (Fahrtrichtung am Knoten) nach outDir
// (Fahrtrichtung der Ausfahrt). Ergebnis: 'straight' | 'left' | 'right'.
export function classifyTurn(fromDir, outDir) {
  const f = normalize2(fromDir.x, fromDir.z)
  const o = normalize2(outDir.x, outDir.z)
  if (!f || !o) throw new Error('classifyTurn: Richtungsvektor ist null')
  const dot = dot2(f, o)
  if (dot >= 0.7) return MANEUVERS.STRAIGHT
  const right = rightOf(f)
  const side = dot2(o, right)
  return side > 0 ? MANEUVERS.RIGHT : MANEUVERS.LEFT
}

// Abstand eines Punktes zu einer Polylinie; liefert zusaetzlich den naechsten
// Punkt und die Bogenlaenge bis dorthin.
export function projectOnPolyline(point, polyline) {
  if (!Array.isArray(polyline) || polyline.length === 0) return null
  if (polyline.length === 1) return { x: polyline[0].x, z: polyline[0].z, distance: distance2(point, polyline[0]), s: 0 }
  let best = null
  let travelled = 0
  for (let i = 0; i < polyline.length - 1; i++) {
    const a = polyline[i]
    const b = polyline[i + 1]
    const dx = b.x - a.x
    const dz = b.z - a.z
    const len2 = dx * dx + dz * dz
    const len = Math.sqrt(len2)
    let t = len2 > 1e-12 ? ((point.x - a.x) * dx + (point.z - a.z) * dz) / len2 : 0
    t = Math.max(0, Math.min(1, t))
    const px = a.x + dx * t
    const pz = a.z + dz * t
    const d = Math.hypot(point.x - px, point.z - pz)
    if (!best || d < best.distance) {
      best = { x: px, z: pz, distance: d, s: travelled + len * t }
    }
    travelled += len
  }
  return best
}

export function polylineLength(polyline) {
  if (!Array.isArray(polyline) || polyline.length < 2) return 0
  let len = 0
  for (let i = 0; i < polyline.length - 1; i++) len += distance2(polyline[i], polyline[i + 1])
  return len
}
