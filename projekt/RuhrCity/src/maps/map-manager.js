// Zentraler Map-Manager: eine Quelle fuer Map-Varianten, Generierungsparameter,
// URL-Serialisierung, Vorschaudaten und saubere Map-Wechsel. Frei von DOM,
// Three.js und Spielmodulen, damit Menue, Verkehrsansicht und Tests dieselbe
// Logik verwenden.
import { generateCity } from '../city/city-generator.js'
import { attachParcelPlan } from '../parcels/parcel-generator.js'
import { attachBuildingPlan } from '../buildings/building-generator.js'
import {
  CITY_GENERATION_ID,
  CITY_GENERATION_VERSION,
} from '../releases/city-release.js'
import {
  DEFAULT_CITY_PARAMETERS,
  CITY_VARIANTS,
  CITY_VARIANT_LIST,
  CITY_PARAMETER_LIMITS,
  normalizeCityParameters,
  describeCityParameters,
} from '../city/city-parameters.js'

export const MAP_KINDS = Object.freeze({ LEGACY: 'legacy', ORGANIC: 'organic' })

export const LEGACY_MAP = Object.freeze({
  id: 'legacy-grid',
  kind: MAP_KINDS.LEGACY,
  name: 'Legacy-Grid (Ruhr City)',
  shortName: 'Legacy-Grid',
  description: 'Bestehendes Ruhr-City-Stadtgebiet mit 38-m-Raster, eigenem Strassennetz, Fussgaenger- und Fahrspiel.',
  mapSize: 302,
  sizeLabel: '302 × 302 m',
  gridSpacing: 38,
  seed: 0,
})

export const ORGANIC_STANDARD = Object.freeze({
  key: 'standard',
  label: 'Organische Grossstadt (Standard)',
  shortName: 'Standard',
  description: 'Standardparametersatz des organischen Stadtgenerators.',
  params: DEFAULT_CITY_PARAMETERS,
})

export const ORGANIC_VARIANT_LIST = Object.freeze([
  ORGANIC_STANDARD,
  ...CITY_VARIANT_LIST.map(v => ({
    key: v.key,
    label: v.label,
    shortName: v.label,
    description: v.description,
    params: v.params,
  })),
])

export const ORGANIC_PARAM_KEYS = Object.freeze([
  'mapSize', 'roadDensity', 'districtCount', 'buildingCount', 'averageBuildingHeight',
  'mainRoads', 'sideRoads', 'openSpaceShare', 'infrastructureShare',
])

export const MAP_URL_PARAMS = Object.freeze([
  'map', 'variant', 'seed', ...ORGANIC_PARAM_KEYS,
])

function getOrganicVariant(variantKey) {
  const key = variantKey === undefined || variantKey === null || variantKey === '' ? 'standard' : String(variantKey)
  return ORGANIC_VARIANT_LIST.find(v => v.key === key) || null
}

export function getOrganicVariantBaseParams(variantKey) {
  const variant = getOrganicVariant(variantKey)
  return { ...(variant ? variant.params : DEFAULT_CITY_PARAMETERS) }
}

export function getOrganicVariantLabel(variantKey) {
  const variant = getOrganicVariant(variantKey)
  return variant ? variant.label : 'Organische Grossstadt (Benutzerdefiniert)'
}

function normalizeVariantKey(variantKey) {
  const variant = getOrganicVariant(variantKey)
  return variant ? variant.key : 'custom'
}

function pickNumericOverrides(source) {
  const out = {}
  if (!source || typeof source !== 'object') return out
  if (source.seed !== undefined && source.seed !== null && source.seed !== '') out.seed = source.seed
  for (const key of ORGANIC_PARAM_KEYS) {
    if (source[key] !== undefined && source[key] !== null && source[key] !== '') out[key] = source[key]
  }
  return out
}

