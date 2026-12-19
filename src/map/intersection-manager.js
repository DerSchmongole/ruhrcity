// IntersectionManager: erzeugt aus einem Knoten, seinen angeschlossenen
// Strassen und einem Template automatisch Zufahrten, interne Abbiegespuren,
// Kreisverkehrsspuren und die zugehoerigen Verbindungen.
//
// Es gibt keine Sonderfaelle fuer einzelne Kreuzungen: alle Entscheidungen
// haengen von Geometrie, Spuranzahl und Template-Regeln ab.
import { Intersection } from './intersection.js'
import {
  INTERSECTION_TYPES,
  LANE_TYPES,
  MANEUVERS,
  ROAD_TYPES,
  classifyTurn,
  distance2,
  dot2,
  normalize2,
} from './network-types.js'
import {
  chooseManeuvers,
  chooseOutgoingLaneIndex,
  getTemplate,
} from './intersection-templates.js'

const TWO_PI = Math.PI * 2
const SPECIAL_LANE_TYPES = new Set([LANE_TYPES.RAMP, LANE_TYPES.PARKING, LANE_TYPES.ENTRY, LANE_TYPES.EXIT])

function normAngle(a) {
  const r = a % TWO_PI
  return r < 0 ? r + TWO_PI : r
}

function pointOnCircle(cx, cz, radius, angle) {
  return { x: cx + Math.cos(angle) * radius, z: cz + Math.sin(angle) * radius }
}

// Tangente an den Kreis in Fahrtrichtung circulation (+1 = wachsender Winkel).
function tangentOnCircle(angle, circulation) {
  return { x: -Math.sin(angle) * circulation, z: Math.cos(angle) * circulation }
}

// Kubische Bezierkurve mit Start-/Endtangenten. Liefert eine Polylinie mit
// samt Anfang und Ende; fuer gerade Verbindungen entsteht eine fast gerade Spur.
function curvePoints(start, startDir, end, endDir, controlLength, samples = 8) {
  const d0 = normalize2(startDir.x, startDir.z) || { x: 1, z: 0 }
  const d1 = normalize2(endDir.x, endDir.z) || d0
  const k = Math.max(0.5, controlLength)
  const p0 = { x: start.x, z: start.z }
  const p1 = { x: start.x + d0.x * k, z: start.z + d0.z * k }
  const p3 = { x: end.x, z: end.z }
  const p2 = { x: end.x - d1.x * k, z: end.z - d1.z * k }
  const pts = []
  for (let i = 0; i <= samples; i++) {
    const t = i / samples
    const u = 1 - t
    const a = u * u * u
    const b = 3 * u * u * t
    const c = 3 * u * t * t
    const d = t * t * t
    pts.push({
      x: a * p0.x + b * p1.x + c * p2.x + d * p3.x,
      z: a * p0.z + b * p1.z + c * p2.z + d * p3.z,
    })
  }
  pts[0] = { ...p0 }
  pts[pts.length - 1] = { ...p3 }
  return pts
}

function byLaneIndex(a, b) {
  return a.index - b.index
}

export class IntersectionManager {
  constructor(network) {
    this.network = network
  }

