// TrafficAgent: einzelnes KI-Fahrzeug mit Zustand, IDM-Fahrverhalten,
// Spurwechsel, Kreuzungsanfragen, Ebenenwechsel und Blockade-Markern.
// Die Simulation ruft pro Takt zuerst planStep() (Entscheidung) und danach
// advance() (Integration, Spurbetritt, Position) auf.

import {
  TRAFFIC_STATES,
  DEFAULT_AGENT_PARAMS,
  clampNumber,
} from './traffic-types.js'
import { sampleLaneInfo, smoothStep, lerpPoint } from './lane-geometry.js'
import { buildIntersectionPlan } from './intersection-controller.js'
import { detectRouteLoop } from './deadlock.js'

export const TURNING_LANE_TYPES = new Set(['left', 'right', 'combined', 'entry', 'exit'])

// Vereinfachtes IDM (Intelligent Driver Model).
// v: aktuelle Geschwindigkeit, v0: Wunschgeschwindigkeit, gap: Stossstangenabstand
// zum Vordermann (oder virtuellen Hindernis), leadSpeed: Geschwindigkeit des Vordermanns.
// Geschwindigkeit, bei der das IDM vor einem stehenden Hindernis im Abstand
// gap noch nahezu komfortabel bremst (Loesung von s0 + v*T + v^2/(2c) = gap).
export function idmComfortSpeed(gap, params) {
  const g = Math.max(0, gap)
  const c = Math.sqrt(params.maxAccel * params.comfortBrake)
  const tc = params.timeHeadway * c
  const v = -tc + Math.sqrt(tc * tc + 2 * c * Math.max(0, g - params.minGap))
  return Math.max(0, v)
}

// IDM-Wunschabstand (s*) vor einem stehenden Hindernis bei Geschwindigkeit v.
export function idmComfortGap(v, params) {
  const c = Math.sqrt(params.maxAccel * params.comfortBrake)
  return params.minGap + Math.max(0, v * params.timeHeadway + (v * v) / (2 * c))
}

export function idmAcceleration(v, v0, gap, leadSpeed, params) {
  const p = params
  const vDesired = Math.max(0.1, v0)
  const dv = v - leadSpeed
  const sStar = p.minGap + Math.max(0, v * p.timeHeadway + (v * dv) / (2 * Math.sqrt(p.maxAccel * p.comfortBrake)))
  if (!Number.isFinite(gap)) {
    return p.maxAccel * (1 - Math.pow(v / vDesired, p.idmDelta))
  }
  const gapEff = Math.max(0.05, gap)
  const interaction = sStar / gapEff
  return p.maxAccel * (1 - Math.pow(v / vDesired, p.idmDelta) - interaction * interaction)
}

function finiteOr(value, fallback) {
  return Number.isFinite(value) ? value : fallback
}

export class TrafficAgent {
  constructor(def = {}) {
    if (!def.id) throw new Error('TrafficAgent: id erforderlich')
    this.id = String(def.id)
    const params = { ...DEFAULT_AGENT_PARAMS, ...(def.params || {}) }
    this.params = Object.freeze(params)
    this.length = params.length
    this.width = params.width

    // Kernzustand (Pflichtfelder laut Spezifikation)
    this.position = { x: 0, y: 0, z: 0 }
    this.speed = 0
    this.acceleration = 0
    this.braking = 0
    this.laneId = null
    this.targetLaneId = null
    this.route = null
    this.destination = null
    this.state = TRAFFIC_STATES.IDLE
    this.gapToLead = Infinity
    this.layer = def.layer ?? 0
    this.s = 0
    this.heading = 0

    // Fahrerprofil
    this.desiredSpeedFactor = clampNumber(def.desiredSpeedFactor ?? 0.9, 0.72, 1.0)
    this.maxSpeed = Number.isFinite(def.maxSpeed) ? def.maxSpeed : null

    // Laufzeit
    this.routeIndex = 0
    this.speedLimitMps = 0
    this.curveSpeedCap = Infinity
    this.accelCommand = 0
    this.leadVehicleId = null
    this.waitingFor = []
    this.signalState = null
    this.signalProtection = null
    this.entryGranted = false
    this.entryPlan = null
    this.insideIntersectionId = null
    this.laneChange = null
    this.laneChangeCooldown = 0
    this.laneChangeMissed = false
    this.laneChangeCount = 0
    this.transitionFrom = null
    this.transitionDistance = 0
    this.rampLeaveTime = 0
    this.parkingTimer = 0
    this.parkingElapsed = 0
    this.parkingBay = null
    this.parked = false
    this.stopReason = null
    this.stuckTime = 0
    this.blockedTime = 0
    this.blockedFlag = false
    this.blockedReason = null
    this.blockedBy = []
    this.rerouteAttempts = 0
    this.rerouteCooldown = 0
    this.rerouteCount = 0
    this.tripCount = 0
    this.laneChangesStarted = 0
    this.laneChangeAborted = 0
    this.blockedEvents = 0
    this.layerTransitions = 0
    this.distanceTravelled = 0
    this.recentLaneVisits = []
    this.lastIntersectionId = null
    this.signalWaitNotified = false
    this.color = def.color || '#f8fafc'
    this.createdAt = def.createdAt ?? 0
  }

  // Setzt die Route fuer die aktuelle Spur. Startet an routeIndex 0.
  assignRoute(route, time = 0) {
    if (!route) {
      this.route = null
      this.routeIndex = 0
      this.entryGranted = false
      this.entryPlan = null
      if (this.state !== TRAFFIC_STATES.PARKING) this.state = TRAFFIC_STATES.IDLE
      return false
    }
    if (route.laneIds[0] !== this.laneId) return false
    this.route = route
    this.routeIndex = 0
    this.entryGranted = false
    this.entryPlan = null
    this.laneChangeMissed = false
    this.stopReason = null
    this.leadVehicleId = null
    this.gapToLead = Infinity
    this.targetLaneId = this.destination ? this.destination.laneId : route.goalLaneId
    this._rememberLaneVisit(this.laneId, time)
    if (this.state === TRAFFIC_STATES.IDLE || this.state === TRAFFIC_STATES.BLOCKED) {
      this.state = route ? TRAFFIC_STATES.DRIVING : TRAFFIC_STATES.IDLE
    }
    this.blockedFlag = false
    this.blockedReason = null
    this.blockedBy = []
    this.stuckTime = 0
    this.blockedTime = 0
    this.rerouteAttempts = 0
    this._missedReported = false
    return true
  }

  setParking(time = 0) {
    this.parkingTimer = this.parkingTimer > 0 ? this.parkingTimer : 0
    this.state = TRAFFIC_STATES.PARKING
    this.stopReason = 'parking'
    this.accelCommand = 0
    this.speed = 0
    this.acceleration = 0
    this.braking = 0
    this.laneChange = null
    this.entryGranted = false
    this.entryPlan = null
    this.waitingFor = []
  }

