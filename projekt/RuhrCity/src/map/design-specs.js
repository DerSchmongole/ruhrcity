// G0-P1: Gemeinsame Spezifikation fuer Schemaversionen, Schluessel,
// Kanonisierung und Numeriktoleranzen. Reines Modul ohne Three.js-, DOM-,
// Node-crypto- oder fs-Abhaengigkeiten. Keine Geometrie, kein Profilresolver,
// kein Routing, keine Schwellenwerte und keine Datei-/Netzwerkzugriffe.

export const SCHEMA_VERSIONS = Object.freeze({
  width: 'width-v1',
  vertical: 'vertical-v1',
  structure: 'structure-v1',
  clearancePolicy: 'clearance-policy-v1',
  junctionGeometry: 'junction-geometry-v1',
  routingMeasurement: 'routing-measurement-v1',
})

export const OD_DEFINITION_ID = 'computeOdReachability-v1'
export const NUMERIC_TOLERANCE = 1e-6
export const ROUTE_COST_TIE_EPS = 1e-9

export const MODES = Object.freeze({
  LEGACY: 'legacy',
  STRICT: 'strict',
})

// Feste Gruppenreihenfolge aus PHASE2C1_SEED_GROUPS (Bestandsevidenz 6A/6B).
export const SEED_GROUPS = Object.freeze(['standard', 'metropolis', 'gardenCity', 'industryHub'])

// Label-Delta-Konvention (4D-konform): delta = baseTime * (newFactor - oldFactor).
// Negative Deltas bedeuten geringere Kosten (neue Route billiger).
export const LABEL_DELTA_CONVENTION = Object.freeze({
  definition: 'new-minus-old',
  formula: 'baseTimeSeconds * (newFactor - oldFactor)',
  negativeMeans: 'new cost lower (cheaper)',
  positiveMeans: 'new cost higher (costlier)',
})

const KNOWN_SCHEMA_VERSIONS = new Set(Object.values(SCHEMA_VERSIONS))
const KNOWN_MODES = new Set(Object.values(MODES))

function isPlainObject(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}

function assertNonEmptyString(value, context) {
  if (typeof value !== 'string' || !value.trim()) {
    throw new TypeError(context + ': nichtleerer String erforderlich')
  }
  return value
}

function assertIdPart(value, context) {
  assertNonEmptyString(value, context)
  if (value.includes('|')) throw new TypeError(context + ': darf kein "|" enthalten')
  return value
}

export function assertKnownSchemaVersion(version) {
  if (typeof version !== 'string' || !KNOWN_SCHEMA_VERSIONS.has(version)) {
    throw new TypeError('Unbekannte Schema-Version: ' + String(version))
  }
  return true
}

export function createSpecMeta({ schemaVersion, mode = MODES.LEGACY, extra = {} } = {}) {
  assertKnownSchemaVersion(schemaVersion)
  if (typeof mode !== 'string' || !KNOWN_MODES.has(mode)) {
    throw new TypeError('Unbekannter Modus: ' + String(mode))
  }
  if (!isPlainObject(extra)) throw new TypeError('createSpecMeta: extra muss ein Objekt sein')
  return Object.freeze({ schemaVersion, mode, tolerance: NUMERIC_TOLERANCE, ...extra })
}

// Kanonisches JSON: Objektschluessel lexikografisch sortiert, Array-Reihenfolge
// unveraendert, undefined -> null (wie stableStringify im Bestand). Nicht
// unterstuetzte Werte (NaN, +/-Infinity, bigint, Funktionen, Symbole) werfen
// TypeError, damit Digests nie stillschweigend mehrdeutig werden.
export function canonicalStringify(value) {
  if (value === undefined || value === null) return 'null'
  const type = typeof value
  if (type === 'boolean') return value ? 'true' : 'false'
  if (type === 'string') return JSON.stringify(value)
  if (type === 'number') {
    if (!Number.isFinite(value)) throw new TypeError('canonicalStringify: nicht-endliche Zahl')
    return JSON.stringify(value)
  }
  if (type === 'bigint') throw new TypeError('canonicalStringify: bigint wird nicht unterstuetzt')
  if (type === 'function') throw new TypeError('canonicalStringify: Funktionen werden nicht unterstuetzt')
  if (type === 'symbol') throw new TypeError('canonicalStringify: Symbole werden nicht unterstuetzt')
  if (Array.isArray(value)) {
    let out = '['
    for (let i = 0; i < value.length; i++) {
      if (i > 0) out += ','
      out += canonicalStringify(value[i])
    }
    return out + ']'
  }
  const keys = Object.keys(value).sort()
  let out = '{'
  for (let i = 0; i < keys.length; i++) {
    if (i > 0) out += ','
    out += JSON.stringify(keys[i]) + ':' + canonicalStringify(value[keys[i]])
  }
  return out + '}'
}

