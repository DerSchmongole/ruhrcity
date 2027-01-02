// Node: raeumlicher Punkt im Strassennetz (Kreuzung oder Strassenende).
import { assertPoint, assertValidLayer } from './network-types.js'

export class Node {
  constructor(def = {}) {
    if (typeof def.id !== 'string' || !def.id.trim()) throw new Error('Node: eindeutige ID erforderlich')
    assertPoint(def, 'Node ' + def.id)
    assertValidLayer(def.layer, 'Node ' + def.id + ' layer')
    if (def.kind !== undefined && !['junction', 'end'].includes(def.kind)) {
      throw new Error('Node ' + def.id + ': ungueltige Art "' + def.kind + '"')
    }
    this.id = def.id
    this.x = def.x
    this.z = def.z
    this.layer = def.layer
    this.kind = def.kind || 'junction'
    this.intersectionId = null
  }

  get position() {
    return { x: this.x, z: this.z }
  }

  toJSON() {
    return {
      id: this.id,
      x: this.x,
      z: this.z,
      layer: this.layer,
      kind: this.kind,
      intersectionId: this.intersectionId,
    }
  }
}
