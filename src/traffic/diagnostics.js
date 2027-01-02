// Automatische Fehlererkennung / Diagnose (Phase 7).
// Reine Kernlogik ohne DOM/Three/Spielmodule. Speist sich aus Netzwerk,
// Validator, RoutingGraph, Fahrzeugen, Kreuzungscontrollern und ParkingManager.
import {
  validateNetwork,
  VALIDATION_CODES as VALIDATION_CODE,
  GEOMETRY_DIAGNOSTIC_CODES,
} from '../map/network-validator.js'

export const DIAGNOSTIC_CODES = Object.freeze({
  INVALID_LANE_CONNECTION: 'INVALID_LANE_CONNECTION',
  UNREACHABLE_ROAD: 'UNREACHABLE_ROAD',
  INVALID_ONE_WAY: 'INVALID_ONE_WAY',
  VEHICLE_OFF_NETWORK: 'VEHICLE_OFF_NETWORK',
  VEHICLE_WITHOUT_ROUTE: 'VEHICLE_WITHOUT_ROUTE',
  VEHICLE_PERMANENTLY_BLOCKED: 'VEHICLE_PERMANENTLY_BLOCKED',
  INTERSECTION_BLOCKADE: 'INTERSECTION_BLOCKADE',
  RAMP_BLOCKADE: 'RAMP_BLOCKADE',
  INVALID_LAYER_ASSIGNMENT: 'INVALID_LAYER_ASSIGNMENT',
  INVALID_PARKING_RESERVATION: 'INVALID_PARKING_RESERVATION',
  ...GEOMETRY_DIAGNOSTIC_CODES,
})

const GEOMETRY_CATEGORIES = Object.freeze({
  [GEOMETRY_DIAGNOSTIC_CODES.JUNCTION_AREAS_OVERLAP]: 'intersection-spacing',
  [GEOMETRY_DIAGNOSTIC_CODES.JUNCTION_SPACING_SHORT]: 'intersection-spacing',
  [GEOMETRY_DIAGNOSTIC_CODES.JUNCTION_STAGGERED_PAIR]: 'intersection-spacing',
  [GEOMETRY_DIAGNOSTIC_CODES.JUNCTION_ARMS_SHARP]: 'intersection-arms',
  [GEOMETRY_DIAGNOSTIC_CODES.JUNCTION_ARMS_NEAR_PARALLEL]: 'intersection-arms',
  [GEOMETRY_DIAGNOSTIC_CODES.JUNCTION_FORK_CLUSTERED]: 'intersection-arms',
  [GEOMETRY_DIAGNOSTIC_CODES.JUNCTION_AREA_INTRUSION]: 'intersection-spacing',
  [GEOMETRY_DIAGNOSTIC_CODES.JUNCTION_CLOSE_NONCONNECTED]: 'intersection-spacing',
  [GEOMETRY_DIAGNOSTIC_CODES.ROAD_TRIM_CAPPED]: 'intersection-trim',
  [GEOMETRY_DIAGNOSTIC_CODES.LANE_ENDPOINT_INSIDE_JUNCTION]: 'intersection-trim',
  [GEOMETRY_DIAGNOSTIC_CODES.TURN_LANE_EXTREMELY_SHORT]: 'turn-lane',
  [GEOMETRY_DIAGNOSTIC_CODES.TURN_LANE_TIGHT_CURVE]: 'turn-lane',
  [GEOMETRY_DIAGNOSTIC_CODES.TURN_LANE_MANEUVER_MISMATCH]: 'turn-lane',
  [GEOMETRY_DIAGNOSTIC_CODES.ORPHAN_TURN_LANE_2POINT]: 'orphan-connection',
  [GEOMETRY_DIAGNOSTIC_CODES.ORPHAN_STRAIGHT_MISCLASSIFIED]: 'orphan-connection',
  [GEOMETRY_DIAGNOSTIC_CODES.ROUNDABOUT_RING_SEGMENT_SHORT]: 'roundabout',
  [GEOMETRY_DIAGNOSTIC_CODES.ROUNDABOUT_PORTAL_SPACING_SMALL]: 'roundabout',
  [GEOMETRY_DIAGNOSTIC_CODES.ROUNDABOUT_PORTAL_TOO_NARROW]: 'roundabout',
  [GEOMETRY_DIAGNOSTIC_CODES.ROUNDABOUT_OUTGOING_UNREACHABLE]: 'roundabout',
  [GEOMETRY_DIAGNOSTIC_CODES.LAYER_TRANSITION_GAP]: 'ramp',
  [GEOMETRY_DIAGNOSTIC_CODES.LAYER_TRANSITION_HEIGHT_JUMP]: 'ramp',
  [GEOMETRY_DIAGNOSTIC_CODES.RAMP_SLOPE_TOO_STEEP]: 'ramp',
  [GEOMETRY_DIAGNOSTIC_CODES.LAYER_TRANSITION_UNREACHABLE]: 'ramp',
  [GEOMETRY_DIAGNOSTIC_CODES.LAYER_TRANSITION_NO_RETURN_PATH]: 'ramp',
  [GEOMETRY_DIAGNOSTIC_CODES.RAMP_DEAD_END]: 'ramp',
})

const GEOMETRY_CODE_SET = new Set(Object.values(GEOMETRY_DIAGNOSTIC_CODES))

export const DIAGNOSTIC_CATEGORIES = Object.freeze({
  [DIAGNOSTIC_CODES.INVALID_LANE_CONNECTION]: 'lane-connection',
  [DIAGNOSTIC_CODES.UNREACHABLE_ROAD]: 'reachability',
  [DIAGNOSTIC_CODES.INVALID_ONE_WAY]: 'one-way',
  [DIAGNOSTIC_CODES.VEHICLE_OFF_NETWORK]: 'vehicle',
  [DIAGNOSTIC_CODES.VEHICLE_WITHOUT_ROUTE]: 'vehicle',
  [DIAGNOSTIC_CODES.VEHICLE_PERMANENTLY_BLOCKED]: 'vehicle',
  [DIAGNOSTIC_CODES.INTERSECTION_BLOCKADE]: 'intersection',
  [DIAGNOSTIC_CODES.RAMP_BLOCKADE]: 'ramp',
  [DIAGNOSTIC_CODES.INVALID_LAYER_ASSIGNMENT]: 'layer',
  [DIAGNOSTIC_CODES.INVALID_PARKING_RESERVATION]: 'parking',
  ...GEOMETRY_CATEGORIES,
})

// Explizite, vollstaendige Zuordnung aller Validator-Codes auf Diagnose-Codes.
// Kein Validator-Befund darf still verschwinden. Die Phase-2C-1-Codes sind
// eigene diagnostische Codes und werden 1:1 abgebildet.
export const VALIDATOR_TO_DIAGNOSTIC = Object.freeze({
  [VALIDATION_CODE.DUPLICATE_ID]: DIAGNOSTIC_CODES.INVALID_LANE_CONNECTION,
  [VALIDATION_CODE.MISSING_FIELD]: DIAGNOSTIC_CODES.INVALID_LANE_CONNECTION,
  [VALIDATION_CODE.INVALID_LAYER]: DIAGNOSTIC_CODES.INVALID_LAYER_ASSIGNMENT,
  [VALIDATION_CODE.GEOMETRY_ERROR]: DIAGNOSTIC_CODES.INVALID_LANE_CONNECTION,
  [VALIDATION_CODE.INVALID_STOP_POSITION]: DIAGNOSTIC_CODES.INVALID_LANE_CONNECTION,
  [VALIDATION_CODE.WRONG_TRAVEL_DIRECTION]: DIAGNOSTIC_CODES.INVALID_ONE_WAY,
  [VALIDATION_CODE.ONE_WAY_VIOLATION]: DIAGNOSTIC_CODES.INVALID_ONE_WAY,
  [VALIDATION_CODE.LANE_COUNT_MISMATCH]: DIAGNOSTIC_CODES.INVALID_LANE_CONNECTION,
  [VALIDATION_CODE.INVALID_CONNECTION]: DIAGNOSTIC_CODES.INVALID_LANE_CONNECTION,
  [VALIDATION_CODE.INVALID_LANE_CHANGE]: DIAGNOSTIC_CODES.INVALID_LANE_CONNECTION,
  [VALIDATION_CODE.INVALID_LAYER_CONNECTION]: DIAGNOSTIC_CODES.INVALID_LAYER_ASSIGNMENT,
  [VALIDATION_CODE.LANE_LINK_MISMATCH]: DIAGNOSTIC_CODES.INVALID_LANE_CONNECTION,
  [VALIDATION_CODE.MISSING_PREDECESSOR]: DIAGNOSTIC_CODES.INVALID_LANE_CONNECTION,
  [VALIDATION_CODE.MISSING_SUCCESSOR]: DIAGNOSTIC_CODES.INVALID_LANE_CONNECTION,
  [VALIDATION_CODE.CONTRADICTORY_MANEUVER]: DIAGNOSTIC_CODES.INVALID_LANE_CONNECTION,
  [VALIDATION_CODE.UNREACHABLE_LANE]: DIAGNOSTIC_CODES.UNREACHABLE_ROAD,
  [VALIDATION_CODE.UNREACHABLE_INTERSECTION]: DIAGNOSTIC_CODES.UNREACHABLE_ROAD,
  [VALIDATION_CODE.INTERSECTION_CONFIGURATION]: DIAGNOSTIC_CODES.INVALID_LANE_CONNECTION,
  ...Object.fromEntries([...GEOMETRY_CODE_SET].map(code => [code, code])),
})

