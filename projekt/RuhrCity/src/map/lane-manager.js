// LaneManager: erzeugt und pflegt die Fahrspuren eines Strassennetzes.
// Er kennt Geometrie, Richtungen, Spurwechsel und Graphenabfragen, aber keine
// Kreuzungsgeometrie (die kommt vom IntersectionManager).
import {
  CONNECTION_KINDS,
  LANE_TYPES,
  MANEUVERS,
  ROAD_TYPES,
  TRAVEL_DIRECTIONS,
  directionBetween,
  distance2,
  dot2,
  normalize2,
  projectOnPolyline,
  rightOf,
} from './network-types.js'

const MIN_REMAINING_FOR_LANE_CHANGE = 10

function offsetPoint(point, right, offset) {
  return { x: point.x + right.x * offset, z: point.z + right.z * offset }
}

// Grundtyp einer Strassenspur ohne Kreuzungsmanoever.
function baseLaneTypeForRoad(road) {
  if (road.type === ROAD_TYPES.RAMP) return LANE_TYPES.RAMP
  if (road.type === ROAD_TYPES.PARKING) return LANE_TYPES.PARKING
  return LANE_TYPES.STRAIGHT
}

// Rechnet den Punkt an der Position s (Meter vom Start) auf der Polylinie aus.
function pointAtDistance(polyline, s) {
  if (!polyline.length) return null
  if (s <= 0) return { ...polyline[0] }
  let remaining = s
  for (let i = 0; i < polyline.length - 1; i++) {
    const a = polyline[i]
    const b = polyline[i + 1]
    const seg = distance2(a, b)
    if (seg <= 1e-9) continue
    if (remaining <= seg) {
      const t = remaining / seg
      return { x: a.x + (b.x - a.x) * t, z: a.z + (b.z - a.z) * t }
    }
    remaining -= seg
  }
  return { ...polyline[polyline.length - 1] }
}

export class LaneManager {
  constructor(network) {
    this.network = network
  }

  // Entfernt alle regulaeren Strassenspuren einer Strasse samt ihrer Verbindungen.
  removeRoadLanes(roadId) {
    const road = this.network.roads.get(roadId)
    if (!road) return
    const laneIds = [...road.laneIds]
    for (const laneId of laneIds) this.network.removeLane(laneId)
    road.laneIds.length = 0
  }

  // Legt die Fahrspuren einer Strasse neu an. Deterministische IDs:
  // <roadId>:f<i> fuer Fahrtrichtung start->end, <roadId>:r<i> fuer return.
  buildRoadLanes(road) {
    this.removeRoadLanes(road.id)
    const nF = road.forwardLaneCount
    const nR = road.reverseLaneCount
    const laneW = road.laneWidth
    const right = rightOf(road.direction)
    const layer = road.layer
    const baseType = baseLaneTypeForRoad(road)

    for (let i = 0; i < nF; i++) {
      const offset = road.oneWay
        ? (i - (road.laneCount - 1) / 2) * laneW
        : (i + 0.5) * laneW
      this.network._createLane({
        id: road.id + ':f' + i,
        roadId: road.id,
        index: i,
        travel: TRAVEL_DIRECTIONS.FORWARD,
        type: baseType,
        speedLimit: road.speedLimit,
        maneuvers: [MANEUVERS.STRAIGHT],
        layer,
        start: offsetPoint(road.start, right, offset),
        end: offsetPoint(road.end, right, offset),
      })
    }

    for (let i = 0; i < nR; i++) {
      const offset = -(i + 0.5) * laneW
      this.network._createLane({
        id: road.id + ':r' + i,
        roadId: road.id,
        index: i,
        travel: TRAVEL_DIRECTIONS.REVERSE,
        type: baseType,
        speedLimit: road.speedLimit,
        maneuvers: [MANEUVERS.STRAIGHT],
        layer,
        start: offsetPoint(road.end, right, offset),
        end: offsetPoint(road.start, right, offset),
      })
    }

    this.refreshRoadLaneGeometry(road)
  }

