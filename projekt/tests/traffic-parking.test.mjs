import test from 'node:test'
import assert from 'node:assert/strict'
import { generateCity } from '../RuhrCity/src/city/city-generator.js'
import {
  generateParkingGarage,
  generateUndergroundGarage,
  GARAGE_DEFAULTS,
} from '../RuhrCity/src/city/parking-garage-generator.js'
import { RoadNetworkManager } from '../RuhrCity/src/map/road-network-manager.js'
import { validateNetwork } from '../RuhrCity/src/map/network-validator.js'
import { buildCollisionData, overlap3D } from '../RuhrCity/src/map/collision-data.js'
import { RAMP_LIMITS } from '../RuhrCity/src/map/ramp-system.js'
import { layerElevation } from '../RuhrCity/src/map/network-types.js'
import { ParkingManager } from '../RuhrCity/src/traffic/parking-manager.js'
import { TrafficSimulation } from '../RuhrCity/src/traffic/traffic-sim.js'
import { DestinationCatalog } from '../RuhrCity/src/traffic/destinations.js'
import {
  LAYER_VIEW_MODE,
  layerLabel,
  layerRelation,
  layerVisualPolicy,
  layerSceneState,
  layerSceneLighting,
  resolveActiveLayer,
  cameraTargetForLayer,
  createCameraViewState,
  stepCameraView,
} from '../RuhrCity/src/traffic/traffic-camera.js'
import { createRng } from '../RuhrCity/src/core/rng.js'

const city = generateCity({})
const garage = city.parkingGarages.find(g => g.kind === 'parkingGarage')
const underground = city.parkingGarages.find(g => g.kind === 'undergroundGarage')
const layerSpot = (g, layer, n = 0) => g.spots.filter(s => s.layer === layer)[n]

// Fuehrt ein einzelnes Fahrzeug bis zum Ziel/Parkvorgang und protokolliert
// Hoehen- und Ebenenverlauf der konkreten Fahrzeug-ID (ohne Recycling).
function runTrip(networkOrCity, startLaneId, destination, options = {}) {
  const isCity = !!networkOrCity.network
  const sim = new TrafficSimulation(networkOrCity, {
    initialVehicles: 0,
    signals: false,
    parkingDuration: options.parkingDuration ?? 1.5,
    ...(isCity ? { city: networkOrCity } : {}),
  })
  const agent = sim.spawnVehicle({
    laneId: startLaneId,
    s: options.s ?? 2,
    speed: options.speed ?? 4,
    destination,
  })
  assert.ok(agent, 'Fahrzeug konnte starten')
  const destId = agent.destination.id
  const targetSpotId = agent.destination.parkingSpotId || null
  const plannedRoute = [...agent.route.laneIds]
  let prevY = agent.position.y
  let maxDy = 0
  let prevLayer = agent.layer ?? 0
  const layersVisited = [prevLayer]
  let layerChanges = 0
  let parked = false
  let parkY = null
  let parkLayer = null
  let parkedSpotId = null
  let arrived = false
  let finalLane = null
  let finalY = null
  const events = []
  const maxSteps = options.maxSteps ?? 4000
  const dt = sim.dt
  for (let i = 0; i < maxSteps; i++) {
    const seqBefore = sim.eventSeq
    const parkingStartsBefore = sim.eventCounts.parkingStarted || 0
    const destReachedBefore = sim.eventCounts.destinationReached || 0
    const parkingCompletedBefore = sim.eventCounts.parkingCompleted || 0
    sim.step()
    const fresh = sim.events.filter(e => e.seq > seqBefore)
    for (const e of fresh) if (e.vehicleId === agent.id) events.push(e)
    const ag = sim.agents.find(a => a.id === agent.id)
    if (ag && ag.destination?.id === destId) {
      if (Number.isFinite(ag.position.y)) {
        maxDy = Math.max(maxDy, Math.abs(ag.position.y - prevY))
        prevY = ag.position.y
        finalY = ag.position.y
      }
      finalLane = ag.laneId
      if ((ag.layer ?? 0) !== prevLayer) {
        prevLayer = ag.layer ?? 0
        layersVisited.push(prevLayer)
        layerChanges++
      }
      if (ag.state === 'parking' && !parked) {
        parked = true
        parkY = ag.position.y
        parkLayer = ag.layer
        parkedSpotId = ag.destination.parkingSpotId || null
      }
    }
    const gotParking = (sim.eventCounts.parkingStarted || 0) > parkingStartsBefore || (sim.eventCounts.parkingCompleted || 0) > parkingCompletedBefore
    const gotDest = (sim.eventCounts.destinationReached || 0) > destReachedBefore
    if (targetSpotId) {
      if (gotParking || (gotDest && parked)) {
        arrived = true
        break
      }
    } else if (gotDest) {
      arrived = true
      break
    }
  }
  return {
    sim, agent, destId, targetSpotId, plannedRoute, events, maxDy, layersVisited, layerChanges,
    parked, parkY, parkLayer, parkedSpotId, arrived, finalLane, finalY,
    timeUsed: sim.time, dt,
  }
}

test('ParkingManager: eindeutige IDs, Status und exklusive Reservierungen', () => {
  const pm = new ParkingManager(city)
  const stats0 = pm.getStats()
  assert.equal(stats0.total, city.parkingSpots.length)
  assert.equal(stats0.total, 46)
  assert.equal(stats0.reserved, 0)
  assert.equal(stats0.occupied, 0)
  assert.deepEqual(stats0.garageIds, ['parking-garage-1', 'underground-garage-1'])
  assert.deepEqual(stats0.layers, [-1, 0, 1])
  const ids = new Set(pm.getAllSpots().map(s => s.id))
  assert.equal(ids.size, pm.getAllSpots().length, 'Parkplatz-IDs sind eindeutig')
  for (const spot of pm.getAllSpots()) {
    assert.match(spot.id, /^pk-/)
    assert.ok(spot.garageId)
    assert.ok(Number.isInteger(spot.layer))
    assert.ok(Number.isFinite(spot.x) && Number.isFinite(spot.z))
    assert.ok(spot.width > 0 && spot.length > 0)
    assert.equal(spot.status, 'free')
  }
  const target = layerSpot(garage, 1, 0)
  assert.equal(pm.reserve(target.id, 'veh-A', 1).ok, true)
  assert.equal(pm.getSpot(target.id).status, 'reserved')
  assert.equal(pm.getSpot(target.id).reservedBy, 'veh-A')
  const second = pm.reserve(target.id, 'veh-B', 2)
  assert.equal(second.ok, false)
  assert.equal(second.reason, 'reserved')
  assert.equal(pm.getSpot(target.id).reservedBy, 'veh-A')
  assert.equal(pm.reserve(target.id, 'veh-A', 3).alreadyReserved, true)
  assert.equal(pm.occupy(target.id, 'veh-B', 4).ok, false)
  assert.equal(pm.occupy(target.id, 'veh-A', 4).ok, true)
  assert.equal(pm.getSpot(target.id).status, 'occupied')
  assert.equal(pm.getSpot(target.id).occupiedBy, 'veh-A')
  assert.equal(pm.reserve(target.id, 'veh-B', 5).reason, 'occupied')
  assert.equal(pm.release(target.id, 'veh-B', 6).ok, false)
  assert.equal(pm.release(target.id, 'veh-A', 6).ok, true)
  assert.equal(pm.getSpot(target.id).status, 'free')
  assert.equal(pm.getSpot(target.id).reservedBy, null)
  assert.equal(pm.getSpot(target.id).occupiedBy, null)
  // Naechster freier Platz: deterministisch, bevorzugt gleiche Ebene.
  const near = pm.reserveNear('veh-C', { x: layerSpot(underground, -1, 0).x, y: -4, z: layerSpot(underground, -1, 0).z, layer: -1 }, { garageId: 'underground-garage-1' }, 7)
  assert.equal(near.ok, true)
  assert.equal(near.spot.garageId, 'underground-garage-1')
  assert.equal(near.spot.layer, -1)
  // Doppelte IDs werden abgelehnt.
  assert.throws(() => pm.addSpot({ ...target, id: target.id }), /doppelt/)
  // Ein Fahrzeug besitzt hoechstens einen Platz: Wechsel gibt den alten frei,
  // auch wenn er bereits belegt war (kein verwaister occupied-Status).
  const spotB = layerSpot(garage, 1, 1)
  const spotC = layerSpot(garage, 1, 2)
  assert.equal(pm.reserve(target.id, 'veh-D', 10).ok, true)
  assert.equal(pm.occupy(target.id, 'veh-D', 11).ok, true)
  assert.equal(pm.reserve(spotB.id, 'veh-D', 12).ok, true)
  assert.equal(pm.getSpot(target.id).status, 'free')
  assert.equal(pm.getSpot(spotB.id).status, 'reserved')
  assert.equal(pm.getSpotForVehicle('veh-D').id, spotB.id)
  const statsD = pm.getStats()
  assert.equal(statsD.occupied, 0)
  assert.equal(statsD.reserved, 2, 'veh-C und veh-D sind reserviert')
  assert.equal(pm.releaseByVehicle('veh-D', 13).ok, true)
  assert.equal(pm.getSpot(spotB.id).status, 'free')
  assert.equal(pm.reserve(spotC.id, 'veh-E', 14).ok, true)
  assert.equal(pm.occupy(spotB.id, 'veh-E', 15).ok, true)
  assert.equal(pm.getSpot(spotC.id).status, 'free')
  assert.equal(pm.getSpot(spotB.id).status, 'occupied')
  assert.equal(pm.getSpotForVehicle('veh-E').id, spotB.id)
  assert.equal(pm.releaseByVehicle('veh-E', 16).ok, true)
  assert.equal(pm.getSpot(spotB.id).status, 'free')
  assert.equal(pm.getStats().occupied, 0)
})

