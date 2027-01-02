import test from 'node:test'
import assert from 'node:assert/strict'
import { RoadNetworkManager } from '../RuhrCity/src/map/road-network-manager.js'
import { TRAVEL_DIRECTIONS, CONNECTION_KINDS } from '../RuhrCity/src/map/network-types.js'
import { makeFourArmNetwork } from './helpers/map-fixtures.mjs'

test('LaneManager legt Spuren mit stabilen IDs, Offsets und Fahrtrichtungen an', () => {
  const net = new RoadNetworkManager()
  const a = net.addNode({ id: 'A', x: 10, z: 5, layer: 0 })
  const b = net.addNode({ id: 'B', x: 110, z: 5, layer: 0 })
  const road = net.addRoad({
    id: 'MAIN', name: 'Hauptstrasse', start: { x: 10, z: 5 }, end: { x: 110, z: 5 },
    startNodeId: a.id, endNodeId: b.id, type: 'main', laneCount: 4, layer: 0,
  })
  assert.deepEqual(road.laneIds, ['MAIN:f0', 'MAIN:f1', 'MAIN:r0', 'MAIN:r1'])
  const f0 = net.lanes.get('MAIN:f0')
  const f1 = net.lanes.get('MAIN:f1')
  const r0 = net.lanes.get('MAIN:r0')
  const r1 = net.lanes.get('MAIN:r1')
  // Fahrtrichtung Osten; links = Norden (-z), rechts = Sueden (+z)
  assert.equal(f0.travel, TRAVEL_DIRECTIONS.FORWARD)
  assert.equal(r0.travel, TRAVEL_DIRECTIONS.REVERSE)
  assert.deepEqual(f0.direction, { x: 1, z: 0 })
  assert.deepEqual(r0.direction, { x: -1, z: 0 })
  assert.ok(f0.start.z < f1.start.z, 'f0 ist linkeste Spur (Norden), f1 rechts')
  assert.ok(r0.start.z > r1.start.z, 'r0 ist in Fahrtrichtung Westen linkeste Spur (Sueden)')
  assert.equal(f0.roadId, 'MAIN')
  assert.equal(f0.layer, 0)
  assert.equal(f0.type, 'straight')
  assert.deepEqual(f0.maneuvers, ['straight'])
  assert.equal(f0.start.x, 10)
  assert.equal(f0.end.x, 110)
  assert.equal(f0.stopPosition.x, f0.end.x)
  assert.ok(f0.start.z > 5 && f0.start.z < 5 + 3.5)

  // Spurwechsel: beide Richtungen zwischen Nachbarspuren, nicht zwischen Gegenrichtungen
  const lc = net.getOutgoingConnections('MAIN:f0', CONNECTION_KINDS.LANE_CHANGE)
  assert.deepEqual(lc.map(c => c.toLaneId).sort(), ['MAIN:f1'])
  assert.equal(net.lanes.get('MAIN:f1').predecessors.length, 0)
  assert.equal(net.lanes.get('MAIN:f1').successors.length, 0)
  assert.equal(net.laneManager.canChangeLane('MAIN:f0', 'MAIN:f1'), true)
  assert.equal(net.laneManager.canChangeLane('MAIN:f1', 'MAIN:f0'), true)
  assert.equal(net.laneManager.canChangeLane('MAIN:f0', 'MAIN:r0'), false)
  assert.equal(net.laneManager.canChangeLane('MAIN:f0', 'MAIN:r1'), false)
})

test('Spurwechsel nur vor der Kreuzung: nahe am Spurende gesperrt', () => {
  const net = new RoadNetworkManager()
  net.addNode({ id: 'A', x: 0, z: 0, layer: 0 })
  const b = net.addNode({ id: 'B', x: 50, z: 0, layer: 0 })
  net.addRoad({ id: 'R', start: { x: 0, z: 0 }, end: { x: 50, z: 0 }, startNodeId: 'A', endNodeId: 'B', type: 'main', laneCount: 4, layer: 0 })
  const f = net.lanes.get('R:f0')
  assert.equal(net.laneManager.canChangeLane('R:f0', 'R:f1', { position: { x: 5, z: f.start.z } }), true)
  assert.equal(net.laneManager.canChangeLane('R:f0', 'R:f1', { position: { x: 47, z: f.start.z } }), false)
  assert.equal(net.laneManager.canChangeLane('R:f0', 'R:f1', { position: { x: 41, z: f.start.z }, minRemaining: 12 }), false)
  assert.equal(b.id, 'B')
})

