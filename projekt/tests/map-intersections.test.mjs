import test from 'node:test'
import assert from 'node:assert/strict'
import { RoadNetworkManager } from '../RuhrCity/src/map/road-network-manager.js'
import {
  INTERSECTION_TEMPLATES,
  INTERSECTION_REJECTION_REASONS,
  INTERSECTION_TOPOLOGY_CLASSES,
  INTERSECTION_TOPOLOGY_RULES,
  chooseManeuvers,
  chooseOutgoingLaneIndex,
  classifyIntersectionTopology,
  getTemplate,
} from '../RuhrCity/src/map/intersection-templates.js'
import { makeFourArmNetwork } from './helpers/map-fixtures.mjs'
import { GEOMETRY_THRESHOLDS } from '../RuhrCity/src/map/intersection-quality.js'
import { ROAD_TYPES, LANE_TYPES, MANEUVERS, TRAVEL_DIRECTIONS } from '../RuhrCity/src/map/network-types.js'

test('Template-Regeln: Abbiegeverteilung und Zielspurwahl', () => {
  assert.deepEqual(chooseManeuvers(0, 1, ['left', 'straight', 'right'], 'standard'), ['left', 'straight', 'right'])
  assert.deepEqual(chooseManeuvers(0, 2, ['left', 'straight', 'right'], 'standard'), ['left', 'straight'])
  assert.deepEqual(chooseManeuvers(1, 2, ['left', 'straight', 'right'], 'standard'), ['straight', 'right'])
  assert.deepEqual(chooseManeuvers(0, 3, ['left', 'straight', 'right'], 'standard'), ['left'])
  assert.deepEqual(chooseManeuvers(1, 3, ['left', 'straight', 'right'], 'standard'), ['straight'])
  assert.deepEqual(chooseManeuvers(2, 3, ['left', 'straight', 'right'], 'standard'), ['right'])
  // T-Kreuzung ohne Linksabbiegen: keine leere Spur, alle moeglichen Manoever abgedeckt
  const t = [0, 1].map(i => chooseManeuvers(i, 2, ['straight', 'right'], 'standard'))
  assert.deepEqual(t, [['straight'], ['straight', 'right']])
  // Mehrspurige Abbiegekreuzung: zwei Linksabbieger- und zwei Rechtsabbieger-Spuren
  const dual = [0, 1, 2, 3].map(i => chooseManeuvers(i, 4, ['left', 'straight', 'right'], 'dualTurn'))
  assert.equal(Array.isArray(dual[0]), true)
  assert.equal(dual.filter(s => s.includes('left')).length, 2)
  assert.equal(dual.filter(s => s.includes('right')).length, 2)
  assert.equal(dual.filter(s => s.includes('straight')).length, 2)

  assert.equal(chooseOutgoingLaneIndex('right', 0, 2, 3), 2)
  assert.equal(chooseOutgoingLaneIndex('left', 1, 2, 3), 0)
  assert.equal(chooseOutgoingLaneIndex('straight', 0, 2, 3), 0)
  assert.equal(chooseOutgoingLaneIndex('straight', 1, 2, 3), 2)
  assert.equal(chooseOutgoingLaneIndex('straight', 1, 2, 2), 1)
})

test('4-Wege-Kreuzung an beliebiger Position: erzeugt Abbiegespuren, Verbindungen und Zielspuren', () => {
  const { net, arms } = makeFourArmNetwork({ laneCount: 4, centerX: 143, centerZ: -57, rotation: 0.37 })
  const ix = net.addIntersection('J', 'fourWay')
  assert.equal(ix.type, 'fourWay')
  assert.equal(ix.layer, 0)
  assert.equal(ix.approaches.length, 4)
  assert.ok(ix.internalLaneIds.length >= 4)
  assert.ok(ix.connectionIds.length >= 8)
  // Alle internen Spuren haben eindeutige IDs, Ebene 0, Kreuzungsbezug, Vorgaenger und Nachfolger.
  for (const id of ix.internalLaneIds) {
    const lane = net.lanes.get(id)
    assert.ok(lane, id)
    assert.equal(lane.intersectionId, ix.id)
    assert.equal(lane.layer, 0)
    assert.ok(lane.predecessors.length >= 1, id + ' braucht Vorgaenger')
    assert.ok(lane.successors.length >= 1, id + ' braucht Nachfolger')
    assert.ok(['straight', 'left', 'right'].includes(lane.type))
    assert.deepEqual(lane.maneuvers, [lane.type])
  }
  // Jeder Arm hat 2 einfahrende Spuren mit Standard-Manoevern [links, geradeaus] und [geradeaus, rechts].
  for (const arm of arms) {
    const approach = ix.approaches.find(a => a.roadId === arm.road.id)
    const incoming = approach.incomingLaneIds.map(id => net.lanes.get(id)).sort((a, b) => a.index - b.index)
    assert.equal(incoming.length, 2)
    assert.deepEqual(incoming[0].maneuvers, ['left', 'straight'])
    assert.deepEqual(incoming[1].maneuvers, ['straight', 'right'])
    assert.equal(incoming[0].type, 'combined')
  }
  // Fuer eine einfahrende Spur existieren Links-, Geradeaus- und Rechtsabbieger-Verbindungen zu passenden Zielttypen.
  const southArm = ix.approaches.find(a => a.roadId === 'R_S')
  // R_S startet am Knoten und endet im Sueden: einfahrende Spuren sind die Rueckrichtungsspuren (Norden).
  const southIn = southArm.incomingLaneIds.map(id => net.lanes.get(id)).find(l => l.maneuvers.includes('left'))
  assert.ok(southIn)
  const out = net.getOutgoingConnections(southIn.id, 'successor')
  assert.deepEqual(out.map(c => c.maneuver).sort(), ['left', 'straight'])
  const leftConn = out.find(c => c.maneuver === 'left')
  const turn = net.lanes.get(leftConn.toLaneId)
  assert.equal(turn.type, 'left')
  assert.equal(turn.intersectionId, ix.id)
  const westArm = ix.approaches.find(a => a.roadId === 'R_W')
  assert.equal(westArm.outgoingLaneIds.includes(turn.successors[0]), true, 'Linksabbiegen muss auf der linkesten Westspur landen')
  const westOut = westArm.outgoingLaneIds.map(id => net.lanes.get(id)).sort((a, b) => a.index - b.index)
  assert.equal(turn.successors[0], westOut[0].id)
  // Rechtsabbiegen muss auf der rechtesten Spur landen; Geradeaus auf der passenden Spur.
  const northArm = ix.approaches.find(a => a.roadId === 'R_N')
  const northOut = northArm.outgoingLaneIds.map(id => net.lanes.get(id)).sort((a, b) => a.index - b.index)
  for (const lane of ix.internalLaneIds.map(id => net.lanes.get(id))) {
    const t = lane.type
    const target = net.lanes.get(lane.successors[0])
    if (t === 'right') assert.equal(target.index, 1, 'Rechtsabbieger muss auf rechter Zielspur enden')
    if (t === 'left') assert.equal(target.index, 0, 'Linksabbieger muss auf linker Zielspur enden')
    if (t === 'straight') assert.ok([0, 1].includes(target.index))
  }
  void northOut
})