test('Parkhausgenerator: Parameter, Validierung, Rampen und Ebenenhohen', () => {
  const net = new RoadNetworkManager()
  const opts = {
    id: 'param-garage',
    levels: [-2, -1, 0, 1, 2],
    width: 46,
    depth: 28,
    parkingSpaces: 50,
    rampCount: 6,
    entranceCount: 2,
    exitCount: 2,
    laneWidth: 3.2,
    levelHeights: { '-2': -8, '-1': -4, 0: 0, 1: 4.2, 2: 8.4 },
    origin: { x: 0, z: 0 },
    direction: { x: 1, z: 0 },
    approach: 12,
    connectorLength: 20,
  }
  const g = generateParkingGarage(net, opts)
  const validation = validateNetwork(net)
  assert.equal(validation.valid, true, JSON.stringify(validation.errors?.slice(0, 3)))
  assert.deepEqual(g.levels, [-2, -1, 0, 1, 2])
  assert.equal(g.width, 46)
  assert.equal(g.depth, 28)
  assert.equal(g.spots.length, 50)
  assert.equal(new Set(g.spots.map(s => s.id)).size, 50)
  for (const layer of g.levels) {
    assert.equal(g.spots.filter(s => s.layer === layer).length, 10)
    assert.ok(g.levelData.some(d => d.layer === layer && d.elevation === opts.levelHeights[layer]))
  }
  assert.equal(g.ramps.length, 6)
  assert.equal(g.entranceLaneIds.length, 2)
  assert.equal(g.exitLaneIds.length, 2)
  for (const ramp of g.ramps) {
    assert.ok(ramp.length > 0)
    assert.ok(ramp.slope > 0 && ramp.slope <= RAMP_LIMITS.maxSlope)
    const up = net.getLane(ramp.upLaneId)
    assert.ok(Math.abs(up.endY - up.startY) > 1, 'Rampe ueberbrueckt eine Ebenenhoehe')
    assert.equal(ramp.length >= Math.abs(up.endY - up.startY) / ramp.slope - 0.5, true)
    assert.ok(net.getLane(ramp.upLaneId).slope <= RAMP_LIMITS.hardMaxSlope + 1e-6)
  }
  for (const road of net.getAllRoads()) {
    if (road.garageId === g.id && road.type === 'parking') assert.equal(road.width, 3.2)
  }
  // Deterministisch: zweites Netz mit gleichen Parametern liefert gleiche IDs/Punkte.
  const net2 = new RoadNetworkManager()
  const g2 = generateParkingGarage(net2, opts)
  assert.deepEqual(g2.spots.map(s => s.id), g.spots.map(s => s.id))
  assert.deepEqual(g2.spots.map(s => [s.x, s.z]), g.spots.map(s => [s.x, s.z]))
  assert.equal(validateNetwork(net2).valid, true)

  // Tiefgarage mit zwei Untergeschossen, eigener Zufahrt und Beleuchtung.
  const ugNet = new RoadNetworkManager()
  const ug = generateUndergroundGarage(ugNet, {
    id: 'ug-param',
    levels: [-2, -1],
    width: 40,
    depth: 24,
    parkingSpaces: 16,
    origin: { x: 100, z: 100 },
    direction: { x: 0, z: 1 },
  })
  assert.equal(validateNetwork(ugNet).valid, true)
  assert.deepEqual(ug.levels, [-2, -1])
  assert.equal(ug.spots.length, 16)
  assert.equal(ug.kind, 'undergroundGarage')
  for (const layer of [-2, -1]) {
    const info = ug.levelData.find(d => d.layer === layer)
    assert.equal(info.lighting.underground, true)
    assert.ok(info.lighting.ambient < 0.8)
    assert.ok(info.lighting.fixtures.length >= 2)
    assert.ok(ug.levelData.length === 2)
  }
  assert.ok(ug.entranceLaneIds[0].includes('access-ramp'))
  assert.ok(ug.exitLaneIds[0].includes('access-ramp'))
  assert.notEqual(ug.entranceLaneIds[0], ug.exitLaneIds[0])
  assert.equal(GARAGE_DEFAULTS.levels.includes(0), true)
  // Alle Rampenpunkte (auch Kopien) liegen innerhalb der Bodenplatten-Bounds.
  const slabBounds = g.structures.find(s => s.kind === 'parkingLevel').bounds
  for (const ramp of g.ramps) {
    for (const laneId of [ramp.upLaneId, ramp.downLaneId]) {
      for (const pt of net.getLane(laneId).polyline) {
        assert.ok(pt.x >= slabBounds.minX - 0.01 && pt.x <= slabBounds.maxX + 0.01, 'Rampe x in Slab: ' + laneId)
        assert.ok(pt.z >= slabBounds.minZ - 0.01 && pt.z <= slabBounds.maxZ + 0.01, 'Rampe z in Slab: ' + laneId)
      }
    }
  }
  // Ungueltige Ebenenmenge ohne Erdgeschoss/Untergeschoss bricht vor dem Bau ab.
  const badNet = new RoadNetworkManager()
  assert.throws(() => generateParkingGarage(badNet, { id: 'bad', levels: [1, 2] }), /Untergeschosse/)
  assert.equal(badNet.getAllNodes().length, 0)
  assert.equal(badNet.getAllRoads().length, 0)

  // Navigation in alle Ebenen und wieder heraus.
  const sim = new TrafficSimulation(net, { initialVehicles: 0, signals: false })
  for (const layer of g.levels) {
    const spot = g.spots.find(s => s.layer === layer)
    assert.ok(sim.router.findRoute(g.entranceLaneIds[0], spot.laneId), 'Zufahrt zu Ebene ' + layer)
    assert.ok(sim.router.findRoute(spot.laneId, g.exitLaneIds[0]), 'Ausfahrt von Ebene ' + layer)
  }
})

