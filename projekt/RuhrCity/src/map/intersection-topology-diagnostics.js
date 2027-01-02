// Phase 2C-3 WP2-2B/WP2-2C: Schattenklassifizierung, Diagnose und kontrollierte
// Typauswahl der Kreuzungstopologie. Nutzt die reine WP2-1-Funktion
// classifyIntersectionTopology fuer geplante, entspannte und tatsaechlich
// gebaute Zustaende. Die Auswahl beruecksichtigt die Klassifizierung nur dort,
// wo ein Template mit der vorhandenen physischen Arm-/Spurstruktur kompatibel
// ist; ungueltige Kandidaten werden niemals still umbenannt. Es wird keine
// zweite Topologie-Wahrheit auf Road, Lane oder Intersection abgelegt.
import { classifyIntersectionTopology, getTemplate } from './intersection-templates.js'
import { INTERSECTION_TYPES } from './network-types.js'

export const TOPOLOGY_DIAGNOSTICS_VERSION = 'phase2c3-wp2-2c-v1'
export const TOPOLOGY_DIAGNOSTICS_STAGE_ORDER = Object.freeze(['plan', 'postRelax', 'built'])
export const TOPOLOGY_SELECTION_VERSION = 'phase2c3-wp2-2c-selection-v1'
export const TOPOLOGY_SELECTION_MODES = Object.freeze({
  CLASSIFIED_VALID: 'classified_valid',
  CLASSIFIED_ALTERNATIVE: 'classified_alternative',
  INVALID_STRUCTURAL_FALLBACK: 'invalid_structural_fallback',
  EXTERNAL_TEMPLATE: 'external_template',
  UNCLASSIFIED_FALLBACK: 'unclassified_fallback',
  NO_COMPATIBLE_TEMPLATE: 'no_compatible_template',
})
export const TOPOLOGY_SELECTION_MODE_ORDER = Object.freeze([
  TOPOLOGY_SELECTION_MODES.CLASSIFIED_VALID,
  TOPOLOGY_SELECTION_MODES.CLASSIFIED_ALTERNATIVE,
  TOPOLOGY_SELECTION_MODES.INVALID_STRUCTURAL_FALLBACK,
  TOPOLOGY_SELECTION_MODES.EXTERNAL_TEMPLATE,
  TOPOLOGY_SELECTION_MODES.UNCLASSIFIED_FALLBACK,
  TOPOLOGY_SELECTION_MODES.NO_COMPATIBLE_TEMPLATE,
])
export const CANONICAL_TOPOLOGY_TEMPLATES = Object.freeze([
  INTERSECTION_TYPES.T_JUNCTION,
  INTERSECTION_TYPES.FOUR_WAY,
  INTERSECTION_TYPES.MULTI_WAY,
])
export const EXTERNAL_INTERSECTION_TEMPLATES = Object.freeze([
  INTERSECTION_TYPES.ROUNDABOUT,
  INTERSECTION_TYPES.LARGE,
  INTERSECTION_TYPES.MULTI_TURN,
  INTERSECTION_TYPES.RAMP_JUNCTION,
])

const ANGLE_CHANGE_EPSILON_DEG = 0.0001
const TOP_DETAIL_LIMIT = 25

const round4 = value => (Number.isFinite(value) ? Math.round(value * 10000) / 10000 : null)
const normAngleDeg = value => {
  let d = value % 360
  if (d < 0) d += 360
  return d
}
const errorMessage = error => String(error && error.message ? error.message : error)
const compareText = (a, b) => {
  const aa = String(a ?? '')
  const bb = String(b ?? '')
  return aa < bb ? -1 : aa > bb ? 1 : 0
}
const compareNodeIds = (a, b) => compareText(a, b)

export function isCanonicalTopologyTemplate(value) {
  return CANONICAL_TOPOLOGY_TEMPLATES.includes(value)
}

export function isExternalIntersectionTemplate(value) {
  return EXTERNAL_INTERSECTION_TEMPLATES.includes(value)
}

export function topologyTemplateStatus(value) {
  if (isCanonicalTopologyTemplate(value)) return 'canonical'
  if (isExternalIntersectionTemplate(value)) return 'external'
  return 'other'
}

export function angularDeltaDeg(a, b) {
  if (!Number.isFinite(a) || !Number.isFinite(b)) return null
  let delta = Math.abs(a - b) % 360
  if (delta > 180) delta = 360 - delta
  return round4(delta)
}

export function createEmptyTopologyDiagnostics() {
  return {
    version: TOPOLOGY_DIAGNOSTICS_VERSION,
    stageOrder: [...TOPOLOGY_DIAGNOSTICS_STAGE_ORDER],
    plan: [],
    postRelax: [],
    built: [],
    selection: null,
    comparison: null,
    summary: null,
  }
}

function ensureTopologyDiagnostics(ctx) {
  if (!ctx || typeof ctx !== 'object') throw new Error('Topologie-Diagnose: Kontext fehlt.')
  if (!ctx.topologyDiagnostics || ctx.topologyDiagnostics.version !== TOPOLOGY_DIAGNOSTICS_VERSION) {
    ctx.topologyDiagnostics = createEmptyTopologyDiagnostics()
  }
  return ctx.topologyDiagnostics
}

// Reiner Diagnoseadapter: liest Knoten, angeschlossene Strassen, Spuren und
// Hierarchie und liefert frische, flache Armobjekte. Keine Referenz auf Road,
// Lane oder Lane-Listen wird nach aussen weitergegeben.
export function collectNodeTopologyArms(network, nodeId) {
  if (!network || typeof network.getNode !== 'function' || typeof network.getConnectedRoads !== 'function') {
    throw new Error('Topologie-Diagnose: Netzwerk fehlt.')
  }
  const laneManager = network.laneManager
  if (!laneManager || typeof laneManager.getIncomingLanes !== 'function' || typeof laneManager.getOutgoingLanes !== 'function') {
    throw new Error('Topologie-Diagnose: Lane-Manager fehlt.')
  }
  const node = network.getNode(nodeId)
  if (!node) throw new Error('Topologie-Diagnose: Knoten "' + nodeId + '" existiert nicht.')
  const arms = []
  for (const road of network.getConnectedRoads(nodeId)) {
    const atStart = road.startNodeId === nodeId
    const atEnd = road.endNodeId === nodeId
    if (!atStart && !atEnd) continue
    if (atStart && atEnd) throw new Error('Topologie-Diagnose: Strasse "' + road.id + '" endet zweimal am selben Knoten.')
    const end = atStart ? 'start' : 'end'
    const other = atStart ? road.end : road.start
    const dx = Number(other && other.x) - Number(node.x)
    const dz = Number(other && other.z) - Number(node.z)
    const length = Math.hypot(dx, dz)
    const hasDirection = Number.isFinite(length) && length > 1e-12
    const armDir = hasDirection ? { x: dx / length, z: dz / length } : { x: 0, z: 0 }
    const angleDeg = hasDirection ? normAngleDeg(Math.atan2(dz, dx) * 180 / Math.PI) : null
    const incoming = laneManager.getIncomingLanes(road, end) || []
    const outgoing = laneManager.getOutgoingLanes(road, end) || []
    arms.push({
      roadId: String(road.id),
      end,
      armDir,
      angleDeg,
      incomingLaneIds: incoming.map(lane => String(lane.id)),
      outgoingLaneIds: outgoing.map(lane => String(lane.id)),
      hierarchy: typeof road.hierarchy === 'string' ? road.hierarchy : null,
    })
  }
  arms.sort((a, b) => {
    const aa = a.angleDeg === null ? Infinity : a.angleDeg
    const bb = b.angleDeg === null ? Infinity : b.angleDeg
    if (aa !== bb) return aa - bb
    return compareText(a.roadId, b.roadId)
  })
  return arms
}