  _rememberLaneVisit(laneId, time) {
    if (!laneId) return
    const last = this.recentLaneVisits[this.recentLaneVisits.length - 1]
    if (last && last.laneId === laneId) { last.time = time; return }
    this.recentLaneVisits.push({ laneId, time })
    if (this.recentLaneVisits.length > 28) this.recentLaneVisits.splice(0, this.recentLaneVisits.length - 28)
  }

  _speedLimitMps(lane) {
    return lane ? lane.speedLimit / 3.6 : 0
  }

  _stoppingDistance(v) {
    return (v * v) / (2 * this.params.comfortBrake) + v * 0.45
  }

  _lineGap(info) {
    return (info.length - this.params.stopMargin) - (this.s + this.length / 2)
  }

  _lineCenterStop(info) {
    return Math.max(0, info.length - this.params.stopMargin - this.length / 2)
  }

  _laneChangeDistance(ctx) {
    const p = this.params
    const base = clampNumber(this.speed * 1.15 + 6, 8, 22)
    return Math.max(base, p.laneChangeDistance * 0.6)
  }

  _laneTargetSpeed(ctx, laneId, upcoming = false) {
    const lane = ctx.graph.getLane(laneId)
    if (!lane) return 0
    const info = ctx.graph.getLaneInfo(laneId)
    let v = this._speedLimitMps(lane) * this.desiredSpeedFactor
    if (info && Number.isFinite(info.curveSpeedCap)) {
      v = Math.min(v, info.curveSpeedCap * this.params.curveSpeedMargin)
    }
    if (upcoming && info && !lane.isInternal) {
      // Fuehrt diese Spur in eine Kreuzung, muss bis zur Haltelinie ein
      // komfortables Anhalten moeglich sein (falls die Einfahrt verweigert wird).
      const edges = ctx.graph.getEdges(laneId)
      const leadsToIntersection = edges.some(e => e.kind === 'successor' && ctx.graph.getLane(e.toLaneId)?.isInternal)
      if (leadsToIntersection) {
        const p = this.params
        const lineGapEntry = info.length - p.stopMargin - p.length / 2
        // IDM-Abstand inkl. minGap, damit die Front an der Haltelinie steht.
        v = Math.min(v, idmComfortSpeed(Math.max(0, lineGapEntry + p.minGap), p) * 0.88)
      }
    }
    return v
  }

  // Wunschgeschwindigkeit inkl. kontinuierlicher Bremsvorschau auf die
  // naechsten Spuren (Tempolimit, Kurvenradius, kurze Zwischenspuren).
  _desiredSpeed(ctx, lane, info, edge, nextLane) {
    const p = this.params
    let v0 = this._laneTargetSpeed(ctx, this.laneId)
    if (!this.route) return v0
    const decel = p.comfortBrake * 0.65
    let dist = Math.max(0, info.length - this.s)
    // Parkziel: rechtzeitig und komfortabel vor der Zielposition verzoegern.
    if (this.destination && this.destination.park) {
      const destIdx = this.route.laneIds.indexOf(this.destination.laneId, this.routeIndex)
      if (destIdx >= 0) {
        let toDest = 0
        if (destIdx === this.routeIndex) {
          toDest = Math.max(0, this.destination.s - this.s)
        } else {
          toDest = dist
          for (let k = this.routeIndex + 1; k < destIdx; k++) {
            const midInfo = ctx.graph.getLaneInfo(this.route.laneIds[k])
            toDest += midInfo ? midInfo.length : 0
          }
          toDest += Math.max(0, this.destination.s)
        }
        const parkSafe = idmComfortSpeed(toDest + p.minGap, p)
        v0 = Math.min(v0, parkSafe)
      }
    }
    let edgeIdx = this.routeIndex
    for (let k = 0; k < 4 && edgeIdx < this.route.edges.length; k++) {
      const e = this.route.edges[edgeIdx]
      const targetId = this.route.laneIds[edgeIdx + 1]
      if (!targetId) break
      const targetV = this._laneTargetSpeed(ctx, targetId, true)
      if (targetV < v0) {
        const safeV = Math.sqrt(targetV * targetV + 2 * decel * Math.max(0, dist - 0.3))
        v0 = Math.min(v0, Math.max(targetV, safeV))
      }
      if (e.kind === 'laneChange') {
        // Gleiche Laengsposition auf der Zielspur; danach dort weitermessen.
        const tInfo = ctx.graph.getLaneInfo(targetId)
        edgeIdx++
        if (!tInfo) break
        dist = Math.max(0, tInfo.length - Math.min(this.s, tInfo.length))
        continue
      }
      const targetInfo = ctx.graph.getLaneInfo(targetId)
      dist += targetInfo ? targetInfo.length : 0
      edgeIdx++
      if (e.kind === 'layerTransition') break
    }
    return v0
  }

