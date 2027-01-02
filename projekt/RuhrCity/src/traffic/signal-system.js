// Datenbasiertes Ampel- und Kreuzungssteuerungssystem (Phase 5).
// Reine Logik ohne Three.js/DOM. Jede Kreuzung erhaelt einen eigenen
// IntersectionSignalController; alle Daten (Bewegungen, Konfliktmatrix,
// Ampelgruppen, Phasen, Uebergangs-/Raeumzeiten, Haltepositionen) werden aus
// dem Road-/Lane-Netz und dem Routinggraphen erzeugt. Es gibt keine
// kreuzungsspezifische Ampellogik.
//
// Phasenbildung:
//   - Bewegungen werden aus den internen Spuren (Einfahrt -> interne Spuren ->
//     Ausfahrt) erkannt: links, rechts, geradeaus, Sonderbewegung.
//   - Achsen entstehen durch Gruppieren der Zufahrtsrichtungen modulo pi.
//   - Je Achse: Geradeaus-/Rechtsphase (protected) und, sofern dedizierte
//     Linksabbiegespuren vorhanden sind, geschuetzte Linksabbiegerphase.
//   - Linksabbieger von Mischspuren (z. B. links+geradeaus) fahren in der
//     Geradeausphase mit protection='permissive' und muessen Gegenverkehr
//     durchlassen (Konfliktmatrix: yieldTo).
//   - Phasen werden auf Spurebene gebildet: Alle Bewegungen einer Zufahrtsspur
//     sind untrennbar (ein Ampelkopf je Spur) und haben stets dieselbe Farbe.
//     Zwei Spuren mit kollidierenden protected-Bewegungen kommen in getrennte
//     Phasen; protected-Bewegungen einer Phase kollidieren nie.
//   - Jede Phase: Gruen -> Gelb -> Raeumzeit (All-Rot). Alle Signalgruppen
//     einer Kreuzung werden aus derselben Phasenzeit berechnet (synchron).

import { SIGNAL_STATES, TrafficSignalProvider, normalizeSignalState } from './traffic-signals.js'
import { polylinesWithin } from './lane-geometry.js'
import { projectOnPolyline } from '../map/network-types.js'
import { createWidthModel, getLaneSurface, sampleLaneSurface } from '../map/width-model.js'

export const DEFAULT_SIGNAL_TIMING = Object.freeze({
  green: 9.0,       // s, Gruenzeit fuer Geradeaus-/Rechtsphasen
  leftGreen: 6.0,   // s, Gruenzeit fuer geschuetzte Linksabbiegerphasen
  yellow: 2.5,      // s, Gelbzeit
  clearance: 1.2,   // s, Raeumzeit (All-Rot) vor der naechsten Gruenphase
  offset: 0.0,      // s, optionale Verschiebung im Umlauf (Synchronisierung)
})

const MANEUVER_TYPES = new Set(['left', 'right', 'straight', 'uturn'])
const SAME_FLOW_COS = Math.cos((25 * Math.PI) / 180)
const AXIS_TOLERANCE_DEG = 30

function normalizeManeuver(value, fallback = 'straight') {
  if (typeof value === 'string') {
    const m = value.toLowerCase()
    if (MANEUVER_TYPES.has(m)) return m
    if (m === 'lanechange') return null
    if (m === 'entry' || m === 'exit' || m === 'merge') return 'special'
  }
  return MANEUVER_TYPES.has(fallback) ? fallback : 'special'
}

function axisAngleOf(direction) {
  const dx = direction && Number.isFinite(direction.x) ? direction.x : 1
  const dz = direction && Number.isFinite(direction.z) ? direction.z : 0
  let deg = (Math.atan2(dz, dx) * 180) / Math.PI
  deg %= 180
  if (deg < 0) deg += 180
  return deg
}

function axisDistanceDeg(a, b) {
  let d = Math.abs(a - b) % 180
  if (d > 90) d = 180 - d
  return d
}

function directionOfLane(lane) {
  if (lane && lane.direction && (Number.isFinite(lane.direction.x) || Number.isFinite(lane.direction.z))) {
    const dx = lane.direction.x || 0
    const dz = lane.direction.z || 0
    const len = Math.hypot(dx, dz)
    if (len > 1e-6) return { x: dx / len, z: dz / len }
  }
  if (lane && lane.start && lane.end) {
    const dx = lane.end.x - lane.start.x
    const dz = lane.end.z - lane.start.z
    const len = Math.hypot(dx, dz)
    if (len > 1e-6) return { x: dx / len, z: dz / len }
  }
  return { x: 1, z: 0 }
}

function sortIds(values) {
  return values.sort((a, b) => (a < b ? -1 : a > b ? 1 : 0))
}

export class IntersectionSignalController {
  constructor(system, intersection, data) {
    this.system = system
    this.intersectionId = intersection.id
    this.intersectionType = intersection.type || 'unknown'
    this.layer = intersection.layer ?? data.layer ?? 0
    this.roads = data.roads || []
    this.lanes = data.lanes || []
    this.stopPositions = data.stopPositions || {}
    this.movements = data.movements || []
    this.movementById = new Map(this.movements.map(m => [m.id, m]))
    this.laneMovements = data.laneMovements || new Map()
    this.signalGroups = data.signalGroups || []
    this.conflictMatrix = data.conflictMatrix || new Map()
    this.phases = data.phases || []
    this.timing = data.timing || { ...DEFAULT_SIGNAL_TIMING }
    this.protectedConflictViolations = data.protectedConflictViolations || 0
    this.laneStateViolations = data.laneStateViolations || 0
    this.cycleLength = 0
    this.cycleOffset = this.timing.offset || 0
    this.greenDurations = []
    this.stats = {
      waitingEvents: 0,
      passedEvents: 0,
      waitingByLane: new Map(),
    }
    this._preparePhaseTimeline()
  }

