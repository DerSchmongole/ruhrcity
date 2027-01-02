// G1-A1: Zentrales Lane-Breitenmodell (width-v1), reiner Kern ohne Three.js,
// DOM, fs oder Netzwerkzugriffe. Legacy-Adapter und Strict-Resolver teilen sich
// dieselben Ergebnisstrukturen; gespeicherte Breiten bleiben in den Specs,
// abgeleitete Werte werden eingefroren zurueckgegeben. Clearance-/Sicherheits-
// abstände sind nicht Teil dieses Moduls.
import { MODES, NUMERIC_TOLERANCE, SCHEMA_VERSIONS } from './design-specs.js'
import {
  INTERSECTION_TYPES,
  LANE_TYPES,
  isFiniteNumber,
  isLaneType,
  rightOf,
} from './network-types.js'
import { getTemplate } from './intersection-templates.js'

const VERSION = SCHEMA_VERSIONS.width
const WIDTH_BASIS = 'carriageway-incl-median'
const MIN_LANE_WIDTH = 2.25
const LEGACY_INTERNAL_FALLBACK_WIDTH_M = 2.3
const LEGACY_RING_FALLBACK_WIDTH_M = 3.25
const MEDIAN_TYPES = Object.freeze(['painted', 'raised', 'none'])
const ROAD_SOURCES = Object.freeze(['generator', 'explicit', 'legacy-uniform'])
const LANE_SOURCES = Object.freeze(['template', 'endpoint-derived', 'explicit', 'legacy-assumption'])
const ROLES = Object.freeze(['travel', 'turn', 'ring', 'entry', 'exit', 'ramp', 'parking', 'access'])
const PROVENANCES = Object.freeze([
  'cross-section', 'explicit-profile', 'template', 'intersection-spec',
  'legacy-uniform', 'legacy-assumption', 'legacy-template', 'unresolved',
])

export const WIDTH_CODES = Object.freeze({
  WIDTH_SPEC_MISSING: 'WIDTH_SPEC_MISSING',
  WIDTH_SPEC_UNEXPECTED: 'WIDTH_SPEC_UNEXPECTED',
  WIDTH_SPEC_VERSION_UNSUPPORTED: 'WIDTH_SPEC_VERSION_UNSUPPORTED',
  WIDTH_SPEC_SOURCE_UNSUPPORTED: 'WIDTH_SPEC_SOURCE_UNSUPPORTED',
  WIDTH_BASIS_UNSUPPORTED: 'WIDTH_BASIS_UNSUPPORTED',
  WIDTH_REFERENCE_MISMATCH: 'WIDTH_REFERENCE_MISMATCH',
  WIDTH_SECTION_SUM_MISMATCH: 'WIDTH_SECTION_SUM_MISMATCH',
  WIDTH_MEDIAN_INVALID: 'WIDTH_MEDIAN_INVALID',
  WIDTH_SHOULDERS_INVALID: 'WIDTH_SHOULDERS_INVALID',
  WIDTH_LANE_SLOT_INVALID: 'WIDTH_LANE_SLOT_INVALID',
  WIDTH_LANE_SLOT_COUNT_MISMATCH: 'WIDTH_LANE_SLOT_COUNT_MISMATCH',
  WIDTH_LANE_SLOT_ORDER_INVALID: 'WIDTH_LANE_SLOT_ORDER_INVALID',
  MEDIAN_OVERLAP: 'MEDIAN_OVERLAP',
  LANE_OUTSIDE_CARRIAGEWAY: 'LANE_OUTSIDE_CARRIAGEWAY',
  LANE_BELOW_MIN_WIDTH: 'LANE_BELOW_MIN_WIDTH',
  LANE_PROFILE_EMPTY: 'LANE_PROFILE_EMPTY',
  LANE_PROFILE_INTERPOLATION_UNSUPPORTED: 'LANE_PROFILE_INTERPOLATION_UNSUPPORTED',
  LANE_PROFILE_NON_MONOTONIC: 'LANE_PROFILE_NON_MONOTONIC',
  LANE_PROFILE_NEGATIVE_WIDTH: 'LANE_PROFILE_NEGATIVE_WIDTH',
  LANE_PROFILE_INVALID_VALUE: 'LANE_PROFILE_INVALID_VALUE',
  LANE_PROFILE_COVERAGE_MISMATCH: 'LANE_PROFILE_COVERAGE_MISMATCH',
  LANE_PROFILE_SLOT_MISMATCH: 'LANE_PROFILE_SLOT_MISMATCH',
  INTERNAL_SURFACE_UNRESOLVED: 'INTERNAL_SURFACE_UNRESOLVED',
  LEGACY_ASSUMPTION_USED: 'LEGACY_ASSUMPTION_USED',
  WIDTH_RING_INVALID: 'WIDTH_RING_INVALID',
  WIDTH_RING_LANE_COUNT_MISMATCH: 'WIDTH_RING_LANE_COUNT_MISMATCH',
  WIDTH_RING_NONUNIFORM_UNSUPPORTED: 'WIDTH_RING_NONUNIFORM_UNSUPPORTED',
  WIDTH_RING_SOURCE_CONFLICT: 'WIDTH_RING_SOURCE_CONFLICT',
  WIDTH_LANE_GEOMETRY_INVALID: 'WIDTH_LANE_GEOMETRY_INVALID',
  WIDTH_INPUT_INVALID: 'WIDTH_INPUT_INVALID',
  WIDTH_MODEL_INVALID: 'WIDTH_MODEL_INVALID',
  WIDTH_MODEL_INVARIANT: 'WIDTH_MODEL_INVARIANT',
})

const INFORMATIONAL_CODES = new Set([
  WIDTH_CODES.INTERNAL_SURFACE_UNRESOLVED,
  WIDTH_CODES.LEGACY_ASSUMPTION_USED,
])
const MODEL_STATES = new WeakMap()
const C = WIDTH_CODES

export class WidthModelError extends Error {
  constructor(issues = [], message = null) {
    const list = Array.isArray(issues) ? issues : []
    const codes = list.slice(0, 5).map(issue => issue && issue.code ? issue.code : 'UNKNOWN').join(', ')
    super(message || ('WidthModel-Strict-Validierung fehlgeschlagen: ' + list.length +
      ' Problem(e)' + (codes ? ' [' + codes + ']' : '')))
    this.name = 'WidthModelError'
    this.code = C.WIDTH_MODEL_INVALID
    this.issues = Object.freeze([...list])
  }
}

function compareText(a, b) {
  if (a === b) return 0
  return a < b ? -1 : 1
}

function isPlainObject(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}

function finiteOrNull(value) {
  return isFiniteNumber(value) ? value : null
}

function isFinitePoint(point) {
  return !!point && isPlainObject(point) && isFiniteNumber(point.x) && isFiniteNumber(point.z)
}

function makeIssue(code, entityType, entityId, message, fields = {}) {
  return Object.freeze({
    code,
    entityType,
    entityId: typeof entityId === 'string' && entityId ? entityId : null,
    message,
    fields: deepFreeze({ ...fields }),
  })
}

function sortIssues(list) {
  return [...list].sort((a, b) =>
    compareText(a.entityType, b.entityType) ||
    compareText(a.entityId || '', b.entityId || '') ||
    compareText(a.code, b.code) ||
    compareText(a.message, b.message))
}

function deepFreeze(value, seen = new Set()) {
  if (!value || typeof value !== 'object' || seen.has(value)) return value
  seen.add(value)
  if (Array.isArray(value)) {
    for (const item of value) deepFreeze(item, seen)
    return Object.freeze(value)
  }
  if (isPlainObject(value)) {
    for (const key of Object.keys(value)) deepFreeze(value[key], seen)
    return Object.freeze(value)
  }
  return value
}

// Gekapselte, schreibgeschuetzte Map-Ansicht: Lesen funktioniert wie bei Map,
// mutierende Methoden werfen TypeError. Der interne Map bleibt unerreichbar.
function readonlyMap(map, label) {
  const blocked = new Set(['set', 'delete', 'clear'])
  let proxy
  proxy = new Proxy(map, {
    get(target, prop) {
      if (blocked.has(prop)) {
        return function readonlyBlocked() {
          throw new TypeError(label + ' ist schreibgeschuetzt')
        }
      }
      if (prop === 'forEach') {
        return function readonlyForEach(callback, thisArg) {
          if (typeof callback !== 'function') {
            throw new TypeError('Map.prototype.forEach: callback muss eine Funktion sein')
          }
          return Map.prototype.forEach.call(target,
            (value, key) => callback.call(thisArg, value, key, proxy))
        }
      }
      const value = Reflect.get(target, prop, target)
      return typeof value === 'function' ? value.bind(target) : value
    },
    set() { throw new TypeError(label + ' ist schreibgeschuetzt') },
    defineProperty() { throw new TypeError(label + ' ist schreibgeschuetzt') },
    deleteProperty() { throw new TypeError(label + ' ist schreibgeschuetzt') },
  })
  return proxy
}

function extractCollection(network, getterName, fieldName) {
  if (!network || typeof network !== 'object') return null
  if (typeof network[getterName] === 'function') {
    const list = network[getterName]()
    if (!Array.isArray(list)) throw new TypeError('createWidthModel: ' + getterName + ' muss ein Array liefern')
    return list
  }
  const collection = network[fieldName]
  if (collection instanceof Map) return [...collection.values()]
  if (Array.isArray(collection)) return collection
  if (collection && typeof collection.values === 'function') return [...collection.values()]
  return null
}

function indexEntities(list, entityType) {
  const map = new Map()
  for (const item of list) {
    if (!item || typeof item !== 'object' || typeof item.id !== 'string' || !item.id.trim()) {
      throw new TypeError('createWidthModel: jede Entitaet (' + entityType + ') braucht eine nichtleere String-ID')
    }
    if (map.has(item.id)) {
      throw new TypeError('createWidthModel: doppelte ' + entityType + '-ID "' + item.id + '"')
    }
    map.set(item.id, item)
  }
  return new Map([...map.entries()].sort((a, b) => compareText(a[0], b[0])))
}

