import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { buildTestMap } from '../RuhrCity/src/map/test-map.js'
import { generateCity } from '../RuhrCity/src/city/city-generator.js'
import { createRng } from '../RuhrCity/src/core/rng.js'
import { RoutingGraph, DEFAULT_COST_MODEL, ROAD_TYPE_PRIORITY } from '../RuhrCity/src/traffic/routing-graph.js'
import { TrafficRouter, computeEdgeCost, remainingRouteSignature } from '../RuhrCity/src/traffic/router.js'
import { DestinationCatalog, DESTINATION_TYPES, PARKING_KINDS, DEFAULT_DESTINATION_WEIGHTS } from '../RuhrCity/src/traffic/destinations.js'
import {
  SIGNAL_STATES,
  TrafficSignalProvider,
  StaticSignalProvider,
  normalizeSignalState,
  createDefaultSignalProvider,
  createStaticSignalProvider,
} from '../RuhrCity/src/traffic/traffic-signals.js'
import {
  detectWaitForCycles,
  detectRouteLoop,
  recentLaneSet,
  chooseCycleVictim,
  classifyBlockage,
} from '../RuhrCity/src/traffic/deadlock.js'
import { TRAFFIC_STATES, DEFAULT_AGENT_PARAMS } from '../RuhrCity/src/traffic/traffic-types.js'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const gameRoot = path.join(root, 'RuhrCity')
const trafficRoot = path.join(gameRoot, 'src', 'traffic')

const testMap = buildTestMap()
const testNet = testMap.network
const graph = new RoutingGraph(testNet)
const router = new TrafficRouter(graph)
const city = generateCity({})

function allEdges(g) {
  const list = []
  for (const laneId of g.laneById.keys()) {
    for (const edge of g.getEdges(laneId)) list.push(edge)
  }
  return list
}

test('RoutingGraph: Kanten, Fahrtrichtung, Einbahn, Abbiegungen, Spurwechselregeln und Ebenen', () => {
  const stats = graph.getStats()
  assert.ok(stats.lanes >= 70, 'Testmap-Spuren vorhanden')
  assert.ok(stats.successorEdges > 50)
  assert.ok(stats.laneChangeEdges > 0)
  assert.equal(stats.layerTransitionEdges, 1, 'genau eine Rampenverbindung auf der Testmap')
  assert.ok(stats.spawnableLanes >= 5)
  assert.ok(stats.reachableLanes >= 50)
  assert.equal(stats.laneChangeMinLength, 30)
  assert.deepEqual(stats.roadTypes, [...stats.roadTypes].sort())

  const edges = allEdges(graph)
  const laneChanges = edges.filter(e => e.kind === 'laneChange')
  const layerEdges = edges.filter(e => e.kind === 'layerTransition')
  assert.ok(laneChanges.length > 0)

  for (const e of edges) {
    const from = graph.getLane(e.fromLaneId)
    const to = graph.getLane(e.toLaneId)
    assert.ok(from && to)
    if (e.kind === 'laneChange') {
      assert.equal(from.isInternal, false, 'kein Spurwechsel von internen Spuren')
      assert.equal(to.isInternal, false, 'kein Spurwechsel auf interne Spuren')
      assert.equal(from.roadId, to.roadId, 'Spurwechsel nur auf derselben Strasse')
      assert.equal(from.layer, to.layer)
      assert.equal(from.travel, to.travel)
      assert.ok(graph.getLaneInfo(from.id).length >= 30, 'nur von Spuren ab 30 m')
      assert.equal(Math.abs(from.index - to.index), 1, 'nur benachbarte Spuren')
      assert.equal(e.maneuver, 'laneChange')
    }
    if (e.kind === 'successor' && to.isInternal && !from.isInternal) {
      // Erlaubte Abbiegebewegung: nur Manoever, die die Zufahrtsspur anbietet.
      assert.ok(from.maneuvers.includes(e.maneuver), from.id + ' -> ' + e.toLaneId + ' Manoever ' + e.maneuver)
      assert.ok(['straight', 'left', 'right'].includes(e.maneuver))
    }
    if (e.kind === 'layerTransition') {
      assert.equal(Math.abs(e.toLayer - e.fromLayer), 1)
    }
  }
  // Alle drei Grundmanoever kommen auf der Testmap vor.
  const maneuvers = new Set(edges.filter(e => e.kind === 'successor' && e.targetIsInternal).map(e => e.maneuver))
  for (const m of ['straight', 'left', 'right']) assert.ok(maneuvers.has(m), 'Manoever ' + m + ' fehlt')

  // Einbahnstrasse: nur Vorwaertsspuren, keine Kante fuehrt in Gegenrichtung.
  const oneWayRoad = testNet.getRoad('R_ONEWAY')
  assert.equal(oneWayRoad.oneWay, true)
  const oneWayLanes = testNet.getAllLanes().filter(l => l.roadId === 'R_ONEWAY')
  assert.ok(oneWayLanes.length > 0)
  assert.ok(oneWayLanes.every(l => l.travel === 'forward'))
  for (const e of edges) {
    const to = graph.getLane(e.toLaneId)
    const road = graph.getRoad(to.roadId)
    if (road && road.oneWay) assert.equal(to.travel, 'forward', 'Einbahn nur vorwaerts: ' + e.toLaneId)
    assert.ok(!/^R_ONEWAY:r/.test(e.toLaneId))
  }

  // Rampenverbindung exakt wie in der Testmap definiert.
  assert.equal(layerEdges.length, 1)
  assert.equal(layerEdges[0].fromLaneId, 'R_RAMP:r0')
  assert.equal(layerEdges[0].toLaneId, 'R_UPPER:f0')
  assert.equal(layerEdges[0].fromLayer, 0)
  assert.equal(layerEdges[0].toLayer, 1)
  assert.ok(layerEdges[0].distance > 0)
  assert.ok(graph.laneSpeedMps('R_MAIN_S:f0') > 0)
  assert.equal(graph.roadPriority('R_MAIN_S:f0'), ROAD_TYPE_PRIORITY.main)
  assert.ok(graph.roadPriority('R_MAIN_S:f0') < graph.roadPriority('R_T_ACCESS:f0'), 'Vorfahrt Hauptstrasse vor Zufahrt')
  assert.equal(graph.maxSpeedMps, 50 / 3.6)
})