  _computeAccel(ctx, v0, stopGap, opts = {}) {
    opts = opts || {}
    const p = this.params
    const v = this.speed
    let accel = idmAcceleration(v, v0, Infinity, 0, p)
    // Wunschgeschwindigkeit sinkt (Kurve, Tempolimit, Haltelinie, Parkziel):
    // sanft heranfuehren statt das freie IDM-Glied hart bremsen zu lassen.
    if (v > v0 + 0.05) {
      const smooth = Math.max(-p.comfortBrake, (v0 - v) / 0.8)
      // Sanftes Heranfuehren, aber niemals ueber comfortBrake hinaus bremsen.
      accel = Math.max(-p.comfortBrake, Math.min(accel, smooth))
    }
    let leadGap = Infinity
    let leadV = 0
    let leadId = null
    const occ = ctx.occupancy

    if (occ && !opts.ignoreLeads) {
      // Waehrend eines Spurwechsels zaehlt nur die Zielspur; der Vordermann
      // auf der alten Spur wuerde den Wechsel sonst blockieren.
      const lead = this.laneChange ? null : occ.leadOn(this.laneId, this.s, this.id)
      if (lead) {
        const gap = lead.s - this.s - (this.length + lead.length) / 2
        if (gap < leadGap) { leadGap = gap; leadV = lead.speed; leadId = lead.agentId }
        accel = Math.min(accel, idmAcceleration(v, v0, Math.max(0.05, gap), lead.speed, p))
      }
      if (this.laneChange) {
        const lc = this.laneChange
        const toLane = ctx.graph.getLane(lc.toLaneId)
        const toInfo = ctx.graph.getLaneInfo(lc.toLaneId)
        if (toLane && toInfo) {
          const sTo = Math.min(this.s, toInfo.length)
          const fr = occ.frontRearOn(lc.toLaneId, sTo, this.id)
          if (fr.front) {
            const gap = fr.front.s - sTo - (this.length + fr.front.length) / 2
            const v0To = Math.min(v0, this._speedLimitMps(toLane) * this.desiredSpeedFactor)
            accel = Math.min(accel, idmAcceleration(v, v0To, Math.max(0.05, gap), fr.front.speed, p))
            if (gap < leadGap) { leadGap = gap; leadV = fr.front.speed; leadId = fr.front.agentId }
          }
          if (fr.rear) {
            // Hintermann auf der Zielspur: zu dichtes Auffahren vermeiden.
            const gapRear = sTo - fr.rear.s - (this.length + fr.rear.length) / 2
            const closing = Math.max(0, fr.rear.speed - v)
            const desiredRearGap = p.minGap + Math.max(0, fr.rear.speed) * 0.55 + closing * 1.2
            if (gapRear < desiredRearGap) {
              const targetV = Math.max(0, v - (desiredRearGap - gapRear) * 0.8)
              accel = Math.min(accel, (targetV - v) / 0.6)
            }
          }
        }
      }
      if (opts.nextLaneId && stopGap === Infinity) {
        const nextLane = ctx.graph.getLane(opts.nextLaneId)
        const nextInfo = ctx.graph.getLaneInfo(opts.nextLaneId)
        if (nextLane && nextInfo) {
          const remaining = Math.max(0, opts.remaining ?? 0)
          const entries = occ.byLane.get(opts.nextLaneId)
          if (entries && entries.length) {
            const range = Math.max(p.lookaheadBase, v * p.timeHeadway * 1.6 + p.minGap * 2 + v * 0.8)
            for (let i = 0; i < entries.length; i++) {
              const e = entries[i]
              if (e.agentId === this.id) continue
              const gap = remaining + e.s - (this.length + e.length) / 2
              if (gap < range) {
                accel = Math.min(accel, idmAcceleration(v, v0, Math.max(0.05, gap), e.speed, p))
                if (gap < leadGap) { leadGap = gap; leadV = e.speed; leadId = e.agentId }
              }
              break
            }
          }
        }
      }
    }

    if (stopGap !== Infinity) {
      // IDM haelt von sich aus minGap Abstand; fuer Haltelinie/Ziel soll die
      // Fahrzeugfront aber genau an der Haltelinie zum Stehen kommen.
      const rawGap = stopGap
      const gap = Math.max(0.02, stopGap + p.minGap)
      accel = Math.min(accel, idmAcceleration(v, v0, gap, 0, p))
      if (rawGap < leadGap) { leadGap = rawGap; leadV = 0; leadId = null }
    }
    if (!Number.isFinite(accel)) accel = -p.maxBrake
    accel = clampNumber(accel, -p.maxBrake, p.maxAccel)
    this.accelCommand = accel
    this.gapToLead = leadId !== null ? Math.max(0, leadGap) : Infinity
    this.leadVehicleId = leadId
    this._leadGapRaw = leadGap
    this._leadSpeedRaw = leadV
  }

  _laneChangeSafety(ctx, toLaneId) {
    const p = this.params
    const toLane = ctx.graph.getLane(toLaneId)
    const toInfo = ctx.graph.getLaneInfo(toLaneId)
    if (!toLane || !toInfo || !ctx.occupancy) return { safe: false, blockers: [], reason: 'noLane' }
    const sTo = Math.min(this.s, toInfo.length)
    const fr = ctx.occupancy.frontRearOn(toLaneId, sTo, this.id)
    const blockers = []
    let gapFront = Infinity
    let gapRear = Infinity
    const requiredFront = p.minGap + 2.0 + Math.max(0, this.speed * 0.9 + 1.5)
    if (fr.front) {
      gapFront = fr.front.s - sTo - (this.length + fr.front.length) / 2
      if (gapFront < requiredFront) blockers.push(fr.front.agentId)
    }
    if (fr.rear) {
      gapRear = sTo - fr.rear.s - (this.length + fr.rear.length) / 2
      const closing = Math.max(0, fr.rear.speed - this.speed)
      const requiredRear = p.minGap + 2.0 + Math.min(30, closing * 2.4)
      if (gapRear < requiredRear) blockers.push(fr.rear.agentId)
    }
    // Direkt danebenliegende Fahrzeuge (gleiche Laengsposition) blockieren immer.
    for (const e of ctx.occupancy.byLane.get(toLaneId) || []) {
      if (e.agentId === this.id) continue
      const gap = Math.abs(e.s - sTo) - (this.length + e.length) / 2
      if (gap < p.minGap * 0.5 && !blockers.includes(e.agentId)) blockers.push(e.agentId)
    }
    // Synchrone Spurwechsel-Reservierungen desselben Takts beruecksichtigen:
    // zwei Fahrzeuge duerfen nicht gleichzeitig in dieselbe Zielspur mergen.
    if (typeof ctx.laneChangeBlockers === 'function') {
      for (const id of ctx.laneChangeBlockers(this, toLaneId, sTo)) {
        if (!blockers.includes(id)) blockers.push(id)
      }
    }
    // Vordermann auf der bisherigen Spur: nicht seitlich in ihn hineinziehen.
    const ownLead = ctx.occupancy.leadOn(this.laneId, this.s, this.id)
    if (ownLead) {
      const ownGap = ownLead.s - this.s - (this.length + ownLead.length) / 2
      if (ownGap < p.minGap + 1.5 && !blockers.includes(ownLead.agentId)) blockers.push(ownLead.agentId)
    }
    blockers.sort()
    return {
      safe: blockers.length === 0,
      blockers,
      gapFront,
      gapRear,
      frontSpeed: fr.front ? fr.front.speed : null,
      rearSpeed: fr.rear ? fr.rear.speed : null,
    }
  }

  _laneChangeBlockers(ctx, toLaneId) {
    if (!ctx.occupancy || !toLaneId) return []
    const toInfo = ctx.graph.getLaneInfo(toLaneId)
    if (!toInfo) return []
    const sTo = Math.min(this.s, toInfo.length)
    const fr = ctx.occupancy.frontRearOn(toLaneId, sTo, this.id)
    const blockers = []
    if (fr.front) {
      const gap = fr.front.s - sTo - (this.length + fr.front.length) / 2
      if (gap < 10) blockers.push(fr.front.agentId)
    }
    if (fr.rear) {
      const gap = sTo - fr.rear.s - (this.length + fr.rear.length) / 2
      if (gap < 14) blockers.push(fr.rear.agentId)
    }
    for (const e of ctx.occupancy.byLane.get(toLaneId) || []) {
      if (e.agentId === this.id) continue
      const gap = Math.abs(e.s - sTo) - (this.length + e.length) / 2
      if (gap < 8 && !blockers.includes(e.agentId)) blockers.push(e.agentId)
    }
    return blockers.sort()
  }