function normalizeNetwork(network) {
  if (!network || typeof network !== 'object') {
    throw new TypeError('createWidthModel: Netzwerkobjekt erforderlich')
  }
  const rawRoads = extractCollection(network, 'getAllRoads', 'roads')
  const rawLanes = extractCollection(network, 'getAllLanes', 'lanes')
  if (!rawRoads) throw new TypeError('createWidthModel: Netzwerk mit roads/Straszen erforderlich')
  if (!rawLanes) throw new TypeError('createWidthModel: Netzwerk mit lanes/Spuren erforderlich')
  const rawIntersections = extractCollection(network, 'getAllIntersections', 'intersections') || []
  const roads = [...indexEntities(rawRoads, 'road').values()]
  const lanes = [...indexEntities(rawLanes, 'lane').values()]
  const intersections = [...indexEntities(rawIntersections, 'intersection').values()]
  const roadsById = new Map(roads.map(road => [road.id, road]))
  const lanesById = new Map(lanes.map(lane => [lane.id, lane]))
  const intersectionsById = new Map(intersections.map(ix => [ix.id, ix]))
  const externalLanesByRoad = new Map()
  for (const lane of lanes) {
    if (isInternalLane(lane) || typeof lane.roadId !== 'string') continue
    let list = externalLanesByRoad.get(lane.roadId)
    if (!list) { list = []; externalLanesByRoad.set(lane.roadId, list) }
    list.push(lane)
  }
  return { roads, lanes, intersections, roadsById, lanesById, intersectionsById, externalLanesByRoad }
}

function isInternalLane(lane) {
  return lane.isInternal === true ||
    (typeof lane.intersectionId === 'string' && lane.intersectionId.length > 0)
}

function rawPolylineLength(points) {
  let total = 0
  for (let i = 1; i < points.length; i++) {
    total += Math.hypot(points[i].x - points[i - 1].x, points[i].z - points[i - 1].z)
  }
  return total
}

function extractLaneGeometry(lane) {
  let points = null
  if (Array.isArray(lane.polyline) && lane.polyline.length >= 2) {
    const valid = lane.polyline.every(point => isFinitePoint(point))
    if (valid) points = lane.polyline.map(point => ({ x: point.x, z: point.z }))
  }
  if (!points && isFinitePoint(lane.start) && isFinitePoint(lane.end)) {
    points = [{ x: lane.start.x, z: lane.start.z }, { x: lane.end.x, z: lane.end.z }]
  }
  const length = isFiniteNumber(lane.length) && lane.length > 0 ? lane.length : null
  const startY = isFiniteNumber(lane.startY) ? lane.startY : 0
  const endY = isFiniteNumber(lane.endY) ? lane.endY : startY
  if (!points) return deepFreeze({ valid: false, length, polyline: null, polyLen: 0, startY, endY })
  const polyLen = rawPolylineLength(points)
  return deepFreeze({
    valid: length !== null && polyLen > 1e-9,
    length,
    polyline: points,
    polyLen,
    startY,
    endY,
  })
}

function deriveRole(lane, road, ix, internal) {
  if (internal) {
    if (lane.type === LANE_TYPES.ENTRY) return 'entry'
    if (lane.type === LANE_TYPES.EXIT) return 'exit'
    if (ix && ix.type === INTERSECTION_TYPES.ROUNDABOUT) return 'ring'
    if (lane.type === LANE_TYPES.RAMP) return 'ramp'
    if (lane.type === LANE_TYPES.PARKING) return 'parking'
    return 'turn'
  }
  if (lane.type === LANE_TYPES.RAMP || (road && road.type === 'ramp')) return 'ramp'
  if (lane.type === LANE_TYPES.PARKING || (road && road.type === 'parking')) return 'parking'
  if (road && road.type === 'access') return 'access'
  return 'travel'
}

function legacyRingWidthFor(ix) {
  const option = ix && ix.options && ix.options.ringLaneWidth
  if (isFiniteNumber(option) && option > 0) return option
  const template = ix ? getTemplate(ix.type) : null
  if (template && isFiniteNumber(template.ringLaneWidth) && template.ringLaneWidth > 0) return template.ringLaneWidth
  return LEGACY_RING_FALLBACK_WIDTH_M
}

function legacyRingLaneCount(ix) {
  const raw = ix && ix.options ? ix.options.ringLanes : undefined
  if (!isFiniteNumber(raw)) return 1
  return Math.max(1, Math.trunc(raw))
}

function laneBaseType(road) {
  if (road && road.type === 'ramp') return LANE_TYPES.RAMP
  if (road && road.type === 'parking') return LANE_TYPES.PARKING
  return LANE_TYPES.STRAIGHT
}

function constantStations(halfWidthM, length) {
  return [
    { s: 0, leftHalfWidthM: halfWidthM, rightHalfWidthM: halfWidthM },
    { s: length, leftHalfWidthM: halfWidthM, rightHalfWidthM: halfWidthM },
  ]
}

function laneEdges(center, half, travel, oneWay, blockCenter = 0) {
  if (!oneWay) {
    if (travel === 'reverse') return { innerEdgeM: center + half, outerEdgeM: center - half }
    return { innerEdgeM: center - half, outerEdgeM: center + half }
  }
  if (center < blockCenter - 1e-12) return { innerEdgeM: center + half, outerEdgeM: center - half }
  return { innerEdgeM: center - half, outerEdgeM: center + half }
}

function buildLaneSurfaceObject(data) {
  const stations = (data.stations || []).map(st => Object.freeze({
    s: st.s,
    leftHalfWidthM: st.leftHalfWidthM,
    rightHalfWidthM: st.rightHalfWidthM,
  }))
  let minHalfWidthM = null
  let maxHalfWidthM = null
  let minWidthM = null
  let maxWidthM = null
  if (stations.length > 0) {
    minHalfWidthM = Math.min(...stations.map(st => Math.min(st.leftHalfWidthM, st.rightHalfWidthM)))
    maxHalfWidthM = Math.max(...stations.map(st => Math.max(st.leftHalfWidthM, st.rightHalfWidthM)))
    minWidthM = Math.min(...stations.map(st => st.leftHalfWidthM + st.rightHalfWidthM))
    maxWidthM = Math.max(...stations.map(st => st.leftHalfWidthM + st.rightHalfWidthM))
  }
  return deepFreeze({
    laneId: data.laneId,
    roadId: data.roadId ?? null,
    intersectionId: data.intersectionId ?? null,
    role: data.role,
    version: VERSION,
    resolved: data.resolved === true,
    stations,
    minHalfWidthM,
    maxHalfWidthM,
    minWidthM,
    maxWidthM,
    provenance: data.provenance,
    diagnostics: [...(data.diagnostics || [])],
  })
}

// ---------------------------------------------------------------------------
// Legacy-Adapter: exakte bisherige Breitenwerte, klar markiert.
// ---------------------------------------------------------------------------

function buildLegacyRoadCrossSection(road, actualLanes, issues) {
  const roadId = road.id
  const width = road.width
  const laneCount = road.laneCount
  const oneWay = !!road.oneWay
  if (!isFiniteNumber(width) || width <= 0 || !Number.isInteger(laneCount) || laneCount < 1 ||
      (!oneWay && laneCount % 2 !== 0)) {
    issues.push(makeIssue(C.WIDTH_INPUT_INVALID, 'road', roadId,
      'Legacy-Querschnitt braucht endliche positive width und passende laneCount',
      { widthM: finiteOrNull(width), laneCount: finiteOrNull(laneCount), oneWay }))
    return null
  }
  const laneW = width / laneCount
  const half = laneW / 2
  const laneLookup = new Map(actualLanes.map(lane => [lane.id, lane]))
  const lanes = []
  const baseType = laneBaseType(road)
  const addLane = (travel, index) => {
    const isReverse = travel === 'reverse'
    const laneId = roadId + ':' + (isReverse ? 'r' : 'f') + index
    let centerOffsetM
    if (oneWay) centerOffsetM = (index - (laneCount - 1) / 2) * laneW
    else if (isReverse) centerOffsetM = -(index + 0.5) * laneW
    else centerOffsetM = (index + 0.5) * laneW
    const actual = laneLookup.get(laneId) || null
    const laneType = actual && isLaneType(actual.type) ? actual.type : baseType
    const edges = laneEdges(centerOffsetM, half, travel, oneWay, 0)
    lanes.push(Object.freeze({
      laneId,
      travel: oneWay ? 'oneWay' : travel,
      index,
      laneType,
      halfWidthM: half,
      centerOffsetM,
      innerEdgeM: edges.innerEdgeM,
      outerEdgeM: edges.outerEdgeM,
      resolved: true,
      provenance: 'legacy-uniform',
    }))
  }
  const nF = oneWay ? laneCount : laneCount / 2
  const nR = oneWay ? 0 : laneCount / 2
  for (let i = nR - 1; i >= 0; i--) addLane('reverse', i)
  for (let i = 0; i < nF; i++) addLane('forward', i)
  return deepFreeze({
    roadId,
    version: VERSION,
    widthBasis: WIDTH_BASIS,
    referenceWidthM: width,
    carriagewayWidthM: width,
    totalPavedWidthM: width,
    median: { widthM: 0, type: 'none' },
    shoulders: { leftM: 0, rightM: 0 },
    source: 'legacy-uniform',
    lanes,
  })
}

function buildLegacyIntersectionSurfaces(net) {
  const out = new Map()
  for (const ix of net.intersections) {
    if (ix.type !== INTERSECTION_TYPES.ROUNDABOUT) continue
    const width = legacyRingWidthFor(ix)
    const count = legacyRingLaneCount(ix)
    out.set(ix.id, deepFreeze({
      intersectionId: ix.id,
      version: VERSION,
      ringLaneWidthsM: Array.from({ length: count }, () => width),
      ringLaneWidthM: width,
      ringLaneCount: count,
      uniform: true,
      resolved: true,
      provenance: 'legacy-template',
    }))
  }
  return out
}

function unresolvedSurfaceData(lane, role, internal, diagnostics) {
  return {
    laneId: lane.id,
    roadId: typeof lane.roadId === 'string' ? lane.roadId : null,
    intersectionId: internal && typeof lane.intersectionId === 'string' ? lane.intersectionId : null,
    role,
    resolved: false,
    stations: [],
    provenance: 'unresolved',
    diagnostics,
  }
}