test('RoutingGraph: räumliche Nachbarschaftsabfragen liefern echte Spuren', () => {
  const lane = graph.getLane('R_MAIN_S:f1')
  const nearest = graph.findNearestLane({ x: lane.start.x + 0.5, z: lane.start.z + 1.0 })
  assert.ok(nearest)
  assert.ok(nearest.laneId.startsWith('R_MAIN_S:'))
  assert.ok(nearest.distance < 4)
  assert.ok(Number.isFinite(nearest.s))

  const nearJ4 = graph.lanesWithinRadius({ x: 0, z: 0 }, 95)
  assert.ok(nearJ4.length >= 8, 'mehrere Spuren im Umkreis der Kreuzung')
  assert.ok(nearJ4.every(n => n.distance <= 95 + 1e-6))
  assert.ok(nearJ4.some(n => n.laneId.startsWith('R_MAIN_S:')))
  assert.ok(nearJ4.some(n => n.laneId.startsWith('R_T_E:')))
  assert.ok(nearJ4.every(n => !graph.getLane(n.laneId).isInternal), 'nur regulaere Strassenspuren')

  const upper = graph.lanesWithinRadius({ x: 170, z: -60 }, 40, { layer: 1 })
  assert.ok(upper.length >= 1)
  assert.ok(upper.every(n => graph.getLane(n.laneId).layer === 1))
  assert.ok(upper.some(n => n.laneId.startsWith('R_UPPER:')))
  assert.ok(!nearJ4.some(n => n.laneId.startsWith('R_UPPER:')), 'Ebene 0 enthaelt keine obere Strasse')

  assert.equal(graph.findNearestLane({ x: NaN, z: 0 }), null)
  assert.equal(graph.findNearestLane({ x: 5000, z: 5000 }, { maxDistance: 50 }), null)
})

test('Router: geradeaus, links, rechts, Ampel-unabhaengige Routen und Spurwechsel', () => {
  const straight = router.findRoute('R_MAIN_S:f0', 'R_MAIN_N:f0')
  assert.ok(straight)
  assert.equal(straight.laneIds[0], 'R_MAIN_S:f0')
  assert.equal(straight.laneIds[straight.laneIds.length - 1], 'R_MAIN_N:f0')
  assert.equal(straight.turns.straight, 1)
  assert.equal(straight.turns.left, 0)
  assert.equal(straight.turns.right, 0)
  assert.equal(straight.laneChanges, 0)
  assert.deepEqual(straight.layers, [0])
  assert.equal(straight.layerChange, false)
  assert.ok(straight.cost > 0 && straight.distance > 0)
  assert.ok(Object.isFrozen(straight))

  const left = router.findRoute('R_MAIN_S:f0', 'R_T_E:r0')
  assert.ok(left)
  assert.equal(left.turns.left, 1)
  const leftInternal = left.edges.find(e => e.kind === 'successor' && e.maneuver === 'left')
  assert.ok(leftInternal)
  assert.equal(leftInternal.toLaneId.startsWith('IX_J4:'), true)
  assert.equal(left.laneIds[left.laneIds.length - 1], 'R_T_E:r0')

  const right = router.findRoute('R_MAIN_S:f1', 'R_MAIN_E:f1')
  assert.ok(right)
  assert.equal(right.turns.right, 1)
  assert.equal(right.laneChanges, 0)
  assert.ok(right.edges.some(e => e.kind === 'successor' && e.maneuver === 'right'))
  assert.equal(right.laneIds[right.laneIds.length - 1], 'R_MAIN_E:f1')

  // Fuer die Rechtsabbiegerspur wird aus der Linksspur ein Spurwechsel noetig.
  const withChange = router.findRoute('R_MAIN_S:f0', 'R_MAIN_E:f1')
  assert.ok(withChange)
  assert.equal(withChange.laneChanges, 1)
  const lcIdx = withChange.edges.findIndex(e => e.kind === 'laneChange')
  assert.ok(lcIdx >= 0)
  assert.equal(withChange.edges[lcIdx].fromLaneId, 'R_MAIN_S:f0')
  assert.equal(withChange.edges[lcIdx].toLaneId, 'R_MAIN_S:f1')
  assert.equal(withChange.turns.right, 1)
  assert.ok(withChange.laneIds.includes('IX_J4:turn-22'))
  // Spurwechsel liegt vor der Kreuzung.
  assert.ok(lcIdx < withChange.edges.findIndex(e => e.targetIsInternal))

  // Gegen die Fahrtrichtung geht es nicht.
  assert.equal(router.findRoute('R_MAIN_S:f0', 'R_T_E:f0'), null)
  assert.equal(router.findRoute('R_MAIN_S:f0', 'R_MAIN_E:r0'), null)
})