function classifyValidationEntry(code) {
  const mapped = VALIDATOR_TO_DIAGNOSTIC[code]
  if (mapped) return mapped
  // Unbekannte kuenftige Codes werden nach Schluesselwort eingeordnet und
  // andernfalls als Struktur-/Verbindungsfehler gemeldet (nie verworfen).
  if (/ONEWAY|ONE_WAY|WRONG_TRAVEL_DIRECTION|EINBAHN/i.test(code)) return DIAGNOSTIC_CODES.INVALID_ONE_WAY
  if (/LAYER|ELEVATION|EBENE|HEIGHT/i.test(code)) return DIAGNOSTIC_CODES.INVALID_LAYER_ASSIGNMENT
  if (/UNREACHABLE/i.test(code)) return DIAGNOSTIC_CODES.UNREACHABLE_ROAD
  return DIAGNOSTIC_CODES.INVALID_LANE_CONNECTION
}

function makeIssue(code, severity, fields = {}) {
  return {
    code,
    category: DIAGNOSTIC_CATEGORIES[code] || 'other',
    severity,
    message: fields.message || code,
    vehicleId: fields.vehicleId ?? null,
    laneId: fields.laneId ?? null,
    roadId: fields.roadId ?? null,
    nodeId: fields.nodeId ?? null,
    intersectionId: fields.intersectionId ?? null,
    garageId: fields.garageId ?? null,
    spotId: fields.spotId ?? null,
    position: fields.position || null,
    layer: fields.layer ?? null,
    reason: fields.reason || null,
    details: fields.details || {},
  }
}

function posOf(agent) {
  if (!agent?.position) return null
  const p = agent.position
  return { x: p.x, y: p.y ?? 0, z: p.z }
}

function getNetwork(sim, options) {
  return options.network || sim?.network || sim?.city?.network || sim?.city || null
}

function getValidation(sim, network) {
  if (!network) return null
  if (sim?.validation) return sim.validation
  if (network.validation) return network.validation
  if (sim) {
    if (sim._diagnosticsValidation !== undefined) return sim._diagnosticsValidation
    try {
      sim._diagnosticsValidation = validateNetwork(network)
      return sim._diagnosticsValidation
    } catch {
      return null
    }
  }
  try {
    return validateNetwork(network)
  } catch {
    return null
  }
}

function buildLaneLookup(network, graph) {
  if (graph?.laneById) return graph.laneById
  if (network?.lanes instanceof Map) return network.lanes
  if (Array.isArray(network?.lanes)) return new Map(network.lanes.map(l => [l.id, l]))
  return new Map()
}

function buildRoadLookup(network, graph) {
  if (graph?.roadById) return graph.roadById
  if (network?.roads instanceof Map) return network.roads
  if (Array.isArray(network?.roads)) return new Map(network.roads.map(r => [r.id, r]))
  return new Map()
}

function buildNodeLookup(network) {
  if (network?.nodes instanceof Map) return network.nodes
  if (Array.isArray(network?.nodes)) return new Map(network.nodes.map(n => [n.id, n]))
  return new Map()
}

