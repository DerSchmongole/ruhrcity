// CityGen 1.2.1/1.2.2: Organische Gebaeudeplatzierung, Stadtmorphologie und Proportionen.
// Prueft Determinismus ueber mehrere Seeds, die strikte Trennung von
// Grundstueck, Baufenster, Gebaeudehuelle und Baukoerpern, geometrische
// Gueltigkeit (keine Ueberlappung mit Strassen, Nachbargrundstuecken oder
// anderen Gebaeuden, Flaechenbudget), Typen-/Zonenvielfalt, Einrichtungen,
// Parkflaechen, Zufahrten, Innenhoefe, Vorschau und Viewer-Einbindung.
// Aufruf: node --test tests/building-plan.test.mjs
import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import crypto from 'node:crypto'
import { fileURLToPath } from 'node:url'
import { generateCity } from '../RuhrCity/src/city/city-generator.js'
import {
  resolveMapSelection,
  buildOrganicGenerationInput,
  getMapPreview,
} from '../RuhrCity/src/maps/map-manager.js'
import {
  attachParcelPlan,
  FACILITY_TYPES,
  FACILITY_TYPE_ORDER,
} from '../RuhrCity/src/parcels/parcel-generator.js'
import {
  BUILDING_PLAN_VERSION,
  BUILDING_PLAN_ID,
  BUILDING_TYPES,
  BUILDING_TYPE_ORDER,
  PUBLIC_BUILDING_SUBTYPES,
  planBuildings,
  attachBuildingPlan,
  describeBuildingPlan,
} from '../RuhrCity/src/buildings/building-generator.js'
import {
  FACILITY_AREA_CAPS,
  LAYOUT_DEFS,
  HALL_LAYOUT_ORDER,
  FACILITY_LAYOUT_ORDER,
  sharedWallLength,
} from '../RuhrCity/src/buildings/complex-fit.js'
import {
  polygonArea,
  polygonCentroid,
  polygonBoundingBox,
  pointInPolygon,
  pointToPolygonEdgesDistance,
  distancePointToSegment,
} from '../RuhrCity/src/city/geometry.js'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const read = rel => fs.readFileSync(path.join(root, rel), 'utf8')

const DEFAULT_CITIES = [
  { variant: 'metropolis', seed: 71023 },
  { variant: 'gardenCity', seed: 42017 },
  { variant: 'industryHub', seed: 90311 },
  { variant: 'standard', seed: 20261218 },
]

const ZONE_TYPES = {
  singleFamily: ['singleFamilyHouse'],
  residential: ['apartmentHouse', 'apartmentBlock'],
  downtownCore: ['officeBuilding', 'apartmentBlock', 'shop', 'apartmentHouse'],
  commercial: ['officeBuilding', 'shop', 'apartmentHouse', 'supermarket'],
  industrial: ['industrialHall', 'warehouse'],
  logistics: ['warehouse', 'industrialHall'],
}

const FACILITY_BUILDING_TYPE = {
  university: 'publicBuilding',
  hospital: 'publicBuilding',
  school: 'publicBuilding',
  kindergarten: 'publicBuilding',
  station: 'publicBuilding',
  administration: 'publicBuilding',
  supermarket: 'supermarket',
  mall: 'shop',
  logisticsHub: 'warehouse',
  industryPark: 'industrialHall',
}

const FACILITY_MIN_BUILT = {
  university: 350,
  hospital: 350,
  school: 180,
  kindergarten: 70,
  station: 200,
  administration: 150,
  supermarket: 240,
  mall: 500,
  logisticsHub: 600,
  industryPark: 250,
}

const cache = new Map()
function cityWithBuildings(variant, extra = {}) {
  const key = variant + ':' + JSON.stringify(extra)
  if (!cache.has(key)) {
    const city = generateCity(buildOrganicGenerationInput(resolveMapSelection({ kind: 'organic', variant, ...extra })))
    const parcelPlan = attachParcelPlan(city)
    const legacyBuildingsHash = crypto.createHash('sha256').update(JSON.stringify(city.buildings)).digest('hex')
    const legacyBuildingCount = city.buildings.length
    const parcelJsonHash = crypto.createHash('sha256').update(JSON.stringify(city.parcels)).digest('hex')
    const plan = attachBuildingPlan(city)
    cache.set(key, { city, parcelPlan, plan, legacyBuildingsHash, legacyBuildingCount, parcelJsonHash })
  }
  return cache.get(key)
}

const properCross = (a, b, c, d) => {
  const rx = b.x - a.x, rz = b.z - a.z, sx = d.x - c.x, sz = d.z - c.z
  const den = rx * sz - rz * sx
  if (Math.abs(den) < 1e-9) return false
  const t = ((c.x - a.x) * sz - (c.z - a.z) * sx) / den
  const u = ((c.x - a.x) * rz - (c.z - a.z) * rx) / den
  return t > 1e-5 && t < 1 - 1e-5 && u > 1e-5 && u < 1 - 1e-5
}

// Echte innere Ueberlappung (gemeinsame Kanten zaehlen nicht).
function interiorOverlap(a, b) {
  const ba = polygonBoundingBox(a)
  const bb = polygonBoundingBox(b)
  if (ba.maxX < bb.minX - 1e-4 || bb.maxX < ba.minX - 1e-4 || ba.maxZ < bb.minZ - 1e-4 || bb.maxZ < ba.minZ - 1e-4) return false
  for (let i = 0; i < a.length; i++) {
    for (let j = 0; j < b.length; j++) {
      if (properCross(a[i], a[(i + 1) % a.length], b[j], b[(j + 1) % b.length])) return true
    }
  }
  const strictlyInside = (p, poly) => pointInPolygon(p, poly) && pointToPolygonEdgesDistance(p, poly).distance > 0.06
  if (strictlyInside(polygonCentroid(a), b) || strictlyInside(polygonCentroid(b), a)) return true
  for (const p of a) if (strictlyInside(p, b)) return true
  for (const p of b) if (strictlyInside(p, a)) return true
  return false
}

function edgeSamples(poly, step = 1.5) {
  const out = []
  for (let i = 0; i < poly.length; i++) {
    const a = poly[i], b = poly[(i + 1) % poly.length]
    out.push(a)
    const n = Math.max(1, Math.ceil(Math.hypot(b.x - a.x, b.z - a.z) / step))
    for (let k = 1; k < n; k++) out.push({ x: a.x + (b.x - a.x) * k / n, z: a.z + (b.z - a.z) * k / n })
  }
  return out
}

const insideOrOn = (p, poly) => pointInPolygon(p, poly) || pointToPolygonEdgesDistance(p, poly).distance < 0.08

function isSimplePolygon(poly) {
  const n = poly.length
  if (n < 3) return false
  for (let i = 0; i < n; i++) {
    for (let j = i + 2; j < n; j++) {
      if (i === 0 && j === n - 1) continue
      if (properCross(poly[i], poly[(i + 1) % n], poly[j], poly[(j + 1) % n])) return false
    }
  }
  return true
}