test('Router: Einbahnstrassen werden eingehalten', () => {
  const toOneWay = router.findRoute('R_MAIN_S:f0', 'R_ONEWAY:f1')
  assert.ok(toOneWay)
  assert.equal(toOneWay.laneIds[toOneWay.laneIds.length - 1], 'R_ONEWAY:f1')
  const oneWayUsed = toOneWay.laneIds.filter(id => graph.getLane(id).roadId === 'R_ONEWAY')
  assert.ok(oneWayUsed.length > 0)
  assert.ok(oneWayUsed.every(id => graph.getLane(id).travel === 'forward'))
  assert.ok(!toOneWay.laneIds.some(id => /^R_ONEWAY:r/.test(id)))
  assert.ok(toOneWay.turns.left >= 1)
  assert.ok(toOneWay.intersections.includes('IX_JT'))

  // Rueckwaertsspur existiert nicht; von der Einbahn weg fuehrt kein Weg zurueck.
  assert.equal(testNet.getLane('R_ONEWAY:r0'), null)
  assert.equal(router.findRoute('R_MAIN_S:f0', 'R_ONEWAY:r0'), null)
  assert.equal(router.findRoute('R_ONEWAY:f0', 'R_MAIN_N:f0'), null)
  assert.equal(router.findRoute('R_ONEWAY:f1', 'R_MAIN_S:f0'), null)

  // Ueber verschiedene Strassen: Route nutzt mehrere benannte Strassentypen.
  const roads = new Set(toOneWay.laneIds.map(id => graph.getLane(id).roadId))
  assert.ok(roads.size >= 3)
  const types = new Set(toOneWay.laneIds.map(id => graph.roadType(id)).filter(Boolean))
  assert.ok(types.has('main') && types.has('side') && types.has('residential'))
})

test('Router: Ebenen, Rampenverbindungen und Sperren (Strasse, Spur, Kreuzung, Ebene)', () => {
  const ramp = router.findRoute('R_RAMP:r0', 'R_UPPER:f0')
  assert.ok(ramp)
  assert.equal(ramp.layerTransitions, 1)
  assert.equal(ramp.layerChange, true)
  assert.deepEqual(ramp.layers, [0, 1])
  assert.equal(ramp.startLayer, 0)
  assert.equal(ramp.goalLayer, 1)
  assert.ok(ramp.edges.some(e => e.kind === 'layerTransition'))

  const toUpper = router.findRoute('R_MAIN_S:f0', 'R_UPPER:f0')
  assert.ok(toUpper)
  assert.equal(toUpper.layerTransitions, 1)
  assert.equal(toUpper.goalLayer, 1)
  assert.ok(toUpper.laneIds.includes('R_RAMP:r0'))
  assert.ok(toUpper.laneChanges >= 1, 'Einordnung auf die Rampenspur noetig')

  // Ohne Verbindung bleibt die obere Ebene unerreichbar; von oben geht es nicht zurueck.
  assert.equal(router.findRoute('R_MAIN_S:f0', 'R_UG:f0'), null, 'Ebene -1 hat keine Rampenverbindung')
  assert.equal(router.findRoute('R_UPPER:f0', 'R_MAIN_N:f0'), null)
  assert.equal(router.findRoute('R_MAIN_S:f0', 'R_UPPER:f0', { allowLayerTransitions: false }), null)
  assert.equal(router.findRoute('R_RAMP:r0', 'R_UPPER:f0', { blockedLayers: [1] }), null)
  assert.equal(router.findRoute('R_MAIN_S:f0', 'R_UPPER:f0', { blockedRoads: ['R_RAMP'] }), null)
  assert.equal(router.findRoute('R_MAIN_S:f0', 'R_UPPER:f0', { avoidRoadTypes: ['ramp'] }), null)

  // Gesperrte Strassen, Spuren, Kreuzungen und Ziele.
  assert.equal(router.findRoute('R_MAIN_S:f0', 'R_MAIN_N:f0', { blockedRoads: ['R_MAIN_N'] }), null)
  assert.equal(router.findRoute('R_MAIN_S:f0', 'R_ONEWAY:f1', { blockedRoads: ['R_T_E'] }), null)
  assert.equal(router.findRoute('R_MAIN_S:f0', 'R_MAIN_N:f0', { blockedIntersections: ['IX_J4'] }), null)
  assert.equal(router.findRoute('R_MAIN_S:f0', 'R_MAIN_N:f0', { blockedLanes: ['R_MAIN_N:f0'] }), null)
  const blockedOtherLane = router.findRoute('R_MAIN_S:f0', 'R_MAIN_N:f0', { blockedLanes: ['R_MAIN_N:f1'] })
  assert.ok(blockedOtherLane)
  assert.ok(!blockedOtherLane.laneIds.includes('R_MAIN_N:f1'))
  // Ziel in gesperrter Ebene nicht erreichbar.
  assert.equal(router.findRoute('R_MAIN_S:f0', 'R_MAIN_N:f0', { blockedIntersections: ['IX_J4'], blockedLayers: [0] }), null)
  // Unbekannte Spuren liefern null.
  assert.equal(router.findRoute('gibt-es-nicht', 'R_MAIN_N:f0'), null)
  assert.equal(router.findRoute('R_MAIN_S:f0', 'gibt-es-nicht'), null)
})