function buildLegacyLaneSurface(lane, net, geometry, issues) {
  const internal = isInternalLane(lane)
  const road = net.roadsById.get(lane.roadId) || null
  const ix = internal && typeof lane.intersectionId === 'string'
    ? net.intersectionsById.get(lane.intersectionId) || null
    : null
  const role = deriveRole(lane, road, ix, internal)
  const length = geometry && geometry.valid ? geometry.length : null

  if (!internal) {
    if (!road || !isFiniteNumber(road.width) || road.width <= 0 ||
        !Number.isInteger(road.laneCount) || road.laneCount < 1) {
      issues.push(makeIssue(C.WIDTH_INPUT_INVALID, 'lane', lane.id,
        'Aeussere Legacy-Spur hat keine gueltige Strasse', { roadId: lane.roadId ?? null }))
      return buildLaneSurfaceObject(unresolvedSurfaceData(lane, role, false, [C.WIDTH_INPUT_INVALID]))
    }
    if (length === null) {
      issues.push(makeIssue(C.WIDTH_LANE_GEOMETRY_INVALID, 'lane', lane.id,
        'Legacy-Spur braucht eine gueltige Polylinie und positive Laenge',
        { length: finiteOrNull(lane.length) }))
      return buildLaneSurfaceObject(unresolvedSurfaceData(lane, role, false, [C.WIDTH_LANE_GEOMETRY_INVALID]))
    }
    const laneW = road.width / road.laneCount
    return buildLaneSurfaceObject({
      laneId: lane.id,
      roadId: lane.roadId,
      intersectionId: null,
      role,
      resolved: true,
      stations: constantStations(laneW / 2, length),
      provenance: 'legacy-uniform',
      diagnostics: [],
    })
  }

  const diagnostics = [C.INTERNAL_SURFACE_UNRESOLVED, C.LEGACY_ASSUMPTION_USED]
  const isRing = role === 'ring'
  const fallbackWidthM = isRing ? legacyRingWidthFor(ix) : LEGACY_INTERNAL_FALLBACK_WIDTH_M
  const fallbackSource = isRing ? 'legacy-ring-width' : 'internal-collision-2.3'
  issues.push(makeIssue(C.INTERNAL_SURFACE_UNRESOLVED, 'lane', lane.id,
    'Interne Legacy-Spur bleibt unaufgeloest; Legacy-Fallback wird verwendet',
    { role, fallbackWidthM, fallbackSource, assumption: C.LEGACY_ASSUMPTION_USED }))
  if (length === null) {
    issues.push(makeIssue(C.WIDTH_LANE_GEOMETRY_INVALID, 'lane', lane.id,
      'Legacy-Spur braucht eine gueltige Polylinie und positive Laenge',
      { length: finiteOrNull(lane.length) }))
    return buildLaneSurfaceObject(unresolvedSurfaceData(lane, role, true, diagnostics))
  }
  return buildLaneSurfaceObject({
    laneId: lane.id,
    roadId: lane.roadId,
    intersectionId: lane.intersectionId,
    role,
    resolved: false,
    stations: constantStations(fallbackWidthM / 2, length),
    provenance: 'legacy-assumption',
    diagnostics,
  })
}

function buildLegacyModel(net, laneGeometry) {
  const issues = []
  const roadCrossSections = new Map()
  for (const road of net.roads) {
    const cross = buildLegacyRoadCrossSection(road, net.externalLanesByRoad.get(road.id) || [], issues)
    if (cross) roadCrossSections.set(road.id, cross)
  }
  const intersectionSurfaces = buildLegacyIntersectionSurfaces(net)
  const laneSurfaces = new Map()
  let unresolvedInternal = 0
  for (const lane of net.lanes) {
    const surface = buildLegacyLaneSurface(lane, net, laneGeometry.get(lane.id), issues)
    laneSurfaces.set(lane.id, surface)
    if (!surface.resolved && surface.provenance === 'legacy-assumption') unresolvedInternal++
  }
  if (unresolvedInternal > 0) {
    issues.push(makeIssue(C.LEGACY_ASSUMPTION_USED, 'model', null,
      'Legacy-Adapter verwendet dokumentierte Ersatzwerte fuer interne Spuren',
      {
        unresolvedInternalLanes: unresolvedInternal,
        internalFallbackWidthM: LEGACY_INTERNAL_FALLBACK_WIDTH_M,
        ringLaneWidthFallbackM: LEGACY_RING_FALLBACK_WIDTH_M,
      }))
  }
  const sorted = sortIssues(issues)
  const blockingIssues = Object.freeze(sorted.filter(issue => !INFORMATIONAL_CODES.has(issue.code)))
  return {
    roadCrossSections,
    laneSurfaces,
    intersectionSurfaces,
    diagnostics: Object.freeze(sorted),
    blockingIssues,
  }
}

// ---------------------------------------------------------------------------
// Gemeinsame Profilvalidierung fuer Strict-Spuroberflaechen.
// ---------------------------------------------------------------------------

function validateSurfaceSpec(spec, length, { allowSingleConstant, pushIssue }) {
  let valid = true
  const fail = (code, message, fields = {}) => {
    valid = false
    pushIssue(code, message, fields)
  }
  if (!isPlainObject(spec)) {
    fail(C.WIDTH_SPEC_MISSING, 'surfaceSpec muss ein Objekt sein', { field: 'surfaceSpec' })
    return null
  }
  if (spec.version !== VERSION) {
    fail(C.WIDTH_SPEC_VERSION_UNSUPPORTED, 'Unbekannte surfaceSpec-Version',
      { field: 'version', expected: VERSION, actual: typeof spec.version === 'string' ? spec.version : null })
  }
  if (spec.interpolation !== 'linear') {
    fail(C.LANE_PROFILE_INTERPOLATION_UNSUPPORTED, 'Nur lineare Interpolation ist zulaessig',
      { field: 'interpolation', actual: typeof spec.interpolation === 'string' ? spec.interpolation : null })
  }
  if (typeof spec.source !== 'string' || !LANE_SOURCES.includes(spec.source)) {
    fail(C.WIDTH_SPEC_SOURCE_UNSUPPORTED, 'Unbekannte surfaceSpec-Quelle',
      { field: 'source', actual: typeof spec.source === 'string' ? spec.source : null })
  }
  if (!Array.isArray(spec.profile) || spec.profile.length === 0) {
    fail(C.LANE_PROFILE_EMPTY, 'surfaceSpec.profile muss ein nichtleeres Array sein', { field: 'profile' })
    return null
  }
  const stations = []
  let parsedAll = true
  for (let i = 0; i < spec.profile.length; i++) {
    const raw = spec.profile[i]
    if (!isPlainObject(raw)) {
      fail(C.LANE_PROFILE_INVALID_VALUE, 'Profilstation muss ein Objekt sein', { stationIndex: i })
      parsedAll = false
      continue
    }
    const s = raw.s
    const left = raw.leftHalfWidthM
    const right = raw.rightHalfWidthM
    if (!isFiniteNumber(s) || !isFiniteNumber(left) || !isFiniteNumber(right)) {
      fail(C.LANE_PROFILE_INVALID_VALUE, 'Profilstation braucht endliche s/leftHalfWidthM/rightHalfWidthM-Werte',
        { stationIndex: i, s: finiteOrNull(s), leftHalfWidthM: finiteOrNull(left), rightHalfWidthM: finiteOrNull(right) })
      parsedAll = false
      continue
    }
    if (s < 0 || s > length) {
      fail(C.LANE_PROFILE_NON_MONOTONIC, 'Profilstation liegt ausserhalb [0, lane.length]',
        { stationIndex: i, s, length })
    }
    if (left < 0 || right < 0) {
      fail(C.LANE_PROFILE_NEGATIVE_WIDTH, 'Profilstation hat negative Halbbreite',
        { stationIndex: i, leftHalfWidthM: left, rightHalfWidthM: right })
    }
    if (left + right < MIN_LANE_WIDTH - NUMERIC_TOLERANCE) {
      fail(C.LANE_BELOW_MIN_WIDTH, 'Profilstation liegt unter der Mindestspurbreite',
        { stationIndex: i, widthM: left + right, minWidthM: MIN_LANE_WIDTH })
    }
    stations.push({ s, leftHalfWidthM: left, rightHalfWidthM: right })
  }
  if (parsedAll) {
    for (let i = 1; i < stations.length; i++) {
      if (!(stations[i].s > stations[i - 1].s)) {
        fail(C.LANE_PROFILE_NON_MONOTONIC, 'Profilstationen muessen streng monoton in s steigen',
          { stationIndex: i, sPrev: stations[i - 1].s, sNext: stations[i].s })
        break
      }
    }
  }
  if (stations.length < 2) {
    if (!allowSingleConstant) {
      fail(C.LANE_PROFILE_COVERAGE_MISMATCH, 'Interne Spuren brauchen mindestens zwei Endstationen (0 und lane.length)',
        { stationCount: stations.length, length })
    }
  } else {
    const firstS = stations[0].s
    const lastS = stations[stations.length - 1].s
    if (Math.abs(firstS) > NUMERIC_TOLERANCE || Math.abs(lastS - length) > NUMERIC_TOLERANCE) {
      fail(C.LANE_PROFILE_COVERAGE_MISMATCH, 'Profil muss den Bereich [0, lane.length] abdecken',
        { firstS, lastS, length, tolerance: NUMERIC_TOLERANCE })
    }
  }
  if (!valid) return null
  return {
    source: spec.source,
    stations: stations.map(st => Object.freeze({ ...st })),
  }
}

// ---------------------------------------------------------------------------
// Strict-Resolver: Kreuzungen/Ringbreiten, Querschnitte, Spuroberflaechen.
// ---------------------------------------------------------------------------

