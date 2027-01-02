// Routing-Graph: baut aus dem Road-Network- und Lane-System einen gerichteten
// Graphen mit Kanten fuer Fortsetzung, Spurwechsel und Ebenenwechsel.
// Er beruecksichtigt Fahrtrichtung, Einbahnstrassen (nur gerichtete Kanten),
// erlaubte Abbiegemanover (nur vorhandene Verbindungen), Spurtypen,
// Geschwindigkeitslimits, Strassentypen, Ebenen und Rampenverbindungen.
// Zusaetzlich: räumlicher Spurindex fuer Nachbarschaftsabfragen.

import { buildLaneInfo, computeCurveSpeedCap, projectOnLaneInfo } from './lane-geometry.js'
import { ROAD_TYPES } from '../map/network-types.js'
import { createWidthModel, getAdjacentLaneSpacing, getLaneSurface } from '../map/width-model.js'

// Standard-Kostenmodell. Alle Gewichte sind optional ueberschreibbar; die
// Kostenfunktion des Routers ist damit erweiterbar (siehe router.js).
export const DEFAULT_COST_MODEL = Object.freeze({
  speedFactor: 0.92,          // Auslastung des Tempolimits in der Zeitberechnung
  heuristicScale: 0.85,       // Anteil der Luftlinienzeit als A*-Heuristik
  turnPenalties: Object.freeze({ straight: 0.25, left: 3.2, right: 1.9 }),
  laneChangePenalty: 5.0,     // s-Zuschlag fuer einen Spurwechsel
  layerPenalty: 8.0,          // s-Zuschlag fuer einen Ebenenwechsel (Rampe)
  roadTypeFactors: Object.freeze({
    main: 0.86,
    side: 1.0,
    residential: 1.07,
    industrial: 1.0,
    access: 1.16,
    ramp: 1.1,
    parking: 1.22,
    underground: 1.18,
  }),
  // Hierarchiegewaichtung (Phase 2C-3 WP1): Zeit bleibt die dominante Groesse.
  hierarchyFactors: Object.freeze({
    main: 1.0,
    collector: 1.05,
    local: 1.15,
    access: 1.35,
  }),
  laneTypeFactors: Object.freeze({
    straight: 1.0,
    left: 1.03,
    right: 1.03,
    combined: 1.03,
    entry: 1.06,
    exit: 1.06,
    ramp: 1.06,
    parking: 1.2,
  }),
  minLaneChangeLength: 30,    // Spurwechselkanten nur von Spuren ab dieser Laenge
  allowLaneChanges: true,     // Spurwechsel im Routing erlauben
  allowInternalLaneChanges: false, // keine Spurwechsel auf internen Kreuzungsspuren
  allowLayerTransitions: true, // Ebenenwechsel (Rampen) im Routing erlauben
  maxExpansions: 40000,
})

// Vorrangklassen fuer die Vorfahrt an Kreuzungen (kleiner = hoeherer Rang).
export const ROAD_TYPE_PRIORITY = Object.freeze({
  main: 0,
  industrial: 1,
  side: 1,
  residential: 2,
  access: 3,
  ramp: 3,
  parking: 4,
  underground: 4,
})

const SPATIAL_BUCKET_SIZE = 56

export class RoutingGraph {
  constructor(network, options = {}) {
    if (!network) throw new Error('RoutingGraph: Netzwerk erforderlich')
    this.network = network
    this.options = { ...options }
    const widthMode = options.widthMode ?? network.widthMode ?? 'legacy'
    if (widthMode !== 'legacy' && widthMode !== 'strict') {
      throw new TypeError('RoutingGraph: unbekannter widthMode "' + String(widthMode) + '"')
    }
    this.widthMode = widthMode
    this.widthModel = options.widthModel || createWidthModel(network, { mode: widthMode })
    if (this.widthModel.mode !== widthMode) {
      throw new Error('RoutingGraph: widthMode und widthModel.mode widersprechen sich')
    }
    this.laneInfos = new Map()
    this.laneById = new Map()
    this.laneEnds = new Map()
    this.roadById = new Map()
    this.outgoing = new Map()
    this.incomingCount = new Map()
    this.edgeById = new Map()
    this.buckets = new Map()
    this.bucketSize = SPATIAL_BUCKET_SIZE
    this._build()
  }

