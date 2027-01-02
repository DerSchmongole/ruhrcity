// Messskript CityGen 1.2.1: erzeugt fuer alle vier organischen Stadtvarianten
// die Morphologie-Kennzahlen als JSON (fuer Bericht/Vorher-Nachher-Vergleich).
// Aufruf: node tests/measure-morphology.mjs [> datei.json]
import { generateCity } from '../RuhrCity/src/city/city-generator.js'
import { resolveMapSelection, buildOrganicGenerationInput } from '../RuhrCity/src/maps/map-manager.js'
import { attachParcelPlan } from '../RuhrCity/src/parcels/parcel-generator.js'
import { attachBuildingPlan } from '../RuhrCity/src/buildings/building-generator.js'
import { measureMorphology } from './helpers/morphology-metrics.mjs'

const VARIANTS = ['standard', 'metropolis', 'gardenCity', 'industryHub']

export function measureAll() {
  const out = {}
  for (const variant of VARIANTS) {
    const city = generateCity(buildOrganicGenerationInput(resolveMapSelection({ kind: 'organic', variant })))
    const pp = attachParcelPlan(city)
    const plan = attachBuildingPlan(city)
    const m = measureMorphology(pp, plan)
    out[variant] = {
      ...m,
      citySignature: city.signature || null,
      parcelStats: pp.stats,
    }
  }
  return out
}

if (process.argv[1] && process.argv[1].endsWith('measure-morphology.mjs')) {
  console.log(JSON.stringify(measureAll(), null, 2))
}