test('Ebenenzuordnung: Strassen, Spuren, Kreuzungen, Gebaeude, Parkplaetze, Rampen, Kollisionsbereiche', () => {
  assert.equal(validateNetwork(city.network).valid, true)
  const net = city.network
  for (const road of net.getAllRoads()) {
    assert.ok(Number.isInteger(road.layer), 'Strasse ' + road.id + ' hat Ebenenzuordnung')
    for (const lane of net.getAllLanes().filter(l => l.roadId === road.id)) {
      assert.ok(Number.isInteger(lane.layer))
      assert.equal(lane.layer, road.layer, 'Spur ' + lane.id + ' passt zur Strasse')
    }
  }
  for (const lane of net.getAllLanes()) assert.ok(Number.isInteger(lane.layer))
  for (const ix of net.getAllIntersections()) assert.ok(Number.isInteger(ix.layer))
  for (const b of city.buildings) assert.ok(Number.isInteger(b.layer), 'Gebaeude ' + b.id)
  for (const spot of city.parkingSpots) assert.ok(Number.isInteger(spot.layer))
  for (const g of city.parkingGarages) {
    for (const ramp of g.ramps) {
      const lane = net.getLane(ramp.upLaneId)
      assert.ok(Number.isInteger(lane.layer))
      assert.ok(Number.isFinite(lane.startY) && Number.isFinite(lane.endY))
      const down = net.getLane(ramp.downLaneId)
      assert.ok(Number.isInteger(down.layer))
    }
    for (const area of g.collisionAreas) {
      assert.ok(Number.isInteger(area.layer) || Number.isInteger(area.fromLayer), 'Kollisionsbereich ' + area.id)
      assert.ok(Number.isFinite(area.minY))
      assert.ok(Number.isFinite(area.maxY))
    }
    for (const structure of g.structures) assert.ok(Number.isInteger(structure.layer))
  }
  assert.equal(city.parkingGarages.length, 2)
  assert.equal(city.parkingSpots.length, 46)
  assert.equal(city.features.parkingGarages, 2)
  assert.equal(city.features.parkingSpots, 46)
  assert.equal(city.features.totalLayerConnections, 8)
  assert.ok(city.parkingRamps.length >= 3)
  assert.ok(city.parkingCollisionAreas.length >= 20)
})

test('Zielkatalog: Parkhaus, Tiefgarage und Ebenenziele sind erreichbar', () => {
  assert.equal(LAYER_VIEW_MODE.AUTO, 'auto')
  const sim = new TrafficSimulation(city, { initialVehicles: 0, signals: false })
  const catalog = sim.catalog
  assert.ok(catalog instanceof DestinationCatalog)
  const stats = catalog.getStats()
  assert.equal(stats.parkingSpots, 46)
  assert.equal(stats.parkingGarages, 2)
  // Ein Parkhaus-Gebaeudeziel plus 36 Parkhausplaetze; weitere optionale
  // Parkhaus-Gebaeude haengen von der Viertelverteilung ab (organische Stadt).
  assert.ok(stats.garageTargets >= 37)
  assert.ok(stats.undergroundTargets >= 11)
  const garageDest = catalog.pick(createRng(4), { types: ['parking'], kind: 'parkingGarage', layer: 1 })
  assert.ok(garageDest)
  assert.equal(garageDest.kind, 'parkingGarage')
  assert.equal(garageDest.layer, 1)
  assert.ok(garageDest.parkingSpotId)
  assert.equal(garageDest.park, true)
  const ugDest = catalog.pick(createRng(5), { types: ['parking'], kind: 'undergroundGarage' })
  assert.ok(ugDest)
  assert.equal(ugDest.kind, 'undergroundGarage')
  assert.equal(ugDest.layer, -1)
  for (const layer of [-1, 0, 1]) {
    const spot = layerSpot(garage, layer, 1)
    const route = sim.router.findRoute(garage.entranceLaneIds[0], spot.laneId)
    assert.ok(route, 'Route zu Parkplatz auf Ebene ' + layer)
    assert.ok(route.laneIds.some(id => sim.graph.getLane(id).layer === layer))
  }
  const outRoute = sim.router.findRoute(layerSpot(garage, 1, 2).laneId, 'r-acc-0:r0')
  assert.ok(outRoute, 'Ausfahrt aus dem OG zurueck ins Strassennetz')
  assert.ok(outRoute.laneIds.some(id => id.startsWith('pk-parking-garage-1-exit')))
  assert.ok(outRoute.laneIds.includes('pk-parking-garage-1-connector:r0'))
})

test('Testfahrt 1: EG nach UG (kontinuierliche Hoehe, Parken im Untergeschoss)', () => {
  const spot = layerSpot(garage, -1, 1)
  const res = runTrip(city, garage.entranceLaneIds[0], { parkingSpotId: spot.id })
  assert.equal(res.arrived, true)
  assert.equal(res.parked, true)
  assert.equal(res.parkedSpotId, spot.id)
  assert.equal(res.parkLayer, -1)
  assert.equal(res.layersVisited[0], 0)
  assert.ok(res.layersVisited.includes(-1))
  assert.ok(res.layerChanges >= 1)
  assert.ok(res.events.some(e => e.type === 'layerTransition'))
  assert.ok(Math.abs(res.parkY - layerElevation(-1)) < 0.6, 'Fahrzeug steht auf UG-Hoehe: ' + res.parkY)
  assert.ok(res.maxDy < 0.25, 'keine abrupte Hoehenaenderung: ' + res.maxDy)
  assert.equal(res.sim.stats.collisionWarnings, 0)
  const r = res.sim.router.findRoute(garage.entranceLaneIds[0], spot.laneId)
  const rampLane = r.laneIds.find(id => city.network.getLane(id).type === 'ramp')
  assert.ok(rampLane, 'Route enthaelt eine Rampe')
  const info = res.sim.graph.getLaneInfo(rampLane)
  const y0 = info.startY
  const yMid = info.startY + (info.endY - info.startY) * 0.5
  const y1 = info.endY
  assert.ok(yMid > Math.min(y0, y1) && yMid < Math.max(y0, y1), 'Rampe hat lineares Gefaelle')
  assert.ok(Math.abs((y1 - y0) / info.length) <= RAMP_LIMITS.hardMaxSlope)
})

test('Testfahrt 2: EG nach OG', () => {
  const spot = layerSpot(garage, 1, 1)
  const res = runTrip(city, garage.entranceLaneIds[0], { parkingSpotId: spot.id })
  assert.equal(res.arrived, true)
  assert.equal(res.parked, true)
  assert.equal(res.parkedSpotId, spot.id)
  assert.equal(res.parkLayer, 1)
  assert.ok(res.layersVisited.includes(1))
  assert.ok(res.layerChanges >= 1)
  assert.ok(Math.abs(res.parkY - layerElevation(1)) < 0.6)
  assert.ok(res.maxDy < 0.25, 'Hoehenverlauf stetig: ' + res.maxDy)
  assert.equal(res.sim.stats.collisionWarnings, 0)
  assert.equal(res.sim.stats.safetyClamps, 0)
})

test('Testfahrt 3: UG nach OG (zwei Ebenenwechsel ueber Rampen)', () => {
  const spot = layerSpot(garage, 1, 2)
  const res = runTrip(city, 'pk-parking-garage-1-L-1-e0:f0', { parkingSpotId: spot.id })
  assert.equal(res.arrived, true)
  assert.equal(res.parked, true)
  assert.equal(res.parkLayer, 1)
  assert.equal(res.layersVisited[0], -1)
  assert.ok(res.layerChanges >= 2, 'UG -> EG -> OG: ' + res.layerChanges)
  assert.ok(res.layersVisited.includes(0))
  assert.ok(res.layersVisited.includes(1))
  assert.ok(Math.abs(res.parkY - layerElevation(1)) < 0.6)
  assert.ok(res.maxDy < 0.25)
  assert.equal(res.sim.stats.collisionWarnings, 0)
  assert.equal(res.sim.stats.safetyClamps, 0)
})