export function classifyNodeTopology(network, nodeId, options = {}) {
  const arms = collectNodeTopologyArms(network, nodeId)
  return classifyIntersectionTopology({ nodeId, arms }, options)
}

// Schattenaufruf direkt auf den tatsaechlich gebauten Intersection-Ansichten.
export function classifyBuiltIntersection(intersection, roads = []) {
  if (!intersection || typeof intersection !== 'object') {
    throw new Error('Topologie-Diagnose: Intersection fehlt.')
  }
  return classifyIntersectionTopology(intersection, { roads })
}

// Strukturelle Kompatibilitaet eines Templates mit der vorhandenen physischen
// Arm-/Spurstruktur. Die Pruefung entspricht den Regeln des IntersectionManager
// (_validateArms): Armbereich sowie Mindestspuren pro vorhandenem Arm.
export function isTemplateStructurallyCompatible(type, arms = []) {
  const template = getTemplate(type)
  if (!template || !Array.isArray(template.arms)) return false
  const list = Array.isArray(arms) ? arms : []
  const [minArms, maxArms] = template.arms
  if (list.length < minArms || list.length > maxArms) return false
  let totalIncoming = 0
  let totalOutgoing = 0
  for (const arm of list) {
    const incoming = arm && Number.isFinite(arm.incomingLaneCount) ? Math.max(0, Math.trunc(arm.incomingLaneCount)) : 0
    const outgoing = arm && Number.isFinite(arm.outgoingLaneCount) ? Math.max(0, Math.trunc(arm.outgoingLaneCount)) : 0
    if (incoming > 0 && incoming < template.minLanesIncoming) return false
    if (outgoing > 0 && outgoing < template.minLanesOutgoing) return false
    totalIncoming += incoming
    totalOutgoing += outgoing
  }
  return totalIncoming > 0 && totalOutgoing > 0
}

export function getCompatibleCanonicalTopologyTemplates(classification) {
  const arms = classification && Array.isArray(classification.arms) ? classification.arms : []
  return CANONICAL_TOPOLOGY_TEMPLATES.filter(type => isTemplateStructurallyCompatible(type, arms))
}

function cloneSelectionDecision(selection) {
  if (!selection || typeof selection !== 'object') return null
  const copy = {
    ...selection,
    compatibleCanonicalTemplates: Array.isArray(selection.compatibleCanonicalTemplates) ? [...selection.compatibleCanonicalTemplates] : [],
  }
  if (selection.preFallback) copy.preFallback = { ...selection.preFallback }
  if (selection.selectedPreFallback) copy.selectedPreFallback = { ...selection.selectedPreFallback }
  return copy
}

// Deterministische Auswahlentscheidung fuer einen Kandidaten. Externe
// Sondertypen (Roundabout, large/turn, Ramp) bleiben unveraendert extern.
// Kanonische Typen werden nur gewaehlt, wenn die WP2-1-Klassifizierung sie
// zulaesst und das Template physisch kompatibel ist. Ungueltige Kandidaten
// fallen ausschliesslich auf ein strukturell kompatibles Template zurueck und
// werden dabei ausdruecklich als ungueltig markiert (keine stille Umbenennung).
export function decideTopologyTemplateSelection(classification, options = {}) {
  const proposedType = options.proposedType ?? null
  const fallbackType = options.fallbackType ?? proposedType
  const preFallback = options.preFallback && typeof options.preFallback === 'object' ? { ...options.preFallback } : null
  const classificationError = options.classificationError ? errorMessage(options.classificationError) : null
  // Fuer unklassifizierte Faelle kann der Aufrufer die physischen Arme
  // mitgeben, damit der Rueckfall nur auf ein kompatibles Template zeigt.
  const selectionArms = Array.isArray(options.arms)
    ? options.arms
    : classification && Array.isArray(classification.arms)
      ? classification.arms
      : null
  const compatible = selectionArms ? getCompatibleCanonicalTopologyTemplates({ arms: selectionArms }) : []
  const structuralFallback = compatible.includes(proposedType)
    ? proposedType
    : compatible.includes(fallbackType)
      ? fallbackType
      : compatible[0] || null
  const base = {
    version: TOPOLOGY_SELECTION_VERSION,
    proposedType,
    fallbackType,
    preFallback,
    classificationAvailable: !!classification,
    classificationTopologyClass: classification && classification.topologyClass ? classification.topologyClass : null,
    classificationEligible: !!(classification && classification.eligible),
    classificationRejectionReason: classification && classification.rejectionReason ? classification.rejectionReason : null,
    classificationError,
    compatibleCanonicalTemplates: compatible,
    selectedType: proposedType,
    selectedFallbackType: fallbackType,
    selectedPreFallback: preFallback,
  }
  if (!proposedType) {
    return {
      ...base,
      mode: TOPOLOGY_SELECTION_MODES.NO_COMPATIBLE_TEMPLATE,
      reason: 'Kein vorgeschlagener Kreuzungstyp vorhanden.',
    }
  }
  if (isExternalIntersectionTemplate(proposedType)) {
    return {
      ...base,
      mode: TOPOLOGY_SELECTION_MODES.EXTERNAL_TEMPLATE,
      reason: 'Externes Template bleibt unveraendert; WP2-1 klassifiziert nur kanonische Topologien.',
    }
  }
  if (!classification) {
    // Ohne Klassifizierung gibt es keine belastbare Eignungsgrundlage. Sind
    // die physischen Arme bekannt, wird nur auf ein strukturell kompatibles
    // Template zurueckgefallen; ohne Armdaten bleibt der bestehende Vorschlag
    // unveraendert als ausdruecklicher Fallback erhalten (keine stille
    // Umbenennung, keine ungepruefte Typänderung).
    if (structuralFallback) {
      const keepProposed = structuralFallback === proposedType
      return {
        ...base,
        mode: TOPOLOGY_SELECTION_MODES.UNCLASSIFIED_FALLBACK,
        selectedType: structuralFallback,
        selectedFallbackType: keepProposed ? fallbackType : structuralFallback,
        selectedPreFallback: keepProposed ? preFallback : null,
        reason: keepProposed
          ? 'Klassifizierung nicht verfuegbar; Vorschlag ist physisch kompatibel und bleibt als ausdruecklicher Fallback erhalten.'
          : 'Klassifizierung nicht verfuegbar; Vorschlag ist physisch nicht kompatibel, kompatibles Template wird als ausdruecklicher Fallback gewaehlt.',
      }
    }
    return {
      ...base,
      mode: TOPOLOGY_SELECTION_MODES.UNCLASSIFIED_FALLBACK,
      reason: 'Klassifizierung nicht verfuegbar; ohne Armangaben bleibt der bestehende Vorschlag als ausdruecklicher Fallback erhalten.',
    }
  }
  const eligibleCanonical = classification && Array.isArray(classification.eligibleTemplates)
    ? classification.eligibleTemplates.filter(type => isCanonicalTopologyTemplate(type))
    : []
  const eligibleCompatible = compatible.filter(type => eligibleCanonical.includes(type))
  if (eligibleCompatible.includes(proposedType)) {
    return {
      ...base,
      mode: TOPOLOGY_SELECTION_MODES.CLASSIFIED_VALID,
      selectedType: proposedType,
      selectedFallbackType: fallbackType,
      selectedPreFallback: preFallback,
      reason: 'Vorgeschlagenes kanonisches Template ist klassifiziert und strukturell kompatibel.',
    }
  }
  if (eligibleCompatible.length > 0) {
    const selectedType = eligibleCompatible[0]
    return {
      ...base,
      mode: TOPOLOGY_SELECTION_MODES.CLASSIFIED_ALTERNATIVE,
      selectedType,
      selectedFallbackType: selectedType,
      selectedPreFallback: null,
      reason: 'Klassifizierung waehlt ein kompatibles kanonisches Template statt des Vorschlags.',
    }
  }
  if (structuralFallback) {
    const keepProposed = structuralFallback === proposedType
    return {
      ...base,
      mode: TOPOLOGY_SELECTION_MODES.INVALID_STRUCTURAL_FALLBACK,
      selectedType: structuralFallback,
      selectedFallbackType: keepProposed ? fallbackType : structuralFallback,
      selectedPreFallback: keepProposed ? preFallback : null,
      reason: 'Klassifizierung nicht zulaessig; strukturell kompatibles Template bleibt als ausdruecklicher Fallback erhalten.',
    }
  }
  return {
    ...base,
    mode: TOPOLOGY_SELECTION_MODES.NO_COMPATIBLE_TEMPLATE,
    selectedType: proposedType,
    selectedFallbackType: fallbackType,
    selectedPreFallback: preFallback,
    reason: 'Kein strukturell kompatibles kanonisches Template gefunden; Vorschlag bleibt unveraendert.',
  }
}