  _preparePhaseTimeline() {
    const greenBase = Math.max(0.1, Number(this.timing.green) || DEFAULT_SIGNAL_TIMING.green)
    const leftGreen = Math.max(0.1, Number(this.timing.leftGreen) || greenBase)
    const yellow = Math.max(0, Number(this.timing.yellow) || 0)
    const clearance = Math.max(0, Number(this.timing.clearance) || 0)
    this.phaseYellow = yellow
    this.phaseClearance = clearance
    this.greenDurations = []
    let total = 0
    for (let i = 0; i < this.phases.length; i++) {
      const phase = this.phases[i]
      const green = phase.greenDuration ?? (phase.kind === 'left' ? leftGreen : greenBase)
      phase.greenDuration = green
      phase.id = phase.id ?? ('phase-' + i)
      phase.protectedSet = new Set(phase.protectedMovements)
      phase.permissiveSet = new Set(phase.permissiveMovements)
      phase.greenLaneSet = new Set(phase.greenLanes)
      this.greenDurations.push(green)
      total += green + yellow + clearance
    }
    this.cycleLength = total
  }

  // Wertet den Umlauf an der absoluten Zeit t aus (deterministisch, rein).
  evaluate(time) {
    const phaseCount = this.phases.length
    if (!phaseCount || this.cycleLength <= 0) {
      return {
        phaseIndex: -1,
        phase: null,
        interval: 'clearance',
        remaining: 0,
        elapsed: 0,
        phaseElapsed: 0,
        cycleTime: 0,
      }
    }
    const t = Number.isFinite(time) ? time : 0
    let local = (t + this.cycleOffset) % this.cycleLength
    if (local < 0) local += this.cycleLength
    let cursor = local
    for (let i = 0; i < phaseCount; i++) {
      const green = this.greenDurations[i]
      const yellow = this.phaseYellow
      const clearance = this.phaseClearance
      if (cursor < green) {
        return {
          phaseIndex: i,
          phase: this.phases[i],
          interval: 'green',
          remaining: green - cursor,
          elapsed: green - cursor,
          phaseElapsed: cursor,
          cycleTime: local,
        }
      }
      cursor -= green
      if (cursor < yellow) {
        return {
          phaseIndex: i,
          phase: this.phases[i],
          interval: 'yellow',
          remaining: yellow - cursor,
          elapsed: yellow - cursor,
          phaseElapsed: green + cursor,
          cycleTime: local,
        }
      }
      cursor -= yellow
      if (cursor < clearance) {
        return {
          phaseIndex: i,
          phase: this.phases[i],
          interval: 'clearance',
          remaining: clearance - cursor,
          elapsed: clearance - cursor,
          phaseElapsed: green + yellow + cursor,
          cycleTime: local,
        }
      }
      cursor -= clearance
    }
    const last = phaseCount - 1
    return {
      phaseIndex: last,
      phase: this.phases[last],
      interval: 'clearance',
      remaining: 0,
      elapsed: this.phaseClearance,
      phaseElapsed: this.greenDurations[last] + this.phaseYellow + this.phaseClearance,
      cycleTime: local,
    }
  }

  _movementStateAtEval(ev, movementId) {
    const phase = ev.phase
    if (!phase || ev.interval === 'clearance') {
      return { state: SIGNAL_STATES.RED, protection: null, movementId }
    }
    if (phase.protectedSet.has(movementId)) {
      return {
        state: ev.interval === 'green' ? SIGNAL_STATES.GREEN : SIGNAL_STATES.YELLOW,
        protection: 'protected',
        movementId,
      }
    }
    if (phase.permissiveSet.has(movementId)) {
      return {
        state: ev.interval === 'green' ? SIGNAL_STATES.GREEN : SIGNAL_STATES.YELLOW,
        protection: 'permissive',
        movementId,
      }
    }
    return { state: SIGNAL_STATES.RED, protection: null, movementId }
  }

  _laneStateAtEval(ev, laneId) {
    const ids = this.laneMovements.get(laneId)
    if (!ids || !ids.length) {
      // Keine erfassten Bewegungen: als unbeschilderte Zufahrt nicht blockieren.
      return { state: SIGNAL_STATES.GREEN, protection: 'protected', fallback: true }
    }
    let state = SIGNAL_STATES.RED
    let protection = null
    for (let i = 0; i < ids.length; i++) {
      const info = this._movementStateAtEval(ev, ids[i])
      if (info.state === SIGNAL_STATES.GREEN) {
        state = SIGNAL_STATES.GREEN
        if (info.protection === 'protected') protection = 'protected'
        else if (!protection) protection = 'permissive'
      } else if (info.state === SIGNAL_STATES.YELLOW && state !== SIGNAL_STATES.GREEN) {
        state = SIGNAL_STATES.YELLOW
        if (info.protection === 'protected') protection = 'protected'
        else if (!protection) protection = 'permissive'
      }
    }
    return { state, protection: state === SIGNAL_STATES.RED ? null : protection }
  }

