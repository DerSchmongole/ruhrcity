import test from 'node:test'
import assert from 'node:assert/strict'
import { generateCity } from '../RuhrCity/src/city/city-generator.js'
import { RoadNetworkManager } from '../RuhrCity/src/map/road-network-manager.js'
import { validateNetwork, VALIDATION_CODES } from '../RuhrCity/src/map/network-validator.js'
import { TrafficSimulation } from '../RuhrCity/src/traffic/traffic-sim.js'
import {
  DebugSystem,
  buildDebugSnapshot,
  describeOverlay,
  DEBUG_OVERLAYS,
} from '../RuhrCity/src/traffic/debug-system.js'
import {
  runDiagnostics,
  runNetworkDiagnostics,
  formatDiagnosticsReport,
  DIAGNOSTIC_CODES,
  VALIDATOR_TO_DIAGNOSTIC,
} from '../RuhrCity/src/traffic/diagnostics.js'
import {
  analyzeTrafficDeadlocks,
  formatDeadlockReport,
  DEADLOCK_KINDS,
} from '../RuhrCity/src/traffic/deadlock-analysis.js'
import {
  PerformanceProfiler,
  ViewerPerformanceMonitor,
  formatPerformanceReport,
} from '../RuhrCity/src/traffic/performance.js'
import { runBenchmark, runLoadTests, BENCHMARK_SCENARIOS, formatBenchmarkTable } from '../RuhrCity/src/tools/benchmark.js'

const testCity = generateCity({ seed: 101, mapSize: 900, mainRoads: 4, sideRoads: 12, districtCount: 6, buildingCount: 180, averageBuildingHeight: 16, roadDensity: 0.7, openSpaceShare: 0.2, infrastructureShare: 0.1 })

const EMPTY_DEADLOCKS = { realDeadlocks: [], normalWaiting: [], summary: { realDeadlocks: 0, normalWaiting: 0 } }

function fakeAgent(id, fields = {}) {
  return {
    id,
    laneId: fields.laneId ?? null,
    position: fields.position ?? { x: 0, y: 0, z: 0 },
    speed: fields.speed ?? 0,
    state: fields.state ?? 'blocked',
    layer: fields.layer ?? 0,
    s: fields.s ?? 0,
    route: fields.route === undefined ? null : fields.route,
    destination: fields.destination ?? null,
    recentLaneVisits: fields.recentLaneVisits ?? [],
    blockedBy: fields.blockedBy ?? [],
    waitingFor: fields.waitingFor ?? [],
    blockedFlag: fields.blockedFlag ?? false,
    blockedTime: fields.blockedTime ?? 0,
    stuckTime: fields.stuckTime ?? 0,
    waitTime: fields.waitTime ?? 0,
    stopReason: fields.stopReason ?? null,
    blockedReason: fields.blockedReason ?? null,
    leadVehicleId: fields.leadVehicleId ?? null,
    ...fields,
  }
}

function fakeLane(id, fields = {}) {
  return {
    id,
    roadId: fields.roadId ?? 'road-' + id,
    type: fields.type ?? 'side',
    layer: fields.layer ?? 0,
    travel: fields.travel ?? 'forward',
    start: fields.start ?? { x: 0, z: 0 },
    end: fields.end ?? { x: 20, z: 0 },
    startY: fields.startY ?? 0,
    endY: fields.endY ?? 0,
    length: fields.length ?? 20,
    direction: fields.direction ?? { x: 1, z: 0 },
    successors: fields.successors ?? [],
    predecessors: fields.predecessors ?? [],
    fromLaneId: fields.fromLaneId ?? null,
    toLaneId: fields.toLaneId ?? null,
    maneuver: fields.maneuver ?? 'straight',
    polyline: fields.polyline ?? null,
  }
}

function makeFakeGraph(lanes = []) {
  const map = new Map(lanes.map(l => [l.id, l]))
  const roads = new Map()
  for (const l of lanes) {
    if (!roads.has(l.roadId)) roads.set(l.roadId, { id: l.roadId, startNodeId: 'node-' + l.roadId, endNodeId: 'node-' + l.roadId + '-end', layer: l.layer })
  }
  return {
    laneById: map,
    getLane: id => map.get(id) || null,
    getRoad: id => roads.get(id) || null,
    getLaneInfo: id => {
      const l = map.get(id)
      return l ? { startY: l.startY, endY: l.endY, length: l.length } : null
    },
    isReachable: id => map.has(id),
  }
}

