// Phase 2C-3 WP2-2D: reine Opt-in-Topologiepruefung gebauter Kreuzungen.
// Die Pruefung ist rein lesend und nutzt die bestehende WP2-1-Klassifizierung
// sowie die Template-Regeln. Sie veraendert weder Typ noch Arme oder Spuren.
// Externe Sondertypen (roundabout, largeIntersection, turnIntersection,
// rampJunction) sind von der kanonischen Gueltigkeitswertung ausgenommen.
// Kanonische Typen muessen zur tatsaechlichen Armstruktur, zur Template-
// Armzahl, zu den Spurrichtungen und zu den Template-Mindestspuren passen.
// Fehlende oder unvollstaendige Daten werden als Diagnosebefund gemeldet.
import { getTemplate } from './intersection-templates.js'
import { INTERSECTION_TYPES } from './network-types.js'
import {
  CANONICAL_TOPOLOGY_TEMPLATES,
  classifyBuiltIntersection,
  isTemplateStructurallyCompatible,
  topologyTemplateStatus,
} from './intersection-topology-diagnostics.js'

export const TOPOLOGY_CHECK_VERSION = 'phase2c3-wp2-2d-v1'
export const TOPOLOGY_CHECK_CODES = Object.freeze({
  FOUR_WAY_INVALID: 'TOPOLOGY_FOUR_WAY_INVALID',
  MULTI_WAY_INVALID: 'TOPOLOGY_MULTI_WAY_INVALID',
  TEMPLATE_INVALID: 'TOPOLOGY_TEMPLATE_INVALID',
  TEMPLATE_ARMS_MISMATCH: 'TOPOLOGY_TEMPLATE_ARMS_MISMATCH',
  INCOMPLETE_DATA: 'TOPOLOGY_INCOMPLETE_DATA',
  CLASSIFICATION_UNAVAILABLE: 'TOPOLOGY_CLASSIFICATION_UNAVAILABLE',
})

const errorMessage = error => String(error && error.message ? error.message : error)
const LANE_INFO_KEYS = Object.freeze([
  'incomingLaneIds', 'incomingLanes', 'incoming', 'incomingLaneCount',
  'outgoingLaneIds', 'outgoingLanes', 'outgoing', 'outgoingLaneCount',
])

function hasApproachLaneInfo(approach) {
  for (const key of LANE_INFO_KEYS) {
    if (Object.prototype.hasOwnProperty.call(approach, key) &&
        approach[key] !== undefined && approach[key] !== null) return true
  }
  const road = approach.road
  if (road && typeof road === 'object') {
    if (Number.isFinite(road.laneCount) || Number.isFinite(road.forwardLaneCount) ||
        Number.isFinite(road.reverseLaneCount)) return true
  }
  return false
}

// Baut ein Issue mit den gemeinsamen Diagnosefeldern aus dem Pruefzustand.
// Abweichende Werte werden gezielt als overrides uebergeben.
function topologyIssue(code, state, message, details, overrides = {}) {
  return {
    code,
    entityType: 'intersection',
    entityId: state.intersectionId,
    intersectionId: state.intersectionId,
    nodeId: state.nodeId,
    type: state.type,
    templateStatus: state.templateStatus,
    message,
    details,
    topologyClass: overrides.topologyClass ?? state.topologyClass,
    eligible: overrides.eligible ?? state.eligible,
    rejectionReason: overrides.rejectionReason ?? state.rejectionReason,
    armCount: overrides.armCount ?? state.armCount,
    incomingLaneCount: overrides.incomingLaneCount ?? state.incomingLaneCount,
    outgoingLaneCount: overrides.outgoingLaneCount ?? state.outgoingLaneCount,
    templateArms: overrides.templateArms ?? (state.templateArms ? [...state.templateArms] : null),
    compatibleCanonicalTemplates: overrides.compatibleCanonicalTemplates ??
      [...state.compatibleCanonicalTemplates],
  }
}

function topologyBase(intersection) {
  const type = intersection && typeof intersection === 'object' ? intersection.type : null
  return {
    version: TOPOLOGY_CHECK_VERSION,
    intersectionId: intersection && intersection.id !== undefined ? intersection.id : null,
    nodeId: intersection && intersection.nodeId !== undefined ? intersection.nodeId : null,
    type: type ?? null,
    templateStatus: topologyTemplateStatus(type),
    checked: false,
    exempt: false,
    externalExempt: false,
    valid: false,
    dataComplete: false,
    armCount: null,
    incomingLaneCount: null,
    outgoingLaneCount: null,
    templateArms: null,
    templateMinLanes: null,
    topologyClass: null,
    eligible: null,
    eligibleTemplates: [],
    rejectionReason: null,
    rejectionMessage: null,
    compatibleCanonicalTemplates: [],
    arms: [],
    issues: [],
  }
}

