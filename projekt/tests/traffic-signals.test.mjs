import test from 'node:test'
import assert from 'node:assert/strict'
import { buildTestMap } from '../RuhrCity/src/map/test-map.js'
import { generateCity } from '../RuhrCity/src/city/city-generator.js'
import { RoutingGraph } from '../RuhrCity/src/traffic/routing-graph.js'
import { IntersectionController } from '../RuhrCity/src/traffic/intersection-controller.js'
import { SignalSystem, DEFAULT_SIGNAL_TIMING } from '../RuhrCity/src/traffic/signal-system.js'
import { TrafficSimulation } from '../RuhrCity/src/traffic/traffic-sim.js'
import { buildSignalVisuals } from '../RuhrCity/src/traffic/traffic-viewer.js'
import {
  TRAFFIC_STATES,
  DEFAULT_AGENT_PARAMS,
} from '../RuhrCity/src/traffic/traffic-types.js'
import { runSimulation, eventsOfType } from './helpers/traffic-fixtures.mjs'

const testMap = buildTestMap()
const testNet = testMap.network
const city = generateCity({})

const SHORT_TIMING = { green: 4, leftGreen: 3, yellow: 1, clearance: 0.8 }

function makeTestSignalController(timing = SHORT_TIMING) {
  const graph = new RoutingGraph(testNet)
  const intersectionController = new IntersectionController(testNet, graph)
  const signalSystem = new SignalSystem(testNet, graph, { controller: intersectionController, timing })
  intersectionController.setSignalProvider(signalSystem)
  const controller = signalSystem.getController('IX_J4')
  return { graph, intersectionController, signalSystem, controller }
}

// Zeitliche Lage der Phasen (lokal, ohne Offset; Standard-Timing hat Offset 0).
function phaseTimeline(controller) {
  let t = 0
  const out = []
  for (let i = 0; i < controller.phases.length; i++) {
    const phase = controller.phases[i]
    const greenStart = t
    const yellowStart = greenStart + phase.greenDuration
    const clearanceStart = yellowStart + controller.phaseYellow
    const end = clearanceStart + controller.phaseClearance
    out.push({ phase, phaseIndex: i, greenStart, yellowStart, clearanceStart, end })
    t = end
  }
  return out
}

function planFor(intersectionId, inLaneId, internalLaneId, exitLaneId) {
  return {
    intersectionId,
    inLaneId,
    internalLanes: [internalLaneId],
    exitLaneId,
    exitLayer: 0,
    edgeIndex: 0,
    layerChange: false,
  }
}

function lineCenter(sim, laneId, length = DEFAULT_AGENT_PARAMS.length) {
  const info = sim.graph.getLaneInfo(laneId)
  return info.length - DEFAULT_AGENT_PARAMS.stopMargin - length / 2
}

const PLAN_EW_STRAIGHT = planFor('IX_J4', 'R_MAIN_E:r0', 'IX_J4:turn-4', 'R_T_E:r0')
const PLAN_NS_STRAIGHT = planFor('IX_J4', 'R_MAIN_N:r0', 'IX_J4:turn-37', 'R_MAIN_S:r0')
const PLAN_NS_LEFT_SHARED = planFor('IX_J4', 'R_MAIN_S:f0', 'IX_J4:turn-13', 'R_T_E:r0')

test('SignalSystem: datenbasierte Controller je Kreuzung mit Bewegungen, Konfliktmatrix, Phasen und Haltelinien', () => {
  const graph = new RoutingGraph(testNet)
  const intersectionController = new IntersectionController(testNet, graph)
  const system = new SignalSystem(testNet, graph, { controller: intersectionController })

  assert.equal(system.controllers.size, 4)
  assert.equal(system.getSignalControllers().length, 4)
  assert.equal(system.getSignalHeads().length, system.stats.heads)
  assert.equal(system.stats.protectedConflicts, 0)
  assert.deepEqual(DEFAULT_SIGNAL_TIMING, { green: 9, leftGreen: 6, yellow: 2.5, clearance: 1.2, offset: 0 })

  for (const ctrl of system.getSignalControllers()) {
    assert.ok(ctrl.intersectionId)
    assert.ok(Array.isArray(ctrl.roads) && ctrl.roads.length >= 1)
    assert.ok(Array.isArray(ctrl.lanes) && ctrl.lanes.length >= 1)
    assert.ok(ctrl.movements.length >= 1)
    assert.ok(ctrl.phases.length >= 1)
    assert.ok(ctrl.cycleLength > 0)
    assert.ok(ctrl.signalGroups.length >= 1)
    assert.equal(ctrl.signalGroups.length, ctrl.lanes.length)
    assert.equal(ctrl.protectedConflictViolations, 0)
    assert.ok(Math.abs(ctrl.cycleLength - phaseTimeline(ctrl).at(-1).end) < 1e-9)

    // Jede Bewegung stammt aus einer Zufahrt, nutzt interne Spuren und hat ein Manoever.
    const covered = new Set()
    for (const m of ctrl.movements) {
      assert.ok(m.fromLaneId && m.exitLaneId)
      assert.ok(m.internalLaneIds.length >= 1)
      assert.ok(['left', 'right', 'straight', 'uturn', 'special'].includes(m.maneuver))
      assert.ok(Number.isFinite(m.axisAngle))
      assert.ok(ctrl.laneMovements.get(m.fromLaneId).includes(m.id))
      assert.ok(m.stopPosition && Number.isFinite(m.stopPosition.x) && Number.isFinite(m.stopPosition.z))
      // Konfliktmatrix ist symmetrisch und reflexiv-frei.
      assert.equal(ctrl.conflictsWith(m.id, m.id), false)
      for (const otherId of ctrl.getConflicts(m.id)) {
        assert.equal(ctrl.conflictsWith(otherId, m.id), true)
        const other = ctrl.getMovement(otherId)
        assert.notEqual(other.fromLaneId, m.fromLaneId, 'Alternativbewegungen derselben Spur sind kein Signalkonflikt')
      }
    }
    for (const phase of ctrl.phases) {
      for (const id of phase.protectedMovements) covered.add(id)
      for (const id of phase.permissiveMovements) covered.add(id)
      for (let i = 0; i < phase.protectedMovements.length; i++) {
        for (let j = i + 1; j < phase.protectedMovements.length; j++) {
          assert.equal(ctrl.conflictsWith(phase.protectedMovements[i], phase.protectedMovements[j]), false,
            'protected-Bewegungen einer Phase duerfen nicht kollidieren')
        }
      }
      for (const pid of phase.permissiveMovements) {
        assert.ok(phase.yieldTo[pid], 'permissive Bewegung braucht yieldTo-Liste')
        for (const target of phase.yieldTo[pid]) {
          assert.ok(phase.protectedMovements.includes(target))
          assert.equal(ctrl.conflictsWith(pid, target), true)
        }
      }
    }
    assert.equal(covered.size, ctrl.movements.length, 'jede Bewegung ist mindestens einer Phase zugeordnet')

    // Haltelinien und Signalgruppen sind an die jeweilige Spur gebunden.
    for (const group of ctrl.signalGroups) {
      assert.equal(group.id, group.laneId)
      const lane = graph.getLane(group.laneId)
      assert.ok(lane && !lane.isInternal)
      assert.deepEqual(group.stopPosition, { x: lane.stopPosition.x, z: lane.stopPosition.z })
      for (const id of group.movements) assert.equal(ctrl.getMovement(id).fromLaneId, group.laneId)
    }
  }

  // Vier-Wege-Kreuzung: alle Manoeverarten werden automatisch erkannt.
  const j4 = system.getController('IX_J4')
  assert.equal(j4.intersectionType, 'fourWay')
  assert.equal(j4.movements.length, 15)
  const maneuvers = new Set(j4.movements.map(m => m.maneuver))
  for (const m of ['left', 'right', 'straight']) assert.ok(maneuvers.has(m))
  assert.equal(j4.phases.length, 2)
  assert.ok(j4.conflictsWith('R_MAIN_E:r0>straight>R_T_E:r0', 'R_MAIN_S:f0>straight>R_MAIN_N:f0'),
    'kreuzende Geradeausstroeme sind Konflikt')
  assert.equal(j4.conflictsWith('R_T_E:f0>left>R_MAIN_N:f0', 'R_T_E:f0>straight>R_MAIN_E:f0'), false,
    'Bewegungen derselben Mischspur sind Alternativen, kein Signalkonflikt')
  // Alle Zufahrten mit Linksabbiegeanteil sind ungeschuetzt (Mischspuren im Testnetz).
  const sharedLeft = j4.getMovement('R_MAIN_S:f0>left>R_T_E:r0')
  assert.equal(sharedLeft.protectionRole, 'permissive')
  assert.equal(j4.phases.some(p => p.kind === 'left'), false)

  // Timing ist datenbasiert konfigurierbar (global und je Kreuzung).
  const custom = new SignalSystem(testNet, graph, {
    controller: intersectionController,
    timing: { green: 5, yellow: 1.5, clearance: 1 },
    perIntersection: { IX_J4: { green: 7, leftGreen: 4, yellow: 2, clearance: 1.5, offset: 2 } },
  })
  const cJ4 = custom.getController('IX_J4')
  assert.equal(cJ4.timing.green, 7)
  assert.equal(cJ4.timing.leftGreen, 4)
  assert.equal(cJ4.timing.yellow, 2)
  assert.equal(cJ4.timing.clearance, 1.5)
  assert.ok(Math.abs(cJ4.cycleLength - 2 * (7 + 2 + 1.5)) < 1e-9)
  // Offset 2: Phasendauer 10.5 s; bei t=0 lokale Zeit 2 (Phase 0 gruen), bei t=8.5 beginnt Phase 1.
  assert.equal(cJ4.evaluate(0).phaseIndex, 0)
  assert.equal(cJ4.evaluate(0).interval, 'green')
  assert.equal(cJ4.evaluate(8).phaseIndex, 0)
  assert.equal(cJ4.evaluate(8.5).phaseIndex, 1)
  assert.equal(cJ4.evaluate(8.5).interval, 'green')
  assert.equal(custom.getController('IX_JL').timing.green, 5)
})

