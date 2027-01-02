// Zentrales Debug-System (Phase 7): ein-/ausschaltbare Overlays fuer Strassen,
// Fahrspuren, Kreuzungen, Verkehrs-KI, Ampeln und Parkhaus.
// Reine Datenlogik ohne Three.js/DOM/Spielmodule; Snapshot ist JSON-faehig.
import { createWidthModel, getLaneSurface, getRoadCrossSection } from '../map/width-model.js'

export const DEBUG_OVERLAYS = Object.freeze([
  { id: 'roads', label: 'Strassen', description: 'Verlauf, Typ, Spuranzahl, Fahrtrichtung' },
  { id: 'lanes', label: 'Fahrspuren', description: 'Lane-ID, Richtung, Typ, Vorgaenger, Nachfolger, Ebene' },
  { id: 'intersections', label: 'Kreuzungen', description: 'Bereiche, Abbiegebewegungen, Konfliktpunkte, Haltepositionen' },
  { id: 'traffic', label: 'Verkehrs-KI', description: 'Route, Ziel, Spur, Zustand, Geschwindigkeit, Blockierung' },
  { id: 'signals', label: 'Ampeln', description: 'Phase, Spuren, freigegebene Bewegungen, Konfliktbewegungen' },
  { id: 'parking', label: 'Parkhaus', description: 'Ebenen, Rampen, Parkplaetze, Belegung, Fahrzeugpositionen' },
])

const OVERLAY_IDS = DEBUG_OVERLAYS.map(o => o.id)

function headingOf(direction) {
  if (!direction) return 0
  return Math.atan2(direction.x || 0, direction.z || 0)
}

function pointOf(p, y = 0) {
  if (!p || !Number.isFinite(p.x) || !Number.isFinite(p.z)) return null
  return { x: p.x, y: Number.isFinite(p.y) ? p.y : y, z: p.z }
}

function getNetwork(sim) {
  return sim?.network || sim?.city?.network || sim?.city || null
}

// G1-A2b fail-closed: Netz- und Graphmodus werden geprueft, bevor ein Modell
// gewaehlt wird. Ein Graph darf den Netzwerkmodus nicht still ueberschreiben
// (kein Legacy-Downgrade eines Strict-Netzes, kein Strict/legacy-Mischzustand).
function widthModeFor(sim, network) {
  const graph = sim?.graph
  const sources = [
    ['network.widthMode', network?.widthMode],
    ['graph.widthMode', graph?.widthMode],
    ['graph.widthModel.mode', graph?.widthModel?.mode],
  ]
  for (const [label, value] of sources) {
    if (value !== undefined && value !== 'legacy' && value !== 'strict') {
      throw new TypeError('DebugSystem: unbekannter widthMode "' + String(value) + '" (' + label + ')')
    }
  }
  const modes = sources.map(([, value]) => value).filter(value => value !== undefined)
  if (new Set(modes).size > 1) {
    const detail = sources.filter(([, value]) => value !== undefined).map(([label, value]) => label + '=' + value).join(', ')
    throw new Error('DebugSystem: widthMode-Quellen widersprechen sich (' + detail + ')')
  }
  return modes[0] ?? 'legacy'
}

function widthModelFor(sim, network) {
  const mode = widthModeFor(sim, network)
  const graph = sim?.graph
  if (graph?.widthModel) return graph.widthModel
  if (typeof network?.getWidthModel === 'function') {
    const model = network.getWidthModel()
    if (model.mode !== mode) {
      throw new Error('DebugSystem: network.getWidthModel() liefert Modus "' + model.mode + '" statt "' + mode + '"')
    }
    return model
  }
  return createWidthModel(network, { mode })
}

function getRoads(network) {
  if (network?.roads instanceof Map) return [...network.roads.values()]
  if (Array.isArray(network?.roads)) return network.roads
  if (typeof network?.getAllRoads === 'function') return network.getAllRoads()
  return []
}

function getLanes(network) {
  if (network?.lanes instanceof Map) return [...network.lanes.values()]
  if (Array.isArray(network?.lanes)) return network.lanes
  if (typeof network?.getAllLanes === 'function') return network.getAllLanes()
  return []
}

function getIntersections(network) {
  if (network?.intersections instanceof Map) return [...network.intersections.values()]
  if (Array.isArray(network?.intersections)) return network.intersections
  if (typeof network?.getAllIntersections === 'function') return network.getAllIntersections()
  return []
}

function getConnections(network) {
  if (network?.connections instanceof Map) return [...network.connections.values()]
  if (Array.isArray(network?.connections)) return network.connections
  if (typeof network?.getAllConnections === 'function') return network.getAllConnections()
  return []
}

function passesLayer(item, layerFilter) {
  if (layerFilter === null || layerFilter === undefined) return true
  return (item.layer ?? 0) === layerFilter
}

function segmentIntersection(a1, a2, b1, b2) {
  const ax = a2.x - a1.x
  const az = a2.z - a1.z
  const bx = b2.x - b1.x
  const bz = b2.z - b1.z
  const denom = ax * bz - az * bx
  if (Math.abs(denom) < 1e-9) return null
  const t = ((b1.x - a1.x) * bz - (b1.z - a1.z) * bx) / denom
  const u = ((b1.x - a1.x) * az - (b1.z - a1.z) * ax) / denom
  if (t < -1e-6 || t > 1 + 1e-6 || u < -1e-6 || u > 1 + 1e-6) return null
  return { x: a1.x + t * ax, z: a1.z + t * az, t, u }
}

function lanePolyline(lane) {
  if (Array.isArray(lane?.polyline) && lane.polyline.length >= 2) {
    return lane.polyline.map(p => ({ x: p.x, z: p.z }))
  }
  if (lane?.start && lane?.end) return [{ x: lane.start.x, z: lane.start.z }, { x: lane.end.x, z: lane.end.z }]
  return []
}