function buildStrictIntersectionSurface(ix, issues) {
  const ixIssue = (code, message, fields = {}) => {
    issues.push(makeIssue(code, 'intersection', ix.id, message, fields))
  }
  const isRoundabout = ix.type === INTERSECTION_TYPES.ROUNDABOUT
  const hasSpec = ix.surfaceSpec !== undefined
  if (!isRoundabout) {
    if (hasSpec) {
      ixIssue(C.WIDTH_SPEC_UNEXPECTED, 'Nur Kreisverkehre duerfen Intersection.surfaceSpec tragen',
        { field: 'surfaceSpec', type: ix.type })
    }
    return null
  }

  let expectedCount = 1
  const rawRingLanes = ix.options ? ix.options.ringLanes : undefined
  let ringLanesOk = true
  if (rawRingLanes !== undefined && rawRingLanes !== null) {
    if (!Number.isInteger(rawRingLanes) || rawRingLanes < 1) {
      ringLanesOk = false
      ixIssue(C.WIDTH_RING_INVALID, 'options.ringLanes muss eine positive Ganzzahl sein',
        { field: 'options.ringLanes', actual: finiteOrNull(rawRingLanes) })
    } else {
      expectedCount = rawRingLanes
    }
  }
  if (!hasSpec) {
    ixIssue(C.WIDTH_SPEC_MISSING, 'Kreisverkehr braucht eine Intersection.surfaceSpec',
      { field: 'surfaceSpec', expectedRingLanes: expectedCount })
    return null
  }
  if (!isPlainObject(ix.surfaceSpec)) {
    ixIssue(C.WIDTH_SPEC_MISSING, 'Intersection.surfaceSpec muss ein Objekt sein', { field: 'surfaceSpec' })
    return null
  }
  const spec = ix.surfaceSpec
  let ok = ringLanesOk
  if (spec.version !== VERSION) {
    ok = false
    ixIssue(C.WIDTH_SPEC_VERSION_UNSUPPORTED, 'Unbekannte surfaceSpec-Version',
      { field: 'version', expected: VERSION, actual: typeof spec.version === 'string' ? spec.version : null })
  }
  const widths = spec.ringLaneWidthsM
  if (!Array.isArray(widths) || widths.length === 0) {
    ixIssue(C.WIDTH_RING_INVALID, 'ringLaneWidthsM muss ein nichtleeres Array sein', { field: 'ringLaneWidthsM' })
    return null
  }
  let numericOk = true
  let minOk = true
  for (let i = 0; i < widths.length; i++) {
    const w = widths[i]
    if (!isFiniteNumber(w) || w <= 0) {
      numericOk = false
      ixIssue(C.WIDTH_RING_INVALID, 'Ringbreite muss eine endliche Zahl > 0 sein',
        { ringIndex: i, widthM: finiteOrNull(w) })
    } else if (w < MIN_LANE_WIDTH - NUMERIC_TOLERANCE) {
      minOk = false
      ixIssue(C.LANE_BELOW_MIN_WIDTH, 'Ringbreite liegt unter der Mindestspurbreite',
        { ringIndex: i, widthM: w, minWidthM: MIN_LANE_WIDTH })
    }
  }
  let countOk = true
  if (widths.length !== expectedCount) {
    countOk = false
    ok = false
    ixIssue(C.WIDTH_RING_LANE_COUNT_MISMATCH, 'Laenge von ringLaneWidthsM passt nicht zu ringLanes',
      { ringLaneWidthCount: widths.length, expectedRingLanes: expectedCount })
  }
  if (!numericOk || !minOk) ok = false
  let uniformOk = true
  if (numericOk && countOk && ringLanesOk) {
    const first = widths[0]
    if (widths.some(w => Math.abs(w - first) > NUMERIC_TOLERANCE)) {
      uniformOk = false
      ok = false
      ixIssue(C.WIDTH_RING_NONUNIFORM_UNSUPPORTED, 'Nichtuniforme Ringbreiten sind in G1 nicht unterstuetzt',
        { ringLaneWidthsM: widths.slice() })
    } else if (uniformOk && minOk && ok) {
      const legacyWidth = legacyRingWidthFor(ix)
      if (Math.abs(first - legacyWidth) > NUMERIC_TOLERANCE) {
        ok = false
        ixIssue(C.WIDTH_RING_SOURCE_CONFLICT, 'surfaceSpec-Ringbreite widerspricht Option/Template-Fallback',
          { surfaceSpecWidthM: first, legacyRingWidthM: legacyWidth, tolerance: NUMERIC_TOLERANCE })
      }
    }
  }
  if (!ok) return null
  const ringLaneWidthsM = widths.slice()
  return deepFreeze({
    intersectionId: ix.id,
    version: VERSION,
    ringLaneWidthsM,
    ringLaneWidthM: ringLaneWidthsM[0],
    ringLaneCount: ringLaneWidthsM.length,
    uniform: true,
    resolved: true,
    provenance: 'intersection-spec',
  })
}

