// RoadNetworkManager: einziger Besitzer von Knoten, Strassen, Spuren,
// Verbindungen und Kreuzungen. Er stellt die CRUD-Schnittstelle bereit und
// synchronisiert Vorgaenger/Nachfolger, waehrend LaneManager und
// IntersectionManager die fachliche Erzeugung uebernehmen.
import { Node } from './node.js'
import { Road } from './road.js'
import { Lane } from './lane.js'
import { Connection } from './connection.js'
import {
  CONNECTION_KINDS,
  MANEUVERS,
  distance2,
} from './network-types.js'
import { LaneManager } from './lane-manager.js'
import { IntersectionManager } from './intersection-manager.js'
import { validateNetwork } from './network-validator.js'
import { createWidthModel, getRoadCrossSection } from './width-model.js'

const ENDPOINT_TOLERANCE = 0.05
const LAYER_LINK_MAX_DISTANCE = 5.0

export class RoadNetworkManager {
  constructor(options = {}) {
    const widthMode = options.widthMode ?? 'legacy'
    if (widthMode !== 'legacy' && widthMode !== 'strict') {
      throw new TypeError('RoadNetworkManager: unbekannter widthMode "' + String(widthMode) + '"')
    }
    this.widthMode = widthMode
    // G1-A2b: Querschnitts-Cache. Der Querschnitt einer Strasse haengt nur von
    // Modus, Strassenbreite/-spurzahl/Einbahn und Spec ab; die Spuroffsets sind
    // fuer Forecast (vor Lane-Anlage) und reale Spuren identisch.
    this._crossSectionCache = new Map()
    this.nodes = new Map()
    this.roads = new Map()
    this.lanes = new Map()
    this.connections = new Map()
    this.intersections = new Map()
    // Sekundaerindizes fuer schnelle Abfragen (Add/Remove bleibt synchron).
    this._connectionSignatures = new Set()
    this._outgoingByLane = new Map()
    this._incomingByLane = new Map()
    this._connectionsByRoad = new Map()
    this._roadsByNode = new Map()
    this.laneManager = new LaneManager(this)
    this.intersectionManager = new IntersectionManager(this)
    this._idCounter = 0
    // Phase-6-Metadaten fuer Parkhaus, Tiefgarage und Kollisionsbereiche.
    this.parking = { garages: [], spots: [], ramps: [], collisionAreas: [], structures: [] }
    this.parkingGarages = this.parking.garages
    this.parkingSpots = this.parking.spots
    this.parkingRamps = this.parking.ramps
    this.parkingCollisionAreas = this.parking.collisionAreas
    this.parkingStructures = this.parking.structures
  }

  hasId(id) {
    return this.nodes.has(id) || this.roads.has(id) || this.lanes.has(id) ||
      this.connections.has(id) || this.intersections.has(id)
  }

  _assertUniqueId(id, kind) {
    if (typeof id !== 'string' || !id.trim()) throw new Error(kind + ': ID muss ein nichtleerer String sein')
    if (this.hasId(id)) throw new Error(kind + ': ID "' + id + '" ist bereits vergeben (IDs muessen eindeutig sein)')
  }

  _nextId(prefix) {
    let id
    do {
      id = prefix + '-' + (++this._idCounter)
    } while (this.hasId(id))
    return id
  }

  addNode(def = {}) {
    const id = def.id ?? this._nextId('node')
    this._assertUniqueId(id, 'Node')
    const node = new Node({ ...def, id })
    this.nodes.set(id, node)
    return node
  }

  addRoad(def = {}) {
    const id = def.id ?? this._nextId('road')
    this._assertUniqueId(id, 'Road')
    const startNodeId = def.startNodeId ?? null
    const endNodeId = def.endNodeId ?? null
    if (startNodeId) this._checkEndpointNode(startNodeId, def.start, def.layer, 'start')
    if (endNodeId) this._checkEndpointNode(endNodeId, def.end, def.layer, 'end')
    if (startNodeId && startNodeId === endNodeId) throw new Error('Road ' + id + ': Start- und Endknoten duerfen nicht gleich sein')

    const road = new Road({ ...def, id, startNodeId, endNodeId })
    this.roads.set(id, road)
    this._indexRoadNodes(road)
    this.laneManager.buildRoadLanes(road)
    this.laneManager.syncLaneChanges(road.id)
    return road
  }