test('Testfahrt 4: OG nach EG', () => {
  const spot = layerSpot(garage, 0, 2)
  const res = runTrip(city, 'pk-parking-garage-1-L1-e0:f0', { parkingSpotId: spot.id })
  assert.equal(res.arrived, true)
  assert.equal(res.parked, true)
  assert.equal(res.parkLayer, 0)
  assert.equal(res.layersVisited[0], 1)
  assert.ok(res.layersVisited.includes(0))
  assert.ok(res.layerChanges >= 1)
  assert.ok(Math.abs(res.parkY - layerElevation(0)) < 0.6)
  assert.ok(res.maxDy < 0.25)
  assert.equal(res.sim.stats.collisionWarnings, 0)
})

test('Testfahrt 5: Fahrt in die Tiefgarage (eigene Zufahrt, Beleuchtung)', () => {
  assert.ok(underground, 'Tiefgarage vorhanden')
  assert.equal(underground.kind, 'undergroundGarage')
  assert.notEqual(underground.connector.roadId, garage.connector.roadId)
  assert.notEqual(underground.entranceLaneIds[0], garage.entranceLaneIds[0])
  const spot = layerSpot(underground, -1, 4)
  const res = runTrip(city, 'r-acc-1:f0', { parkingSpotId: spot.id }, { maxSteps: 5000 })
  assert.equal(res.arrived, true)
  assert.equal(res.parked, true)
  assert.equal(res.parkedSpotId, spot.id)
  assert.equal(res.parkLayer, -1)
  const route = res.plannedRoute
  assert.ok(route.some(id => id.includes('pk-underground-garage-1-access-ramp-entry0')))
  assert.ok(route.some(id => id.startsWith('pk-underground-garage-1-L-1-e')))
  assert.ok(res.layersVisited.includes(-1))
  assert.ok(Math.abs(res.parkY - layerElevation(-1)) < 0.6)
  assert.ok(res.maxDy < 0.25)
  assert.equal(res.sim.stats.collisionWarnings, 0)
  assert.equal(res.sim.stats.safetyClamps, 0)
  assert.ok(underground.ramps[0].slope > 0 && underground.ramps[0].slope <= RAMP_LIMITS.maxSlope)
  const light = layerSceneLighting(-1, city.parkingGarages)
  assert.equal(light.underground, true)
  assert.ok(light.ambient < 0.8)
  assert.ok(light.fixtures.length >= 8, 'Leuchtkoerper in Untergeschossen')
})

test('Testfahrt 6: Fahrt aus der Tiefgarage', () => {
  const start = layerSpot(underground, -1, 4).laneId
  const res = runTrip(city, start, 'r-acc-1:r0', { maxSteps: 3000 })
  assert.equal(res.arrived, true)
  const route = res.plannedRoute
  assert.ok(route.includes('pk-underground-garage-1-access-ramp-exit0:f0'))
  assert.ok(route.includes('pk-underground-garage-1-connector:r0'))
  assert.equal(route[route.length - 1], 'r-acc-1:r0')
  assert.ok(res.layersVisited.includes(-1))
  assert.ok(res.layersVisited.includes(0))
  assert.ok(res.layerChanges >= 1)
  assert.ok(res.finalY !== null && Math.abs(res.finalY) < 0.6, 'Fahrzeug ist auf Strassenniveau: ' + res.finalY)
  assert.ok(res.maxDy < 0.25)
  assert.equal(res.sim.stats.collisionWarnings, 0)
  assert.equal(res.sim.stats.safetyClamps, 0)
})

test('Testfahrt 7: Parken auf unterschiedlichen Ebenen mit ParkingManager', () => {
  const sim = new TrafficSimulation(city, { initialVehicles: 0, signals: false, parkingDuration: 3 })
  const targets = [
    { start: layerSpot(garage, -1, 3).laneId, spot: layerSpot(garage, -1, 3) },
    { start: layerSpot(garage, 0, 3).laneId, spot: layerSpot(garage, 0, 3) },
    { start: layerSpot(garage, 1, 3).laneId, spot: layerSpot(garage, 1, 3) },
    { start: 'r-acc-1:f0', spot: layerSpot(underground, -1, 4) },
  ]
  const agents = targets.map(t => sim.spawnVehicle({ laneId: t.start, s: 2, speed: 4, destination: { parkingSpotId: t.spot.id } }))
  assert.ok(agents.every(Boolean))
  // Reservierungen sind sofort exklusiv und je Fahrzeug eindeutig.
  const reservedIds = targets.map(t => t.spot.id)
  assert.equal(new Set(reservedIds).size, 4)
  for (const t of targets) {
    const spot = sim.parkingManager.getSpot(t.spot.id)
    assert.equal(spot.status, 'reserved')
    assert.ok(spot.reservedBy)
  }
  assert.equal(sim.parkingManager.getStats().reserved, 4)
  // Zweiter Versuch auf bereits reservierten Platz wird abgelehnt.
  const rejected = sim.spawnVehicle({ laneId: targets[0].start, s: 9, speed: 3, destination: { parkingSpotId: targets[0].spot.id } })
  assert.equal(rejected, null, 'Doppelreservierung ueber die Simulation verhindert')
  assert.ok(sim.stats.parkingRejected >= 1)
  assert.equal(sim.parkingManager.getSpot(targets[0].spot.id).reservedBy, agents[0].id)
  let maxOccupied = 0
  let maxReserved = 0
  const startedSpots = new Set()
  const completedSpots = new Set()
  const seenParkedLayers = new Map()
  for (let i = 0; i < 4000; i++) {
    const seqBefore = sim.eventSeq
    sim.step()
    const stats = sim.parkingManager.getStats()
    maxOccupied = Math.max(maxOccupied, stats.occupied)
    maxReserved = Math.max(maxReserved, stats.reserved + stats.occupied + (stats.reserved > 0 ? 0 : 0))
    for (const e of sim.events.filter(ev => ev.seq > seqBefore)) {
      if (e.type === 'parkingStarted') {
        startedSpots.add(e.spotId)
        const live = sim.parkingManager.getSpot(e.spotId)
        if (live && live.status === 'occupied') seenParkedLayers.set(e.spotId, live.layer)
      }
      if (e.type === 'parkingCompleted') completedSpots.add(e.spotId)
    }
    if (startedSpots.size === 4 && completedSpots.size === 4) break
  }
  assert.ok(startedSpots.size === 4, 'Alle vier Parkvorgaenge gestartet: ' + startedSpots.size)
  assert.ok(completedSpots.size === 4, 'Alle vier Parkvorgaenge abgeschlossen: ' + completedSpots.size)
  assert.deepEqual([...startedSpots].sort(), [...reservedIds].sort())
  assert.ok(maxOccupied >= 1, 'Belegungsstatus wird gesetzt')
  for (const t of targets) {
    assert.equal(seenParkedLayers.get(t.spot.id), t.spot.layer, 'Parkplatz auf richtiger Ebene belegt')
    // Manager hat den Platz nach Abschluss wieder freigegeben.
    assert.equal(sim.parkingManager.getSpot(t.spot.id).status, 'free')
  }
  assert.ok(sim.stats.parkingManeuvers >= 4)
  assert.ok(sim.stats.parkingReservations >= 4)
  assert.ok(sim.stats.parkingReleased >= 4)
  assert.equal(sim.stats.collisionWarnings, 0)
  assert.equal(sim.stats.deadlocksDetected, sim.stats.deadlocksResolved)
})