  // Schneidet die regulaeren Spuren an Kreuzungen bis zur Haltelinie zu.
  // Interne Spuren einer Kreuzung werden hier nicht angefasst.
  refreshRoadLaneGeometry(road) {
    const right = rightOf(road.direction)
    const laneW = road.laneWidth
    const startTrim = this._trimAtNode(road, 'start')
    const endTrim = this._trimAtNode(road, 'end')
    const maxTrim = Math.max(0, (road.length - 0.5) / 2)
    const trimStart = Math.min(startTrim, maxTrim)
    const trimEnd = Math.min(endTrim, maxTrim)

    const layerTransitionLanes = new Set()
    for (const connId of this.network.getRoadConnectionIds(road.id)) {
      const conn = this.network.connections.get(connId)
      if (conn && conn.kind === CONNECTION_KINDS.LAYER_TRANSITION) layerTransitionLanes.add(conn.fromLaneId)
    }

    for (const laneId of road.laneIds) {
      const lane = this.network.lanes.get(laneId)
      if (!lane) continue
      const forward = lane.travel === TRAVEL_DIRECTIONS.FORWARD
      let offset
      if (forward) {
        offset = road.oneWay
          ? (lane.index - (road.laneCount - 1) / 2) * laneW
          : (lane.index + 0.5) * laneW
      } else {
        offset = road.oneWay
          ? (lane.index - (road.laneCount - 1) / 2) * laneW
          : -(lane.index + 0.5) * laneW
      }
      const s0 = offsetPoint(road.start, right, offset)
      const s1 = offsetPoint(road.end, right, offset)
      if (forward) {
        const start = { x: s0.x + road.direction.x * trimStart, z: s0.z + road.direction.z * trimStart }
        const end = { x: s1.x - road.direction.x * trimEnd, z: s1.z - road.direction.z * trimEnd }
        lane.setGeometry(start, end)
        // Die Haltelinie liegt am Spurende vor der Kreuzung.
        lane.setStopPosition(end)
      } else {
        const start = { x: s1.x - road.direction.x * trimEnd, z: s1.z - road.direction.z * trimEnd }
        const end = { x: s0.x + road.direction.x * trimStart, z: s0.z + road.direction.z * trimStart }
        lane.setGeometry(start, end)
        lane.setStopPosition(end)
      }
      // Endet die Spur nicht mehr an einer Kreuzung, entfallen auch die dort
      // gesetzten Manoever/Spurtypen (z. B. nach removeIntersection).
      const endNodeId = forward ? road.endNodeId : road.startNodeId
      const endNode = endNodeId ? this.network.nodes.get(endNodeId) : null
      if (!endNode || !endNode.intersectionId) {
        this._resetRoadLane(lane, road, layerTransitionLanes.has(lane.id))
      }
    }
  }

  _resetRoadLane(lane, road, hasLayerTransition) {
    lane.type = baseLaneTypeForRoad(road)
    lane.maneuvers.length = 0
    lane.maneuvers.push(MANEUVERS.STRAIGHT)
    if (hasLayerTransition) lane.addManeuver(MANEUVERS.LAYER_TRANSITION)
    lane.maneuver = null
    lane.fromLaneId = null
    lane.toLaneId = null
  }

  _trimAtNode(road, endKey) {
    const nodeId = endKey === 'start' ? road.startNodeId : road.endNodeId
    if (!nodeId) return 0
    const node = this.network.nodes.get(nodeId)
    if (!node || !node.intersectionId) return 0
    const ix = this.network.intersections.get(node.intersectionId)
    if (!ix) return 0
    const stopOffset = ix.options && Number.isFinite(ix.options.stopOffset) ? ix.options.stopOffset : 1.0
    return ix.radius + stopOffset
  }

