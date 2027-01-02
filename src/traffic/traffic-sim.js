// TrafficSimulation: verbindet Routinggraph, Router, Zielkatalog,
// Kreuzungskontroller, Ampel-Provider und Traffic Agents zu einer
// deterministischen Simulation mit fester Schrittfolge.
//
// Schrittfolge je Takt:
//   1. Occupancy aus den aktuellen Fahrzeugpositionen aufbauen
//   2. planStep(): Entscheidungen (IDM, Spurwechsel, Kreuzung, Ampel)
//   3. advance(): Integration, Spurbetritt, Position (keine Teleports)
//   4. Nachbearbeitung: Controller-Pflege, Sicherheitsnetz, Ankunft/Parken,
//      Stau-/Blockadeerkennung, Deadlock-Zyklen, Recycling/Neustart.

import { createRng } from '../core/rng.js'
import { RoutingGraph } from './routing-graph.js'
import { TrafficRouter, remainingRouteSignature } from './router.js'
import { DestinationCatalog } from './destinations.js'
import { ParkingManager } from './parking-manager.js'
import { IntersectionController, buildIntersectionPlan } from './intersection-controller.js'
import { SignalSystem } from './signal-system.js'
import { TrafficAgent } from './traffic-agent.js'
import {
  TRAFFIC_STATES,
  TRAFFIC_STATE_LIST,
  DEFAULT_TRAFFIC_OPTIONS,
  clampNumber,
} from './traffic-types.js'
import { sampleLaneInfo } from './lane-geometry.js'
import { overlap3D } from '../map/collision-data.js'
import { analyzeTrafficDeadlocks } from './deadlock-analysis.js'
import { runDiagnostics } from './diagnostics.js'
import {
  detectWaitForCycles,
  chooseCycleVictim,
  classifyBlockage,
  detectRouteLoop,
  recentLaneSet,
} from './deadlock.js'

// Gemeinsame 3D-Fahrzeugbox fuer Sicherheitsnetz und Spawn-Schutz.
const VEHICLE_3D_BOX = Object.freeze({ width: 1.9, length: 4.6, height: 1.5, radius: 1.05 })

const VEHICLE_COLORS = [
  '#f87171', '#fb923c', '#facc15', '#a3e635', '#34d399', '#2dd4bf',
  '#38bdf8', '#60a5fa', '#818cf8', '#c084fc', '#f472b6', '#fda4af',
  '#e2e8f0', '#94a3b8',
]

function resolveWorld(input) {
  if (!input) throw new Error('TrafficSimulation: Stadt oder Netzwerk erforderlich')
  if (input.network && typeof input.network.getAllLanes === 'function') {
    return { network: input.network, city: input }
  }
  if (typeof input.getAllLanes === 'function') {
    return { network: input, city: null }
  }
  if (input.map && input.map.network) return { network: input.map.network, city: null }
  throw new Error('TrafficSimulation: ungueltige Eingabe (Stadt oder RoadNetworkManager erwartet)')
}

function nowMs() {
  return typeof performance !== 'undefined' && performance.now ? performance.now() : Date.now()
}

export class TrafficSimulation {
  constructor(cityOrNetwork, options = {}) {
    const { network, city } = resolveWorld(cityOrNetwork)
    this.network = network
    this.city = city
    this.validation = city?.validation || network.validation || null
    this.options = { ...DEFAULT_TRAFFIC_OPTIONS, ...(options.traffic || options) }
    this.dt = this.options.dt
    this.seed = options.seed ?? this.options.seed ?? 20261219
    this.rng = createRng(this.seed)
    this.random = () => this.rng.next()

    this.graph = new RoutingGraph(network, options.graphOptions || {})
    this.router = new TrafficRouter(this.graph, options.routerOptions || {})
    // Spuren, die an der 3D-Laufzeitsicherung teilnehmen (Parkhaus/Rampen/UG
    // sowie alle Spuren ausserhalb der Erdgeschossebene).
    this._special3DLanes = new Set()
    for (const lane of this.graph.laneById.values()) {
      if (lane.layer !== 0 || lane.type === 'ramp' || lane.type === 'parking' || lane.type === 'underground') {
        this._special3DLanes.add(lane.id)
      }
    }
    this.parkingManager = options.parkingManager || new ParkingManager({ spots: network.parking?.spots || network.parkingSpots || [], garages: network.parking?.garages || network.parkingGarages || [] })
    this.catalog = new DestinationCatalog({ network, graph: this.graph, city, options: { ...(options.destinationOptions || {}), parkingManager: this.parkingManager } })
    const controllerOptions = { ...(options.controllerOptions || {}) }
    if (options.signalProvider) controllerOptions.signalProvider = options.signalProvider
    this.controller = new IntersectionController(network, this.graph, controllerOptions)
    this.signalSystem = null
    const trafficOptions = options.traffic || {}
    const signalsEnabled = options.signals !== undefined
      ? options.signals !== false
      : (trafficOptions.signals !== undefined ? trafficOptions.signals !== false : true)
    if (!options.signalProvider && signalsEnabled) {
      // Standard ab Phase 5: datenbasiertes Ampel- und Kreuzungssystem fuer
      // jede Kreuzung. Mit { signals: false } bleibt der Phase-4-Zustand
      // (statischer gruener Provider) fuer isolierte Tests erhalten.
      const signalOptions = { ...(options.signalOptions || {}) }
      if (options.signalTiming) signalOptions.timing = { ...(signalOptions.timing || {}), ...options.signalTiming }
      this.signalSystem = new SignalSystem(network, this.graph, { ...signalOptions, controller: this.controller })
      this.controller.setSignalProvider(this.signalSystem)
      if (this.signalSystem.prepare) {
        this.signalSystem.prepare({ controller: this.controller, graph: this.graph, network, sim: this })
      }
    } else if (this.controller.signalProvider && this.controller.signalProvider.prepare) {
      try {
        this.controller.signalProvider.prepare({ controller: this.controller, graph: this.graph, network, sim: this })
      } catch (err) { /* Providerfehler ignorieren */ }
    }

    this.time = 0
    this.stepCount = 0
    this.nextVehicleId = 1
    this.agents = []
    this.agentById = new Map()
    this.occupancy = this._emptyOccupancy()
    this.events = []
    this.eventCounts = {}
    this.eventSeq = 0
    this.recentDeadlockSignatures = new Map()
    this.loopCooldowns = new Map()
    this._stepMsSum = 0
    this._stepMsCount = 0
    this.lastStepMs = 0
    this._maxStepMs = 0
    this._deadlockAnalysis = null
    this._diagnostics = null
    this._deadlockAnalysisWallMs = 0
    this._diagnosticsWallMs = 0
    this._recycleQueue = []

    this.blockedRoads = new Set()
    this.blockedLanes = new Set()
    this.blockedIntersections = new Set()
    this.blockedLayers = new Set()
    this.lanePenalties = new Map()

    this.stats = {
      spawned: 0,
      spawnFailed: 0,
      respawned: 0,
      recycled: 0,
      removed: 0,
      tripsCompleted: 0,
      destinationsAssigned: 0,
      destinationsFailed: 0,
      reroutes: 0,
      rerouteSuccess: 0,
      missedLaneChanges: 0,
      laneChangesStarted: 0,
      laneChangesCompleted: 0,
      layerTransitions: 0,
      intersectionEntries: 0,
      intersectionExits: 0,
      blockedEvents: 0,
      deadlocksDetected: 0,
      deadlocksResolved: 0,
      routeLoopsDetected: 0,
      collisionWarnings: 0,
      collisionChecks: 0,
      safetyClamps: 0,
      parkingStops: 0,
      parkingReservations: 0,
      parkingOccupied: 0,
      parkingReleased: 0,
      parkingRejected: 0,
      parkingManeuvers: 0,
      hardBrakes: 0,
      hardBrakeEvents: 0,
      downstreamBlockedEvents: 0,
      signalWaitEvents: 0,
    }
    this.eventCounts = { ...this.eventCounts }

    if (options.initialVehicles > 0) {
      this.populate(options.initialVehicles)
    }
  }

  // ---------- Oeffentliche Steuerung ----------

  setSignalProvider(provider) {
    this.controller.setSignalProvider(provider)
    this.signalSystem = provider && typeof provider.getSignalControllers === 'function' ? provider : null
    if (this.signalSystem && this.signalSystem.prepare) {
      this.signalSystem.prepare({ controller: this.controller, graph: this.graph, network: this.network, sim: this })
    }
    this.emit('signalProviderChanged', null, { provider: this.controller.signalProvider.describe?.() || {} })
    return this.controller.signalProvider
  }

  blockRoad(roadId) { this.blockedRoads.add(roadId); return this }
  unblockRoad(roadId) { this.blockedRoads.delete(roadId); return this }
  blockLane(laneId) { this.blockedLanes.add(laneId); return this }
  unblockLane(laneId) { this.blockedLanes.delete(laneId); return this }
  blockIntersection(intersectionId) { this.blockedIntersections.add(intersectionId); return this }
  unblockIntersection(intersectionId) { this.blockedIntersections.delete(intersectionId); return this }
  blockLayer(layer) { this.blockedLayers.add(layer); return this }
  unblockLayer(layer) { this.blockedLayers.delete(layer); return this }
  clearBlocks() {
    this.blockedRoads.clear(); this.blockedLanes.clear(); this.blockedIntersections.clear(); this.blockedLayers.clear()
    return this
  }
  setLanePenalty(laneId, seconds) { this.lanePenalties.set(laneId, seconds); return this }
  clearLanePenalties() { this.lanePenalties.clear(); return this }

