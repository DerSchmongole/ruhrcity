// Veroeffentlichungstest Stadtgenerierung 1.2.1: Version, Manifest, Hashes,
// Sollwerte der vier Staedte (Stadt 1.0.0 unveraendert + Grundstuecksplan 1.2
// + Gebaeudeplan 1.2.2 + Morphologie 1.2.1), Variantendurchreichung in der
// Vorschau, unveraenderte Legacy-Auswahl, Stadtuebersicht der Kamera und
// Einbindung der Gebaeudeansicht.
import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import crypto from 'node:crypto'
import { fileURLToPath } from 'node:url'
import { generateCity } from '../RuhrCity/src/city/city-generator.js'
import {
  CITY_GENERATION_ID,
  CITY_GENERATION_VERSION,
  CITY_GENERATION_RELEASED_AT,
  CITY_GENERATION_BASE,
  CITY_RELEASE_MANIFEST,
  CITY_GENERATION_CITIES,
  CITY_GENERATION_HISTORY,
  describeCityRelease,
} from '../RuhrCity/src/releases/city-release.js'
import { attachParcelPlan, PARCEL_PLAN_VERSION } from '../RuhrCity/src/parcels/parcel-generator.js'
import { attachBuildingPlan, BUILDING_PLAN_VERSION, BUILDING_PLAN_ID, BUILDING_TYPES, BUILDING_TYPE_ORDER, PUBLIC_BUILDING_SUBTYPES } from '../RuhrCity/src/buildings/building-generator.js'
import { FACILITY_AREA_CAPS, LAYOUT_DEFS, HALL_LAYOUT_ORDER, FACILITY_LAYOUT_ORDER } from '../RuhrCity/src/buildings/complex-fit.js'
import {
  MAP_KINDS,
  LEGACY_MAP,
  resolveMapSelection,
  resolveOrganicFormSelection,
  buildOrganicGenerationInput,
  getMapPreview,
  clearMapPreviewCache,
} from '../RuhrCity/src/maps/map-manager.js'
import { cameraTargetForLayer } from '../RuhrCity/src/traffic/traffic-camera.js'
import { MORPHOLOGY_VERSION } from '../RuhrCity/src/morphology/profiles.js'
import { measureMorphology } from './helpers/morphology-metrics.mjs'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const root = path.resolve(__dirname, '..')
const unityRoot = path.join(root, 'RuhrCity')
const readUnity = rel => fs.readFileSync(path.join(unityRoot, rel))
const sha256 = buf => crypto.createHash('sha256').update(buf).digest('hex')

const manifest = JSON.parse(readUnity(CITY_RELEASE_MANIFEST))

test('Stadtversion 1.2.1: Konstanten und Release-Modul sind konsistent', () => {
  assert.equal(CITY_GENERATION_ID, 'ruhrcity-citygen-1.2.1')
  assert.equal(CITY_GENERATION_VERSION, '1.2.1')
  assert.equal(CITY_GENERATION_RELEASED_AT, '2026-12-31')
  assert.equal(CITY_GENERATION_BASE, 'CityGen 1.0.0 (Phase 2C-3 WP2-2G-7H, G1 Variante A) + organische Grundstuecks- und Bauflaechengenerierung (Parcel-Plan 1.2) + Stadtmorphologie und Gebaeudeproportionen (Building-Plan 1.2.2, Morphologie 1.2.1)')
  assert.equal(CITY_RELEASE_MANIFEST, 'releases/citygen-v1.2.1.json')
  assert.match(describeCityRelease(), /Stadtversion 1\.2\.1 \(ruhrcity-citygen-1\.2\.1, 2026-12-31\)/)
  assert.equal(CITY_GENERATION_CITIES.length, 4)
  assert.deepEqual(CITY_GENERATION_CITIES.map(c => c.key), ['standard', 'metropolis', 'gardenCity', 'industryHub'])
  // Vorgaengerversionen bleiben als Historie erhalten.
  assert.deepEqual(CITY_GENERATION_HISTORY.map(h => h.version), ['1.0.0', '1.1.0', '1.2.0'])
  for (const [i, id] of ['ruhrcity-citygen-1.0.0', 'ruhrcity-citygen-1.1.0', 'ruhrcity-citygen-1.2.0'].entries()) {
    assert.equal(CITY_GENERATION_HISTORY[i].id, id)
    assert.equal(CITY_GENERATION_HISTORY[i].manifest, 'releases/citygen-v' + CITY_GENERATION_HISTORY[i].version + '.json')
    const old = JSON.parse(readUnity(CITY_GENERATION_HISTORY[i].manifest))
    assert.equal(old.version, CITY_GENERATION_HISTORY[i].version)
    assert.equal(old.id, id)
  }
  assert.equal(manifest.supersedes, 'ruhrcity-citygen-1.2.0')
})

test('Release-Modul ist frei von DOM-, Three.js- und Spielabhaengigkeiten', () => {
  const src = readUnity('src/releases/city-release.js').toString('utf8')
  assert.doesNotMatch(src, /\b(document|window|THREE|localStorage|fetch)\b/)
})