// Einheitliche, normalisierte Map-Auswahl fuer Menue, Viewer, URL und Tests.
export function resolveMapSelection(input = {}) {
  const src = input && typeof input === 'object' ? input : {}
  const rawKind = src.kind !== undefined ? src.kind : src.map
  const kind = rawKind === 'organic' || rawKind === 'organic-city'
    ? MAP_KINDS.ORGANIC
    : MAP_KINDS.LEGACY
  if (kind === MAP_KINDS.LEGACY) {
    return Object.freeze({
      kind: MAP_KINDS.LEGACY,
      mapId: LEGACY_MAP.id,
      name: LEGACY_MAP.name,
      variant: null,
      mapSize: LEGACY_MAP.mapSize,
      sizeLabel: LEGACY_MAP.sizeLabel,
      seed: null,
      params: null,
    })
  }
  const rawVariant = src.variant !== undefined && src.variant !== null && src.variant !== ''
    ? String(src.variant)
    : 'standard'
  const variant = normalizeVariantKey(rawVariant)
  const base = getOrganicVariantBaseParams(rawVariant)
  const merged = {
    ...base,
    ...pickNumericOverrides(src.params),
    ...pickNumericOverrides(src.overrides),
    ...pickNumericOverrides(src),
  }
  const params = normalizeCityParameters(merged)
  return Object.freeze({
    kind: MAP_KINDS.ORGANIC,
    mapId: 'organic-city',
    name: getOrganicVariantLabel(rawVariant),
    variant,
    mapSize: params.mapSize,
    sizeLabel: params.mapSize + ' × ' + params.mapSize + ' m',
    seed: params.seed,
    cityVersion: CITY_GENERATION_VERSION,
    cityReleaseId: CITY_GENERATION_ID,
    params: Object.freeze({ ...params }),
  })
}

// Gemeinsamer Generierungs-Eingang fuer Vorschau und 3D-Ansicht: Presets
// werden mit ihrem Variantenschluessel erzeugt, damit Planung und Name der
// gewaehlten Variante entsprechen; benutzerdefinierte Staedte bleiben reine
// Parametersaetze.
export function buildOrganicGenerationInput(selection, extra = {}) {
  const resolved = resolveMapSelection(selection)
  if (resolved.kind !== MAP_KINDS.ORGANIC) {
    throw new Error('buildOrganicGenerationInput: organische Karte erforderlich')
  }
  const input = { ...resolved.params, ...(extra && typeof extra === 'object' ? extra : {}) }
  if (resolved.variant && resolved.variant !== 'standard' && resolved.variant !== 'custom' &&
      CITY_VARIANTS[resolved.variant] && isOrganicPresetParams(resolved.variant, resolved.params)) {
    input.variant = resolved.variant
  }
  return input
}

export function updateMapSelection(selection, patch = {}) {
  const base = resolveMapSelection(selection)
  if (base.kind === MAP_KINDS.LEGACY) return base
  const p = patch && typeof patch === 'object' ? patch : {}
  const params = {
    ...base.params,
    ...pickNumericOverrides(p.params),
    ...pickNumericOverrides(p.overrides),
    ...pickNumericOverrides(p),
  }
  const rawVariant = p.variant !== undefined ? p.variant : (base.variant === 'custom' ? 'custom' : base.variant)
  return resolveOrganicFormSelection({ variant: rawVariant, params })
}

// Prueft, ob die Generierungsparameter (ohne Seed) dem Preset der Variante
// entsprechen. Seed-Abweichungen aendern nur den Seed, nicht die Variante.
export function isOrganicPresetParams(variantKey, params = {}) {
  const variant = getOrganicVariant(variantKey)
  if (!variant) return false
  const base = normalizeCityParameters(variant.params)
  const normalized = normalizeCityParameters({ ...variant.params, ...pickNumericOverrides(params) })
  return ORGANIC_PARAM_KEYS.every(key => normalized[key] === base[key])
}

// Einheitliche Auswertung der Formulareingaben (Startmenue und Viewer):
// abweichende Generierungsparameter ergeben die Variante 'custom' mit dem
// Namen "Benutzerdefiniert"; reine Seed-Aenderungen behalten das Preset.
export function resolveOrganicFormSelection({ variant = 'standard', params = {} } = {}) {
  const requested = variant === 'custom' ? 'standard' : (getOrganicVariant(variant) ? String(variant) : 'standard')
  const normalized = resolveMapSelection({ kind: 'organic', variant: requested, params })
  const variantKey = variant === 'custom' || !isOrganicPresetParams(requested, normalized.params) ? 'custom' : requested
  return resolveMapSelection({ kind: 'organic', variant: variantKey, params: normalized.params })
}