function buildStrictRoadCrossSection(road, actualLanes, net, issues) {
  const roadId = road.id
  const roadIssue = (code, message, fields = {}) => {
    issues.push(makeIssue(code, 'road', roadId, message, fields))
  }
  const oneWay = !!road.oneWay
  if (!isFiniteNumber(road.width) || road.width <= 0) {
    roadIssue(C.WIDTH_INPUT_INVALID, 'Road.width muss eine endliche Zahl > 0 sein',
      { field: 'width', value: finiteOrNull(road.width) })
    return null
  }
  if (!Number.isInteger(road.laneCount) || road.laneCount < 1) {
    roadIssue(C.WIDTH_INPUT_INVALID, 'Road.laneCount muss eine positive Ganzzahl sein',
      { field: 'laneCount', value: finiteOrNull(road.laneCount) })
    return null
  }
  if (road.crossSectionSpec === undefined) {
    roadIssue(C.WIDTH_SPEC_MISSING, 'Strict: Road.crossSectionSpec fehlt', { field: 'crossSectionSpec' })
    return null
  }
  if (!isPlainObject(road.crossSectionSpec)) {
    roadIssue(C.WIDTH_SPEC_MISSING, 'crossSectionSpec muss ein Objekt sein', { field: 'crossSectionSpec' })
    return null
  }
  const spec = road.crossSectionSpec
  let ok = true
  if (spec.version !== VERSION) {
    ok = false
    roadIssue(C.WIDTH_SPEC_VERSION_UNSUPPORTED, 'Unbekannte crossSectionSpec-Version',
      { field: 'version', expected: VERSION, actual: typeof spec.version === 'string' ? spec.version : null })
  }
  if (spec.widthBasis !== WIDTH_BASIS) {
    ok = false
    roadIssue(C.WIDTH_BASIS_UNSUPPORTED, 'Nur widthBasis carriageway-incl-median ist in G1 zulaessig',
      { field: 'widthBasis', expected: WIDTH_BASIS, actual: typeof spec.widthBasis === 'string' ? spec.widthBasis : null })
  }
  if (typeof spec.source !== 'string' || !ROAD_SOURCES.includes(spec.source)) {
    ok = false
    roadIssue(C.WIDTH_SPEC_SOURCE_UNSUPPORTED, 'Unbekannte crossSectionSpec-Quelle',
      { field: 'source', actual: typeof spec.source === 'string' ? spec.source : null })
  }
  if (!isFiniteNumber(spec.referenceWidthM) ||
      Math.abs(spec.referenceWidthM - road.width) > NUMERIC_TOLERANCE) {
    ok = false
    roadIssue(C.WIDTH_REFERENCE_MISMATCH, 'referenceWidthM muss Road.width entsprechen',
      { referenceWidthM: finiteOrNull(spec.referenceWidthM), roadWidthM: road.width, tolerance: NUMERIC_TOLERANCE })
  }

  let median = null
  if (!isPlainObject(spec.median)) {
    ok = false
    roadIssue(C.WIDTH_MEDIAN_INVALID, 'median muss ein Objekt sein', { field: 'median' })
  } else {
    const m = spec.median
    if (!isFiniteNumber(m.widthM) || m.widthM < 0 || !MEDIAN_TYPES.includes(m.type)) {
      ok = false
      roadIssue(C.WIDTH_MEDIAN_INVALID, 'median braucht widthM >= 0 und gueltigen type',
        { widthM: finiteOrNull(m.widthM), type: typeof m.type === 'string' ? m.type : null })
    } else if ((m.widthM === 0 && m.type !== 'none') || (m.widthM > 0 && m.type === 'none')) {
      ok = false
      roadIssue(C.WIDTH_MEDIAN_INVALID, 'median.type und median.widthM widersprechen sich',
        { widthM: m.widthM, type: m.type })
    } else if (oneWay && m.widthM > 0) {
      ok = false
      roadIssue(C.MEDIAN_OVERLAP, 'Einbahnstrasse darf keinen Median tragen',
        { medianWidthM: m.widthM, medianType: m.type })
    } else {
      median = { widthM: m.widthM, type: m.type }
    }
  }

  let shoulders = null
  if (!isPlainObject(spec.shoulders)) {
    ok = false
    roadIssue(C.WIDTH_SHOULDERS_INVALID, 'shoulders muss ein Objekt sein', { field: 'shoulders' })
  } else {
    const leftM = spec.shoulders.leftM
    const rightM = spec.shoulders.rightM
    if (!isFiniteNumber(leftM) || leftM < 0 || !isFiniteNumber(rightM) || rightM < 0) {
      ok = false
      roadIssue(C.WIDTH_SHOULDERS_INVALID, 'shoulders.leftM/rightM muessen endliche Zahlen >= 0 sein',
        { leftM: finiteOrNull(leftM), rightM: finiteOrNull(rightM) })
    } else {
      shoulders = { leftM, rightM }
    }
  }

  let slots = []
  if (!Array.isArray(spec.laneSlots) || spec.laneSlots.length === 0) {
    ok = false
    roadIssue(C.WIDTH_LANE_SLOT_COUNT_MISMATCH, 'laneSlots muss ein nichtleeres Array sein',
      { slotCount: Array.isArray(spec.laneSlots) ? spec.laneSlots.length : null, expected: road.laneCount })
  } else {
    if (spec.laneSlots.length !== road.laneCount) {
      ok = false
      roadIssue(C.WIDTH_LANE_SLOT_COUNT_MISMATCH, 'laneSlots-Anzahl muss Road.laneCount entsprechen',
        { slotCount: spec.laneSlots.length, expected: road.laneCount })
    }
    for (let i = 0; i < spec.laneSlots.length; i++) {
      const raw = spec.laneSlots[i]
      if (!isPlainObject(raw)) {
        ok = false
        slots.push(null)
        roadIssue(C.WIDTH_LANE_SLOT_INVALID, 'laneSlots-Eintrag muss ein Objekt sein', { slotIndex: i })
        continue
      }
      const travelOk = raw.travel === 'forward' || raw.travel === 'reverse' || raw.travel === 'oneWay'
      const indexOk = Number.isInteger(raw.index) && raw.index >= 0
      const widthOk = isFiniteNumber(raw.widthM) && raw.widthM > 0
      if (!travelOk || !indexOk || !widthOk) {
        ok = false
        slots.push(null)
        roadIssue(C.WIDTH_LANE_SLOT_INVALID, 'laneSlots-Eintrag braucht travel, index und widthM > 0',
          { slotIndex: i, travel: typeof raw.travel === 'string' ? raw.travel : null,
            index: Number.isInteger(raw.index) ? raw.index : null, widthM: finiteOrNull(raw.widthM) })
        continue
      }
      if (raw.widthM < MIN_LANE_WIDTH - NUMERIC_TOLERANCE) {
        ok = false
        slots.push(null)
        roadIssue(C.LANE_BELOW_MIN_WIDTH, 'Slotbreite liegt unter der Mindestspurbreite',
          { slotIndex: i, widthM: raw.widthM, minWidthM: MIN_LANE_WIDTH })
        continue
      }
      if (raw.laneTypeHint !== undefined &&
          (typeof raw.laneTypeHint !== 'string' || !isLaneType(raw.laneTypeHint))) {
        ok = false
        slots.push(null)
        roadIssue(C.WIDTH_LANE_SLOT_INVALID, 'laneTypeHint ist kein gueltiger Spurtyp',
          { slotIndex: i, laneTypeHint: typeof raw.laneTypeHint === 'string' ? raw.laneTypeHint : null })
        continue
      }
      const slot = { travel: raw.travel, index: raw.index, widthM: raw.widthM }
      if (raw.laneTypeHint !== undefined) slot.laneTypeHint = raw.laneTypeHint
      slots.push(slot)
    }
  }

  if (slots.length === road.laneCount && slots.length > 0 && slots.every(Boolean)) {
    if (oneWay) {
      const travelsOk = slots.every(slot => slot.travel === 'oneWay')
      if (!travelsOk) {
        ok = false
        roadIssue(C.WIDTH_LANE_SLOT_INVALID, 'Einbahnstrasse erwartet travel oneWay in allen Slots',
          { travels: slots.map(slot => slot.travel) })
      } else {
        const expectedIndices = Array.from({ length: road.laneCount }, (_, i) => i)
        const sortedIndices = slots.map(slot => slot.index).slice().sort((a, b) => a - b)
        const indicesOk = sortedIndices.length === expectedIndices.length &&
          sortedIndices.every((value, i) => value === expectedIndices[i])
        if (!indicesOk) {
          ok = false
          roadIssue(C.WIDTH_LANE_SLOT_COUNT_MISMATCH, 'Einbahn-Slots muessen die Indizes 0..laneCount-1 genau einmal enthalten',
            { indices: slots.map(slot => slot.index), expectedIndices })
        } else if (slots.some((slot, i) => slot.index !== i)) {
          ok = false
          roadIssue(C.WIDTH_LANE_SLOT_ORDER_INVALID, 'Einbahn-Slots muessen links->rechts nach Index aufsteigen',
            { indices: slots.map(slot => slot.index), expectedIndices })
        }
      }
    } else if (road.laneCount % 2 !== 0) {
      ok = false
      roadIssue(C.WIDTH_LANE_SLOT_COUNT_MISMATCH, 'Zweibahnstrasse braucht eine gerade laneCount',
        { laneCount: road.laneCount })
    } else {
      const halfCount = road.laneCount / 2
      const forwardSlots = slots.filter(slot => slot.travel === 'forward')
      const reverseSlots = slots.filter(slot => slot.travel === 'reverse')
      const invalidTravel = slots.filter(slot => slot.travel !== 'forward' && slot.travel !== 'reverse')
      if (invalidTravel.length > 0) {
        ok = false
        roadIssue(C.WIDTH_LANE_SLOT_INVALID, 'Zweibahnstrasse erlaubt nur travel forward/reverse',
          { travels: slots.map(slot => slot.travel) })
      } else if (forwardSlots.length !== halfCount || reverseSlots.length !== halfCount) {
        ok = false
        roadIssue(C.WIDTH_LANE_SLOT_COUNT_MISMATCH, 'Zweibahnstrasse braucht je Richtung laneCount/2 Slots',
          { forwardCount: forwardSlots.length, reverseCount: reverseSlots.length, expectedPerDirection: halfCount })
      } else {
        const expectedKeys = []
        for (let i = halfCount - 1; i >= 0; i--) expectedKeys.push('reverse:' + i)
        for (let i = 0; i < halfCount; i++) expectedKeys.push('forward:' + i)
        const actualKeys = slots.map(slot => slot.travel + ':' + slot.index)
        const actualSorted = actualKeys.slice().sort(compareText)
        const expectedSorted = expectedKeys.slice().sort(compareText)
        const keysOk = actualSorted.length === expectedSorted.length &&
          actualSorted.every((key, i) => key === expectedSorted[i])
        if (!keysOk) {
          ok = false
          roadIssue(C.WIDTH_LANE_SLOT_COUNT_MISMATCH, 'Slots muessen je Richtung die Indizes 0..laneCount/2-1 genau einmal enthalten',
            { actualKeys, expectedKeys })
        } else if (actualKeys.some((key, i) => key !== expectedKeys[i])) {
          ok = false
          roadIssue(C.WIDTH_LANE_SLOT_ORDER_INVALID, 'Slots muessen links->rechts geordnet sein (reverse absteigend, dann forward aufsteigend)',
            { actualOrder: actualKeys, expectedOrder: expectedKeys })
        }
      }
    }
  }

  if (median && shoulders && slots.length > 0 && slots.every(Boolean) && isFiniteNumber(spec.referenceWidthM)) {
    const laneSumM = slots.reduce((sum, slot) => sum + slot.widthM, 0)
    const sectionSumM = median.widthM + shoulders.leftM + shoulders.rightM + laneSumM
    if (Math.abs(sectionSumM - spec.referenceWidthM) > NUMERIC_TOLERANCE) {
      ok = false
      roadIssue(C.WIDTH_SECTION_SUM_MISMATCH, 'Summe aus Median, Schultern und Slots muss referenceWidthM ergeben',
        { sectionSumM, referenceWidthM: spec.referenceWidthM, laneSumM, medianWidthM: median.widthM,
          shouldersLeftM: shoulders.leftM, shouldersRightM: shoulders.rightM, tolerance: NUMERIC_TOLERANCE })
    }
  }
  if (!ok) return null

  const halfCount = oneWay ? 0 : road.laneCount / 2
  const reverseCenters = new Map()
  const forwardCenters = new Map()
  if (!oneWay) {
    const reverseWidths = new Map()
    const forwardWidths = new Map()
    for (const slot of slots) {
      if (slot.travel === 'reverse') reverseWidths.set(slot.index, slot.widthM)
      else forwardWidths.set(slot.index, slot.widthM)
    }
    let reverseAccum = 0
    for (let i = 0; i < halfCount; i++) {
      const w = reverseWidths.get(i)
      reverseCenters.set(i, -(median.widthM / 2 + reverseAccum + w / 2))
      reverseAccum += w
    }
    let forwardAccum = 0
    for (let i = 0; i < halfCount; i++) {
      const w = forwardWidths.get(i)
      forwardCenters.set(i, median.widthM / 2 + forwardAccum + w / 2)
      forwardAccum += w
    }
  }
  const referenceWidthM = spec.referenceWidthM
  const blockCenter = oneWay ? (shoulders.leftM - shoulders.rightM) / 2 : 0
  let cursor = -referenceWidthM / 2 + shoulders.leftM
  const crossLanes = []
  let postOk = true
  for (const slot of slots) {
    const half = slot.widthM / 2
    let centerOffsetM
    if (oneWay) {
      centerOffsetM = cursor + half
      cursor += slot.widthM
    } else if (slot.travel === 'reverse') {
      centerOffsetM = reverseCenters.get(slot.index)
    } else {
      centerOffsetM = forwardCenters.get(slot.index)
    }
    const edges = laneEdges(centerOffsetM, half, slot.travel, oneWay, blockCenter)
    if (!oneWay) {
      if ((slot.travel === 'reverse' && edges.innerEdgeM > -median.widthM / 2 + NUMERIC_TOLERANCE) ||
          (slot.travel === 'forward' && edges.innerEdgeM < median.widthM / 2 - NUMERIC_TOLERANCE)) {
        postOk = false
        roadIssue(C.MEDIAN_OVERLAP, 'Spur ueberlappt den Median',
          { slotIndex: crossLanes.length, travel: slot.travel, index: slot.index,
            innerEdgeM: edges.innerEdgeM, medianHalfWidthM: median.widthM / 2 })
      }
    }
    if (Math.min(edges.innerEdgeM, edges.outerEdgeM) < -referenceWidthM / 2 - NUMERIC_TOLERANCE ||
        Math.max(edges.innerEdgeM, edges.outerEdgeM) > referenceWidthM / 2 + NUMERIC_TOLERANCE) {
      postOk = false
      roadIssue(C.LANE_OUTSIDE_CARRIAGEWAY, 'Spur liegt ausserhalb des Querschnitts',
        { slotIndex: crossLanes.length, innerEdgeM: edges.innerEdgeM, outerEdgeM: edges.outerEdgeM,
          referenceWidthM })
    }
    const laneId = roadId + ':' + (slot.travel === 'reverse' ? 'r' : 'f') + slot.index
    const actual = net.lanesById.get(laneId) || null
    const laneType = actual && isLaneType(actual.type)
      ? actual.type
      : (slot.laneTypeHint || laneBaseType(road))
    crossLanes.push(Object.freeze({
      laneId,
      travel: slot.travel,
      index: slot.index,
      laneType,
      halfWidthM: half,
      centerOffsetM,
      innerEdgeM: edges.innerEdgeM,
      outerEdgeM: edges.outerEdgeM,
      resolved: true,
      provenance: 'cross-section',
    }))
  }
  const actualIds = new Set(actualLanes.map(lane => lane.id))
  for (const lane of crossLanes) {
    if (!actualIds.has(lane.laneId)) {
      postOk = false
      roadIssue(C.WIDTH_LANE_SLOT_COUNT_MISMATCH, 'Querschnitts-Slot hat keine tatsaechliche aeussere Spur',
        { laneId: lane.laneId })
    }
  }
  if (!postOk) return null
  const laneSum = slots.reduce((sum, slot) => sum + slot.widthM, 0)
  return deepFreeze({
    roadId,
    version: VERSION,
    widthBasis: WIDTH_BASIS,
    referenceWidthM,
    carriagewayWidthM: laneSum,
    totalPavedWidthM: referenceWidthM,
    median,
    shoulders,
    source: spec.source,
    lanes: crossLanes,
  })
}