// Wendet eine Auswahlentscheidung auf einen Planeintrag an. Bei unveraendertem
// Typ bleiben requested/fallback/preFallback bytegleich; die Entscheidung wird
// nur als reine Metadaten angehaengt.
export function applyPlannedTopologySelection(entry, planRecord) {
  if (!entry || typeof entry !== 'object') return entry
  const classification = planRecord && planRecord.classification ? planRecord.classification : null
  const decision = decideTopologyTemplateSelection(classification, {
    proposedType: entry.requested,
    fallbackType: entry.fallback,
    preFallback: entry.preFallback,
    arms: planRecord && Array.isArray(planRecord.arms) ? planRecord.arms : undefined,
    classificationError: planRecord ? planRecord.diagnosticError : null,
  })
  const next = { ...entry, selection: cloneSelectionDecision(decision) }
  if (decision.selectedType && decision.selectedType !== entry.requested) {
    next.requested = decision.selectedType
    next.fallback = decision.selectedFallbackType || decision.selectedType
    if (decision.selectedPreFallback) next.preFallback = { ...decision.selectedPreFallback }
    else delete next.preFallback
  }
  return next
}

function makeNodeStageRecord(network, nodeId) {
  const id = nodeId === null || nodeId === undefined ? null : String(nodeId)
  if (id === null) {
    return { nodeId: null, classification: null, diagnosticError: 'Knoten-ID fehlt.' }
  }
  try {
    return { nodeId: id, classification: classifyNodeTopology(network, id), diagnosticError: null }
  } catch (error) {
    return { nodeId: id, classification: null, diagnosticError: errorMessage(error) }
  }
}

function sortRecordsByNodeId(records) {
  return records.sort((a, b) => compareNodeIds(a.nodeId, b.nodeId))
}

// Schattenlauf vor der Planung: alle Kandidaten mit mindestens drei Strassen.
export function capturePlannedTopologyDiagnostics(ctx, candidates = []) {
  const diag = ensureTopologyDiagnostics(ctx)
  const records = []
  for (const candidate of Array.isArray(candidates) ? candidates : []) {
    const nodeId = candidate && candidate.node && candidate.node.id !== undefined
      ? candidate.node.id
      : candidate && candidate.nodeId !== undefined
        ? candidate.nodeId
        : null
    records.push({
      ...makeNodeStageRecord(ctx.network, nodeId),
      inPlan: false,
      requestedType: null,
      templateStatus: null,
      fallbackType: null,
      preFallback: null,
      selectionMode: null,
      selection: null,
    })
  }
  diag.plan = sortRecordsByNodeId(records)
  diag.postRelax = []
  diag.built = []
  diag.selection = null
  diag.comparison = null
  diag.summary = null
  return diag
}

// Ordnet den Diagnoseeintraegen nur die bestehenden Planungsmetadaten zu.
// Der Plan selbst wird weder gelesen-modifiziert noch umsortiert.
export function annotatePlannedTopologyDiagnostics(ctx, plan = []) {
  const diag = ensureTopologyDiagnostics(ctx)
  const planByNode = new Map()
  for (const entry of Array.isArray(plan) ? plan : []) {
    if (!entry || entry.nodeId === undefined || entry.nodeId === null) continue
    planByNode.set(String(entry.nodeId), entry)
  }
  for (const record of diag.plan) {
    const entry = planByNode.get(String(record.nodeId)) || null
    record.inPlan = !!entry
    record.requestedType = entry ? entry.requested ?? null : null
    record.templateStatus = entry ? topologyTemplateStatus(entry.requested) : null
    record.fallbackType = entry && entry.fallback !== undefined ? entry.fallback : null
    record.preFallback = entry && entry.preFallback ? { ...entry.preFallback } : null
    record.selectionMode = entry && entry.selection && entry.selection.mode ? entry.selection.mode : null
    record.selection = entry && entry.selection ? cloneSelectionDecision(entry.selection) : null
  }
  diag.selection = summarizeTopologySelection(diag.plan)
  return diag
}

// Schattenlauf nach relaxJunctionSpacing(): nur die geplanten Knoten, aus dem
// dann aktuellen Strassennetz (verschobene Knotenkoordinaten, gleiche Kanten).
export function capturePostRelaxTopologyDiagnostics(ctx, plan = []) {
  const diag = ensureTopologyDiagnostics(ctx)
  const records = []
  for (const entry of Array.isArray(plan) ? plan : []) {
    if (!entry || entry.nodeId === undefined || entry.nodeId === null) continue
    records.push(makeNodeStageRecord(ctx.network, entry.nodeId))
  }
  diag.postRelax = sortRecordsByNodeId(records)
  diag.built = []
  diag.comparison = null
  diag.summary = null
  return diag
}