test('Testfahrt 8: Gleichzeitige Rampennutzung durch mehrere Fahrzeuge', () => {
  const sim = new TrafficSimulation(city, { initialVehicles: 0, signals: false, parkingDuration: 1.5 })
  const upper = garage.spots.filter(s => s.layer === 1)
  const v1 = sim.spawnVehicle({ laneId: 'pk-parking-garage-1-connector:f0', s: 2, speed: 4, destination: { parkingSpotId: upper[4].id } })
  const v2 = sim.spawnVehicle({ laneId: garage.entranceLaneIds[0], s: 2, speed: 4, destination: { parkingSpotId: upper[5].id } })
  const v3 = sim.spawnVehicle({ laneId: garage.entranceLaneIds[0], s: 11, speed: 4, destination: { parkingSpotId: upper[6].id } })
  assert.ok(v1 && v2 && v3)
  const rampLaneId = garage.ramps.find(r => r.fromLayer === 0 && r.toLayer === 1).upLaneId
  let maxOnRamp = 0
  let maxBlockedTime = 0
  const blockTimers = new Map()
  const transitionVehicles = new Set()
  const parkedVehicles = new Set()
  const ids = [v1.id, v2.id, v3.id]
  for (let i = 0; i < 5000; i++) {
    const seqBefore = sim.eventSeq
    sim.step()
    const onRamp = sim.agents.filter(a => ids.includes(a.id) && a.laneId === rampLaneId && !a._recycleNow)
    maxOnRamp = Math.max(maxOnRamp, onRamp.length)
    for (const e of sim.events.filter(ev => ev.seq > seqBefore)) {
      if (e.type === 'layerTransition' && ids.includes(e.vehicleId) && e.toLayer === 1) transitionVehicles.add(e.vehicleId)
      if (e.type === 'parkingStarted' && ids.includes(e.vehicleId)) parkedVehicles.add(e.vehicleId)
    }
    for (const id of ids) {
      const ag = sim.agents.find(a => a.id === id)
      if (!ag) continue
      const blocked = ag.stopReason === 'rampBlocked' && ag.state === 'yielding'
      const t = (blockTimers.get(id) || 0) + sim.dt
      blockTimers.set(id, blocked ? t : 0)
      if (blocked) maxBlockedTime = Math.max(maxBlockedTime, t)
    }
    if (transitionVehicles.size === 3 && parkedVehicles.size === 3) break
  }
  assert.ok(maxOnRamp >= 2, 'Mehrere Fahrzeuge gleichzeitig auf derselben Rampe: ' + maxOnRamp)
  assert.equal(transitionVehicles.size, 3, 'Alle Fahrzeuge wechseln auf das OG')
  assert.equal(parkedVehicles.size, 3, 'Alle Fahrzeuge parken im OG')
  assert.ok(maxBlockedTime < 15, 'Rampeneinfahrt blockiert nicht dauerhaft: ' + maxBlockedTime.toFixed(2))
  assert.equal(sim.stats.collisionWarnings, 0)
  assert.equal(sim.stats.safetyClamps, 0)
  assert.equal(sim.stats.deadlocksDetected, sim.stats.deadlocksResolved)
})

test('Testfahrt 9: Gegenverkehr auf engen Rampen (getrennte Auf-/Abspuren)', () => {
  const sim = new TrafficSimulation(city, { initialVehicles: 0, signals: false, parkingDuration: 1.5 })
  const ramp = garage.ramps.find(r => r.fromLayer === 0 && r.toLayer === 1)
  const upId = ramp.upLaneId
  const downId = ramp.downLaneId
  assert.notEqual(upId, downId)
  const upInfo = sim.graph.getLaneInfo(upId)
  const downInfo = sim.graph.getLaneInfo(downId)
  assert.ok(upInfo.startY < upInfo.endY, 'Auffahrt steigt')
  assert.ok(downInfo.startY > downInfo.endY, 'Abfahrt faellt')
  // Die beiden Rampenspuren sind raeumlich getrennt (versetzte Boegen).
  const upLane = city.network.getLane(upId)
  const downLane = city.network.getLane(downId)
  const upPoly = upLane.polyline || [upLane.start, upLane.end]
  const downPoly = downLane.polyline || [downLane.start, downLane.end]
  const upMid = upPoly[Math.floor(upPoly.length / 2)]
  const downMid = downPoly[Math.floor(downPoly.length / 2)]
  assert.ok(Math.hypot(upMid.x - downMid.x, upMid.z - downMid.z) > 2.4, 'Auf- und Abspur sind räumlich getrennt')
  assert.ok(Math.abs(upInfo.startY - layerElevation(0)) < 0.01)
  assert.ok(Math.abs(upInfo.endY - layerElevation(1)) < 0.01)
  assert.ok(Math.abs(downInfo.startY - layerElevation(1)) < 0.01)
  assert.ok(Math.abs(downInfo.endY - layerElevation(0)) < 0.01)
  const up = sim.spawnVehicle({ laneId: 'pk-parking-garage-1-L0-e0:f0', s: 3, speed: 5, destination: { parkingSpotId: layerSpot(garage, 1, 7).id } })
  const down = sim.spawnVehicle({ laneId: 'pk-parking-garage-1-L1-e0:f0', s: 3, speed: 5, destination: { parkingSpotId: layerSpot(garage, 0, 7).id } })
  assert.ok(up && down)
  assert.ok(up.route.laneIds.includes(upId))
  assert.ok(down.route.laneIds.includes(downId))
  let overlappingRampTime = 0
  let minPlanarDistance = Infinity
  let minSideDistance = Infinity
  let crossCollisions = 0
  let min3DDistance = Infinity
  let maxDy = 0
  const prevY = new Map([[up.id, up.position.y], [down.id, down.position.y]])
  const transitions = new Set()
  const parked = new Set()
  for (let i = 0; i < 4000; i++) {
    const seqBefore = sim.eventSeq
    sim.step()
    const aUp = sim.agents.find(a => a.id === up.id)
    const aDown = sim.agents.find(a => a.id === down.id)
    for (const a of [aUp, aDown]) {
      if (!a || a.destination?.parkingSpotId === undefined) continue
      const py = prevY.get(a.id)
      if (Number.isFinite(a.position.y) && Number.isFinite(py)) maxDy = Math.max(maxDy, Math.abs(a.position.y - py))
      if (Number.isFinite(a.position.y)) prevY.set(a.id, a.position.y)
    }
    const upOn = aUp && aUp.laneId === upId && !aUp._recycleNow
    const downOn = aDown && aDown.laneId === downId && !aDown._recycleNow
    if (upOn && downOn) {
      overlappingRampTime += sim.dt
      const planar = Math.hypot(aUp.position.x - aDown.position.x, aUp.position.z - aDown.position.z)
      const spatial = Math.hypot(planar, (aUp.position.y || 0) - (aDown.position.y || 0))
      minPlanarDistance = Math.min(minPlanarDistance, planar)
      min3DDistance = Math.min(min3DDistance, spatial)
      const dy = Math.abs((aUp.position.y || 0) - (aDown.position.y || 0))
      if (dy < 2.0) minSideDistance = Math.min(minSideDistance, planar)
      const hit = overlap3D(
        { x: aUp.position.x, y: aUp.position.y || 0, z: aUp.position.z, width: 1.9, length: 4.6, height: 1.5, radius: 1.05 },
        { x: aDown.position.x, y: aDown.position.y || 0, z: aDown.position.z, width: 1.9, length: 4.6, height: 1.5, radius: 1.05 },
      )
      if (hit.collide) crossCollisions++
    }
    for (const e of sim.events.filter(ev => ev.seq > seqBefore)) {
      if (e.type === 'layerTransition' && (e.vehicleId === up.id || e.vehicleId === down.id)) transitions.add(e.vehicleId + ':' + e.fromLayer + '>' + e.toLayer)
      if (e.type === 'parkingStarted' && (e.vehicleId === up.id || e.vehicleId === down.id)) parked.add(e.vehicleId)
    }
    if (transitions.size >= 2 && parked.size === 2) break
  }
  assert.ok(overlappingRampTime > 1.0, 'Gegenverkehr begegnet sich gleichzeitig auf den Rampen: ' + overlappingRampTime.toFixed(2))
  assert.equal(crossCollisions, 0, 'Keine 3D-Ueberlappung von Auf- und Abfahrt')
  assert.ok(minSideDistance > 2.4, 'Seitlicher Abstand bei gleicher Hoehe: ' + (minSideDistance === Infinity ? 'n/a' : minSideDistance.toFixed(2)))
  assert.ok(minPlanarDistance >= 0, 'Planarer Abstand gemessen')
  assert.ok(min3DDistance > 1.0, '3D-Abstand ausreichend: ' + min3DDistance.toFixed(2))
  assert.ok(transitions.has(up.id + ':0>1'), 'Auffahrt 0->1')
  assert.ok(transitions.has(down.id + ':1>0'), 'Abfahrt 1->0')
  assert.equal(parked.size, 2)
  assert.ok(maxDy < 0.25, 'Beide Rampen durchgehend stetig: ' + maxDy)
  assert.equal(sim.stats.collisionWarnings, 0)
  assert.equal(sim.stats.safetyClamps, 0)
  assert.equal(sim.stats.deadlocksDetected, sim.stats.deadlocksResolved)
})

