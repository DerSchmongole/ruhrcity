// Kreuzungskontroller: verwaltet Reservierungen fuer Konfliktbereiche,
// Vorfahrt/Fairness, Ampelabfrage (Phase-5-Schnittstelle), Platz hinter der
// Kreuzung und die Erkennung blockierter Kreuzungen.
// Reine Logik ohne Three.js/DOM.

import { polylinesWithin } from './lane-geometry.js'
import { TrafficSignalProvider, SIGNAL_STATES, normalizeSignalState } from './traffic-signals.js'

export const DEFAULT_INTERSECTION_OPTIONS = Object.freeze({
  conflictDistance: 2.6,     // m, Abstand ab dem sich interne Spuren als Konflikt gelten
  reservationTimeout: 9.0,   // s, gueltige Reservierung vor dem Einfahren
  occupancyTimeout: 10.0,    // s, Stillstand innerhalb der Kreuzung bis zur Blockademeldung
  maxInsideTime: 45.0,       // s, Sicherheitsgrenze fuer eine Reservierung
  fairnessTime: 6.0,         // s, ab dieser Wartezeit verliert der Vorrang an Gewicht
  rightOfWay: true,
  signalProvider: null,
})

// Baut aus einer Route den Einfahrplan fuer die naechste Kreuzung.
// routeIndex zeigt auf die aktuelle Spur; die naechste Kante fuehrt in eine
// interne Kreuzungsspur.
export function buildIntersectionPlan(route, routeIndex, graph) {
  if (!route) return null
  if (routeIndex < 0 || routeIndex + 1 >= route.laneIds.length) return null
  const nextLaneId = route.laneIds[routeIndex + 1]
  const nextLane = graph.getLane(nextLaneId)
  if (!nextLane || !nextLane.isInternal) return null
  const intersectionId = nextLane.intersectionId
  const internalLanes = [nextLaneId]
  let k = routeIndex + 2
  while (k < route.laneIds.length) {
    const laneId = route.laneIds[k]
    const lane = graph.getLane(laneId)
    if (!lane) break
    if (lane.isInternal && lane.intersectionId === intersectionId) {
      internalLanes.push(laneId)
      k++
      continue
    }
    break
  }
  let exitLaneId = null
  let exitLayer = nextLane.layer
  if (k < route.laneIds.length) {
    const exitLane = graph.getLane(route.laneIds[k])
    if (exitLane && !exitLane.isInternal) {
      exitLaneId = exitLane.id
      exitLayer = exitLane.layer
    }
  }
  return {
    intersectionId,
    inLaneId: route.laneIds[routeIndex],
    internalLanes,
    exitLaneId,
    exitLayer,
    edgeIndex: routeIndex,
    layerChange: exitLayer !== nextLane.layer,
  }
}

function samePlan(a, b) {
  if (!a || !b) return false
  if (a.intersectionId !== b.intersectionId) return false
  if (a.inLaneId !== b.inLaneId) return false
  if ((a.exitLaneId || null) !== (b.exitLaneId || null)) return false
  if (a.internalLanes.length !== b.internalLanes.length) return false
  for (let i = 0; i < a.internalLanes.length; i++) {
    if (a.internalLanes[i] !== b.internalLanes[i]) return false
  }
  return true
}

export class IntersectionController {
  constructor(network, graph, options = {}) {
    if (!network || !graph) throw new Error('IntersectionController: Netzwerk und Graph erforderlich')
    this.network = network
    this.graph = graph
    this.options = { ...DEFAULT_INTERSECTION_OPTIONS, ...options }
    this.signalProvider = this.options.signalProvider || new TrafficSignalProvider()
    this.intersections = new Map()
    this.reservations = new Map()
    this.waiting = new Map()
    this.events = []
    this.waitSequence = 0
    this.lastTime = 0
    this.stats = {
      intersections: 0,
      internalLanePairs: 0,
      conflictPairs: 0,
      grants: 0,
      signalStops: 0,
      yellowStops: 0,
      downstreamBlocks: 0,
      yields: 0,
      entered: 0,
      exited: 0,
      releases: 0,
      staleReleases: 0,
      blockedIntersectionsReported: 0,
    }
    this._buildIntersections()
  }