  _checkEndpointNode(nodeId, point, layer, context) {
    const node = this.nodes.get(nodeId)
    if (!node) throw new Error(context + ': Knoten "' + nodeId + '" existiert nicht')
    if (node.layer !== layer) {
      throw new Error(context + ': Knoten "' + nodeId + '" liegt auf Ebene ' + node.layer + ', Strasse auf Ebene ' + layer)
    }
    if (distance2(node, point) > ENDPOINT_TOLERANCE) {
      throw new Error(context + ': Strassenendpunkt muss am Knoten "' + nodeId + '" liegen')
    }
  }

  // Verbindet ein freies Strassenende mit einem Knoten. Liegt am Knoten bereits
  // eine Kreuzung, wird sie entfernt und mit dem zusaetzlichen Arm neu gebaut.
  connectRoad(roadId, endKey, nodeId) {
    const road = this.roads.get(roadId)
    if (!road) throw new Error('connectRoad: Strasse "' + roadId + '" existiert nicht')
    if (endKey !== 'start' && endKey !== 'end') throw new Error('connectRoad: endKey muss "start" oder "end" sein')
    const node = this.nodes.get(nodeId)
    if (!node) throw new Error('connectRoad: Knoten "' + nodeId + '" existiert nicht')
    if (road.layer !== node.layer) throw new Error('connectRoad: Strasse und Knoten liegen auf verschiedenen Ebenen')
    const point = endKey === 'start' ? road.start : road.end
    if (distance2(point, node) > ENDPOINT_TOLERANCE) throw new Error('connectRoad: Strassenendpunkt liegt nicht am Knoten')

    const key = endKey === 'start' ? 'startNodeId' : 'endNodeId'
    const oldNodeId = road[key]
    if (oldNodeId === nodeId) return road

    const rebuild = []
    const affected = new Set([oldNodeId, nodeId].filter(Boolean))
    for (const nid of affected) {
      const n = this.nodes.get(nid)
      if (!n || !n.intersectionId) continue
      const ix = this.intersections.get(n.intersectionId)
      if (!ix) continue
      rebuild.push({ nodeId: nid, type: ix.type, options: { ...ix.options } })
      this.intersectionManager.removeIntersection(nid)
    }

    this._unindexRoadNodes(road)
    road[key] = nodeId
    this._indexRoadNodes(road)
    this.laneManager.refreshRoadLaneGeometry(road)
    this.laneManager.syncLaneChanges(road.id)

    let failedNodeId = null
    try {
      for (const entry of rebuild) {
        failedNodeId = entry.nodeId
        this.addIntersection(entry.nodeId, entry.type, entry.options)
      }
    } catch (err) {
      // Rollback: neu gebaute Kreuzungen entfernen, altes Strassenende und
      // alte Kreuzungen wiederherstellen, damit kein halbes Netz zurueckbleibt.
      for (const entry of rebuild) {
        const n = this.nodes.get(entry.nodeId)
        if (n && n.intersectionId) this.intersectionManager.removeIntersection(entry.nodeId)
      }
      this._unindexRoadNodes(road)
      road[key] = oldNodeId
      this._indexRoadNodes(road)
      this.laneManager.refreshRoadLaneGeometry(road)
      this.laneManager.syncLaneChanges(road.id)
      let rollbackError = null
      for (const entry of rebuild) {
        try {
          this.addIntersection(entry.nodeId, entry.type, entry.options)
        } catch (restoreErr) {
          rollbackError = rollbackError || restoreErr
        }
      }
      let message = 'connectRoad: Kreuzung am Knoten "' + failedNodeId + '" konnte nicht neu gebaut werden: ' + err.message
      if (rollbackError) message += ' (Rollback fehlgeschlagen: ' + rollbackError.message + ')'
      throw new Error(message)
    }
    return road
  }

