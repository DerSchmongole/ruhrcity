// Erweiterte Deadlock-Analyse (Phase 7).
// Unterscheidet normales Warten (Ampel, Parken, kurze Warteschlange) von
// echten Deadlocks: Warte-Zyklen, Routenschleifen, unerreichbare Ziele,
// Rampenblockaden und Kreuzungen mit dauerhaftem Rueckstau.
// Reine Datenlogik; aendert die Simulation nicht.
import { detectWaitForCycles } from './deadlock.js'

export const DEADLOCK_KINDS = Object.freeze({
  WAIT_CYCLE: 'waitCycle',
  ROUTE_LOOP: 'routeLoop',
  UNREACHABLE_WAIT: 'unreachableWait',
  RAMP_BLOCK: 'rampBlock',
  INTERSECTION_BACKLOG: 'intersectionBacklog',
  PERSISTENT_BLOCK: 'persistentBlock',
})

function safeWaitTime(agent) {
  return Math.max(
    Number.isFinite(agent.stuckTime) ? agent.stuckTime : 0,
    Number.isFinite(agent.blockedTime) ? agent.blockedTime : 0,
    Number.isFinite(agent.waitTime) ? agent.waitTime : 0,
  )
}

function agentSnapshot(agent, graph) {
  const lane = graph && typeof graph.getLane === 'function' ? graph.getLane(agent.laneId) : null
  const road = graph && typeof graph.getRoad === 'function' && lane ? graph.getRoad(lane.roadId) : null
  const nodeId = road ? (lane.travel === 'reverse' ? road.endNodeId : road.startNodeId) || null : null
  return {
    vehicleId: agent.id,
    laneId: agent.laneId || null,
    roadId: lane ? lane.roadId : null,
    nodeId,
    layer: agent.layer ?? lane?.layer ?? 0,
    state: agent.state || null,
    stopReason: agent.stopReason || null,
    speed: Number.isFinite(agent.speed) ? agent.speed : 0,
    position: agent.position ? { x: agent.position.x, y: agent.position.y ?? 0, z: agent.position.z } : null,
    s: Number.isFinite(agent.s) ? agent.s : null,
    waitTime: safeWaitTime(agent),
    blockedBy: Array.isArray(agent.blockedBy) ? [...agent.blockedBy] : [],
    waitingFor: Array.isArray(agent.waitingFor) ? [...agent.waitingFor] : [],
    targetLaneId: agent.destination?.laneId || agent.route?.goalLaneId || null,
  }
}

function buildAnalysisWaitFor(agents, controller) {
  const map = new Map()
  const byId = new Map(agents.map(a => [a.id, a]))
  for (const agent of agents) {
    const deps = new Set()
    for (const id of agent.waitingFor || []) if (byId.has(id) && id !== agent.id) deps.add(id)
    for (const id of agent.blockedBy || []) if (byId.has(id) && id !== agent.id) deps.add(id)
    if (agent.leadVehicleId && byId.has(agent.leadVehicleId) && agent.leadVehicleId !== agent.id && (agent.speed ?? 0) < 0.8) {
      deps.add(agent.leadVehicleId)
    }
    if (controller && typeof controller.getBlockingVehicles === 'function' &&
        (agent.entryPlan || agent.insideIntersectionId ||
          (controller.hasReservation && controller.hasReservation(agent.id)) ||
          (controller.getWaiter && controller.getWaiter(agent.id)))) {
      for (const id of controller.getBlockingVehicles(agent.id)) if (byId.has(id) && id !== agent.id) deps.add(id)
    }
    if (deps.size) map.set(agent.id, [...deps].sort())
  }
  return map
}

