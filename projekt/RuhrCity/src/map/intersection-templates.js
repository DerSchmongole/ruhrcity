// Wiederverwendbare Kreuzungstemplates. Sie beschreiben nur Regeln und
// Abmessungen; die Spuren und Verbindungen erzeugt der IntersectionManager.
// Keine Template-Logik ist an eine konkrete Kreuzung oder an das Grid gebunden.
import { INTERSECTION_TYPES } from './network-types.js'

export const INTERSECTION_TEMPLATES = Object.freeze({
  [INTERSECTION_TYPES.T_JUNCTION]: Object.freeze({
    label: 'T-Kreuzung',
    radius: 7.5,
    stopOffset: 1.1,
    arms: [3, 3],
    minLanesIncoming: 0,
    minLanesOutgoing: 0,
    policy: 'standard',
  }),
  [INTERSECTION_TYPES.FOUR_WAY]: Object.freeze({
    label: '4-Wege-Kreuzung',
    radius: 8.5,
    stopOffset: 1.1,
    arms: [4, 4],
    minLanesIncoming: 0,
    minLanesOutgoing: 0,
    policy: 'standard',
  }),
  [INTERSECTION_TYPES.LARGE]: Object.freeze({
    label: 'Grosse mehrspurige Kreuzung',
    radius: 13.5,
    stopOffset: 1.3,
    arms: [4, 4],
    minLanesIncoming: 2,
    minLanesOutgoing: 2,
    policy: 'standard',
  }),
  [INTERSECTION_TYPES.MULTI_TURN]: Object.freeze({
    label: 'Mehrspurige Abbiegekreuzung',
    radius: 11.0,
    stopOffset: 1.2,
    arms: [4, 4],
    minLanesIncoming: 2,
    minLanesOutgoing: 2,
    policy: 'dualTurn',
  }),
  [INTERSECTION_TYPES.ROUNDABOUT]: Object.freeze({
    label: 'Kreisverkehr',
    radius: 13.0,
    stopOffset: 1.0,
    arms: [3, 6],
    minLanesIncoming: 0,
    minLanesOutgoing: 0,
    policy: 'roundabout',
    ringLaneWidth: 3.25,
    speedLimit: 30,
    portalAngle: 0.2,
  }),
  [INTERSECTION_TYPES.RAMP_JUNCTION]: Object.freeze({
    label: 'Rampenkreuzung',
    radius: 7.0,
    stopOffset: 1.0,
    arms: [2, 4],
    minLanesIncoming: 0,
    minLanesOutgoing: 0,
    policy: 'standard',
  }),
})

export function getTemplate(type) {
  return INTERSECTION_TEMPLATES[type] || null
}

// Verteilt die an diesem Arm geometrisch moeglichen Abbiegungen auf die
// eingehenden Spuren. laneIndex 0 ist die linkeste Spur in Fahrtrichtung.
// available enthaelt eine Teilmenge von ['left', 'straight', 'right'].
export function chooseManeuvers(laneIndex, laneCount, available, policy = 'standard') {
  const avail = new Set(available)
  if (laneCount < 1) return []
  if (!avail.size) return []
  if (laneCount === 1) return [...avail].sort(orderManeuver)

  const sets = Array.from({ length: laneCount }, () => new Set())
  const hasL = avail.has('left')
  const hasS = avail.has('straight')
  const hasR = avail.has('right')

  if (hasL) sets[0].add('left')
  if (hasR) sets[laneCount - 1].add('right')
  if (hasS) {
    if (laneCount === 2) {
      sets[0].add('straight')
      sets[1].add('straight')
    } else {
      for (let i = 1; i <= laneCount - 2; i++) sets[i].add('straight')
      if (!hasL) sets[0].add('straight')
      if (!hasR) sets[laneCount - 1].add('straight')
    }
  }

  // Keine Spur darf leer bleiben.
  for (let i = 0; i < laneCount; i++) {
    if (sets[i].size) continue
    if (hasS) sets[i].add('straight')
    else if (hasL && i === 0) sets[i].add('left')
    else if (hasR && i === laneCount - 1) sets[i].add('right')
    else sets[i].add([...avail][0])
  }

  // Jede geometrisch moegliche Abbiegung muss mindestens einmal angeboten werden.
  const covered = new Set(sets.flatMap(s => [...s]))
  for (const m of avail) {
    if (covered.has(m)) continue
    const idx = m === 'left' ? 0 : m === 'right' ? laneCount - 1 : Math.floor((laneCount - 1) / 2)
    sets[idx].add(m)
  }

  if (policy === 'dualTurn' && laneCount >= 3) {
    // Mehrspurige Abbiegekreuzung: zwei Links- und zwei Rechtsabbiegespuren,
    // sofern die jeweilige Richtung an diesem Arm existiert.
    if (hasL) sets[1].add('left')
    if (hasR) sets[laneCount - 2].add('right')
    if (hasS) {
      if (!sets[0].has('left')) sets[0].add('straight')
      if (!sets[laneCount - 1].has('right')) sets[laneCount - 1].add('straight')
    }
  }

  if (laneIndex < 0 || laneIndex >= laneCount) return []
  return [...sets[laneIndex]].sort(orderManeuver)
}

function orderManeuver(a, b) {
  const order = { left: 0, straight: 1, right: 2 }
  return (order[a] ?? 9) - (order[b] ?? 9)
}

// Waehlt die Zielspur auf der Ausfahrtsstrasse. Rechtsabbiegen landet auf der
// rechtesten Spur, Linksabbiegen auf der linkesten. Geradeaus bildet die
// relative Spurposition ab; bei unterschiedlich breiten Strassen entsteht so
// eine geometrisch korrekte, schraege Fuehrung der Verbindungsspur.
export function chooseOutgoingLaneIndex(maneuver, inIndex, inCount, outCount) {
  if (maneuver === 'right') return outCount - 1
  if (maneuver === 'left') return 0
  if (inCount <= 1) return Math.floor((outCount - 1) / 2)
  const t = inIndex / (inCount - 1)
  return Math.max(0, Math.min(outCount - 1, Math.round(t * (outCount - 1))))
}