// 1) Ungueltige Spurverbindungen + Ebenen-/Einbahnfehler aus dem Validator.
function collectNetworkIssues(issues, sim, options, ctx) {
  const { network, validation, laneById, roadById, nodeById, connById, graph } = ctx
  if (validation) {
    const valIssues = [
      ...((validation.issues || []).map(raw => ({ raw, severity: raw.severity || 'error' }))),
      ...((validation.errors || []).map(raw => ({ raw, severity: 'error' }))),
      ...((validation.warnings || []).map(raw => ({ raw, severity: raw.severity || 'warning' }))),
    ]
    const seenRaw = new Set()
    for (const entry of valIssues) {
      const raw = entry.raw
      if (!raw || seenRaw.has(raw)) continue
      seenRaw.add(raw)
      const code = String(raw.code || raw.type || '')
      const msg = raw.message || code
      let laneId = raw.laneId || null
      let roadId = raw.roadId || null
      let nodeId = raw.nodeId || null
      let intersectionId = raw.intersectionId || null
      let layer = raw.layer ?? null
      let position = raw.position || null
      const entityType = raw.entityType || raw.subjectType || null
      const entityId = raw.entityId || raw.subjectId || null
      if (entityType === 'lane' && entityId) laneId = laneId || entityId
      else if (entityType === 'road' && entityId) roadId = roadId || entityId
      else if (entityType === 'node' && entityId) nodeId = nodeId || entityId
      else if (entityType === 'intersection' && entityId) intersectionId = intersectionId || entityId
      else if (entityType === 'connection' && entityId) {
        const conn = connById?.get(entityId)
        if (conn) {
          laneId = laneId || conn.fromLaneId || null
          intersectionId = intersectionId || conn.intersectionId || null
          laneId = laneId || conn.toLaneId || null
        }
      } else if (entityId) {
        if (laneById.has(entityId)) laneId = laneId || entityId
        else if (roadById.has(entityId)) roadId = roadId || entityId
        else if (nodeById.has(entityId)) nodeId = nodeId || entityId
        else if (network?.intersections instanceof Map && network.intersections.has(entityId)) intersectionId = intersectionId || entityId
      }
      const lane = laneId ? laneById.get(laneId) || null : null
      if (!roadId && lane) roadId = lane.roadId || null
      if (!laneId && roadId) {
        const road = roadById.get(roadId)
        if (road && Array.isArray(road.laneIds) && road.laneIds.length) laneId = road.laneIds[0]
      }
      const road = roadId ? roadById.get(roadId) || null : null
      if (!nodeId) {
        if (entityType === 'node' && entityId) nodeId = entityId
        else if (road) nodeId = road.startNodeId || road.endNodeId || null
      }
      if (!intersectionId && network?.intersections instanceof Map && nodeId) {
        const n = network.nodes instanceof Map ? network.nodes.get(nodeId) : null
        if (n?.intersectionId) intersectionId = n.intersectionId
      }
      const refLane = lane || (roadId && roadById.get(roadId) ? laneById.get(roadById.get(roadId).laneIds?.[0]) : null)
      if (layer === null && refLane) layer = refLane.layer ?? null
      if (!position) {
        if (refLane?.start) position = { x: refLane.start.x, y: refLane.startY ?? 0, z: refLane.start.z }
        else if (network?.intersections instanceof Map && intersectionId) {
          const ix = network.intersections.get(intersectionId)
          if (ix && Number.isFinite(ix.x)) position = { x: ix.x, y: ix.layer ?? 0, z: ix.z }
        }
      }
      const diagCode = classifyValidationEntry(code)
      let severity
      if (GEOMETRY_CODE_SET.has(diagCode)) {
        severity = entry.severity === 'info' || entry.severity === 'warning' || entry.severity === 'error'
          ? entry.severity
          : 'warning'
      } else {
        severity = diagCode === DIAGNOSTIC_CODES.UNREACHABLE_ROAD
          ? (entry.severity === 'error' ? 'error' : 'warning')
          : (entry.severity === 'warning' ? 'warning' : 'error')
      }
      issues.push(makeIssue(diagCode, severity, {
        message: msg, laneId, roadId, nodeId, intersectionId, position, layer,
        reason: raw.reason || code || 'validator',
        details: {
          validationCode: code, entityType, entityId, raw,
          ...(raw.details && typeof raw.details === 'object' ? raw.details : {}),
        },
      }))
    }
  }

  // Zusaetzliche eigene Pruefungen fuer Einbahnstrassen (auch ohne Validatorbefund).
  for (const road of roadById.values()) {
    if (!road || !road.oneWay) continue
    const laneIds = road.laneIds || []
    const lanes = laneIds.map(id => laneById.get(id)).filter(Boolean)
    if (!lanes.length) {
      issues.push(makeIssue(DIAGNOSTIC_CODES.INVALID_ONE_WAY, 'error', {
        message: 'Einbahnstrasse "' + road.id + '" hat keine Fahrspuren',
        roadId: road.id,
        nodeId: road.startNodeId || road.endNodeId || null,
        layer: road.layer ?? null,
        reason: 'oneWayWithoutLanes',
        details: { laneIds },
      }))
      continue
    }
    for (const lane of lanes) {
      if (lane.travel !== 'forward') {
        issues.push(makeIssue(DIAGNOSTIC_CODES.INVALID_ONE_WAY, 'error', {
          message: 'Einbahnstrasse "' + road.id + '" enthaelt rueckwaerts gerichtete Spur "' + lane.id + '"',
          roadId: road.id, laneId: lane.id,
          nodeId: lane.travel === 'reverse' ? road.endNodeId : road.startNodeId,
          position: lane.start ? { x: lane.start.x, y: lane.startY ?? 0, z: lane.start.z } : null,
          layer: lane.layer ?? road.layer ?? null,
          reason: 'reverseLaneOnOneWay',
          details: { travel: lane.travel },
        }))
      }
      let ended = lane
      let guard = 0
      while (ended && guard++ < lanes.length + 2) {
        const nextIds = [...(ended.successors || [])]
        if (!nextIds.length) break
        let next = null
        for (const id of nextIds) {
          const cand = laneById.get(id)
          if (cand && cand.roadId === road.id) { next = cand; break }
        }
        ended = next
      }
      if (ended && (ended.successors || []).length) {
        const external = ended.successors.filter(id => {
          const l = laneById.get(id)
          return l && l.roadId !== road.id && l.roadId
        })
        if (external.length) {
          issues.push(makeIssue(DIAGNOSTIC_CODES.INVALID_ONE_WAY, 'error', {
            message: 'Einbahnstrasse "' + road.id + '" zweigt an Spur "' + ended.id + '" unerwartet in andere Strasse ab',
            roadId: road.id, laneId: ended.id,
            nodeId: ended.travel === 'reverse' ? road.endNodeId : road.startNodeId,
            position: ended.end ? { x: ended.end.x, y: ended.endY ?? 0, z: ended.end.z } : null,
            layer: ended.layer ?? road.layer ?? null,
            reason: 'oneWayLaneSplits',
            details: { successorIds: external },
          }))
        }
      }
    }
    // Gegenrichtung: bei Einbahn darf kein Nachfolger auf dieselbe Strasse zurueckfuehren.
    const roadLaneSet = new Set(lanes.map(l => l.id))
    for (const lane of lanes) {
      for (const nextId of lane.successors || []) {
        const next = laneById.get(nextId)
        if (next && next.roadId === road.id && (next.travel === 'reverse' || lane.travel === 'reverse')) {
          issues.push(makeIssue(DIAGNOSTIC_CODES.INVALID_ONE_WAY, 'error', {
            message: 'Einbahnstrasse "' + road.id + '" verbindet gegenlaeufige Spuren "' + lane.id + '" -> "' + next.id + '"',
            roadId: road.id, laneId: lane.id,
            nodeId: road.endNodeId || null,
            position: lane.end ? { x: lane.end.x, y: lane.endY ?? 0, z: lane.end.z } : null,
            layer: lane.layer ?? road.layer ?? null,
            reason: 'oppositeDirectionLink',
            details: { successorId: next.id, laneIds: [...roadLaneSet] },
          }))
        }
      }
    }
  }

  // 2) Ebenenzuordnung: Strasse/Spur/Kreuzung/Rampe.
  for (const lane of laneById.values()) {
    const road = roadById.get(lane.roadId)
    if (road && (road.layer ?? 0) !== (lane.layer ?? 0)) {
      issues.push(makeIssue(DIAGNOSTIC_CODES.INVALID_LAYER_ASSIGNMENT, 'error', {
        message: 'Spur "' + lane.id + '" liegt auf Ebene ' + (lane.layer ?? 0) + ', ihre Strasse "' + road.id + '" auf Ebene ' + (road.layer ?? 0),
        laneId: lane.id, roadId: road.id,
        nodeId: lane.travel === 'reverse' ? road.endNodeId : road.startNodeId,
        position: lane.start ? { x: lane.start.x, y: lane.startY ?? 0, z: lane.start.z } : null,
        layer: lane.layer ?? null,
        reason: 'laneRoadLayerMismatch',
        details: { laneLayer: lane.layer ?? 0, roadLayer: road.layer ?? 0 },
      }))
    }
    if (lane.isInternal && lane.intersectionId && network?.intersections instanceof Map) {
      const ix = network.intersections.get(lane.intersectionId)
      if (ix && (ix.layer ?? 0) !== (lane.layer ?? 0)) {
        issues.push(makeIssue(DIAGNOSTIC_CODES.INVALID_LAYER_ASSIGNMENT, 'error', {
          message: 'Interne Spur "' + lane.id + '" (Ebene ' + (lane.layer ?? 0) + ') passt nicht zur Kreuzung "' + ix.id + '" (Ebene ' + (ix.layer ?? 0) + ')',
          laneId: lane.id, roadId: lane.roadId || null, intersectionId: ix.id, nodeId: ix.nodeId || null,
          position: lane.start ? { x: lane.start.x, y: lane.startY ?? 0, z: lane.start.z } : null,
          layer: lane.layer ?? null, reason: 'internalLaneLayerMismatch',
          details: { laneLayer: lane.layer ?? 0, intersectionLayer: ix.layer ?? 0 },
        }))
      }
    }
    if (lane.type === 'ramp' && road && road.type && !/ramp/i.test(road.type)) {
      issues.push(makeIssue(DIAGNOSTIC_CODES.INVALID_LAYER_ASSIGNMENT, 'warning', {
        message: 'Rampenspur "' + lane.id + '" gehoert zu Strasse "' + road.id + '" mit Typ "' + road.type + '"',
        laneId: lane.id, roadId: road.id,
        nodeId: lane.travel === 'reverse' ? road.endNodeId : road.startNodeId,
        position: lane.start ? { x: lane.start.x, y: lane.startY ?? 0, z: lane.start.z } : null,
        layer: lane.layer ?? null, reason: 'rampLaneOnNonRampRoad',
        details: { roadType: road.type, laneType: lane.type },
      }))
    }
    if (lane.type === 'ramp' && Number.isFinite(lane.startY) && Number.isFinite(lane.endY)) {
      const roadRampLanes = road ? (road.laneIds || []).map(id => laneById.get(id)).filter(l => l && l.type === 'ramp') : [lane]
      const roadHasSlope = roadRampLanes.length > 1 && roadRampLanes.some(l => Math.abs((l.endY ?? 0) - (l.startY ?? 0)) >= 0.05)
      const rise = Math.abs((lane.endY ?? 0) - (lane.startY ?? 0))
      const drop = (lane.startY ?? 0) < -12 && (road?.layer ?? 0) > -1
      if (rise < 0.05 && !drop && !roadHasSlope) {
        issues.push(makeIssue(DIAGNOSTIC_CODES.INVALID_LAYER_ASSIGNMENT, 'warning', {
          message: 'Rampenspur "' + lane.id + '" hat keine Hoehendifferenz (startY=' + lane.startY + ', endY=' + lane.endY + ')',
          laneId: lane.id, roadId: lane.roadId || null,
          position: lane.start ? { x: lane.start.x, y: lane.startY ?? 0, z: lane.start.z } : null,
          layer: lane.layer ?? null, reason: 'rampWithoutHeightChange',
          details: { startY: lane.startY, endY: lane.endY },
        }))
      }
    }
  }
  if (network?.intersections instanceof Map) {
    for (const ix of network.intersections.values()) {
      if (!ix) continue
      if (ix.layer !== undefined && ix.layer !== null && (!Number.isFinite(ix.layer) || ix.layer < 0)) {
        issues.push(makeIssue(DIAGNOSTIC_CODES.INVALID_LAYER_ASSIGNMENT, 'error', {
          message: 'Kreuzung "' + ix.id + '" hat ungueltige Ebene ' + ix.layer,
          intersectionId: ix.id, nodeId: ix.nodeId || null,
          position: ix.x !== undefined ? { x: ix.x, y: ix.layer, z: ix.z } : null,
          layer: ix.layer, reason: 'invalidIntersectionLayer',
        }))
      }
      if (ix.layer !== undefined && ix.layer !== null && Number.isFinite(ix.x) && Number.isFinite(ix.z) &&
          Array.isArray(ix.internalLaneIds)) {
        for (const lid of ix.internalLaneIds) {
          const lane = laneById.get(lid)
          if (!lane) continue
          if (lane.intersectionId && lane.intersectionId !== ix.id) {
            issues.push(makeIssue(DIAGNOSTIC_CODES.INVALID_LAYER_ASSIGNMENT, 'error', {
              message: 'Interne Spur "' + lid + '" verweist auf Kreuzung "' + lane.intersectionId + '" statt "' + ix.id + '"',
              laneId: lid, intersectionId: ix.id, nodeId: ix.nodeId || null,
              position: lane.start ? { x: lane.start.x, y: lane.startY ?? 0, z: lane.start.z } : null,
              layer: lane.layer ?? null, reason: 'internalLaneWrongIntersection',
              details: { expectedIntersectionId: ix.id, actualIntersectionId: lane.intersectionId },
            }))
          }
        }
      }
    }
  }
  for (const road of roadById.values()) {
    if (!road || !Number.isFinite(road.layer) || road.layer === 0) continue
    if (road.layer < 0 && road.type && /ramp/i.test(road.type) && !(road.laneIds || []).length) {
      issues.push(makeIssue(DIAGNOSTIC_CODES.INVALID_LAYER_ASSIGNMENT, 'warning', {
        message: 'Unterirdische Rampe "' + road.id + '" hat keine Spuren',
        roadId: road.id, nodeId: road.startNodeId || null, layer: road.layer, reason: 'undergroundRampWithoutLanes',
      }))
    }
  }

  // 3) Nicht erreichbare Strassen (Graph-Erreichbarkeit + gerichtete Analyse).
  if (graph && (graph.reachableSet instanceof Set || typeof graph.getReachableLaneIds === 'function' || graph.reachable instanceof Set)) {
    let reachable = null
    if (graph.reachableSet instanceof Set) reachable = graph.reachableSet
    else if (typeof graph.getReachableLaneIds === 'function') reachable = new Set(graph.getReachableLaneIds())
    else if (graph.reachable instanceof Set) reachable = graph.reachable
    if (reachable) {
      for (const road of roadById.values()) {
        if (!road) continue
        const laneIds = (road.laneIds || []).filter(id => laneById.has(id))
        if (!laneIds.length) continue
        const anyReachable = laneIds.some(id => reachable.has(id))
        const allReachable = laneIds.every(id => reachable.has(id))
        if (!anyReachable) {
          issues.push(makeIssue(DIAGNOSTIC_CODES.UNREACHABLE_ROAD, 'warning', {
            message: 'Strasse "' + road.id + '" ist vom Startnetz aus nicht erreichbar',
            roadId: road.id, nodeId: road.startNodeId || road.endNodeId || null,
            laneId: laneIds[0], layer: road.layer ?? 0, reason: 'noReachableLane',
            details: { laneIds, reachableCount: 0 },
          }))
        } else if (!allReachable) {
          const unreachableLanes = laneIds.filter(id => !reachable.has(id))
          const roadIsSpecial = (road.layer ?? 0) !== 0 || ['ramp', 'parking', 'access'].includes(road.type)
          const connectedUnreachable = unreachableLanes.filter(id => {
            const l = laneById.get(id)
            return l && ((l.predecessors || []).length > 0 || (l.successors || []).length > 0)
          })
          // Reine Schau-/Ramperueckrichtungs-Spuren ohne Anschluss sind kein
          // Netzfehler; gemeldet wird nur echte Teil-Erreichbarkeit mit Anbindung.
          if (!roadIsSpecial && connectedUnreachable.length > 0) {
            issues.push(makeIssue(DIAGNOSTIC_CODES.UNREACHABLE_ROAD, 'warning', {
              message: 'Strasse "' + road.id + '" ist nur teilweise erreichbar (' + (laneIds.length - unreachableLanes.length) + '/' + laneIds.length + ' Spuren)',
              roadId: road.id, nodeId: road.startNodeId || road.endNodeId || null,
              laneId: connectedUnreachable[0],
              layer: road.layer ?? 0, reason: 'partiallyReachable',
              details: { laneIds, unreachableLaneIds: unreachableLanes },
            }))
          }
        }
      }
    }
  } else if (network) {
    // Fallback ohne Graph: gerichtete BFS ueber Verbindungen.
    const lanes = [...laneById.values()]
    const out = new Map()
    const conns = network.connections instanceof Map ? [...network.connections.values()]
      : (Array.isArray(network.connections) ? network.connections : [])
    for (const c of conns) {
      if (!c || c.kind === 'laneChange') continue
      let list = out.get(c.fromLaneId)
      if (!list) { list = []; out.set(c.fromLaneId, list) }
      list.push(c.toLaneId)
    }
    const starts = lanes.filter(l => !l.isInternal && (l.predecessors || []).length === 0)
      .map(l => l.id)
    const reachable = new Set(starts)
    const queue = [...starts]
    for (let qi = 0; qi < queue.length; qi++) {
      const id = queue[qi]
      for (const next of out.get(id) || []) {
        if (reachable.has(next)) continue
        reachable.add(next)
        queue.push(next)
      }
    }
    for (const road of roadById.values()) {
      if (!road) continue
      const laneIds = (road.laneIds || []).filter(id => laneById.has(id))
      if (!laneIds.length) continue
      if (!laneIds.some(id => reachable.has(id))) {
        issues.push(makeIssue(DIAGNOSTIC_CODES.UNREACHABLE_ROAD, 'warning', {
          message: 'Strasse "' + road.id + '" ist ohne erreichbare Startspur',
          roadId: road.id, nodeId: road.startNodeId || road.endNodeId || null,
          laneId: laneIds[0], layer: road.layer ?? 0, reason: 'noReachableLane',
          details: { laneIds, reachableCount: 0 },
        }))
      }
    }
  }
}