function computeConflictPoints(ix, internalLanes) {
  const points = []
  const polylines = internalLanes.map(l => ({ lane: l, pts: lanePolyline(l) })).filter(p => p.pts.length >= 2)
  const seen = new Set()
  const add = (x, z, laneA, laneB, type) => {
    const key = [Math.round(x * 10) / 10, Math.round(z * 10) / 10, laneA, laneB].join('|')
    if (seen.has(key)) return
    seen.add(key)
    points.push({
      id: 'conflict-' + ix.id + '-' + points.length,
      intersectionId: ix.id,
      layer: ix.layer ?? 0,
      x, z,
      laneIds: [laneA, laneB],
      maneuvers: [internalLanes.find(l => l.id === laneA)?.maneuver || null, internalLanes.find(l => l.id === laneB)?.maneuver || null].filter(Boolean),
      type,
    })
  }
  const endpointNear = (pt, poly) => {
    const first = poly[0]
    const last = poly[poly.length - 1]
    const d = (a, b) => Math.hypot(a.x - b.x, a.z - b.z)
    return Math.min(d(pt, first), d(pt, last))
  }
  for (let i = 0; i < polylines.length; i++) {
    for (let j = i + 1; j < polylines.length; j++) {
      const A = polylines[i]
      const B = polylines[j]
      if (A.lane.roadId && A.lane.roadId === B.lane.roadId) continue
      let found = 0
      for (let sa = 0; sa < A.pts.length - 1 && found < 4; sa++) {
        for (let sb = 0; sb < B.pts.length - 1 && found < 4; sb++) {
          const hit = segmentIntersection(A.pts[sa], A.pts[sa + 1], B.pts[sb], B.pts[sb + 1])
          if (!hit) continue
          const nearA = endpointNear(hit, A.pts)
          const nearB = endpointNear(hit, B.pts)
          let type = 'crossing'
          if (nearA < 0.6 && nearB < 0.6) type = 'merge'
          else if (nearA < 0.6 || nearB < 0.6) type = 'diverge'
          add(hit.x, hit.z, A.lane.id, B.lane.id, type)
          found++
        }
      }
    }
  }
  return points
}

function describeMovementLanes(laneById, internalLanes) {
  const internalIds = new Set(internalLanes.map(l => l.id))
  const inInternal = new Set()
  for (const l of internalLanes) {
    for (const pred of l.predecessors || []) if (!internalIds.has(pred)) inInternal.add(pred)
  }
  const outgoingTargets = new Map()
  for (const l of internalLanes) {
    for (const succ of l.successors || []) if (!internalIds.has(succ)) {
      let list = outgoingTargets.get(succ)
      if (!list) { list = []; outgoingTargets.set(succ, list) }
      list.push(l.id)
    }
  }
  const movements = []
  const seenKeys = new Set()
  const walk = (startId, fromIncoming, chain, maneuvers, guard) => {
    const lane = laneById.get(startId)
    if (!lane || guard > 8) return
    const succAll = lane.successors || []
    const internalSucc = succAll.filter(id => internalIds.has(id))
    const externalSucc = succAll.filter(id => !internalIds.has(id))
    for (const outId of externalSucc) {
      const key = fromIncoming + '>' + chain.join('>') + '>' + outId
      if (seenKeys.has(key)) continue
      seenKeys.add(key)
      const outLane = laneById.get(outId)
      movements.push({
        id: 'move-' + movements.length,
        fromLaneId: fromIncoming,
        viaLaneIds: [...chain],
        toLaneId: outId,
        fromRoadId: laneById.get(fromIncoming)?.roadId || null,
        toRoadId: outLane?.roadId || null,
        maneuver: maneuvers.length ? [...new Set(maneuvers)] : [lane.maneuver || 'straight'],
        conflictPoints: [],
      })
    }
    for (const nextId of internalSucc) {
      const next = laneById.get(nextId)
      const nextMan = next?.maneuver || lane.maneuver
      const nextMans = nextMan ? [...maneuvers, nextMan] : maneuvers
      walk(nextId, fromIncoming, [...chain, nextId], nextMans, guard + 1)
    }
  }
  for (const incomingId of inInternal) {
    const incoming = laneById.get(incomingId)
    if (!incoming) continue
    for (const nextId of incoming.successors || []) {
      if (!internalIds.has(nextId)) continue
      walk(nextId, incomingId, [nextId], [laneById.get(nextId)?.maneuver || incoming.maneuver || 'straight'], 0)
    }
  }
  return { movements, outgoingTargets }
}

function snapshotRoads(sim, layerFilter, focus) {
  const network = getNetwork(sim)
  const widthModel = widthModelFor(sim, network)
  const out = []
  for (const road of getRoads(network)) {
    if (!road || !passesLayer(road, layerFilter)) continue
    const start = pointOf(road.start, road.layer === 0 ? 0 : (road.layer || 0) * 5)
    const end = pointOf(road.end, start?.y ?? 0)
    if (!start || !end) continue
    const direction = road.direction || { x: end.x - start.x, z: end.z - start.z }
    const len = Math.hypot(direction.x, direction.z) || 1
    const dir = { x: direction.x / len, z: direction.z / len }
    const cross = getRoadCrossSection(widthModel, road.id)
    if (!cross) throw new Error('DebugSystem: WidthModel liefert keinen Querschnitt fuer "' + road.id + '"')
    out.push({
      id: road.id,
      kind: 'road',
      name: road.name || road.id,
      type: road.type || 'unknown',
      laneCount: road.laneCount ?? 0,
      forwardLaneCount: road.forwardLaneCount ?? null,
      reverseLaneCount: road.reverseLaneCount ?? null,
      oneWay: !!road.oneWay,
      layer: road.layer ?? 0,
      width: cross.referenceWidthM,
      widthMode: widthModel.mode,
      crossSection: {
        version: cross.version,
        referenceWidthM: cross.referenceWidthM,
        carriagewayWidthM: cross.carriagewayWidthM,
        totalPavedWidthM: cross.totalPavedWidthM,
        median: { widthM: cross.median.widthM, type: cross.median.type },
        shoulders: { leftM: cross.shoulders.leftM, rightM: cross.shoulders.rightM },
        laneCount: cross.lanes.length,
        source: cross.source,
      },
      length: road.length ?? Math.hypot(end.x - start.x, end.z - start.z),
      speedLimit: road.speedLimit ?? null,
      startNodeId: road.startNodeId || null,
      endNodeId: road.endNodeId || null,
      start, end,
      direction: dir,
      heading: headingOf(dir),
      laneIds: Array.isArray(road.laneIds) ? [...road.laneIds] : [],
      garageId: road.garageId || null,
      selected: focus?.kind === 'road' && focus.id === road.id,
    })
  }
  return out
}