test('Einbahnstrasse: keine Gegenrichtung, Einbahn-Pruefung und Routing', () => {
  const net = new RoadNetworkManager()
  net.addNode({ id: 'A', x: 0, z: 0, layer: 0 })
  net.addNode({ id: 'B', x: 40, z: 0, layer: 0 })
  const oneWay = net.addRoad({
    id: 'OW', start: { x: 0, z: 0 }, end: { x: 40, z: 0 }, startNodeId: 'A', endNodeId: 'B',
    type: 'residential', laneCount: 2, oneWay: true, layer: 0,
  })
  assert.equal(oneWay.oneWay, true)
  assert.deepEqual(oneWay.laneIds, ['OW:f0', 'OW:f1'])
  assert.equal(net.lanes.has('OW:r0'), false)
  for (const id of oneWay.laneIds) {
    const l = net.lanes.get(id)
    assert.equal(l.travel, TRAVEL_DIRECTIONS.FORWARD)
    assert.ok(l.direction.x > 0.99, 'Einbahnspur zeigt in Vorwaertsrichtung')
  }
  assert.equal(net.laneManager.canTravelRoad('OW', { x: 1, z: 0 }), true)
  assert.equal(net.laneManager.canTravelRoad('OW', { x: -1, z: 0 }), false)
  assert.equal(net.laneManager.canEnterLane('OW:f0', { x: 1, z: 0 }), true)
  assert.equal(net.laneManager.canEnterLane('OW:f0', { x: -1, z: 0 }), false)
  assert.equal(net.roads.get('OW').allowsDirection({ x: -1, z: 0 }), false)

  // Einbahnspuren sind ueber Spurwechsel miteinander verbunden, aber nie rueckwaerts.
  assert.ok(net.laneManager.findPath('OW:f0', 'OW:f1') !== null)
  assert.equal(net.getOutgoingConnections('OW:f0', 'successor').length, 0)

  // T-Kreuzung am Ende der Einbahn: zwei weitere Arme nach Norden und Sueden.
  net.addNode({ id: 'N', x: 40, z: -30, layer: 0 })
  net.addNode({ id: 'S', x: 40, z: 30, layer: 0 })
  net.addRoad({ id: 'BN', start: { x: 40, z: 0 }, end: { x: 40, z: -30 }, startNodeId: 'B', endNodeId: 'N', type: 'side', laneCount: 2, layer: 0 })
  net.addRoad({ id: 'BS', start: { x: 40, z: 0 }, end: { x: 40, z: 30 }, startNodeId: 'B', endNodeId: 'S', type: 'side', laneCount: 2, layer: 0 })
  const ix = net.addIntersection('B', 'tJunction')
  assert.ok(ix.internalLaneIds.length > 0)
  // Keine Verbindung fuehrt in die Einbahn hinein (am Ende B kommt sie an).
  for (const conn of net.connections.values()) {
    if (conn.toLaneId === 'OW:f0' || conn.toLaneId === 'OW:f1') {
      assert.equal(net.lanes.get(conn.fromLaneId).intersectionId, null)
    }
  }
  // Kein Pfad von den Nachbararmen rueckwaerts in die Einbahn.
  assert.equal(net.laneManager.findPath('BN:f0', 'OW:f0'), null)
  assert.equal(net.laneManager.findPath('BN:r0', 'OW:f1'), null)
  // Die einfahrenden Spuren der Nachbararme sind am Knoten B angekommen (Vorgaenger leer, Nachfolger vorhanden).
  for (const id of ['BN:r0', 'BS:r0']) {
    const lane = net.lanes.get(id)
    assert.ok(lane.successors.length > 0, id + ' muss Abbiegemoglichkeiten haben')
  }
})

