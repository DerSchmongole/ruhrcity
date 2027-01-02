import test from 'node:test'
import assert from 'node:assert/strict'
import { buildTestMap } from '../RuhrCity/src/map/test-map.js'
import {
  buildCollisionData,
  NetworkCollisionData,
} from '../RuhrCity/src/map/collision-data.js'

function midOf(net, laneId) {
  const lane = net.getLane(laneId)
  return net.laneManager.samplePoint(laneId, lane.length / 2)
}

test('Kollisionsdaten werden getrennt je Ebene aufgebaut und abgefragt', () => {
  const map = buildTestMap()
  const net = map.network
  const col = buildCollisionData(net)
  assert.ok(col instanceof NetworkCollisionData)
  assert.deepEqual(col.getLayers(), [-1, 0, 1])
  assert.equal(col.lanes.length, net.getStats().lanes)
  assert.equal(col.lanes.length, 80)
  assert.equal(col.intersections.length, 4)
  assert.equal(col.layerTransitions.length, 1)

  // Jede Spur liegt genau in ihrer Ebene und ist abfragbar.
  const midOneWay = midOf(net, 'R_ONEWAY:f0')
  const hits0 = col.queryLanesAt(midOneWay, 0)
  assert.ok(hits0.some(l => l.laneId === 'R_ONEWAY:f0'), 'Einbahnspur muss auf Ebene 0 gefunden werden')
  assert.ok(hits0.every(l => l.layer === 0))
  assert.equal(col.queryLanesAt(midOneWay, -1).length, 0, 'Ebene -1 darf nicht auf Ebene 0 durchschlagen')
  assert.equal(col.queryLanesAt(midOneWay, 1).length, 0)

  // Obere Strasse (Ebene 1) nur auf Ebene 1.
  const midUpper = midOf(net, 'R_UPPER:f0')
  assert.ok(col.queryLanesAt(midUpper, 1).some(l => l.laneId === 'R_UPPER:f0'))
  assert.equal(col.queryLanesAt(midUpper, 0).length, 0)
  assert.equal(col.queryLanesAt(midUpper, -1).length, 0)

  // Tunnelstrasse (Ebene -1) nur auf Ebene -1.
  const midUnderground = midOf(net, 'R_UG:f0')
  assert.ok(col.queryLanesAt(midUnderground, -1).some(l => l.laneId === 'R_UG:f0'))
  assert.equal(col.queryLanesAt(midUnderground, 0).length, 0)
  assert.equal(col.queryLanesAt(midUnderground, 1).length, 0)

  // Summe der Spuren je Ebene entspricht der Gesamtzahl.
  const perLayer = col.getLayers().reduce((sum, layer) => sum + col.getLanesOnLayer(layer).length, 0)
  assert.equal(perLayer, col.lanes.length)
  assert.equal(col.queryLanesAt(midOneWay, 0, 1).length >= 1, true)
})

test('Kollisionsdaten trennen Kreuzungen und Ebenenverbindungen', () => {
  const { network: net } = buildTestMap()
  const col = buildCollisionData(net)
  assert.equal(col.getIntersectionsOnLayer(0).length, 4)
  assert.equal(col.getIntersectionsOnLayer(1).length, 0)
  assert.equal(col.getIntersectionsOnLayer(-1).length, 0)
  assert.equal(col.findIntersectionAt({ x: 0, z: 0 }, 0).id, 'IX_J4')
  assert.equal(col.findIntersectionAt({ x: 0, z: 0 }, 1), null)
  assert.equal(col.findIntersectionAt({ x: 90, z: 0 }, 0).id, 'IX_JL')
  assert.equal(col.findIntersectionAt({ x: 170, z: 0 }, 0).id, 'IX_JR')

  const transitions = col.getLayerTransitions()
  assert.equal(transitions.length, 1)
  const t = transitions[0]
  assert.equal(t.fromLaneId, 'R_RAMP:r0')
  assert.equal(t.toLaneId, 'R_UPPER:f0')
  assert.equal(t.fromLayer, 0)
  assert.equal(t.toLayer, 1)
  const fromLane = net.getLane('R_RAMP:r0')
  const toLane = net.getLane('R_UPPER:f0')
  assert.deepEqual(t.from, fromLane.end)
  assert.deepEqual(t.to, toLane.start)
  assert.equal(col.getLayerTransitions(0).length, 1)
  assert.equal(col.getLayerTransitions(1).length, 1)
  assert.equal(col.getLayerTransitions(-1).length, 0)
})