  _buildIntersections() {
    const dist = this.options.conflictDistance
    for (const ix of this.network.getAllIntersections()) {
      const internalLaneIds = []
      for (const laneId of ix.internalLaneIds) {
        const info = this.graph.getLaneInfo(laneId)
        if (info) internalLaneIds.push(laneId)
      }
      const conflictMap = new Map()
      for (const id of internalLaneIds) conflictMap.set(id, new Set([id]))
      let pairs = 0
      let conflicts = 0
      for (let i = 0; i < internalLaneIds.length; i++) {
        for (let j = i + 1; j < internalLaneIds.length; j++) {
          pairs++
          const a = internalLaneIds[i]
          const b = internalLaneIds[j]
          const infoA = this.graph.getLaneInfo(a)
          const infoB = this.graph.getLaneInfo(b)
          // Schnelle Bounding-Box-Vorpruefung.
          if (infoA.maxX + dist < infoB.minX || infoB.maxX + dist < infoA.minX ||
              infoA.maxZ + dist < infoB.minZ || infoB.maxZ + dist < infoA.minZ) continue
          if (polylinesWithin(infoA.points, infoB.points, dist)) {
            conflictMap.get(a).add(b)
            conflictMap.get(b).add(a)
            conflicts++
          }
        }
      }
      this.intersections.set(ix.id, {
        id: ix.id,
        intersection: ix,
        layer: ix.layer,
        internalLaneIds,
        internalSet: new Set(internalLaneIds),
        conflictMap,
      })
      this.stats.intersections++
      this.stats.internalLanePairs += pairs
      this.stats.conflictPairs += conflicts
    }
  }

  setSignalProvider(provider) {
    this.signalProvider = provider || new TrafficSignalProvider()
    if (this.signalProvider.prepare) {
      this.signalProvider.prepare({ controller: this, graph: this.graph, network: this.network })
    }
    return this.signalProvider
  }

  getSignalState(intersectionId, laneId, time, context = {}) {
    if (!intersectionId) return SIGNAL_STATES.GREEN
    let raw
    try {
      raw = this.signalProvider.getState(intersectionId, laneId, time, context || {})
    } catch (err) {
      return SIGNAL_STATES.GREEN
    }
    const state = normalizeSignalState(raw)
    return state === SIGNAL_STATES.UNKNOWN ? SIGNAL_STATES.GREEN : state
  }

  // Liefert Ampelzustand plus Schutzart ('protected' | 'permissive') und
  // optional bewegungsspezifische Information (z. B. yieldTo).
  getSignalInfo(intersectionId, laneId, time, context = {}) {
    if (!intersectionId) return { state: SIGNAL_STATES.GREEN, protection: 'protected' }
    try {
      if (typeof this.signalProvider.getInfo === 'function') {
        const info = this.signalProvider.getInfo(intersectionId, laneId, time, context || {}) || {}
        const state = normalizeSignalState(info.state)
        const protection = info.protection === null ? null : (info.protection || 'protected')
        return {
          ...info,
          state: state === SIGNAL_STATES.UNKNOWN ? SIGNAL_STATES.GREEN : state,
          protection,
          protectionRole: info.protectionRole || protection || 'protected',
        }
      }
      return { state: this.getSignalState(intersectionId, laneId, time, context), protection: 'protected' }
    } catch (err) {
      return { state: SIGNAL_STATES.GREEN, protection: 'protected' }
    }
  }

  _signalContextFor(plan, context = {}) {
    if (context && context.signalContext) return context.signalContext
    if (plan && plan.internalLanes && plan.internalLanes.length) {
      return {
        internalLaneId: plan.internalLanes[0],
        internalLanes: plan.internalLanes,
        exitLaneId: plan.exitLaneId || null,
      }
    }
    return {}
  }

  getIntersectionRecord(id) { return this.intersections.get(id) || null }

