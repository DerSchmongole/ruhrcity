// IntersectionManager: erzeugt aus einem Knoten, seinen angeschlossenen
// Strassen und einem Template automatisch Zufahrten, interne Abbiegespuren,
// Kreisverkehrsspuren und die zugehoerigen Verbindungen.
//
// Es gibt keine Sonderfaelle fuer einzelne Kreuzungen: alle Entscheidungen
// haengen von Geometrie, Spuranzahl und Template-Regeln ab.
import { Intersection } from './intersection.js'
import { SCHEMA_VERSIONS } from './design-specs.js'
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
import { checkBuiltIntersectionTopology } from './intersection-topology-checks.js'
import { createWidthModel } from './width-model.js'

const TWO_PI = Math.PI * 2
const SPECIAL_LANE_TYPES = new Set([LANE_TYPES.RAMP, LANE_TYPES.PARKING, LANE_TYPES.ENTRY, LANE_TYPES.EXIT])

// G1-A2a: Aussenhalbbreite einer Spur aus dem zentralen width-v1-Modell.
// Liefert nur fuer spec-behaftete Strassen mit passendem Slot einen Wert;
// sonst null (fail-closed, keine zweite Breitenformel ausserhalb des Modells).
// Die Aufrufer pruefen roadHasCrossSectionSpec vorab; Legacy-Netze ohne Specs
// erhalten daher keine Profile.
function roadHasCrossSectionSpec(road) {
  return !!(road && road.crossSectionSpec && typeof road.crossSectionSpec === 'object' &&
    Array.isArray(road.crossSectionSpec.laneSlots))
}

function outerLaneHalfWidthM(net, lane) {
  if (!lane) return null
  const road = net.getRoad(lane.roadId)
  if (!roadHasCrossSectionSpec(road)) return null
  const travel = road.oneWay ? 'oneWay' : lane.travel
  const slot = road.crossSectionSpec.laneSlots.find(candidate =>
    candidate && candidate.travel === travel && candidate.index === lane.index)
  return slot && Number.isFinite(slot.widthM) && slot.widthM > 0 ? slot.widthM / 2 : null
}

function createEndpointSurfaceSpec(startHalfWidthM, endHalfWidthM, lengthM) {
  return {
    version: SCHEMA_VERSIONS.width,
    interpolation: 'linear',
    profile: [
      { s: 0, leftHalfWidthM: startHalfWidthM, rightHalfWidthM: startHalfWidthM },
      { s: lengthM, leftHalfWidthM: endHalfWidthM, rightHalfWidthM: endHalfWidthM },
    ],
    source: 'endpoint-derived',
  }
}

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

// Bewertet die Geometrie einer moeglichen Abbiegespur (gleiche Konstruktion
// wie filletCurvePoints): Radius und Laenge des Kreisbogen-Fillets.
function turnCurveQuality(start, startDir, end, endDir) {
  const d0 = normalize2(startDir.x, startDir.z) || { x: 1, z: 0 }
  const d1 = normalize2(endDir.x, endDir.z) || d0
  const ex = end.x - start.x
  const ez = end.z - start.z
  const dist = Math.hypot(ex, ez)
  const dot = Math.max(-1, Math.min(1, d0.x * d1.x + d0.z * d1.z))
  const turn = Math.acos(dot)
  const cross = d0.x * d1.z - d0.z * d1.x
  if (dist < 0.05 || turn < 0.04 || Math.abs(cross) < 1e-4) {
    return { radius: Infinity, length: dist, feasible: dist >= 2.05 }
  }
  const l0 = (ex * d1.z - ez * d1.x) / cross
  const l1 = -(ex * d0.z - ez * d0.x) / cross
  if (!(l0 > 0.1 && l1 > 0.1)) {
    return { radius: 0, length: dist, feasible: false }
  }
  const t = Math.min(l0, l1)
  const radius = t / Math.tan(turn / 2)
  const length = radius * turn + (Math.max(l0, l1) - t)
  return { radius, length, feasible: radius >= 1.25 && length >= 2.05 }
}