// 4) Fahrzeuge ausserhalb des Netzes / ohne Route / dauerhaft blockiert.
function collectVehicleIssues(issues, sim, options, ctx) {
  const { graph, laneById, roadById, time, deadlockAnalysis } = ctx
  const agents = Array.isArray(sim?.agents) ? sim.agents : []
  const blockedThreshold = options.blockedThreshold ?? sim?.options?.blockedGiveUpTime ?? 20
  const deadlockVehicles = new Set()
  for (const d of deadlockAnalysis?.realDeadlocks || []) {
    for (const id of d.vehicleIds || []) deadlockVehicles.add(id)
    if (d.vehicleId) deadlockVehicles.add(d.vehicleId)
  }
  for (const agent of agents) {
    if (!agent || agent._recycleNow) continue
    const lane = graph?.getLane ? graph.getLane(agent.laneId) : (agent.laneId ? laneById.get(agent.laneId) : null)
    const roadId = lane?.roadId || null
    const road = roadId ? roadById.get(roadId) : null
    const nodeId = road ? (lane?.travel === 'reverse' ? road.endNodeId : road.startNodeId) || null : null
    const position = posOf(agent)
    let offReason = null
    if (!agent.laneId || !lane) offReason = 'unknownLane'
    else if (!Number.isFinite(agent.position?.x) || !Number.isFinite(agent.position?.z)) offReason = 'invalidPosition'
    else if (!Number.isFinite(agent.s)) offReason = 'invalidS'
    else if (Number.isFinite(lane.length) && (agent.s < -0.75 || agent.s > lane.length + 0.75) &&
             !agent.laneChange && !(agent.parkingTimer > 0) && !agent.insideIntersectionId) offReason = 'sOutOfRange'
    else if (agent.layer !== undefined && agent.layer !== null && lane.layer !== undefined && agent.layer !== lane.layer && !agent.laneChange) offReason = 'layerMismatch'
    let dist2 = 0
    if (lane && Number.isFinite(lane.start?.x) && Number.isFinite(lane.end?.x) && agent.position && offReason !== 'invalidPosition') {
      const px0 = agent.position.x
      const pz0 = agent.position.z
      let best = Infinity
      const poly = Array.isArray(lane.polyline) && lane.polyline.length >= 2 ? lane.polyline : null
      if (poly) {
        // Gekruemmte Spuren (Rampen, Kreuzungsboegen): Abstand zur Polylinie.
        for (let pi = 0; pi < poly.length - 1; pi++) {
          const a = poly[pi]
          const b = poly[pi + 1]
          const dx = b.x - a.x
          const dz = b.z - a.z
          const len2 = Math.max(1e-9, dx * dx + dz * dz)
          const t = Math.max(0, Math.min(1, ((px0 - a.x) * dx + (pz0 - a.z) * dz) / len2))
          const ex = px0 - (a.x + dx * t)
          const ez = pz0 - (a.z + dz * t)
          const d2 = ex * ex + ez * ez
          if (d2 < best) best = d2
        }
      } else {
        const dx = lane.end.x - lane.start.x
        const dz = lane.end.z - lane.start.z
        const len2 = Math.max(1e-6, dx * dx + dz * dz)
        const t = Math.max(0, Math.min(1, ((px0 - lane.start.x) * dx + (pz0 - lane.start.z) * dz) / len2))
        const ex = px0 - (lane.start.x + dx * t)
        const ez = pz0 - (lane.start.z + dz * t)
        best = ex * ex + ez * ez
      }
      dist2 = Number.isFinite(best) ? best : 0
      const tolerance = Math.max(6, (lane.width || 3.5) * 2.2) + (agent.laneChange ? 8 : 0) + (road?.type === 'intersection' ? 6 : 0)
      if (!offReason && dist2 > tolerance * tolerance) offReason = 'lateralDeviation'
    }
    if (offReason) {
      issues.push(makeIssue(DIAGNOSTIC_CODES.VEHICLE_OFF_NETWORK, 'error', {
        message: 'Fahrzeug "' + agent.id + '" befindet sich ausserhalb des Strassennetzes (' + offReason + ')' +
          (agent.laneId ? ' auf Spur ' + agent.laneId : ' ohne Spur') + (nodeId ? ', Knoten ' + nodeId : ''),
        vehicleId: agent.id, laneId: agent.laneId || null, roadId, nodeId,
        position, layer: agent.layer ?? lane?.layer ?? null,
        reason: offReason,
        details: {
          laneLength: lane?.length ?? null, s: agent.s ?? null, lateralDistance: Math.sqrt(dist2),
          expectedLayer: lane?.layer ?? null, state: agent.state || null,
        },
      }))
    }

    const goalLaneId = agent.destination?.laneId || agent.route?.goalLaneId || null
    const routeEmpty = !agent.route || !Array.isArray(agent.route.laneIds) || agent.route.laneIds.length === 0
    const routeGoalMissing = goalLaneId && agent.route?.laneIds?.length && agent.route.laneIds[agent.route.laneIds.length - 1] !== goalLaneId
    const routeLanesInvalid = agent.route?.laneIds?.some(id => !laneById.has(id) && !(graph?.getLane && graph.getLane(id)))
    if ((routeEmpty && agent.destination) || routeGoalMissing || routeLanesInvalid) {
      const reason = routeEmpty ? 'emptyRoute' : routeGoalMissing ? 'routeGoalMismatch' : 'routeContainsUnknownLane'
      issues.push(makeIssue(DIAGNOSTIC_CODES.VEHICLE_WITHOUT_ROUTE, 'error', {
        message: 'Fahrzeug "' + agent.id + '" hat keine gueltige Route (' + reason + ')' +
          (agent.laneId ? ', Spur ' + agent.laneId : '') + (nodeId ? ', Knoten ' + nodeId : ''),
        vehicleId: agent.id, laneId: agent.laneId || null, roadId, nodeId, position,
        layer: agent.layer ?? lane?.layer ?? null, reason,
        details: {
          destinationLaneId: goalLaneId,
          routeLaneCount: Array.isArray(agent.route?.laneIds) ? agent.route.laneIds.length : 0,
          routeGoalLaneId: agent.route?.goalLaneId ?? null,
          state: agent.state || null, stopReason: agent.stopReason || null,
        },
      }))
    }

    const waitTime = Math.max(agent.stuckTime || 0, agent.blockedTime || 0, agent.waitTime || 0)
    const parked = agent.state === 'parking' || agent.parkingTimer > 0
    if (!parked && waitTime >= blockedThreshold && (deadlockVehicles.has(agent.id) || agent.blockedFlag)) {
      issues.push(makeIssue(DIAGNOSTIC_CODES.VEHICLE_PERMANENTLY_BLOCKED, 'error', {
        message: 'Fahrzeug "' + agent.id + '" ist dauerhaft blockiert (' + waitTime.toFixed(1) + ' s, ' +
          (agent.blockedReason || agent.stopReason || 'unbekannt') + ')' +
          (agent.laneId ? ' auf Spur ' + agent.laneId : '') + (nodeId ? ', Knoten ' + nodeId : ''),
        vehicleId: agent.id, laneId: agent.laneId || null, roadId, nodeId, position,
        layer: agent.layer ?? lane?.layer ?? null,
        reason: agent.blockedReason || agent.stopReason || 'blocked',
        details: {
          waitTime, speed: agent.speed ?? 0, state: agent.state || null,
          blockedBy: Array.isArray(agent.blockedBy) ? [...agent.blockedBy] : [],
          waitingFor: Array.isArray(agent.waitingFor) ? [...agent.waitingFor] : [],
          deadlock: deadlockVehicles.has(agent.id),
        },
      }))
    }
  }
}

