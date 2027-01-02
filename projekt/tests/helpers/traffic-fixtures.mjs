// Testnetze und Hilfsfunktionen fuer die Verkehrs-KI (Phase 4).
import { RoadNetworkManager } from '../../RuhrCity/src/map/road-network-manager.js'

// 3x3-Gitter mit Aussenstichstrassen (jeder Knoten hat 4 Arme, fourWay).
// Jede Strasse hat 4 Spuren (2 je Richtung), Laenge 140 m -> Spurwechsel und
// Ausweichrouten ueber mehrere Blocks sind moeglich.
export function buildLatticeNetwork(spacing = 140) {
  const net = new RoadNetworkManager()
  const addNode = p => net.addNode({ id: p.id, x: p.x, z: p.z, layer: 0 })
  const addRoad = (id, a, b, opts = {}) => net.addRoad({
    id,
    name: id,
    start: { x: a.x, z: a.z },
    end: { x: b.x, z: b.z },
    startNodeId: a.id,
    endNodeId: b.id,
    type: opts.type || 'main',
    laneCount: 4,
    layer: 0,
    oneWay: !!opts.oneWay,
    speedLimit: opts.speedLimit ?? 50,
  })
  const P = (i, j, dx = 0, dz = 0) => {
    const base = 'N' + i + j
    const suffix = dx > 0 ? 'E' : dx < 0 ? 'W' : dz > 0 ? 'S' : dz < 0 ? 'N' : ''
    return { id: base + (suffix ? '_' + suffix : ''), x: i * spacing + dx * (spacing / 2), z: j * spacing + dz * (spacing / 2) }
  }
  for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) addNode(P(i, j))
  for (let j = 0; j < 3; j++) for (let i = 0; i < 2; i++) addRoad('H' + i + j, P(i, j), P(i + 1, j))
  for (let i = 0; i < 3; i++) for (let j = 0; j < 2; j++) addRoad('V' + i + j, P(i, j), P(i, j + 1))
  for (let j = 0; j < 3; j++) {
    for (const s of [-1, 1]) {
      const a = P(s < 0 ? 0 : 2, j)
      const e = P(s < 0 ? 0 : 2, j, s, 0)
      addNode(e)
      addRoad((s < 0 ? 'SW' : 'SE') + j, a, e)
    }
  }
  for (let i = 0; i < 3; i++) {
    for (const s of [-1, 1]) {
      const a = P(i, s < 0 ? 0 : 2)
      const e = P(i, s < 0 ? 0 : 2, 0, s)
      addNode(e)
      addRoad((s < 0 ? 'NW' : 'SN') + i, a, e)
    }
  }
  for (let i = 0; i < 3; i++) {
    for (let j = 0; j < 3; j++) {
      const p = P(i, j)
      net.addIntersection(p.id, 'fourWay', { id: 'IX_' + p.id })
    }
  }
  return net
}

// Laesst die Simulation laufen und sammelt Zustaende sowie alle Events
// (auch ueber das Event-Log-Limit hinaus, da seq-basiert mitgelesen wird).
export function runSimulation(sim, seconds, onStep = null) {
  const steps = Math.max(1, Math.round(seconds / sim.dt))
  const seenStates = new Set()
  const events = []
  let lastSeq = 0
  for (let i = 0; i < steps; i++) {
    const before = sim.eventSeq
    sim.step()
    for (const agent of sim.agents) seenStates.add(agent.state)
    const fresh = []
    for (const ev of sim.events) {
      if (ev.seq > lastSeq && ev.seq > before) {
        fresh.push(ev)
        events.push(ev)
      }
    }
    for (const ev of fresh) if (ev.seq > lastSeq) lastSeq = ev.seq
    if (typeof onStep === 'function') onStep(sim, fresh)
  }
  return { seenStates, events, steps }
}

export function eventsOfType(events, type, vehicleId = null) {
  return events.filter(e => e.type === type && (!vehicleId || e.vehicleId === vehicleId))
}