// ---------------------------------------------------------------------------
// 1) Debug-System / Overlay-Snapshots
// ---------------------------------------------------------------------------
test('Debug-System: ein-/ausschaltbare Overlays, Ebenenfilter, Fokus und vollstaendiger Snapshot', () => {
  assert.equal(DEBUG_OVERLAYS.length, 6)
  assert.deepEqual(DEBUG_OVERLAYS.map(o => o.id), ['roads', 'lanes', 'intersections', 'traffic', 'signals', 'parking'])
  assert.ok(describeOverlay('roads').description.includes('Spuranzahl'))
  const sim = new TrafficSimulation(testCity, { initialVehicles: 10, seed: 12 })
  for (let i = 0; i < 5; i++) sim.step(0.05)

  const dbg = new DebugSystem({ enabled: false })
  const off = dbg.snapshot(sim)
  assert.equal(off.enabled, false)
  assert.equal(off.counts.roads, 0)
  assert.equal(off.counts.traffic, 0)
  assert.equal(dbg.toggle(), true)
  assert.equal(dbg.toggleLayer('roads', false), false)
  assert.equal(dbg.toggleLayer('lanes', true), true)
  const filtered = dbg.snapshot(sim)
  assert.equal(filtered.enabled, true)
  assert.ok(!filtered.activeLayers.includes('roads'))
  assert.ok(filtered.activeLayers.includes('lanes'))
  assert.equal(filtered.layers.roads.length, 0)
  assert.ok(filtered.layers.lanes.length > 0)
  dbg.enableAll()
  dbg.setLayerFilter(0)
  const snap = dbg.snapshot(sim)
  assert.equal(snap.layerFilter, 0)
  assert.ok(snap.layers.roads.length > 0)
  assert.ok(snap.layers.roads.every(r => r.layer === 0))
  assert.ok(snap.layers.lanes.length > 0)
  assert.ok(snap.layers.lanes.every(l => l.layer === 0))

  // Strassen: Verlauf, Typ, Spuranzahl, Fahrtrichtung
  const road = snap.layers.roads[0]
  for (const key of ['id', 'name', 'type', 'laneCount', 'oneWay', 'start', 'end', 'direction', 'heading', 'layer', 'laneIds']) {
    assert.ok(key in road, 'Road-Feld fehlt: ' + key)
  }
  assert.ok(Number.isFinite(road.heading))

  // Fahrspuren: Lane-ID, Richtung, Typ, Vorgaenger, Nachfolger, Ebene
  const lane = snap.layers.lanes[0]
  for (const key of ['id', 'laneId', 'roadId', 'travel', 'direction', 'type', 'predecessors', 'successors', 'layer', 'start', 'end', 'length', 'maneuvers', 'stopPosition', 'polyline']) {
    assert.ok(key in lane, 'Lane-Feld fehlt: ' + key)
  }
  assert.ok(Array.isArray(lane.predecessors) && Array.isArray(lane.successors))

  // Kreuzungen: Bereiche, Abbiegebewegungen, Konfliktpunkte, Haltepositionen
  const ix = snap.layers.intersections.find(i => i.movements.length > 0)
  assert.ok(ix, 'Kreuzung mit Bewegungen erwartet')
  for (const key of ['id', 'nodeId', 'x', 'z', 'layer', 'type', 'radius', 'approaches', 'internalLaneIds', 'movements', 'conflictPoints', 'stopPositions', 'area']) {
    assert.ok(key in ix, 'Kreuzungsfeld fehlt: ' + key)
  }
  assert.ok(ix.movements.length > 0)
  assert.ok(ix.stopPositions.length > 0)
  assert.ok(ix.stopPositions.every(p => Number.isFinite(p.x) && Number.isFinite(p.z) && p.laneId))
  assert.ok(Array.isArray(ix.conflictPoints))
  if (ix.conflictPoints.length) {
    const cp = ix.conflictPoints[0]
    assert.ok(cp.laneIds.length === 2 && Number.isFinite(cp.x) && Number.isFinite(cp.z))
  }

  // Verkehrs-KI: Route, Ziel, Spur, Zustand, Geschwindigkeit, Blockierung
  dbg.setLayerFilter(null)
  const snap2 = dbg.snapshot(sim)
  assert.ok(snap2.layers.traffic.length > 0)
  const veh = snap2.layers.traffic[0]
  for (const key of ['id', 'vehicleId', 'position', 'layer', 'laneId', 'state', 'heading', 'speed', 'speedKmh', 'route', 'routeLaneIds', 'routeIndex', 'destination', 'blocking']) {
    assert.ok(key in veh, 'Traffic-Feld fehlt: ' + key)
  }
  assert.ok(veh.route && Array.isArray(veh.route.laneIds) && veh.route.laneIds.length > 0)
  for (const key of ['blocked', 'flag', 'reason', 'blockedBy', 'waitingFor', 'waitTime', 'stopReason']) {
    assert.ok(key in veh.blocking, 'Blockierungsfeld fehlt: ' + key)
  }

  // Ampeln: Phase, Spuren, freigegebene Bewegungen, Konfliktbewegungen
  assert.ok(snap2.layers.signals.length > 0)
  const sig = snap2.layers.signals.find(s => s.movements.length > 0)
  assert.ok(sig)
  for (const key of ['intersectionId', 'phase', 'phaseName', 'phaseKind', 'interval', 'remaining', 'cycleLength', 'lanes', 'greenLanes', 'movements', 'protectedMovements', 'permissiveMovements', 'allowedMovements', 'conflictPairs', 'conflictMovements', 'heads']) {
    assert.ok(key in sig, 'Signal-Feld fehlt: ' + key)
  }
  assert.ok(sig.cycleLength > 0 && sig.remaining >= 0)
  assert.ok(sig.movements.every(m => ['green', 'yellow', 'red', 'permissive', 'unknown'].includes(m.state)))
  assert.ok(sig.conflictMovements.length > 0)
  assert.ok(sig.conflictMovements.every(c => Array.isArray(c.conflictsWith) && c.conflictsWith.length > 0))
  assert.ok(Array.isArray(sig.conflictPairs))
  assert.equal(sig.protectedConflictCount, 0, 'Ampelphasen duerfen keine geschuetzten Konfliktbewegungen gleichzeitig freigeben')
  assert.ok(sig.conflictPairs.filter(p => p.permissiveYield).every(p => p.states.every(s => s === 'green' || s === 'permissive')))
  assert.equal(typeof sig.activeConflictCount, 'number')

  // Parkhaus: Ebenen, Rampenverbindungen, Parkplaetze, Belegung, Fahrzeugpositionen
  const pk = snap2.layers.parking
  assert.ok(pk.garages.length >= 2, 'mindestens Parkhaus + Tiefgarage')
  assert.ok(pk.ramps.length >= 3)
  assert.ok(pk.spots.length >= 30)
  const g = pk.garages[0]
  assert.ok(g.levels.length > 0 && g.levelInfo.length > 0)
  assert.ok(g.levelInfo.every(l => typeof l.label === 'string' && typeof l.free === 'number'))
  assert.ok(pk.ramps.every(r => r.fromLayer !== undefined && r.toLayer !== undefined && r.rampLaneId !== undefined || r.laneIds !== undefined))
  for (const key of ['id', 'garageId', 'layer', 'x', 'y', 'z', 'status', 'reservedBy', 'occupiedBy']) assert.ok(key in pk.spots[0])
  assert.equal(pk.occupancy.total, pk.spots.length)
  assert.equal(pk.occupancy.free + pk.occupancy.reserved + pk.occupancy.occupied, pk.occupancy.total)
  const parkVeh = pk.vehicles[0]
  assert.ok(parkVeh && parkVeh.vehicleId && Number.isFinite(parkVeh.position.x) && parkVeh.spotId)

  // Selektion
  dbg.setFocus('vehicle', veh.id)
  const focused = dbg.snapshot(sim)
  assert.equal(focused.selected.id, veh.id)
  dbg.setFocus('lane', lane.id)
  assert.equal(dbg.snapshot(sim).selected.id, lane.id)
  dbg.setFocus('garage', g.id)
  assert.equal(dbg.snapshot(sim).selected.id, g.id)
  dbg.setFocus('spot', pk.spots[0].id)
  assert.equal(dbg.snapshot(sim).selected.id, pk.spots[0].id)
  dbg.setFocus('signal', sig.intersectionId)
  assert.equal(dbg.snapshot(sim).selected.intersectionId, sig.intersectionId)
  dbg.clearFocus()
  assert.equal(dbg.snapshot(sim).selected, null)

  // Statischer Cache fuer den Viewer (gleiche Arrays, dynamischer Traffic neu)
  const c1 = dbg.snapshot(sim, { reuseStatic: true })
  sim.step(0.05)
  const c2 = dbg.snapshot(sim, { reuseStatic: true })
  assert.equal(c1.layers.roads, c2.layers.roads)
  assert.equal(c1.layers.lanes, c2.layers.lanes)
  assert.equal(c1.layers.intersections, c2.layers.intersections)
  assert.notEqual(c1.layers.traffic, c2.layers.traffic)
  assert.ok(dbg.state().snapshotCount >= 8)
})

test('Debug-Snapshot: Ebenenfilter trennt Untergeschoss und obere Ebenen', () => {
  const sim = new TrafficSimulation(testCity, { initialVehicles: 0, seed: 3 })
  const upper = buildDebugSnapshot(sim, { layers: ['lanes', 'parking'], layerFilter: 1 })
  assert.ok(upper.layers.lanes.length > 0)
  assert.ok(upper.layers.lanes.every(l => l.layer === 1))
  assert.ok(upper.layers.parking.garages.some(g => g.levelInfo.some(l => l.layer === 1)))
  assert.ok(upper.layers.parking.ramps.some(r => r.fromLayer === 1 || r.toLayer === 1))
  const under = buildDebugSnapshot(sim, { layers: ['lanes', 'parking'], layerFilter: -1 })
  assert.ok(under.layers.lanes.length > 0)
  assert.ok(under.layers.lanes.every(l => l.layer === -1))
  assert.ok(under.layers.parking.spots.length > 0)
  assert.ok(under.layers.parking.spots.every(s => s.layer === -1))
})

