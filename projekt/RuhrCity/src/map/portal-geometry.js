// G0-P1: Reiner Portalgeometrie-Kern (Vertragsprototyp, nicht verdrahtet).
// Einzige Quelle fuer Portalquerschnitte an Aeussenspuren-Endpunkten und
// Kreisverkehrsportale (Legacy-Paritaet). Keine Speicherung an Intersection,
// keine Aenderung an IntersectionManager, Templates, Lane oder Geometrie.
// Rueckgabe ist strikt JSON-kompatibel (keine Funktionen, keine y-Werte).
import { INTERSECTION_TYPES, rightOf } from './network-types.js'
import { getTemplate } from './intersection-templates.js'
import { MODES, SCHEMA_VERSIONS } from './design-specs.js'

const TWO_PI = Math.PI * 2
const VERSION = SCHEMA_VERSIONS.junctionGeometry
const RING_LANE_WIDTH_FALLBACK = 3.25 // wie IntersectionManager._buildRoundabout
const PORTAL_ANGLE_FALLBACK = 0.2      // wie Template Roundabout
const LEGACY_DELTA_MIN = 0.2           // bestehende Formel _buildRoundabout
const LEGACY_DELTA_MAX = 0.65          // bestehende Formel _buildRoundabout
const PORTAL_SOURCE = 'outer-lane-endpoint'

function isFiniteNumber(value) {
  return typeof value === 'number' && Number.isFinite(value)
}

function isFinitePoint(point) {
  return !!point && typeof point === 'object' && isFiniteNumber(point.x) && isFiniteNumber(point.z)
}

function normAngle(angle) {
  const r = angle % TWO_PI
  return r < 0 ? r + TWO_PI : r
}

function clonePoint(point) {
  return { x: point.x, z: point.z }
}

function makeDiagnostic(code, entityType, entityId, message, fields) {
  return {
    code,
    entityType,
    entityId: typeof entityId === 'string' ? entityId : null,
    message,
    fields: { ...fields },
  }
}

function lookupLane(network, laneId) {
  if (!network) return null
  if (typeof network.getLane === 'function') return network.getLane(laneId) || null
  if (network.lanes && typeof network.lanes.get === 'function') return network.lanes.get(laneId) || null
  return null
}

function lookupRoad(network, roadId) {
  if (!network) return null
  if (typeof network.getRoad === 'function') return network.getRoad(roadId) || null
  if (network.roads && typeof network.roads.get === 'function') return network.roads.get(roadId) || null
  return null
}

function resolveIntersection(network, intersectionIdOrObject) {
  if (typeof intersectionIdOrObject === 'string') {
    if (!network) return null
    if (typeof network.getIntersection === 'function') return network.getIntersection(intersectionIdOrObject) || null
    if (network.intersections && typeof network.intersections.get === 'function') {
      return network.intersections.get(intersectionIdOrObject) || null
    }
    return null
  }
  if (intersectionIdOrObject && typeof intersectionIdOrObject === 'object' &&
      typeof intersectionIdOrObject.id === 'string' && intersectionIdOrObject.id.trim()) {
    return intersectionIdOrObject
  }
  return null
}

function sampleSurface(widthModel, laneId, s) {
  let sample
  try {
    sample = widthModel.sampleLaneSurface(laneId, s)
  } catch {
    return null
  }
  if (!sample || typeof sample !== 'object' || sample.resolved === false) return null
  if (!isFinitePoint(sample.centerlinePoint)) return null
  if (!isFiniteNumber(sample.leftHalfWidthM) || sample.leftHalfWidthM < 0) return null
  if (!isFiniteNumber(sample.rightHalfWidthM) || sample.rightHalfWidthM < 0) return null
  if (!isFiniteNumber(sample.widthM) || sample.widthM < 0) return null
  return {
    leftHalfWidthM: sample.leftHalfWidthM,
    rightHalfWidthM: sample.rightHalfWidthM,
    widthM: sample.widthM,
  }
}

function makeBaseResult(intersection, idOrObject, mode) {
  const modeValue = mode === MODES.LEGACY || mode === MODES.STRICT
    ? mode
    : (typeof mode === 'string' ? mode : null)
  return {
    version: VERSION,
    intersectionId: intersection && typeof intersection.id === 'string'
      ? intersection.id
      : (typeof idOrObject === 'string' ? idOrObject : null),
    nodeId: intersection && typeof intersection.nodeId === 'string' ? intersection.nodeId : null,
    layer: intersection && isFiniteNumber(intersection.layer) ? intersection.layer : null,
    type: intersection && typeof intersection.type === 'string' ? intersection.type : null,
    mode: modeValue,
    resolved: false,
    independentOfInternalLanes: true,
    portals: [],
    roundabout: null,
    diagnostics: [],
  }
}