function buildStrictLaneSurface(lane, net, laneGeometry, roadCrossSections, intersectionSurfaces, issues) {
  const laneIssue = (code, message, fields = {}) => {
    issues.push(makeIssue(code, 'lane', lane.id, message, fields))
  }
  const internal = isInternalLane(lane)
  const road = net.roadsById.get(lane.roadId) || null
  const ix = internal && typeof lane.intersectionId === 'string'
    ? net.intersectionsById.get(lane.intersectionId) || null
    : null
  const geometry = laneGeometry.get(lane.id)
  const length = geometry && geometry.valid ? geometry.length : null
  const role = deriveRole(lane, road, ix, internal)
  if (length === null) {
    laneIssue(C.WIDTH_LANE_GEOMETRY_INVALID, 'Spur braucht eine gueltige Polylinie und positive Laenge',
      { length: finiteOrNull(lane.length), hasPolyline: !!(geometry && geometry.polyline) })
    return null
  }

  if (internal) {
    if (!ix) {
      laneIssue(C.WIDTH_INPUT_INVALID, 'Interne Spur verweist auf keine gueltige Kreuzung',
        { intersectionId: typeof lane.intersectionId === 'string' ? lane.intersectionId : null })
      return null
    }
    if (role === 'ring') {
      if (lane.surfaceSpec !== undefined) {
        laneIssue(C.LANE_PROFILE_SLOT_MISMATCH, 'Ringspuren duerfen kein Lane.surfaceSpec tragen',
          { field: 'surfaceSpec', role })
        return null
      }
      const ixSurface = intersectionSurfaces.get(ix.id)
      if (!ixSurface) return null // Kreuzungsdiagnose wurde bereits erfasst
      return buildLaneSurfaceObject({
        laneId: lane.id,
        roadId: lane.roadId,
        intersectionId: ix.id,
        role,
        resolved: true,
        stations: constantStations(ixSurface.ringLaneWidthM / 2, length),
        provenance: 'template',
        diagnostics: [],
      })
    }
    if (lane.surfaceSpec === undefined) {
      laneIssue(C.WIDTH_SPEC_MISSING, 'Strict: interne Spur braucht ein Lane.surfaceSpec',
        { field: 'surfaceSpec', role })
      return null
    }
    const validated = validateSurfaceSpec(lane.surfaceSpec, length, {
      allowSingleConstant: false,
      pushIssue: (code, message, fields) => laneIssue(code, message, fields),
    })
    if (!validated) return null
    return buildLaneSurfaceObject({
      laneId: lane.id,
      roadId: lane.roadId,
      intersectionId: ix.id,
      role,
      resolved: true,
      stations: validated.stations,
      provenance: validated.source === 'template' ? 'template' : 'explicit-profile',
      diagnostics: [],
    })
  }

  if (!road) {
    laneIssue(C.WIDTH_INPUT_INVALID, 'Aeussere Spur verweist auf keine gueltige Strasse',
      { roadId: typeof lane.roadId === 'string' ? lane.roadId : null })
    return null
  }
  const cross = roadCrossSections.get(road.id)
  if (!cross) return null // Strassendiagnose wurde bereits erfasst
  const slot = cross.lanes.find(entry => entry.laneId === lane.id) || null
  if (!slot) {
    laneIssue(C.LANE_OUTSIDE_CARRIAGEWAY, 'Aeussere Spur ist keinem Querschnitts-Slot zugeordnet',
      { roadId: road.id, laneId: lane.id })
    return null
  }
  if (typeof lane.travel !== 'string') {
    laneIssue(C.LANE_PROFILE_SLOT_MISMATCH, 'Aeussere Spur braucht eine gueltige travel-Angabe',
      { laneId: lane.id, laneTravel: null, slotTravel: slot.travel, slotIndex: slot.index, field: 'travel' })
    return null
  }
  const travelOk = slot.travel === 'oneWay'
    ? (lane.travel === 'forward' || lane.travel === 'oneWay')
    : lane.travel === slot.travel
  if (!travelOk) {
    laneIssue(C.LANE_PROFILE_SLOT_MISMATCH, 'Spurrichtung widerspricht dem Querschnitts-Slot',
      { laneId: lane.id, laneTravel: lane.travel, slotTravel: slot.travel, slotIndex: slot.index })
    return null
  }
  if (!Number.isInteger(lane.index)) {
    laneIssue(C.LANE_PROFILE_SLOT_MISMATCH, 'Aeussere Spur braucht einen ganzzahligen index',
      { laneId: lane.id, laneIndex: null, slotTravel: slot.travel, slotIndex: slot.index, field: 'index' })
    return null
  }
  if (lane.index !== slot.index) {
    laneIssue(C.LANE_PROFILE_SLOT_MISMATCH, 'Spurindex widerspricht dem Querschnitts-Slot',
      { laneId: lane.id, laneIndex: lane.index, slotTravel: slot.travel, slotIndex: slot.index })
    return null
  }
  if (lane.surfaceSpec !== undefined) {
    const validated = validateSurfaceSpec(lane.surfaceSpec, length, {
      allowSingleConstant: true,
      pushIssue: (code, message, fields) => laneIssue(code, message, fields),
    })
    if (!validated) return null
    const slotHalfM = slot.halfWidthM
    for (let i = 0; i < validated.stations.length; i++) {
      const st = validated.stations[i]
      const halvesOk = Math.abs(st.leftHalfWidthM - slotHalfM) <= NUMERIC_TOLERANCE &&
        Math.abs(st.rightHalfWidthM - slotHalfM) <= NUMERIC_TOLERANCE
      if (!halvesOk) {
        laneIssue(C.LANE_PROFILE_SLOT_MISMATCH,
          'Explizites Aussenprofil muss konstante Halbbreiten des Slots tragen',
          { laneId: lane.id, stationIndex: i,
            leftHalfWidthM: st.leftHalfWidthM, rightHalfWidthM: st.rightHalfWidthM,
            slotHalfWidthM: slotHalfM, tolerance: NUMERIC_TOLERANCE })
        return null
      }
    }
  }
  return buildLaneSurfaceObject({
    laneId: lane.id,
    roadId: road.id,
    intersectionId: null,
    role,
    resolved: true,
    stations: constantStations(slot.halfWidthM, length),
    provenance: 'cross-section',
    diagnostics: [],
  })
}

function buildStrictModel(net, laneGeometry) {
  const issues = []
  const roadCrossSections = new Map()
  for (const road of net.roads) {
    const cross = buildStrictRoadCrossSection(road, net.externalLanesByRoad.get(road.id) || [], net, issues)
    if (cross) roadCrossSections.set(road.id, cross)
  }
  const intersectionSurfaces = new Map()
  for (const ix of net.intersections) {
    const surface = buildStrictIntersectionSurface(ix, issues)
    if (surface) intersectionSurfaces.set(ix.id, surface)
  }
  const laneSurfaces = new Map()
  for (const lane of net.lanes) {
    const surface = buildStrictLaneSurface(lane, net, laneGeometry, roadCrossSections, intersectionSurfaces, issues)
    if (surface) laneSurfaces.set(lane.id, surface)
  }
  const sorted = Object.freeze(sortIssues(issues))
  return {
    roadCrossSections,
    laneSurfaces,
    intersectionSurfaces,
    diagnostics: sorted,
    blockingIssues: sorted,
  }
}

function readState(model) {
  return model && typeof model === 'object' ? MODEL_STATES.get(model) || null : null
}

function normalize2D(x, z) {
  const len = Math.hypot(x, z)
  if (!(len > 1e-12)) return null
  const nx = x / len
  const nz = z / len
  return { x: nx === 0 ? 0 : nx, z: nz === 0 ? 0 : nz }
}

function centerlineAt(geometry, s) {
  const points = geometry && geometry.polyline
  if (!Array.isArray(points) || points.length < 2 || !(geometry.polyLen > 1e-9)) {
    throw new RangeError('sampleLaneSurface: Spurgeometrie ungueltig')
  }
  const ratio = geometry.length > 0 ? geometry.polyLen / geometry.length : 1
  let remaining = Math.max(0, Math.min(geometry.polyLen, s * ratio))
  let chosen = null
  for (let i = 1; i < points.length; i++) {
    const a = points[i - 1]
    const b = points[i]
    const dx = b.x - a.x
    const dz = b.z - a.z
    const seg = Math.hypot(dx, dz)
    if (seg <= 1e-12) continue
    if (remaining <= seg + 1e-12) {
      const t = Math.max(0, Math.min(1, remaining / seg))
      const tangent = normalize2D(dx, dz) || { x: 0, z: 1 }
      chosen = {
        x: a.x + dx * t,
        z: a.z + dz * t,
        tangent: { x: tangent.x, z: tangent.z },
      }
      break
    }
    remaining -= seg
  }
  if (!chosen) {
    for (let i = points.length - 1; i >= 1; i--) {
      const a = points[i - 1]
      const b = points[i]
      const tangent = normalize2D(b.x - a.x, b.z - a.z)
      if (!tangent) continue
      chosen = { x: b.x, z: b.z, tangent }
      break
    }
  }
  if (!chosen) throw new RangeError('sampleLaneSurface: Spurgeometrie ohne Richtung')
  const tElev = geometry.length > 0 ? Math.max(0, Math.min(1, s / geometry.length)) : 0
  const y = geometry.startY + (geometry.endY - geometry.startY) * tElev
  const rightVec = rightOf(chosen.tangent)
  return {
    centerlinePoint: { x: chosen.x, y, z: chosen.z },
    tangent: chosen.tangent,
    right: { x: rightVec.x === 0 ? 0 : rightVec.x, z: rightVec.z === 0 ? 0 : rightVec.z },
  }
}