export function checkBuiltIntersectionTopology(intersection, roads = []) {
  const base = topologyBase(intersection)
  if (!intersection || typeof intersection !== 'object') {
    const details = { reason: 'MISSING_INTERSECTION' }
    return {
      ...base,
      issues: [topologyIssue(TOPOLOGY_CHECK_CODES.INCOMPLETE_DATA, base,
        'Topologiepruefung: Kreuzungsdaten fehlen.', details)],
    }
  }
  const label = base.intersectionId !== null ? '"' + base.intersectionId + '"' : 'ohne ID'
  const rawApproaches = intersection.approaches
  const approachesPresent = Array.isArray(rawApproaches) && rawApproaches.length > 0 &&
    rawApproaches.every(approach => approach && typeof approach === 'object')

  // Externe Sondertypen bleiben gueltig und erzeugen keine kanonischen Fehler.
  if (base.templateStatus === 'external') {
    let classification = null
    let classificationError = null
    if (approachesPresent) {
      try {
        classification = classifyBuiltIntersection(intersection, roads)
      } catch (err) {
        classificationError = errorMessage(err)
      }
    }
    return {
      ...base,
      checked: true,
      exempt: true,
      externalExempt: true,
      valid: true,
      dataComplete: approachesPresent,
      armCount: classification
        ? classification.armCount
        : (Array.isArray(rawApproaches) ? rawApproaches.length : null),
      incomingLaneCount: classification ? classification.incomingLaneCount : null,
      outgoingLaneCount: classification ? classification.outgoingLaneCount : null,
      topologyClass: classification ? classification.topologyClass : null,
      eligible: classification ? classification.eligible : null,
      eligibleTemplates: classification ? [...classification.eligibleTemplates] : [],
      rejectionReason: classification ? classification.rejectionReason : null,
      rejectionMessage: classification ? classification.rejectionMessage : null,
      arms: classification ? classification.arms.map(arm => ({ ...arm })) : [],
      ...(classificationError ? { classificationError } : {}),
      issues: [],
    }
  }

  if (base.templateStatus !== 'canonical') {
    const details = { reason: 'UNKNOWN_TEMPLATE', type: base.type }
    return {
      ...base,
      issues: [topologyIssue(TOPOLOGY_CHECK_CODES.INCOMPLETE_DATA, base,
        'Topologiepruefung: unbekanntes Template "' + base.type + '" an Kreuzung ' + label + '.', details)],
    }
  }

  if (!Array.isArray(rawApproaches) || rawApproaches.length === 0) {
    const details = {
      reason: rawApproaches === undefined || rawApproaches === null ? 'MISSING_APPROACHES' : 'EMPTY_APPROACHES',
      approachCount: Array.isArray(rawApproaches) ? rawApproaches.length : null,
    }
    return {
      ...base,
      issues: [topologyIssue(TOPOLOGY_CHECK_CODES.INCOMPLETE_DATA, base,
        'Topologiepruefung: Kreuzung ' + label + ' hat keine auswertbaren Arme.', details)],
    }
  }
  if (!rawApproaches.every(approach => approach && typeof approach === 'object')) {
    const invalidIndex = rawApproaches.findIndex(approach => !approach || typeof approach !== 'object')
    const details = { reason: 'INVALID_APPROACH', approachIndex: invalidIndex }
    return {
      ...base,
      issues: [topologyIssue(TOPOLOGY_CHECK_CODES.INCOMPLETE_DATA, base,
        'Topologiepruefung: Kreuzung ' + label + ' enthaelt einen ungueltigen Arm an Index ' + invalidIndex + '.', details)],
    }
  }
  const missingLaneIndex = rawApproaches.findIndex(approach => !hasApproachLaneInfo(approach))
  if (missingLaneIndex >= 0) {
    const approach = rawApproaches[missingLaneIndex]
    const details = {
      reason: 'MISSING_APPROACH_LANE_DATA',
      approachIndex: missingLaneIndex,
      roadId: approach.roadId === undefined ? null : approach.roadId,
    }
    return {
      ...base,
      issues: [topologyIssue(TOPOLOGY_CHECK_CODES.INCOMPLETE_DATA, base,
        'Topologiepruefung: Kreuzung ' + label + ' Arm an Index ' + missingLaneIndex +
        ' enthaelt keine Spurangaben.', details)],
    }
  }

  let classification = null
  try {
    classification = classifyBuiltIntersection(intersection, roads)
  } catch (err) {
    const details = { reason: 'CLASSIFICATION_ERROR', error: errorMessage(err) }
    return {
      ...base,
      dataComplete: true,
      issues: [topologyIssue(TOPOLOGY_CHECK_CODES.CLASSIFICATION_UNAVAILABLE, base,
        'Topologiepruefung: Klassifizierung fuer Kreuzung ' + label + ' fehlgeschlagen (' + errorMessage(err) + ').', details)],
    }
  }

  const template = getTemplate(base.type)
  if (!template || !Array.isArray(template.arms)) {
    const details = { reason: 'UNKNOWN_TEMPLATE', type: base.type }
    return {
      ...base,
      dataComplete: true,
      issues: [topologyIssue(TOPOLOGY_CHECK_CODES.INCOMPLETE_DATA, base,
        'Topologiepruefung: Template "' + base.type + '" fuer Kreuzung ' + label + ' nicht verfuegbar.', details)],
    }
  }

  const compatibleCanonicalTemplates = CANONICAL_TOPOLOGY_TEMPLATES
    .filter(type => isTemplateStructurallyCompatible(type, classification.arms))
  const state = {
    ...base,
    checked: true,
    dataComplete: true,
    armCount: classification.armCount,
    incomingLaneCount: classification.incomingLaneCount,
    outgoingLaneCount: classification.outgoingLaneCount,
    templateArms: [...template.arms],
    templateMinLanes: { incoming: template.minLanesIncoming, outgoing: template.minLanesOutgoing },
    topologyClass: classification.topologyClass,
    eligible: classification.eligible,
    eligibleTemplates: [...classification.eligibleTemplates],
    rejectionReason: classification.rejectionReason,
    rejectionMessage: classification.rejectionMessage,
    compatibleCanonicalTemplates,
    arms: classification.arms.map(arm => ({ ...arm })),
  }

  const [minArms, maxArms] = template.arms
  if (classification.armCount < minArms || classification.armCount > maxArms) {
    const details = {
      reason: 'ARM_COUNT_OUT_OF_RANGE',
      armCount: classification.armCount,
      templateArms: [minArms, maxArms],
      topologyClass: classification.topologyClass,
      eligibleTemplates: [...classification.eligibleTemplates],
      compatibleCanonicalTemplates,
    }
    return {
      ...state,
      valid: false,
      issues: [topologyIssue(TOPOLOGY_CHECK_CODES.TEMPLATE_ARMS_MISMATCH, state,
        'Topologiepruefung: Kreuzung ' + label + ' hat ' + classification.armCount +
        ' Arme, Template "' + base.type + '" erlaubt ' + minArms + '..' + maxArms + '.', details, {
          rejectionReason: 'ARM_COUNT_OUT_OF_RANGE',
        })],
    }
  }

  if (!classification.eligible || !classification.eligibleTemplates.includes(base.type)) {
    let code = TOPOLOGY_CHECK_CODES.TEMPLATE_INVALID
    if (base.type === INTERSECTION_TYPES.FOUR_WAY) code = TOPOLOGY_CHECK_CODES.FOUR_WAY_INVALID
    else if (base.type === INTERSECTION_TYPES.MULTI_WAY) code = TOPOLOGY_CHECK_CODES.MULTI_WAY_INVALID
    const reason = classification.rejectionReason ||
      (classification.topologyClass !== base.type ? 'TEMPLATE_CLASS_MISMATCH' : 'NOT_ELIGIBLE')
    const details = {
      reason,
      topologyClass: classification.topologyClass,
      eligibleTemplates: [...classification.eligibleTemplates],
      rejectionReason: classification.rejectionReason,
      rejectionMessage: classification.rejectionMessage,
      rejectionDetails: classification.rejectionDetails,
      armCount: classification.armCount,
      incomingLaneCount: classification.incomingLaneCount,
      outgoingLaneCount: classification.outgoingLaneCount,
      requiredMovements: { minIncomingTotal: 1, minOutgoingTotal: 1 },
      templateArms: [minArms, maxArms],
      compatibleCanonicalTemplates,
    }
    return {
      ...state,
      valid: false,
      issues: [topologyIssue(code, state,
        'Topologiepruefung: Kreuzung ' + label + ' (' + base.type + ') ist strukturell ungueltig: ' +
        (classification.rejectionMessage || reason) + ' [' + reason + ']', details, {
          rejectionReason: reason,
        })],
    }
  }

  // Mindestspuren pro Arm sind fuer alle kanonischen Templates 0 und werden
  // fuer externe Typen ueber die bestehende _validateArms-Regel geprueft.
  return { ...state, valid: true, issues: [] }
}