test('T-Kreuzung mit einem Einbahn-Arm und drei Strassentypen', () => {
  const net = new RoadNetworkManager()
  net.addNode({ id: 'X', x: -17, z: 23, layer: 0 })
  net.addNode({ id: 'E', x: 20, z: 23, layer: 0 })
  net.addNode({ id: 'S', x: -17, z: 60, layer: 0 })
  net.addNode({ id: 'N', x: -17, z: -17, layer: 0 })
  net.addRoad({ id: 'TE', start: { x: -17, z: 23 }, end: { x: 20, z: 23 }, startNodeId: 'X', endNodeId: 'E', type: 'side', laneCount: 2, layer: 0 })
  net.addRoad({ id: 'TS', start: { x: -17, z: 60 }, end: { x: -17, z: 23 }, startNodeId: 'S', endNodeId: 'X', type: 'access', laneCount: 2, layer: 0, width: 6 })
  net.addRoad({ id: 'TN', start: { x: -17, z: 23 }, end: { x: -17, z: -17 }, startNodeId: 'X', endNodeId: 'N', type: 'residential', laneCount: 2, oneWay: true, layer: 0 })
  const ix = net.addIntersection('X', 'tJunction')
  assert.equal(ix.type, 'tJunction')
  assert.equal(ix.approaches.length, 3)
  // Der Einbahn-Nordarm hat keine einfahrenden Spuren und wird nicht als Zufahrt behandelt.
  const north = ix.approaches.find(a => a.roadId === 'TN')
  assert.deepEqual(north.incomingLaneIds, [])
  assert.equal(north.outgoingLaneIds.length, 2)
  for (const id of north.outgoingLaneIds) {
    const lane = net.lanes.get(id)
    assert.ok(lane.predecessors.length > 0, id + ' muss von der Kreuzung aus erreichbar sein')
    assert.equal(lane.successors.length, 0)
  }
  // Beide einfahrenden Arme enden an der Haltelinie vor der Kreuzung und haben Abbiegeoptionen.
  const east = ix.approaches.find(a => a.roadId === 'TE')
  const south = ix.approaches.find(a => a.roadId === 'TS')
  for (const id of [...east.incomingLaneIds, ...south.incomingLaneIds]) {
    const lane = net.lanes.get(id)
    assert.ok(lane.maneuvers.length > 0)
    assert.ok(lane.successors.length > 0)
  }
  // Aus Osten (Fahrt nach Westen) sind Norden (rechts) und Sueden (links) moeglich.
  const eastIn = net.lanes.get(east.incomingLaneIds[0])
  assert.deepEqual([...eastIn.maneuvers].sort(), ['left', 'right'])
  assert.equal(net.laneManager.findPath(east.incomingLaneIds[0], 'TN:f0') !== null, true)
  // Kein Rueckwaertsfahren in die Einbahn.
  assert.ok(net.laneManager.findPath('TN:f0', 'TN:f1') !== null)
  const anyWrongWay = [...net.connections.values()].some(c => c.kind !== 'laneChange' && c.toLaneId.startsWith('TN:') && c.fromLaneId.startsWith('TN:'))
  assert.equal(anyWrongWay, false)
  assert.ok(south.incomingLaneIds.length > 0)
})

test('Grosse mehrspurige Kreuzung und mehrspurige Abbiegekreuzung', () => {
  const big = makeFourArmNetwork({ laneCount: 6 })
  const ixBig = big.net.addIntersection('J', 'largeIntersection')
  assert.equal(ixBig.type, 'largeIntersection')
  assert.ok(ixBig.radius > 10)
  assert.ok(ixBig.internalLaneIds.length >= 8)
  for (const id of ixBig.internalLaneIds) {
    const lane = big.net.lanes.get(id)
    assert.ok(lane.predecessors.length > 0 && lane.successors.length > 0)
  }
  // Zu wenige Spuren pro Richtung -> klare Fehlermeldung
  const small = makeFourArmNetwork({ laneCount: 2 })
  assert.throws(() => small.net.addIntersection('J', 'largeIntersection'), /mindestens 2/)
  assert.equal(small.center.intersectionId, null, 'fehlgeschlagene Kreuzung darf keinen Rest hinterlassen')
  assert.equal(small.net.intersections.size, 0)
  assert.equal(small.net.lanes.size, 8, 'nur die urspruenglichen Strassenspuren bleiben uebrig')

  const turn = makeFourArmNetwork({ laneCount: 6, centerX: 31, centerZ: -12, rotation: -0.21 })
  const ixTurn = turn.net.addIntersection('J', 'turnIntersection')
  // Mehrspurige Abbiegespuren: mindestens ein Arm hat zwei Spuren mit Linksabbiegen und zwei mit Rechtsabbiegen.
  const approaches = ixTurn.approaches
  const dualLeft = approaches.filter(a => a.incomingLaneIds.map(id => turn.net.lanes.get(id)).filter(l => l.maneuvers.includes('left')).length >= 2)
  const dualRight = approaches.filter(a => a.incomingLaneIds.map(id => turn.net.lanes.get(id)).filter(l => l.maneuvers.includes('right')).length >= 2)
  assert.equal(dualLeft.length, 4)
  assert.equal(dualRight.length, 4)
  const turnLanes = ixTurn.internalLaneIds.map(id => turn.net.lanes.get(id))
  assert.ok(turnLanes.filter(l => l.type === 'left').length >= 8)
  assert.ok(turnLanes.filter(l => l.type === 'right').length >= 8)
})