test('Testfahrt 10: Kamerawechsel und Ebenendarstellung waehrend des Ebenenwechsels', () => {
  // Sichtbarkeitsregeln: obere Ebenen aus, aktuelle voll, untere gedimmt.
  assert.equal(layerRelation(1, 0), 'above')
  assert.equal(layerRelation(-1, 0), 'below')
  assert.equal(layerRelation(0, 0), 'current')
  const upper = layerVisualPolicy(1, 0)
  assert.equal(upper.visible, false)
  assert.equal(upper.opacity, 0)
  const current = layerVisualPolicy(0, 0)
  assert.equal(current.visible, true)
  assert.equal(current.opacity, 1)
  const lower = layerVisualPolicy(-1, 0)
  assert.equal(lower.visible, true)
  assert.ok(lower.opacity > 0 && lower.opacity < 1)
  assert.equal(lower.dimmed, true)
  const sceneUg = layerSceneState(-1, [-1, 0, 1])
  assert.equal(sceneUg.find(l => l.layer === 0).visible, false)
  assert.equal(sceneUg.find(l => l.layer === 1).visible, false)
  assert.equal(sceneUg.find(l => l.layer === -1).current, true)
  const sceneOg = layerSceneState(1, [-1, 0, 1])
  assert.equal(sceneOg.find(l => l.layer === -1).visible, true)
  assert.equal(sceneOg.find(l => l.layer === -1).dimmed, true)
  assert.equal(sceneOg.find(l => l.layer === 2), undefined)
  assert.equal(layerLabel(-1), 'UG')
  assert.equal(layerLabel(0), 'EG')
  assert.equal(layerLabel(1), '1. OG')
  assert.equal(resolveActiveLayer({ mode: LAYER_VIEW_MODE.AUTO, focusLayer: -1, manualLayer: 0 }), -1)
  assert.equal(resolveActiveLayer({ mode: LAYER_VIEW_MODE.MANUAL, focusLayer: -1, manualLayer: 1 }), 1)
  // Beleuchtung: UG dunkler mit Leuchtkoerpern, OG Tageslicht.
  const lightUg = layerSceneLighting(-1, city.parkingGarages)
  const lightEg = layerSceneLighting(0, city.parkingGarages)
  const lightOg = layerSceneLighting(1, city.parkingGarages)
  assert.equal(lightUg.underground, true)
  assert.equal(lightUg.cutaway, true)
  assert.ok(lightUg.hemisphereIntensity < lightEg.hemisphereIntensity)
  assert.ok(lightUg.fixtures.length > 0)
  assert.equal(lightEg.underground, false)
  assert.equal(lightOg.underground, false)
  assert.equal(lightUg.clearColor !== lightEg.clearColor, true)
  // Manuelle Ebenenwahl fokussiert das Parkhaus-Schwerpunktziel.
  const manualTarget = cameraTargetForLayer({ activeLayer: 0, layerMode: LAYER_VIEW_MODE.MANUAL, garages: city.parkingGarages, mapSize: city.params.mapSize, center: city.layout.center })
  assert.equal(manualTarget.layer, 0)
  assert.ok(Math.abs(manualTarget.x - garage.center.x) < 1e-6)
  assert.ok(Math.abs(manualTarget.z - garage.center.z) < 1e-6)
  assert.equal(manualTarget.cutaway, false)
  const manualUg = cameraTargetForLayer({ activeLayer: -1, layerMode: LAYER_VIEW_MODE.MANUAL, garages: city.parkingGarages, mapSize: city.params.mapSize, center: city.layout.center })
  assert.equal(manualUg.cutaway, true)
  assert.ok(manualUg.distance < manualTarget.distance || manualUg.distance <= 230)

  // Echte Fahrt EG -> OG: Fokusfahrzeug wechselt die Ebene, Kamera folgt
  // weich (kein Sprung), zaehlt den Ebenenwechsel und zeigt das OG.
  const sim = new TrafficSimulation(city, { initialVehicles: 0, signals: false, parkingDuration: 1.5 })
  const spot = layerSpot(garage, 1, 8)
  const agent = sim.spawnVehicle({ laneId: garage.entranceLaneIds[0], s: 2, speed: 4, destination: { parkingSpotId: spot.id } })
  let cam = createCameraViewState({
    activeLayer: 0,
    target: { x: agent.position.x, y: (agent.position.y || 0) + 1.4, z: agent.position.z },
    distance: 115,
    polar: 0.86,
  })
  let prevCamY = cam.target.y
  let maxCamStep = 0
  let switches = 0
  let sawOgState = false
  let sawCutaway = false
  let lastLayer = cam.layer
  let parked = false
  for (let i = 0; i < 4000; i++) {
    const seqBefore = sim.eventSeq
    sim.step()
    const ag = sim.agents.find(a => a.id === agent.id)
    if (!ag || ag.destination?.parkingSpotId !== spot.id) {
      // Nach dem Parkvorgang wird das Fahrzeug ersetzt; Test ist abgeschlossen.
      if (parked) break
    }
    const focusLayer = ag && ag.destination?.parkingSpotId === spot.id ? (ag.layer ?? 0) : lastLayer
    const activeLayer = resolveActiveLayer({ mode: LAYER_VIEW_MODE.AUTO, focusLayer, availableLayers: [-1, 0, 1] })
    const focusPosition = ag ? { x: ag.position.x, y: ag.position.y ?? layerElevation(focusLayer), z: ag.position.z, layer: focusLayer } : null
    const desired = cameraTargetForLayer({ activeLayer, focusPosition, layerMode: LAYER_VIEW_MODE.AUTO, garages: city.parkingGarages, mapSize: city.params.mapSize, center: city.layout.center, followCamera: true })
    const next = stepCameraView(cam, desired, sim.dt, { time: sim.time })
    if (next.layerChanged) switches++
    maxCamStep = Math.max(maxCamStep, Math.abs(next.target.y - prevCamY))
    prevCamY = next.target.y
    cam = next
    if (cam.layer === 1) {
      sawOgState = true
      const lights = layerSceneLighting(1, city.parkingGarages)
      assert.equal(lights.underground, false)
      assert.equal(layerVisualPolicy(1, 1).visible, true)
      assert.equal(layerVisualPolicy(0, 1).dimmed, true)
    }
    if (cam.layer === -1) sawCutaway = layerSceneLighting(-1, city.parkingGarages).cutaway
    for (const e of sim.events.filter(ev => ev.seq > seqBefore)) {
      if (e.type === 'parkingStarted' && e.vehicleId === agent.id) parked = true
    }
    if (parked && cam.layer === 1) break
  }
  assert.equal(parked, true)
  assert.equal(switches, 1, 'Genau ein Kamera-Ebenenwechsel EG -> OG')
  assert.equal(cam.layer, 1)
  assert.equal(sawOgState, true)
  assert.equal(sawCutaway, false)
  assert.ok(maxCamStep < 1.2, 'Kamera bewegt sich weich statt zu springen: ' + maxCamStep.toFixed(3))
  assert.ok(Math.abs(cam.target.y - (layerElevation(1) + 1.4)) < 1.5, 'Kameraziel folgt der OG-Hoehe')

  // Abwaertsfahrt EG -> UG: Schnittansicht und Untergeschoss-Beleuchtung.
  const sim2 = new TrafficSimulation(city, { initialVehicles: 0, signals: false, parkingDuration: 1.5 })
  const spotUg = layerSpot(garage, -1, 8)
  const agUg = sim2.spawnVehicle({ laneId: garage.entranceLaneIds[0], s: 2, speed: 4, destination: { parkingSpotId: spotUg.id } })
  let camUg = createCameraViewState({ activeLayer: 0, target: { x: agUg.position.x, y: 1.4, z: agUg.position.z }, distance: 115, polar: 0.86 })
  let switchesUg = 0
  let sawUnderground = false
  let prevY = camUg.target.y
  let maxStep = 0
  let parkedUg = false
  for (let i = 0; i < 4000; i++) {
    const seqBefore = sim2.eventSeq
    sim2.step()
    const ag = sim2.agents.find(a => a.id === agUg.id)
    if (!ag || ag.destination?.parkingSpotId !== spotUg.id) { if (parkedUg) break }
    const focusLayer = ag && ag.destination?.parkingSpotId === spotUg.id ? (ag.layer ?? 0) : -1
    const activeLayer = resolveActiveLayer({ mode: LAYER_VIEW_MODE.AUTO, focusLayer, availableLayers: [-1, 0, 1] })
    const focusPosition = ag ? { x: ag.position.x, y: ag.position.y ?? layerElevation(focusLayer), z: ag.position.z, layer: focusLayer } : null
    const desired = cameraTargetForLayer({ activeLayer, focusPosition, layerMode: LAYER_VIEW_MODE.AUTO, garages: city.parkingGarages, mapSize: city.params.mapSize, center: city.layout.center, followCamera: true })
    const next = stepCameraView(camUg, desired, sim2.dt, { time: sim2.time })
    if (next.layerChanged) switchesUg++
    maxStep = Math.max(maxStep, Math.abs(next.target.y - prevY))
    prevY = next.target.y
    camUg = next
    if (camUg.layer === -1) {
      const light = layerSceneLighting(-1, city.parkingGarages)
      if (light.underground && light.cutaway && layerVisualPolicy(0, -1).visible === false && layerVisualPolicy(-1, -1).opacity === 1) sawUnderground = true
    }
    for (const e of sim2.events.filter(ev => ev.seq > seqBefore)) {
      if (e.type === 'parkingStarted' && e.vehicleId === agUg.id) parkedUg = true
    }
    if (parkedUg && camUg.layer === -1) break
  }
  assert.equal(parkedUg, true)
  assert.equal(switchesUg, 1, 'Kamerawechsel EG -> UG')
  assert.equal(camUg.layer, -1)
  assert.equal(sawUnderground, true, 'UG: obere Ebene ausgeblendet, Schnitt/Beleuchtung aktiv')
  assert.ok(maxStep < 1.2, 'Kamera faehrt weich ins UG: ' + maxStep.toFixed(3))
  assert.ok(camUg.cutaway === true)
  assert.ok(Math.abs(camUg.target.y - (layerElevation(-1) + 1.4)) < 1.5)
})