  getVehicle(id) { return this.agentById.get(id) || null }
  getVehicles() { return this.agents }

  getEvents(filter = {}) {
    let list = this.events
    if (filter.type) {
      const types = new Set(Array.isArray(filter.type) ? filter.type : [filter.type])
      list = list.filter(e => types.has(e.type))
    }
    if (filter.vehicleId) list = list.filter(e => e.vehicleId === filter.vehicleId)
    if (filter.limit && list.length > filter.limit) list = list.slice(list.length - filter.limit)
    return list
  }

  clearEvents() {
    this.events = []
  }

  _routeOptions(extra = {}) {
    const base = {
      blockedRoads: this.blockedRoads,
      blockedLanes: this.blockedLanes,
      blockedIntersections: this.blockedIntersections,
      blockedLayers: this.blockedLayers,
      lanePenalties: this.lanePenalties.size ? this.lanePenalties : null,
    }
    return Object.assign(base, extra)
  }

  // ---------- Spawn / Ziele / Recycling ----------

  _makeProfileDef(overrides = {}) {
    const r = this.random
    return {
      params: {
        maxAccel: 1.6 + r() * 0.8,
        comfortBrake: 2.2 + r() * 0.7,
        maxBrake: 6.5 + r() * 1.2,
        minGap: 2.0 + r() * 0.7,
        timeHeadway: 1.15 + r() * 0.35,
        laneChangeCooldown: 1.0 + r() * 0.5,
        ...(overrides.params || {}),
      },
      desiredSpeedFactor: clampNumber(overrides.desiredSpeedFactor ?? (0.84 + r() * 0.13), 0.7, 1.0),
      color: overrides.color || VEHICLE_COLORS[Math.floor(r() * VEHICLE_COLORS.length)],
      maxSpeed: overrides.maxSpeed,
    }
  }

  _normalizeDestination(destOrLaneId) {
    if (!destOrLaneId) return null
    let dest = destOrLaneId
    if (typeof dest === 'string') {
      if (this.parkingManager && this.parkingManager.hasSpot(dest)) {
        const sp = this.parkingManager.getSpot(dest)
        dest = { parkingSpotId: sp.id, garageId: sp.garageId, layer: sp.layer, x: sp.x, y: sp.y, z: sp.z, park: true, type: 'parking', kind: sp.garageKind || 'parkingGarage' }
      } else {
        dest = { laneId: dest }
      }
    }
    if (dest && dest.parkingSpotId && this.parkingManager) {
      const sp = this.parkingManager.getSpot(dest.parkingSpotId)
      if (!sp) return null
      dest = {
        ...dest,
        laneId: dest.laneId || sp.laneId,
        s: Number.isFinite(dest.s) ? dest.s : sp.s,
        x: Number.isFinite(dest.x) ? dest.x : sp.x,
        z: Number.isFinite(dest.z) ? dest.z : sp.z,
        layer: Number.isInteger(dest.layer) ? dest.layer : sp.layer,
        park: true,
        garageId: dest.garageId || sp.garageId,
        bayX: Number.isFinite(dest.bayX) ? dest.bayX : sp.x,
        bayY: Number.isFinite(dest.bayY) ? dest.bayY : sp.y,
        bayZ: Number.isFinite(dest.bayZ) ? dest.bayZ : sp.z,
        label: dest.label || ((sp.garageKind === 'undergroundGarage' ? 'Tiefgarage ' : 'Parkhaus ') + (sp.levelLabel || sp.level)),
        kind: dest.kind || sp.garageKind || 'parkingGarage',
      }
    }
    if (!dest.laneId) return null
    const lane = this.graph.getLane(dest.laneId)
    if (!lane) return null
    const info = this.graph.getLaneInfo(lane.id)
    if (!info) return null
    const edges = this.graph.getEdges(lane.id)
    const deadEnd = !edges.some(e => e.kind === 'successor' || e.kind === 'layerTransition')
    const s = clampNumber(Number.isFinite(dest.s) ? dest.s : info.length * 0.5, 0.5, Math.max(0.5, info.length - 0.5))
    const point = sampleLaneInfo(info, s)
    const type = dest.type || (dest.park ? 'parking' : 'roadPosition')
    return {
      id: dest.id || ('dest-' + lane.id + '-' + Math.round(s * 10)),
      type,
      subtype: dest.subtype || (lane.isInternal ? 'intersection' : 'street'),
      label: dest.label || 'Ziel',
      laneId: lane.id,
      s,
      x: point.x,
      z: point.z,
      layer: lane.layer,
      park: dest.park !== undefined ? !!dest.park : (deadEnd || type === 'parking'),
      deadEnd,
      roadId: lane.roadId,
      districtId: dest.districtId || null,
      districtType: dest.districtType || null,
      infrastructureId: dest.infrastructureId || null,
      kind: dest.kind || null,
      layerChangeTarget: dest.layerChangeTarget ?? (lane.layer !== 0),
      parkingSpotId: dest.parkingSpotId || null,
      garageId: dest.garageId || null,
      bayX: Number.isFinite(dest.bayX) ? dest.bayX : null,
      bayY: Number.isFinite(dest.bayY) ? dest.bayY : null,
      bayZ: Number.isFinite(dest.bayZ) ? dest.bayZ : null,
    }
  }

  // ---------- Parkplatz-Reservierung ----------
  _claimParkingSpot(agent, dest) {
    const pm = this.parkingManager
    if (!pm) return true
    const existing = pm.getSpotForVehicle(agent.id)
    const wantedId = dest && dest.parkingSpotId ? dest.parkingSpotId : null
    if (!wantedId) {
      if (existing && existing.id) this._releaseParkingSpot(agent, 'destinationChanged')
      return true
    }
    if (existing && existing.id === wantedId && (existing.status === 'reserved' || existing.status === 'occupied')) return true
    const target = pm.getSpot(wantedId)
    if (!target) { this.stats.parkingRejected++; return false }
    if (target.status === 'occupied' || (target.status === 'reserved' && target.reservedBy !== agent.id)) {
      this.stats.parkingRejected++
      return false
    }
    if (existing && existing.id && existing.id !== wantedId) {
      this._releaseParkingSpot(agent, 'destinationChanged')
    }
    const res = pm.reserve(wantedId, agent.id, this.time)
    if (!res.ok) { this.stats.parkingRejected++; return false }
    if (!res.alreadyReserved) {
      this.stats.parkingReservations++
      this.emit('parkingSpotReserved', agent, { spotId: target.id, garageId: target.garageId, layer: target.layer, level: target.level, laneId: target.laneId })
    }
    return true
  }

  _releaseParkingSpot(agent, reason = 'released') {
    const pm = this.parkingManager
    if (!pm || !agent) return null
    const existing = pm.getSpotForVehicle(agent.id)
    if (!existing) return null
    const wasOccupied = existing.status === 'occupied'
    const res = pm.release(existing.id, agent.id, this.time)
    if (res.ok) {
      this.stats.parkingReleased++
      if (wasOccupied) this.stats.parkingOccupied = Math.max(0, this.stats.parkingOccupied - 1)
      this.emit('parkingSpotReleased', agent, { spotId: existing.id, garageId: existing.garageId, layer: existing.layer, reason })
    }
    return res.ok ? existing : null
  }

  _syncAgentTarget(agent) {
    agent.targetLaneId = agent.destination ? agent.destination.laneId : (agent.route ? agent.route.goalLaneId : null)
  }

  // Ein laufendes Parkmanoever ist kein normaler Spur-/Kollisionspartner.
  _isParkingAgent(agent) {
    return agent.parkingTimer > 0 || agent.state === TRAFFIC_STATES.PARKING
  }

  // Weist einem Fahrzeug ein Ziel zu und berechnet die Route ab der aktuellen Spur.
  // Liefert false und ein Event, wenn das Ziel nicht erreichbar ist.
  assignDestination(agent, destination, options = {}) {
    if (!agent) return false
    // Ein laufendes Parkmanoever darf nicht umgeleitet werden: erst der
    // Abschluss gibt den belegten Platz frei.
    if (this._isParkingAgent(agent)) {
      this._destinationFailed(agent, destination, 'parkingInProgress')
      return false
    }
    const dest = this._normalizeDestination(destination)
    if (!dest) {
      this._destinationFailed(agent, destination, 'unknownLane')
      return false
    }
    if (!this.graph.getLane(agent.laneId)) {
      this._destinationFailed(agent, destination, 'noLane')
      return false
    }
    if (agent.laneChange) {
      this._destinationFailed(agent, destination, 'laneChangeActive')
      return false
    }
    const route = this.router.findRoute(agent.laneId, dest.laneId, this._routeOptions(options.routeOptions || {}))
    if (!route) {
      this._destinationFailed(agent, destination, 'unreachable', dest)
      return false
    }
    if (route.laneIds.length === 1 && dest.laneId === agent.laneId && dest.s <= agent.s + 0.5) {
      this._destinationFailed(agent, destination, 'alreadyPassed', dest)
      return false
    }
    if (!this._claimParkingSpot(agent, dest)) {
      this._destinationFailed(agent, destination, 'spotUnavailable', dest)
      return false
    }
    agent.destination = dest
    if (!agent.assignRoute(route, this.time)) {
      this._destinationFailed(agent, destination, 'routeMismatch', dest)
      return false
    }
    this._syncAgentTarget(agent)
    this.stats.destinationsAssigned++
    this.emit('destinationAssigned', agent, { destination: publicDestination(dest), routeLength: route.laneIds.length, cost: route.cost })
    return true
  }