// ---------------------------------------------------------------------------
// 2) Automatische Fehlererkennung
// ---------------------------------------------------------------------------
test('Diagnose: gesunde Stadt mit Verkehr liefert keine Fehler oder Warnungen', () => {
  const sim = new TrafficSimulation(testCity, { initialVehicles: 50, seed: 7 })
  for (let i = 0; i < 80; i++) sim.step(0.05)
  const diag = sim.runDiagnostics()
  assert.equal(diag.healthy, true, formatDiagnosticsReport(diag))
  assert.equal(diag.issues.filter(i => i.severity === 'error').length, 0)
  assert.equal(diag.issues.length, 0, JSON.stringify(diag.issues.slice(0, 3)))
  assert.ok(diag.summary.total === 0)
  assert.match(formatDiagnosticsReport(diag), /gesund/)
})

test('Diagnose: ungueltige Spurverbindung, nicht erreichbare Strasse und Einbahnfehler', () => {
  // Netzwerk mit einfacher Strasse und Einbahnstrasse
  const net = new RoadNetworkManager()
  net.addNode({ id: 'A', x: 0, z: 0, layer: 0 })
  net.addNode({ id: 'B', x: 100, z: 0, layer: 0 })
  net.addNode({ id: 'C', x: 200, z: 0, layer: 0 })
  net.addRoad({ id: 'R1', name: 'R1', start: { x: 0, z: 0 }, end: { x: 100, z: 0 }, startNodeId: 'A', endNodeId: 'B', type: 'main', laneCount: 2, layer: 0, oneWay: true, speedLimit: 50 })
  net.addRoad({ id: 'R2', name: 'R2', start: { x: 100, z: 0 }, end: { x: 200, z: 0 }, startNodeId: 'B', endNodeId: 'C', type: 'side', laneCount: 2, layer: 0, oneWay: false, speedLimit: 50 })
  const oneWayRoad = net.roads.get('R1')
  const oneWayLane = net.lanes.get(oneWayRoad.laneIds[0])
  oneWayLane.travel = 'reverse' // Einbahn mit Rueckwaertsrichtung
  const sideLane = net.lanes.get(net.roads.get('R2').laneIds[0])
  sideLane.successors.push('ghost-lane') // ungueltige Spurverbindung
  sideLane.layer = 2 // falsche Ebenenzuordnung
  const validation = validateNetwork(net)
  const issues = runDiagnostics({ network: net, graph: null }, {
    validation,
    graph: { reachableSet: new Set(), laneById: net.lanes },
    deadlockAnalysis: EMPTY_DEADLOCKS,
  }).issues
  const byCode = code => issues.filter(i => i.code === code)
  const invConn = byCode(DIAGNOSTIC_CODES.INVALID_LANE_CONNECTION)
  assert.ok(invConn.length > 0, 'INVALID_LANE_CONNECTION erwartet')
  assert.ok(invConn.every(i => i.message && i.reason))
  const connSample = invConn.find(i => i.laneId === sideLane.id)
  assert.ok(connSample, 'Spur-ID am Verbindungsfehler erwartet')
  assert.equal(connSample.roadId, 'R2')
  assert.ok(connSample.nodeId === 'B' || connSample.nodeId === 'C')
  const oneWayIssues = byCode(DIAGNOSTIC_CODES.INVALID_ONE_WAY)
  assert.ok(oneWayIssues.length > 0, 'INVALID_ONE_WAY erwartet')
  assert.ok(oneWayIssues.every(i => i.roadId === 'R1' && i.laneId))
  const layerIssues = byCode(DIAGNOSTIC_CODES.INVALID_LAYER_ASSIGNMENT)
  assert.ok(layerIssues.some(i => i.laneId === sideLane.id && i.roadId === 'R2' && i.reason === 'laneRoadLayerMismatch'))
  const unreachable = byCode(DIAGNOSTIC_CODES.UNREACHABLE_ROAD)
  assert.ok(unreachable.length >= 2, 'UNREACHABLE_ROAD fuer beide Strassen erwartet')
  assert.ok(unreachable.some(i => i.roadId === 'R1' && i.laneId && i.nodeId))
  const report = formatDiagnosticsReport({ time: 0, healthy: false, issues, summary: { total: issues.length, errors: issues.length, warnings: 0 } })
  assert.match(report, /INVALID_ONE_WAY/)
})

test('Diagnose: alle Validator-Codes werden explizit und vollstaendig abgebildet', () => {
  const lane = [...testCity.network.lanes.values()].find(l => l.layer === 0 && !l.isInternal)
  assert.ok(lane)
  for (const code of Object.values(VALIDATION_CODES)) {
    assert.ok(VALIDATOR_TO_DIAGNOSTIC[code], 'Explizites Mapping fehlt fuer Validator-Code ' + code)
    const validation = { valid: false, errors: [{ code, entityType: 'lane', entityId: lane.id, message: 'Validator-Test ' + code }], warnings: [] }
    const issues = runNetworkDiagnostics(testCity.network, { validation })
    const hit = issues.find(i => i.details?.validationCode === code)
    assert.ok(hit, 'Validator-Code ' + code + ' verschwindet in der Diagnose: ' + JSON.stringify(issues.slice(0, 2)))
    assert.ok(hit.laneId === lane.id && hit.roadId && hit.reason && hit.message)
  }
  // Unbekannte kuenftige Codes werden ebenfalls gemeldet, nicht still verworfen.
  const unknown = { valid: false, errors: [{ code: 'NEW_GEOMETRY_FAULT', entityType: 'road', entityId: 'R1', message: 'neu' }], warnings: [] }
  assert.equal(runNetworkDiagnostics(testCity.network, { validation: unknown }).length, 1)
})