// 5) Kreuzungsblockaden, Rampenblockaden, Parkplatzreservierungen.
function collectSystemIssues(issues, sim, options, ctx) {
  const { controller, parking, graph, laneById, roadById, network, time, deadlockAnalysis } = ctx
  const blockedGiveUp = options.blockedThreshold ?? sim?.options?.blockedGiveUpTime ?? 20

  // Kreuzungsblockaden: ueberlange Reservierungen oder Deadlock-Kreuzungen.
  const reportedIx = new Set()
  if (controller) {
    const maxInside = controller.options?.maxInsideTime ?? 12
    const occTimeout = controller.options?.occupancyTimeout ?? 10
    if (controller.reservations instanceof Map) {
      for (const res of controller.reservations.values()) {
        const hasInside = res.insideSince !== null && res.insideSince !== undefined
        const age = hasInside ? Math.max(0, time - res.insideSince) : Math.max(0, time - (res.grantedAt ?? time))
        // Nur stehende Fahrzeuge sind eine Blockade. Ein Fahrzeug, das eine
        // grosse Kreuzung (z. B. Kreisverkehr) langsam aber stetig durchfaehrt,
        // haelt die Reservierung legitim laenger als occupancyTimeout.
        const lastProgress = res.lastProgressTime ?? res.insideSince ?? res.grantedAt ?? time
        const stalledFor = Math.max(0, time - lastProgress)
        if (hasInside && stalledFor >= occTimeout && !reportedIx.has('res:' + res.vehicleId)) {
          const agent = sim?.agents ? sim.agents.find(a => a.id === res.vehicleId) : null
          const lane = laneById.get(res.inLaneId) || (res.inLaneId && graph?.getLane ? graph.getLane(res.inLaneId) : null)
          const road = lane ? roadById.get(lane.roadId) : null
          const rec = controller.getIntersectionRecord ? controller.getIntersectionRecord(res.intersectionId) : null
          const lanePos = lane?.stopPosition || lane?.start || null
          const position = posOf(agent) || (lanePos ? { x: lanePos.x, y: lane?.endY ?? lane?.startY ?? (lane?.layer ?? 0) * 5, z: lanePos.z } : null)
          reportedIx.add('res:' + res.vehicleId)
          issues.push(makeIssue(DIAGNOSTIC_CODES.INTERSECTION_BLOCKADE, 'error', {
            message: 'Kreuzung "' + res.intersectionId + '" wird von Fahrzeug "' + res.vehicleId + '" seit ' + stalledFor.toFixed(1) + ' s blockiert' +
              (rec?.intersection?.nodeId ? ' (Knoten ' + rec.intersection.nodeId + ')' : ''),
            vehicleId: res.vehicleId, laneId: res.inLaneId || agent?.laneId || null,
            roadId: lane?.roadId || road?.id || null, intersectionId: res.intersectionId,
            nodeId: rec?.intersection?.nodeId || rec?.nodeId || (road ? road.startNodeId || road.endNodeId : null),
            position, layer: agent?.layer ?? lane?.layer ?? rec?.layer ?? null,
            reason: 'reservationHeldTooLong',
            details: {
              insideSince: res.insideSince, age, stalledFor, maxInsideTime: maxInside, blockedReported: !!res.blockedReported,
              occupancyTimeout: occTimeout, exitLaneId: res.plan?.exitLaneId ?? null,
            },
          }))
        }
      }
    }
    if (controller.waiting instanceof Map) {
      const backlogTime = options.intersectionBacklogTime ?? Math.max(6, (controller.options?.fairnessTime ?? 6) * 1.5)
      const byIx = new Map()
      for (const waiter of controller.waiting.values()) {
        if (!waiter || waiter.reason === 'signalRed' || waiter.reason === 'signalYellow') continue
        const age = Math.max(0, time - waiter.since)
        if (age < backlogTime) continue
        const ixId = waiter.intersectionId || waiter.plan?.intersectionId || null
        if (!ixId) continue
        let g = byIx.get(ixId)
        if (!g) { g = { ixId, waiters: [], oldest: 0, reasons: new Set(), exitLanes: new Set(), maxInside: 0 }; byIx.set(ixId, g) }
        g.waiters.push(waiter)
        g.oldest = Math.max(g.oldest, age)
        g.reasons.add(waiter.reason || 'unknown')
        if (waiter.plan?.exitLaneId) g.exitLanes.add(waiter.plan.exitLaneId)
      }
      for (const g of byIx.values()) {
        const rec = controller.getIntersectionRecord ? controller.getIntersectionRecord(g.ixId) : null
        if (reportedIx.has(g.ixId)) continue
        reportedIx.add(g.ixId)
        const first = g.waiters[0]
        const agent = sim?.agents ? sim.agents.find(a => a.id === first.vehicleId) : null
        const lane = laneById.get(first.laneId) || (first.laneId && graph?.getLane ? graph.getLane(first.laneId) : null)
        const road = lane ? roadById.get(lane.roadId) : null
        const lanePos = lane?.stopPosition || lane?.start || null
        const position = posOf(agent) || (lanePos ? { x: lanePos.x, y: lane?.endY ?? lane?.startY ?? (lane?.layer ?? 0) * 5, z: lanePos.z } : null)
        issues.push(makeIssue(DIAGNOSTIC_CODES.INTERSECTION_BLOCKADE, 'error', {
          message: 'Kreuzung "' + g.ixId + '" dauerhaft rueckgestaut: ' + g.waiters.length + ' Fahrzeuge warten bis zu ' + g.oldest.toFixed(1) + ' s (' + [...g.reasons].join(', ') + ')' +
            (rec?.intersection?.nodeId ? ', Knoten ' + rec.intersection.nodeId : ''),
          vehicleId: first.vehicleId, laneId: first.laneId || agent?.laneId || null,
          roadId: lane?.roadId || road?.id || null, intersectionId: g.ixId,
          nodeId: rec?.intersection?.nodeId || rec?.nodeId || (road ? road.startNodeId || road.endNodeId : null),
          position, layer: agent?.layer ?? lane?.layer ?? rec?.layer ?? null,
          reason: 'waitingBacklog',
          details: {
            waitTime: g.oldest, waiters: g.waiters.map(w => ({ vehicleId: w.vehicleId, laneId: w.laneId, reason: w.reason, since: w.since, age: Math.max(0, time - w.since) })),
            exitLaneIds: [...g.exitLanes], backlogTime,
          },
        }))
      }
    }
  }
  for (const d of deadlockAnalysis?.realDeadlocks || []) {
    if (d.type !== 'intersectionBacklog' || !d.intersectionId) continue
    if (reportedIx.has(d.intersectionId)) continue
    reportedIx.add(d.intersectionId)
    issues.push(makeIssue(DIAGNOSTIC_CODES.INTERSECTION_BLOCKADE, 'error', {
      message: d.reason || ('Kreuzung "' + d.intersectionId + '" dauerhaft blockiert'),
      vehicleId: d.vehicleIds?.[0] || null, laneId: d.vehicles?.[0]?.laneId || null,
      intersectionId: d.intersectionId, nodeId: d.nodeId || null,
      position: d.vehicles?.[0]?.position || null, layer: d.layer ?? null,
      reason: 'deadlockAnalysis',
      details: { vehicleIds: d.vehicleIds || [], waitingVehicleIds: d.waitingVehicleIds || [], heldReservationVehicleIds: d.heldReservationVehicleIds || [], waitTime: d.waitTime ?? 0, reasons: d.reasons || [] },
    }))
  }

  // Rampenblockaden: Deadlock-Analyse + direkte Pruefung stehender Fahrzeuge auf Rampen.
  const rampBlockTime = options.rampBlockTime ?? Math.max(4, (sim?.options?.blockedThreshold ?? 4) * 1.5)
  const reportedRamps = new Set()
  for (const d of deadlockAnalysis?.realDeadlocks || []) {
    if (d.type !== 'rampBlock') continue
    const lane = laneById.get(d.rampLaneId) || (graph?.getLane ? graph.getLane(d.rampLaneId) : null)
    const first = d.vehicles?.[0] || null
    reportedRamps.add(d.rampLaneId)
    issues.push(makeIssue(DIAGNOSTIC_CODES.RAMP_BLOCKADE, 'error', {
      message: d.reason || ('Rampe "' + d.rampLaneId + '" blockiert'),
      vehicleId: d.stoppedVehicleIds?.[0] || first?.vehicleId || d.vehicleIds?.[0] || null,
      laneId: d.rampLaneId, roadId: d.roadId || lane?.roadId || null, nodeId: first?.nodeId || null,
      position: first?.position || null, layer: d.fromLayer ?? lane?.layer ?? null,
      reason: 'rampBlocked',
      details: {
        rampLaneId: d.rampLaneId, fromLaneId: d.fromLaneId || lane?.fromLaneId || null,
        fromLayer: d.fromLayer ?? null, toLayer: d.toLayer ?? null,
        stoppedVehicleIds: d.stoppedVehicleIds || [], waitingVehicleIds: d.waitingVehicleIds || [],
        blockerIds: d.blockerIds || [], waitTime: d.waitTime ?? 0,
      },
    }))
  }
  if (graph?.laneById) {
    for (const lane of graph.laneById.values()) {
      if (!lane || lane.type !== 'ramp' || reportedRamps.has(lane.id)) continue
      const onRamp = (sim?.agents || []).filter(a => a && !a._recycleNow && a.laneId === lane.id && (a.speed ?? 0) < 0.5 &&
        Math.max(a.stuckTime || 0, a.blockedTime || 0, a.waitTime || 0) >= rampBlockTime)
      if (!onRamp.length) continue
      const road = roadById.get(lane.roadId)
      reportedRamps.add(lane.id)
      issues.push(makeIssue(DIAGNOSTIC_CODES.RAMP_BLOCKADE, 'error', {
        message: 'Rampe "' + lane.id + '" wird von ' + onRamp.length + ' stehenden Fahrzeugen blockiert (Ebene ' + (lane.layer ?? 0) + ')',
        vehicleId: onRamp[0].id, laneId: lane.id, roadId: lane.roadId || null,
        nodeId: road ? (lane.travel === 'reverse' ? road.endNodeId : road.startNodeId) || null : null,
        position: posOf(onRamp[0]), layer: lane.layer ?? 0, reason: 'rampBlocked',
        details: {
          rampLaneId: lane.id, fromLaneId: lane.fromLaneId ?? null, fromLayer: lane.layer ?? 0,
          stoppedVehicleIds: onRamp.map(a => a.id),
          waitingVehicleIds: (sim?.agents || []).filter(a => a && a.stopReason === 'rampBlocked' && a.laneId === lane.fromLaneId).map(a => a.id),
          waitTime: Math.max(...onRamp.map(a => Math.max(a.stuckTime || 0, a.blockedTime || 0, a.waitTime || 0))),
        },
      }))
    }
  }

  // Ungueltige Parkplatzreservierungen.
  if (parking) {
    const spots = parking._spots instanceof Map ? parking._spots : (parking.spots instanceof Map ? parking.spots : null)
    const byVehicle = parking._byVehicle instanceof Map ? parking._byVehicle
      : (parking.reservations instanceof Map ? parking.reservations : null)
    const spotForVehicle = parking.getSpotForVehicle ? parking.getSpotForVehicle.bind(parking) : null
    const agentById = new Map((sim?.agents || []).map(a => [a.id, a]))
    const pushParkingIssue = (vehicleId, spot, reason, message, extra = {}) => {
      const rawVehicleId = typeof vehicleId === 'string' ? vehicleId : null
      const agent = rawVehicleId ? agentById.get(rawVehicleId) || null : null
      const spotId = spot?.id || extra.spotId || null
      // Ein gueltig gepflegter Manager-Zustand erzeugt keine Fehlalarme.
      if (!extra.force && spot && rawVehicleId) {
        const managerMapsToSpot = byVehicle && byVehicle.get(rawVehicleId) === spot.id
        const owner = spot.occupiedBy || spot.reservedBy
        if (owner === rawVehicleId && managerMapsToSpot &&
            (spot.status === 'reserved' || spot.status === 'occupied')) return
      }
      if (!message) {
        message = 'Ungueltige Parkplatzreservierung fuer Fahrzeug "' + rawVehicleId + '"' +
          (spotId ? ' auf Platz "' + spotId + '"' : '') + ' (' + reason + ')' +
          (spot?.garageId ? ', Parkhaus ' + spot.garageId : '') +
          (agent?.laneId ? ', Spur ' + agent.laneId : '')
      }
      const lane = agent?.laneId ? (laneById.get(agent.laneId) || graph?.getLane?.(agent.laneId)) : null
      issues.push(makeIssue(DIAGNOSTIC_CODES.INVALID_PARKING_RESERVATION, 'error', {
        message, vehicleId: rawVehicleId,
        laneId: agent?.laneId || lane?.id || null, roadId: lane?.roadId || null,
        garageId: spot?.garageId || extra.garageId || null, spotId,
        position: posOf(agent), layer: spot?.layer ?? agent?.layer ?? lane?.layer ?? null,
        reason,
        details: {
          spotStatus: spot?.status ?? null, spotReservedBy: spot?.reservedBy ?? null,
          spotOccupiedBy: spot?.occupiedBy ?? null, spotReserved: spot?.reserved ?? null,
          spotOccupied: spot?.occupied ?? null, spotGarageId: spot?.garageId ?? null,
          spotLayer: spot?.layer ?? null, spotKind: spot?.kind ?? null,
          managerEntry: byVehicle ? (byVehicle.get(rawVehicleId) ?? null) : null,
          ...extra.details,
        },
      }))
    }

    // a) Inkonsistente Platz-Eintraege (status/reserved/occupied/reservedBy/...).
    if (spots) {
      const agentIds = new Set(agentById.keys())
      for (const spot of spots.values()) {
        if (!spot) continue
        if (!Number.isFinite(spot.x) || !Number.isFinite(spot.z) || !Number.isInteger(spot.layer) || !spot.garageId) {
          pushParkingIssue(spot.reservedBy || spot.occupiedBy || null, spot, 'invalidSpotData',
            'Parkplatz "' + spot.id + '" hat ungueltige Stammdaten (Ebene/Position/Parkhaus)', { force: true })
        }
        const isFree = spot.status === 'free'
        const isRes = spot.status === 'reserved'
        const isOcc = spot.status === 'occupied'
        if (!isFree && !isRes && !isOcc) {
          pushParkingIssue(spot.reservedBy || spot.occupiedBy || null, spot, 'invalidSpotStatus',
            'Parkplatz "' + spot.id + '" hat ungueltigen Status "' + spot.status + '"', { force: true })
        }
        if (isFree && (spot.reserved || spot.occupied || spot.reservedBy || spot.occupiedBy)) {
          pushParkingIssue(spot.reservedBy || spot.occupiedBy || null, spot, 'freeSpotHasOwner',
            'Parkplatz "' + spot.id + '" ist frei, traegt aber Reservierungs-/Belegungsdaten', { force: true })
        }
        if ((isRes || isOcc) && !spot.reservedBy && !spot.occupiedBy) {
          pushParkingIssue(null, spot, 'reservationWithoutVehicle',
            'Parkplatz "' + spot.id + '" ist ' + spot.status + ', aber keinem Fahrzeug zugeordnet', { force: true })
        }
        if (spot.reservedBy && spot.occupiedBy && spot.reservedBy !== spot.occupiedBy) {
          pushParkingIssue(spot.occupiedBy, spot, 'ownerMismatch',
            'Parkplatz "' + spot.id + '" reserviert fuer "' + spot.reservedBy + '", aber belegt von "' + spot.occupiedBy + '"', { force: true })
        }
        if (isOcc && !spot.occupied) {
          pushParkingIssue(spot.occupiedBy || spot.reservedBy, spot, 'occupiedFlagMismatch',
            'Parkplatz "' + spot.id + '" hat Status occupied, aber occupied=false', { force: true })
        }
        if (isRes && !spot.reserved) {
          pushParkingIssue(spot.reservedBy, spot, 'reservedFlagMismatch',
            'Parkplatz "' + spot.id + '" hat Status reserved, aber reserved=false', { force: true })
        }
        if (isOcc && !Number.isFinite(spot.occupiedAt)) {
          pushParkingIssue(spot.occupiedBy || spot.reservedBy, spot, 'missingOccupiedAt',
            'Parkplatz "' + spot.id + '" ist belegt, aber occupiedAt fehlt', { force: true })
        }
        if (isRes && !Number.isFinite(spot.reservedAt)) {
          pushParkingIssue(spot.reservedBy, spot, 'missingReservedAt',
            'Parkplatz "' + spot.id + '" ist reserviert, aber reservedAt fehlt', { force: true })
        }
        const owner = spot.occupiedBy || spot.reservedBy
        if (owner && (isRes || isOcc)) {
          if (!agentIds.has(owner)) {
            pushParkingIssue(owner, spot, 'unknownVehicle',
              'Parkplatz "' + spot.id + '" ist fuer nicht existierendes Fahrzeug "' + owner + '" ' + spot.status, { force: true })
          } else if (byVehicle && (isRes || isOcc) && byVehicle.get(owner) !== spot.id) {
            pushParkingIssue(owner, spot, 'managerMappingMismatch',
              'Parkplatz "' + spot.id + '" gehoert laut Platz "' + owner + '", laut Verwaltung aber "' + (byVehicle.get(owner) ?? null) + '"')
          }
        }
      }
    }

    // b) Fahrzeug->Platz-Zuordnungen der Verwaltung.
    if (byVehicle && spots) {
      for (const [vehicleId, value] of byVehicle) {
        const spotId = typeof value === 'string' ? value : value?.id || value?.spotId || null
        const spot = spotId ? spots.get(spotId) || null : null
        if (!spot) {
          pushParkingIssue(vehicleId, null, 'unknownSpot',
            'Fahrzeug "' + vehicleId + '" reserviert unbekannten Parkplatz "' + spotId + '"', { force: true, spotId, details: { mappingValue: value } })
        } else if (spot.reservedBy !== vehicleId && spot.occupiedBy !== vehicleId) {
          pushParkingIssue(vehicleId, spot, 'reservedByOtherVehicle',
            'Fahrzeug "' + vehicleId + '" ist Platz "' + spot.id + '" zugeordnet, Platz gehoert aber "' + (spot.occupiedBy || spot.reservedBy || 'niemandem') + '"')
        } else if (spot.status !== 'reserved' && spot.status !== 'occupied') {
          pushParkingIssue(vehicleId, spot, 'invalidReservationStatus',
            'Fahrzeug "' + vehicleId + '" reserviert Platz "' + spot.id + '" mit Status "' + spot.status + '"')
        }
      }
    }

    // c) Agenten-Ziele/Buchungen mit Parkplatzbezug.
    for (const agent of sim?.agents || []) {
      const dest = agent?.destination
      const rawSpotId = dest?.parkingSpotId ||
        (typeof agent?.parkingReservation === 'string' ? agent.parkingReservation : agent?.parkingReservation?.spotId || agent?.parkingReservation?.id || null)
      const activeParking = agent?.parkingTimer > 0 || agent?.state === 'parking' || agent?.state === 'arrived'
      if (!rawSpotId) continue
      const spot = spots ? spots.get(rawSpotId) || null : null
      if (spots && !spot) {
        if (dest?.parkingSpotId || agent?.parkingReservation || activeParking) {
          pushParkingIssue(agent.id, null, 'unknownSpot',
            'Fahrzeug "' + agent.id + '" hat Parkplatzbezug auf unbekannten Platz "' + rawSpotId + '"',
            { spotId: rawSpotId, garageId: dest?.garageId || null, details: { destination: dest || null, reservation: agent.parkingReservation || null } })
        }
        continue
      }
      if (!spot) continue
      const owner = spot.occupiedBy || spot.reservedBy
      if (dest?.parkingSpotId) {
        if (activeParking && owner && owner !== agent.id && spot.status === 'occupied') {
          pushParkingIssue(agent.id, spot, 'spotAlreadyOccupied',
            'Fahrzeug "' + agent.id + '" parkt auf Platz "' + spot.id + '", der von "' + owner + '" belegt ist')
        } else if (activeParking && spot.status === 'reserved' && owner && owner !== agent.id) {
          pushParkingIssue(agent.id, spot, 'reservedByOtherVehicle',
            'Fahrzeug "' + agent.id + '" nutzt Platz "' + spot.id + '", der fuer "' + owner + '" reserviert ist')
        } else if (dest.garageId && spot.garageId !== dest.garageId) {
          pushParkingIssue(agent.id, spot, 'garageMismatch',
            'Fahrzeug "' + agent.id + '" erwartet Parkhaus "' + dest.garageId + '", Platz "' + spot.id + '" liegt in "' + spot.garageId + '"')
        } else if (dest.layer !== undefined && dest.layer !== null && spot.layer !== dest.layer) {
          pushParkingIssue(agent.id, spot, 'layerMismatch',
            'Fahrzeug "' + agent.id + '" erwartet Ebene ' + dest.layer + ', Platz "' + spot.id + '" liegt auf Ebene ' + spot.layer)
        }
      }
      if (agent.parkingReservation) {
        const r = agent.parkingReservation
        const rid = typeof r === 'string' ? r : (r.spotId || r.id || null)
        if (rid && dest?.parkingSpotId && rid !== dest.parkingSpotId) {
          pushParkingIssue(agent.id, spot, 'reservationDestinationMismatch',
            'Fahrzeug "' + agent.id + '" hat Reservierung "' + rid + '", Ziel ist aber "' + dest.parkingSpotId + '"')
        }
        if (typeof r === 'object' && r.reservedBy && r.reservedBy !== agent.id) {
          pushParkingIssue(agent.id, spot, 'reservedByOtherVehicle',
            'Reservierung von Fahrzeug "' + agent.id + '" gehoert laut Datensatz zu "' + r.reservedBy + '"')
        }
        if (typeof r === 'object' && r.status && !['reserved', 'occupied', 'parking', 'arriving', 'assigned'].includes(r.status)) {
          pushParkingIssue(agent.id, spot, 'invalidReservationStatus',
            'Reservierung von Fahrzeug "' + agent.id + '" hat ungueltigen Status "' + r.status + '"')
        }
      }
      if (agent.parkingTimer > 0 && agent.parkingBay && spot) {
        const bx = agent.parkingBay.x
        const bz = agent.parkingBay.z
        if (Number.isFinite(bx) && Number.isFinite(bz) && spot.x !== undefined && spot.z !== undefined) {
          const dx = bx - spot.x
          const dz = bz - spot.z
          const bayDist = Math.sqrt(dx * dx + dz * dz)
          if (bayDist > Math.max(4, Math.max(spot.width || 0, spot.length || 0))) {
            pushParkingIssue(agent.id, spot, 'parkingBayMismatch',
              'Fahrzeug "' + agent.id + '" parkt ' + bayDist.toFixed(1) + ' m neben seinem Platz "' + spot.id + '"',
              { details: { bay: agent.parkingBay, spotX: spot.x, spotZ: spot.z, distance: bayDist } })
          }
        }
      }
    }
  }
}