  // Legt eine Kreuzung an. Die benoetigten Spuren und Verbindungen werden
  // automatisch aus Template, Armen und Spuren erzeugt.
  addIntersection(nodeId, type, options = {}) {
    const node = this.network.nodes.get(nodeId)
    if (!node) throw new Error('addIntersection: Knoten "' + nodeId + '" existiert nicht')
    const template = getTemplate(type)
    if (!template) throw new Error('addIntersection: unbekanntes Template "' + type + '"')
    if (node.intersectionId) throw new Error('addIntersection: Knoten "' + nodeId + '" hat bereits eine Kreuzung')

    const arms = this._collectArms(node)
    this._validateArms(arms, template, type)

    const id = options.id ?? this.network._nextId('ix')
    this.network._assertUniqueId(id, 'Intersection')
    const radius = options.radius ?? template.radius
    const stopOffset = options.stopOffset ?? template.stopOffset
    const ix = new Intersection({
      id,
      nodeId,
      x: node.x,
      z: node.z,
      layer: node.layer,
      type,
      radius,
      options: { ...options, stopOffset },
    })
    this.network.intersections.set(id, ix)
    node.intersectionId = id
    node.kind = 'junction'

    try {
      // Spuren der angeschlossenen Strassen an der Kreuzung zuschneiden.
      const seen = new Set()
      for (const arm of arms) {
        if (seen.has(arm.roadId)) continue
        seen.add(arm.roadId)
        this.network.laneManager.refreshRoadLaneGeometry(arm.road)
      }
      for (const arm of arms) {
        arm.incoming = this.network.laneManager.getIncomingLanes(arm.road, arm.end).sort(byLaneIndex)
        arm.outgoing = this.network.laneManager.getOutgoingLanes(arm.road, arm.end).sort(byLaneIndex)
      }
      if (type === INTERSECTION_TYPES.ROUNDABOUT) {
        this._buildRoundabout(ix, arms, template, ix.options)
      } else {
        this._buildStandard(ix, arms, template, ix.options)
      }
      return ix
    } catch (err) {
      this.removeIntersection(nodeId)
      throw err
    }
  }

  removeIntersection(nodeId) {
    const node = this.network.nodes.get(nodeId)
    if (!node || !node.intersectionId) return null
    const ix = this.network.intersections.get(node.intersectionId)
    if (!ix) {
      node.intersectionId = null
      return null
    }
    for (const connId of [...ix.connectionIds]) this.network.removeConnection(connId)
    const internalSet = new Set(ix.internalLaneIds)
    for (const conn of [...this.network.connections.values()]) {
      if (internalSet.has(conn.fromLaneId) || internalSet.has(conn.toLaneId)) this.network.removeConnection(conn.id)
    }
    for (const laneId of [...ix.internalLaneIds]) this.network.removeLane(laneId)
    this.network.intersections.delete(ix.id)
    node.intersectionId = null
    for (const road of this.network.getConnectedRoads(nodeId)) {
      this.network.laneManager.refreshRoadLaneGeometry(road)
    }
    return ix
  }

  _collectArms(node) {
    const roads = this.network.getConnectedRoads(node.id)
    const arms = []
    for (const road of roads) {
      const atStart = road.startNodeId === node.id
      const atEnd = road.endNodeId === node.id
      if (!atStart && !atEnd) continue
      if (atStart && atEnd) throw new Error('addIntersection: Strasse "' + road.id + '" ist an beiden Enden mit demselben Knoten verbunden')
      if (road.layer !== node.layer) {
        throw new Error('addIntersection: Strasse "' + road.id + '" liegt auf Ebene ' + road.layer + ', Knoten auf Ebene ' + node.layer)
      }
      const end = atStart ? 'start' : 'end'
      const other = atStart ? road.end : road.start
      const armDir = normalize2(other.x - node.x, other.z - node.z)
      if (!armDir) throw new Error('addIntersection: Arm "' + road.id + '" hat keine Richtung')
      const incoming = this.network.laneManager.getIncomingLanes(road, end)
      const outgoing = this.network.laneManager.getOutgoingLanes(road, end)
      arms.push({
        roadId: road.id,
        road,
        end,
        armDir,
        angle: normAngle(Math.atan2(armDir.z, armDir.x)),
        incoming,
        outgoing,
      })
    }
    arms.sort((a, b) => a.angle - b.angle)
    return arms
  }