// Schattenlauf auf den tatsaechlich gebauten Kreuzungen. Die Arme stammen aus
// Intersection.approaches; die Hierarchie wird rein lesend ueber die Roads
// aufgeloest. Der tatsaechliche Typ bleibt unveraendert.
export function captureBuiltTopologyDiagnostics(ctx, network = ctx && ctx.network) {
  const diag = ensureTopologyDiagnostics(ctx)
  if (!network || typeof network.getAllIntersections !== 'function') {
    diag.built = []
    diag.comparison = null
    diag.summary = null
    return diag
  }
  const planByNode = new Map((diag.plan || []).map(record => [String(record.nodeId), record]))
  const eventsByNode = new Map()
  const fallbackEvents = Array.isArray(ctx.templateFallbacks) ? ctx.templateFallbacks : []
  for (let index = 0; index < fallbackEvents.length; index++) {
    const event = fallbackEvents[index]
    if (!event || event.nodeId === undefined || event.nodeId === null) continue
    const key = String(event.nodeId)
    if (!eventsByNode.has(key)) eventsByNode.set(key, [])
    eventsByNode.get(key).push({ index, nodeId: key, requested: event.requested ?? null, used: event.used ?? null, reason: event.reason ?? null })
  }
  const roads = network.getAllRoads()
  const intersections = network.getAllIntersections().slice().sort((a, b) => compareText(a.id, b.id))
  const records = []
  for (const intersection of intersections) {
    const ixId = intersection.id === undefined || intersection.id === null ? null : String(intersection.id)
    const nodeId = intersection.nodeId === undefined || intersection.nodeId === null ? null : String(intersection.nodeId)
    const planRecord = nodeId === null ? null : (planByNode.get(nodeId) || null)
    const approaches = Array.isArray(intersection.approaches) ? intersection.approaches : []
    const record = {
      ixId,
      nodeId,
      actualType: intersection.type ?? null,
      templateStatus: topologyTemplateStatus(intersection.type),
      inPlan: !!(planRecord && planRecord.inPlan),
      requestedType: planRecord && planRecord.inPlan ? planRecord.requestedType : null,
      plannedFallbackType: planRecord && planRecord.inPlan ? planRecord.fallbackType : null,
      preFallback: planRecord && planRecord.preFallback ? { ...planRecord.preFallback } : null,
      approachCount: approaches.length,
      approachRoadIds: approaches.map(approach => String(approach.roadId)).sort(compareText),
      fallbackEvents: (eventsByNode.get(nodeId) || []).map(event => ({ ...event })),
      classification: null,
      diagnosticError: null,
    }
    try {
      record.classification = classifyBuiltIntersection(intersection, roads)
    } catch (error) {
      record.diagnosticError = errorMessage(error)
    }
    records.push(record)
  }
  diag.built = records
  diag.comparison = null
  diag.summary = null
  return diag
}

function classificationSummary(record) {
  const cls = record && record.classification ? record.classification : null
  return {
    topologyClass: cls ? cls.topologyClass : null,
    eligible: cls ? cls.eligible : null,
    eligibleTemplates: cls && Array.isArray(cls.eligibleTemplates) ? [...cls.eligibleTemplates] : [],
    rejectionReason: cls ? cls.rejectionReason : null,
    armCount: cls ? cls.armCount : null,
    bidirectionalArmCount: cls ? cls.bidirectionalArmCount : null,
    incomingLaneCount: cls ? cls.incomingLaneCount : null,
    outgoingLaneCount: cls ? cls.outgoingLaneCount : null,
    minArmGapDeg: cls ? cls.minArmGapDeg : null,
    maxArmGapDeg: cls ? cls.maxArmGapDeg : null,
    diagnosticError: record && record.diagnosticError ? record.diagnosticError : null,
  }
}

function canonicalArm(arm) {
  return {
    roadId: arm.roadId ?? null,
    angleDeg: arm.angleDeg ?? null,
    incomingLaneCount: arm.incomingLaneCount ?? null,
    outgoingLaneCount: arm.outgoingLaneCount ?? null,
    bidirectional: !!arm.bidirectional,
    oneWayKind: arm.oneWayKind ?? null,
    hierarchy: arm.hierarchy ?? null,
  }
}

function armKey(arm) {
  if (arm.roadId !== null && arm.roadId !== undefined) return String(arm.roadId)
  return '@' + (arm.angleDeg === null || arm.angleDeg === undefined ? 'null' : String(arm.angleDeg))
}

function fullClassificationView(record) {
  const cls = record && record.classification ? record.classification : null
  return {
    ...classificationSummary(record),
    arms: cls && Array.isArray(cls.arms) ? cls.arms.map(canonicalArm) : [],
  }
}

function rejectionDetail(record) {
  const cls = record && record.classification ? record.classification : null
  const arms = cls && Array.isArray(cls.arms) ? cls.arms : []
  return {
    nodeId: record ? record.nodeId ?? null : null,
    ixId: record && record.ixId !== undefined ? record.ixId : null,
    actualType: record && record.actualType !== undefined ? record.actualType : null,
    requestedType: record && record.requestedType !== undefined ? record.requestedType : null,
    topologyClass: cls ? cls.topologyClass : null,
    eligible: cls ? cls.eligible : false,
    eligibleTemplates: cls && Array.isArray(cls.eligibleTemplates) ? [...cls.eligibleTemplates] : [],
    rejectionReason: cls ? cls.rejectionReason : (record && record.diagnosticError ? 'DIAGNOSTIC_ERROR' : 'MISSING_CLASSIFICATION'),
    rejectionMessage: cls ? cls.rejectionMessage : (record && record.diagnosticError ? record.diagnosticError : null),
    armCount: cls ? cls.armCount : (record && record.approachCount !== undefined ? record.approachCount : null),
    oneWayArms: arms.filter(arm => !arm.bidirectional).map(arm => ({
      roadId: arm.roadId ?? null,
      angleDeg: arm.angleDeg ?? null,
      oneWayKind: arm.oneWayKind ?? null,
      incomingLaneCount: arm.incomingLaneCount ?? null,
      outgoingLaneCount: arm.outgoingLaneCount ?? null,
    })),
    diagnosticError: record && record.diagnosticError ? record.diagnosticError : null,
  }
}