test('Konfliktmatrix, Synchronitaet und Phasenuebergaenge: kein geschuetzter Konflikt gemeinsam gruen, Raeumzeit ist All-Rot', () => {
  const system = new SignalSystem(testNet, new RoutingGraph(testNet), {
    controller: new IntersectionController(testNet, new RoutingGraph(testNet)),
    timing: SHORT_TIMING,
  })
  for (const ctrl of system.getSignalControllers()) {
    const timeline = phaseTimeline(ctrl)
    assert.ok(Math.abs(ctrl.cycleLength - timeline.at(-1).end) < 1e-9)
    for (let i = 0; i < timeline.length; i++) {
      const seg = timeline[i]
      const next = timeline[(i + 1) % timeline.length]

      // Gruenphase: protected und permissive Zustaende stimmen mit der Phase ueberein.
      const tGreen = seg.greenStart + seg.phase.greenDuration * 0.5
      const evGreen = ctrl.evaluate(tGreen)
      assert.equal(evGreen.phaseIndex, i)
      assert.equal(evGreen.interval, 'green')
      for (const id of seg.phase.protectedMovements) {
        const info = ctrl.getMovementInfo(id, tGreen)
        assert.equal(info.state, 'green')
        assert.equal(info.protection, 'protected')
      }
      for (const id of seg.phase.permissiveMovements) {
        const info = ctrl.getMovementInfo(id, tGreen)
        assert.equal(info.state, 'green')
        assert.equal(info.protection, 'permissive')
        assert.deepEqual(info.yieldTo, seg.phase.yieldTo[id])
        for (const target of info.yieldTo) {
          assert.equal(ctrl.getMovementInfo(target, tGreen).state, 'green')
        }
      }
      // Alle gruenen protected-Bewegungen sind paarweise konfliktfrei.
      const activeProtected = ctrl.movements
        .map(m => m.id)
        .filter(id => {
          const info = ctrl.getMovementInfo(id, tGreen)
          return info.state === 'green' && info.protection === 'protected'
        })
      for (let a = 0; a < activeProtected.length; a++) {
        for (let b = a + 1; b < activeProtected.length; b++) {
          assert.equal(ctrl.conflictsWith(activeProtected[a], activeProtected[b]), false)
        }
      }

      // Gelbphase: bisher gruene Bewegungen werden gelb, alle anderen rot.
      const tYellow = seg.yellowStart + ctrl.phaseYellow * 0.5
      const evYellow = ctrl.evaluate(tYellow)
      assert.equal(evYellow.interval, 'yellow')
      assert.equal(evYellow.phaseIndex, i)
      for (const id of seg.phase.protectedMovements) {
        assert.equal(ctrl.getMovementInfo(id, tYellow).state, 'yellow')
      }
      for (const id of seg.phase.permissiveMovements) {
        const info = ctrl.getMovementInfo(id, tYellow)
        assert.equal(info.state, 'yellow')
        assert.equal(info.protection, 'permissive')
      }
      for (const m of ctrl.movements) {
        if (seg.phase.protectedMovements.includes(m.id) || seg.phase.permissiveMovements.includes(m.id)) continue
        assert.equal(ctrl.getMovementInfo(m.id, tYellow).state, 'red')
      }

      // Raeumzeit (All-Rot): keine Spur gruen oder gelb; Dauer exakt clearance.
      const tClear = seg.clearanceStart + ctrl.phaseClearance * 0.5
      const evClear = ctrl.evaluate(tClear)
      assert.equal(evClear.interval, 'clearance')
      assert.ok(ctrl.phaseClearance > 0)
      for (const m of ctrl.movements) {
        assert.equal(ctrl.getMovementInfo(m.id, tClear).state, 'red')
        assert.equal(ctrl.getMovementInfo(m.id, tClear).protection, null)
      }
      for (const group of ctrl.signalGroups) {
        assert.equal(ctrl.getLaneState(group.laneId, tClear), 'red')
      }
      // Direkt vor der Raeumzeit ist noch Gelb, direkt danach beginnt die naechste Gruenphase.
      assert.equal(ctrl.evaluate(seg.clearanceStart + ctrl.phaseClearance - 0.01).interval, 'clearance')
      const after = ctrl.evaluate(next.greenStart + 0.02)
      assert.equal(after.phaseIndex, (i + 1) % timeline.length)
      assert.equal(after.interval, 'green')
      assert.ok(Math.abs(seg.clearanceStart - seg.yellowStart - ctrl.phaseYellow) < 1e-9)
    }

    // Synchronitaet ueber zwei volle Umlaeufe: eine Phasenauswertung fuer alle Spuren.
    for (let t = 0; t <= ctrl.cycleLength * 2 + 1e-6; t += 0.17) {
      const ev = ctrl.evaluate(t)
      const all = ctrl.getAllLaneInfo(t)
      assert.equal(all.size, ctrl.signalGroups.length)
      for (const [laneId, info] of all) {
        assert.equal(info.phaseIndex, ev.phaseIndex)
        assert.equal(info.interval, ev.interval)
        assert.equal(ctrl.getLaneInfo(laneId, t).state, info.state)
        assert.equal(ctrl.getState(laneId, t), info.state)
      }
    }
  }

  // Vier-Wege: Achsen wechseln sich ab; Linksabbieger von Mischspuren fahren
  // ungeschuetzt mit dem Gegenverkehr, sind aber nie protected.
  const j4 = system.getController('IX_J4')
  const timeline = phaseTimeline(j4)
  const ewId = 'R_MAIN_E:r0>straight>R_T_E:r0'
  const nsId = 'R_MAIN_S:f0>straight>R_MAIN_N:f0'
  const leftId = 'R_MAIN_S:f0>left>R_T_E:r0'
  const opposingId = 'R_MAIN_N:r0>straight>R_MAIN_S:r0'
  let sawGreenTogether = false
  for (let t = 0; t < j4.cycleLength * 2; t += 0.11) {
    const ew = j4.getMovementInfo(ewId, t)
    const ns = j4.getMovementInfo(nsId, t)
    assert.equal(ew.state === 'green' && ns.state === 'green', false, 'EW und NS nie gleichzeitig gruen')
    const left = j4.getMovementInfo(leftId, t)
    const opposing = j4.getMovementInfo(opposingId, t)
    if (left.state === 'green' || left.state === 'yellow') {
      assert.equal(left.protection, 'permissive', 'Mischspur-Linksabbieger ist nie geschuetzt')
    }
    if (left.state === 'green' && opposing.state === 'green') {
      sawGreenTogether = true
      assert.equal(opposing.protection, 'protected')
      assert.ok(left.yieldTo.includes(opposingId), 'ungeschuetzter Linksabbieger muss Gegenverkehr durchlassen')
    }
  }
  assert.ok(sawGreenTogether, 'ungeschuetzter Linksabbieger ist in der Geradeausphase mitfahrend (permissive)')
  // Zeitliche Lage: Phase 0 = EW, Phase 1 = NS (Achsenprioritaet).
  assert.equal(j4.getMovementInfo(ewId, timeline[0].greenStart + 0.1).state, 'green')
  assert.equal(j4.getMovementInfo(nsId, timeline[0].greenStart + 0.1).state, 'red')
  assert.equal(j4.getMovementInfo(nsId, timeline[1].greenStart + 0.1).state, 'green')
  assert.equal(j4.getMovementInfo(ewId, timeline[1].greenStart + 0.1).state, 'red')
})