test('Kreisverkehr: Ring, Ein- und Ausfahrten, Umlaufrichtung und Routing', () => {
  const net = new RoadNetworkManager()
  net.addNode({ id: 'C', x: 200, z: -80, layer: 0 })
  const armDefs = [
    { id: 'A1', x: 200, z: -140, type: 'main', laneCount: 4 },
    { id: 'A2', x: 260, z: -80, type: 'side', laneCount: 2 },
    { id: 'A3', x: 200, z: -20, type: 'access', laneCount: 2 },
    { id: 'A4', x: 140, z: -80, type: 'industrial', laneCount: 4 },
  ]
  for (const a of armDefs) {
    net.addNode({ id: a.id + '_end', x: a.x, z: a.z, layer: 0 })
    net.addRoad({
      id: a.id, start: { x: 200, z: -80 }, end: { x: a.x, z: a.z }, startNodeId: 'C', endNodeId: a.id + '_end',
      type: a.type, laneCount: a.laneCount, layer: 0,
    })
  }
  const ix = net.addIntersection('C', 'roundabout')
  assert.equal(ix.type, 'roundabout')
  const lanes = ix.internalLaneIds.map(id => net.lanes.get(id))
  const ring = lanes.filter(l => l.type === LANE_TYPES.STRAIGHT && l.id.includes(':ring'))
  const entries = lanes.filter(l => l.type === LANE_TYPES.ENTRY)
  const exits = lanes.filter(l => l.type === LANE_TYPES.EXIT)
  assert.ok(ring.length >= 8)
  assert.equal(entries.length, 6) // je einfahrende Spur (zwei je 4-Spur-Strasse, eine je 2-Spur-Strasse)
  assert.ok(exits.length >= 4)
  for (const id of ix.internalLaneIds) {
    const l = net.lanes.get(id)
    assert.equal(l.intersectionId, ix.id)
    assert.ok(l.predecessors.length > 0, id + ' Vorgaenger')
    assert.ok(l.successors.length > 0, id + ' Nachfolger')
  }
  // Einfahrtspuren enden auf dem Ring; Ausfahrtspuren fuehren auf regulaere Strassenspuren.
  for (const e of entries) {
    assert.equal(e.successors.length, 1)
    assert.equal(net.lanes.get(e.successors[0]).id.includes(':ring'), true)
  }
  for (const x of exits) {
    assert.equal(x.successors.length, 1)
    const target = net.lanes.get(x.successors[0])
    assert.equal(target.intersectionId, null)
    assert.equal(target.roadId.startsWith('A'), true)
  }
  // Jede ausfahrende Strassenspur ist erreichbar (ueber eine Ausfahrt oder Spurwechsel).
  for (const a of armDefs) {
    const road = net.roads.get(a.id)
    const outgoing = net.laneManager.getOutgoingLanes(road, 'start')
    for (const lane of outgoing) {
      assert.ok(lane.predecessors.length > 0, lane.id + ' muss eine Einfahrt in den Kreisverkehr haben')
    }
  }
  // Route durch den Kreisverkehr: von A3 (Sueden) nach A2 (Osten) existiert ein Weg ueber Ring und Ausfahrt.
  const startLane = net.laneManager.getIncomingLanes(net.roads.get('A3'), 'start')[0]
  const goalLane = net.laneManager.getOutgoingLanes(net.roads.get('A2'), 'start').sort((a, b) => a.index - b.index)[0]
  const path = net.laneManager.findPath(startLane.id, goalLane.id)
  assert.ok(path && path.length >= 4, 'Route durch Kreisverkehr fehlt')
  assert.ok(path.some(id => id.includes(':ring')))
  assert.ok(path.some(id => id.includes(':exit')))
  // Einbahn im Ring: Ringsegmente haben nur Fortsetzung in Umlaufrichtung plus Ausfahrten, kein Rueckwaertssegment.
  for (const r of ring) {
    for (const s of r.successors) {
      const target = net.lanes.get(s)
      assert.ok(target.id.includes(':ring') || target.type === LANE_TYPES.EXIT)
    }
  }
})

test('Kreisverkehr mit zwei Ringspuren erzeugt Spurwechsel zwischen den Ringen', () => {
  const { net } = makeFourArmNetwork({ laneCount: 4 })
  const ix = net.addIntersection('J', 'roundabout', { ringLanes: 2 })
  const ring = ix.internalLaneIds.map(id => net.lanes.get(id)).filter(l => l.id.includes(':ring'))
  assert.equal(ring.length % 2, 0)
  const lc = [...net.connections.values()].filter(c => c.kind === 'laneChange' && c.intersectionId === ix.id)
  assert.ok(lc.length >= ring.length)
  for (const l of ring) {
    assert.ok(l.predecessors.length > 0)
    assert.ok(l.successors.length > 0)
  }
  // Interne Spurwechsel sind ueber canChangeLane/getLaneChangeTargets abfragbar
  // (kein rekursiver Aufruf, keine Stack-Ueberlauf).
  const fromLane = net.lanes.get(lc[0].fromLaneId)
  assert.equal(net.laneManager.canChangeLane(lc[0].fromLaneId, lc[0].toLaneId), true)
  assert.ok(net.laneManager.getLaneChangeTargets(lc[0].fromLaneId).includes(lc[0].toLaneId))
  assert.equal(net.laneManager.canChangeLane(lc[0].toLaneId, lc[0].fromLaneId), true)
  assert.equal(net.laneManager.canChangeLane(lc[0].fromLaneId, lc[0].toLaneId, { position: fromLane.start, minRemaining: 2 }), true)
  assert.equal(net.laneManager.canChangeLane(lc[0].fromLaneId, lc[0].toLaneId, { position: net.laneManager.samplePoint(fromLane.id, fromLane.length - 1), minRemaining: 2 }), false)
  // Standard sind 10 m Restweg; kurze Ringsegmente sperren den Wechsel dann am Anfang.
  assert.equal(net.laneManager.canChangeLane(lc[0].fromLaneId, lc[0].toLaneId, { position: fromLane.start }), false)
  // Interne Spuren verschiedener Kreuzungen sind nicht wechselbar.
  const { net: other } = makeFourArmNetwork({ laneCount: 4 })
  const ixOther = other.addIntersection('J', 'roundabout', { id: 'OTHER_IX', ringLanes: 2 })
  const otherLc = [...other.connections.values()].find(c => c.kind === 'laneChange' && c.intersectionId === ixOther.id)
  assert.equal(net.laneManager.canChangeLane(lc[0].fromLaneId, otherLc.toLaneId), false)
  assert.equal(other.laneManager.canChangeLane(lc[0].fromLaneId, otherLc.toLaneId), false)
})