test('Manifest: Schema, Version und SHA-256-Pruefsummen aller Generator- und Integrationsdateien stimmen', () => {
  assert.equal(manifest.schema, 'ruhrcity.citygen.release/1')
  assert.equal(manifest.id, CITY_GENERATION_ID)
  assert.equal(manifest.version, CITY_GENERATION_VERSION)
  assert.equal(manifest.releasedAt, CITY_GENERATION_RELEASED_AT)
  assert.equal(manifest.base, CITY_GENERATION_BASE)
  assert.equal(manifest.cityVersion.module, 'src/releases/city-release.js')
  assert.equal(manifest.cityVersion.parcelPlan.version, PARCEL_PLAN_VERSION)
  assert.equal(manifest.cityVersion.parcelPlan.module, 'src/parcels/parcel-generator.js')
  assert.equal(manifest.cityVersion.buildingPlan.version, BUILDING_PLAN_VERSION)
  assert.equal(manifest.cityVersion.buildingPlan.id, BUILDING_PLAN_ID)
  assert.equal(manifest.cityVersion.buildingPlan.module, 'src/buildings/building-generator.js')
  assert.equal(manifest.cityVersion.morphology.version, MORPHOLOGY_VERSION)
  assert.equal(manifest.cityVersion.morphology.module, 'src/morphology/profiles.js')
  assert.equal(BUILDING_PLAN_VERSION, 'building-plan-1.2.2')
  assert.equal(BUILDING_PLAN_ID, 'ruhrcity-buildings-1.2.2')
  assert.equal(PARCEL_PLAN_VERSION, 'parcel-plan-1.2')
  assert.equal(MORPHOLOGY_VERSION, 'morphology-1.2.1')
  assert.deepEqual(manifest.cityVersion.history.map(h => h.version), ['1.0.0', '1.1.0', '1.2.0'])
  assert.ok(manifest.files.generator['src/parcels/parcel-generator.js'], 'Grundstuecksmodul fehlt in der Generatorgruppe')
  assert.ok(manifest.files.generator['src/buildings/building-generator.js'], 'Gebaeudemodul fehlt in der Generatorgruppe')
  assert.ok(manifest.files.generator['src/buildings/complex-fit.js'], 'Komplexmodul fehlt in der Generatorgruppe')
  assert.ok(manifest.files.generator['src/morphology/profiles.js'], 'Morphologie-Modul fehlt in der Generatorgruppe')
  assert.ok(manifest.files.generator['src/city/city-generator.js'] && manifest.files.generator['src/city/city-parameters.js'] && manifest.files.generator['src/city/organic-road-generator.js'], 'Stadtgenerator-Dateien fehlen')
  const groups = [manifest.files.generator, manifest.files.integration]
  let checked = 0
  for (const group of groups) {
    for (const [rel, meta] of Object.entries(group)) {
      const buf = readUnity(rel)
      assert.match(meta.sha256, /^[0-9a-f]{64}$/, rel)
      assert.equal(sha256(buf), meta.sha256, 'SHA-256 abweichend: ' + rel)
      assert.equal(buf.length, meta.bytes, 'Groesse abweichend: ' + rel)
      checked++
    }
  }
  assert.ok(checked >= 10)
  assert.equal(sha256(readUnity('RuhrCity.html')), manifest.unchangedProtected.ruhrCityHtmlSha256)
  // Der Stadtkern (Stadtgenerierung 1.0.0) ist unveraendert: gleiche Hashes wie im historischen Manifest.
  const old = JSON.parse(readUnity(CITY_GENERATION_HISTORY[0].manifest))
  for (const key of ['src/city/city-generator.js', 'src/city/city-parameters.js', 'src/city/organic-road-generator.js']) {
    assert.deepEqual(manifest.files.generator[key], old.files.generator[key], 'Stadtkern unveraendert: ' + key)
  }
  // Gegenueber 1.2.0 unveraendert: Fahrmodell, Vorschau, Kamera, Seite,
  // server.mjs, site/* und die historischen Manifeste 1.0.0/1.1.0/1.2.0.
  const prev = JSON.parse(readUnity('releases/citygen-v1.2.0.json'))
  for (const key of ['src/traffic/drive-model.js', 'src/maps/map-preview.js', 'src/traffic/traffic-camera.js', 'traffic-sim.html']) {
    assert.deepEqual(manifest.files.integration[key], prev.files.integration[key], 'Geschuetzt/unveraendert: ' + key)
    assert.deepEqual(manifest.unchangedProtected.protectedFiles[key], prev.files.integration[key], 'Schutz-Hash gegen 1.2.0: ' + key)
  }
  assert.equal(manifest.unchangedProtected.ruhrCityHtmlSha256, prev.unchangedProtected.ruhrCityHtmlSha256)
  for (const rel of ['server.mjs', 'site/manifest.json', 'site/public/index.html', 'site/worker.js']) {
    const meta = manifest.unchangedProtected.protectedFiles[rel]
    assert.ok(meta, 'Schutz-Hash fehlt: ' + rel)
    const buf = fs.readFileSync(path.join(root, rel))
    assert.equal(sha256(buf), meta.sha256, 'Schutz-Hash abweichend: ' + rel)
    assert.equal(buf.length, meta.bytes, rel)
  }
  assert.deepEqual(Object.keys(manifest.unchangedProtected.historicalManifests).sort(), ['releases/citygen-v1.0.0.json', 'releases/citygen-v1.1.0.json', 'releases/citygen-v1.2.0.json'])
  for (const [rel, meta] of Object.entries(manifest.unchangedProtected.historicalManifests)) {
    const version = rel.match(/v([0-9.]+)\.json$/)[1]
    assert.equal(meta.version, version)
    const buf = readUnity(rel)
    assert.equal(sha256(buf), meta.sha256, 'historisches Manifest unveraendert: ' + rel)
    assert.equal(buf.length, meta.bytes, rel)
    assert.equal(JSON.parse(buf).version, version)
  }
  // Die Planungsschichten 1.2 (Grundstuecke) und 1.2.1 (Gebaeude, Morphologie)
  // sind gegenueber 1.2.0 weiterentwickelt.
  assert.notDeepEqual(manifest.files.generator['src/parcels/parcel-generator.js'], prev.files.generator['src/parcels/parcel-generator.js'])
  assert.notDeepEqual(manifest.files.generator['src/buildings/building-generator.js'], prev.files.generator['src/buildings/building-generator.js'])
  // Plan-Metadaten: Parcel-Plan 1.2, Building-Plan 1.2.1 mit neuen Untertypen,
  // Morphologie-Sollwerte 1.2.1.
  assert.equal(manifest.parcelPlan.version, PARCEL_PLAN_VERSION)
  assert.equal(manifest.parcelPlan.id, 'ruhrcity-parcels-1.2')
  assert.equal(manifest.buildingPlan.version, BUILDING_PLAN_VERSION)
  assert.equal(manifest.buildingPlan.id, BUILDING_PLAN_ID)
  assert.equal(manifest.morphology.version, MORPHOLOGY_VERSION)
  assert.ok(manifest.morphology.targets && manifest.morphology.targets.core && manifest.morphology.targets.industry, 'Morphologie-Sollwerte fehlen')
  assert.deepEqual(manifest.buildingPlan.types.map(t => t.key).sort(), [...BUILDING_TYPE_ORDER].sort())
  assert.equal(BUILDING_TYPE_ORDER.length, 9)
  for (const t of manifest.buildingPlan.types) assert.equal(t.label, BUILDING_TYPES[t.key].label)
  assert.deepEqual(manifest.buildingPlan.publicSubtypes.map(s => s.key).sort(), Object.keys(PUBLIC_BUILDING_SUBTYPES).sort())
  assert.deepEqual(manifest.buildingPlan.shapes.map(s => s.key).sort(), ['campus', 'courtyard', 'lShape', 'rect', 'tShape', 'uShape'])
  assert.deepEqual(Object.keys(manifest.buildingPlan.layouts).sort(), Object.keys(LAYOUT_DEFS).sort())
  assert.deepEqual(manifest.buildingPlan.facilityAreaCaps, FACILITY_AREA_CAPS)
  assert.deepEqual(manifest.buildingPlan.hallLayoutOrder, HALL_LAYOUT_ORDER)
  assert.deepEqual(manifest.buildingPlan.facilityLayoutOrder, FACILITY_LAYOUT_ORDER)
  assert.equal(manifest.buildingPlan.complexFitModule, 'src/buildings/complex-fit.js')
  assert.ok(manifest.buildingPlan.loadingZoneRule && manifest.buildingPlan.loadingZoneRule.standardLength === 12 && manifest.buildingPlan.loadingZoneRule.exceptionMinLength === 6)
  for (const sub of ['compactHouse', 'house', 'townhouse', 'rowHouse', 'villa', 'urbanBlock', 'rowShop']) {
    assert.ok(manifest.buildingPlan.subtypeSpecs[sub], 'Untertyp-Specs fehlen: ' + sub)
  }
})