  _startLaneChange(ctx, toLaneId, distance, time) {
    const toInfo = ctx.graph.getLaneInfo(toLaneId)
    if (!toInfo) return false
    this.laneChange = {
      fromLaneId: this.laneId,
      toLaneId,
      startS: this.s,
      startTime: time,
      progress: 0,
      distance,
      toStartS: Math.min(this.s, toInfo.length),
    }
    this.laneChangesStarted++
    this.laneChangeMissed = false
    this.stopReason = null
    this.entryGranted = false
    this.entryPlan = null
    if (typeof ctx.onLaneChangeStarted === 'function') ctx.onLaneChangeStarted(this, toLaneId, this.laneChange.toStartS)
    ctx.emit('laneChangeStarted', this, { fromLaneId: this.laneId, toLaneId, distance })
    return true
  }

  // Prueft, ob die naechste Spur (Rampe oder Zusammenfuehrung) im
  // Einfahrtsbereich frei ist. Verhindert, dass Fahrzeuge auf Rampen
  // auffahren und diese dauerhaft blockieren.
  _entryBlockers(ctx, nextLaneId, info, v0, garageJunction = false) {
    const blockers = []
    if (!nextLaneId || !ctx.occupancy || !ctx.occupancy.byLane) return blockers
    const nextLane = ctx.graph.getLane(nextLaneId)
    const nextInfo = ctx.graph.getLaneInfo(nextLaneId)
    if (!nextLane || !nextInfo) return blockers
    const speed = Math.max(0, v0)
    const nextEdges = ctx.graph.getEdges(nextLaneId)
    const isRampLane = nextLane.type === 'ramp' || nextEdges.some(e => e.kind === 'layerTransition')
    const incoming = ctx.graph.incomingCount.get(nextLaneId) || 0
    const isMerge = incoming > 1
    const requiredRamp = this.length + 6.0 + speed * 0.65
    const requiredTarget = (this.length + 4.6) / 2 + 3.0 + speed * 0.65
    if (isMerge) {
      for (const e of ctx.occupancy.byLane.get(nextLaneId) || []) {
        if (e.agentId === this.id) continue
        if (e.s < requiredTarget) blockers.push(e.agentId)
      }
      if (typeof ctx.mergeBlockers === 'function') {
        for (const id of ctx.mergeBlockers(this, nextLaneId)) if (!blockers.includes(id)) blockers.push(id)
      }
    }
    if (garageJunction && typeof ctx.junctionBlockers === 'function') {
      for (const id of ctx.junctionBlockers(this, nextLaneId)) if (!blockers.includes(id)) blockers.push(id)
    }
    if (isRampLane) {
      // Auf der Rampe darf kein Stau bis zum Anfang zurueckstehen.
      for (const e of ctx.occupancy.byLane.get(nextLaneId) || []) {
        if (e.agentId === this.id) continue
        if (e.s < requiredRamp) blockers.push(e.agentId)
      }
      // Auch der Ausgang der Rampe (Zielspur nach Ebenenwechsel) muss frei sein.
      const lt = nextEdges.find(e => e.kind === 'layerTransition')
      if (lt) {
        const targetInfo = ctx.graph.getLaneInfo(lt.toLaneId)
        const requiredExit = targetInfo
          ? (targetInfo.length > 8 ? (this.length + 4.6) / 2 + 3.0 + speed * 0.6 : requiredTarget)
          : requiredTarget
        for (const e of ctx.occupancy.byLane.get(lt.toLaneId) || []) {
          if (e.agentId === this.id) continue
          if (e.s < requiredExit) blockers.push(e.agentId)
        }
        if (ctx.mergeBlockers) {
          for (const id of ctx.mergeBlockers(this, lt.toLaneId)) if (!blockers.includes(id)) blockers.push(id)
        }
      }
    }
    return [...new Set(blockers)].sort()
  }