test('Grosse mehrspurige Kreuzungen der Stadt: erzeugte Linksabbiegerphasen, geschuetzte und ungeschuetzte Abbieger', () => {
  const graph = new RoutingGraph(city.network)
  const intersectionController = new IntersectionController(city.network, graph)
  const system = new SignalSystem(city.network, graph, { controller: intersectionController })

  const intersectionCount = city.network.getAllIntersections().length
  assert.equal(system.controllers.size, intersectionCount)
  assert.equal(system.stats.signalizedIntersections, intersectionCount)
  assert.ok(system.stats.movements >= intersectionCount * 4)
  assert.ok(system.stats.heads >= intersectionCount * 2)
  assert.ok(system.stats.phases >= intersectionCount * 2)
  assert.equal(system.stats.protectedConflicts, 0)
  for (const ctrl of system.getSignalControllers()) {
    assert.equal(ctrl.protectedConflictViolations, 0)
    for (const phase of ctrl.phases) {
      for (let i = 0; i < phase.protectedMovements.length; i++) {
        for (let j = i + 1; j < phase.protectedMovements.length; j++) {
          assert.equal(ctrl.conflictsWith(phase.protectedMovements[i], phase.protectedMovements[j]), false)
        }
      }
    }
  }

  const largeControllers = system.getSignalControllers().filter(c => c.intersectionType === 'largeIntersection')
  const largeIntersectionCount = city.network.getAllIntersections().filter(ix => ix.type === 'largeIntersection').length
  // WP1: largeIntersection entsteht nur bei natuerlicher 6-Spur-Eligibility.
  // 0 Exemplare in der Live-Stadt sind zulaessig; der Vertrag wird unten auf
  // einem synthetischen 6-Spur-Netz vollstaendig geprueft.
  assert.equal(largeControllers.length, largeIntersectionCount)
  let anyPermissiveLeft = false
  for (const ctrl of largeControllers) {
    const timeline = phaseTimeline(ctrl)
    const leftSegs = timeline.filter(seg => seg.phase.kind === 'left')
    assert.ok(leftSegs.length >= 1, 'dedizierte Linksabbiegespur erzeugt geschuetzte Linksabbiegerphase')
    const protectedIds = new Set(leftSegs.flatMap(seg => seg.phase.protectedMovements))
    assert.ok(protectedIds.size >= 1, 'grosse Kreuzung besitzt geschuetzte Linksabbieger')
    for (const id of protectedIds) {
      const m = ctrl.getMovement(id)
      assert.equal(m.maneuver, 'left')
      const lane = graph.getLane(m.fromLaneId)
      assert.deepEqual([...lane.maneuvers], ['left'], 'geschuetzte Linksabbieger kommen von dedizierten Linksabbiegespuren')
      assert.equal(m.protectionRole, 'protected')
      // In einer Linksabbiegerphase protected gruen, in Geradeausphasen rot.
      const ownLeftSeg = leftSegs.find(seg => seg.phase.protectedMovements.includes(id))
      assert.ok(ownLeftSeg)
      assert.equal(ctrl.getMovementInfo(id, ownLeftSeg.greenStart + ownLeftSeg.phase.greenDuration * 0.5).protection, 'protected')
      for (const other of timeline) {
        if (other.phase.kind === 'left') continue
        assert.equal(ctrl.getMovementInfo(id, other.greenStart + 0.1).state, 'red')
      }
    }
    // Mischspur-Linksabbieger bleiben ungeschuetzt (permissive) mit yieldTo.
    const permissiveLefts = ctrl.movements.filter(m => m.maneuver === 'left' && m.protectionRole === 'permissive')
    if (permissiveLefts.length) anyPermissiveLeft = true
    for (const m of permissiveLefts) {
      assert.equal(m.protectionRole, 'permissive')
      const greenSeg = timeline.find(seg =>
        seg.phase.protectedMovements.some(id => ctrl.getMovement(id).fromLaneId === m.fromLaneId) ||
        seg.phase.kind === 'through')
      assert.ok(greenSeg, 'Mischspur hat eine Geradeausphase')
      const info = ctrl.getMovementInfo(m.id, greenSeg.greenStart + 0.1)
      assert.equal(info.state, 'green')
      assert.equal(info.protection, 'permissive')
      assert.ok(Array.isArray(info.yieldTo) && info.yieldTo.length >= 1)
      assert.equal(ctrl.getLaneInfo(m.fromLaneId, greenSeg.greenStart + 0.1, { internalLaneId: m.internalLaneIds[0] }).protection, 'permissive')
    }
  }
  // Auch die uebrigen Stadtkreuzungen (z. B. Mischspur an Abbiegekreuzungen) werden geprueft.
  if (!anyPermissiveLeft) {
    const mixed = system.getSignalControllers().find(ctrl => ctrl.movements.some(m => m.maneuver === 'left' && m.protectionRole === 'permissive'))
    assert.ok(mixed, 'mindestens eine Mischspur mit ungeschuetztem Linksabbieger erwartet')
  }

  // Auch komplexe Sonderformen (Kreisverkehr, abknickende Kreuzung) erhalten Controller.
  const roundabout = system.getSignalControllers().find(c => c.intersectionType === 'roundabout')
  assert.ok(roundabout && roundabout.movements.length >= 4 && roundabout.phases.length >= 2)
  assert.equal(roundabout.protectedConflictViolations, 0)
  const turnIntersectionCount = city.network.getAllIntersections().filter(ix => ix.type === 'turnIntersection').length
  assert.equal(system.getSignalControllers().filter(c => c.intersectionType === 'turnIntersection').length, turnIntersectionCount)
  const turnIntersection = system.getSignalControllers().find(c => c.intersectionType === 'turnIntersection')
  if (turnIntersectionCount > 0) {
    assert.ok(turnIntersection && turnIntersection.movements.length >= 4 && turnIntersection.phases.length >= 2)
  } else {
    assert.equal(turnIntersection, undefined)
  }
  // Fuer alle Stadtkreuzungen gilt: Raeumzeit ist All-Rot, Gruppen sind synchron.
  for (const ctrl of system.getSignalControllers()) {
    for (const seg of phaseTimeline(ctrl)) {
      const tClear = seg.clearanceStart + ctrl.phaseClearance * 0.5
      const ev = ctrl.evaluate(tClear)
      assert.equal(ev.interval, 'clearance')
      for (const group of ctrl.signalGroups) {
        assert.equal(ctrl.getLaneInfo(group.laneId, tClear).state, 'red')
      }
      const tGreen = seg.greenStart + seg.phase.greenDuration * 0.5
      const evG = ctrl.evaluate(tGreen)
      assert.equal(evG.interval, 'green')
      assert.equal(evG.phaseIndex, seg.phaseIndex)
    }
  }
  // Rampenkreuzung aus dem Testnetz (Sonderbewegungen links/rechts/geradeaus).
  const testGraph = new RoutingGraph(testNet)
  const rampSys = new SignalSystem(testNet, testGraph, { controller: new IntersectionController(testNet, testGraph) })
  const rampJunction = rampSys.getController('IX_JR')
  assert.equal(rampJunction.intersectionType, 'rampJunction')
  assert.ok(rampJunction.movements.some(m => m.maneuver === 'left') && rampJunction.movements.some(m => m.maneuver === 'right'))
  assert.equal(rampJunction.protectedConflictViolations, 0)
})