function compareAngleDeltas(beforeClass, afterClass) {
  const beforeArms = new Map((Array.isArray(beforeClass && beforeClass.arms) ? beforeClass.arms : []).map(arm => [armKey(arm), arm]))
  const afterArms = new Map((Array.isArray(afterClass && afterClass.arms) ? afterClass.arms : []).map(arm => [armKey(arm), arm]))
  const missingArms = []
  const addedArms = []
  const deltas = []
  let comparable = 0
  let missingAngles = 0
  const sharedKeys = [...beforeArms.keys()].filter(key => afterArms.has(key)).sort(compareText)
  for (const key of sharedKeys) {
    const beforeArm = beforeArms.get(key)
    const afterArm = afterArms.get(key)
    const delta = angularDeltaDeg(beforeArm.angleDeg, afterArm.angleDeg)
    if (delta === null) missingAngles++
    else {
      comparable++
      if (delta > ANGLE_CHANGE_EPSILON_DEG) {
        deltas.push({
          roadId: beforeArm.roadId ?? null,
          beforeAngleDeg: beforeArm.angleDeg ?? null,
          afterAngleDeg: afterArm.angleDeg ?? null,
          deltaDeg: delta,
        })
      }
    }
  }
  for (const key of [...beforeArms.keys()].sort(compareText)) {
    if (!afterArms.has(key)) missingArms.push(beforeArms.get(key).roadId ?? null)
  }
  for (const key of [...afterArms.keys()].sort(compareText)) {
    if (!beforeArms.has(key)) addedArms.push(afterArms.get(key).roadId ?? null)
  }
  const allDeltas = sharedKeys.map(key => {
    const beforeArm = beforeArms.get(key)
    const afterArm = afterArms.get(key)
    return {
      roadId: beforeArm.roadId ?? null,
      beforeAngleDeg: beforeArm.angleDeg ?? null,
      afterAngleDeg: afterArm.angleDeg ?? null,
      deltaDeg: angularDeltaDeg(beforeArm.angleDeg, afterArm.angleDeg),
    }
  })
  const maxAngleDeltaDeg = deltas.reduce((max, item) => Math.max(max, item.deltaDeg), 0)
  return { missingArms, addedArms, deltas, allDeltas, comparable, missingAngles, maxAngleDeltaDeg }
}

function compareArmAttributes(beforeClass, afterClass) {
  const beforeArms = new Map((Array.isArray(beforeClass && beforeClass.arms) ? beforeClass.arms : []).map(arm => [armKey(arm), arm]))
  const afterArms = new Map((Array.isArray(afterClass && afterClass.arms) ? afterClass.arms : []).map(arm => [armKey(arm), arm]))
  const laneCountChanges = []
  const hierarchyChanges = []
  for (const key of [...beforeArms.keys()].filter(key => afterArms.has(key)).sort(compareText)) {
    const beforeArm = beforeArms.get(key)
    const afterArm = afterArms.get(key)
    const fields = []
    for (const field of ['incomingLaneCount', 'outgoingLaneCount', 'bidirectional', 'oneWayKind']) {
      if ((beforeArm[field] ?? null) !== (afterArm[field] ?? null)) fields.push(field)
    }
    if (fields.length) {
      laneCountChanges.push({
        roadId: beforeArm.roadId ?? null,
        before: { incomingLaneCount: beforeArm.incomingLaneCount ?? null, outgoingLaneCount: beforeArm.outgoingLaneCount ?? null, bidirectional: !!beforeArm.bidirectional, oneWayKind: beforeArm.oneWayKind ?? null },
        after: { incomingLaneCount: afterArm.incomingLaneCount ?? null, outgoingLaneCount: afterArm.outgoingLaneCount ?? null, bidirectional: !!afterArm.bidirectional, oneWayKind: afterArm.oneWayKind ?? null },
        fields,
      })
    }
    if ((beforeArm.hierarchy ?? null) !== (afterArm.hierarchy ?? null)) {
      hierarchyChanges.push({ roadId: beforeArm.roadId ?? null, before: beforeArm.hierarchy ?? null, after: afterArm.hierarchy ?? null })
    }
  }
  return { laneCountChanges, hierarchyChanges }
}