function snapshotLanes(sim, layerFilter, focus) {
  const network = getNetwork(sim)
  const widthModel = widthModelFor(sim, network)
  const out = []
  for (const lane of getLanes(network)) {
    if (!lane || !passesLayer(lane, layerFilter)) continue
    const start = pointOf(lane.start, lane.startY ?? 0)
    const end = pointOf(lane.end, lane.endY ?? 0)
    if (!start || !end) continue
    const direction = lane.direction || { x: end.x - start.x, z: end.z - start.z }
    const len = Math.hypot(direction.x, direction.z) || 1
    const dir = { x: direction.x / len, z: direction.z / len }
    const surface = getLaneSurface(widthModel, lane.id)
    if (!surface) throw new Error('DebugSystem: WidthModel liefert keine Spuroberflaeche fuer "' + lane.id + '"')
    out.push({
      id: lane.id,
      kind: 'lane',
      laneId: lane.id,
      roadId: lane.roadId || null,
      index: lane.index ?? 0,
      travel: lane.travel || null,
      direction: dir,
      heading: headingOf(dir),
      type: lane.type || 'unknown',
      predecessors: Array.isArray(lane.predecessors) ? [...lane.predecessors] : [],
      successors: Array.isArray(lane.successors) ? [...lane.successors] : [],
      layer: lane.layer ?? 0,
      length: lane.length ?? Math.hypot(end.x - start.x, end.z - start.z),
      speedLimit: lane.speedLimit ?? null,
      start, end,
      startY: lane.startY ?? 0,
      endY: lane.endY ?? 0,
      width: surface.maxWidthM,
      widthM: surface.maxWidthM,
      widthMinM: surface.minWidthM,
      widthMaxM: surface.maxWidthM,
      widthResolved: surface.resolved,
      widthMode: widthModel.mode,
      widthProvenance: surface.provenance,
      widthProfile: surface.stations.map(st => ({
        s: st.s,
        leftHalfWidthM: st.leftHalfWidthM,
        rightHalfWidthM: st.rightHalfWidthM,
        widthM: st.leftHalfWidthM + st.rightHalfWidthM,
      })),
      stopPosition: pointOf(lane.stopPosition, lane.endY ?? 0),
      maneuvers: Array.isArray(lane.maneuvers) ? [...lane.maneuvers] : [],
      isInternal: !!lane.isInternal,
      intersectionId: lane.intersectionId || null,
      polyline: Array.isArray(lane.polyline) ? lane.polyline.map(p => ({ x: p.x, y: p.y ?? 0, z: p.z })) : [],
      fromLaneId: lane.fromLaneId || null,
      toLaneId: lane.toLaneId || null,
      maneuver: lane.maneuver || null,
      selected: focus?.kind === 'lane' && focus.id === lane.id,
    })
  }
  return out
}

function snapshotIntersections(sim, layerFilter, focus) {
  const network = getNetwork(sim)
  const laneById = new Map(getLanes(network).map(l => [l.id, l]))
  const out = []
  for (const ix of getIntersections(network)) {
    if (!ix || !passesLayer(ix, layerFilter)) continue
    const internalLanes = (ix.internalLaneIds || []).map(id => laneById.get(id)).filter(Boolean)
    const { movements, outgoingTargets } = describeMovementLanes(laneById, internalLanes)
    const conflictPoints = computeConflictPoints(ix, internalLanes)
    for (const m of movements) {
      for (const pt of conflictPoints) {
        const mine = m.viaLaneIds.some(id => pt.laneIds.includes(id))
        const other = pt.laneIds.some(id => !m.viaLaneIds.includes(id))
        if (mine && other) m.conflictPoints.push(pt.id)
      }
    }
    const approaches = (ix.approaches || []).map(a => ({
      roadId: a.roadId || null,
      end: a.end || null,
      armDir: a.armDir ? { x: a.armDir.x, z: a.armDir.z } : null,
      angle: a.angle ?? null,
      incomingLaneIds: [...(a.incomingLaneIds || [])],
      outgoingLaneIds: [...(a.outgoingLaneIds || [])],
      maneuvers: Array.isArray(a.maneuvers) ? [...a.maneuvers] : (a.maneuvers ? { ...a.maneuvers } : null),
      maneuverLanes: a.maneuverLanes ? JSON.parse(JSON.stringify(a.maneuverLanes)) : null,
    }))
    const stopPositions = []
    for (const a of ix.approaches || []) {
      for (const lid of a.incomingLaneIds || []) {
        const lane = laneById.get(lid)
        const sp = lane?.stopPosition || lane?.end
        if (!sp) continue
        stopPositions.push({
          laneId: lid,
          roadId: lane?.roadId || a.roadId || null,
          approachEnd: a.end || null,
          x: sp.x,
          y: lane?.endY ?? ((ix.layer !== undefined && ix.layer !== null) ? ix.layer * 5 : 0),
          z: sp.z,
          heading: headingOf(lane?.direction),
          layer: lane?.layer ?? ix.layer ?? 0,
        })
      }
    }
    out.push({
      id: ix.id,
      kind: 'intersection',
      intersectionId: ix.id,
      nodeId: ix.nodeId || null,
      x: ix.x,
      z: ix.z,
      y: ix.layer === 0 || ix.layer === undefined ? 0 : (ix.layer || 0) * 5,
      layer: ix.layer ?? 0,
      type: ix.type || 'unknown',
      radius: ix.radius ?? null,
      options: ix.options ? { ...ix.options } : {},
      approaches,
      internalLaneIds: [...(ix.internalLaneIds || [])],
      connectionIds: [...(ix.connectionIds || [])],
      internalLanes: internalLanes.map(l => ({
        id: l.id,
        fromLaneId: l.fromLaneId || null,
        toLaneId: l.toLaneId || null,
        maneuver: l.maneuver || null,
        layer: l.layer ?? 0,
        polyline: Array.isArray(l.polyline) ? l.polyline.map(p => ({ x: p.x, z: p.z })) : [],
        start: pointOf(l.start, l.startY ?? 0),
        end: pointOf(l.end, l.endY ?? 0),
      })),
      movements,
      maneuvers: [...new Set(movements.flatMap(m => m.maneuver))],
      conflictPoints,
      stopPositions,
      area: { x: ix.x, z: ix.z, radius: ix.radius ?? 6, layer: ix.layer ?? 0 },
      outgoingLaneTargets: [...outgoingTargets.keys()],
      selected: focus?.kind === 'intersection' && focus.id === ix.id,
    })
  }
  return out
}