export function runNetworkDiagnostics(network, options = {}) {
  const validation = options.validation || validateNetwork(network, { geometryDiagnostics: options.geometryDiagnostics === true })
  const issues = []
  const laneById = new Map()
  const roadById = new Map()
  const nodeById = new Map()
  const connById = new Map()
  const addAll = (src, target) => {
    if (src instanceof Map) for (const [id, v] of src) if (v) target.set(v.id ?? id, v)
    else if (Array.isArray(src)) for (const v of src) if (v) target.set(v.id, v)
  }
  addAll(network?.lanes, laneById)
  addAll(network?.roads, roadById)
  addAll(network?.nodes, nodeById)
  addAll(network?.connections, connById)
  collectNetworkIssues(issues, null, options, { network, validation, laneById, roadById, nodeById, connById, graph: null })
  return issues
}

export function runDiagnostics(sim, options = {}) {
  const network = getNetwork(sim, options)
  const graph = options.graph || sim?.graph || null
  const validation = options.validation || (options.geometryDiagnostics === true
    ? validateNetwork(network, { geometryDiagnostics: true })
    : getValidation(sim, network))
  const laneById = buildLaneLookup(network, graph)
  const roadById = buildRoadLookup(network, graph)
  const nodeById = buildNodeLookup(network)
  const controller = options.controller || sim?.controller || sim?.intersectionController || null
  const parking = options.parking || sim?.parking || sim?.parkingManager || null
  const time = Number.isFinite(options.time) ? options.time : (Number.isFinite(sim?.time) ? sim.time : 0)
  const connById = new Map()
  if (network?.connections instanceof Map) {
    for (const [id, c] of network.connections) if (c) connById.set(c.id ?? id, c)
  } else if (Array.isArray(network?.connections)) {
    for (const c of network.connections) if (c) connById.set(c.id, c)
  }
  const issues = []
  const ctx = { network, validation, graph, laneById, roadById, nodeById, connById, controller, parking, time, deadlockAnalysis: null }
  collectNetworkIssues(issues, sim, options, ctx)
  let deadlockAnalysis = options.deadlockAnalysis || null
  if (!deadlockAnalysis) {
    try {
      if (sim && typeof sim.analyzeDeadlocks === 'function') deadlockAnalysis = sim.analyzeDeadlocks(options.deadlockOptions || {})
    } catch {
      deadlockAnalysis = null
    }
  }
  ctx.deadlockAnalysis = deadlockAnalysis
  collectVehicleIssues(issues, sim, options, ctx)
  collectSystemIssues(issues, sim, options, ctx)

  const byCode = {}
  const byCategory = {}
  const bySeverity = {}
  for (const issue of issues) {
    byCode[issue.code] = (byCode[issue.code] || 0) + 1
    byCategory[issue.category] = (byCategory[issue.category] || 0) + 1
    bySeverity[issue.severity] = (bySeverity[issue.severity] || 0) + 1
  }
  return {
    time,
    healthy: !issues.some(i => i.severity === 'error'),
    issues,
    summary: { total: issues.length, errors: bySeverity.error || 0, warnings: bySeverity.warning || 0, infos: bySeverity.info || 0, byCode, byCategory, bySeverity },
  }
}