test('Vier Staedte: Manifest fuehrt je Stadt Node- und Browser-Sollwerte', () => {
  assert.equal(manifest.cities.length, 4)
  for (const entry of manifest.cities) {
    const sel = resolveMapSelection({ kind: 'organic', variant: entry.key })
    assert.equal(sel.variant, entry.variant)
    assert.equal(sel.seed, entry.seed)
    assert.equal(sel.name, entry.key === 'standard' ? 'Organische Grossstadt (Standard)' : entry.name)
    assert.deepEqual({ ...sel.params }, entry.params)
    for (const env of ['node', 'browser']) {
      const m = entry[env]
      assert.match(m.signature, /^city-[0-9a-f]{8}$/)
      assert.equal(m.valid, true)
      assert.ok(m.roads > 100 && m.lanes > 1000 && m.garages >= 2 && m.parkingSpots >= 20)
    }
    // Engine-Unterschiede sind klein und dokumentiert (Gleitkomma in V8-Builds).
    assert.equal(entry.node.roads, entry.browser.roads)
    assert.ok(Math.abs(entry.node.lanes - entry.browser.lanes) <= 8, entry.key + ' Spuren')
    assert.ok(Math.abs(entry.node.intersections - entry.browser.intersections) <= 2, entry.key + ' Kreuzungen')
    assert.equal(entry.node.buildings, entry.browser.buildings)
    assert.equal(entry.node.districts, entry.browser.districts)
    assert.notEqual(entry.node.signature, entry.browser.signature)
    // Grundstuecksplan 1.1: eigene Sollwerte je Engine, Stadtwerte bleiben die der 1.0.0.
    for (const env of ['node', 'browser']) {
      const p = entry[env].parcel
      assert.ok(p, entry.key + ' ' + env + ': Grundstuecks-Sollwerte fehlen')
      assert.equal(p.version, PARCEL_PLAN_VERSION)
      assert.match(p.signature, /^parcel-[0-9a-f]{8}$/)
      assert.ok(p.parcels >= 100 && p.blocksWithParcels <= entry[env].blocks && p.blocksWithParcels / entry[env].blocks > 0.9)
      assert.ok(p.facilities >= 15)
      assert.ok(p.totalArea > 100000 && p.envelopeArea > 0 && p.envelopeArea < p.totalArea)
      assert.ok(p.residents > 0 && p.jobs > 0)
      // Gebaeudeplan 1.2: eigene Sollwerte je Engine, getrennt von Stadt und Grundstueck.
      const b = entry[env].building
      assert.ok(b, entry.key + ' ' + env + ': Gebaeude-Sollwerte fehlen')
      assert.equal(b.version, BUILDING_PLAN_VERSION)
      assert.match(b.signature, /^build-[0-9a-f]{8}$/)
      assert.ok(b.buildings >= 80 && b.builtParcels === b.buildings)
      assert.equal(b.builtParcels + b.unplaced, b.buildableParcels)
      assert.ok(b.unplaced <= Math.max(3, Math.round(b.buildableParcels * 0.04)), entry.key + ' ' + env + ': zu viele unbebaute Grundstuecke')
      assert.ok(b.buildableParcels < p.parcels, 'bebaubare Grundstuecke sind Teilmenge der Parzellen')
      assert.ok(b.builtArea > 10000 && b.gfa > b.builtArea)
      assert.ok(b.withParking > 0 && b.withDriveway > 0 && b.withCourtyard > 0)
      assert.ok(b.parkingSpaces > 0 && b.gabledRoofs > 0 && b.nonRectangular > 0)
      assert.equal(Object.values(b.byType).reduce((a, v) => a + v, 0), b.buildings)
      assert.equal(Object.values(b.byShape).reduce((a, v) => a + v, 0), b.buildings)
      assert.equal(Object.values(b.byLayout).reduce((a, v) => a + v, 0), b.buildings)
      for (const key of ['withLoadingZone', 'loadingZoneExceptions', 'loadingZoneMissing', 'multiPartBuildings', 'rotatedBuildings', 'withServiceBand', 'serviceBandFallback', 'complexBuildings']) {
        assert.ok(Number.isInteger(b[key]) && b[key] >= 0, entry.key + ' ' + env + ': ' + key)
      }
      assert.equal(b.loadingZoneMissing, 0)
      assert.ok(b.withLoadingZone > 0 && b.multiPartBuildings > 0 && b.rotatedBuildings > 0 && b.complexBuildings > 0, entry.key + ' ' + env + ': Gebaeudegrundrisse fehlen')
      // CityGen 1.2.1: Untertypen, Dachformen, Freiraum und Reihen.
      assert.equal(Object.values(b.bySubtype).reduce((a, v) => a + v, 0), b.buildings)
      assert.equal(b.gabledRoofs + b.hipRoofs + b.flatRoofs, b.buildings, 'jedes Gebaeude hat genau eine Dachform')
      for (const key of ['withYard', 'withGarage', 'withTerrace', 'withBalcony', 'withRow', 'hipRoofs', 'flatRoofs']) {
        assert.ok(Number.isInteger(b[key]) && b[key] >= 0, entry.key + ' ' + env + ': ' + key)
      }
      assert.ok(b.withRow > 0 && b.hipRoofs > 0 && b.flatRoofs > 0, entry.key + ' ' + env + ': Reihen/Walm-/Flachdach fehlen')
      const mor = entry[env].morphology
      assert.ok(mor && mor.core && mor.industry && mor.overall && mor.singleFamily, entry.key + ' ' + env + ': Morphologie-Sollwerte fehlen')
      assert.ok(mor.buildingFit && mor.buildingLayouts, entry.key + ' ' + env + ': Gebaeude-Fit fehlt')
      assert.equal(mor.buildingFit.facilities.overCap, 0)
      assert.equal(mor.buildingFit.loading.loadingZoneMissing, 0)
      assert.deepEqual(mor.buildingLayouts, b.byLayout)
      assert.ok(mor.core.heightMax >= 10 && mor.overall.builtParcels === b.buildings)
      const publicFacilityTotal = ['university', 'hospital', 'school', 'kindergarten', 'station', 'administration'].reduce((a, k) => a + (p.facilityCounts[k] || 0), 0)
      assert.equal(Object.values(b.publicBuildings).reduce((a, v) => a + v, 0), publicFacilityTotal, 'jede oeffentliche Einrichtung hat ein Gebaeude')
      assert.equal(publicFacilityTotal + (p.facilityCounts.supermarket || 0) + (p.facilityCounts.mall || 0) + (p.facilityCounts.logisticsHub || 0) + (p.facilityCounts.industryPark || 0), p.facilities)
      for (const key of BUILDING_TYPE_ORDER) assert.ok(Number.isInteger(b.byType[key]) && b.byType[key] >= 0)
      assert.deepEqual(Object.keys(b.publicBuildings).sort(), ['administration', 'hospital', 'kindergarten', 'school', 'station', 'university'])
    }
    assert.notEqual(entry.node.parcel.signature, entry.browser.parcel.signature)
    assert.notEqual(entry.node.building.signature, entry.browser.building.signature)
  }
})