test('Einbahn in einer Kreuzung: Abbiegen nur in erlaubter Richtung, kein Rueckwaertsrouting', () => {
  const net = new RoadNetworkManager()
  net.addNode({ id: 'C', x: 0, z: 0, layer: 0 })
  net.addNode({ id: 'E', x: 35, z: 0, layer: 0 })
  net.addNode({ id: 'S', x: 0, z: 35, layer: 0 })
  net.addNode({ id: 'N', x: 0, z: -35, layer: 0 })
  net.addNode({ id: 'W', x: -35, z: 0, layer: 0 })
  net.addRoad({ id: 'R_E', start: { x: 0, z: 0 }, end: { x: 35, z: 0 }, startNodeId: 'C', endNodeId: 'E', type: 'side', laneCount: 2, layer: 0 })
  net.addRoad({ id: 'R_S', start: { x: 0, z: 0 }, end: { x: 0, z: 35 }, startNodeId: 'C', endNodeId: 'S', type: 'side', laneCount: 2, layer: 0 })
  // Einbahn nach Norden: startet am Zentrum, endet am Nordknoten.
  net.addRoad({ id: 'R_N_OW', start: { x: 0, z: 0 }, end: { x: 0, z: -35 }, startNodeId: 'C', endNodeId: 'N', type: 'side', laneCount: 2, oneWay: true, layer: 0 })
  net.addRoad({ id: 'R_W', start: { x: -35, z: 0 }, end: { x: 0, z: 0 }, startNodeId: 'W', endNodeId: 'C', type: 'side', laneCount: 2, layer: 0 })

  const ix = net.addIntersection('C', 'fourWay')
  assert.ok(ix)
  // Nordarm hat nur Vorwaertsspuren (vom Zentrum nach Norden) und keine Rueckrichtung.
  assert.equal(net.lanes.has('R_N_OW:r0'), false)
  // Einfahrt von Sueden nach Norden ist erlaubt.
  const path = net.laneManager.findPath('R_S:r0', 'R_N_OW:f0')
  assert.ok(path && path.length >= 2, 'Geradeausfahrt in die Einbahn muss moeglich sein')
  assert.ok(path.some(id => net.lanes.get(id).type === 'straight'))
  // Aus dem Nordarm heraus zurueck nach Sueden darf es keinen Pfad geben.
  assert.equal(net.laneManager.findPath('R_N_OW:f0', 'R_S:f0'), null)
  // Die Nordarmspuren sind am Knoten C Ausfahrten und duerfen keine Vorgaenger aus Gegenrichtung haben.
  for (const id of ['R_N_OW:f0', 'R_N_OW:f1']) {
    assert.ok(net.lanes.get(id).predecessors.length > 0, id + ' muss ueber Abbiegungen erreichbar sein')
    assert.equal(net.lanes.get(id).successors.length, 0)
  }
})