// Liest die Map-Auswahl aus einem Query-String. Standard ist Legacy; die
// Verkehrsansicht ruft mit { defaultKind: 'organic' } auf.
export function parseMapSelection(search = '', options = {}) {
  const q = search instanceof URLSearchParams ? search : new URLSearchParams(String(search || ''))
  const defaults = options && typeof options === 'object' ? options : {}
  const mapParam = q.get('map')
  let kind = null
  if (mapParam === 'organic' || mapParam === 'organic-city') kind = MAP_KINDS.ORGANIC
  else if (mapParam === 'legacy' || mapParam === 'legacy-grid') kind = MAP_KINDS.LEGACY
  if (!kind) {
    const hasOrganicParam = q.has('variant') || ORGANIC_PARAM_KEYS.some(k => q.has(k)) || q.has('mapSize')
    if (hasOrganicParam) kind = MAP_KINDS.ORGANIC
    else kind = defaults.defaultKind === 'organic' ? MAP_KINDS.ORGANIC : MAP_KINDS.LEGACY
  }
  if (kind === MAP_KINDS.LEGACY) return resolveMapSelection({ kind: 'legacy' })

  const variant = q.get('variant') || 'standard'
  const overrides = {}
  const seed = q.get('seed')
  if (seed !== null && seed !== '') overrides.seed = seed
  for (const key of ORGANIC_PARAM_KEYS) {
    const raw = q.get(key)
    if (raw !== null && raw !== '') overrides[key] = raw
  }
  // Kompakte Alt-/Kurzformen bleiben lesbar, falls sie irgendwo verwendet werden.
  const aliases = { size: 'mapSize', density: 'roadDensity', districts: 'districtCount', buildings: 'buildingCount', height: 'averageBuildingHeight', main: 'mainRoads', side: 'sideRoads', open: 'openSpaceShare', infra: 'infrastructureShare' }
  for (const [alias, key] of Object.entries(aliases)) {
    if (overrides[key] === undefined) {
      const raw = q.get(alias)
      if (raw !== null && raw !== '') overrides[key] = raw
    }
  }
  return resolveMapSelection({ kind: 'organic', variant, params: overrides })
}

// Schreibt die Map-Parameter deterministisch in eine URLSearchParams-Liste.
// Nur vom Varianten-Standard abweichende Parameter werden aufgenommen; der
// Seed wird immer geschrieben, damit die URL die Karte eindeutig festlegt.
export function applyMapSelectionToParams(target, selection) {
  const params = target instanceof URLSearchParams ? target : new URLSearchParams(String(target || ''))
  for (const key of MAP_URL_PARAMS) params.delete(key)
  const resolved = resolveMapSelection(selection)
  if (resolved.kind === MAP_KINDS.LEGACY) {
    params.set('map', 'legacy')
    return params
  }
  const variantKey = resolved.variant === 'custom' ? 'standard' : resolved.variant
  const base = getOrganicVariantBaseParams(variantKey)
  params.set('map', 'organic')
  params.set('variant', resolved.variant)
  params.set('seed', String(resolved.params.seed))
  for (const key of ORGANIC_PARAM_KEYS) {
    if (resolved.variant === 'custom' || resolved.params[key] !== base[key]) {
      params.set(key, String(resolved.params[key]))
    }
  }
  return params
}

export function applyMapSelectionToUrl(url, selection) {
  const target = url instanceof URL ? url : new URL(String(url))
  applyMapSelectionToParams(target.searchParams, selection)
  return target
}

export function selectionToSearch(selection) {
  return applyMapSelectionToParams(new URLSearchParams(), selection).toString()
}

// Start-URL fuer die organische Karte (traffic-sim.html). Extras wie
// vehicles/paused/debug werden unveraendert uebernommen.
export function buildMapLaunchUrl(selection, extras = {}, base = 'traffic-sim.html') {
  const resolved = resolveMapSelection(selection)
  if (resolved.kind === MAP_KINDS.LEGACY) return base === 'traffic-sim.html' ? 'RuhrCity.html?map=legacy' : 'RuhrCity.html?map=legacy'
  const params = applyMapSelectionToParams(new URLSearchParams(), resolved)
  if (extras && typeof extras === 'object') {
    for (const [key, value] of Object.entries(extras)) {
      if (value === undefined || value === null || value === '') continue
      params.set(key, String(value))
    }
  }
  return base + '?' + params.toString()
}

