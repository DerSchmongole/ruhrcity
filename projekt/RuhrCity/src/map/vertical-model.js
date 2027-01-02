// G0-P1: Reiner Hoehenkern (Vertragsprototyp, nicht verdrahtet).
// Einheitlicher Hoehenvertrag: Legacy-Profile aus startY/endY, Strict-Profile
// aus verticalProfileSpec, stueckweise lineare Auswertung, Steigungen und
// additive Rampenpruefung. Keine Abhaengigkeit zu Lane, ramp-system,
// collision-data, Three.js oder DOM; keine Mutation von Netz oder Spuren.
import { MODES, NUMERIC_TOLERANCE, SCHEMA_VERSIONS } from './design-specs.js'

const VERSION = SCHEMA_VERSIONS.vertical
const ALLOWED_SOURCES = Object.freeze(['explicit', 'legacy-start-end', 'layer-link-adjust', 'template'])
const INTERPOLATION = 'piecewise-linear'
const LEGACY_PROFILES = new WeakSet()
const STRICT_PROFILES = new WeakSet()

function finiteOrNull(value) {
  return typeof value === 'number' && Number.isFinite(value) ? value : null
}

function extractLanes(network) {
  if (network && typeof network.getAllLanes === 'function') return network.getAllLanes()
  if (network && network.lanes && typeof network.lanes.values === 'function') return [...network.lanes.values()]
  throw new TypeError('vertical-model: Netzwerk mit Spuren erforderlich')
}

function extractConnections(network) {
  if (network && typeof network.getAllConnections === 'function') return network.getAllConnections()
  if (network && network.connections && typeof network.connections.values === 'function') return [...network.connections.values()]
  return []
}

function makeDiagnostic(code, laneId, message, fields) {
  return { code, entityType: 'lane', entityId: laneId, message, fields: { ...fields } }
}

function freezeProfile(raw, kind = null) {
  const stations = Object.freeze(raw.stations.map(p => Object.freeze({ s: p.s, y: p.y })))
  const segments = Object.freeze(raw.segments.map(seg => Object.freeze({
    s0: seg.s0, s1: seg.s1, y0: seg.y0, y1: seg.y1, grade: seg.grade,
  })))
  const profile = Object.freeze({
    laneId: raw.laneId,
    version: VERSION,
    stations,
    interpolation: INTERPOLATION,
    startY: raw.startY,
    endY: raw.endY,
    minY: raw.minY,
    maxY: raw.maxY,
    length: raw.length,
    segments,
    source: raw.source,
    resolved: raw.resolved,
  })
  if (kind === 'legacy') LEGACY_PROFILES.add(profile)
  else if (kind === 'strict') STRICT_PROFILES.add(profile)
  return profile
}

function profileFromStations(laneId, stations, length, source, kind) {
  const segments = []
  let minY = stations[0].y
  let maxY = stations[0].y
  for (let i = 1; i < stations.length; i++) {
    const a = stations[i - 1]
    const b = stations[i]
    segments.push({ s0: a.s, s1: b.s, y0: a.y, y1: b.y, grade: (b.y - a.y) / (b.s - a.s) })
    minY = Math.min(minY, b.y)
    maxY = Math.max(maxY, b.y)
  }
  return freezeProfile({
    laneId,
    stations,
    segments,
    startY: stations[0].y,
    endY: stations[stations.length - 1].y,
    minY,
    maxY,
    length,
    source,
    resolved: true,
  }, kind)
}

function unresolvedProfile(laneId, lane, source) {
  return freezeProfile({
    laneId,
    stations: [],
    segments: [],
    startY: finiteOrNull(lane.startY),
    endY: finiteOrNull(lane.endY),
    minY: null,
    maxY: null,
    length: Number.isFinite(lane.length) && lane.length > 0 ? lane.length : null,
    source,
    resolved: false,
  })
}

