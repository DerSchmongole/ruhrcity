import test from 'node:test'
import assert from 'node:assert/strict'
import { buildTestMap, describeTestMap } from '../RuhrCity/src/map/test-map.js'
import { RoadNetworkManager } from '../RuhrCity/src/map/road-network-manager.js'
import {
  validateNetwork,
  formatValidationReport,
  VALIDATION_CODES as C,
} from '../RuhrCity/src/map/network-validator.js'
import { makeFourArmNetwork } from './helpers/map-fixtures.mjs'
import { distance2 } from '../RuhrCity/src/map/network-types.js'

function clone(v) {
  return JSON.parse(JSON.stringify(v))
}

function codes(result) {
  return result.errors.map(e => e.code)
}

function baseSnapshot() {
  const { net } = makeFourArmNetwork({ laneCount: 4, centerX: 23, centerZ: -11, rotation: 0.2 })
  net.addIntersection('J', 'fourWay')
  const snap = net.toJSON()
  const r = validateNetwork(snap)
  assert.equal(r.valid, true, 'Basisnetz muss gueltig sein:\n' + formatValidationReport(r))
  return snap
}

test('Testmap ist vollstaendig und validator-gruen (Manager und Daten-Snapshot)', () => {
  const map = buildTestMap()
  assert.equal(map.id, 'phase2-testmap')
  assert.match(describeTestMap(map), /Knoten/)
  const r = validateNetwork(map.network)
  assert.equal(r.valid, true, formatValidationReport(r))
  assert.equal(r.errors.length, 0)
  assert.equal(r.stats.nodes, 16)
  assert.equal(r.stats.roads, 13)
  assert.equal(r.stats.intersections, 4)
  assert.ok(r.stats.lanes > 50)
  assert.ok(r.stats.connections > 50)
  assert.equal(map.features.layerTransitionCount, 1)
  assert.deepEqual(map.features.oneWayRoads, ['R_ONEWAY'])
  for (const t of ['access', 'industrial', 'main', 'parking', 'ramp', 'residential', 'side', 'underground']) {
    assert.ok(map.features.roadTypes.includes(t), 'Strassentyp fehlt: ' + t)
  }
  for (const t of ['fourWay', 'tJunction', 'largeIntersection', 'rampJunction']) {
    assert.ok(map.features.intersections.includes(t), 'Kreuzung fehlt: ' + t)
  }
  // Layer-Verbindung verbindet Rampe (Ebene 0) mit oberer Strasse (Ebene 1)
  assert.equal(map.layerConnection.kind, 'layerTransition')
  assert.equal(map.layerConnection.fromLayer, 0)
  assert.equal(map.layerConnection.toLayer, 1)
  assert.deepEqual(map.layers.map(l => l.layer), [-1, 0, 1])
  // Snapshot (nur Daten, ohne Manager) validiert genauso
  const rs = validateNetwork(map.network.toJSON())
  assert.equal(rs.valid, true, formatValidationReport(rs))
  // Manager.validate() nutzt denselben Validator
  assert.equal(map.network.validate().valid, true)
  // Alle IDs im Testnetz sind eindeutig
  const json = map.network.toJSON()
  const ids = [...json.nodes, ...json.roads, ...json.lanes, ...json.connections, ...json.intersections].map(e => e.id)
  assert.equal(new Set(ids).size, ids.length)
  assert.match(formatValidationReport(r), /^Netzwerk gueltig:/)
  assert.ok(!formatValidationReport(r).includes('CONTRADICTORY'))
})

function assertHasCode(result, code, messagePattern) {
  const hit = result.errors.filter(e => e.code === code)
  assert.ok(hit.length > 0, 'Fehlercode ' + code + ' fehlt; vorhanden: ' + [...new Set(codes(result))].join(', '))
  if (messagePattern) {
    assert.ok(hit.some(e => messagePattern.test(e.message)), 'Meldung passt nicht: ' + hit.map(e => e.message).join(' | '))
  }
  assert.ok(hit.every(e => typeof e.message === 'string' && e.message.length > 10 && e.entityType))
}