function agentBlockInfo(agent) {
  const waitTime = Math.max(agent.stuckTime || 0, agent.blockedTime || 0, agent.waitTime || 0)
  const blocked = !!(agent.blockedFlag || agent.blockedBy?.length || agent.waitingFor?.length ||
    ['blocked', 'yield', 'downstreamBlocked', 'rampBlocked', 'laneChange', 'signal', 'parking'].includes(agent.stopReason))
  return {
    blocked,
    flag: !!agent.blockedFlag,
    reason: agent.blockedReason || agent.stopReason || null,
    blockedBy: Array.isArray(agent.blockedBy) ? [...agent.blockedBy] : [],
    waitingFor: Array.isArray(agent.waitingFor) ? [...agent.waitingFor] : [],
    stopReason: agent.stopReason || null,
    waitTime,
    leadVehicleId: agent.leadVehicleId || null,
    entryPlan: agent.entryPlan ? { intersectionId: agent.entryPlan.intersectionId ?? null, exitLaneId: agent.entryPlan.exitLaneId ?? null } : null,
    insideIntersectionId: agent.insideIntersectionId || null,
  }
}

function snapshotTraffic(sim, layerFilter, focus) {
  const out = []
  for (const agent of sim?.agents || []) {
    if (!agent || agent._recycleNow) continue
    const layer = agent.layer ?? sim?.graph?.getLane?.(agent.laneId)?.layer ?? 0
    if (layerFilter !== null && layerFilter !== undefined && layer !== layerFilter) continue
    const route = agent.route
    const dest = agent.destination
    const pos = agent.position ? { x: agent.position.x, y: agent.position.y ?? 0, z: agent.position.z } : null
    const lane = sim?.graph?.getLane?.(agent.laneId) || null
    const speed = Number.isFinite(agent.speed) ? agent.speed : 0
    out.push({
      id: agent.id,
      kind: 'vehicle',
      vehicleId: agent.id,
      position: pos,
      layer,
      laneId: agent.laneId || null,
      roadId: lane?.roadId || null,
      laneType: lane?.type || null,
      state: agent.state || null,
      heading: agent.heading ?? 0,
      speed,
      speedKmh: speed * 3.6,
      acceleration: agent.acceleration ?? 0,
      targetLaneId: agent.targetLaneId || null,
      route: route ? {
        laneIds: Array.isArray(route.laneIds) ? [...route.laneIds] : [],
        goalLaneId: route.goalLaneId || null,
        cost: route.cost ?? null,
        length: route.length ?? null,
        version: route.version ?? null,
      } : null,
      routeLaneIds: route && Array.isArray(route.laneIds) ? [...route.laneIds] : [],
      routeIndex: agent.routeIndex ?? 0,
      routeRemaining: route && Array.isArray(route.laneIds) ? route.laneIds.slice(agent.routeIndex ?? 0) : [],
      destination: dest ? {
        x: dest.x ?? null, y: dest.y ?? 0, z: dest.z ?? null,
        laneId: dest.laneId || null,
        parkingSpotId: dest.parkingSpotId || null,
        garageId: dest.garageId || null,
        layer: dest.layer ?? null,
        type: dest.type || null,
      } : null,
      blocking: agentBlockInfo(agent),
      parkingTimer: agent.parkingTimer ?? 0,
      parkingBay: agent.parkingBay ? { ...agent.parkingBay } : null,
      parkingSpotId: dest?.parkingSpotId || (sim?.parkingManager?.getSpotForVehicle?.(agent.id)?.id) || null,
      selected: focus?.kind === 'vehicle' && focus.id === agent.id,
    })
  }
  return out
}