  _destinationFailed(agent, raw, reason, dest = null) {
    this.stats.destinationsFailed++
    this.emit('destinationUnreachable', agent, {
      reason,
      requestedLaneId: typeof raw === 'string' ? raw : (raw && raw.laneId) || null,
      destinationLaneId: dest ? dest.laneId : null,
    })
  }

  _assignRandomDestination(agent, filters = {}) {
    const laneId = agent.laneId
    const info = this.graph.getLaneInfo(laneId)
    const far = info
      ? { x: sampleLaneInfo(info, 0).x, z: sampleLaneInfo(info, 0).z, minDistance: this.options.destinationMinDistance }
      : null
    const res = this.catalog.pickRoutable(this.random, {
      router: this.router,
      startLaneId: laneId,
      routeOptions: this._routeOptions(filters.routeOptions || {}),
      far,
      types: filters.types,
      districtType: filters.districtType,
      excludeLaneIds: filters.excludeLaneIds,
      tries: filters.tries ?? 10,
    })
    if (!res) return false
    const dest = this._normalizeDestination(res.destination)
    if (!dest) return false
    if (res.route.laneIds.length === 1 && dest.s <= agent.s + 0.5) return false
    if (!this._claimParkingSpot(agent, dest)) return false
    agent.destination = dest
    if (!agent.assignRoute(res.route, this.time)) return false
    this._syncAgentTarget(agent)
    this.stats.destinationsAssigned++
    this.emit('destinationAssigned', agent, { destination: publicDestination(dest), routeLength: res.route.laneIds.length, cost: res.route.cost })
    return true
  }

  _laneAgentEntries(laneId) {
    const out = []
    for (const a of this.agents) {
      if (a.laneId === laneId) out.push({ agentId: a.id, s: a.s, length: a.length })
      else if (a.laneChange && a.laneChange.toLaneId === laneId) {
        const info = this.graph.getLaneInfo(laneId)
        if (info) out.push({ agentId: a.id, s: Math.min(a.s, info.length), length: a.length })
      }
    }
    out.sort((x, y) => x.s - y.s || (x.agentId < y.agentId ? -1 : 1))
    return out
  }

  _isSpawnSpotFree(laneId, s, minGap, selfLength = 4.6) {
    for (const e of this._laneAgentEntries(laneId)) {
      if (Math.abs(e.s - s) < (selfLength + e.length) / 2 + minGap) return false
    }
    return true
  }

  _findSpawnSlot(laneId, minGap) {
    const info = this.graph.getLaneInfo(laneId)
    if (!info || info.length < this.options.spawnLengthMin) return null
    const half = 2.3
    const entries = this._laneAgentEntries(laneId)
    // Freie Intervalle zwischen belegten Bereichen (Mitte + halbe Laenge + Abstand).
    const obstacles = entries.map(e => ({ a: e.s - half - e.length / 2 - minGap, b: e.s + half + e.length / 2 + minGap }))
    obstacles.sort((x, y) => x.a - y.a)
    const free = []
    let cursor = half + 0.5
    const end = info.length - half - 0.5
    for (const ob of obstacles) {
      if (ob.a > cursor) free.push({ a: cursor, b: Math.min(ob.a, end) })
      cursor = Math.max(cursor, ob.b)
      if (cursor >= end) break
    }
    if (cursor < end) free.push({ a: cursor, b: end })
    const usable = free.filter(f => f.b - f.a >= 0.8)
    if (!usable.length) return null
    let total = 0
    for (const f of usable) total += f.b - f.a
    let r = this.random() * total
    let pick = usable[usable.length - 1]
    for (const f of usable) {
      if (r < f.b - f.a) { pick = f; break }
      r -= f.b - f.a
    }
    const s = pick.a + this.random() * Math.max(0, pick.b - pick.a)
    // Kein Start auf einer Spur, deren Fahrzeugkasten an dieser Stelle einen
    // bereits vorhandenen Wagen auf einer ueberlappenden Garage-/Rampenspur
    // schneiden wuerde (z. B. Ausfahrtsrampe und Innenhofspur einer Tiefgarage).
    if (this._spawnSlotBlocked(laneId, sampleLaneInfo(info, s))) return null
    return s
  }

  _spawnSlotBlocked(laneId, sample) {
    if (!this.agents.length) return false
    const laneLayer = this.graph.getLane(laneId)?.layer ?? 0
    const specialLane = this._special3DLanes.has(laneId)
    const y = sample.y ?? 0
    for (const other of this.agents) {
      if (!other.position || !other.laneId || other.laneId === laneId) continue
      const dx = sample.x - other.position.x
      const dz = sample.z - other.position.z
      if (dx * dx + dz * dz >= 4.41) continue
      const oy = other.position.y ?? 0
      const dy = y - oy
      if (dy >= 1.5 || dy <= -1.5) continue
      const otherLayer = this.graph.getLane(other.laneId)?.layer ?? 0
      if (!specialLane && !this._special3DLanes.has(other.laneId) && laneLayer === otherLayer) continue
      const hit = overlap3D(
        { ...VEHICLE_3D_BOX, x: sample.x, y, z: sample.z },
        { ...VEHICLE_3D_BOX, x: other.position.x, y: oy, z: other.position.z },
      )
      if (hit.collide) return true
    }
    return false
  }

  _prepareFreshTrip(filters = {}) {
    const tries = filters.laneTries ?? 60
    for (let i = 0; i < tries; i++) {
      const laneId = this.catalog.pickStartLane(this.random, {
        excludeLaneIds: filters.excludeLaneIds,
        layer: filters.layer,
      })
      if (!laneId) continue
      const s = this._findSpawnSlot(laneId, this.options.spawnMinGap)
      if (s === null) continue
      const info = this.graph.getLaneInfo(laneId)
      const start = sampleLaneInfo(info, 0)
      const res = this.catalog.pickRoutable(this.random, {
        router: this.router,
        startLaneId: laneId,
        routeOptions: this._routeOptions(filters.routeOptions || {}),
        far: { x: start.x, z: start.z, minDistance: this.options.destinationMinDistance },
        tries: filters.destinationTries ?? 6,
        types: filters.types,
        districtType: filters.districtType,
      })
      if (!res) continue
      return { laneId, s, destination: res.destination, route: res.route }
    }
    return null
  }

  _placeAgent(agent, laneId, s, speed = 0) {
    const lane = this.graph.getLane(laneId)
    const info = this.graph.getLaneInfo(laneId)
    agent.laneId = laneId
    agent.layer = lane.layer
    agent.s = clampNumber(s, 0.5, Math.max(0.5, info.length - 0.5))
    const sample = sampleLaneInfo(info, agent.s)
    agent.position = { x: sample.x, y: Number.isFinite(sample.y) ? sample.y : 0, z: sample.z }
    agent.heading = Math.atan2(sample.dirX, sample.dirZ)
    agent.speed = speed
    agent.accelCommand = 0
    agent.length = agent.params.length
    agent.width = agent.params.width
  }