  _build() {
    for (const road of this.network.getAllRoads()) this.roadById.set(road.id, road)
    this.maxSpeedMps = 1
    for (const lane of this.network.getAllLanes()) {
      this.laneById.set(lane.id, lane)
      this.laneEnds.set(lane.id, { x: lane.end.x, z: lane.end.z })
      const info = buildLaneInfo(lane)
      info.curveSpeedCap = computeCurveSpeedCap(info, this.options.lateralAccelMax ?? 3.0)
      this.laneInfos.set(lane.id, info)
      this.maxSpeedMps = Math.max(this.maxSpeedMps, lane.speedLimit / 3.6)
    }
    this._buildLaneIndex()

    const costModel = { ...DEFAULT_COST_MODEL, ...(this.options.costModel || {}) }
    const allowLaneChanges = this.options.allowLaneChanges ?? costModel.allowLaneChanges
    const allowInternalLaneChanges = costModel.allowInternalLaneChanges
    const allowLayerTransitions = this.options.allowLayerTransitions ?? costModel.allowLayerTransitions
    const minLaneChangeLength = costModel.minLaneChangeLength

    for (const conn of this.network.getAllConnections()) {
      const fromLane = this.laneById.get(conn.fromLaneId)
      const toLane = this.laneById.get(conn.toLaneId)
      if (!fromLane || !toLane) continue
      let allowed = true
      if (conn.kind === 'laneChange') {
        if (!allowLaneChanges) allowed = false
        if (fromLane.isInternal && !allowInternalLaneChanges) allowed = false
        if (toLane.layer !== fromLane.layer) allowed = false
        if (fromLane.roadId !== toLane.roadId) allowed = false
        if (fromLane.isInternal !== toLane.isInternal) allowed = false
        if (fromLane.length < minLaneChangeLength) allowed = false
        if (Math.abs(fromLane.index - toLane.index) !== 1) allowed = false
      } else if (conn.kind === 'layerTransition') {
        if (!allowLayerTransitions) allowed = false
        if (Math.abs(conn.toLayer - conn.fromLayer) !== 1) allowed = false
      } else if (conn.kind !== 'successor') {
        allowed = false
      }
      // Fahrtrichtung: Einbahnstrassen erlauben nur ihre Vorwaertsrichtung.
      const road = this.roadById.get(toLane.roadId)
      if (road && road.oneWay && toLane.travel === 'reverse') allowed = false
      if (!allowed) continue

      const edge = {
        id: conn.id,
        connectionId: conn.id,
        fromLaneId: fromLane.id,
        toLaneId: toLane.id,
        kind: conn.kind,
        maneuver: conn.maneuver || null,
        intersectionId: conn.intersectionId || (toLane.isInternal ? toLane.intersectionId : null),
        fromIntersectionId: fromLane.isInternal ? fromLane.intersectionId : null,
        fromLayer: conn.fromLayer,
        toLayer: conn.toLayer,
        layerChange: conn.kind === 'layerTransition' ? conn.toLayer - conn.fromLayer : 0,
        fromRoadId: fromLane.roadId,
        toRoadId: toLane.roadId,
        toRoadType: toLane.isInternal ? null : (road ? road.type : null),
        toRoadHierarchy: toLane.isInternal ? null : (road && road.hierarchy != null ? road.hierarchy : null),
        toLaneType: toLane.type,
        toLayer: toLane.layer,
        toIntersectionId: toLane.intersectionId || null,
        targetIsInternal: toLane.isInternal,
        fromIsInternal: fromLane.isInternal,
        length: conn.kind === 'laneChange' ? 0 : this.laneInfos.get(toLane.id).length,
        distance: conn.kind === 'laneChange'
          ? this._laneChangeBaseDistance(fromLane, toLane) * (fromLane.isInternal ? 1.5 : 1)
          : this.laneInfos.get(toLane.id).length,
        targetSpeedLimit: toLane.speedLimit,
      }
      this.edgeById.set(edge.id + '|' + edge.fromLaneId, edge)
      if (!this.outgoing.has(fromLane.id)) this.outgoing.set(fromLane.id, [])
      this.outgoing.get(fromLane.id).push(edge)
      this.incomingCount.set(toLane.id, (this.incomingCount.get(toLane.id) || 0) + 1)
    }

    // Deterministische Kantenreihenfolge (nach Zielspur-ID).
    for (const list of this.outgoing.values()) {
      list.sort((a, b) => (a.toLaneId < b.toLaneId ? -1 : a.toLaneId > b.toLaneId ? 1 : 0))
    }

    this._computeSpawnAndReachability()
  }