export function compareTopologyStageRecords(beforeRecords = [], afterRecords = [], labels = {}) {
  const beforeStage = labels.beforeStage || 'before'
  const afterStage = labels.afterStage || 'after'
  const beforeMap = new Map((Array.isArray(beforeRecords) ? beforeRecords : []).filter(r => r && r.nodeId != null).map(r => [String(r.nodeId), r]))
  const afterMap = new Map((Array.isArray(afterRecords) ? afterRecords : []).filter(r => r && r.nodeId != null).map(r => [String(r.nodeId), r]))
  const allIds = [...new Set([...beforeMap.keys(), ...afterMap.keys()])].sort(compareNodeIds)
  const missingNodes = []
  const addedNodes = []
  const missingArms = []
  const addedArms = []
  const laneCountChanges = []
  const hierarchyChanges = []
  const topologyClassChanges = []
  const eligibilityChanges = []
  const multiWayComparisons = []
  const topChanges = []
  let nodesWithAngleChange = 0
  let nodesWithArmSetChange = 0
  let sharedArms = 0
  let comparableArms = 0
  let missingAngles = 0
  let changedArms = 0
  let maxAngleDeltaDeg = 0
  let maxNodeDeltaSum = 0
  let nodesWithAngleData = 0
  for (const nodeId of allIds) {
    const before = beforeMap.get(nodeId) || null
    const after = afterMap.get(nodeId) || null
    if (!before) {
      addedNodes.push(nodeId)
      continue
    }
    if (!after) {
      missingNodes.push(nodeId)
      continue
    }
    const beforeView = classificationSummary(before)
    const afterView = classificationSummary(after)
    const beforeCls = before.classification || null
    const afterCls = after.classification || null
    const angles = compareAngleDeltas(beforeCls, afterCls)
    const attrs = compareArmAttributes(beforeCls, afterCls)
    sharedArms += angles.comparable + angles.missingAngles
    comparableArms += angles.comparable
    missingAngles += angles.missingAngles
    changedArms += angles.deltas.length
    maxAngleDeltaDeg = Math.max(maxAngleDeltaDeg, angles.maxAngleDeltaDeg)
    if (angles.comparable > 0) {
      nodesWithAngleData++
      maxNodeDeltaSum += angles.maxAngleDeltaDeg
    }
    if (angles.deltas.length > 0) {
      nodesWithAngleChange++
      topChanges.push({
        nodeId,
        maxAngleDeltaDeg: angles.maxAngleDeltaDeg,
        armCountBefore: beforeView.armCount,
        armCountAfter: afterView.armCount,
        angleDeltas: angles.deltas.map(item => ({ ...item })),
      })
    }
    const armSetChanged = angles.missingArms.length > 0 || angles.addedArms.length > 0
    if (armSetChanged) {
      nodesWithArmSetChange++
      missingArms.push({ nodeId, roadIds: [...angles.missingArms] })
      addedArms.push({ nodeId, roadIds: [...angles.addedArms] })
    }
    if (attrs.laneCountChanges.length) {
      for (const change of attrs.laneCountChanges) laneCountChanges.push({ nodeId, ...change })
    }
    if (attrs.hierarchyChanges.length) {
      for (const change of attrs.hierarchyChanges) hierarchyChanges.push({ nodeId, ...change })
    }
    const classChanged = beforeView.topologyClass !== afterView.topologyClass
    const eligibilityChanged = beforeView.eligible !== afterView.eligible ||
      beforeView.rejectionReason !== afterView.rejectionReason ||
      beforeView.eligibleTemplates.join('|') !== afterView.eligibleTemplates.join('|')
    if (classChanged) {
      topologyClassChanges.push({
        nodeId,
        before: { topologyClass: beforeView.topologyClass, eligible: beforeView.eligible, rejectionReason: beforeView.rejectionReason, armCount: beforeView.armCount },
        after: { topologyClass: afterView.topologyClass, eligible: afterView.eligible, rejectionReason: afterView.rejectionReason, armCount: afterView.armCount },
      })
    }
    if (eligibilityChanged) {
      eligibilityChanges.push({
        nodeId,
        before: {
          topologyClass: beforeView.topologyClass,
          eligible: beforeView.eligible,
          eligibleTemplates: [...beforeView.eligibleTemplates],
          rejectionReason: beforeView.rejectionReason,
          armCount: beforeView.armCount,
          minArmGapDeg: beforeView.minArmGapDeg,
          maxArmGapDeg: beforeView.maxArmGapDeg,
        },
        after: {
          topologyClass: afterView.topologyClass,
          eligible: afterView.eligible,
          eligibleTemplates: [...afterView.eligibleTemplates],
          rejectionReason: afterView.rejectionReason,
          armCount: afterView.armCount,
          minArmGapDeg: afterView.minArmGapDeg,
          maxArmGapDeg: afterView.maxArmGapDeg,
        },
      })
    }
    const isMultiWayWatch = [beforeView.armCount, afterView.armCount].some(count => count !== null && count >= 5 && count <= 6) ||
      beforeView.topologyClass === INTERSECTION_TYPES.MULTI_WAY ||
      afterView.topologyClass === INTERSECTION_TYPES.MULTI_WAY ||
      beforeView.eligibleTemplates.includes(INTERSECTION_TYPES.MULTI_WAY) ||
      afterView.eligibleTemplates.includes(INTERSECTION_TYPES.MULTI_WAY)
    if (isMultiWayWatch) {
      multiWayComparisons.push({
        nodeId,
        before: fullClassificationView(before),
        after: fullClassificationView(after),
        armSetChanged,
        missingArms: [...angles.missingArms],
        addedArms: [...angles.addedArms],
        angleDeltas: angles.allDeltas.map(item => ({ ...item })),
        maxAngleDeltaDeg: angles.maxAngleDeltaDeg,
        topologyClassChanged: classChanged,
        eligibilityChanged,
      })
    }
  }
  topChanges.sort((a, b) => (b.maxAngleDeltaDeg - a.maxAngleDeltaDeg) || compareNodeIds(a.nodeId, b.nodeId))
  multiWayComparisons.sort((a, b) => compareNodeIds(a.nodeId, b.nodeId))
  return {
    beforeStage,
    afterStage,
    nodesBefore: beforeMap.size,
    nodesAfter: afterMap.size,
    nodesCompared: allIds.length - missingNodes.length - addedNodes.length,
    missingNodes,
    addedNodes,
    armSet: {
      nodesWithArmSetChange,
      missingArms,
      addedArms,
    },
    angles: {
      sharedArms,
      comparableArms,
      missingAngles,
      changedArms,
      nodesWithAngleChange,
      maxAngleDeltaDeg: round4(maxAngleDeltaDeg),
      sumNodeMaxAngleDeltaDeg: round4(maxNodeDeltaSum),
      nodesWithAngleData,
      meanNodeMaxAngleDeltaDeg: nodesWithAngleData > 0 ? round4(maxNodeDeltaSum / nodesWithAngleData) : null,
      topChanges: topChanges.slice(0, TOP_DETAIL_LIMIT),
    },
    laneCountChanges,
    hierarchyChanges,
    topologyClassChanges,
    eligibilityChanges,
    multiWayComparisons,
  }
}

export function buildTopologyDiagnosticsComparison(diagnostics) {
  const diag = diagnostics || {}
  const planRecords = Array.isArray(diag.plan) ? diag.plan : []
  const postRelaxRecords = Array.isArray(diag.postRelax) ? diag.postRelax : []
  const builtRecords = Array.isArray(diag.built) ? diag.built : []
  const plannedEntries = planRecords.filter(record => record.inPlan)
  const planToPostRelax = compareTopologyStageRecords(plannedEntries, postRelaxRecords, { beforeStage: 'plan', afterStage: 'postRelax' })
  const postRelaxToBuilt = compareTopologyStageRecords(postRelaxRecords, builtRecords, { beforeStage: 'postRelax', afterStage: 'built' })
  const planToBuilt = compareTopologyStageRecords(plannedEntries, builtRecords, { beforeStage: 'plan', afterStage: 'built' })

  const planByNode = new Map(planRecords.map(record => [String(record.nodeId), record]))
  const builtByNode = new Map(builtRecords.filter(record => record.nodeId != null).map(record => [String(record.nodeId), record]))
  const unplannedCandidates = planRecords.filter(record => !record.inPlan).map(record => ({
    nodeId: record.nodeId,
    ...classificationSummary(record),
  }))
  const planWithoutBuilt = plannedEntries.filter(record => !builtByNode.has(String(record.nodeId))).map(record => ({
    nodeId: record.nodeId,
    requestedType: record.requestedType,
    ...classificationSummary(record),
  }))
  const builtWithoutPlan = builtRecords.filter(record => {
    const planRecord = record.nodeId == null ? null : planByNode.get(String(record.nodeId))
    return !planRecord || !planRecord.inPlan
  }).map(record => ({
    ixId: record.ixId,
    nodeId: record.nodeId,
    actualType: record.actualType,
    ...classificationSummary(record),
  }))
  const transitions = []
  for (const built of builtRecords) {
    if (built.nodeId == null) continue
    const planRecord = planByNode.get(String(built.nodeId))
    if (!planRecord || !planRecord.inPlan) continue
    if (planRecord.requestedType === built.actualType && !planRecord.preFallback) continue
    transitions.push({
      nodeId: built.nodeId,
      ixId: built.ixId,
      requestedType: planRecord.requestedType,
      plannedFallbackType: planRecord.fallbackType,
      preFallback: planRecord.preFallback ? { ...planRecord.preFallback } : null,
      actualType: built.actualType,
      fallbackEvents: (built.fallbackEvents || []).map(event => ({ ...event })),
    })
  }
  transitions.sort((a, b) => compareNodeIds(a.nodeId, b.nodeId))
  const fallbackEvents = builtRecords.flatMap(record => (record.fallbackEvents || []).map(event => ({
    ...event,
    nodeId: record.nodeId,
    ixId: record.ixId,
  }))).sort((a, b) => (a.index - b.index) || compareNodeIds(a.nodeId, b.nodeId))

  return {
    version: TOPOLOGY_DIAGNOSTICS_VERSION,
    planToPostRelax,
    postRelaxToBuilt,
    planToBuilt,
    planVsBuilt: {
      unplannedCandidates,
      planWithoutBuilt,
      builtWithoutPlan,
      transitions,
      plannedPreFallbackCount: plannedEntries.filter(record => record.preFallback).length,
      templateFallbackEventCount: fallbackEvents.length,
      fallbackEvents,
    },
  }
}

