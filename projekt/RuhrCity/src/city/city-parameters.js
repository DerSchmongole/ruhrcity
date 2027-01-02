// Parameter, Grenzwerte und benannte Stadtvarianten des organischen
// Stadtgenerators. Keine Abhaengigkeit vom Legacy-Spiel oder vom Raster.
import { clamp } from './geometry.js'

export const DEFAULT_CITY_PARAMETERS = Object.freeze({
  mapSize: 1700,
  seed: 20261218,
  roadDensity: 0.6,
  districtCount: 10,
  buildingCount: 850,
  averageBuildingHeight: 20,
  mainRoads: 6,
  sideRoads: 22,
  openSpaceShare: 0.16,
  infrastructureShare: 0.12,
})

export const CITY_PARAMETER_LIMITS = Object.freeze({
  mapSize: [700, 4000],
  seed: [0, 4294967295],
  roadDensity: [0.2, 1],
  districtCount: [5, 16],
  buildingCount: [20, 3200],
  averageBuildingHeight: [4, 100],
  mainRoads: [3, 12],
  sideRoads: [4, 48],
  openSpaceShare: [0.04, 0.45],
  infrastructureShare: [0.02, 0.35],
})

// Mindestens zwei Stadtvarianten entstehen ausschliesslich aus Seed und
// Parametern desselben Generators.
export const CITY_VARIANTS = Object.freeze({
  metropolis: Object.freeze({
    key: 'metropolis',
    label: 'Ruhr-Metropole',
    description: 'Grosse, dichte Stadt mit vielen Hauptachsen, Hochhausvierteln und Industrie am Rand.',
    params: Object.freeze({
      mapSize: 1900,
      seed: 71023,
      roadDensity: 0.68,
      districtCount: 11,
      buildingCount: 950,
      averageBuildingHeight: 24,
      mainRoads: 7,
      sideRoads: 26,
      openSpaceShare: 0.14,
      infrastructureShare: 0.13,
    }),
  }),
  gardenCity: Object.freeze({
    key: 'gardenCity',
    label: 'Gartenstadt',
    description: 'Kompakte, gruene Stadt mit vielen Parks, kleineren Strassen und niedriger Bebauung.',
    params: Object.freeze({
      mapSize: 1500,
      seed: 42017,
      roadDensity: 0.46,
      districtCount: 8,
      buildingCount: 520,
      averageBuildingHeight: 11,
      mainRoads: 5,
      sideRoads: 16,
      openSpaceShare: 0.30,
      infrastructureShare: 0.07,
    }),
  }),
  industryHub: Object.freeze({
    key: 'industryHub',
    label: 'Industrie- und Hafenstadt',
    description: 'Weitlaeufige Stadt mit breiten Achsen, grossen Industriegebieten und viel Infrastruktur.',
    params: Object.freeze({
      mapSize: 2200,
      seed: 90311,
      roadDensity: 0.58,
      districtCount: 9,
      buildingCount: 650,
      averageBuildingHeight: 16,
      mainRoads: 7,
      sideRoads: 24,
      openSpaceShare: 0.16,
      infrastructureShare: 0.20,
    }),
  }),
})

export const CITY_VARIANT_LIST = Object.freeze(Object.values(CITY_VARIANTS))

// Deterministischer Unter-Seed fuer einzelne Generierungsschritte.
export function deriveSeed(seed, salt) {
  let h = ((Number(seed) >>> 0) ^ 0x9e3779b9) >>> 0
  const text = String(salt)
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i)
    h = Math.imul(h, 16777619) >>> 0
  }
  h ^= h >>> 13
  h = Math.imul(h, 0x5bd1e995) >>> 0
  h ^= h >>> 15
  return h >>> 0
}

function toNumber(value, fallback) {
  if (value === undefined || value === null || value === '') return fallback
  const n = typeof value === 'number' ? value : Number(value)
  return Number.isFinite(n) ? n : fallback
}

function clampParam(key, value) {
  const [min, max] = CITY_PARAMETER_LIMITS[key]
  return clamp(value, min, max)
}

// Normalisiert, begrenzt und rundet Parameter. Gleiche Eingaben ergeben
// immer exakt dieselben Parameter (wichtig fuer Reproduzierbarkeit).
export function normalizeCityParameters(input = {}) {
  const src = input && typeof input === 'object' ? input : {}
  const seedRaw = toNumber(src.seed, DEFAULT_CITY_PARAMETERS.seed)
  const seed = Math.floor(((seedRaw % 4294967296) + 4294967296) % 4294967296)
  return {
    mapSize: Math.round(clampParam('mapSize', toNumber(src.mapSize, DEFAULT_CITY_PARAMETERS.mapSize))),
    seed,
    roadDensity: Math.round(clampParam('roadDensity', toNumber(src.roadDensity, DEFAULT_CITY_PARAMETERS.roadDensity)) * 1000) / 1000,
    districtCount: Math.round(clampParam('districtCount', toNumber(src.districtCount, DEFAULT_CITY_PARAMETERS.districtCount))),
    buildingCount: Math.round(clampParam('buildingCount', toNumber(src.buildingCount, DEFAULT_CITY_PARAMETERS.buildingCount))),
    averageBuildingHeight: Math.round(clampParam('averageBuildingHeight', toNumber(src.averageBuildingHeight, DEFAULT_CITY_PARAMETERS.averageBuildingHeight)) * 10) / 10,
    mainRoads: Math.round(clampParam('mainRoads', toNumber(src.mainRoads, DEFAULT_CITY_PARAMETERS.mainRoads))),
    sideRoads: Math.round(clampParam('sideRoads', toNumber(src.sideRoads, DEFAULT_CITY_PARAMETERS.sideRoads))),
    openSpaceShare: Math.round(clampParam('openSpaceShare', toNumber(src.openSpaceShare, DEFAULT_CITY_PARAMETERS.openSpaceShare)) * 1000) / 1000,
    infrastructureShare: Math.round(clampParam('infrastructureShare', toNumber(src.infrastructureShare, DEFAULT_CITY_PARAMETERS.infrastructureShare)) * 1000) / 1000,
  }
}

// Akzeptiert entweder direkte Parameter oder { variant, ...overrides }.
export function resolveCityParameters(input = {}) {
  if (!input || typeof input !== 'object') return normalizeCityParameters({})
  const { variant, ...rest } = input
  if (variant !== undefined && variant !== null) {
    const preset = CITY_VARIANTS[variant]
    if (!preset) throw new Error('Unbekannte Stadtvariante "' + variant + '" (erlaubt: ' + Object.keys(CITY_VARIANTS).join(', ') + ')')
    return normalizeCityParameters({ ...preset.params, ...rest })
  }
  return normalizeCityParameters(input)
}

export function describeCityParameters(params) {
  return params.mapSize + ' m · Seed ' + params.seed + ' · Dichte ' + params.roadDensity +
    ' · ' + params.districtCount + ' Viertel · ' + params.buildingCount + ' Gebaeude · Ø ' +
    params.averageBuildingHeight + ' m · ' + params.mainRoads + ' Hauptachsen · ' +
    params.sideRoads + ' Nebenachsen · Frei ' + Math.round(params.openSpaceShare * 100) +
    '% · Infrastruktur ' + Math.round(params.infrastructureShare * 100) + '%'
}
