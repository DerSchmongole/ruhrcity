// Versionierte Stadtgenerierungs-Version von RuhrCity.
// Reine Konstanten und Metadaten ohne DOM-, Three.js- oder Spielabhaengigkeiten.
// Die technische Pruefmanifest-Datei liegt unter releases/citygen-v1.2.1.json.
// Die Vorgaengerversionen 1.0.0, 1.1.0 und 1.2.0 bleiben als historische Manifeste erhalten.
export const CITY_GENERATION_ID = 'ruhrcity-citygen-1.2.1'
export const CITY_GENERATION_VERSION = '1.2.1'
export const CITY_GENERATION_RELEASED_AT = '2026-12-31'
export const CITY_GENERATION_BASE = 'CityGen 1.0.0 (Phase 2C-3 WP2-2G-7H, G1 Variante A) + organische Grundstuecks- und Bauflaechengenerierung (Parcel-Plan 1.2) + Stadtmorphologie und Gebaeudeproportionen (Building-Plan 1.2.2, Morphologie 1.2.1)'
export const CITY_RELEASE_MANIFEST = 'releases/citygen-v1.2.1.json'
export const CITY_GENERATION_HISTORY = Object.freeze([
  Object.freeze({ version: '1.0.0', id: 'ruhrcity-citygen-1.0.0', manifest: 'releases/citygen-v1.0.0.json' }),
  Object.freeze({ version: '1.1.0', id: 'ruhrcity-citygen-1.1.0', manifest: 'releases/citygen-v1.1.0.json' }),
  Object.freeze({ version: '1.2.0', id: 'ruhrcity-citygen-1.2.0', manifest: 'releases/citygen-v1.2.0.json' }),
])

// Die vier benannten, deterministisch erzeugten Staedte dieser Version.
// "standard" ist der Standardparametersatz, die uebrigen sind Presets aus
// city-parameters.js. Alle entstehen aus demselben Generator; die Stadt selbst
// ist gegenueber 1.0.0 unveraendert, zusaetzlich entstehen je Stadt ein
// Grundstuecksplan (Parcel-Plan 1.2) und ein Gebaeudeplan (Building-Plan 1.2.2
// mit Morphologie-Profilen 1.2.1).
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