  // Prueft, ob zwei Einfahrplaene sich in Konfliktbereichen ueberschneiden
  // oder dieselbe Ausgangsspur beanspruchen.
  plansConflict(intersectionId, planA, planB) {
    if (!planA || !planB) return false
    const rec = this.intersections.get(intersectionId)
    if (!rec) return false
    for (const laneA of planA.internalLanes) {
      const set = rec.conflictMap.get(laneA)
      if (!set) continue
      for (const laneB of planB.internalLanes) {
        if (set.has(laneB)) return true
      }
    }
    if (planA.exitLaneId && planB.exitLaneId && planA.exitLaneId === planB.exitLaneId) return true
    return false
  }

  _priorityOf(vehicle) {
    const laneId = vehicle.laneId || vehicle.inLaneId
    return this.graph.roadPriority(laneId)
  }

  _registerWaiting(vehicle, plan, reason, time, priority, signal, protection = 'protected', signalContext = null) {
    const existing = this.waiting.get(vehicle.id)
    if (existing) {
      existing.plan = clonePlan(plan)
      existing.laneId = vehicle.laneId
      existing.speed = vehicle.speed
      existing.length = vehicle.length
      if (existing.reason !== reason) {
        const prevSignal = existing.reason === 'signalRed' || existing.reason === 'signalYellow'
        const nextSignal = reason === 'signalRed' || reason === 'signalYellow'
        // Die Arbitrierungs-/Fairness-Wartezeit beginnt beim Uebergang von
        // einer Ampelwartezeit in den Konflikt. Wechsel zwischen conflict,
        // yield und downstreamBlocked duerfen sie nicht zuruecksetzen, sonst
        // hungern ungeschuetzte Abbieger bei durchgehendem Gegenverkehr aus.
        if (nextSignal || prevSignal) existing.since = time
      }
      existing.reason = reason
      existing.signal = signal || null
      existing.protection = protection || 'protected'
      existing.signalContext = signalContext || existing.signalContext || null
      return existing
    }
    const entry = {
      vehicleId: vehicle.id,
      laneId: vehicle.laneId,
      speed: vehicle.speed ?? 0,
      length: vehicle.length ?? 4.6,
      intersectionId: plan.intersectionId,
      plan: clonePlan(plan),
      priority,
      since: time,
      sequence: this.waitSequence++,
      reason,
      signal: signal || null,
      protection: protection || 'protected',
      signalContext: signalContext || null,
    }
    this.waiting.set(vehicle.id, entry)
    return entry
  }

  isEligible(waiter, time, context) {
    const signal = this.getSignalState(waiter.intersectionId, waiter.laneId, time, waiter.signalContext || {})
    if (signal === SIGNAL_STATES.RED) return false
    if (signal === SIGNAL_STATES.YELLOW) return false
    if (waiter.plan.exitLaneId && context && typeof context.hasExitSpace === 'function') {
      try {
        if (!context.hasExitSpace(waiter.plan.exitLaneId, waiter, waiter.plan, true)) return false
      } catch (err) {
        return false
      }
    }
    return true
  }

  _effectivePriority(priority, since, time) {
    return (time - since >= this.options.fairnessTime) ? -1 : priority
  }

  _compareKeys(a, b) {
    // Geschuetzte Stroeme haben Vorrang vor ungeschuetzten Abbiegern; nach
    // Ablauf der Fairnesszeit (priority === -1) gilt wieder die Wartezeit.
    if (a.protection !== b.protection) {
      const aFair = a.priority === -1
      const bFair = b.priority === -1
      if (!aFair && !bFair) {
        if (a.protection === 'permissive') return 1
        if (b.protection === 'permissive') return -1
      }
    }
    if (a.priority !== b.priority) return a.priority - b.priority
    if (a.since !== b.since) return a.since - b.since
    return a.sequence - b.sequence
  }