  // Legt eine Spur an. Regulaere Spuren werden der Strasse zugeordnet,
  // interne Spuren (mit intersectionId) der Kreuzung.
  _createLane(def) {
    const id = def.id ?? this._nextId('lane')
    this._assertUniqueId(id, 'Lane')
    const lane = new Lane({ ...def, id })
    const road = this.roads.get(lane.roadId)
    if (!road) throw new Error('Lane ' + id + ': Strasse "' + lane.roadId + '" existiert nicht')
    if (lane.layer !== road.layer) throw new Error('Lane ' + id + ': Ebene weicht von der Strasse ab')
    if (lane.isInternal) {
      const ix = this.intersections.get(lane.intersectionId)
      if (!ix) throw new Error('Lane ' + id + ': Kreuzung "' + lane.intersectionId + '" existiert nicht')
      if (lane.layer !== ix.layer) throw new Error('Lane ' + id + ': Ebene weicht von der Kreuzung ab')
      if (!lane.roadId) lane.roadId = road.id
      ix.internalLaneIds.push(id)
    } else {
      road.laneIds.push(id)
    }
    this.lanes.set(id, lane)
    return lane
  }

  _indexRoadNodes(road) {
    for (const nodeId of [road.startNodeId, road.endNodeId]) {
      if (!nodeId) continue
      let set = this._roadsByNode.get(nodeId)
      if (!set) { set = new Set(); this._roadsByNode.set(nodeId, set) }
      set.add(road.id)
    }
  }

  _unindexRoadNodes(road) {
    for (const nodeId of [road.startNodeId, road.endNodeId]) {
      if (!nodeId) continue
      const set = this._roadsByNode.get(nodeId)
      if (set) {
        set.delete(road.id)
        if (!set.size) this._roadsByNode.delete(nodeId)
      }
    }
  }

  _connectionSignature(conn) {
    return conn.kind + '|' + conn.fromLaneId + '|' + conn.toLaneId
  }

  _addToLaneIndex(map, laneId, connId) {
    let list = map.get(laneId)
    if (!list) { list = []; map.set(laneId, list) }
    list.push(connId)
  }

  _removeFromLaneIndex(map, laneId, connId) {
    const list = map.get(laneId)
    if (!list) return
    const idx = list.indexOf(connId)
    if (idx >= 0) list.splice(idx, 1)
    if (!list.length) map.delete(laneId)
  }

  _indexConnection(conn) {
    this._connectionSignatures.add(this._connectionSignature(conn))
    this._addToLaneIndex(this._outgoingByLane, conn.fromLaneId, conn.id)
    this._addToLaneIndex(this._incomingByLane, conn.toLaneId, conn.id)
    const from = this.lanes.get(conn.fromLaneId)
    const to = this.lanes.get(conn.toLaneId)
    for (const roadId of new Set([from?.roadId, to?.roadId])) {
      if (!roadId) continue
      let list = this._connectionsByRoad.get(roadId)
      if (!list) { list = []; this._connectionsByRoad.set(roadId, list) }
      list.push(conn.id)
    }
  }

  _unindexConnection(conn) {
    this._connectionSignatures.delete(this._connectionSignature(conn))
    this._removeFromLaneIndex(this._outgoingByLane, conn.fromLaneId, conn.id)
    this._removeFromLaneIndex(this._incomingByLane, conn.toLaneId, conn.id)
    const from = this.lanes.get(conn.fromLaneId)
    const to = this.lanes.get(conn.toLaneId)
    for (const roadId of new Set([from?.roadId, to?.roadId])) {
      if (!roadId) continue
      const list = this._connectionsByRoad.get(roadId)
      if (!list) continue
      const idx = list.indexOf(conn.id)
      if (idx >= 0) list.splice(idx, 1)
      if (!list.length) this._connectionsByRoad.delete(roadId)
    }
  }

  getRoadConnectionIds(roadId) {
    return this._connectionsByRoad.get(roadId) || []
  }