  // G1-A2b: Basisabstand zwischen benachbarten Spuren aus dem WidthModel.
  // Der interne Faktor 1,5 und die Mindestlaenge 30 m bleiben Routingregeln,
  // keine Breiten. Aussere Nachbarn nutzen getAdjacentLaneSpacing; interne
  // Spurwechsel (z. B. Ring) nutzen die Profilbreiten der beiden Spuren.
  _laneChangeBaseDistance(fromLane, toLane) {
    if (!fromLane.isInternal && !toLane.isInternal) {
      return getAdjacentLaneSpacing(this.widthModel, fromLane.id, toLane.id)
    }
    const a = getLaneSurface(this.widthModel, fromLane.id)
    const b = getLaneSurface(this.widthModel, toLane.id)
    if (!a || !b) throw new Error('RoutingGraph: WidthModel liefert keine Spurbreite fuer Spurwechsel ' + fromLane.id + ' -> ' + toLane.id)
    return Math.max(a.maxWidthM, b.maxWidthM)
  }

  _buildLaneIndex() {
    for (const lane of this.laneById.values()) {
      // Nur regulaere Strassenspuren als Ziele fuer Nachbarschaftsabfragen.
      if (lane.isInternal) continue
      const info = this.laneInfos.get(lane.id)
      const minBx = Math.floor(info.minX / this.bucketSize)
      const maxBx = Math.floor(info.maxX / this.bucketSize)
      const minBz = Math.floor(info.minZ / this.bucketSize)
      const maxBz = Math.floor(info.maxZ / this.bucketSize)
      if ((maxBx - minBx + 1) * (maxBz - minBz + 1) > 400) continue
      for (let bx = minBx; bx <= maxBx; bx++) {
        for (let bz = minBz; bz <= maxBz; bz++) {
          const key = bx + ':' + bz
          if (!this.buckets.has(key)) this.buckets.set(key, [])
          this.buckets.get(key).push(lane.id)
        }
      }
    }
    for (const list of this.buckets.values()) list.sort()
  }

  _computeSpawnAndReachability() {
    const minLen = this.options.spawnLengthMin ?? 14
    const nonInternal = []
    const candidates = []
    for (const lane of this.laneById.values()) {
      if (lane.isInternal) continue
      nonInternal.push(lane.id)
      if (this.laneInfos.get(lane.id).length < minLen) continue
      const edges = this.outgoing.get(lane.id) || []
      const hasExit = edges.some(e => e.kind === 'successor' || e.kind === 'layerTransition')
      if (hasExit) candidates.push(lane.id)
    }
    // Startspuren muessen einen nennenswerten Teil des Netzes erreichen koennen.
    // Isolierte Zubringer (z. B. Rampen, die nur auf ein totes Oberdeck fuehren)
    // sind keine guten Startpunkte.
    const reachThreshold = this.options.spawnMinReach ??
      Math.min(30, Math.max(2, Math.floor(nonInternal.length / 3)))
    const spawnable = []
    for (const laneId of candidates) {
      const laneEdges = this.outgoing.get(laneId) || []
      // Rampenzufahrten (Ebenenwechsel) bleiben als Startspuren erhalten,
      // damit Fahrzeuge Rampen und Oberdeck erreichen koennen.
      const isLayerFeeder = laneEdges.some(e => e.kind === 'layerTransition')
      const seen = new Set([laneId])
      const queue = [laneId]
      let head = 0
      while (head < queue.length && seen.size < reachThreshold) {
        const id = queue[head++]
        for (const edge of this.outgoing.get(id) || []) {
          if (edge.kind === 'laneChange') continue
          if (seen.has(edge.toLaneId)) continue
          seen.add(edge.toLaneId)
          queue.push(edge.toLaneId)
          if (seen.size >= reachThreshold) break
        }
      }
      if (seen.size >= reachThreshold || isLayerFeeder) spawnable.push(laneId)
    }
    spawnable.sort()
    this.spawnableLaneIds = spawnable
    this.spawnableSet = new Set(spawnable)

    // Erreichbarkeit vorwaerts ab allen Startspuren (alle gerichteten Kanten).
    const reachable = new Set(spawnable)
    const queue = [...spawnable]
    let head = 0
    while (head < queue.length) {
      const id = queue[head++]
      for (const edge of this.outgoing.get(id) || []) {
        if (!reachable.has(edge.toLaneId)) {
          reachable.add(edge.toLaneId)
          queue.push(edge.toLaneId)
        }
      }
    }
    this.reachableSet = reachable
  }

