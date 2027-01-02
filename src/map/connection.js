// Connection: gerichtete logische Verbindung zwischen zwei Fahrspuren.
// kind 'successor' = normale Fortsetzung, 'laneChange' = Spurwechsel,
// 'layerTransition' = Ebenenwechsel. Jede Verbindung traegt eine Ebene.
import {
  CONNECTION_KIND_LIST,
  MANEUVERS,
  assertValidLayer,
  isManeuver,
} from './network-types.js'

export class Connection {
  constructor(def = {}) {
    if (typeof def.id !== 'string' || !def.id.trim()) throw new Error('Connection: eindeutige ID erforderlich')
    if (typeof def.fromLaneId !== 'string' || !def.fromLaneId.trim()) throw new Error('Connection ' + def.id + ': fromLaneId erforderlich')
    if (typeof def.toLaneId !== 'string' || !def.toLaneId.trim()) throw new Error('Connection ' + def.id + ': toLaneId erforderlich')
    if (def.fromLaneId === def.toLaneId) throw new Error('Connection ' + def.id + ': Selbstverbindung ist ungueltig')
    if (!CONNECTION_KIND_LIST.includes(def.kind)) throw new Error('Connection ' + def.id + ': ungueltige Art "' + def.kind + '"')
    if (def.maneuver !== undefined && def.maneuver !== null && !isManeuver(def.maneuver)) {
      throw new Error('Connection ' + def.id + ': ungueltiges Manoever "' + def.maneuver + '"')
    }
    assertValidLayer(def.layer, 'Connection ' + def.id + ' layer')
    assertValidLayer(def.fromLayer, 'Connection ' + def.id + ' fromLayer')
    assertValidLayer(def.toLayer, 'Connection ' + def.id + ' toLayer')
    if (def.kind === 'layerTransition' && def.fromLayer === def.toLayer) {
      throw new Error('Connection ' + def.id + ': Ebenenwechsel braucht unterschiedliche Ebenen')
    }
    if (def.kind !== 'layerTransition' && def.fromLayer !== def.toLayer) {
      throw new Error('Connection ' + def.id + ': unterschiedliche Ebenen erfordern kind "layerTransition"')
    }

    this.id = def.id
    this.fromLaneId = def.fromLaneId
    this.toLaneId = def.toLaneId
    this.kind = def.kind
    this.maneuver = def.maneuver ?? (def.kind === 'laneChange' ? MANEUVERS.LANE_CHANGE : def.kind === 'layerTransition' ? MANEUVERS.LAYER_TRANSITION : null)
    this.intersectionId = def.intersectionId ?? null
    this.fromLayer = def.fromLayer
    this.toLayer = def.toLayer
    this.layer = def.fromLayer
  }

  get isLayerTransition() {
    return this.kind === 'layerTransition'
  }

  get isLaneChange() {
    return this.kind === 'laneChange'
  }

  // Verbindungen, die eine fortlaufende Fahrt darstellen (kein Spurwechsel).
  get isLongitudinal() {
    return this.kind === 'successor' || this.kind === 'layerTransition'
  }

  toJSON() {
    return {
      id: this.id,
      fromLaneId: this.fromLaneId,
      toLaneId: this.toLaneId,
      kind: this.kind,
      maneuver: this.maneuver,
      intersectionId: this.intersectionId,
      fromLayer: this.fromLayer,
      toLayer: this.toLayer,
      layer: this.layer,
    }
  }
}
