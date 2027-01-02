import test from 'node:test'
import assert from 'node:assert/strict'
import { buildTestMap } from '../RuhrCity/src/map/test-map.js'
import { generateCity } from '../RuhrCity/src/city/city-generator.js'
import { TrafficSimulation, createTrafficSimulation } from '../RuhrCity/src/traffic/traffic-sim.js'
import {
  TrafficAgent,
  idmAcceleration,
  idmComfortSpeed,
  idmComfortGap,
} from '../RuhrCity/src/traffic/traffic-agent.js'
import { StaticSignalProvider } from '../RuhrCity/src/traffic/traffic-signals.js'
import {
  TRAFFIC_STATES,
  TRAFFIC_STATE_LIST,
  DEFAULT_AGENT_PARAMS,
} from '../RuhrCity/src/traffic/traffic-types.js'
import { buildLatticeNetwork, runSimulation, eventsOfType } from './helpers/traffic-fixtures.mjs'

const testMap = buildTestMap()
const testNet = testMap.network
const city = generateCity({})
// Phase-4-Tests isolieren die damalige Verkehrs-KI ohne Pflichtsignale; die
// Phase-5-Tests in traffic-signals.test.mjs laufen mit aktivem Ampelstandard.
const createSim = (input, options = {}) => new TrafficSimulation(input, { signals: false, ...options })

function lineCenterFor(sim, laneId, length = DEFAULT_AGENT_PARAMS.length) {
  const info = sim.graph.getLaneInfo(laneId)
  return info.length - DEFAULT_AGENT_PARAMS.stopMargin - length / 2
}

test('Traffic Agent: Pflichtfelder, Zustaende und Startwerte', () => {
  assert.deepEqual(TRAFFIC_STATE_LIST, [
    'idle', 'driving', 'approachingIntersection', 'waitingAtTrafficLight',
    'changingLane', 'turning', 'yielding', 'enteringRamp', 'leavingRamp',
    'parking', 'blocked',
  ])
  const sim = createSim(testNet, { seed: 1 })
  const agent = sim.spawnVehicle({ laneId: 'R_MAIN_S:f0', s: 8, destination: 'R_MAIN_N:f0', speed: 4 })
  assert.ok(agent instanceof TrafficAgent)
  assert.equal(agent.id, 'veh-1')
  const d = agent.describe()
  for (const key of [
    'id', 'position', 'speed', 'acceleration', 'braking', 'laneId', 'targetLaneId',
    'route', 'destination', 'state', 'gapToLead', 'layer',
  ]) {
    assert.ok(key in d, 'Pflichtfeld ' + key)
  }
  assert.ok(Number.isFinite(d.position.x) && Number.isFinite(d.position.z))
  assert.equal(d.speed, 4)
  assert.equal(d.laneId, 'R_MAIN_S:f0')
  assert.equal(d.targetLaneId, 'R_MAIN_N:f0')
  assert.equal(d.destination, 'R_MAIN_N:f0')
  assert.equal(d.route[0], 'R_MAIN_S:f0')
  assert.equal(d.route[d.route.length - 1], 'R_MAIN_N:f0')
  assert.equal(d.layer, 0)
  assert.equal(d.gapToLead, Infinity)
  assert.equal(d.state, TRAFFIC_STATES.DRIVING)
  assert.equal(d.braking, 0)
  assert.ok(TRAFFIC_STATE_LIST.includes(d.state))
  // Ein frisches Fahrzeug ohne Auftrag ist Idle.
  const idle = new TrafficAgent({ id: 'veh-idle', layer: 0 })
  assert.equal(idle.state, TRAFFIC_STATES.IDLE)
  assert.equal(idle.gapToLead, Infinity)
  // Kennzahlen-Struktur der Simulation.
  const stats = sim.getStats()
  for (const key of ['vehicles', 'states', 'avgSpeed', 'stats', 'router', 'controller', 'graph', 'catalog', 'performance']) {
    assert.ok(key in stats, 'Statistikfeld ' + key)
  }
  assert.equal(stats.vehicles, 1)
  assert.equal(stats.states.driving, 1)
  assert.equal(typeof createTrafficSimulation(testNet, { seed: 2 }).step, 'function')
})

test('Fahrverhalten: IDM-Grundfunktionen und sanfte, teleportfreie Bewegung', () => {
  // IDM-Eigenschaften.
  const p = DEFAULT_AGENT_PARAMS
  assert.ok(Math.abs(idmAcceleration(0, 10, Infinity, 0, p) - p.maxAccel) < 1e-9)
  assert.ok(idmAcceleration(12, 10, Infinity, 0, p) < 0)
  assert.ok(idmAcceleration(5, 10, 3, 0, p) < idmAcceleration(5, 10, 30, 0, p), 'kleinerer Abstand bremst staerker')
  assert.ok(idmAcceleration(5, 10, 30, 5, p) > idmAcceleration(5, 10, 30, 0, p), 'langsamerer Vordermann bremst staerker')
  assert.equal(idmComfortSpeed(0, p), 0)
  assert.ok(idmComfortSpeed(25, p) > idmComfortSpeed(10, p))
  assert.ok(Math.abs(idmComfortSpeed(idmComfortGap(8, p), p) - 8) < 1e-6, 'Komfortgeschwindigkeit passt zum Komfortabstand')

  const sim = createSim(testNet, { seed: 3 })
  const agent = sim.spawnVehicle({ laneId: 'R_MAIN_S:f0', s: 8, destination: 'R_MAIN_N:f0', speed: 5 })
  const dt = sim.dt
  let prevPos = { ...agent.position }
  let prevSpeed = agent.speed
  let maxStep = 0
  let arrived = false
  const events = []
  let lastSeq = 0
  for (let i = 0; i < 500; i++) {
    sim.step()
    const cur = sim.getVehicle('veh-1')
    if (!cur) break
    const ds = Math.hypot(cur.position.x - prevPos.x, cur.position.z - prevPos.z)
    maxStep = Math.max(maxStep, ds)
    // Kein Teleport: Weg je Takt hoechstens aus Geschwindigkeit + Beschleunigungsgrenze
    // plus kleiner Toleranz fuer die weiche Uebergangsblaende an Spurwechsel-/Knotenpunkten.
    assert.ok(ds <= prevSpeed * dt + p.maxAccel * dt + 0.35, 'Weg je Takt zu gross: ' + ds)
    const dv = cur.speed - prevSpeed
    assert.ok(dv <= p.maxAccel * dt + 1e-6, 'Beschleunigung ueber Maximum: ' + dv)
    assert.ok(dv >= -p.maxBrake * dt - 0.03, 'Verzoegerung ueber Notbremsgrenze: ' + dv)
    assert.ok(cur.speed >= 0 && cur.speed <= sim.graph.maxSpeedMps + 1e-6)
    assert.ok(cur.s >= -1e-9 && cur.s <= sim.graph.getLaneInfo(cur.laneId).length + 1e-6)
    assert.ok(Number.isFinite(cur.acceleration) && Number.isFinite(cur.braking))
    assert.ok(cur.braking >= 0)
    prevPos = { ...cur.position }
    prevSpeed = cur.speed
    for (const ev of sim.events) if (ev.seq > lastSeq) { events.push(ev); lastSeq = ev.seq }
    if (events.some(e => e.type === 'destinationReached' && e.vehicleId === 'veh-1')) { arrived = true; break }
  }
  assert.ok(arrived, 'Fahrzeug erreicht das Ziel')
  assert.ok(maxStep < 1.2, 'Bewegung bleibt stetig (max ' + maxStep.toFixed(3) + ' m/Takt)')
  const reached = events.find(e => e.type === 'destinationReached' && e.vehicleId === 'veh-1')
  assert.equal(reached.destination.laneId, 'R_MAIN_N:f0')
  // Der Wagen stand am Ziel (Parken) und hat nicht abrupt gestoppt.
  const cur = sim.getVehicle('veh-1')
  assert.ok(cur.state === TRAFFIC_STATES.PARKING || cur.parkingTimer > 0 || cur.speed < 0.5)
  assert.equal(sim.stats.collisionWarnings, 0)
  assert.equal(sim.stats.safetyClamps, 0)
})