function buildLegacyProfile(lane, laneId) {
  const length = lane.length
  const startY = lane.startY
  const endY = lane.endY
  if (typeof length !== 'number' || !Number.isFinite(length) || length <= 0) {
    return {
      profile: unresolvedProfile(laneId, lane, 'legacy-start-end'),
      diagnostic: makeDiagnostic('VERTICAL_PROFILE_OUT_OF_RANGE', laneId,
        'Legacy-Profil braucht eine endliche positive Spurlaenge',
        { mode: MODES.LEGACY, field: 'length', length: finiteOrNull(length) }),
    }
  }
  if (typeof startY !== 'number' || !Number.isFinite(startY) ||
      typeof endY !== 'number' || !Number.isFinite(endY)) {
    return {
      profile: unresolvedProfile(laneId, lane, 'legacy-start-end'),
      diagnostic: makeDiagnostic('VERTICAL_PROFILE_MISSING', laneId,
        'Legacy-Profil braucht endliche startY/endY-Werte',
        { mode: MODES.LEGACY, startY: finiteOrNull(startY), endY: finiteOrNull(endY) }),
    }
  }
  const stations = [{ s: 0, y: startY }, { s: length, y: endY }]
  return { profile: profileFromStations(laneId, stations, length, 'legacy-start-end', 'legacy'), diagnostic: null }
}

function buildStrictProfile(lane, laneId) {
  const length = lane.length
  const startY = finiteOrNull(lane.startY)
  const endY = finiteOrNull(lane.endY)
  const spec = lane.verticalProfileSpec
  const specObj = spec && typeof spec === 'object' && !Array.isArray(spec) ? spec : null
  const source = specObj && ALLOWED_SOURCES.includes(specObj.source) ? specObj.source : 'explicit'
  const fail = (code, message, fields) => ({
    profile: unresolvedProfile(laneId, lane, source),
    diagnostic: makeDiagnostic(code, laneId, message, fields),
  })

  if (!specObj || !Array.isArray(specObj.stations)) {
    return fail('VERTICAL_PROFILE_MISSING', 'Strict-Profil ohne verticalProfileSpec/stations',
      { mode: MODES.STRICT, field: 'verticalProfileSpec' })
  }
  if (specObj.version !== VERSION) {
    return fail('VERTICAL_PROFILE_INVALID', 'Unbekannte Profilversion',
      { field: 'version', value: typeof specObj.version === 'string' ? specObj.version : null })
  }
  if (specObj.interpolation !== INTERPOLATION) {
    return fail('VERTICAL_PROFILE_INVALID', 'Nicht unterstuetzte Interpolation',
      { field: 'interpolation', value: typeof specObj.interpolation === 'string' ? specObj.interpolation : null })
  }
  if (specObj.source !== undefined && !ALLOWED_SOURCES.includes(specObj.source)) {
    return fail('VERTICAL_PROFILE_INVALID', 'Unbekannte Profilquelle',
      { field: 'source', value: typeof specObj.source === 'string' ? specObj.source : null })
  }
  if (specObj.verticalCurves !== undefined && !Array.isArray(specObj.verticalCurves)) {
    return fail('VERTICAL_PROFILE_INVALID', 'verticalCurves muss ein Array sein', { field: 'verticalCurves' })
  }
  if (Array.isArray(specObj.verticalCurves) && specObj.verticalCurves.length > 0) {
    return fail('VERTICAL_PROFILE_INVALID', 'Vertikale Kurven sind in G0-P1 nicht unterstuetzt',
      { field: 'verticalCurves', count: specObj.verticalCurves.length })
  }
  if (typeof length !== 'number' || !Number.isFinite(length) || length <= 0) {
    return fail('VERTICAL_PROFILE_OUT_OF_RANGE', 'Strict-Profil braucht eine endliche positive Spurlaenge',
      { field: 'length', length: finiteOrNull(length) })
  }
  if (specObj.stations.length < 2) {
    return fail('VERTICAL_PROFILE_INVALID', 'Mindestens zwei Profilstationen erforderlich',
      { field: 'stations', count: specObj.stations.length })
  }
  const stations = []
  for (let i = 0; i < specObj.stations.length; i++) {
    const p = specObj.stations[i]
    const s = p && typeof p === 'object' ? p.s : undefined
    const y = p && typeof p === 'object' ? p.y : undefined
    if (typeof s !== 'number' || !Number.isFinite(s) || typeof y !== 'number' || !Number.isFinite(y)) {
      return fail('VERTICAL_PROFILE_INVALID', 'Profilstation braucht endliche s/y-Werte',
        { field: 'stations', stationIndex: i, s: finiteOrNull(s), y: finiteOrNull(y) })
    }
    stations.push({ s, y })
  }
  for (let i = 0; i < stations.length; i++) {
    const s = stations[i].s
    if (s < 0 || s > length) {
      return fail('VERTICAL_PROFILE_OUT_OF_RANGE', 'Profilstation liegt ausserhalb [0, length]',
        { stationIndex: i, s, length })
    }
  }
  for (let i = 1; i < stations.length; i++) {
    if (!(stations[i].s > stations[i - 1].s)) {
      return fail('VERTICAL_PROFILE_NON_MONOTONIC', 'Profilstationen muessen streng monoton in s sein',
        { stationIndex: i, sPrev: stations[i - 1].s, sNext: stations[i].s })
    }
  }
  const firstY = stations[0].y
  const lastY = stations[stations.length - 1].y
  if (startY === null || endY === null ||
      Math.abs(startY - firstY) > NUMERIC_TOLERANCE ||
      Math.abs(endY - lastY) > NUMERIC_TOLERANCE) {
    return fail('PROFILE_ENDPOINT_MISMATCH', 'startY/endY weichen von den Profilendpunkten ab',
      { startY, endY, firstStationY: firstY, lastStationY: lastY, tolerance: NUMERIC_TOLERANCE })
  }
  return { profile: profileFromStations(laneId, stations, length, source, 'strict'), diagnostic: null }
}

