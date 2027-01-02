// NetworkValidator: prueft ein Strassennetz ausschliesslich anhand seiner Daten.
// Er funktioniert mit dem RoadNetworkManager und mit einfachen Daten-Snapshots
// ({nodes, roads, lanes, connections, intersections}) und veraendert nichts.
import {
  CONNECTION_KINDS,
  TURN_MANEUVERS,
  distance2,
  dot2,
  isFiniteNumber,
  isIntersectionType,
  isLaneType,
  isManeuver,
  isValidLayer,
  normalize2,
  polylineLength,
} from './network-types.js'
import {
  INTERSECTION_QUALITY_VERSION,
  GEOMETRY_DIAGNOSTIC_CODES,
  GEOMETRY_THRESHOLDS,
  analyzeNetworkGeometry,
} from './intersection-quality.js'
import {
  TOPOLOGY_CHECK_VERSION,
  TOPOLOGY_CHECK_CODES,
  checkBuiltIntersectionTopology,
} from './intersection-topology-checks.js'
import {
  createWidthModel,
  validateWidthModel,
  WidthModelError,
  WIDTH_CODES,
} from './width-model.js'

export {
  INTERSECTION_QUALITY_VERSION,
  GEOMETRY_DIAGNOSTIC_CODES,
  GEOMETRY_THRESHOLDS,
  analyzeNetworkGeometry,
} from './intersection-quality.js'
export {
  TOPOLOGY_CHECK_VERSION,
  TOPOLOGY_CHECK_CODES,
} from './intersection-topology-checks.js'

export const VALIDATION_CODES = Object.freeze({
  DUPLICATE_ID: 'DUPLICATE_ID',
  MISSING_FIELD: 'MISSING_FIELD',
  INVALID_LAYER: 'INVALID_LAYER',
  GEOMETRY_ERROR: 'GEOMETRY_ERROR',
  INVALID_STOP_POSITION: 'INVALID_STOP_POSITION',
  WRONG_TRAVEL_DIRECTION: 'WRONG_TRAVEL_DIRECTION',
  ONE_WAY_VIOLATION: 'ONE_WAY_VIOLATION',
  LANE_COUNT_MISMATCH: 'LANE_COUNT_MISMATCH',
  INVALID_CONNECTION: 'INVALID_CONNECTION',
  INVALID_LANE_CHANGE: 'INVALID_LANE_CHANGE',
  INVALID_LAYER_CONNECTION: 'INVALID_LAYER_CONNECTION',
  LANE_LINK_MISMATCH: 'LANE_LINK_MISMATCH',
  MISSING_PREDECESSOR: 'MISSING_PREDECESSOR',
  MISSING_SUCCESSOR: 'MISSING_SUCCESSOR',
  CONTRADICTORY_MANEUVER: 'CONTRADICTORY_MANEUVER',
  UNREACHABLE_LANE: 'UNREACHABLE_LANE',
  UNREACHABLE_INTERSECTION: 'UNREACHABLE_INTERSECTION',
  INTERSECTION_CONFIGURATION: 'INTERSECTION_CONFIGURATION',
})

const ENDPOINT_TOLERANCE = 0.75
const LAYER_LINK_MAX_DISTANCE = 5.0
const STOP_POSITION_TOLERANCE = 1.0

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

function pointValid(p) {
  return !!p && isFiniteNumber(p.x) && isFiniteNumber(p.z)
}

function laneStartNodeId(lane, road) {
  if (!road) return null
  if (lane.travel === 'forward') return road.startNodeId ?? null
  if (lane.travel === 'reverse') return road.endNodeId ?? null
  return null
}

function laneEndNodeId(lane, road) {
  if (!road) return null
  if (lane.travel === 'forward') return road.endNodeId ?? null
  if (lane.travel === 'reverse') return road.startNodeId ?? null
  return null
}

function maneuverSet(list) {
  return new Set((Array.isArray(list) ? list : []).filter(m => TURN_MANEUVERS.includes(m)))
}