test('Vorfahrt und Gelb: geschuetzter Verkehr vor ungeschuetztem Linksabbieger; Gelb situationsabhaengig; blockierter Ausgang', () => {
  // --- Teil 1: Konflikt zweier Wartender an derselben Kreuzung ---
  const a = makeTestSignalController()
  const ctrl = a.controller
  const timeline = phaseTimeline(ctrl)
  const ewSeg = timeline.find(seg => seg.phase.protectedMovements.includes('R_MAIN_E:r0>straight>R_T_E:r0'))
  const nsSeg = timeline.find(seg => seg.phase.protectedMovements.includes('R_MAIN_N:r0>straight>R_MAIN_S:r0'))
  assert.ok(ewSeg && nsSeg && ewSeg.phaseIndex !== nsSeg.phaseIndex)
  const tRed = ewSeg.greenStart + 0.5 // NS ist rot, EW gruen
  const leftVehicle = { id: 'L', laneId: 'R_MAIN_S:f0', s: 50, speed: 0, length: 4.6 }
  const straightVehicle = { id: 'S', laneId: 'R_MAIN_N:r0', s: 50, speed: 0, length: 4.6 }
  const ctx = { time: tRed, hasExitSpace: () => true, canStopSafely: true }
  const redLeft = a.intersectionController.requestEntry(leftVehicle, PLAN_NS_LEFT_SHARED, ctx)
  const redStraight = a.intersectionController.requestEntry(straightVehicle, PLAN_NS_STRAIGHT, ctx)
  assert.equal(redLeft.reason, 'signalRed')
  assert.equal(redStraight.reason, 'signalRed')
  assert.equal(a.intersectionController.getWaiter('L').protection, 'permissive', 'Schutzrolle schon waehrend Rot bekannt')
  assert.equal(a.intersectionController.getWaiter('S').protection, 'protected')

  const tGreenNs = nsSeg.greenStart + 0.5
  const infoLeft = ctrl.getLaneInfo('R_MAIN_S:f0', tGreenNs, { internalLaneId: 'IX_J4:turn-13' })
  const infoStraight = ctrl.getLaneInfo('R_MAIN_N:r0', tGreenNs, { internalLaneId: 'IX_J4:turn-37' })
  assert.equal(infoLeft.state, 'green')
  assert.equal(infoLeft.protection, 'permissive')
  assert.equal(infoStraight.state, 'green')
  assert.equal(infoStraight.protection, 'protected')
  assert.ok(infoLeft.yieldTo.includes('R_MAIN_N:r0>straight>R_MAIN_S:r0'))

  // L fragt zuerst an, muss aber trotzdem dem geschuetzten S Vorfahrt gewaehren.
  const askLeft = a.intersectionController.requestEntry(leftVehicle, PLAN_NS_LEFT_SHARED, { time: tGreenNs, hasExitSpace: () => true, canStopSafely: true })
  assert.equal(askLeft.granted, false)
  assert.equal(askLeft.reason, 'yield')
  assert.equal(askLeft.protection, 'permissive')
  assert.deepEqual(askLeft.blockedBy, ['S'])
  const askStraight = a.intersectionController.requestEntry(straightVehicle, PLAN_NS_STRAIGHT, { time: tGreenNs + 0.05, hasExitSpace: () => true, canStopSafely: true })
  assert.equal(askStraight.granted, true)
  assert.equal(askStraight.reason, 'granted')
  assert.equal(askStraight.protection, 'protected')
  assert.equal(a.intersectionController.reservations.size, 1)
  // Solange S reserviert ist, darf L nicht einfahren; nach Freigabe schon.
  const whileReserved = a.intersectionController.requestEntry(leftVehicle, PLAN_NS_LEFT_SHARED, { time: tGreenNs + 0.1, hasExitSpace: () => true, canStopSafely: true })
  assert.equal(whileReserved.granted, false)
  assert.equal(whileReserved.reason, 'conflict')
  assert.deepEqual(whileReserved.blockedBy, ['S'])
  a.intersectionController.release('S', tGreenNs + 0.2)
  const afterRelease = a.intersectionController.requestEntry(leftVehicle, PLAN_NS_LEFT_SHARED, { time: tGreenNs + 0.25, hasExitSpace: () => true, canStopSafely: true })
  assert.equal(afterRelease.granted, true)
  assert.equal(afterRelease.protection, 'permissive')

  // --- Teil 2: Gelb situationsabhaengig ---
  const b = makeTestSignalController()
  const bTimeline = phaseTimeline(b.controller)
  const tYellow = bTimeline[0].yellowStart + 0.2
  assert.equal(b.controller.evaluate(tYellow).interval, 'yellow')
  const yellowStop = b.intersectionController.requestEntry(
    { id: 'Y1', laneId: 'R_MAIN_E:r0', s: 55, speed: 6, length: 4.6 },
    PLAN_EW_STRAIGHT,
    { time: tYellow, hasExitSpace: () => true, canStopSafely: true },
  )
  assert.equal(yellowStop.granted, false)
  assert.equal(yellowStop.reason, 'signalYellow')
  assert.equal(yellowStop.signal, 'yellow')
  assert.ok(b.intersectionController.stats.yellowStops >= 1)
  // Kann das Fahrzeug nicht mehr sicher anhalten, darf es bei Gelb weiterfahren.
  const yellowGo = b.intersectionController.requestEntry(
    { id: 'Y2', laneId: 'R_MAIN_E:r0', s: 60, speed: 10, length: 4.6 },
    PLAN_EW_STRAIGHT,
    { time: tYellow, hasExitSpace: () => true, canStopSafely: false },
  )
  assert.equal(yellowGo.granted, true)
  assert.equal(yellowGo.reason, 'granted')
  assert.equal(yellowGo.signal, 'yellow')
  // Waehrend der Raeumzeit (All-Rot) gilt immer Rot, auch bei canStopSafely=false.
  b.intersectionController.release('Y2', bTimeline[0].clearanceStart + 0.1)
  const tClear = bTimeline[0].clearanceStart + 0.2
  const clearResp = b.intersectionController.requestEntry(
    { id: 'R1', laneId: 'R_MAIN_E:r0', s: 58, speed: 8, length: 4.6 },
    PLAN_EW_STRAIGHT,
    { time: tClear, hasExitSpace: () => true, canStopSafely: false },
  )
  assert.equal(clearResp.granted, false)
  assert.equal(clearResp.reason, 'signalRed')
  assert.equal(clearResp.signal, 'red')

  // --- Teil 3: blockierter Ausgang (Platz hinter der Kreuzung fehlt) ---
  const c = makeTestSignalController()
  const cTimeline = phaseTimeline(c.controller)
  const tGreen = cTimeline[0].greenStart + 0.5
  const blocked = c.intersectionController.requestEntry(
    { id: 'D1', laneId: 'R_MAIN_E:r0', s: 59, speed: 5, length: 4.6 },
    PLAN_EW_STRAIGHT,
    { time: tGreen, hasExitSpace: () => false, canStopSafely: true },
  )
  assert.equal(blocked.granted, false)
  assert.equal(blocked.reason, 'downstreamBlocked')
  assert.equal(blocked.signal, 'green')
  assert.equal(c.intersectionController.hasReservation('D1'), false)
  assert.equal(c.intersectionController.stats.downstreamBlocks, 1)
  const free = c.intersectionController.requestEntry(
    { id: 'D1', laneId: 'R_MAIN_E:r0', s: 59, speed: 5, length: 4.6 },
    PLAN_EW_STRAIGHT,
    { time: tGreen + 0.1, hasExitSpace: () => true, canStopSafely: true },
  )
  assert.equal(free.granted, true)
  assert.equal(free.reason, 'granted')
})