  _resolveMovementId(laneId, context) {
    if (!context) return null
    if (context.movementId && this.movementById.has(context.movementId)) return context.movementId
    const candidates = this.laneMovements.get(laneId) || []
    if (!candidates.length) return null
    const lanes = Array.isArray(context.internalLanes) && context.internalLanes.length
      ? context.internalLanes
      : (context.internalLaneId ? [context.internalLaneId] : null)
    if (lanes) {
      for (const lane of lanes) {
        for (const id of candidates) {
          const m = this.movementById.get(id)
          if (m && m.internalLaneIds.includes(lane)) return id
        }
      }
      return null
    }
    if (context.exitLaneId) {
      for (const id of candidates) {
        const m = this.movementById.get(id)
        if (m && m.exitLaneId === context.exitLaneId) return id
      }
    }
    if (context.maneuver) {
      for (const id of candidates) {
        const m = this.movementById.get(id)
        if (m && m.maneuver === context.maneuver) return id
      }
    }
    return null
  }

  movementInfoAtEval(ev, movement, context = {}) {
    const id = typeof movement === 'string' ? movement : movement.id
    const base = this._movementStateAtEval(ev, id)
    const m = this.movementById.get(id)
    const conflicting = (ev.phase && base.protection === 'permissive')
      ? (ev.phase.yieldTo?.[id] || [])
      : []
    return {
      ...base,
      intersectionId: this.intersectionId,
      laneId: context.laneId ?? (m ? m.fromLaneId : null),
      maneuver: m ? m.maneuver : null,
      protectionRole: m ? (m.protectionRole || 'protected') : 'protected',
      signalGroupId: m ? m.fromLaneId : null,
      yieldTo: conflicting,
      phaseIndex: ev.phaseIndex,
      phaseId: ev.phase ? ev.phase.id : null,
      phaseKind: ev.phase ? ev.phase.kind : null,
      interval: ev.interval,
      remaining: ev.remaining,
      cycleTime: ev.cycleTime,
      cycleLength: this.cycleLength,
    }
  }

  laneInfoAtEval(ev, laneId, context = {}) {
    const movementId = this._resolveMovementId(laneId, context)
    if (movementId) {
      const info = this.movementInfoAtEval(ev, movementId, { laneId })
      return { ...info, laneState: this._laneStateAtEval(ev, laneId).state }
    }
    const lane = this._laneStateAtEval(ev, laneId)
    const laneIds = this.laneMovements.get(laneId) || []
    const laneRole = laneIds.some(id => {
      const item = this.movementById.get(id)
      return item && item.protectionRole === 'protected'
    }) ? 'protected' : 'permissive'
    return {
      ...lane,
      protectionRole: laneIds.length ? laneRole : 'protected',
      movementId: null,
      maneuver: null,
      signalGroupId: laneId,
      yieldTo: [],
      intersectionId: this.intersectionId,
      laneId,
      phaseIndex: ev.phaseIndex,
      phaseId: ev.phase ? ev.phase.id : null,
      phaseKind: ev.phase ? ev.phase.kind : null,
      interval: ev.interval,
      remaining: ev.remaining,
      cycleTime: ev.cycleTime,
      cycleLength: this.cycleLength,
    }
  }

  getLaneInfo(laneId, time, context = {}) {
    return this.laneInfoAtEval(this.evaluate(time), laneId, context || {})
  }

  getLaneState(laneId, time) {
    return this.laneInfoAtEval(this.evaluate(time), laneId, {}).state
  }

  getState(laneId, time, context = {}) {
    return this.getLaneInfo(laneId, time, context).state
  }

  getMovementInfo(movementId, time, context = {}) {
    const ev = this.evaluate(time)
    if (!this.movementById.has(movementId)) {
      return {
        state: SIGNAL_STATES.RED,
        protection: null,
        movementId,
        intersectionId: this.intersectionId,
        laneId: context.laneId ?? null,
        yieldTo: [],
        phaseIndex: ev.phaseIndex,
        phaseId: ev.phase ? ev.phase.id : null,
        phaseKind: ev.phase ? ev.phase.kind : null,
        interval: ev.interval,
        remaining: ev.remaining,
        cycleTime: ev.cycleTime,
        cycleLength: this.cycleLength,
        unknown: true,
      }
    }
    return this.movementInfoAtEval(ev, movementId, context)
  }

  getMovementState(movementId, time) {
    return this.getMovementInfo(movementId, time).state
  }

  conflictsWith(movementA, movementB) {
    if (movementA === movementB) return false
    const set = this.conflictMatrix.get(movementA)
    return !!(set && set.has(movementB))
  }

  getConflicts(movementId) {
    const set = this.conflictMatrix.get(movementId)
    return set ? sortIds([...set]) : []
  }

  getConflictMatrixObject() {
    const out = {}
    for (const m of this.movements) out[m.id] = this.getConflicts(m.id)
    return out
  }

  getMovement(movementId) {
    return this.movementById.get(movementId) || null
  }

  getSignalGroups() {
    return this.signalGroups
  }

  // Alle Ampelzustaende dieser Kreuzung zu einem Zeitpunkt (ein Phasenlookup).
  getAllLaneInfo(time) {
    const ev = this.evaluate(time)
    const out = new Map()
    for (const group of this.signalGroups) {
      out.set(group.laneId, this.laneInfoAtEval(ev, group.laneId, {}))
    }
    return out
  }

  getPhaseSnapshot(time) {
    const ev = this.evaluate(time)
    const phase = ev.phase
    return {
      intersectionId: this.intersectionId,
      intersectionType: this.intersectionType,
      time,
      cycleTime: ev.cycleTime,
      cycleLength: this.cycleLength,
      phaseIndex: ev.phaseIndex,
      phaseId: phase ? phase.id : null,
      phaseName: phase ? phase.name : null,
      phaseKind: phase ? phase.kind : null,
      interval: ev.interval,
      remaining: ev.remaining,
      protectedMovements: phase ? [...phase.protectedMovements] : [],
      permissiveMovements: phase ? [...phase.permissiveMovements] : [],
      greenLanes: phase ? [...phase.greenLanes] : [],
    }
  }

