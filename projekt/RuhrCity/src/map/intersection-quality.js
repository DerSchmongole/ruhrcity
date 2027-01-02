// Phase 2C-1: Reine Mess- und Diagnosegrundlage fuer Kreuzungen,
// Strassenanschluesse, Kreisverkehre und Rampen. Das Modul veraendert nichts
// und arbeitet auf RoadNetworkManager-Objekten wie auf Daten-Snapshots.
// Keine Three.js-/DOM-/Stadt-Abhaengigkeit; keine zweite Netzarchitektur.
import {
  classifyTurn,
  distance2,
  dot2,
  normalize2,
  polylineLength,
} from './network-types.js'
import { createWidthModel, getRoadCrossSection } from './width-model.js'

export const INTERSECTION_QUALITY_VERSION = 'phase2c1-v1'

export const GEOMETRY_DIAGNOSTIC_CODES = Object.freeze({
  JUNCTION_AREAS_OVERLAP: 'JUNCTION_AREAS_OVERLAP',
  JUNCTION_SPACING_SHORT: 'JUNCTION_SPACING_SHORT',
  JUNCTION_STAGGERED_PAIR: 'JUNCTION_STAGGERED_PAIR',
  JUNCTION_ARMS_SHARP: 'JUNCTION_ARMS_SHARP',
  JUNCTION_ARMS_NEAR_PARALLEL: 'JUNCTION_ARMS_NEAR_PARALLEL',
  JUNCTION_FORK_CLUSTERED: 'JUNCTION_FORK_CLUSTERED',
  JUNCTION_AREA_INTRUSION: 'JUNCTION_AREA_INTRUSION',
  JUNCTION_CLOSE_NONCONNECTED: 'JUNCTION_CLOSE_NONCONNECTED',
  ROAD_TRIM_CAPPED: 'ROAD_TRIM_CAPPED',
  LANE_ENDPOINT_INSIDE_JUNCTION: 'LANE_ENDPOINT_INSIDE_JUNCTION',
  TURN_LANE_EXTREMELY_SHORT: 'TURN_LANE_EXTREMELY_SHORT',
  TURN_LANE_TIGHT_CURVE: 'TURN_LANE_TIGHT_CURVE',
  TURN_LANE_MANEUVER_MISMATCH: 'TURN_LANE_MANEUVER_MISMATCH',
  ORPHAN_TURN_LANE_2POINT: 'ORPHAN_TURN_LANE_2POINT',
  ORPHAN_STRAIGHT_MISCLASSIFIED: 'ORPHAN_STRAIGHT_MISCLASSIFIED',
  ROUNDABOUT_RING_SEGMENT_SHORT: 'ROUNDABOUT_RING_SEGMENT_SHORT',
  ROUNDABOUT_PORTAL_SPACING_SMALL: 'ROUNDABOUT_PORTAL_SPACING_SMALL',
  ROUNDABOUT_PORTAL_TOO_NARROW: 'ROUNDABOUT_PORTAL_TOO_NARROW',
  ROUNDABOUT_OUTGOING_UNREACHABLE: 'ROUNDABOUT_OUTGOING_UNREACHABLE',
  LAYER_TRANSITION_GAP: 'LAYER_TRANSITION_GAP',
  LAYER_TRANSITION_HEIGHT_JUMP: 'LAYER_TRANSITION_HEIGHT_JUMP',
  RAMP_SLOPE_TOO_STEEP: 'RAMP_SLOPE_TOO_STEEP',
  LAYER_TRANSITION_UNREACHABLE: 'LAYER_TRANSITION_UNREACHABLE',
  LAYER_TRANSITION_NO_RETURN_PATH: 'LAYER_TRANSITION_NO_RETURN_PATH',
  RAMP_DEAD_END: 'RAMP_DEAD_END',
})

export const GEOMETRY_THRESHOLDS = Object.freeze({
  overlapToleranceM: 1e-6,
  minJunctionGapM: 8.0,
  shortJunctionLinkM: 25.0,
  staggeredPairMaxLinkM: 25.0,
  sharpArmAngleDeg: 30.0,
  nearParallelArmAngleDeg: 20.0,
  forkMaxGapDeg: 210.0,
  turnLaneMinLengthM: 2.0,
  turnLaneTightCurveSpeedKmh: 6.0,
  turnLaneExtremeCurveSpeedKmh: 10.0,
  maneuverStraightMinDot: 0.7,
  lateralAccelMax: 3.0,
  roundaboutMinRingSegmentM: 5.0,
  roundaboutMinPortalGapDeg: 20.0,
  roundaboutPortalTargetMarginM: 1.0,
  layerLinkMaxGapM: 5.0,
  layerLinkMaxHeightJumpM: 0.75,
  rampMaxSlope: 0.25,
})

const DEG = 180 / Math.PI
const TURN_MANEUVER_VALUES = new Set(['straight', 'left', 'right'])
const INTERSECTION_TYPE_KEYS = ['tJunction', 'fourWay', 'largeIntersection', 'turnIntersection', 'roundabout', 'multiWay', 'rampJunction']

const round = (v, digits = 4) => (Number.isFinite(v) ? Math.round(v * 10 ** digits) / 10 ** digits : null)
const finiteOrNull = v => (Number.isFinite(v) ? v : null)
const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v))
// Haelt eine bereits sortierte Top-K-Liste (kleinster Wert zuerst laut compare).
function pushTopK (list, item, compare, limit = 10) {
  let lo = 0
  let hi = list.length
  while (lo < hi) {
    const mid = (lo + hi) >> 1
    if (compare(item, list[mid]) < 0) hi = mid
    else lo = mid + 1
  }
  list.splice(lo, 0, item)
  if (list.length > limit) list.length = limit
}
const minOf = arr => {
  let m = Infinity
  for (const v of arr) if (v < m) m = v
  return m
}
const maxOf = arr => {
  let m = -Infinity
  for (const v of arr) if (v > m) m = v
  return m
}

function asList(source, getter) {
  if (source instanceof Map) return [...source.values()]
  if (Array.isArray(source)) return source
  if (source && typeof source[getter] === 'function') return source[getter]()
  return []
}

function getCollections(network) {
  return {
    nodes: asList(network?.nodes, 'getAllNodes'),
    roads: asList(network?.roads, 'getAllRoads'),
    lanes: asList(network?.lanes, 'getAllLanes'),
    connections: asList(network?.connections, 'getAllConnections'),
    intersections: asList(network?.intersections, 'getAllIntersections'),
  }
}

function normalizeDeg(angle) {
  const r = angle % 360
  return r < 0 ? r + 360 : r
}

function shortestAngleDiffDeg(a, b) {
  const d = Math.abs(normalizeDeg(a) - normalizeDeg(b))
  return d > 180 ? 360 - d : d
}

function makeIssue(code, severity, entityType, entityId, message, fields = {}) {
  return {
    code,
    severity,
    entityType,
    entityId: entityId ?? null,
    message,
    laneId: fields.laneId ?? null,
    roadId: fields.roadId ?? null,
    nodeId: fields.nodeId ?? null,
    intersectionId: fields.intersectionId ?? null,
    position: fields.position || null,
    layer: fields.layer ?? null,
    details: fields.details || {},
  }
}

function posOfPoint(p, layer = 0) {
  if (!p || !Number.isFinite(p.x) || !Number.isFinite(p.z)) return null
  return { x: round(p.x), y: round(Number.isFinite(p.y) ? p.y : layer), z: round(p.z) }
}

function lanePoints(lane) {
  if (Array.isArray(lane?.polyline) && lane.polyline.length >= 2) {
    const pts = lane.polyline.filter(p => p && Number.isFinite(p.x) && Number.isFinite(p.z)).map(p => ({ x: p.x, z: p.z }))
    if (pts.length >= 2) return pts
  }
  if (lane?.start && lane?.end && Number.isFinite(lane.start.x) && Number.isFinite(lane.start.z) &&
      Number.isFinite(lane.end.x) && Number.isFinite(lane.end.z)) {
    return [{ x: lane.start.x, z: lane.start.z }, { x: lane.end.x, z: lane.end.z }]
  }
  return []
}

// Gleiche Formel wie traffic/lane-geometry.js computeCurveSpeedCap; bewusst
// hier gespiegelt, damit das Kartenmodul nicht vom Traffic-Modul abhaengt.
export function computePolylineCurveSpeedCap(points, lateralAccelMax = 3.0) {
  if (!Array.isArray(points) || points.length < 3) return Infinity
  let maxCurvature = 0
  for (let i = 1; i < points.length - 1; i++) {
    const ax = points[i].x - points[i - 1].x
    const az = points[i].z - points[i - 1].z
    const bx = points[i + 1].x - points[i].x
    const bz = points[i + 1].z - points[i].z
    const la = Math.hypot(ax, az)
    const lb = Math.hypot(bx, bz)
    if (la < 1e-6 || lb < 1e-6) continue
    const cos = clamp((ax * bx + az * bz) / (la * lb), -1, 1)
    const turn = Math.acos(cos)
    const ds = (la + lb) / 2
    const curvature = turn / ds
    if (curvature > maxCurvature) maxCurvature = curvature
  }
  if (maxCurvature < 1e-5) return Infinity
  return Math.sqrt(lateralAccelMax / maxCurvature)
}

function analyzeLaneGeometry(lane, lateralAccelMax) {
  const pts = lanePoints(lane)
  const plen = polylineLength(pts)
  const length = plen > 1e-6 ? plen : Math.max(1e-6, Number.isFinite(lane.length) ? lane.length : 0)
  const capMs = computePolylineCurveSpeedCap(pts, lateralAccelMax)
  const curveSpeedKmh = Number.isFinite(capMs) ? capMs * 3.6 : Infinity
  const supportPointCount = Array.isArray(lane.polyline) && lane.polyline.length >= 2 ? lane.polyline.length : pts.length
  return { points: pts, length, plen, capMs, curveSpeedKmh, supportPointCount }
}

function safeClassify(fromDir, outDir) {
  if (!fromDir || !outDir) return null
  try {
    return classifyTurn(fromDir, outDir)
  } catch {
    return null
  }
}

function armDirFromAngle(angle) {
  if (!Number.isFinite(angle)) return null
  return { x: Math.cos(angle), z: Math.sin(angle) }
}

function collectApproaches(ix, ctx) {
  const { nodeById, roads, lanesByRoad } = ctx
  const out = []
  const raw = Array.isArray(ix.approaches) ? ix.approaches : []
  if (raw.length) {
    for (const a of raw) {
      if (!a) continue
      let armDir = a.armDir && Number.isFinite(a.armDir.x) && Number.isFinite(a.armDir.z)
        ? normalize2(a.armDir.x, a.armDir.z)
        : armDirFromAngle(a.angle)
      if (!armDir) continue
      const angleRad = Number.isFinite(a.angle) ? a.angle : Math.atan2(armDir.z, armDir.x)
      out.push({
        roadId: a.roadId ?? null,
        end: a.end ?? null,
        armDir,
        angleRad,
        angleDeg: normalizeDeg(angleRad * DEG),
        incomingLaneIds: Array.isArray(a.incomingLaneIds) ? a.incomingLaneIds.filter(Boolean) : [],
        outgoingLaneIds: Array.isArray(a.outgoingLaneIds) ? a.outgoingLaneIds.filter(Boolean) : [],
      })
    }
    return out
  }
  // Fallback fuer Snapshots ohne approaches: Arme aus angeschlossenen Strassen.
  const node = nodeById.get(ix.nodeId)
  const nx = Number.isFinite(ix.x) ? ix.x : node?.x
  const nz = Number.isFinite(ix.z) ? ix.z : node?.z
  if (!Number.isFinite(nx) || !Number.isFinite(nz)) return out
  for (const road of roads) {
    const atStart = road.startNodeId === ix.nodeId
    const atEnd = road.endNodeId === ix.nodeId
    if (!atStart && !atEnd) continue
    const other = atStart ? road.end : road.start
    const armDir = normalize2(other.x - nx, other.z - nz)
    if (!armDir) continue
    const end = atStart ? 'start' : 'end'
    const roadLanes = lanesByRoad.get(road.id) || []
    const incomingLaneIds = []
    const outgoingLaneIds = []
    for (const lane of roadLanes) {
      if (!lane || lane.intersectionId) continue
      const endsAtIx = (lane.travel === 'forward' && atEnd) || (lane.travel === 'reverse' && atStart)
      const startsAtIx = (lane.travel === 'forward' && atStart) || (lane.travel === 'reverse' && atEnd)
      if (endsAtIx) incomingLaneIds.push(lane.id)
      if (startsAtIx) outgoingLaneIds.push(lane.id)
    }
    const angleRad = Math.atan2(armDir.z, armDir.x)
    out.push({
      roadId: road.id,
      end,
      armDir,
      angleRad,
      angleDeg: normalizeDeg(angleRad * DEG),
      incomingLaneIds,
      outgoingLaneIds,
    })
  }
  return out
}

function isGarageRoad(road) {
  return !!(road && (road.garageId || String(road.id || '').startsWith('pk-')))
}

function buildAdjacency(lanes, connections, options = {}) {
  const outgoing = new Map()
  const incoming = new Map()
  const includeLaneChange = options.includeLaneChange === true
  const onlyLongitudinal = options.onlyLongitudinal === true
  for (const lane of lanes) {
    if (!lane?.id) continue
    if (!outgoing.has(lane.id)) outgoing.set(lane.id, [])
    if (!incoming.has(lane.id)) incoming.set(lane.id, [])
  }
  for (const c of connections) {
    if (!c || !c.fromLaneId || !c.toLaneId) continue
    if (onlyLongitudinal && c.kind !== 'successor' && c.kind !== 'layerTransition') continue
    if (c.kind === 'laneChange') {
      if (!includeLaneChange) continue
      // RoutingGraph erlaubt keine Spurwechsel innerhalb von Kreuzungen.
      if (c.intersectionId) continue
    }
    if (!outgoing.has(c.fromLaneId)) outgoing.set(c.fromLaneId, [])
    if (!incoming.has(c.toLaneId)) incoming.set(c.toLaneId, [])
    outgoing.get(c.fromLaneId).push(c.toLaneId)
    incoming.get(c.toLaneId).push(c.fromLaneId)
  }
  return { outgoing, incoming }
}