test('Router: erweiterbare Kostenfunktion (Modell, Strafen, extraCost, Verbote)', () => {
  const base = router.findRoute('R_MAIN_S:f0', 'R_MAIN_N:f1')
  const penalized = router.findRoute('R_MAIN_S:f0', 'R_MAIN_N:f1', { lanePenalties: new Map([['R_MAIN_S:f1', 50]]) })
  assert.ok(base && penalized)
  assert.ok(base.laneIds.includes('R_MAIN_S:f1'))
  assert.ok(!penalized.laneIds.includes('R_MAIN_S:f1'), 'Strafspur wird umfahren')
  assert.ok(penalized.laneIds.includes('IX_J4:turn-16'))
  assert.ok(penalized.laneIds.includes('R_MAIN_N:f0'))

  const extra = router.findRoute('R_MAIN_S:f0', 'R_MAIN_N:f1', {
    extraCost: edge => (edge.toLaneId === 'R_MAIN_S:f1' ? 50 : 0),
  })
  assert.ok(extra)
  assert.ok(!extra.laneIds.includes('R_MAIN_S:f1'))
  assert.ok(base.cost < extra.cost + 1e-9 || extra.laneIds.join('>') !== base.laneIds.join('>'))

  const forbidden = router.findRoute('R_MAIN_S:f0', 'R_MAIN_E:f1', { forbidLaneChangeFrom: new Set(['R_MAIN_S:f0']) })
  assert.equal(forbidden, null, 'ohne Spurwechsel von f0 ist die Rechtsabbiegerspur nicht erreichbar')

  const baseRight = router.findRoute('R_MAIN_S:f1', 'R_MAIN_E:f1')
  const expensiveRight = router.findRoute('R_MAIN_S:f1', 'R_MAIN_E:f1', { model: { turnPenalties: { right: 20 } } })
  assert.ok(baseRight && expensiveRight)
  assert.ok(expensiveRight.cost > baseRight.cost + 5, 'hoehere Abbiegekosten erhoehen die Routenkosten')

  const noLaneChanges = router.findRoute('R_MAIN_S:f0', 'R_MAIN_N:f1', { model: { allowLaneChanges: false } })
  assert.equal(noLaneChanges, null, 'ohne Spurwechselkanten ist N:f1 von f0 nicht erreichbar')

  // Standardkostenfunktion ist direkt nutzbar und erweiterbar.
  const edge = graph.getEdges('R_MAIN_S:f1').find(e => e.maneuver === 'right')
  const ctx = { model: DEFAULT_COST_MODEL, graph, lanePenalties: null, extraCost: null }
  const plain = computeEdgeCost(edge, ctx)
  const extraCost = computeEdgeCost(edge, { ...ctx, extraCost: () => 7 })
  assert.ok(Math.abs(extraCost - (plain + 7)) < 1e-9)
  assert.equal(computeEdgeCost(edge, { ...ctx, extraCost: () => Infinity }), Infinity)
  assert.equal(computeEdgeCost(edge, { ...ctx, extraCost: () => false }), Infinity)
  assert.ok(plain > 0)
})

test('Router: Caching, LRU-Grenze, Schluesselsignatur und Determinismus', () => {
  const r = new TrafficRouter(graph, { maxCacheEntries: 3 })
  const a1 = r.findRoute('R_MAIN_S:f0', 'R_MAIN_N:f0')
  const a2 = r.findRoute('R_MAIN_S:f0', 'R_MAIN_N:f0')
  assert.equal(a1, a2, 'identische Route kommt aus dem Cache')
  assert.equal(r.stats.cacheHits, 1)
  assert.equal(r.stats.cacheMisses, 1)
  assert.ok(r.getCacheSize() >= 1)

  // Unterschiedliche Optionen haben unterschiedliche Schluessel.
  const b1 = r.findRoute('R_MAIN_S:f0', 'R_MAIN_N:f0', { blockedLanes: ['R_MAIN_S:f1'] })
  const b2 = r.findRoute('R_MAIN_S:f0', 'R_MAIN_N:f0', { blockedLanes: ['R_MAIN_S:f1'] })
  assert.equal(b1, b2)
  assert.equal(r.stats.cacheHits, 2)

  // extraCost-Routen werden nicht gecacht (Funktion nicht serialisierbar).
  const e1 = r.findRoute('R_MAIN_S:f0', 'R_MAIN_N:f1', { extraCost: () => 0 })
  const e2 = r.findRoute('R_MAIN_S:f0', 'R_MAIN_N:f1', { extraCost: () => 0 })
  assert.ok(e1 && e2)
  assert.notEqual(e1, e2)

  // LRU-Grenze: mehr verschiedene Anfragen als Plaetze.
  r.findRoute('R_MAIN_S:f0', 'R_MAIN_N:f1')
  r.findRoute('R_MAIN_S:f0', 'R_MAIN_E:f1')
  r.findRoute('R_MAIN_S:f0', 'R_T_E:r0')
  r.findRoute('R_MAIN_S:f0', 'R_ONEWAY:f1')
  assert.ok(r.getCacheSize() <= 3, 'Cache bleibt begrenzt')
  const cachedRoutes = [...r.cache.values()]
  assert.ok(cachedRoutes.length >= 1)
  for (const route of cachedRoutes) assert.ok(route.cost >= 0)

  // Deterministisch: zwei unabhaengige Router liefern identische Routen.
  const r2 = new TrafficRouter(graph)
  for (const goal of ['R_MAIN_N:f0', 'R_MAIN_N:f1', 'R_MAIN_E:f1', 'R_T_E:r0', 'R_ONEWAY:f1', 'R_UPPER:f0']) {
    const x = new TrafficRouter(graph).findRoute('R_MAIN_S:f0', goal)
    const y = new TrafficRouter(graph).findRoute('R_MAIN_S:f0', goal)
    assert.deepEqual(x?.laneIds, y?.laneIds)
    assert.deepEqual(x?.edges.map(e => [e.kind, e.maneuver, e.toLaneId]), y?.edges.map(e => [e.kind, e.maneuver, e.toLaneId]))
    assert.equal(r2.findRoute('R_MAIN_S:f0', goal)?.cost ?? null, x?.cost ?? null)
  }

  // Signatur beschreibt den verbleibenden Routenteil.
  const route = router.findRoute('R_MAIN_S:f0', 'R_MAIN_E:f1')
  const sig0 = remainingRouteSignature(route, 'R_MAIN_S:f0')
  const sig1 = remainingRouteSignature(route, 'R_MAIN_S:f1')
  assert.notEqual(sig0, sig1)
  assert.ok(sig0.includes('R_MAIN_E:f1'))
})