test('Simulation: Rot-Halt an der Haltelinie, gleichzeitige Ankunft und Phasenwechsel waehrend Wartender', () => {
  const timing = { green: 9, leftGreen: 7, yellow: 2, clearance: 1.5 }
  const sim = new TrafficSimulation(testNet, { seed: 31, signalTiming: timing })
  const ctrl = sim.signalSystem.getController('IX_J4')
  assert.equal(ctrl.cycleLength, 25)
  // Phase 0 = Ost-West (0..9 gruen), Phase 1 = Nord-Sued (12.5..21.5 gruen).
  assert.equal(ctrl.getMovementInfo('R_MAIN_E:r0>straight>R_T_E:r0', 0.5).state, 'green')
  assert.equal(ctrl.getMovementInfo('R_MAIN_S:f0>straight>R_MAIN_N:f0', 0.5).state, 'red')

  // t = 11.5: EW in der Raeumzeit (11..12.5), NS wird bei 12.5 gruen.
  sim.advance(11.5)
  assert.equal(ctrl.evaluate(sim.time).phaseIndex, 0)
  assert.equal(ctrl.evaluate(sim.time).interval, 'clearance')
  const lineA = lineCenter(sim, 'R_MAIN_E:r0')
  const lineB = lineCenter(sim, 'R_MAIN_S:f0')
  const vehA = sim.spawnVehicle({
    laneId: 'R_MAIN_E:r0', s: lineA - 18, destination: 'R_T_E:r0', speed: 6,
    profile: { desiredSpeedFactor: 0.72 },
  })
  const vehB = sim.spawnVehicle({
    laneId: 'R_MAIN_S:f0', s: lineB - 26, destination: 'R_MAIN_N:f0', speed: 6,
    profile: { desiredSpeedFactor: 0.72 },
  })
  assert.ok(vehA && vehB)
  assert.deepEqual(vehA.route.laneIds.slice(0, 3), ['R_MAIN_E:r0', 'IX_J4:turn-4', 'R_T_E:r0'])
  assert.deepEqual(vehB.route.laneIds.slice(0, 3), ['R_MAIN_S:f0', 'IX_J4:turn-16', 'R_MAIN_N:f0'])

  let snapshotA = null
  let maxStopOffset = 0
  const waitPhases = new Set()
  const waitIntervals = new Set()
  let aWasStoppedAtRed = false
  let bProtectedSeen = false
  const { events } = runSimulation(sim, 28, s => {
    const a = s.getVehicle('veh-1')
    const b = s.getVehicle('veh-2')
    if (b && b.signalState === 'green' && b.signalProtection === 'protected') bProtectedSeen = true
    if (!a) return
    if (s.time >= 23.5 && !snapshotA) {
      snapshotA = { time: s.time, state: a.state, speed: a.speed, s: a.s, line: lineA, stopReason: a.stopReason }
    }
    if (a.laneId === 'R_MAIN_E:r0' && a.state === TRAFFIC_STATES.WAITING_AT_TRAFFIC_LIGHT) {
      const ev = ctrl.evaluate(s.time)
      waitPhases.add(ev.phaseIndex)
      waitIntervals.add(ev.interval)
      if (a.speed < 0.05) maxStopOffset = Math.max(maxStopOffset, Math.abs(a.s - lineA))
      if (ev.interval === 'green' && ev.phaseIndex === 0) aWasStoppedAtRed = true
    }
  })

  assert.ok(snapshotA, 'Fahrzeug A ist zum Pruefzeitpunkt vorhanden')
  assert.equal(snapshotA.state, TRAFFIC_STATES.WAITING_AT_TRAFFIC_LIGHT, 'A wartet bei Rot')
  assert.ok(snapshotA.speed < 0.05, 'A steht an der Haltelinie: ' + snapshotA.speed)
  assert.ok(Math.abs(snapshotA.s - snapshotA.line) < 0.8, 'A haelt an der Haltelinie: ' + snapshotA.s.toFixed(2) + ' vs ' + snapshotA.line.toFixed(2))
  assert.ok(maxStopOffset < 0.8, 'Halteabweichung waehrend Rot: ' + maxStopOffset.toFixed(2))
  assert.ok(waitPhases.has(1), 'A wartet, waehrend die Querachse gruen hat')
  assert.ok(waitIntervals.has('green') && (waitIntervals.has('yellow') || waitIntervals.has('clearance')),
    'Phasenwechsel (Gruen -> Gelb/Raeumung) findet waehrend des Wartens statt')
  assert.equal(aWasStoppedAtRed, false, 'A faehrt nicht bei Gruen der Querachse los')

  const aEntries = eventsOfType(events, 'intersectionEntered', 'veh-1')
  const aExits = eventsOfType(events, 'intersectionExited', 'veh-1')
  const bEntries = eventsOfType(events, 'intersectionEntered', 'veh-2')
  const bExits = eventsOfType(events, 'intersectionExited', 'veh-2')
  assert.ok(aEntries.length >= 1 && aEntries[0].intersectionId === 'IX_J4')
  assert.ok(aExits.length >= 1)
  assert.ok(bEntries.length >= 1 && bEntries[0].intersectionId === 'IX_J4')
  assert.ok(bExits.length >= 1)
  assert.ok(bEntries[0].time < aEntries[0].time, 'Querachse faehrt zuerst, A wartet')
  assert.ok(aEntries[0].time >= 24.95, 'A faehrt erst in der naechsten eigenen Gruenphase (ab t=25): ' + aEntries[0].time)
  assert.equal(ctrl.getMovementInfo('R_MAIN_E:r0>straight>R_T_E:r0', aEntries[0].time).state, 'green')
  assert.ok(bProtectedSeen, 'B erkennt seine Spur-Ampel als geschuetzt gruen')
  assert.ok(sim.controller.stats.signalStops >= 1)
  assert.ok(sim.getStats().signals.waitingEvents >= 1)
  assert.equal(eventsOfType(events, 'vehicleBlocked', 'veh-1').length, 0, 'Rotlicht-Warten ist keine Blockade')
  assert.equal(eventsOfType(events, 'deadlockDetected').length, 0)
  assert.equal(sim.stats.collisionWarnings, 0)
  assert.equal(sim.stats.safetyClamps, 0)
  assert.equal(sim.stats.deadlocksDetected, 0)
})