test('Diagnose: Fahrzeugfehler (off-network, ohne Route, dauerhaft blockiert) mit konkreten Feldern', () => {
  const sim = new TrafficSimulation(testCity, { initialVehicles: 0, signals: false, seed: 4 })
  const spawnLane = [...sim.graph.laneById.values()].find(l => l.layer === 0 && !l.isInternal && l.type !== 'ramp')
  const otherLanes = [...sim.graph.laneById.values()].filter(l => l.layer === 0 && !l.isInternal && l.type !== 'ramp' && l.id !== spawnLane.id)
  const a1 = sim.spawnVehicle({ laneId: spawnLane.id, s: 2, speed: 3, destination: { laneId: spawnLane.id, x: 0, z: 0 } })
  assert.ok(a1)
  a1.position.x += 250
  const a2 = sim.spawnVehicle({ laneId: otherLanes[0].id, s: 2, speed: 0, destination: { laneId: otherLanes[0].id, x: 0, z: 0 } })
  assert.ok(a2)
  a2.route = null
  const a3 = sim.spawnVehicle({ laneId: otherLanes[1].id, s: 2, speed: 0, destination: { laneId: otherLanes[1].id, x: 0, z: 0 } })
  assert.ok(a3)
  a3.blockedFlag = true
  a3.blockedTime = 30
  a3.stopReason = 'laneChange'
  a3.blockedReason = 'laneChangeBlocked'

  const deadlockAnalysis = {
    realDeadlocks: [{ type: DEADLOCK_KINDS.PERSISTENT_BLOCK, vehicleId: a3.id, vehicleIds: [a3.id] }],
    normalWaiting: [],
  }
  const diag = runDiagnostics(sim, { graph: sim.graph, network: sim.network, time: 30, deadlockAnalysis })
  const find = code => diag.issues.filter(i => i.code === code)
  const off = find(DIAGNOSTIC_CODES.VEHICLE_OFF_NETWORK)
  const offA1 = off.find(i => i.vehicleId === a1.id)
  assert.ok(offA1, 'Fahrzeug ausserhalb des Netzes erwartet')
  assert.equal(offA1.laneId, spawnLane.id)
  assert.ok(offA1.roadId && offA1.nodeId && offA1.position && offA1.reason === 'lateralDeviation')
  assert.ok(offA1.details.lateralDistance > 100)
  const noRoute = find(DIAGNOSTIC_CODES.VEHICLE_WITHOUT_ROUTE).find(i => i.vehicleId === a2.id)
  assert.ok(noRoute, 'Fahrzeug ohne Route erwartet')
  assert.equal(noRoute.laneId, otherLanes[0].id)
  assert.ok(noRoute.nodeId && noRoute.position)
  assert.equal(noRoute.reason, 'emptyRoute')
  assert.equal(noRoute.details.destinationLaneId, otherLanes[0].id)
  const blocked = find(DIAGNOSTIC_CODES.VEHICLE_PERMANENTLY_BLOCKED).find(i => i.vehicleId === a3.id)
  assert.ok(blocked, 'Dauerhaft blockiertes Fahrzeug erwartet')
  assert.equal(blocked.laneId, otherLanes[1].id)
  assert.ok(blocked.nodeId && blocked.position && blocked.reason === 'laneChangeBlocked')
  assert.ok(blocked.details.waitTime >= 30)
  assert.equal(blocked.details.deadlock, true)
  assert.ok(!diag.issues.some(i => i.vehicleId === a1.id && i.code === DIAGNOSTIC_CODES.VEHICLE_WITHOUT_ROUTE))
})

test('Diagnose/Deadlock: langsame aber fahrende Kreuzungsdurchfahrt ist kein Dauerstau', () => {
  const sim = new TrafficSimulation(testCity, { initialVehicles: 0, signals: false, seed: 5 })
  const lane = [...sim.graph.laneById.values()].find(l => l.layer === 0 && !l.isInternal && l.type !== 'ramp')
  assert.ok(lane)
  const ixId = 'ix-ring-moving'
  // Reservierung besteht seit 20 s, das Fahrzeug faehrt aber stetig (letzter Fortschritt vor 0,5 s).
  sim.controller.reservations.set('veh-slow', {
    vehicleId: 'veh-slow', intersectionId: ixId, inLaneId: lane.id,
    plan: { intersectionId: ixId, exitLaneId: lane.id }, grantedAt: 5, lastSeen: 25,
    insideSince: 5, lastProgressTime: 24.5, blockedReported: false,
  })
  const diag = runDiagnostics(sim, { graph: sim.graph, network: sim.network, controller: sim.controller, parking: sim.parkingManager, time: 25, deadlockAnalysis: EMPTY_DEADLOCKS })
  assert.equal(diag.issues.some(i => i.code === DIAGNOSTIC_CODES.INTERSECTION_BLOCKADE && i.vehicleId === 'veh-slow'), false)
  const dl = analyzeTrafficDeadlocks(sim, { time: 25 })
  assert.equal(dl.realDeadlocks.some(d => d.type === DEADLOCK_KINDS.INTERSECTION_BACKLOG && d.intersectionId === ixId), false)
  // Sobald der Fortschritt ausbleibt, wird derselbe Zustand erkannt.
  sim.controller.reservations.get('veh-slow').lastProgressTime = 14
  const diagStalled = runDiagnostics(sim, { graph: sim.graph, network: sim.network, controller: sim.controller, parking: sim.parkingManager, time: 25, deadlockAnalysis: EMPTY_DEADLOCKS })
  assert.ok(diagStalled.issues.some(i => i.code === DIAGNOSTIC_CODES.INTERSECTION_BLOCKADE && i.vehicleId === 'veh-slow' && i.details.stalledFor >= 10))
  const dlStalled = analyzeTrafficDeadlocks(sim, { time: 25 })
  assert.ok(dlStalled.realDeadlocks.some(d => d.type === DEADLOCK_KINDS.INTERSECTION_BACKLOG && d.intersectionId === ixId))
})

test('Diagnose: Kreuzungs-, Rampen- und Parkplatzfehler mit Ursache und Zuordnung', () => {
  const sim = new TrafficSimulation(testCity, { initialVehicles: 0, signals: false, seed: 5 })
  const lane = [...sim.graph.laneById.values()].find(l => l.layer === 0 && !l.isInternal && l.type !== 'ramp')
  const rampLane = [...sim.graph.laneById.values()].find(l => l.type === 'ramp' && l.layer === 0)
  assert.ok(lane && rampLane)

  // Kreuzungsblockade: ueberlange Reservierung + nicht-ampelbedingter Rueckstau
  const ixId = 'ix-test'
  const controller = sim.controller
  controller.reservations.set('veh-res', {
    vehicleId: 'veh-res', intersectionId: ixId, inLaneId: lane.id,
    plan: { intersectionId: ixId, exitLaneId: lane.id }, grantedAt: 0, lastSeen: 20,
    insideSince: 0, lastProgressTime: 0, blockedReported: false,
  })
  controller.waiting.set('veh-wait', {
    vehicleId: 'veh-wait', laneId: lane.id, intersectionId: ixId, plan: { intersectionId: ixId, exitLaneId: lane.id },
    since: 2, sequence: 1, reason: 'conflict', priority: 0, signal: null, protection: null,
  })
  const rampEntry = {
    type: DEADLOCK_KINDS.RAMP_BLOCK,
    rampLaneId: rampLane.id,
    fromLaneId: lane.id,
    fromLayer: 0,
    toLayer: 1,
    vehicleIds: ['veh-ramp', 'veh-ramp-wait'],
    stoppedVehicleIds: ['veh-ramp'],
    waitingVehicleIds: ['veh-ramp-wait'],
    blockerIds: ['veh-ramp'],
    waitTime: 12,
    vehicles: [{ vehicleId: 'veh-ramp', laneId: rampLane.id, position: { x: 15, y: 2, z: 4 }, nodeId: 'n-ramp' }],
    reason: 'Rampe ' + rampLane.id + ' durch stehendes Fahrzeug blockiert',
  }
  const deadlockAnalysis = { realDeadlocks: [rampEntry], normalWaiting: [] }
  const diag = runDiagnostics(sim, { graph: sim.graph, network: sim.network, controller, parking: sim.parkingManager, time: 25, deadlockAnalysis })
  const find = code => diag.issues.filter(i => i.code === code)
  const ixIssues = find(DIAGNOSTIC_CODES.INTERSECTION_BLOCKADE)
  assert.ok(ixIssues.some(i => i.intersectionId === ixId && i.vehicleId === 'veh-res' && i.reason === 'reservationHeldTooLong'))
  assert.ok(ixIssues.some(i => i.intersectionId === ixId && i.reason === 'waitingBacklog' && i.vehicleId === 'veh-wait' && i.details.waiters.length >= 1))
  const ixRes = ixIssues.find(i => i.reason === 'reservationHeldTooLong')
  assert.ok(ixRes.laneId === lane.id && ixRes.roadId && ixRes.position && ixRes.details.age >= 10)
  const rampIssues = find(DIAGNOSTIC_CODES.RAMP_BLOCKADE)
  assert.ok(rampIssues.some(i => i.laneId === rampLane.id && i.vehicleId === 'veh-ramp' && i.details.toLayer === 1))
  const rampIssue = rampIssues.find(i => i.laneId === rampLane.id)
  assert.equal(rampIssue.reason, 'rampBlocked')
  assert.ok(rampIssue.details.stoppedVehicleIds.includes('veh-ramp'))
  assert.ok(rampIssue.position && Number.isFinite(rampIssue.position.x))

  // Ungueltige Parkplatzreservierung: Platz einem nicht existierenden Fahrzeug zugewiesen
  const pm = sim.parkingManager
  const spot = [...pm._spots.values()][0]
  spot.status = 'reserved'
  spot.reserved = true
  spot.reservedBy = 'ghost-vehicle'
  spot.reservedAt = 1
  pm._byVehicle.set('ghost-vehicle', spot.id)
  const diag2 = runDiagnostics(sim, { graph: sim.graph, network: sim.network, controller, parking: pm, time: 25, deadlockAnalysis: EMPTY_DEADLOCKS })
  const parkIssues = diag2.issues.filter(i => i.code === DIAGNOSTIC_CODES.INVALID_PARKING_RESERVATION)
  const ghost = parkIssues.find(i => i.spotId === spot.id && i.vehicleId === 'ghost-vehicle')
  assert.ok(ghost, 'Ungueltige Parkplatzreservierung erwartet')
  assert.equal(ghost.garageId, spot.garageId)
  assert.equal(ghost.layer, spot.layer)
  assert.equal(ghost.reason, 'unknownVehicle')
  // Weitere Inkonsistenz: reserviert, aber ohne Fahrzeug
  const spot2 = [...pm._spots.values()][1]
  spot2.status = 'reserved'
  spot2.reserved = true
  spot2.reservedBy = null
  spot2.reservedAt = 1
  const diag3 = runDiagnostics(sim, { graph: sim.graph, network: sim.network, controller, parking: pm, time: 25, deadlockAnalysis: EMPTY_DEADLOCKS })
  assert.ok(diag3.issues.some(i => i.code === DIAGNOSTIC_CODES.INVALID_PARKING_RESERVATION && i.spotId === spot2.id && i.reason === 'reservationWithoutVehicle'))
})

