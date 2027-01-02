// Deadlock- und Schleifenerkennung fuer den Verkehr.
// Reine Funktionen ohne Zustand; die Simulation entscheidet ueber Massnahmen.

// Erkennt Zyklen im Warte-Graph (Fahrzeug A wartet auf B, B auf A ...).
// waitFor: Map/Objekt vehicleId -> Iterable von vehicleIds, auf die gewartet wird.
// Rueckgabe: Liste von Zyklen, jeder Zyklus als kanonische ID-Liste
// (Rotation beginnt bei der kleinsten ID), deterministisch sortiert.
export function detectWaitForCycles(waitFor) {
  const adjacency = new Map()
  const ids = new Set()
  const entries = waitFor instanceof Map ? [...waitFor.entries()] : Object.entries(waitFor || {})
  for (const [id, deps] of entries) {
    ids.add(id)
    if (deps == null) continue
    const list = []
    for (const d of deps) {
      if (d == null || d === id) continue
      ids.add(d)
      list.push(d)
    }
  }
  const sortedIds = [...ids].sort()
  for (const id of sortedIds) {
    const raw = waitFor instanceof Map ? waitFor.get(id) : (waitFor ? waitFor[id] : null)
    const deps = []
    if (raw) {
      for (const d of raw) if (d !== id && ids.has(d)) deps.push(d)
    }
    deps.sort()
    adjacency.set(id, deps)
  }

  const color = new Map()
  const stack = []
  const stackIndex = new Map()
  const cycles = []
  const seenKeys = new Set()

  const canonicalize = cycle => {
    if (!cycle.length) return cycle
    let minIdx = 0
    for (let i = 1; i < cycle.length; i++) {
      if (cycle[i] < cycle[minIdx]) minIdx = i
    }
    const rotated = cycle.slice(minIdx).concat(cycle.slice(0, minIdx))
    return rotated
  }

  for (const start of sortedIds) {
    if (color.get(start)) continue
    // Iterative DFS mit Zustand pro Rahmen (deterministisch).
    const frames = [{ id: start, next: 0 }]
    color.set(start, 1)
    stack.push(start)
    stackIndex.set(start, 0)
    while (frames.length) {
      const frame = frames[frames.length - 1]
      const deps = adjacency.get(frame.id) || []
      if (frame.next >= deps.length) {
        color.set(frame.id, 2)
        frames.pop()
        stack.pop()
        stackIndex.delete(frame.id)
        continue
      }
      const dep = deps[frame.next++]
      const c = color.get(dep) || 0
      if (c === 0) {
        color.set(dep, 1)
        stack.push(dep)
        stackIndex.set(dep, stack.length - 1)
        frames.push({ id: dep, next: 0 })
      } else if (c === 1) {
        const idx = stackIndex.get(dep)
        if (idx !== undefined) {
          const raw = stack.slice(idx)
          const cycle = canonicalize(raw)
          const key = [...cycle].sort().join('|')
          if (!seenKeys.has(key)) {
            seenKeys.add(key)
            cycles.push(cycle)
          }
        }
      }
    }
  }
  cycles.sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : a.join(',').localeCompare(b.join(','))))
  return cycles
}

// Prueft, ob eine Spur innerhalb des Zeitfensters bereits befahren wurde
// (wiederkehrende Routenschleife). visits: Liste { laneId, time } aelteste zuerst.
export function detectRouteLoop(visits, laneId, time, windowSec = 30) {
  if (!Array.isArray(visits) || visits.length < 2) return null
  let count = 0
  let firstTime = null
  let prevTime = null
  for (const visit of visits) {
    if (visit.laneId !== laneId) continue
    if (time - visit.time > windowSec) continue
    if (firstTime === null || visit.time < firstTime) firstTime = visit.time
    if (prevTime === null || visit.time > prevTime) prevTime = visit.time
    count++
  }
  if (count < 1) return null
  return {
    laneId,
    visits: count,
    firstTime,
    lastTime: prevTime,
    elapsed: time - firstTime,
  }
}

export function recentLaneSet(visits, time, windowSec = 30) {
  const set = new Set()
  if (!Array.isArray(visits)) return set
  for (const visit of visits) {
    if (time - visit.time <= windowSec) set.add(visit.laneId)
  }
  return set
}

// Deterministisches Opfer eines Warte-Zyklus: Fahrzeug mit groesster ID.
export function chooseCycleVictim(cycle) {
  if (!Array.isArray(cycle) || !cycle.length) return null
  let victim = cycle[0]
  for (const id of cycle) {
    if (compareIds(id, victim) > 0) victim = id
  }
  return victim
}

function numericSuffix(id) {
  const m = /(\d+)$/.exec(String(id))
  return m ? Number(m[1]) : null
}

export function compareIds(a, b) {
  const na = numericSuffix(a)
  const nb = numericSuffix(b)
  if (na !== null && nb !== null && na !== nb) return na - nb
  return a < b ? -1 : a > b ? 1 : 0
}

// Baut aus Agenten einen Warte-Graph (nur Fahrzeuge mit known waiters).
export function buildWaitForGraph(agents) {
  const map = new Map()
  for (const agent of agents) {
    const deps = Array.isArray(agent.waitingFor) ? agent.waitingFor.filter(Boolean) : []
    if (deps.length) map.set(agent.id, deps)
  }
  return map
}

// Klassifiziert eine Blockade anhand des Agentenzustands (fuer Events/Stats).
export function classifyBlockage(agent) {
  if (agent.entryPlan && agent.entryPlan.intersectionId) return 'intersection'
  if (agent.laneChange) return 'laneChange'
  if (agent.stopReason === 'downstreamBlocked') return 'downstreamBlocked'
  if (agent.stopReason === 'signal') return 'signal'
  if (agent.leadVehicleId) return 'leaderStopped'
  if (agent.stopReason === 'laneEnd') return 'laneEnd'
  return 'unknown'
}
