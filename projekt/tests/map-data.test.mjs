import test from 'node:test'
import assert from 'node:assert/strict'
import { pathToFileURL } from 'node:url'
import path from 'node:path'

const base = path.resolve('RuhrCity/src/map/')
const load = (file) => import(pathToFileURL(path.join(base, file)).href)

test('Ebene-Helfer: -2..2+ gueltig, kleinere Werte ungueltig', async () => {
  const t = await load('network-types.js')
  for (const l of [-2, -1, 0, 1, 2, 3, 12]) assert.equal(t.isValidLayer(l), true)
  for (const l of [-3, 0.5, '0', null, NaN]) assert.equal(t.isValidLayer(l), false)
  assert.equal(t.layerElevation(-2), -8)
  assert.equal(t.layerElevation(-1), -4)
  assert.equal(t.layerElevation(0), 0)
  assert.equal(t.layerElevation(1), 5)
  assert.equal(t.layerElevation(2), 10)
  assert.throws(() => t.assertValidLayer(-3))
})

test('Abbiegeklassifikation: geradeaus, rechts, links', async () => {
  const t = await load('network-types.js')
  // Fahrt nach Norden (-z): rechts = +x, links = -x
  const north = { x: 0, z: -1 }
  assert.equal(t.classifyTurn(north, { x: 0, z: -1 }), 'straight')
  assert.equal(t.classifyTurn(north, { x: 1, z: 0 }), 'right')
  assert.equal(t.classifyTurn(north, { x: -1, z: 0 }), 'left')
})

test('Road: Pflichtfelder, Ableitungen und Validierung', async () => {
  const { Road } = await load('road.js')
  const road = new Road({ id: 'r1', start: { x: 0, z: 0 }, end: { x: 0, z: -100 }, type: 'main', laneCount: 4, layer: 0 })
  assert.equal(road.length, 100)
  assert.deepEqual(road.direction, { x: 0, z: -1 })
  assert.equal(road.width, 14)
  assert.equal(road.laneWidth, 3.5)
  assert.equal(road.speedLimit, 50)
  assert.equal(road.forwardLaneCount, 2)
  assert.equal(road.reverseLaneCount, 2)
  assert.equal(road.oneWay, false)

  const oneWay = new Road({ id: 'r2', start: { x: 0, z: 0 }, end: { x: 10, z: 0 }, type: 'residential', laneCount: 3, oneWay: true, layer: 0 })
  assert.equal(oneWay.forwardLaneCount, 3)
  assert.equal(oneWay.reverseLaneCount, 0)
  assert.equal(oneWay.allowsDirection({ x: 1, z: 0 }), true)
  assert.equal(oneWay.allowsDirection({ x: -1, z: 0 }), false)

  assert.throws(() => new Road({ id: 'bad', start: { x: 0, z: 0 }, end: { x: 0, z: 10 }, type: 'main', laneCount: 3, layer: 0 }), /gerade laneCount/)
  assert.throws(() => new Road({ id: 'bad2', start: { x: 0, z: 0 }, end: { x: 0, z: 10 }, type: 'side', laneCount: 2, layer: -3 }), /Ebene/)
  assert.throws(() => new Road({ id: 'bad3', start: { x: 0, z: 0 }, end: { x: 0, z: 10 }, type: 'side', laneCount: 2, width: 2, layer: 0 }), /weniger als/)
  assert.throws(() => new Road({ id: 'bad4', start: { x: 1, z: 1 }, end: { x: 1, z: 1 }, type: 'side', laneCount: 2, layer: 0 }), /verschieden/)
  assert.throws(() => new Road({ id: 'bad5', start: { x: 0, z: 0 }, end: { x: 0, z: 10 }, type: 'side', laneCount: 2, layer: 0, speedLimit: 0 }), /Geschwindigkeitslimit/)
})

test('Road unterstuetzt alle acht Strassentypen', async () => {
  const { Road } = await load('road.js')
  const { ROAD_TYPE_LIST } = await load('network-types.js')
  assert.deepEqual([...ROAD_TYPE_LIST].sort(), ['access', 'industrial', 'main', 'parking', 'ramp', 'residential', 'side', 'underground'])
  for (const type of ROAD_TYPE_LIST) {
    const r = new Road({ id: 'r-' + type, start: { x: 0, z: 0 }, end: { x: 30, z: 0 }, type, laneCount: 2, layer: 0 })
    assert.equal(r.type, type)
  }
})