test('Router: A*-Heuristik und Routenqualitaet auf der organischen Stadt', () => {
  const cg = new RoutingGraph(city.network)
  const cr = new TrafficRouter(cg, { maxCacheEntries: 200 })
  const starts = cg.getSpawnableLaneIds()
  assert.ok(starts.length >= 50)
  assert.ok(cg.getStats().laneChangeEdges >= 50)
  assert.ok(cg.getStats().layerTransitionEdges >= 1, 'Rampenverbindungen der Stadt sind im Graph')
  const rng = createRng(2026)
  const dests = cg.getReachableLaneIds().filter(id => !cg.getLane(id).isInternal)
  let found = 0
  let laneChanges = 0
  let layerRoutes = 0
  let expansionsSum = 0
  for (let i = 0; i < 24; i++) {
    const start = starts[Math.floor(rng.next() * starts.length)]
    const goal = dests[Math.floor(rng.next() * dests.length)]
    const route = cr.findRoute(start, goal)
    if (!route) continue
    found++
    expansionsSum += route.expansions
    if (route.laneChanges > 0) laneChanges++
    if (route.layerTransitions > 0) layerRoutes++
    assert.equal(route.laneIds[0], start)
    assert.equal(route.laneIds[route.laneIds.length - 1], goal)
    // Jede Kante verbindet aufeinanderfolgende Spuren der Route.
    for (let k = 0; k < route.edges.length; k++) {
      assert.equal(route.edges[k].fromLaneId, route.laneIds[k])
      assert.equal(route.edges[k].toLaneId, route.laneIds[k + 1])
    }
    // Sinnvolle Route: keine doppelten Spuren (keine Schleife) und endliche Kosten.
    assert.equal(new Set(route.laneIds).size, route.laneIds.length)
    assert.ok(Number.isFinite(route.cost) && route.cost > 0)
    assert.equal(route.goalLayer, cg.getLane(goal).layer)
  }
  assert.ok(found >= 18, 'die meisten Zufallsrouten sind moeglich')
  assert.ok(laneChanges >= 1, 'Routen nutzen Spurwechsel')
  assert.ok(expansionsSum / found < 2000, 'A* bleibt deutlich unter voller Graph-Expansion (Durchschnitt ' + (expansionsSum / found).toFixed(0) + ')')

  // Zwei wiederholte Anfragen treffen den Cache; die Stadt hat tausende Kanten.
  cr.clearCache()
  const s0 = starts[0]
  let g0 = null
  for (const cand of dests) {
    if (cand === s0) continue
    if (cr.findRoute(s0, cand)) { g0 = cand; break }
  }
  assert.ok(g0, 'erreichbares Ziel ab ' + s0)
  const hitsBefore = cr.stats.cacheHits
  cr.findRoute(s0, g0)
  assert.equal(cr.stats.cacheHits, hitsBefore + 1)
  // Rampenziel (Ebene 1) ist erreichbar.
  const upperLanes = [...cg.laneById.values()].filter(l => l.layer === 1 && !l.isInternal).map(l => l.id)
  assert.ok(upperLanes.length >= 1)
  let okUpper = 0
  outer: for (const upper of upperLanes.slice(0, 8)) {
    for (const st of starts) {
      if (st === upper) continue
      const route = cr.findRoute(st, upper)
      if (route) {
        okUpper++
        assert.ok(route.layerTransitions >= 1)
        assert.equal(route.goalLayer, 1)
        continue outer
      }
    }
  }
  assert.ok(okUpper >= 1, 'mindestens ein Ziel auf Ebene 1 ist erreichbar')
})