test('Kollisionen: ebenen- und 3D-bewusst, Rampen kontinuierlich', () => {
  const col = buildCollisionData(city.network)
  assert.deepEqual(col.getLayers(), [-1, 0, 1])
  assert.ok(col.areas.length >= 20, 'Parkhaus-Kollisionsbereiche einbezogen')
  assert.ok(col.getAreasOnLayer(-1).some(a => a.garageId === garage.id && a.kind === 'parkingLevel'))
  assert.ok(col.getAreasOnLayer(0).some(a => a.garageId === garage.id && a.floorY === 0))
  // Gleiche Grundflaeche, getrennte Hoehen: keine Kollision zwischen UG/EG/OG.
  const levelSep = overlap3D({ x: 10, z: 20, y: 0, layer: 0, width: 1.9, length: 4.6 }, { x: 10, z: 20, y: -4, layer: -1, width: 1.9, length: 4.6 })
  assert.equal(levelSep.collide, false)
  assert.equal(levelSep.reason, 'verticalSeparated')
  assert.equal(overlap3D({ x: 10, z: 20, y: 0, layer: 0 }, { x: 10, z: 20, y: 4.5, layer: 1 }).collide, false)
  assert.equal(overlap3D({ x: 10, z: 20, y: 0, layer: 0 }, { x: 10.5, z: 20.3, y: 0, layer: 0 }).collide, true)
  assert.equal(overlap3D({ x: 10, z: 20, y: 0, layer: 0 }, { x: 10.5, z: 20.3, y: 0.2, layer: 1 }).collide, true, 'gleiche Hoehe trotz Layerangabe kollidiert')
  // Rampenhoehen sind kontinuierlich und steigungsbegrenzt.
  const ramp = garage.ramps.find(r => r.fromLayer === 0 && r.toLayer === 1)
  const info = city.network.getLane(ramp.upLaneId)
  const ys = [0, 0.25, 0.5, 0.75, 1].map(t => col.getLaneElevationAt(ramp.upLaneId, info.length * t))
  assert.ok(Math.abs(ys[0] - layerElevation(0)) < 0.01)
  assert.ok(Math.abs(ys[4] - layerElevation(1)) < 0.01)
  for (let i = 1; i < ys.length; i++) assert.ok(ys[i] > ys[i - 1], 'Rampe steigt monoton')
  const slopes = ys.slice(1).map((y, i) => (y - ys[i]) / (info.length / 4))
  for (const s of slopes) assert.ok(Math.abs(s - ramp.slope) < 1e-6, 'konstante Steigung entlang der Rampe')
  // 3D-Abfrage: Rampe auf mittlerer Hoehe trifft nur die Rampenspur, nicht die Ebenen darueber/darunter.
  const mid = col.sampleLanePosition(ramp.upLaneId, info.length / 2)
  const hits = col.queryLanesAt3D(mid, null, { verticalTolerance: 0.8 })
  assert.ok(hits.some(l => l.laneId === ramp.upLaneId))
  assert.ok(hits.every(l => Math.abs(l.laneY - mid.y) <= 0.8 + 1e-9))
  assert.ok(!hits.some(l => l.laneId.includes('-e2:f0') && l.layer === 1 && Math.abs(l.laneY - mid.y) > 0.8))
  // UG-Rampe der Tiefgarage: y=-4 an Start, -2 in der Mitte, 0 am Ende.
  const ugRamp = underground.ramps[0]
  const ugInfo = city.network.getLane(ugRamp.upLaneId)
  assert.ok(Math.abs(col.getLaneElevationAt(ugRamp.upLaneId, 0) - layerElevation(-1)) < 0.01)
  assert.ok(Math.abs(col.getLaneElevationAt(ugRamp.upLaneId, ugInfo.length / 2) - (layerElevation(-1) + layerElevation(0)) / 2) < 0.01)
  assert.ok(Math.abs(col.getLaneElevationAt(ugRamp.upLaneId, ugInfo.length) - layerElevation(0)) < 0.01)
  // Kollisionsbereiche trennen Ebenen: UG-Flaeche blockiert EG nicht.
  const spotUg = layerSpot(underground, -1, 0)
  const groundArea = col.findAreaAt({ x: spotUg.x, z: spotUg.z, y: 0 }, 0)
  const ugArea = col.findAreaAt({ x: spotUg.x, z: spotUg.z, y: -4 }, -1)
  assert.ok(ugArea && ugArea.garageId === underground.id)
  if (groundArea) assert.notEqual(groundArea.garageId, underground.id)
  const ugLaneMid = col.sampleLanePosition(ugRamp.upLaneId, ugInfo.length / 2)
  assert.equal(col.queryLanesAt3D({ x: ugLaneMid.x, y: layerElevation(0), z: ugLaneMid.z }, null, { verticalTolerance: 0.5 }).some(l => l.laneId === ugRamp.upLaneId), false)
})