function snapshotSignals(sim, layerFilter, focus) {
  const system = sim?.signalSystem || null
  if (!system) return []
  const time = Number.isFinite(sim?.time) ? sim.time : 0
  const controllers = typeof system.getSignalControllers === 'function'
    ? system.getSignalControllers()
    : [...(system.controllers?.values?.() || [])]
  const headStates = typeof system.getHeadStates === 'function' ? system.getHeadStates(time) : null
  const heads = typeof system.getSignalHeads === 'function' ? system.getSignalHeads() : []
  const network = getNetwork(sim)
  const ixById = new Map(getIntersections(network).map(ix => [ix.id, ix]))
  const out = []
  for (const ctrl of controllers) {
    if (!ctrl) continue
    const ixId = ctrl.intersectionId
    const layer = ctrl.layer ?? ixById.get(ixId)?.layer ?? 0
    if (layerFilter !== null && layerFilter !== undefined && layer !== layerFilter) continue
    const ix = ixById.get(ixId)
    const phase = ctrl.getPhaseSnapshot ? ctrl.getPhaseSnapshot(time) : (typeof system.getPhaseSnapshot === 'function' ? system.getPhaseSnapshot(ixId, time) : null)
    const ev = typeof ctrl.evaluate === 'function' ? ctrl.evaluate(time) : null
    const stateOf = m => {
      if (ev && typeof ctrl._movementStateAtEval === 'function') {
        try { return ctrl._movementStateAtEval(ev, m.id) } catch { /* Fallback unten */ }
      }
      if (typeof ctrl.movementInfoAtEval === 'function' && ev) {
        try { return ctrl.movementInfoAtEval(ev, m, {}) } catch { /* Fallback unten */ }
      }
      return { state: 'unknown', protection: null }
    }
    const movements = (ctrl.movements || []).map(m => {
      const info = stateOf(m) || { state: 'unknown' }
      return {
        id: m.id,
        fromLaneId: m.fromLaneId || null,
        fromRoadId: m.fromRoadId || null,
        internalLaneIds: Array.isArray(m.internalLaneIds) ? [...m.internalLaneIds] : [],
        exitLaneId: m.exitLaneId || null,
        maneuver: m.maneuver || null,
        direction: m.direction || null,
        stopPosition: m.stopPosition ? { x: m.stopPosition.x, z: m.stopPosition.z } : null,
        layer: m.layer ?? layer,
        state: info.state || 'unknown',
        protection: info.protection ?? null,
        protectionRole: info.protectionRole ?? null,
        yieldTo: Array.isArray(info.yieldTo) ? [...info.yieldTo] : [],
      }
    })
    const movById = new Map(movements.map(m => [m.id, m]))
    const allowedMovements = movements.filter(m => m.state === 'green' || m.state === 'permissive').map(m => m.id)
    const conflictPairs = []
    if (ctrl.conflictMatrix instanceof Map) {
      for (const [a, set] of ctrl.conflictMatrix) {
        for (const b of set || []) {
          if (String(a) >= String(b)) continue
          const ma = movById.get(a)
          const mb = movById.get(b)
          const aActive = ma && (ma.state === 'green' || ma.state === 'permissive')
          const bActive = mb && (mb.state === 'green' || mb.state === 'permissive')
          const aPerm = ma?.protection === 'permissive' || ma?.protectionRole === 'permissive'
          const bPerm = mb?.protection === 'permissive' || mb?.protectionRole === 'permissive'
          const bothActive = !!(aActive && bActive)
          conflictPairs.push({
            movementIds: [a, b],
            states: [ma?.state || 'unknown', mb?.state || 'unknown'],
            protections: [ma?.protection || ma?.protectionRole || null, mb?.protection || mb?.protectionRole || null],
            active: bothActive,
            permissiveYield: !!(bothActive && (aPerm || bPerm)),
            protectedConflict: !!(bothActive && !aPerm && !bPerm),
            movements: [ma ? { id: ma.id, fromLaneId: ma.fromLaneId, exitLaneId: ma.exitLaneId, maneuver: ma.maneuver, protection: ma.protection || null, state: ma.state } : null,
              mb ? { id: mb.id, fromLaneId: mb.fromLaneId, exitLaneId: mb.exitLaneId, maneuver: mb.maneuver, protection: mb.protection || null, state: mb.state } : null],
          })
        }
      }
    }
    const conflictMovements = movements.filter(m => {
      if (!ctrl.conflictMatrix) return false
      const set = ctrl.conflictMatrix.get(m.id)
      return set && set.size > 0
    }).map(m => ({
      movementId: m.id,
      state: m.state,
      conflictsWith: [...(ctrl.conflictMatrix.get(m.id) || [])],
      yieldTo: [...m.yieldTo],
      active: m.state === 'green' || m.state === 'permissive',
    }))
    const signalHeads = heads
      .map((h, idx) => ({ h, state: headStates ? headStates[idx] : null }))
      .filter(e => e.h && e.h.intersectionId === ixId)
      .map(e => ({
        id: e.h.id,
        laneId: e.h.laneId,
        roadId: e.h.roadId || null,
        layer: e.h.layer ?? layer,
        stopPosition: e.h.stopPosition ? { x: e.h.stopPosition.x, z: e.h.stopPosition.z } : null,
        direction: e.h.direction ? { x: e.h.direction.x, z: e.h.direction.z } : null,
        heading: e.h.heading ?? null,
        laneWidth: e.h.laneWidth ?? null,
        state: e.state || 'unknown',
        movements: Array.isArray(e.h.movements) ? [...e.h.movements] : [],
        maneuverKinds: Array.isArray(e.h.maneuverKinds) ? [...e.h.maneuverKinds] : [],
      }))
    out.push({
      id: ixId,
      kind: 'signal',
      intersectionId: ixId,
      nodeId: ix?.nodeId || null,
      layer,
      x: ix?.x ?? null,
      z: ix?.z ?? null,
      type: ctrl.intersectionType || ix?.type || null,
      phase: phase ? { ...phase } : null,
      phaseId: phase?.phaseId ?? null,
      phaseName: phase?.phaseName ?? null,
      phaseKind: phase?.phaseKind ?? null,
      phaseIndex: phase?.phaseIndex ?? null,
      interval: phase?.interval ?? null,
      remaining: phase?.remaining ?? null,
      cycleTime: phase?.cycleTime ?? null,
      cycleLength: phase?.cycleLength ?? ctrl.cycleLength ?? null,
      lanes: Array.isArray(ctrl.lanes) ? [...ctrl.lanes] : [],
      laneStates: movements.reduce((acc, m) => { acc[m.fromLaneId] = m.state; return acc }, {}),
      greenLanes: phase?.greenLanes ? [...phase.greenLanes] : [],
      movements,
      protectedMovements: phase?.protectedMovements ? [...phase.protectedMovements] : [],
      permissiveMovements: phase?.permissiveMovements ? [...phase.permissiveMovements] : [],
      allowedMovements,
      conflicts: [...new Set(ctrl.conflictMatrix ? [...ctrl.conflictMatrix.keys()].map(String) : [])],
      conflictPairs,
      conflictMovements,
      activeConflictCount: conflictPairs.filter(p => p.active).length,
      permissiveYieldCount: conflictPairs.filter(p => p.permissiveYield).length,
      protectedConflictCount: conflictPairs.filter(p => p.protectedConflict).length,
      heads: signalHeads,
      selected: focus?.kind === 'signal' && focus.id === ixId,
    })
  }
  return out
}