  describe() {
    return {
      intersectionId: this.intersectionId,
      intersectionType: this.intersectionType,
      layer: this.layer,
      roads: [...this.roads],
      lanes: [...this.lanes],
      movements: this.movements.length,
      conflictPairs: this.countConflictPairs(),
      signalGroups: this.signalGroups.length,
      phases: this.phases.map(p => ({
        id: p.id,
        name: p.name,
        kind: p.kind,
        protectedMovements: p.protectedMovements.length,
        permissiveMovements: p.permissiveMovements.length,
        greenLanes: p.greenLanes.length,
        greenDuration: p.greenDuration,
      })),
      timing: { ...this.timing },
      cycleLength: this.cycleLength,
    }
  }

  countConflictPairs() {
    let pairs = 0
    for (const set of this.conflictMatrix.values()) pairs += set.size
    return pairs / 2
  }

  onVehicleWaiting(laneId) {
    this.stats.waitingEvents++
    if (laneId) this.stats.waitingByLane.set(laneId, (this.stats.waitingByLane.get(laneId) || 0) + 1)
  }

  onVehiclePassed() {
    this.stats.passedEvents++
  }

  resetStats() {
    this.stats.waitingEvents = 0
    this.stats.passedEvents = 0
    this.stats.waitingByLane.clear()
  }
}

export class SignalSystem extends TrafficSignalProvider {
  constructor(network, graph, options = {}) {
    super({ ...options, name: options.name || 'signal-system' })
    if (!network || !graph) throw new Error('SignalSystem: Netzwerk und Graph erforderlich')
    this.network = network
    this.graph = graph
    // G1-A2b fail-closed: Netz, Graph, Optionen und Modell muessen denselben
    // Modus tragen. Ein Strict-Netz darf insbesondere keinen explizit im
    // Legacy-Modus gebauten Graphen akzeptieren.
    const sources = [
      ['network.widthMode', network.widthMode],
      ['graph.widthMode', graph.widthMode],
      ['graph.widthModel.mode', graph.widthModel?.mode],
      ['options.widthMode', options.widthMode],
      ['options.widthModel.mode', options.widthModel?.mode],
    ]
    for (const [label, value] of sources) {
      if (value !== undefined && value !== 'legacy' && value !== 'strict') {
        throw new TypeError('SignalSystem: unbekannter widthMode "' + String(value) + '" (' + label + ')')
      }
    }
    const modes = sources.map(([, value]) => value).filter(value => value !== undefined)
    if (new Set(modes).size > 1) {
      const detail = sources.filter(([, value]) => value !== undefined).map(([label, value]) => label + '=' + value).join(', ')
      throw new Error('SignalSystem: widthMode-Quellen widersprechen sich (' + detail + ')')
    }
    const widthMode = modes[0] ?? 'legacy'
    this.widthMode = widthMode
    this.widthModel = options.widthModel || createWidthModel(network, { mode: widthMode })
    if (this.widthModel.mode !== widthMode) {
      throw new Error('SignalSystem: widthMode und widthModel.mode widersprechen sich')
    }
    this.controller = options.controller || null
    this.baseTiming = { ...DEFAULT_SIGNAL_TIMING, ...(options.timing || {}) }
    this.byType = options.byType || null
    this.perIntersection = options.perIntersection || null
    this.controllers = new Map()
    this.heads = []
    this.stats = {
      intersections: 0,
      signalizedIntersections: 0,
      movements: 0,
      conflictPairs: 0,
      phases: 0,
      heads: 0,
      protectedConflicts: 0,
      laneStateViolations: 0,
      leftPhases: 0,
      waitingEvents: 0,
      passedEvents: 0,
    }
    this._build()
  }

  prepare(world = {}) {
    if (world && world.controller) this.controller = world.controller
    return this
  }

  _timingFor(intersection) {
    const timing = { ...this.baseTiming }
    if (this.byType && this.byType[intersection.type]) Object.assign(timing, this.byType[intersection.type])
    if (this.perIntersection && this.perIntersection[intersection.id]) Object.assign(timing, this.perIntersection[intersection.id])
    return timing
  }