test('Sicherheitsabstand: IDM-Car-Following haelt Abstand und verhindert Auffahren', () => {
  const sim = createSim(testNet, { seed: 4 })
  const lead = sim.spawnVehicle({
    laneId: 'R_MAIN_S:f0', s: 25, destination: { laneId: 'R_MAIN_N:f0', s: 55 }, speed: 0,
    profile: { desiredSpeedFactor: 0.72 },
  })
  const follower = sim.spawnVehicle({
    laneId: 'R_MAIN_S:f0', s: 8, destination: { laneId: 'R_MAIN_N:f0', s: 46.5 }, speed: 0,
    profile: { desiredSpeedFactor: 1.0 },
  })
  assert.ok(lead && follower)
  let minGap = Infinity
  let followedSteps = 0
  const events = []
  let lastSeq = 0
  for (let i = 0; i < Math.round(26 / sim.dt); i++) {
    sim.step()
    for (const ev of sim.events) if (ev.seq > lastSeq) { events.push(ev); lastSeq = ev.seq }
    const f = sim.getVehicle('veh-2')
    const l = sim.getVehicle('veh-1')
    if (!f || !l) continue
    if (f.laneId === l.laneId && f.s > 4 && f.s < l.s && f.leadVehicleId === 'veh-1') {
      const gap = l.s - f.s - (f.length + l.length) / 2
      if (gap < 60) followedSteps++
      // Sicherheitsabstand: nie unter Mindestabstand (kleine Regelungstoleranz).
      assert.ok(gap >= 2.0, 'Sicherheitsabstand unterschritten: ' + gap.toFixed(3) + ' m bei t=' + sim.time.toFixed(2))
      assert.ok(gap <= 40, 'Fahrzeug folgt tatsaechlich (Abstand ' + gap.toFixed(1) + ')')
      if (gap < minGap) minGap = gap
      if (gap < 6) assert.ok(f.gapToLead <= gap + 0.6, 'gapToLead wird gemeldet')
      if (gap < 10) assert.ok(f.acceleration <= 0.6, 'Folgefahrzeug bremst bei kleinem Abstand statt zu beschleunigen')
      if (gap < 4.5) assert.ok(f.speed <= l.speed + 1.0, 'Folgefahrzeug passt Geschwindigkeit an')
    }
  }
  assert.ok(followedSteps > 20, 'Folgesituation wurde durchfahren')
  assert.ok(minGap < 8 && minGap >= 2.0, 'Mindestabstand lag im Regelbereich: ' + minGap.toFixed(2))
  assert.equal(sim.stats.collisionWarnings, 0)
  assert.equal(sim.stats.safetyClamps, 0)
  const reachedFollower = events.some(e => e.type === 'destinationReached' && e.vehicleId === 'veh-2')
  assert.ok(reachedFollower, 'Folgefahrzeug erreicht sein Ziel hinter dem Vordermann')
})

test('Spurwechsel: rechtzeitige Einordnung vor der Kreuzung und Sicherheitspruefung', () => {
  const sim = createSim(testNet, { seed: 9 })
  const agent = sim.spawnVehicle({ laneId: 'R_MAIN_S:f0', s: 5, destination: 'R_MAIN_E:f1', speed: 5 })
  assert.ok(agent)
  const route0 = agent.route
  assert.equal(route0.laneChanges, 1)
  assert.ok(route0.laneIds.includes('R_MAIN_S:f1'))
  const lcEdgeIdx = route0.edges.findIndex(e => e.kind === 'laneChange')
  const firstInternalIdx = route0.edges.findIndex(e => e.targetIsInternal)
  assert.ok(lcEdgeIdx >= 0 && lcEdgeIdx < firstInternalIdx, 'Spurwechsel liegt vor der Kreuzung')

  let lcStart = null
  let lcDone = null
  let entered = null
  let reached = null
  let sawChanging = false
  const startedEvents = []
  let prevPos = { ...agent.position }
  let prevSpeed = agent.speed
  let maxStep = 0
  for (let i = 0; i < Math.round(22 / sim.dt); i++) {
    sim.step()
    const a = sim.getVehicle('veh-1')
    if (!a) break
    const stepNow = Math.hypot(a.position.x - prevPos.x, a.position.z - prevPos.z)
    maxStep = Math.max(maxStep, stepNow)
    if (a.state === TRAFFIC_STATES.CHANGING_LANE) sawChanging = true
    if (a.laneChange) {
      const fromLane = sim.graph.getLane(a.laneChange.fromLaneId)
      const toLane = sim.graph.getLane(a.laneChange.toLaneId)
      assert.equal(fromLane.isInternal, false, 'Spurwechsel nie von interner Spur')
      assert.equal(toLane.isInternal, false, 'Spurwechsel nie auf interne Spur')
      assert.ok(sim.graph.getLaneInfo(fromLane.id).length >= 30, 'nur von ausreichend langen Spuren')
      assert.equal(fromLane.roadId, toLane.roadId)
      assert.equal(Math.abs(fromLane.index - toLane.index), 1)
      const lineStopS = sim.graph.getLaneInfo(fromLane.id).length - a.params.stopMargin - a.length / 2
      assert.ok(a.laneChange.startS + a.laneChange.distance <= lineStopS + 1e-6,
        'Spurwechsel startet frueh genug fuer die gesamte Blendstrecke')
      assert.ok(a.laneChange.progress <= a.laneChange.distance + 1e-6,
        'laterale Blendstrecke wird nicht ueberschritten')
      const stepDx = a.position.x - prevPos.x, stepDz = a.position.z - prevPos.z
      const stepDist = Math.hypot(stepDx, stepDz)
      assert.ok(stepDist <= prevSpeed * sim.dt + DEFAULT_AGENT_PARAMS.maxAccel * sim.dt + 0.35,
        'kein Positionssprung beim Spurwechsel: ' + stepDist.toFixed(3))
    }
    prevPos = { ...a.position }
    prevSpeed = a.speed
    for (const ev of sim.events) {
      if (ev.seq <= sim.eventSeq && ev.vehicleId !== 'veh-1') continue
      if (ev.type === 'laneChangeStarted' && !lcStart) lcStart = { ...ev }
      if (ev.type === 'laneChangeCompleted' && !lcDone) lcDone = { ...ev }
      if (ev.type === 'intersectionEntered' && !entered) entered = { ...ev }
      if (ev.type === 'destinationReached' && !reached) reached = { ...ev }
    }
    for (const ev of sim.events) {
      if (ev.type === 'laneChangeStarted' && !startedEvents.some(e => e.seq === ev.seq)) startedEvents.push(ev)
    }
    if (reached) break
  }
  assert.ok(lcStart && lcDone)
  assert.equal(lcStart.fromLaneId, 'R_MAIN_S:f0')
  assert.equal(lcStart.toLaneId, 'R_MAIN_S:f1')
  assert.equal(lcDone.toLaneId, 'R_MAIN_S:f1')
  assert.ok(sawChanging, 'Zustand ChangingLane wurde angenommen')
  assert.ok(entered, 'Kreuzung wurde erreicht')
  assert.ok(lcDone.time < entered.time, 'Spurwechsel vor der Kreuzung abgeschlossen')
  assert.equal(entered.maneuver, 'right')
  assert.ok(reached)
  assert.equal(reached.destination.laneId, 'R_MAIN_E:f1')
  assert.equal(sim.stats.laneChangesCompleted, sim.stats.laneChangesStarted)
  assert.ok(startedEvents.length >= 1)
  assert.ok(maxStep < 1.2, 'Bewegung auch beim Spurwechsel stetig (max ' + maxStep.toFixed(3) + ' m/Takt)')
  assert.equal(sim.stats.collisionWarnings, 0)

  // Sicherheitspruefung: neben einem stehenden Fahrzeug auf der Zielspur
  // startet kein Spurwechsel; erst mit ausreichendem Abstand wird gewechselt.
  const sim2 = createSim(testNet, { seed: 22 })
  const lead = sim2.spawnVehicle({ laneId: 'R_ONEWAY:f1', s: 8, destination: { laneId: 'R_ONEWAY:f1', s: 44 }, speed: 0 })
  const fol = sim2.spawnVehicle({ laneId: 'R_ONEWAY:f0', s: 8, destination: { laneId: 'R_ONEWAY:f1', s: 44 }, speed: 0 })
  lead.parkingTimer = 30
  let earlyBlockedByLead = false
  let firstStart = null
  let changeEvents = 0
  for (let i = 0; i < Math.round(12 / sim2.dt); i++) {
    sim2.step()
    const f = sim2.getVehicle('veh-2')
    const l = sim2.getVehicle('veh-1')
    if (!firstStart && f.laneChange) {
      firstStart = { time: sim2.time, gap: f.s - l.s - (f.length + l.length) / 2, laneId: f.laneId }
    }
    if (!firstStart) {
      if (f.waitingFor.includes('veh-1')) earlyBlockedByLead = true
      assert.equal(f.laneChange, null, 'kein Spurwechsel neben dem Fahrzeug')
    }
  }
  assert.ok(earlyBlockedByLead, 'Fahrzeug wartet auf freien Zielspurbereich')
  assert.ok(firstStart, 'spaeterer Spurwechsel moeglich')
  assert.equal(firstStart.laneId, 'R_ONEWAY:f0')
  assert.ok(firstStart.gap >= DEFAULT_AGENT_PARAMS.minGap, 'Sicherheitsabstand beim Start: ' + firstStart.gap.toFixed(2))
  assert.ok(changeEvents === 0)
  const cur = sim2.getVehicle('veh-2')
  assert.equal(cur.laneId, 'R_ONEWAY:f1')
  assert.ok(sim2.stats.laneChangesStarted >= 1)
  assert.equal(sim2.stats.collisionWarnings, 0)
  assert.equal(sim2.stats.safetyClamps, 0)
})