  // Entscheidungsphase: Wunschgeschwindigkeit, Spurwechsel, Anfrage an Kreuzung,
  // Haltelinien und Ampel. Setzt accelCommand und Zustand.
  planStep(ctx) {
    const dt = ctx.dt
    const time = ctx.time
    const p = this.params
    this.laneChangeCooldown = Math.max(0, this.laneChangeCooldown - dt)
    this.rampLeaveTime = Math.max(0, this.rampLeaveTime - dt)
    this.stopReason = null
    this.waitingFor = []
    this.signalState = null
    this.signalProtection = null

    const lane = ctx.graph.getLane(this.laneId)
    const info = ctx.graph.getLaneInfo(this.laneId)
    if (!lane || !info) {
      this.accelCommand = -p.maxBrake
      this.state = TRAFFIC_STATES.IDLE
      return
    }

    // Parkvorgang oder absichtliches Stehenbleiben.
    if (this.parkingTimer > 0) {
      this.accelCommand = 0
      this.stopReason = 'parking'
      this.state = TRAFFIC_STATES.PARKING
      this.leadVehicleId = null
      this.gapToLead = Infinity
      this.waitingFor = []
      return
    }

    if (!this.route) {
      this._holdWithoutRoute(ctx)
      return
    }

    if (this.route.laneIds[this.routeIndex] !== this.laneId) {
      // Route inkonsistent: anhalten (wird von der Simulation neu berechnet).
      this._holdWithoutRoute(ctx)
      return
    }

    if (this.entryGranted && !ctx.controller.hasReservation(this.id)) {
      this.entryGranted = false
      this.entryPlan = null
    }

    const laneLen = info.length
    const remaining = laneLen - this.s
    const edge = this.routeIndex < this.route.edges.length ? this.route.edges[this.routeIndex] : null
    const nextLaneId = this.routeIndex + 1 < this.route.laneIds.length ? this.route.laneIds[this.routeIndex + 1] : null
    const nextLane = nextLaneId ? ctx.graph.getLane(nextLaneId) : null
    this.targetLaneId = this.destination ? this.destination.laneId : this.route.goalLaneId
    this.speedLimitMps = this._speedLimitMps(lane)
    this.curveSpeedCap = info.curveSpeedCap

    let v0 = this._desiredSpeed(ctx, lane, info, edge, nextLane)
    if (this.laneChange && this.laneChange.toLaneId) {
      const toLane = ctx.graph.getLane(this.laneChange.toLaneId)
      if (toLane) v0 = Math.min(v0, this._speedLimitMps(toLane) * this.desiredSpeedFactor)
    }

    const flags = {
      approaching: false,
      waitingSignal: false,
      yielding: false,
      turning: lane.isInternal && TURNING_LANE_TYPES.has(lane.type),
      enteringRamp: false,
      leavingRamp: this.rampLeaveTime > 0,
      changing: false,
    }
    let stopGap = Infinity
    let stopReason = null
    const lineGap = this._lineGap(info)

    // --- Aktiver Spurwechsel ---
    if (this.laneChange) {
      flags.changing = true
      this._computeAccel(ctx, v0, Infinity, null)
      this.state = TRAFFIC_STATES.CHANGING_LANE
      this._applyBlockOverride(flags)
      return
    }

    const dest = this.destination
    const onDestLane = !!(dest && dest.laneId === this.laneId)

    // --- Parkziel auf der aktuellen Spur: vor der Zielposition anhalten ---
    if (onDestLane && dest.park) {
      const gapToDest = Math.max(0, dest.s - this.s)
      v0 = Math.min(v0, idmComfortSpeed(gapToDest + p.minGap, p))
      this._computeAccel(ctx, v0, Infinity, null)
      this.stopReason = 'parking'
      if (this.rampLeaveTime > 0 && !(this.s >= dest.s - 0.5 && this.speed < 0.4)) this.state = TRAFFIC_STATES.LEAVING_RAMP
      else this.state = (this.s >= dest.s - 0.5 && this.speed < 0.4) ? TRAFFIC_STATES.PARKING : TRAFFIC_STATES.DRIVING
      return
    }

    if (edge && edge.kind === 'laneChange') {
      // --- Spurwechsel noetig ---
      const lcDist = this._laneChangeDistance(ctx)
      // Verfuegbarer Weg bis zur Haltelinie (nicht nur bis zum Spurende).
      const available = Math.max(0, this._lineCenterStop(info) - this.s)
      // Ein Wechsel startet nur, wenn die gesamte laterale Blendstrecke plus
      // Reserve vor der Haltelinie abgeschlossen werden kann.
      const startMinRemaining = lcDist + 1.5
      // Geschwindigkeitsprofil, das ein komfortables Anhalten an der Haltelinie
      // ermoeglicht, falls der Wechsel nicht mehr klappt (keine harte Bremsung).
      const gentleV = idmComfortSpeed(Math.max(0, lineGap + p.minGap - 0.1), p) * 0.9
      if (available >= startMinRemaining) {
        let safety = { safe: false, blockers: [] }
        if (this.laneChangeCooldown <= 0) safety = this._laneChangeSafety(ctx, nextLaneId)
        if (safety.safe) {
          this._startLaneChange(ctx, nextLaneId, lcDist, time)
          flags.changing = true
          if (nextLane) v0 = Math.min(v0, this._speedLimitMps(nextLane) * this.desiredSpeedFactor)
          this._computeAccel(ctx, v0, Infinity, null)
          this.state = TRAFFIC_STATES.CHANGING_LANE
          this._applyBlockOverride(flags)
          return
        }
        this.waitingFor = safety.blockers || []
        let waitV = gentleV
        // Faehrt ein Fahrzeug auf der Zielspur dicht neben uns, sanft hinter
        // ihm zurueckfallen, damit sich eine sichere Luecke oeffnet (nicht
        // dauerhaft auf gleicher Hoehe mitschwimmen und den Wechsel verpassen).
        if (safety.frontSpeed !== null && safety.frontSpeed > 2.0 && Number.isFinite(safety.gapFront) && safety.gapFront > 0) {
          waitV = Math.min(waitV, idmComfortSpeed(Math.max(0.1, safety.gapFront + p.minGap), p) * 0.9)
        }
        v0 = Math.min(v0, waitV)
        stopReason = 'laneChange'
        flags.yielding = true
      } else {
        // Verpasst: an der Haltelinie stoppen und nicht falsch abbiegen.
        v0 = Math.min(v0, gentleV)
        stopReason = 'laneChangeMissed'
        flags.yielding = true
        this.waitingFor = this._laneChangeBlockers(ctx, nextLaneId)
        if (!this.laneChangeMissed) {
          this.laneChangeMissed = true
          if (typeof ctx.onMissedLaneChange === 'function') ctx.onMissedLaneChange(this)
        } else if (this.rerouteCooldown <= 0 && this.waitingFor.length === 0 && typeof ctx.onMissedLaneChange === 'function') {
          // Zielspur inzwischen frei: erneut Route pruefen (z. B. Ausweichroute).
          ctx.onMissedLaneChange(this)
        }
      }
    } else if (edge && edge.kind === 'successor' && nextLane && nextLane.isInternal && !lane.isInternal) {
      // --- Zufahrt auf eine Kreuzung ---
      const ixId = nextLane.intersectionId
      // Anfrage so frueh stellen, dass bei einer Ablehnung komfortabel bis zur
      // Haltelinie gebremst werden kann (IDM-Wunschabstand + Reserve).
      const requestGap = Math.max(14, idmComfortGap(this.speed, p) + 4)
      const approachGap = Math.max(30, requestGap + 14)
      flags.approaching = lineGap <= approachGap
      const signalInfo = ctx.controller.getSignalInfo(ixId, this.laneId, time, { internalLaneId: nextLaneId })
      const signal = signalInfo.state
      this.signalState = signal
      this.signalProtection = signalInfo.protection || 'protected'
      const leadAhead = ctx.occupancy ? ctx.occupancy.leadOn(this.laneId, this.s, this.id) : null
      const hasLeadAhead = !!(leadAhead && leadAhead.s > this.s && leadAhead.s <= laneLen + 0.5)
      if (this.entryGranted && this.entryPlan && this.entryPlan.intersectionId === ixId) {
        // Zufahrt bereits reserviert: freie Fahrt bis zur Haltelinie, solange
        // kein anderes Fahrzeug vor uns in derselben Zufahrt steht. Ein
        // Vordermann (z. B. aus einem Spurwechsel) muss zuerst fahren duerfen.
        // Wird die Ampel vor dem Ueberqueren der Haltelinie rot, wird die
        // Reservierung freigegeben und das Fahrzeug wartet an der Linie.
        if ((signal === 'red' && lineGap > 0.2) || hasLeadAhead) {
          ctx.controller.release(this.id, time)
          this.entryGranted = false
          this.entryPlan = null
        }
      }
      if (!(this.entryGranted && this.entryPlan && this.entryPlan.intersectionId === ixId)) {
        this.entryGranted = false
        this.entryPlan = null
        // Nur der erste Wartende einer Zufahrt reserviert die Kreuzung. Ein
        // Fahrzeug weiter hinten in der Schlange wuerde sonst die Kreuzung
        // blockieren, obwohl der Vordermann noch vor ihm an der Haltelinie steht.
        if (lineGap <= requestGap && !hasLeadAhead) {
          const plan = buildIntersectionPlan(this.route, this.routeIndex, ctx.graph)
          if (plan) {
            const canStopSafely = this.speed < 0.8 || lineGap > (this.speed * this.speed) / (2 * p.maxBrake) + this.speed * 0.25 + 0.5
            const result = ctx.controller.requestEntry(
              { id: this.id, laneId: this.laneId, s: this.s, speed: this.speed, length: this.length },
              plan,
              {
                time,
                hasExitSpace: ctx.hasExitSpace,
                canStopSafely,
                signalContext: { internalLaneId: nextLaneId },
              }
            )
            this.signalState = result.signal || signal
            if (result.protection) this.signalProtection = result.protection
            if (result.granted) {
              this.entryGranted = true
              this.entryPlan = plan
              this.signalWaitNotified = false
            } else {
              this.waitingFor = result.blockedBy || []
              v0 = Math.min(v0, idmComfortSpeed(Math.max(0, lineGap + p.minGap - 0.1), p) * 0.9)
              if (result.reason === 'signalRed' || result.reason === 'signalYellow') {
                flags.waitingSignal = true
                stopReason = 'signal'
                if (typeof ctx.controller.signalProvider.onVehicleWaiting === 'function' && !this.signalWaitNotified) {
                  this.signalWaitNotified = true
                  try {
                    ctx.controller.signalProvider.onVehicleWaiting(this.id, ixId, this.laneId, time)
                  } catch (err) { /* Providerfehler ignorieren */ }
                }
              } else if (result.reason === 'downstreamBlocked') {
                flags.yielding = true
                stopReason = 'downstreamBlocked'
              } else {
                flags.yielding = true
                stopReason = 'yield'
              }
            }
          } else {
            stopReason = 'laneEnd'
            flags.yielding = true
          }
        }
      }
    } else if (edge && edge.kind === 'successor' && nextLane && nextLaneId && !nextLane.isInternal && !lane.isInternal) {
      // --- Einfahrt in Rampe oder Zusammenfuehrung (Parkhaus-Schleife) ---
      const nextEdges = ctx.graph.getEdges(nextLaneId)
      const leadsToRamp = nextLane.type === 'ramp' || nextEdges.some(e => e.kind === 'layerTransition')
      const isMerge = (ctx.graph.incomingCount.get(nextLaneId) || 0) > 1
      const ownRoad = ctx.graph.getRoad ? ctx.graph.getRoad(lane.roadId) : null
      const nextRoad = ctx.graph.getRoad ? ctx.graph.getRoad(nextLane.roadId) : null
      const garageJunction = !!(ownRoad?.garageId || nextRoad?.garageId)
      if (leadsToRamp || isMerge || garageJunction) {
        const approachLimit = Math.max(26, this._stoppingDistance(v0) + 8)
        if (remaining <= approachLimit) {
          flags.enteringRamp = leadsToRamp
          const blockers = this._entryBlockers(ctx, nextLaneId, info, v0, garageJunction)
          if (blockers.length) {
            this.waitingFor = blockers
            flags.yielding = true
            stopReason = 'rampBlocked'
            const gentleV = idmComfortSpeed(Math.max(0, lineGap + p.minGap - 0.1), p) * 0.9
            v0 = Math.min(v0, gentleV)
          }
        }
      }
    } else if (edge && edge.kind === 'layerTransition') {
      // --- Rampe / Ebenenwechsel ---
      const rampApproach = Math.max(30, this._stoppingDistance(v0) * 0.6 + 10)
      if (remaining <= rampApproach) flags.enteringRamp = true
      // Platz auf der Zielspur pruefen (Rampe nicht zufahren, wenn oben alles steht).
      if (nextLaneId && nextLane && ctx.occupancy && ctx.occupancy.byLane) {
        const requiredCenter = (this.length + 4.6) / 2 + 2.0 + Math.max(0, this.speed) * 0.62
        const blockers = []
        for (const e of ctx.occupancy.byLane.get(nextLaneId) || []) {
          if (e.agentId === this.id) continue
          if (e.s < requiredCenter) blockers.push(e.agentId)
        }
        if (typeof ctx.mergeBlockers === 'function') {
          for (const id of ctx.mergeBlockers(this, nextLaneId)) if (!blockers.includes(id)) blockers.push(id)
        }
        if (blockers.length) {
          blockers.sort()
          this.waitingFor = blockers
          flags.yielding = true
          stopReason = 'rampBlocked'
          const gentleV = idmComfortSpeed(Math.max(0, lineGap + p.minGap - 0.1), p) * 0.9
          v0 = Math.min(v0, gentleV)
          // Vor der Zusammenfuehrung anhalten, bis die Zielspur frei ist:
          // sonst rollen Fahrzeuge von zwei Rampen gleichzeitig in den engen
          // Merge-Bereich und der 3D-Schutz muss eingreifen.
          if (remaining <= rampApproach) {
            const frontToEnd = Math.max(0, remaining - this.length / 2)
            stopGap = Math.min(stopGap, Math.max(0.02, frontToEnd - 3.0))
          }
        }
      }
    }

    // Folgespur-Vordermann (Blick voraus) nur bei freier Fahrt.
    let lookahead = null
    if (edge && edge.kind === 'successor' && nextLane && stopGap === Infinity && !flags.waitingSignal) {
      lookahead = { nextLaneId, remaining }
    }

    this._computeAccel(ctx, v0, stopGap, lookahead)

    // Zustand bestimmen.
    if (this.blockedFlag) {
      this.state = TRAFFIC_STATES.BLOCKED
    } else if (flags.waitingSignal) {
      this.state = TRAFFIC_STATES.WAITING_AT_TRAFFIC_LIGHT
    } else if (flags.yielding) {
      this.state = TRAFFIC_STATES.YIELDING
    } else if (flags.changing) {
      this.state = TRAFFIC_STATES.CHANGING_LANE
    } else if (flags.leavingRamp) {
      this.state = TRAFFIC_STATES.LEAVING_RAMP
    } else if (flags.turning) {
      this.state = TRAFFIC_STATES.TURNING
    } else if (flags.enteringRamp) {
      this.state = TRAFFIC_STATES.ENTERING_RAMP
    } else if (flags.approaching) {
      this.state = TRAFFIC_STATES.APPROACHING_INTERSECTION
    } else {
      this.state = TRAFFIC_STATES.DRIVING
    }
    this.stopReason = stopReason

    // Routenschleife: aktuelle Spur wurde im Zeitfenster bereits befahren.
    // Der letzte Eintrag ist der aktuelle Aufenthalt und wird ausgenommen.
    if (!this.laneChange && this.recentLaneVisits.length >= 2) {
      const last = this.recentLaneVisits[this.recentLaneVisits.length - 1]
      const prior = last && last.laneId === this.laneId
        ? this.recentLaneVisits.slice(0, -1)
        : this.recentLaneVisits
      const loop = detectRouteLoop(prior, this.laneId, time, ctx.options?.routeLoopWindow ?? 30)
      if (loop && typeof ctx.onRouteLoop === 'function') ctx.onRouteLoop(this, loop)
    }
  }