  getLane(laneId) { return this.laneById.get(laneId) || null }
  getLaneInfo(laneId) { return this.laneInfos.get(laneId) || null }
  getLaneEnd(laneId) { return this.laneEnds.get(laneId) || null }
  getRoad(roadId) { return this.roadById.get(roadId) || null }
  getEdges(laneId) { return this.outgoing.get(laneId) || [] }
  getEdge(edgeId, fromLaneId = null) {
    if (fromLaneId) return this.edgeById.get(edgeId + '|' + fromLaneId) || null
    for (const edge of this.edgeById.values()) if (edge.id === edgeId) return edge
    return null
  }
  isReachable(laneId) { return this.reachableSet.has(laneId) }
  isSpawnable(laneId) { return this.spawnableSet.has(laneId) }
  getSpawnableLaneIds() { return this.spawnableLaneIds }
  getReachableLaneIds() { return [...this.reachableSet] }
  laneLength(laneId) { return this.laneInfos.get(laneId)?.length ?? 0 }
  laneSpeedMps(laneId, speedFactor = 0.92) {
    const lane = this.laneById.get(laneId)
    if (!lane) return 1
    return Math.max(0.5, (lane.speedLimit / 3.6) * speedFactor)
  }
  roadType(laneId) {
    const lane = this.laneById.get(laneId)
    if (!lane) return null
    return this.roadById.get(lane.roadId)?.type ?? null
  }
  roadHierarchy(laneId) {
    const lane = this.laneById.get(laneId)
    if (!lane || lane.isInternal) return null
    return this.roadById.get(lane.roadId)?.hierarchy ?? null
  }
  roadPriority(laneId) {
    const lane = this.laneById.get(laneId)
    if (!lane) return 3
    const type = this.roadById.get(lane.roadId)?.type
    return ROAD_TYPE_PRIORITY[type] ?? 2
  }