test('Rampenkreuzung: Template verbindet Hauptstrasse, Rampe und Parkhausstrasse', () => {
  const net = new RoadNetworkManager()
  net.addNode({ id: 'J', x: 300, z: 10, layer: 0 })
  net.addNode({ id: 'W', x: 240, z: 10, layer: 0 })
  net.addNode({ id: 'N', x: 300, z: -30, layer: 0 })
  net.addNode({ id: 'E', x: 340, z: 10, layer: 0 })
  net.addRoad({ id: 'RW', start: { x: 240, z: 10 }, end: { x: 300, z: 10 }, startNodeId: 'W', endNodeId: 'J', type: 'main', laneCount: 4, layer: 0 })
  net.addRoad({ id: 'RN', start: { x: 300, z: -30 }, end: { x: 300, z: 10 }, startNodeId: 'N', endNodeId: 'J', type: 'ramp', laneCount: 2, layer: 0 })
  net.addRoad({ id: 'RE', start: { x: 300, z: 10 }, end: { x: 340, z: 10 }, startNodeId: 'J', endNodeId: 'E', type: 'parking', laneCount: 2, layer: 0 })
  const ix = net.addIntersection('J', 'rampJunction')
  assert.equal(ix.type, 'rampJunction')
  assert.equal(ix.approaches.length, 3)
  const types = new Set(ix.internalLaneIds.map(id => net.lanes.get(id).type))
  assert.ok(types.has(MANEUVERS.STRAIGHT) || types.has(MANEUVERS.LEFT) || types.has(MANEUVERS.RIGHT))
  // Rampenspuren behalten ihren Spurtyp, die zugehoerigen Abbiegespuren entstehen intern.
  const rampLane = net.lanes.get('RN:r0')
  assert.equal(rampLane.type, LANE_TYPES.RAMP)
  assert.ok(rampLane.predecessors.length > 0)
  const parkLane = net.lanes.get('RE:f0')
  assert.equal(parkLane.type, LANE_TYPES.PARKING)
  assert.ok(parkLane.predecessors.length > 0)
  assert.equal(getTemplate('rampJunction').policy, 'standard')
  assert.equal(INTERSECTION_TEMPLATES.roundabout.policy, 'roundabout')
  assert.equal(TRAVEL_DIRECTIONS.FORWARD, 'forward')
})

// ---------------------------------------------------------------------------
// WP2-1: Reine Klassifizierung und Template-Eignung.
// ---------------------------------------------------------------------------

const CLASSES = INTERSECTION_TOPOLOGY_CLASSES
const REASONS = INTERSECTION_REJECTION_REASONS
const RULES = INTERSECTION_TOPOLOGY_RULES

function armDef(roadId, angleDeg, incoming, outgoing, extra = {}) {
  return { roadId, angleDeg, incomingLaneCount: incoming, outgoingLaneCount: outgoing, ...extra }
}

function bidirectionalArm(roadId, angleDeg, extra = {}) {
  return armDef(roadId, angleDeg, 2, 2, extra)
}

function roadNetworkArms(network, nodeId) {
  const node = network.getNode(nodeId)
  return network.getConnectedRoads(nodeId).map(road => {
    const atStart = road.startNodeId === nodeId
    const end = atStart ? 'start' : 'end'
    const other = atStart ? road.end : road.start
    return {
      roadId: road.id,
      end,
      armDir: { x: other.x - node.x, z: other.z - node.z },
      incomingLaneIds: network.laneManager.getIncomingLanes(road, end).map(l => l.id),
      outgoingLaneIds: network.laneManager.getOutgoingLanes(road, end).map(l => l.id),
      hierarchy: road.hierarchy,
    }
  })
}

function buildFourArmRoadNetwork(overrides = {}) {
  const net = new RoadNetworkManager()
  net.addNode({ id: 'J', x: 0, z: 0, layer: 0 })
  const dirs = [
    { key: 'E', x: 40, z: 0 }, { key: 'S', x: 0, z: 40 },
    { key: 'W', x: -40, z: 0 }, { key: 'N', x: 0, z: -40 },
  ]
  for (const d of dirs) {
    net.addNode({ id: 'T_' + d.key, x: d.x, z: d.z, layer: 0 })
    const over = overrides[d.key] || {}
    net.addRoad({
      id: 'R_' + d.key,
      start: { x: 0, z: 0 },
      end: { x: d.x, z: d.z },
      startNodeId: 'J',
      endNodeId: 'T_' + d.key,
      type: over.type ?? 'residential',
      laneCount: over.laneCount ?? 2,
      oneWay: over.oneWay ?? false,
      hierarchy: over.hierarchy,
      layer: 0,
    })
  }
  return net
}