test('Validator erkennt doppelte IDs innerhalb und ueber Entitaetstypen', () => {
  const a = baseSnapshot()
  a.lanes[1].id = a.lanes[0].id
  const ra = validateNetwork(a)
  assert.equal(ra.valid, false)
  assertHasCode(ra, C.DUPLICATE_ID, /mehrfach/)

  const b = baseSnapshot()
  b.nodes[0].id = b.roads[0].id
  const rb = validateNetwork(b)
  assertHasCode(rb, C.DUPLICATE_ID, /bereits von node verwendet|bereits von road verwendet/)
})

test('Validator erkennt ungueltige Verbindungen (fehlende Spur, Selbstbezug, Doppelung, Geometrie)', () => {
  const snap = baseSnapshot()
  const lane = snap.lanes[0]
  snap.connections.push({ id: 'BAD_MISSING', fromLaneId: 'NOPE', toLaneId: lane.id, kind: 'successor', maneuver: 'straight', layer: 0, fromLayer: 0, toLayer: 0, intersectionId: null })
  let r = validateNetwork(snap)
  assertHasCode(r, C.INVALID_CONNECTION, /fehlende Spur/)

  const s2 = baseSnapshot()
  const c0 = s2.connections.find(c => c.kind === 'successor')
  s2.connections.push({ ...c0, id: 'DUP_CONN' })
  r = validateNetwork(s2)
  assertHasCode(r, C.INVALID_CONNECTION, /Doppelte Verbindung/)

  const s3 = baseSnapshot()
  const conn = s3.connections.find(c => c.kind === 'successor')
  const from = s3.lanes.find(l => l.id === conn.fromLaneId)
  const far = s3.lanes.find(l => l.id !== conn.toLaneId && l.id !== from.id && l.layer === from.layer &&
    !l.intersectionId && distance2(from.end, l.start) > 5)
  assert.ok(far)
  conn.toLaneId = far.id
  r = validateNetwork(s3)
  assertHasCode(r, C.INVALID_CONNECTION, /auseinander/)

  const s4 = baseSnapshot()
  s4.connections.push({ id: 'SELF', fromLaneId: lane.id, toLaneId: lane.id, kind: 'successor', maneuver: 'straight', layer: 0, fromLayer: 0, toLayer: 0, intersectionId: null })
  r = validateNetwork(s4)
  assertHasCode(r, C.INVALID_CONNECTION, /sich selbst/)
})

test('Validator erkennt falsche Fahrtrichtungen und Einbahn-Verstoesse', () => {
  const s1 = buildTestMap().network.toJSON()
  const forward = s1.lanes.find(l => l.roadId === 'R_MAIN_N' && l.travel === 'forward')
  forward.travel = 'reverse'
  let r = validateNetwork(s1)
  assertHasCode(r, C.WRONG_TRAVEL_DIRECTION, /nicht in ihrer deklarierten Richtung/)

  const s2 = baseSnapshot()
  const l2 = s2.lanes.find(l => l.travel === 'forward' && !l.intersectionId)
  l2.direction = { x: -l2.direction.x, z: -l2.direction.z }
  r = validateNetwork(s2)
  assertHasCode(r, C.WRONG_TRAVEL_DIRECTION, /Fahrtrichtung passt nicht zur Geometrie|deklarierten Richtung/)

  const s3 = buildTestMap().network.toJSON()
  s3.roads.find(x => x.id === 'R_ONEWAY').oneWay = false
  r = validateNetwork(s3)
  assertHasCode(r, C.ONE_WAY_VIOLATION, /keine Spuren in beiden Fahrtrichtungen/)

  const s4 = buildTestMap().network.toJSON()
  s4.roads.find(x => x.id === 'R_MAIN_S').oneWay = true
  r = validateNetwork(s4)
  assertHasCode(r, C.ONE_WAY_VIOLATION, /Einbahnstrasse/)

  const s5 = buildTestMap().network.toJSON()
  const owLane = s5.lanes.find(l => l.roadId === 'R_ONEWAY')
  owLane.travel = 'reverse'
  owLane.direction = { x: -owLane.direction.x, z: -owLane.direction.z }
  r = validateNetwork(s5)
  assertHasCode(r, C.ONE_WAY_VIOLATION, /enthaelt eine Spur in Gegenrichtung|keine Rueckwaertsspur/)
})