export function describeMapSelection(selection) {
  const resolved = resolveMapSelection(selection)
  if (resolved.kind === MAP_KINDS.LEGACY) {
    return resolved.name + ' · 302 × 302 m · 38-m-Raster · Seed nicht noetig'
  }
  return resolved.name + ' · ' + describeCityParameters(resolved.params)
}

export function buildMenuReturnUrl(locationHref = 'http://localhost/') {
  try {
    return new URL('RuhrCity.html?mapMenu=1', locationHref).toString()
  } catch {
    return 'RuhrCity.html?mapMenu=1'
  }
}

export function getSelectionCacheKey(selection) {
  const resolved = resolveMapSelection(selection)
  if (resolved.kind === MAP_KINDS.LEGACY) return 'legacy-grid'
  return 'organic:' + resolved.variant + ':' + JSON.stringify(resolved.params)
}

// ---------------------------------------------------------------------------
// Vorschaudaten (normalisierte 0..1-Koordinaten, deterministisch)
// ---------------------------------------------------------------------------

export function buildLegacyPreview() {
  const centers = [-133, -95, -57, -19, 19, 57, 95, 133]
  const norm = v => (v + 151) / 302
  const roads = []
  for (const v of centers) {
    roads.push({ x1: norm(v), z1: 0, x2: norm(v), z2: 1, kind: 'main', layer: 0, width: 0.012 })
    roads.push({ x1: 0, z1: norm(v), x2: 1, z2: norm(v), kind: 'main', layer: 0, width: 0.012 })
  }
  for (const v of [-150.6, 150.6]) {
    roads.push({ x1: norm(v), z1: 0, x2: norm(v), z2: 1, kind: 'ring', layer: 0, width: 0.02 })
    roads.push({ x1: 0, z1: norm(v), x2: 1, z2: norm(v), kind: 'ring', layer: 0, width: 0.02 })
  }
  return {
    kind: MAP_KINDS.LEGACY,
    key: 'legacy-grid',
    name: LEGACY_MAP.name,
    mapSize: LEGACY_MAP.mapSize,
    sizeLabel: LEGACY_MAP.sizeLabel,
    seed: null,
    signature: 'legacy-302-38',
    roads,
    garages: [],
    stats: {
      roads: roads.length, nodes: 64, lanes: 0, intersections: 64, buildings: 0,
      parkingGarages: 0, parkingSpots: 0, districts: 0, oneWayRoads: 0,
    },
    notes: ['Bestehendes 38-m-Raster', 'Vorschau: 20 Rasterlinien, 64 Kreuzungsknoten', 'Fussgaenger- und Fahrspiel', 'Eigenes Legacy-Verkehrsnetz'],
  }
}

function normalizeToUnit(value, min, span) {
  return span > 0 ? Math.max(0.02, Math.min(0.98, (value - min) / span)) : 0.5
}