test('Abbiegen: links, rechts und geradeaus mit korrekten Manoevern und Zustaenden', () => {
  const cases = [
    { label: 'links', start: 'R_MAIN_S:f0', dest: 'R_T_E:r0', maneuver: 'left', turnKey: 'left', seesTurning: true },
    { label: 'rechts', start: 'R_MAIN_S:f1', dest: 'R_MAIN_E:f1', maneuver: 'right', turnKey: 'right', seesTurning: true },
    { label: 'geradeaus', start: 'R_MAIN_S:f0', dest: 'R_MAIN_N:f0', maneuver: 'straight', turnKey: 'straight', seesTurning: false },
  ]
  for (const c of cases) {
    const sim = createSim(testNet, { seed: 8 })
    const agent = sim.spawnVehicle({ laneId: c.start, s: 8, destination: c.dest, speed: 5 })
    assert.ok(agent, c.label + ': Spawn')
    assert.equal(agent.route.turns[c.turnKey], 1, c.label + ': Routenmanoever')
    const { seenStates, events } = runSimulation(sim, 25)
    const entered = eventsOfType(events, 'intersectionEntered', 'veh-1')
    assert.ok(entered.length >= 1, c.label + ': Kreuzung eingefahren')
    assert.equal(entered[0].intersectionId, 'IX_J4')
    assert.equal(entered[0].maneuver, c.maneuver)
    assert.ok(entered[0].toLaneId.startsWith('IX_J4:'), c.label + ': interne Spur')
    assert.ok(eventsOfType(events, 'intersectionExited', 'veh-1').length >= 1)
    const reached = eventsOfType(events, 'destinationReached', 'veh-1')
    assert.ok(reached.length >= 1, c.label + ': Ziel erreicht')
    assert.equal(reached[0].destination.laneId, c.dest)
    if (c.seesTurning) {
      assert.ok(seenStates.has(TRAFFIC_STATES.TURNING), c.label + ': Zustand Turning')
    }
    assert.equal(sim.stats.collisionWarnings, 0)
    assert.equal(sim.stats.safetyClamps, 0)
  }
})

test('Einbahnstrasse: Route und Fahrt nur in erlaubter Richtung', () => {
  const sim = createSim(testNet, { seed: 8 })
  const agent = sim.spawnVehicle({ laneId: 'R_MAIN_S:f0', s: 8, destination: { laneId: 'R_ONEWAY:f1', s: 20 }, speed: 5 })
  assert.ok(agent)
  const route = agent.route
  assert.equal(route.laneIds[route.laneIds.length - 1], 'R_ONEWAY:f1')
  const oneWayIds = route.laneIds.filter(id => sim.graph.getLane(id).roadId === 'R_ONEWAY')
  assert.ok(oneWayIds.length >= 1)
  assert.ok(oneWayIds.every(id => sim.graph.getLane(id).travel === 'forward'))
  assert.ok(route.laneIds.every(id => !/^R_ONEWAY:r/.test(id)))
  assert.ok(route.turns.left >= 1 && route.turns.right >= 1, 'Route nutzt J4 und die T-Kreuzung JT')
  let reachedOneWay = false
  let wrongWay = false
  const { seenStates, events } = runSimulation(sim, 35, s => {
    const a = s.getVehicle('veh-1')
    if (!a) return
    if (a.laneId.startsWith('R_ONEWAY:')) {
      reachedOneWay = true
      if (!/^R_ONEWAY:f[01]$/.test(a.laneId)) wrongWay = true
    }
  })
  assert.ok(reachedOneWay, 'Fahrzeug befaehrt die Einbahn in Vorwaertsrichtung')
  assert.equal(wrongWay, false)
  const reached = eventsOfType(events, 'destinationReached', 'veh-1')
  assert.ok(reached.some(e => e.destination.laneId === 'R_ONEWAY:f1'))
  assert.ok(seenStates.has(TRAFFIC_STATES.DRIVING))
  assert.equal(sim.stats.collisionWarnings, 0)

  // Keine Route gegen die Einbahnrichtung / in nicht existierende Rueckwaertsspuren.
  const sim2 = createSim(testNet, { seed: 8 })
  const wrong = sim2.spawnVehicle({ laneId: 'R_ONEWAY:f0', s: 8, destination: { laneId: 'R_MAIN_S:f0', s: 20 } })
  assert.equal(wrong, null, 'von der Einbahn-Sackgasse fuehrt kein Weg zurueck')
  assert.ok(sim2.events.some(e => e.type === 'destinationUnreachable' && e.vehicleId === null || e.type === 'destinationUnreachable'))
  assert.equal(sim2.stats.destinationsFailed, 1)
  const reverse = sim2.spawnVehicle({ laneId: 'R_MAIN_S:f0', s: 8, destination: { laneId: 'R_ONEWAY:r0', s: 10 } })
  assert.equal(reverse, null, 'Rueckwaertsspur der Einbahn existiert nicht')
})

test('Mehrere Ebenen: Rampe, Ebenenwechsel und Zustaende EnteringRamp/LeavingRamp', () => {
  const sim = createSim(testNet, { seed: 7 })
  const agent = sim.spawnVehicle({ laneId: 'R_RAMP:r0', s: 5, destination: { laneId: 'R_UPPER:f0', s: 40 }, speed: 6 })
  assert.ok(agent)
  assert.equal(agent.layer, 0)
  assert.equal(sim.graph.getLane('R_UPPER:f0').layer, 1)
  assert.equal(agent.destination.layer, 1, 'Ziel auf anderer Ebene wird erkannt')
  assert.equal(agent.targetLaneId, 'R_UPPER:f0')
  assert.equal(agent.route.layerTransitions, 1)
  assert.equal(agent.route.layerChange, true)
  assert.deepEqual(agent.route.layers, [0, 1])
  let sawUpper = false
  let maxLayer = 0
  const { seenStates, events } = runSimulation(sim, 30, s => {
    const a = s.getVehicle('veh-1')
    if (!a) return
    if (a.layer > maxLayer) maxLayer = a.layer
    if (a.laneId === 'R_UPPER:f0' && a.layer === 1) sawUpper = true
  })
  assert.ok(sawUpper, 'Fahrzeug faehrt auf Ebene 1')
  assert.equal(maxLayer, 1)
  assert.ok(seenStates.has(TRAFFIC_STATES.ENTERING_RAMP), 'Zustand EnteringRamp')
  assert.ok(seenStates.has(TRAFFIC_STATES.LEAVING_RAMP), 'Zustand LeavingRamp')
  assert.ok(seenStates.has(TRAFFIC_STATES.PARKING), 'Ziel auf oberer Ebene wird angefahren')
  const lt = eventsOfType(events, 'layerTransition', 'veh-1')
  assert.equal(lt.length, 1)
  assert.equal(lt[0].fromLaneId, 'R_RAMP:r0')
  assert.equal(lt[0].toLaneId, 'R_UPPER:f0')
  assert.equal(lt[0].fromLayer, 0)
  assert.equal(lt[0].toLayer, 1)
  const reached = eventsOfType(events, 'destinationReached', 'veh-1')
  assert.ok(reached.some(e => e.destination.laneId === 'R_UPPER:f0' && e.destination.layer === 1))
  const removed = eventsOfType(events, 'vehicleRemoved', 'veh-1')
  assert.ok(removed.some(e => e.reason === 'parkingComplete'), 'altes Fahrzeug wird am Ziel entfernt')
  const newSpawn = events.find(e => e.type === 'vehicleSpawned' && e.replacementFor === 'veh-1')
  assert.ok(newSpawn && newSpawn.vehicleId !== 'veh-1', 'neues Fahrzeug mit neuer ID startet neue Fahrt')
  const cur = sim.getVehicle(newSpawn.vehicleId)
  assert.ok(cur && cur.tripCount === 1)
  assert.equal(cur.layer, 0, 'neue Fahrt startet wieder auf Ebene 0')
  assert.equal(sim.getVehicle('veh-1'), null)
  assert.ok(sim.stats.layerTransitions >= 1)
  assert.equal(sim.stats.collisionWarnings, 0)
  assert.equal(sim.stats.safetyClamps, 0)
})