test('Node-Sollwerte: alle vier Staedte werden gueltig und mit Manifest-Werten erzeugt', () => {
  for (const entry of manifest.cities) {
    const sel = resolveMapSelection({ kind: 'organic', variant: entry.key })
    const city = generateCity(buildOrganicGenerationInput(sel))
    assert.equal(city.validation.valid, true, entry.key)
    assert.equal(city.name, entry.name)
    assert.equal(city.signature, entry.node.signature, entry.key)
    assert.equal(city.stats.roads, entry.node.roads)
    assert.equal(city.stats.lanes, entry.node.lanes)
    assert.equal(city.stats.intersections, entry.node.intersections)
    assert.equal(city.stats.blocks, entry.node.blocks)
    assert.equal(city.stats.buildings, entry.node.buildings)
    assert.equal(city.stats.districts, entry.node.districts)
    assert.equal((city.parkingGarages || []).length, entry.node.garages)
    const spots = (city.parkingGarages || []).reduce((s, g) => s + (g.spots ? g.spots.length : 0), 0)
    assert.equal(spots, entry.node.parkingSpots)
    // Grundstuecksplan (CityGen 1.1) auf der unveraenderten Stadt 1.0.0.
    const baseStats = { ...city.stats }
    delete baseStats.parcels
    delete baseStats.parcelArea
    delete baseStats.parcelFacilities
    delete baseStats.placedBuildings
    delete baseStats.placedBuildingArea
    delete baseStats.placedBuildingGfa
    const plan = attachParcelPlan(city)
    assert.ok(plan && plan.version === PARCEL_PLAN_VERSION)
    assert.equal(city.signature, entry.node.signature, entry.key + ': Stadtsignatur bleibt die der 1.0.0')
    assert.equal(city.stats.roads, entry.node.roads)
    assert.equal(plan.signature, entry.node.parcel.signature, entry.key + ': Grundstueckssignatur')
    assert.equal(plan.stats.parcels, entry.node.parcel.parcels)
    assert.equal(plan.stats.blocksWithParcels, entry.node.parcel.blocksWithParcels)
    assert.equal(plan.stats.blocksWithoutParcels, entry.node.parcel.blocksWithoutParcels)
    assert.equal(plan.facilities.length, entry.node.parcel.facilities)
    assert.equal(plan.stats.totalArea, entry.node.parcel.totalArea)
    assert.equal(plan.stats.envelopeArea, entry.node.parcel.envelopeArea)
    assert.equal(plan.stats.capacity.estimatedResidents, entry.node.parcel.residents)
    assert.equal(plan.stats.capacity.estimatedJobs, entry.node.parcel.jobs)
    assert.deepEqual(plan.stats.facilityCounts, entry.node.parcel.facilityCounts)
    assert.deepEqual(plan.stats.parcelsByKind, entry.node.parcel.byKind)
    // Gebaeudeplan (CityGen 1.2) auf unveraenderter Stadt und unveraendertem Grundstuecksplan.
    const parcelBefore = crypto.createHash('sha256').update(JSON.stringify(city.parcels)).digest('hex')
    const legacyBefore = crypto.createHash('sha256').update(JSON.stringify(city.buildings)).digest('hex')
    const bplan = attachBuildingPlan(city)
    assert.ok(bplan && bplan.version === BUILDING_PLAN_VERSION)
    assert.equal(city.signature, entry.node.signature, entry.key + ': Stadtsignatur bleibt die der 1.0.0')
    assert.equal(plan.signature, entry.node.parcel.signature, entry.key + ': Grundstueckssignatur bleibt')
    assert.equal(crypto.createHash('sha256').update(JSON.stringify(city.parcels)).digest('hex'), parcelBefore)
    assert.equal(crypto.createHash('sha256').update(JSON.stringify(city.buildings)).digest('hex'), legacyBefore, 'Altgebaeude bleiben unveraendert')
    assert.equal(city.buildingPlan, bplan)
    const b = entry.node.building
    assert.equal(bplan.signature, b.signature, entry.key + ': Gebaeudesignatur')
    assert.equal(bplan.stats.buildings, b.buildings)
    assert.equal(bplan.stats.builtParcels, b.builtParcels)
    assert.equal(bplan.stats.buildableParcels, b.buildableParcels)
    assert.equal(bplan.stats.unplacedBuildable, b.unplaced)
    assert.equal(Math.round(bplan.stats.builtArea * 100) / 100, b.builtArea)
    assert.equal(Math.round(bplan.stats.gfa * 100) / 100, b.gfa)
    assert.equal(bplan.stats.withParking, b.withParking)
    assert.equal(bplan.stats.withDriveway, b.withDriveway)
    assert.equal(bplan.stats.withCourtyard, b.withCourtyard)
    for (const key of ['withYard', 'withGarage', 'withTerrace', 'withBalcony', 'withRow', 'parkingSpaces', 'gabledRoofs', 'hipRoofs', 'flatRoofs', 'nonRectangular', 'withServiceBand', 'serviceBandFallback', 'withLoadingZone', 'loadingZoneExceptions', 'loadingZoneMissing', 'multiPartBuildings', 'rotatedBuildings', 'complexBuildings']) {
      assert.equal(bplan.stats[key], b[key], entry.key + ': ' + key)
    }
    assert.deepEqual(bplan.stats.byType, b.byType)
    assert.deepEqual(bplan.stats.byShape, b.byShape)
    assert.deepEqual(bplan.stats.bySubtype, b.bySubtype)
    assert.deepEqual(bplan.stats.byLayout, b.byLayout)
    assert.deepEqual(bplan.stats.publicBuildings, b.publicBuildings)
    // Morphologie-Sollwerte des Manifests stimmen mit der Messung ueberein.
    const measured = measureMorphology(plan, bplan)
    assert.equal(entry.node.morphology.core.coverageMean, measured.core.coverageMean)
    assert.equal(entry.node.morphology.core.heightMax, measured.core.heightMax)
    assert.equal(entry.node.morphology.core.rowShare, measured.core.rowShare)
    assert.equal(entry.node.morphology.singleFamily.n, measured.sfAll.n)
    assert.equal(entry.node.morphology.singleFamily.parcelMedian, measured.sfAll.parcelMedian)
    assert.equal(entry.node.morphology.industry.regularN, measured.indAll.regularN)
    assert.equal(entry.node.morphology.industry.facilityN, measured.indAll.facilityN)
    assert.equal(entry.node.morphology.industry.hallEnvelope60Share, measured.indAll.hallEnvelope60Share)
    assert.equal(entry.node.morphology.industry.facilityHallEnvelope60Share, measured.indAll.facilityHallEnvelope60Share)
    assert.equal(entry.node.morphology.overall.builtParcels, measured.overall.builtParcels)
    assert.equal(entry.node.morphology.overall.buildableParcels, measured.overall.buildableParcels)
    assert.equal(entry.node.morphology.overall.builtParcels, b.buildings)
    assert.deepEqual(entry.node.morphology.buildingLayouts, measured.buildingLayouts)
    assert.equal(entry.node.morphology.buildingFit.facilities.overCap, measured.buildingFit.facilities.overCap)
    assert.equal(entry.node.morphology.buildingFit.loading.loadingZoneMissing, measured.buildingFit.loading.loadingZoneMissing)
    assert.equal(entry.node.morphology.buildingFit.halls.n, measured.buildingFit.halls.n)
    assert.equal(entry.node.morphology.buildingFit.courtyards.buildings, measured.buildingFit.courtyards.buildings)
    // Bebaubar = bebaut + unbebaut (die Gartenstadt hat 0 unbebaute Grundstuecke).
    assert.equal(entry.node.morphology.overall.builtParcels + entry.node.morphology.overall.unplaced, entry.node.morphology.overall.buildableParcels, entry.key + ': bebaut + unbebaut = bebaubar')
    assert.equal(city.stats.placedBuildings, b.buildings)
    assert.equal(city.stats.placedBuildingArea, bplan.stats.builtArea)
    assert.equal(city.stats.placedBuildingGfa, bplan.stats.gfa)
    assert.deepEqual(city.features.buildingTypes, b.byType)
    assert.equal(city.features.buildingPlanSignature, b.signature)
  }
})