function snapshotParking(sim, layerFilter, focus) {
  const pm = sim?.parkingManager || null
  const network = getNetwork(sim)
  const parkingNet = network?.parking || null
  const garagesSrc = Array.isArray(parkingNet?.garages) ? parkingNet.garages
    : (pm?._garages instanceof Map ? [...pm._garages.values()] : [])
  const spotsMap = pm?._spots instanceof Map ? pm._spots : null
  const spotsSrc = spotsMap ? [...spotsMap.values()] : (Array.isArray(parkingNet?.spots) ? parkingNet.spots : [])
  const rampsSrc = Array.isArray(parkingNet?.ramps) ? parkingNet.ramps
    : (Array.isArray(parkingNet?.rampConnections) ? parkingNet.rampConnections : [])
  const garageFilter = focus?.kind === 'garage' ? focus.id : null

  const garages = []
  for (const g of garagesSrc) {
    if (!g) continue
    if (garageFilter && g.id !== garageFilter) continue
    const levels = Array.isArray(g.levels) ? [...g.levels]
      : (Array.isArray(g.levelInfo) ? g.levelInfo.map(l => l.layer) : [])
    const levelInfo = []
    for (const lv of levels) {
      if (layerFilter !== null && layerFilter !== undefined && lv !== layerFilter) continue
      const info = Array.isArray(g.levelInfo) ? g.levelInfo.find(x => x.layer === lv) : null
      const levelSpots = spotsSrc.filter(s => s && s.garageId === g.id && s.layer === lv)
      levelInfo.push({
        layer: lv,
        label: info?.label || (lv === 0 ? 'EG' : (lv < 0 ? 'UG ' + Math.abs(lv) : lv + '. OG')),
        elevation: info?.elevation ?? lv * 5,
        ceilingY: info?.ceilingY ?? null,
        spotCount: levelSpots.length,
        occupied: levelSpots.filter(s => s.status === 'occupied' || s.occupied).length,
        reserved: levelSpots.filter(s => s.status === 'reserved').length,
        free: levelSpots.filter(s => s.status === 'free' && !s.reserved && !s.occupied).length,
        laneIds: info?.lanes ? Object.values(info.lanes) : [],
      })
    }
    garages.push({
      id: g.id,
      kind: g.kind || 'parkingGarage',
      name: g.name || g.id,
      layer: g.layer ?? 0,
      levels: levelInfo.map(l => l.layer),
      levelInfo,
      selected: focus?.kind === 'garage' && focus.id === g.id,
    })
  }

  const ramps = []
  for (const r of rampsSrc) {
    if (!r) continue
    if (garageFilter && r.garageId && r.garageId !== garageFilter) continue
    const fromLayer = r.fromLayer ?? null
    const toLayer = r.toLayer ?? null
    if (layerFilter !== null && layerFilter !== undefined && fromLayer !== layerFilter && toLayer !== layerFilter) continue
    ramps.push({
      id: r.id,
      garageId: r.garageId || null,
      kind: r.kind || 'ramp',
      mode: r.mode || null,
      fromLayer,
      toLayer,
      upLaneId: r.upLaneId || null,
      downLaneId: r.downLaneId || null,
      upRoadId: r.upRoadId || null,
      downRoadId: r.downRoadId || null,
      laneIds: [r.upLaneId, r.downLaneId].filter(Boolean),
      direction: r.direction ? { ...r.direction } : null,
      length: r.length ?? null,
      rise: r.rise ?? null,
      slope: r.slope ?? null,
      polyline: Array.isArray(r.polyline) ? r.polyline.map(p => ({ x: p.x, z: p.z })) : [],
      downPolyline: Array.isArray(r.downPolyline) ? r.downPolyline.map(p => ({ x: p.x, z: p.z })) : [],
      connections: [r.upLaneId, r.downLaneId].filter(Boolean).map(lid => ({
        laneId: lid,
        predecessors: [...(sim?.graph?.getLane?.(lid)?.predecessors || [])],
        successors: [...(sim?.graph?.getLane?.(lid)?.successors || [])],
      })),
    })
  }
  // Falls keine Rampenliste existiert: Ebenenverbindungen mit Rampenbezug ergaenzen.
  if (!ramps.length) {
    for (const c of getConnections(network)) {
      if (!c || c.kind !== 'layerTransition') continue
      const fromLane = sim?.graph?.getLane?.(c.fromLaneId) || null
      const toLane = sim?.graph?.getLane?.(c.toLaneId) || null
      const relevant = (fromLane && (fromLane.type === 'ramp' || toLane?.type === 'ramp' || fromLane.layer !== toLane?.layer))
      if (!relevant) continue
      const globeLayer = layerFilter !== null && layerFilter !== undefined &&
        c.fromLayer !== layerFilter && c.toLayer !== layerFilter
      if (globeLayer) continue
      ramps.push({
        id: c.id, garageId: null, kind: 'layerTransition', fromLayer: c.fromLayer ?? fromLane?.layer ?? null,
        toLayer: c.toLayer ?? toLane?.layer ?? null, upLaneId: c.fromLaneId, downLaneId: null,
        upRoadId: fromLane?.roadId || null, downRoadId: null, laneIds: [c.fromLaneId, c.toLaneId].filter(Boolean),
        direction: null, length: null, rise: null, slope: null, polyline: [], downPolyline: [],
        connections: [{ laneId: c.fromLaneId, predecessors: [...(fromLane?.predecessors || [])], successors: [c.toLaneId] }],
      })
    }
  }

  const spots = []
  for (const s of spotsSrc) {
    if (!s) continue
    if (garageFilter && s.garageId !== garageFilter) continue
    if (layerFilter !== null && layerFilter !== undefined && (s.layer ?? 0) !== layerFilter) continue
    spots.push({
      id: s.id,
      kind: 'spot',
      garageId: s.garageId || null,
      garageKind: s.garageKind || null,
      layer: s.layer ?? 0,
      level: s.level ?? s.layer ?? 0,
      levelLabel: s.levelLabel || null,
      x: s.x, y: s.y ?? 0, z: s.z,
      angle: s.angle ?? s.heading ?? 0,
      heading: s.heading ?? s.angle ?? 0,
      width: s.width ?? s.size?.width ?? 2.5,
      length: s.length ?? s.size?.length ?? 5,
      laneId: s.laneId || null,
      status: s.status || 'free',
      occupied: !!(s.occupied || s.status === 'occupied'),
      reserved: !!(s.reserved || s.status === 'reserved'),
      reservedBy: s.reservedBy || null,
      occupiedBy: s.occupiedBy || null,
      reservedAt: s.reservedAt ?? null,
      occupiedAt: s.occupiedAt ?? null,
      selected: focus?.kind === 'spot' && focus.id === s.id,
    })
  }

  const vehicles = []
  for (const agent of sim?.agents || []) {
    if (!agent || agent._recycleNow) continue
    const spotId = agent.destination?.parkingSpotId || (pm?.getSpotForVehicle?.(agent.id)?.id) || null
    const parked = agent.state === 'parking' || agent.parkingTimer > 0
    if (!spotId && !parked && !agent.parkingBay) continue
    const spot = spotId && spotsMap ? spotsMap.get(spotId) : null
    const layer = agent.layer ?? spot?.layer ?? 0
    if (layerFilter !== null && layerFilter !== undefined && layer !== layerFilter) continue
    const garageId = agent.destination?.garageId || spot?.garageId || null
    if (garageFilter && garageId !== garageFilter) continue
    vehicles.push({
      vehicleId: agent.id,
      spotId,
      garageId,
      layer,
      state: agent.state || null,
      status: parked ? 'parking' : 'arriving',
      position: agent.position ? { x: agent.position.x, y: agent.position.y ?? 0, z: agent.position.z } : null,
      speed: agent.speed ?? 0,
      selected: focus?.kind === 'vehicle' && focus.id === agent.id,
    })
  }

  const occupancy = { total: spots.length, free: 0, reserved: 0, occupied: 0 }
  for (const s of spots) {
    if (s.status === 'occupied' || s.occupied) occupancy.occupied++
    else if (s.status === 'reserved' || s.reserved) occupancy.reserved++
    else occupancy.free++
  }
  return { garages, ramps, spots, vehicles, occupancy }
}