test('Validator erkennt fehlende Vorgaenger/Nachfolger und inkonsistente Spurenlisten', () => {
  const predSnap = baseSnapshot()
  const internal = predSnap.lanes.find(l => l.intersectionId && l.type === 'left')
  assert.ok(internal)
  internal.predecessors = []
  let r = validateNetwork(predSnap)
  assertHasCode(r, C.MISSING_PREDECESSOR, /keinen Vorgaenger/)
  assertHasCode(r, C.LANE_LINK_MISMATCH, /fehlt Vorgaenger/)

  const succSnap = baseSnapshot()
  const internal2 = succSnap.lanes.find(l => l.intersectionId && l.type === 'right')
  internal2.successors = []
  r = validateNetwork(succSnap)
  assertHasCode(r, C.MISSING_SUCCESSOR, /keinen Nachfolger/)
  assertHasCode(r, C.LANE_LINK_MISMATCH, /fehlt Nachfolger/)

  const incomingSnap = baseSnapshot()
  const incomingLane = incomingSnap.lanes.find(l => !l.intersectionId && l.travel === 'reverse' && l.roadId === 'R_E')
  assert.ok(incomingLane)
  incomingLane.successors = []
  r = validateNetwork(incomingSnap)
  assertHasCode(r, C.MISSING_SUCCESSOR, /Einfahrende Spur .* endet an einer Kreuzung/)

  const linkSnap = baseSnapshot()
  const link = linkSnap.connections.find(c => c.kind === 'successor' && c.intersectionId)
  linkSnap.connections = linkSnap.connections.filter(c => c.id !== link.id)
  r = validateNetwork(linkSnap)
  assertHasCode(r, C.LANE_LINK_MISMATCH, /nennt Nachfolger|fehlt Nachfolger/)
})

test('Validator erkennt ungueltige Ebenen und Ebenenverbindungen', () => {
  const s1 = buildTestMap().network.toJSON()
  s1.lanes[0].layer = -3
  let r = validateNetwork(s1)
  assertHasCode(r, C.INVALID_LAYER, /ungueltige Ebene/)

  const s2 = buildTestMap().network.toJSON()
  s2.nodes[0].layer = -9
  r = validateNetwork(s2)
  assertHasCode(r, C.INVALID_LAYER, /ungueltige Ebene/)

  // Ebenenwechsel als normale Fortsetzung deklariert
  const s3 = buildTestMap().network.toJSON()
  const link = s3.connections.find(c => c.id === 'LINK_RAMP_UPPER')
  link.kind = 'successor'
  r = validateNetwork(s3)
  assertHasCode(r, C.INVALID_LAYER_CONNECTION, /wechselt die Ebene/)

  // Ebenenwechsel mit uebersprungener Ebene (0 -> 2)
  const s4 = buildTestMap().network.toJSON()
  const link4 = s4.connections.find(c => c.id === 'LINK_RAMP_UPPER')
  const target = s4.lanes.find(l => l.id === link4.toLaneId)
  target.layer = 2
  link4.toLayer = 2
  r = validateNetwork(s4)
  assertHasCode(r, C.INVALID_LAYER_CONNECTION, /ueberspringt Ebenen/)

  // Ebenenwechsel mit zu weit auseinanderliegenden Spurenden
  const s5 = buildTestMap().network.toJSON()
  const link5 = s5.connections.find(c => c.id === 'LINK_RAMP_UPPER')
  link5.toLaneId = 'R_UPPER:r0'
  r = validateNetwork(s5)
  assertHasCode(r, C.INVALID_LAYER_CONNECTION, /zu weit auseinander/)

  // Ebenenwechsel auf derselben Ebene
  const s6 = baseSnapshot()
  const lc = s6.connections.find(c => c.kind === 'laneChange')
  lc.kind = 'layerTransition'
  lc.maneuver = 'layerTransition'
  r = validateNetwork(s6)
  assertHasCode(r, C.INVALID_LAYER_CONNECTION, /derselben Ebene/)

  // Ebenenangaben der Verbindung passen nicht zu den Spuren
  const s7 = baseSnapshot()
  const normal = s7.connections.find(c => c.kind === 'successor')
  normal.layer = 1
  r = validateNetwork(s7)
  assertHasCode(r, C.INVALID_LAYER)
})