test('Ampelschnittstelle: Rot Haltelinie, Hook-Aufrufe, Gruen Weiterfahrt', () => {
  class SpySignalProvider extends StaticSignalProvider {
    constructor(initial) {
      super(initial)
      this.prepared = []
      this.waitingCalls = []
      this.passedCalls = []
      this.resetCalls = 0
    }
    prepare(world) { this.prepared.push(world) }
    onVehicleWaiting(vehicleId, intersectionId, laneId, time) { this.waitingCalls.push({ vehicleId, intersectionId, laneId, time }) }
    onVehiclePassed(vehicleId, intersectionId, laneId, time) { this.passedCalls.push({ vehicleId, intersectionId, laneId, time }) }
    reset() { this.resetCalls++ }
  }
  const provider = new SpySignalProvider({ IX_J4: { 'R_MAIN_S:f0': 'red' } })
  const sim = createSim(testNet, { seed: 10, signalProvider: provider })
  const agent = sim.spawnVehicle({ laneId: 'R_MAIN_S:f0', s: 5, destination: 'R_MAIN_N:f0', speed: 6 })
  assert.equal(provider.prepared.length, 1, 'Provider wird einmal vorbereitet')
  assert.ok(provider.prepared[0].controller === sim.controller)
  const lineCenter = lineCenterFor(sim, 'R_MAIN_S:f0', agent.length)
  const redRun = runSimulation(sim, 16)
  const cur = sim.getVehicle('veh-1')
  assert.equal(cur.state, TRAFFIC_STATES.WAITING_AT_TRAFFIC_LIGHT)
  assert.ok(cur.speed < 0.05, 'Fahrzeug steht an der Haltelinie')
  assert.ok(Math.abs(cur.s - lineCenter) < 0.6, 'Halt an der Haltelinie statt dahinter: ' + cur.s.toFixed(2) + ' vs ' + lineCenter.toFixed(2))
  assert.equal(sim.stats.intersectionEntries, 0)
  assert.ok(sim.controller.stats.signalStops >= 1)
  assert.equal(sim.controller.stats.yellowStops, 0)
  assert.ok(provider.waitingCalls.length >= 1)
  assert.equal(provider.waitingCalls[0].vehicleId, 'veh-1')
  assert.equal(provider.waitingCalls[0].intersectionId, 'IX_J4')
  assert.equal(provider.waitingCalls[0].laneId, 'R_MAIN_S:f0')
  assert.ok(redRun.seenStates.has(TRAFFIC_STATES.WAITING_AT_TRAFFIC_LIGHT))
  assert.ok(redRun.seenStates.has(TRAFFIC_STATES.APPROACHING_INTERSECTION))
  assert.equal(cur.blockedFlag, false, 'Rote Ampel ist kein Deadlock')
  assert.equal(eventsOfType(redRun.events, 'vehicleBlocked', 'veh-1').length, 0)

  provider.setState('IX_J4', 'R_MAIN_S:f0', 'green')
  const greenRun = runSimulation(sim, 20)
  const entered = eventsOfType(greenRun.events, 'intersectionEntered', 'veh-1')
  assert.ok(entered.length >= 1, 'bei Gruen faehrt das Fahrzeug an')
  assert.equal(entered[0].intersectionId, 'IX_J4')
  assert.ok(eventsOfType(greenRun.events, 'intersectionExited', 'veh-1').length >= 1)
  assert.ok(provider.passedCalls.length >= 1, 'onVehiclePassed wird nach dem Passieren gerufen')
  assert.equal(provider.passedCalls[0].vehicleId, 'veh-1')
  assert.equal(sim.stats.intersectionEntries >= 1, true)
  assert.ok(greenRun.seenStates.has(TRAFFIC_STATES.DRIVING))
  assert.ok(sim.stats.collisionWarnings === 0 && sim.stats.safetyClamps === 0)
})

test('Kreuzung: Vorfahrt/Konfliktbereiche und Platz hinter der Kreuzung', () => {
  // 1) Zwei Fahrzeuge kreuzen sich an einer fourWay-Kreuzung (beide geradeaus).
  const net = buildLatticeNetwork()
  const sim = createSim(net, { seed: 5 })
  const a = sim.spawnVehicle({ laneId: 'H01:f0', s: 104, destination: 'SE1:f0', speed: 8, profile: { desiredSpeedFactor: 0.95 } })
  const b = sim.spawnVehicle({ laneId: 'V10:f0', s: 104, destination: 'V11:f0', speed: 8, profile: { desiredSpeedFactor: 0.95 } })
  assert.ok(a && b)
  assert.equal(a.route.edges.some(e => e.maneuver === 'straight'), true)
  assert.equal(b.route.edges.some(e => e.maneuver === 'straight'), true)
  let sawWaiting = false
  const { seenStates, events } = runSimulation(sim, 14, s => {
    for (const ag of s.agents) {
      if (ag.state === TRAFFIC_STATES.YIELDING && ag.speed < 0.2) sawWaiting = true
    }
  })
  const entries = eventsOfType(events, 'intersectionEntered').filter(e => e.intersectionId === 'IX_N11')
  const exits = eventsOfType(events, 'intersectionExited').filter(e => e.intersectionId === 'IX_N11')
  assert.equal(entries.length, 2, 'beide Fahrzeuge passieren die Kreuzung')
  assert.equal(exits.length, 2)
  assert.ok(sawWaiting, 'ein Fahrzeug wartet an der Haltelinie')
  assert.ok(seenStates.has(TRAFFIC_STATES.YIELDING))
  const intervals = entries.map(e => {
    const out = exits.find(x => x.vehicleId === e.vehicleId && x.time >= e.time)
    assert.ok(out, 'Ausfahrt fuer ' + e.vehicleId)
    return { id: e.vehicleId, enter: e.time, exit: out.time }
  }).sort((x, y) => x.enter - y.enter)
  assert.ok(intervals[1].enter >= intervals[0].exit - 1e-6,
    'Konfliktbereich nicht gleichzeitig belegt: ' + JSON.stringify(intervals))
  assert.ok(intervals[1].enter - intervals[0].exit < 4, 'Wartezeit bleibt begrenzt')
  assert.ok(sim.controller.stats.grants >= 2)
  assert.equal(sim.stats.collisionWarnings, 0)
  assert.equal(sim.stats.safetyClamps, 0)

  // 2) Blockierte Ausfahrt: kein Einfahren, wenn hinter der Kreuzung kein Platz ist.
  const sim2 = createSim(testNet, { seed: 23, traffic: { blockedThreshold: 3, blockedRerouteCooldown: 2, blockedGiveUpTime: 30 } })
  const blocker = sim2.spawnVehicle({ laneId: 'R_MAIN_N:f1', s: 5, destination: { laneId: 'R_MAIN_N:f1', s: 40 }, speed: 0 })
  const follower = sim2.spawnVehicle({ laneId: 'R_MAIN_S:f0', s: 8, destination: { laneId: 'R_MAIN_N:f1', s: 30 }, speed: 0 })
  assert.ok(blocker && follower)
  blocker.parkingTimer = 40
  let sawYieldAtLine = false
  let minSpeedWhileYielding = Infinity
  const run2 = runSimulation(sim2, 22, (s, fresh) => {
    const f = s.getVehicle('veh-2')
    if (!f) return
    if (f.state === TRAFFIC_STATES.YIELDING && f.stopReason === 'downstreamBlocked') {
      sawYieldAtLine = true
      minSpeedWhileYielding = Math.min(minSpeedWhileYielding, f.speed)
      assert.ok(f.s <= lineCenterFor(s, f.laneId, f.length) + 0.35, 'wartet vor der Haltelinie')
    }
  })
  assert.ok(sawYieldAtLine, 'Ausfahrt wird als blockiert erkannt und Vorfahrt gewaehrt')
  assert.ok(minSpeedWhileYielding < 0.2, 'Fahrzeug stoppt vor der Kreuzung')
  const blockedEv = eventsOfType(run2.events, 'vehicleBlocked', 'veh-2')
  assert.ok(blockedEv.length >= 1)
  assert.equal(blockedEv[0].reason, 'downstreamBlocked')
  assert.equal(blockedEv[0].stopReason, 'downstreamBlocked')
  assert.ok(blockedEv[0].blockedBy.includes('veh-1'), 'Blockierer wird gemeldet: ' + JSON.stringify(blockedEv[0].blockedBy))
  assert.equal(eventsOfType(run2.events, 'intersectionEntered', 'veh-2').length, 0, 'keine Einfahrt ohne Platz')
  assert.ok(sim2.stats.downstreamBlockedEvents >= 1)
  assert.ok(run2.seenStates.has(TRAFFIC_STATES.BLOCKED))
  assert.equal(sim2.stats.collisionWarnings, 0)
  assert.equal(sim2.stats.safetyClamps, 0)
})

test('Stau: Blockade hinter stehendem Fahrzeug erkennen, melden und aufloesen', () => {
  const sim = createSim(testNet, {
    seed: 12, traffic: { blockedThreshold: 3, blockedRerouteCooldown: 2, blockedGiveUpTime: 12 },
  })
  const lead = sim.spawnVehicle({ laneId: 'R_MAIN_S:f0', s: 34, destination: { laneId: 'R_MAIN_N:f0', s: 30 }, speed: 0 })
  const follower = sim.spawnVehicle({ laneId: 'R_MAIN_S:f0', s: 15, destination: { laneId: 'R_MAIN_N:f0', s: 30 }, speed: 0 })
  assert.ok(lead && follower)
  lead.parkingTimer = 30
  let minGap = Infinity
  const { seenStates, events } = runSimulation(sim, 32, s => {
    const f = s.getVehicle('veh-2')
    const l = s.getVehicle('veh-1')
    if (!f || !l) return
    if (l.laneId === f.laneId && f.s > 10 && f.s < l.s) {
      const gap = l.s - f.s - (f.length + l.length) / 2
      if (gap < minGap) minGap = gap
    }
  })
  assert.ok(minGap >= 2.0, 'Fahrzeug faehrt nicht in den Stehenden hinein: ' + minGap.toFixed(2))
  assert.ok(seenStates.has(TRAFFIC_STATES.BLOCKED), 'Zustand Blocked wird angenommen')
  const blocked = eventsOfType(events, 'vehicleBlocked', 'veh-2')
  assert.ok(blocked.length >= 1)
  assert.equal(blocked[0].reason, 'leaderStopped')
  assert.ok(blocked[0].blockedBy.includes('veh-1'))
  assert.equal(blocked[0].laneId, 'R_MAIN_S:f0')
  const failed = eventsOfType(events, 'rerouteFailed', 'veh-2')
  assert.ok(failed.length >= 1, 'Neuberechnung wird versucht und begrenzt')
  assert.ok(eventsOfType(events, 'vehicleBlocked', 'veh-2').length <= sim.options.blockedMaxReroutes + 1)
  const removed = eventsOfType(events, 'vehicleRemoved', 'veh-2')
  assert.ok(removed.some(e => e.reason === 'blockedTimeout'), 'dauerhaft blockiertes Fahrzeug wird am Ort entfernt')
  const newSpawn = events.find(e => e.type === 'vehicleSpawned' && e.replacementFor === 'veh-2')
  assert.ok(newSpawn && newSpawn.vehicleId !== 'veh-2', 'Ersatzfahrzeug hat eine neue ID')
  const cur = sim.getVehicle(newSpawn.vehicleId)
  assert.ok(cur && cur.blockedFlag === false)
  assert.equal(sim.getVehicle('veh-2'), null)
  assert.ok(sim.stats.collisionWarnings === 0)
  assert.equal(sim.agents.length, 2)
  assert.equal(sim.stats.removed, 0)
  assert.equal(sim.stats.collisionWarnings, 0)
  assert.equal(sim.stats.safetyClamps, 0)
})