test('Variantendurchreichung: Vorschau erzeugt Presets mit ihrer Variante, nicht mit Standardparametern', () => {
  clearMapPreviewCache()
  const garden = resolveMapSelection({ kind: 'organic', variant: 'gardenCity' })
  assert.equal(garden.cityVersion, CITY_GENERATION_VERSION)
  assert.equal(garden.cityReleaseId, CITY_GENERATION_ID)
  const input = buildOrganicGenerationInput(garden)
  assert.equal(input.variant, 'gardenCity')
  const preview = getMapPreview(garden)
  const direct = generateCity(input)
  const expected = manifest.cities.find(c => c.key === 'gardenCity').node
  assert.equal(preview.name, 'Gartenstadt')
  assert.equal(preview.signature, expected.signature)
  assert.equal(preview.stats.roads, expected.roads)
  assert.equal(preview.stats.lanes, expected.lanes)
  assert.equal(preview.signature, direct.signature)
  // Benutzerdefinierte Parametersaetze werden ohne Preset-Variante erzeugt.
  const custom = resolveOrganicFormSelection({ variant: 'gardenCity', params: { seed: 42017, buildingCount: 400 } })
  assert.equal(custom.variant, 'custom')
  assert.equal(buildOrganicGenerationInput(custom).variant, undefined)
  // Vorschau traegt auch die Gebaeudekennzahlen (CityGen 1.2.1).
  assert.ok(preview.buildingStats && preview.buildingStats.version === BUILDING_PLAN_VERSION)
  assert.equal(preview.buildingStats.signature, expected.building.signature)
  assert.equal(preview.buildingStats.buildings, expected.building.buildings)
  assert.equal(preview.buildingStats.builtParcels, expected.building.builtParcels)
  assert.deepEqual(preview.buildingStats.byType, expected.building.byType)
  assert.ok(preview.notes.some(n => n.includes('Gebaeude (CityGen 1.2.1)')))
  // Standardparameter bleiben ohne Variantenschluessel (kein Preset-Eintrag).
  assert.equal(buildOrganicGenerationInput({ kind: 'organic', variant: 'standard' }).variant, undefined)
  // Metropole bleibt unabhaengig von der Durchreichung identisch.
  const metro = getMapPreview({ kind: 'organic', variant: 'metropolis' })
  assert.equal(metro.name, 'Ruhr-Metropole')
  assert.equal(metro.signature, manifest.cities.find(c => c.key === 'metropolis').node.signature)
})