  addConnection(def = {}) {
    const kind = def.kind ?? CONNECTION_KINDS.SUCCESSOR
    if (kind === CONNECTION_KINDS.LAYER_TRANSITION) {
      throw new Error('addConnection: Ebenenwechsel bitte ueber addLayerConnection anlegen')
    }
    const from = this.lanes.get(def.fromLaneId)
    const to = this.lanes.get(def.toLaneId)
    if (!from) throw new Error('addConnection: fromLaneId "' + def.fromLaneId + '" existiert nicht')
    if (!to) throw new Error('addConnection: toLaneId "' + def.toLaneId + '" existiert nicht')
    if (from.id === to.id) throw new Error('addConnection: Selbstverbindung ist ungueltig')
    if (from.layer !== to.layer) {
      throw new Error('addConnection: Spuren liegen auf verschiedenen Ebenen; bitte addLayerConnection nutzen')
    }
    const signature = kind + '|' + from.id + '|' + to.id
    if (this._connectionSignatures.has(signature)) {
      throw new Error('addConnection: Verbindung ' + from.id + ' -> ' + to.id + ' (' + kind + ') existiert bereits')
    }
    const id = def.id ?? this._nextId('conn')
    this._assertUniqueId(id, 'Connection')
    const conn = new Connection({
      id,
      fromLaneId: from.id,
      toLaneId: to.id,
      kind,
      maneuver: def.maneuver,
      intersectionId: def.intersectionId ?? null,
      fromLayer: from.layer,
      toLayer: to.layer,
      layer: from.layer,
    })
    this.connections.set(id, conn)
    this._indexConnection(conn)
    if (conn.isLongitudinal) this._linkLongitudinal(conn)
    if (conn.intersectionId) {
      const ix = this.intersections.get(conn.intersectionId)
      if (ix) ix.connectionIds.push(conn.id)
    }
    return conn
  }

  // Explizite Verbindung zwischen zwei Ebenen. Vorerst nur zwischen direkt
  // benachbarten Ebenen und nahe beieinanderliegenden Spurenden zulaessig.
  addLayerConnection(fromLaneId, toLaneId, options = {}) {
    const from = this.lanes.get(fromLaneId)
    const to = this.lanes.get(toLaneId)
    if (!from) throw new Error('addLayerConnection: fromLaneId "' + fromLaneId + '" existiert nicht')
    if (!to) throw new Error('addLayerConnection: toLaneId "' + toLaneId + '" existiert nicht')
    if (from.id === to.id) throw new Error('addLayerConnection: Selbstverbindung ist ungueltig')
    if (from.layer === to.layer) throw new Error('addLayerConnection: beide Spuren liegen auf Ebene ' + from.layer)
    if (Math.abs(from.layer - to.layer) !== 1) {
      throw new Error('addLayerConnection: Ebenenwechsel nur zwischen benachbarten Ebenen erlaubt (' + from.layer + ' -> ' + to.layer + ')')
    }
    const maxDistance = options.maxDistance ?? LAYER_LINK_MAX_DISTANCE
    const gap = distance2(from.end, to.start)
    if (gap > maxDistance) {
      throw new Error('addLayerConnection: Spurenden liegen ' + gap.toFixed(2) + ' m auseinander (maximal ' + maxDistance + ' m erlaubt)')
    }
    const signature = CONNECTION_KINDS.LAYER_TRANSITION + '|' + from.id + '|' + to.id
    if (this._connectionSignatures.has(signature)) {
      throw new Error('addLayerConnection: Verbindung existiert bereits')
    }
    // Kontinuierlicher Hoehenverlauf: Die Quellspur endet auf dem Zielniveau.
    // Damit wird jede Ebenenverbindung zu einer Rampe ohne Hoehensprung.
    if (options.adjustElevation !== false) {
      const targetY = Number.isFinite(to.startY) ? to.startY : from.startY
      if (Number.isFinite(targetY)) from.setElevation(from.startY, targetY)
    }
    const id = options.id ?? this._nextId('layerlink')
    this._assertUniqueId(id, 'Connection')
    const conn = new Connection({
      id,
      fromLaneId: from.id,
      toLaneId: to.id,
      kind: CONNECTION_KINDS.LAYER_TRANSITION,
      maneuver: MANEUVERS.LAYER_TRANSITION,
      intersectionId: options.intersectionId ?? null,
      fromLayer: from.layer,
      toLayer: to.layer,
      layer: from.layer,
    })
    this.connections.set(id, conn)
    this._indexConnection(conn)
    from.addManeuver(MANEUVERS.LAYER_TRANSITION)
    this._linkLongitudinal(conn)
    if (conn.intersectionId) {
      const ix = this.intersections.get(conn.intersectionId)
      if (ix) ix.connectionIds.push(conn.id)
    }
    return conn
  }

