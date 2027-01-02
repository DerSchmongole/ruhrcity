// Intersection: beschreibt eine Kreuzung (Knoten, Template-Typ, Radius,
// Zufahrten und erzeugte interne Spuren) ohne die Generierungslogik zu enthalten.
import { assertPoint, assertValidLayer, isFiniteNumber, isIntersectionType } from './network-types.js'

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

export class Intersection {
  constructor(def = {}) {
    if (typeof def.id !== 'string' || !def.id.trim()) throw new Error('Intersection: eindeutige ID erforderlich')
    if (typeof def.nodeId !== 'string' || !def.nodeId.trim()) throw new Error('Intersection ' + def.id + ': nodeId erforderlich')
    assertPoint(def, 'Intersection ' + def.id)
    assertValidLayer(def.layer, 'Intersection ' + def.id + ' layer')
    if (!isIntersectionType(def.type)) throw new Error('Intersection ' + def.id + ': ungueltiger Template-Typ "' + def.type + '"')
    if (!isFiniteNumber(def.radius) || def.radius <= 0) {
      throw new Error('Intersection ' + def.id + ': Radius muss > 0 sein')
    }
    const surfaceSpec = optionalSpecObject(def.surfaceSpec, 'Intersection ' + def.id + ' surfaceSpec')

    this.id = def.id
    this.nodeId = def.nodeId
    this.x = def.x
    this.z = def.z
    this.layer = def.layer
    this.type = def.type
    this.radius = def.radius
    this.options = def.options ? { ...def.options } : {}
    this.approaches = []
    this.internalLaneIds = []
    this.connectionIds = []
    if (surfaceSpec !== undefined) this.surfaceSpec = surfaceSpec
  }

  addApproach(approach) {
    this.approaches.push(approach)
    return approach
  }

  toJSON() {
    const json = {
      id: this.id,
      nodeId: this.nodeId,
      x: this.x,
      z: this.z,
      layer: this.layer,
      type: this.type,
      radius: this.radius,
      options: { ...this.options },
      approaches: this.approaches.map(a => ({ ...a, armDir: { ...a.armDir } })),
      internalLaneIds: [...this.internalLaneIds],
      connectionIds: [...this.connectionIds],
    }
    if (this.surfaceSpec !== undefined) json.surfaceSpec = cloneSpec(this.surfaceSpec)
    return json
  }
}