test('Rueckstau: blockierter Ausgang verhindert Einfahren; blockierte Kreuzung wird erkannt', () => {
  // --- Teil 1: Ausgangsspur durch parkendes Fahrzeug blockiert ---
  const timing = { green: 6, leftGreen: 5, yellow: 1.5, clearance: 1 }
  const sim = new TrafficSimulation(testNet, { seed: 9, signalTiming: timing })
  const blocker = sim.spawnVehicle({
    laneId: 'R_T_E:r0', s: 1,
    destination: { laneId: 'R_T_E:r0', s: 4, park: true },
    speed: 0,
  })
  assert.ok(blocker)
  const lineA = lineCenter(sim, 'R_MAIN_E:r0')
  const vehA = sim.spawnVehicle({
    laneId: 'R_MAIN_E:r0', s: lineA - 24, destination: 'R_T_E:r0', speed: 6,
    profile: { desiredSpeedFactor: 0.75 },
  })
  assert.ok(vehA)

  let sawDownstreamBlocked = false
  let blockSnapshot = null
  let aInsideWhileBlockerPresent = false
  const { events } = runSimulation(sim, 26, s => {
    const a = s.getVehicle('veh-2')
    const b = s.getVehicle('veh-1')
    if (!a) return
    if (a.stopReason === 'downstreamBlocked') {
      sawDownstreamBlocked = true
      if (!blockSnapshot && b && b.parkingTimer > 0) {
        blockSnapshot = { state: a.state, speed: a.speed, s: a.s, line: lineA, entry: a.entryGranted }
      }
    }
    if (b && a.laneId === 'IX_J4:turn-4') aInsideWhileBlockerPresent = true
  })
  assert.ok(sawDownstreamBlocked, 'Fahrzeug A erkennt den blockierten Ausgang')
  assert.ok(blockSnapshot, 'A wartet vor der Kreuzung, waehrend der Ausgang belegt ist')
  assert.equal(blockSnapshot.entry, false, 'keine Reservierung bei blockiertem Ausgang')
  assert.ok(['yielding', 'waitingAtTrafficLight'].includes(blockSnapshot.state))
  assert.equal(aInsideWhileBlockerPresent, false, 'A faehrt nicht in die blockierte Kreuzung ein')
  const removed = eventsOfType(events, 'vehicleRemoved', 'veh-1')
  assert.ok(removed.some(e => e.reason === 'parkingComplete'))
  const aEntries = eventsOfType(events, 'intersectionEntered', 'veh-2')
  assert.ok(aEntries.length >= 1, 'A faehrt nach Freiwerden der Ausfahrt ein')
  assert.ok(aEntries[0].time > removed[0].time, 'Einfahrt erst nach Ende der Blockade')
  assert.ok(sim.controller.stats.downstreamBlocks >= 1)
  assert.ok(sim.controller.stats.signalStops >= 1)
  assert.equal(eventsOfType(events, 'vehicleBlocked', 'veh-2').length, 0)
  assert.equal(sim.stats.collisionWarnings, 0)

  // --- Teil 2: Blockierte Kreuzung (Stillstand im Kreuzungsbereich) wird gemeldet ---
  const { intersectionController, controller } = makeTestSignalController()
  const timeline = phaseTimeline(controller)
  const tGreen = timeline[0].greenStart + 0.5
  const entry = intersectionController.requestEntry(
    { id: 'V1', laneId: 'R_MAIN_E:r0', s: 59, speed: 4, length: 4.6 },
    PLAN_EW_STRAIGHT,
    { time: tGreen, hasExitSpace: () => true, canStopSafely: true },
  )
  assert.equal(entry.granted, true)
  intersectionController.markInside('V1', tGreen)
  const blockedTime = tGreen + intersectionController.options.occupancyTimeout + 0.5
  const insideVehicle = { id: 'V1', laneId: 'IX_J4:turn-4', speed: 0 }
  intersectionController.prune(blockedTime, id => (id === 'V1' ? insideVehicle : null))
  const ctrlEvents = intersectionController.drainEvents()
  const blockedEvents = ctrlEvents.filter(ev => ev.type === 'blockedIntersection')
  assert.ok(blockedEvents.length >= 1, 'blockierte Kreuzung wird erkannt')
  assert.equal(blockedEvents[0].intersectionId, 'IX_J4')
  assert.equal(blockedEvents[0].vehicleId, 'V1')
  assert.ok(blockedEvents[0].duration >= intersectionController.options.occupancyTimeout)
  assert.ok(intersectionController.stats.blockedIntersectionsReported >= 1)

  // --- Teil 3: blockedIntersection ueber den Simulations-Eventpfad ---
  const sim2 = new TrafficSimulation(testNet, { seed: 77, signalTiming: { green: 30, leftGreen: 20, yellow: 2, clearance: 1 } })
  const line2 = lineCenter(sim2, 'R_MAIN_E:r0')
  const stuck = sim2.spawnVehicle({ laneId: 'R_MAIN_E:r0', s: line2 - 6, destination: 'R_T_E:r0', speed: 2 })
  assert.ok(stuck)
  const stuckEntry = sim2.controller.requestEntry(stuck, PLAN_EW_STRAIGHT, {
    time: sim2.time, hasExitSpace: () => true, canStopSafely: true,
  })
  assert.equal(stuckEntry.granted, true)
  sim2.controller.markInside(stuck.id, sim2.time)
  // Testaufbau: Fahrzeug steht im Kreuzungsbereich still (z. B. durch Blockade).
  stuck.laneId = 'IX_J4:turn-4'
  stuck.s = 0.5
  stuck.speed = 0
  stuck.parkingTimer = 999
  stuck.state = TRAFFIC_STATES.PARKING
  const occupancyTimeout = sim2.controller.options.occupancyTimeout
  const run2 = runSimulation(sim2, occupancyTimeout + 1.5)
  const simBlocked = eventsOfType(run2.events, 'blockedIntersection')
  assert.ok(simBlocked.length >= 1, 'Simulation meldet blockierte Kreuzung als Event')
  assert.equal(simBlocked[0].intersectionId, 'IX_J4')
  assert.equal(simBlocked[0].vehicleId, stuck.id)
  assert.ok(simBlocked[0].duration >= occupancyTimeout)
  assert.ok(sim2.controller.stats.blockedIntersectionsReported >= 1)
  assert.equal(sim2.stats.collisionWarnings, 0)
})

test('Ampelvisualisierung: Lampenfarbe und Zaehler je Kopf exakt synchron zum logischen Zustand', () => {
  const sim = new TrafficSimulation(testNet, { seed: 3, signalTiming: SHORT_TIMING })
  const system = sim.signalSystem
  const heads = system.getSignalHeads()
  assert.equal(heads.length, 21)
  assert.equal(new Set(heads.map(h => h.id)).size, heads.length)

  // Jeder Kopf gehoert zu genau einer Zufahrtsspur an der Halteposition.
  for (const head of heads) {
    const ctrl = system.getController(head.intersectionId)
    assert.ok(ctrl)
    assert.ok(ctrl.laneMovements.get(head.laneId)?.length >= 1, 'Ampelgruppe je Spur')
    assert.ok(head.movements.every(id => ctrl.getMovement(id).fromLaneId === head.laneId))
    const lane = sim.graph.getLane(head.laneId)
    assert.equal(head.stopPosition.x, lane.stopPosition.x)
    assert.equal(head.stopPosition.z, lane.stopPosition.z)
    assert.ok(Math.abs(head.direction.x - lane.direction.x) < 1e-9)
    assert.ok(Math.abs(head.direction.z - lane.direction.z) < 1e-9)
  }

  const visuals = buildSignalVisuals(system)
  assert.equal(visuals.heads.length, heads.length)
  assert.equal(visuals.group.children.length, 4, 'Pfosten, Gehaeuse, Lampen und Leuchtmarke')
  const lampMesh = visuals.group.children[2]
  const haloMesh = visuals.group.children[3]
  assert.equal(lampMesh.count, heads.length * 3)
  assert.equal(haloMesh.count, heads.length)
  const colorAttr = lampMesh.instanceColor
  const haloAttr = haloMesh.instanceColor
  assert.ok(colorAttr && colorAttr.array.length === heads.length * 3 * 3)
  assert.ok(haloAttr && haloAttr.array.length === heads.length * 3)

  let versionBefore = colorAttr.version
  let sawColorChange = false
  for (const t of [0, 1.3, 4.9, 8.2, 12.7, 20.4, 34.6]) {
    const counts = visuals.update(t)
    const logicalCounts = system.countHeadStates(t)
    assert.deepEqual({ ...counts }, logicalCounts, 'Visualisierungszaehler = logische Zaehler bei t=' + t)
    const visualStates = system.getHeadStates(t)
    for (let i = 0; i < heads.length; i++) {
      const head = heads[i]
      const state = visualStates[i]
      assert.equal(state, system.getState(head.intersectionId, head.laneId, t), 'Kopfzustand = logischer Spurzustand')
      const base = i * 9
      const sums = [0, 1, 2].map(k => colorAttr.array[base + k * 3] + colorAttr.array[base + k * 3 + 1] + colorAttr.array[base + k * 3 + 2])
      const active = sums.indexOf(Math.max(...sums))
      const activeState = ['red', 'yellow', 'green'][active]
      assert.equal(activeState, state, 'genau die logisch aktive Lampe leuchtet: ' + head.id + ' bei t=' + t)
      const others = sums.filter((_, k) => k !== active)
      assert.ok(sums[active] > others[0] * 2 && sums[active] > others[1] * 2, 'aktive Lampe deutlich heller als inaktive')
      // Leuchtmarke traegt exakt die Farbe der aktiven Lampe.
      for (let c = 0; c < 3; c++) {
        assert.ok(Math.abs(haloAttr.array[i * 3 + c] - colorAttr.array[base + active * 3 + c]) < 1e-6,
          'Leuchtmarke = aktive Lampenfarbe bei ' + head.id + ' t=' + t)
      }
    }
    if (t === 1.3) versionBefore = colorAttr.version
    if (colorAttr.version > versionBefore) sawColorChange = true
  }
  assert.ok(sawColorChange, 'Farben werden bei Zustandswechsel aktualisiert')
  visuals.dispose()
})

