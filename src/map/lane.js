// Lane: eine gerichtete Fahrspur. Sie kennt ihre Geometrie, Fahrtrichtung,
// Vorgaenger/Nachfolger und - bei internen Spuren - ihre Kreuzung.
import {
  ALL_MANEUVERS,
  TRAVEL_DIRECTIONS,
  assertPoint,
  assertValidLayer,
  directionBetween,
  distance2,
  isFiniteNumber,
  isLaneType,
  layerElevation,
  isManeuver,
  polylineLength,
} from './network-types.js'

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

export class Lane {
  constructor(def = {}) {
    if (typeof def.id !== 'string' || !def.id.trim()) throw new Error('Lane: eindeutige ID erforderlich')
    if (typeof def.roadId !== 'string' || !def.roadId.trim()) throw new Error('Lane ' + def.id + ': roadId erforderlich')
    assertPoint(def.start, 'Lane ' + def.id + ' start')
    assertPoint(def.end, 'Lane ' + def.id + ' end')
    if (!isLaneType(def.type)) throw new Error('Lane ' + def.id + ': ungueltiger Spurtyp "' + def.type + '"')
    if (!isFiniteNumber(def.speedLimit) || def.speedLimit <= 0) {
      throw new Error('Lane ' + def.id + ': Geschwindigkeitslimit muss > 0 sein')
    }
    assertValidLayer(def.layer, 'Lane ' + def.id + ' layer')
    const maneuvers = Array.isArray(def.maneuvers) ? [...new Set(def.maneuvers)] : []
    for (const m of maneuvers) {
      if (!isManeuver(m)) throw new Error('Lane ' + def.id + ': ungueltiges Fahrmanoever "' + m + '"')
    }
    if (def.travel !== undefined && def.travel !== null && !Object.values(TRAVEL_DIRECTIONS).includes(def.travel)) {
      throw new Error('Lane ' + def.id + ': ungueltige travel-Richtung "' + def.travel + '"')
    }
    const surfaceSpec = optionalSpecObject(def.surfaceSpec, 'Lane ' + def.id + ' surfaceSpec')

    this.id = def.id
    this.roadId = def.roadId
    this.index = Number.isInteger(def.index) ? def.index : 0
    this.travel = def.travel ?? null
    this.type = def.type
    this.speedLimit = def.speedLimit
    this.maneuvers = maneuvers
    this.intersectionId = def.intersectionId ?? null
    this.layer = def.layer
    const defaultY = layerElevation(def.layer)
    this.startY = def.startY !== undefined ? def.startY : defaultY
    this.endY = def.endY !== undefined ? def.endY : this.startY
    if (!isFiniteNumber(this.startY) || !isFiniteNumber(this.endY)) {
      throw new Error('Lane ' + def.id + ': startY/endY muessen endliche Zahlen sein')
    }
    this.isInternal = !!def.intersectionId
    this.start = { x: def.start.x, z: def.start.z }
    this.end = { x: def.end.x, z: def.end.z }
    this.polyline = []
    this.direction = { x: 0, z: 1 }
    this.length = 0
    this.setGeometry(def.start, def.end, def.polyline)
    this.stopPosition = def.stopPosition ? { x: def.stopPosition.x, z: def.stopPosition.z } : { ...this.end }
    this.predecessors = []
    this.successors = []
    // Optionale Herkunft interner Spuren (nur Metadaten, keine Rueckreferenzen).
    this.fromLaneId = def.fromLaneId ?? null
    this.toLaneId = def.toLaneId ?? null
    this.maneuver = def.maneuver ?? null
    if (surfaceSpec !== undefined) this.surfaceSpec = surfaceSpec
  }

  // Setzt Start, Ende und optionale Stuetzpunkte neu und berechnet Laenge
  // sowie Fahrtrichtung. Wird beim Zuschneiden an Kreuzungen aufgerufen.
  setGeometry(start, end, polyline) {
    assertPoint(start, 'Lane ' + this.id + ' start')
    assertPoint(end, 'Lane ' + this.id + ' end')
    const dir = directionBetween(start, end)
    if (!dir) throw new Error('Lane ' + this.id + ': Start und Ende duerfen nicht zusammenfallen')
    const pts = Array.isArray(polyline) && polyline.length >= 2
      ? polyline.map(p => ({ x: p.x, z: p.z }))
      : [{ x: start.x, z: start.z }, { x: end.x, z: end.z }]
    for (const p of pts) assertPoint(p, 'Lane ' + this.id + ' polyline')
    this.start = { x: start.x, z: start.z }
    this.end = { x: end.x, z: end.z }
    this.polyline = pts
    const len = polylineLength(pts)
    this.length = len > 0 ? len : distance2(start, end)
    this.direction = dir
  }

  // Abstand vom Spurende bis zur Halteposition (0, wenn die Halteposition
  // direkt am Spurende liegt).
  setStopPosition(point) {
    assertPoint(point, 'Lane ' + this.id + ' stopPosition')
    this.stopPosition = { x: point.x, z: point.z }
  }

  // Setzt die Hoehe am Spurenstart und -ende (Rampenprofil).
  setElevation(startY, endY = startY) {
    if (!isFiniteNumber(startY) || !isFiniteNumber(endY)) throw new Error('Lane ' + this.id + ': ungueltige Hoehenwerte')
    this.startY = startY
    this.endY = endY
  }

  // Kontinuierliche Hoehe an der Bogenlaenge s (linear entlang der Spur).
  elevationAt(s) {
    const len = this.length > 1e-9 ? this.length : 1
    const t = Math.max(0, Math.min(1, s / len))
    return this.startY + (this.endY - this.startY) * t
  }

  get rise() { return this.endY - this.startY }
  get slope() { return Math.abs(this.endY - this.startY) / Math.max(1e-6, this.length) }

  hasManeuver(maneuver) {
    return this.maneuvers.includes(maneuver)
  }

  addManeuver(maneuver) {
    if (!ALL_MANEUVERS.includes(maneuver)) throw new Error('Lane ' + this.id + ': ungueltiges Fahrmanoever "' + maneuver + '"')
    if (!this.maneuvers.includes(maneuver)) this.maneuvers.push(maneuver)
  }

  toJSON() {
    const json = {
      id: this.id,
      roadId: this.roadId,
      index: this.index,
      travel: this.travel,
      start: { ...this.start },
      end: { ...this.end },
      direction: { ...this.direction },
      length: this.length,
      type: this.type,
      speedLimit: this.speedLimit,
      maneuvers: [...this.maneuvers],
      predecessors: [...this.predecessors],
      successors: [...this.successors],
      intersectionId: this.intersectionId,
      stopPosition: { ...this.stopPosition },
      layer: this.layer,
      startY: this.startY,
      endY: this.endY,
      isInternal: this.isInternal,
      polyline: this.polyline.map(p => ({ ...p })),
      fromLaneId: this.fromLaneId,
      toLaneId: this.toLaneId,
      maneuver: this.maneuver,
    }
    if (this.surfaceSpec !== undefined) json.surfaceSpec = cloneSpec(this.surfaceSpec)
    return json
  }
}