function evaluateProfile(surface, s) {
  const stations = surface.stations
  if (!stations || stations.length === 0) throw new RangeError('sampleLaneSurface: Profil ist leer')
  if (stations.length === 1) {
    return { leftHalfWidthM: stations[0].leftHalfWidthM, rightHalfWidthM: stations[0].rightHalfWidthM }
  }
  const first = stations[0]
  const last = stations[stations.length - 1]
  if (s <= first.s) return { leftHalfWidthM: first.leftHalfWidthM, rightHalfWidthM: first.rightHalfWidthM }
  if (s >= last.s) return { leftHalfWidthM: last.leftHalfWidthM, rightHalfWidthM: last.rightHalfWidthM }
  for (let i = 1; i < stations.length; i++) {
    const a = stations[i - 1]
    const b = stations[i]
    if (s <= b.s) {
      const t = (s - a.s) / (b.s - a.s)
      return {
        leftHalfWidthM: a.leftHalfWidthM + (b.leftHalfWidthM - a.leftHalfWidthM) * t,
        rightHalfWidthM: a.rightHalfWidthM + (b.rightHalfWidthM - a.rightHalfWidthM) * t,
      }
    }
  }
  return { leftHalfWidthM: last.leftHalfWidthM, rightHalfWidthM: last.rightHalfWidthM }
}

export function createWidthModel(network, options = {}) {
  if (options === null || typeof options !== 'object' || Array.isArray(options)) {
    throw new TypeError('createWidthModel: options muss ein Objekt sein')
  }
  const mode = options.mode === undefined ? MODES.LEGACY : options.mode
  if (mode !== MODES.LEGACY && mode !== MODES.STRICT) {
    throw new TypeError('createWidthModel: unbekannter Modus: ' + String(mode))
  }
  const net = normalizeNetwork(network)
  const laneGeometry = new Map()
  for (const lane of net.lanes) laneGeometry.set(lane.id, extractLaneGeometry(lane))
  const built = mode === MODES.LEGACY
    ? buildLegacyModel(net, laneGeometry)
    : buildStrictModel(net, laneGeometry)
  if (mode === MODES.STRICT && built.diagnostics.length > 0) {
    throw new WidthModelError(built.diagnostics)
  }
  const laneCrossSections = new Map()
  for (const [roadId, cross] of built.roadCrossSections) {
    for (let index = 0; index < cross.lanes.length; index++) {
      laneCrossSections.set(cross.lanes[index].laneId, { roadId, index, entry: cross.lanes[index] })
    }
  }
  const state = {
    version: VERSION,
    mode,
    roadCrossSections: built.roadCrossSections,
    laneSurfaces: built.laneSurfaces,
    intersectionSurfaces: built.intersectionSurfaces,
    laneGeometry,
    laneCrossSections,
    diagnostics: built.diagnostics,
    blockingIssues: built.blockingIssues,
  }
  const model = {
    version: VERSION,
    mode,
    roadCrossSections: readonlyMap(built.roadCrossSections, 'WidthModel.roadCrossSections'),
    laneSurfaces: readonlyMap(built.laneSurfaces, 'WidthModel.laneSurfaces'),
    intersectionSurfaces: readonlyMap(built.intersectionSurfaces, 'WidthModel.intersectionSurfaces'),
    diagnostics: built.diagnostics,
    sampleLaneSurface(laneId, s) {
      return sampleLaneSurface(model, laneId, s)
    },
  }
  MODEL_STATES.set(model, state)
  return Object.freeze(model)
}

export function getRoadCrossSection(model, roadId) {
  const state = readState(model)
  if (!state || typeof roadId !== 'string') return null
  return state.roadCrossSections.get(roadId) || null
}

export function getLaneSurface(model, laneId) {
  const state = readState(model)
  if (!state || typeof laneId !== 'string') return null
  return state.laneSurfaces.get(laneId) || null
}

export function sampleLaneSurface(model, laneId, s) {
  const state = readState(model)
  if (!state) throw new TypeError('sampleLaneSurface: gueltiges WidthModel erforderlich')
  if (typeof laneId !== 'string' || !laneId) {
    throw new RangeError('sampleLaneSurface: unbekannte Lane-ID ' + String(laneId))
  }
  const surface = state.laneSurfaces.get(laneId)
  if (!surface) throw new RangeError('sampleLaneSurface: unbekannte Lane-ID ' + laneId)
  const geometry = state.laneGeometry.get(laneId)
  const length = geometry && geometry.valid ? geometry.length : null
  if (length === null) throw new RangeError('sampleLaneSurface: Spurgeometrie ungueltig fuer ' + laneId)
  if (typeof s !== 'number' || !Number.isFinite(s) || s < 0 || s > length) {
    throw new RangeError('sampleLaneSurface: s muss endlich und in [0, ' + length + '] liegen (erhalten: ' + String(s) + ')')
  }
  const sNorm = s === 0 ? 0 : s
  const widths = evaluateProfile(surface, sNorm)
  const geo = centerlineAt(geometry, sNorm)
  const widthM = widths.leftHalfWidthM + widths.rightHalfWidthM
  return deepFreeze({
    s: sNorm,
    leftHalfWidthM: widths.leftHalfWidthM,
    rightHalfWidthM: widths.rightHalfWidthM,
    widthM,
    centerlinePoint: geo.centerlinePoint,
    tangent: geo.tangent,
    right: geo.right,
    resolved: surface.resolved,
    provenance: surface.provenance,
  })
}

function polylineFrameAt(geometry, s) {
  const points = geometry && geometry.polyline
  if (!Array.isArray(points) || points.length < 2) return null
  const segs = []
  let polyLen = 0
  for (let i = 1; i < points.length; i++) {
    const dx = points[i].x - points[i - 1].x
    const dz = points[i].z - points[i - 1].z
    const seg = Math.hypot(dx, dz)
    if (seg <= 1e-12) continue
    const tangent = normalize2D(dx, dz)
    if (!tangent) continue
    const right = rightOf(tangent)
    segs.push({
      end: polyLen + seg,
      right: { x: right.x === 0 ? 0 : right.x, z: right.z === 0 ? 0 : right.z },
    })
    polyLen += seg
  }
  if (segs.length === 0) return null
  const ratio = geometry.length > 0 ? polyLen / geometry.length : 1
  const p = Math.max(0, Math.min(polyLen, s * ratio))
  const tol = Math.max(1e-9, polyLen * 1e-9)
  if (p <= tol) return { in: segs[0].right, out: segs[0].right }
  if (p >= polyLen - tol) {
    const last = segs[segs.length - 1].right
    return { in: last, out: last }
  }
  for (let i = 0; i < segs.length; i++) {
    const seg = segs[i]
    if (Math.abs(p - seg.end) <= tol) {
      const next = i + 1 < segs.length ? segs[i + 1].right : seg.right
      return { in: seg.right, out: next }
    }
    if (p < seg.end - tol) return { in: seg.right, out: seg.right }
  }
  const last = segs[segs.length - 1].right
  return { in: last, out: last }
}

function miterRightVector(frame) {
  const rin = frame.in
  const rout = frame.out
  const dot = rin.x * rout.x + rin.z * rout.z
  if (dot >= 1 - 1e-12) return rin
  if (dot <= -1 + 1e-9) return rin
  const scale = 1 / (1 + dot)
  const x = (rin.x + rout.x) * scale
  const z = (rin.z + rout.z) * scale
  return { x: x === 0 ? 0 : x, z: z === 0 ? 0 : z }
}

export function getLaneStrip(model, laneId, options = {}) {
  const state = readState(model)
  if (!state) throw new TypeError('getLaneStrip: gueltiges WidthModel erforderlich')
  if (options === null || typeof options !== 'object' || Array.isArray(options)) {
    throw new TypeError('getLaneStrip: options muss ein Objekt sein')
  }
  if (typeof laneId !== 'string' || !state.laneSurfaces.has(laneId)) {
    throw new RangeError('getLaneStrip: unbekannte Lane-ID ' + String(laneId))
  }
  const surface = state.laneSurfaces.get(laneId)
  const geometry = state.laneGeometry.get(laneId)
  const length = geometry && geometry.valid ? geometry.length : null
  if (length === null) throw new RangeError('getLaneStrip: Spurgeometrie ungueltig fuer ' + laneId)
  const fromS = options.fromS === undefined ? 0 : options.fromS
  const toS = options.toS === undefined ? length : options.toS
  if (!isFiniteNumber(fromS) || !isFiniteNumber(toS) || fromS < 0 || toS > length || !(fromS < toS)) {
    throw new RangeError('getLaneStrip: fromS/toS muessen 0 <= fromS < toS <= ' + length + ' erfuellen')
  }
  const stepM = options.stepM
  if (stepM !== undefined && (!isFiniteNumber(stepM) || stepM <= 0)) {
    throw new RangeError('getLaneStrip: stepM muss eine endliche Zahl > 0 sein')
  }

  let samples
  if (stepM !== undefined) {
    samples = [fromS]
    const fullSteps = Math.floor((toS - fromS) / stepM + 1e-9)
    for (let k = 1; k <= fullSteps; k++) {
      const s = fromS + k * stepM
      if (s < toS - 1e-9) samples.push(s)
    }
    samples.push(toS)
  } else {
    const interior = []
    for (const station of surface.stations) {
      if (station.s > fromS + 1e-9 && station.s < toS - 1e-9) interior.push(station.s)
    }
    if (geometry.polyline && geometry.polyLen > 1e-9) {
      const scale = geometry.length / geometry.polyLen
      let travelled = 0
      for (let i = 1; i < geometry.polyline.length; i++) {
        const a = geometry.polyline[i - 1]
        const b = geometry.polyline[i]
        travelled += Math.hypot(b.x - a.x, b.z - a.z)
        const s = travelled * scale
        if (s > fromS + 1e-9 && s < toS - 1e-9) interior.push(s)
      }
    }
    interior.sort((a, b) => a - b)
    samples = [fromS]
    for (const s of interior) {
      if (s - samples[samples.length - 1] > 1e-9 && toS - s > 1e-9) samples.push(s)
    }
    samples.push(toS)
  }

  const left = []
  const right = []
  for (const s of samples) {
    const sample = sampleLaneSurface(model, laneId, s)
    const center = sample.centerlinePoint
    const frame = polylineFrameAt(geometry, s)
    const rightVec = frame ? miterRightVector(frame) : sample.right
    left.push(Object.freeze({
      x: center.x - rightVec.x * sample.leftHalfWidthM,
      y: center.y,
      z: center.z - rightVec.z * sample.leftHalfWidthM,
    }))
    right.push(Object.freeze({
      x: center.x + rightVec.x * sample.rightHalfWidthM,
      y: center.y,
      z: center.z + rightVec.z * sample.rightHalfWidthM,
    }))
  }

  const polygon = [...left, ...right.slice().reverse()]
  let twiceArea = 0
  for (let i = 0; i < polygon.length; i++) {
    const a = polygon[i]
    const b = polygon[(i + 1) % polygon.length]
    twiceArea += a.x * b.z - b.x * a.z
  }
  const areaM2 = Math.abs(twiceArea) / 2
  let minX = Infinity
  let maxX = -Infinity
  let minY = Infinity
  let maxY = -Infinity
  let minZ = Infinity
  let maxZ = -Infinity
  for (const point of polygon) {
    if (point.x < minX) minX = point.x
    if (point.x > maxX) maxX = point.x
    if (point.y < minY) minY = point.y
    if (point.y > maxY) maxY = point.y
    if (point.z < minZ) minZ = point.z
    if (point.z > maxZ) maxZ = point.z
  }
  return deepFreeze({
    laneId,
    resolved: surface.resolved,
    left,
    right,
    areaM2,
    bbox: { minX, maxX, minY, maxY, minZ, maxZ },
  })
}