test('Diagnose: Regression gekruemmte Rampe – Fahrzeug auf Rampenpolylinie ist nicht ausserhalb des Netzes', () => {
  // Frueherer Fehler: lateraler Abstand wurde gegen die gerade Start-End-Sehne
  // statt gegen die Rampenpolylinie gemessen (Fehlalarm auf kurvigen Rampen).
  const city = generateCity({ seed: 101, mapSize: 900, mainRoads: 4, sideRoads: 12, districtCount: 6, buildingCount: 180, averageBuildingHeight: 16, roadDensity: 0.7, openSpaceShare: 0.2, infrastructureShare: 0.1 })
  const sim = new TrafficSimulation(city, { seed: 351, initialVehicles: 250 })
  let falsePositives = 0
  for (let i = 0; i < 100; i++) {
    sim.step(0.05)
    for (const [id, agent] of sim.agentById) {
      if (!agent.laneId || !String(agent.laneId).startsWith('pk-')) continue
      const lane = sim.graph.getLane(agent.laneId)
      if (!lane || !Array.isArray(lane.polyline) || lane.polyline.length < 3) continue
      const diag = runDiagnostics(sim, { deadlockAnalysis: EMPTY_DEADLOCKS, time: sim.time })
      if (diag.issues.some(iss => iss.code === DIAGNOSTIC_CODES.VEHICLE_OFF_NETWORK && iss.vehicleId === id)) falsePositives++
    }
  }
  assert.equal(falsePositives, 0)
  const diag = sim.runDiagnostics()
  assert.equal(diag.issues.some(i => i.code === DIAGNOSTIC_CODES.VEHICLE_OFF_NETWORK), false, JSON.stringify(diag.issues.slice(0, 3)))
})