export function buildOrganicPreviewFromCity(city, selection = null) {
  if (!city || !city.network || typeof city.network.getAllRoads !== 'function') {
    throw new Error('buildOrganicPreviewFromCity: gueltige Stadt erforderlich')
  }
  const params = city.params || DEFAULT_CITY_PARAMETERS
  const center = city.layout?.center || { x: 0, z: 0 }
  const mapSize = params.mapSize
  const half = mapSize / 2
  const minX = center.x - half
  const minZ = center.z - half
  const span = mapSize
  const roads = []
  const roadList = city.network.getAllRoads()
  for (const road of roadList) {
    if (!road || !road.start || !road.end) continue
    const start = road.start
    const end = road.end
    const kind = road.type === 'main' || road.type === 'industrial' ? 'main'
      : road.type === 'side' ? 'side'
        : road.type === 'residential' ? 'residential'
          : road.layer < 0 ? 'underground' : road.layer > 0 ? 'upper' : 'access'
    roads.push({
      x1: normalizeToUnit(start.x, minX, span),
      z1: normalizeToUnit(start.z, minZ, span),
      x2: normalizeToUnit(end.x, minX, span),
      z2: normalizeToUnit(end.z, minZ, span),
      kind,
      layer: road.layer ?? 0,
      width: road.type === 'main' ? 0.016 : road.type === 'industrial' ? 0.014 : 0.01,
      oneWay: !!road.oneWay,
    })
  }
  const garages = (city.parkingGarages || []).map(g => ({
    id: g.id,
    kind: g.kind,
    name: g.name,
    x: normalizeToUnit(g.center?.x ?? center.x, minX, span),
    z: normalizeToUnit(g.center?.z ?? center.z, minZ, span),
    levels: [...(g.levels || [])],
    spots: g.spots?.length || 0,
  }))
  const selected = selection ? resolveMapSelection(selection) : resolveMapSelection({ kind: 'organic', params })
  const stats = city.stats || {}
  // Grundstuecksplan (CityGen 1.1): additive Planungsschicht, sofern angehaengt.
  const parcelPlan = city.parcelPlan || null
  const parcelStats = parcelPlan ? {
    version: parcelPlan.version,
    signature: parcelPlan.signature,
    parcels: parcelPlan.stats.parcels,
    blocksWithParcels: parcelPlan.stats.blocksWithParcels,
    blocks: parcelPlan.stats.blocks,
    facilities: parcelPlan.facilities.length,
    totalArea: parcelPlan.stats.totalArea,
    byKind: { ...parcelPlan.stats.parcelsByKind },
    facilityCounts: { ...parcelPlan.stats.facilityCounts },
  } : null
  // Gebaeudeplan (CityGen 1.2.1): additive Schicht auf Stadt + Grundstuecken.
  const buildingPlan = city.buildingPlan || null
  const buildingStats = buildingPlan ? {
    version: buildingPlan.version,
    signature: buildingPlan.signature,
    buildings: buildingPlan.stats.buildings,
    builtParcels: buildingPlan.stats.builtParcels,
    buildableParcels: buildingPlan.stats.buildableParcels,
    unplacedBuildable: buildingPlan.stats.unplacedBuildable,
    publicBuildings: { ...buildingPlan.stats.publicBuildings },
    byType: { ...buildingPlan.stats.byType },
    byShape: { ...buildingPlan.stats.byShape },
    bySubtype: { ...buildingPlan.stats.bySubtype },
    builtArea: buildingPlan.stats.builtArea,
    gfa: buildingPlan.stats.gfa,
    withParking: buildingPlan.stats.withParking,
    withDriveway: buildingPlan.stats.withDriveway,
    withCourtyard: buildingPlan.stats.withCourtyard,
    withYard: buildingPlan.stats.withYard,
    withGarage: buildingPlan.stats.withGarage,
    withTerrace: buildingPlan.stats.withTerrace,
    withBalcony: buildingPlan.stats.withBalcony,
    withRow: buildingPlan.stats.withRow,
    hipRoofs: buildingPlan.stats.hipRoofs,
    flatRoofs: buildingPlan.stats.flatRoofs,
  } : null
  return {
    kind: MAP_KINDS.ORGANIC,
    key: getSelectionCacheKey(selected),
    name: city.name || selected.name,
    mapSize,
    sizeLabel: mapSize + ' × ' + mapSize + ' m',
    seed: params.seed,
    variant: selected.variant,
    signature: city.signature || null,
    parcelStats,
    buildingStats,
    roads,
    garages,
    stats: {
      nodes: stats.nodes ?? 0,
      roads: stats.roads ?? roadList.length,
      lanes: stats.lanes ?? 0,
      intersections: stats.intersections ?? 0,
      buildings: stats.buildings ?? 0,
      parkingGarages: stats.parkingGarages ?? garages.length,
      parkingSpots: stats.parkingSpots ?? 0,
      districts: stats.districts ?? 0,
      oneWayRoads: city.features?.oneWayRoads ?? roadList.filter(r => r.oneWay).length,
    },
    notes: [
      (stats.roads ?? roadList.length) + ' Strassen',
      (stats.lanes ?? 0) + ' Spuren',
      (stats.intersections ?? 0) + ' Kreuzungen',
      garages.length + ' Parkhaeuser/Tiefgaragen',
      parcelStats ? parcelStats.parcels + ' Grundstuecke (' + parcelStats.facilities + ' reservierte Einrichtungen)' : 'Keine Grundstuecksplanung',
      buildingStats ? buildingStats.buildings + ' Gebaeude (CityGen 1.2.1) – davon ' + buildingStats.withRow + ' in Reihen, ' + (buildingStats.bySubtype.villa || 0) + ' Villen, ' + buildingStats.withYard + ' mit Yard' : 'Keine Gebaeudeplanung',
    ],
  }
}