  // Erzeugt ein Fahrzeug. Optional mit fester Spur (laneId/s), festem Ziel
  // (destination / destinationLaneId / goalLaneId) oder fertiger Route (route).
  // Liefert den Agenten oder null; unerreichbare Ziele werden als Event gemeldet.
  spawnVehicle(def = {}) {
    const attempts = def.laneId ? 1 : Math.max(1, def.laneAttempts ?? 6)
    for (let attempt = 0; attempt < attempts; attempt++) {
      let laneId = def.laneId || null
      let s = Number.isFinite(def.s) ? def.s : null
      let autoDestination = null
      let autoRoute = null
      let randomLane = false
      if (laneId) {
        const lane = this.graph.getLane(laneId)
        const info = this.graph.getLaneInfo(laneId)
        if (!lane || !info || lane.isInternal) return null
        if (s === null) {
          s = this._findSpawnSlot(laneId, this.options.spawnMinGap)
          if (s === null) return null
        } else {
          s = clampNumber(s, 0.5, Math.max(0.5, info.length - 0.5))
          if (!this._isSpawnSpotFree(laneId, s, 0.2)) return null
        }
      } else {
        randomLane = true
        const prepared = this._prepareFreshTrip({
          excludeLaneIds: def.excludeLaneIds,
          destinationTries: 4,
        })
        if (!prepared) continue
        laneId = prepared.laneId
        s = prepared.s
        autoDestination = prepared.destination
        autoRoute = prepared.route
      }

      // Ziel und Route bestimmen.
      let destination = null
      let route = null
      const explicitDest = def.destination ?? def.destinationLaneId ?? def.goalLaneId ?? null
      if (def.route) {
        route = def.route
        if (route.laneIds && route.laneIds[0] === laneId) {
          if (explicitDest) {
            destination = this._normalizeDestination(typeof explicitDest === 'object' && explicitDest.s === undefined
              ? { ...explicitDest, laneId: route.goalLaneId, s: this.graph.getLaneInfo(route.goalLaneId).length * 0.5 }
              : explicitDest)
          } else {
            const goalInfo = this.graph.getLaneInfo(route.goalLaneId)
            const goalLane = this.graph.getLane(route.goalLaneId)
            destination = this._normalizeDestination({
              laneId: route.goalLaneId,
              s: goalInfo ? goalInfo.length * 0.5 : 1,
              park: goalLane ? !route.edges.some(e => e.kind === 'successor' || e.kind === 'layerTransition') : false,
            })
          }
          if (!destination) { route = null }
        } else {
          route = null
        }
      }
      if (!route && explicitDest) {
        destination = this._normalizeDestination(explicitDest)
        if (!destination) {
          this._destinationFailed(null, explicitDest, 'unknownLane')
          if (!randomLane) return null
          continue
        }
        route = this.router.findRoute(laneId, destination.laneId, this._routeOptions(def.routeOptions || {}))
        if (route && route.laneIds.length === 1 && destination.laneId === laneId && destination.s <= s + 0.5) {
          route = null
        }
        if (!route) {
          this._destinationFailed(null, explicitDest, 'unreachable', destination)
          if (!randomLane) return null
          continue
        }
      }
      if (!route && autoRoute && autoDestination) {
        route = autoRoute
        destination = this._normalizeDestination(autoDestination)
      }
      if (!route || !destination) {
        const info = this.graph.getLaneInfo(laneId)
        const lane = this.graph.getLane(laneId)
        const start = sampleLaneInfo(info, 0)
        const res = this.catalog.pickRoutable(this.random, {
          router: this.router,
          startLaneId: laneId,
          routeOptions: this._routeOptions(def.routeOptions || {}),
          far: { x: start.x, z: start.z, minDistance: this.options.destinationMinDistance },
          tries: 6,
        })
        if (!res) {
          this.stats.spawnFailed++
          if (!randomLane) return null
          continue
        }
        destination = this._normalizeDestination(res.destination)
        route = res.route
        if (!destination || !route) { this.stats.spawnFailed++; continue }
      }

      const profile = this._makeProfileDef(def.profile || def)
      const id = def.id || ('veh-' + this.nextVehicleId++)
      if (this.agentById.has(id)) throw new Error('TrafficSimulation: Fahrzeug-ID bereits vergeben: ' + id)
      const agent = new TrafficAgent({
        id,
        params: profile.params,
        desiredSpeedFactor: profile.desiredSpeedFactor,
        maxSpeed: profile.maxSpeed,
        color: profile.color,
        layer: this.graph.getLane(laneId).layer,
        createdAt: this.time,
      })
      this._placeAgent(agent, laneId, s, def.speed ?? 0)
      if (!this._claimParkingSpot(agent, destination)) {
        this._destinationFailed(agent, destination, 'spotUnavailable', destination)
        this.stats.spawnFailed++
        if (!randomLane) return null
        continue
      }
      agent.destination = destination
      this._syncAgentTarget(agent)
      if (!agent.assignRoute(route, this.time)) {
        this._releaseParkingSpot(agent, 'spawnFailed')
        this.stats.spawnFailed++
        if (!randomLane) return null
        continue
      }
      agent.tripCount = 1
      this.agents.push(agent)
      this.agentById.set(agent.id, agent)
      this.stats.spawned++
      this.stats.destinationsAssigned++
      this.emit('vehicleSpawned', agent, {
        laneId,
        s: agent.s,
        destination: publicDestination(destination),
        layer: agent.layer,
      })
      this.emit('destinationAssigned', agent, { destination: publicDestination(destination), routeLength: route.laneIds.length, cost: route.cost })
      return agent
    }
    this.stats.spawnFailed++
    return null
  }

  populate(count, def = {}) {
    let guard = 0
    const maxGuard = Math.max(20, count * 8)
    while (this.agents.length < count && guard++ < maxGuard) {
      const a = this.spawnVehicle(def)
      if (!a && guard > count * 2) break
    }
    return this.agents.length
  }

  // Setzt die Fahrzeugzahl auf count (spawnt auf oder baut die letzten ab).
  setAgentCount(count) {
    while (this.agents.length > count) {
      const agent = this.agents[this.agents.length - 1]
      this.controller.release(agent.id, this.time)
      this._releaseParkingSpot(agent, 'removed')
      this.agents.pop()
      this.agentById.delete(agent.id)
      this.stats.removed++
    }
    return this.populate(count)
  }

  // Entfernt ein Fahrzeug am Ort (kein Teleport) und erzeugt fuer die naechste
  // Fahrt ein neues Fahrzeug mit neuer ID an einer freien Startspur.
  _replaceAgent(agent, reason) {
    this.controller.release(agent.id, this.time)
    this._releaseParkingSpot(agent, reason)
    const oldIdx = this.agents.indexOf(agent)
    if (oldIdx >= 0) this.agents.splice(oldIdx, 1)
    this.agentById.delete(agent.id)
    this.stats.recycled++
    this.emit('vehicleRemoved', agent, { reason, laneId: agent.laneId, s: agent.s, layer: agent.layer })
    const prepared = this._prepareFreshTrip({ excludeLaneIds: new Set([agent.laneId]) })
    if (!prepared) {
      this.stats.removed++
      return false
    }
    const fresh = new TrafficAgent({
      id: 'veh-' + this.nextVehicleId++,
      params: agent.params,
      desiredSpeedFactor: agent.desiredSpeedFactor,
      maxSpeed: agent.maxSpeed,
      color: agent.color,
      layer: this.graph.getLane(prepared.laneId).layer,
      createdAt: this.time,
    })
    const dest = this._normalizeDestination(prepared.destination)
    this._placeAgent(fresh, prepared.laneId, prepared.s, 0)
    if (!dest || !this._claimParkingSpot(fresh, dest)) {
      this.stats.removed++
      return false
    }
    fresh.destination = dest
    this._syncAgentTarget(fresh)
    if (!fresh.assignRoute(prepared.route, this.time)) {
      this._releaseParkingSpot(fresh, 'spawnFailed')
      this.stats.removed++
      return false
    }
    fresh.tripCount = 1
    fresh.parkingTimer = 0
    if (oldIdx >= 0 && oldIdx <= this.agents.length) this.agents.splice(oldIdx, 0, fresh)
    else this.agents.push(fresh)
    this.agentById.set(fresh.id, fresh)
    this.stats.spawned++
    this.stats.respawned++
    this.stats.destinationsAssigned++
    this.emit('vehicleSpawned', fresh, {
      reason,
      replacementFor: agent.id,
      laneId: fresh.laneId,
      s: fresh.s,
      destination: publicDestination(dest),
      layer: fresh.layer,
      trip: fresh.tripCount,
    })
    this.emit('destinationAssigned', fresh, { destination: publicDestination(dest), routeLength: prepared.route.laneIds.length, cost: prepared.route.cost })
    return true
  }

  // ---------- Occupancy ----------

  _emptyOccupancy() {
    return {
      byLane: new Map(),
      leadOn() { return null },
      frontRearOn() { return { front: null, rear: null } },
    }
  }

  _buildOccupancy() {
    const byLane = new Map()
    const add = (laneId, agent, s) => {
      let list = byLane.get(laneId)
      if (!list) { list = []; byLane.set(laneId, list) }
      list.push({ agentId: agent.id, s, speed: agent.speed, length: agent.length, layer: agent.layer })
    }
    for (const agent of this.agents) {
      if (!agent.laneId) continue
      add(agent.laneId, agent, agent.s)
      if (agent.laneChange) {
        const toInfo = this.graph.getLaneInfo(agent.laneChange.toLaneId)
        if (toInfo) add(agent.laneChange.toLaneId, agent, Math.min(agent.s, toInfo.length))
      }
    }
    for (const list of byLane.values()) {
      list.sort((a, b) => a.s - b.s || (a.agentId < b.agentId ? -1 : 1))
    }
    const leadOn = (laneId, s, excludeId) => {
      const list = byLane.get(laneId)
      if (!list) return null
      for (let i = 0; i < list.length; i++) {
        const e = list[i]
        if (e.agentId === excludeId) continue
        if (e.s > s - 0.05) return e
        // Direkt hinter uns auf derselben Spur (nur relevant bei Rueckwaertskorrektur).
      }
      return null
    }
    const frontRearOn = (laneId, sRef, excludeId) => {
      const list = byLane.get(laneId)
      if (!list) return { front: null, rear: null }
      let front = null
      let rear = null
      for (let i = 0; i < list.length; i++) {
        const e = list[i]
        if (e.agentId === excludeId) continue
        if (e.s >= sRef - 1e-6) { front = e; break }
        rear = e
      }
      return { front, rear }
    }
    this.occupancy = { byLane, leadOn, frontRearOn }
  }

  // Prueft, ob hinter der Kreuzung genug Platz fuer das Fahrzeug ist.
  hasExitSpace(exitLaneId, vehicle, plan, forWaiter = false) {
    if (!exitLaneId) return true
    const info = this.graph.getLaneInfo(exitLaneId)
    if (!info) return false
    const vehLen = vehicle.length ?? 4.6
    const vehSpeed = Math.max(0, vehicle.speed ?? 6)
    const requiredCenter = (vehLen + 4.6) / 2 + 2.0 + vehSpeed * 0.62
    const entries = this.occupancy.byLane.get(exitLaneId)
    if (entries && entries.length) {
      for (let i = 0; i < entries.length; i++) {
        const e = entries[i]
        if (e.agentId === vehicle.id) continue
        if (e.s < requiredCenter) return false
        break
      }
    }
    // Zusaetzlich: Fahrzeuge, die gerade in dieselbe Ausgangsspur wechseln.
    const selfInfo = vehicle.laneId ? this.graph.getLane(vehicle.laneId) : null
    if (selfInfo && vehicle.laneId !== exitLaneId) {
      for (const agent of this.agents) {
        if (agent.id === vehicle.id) continue
        if (agent.laneChange && agent.laneChange.toLaneId === exitLaneId) {
          const sTo = Math.min(agent.s, info.length)
          if (sTo < requiredCenter) return false
        }
      }
    }
    return true
  }

