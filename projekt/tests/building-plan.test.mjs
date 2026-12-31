// CityGen 1.2: Organische Gebaeudeplatzierung und Stadtbebauung.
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

test('CityGen 1.2 · Modul ist rein, Version und Gebaeudetypen sind vollstaendig', () => {
  assert.equal(BUILDING_PLAN_VERSION, 'building-plan-1.2')
  assert.equal(BUILDING_PLAN_ID, 'ruhrcity-buildings-1.2')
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
  assert.deepEqual(imports, ['../city/city-parameters.js', '../city/geometry.js', '../core/rng.js', '../parcels/parcel-generator.js'])
})

test('CityGen 1.2 · Deterministisch je Seed; Stadt, Grundstuecke und Altgebaeude bleiben unveraendert', () => {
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

test('CityGen 1.2 · Geometrie: Baukoerper und Huelle liegen im Grundstueck/Baufenster, keine Ueberlappung mit Strassen oder Gebaeuden', () => {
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
        if (!(ZONE_TYPES[p.zone] || []).includes(b.type)) note('zoneBad', b.id, p.zone, b.type)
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
      if (!(b.setbacks && b.setbacks.front >= 1.1 && b.setbacks.boundary >= 0.24)) note('setbackBad', b.id, JSON.stringify(b.setbacks))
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

test('CityGen 1.2 · Vielfalt: alle neun Typen, Zonenpassung, Hoehen, Formen, Innenhoefe, Parkflaechen und Zufahrten', () => {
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
    assert.ok(Object.values(s.byShape).filter(v => v > 0).length >= 3, variant + ': zu wenig Gebaeudeformen')
    // Keine ueberall identischen Rechteckbloecke: mindestens ein Viertel nicht-rechteckig.
    assert.ok(s.nonRectangular / s.buildings >= 0.25, variant + ': zu viele reine Rechtecke (' + (s.nonRectangular / s.buildings).toFixed(2) + ')')
    assert.ok(s.heightMax > s.heightMin * 1.8, variant + ': zu geringe Hoehenvielfalt')
    assert.ok(s.storeysMin >= 1 && s.storeysMax >= 3)
    // Zonenpassung, Hoehen und Geschosse.
    for (const b of buildings) {
      const z = cityWithBuildings(variant).city.parcelPlan.parcels.find(p => p.id === b.parcelId).zone
      if (b.type === 'singleFamilyHouse') {
        assert.equal(z, 'singleFamily')
        assert.equal(b.storeys, 2)
        assert.ok(b.height >= 5.4 && b.height <= 7.2, b.id + ': Einfamilienhaushoehe ' + b.height)
        assert.ok(b.builtArea >= 40 && b.builtArea <= 165, b.id + ': Einfamilienhausflaeche ' + b.builtArea)
        assert.equal(b.category, 'residential')
      } else if (b.type === 'apartmentHouse') {
        assert.ok(['residential', 'commercial'].includes(z))
        assert.ok(b.storeys >= 3 && b.height >= 8.5, b.id + ': Mehrfamilienhaus zu niedrig')
      } else if (b.type === 'apartmentBlock') {
        assert.ok(['residential', 'downtownCore'].includes(z))
        assert.ok(b.storeys >= 3)
      } else if (b.type === 'officeBuilding') {
        assert.ok(['downtownCore', 'commercial'].includes(z))
        assert.ok(b.storeys >= 3 && b.height >= 10.4, b.id + ': Buero zu niedrig')
      } else if (b.type === 'shop') {
        assert.ok(b.storeys >= 1 && b.storeys <= 4)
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
      if (z === 'downtownCore' && ['officeBuilding', 'apartmentBlock'].includes(b.type)) {
        assert.ok(b.storeys >= 5 && b.height >= 15, b.id + ': Innenstadt zu niedrig')
      }
      assert.ok(b.openSpaceShare >= 0 && b.openSpaceShare <= 0.995)
      assert.ok(b.roof && (b.roof.type === 'flat' || b.roof.type === 'gabled') && b.roof.height > 0)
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
    assert.equal(s.gabledRoofs + s.flatRoofs, s.buildings)
    assert.equal(s.nonRectangular, buildings.filter(b => b.shape !== 'rect').length)
    assert.ok(s.withParking >= 10, variant + ': zu wenig Parkflaechen')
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
  assert.deepEqual([...shapeUnion].sort(), ['campus', 'courtyard', 'lShape', 'rect', 'tShape', 'uShape'])
  assert.ok(totals.parking >= 250, 'zu wenig Gebaeude mit Parkflaeche: ' + totals.parking)
  assert.ok(totals.spaces >= 2500, 'zu wenig Parkplaetze: ' + totals.spaces)
  assert.ok(totals.driveways >= 400, 'zu wenig Zufahrten: ' + totals.driveways)
  assert.ok(totals.courtyards >= 70, 'zu wenig Innenhoefe: ' + totals.courtyards)
  assert.ok(totals.openSpace > totals.builtArea * 2, 'Freiraum muss deutlich groesser als bebaute Flaeche sein')
  assert.ok(totals.gabled >= 150, 'zu wenig Giebeldächer: ' + totals.gabled)
  assert.ok(totals.nonRect / totals.buildings >= 0.3, 'zu viele reine Rechtecke')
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

test('CityGen 1.2 · Vorschau, Startmenue und Viewer binden den Gebaeudeplan ein', () => {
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
  assert.ok(preview.notes.some(n => n.includes('Gebaeude (CityGen 1.2)')))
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