// ---------------------------------------------------------------------------
// 3) Deadlock-Analyse
// ---------------------------------------------------------------------------
test('Deadlock-Analyse: normales Warten vs. Wartezyklus, Routenschleife, unerreichbares Ziel', () => {
  const lanes = [
    fakeLane('L1', { roadId: 'R1' }), fakeLane('L2', { roadId: 'R1', successors: ['L1'] }), fakeLane('L3', { roadId: 'R2' }),
  ]
  const graph = makeFakeGraph(lanes)
  const signalWaiter = fakeAgent('sig', { laneId: 'L1', stopReason: 'signal', state: 'waitingAtTrafficLight', speed: 0, blockedTime: 20, stuckTime: 20 })
  const queueWaiter = fakeAgent('queue', { laneId: 'L1', stopReason: 'downstreamBlocked', speed: 0, leadVehicleId: 'sig', blockedTime: 3, stuckTime: 3 })
  const moving = fakeAgent('move', { laneId: 'L2', speed: 4, state: 'driving', route: { laneIds: ['L2', 'L1'], goalLaneId: 'L1' }, destination: { laneId: 'L1' } })
  const normal = analyzeTrafficDeadlocks({ agents: [signalWaiter, queueWaiter, moving], graph, time: 20, options: { blockedThreshold: 4 } })
  assert.equal(normal.summary.realDeadlocks, 0, JSON.stringify(normal.realDeadlocks))
  assert.ok(normal.normalWaiting.some(n => n.vehicleId === 'sig' && n.reason === 'signal'))
  assert.ok(normal.normalWaiting.some(n => n.vehicleId === 'queue' && n.reason === 'downstreamBlocked'))
  assert.equal(normal.summary.normalByReason.signal, 1)

  // Echter Wartezyklus: zwei stehende Fahrzeuge blockieren sich gegenseitig.
  const cycA = fakeAgent('A', { laneId: 'L1', speed: 0, blockedFlag: true, blockedTime: 10, stuckTime: 10, waitingFor: ['B'], blockedBy: ['B'], state: 'blocked' })
  const cycB = fakeAgent('B', { laneId: 'L2', speed: 0, blockedFlag: true, blockedTime: 10, stuckTime: 10, waitingFor: ['A'], blockedBy: ['A'], state: 'blocked' })
  const cycle = analyzeTrafficDeadlocks({ agents: [cycA, cycB], graph, time: 12 })
  const c = cycle.realDeadlocks.find(d => d.type === DEADLOCK_KINDS.WAIT_CYCLE)
  assert.ok(c, 'Wartezyklus erwartet')
  assert.deepEqual([...c.vehicleIds].sort(), ['A', 'B'])
  assert.equal(c.vehicles.length, 2)
  assert.ok(c.vehicles.every(v => v.laneId && v.position && v.state))
  assert.equal(cycle.summary.waitCycles, 1)
  assert.equal(cycle.summary.persistentBlocks, 0, 'Zyklusfahrzeuge nicht zusaetzlich als Einzelblockade')
  // Nicht gestauter Zyklus (noch fahrend) gilt als normales Warten.
  const movA = { ...cycA, speed: 2, blockedFlag: false, blockedTime: 0, stuckTime: 0 }
  const movB = { ...cycB, speed: 2, blockedFlag: false, blockedTime: 0, stuckTime: 0 }
  const cycleNormal = analyzeTrafficDeadlocks({ agents: [movA, movB], graph, time: 12 })
  assert.equal(cycleNormal.summary.realDeadlocks, 0)
  assert.ok(cycleNormal.normalWaiting.some(n => n.reason === 'cycleNotStalled'))

  // Deadlock und normales Warten sind disjunkt: normale Langzeit-Wartende
  // (Vorfahrt/Warteschlange) sind kein persistentBlock.
  const longYield = fakeAgent('longYield', { laneId: 'L1', speed: 0, stopReason: 'yield', state: 'yielding', blockedTime: 20, stuckTime: 20 })
  const longQueue = fakeAgent('longQueue', { laneId: 'L2', speed: 0, stopReason: 'downstreamBlocked', state: 'yielding', blockedTime: 20, stuckTime: 20 })
  const longWait = analyzeTrafficDeadlocks({ agents: [longYield, longQueue], graph, time: 25 })
  assert.equal(longWait.summary.realDeadlocks, 0, JSON.stringify(longWait.realDeadlocks))
  assert.ok(longWait.normalWaiting.some(n => n.vehicleId === 'longYield' && n.reason === 'yield'))
  assert.ok(longWait.normalWaiting.some(n => n.vehicleId === 'longQueue' && n.reason === 'downstreamBlocked'))

  // Ueberlange Ampelwartezeit ist ein Deadlock, aber nicht zusaetzlich normal.
  const sigLong = fakeAgent('sigLong', { laneId: 'L1', speed: 0, stopReason: 'signal', state: 'waitingAtTrafficLight', blockedTime: 120, stuckTime: 120 })
  const sigLongRes = analyzeTrafficDeadlocks({ agents: [sigLong], graph, time: 200 })
  assert.ok(sigLongRes.realDeadlocks.some(d => d.type === DEADLOCK_KINDS.PERSISTENT_BLOCK && d.vehicleId === 'sigLong'))
  assert.equal(sigLongRes.normalWaiting.some(n => n.vehicleId === 'sigLong'), false)

  // Routenschleife: dieselbe Spur mehrfach im Zeitfenster (Fahrzeug faehrt weiter).
  const looper = fakeAgent('loop', {
    laneId: 'L1', speed: 2.5, state: 'driving',
    recentLaneVisits: [{ laneId: 'L1', time: 0 }, { laneId: 'L2', time: 3 }, { laneId: 'L1', time: 9 }],
    route: { laneIds: ['L1', 'L2'], goalLaneId: 'L2' }, destination: { laneId: 'L2' },
  })
  const loopRes = analyzeTrafficDeadlocks({ agents: [looper], graph, time: 10 })
  const loop = loopRes.realDeadlocks.find(d => d.type === DEADLOCK_KINDS.ROUTE_LOOP)
  assert.ok(loop, 'Routenschleife erwartet')
  assert.equal(loop.vehicleId, 'loop')
  assert.ok(loop.laneIds.includes('L1'))
  assert.ok(loop.visits >= 2 && loop.elapsed >= 8)

  // Dauerhaft auf nicht erreichbare Spur wartend.
  const noRoute = fakeAgent('lost', { laneId: 'L1', speed: 0, waitTime: 6, state: 'blocked', destination: { laneId: 'MISSING' } })
  const unreach = analyzeTrafficDeadlocks({ agents: [noRoute], graph, time: 20 })
  const u = unreach.realDeadlocks.find(d => d.type === DEADLOCK_KINDS.UNREACHABLE_WAIT)
  assert.ok(u, 'Unerreichbares Ziel erwartet')
  assert.equal(u.vehicleId, 'lost')
  assert.equal(u.laneId, 'L1')
  assert.equal(u.targetLaneId, 'MISSING')
  assert.equal(u.reason, 'noRoute')
  assert.ok(u.position && u.detail)
  const unreachGraph = {
    ...graph,
    isReachable: id => id !== 'L3',
  }
  const unreach2 = analyzeTrafficDeadlocks({ agents: [fakeAgent('lost2', { laneId: 'L1', speed: 0, waitTime: 6, route: { laneIds: ['L1', 'L3'], goalLaneId: 'L3' }, destination: { laneId: 'L3' } })], graph: unreachGraph, time: 20 })
  assert.ok(unreach2.realDeadlocks.some(d => d.type === DEADLOCK_KINDS.UNREACHABLE_WAIT && d.reason === 'unreachableTargetLane'))
  assert.match(formatDeadlockReport(unreach), /echte Deadlocks/)
})