  // Entfernt alle Spurwechsel-Verbindungen einer Strasse und legt sie fuer
  // benachbarte Spuren gleicher Fahrtrichtung neu an (beide Richtungen).
  syncLaneChanges(roadId) {
    const road = this.network.roads.get(roadId)
    if (!road) return
    const own = new Set(road.laneIds)
    for (const connId of [...this.network.getRoadConnectionIds(road.id)]) {
      const conn = this.network.connections.get(connId)
      if (!conn || conn.kind !== CONNECTION_KINDS.LANE_CHANGE) continue
      if (own.has(conn.fromLaneId) || own.has(conn.toLaneId)) this.network.removeConnection(connId)
    }
    const groups = [
      road.laneIds.filter(id => this.network.lanes.get(id)?.travel === TRAVEL_DIRECTIONS.FORWARD)
        .sort((a, b) => this.network.lanes.get(a).index - this.network.lanes.get(b).index),
      road.laneIds.filter(id => this.network.lanes.get(id)?.travel === TRAVEL_DIRECTIONS.REVERSE)
        .sort((a, b) => this.network.lanes.get(a).index - this.network.lanes.get(b).index),
    ]
    for (const group of groups) {
      for (let i = 0; i < group.length - 1; i++) {
        const a = group[i]
        const b = group[i + 1]
        const layer = this.network.lanes.get(a).layer
        this.network.addConnection({
          id: road.id + ':lc:' + a.split(':').pop() + '-' + b.split(':').pop(),
          fromLaneId: a, toLaneId: b, kind: CONNECTION_KINDS.LANE_CHANGE,
          maneuver: MANEUVERS.LANE_CHANGE, layer, fromLayer: layer, toLayer: layer,
        })
        this.network.addConnection({
          id: road.id + ':lc:' + b.split(':').pop() + '-' + a.split(':').pop(),
          fromLaneId: b, toLaneId: a, kind: CONNECTION_KINDS.LANE_CHANGE,
          maneuver: MANEUVERS.LANE_CHANGE, layer, fromLayer: layer, toLayer: layer,
        })
      }
    }
  }

  getLanesForRoad(roadId) {
    const road = this.network.roads.get(roadId)
    if (!road) return []
    return road.laneIds.map(id => this.network.lanes.get(id)).filter(Boolean)
  }

  // Spuren, die in die Strasse hineinfahren (am uebergebenen Ende).
  getIncomingLanes(road, endKey) {
    const forward = endKey === 'end'
    return this.getLanesForRoad(road.id).filter(l => (l.travel === TRAVEL_DIRECTIONS.FORWARD) === forward)
  }

  // Spuren, die von der Strasse wegfahren (am uebergebenen Ende).
  getOutgoingLanes(road, endKey) {
    const forward = endKey === 'start'
    return this.getLanesForRoad(road.id).filter(l => (l.travel === TRAVEL_DIRECTIONS.FORWARD) === forward)
  }

  // Prueft logisch, ob eine Fahrtrichtung auf einer Strasse zulaessig ist.
  canTravelRoad(roadId, direction) {
    const road = this.network.roads.get(roadId)
    if (!road) return false
    return road.allowsDirection(direction)
  }

  // Prueft, ob eine Spur in Fahrtrichtung direction befahren werden darf.
  // Eine Einbahnstrasse erlaubt ausschliesslich ihre Vorwaertsrichtung.
  canEnterLane(laneId, direction) {
    const lane = this.network.lanes.get(laneId)
    if (!lane) return false
    const road = this.network.roads.get(lane.roadId)
    if (road && road.oneWay && lane.travel === TRAVEL_DIRECTIONS.REVERSE) return false
    const d = normalize2(direction.x, direction.z)
    if (!d) return false
    return dot2(d, lane.direction) > 0.5
  }

  samplePoint(laneId, s) {
    const lane = this.network.lanes.get(laneId)
    if (!lane) return null
    return pointAtDistance(lane.polyline, Math.max(0, Math.min(lane.length, s)))
  }