// Phase 2C-2: Abbiegespur als Kreisbogen-Fillet plus gerader Vor-/Nachlauf.
// Die beiden Spurtangenten schneiden sich im Kurveneckpunkt; der Fillet nutzt
// den kuerzeren der beiden Schenkel als Tangentenlaenge. Das ergibt eine
// gleichmaessige Kruemmung mit dem groesstmoeglichen Radius innerhalb der
// vorhandenen Spurlage. Bei asymmetrischen Spurlagen entstehen keine Schlaufen
// oder lokalen Kinks mehr (frueher: gleiche Bezier-Kontrolllaenge fuer beide
// Enden).
function filletCurvePoints(start, startDir, end, endDir) {
  const d0 = normalize2(startDir.x, startDir.z) || { x: 1, z: 0 }
  const d1 = normalize2(endDir.x, endDir.z) || d0
  const ex = end.x - start.x
  const ez = end.z - start.z
  const dist = Math.hypot(ex, ez)
  const dot = Math.max(-1, Math.min(1, d0.x * d1.x + d0.z * d1.z))
  const turn = Math.acos(dot)
  const cross = d0.x * d1.z - d0.z * d1.x
  if (dist < 0.05 || turn < 0.04 || Math.abs(cross) < 1e-4) {
    // Gerade oder fast gerade Verbindung: wenige Punkte entlang der Strecke.
    const steps = dist < 0.05 ? 1 : Math.max(2, Math.ceil(dist / 2.5))
    const pts = []
    for (let i = 0; i <= steps; i++) {
      const t = i / steps
      pts.push({ x: start.x + ex * t, z: start.z + ez * t })
    }
    return pts
  }
  const l0 = (ex * d1.z - ez * d1.x) / cross
  const l1 = -(ex * d0.z - ez * d0.x) / cross
  if (!(l0 > 0.1 && l1 > 0.1)) {
    // Tangenten schneiden sich hinter einem Endpunkt: weicher Bezier-Fallback.
    const k = Math.max(0.5, dist * 0.42)
    const p0 = { x: start.x, z: start.z }
    const p1 = { x: start.x + d0.x * k, z: start.z + d0.z * k }
    const p3 = { x: end.x, z: end.z }
    const p2 = { x: end.x - d1.x * k, z: end.z - d1.z * k }
    const pts = []
    for (let i = 0; i <= 10; i++) {
      const t = i / 10
      const u = 1 - t
      const a = u * u * u, b = 3 * u * u * t, c = 3 * u * t * t, d = t * t * t
      pts.push({ x: a * p0.x + b * p1.x + c * p2.x + d * p3.x, z: a * p0.z + b * p1.z + c * p2.z + d * p3.z })
    }
    pts[0] = { ...p0 }
    pts[pts.length - 1] = { ...p3 }
    return pts
  }
  const t = Math.min(l0, l1)
  const R = Math.max(0.25, t / Math.tan(turn / 2))
  const cxCorner = start.x + d0.x * l0
  const czCorner = start.z + d0.z * l0
  const t0 = { x: cxCorner - d0.x * t, z: czCorner - d0.z * t }
  const t1 = { x: cxCorner + d1.x * t, z: czCorner + d1.z * t }
  const sign = cross > 0 ? 1 : -1
  // Normale zur Startrichtung in Drehrichtung (Zentrum des Filletkreises).
  const nx = -d0.z * sign
  const nz = d0.x * sign
  const centerX = t0.x + nx * R
  const centerZ = t0.z + nz * R
  let a0 = Math.atan2(t0.z - centerZ, t0.x - centerX)
  let a1 = Math.atan2(t1.z - centerZ, t1.x - centerX)
  let sweep = a1 - a0
  if (sign > 0) {
    while (sweep <= 0) sweep += TWO_PI
  } else {
    while (sweep >= 0) sweep -= TWO_PI
  }
  if (Math.abs(sweep) > turn + 1e-3) sweep = sign * turn
  const arcLen = Math.abs(sweep) * R
  const steps = Math.max(4, Math.min(28, Math.ceil(arcLen / 0.45)))
  const pts = []
  const pushPoint = (p) => {
    const last = pts[pts.length - 1]
    if (!last || Math.hypot(p.x - last.x, p.z - last.z) > 1e-4) pts.push({ x: p.x, z: p.z })
  }
  pushPoint(start)
  for (let i = 0; i <= steps; i++) {
    const a = a0 + sweep * (i / steps)
    pushPoint({ x: centerX + Math.cos(a) * R, z: centerZ + Math.sin(a) * R })
  }
  pushPoint(end)
  if (pts.length === 1) pushPoint(end)
  return pts
}