export function buildDebugSnapshot(sim, options = {}) {
  const time = Number.isFinite(options.time) ? options.time : (Number.isFinite(sim?.time) ? sim.time : 0)
  const requested = Array.isArray(options.layers) ? options.layers : OVERLAY_IDS
  const activeSet = new Set(requested.filter(id => OVERLAY_IDS.includes(id)))
  const layerFilter = options.layerFilter ?? null
  const focus = options.focus || null
  const layerList = layerFilter === null || layerFilter === undefined ? null : Number(layerFilter)
  const networkForMode = getNetwork(sim)
  const result = {
    time,
    enabled: options.enabled ?? true,
    activeLayers: [...activeSet],
    layerFilter: layerList,
    focus: focus ? { ...focus } : null,
    selected: null,
    layers: { roads: [], lanes: [], intersections: [], traffic: [], signals: [], parking: null },
    widthMode: widthModeFor(sim, networkForMode),
    counts: { roads: 0, lanes: 0, intersections: 0, traffic: 0, signals: 0, parkingSpots: 0, parkingVehicles: 0, parkingGarages: 0, parkingRamps: 0 },
  }
  if (!result.enabled) return result
  if (activeSet.has('roads')) {
    result.layers.roads = snapshotRoads(sim, layerList, focus)
    result.counts.roads = result.layers.roads.length
  }
  if (activeSet.has('lanes')) {
    result.layers.lanes = snapshotLanes(sim, layerList, focus)
    result.counts.lanes = result.layers.lanes.length
  }
  if (activeSet.has('intersections')) {
    result.layers.intersections = snapshotIntersections(sim, layerList, focus)
    result.counts.intersections = result.layers.intersections.length
  }
  if (activeSet.has('traffic')) {
    result.layers.traffic = snapshotTraffic(sim, layerList, focus)
    result.counts.traffic = result.layers.traffic.length
  }
  if (activeSet.has('signals')) {
    result.layers.signals = snapshotSignals(sim, layerList, focus)
    result.counts.signals = result.layers.signals.length
  }
  if (activeSet.has('parking')) {
    const parking = snapshotParking(sim, layerList, focus)
    result.layers.parking = parking
    result.counts.parkingSpots = parking.spots.length
    result.counts.parkingVehicles = parking.vehicles.length
    result.counts.parkingGarages = parking.garages.length
    result.counts.parkingRamps = parking.ramps.length
  }
  if (focus) result.selected = selectFromSnapshot(result, focus)
  return result
}

function selectFromSnapshot(result, focus) {
  const layers = result.layers || {}
  if (focus.kind === 'vehicle' || focus.kind === 'traffic') return (layers.traffic || []).find(v => v.id === focus.id || v.vehicleId === focus.id) || null
  if (focus.kind === 'lane') return (layers.lanes || []).find(l => l.id === focus.id) || null
  if (focus.kind === 'road') return (layers.roads || []).find(r => r.id === focus.id) || null
  if (focus.kind === 'intersection') return (layers.intersections || []).find(ix => ix.id === focus.id) || null
  if (focus.kind === 'signal') return (layers.signals || []).find(s => s.intersectionId === focus.id || s.id === focus.id) || null
  if (focus.kind === 'garage') return layers.parking ? layers.parking.garages.find(g => g.id === focus.id) || null : null
  if (focus.kind === 'spot') return layers.parking ? layers.parking.spots.find(s => s.id === focus.id) || null : null
  if (focus.kind === 'node') {
    for (const ix of layers.intersections || []) if (ix.nodeId === focus.id) return ix
    for (const lane of layers.lanes || []) if (lane.id === focus.id) return lane
    return null
  }
  return null
}

export function describeOverlay(id) {
  return DEBUG_OVERLAYS.find(o => o.id === id) || null
}