// Baut das unveraenderliche Hoehenmodell. profiles ist eine Map laneId ->
// eingefrorenes VerticalProfile; Profile und Diagnosen sind JSON-kompatibel.
export function createVerticalModel(network, { mode = MODES.LEGACY } = {}) {
  if (mode !== MODES.LEGACY && mode !== MODES.STRICT) {
    throw new TypeError('createVerticalModel: unbekannter Modus: ' + String(mode))
  }
  const lanes = extractLanes(network)
  const profiles = new Map()
  const diagnostics = []
  for (const lane of lanes) {
    if (!lane || typeof lane !== 'object' || typeof lane.id !== 'string' || !lane.id.trim()) {
      throw new TypeError('createVerticalModel: jede Spur braucht eine nichtleere String-ID')
    }
    if (profiles.has(lane.id)) throw new TypeError('createVerticalModel: doppelte Spur-ID "' + lane.id + '"')
    const built = mode === MODES.LEGACY ? buildLegacyProfile(lane, lane.id) : buildStrictProfile(lane, lane.id)
    profiles.set(lane.id, built.profile)
    if (built.diagnostic) diagnostics.push(Object.freeze(built.diagnostic))
  }
  const frozenDiagnostics = Object.freeze(diagnostics)
  return Object.freeze({
    version: VERSION,
    mode,
    profiles,
    diagnostics: frozenDiagnostics,
    resolved: frozenDiagnostics.length === 0,
  })
}

export function getVerticalProfile(model, laneId) {
  if (!model || !(model.profiles instanceof Map) || typeof laneId !== 'string') return null
  return model.profiles.get(laneId) || null
}

function evaluateStations(stations, length, s) {
  const clamped = Math.max(0, Math.min(length, s))
  if (clamped <= stations[0].s) return stations[0].y
  const last = stations[stations.length - 1]
  if (clamped >= last.s) return last.y
  for (let i = 0; i < stations.length - 1; i++) {
    const a = stations[i]
    const b = stations[i + 1]
    if (clamped <= b.s) {
      if (clamped === a.s) return a.y
      if (clamped === b.s) return b.y
      const t = (clamped - a.s) / (b.s - a.s)
      return a.y + (b.y - a.y) * t
    }
  }
  return last.y
}

function evaluateLegacyLinear(startY, endY, length, s) {
  // Exakt wie Lane.elevationAt: t = clamp(s / len), len = length > 1e-9 ? length : 1.
  const len = length > 1e-9 ? length : 1
  const t = Math.max(0, Math.min(1, s / len))
  return startY + (endY - startY) * t
}

// Legacy-Kurzform nur fuer echte Legacy-Profile: im Legacy-Modus gebaute Profile
// oder externe Rohobjekte mit zwei Stationen genau an 0/length und Werten gleich
// startY/endY. Strict-Profile werden immer stueckweise aus den Stationen
// ausgewertet (AC-10/AC-12), auch bei source 'legacy-start-end'.
function isLegacyProfileShape(profile) {
  if (STRICT_PROFILES.has(profile)) return false
  if (LEGACY_PROFILES.has(profile)) return true
  if (profile.source !== 'legacy-start-end' || profile.resolved !== true) return false
  const length = profile.length
  if (typeof length !== 'number' || !Number.isFinite(length) || length <= 0) return false
  if (typeof profile.startY !== 'number' || !Number.isFinite(profile.startY) ||
      typeof profile.endY !== 'number' || !Number.isFinite(profile.endY)) return false
  const stations = profile.stations
  if (!Array.isArray(stations) || stations.length !== 2) return false
  const a = stations[0]
  const b = stations[1]
  return !!a && !!b && typeof a === 'object' && typeof b === 'object' &&
    a.s === 0 && b.s === length && a.y === profile.startY && b.y === profile.endY
}