  // Anfrage zum Einfahren in eine Kreuzung.
  // vehicle: { id, laneId, s, speed, length }
  // plan: buildIntersectionPlan(...)
  // context: { time, hasExitSpace(exitLaneId, vehicleInfo, plan, forWaiter), canStopSafely }
  requestEntry(vehicle, plan, context = {}) {
    const time = context.time ?? 0
    if (time > this.lastTime) this.lastTime = time
    if (!plan || !plan.intersectionId || !plan.internalLanes || !plan.internalLanes.length) {
      return { granted: true, reason: 'noIntersection', signal: SIGNAL_STATES.GREEN, protection: 'protected', reservation: null }
    }
    const ixId = plan.intersectionId
    const rec = this.intersections.get(ixId)
    if (!rec) {
      return { granted: true, reason: 'noIntersection', signal: SIGNAL_STATES.GREEN, protection: 'protected', reservation: null }
    }
    const priority = this._priorityOf(vehicle)
    const signalContext = this._signalContextFor(plan, context)
    const signalInfo = this.getSignalInfo(ixId, vehicle.laneId, time, signalContext)
    const signal = signalInfo.state
    const protection = signalInfo.protection || signalInfo.protectionRole || 'protected'

    // Ampel: Rot -> immer warten; Gelb -> anhalten, wenn es sicher moeglich ist.
    if (signal === SIGNAL_STATES.RED) {
      const had = this.waiting.has(vehicle.id)
      this._registerWaiting(vehicle, plan, 'signalRed', time, priority, signal, protection, signalContext)
      if (!had) this.stats.signalStops++
      return { granted: false, reason: 'signalRed', signal, protection: null, blockedBy: [] }
    }
    if (signal === SIGNAL_STATES.YELLOW && context.canStopSafely !== false) {
      const had = this.waiting.has(vehicle.id)
      this._registerWaiting(vehicle, plan, 'signalYellow', time, priority, signal, protection, signalContext)
      if (!had) this.stats.yellowStops++
      return { granted: false, reason: 'signalYellow', signal, protection, blockedBy: [] }
    }

    // Eigene alte Reservierung mit anderem Plan freigeben.
    const own = this.reservations.get(vehicle.id)
    if (own) {
      if (own.intersectionId === ixId && samePlan(own.plan, plan)) {
        own.lastSeen = time
        return { granted: true, reason: 'alreadyGranted', signal, protection, reservation: own }
      }
      this.release(vehicle.id, time)
    }

    // Platz hinter der Kreuzung pruefen.
    if (plan.exitLaneId && typeof context.hasExitSpace === 'function') {
      let spaceOk = true
      try {
        spaceOk = !!context.hasExitSpace(plan.exitLaneId, vehicle, plan, false)
      } catch (err) {
        spaceOk = false
      }
      if (!spaceOk) {
        const had = this.waiting.has(vehicle.id)
        this._registerWaiting(vehicle, plan, 'downstreamBlocked', time, priority, signal, protection, signalContext)
        if (!had) this.stats.downstreamBlocks++
        return { granted: false, reason: 'downstreamBlocked', signal, protection, blockedBy: [] }
      }
    }

    // Konflikt mit aktiven Reservierungen anderer Fahrzeuge.
    const blockers = []
    for (const res of this.reservations.values()) {
      if (res.vehicleId === vehicle.id) continue
      if (res.intersectionId !== ixId) continue
      if (this.plansConflict(ixId, res.plan, plan)) blockers.push(res.vehicleId)
    }
    if (blockers.length) {
      blockers.sort()
      const existingWait = this.waiting.get(vehicle.id)
      this._registerWaiting(vehicle, plan, 'conflict', time, priority, signal, protection, signalContext)
      return {
        granted: false,
        reason: 'conflict',
        signal,
        protection,
        blockedBy: blockers,
        waitSince: existingWait ? existingWait.since : time,
      }
    }

    // Vorfahrt und Fairness gegenueber anderen Wartenden.
    const myExisting = this.waiting.get(vehicle.id)
    const mySince = myExisting ? myExisting.since : time
    const mySeq = myExisting ? myExisting.sequence : this.waitSequence
    const myKey = {
      priority: this._effectivePriority(priority, mySince, time),
      since: mySince,
      sequence: mySeq,
      protection,
    }
    const yielders = []
    if (this.options.rightOfWay) {
      for (const waiter of this.waiting.values()) {
        if (waiter.vehicleId === vehicle.id) continue
        if (waiter.intersectionId !== ixId) continue
        if (!this.plansConflict(ixId, waiter.plan, plan)) continue
        if (!this.isEligible(waiter, time, context)) continue
        const wKey = {
          priority: this._effectivePriority(waiter.priority, waiter.since, time),
          since: waiter.since,
          sequence: waiter.sequence,
          protection: waiter.protection || 'protected',
        }
        if (this._compareKeys(wKey, myKey) < 0) yielders.push(waiter.vehicleId)
      }
    }
    if (yielders.length) {
      yielders.sort()
      const had = this.waiting.has(vehicle.id)
      this._registerWaiting(vehicle, plan, 'yield', time, priority, signal, protection, signalContext)
      if (!had) this.stats.yields++
      return {
        granted: false,
        reason: 'yield',
        signal,
        protection,
        blockedBy: yielders,
        waitSince: mySince,
      }
    }

    // Reservierung erteilen.
    const reservation = {
      vehicleId: vehicle.id,
      intersectionId: ixId,
      inLaneId: vehicle.laneId,
      plan: clonePlan(plan),
      grantedAt: time,
      lastSeen: time,
      insideSince: null,
      lastProgressTime: time,
      blockedReported: false,
      signalAtGrant: signal,
      protectionAtGrant: protection,
      priority,
    }
    this.reservations.set(vehicle.id, reservation)
    this.waiting.delete(vehicle.id)
    this.stats.grants++
    return { granted: true, reason: 'granted', signal, protection, reservation }
  }