  // Naechste regulaere Strasse zu einem Punkt, optional gefiltert nach Ebene,
  // Fahrtrichtung und erlaubten Spuren. Liefert laneId, Bogenlaenge s und Abstand.
  findNearestLane(point, options = {}) {
    if (!point || !Number.isFinite(point.x) || !Number.isFinite(point.z)) return null
    const layer = options.layer ?? null
    const direction = options.direction || null
    const allowed = options.allowedLaneIds || null
    const maxDistance = options.maxDistance ?? 160
    const excludeInternal = options.excludeInternal !== false
    let dirX = 0
    let dirZ = 0
    if (direction) {
      const dl = Math.hypot(direction.x, direction.z) || 1
      dirX = direction.x / dl
      dirZ = direction.z / dl
    }
    const centerBx = Math.floor(point.x / this.bucketSize)
    const centerBz = Math.floor(point.z / this.bucketSize)
    const maxRing = Math.max(1, Math.ceil(maxDistance / this.bucketSize))
    const tested = new Set()
    let best = null
    for (let ring = 0; ring <= maxRing; ring++) {
      for (let bx = centerBx - ring; bx <= centerBx + ring; bx++) {
        for (let bz = centerBz - ring; bz <= centerBz + ring; bz++) {
          if (Math.max(Math.abs(bx - centerBx), Math.abs(bz - centerBz)) !== ring) continue
          const list = this.buckets.get(bx + ':' + bz)
          if (!list) continue
          for (const laneId of list) {
            if (tested.has(laneId)) continue
            tested.add(laneId)
            const lane = this.laneById.get(laneId)
            if (!lane) continue
            if (excludeInternal && lane.isInternal) continue
            if (layer !== null && lane.layer !== layer) continue
            if (allowed && !allowed.has(laneId)) continue
            if (direction) {
              const dot = lane.direction.x * dirX + lane.direction.z * dirZ
              if (dot < (options.minDirectionDot ?? 0.5)) continue
            }
            const info = this.laneInfos.get(laneId)
            // Bounding-Box-Schnelltest gegen maxDistance.
            if (point.x < info.minX - maxDistance || point.x > info.maxX + maxDistance ||
                point.z < info.minZ - maxDistance || point.z > info.maxZ + maxDistance) continue
            const proj = projectOnLaneInfo(info, point)
            if (proj.distance > maxDistance) continue
            if (!best || proj.distance < best.distance - 1e-9 ||
                (Math.abs(proj.distance - best.distance) <= 1e-9 && laneId < best.laneId)) {
              best = { laneId, lane, s: proj.s, distance: proj.distance, point: { x: proj.x, z: proj.z } }
            }
          }
        }
      }
      // Sobald der Ring den bisherigen besten Treffer sicher nicht mehr verbessern kann.
      if (best && (ring * this.bucketSize) > best.distance) break
    }
    return best
  }

  // Liefert alle regulaeren Spuren im Umkreis (fuer Zielkataloge, Debug, Tests).
  lanesWithinRadius(point, radius, options = {}) {
    const allowed = options.allowedLaneIds || null
    const layer = options.layer ?? null
    const out = []
    const seen = new Set()
    const minBx = Math.floor((point.x - radius) / this.bucketSize)
    const maxBx = Math.floor((point.x + radius) / this.bucketSize)
    const minBz = Math.floor((point.z - radius) / this.bucketSize)
    const maxBz = Math.floor((point.z + radius) / this.bucketSize)
    for (let bx = minBx; bx <= maxBx; bx++) {
      for (let bz = minBz; bz <= maxBz; bz++) {
        const list = this.buckets.get(bx + ':' + bz)
        if (!list) continue
        for (const laneId of list) {
          if (seen.has(laneId)) continue
          seen.add(laneId)
          const lane = this.laneById.get(laneId)
          if (!lane || (layer !== null && lane.layer !== layer)) continue
          if (allowed && !allowed.has(laneId)) continue
          const proj = projectOnLaneInfo(this.laneInfos.get(laneId), point)
          if (proj.distance <= radius) out.push({ laneId, lane, distance: proj.distance, s: proj.s })
        }
      }
    }
    out.sort((a, b) => a.distance - b.distance || (a.laneId < b.laneId ? -1 : 1))
    return out
  }

  getStats() {
    let successors = 0
    let laneChanges = 0
    let layerTransitions = 0
    for (const list of this.outgoing.values()) {
      for (const edge of list) {
        if (edge.kind === 'successor') successors++
        else if (edge.kind === 'laneChange') laneChanges++
        else if (edge.kind === 'layerTransition') layerTransitions++
      }
    }
    return {
      lanes: this.laneById.size,
      edges: successors + laneChanges + layerTransitions,
      successorEdges: successors,
      laneChangeEdges: laneChanges,
      layerTransitionEdges: layerTransitions,
      spawnableLanes: this.spawnableLaneIds.length,
      reachableLanes: this.reachableSet.size,
      laneChangeMinLength: this.options.costModel?.minLaneChangeLength ?? DEFAULT_COST_MODEL.minLaneChangeLength,
      roadTypes: [...new Set([...this.roadById.values()].map(r => r.type))].sort(),
    }
  }
}

export function createRoutingGraph(network, options = {}) {
  return new RoutingGraph(network, options)
}

// Hilfsfunktion fuer Tests und Erweiterungen: alle gueltigen Strassentypen.
export function knownRoadTypes() {
  return Object.values(ROAD_TYPES)
}