export function summarizeTopologyStage(records = [], options = {}) {
  const stage = options.stage || 'built'
  const typeField = options.typeField || (stage === 'plan' ? 'requestedType' : 'actualType')
  const list = Array.isArray(records) ? records : []
  const eligibleList = stage === 'plan'
    ? list.filter(record => record && record.inPlan)
    : list.filter(record => record && record[typeField] !== undefined && record[typeField] !== null)
  const diagnosticErrors = list.filter(record => record && record.diagnosticError).map(record => ({
    nodeId: record.nodeId ?? null,
    ixId: record.ixId ?? null,
    error: record.diagnosticError,
  }))
  const classificationErrors = list.filter(record => record && !record.classification && !record.diagnosticError).map(record => ({
    nodeId: record.nodeId ?? null,
    ixId: record.ixId ?? null,
    error: 'MISSING_CLASSIFICATION',
  }))

  const tJunctionRecords = eligibleList.filter(record => record[typeField] === INTERSECTION_TYPES.T_JUNCTION)
  const fourWayRecords = eligibleList.filter(record => record[typeField] === INTERSECTION_TYPES.FOUR_WAY)
  const multiWayRecords = eligibleList.filter(record => record[typeField] === INTERSECTION_TYPES.MULTI_WAY)

  const isEligibleFor = (record, template) => !!(record.classification && record.classification.topologyClass === template && record.classification.eligible && record.classification.eligibleTemplates.includes(template))
  const tJunctionEligible = new Set(tJunctionRecords.filter(record => isEligibleFor(record, INTERSECTION_TYPES.T_JUNCTION)))
  const fourWayEligible = new Set(fourWayRecords.filter(record => isEligibleFor(record, INTERSECTION_TYPES.FOUR_WAY)))
  const multiWayEligible = new Set(multiWayRecords.filter(record => isEligibleFor(record, INTERSECTION_TYPES.MULTI_WAY)))

  const externalRecords = eligibleList.filter(record => isExternalIntersectionTemplate(record[typeField]))
  const byType = {}
  for (const record of list) {
    const key = record && record[typeField] !== undefined && record[typeField] !== null ? String(record[typeField]) : 'unplanned'
    byType[key] = (byType[key] || 0) + 1
  }
  const externalByType = {}
  for (const record of externalRecords) externalByType[record[typeField]] = (externalByType[record[typeField]] || 0) + 1
  const externalClassHistogram = {}
  for (const record of externalRecords) {
    const key = record.classification && record.classification.topologyClass ? record.classification.topologyClass : 'unclassified'
    externalClassHistogram[key] = (externalClassHistogram[key] || 0) + 1
  }

  const stageResult = {
    stage,
    typeField,
    totalRecords: list.length,
    diagnosticErrors,
    classificationErrors,
    canonical: {
      evaluated: tJunctionRecords.length + fourWayRecords.length + multiWayRecords.length,
      tJunction: {
        total: tJunctionRecords.length,
        classified: tJunctionRecords.filter(record => record.classification && record.classification.topologyClass === INTERSECTION_TYPES.T_JUNCTION).length,
        eligible: tJunctionEligible.size,
        unexpectedRejections: tJunctionRecords.filter(record => !tJunctionEligible.has(record)).map(rejectionDetail),
      },
      fourWay: {
        total: fourWayRecords.length,
        eligible: fourWayEligible.size,
        fakeFourWay: fourWayRecords.filter(record => !fourWayEligible.has(record)).map(rejectionDetail),
      },
      multiWay: {
        total: multiWayRecords.length,
        eligible: multiWayEligible.size,
        ineligible: multiWayRecords.filter(record => !multiWayEligible.has(record)).map(rejectionDetail),
      },
    },
    external: {
      total: externalRecords.length,
      exemptFromCanonicalInvalid: true,
      note: 'Externe Templates (roundabout, largeIntersection, turnIntersection, rampJunction) sind keine kanonischen Topologie-Templates und werden nicht als ungueltige kanonische Kreuzungen gewertet.',
      byType: externalByType,
      classifierTopologyClassHistogram: externalClassHistogram,
    },
    byType,
  }
  if (stage === 'plan') {
    stageResult.inPlanCount = eligibleList.length
    stageResult.unplannedCount = list.length - eligibleList.length
    stageResult.unplanned = list.filter(record => record && !record.inPlan).map(record => ({
      nodeId: record.nodeId,
      ...classificationSummary(record),
    }))
    stageResult.external.inPlan = externalRecords.length
  } else {
    stageResult.approachCountMismatches = list.filter(record => record && record.classification && record.approachCount !== undefined && record.classification.armCount !== record.approachCount).map(record => ({
      ixId: record.ixId ?? null,
      nodeId: record.nodeId ?? null,
      approachCount: record.approachCount,
      armCount: record.classification.armCount,
    }))
  }
  return stageResult
}

function sortedCountObject(counts) {
  const result = {}
  for (const key of Object.keys(counts).sort(compareText)) result[key] = counts[key]
  return result
}

function selectionDetail(record) {
  const cls = record && record.classification ? record.classification : null
  const sel = record && record.selection ? record.selection : null
  return {
    nodeId: record ? record.nodeId ?? null : null,
    requestedType: record ? record.requestedType ?? null : null,
    proposedType: sel ? sel.proposedType ?? null : null,
    selectedType: sel ? sel.selectedType ?? null : null,
    fallbackType: sel ? sel.selectedFallbackType ?? null : null,
    preFallback: sel && sel.selectedPreFallback ? { ...sel.selectedPreFallback } : null,
    selectionMode: sel ? sel.mode ?? null : null,
    topologyClass: cls ? cls.topologyClass ?? null : null,
    rejectionReason: cls && cls.rejectionReason ? cls.rejectionReason : sel ? sel.classificationRejectionReason ?? null : null,
    armCount: cls && cls.armCount !== undefined ? cls.armCount : null,
    compatibleCanonicalTemplates: sel && Array.isArray(sel.compatibleCanonicalTemplates) ? [...sel.compatibleCanonicalTemplates] : [],
  }
}