function evaluateProfile(profile, s) {
  const length = profile.length
  if (typeof length !== 'number' || !Number.isFinite(length) || length <= 0) return null
  if (isLegacyProfileShape(profile)) {
    return evaluateLegacyLinear(profile.startY, profile.endY, length, s)
  }
  const clamped = Math.max(0, Math.min(length, s))
  const stations = profile.stations
  if (!Array.isArray(stations) || stations.length < 2) return null
  return evaluateStations(stations, length, clamped)
}

function validateStations(stations, length) {
  if (!Array.isArray(stations) || stations.length < 2) return null
  if (typeof length !== 'number' || !Number.isFinite(length) || length <= 0) return null
  const out = []
  for (let i = 0; i < stations.length; i++) {
    const p = stations[i]
    if (!p || typeof p !== 'object') return null
    if (typeof p.s !== 'number' || !Number.isFinite(p.s) || typeof p.y !== 'number' || !Number.isFinite(p.y)) return null
    if (p.s < 0 || p.s > length) return null
    if (i > 0 && !(p.s > out[i - 1].s)) return null
    out.push({ s: p.s, y: p.y })
  }
  return out
}

function gradeFromProfile(profile, s) {
  const length = profile.length
  const segments = profile.segments
  if (typeof length !== 'number' || !Number.isFinite(length) || length <= 0) return null
  if (!Array.isArray(segments) || !segments.length) return null
  const clamped = Math.max(0, Math.min(length, s))
  for (let i = 0; i < segments.length; i++) {
    const seg = segments[i]
    if (clamped < seg.s1) return Number.isFinite(seg.grade) ? seg.grade : null
  }
  const lastGrade = segments[segments.length - 1].grade
  return Number.isFinite(lastGrade) ? lastGrade : null
}

export function getElevationAt(model, laneId, s) {
  if (typeof s !== 'number' || !Number.isFinite(s)) return null
  const profile = getVerticalProfile(model, laneId)
  if (!profile || !profile.resolved) return null
  return evaluateProfile(profile, s)
}

// Steigung des Segments, das s enthaelt. An einer Stuetzstelle gilt das rechts
// liegende Segment, an s = length das letzte Segment. s wird auf [0, length] geklemmt.
export function getGradeAt(model, laneId, s) {
  if (typeof s !== 'number' || !Number.isFinite(s)) return null
  const profile = getVerticalProfile(model, laneId)
  if (!profile || !profile.resolved) return null
  return gradeFromProfile(profile, s)
}

// Reine Auswertung derselben Stationen. Legacy mit startY/endY reproduziert
// Lane.elevationAt exakt. Strict verlangt ein gueltiges verticalProfileSpec.
export function evaluateLaneElevation(laneOrProfile, s, { mode = MODES.LEGACY } = {}) {
  if (mode !== MODES.LEGACY && mode !== MODES.STRICT) {
    throw new TypeError('evaluateLaneElevation: unbekannter Modus: ' + String(mode))
  }
  if (typeof s !== 'number' || !Number.isFinite(s)) return null
  if (!laneOrProfile || typeof laneOrProfile !== 'object') return null

  if (Array.isArray(laneOrProfile.stations)) {
    if (laneOrProfile.resolved === false) return null
    const length = laneOrProfile.length
    if (typeof length !== 'number' || !Number.isFinite(length) || length <= 0) return null
    if (isLegacyProfileShape(laneOrProfile)) {
      return evaluateLegacyLinear(laneOrProfile.startY, laneOrProfile.endY, length, s)
    }
    const stations = validateStations(laneOrProfile.stations, length)
    if (!stations) return null
    return evaluateStations(stations, length, s)
  }

  if (mode === MODES.LEGACY) {
    const length = laneOrProfile.length
    const startY = laneOrProfile.startY
    const endY = laneOrProfile.endY
    if (typeof startY !== 'number' || !Number.isFinite(startY) ||
        typeof endY !== 'number' || !Number.isFinite(endY)) return null
    if (typeof length !== 'number' || !Number.isFinite(length) || length < 0) return null
    return evaluateLegacyLinear(startY, endY, length, s)
  }

  const built = buildStrictProfile(laneOrProfile, typeof laneOrProfile.id === 'string' ? laneOrProfile.id : null)
  if (!built.profile.resolved) return null
  return evaluateProfile(built.profile, s)
}