  // ---------- Emissions / Events ----------

  emit(type, agent, data = {}) {
    const event = {
      seq: ++this.eventSeq,
      time: this.time,
      type,
      vehicleId: agent ? agent.id : (data.vehicleId ?? null),
      ...data,
    }
    this.events.push(event)
    this.eventCounts[type] = (this.eventCounts[type] || 0) + 1
    if (type === 'laneChangeStarted') this.stats.laneChangesStarted++
    else if (type === 'laneChangeCompleted') this.stats.laneChangesCompleted++
    else if (type === 'layerTransition') this.stats.layerTransitions++
    if (this.events.length > this.options.eventLogLimit) {
      this.events.splice(0, this.events.length - this.options.eventLogLimit)
    }
    return event
  }

  // ---------- Reroute-Helfer ----------

  _remainingRouteKey(agent) {
    return remainingRouteSignature(agent.route, agent.laneId)
  }

  _needsLaneChangeForbidden(agent, info) {
    // In der Naehe des Spurendes darf die aktuelle Spur nicht mehr per
    // Spurwechselkante verlassen werden (sonst wuerde die Route einen Wechsel
    // annehmen, der nicht mehr rechtzeitig moeglich ist).
    const remaining = info.length - agent.s
    const lcDist = Math.min(22, Math.max(8, agent.speed * 1.15 + 6))
    const minRemaining = Math.max(agent.params?.laneChangeMinRemaining ?? 12, lcDist + 3)
    return remaining < minRemaining
  }

  _applyReroute(agent, newRoute, meta = {}) {
    if (!newRoute || agent.laneChange) return false
    if (newRoute.laneIds[0] !== agent.laneId) return false
    const oldKey = this._remainingRouteKey(agent)
    const newKey = remainingRouteSignature(newRoute, agent.laneId)
    if (newKey === oldKey && !meta.force) return false
    agent.route = newRoute
    agent.routeIndex = 0
    agent.entryGranted = false
    agent.entryPlan = null
    agent.laneChangeMissed = false
    agent._missedReported = false
    agent.stopReason = null
    agent.rerouteCooldown = this.options.blockedRerouteCooldown
    this._syncAgentTarget(agent)
    this.stats.reroutes++
    this.stats.rerouteSuccess++
    this.emit('reroute', agent, {
      reason: meta.reason || 'reroute',
      routeLength: newRoute.laneIds.length,
      cost: newRoute.cost,
    })
    return true
  }

  _rerouteWithPenalties(agent, penalties, meta = {}) {
    if (!agent.destination) return false
    const info = this.graph.getLaneInfo(agent.laneId)
    const extra = { lanePenalties: penalties }
    if (info && this._needsLaneChangeForbidden(agent, info)) extra.forbidLaneChangeFrom = new Set([agent.laneId])
    const route = this.router.findRoute(agent.laneId, agent.destination.laneId, this._routeOptions(extra))
    if (!route) return false
    return this._applyReroute(agent, route, meta)
  }

  _handleMissedLaneChange(agent) {
    if (agent.rerouteCooldown > 0) return
    if (!agent._missedReported) {
      agent._missedReported = true
      this.stats.missedLaneChanges++
      this.emit('laneChangeMissed', agent, { laneId: agent.laneId, routeIndex: agent.routeIndex })
    }
    agent.rerouteCooldown = this.options.blockedRerouteCooldown
    const penalties = new Map()
    penalties.set(agent.laneId, 2.0)
    // Falls die Route vorher einen Spurwechsel auf eine bestimmte Zielspur wollte:
    const nextIdx = agent.routeIndex + 1
    if (agent.route && nextIdx < agent.route.laneIds.length) penalties.set(agent.route.laneIds[nextIdx], 4.0)
    const ok = this._rerouteWithPenalties(agent, penalties, { reason: 'missedLaneChange' })
    if (!ok) {
      agent.rerouteAttempts++
      this.emit('rerouteFailed', agent, { reason: 'missedLaneChange' })
    }
  }

  _handleRouteLoop(agent, loop) {
    if (agent.rerouteCooldown > 0) return
    const key = agent.id + '|' + loop.laneId
    const last = this.loopCooldowns.get(key)
    if (last !== undefined && this.time - last < this.options.deadlockCooldown) return
    this.loopCooldowns.set(key, this.time)
    this.stats.routeLoopsDetected++
    this.emit('routeLoopDetected', agent, { laneId: loop.laneId, visits: loop.visits, elapsed: loop.elapsed })
    const recent = recentLaneSet(agent.recentLaneVisits, this.time, this.options.routeLoopWindow)
    const penalties = new Map()
    for (const laneId of recent) penalties.set(laneId, (penalties.get(laneId) || 0) + 7.0)
    penalties.set(agent.laneId, (penalties.get(agent.laneId) || 0) + 4.0)
    agent.rerouteCooldown = this.options.blockedRerouteCooldown
    const ok = this._rerouteWithPenalties(agent, penalties, { reason: 'routeLoop' })
    if (!ok) this.emit('rerouteFailed', agent, { reason: 'routeLoop' })
  }

  // ---------- Stau / Deadlock ----------

  _leadChainHasStopReason(agent, reason) {
    let cur = agent
    for (let i = 0; i < 10 && cur; i++) {
      if (cur.stopReason === reason) return true
      if (!cur.leadVehicleId) return false
      const next = this.agentById.get(cur.leadVehicleId)
      if (!next || next === cur) return false
      cur = next
    }
    return false
  }

  _findLeadChainHasSignalStop(agent) {
    return this._leadChainHasStopReason(agent, 'signal')
  }

  // Blockiert ein anderer Spurwechsel im selben Takt dieselbe Zielspur?
  _laneChangeConflictBlockers(agent, toLaneId, sTo) {
    const blockers = []
    const minGap = agent.params?.minGap ?? 2.4
    for (const c of this._laneChangeClaims || []) {
      if (c.agentId === agent.id || c.toLaneId !== toLaneId) continue
      const half = (agent.length + c.length) / 2
      const delta = c.s - sTo
      let conflict
      if (delta >= 0) {
        const gapFront = delta - half
        const requiredFront = minGap + 2.0 + Math.max(0, agent.speed * 0.9 + 1.5)
        conflict = gapFront < requiredFront
      } else {
        const gapRear = -delta - half
        const closing = Math.max(0, c.speed - agent.speed)
        const requiredRear = minGap + 2.0 + Math.min(30, closing * 2.4)
        conflict = gapRear < requiredRear
      }
      if (conflict && !blockers.includes(c.agentId)) blockers.push(c.agentId)
    }
    return blockers.sort()
  }

  _controllerWaitAge(agent) {
    const waiter = this.controller.getWaiter(agent.id)
    return waiter ? this.time - waiter.since : 0
  }

  // Deterministische Vorfahrt an Zusammenfuehrungen (z. B. Rampenausfahrt
  // und Aisle-Einlauf): naechstes Fahrzeug am Spurende gewinnt.
  _mergeBlockers(agent, nextLaneId) {
    const out = []
    const ownInfo = this.graph.getLaneInfo(agent.laneId)
    if (!ownInfo) return out
    const ownRemaining = ownInfo.length - agent.s
    for (const other of this.agents) {
      if (other === agent || other._recycleNow || !other.route) continue
      const oi = other.routeIndex
      if (other.laneId === agent.laneId) continue
      if (other.route.laneIds[oi + 1] !== nextLaneId) continue
      const oe = other.route.edges[oi]
      if (!oe || (oe.kind !== 'successor' && oe.kind !== 'layerTransition')) continue
      const info = this.graph.getLaneInfo(other.laneId)
      if (!info) continue
      const otherRemaining = info.length - other.s
      if (otherRemaining > 30) continue
      if (otherRemaining < ownRemaining - 0.5 || (Math.abs(otherRemaining - ownRemaining) <= 0.5 && other.id < agent.id)) {
        out.push(other.id)
      }
    }
    return out.sort()
  }