test('explizite Ebenenverbindung: gueltig nur zwischen benachbarten Ebenen und nahen Spurenden', () => {
  const net = new RoadNetworkManager()
  net.addNode({ id: 'L0', x: 0, z: 0, layer: 0 })
  net.addNode({ id: 'L0E', x: 30, z: 0, layer: 0 })
  net.addNode({ id: 'L1', x: 0, z: 0, layer: 1 })
  net.addNode({ id: 'L1E', x: 30, z: 0, layer: 1 })
  net.addNode({ id: 'L2', x: 0, z: 0, layer: 2 })
  net.addNode({ id: 'L2E', x: 30, z: 0, layer: 2 })
  const ramp = net.addRoad({ id: 'RAMP', start: { x: 0, z: 0 }, end: { x: 30, z: 0 }, startNodeId: 'L0', endNodeId: 'L0E', type: 'ramp', laneCount: 2, speedLimit: 30, layer: 0 })
  const upper = net.addRoad({ id: 'UP', start: { x: 0, z: 0 }, end: { x: 30, z: 0 }, startNodeId: 'L1', endNodeId: 'L1E', type: 'side', laneCount: 2, layer: 1 })
  net.addRoad({ id: 'TOP', start: { x: 0, z: 0 }, end: { x: 30, z: 0 }, startNodeId: 'L2', endNodeId: 'L2E', type: 'side', laneCount: 2, layer: 2 })
  assert.equal(ramp.layer, 0)
  // RAMP:f0 endet bei (30,0) - falsch fuer den Start der oberen Strasse. Wir nutzen die passenden Spuren:
  const lowerIn = ['RAMP:f0', 'RAMP:f1'].map(id => net.lanes.get(id)).sort((a, b) => Math.hypot(a.end.x, a.end.z) - Math.hypot(b.end.x, b.end.z))
  void lowerIn
  // Ende der unteren Strasse liegt bei x=30, Anfang der oberen bei x=0 -> zu weit weg (30m).
  assert.throws(() => net.addLayerConnection('RAMP:f0', 'UP:f0'), /auseinander/)
  // Richtige raeumliche Naehe: obere Strasse beginnt am Ende der unteren.
  const net2 = new RoadNetworkManager()
  net2.addNode({ id: 'A0', x: 0, z: 0, layer: 0 })
  net2.addNode({ id: 'B0', x: 30, z: 0, layer: 0 })
  net2.addNode({ id: 'A1', x: 30, z: 0, layer: 1 })
  net2.addNode({ id: 'B1', x: 60, z: 0, layer: 1 })
  net2.addNode({ id: 'A2', x: 30, z: 0, layer: 2 })
  net2.addNode({ id: 'B2', x: 60, z: 0, layer: 2 })
  net2.addRoad({ id: 'RAMP', start: { x: 0, z: 0 }, end: { x: 30, z: 0 }, startNodeId: 'A0', endNodeId: 'B0', type: 'ramp', laneCount: 2, layer: 0 })
  net2.addRoad({ id: 'UP', start: { x: 30, z: 0 }, end: { x: 60, z: 0 }, startNodeId: 'A1', endNodeId: 'B1', type: 'side', laneCount: 2, layer: 1 })
  net2.addRoad({ id: 'TOP', start: { x: 30, z: 0 }, end: { x: 60, z: 0 }, startNodeId: 'A2', endNodeId: 'B2', type: 'side', laneCount: 2, layer: 2 })
  const conn = net2.addLayerConnection('RAMP:f0', 'UP:f0')
  assert.equal(conn.kind, CONNECTION_KINDS.LAYER_TRANSITION)
  assert.equal(conn.fromLayer, 0)
  assert.equal(conn.toLayer, 1)
  assert.equal(conn.layer, 0)
  assert.equal(net2.lanes.get('RAMP:f0').successors.includes('UP:f0'), true)
  assert.equal(net2.lanes.get('UP:f0').predecessors.includes('RAMP:f0'), true)
  assert.equal(net2.lanes.get('RAMP:f0').maneuvers.includes('layerTransition'), true)
  // Gleiche Ebene und uebersprungene Ebene sind ungueltig.
  assert.throws(() => net2.addLayerConnection('UP:f0', 'UP:r0'), /beide Spuren liegen auf Ebene/)
  assert.throws(() => net2.addLayerConnection('RAMP:r0', 'TOP:f0'), /benachbarten Ebenen/)
  assert.throws(() => net2.addConnection({ fromLaneId: 'RAMP:r0', toLaneId: 'UP:r0', kind: 'successor', maneuver: 'straight' }), /addLayerConnection/)
  assert.equal(upper.id, 'UP')
})

test('removeIntersection setzt Manoever und Spurtypen der Zufahrten zurueck', () => {
  const { net } = makeFourArmNetwork({ laneCount: 4 })
  const ix = net.addIntersection('J', 'fourWay')
  const incoming = net.lanes.get('R_E:r0')
  assert.ok(ix.internalLaneIds.length > 0)
  assert.notEqual(incoming.type, 'straight')
  assert.ok(incoming.maneuvers.length >= 2)
  assert.ok(incoming.successors.length > 0)
  net.removeIntersection('J')
  assert.equal(net.intersections.size, 0)
  assert.equal(net.getNode('J').intersectionId, null)
  assert.equal(net.lanes.has('R_E:r0'), true)
  assert.equal(incoming.type, 'straight')
  assert.deepEqual(incoming.maneuvers, ['straight'])
  assert.equal(incoming.maneuver, null)
  assert.equal(incoming.fromLaneId, null)
  assert.equal(incoming.toLaneId, null)
  assert.equal(incoming.successors.length, 0)
  assert.equal(incoming.predecessors.length, 0)
  // Nach dem Entfernen ist das Netz wieder ein gueltiges, kreuzungsfreies Netz.
  const r = net.validate()
  assert.equal(r.valid, true, JSON.stringify(r.errors))
  // Rampen-/Parkhausspuren behalten ihren Grundtyp.
  const rampNet = new RoadNetworkManager()
  rampNet.addNode({ id: 'J', x: 0, z: 0, layer: 0 })
  rampNet.addNode({ id: 'W', x: -40, z: 0, layer: 0 })
  rampNet.addNode({ id: 'N', x: 0, z: -40, layer: 0 })
  rampNet.addNode({ id: 'E', x: 40, z: 0, layer: 0 })
  rampNet.addRoad({ id: 'RW', start: { x: -40, z: 0 }, end: { x: 0, z: 0 }, startNodeId: 'W', endNodeId: 'J', type: 'main', laneCount: 2, layer: 0 })
  rampNet.addRoad({ id: 'RN', start: { x: 0, z: -40 }, end: { x: 0, z: 0 }, startNodeId: 'N', endNodeId: 'J', type: 'ramp', laneCount: 2, layer: 0 })
  rampNet.addRoad({ id: 'RE', start: { x: 0, z: 0 }, end: { x: 40, z: 0 }, startNodeId: 'J', endNodeId: 'E', type: 'parking', laneCount: 2, layer: 0 })
  rampNet.addIntersection('J', 'rampJunction')
  rampNet.removeIntersection('J')
  assert.equal(rampNet.lanes.get('RN:r0').type, 'ramp')
  assert.deepEqual(rampNet.lanes.get('RN:r0').maneuvers, ['straight'])
  assert.equal(rampNet.lanes.get('RE:f0').type, 'parking')
  assert.deepEqual(rampNet.lanes.get('RE:f0').maneuvers, ['straight'])
})