test('Legacy-Grid bleibt unveraendert auswaehlbar; Organische Auswahl traegt die Stadtversion', () => {
  const legacyInput = { kind: 'legacy' }
  const legacy = resolveMapSelection(legacyInput)
  assert.equal(legacy.kind, MAP_KINDS.LEGACY)
  assert.equal(legacy.mapId, LEGACY_MAP.id)
  assert.equal(legacy.name, LEGACY_MAP.name)
  assert.equal(legacy.params, null)
  assert.equal(legacy.cityVersion, undefined)
  const legacyPreview = getMapPreview(legacyInput)
  assert.equal(legacyPreview.kind, MAP_KINDS.LEGACY)
  assert.equal(legacyPreview.key, LEGACY_MAP.id)
  assert.equal(legacyPreview.name, LEGACY_MAP.name)
  assert.equal(legacyPreview.signature, 'legacy-302-38')
  assert.ok(legacyPreview.roads.length > 0)
  assert.throws(() => buildOrganicGenerationInput(legacyInput), /organische Karte erforderlich/)
  const organic = resolveMapSelection({ kind: 'organic', variant: 'metropolis' })
  assert.equal(organic.cityVersion, CITY_GENERATION_VERSION)
  assert.equal(organic.cityReleaseId, CITY_GENERATION_ID)
})

