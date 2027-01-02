// Road: beschreibt einen Strassenabschnitt zwischen Start- und Endpunkt.
// Die Strassenklasse kennt weder Fahrspuren noch Verbindungen; sie haelt nur
// die Strassendaten und die IDs der zugehoerigen Spuren.
import {
  ROAD_TYPES,
  assertPoint,
  assertValidLayer,
  defaultLaneWidth,
  defaultSpeedLimit,
  directionBetween,
  isFiniteNumber,
  isRoadType,
  normalize2,
} from './network-types.js'

const MIN_LANE_WIDTH = 2.25
const ROAD_HIERARCHIES = Object.freeze(['main', 'collector', 'local', 'access'])

function cloneSpec(value) {
  if (Array.isArray(value)) return value.map(cloneSpec)
  if (value && typeof value === 'object') {
    const out = {}
    for (const key of Object.keys(value)) out[key] = cloneSpec(value[key])
    return out
  }
  return value
}

function optionalSpecObject(value, context) {
  if (value === undefined) return undefined
  if (value === null || typeof value !== 'object' || Array.isArray(value)) {
    throw new Error(context + ': Objekt erforderlich')
  }
  return cloneSpec(value)
}

export class Road {
  constructor(def = {}) {
    if (typeof def.id !== 'string' || !def.id.trim()) throw new Error('Road: eindeutige ID erforderlich')
    assertPoint(def.start, 'Road ' + def.id + ' start')
    assertPoint(def.end, 'Road ' + def.id + ' end')
    const dir = directionBetween(def.start, def.end)
    if (!dir) throw new Error('Road ' + def.id + ': Start- und Endpunkt muessen verschieden sein')
    if (!isRoadType(def.type)) throw new Error('Road ' + def.id + ': ungueltiger Strassentyp "' + def.type + '"')
    if (!Number.isInteger(def.laneCount) || def.laneCount < 1) {
      throw new Error('Road ' + def.id + ': laneCount muss ein Integer >= 1 sein')
    }
    if (!def.oneWay && def.laneCount % 2 !== 0) {
      throw new Error('Road ' + def.id + ': zweispurige Richtungen brauchen eine gerade laneCount (1 pro Fahrtrichtung)')
    }
    assertValidLayer(def.layer, 'Road ' + def.id + ' layer')
    const speedLimit = def.speedLimit !== undefined ? def.speedLimit : defaultSpeedLimit(def.type)
    if (!isFiniteNumber(speedLimit) || speedLimit <= 0) {
      throw new Error('Road ' + def.id + ': Geschwindigkeitslimit muss > 0 sein')
    }
    const width = def.width !== undefined ? def.width : def.laneCount * defaultLaneWidth(def.type)
    if (!isFiniteNumber(width) || width <= 0) throw new Error('Road ' + def.id + ': Breite muss > 0 sein')
    if (width / def.laneCount < MIN_LANE_WIDTH) {
      throw new Error('Road ' + def.id + ': Breite ' + width + ' ergibt weniger als ' + MIN_LANE_WIDTH + ' m je Spur')
    }
    const hierarchy = def.hierarchy === undefined ? null : def.hierarchy
    if (hierarchy !== null && !ROAD_HIERARCHIES.includes(hierarchy)) {
      throw new Error('Road ' + def.id + ': ungueltige Hierarchie "' + hierarchy + '"')
    }
    const crossSectionSpec = optionalSpecObject(def.crossSectionSpec, 'Road ' + def.id + ' crossSectionSpec')

    this.id = def.id
    this.name = def.name || def.id
    this.start = { x: def.start.x, z: def.start.z }
    this.end = { x: def.end.x, z: def.end.z }
    this.type = def.type
    this.width = width
    this.laneCount = def.laneCount
    this.speedLimit = speedLimit
    this.oneWay = !!def.oneWay
    this.layer = def.layer
    this.hierarchy = hierarchy
    this.garageId = def.garageId ?? null
    this.startNodeId = def.startNodeId ?? null
    this.endNodeId = def.endNodeId ?? null
    this.laneIds = []
    this.length = Math.hypot(this.end.x - this.start.x, this.end.z - this.start.z)
    this.direction = { x: dir.x, z: dir.z }
    if (crossSectionSpec !== undefined) this.crossSectionSpec = crossSectionSpec
  }

  get laneWidth() {
    return this.width / this.laneCount
  }

  // Anzahl der Spuren in Fahrtrichtung start -> end.
  get forwardLaneCount() {
    if (this.oneWay) return this.laneCount
    return this.laneCount / 2
  }

  // Anzahl der Spuren in Fahrtrichtung end -> start.
  get reverseLaneCount() {
    return this.oneWay ? 0 : this.laneCount / 2
  }

  // Prueft, ob eine Fahrtrichtung auf dieser Strasse erlaubt ist.
  // Bei Einbahnstrassen ist nur die Richtung start -> end zulaessig.
  allowsDirection(direction) {
    const d = normalize2(direction.x, direction.z)
    if (!d) return false
    const along = d.x * this.direction.x + d.z * this.direction.z
    if (this.oneWay) return along > 0.7
    return Math.abs(along) > 0.7
  }

  isLayer(layer) {
    return this.layer === layer
  }

  toJSON() {
    const json = {
      id: this.id,
      name: this.name,
      start: { ...this.start },
      end: { ...this.end },
      type: this.type,
      width: this.width,
      laneCount: this.laneCount,
      speedLimit: this.speedLimit,
      oneWay: this.oneWay,
      layer: this.layer,
      hierarchy: this.hierarchy,
      garageId: this.garageId,
      startNodeId: this.startNodeId,
      endNodeId: this.endNodeId,
      laneIds: [...this.laneIds],
    }
    if (this.crossSectionSpec !== undefined) json.crossSectionSpec = cloneSpec(this.crossSectionSpec)
    return json
  }
}

export { ROAD_TYPES }