  // Spurwechsel nur zwischen musterhaften Nachbarspuren derselben Strasse,
  // gleicher Richtung und gleicher Ebene. Optional: nicht zu nah an der
  // Kreuzung (Restweg bis zum Spurende >= 10 m).
  canChangeLane(fromLaneId, toLaneId, options = {}) {
    const from = this.network.lanes.get(fromLaneId)
    const to = this.network.lanes.get(toLaneId)
    if (!from || !to) return false
    if (from.id === to.id) return false
    if (from.layer !== to.layer) return false
    if (from.isInternal || to.isInternal) {
      // Interne Spurwechsel (z. B. Kreisverkehr) nur zwischen Spuren derselben
      // Kreuzung und nur ueber eine explizite Spurwechselverbindung.
      if (!from.isInternal || !to.isInternal) return false
      if (from.intersectionId !== to.intersectionId) return false
    } else {
      if (from.roadId !== to.roadId) return false
      if (from.travel !== to.travel) return false
      if (Math.abs(from.index - to.index) !== 1) return false
    }
    const conn = [...this.network.connections.values()].find(c =>
      c.kind === CONNECTION_KINDS.LANE_CHANGE && c.fromLaneId === fromLaneId && c.toLaneId === toLaneId)
    if (!conn) return false
    if (options.position) {
      const proj = projectOnPolyline(options.position, from.polyline)
      if (!proj) return false
      const remaining = from.length - proj.s
      const minRemaining = options.minRemaining ?? MIN_REMAINING_FOR_LANE_CHANGE
      if (remaining < minRemaining) return false
    }
    return true
  }

  getLaneChangeTargets(laneId, options = {}) {
    const out = []
    for (const conn of this.network.connections.values()) {
      if (conn.kind !== CONNECTION_KINDS.LANE_CHANGE || conn.fromLaneId !== laneId) continue
      if (this.canChangeLane(laneId, conn.toLaneId, options)) out.push(conn.toLaneId)
    }
    return out
  }

  // Kuerzester Weg zwischen zwei Spuren ueber Fortsetzungs-, Ebenen- und
  // optional Spurwechselverbindungen. Einbahnstrassen werden respektiert, weil
  // nur gerichtete Verbindungen und keine Gegenrichtung erfunden werden.
  findPath(startLaneId, goalLaneId, options = {}) {
    if (!this.network.lanes.has(startLaneId) || !this.network.lanes.has(goalLaneId)) return null
    if (startLaneId === goalLaneId) return [startLaneId]
    const allowLaneChanges = options.allowLaneChanges !== false
    const outgoing = new Map()
    for (const conn of this.network.connections.values()) {
      if (conn.kind === CONNECTION_KINDS.LANE_CHANGE && !allowLaneChanges) continue
      if (!conn.isLongitudinal && conn.kind !== CONNECTION_KINDS.LANE_CHANGE) continue
      if (!outgoing.has(conn.fromLaneId)) outgoing.set(conn.fromLaneId, [])
      outgoing.get(conn.fromLaneId).push(conn)
    }
    const dist = new Map([[startLaneId, 0]])
    const prev = new Map()
    const visited = new Set()
    while (true) {
      let current = null
      let best = Infinity
      for (const [id, d] of dist) {
        if (visited.has(id)) continue
        if (d < best) { best = d; current = id }
      }
      if (current === null) break
      if (current === goalLaneId) break
      visited.add(current)
      for (const conn of outgoing.get(current) || []) {
        const target = this.network.lanes.get(conn.toLaneId)
        if (!target) continue
        const stepCost = conn.kind === CONNECTION_KINDS.LANE_CHANGE ? 2.5 : Math.max(0.1, target.length)
        const nd = best + stepCost
        if (nd < (dist.get(conn.toLaneId) ?? Infinity)) {
          dist.set(conn.toLaneId, nd)
          prev.set(conn.toLaneId, current)
        }
      }
    }
    if (!dist.has(goalLaneId)) return null
    const path = []
    let cur = goalLaneId
    while (cur !== undefined) {
      path.push(cur)
      if (cur === startLaneId) break
      cur = prev.get(cur)
    }
    path.reverse()
    return path[0] === startLaneId ? path : null
  }
}