  // Vorfahrt an Parkhaus-Ecken/-Muendungen: Dort treffen Ein- und Ausfahrten
  // auf einem gemeinsamen Knotenpunkt aufeinander, ohne eigene Kreuzung.
  // Das naehere Fahrzeug (bei Gleichstand kleinere ID) gewinnt; das andere
  // wartet vor der Ecke, bis der Gewinner den Knoten verlassen hat.
  _junctionBlockers(agent, nextLaneId) {
    const out = []
    const graph = this.graph
    const ownEnd = graph.getLaneEnd(agent.laneId)
    const ownInfo = graph.getLaneInfo(agent.laneId)
    if (!ownEnd || !ownInfo) return out
    const ownRemaining = ownInfo.length - agent.s
    const releaseDistance = 5.0
    for (const other of this.agents) {
      if (other === agent || other._recycleNow || !other.route) continue
      if (this._isParkingAgent(other)) continue
      if (other.laneId === agent.laneId) continue
      if ((other.layer ?? 0) !== (agent.layer ?? 0)) continue
      const oi = other.routeIndex
      const oEdges = other.route.edges || []
      const oNextId = other.route.laneIds[oi + 1] || null
      const oEdge = oEdges[oi] || null
      if (oNextId !== nextLaneId && oEdge && oEdge.kind !== 'successor' && oEdge.kind !== 'layerTransition') continue
      const otherEnd = graph.getLaneEnd(other.laneId)
      let otherRemaining = null
      if (otherEnd && Math.hypot(otherEnd.x - ownEnd.x, otherEnd.z - ownEnd.z) <= 0.75) {
        const info = graph.getLaneInfo(other.laneId)
        if (info) otherRemaining = info.length - other.s
      } else {
        // Fahrzeug hat den gemeinsamen Knoten bereits befahren (Start der
        // Zielspur liegt am eigenen Spurende) und ist noch im Konfliktbereich.
        const oLane = graph.getLane(other.laneId)
        if (oLane && other.s < releaseDistance && Math.hypot(oLane.start.x - ownEnd.x, oLane.start.z - ownEnd.z) <= 0.75) {
          otherRemaining = -other.s
        }
      }
      if (otherRemaining === null || otherRemaining > 30) continue
      if (otherRemaining < ownRemaining - 0.5 || (Math.abs(otherRemaining - ownRemaining) <= 0.5 && String(other.id) < String(agent.id))) {
        out.push(other.id)
      }
    }
    return out.sort()
  }

  _classifyBlocked(agent) {
    const reason = agent.stopReason
    if (reason === 'downstreamBlocked') return 'downstreamBlocked'
    if (reason === 'laneChange' || reason === 'laneChangeMissed') return 'laneChange'
    if (reason === 'deadEnd' || reason === 'laneEnd') return 'laneEnd'
    if (reason === 'noRoute') return 'noRoute'
    if (reason === 'rampBlocked') return 'rampBlocked'
    if (reason === 'yield' || reason === 'parking') return agent.entryPlan || agent.waitingFor.length ? 'intersection' : classifyBlockage(agent)
    if (agent.leadVehicleId) return this._leadChainHasStopReason(agent, 'rampBlocked') ? 'rampBlocked' : 'leaderStopped'
    return classifyBlockage(agent)
  }

  _collectBlockedBy(agent) {
    const ids = new Set()
    for (const id of agent.waitingFor || []) if (this.agentById.has(id)) ids.add(id)
    if (agent.leadVehicleId && this.agentById.has(agent.leadVehicleId) && agent.speed < 0.3) ids.add(agent.leadVehicleId)
    for (const id of this.controller.getBlockingVehicles(agent.id)) if (this.agentById.has(id)) ids.add(id)
    if (!ids.size && agent.destination) {
      const res = this.controller.getReservation(agent.id)
      let exitLaneId = res && res.plan ? res.plan.exitLaneId : null
      if (!exitLaneId && agent.stopReason === 'downstreamBlocked') {
        // Wartet vor der Kreuzung, ohne Reservierung: Blockierer auf der Ausgangsspur suchen.
        const plan = buildIntersectionPlan(agent.route, agent.routeIndex, this.graph)
        if (plan) exitLaneId = plan.exitLaneId
      }
      if (!exitLaneId && agent.stopReason === 'rampBlocked' && agent.route) {
        // Wartet vor der Rampe: Blockierer auf der Zielspur hinter dem Ebenenwechsel suchen.
        const edge = agent.routeIndex < agent.route.edges.length ? agent.route.edges[agent.routeIndex] : null
        const nextId = agent.routeIndex + 1 < agent.route.laneIds.length ? agent.route.laneIds[agent.routeIndex + 1] : null
        if (edge && edge.kind === 'layerTransition' && nextId) {
          const required = (agent.length + 4.6) / 2 + 2.0 + Math.max(0, agent.speed) * 0.62
          for (const e of this._laneAgentEntries(nextId)) if (e.s < required) ids.add(e.agentId)
        }
      }
      if (exitLaneId && this.graph.getLaneInfo(exitLaneId)) {
        const entries = this._laneAgentEntries(exitLaneId)
        for (const e of entries) if (e.s < 14) ids.add(e.agentId)
      }
    }
    ids.delete(agent.id)
    return [...ids].sort()
  }

  _tryBlockedReroute(agent) {
    if (agent.rerouteCooldown > 0 || agent.laneChange) return false
    if (agent.rerouteAttempts >= this.options.blockedMaxReroutes) return false
    agent.rerouteAttempts++
    const penalties = new Map()
    const add = (laneId, p) => { if (laneId) penalties.set(laneId, (penalties.get(laneId) || 0) + p) }
    add(agent.laneId, 12.0)
    for (const id of agent.blockedBy) {
      const other = this.agentById.get(id)
      if (other) {
        add(other.laneId, 22.0)
        if (other.laneChange) add(other.laneChange.toLaneId, 8.0)
      }
    }
    const plan = buildIntersectionPlan(agent.route, agent.routeIndex, this.graph)
    if (plan) {
      if (agent.stopReason === 'downstreamBlocked' && plan.exitLaneId) add(plan.exitLaneId, 40.0)
      for (const laneId of plan.internalLanes) add(laneId, 3.0)
    }
    const recent = recentLaneSet(agent.recentLaneVisits, this.time, 20)
    for (const laneId of recent) add(laneId, 3.0)
    agent.rerouteCooldown = this.options.blockedRerouteCooldown
    const ok = this._rerouteWithPenalties(agent, penalties, { reason: 'blocked' })
    if (!ok) this.emit('rerouteFailed', agent, { reason: 'blocked' })
    return ok
  }

  _updateStuckAndBlocked(dt) {
    const time = this.time
    for (const agent of this.agents) {
      if (agent._recycleNow) continue
      agent.rerouteCooldown = Math.max(0, agent.rerouteCooldown - dt)
      if (this._isParkingAgent(agent)) {
        agent.stuckTime = 0
        continue
      }
      // Rotlicht-/Ampelstau ist kein Deadlock: Wartezeit an der Ampel nicht
      // als Stillstand aufbauen, damit das Anfahren bei Gruen nicht sofort
      // als Blockade gemeldet wird.
      if (!agent.blockedFlag && this._findLeadChainHasSignalStop(agent)) {
        agent.stuckTime = 0
        continue
      }
      if (agent.speed < 0.25) agent.stuckTime += dt
      else agent.stuckTime = 0
      if (agent.blockedFlag) {
        if (agent.speed > this.options.blockedRecoverSpeed) {
          agent.blockedFlag = false
          agent.blockedReason = null
          agent.blockedBy = []
          agent.blockedTime = 0
          agent.rerouteAttempts = 0
          agent.stuckTime = 0
          this.emit('blockedRecovered', agent, {})
          continue
        }
        agent.blockedTime += dt
      } else {
        agent.blockedTime = 0
      }
      if (agent.stuckTime < this.options.blockedThreshold) continue
      if (agent.blockedFlag) {
        if (agent.blockedTime >= this.options.blockedGiveUpTime - 0.001) {
          agent._recycleNow = true
          agent._recycleReason = 'blockedTimeout'
          continue
        }
        if (agent.blockedTime >= this.options.blockedRerouteCooldown && agent.rerouteAttempts < this.options.blockedMaxReroutes) {
          this._tryBlockedReroute(agent)
        }
        continue
      }
      // Ursachenpruefung: Rotlicht-/Ampelstau ist kein Deadlock.
      if (this._findLeadChainHasSignalStop(agent)) continue
      const stopReason = agent.stopReason
      if ((stopReason === 'yield' || stopReason === 'downstreamBlocked') &&
          this._controllerWaitAge(agent) < this.options.blockedThreshold + this.controller.options.fairnessTime) {
        continue
      }
      // Neuer Blockadezustand.
      agent.blockedFlag = true
      agent.blockedTime = dt
      agent.blockedReason = this._classifyBlocked(agent)
      agent.blockedBy = this._collectBlockedBy(agent)
      agent.blockedEvents++
      this.stats.blockedEvents++
      if (stopReason === 'downstreamBlocked') this.stats.downstreamBlockedEvents++
      if (stopReason === 'signal') this.stats.signalWaitEvents++
      this.emit('vehicleBlocked', agent, {
        reason: agent.blockedReason,
        stopReason,
        blockedBy: [...agent.blockedBy],
        laneId: agent.laneId,
        layer: agent.layer,
      })
      this._tryBlockedReroute(agent)
    }
  }