export function formatDiagnosticsReport(diagnostics) {
  if (!diagnostics) return 'Keine Diagnose vorhanden.'
  const s = diagnostics.summary || {}
  const lines = ['Diagnose t=' + (diagnostics.time ?? 0).toFixed(1) + ' s: ' + (s.total || 0) + ' Befunde (' +
    (s.errors || 0) + ' Fehler, ' + (s.warnings || 0) + ' Warnungen' +
    ((s.infos || 0) > 0 ? ', ' + s.infos + ' Hinweise' : '') + ') - ' +
    (diagnostics.healthy ? 'Netz gesund' : 'Fehler gefunden') + '.']
  for (const issue of (diagnostics.issues || []).slice(0, 80)) {
    let loc = ''
    if (issue.vehicleId) loc += ' [Fahrzeug ' + issue.vehicleId + ']'
    if (issue.laneId) loc += ' [Spur ' + issue.laneId + ']'
    if (issue.roadId) loc += ' [Strasse ' + issue.roadId + ']'
    if (issue.nodeId) loc += ' [Knoten ' + issue.nodeId + ']'
    if (issue.intersectionId) loc += ' [Kreuzung ' + issue.intersectionId + ']'
    if (issue.garageId) loc += ' [Parkhaus ' + issue.garageId + ']'
    if (issue.spotId) loc += ' [Platz ' + issue.spotId + ']'
    if (issue.layer !== null && issue.layer !== undefined) loc += ' [Ebene ' + issue.layer + ']'
    if (issue.position) loc += ' @(' + Number(issue.position.x).toFixed(1) + ',' + Number(issue.position.z).toFixed(1) + ')'
    lines.push('[' + issue.severity + '] ' + issue.code + ':' + loc + ' ' + issue.message)
  }
  if ((diagnostics.issues || []).length > 80) lines.push('... und ' + (diagnostics.issues.length - 80) + ' weitere Befunde')
  return lines.join('\n')
}