test('CityGen 1.2.1 · Modul ist rein, Version und Gebaeudetypen sind vollstaendig', () => {
  assert.equal(BUILDING_PLAN_VERSION, 'building-plan-1.2.2')
  assert.equal(BUILDING_PLAN_ID, 'ruhrcity-buildings-1.2.2')
  assert.deepEqual([...BUILDING_TYPE_ORDER].sort(), [
    'apartmentBlock', 'apartmentHouse', 'industrialHall', 'officeBuilding', 'publicBuilding',
    'shop', 'singleFamilyHouse', 'supermarket', 'warehouse',
  ])
  for (const type of BUILDING_TYPE_ORDER) {
    const def = BUILDING_TYPES[type]
    assert.ok(def.label && def.category && /^#[0-9a-f]{6}$/i.test(def.color), 'Gebaeudetyp unvollstaendig: ' + type)
  }
  assert.equal(BUILDING_TYPES.singleFamilyHouse.label, 'Einfamilienhaus')
  assert.equal(BUILDING_TYPES.apartmentHouse.label, 'Mehrfamilienhaus')
  assert.equal(BUILDING_TYPES.apartmentBlock.label, 'Wohnblock')
  assert.equal(BUILDING_TYPES.officeBuilding.label, 'Bürogebäude')
  assert.equal(BUILDING_TYPES.shop.label, 'Geschäft')
  assert.equal(BUILDING_TYPES.supermarket.label, 'Supermarkt')
  assert.equal(BUILDING_TYPES.industrialHall.label, 'Industriehalle')
  assert.equal(BUILDING_TYPES.warehouse.label, 'Lagerhalle')
  assert.equal(BUILDING_TYPES.publicBuilding.label, 'Öffentliches Gebäude')
  assert.deepEqual(Object.keys(PUBLIC_BUILDING_SUBTYPES).sort(), ['administration', 'hospital', 'kindergarten', 'school', 'station', 'university'])
  const src = read('RuhrCity/src/buildings/building-generator.js')
  const forbidden = [/document\./, /\bwindow\b/, /\bTHREE\b/, /localStorage/, /\bfetch\s*\(/, /XMLHttpRequest/, /three\.module/, /\bMath\.random\b/]
  for (const re of forbidden) assert.ok(!re.test(src), 'Gebaeudemodul muss rein und deterministisch sein: ' + re)
  const imports = [...src.matchAll(/from\s+'([^']+)'/g)].map(m => m[1]).sort()
  assert.deepEqual(imports, ['../city/city-parameters.js', '../city/geometry.js', '../core/rng.js', '../morphology/profiles.js', '../parcels/parcel-generator.js', './complex-fit.js'])
})

test('CityGen 1.2.1 · Deterministisch je Seed; Stadt, Grundstuecke und Altgebaeude bleiben unveraendert', () => {
  for (const { variant, seed } of DEFAULT_CITIES) {
    const entry = cityWithBuildings(variant)
    const { city, parcelPlan, plan } = entry
    assert.equal(city.params.seed, seed)
    assert.equal(plan.sourceCitySignature, city.signature)
    assert.equal(plan.sourceParcelSignature, parcelPlan.signature)
    assert.match(plan.signature, /^build-[0-9a-f]{8}$/)
    // Stadtgenerierung 1.0.0 und Grundstuecksplan 1.1 bleiben unberuehrt.
    assert.equal(crypto.createHash('sha256').update(JSON.stringify(city.buildings)).digest('hex'), entry.legacyBuildingsHash, variant + ': Altgebaeude veraendert')
    assert.equal(city.buildings.length, entry.legacyBuildingCount)
    assert.equal(crypto.createHash('sha256').update(JSON.stringify(city.parcels)).digest('hex'), entry.parcelJsonHash, variant + ': Grundstuecke veraendert')
    assert.equal(city.parcelPlan.signature, parcelPlan.signature)
    assert.equal(city.buildingPlan, plan)
    assert.equal(city.placedBuildings, plan.buildings)
    assert.equal(city.stats.placedBuildings, plan.stats.buildings)
    assert.equal(city.stats.placedBuildingArea, plan.stats.builtArea)
    assert.equal(city.stats.placedBuildingGfa, plan.stats.gfa)
    assert.deepEqual(city.features.buildingTypes, plan.stats.byType)
    assert.equal(city.features.buildingPlanSignature, plan.signature)
    assert.equal(attachBuildingPlan(city), plan, 'Anhaengen muss idempotent sein')
    // Zweite, unabhaengige Planung auf derselben Stadt ist bitgleich.
    const again = planBuildings(city)
    assert.equal(again.signature, plan.signature)
    assert.deepEqual(again.buildings, plan.buildings)
    assert.deepEqual(again.stats, plan.stats)
    assert.ok(describeBuildingPlan(plan).includes(plan.version) && describeBuildingPlan(plan).includes(plan.signature))
    assert.equal(plan.stats.buildings, plan.buildings.length)
    assert.equal(plan.stats.builtParcels, plan.buildings.length)
    assert.equal(plan.stats.buildableParcels, plan.stats.builtParcels + plan.stats.unplacedBuildable)
    assert.equal(plan.unplaced.length, plan.stats.unplacedBuildable)
    assert.equal(plan.stats.facilitiesBuilt, plan.stats.facilityParcels, variant + ': jede Einrichtung braucht ein Gebaeude')
    assert.equal(plan.stats.unplacedFacilities, 0)
    // Grundstuecke sind getrennte Daten: keine Parzellenpolygone im Gebaeudeplan.
    for (const b of plan.buildings.slice(0, 30)) {
      assert.ok(!('parcelPolygon' in b) && !('parcel' in b), 'Gebaeude darf keine Parzellengeometrie tragen')
      assert.ok(Array.isArray(b.footprint) && b.footprint.length >= 3)
      assert.ok(Array.isArray(b.parts) && b.parts.length >= 1)
      assert.ok(b.footprint.length !== 4 || polygonArea(b.footprint) < b.parcelArea, 'Gebaeudegrundflaeche kleiner als Grundstueck')
    }
  }
  // Gleicher Seed, neu erzeugte Stadt -> identische Gebaeude.
  const garden = cityWithBuildings('gardenCity')
  const fresh = generateCity(buildOrganicGenerationInput(resolveMapSelection({ kind: 'organic', variant: 'gardenCity' })))
  attachParcelPlan(fresh)
  const freshPlan = attachBuildingPlan(fresh)
  assert.equal(freshPlan.signature, garden.plan.signature)
  assert.deepEqual(freshPlan.buildings.map(b => b.footprint), garden.plan.buildings.map(b => b.footprint))
  // Verschiedene Seeds ergeben andere Gebaeudeplaene.
  const signatures = new Set(DEFAULT_CITIES.map(c => cityWithBuildings(c.variant).plan.signature))
  const alt = [['gardenCity', { seed: 11 }], ['gardenCity', { seed: 90210 }], ['standard', { seed: 555 }]]
  for (const [variant, extra] of alt) {
    const e = cityWithBuildings(variant, extra)
    assert.ok(e.plan.stats.buildings > 0)
    assert.ok(!signatures.has(e.plan.signature), 'Seed ' + extra.seed + ' braucht eigene Gebaeudesignatur')
    signatures.add(e.plan.signature)
    assert.notEqual(JSON.stringify(e.plan.buildings.map(b => b.footprint)), JSON.stringify(garden.plan.buildings.map(b => b.footprint)))
  }
  assert.equal(signatures.size, 7)
})

test('CityGen 1.2.1 · Geometrie: Baukoerper und Huelle liegen im Grundstueck/Baufenster, keine Ueberlappung mit Strassen oder Gebaeuden', () => {
  for (const { variant } of DEFAULT_CITIES) {
    const { city, plan } = cityWithBuildings(variant)
    const parcelById = new Map(city.parcelPlan.parcels.map(p => [p.id, p]))
    const roads = city.network.getAllRoads()
    const ixs = city.intersections.filter(ix => Number.isFinite(ix.x) && ix.radius > 0)
    const counts = {
      idBad: 0, typeBad: 0, outsideParcel: 0, outsideEnv: 0, partOutsideFp: 0, partOverlap: 0, selfCross: 0,
      builtTooBig: 0, capTooBig: 0, areaMismatch: 0, footprintTooBig: 0, roadHit: 0, ixHit: 0, pairOverlap: 0,
      parkingOutside: 0, parkingOverlap: 0, driveOutside: 0, driveOverlap: 0, courtOutside: 0, courtOverlap: 0,
      frameBad: 0, setbackBad: 0, facilityBad: 0, facilityMissing: 0, zoneBad: 0,
    }
    const hits = []
    const note = (key, ...info) => { counts[key]++; if (hits.length < 12) hits.push([key, ...info]) }
    const ids = new Set()
    const builtByParcel = new Map()
    for (const b of plan.buildings) {
      if (ids.has(b.id)) note('idBad', b.id)
      ids.add(b.id)
      if (!BUILDING_TYPES[b.type]) note('typeBad', b.id, b.type)
      if (b.category !== BUILDING_TYPES[b.type].category) note('typeBad', b.id, 'category')
      const p = parcelById.get(b.parcelId)
      if (!p) { note('typeBad', b.id, 'kein Grundstueck'); continue }
      if (builtByParcel.has(p.id)) note('idBad', b.id, 'doppeltes Grundstueck')
      builtByParcel.set(p.id, b)
      if (p.utility === 'facility') {
        if (b.type !== FACILITY_BUILDING_TYPE[p.facility.type]) note('facilityBad', b.id, p.facility.type, b.type)
        if (!b.facility || b.facility.name !== p.facility.name || b.facility.type !== p.facility.type) note('facilityBad', b.id, 'Name/Typ')
      } else {
        if (p.utility !== 'building') note('typeBad', b.id, 'unbebaubare Parzelle')
        // Kern-Reihenhaeuser (coreRow, 2.4 A): Stadthaus (singleFamilyHouse/townhouse)
        // und Blockrand-Wohnblock (apartmentBlock/urbanBlock) sind auch in
        // zentralen commercial-Bloecken zulaessig; nur mit row-Bindung.
        const pMorph = p.morphology
        const rowCore = !!(b.row && pMorph === 'coreRow' && ['downtownCore', 'commercial'].includes(p.zone) &&
          ((b.type === 'singleFamilyHouse' && b.subtype === 'townhouse') || (b.type === 'apartmentBlock' && b.subtype === 'urbanBlock')))
        if (!(ZONE_TYPES[p.zone] || []).includes(b.type) && !rowCore) note('zoneBad', b.id, p.zone, b.type, b.subtype, pMorph)
      }
      // Aeussere Huelle und Baukoerper: einfache Polygone im Grundstueck und Baufenster.
      if (!isSimplePolygon(b.footprint)) note('selfCross', b.id, 'footprint')
      for (const s of edgeSamples(b.footprint, 1.2)) {
        if (!insideOrOn(s, p.polygon)) { note('outsideParcel', b.id, 'footprint'); break }
        if (!insideOrOn(s, p.envelope.polygon)) { note('outsideEnv', b.id, 'footprint'); break }
      }
      let builtSum = 0
      for (const part of b.parts) {
        if (!isSimplePolygon(part)) note('selfCross', b.id, 'part')
        builtSum += polygonArea(part)
        for (const s of edgeSamples(part, 1.2)) {
          if (!insideOrOn(s, p.polygon)) { note('outsideParcel', b.id, 'part'); break }
          if (!insideOrOn(s, p.envelope.polygon)) { note('outsideEnv', b.id, 'part'); break }
          if (!insideOrOn(s, b.footprint)) { note('partOutsideFp', b.id); break }
        }
        for (const s of edgeSamples(part, 2)) {
          for (const r of roads) {
            if (distancePointToSegment(s, r.start, r.end).distance < r.width / 2 + 0.02) { note('roadHit', b.id, r.id); break }
          }
        }
        // Baukoerper sind Rechtecke im Grundstuecksraster (an Front/Boundary orientiert).
        const fu = b.frame.u, fv = b.frame.v
        for (let i = 0; i < part.length; i++) {
          const a = part[i], q = part[(i + 1) % part.length]
          const ex = q.x - a.x, ez = q.z - a.z
          const alongU = Math.abs(ex * fv.x + ez * fv.z)
          const alongV = Math.abs(ex * fu.x + ez * fu.z)
          if (alongU > 0.02 && alongV > 0.02) { note('frameBad', b.id); break }
        }
      }
      for (let i = 0; i < b.parts.length; i++) {
        for (let j = i + 1; j < b.parts.length; j++) {
          if (interiorOverlap(b.parts[i], b.parts[j])) note('partOverlap', b.id)
        }
      }
      if (Math.abs(builtSum - b.builtArea) > 0.25) note('areaMismatch', b.id, 'builtArea', builtSum, b.builtArea)
      if (Math.abs(polygonArea(b.footprint) - b.footprintArea) > 0.3) note('areaMismatch', b.id, 'footprintArea')
      if (b.builtArea > p.maxFootprintArea + 0.15 || b.builtArea > p.area * p.coverage + 0.15) note('builtTooBig', b.id, b.builtArea, p.maxFootprintArea)
      if (b.builtArea > p.envelope.area + 0.15) note('capTooBig', b.id)
      if (b.footprintArea < b.builtArea - 0.3) note('areaMismatch', b.id, 'huelle<bau')
      if (b.footprintArea > polygonArea(p.envelope.polygon) + 0.3) note('footprintTooBig', b.id)
      if (b.builtArea > b.footprintArea + 0.3) note('areaMismatch', b.id, 'bau>huelle')
      if (Math.abs(b.coverage - b.builtArea / p.area) > 0.002) note('areaMismatch', b.id, 'coverage')
      if (Math.abs(b.gfa - b.builtArea * b.storeys) > 0.3) note('areaMismatch', b.id, 'gfa')
      if (b.courtyardArea > 0 && b.courtyard) {
        if (Math.abs(polygonArea(b.courtyard) - b.courtyardArea) > 0.3) note('areaMismatch', b.id, 'courtyardArea')
        if (Math.abs((b.footprintArea - b.builtArea) - b.courtyardArea) > 0.5 && b.shape === 'courtyard') note('areaMismatch', b.id, 'hofbilanz')
      }
      for (const s of edgeSamples(b.footprint, 2)) {
        for (const r of roads) {
          if (distancePointToSegment(s, r.start, r.end).distance < r.width / 2 + 0.02) { note('roadHit', b.id, 'footprint', r.id); break }
        }
        for (const ix of ixs) {
          if (Math.hypot(s.x - ix.x, s.z - ix.z) < ix.radius + 0.02) { note('ixHit', b.id); break }
        }
      }
      if (b.parking) {
        if (!isSimplePolygon(b.parking.polygon) || Math.abs(polygonArea(b.parking.polygon) - b.parking.area) > 0.3) note('areaMismatch', b.id, 'parking')
        if (!(b.parking.spaces >= 1) || b.parking.spaces !== Math.max(1, Math.floor(b.parking.area / 12.5))) note('areaMismatch', b.id, 'spaces')
        for (const s of edgeSamples(b.parking.polygon, 1.2)) if (!insideOrOn(s, p.polygon)) { note('parkingOutside', b.id); break }
        if (interiorOverlap(b.parking.polygon, b.footprint) || b.parts.some(pa => interiorOverlap(b.parking.polygon, pa))) note('parkingOverlap', b.id)
      }
      if (b.driveway) {
        if (!isSimplePolygon(b.driveway.polygon) || Math.abs(polygonArea(b.driveway.polygon) - b.driveway.area) > 0.4) note('areaMismatch', b.id, 'driveway')
        for (const s of edgeSamples(b.driveway.polygon, 1.0)) if (!insideOrOn(s, p.polygon)) { note('driveOutside', b.id); break }
        if (b.parts.some(pa => interiorOverlap(b.driveway.polygon, pa)) || interiorOverlap(b.driveway.polygon, b.footprint) ||
            (b.parking && interiorOverlap(b.driveway.polygon, b.parking.polygon))) note('driveOverlap', b.id)
      }
      if (b.courtyard) {
        for (const s of edgeSamples(b.courtyard, 1.2)) if (!insideOrOn(s, p.envelope.polygon)) { note('courtOutside', b.id); break }
        if (b.parts.some(pa => interiorOverlap(b.courtyard, pa))) note('courtOverlap', b.id)
      }
      // Abstaende: Baufenster ist 1,5 m eingerueckt; kompakte Stufe mindestens 0,25 m zur Grenze.
      // coreRow-Haeuser duerfen an Parte iwaenden stehen (Grenzabstand 0) und haben 0,3-0,8 m Frontabstand.
      // Reihenhaeuser liegen im Reihen-Baufenster (Front 0,3-0,8 m zur Reihenstrasse);
      // Eckhaeuser koennen mit ihrer Aussenwand an der zweiten Strasse liegen.
      if (b.row && b.morphology === 'coreRow') {
        if (!(b.setbacks && b.setbacks.front >= -0.01 && b.setbacks.boundary >= -0.01)) note('setbackBad', b.id, JSON.stringify(b.setbacks))
      } else if (!(b.setbacks && b.setbacks.front >= 1.1 && b.setbacks.boundary >= 0.24)) note('setbackBad', b.id, JSON.stringify(b.setbacks))
      if (b.builtArea > 0 && b.openSpaceArea < 0) note('areaMismatch', b.id, 'openSpace')
      // Jedes bebaubare Grundstueck hat hoechstens ein Gebaeude; freie Flaechen bleiben frei.
      assert.ok(b.parcelArea === p.area, 'Grundstuecksflaeche als getrennter Wert')
    }
    // Alle Einrichtungsgrundstuecke bebaut.
    for (const p of city.parcelPlan.parcels) {
      if (p.utility === 'facility' && !builtByParcel.has(p.id)) note('facilityMissing', p.id, p.facility && p.facility.type)
      if (p.utility === 'open' || p.utility === 'infrastructure') {
        if (builtByParcel.has(p.id)) note('typeBad', p.id, 'Gebaeude auf ' + p.utility + '-Grundstueck')
      }
    }
    // Paarweise Ueberlappung aller Gebaeudehullen stadtweit.
    for (let i = 0; i < plan.buildings.length; i++) {
      for (let j = i + 1; j < plan.buildings.length; j++) {
        const A = plan.buildings[i], B = plan.buildings[j]
        const ba = polygonBoundingBox(A.footprint), bb = polygonBoundingBox(B.footprint)
        if (ba.maxX < bb.minX || bb.maxX < ba.minX || ba.maxZ < bb.minZ || bb.maxZ < ba.minZ) continue
        if (interiorOverlap(A.footprint, B.footprint)) note('pairOverlap', A.id, B.id)
        for (const pa of A.parts) for (const pb of B.parts) if (interiorOverlap(pa, pb)) note('pairOverlap', A.id, B.id)
      }
    }
    const expectedZero = Object.fromEntries(Object.keys(counts).map(k => [k, 0]))
    assert.deepEqual(counts, expectedZero, variant + ': Geometriefehler ' + JSON.stringify(hits))
    assert.equal(plan.stats.builtParcels + plan.stats.unplacedBuildable, plan.stats.buildableParcels)
    assert.ok(plan.stats.unplacedBuildable <= Math.max(3, Math.round(plan.stats.buildableParcels * 0.04)), variant + ': zu viele unbebaute bebaubare Grundstuecke')
  }
})

test('CityGen 1.2.1 · Vielfalt: alle neun Typen, Zonenpassung, Hoehen, Formen, Innenhoefe, Parkflaechen und Zufahrten', () => {
  const typeUnion = new Set()
  const shapeUnion = new Set()
  const publicUnion = new Set()
  const totals = { buildings: 0, builtArea: 0, gfa: 0, parking: 0, spaces: 0, driveways: 0, courtyards: 0, openSpace: 0, gabled: 0, nonRect: 0 }
  for (const { variant } of DEFAULT_CITIES) {
    const { plan } = cityWithBuildings(variant)
    const s = plan.stats
    const buildings = plan.buildings
    assert.ok(s.buildings >= 80, variant + ': zu wenige Gebaeude (' + s.buildings + ')')
    assert.ok(s.builtParcels / s.buildableParcels >= 0.96, variant + ': zu wenige Grundstuecke bebaut')
    assert.equal(s.builtParcels + s.unplacedBuildable, s.buildableParcels)
    assert.equal(Object.values(s.byType).reduce((a, b) => a + b, 0), s.buildings)
    assert.equal(Object.values(s.byShape).reduce((a, b) => a + b, 0), s.buildings)
    assert.equal(Object.values(s.byZone).reduce((a, b) => a + b, 0), s.buildings)
    for (const t of BUILDING_TYPE_ORDER) {
      typeUnion.add(t)
      if (s.byType[t] > 0) assert.ok(s.builtAreaByType[t] > 0)
    }
    for (const sh of Object.keys(s.byShape)) shapeUnion.add(sh)
    for (const k of Object.keys(s.publicBuildings)) if (s.publicBuildings[k] > 0) publicUnion.add(k)
    assert.ok(Object.values(s.byType).filter(v => v > 0).length >= 6, variant + ': zu wenig Gebaeudetypen')
    assert.ok(Object.values(s.byShape).filter(v => v > 0).length >= 5, variant + ': zu wenig Gebaeudeformen')
    assert.ok(s.nonRectangular > 0, variant + ': keine nicht-rechteckigen Gebaeude')
    assert.ok(s.heightMax > s.heightMin * 1.8, variant + ': zu geringe Hoehenvielfalt')
    assert.ok(s.storeysMin >= 1 && s.storeysMax >= 3)
    // Zonenpassung, Hoehen und Geschosse.
    for (const b of buildings) {
      const parcel = cityWithBuildings(variant).city.parcelPlan.parcels.find(p => p.id === b.parcelId)
      const z = parcel.zone
      if (b.type === 'singleFamilyHouse' && b.subtype === 'townhouse') {
        // Zwei zulaessige Faelle laut Plan 2.4 A / 2.5 B:
        // (1) Stadthaus im Blockrand (coreRow, 2-8 Geschosse, volle Breite) oder
        // (2) kompaktes Stadthaus auf kleinem Einfamilienhausgrundstueck (<450 m2,
        //     2 Geschosse, ohne Reihenbindung). Alles andere ist eine Fehlplatzierung.
        const coreRowTownhouse = !!(b.row && ['downtownCore', 'commercial'].includes(parcel.zone) && parcel.morphology === 'coreRow')
        const smallLotTownhouse = !b.row && parcel.zone === 'singleFamily' && parcel.morphology === 'gardenLot' && parcel.area < 450
        assert.ok(coreRowTownhouse || smallLotTownhouse, b.id + ': Stadthaus weder Kernreihe noch kleines Einfamilienhausgrundstueck (' + parcel.zone + '/' + parcel.morphology + ')')
        if (coreRowTownhouse) {
          assert.ok(b.storeys >= 2 && b.storeys <= 8, b.id + ': Stadthaus-Geschosse ' + b.storeys)
          assert.ok(b.height >= 5.4 && b.height <= 31, b.id + ': Stadthaushoehe ' + b.height)
          assert.ok(b.builtArea >= 40 && b.builtArea <= 650, b.id + ': Stadthausflaeche ' + b.builtArea)
        } else {
          assert.equal(b.storeys, 2, b.id + ': kleines Stadthaus nicht 2 Geschosse')
          assert.ok(b.height >= 5.4 && b.height <= 13.2, b.id + ': kleines Stadthaushoehe ' + b.height)
          assert.ok(b.builtArea >= 45 && b.builtArea <= 490, b.id + ': kleines Stadthausflaeche ' + b.builtArea)
        }
        assert.equal(b.category, 'residential')
      } else if (b.type === 'singleFamilyHouse') {
        assert.equal(z, 'singleFamily')
        assert.ok(b.storeys === 2 || (b.subtype === 'villa' && b.storeys === 3), b.id + ': Einfamilienhaus-Geschosse ' + b.storeys)
        assert.ok(b.height >= 5.4 && b.height <= 13.2, b.id + ': Einfamilienhaushoehe ' + b.height)
        assert.ok(b.builtArea >= 45 && b.builtArea <= 490, b.id + ': Einfamilienhausflaeche ' + b.builtArea)
        assert.equal(b.category, 'residential')
      } else if (b.type === 'apartmentHouse') {
        assert.ok(['residential', 'commercial', 'downtownCore', 'singleFamily'].includes(z) || b.row)
        assert.ok(b.storeys >= 2 && b.height >= 5.4, b.id + ': Mehrfamilienhaus zu niedrig')
      } else if (b.type === 'apartmentBlock') {
        // Wohnblock im Kernblockrand ist als urbanBlock-Reihenhaus auch auf
        // zentralen commercial-Bloecken zulaessig (2.4 A / 2.5 B).
        const commercialCoreRow = b.row && z === 'commercial' && parcel.morphology === 'coreRow' && b.subtype === 'urbanBlock'
        assert.ok(['residential', 'downtownCore'].includes(z) || commercialCoreRow, b.id + ': apartmentBlock in falscher Zone ' + z + '/' + parcel.morphology)
        assert.ok(b.storeys >= 2)
        if (!b.row) assert.ok(b.storeys >= 3)
      } else if (b.type === 'officeBuilding') {
        assert.ok(['downtownCore', 'commercial'].includes(z) || b.row)
        if (b.row) assert.ok(b.storeys >= 2 && b.height >= 6.8, b.id + ': Reihenbuero zu niedrig')
        else assert.ok(b.storeys >= 3 && b.height >= 10.4, b.id + ': Buero zu niedrig')
      } else if (b.type === 'shop') {
        if (b.row) assert.ok(b.storeys >= 1 && b.storeys <= 8)
        else assert.ok(b.storeys >= 1 && b.storeys <= 4)
      } else if (b.type === 'supermarket') {
        assert.equal(b.storeys, 1)
        assert.ok(b.height >= 4.5)
      } else if (b.type === 'industrialHall' || b.type === 'warehouse') {
        assert.ok(['industrial', 'logistics'].includes(z) || b.facility)
        assert.ok(b.storeys >= 1 && b.storeys <= 2)
        assert.ok(b.height >= 6.4, b.id + ': Halle zu niedrig')
      } else if (b.type === 'publicBuilding') {
        assert.ok(b.facility && FACILITY_TYPES[b.facility.type], b.id + ': oeffentliches Gebaeude braucht Einrichtung')
        assert.ok(b.storeys >= 1 && b.storeys <= 6)
      }
      if (z === 'downtownCore' && ['officeBuilding', 'apartmentBlock'].includes(b.type) && !b.row) {
        // Freistehende Kerngebaeude 2.4: 3-6 Geschosse (Metropole bis 8).
        assert.ok(b.storeys >= 3 && b.height >= 9, b.id + ': Innenstadt zu niedrig')
      }
      assert.ok(b.openSpaceShare >= 0 && b.openSpaceShare <= 0.995)
      assert.ok(b.roof && (b.roof.type === 'flat' || b.roof.type === 'gabled' || b.roof.type === 'hip') && b.roof.height > 0)
      assert.ok(b.colors && /^#[0-9a-f]{6}$/i.test(b.colors.wall) && /^#[0-9a-f]{6}$/i.test(b.colors.roof))
      assert.ok(Number.isFinite(b.frame.angle))
      if (b.parking) assert.ok(['front', 'side', 'rear'].includes(b.parking.placement))
    }
    // Einrichtungen: Typ, Name, grosses Grundstueck und ausreichend grosse Bauflaeche.
    const facilities = cityWithBuildings(variant).parcelPlan.facilities
    for (const f of facilities) {
      const b = buildings.find(x => x.parcelId === f.parcelId)
      assert.ok(b, variant + ': Einrichtung ohne Gebaeude: ' + f.name)
      assert.equal(b.type, FACILITY_BUILDING_TYPE[f.type], f.type + ': falscher Gebaeudetyp')
      assert.equal(b.name, f.name)
      assert.ok(f.area >= 800, f.type + ': Einrichtungsgrundstueck zu klein')
      assert.ok(b.builtArea >= FACILITY_MIN_BUILT[f.type], f.type + ': Gebaeude zu klein (' + b.builtArea + ' m²)')
      assert.ok(b.footprintArea >= b.builtArea)
    }
    // Statistik-Summen.
    assert.ok(Math.abs(s.builtArea - buildings.reduce((a, b) => a + b.builtArea, 0)) < 1, 'Summe Bauflaeche')
    assert.ok(Math.abs(s.gfa - buildings.reduce((a, b) => a + b.gfa, 0)) < 2, 'Summe Geschossflaeche')
    assert.equal(s.withParking, buildings.filter(b => b.parking).length)
    assert.equal(s.withDriveway, buildings.filter(b => b.driveway).length)
    assert.equal(s.withCourtyard, buildings.filter(b => b.courtyard).length)
    assert.equal(s.parkingSpaces, buildings.reduce((a, b) => a + (b.parking ? b.parking.spaces : 0), 0))
    assert.equal(s.gabledRoofs + s.hipRoofs + s.flatRoofs, s.buildings)
    assert.equal(s.nonRectangular, buildings.filter(b => b.shape !== 'rect').length)
    // Strukturschwellen (kein Plan-Ziel; 2.4 A verlangt Parken nurtypabhaengig,
    // coreRow ist von der Auto-Parkpflicht befreit, Einfamilienhaus nur mit Zufahrt).
    assert.ok(s.withParking >= 4, variant + ': zu wenig Parkflaechen')
    assert.ok(s.parkingSpaces >= 50, variant + ': zu wenig Parkplaetze')
    assert.ok(s.withDriveway >= 15, variant + ': zu wenig Zufahrten')
    totals.buildings += s.buildings
    totals.builtArea += s.builtArea
    totals.gfa += s.gfa
    totals.parking += s.withParking
    totals.spaces += s.parkingSpaces
    totals.driveways += s.withDriveway
    totals.courtyards += s.withCourtyard
    totals.openSpace += s.openSpaceArea
    totals.gabled += s.gabledRoofs
    totals.nonRect += s.nonRectangular
  }
  // Alle neun Gebaeudetypen, alle sechs oeffentlichen Einrichtungsarten und alle Formarten kommen vor.
  assert.deepEqual([...typeUnion].sort(), [...BUILDING_TYPE_ORDER].sort())
  assert.deepEqual([...publicUnion].sort(), ['administration', 'hospital', 'kindergarten', 'school', 'station', 'university'])
  // 2.5 F: ueber eine Stadt mindestens 5 Gebaeudeformen; alle sechs kommen vor.
  assert.deepEqual([...shapeUnion].sort(), ['campus', 'courtyard', 'lShape', 'rect', 'tShape', 'uShape'])
  for (const { variant } of DEFAULT_CITIES) {
    const shapes = cityWithBuildings(variant).plan.stats.byShape
    const present = Object.values(shapes).filter(v => v > 0).length
    assert.ok(present >= 5, variant + ': mindestens 5 Gebaeudeformen je Stadt (Ist ' + present + ')')
  }
  // Untergrenzen aus dem tatsaechlichen Bedarf der vier Staedte (Struktur-
  // sicherung, keine Zielwerte der Planung 2.5): Parken ist bei coreRow und
  // Einfamilienhaus ohne Zufahrt bewusst ausgesetzt, Innenhoefe entstehen nur
  // bei Hof-Formen. Die Zahlen stehen im Bericht offen.
  // Schwellen unveraendert aus 1.2.1; die Ist-Werte 1.2.2 stehen im Bericht
  // docs/reports/phase-citygen-v1.2.1-gebaeudegrundrisse.md.
  assert.ok(totals.parking >= 35, 'zu wenig Gebaeude mit Parkflaeche: ' + totals.parking)
  assert.ok(totals.spaces >= 650, 'zu wenig Parkplaetze: ' + totals.spaces)
  assert.ok(totals.driveways >= 270, 'zu wenig Zufahrten: ' + totals.driveways)
  assert.ok(totals.courtyards >= 45, 'zu wenig Innenhoefe: ' + totals.courtyards)
  // Freiraum = Grundstuecksflaeche minus Bauflaeche. Ist 656.284 m² zu
  // 441.816 m² (Faktor 1,49, Summe ueber die vier Staedte). Kein Plan-Ziel;
  // Untergrenze sichert, dass die Grundstuecke nicht ueberbaut sind (2.4 A
  // verlangt nur fuer singleFamily >= 60 % Frei- bzw. >= 55 % Gartenanteil,
  // geprueft in city-morphology.test.mjs).
  assert.ok(totals.openSpace > totals.builtArea * 1.4, 'Freiraum muss deutlich groesser als bebaute Flaeche sein (' + Math.round(totals.openSpace) + ' zu ' + Math.round(totals.builtArea) + ')')
  assert.ok(totals.gabled >= 340, 'zu wenig Giebeldächer: ' + totals.gabled)
  // Vier Staedte: alle Einrichtungstypen bebaut.
  for (const type of FACILITY_TYPE_ORDER) {
    let count = 0
    let built = 0
    for (const { variant } of DEFAULT_CITIES) {
      const { parcelPlan, plan } = cityWithBuildings(variant)
      count += parcelPlan.facilities.filter(f => f.type === type).length
      built += plan.stats.byType[FACILITY_BUILDING_TYPE[type]] !== undefined ? plan.buildings.filter(b => b.facility && b.facility.type === type).length : 0
    }
    assert.ok(count > 0 && built === count, 'Einrichtungstyp nicht vollstaendig bebaut: ' + type + ' ' + built + '/' + count)
  }
})

test('CityGen 1.2.2 · Physische Verbindung, Huelle, Flaechendeckel, Ladezonen, Zufahrten und Ausrichtung', () => {
  // Feste Regeln aus dem Plan 1.2.2 (complex-fit.js): sechs Formnamen bleiben,
  // additive Layouts, Gang 4-10 m breit / >= 8 m tief / >= 80 m2, gemeinsame
  // Wand >= 6 m (Gang >= 4 m), Hauptteil >= 12 m, Anbauteile >= 80 m2.
  assert.deepEqual(Object.keys(FACILITY_AREA_CAPS).sort(), [...FACILITY_TYPE_ORDER].sort(), 'Flaechendeckel je Einrichtungsart')
  for (const cap of Object.values(FACILITY_AREA_CAPS)) assert.ok(Number.isFinite(cap) && cap > 0)
  assert.deepEqual(HALL_LAYOUT_ORDER, ['hallRect', 'hallL', 'hallT', 'hallU', 'hallStepped', 'hallTwin', 'hallComplex'])
  assert.ok(FACILITY_LAYOUT_ORDER.includes('campusWing') && LAYOUT_DEFS.campusWing.shape === 'campus')
  for (const key of Object.keys(LAYOUT_DEFS)) assert.ok(['rect', 'lShape', 'tShape', 'uShape', 'courtyard', 'campus'].includes(LAYOUT_DEFS[key].shape), key)
  const knownLayouts = new Set([...Object.keys(LAYOUT_DEFS), 'rect', 'lShape', 'tShape', 'uShape', 'courtyard', 'campus'])
  const validAxis = new Set(['frontage', 'edge', 'envelopeLongest', 'envelopeBest'])
  const hallTypes = new Set(['industrialHall', 'warehouse'])
  const localRectOf = (b, part) => {
    const o = b.frame.origin, u = b.frame.u, v = b.frame.v
    const pts = part.map(p => {
      const dx = p.x - o.x, dz = p.z - o.z
      return { x: dx * u.x + dz * u.z, z: dx * v.x + dz * v.z }
    })
    const xs = pts.map(p => p.x), zs = pts.map(p => p.z)
    const x0 = Math.min(...xs), z0 = Math.min(...zs)
    return { x0, z0, w: Math.max(...xs) - x0, d: Math.max(...zs) - z0 }
  }
  const polyDistance = (a, b) => {
    let best = Infinity
    for (const p of a) {
      if (pointInPolygon(p, b)) return 0
      best = Math.min(best, pointToPolygonEdgesDistance(p, b).distance)
    }
    for (const p of b) {
      if (pointInPolygon(p, a)) return 0
      best = Math.min(best, pointToPolygonEdgesDistance(p, a).distance)
    }
    return best
  }
  const frontageEdges = p => (p.frontage && p.frontage.edges ? p.frontage.edges.map(e => [e.a, e.b]) : [])
  for (const { variant } of DEFAULT_CITIES) {
    const { city, plan } = cityWithBuildings(variant)
    const parcelById = new Map(city.parcelPlan.parcels.map(p => [p.id, p]))
    const counts = {}
    const hits = []
    const note = (key, ...info) => { counts[key] = (counts[key] || 0) + 1; if (hits.length < 14) hits.push([key, ...info]) }
    let multiPart = 0, strictComplex = 0, rotated = 0, rotatedComplex = 0, loading = 0, drives = 0, facilityDrives = 0, courtyardCount = 0
    for (const b of plan.buildings) {
      const p = parcelById.get(b.parcelId)
      if (!knownLayouts.has(b.layout)) note('layoutUnknown', b.id, b.layout)
      const isHall = hallTypes.has(b.type)
      if (isHall && !HALL_LAYOUT_ORDER.includes(b.layout)) note('hallLayout', b.id, b.type, b.layout)
      if (b.facility && !isHall && !FACILITY_LAYOUT_ORDER.includes(b.layout)) note('facilityLayout', b.id, b.facility.type, b.layout)
      const strict = isHall || !!b.facility
      const yp = b.yardParts || []
      // Ausrichtung: Rahmendrehungen sind achsenparallel (bestehende Pruefung),
      // axisKind ist gueltig, Hallen/Einrichtungen immer definiert.
      const ak = b.frame && b.frame.axisKind
      if (ak !== null && ak !== undefined && !validAxis.has(ak)) note('axisKind', b.id, ak)
      if (strict && !validAxis.has(ak)) note('axisKindComplex', b.id, ak)
      if (ak && ak !== 'frontage') { rotated++; if (strict) rotatedComplex++ }
      // Physische Verbindung mehrteiliger Grundrisse.
      const rects = b.parts.map(part => localRectOf(b, part))
      const isGang = i => {
        const r = rects[i], mn = Math.min(r.w, r.d), mx = Math.max(r.w, r.d)
        return mn >= 3.9 && mn <= 10.1 && mx >= 7.9 && r.w * r.d >= 79.5
      }
      if (rects.length > 1) {
        multiPart++
        const adj = rects.map(() => [])
        for (let i = 0; i < rects.length; i++) {
          for (let j = i + 1; j < rects.length; j++) {
            const sw = sharedWallLength(rects[i], rects[j])
            if (sw <= 0) continue
            if (strict) {
              const ok = sw >= 5.9 || ((isGang(i) || isGang(j)) && sw >= 3.9)
              if (ok) { adj[i].push(j); adj[j].push(i) }
            } else if (sw >= 1.8) { adj[i].push(j); adj[j].push(i) }
          }
        }
        const seen = new Set([0]), queue = [0]
        while (queue.length) {
          const cur = queue.shift()
          for (const nxt of adj[cur]) if (!seen.has(nxt)) { seen.add(nxt); queue.push(nxt) }
        }
        if (seen.size !== rects.length) note('notConnected', b.id, b.type, b.layout, rects.length)
        if (strict) {
          strictComplex++
          const areas = rects.map(r => r.w * r.d)
          const hasMain = rects.some(r => Math.min(r.w, r.d) >= 11.9)
          if (!hasMain) note('mainTooSmall', b.id, b.layout, JSON.stringify(rects.map(r => [Math.round(r.w), Math.round(r.d)])))
          for (let i = 0; i < rects.length; i++) {
            if (areas[i] < 79.5) note('annexTooSmall', b.id, b.layout, areas[i])
            // Nebenteile >= 6 m breit; Gang-Teile duerfen 4-10 m breit sein.
            if (Math.min(rects[i].w, rects[i].d) < 5.9 && !isGang(i)) note('wingTooNarrow', b.id, b.layout, rects[i].w, rects[i].d)
          }
          if (seen.size !== rects.length) note('complexDisconnected', b.id, b.type, b.layout)
        }
      }
      // Huelle: exakte Vereinigung der Baukoerper; nur die geschlossene
      // Innenhof-Form umfasst zusaetzlich den Innenhof.
      if (b.shape === 'courtyard') {
        if (!b.courtyard || Math.abs(b.footprintArea - (b.builtArea + b.courtyardArea)) > 0.6) note('hullBalance', b.id, b.footprintArea, b.builtArea, b.courtyardArea)
      } else if (Math.abs(b.footprintArea - b.builtArea) > 0.6) note('hullBalance', b.id, b.shape, b.footprintArea, b.builtArea)
      // Flaechendeckel je Einrichtungsart.
      if (b.facility) {
        const cap = FACILITY_AREA_CAPS[b.facility.type]
        if (!(cap > 0) || b.builtArea > cap + 0.15) note('overCap', b.id, b.facility.type, b.builtArea, cap)
      }
      // Innenhoefe: einfach, im Baufenster, ueberlappen keine Baukoerper.
      if (b.courtyard) {
        courtyardCount++
        if (!isSimplePolygon(b.courtyard) || b.courtyardArea <= 0) note('courtyardBad', b.id)
        for (const s of edgeSamples(b.courtyard, 1.0)) if (!insideOrOn(s, p.envelope.polygon)) { note('courtyardOutside', b.id); break }
        if (b.parts.some(pa => interiorOverlap(b.courtyard, pa))) note('courtyardOverlap', b.id)
      }
      // Funktionale Ladezone, Rangieren und Lager fuer jede Halle (inkl. Einrichtungshallen).
      if (isHall) {
        loading++
        const lz = yp.filter(y => y.use === 'ladezone'), rg = yp.filter(y => y.use === 'rangieren'), lg = yp.filter(y => y.use === 'lager')
        if (!yp.length) note('yardMissing', b.id)
        if (lz.length !== 1) note('ladezoneCount', b.id, lz.length)
        if (!rg.length) note('rangierMissing', b.id)
        if (!lg.length) note('lagerMissing', b.id)
        if (b.loadingZoneMissing) note('loadingFlag', b.id)
        const minLen = b.loadingZoneException ? 6 : 12
        if (!(b.loadingZoneLength >= minLen - 0.02)) note('loadingLength', b.id, b.loadingZoneLength, b.loadingZoneException)
        if (b.loadingZoneException && b.loadingZoneLength >= 12 - 1e-6) note('loadingExceptionFlag', b.id, b.loadingZoneLength)
        if (lz.length) {
          if (!(lz[0].area >= 20)) note('ladezoneArea', b.id, lz[0].area)
          const wallDist = Math.min(...b.parts.map(pa => polyDistance(lz[0].polygon, pa)))
          if (!(wallDist <= 1.05)) note('loadingWall', b.id, wallDist)
        }
        if (!b.driveway) note('yardDriveMissing', b.id)
      }
      // Zufahrt: im Grundstueck (bestehend), Breite >= 2,8 m, beginnt an der
      // Strassenfront und erreicht Gebaeude, Parken oder Yard.
      if (b.driveway) {
        drives++
        if (b.facility) facilityDrives++
        if (!(b.driveway.width >= 2.79 && b.driveway.length > 0 && b.driveway.area > 0)) note('driveDims', b.id, b.driveway.width, b.driveway.length)
        let startD = Infinity
        const fedges = frontageEdges(p)
        for (const [a, c] of fedges) {
          for (const pt of b.driveway.polygon) startD = Math.min(startD, distancePointToSegment(pt, a, c).distance)
        }
        if (!(startD <= 1.25)) note('driveStart', b.id, startD, fedges.length)
        const targets = [b.footprint, ...(b.parking ? [b.parking.polygon] : []), ...yp.map(y => y.polygon)]
        const connD = Math.min(...targets.map(t => polyDistance(b.driveway.polygon, t)))
        if (!(connD <= 0.6)) note('driveDisconnected', b.id, connD)
      }
      if (b.facility && !b.driveway) { facilityDrives++; note('facilityDriveMissing', b.id, b.facility.type) }
      // Parken im Baufenster; alle Funktionsflaechen im Grundstueck und ohne
      // innere Ueberlappung mit Baukoerpern oder untereinander.
      if (b.parking) {
        for (const s of edgeSamples(b.parking.polygon, 1.0)) if (!insideOrOn(s, p.envelope.polygon)) { note('parkingOutsideEnv', b.id); break }
      }
      const extras = []
      if (b.parking) extras.push(['parking', b.parking.polygon])
      if (b.driveway) extras.push(['drive', b.driveway.polygon])
      if (b.garage) extras.push(['garage', b.garage.polygon])
      if (b.terrace) extras.push(['terrace', b.terrace.polygon])
      for (const y of yp) extras.push(['yard', y.polygon])
      for (const [kind, poly] of extras) {
        for (const s of edgeSamples(poly, 1.4)) if (!insideOrOn(s, p.polygon)) { note('extraOutside', b.id, kind); break }
        if (interiorOverlap(poly, b.footprint) || b.parts.some(pa => interiorOverlap(poly, pa))) note('extraOverlap', b.id, kind, 'Gebaeude')
      }
      for (let i = 0; i < extras.length; i++) {
        for (let j = i + 1; j < extras.length; j++) {
          if (interiorOverlap(extras[i][1], extras[j][1])) note('extraPairOverlap', b.id, extras[i][0], extras[j][0])
        }
      }
    }
    // Statistik und Ist-Bild plausibilisieren.
    assert.equal(plan.stats.byLayout && Object.values(plan.stats.byLayout).reduce((a, v) => a + v, 0), plan.stats.buildings, variant + ': Layoutsumme')
    assert.equal(plan.stats.multiPartBuildings, multiPart, variant + ': mehrteilige Gebaeude')
    assert.equal(plan.stats.rotatedBuildings, rotated, variant + ': gedrehte Gebaeude')
    assert.equal(plan.stats.complexBuildings, plan.buildings.filter(b => !['rect', 'lShape', 'tShape', 'uShape', 'courtyard', 'campus'].includes(b.layout)).length, variant + ': komplexe Layouts')
    assert.equal(plan.stats.withLoadingZone, plan.buildings.filter(b => (b.yardParts || []).some(y => y.use === 'ladezone')).length, variant + ': Ladezonen')
    assert.equal(plan.stats.withYard, plan.buildings.filter(b => b.yard).length, variant + ': Yards')
    assert.equal(plan.stats.withServiceBand + plan.stats.serviceBandFallback, plan.buildings.filter(b => (['industrial', 'logistics'].includes(b.zone) && hallTypes.has(b.type)) || (b.facility && ['logisticsHub', 'industryPark'].includes(b.facility.type))).length, variant + ': Dienstband')
    assert.ok(multiPart > 0 && strictComplex > 0 && rotated > 0 && rotatedComplex > 0 && loading > 0 && drives > 0 && facilityDrives > 0, variant + ': Grundrisse/Ausrichtung fehlen ' + JSON.stringify({ multiPart, strictComplex, rotated, rotatedComplex, loading, drives, facilityDrives }))
    assert.deepEqual(counts, {}, variant + ': Grundriss-/Funktionsfehler ' + JSON.stringify(hits))
  }
})

test('CityGen 1.2.1 · Vorschau, Startmenue und Viewer binden den Gebaeudeplan ein', () => {
  const { city, plan } = cityWithBuildings('gardenCity')
  const preview = getMapPreview({ kind: 'organic', variant: 'gardenCity', seed: 42017 })
  assert.ok(preview && preview.buildingStats, 'Vorschau braucht Gebaeudekennzahlen')
  assert.equal(preview.buildingStats.version, BUILDING_PLAN_VERSION)
  assert.equal(preview.buildingStats.signature, plan.signature)
  assert.equal(preview.buildingStats.buildings, plan.stats.buildings)
  assert.equal(preview.buildingStats.builtParcels, plan.stats.builtParcels)
  assert.equal(preview.buildingStats.buildableParcels, plan.stats.buildableParcels)
  assert.equal(preview.buildingStats.builtArea, plan.stats.builtArea)
  assert.deepEqual(preview.buildingStats.byType, plan.stats.byType)
  assert.deepEqual(preview.buildingStats.publicBuildings, plan.stats.publicBuildings)
  assert.equal(preview.signature, city.signature)
  assert.ok(preview.notes.some(n => n.includes('Gebaeude (CityGen 1.2.1)')))
  const legacy = getMapPreview({ kind: 'legacy' })
  assert.ok(legacy && !legacy.buildingStats && !legacy.parcelStats)
  // Viewer: Gebaeude-Mesh, Stadtuebersicht blendet Gebaeude weiter aus, API liefert Gebaeudezustand.
  const viewer = read('RuhrCity/src/traffic/traffic-viewer.js')
  for (const re of [
    /import \{\s*attachBuildingPlan,\s*BUILDING_TYPES,\s*BUILDING_TYPE_ORDER,\s*\} from '\.\.\/buildings\/building-generator\.js'/,
    /attachBuildingPlan\(nextCity\)/,
    /function buildPlacedBuildingMesh\(plan\)/,
    /placedBuildings \? buildPlacedBuildingMesh\(buildingPlan\) : buildBuildingMesh\(city\)/,
    /buildingsMesh\.name = placedBuildings \? 'placed-buildings' : 'buildings'/,
    /world\.buildingsMesh\.visible = !state\.parcelOverview/,
    /getBuildingState: \(\) =>/,
    /meshName: mesh \? mesh\.name : null/,
    /buildingPlan: city\?\.buildingPlan \? \{ version: city\.buildingPlan\.version/,
    /city\.buildingPlan\.buildings/,
    /bplanInfo\.stats\.buildings/,
    /Gebäude \(CityGen 1\.2\.1\)/,
    /roofType === 'hip'/,
    /b\.garage && b\.garage\.polygon/,
    /b\.terrace && b\.terrace\.polygon/,
    /b\.balconies/,
    /b\.yardParts/,
  ]) assert.ok(re.test(viewer), 'Viewer-Muster fehlt: ' + re)
  assert.ok(!/city\.buildings\s*=\s*/.test(viewer), 'Viewer darf city.buildings nicht ersetzen')
  const manager = read('RuhrCity/src/maps/map-manager.js')
  assert.match(manager, /import \{ attachBuildingPlan \} from '\.\.\/buildings\/building-generator\.js'/)
  assert.match(manager, /attachParcelPlan\(city\)[\s\S]{0,80}attachBuildingPlan\(city\)/)
  assert.match(manager, /buildingStats,/)
  const menu = read('RuhrCity/src/maps/map-menu-ui.js')
  assert.ok(menu.includes('preview.buildingStats') && menu.includes('bebaubaren Grundstuecken') && menu.includes('preview.buildingStats.signature'))
  const html = read('RuhrCity/traffic-sim.html')
  assert.equal((html.match(/<script type="module" src="src\/traffic\/traffic-viewer\.js">/g) || []).length, 1)
})