  _detectAndResolveDeadlocks() {
    const time = this.time
    const waitFor = new Map()
    for (const agent of this.agents) {
      if (agent._recycleNow) continue
      if (agent.parkingTimer > 0) continue
      const deps = new Set()
      for (const id of agent.waitingFor || []) deps.add(id)
      if (agent.leadVehicleId && agent.speed < 0.6) deps.add(agent.leadVehicleId)
      if (agent.blockedFlag) {
        for (const id of agent.blockedBy || []) deps.add(id)
      }
      if (agent.entryPlan || this.controller.hasReservation(agent.id) || this.controller.getWaiter(agent.id)) {
        for (const id of this.controller.getBlockingVehicles(agent.id)) deps.add(id)
      }
      deps.delete(agent.id)
      const valid = []
      for (const id of deps) {
        const other = this.agentById.get(id)
        if (other && !other._recycleNow) valid.push(id)
      }
      if (valid.length) waitFor.set(agent.id, valid)
    }
    const cycles = detectWaitForCycles(waitFor)
    if (!cycles.length) return
    for (const cycle of cycles) {
      // Nur echte Stillstands-Zyklen verfolgen: kurzfristiges Warten beim
      // Anfahren oder bei einem laufenden Spurwechsel ist kein Deadlock.
      const allStalled = cycle.every(id => {
        const a = this.agentById.get(id)
        if (!a) return false
        if (a.blockedFlag) return true
        return a.speed < 0.8 && a.stuckTime >= this.options.blockedThreshold * 0.6
      })
      if (!allStalled) continue
      const key = [...cycle].sort().join('|')
      const last = this.recentDeadlockSignatures.get(key)
      if (last !== undefined && time - last < this.options.deadlockCooldown) continue
      this.recentDeadlockSignatures.set(key, time)
      this.stats.deadlocksDetected++
      this.emit('deadlockDetected', null, { vehicleId: cycle[0], vehicles: [...cycle], time })
      const victimId = chooseCycleVictim(cycle)
      const victim = this.agentById.get(victimId)
      if (!victim) continue
      let resolved = false
      if (!victim.laneChange && victim.destination) {
        const penalties = new Map()
        for (const id of cycle) {
          const a = this.agentById.get(id)
          if (a) penalties.set(a.laneId, (penalties.get(a.laneId) || 0) + 22.0)
        }
        penalties.set(victim.laneId, (penalties.get(victim.laneId) || 0) + 12.0)
        resolved = this._rerouteWithPenalties(victim, penalties, { reason: 'deadlock' })
      }
      if (resolved) {
        victim.blockedFlag = false
        victim.stuckTime = 0
        this.stats.deadlocksResolved++
        this.emit('deadlockResolved', victim, { method: 'reroute', vehicles: [...cycle] })
      } else {
        victim._recycleNow = true
        victim._recycleReason = 'deadlock'
        this.stats.deadlocksResolved++
        this.emit('deadlockResolved', victim, { method: 'replace', vehicles: [...cycle] })
      }
    }
  }

  // ---------- Sicherheitsnetz gegen Ueberlappung ----------

  _applyCollisionSafety() {
    const byLane = new Map()
    for (const agent of this.agents) {
      if (!agent.laneId) continue
      // Fahrzeuge im Parkvorgang stehen versetzt in ihrer Parkbucht und
      // duerfen nicht als Spurhindernis auf der Aisle gewertet werden.
      if (this._isParkingAgent(agent)) continue
      let list = byLane.get(agent.laneId)
      if (!list) { list = []; byLane.set(agent.laneId, list) }
      list.push(agent)
    }
    for (const [laneId, list] of byLane) {
      if (list.length < 2) continue
      list.sort((a, b) => a.s - b.s || (a.id < b.id ? -1 : 1))
      for (let i = 0; i < list.length - 1; i++) {
        const back = list[i]
        const front = list[i + 1]
        this.stats.collisionChecks++
        if (back.laneChange || front.laneChange) continue
        const gap = front.s - back.s - (back.length + front.length) / 2
        if (gap >= -0.02) continue
        this.stats.collisionWarnings++
        if (this.stats.collisionWarnings <= 20 || this.stats.collisionWarnings % 50 === 0) {
          this.emit('collisionWarning', back, { other: front.id, laneId, gap })
        }
        const overlap = -gap + 0.03
        const target = back.s - overlap
        const minS = 0.3
        if (target >= minS) {
          back.s = target
          if (back.speed > front.speed) back.speed = front.speed
          back._updatePosition({ graph: this.graph })
          this.stats.safetyClamps++
        }
      }
    }
  }

    // 3D-Sicherheitsnetz fuer Ebenenwechsel, Rampen und Parkhausspuren: nutzt
  // die tatsaechliche Fahrzeughoehe und den 3D-Overlap. Spurgebundene
  // normale Strassenknoten bleiben Sache des Kreuzungskontrollers.
  _apply3DCollisionSafety() {
    if (this.agents.length < 2) return
    const specialLanes = this._special3DLanes
    const bucketSize = 6
    const buckets = new Map()
    for (const agent of this.agents) {
      // Geparkte Fahrzeuge liegen in ihrer Parkbucht ausserhalb der Fahrspur
      // und sind kein 3D-Kollisionspartner fuer den fliessenden Verkehr.
      if (this._isParkingAgent(agent)) continue
      if (agent.laneChange || !agent.laneId || !agent.position || !Number.isFinite(agent.position.x)) continue
      const cx = Math.floor(agent.position.x / bucketSize)
      const cz = Math.floor(agent.position.z / bucketSize)
      const relevantA = specialLanes.has(agent.laneId)
      for (let dx = -1; dx <= 1; dx++) {
        for (let dz = -1; dz <= 1; dz++) {
          const bucket = buckets.get((cx + dx) + '|' + (cz + dz))
          if (!bucket) continue
          for (const other of bucket) {
            if (other.laneId === agent.laneId) continue
            if (!relevantA && !specialLanes.has(other.laneId) && (agent.layer ?? 0) === (other.layer ?? 0)) continue
            this.stats.collisionChecks++
            // Schnelle Vorpruefung (Kreisradius 2.1 m, Hoehe 1.5 m), erst dann
            // die vollstaendige 3D-Overlap-Auswertung.
            const ax = agent.position.x
            const az = agent.position.z
            const ddx = ax - other.position.x
            const ddz = az - other.position.z
            if (ddx * ddx + ddz * ddz >= 4.41) continue
            const dy = (agent.position.y ?? 0) - (other.position.y ?? 0)
            if (dy >= 1.5 || dy <= -1.5) continue
            const hit = overlap3D(
              { ...VEHICLE_3D_BOX, x: ax, y: agent.position.y ?? 0, z: az },
              { ...VEHICLE_3D_BOX, x: other.position.x, y: other.position.y ?? 0, z: other.position.z },
            )
            if (!hit.collide) continue
            this.stats.collisionWarnings++
            if (this.stats.collisionWarnings <= 20 || this.stats.collisionWarnings % 50 === 0) {
              this.emit('collisionWarning', agent, { other: other.id, laneId: agent.laneId, otherLaneId: other.laneId, gap: Number.isFinite(hit.distance) ? -hit.distance : 0, mode: '3d' })
            }
            const victim = agent.id > other.id ? agent : other
            const otherAgent = victim === agent ? other : agent
            if (victim.s > 0.3) {
              victim.s = Math.max(0.3, victim.s - 0.3)
              victim.speed = Math.min(victim.speed, otherAgent.speed)
              if (typeof victim._updatePosition === 'function') victim._updatePosition({ graph: this.graph })
              this.stats.safetyClamps++
            }
          }
        }
      }
      const k = cx + '|' + cz
      let bucket = buckets.get(k)
      if (!bucket) { bucket = []; buckets.set(k, bucket) }
      bucket.push(agent)
    }
  }

  // Erweiterte Deadlock-Analyse und Diagnose (Phase 7). Standardmaessig alle
  // 2 Simulationssekunden; per Option analysisInterval abschaltbar/steuerbar.
  _refreshExpertAnalysis() {
    const interval = this.options.analysisInterval ?? 2.0
    if (!(interval > 0)) return
    const every = Math.max(1, Math.round(interval / Math.max(1e-6, this.options.dt || 0.05)))
    if (this.stepCount % every !== 0) return
    let t0 = nowMs()
    this._deadlockAnalysis = analyzeTrafficDeadlocks(this, this.options.analysisOptions || {})
    this._deadlockAnalysisWallMs = nowMs() - t0
    t0 = nowMs()
    this._diagnostics = this.runDiagnostics({ deadlockAnalysis: this._deadlockAnalysis, analysisOptions: this.options.analysisOptions || {} })
    this._diagnosticsWallMs = nowMs() - t0
    this._lastDiagnostics = this._diagnostics
    this._lastDeadlockAnalysis = this._deadlockAnalysis
  }

  analyzeDeadlocks(options = {}) {
    return analyzeTrafficDeadlocks(this, options)
  }

  runDiagnostics(options = {}) {
    return runDiagnostics(this, options)
  }

  getDeadlockAnalysis() { return this._deadlockAnalysis || this.analyzeDeadlocks() }
  getDiagnostics() { return this._diagnostics || this.runDiagnostics() }
  getExpertAnalysis() {
    return {
      deadlocks: this._deadlockAnalysis,
      diagnostics: this._diagnostics,
      deadlockAnalysisMs: this._deadlockAnalysisWallMs,
      diagnosticsMs: this._diagnosticsWallMs,
      stepCount: this.stepCount,
    }
  }