  _linkLongitudinal(conn) {
    const from = this.lanes.get(conn.fromLaneId)
    const to = this.lanes.get(conn.toLaneId)
    if (from && !from.successors.includes(conn.toLaneId)) from.successors.push(conn.toLaneId)
    if (to && !to.predecessors.includes(conn.fromLaneId)) to.predecessors.push(conn.fromLaneId)
  }

  removeConnection(id) {
    const conn = this.connections.get(id)
    if (!conn) return false
    const from = this.lanes.get(conn.fromLaneId)
    const to = this.lanes.get(conn.toLaneId)
    if (conn.isLongitudinal) {
      if (from) from.successors = from.successors.filter(x => x !== conn.toLaneId)
      if (to) to.predecessors = to.predecessors.filter(x => x !== conn.fromLaneId)
    }
    if (conn.intersectionId) {
      const ix = this.intersections.get(conn.intersectionId)
      if (ix) ix.connectionIds = ix.connectionIds.filter(x => x !== conn.id)
    }
    this._unindexConnection(conn)
    this.connections.delete(id)
    return true
  }

  removeLane(id) {
    const lane = this.lanes.get(id)
    if (!lane) return false
    const related = new Set([...(this._outgoingByLane.get(id) || []), ...(this._incomingByLane.get(id) || [])])
    for (const connId of related) this.removeConnection(connId)
    const road = this.roads.get(lane.roadId)
    if (road) road.laneIds = road.laneIds.filter(x => x !== id)
    if (lane.intersectionId) {
      const ix = this.intersections.get(lane.intersectionId)
      if (ix) ix.internalLaneIds = ix.internalLaneIds.filter(x => x !== id)
    }
    this.lanes.delete(id)
    return true
  }

  addIntersection(nodeId, type, options = {}) {
    return this.intersectionManager.addIntersection(nodeId, type, options)
  }

  removeIntersection(nodeId, options = {}) {
    return this.intersectionManager.removeIntersection(nodeId, options)
  }

  removeRoad(roadId) {
    const road = this.roads.get(roadId)
    if (!road) return false
    for (const nodeId of new Set([road.startNodeId, road.endNodeId])) {
      if (!nodeId) continue
      const node = this.nodes.get(nodeId)
      if (node && node.intersectionId) this.removeIntersection(nodeId)
    }
    for (const laneId of [...road.laneIds]) this.removeLane(laneId)
    for (const connId of [...this.getRoadConnectionIds(roadId)]) {
      if (this.connections.has(connId)) this.removeConnection(connId)
    }
    this._unindexRoadNodes(road)
    this.roads.delete(roadId)
    return true
  }

  getConnectedRoads(nodeId) {
    const out = []
    const ids = this._roadsByNode.get(nodeId)
    if (ids) {
      for (const roadId of ids) {
        const road = this.roads.get(roadId)
        if (road) out.push(road)
      }
      return out
    }
    for (const road of this.roads.values()) {
      if (road.startNodeId === nodeId || road.endNodeId === nodeId) out.push(road)
    }
    return out
  }

  getIntersectionAtNode(nodeId) {
    const node = this.nodes.get(nodeId)
    return node && node.intersectionId ? this.intersections.get(node.intersectionId) : null
  }

  getOutgoingConnections(laneId, kind = null) {
    const out = []
    for (const connId of this._outgoingByLane.get(laneId) || []) {
      const conn = this.connections.get(connId)
      if (!conn) continue
      if (kind && conn.kind !== kind) continue
      out.push(conn)
    }
    return out
  }