  _validateArms(arms, template, type) {
    const [minArms, maxArms] = template.arms
    if (arms.length < minArms || arms.length > maxArms) {
      throw new Error('Kreuzung "' + type + '": ' + arms.length + ' Arme gefunden, erlaubt sind ' + minArms + '..' + maxArms)
    }
    let totalIn = 0
    let totalOut = 0
    for (const arm of arms) {
      if (arm.incoming.length > 0 && arm.incoming.length < template.minLanesIncoming) {
        throw new Error('Kreuzung "' + type + '": Arm "' + arm.roadId + '" hat nur ' + arm.incoming.length + ' einfahrende Spuren (mindestens ' + template.minLanesIncoming + ' noetig)')
      }
      if (arm.outgoing.length > 0 && arm.outgoing.length < template.minLanesOutgoing) {
        throw new Error('Kreuzung "' + type + '": Arm "' + arm.roadId + '" hat nur ' + arm.outgoing.length + ' ausfahrende Spuren (mindestens ' + template.minLanesOutgoing + ' noetig)')
      }
      totalIn += arm.incoming.length
      totalOut += arm.outgoing.length
    }
    if (totalIn === 0) throw new Error('Kreuzung "' + type + '": keine einfahrenden Spuren vorhanden')
    if (totalOut === 0) throw new Error('Kreuzung "' + type + '": keine ausfahrenden Spuren vorhanden')
  }

  _createApproach(ix, arm, extra = {}) {
    return ix.addApproach({
      roadId: arm.roadId,
      end: arm.end,
      armDir: { x: arm.armDir.x, z: arm.armDir.z },
      angle: arm.angle,
      incomingLaneIds: arm.incoming.map(l => l.id),
      outgoingLaneIds: arm.outgoing.map(l => l.id),
      maneuvers: {},
      maneuverLanes: [],
      ...extra,
    })
  }

  _setApproachManeuvers(lane, maneuvers) {
    lane.maneuvers.length = 0
    for (const m of maneuvers) lane.addManeuver(m)
    if (!SPECIAL_LANE_TYPES.has(lane.type)) {
      lane.type = maneuvers.length > 1 ? LANE_TYPES.COMBINED : maneuvers[0]
    }
  }

  _createTurnLane(ix, incomingLane, outgoingLane, maneuver) {
    const start = { ...incomingLane.end }
    const end = { ...outgoingLane.start }
    const dist = distance2(start, end)
    const control = Math.max(1.0, Math.min(ix.radius * 0.85, dist * 0.42))
    const polyline = curvePoints(start, incomingLane.direction, end, outgoingLane.direction, control)
    const speedLimit = maneuver === MANEUVERS.STRAIGHT
      ? Math.min(incomingLane.speedLimit, outgoingLane.speedLimit)
      : Math.min(incomingLane.speedLimit, outgoingLane.speedLimit, 25)
    return this.network._createLane({
      id: this.network._nextId(ix.id + ':turn'),
      roadId: incomingLane.roadId,
      index: 0,
      travel: null,
      type: maneuver,
      speedLimit,
      maneuvers: [maneuver],
      layer: ix.layer,
      start,
      end,
      polyline,
      intersectionId: ix.id,
      fromLaneId: incomingLane.id,
      toLaneId: outgoingLane.id,
      maneuver,
    })
  }

