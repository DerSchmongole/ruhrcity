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
  // Kompakte Standard-Kreuzung fuer seltene Grad-5/6-Knoten, bei denen die
  // Arme zu eng fuer einen Kreisverkehr stehen (z. B. zwei parallele Arme).
  [INTERSECTION_TYPES.MULTI_WAY]: Object.freeze({
    label: 'Mehrarmige Kreuzung',
    radius: 6.0,
    stopOffset: 1.0,
    arms: [5, 6],
    minLanesIncoming: 0,
    minLanesOutgoing: 0,
    policy: 'standard',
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

// ---------------------------------------------------------------------------
// WP2-1: Reine Klassifizierung und Eignung von Kreuzungstopologien.
// Entscheidungsgrundlage sind ausschliesslich die tatsaechliche Armzahl, die
// Spurrichtungen je Arm (ein-/ausfahrende Spuren) und fuer multiWay zusaetzlich
// Hierarchie und Armwinkel. Hierarchie, Stil, ID oder Name entscheiden nie
// ueber die Zweiseitigkeit eines Arms. Die Funktion veraendert keine Daten;
// Intersection.type bleibt das kanonische Typfeld. Es gibt keinen stillen
// Template-Fallback: ungeeignete Strukturen liefern eligibleTemplates: [].
// ---------------------------------------------------------------------------

export const INTERSECTION_TOPOLOGY_CLASSES = Object.freeze({
  T_JUNCTION: INTERSECTION_TYPES.T_JUNCTION,
  FOUR_WAY: INTERSECTION_TYPES.FOUR_WAY,
  MULTI_WAY: INTERSECTION_TYPES.MULTI_WAY,
  INVALID: 'invalid',
})

export const INTERSECTION_REJECTION_REASONS = Object.freeze({
  TOO_FEW_ARMS: 'TOO_FEW_ARMS',
  TOO_MANY_ARMS: 'TOO_MANY_ARMS',
  ARM_WITHOUT_LANES: 'ARM_WITHOUT_LANES',
  NO_INCOMING_LANES: 'NO_INCOMING_LANES',
  NO_OUTGOING_LANES: 'NO_OUTGOING_LANES',
  TOO_MANY_ONE_WAY_ARMS: 'TOO_MANY_ONE_WAY_ARMS',
  ONE_WAY_ARM: 'ONE_WAY_ARM',
  ARM_HIERARCHY_TOO_LOW: 'ARM_HIERARCHY_TOO_LOW',
  MISSING_ARM_ANGLE: 'MISSING_ARM_ANGLE',
  ARM_NEAR_PARALLEL: 'ARM_NEAR_PARALLEL',
  ARM_ANGLE_TOO_SMALL: 'ARM_ANGLE_TOO_SMALL',
  ARM_GAP_TOO_LARGE: 'ARM_GAP_TOO_LARGE',
})

// Die Winkelgrenzen 30/20 Grad entsprechen den bestehenden Geometriegrenzen
// (GEOMETRY_THRESHOLDS); die multiWay-Obergrenze 150 Grad stammt aus der
// WP2-Spezifikation. Die 180-Grad-/Geometriepruefung fuer fourWay bleibt einem
// spaeteren WP2-Schritt vorbehalten (E3 ist in WP2-1 ausdruecklich offen).
export const INTERSECTION_TOPOLOGY_RULES = Object.freeze({
  minArms: 3,
  maxArms: 6,
  angleEpsilonDeg: 1e-6,
  tJunction: Object.freeze({
    arms: 3,
    minBidirectionalArms: 2,
    maxNonBidirectionalArms: 1,
  }),
  fourWay: Object.freeze({ arms: 4 }),
  multiWay: Object.freeze({
    minArms: 5,
    maxArms: 6,
    allowedHierarchies: Object.freeze(['main', 'collector']),
    nearParallelArmGapDeg: 20,
    minArmGapDeg: 30,
    maxArmGapDeg: 150,
  }),
})

const TOPOLOGY_DEG = 180 / Math.PI
const TOPOLOGY_ROUND = v => (Number.isFinite(v) ? Math.round(v * 10000) / 10000 : null)

function toLaneCount(value) {
  if (Array.isArray(value)) return value.length
  if (typeof value === 'number' && Number.isFinite(value) && value >= 0) return Math.trunc(value)
  return null
}

function readLaneCount(arm, keys) {
  for (const key of keys) {
    if (!Object.prototype.hasOwnProperty.call(arm, key)) continue
    const value = arm[key]
    if (value === undefined || value === null) continue
    const count = toLaneCount(value)
    if (count !== null) return count
  }
  return null
}

// Leitet die Spurrichtungen am Knoten aus den vorhandenen Strassendaten ab,
// falls kein Arm bereits explizite Spurlisten oder -zaehler mitbringt.
function readRoadLaneCounts(arm) {
  const road = arm.road
  if (!road || typeof road !== 'object') return null
  const end = arm.end === 'start' ? 'start' : arm.end === 'end' ? 'end' : null
  if (!end) return null
  let forward = null
  let reverse = null
  if (Number.isFinite(road.forwardLaneCount) && Number.isFinite(road.reverseLaneCount)) {
    forward = Math.max(0, Math.trunc(road.forwardLaneCount))
    reverse = Math.max(0, Math.trunc(road.reverseLaneCount))
  } else if (Number.isFinite(road.laneCount) && road.laneCount >= 0) {
    const count = Math.trunc(road.laneCount)
    if (road.oneWay) {
      forward = count
      reverse = 0
    } else {
      forward = count / 2
      reverse = count / 2
    }
  }
  if (forward === null || reverse === null) return null
  return end === 'start'
    ? { incoming: reverse, outgoing: forward }
    : { incoming: forward, outgoing: reverse }
}

function readArmAngleDeg(arm) {
  let angle = null
  if (Number.isFinite(arm.angleDeg)) angle = arm.angleDeg
  else if (Number.isFinite(arm.angle)) angle = arm.angle * TOPOLOGY_DEG
  else {
    const dir = arm.armDir && typeof arm.armDir === 'object' ? arm.armDir
      : arm.dir && typeof arm.dir === 'object' ? arm.dir
        : arm.direction && typeof arm.direction === 'object' ? arm.direction : null
    if (dir && Number.isFinite(dir.x) && Number.isFinite(dir.z) && (dir.x !== 0 || dir.z !== 0)) {
      angle = Math.atan2(dir.z, dir.x) * TOPOLOGY_DEG
    }
  }
  if (!Number.isFinite(angle)) return null
  const norm = angle % 360
  return norm < 0 ? norm + 360 : norm
}

function addHierarchySource(lookup, source) {
  if (!source) return
  if (Array.isArray(source)) {
    for (const item of source) {
      if (!item || item.id === undefined || item.id === null) continue
      const id = String(item.id)
      if (typeof item.hierarchy === 'string') lookup.set(id, item.hierarchy)
      else if (item.hierarchy === null) lookup.set(id, null)
    }
    return
  }
  const entries = source instanceof Map ? [...source.entries()] : Object.entries(source)
  for (const [id, value] of entries) {
    if (typeof value === 'string' || value === null) lookup.set(String(id), value)
    else if (value && typeof value === 'object') {
      if (typeof value.hierarchy === 'string') lookup.set(String(id), value.hierarchy)
      else if (value.hierarchy === null) lookup.set(String(id), null)
    }
  }
}

function resolveHierarchy(arm, lookup) {
  if (typeof arm.hierarchy === 'string') return arm.hierarchy
  if (arm.road && typeof arm.road === 'object' && typeof arm.road.hierarchy === 'string') return arm.road.hierarchy
  const id = arm.roadId ?? (arm.road && typeof arm.road === 'object' ? arm.road.id : null) ?? arm.id ?? null
  if (id !== undefined && id !== null && lookup.has(String(id))) return lookup.get(String(id))
  return null
}

function normalizeArm(arm, hierarchyLookup) {
  const input = arm && typeof arm === 'object' ? arm : {}
  const road = input.road && typeof input.road === 'object' ? input.road : null
  const roadId = input.roadId ?? road?.id ?? input.id ?? null
  let incoming = readLaneCount(input, ['incomingLaneIds', 'incomingLanes', 'incoming', 'incomingLaneCount'])
  let outgoing = readLaneCount(input, ['outgoingLaneIds', 'outgoingLanes', 'outgoing', 'outgoingLaneCount'])
  if (incoming === null || outgoing === null) {
    const derived = readRoadLaneCounts(input)
    if (derived) {
      if (incoming === null) incoming = derived.incoming
      if (outgoing === null) outgoing = derived.outgoing
    }
  }
  if (incoming === null) incoming = 0
  if (outgoing === null) outgoing = 0
  let oneWayKind = 'bidirectional'
  if (incoming > 0 && outgoing === 0) oneWayKind = 'incomingOnly'
  else if (incoming === 0 && outgoing > 0) oneWayKind = 'outgoingOnly'
  else if (incoming === 0 && outgoing === 0) oneWayKind = 'noLanes'
  return {
    roadId: roadId === null || roadId === undefined ? null : String(roadId),
    angleRaw: readArmAngleDeg(input),
    incomingLaneCount: incoming,
    outgoingLaneCount: outgoing,
    bidirectional: incoming > 0 && outgoing > 0,
    oneWayKind,
    hierarchy: resolveHierarchy(input, hierarchyLookup),
  }
}

function compareText(a, b) {
  if (a === b) return 0
  if (a === null) return 1
  if (b === null) return -1
  return a < b ? -1 : 1
}

function compareCanonicalArms(a, b) {
  const aa = a.angleRaw === null ? Infinity : a.angleRaw
  const ba = b.angleRaw === null ? Infinity : b.angleRaw
  if (aa !== ba) return aa - ba
  const roadCmp = compareText(a.roadId, b.roadId)
  if (roadCmp !== 0) return roadCmp
  if (a.incomingLaneCount !== b.incomingLaneCount) return a.incomingLaneCount - b.incomingLaneCount
  if (a.outgoingLaneCount !== b.outgoingLaneCount) return a.outgoingLaneCount - b.outgoingLaneCount
  return compareText(a.hierarchy, b.hierarchy)
}

function computeArmGapMetrics(arms) {
  if (!arms.length || arms.some(a => a.angleRaw === null)) {
    return { complete: false, minGapDeg: null, maxGapDeg: null }
  }
  const sorted = [...arms].sort((a, b) => (a.angleRaw - b.angleRaw) || compareCanonicalArms(a, b))
  const gaps = []
  for (let i = 0; i < sorted.length; i++) {
    const current = sorted[i].angleRaw
    const next = i + 1 < sorted.length ? sorted[i + 1].angleRaw : sorted[0].angleRaw + 360
    gaps.push(next - current)
  }
  return { complete: true, minGapDeg: Math.min(...gaps), maxGapDeg: Math.max(...gaps) }
}

const toPublicArm = arm => ({
  roadId: arm.roadId,
  angleDeg: arm.angleRaw === null ? null : TOPOLOGY_ROUND(arm.angleRaw),
  incomingLaneCount: arm.incomingLaneCount,
  outgoingLaneCount: arm.outgoingLaneCount,
  bidirectional: arm.bidirectional,
  oneWayKind: arm.oneWayKind,
  hierarchy: arm.hierarchy,
})

const toOneWayDetail = arm => ({
  roadId: arm.roadId,
  angleDeg: arm.angleRaw === null ? null : TOPOLOGY_ROUND(arm.angleRaw),
  incomingLaneCount: arm.incomingLaneCount,
  outgoingLaneCount: arm.outgoingLaneCount,
  oneWayKind: arm.oneWayKind,
})

// Reine Klassifizierungs- und Eignungsfunktion fuer die drei Topologie-Typen.
// Akzeptiert eine Arm-Liste, { arms }, eine Kreuzung/Snapshot mit { approaches }
// oder Arme mit road+end (Spurrichtungen werden dann aus der Strasse
// abgeleitet). Optionen: { roads, roadById, hierarchyByRoadId, nodeId }.
// Ergebnis: topologyClass, eligibleTemplates, eligible, rejectionReason sowie
// nachvollziehbare Arm-/Winkeldaten. Die Reihenfolge der Arme ist ohne Einfluss.
export function classifyIntersectionTopology(input, options = {}) {
  const rules = INTERSECTION_TOPOLOGY_RULES
  const reasons = INTERSECTION_REJECTION_REASONS
  const classes = INTERSECTION_TOPOLOGY_CLASSES
  const rawArms = Array.isArray(input)
    ? input
    : input && typeof input === 'object' && Array.isArray(input.arms)
      ? input.arms
      : input && typeof input === 'object' && Array.isArray(input.approaches)
        ? input.approaches
        : []

  const hierarchyLookup = new Map()
  addHierarchySource(hierarchyLookup, options?.roads)
  addHierarchySource(hierarchyLookup, options?.roadById)
  addHierarchySource(hierarchyLookup, options?.hierarchyByRoadId)
  addHierarchySource(hierarchyLookup, options?.roadHierarchyByRoadId)
  if (input && !Array.isArray(input) && typeof input === 'object') {
    addHierarchySource(hierarchyLookup, input.roads)
    addHierarchySource(hierarchyLookup, input.roadById)
    addHierarchySource(hierarchyLookup, input.hierarchyByRoadId)
    addHierarchySource(hierarchyLookup, input.roadHierarchyByRoadId)
  }

  const normalized = rawArms.map(arm => normalizeArm(arm, hierarchyLookup))
  const sorted = [...normalized].sort(compareCanonicalArms)
  const armCount = normalized.length
  const bidirectionalArmCount = normalized.filter(a => a.bidirectional).length
  const totalIncoming = normalized.reduce((sum, a) => sum + a.incomingLaneCount, 0)
  const totalOutgoing = normalized.reduce((sum, a) => sum + a.outgoingLaneCount, 0)
  const angleMetrics = computeArmGapMetrics(normalized)
  const publicArms = sorted.map(toPublicArm)
  const rawNodeId = !Array.isArray(input) && input && typeof input === 'object' && input.nodeId !== undefined
    ? input.nodeId
    : (options?.nodeId !== undefined ? options.nodeId : null)
  const nodeId = rawNodeId === null || rawNodeId === undefined ? null : String(rawNodeId)
  const minArmGapDeg = angleMetrics.complete ? TOPOLOGY_ROUND(angleMetrics.minGapDeg) : null
  const maxArmGapDeg = angleMetrics.complete ? TOPOLOGY_ROUND(angleMetrics.maxGapDeg) : null

  const finish = (topologyClass, eligibleTemplates, rejectionReason = null, rejectionMessage = null, rejectionDetails = null) => ({
    nodeId,
    topologyClass,
    eligible: eligibleTemplates.length > 0,
    eligibleTemplates,
    rejectionReason,
    rejectionMessage,
    armCount,
    bidirectionalArmCount,
    incomingLaneCount: totalIncoming,
    outgoingLaneCount: totalOutgoing,
    minArmGapDeg,
    maxArmGapDeg,
    arms: publicArms,
    rejectionDetails,
  })
  const reject = (topologyClass, reason, message, details = null) => finish(topologyClass, [], reason, message, details)

  if (armCount < rules.minArms) {
    return reject(classes.INVALID, reasons.TOO_FEW_ARMS,
      'Zu wenige Arme (' + armCount + '); mindestens ' + rules.minArms + ' erforderlich.',
      { armCount, minArms: rules.minArms })
  }
  if (armCount > rules.maxArms) {
    return reject(classes.INVALID, reasons.TOO_MANY_ARMS,
      'Zu viele Arme (' + armCount + '); höchstens ' + rules.maxArms + ' zulässig.',
      { armCount, maxArms: rules.maxArms })
  }

  const armless = sorted.filter(a => a.oneWayKind === 'noLanes')
  if (armless.length) {
    return reject(classes.INVALID, reasons.ARM_WITHOUT_LANES,
      'Mindestens ein Arm besitzt weder einfahrende noch ausfahrende Spuren.',
      { arms: armless.map(toOneWayDetail) })
  }
  if (totalIncoming === 0) {
    return reject(classes.INVALID, reasons.NO_INCOMING_LANES,
      'Es gibt keine einfahrende Spur.',
      { armCount })
  }
  if (totalOutgoing === 0) {
    return reject(classes.INVALID, reasons.NO_OUTGOING_LANES,
      'Es gibt keine ausfahrende Spur.',
      { armCount })
  }

  const nonBidirectional = sorted.filter(a => !a.bidirectional)
  if (armCount === rules.tJunction.arms) {
    if (bidirectionalArmCount < rules.tJunction.minBidirectionalArms ||
        nonBidirectional.length > rules.tJunction.maxNonBidirectionalArms) {
      return reject(classes.INVALID, reasons.TOO_MANY_ONE_WAY_ARMS,
        'Dreiarmknoten mit mehr als einem nicht zweiseitig befahrbaren Arm.',
        {
          maxNonBidirectionalArms: rules.tJunction.maxNonBidirectionalArms,
          arms: nonBidirectional.map(toOneWayDetail),
        })
    }
    return finish(classes.T_JUNCTION, [INTERSECTION_TYPES.T_JUNCTION])
  }

  if (armCount === rules.fourWay.arms) {
    if (nonBidirectional.length) {
      return reject(classes.INVALID, reasons.ONE_WAY_ARM,
        'Vierarmknoten mit mindestens einem nicht zweiseitig befahrbaren Arm; fourWay erfordert vier zweiseitige Arme.',
        {
          requiredBidirectionalArms: armCount,
          arms: nonBidirectional.map(toOneWayDetail),
        })
    }
    return finish(classes.FOUR_WAY, [INTERSECTION_TYPES.FOUR_WAY])
  }

  // armCount ist 5 oder 6: Mehrarmknoten.
  if (nonBidirectional.length) {
    return reject(classes.INVALID, reasons.ONE_WAY_ARM,
      'Mehrarmknoten mit mindestens einem nicht zweiseitig befahrbaren Arm; multiWay erfordert durchgehend zweiseitige Arme.',
      {
        requiredBidirectionalArms: armCount,
        arms: nonBidirectional.map(toOneWayDetail),
      })
  }

  const multiWay = rules.multiWay
  const hierarchyOffenders = sorted.filter(a => !multiWay.allowedHierarchies.includes(a.hierarchy))
  if (hierarchyOffenders.length) {
    return reject(classes.MULTI_WAY, reasons.ARM_HIERARCHY_TOO_LOW,
      'Mehrarmknoten mit mindestens einem Arm unterhalb der Hierarchie collector.',
      {
        allowedHierarchies: [...multiWay.allowedHierarchies],
        arms: hierarchyOffenders.map(a => ({ roadId: a.roadId, hierarchy: a.hierarchy })),
      })
  }
  if (!angleMetrics.complete) {
    return reject(classes.MULTI_WAY, reasons.MISSING_ARM_ANGLE,
      'Armwinkel für die Mehrarm-Prüfung nicht vollständig bestimmbar.',
      { arms: sorted.filter(a => a.angleRaw === null).map(a => ({ roadId: a.roadId })) })
  }
  const eps = rules.angleEpsilonDeg
  if (angleMetrics.minGapDeg < multiWay.nearParallelArmGapDeg - eps) {
    return reject(classes.MULTI_WAY, reasons.ARM_NEAR_PARALLEL,
      'Nahezu parallele Arme: kleinster Armabstand ' + TOPOLOGY_ROUND(angleMetrics.minGapDeg) + ' Grad (< ' + multiWay.nearParallelArmGapDeg + ' Grad).',
      {
        minGapDeg: TOPOLOGY_ROUND(angleMetrics.minGapDeg),
        maxGapDeg: TOPOLOGY_ROUND(angleMetrics.maxGapDeg),
        thresholdDeg: multiWay.nearParallelArmGapDeg,
      })
  }
  if (angleMetrics.minGapDeg < multiWay.minArmGapDeg - eps) {
    return reject(classes.MULTI_WAY, reasons.ARM_ANGLE_TOO_SMALL,
      'Zu kleiner Armabstand: ' + TOPOLOGY_ROUND(angleMetrics.minGapDeg) + ' Grad (< ' + multiWay.minArmGapDeg + ' Grad).',
      {
        minGapDeg: TOPOLOGY_ROUND(angleMetrics.minGapDeg),
        maxGapDeg: TOPOLOGY_ROUND(angleMetrics.maxGapDeg),
        thresholdDeg: multiWay.minArmGapDeg,
      })
  }
  if (angleMetrics.maxGapDeg > multiWay.maxArmGapDeg + eps) {
    return reject(classes.MULTI_WAY, reasons.ARM_GAP_TOO_LARGE,
      'Zu großer Armabstand: ' + TOPOLOGY_ROUND(angleMetrics.maxGapDeg) + ' Grad (> ' + multiWay.maxArmGapDeg + ' Grad).',
      {
        minGapDeg: TOPOLOGY_ROUND(angleMetrics.minGapDeg),
        maxGapDeg: TOPOLOGY_ROUND(angleMetrics.maxGapDeg),
        thresholdDeg: multiWay.maxArmGapDeg,
      })
  }
  return finish(classes.MULTI_WAY, [INTERSECTION_TYPES.MULTI_WAY])
}