test('Stau: erfolgreiche Ausweichroute um eine blockierte Ausfahrt', () => {
  const net = buildLatticeNetwork()
  const sim = createSim(net, {
    seed: 3, traffic: { blockedThreshold: 3, blockedRerouteCooldown: 2 },
  })
  const lead = sim.spawnVehicle({ laneId: 'H11:f0', s: 6, destination: { laneId: 'H11:f0', s: 100 }, speed: 0 })
  const follower = sim.spawnVehicle({ laneId: 'H01:f0', s: 20, destination: { laneId: 'SE1:f0', s: 50 }, speed: 0 })
  assert.ok(lead && follower)
  lead.parkingTimer = 40
  const originalRoute = follower.route.laneIds.join('>')
  let routeAfter = null
  let balancedAfter = false
  const { events } = runSimulation(sim, 45, s => {
    const f = s.getVehicle('veh-2')
    if (!f) return
    if (!routeAfter && s.stats.reroutes >= 1) routeAfter = f.route.laneIds.join('>')
    if (routeAfter && !f.blockedFlag) balancedAfter = true
  })
  const blocked = eventsOfType(events, 'vehicleBlocked', 'veh-2')
  assert.ok(blocked.length >= 1)
  assert.equal(blocked[0].reason, 'downstreamBlocked')
  const reroute = eventsOfType(events, 'reroute', 'veh-2')
  assert.ok(reroute.length >= 1, 'neue Route wird berechnet')
  assert.equal(reroute[0].reason, 'blocked')
  assert.ok(routeAfter && routeAfter !== originalRoute, 'Route wurde tatsaechlich geaendert')
  assert.ok(!routeAfter.includes('H11:f0'), 'blockierte Ausfahrt wird umfahren')
  assert.ok(eventsOfType(events, 'blockedRecovered', 'veh-2').length >= 1, 'Blockade gilt nach dem Ausweichen als geloest')
  assert.ok(balancedAfter)
  const cur = sim.getVehicle('veh-2')
  assert.ok(cur)
  assert.notEqual(cur.laneId, 'H01:f0')
  assert.equal(cur.laneId.includes('IX_N11'), false)
  assert.ok(cur.distanceTravelled > 150, 'Fahrzeug setzt die Fahrt auf der Ausweichroute fort (' + cur.distanceTravelled.toFixed(0) + ' m)')
  assert.equal(cur.destination.laneId, 'SE1:f0')
  assert.equal(sim.stats.reroutes >= 1, true)
  assert.equal(sim.stats.collisionWarnings, 0)
  assert.equal(sim.stats.safetyClamps, 0)
})

test('Deadlock: gegenseitige Spurwechsel-Blockade wird erkannt und aufgeloest', () => {
  const sim = createSim(testNet, {
    seed: 13,
    traffic: { blockedThreshold: 3, blockedRerouteCooldown: 2, blockedGiveUpTime: 12, deadlockCooldown: 2 },
  })
  const prof = {
    params: { maxAccel: 2.0, comfortBrake: 2.6, maxBrake: 7.5, minGap: 2.4, timeHeadway: 1.35, laneChangeCooldown: 1.2 },
    desiredSpeedFactor: 0.9,
  }
  const v1 = sim.spawnVehicle({ laneId: 'R_ONEWAY:f0', s: 8, destination: { laneId: 'R_ONEWAY:f1', s: 44 }, profile: prof, speed: 0 })
  const v2 = sim.spawnVehicle({ laneId: 'R_ONEWAY:f1', s: 8, destination: { laneId: 'R_ONEWAY:f0', s: 44 }, profile: prof, speed: 0 })
  assert.ok(v1 && v2)
  assert.equal(v1.route.edges[0].kind, 'laneChange')
  assert.equal(v2.route.edges[0].kind, 'laneChange')
  let maxPairStep = 0
  let prev = null
  const { seenStates, events } = runSimulation(sim, 35, s => {
    const a = s.getVehicle('veh-1')
    const b = s.getVehicle('veh-2')
    if (a && b) {
      // Nur auf derselben Spur (oder gemeinsamer Zielspur eines Spurwechsels) ist ein Laengenvergleich sinnvoll.
      const sameLane = a.laneId === b.laneId || (a.laneChange && a.laneChange.toLaneId === b.laneChange?.toLaneId)
      if (sameLane && prev && prev.sameLane) {
        const gap = Math.abs(a.s - b.s) - (a.length + b.length) / 2
        assert.ok(gap >= -0.05, 'keine Ueberlappung waehrend der Blockade: ' + gap.toFixed(3))
      }
      prev = { sameLane }
    }
    if (a && b && Math.max(a.speed, b.speed) > maxPairStep) maxPairStep = Math.max(a.speed, b.speed)
  })
  const missed = eventsOfType(events, 'laneChangeMissed')
  assert.ok(missed.some(e => e.vehicleId === 'veh-1'))
  assert.ok(missed.some(e => e.vehicleId === 'veh-2'))
  const detected = eventsOfType(events, 'deadlockDetected')
  assert.ok(detected.length >= 1, 'Warte-Zyklus wird erkannt')
  assert.ok(detected[0].time > 5, 'kein falscher Deadlock beim Anfahren (t=' + detected[0].time + ')')
  assert.ok(detected[0].vehicles.includes('veh-1') && detected[0].vehicles.includes('veh-2'))
  const resolved = eventsOfType(events, 'deadlockResolved')
  assert.ok(resolved.length >= 1)
  assert.equal(resolved[0].method, 'replace', 'Opfer wird kontrolliert ersetzt (kein Teleport)')
  assert.equal(resolved[0].vehicleId, 'veh-2', 'deterministisches Opfer (groesste ID)')
  assert.ok(sim.stats.deadlocksDetected >= 1)
  assert.ok(sim.stats.deadlocksResolved >= 1)
  assert.ok(sim.stats.missedLaneChanges >= 2)
  assert.ok(seenStates.has(TRAFFIC_STATES.BLOCKED))
  assert.ok(seenStates.has(TRAFFIC_STATES.YIELDING))
  assert.ok(events.some(e => e.type === 'vehicleRemoved' && e.vehicleId === 'veh-2' && e.reason === 'deadlock'), 'Opfer wird am Ort entfernt')
  const replacement = events.find(e => e.type === 'vehicleSpawned' && e.replacementFor === 'veh-2')
  assert.ok(replacement && replacement.vehicleId !== 'veh-2', 'neues Fahrzeug mit neuer ID startet')
  assert.equal(sim.agents.length, 2)
  assert.ok(sim.agents.every(a => Number.isFinite(a.position.x) && a.destination), 'beide aktiven Agenten fahren weiter')
  assert.equal(sim.getVehicle('veh-2'), null, 'alte ID ist nicht mehr aktiv')
  assert.equal(sim.stats.removed, 0)
  assert.equal(sim.stats.collisionWarnings, 0)
  assert.equal(sim.stats.safetyClamps, 0)
})