  // Standard-Kreuzungen (T, 4-Wege, gross, Abbiegekreuzung, Rampe):
  // Pro eingehender Spur erzeugt die Template-Regel erlaubte Abbiegungen.
  // Fuer jede Abbiegung entsteht eine interne Spur zum passenden Ziel.
  _buildStandard(ix, arms, template) {
    for (const arm of arms) this._createApproach(ix, arm)

    for (let ai = 0; ai < arms.length; ai++) {
      const arm = arms[ai]
      const approach = ix.approaches[ai]
      if (!arm.incoming.length) continue
      const travelDir = { x: -arm.armDir.x, z: -arm.armDir.z }
      // Mehrere Arme koennen in dieselbe Abbiegeklasse fallen (z. B. eine
      // gekruemmte Durchgangsstrasse an einer T-Kreuzung). Dann werden alle
      // diese Arme angebunden, damit keine ausfahrende Spur ohne Vorgaenger bleibt.
      const options = new Map()
      for (const other of arms) {
        if (other === arm || !other.outgoing.length) continue
        // Gleiche Auswaertsrichtung = Wende zurueck auf die eigene Strasse; ausgeschlossen.
        if (dot2(other.armDir, arm.armDir) > 0.7) continue
        const turn = classifyTurn(travelDir, other.armDir)
        const list = options.get(turn)
        if (list) list.push(other)
        else options.set(turn, [other])
      }
      const available = [...options.keys()]
      if (!available.length) {
        throw new Error('Kreuzung "' + ix.id + '": keine zulaessige Ausfahrt fuer Arm "' + arm.roadId + '"')
      }
      const incoming = arm.incoming
      for (let pos = 0; pos < incoming.length; pos++) {
        const inLane = incoming[pos]
        const maneuvers = chooseManeuvers(pos, incoming.length, available, template.policy)
        this._setApproachManeuvers(inLane, maneuvers)
        approach.maneuvers[inLane.id] = [...maneuvers]
        for (const maneuver of maneuvers) {
          for (const targetArm of options.get(maneuver) || []) {
            const outIndex = chooseOutgoingLaneIndex(maneuver, pos, incoming.length, targetArm.outgoing.length)
            const outLane = targetArm.outgoing[outIndex]
            const turnLane = this._createTurnLane(ix, inLane, outLane, maneuver)
            this.network.addConnection({
              fromLaneId: inLane.id,
              toLaneId: turnLane.id,
              kind: 'successor',
              maneuver,
              intersectionId: ix.id,
            })
            this.network.addConnection({
              fromLaneId: turnLane.id,
              toLaneId: outLane.id,
              kind: 'successor',
              maneuver,
              intersectionId: ix.id,
            })
            approach.maneuverLanes.push({
              incomingLaneId: inLane.id,
              maneuver,
              turnLaneId: turnLane.id,
              outgoingLaneId: outLane.id,
            })
          }
        }
      }
    }
  }

