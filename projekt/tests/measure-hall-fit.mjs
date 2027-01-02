// Messskript Building-Plan 1.2.2: erzeugt fuer alle vier organischen
// Stadtvarianten die Hallen- und Einrichtungs-Kennzahlen (Bauflaeche/Baufenster
// Mittel, Median, Anteil >= 60 %, Formen und Layouts, Hof-/Ladezonenflaechen,
// funktionale Obergrenzen, Yard-Pflichtfaelle, ungebaute Parzellen, Laufzeit
// und Speicher nach der Planung).
// Aufruf: node tests/measure-hall-fit.mjs [> datei.json]
import { performance } from 'node:perf_hooks'
import { generateCity } from '../RuhrCity/src/city/city-generator.js'
import { resolveMapSelection, buildOrganicGenerationInput } from '../RuhrCity/src/maps/map-manager.js'
import { attachParcelPlan } from '../RuhrCity/src/parcels/parcel-generator.js'
import { attachBuildingPlan, BUILDING_PLAN_VERSION, BUILDING_PLAN_ID } from '../RuhrCity/src/buildings/building-generator.js'
import { measureMorphology, r3 } from './helpers/morphology-metrics.mjs'

export const HALL_FIT_VARIANTS = ['standard', 'metropolis', 'gardenCity', 'industryHub']

function mb(bytes) {
  return Math.round((bytes / (1024 * 1024)) * 10) / 10
}

export function measureHallFit() {
  const out = {
    planVersion: BUILDING_PLAN_VERSION,
    planId: BUILDING_PLAN_ID,
    runtime: 'Node.js ' + process.version,
    v8: process.versions.v8,
    variants: {},
  }
  for (const variant of HALL_FIT_VARIANTS) {
    const sel = resolveMapSelection({ kind: 'organic', variant })
    const t0 = performance.now()
    const city = generateCity(buildOrganicGenerationInput(sel))
    const t1 = performance.now()
    const pp = attachParcelPlan(city)
    const t2 = performance.now()
    const plan = attachBuildingPlan(city)
    const t3 = performance.now()
    const m = measureMorphology(pp, plan)
    const fit = m.buildingFit
    const mem = process.memoryUsage()
    out.variants[variant] = {
      seed: sel.seed,
      citySignature: city.signature || null,
      parcelSignature: pp.signature,
      buildingSignature: plan.signature,
      runtimeMs: {
        city: r3(t1 - t0),
        parcel: r3(t2 - t1),
        building: r3(t3 - t2),
        total: r3(t3 - t0),
      },
      memoryMB: { heapUsed: mb(mem.heapUsed), heapTotal: mb(mem.heapTotal), rss: mb(mem.rss) },
      buildings: plan.stats.buildings,
      builtParcels: plan.stats.builtParcels,
      buildableParcels: plan.stats.buildableParcels,
      unplacedBuildable: plan.stats.unplacedBuildable,
      unplacedByReason: plan.stats.unplacedByReason,
      yardRequired: m.indAll.yardRequired,
      yardRequiredMissing: m.indAll.yardRequiredMissing,
      functionalShareMean: m.indAll.functionalShareMean,
      functionalShare55: m.indAll.functionalShare55,
      halls: fit.halls,
      facilityHalls: fit.facilityHalls,
      allHalls: fit.allHalls,
      facilities: fit.facilities,
      layouts: fit.layouts,
      courtyards: fit.courtyards,
      loading: fit.loading,
    }
  }
  return out
}

if (process.argv[1] && process.argv[1].endsWith('measure-hall-fit.mjs')) {
  const res = measureHallFit()
  res.createdAt = new Date().toISOString()
  console.log(JSON.stringify(res, null, 2))
}