test('3D-Ansicht: Stadtuebersicht nutzt Zentrum, weite Distanz und flacheren Blickwinkel; Default bleibt erhalten', () => {
  const base = { mapSize: 1900, center: { x: 12, z: -34 }, followCamera: false, layer: 0, elevation: 0 }
  const normal = cameraTargetForLayer(base)
  const follow = cameraTargetForLayer({ ...base, followCamera: true })
  const overview = cameraTargetForLayer({ ...base, overviewCamera: true })
  assert.equal(normal.distance, 1900 * 0.42)
  assert.equal(follow.distance, 1900 * 0.42)
  assert.equal(normal.polar, 0.86)
  assert.equal(overview.x, 12)
  assert.equal(overview.z, -34)
  assert.ok(overview.distance > normal.distance * 2)
  assert.ok(overview.distance >= 1900 * 0.95)
  assert.ok(overview.polar < normal.polar)
  assert.equal(overview.layer, 0)
  // Ohne overviewCamera-Parameter (bestehende Aufrufer) aendert sich nichts.
  assert.deepEqual(cameraTargetForLayer({ mapSize: 1500, center: { x: 0, z: 0 } }), cameraTargetForLayer({ mapSize: 1500, center: { x: 0, z: 0 }, overviewCamera: false }))
})