  markInside(vehicleId, time) {
    const res = this.reservations.get(vehicleId)
    if (!res) return false
    if (res.insideSince === null) {
      res.insideSince = time
      res.lastProgressTime = time
      this.stats.entered++
    }
    return true
  }

  release(vehicleId, time = 0) {
    if (time > this.lastTime) this.lastTime = time
    const res = this.reservations.get(vehicleId)
    if (!res) {
      this.waiting.delete(vehicleId)
      return null
    }
    this.reservations.delete(vehicleId)
    this.waiting.delete(vehicleId)
    this.stats.releases++
    if (res.insideSince !== null) {
      this.stats.exited++
      if (this.signalProvider.onVehiclePassed) {
        try { this.signalProvider.onVehiclePassed(vehicleId, res.intersectionId, res.inLaneId, time) } catch (err) { /* Providerfehler ignorieren */ }
      }
    }
    return res
  }

  hasReservation(vehicleId) { return this.reservations.has(vehicleId) }
  getReservation(vehicleId) { return this.reservations.get(vehicleId) || null }
  getWaiter(vehicleId) { return this.waiting.get(vehicleId) || null }

  // Liefert die Fahrzeuge, die eine bestehende Reservierung blockieren.
  getConflictingReservations(vehicleId) {
    const own = this.reservations.get(vehicleId)
    if (!own) return []
    const out = []
    for (const res of this.reservations.values()) {
      if (res.vehicleId === vehicleId) continue
      if (res.intersectionId !== own.intersectionId) continue
      if (this.plansConflict(own.intersectionId, own.plan, res.plan)) out.push(res.vehicleId)
    }
    return out
  }

  // Liefert IDs, auf die ein Fahrzeug wartet (fuer den Warte-Graph).
  getBlockingVehicles(vehicleId) {
    const out = new Set()
    const own = this.reservations.get(vehicleId)
    if (own) {
      for (const id of this.getConflictingReservations(vehicleId)) out.add(id)
      return [...out]
    }
    const waiter = this.waiting.get(vehicleId)
    if (!waiter) return []
    for (const res of this.reservations.values()) {
      if (res.intersectionId !== waiter.intersectionId) continue
      if (this.plansConflict(waiter.intersectionId, waiter.plan, res.plan)) out.add(res.vehicleId)
    }
    if (this.options.rightOfWay) {
      const myKey = {
        priority: this._effectivePriority(waiter.priority, waiter.since, this.lastTime),
        since: waiter.since,
        sequence: waiter.sequence,
        protection: waiter.protection || 'protected',
      }
      for (const other of this.waiting.values()) {
        if (other.vehicleId === vehicleId) continue
        if (other.intersectionId !== waiter.intersectionId) continue
        if (!this.plansConflict(waiter.intersectionId, waiter.plan, other.plan)) continue
        const oKey = {
          priority: other.priority,
          since: other.since,
          sequence: other.sequence,
          protection: other.protection || 'protected',
        }
        if (this._compareKeys(oKey, myKey) < 0) out.add(other.vehicleId)
      }
    }
    return [...out].sort()
  }