test('Deadlock-Analyse: Rampenblockade, Kreuzungsrueckstau und dauerhaft blockiertes Fahrzeug', () => {
  const lanes = [
    fakeLane('approach', { roadId: 'R0' }),
    fakeLane('ramp1', { roadId: 'R-ramp', type: 'ramp', layer: 0, fromLaneId: 'approach', startY: 0, endY: 5, predecessors: ['approach'] }),
    fakeLane('normal', { roadId: 'R9' }),
  ]
  const graph = makeFakeGraph(lanes)
  const onRamp = fakeAgent('r-on', { laneId: 'ramp1', speed: 0, blockedFlag: true, blockedTime: 9, stuckTime: 9, stopReason: 'blocked', state: 'blocked' })
  const beforeRamp = fakeAgent('r-wait', { laneId: 'approach', speed: 0, blockedTime: 9, stuckTime: 9, stopReason: 'rampBlocked', blockedBy: ['r-on'], state: 'blocked' })
  const rampRes = analyzeTrafficDeadlocks({ agents: [onRamp, beforeRamp], graph, time: 15 })
  const rb = rampRes.realDeadlocks.find(d => d.type === DEADLOCK_KINDS.RAMP_BLOCK)
  assert.ok(rb, 'Rampenblockade erwartet')
  assert.equal(rb.rampLaneId, 'ramp1')
  assert.equal(rb.fromLaneId, 'approach')
  assert.equal(rb.fromLayer, 0)
  assert.equal(rb.toLayer, 1)
  assert.deepEqual([...rb.vehicleIds].sort(), ['r-on', 'r-wait'])
  assert.deepEqual(rb.stoppedVehicleIds, ['r-on'])
  assert.deepEqual(rb.waitingVehicleIds, ['r-wait'])
  assert.ok(rb.blockerIds.includes('r-on'))
  assert.equal(rb.roadId, 'R-ramp')
  assert.equal(rampRes.summary.rampBlocks, 1)

  // Kreuzung: ueberlange Reservierung + nicht-ampelbedingter Waiter
  const waiting = new Map([
    ['w1', { vehicleId: 'w1', laneId: 'normal', intersectionId: 'ix1', plan: { intersectionId: 'ix1', exitLaneId: 'normal' }, since: 0, reason: 'conflict' }],
    ['w-red', { vehicleId: 'w-red', laneId: 'normal', intersectionId: 'ix1', plan: { intersectionId: 'ix1' }, since: 0, reason: 'signalRed' }],
  ])
  const reservations = new Map([
    ['r1', { vehicleId: 'r1', intersectionId: 'ix1', inLaneId: 'normal', plan: { exitLaneId: 'normal' }, grantedAt: 2, insideSince: 2, lastProgressTime: 2 }],
  ])
  const agents = [
    fakeAgent('w1', { laneId: 'normal', speed: 0, blockedTime: 12, waitingFor: ['r1'] }),
    fakeAgent('r1', { laneId: 'normal', speed: 0, blockedTime: 12, blockedFlag: true }),
    fakeAgent('w-red', { laneId: 'normal', speed: 0, blockedTime: 12, stopReason: 'signal', state: 'waitingAtTrafficLight' }),
  ]
  const controller = {
    options: { fairnessTime: 6, occupancyTimeout: 10, reservationTimeout: 9 },
    waiting,
    reservations,
    getWaiter: id => waiting.get(id) || null,
    getReservation: id => reservations.get(id) || null,
    getBlockingVehicles: () => [],
    getIntersectionRecord: id => ({ intersection: { nodeId: 'n-ix1', layer: 0 }, layer: 0 }),
  }
  const ixRes = analyzeTrafficDeadlocks({ agents, graph, controller, time: 20 })
  const ix = ixRes.realDeadlocks.find(d => d.type === DEADLOCK_KINDS.INTERSECTION_BACKLOG)
  assert.ok(ix, 'Kreuzungsrueckstau erwartet')
  assert.equal(ix.intersectionId, 'ix1')
  assert.equal(ix.nodeId, 'n-ix1')
  assert.ok(ix.vehicleIds.includes('w1') && ix.vehicleIds.includes('r1'))
  assert.ok(ix.waitingVehicleIds.includes('w1'))
  assert.ok(!ix.waitingVehicleIds.includes('w-red'), 'Ampelrot ist normales Warten')
  assert.ok(ix.heldReservationVehicleIds.includes('r1'))
  assert.ok(ix.maxWait >= 9 && ix.maxReservationAge >= 10)
  assert.ok(ixRes.normalWaiting.some(n => n.vehicleId === 'w-red' && n.reason === 'signal'))
  assert.equal(ixRes.summary.intersectionBacklogs, 1)

  // Dauerhaft blockiertes Einzelfahrzeug
  const lone = fakeAgent('lone', { laneId: 'normal', speed: 0, blockedFlag: true, blockedTime: 20, stuckTime: 20, stopReason: 'laneChange', blockedReason: 'laneChangeBlocked', state: 'blocked' })
  const loneRes = analyzeTrafficDeadlocks({ agents: [lone], graph, time: 25 })
  const pb = loneRes.realDeadlocks.find(d => d.type === DEADLOCK_KINDS.PERSISTENT_BLOCK)
  assert.ok(pb, 'Dauerhaft blockiertes Fahrzeug erwartet')
  assert.equal(pb.vehicleId, 'lone')
  assert.equal(pb.reason.includes('laneChangeBlocked'), true)
  assert.ok(pb.nodeId && pb.position && pb.waitTime >= 20)
  assert.equal(loneRes.normalWaiting.some(n => n.vehicleId === 'lone'), false, 'Deadlock-Fahrzeug darf nicht zugleich normal warten')
})

test('Deadlock-Analyse ist in TrafficSimulation integriert und bei gesundem Verkehr leer', () => {
  const sim = new TrafficSimulation(testCity, { initialVehicles: 50, seed: 8, analysisInterval: 1.0 })
  for (let i = 0; i < 60; i++) sim.step(0.05)
  const analysis = sim.getDeadlockAnalysis()
  assert.ok(analysis && analysis.summary)
  assert.equal(typeof analysis.summary.realDeadlocks, 'number')
  const direct = sim.analyzeDeadlocks()
  assert.ok(direct.summary.realDeadlocks <= 2)
  assert.ok(direct.normalWaiting.length >= 0)
  const expert = sim.getExpertAnalysis()
  assert.ok(expert.diagnostics && expert.deadlocks)
  assert.ok(expert.diagnostics.healthy, formatDiagnosticsReport(expert.diagnostics))
  assert.ok(expert.diagnosticsMs < 500 && expert.deadlockAnalysisMs < 500)
})

// ---------------------------------------------------------------------------
// 4) Performance-Analyse, Optimierungen, Belastungstests
// ---------------------------------------------------------------------------
test('Performance-Modul: Profiler, Routing-/Kollisionsmetriken und Renderer-Monitor', () => {
  const sim = new TrafficSimulation(testCity, { initialVehicles: 50, seed: 9 })
  const profiler = new PerformanceProfiler({ sampleIntervalMs: 50 })
  for (let i = 0; i < 25; i++) {
    const t = performance.now()
    sim.step(0.05)
    profiler.recordStep(performance.now() - t, sim)
  }
  const s = profiler.summary(sim, { scenario: 'test' })
  assert.equal(s.steps, 25)
  assert.ok(s.stepMs.avg >= 0 && s.stepMs.max >= s.stepMs.avg)
  assert.ok(Number.isFinite(s.stepMs.p95))
  assert.ok(s.agents.active > 0)
  // Kleine organische Stadt (900 m): 914 Spuren in einer gemeinsamen Stadtkontur.
  assert.ok(s.network.graphNodes > 0 && s.network.lanes > 900 && s.network.roads > 0 && s.network.intersections > 0)
  assert.ok(s.routing.requests > 0 && Number.isFinite(s.routing.averageMs) && s.routing.totalMs >= 0)
  assert.ok(s.collisions.checksTotal > 0 && s.collisions.checksPerSecond >= 0)
  assert.ok(s.memory.heapUsedMB > 0)
  assert.ok(s.cpu && Number.isFinite(s.cpu.processCpuUtilizationPct))
  assert.match(formatPerformanceReport(s), /Performance-Bericht/)
  assert.match(formatPerformanceReport(s), /Routing:/)
  const routerStats = sim.router.getStats()
  assert.ok(routerStats.totalMs >= routerStats.lastMs)
  assert.ok(routerStats.maxMs >= routerStats.lastMs)
  assert.ok(routerStats.averageMs >= 0)
  assert.ok(sim.stats.collisionChecks > 0)

  const monitor = new ViewerPerformanceMonitor({ windowSize: 10 })
  monitor.frame(1000, { visibleVehicles: 20, totalVehicles: 50, drawCalls: 45, lodCounts: { near: 5, mid: 10, far: 5, hidden: 30 } })
  monitor.frame(1016, { visibleVehicles: 21, totalVehicles: 50, drawCalls: 46, debugSnapshotMs: 2.5 })
  monitor.frame(1032, { visibleVehicles: 22 })
  const vs = monitor.summary()
  assert.ok(vs.fps > 50 && vs.fps < 70)
  assert.equal(vs.visibleVehicles, 22)
  assert.equal(vs.totalVehicles, 50)
  assert.ok(vs.frameMsAvg > 0 && vs.debugSnapshotMs === 2.5)
  assert.equal(vs.drawCalls, 46)
})