test('Zielkatalog: Kategorien, Gewichte, Viertel, Parken, Infrastruktur und Ebenen', () => {
  const catalog = new DestinationCatalog({ network: city.network, graph: new RoutingGraph(city.network, { costModel: DEFAULT_COST_MODEL }), city })
  const stats = catalog.getStats()
  assert.ok(stats.lanes > 100)
  assert.ok(stats.roadPositionLanes > 50)
  assert.equal(stats.districts, city.districts.length)
  assert.ok(stats.districts >= 8)
  // Standardstadt hat nach der Vierteltyp-Korrektur Gewerbe statt Downtown;
  // der Zielkatalog braucht mindestens einen Zentrumstyp.
  assert.ok((stats.districtsByType.downtown || 0) + (stats.districtsByType.commercial || 0) >= 1, 'mindestens ein Zentrumsviertel')
  assert.ok(stats.districtsByType.residential >= 1)
  assert.ok(stats.districtsByType.industrial >= 1)
  assert.ok(stats.infrastructure >= 10)
  assert.ok(stats.parking >= 2, 'Parkziele vorhanden')
  assert.ok(stats.garageTargets >= 1, 'mindestens ein Parkhaus')
  assert.ok(stats.undergroundTargets >= 1, 'mindestens eine Tiefgarage')
  assert.ok(stats.ramps >= 1, 'mindestens ein Rampenziel')
  assert.ok(stats.layerTargets >= 1, 'mindestens ein Ziel auf einer anderen Ebene')
  assert.ok(stats.infrastructureByKind.parkingGarage >= 1)
  assert.ok(stats.infrastructureByKind.undergroundGarage >= 1)
  assert.deepEqual(stats.weights, { ...DEFAULT_DESTINATION_WEIGHTS })

  const cg = catalog.graph
  const rng = createRng(99)
  // Jede Kategorie liefert passende Ziele.
  for (let i = 0; i < 12; i++) {
    const road = catalog.pick(rng, { types: ['roadPosition'] })
    assert.equal(road.type, DESTINATION_TYPES.ROAD_POSITION)
    assert.equal(road.park, road.deadEnd)
    assert.ok(cg.getLane(road.laneId) && !cg.getLane(road.laneId).isInternal)
    assert.ok(cg.isReachable(road.laneId))
    assert.ok(road.s >= 2 && road.s <= cg.getLaneInfo(road.laneId).length - 2 + 1e-6)
  }
  const industrial = catalog.pick(createRng(7), { types: ['district'], districtType: 'industrial' })
  assert.ok(industrial)
  assert.equal(industrial.type, DESTINATION_TYPES.DISTRICT)
  assert.equal(industrial.districtType, 'industrial')
  assert.ok(industrial.districtId)
  assert.ok(industrial.label)

  const parking = catalog.pick(createRng(3), { types: ['parking'] })
  assert.ok(parking)
  assert.equal(parking.type, DESTINATION_TYPES.PARKING)
  assert.ok(PARKING_KINDS.includes(parking.kind), 'Parkziel ist Parkhaus, Tiefgarage oder Parkplatz')
  assert.equal(parking.park, true)

  const garage = catalog.pick(createRng(4), { types: ['parking'], kind: 'parkingGarage' })
  if (garage) {
    assert.equal(garage.kind, 'parkingGarage')
    assert.equal(garage.park, true)
  }
  const underground = catalog.pick(createRng(5), { types: ['parking'], kind: 'undergroundGarage' })
  if (underground) assert.equal(underground.kind, 'undergroundGarage')

  const layerDest = catalog.pick(createRng(11), { layer: 1 })
  if (layerDest) {
    assert.equal(layerDest.layer, 1)
    assert.equal(cg.getLane(layerDest.laneId).layer, 1)
  }
  const infra = catalog.pick(rng, { types: ['infrastructure'] })
  assert.ok(infra && infra.type === DESTINATION_TYPES.INFRASTRUCTURE)
  assert.ok(infra.infrastructureId)
  const rampDest = catalog.pick(createRng(17), { types: ['infrastructure'], kind: 'ramp' })
  if (rampDest) assert.equal(rampDest.layerChangeTarget, true, 'Rampenziel markiert Ebenenwechsel')
  // Deterministisch bei gleichem Seed.
  const a = catalog.pick(createRng(123), { types: ['roadPosition'] })
  const b = catalog.pick(createRng(123), { types: ['roadPosition'] })
  assert.deepEqual(a, b)
  // Filter, die nichts anbieten, liefern null.
  assert.equal(catalog.pick(rng, { types: ['district'], districtType: 'does-not-exist' }), null)
})

test('Zielkatalog: erreichbare Ziele, Startspuren und Ausschluss unerreichbarer Lanes', () => {
  const cg = new RoutingGraph(testNet)
  const cr = new TrafficRouter(cg)
  const catalog = new DestinationCatalog({ network: testNet, graph: cg, city: null })
  const catStats = catalog.getStats()
  assert.ok(catStats.lanes > 10)
  assert.equal(catStats.districts, 0)
  assert.ok(!catalog.roadPositionLanes.some(rec => rec.laneId.startsWith('R_UG')))
  assert.ok(!catalog.laneRecordById.has('R_UG:f0'))
  assert.equal(catalog.laneRecordById.get('R_ONEWAY:f0').deadEnd, true, 'Sackgassen sind nur als Parkziel markiert')
  assert.ok(!catalog.roadPositionLanes.some(rec => rec.laneId === 'R_ONEWAY:f0' && !rec.deadEnd))

  const rng = createRng(55)
  for (let i = 0; i < 15; i++) {
    const start = catalog.pickStartLane(rng)
    assert.ok(start)
    assert.ok(cg.isSpawnable(start))
    assert.ok(cg.getLaneInfo(start).length >= 14)
    const res = catalog.pickRoutable(rng, { router: cr, startLaneId: start, tries: 8 })
    assert.ok(res, 'routbares Ziel ab ' + start)
    assert.equal(res.route.laneIds[0], start)
    assert.equal(res.route.laneIds[res.route.laneIds.length - 1], res.destination.laneId)
    assert.notEqual(res.destination.laneId, 'R_UG:f0')
    assert.ok(catalog.laneRecordById.has(res.destination.laneId))
    assert.ok(cg.isReachable(res.destination.laneId))
  }
  // Ausgeschlossene Startspur wird bei der Startwahl respektiert.
  const excluded = new Set(cg.getSpawnableLaneIds().slice(0, cg.getSpawnableLaneIds().length - 1))
  const onlyLeft = catalog.pickStartLane(rng, { excludeLaneIds: excluded })
  assert.equal(onlyLeft, cg.getSpawnableLaneIds()[cg.getSpawnableLaneIds().length - 1])
  // Mit gesperrten Zielen weicht pickRoutable aus; ohne Moeglichkeit -> null.
  const blocked = { routeOptions: { blockedRoads: ['R_MAIN_N', 'R_MAIN_E', 'R_T_E', 'R_ONEWAY', 'R_T_ACCESS', 'R_LN', 'R_IND_S', 'R_MAIN_R', 'R_PARKING', 'R_RAMP', 'R_UPPER', 'R_MAIN_S', 'R_UG'] } }
  const none = catalog.pickRoutable(rng, { router: cr, startLaneId: 'R_MAIN_S:f0', routeOptions: blocked.routeOptions })
  assert.equal(none, null)
})