test('Validator erkennt widerspruechliche Abbiegebewegungen', () => {
  // Erlaubtes Manoever ohne passende Verbindung
  const s1 = baseSnapshot()
  const incoming = s1.lanes.find(l => l.maneuvers.join(',') === 'straight,right' && !l.intersectionId)
  assert.ok(incoming)
  incoming.maneuvers.push('left')
  let r = validateNetwork(s1)
  assertHasCode(r, C.CONTRADICTORY_MANEUVER, /erlaubt "left", aber es gibt keine passende Verbindung/)

  // Verbindung nutzt Manoever, das die Spur nicht erlaubt
  const s2 = baseSnapshot()
  const lane2 = s2.lanes.find(l => l.maneuvers.includes('left') && !l.intersectionId)
  lane2.maneuvers = lane2.maneuvers.filter(m => m !== 'left')
  r = validateNetwork(s2)
  assertHasCode(r, C.CONTRADICTORY_MANEUVER, /nutzt Manoever "left"/)

  // Spurtyp passt nicht zu den Manoevern
  const s3 = baseSnapshot()
  const turn = s3.lanes.find(l => l.intersectionId && l.type === 'left')
  turn.type = 'right'
  r = validateNetwork(s3)
  assertHasCode(r, C.CONTRADICTORY_MANEUVER, /Typ "right"/)

  // Kreuzungsdaten widersprechen den Spurdaten
  const s4 = baseSnapshot()
  const ix = s4.intersections[0]
  const laneId = ix.approaches[0].incomingLaneIds[0]
  ix.approaches[0].maneuvers[laneId] = ['right']
  r = validateNetwork(s4)
  assertHasCode(r, C.CONTRADICTORY_MANEUVER, /widersprechen den Kreuzungsdaten/)

  // Interne Spur mit falschem maneuver-Feld
  const s5 = baseSnapshot()
  const internal = s5.lanes.find(l => l.intersectionId && l.type === 'straight')
  internal.maneuver = 'right'
  r = validateNetwork(s5)
  assertHasCode(r, C.CONTRADICTORY_MANEUVER, /hat Manoever "right"/)
})

test('Validator erkennt nicht erreichbare Spuren und Kreuzungen', () => {
  const s1 = baseSnapshot()
  const internal = s1.lanes.find(l => l.intersectionId && l.type === 'straight')
  assert.ok(internal)
  const predConn = s1.connections.find(c => c.kind === 'successor' && c.toLaneId === internal.id)
  assert.ok(predConn)
  s1.connections = s1.connections.filter(c => c.id !== predConn.id)
  const fromLane = s1.lanes.find(l => l.id === predConn.fromLaneId)
  fromLane.successors = fromLane.successors.filter(id => id !== internal.id)
  internal.predecessors = internal.predecessors.filter(id => id !== fromLane.id)
  const ix = s1.intersections[0]
  if (ix.connectionIds) ix.connectionIds = ix.connectionIds.filter(id => id !== predConn.id)
  let r = validateNetwork(s1)
  const hit = r.errors.find(e => e.code === C.UNREACHABLE_LANE && e.entityId === internal.id)
  assert.ok(hit, 'nicht erreichbare Spur muss gemeldet werden; Codes: ' + [...new Set(codes(r))].join(', '))
  assert.match(hit.message, /von keinem freien Strassenanfang aus erreichbar/)

  // Kreuzung ohne erreichbare Einfahrt
  const s2 = baseSnapshot()
  for (const a of s2.intersections[0].approaches) a.incomingLaneIds = []
  r = validateNetwork(s2)
  assertHasCode(r, C.UNREACHABLE_INTERSECTION, /von keinem freien Strassenanfang aus erreichbar/)

  // Kreuzung ohne Weg zu einem freien Strassenende
  const s3 = baseSnapshot()
  for (const a of s3.intersections[0].approaches) a.outgoingLaneIds = []
  r = validateNetwork(s3)
  assertHasCode(r, C.UNREACHABLE_INTERSECTION, /keinen Weg zu einem freien Strassenende/)
})