test('Kollisionsdaten liefern Einbahn- und Fahrtrichtungsregeln fuer das Fahrverhalten', () => {
  const { network: net } = buildTestMap()
  const col = buildCollisionData(net)
  const ow = col.getLane('R_ONEWAY:f0')
  assert.equal(ow.oneWay, true)
  assert.equal(ow.travel, 'forward')
  assert.equal(ow.roadType, 'residential')
  assert.equal(ow.width, 3, 'Spurbreite = Strassenbreite / Spuranzahl')
  // Einbahn nur in Vorwaertsrichtung (Norden, -z) nutzbar.
  assert.equal(col.canUseLane('R_ONEWAY:f0', { x: 0, z: -1 }), true)
  assert.equal(col.canUseLane('R_ONEWAY:f0', { x: 0, z: 1 }), false)
  assert.equal(col.canUseLane('R_ONEWAY:f1', { x: 0, z: -1 }), true)
  assert.equal(col.canUseLane('R_ONEWAY:f1', { x: 0, z: 1 }), false)
  // Normale Strasse: nur in Fahrtrichtung der jeweiligen Spur.
  const northLane = col.getLane('R_MAIN_S:f0')
  assert.equal(northLane.oneWay, false)
  assert.equal(col.canUseLane('R_MAIN_S:f0', { x: 0, z: -1 }), true)
  assert.equal(col.canUseLane('R_MAIN_S:f0', { x: 0, z: 1 }), false)
  const southLane = col.getLane('R_MAIN_S:r0')
  assert.equal(col.canUseLane('R_MAIN_S:r0', { x: 0, z: 1 }), true)
  assert.equal(col.canUseLane('R_MAIN_S:r0', { x: 0, z: -1 }), false)
  // Unbekannte Spur oder ungueltige Richtung.
  assert.equal(col.canUseLane('GIBT_ES_NICHT', { x: 1, z: 0 }), false)
  assert.equal(col.canUseLane('R_ONEWAY:f0', { x: 0, z: 0 }), false)
  assert.equal(col.getLane('GIBT_ES_NICHT'), null)
  // Interne Spuren haben eine eigene Breite und sind Teil der Kollisionsdaten.
  const internal = col.lanes.find(l => l.isInternal)
  assert.ok(internal)
  assert.equal(internal.width, 2.3)
  assert.equal(col.getLane(internal.laneId).intersectionId.length > 0, true)
})

test('Kollisionsdaten sind aus dem Snapshot reproduzierbar und JSON-serialisierbar', () => {
  const map = buildTestMap()
  const fromManager = buildCollisionData(map.network)
  const fromSnapshot = buildCollisionData(map.network.toJSON())
  const a = fromManager.toJSON()
  const b = fromSnapshot.toJSON()
  assert.equal(a.kind, 'network-collision-data')
  assert.equal(a.version, 1)
  assert.deepEqual(a.layers, b.layers)
  assert.deepEqual(a.lanes.map(l => l.laneId), b.lanes.map(l => l.laneId))
  assert.deepEqual(a.intersections, b.intersections)
  assert.deepEqual(a.layerTransitions, b.layerTransitions)
  const roundtrip = JSON.parse(JSON.stringify(a))
  assert.equal(roundtrip.lanes.length, 80)
  assert.equal(roundtrip.intersections.length, 4)
  assert.equal(roundtrip.layerTransitions.length, 1)
  assert.deepEqual(roundtrip.layers, [-1, 0, 1])
  // Abfragen funktionieren auch auf einem Daten-Snapshot.
  const mid = midOf(map.network, 'R_ONEWAY:f0')
  assert.ok(fromSnapshot.queryLanesAt(mid, 0).some(l => l.laneId === 'R_ONEWAY:f0'))
  assert.equal(fromSnapshot.canUseLane('R_ONEWAY:f0', { x: 0, z: 1 }), false)
})