test('WP2-1 Klassifizierung: Dreiarm-T mit zweiseitigen und outgoing-only Einbahnarmen', () => {
  const regular = classifyIntersectionTopology({
    nodeId: 'T1',
    arms: [
      bidirectionalArm('E', 0),
      bidirectionalArm('N', 270),
      bidirectionalArm('W', 180),
    ],
  })
  assert.equal(regular.nodeId, 'T1')
  assert.equal(regular.topologyClass, CLASSES.T_JUNCTION)
  assert.equal(regular.eligible, true)
  assert.deepEqual(regular.eligibleTemplates, ['tJunction'])
  assert.equal(regular.rejectionReason, null)
  assert.equal(regular.rejectionMessage, null)
  assert.equal(regular.rejectionDetails, null)
  assert.equal(regular.armCount, 3)
  assert.equal(regular.bidirectionalArmCount, 3)
  assert.equal(regular.incomingLaneCount, 6)
  assert.equal(regular.outgoingLaneCount, 6)
  assert.equal(regular.minArmGapDeg, 90)
  assert.equal(regular.maxArmGapDeg, 180)

  const withOneWay = classifyIntersectionTopology([
    bidirectionalArm('E', 0),
    armDef('N', 270, 0, 2),
    bidirectionalArm('W', 180),
  ])
  assert.equal(withOneWay.topologyClass, CLASSES.T_JUNCTION)
  assert.equal(withOneWay.eligible, true)
  assert.deepEqual(withOneWay.eligibleTemplates, ['tJunction'])
  assert.equal(withOneWay.rejectionReason, null)
  assert.equal(withOneWay.bidirectionalArmCount, 2)
  assert.equal(withOneWay.incomingLaneCount, 4)
  assert.equal(withOneWay.outgoingLaneCount, 6)
  const north = withOneWay.arms.find(a => a.roadId === 'N')
  assert.equal(north.bidirectional, false)
  assert.equal(north.oneWayKind, 'outgoingOnly')
  assert.equal(north.incomingLaneCount, 0)
  assert.equal(north.outgoingLaneCount, 2)

  const incomingOnly = classifyIntersectionTopology([
    bidirectionalArm('E', 0),
    armDef('N', 270, 2, 0),
    bidirectionalArm('W', 180),
  ])
  assert.equal(incomingOnly.eligible, true)
  assert.deepEqual(incomingOnly.eligibleTemplates, ['tJunction'])
  assert.equal(incomingOnly.arms.find(a => a.roadId === 'N').oneWayKind, 'incomingOnly')

  const twoOneWay = classifyIntersectionTopology([
    armDef('E', 0, 0, 2),
    bidirectionalArm('N', 270),
    armDef('W', 180, 0, 2),
  ])
  assert.equal(twoOneWay.topologyClass, CLASSES.INVALID)
  assert.equal(twoOneWay.eligible, false)
  assert.deepEqual(twoOneWay.eligibleTemplates, [])
  assert.equal(twoOneWay.rejectionReason, REASONS.TOO_MANY_ONE_WAY_ARMS)
  assert.equal(twoOneWay.rejectionDetails.maxNonBidirectionalArms, RULES.tJunction.maxNonBidirectionalArms)
  assert.deepEqual(twoOneWay.rejectionDetails.arms.map(a => a.roadId), ['E', 'W'])
})

test('WP2-1 Klassifizierung: fourWay verlangt vier zweiseitige Arme; Access-Arme bleiben zulaessig', () => {
  const base = [
    bidirectionalArm('E', 0),
    bidirectionalArm('N', 270),
    bidirectionalArm('W', 180),
    bidirectionalArm('S', 90),
  ]
  const valid = classifyIntersectionTopology(base)
  assert.equal(valid.topologyClass, CLASSES.FOUR_WAY)
  assert.equal(valid.eligible, true)
  assert.deepEqual(valid.eligibleTemplates, ['fourWay'])
  assert.equal(valid.rejectionReason, null)
  assert.equal(valid.armCount, 4)
  assert.equal(valid.bidirectionalArmCount, 4)
  assert.equal(valid.minArmGapDeg, 90)
  assert.equal(valid.maxArmGapDeg, 90)

  const outgoingOneWay = base.map(a => a.roadId === 'N' ? { ...a, incomingLaneCount: 0 } : a)
  const rejectedOut = classifyIntersectionTopology(outgoingOneWay)
  assert.equal(rejectedOut.topologyClass, CLASSES.INVALID)
  assert.equal(rejectedOut.eligible, false)
  assert.deepEqual(rejectedOut.eligibleTemplates, [])
  assert.equal(rejectedOut.rejectionReason, REASONS.ONE_WAY_ARM)
  assert.equal(rejectedOut.armCount, 4)
  assert.equal(rejectedOut.rejectionDetails.requiredBidirectionalArms, 4)
  assert.deepEqual(rejectedOut.rejectionDetails.arms.map(a => a.roadId), ['N'])
  assert.equal(rejectedOut.rejectionDetails.arms[0].oneWayKind, 'outgoingOnly')

  const incomingOneWay = base.map(a => a.roadId === 'W' ? { ...a, outgoingLaneCount: 0 } : a)
  const rejectedIn = classifyIntersectionTopology(incomingOneWay)
  assert.equal(rejectedIn.eligible, false)
  assert.deepEqual(rejectedIn.eligibleTemplates, [])
  assert.equal(rejectedIn.rejectionReason, REASONS.ONE_WAY_ARM)
  assert.equal(rejectedIn.rejectionDetails.arms[0].roadId, 'W')
  assert.equal(rejectedIn.rejectionDetails.arms[0].oneWayKind, 'incomingOnly')

  const accessArm = base.map(a => a.roadId === 'E'
    ? { ...a, incomingLaneCount: 1, outgoingLaneCount: 1, hierarchy: 'access', roadType: 'access' }
    : a)
  const access = classifyIntersectionTopology(accessArm)
  assert.equal(access.topologyClass, CLASSES.FOUR_WAY)
  assert.equal(access.eligible, true)
  assert.deepEqual(access.eligibleTemplates, ['fourWay'])
  assert.equal(access.rejectionReason, null)
  const accessDetail = access.arms.find(a => a.roadId === 'E')
  assert.equal(accessDetail.bidirectional, true)
  assert.equal(accessDetail.hierarchy, 'access')

  const zeroLane = base.map(a => a.roadId === 'S' ? { ...a, incomingLaneCount: 0, outgoingLaneCount: 0 } : a)
  const rejectedZero = classifyIntersectionTopology(zeroLane)
  assert.equal(rejectedZero.eligible, false)
  assert.deepEqual(rejectedZero.eligibleTemplates, [])
  assert.equal(rejectedZero.rejectionReason, REASONS.ARM_WITHOUT_LANES)
  assert.deepEqual(rejectedZero.rejectionDetails.arms.map(a => a.roadId), ['S'])
})