function finish(result, diagnostics, portals) {
  result.portals = portals.slice().sort((a, b) => (a.portalId < b.portalId ? -1 : a.portalId > b.portalId ? 1 : 0))
  result.diagnostics = diagnostics
  result.resolved = diagnostics.length === 0
  return result
}

// Reiner Kreisradius einer Ringspur: radiusM - ringIndex * ringLaneWidthM.
export function ringRadius(roundaboutInfo, ringIndex) {
  if (!roundaboutInfo || typeof roundaboutInfo !== 'object') {
    throw new TypeError('ringRadius: roundaboutInfo erforderlich')
  }
  if (!isFiniteNumber(roundaboutInfo.radiusM) || !isFiniteNumber(roundaboutInfo.ringLaneWidthM)) {
    throw new TypeError('ringRadius: radiusM und ringLaneWidthM muessen endlich sein')
  }
  if (!Number.isInteger(ringIndex) || ringIndex < 0) {
    throw new TypeError('ringRadius: ringIndex muss eine Ganzzahl >= 0 sein')
  }
  return roundaboutInfo.radiusM - ringIndex * roundaboutInfo.ringLaneWidthM
}

// Punkt auf dem Rand der Ringspur ringIndex bei Winkel angle (wie pointOnCircle
// in IntersectionManager: x = cx + cos(angle) * r, z = cz + sin(angle) * r).
export function ringBoundaryPoint(roundaboutInfo, ringIndex, angle) {
  if (!roundaboutInfo || typeof roundaboutInfo !== 'object' || !isFinitePoint(roundaboutInfo.center)) {
    throw new TypeError('ringBoundaryPoint: roundaboutInfo.center mit endlichen x/z-Werten erforderlich')
  }
  if (!isFiniteNumber(angle)) throw new TypeError('ringBoundaryPoint: angle muss endlich sein')
  const radius = ringRadius(roundaboutInfo, ringIndex)
  return {
    x: roundaboutInfo.center.x + Math.cos(angle) * radius,
    z: roundaboutInfo.center.z + Math.sin(angle) * radius,
  }
}