test('Lane: Geometrie, Manoever, Vorgaenger/Nachfolger und alle Spurtypen', async () => {
  const { Lane } = await load('lane.js')
  const { LANE_TYPE_LIST } = await load('network-types.js')
  assert.deepEqual([...LANE_TYPE_LIST].sort(), ['combined', 'entry', 'exit', 'left', 'parking', 'ramp', 'right', 'straight'])
  const lane = new Lane({
    id: 'l1', roadId: 'r1', start: { x: 0, z: 0 }, end: { x: 0, z: -30 },
    type: 'straight', speedLimit: 50, layer: 0, maneuvers: ['straight', 'straight'],
  })
  assert.deepEqual(lane.maneuvers, ['straight'])
  assert.deepEqual(lane.direction, { x: 0, z: -1 })
  assert.equal(lane.length, 30)
  assert.deepEqual(lane.stopPosition, { x: 0, z: -30 })
  assert.equal(lane.layer, 0)
  assert.equal(lane.intersectionId, null)
  lane.addManeuver('left')
  assert.deepEqual(lane.maneuvers, ['straight', 'left'])
  lane.setGeometry({ x: 0, z: 0 }, { x: 0, z: -10 }, [{ x: 0, z: 0 }, { x: 2, z: -5 }, { x: 0, z: -10 }])
  assert.ok(lane.length > 10)
  assert.deepEqual(lane.start, { x: 0, z: 0 })
  assert.deepEqual(lane.end, { x: 0, z: -10 })
  assert.throws(() => new Lane({ id: 'x', roadId: 'r', start: { x: 0, z: 0 }, end: { x: 1, z: 0 }, type: 'unknown', speedLimit: 30, layer: 0 }), /Spurtyp/)
  assert.throws(() => new Lane({ id: 'x', roadId: 'r', start: { x: 0, z: 0 }, end: { x: 1, z: 0 }, type: 'straight', speedLimit: 30, layer: 0, maneuvers: ['fly'] }), /Fahrmanoever/)
})

test('Node, Connection und Intersection: Daten und Validierung', async () => {
  const { Node } = await load('node.js')
  const { Connection } = await load('connection.js')
  const { Intersection } = await load('intersection.js')
  const node = new Node({ id: 'n1', x: 3, z: 4, layer: 0 })
  assert.deepEqual(node.position, { x: 3, z: 4 })
  assert.equal(node.intersectionId, null)
  assert.throws(() => new Node({ id: 'n2', x: 0, z: 0, layer: -3 }), /Ebene/)

  const same = new Connection({ id: 'c1', fromLaneId: 'a', toLaneId: 'b', kind: 'successor', maneuver: 'straight', layer: 0, fromLayer: 0, toLayer: 0 })
  assert.equal(same.layer, 0)
  assert.equal(same.isLongitudinal, true)
  assert.equal(same.isLayerTransition, false)
  assert.throws(() => new Connection({ id: 'c2', fromLaneId: 'a', toLaneId: 'a', kind: 'successor', layer: 0, fromLayer: 0, toLayer: 0 }), /Selbstverbindung/)
  assert.throws(() => new Connection({ id: 'c3', fromLaneId: 'a', toLaneId: 'b', kind: 'layerTransition', layer: 0, fromLayer: 0, toLayer: 0 }), /unterschiedliche Ebenen/)
  assert.throws(() => new Connection({ id: 'c4', fromLaneId: 'a', toLaneId: 'b', kind: 'successor', layer: 0, fromLayer: 0, toLayer: 1 }), /layerTransition/)
  const tr = new Connection({ id: 'c5', fromLaneId: 'a', toLaneId: 'b', kind: 'layerTransition', layer: 0, fromLayer: 0, toLayer: 1 })
  assert.equal(tr.isLayerTransition, true)
  assert.equal(tr.maneuver, 'layerTransition')

  const ix = new Intersection({ id: 'i1', nodeId: 'n1', x: 0, z: 0, layer: 0, type: 'fourWay', radius: 8 })
  assert.equal(ix.type, 'fourWay')
  ix.addApproach({ roadId: 'r1', end: 'end', armDir: { x: 1, z: 0 } })
  assert.equal(ix.approaches.length, 1)
  assert.throws(() => new Intersection({ id: 'i2', nodeId: 'n1', x: 0, z: 0, layer: 0, type: 'magic', radius: 8 }), /Template-Typ/)
})