function reachableFromSeeds(seeds, adjacency) {
  const seen = new Set()
  const queue = []
  for (const id of seeds) {
    if (!seen.has(id)) { seen.add(id); queue.push(id) }
  }
  for (let i = 0; i < queue.length; i++) {
    const cur = queue[i]
    for (const next of adjacency.outgoing.get(cur) || []) {
      if (!seen.has(next)) { seen.add(next); queue.push(next) }
    }
  }
  return seen
}

function percentile(values, p) {
  if (!values.length) return null
  const sorted = [...values].sort((a, b) => a - b)
  const idx = clamp((sorted.length - 1) * p, 0, sorted.length - 1)
  const lo = Math.floor(idx)
  const hi = Math.ceil(idx)
  if (lo === hi) return sorted[lo]
  return sorted[lo] + (sorted[hi] - sorted[lo]) * (idx - lo)
}

export function analyzeNetworkGeometry(network) {
  const T = GEOMETRY_THRESHOLDS
  const { nodes, roads, lanes, connections, intersections } = getCollections(network)
  const nodeById = new Map()
  for (const n of nodes) if (n?.id) nodeById.set(n.id, n)
  const roadById = new Map()
  for (const r of roads) if (r?.id) roadById.set(r.id, r)
  // G1-A2b: Strassenbreiten fuer Portale/Annaeherungen kommen aus dem
  // zentralen Querschnitt (Legacy = road.width, Strict = Spec-Referenzbreite).
  const widthMode = network && network.widthMode === 'strict' ? 'strict' : 'legacy'
  let widthModel = null
  const getWidthModel = () => {
    if (!widthModel) {
      widthModel = typeof network?.getWidthModel === 'function'
        ? network.getWidthModel()
        : createWidthModel(network, { mode: widthMode })
    }
    return widthModel
  }
  const laneById = new Map()
  const lanesByRoad = new Map()
  for (const l of lanes) {
    if (!l?.id) continue
    laneById.set(l.id, l)
    if (l.roadId) {
      let list = lanesByRoad.get(l.roadId)
      if (!list) { list = []; lanesByRoad.set(l.roadId, list) }
      list.push(l)
    }
  }
  const ixById = new Map()
  const ixByNode = new Map()
  for (const ix of intersections) {
    if (!ix?.id) continue
    ixById.set(ix.id, ix)
    if (ix.nodeId) ixByNode.set(ix.nodeId, ix)
  }
  for (const n of nodes) {
    if (n?.intersectionId && !ixByNode.has(n.id)) {
      const ix = ixById.get(n.intersectionId)
      if (ix) ixByNode.set(n.id, ix)
    }
  }
  const ctx = { nodeById, roadById, laneById, lanesByRoad, ixById, ixByNode }

  const issues = []
  const pushIssue = (code, severity, entityType, entityId, message, fields) => {
    issues.push(makeIssue(code, severity, entityType, entityId, message, fields))
  }

  const ixCenter = ix => {
    const node = nodeById.get(ix.nodeId)
    return {
      x: Number.isFinite(ix.x) ? ix.x : (node?.x ?? 0),
      z: Number.isFinite(ix.z) ? ix.z : (node?.z ?? 0),
    }
  }
  const ixRadius = ix => (Number.isFinite(ix.radius) && ix.radius > 0 ? ix.radius : 0)
  // Template-Standardwerte, falls ein aelterer Snapshot ohne options-Objekt
  // vorliegt; damit messen Manager und Snapshot identisch.
  const STOP_OFFSET_DEFAULTS = {
    tJunction: 1.1, fourWay: 1.1, largeIntersection: 1.3, turnIntersection: 1.2,
    multiWay: 1.0, roundabout: 1.0, rampJunction: 1.0,
  }
  const stopOffsetOf = ix => {
    if (ix?.options && Number.isFinite(ix.options.stopOffset)) return ix.options.stopOffset
    return STOP_OFFSET_DEFAULTS[ix?.type] ?? 1.0
  }
  const roadLengthOf = road => {
    if (Number.isFinite(road?.length) && road.length > 0) return road.length
    if (road?.start && road?.end) return distance2(road.start, road.end)
    return 0
  }
  const nodeIdAtRoadEnd = (road, endKey) => (endKey === 'start' ? road.startNodeId : road.endNodeId)
  const ixAtRoadEnd = (road, endKey) => {
    const nodeId = nodeIdAtRoadEnd(road, endKey)
    return nodeId ? (ixByNode.get(nodeId) || null) : null
  }

  const approachesByIx = new Map()
  for (const ix of intersections) {
    if (!ix?.id) continue
    approachesByIx.set(ix.id, collectApproaches(ix, ctx))
  }

  const summary = {
    intersections: {
      total: intersections.length,
      byType: Object.fromEntries(INTERSECTION_TYPE_KEYS.map(k => [k, 0])),
      layers: {},
      tJunctionArms3Count: 0,
      armCountHistogramByType: {},
      incomingLaneHistogramByType: {},
    },
    spacing: {
      centerPairCount: 0,
      minCenterDistance: null,
      meanCenterDistance: null,
      medianCenterDistance: null,
      overlapPairCount: 0,
      nearPairCount25: 0,
      minRadiusRatio: null,
      meanRadiusRatio: null,
      linksCount: 0,
      roadLengthBins: { under10: 0, from10to15: 0, from15to20: 0, from20to25: 0, from25to35: 0, from35to50: 0, atLeast50: 0 },
      shortLinkCount: 0,
      shortLinkShare: null,
      minLinkLength: null,
      meanLinkLength: null,
      minClearance: null,
      shortClearanceCount: 0,
      staggeredPairCount: 0,
      worstOverlaps: [],
      worstShortLinks: [],
    },
    arms: {
      totalArms: 0,
      minArmGapDeg: null,
      meanArmGapDeg: null,
      angleDistribution: { under15: 0, from15to30: 0, from30to60: 0, from60to90: 0, from90to120: 0, from120to180: 0, over180: 0 },
      nearParallelCount: 0,
      sharpArmCount: 0,
      sharpUnder30Count: 0,
      problematicTJunctionCount: 0,
      forkClusteredCount: 0,
      worst: [],
    },
    trim: {
      trimmedRoadCount: 0,
      intersectionRoadCount: 0,
      intersectionRoadCappedCount: 0,
      intersectionRoadCappedEndCount: 0,
      cappedRoadCount: 0,
      cappedEndCount: 0,
      intersectionsWithCappedTrim: 0,
      intersectionsAllArmsCapped: 0,
      intersectionsWithCappedIntersectionArm: 0,
      intersectionsAllIntersectionArmsCapped: 0,
      intersectionArmsCapped: 0,
      armsTotal: 0,
      armsCapped: 0,
      armsCappedShare: null,
      intersectionArmsCappedShare: null,
      minRemainingLength: null,
      minRemainingLaneLength: null,
      minRemainingLaneIds: [],
      laneEndpointInsideJunctionCount: 0,
      lanesWithEndpointInsideJunctionCount: 0,
      affectedIntersectionIds: [],
      worst: [],
    },
    internalLanes: {
      total: 0,
      supportPointHistogram: { two: 0, threeToFive: 0, sixToTen: 0, overTen: 0 },
      curveSpeedBinsKmh: { under10: 0, from10to20: 0, from20to30: 0, from30to40: 0, atLeast40: 0 },
      under10Count: 0,
      under15Count: 0,
      under20Count: 0,
      nonFiniteCurveSpeedCount: 0,
      minCurveSpeedKmh: null,
      maxCurveSpeedKmh: null,
      shortestLength: null,
      meanLength: null,
      extremelyShortCount: 0,
      tightCurveCount: 0,
      standardTurnLaneCount: 0,
      roundaboutInternalLaneCount: 0,
      entryLaneCount: 0,
      exitLaneCount: 0,
      ringLaneCount: 0,
      parentPairCount: 0,
      directionChangeMeasuredCount: 0,
      maneuverMismatchCount: 0,
      declaredManeuverCounts: { straight: 0, left: 0, right: 0, other: 0 },
      worstCurves: [],
      shortestLanes: [],
    },
    orphans: {
      count: 0,
      twoPointCount: 0,
      affectedIntersectionCount: 0,
      affectedRoadCount: 0,
      declaredManeuverCounts: { straight: 0, left: 0, right: 0, other: 0 },
      declaredStraightCount: 0,
      misclassifiedStraightCount: 0,
      straightOver45Count: 0,
      minStraightDot: null,
      minStraightDirectionChangeDeg: null,
      maxStraightDirectionChangeDeg: null,
      directionChangeStats: { minDeg: null, maxDeg: null, meanDeg: null, minDot: null },
      affectedIntersectionIds: [],
      affectedRoadIds: [],
      worst: [],
    },
    roundabouts: {
      count: 0,
      armCountHistogram: {},
      ringLaneCountHistogram: {},
      incomingLaneHistogram: {},
      entryLaneCount: 0,
      exitLaneCount: 0,
      ringSegmentCount: 0,
      ringLaneChangeCount: 0,
      minRingRadiusNominal: null,
      maxRingRadiusNominal: null,
      minActualRingRadius: null,
      maxActualRingRadius: null,
      minRingSegmentLength: null,
      shortRingSegmentCount: 0,
      minPortalGapDeg: null,
      minPortalWidthRatio: null,
      minPortalClearance: null,
      portalInsideCarriagewayCount: 0,
      portalBelowTargetMarginCount: 0,
      armsTotal: 0,
      armsCapped: 0,
      minArmLength: null,
      entryExitLaneCount: 0,
      entryExitBelow20Count: 0,
      entryExitMinCurveSpeedKmh: null,
      outgoingLaneCount: 0,
      incomingLaneCount: 0,
      unreachableOutgoingCount: 0,
      unreachablePairCount: 0,
      roundaboutsWithUnreachableOutgoing: 0,
      allOutgoingReachable: true,
      items: [],
      worst: [],
    },
    ramps: {
      publicRampRoadCount: 0,
      publicRampLaneCount: 0,
      upperDeckLaneCount: 0,
      publicLayerTransitionCount: 0,
      garageLayerTransitionCountExcluded: 0,
      maxEndpointGap: null,
      maxHeightJump: null,
      maxSlope: null,
      steepSlopeCount: 0,
      unreachableFromGroundCount: 0,
      noReturnPathCount: 0,
      bidirectionalUsableCount: 0,
      deadEndLaneCount: 0,
      deadEndsMissingPred: 0,
      deadEndsMissingSucc: 0,
      items: [],
      deadEnds: [],
    },
    issues: { total: 0, info: 0, warning: 0, error: 0, byCode: {} },
  }

  // -------------------------------------------------------------------------
  // A) Kreuzungsabstaende, Ueberlappungen, kurze Verbindungen, versetzte Paare
  // -------------------------------------------------------------------------
  const centerPairs = []
  const pairDistance = []
  const pairRatios = []
  const nodePairRoad = new Map()
  for (const road of roads) {
    if (!road?.id) continue
    const sx = road.startNodeId
    const ex = road.endNodeId
    if (sx && ex) {
      const a = ixByNode.get(sx)
      const b = ixByNode.get(ex)
      if (a && b && a.id !== b.id) nodePairRoad.set(a.id < b.id ? a.id + '|' + b.id : b.id + '|' + a.id, road)
    }
  }
  for (let i = 0; i < intersections.length; i++) {
    const a = intersections[i]
    if (!a?.id) continue
    const ca = ixCenter(a)
    const ra = ixRadius(a)
    for (let j = i + 1; j < intersections.length; j++) {
      const b = intersections[j]
      if (!b?.id || (a.layer ?? 0) !== (b.layer ?? 0)) continue
      const cb = ixCenter(b)
      const rb = ixRadius(b)
      const dist = Math.hypot(ca.x - cb.x, ca.z - cb.z)
      const radiusSum = ra + rb
      const ratio = radiusSum > 1e-9 ? dist / radiusSum : null
      const clearance = dist - radiusSum
      pairDistance.push(dist)
      if (ratio !== null) pairRatios.push(ratio)
      const key = a.id < b.id ? a.id + '|' + b.id : b.id + '|' + a.id
      const road = nodePairRoad.get(key) || null
      const entry = {
        intersectionAId: a.id, intersectionBId: b.id,
        centerDistance: round(dist), radiusSum: round(radiusSum),
        radiusRatio: round(ratio), clearance: round(clearance),
        roadId: road?.id ?? null,
        layer: a.layer ?? 0,
        position: { x: round((ca.x + cb.x) / 2), y: round(a.layer ?? 0), z: round((ca.z + cb.z) / 2) },
      }
      centerPairs.push(entry)
      if (dist < radiusSum - T.overlapToleranceM) {
        summary.spacing.overlapPairCount++
        const overlap = round(radiusSum - dist)
        pushIssue(GEOMETRY_DIAGNOSTIC_CODES.JUNCTION_AREAS_OVERLAP, 'warning', 'intersection', a.id,
          'Kreuzungen "' + a.id + '" und "' + b.id + '" ueberlappen um ' + overlap.toFixed(2) + ' m' +
            (road ? ' (Strasse "' + road.id + '")' : ''),
          {
            roadId: road?.id ?? null,
            nodeId: a.nodeId ?? null,
            intersectionId: a.id,
            position: entry.position,
            layer: a.layer ?? 0,
            details: { ...entry, overlapDepth: overlap },
          })
        pushTopK(summary.spacing.worstOverlaps, { ...entry, overlapDepth: overlap },
          (x, y) => (y.overlapDepth ?? 0) - (x.overlapDepth ?? 0) || String(x.intersectionAId).localeCompare(String(y.intersectionAId)) ||
            String(x.intersectionBId).localeCompare(String(y.intersectionBId)))
      }
      if (dist < T.shortJunctionLinkM) summary.spacing.nearPairCount25++
      if (dist >= radiusSum && clearance < T.minJunctionGapM && road) {
        summary.spacing.shortClearanceCount++
        pushIssue(GEOMETRY_DIAGNOSTIC_CODES.JUNCTION_SPACING_SHORT, 'warning', 'road', road.id,
          'Freier Abstand zwischen Kreuzung "' + a.id + '" und "' + b.id + '" ist mit ' + clearance.toFixed(2) + ' m zu klein',
          {
            roadId: road.id,
            nodeId: a.nodeId ?? null,
            intersectionId: a.id,
            position: entry.position,
            layer: a.layer ?? 0,
            details: { ...entry, minGap: T.minJunctionGapM },
          })
      }
    }
  }
  // WP2-2G: Kollisionen nicht direkt verbundener Kreuzungen. Kandidaten sind
  // gleichschichtige, nicht direkt verbundene Kreuzungspaare mit freiem
  // Abstand < 8 m (dieselbe Paarmenge wie die dokumentierte Analyse). Eine
  // Kollision liegt vor, wenn ein Strassensegment (Start-Ende), ein Segment
  // einer vollstaendigen externen Spurpolylinie oder ein externer Spur-Endpunkt
  // (Start ausgehender / Ende einkommender Spuren) einer Kreuzung in den
  // Radius der anderen ragt. Pro Paar wird genau ein Befund erzeugt; enge
  // Paare ohne Eingriff erhalten einen eigenen Info-Code (klare Trennung
  // zwischen Kollision und blosser Naehe).
  {
    const sortedIx = intersections
      .filter(ix => ix && ix.id)
      .slice()
      .sort((a, b) => (String(a.id) < String(b.id) ? -1 : String(a.id) > String(b.id) ? 1 : 0))
    const tol = T.overlapToleranceM
    const roadsByNode = new Map()
    for (const road of roads) {
      if (!road || !road.id) continue
      for (const nodeId of [road.startNodeId, road.endNodeId]) {
        if (!nodeId) continue
        let list = roadsByNode.get(nodeId)
        if (!list) { list = []; roadsByNode.set(nodeId, list) }
        list.push(road)
      }
    }
    const segPointDistance = (p, a, b) => {
      const dx = b.x - a.x
      const dz = b.z - a.z
      const l2 = dx * dx + dz * dz
      let t = l2 > 1e-18 ? ((p.x - a.x) * dx + (p.z - a.z) * dz) / l2 : 0
      if (t < 0) t = 0
      else if (t > 1) t = 1
      return Math.hypot(a.x + dx * t - p.x, a.z + dz * t - p.z)
    }
    const endpointsByIx = new Map()
    const lanesByIx = new Map()
    for (const ix of sortedIx) {
      const list = []
      const fullLanes = []
      const seenLanes = new Set()
      const addFullLane = (laneId, roadId, lane, pts) => {
        if (seenLanes.has(laneId) || pts.length < 2) return
        seenLanes.add(laneId)
        fullLanes.push({ laneId, roadId, points: pts })
      }
      for (const ap of approachesByIx.get(ix.id) || []) {
        for (const laneId of ap.outgoingLaneIds) {
          const lane = laneById.get(laneId)
          if (!lane) continue
          const pts = lanePoints(lane)
          if (!pts.length) continue
          const roadId = lane.roadId ?? ap.roadId ?? null
          list.push({ laneId, roadId, kind: 'outStart', point: pts[0] })
          addFullLane(laneId, roadId, lane, pts)
        }
        for (const laneId of ap.incomingLaneIds) {
          const lane = laneById.get(laneId)
          if (!lane) continue
          const pts = lanePoints(lane)
          if (!pts.length) continue
          const roadId = lane.roadId ?? ap.roadId ?? null
          list.push({ laneId, roadId, kind: 'inEnd', point: pts[pts.length - 1] })
          addFullLane(laneId, roadId, lane, pts)
        }
      }
      endpointsByIx.set(ix.id, list)
      lanesByIx.set(ix.id, fullLanes)
    }
    const roundDist = v => (Number.isFinite(v) ? Math.round(v * 1e4) / 1e4 : null)
    let intrusionPairs = 0
    let closePairs = 0
    for (let i = 0; i < sortedIx.length; i++) {
      const a = sortedIx[i]
      const layerA = a.layer ?? 0
      const ca = ixCenter(a)
      const ra = ixRadius(a)
      for (let j = i + 1; j < sortedIx.length; j++) {
        const b = sortedIx[j]
        if ((b.layer ?? 0) !== layerA) continue
        const pairKey = a.id + '|' + b.id
        if (nodePairRoad.has(pairKey)) continue
        const cb = ixCenter(b)
        const rb = ixRadius(b)
        const dist = Math.hypot(ca.x - cb.x, ca.z - cb.z)
        const clearance = dist - ra - rb
        if (!(clearance < T.minJunctionGapM)) continue
        const roadHits = new Map()
        const addRoadHits = (sourceIx, targetIx, targetCenter, targetRadius, direction) => {
          for (const road of roadsByNode.get(sourceIx.nodeId) || []) {
            if ((road.layer ?? 0) !== layerA) continue
            if (road.startNodeId === targetIx.nodeId || road.endNodeId === targetIx.nodeId) continue
            if (!road.start || !road.end) continue
            const d = segPointDistance(targetCenter, road.start, road.end)
            if (d < targetRadius - tol) {
              const key = direction + '|' + road.id
              const prev = roadHits.get(key)
              if (!prev || d < prev.rawDistance) {
                roadHits.set(key, { direction, roadId: road.id, rawDistance: d, depth: targetRadius - d })
              }
            }
          }
        }
        addRoadHits(a, b, cb, rb, 'A_to_B')
        addRoadHits(b, a, ca, ra, 'B_to_A')
        const endpointHits = new Map()
        const addEndpointHits = (sourceIx, targetIx, targetCenter, targetRadius, direction) => {
          for (const e of endpointsByIx.get(sourceIx.id) || []) {
            if (targetIx.id === sourceIx.id) continue
            const d = Math.hypot(e.point.x - targetCenter.x, e.point.z - targetCenter.z)
            if (d < targetRadius - tol) {
              const key = direction + '|' + e.laneId + '|' + e.kind
              const prev = endpointHits.get(key)
              if (!prev || d < prev.rawDistance) {
                endpointHits.set(key, { direction, laneId: e.laneId, roadId: e.roadId, kind: e.kind, rawDistance: d, depth: targetRadius - d })
              }
            }
          }
        }
        addEndpointHits(a, b, cb, rb, 'A_to_B')
        addEndpointHits(b, a, ca, ra, 'B_to_A')
        const polylineHits = new Map()
        const addLanePolylineHits = (sourceIx, targetIx, targetCenter, targetRadius, direction) => {
          for (const l of lanesByIx.get(sourceIx.id) || []) {
            let best = Infinity
            for (let k = 0; k < l.points.length - 1; k++) {
              const d = segPointDistance(targetCenter, l.points[k], l.points[k + 1])
              if (d < best) best = d
            }
            if (best < targetRadius - tol) {
              const key = direction + '|' + l.laneId
              const prev = polylineHits.get(key)
              if (!prev || best < prev.rawDistance) {
                polylineHits.set(key, { direction, laneId: l.laneId, roadId: l.roadId, rawDistance: best, depth: targetRadius - best })
              }
            }
          }
        }
        addLanePolylineHits(a, b, cb, rb, 'A_to_B')
        addLanePolylineHits(b, a, ca, ra, 'B_to_A')
        const roadList = [...roadHits.values()]
          .sort((x, y) => x.direction.localeCompare(y.direction) || String(x.roadId).localeCompare(String(y.roadId)))
          .map(h => ({ direction: h.direction, roadId: h.roadId, distance: roundDist(h.rawDistance), depth: roundDist(h.depth) }))
        const endpointList = [...endpointHits.values()]
          .sort((x, y) => x.direction.localeCompare(y.direction) || String(x.laneId).localeCompare(String(y.laneId)) || x.kind.localeCompare(y.kind))
          .map(h => ({ direction: h.direction, laneId: h.laneId, roadId: h.roadId, kind: h.kind, distance: roundDist(h.rawDistance), depth: roundDist(h.depth) }))
        const polylineList = [...polylineHits.values()]
          .sort((x, y) => x.direction.localeCompare(y.direction) || String(x.laneId).localeCompare(String(y.laneId)))
          .map(h => ({ direction: h.direction, laneId: h.laneId, roadId: h.roadId, distance: roundDist(h.rawDistance), depth: roundDist(h.depth) }))
        const baseDetails = {
          intersectionAId: a.id, intersectionBId: b.id,
          centerDistance: roundDist(dist), clearance: roundDist(clearance), radiusSum: roundDist(ra + rb),
          radiusA: roundDist(ra), radiusB: roundDist(rb),
          layer: layerA,
          position: { x: round((ca.x + cb.x) / 2), y: round(layerA), z: round((ca.z + cb.z) / 2) },
        }
        if (roadList.length || endpointList.length || polylineList.length) {
          intrusionPairs++
          const collisionType = roadList.length && endpointList.length ? 'combined' : roadList.length ? 'roadSegment' : endpointList.length ? 'laneEndpoint' : 'lanePolyline'
          const allDistances = [...roadList, ...endpointList, ...polylineList].map(h => h.distance)
          const allDepths = [...roadList, ...endpointList, ...polylineList].map(h => h.depth)
          const primaryRoadId = roadList.length ? roadList[0].roadId : ((endpointList[0] || polylineList[0]).roadId ?? null)
          pushIssue(GEOMETRY_DIAGNOSTIC_CODES.JUNCTION_AREA_INTRUSION, 'warning', 'intersection', a.id,
            'Kollision zwischen den nicht verbundenen Kreuzungen "' + a.id + '" und "' + b.id + '" (' +
              (collisionType === 'combined' ? 'Strassensegment und Spur-Endpunkt' : collisionType === 'roadSegment' ? 'Strassensegment' : collisionType === 'laneEndpoint' ? 'Spur-Endpunkt' : 'Spurpolylinie') +
              ' im fremden Radius, max. Tiefe ' + Math.max(...allDepths).toFixed(2) + ' m)',
            {
              roadId: primaryRoadId,
              nodeId: a.nodeId ?? null,
              intersectionId: a.id,
              position: baseDetails.position,
              layer: layerA,
              details: {
                ...baseDetails,
                collisionType,
                minDistance: roundDist(Math.min(...allDistances)),
                maxDepth: roundDist(Math.max(...allDepths)),
                roadSegmentIntrusions: roadList,
                laneEndpointIntrusions: endpointList,
                lanePolylineIntrusions: polylineList,
              },
            })
        } else {
          closePairs++
          pushIssue(GEOMETRY_DIAGNOSTIC_CODES.JUNCTION_CLOSE_NONCONNECTED, 'info', 'intersection', a.id,
            'Nicht verbundene Kreuzungen "' + a.id + '" und "' + b.id + '" stehen nah beieinander (freier Abstand ' +
              (Number.isFinite(clearance) ? clearance.toFixed(2) : '?') + ' m), ohne Eingriff in den fremden Radius',
            {
              roadId: null,
              nodeId: a.nodeId ?? null,
              intersectionId: a.id,
              position: baseDetails.position,
              layer: layerA,
              details: baseDetails,
            })
        }
      }
    }
    summary.spacing.areaIntrusionPairCount = intrusionPairs
    summary.spacing.closeNonConnectedPairCount = closePairs
  }
  centerPairs.sort((x, y) => (x.radiusRatio ?? Infinity) - (y.radiusRatio ?? Infinity) || x.intersectionAId.localeCompare(y.intersectionAId))
  summary.spacing.centerPairCount = centerPairs.length
  summary.spacing.minCenterDistance = pairDistance.length ? round(minOf(pairDistance)) : null
  summary.spacing.meanCenterDistance = pairDistance.length ? round(pairDistance.reduce((a, b) => a + b, 0) / pairDistance.length) : null
  summary.spacing.medianCenterDistance = round(percentile(pairDistance, 0.5))
  summary.spacing.minRadiusRatio = pairRatios.length ? round(minOf(pairRatios)) : null
  summary.spacing.meanRadiusRatio = pairRatios.length ? round(pairRatios.reduce((a, b) => a + b, 0) / pairRatios.length) : null

  const linkLengths = []
  const directLinks = []
  for (const road of roads) {
    if (!road?.id) continue
    const startIx = ixAtRoadEnd(road, 'start')
    const endIx = ixAtRoadEnd(road, 'end')
    if (!startIx || !endIx || startIx.id === endIx.id) continue
    const len = roadLengthOf(road)
    linkLengths.push(len)
    const ca = ixCenter(startIx)
    const cb = ixCenter(endIx)
    const dist = Math.hypot(ca.x - cb.x, ca.z - cb.z)
    const rsum = ixRadius(startIx) + ixRadius(endIx)
    const clearance = dist - rsum
    const link = {
      roadId: road.id, startIntersectionId: startIx.id, endIntersectionId: endIx.id,
      length: round(len), centerDistance: round(dist), radiusSum: round(rsum),
      clearance: round(clearance), minClearance: null,
      position: posOfPoint({ x: (road.start.x + road.end.x) / 2, z: (road.start.z + road.end.z) / 2 }, road.layer ?? 0),
    }
    directLinks.push({ road, link })
    const bins = summary.spacing.roadLengthBins
    if (len < 10) bins.under10++
    else if (len < 15) bins.from10to15++
    else if (len < 20) bins.from15to20++
    else if (len < 25) bins.from20to25++
    else if (len < 35) bins.from25to35++
    else if (len < 50) bins.from35to50++
    else bins.atLeast50++
    if (len < T.shortJunctionLinkM) {
      summary.spacing.shortLinkCount++
      pushTopK(summary.spacing.worstShortLinks,
        { roadId: road.id, length: round(len), startIntersectionId: startIx.id, endIntersectionId: endIx.id, clearance: round(clearance) },
        (a, b) => a.length - b.length || String(a.roadId).localeCompare(String(b.roadId)))
    }
  }
  summary.spacing.linksCount = linkLengths.length
  summary.spacing.shortLinkShare = linkLengths.length ? round(summary.spacing.shortLinkCount / linkLengths.length) : null
  summary.spacing.minLinkLength = linkLengths.length ? round(minOf(linkLengths)) : null
  summary.spacing.meanLinkLength = linkLengths.length ? round(linkLengths.reduce((a, b) => a + b, 0) / linkLengths.length) : null
  const clearances = directLinks.map(x => (x.link.length - x.link.radiusSum))
  summary.spacing.minClearance = clearances.length ? round(minOf(clearances)) : null

  // Versetzte Kreuzungspaare: kurze Direktverbindung zwischen zwei T-artigen
  // Knoten, an denen die Hauptachse jeweils ueber einen Gegenarm weiterlaeuft.
  for (const { road, link } of directLinks) {
    if (link.length > T.staggeredPairMaxLinkM && link.centerDistance > T.staggeredPairMaxLinkM) continue
    const a = ixByNode.get(road.startNodeId)
    const b = ixByNode.get(road.endNodeId)
    if (!a || !b || a.id === b.id) continue
    if (a.type === 'roundabout' || b.type === 'roundabout') continue
    const armsA = approachesByIx.get(a.id) || []
    const armsB = approachesByIx.get(b.id) || []
    if (armsA.length < 3 || armsB.length < 3) continue
    const ca = ixCenter(a)
    const cb = ixCenter(b)
    const dirAB = normalize2(cb.x - ca.x, cb.z - ca.z)
    const dirBA = dirAB ? { x: -dirAB.x, z: -dirAB.z } : null
    if (!dirAB || !dirBA) continue
    const sideInfo = (ix, arms, linkDir) => {
      let hasOpposite = false
      const sideArms = []
      for (const arm of arms) {
        const d = dot2(linkDir, arm.armDir)
        if (d < -0.7) hasOpposite = true
        else if (Math.abs(d) <= 0.7) sideArms.push(arm)
      }
      return { hasOpposite, sideArms }
    }
    const sa = sideInfo(a, armsA, dirAB)
    const sb = sideInfo(b, armsB, dirBA)
    if (!sa.hasOpposite || !sb.hasOpposite || !sa.sideArms.length || !sb.sideArms.length) continue
    summary.spacing.staggeredPairCount++
    const sideA = sa.sideArms[0]
    const sideB = sb.sideArms[0]
    const sideArmDeltaDeg = round(shortestAngleDiffDeg(sideA.angleDeg, sideB.angleDeg))
    pushIssue(GEOMETRY_DIAGNOSTIC_CODES.JUNCTION_STAGGERED_PAIR, 'info', 'intersection', a.id,
      'Versetztes Kreuzungspaar "' + a.id + '" / "' + b.id + '" ueber kurze Strasse "' + road.id + '" (' + link.length.toFixed(1) + ' m)',
      {
        roadId: road.id,
        nodeId: a.nodeId ?? null,
        intersectionId: a.id,
        position: link.position,
        layer: a.layer ?? 0,
        details: {
          intersectionAId: a.id, intersectionBId: b.id, linkRoadId: road.id, linkLength: link.length,
          centerDistance: link.centerDistance, sideArmAId: sideA.roadId, sideArmBId: sideB.roadId,
          sideArmDeltaDeg,
        },
      })
  }

  // -------------------------------------------------------------------------
  // B) Strassenarme und Winkel
  // -------------------------------------------------------------------------
  const armGaps = []
  const armWorst = []
  for (const ix of intersections) {
    if (!ix?.id) continue
    const type = ix.type || 'unknown'
    if (!(type in summary.intersections.byType)) summary.intersections.byType[type] = 0
    summary.intersections.byType[type]++
    const layerKey = String(ix.layer ?? 0)
    summary.intersections.layers[layerKey] = (summary.intersections.layers[layerKey] || 0) + 1
    const arms = approachesByIx.get(ix.id) || []
    summary.arms.totalArms += arms.length
    if (!summary.intersections.armCountHistogramByType[type]) summary.intersections.armCountHistogramByType[type] = {}
    summary.intersections.armCountHistogramByType[type][String(arms.length)] = (summary.intersections.armCountHistogramByType[type][String(arms.length)] || 0) + 1
    if (type === 'tJunction' && arms.length === 3) summary.intersections.tJunctionArms3Count++
    if (!summary.intersections.incomingLaneHistogramByType[type]) summary.intersections.incomingLaneHistogramByType[type] = {}
    const incomingKeyForIx = arms.map(a => a.incomingLaneIds.length).sort((a, b) => a - b).join(',')
    summary.intersections.incomingLaneHistogramByType[type][incomingKeyForIx] = (summary.intersections.incomingLaneHistogramByType[type][incomingKeyForIx] || 0) + 1
    if (arms.length < 2) continue
    const sorted = [...arms].sort((p, q) => p.angleDeg - q.angleDeg)
    const gaps = []
    for (let i = 0; i < sorted.length; i++) {
      const cur = sorted[i].angleDeg
      const next = i + 1 < sorted.length ? sorted[i + 1].angleDeg : sorted[0].angleDeg + 360
      gaps.push(next - cur)
    }
    for (const g of gaps) {
      armGaps.push(g)
      const dist = summary.arms.angleDistribution
      if (g < 15) dist.under15++
      else if (g < 30) dist.from15to30++
      else if (g < 60) dist.from30to60++
      else if (g < 90) dist.from60to90++
      else if (g < 120) dist.from90to120++
      else if (g <= 180) dist.from120to180++
      else dist.over180++
    }
    const minGap = minOf(gaps)
    const maxGap = maxOf(gaps)
    const center = ixCenter(ix)
    const baseDetails = {
      type, armCount: arms.length, minAngleDeg: round(minGap), maxAngleDeg: round(maxGap),
      armAnglesDeg: sorted.map(a => ({ roadId: a.roadId, angleDeg: round(a.angleDeg) })),
    }
    if (type === 'tJunction' && minGap < T.sharpArmAngleDeg) summary.arms.problematicTJunctionCount++
    if (arms.length === 3 && maxGap > T.forkMaxGapDeg) {
      summary.arms.forkClusteredCount++
      pushIssue(GEOMETRY_DIAGNOSTIC_CODES.JUNCTION_FORK_CLUSTERED, 'warning', 'intersection', ix.id,
        'Gabelung an "' + ix.id + '": Arme liegen in einem Fan von ' + (360 - maxGap).toFixed(1) + ' Grad',
        {
          nodeId: ix.nodeId ?? null, intersectionId: ix.id,
          position: posOfPoint(center, ix.layer ?? 0), layer: ix.layer ?? 0,
          details: { ...baseDetails, maxGapDeg: round(maxGap), fanWidthDeg: round(360 - maxGap) },
        })
    }
    if (minGap < T.nearParallelArmAngleDeg) {
      summary.arms.nearParallelCount++
      summary.arms.sharpUnder30Count++
      pushIssue(GEOMETRY_DIAGNOSTIC_CODES.JUNCTION_ARMS_NEAR_PARALLEL, 'warning', 'intersection', ix.id,
        'Nahezu parallele Arme an "' + ix.id + '": kleinster Winkel ' + minGap.toFixed(1) + ' Grad',
        {
          nodeId: ix.nodeId ?? null, intersectionId: ix.id,
          position: posOfPoint(center, ix.layer ?? 0), layer: ix.layer ?? 0,
          details: { ...baseDetails, thresholdDeg: T.nearParallelArmAngleDeg },
        })
    } else if (minGap < T.sharpArmAngleDeg) {
      summary.arms.sharpArmCount++
      summary.arms.sharpUnder30Count++
      pushIssue(GEOMETRY_DIAGNOSTIC_CODES.JUNCTION_ARMS_SHARP, 'warning', 'intersection', ix.id,
        'Spitzer Armwinkel an "' + ix.id + '": kleinster Winkel ' + minGap.toFixed(1) + ' Grad',
        {
          nodeId: ix.nodeId ?? null, intersectionId: ix.id,
          position: posOfPoint(center, ix.layer ?? 0), layer: ix.layer ?? 0,
          details: { ...baseDetails, thresholdDeg: T.sharpArmAngleDeg },
        })
    }
    pushTopK(armWorst, { intersectionId: ix.id, type, armCount: arms.length, minGapDeg: round(minGap), maxGapDeg: round(maxGap) },
      (a, b) => a.minGapDeg - b.minGapDeg || String(a.intersectionId).localeCompare(String(b.intersectionId)))
  }
  summary.arms.minArmGapDeg = armGaps.length ? round(minOf(armGaps)) : null
  summary.arms.meanArmGapDeg = armGaps.length ? round(armGaps.reduce((a, b) => a + b, 0) / armGaps.length) : null
  summary.arms.worst = armWorst

  // -------------------------------------------------------------------------
  // C) Spurzuschnitt und Haltelinien
  // -------------------------------------------------------------------------
  const trimByRoad = new Map()
  const capByIx = new Map()
  const capByIxInter = new Map()
  for (const ix of intersections) {
    if (!ix?.id) continue
    const total = (approachesByIx.get(ix.id) || []).length
    capByIx.set(ix.id, { total, capped: 0 })
    capByIxInter.set(ix.id, { total, capped: 0 })
  }
  const minRemainingLanes = []
  const trimWorst = []
  for (const road of roads) {
    if (!road?.id) continue
    const startIx = ixAtRoadEnd(road, 'start')
    const endIx = ixAtRoadEnd(road, 'end')
    if (!startIx && !endIx) continue
    const roadLength = roadLengthOf(road)
    const requiredStart = startIx ? ixRadius(startIx) + stopOffsetOf(startIx) : 0
    const requiredEnd = endIx ? ixRadius(endIx) + stopOffsetOf(endIx) : 0
    const maxTrim = Math.max(0, (roadLength - 8) / 2)
    const appliedStart = Math.min(requiredStart, maxTrim)
    const appliedEnd = Math.min(requiredEnd, maxTrim)
    const cappedStart = requiredStart > maxTrim + 1e-9
    const cappedEnd = requiredEnd > maxTrim + 1e-9
    const remainingLength = roadLength - appliedStart - appliedEnd
    const startCap = cappedStart ? round(requiredStart - maxTrim) : 0
    const endCap = cappedEnd ? round(requiredEnd - maxTrim) : 0
    const rec = {
      roadId: road.id, roadLength, maxTrim, requiredStart, requiredEnd,
      appliedStart, appliedEnd, cappedStart, cappedEnd, startCap, endCap, remainingLength,
      startIntersectionId: startIx?.id ?? null, endIntersectionId: endIx?.id ?? null,
      bothIntersections: !!(startIx && endIx),
      layer: road.layer ?? 0,
    }
    trimByRoad.set(road.id, rec)
    summary.trim.trimmedRoadCount++
    if (startIx && cappedStart) {
      const c = capByIx.get(startIx.id)
      if (c) c.capped++
    }
    if (endIx && cappedEnd) {
      const c = capByIx.get(endIx.id)
      if (c) c.capped++
    }
    if (startIx && endIx) {
      summary.trim.intersectionRoadCount++
      if (cappedStart || cappedEnd) {
        summary.trim.intersectionRoadCappedCount++
        summary.trim.intersectionRoadCappedEndCount += (cappedStart ? 1 : 0) + (cappedEnd ? 1 : 0)
      }
      if (cappedStart) {
        const ci = capByIxInter.get(startIx.id)
        if (ci) ci.capped++
      }
      if (cappedEnd) {
        const ci = capByIxInter.get(endIx.id)
        if (ci) ci.capped++
      }
    }
    if (cappedStart || cappedEnd) {
      summary.trim.cappedRoadCount++
      summary.trim.cappedEndCount += (cappedStart ? 1 : 0) + (cappedEnd ? 1 : 0)
      const issueIx = cappedStart ? startIx : endIx
      pushIssue(GEOMETRY_DIAGNOSTIC_CODES.ROAD_TRIM_CAPPED, 'warning', 'road', road.id,
        'Trim gekappt an Strasse "' + road.id + '": benoetigt ' + Math.max(requiredStart, requiredEnd).toFixed(2) +
          ' m, verfuegbar ' + maxTrim.toFixed(2) + ' m, Restlaenge ' + remainingLength.toFixed(2) + ' m',
        {
          roadId: road.id,
          nodeId: issueIx?.nodeId ?? null,
          intersectionId: issueIx?.id ?? null,
          position: posOfPoint({ x: (road.start.x + road.end.x) / 2, z: (road.start.z + road.end.z) / 2 }, road.layer ?? 0),
          layer: road.layer ?? 0,
          details: {
            ...rec,
            roadLength: round(roadLength), maxTrim: round(maxTrim), requiredStart: round(requiredStart),
            requiredEnd: round(requiredEnd), appliedStart: round(appliedStart), appliedEnd: round(appliedEnd),
            remainingLength: round(remainingLength), startCap: round(startCap), endCap: round(endCap),
            startIntersectionId: startIx?.id ?? null, endIntersectionId: endIx?.id ?? null,
          },
        })
      pushTopK(trimWorst, {
        roadId: road.id, remainingLength: round(remainingLength), roadLength: round(roadLength),
        requiredTrim: round(Math.max(requiredStart, requiredEnd)), maxTrim: round(maxTrim),
        cappedStart, cappedEnd, startIntersectionId: startIx?.id ?? null, endIntersectionId: endIx?.id ?? null,
      }, (a, b) => a.remainingLength - b.remainingLength || String(a.roadId).localeCompare(String(b.roadId)))
    }
    const laneIds = road.laneIds || (lanesByRoad.get(road.id) || []).map(l => l.id)
    for (const laneId of laneIds) {
      const lane = laneById.get(laneId)
      if (!lane || lane.intersectionId) continue
      const geom = analyzeLaneGeometry(lane, T.lateralAccelMax)
      if (Number.isFinite(geom.length)) minRemainingLanes.push({ laneId: lane.id, length: geom.length, roadId: road.id })
    }
  }
  for (const rec of trimByRoad.values()) {
    if (rec.cappedStart || rec.cappedEnd) {
      const remain = rec.remainingLength
      if (summary.trim.minRemainingLength === null || remain < summary.trim.minRemainingLength) summary.trim.minRemainingLength = round(remain)
    }
  }
  minRemainingLanes.sort((a, b) => a.length - b.length)
  if (minRemainingLanes.length) {
    summary.trim.minRemainingLaneLength = round(minRemainingLanes[0].length)
    summary.trim.minRemainingLaneIds = minRemainingLanes.slice(0, Math.min(10, minRemainingLanes.length)).map(x => ({ laneId: x.laneId, roadId: x.roadId, length: round(x.length) }))
  }
  summary.trim.worst = trimWorst
  const cappedIxIds = []
  let armsTotal = 0
  let armsCapped = 0
  let interArmsCapped = 0
  for (const ix of intersections) {
    if (!ix?.id) continue
    const c = capByIx.get(ix.id)
    const ci = capByIxInter.get(ix.id)
    if (!c) continue
    armsTotal += c.total
    armsCapped += c.capped
    if (ci) interArmsCapped += ci.capped
    if (c.capped > 0) {
      summary.trim.intersectionsWithCappedTrim++
      cappedIxIds.push(ix.id)
    }
    if (c.total > 0 && c.capped >= c.total) summary.trim.intersectionsAllArmsCapped++
    if (ci && ci.capped > 0) summary.trim.intersectionsWithCappedIntersectionArm++
    if (ci && ci.total > 0 && ci.capped >= ci.total) summary.trim.intersectionsAllIntersectionArmsCapped++
  }
  summary.trim.armsTotal = armsTotal
  summary.trim.armsCapped = armsCapped
  summary.trim.armsCappedShare = armsTotal ? round(armsCapped / armsTotal) : null
  summary.trim.intersectionArmsCapped = interArmsCapped
  summary.trim.intersectionArmsCappedShare = armsTotal ? round(interArmsCapped / armsTotal) : null
  summary.trim.affectedIntersectionIds = cappedIxIds.sort()
  for (const ix of intersections) {
    if (ix?.type !== 'roundabout') continue
    const c = capByIx.get(ix.id)
    if (!c) continue
    summary.roundabouts.armsTotal += c.total
    summary.roundabouts.armsCapped += c.capped
  }

  // Haltelinien und Spurenden innerhalb des nominalen Kreuzungsradius.
  const insideLaneIds = new Set()
  for (const ix of intersections) {
    if (!ix?.id) continue
    const radius = ixRadius(ix)
    const center = ixCenter(ix)
    const arms = approachesByIx.get(ix.id) || []
    for (const arm of arms) {
      const road = arm.roadId ? roadById.get(arm.roadId) : null
      const trimRec = road ? trimByRoad.get(road.id) : null
      for (const laneId of arm.incomingLaneIds) {
        const lane = laneById.get(laneId)
        if (!lane) continue
        const endpoint = lane.stopPosition || lane.end
        if (!endpoint) continue
        const dist = Math.hypot(endpoint.x - center.x, endpoint.z - center.z)
        if (dist < radius - 1e-6) {
          const laneTrimCapped = road ? !!(trimRec && ((arm.end === 'start' && trimRec.cappedStart) || (arm.end === 'end' && trimRec.cappedEnd))) : false
          summary.trim.laneEndpointInsideJunctionCount++
          insideLaneIds.add(lane.id)
          pushIssue(GEOMETRY_DIAGNOSTIC_CODES.LANE_ENDPOINT_INSIDE_JUNCTION, 'warning', 'lane', lane.id,
            'Haltelinie der Spur "' + lane.id + '" liegt ' + (radius - dist).toFixed(2) + ' m innerhalb des Kreuzungsradius "' + ix.id + '"',
            {
              laneId: lane.id,
              roadId: lane.roadId || arm.roadId || null,
              nodeId: ix.nodeId ?? null,
              intersectionId: ix.id,
              position: posOfPoint(endpoint, ix.layer ?? 0),
              layer: lane.layer ?? ix.layer ?? 0,
              details: {
                endpointKind: 'incoming-stop', distanceToCenter: round(dist), intersectionRadius: round(radius),
                penetration: round(radius - dist), trimCapped: laneTrimCapped,
                requiredTrim: round(arm.end === 'start' ? trimRec?.requiredStart : trimRec?.requiredEnd),
                appliedTrim: round(arm.end === 'start' ? trimRec?.appliedStart : trimRec?.appliedEnd),
                roadLength: round(road ? trimRec?.roadLength ?? roadLengthOf(road) : null),
              },
            })
        }
      }
      for (const laneId of arm.outgoingLaneIds) {
        const lane = laneById.get(laneId)
        if (!lane || !lane.start) continue
        const dist = Math.hypot(lane.start.x - center.x, lane.start.z - center.z)
        if (dist < radius - 1e-6) {
          const laneTrimCapped = road ? !!(trimRec && ((arm.end === 'start' && trimRec.cappedStart) || (arm.end === 'end' && trimRec.cappedEnd))) : false
          summary.trim.laneEndpointInsideJunctionCount++
          insideLaneIds.add(lane.id)
          pushIssue(GEOMETRY_DIAGNOSTIC_CODES.LANE_ENDPOINT_INSIDE_JUNCTION, 'warning', 'lane', lane.id,
            'Startpunkt der Ausfahrtsspur "' + lane.id + '" liegt ' + (radius - dist).toFixed(2) + ' m innerhalb des Kreuzungsradius "' + ix.id + '"',
            {
              laneId: lane.id,
              roadId: lane.roadId || arm.roadId || null,
              nodeId: ix.nodeId ?? null,
              intersectionId: ix.id,
              position: posOfPoint(lane.start, ix.layer ?? 0),
              layer: lane.layer ?? ix.layer ?? 0,
              details: {
                endpointKind: 'outgoing-start', distanceToCenter: round(dist), intersectionRadius: round(radius),
                penetration: round(radius - dist), trimCapped: laneTrimCapped,
                requiredTrim: round(arm.end === 'start' ? trimRec?.requiredStart : trimRec?.requiredEnd),
                appliedTrim: round(arm.end === 'start' ? trimRec?.appliedStart : trimRec?.appliedEnd),
                roadLength: round(road ? trimRec?.roadLength ?? roadLengthOf(road) : null),
              },
            })
        }
      }
    }
  }
  summary.trim.lanesWithEndpointInsideJunctionCount = insideLaneIds.size

  // -------------------------------------------------------------------------
  // D) Interne Abbiegespuren + E) Orphan-Verbindungen
  // -------------------------------------------------------------------------
  const internalLanes = lanes.filter(l => l && l.intersectionId)
  const curveValuesFinite = []
  const laneLengthValues = []
  const allCurveWorst = []
  const allLengthWorst = []
  const orphanLaneRecords = []
  const orphanIxIds = new Set()
  const orphanRoadIds = new Set()
  const curveDist = summary.internalLanes.curveSpeedBinsKmh
  let standardTurnCount = 0
  let roundaboutInternalCount = 0
  let entryCount = 0
  let exitCount = 0
  let ringCount = 0
  let parentPairCount = 0
  let directionChangeMeasured = 0
  let maneuverMismatchCount = 0

  for (const lane of internalLanes) {
    summary.internalLanes.total++
    const ix = ixById.get(lane.intersectionId) || null
    const isRoundaboutIx = ix?.type === 'roundabout'
    if (lane.type === 'entry') entryCount++
    if (lane.type === 'exit') exitCount++
    const isRing = String(lane.id).includes(':ring')
    if (isRing) ringCount++
    if (isRoundaboutIx) roundaboutInternalCount++
    const geom = analyzeLaneGeometry(lane, T.lateralAccelMax)
    laneLengthValues.push(geom.length)
    const sp = geom.supportPointCount
    if (sp <= 2) summary.internalLanes.supportPointHistogram.two++
    else if (sp <= 5) summary.internalLanes.supportPointHistogram.threeToFive++
    else if (sp <= 10) summary.internalLanes.supportPointHistogram.sixToTen++
    else summary.internalLanes.supportPointHistogram.overTen++
    const cap = geom.curveSpeedKmh
    if (Number.isFinite(cap)) {
      curveValuesFinite.push(cap)
      if (cap < 10) { curveDist.under10++; summary.internalLanes.under10Count++ }
      else if (cap < 20) { curveDist.from10to20++ }
      else if (cap < 30) curveDist.from20to30++
      else if (cap < 40) curveDist.from30to40++
      else curveDist.atLeast40++
      if (cap < 15) summary.internalLanes.under15Count++
      if (cap < 20) summary.internalLanes.under20Count++
    } else {
      summary.internalLanes.nonFiniteCurveSpeedCount++
      curveDist.atLeast40++
    }
    const fromLane = lane.fromLaneId ? laneById.get(lane.fromLaneId) || null : null
    const toLane = lane.toLaneId ? laneById.get(lane.toLaneId) || null : null
    let directionChangeDeg = null
    let dotValue = null
    let expectedManeuver = null
    if (fromLane && toLane) {
      const fromDir = normalize2(fromLane.direction?.x ?? 0, fromLane.direction?.z ?? 0)
      const outDir = normalize2(toLane.direction?.x ?? 0, toLane.direction?.z ?? 0)
      if (fromDir && outDir) {
        dotValue = clamp(dot2(fromDir, outDir), -1, 1)
        directionChangeDeg = Math.acos(dotValue) * DEG
        expectedManeuver = safeClassify(fromDir, outDir)
        parentPairCount++
        directionChangeMeasured++
      }
    }
    const declaredManeuver = lane.maneuver && TURN_MANEUVER_VALUES.has(lane.maneuver)
      ? lane.maneuver
      : (TURN_MANEUVER_VALUES.has(lane.type) ? lane.type : null)
    if (declaredManeuver) summary.internalLanes.declaredManeuverCounts[declaredManeuver]++
    else summary.internalLanes.declaredManeuverCounts.other++

    const isOrphan = !isRoundaboutIx && !isRing && geom.supportPointCount === 2 &&
      Array.isArray(lane.polyline) && lane.polyline.length === 2 && !!lane.fromLaneId && !!lane.toLaneId
    const isStandardTurn = !isRoundaboutIx && !isRing && !isOrphan &&
      (lane.type === 'straight' || lane.type === 'left' || lane.type === 'right' || lane.type === 'combined' || String(lane.id).includes(':turn'))
    if (isStandardTurn) standardTurnCount++
    const laneRec = {
      laneId: lane.id,
      intersectionId: lane.intersectionId,
      roadId: lane.roadId ?? null,
      type: lane.type ?? null,
      maneuver: declaredManeuver,
      expectedManeuver,
      length: round(geom.length),
      supportPointCount: geom.supportPointCount,
      curveSpeedKmh: Number.isFinite(cap) ? round(cap) : null,
      directionChangeDeg: round(directionChangeDeg),
      dot: round(dotValue),
      layer: lane.layer ?? null,
      position: posOfPoint(lane.start, lane.layer ?? 0),
    }
    if (Number.isFinite(cap)) {
      const rec = { ...laneRec }
      if (allCurveWorst.length < 20) allCurveWorst.push(rec)
      if (allCurveWorst.length === 20) {
        allCurveWorst.sort((a, b) => a.curveSpeedKmh - b.curveSpeedKmh)
        if (rec.curveSpeedKmh < allCurveWorst[19].curveSpeedKmh) { allCurveWorst[19] = rec; allCurveWorst.sort((a, b) => a.curveSpeedKmh - b.curveSpeedKmh) }
      } else if (allCurveWorst.length > 20) {
        allCurveWorst.sort((a, b) => a.curveSpeedKmh - b.curveSpeedKmh)
        allCurveWorst.splice(20)
      }
      if (cap < T.turnLaneTightCurveSpeedKmh) {
        summary.internalLanes.tightCurveCount++
        pushIssue(GEOMETRY_DIAGNOSTIC_CODES.TURN_LANE_TIGHT_CURVE, 'warning', 'lane', lane.id,
          'Interne Spur "' + lane.id + '" hat eine Kurvengrenze von nur ' + cap.toFixed(2) + ' km/h',
          {
            laneId: lane.id, roadId: lane.roadId ?? null, nodeId: ix?.nodeId ?? null,
            intersectionId: lane.intersectionId, position: laneRec.position, layer: lane.layer ?? null,
            details: { ...laneRec, thresholdKmh: T.turnLaneTightCurveSpeedKmh },
          })
      }
    } else {
      allCurveWorst.push(laneRec)
      if (allCurveWorst.length > 20) { allCurveWorst.sort((a, b) => (a.curveSpeedKmh ?? Infinity) - (b.curveSpeedKmh ?? Infinity)); allCurveWorst.splice(20) }
    }
    if (allLengthWorst.length < 20) allLengthWorst.push(laneRec)
    if (allLengthWorst.length > 20) { allLengthWorst.sort((a, b) => a.length - b.length); allLengthWorst.splice(20) }
    if (geom.length < T.turnLaneMinLengthM) {
      summary.internalLanes.extremelyShortCount++
      pushIssue(GEOMETRY_DIAGNOSTIC_CODES.TURN_LANE_EXTREMELY_SHORT, 'warning', 'lane', lane.id,
        'Interne Spur "' + lane.id + '" ist mit ' + geom.length.toFixed(2) + ' m extrem kurz',
        {
          laneId: lane.id, roadId: lane.roadId ?? null, nodeId: ix?.nodeId ?? null,
          intersectionId: lane.intersectionId, position: laneRec.position, layer: lane.layer ?? null,
          details: { ...laneRec, thresholdM: T.turnLaneMinLengthM },
        })
    }

    const mismatch = !!(declaredManeuver && expectedManeuver && declaredManeuver !== expectedManeuver)
    if (mismatch && !isRoundaboutIx) maneuverMismatchCount++
    if (isOrphan) {
      summary.orphans.count++
      summary.orphans.twoPointCount++
      orphanIxIds.add(lane.intersectionId)
      if (lane.roadId) orphanRoadIds.add(lane.roadId)
      if (fromLane?.roadId) orphanRoadIds.add(fromLane.roadId)
      if (toLane?.roadId) orphanRoadIds.add(toLane.roadId)
      if (declaredManeuver === 'straight') {
        summary.orphans.declaredStraightCount++
        if (dotValue !== null) {
          if (summary.orphans.minStraightDot === null || dotValue < summary.orphans.minStraightDot) summary.orphans.minStraightDot = round(dotValue)
          if (directionChangeDeg !== null) {
            if (summary.orphans.minStraightDirectionChangeDeg === null || directionChangeDeg < summary.orphans.minStraightDirectionChangeDeg) summary.orphans.minStraightDirectionChangeDeg = round(directionChangeDeg)
            if (summary.orphans.maxStraightDirectionChangeDeg === null || directionChangeDeg > summary.orphans.maxStraightDirectionChangeDeg) summary.orphans.maxStraightDirectionChangeDeg = round(directionChangeDeg)
            if (directionChangeDeg > 45) summary.orphans.straightOver45Count++
          }
        }
        if (expectedManeuver && expectedManeuver !== 'straight') summary.orphans.misclassifiedStraightCount++
      }
      if (declaredManeuver && TURN_MANEUVER_VALUES.has(declaredManeuver)) summary.orphans.declaredManeuverCounts[declaredManeuver]++
      else summary.orphans.declaredManeuverCounts.other++
      if (dotValue !== null && directionChangeDeg !== null) {
        const stats = summary.orphans.directionChangeStats
        stats.minDeg = stats.minDeg === null ? round(directionChangeDeg) : Math.min(stats.minDeg, round(directionChangeDeg))
        stats.maxDeg = stats.maxDeg === null ? round(directionChangeDeg) : Math.max(stats.maxDeg, round(directionChangeDeg))
        stats.minDot = stats.minDot === null ? round(dotValue) : Math.min(stats.minDot, round(dotValue))
        orphanLaneRecords.push({ laneId: lane.id, intersectionId: lane.intersectionId, roadId: lane.roadId ?? null, directionChangeDeg: round(directionChangeDeg), dot: round(dotValue), declaredManeuver, expectedManeuver, length: round(geom.length) })
      }
      const orphanDetails = {
        ...laneRec,
        incomingLaneId: lane.fromLaneId, outgoingLaneId: lane.toLaneId,
        incomingRoadId: fromLane?.roadId ?? null, outgoingRoadId: toLane?.roadId ?? null,
        polylineLength: round(geom.length), polylinePointCount: geom.supportPointCount,
      }
      pushIssue(GEOMETRY_DIAGNOSTIC_CODES.ORPHAN_TURN_LANE_2POINT, 'info', 'lane', lane.id,
        '2-Punkt-Notfallspur "' + lane.id + '" an Kreuzung "' + lane.intersectionId + '" (' +
          (directionChangeDeg !== null ? directionChangeDeg.toFixed(1) + ' Grad' : 'ohne Richtungsbezug') + ')',
        {
          laneId: lane.id, roadId: lane.roadId ?? null, nodeId: ix?.nodeId ?? null,
          intersectionId: lane.intersectionId, position: laneRec.position, layer: lane.layer ?? null,
          details: orphanDetails,
        })
      if (declaredManeuver === 'straight' && expectedManeuver && expectedManeuver !== 'straight') {
        pushIssue(GEOMETRY_DIAGNOSTIC_CODES.ORPHAN_STRAIGHT_MISCLASSIFIED, 'warning', 'lane', lane.id,
          '2-Punkt-Spur "' + lane.id + '" ist als geradeaus klassifiziert, weicht aber um ' +
            (directionChangeDeg ?? 0).toFixed(1) + ' Grad ab (erwartet: ' + expectedManeuver + ')',
          {
            laneId: lane.id, roadId: lane.roadId ?? null, nodeId: ix?.nodeId ?? null,
            intersectionId: lane.intersectionId, position: laneRec.position, layer: lane.layer ?? null,
            details: { ...orphanDetails, expectedManeuver, declaredManeuver },
          })
      } else if (mismatch && declaredManeuver && expectedManeuver) {
        pushIssue(GEOMETRY_DIAGNOSTIC_CODES.TURN_LANE_MANEUVER_MISMATCH, 'warning', 'lane', lane.id,
          '2-Punkt-Spur "' + lane.id + '" ist als "' + declaredManeuver + '" klassifiziert, die Geometrie entspricht "' + expectedManeuver + '"',
          {
            laneId: lane.id, roadId: lane.roadId ?? null, nodeId: ix?.nodeId ?? null,
            intersectionId: lane.intersectionId, position: laneRec.position, layer: lane.layer ?? null,
            details: { ...laneRec, ...orphanDetails, declaredManeuver, expectedManeuver },
          })
      }
    } else if (!isRoundaboutIx && !isRing && mismatch && declaredManeuver && expectedManeuver) {
      pushIssue(GEOMETRY_DIAGNOSTIC_CODES.TURN_LANE_MANEUVER_MISMATCH, 'warning', 'lane', lane.id,
        'Interne Spur "' + lane.id + '" ist als "' + declaredManeuver + '" klassifiziert, die Geometrie entspricht "' + expectedManeuver + '"',
        {
          laneId: lane.id, roadId: lane.roadId ?? null, nodeId: ix?.nodeId ?? null,
          intersectionId: lane.intersectionId, position: laneRec.position, layer: lane.layer ?? null,
          details: { ...laneRec, declaredManeuver, expectedManeuver },
        })
    }
  }
  summary.internalLanes.standardTurnLaneCount = standardTurnCount
  summary.internalLanes.roundaboutInternalLaneCount = roundaboutInternalCount
  summary.internalLanes.entryLaneCount = entryCount
  summary.internalLanes.exitLaneCount = exitCount
  summary.internalLanes.ringLaneCount = ringCount
  summary.internalLanes.parentPairCount = parentPairCount
  summary.internalLanes.directionChangeMeasuredCount = directionChangeMeasured
  summary.internalLanes.maneuverMismatchCount = maneuverMismatchCount
  if (curveValuesFinite.length) {
    summary.internalLanes.minCurveSpeedKmh = round(minOf(curveValuesFinite))
    summary.internalLanes.maxCurveSpeedKmh = round(maxOf(curveValuesFinite))
  }
  if (laneLengthValues.length) {
    summary.internalLanes.meanLength = round(laneLengthValues.reduce((a, b) => a + b, 0) / laneLengthValues.length)
    summary.internalLanes.shortestLength = round(minOf(laneLengthValues))
  }
  allCurveWorst.sort((a, b) => (a.curveSpeedKmh ?? Infinity) - (b.curveSpeedKmh ?? Infinity) || a.length - b.length)
  allLengthWorst.sort((a, b) => a.length - b.length)
  summary.internalLanes.worstCurves = allCurveWorst.slice(0, 10)
  summary.internalLanes.shortestLanes = allLengthWorst.slice(0, 10)

  summary.orphans.affectedIntersectionCount = orphanIxIds.size
  summary.orphans.affectedRoadCount = orphanRoadIds.size
  summary.orphans.affectedIntersectionIds = [...orphanIxIds].sort()
  summary.orphans.affectedRoadIds = [...orphanRoadIds].sort()
  if (orphanLaneRecords.length) {
    summary.orphans.directionChangeStats.meanDeg = round(orphanLaneRecords.reduce((s, r) => s + r.directionChangeDeg, 0) / orphanLaneRecords.length)
    orphanLaneRecords.sort((a, b) => b.directionChangeDeg - a.directionChangeDeg)
    summary.orphans.worst = orphanLaneRecords.slice(0, 10)
  }

  // -------------------------------------------------------------------------
  // F) Kreisverkehre
  // -------------------------------------------------------------------------
  const roundabouts = intersections.filter(ix => ix?.type === 'roundabout')
  summary.roundabouts.count = roundabouts.length
  const roundaboutWorst = []
  for (const ix of roundabouts) {
    const center = ixCenter(ix)
    const nominalRadius = ixRadius(ix)
    const layer = ix.layer ?? 0
    const arms = approachesByIx.get(ix.id) || []
    const internalIds = new Set(ix.internalLaneIds || [])
    for (const l of internalLanes) if (l.intersectionId === ix.id) internalIds.add(l.id)
    const ixLanes = [...internalIds].map(id => laneById.get(id)).filter(Boolean)
    const ringLanes = ixLanes.filter(l => String(l.id).includes(':ring'))
    const entryLanes = ixLanes.filter(l => l.type === 'entry')
    const exitLanes = ixLanes.filter(l => l.type === 'exit')
    const ringChangeConnections = connections.filter(c => c && c.kind === 'laneChange' && c.intersectionId === ix.id && c.fromLaneId && c.toLaneId &&
      ixLanes.some(l => l.id === c.fromLaneId) && String(c.toLaneId).includes(':ring'))
    summary.roundabouts.entryLaneCount += entryLanes.length
    summary.roundabouts.exitLaneCount += exitLanes.length
    for (const lane of [...entryLanes, ...exitLanes]) {
      const cap = analyzeLaneGeometry(lane, T.lateralAccelMax).curveSpeedKmh
      summary.roundabouts.entryExitLaneCount++
      if (Number.isFinite(cap)) {
        if (cap < 20) summary.roundabouts.entryExitBelow20Count++
        if (summary.roundabouts.entryExitMinCurveSpeedKmh === null || cap < summary.roundabouts.entryExitMinCurveSpeedKmh) summary.roundabouts.entryExitMinCurveSpeedKmh = round(cap)
      }
    }
    let minArmLength = null
    for (const arm of arms) {
      const road = arm.roadId ? roadById.get(arm.roadId) : null
      if (!road) continue
      const other = arm.end === 'start' ? road.end : road.start
      if (!other) continue
      const armLen = Math.hypot(other.x - center.x, other.z - center.z)
      if (minArmLength === null || armLen < minArmLength) minArmLength = armLen
    }
    if (minArmLength !== null) {
      if (summary.roundabouts.minArmLength === null || minArmLength < summary.roundabouts.minArmLength) summary.roundabouts.minArmLength = round(minArmLength)
    }
    summary.roundabouts.ringLaneChangeCount += ringChangeConnections.length
    const armCount = arms.length
    summary.roundabouts.armCountHistogram[String(armCount)] = (summary.roundabouts.armCountHistogram[String(armCount)] || 0) + 1
    const incomingCounts = arms.map(a => a.incomingLaneIds.length).sort((a, b) => a - b)
    const incomingKey = incomingCounts.join(',')
    summary.roundabouts.incomingLaneHistogram[incomingKey] = (summary.roundabouts.incomingLaneHistogram[incomingKey] || 0) + 1
    if (summary.roundabouts.minRingRadiusNominal === null || nominalRadius < summary.roundabouts.minRingRadiusNominal) summary.roundabouts.minRingRadiusNominal = round(nominalRadius)
    if (summary.roundabouts.maxRingRadiusNominal === null || nominalRadius > summary.roundabouts.maxRingRadiusNominal) summary.roundabouts.maxRingRadiusNominal = round(nominalRadius)

    const ringSegments = []
    const radiusSet = new Set()
    for (const lane of ringLanes) {
      const geom = analyzeLaneGeometry(lane, T.lateralAccelMax)
      const radii = geom.points.map(p => Math.hypot(p.x - center.x, p.z - center.z))
      const avgR = radii.length ? radii.reduce((s, r) => s + r, 0) / radii.length : null
      const roundedRadius = avgR !== null ? Math.round(avgR * 100) / 100 : null
      if (roundedRadius !== null) radiusSet.add(roundedRadius)
      if (avgR !== null) {
        if (summary.roundabouts.minActualRingRadius === null || avgR < summary.roundabouts.minActualRingRadius) summary.roundabouts.minActualRingRadius = round(avgR)
        if (summary.roundabouts.maxActualRingRadius === null || avgR > summary.roundabouts.maxActualRingRadius) summary.roundabouts.maxActualRingRadius = round(avgR)
      }
      const seg = { laneId: lane.id, radius: round(avgR), length: round(geom.length), supportPointCount: geom.supportPointCount, startAngleDeg: null, endAngleDeg: null }
      if (geom.points.length >= 2) {
        const a0 = normalizeDeg(Math.atan2(geom.points[0].z - center.z, geom.points[0].x - center.x) * DEG)
        const a1 = normalizeDeg(Math.atan2(geom.points[geom.points.length - 1].z - center.z, geom.points[geom.points.length - 1].x - center.x) * DEG)
        seg.startAngleDeg = round(a0)
        seg.endAngleDeg = round(a1)
      }
      ringSegments.push(seg)
      if (summary.roundabouts.minRingSegmentLength === null || geom.length < summary.roundabouts.minRingSegmentLength) summary.roundabouts.minRingSegmentLength = round(geom.length)
      if (geom.length < T.roundaboutMinRingSegmentM) {
        summary.roundabouts.shortRingSegmentCount++
        pushIssue(GEOMETRY_DIAGNOSTIC_CODES.ROUNDABOUT_RING_SEGMENT_SHORT, 'warning', 'lane', lane.id,
          'Ringsegment "' + lane.id + '" an Kreisverkehr "' + ix.id + '" ist nur ' + geom.length.toFixed(2) + ' m lang',
          {
            laneId: lane.id, roadId: lane.roadId ?? null, nodeId: ix.nodeId ?? null,
            intersectionId: ix.id,
            position: posOfPoint(geom.points[Math.floor(geom.points.length / 2)] || lane.start, layer),
            layer,
            details: { ...seg, thresholdM: T.roundaboutMinRingSegmentM, radiusNominal: round(nominalRadius) },
          })
      }
    }
    summary.roundabouts.ringSegmentCount += ringSegments.length
    const ringLaneCount = radiusSet.size || (ringLanes.length && armCount ? Math.max(1, Math.round(ringLanes.length / (armCount * 2))) : 0)
    summary.roundabouts.ringLaneCountHistogram[String(ringLaneCount)] = (summary.roundabouts.ringLaneCountHistogram[String(ringLaneCount)] || 0) + 1

    // Portale aus Ein-/Ausfahrtspuren.
    const armDetails = []
    const portals = []
    for (let ai = 0; ai < arms.length; ai++) {
      const arm = arms[ai]
      const road = arm.roadId ? roadById.get(arm.roadId) : null
      let roadWidth
      if (road) {
        const cross = getRoadCrossSection(getWidthModel(), road.id)
        if (!cross) throw new Error('Kreuzungsqualitaet: WidthModel liefert keinen Querschnitt fuer "' + road.id + '"')
        roadWidth = cross.referenceWidthM
      } else {
        // Einziger zulaessiger Fallback: die Strasse fehlt im Netz-Snapshot.
        roadWidth = Math.max(3.0, (Number.isFinite(arm?.laneCount) ? arm.laneCount : 2) * 3.0)
      }
      const right = { x: -arm.armDir.z, z: arm.armDir.x }
      const entryMatches = entryLanes.filter(l => arm.incomingLaneIds.includes(l.fromLaneId))
      const exitMatches = exitLanes.filter(l => arm.outgoingLaneIds.includes(l.toLaneId))
      const entryPts = []
      for (const l of entryMatches) if (l.end) entryPts.push({ point: l.end, laneId: l.id })
      const exitPts = []
      for (const l of exitMatches) if (l.start) exitPts.push({ point: l.start, laneId: l.id })
      const uniquePortals = []
      const addPortal = (kind, point, laneId) => {
        if (!point) return
        const dx = point.x - center.x
        const dz = point.z - center.z
        const angle = normalizeDeg(Math.atan2(dz, dx) * DEG)
        const lateral = Math.abs(dot2({ x: dx, z: dz }, right))
        let found = uniquePortals.find(p => p.kind === kind && Math.abs(p.angleDeg - angle) < 0.01 && Math.abs(p.lateral - lateral) < 0.01)
        if (!found) {
          found = { kind, angleDeg: round(angle), lateral: round(lateral), laneIds: [], point: posOfPoint(point, layer), clearance: round(lateral - roadWidth / 2) }
          uniquePortals.push(found)
        }
        if (laneId && !found.laneIds.includes(laneId)) found.laneIds.push(laneId)
      }
      for (const e of entryPts) addPortal('entry', e.point, e.laneId)
      for (const e of exitPts) addPortal('exit', e.point, e.laneId)
      for (const p of uniquePortals) portals.push({ ...p, armIndex: ai, roadId: arm.roadId })
      const entryPortal = uniquePortals.find(p => p.kind === 'entry') || null
      const exitPortal = uniquePortals.find(p => p.kind === 'exit') || null
      const portalLateral = entryPortal && exitPortal ? Math.min(entryPortal.lateral, exitPortal.lateral)
        : (entryPortal?.lateral ?? exitPortal?.lateral ?? null)
      const portalWidth = portalLateral !== null ? 2 * portalLateral : null
      const portalWidthRatio = portalWidth !== null && roadWidth > 0 ? portalWidth / roadWidth : null
      const clearance = portalLateral !== null ? portalLateral - roadWidth / 2 : null
      const armDetail = {
        armIndex: ai, roadId: arm.roadId, roadWidth: round(roadWidth),
        portalWidth: round(portalWidth), portalWidthRatio: round(portalWidthRatio),
        clearance: round(clearance), entryAngleDeg: entryPortal?.angleDeg ?? null, exitAngleDeg: exitPortal?.angleDeg ?? null,
        entryLaneIds: entryPortal?.laneIds || [], exitLaneIds: exitPortal?.laneIds || [],
        entryExitSeparationDeg: entryPortal && exitPortal ? round(shortestAngleDiffDeg(entryPortal.angleDeg, exitPortal.angleDeg)) : null,
        clearanceStatus: clearance === null ? 'unknown' : clearance < 0 ? 'inside-road' : clearance < T.roundaboutPortalTargetMarginM ? 'below-margin' : 'ok',
      }
      armDetails.push(armDetail)
      if (portalWidthRatio !== null) {
        if (summary.roundabouts.minPortalWidthRatio === null || portalWidthRatio < summary.roundabouts.minPortalWidthRatio) summary.roundabouts.minPortalWidthRatio = round(portalWidthRatio)
      }
      if (clearance !== null) {
        if (summary.roundabouts.minPortalClearance === null || clearance < summary.roundabouts.minPortalClearance) summary.roundabouts.minPortalClearance = round(clearance)
        if (clearance < 0) {
          summary.roundabouts.portalInsideCarriagewayCount++
          pushIssue(GEOMETRY_DIAGNOSTIC_CODES.ROUNDABOUT_PORTAL_TOO_NARROW, 'warning', 'road', arm.roadId,
            'Kreisverkehrsportal an "' + ix.id + '" (Strasse "' + arm.roadId + '") liegt ' + (-clearance).toFixed(2) + ' m innerhalb der Fahrbahn',
            {
              roadId: arm.roadId, nodeId: ix.nodeId ?? null, intersectionId: ix.id,
              position: entryPortal?.point || exitPortal?.point || posOfPoint(center, layer),
              layer,
              details: { ...armDetail, armIndex: ai, targetMarginM: T.roundaboutPortalTargetMarginM, severityReason: 'portalInsideCarriageway' },
            })
        } else if (clearance < T.roundaboutPortalTargetMarginM) {
          summary.roundabouts.portalBelowTargetMarginCount++
          pushIssue(GEOMETRY_DIAGNOSTIC_CODES.ROUNDABOUT_PORTAL_TOO_NARROW, 'info', 'road', arm.roadId,
            'Kreisverkehrsportal an "' + ix.id + '" (Strasse "' + arm.roadId + '") hat nur ' + clearance.toFixed(2) + ' m Randabstand (Ziel ' + T.roundaboutPortalTargetMarginM.toFixed(1) + ' m)',
            {
              roadId: arm.roadId, nodeId: ix.nodeId ?? null, intersectionId: ix.id,
              position: entryPortal?.point || exitPortal?.point || posOfPoint(center, layer),
              layer,
              details: { ...armDetail, armIndex: ai, targetMarginM: T.roundaboutPortalTargetMarginM, severityReason: 'belowTargetMargin' },
            })
        }
      }
    }
    // Winkelabstaende aller Portale im Kreis.
    const sortedPortals = [...portals].sort((a, b) => a.angleDeg - b.angleDeg)
    const portalGaps = []
    if (sortedPortals.length >= 2) {
      for (let i = 0; i < sortedPortals.length; i++) {
        const a = sortedPortals[i]
        const b = sortedPortals[(i + 1) % sortedPortals.length]
        const gap = i === sortedPortals.length - 1 ? normalizeDeg(b.angleDeg + 360 - a.angleDeg) : b.angleDeg - a.angleDeg
        portalGaps.push({ fromKind: a.kind, fromArmIndex: a.armIndex, toKind: b.kind, toArmIndex: b.armIndex, fromAngleDeg: a.angleDeg, toAngleDeg: b.angleDeg, gapDeg: round(gap), fromRoadId: a.roadId, toRoadId: b.roadId })
      }
    }
    const minPortalGap = portalGaps.length ? minOf(portalGaps.map(g => g.gapDeg)) : null
    if (minPortalGap !== null) {
      if (summary.roundabouts.minPortalGapDeg === null || minPortalGap < summary.roundabouts.minPortalGapDeg) summary.roundabouts.minPortalGapDeg = round(minPortalGap)
      if (minPortalGap < T.roundaboutMinPortalGapDeg) {
        const tight = portalGaps.filter(g => g.gapDeg < T.roundaboutMinPortalGapDeg)
        pushIssue(GEOMETRY_DIAGNOSTIC_CODES.ROUNDABOUT_PORTAL_SPACING_SMALL, 'warning', 'intersection', ix.id,
          'Kreisverkehr "' + ix.id + '": Portalabstand nur ' + minPortalGap.toFixed(1) + ' Grad (Mindestwert ' + T.roundaboutMinPortalGapDeg + ')',
          {
            nodeId: ix.nodeId ?? null, intersectionId: ix.id, position: posOfPoint(center, layer), layer,
            details: { minPortalGapDeg: round(minPortalGap), thresholdDeg: T.roundaboutMinPortalGapDeg, tightPortals: tight, portalGapsDeg: portalGaps.map(g => g.gapDeg) },
          })
      }
    }

    // Erreichbarkeit aller Ausgangsspuren (RoutingGraph: keine internen Spurwechsel).
    const outgoingLaneIds = []
    const incomingLaneIds = []
    for (const arm of arms) {
      for (const id of arm.outgoingLaneIds) if (!outgoingLaneIds.includes(id)) outgoingLaneIds.push(id)
      for (const id of arm.incomingLaneIds) if (!incomingLaneIds.includes(id)) incomingLaneIds.push(id)
    }
    const outgoingSet = new Set(outgoingLaneIds)
    const succAdj = new Map()
    for (const c of connections) {
      if (!c || c.kind !== 'successor' || !c.fromLaneId || !c.toLaneId) continue
      let arr = succAdj.get(c.fromLaneId)
      if (!arr) { arr = []; succAdj.set(c.fromLaneId, arr) }
      arr.push(c.toLaneId)
    }
    const reachableOutgoing = new Set()
    const reachableFrom = new Map()
    for (const inId of incomingLaneIds) {
      const seen = new Set([inId])
      const q = [inId]
      const reached = new Set()
      for (let qi = 0; qi < q.length; qi++) {
        const cur = q[qi]
        for (const next of succAdj.get(cur) || []) {
          const lane = laneById.get(next)
          if (!lane) continue
          if (outgoingSet.has(next)) { reached.add(next); reachableOutgoing.add(next) }
          if (lane.intersectionId && !seen.has(next)) { seen.add(next); q.push(next) }
        }
      }
      reachableFrom.set(inId, reached)
    }
    let unreachablePairCount = 0
    for (const inId of incomingLaneIds) {
      const reached = reachableFrom.get(inId) || new Set()
      for (const outId of outgoingLaneIds) if (!reached.has(outId)) unreachablePairCount++
    }
    const unreachableOutgoing = outgoingLaneIds.filter(id => !reachableOutgoing.has(id))
    summary.roundabouts.outgoingLaneCount += outgoingLaneIds.length
    summary.roundabouts.incomingLaneCount += incomingLaneIds.length
    summary.roundabouts.unreachableOutgoingCount += unreachableOutgoing.length
    summary.roundabouts.unreachablePairCount += unreachablePairCount
    if (unreachableOutgoing.length) {
      summary.roundabouts.roundaboutsWithUnreachableOutgoing++
      summary.roundabouts.allOutgoingReachable = false
      for (const laneId of unreachableOutgoing) {
        const lane = laneById.get(laneId)
        pushIssue(GEOMETRY_DIAGNOSTIC_CODES.ROUNDABOUT_OUTGOING_UNREACHABLE, 'error', 'lane', laneId,
          'Ausgangsspur "' + laneId + '" des Kreisverkehrs "' + ix.id + '" ist von keiner Zufahrt erreichbar',
          {
            laneId, roadId: lane?.roadId ?? null, nodeId: ix.nodeId ?? null, intersectionId: ix.id,
            position: lane?.start ? posOfPoint(lane.start, layer) : posOfPoint(center, layer), layer,
            details: {
              incomingLaneCount: incomingLaneIds.length, outgoingLaneCount: outgoingLaneIds.length,
              reachableOutgoingLaneIds: [...reachableOutgoing].sort(),
              unreachableOutgoingLaneIds: unreachableOutgoing,
              unreachableIncomingOutgoingPairs: unreachablePairCount,
              internalLaneChangesDisabled: true,
            },
          })
      }
    }
    const item = {
      intersectionId: ix.id, armCount, ringLaneCount, ringRadiusNominal: round(nominalRadius),
      minArmLength: round(minArmLength),
      ringSegmentCount: ringSegments.length, minRingSegmentLength: ringSegments.length ? round(minOf(ringSegments.map(s => s.length))) : null,
      minPortalGapDeg: round(minPortalGap),
      minPortalClearance: armDetails.reduce((m, a) => (a.clearance !== null && (m === null || a.clearance < m) ? a.clearance : m), null),
      minPortalWidthRatio: armDetails.reduce((m, a) => (a.portalWidthRatio !== null && (m === null || a.portalWidthRatio < m) ? a.portalWidthRatio : m), null),
      incomingLaneCount: incomingLaneIds.length, outgoingLaneCount: outgoingLaneIds.length,
      incomingLanesPerArm: incomingCounts,
      unreachableOutgoingLaneIds: unreachableOutgoing,
      unreachableOutgoingCount: unreachableOutgoing.length,
      unreachableIncomingOutgoingPairs: unreachablePairCount,
      ringLaneChangeCount: ringChangeConnections.length,
      ringSegments,
      arms: armDetails,
      portalGaps,
    }
    summary.roundabouts.items.push(item)
    roundaboutWorst.push({ intersectionId: ix.id, minPortalGapDeg: round(minPortalGap), minPortalClearance: item.minPortalClearance, minRingSegmentLength: item.minRingSegmentLength, minArmLength: item.minArmLength, unreachableOutgoingCount: unreachableOutgoing.length })
  }
  roundaboutWorst.sort((a, b) => (b.unreachableOutgoingCount - a.unreachableOutgoingCount) ||
    ((a.minPortalGapDeg ?? 360) - (b.minPortalGapDeg ?? 360)))
  summary.roundabouts.worst = roundaboutWorst.slice(0, 10)

  // -------------------------------------------------------------------------
  // G) Ebenen und Rampen (oeffentliche Rampen; Parkhaus-Rampen ausgegrenzt)
  // -------------------------------------------------------------------------
  const publicRampRoads = roads.filter(r => r && !isGarageRoad(r) && r.type === 'ramp')
  summary.ramps.publicRampRoadCount = publicRampRoads.length
  const rampRelatedRoad = road => !road || isGarageRoad(road) ? false : (
    road.type === 'ramp' || /^r-(ramp|upper)-/.test(String(road.id || ''))
  )
  const publicRampLaneIds = new Set()
  const upperDeckLaneIds = new Set()
  for (const lane of lanes) {
    if (!lane?.id) continue
    const road = lane.roadId ? roadById.get(lane.roadId) : null
    if (isGarageRoad(road)) continue
    if (rampRelatedRoad(road) || lane.type === 'ramp' || lane.layer !== 0) {
      if (road?.type === 'ramp' || lane.type === 'ramp' || /ramp/i.test(String(road?.id || '')) || /ramp/i.test(String(lane.id))) {
        if (road?.type === 'ramp' || lane.type === 'ramp' || /^r-ramp-/.test(String(road?.id || ''))) publicRampLaneIds.add(lane.id)
      }
      if ((lane.layer ?? 0) !== 0 || /^r-upper-/.test(String(road?.id || ''))) upperDeckLaneIds.add(lane.id)
    }
  }
  summary.ramps.publicRampLaneCount = publicRampLaneIds.size
  summary.ramps.upperDeckLaneCount = upperDeckLaneIds.size
  const publicLayerConnections = []
  for (const conn of connections) {
    if (!conn || conn.kind !== 'layerTransition') continue
    const fromLane = laneById.get(conn.fromLaneId)
    const toLane = laneById.get(conn.toLaneId)
    const fromRoad = fromLane ? roadById.get(fromLane.roadId) : null
    const toRoad = toLane ? roadById.get(toLane.roadId) : null
    if (isGarageRoad(fromRoad) || isGarageRoad(toRoad) || isGarageRoad(roadById.get(conn.roadId))) {
      summary.ramps.garageLayerTransitionCountExcluded++
      continue
    }
    publicLayerConnections.push({ conn, fromLane, toLane, fromRoad, toRoad })
  }
  summary.ramps.publicLayerTransitionCount = publicLayerConnections.length
  for (const { fromLane, toLane } of publicLayerConnections) {
    if (fromLane?.id) publicRampLaneIds.add(fromLane.id)
    if (toLane?.id) publicRampLaneIds.add(toLane.id)
  }

  const longAdj = buildAdjacency(lanes, connections, { onlyLongitudinal: true })
  const reachAdj = buildAdjacency(lanes, connections, { includeLaneChange: true, onlyLongitudinal: false })
  const groundStartSeeds = []
  for (const lane of lanes) {
    if (!lane?.id || lane.intersectionId) continue
    const road = lane.roadId ? roadById.get(lane.roadId) : null
    if (!road || isGarageRoad(road)) continue
    if ((lane.layer ?? road.layer ?? 0) !== 0) continue
    if (road.type === 'ramp' || lane.type === 'ramp') continue
    if ((longAdj.incoming.get(lane.id) || []).length === 0) groundStartSeeds.push(lane.id)
  }
  const groundReach = reachableFromSeeds(groundStartSeeds, reachAdj)
  const canReachGroundLevel = startLaneId => {
    if (!startLaneId || !laneById.has(startLaneId)) return false
    const seen = new Set([startLaneId])
    const q = [startLaneId]
    for (let qi = 0; qi < q.length; qi++) {
      const cur = q[qi]
      const curLane = laneById.get(cur)
      if (curLane && !curLane.intersectionId && curLane.id !== startLaneId) {
        const road = curLane.roadId ? roadById.get(curLane.roadId) : null
        if (road && !isGarageRoad(road) && (curLane.layer ?? road.layer ?? 0) === 0 && road.type !== 'ramp') return true
      }
      for (const next of reachAdj.outgoing.get(cur) || []) {
        if (!seen.has(next)) { seen.add(next); q.push(next) }
      }
    }
    return false
  }
  const rampItems = []
  for (const { conn, fromLane, toLane, fromRoad, toRoad } of publicLayerConnections) {
    if (!fromLane || !toLane) continue
    const fromEndY = Number.isFinite(fromLane.endY) ? fromLane.endY : (Number.isFinite(fromLane.startY) ? fromLane.startY : 0)
    const fromStartY = Number.isFinite(fromLane.startY) ? fromLane.startY : fromEndY
    const toStartY = Number.isFinite(toLane.startY) ? toLane.startY : (Number.isFinite(toLane.endY) ? toLane.endY : 0)
    const toEndY = Number.isFinite(toLane.endY) ? toLane.endY : toStartY
    const fromGeom = analyzeLaneGeometry(fromLane, T.lateralAccelMax)
    const toGeom = analyzeLaneGeometry(toLane, T.lateralAccelMax)
    const fromSlope = Math.abs(fromEndY - fromStartY) / Math.max(1e-6, fromGeom.length)
    const toSlope = Math.abs(toEndY - toStartY) / Math.max(1e-6, toGeom.length)
    const maxSlope = Math.max(fromSlope, toSlope)
    const gap = distance2(fromLane.end, toLane.start)
    const layerDelta = (toLane.layer ?? 0) - (fromLane.layer ?? 0)
    const heightJump = Math.abs(fromEndY - toStartY)
    const fromReachable = groundReach.has(fromLane.id)
    const returnPath = canReachGroundLevel(toLane.id)
    const fromPred = (longAdj.incoming.get(fromLane.id) || []).length
    const fromSucc = (longAdj.outgoing.get(fromLane.id) || []).length
    const toPred = (longAdj.incoming.get(toLane.id) || []).length
    const toSucc = (longAdj.outgoing.get(toLane.id) || []).length
    const item = {
      connectionId: conn.id, fromLaneId: fromLane.id, toLaneId: toLane.id,
      fromRoadId: fromLane.roadId ?? null, toRoadId: toLane.roadId ?? null,
      fromLayer: fromLane.layer ?? null, toLayer: toLane.layer ?? null, layerDelta,
      endpointGap: round(gap), heightJump: round(heightJump),
      fromStartY: round(fromStartY), fromEndY: round(fromEndY), toStartY: round(toStartY), toEndY: round(toEndY),
      fromLength: round(fromGeom.length), toLength: round(toGeom.length),
      fromSlope: round(fromSlope), toSlope: round(toSlope), maxSlope: round(maxSlope),
      approachReachableFromGround: fromReachable, hasReturnPathToGround: returnPath,
      fromPredecessorCount: fromPred, fromSuccessorCount: fromSucc,
      toPredecessorCount: toPred, toSuccessorCount: toSucc,
    }
    rampItems.push(item)
    if (summary.ramps.maxEndpointGap === null || gap > summary.ramps.maxEndpointGap) summary.ramps.maxEndpointGap = round(gap)
    if (summary.ramps.maxHeightJump === null || heightJump > summary.ramps.maxHeightJump) summary.ramps.maxHeightJump = round(heightJump)
    if (summary.ramps.maxSlope === null || maxSlope > summary.ramps.maxSlope) summary.ramps.maxSlope = round(maxSlope)
    if (!fromReachable) summary.ramps.unreachableFromGroundCount++
    if (!returnPath) summary.ramps.noReturnPathCount++
    if (fromReachable && returnPath) summary.ramps.bidirectionalUsableCount++
    const pos = posOfPoint(fromLane.end, fromLane.layer ?? 0)
    if (Math.abs(layerDelta) !== 1 || !Number.isFinite(gap) || gap > T.layerLinkMaxGapM) {
      pushIssue(GEOMETRY_DIAGNOSTIC_CODES.LAYER_TRANSITION_GAP, 'warning', 'connection', conn.id,
        'Ebenenverbindung "' + conn.id + '" hat unzulaessigen Abstand ' + gap.toFixed(2) + ' m oder Ebenensprung ' + layerDelta,
        {
          laneId: fromLane.id, roadId: fromLane.roadId ?? null, intersectionId: conn.intersectionId ?? null,
          position: pos, layer: fromLane.layer ?? null,
          details: { ...item, maxGapM: T.layerLinkMaxGapM },
        })
    }
    if (heightJump > T.layerLinkMaxHeightJumpM) {
      pushIssue(GEOMETRY_DIAGNOSTIC_CODES.LAYER_TRANSITION_HEIGHT_JUMP, 'warning', 'connection', conn.id,
        'Ebenenverbindung "' + conn.id + '" hat einen Hoehensprung von ' + heightJump.toFixed(2) + ' m',
        {
          laneId: fromLane.id, roadId: fromLane.roadId ?? null, intersectionId: conn.intersectionId ?? null,
          position: pos, layer: fromLane.layer ?? null,
          details: { ...item, maxHeightJumpM: T.layerLinkMaxHeightJumpM },
        })
    }
    if (maxSlope > T.rampMaxSlope) {
      summary.ramps.steepSlopeCount++
      pushIssue(GEOMETRY_DIAGNOSTIC_CODES.RAMP_SLOPE_TOO_STEEP, 'warning', 'connection', conn.id,
        'Rampe "' + conn.id + '" hat eine Steigung von ' + (maxSlope * 100).toFixed(1) + ' % (Grenze ' + (T.rampMaxSlope * 100).toFixed(0) + ' %)',
        {
          laneId: fromLane.id, roadId: fromLane.roadId ?? null, intersectionId: conn.intersectionId ?? null,
          position: pos, layer: fromLane.layer ?? null,
          details: { ...item, maxSlopePercent: T.rampMaxSlope * 100 },
        })
    }
    if (!fromReachable) {
      pushIssue(GEOMETRY_DIAGNOSTIC_CODES.LAYER_TRANSITION_UNREACHABLE, 'warning', 'connection', conn.id,
        'Ebenenverbindung "' + conn.id + '" ist von der oeffentlichen Ebene 0 aus nicht erreichbar (Quellspur "' + fromLane.id + '")',
        {
          laneId: fromLane.id, roadId: fromLane.roadId ?? null, intersectionId: conn.intersectionId ?? null,
          position: pos, layer: fromLane.layer ?? null,
          details: { ...item },
        })
    }
    if (!returnPath) {
      pushIssue(GEOMETRY_DIAGNOSTIC_CODES.LAYER_TRANSITION_NO_RETURN_PATH, 'warning', 'connection', conn.id,
        'Von Zielspur "' + toLane.id + '" der Ebenenverbindung "' + conn.id + '" existiert kein Rueckweg zur oeffentlichen Ebene 0',
        {
          laneId: toLane.id, roadId: toLane.roadId ?? null, intersectionId: conn.intersectionId ?? null,
          position: posOfPoint(toLane.start, toLane.layer ?? 0), layer: toLane.layer ?? null,
          details: { ...item },
        })
    }
  }
  summary.ramps.items = rampItems

  const rampRelatedLaneIds = new Set([...publicRampLaneIds, ...upperDeckLaneIds])
  for (const { fromLane, toLane } of publicLayerConnections) {
    if (fromLane?.id) rampRelatedLaneIds.add(fromLane.id)
    if (toLane?.id) rampRelatedLaneIds.add(toLane.id)
  }
  for (const lane of lanes) {
    if (!lane?.id || lane.intersectionId) continue
    const road = lane.roadId ? roadById.get(lane.roadId) : null
    if (!road || isGarageRoad(road)) continue
    if (road.type === 'ramp' || lane.type === 'ramp' || /^r-(ramp|upper)-/.test(String(road.id || ''))) rampRelatedLaneIds.add(lane.id)
  }
  const deadEnds = []
  for (const laneId of [...rampRelatedLaneIds].sort()) {
    const lane = laneById.get(laneId)
    if (!lane) continue
    const predCount = (longAdj.incoming.get(lane.id) || []).length
    const succCount = (longAdj.outgoing.get(lane.id) || []).length
    const missingPred = predCount === 0
    const missingSucc = succCount === 0
    if (!missingPred && !missingSucc) continue
    const road = lane.roadId ? roadById.get(lane.roadId) : null
    const forward = lane.travel !== 'reverse'
    const startNodeId = forward ? road?.startNodeId : road?.endNodeId
    const endNodeId = forward ? road?.endNodeId : road?.startNodeId
    const deadEnd = {
      laneId: lane.id, roadId: lane.roadId ?? null, layer: lane.layer ?? null,
      laneType: lane.type ?? null, roadType: road?.type ?? null, travel: lane.travel ?? null,
      missingPred, missingSucc, predecessorCount: predCount, successorCount: succCount,
      startNodeId: startNodeId ?? null, endNodeId: endNodeId ?? null,
      startY: finiteOrNull(lane.startY), endY: finiteOrNull(lane.endY),
    }
    deadEnds.push(deadEnd)
    summary.ramps.deadEndLaneCount++
    if (missingPred) summary.ramps.deadEndsMissingPred++
    if (missingSucc) summary.ramps.deadEndsMissingSucc++
    const missingText = [missingPred ? 'Vorgaenger' : null, missingSucc ? 'Nachfolger' : null].filter(Boolean).join(' und ')
    const endPos = missingSucc ? lane.end : lane.start
    pushIssue(GEOMETRY_DIAGNOSTIC_CODES.RAMP_DEAD_END, 'warning', 'lane', lane.id,
      'Rampen-/Ebenenspur "' + lane.id + '" ist eine Sackgasse (fehlend: ' + missingText + ')',
      {
        laneId: lane.id, roadId: lane.roadId ?? null,
        nodeId: missingSucc ? (endNodeId ?? null) : (startNodeId ?? null),
        intersectionId: null,
        position: posOfPoint(endPos, lane.layer ?? 0), layer: lane.layer ?? null,
        details: deadEnd,
      })
  }
  summary.ramps.deadEnds = deadEnds

  // -------------------------------------------------------------------------
  // Zusammenfassung der Befunde
  // -------------------------------------------------------------------------
  const byCode = {}
  for (const issue of issues) {
    byCode[issue.code] = (byCode[issue.code] || 0) + 1
    summary.issues.total++
    summary.issues[issue.severity] = (summary.issues[issue.severity] || 0) + 1
  }
  summary.issues.byCode = byCode

  return {
    version: INTERSECTION_QUALITY_VERSION,
    thresholds: { ...GEOMETRY_THRESHOLDS },
    summary,
    issues,
  }
}

export { TURN_MANEUVER_VALUES as QUALITY_TURN_MANEUVERS }