export function analyzeTrafficDeadlocks(sim, options = {}) {
  const agents = Array.isArray(sim?.agents) ? sim.agents : []
  const graph = sim?.graph || null
  const controller = sim?.controller || null
  const simOptions = sim?.options || {}
  const time = Number.isFinite(options.time) ? options.time : (Number.isFinite(sim?.time) ? sim.time : 0)
  const minWait = options.minWait ?? Math.max(2, simOptions.blockedThreshold ?? 4)
  const cycleStallSpeed = options.cycleStallSpeed ?? 0.8
  const cycleStallTime = options.cycleStallTime ?? Math.max(1.5, (simOptions.blockedThreshold ?? 4) * 0.6)
  const rampBlockTime = options.rampBlockTime ?? Math.max(4, (simOptions.blockedThreshold ?? 4) * 1.5)
  const persistentBlockTime = options.persistentBlockTime ?? Math.max(8, (simOptions.blockedGiveUpTime ?? 20) * 0.5)
  const intersectionBacklogTime = options.intersectionBacklogTime ?? Math.max(6, (controller?.options?.fairnessTime ?? 6) * 1.5)
  const occupancyTimeout = options.occupancyTimeout ?? controller?.options?.occupancyTimeout ?? 10
  const routeLoopWindow = options.routeLoopWindow ?? simOptions.routeLoopWindow ?? 30
  const routeLoopMinElapsed = options.routeLoopMinElapsed ?? 8
  const signalOverlongTime = options.signalOverlongTime ?? 90

  const realDeadlocks = []
  const normalWaiting = []
  const byId = new Map(agents.map(a => [a.id, a]))
  const realVehicleIds = new Set()

  // --- 1) Warte-Zyklen -------------------------------------------------------
  const waitFor = buildAnalysisWaitFor(agents, controller)
  const cycles = detectWaitForCycles(waitFor)
  for (const cycle of cycles) {
    const members = cycle.map(id => byId.get(id)).filter(Boolean)
    if (!members.length) continue
    const allStalled = members.every(a => {
      const speed = a.speed ?? 0
      if (a.blockedFlag) return true
      return speed < cycleStallSpeed && safeWaitTime(a) >= cycleStallTime
    })
    if (allStalled) {
      for (const a of members) realVehicleIds.add(a.id)
      realDeadlocks.push({
        type: DEADLOCK_KINDS.WAIT_CYCLE,
        vehicleIds: [...cycle],
        vehicles: members.map(a => agentSnapshot(a, graph)),
        laneIds: [...new Set(members.map(a => a.laneId).filter(Boolean))],
        waitTime: Math.max(...members.map(a => safeWaitTime(a))),
        reason: 'Gegenseitiges Warten: ' + cycle.join(' -> ') + ' -> ' + cycle[0],
      })
    } else {
      normalWaiting.push({
        vehicleIds: [...cycle],
        reason: 'cycleNotStalled',
        waitTime: Math.max(...members.map(a => safeWaitTime(a))),
        detail: 'Wartezyklus mit noch fahrenden Fahrzeugen (normaler Abfluss)',
      })
    }
  }

  // --- 2) Fahrzeuge: Schleifen, unerreichbare Ziele, Rampen, Kreuzungswartende ---
  const rampGroups = new Map()
  const intersectionWaiters = new Map()
  for (const agent of agents) {
    if (agent._recycleNow) continue
    const lane = graph && typeof graph.getLane === 'function' ? graph.getLane(agent.laneId) : null
    const laneType = lane?.type || null
    const speed = agent.speed ?? 0
    const waitTime = safeWaitTime(agent)

    // Routenschleife: dieselbe Spur mehrfach im Zeitfenster (nicht im Parken).
    if (agent.recentLaneVisits && agent.recentLaneVisits.length >= 2 && !(agent.parkingTimer > 0) && !agent.laneChange) {
      const visits = agent.recentLaneVisits
      const counts = new Map()
      const firstTimes = new Map()
      for (const visit of visits) {
        if (!visit || !visit.laneId) continue
        if (time - visit.time > routeLoopWindow) continue
        counts.set(visit.laneId, (counts.get(visit.laneId) || 0) + 1)
        if (!firstTimes.has(visit.laneId) || visit.time < firstTimes.get(visit.laneId)) firstTimes.set(visit.laneId, visit.time)
      }
      const loopLanes = []
      let maxCount = 0
      let minFirst = Infinity
      for (const v of visits) {
        if (!v || time - v.time > routeLoopWindow) continue
        const c = counts.get(v.laneId) || 0
        if (c >= 2 && !loopLanes.includes(v.laneId)) loopLanes.push(v.laneId)
        maxCount = Math.max(maxCount, c)
        minFirst = Math.min(minFirst, firstTimes.get(v.laneId) ?? v.time)
      }
      const elapsed = Number.isFinite(minFirst) ? time - minFirst : 0
      if (loopLanes.length && elapsed >= routeLoopMinElapsed && speed > 0.3) {
        realVehicleIds.add(agent.id)
        realDeadlocks.push({
          type: DEADLOCK_KINDS.ROUTE_LOOP,
          vehicleId: agent.id,
          laneId: agent.laneId,
          laneIds: loopLanes,
          visits: maxCount,
          elapsed,
          windowSec: routeLoopWindow,
          position: agent.position ? { x: agent.position.x, y: agent.position.y ?? 0, z: agent.position.z } : null,
          layer: agent.layer ?? 0,
          reason: 'Fahrzeug befaehrt Spuren ' + loopLanes.join(', ') + ' wiederholt (' + maxCount + 'x in ' + elapsed.toFixed(1) + ' s)',
        })
      }
    }

    // Dauerhaft auf nicht erreichbare Spur / ohne Route wartend.
    const goalLaneId = agent.destination?.laneId || agent.route?.goalLaneId || null
    const goalLane = goalLaneId && graph && typeof graph.getLane === 'function' ? graph.getLane(goalLaneId) : null
    const goalUnreachable = goalLaneId && (!goalLane || (graph && typeof graph.isReachable === 'function' && !graph.isReachable(goalLaneId)))
    const missingRoute = !agent.route || !Array.isArray(agent.route.laneIds) || !agent.route.laneIds.length
    // Ohne Ziel liegt kein Deadlock-Grund vor (z. B. Fahrzeug ohne Auftrag);
    // gemeldet wird nur ein gesetztes, aber nicht erreichbares Ziel bzw. eine
    // fehlende Route zu einem gesetzten Ziel.
    if (goalLaneId && (missingRoute || goalUnreachable) && speed < 0.5 && (waitTime >= minWait || agent.state === 'idle')) {
      if (!realVehicleIds.has(agent.id)) {
        realVehicleIds.add(agent.id)
        realDeadlocks.push({
          type: DEADLOCK_KINDS.UNREACHABLE_WAIT,
          vehicleId: agent.id,
          laneId: agent.laneId,
          targetLaneId: goalLaneId,
          reason: missingRoute ? 'noRoute' : (!goalLane ? 'missingTargetLane' : 'unreachableTargetLane'),
          waitTime,
          state: agent.state,
          stopReason: agent.stopReason,
          layer: agent.layer ?? 0,
          position: agent.position ? { x: agent.position.x, y: agent.position.y ?? 0, z: agent.position.z } : null,
          detail: missingRoute ? 'Fahrzeug hat keine gueltige Route' : 'Zielspur ' + goalLaneId + ' ist nicht erreichbar',
        })
      }
    }

    // Rampenblockade: stehendes Fahrzeug auf einer Rampe oder Warten davor.
    const onRampLane = laneType === 'ramp' || (lane && Number.isFinite(agent.layer) && lane.layer !== 0 && lane.roadId && String(lane.roadId).includes('ramp'))
    const rampBlockedBefore = agent.stopReason === 'rampBlocked'
    if (((onRampLane && speed < 0.5) || rampBlockedBefore) && waitTime >= rampBlockTime) {
      let rampLaneId = onRampLane && !rampBlockedBefore ? agent.laneId : null
      if (!rampLaneId) {
        // Wartender vor der Rampe: Rampenspur ueber Blocker oder Nachfolger finden.
        for (const id of [...(agent.blockedBy || []), ...(agent.waitingFor || [])]) {
          const other = byId.get(id)
          const otherLane = other && graph && typeof graph.getLane === 'function' ? graph.getLane(other.laneId) : null
          if (otherLane && otherLane.type === 'ramp') { rampLaneId = other.laneId; break }
        }
      }
      if (!rampLaneId && lane && graph && typeof graph.getLane === 'function') {
        for (const succId of lane.successors || []) {
          const succ = graph.getLane(succId)
          if (succ && succ.type === 'ramp') { rampLaneId = succId; break }
        }
      }
      if (!rampLaneId) rampLaneId = agent.laneId
      const rampLane = graph && typeof graph.getLane === 'function' ? graph.getLane(rampLaneId) : null
      let group = rampGroups.get(rampLaneId)
      if (!group) {
        const info = graph && typeof graph.getLaneInfo === 'function' ? graph.getLaneInfo(rampLaneId) : null
        group = {
          rampLaneId,
          fromLaneId: rampLane?.fromLaneId || null,
          roadId: rampLane?.roadId || lane?.roadId || null,
          fromLayer: rampLane?.layer ?? lane?.layer ?? agent.layer ?? 0,
          toLayer: info && Number.isFinite(info.startY) ? (info.endY > info.startY ? (rampLane?.layer ?? 0) + 1 : (rampLane?.layer ?? 0) - 1) : null,
          stopped: [],
          waitingBefore: [],
          maxWait: 0,
        }
        rampGroups.set(rampLaneId, group)
      }
      const snap = agentSnapshot(agent, graph)
      if (onRampLane && !rampBlockedBefore) group.stopped.push(snap)
      else group.waitingBefore.push({ ...snap, blockedBy: [...new Set([...(agent.blockedBy || []), ...(agent.waitingFor || [])])] })
      group.maxWait = Math.max(group.maxWait, waitTime)
    }

    // Kreuzungsrueckstau: nicht-ampelbedingte Wartende an derselben Kreuzung.
    if (controller && controller.waiting instanceof Map) {
      const waiter = controller.getWaiter ? controller.getWaiter(agent.id) : null
      if (waiter && waiter.reason !== 'signalRed' && waiter.reason !== 'signalYellow') {
        const age = Math.max(0, time - waiter.since)
        if (age >= intersectionBacklogTime) {
          const ixId = waiter.intersectionId || waiter.plan?.intersectionId || null
          if (ixId) {
            let group = intersectionWaiters.get(ixId)
            if (!group) {
              group = { intersectionId: ixId, waiters: [], maxWait: 0, reasons: new Set(), exitLaneIds: new Set() }
              intersectionWaiters.set(ixId, group)
            }
            group.waiters.push(agent.id)
            group.maxWait = Math.max(group.maxWait, age)
            group.reasons.add(waiter.reason || 'unknown')
            if (waiter.plan?.exitLaneId) group.exitLaneIds.add(waiter.plan.exitLaneId)
          }
        }
      }
    }
  }

  for (const group of rampGroups.values()) {
    if (!group.stopped.length && !group.waitingBefore.length) continue
    const ids = [...new Set([...group.stopped.map(v => v.vehicleId), ...group.waitingBefore.map(v => v.vehicleId)])]
    for (const id of ids) realVehicleIds.add(id)
    const blockerIds = new Set()
    for (const w of group.waitingBefore) for (const b of w.blockedBy || []) if (byId.has(b)) blockerIds.add(b)
    realDeadlocks.push({
      type: DEADLOCK_KINDS.RAMP_BLOCK,
      rampLaneId: group.rampLaneId,
      roadId: group.roadId,
      fromLaneId: group.fromLaneId,
      fromLayer: group.fromLayer,
      toLayer: group.toLayer,
      vehicleIds: ids,
      stoppedVehicleIds: group.stopped.map(v => v.vehicleId),
      waitingVehicleIds: group.waitingBefore.map(v => v.vehicleId),
      blockerIds: [...blockerIds],
      waitTime: group.maxWait,
      reason: 'Rampe ' + group.rampLaneId + ' durch stehende Fahrzeuge blockiert (' + group.maxWait.toFixed(1) + ' s)',
      vehicles: [...group.stopped, ...group.waitingBefore],
    })
  }

  // --- 3) Kreuzungen mit dauerhaftem Rueckstau / blockierten Reservierungen ---
  const intersectionGroups = new Map()
  const ensureIx = ixId => {
    let g = intersectionGroups.get(ixId)
    if (!g) {
      const rec = controller?.getIntersectionRecord ? controller.getIntersectionRecord(ixId) : null
      const ix = rec?.intersection || null
      g = {
        intersectionId: ixId,
        nodeId: ix?.nodeId || rec?.nodeId || null,
        layer: rec?.layer ?? ix?.layer ?? 0,
        waiters: [],
        maxWait: 0,
        reasons: new Set(),
        exitLaneIds: new Set(),
        heldReservations: [],
        maxReservationAge: 0,
        insideVehicleIds: [],
      }
      intersectionGroups.set(ixId, g)
    }
    return g
  }
  if (controller && controller.reservations instanceof Map) {
    for (const res of controller.reservations.values()) {
      const ixId = res.intersectionId
      if (!ixId) continue
      const hasInside = res.insideSince !== null && res.insideSince !== undefined
      const age = hasInside
        ? Math.max(0, time - res.insideSince)
        : Math.max(0, time - (res.grantedAt ?? time))
      // Fortschritt (lastProgressTime) zaehlt: ein Fahrzeug, das eine grosse
      // Kreuzung langsam durchfaehrt, ist kein Dauerstau.
      const lastProgress = res.lastProgressTime ?? res.insideSince ?? res.grantedAt ?? time
      const stalledFor = Math.max(0, time - lastProgress)
      const insideLong = hasInside && stalledFor >= occupancyTimeout
      const staleHold = !hasInside && age >= (controller.options?.reservationTimeout ?? 9) + 4
      if (insideLong || staleHold) {
        const g = ensureIx(ixId)
        g.heldReservations.push(res.vehicleId)
        g.maxReservationAge = Math.max(g.maxReservationAge, insideLong ? stalledFor : age)
        if (hasInside) g.insideVehicleIds.push(res.vehicleId)
        if (res.plan?.exitLaneId) g.exitLaneIds.add(res.plan.exitLaneId)
      }
    }
  }
  for (const group of intersectionWaiters.values()) {
    const g = ensureIx(group.intersectionId)
    for (const id of group.waiters) if (!g.waiters.includes(id)) g.waiters.push(id)
    g.maxWait = Math.max(g.maxWait, group.maxWait)
    for (const r of group.reasons) g.reasons.add(r)
    for (const l of group.exitLaneIds) g.exitLaneIds.add(l)
  }
  for (const g of intersectionGroups.values()) {
    if (!g.heldReservations.length && !g.waiters.length) continue
    const vehicleIds = [...new Set([...g.heldReservations, ...g.waiters, ...g.insideVehicleIds])]
    for (const id of vehicleIds) realVehicleIds.add(id)
    const blockerIds = new Set()
    for (const id of g.waiters) {
      const a = byId.get(id)
      if (!a) continue
      for (const b of a.blockedBy || []) if (byId.has(b)) blockerIds.add(b)
      if (controller.getBlockingVehicles) for (const b of controller.getBlockingVehicles(id)) if (byId.has(b)) blockerIds.add(b)
    }
    realDeadlocks.push({
      type: DEADLOCK_KINDS.INTERSECTION_BACKLOG,
      intersectionId: g.intersectionId,
      nodeId: g.nodeId,
      layer: g.layer,
      vehicleIds,
      waitingVehicleIds: [...g.waiters],
      heldReservationVehicleIds: [...new Set(g.heldReservations)],
      insideVehicleIds: [...new Set(g.insideVehicleIds)],
      blockerIds: [...blockerIds],
      exitLaneIds: [...g.exitLaneIds],
      waitTime: Math.max(g.maxWait, g.maxReservationAge),
      maxWait: g.maxWait,
      maxReservationAge: g.maxReservationAge,
      reasons: [...g.reasons],
      reason: 'Kreuzung ' + g.intersectionId + ' dauerhaft rueckgestaut/blockiert (' +
        Math.max(g.maxWait, g.maxReservationAge).toFixed(1) + ' s' + (g.nodeId ? ', Knoten ' + g.nodeId : '') + ')',
    })
  }

  // --- 4) Dauerhaft blockierte Fahrzeuge ohne spezifischere Ursache ---------
  for (const agent of agents) {
    if (agent._recycleNow || realVehicleIds.has(agent.id)) continue
    const waitTime = safeWaitTime(agent)
    const snap = agentSnapshot(agent, graph)
    // Ueberlange Ampelwartezeit nur, wenn das Fahrzeug tatsaechlich am Signal
    // haelt; normale Rotphasen werden in Abschnitt 5 als normales Warten gefuehrt.
    if (snap.stopReason === 'signal' || agent.state === 'waitingAtTrafficLight') {
      if (waitTime >= signalOverlongTime) {
        realVehicleIds.add(agent.id)
        realDeadlocks.push({
          type: DEADLOCK_KINDS.PERSISTENT_BLOCK,
          vehicleId: agent.id,
          laneId: agent.laneId,
          roadId: snap.roadId,
          nodeId: snap.nodeId,
          position: snap.position,
          layer: snap.layer,
          waitTime,
          stopReason: snap.stopReason || 'signal',
          reason: 'Ueberlange Ampelwartezeit (' + waitTime.toFixed(1) + ' s) auf Spur ' + agent.laneId,
          vehicles: [snap],
        })
      }
      continue
    }
    // Einzelblockade nur bei tatsaechlich blockiertem Fahrzeug (blockedFlag),
    // nicht bei langem normalem Warten in Vorfahrt/Warteschlange.
    if (!agent.blockedFlag || waitTime < persistentBlockTime) continue
    if (snap.stopReason === 'parking' || agent.state === 'parking' || agent.parkingTimer > 0) continue
    realVehicleIds.add(agent.id)
    realDeadlocks.push({
      type: DEADLOCK_KINDS.PERSISTENT_BLOCK,
      vehicleId: agent.id,
      laneId: agent.laneId,
      roadId: snap.roadId,
      nodeId: snap.nodeId,
      position: snap.position,
      layer: snap.layer,
      waitTime,
      stopReason: snap.stopReason,
      blockedReason: agent.blockedReason || null,
      blockedBy: snap.blockedBy,
      reason: 'Fahrzeug dauerhaft blockiert (' + waitTime.toFixed(1) + ' s, ' + (agent.blockedReason || snap.stopReason || 'unbekannt') + ')',
      vehicles: [snap],
    })
  }

  // --- 5) Normales Warten erfassen (nicht als Deadlock) ----------------------
  const recordedNormal = new Set()
  for (const entry of normalWaiting) {
    if (entry.vehicleIds) for (const id of entry.vehicleIds) recordedNormal.add(id)
    else if (entry.vehicleId) recordedNormal.add(entry.vehicleId)
  }
  for (const agent of agents) {
    if (agent._recycleNow || realVehicleIds.has(agent.id) || recordedNormal.has(agent.id)) continue
    const speed = agent.speed ?? 0
    const lane = graph && typeof graph.getLane === 'function' ? graph.getLane(agent.laneId) : null
    const onRamp = lane?.type === 'ramp'
    if (agent.parkingTimer > 0 || agent.state === 'parking') {
      normalWaiting.push({ vehicleId: agent.id, laneId: agent.laneId, layer: agent.layer ?? 0, reason: 'parking', waitTime: 0, detail: 'Parkmanoever laeuft' })
    } else if (agent.stopReason === 'signal' || agent.state === 'waitingAtTrafficLight') {
      normalWaiting.push({ vehicleId: agent.id, laneId: agent.laneId, layer: agent.layer ?? 0, reason: 'signal', waitTime: safeWaitTime(agent), detail: 'Ampelrot/Gelb' })
    } else if (speed < 0.8) {
      const waitTime = safeWaitTime(agent)
      if (agent.stopReason === 'rampBlocked' && waitTime < rampBlockTime) {
        normalWaiting.push({ vehicleId: agent.id, laneId: agent.laneId, layer: agent.layer ?? 0, reason: 'rampQueue', waitTime, detail: 'Kurzes Warten vor Rampe' })
      } else if (onRamp && waitTime < rampBlockTime) {
        normalWaiting.push({ vehicleId: agent.id, laneId: agent.laneId, layer: agent.layer ?? 0, reason: 'rampQueue', waitTime, detail: 'Kurzer Stau auf Rampe' })
      } else if (agent.leadVehicleId || (agent.waitingFor && agent.waitingFor.length) || agent.stopReason === 'laneChange' || agent.stopReason === 'yield' || agent.stopReason === 'downstreamBlocked' || agent.state === 'yielding' || agent.state === 'approachingIntersection') {
        normalWaiting.push({ vehicleId: agent.id, laneId: agent.laneId, layer: agent.layer ?? 0, reason: agent.stopReason || 'queue', waitTime, detail: 'Normales Warten in Warteschlange/Vorfahrt' })
      }
    }
  }

  const byType = {}
  for (const d of realDeadlocks) byType[d.type] = (byType[d.type] || 0) + 1
  const normalByReason = {}
  for (const n of normalWaiting) normalByReason[n.reason] = (normalByReason[n.reason] || 0) + 1
  return {
    time,
    realDeadlocks,
    normalWaiting,
    summary: {
      realDeadlocks: realDeadlocks.length,
      normalWaiting: normalWaiting.length,
      waitCycles: byType[DEADLOCK_KINDS.WAIT_CYCLE] || 0,
      routeLoops: byType[DEADLOCK_KINDS.ROUTE_LOOP] || 0,
      unreachableWaits: byType[DEADLOCK_KINDS.UNREACHABLE_WAIT] || 0,
      rampBlocks: byType[DEADLOCK_KINDS.RAMP_BLOCK] || 0,
      intersectionBacklogs: byType[DEADLOCK_KINDS.INTERSECTION_BACKLOG] || 0,
      persistentBlocks: byType[DEADLOCK_KINDS.PERSISTENT_BLOCK] || 0,
      byType,
      normalByReason,
    },
  }
}

export function formatDeadlockReport(analysis) {
  if (!analysis) return 'Keine Deadlock-Analyse vorhanden.'
  const s = analysis.summary || {}
  const lines = [
    'Deadlock-Analyse t=' + (analysis.time ?? 0).toFixed(1) + ' s: ' +
      (s.realDeadlocks || 0) + ' echte Deadlocks, ' + (s.normalWaiting || 0) + ' normales Warten.',
  ]
  for (const d of analysis.realDeadlocks || []) {
    lines.push('[' + d.type + '] ' + d.reason)
  }
  return lines.join('\n')
}
