// Intersection: beschreibt eine Kreuzung (Knoten, Template-Typ, Radius,
// Zufahrten und erzeugte interne Spuren) ohne die Generierungslogik zu enthalten.
import { assertPoint, assertValidLayer, isFiniteNumber, isIntersectionType } from './network-types.js'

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
  }

  addApproach(approach) {
    this.approaches.push(approach)
    return approach
  }

  toJSON() {
    return {
      id: this.id,
      nodeId: this.nodeId,
      x: this.x,
      z: this.z,
      layer: this.layer,
      type: this.type,
      radius: this.radius,
      approaches: this.approaches.map(a => ({ ...a, armDir: { ...a.armDir } })),
      internalLaneIds: [...this.internalLaneIds],
      connectionIds: [...this.connectionIds],
    }
  }
}