test('Validator erkennt Spuranzahl-Fehler und fehlerhafte Kreuzungsdaten', () => {
  const s1 = baseSnapshot()
  const road = s1.roads[0]
  road.laneIds = road.laneIds.slice(0, -1)
  let r = validateNetwork(s1)
  assertHasCode(r, C.LANE_COUNT_MISMATCH, /erwartet/)

  const s2 = baseSnapshot()
  s2.intersections[0].approaches[0].incomingLaneIds.push('GHOST')
  r = validateNetwork(s2)
  assertHasCode(r, C.INTERSECTION_CONFIGURATION, /fehlende eingehende Spur/)

  const s3 = baseSnapshot()
  s3.intersections[0].internalLaneIds.push('GHOST_LANE')
  r = validateNetwork(s3)
  assertHasCode(r, C.INTERSECTION_CONFIGURATION, /fehlende interne Spur/)
})

test('Alle Kreuzungstemplates erzeugen validator-gruene Netze', () => {
  const cases = [
    ['fourWay', { laneCount: 4 }, {}],
    ['largeIntersection', { laneCount: 6 }, {}],
    ['turnIntersection', { laneCount: 6 }, {}],
    ['roundabout', { laneCount: 4 }, {}],
    ['roundabout', { laneCount: 4 }, { ringLanes: 2 }],
  ]
  for (const [type, netOpts, ixOpts] of cases) {
    const { net } = makeFourArmNetwork(netOpts)
    net.addIntersection('J', type, ixOpts)
    const r = net.validate()
    assert.equal(r.valid, true, type + ' ' + JSON.stringify(ixOpts) + ' ungueltig:\n' + formatValidationReport(r))
  }
  // T-Kreuzung separat
  const t = new RoadNetworkManager()
  t.addNode({ id: 'C', x: 5, z: 5, layer: 0 })
  t.addNode({ id: 'E', x: 40, z: 5, layer: 0 })
  t.addNode({ id: 'N', x: 5, z: -35, layer: 0 })
  t.addNode({ id: 'S', x: 5, z: 40, layer: 0 })
  t.addRoad({ id: 'RE', start: { x: 5, z: 5 }, end: { x: 40, z: 5 }, startNodeId: 'C', endNodeId: 'E', type: 'side', laneCount: 2, layer: 0 })
  t.addRoad({ id: 'RN', start: { x: 5, z: 5 }, end: { x: 5, z: -35 }, startNodeId: 'C', endNodeId: 'N', type: 'residential', laneCount: 2, layer: 0 })
  t.addRoad({ id: 'RS', start: { x: 5, z: 40 }, end: { x: 5, z: 5 }, startNodeId: 'S', endNodeId: 'C', type: 'access', laneCount: 2, layer: 0 })
  t.addIntersection('C', 'tJunction')
  const rt = t.validate()
  assert.equal(rt.valid, true, 'tJunction ungueltig:\n' + formatValidationReport(rt))
})

test('Fehlerbericht ist verstaendlich und enthaelt Code, Entitaet und Meldung', () => {
  const snap = baseSnapshot()
  snap.lanes[1].id = snap.lanes[0].id
  const r = validateNetwork(snap)
  const text = formatValidationReport(r)
  assert.match(text, /Netzwerk ungueltig: \d+ Fehler/)
  assert.match(text, /\[DUPLICATE_ID\] lane/)
  assert.ok(r.errors.every(e => e.code && e.entityType && typeof e.message === 'string'))
})