const previewCache = new Map()
const PREVIEW_CACHE_LIMIT = 6

export function getMapPreview(selection, options = {}) {
  const resolved = resolveMapSelection(selection)
  if (resolved.kind === MAP_KINDS.LEGACY) return buildLegacyPreview()
  const key = getSelectionCacheKey(resolved)
  if (!options.force && previewCache.has(key)) return previewCache.get(key)
  const city = generateCity(buildOrganicGenerationInput(resolved))
  attachParcelPlan(city)
  attachBuildingPlan(city)
  const preview = buildOrganicPreviewFromCity(city, resolved)
  previewCache.set(key, preview)
  if (previewCache.size > PREVIEW_CACHE_LIMIT) {
    const oldest = previewCache.keys().next().value
    previewCache.delete(oldest)
  }
  return preview
}

export function clearMapPreviewCache() {
  previewCache.clear()
}

export function getMapPreviewCacheSize() {
  return previewCache.size
}

export function listMapOptions() {
  return {
    legacy: { ...LEGACY_MAP },
    organic: {
      key: 'organic',
      label: 'Organische Grossstadt',
      cityVersion: CITY_GENERATION_VERSION,
      cityReleaseId: CITY_GENERATION_ID,
      variants: ORGANIC_VARIANT_LIST.map(v => ({ key: v.key, label: v.label, shortName: v.shortName, description: v.description, params: { ...v.params, seed: v.params.seed } })),
      limits: { ...CITY_PARAMETER_LIMITS },
    },
  }
}

// ---------------------------------------------------------------------------
// Sauberer Map-Wechsel: Reset-Hooks laufen in fester Reihenfolge, bevor die
// neue Karte geladen wird. So koennen Fahrzeuge, Graph, Ampeln, Debug-Fokus,
// Kamera und UI nicht aus der vorherigen Karte uebrig bleiben.
// ---------------------------------------------------------------------------
export function createMapSession(initialSelection = null) {
  const resets = []
  let current = initialSelection ? resolveMapSelection(initialSelection) : null
  let generation = current ? 1 : 0
  let switchCount = 0
  let lastResetLog = []

  function registerReset(name, fn) {
    if (!name || typeof fn !== 'function') throw new Error('createMapSession: Name und Reset-Funktion erforderlich')
    if (resets.some(r => r.name === name)) throw new Error('createMapSession: Reset-Hook "' + name + '" bereits registriert')
    resets.push({ name, fn })
    return () => {
      const idx = resets.findIndex(r => r.name === name)
      if (idx >= 0) resets.splice(idx, 1)
    }
  }

  function switchTo(input, loader, options = {}) {
    const next = resolveMapSelection(input)
    const initial = !!options.initial || !current
    const previous = current
    const log = []
    const errors = []
    if (!initial) {
      for (const hook of resets) {
        try {
          hook.fn({ previous, next, generation })
          log.push({ name: hook.name, ok: true })
        } catch (err) {
          log.push({ name: hook.name, ok: false, error: err && err.message ? err.message : String(err) })
          errors.push({ name: hook.name, error: err })
        }
      }
      if (errors.length) {
        const err = new Error('Map-Wechsel abgebrochen: Reset fehlgeschlagen (' + errors.map(e => e.name).join(', ') + ')')
        err.resetErrors = errors
        throw err
      }
    }
    const nextGeneration = generation + 1
    let loaded = null
    if (typeof loader === 'function') {
      loaded = loader(next, { previous, generation: nextGeneration, initial, switchCount })
    }
    generation = nextGeneration
    current = next
    if (!initial) switchCount++
    lastResetLog = log
    return { selection: next, generation, switchCount, resets: log, loaded }
  }

  return {
    registerReset,
    switchTo,
    getSelection: () => current,
    getGeneration: () => generation,
    getSwitchCount: () => switchCount,
    getLastResetLog: () => lastResetLog.slice(),
    getResetNames: () => resets.map(r => r.name),
  }
}