test('Spurwechsel: gleichzeitiger Merge von beiden Seiten in dieselbe Zielspur', () => {
  const sim = createSim(city, { seed: 5 })
  // Mehrspurige Hauptstrasse mit drei Spuren je Richtung und Spurwechselkanten suchen.
  const g = sim.graph
  const road = city.network.getAllRoads().find(r => {
    if (r.laneCount < 6) return false
    const lanes = ['f0', 'f1', 'f2'].map(sfx => r.id + ':' + sfx)
    if (!lanes.every(id => g.laneById.has(id) && g.getLaneInfo(id).length >= 34)) return false
    const hasChange = (a, b) => g.getEdges(a).some(e => e.kind === 'laneChange' && e.toLaneId === b)
    return hasChange(lanes[0], lanes[1]) && hasChange(lanes[2], lanes[1])
  })
  assert.ok(road, 'keine geeignete mehrspurige Hauptstrasse gefunden')
  const startLanes = [road.id + ':f0', road.id + ':f2']
  const targetLane = road.id + ':f1'
  const targetInfo = g.getLaneInfo(targetLane)
  const destination = { laneId: targetLane, s: Math.min(25, targetInfo.length - 2) }
  const left = sim.spawnVehicle({ laneId: startLanes[0], s: 8, destination, speed: 4 })
  const right = sim.spawnVehicle({ laneId: startLanes[1], s: 8, destination, speed: 4 })
  assert.ok(left && right)
  assert.deepEqual(left.route.laneIds.slice(0, 2), [startLanes[0], targetLane])
  assert.deepEqual(right.route.laneIds.slice(0, 2), [startLanes[1], targetLane])

  let bothMergingSameStep = 0
  const prevPos = new Map()
  let maxStep = 0
  const { events } = runSimulation(sim, 16, s => {
    for (const a of s.agents) {
      const p = prevPos.get(a.id)
      if (p) {
        const d = Math.hypot(a.position.x - p.x, a.position.z - p.z)
        if (d > maxStep) maxStep = d
      }
      prevPos.set(a.id, { ...a.position })
    }
    const a = s.getVehicle('veh-1')
    const b = s.getVehicle('veh-2')
    if (a && b && a.laneChange && b.laneChange && a.laneChange.toLaneId === b.laneChange.toLaneId) bothMergingSameStep++
  })
  assert.equal(bothMergingSameStep, 0, 'nie zwei gleichzeitige Merges in dieselbe Zielspur')
  assert.equal(eventsOfType(events, 'deadlockDetected').length, 0)
  assert.equal(eventsOfType(events, 'deadlockResolved').length, 0)
  assert.equal(sim.stats.blockedEvents, 0)
  assert.ok(sim.stats.laneChangesStarted >= 1)
  assert.ok(sim.stats.laneChangesCompleted >= 1)
  const done = eventsOfType(events, 'laneChangeCompleted')
  const merged = done.filter(e => e.toLaneId === targetLane && (e.vehicleId === 'veh-1' || e.vehicleId === 'veh-2'))
  // Auf der langen 6-spurigen Hauptachse koennen beide nacheinander sicher
  // einordnen; entscheidend ist, dass sie nie gleichzeitig in dieselbe Spur
  // starten (bothMergingSameStep === 0).
  assert.ok(merged.length >= 1, 'ein Fahrzeug wechselt sicher auf die Zielspur')
  assert.ok(merged.length <= 2, 'hoechstens die beiden gestarteten Fahrzeuge wechseln auf die Zielspur')
  // Der zweite Wagen wartet sicher, verpasst den Wechsel notfalls und faehrt
  // auf einer neuen Route weiter (kein Dauerstillstand, kein unkontrolliertes Mergen).
  const missed = eventsOfType(events, 'laneChangeMissed')
  assert.ok(missed.length >= 1 || merged.length === 2)
  assert.ok(sim.stats.reroutes >= 1 || merged.length === 2)
  assert.ok(sim.agents.every(a => a.distanceTravelled > 20), 'beide Fahrzeuge fahren weiter')
  assert.ok(maxStep < 1.2, 'keine Positionsspruenge beim Mergen: ' + maxStep.toFixed(3))
  assert.equal(sim.stats.collisionWarnings, 0)
  assert.equal(sim.stats.safetyClamps, 0)
  assert.equal(sim.agents.length, 2)
})

test('Rampe: blockierte Ausfahrt wird erkannt, gemeldet und nicht angefahren', () => {
  const sim = createSim(testNet, {
    seed: 31, traffic: { blockedThreshold: 2, blockedRerouteCooldown: 1, blockedGiveUpTime: 30 },
  })
  const blocker = sim.spawnVehicle({ laneId: 'R_UPPER:f0', s: 4, destination: { laneId: 'R_UPPER:f0', s: 40 }, speed: 0 })
  const follower = sim.spawnVehicle({ laneId: 'R_RAMP:r0', s: 4, destination: { laneId: 'R_UPPER:f0', s: 40 }, speed: 4 })
  assert.ok(blocker && follower)
  assert.ok(follower.route.laneIds.includes('R_RAMP:r0') && follower.route.laneIds.includes('R_UPPER:f0'))
  blocker.parkingTimer = 30
  let maxRampS = 0
  let crossed = false
  const rampLen = sim.graph.getLaneInfo('R_RAMP:r0').length
  const { seenStates, events } = runSimulation(sim, 14, s => {
    const f = s.getVehicle('veh-2')
    if (!f) return
    if (f.laneId === 'R_RAMP:r0') maxRampS = Math.max(maxRampS, f.s)
    if (f.laneId === 'R_UPPER:f0' || f.layer === 1) crossed = true
  })
  const blocked = eventsOfType(events, 'vehicleBlocked', 'veh-2')
  const rampBlocked = blocked.find(e => e.reason === 'rampBlocked')
  assert.ok(rampBlocked, 'blockierte Rampe wird als rampBlocked gemeldet')
  assert.equal(rampBlocked.stopReason, 'rampBlocked')
  assert.equal(rampBlocked.laneId, 'R_RAMP:r0')
  assert.ok(rampBlocked.blockedBy.includes('veh-1'), 'Blockierer auf der oberen Ebene wird gemeldet')
  assert.equal(crossed, false, 'keine Einfahrt in die blockierte Zielspur')
  const lineStop = rampLen - follower.params.stopMargin - follower.length / 2
  assert.ok(maxRampS <= lineStop + 0.4, 'Fahrzeug hält vor dem Ebenenwechsel: ' + maxRampS.toFixed(2) + ' / ' + lineStop.toFixed(2))
  assert.ok(seenStates.has(TRAFFIC_STATES.YIELDING))
  assert.ok(seenStates.has(TRAFFIC_STATES.BLOCKED))
  assert.equal(eventsOfType(events, 'layerTransition', 'veh-2').length, 0)
  assert.equal(sim.stats.collisionWarnings, 0)
  assert.equal(sim.stats.safetyClamps, 0)
})

test('Ziele: Parken, Recycling mit neuer Fahrt, Wegpunkt und manuelle Zielzuweisung', () => {
  // 1) Parkziel (Sackgasse): anhalten, 3 s parken, Recycling mit neuer Fahrt.
  const sim = createSim(testNet, { seed: 14 })
  const agent = sim.spawnVehicle({ laneId: 'R_MAIN_N:f0', s: 10, destination: { laneId: 'R_MAIN_N:f0', s: 45 }, speed: 0 })
  assert.ok(agent)
  assert.equal(agent.destination.park, true)
  let sawParkingStopped = false
  const prevPos = new Map()
  let maxSameIdStep = 0
  const { seenStates, events } = runSimulation(sim, 32, s => {
    for (const a of s.agents) {
      const p = prevPos.get(a.id)
      if (p) {
        const d = Math.hypot(a.position.x - p.x, a.position.z - p.z)
        if (d > maxSameIdStep) maxSameIdStep = d
      }
      prevPos.set(a.id, { ...a.position })
    }
    const a = s.getVehicle('veh-1')
    if (a && a.state === TRAFFIC_STATES.PARKING && a.speed === 0) sawParkingStopped = true
  })
  assert.ok(sawParkingStopped, 'Fahrzeug steht im Zustand Parking')
  assert.ok(maxSameIdStep < 1.2, 'kein Teleport beim Parken/Recycling (max ' + maxSameIdStep.toFixed(3) + ' m/Takt)')
  assert.ok(seenStates.has(TRAFFIC_STATES.PARKING))
  const reached = eventsOfType(events, 'destinationReached', 'veh-1')
  assert.ok(reached.length >= 1)
  assert.equal(reached[0].destination.laneId, 'R_MAIN_N:f0')
  const started = eventsOfType(events, 'parkingStarted', 'veh-1')
  assert.ok(started.length >= 1)
  assert.equal(started[0].duration, 3)
  assert.equal(started[0].destinationLaneId, 'R_MAIN_N:f0')
  const removed = eventsOfType(events, 'vehicleRemoved', 'veh-1')
  assert.ok(removed.some(e => e.reason === 'parkingComplete'), 'altes Fahrzeug wird am Ziel entfernt')
  const parkRec = removed.find(e => e.reason === 'parkingComplete')
  const parkDur = parkRec.time - started[0].time
  assert.ok(parkDur >= 2.95 && parkDur <= 3.25, 'Parkdauer etwa 3 s: ' + parkDur.toFixed(2))
  const newSpawn = events.find(e => e.type === 'vehicleSpawned' && e.replacementFor === 'veh-1')
  assert.ok(newSpawn && newSpawn.reason === 'parkingComplete', 'neues Fahrzeug startet neue Fahrt')
  assert.notEqual(newSpawn.vehicleId, 'veh-1', 'Ersatzfahrzeug hat eine neue ID')
  assert.equal(sim.getVehicle('veh-1'), null, 'alte ID ist am Ziel entfernt')
  const cur = sim.getVehicle(newSpawn.vehicleId)
  assert.ok(cur && cur.tripCount === 1)
  assert.equal(cur.route.laneIds[cur.routeIndex], cur.laneId, 'neue Route beginnt an der neuen Startspur')
  assert.ok(cur.route.laneIds.includes(cur.laneId))
  assert.ok(cur.destination)
  assert.ok(sim.stats.parkingStops >= 1)
  assert.ok(sim.stats.tripsCompleted >= 1)
  assert.ok(sim.stats.respawned >= 1)
  assert.equal(sim.stats.removed, 0)
  assert.equal(sim.stats.collisionWarnings, 0)

  // 2) Wegpunkt ohne Parken: nach Erreichen sofort neues Ziel.
  const sim2 = createSim(testNet, { seed: 21 })
  const a2 = sim2.spawnVehicle({ laneId: 'R_MAIN_N:f0', s: 5, destination: { laneId: 'R_MAIN_N:f0', s: 25, park: false }, speed: 5 })
  assert.equal(a2.destination.park, false)
  const run2 = runSimulation(sim2, 20)
  const reached2 = eventsOfType(run2.events, 'destinationReached', 'veh-1')
  assert.ok(reached2.length >= 1)
  assert.equal(reached2[0].destination.laneId, 'R_MAIN_N:f0')
  assert.ok(sim2.eventCounts.destinationAssigned >= 2, 'neues Ziel nach Erreichen')
  assert.equal(sim2.agents.length, 1, 'Fahrzeug bleibt als ein Agent erhalten')
  assert.ok(sim2.agents[0].destination, 'Agent hat ein gueltiges Ziel')
  assert.equal(sim2.stats.removed, 0)
  assert.equal(sim2.stats.collisionWarnings, 0)

  // 3) Manuelle Zielzuweisung (auch nach Zielerreichung) und Ablehnung unerreichbarer Ziele.
  const sim3 = createSim(testNet, { seed: 31 })
  const a3 = sim3.spawnVehicle({ laneId: 'R_MAIN_S:f0', s: 5, destination: 'R_MAIN_N:f0', speed: 0 })
  assert.ok(a3)
  assert.equal(sim3.assignDestination(a3, 'R_T_E:r0'), true)
  assert.equal(a3.route.laneIds[a3.route.laneIds.length - 1], 'R_T_E:r0')
  assert.equal(a3.targetLaneId, 'R_T_E:r0')
  assert.ok(eventsOfType(sim3.events, 'destinationAssigned', 'veh-1').length >= 2)
  const beforeDest = a3.destination.laneId
  assert.equal(sim3.assignDestination(a3, { laneId: 'R_UG:f0', s: 10 }), false)
  assert.equal(a3.destination.laneId, beforeDest, 'Ziel bleibt bei Fehlschlag unveraendert')
  assert.ok(sim3.events.some(e => e.type === 'destinationUnreachable' && e.reason === 'unreachable'))
  assert.equal(sim3.assignDestination(a3, 'NOPE:f0'), false)
  assert.ok(sim3.events.some(e => e.type === 'destinationUnreachable' && e.reason === 'unknownLane'))
  assert.equal(sim3.stats.destinationsFailed, 2)
})