  // Kreisverkehr:
  // - Ringsegmente zwischen Ein- und Ausfahrtportalen (Einbahn im Ring)
  // - Einfahrtspuren von jeder einfahrenden Strasse auf den Ring
  // - Ausfahrtspuren vom Ring auf jede ausfahrende Strasse
  // - optionale Ring-Spurwechsel bei ringLanes > 1
  _buildRoundabout(ix, arms, template, options) {
    const circulation = options.circulation === -1 ? -1 : 1
    const R = ix.radius
    const laneW = options.ringLaneWidth ?? template.ringLaneWidth ?? 3.25
    const ringLaneCount = Math.max(1, Math.trunc(options.ringLanes ?? 1))
    const minRadius = R - (ringLaneCount - 1) * laneW
    if (minRadius < laneW) {
      throw new Error('Kreisverkehr "' + ix.id + '": Radius ' + R + ' ist fuer ' + ringLaneCount + ' Ringspuren zu klein')
    }
    const speedLimit = Math.min(template.speedLimit ?? 30, options.speedLimit ?? Infinity)
    const baseRoadId = arms[0].roadId
    for (const arm of arms) this._createApproach(ix, arm, { ringEntries: [], ringExits: [] })

    const portals = []
    for (let ai = 0; ai < arms.length; ai++) {
      const arm = arms[ai]
      const delta = Math.min(0.65, Math.max(template.portalAngle ?? 0.2, (arm.road.width / 2 + 1.0) / R))
      const entryAngle = normAngle(arm.angle + circulation * delta)
      const exitAngle = normAngle(arm.angle - circulation * delta)
      portals.push({ angle: entryAngle, armIndex: ai, kind: 'entry' })
      portals.push({ angle: exitAngle, armIndex: ai, kind: 'exit' })
    }
    const sortKey = p => circulation === 1 ? normAngle(p.angle) : normAngle(-p.angle)
    portals.sort((a, b) => sortKey(a) - sortKey(b))
    const portalCount = portals.length
    const sweeps = []
    for (let i = 0; i < portalCount; i++) {
      const a = portals[i].angle
      const b = portals[(i + 1) % portalCount].angle
      const sweep = circulation === 1 ? normAngle(b - a) : normAngle(a - b)
      if (sweep < 0.03) {
        throw new Error('Kreisverkehr "' + ix.id + '": Arme liegen zu nah beieinander (Portalwinkel zu klein)')
      }
      sweeps.push(sweep)
    }

    const ringLanes = Array.from({ length: ringLaneCount }, () => new Array(portalCount).fill(null))
    for (let r = 0; r < ringLaneCount; r++) {
      const radius = R - r * laneW
      for (let i = 0; i < portalCount; i++) {
        const startAngle = portals[i].angle
        const sweep = sweeps[i]
        const steps = Math.max(3, Math.ceil((sweep * radius) / 1.5))
        const pts = []
        for (let s = 0; s <= steps; s++) {
          pts.push(pointOnCircle(ix.x, ix.z, radius, startAngle + circulation * sweep * (s / steps)))
        }
        const lane = this.network._createLane({
          id: this.network._nextId(ix.id + ':ring'),
          roadId: baseRoadId,
          index: i,
          travel: null,
          type: LANE_TYPES.STRAIGHT,
          speedLimit,
          maneuvers: [MANEUVERS.STRAIGHT],
          layer: ix.layer,
          start: pts[0],
          end: pts[pts.length - 1],
          polyline: pts,
          intersectionId: ix.id,
        })
        ringLanes[r][i] = lane
      }
    }

    // Ringsequenzen in Fahrtrichtung.
    for (let r = 0; r < ringLaneCount; r++) {
      for (let i = 0; i < portalCount; i++) {
        this.network.addConnection({
          fromLaneId: ringLanes[r][i].id,
          toLaneId: ringLanes[r][(i + 1) % portalCount].id,
          kind: 'successor',
          maneuver: MANEUVERS.STRAIGHT,
          intersectionId: ix.id,
        })
      }
    }
    // Spurwechsel zwischen benachbarten Ringspuren.
    for (let r = 0; r < ringLaneCount - 1; r++) {
      for (let i = 0; i < portalCount; i++) {
        this.network.addConnection({
          fromLaneId: ringLanes[r][i].id,
          toLaneId: ringLanes[r + 1][i].id,
          kind: 'laneChange',
          maneuver: MANEUVERS.LANE_CHANGE,
          intersectionId: ix.id,
        })
        this.network.addConnection({
          fromLaneId: ringLanes[r + 1][i].id,
          toLaneId: ringLanes[r][i].id,
          kind: 'laneChange',
          maneuver: MANEUVERS.LANE_CHANGE,
          intersectionId: ix.id,
        })
      }
    }

    const portalIndex = (armIndex, kind) => portals.findIndex(p => p.armIndex === armIndex && p.kind === kind)

    // Einfahrten: jede einfahrende Spur erhaelt eine Einfahrtsspur auf den Ring.
    for (let ai = 0; ai < arms.length; ai++) {
      const arm = arms[ai]
      if (!arm.incoming.length) continue
      const pIdx = portalIndex(ai, 'entry')
      const entryPortal = portals[pIdx]
      const ringLane = ringLanes[0][pIdx]
      const approach = ix.approaches[ai]
      const ringDir = tangentOnCircle(entryPortal.angle, circulation)
      for (let pos = 0; pos < arm.incoming.length; pos++) {
        const inLane = arm.incoming[pos]
        this._setApproachManeuvers(inLane, [MANEUVERS.RIGHT])
        approach.maneuvers[inLane.id] = [MANEUVERS.RIGHT]
        const start = { ...inLane.end }
        const end = { ...ringLane.start }
        const dist = distance2(start, end)
        const control = Math.max(1.0, Math.min(ix.radius * 0.8, dist * 0.42))
        const polyline = curvePoints(start, inLane.direction, end, ringDir, control)
        const entryLane = this.network._createLane({
          id: this.network._nextId(ix.id + ':entry'),
          roadId: inLane.roadId,
          index: pos,
          travel: null,
          type: LANE_TYPES.ENTRY,
          speedLimit: Math.min(inLane.speedLimit, speedLimit),
          maneuvers: [MANEUVERS.STRAIGHT],
          layer: ix.layer,
          start,
          end,
          polyline,
          intersectionId: ix.id,
          fromLaneId: inLane.id,
          toLaneId: ringLane.id,
          maneuver: MANEUVERS.STRAIGHT,
        })
        this.network.addConnection({
          fromLaneId: inLane.id,
          toLaneId: entryLane.id,
          kind: 'successor',
          maneuver: MANEUVERS.RIGHT,
          intersectionId: ix.id,
        })
        this.network.addConnection({
          fromLaneId: entryLane.id,
          toLaneId: ringLane.id,
          kind: 'successor',
          maneuver: MANEUVERS.STRAIGHT,
          intersectionId: ix.id,
        })
        approach.ringEntries.push(entryLane.id)
        approach.maneuverLanes.push({
          incomingLaneId: inLane.id,
          maneuver: MANEUVERS.RIGHT,
          turnLaneId: entryLane.id,
          outgoingLaneId: null,
          ringLaneId: ringLane.id,
        })
      }
    }

    // Ausfahrten: Ringsegmente enden am Ausfahrtportal und fuehren auf die
    // ausfahrenden Spuren. Jede ausfahrende Spur erhaelt eine Ausfahrtsspur.
    for (let ai = 0; ai < arms.length; ai++) {
      const arm = arms[ai]
      if (!arm.outgoing.length) continue
      const qIdx = portalIndex(ai, 'exit')
      const exitPortal = portals[qIdx]
      const gap = (qIdx - 1 + portalCount) % portalCount
      const approach = ix.approaches[ai]
      const ringDir = tangentOnCircle(exitPortal.angle, circulation)
      const outCount = arm.outgoing.length
      const assignments = []
      const seen = new Set()
      const addAssignment = (r, outIdx) => {
        const key = r + ':' + outIdx
        if (seen.has(key)) return
        seen.add(key)
        assignments.push({ r, outIdx })
      }
      if (ringLaneCount === 1) {
        for (let outIdx = 0; outIdx < outCount; outIdx++) addAssignment(0, outIdx)
      } else {
        const covered = new Set()
        for (let r = 0; r < ringLaneCount; r++) {
          const outIdx = Math.round(((ringLaneCount - 1 - r) * (outCount - 1)) / (ringLaneCount - 1))
          addAssignment(r, outIdx)
          covered.add(outIdx)
        }
        for (let outIdx = 0; outIdx < outCount; outIdx++) {
          if (!covered.has(outIdx)) addAssignment(0, outIdx)
        }
      }
      for (const { r, outIdx } of assignments) {
        const ringLane = ringLanes[r][gap]
        const outLane = arm.outgoing[outIdx]
        const start = { ...ringLane.end }
        const end = { ...outLane.start }
        const dist = distance2(start, end)
        const control = Math.max(1.0, Math.min(ix.radius * 0.8, dist * 0.42))
        const polyline = curvePoints(start, ringDir, end, outLane.direction, control)
        const exitLane = this.network._createLane({
          id: this.network._nextId(ix.id + ':exit'),
          roadId: outLane.roadId,
          index: outIdx,
          travel: null,
          type: LANE_TYPES.EXIT,
          speedLimit: Math.min(speedLimit, outLane.speedLimit),
          maneuvers: [MANEUVERS.RIGHT],
          layer: ix.layer,
          start,
          end,
          polyline,
          intersectionId: ix.id,
          fromLaneId: ringLane.id,
          toLaneId: outLane.id,
          maneuver: MANEUVERS.RIGHT,
        })
        this.network.addConnection({
          fromLaneId: ringLane.id,
          toLaneId: exitLane.id,
          kind: 'successor',
          maneuver: MANEUVERS.STRAIGHT,
          intersectionId: ix.id,
        })
        this.network.addConnection({
          fromLaneId: exitLane.id,
          toLaneId: outLane.id,
          kind: 'successor',
          maneuver: MANEUVERS.RIGHT,
          intersectionId: ix.id,
        })
        approach.ringExits.push(exitLane.id)
        approach.maneuverLanes.push({
          incomingLaneId: null,
          maneuver: MANEUVERS.RIGHT,
          turnLaneId: exitLane.id,
          outgoingLaneId: outLane.id,
          ringLaneId: ringLane.id,
        })
      }
    }
  }
}