export class DebugSystem {
  constructor(options = {}) {
    this.enabled = options.enabled ?? false
    this.layers = {}
    for (const id of OVERLAY_IDS) this.layers[id] = options.layers ? !!options.layers[id] : true
    this.layerFilter = options.layerFilter ?? null
    this.focus = options.focus ? { ...options.focus } : null
    this.lastSnapshotMs = 0
    this.lastSnapshotAt = null
    this._snapshotCount = 0
  }

  setEnabled(value) {
    this.enabled = !!value
    return this.enabled
  }

  isEnabled() { return this.enabled }

  toggle(value) {
    this.enabled = value === undefined ? !this.enabled : !!value
    return this.enabled
  }

  enableAll() {
    for (const id of OVERLAY_IDS) this.layers[id] = true
    this.enabled = true
    return this
  }

  disableAllLayers() {
    for (const id of OVERLAY_IDS) this.layers[id] = false
    return this
  }

  setLayer(id, enabled) {
    if (!OVERLAY_IDS.includes(id)) return false
    this.layers[id] = !!enabled
    return this.layers[id]
  }

  toggleLayer(id, force) {
    if (!OVERLAY_IDS.includes(id)) return false
    this.layers[id] = force === undefined ? !this.layers[id] : !!force
    return this.layers[id]
  }

  isLayerEnabled(id) { return !!this.layers[id] }

  getActiveLayers() { return OVERLAY_IDS.filter(id => this.layers[id]) }

  setLayerFilter(layer) {
    if (layer === null || layer === undefined || layer === '') { this.layerFilter = null; return null }
    const n = Number(layer)
    this.layerFilter = Number.isFinite(n) ? n : null
    return this.layerFilter
  }

  getLayerFilter() { return this.layerFilter }

  setFocus(kind, id) {
    if (!kind || id === null || id === undefined) { this.focus = null; return null }
    this.focus = { kind: String(kind), id: typeof id === 'number' ? id : String(id) }
    return this.focus
  }

  setFocusVehicle(id) { return this.setFocus('vehicle', id) }
  setFocusLane(id) { return this.setFocus('lane', id) }
  setFocusRoad(id) { return this.setFocus('road', id) }
  setFocusIntersection(id) { return this.setFocus('intersection', id) }
  setFocusSignal(id) { return this.setFocus('signal', id) }
  setFocusGarage(id) { return this.setFocus('garage', id) }
  clearFocus() { this.focus = null; return null }

  configure(config = {}) {
    if (config.enabled !== undefined) this.setEnabled(config.enabled)
    if (config.layers && typeof config.layers === 'object') {
      for (const [id, value] of Object.entries(config.layers)) this.setLayer(id, value)
    }
    if (config.layerFilter !== undefined) this.setLayerFilter(config.layerFilter)
    if (config.focus !== undefined) this.focus = config.focus ? { ...config.focus } : null
    return this.state()
  }

  state() {
    return {
      enabled: this.enabled,
      layers: { ...this.layers },
      activeLayers: this.getActiveLayers(),
      layerFilter: this.layerFilter,
      focus: this.focus ? { ...this.focus } : null,
      snapshotCount: this._snapshotCount,
      lastSnapshotMs: this.lastSnapshotMs,
    }
  }

  snapshot(sim, options = {}) {
    const t0 = (typeof performance !== 'undefined' && performance.now) ? performance.now() : Date.now()
    const layers = options.layers || this.getActiveLayers()
    const layerFilter = options.layerFilter !== undefined ? options.layerFilter : this.layerFilter
    const enabled = options.enabled !== undefined ? options.enabled : this.enabled
    const focus = options.focus !== undefined ? options.focus : this.focus
    let result
    if (options.reuseStatic && enabled) {
      const graph = sim?.graph || null
      const network = getNetwork(sim)
      const staticKey = layerFilter === null || layerFilter === undefined ? 'all' : String(Number(layerFilter))
      if (!this._staticCache) this._staticCache = { network: null, graph: null, byKey: new Map() }
      if (this._staticCache.network !== network || this._staticCache.graph !== graph) {
        this._staticCache = { network, graph, byKey: new Map() }
      }
      let statics = this._staticCache.byKey.get(staticKey)
      if (!statics) {
        const lf = staticKey === 'all' ? null : Number(staticKey)
        statics = {
          roads: snapshotRoads(sim, lf, null),
          lanes: snapshotLanes(sim, lf, null),
          intersections: snapshotIntersections(sim, lf, null),
        }
        this._staticCache.byKey.set(staticKey, statics)
      }
      result = buildDebugSnapshot(sim, {
        time: options.time,
        layers: ['traffic', 'signals', 'parking'],
        layerFilter,
        focus: null,
        enabled: true,
      })
      const wanted = new Set(layers)
      result.enabled = true
      result.activeLayers = OVERLAY_IDS.filter(id => wanted.has(id))
      result.layers.roads = wanted.has('roads') ? statics.roads : []
      result.layers.lanes = wanted.has('lanes') ? statics.lanes : []
      result.layers.intersections = wanted.has('intersections') ? statics.intersections : []
      result.counts.roads = result.layers.roads.length
      result.counts.lanes = result.layers.lanes.length
      result.counts.intersections = result.layers.intersections.length
      if (!wanted.has('traffic')) { result.layers.traffic = []; result.counts.traffic = 0 }
      if (!wanted.has('signals')) { result.layers.signals = []; result.counts.signals = 0 }
      if (!wanted.has('parking')) { result.layers.parking = null; result.counts.parkingSpots = 0; result.counts.parkingVehicles = 0; result.counts.parkingGarages = 0; result.counts.parkingRamps = 0 }
      result.focus = focus ? { ...focus } : null
      if (focus) result.selected = selectFromSnapshot(result, focus)
    } else {
      result = buildDebugSnapshot(sim, {
        time: options.time,
        layers: options.enabled === false ? [] : layers,
        layerFilter,
        focus,
        enabled,
      })
    }
    const t1 = (typeof performance !== 'undefined' && performance.now) ? performance.now() : Date.now()
    this.lastSnapshotMs = t1 - t0
    this.lastSnapshotAt = result.time
    this._snapshotCount++
    return result
  }
}

export function createDebugSystem(options = {}) {
  return new DebugSystem(options)
}