export function getAdjacentLaneSpacing(model, laneIdA, laneIdB) {
  const state = readState(model)
  if (!state) throw new TypeError('getAdjacentLaneSpacing: gueltiges WidthModel erforderlich')
  if (typeof laneIdA !== 'string' || typeof laneIdB !== 'string' || laneIdA === laneIdB) {
    throw new RangeError('getAdjacentLaneSpacing: zwei verschiedene Lane-IDs erforderlich')
  }
  const a = state.laneCrossSections.get(laneIdA)
  const b = state.laneCrossSections.get(laneIdB)
  if (!a || !b) {
    throw new RangeError('getAdjacentLaneSpacing: beide Spuren muessen Querschnittsspuren sein')
  }
  if (a.roadId !== b.roadId || Math.abs(a.index - b.index) !== 1) {
    throw new RangeError('getAdjacentLaneSpacing: Spuren sind nicht benachbart (' + laneIdA + ', ' + laneIdB + ')')
  }
  return Math.abs(a.entry.centerOffsetM - b.entry.centerOffsetM)
}

function validateStoredState(state) {
  const issues = []
  const invariant = (entityType, entityId, message, fields = {}) => {
    issues.push(makeIssue(C.WIDTH_MODEL_INVARIANT, entityType, entityId, message, fields))
  }
  const close = (a, b) => Math.abs(a - b) <= NUMERIC_TOLERANCE

  for (const [roadId, cross] of state.roadCrossSections) {
    if (cross.version !== VERSION) {
      invariant('road', roadId, 'Querschnitt traegt eine ungueltige Version', { version: cross.version })
    }
    const medianW = cross.median && cross.median.widthM
    const leftM = cross.shoulders && cross.shoulders.leftM
    const rightM = cross.shoulders && cross.shoulders.rightM
    if (![medianW, leftM, rightM, cross.referenceWidthM, cross.carriagewayWidthM, cross.totalPavedWidthM].every(isFiniteNumber)) {
      invariant('road', roadId, 'Querschnitt enthaelt nicht-endliche Bilanzwerte', {})
      continue
    }
    let laneSum = 0
    let laneGeometryOk = Array.isArray(cross.lanes)
    for (const lane of cross.lanes || []) {
      const values = [lane.halfWidthM, lane.centerOffsetM, lane.innerEdgeM, lane.outerEdgeM]
      if (!values.every(isFiniteNumber)) {
        laneGeometryOk = false
        break
      }
      if (!close((lane.innerEdgeM + lane.outerEdgeM) / 2, lane.centerOffsetM) ||
          !close(Math.abs(lane.outerEdgeM - lane.innerEdgeM), lane.halfWidthM * 2)) {
        laneGeometryOk = false
        break
      }
      laneSum += lane.halfWidthM * 2
    }
    if (!laneGeometryOk) {
      invariant('road', roadId, 'Querschnittsspur hat inkonsistente Kanten/Breiten', {})
      continue
    }
    if (!close(medianW + leftM + rightM + laneSum, cross.referenceWidthM) ||
        !close(medianW + leftM + rightM + laneSum, cross.totalPavedWidthM) ||
        !close(cross.carriagewayWidthM, laneSum)) {
      invariant('road', roadId, 'Querschnittsbilanz ist inkonsistent',
        { lanesSumM: laneSum, referenceWidthM: cross.referenceWidthM,
          carriagewayWidthM: cross.carriagewayWidthM, totalPavedWidthM: cross.totalPavedWidthM })
    }
  }

  for (const [laneId, surface] of state.laneSurfaces) {
    if (surface.version !== VERSION) {
      invariant('lane', laneId, 'Spuroberflaeche traegt eine ungueltige Version', { version: surface.version })
    }
    if (!ROLES.includes(surface.role)) {
      invariant('lane', laneId, 'Spuroberflaeche hat eine ungueltige Rolle', { role: surface.role })
    }
    if (!PROVENANCES.includes(surface.provenance)) {
      invariant('lane', laneId, 'Spuroberflaeche hat eine ungueltige Herkunft', { provenance: surface.provenance })
    }
    if (state.mode === MODES.STRICT && !surface.resolved) {
      invariant('lane', laneId, 'Strict-Spuroberflaeche ist nicht aufgeloest', {})
    }
    if (!Array.isArray(surface.stations) || surface.stations.length === 0) {
      if (surface.resolved) invariant('lane', laneId, 'Aufgeloeste Spuroberflaeche hat keine Stationen', {})
      continue
    }
    const geometry = state.laneGeometry.get(laneId)
    const length = geometry && geometry.valid ? geometry.length : null
    let minHalf = Infinity
    let maxHalf = -Infinity
    let minW = Infinity
    let maxW = -Infinity
    let stationsOk = true
    for (let i = 0; i < surface.stations.length; i++) {
      const st = surface.stations[i]
      if (!isFiniteNumber(st.s) || !isFiniteNumber(st.leftHalfWidthM) || !isFiniteNumber(st.rightHalfWidthM)) {
        stationsOk = false
        invariant('lane', laneId, 'Profilstation enthaelt nicht-endliche Werte', { stationIndex: i })
        break
      }
      if (st.leftHalfWidthM < 0 || st.rightHalfWidthM < 0) {
        stationsOk = false
        invariant('lane', laneId, 'Profilstation hat negative Halbbreite', { stationIndex: i })
        break
      }
      if (length !== null && (st.s < -NUMERIC_TOLERANCE || st.s > length + NUMERIC_TOLERANCE)) {
        stationsOk = false
        invariant('lane', laneId, 'Profilstation liegt ausserhalb [0, lane.length]',
          { stationIndex: i, s: st.s, length })
        break
      }
      if (i > 0 && !(st.s > surface.stations[i - 1].s)) {
        stationsOk = false
        invariant('lane', laneId, 'Profilstationen sind nicht streng monoton', { stationIndex: i })
        break
      }
      const width = st.leftHalfWidthM + st.rightHalfWidthM
      minHalf = Math.min(minHalf, st.leftHalfWidthM, st.rightHalfWidthM)
      maxHalf = Math.max(maxHalf, st.leftHalfWidthM, st.rightHalfWidthM)
      minW = Math.min(minW, width)
      maxW = Math.max(maxW, width)
    }
    if (stationsOk && (!close(minHalf, surface.minHalfWidthM) || !close(maxHalf, surface.maxHalfWidthM) ||
        !close(minW, surface.minWidthM) || !close(maxW, surface.maxWidthM))) {
      invariant('lane', laneId, 'Profil-Min/Max-Werte stimmen nicht zu den Stationen', {})
    }
  }

  for (const [ixId, surface] of state.intersectionSurfaces) {
    if (surface.version !== VERSION) {
      invariant('intersection', ixId, 'Ringflaeche traegt eine ungueltige Version', { version: surface.version })
    }
    if (!PROVENANCES.includes(surface.provenance)) {
      invariant('intersection', ixId, 'Ringflaeche hat eine ungueltige Herkunft', { provenance: surface.provenance })
    }
    const widths = surface.ringLaneWidthsM
    if (!Array.isArray(widths) || widths.length === 0 ||
        !widths.every(w => isFiniteNumber(w) && w > 0)) {
      invariant('intersection', ixId, 'Ringbreiten sind ungueltig', {})
      continue
    }
    if (surface.ringLaneCount !== widths.length || !close(surface.ringLaneWidthM, widths[0])) {
      invariant('intersection', ixId, 'Ringanzahl oder Skalar-Ringbreite ist inkonsistent',
        { ringLaneCount: surface.ringLaneCount, widthsLength: widths.length, ringLaneWidthM: surface.ringLaneWidthM })
    }
    if (widths.some(w => !close(w, widths[0]))) {
      invariant('intersection', ixId, 'Ringbreiten sind in G1 nicht uniform', { ringLaneWidthsM: widths.slice() })
    }
  }
  return issues
}

export function validateWidthModel(model) {
  const state = readState(model)
  if (!state) {
    return deepFreeze({
      valid: false,
      issues: sortIssues([makeIssue(C.WIDTH_MODEL_INVALID, 'model', null,
        'Ungueltiges WidthModel: kein eingefrorenes Modell aus createWidthModel', {})]),
    })
  }
  const invariantIssues = validateStoredState(state)
  const issues = sortIssues([...state.diagnostics, ...invariantIssues])
  return deepFreeze({
    valid: state.blockingIssues.length === 0 && invariantIssues.length === 0,
    issues,
  })
}

