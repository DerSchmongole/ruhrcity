// Versionierte Stadtgenerierungs-Version von RuhrCity.
// Reine Konstanten und Metadaten ohne DOM-, Three.js- oder Spielabhaengigkeiten.
// Die technische Pruefmanifest-Datei liegt unter releases/citygen-v1.0.0.json.
export const CITY_GENERATION_ID = 'ruhrcity-citygen-1.0.0'
export const CITY_GENERATION_VERSION = '1.0.0'
export const CITY_GENERATION_RELEASED_AT = '2026-12-30'
export const CITY_GENERATION_BASE = 'Phase 2C-3 WP2-2G-7H (G1 Variante A)'
export const CITY_RELEASE_MANIFEST = 'releases/citygen-v1.0.0.json'

// Die vier benannten, deterministisch erzeugten Staedte dieser Version.
// "standard" ist der Standardparametersatz, die uebrigen sind Presets aus
// city-parameters.js. Alle entstehen aus demselben Generator.
export const CITY_GENERATION_CITIES = Object.freeze([
  Object.freeze({ key: 'standard', variant: 'standard', label: 'Organische Stadt', seed: 20261218 }),
  Object.freeze({ key: 'metropolis', variant: 'metropolis', label: 'Ruhr-Metropole', seed: 71023 }),
  Object.freeze({ key: 'gardenCity', variant: 'gardenCity', label: 'Gartenstadt', seed: 42017 }),
  Object.freeze({ key: 'industryHub', variant: 'industryHub', label: 'Industrie- und Hafenstadt', seed: 90311 }),
])

export function cityReleaseLabel() {
  return 'Stadtversion ' + CITY_GENERATION_VERSION
}

export function describeCityRelease() {
  return cityReleaseLabel() + ' (' + CITY_GENERATION_ID + ', ' + CITY_GENERATION_RELEASED_AT + ')'
}
