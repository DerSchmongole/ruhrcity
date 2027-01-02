// Kleine, isolierte Testnetze fuer die neuen Kartensysteme.
import { RoadNetworkManager } from '../../RuhrCity/src/map/road-network-manager.js'
import { classifyTurn } from '../../RuhrCity/src/map/network-types.js'

export function rotate(x, z, angle) {
  const c = Math.cos(angle)
  const s = Math.sin(angle)
  return { x: x * c - z * s, z: x * s + z * c }
}

// Vier Arme, die alle am Mittelknoten beginnen und zu Endknoten fuehren.
export function makeFourArmNetwork(options = {}) {
  const net = new RoadNetworkManager()
  const laneCount = options.laneCount ?? 4
  const armLength = options.armLength ?? 40
  const rotation = options.rotation ?? 0
  const cx = options.centerX ?? 0
  const cz = options.centerZ ?? 0
  const layer = options.layer ?? 0
  const center = net.addNode({ id: 'J', x: cx, z: cz, layer })
  const dirs = [
    { key: 'E', x: 1, z: 0 },
    { key: 'S', x: 0, z: 1 },
    { key: 'W', x: -1, z: 0 },
    { key: 'N', x: 0, z: -1 },
  ]
  const arms = []
  for (const d of dirs) {
    const dir = rotate(d.x, d.z, rotation)
    const end = net.addNode({ id: 'T_' + d.key, x: cx + dir.x * armLength, z: cz + dir.z * armLength, layer })
    const road = net.addRoad({
      id: 'R_' + d.key,
      name: 'Strasse ' + d.key,
      start: { x: cx, z: cz },
      end: { x: end.x, z: end.z },
      startNodeId: center.id,
      endNodeId: end.id,
      type: options.roadType ?? 'main',
      laneCount,
      layer,
      oneWay: false,
      width: options.width,
      speedLimit: options.speedLimit ?? 50,
    })
    arms.push({ key: d.key, dir, road, endNode: end })
  }
  return { net, center, arms }
}

export function lanePathInfo(net, lane) {
  return {
    predecessors: lane.predecessors.map(id => net.lanes.get(id)),
    successors: lane.successors.map(id => net.lanes.get(id)),
  }
}

export { classifyTurn }