  _build() {
    const intersections = this.network.getAllIntersections()
    const sortedIntersections = [...intersections].sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0))
    for (const ix of sortedIntersections) {
      const built = this._buildIntersection(ix)
      if (!built) continue
      const controller = new IntersectionSignalController(this, ix, built)
      this.controllers.set(ix.id, controller)
      this.stats.signalizedIntersections++
      this.stats.movements += controller.movements.length
      this.stats.conflictPairs += controller.countConflictPairs()
      this.stats.phases += controller.phases.length
      this.stats.leftPhases += controller.phases.filter(p => p.kind === 'left').length
      this.stats.protectedConflicts += controller.protectedConflictViolations || 0
      this.stats.laneStateViolations += controller.laneStateViolations || 0
      for (const head of built.heads) {
        head.controller = controller
        this.heads.push(head)
        this.stats.heads++
      }
    }
    this.heads.sort((a, b) => {
      if (a.intersectionId !== b.intersectionId) return a.intersectionId < b.intersectionId ? -1 : 1
      return a.laneId < b.laneId ? -1 : a.laneId > b.laneId ? 1 : 0
    })
    this.stats.intersections = intersections.length
  }

  // G1-A2b: Breite an der Haltelinie aus dem WidthModel. Legacy behaelt die
  // dokumentierte visuelle Altregel (Clamp 2,2..4,2); Strict nutzt den
  // Profilwert ohne Clamp und wirft bei fehlender Spur (fail-closed).
  _laneWidth(lane, laneInfo) {
    const surface = getLaneSurface(this.widthModel, lane.id)
    if (!surface) throw new Error('SignalSystem: WidthModel liefert keine Spurbreite fuer "' + lane.id + '"')
    if (this.widthMode === 'strict') {
      const pts = Array.isArray(lane.polyline) && lane.polyline.length >= 2
        ? lane.polyline
        : [lane.start, lane.end]
      let s = Number.isFinite(lane.length) ? lane.length : 0
      if (lane.stopPosition && pts.length >= 2) {
        const proj = projectOnPolyline(lane.stopPosition, pts)
        if (proj && Number.isFinite(proj.s)) s = proj.s
      }
      const len = Number.isFinite(lane.length) ? lane.length : 0
      const clamped = Math.max(0, Math.min(len, s))
      return sampleLaneSurface(this.widthModel, lane.id, clamped).widthM
    }
    const raw = surface.maxWidthM
    if (!Number.isFinite(raw)) throw new Error('SignalSystem: Legacy-Modell liefert keine Spurbreite fuer "' + lane.id + '"')
    return Math.max(2.2, Math.min(4.2, raw))
  }

  _collectPaths(ix) {
    const internalSet = new Set(ix.internalLaneIds)
    const starts = []
    for (const internalId of ix.internalLaneIds) {
      const lane = this.graph.getLane(internalId)
      if (!lane) continue
      for (const predId of lane.predecessors || []) {
        if (internalSet.has(predId)) continue
        const pred = this.graph.getLane(predId)
        if (!pred || pred.isInternal) continue
        starts.push({ fromLaneId: predId, firstInternalId: internalId })
      }
    }
    const paths = []
    const seenKeys = new Set()
    const maxPaths = 192
    for (const start of starts) {
      if (paths.length >= maxPaths) break
      const walk = (currentId, pathLanes, visited) => {
        if (paths.length >= maxPaths) return
        const edges = this.graph.getEdges(currentId) || []
        for (const edge of edges) {
          if (edge.kind === 'laneChange' || edge.kind === 'layerTransition') continue
          const toLane = this.graph.getLane(edge.toLaneId)
          if (!toLane) continue
          if (toLane.isInternal && toLane.intersectionId === ix.id) {
            if (visited.has(toLane.id)) continue
            const nextVisited = new Set(visited)
            nextVisited.add(toLane.id)
            walk(toLane.id, [...pathLanes, toLane.id], nextVisited)
          } else if (!toLane.isInternal) {
            const key = start.fromLaneId + '|' + pathLanes.join('>') + '|' + toLane.id
            if (seenKeys.has(key)) continue
            seenKeys.add(key)
            paths.push({
              fromLaneId: start.fromLaneId,
              firstInternalId: start.firstInternalId,
              internalLaneIds: [...pathLanes],
              exitLaneId: toLane.id,
              edgeManeuver: edge.maneuver || null,
            })
          }
        }
      }
      const first = this.graph.getLane(start.firstInternalId)
      if (!first) continue
      walk(start.firstInternalId, [start.firstInternalId], new Set([start.firstInternalId]))
    }
    return paths
  }

  _buildIntersection(ix) {
    const paths = this._collectPaths(ix)
    if (!paths.length) return null
    const laneCache = new Map()
    const getLane = id => {
      if (!laneCache.has(id)) laneCache.set(id, this.graph.getLane(id))
      return laneCache.get(id)
    }
    const getInfo = id => this.graph.getLaneInfo(id)
    const roads = new Set()
    const lanes = new Set()
    const stopPositions = {}
    const movements = []
    const idCounts = new Map()

    for (const path of paths) {
      const fromLane = getLane(path.fromLaneId)
      if (!fromLane) continue
      const firstInternal = getLane(path.firstInternalId)
      const edgeInfo = (this.graph.getEdges(path.fromLaneId) || []).find(e => e.toLaneId === path.firstInternalId)
      const rawManeuver = (firstInternal && firstInternal.maneuver) || (edgeInfo && edgeInfo.maneuver) || path.edgeManeuver
      let maneuver = normalizeManeuver(rawManeuver, firstInternal && firstInternal.type === 'left' ? 'left' : 'straight')
      // Kreisverkehrseinfahrten sind Sonderbewegungen (Fuehrung ueber den Ring).
      if (firstInternal && firstInternal.type === 'entry' && maneuver === 'straight') maneuver = 'special'
      const direction = directionOfLane(fromLane)
      const axisAngle = axisAngleOf(direction)
      const fromLaneInfo = getInfo(path.fromLaneId)
      const baseId = path.fromLaneId + '>' + maneuver + '>' + path.exitLaneId
      const count = (idCounts.get(baseId) || 0) + 1
      idCounts.set(baseId, count)
      const id = count === 1 ? baseId : baseId + '~' + count
      const stopPosition = fromLane.stopPosition
        ? { x: fromLane.stopPosition.x, z: fromLane.stopPosition.z }
        : (fromLaneInfo ? { x: fromLaneInfo.end.x, z: fromLaneInfo.end.z } : { x: 0, z: 0 })
      const priority = typeof this.graph.roadPriority === 'function' ? this.graph.roadPriority(path.fromLaneId) : 0
      movements.push({
        id,
        intersectionId: ix.id,
        fromLaneId: path.fromLaneId,
        fromRoadId: fromLane.roadId || null,
        internalLaneIds: [...path.internalLaneIds],
        exitLaneId: path.exitLaneId,
        maneuver,
        rawManeuver: rawManeuver || null,
        direction,
        axisAngle,
        priority: Number.isFinite(priority) ? priority : 0,
        layer: fromLane.layer ?? ix.layer ?? 0,
        stopPosition,
        laneWidth: this._laneWidth(fromLane, fromLaneInfo),
        laneLength: fromLaneInfo ? fromLaneInfo.length : fromLane.length,
      })
      roads.add(fromLane.roadId)
      lanes.add(path.fromLaneId)
      stopPositions[path.fromLaneId] = stopPosition
    }
    if (!movements.length) return null
    const movementById = new Map(movements.map(m => [m.id, m]))

    // Bewegungen je Zufahrtsspur (Ampelgruppe).
    const laneMovements = new Map()
    for (const m of movements) {
      if (!laneMovements.has(m.fromLaneId)) laneMovements.set(m.fromLaneId, [])
      laneMovements.get(m.fromLaneId).push(m.id)
    }
    for (const ids of laneMovements.values()) sortIds(ids)

    // Konfliktmatrix: geometrische Ueberschneidung der internen Spuren.
    // Gleichgerichtete Stroeme derselben Zufahrt (parallele Spuren) und
    // Alternativbewegungen derselben Spur sind keine Signalkonflikte; sie
    // werden vom Kreuzungskontroller bei der Reservierung geordnet.
    const conflictMatrix = new Map(movements.map(m => [m.id, new Set()]))
    const rec = this.controller && typeof this.controller.getIntersectionRecord === 'function'
      ? this.controller.getIntersectionRecord(ix.id)
      : null
    let conflictPairs = 0
    for (let i = 0; i < movements.length; i++) {
      for (let j = i + 1; j < movements.length; j++) {
        const a = movements[i]
        const b = movements[j]
        if (a.fromLaneId === b.fromLaneId) continue
        const dot = a.direction.x * b.direction.x + a.direction.z * b.direction.z
        if (dot >= SAME_FLOW_COS) continue
        let conflict = false
        if (rec && rec.conflictMap) {
          for (const la of a.internalLaneIds) {
            const set = rec.conflictMap.get(la)
            if (!set) continue
            for (const lb of b.internalLaneIds) {
              if (set.has(lb)) { conflict = true; break }
            }
            if (conflict) break
          }
        } else {
          // Fallback ohne Kontroller: Geometrie direkt pruefen.
          for (const la of a.internalLaneIds) {
            const infoA = getInfo(la)
            if (!infoA) continue
            for (const lb of b.internalLaneIds) {
              const infoB = getInfo(lb)
              if (!infoB) continue
              if (polylinesWithin(infoA.points, infoB.points, 2.6)) { conflict = true; break }
            }
            if (conflict) break
          }
        }
        if (conflict) {
          conflictMatrix.get(a.id).add(b.id)
          conflictMatrix.get(b.id).add(a.id)
          conflictPairs++
        }
      }
    }
    const conflicts = (idA, idB) => {
      if (idA === idB) return false
      const set = conflictMatrix.get(idA)
      return !!(set && set.has(idB))
    }

    // Achsen: Fahrtrichtungen modulo pi gruppieren.
    const axisGroups = []
    for (const m of movements) {
      let group = axisGroups.find(g => axisDistanceDeg(g.angle, m.axisAngle) <= AXIS_TOLERANCE_DEG)
      if (!group) {
        group = { angle: m.axisAngle, movements: [], priority: m.priority, key: String(axisGroups.length) }
        axisGroups.push(group)
      }
      group.movements.push(m)
      if (m.priority < group.priority) group.priority = m.priority
    }
    axisGroups.sort((a, b) => (a.priority - b.priority) || (a.angle - b.angle) || (a.key < b.key ? -1 : 1))

    const dedicatedLeftLanes = new Set()
    for (const [laneId, ids] of laneMovements) {
      if (ids.every(id => movementById.get(id).maneuver === 'left')) dedicatedLeftLanes.add(laneId)
    }
    for (const m of movements) {
      m.protectionRole = (m.maneuver === 'left' && !dedicatedLeftLanes.has(m.fromLaneId)) ? 'permissive' : 'protected'
    }

    // Bewegungen je Spur, getrennt nach Linksabbiegern und uebrigen.
    const nonLeftByLane = new Map()
    const leftByLane = new Map()
    for (const m of movements) {
      const bucket = m.maneuver === 'left' ? leftByLane : nonLeftByLane
      if (!bucket.has(m.fromLaneId)) bucket.set(m.fromLaneId, [])
      bucket.get(m.fromLaneId).push(m)
    }
    // Spurgruppen: Bewegungen einer Zufahrtsspur sind untrennbar, weil ein
    // Ampelkopf die gesamte Spur steuert. Zwei Spuren mit kollidierenden
    // protected-Bewegungen werden in getrennte Phasen gelegt.
    const laneConflict = (movesA, movesB) => movesA.some(a => movesB.some(b => conflicts(a.id, b.id)))
    const splitLaneGroups = (laneIds, movesByLane) => {
      const groups = []
      for (const laneId of laneIds) {
        const mine = movesByLane.get(laneId) || []
        let placed = false
        for (const group of groups) {
          let clash = false
          for (const otherLane of group) {
            if (laneConflict(mine, movesByLane.get(otherLane) || [])) { clash = true; break }
          }
          if (!clash) { group.push(laneId); placed = true; break }
        }
        if (!placed) groups.push([laneId])
      }
      return groups
    }
    const lanesOf = list => sortIds([...new Set(list.map(m => m.fromLaneId))])

    const phases = []
    const covered = new Set()
    const addPhase = (kind, protectedList, permissiveList, axisIndex, suffix) => {
      const protectedSorted = sortIds(protectedList.map(m => (typeof m === 'string' ? m : m.id)))
      const permissiveSorted = sortIds(permissiveList.map(m => (typeof m === 'string' ? m : m.id)))
      if (!protectedSorted.length && !permissiveSorted.length) return
      const yieldTo = {}
      for (const pid of permissiveSorted) {
        const targets = protectedSorted.filter(other => conflicts(pid, other))
        yieldTo[pid] = targets
      }
      const laneProtection = {}
      const greenLaneSet = new Set()
      for (const id of protectedSorted) {
        const m = movementById.get(id)
        if (!m) continue
        laneProtection[m.fromLaneId] = 'protected'
        greenLaneSet.add(m.fromLaneId)
        covered.add(id)
      }
      for (const id of permissiveSorted) {
        const m = movementById.get(id)
        if (!m) continue
        if (!laneProtection[m.fromLaneId]) laneProtection[m.fromLaneId] = 'permissive'
        greenLaneSet.add(m.fromLaneId)
        covered.add(id)
      }
      const kindLabel = kind === 'left' ? 'Geschuetzte Linksabbieger' : kind === 'single' ? 'Einzelphase' : 'Geradeaus/Rechts'
      const name = 'Achse ' + (axisIndex + 1) + ': ' + kindLabel + (suffix ? ' ' + suffix : '')
      phases.push({
        id: 'phase-' + phases.length,
        name,
        kind,
        axisIndex,
        protectedMovements: protectedSorted,
        permissiveMovements: permissiveSorted,
        greenLanes: sortIds([...greenLaneSet]),
        laneProtection,
        yieldTo,
      })
    }

    axisGroups.forEach((axis, axisIndex) => {
      const axisMovements = axis.movements
      // 1) Durchgangsphase: alle Nicht-Links-Bewegungen der Spur protected,
      //    Linksabbieger von Mischspuren derselben Spur permissive. Spuren
      //    mit kollidierenden protected-Bewegungen kommen in getrennte Phasen.
      const throughLaneIds = lanesOf(axisMovements.filter(m => m.maneuver !== 'left'))
      const throughGroups = splitLaneGroups(throughLaneIds, nonLeftByLane)
      throughGroups.forEach((groupLanes, idx) => {
        const greenLaneSet = new Set(groupLanes)
        const protectedMoves = []
        for (const laneId of groupLanes) protectedMoves.push(...(nonLeftByLane.get(laneId) || []))
        const permissiveMoves = axisMovements.filter(m => m.maneuver === 'left' && greenLaneSet.has(m.fromLaneId) && !dedicatedLeftLanes.has(m.fromLaneId))
        addPhase('through', protectedMoves, permissiveMoves, axisIndex, idx > 0 ? '(Teil ' + (idx + 1) + ')' : '')
      })
      // 2) Geschuetzte Linksabbieger nur von dedizierten Linksabbiegespuren.
      const leftLaneIds = lanesOf(axisMovements.filter(m => m.maneuver === 'left' && dedicatedLeftLanes.has(m.fromLaneId)))
      const leftGroups = splitLaneGroups(leftLaneIds, leftByLane)
      leftGroups.forEach((groupLanes, idx) => {
        const protectedMoves = []
        for (const laneId of groupLanes) protectedMoves.push(...(leftByLane.get(laneId) || []))
        addPhase('left', protectedMoves, [], axisIndex, idx > 0 ? '(Teil ' + (idx + 1) + ')' : '')
      })
    })

    // Sicherheitsnetz: keine Bewegung ohne Freigabe (sollte nicht vorkommen).
    for (const m of movements) {
      if (covered.has(m.id)) continue
      addPhase('single', [m.id], [], axisGroups.length, '')
    }

    // Validierung: protected-Bewegungen einer Phase duerfen nicht kollidieren
    // und jede gruene Spur muss alle ihre Bewegungen freigeben (Kopf = Logik).
    let protectedConflictViolations = 0
    let laneStateViolations = 0
    for (const phase of phases) {
      for (let i = 0; i < phase.protectedMovements.length; i++) {
        for (let j = i + 1; j < phase.protectedMovements.length; j++) {
          if (conflicts(phase.protectedMovements[i], phase.protectedMovements[j])) {
            protectedConflictViolations++
          }
        }
      }
      const greenSet = new Set(phase.greenLanes)
      const allowed = new Set([...phase.protectedMovements, ...phase.permissiveMovements])
      for (const laneId of phase.greenLanes) {
        for (const id of laneMovements.get(laneId) || []) {
          if (!allowed.has(id)) laneStateViolations++
        }
      }
      for (const id of allowed) {
        const m = movementById.get(id)
        if (m && !greenSet.has(m.fromLaneId)) laneStateViolations++
      }
    }

    const heads = []
    const signalGroups = []
    const sortedLanes = sortIds([...lanes])
    for (const laneId of sortedLanes) {
      const lane = getLane(laneId)
      const ids = laneMovements.get(laneId) || []
      const firstMove = movementById.get(ids[0])
      if (!firstMove) continue
      const direction = firstMove.direction
      const stop = stopPositions[laneId] || firstMove.stopPosition
      const head = {
        id: 'head:' + laneId,
        intersectionId: ix.id,
        laneId,
        roadId: firstMove.fromRoadId,
        layer: firstMove.layer ?? ix.layer ?? 0,
        stopPosition: { x: stop.x, z: stop.z },
        direction: { x: direction.x, z: direction.z },
        heading: Math.atan2(direction.x, direction.z),
        laneWidth: firstMove.laneWidth,
        movements: ids,
        maneuverKinds: ids.map(id => movementById.get(id).maneuver),
      }
      heads.push(head)
      signalGroups.push({
        id: laneId,
        laneId,
        intersectionId: ix.id,
        movements: ids,
        headId: head.id,
        stopPosition: head.stopPosition,
      })
    }

    const timing = this._timingFor(ix)
    const data = {
      layer: ix.layer ?? 0,
      roads: sortIds([...roads]),
      lanes: sortedLanes,
      stopPositions,
      movements,
      laneMovements,
      signalGroups,
      heads,
      conflictMatrix,
      phases,
      timing,
      protectedConflictViolations,
      laneStateViolations,
    }
    return data
  }

  getController(intersectionId) {
    return this.controllers.get(intersectionId) || null
  }

  getSignalControllers() {
    return [...this.controllers.values()]
  }

  getSignalHeads() {
    return this.heads
  }

  _fallbackInfo(intersectionId, laneId, time) {
    const ctrl = this.controllers.get(intersectionId)
    return {
      state: SIGNAL_STATES.GREEN,
      protection: 'protected',
      protectionRole: 'protected',
      fallback: true,
      movementId: null,
      intersectionId: intersectionId || null,
      laneId: laneId || null,
      phaseIndex: ctrl ? -1 : null,
      phaseId: null,
      phaseKind: null,
      interval: null,
      remaining: 0,
      cycleTime: 0,
      cycleLength: ctrl ? ctrl.cycleLength : 0,
      yieldTo: [],
    }
  }

  getInfo(intersectionId, laneId, time, context = {}) {
    if (!intersectionId) return this._fallbackInfo(intersectionId, laneId, time)
    const ctrl = this.controllers.get(intersectionId)
    if (!ctrl) return this._fallbackInfo(intersectionId, laneId, time)
    return ctrl.getLaneInfo(laneId, time, context || {})
  }

  getState(intersectionId, laneId, time, context = {}) {
    const info = this.getInfo(intersectionId, laneId, time, context)
    const state = normalizeSignalState(info.state)
    return state === SIGNAL_STATES.UNKNOWN ? SIGNAL_STATES.GREEN : state
  }

  getMovementInfo(intersectionId, movementId, time, context = {}) {
    const ctrl = this.controllers.get(intersectionId)
    if (!ctrl) {
      return {
        state: SIGNAL_STATES.RED,
        protection: null,
        movementId,
        intersectionId,
        yieldTo: [],
        unknownIntersection: true,
      }
    }
    return ctrl.getMovementInfo(movementId, time, context)
  }

  getMovementState(intersectionId, movementId, time) {
    return this.getMovementInfo(intersectionId, movementId, time).state
  }

  // Optimierte Zustandsliste fuer die Visualisierung (ein Phasenlookup je Kreuzung).
  getHeadStates(time) {
    const evals = new Map()
    const out = []
    for (const head of this.heads) {
      let ev = evals.get(head.intersectionId)
      if (ev === undefined) {
        const ctrl = this.controllers.get(head.intersectionId)
        ev = ctrl ? ctrl.evaluate(time) : null
        evals.set(head.intersectionId, ev)
      }
      const ctrl = this.controllers.get(head.intersectionId)
      out.push(ctrl && ev ? ctrl._laneStateAtEval(ev, head.laneId).state : SIGNAL_STATES.GREEN)
    }
    return out
  }

  countHeadStates(time) {
    const states = this.getHeadStates(time)
    const counts = { green: 0, yellow: 0, red: 0 }
    for (const s of states) counts[s] = (counts[s] || 0) + 1
    return counts
  }

  getPhaseSnapshot(intersectionId, time) {
    const ctrl = this.controllers.get(intersectionId)
    return ctrl ? ctrl.getPhaseSnapshot(time) : null
  }

  getCycleLength(intersectionId) {
    const ctrl = this.controllers.get(intersectionId)
    return ctrl ? ctrl.cycleLength : 0
  }

  onVehicleWaiting(vehicleId, intersectionId, laneId, time) {
    this.stats.waitingEvents++
    const ctrl = this.controllers.get(intersectionId)
    if (ctrl) ctrl.onVehicleWaiting(laneId)
  }

  onVehiclePassed(vehicleId, intersectionId, laneId, time) {
    this.stats.passedEvents++
    const ctrl = this.controllers.get(intersectionId)
    if (ctrl) ctrl.onVehiclePassed(laneId)
  }

  reset() {
    this.stats.waitingEvents = 0
    this.stats.passedEvents = 0
    for (const ctrl of this.controllers.values()) ctrl.resetStats()
  }

  getStats() {
    return { ...this.stats }
  }

  describe() {
    return {
      name: this.name,
      type: 'data-driven-signals',
      intersections: this.stats.intersections,
      signalizedIntersections: this.stats.signalizedIntersections,
      movements: this.stats.movements,
      conflictPairs: this.stats.conflictPairs,
      phases: this.stats.phases,
      leftPhases: this.stats.leftPhases,
      heads: this.stats.heads,
      protectedConflicts: this.stats.protectedConflicts,
      laneStateViolations: this.stats.laneStateViolations,
      waitingEvents: this.stats.waitingEvents,
      passedEvents: this.stats.passedEvents,
      timing: { ...this.baseTiming },
    }
  }
}

export function createSignalSystem(network, graph, options) {
  return new SignalSystem(network, graph, options)
}