// Gemeinsame Portalberechnung fuer Konstruktion (G1) und Pruefung (G3).
// portals werden ausschliesslich aus Aeussenspuren der Ansaetze gebildet;
// interne Spuren sind keine Quelle (independentOfInternalLanes bleibt true).
export function derivePortalSections(network, intersectionIdOrObject, options = {}) {
  const opts = options && typeof options === 'object' ? options : {}
  const widthModel = opts.widthModel ?? null
  const mode = opts.mode ?? MODES.LEGACY
  const portalPolicy = opts.portalPolicy ?? null
  const intersection = resolveIntersection(network, intersectionIdOrObject)
  const result = makeBaseResult(intersection, intersectionIdOrObject, mode)
  const diagnostics = []
  const portals = []

  if (!network || typeof network !== 'object') {
    diagnostics.push(makeDiagnostic('PORTAL_INPUT_MISSING', 'intersection', result.intersectionId,
      'Netzwerk fehlt', { field: 'network' }))
    return finish(result, diagnostics, portals)
  }
  if (!intersection) {
    diagnostics.push(makeDiagnostic('PORTAL_INPUT_MISSING', 'intersection', result.intersectionId,
      'Kreuzung nicht gefunden', { field: 'intersection' }))
    return finish(result, diagnostics, portals)
  }
  if (mode !== MODES.LEGACY && mode !== MODES.STRICT) {
    diagnostics.push(makeDiagnostic('PORTAL_INPUT_MISSING', 'intersection', result.intersectionId,
      'Unbekannter Modus', { field: 'mode', mode: typeof mode === 'string' ? mode : null }))
    return finish(result, diagnostics, portals)
  }
  if (!widthModel || typeof widthModel.sampleLaneSurface !== 'function') {
    diagnostics.push(makeDiagnostic('PORTAL_INPUT_MISSING', 'intersection', result.intersectionId,
      'widthModel fehlt', { field: 'widthModel' }))
    return finish(result, diagnostics, portals)
  }
  if (widthModel.mode !== mode) {
    diagnostics.push(makeDiagnostic('PORTAL_WIDTH_UNRESOLVED', 'intersection', result.intersectionId,
      'widthModel.mode passt nicht zum Modus',
      { expectedMode: mode, actualMode: typeof widthModel.mode === 'string' ? widthModel.mode : null }))
    return finish(result, diagnostics, portals)
  }

  const intersectionId = intersection.id
  const addPortal = (kind, laneId, endKey, armRoadId) => {
    if (typeof laneId !== 'string' || !laneId.trim()) {
      diagnostics.push(makeDiagnostic('PORTAL_ARM_UNRESOLVED', 'intersection', intersectionId,
        'Spur-ID im Ansatz fehlt', { armRoadId, endKey, laneId: null, kind }))
      return
    }
    const lane = lookupLane(network, laneId)
    if (!lane) {
      diagnostics.push(makeDiagnostic('PORTAL_ARM_UNRESOLVED', 'intersection', intersectionId,
        'Aeussere Spur der Kreuzung nicht gefunden', { armRoadId, endKey, laneId, kind, reason: 'lane-missing' }))
      return
    }
    if (lane.isInternal === true || (lane.intersectionId !== undefined && lane.intersectionId !== null)) {
      diagnostics.push(makeDiagnostic('PORTAL_ARM_UNRESOLVED', 'intersection', intersectionId,
        'Interne Spur ist keine Portalquelle', { armRoadId, endKey, laneId, kind, reason: 'internal-lane' }))
      return
    }
    const centerPoint = kind === 'incoming' ? lane.end : lane.start
    if (!isFinitePoint(centerPoint) || !isFinitePoint(lane.direction) ||
        typeof lane.length !== 'number' || !Number.isFinite(lane.length) || lane.length < 0 ||
        !(Math.hypot(lane.direction.x, lane.direction.z) > 1e-9)) {
      diagnostics.push(makeDiagnostic('PORTAL_ARM_UNRESOLVED', 'intersection', intersectionId,
        'Spurgeometrie unvollstaendig', { armRoadId, endKey, laneId, kind, reason: 'lane-geometry' }))
      return
    }
    const s = kind === 'incoming' ? lane.length : 0
    const sample = sampleSurface(widthModel, laneId, s)
    if (!sample) {
      diagnostics.push(makeDiagnostic('PORTAL_WIDTH_UNRESOLVED', 'intersection', intersectionId,
        'Breitenprovider liefert keinen aufgeloesten Querschnitt', { laneId, s, kind }))
      return
    }
    const direction = { x: lane.direction.x, z: lane.direction.z }
    const right = rightOf(direction)
    const center = clonePoint(centerPoint)
    const rightEdge = {
      x: center.x + right.x * sample.rightHalfWidthM,
      z: center.z + right.z * sample.rightHalfWidthM,
    }
    const leftEdge = {
      x: center.x - right.x * sample.leftHalfWidthM,
      z: center.z - right.z * sample.leftHalfWidthM,
    }
    const portalId = intersectionId + ':' + kind + ':' + endKey + ':' + laneId
    portals.push({
      portalId,
      armRoadId,
      endKey,
      kind,
      laneId,
      center,
      direction,
      section: { left: leftEdge, right: rightEdge },
      polygon: [clonePoint(leftEdge), clonePoint(rightEdge)],
      leftHalfWidthM: sample.leftHalfWidthM,
      rightHalfWidthM: sample.rightHalfWidthM,
      source: PORTAL_SOURCE,
    })
  }

  const approaches = Array.isArray(intersection.approaches) ? intersection.approaches : []
  for (let ai = 0; ai < approaches.length; ai++) {
    const approach = approaches[ai]
    if (!approach || typeof approach !== 'object') {
      diagnostics.push(makeDiagnostic('PORTAL_ARM_UNRESOLVED', 'intersection', intersectionId,
        'Ansatz fehlt', { approachIndex: ai, armRoadId: null, endKey: null }))
      continue
    }
    const armRoadId = typeof approach.roadId === 'string' ? approach.roadId : null
    const endKey = approach.end === 'start' || approach.end === 'end' ? approach.end : null
    if (!armRoadId || !endKey) {
      diagnostics.push(makeDiagnostic('PORTAL_ARM_UNRESOLVED', 'intersection', intersectionId,
        'Ansatz ohne gueltige roadId/end', { approachIndex: ai, armRoadId, endKey }))
      continue
    }
    const incomingLaneIds = Array.isArray(approach.incomingLaneIds) ? approach.incomingLaneIds : []
    const outgoingLaneIds = Array.isArray(approach.outgoingLaneIds) ? approach.outgoingLaneIds : []
    for (const laneId of incomingLaneIds) addPortal('incoming', laneId, endKey, armRoadId)
    for (const laneId of outgoingLaneIds) addPortal('outgoing', laneId, endKey, armRoadId)
  }

  if (intersection.type === INTERSECTION_TYPES.ROUNDABOUT) {
    result.roundabout = buildRoundabout(intersection, approaches, network, widthModel, mode, portalPolicy, diagnostics)
  }

  return finish(result, diagnostics, portals)
}