test('WP2-1 Klassifizierung: Mehrarmknoten gelten nur ohne lokale Arme und mit gueltigen Winkeln als multiWay', () => {
  // Die Klassifizierungsschwellen duerfen nicht von den geschuetzten 2C-1-Grenzen abweichen.
  assert.equal(RULES.multiWay.nearParallelArmGapDeg, GEOMETRY_THRESHOLDS.nearParallelArmAngleDeg)
  assert.equal(RULES.multiWay.minArmGapDeg, GEOMETRY_THRESHOLDS.sharpArmAngleDeg)
  assert.equal(RULES.multiWay.minArmGapDeg, 30)
  assert.equal(RULES.multiWay.nearParallelArmGapDeg, 20)
  assert.equal(RULES.multiWay.maxArmGapDeg, 150)
  const five = [
    bidirectionalArm('A', 0, { hierarchy: 'main' }),
    bidirectionalArm('B', 72, { hierarchy: 'collector' }),
    bidirectionalArm('C', 144, { hierarchy: 'collector' }),
    bidirectionalArm('D', 216, { hierarchy: 'collector' }),
    bidirectionalArm('E', 288, { hierarchy: 'main' }),
  ]
  const ok = classifyIntersectionTopology(five)
  assert.equal(ok.topologyClass, CLASSES.MULTI_WAY)
  assert.equal(ok.eligible, true)
  assert.deepEqual(ok.eligibleTemplates, ['multiWay'])
  assert.equal(ok.rejectionReason, null)
  assert.equal(ok.minArmGapDeg, 72)
  assert.equal(ok.maxArmGapDeg, 72)

  const six = Array.from({ length: 6 }, (_, i) =>
    bidirectionalArm('R' + i, i * 60, { hierarchy: i === 0 ? 'main' : 'collector' }))
  const okSix = classifyIntersectionTopology(six)
  assert.equal(okSix.topologyClass, CLASSES.MULTI_WAY)
  assert.equal(okSix.eligible, true)
  assert.deepEqual(okSix.eligibleTemplates, ['multiWay'])
  assert.equal(okSix.minArmGapDeg, 60)

  const fiveLocal = five.map(a => a.roadId === 'B' ? { ...a, hierarchy: 'local' } : a)
  const rejLocal = classifyIntersectionTopology(fiveLocal)
  assert.equal(rejLocal.topologyClass, CLASSES.MULTI_WAY)
  assert.equal(rejLocal.eligible, false)
  assert.deepEqual(rejLocal.eligibleTemplates, [])
  assert.equal(rejLocal.rejectionReason, REASONS.ARM_HIERARCHY_TOO_LOW)
  assert.deepEqual(rejLocal.rejectionDetails.arms, [{ roadId: 'B', hierarchy: 'local' }])
  assert.deepEqual(rejLocal.rejectionDetails.allowedHierarchies, [...RULES.multiWay.allowedHierarchies])

  const sixAccess = six.map(a => a.roadId === 'R3' ? { ...a, hierarchy: 'access' } : a)
  const rejSixAccess = classifyIntersectionTopology(sixAccess)
  assert.equal(rejSixAccess.eligible, false)
  assert.equal(rejSixAccess.rejectionReason, REASONS.ARM_HIERARCHY_TOO_LOW)
  assert.deepEqual(rejSixAccess.rejectionDetails.arms, [{ roadId: 'R3', hierarchy: 'access' }])

  const fiveNullHierarchy = five.map(a => a.roadId === 'C' ? { ...a, hierarchy: null } : a)
  const rejNull = classifyIntersectionTopology(fiveNullHierarchy)
  assert.equal(rejNull.eligible, false)
  assert.equal(rejNull.rejectionReason, REASONS.ARM_HIERARCHY_TOO_LOW)
  assert.deepEqual(rejNull.rejectionDetails.arms, [{ roadId: 'C', hierarchy: null }])

  const nearParallel = five.map((a, i) => i === 1 ? { ...a, angleDeg: 15 } : a)
  const rejNear = classifyIntersectionTopology(nearParallel)
  assert.equal(rejNear.eligible, false)
  assert.deepEqual(rejNear.eligibleTemplates, [])
  assert.equal(rejNear.rejectionReason, REASONS.ARM_NEAR_PARALLEL)
  assert.equal(rejNear.rejectionDetails.thresholdDeg, RULES.multiWay.nearParallelArmGapDeg)
  assert.equal(rejNear.minArmGapDeg, 15)

  const sharp = five.map((a, i) => i === 1 ? { ...a, angleDeg: 24.77 } : a)
  const rejSharp = classifyIntersectionTopology(sharp)
  assert.equal(rejSharp.eligible, false)
  assert.equal(rejSharp.rejectionReason, REASONS.ARM_ANGLE_TOO_SMALL)
  assert.equal(rejSharp.rejectionDetails.thresholdDeg, RULES.multiWay.minArmGapDeg)
  assert.equal(rejSharp.minArmGapDeg, 24.77)

  const wideGap = [
    bidirectionalArm('A', 0, { hierarchy: 'main' }),
    bidirectionalArm('B', 30, { hierarchy: 'collector' }),
    bidirectionalArm('C', 60, { hierarchy: 'collector' }),
    bidirectionalArm('D', 90, { hierarchy: 'collector' }),
    bidirectionalArm('E', 250, { hierarchy: 'main' }),
  ]
  const rejWide = classifyIntersectionTopology(wideGap)
  assert.equal(rejWide.eligible, false)
  assert.equal(rejWide.rejectionReason, REASONS.ARM_GAP_TOO_LARGE)
  assert.equal(rejWide.rejectionDetails.thresholdDeg, RULES.multiWay.maxArmGapDeg)
  assert.equal(rejWide.minArmGapDeg, 30)
  assert.equal(rejWide.maxArmGapDeg, 160)

  const boundary = [0, 150, 202.5, 255, 307.5].map((angleDeg, i) =>
    bidirectionalArm('B' + i, angleDeg, { hierarchy: 'main' }))
  const okBoundary = classifyIntersectionTopology(boundary)
  assert.equal(okBoundary.eligible, true)
  assert.equal(okBoundary.minArmGapDeg, 52.5)
  assert.equal(okBoundary.maxArmGapDeg, 150)

  const missingAngle = five.map((a, i) => i === 2 ? { ...a, angleDeg: undefined } : a)
  const rejMissing = classifyIntersectionTopology(missingAngle)
  assert.equal(rejMissing.topologyClass, CLASSES.MULTI_WAY)
  assert.equal(rejMissing.eligible, false)
  assert.equal(rejMissing.rejectionReason, REASONS.MISSING_ARM_ANGLE)
  assert.deepEqual(rejMissing.rejectionDetails.arms, [{ roadId: 'C' }])

  const viaApproaches = classifyIntersectionTopology(
    {
      approaches: five.map(a => ({
        roadId: a.roadId,
        angleDeg: a.angleDeg,
        incomingLaneIds: ['in-' + a.roadId],
        outgoingLaneIds: ['out-' + a.roadId],
      })),
    },
    { hierarchyByRoadId: Object.fromEntries(five.map(a => [a.roadId, a.hierarchy])) },
  )
  assert.equal(viaApproaches.eligible, true)
  assert.deepEqual(viaApproaches.eligibleTemplates, ['multiWay'])
})