test('Validator erkennt fehlende Felder, Geometriefehler, falsche Halteposition und ungueltige Spurwechsel', () => {
  // MISSING_FIELD: unbekannter Spurtyp
  const s1 = baseSnapshot()
  const l1 = s1.lanes.find(l => !l.intersectionId)
  l1.type = 'hover'
  let r = validateNetwork(s1)
  assertHasCode(r, C.MISSING_FIELD, /ungueltigen Spurtyp/)

  // MISSING_FIELD: Entitaet ohne gueltige ID
  const s1b = baseSnapshot()
  s1b.nodes.push({ x: 1, z: 2, layer: 0 })
  r = validateNetwork(s1b)
  assertHasCode(r, C.MISSING_FIELD, /ohne gueltige ID/)

  // GEOMETRY_ERROR: leere Polylinie
  const s2 = baseSnapshot()
  const l2 = s2.lanes.find(l => !l.intersectionId)
  l2.polyline = [{ ...l2.start }, { ...l2.start }]
  r = validateNetwork(s2)
  assertHasCode(r, C.GEOMETRY_ERROR, /leere Polylinie/)

  // GEOMETRY_ERROR: Strasse endet nicht am Knoten
  const s2b = baseSnapshot()
  s2b.roads[0].start = { x: s2b.roads[0].start.x + 3, z: s2b.roads[0].start.z + 3 }
  r = validateNetwork(s2b)
  assertHasCode(r, C.GEOMETRY_ERROR, /endet nicht am Knoten/)

  // INVALID_STOP_POSITION: Halteposition nicht am Spurende
  const s3 = baseSnapshot()
  const l3 = s3.lanes.find(l => !l.intersectionId)
  l3.stopPosition = { x: l3.end.x + 5, z: l3.end.z }
  r = validateNetwork(s3)
  assertHasCode(r, C.INVALID_STOP_POSITION, /liegt nicht am Spurende/)

  // INVALID_STOP_POSITION: fehlende Halteposition
  const s3b = baseSnapshot()
  s3b.lanes[0].stopPosition = null
  r = validateNetwork(s3b)
  assertHasCode(r, C.INVALID_STOP_POSITION, /keine gueltige Halteposition/)

  // INVALID_LANE_CHANGE: Spurwechsel verbindet entgegengesetzte Fahrtrichtungen
  const s4 = baseSnapshot()
  const lc = s4.connections.find(c => c.kind === 'laneChange' && c.fromLaneId.endsWith(':f0'))
  const fromLane = s4.lanes.find(l => l.id === lc.fromLaneId)
  lc.toLaneId = fromLane.roadId + ':r0'
  r = validateNetwork(s4)
  assertHasCode(r, C.INVALID_LANE_CHANGE, /entgegengesetzte Fahrtrichtungen/)

  // INVALID_LANE_CHANGE: Spurwechsel zwischen verschiedenen Strassen
  const s4b = baseSnapshot()
  const lc2 = s4b.connections.find(c => c.kind === 'laneChange' && c.fromLaneId.endsWith(':f0'))
  const otherRoad = s4b.roads.find(x => x.id !== lc2.fromLaneId.split(':')[0])
  const otherForward = s4b.lanes.find(l => l.roadId === otherRoad.id && l.travel === 'forward' && !l.intersectionId)
  lc2.toLaneId = otherForward.id
  r = validateNetwork(s4b)
  assertHasCode(r, C.INVALID_LANE_CHANGE, /verschiedener Strassen/)
})

test('Validator-Statistik und VALIDATION_CODES sind vollstaendig und konsistent', () => {
  const map = buildTestMap()
  const r = validateNetwork(map.network)
  assert.equal(r.valid, true, formatValidationReport(r))
  assert.equal(r.stats.nodes, 16)
  assert.equal(r.stats.roads, 13)
  assert.equal(r.stats.lanes, 80)
  assert.equal(r.stats.internalLanes, 42)
  assert.equal(r.stats.roadLanes, 38)
  assert.equal(r.stats.connections, 111)
  assert.equal(r.stats.intersections, 4)
  assert.equal(r.stats.errors, 0)
  assert.equal(r.stats.warnings, 0)
  const expectedCodes = [
    'CONTRADICTORY_MANEUVER', 'DUPLICATE_ID', 'GEOMETRY_ERROR', 'INTERSECTION_CONFIGURATION',
    'INVALID_CONNECTION', 'INVALID_LAYER', 'INVALID_LAYER_CONNECTION', 'INVALID_LANE_CHANGE',
    'INVALID_STOP_POSITION', 'LANE_COUNT_MISMATCH', 'LANE_LINK_MISMATCH', 'MISSING_FIELD',
    'MISSING_PREDECESSOR', 'MISSING_SUCCESSOR', 'ONE_WAY_VIOLATION', 'UNREACHABLE_INTERSECTION',
    'UNREACHABLE_LANE', 'WRONG_TRAVEL_DIRECTION',
  ]
  assert.equal(Object.keys(C).length, expectedCodes.length)
  for (const code of expectedCodes) assert.equal(C[code], code)
  for (const [key, value] of Object.entries(C)) assert.equal(key, value)
})