test('Hohe Verkehrsbelastung, Stadtläufe mit Ampeln, Determinismus und kein dauerhaftes gegenseitiges Blockieren', () => {
  // Standardstadt mit aktivem Ampelstandard (10 Fahrzeuge, 60 s).
  const baseSim = new TrafficSimulation(city, { seed: 42, initialVehicles: 10, city })
  assert.ok(baseSim.signalSystem)
  const baseInfo = baseSim.getStats().signals
  const intersectionCount = city.network.getAllIntersections().length
  assert.equal(baseInfo.intersections, intersectionCount)
  assert.equal(baseInfo.signalizedIntersections, intersectionCount)
  assert.ok(baseInfo.heads >= intersectionCount * 2)
  assert.ok(baseInfo.phases >= intersectionCount * 2 && baseInfo.leftPhases >= 1)
  assert.equal(baseInfo.protectedConflicts, 0)
  baseSim.advance(60)
  const baseStats = baseSim.getStats()
  assert.ok(baseStats.controller.signalStops >= 1)
  assert.ok(baseStats.controller.entered >= 10)
  assert.equal(baseStats.stats.collisionWarnings, 0)
  assert.equal(baseStats.stats.safetyClamps, 0)
  assert.equal(baseStats.stats.deadlocksResolved, baseStats.stats.deadlocksDetected)

  // Hohe Last: 60 Fahrzeuge, 60 s.
  const heavy = new TrafficSimulation(city, { seed: 7, initialVehicles: 60, city })
  heavy.advance(60)
  const heavyStats = heavy.getStats()
  assert.equal(heavyStats.vehicles, 60)
  assert.ok(heavyStats.avgSpeed > 1.0, 'Verkehr fliesst trotz hoher Last: ' + heavyStats.avgSpeed)
  assert.ok(heavyStats.controller.signalStops >= 10)
  assert.ok(heavyStats.controller.entered >= 50)
  assert.ok(heavyStats.controller.exited >= 30)
  assert.equal(heavyStats.stats.collisionWarnings, 0)
  assert.equal(heavyStats.stats.safetyClamps, 0)
  assert.equal(heavyStats.stats.deadlocksDetected, heavyStats.stats.deadlocksResolved)
  assert.equal(heavy.agents.filter(a => a.blockedFlag).length, 0, 'kein dauerhaft blockiertes Fahrzeug')
  const maxCycle = Math.max(...heavy.signalSystem.getSignalControllers().map(c => c.cycleLength))
  for (const waiter of heavy.controller.waiting.values()) {
    assert.ok(heavy.time - waiter.since <= maxCycle + 2.0, 'Wartezeit bleibt im Umlaufrahmen')
  }
  for (const a of heavy.agents) {
    assert.ok(Number.isFinite(a.position.x) && Number.isFinite(a.position.z))
    assert.ok(a.speed >= 0)
  }
  // Aktive Reservierungen derselben Kreuzung duerfen sich nie ueberlagern.
  const byIntersection = new Map()
  for (const reservation of heavy.controller.reservations.values()) {
    if (!byIntersection.has(reservation.intersectionId)) byIntersection.set(reservation.intersectionId, [])
    byIntersection.get(reservation.intersectionId).push(reservation)
  }
  for (const [ixId, list] of byIntersection) {
    for (let i = 0; i < list.length; i++) {
      for (let j = i + 1; j < list.length; j++) {
        assert.equal(heavy.controller.plansConflict(ixId, list[i].plan, list[j].plan), false,
          'keine konkurrierenden Reservierungen in ' + ixId)
      }
    }
  }
  // Keine widerspruechlichen Signale am selben Zeitpunkt (Stichprobe ueber alle Spuren).
  for (const ctrl of heavy.signalSystem.getSignalControllers().slice(0, 40)) {
    const t = heavy.time
    const ev = ctrl.evaluate(t)
    for (const group of ctrl.signalGroups) {
      const info = ctrl.laneInfoAtEval(ev, group.laneId, {})
      assert.equal(info.phaseIndex, ev.phaseIndex)
      assert.equal(info.interval, ev.interval)
      assert.ok(['green', 'yellow', 'red'].includes(info.state))
    }
  }

  // Determinismus mit Ampeln: zwei gleiche Laeufe liefern identische Ergebnisse.
  const runDeterministic = () => {
    const sim = new TrafficSimulation(city, { seed: 12, initialVehicles: 10, city })
    sim.advance(30)
    const st = sim.getStats()
    const heads = sim.signalSystem.getHeadStates(sim.time)
    return {
      time: st.time,
      vehicles: st.vehicles,
      states: st.states,
      avgSpeed: st.avgSpeed,
      trips: st.stats.tripsCompleted,
      counts: { ...st.eventCounts },
      grants: st.controller.grants,
      stops: st.controller.signalStops,
      positions: sim.agents.map(a => [a.id, a.laneId, Math.round(a.s * 1e6) / 1e6, Math.round(a.speed * 1e6) / 1e6]),
      headStates: heads.join(','),
    }
  }
  assert.deepEqual(runDeterministic(), runDeterministic())
})

test('Ampelstandard und Abschaltung: Default aktiv, signals:false erhaelt den gruenen Phase-4-Provider', () => {
  const withSignals = new TrafficSimulation(testNet, { seed: 1 })
  assert.ok(withSignals.signalSystem)
  assert.equal(withSignals.getStats().signals.type, 'data-driven-signals')
  assert.equal(withSignals.getStats().signals.heads, 21)
  assert.equal(withSignals.controller.getSignalState('IX_J4', 'R_MAIN_E:r0', 0, { internalLaneId: 'IX_J4:turn-4' }), 'green')
  assert.equal(withSignals.controller.getSignalState('IX_J4', 'R_MAIN_S:f0', 0, { internalLaneId: 'IX_J4:turn-16' }), 'red')
  assert.equal(withSignals.signalSystem.getController('IX_J4').signalGroups.length, 7)

  const withoutSignals = new TrafficSimulation(testNet, { seed: 1, signals: false })
  assert.equal(withoutSignals.signalSystem, null)
  assert.equal(withoutSignals.getStats().signals, null)
  assert.equal(withoutSignals.controller.getSignalState('IX_J4', 'R_MAIN_S:f0', 0), 'green')
  assert.equal(withoutSignals.controller.getSignalInfo('IX_J4', 'R_MAIN_S:f0', 0).protection, 'protected')
  assert.equal(withoutSignals.getStats().controller.signalProvider.type, 'green-default')

  // Unbekannte Kreuzung/Spur blockiert nicht (Fallback gruen), SignalSystem bleibt reiner Provider.
  assert.equal(withSignals.signalSystem.getState('IX_UNKNOWN', 'LANE_X', 1), 'green')
  assert.equal(withSignals.signalSystem.getState('IX_J4', 'R_UNKNOWN:f0', 1), 'green')
  assert.equal(withSignals.signalSystem.getController('IX_UNKNOWN'), null)
})