  // ---------- Parken / Ankunft ----------
  _startParking(agent) {
    agent.parkingTimer = this.options.parkingDuration
    agent.parkingElapsed = 0
    agent.parkingBay = null
    const dest = agent.destination
    let spot = null
    if (dest && dest.parkingSpotId) {
      const res = this.parkingManager.occupy(dest.parkingSpotId, agent.id, this.time)
      if (res.ok) {
        spot = res.spot
        if (!res.alreadyOccupied) this.stats.parkingOccupied++
        agent.parkingBay = { x: spot.x, y: spot.y, z: spot.z, heading: spot.angle ?? spot.heading }
        this.stats.parkingManeuvers++
      }
    }
    agent.state = TRAFFIC_STATES.PARKING
    agent.stopReason = 'parking'
    agent.speed = 0
    agent.acceleration = 0
    agent.braking = 0
    agent.accelCommand = 0
    this.stats.parkingStops++
    this.emit('parkingStarted', agent, {
      destinationLaneId: dest?.laneId || agent.laneId,
      destination: publicDestination(dest),
      duration: this.options.parkingDuration,
      spotId: spot ? spot.id : null,
      garageId: spot ? spot.garageId : null,
      layer: spot ? spot.layer : agent.layer,
    })
  }

  _processArrivalsAndParking(dt) {
    for (const agent of this.agents) {
      if (agent._recycleNow) continue
      if (agent.parkingTimer > 0) {
        agent.parkingTimer -= dt
        if (agent.parkingTimer <= 0) {
          agent.parkingTimer = 0
          const released = this._releaseParkingSpot(agent, 'parkingComplete')
          this.emit('parkingCompleted', agent, { spotId: released ? released.id : null, garageId: released ? released.garageId : null, layer: released ? released.layer : agent.layer, duration: this.options.parkingDuration })
          agent.parkingBay = null
          agent._recycleNow = true
          agent._recycleReason = 'parkingComplete'
          agent.tripsCompleted = (agent.tripsCompleted || 0) + 1
          this.stats.tripsCompleted++
        }
        continue
      }
      const dest = agent.destination
      if (!dest || dest.laneId !== agent.laneId) continue
      if (dest.park) {
        if (agent.s >= dest.s - 0.55 && agent.speed < 0.4) {
          // Die Fahrt zaehlt erst nach Abschluss des Parkmanoevers als erledigt.
          this.emit('destinationReached', agent, { destination: publicDestination(dest) })
          this._startParking(agent)
        }
      } else if (agent.s >= dest.s - 0.35) {
        agent.tripsCompleted = (agent.tripsCompleted || 0) + 1
        this.stats.tripsCompleted++
        this.emit('destinationReached', agent, { destination: publicDestination(dest) })
        const ok = this._assignRandomDestination(agent)
        if (!ok) {
          agent._recycleNow = true
          agent._recycleReason = 'noNewDestination'
        }
      }
    }
  }

  // ---------- Simulationsschritt ----------

  step(dt = this.dt) {
    const t0 = nowMs()
    this.time += dt
    // Rundung verhindert Fliesskomma-Drift in Zeitvergleichen.
    this.time = Math.round(this.time * 1e6) / 1e6
    const time = this.time
    this.stepCount++

    this._recycleQueue = []
    this._laneChangeClaims = []
    this._buildOccupancy()

    const ctx = {
      time,
      dt,
      graph: this.graph,
      router: this.router,
      catalog: this.catalog,
      controller: this.controller,
      options: this.options,
      occupancy: this.occupancy,
      emit: (type, agent, data) => this.emit(type, agent, data),
      hasExitSpace: (exitLaneId, vehicle, plan, forWaiter) => this.hasExitSpace(exitLaneId, vehicle, plan, forWaiter),
      mergeBlockers: (agent, nextLaneId) => this._mergeBlockers(agent, nextLaneId),
      junctionBlockers: (agent, nextLaneId) => this._junctionBlockers(agent, nextLaneId),
      onMissedLaneChange: agent => this._handleMissedLaneChange(agent),
      onRouteLoop: (agent, loop) => this._handleRouteLoop(agent, loop),
      onLaneChangeStarted: (agent, toLaneId, sTo) => {
        const info = this.graph.getLaneInfo(toLaneId)
        this._laneChangeClaims.push({
          agentId: agent.id,
          toLaneId,
          s: info ? Math.min(sTo ?? agent.s, info.length) : agent.s,
          length: agent.length,
          speed: agent.speed,
        })
      },
      laneChangeBlockers: (agent, toLaneId, sTo) => this._laneChangeConflictBlockers(agent, toLaneId, sTo),
      onIntersectionEntered: (agent, oldLaneId, nextLane, edge) => {
        this.controller.markInside(agent.id, time)
        this.stats.intersectionEntries++
      },
      onIntersectionExited: (agent, oldLaneId, nextLane, edge) => {
        this.controller.release(agent.id, time)
        this.stats.intersectionExits++
      },
    }

    // 1. Entscheidungen
    for (const agent of this.agents) agent.planStep(ctx)
    // 2. Integration
    for (const agent of this.agents) agent.advance(ctx, dt)
    // 3. Nachbearbeitung
    this.controller.prune(time, id => this.agentById.get(id))
    const controllerEvents = this.controller.drainEvents()
    for (const ev of controllerEvents) {
      this.emit(ev.type, null, { vehicleId: ev.vehicleId, ...ev })
    }
    this._applyCollisionSafety()
    this._apply3DCollisionSafety()
    this._processArrivalsAndParking(dt)
    this._updateStuckAndBlocked(dt)
    this._detectAndResolveDeadlocks()

    // 4. Recycling / Neustart
    const recycles = this.agents.filter(a => a._recycleNow)
    for (const agent of recycles) {
      if (!this.agentById.has(agent.id)) continue
      const reason = agent._recycleReason || 'recycle'
      if (reason === 'deadlock' && this.agents.length <= 1) continue
      this._replaceAgent(agent, reason)
    }

    // Erweiterte Deadlock-Analyse/Diagnose nach dem Recycling.
    this._refreshExpertAnalysis()

    // Kennzahlen
    for (const agent of this.agents) {
      if (agent.braking > 4.5 && Math.max(agent.speed, agent._prevSpeed || 0) > 1.5) {
        this.stats.hardBrakes++
        if (!agent.wasHardBraking) {
          agent.wasHardBraking = true
          this.stats.hardBrakeEvents++
        }
      } else if (agent.braking < 1.0) {
        agent.wasHardBraking = false
      }
      agent.distToTarget = agent.destination
        ? Math.hypot(agent.position.x - agent.destination.x, agent.position.z - agent.destination.z)
        : null
    }

    const elapsed = nowMs() - t0
    this.lastStepMs = elapsed
    this._stepMsSum += elapsed
    this._stepMsCount++
    if (elapsed > (this._maxStepMs || 0)) this._maxStepMs = elapsed
    return this.getSummary()
  }

  advance(seconds, dt = this.dt) {
    const steps = Math.max(1, Math.round(seconds / dt))
    for (let i = 0; i < steps; i++) this.step(dt)
    return this.getStats()
  }

  run(seconds, options = {}) {
    const dt = options.dt ?? this.dt
    const steps = Math.max(1, Math.round(seconds / dt))
    for (let i = 0; i < steps; i++) {
      this.step(dt)
      if (typeof options.onStep === 'function') options.onStep(this, i)
    }
    return this.getStats()
  }

  // ---------- Statistik ----------

  getSummary() {
    const states = {}
    for (const s of TRAFFIC_STATE_LIST) states[s] = 0
    let speedSum = 0
    let maxSpeed = 0
    let blocked = 0
    for (const a of this.agents) {
      states[a.state] = (states[a.state] || 0) + 1
      speedSum += a.speed
      if (a.speed > maxSpeed) maxSpeed = a.speed
      if (a.blockedFlag) blocked++
    }
    const n = this.agents.length
    return {
      time: this.time,
      steps: this.stepCount,
      vehicles: n,
      states,
      avgSpeed: n ? speedSum / n : 0,
      maxSpeed,
      blockedVehicles: blocked,
      tripsCompleted: this.stats.tripsCompleted,
    }
  }

  getStats() {
    const summary = this.getSummary()
    return {
      ...summary,
      seed: this.seed,
      dt: this.dt,
      stats: { ...this.stats },
      eventCounts: { ...this.eventCounts },
      controller: this.controller.getStats(),
      signals: this.signalSystem ? this.signalSystem.describe() : null,
      router: this.router.getStats(),
      graph: this.graph.getStats(),
      catalog: this.catalog.getStats(),
      parking: this.parkingManager ? this.parkingManager.getStats() : null,
      blocked: {
        roads: this.blockedRoads.size,
        lanes: this.blockedLanes.size,
        intersections: this.blockedIntersections.size,
        layers: this.blockedLayers.size,
        lanePenalties: this.lanePenalties.size,
      },
      performance: {
        lastStepMs: this.lastStepMs,
        avgStepMs: this._stepMsCount ? this._stepMsSum / this._stepMsCount : 0,
        maxStepMs: this._maxStepMs || 0,
        steps: this._stepMsCount,
      },
    }
  }
}

function publicDestination(dest) {
  if (!dest) return null
  return {
    id: dest.id,
    type: dest.type,
    subtype: dest.subtype,
    label: dest.label,
    laneId: dest.laneId,
    s: dest.s,
    x: dest.x,
    z: dest.z,
    layer: dest.layer,
    park: dest.park,
    districtId: dest.districtId,
    infrastructureId: dest.infrastructureId,
    kind: dest.kind,
    layerChangeTarget: dest.layerChangeTarget,
    parkingSpotId: dest.parkingSpotId || null,
    garageId: dest.garageId || null,
  }
}

export function createTrafficSimulation(input, options = {}) {
  return new TrafficSimulation(input, options)
}