test('Ampelschnittstelle: Standard gruen, statische Overrides und Hooks', () => {
  assert.equal(normalizeSignalState('green'), SIGNAL_STATES.GREEN)
  assert.equal(normalizeSignalState('rot'), SIGNAL_STATES.RED)
  assert.equal(normalizeSignalState('gelb'), SIGNAL_STATES.YELLOW)
  assert.equal(normalizeSignalState('unbekannt'), SIGNAL_STATES.UNKNOWN)

  const base = createDefaultSignalProvider()
  assert.ok(base instanceof TrafficSignalProvider)
  assert.equal(base.getState('IX_J4', 'R_MAIN_S:f0', 0), 'green')
  assert.doesNotThrow(() => {
    base.prepare({})
    base.onVehicleWaiting('veh-1', 'IX_J4', 'R_MAIN_S:f0', 1)
    base.onVehiclePassed('veh-1', 'IX_J4', 'R_MAIN_S:f0', 2)
    base.reset()
  })
  assert.equal(base.describe().type, 'green-default')

  const stat = createStaticSignalProvider({ IX_J4: { 'R_MAIN_S:f0': 'red' } })
  assert.ok(stat instanceof StaticSignalProvider)
  assert.equal(stat.getState('IX_J4', 'R_MAIN_S:f0', 0), 'red')
  assert.equal(stat.getState('IX_J4', 'R_MAIN_S:f1', 0), 'green')
  stat.setState('IX_J4', '*', 'yellow')
  assert.equal(stat.getState('IX_J4', 'R_MAIN_S:f0', 0), 'red', 'exakter Eintrag schlaegt Wildcard')
  assert.equal(stat.getState('IX_J4', 'R_MAIN_S:f1', 0), 'yellow')
  assert.equal(stat.getState('IX_JL', 'R_MAIN_E:f0', 0), 'green')
  stat.clear('IX_J4')
  assert.equal(stat.getState('IX_J4', 'R_MAIN_S:f0', 0), 'green')
  assert.equal(stat.getState('IX_J4', 'R_MAIN_S:f1', 0), 'green')
  stat.setState('IX_J4', 'R_MAIN_S:f1', 'green')
  assert.equal(stat.describe().overrides, 0, 'Zuruecksetzen auf Standard entfernt Override')
  const arr = new StaticSignalProvider([{ intersectionId: 'IX_J4', laneId: '*', state: 'red' }], { defaultState: 'green' })
  assert.equal(arr.getState('IX_J4', 'irgendeine', 0), 'red')
  assert.equal(stat.defaultState, 'green')
})

test('Deadlock-Helfer: Wartezyklen, Routenschleifen, Opferwahl und Klassifikation', () => {
  assert.deepEqual(detectWaitForCycles(new Map()), [])
  assert.deepEqual(detectWaitForCycles(new Map([['a', ['b']], ['b', []]])), [])
  const two = detectWaitForCycles(new Map([['a', ['b']], ['b', ['a']]]))
  assert.deepEqual(two, [['a', 'b']])
  const three = detectWaitForCycles({ a: ['b'], b: ['c'], c: ['a'], d: ['a'] })
  assert.deepEqual(three, [['a', 'b', 'c']])
  // Kanonische Rotation beginnt bei der kleinsten ID, deterministisch sortiert.
  const rotated = detectWaitForCycles(new Map([['z', ['m']], ['m', ['z']]]))
  assert.deepEqual(rotated, [['m', 'z']])
  // Selbstbezug und unbekannte Verweise erzeugen keinen falschen Zyklus.
  assert.deepEqual(detectWaitForCycles(new Map([['a', ['a', 'x']], ['b', ['a']]])), [])

  const visits = [
    { laneId: 'A', time: 1 },
    { laneId: 'B', time: 5 },
    { laneId: 'A', time: 8 },
  ]
  const loop = detectRouteLoop(visits, 'A', 10, 30)
  assert.ok(loop)
  assert.equal(loop.laneId, 'A')
  assert.equal(loop.visits, 2)
  assert.equal(loop.elapsed, 9)
  assert.equal(detectRouteLoop(visits, 'A', 10, 1), null, 'alte Besuche ausserhalb des Fensters')
  const recentLoop = detectRouteLoop(visits, 'A', 10, 5)
  assert.equal(recentLoop.visits, 1)
  assert.equal(recentLoop.elapsed, 2)
  assert.equal(detectRouteLoop(visits, 'C', 10, 30), null)
  assert.equal(detectRouteLoop([{ laneId: 'A', time: 1 }], 'A', 2, 30), null)
  assert.equal(detectRouteLoop(null, 'A', 2, 30), null)
  assert.deepEqual([...recentLaneSet(visits, 10, 6)], ['B', 'A'])
  assert.deepEqual([...recentLaneSet(visits, 10, 2)], ['A'])
  assert.deepEqual([...recentLaneSet(visits, 10, 1)], [])

  assert.equal(chooseCycleVictim(['veh-2', 'veh-10', 'veh-3']), 'veh-10')
  assert.equal(chooseCycleVictim(['veh-b', 'veh-a']), 'veh-b')
  assert.equal(chooseCycleVictim([]), null)

  assert.equal(classifyBlockage({ entryPlan: { intersectionId: 'IX_J4' } }), 'intersection')
  assert.equal(classifyBlockage({ laneChange: { toLaneId: 'X' } }), 'laneChange')
  assert.equal(classifyBlockage({ stopReason: 'downstreamBlocked' }), 'downstreamBlocked')
  assert.equal(classifyBlockage({ stopReason: 'signal' }), 'signal')
  assert.equal(classifyBlockage({ leadVehicleId: 'veh-1' }), 'leaderStopped')
  assert.equal(classifyBlockage({ stopReason: 'laneEnd' }), 'laneEnd')
  assert.equal(classifyBlockage({}), 'unknown')
})