test('Fairness: ungeschuetzter Linksabbieger wird bei durchgehendem Gegenverkehr nach fairnessTime freigegeben', () => {
  const { intersectionController: ic, controller: ctrl } = makeTestSignalController({ green: 60, leftGreen: 20, yellow: 1, clearance: 1 })
  const timeline = phaseTimeline(ctrl)
  const nsSeg = timeline.find(seg => seg.phase.protectedMovements.includes('R_MAIN_N:r0>straight>R_MAIN_S:r0'))
  assert.ok(nsSeg)
  const tg = nsSeg.greenStart + 0.05
  const fairnessTime = ic.options.fairnessTime
  assert.ok(fairnessTime > 1 && fairnessTime < 10)
  const ctx = time => ({ time, hasExitSpace: () => true, canStopSafely: true })
  const left = { id: 'L', laneId: 'R_MAIN_S:f0', s: 50, speed: 0, length: 4.6 }
  const straight = id => ({ id, laneId: 'R_MAIN_N:r0', s: 50, speed: 0, length: 4.6 })

  // Geschuetzter Strom reserviert zuerst, L wartet auf Konflikt; ein weiterer
  // geschuetzter Wartender steht dahinter.
  assert.equal(ic.requestEntry(straight('S0'), PLAN_NS_STRAIGHT, ctx(tg)).granted, true)
  const firstLeft = ic.requestEntry(left, PLAN_NS_LEFT_SHARED, ctx(tg + 0.01))
  assert.equal(firstLeft.granted, false)
  assert.equal(firstLeft.reason, 'conflict')
  const since0 = ic.getWaiter('L').since
  assert.ok(Math.abs(since0 - (tg + 0.01)) < 1e-9)

  // Durchgehender Gegenverkehr: alle 0.5 s ein neuer geschuetzter Wartender,
  // waehrend L zwischen conflict und yield wechselt. Vor Ablauf der
  // Fairnesszeit darf L nie fahren und seine Wartezeit nicht zurueckgesetzt werden.
  let current = 'S0'
  for (let k = 1; k <= 11; k++) {
    const t = tg + 0.5 * k
    const next = 'S' + k
    const queued = ic.requestEntry(straight(next), PLAN_NS_STRAIGHT, ctx(t))
    assert.equal(queued.granted, false)
    assert.equal(queued.reason, 'conflict')
    ic.release(current, t + 0.005)
    const askLeft = ic.requestEntry(left, PLAN_NS_LEFT_SHARED, ctx(t + 0.01))
    assert.equal(askLeft.granted, false, 'L darf vor der Fairnesszeit nicht fahren (k=' + k + ')')
    assert.equal(askLeft.reason, 'yield')
    assert.equal(askLeft.protection, 'permissive')
    assert.deepEqual(askLeft.blockedBy, [next])
    assert.equal(ic.getWaiter('L').since, since0, 'Ursachenwechsel conflict/yield setzt die Wartezeit nicht zurueck')
    const askStraight = ic.requestEntry(straight(next), PLAN_NS_STRAIGHT, ctx(t + 0.02))
    assert.equal(askStraight.granted, true, 'geschuetzter Strom faehrt vor Ablauf der Fairnesszeit (k=' + k + ')')
    current = next
  }

  // Nach Ablauf der Fairnesszeit hat L Vorrang vor einem frisch wartenden
  // geschuetzten Fahrzeug, sobald keine Reservierung mehr besteht.
  const tFair = tg + fairnessTime + 0.2
  const freshProtected = ic.requestEntry(straight('SF'), PLAN_NS_STRAIGHT, ctx(tFair))
  assert.equal(freshProtected.granted, false)
  assert.equal(freshProtected.reason, 'conflict')
  ic.release(current, tFair + 0.01)
  const fairLeft = ic.requestEntry(left, PLAN_NS_LEFT_SHARED, ctx(tFair + 0.02))
  assert.equal(fairLeft.granted, true, 'ungeschuetzter Linksabbieger wird nach fairnessTime freigegeben')
  assert.equal(fairLeft.reason, 'granted')
  assert.equal(fairLeft.protection, 'permissive')
  assert.ok(ic.getWaiter('SF'), 'geschuetzter Wartender bleibt wartend, bis L die Kreuzung geraeumt hat')
})

test('Stadt-Invariante: Ampelkopf = alle Bewegungen der Spur; Rechtsabbiegerspuren und Sonderbewegungen', () => {
  const graph = new RoutingGraph(city.network)
  const intersectionController = new IntersectionController(city.network, graph)
  const system = new SignalSystem(city.network, graph, { controller: intersectionController })
  const controllers = system.getSignalControllers()
  assert.equal(system.stats.laneStateViolations, 0)
  assert.equal(system.stats.protectedConflicts, 0)

  let samples = 0
  for (const ctrl of controllers) {
    assert.equal(ctrl.laneStateViolations, 0, 'Phasen validieren Spurkonsistenz: ' + ctrl.intersectionId)
    for (const seg of phaseTimeline(ctrl)) {
      const times = [
        seg.greenStart + seg.phase.greenDuration * 0.5,
        seg.yellowStart + ctrl.phaseYellow * 0.5,
        seg.clearanceStart + ctrl.phaseClearance * 0.5,
      ]
      for (const t of times) {
        for (const laneId of ctrl.lanes) {
          const laneState = ctrl.getLaneInfo(laneId, t).state
          const ids = ctrl.laneMovements.get(laneId) || []
          assert.ok(ids.length >= 1)
          for (const id of ids) {
            const m = ctrl.getMovement(id)
            assert.equal(ctrl.getMovementInfo(id, t).state, laneState,
              'Bewegung und Spur haben dieselbe Farbe: ' + id + ' bei t=' + t.toFixed(2))
            assert.equal(ctrl.getLaneInfo(laneId, t, { internalLaneId: m.internalLaneIds[0] }).state, laneState,
              'Agentenabfrage mit Bewegungskontext = Spurzustand: ' + id)
            samples++
          }
        }
      }
    }
  }
  assert.ok(samples > 10000, 'Stichproben ueber alle Stadtkreuzungen/Phasen: ' + samples)

  // Sichtbare Koepfe (getHeadStates) stimmen mit Spur- und Bewegungslogik ueberein.
  const tCheck = 3.3
  const heads = system.getSignalHeads()
  const headStates = system.getHeadStates(tCheck)
  assert.equal(headStates.length, heads.length)
  assert.equal(new Set(heads.map(h => h.laneId)).size, heads.length, 'genau ein Kopf je Zufahrtsspur')
  for (let i = 0; i < heads.length; i++) {
    const head = heads[i]
    const ctrl = system.getController(head.intersectionId)
    const laneState = ctrl.getLaneInfo(head.laneId, tCheck).state
    assert.equal(headStates[i], laneState, 'Kopfzustand = Spurzustand: ' + head.id)
    for (const id of ctrl.laneMovements.get(head.laneId) || []) {
      assert.equal(ctrl.getMovementInfo(id, tCheck).state, laneState, 'Kopfzustand = Bewegungszustand: ' + id)
    }
  }

  // Kreisverkehrsbewegungen sind Sonderbewegungen und konsistent signalisiert.
  const roundabouts = controllers.filter(c => c.intersectionType === 'roundabout')
  assert.ok(roundabouts.length >= 1)
  for (const rb of roundabouts) {
    assert.ok(rb.movements.length >= 4)
    assert.ok(rb.movements.some(m => m.maneuver === 'special'), 'Kreisverkehr nutzt Sonderbewegungen: ' + rb.intersectionId)
    assert.equal(rb.protectedConflictViolations, 0)
    assert.equal(rb.laneStateViolations, 0)
  }

  // Dedizierte Rechtsabbiegerspuren: protected gruen in ihrer Phase, alle
  // Bewegungen der Spur gleichfarbig; auf grossen Kreuzungen rot in der Linksphase.
  let rightLanes = 0
  const largeControllers = controllers.filter(c => c.intersectionType === 'largeIntersection')
  let largeRightLanes = 0
  for (const ctrl of controllers) {
    for (const laneId of ctrl.lanes) {
      const lane = graph.getLane(laneId)
      const maneuvers = lane && lane.maneuvers ? [...lane.maneuvers] : []
      if (!(maneuvers.length === 1 && maneuvers[0] === 'right')) continue
      rightLanes++
      const ids = ctrl.laneMovements.get(laneId) || []
      assert.ok(ids.length >= 1)
      let sawProtectedGreen = false
      for (const seg of phaseTimeline(ctrl)) {
        const tGreen = seg.greenStart + seg.phase.greenDuration * 0.5
        const laneGreen = ctrl.getLaneInfo(laneId, tGreen).state
        for (const id of ids) {
          const mi = ctrl.getMovementInfo(id, tGreen)
          assert.equal(mi.state, laneGreen)
          if (laneGreen === 'green') {
            assert.equal(mi.protection, 'protected')
            sawProtectedGreen = true
          }
        }
      }
      assert.ok(sawProtectedGreen, 'Rechtsabbiegerspur hat eine gruene Phase: ' + laneId)
      if (largeControllers.includes(ctrl)) {
        largeRightLanes++
        const leftSeg = phaseTimeline(ctrl).find(seg => seg.phase.kind === 'left')
        assert.ok(leftSeg, 'grosse Kreuzung hat eine Linksabbiegerphase')
        for (const id of ids) {
          assert.equal(ctrl.getMovementInfo(id, leftSeg.greenStart + 0.1).state, 'red',
            'Rechtsabbieger hat waehrend der Linksabbiegerphase Rot')
        }
      }
    }
  }
  if (largeControllers.length > 0) {
    assert.ok(rightLanes >= 1, 'Stadt besitzt mindestens eine dedizierte Rechtsabbiegerspur')
    assert.ok(largeRightLanes >= 1, 'grosse Kreuzung besitzt eine dedizierte Rechtsabbiegerspur')
  } else {
    assert.equal(largeRightLanes, 0)
    assert.ok(rightLanes >= 0)
  }
})