  // Regelmaessige Pflege: abgelaufene/verwaiste Reservierungen freigeben,
  // Stillstand in Kreuzungen melden.
  prune(time, getVehicle) {
    for (const [vehicleId, res] of [...this.reservations.entries()]) {
      const vehicle = typeof getVehicle === 'function' ? getVehicle(vehicleId) : null
      if (typeof getVehicle === 'function' && !vehicle) {
        this.release(vehicleId, time)
        continue
      }
      if (!vehicle) continue
      if (res.insideSince === null) {
        if (vehicle.laneId !== res.inLaneId) {
          this.release(vehicleId, time)
          this.stats.staleReleases++
          continue
        }
        if (time - res.grantedAt > this.options.reservationTimeout) {
          this.release(vehicleId, time)
          this.stats.staleReleases++
          continue
        }
      } else {
        const lane = this.graph.getLane(vehicle.laneId)
        if (!lane || !lane.isInternal || lane.intersectionId !== res.intersectionId) {
          this.release(vehicleId, time)
          continue
        }
        if ((vehicle.speed ?? 0) > 0.35) res.lastProgressTime = time
        if (!res.blockedReported && time - res.lastProgressTime >= this.options.occupancyTimeout) {
          res.blockedReported = true
          this.stats.blockedIntersectionsReported++
          this.events.push({
            type: 'blockedIntersection',
            intersectionId: res.intersectionId,
            vehicleId,
            time,
            duration: time - res.lastProgressTime,
          })
        }
        if (time - res.insideSince > this.options.maxInsideTime) {
          this.events.push({
            type: 'blockedIntersection',
            intersectionId: res.intersectionId,
            vehicleId,
            time,
            duration: time - res.insideSince,
            persistent: true,
          })
        }
      }
    }
    // Wartende entfernen, deren Fahrzeug nicht mehr existiert.
    if (typeof getVehicle === 'function') {
      for (const vehicleId of [...this.waiting.keys()]) {
        if (!getVehicle(vehicleId)) this.waiting.delete(vehicleId)
      }
    }
  }

  drainEvents() {
    const out = this.events
    this.events = []
    return out
  }

  reset() {
    this.reservations.clear()
    this.waiting.clear()
    this.events = []
    this.waitSequence = 0
    this.lastTime = 0
    for (const key of Object.keys(this.stats)) {
      if (key === 'intersections' || key === 'internalLanePairs' || key === 'conflictPairs') continue
      this.stats[key] = 0
    }
    if (this.signalProvider && this.signalProvider.reset) this.signalProvider.reset()
  }

  getStats() {
    // Laengste aktuelle Wartezeit in Sekunden (nicht der absolute Startzeitpunkt).
    let maxWait = 0
    for (const w of this.waiting.values()) maxWait = Math.max(maxWait, Math.max(0, this.lastTime - w.since))
    return {
      ...this.stats,
      activeReservations: this.reservations.size,
      activeWaiters: this.waiting.size,
      waitingSince: this.waiting.size ? maxWait : null,
      signalProvider: this.signalProvider && this.signalProvider.describe ? this.signalProvider.describe() : { name: 'custom' },
    }
  }
}

function clonePlan(plan) {
  return {
    intersectionId: plan.intersectionId,
    inLaneId: plan.inLaneId,
    internalLanes: [...plan.internalLanes],
    exitLaneId: plan.exitLaneId || null,
    exitLayer: plan.exitLayer,
    edgeIndex: plan.edgeIndex,
    layerChange: !!plan.layerChange,
  }
}