test('Unerreichbare Ziele und gesperrte Strassen in der Simulation', () => {
  const sim = createSim(testNet, { seed: 11 })
  const bad = sim.spawnVehicle({ laneId: 'R_MAIN_S:f0', s: 5, destination: { laneId: 'R_UG:f0', s: 10 } })
  assert.equal(bad, null)
  assert.equal(sim.agents.length, 0)
  assert.ok(sim.events.some(e => e.type === 'destinationUnreachable' && e.reason === 'unreachable'))
  assert.equal(sim.stats.destinationsFailed, 1)

  // Gesperrte Strasse: Ziel nicht erreichbar.
  sim.clearEvents()
  sim.blockRoad('R_MAIN_N')
  const blockedRoad = sim.spawnVehicle({ laneId: 'R_MAIN_S:f0', s: 5, destination: 'R_MAIN_N:f0' })
  assert.equal(blockedRoad, null)
  assert.ok(sim.events.some(e => e.type === 'destinationUnreachable' && e.reason === 'unreachable'))
  sim.unblockRoad('R_MAIN_N')

  // Gesperrte Kreuzung: kein Weg durch IX_J4.
  sim.blockIntersection('IX_J4')
  const blockedIx = sim.spawnVehicle({ laneId: 'R_MAIN_S:f0', s: 5, destination: 'R_MAIN_N:f0' })
  assert.equal(blockedIx, null)
  sim.unblockIntersection('IX_J4')

  // Gesperrte Ebene: Rampe auf die obere Ebene nicht nutzbar.
  sim.blockLayer(1)
  const blockedLayer = sim.spawnVehicle({ laneId: 'R_RAMP:r0', s: 5, destination: 'R_UPPER:f0' })
  assert.equal(blockedLayer, null)
  sim.unblockLayer(1)

  // Gesperrte Spur: Route weicht auf die Nachbarspur aus.
  sim.blockLane('R_MAIN_S:f1')
  const a = sim.spawnVehicle({ laneId: 'R_MAIN_S:f0', s: 5, destination: { laneId: 'R_MAIN_N:f1', s: 25 } })
  assert.ok(a, 'Ziel ist trotz gesperrter Nachbarspur erreichbar')
  assert.ok(!a.route.laneIds.includes('R_MAIN_S:f1'), 'gesperrte Spur wird gemieden')
  assert.ok(a.route.laneIds.includes('IX_J4:turn-16'))
  assert.ok(a.route.laneIds.includes('R_MAIN_N:f0'))
  assert.ok(a.route.laneChanges >= 1, 'Spurwechsel auf der Folgespur')
  sim.clearBlocks()

  // Nach Freigabe funktioniert der normale Weg wieder.
  sim.clearEvents()
  const ok = sim.spawnVehicle({ laneId: 'R_MAIN_S:f0', s: 18, destination: 'R_MAIN_N:f0' })
  assert.ok(ok)
  const routeFresh = createSim(testNet, { seed: 11 }).spawnVehicle({ laneId: 'R_MAIN_S:f0', s: 5, destination: 'R_MAIN_N:f0' })
  assert.ok(routeFresh.route.laneIds.includes('IX_J4:turn-16'))
  assert.equal(sim.stats.collisionWarnings, 0)
})

test('Determinismus, Event-Log-Limit und Fahrzeugzahl-Steuerung', () => {
  // Gleicher Seed -> identische Simulation.
  const mk = () => createSim(city, { seed: 77, initialVehicles: 40, city })
  const s1 = mk()
  const s2 = mk()
  s1.advance(90)
  s2.advance(90)
  const snap = s => s.agents.map(a => [a.id, a.laneId, a.s.toFixed(6), a.position.x.toFixed(6), a.position.z.toFixed(6), a.state].join('|')).join(';')
  assert.equal(snap(s1), snap(s2), 'Fahrzeugzustaende sind reproduzierbar')
  assert.equal(s1.stats.tripsCompleted, s2.stats.tripsCompleted)
  assert.equal(s1.stats.laneChangesCompleted, s2.stats.laneChangesCompleted)
  assert.equal(s1.stats.blockedEvents, s2.stats.blockedEvents)
  assert.equal(s1.stats.reroutes, s2.stats.reroutes)
  assert.equal(s1.stats.intersectionEntries, s2.stats.intersectionEntries)
  assert.ok(s1.stats.tripsCompleted >= 1)
  // Unterschiedlicher Seed -> andere Fahrtverlaeufe.
  const s3 = createSim(city, { seed: 78, initialVehicles: 40, city })
  s3.advance(90)
  assert.notEqual(snap(s1), snap(s3), 'unterschiedlicher Seed erzeugt andere Fahrtverlaeufe')

  // Event-Log bleibt begrenzt, Zaehler bleiben vollstaendig.
  const eSim = createSim(testNet, { seed: 1, eventLogLimit: 6 })
  eSim.spawnVehicle({ laneId: 'R_MAIN_S:f0', s: 8, destination: 'R_MAIN_N:f0' })
  eSim.spawnVehicle({ laneId: 'R_MAIN_S:f1', s: 8, destination: 'R_MAIN_E:f1' })
  eSim.advance(15)
  const totalCounted = Object.values(eSim.eventCounts).reduce((a, b) => a + b, 0)
  assert.ok(eSim.events.length <= 6, 'Event-Log begrenzt: ' + eSim.events.length)
  assert.ok(totalCounted > 6, 'alle Events wurden gezaehlt')
  assert.ok(eSim.eventCounts.vehicleSpawned >= 2)
  assert.ok(eSim.getEvents({ limit: 5 }).length <= 5)
  assert.ok(eSim.getEvents({ type: 'destinationAssigned' }).every(e => e.type === 'destinationAssigned'))

  // Fahrzeugzahl zur Laufzeit aendern.
  const cSim = createSim(city, { seed: 5, initialVehicles: 10, city })
  assert.equal(cSim.agents.length, 10)
  cSim.setAgentCount(25)
  assert.equal(cSim.agents.length, 25)
  assert.equal(new Set(cSim.agents.map(a => a.id)).size, 25)
  cSim.advance(2)
  cSim.setAgentCount(5)
  assert.equal(cSim.agents.length, 5)
  assert.ok(cSim.stats.removed >= 20)
  assert.equal(new Set(cSim.agents.map(a => a.id)).size, 5)
  cSim.setAgentCount(100)
  assert.ok(cSim.agents.length >= 95, 'Fahrzeugzahl laesst sich auf 100 erhoehen: ' + cSim.agents.length)
  assert.ok(cSim.agents.length <= 100)
})