test('WP2-1 Klassifizierung: Armreihenfolge und Eingabeform aendern das Ergebnis nicht', () => {
  const arms = [
    armDef('N', 270, 2, 2, { hierarchy: 'collector' }),
    armDef('E', 0, 0, 2, { hierarchy: 'local' }),
    armDef('S', 90, 2, 2, { hierarchy: 'main' }),
    armDef('W', 180, 2, 2, { hierarchy: 'access' }),
  ]
  const snapshot = JSON.stringify(arms)
  const a = classifyIntersectionTopology(arms)
  const b = classifyIntersectionTopology([...arms].reverse())
  const c = classifyIntersectionTopology({ arms: [arms[2], arms[0], arms[3], arms[1]] })
  const d = classifyIntersectionTopology(JSON.parse(snapshot))
  assert.deepEqual(a, b)
  assert.deepEqual(a, c)
  assert.deepEqual(a, d)
  assert.equal(JSON.stringify(arms), snapshot, 'Eingabe darf nicht veraendert werden')
  assert.equal(a.topologyClass, CLASSES.INVALID)
  assert.equal(a.eligible, false)
  assert.deepEqual(a.eligibleTemplates, [])
  assert.equal(a.rejectionReason, REASONS.ONE_WAY_ARM)
  assert.deepEqual(a.rejectionDetails.arms.map(x => x.roadId), ['E'])
  assert.equal(a.rejectionDetails.arms[0].oneWayKind, 'outgoingOnly')
  assert.deepEqual(a.arms.map(x => x.roadId), ['E', 'S', 'W', 'N'])

  const validFive = [
    bidirectionalArm('A', 0, { hierarchy: 'main' }),
    bidirectionalArm('B', 72, { hierarchy: 'collector' }),
    bidirectionalArm('C', 144, { hierarchy: 'main' }),
    bidirectionalArm('D', 216, { hierarchy: 'collector' }),
    bidirectionalArm('E', 288, { hierarchy: 'main' }),
  ]
  const orderA = classifyIntersectionTopology(validFive)
  const orderB = classifyIntersectionTopology([validFive[3], validFive[0], validFive[4], validFive[1], validFive[2]])
  assert.deepEqual(orderA, orderB)
  assert.equal(orderA.eligible, true)

  const viaApproaches = classifyIntersectionTopology({
    nodeId: 'J',
    approaches: [
      { roadId: 'R_W', angle: Math.PI, incomingLaneIds: ['rw0', 'rw1'], outgoingLaneIds: ['rw2', 'rw3'] },
      { roadId: 'R_E', angle: 0, incomingLaneIds: ['re0', 're1'], outgoingLaneIds: ['re2', 're3'] },
      { roadId: 'R_N', angle: -Math.PI / 2, incomingLaneIds: ['rn0', 'rn1'], outgoingLaneIds: ['rn2', 'rn3'] },
      { roadId: 'R_S', angle: Math.PI / 2, incomingLaneIds: ['rs0', 'rs1'], outgoingLaneIds: ['rs2', 'rs3'] },
    ],
  })
  assert.equal(viaApproaches.nodeId, 'J')
  assert.equal(viaApproaches.topologyClass, CLASSES.FOUR_WAY)
  assert.equal(viaApproaches.eligible, true)
  assert.deepEqual(viaApproaches.eligibleTemplates, ['fourWay'])
  assert.equal(viaApproaches.minArmGapDeg, 90)
  assert.equal(viaApproaches.maxArmGapDeg, 90)
  assert.deepEqual(viaApproaches.arms.map(x => x.roadId), ['R_E', 'R_S', 'R_W', 'R_N'])

  const viaDirs = classifyIntersectionTopology([
    { roadId: 'R_E', armDir: { x: 1, z: 0 }, incomingLaneCount: 2, outgoingLaneCount: 2 },
    { roadId: 'R_S', armDir: { x: 0, z: 1 }, incomingLaneCount: 2, outgoingLaneCount: 2 },
    { roadId: 'R_W', armDir: { x: -1, z: 0 }, incomingLaneCount: 2, outgoingLaneCount: 2 },
    { roadId: 'R_N', armDir: { x: 0, z: -1 }, incomingLaneCount: 2, outgoingLaneCount: 2 },
  ])
  assert.equal(viaDirs.eligible, true)
  assert.equal(viaDirs.minArmGapDeg, 90)
  assert.equal(viaDirs.maxArmGapDeg, 90)

  const viaRoad = classifyIntersectionTopology([
    { road: { id: 'R_E', laneCount: 4, oneWay: false, hierarchy: 'main' }, end: 'start', angleDeg: 0 },
    { road: { id: 'R_S', laneCount: 4, oneWay: false, hierarchy: 'main' }, end: 'start', angleDeg: 90 },
    { road: { id: 'R_W', laneCount: 4, oneWay: false, hierarchy: 'main' }, end: 'start', angleDeg: 180 },
    { road: { id: 'R_N', laneCount: 4, oneWay: false, hierarchy: 'main' }, end: 'start', angleDeg: 270 },
  ])
  assert.equal(viaRoad.topologyClass, CLASSES.FOUR_WAY)
  assert.equal(viaRoad.eligible, true)
  assert.equal(viaRoad.arms.every(x => x.incomingLaneCount === 2 && x.outgoingLaneCount === 2), true)
})