test('connectRoad rollt bei fehlgeschlagenem Kreuzungs-Neuaufbau vollstaendig zurueck', () => {
  const { net } = makeFourArmNetwork({ laneCount: 4 })
  net.addIntersection('J', 'fourWay')
  net.addNode({ id: 'T5', x: 0, z: 50, layer: 0 })
  net.addRoad({
    id: 'R5', start: { x: 0, z: 0 }, end: { x: 0, z: 50 }, startNodeId: null, endNodeId: 'T5',
    type: 'side', laneCount: 2, layer: 0,
  })
  const beforeLane = net.lanes.get('R_E:r0')
  const beforeGeometry = JSON.parse(JSON.stringify({ polyline: beforeLane.polyline, length: beforeLane.length, type: beforeLane.type, maneuvers: beforeLane.maneuvers }))
  const beforeLaneCount = net.lanes.size
  assert.throws(() => net.connectRoad('R5', 'start', 'J'), /konnte nicht neu gebaut werden.*5 Arme gefunden/)
  // Strassenende und Kreuzung sind unveraendert, nichts bleibt halb umgebaut.
  assert.equal(net.getRoad('R5').startNodeId, null)
  const ix = net.getIntersectionAtNode('J')
  assert.ok(ix, 'Kreuzung am Knoten J muss wiederhergestellt sein')
  assert.equal(ix.type, 'fourWay')
  assert.equal(ix.approaches.length, 4)
  assert.equal(net.getAllIntersections().length, 1)
  assert.equal(net.getNode('J').intersectionId, ix.id)
  const afterIncoming = net.lanes.get('R_E:r0')
  assert.equal(afterIncoming.type, beforeGeometry.type)
  assert.deepEqual(afterIncoming.maneuvers, beforeGeometry.maneuvers)
  assert.deepEqual(afterIncoming.polyline, beforeGeometry.polyline)
  assert.equal(afterIncoming.length, beforeGeometry.length)
  assert.equal(net.lanes.size, beforeLaneCount)
  const r = net.validate()
  assert.equal(r.valid, true, JSON.stringify(r.errors))
})

test('Lane.toJSON enthaelt die Herkunfts-Metadaten interner Spuren', () => {
  const { net } = makeFourArmNetwork({ laneCount: 4 })
  const ix = net.addIntersection('J', 'fourWay')
  const snap = net.toJSON()
  const internal = snap.lanes.filter(l => l.isInternal)
  assert.ok(internal.length > 0)
  for (const lane of internal) {
    assert.equal(typeof lane.fromLaneId, 'string')
    assert.equal(typeof lane.toLaneId, 'string')
    assert.equal(lane.maneuver, lane.type)
    assert.ok(['left', 'right', 'straight'].includes(lane.maneuver))
    assert.ok(lane.maneuvers.includes(lane.maneuver))
  }
  // Metadaten sind auch im Snapshot konsistent (Validator bleibt gruen).
  assert.equal(net.validate().valid, true)
  assert.ok(ix.internalLaneIds.every(id => snap.lanes.find(l => l.id === id)))
  const entry = snap.lanes.find(l => l.isInternal)
  assert.equal(entry.fromLaneId.length > 0, true)
  assert.equal(JSON.stringify(snap).includes('"maneuver":"left"'), true)
})