test('Testfahrten mit 10, 50 und 100 Fahrzeugen auf der organischen Stadt', () => {
  // Organische Stadt mit laengeren Wegen als im alten Raster: laengere Laeufe,
  // damit mehrere Fahrten abgeschlossen werden und Spurwechsel stattfinden.
  // Der Default-Seed besitzt nach der Vierteltyp-Korrektur kein Downtown mehr und
  // hat in der organischen Stadt weniger Mehrspurstrecken; fuer dieses
  // Spurwechsel-Szenario wird deshalb der feste Simulations-Seed 5 verwendet.
  // Phase 2B-2 verlaengert einzelne Parkrouten auf der organischen Stadt; mit
  // 240 s laufen dieselben Fahrten, Parkvorgaenge und Spurwechsel vollstaendig
  // durch. Die inhaltlichen Schwellen bleiben unveraendert.
  const laneCity = city
  const laneSimSeed = 5
  const configs = [
    { n: 10, seconds: 240 },
    { n: 50, seconds: 240 },
    { n: 100, seconds: 240 },
  ]
  const results = []
  for (const cfg of configs) {
    const sim = createSim(laneCity, { seed: laneSimSeed, initialVehicles: cfg.n, city: laneCity })
    assert.equal(sim.agents.length, cfg.n, cfg.n + ' Fahrzeuge gestartet')
    const seenStates = new Set()
    const t0 = performance.now()
    const steps = Math.round(cfg.seconds / sim.dt)
    for (let i = 0; i < steps; i++) {
      sim.step()
      if (i % 5 === 0) for (const a of sim.agents) seenStates.add(a.state)
    }
    const elapsed = performance.now() - t0
    const st = sim.getStats()
    results.push({ n: cfg.n, seconds: cfg.seconds, st, seenStates, elapsed, avgStepMeasured: elapsed / steps })

    assert.equal(st.vehicles, cfg.n, 'Fahrzeugzahl bleibt stabil')
    assert.equal(st.stats.removed, 0, 'keine Fahrzeuge gehen verloren')
    assert.ok(st.stats.tripsCompleted >= Math.ceil(cfg.n * 0.3), cfg.n + ': mehrere Fahrten abgeschlossen (' + st.stats.tripsCompleted + ')')
    assert.ok(st.avgSpeed > 4, cfg.n + ': Verkehr fliesst (avg ' + st.avgSpeed.toFixed(2) + ' m/s)')
    assert.ok(st.stats.intersectionEntries > cfg.n * 3, cfg.n + ': Routen ueber viele Kreuzungen')
    assert.ok(st.stats.laneChangesCompleted >= Math.max(2, Math.ceil(cfg.n * 0.2)), cfg.n + ': Spurwechsel finden statt')
    assert.equal(st.stats.collisionWarnings, 0, cfg.n + ': keine Sicherheitswarnungen')
    assert.equal(st.stats.safetyClamps, 0, cfg.n + ': kein Eingriff des Sicherheitsnetzes noetig')
    assert.equal(st.stats.deadlocksResolved, st.stats.deadlocksDetected, cfg.n + ': Deadlocks stets aufgeloest')
    assert.ok(st.router.cacheSize <= 800, 'Routen-Cache begrenzt')
    assert.ok(st.performance.avgStepMs < 3, cfg.n + ': Rechenzeit je Takt ' + st.performance.avgStepMs.toFixed(2) + ' ms')
    assert.ok(st.graph.lanes > 3000 && st.graph.edges > 4000)
    assert.ok(st.catalog.parking >= 1 && st.catalog.layerTargets >= 1)
    for (const a of sim.agents) {
      assert.ok(Number.isFinite(a.position.x) && Number.isFinite(a.position.z), 'Position endlich')
      assert.ok(Number.isFinite(a.speed) && a.speed >= 0 && a.speed <= sim.graph.maxSpeedMps + 1e-6)
      assert.ok(Number.isFinite(a.s) && a.s >= -1e-9 && a.s <= sim.graph.getLaneInfo(a.laneId).length + 1e-6)
      assert.ok([0, 1, -1].includes(a.layer))
      assert.ok(TRAFFIC_STATE_LIST.includes(a.state))
    }
    if (cfg.n === 10) {
      assert.ok(st.stats.respawned >= 1, 'nach dem Parken starten neue Fahrten')
      assert.ok(st.stats.parkingStops >= 1, 'Parkziele werden angefahren')
      assert.ok(seenStates.has(TRAFFIC_STATES.DRIVING))
      assert.ok(seenStates.has(TRAFFIC_STATES.APPROACHING_INTERSECTION))
      assert.ok(seenStates.has(TRAFFIC_STATES.CHANGING_LANE))
      assert.ok(seenStates.has(TRAFFIC_STATES.TURNING))
      assert.ok(seenStates.has(TRAFFIC_STATES.YIELDING))
    }
    if (cfg.n === 50) {
      assert.ok(st.stats.laneChangesCompleted >= Math.ceil(cfg.n * 0.2))
      assert.ok(st.stats.laneChangesStarted - st.stats.laneChangesCompleted <= 10, 'kaum abgebrochene Spurwechsel')
      assert.ok(st.stats.respawned >= 1)
      assert.ok(st.router.routesFound > 20)
      assert.ok(seenStates.has(TRAFFIC_STATES.PARKING))
    }
    if (cfg.n === 100) {
      assert.ok(st.stats.tripsCompleted >= 25)
      assert.ok(st.stats.laneChangesCompleted >= Math.ceil(cfg.n * 0.2))
      assert.ok(st.stats.intersectionEntries >= 600)
      assert.ok(st.stats.respawned >= 1)
      assert.ok(st.router.routesFound >= 80)
      assert.ok(seenStates.size >= 5, 'verschiedene Fahrzustaende in der Stadt')
      assert.ok(seenStates.has(TRAFFIC_STATES.DRIVING))
    }
  }
  // Erhoehte Fahrzeugzahl: Rechenzeit waechst moderat, System bleibt stabil.
  const sorted = [...results].sort((a, b) => a.n - b.n)
  assert.ok(sorted[2].avgStepMeasured < 5, '100 Fahrzeuge in Echtzeit rechenbar')
  assert.ok(sorted[2].st.stats.deadlocksDetected === 0 && sorted[2].st.stats.deadlocksResolved === 0)
  assert.ok(sorted[1].st.stats.tripsCompleted > 0 && sorted[2].st.stats.tripsCompleted > 0)
})

test('Sicherheitsnetz: Fahrzeuge im Parkvorgang sind keine Kollisionspartner auf der Spur', () => {
  const sim = createSim(testNet, { seed: 11 })
  const laneId = 'R_MAIN_S:f0'
  const destination = 'R_MAIN_N:f0'
  const parking = sim.spawnVehicle({ laneId, s: 20, destination, speed: 0 })
  const traffic = sim.spawnVehicle({ laneId, s: 30, destination, speed: 0 })
  assert.ok(parking && traffic)
  parking.state = TRAFFIC_STATES.PARKING
  parking.parkingTimer = 100
  traffic.s = parking.s + 1
  sim.step()
  assert.equal(sim.stats.collisionWarnings, 0, 'Parkvorgang loest keine Spur-Kollisionswarnung aus')
  assert.equal(sim.stats.safetyClamps, 0, 'Sicherheitsnetz greift nicht in den Parkvorgang ein')
})

test('Performance: Routen-Cache, Wiederverwendung und raeumliche Datenstrukturen', () => {
  const sim = createSim(city, { seed: 9, initialVehicles: 0, city })
  const g = sim.graph
  const r = sim.router
  assert.ok(g.buckets.size > 50, 'raeumlicher Spurindex vorhanden')
  assert.ok(g.spawnableLaneIds.length > 50)
  assert.ok(g.reachableSet.size > 500)
  // Wiederholte Anfrage kommt aus dem Cache.
  const start = g.spawnableLaneIds[0]
  const goal = g.reachableSet.values().next().value
  const first = r.findRoute(start, goal)
  const hitsBefore = r.stats.cacheHits
  const second = r.findRoute(start, goal)
  assert.equal(first, second)
  assert.equal(r.stats.cacheHits, hitsBefore + 1)
  // Viele Anfragen: Cache bleibt begrenzt und Trefferquote steigt bei Wiederholung.
  const rng = (() => {
    let s = 12345
    return () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296 }
  })()
  const goals = [...g.reachableSet].filter(id => !g.getLane(id).isInternal)
  const pairs = []
  for (let i = 0; i < 60; i++) {
    const a = g.spawnableLaneIds[Math.floor(rng() * g.spawnableLaneIds.length)]
    const b = goals[Math.floor(rng() * goals.length)]
    pairs.push([a, b])
  }
  const t0 = performance.now()
  for (const [a, b] of pairs) r.findRoute(a, b)
  const firstMs = performance.now() - t0
  const hitsBeforeRepeat = r.stats.cacheHits
  const t1 = performance.now()
  for (const [a, b] of pairs) r.findRoute(a, b)
  const repeatMs = performance.now() - t1
  assert.ok(r.stats.cacheHits > hitsBeforeRepeat + 30, 'Wiederholungen treffen den Cache')
  assert.ok(r.getCacheSize() <= r.maxCacheEntries)
  assert.ok(firstMs / pairs.length < 30, 'Routenberechnung bleibt schnell (' + (firstMs / pairs.length).toFixed(2) + ' ms)')
  assert.ok(repeatMs <= Math.max(firstMs, 5) + 1, 'Cache-Wiederholung ist nicht langsamer')
  // Begrenzte Neuberechnungen: pro Fahrzeug hoechstens blockedMaxReroutes im Stau.
  assert.ok(sim.options.blockedMaxReroutes <= 5)
  assert.ok(sim.options.eventLogLimit > 0)
})