  _applyBlockOverride(flags) {
    if (this.blockedFlag) this.state = TRAFFIC_STATES.BLOCKED
    else if (flags.changing) this.state = TRAFFIC_STATES.CHANGING_LANE
  }

  _holdWithoutRoute(ctx) {
    const p = this.params
    if (this.speed > 0.02) {
      // Komfortabel bis zum Stillstand abbremsen (keine abrupte Bewegung).
      this.accelCommand = -Math.min(p.comfortBrake, this.speed / ctx.dt)
      this.leadVehicleId = null
      this.gapToLead = Infinity
    } else {
      this.accelCommand = 0
      this.speed = 0
    }
    this.state = TRAFFIC_STATES.IDLE
    this.stopReason = 'noRoute'
  }

  // Integrationsphase: Geschwindigkeit, Laengsposition, Spurwechselabschluss,
  // Spurbetritt, Position/Heading. Keine Teleports: Positionen werden aus der
  // Spurgeometrie an der fortgeschriebenen Bogenlaenge berechnet.
  advance(ctx, dt) {
    const p = this.params
    const time = ctx.time
    let lane = ctx.graph.getLane(this.laneId)
    let info = ctx.graph.getLaneInfo(this.laneId)
    if (!lane || !info) return

    if (this.parkingTimer > 0) {
      this.speed = 0
      this.acceleration = 0
      this.braking = 0
      this.parkingElapsed = (this.parkingElapsed || 0) + dt
      this._updatePosition(ctx)
      return
    }

    const vOld = this.speed
    const accel = Number.isFinite(this.accelCommand) ? this.accelCommand : 0
    let vNew = vOld + accel * dt
    if (vNew < 0) vNew = 0
    const vehicleCap = this.maxSpeed !== null ? this.maxSpeed : Math.max(1, ctx.graph.maxSpeedMps || 30)
    if (vNew > vehicleCap) vNew = vehicleCap
    let ds = vNew * dt
    let moved = 0

    // --- Aktiver Spurwechsel ---
    if (this.laneChange) {
      const lc = this.laneChange
      const fromInfo = info
      const maxDs = Math.max(0, fromInfo.length - this.s)
      const step = Math.min(ds, maxDs)
      this.s += step
      lc.progress = Math.min(lc.distance, lc.progress + step)
      moved = step
      if (lc.progress >= lc.distance - 1e-9) {
        const toLane = ctx.graph.getLane(lc.toLaneId)
        const toInfo = ctx.graph.getLaneInfo(lc.toLaneId)
        if (toLane && toInfo) {
          const edge = this.route && this.routeIndex < this.route.edges.length ? this.route.edges[this.routeIndex] : null
          const sNew = Math.min(toInfo.length, lc.toStartS + lc.progress)
          this.s = sNew
          this.laneId = lc.toLaneId
          this.layer = toLane.layer
          this.routeIndex = Math.min(this.routeIndex + 1, this.route ? this.route.laneIds.length - 1 : 0)
          this.laneChange = null
          this.laneChangeCooldown = p.laneChangeCooldown
          this.laneChangeMissed = false
          this.transitionFrom = null
          this.transitionDistance = 0
          this.insideIntersectionId = toLane.isInternal ? toLane.intersectionId : null
          this._rememberLaneVisit(this.laneId, time)
          ctx.emit('laneChangeCompleted', this, { fromLaneId: lc.fromLaneId, toLaneId: lc.toLaneId, edgeId: edge?.id || null })
        }
      }
    } else {
      // --- Normale Laengsbewegung ---
      const route = this.route
      const edge = route && this.routeIndex < route.edges.length ? route.edges[this.routeIndex] : null
      const nextLaneId = route && this.routeIndex + 1 < route.laneIds.length ? route.laneIds[this.routeIndex + 1] : null
      let allowCross = false
      let maxS = info.length
      if (edge && nextLaneId) {
        if (edge.kind === 'laneChange') {
          // Ohne abgeschlossenen Spurwechsel darf die Spur nicht verlassen werden.
          maxS = this._lineCenterStop(info)
          allowCross = false
        } else if (edge.kind === 'successor') {
          const nextLane = ctx.graph.getLane(nextLaneId)
          if (nextLane && nextLane.isInternal && !lane.isInternal) {
            if (this.entryGranted && this.entryPlan && this.entryPlan.intersectionId === nextLane.intersectionId) {
              allowCross = true
            } else {
              maxS = this._lineCenterStop(info)
            }
          } else {
            const nextEdges = ctx.graph.getEdges(nextLaneId)
            const leadsToRamp = nextLane.type === 'ramp' || nextEdges.some(e => e.kind === 'layerTransition')
            const isMerge = (ctx.graph.incomingCount.get(nextLaneId) || 0) > 1
            if (this.stopReason === 'rampBlocked' && (leadsToRamp || isMerge)) {
              maxS = this._lineCenterStop(info)
              allowCross = false
            } else {
              allowCross = true
            }
          }
        } else if (edge.kind === 'layerTransition') {
          if (this.stopReason === 'rampBlocked') {
            maxS = this._lineCenterStop(info)
            allowCross = false
          } else {
            allowCross = true
          }
        }
      } else {
        maxS = info.length
      }
      const sOld = this.s
      let sNew = this.s + ds
      let crossed = false
      // Parkziel auf dieser Spur nicht ueberfahren.
      if (this.destination && this.destination.park && this.destination.laneId === this.laneId) {
        const parkS = Math.min(this.destination.s, info.length)
        if (sNew >= parkS) {
          if (sOld <= parkS) {
            sNew = parkS
            vNew = Math.min(vNew, dt > 0 ? Math.max(0, parkS - sOld) / dt : 0)
          } else {
            sNew = sOld
            vNew = 0
          }
        }
      }
      if (!allowCross && sNew > maxS) {
        sNew = Math.max(this.s, maxS)
        if (sNew >= maxS - 1e-9) vNew = Math.min(vNew, dt > 0 ? Math.max(0, maxS - sOld) / dt : 0)
      }
      if (allowCross && edge && nextLaneId && sNew >= info.length) {
        const oldLane = lane
        const oldLaneId = this.laneId
        const carry = sNew - info.length
        const nextLane = ctx.graph.getLane(nextLaneId)
        const nextInfo = ctx.graph.getLaneInfo(nextLaneId)
        if (nextLane && nextInfo) {
          const endPoint = sampleLaneInfo(info, info.length)
          const startPoint = sampleLaneInfo(nextInfo, 0)
          const gap = Math.hypot(endPoint.x - startPoint.x, endPoint.z - startPoint.z)
          const wasInternal = oldLane.isInternal
          const enteringInternal = nextLane.isInternal
          const oldIntersectionId = oldLane.intersectionId
          // Uebergang speichern (weiche Einblendung, falls Spurenden nicht exakt gleich).
          this.transitionFrom = endPoint
          this.transitionDistance = gap > 0.02 ? Math.max(3.0, Math.min(6.0, gap * 1.6)) : 3.0
          this.routeIndex++
          this.laneId = nextLaneId
          this.layer = nextLane.layer
          const newS = Math.min(nextInfo.length, Math.max(0, carry))
          this.s = newS
          sNew = newS
          crossed = true
          moved = ds
          this.entryGranted = false
          this.entryPlan = null
          this.laneChangeMissed = false
          this._rememberLaneVisit(nextLaneId, time)
          if (edge.kind === 'layerTransition') {
            this.layerTransitions++
            this.rampLeaveTime = ctx.options?.rampLeaveTime ?? 1.8
            ctx.emit('layerTransition', this, { fromLaneId: oldLaneId, toLaneId: nextLaneId, fromLayer: oldLane.layer, toLayer: nextLane.layer })
          }
          if (enteringInternal && !wasInternal) {
            this.insideIntersectionId = nextLane.intersectionId
            ctx.emit('intersectionEntered', this, {
              intersectionId: nextLane.intersectionId,
              fromLaneId: oldLaneId,
              toLaneId: nextLaneId,
              maneuver: edge.maneuver || null,
            })
            if (typeof ctx.onIntersectionEntered === 'function') {
              ctx.onIntersectionEntered(this, oldLaneId, nextLane, edge)
            }
          } else if (enteringInternal && wasInternal) {
            // Interne Fortsetzung (z. B. Kreisverkehr-Ring).
            this.insideIntersectionId = nextLane.intersectionId
          } else if (!enteringInternal && wasInternal) {
            ctx.emit('intersectionExited', this, {
              intersectionId: oldIntersectionId,
              fromLaneId: oldLaneId,
              toLaneId: nextLaneId,
            })
            if (typeof ctx.onIntersectionExited === 'function') {
              ctx.onIntersectionExited(this, oldLaneId, nextLane, edge)
            }
            this.insideIntersectionId = null
          }
        } else {
          sNew = info.length
          vNew = 0
        }
      } else if (sNew > maxS) {
        sNew = maxS
      }
      if (!crossed) {
        if (sNew > info.length) sNew = info.length
        moved = Math.max(0, sNew - sOld)
        this.s = sNew
      }
    }

    // Geschwindigkeit und tatsaechliche Beschleunigung.
    if (this.stopReason === 'parking' && this.s + 1e-9 >= (this.destination ? this.destination.s : Infinity) && moved === 0) {
      vNew = 0
    }
    const actualAccel = dt > 0 ? (vNew - vOld) / dt : 0
    this._prevSpeed = vOld
    this.speed = Math.max(0, vNew)
    this.acceleration = actualAccel
    this.braking = Math.max(0, -actualAccel)
    this.distanceTravelled += moved
    this._updatePosition(ctx)
  }