export function validateNetwork(network, options = {}) {
  const errors = []
  const warnings = []
  const { nodes, roads, lanes: rawLanes, connections, intersections } = getCollections(network)
  const lanes = rawLanes.map(l => ({ ...l }))

  const addError = (code, entityType, entityId, message) => {
    errors.push({ code, entityType, entityId: entityId ?? null, message })
  }

  // -------------------------------------------------------------------------
  // 1) IDs: Eindeutigkeit innerhalb und ueber alle Entitaetstypen
  // -------------------------------------------------------------------------
  const allEntities = [
    ['node', nodes], ['road', roads], ['lane', lanes], ['connection', connections], ['intersection', intersections],
  ]
  const idOwner = new Map()
  for (const [type, list] of allEntities) {
    const seenInType = new Set()
    for (const item of list) {
      const id = item?.id
      if (typeof id !== 'string' || !id.trim()) {
        addError(VALIDATION_CODES.MISSING_FIELD, type, null, type + ' ohne gueltige ID gefunden')
        continue
      }
      if (seenInType.has(id)) {
        addError(VALIDATION_CODES.DUPLICATE_ID, type, id, type + ' "' + id + '" ist mehrfach vorhanden')
      }
      seenInType.add(id)
      if (idOwner.has(id) && idOwner.get(id) !== type) {
        addError(VALIDATION_CODES.DUPLICATE_ID, type, id, 'ID "' + id + '" wird bereits von ' + idOwner.get(id) + ' verwendet')
      } else if (!idOwner.has(id)) {
        idOwner.set(id, type)
      }
    }
  }

  const nodeById = new Map()
  for (const n of nodes) if (n && typeof n.id === 'string' && !nodeById.has(n.id)) nodeById.set(n.id, n)
  const roadById = new Map()
  for (const r of roads) if (r && typeof r.id === 'string' && !roadById.has(r.id)) roadById.set(r.id, r)
  const laneById = new Map()
  const lanesByRoad = new Map()
  for (const l of lanes) {
    if (l && typeof l.id === 'string' && !laneById.has(l.id)) laneById.set(l.id, l)
    if (l && l.roadId) {
      let list = lanesByRoad.get(l.roadId)
      if (!list) { list = []; lanesByRoad.set(l.roadId, list) }
      list.push(l)
    }
  }
  const connById = new Map()
  const outgoingByLane = new Map()
  const longPairSet = new Set()
  const longFromSet = new Set()
  const laneChangeToByLane = new Map()
  for (const c of connections) {
    if (!c) continue
    if (typeof c.id === 'string' && !connById.has(c.id)) connById.set(c.id, c)
    let out = outgoingByLane.get(c.fromLaneId)
    if (!out) { out = []; outgoingByLane.set(c.fromLaneId, out) }
    out.push(c)
    if (c.kind === 'successor' || c.kind === 'layerTransition') {
      longPairSet.add(c.fromLaneId + '|' + c.toLaneId)
      longFromSet.add(c.fromLaneId)
    } else if (c.kind === 'laneChange') {
      let list = laneChangeToByLane.get(c.toLaneId)
      if (!list) { list = []; laneChangeToByLane.set(c.toLaneId, list) }
      list.push(c.fromLaneId)
    }
  }
  const ixById = new Map()
  for (const i of intersections) if (i && typeof i.id === 'string' && !ixById.has(i.id)) ixById.set(i.id, i)

  // -------------------------------------------------------------------------
  // 2) Ebenen und Grundfelder der Knoten/Strassen/Kreuzungen
  // -------------------------------------------------------------------------
  for (const n of nodes) {
    if (!pointValid(n)) addError(VALIDATION_CODES.GEOMETRY_ERROR, 'node', n?.id, 'Knoten hat ungueltige Koordinaten')
    if (!isValidLayer(n.layer)) addError(VALIDATION_CODES.INVALID_LAYER, 'node', n.id, 'Knoten "' + n.id + '" hat ungueltige Ebene "' + n.layer + '"')
  }
  for (const r of roads) {
    if (!pointValid(r.start) || !pointValid(r.end)) {
      addError(VALIDATION_CODES.GEOMETRY_ERROR, 'road', r.id, 'Strasse "' + r.id + '" hat ungueltige Start-/Endpunkte')
    }
    if (!isValidLayer(r.layer)) addError(VALIDATION_CODES.INVALID_LAYER, 'road', r.id, 'Strasse "' + r.id + '" hat ungueltige Ebene "' + r.layer + '"')
    if (!Number.isInteger(r.laneCount) || r.laneCount < 1) {
      addError(VALIDATION_CODES.LANE_COUNT_MISMATCH, 'road', r.id, 'Strasse "' + r.id + '" hat ungueltige Spuranzahl')
    }
    for (const endKey of ['startNodeId', 'endNodeId']) {
      const nodeId = r[endKey]
      if (!nodeId) continue
      const node = nodeById.get(nodeId)
      const point = endKey === 'startNodeId' ? r.start : r.end
      if (!node) {
        addError(VALIDATION_CODES.INVALID_CONNECTION, 'road', r.id, 'Strasse "' + r.id + '" verweist auf fehlenden Knoten "' + nodeId + '"')
        continue
      }
      if (node.layer !== r.layer) {
        addError(VALIDATION_CODES.INVALID_LAYER, 'road', r.id, 'Strasse "' + r.id + '" (Ebene ' + r.layer + ') endet an Knoten "' + nodeId + '" auf Ebene ' + node.layer)
      }
      if (pointValid(point) && pointValid(node) && distance2(point, node) > 0.1) {
        addError(VALIDATION_CODES.GEOMETRY_ERROR, 'road', r.id, 'Strasse "' + r.id + '" endet nicht am Knoten "' + nodeId + '"')
      }
    }
  }

  for (const ix of intersections) {
    if (!isValidLayer(ix.layer)) addError(VALIDATION_CODES.INVALID_LAYER, 'intersection', ix.id, 'Kreuzung "' + ix.id + '" hat ungueltige Ebene "' + ix.layer + '"')
    if (!isIntersectionType(ix.type)) addError(VALIDATION_CODES.INTERSECTION_CONFIGURATION, 'intersection', ix.id, 'Kreuzung "' + ix.id + '" hat unbekanntes Template "' + ix.type + '"')
    const node = nodeById.get(ix.nodeId)
    if (!node) {
      addError(VALIDATION_CODES.INTERSECTION_CONFIGURATION, 'intersection', ix.id, 'Kreuzung "' + ix.id + '" verweist auf fehlenden Knoten "' + ix.nodeId + '"')
    } else {
      if (node.intersectionId !== ix.id) {
        addError(VALIDATION_CODES.INTERSECTION_CONFIGURATION, 'intersection', ix.id, 'Knoten "' + node.id + '" verweist nicht auf Kreuzung "' + ix.id + '"')
      }
      if (node.layer !== ix.layer) {
        addError(VALIDATION_CODES.INVALID_LAYER, 'intersection', ix.id, 'Kreuzung "' + ix.id + '" und Knoten "' + node.id + '" liegen auf verschiedenen Ebenen')
      }
      if (pointValid(ix) && pointValid(node) && distance2(ix, node) > 0.01) {
        addError(VALIDATION_CODES.GEOMETRY_ERROR, 'intersection', ix.id, 'Kreuzung "' + ix.id + '" liegt nicht am Knoten "' + node.id + '"')
      }
    }
    for (const id of ix.internalLaneIds || []) {
      if (!laneById.has(id)) addError(VALIDATION_CODES.INTERSECTION_CONFIGURATION, 'intersection', ix.id, 'Kreuzung "' + ix.id + '" verweist auf fehlende interne Spur "' + id + '"')
    }
    for (const id of ix.connectionIds || []) {
      if (!connById.has(id)) addError(VALIDATION_CODES.INTERSECTION_CONFIGURATION, 'intersection', ix.id, 'Kreuzung "' + ix.id + '" verweist auf fehlende Verbindung "' + id + '"')
    }
  }
  for (const n of nodes) {
    if (!n.intersectionId) continue
    const ix = ixById.get(n.intersectionId)
    if (!ix) {
      addError(VALIDATION_CODES.INTERSECTION_CONFIGURATION, 'node', n.id, 'Knoten "' + n.id + '" verweist auf fehlende Kreuzung "' + n.intersectionId + '"')
    } else if (ix.nodeId !== n.id) {
      addError(VALIDATION_CODES.INTERSECTION_CONFIGURATION, 'node', n.id, 'Knoten "' + n.id + '" und Kreuzung "' + ix.id + '" passen nicht zusammen')
    }
  }

  // -------------------------------------------------------------------------
  // 3) Spuren: Geometrie, Typen, Ebenen, Fahrtrichtungen, Einbahnregeln
  // -------------------------------------------------------------------------
  for (const lane of lanes) {
    const isInternal = !!lane.intersectionId
    const road = roadById.get(lane.roadId)
    if (!road) {
      addError(VALIDATION_CODES.MISSING_FIELD, 'lane', lane.id, 'Spur "' + lane.id + '" verweist auf fehlende Strasse "' + lane.roadId + '"')
    }
    if (!isFiniteNumber(lane.startY) || !isFiniteNumber(lane.endY)) {
      addError(VALIDATION_CODES.GEOMETRY_ERROR, 'lane', lane.id, 'Spur "' + lane.id + '" hat ungueltige Hoehenwerte (startY/endY)')
    } else if (Number.isFinite(lane.length) && lane.length > 0.01) {
      const slope = Math.abs(lane.endY - lane.startY) / lane.length
      if (slope > 0.25 + 1e-9) {
        addError(VALIDATION_CODES.GEOMETRY_ERROR, 'lane', lane.id, 'Spur "' + lane.id + '" ist zu steil (' + (slope * 100).toFixed(1) + '% > 25%)')
      }
    }
    if (!isLaneType(lane.type)) {
      addError(VALIDATION_CODES.MISSING_FIELD, 'lane', lane.id, 'Spur "' + lane.id + '" hat ungueltigen Spurtyp "' + lane.type + '"')
    }
    if (!isValidLayer(lane.layer)) {
      addError(VALIDATION_CODES.INVALID_LAYER, 'lane', lane.id, 'Spur "' + lane.id + '" hat ungueltige Ebene "' + lane.layer + '"')
    }
    if (isInternal) {
      const ix = ixById.get(lane.intersectionId)
      if (!ix) {
        addError(VALIDATION_CODES.INTERSECTION_CONFIGURATION, 'lane', lane.id, 'Interne Spur "' + lane.id + '" verweist auf fehlende Kreuzung "' + lane.intersectionId + '"')
      } else {
        if (lane.layer !== ix.layer) {
          addError(VALIDATION_CODES.INVALID_LAYER, 'lane', lane.id, 'Interne Spur "' + lane.id + '" liegt auf Ebene ' + lane.layer + ', Kreuzung "' + ix.id + '" auf Ebene ' + ix.layer)
        }
        if (!(ix.internalLaneIds || []).includes(lane.id)) {
          addError(VALIDATION_CODES.INTERSECTION_CONFIGURATION, 'lane', lane.id, 'Interne Spur "' + lane.id + '" fehlt in der Spurenliste der Kreuzung "' + ix.id + '"')
        }
      }
    } else {
      if (road) {
        if (lane.layer !== road.layer) {
          addError(VALIDATION_CODES.INVALID_LAYER, 'lane', lane.id, 'Spur "' + lane.id + '" liegt auf Ebene ' + lane.layer + ', Strasse "' + road.id + '" auf Ebene ' + road.layer)
        }
        if (!(road.laneIds || []).includes(lane.id)) {
          addError(VALIDATION_CODES.LANE_COUNT_MISMATCH, 'lane', lane.id, 'Spur "' + lane.id + '" fehlt in der Spurenliste der Strasse "' + road.id + '"')
        }
      }
    }

    // Geometrie
    if (!pointValid(lane.start) || !pointValid(lane.end)) {
      addError(VALIDATION_CODES.GEOMETRY_ERROR, 'lane', lane.id, 'Spur "' + lane.id + '" hat ungueltige Start-/Endpunkte')
    } else {
      if (!(lane.length > 0.01) || !isFiniteNumber(lane.length)) {
        addError(VALIDATION_CODES.GEOMETRY_ERROR, 'lane', lane.id, 'Spur "' + lane.id + '" hat ungueltige Laenge')
      }
      if (!pointValid(lane.direction) || Math.abs(Math.hypot(lane.direction.x, lane.direction.z) - 1) > 0.05) {
        addError(VALIDATION_CODES.GEOMETRY_ERROR, 'lane', lane.id, 'Spur "' + lane.id + '" hat keine gueltige Fahrtrichtung')
      } else {
        const chord = normalize2(lane.end.x - lane.start.x, lane.end.z - lane.start.z)
        if (chord && dot2(chord, lane.direction) < 0.2) {
          addError(VALIDATION_CODES.WRONG_TRAVEL_DIRECTION, 'lane', lane.id, 'Spur "' + lane.id + '": Fahrtrichtung passt nicht zur Geometrie')
        }
      }
      if (Array.isArray(lane.polyline) && lane.polyline.length >= 2) {
        for (const p of lane.polyline) {
          if (!pointValid(p)) {
            addError(VALIDATION_CODES.GEOMETRY_ERROR, 'lane', lane.id, 'Spur "' + lane.id + '" hat ungueltigen Stuetzpunkt')
            break
          }
        }
        if (polylineLength(lane.polyline) <= 0.01) {
          addError(VALIDATION_CODES.GEOMETRY_ERROR, 'lane', lane.id, 'Spur "' + lane.id + '" hat eine leere Polylinie')
        }
      } else {
        addError(VALIDATION_CODES.GEOMETRY_ERROR, 'lane', lane.id, 'Spur "' + lane.id + '" hat keine gueltige Polylinie')
      }
    }
    if (!pointValid(lane.stopPosition)) {
      addError(VALIDATION_CODES.INVALID_STOP_POSITION, 'lane', lane.id, 'Spur "' + lane.id + '" hat keine gueltige Halteposition')
    } else if (pointValid(lane.end) && distance2(lane.stopPosition, lane.end) > STOP_POSITION_TOLERANCE) {
      addError(VALIDATION_CODES.INVALID_STOP_POSITION, 'lane', lane.id, 'Halteposition von "' + lane.id + '" liegt nicht am Spurende')
    }

    // Manoever: gueltig, nicht doppelt
    if (!Array.isArray(lane.maneuvers) || lane.maneuvers.length === 0) {
      addError(VALIDATION_CODES.CONTRADICTORY_MANEUVER, 'lane', lane.id, 'Spur "' + lane.id + '" hat keine erlaubten Fahrmanoever')
    } else {
      const seen = new Set()
      for (const m of lane.maneuvers) {
        if (!isManeuver(m)) {
          addError(VALIDATION_CODES.CONTRADICTORY_MANEUVER, 'lane', lane.id, 'Spur "' + lane.id + '" enthaelt unbekanntes Manoever "' + m + '"')
        }
        if (seen.has(m)) {
          addError(VALIDATION_CODES.CONTRADICTORY_MANEUVER, 'lane', lane.id, 'Spur "' + lane.id + '" enthaelt Manoever "' + m + '" doppelt')
        }
        seen.add(m)
      }
      if (lane.maneuvers.length === 1 && (lane.maneuvers[0] === 'laneChange' || lane.maneuvers[0] === 'layerTransition')) {
        addError(VALIDATION_CODES.CONTRADICTORY_MANEUVER, 'lane', lane.id, 'Spur "' + lane.id + '" hat nur ein Wechselmanoever und keine Fahrtrichtung')
      }
    }

    // Fahrtrichtung / Typ (nur regulaere Strassenspuren)
    if (!isInternal) {
      if (lane.travel !== 'forward' && lane.travel !== 'reverse') {
        addError(VALIDATION_CODES.WRONG_TRAVEL_DIRECTION, 'lane', lane.id, 'Strassenspur "' + lane.id + '" hat keine gueltige travel-Richtung')
      } else if (road) {
        const roadDir = road.direction || (pointValid(road.start) && pointValid(road.end)
          ? normalize2(road.end.x - road.start.x, road.end.z - road.start.z)
          : null)
        if (roadDir) {
          const expected = lane.travel === 'forward' ? 1 : -1
          const along = (lane.direction?.x || 0) * roadDir.x + (lane.direction?.z || 0) * roadDir.z
          if (along * expected < 0.95) {
            addError(VALIDATION_CODES.WRONG_TRAVEL_DIRECTION, 'lane', lane.id, 'Spur "' + lane.id + '" faehrt nicht in ihrer deklarierten Richtung ("' + lane.travel + '")')
          }
        }
      }
    }

    // Typ-/Manoever-Widersprueche fuer Abbiegespuren
    if (['straight', 'left', 'right', 'combined'].includes(lane.type) && Array.isArray(lane.maneuvers)) {
      const turns = lane.maneuvers.filter(m => TURN_MANEUVERS.includes(m)).sort()
      if (lane.type === 'combined') {
        if (turns.length < 2) {
          addError(VALIDATION_CODES.CONTRADICTORY_MANEUVER, 'lane', lane.id, 'Kombinierte Spur "' + lane.id + '" erlaubt weniger als zwei Abbiegearten')
        }
      } else if (turns.length !== 1 || turns[0] !== lane.type) {
        addError(VALIDATION_CODES.CONTRADICTORY_MANEUVER, 'lane', lane.id, 'Spur "' + lane.id + '" hat Typ "' + lane.type + '", aber Manoever [' + turns.join(', ') + ']')
      }
    }
    if (isInternal && lane.maneuver && Array.isArray(lane.maneuvers) && !lane.maneuvers.includes(lane.maneuver)) {
      addError(VALIDATION_CODES.CONTRADICTORY_MANEUVER, 'lane', lane.id, 'Interne Spur "' + lane.id + '" hat Manoever "' + lane.maneuver + '", das nicht in ihren erlaubten Manoevern steht')
    }
  }

  for (const road of roads) {
    const laneIds = Array.isArray(road.laneIds) ? road.laneIds : []
    const roadLanes = []
    for (const id of laneIds) {
      const lane = laneById.get(id)
      if (!lane) {
        addError(VALIDATION_CODES.LANE_COUNT_MISMATCH, 'road', road.id, 'Strasse "' + road.id + '" verweist auf fehlende Spur "' + id + '"')
        continue
      }
      if (lane.intersectionId) {
        addError(VALIDATION_CODES.LANE_COUNT_MISMATCH, 'road', road.id, 'Strasse "' + road.id + '" enthaelt die interne Spur "' + id + '"')
      }
      if (lane.roadId !== road.id) {
        addError(VALIDATION_CODES.LANE_COUNT_MISMATCH, 'lane', lane.id, 'Spur "' + lane.id + '" steht in der Spurenliste von "' + road.id + '", gehoert aber zu "' + lane.roadId + '"')
      }
      roadLanes.push(lane)
    }
    if (Number.isInteger(road.laneCount) && roadLanes.length !== road.laneCount) {
      addError(VALIDATION_CODES.LANE_COUNT_MISMATCH, 'road', road.id, 'Strasse "' + road.id + '" erwartet ' + road.laneCount + ' Spuren, hat aber ' + roadLanes.length)
    }
    if (road.oneWay) {
      const checked = new Set()
      for (const lane of [...roadLanes, ...(lanesByRoad.get(road.id) || [])]) {
        if (checked.has(lane.id)) continue
        checked.add(lane.id)
        if (lane.travel !== 'forward') {
          addError(VALIDATION_CODES.ONE_WAY_VIOLATION, 'lane', lane.id, 'Einbahnstrasse "' + road.id + '" enthaelt eine Spur in Gegenrichtung ("' + lane.travel + '")')
        }
      }
    } else {
      const forward = roadLanes.filter(l => l.travel === 'forward').length
      const reverse = roadLanes.filter(l => l.travel === 'reverse').length
      if (!forward || !reverse) {
        addError(VALIDATION_CODES.ONE_WAY_VIOLATION, 'road', road.id, 'Zweibahnstrasse "' + road.id + '" hat keine Spuren in beiden Fahrtrichtungen')
      }
      if (roadLanes.length % 2 !== 0) {
        addError(VALIDATION_CODES.LANE_COUNT_MISMATCH, 'road', road.id, 'Zweibahnstrasse "' + road.id + '" hat eine ungerade Spuranzahl')
      }
    }
  }

  // -------------------------------------------------------------------------
  // 4) Verbindungen: Existenz, Art, Ebenen, Geometrie, Spurwechsel
  // -------------------------------------------------------------------------
  const seenPairs = new Map()
  for (const conn of connections) {
    const from = laneById.get(conn.fromLaneId)
    const to = laneById.get(conn.toLaneId)
    if (!from || !to) {
      addError(VALIDATION_CODES.INVALID_CONNECTION, 'connection', conn.id,
        'Verbindung "' + conn.id + '" verweist auf fehlende Spur (' + conn.fromLaneId + ' -> ' + conn.toLaneId + ')')
      continue
    }
    if (conn.fromLaneId === conn.toLaneId) {
      addError(VALIDATION_CODES.INVALID_CONNECTION, 'connection', conn.id, 'Verbindung "' + conn.id + '" verbindet eine Spur mit sich selbst')
    }
    if (![CONNECTION_KINDS.SUCCESSOR, CONNECTION_KINDS.LANE_CHANGE, CONNECTION_KINDS.LAYER_TRANSITION].includes(conn.kind)) {
      addError(VALIDATION_CODES.INVALID_CONNECTION, 'connection', conn.id, 'Verbindung "' + conn.id + '" hat ungueltige Art "' + conn.kind + '"')
    }
    if (conn.maneuver != null && !isManeuver(conn.maneuver)) {
      addError(VALIDATION_CODES.INVALID_CONNECTION, 'connection', conn.id, 'Verbindung "' + conn.id + '" hat ungueltiges Manoever "' + conn.maneuver + '"')
    }
    if (!isValidLayer(conn.layer) || !isValidLayer(conn.fromLayer) || !isValidLayer(conn.toLayer)) {
      addError(VALIDATION_CODES.INVALID_LAYER, 'connection', conn.id, 'Verbindung "' + conn.id + '" hat ungueltige Ebenenangaben')
    }
    if (conn.fromLayer !== from.layer || conn.toLayer !== to.layer || conn.layer !== conn.fromLayer) {
      addError(VALIDATION_CODES.INVALID_LAYER, 'connection', conn.id,
        'Verbindung "' + conn.id + '" hat Ebenenangaben, die nicht zu den Spuren passen (' + conn.layer + '/' + conn.fromLayer + ' -> ' + conn.toLayer + ')')
    }
    if (conn.intersectionId) {
      const ix = ixById.get(conn.intersectionId)
      if (!ix) {
        addError(VALIDATION_CODES.INVALID_CONNECTION, 'connection', conn.id, 'Verbindung "' + conn.id + '" verweist auf fehlende Kreuzung "' + conn.intersectionId + '"')
      } else if (!(ix.connectionIds || []).includes(conn.id)) {
        addError(VALIDATION_CODES.INTERSECTION_CONFIGURATION, 'connection', conn.id, 'Verbindung "' + conn.id + '" fehlt in der Verbindungsliste der Kreuzung "' + ix.id + '"')
      }
    }
    for (const endpoint of [from, to]) {
      if (endpoint.intersectionId && conn.intersectionId && endpoint.intersectionId !== conn.intersectionId) {
        addError(VALIDATION_CODES.INTERSECTION_CONFIGURATION, 'connection', conn.id, 'Verbindung "' + conn.id + '" verbindet eine Spur der Kreuzung "' + endpoint.intersectionId + '" mit falschem Kreuzungsbezug "' + conn.intersectionId + '"')
      }
    }

    const pairKey = conn.kind + '|' + conn.fromLaneId + '|' + conn.toLaneId
    if (seenPairs.has(pairKey)) {
      addError(VALIDATION_CODES.INVALID_CONNECTION, 'connection', conn.id, 'Doppelte Verbindung ' + conn.fromLaneId + ' -> ' + conn.toLaneId + ' (' + conn.kind + ')')
    }
    seenPairs.set(pairKey, conn.id)

    const differentLayer = from.layer !== to.layer
    if (conn.kind === CONNECTION_KINDS.LAYER_TRANSITION) {
      if (!differentLayer) {
        addError(VALIDATION_CODES.INVALID_LAYER_CONNECTION, 'connection', conn.id, 'Ebenenverbindung "' + conn.id + '" verbindet Spuren auf derselben Ebene ' + from.layer)
      } else {
        if (Math.abs(from.layer - to.layer) !== 1) {
          addError(VALIDATION_CODES.INVALID_LAYER_CONNECTION, 'connection', conn.id, 'Ebenenverbindung "' + conn.id + '" ueberspringt Ebenen (' + from.layer + ' -> ' + to.layer + ')')
        }
        if (conn.maneuver !== 'layerTransition') {
          addError(VALIDATION_CODES.INVALID_LAYER_CONNECTION, 'connection', conn.id, 'Ebenenverbindung "' + conn.id + '" hat Manoever "' + conn.maneuver + '" statt "layerTransition"')
        }
        if (Number.isFinite(from.endY) && Number.isFinite(to.startY) && Math.abs(from.endY - to.startY) > 0.75) {
          addError(VALIDATION_CODES.INVALID_LAYER_CONNECTION, 'connection', conn.id,
            'Ebenenverbindung "' + conn.id + '" hat einen Hoehensprung von ' + Math.abs(from.endY - to.startY).toFixed(2) + ' m')
        }
        if (pointValid(from.end) && pointValid(to.start) && distance2(from.end, to.start) > LAYER_LINK_MAX_DISTANCE) {
          addError(VALIDATION_CODES.INVALID_LAYER_CONNECTION, 'connection', conn.id,
            'Ebenenverbindung "' + conn.id + '": Spurenden liegen zu weit auseinander (' + distance2(from.end, to.start).toFixed(2) + ' m)')
        }
      }
    } else if (differentLayer) {
      addError(VALIDATION_CODES.INVALID_LAYER_CONNECTION, 'connection', conn.id,
        'Verbindung "' + conn.id + '" wechselt die Ebene (' + from.layer + ' -> ' + to.layer + '), ist aber als "' + conn.kind + '" angelegt')
    }

    if (conn.kind === CONNECTION_KINDS.SUCCESSOR) {
      if (Number.isFinite(from.endY) && Number.isFinite(to.startY) && Math.abs(from.endY - to.startY) > 0.75) {
        addError(VALIDATION_CODES.INVALID_CONNECTION, 'connection', conn.id,
          'Verbindung "' + conn.id + '": Hoehensprung ' + Math.abs(from.endY - to.startY).toFixed(2) + ' m zwischen "' + from.id + '" und "' + to.id + '"')
      }
      if (pointValid(from.end) && pointValid(to.start) && distance2(from.end, to.start) > ENDPOINT_TOLERANCE) {
        addError(VALIDATION_CODES.INVALID_CONNECTION, 'connection', conn.id,
          'Verbindung "' + conn.id + '": Ende von "' + from.id + '" und Start von "' + to.id + '" liegen ' + distance2(from.end, to.start).toFixed(2) + ' m auseinander')
      }
    }

    if (conn.kind === CONNECTION_KINDS.LANE_CHANGE) {
      if (differentLayer) {
        addError(VALIDATION_CODES.INVALID_LANE_CHANGE, 'connection', conn.id, 'Spurwechsel "' + conn.id + '" darf nicht die Ebene wechseln')
      }
      const bothRoadLanes = !from.intersectionId && !to.intersectionId
      if (bothRoadLanes) {
        if (from.roadId !== to.roadId) {
          addError(VALIDATION_CODES.INVALID_LANE_CHANGE, 'connection', conn.id, 'Spurwechsel "' + conn.id + '" verbindet Spuren verschiedener Strassen')
        }
        if (from.travel !== to.travel) {
          addError(VALIDATION_CODES.INVALID_LANE_CHANGE, 'connection', conn.id, 'Spurwechsel "' + conn.id + '" verbindet entgegengesetzte Fahrtrichtungen')
        }
        if (Math.abs((from.index ?? 0) - (to.index ?? 0)) !== 1) {
          addError(VALIDATION_CODES.INVALID_LANE_CHANGE, 'connection', conn.id, 'Spurwechsel "' + conn.id + '" verbindet keine benachbarten Spuren')
        }
      } else if (from.intersectionId !== to.intersectionId) {
        addError(VALIDATION_CODES.INVALID_LANE_CHANGE, 'connection', conn.id, 'Interner Spurwechsel "' + conn.id + '" verbindet verschiedene Kreuzungen')
      }
      if (dot2(from.direction || { x: 0, z: 0 }, to.direction || { x: 0, z: 0 }) < 0.5) {
        addError(VALIDATION_CODES.INVALID_LANE_CHANGE, 'connection', conn.id, 'Spurwechsel "' + conn.id + '" verbindet Spuren mit zu unterschiedlicher Richtung')
      }
    }
  }

  // -------------------------------------------------------------------------
  // 5) Vorgaenger/Nachfolger: Konsistenz mit Verbindungen und Pflichten
  // -------------------------------------------------------------------------
  for (const lane of lanes) {
    if (!Array.isArray(lane.predecessors)) lane.predecessors = []
    if (!Array.isArray(lane.successors)) lane.successors = []
    const predSet = new Set()
    for (const id of lane.predecessors) {
      if (predSet.has(id)) addError(VALIDATION_CODES.LANE_LINK_MISMATCH, 'lane', lane.id, 'Spur "' + lane.id + '" fuehrt Vorgaenger "' + id + '" doppelt')
      predSet.add(id)
      if (!laneById.has(id)) {
        addError(VALIDATION_CODES.LANE_LINK_MISMATCH, 'lane', lane.id, 'Spur "' + lane.id + '" nennt fehlenden Vorgaenger "' + id + '"')
        continue
      }
      if (!longPairSet.has(id + '|' + lane.id)) {
        addError(VALIDATION_CODES.LANE_LINK_MISMATCH, 'lane', lane.id, 'Spur "' + lane.id + '" nennt Vorgaenger "' + id + '", aber es gibt keine passende Verbindung')
      }
    }
    const succSet = new Set()
    for (const id of lane.successors) {
      if (succSet.has(id)) addError(VALIDATION_CODES.LANE_LINK_MISMATCH, 'lane', lane.id, 'Spur "' + lane.id + '" fuehrt Nachfolger "' + id + '" doppelt')
      succSet.add(id)
      if (!laneById.has(id)) {
        addError(VALIDATION_CODES.LANE_LINK_MISMATCH, 'lane', lane.id, 'Spur "' + lane.id + '" nennt fehlenden Nachfolger "' + id + '"')
        continue
      }
      if (!longPairSet.has(lane.id + '|' + id)) {
        addError(VALIDATION_CODES.LANE_LINK_MISMATCH, 'lane', lane.id, 'Spur "' + lane.id + '" nennt Nachfolger "' + id + '", aber es gibt keine passende Verbindung')
      }
    }
  }
  for (const conn of connections) {
    if (conn.kind !== 'successor' && conn.kind !== 'layerTransition') continue
    const from = laneById.get(conn.fromLaneId)
    const to = laneById.get(conn.toLaneId)
    if (from && !(Array.isArray(from.successors) ? from.successors : []).includes(conn.toLaneId)) {
      addError(VALIDATION_CODES.LANE_LINK_MISMATCH, 'lane', from.id, 'Spur "' + from.id + '" fehlt Nachfolger "' + conn.toLaneId + '" in successors')
    }
    if (to && !(Array.isArray(to.predecessors) ? to.predecessors : []).includes(conn.fromLaneId)) {
      addError(VALIDATION_CODES.LANE_LINK_MISMATCH, 'lane', to.id, 'Spur "' + to.id + '" fehlt Vorgaenger "' + conn.fromLaneId + '" in predecessors')
    }
  }

  const nodesWithIx = id => {
    const n = nodeById.get(id)
    return !!(n && n.intersectionId && ixById.has(n.intersectionId))
  }

  for (const lane of lanes) {
    const isInternal = !!lane.intersectionId
    const road = roadById.get(lane.roadId)
    if (isInternal) {
      if ((lane.predecessors || []).length === 0) {
        addError(VALIDATION_CODES.MISSING_PREDECESSOR, 'lane', lane.id, 'Interne Spur "' + lane.id + '" hat keinen Vorgaenger')
      }
      if ((lane.successors || []).length === 0) {
        addError(VALIDATION_CODES.MISSING_SUCCESSOR, 'lane', lane.id, 'Interne Spur "' + lane.id + '" hat keinen Nachfolger')
      }
      continue
    }
    if (!road) continue
    const startNode = laneStartNodeId(lane, road)
    const endNode = laneEndNodeId(lane, road)
    const startsAtIx = nodesWithIx(startNode)
    const endsAtIx = nodesWithIx(endNode)
    const preds = lane.predecessors || []
    const succs = lane.successors || []

    if (endsAtIx && succs.length === 0) {
      addError(VALIDATION_CODES.MISSING_SUCCESSOR, 'lane', lane.id, 'Einfahrende Spur "' + lane.id + '" endet an einer Kreuzung, hat aber keinen Nachfolger')
    }
    if (startsAtIx && preds.length === 0) {
      const hasConnectedLaneChange = (laneChangeToByLane.get(lane.id) || []).some(fromId =>
        laneById.has(fromId) && (laneById.get(fromId).predecessors || []).length > 0)
      if (!hasConnectedLaneChange) {
        addError(VALIDATION_CODES.MISSING_PREDECESSOR, 'lane', lane.id, 'Ausfahrende Spur "' + lane.id + '" beginnt an einer Kreuzung, hat aber keinen Vorgaenger')
      }
    }
  }

  // -------------------------------------------------------------------------
  // 6) Widerspruechliche Abbiegebewegungen
  // -------------------------------------------------------------------------
  for (const lane of lanes) {
    const out = outgoingByLane.get(lane.id) || []
    const longOut = out.filter(c => c.kind === 'successor' || c.kind === 'layerTransition')
    const maneuvers = Array.isArray(lane.maneuvers) ? lane.maneuvers : []
    const road = roadById.get(lane.roadId)
    const isInternal = !!lane.intersectionId
    const endsAtIx = !isInternal && road ? nodesWithIx(laneEndNodeId(lane, road)) : false
    for (const conn of longOut) {
      if (conn.kind === 'layerTransition') {
        if (!maneuvers.includes('layerTransition')) {
          addError(VALIDATION_CODES.CONTRADICTORY_MANEUVER, 'connection', conn.id,
            'Ebenenverbindung "' + conn.id + '" geht von Spur "' + lane.id + '" aus, die kein "layerTransition" erlaubt')
        }
        continue
      }
      if (!conn.maneuver) {
        addError(VALIDATION_CODES.CONTRADICTORY_MANEUVER, 'connection', conn.id, 'Verbindung "' + conn.id + '" hat kein Abbiegemanoever')
        continue
      }
      if (TURN_MANEUVERS.includes(conn.maneuver) && !maneuvers.includes(conn.maneuver)) {
        addError(VALIDATION_CODES.CONTRADICTORY_MANEUVER, 'connection', conn.id,
          'Verbindung "' + conn.id + '" nutzt Manoever "' + conn.maneuver + '", das Spur "' + lane.id + '" nicht erlaubt')
      }
    }
    const mustRealize = isInternal || endsAtIx || longOut.length > 0
    if (mustRealize) {
      const realized = new Set(longOut.filter(c => c.kind === 'successor').map(c => c.maneuver))
      // Ein Ebenenwechsel setzt die bisherige Geradeausfahrt fort (z. B. Rampe).
      if (longOut.some(c => c.kind === 'layerTransition')) realized.add('straight')
      for (const m of maneuvers) {
        if (TURN_MANEUVERS.includes(m) && !realized.has(m)) {
          addError(VALIDATION_CODES.CONTRADICTORY_MANEUVER, 'lane', lane.id,
            'Spur "' + lane.id + '" erlaubt "' + m + '", aber es gibt keine passende Verbindung')
        }
      }
      if (maneuvers.includes('layerTransition') && !longOut.some(c => c.kind === 'layerTransition')) {
        addError(VALIDATION_CODES.CONTRADICTORY_MANEUVER, 'lane', lane.id, 'Spur "' + lane.id + '" erlaubt Ebenenwechsel, hat aber keine Ebenenverbindung')
      }
    }
  }

  // -------------------------------------------------------------------------
  // 7) Kreuzungsdaten: Zufahrten und Spurenlisten
  // -------------------------------------------------------------------------
  for (const ix of intersections) {
    const node = nodeById.get(ix.nodeId)
    for (const approach of ix.approaches || []) {
      const road = roadById.get(approach.roadId)
      if (!road) {
        addError(VALIDATION_CODES.INTERSECTION_CONFIGURATION, 'intersection', ix.id, 'Kreuzung "' + ix.id + '" hat Zufahrt zu fehlender Strasse "' + approach.roadId + '"')
        continue
      }
      const atStart = road.startNodeId === ix.nodeId
      const atEnd = road.endNodeId === ix.nodeId
      if (!atStart && !atEnd) {
        addError(VALIDATION_CODES.INTERSECTION_CONFIGURATION, 'intersection', ix.id, 'Zufahrt "' + approach.roadId + '" ist nicht mit Knoten "' + ix.nodeId + '" verbunden')
        continue
      }
      if ((approach.end === 'start') !== atStart || (approach.end === 'end') !== atEnd) {
        addError(VALIDATION_CODES.INTERSECTION_CONFIGURATION, 'intersection', ix.id, 'Zufahrt "' + approach.roadId + '" hat falsches Strassenende "' + approach.end + '"')
      }
      if (node && road.layer !== node.layer) {
        addError(VALIDATION_CODES.INVALID_LAYER, 'intersection', ix.id, 'Zufahrt "' + approach.roadId + '" liegt auf Ebene ' + road.layer + ', Kreuzung auf Ebene ' + node.layer)
      }
      const incoming = road.laneIds ? road.laneIds.map(id => laneById.get(id)).filter(l => l && (atStart ? l.travel === 'reverse' : l.travel === 'forward')) : []
      const outgoing = road.laneIds ? road.laneIds.map(id => laneById.get(id)).filter(l => l && (atStart ? l.travel === 'forward' : l.travel === 'reverse')) : []
      const declaredIn = approach.incomingLaneIds || []
      const declaredOut = approach.outgoingLaneIds || []
      for (const id of declaredIn) {
        if (!laneById.has(id)) addError(VALIDATION_CODES.INTERSECTION_CONFIGURATION, 'intersection', ix.id, 'Zufahrt "' + approach.roadId + '" nennt fehlende eingehende Spur "' + id + '"')
        else if (!incoming.some(l => l.id === id)) addError(VALIDATION_CODES.INTERSECTION_CONFIGURATION, 'intersection', ix.id, 'Spur "' + id + '" faehrt nicht in die Kreuzung "' + ix.id + '" ein')
      }
      for (const id of declaredOut) {
        if (!laneById.has(id)) addError(VALIDATION_CODES.INTERSECTION_CONFIGURATION, 'intersection', ix.id, 'Zufahrt "' + approach.roadId + '" nennt fehlende ausgehende Spur "' + id + '"')
        else if (!outgoing.some(l => l.id === id)) addError(VALIDATION_CODES.INTERSECTION_CONFIGURATION, 'intersection', ix.id, 'Spur "' + id + '" faehrt nicht aus der Kreuzung "' + ix.id + '" heraus')
      }
      for (const lane of incoming) {
        if (!declaredIn.includes(lane.id)) addError(VALIDATION_CODES.INTERSECTION_CONFIGURATION, 'intersection', ix.id, 'Einfahrende Spur "' + lane.id + '" fehlt in den Zufahrtsdaten von "' + ix.id + '"')
      }
      for (const lane of outgoing) {
        if (!declaredOut.includes(lane.id)) addError(VALIDATION_CODES.INTERSECTION_CONFIGURATION, 'intersection', ix.id, 'Ausfahrende Spur "' + lane.id + '" fehlt in den Zufahrtsdaten von "' + ix.id + '"')
      }
      for (const [laneId, declared] of Object.entries(approach.maneuvers || {})) {
        const lane = laneById.get(laneId)
        if (!lane) {
          addError(VALIDATION_CODES.CONTRADICTORY_MANEUVER, 'intersection', ix.id, 'Kreuzung "' + ix.id + '" nennt fehlende Spur "' + laneId + '" in maneuvers')
          continue
        }
        const actual = lane.maneuvers.filter(m => TURN_MANEUVERS.includes(m)).sort()
        const expected = [...declared].filter(m => TURN_MANEUVERS.includes(m)).sort()
        if (actual.join(',') !== expected.join(',')) {
          addError(VALIDATION_CODES.CONTRADICTORY_MANEUVER, 'lane', laneId,
            'Spur "' + laneId + '": erlaubte Manoever [' + actual.join(', ') + '] widersprechen den Kreuzungsdaten [' + expected.join(', ') + ']')
        }
      }
    }
    // Jede eingehende Spur einer Kreuzung muss mindestens eine Abbiegemoglichkeit besitzen.
    for (const id of ix.approaches ? ix.approaches.flatMap(a => a.incomingLaneIds || []) : []) {
      const lane = laneById.get(id)
      if (!lane) continue
      const out = outgoingByLane.get(id) || []
      if (!out.some(c => c.kind === 'successor' && TURN_MANEUVERS.includes(c.maneuver))) {
        addError(VALIDATION_CODES.MISSING_SUCCESSOR, 'lane', id, 'Einfahrende Spur "' + id + '" an Kreuzung "' + ix.id + '" hat keine Abbiegeverbindung')
      }
    }
  }

  // -------------------------------------------------------------------------
  // 8) Erreichbarkeit: Spuren und Kreuzungen
  // -------------------------------------------------------------------------
  const forwardEdges = new Map()
  const reverseEdges = new Map()
  for (const lane of lanes) {
    forwardEdges.set(lane.id, new Set())
    reverseEdges.set(lane.id, new Set())
  }
  const addEdge = (a, b) => {
    if (!forwardEdges.has(a) || !forwardEdges.has(b)) return
    forwardEdges.get(a).add(b)
    reverseEdges.get(b).add(a)
  }
  for (const c of connections) {
    if (!laneById.has(c.fromLaneId) || !laneById.has(c.toLaneId)) continue
    if (c.kind === 'successor' || c.kind === 'layerTransition' || c.kind === 'laneChange') addEdge(c.fromLaneId, c.toLaneId)
  }
  // Startspuren: regulaere Spuren an einem freien Strassenanfang ohne Vorgaenger.
  const starts = []
  for (const lane of lanes) {
    if (lane.intersectionId) continue
    const road = roadById.get(lane.roadId)
    if (!road) continue
    const startNode = laneStartNodeId(lane, road)
    const startsAtIx = nodesWithIx(startNode)
    if (!startsAtIx && (lane.predecessors || []).length === 0) starts.push(lane.id)
  }
  const reachable = new Set()
  const queue = [...starts]
  for (let qi = 0; qi < queue.length; qi++) {
    const id = queue[qi]
    if (reachable.has(id)) continue
    reachable.add(id)
    for (const next of forwardEdges.get(id) || []) {
      if (!reachable.has(next)) queue.push(next)
    }
  }
  for (const lane of lanes) {
    if (!reachable.has(lane.id)) {
      addError(VALIDATION_CODES.UNREACHABLE_LANE, 'lane', lane.id, 'Spur "' + lane.id + '" ist von keinem freien Strassenanfang aus erreichbar')
    }
  }
  // Austausch: Spuren, von denen aus ein freies Strassenende erreichbar ist.
  const exitSeeds = []
  for (const lane of lanes) {
    if (lane.intersectionId) continue
    const road = roadById.get(lane.roadId)
    if (!road) continue
    const endNode = laneEndNodeId(lane, road)
    const endsAtIx = nodesWithIx(endNode)
    const hasLongSuccessor = longFromSet.has(lane.id)
    if (!endsAtIx && !hasLongSuccessor) exitSeeds.push(lane.id)
  }
  const canExit = new Set()
  const backQueue = [...exitSeeds]
  for (let qi = 0; qi < backQueue.length; qi++) {
    const id = backQueue[qi]
    if (canExit.has(id)) continue
    canExit.add(id)
    for (const prev of reverseEdges.get(id) || []) {
      if (!canExit.has(prev)) backQueue.push(prev)
    }
  }
  for (const ix of intersections) {
    const incomingIds = (ix.approaches || []).flatMap(a => a.incomingLaneIds || [])
    const outgoingIds = (ix.approaches || []).flatMap(a => a.outgoingLaneIds || [])
    const reachableFromStart = incomingIds.some(id => reachable.has(id))
    if (!reachableFromStart) {
      addError(VALIDATION_CODES.UNREACHABLE_INTERSECTION, 'intersection', ix.id, 'Kreuzung "' + ix.id + '" ist von keinem freien Strassenanfang aus erreichbar')
    }
    const canReachExit = outgoingIds.some(id => canExit.has(id))
    if (!canReachExit) {
      addError(VALIDATION_CODES.UNREACHABLE_INTERSECTION, 'intersection', ix.id, 'Kreuzung "' + ix.id + '" hat keinen Weg zu einem freien Strassenende')
    }
  }

  // WP2-2D: Optionale Topologiepruefung ist bewusst opt-in und veraendert das
  // Standardverhalten nicht. Bei Aktivierung werden kanonische Kreuzungen
  // gegen ihre tatsaechliche Arm-/Spurstruktur und ihr Template geprueft;
  // Befunde sind zusaetzliche Fehler mit eigenem Code und Diagnosedaten.
  // Externe Sondertypen bleiben von der kanonischen Gueltigkeitswertung
  // ausgenommen. Die Pruefung ist rein lesend.
  let topology = null
  if (options && options.topologyCheck === true) {
    const summary = {
      intersections: intersections.length,
      canonical: 0,
      external: 0,
      other: 0,
      checked: 0,
      valid: 0,
      invalid: 0,
      externalExempt: 0,
      incomplete: 0,
      byCode: {},
    }
    const topologyIssues = []
    const incompleteCodes = new Set([
      TOPOLOGY_CHECK_CODES.INCOMPLETE_DATA,
      TOPOLOGY_CHECK_CODES.CLASSIFICATION_UNAVAILABLE,
    ])
    for (const ix of intersections) {
      const check = checkBuiltIntersectionTopology(ix, roads)
      if (check.templateStatus === 'canonical') summary.canonical++
      else if (check.templateStatus === 'external') summary.external++
      else summary.other++
      if (check.checked) summary.checked++
      if (check.valid) summary.valid++
      else summary.invalid++
      if (check.exempt) summary.externalExempt++
      if (check.issues.some(issue => incompleteCodes.has(issue.code))) summary.incomplete++
      for (const issue of check.issues) {
        summary.byCode[issue.code] = (summary.byCode[issue.code] || 0) + 1
        const error = {
          code: issue.code,
          entityType: 'intersection',
          entityId: issue.entityId ?? null,
          message: issue.message,
          nodeId: issue.nodeId ?? null,
          intersectionId: issue.intersectionId ?? null,
          intersectionType: issue.type ?? null,
          templateStatus: issue.templateStatus ?? null,
          topologyClass: issue.topologyClass ?? null,
          eligible: issue.eligible ?? null,
          rejectionReason: issue.rejectionReason ?? null,
          armCount: issue.armCount ?? null,
          incomingLaneCount: issue.incomingLaneCount ?? null,
          outgoingLaneCount: issue.outgoingLaneCount ?? null,
          templateArms: issue.templateArms ? [...issue.templateArms] : null,
          compatibleCanonicalTemplates: issue.compatibleCanonicalTemplates
            ? [...issue.compatibleCanonicalTemplates]
            : [],
          details: issue.details ?? null,
        }
        topologyIssues.push(error)
        errors.push(error)
      }
    }
    summary.byCode = Object.fromEntries(Object.keys(summary.byCode).sort().map(code => [code, summary.byCode[code]]))
    topology = {
      version: TOPOLOGY_CHECK_VERSION,
      enabled: true,
      summary,
      issues: topologyIssues,
    }
  }

  // Phase 2C-1: Geometrische Diagnose ist bewusst opt-in. Sie erzeugt
  // zusaetzliche Warnungen/Hinweise/Diagnosefehler, aendert aber die
  // strukturelle Gueltigkeit (valid = errors.length === 0) nicht.
  let geometry = null
  if (options && (options.geometryDiagnostics === true || options.diagnostics === true)) {
    const result = analyzeNetworkGeometry(network)
    geometry = {
      version: result.version,
      thresholds: result.thresholds,
      summary: result.summary,
    }
    for (const issue of result.issues) {
      warnings.push({
        code: issue.code,
        entityType: issue.entityType,
        entityId: issue.entityId,
        message: issue.message,
        severity: issue.severity,
        laneId: issue.laneId,
        roadId: issue.roadId,
        nodeId: issue.nodeId,
        intersectionId: issue.intersectionId,
        position: issue.position,
        layer: issue.layer,
        details: issue.details,
      })
    }
  }

  // G1-A1: Optionale Breitenpruefung ueber das zentrale WidthModel. Sie laeuft
  // nur, wenn ein widthModel/widthMode uebergeben wurde oder das Netz bereits
  // Width-Specs traegt; Netze ohne Specs behalten ihr bisheriges Verhalten.
  let width = null
  const requestedWidthMode = options ? options.widthMode : undefined
  if (requestedWidthMode !== undefined && requestedWidthMode !== 'legacy' && requestedWidthMode !== 'strict') {
    throw new TypeError('validateNetwork: ungueltiger widthMode "' + requestedWidthMode + '"')
  }
  const widthSpecsPresent = roads.some(road => road && road.crossSectionSpec !== undefined) ||
    rawLanes.some(lane => lane && lane.surfaceSpec !== undefined) ||
    intersections.some(ix => ix && ix.surfaceSpec !== undefined)
  const hasWidthModelOption = !!(options && options.widthModel !== undefined)
  const widthRequested = hasWidthModelOption || requestedWidthMode !== undefined || widthSpecsPresent
  if (widthRequested) {
    const widthMode = requestedWidthMode ?? (hasWidthModelOption && options.widthModel && options.widthModel.mode
      ? options.widthModel.mode
      : 'strict')
    const pushWidthIssues = issueList => {
      for (const issue of issueList) {
        errors.push({
          code: issue.code,
          entityType: issue.entityType,
          entityId: issue.entityId ?? null,
          message: issue.message,
          fields: issue.fields ?? {},
        })
      }
    }
    const widthModelMode = hasWidthModelOption && options.widthModel && typeof options.widthModel.mode === 'string'
      ? options.widthModel.mode
      : null
    if (hasWidthModelOption && requestedWidthMode !== undefined && widthModelMode !== requestedWidthMode) {
      errors.push({
        code: WIDTH_CODES.WIDTH_INPUT_INVALID,
        entityType: 'network',
        entityId: null,
        message: 'widthMode und widthModel.mode widersprechen sich',
        fields: { requestedWidthMode, widthModelMode },
      })
      width = { checked: true, mode: requestedWidthMode, valid: false, issueCount: 1, diagnostics: 1 }
    } else try {
      const widthModel = hasWidthModelOption
        ? options.widthModel
        : createWidthModel(network, { mode: widthMode })
      const widthResult = validateWidthModel(widthModel)
      if (!widthResult.valid) {
        const blocking = widthResult.issues.filter(issue =>
          issue.code !== WIDTH_CODES.INTERNAL_SURFACE_UNRESOLVED && issue.code !== WIDTH_CODES.LEGACY_ASSUMPTION_USED)
        pushWidthIssues(blocking.length > 0 ? blocking : widthResult.issues)
      }
      width = {
        checked: true,
        mode: widthModel && typeof widthModel.mode === 'string' ? widthModel.mode : widthMode,
        valid: widthResult.valid,
        issueCount: widthResult.valid ? 0 : widthResult.issues.length,
        diagnostics: widthResult.issues.length,
      }
    } catch (err) {
      if (err instanceof WidthModelError) {
        pushWidthIssues(err.issues)
        width = { checked: true, mode: widthMode, valid: false, issueCount: err.issues.length, diagnostics: err.issues.length }
      } else if (err instanceof TypeError) {
        const issue = {
          code: WIDTH_CODES.WIDTH_INPUT_INVALID,
          entityType: 'network',
          entityId: null,
          message: err.message,
          fields: {},
        }
        errors.push(issue)
        width = { checked: true, mode: widthMode, valid: false, issueCount: 1, diagnostics: 1 }
      } else {
        throw err
      }
    }
  }

  const internalLaneCount = lanes.filter(l => !!l.intersectionId).length
  const stats = {
    nodes: nodes.length,
    roads: roads.length,
    lanes: lanes.length,
    roadLanes: lanes.length - internalLaneCount,
    internalLanes: internalLaneCount,
    connections: connections.length,
    intersections: intersections.length,
    errors: errors.length,
    warnings: warnings.length,
  }
  if (geometry) {
    stats.geometry = {
      total: geometry.summary.issues.total,
      info: geometry.summary.issues.info || 0,
      warning: geometry.summary.issues.warning || 0,
      error: geometry.summary.issues.error || 0,
    }
  }
  if (topology) {
    stats.topology = {
      checked: topology.summary.checked,
      valid: topology.summary.valid,
      invalid: topology.summary.invalid,
      externalExempt: topology.summary.externalExempt,
      incomplete: topology.summary.incomplete,
      errors: topology.summary.invalid,
    }
  }
  if (width) stats.width = { ...width }
  const result = { valid: errors.length === 0, errors, warnings, stats }
  if (geometry) result.geometry = geometry
  if (topology) result.topology = topology
  if (width) result.width = width
  return result
}