test('Tiefgarage ist getrennt vom Parkhaus und vollstaendig ans Strassennetz angebunden', () => {
  assert.notEqual(garage.id, underground.id)
  assert.notEqual(garage.connector.roadId, underground.connector.roadId)
  const garageRoads = new Set(garage.levelData.flatMap(d => Object.values(d.roadIds)))
  for (const data of underground.levelData) {
    for (const roadId of Object.values(data.roadIds)) assert.equal(garageRoads.has(roadId), false)
  }
  assert.equal(underground.connector.anchorForwardLaneIds.length >= 1, true)
  assert.equal(underground.connector.anchorReverseLaneIds.length >= 1, true)
  assert.ok(underground.levelData.every(d => d.lighting && d.lighting.fixtures.length >= 2))
  assert.ok(underground.structures.some(s => s.kind === 'parkingLevel' && s.layer === -1))
  assert.ok(underground.collisionAreas.length >= 5)
  const sim = new TrafficSimulation(city, { initialVehicles: 0, signals: false })
  const entryRoute = sim.router.findRoute('r-acc-1:f0', layerSpot(underground, -1, 0).laneId)
  const exitRoute = sim.router.findRoute(layerSpot(underground, -1, 0).laneId, 'r-acc-1:r0')
  assert.ok(entryRoute && exitRoute)
  assert.ok(entryRoute.laneIds.some(id => id.includes('pk-underground-garage-1')))
  assert.ok(exitRoute.laneIds.some(id => id.includes('pk-underground-garage-1')))
  // Fahrzeug auf Ebene -1 und Fahrzeug auf Ebene 0 am selben Grundriss sind 3D-getrennt.
  const sameSpot = overlap3D(
    { x: layerSpot(underground, -1, 0).x, z: layerSpot(underground, -1, 0).z, y: -4, layer: -1, width: 1.9, length: 4.6 },
    { x: layerSpot(underground, -1, 0).x, z: layerSpot(underground, -1, 0).z, y: 0, layer: 0, width: 1.9, length: 4.6 },
  )
  assert.equal(sameSpot.collide, false)
})

test('Parkplatz-Lebenszyklus: Umzielen waehrend des Parkens und Reisezaehlung', () => {
  const spot = layerSpot(garage, 0, 2)
  const otherSpot = layerSpot(garage, 1, 2)
  const sim = new TrafficSimulation(city, { initialVehicles: 0, signals: false, parkingDuration: 1.0 })
  const agent = sim.spawnVehicle({ laneId: garage.entranceLaneIds[0], s: 2, speed: 4, destination: { parkingSpotId: spot.id } })
  assert.ok(agent)
  let parkedAt = -1
  let completed = false
  for (let i = 0; i < 4000 && !completed; i++) {
    const seqBefore = sim.eventSeq
    sim.step()
    if (parkedAt < 0 && sim.parkingManager.getSpot(spot.id).status === 'occupied') parkedAt = i
    if (parkedAt >= 0 && sim.parkingManager.getSpot(spot.id).status === 'free') completed = true
    for (const e of sim.events.filter(ev => ev.seq > seqBefore)) {
      if (e.type === 'parkingCompleted' && e.vehicleId === agent.id) {
        assert.equal(e.spotId, spot.id)
        assert.equal(e.layer, 0)
      }
    }
  }
  assert.ok(parkedAt >= 0, 'Parkmanoever belegt den Platz')
  assert.equal(completed, true, 'Parkmanoever gibt den Platz wieder frei')
  assert.equal(sim.eventCounts.parkingStarted, 1)
  assert.equal(sim.eventCounts.parkingCompleted, 1)
  assert.equal(sim.eventCounts.destinationReached, 1)
  assert.equal(sim.stats.tripsCompleted, 1, 'Parkfahrt zaehlt genau einmal')
  assert.equal(sim.parkingManager.getStats().occupied, 0)
  assert.equal(sim.parkingManager.getStats().reserved, 0)
  assert.equal(sim.stats.collisionWarnings, 0)

  // Ein laufendes Parkmanoever darf nicht umgeleitet werden; der belegte
  // Platz bleibt bis zum Abschluss geschuetzt und geht nicht verloren.
  const sim2 = new TrafficSimulation(city, { initialVehicles: 0, signals: false, parkingDuration: 1.0 })
  const spot2 = layerSpot(garage, -1, 2)
  const agent2 = sim2.spawnVehicle({ laneId: garage.entranceLaneIds[0], s: 2, speed: 4, destination: { parkingSpotId: spot2.id } })
  let started = false
  for (let i = 0; i < 4000 && !started; i++) {
    sim2.step()
    if (agent2.state === 'parking') started = true
  }
  assert.equal(started, true)
  assert.equal(sim2.parkingManager.getSpot(spot2.id).status, 'occupied')
  const rejected = sim2.assignDestination(agent2, { parkingSpotId: otherSpot.id })
  assert.equal(rejected, false)
  assert.equal(sim2.events.some(e => e.type === 'destinationUnreachable' && e.vehicleId === agent2.id && e.reason === 'parkingInProgress'), true)
  assert.equal(sim2.parkingManager.getSpot(spot2.id).status, 'occupied')
  assert.equal(sim2.parkingManager.getSpot(otherSpot.id).status, 'free')
  assert.equal(sim2.parkingManager.getStats().reserved, 0)
  let released2 = false
  for (let i = 0; i < 400 && !released2; i++) {
    sim2.step()
    if (sim2.parkingManager.getSpot(spot2.id).status === 'free') released2 = true
  }
  assert.equal(released2, true)
  assert.equal(sim2.parkingManager.getSpot(otherSpot.id).status, 'free')
  assert.equal(sim2.eventCounts.parkingCompleted, 1)

  // Auch ein generisches Parkziel ohne konkreten Platz schliesst mit Event ab.
  const sim3 = new TrafficSimulation(city, { initialVehicles: 0, signals: false, parkingDuration: 1.0 })
  const laneId = 'pk-parking-garage-1-L0-e2:f0'
  const info = sim3.graph.getLaneInfo(laneId)
  const agent3 = sim3.spawnVehicle({ laneId, s: 3, speed: 2, destination: { laneId, s: Math.min(info.length - 1, 12), park: true, type: 'parking' } })
  assert.ok(agent3)
  for (let i = 0; i < 1000 && (sim3.eventCounts.parkingCompleted || 0) < 1; i++) sim3.step()
  assert.equal(sim3.eventCounts.parkingStarted, 1)
  assert.equal(sim3.eventCounts.parkingCompleted, 1)
  assert.equal(sim3.stats.tripsCompleted, 1)
  const done = sim3.events.find(e => e.type === 'parkingCompleted' && e.vehicleId === agent3.id)
  assert.ok(done && done.spotId === null)
})

test('Parkhaus verlassen: Fahrt OG -> EG -> Stadt', () => {
  const start = layerSpot(garage, 1, 0).laneId
  const res = runTrip(city, start, 'r-acc-0:r0', { s: 2, maxSteps: 5000 })
  assert.equal(res.arrived, true)
  const route = res.plannedRoute
  assert.ok(route.includes('pk-parking-garage-1-exit0:f0'), 'Route nutzt die Parkhaus-Ausfahrt')
  assert.ok(route.includes('pk-parking-garage-1-connector:r0'), 'Route nutzt den Connector')
  assert.equal(route[route.length - 1], 'r-acc-0:r0')
  assert.equal(res.layersVisited[0], 1)
  assert.ok(res.layersVisited.includes(0))
  assert.ok(res.layerChanges >= 1)
  assert.ok(res.finalY !== null && Math.abs(res.finalY) < 0.6, 'Fahrzeug ist auf Strassenniveau: ' + res.finalY)
  assert.ok(res.maxDy < 0.25, 'stetige Abfahrt: ' + res.maxDy)
  assert.equal(res.sim.stats.collisionWarnings, 0)
  assert.equal(res.sim.stats.safetyClamps, 0)
  assert.equal(res.sim.eventCounts.destinationReached, 1)
  assert.equal(res.sim.stats.tripsCompleted, 1)
})