export function makeSeedKey(group, seed) {
  if (typeof group !== 'string' || !SEED_GROUPS.includes(group)) {
    throw new TypeError('makeSeedKey: unbekannte Seed-Gruppe: ' + String(group))
  }
  if (!Number.isSafeInteger(seed) || seed < 1) {
    throw new TypeError('makeSeedKey: Seed muss eine positive Ganzzahl sein')
  }
  return group + '/' + seed
}

export function parseSeedKey(key) {
  assertNonEmptyString(key, 'parseSeedKey')
  const parts = key.split('/')
  if (parts.length !== 2) throw new TypeError('parseSeedKey: Format "gruppe/seed" erwartet: ' + key)
  const group = parts[0]
  const seedText = parts[1]
  if (!SEED_GROUPS.includes(group)) throw new TypeError('parseSeedKey: unbekannte Seed-Gruppe: ' + group)
  if (!/^[1-9][0-9]*$/.test(seedText)) throw new TypeError('parseSeedKey: Seed muss positive Ganzzahl sein: ' + key)
  const seed = Number(seedText)
  if (!Number.isSafeInteger(seed)) throw new TypeError('parseSeedKey: Seed zu gross: ' + key)
  return { group, seed }
}

export function makeRelationId({ seedKey, kind, fromNodeId, toNodeId } = {}) {
  parseSeedKey(seedKey)
  assertIdPart(kind, 'makeRelationId.kind')
  assertIdPart(fromNodeId, 'makeRelationId.fromNodeId')
  assertIdPart(toNodeId, 'makeRelationId.toNodeId')
  return seedKey + '|' + kind + '|' + fromNodeId + '|' + toNodeId
}

function readEdgePart(edge, field, context) {
  if (!isPlainObject(edge)) throw new TypeError(context + ': Kantenobjekt erforderlich')
  return assertIdPart(edge[field], context + '.' + field)
}

export function makeEdgeKey(edge) {
  return readEdgePart(edge, 'fromLaneId', 'makeEdgeKey') + '|' +
    readEdgePart(edge, 'connectionId', 'makeEdgeKey') + '|' +
    readEdgePart(edge, 'toLaneId', 'makeEdgeKey')
}

export function makeBlockEdgeKey(edge) {
  return readEdgePart(edge, 'fromLaneId', 'makeBlockEdgeKey') + '|' +
    readEdgePart(edge, 'connectionId', 'makeBlockEdgeKey')
}

// Erkennt doppelte vollstaendige Kantenschluessel (fromLaneId|connectionId|toLaneId).
// Gleiche Block-Schluessel mit verschiedener toLaneId bleiben zulaessig; die
// toLaneId ist Teil des vollen Schluessels und macht die Kollision sichtbar.
export function assertUniqueEdgeKeys(edges) {
  if (!edges || typeof edges[Symbol.iterator] !== 'function') {
    throw new TypeError('assertUniqueEdgeKeys: Kantenliste erforderlich')
  }
  const seen = new Set()
  for (const edge of edges) {
    const key = makeEdgeKey(edge)
    if (seen.has(key)) throw new TypeError('assertUniqueEdgeKeys: doppelter Kantenschluessel ' + key)
    seen.add(key)
  }
  return true
}

// Label-Delta ausschliesslich als neu minus alt. Negativ = neue Kosten niedriger.
export function labelDeltaSeconds(baseTimeSeconds, oldFactor, newFactor) {
  if (typeof baseTimeSeconds !== 'number' || !Number.isFinite(baseTimeSeconds) || baseTimeSeconds < 0) {
    throw new TypeError('labelDeltaSeconds: baseTimeSeconds muss eine endliche Zahl >= 0 sein')
  }
  if (typeof oldFactor !== 'number' || !Number.isFinite(oldFactor)) {
    throw new TypeError('labelDeltaSeconds: oldFactor muss endlich sein')
  }
  if (typeof newFactor !== 'number' || !Number.isFinite(newFactor)) {
    throw new TypeError('labelDeltaSeconds: newFactor muss endlich sein')
  }
  const delta = baseTimeSeconds * (newFactor - oldFactor)
  return delta === 0 ? 0 : delta // -0 auf +0 normalisieren
}