export function formatValidationReport(result) {
  if (!result) return 'Keine Validierung vorhanden.'
  if (result.valid) {
    let text = 'Netzwerk gueltig: ' + result.stats.nodes + ' Knoten, ' + result.stats.roads + ' Strassen, ' +
      result.stats.lanes + ' Spuren, ' + result.stats.connections + ' Verbindungen, ' +
      result.stats.intersections + ' Kreuzungen.'
    if (result.warnings.length > 0) {
      const g = result.stats.geometry
      text += '\nZusaetzliche Geometriehinweise (diagnostisch, Gueltigkeit unveraendert): ' +
        (g ? g.total + ' Befunde (' + g.error + ' Fehler, ' + g.warning + ' Warnungen, ' + g.info + ' Hinweise)' : result.warnings.length + ' Hinweise')
    }
    return text
  }
  const lines = ['Netzwerk ungueltig: ' + result.errors.length + ' Fehler, ' + result.warnings.length + ' Warnungen/Hinweise.']
  for (const e of result.errors) {
    lines.push('[' + e.code + '] ' + e.entityType + (e.entityId ? ' "' + e.entityId + '"' : '') + ': ' + e.message)
  }
  for (const w of result.warnings) {
    const label = w.severity === 'info' ? 'HINWEIS' : w.severity === 'error' ? 'DIAGNOSE-FEHLER' : 'WARNUNG'
    lines.push(label + ' [' + w.code + '] ' + w.entityType + (w.entityId ? ' "' + w.entityId + '"' : '') + ': ' + w.message)
  }
  return lines.join('\n')
}