  _updatePosition(ctx) {
    const graph = ctx.graph
    const prev = this.position
    let pos
    let dirX = 0
    let dirZ = 1
    let layerChanged = false
    if (this.laneChange) {
      const lc = this.laneChange
      const from = sampleLaneInfo(graph.getLaneInfo(lc.fromLaneId), this.s)
      const toInfo = graph.getLaneInfo(lc.toLaneId)
      const sTo = Math.min(this.s, toInfo.length)
      const to = sampleLaneInfo(toInfo, sTo)
      const t = smoothStep(lc.progress / Math.max(0.01, lc.distance))
      pos = lerpPoint(from, to, t)
      dirX = from.dirX + (to.dirX - from.dirX) * t
      dirZ = from.dirZ + (to.dirZ - from.dirZ) * t
    } else {
      const info = graph.getLaneInfo(this.laneId)
      const sample = sampleLaneInfo(info, this.s)
      dirX = sample.dirX
      dirZ = sample.dirZ
      pos = { x: sample.x, y: sample.y ?? 0, z: sample.z }
      if (this.transitionFrom && this.transitionDistance > 0 && this.s < this.transitionDistance) {
        const t = smoothStep(this.s / this.transitionDistance)
        pos = lerpPoint(this.transitionFrom, pos, t)
      }
    }
    // Parkmanoever: seitliches Einschwenken in die Parkbucht waehrend des Parkens.
    if (this.parkingTimer > 0 && this.parkingBay) {
      const bay = this.parkingBay
      const t = smoothStep(Math.min(1, (this.parkingElapsed || 0) / 1.2))
      pos = {
        x: pos.x + ((bay.x ?? pos.x) - pos.x) * t,
        y: (pos.y ?? 0) + (((bay.y ?? pos.y ?? 0)) - (pos.y ?? 0)) * t,
        z: pos.z + ((bay.z ?? pos.z) - pos.z) * t,
      }
      if (Number.isFinite(bay.heading)) this.heading = bay.heading
      this.position = { x: pos.x, y: pos.y, z: pos.z }
      const lane = graph.getLane(this.laneId)
      if (lane) this.layer = lane.layer
      return
    }
    const d = Math.hypot(dirX, dirZ) || 1
    dirX /= d
    dirZ /= d
    const dx = pos.x - (prev?.x ?? pos.x)
    const dz = pos.z - (prev?.z ?? pos.z)
    const movedDist = Math.hypot(dx, dz)
    if (movedDist > 0.03) {
      // Heading aus der tatsaechlichen Bewegungsrichtung (stabiler bei Uebergaengen).
      this.heading = Math.atan2(dx, dz)
    } else if (this.speed > 0.05) {
      this.heading = Math.atan2(dirX, dirZ)
    }
    this.position = { x: pos.x, y: Number.isFinite(pos.y) ? pos.y : 0, z: pos.z }
    const lane = graph.getLane(this.laneId)
    if (lane) this.layer = lane.layer
  }

  // Oeffentliche Zusammenfassung aller Pflichtfelder (fuer Tests und Debug).
  describe() {
    return {
      id: this.id,
      position: { x: this.position.x, y: this.position.y ?? 0, z: this.position.z },
      elevation: this.position.y ?? 0,
      speed: this.speed,
      acceleration: this.acceleration,
      braking: this.braking,
      laneId: this.laneId,
      targetLaneId: this.targetLaneId,
      route: this.route ? [...this.route.laneIds] : [],
      routeIndex: this.routeIndex,
      destination: this.destination ? this.destination.laneId : null,
      state: this.state,
      gapToLead: finiteOr(this.gapToLead, Infinity),
      layer: this.layer,
      s: this.s,
      heading: this.heading,
      leadVehicleId: this.leadVehicleId,
      waitingFor: [...this.waitingFor],
      blockedReason: this.blockedReason,
      blockedBy: [...this.blockedBy],
      laneChange: this.laneChange ? { ...this.laneChange } : null,
      insideIntersectionId: this.insideIntersectionId,
      entryGranted: this.entryGranted,
    }
  }
}

export function createTrafficAgent(def) {
  return new TrafficAgent(def)
}