test('Viewer-Integration: Startmenue, 3D-Ansicht und API sind auf die Stadtversion verdrahtet', () => {
  const viewer = readUnity('src/traffic/traffic-viewer.js').toString('utf8')
  const menu = readUnity('src/maps/map-menu-ui.js').toString('utf8')
  const manager = readUnity('src/maps/map-manager.js').toString('utf8')
  const page = readUnity('traffic-sim.html').toString('utf8')
  assert.match(viewer, /Ruhr City · Stadtansicht/)
  assert.match(viewer, /'Stadtübersicht'/)
  assert.match(viewer, /showOverview: \(\) => state\.onShowOverview\(\)/)
  assert.match(viewer, /isOverviewCamera: \(\) => state\.overviewCamera/)
  assert.match(viewer, /generateCity\(buildOrganicGenerationInput\(selection, \{ widthMode: state\.widthMode \}\)\)/)
  assert.match(viewer, /cityVersion: CITY_GENERATION_VERSION/)
  assert.match(viewer, /overviewCamera: state\.overviewCamera/)
  assert.match(viewer, /overviewBtn\.classList\.toggle\('active', !!state\.overviewCamera\)/)
  assert.match(viewer, /attachParcelPlan\(nextCity\)/)
  assert.match(viewer, /'Grundstücksübersicht'/)
  assert.match(viewer, /getParcelState: \(\) =>/)
  assert.match(viewer, /attachBuildingPlan\(nextCity\)/)
  assert.match(viewer, /getBuildingState: \(\) =>/)
  assert.match(viewer, /buildPlacedBuildingMesh\(buildingPlan\)/)
  assert.match(viewer, /'placed-buildings'/)
  assert.match(menu, /Stadtversion ' \+ CITY_GENERATION_VERSION/)
  assert.match(menu, /preview\.buildingStats/)
  assert.match(manager, /export function buildOrganicGenerationInput\(selection, extra = \{\}\)/)
  assert.match(manager, /generateCity\(buildOrganicGenerationInput\(resolved\)\)/)
  // traffic-sim.html bleibt die bestehende Seite mit genau einer Viewer-Skriptreferenz.
  assert.equal((page.match(/<script\b/g) || []).length, 1)
  assert.match(page, /<script type="module" src="src\/traffic\/traffic-viewer\.js"><\/script>/)
})

test('Spielbarer Start: Hauptmenue, Kartenwahl mit organischer Stadt als Standard und Fahrmodus sind verdrahtet', () => {
  const viewer = readUnity('src/traffic/traffic-viewer.js').toString('utf8')
  const menu = readUnity('src/maps/map-menu-ui.js').toString('utf8')
  const drive = readUnity('src/traffic/drive-model.js').toString('utf8')
  const page = readUnity('traffic-sim.html').toString('utf8')
  // Startbildschirm: Singleplayer / Multiplayer / Einstellungen -> Stadt waehlen.
  assert.match(menu, /homeSolo/)
  assert.match(menu, /homeMulti/)
  assert.match(menu, /homeSettings/)
  assert.match(menu, /startHome/)
  assert.match(menu, /startSetup/)
  assert.match(menu, /startSettings/)
  assert.match(menu, /DEFAULT_ORGANIC_START = Object\.freeze\(\{ kind: 'organic', variant: 'metropolis' \}\)/)
  assert.match(menu, /fromPauseMenu \? resolveMapSelection\(\{ kind: 'legacy' \}\) : resolveMapSelection\(DEFAULT_ORGANIC_START\)/)
  assert.match(menu, /buildMapLaunchUrl\(selection, \{ vehicles: 100, play: 1, \.\.\.extras \}\)/)
  assert.match(menu, /Multiplayer ist derzeit nur mit dem Legacy-Grid verfügbar/)
  // Fahrmodus im Viewer.
  assert.match(viewer, /from '\.\/drive-model\.js'/)
  assert.match(viewer, /'Selbst fahren'/)
  assert.match(viewer, /state\.onTogglePlay\(\)/)
  assert.match(viewer, /startDriving: \(\) => enterPlayMode\(\)/)
  assert.match(viewer, /stopDriving: \(\) => exitPlayMode\(\)/)
  assert.match(viewer, /isDriving: \(\) => !!state\.playMode/)
  assert.match(viewer, /getPlayerState: \(\) => driveCar/)
  assert.match(viewer, /url\.searchParams\.set\('play', '1'\)/)
  assert.match(viewer, /initialParams\.get\('play'\) === '1'\).*enterPlayMode\(\)/)
  assert.match(viewer, /if \(state\.playMode\) resetDriveCar\(\)/)
  assert.match(viewer, /function buildPlayerCar\(\)/)
  assert.match(viewer, /buildViewerMenuUrl\(root, state\.mapSelection, state\.playMode\)/)
  // Reines Fahrmodell.
  assert.match(drive, /export const DRIVE_TUNING = Object\.freeze\(/)
  assert.match(drive, /export function createDriveState\(/)
  assert.match(drive, /export function stepDriveState\(/)
  assert.match(drive, /export function createDriveColliderIndex\(/)
  assert.match(drive, /export function resolveDriveMove\(/)
  assert.match(drive, /export function findDriveSpawn\(/)
  assert.match(drive, /export function driveCameraPose\(/)
  assert.doesNotMatch(drive, /from\s+['"][^'"]*three/)
  assert.doesNotMatch(drive, /\/city\//)
  // Fahrmodus-HUD und Steuerungshinweis in der Seite, weiterhin nur ein Modulscript.
  assert.match(page, /\.drive-hud/)
  assert.equal((page.match(/<script\b/g) || []).length, 1)
})