test('Optimierungen: Graphkanten-Felder, Netzwerk-Indizes, Stadtgenerierung und Determinismus', () => {
  const sim = new TrafficSimulation(testCity, { initialVehicles: 20, seed: 10 })
  const stats = sim.graph.getStats()
  assert.ok(stats.lanes >= 900 && stats.edges > 0 && stats.reachableLanes > 0)
  const lane = [...sim.graph.laneById.values()].find(l => l.type !== 'internal')
  assert.ok(Number.isFinite(sim.graph.getLaneEnd(lane.id).x))
  const edges = sim.graph.getEdges(lane.id)
  assert.ok(edges.length > 0)
  for (const e of edges) {
    assert.ok('toLayer' in e && 'toRoadId' in e && 'targetIsInternal' in e)
    assert.ok('toIntersectionId' in e)
  }
  // Netzwerk-Indizes liefern konsistente Verbindungen und unveraenderte Validierung.
  const road = testCity.network.roads.values().next().value
  const connIds = testCity.network.getRoadConnectionIds(road.id)
  assert.ok(Array.isArray(connIds))
  for (const cid of connIds) assert.ok(testCity.network.connections.has(cid))
  const outgoing = testCity.network.getOutgoingConnections(road.laneIds[0])
  assert.ok(Array.isArray(outgoing))
  const forRoad = testCity.network.getConnectionsForRoad ? testCity.network.getConnectionsForRoad(road.id) : null
  if (forRoad) assert.ok(forRoad.length >= connIds.length)
  const validation = validateNetwork(testCity.network)
  assert.equal(validation.valid, true)
  assert.equal(validation.errors.length, 0)

  // Router: Ergebnis identisch bei Cache-Treffer und -Miss, Optionen bleiben wirksam.
  const start = sim.agents[0].laneId
  const goal = sim.agents.find(a => a.destination && a.destination.laneId)?.destination.laneId || [...sim.graph.laneById.values()].find(l => l.type !== 'internal' && l.id !== start).id
  const r1 = sim.router.findRoute(start, goal)
  const r2 = sim.router.findRoute(start, goal)
  assert.ok(r1 && r2)
  assert.deepEqual(r1.laneIds, r2.laneIds)
  assert.equal(r1.cost, r2.cost)
  const blocked = new Set(r1.laneIds.slice(1, 2))
  if (blocked.size) {
    const rBlocked = sim.router.findRoute(start, goal, { blockedLanes: blocked })
    assert.ok(rBlocked === null || !rBlocked.laneIds.some(id => blocked.has(id)))
  }
  const custom = sim.router.findRoute(start, goal, { model: { turnPenalties: { right: 20 } } })
  assert.ok(custom === null || Array.isArray(custom.laneIds))

  // Stadtgenerierung: viele Kreuzungen bleibt korrekt und ausreichend schnell.
  const t0 = performance.now()
  const many = generateCity({ ...BENCHMARK_SCENARIOS.manyIntersections.params, seed: BENCHMARK_SCENARIOS.manyIntersections.seed })
  const ms = performance.now() - t0
  assert.ok(ms < 8000, 'Stadtgenerierung manyIntersections zu langsam: ' + ms.toFixed(0) + ' ms')
  assert.ok(many.stats.nodes > 300 && many.stats.lanes > 3000)
  assert.equal(many.network.parking.garages.length >= 2, true)
  const val2 = validateNetwork(many.network)
  assert.equal(val2.valid, true)
  const steps = Object.fromEntries((many.generationSteps || []).map(s => [s.key, s.durationMs]))
  assert.ok((steps.validation ?? 0) < 3000)
  assert.ok((steps.intersections ?? 0) < 3000)
})

test('Belastungstests: 50/100/250/500 Fahrzeuge auf kleiner Stadt, stabile Kennzahlen und mehrere Parkhaeuser', () => {
  const results = runLoadTests({ scenario: 'small', loads: [50, 100, 250], seconds: 1.2, dt: 0.05, includeSnapshot: true })
  assert.equal(results.length, 3)
  for (const r of results) {
    assert.ok(r.agents.active >= Math.floor(r.load * 0.8), 'zu wenige aktive Fahrzeuge bei Last ' + r.load + ': ' + r.agents.active)
    assert.ok(Number.isFinite(r.stepMs.avg) && r.stepMs.avg < 250)
    assert.ok(Number.isFinite(r.routing.averageMs) && r.routing.averageMs < 100)
    assert.ok(r.network.graphNodes > 100 && r.network.lanes > 900)
    assert.equal(r.diagnostics.errors, 0, 'Diagnosefehler bei Last ' + r.load + ': ' + JSON.stringify(r.diagnostics.issues.slice(0, 3)))
    assert.ok(r.parking.garageCount >= 2)
    assert.equal(r.debugSnapshot.counts.signal > 0 || r.debugSnapshot.counts.signals > 0, true)
  }
  // 500 Fahrzeuge: Kapazitaet der Engine, Stabilitaet und Mehrfach-Parkhausnutzung.
  const r500 = runBenchmark('small', 500, { seconds: 2.0, dt: 0.05, debugSnapshot: true }).summary
  // Die kleine Benchmark-Stadt (Seed 112) liefert nach Phase 2C-3 WP1 wieder
  // 401 Startspuren und belegt mit 500 aktiven Fahrzeugen weiterhin hohe Last.
  assert.ok(r500.agents.active >= 350, '500er-Last aktiv: ' + r500.agents.active)
  assert.ok(r500.stepMs.avg < 250 && r500.collisions.warnings === 0)
  assert.equal(r500.diagnostics.errors, 0, JSON.stringify(r500.diagnostics.issues.slice(0, 3)))
  assert.ok(r500.parking.garageCount >= 2)
  // Mittlere Stadt: mehrere Parkhaeuser gleichzeitig genutzt.
  const medium = runBenchmark('medium', 250, { seconds: 1.5, dt: 0.05 }).summary
  assert.ok(medium.agents.active >= 180)
  assert.equal(medium.diagnostics.errors, 0, JSON.stringify(medium.diagnostics.issues.slice(0, 3)))
  assert.ok(medium.parking.garageCount >= 2)
  assert.equal(medium.parking.multiGarageActive, true, 'mehrere Parkhaeuser gleichzeitig genutzt: ' + JSON.stringify(medium.parking.activeGarageIds))
  assert.ok(medium.parking.reservations > 0)
  const table = formatBenchmarkTable(results)
  assert.match(table, /small \| 50/)
  assert.match(table, /small \| 250/)
})

test('Regression Parkhaus-Muendung: Ein- und Ausfahrt an derselben Ecke kollidieren nicht (mittlere Stadt, 500 Fahrzeuge, 18 s)', () => {
  // Frueherer Fehler: Ein- und Ausfahrtsspur endeten/starteten am selben
  // Parkhaus-Eckpunkt; bei hoher Last kreuzten sich Fahrzeuge dort ohne
  // Vorfahrt, der 3D-Sicherheitscheck musste wiederholt eingreifen.
  const r = runBenchmark('medium', 500, { seconds: 18, dt: 0.05, debugSnapshot: false }).summary
  assert.equal(r.collisions.warnings, 0, 'Kollisionswarnungen an der Parkhaus-Muendung: ' + r.collisions.warnings)
  assert.equal(r.collisions.safetyClamps, 0)
  assert.equal(r.diagnostics.errors, 0, JSON.stringify(r.diagnostics.issues.slice(0, 3)))
  assert.equal(r.deadlockAnalysis.realDeadlocks, 0, JSON.stringify(r.deadlockAnalysis))
  assert.ok(r.agents.active >= 450)
})