  getIncomingConnections(laneId, kind = null) {
    const out = []
    for (const connId of this._incomingByLane.get(laneId) || []) {
      const conn = this.connections.get(connId)
      if (!conn) continue
      if (kind && conn.kind !== kind) continue
      out.push(conn)
    }
    return out
  }

  // G1-A2b: zentrales WidthModel fuer alle Verbraucher. Der Modus bleibt mit
  // Default legacy bis zur A2c-Umschaltung explizit waehlbar; Strict wirft
  // fail-closed ueber WidthModelError, es gibt keinen stillen Rueckfall.
  getWidthModel() {
    return createWidthModel(this, { mode: this.widthMode })
  }

  // Querschnitt einer einzelnen Strasse ohne Validierung des restlichen Netzes.
  // forecastLanes erlaubt LaneManager die Aufloesung vor dem Anlegen der Spuren.
  getRoadCrossSection(roadId, forecastLanes = null) {
    const road = this.roads.get(roadId)
    if (!road) return null
    const cached = this._crossSectionCache.get(roadId)
    if (cached && cached.road === road && cached.mode === this.widthMode &&
        cached.width === road.width && cached.laneCount === road.laneCount &&
        cached.oneWay === !!road.oneWay && cached.spec === road.crossSectionSpec) {
      return cached.cross
    }
    const lanes = forecastLanes || this.laneManager.getLanesForRoad(roadId)
    const probe = createWidthModel({ roads: [road], lanes, intersections: [] }, { mode: this.widthMode })
    const cross = getRoadCrossSection(probe, roadId)
    if (cross) {
      this._crossSectionCache.set(roadId, {
        road, mode: this.widthMode, width: road.width, laneCount: road.laneCount,
        oneWay: !!road.oneWay, spec: road.crossSectionSpec, cross,
      })
    }
    return cross
  }

  getNode(id) { return this.nodes.get(id) || null }
  getRoad(id) { return this.roads.get(id) || null }
  getLane(id) { return this.lanes.get(id) || null }
  getConnection(id) { return this.connections.get(id) || null }
  getIntersection(id) { return this.intersections.get(id) || null }

  getAllNodes() { return [...this.nodes.values()] }
  getAllRoads() { return [...this.roads.values()] }
  getAllLanes() { return [...this.lanes.values()] }
  getAllConnections() { return [...this.connections.values()] }
  getAllIntersections() { return [...this.intersections.values()] }

  // Prueft das gesamte Netz mit dem NetworkValidator.
  validate(options = {}) {
    return validateNetwork(this, options)
  }

  getStats() {
    let roadLanes = 0
    let internalLanes = 0
    let successor = 0
    let laneChange = 0
    let layerTransitions = 0
    for (const l of this.lanes.values()) {
      if (l.isInternal) internalLanes++
      else roadLanes++
    }
    for (const c of this.connections.values()) {
      if (c.kind === 'successor') successor++
      else if (c.kind === 'laneChange') laneChange++
      else layerTransitions++
    }
    return {
      nodes: this.nodes.size,
      roads: this.roads.size,
      lanes: this.lanes.size,
      roadLanes,
      internalLanes,
      connections: this.connections.size,
      successorConnections: successor,
      laneChangeConnections: laneChange,
      layerConnections: layerTransitions,
      intersections: this.intersections.size,
    }
  }

  toJSON() {
    return {
      nodes: this.getAllNodes().map(n => n.toJSON()),
      roads: this.getAllRoads().map(r => r.toJSON()),
      lanes: this.getAllLanes().map(l => l.toJSON()),
      connections: this.getAllConnections().map(c => c.toJSON()),
      intersections: this.getAllIntersections().map(i => i.toJSON()),
      parking: {
        garages: this.parking.garages,
        spots: this.parking.spots,
        ramps: this.parking.ramps,
        collisionAreas: this.parking.collisionAreas,
        structures: this.parking.structures,
      },
    }
  }
}