function buildRoundabout(intersection, approaches, network, widthModel, mode, portalPolicy, diagnostics) {
  const intersectionId = intersection.id
  const R = intersection.radius
  const template = getTemplate(intersection.type)
  const ixOptions = intersection.options && typeof intersection.options === 'object' ? intersection.options : {}

  if (!isFiniteNumber(intersection.x) || !isFiniteNumber(intersection.z) || !isFiniteNumber(R) || R <= 0) {
    diagnostics.push(makeDiagnostic('PORTAL_INPUT_MISSING', 'intersection', intersectionId,
      'Kreisverkehrsgeometrie unvollstaendig', { field: 'intersection-geometry' }))
    return null
  }
  const templatePortalAngle = template && isFiniteNumber(template.portalAngle)
    ? template.portalAngle
    : PORTAL_ANGLE_FALLBACK
  const laneWidth = isFiniteNumber(ixOptions.ringLaneWidth)
    ? ixOptions.ringLaneWidth
    : (template && isFiniteNumber(template.ringLaneWidth) ? template.ringLaneWidth : RING_LANE_WIDTH_FALLBACK)
  if (!isFiniteNumber(laneWidth) || laneWidth <= 0) {
    diagnostics.push(makeDiagnostic('PORTAL_INPUT_MISSING', 'intersection', intersectionId,
      'Ringbreite ungueltig', { field: 'ringLaneWidthM', ringLaneWidthM: isFiniteNumber(laneWidth) ? laneWidth : null }))
    return null
  }
  const rawRingLanes = ixOptions.ringLanes ?? 1
  if (!isFiniteNumber(rawRingLanes)) {
    diagnostics.push(makeDiagnostic('PORTAL_INPUT_MISSING', 'intersection', intersectionId,
      'ringLanes ungueltig', { field: 'ringLanes' }))
    return null
  }
  const ringLaneCount = Math.max(1, Math.trunc(rawRingLanes))
  const circulation = ixOptions.circulation === -1 ? -1 : 1
  const roundabout = {
    center: { x: intersection.x, z: intersection.z },
    radiusM: R,
    ringLaneCount,
    ringLaneWidthM: laneWidth,
    circulation,
    portalAngle: templatePortalAngle,
    portals: [],
  }

  if (mode === MODES.STRICT && typeof portalPolicy !== 'function') {
    diagnostics.push(makeDiagnostic('PORTAL_POLICY_UNRESOLVED', 'intersection', intersectionId,
      'Strict-Kreisverkehr braucht eine freigegebene portalPolicy (D-C2)', { field: 'portalPolicy' }))
    return roundabout
  }

  for (let ai = 0; ai < approaches.length; ai++) {
    const approach = approaches[ai]
    if (!approach || typeof approach !== 'object') continue
    const armRoadId = typeof approach.roadId === 'string' ? approach.roadId : null
    const endKey = approach.end === 'start' || approach.end === 'end' ? approach.end : null
    const angle = approach.angle
    if (!armRoadId || !endKey || !isFiniteNumber(angle)) {
      diagnostics.push(makeDiagnostic('PORTAL_ARM_UNRESOLVED', 'intersection', intersectionId,
        'Kreisverkehrsarm ohne gueltige roadId/end/angle',
        { armIndex: ai, armRoadId, endKey, angle: isFiniteNumber(angle) ? angle : null }))
      continue
    }
    let delta
    if (mode === MODES.LEGACY) {
      const road = lookupRoad(network, armRoadId)
      if (!road || !isFiniteNumber(road.width) || road.width <= 0) {
        diagnostics.push(makeDiagnostic('PORTAL_ARM_UNRESOLVED', 'intersection', intersectionId,
          'Kreisverkehrsarm ohne gueltige Strassenbreite',
          { armIndex: ai, armRoadId, endKey, reason: 'road-width-missing' }))
        continue
      }
      delta = Math.min(LEGACY_DELTA_MAX, Math.max(templatePortalAngle, (road.width / 2 + 1.0) / R))
    } else {
      let policyDelta
      try {
        policyDelta = portalPolicy({
          armIndex: ai,
          armRoadId,
          endKey,
          arm: approach,
          radiusM: R,
          ringLaneWidthM: laneWidth,
          ringLaneCount,
          templatePortalAngle,
          widthModel,
          mode,
        })
      } catch {
        policyDelta = NaN
      }
      if (!isFiniteNumber(policyDelta) || policyDelta < 0) {
        diagnostics.push(makeDiagnostic('PORTAL_POLICY_UNRESOLVED', 'intersection', intersectionId,
          'portalPolicy liefert kein gueltiges Delta',
          { armIndex: ai, armRoadId, endKey }))
        continue
      }
      delta = policyDelta
    }
    const entryAngle = normAngle(angle + circulation * delta)
    const exitAngle = normAngle(angle - circulation * delta)
    roundabout.portals.push({
      armIndex: ai,
      armRoadId,
      entryAngle,
      exitAngle,
      entryPoint: ringBoundaryPoint(roundabout, 0, entryAngle),
      exitPoint: ringBoundaryPoint(roundabout, 0, exitAngle),
    })
  }
  return roundabout
}