// Additiver Vertragshelfer fuer AC-13: prueft (nur synthetisch, ohne
// ramp-system.js zu importieren oder RAMP_LIMITS zu aendern) Strict-Segmente
// gegen hardMaxSlope und Successor-/Layer-Uebergaenge gegen maxHeightGap.
// Die Grenzen werden als Parameter uebergeben; Defaults entsprechen den
// dokumentierten RAMP_LIMITS-Werten (0.20 / 0.75 m).
export function validateVerticalRamps(model, network, options = {}) {
  const hardMaxSlope = options.hardMaxSlope ?? 0.20
  const maxHeightGap = options.maxHeightGap ?? 0.75
  if (!model || !(model.profiles instanceof Map)) {
    throw new TypeError('validateVerticalRamps: verticalModel erforderlich')
  }
  if (typeof hardMaxSlope !== 'number' || !Number.isFinite(hardMaxSlope) || hardMaxSlope <= 0) {
    throw new TypeError('validateVerticalRamps: hardMaxSlope muss eine endliche Zahl > 0 sein')
  }
  if (typeof maxHeightGap !== 'number' || !Number.isFinite(maxHeightGap) || maxHeightGap <= 0) {
    throw new TypeError('validateVerticalRamps: maxHeightGap muss eine endliche Zahl > 0 sein')
  }
  const lanes = extractLanes(network)
  const connections = extractConnections(network)
  const issues = []
  const ramps = []

  for (const lane of lanes) {
    if (!lane || typeof lane.id !== 'string') continue
    const profile = model.profiles.get(lane.id) || null
    if (!profile || !profile.resolved) {
      issues.push({
        code: 'UNRESOLVED_PROFILE', laneId: lane.id,
        message: 'Kein aufgeloestes Hoehenprofil fuer ' + lane.id,
      })
      continue
    }
    let maxAbsGrade = 0
    for (let i = 0; i < profile.segments.length; i++) {
      const seg = profile.segments[i]
      const absGrade = Math.abs(seg.grade)
      if (absGrade > maxAbsGrade) maxAbsGrade = absGrade
      if (absGrade > hardMaxSlope + 1e-9) {
        issues.push({
          code: 'SLOPE_TOO_STEEP', laneId: lane.id, segmentIndex: i, slope: absGrade,
          message: 'Steigung ' + (absGrade * 100).toFixed(1) + '% ueber ' + (hardMaxSlope * 100) + '%',
        })
      }
    }
    const rise = profile.endY - profile.startY
    const sloped = Math.abs(rise) > 0.01
    if (sloped) {
      ramps.push({
        laneId: lane.id,
        layer: finiteOrNull(lane.layer),
        length: profile.length,
        startY: profile.startY,
        endY: profile.endY,
        rise,
        slope: maxAbsGrade,
        sloped,
        profileVersion: profile.version,
        maxAbsGrade,
        segments: profile.segments.map(seg => ({ s0: seg.s0, s1: seg.s1, y0: seg.y0, y1: seg.y1, grade: seg.grade })),
      })
    }
  }

  let layerTransitions = 0
  for (const conn of connections) {
    if (!conn || (conn.kind !== 'successor' && conn.kind !== 'layerTransition')) continue
    if (conn.kind === 'layerTransition') layerTransitions++
    const fromProfile = model.profiles.get(conn.fromLaneId) || null
    const toProfile = model.profiles.get(conn.toLaneId) || null
    if (!fromProfile || !toProfile || !fromProfile.resolved || !toProfile.resolved) continue
    const gap = Math.abs(fromProfile.endY - toProfile.startY)
    if (gap > maxHeightGap + 1e-9) {
      issues.push({
        code: 'ELEVATION_DISCONTINUITY',
        connectionId: typeof conn.id === 'string' ? conn.id : null,
        fromLaneId: typeof conn.fromLaneId === 'string' ? conn.fromLaneId : null,
        toLaneId: typeof conn.toLaneId === 'string' ? conn.toLaneId : null,
        gap,
        message: 'Hoehensprung ' + gap.toFixed(2) + ' m an ' + (typeof conn.id === 'string' ? conn.id : conn.fromLaneId + '->' + conn.toLaneId),
      })
    }
  }

  return {
    valid: issues.length === 0,
    issues,
    ramps,
    rampCount: ramps.length,
    layerTransitions,
  }
}