export function summarizeTopologySelection(records = []) {
  const list = Array.isArray(records) ? records : []
  const planned = list.filter(record => record && record.inPlan)
  const modes = {}
  for (const mode of TOPOLOGY_SELECTION_MODE_ORDER) modes[mode] = 0
  const selectedByType = {}
  const proposedByType = {}
  const externalByType = {}
  const invalidByReason = {}
  const invalidStructuralFallbacks = []
  const unclassifiedFallbacks = []
  const unclassifiedByReason = {}
  const classifiedAlternatives = []
  const selectionErrors = []
  let decisionCount = 0
  let classificationValidSelected = 0
  let invalidStructuralFallbackCount = 0
  let unclassifiedFallbackCount = 0
  let classifiedAlternativeCount = 0
  let externalTemplateCount = 0
  let missingSelectionCount = 0
  for (const record of planned) {
    const sel = record.selection
    if (!sel) {
      missingSelectionCount++
      continue
    }
    decisionCount++
    const mode = sel.mode in modes ? sel.mode : 'unknown'
    modes[mode] = (modes[mode] || 0) + 1
    const selectedType = sel.selectedType ?? record.requestedType ?? null
    const proposedType = sel.proposedType ?? null
    if (selectedType !== null) selectedByType[selectedType] = (selectedByType[selectedType] || 0) + 1
    if (proposedType !== null) proposedByType[proposedType] = (proposedByType[proposedType] || 0) + 1
    if (mode === TOPOLOGY_SELECTION_MODES.CLASSIFIED_VALID) classificationValidSelected++
    if (mode === TOPOLOGY_SELECTION_MODES.CLASSIFIED_ALTERNATIVE) {
      classifiedAlternativeCount++
      classifiedAlternatives.push(selectionDetail(record))
    }
    if (mode === TOPOLOGY_SELECTION_MODES.INVALID_STRUCTURAL_FALLBACK) {
      invalidStructuralFallbackCount++
      const reason = (record.classification && record.classification.rejectionReason) || sel.classificationRejectionReason || 'UNKNOWN'
      invalidByReason[reason] = (invalidByReason[reason] || 0) + 1
      invalidStructuralFallbacks.push(selectionDetail(record))
    }
    if (mode === TOPOLOGY_SELECTION_MODES.UNCLASSIFIED_FALLBACK) {
      unclassifiedFallbackCount++
      const reason = sel.classificationError || record.diagnosticError || 'CLASSIFICATION_UNAVAILABLE'
      unclassifiedByReason[reason] = (unclassifiedByReason[reason] || 0) + 1
      unclassifiedFallbacks.push(selectionDetail(record))
    }
    if (mode === TOPOLOGY_SELECTION_MODES.EXTERNAL_TEMPLATE) {
      externalTemplateCount++
      if (selectedType !== null) externalByType[selectedType] = (externalByType[selectedType] || 0) + 1
    }
    if (record.diagnosticError || sel.classificationError) {
      selectionErrors.push({
        nodeId: record.nodeId ?? null,
        error: record.diagnosticError || sel.classificationError,
      })
    }
  }
  const sortedModes = {}
  for (const mode of TOPOLOGY_SELECTION_MODE_ORDER) sortedModes[mode] = modes[mode] || 0
  for (const key of Object.keys(modes).sort(compareText)) {
    if (!(key in sortedModes)) sortedModes[key] = modes[key]
  }
  return {
    version: TOPOLOGY_SELECTION_VERSION,
    totalPlanRecords: list.length,
    plannedCount: planned.length,
    unplannedCount: list.length - planned.length,
    decisionCount,
    missingSelectionCount,
    modes: sortedModes,
    classificationValidSelected,
    classifiedAlternativeCount,
    invalidStructuralFallbackCount,
    unclassifiedFallbackCount,
    externalTemplateCount,
    proposedByType: sortedCountObject(proposedByType),
    selectedByType: sortedCountObject(selectedByType),
    externalByType: sortedCountObject(externalByType),
    invalidStructuralFallbackByReason: sortedCountObject(invalidByReason),
    invalidStructuralFallbacks,
    unclassifiedFallbackByReason: sortedCountObject(unclassifiedByReason),
    unclassifiedFallbacks,
    classifiedAlternatives,
    selectionErrors,
  }
}

function summarizePostRelaxStage(records) {
  const list = Array.isArray(records) ? records : []
  const diagnosticErrors = list.filter(record => record && record.diagnosticError).map(record => ({
    nodeId: record.nodeId ?? null,
    error: record.diagnosticError,
  }))
  const classificationErrors = list.filter(record => record && !record.classification && !record.diagnosticError).map(record => ({
    nodeId: record.nodeId ?? null,
    error: 'MISSING_CLASSIFICATION',
  }))
  const topologyClassCounts = {}
  const eligibleTemplatesCounts = {}
  const rejectionReasonCounts = {}
  let eligibleCount = 0
  for (const record of list) {
    const cls = record && record.classification ? record.classification : null
    const topologyClass = cls && cls.topologyClass ? cls.topologyClass : 'unclassified'
    topologyClassCounts[topologyClass] = (topologyClassCounts[topologyClass] || 0) + 1
    if (cls && cls.eligible) eligibleCount++
    for (const template of cls && Array.isArray(cls.eligibleTemplates) ? cls.eligibleTemplates : []) {
      eligibleTemplatesCounts[template] = (eligibleTemplatesCounts[template] || 0) + 1
    }
    if (cls && cls.rejectionReason) {
      rejectionReasonCounts[cls.rejectionReason] = (rejectionReasonCounts[cls.rejectionReason] || 0) + 1
    }
  }
  return {
    stage: 'postRelax',
    totalRecords: list.length,
    diagnosticErrors,
    classificationErrors,
    eligibleCount,
    topologyClassCounts,
    eligibleTemplatesCounts,
    rejectionReasonCounts,
  }
}

export function summarizeTopologyDiagnostics(diagnostics) {
  const diag = diagnostics || {}
  const plan = summarizeTopologyStage(Array.isArray(diag.plan) ? diag.plan : [], { stage: 'plan', typeField: 'requestedType' })
  const postRelax = summarizePostRelaxStage(diag.postRelax)
  const built = summarizeTopologyStage(Array.isArray(diag.built) ? diag.built : [], { stage: 'built', typeField: 'actualType' })
  const selection = summarizeTopologySelection(Array.isArray(diag.plan) ? diag.plan : [])
  return {
    version: TOPOLOGY_DIAGNOSTICS_VERSION,
    stageOrder: [...TOPOLOGY_DIAGNOSTICS_STAGE_ORDER],
    stageCounts: {
      planCandidates: Array.isArray(diag.plan) ? diag.plan.length : 0,
      planEntries: plan.inPlanCount,
      planUnplanned: plan.unplannedCount,
      postRelax: postRelax.totalRecords,
      built: Array.isArray(diag.built) ? diag.built.length : 0,
    },
    diagnosticErrorCount: plan.diagnosticErrors.length + built.diagnosticErrors.length + postRelax.diagnosticErrors.length + plan.classificationErrors.length + built.classificationErrors.length + postRelax.classificationErrors.length,
    diagnosticErrors: {
      plan: plan.diagnosticErrors,
      postRelax: postRelax.diagnosticErrors,
      built: built.diagnosticErrors,
      missingClassification: [...plan.classificationErrors, ...postRelax.classificationErrors, ...built.classificationErrors],
    },
    plan,
    postRelax,
    built,
    selection,
  }
}

export function finalizeTopologyDiagnostics(ctx) {
  const diag = ensureTopologyDiagnostics(ctx)
  diag.selection = summarizeTopologySelection(Array.isArray(diag.plan) ? diag.plan : [])
  diag.comparison = buildTopologyDiagnosticsComparison(diag)
  diag.summary = summarizeTopologyDiagnostics(diag)
  return diag
}