function byLaneIndex(a, b) {
  return a.index - b.index
}

export class IntersectionManager {
  constructor(network, options = {}) {
    this.network = network
    // WP2-2D: Opt-in-Topologiepruefung. Standard ist strikt deaktiviert.
    this.options = {
      topologyCheck: options && options.topologyCheck === true,
    }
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
    // WP2-2D: Zusaetzliche Pruefung nur bei explizitem Opt-in. Die Aufruf-
    // Option hat Vorrang vor der Manager-Konfiguration (true/false). Sie
    // benennt oder repariert nichts; bei einem Befund wird vor jeder
    // Netzaenderung abgebrochen. Ohne Opt-in bleibt die Reihenfolge und das
    // Verhalten von _validateArms unveraendert.
    const topologyCheck = options.topologyCheck === true
      ? true
      : options.topologyCheck === false
        ? false
        : this.options.topologyCheck === true
    if (topologyCheck) {
      const check = this._checkTopology(arms, type, { id: options.id ?? null, nodeId })
      if (!check.valid) {
        const issue = check.issues[0] || null
        const err = new Error('Topologiepruefung fehlgeschlagen fuer Kreuzung "' + type + '" an Knoten "' + nodeId + '": ' +
          (issue ? '[' + issue.code + '] ' + issue.message : 'unbekannter Topologiebefund'))
        err.code = issue ? issue.code : 'TOPOLOGY_CHECK_FAILED'
        err.issues = check.issues.map(item => ({ ...item }))
        err.topologyCheck = check
        throw err
      }
    }
    this._validateArms(arms, template, type)

    const id = options.id ?? this.network._nextId('ix')
    this.network._assertUniqueId(id, 'Intersection')
    const radius = options.radius ?? template.radius
    const stopOffset = options.stopOffset ?? template.stopOffset
    const intersectionOptions = { ...options }
    delete intersectionOptions.topologyCheck
    const ix = new Intersection({
      id,
      nodeId,
      x: node.x,
      z: node.z,
      layer: node.layer,
      type,
      radius,
      options: { ...intersectionOptions, stopOffset },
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

  _checkTopology(arms, type, context = {}) {
    const approaches = arms.map(arm => ({
      roadId: arm.roadId,
      end: arm.end,
      armDir: { x: arm.armDir.x, z: arm.armDir.z },
      angle: arm.angle,
      incomingLaneIds: arm.incoming.map(lane => lane.id),
      outgoingLaneIds: arm.outgoing.map(lane => lane.id),
      hierarchy: arm.road && typeof arm.road.hierarchy === 'string' ? arm.road.hierarchy : null,
    }))
    return checkBuiltIntersectionTopology({
      id: context.id ?? null,
      nodeId: context.nodeId ?? null,
      type,
      approaches,
    }, this.network.getAllRoads())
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
    let dist = distance2(start, end)
    if (dist < 0.05) {
      // Sehr kurze Arme: Spurenden koennen zusammenfallen; minimal versetzen,
      // damit eine gueltige interne Spur entsteht (Toleranz bleibt < 0.75 m).
      end.x += outgoingLane.direction.x * 0.6
      end.z += outgoingLane.direction.z * 0.6
      dist = distance2(start, end)
    }
    const polyline = filletCurvePoints(start, incomingLane.direction, end, outgoingLane.direction)
    const speedLimit = maneuver === MANEUVERS.STRAIGHT
      ? Math.min(incomingLane.speedLimit, outgoingLane.speedLimit)
      : Math.min(incomingLane.speedLimit, outgoingLane.speedLimit, 25)
    const turnLane = this.network._createLane({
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
    // A2a: Abbiegespuren erhalten ein Profil aus den anliegenden
    // Aussenhalbbreiten; nur wenn beide Strassen Spezifikationen tragen
    // (Legacy-Netze ohne Spezifikation bleiben unveraendert spec-frei).
    const incomingRoad = this.network.getRoad(incomingLane.roadId)
    const outgoingRoad = this.network.getRoad(outgoingLane.roadId)
    if (roadHasCrossSectionSpec(incomingRoad) && roadHasCrossSectionSpec(outgoingRoad)) {
      const startHalf = outerLaneHalfWidthM(this.network, incomingLane)
      const endHalf = outerLaneHalfWidthM(this.network, outgoingLane)
      if (startHalf !== null && endHalf !== null) {
        turnLane.surfaceSpec = createEndpointSurfaceSpec(startHalf, endHalf, turnLane.length)
      }
    }
    return turnLane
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
            const preferredIndex = chooseOutgoingLaneIndex(maneuver, pos, incoming.length, targetArm.outgoing.length)
            // Phase 2C-2: Bei mehreren Zielspuren diejenige mit fahrbarer
            // Kurvengeometrie waehlen; die ueblichen Spurwahl-Regeln bleiben
            // Praeferenz, nicht mehr blinder Zwang.
            let outIndex = preferredIndex
            let bestScore = Infinity
            for (let oi = 0; oi < targetArm.outgoing.length; oi++) {
              const cand = targetArm.outgoing[oi]
              const q = turnCurveQuality(inLane.end, inLane.direction, cand.start, cand.direction)
              const prefPenalty = Math.abs(oi - preferredIndex) * 0.5
              const score = q.feasible
                ? prefPenalty
                : 100 + prefPenalty * 0.1 + Math.max(0, 1.25 - q.radius) * 10 + Math.max(0, 2.05 - q.length) * 3
              if (score < bestScore - 1e-9) { bestScore = score; outIndex = oi }
            }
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
  // G1-A2b: Ringbreite kommt aus dem zentralen Modell. Legacy nutzt den
  // Adapter-Fallback (Option/Template/3,25), Strict die validierte
  // intersectionSurfaces-Aufloesung; Widersprueche werfen fail-closed.
  _resolveRingLaneWidth(ix, template, options) {
    const mode = this.network.widthMode || 'legacy'
    const ringLaneCount = Math.max(1, Math.trunc(options.ringLanes ?? 1))
    if (mode === 'strict') {
      const specWidths = ix.surfaceSpec && Array.isArray(ix.surfaceSpec.ringLaneWidthsM)
        ? ix.surfaceSpec.ringLaneWidthsM.slice()
        : Array.from({ length: ringLaneCount }, () =>
          options.ringLaneWidth ?? template.ringLaneWidth ?? 3.25)
      const probeIx = {
        id: ix.id,
        type: ix.type,
        options: { ...options, ringLanes: ringLaneCount },
        surfaceSpec: {
          version: (ix.surfaceSpec && ix.surfaceSpec.version) || (SCHEMA_VERSIONS.width),
          ringLaneWidthsM: specWidths,
        },
      }
      const probe = createWidthModel({ roads: [], lanes: [], intersections: [probeIx] }, { mode: 'strict' })
      const surface = probe.intersectionSurfaces.get(ix.id)
      if (!surface || !Number.isFinite(surface.ringLaneWidthM)) {
        throw new Error('Kreisverkehr "' + ix.id + '": Strict-Modell liefert keine gueltige Ringbreite')
      }
      return surface.ringLaneWidthM
    }
    const probe = createWidthModel({ roads: [], lanes: [], intersections: [ix] }, { mode: 'legacy' })
    const surface = probe.intersectionSurfaces.get(ix.id)
    if (!surface || !Number.isFinite(surface.ringLaneWidthM)) {
      throw new Error('Kreisverkehr "' + ix.id + '": Legacy-Adapter liefert keine gueltige Ringbreite')
    }
    return surface.ringLaneWidthM
  }

  _buildRoundabout(ix, arms, template, options) {
    const circulation = options.circulation === -1 ? -1 : 1
    const R = ix.radius
    const laneW = this._resolveRingLaneWidth(ix, template, options)
    const ringLaneCount = Math.max(1, Math.trunc(options.ringLanes ?? 1))
    const minRadius = R - (ringLaneCount - 1) * laneW
    if (minRadius < laneW) {
      throw new Error('Kreisverkehr "' + ix.id + '": Radius ' + R + ' ist fuer ' + ringLaneCount + ' Ringspuren zu klein')
    }
    const speedLimit = Math.min(template.speedLimit ?? 30, options.speedLimit ?? Infinity)
    const baseRoadId = arms[0].roadId
    const writeSpecs = arms.every(arm => roadHasCrossSectionSpec(this.network.getRoad(arm.roadId)))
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
    if (writeSpecs) {
      const ringLaneWidthsM = Array.from({ length: ringLaneCount }, () => laneW)
      ix.surfaceSpec = { version: SCHEMA_VERSIONS.width, ringLaneWidthsM }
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
        if (writeSpecs) {
          const startHalf = outerLaneHalfWidthM(this.network, inLane)
          if (startHalf !== null) {
            entryLane.surfaceSpec = createEndpointSurfaceSpec(startHalf, laneW / 2, entryLane.length)
          }
        }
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
        if (writeSpecs) {
          const endHalf = outerLaneHalfWidthM(this.network, outLane)
          if (endHalf !== null) {
            exitLane.surfaceSpec = createEndpointSurfaceSpec(laneW / 2, endHalf, exitLane.length)
          }
        }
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

  // Phase 2C-2: Stellt sicher, dass jede ausfahrende Spur einer
  // Standardkreuzung mindestens einen Vorgaenger besitzt. Fehlende Anschluesse
  // entstehen, wenn mehrere Manoever auf dieselbe Zielspur zeigen; die neue
  // interne Spur wird als regulaere, gekruemmte Abbiegespur mit passendem
  // Manoever erzeugt (kein 2-Punkt-Fallback).
  ensureOutgoingCoverage(ix) {
    if (!ix || ix.type === INTERSECTION_TYPES.ROUNDABOUT) return 0
    const net = this.network
    const approaches = Array.isArray(ix.approaches) ? ix.approaches : []
    let added = 0
    for (const target of approaches) {
      const outLanes = (target.outgoingLaneIds || [])
        .map(id => net.getLane(id))
        .filter(l => l && !l.intersectionId)
        .sort(byLaneIndex)
      for (const outLane of outLanes) {
        if (net.getIncomingConnections(outLane.id, 'successor').length > 0) continue
        const outDir = normalize2(outLane.direction?.x ?? 0, outLane.direction?.z ?? 0)
        if (!outDir) continue
        const outCount = Math.max(1, outLanes.length)
        let best = null
        for (const src of approaches) {
          if (src === target || src.roadId === target.roadId) continue
          const incoming = (src.incomingLaneIds || [])
            .map(id => net.getLane(id))
            .filter(l => l && !l.intersectionId)
            .sort(byLaneIndex)
          const inCount = Math.max(1, incoming.length)
          for (const inLane of incoming) {
            const allowed = (inLane.maneuvers || []).filter(m => m === 'left' || m === 'straight' || m === 'right')
            if (!allowed.length) continue
            const inDir = normalize2(inLane.direction?.x ?? 0, inLane.direction?.z ?? 0)
            if (!inDir) continue
            let expected = null
            try { expected = classifyTurn(inDir, outDir) } catch { expected = null }
            if (!expected || !allowed.includes(expected)) continue
            const wantOut = expected === 'right' ? outCount - 1 : expected === 'left' ? 0 : Math.floor((outCount - 1) / 2)
            const wantIn = expected === 'right' ? inCount - 1 : expected === 'left' ? 0 : Math.floor((inCount - 1) / 2)
            const q = turnCurveQuality(inLane.end, inLane.direction, outLane.start, outLane.direction)
            const feasPenalty = q.feasible
              ? 0
              : 40 + Math.max(0, 1.25 - Math.min(q.radius, 1.25)) * 15 + Math.max(0, 2.05 - q.length) * 4
            const score = feasPenalty + Math.abs(outLane.index - wantOut) * 3 + Math.abs(inLane.index - wantIn) * 2
            if (!best || score < best.score - 1e-9 || (Math.abs(score - best.score) <= 1e-9 && inLane.id < best.inLane.id)) {
              best = { inLane, src, maneuver: expected, score }
            }
          }
        }
        if (!best) continue
        const turnLane = this._createTurnLane(ix, best.inLane, outLane, best.maneuver)
        net.addConnection({
          fromLaneId: best.inLane.id,
          toLaneId: turnLane.id,
          kind: 'successor',
          maneuver: best.maneuver,
          intersectionId: ix.id,
        })
        net.addConnection({
          fromLaneId: turnLane.id,
          toLaneId: outLane.id,
          kind: 'successor',
          maneuver: best.maneuver,
          intersectionId: ix.id,
        })
        best.src.maneuverLanes = best.src.maneuverLanes || []
        best.src.maneuverLanes.push({
          incomingLaneId: best.inLane.id,
          maneuver: best.maneuver,
          turnLaneId: turnLane.id,
          outgoingLaneId: outLane.id,
        })
        added++
      }
    }
    return added
  }
}