test('Zustaende und Parameter: vollstaendige Zustandsliste und gueltige Standardwerte', () => {
  const expected = [
    'idle', 'driving', 'approachingIntersection', 'waitingAtTrafficLight',
    'changingLane', 'turning', 'yielding', 'enteringRamp', 'leavingRamp',
    'parking', 'blocked',
  ]
  assert.deepEqual(Object.values(TRAFFIC_STATES), expected)
  assert.equal(new Set(expected).size, 11)
  assert.ok(DEFAULT_AGENT_PARAMS.maxAccel > 0)
  assert.ok(DEFAULT_AGENT_PARAMS.comfortBrake > 0 && DEFAULT_AGENT_PARAMS.maxBrake > DEFAULT_AGENT_PARAMS.comfortBrake)
  assert.ok(DEFAULT_AGENT_PARAMS.minGap >= 1.5 && DEFAULT_AGENT_PARAMS.timeHeadway >= 1)
  assert.ok(DEFAULT_COST_MODEL.minLaneChangeLength >= 20)
})

test('Kernmodule bleiben frei von Three.js, DOM, Spielmodulen, Rasterbegriffen und 38-m-Annahmen', async () => {
  const files = fs.readdirSync(trafficRoot).filter(f => f.endsWith('.js'))
  assert.ok(files.length >= 11, 'Traffic-Module fehlen: ' + files.join(', '))
  for (const required of [
    'traffic-types.js', 'lane-geometry.js', 'routing-graph.js', 'router.js', 'destinations.js',
    'traffic-signals.js', 'intersection-controller.js', 'signal-system.js', 'deadlock.js', 'traffic-agent.js', 'traffic-sim.js',
  ]) {
    assert.ok(files.includes(required), required + ' fehlt')
  }
  for (const file of files) {
    if (file === 'traffic-viewer.js') continue
    const raw = fs.readFileSync(path.join(trafficRoot, file), 'utf8')
    const code = raw.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, '')
    assert.ok(!/from\s+['"][^'"]*three[^'"]*['"]/.test(code), file + ' darf kein Three.js importieren')
    assert.ok(!/from\s+['"][^'"]*\/game\//.test(code), file + ' darf kein Spielmodul importieren')
    assert.ok(!/from\s+['"][^'"]*\/city\//.test(code), file + ' darf nicht vom Stadtgenerator abhaengen')
    assert.ok(!/\b(document|window|HTMLElement|localStorage|requestAnimationFrame)\b/.test(code), file + ' darf kein DOM nutzen')
    assert.ok(!/\b(grid|Grid|GRID|cellSize|GRID_SIZE|CELL_SIZE|gridSpacing)\b/.test(code), file + ' enthaelt Rasterbegriffe')
    assert.ok(!/\b38\b/.test(code), file + ' enthaelt die Zahl 38 (Legacy-Raster)')
    const imports = [...code.matchAll(/from\s+['"]([^'"]+)['"]/g)].map(m => m[1])
    for (const spec of imports) {
      assert.ok(spec.startsWith('./') || spec.startsWith('../map/') || spec === '../core/rng.js',
        file + ': unerlaubter Import ' + spec)
    }
  }
  // Nur der optionale Betrachter nutzt Three.js (Vendor-Datei) und kein Spielmodul.
  const viewer = fs.readFileSync(path.join(trafficRoot, 'traffic-viewer.js'), 'utf8')
  assert.ok(viewer.includes('../../vendor/three.module.js'))
  assert.ok(!/from\s+['"][^'"]*\/game\//.test(viewer))
  assert.ok(!viewer.includes('src/main.js'))
  const mod = await import(pathToFileURL(path.join(trafficRoot, 'traffic-viewer.js')).href)
  assert.equal(typeof mod.startTrafficViewer, 'function')
})

test('Verkehrsseite ist eigenstaendig und das Legacy-Spiel bleibt unberuehrt', () => {
  const html = fs.readFileSync(path.join(gameRoot, 'traffic-sim.html'), 'utf8')
  assert.ok(html.includes('<canvas id="view"'))
  assert.ok(html.includes('<aside id="panel"'))
  assert.ok(html.includes('<script type="module" src="src/traffic/traffic-viewer.js"></script>'))
  assert.equal((html.match(/<script\b/g) || []).length, 1, 'kein Inline-Skript in der Verkehrsseite')
  assert.ok(!html.includes('src/main.js'))
  assert.ok(!html.includes('RuhrCity.html'))
  // Legacy-Grid bleibt vorhanden und unveraendert eingebunden.
  const legacy = fs.readFileSync(path.join(gameRoot, 'RuhrCity.html'), 'utf8')
  assert.ok(legacy.includes('<script type="module" src="src/main.js"></script>'))
  assert.ok(fs.existsSync(path.join(gameRoot, 'src', 'main.js')))
  assert.ok(fs.existsSync(path.join(gameRoot, 'src', 'game')))
  // Keine Traffic-Datei liegt im Legacy-Spielordner.
  const gameFiles = fs.readdirSync(path.join(gameRoot, 'src', 'game'))
  const newTrafficModules = ['traffic-sim.js', 'traffic-agent.js', 'traffic-viewer.js', 'traffic-signals.js', 'signal-system.js', 'traffic-types.js', 'intersection-controller.js', 'deadlock.js', 'destinations.js', 'routing-graph.js', 'router.js', 'lane-geometry.js']
  assert.ok(!newTrafficModules.some(f => gameFiles.includes(f)), 'keine Phase-4-Datei im Legacy-Spielordner')
  const trafficFiles = fs.readdirSync(trafficRoot)
  assert.ok(trafficFiles.includes('traffic-sim.js'))
  assert.ok(trafficFiles.includes('traffic-viewer.js'))
  // Bestehende Betrachter und Kernmodule bleiben vorhanden.
  assert.ok(fs.existsSync(path.join(gameRoot, 'organic-city.html')))
  assert.ok(fs.existsSync(path.join(trafficRoot, 'traffic-agent.js')))
})