test('WP2-1 Klassifizierung: tatsaechliche Strassen- und Spurdaten aus dem RoadNetworkManager', () => {
  const fixture = makeFourArmNetwork({ laneCount: 2 })
  const ixFour = fixture.net.addIntersection('J', 'fourWay')
  const four = classifyIntersectionTopology(ixFour)
  assert.equal(four.nodeId, 'J')
  assert.equal(four.topologyClass, CLASSES.FOUR_WAY)
  assert.equal(four.eligible, true)
  assert.deepEqual(four.eligibleTemplates, ['fourWay'])
  assert.equal(four.arms.every(a => a.incomingLaneCount === 1 && a.outgoingLaneCount === 1), true)

  const netAccess = buildFourArmRoadNetwork({ E: { type: 'access', hierarchy: 'access' } })
  const access = classifyIntersectionTopology(roadNetworkArms(netAccess, 'J'))
  assert.equal(access.topologyClass, CLASSES.FOUR_WAY)
  assert.equal(access.eligible, true)
  assert.deepEqual(access.eligibleTemplates, ['fourWay'])
  assert.equal(access.arms.find(a => a.roadId === 'R_E').hierarchy, 'access')

  const netOneWay = buildFourArmRoadNetwork({ N: { oneWay: true } })
  const oneWayArms = roadNetworkArms(netOneWay, 'J')
  const northArm = oneWayArms.find(a => a.roadId === 'R_N')
  assert.deepEqual(northArm.incomingLaneIds, [])
  assert.equal(northArm.outgoingLaneIds.length, 2)
  const rejected = classifyIntersectionTopology(oneWayArms)
  assert.equal(rejected.topologyClass, CLASSES.INVALID)
  assert.equal(rejected.eligible, false)
  assert.deepEqual(rejected.eligibleTemplates, [])
  assert.equal(rejected.rejectionReason, REASONS.ONE_WAY_ARM)
  assert.equal(rejected.rejectionDetails.arms[0].roadId, 'R_N')
  assert.equal(rejected.rejectionDetails.arms[0].oneWayKind, 'outgoingOnly')

  const netT = new RoadNetworkManager()
  netT.addNode({ id: 'X', x: 0, z: 0, layer: 0 })
  netT.addNode({ id: 'E', x: 40, z: 0, layer: 0 })
  netT.addNode({ id: 'W', x: -40, z: 0, layer: 0 })
  netT.addNode({ id: 'N', x: 0, z: -40, layer: 0 })
  netT.addRoad({ id: 'TE', start: { x: 0, z: 0 }, end: { x: 40, z: 0 }, startNodeId: 'X', endNodeId: 'E', type: 'side', laneCount: 2, layer: 0 })
  netT.addRoad({ id: 'TW', start: { x: -40, z: 0 }, end: { x: 0, z: 0 }, startNodeId: 'W', endNodeId: 'X', type: 'side', laneCount: 2, layer: 0 })
  netT.addRoad({ id: 'TN', start: { x: 0, z: 0 }, end: { x: 0, z: -40 }, startNodeId: 'X', endNodeId: 'N', type: 'residential', laneCount: 2, oneWay: true, layer: 0 })

  const nodeX = netT.getNode('X')
  const roadFallbackArms = netT.getConnectedRoads('X').map(road => {
    const atStart = road.startNodeId === 'X'
    const end = atStart ? 'start' : 'end'
    const other = atStart ? road.end : road.start
    return { road, end, armDir: { x: other.x - nodeX.x, z: other.z - nodeX.z } }
  })
  const viaRoadFallback = classifyIntersectionTopology(roadFallbackArms)
  assert.equal(viaRoadFallback.topologyClass, CLASSES.T_JUNCTION)
  assert.equal(viaRoadFallback.eligible, true)
  assert.deepEqual(viaRoadFallback.eligibleTemplates, ['tJunction'])
  assert.equal(viaRoadFallback.arms.find(a => a.roadId === 'TN').oneWayKind, 'outgoingOnly')
  assert.equal(viaRoadFallback.arms.find(a => a.roadId === 'TE').oneWayKind, 'bidirectional')

  const ixT = netT.addIntersection('X', 'tJunction')
  const viaApproaches = classifyIntersectionTopology(ixT)
  assert.equal(viaApproaches.topologyClass, CLASSES.T_JUNCTION)
  assert.equal(viaApproaches.eligible, true)
  assert.equal(viaApproaches.arms.find(a => a.roadId === 'TN').oneWayKind, 'outgoingOnly')
  assert.equal(viaApproaches.bidirectionalArmCount, 2)
})

test('WP2-1 Klassifizierung: Randfaelle liefern einen eindeutigen Ablehnungsgrund', () => {
  const tooFew = classifyIntersectionTopology([bidirectionalArm('E', 0), bidirectionalArm('N', 90)])
  assert.equal(tooFew.topologyClass, CLASSES.INVALID)
  assert.equal(tooFew.eligible, false)
  assert.deepEqual(tooFew.eligibleTemplates, [])
  assert.equal(tooFew.rejectionReason, REASONS.TOO_FEW_ARMS)
  assert.deepEqual(tooFew.rejectionDetails, { armCount: 2, minArms: RULES.minArms })

  const seven = Array.from({ length: 7 }, (_, i) =>
    bidirectionalArm('R' + i, (i * 360) / 7, { hierarchy: 'collector' }))
  const tooMany = classifyIntersectionTopology(seven)
  assert.equal(tooMany.eligible, false)
  assert.deepEqual(tooMany.eligibleTemplates, [])
  assert.equal(tooMany.rejectionReason, REASONS.TOO_MANY_ARMS)
  assert.deepEqual(tooMany.rejectionDetails, { armCount: 7, maxArms: RULES.maxArms })

  const allOutgoing = classifyIntersectionTopology([
    armDef('E', 0, 0, 2),
    armDef('N', 270, 0, 2),
    armDef('W', 180, 0, 2),
  ])
  assert.equal(allOutgoing.topologyClass, CLASSES.INVALID)
  assert.equal(allOutgoing.eligible, false)
  assert.equal(allOutgoing.rejectionReason, REASONS.NO_INCOMING_LANES)

  const allIncoming = classifyIntersectionTopology([
    armDef('E', 0, 2, 0),
    armDef('N', 270, 2, 0),
    armDef('W', 180, 2, 0),
  ])
  assert.equal(allIncoming.eligible, false)
  assert.equal(allIncoming.rejectionReason, REASONS.NO_OUTGOING_LANES)

  const fiveOneWay = [
    bidirectionalArm('A', 0, { hierarchy: 'main' }),
    armDef('B', 72, 0, 2, { hierarchy: 'collector' }),
    bidirectionalArm('C', 144, { hierarchy: 'collector' }),
    bidirectionalArm('D', 216, { hierarchy: 'collector' }),
    bidirectionalArm('E', 288, { hierarchy: 'main' }),
  ]
  const multiOneWay = classifyIntersectionTopology(fiveOneWay)
  assert.equal(multiOneWay.topologyClass, CLASSES.INVALID)
  assert.equal(multiOneWay.eligible, false)
  assert.deepEqual(multiOneWay.eligibleTemplates, [])
  assert.equal(multiOneWay.rejectionReason, REASONS.ONE_WAY_ARM)
  assert.equal(multiOneWay.rejectionDetails.arms[0].roadId, 'B')
  assert.equal(multiOneWay.rejectionDetails.arms[0].oneWayKind, 'outgoingOnly')
})
