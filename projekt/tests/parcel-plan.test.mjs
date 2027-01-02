// CityGen 1.2.1: Organische Grundstuecks- und Bauflaechengenerierung (Parcel-Plan 1.2, Stadtmorphologie).
// Prueft Determinismus ueber mehrere Seeds, geometrische Gueltigkeit
// (Selbstueberschneidung, Strassen-/Kreuzungsabstand, Blockgrenzen, paarweise
// Ueberlappung), Erschliessung, strikte Trennung von Grundstueck und
// Baufenster (Envelope), Flaechenarten, gezielt reservierte
// Einrichtungsgrundstuecke, die unveraenderte Stadtgenerierung 1.0.0, Vorschau,
// Kamera sowie die Einbindung in Viewer und Startmenue.
// Aufruf: node --test tests/parcel-plan.test.mjs
import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { generateCity } from '../RuhrCity/src/city/city-generator.js'
import {
  resolveMapSelection,
  buildOrganicGenerationInput,
  getMapPreview,
} from '../RuhrCity/src/maps/map-manager.js'
import {
  PARCEL_PLAN_VERSION,
  PARCEL_PLAN_ID,
  PARCEL_KINDS,
  PARCEL_KIND_ORDER,
  FACILITY_TYPES,
  FACILITY_TYPE_ORDER,
  PARCEL_ZONES,
  PARCEL_SETTINGS,
  planParcels,
  attachParcelPlan,
  describeParcelPlan,
} from '../RuhrCity/src/parcels/parcel-generator.js'
import { MORPHOLOGY_VERSION } from '../RuhrCity/src/morphology/profiles.js'
import {
  polygonArea,
  pointInPolygon,
  distancePointToSegment,
  pointToPolygonEdgesDistance,
} from '../RuhrCity/src/city/geometry.js'
import { cameraTargetForLayer, LAYER_VIEW_MODE } from '../RuhrCity/src/traffic/traffic-camera.js'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const read = rel => fs.readFileSync(path.join(root, rel), 'utf8')

const DEFAULT_CITIES = [
  { variant: 'metropolis', seed: 71023 },
  { variant: 'gardenCity', seed: 42017 },
  { variant: 'industryHub', seed: 90311 },
  { variant: 'standard', seed: 20261218 },
]

// Stadt + Grundstuecksplan je Variante nur einmal erzeugen (Laufzeit).
const cache = new Map()
function cityWithPlan(variant, extra = {}) {
  const key = variant + ':' + JSON.stringify(extra)
  if (!cache.has(key)) {
    const city = generateCity(buildOrganicGenerationInput(resolveMapSelection({ kind: 'organic', variant, ...extra })))
    const plan = attachParcelPlan(city)
    cache.set(key, { city, plan })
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
const edgeSamples = (poly, step = 1.5) => {
  const out = []
  for (let i = 0; i < poly.length; i++) {
    const a = poly[i], b = poly[(i + 1) % poly.length]
    const n = Math.max(1, Math.ceil(Math.hypot(b.x - a.x, b.z - a.z) / step))
    for (let k = 0; k < n; k++) out.push({ x: a.x + (b.x - a.x) * k / n, z: a.z + (b.z - a.z) * k / n })
  }
  return out
}
const countKeys = obj => Object.values(obj || {}).reduce((s, v) => s + v, 0)

test('CityGen 1.2.1 · Modul ist rein und exportiert die Planversion', () => {
  assert.equal(MORPHOLOGY_VERSION, 'morphology-1.2.1')
  assert.equal(PARCEL_PLAN_VERSION, 'parcel-plan-1.2')
  assert.equal(PARCEL_PLAN_ID, 'ruhrcity-parcels-1.2')
  assert.equal(PARCEL_KIND_ORDER.length, 13)
  assert.equal(FACILITY_TYPE_ORDER.length, 10)
  for (const kind of PARCEL_KIND_ORDER) {
    const def = PARCEL_KINDS[kind]
    assert.ok(def.label && def.area && /^#[0-9a-f]{6}$/i.test(def.color), 'Flaechenart unvollstaendig: ' + kind)
  }
  for (const type of FACILITY_TYPE_ORDER) {
    const def = FACILITY_TYPES[type]
    assert.ok(def.label && PARCEL_KINDS[def.kind], 'Einrichtungstyp unvollstaendig: ' + type)
    assert.ok(Number.isFinite(def.coverage) && def.coverage > 0 && def.coverage <= 0.85)
    assert.ok(Number.isInteger(def.storeys) && def.storeys >= 1)
  }
  const src = read('RuhrCity/src/parcels/parcel-generator.js')
  const forbidden = [/document\./, /\bwindow\b/, /\bTHREE\b/, /localStorage/, /\bfetch\s*\(/, /XMLHttpRequest/, /three\.module/, /\bMath\.random\b/]
  for (const re of forbidden) assert.ok(!re.test(src), 'Grundstuecksmodul muss rein und deterministisch sein: ' + re)
  const imports = [...src.matchAll(/from\s+'([^']+)'/g)].map(m => m[1]).sort()
  assert.deepEqual(imports, ['../city/city-parameters.js', '../city/geometry.js', '../core/rng.js', '../morphology/profiles.js'])
  assert.ok(Object.keys(PARCEL_ZONES).length >= 6)
  assert.ok(PARCEL_SETTINGS.envelopeSetback >= 1.0 && PARCEL_SETTINGS.streetGap <= 0.5)
})

test('CityGen 1.2.1 · Deterministisch je Seed, verschiedene Seeds teilen unterschiedlich, Stadtgenerierung 1.0.0 bleibt unveraendert', () => {
  for (const { variant, seed } of DEFAULT_CITIES) {
    const { city, plan } = cityWithPlan(variant)
    assert.equal(city.params.seed, seed)
    assert.equal(city.signature.startsWith('city-'), true)
    assert.equal(plan.sourceCitySignature, city.signature)
    // Anhaengen aendert weder Signatur noch bestehende Kennzahlen der Stadt.
    assert.equal(city.parcelPlan, plan)
    assert.equal(city.parcels, plan.parcels)
    assert.equal(city.stats.parcels, plan.stats.parcels)
    assert.equal(city.stats.parcelArea, plan.stats.totalArea)
    assert.equal(city.stats.parcelFacilities, plan.facilities.length)
    assert.equal(city.features.parcelKinds, plan.stats.parcelsByKind)
    assert.equal(city.features.facilityTypes, plan.stats.facilityCounts)
    // Idempotent: erneutes Anhaengen liefert denselben Plan.
    assert.equal(attachParcelPlan(city), plan)
    // Zweite, unabhaengige Planung auf derselben Stadt ist bitgleich.
    const again = planParcels(city)
    assert.equal(again.signature, plan.signature)
    assert.deepEqual(again.parcels, plan.parcels)
    assert.deepEqual(again.facilities, plan.facilities)
    assert.deepEqual(again.stats, plan.stats)
    assert.match(plan.signature, /^parcel-[0-9a-f]{8}$/)
    assert.ok(describeParcelPlan(plan).includes(plan.version) && describeParcelPlan(plan).includes(plan.signature))
    // Gleicher Seed, unabhaengig neu erzeugte Stadt -> identische Aufteilung.
    if (variant === 'gardenCity') {
      const second = generateCity(buildOrganicGenerationInput(resolveMapSelection({ kind: 'organic', variant })))
      const planSecond = planParcels(second)
      assert.equal(planSecond.signature, plan.signature, 'gleicher Seed muss dieselbe Aufteilung ergeben')
      assert.deepEqual(planSecond.parcels.map(p => p.polygon), plan.parcels.map(p => p.polygon))
    }
  }
  // Verschiedene Seeds ergeben andere Grundstuecksaufteilungen (gleiche Variante).
  const base = cityWithPlan('gardenCity')
  const altKeys = [['gardenCity', { seed: 11 }], ['gardenCity', { seed: 90210 }], ['standard', { seed: 555 }], ['metropolis', { seed: 555 }]]
  const signatures = new Set([base.plan.signature, ...DEFAULT_CITIES.map(c => cityWithPlan(c.variant).plan.signature)])
  for (const [variant, extra] of altKeys) {
    const alt = cityWithPlan(variant, extra)
    assert.ok(alt.plan.stats.parcels > 0 && alt.plan.facilities.length > 0)
    assert.ok(!signatures.has(alt.plan.signature), 'Seed ' + extra.seed + ' muss eine eigene Signatur haben')
    signatures.add(alt.plan.signature)
    const ref = cityWithPlan(variant === 'gardenCity' ? 'gardenCity' : variant)
    assert.notEqual(JSON.stringify(alt.plan.parcels.map(p => p.polygon)), JSON.stringify(ref.plan.parcels.map(p => p.polygon)))
  }
  assert.equal(signatures.size, 8)
  // Stadtmodell selbst: Strassen, Bloecke, Gebaeude bleiben die der Stadtgenerierung 1.0.0.
  const { city } = base
  assert.ok(city.network.getAllRoads().length > 100)
  assert.ok(Array.isArray(city.blocks) && city.blocks.length > 50)
  assert.ok(city.stats.buildings > 100 && Array.isArray(city.districts) && city.districts.length > 3)
})

test('CityGen 1.2.1 · Geometrie: gueltige Parzellen, keine Ueberlappung mit Strassen/Kreuzungen/Parzellen, Strassenzugang, Baufenster strikt innerhalb', () => {
  for (const { variant } of DEFAULT_CITIES) {
    const { city, plan } = cityWithPlan(variant)
    const roads = city.network.getAllRoads()
    const roadsById = new Map(roads.map(r => [r.id, r]))
    const ixList = city.intersections.filter(ix => Number.isFinite(ix.x) && ix.radius > 0)
    const blocksById = new Map(city.blocks.map(b => [b.id, b]))
    const counts = { selfIntersect: 0, areaBad: 0, roadOverlap: 0, ixOverlap: 0, outsideBlock: 0, envOutside: 0, envTooTall: 0, envMissing: 0, envBelowMin: 0, frontBelowMin: 0, coverageBad: 0, accessBad: 0, frontageBad: 0, pairOverlap: 0, conservationBad: 0, residualBad: 0, idBad: 0 }
    const hits = []
    const note = (key, info) => { counts[key]++; if (hits.length < 12) hits.push([key, ...info]) }
    const ids = new Set()
    for (const p of plan.parcels) {
      if (ids.has(p.id)) note('idBad', [p.id])
      ids.add(p.id)
      assert.ok(PARCEL_KINDS[p.kind], variant + ': unbekannte Flaechenart ' + p.kind)
      assert.ok(p.label && p.zone, variant + ': Label/Zone fehlt bei ' + p.id)
      const area = polygonArea(p.polygon)
      if (area < 5 || Math.abs(area - p.area) > Math.max(0.5, area * 0.01)) note('areaBad', [p.id, area, p.area])
      const n = p.polygon.length
      if (n < 3) note('selfIntersect', [p.id, 'n=' + n])
      for (let i = 0; i < n; i++) {
        for (let j = i + 2; j < n; j++) {
          if (i === 0 && j === n - 1) continue
          if (properCross(p.polygon[i], p.polygon[(i + 1) % n], p.polygon[j], p.polygon[(j + 1) % n])) { note('selfIntersect', [p.id]); i = n; break }
        }
      }
      const block = blocksById.get(p.blockId)
      assert.ok(block, 'Block fehlt: ' + p.blockId)
      for (const s of edgeSamples(p.polygon, 1.0)) {
        if (!pointInPolygon(s, block.polygon)) { note('outsideBlock', [p.id, 'sample']); break }
      }
      for (const s of edgeSamples(p.polygon, 1.5)) {
        for (const r of roads) {
          const d = distancePointToSegment(s, r.start, r.end).distance
          if (d < r.width / 2 + 0.02) { note('roadOverlap', [p.id, r.id, d.toFixed(2), r.width]); break }
        }
        for (const ix of ixList) {
          if (Math.hypot(s.x - ix.x, s.z - ix.z) < ix.radius + 0.02) { note('ixOverlap', [p.id, ix.type, ix.radius]); break }
        }
      }
      // Baufenster (Envelope) ist strikt Teil der Parzelle und unabhaengig von Gebaeuden.
      assert.ok(Array.isArray(p.envelope.polygon) && p.envelope.polygon.length >= 3, 'Baufenster fehlt: ' + p.id)
      if (!p.envelope.polygon.length || p.envelope.area <= 0) note('envMissing', [p.id])
      for (const e of p.envelope.polygon) if (!pointInPolygon(e, p.polygon)) { note('envOutside', [p.id]); break }
      if (p.envelope.area > p.area + 0.01) note('envTooTall', [p.id, p.envelope.area, p.area])
      if (p.envelope.area > p.area - 1 || !(p.maxFootprintArea > 0)) note('envTooTall', [p.id, 'kein Abstand'])
      if (p.maxFootprintArea > p.envelope.area + 0.02 || p.maxFootprintArea > p.area * p.coverage + 0.02) note('coverageBad', [p.id, p.maxFootprintArea, p.envelope.area, p.area * p.coverage])
      if (Math.abs(p.estimatedGfa - p.maxFootprintArea * p.storeys) > 0.05) note('coverageBad', [p.id, 'gfa'])
      // Nutzbares Baufenster und brauchbare Front fuer bebaubare Grundstuecke:
      // Regelparzellen halten das Zonenprofil, ungeteilte Restparzellen nur die Mindestwerte.
      if (p.utility === 'building') {
        const z = PARCEL_ZONES[p.zone]
        assert.ok(z, variant + ': unbekannte Bauzone ' + p.zone + ' bei ' + p.id)
        // Streifenparzellen folgen ihrem Profil (2.3 A): coreRow Breite >= 5 m x
        // Bautiefe >= 9,8 m => mind. 49 m²; commercialLot Breite >= 10 m x
        // Bautiefe >= 6,2 m => mind. 62 m². Regelparzellen halten das Zonenprofil
        // (residualMinEnvelope bzw. 30 % Mindestflaeche).
        const minEnv = p.morphology === 'coreRow' ? 48 : p.morphology === 'commercialLot' ? 60 : Math.max(PARCEL_SETTINGS.residualMinEnvelope, z.minArea * 0.3)
        if (p.envelope.area < minEnv - 0.01) note('envBelowMin', [p.id, p.zone, p.envelope.area.toFixed(1), p.morphology])
        if (p.frontage.length < Math.max(4, z.minFrontage * 0.5) - 0.001) note('frontBelowMin', [p.id, p.zone, p.frontage.length.toFixed(1)])
      } else if (p.utility === 'facility') {
        if (p.envelope.area < PARCEL_SETTINGS.residualMinEnvelope - 0.01) note('envBelowMin', [p.id, 'facility', p.envelope.area.toFixed(1)])
        if (p.frontage.length < PARCEL_SETTINGS.frontageMinEdge - 0.001) note('frontBelowMin', [p.id, 'facility'])
      }
      // Zugang: Grundstueck liegt an einer Strasse, Zufahrtspunkt auf der Grenze, Buergerkante am Gehwegrand.
      const a = p.access
      const road = a && a.type === 'street' ? roadsById.get(a.roadId) : null
      if (!road) { note('accessBad', [p.id, 'keine Strasse']); continue }
      const dc = distancePointToSegment({ x: a.curbX, z: a.curbZ }, road.start, road.end).distance
      const da = distancePointToSegment({ x: a.x, z: a.z }, road.start, road.end).distance
      const de = pointToPolygonEdgesDistance({ x: a.x, z: a.z }, p.polygon).distance
      if (Math.abs(dc - road.width / 2) > 0.15 || da < road.width / 2 + 0.2 || de > 0.12) note('accessBad', [p.id, dc.toFixed(2), da.toFixed(2), de.toFixed(2), road.width])
      if (!(a.curbLength >= 2.5 && a.curbLength <= PARCEL_SETTINGS.curbLength + 0.01)) note('accessBad', [p.id, 'curbLength', a.curbLength])
      if (!p.frontage || !(p.frontage.length > 0) || !p.frontage.roadIds.includes(a.roadId) || !p.frontage.edges.some(e => e.roadId === a.roadId)) note('frontageBad', [p.id])
    }
    for (let i = 0; i < plan.parcels.length; i++) {
      for (let j = i + 1; j < plan.parcels.length; j++) {
        const A = plan.parcels[i], B = plan.parcels[j], ba = A.bbox, bb = B.bbox
        if (ba.maxX < bb.minX - 0.05 || bb.maxX < ba.minX - 0.05 || ba.maxZ < bb.minZ - 0.05 || bb.maxZ < ba.minZ - 0.05) continue
        let cross = false
        for (let x = 0; x < A.polygon.length && !cross; x++) {
          for (let y = 0; y < B.polygon.length && !cross; y++) {
            if (properCross(A.polygon[x], A.polygon[(x + 1) % A.polygon.length], B.polygon[y], B.polygon[(y + 1) % B.polygon.length])) cross = true
          }
        }
        if (cross || pointInPolygon(A.centroid, B.polygon) || pointInPolygon(B.centroid, A.polygon)) note('pairOverlap', [A.id, B.id])
      }
    }
    // Flaechenbilanz: Blockkern = Summe der Parzellen + ausgewiesene verworfene Restflaeche.
    // Verworfene Restkerne sind nicht bebaubare Splitter (Baufenster unter Mindestgroesse).
    let residualTotal = 0
    let residualCells = 0
    let residualWithoutParcels = 0
    for (const bp of plan.blocks) {
      if (bp.droppedCells) {
        residualCells += bp.droppedCells
        residualTotal += bp.droppedArea || 0
        if (!(bp.droppedArea > 0)) note('residualBad', [bp.blockId, 'droppedArea'])
        if (!bp.parcelIds.length) residualWithoutParcels++
      }
      // Blockhof (CityGen 1.2.1): additive Hof-Flaechen im Blockplan.
      if ((bp.courtyardArea || 0) > 0.01) {
        if (!Array.isArray(bp.courtyards) || !bp.courtyards.length) note('conservationBad', [bp.blockId, 'courtyards fehlen'])
        else {
          const csum = bp.courtyards.reduce((s, c) => s + (c.area || 0), 0)
          if (Math.abs(csum - bp.courtyardArea) > Math.max(0.5, bp.courtyardArea * 0.01)) note('conservationBad', [bp.blockId, 'hofsumme', csum, bp.courtyardArea])
          for (const c of bp.courtyards) if (!c.polygon || !(c.area > 0)) note('conservationBad', [bp.blockId, 'hof ungueltig'])
        }
      }
      if (!bp.parcelIds.length && !bp.droppedCells && !(bp.courtyardArea > 0)) continue
      // Flaechenbilanz je Block: Kern = Parzellen + Blockhof + verworfene Splitter.
      const unexplained = (bp.coreArea - bp.parcelArea) - (bp.droppedArea || 0) - (bp.courtyardArea || 0)
      if (Math.abs(unexplained) > Math.max(1.0, bp.coreArea * 0.01)) note('conservationBad', [bp.blockId, unexplained.toFixed(2), bp.coreArea])
      if (bp.parcelArea + (bp.droppedArea || 0) + (bp.courtyardArea || 0) > bp.coreArea + 0.1) note('conservationBad', [bp.blockId, 'ueber Kern'])
      if (bp.parcelIds.length) {
        const sum = plan.parcels.filter(p => p.blockId === bp.blockId).reduce((s, p) => s + p.area, 0)
        if (Math.abs(sum - bp.parcelArea) > 0.1) note('conservationBad', [bp.blockId, 'summe'])
      } else if (!(bp.courtyardArea > 0) && Math.abs((bp.droppedArea || 0) - bp.coreArea) > Math.max(1.0, bp.coreArea * 0.01)) note('conservationBad', [bp.blockId, 'Restkern'])
    }
    assert.equal(plan.stats.droppedResidualCells, residualCells, variant + ': Restzellen-Zaehler')
    assert.ok(Math.abs(plan.stats.droppedResidualArea - residualTotal) < 0.1, variant + ': Restflaechen-Summe')
    // CityGen 1.2.1: kleine Splitterzellen bleiben als verworfener Rest uebrig
    // (Metropole bis ~1 %, uebrige Staedte deutlich darunter); nie mehr Zellen als Parzellen.
    const residualShare = residualTotal / plan.stats.totalArea
    assert.ok(residualShare < 0.015 && residualCells <= plan.stats.parcels, variant + ': zu viel verworfene Restflaeche ' + residualTotal.toFixed(1) + ' m² (' + (residualShare * 100).toFixed(2) + ' %) in ' + residualCells + ' Zellen')
    assert.ok(Math.abs(plan.stats.courtyardArea - plan.blocks.reduce((s, bp) => s + (bp.courtyardArea || 0), 0)) < 0.1, variant + ': Hof-Flaechen-Summe')
    // Jeder Block ohne Grundstueck ist erklaert: kein gueltiger Kern, verworfener Restkern oder unplatzierte Einrichtung.
    let coreless = 0
    let facilityUnplaced = 0
    let courtyardOnly = 0
    for (const bp of plan.blocks) {
      if (bp.parcelIds.length) continue
      if (bp.droppedCells && bp.droppedArea > 0) continue
      if ((bp.courtyardArea || 0) > 0 && !bp.droppedCells) { courtyardOnly++; continue }
      if (bp.coreArea === 0 && !bp.facilityType) { coreless++; continue }
      if (bp.facilityType && bp.coreArea > 0) { facilityUnplaced++; continue }
      note('residualBad', [bp.blockId, 'unerklaerter Block ohne Grundstueck'])
    }
    assert.equal(plan.stats.blocksWithoutParcels, residualWithoutParcels + coreless + facilityUnplaced + courtyardOnly, variant + ': Bloecke ohne Grundstuecke muessen erklaert sein')
    assert.ok(facilityUnplaced <= 2, variant + ': zu viele nicht platzierte Einrichtungsbloecke')
    assert.deepEqual(counts, { selfIntersect: 0, areaBad: 0, roadOverlap: 0, ixOverlap: 0, outsideBlock: 0, envOutside: 0, envTooTall: 0, envMissing: 0, envBelowMin: 0, frontBelowMin: 0, coverageBad: 0, accessBad: 0, frontageBad: 0, pairOverlap: 0, conservationBad: 0, residualBad: 0, idBad: 0 }, variant + ': Geometriefehler ' + JSON.stringify(hits))
    assert.equal(plan.stats.withStreetAccess, plan.parcels.length, variant + ': jedes Grundstueck braucht Strassenzugang')
    assert.equal(plan.stats.withEnvelope, plan.parcels.length, variant + ': jedes Grundstueck braucht ein Baufenster')
    assert.equal(plan.stats.blocks, city.blocks.length)
    assert.equal(plan.stats.blocksWithParcels + plan.stats.blocksWithoutParcels, plan.stats.blocks)
    assert.ok(plan.stats.blocksWithParcels / plan.stats.blocks > 0.9, variant + ': zu wenige Bloecke mit Grundstuecken')
    assert.ok(plan.stats.envelopeArea < plan.stats.totalArea && plan.stats.envelopeArea > plan.stats.totalArea * 0.5)
    assert.ok(plan.stats.groundFloorCapacity <= plan.stats.envelopeArea + 1)
    assert.ok(plan.stats.capacity.residentialGfa > 0 && plan.stats.capacity.nonResidentialGfa > 0)
    assert.ok(plan.stats.capacity.estimatedResidents > 0 && plan.stats.capacity.estimatedJobs > 0)
  }
})

test('CityGen 1.2.1 · Organische Vielfalt: Groessen, Formen und Zonen', () => {
  for (const { variant } of DEFAULT_CITIES) {
    const { city, plan } = cityWithPlan(variant)
    const s = plan.stats
    assert.ok(s.parcels >= 100, variant + ': zu wenige Grundstuecke')
    assert.ok(s.maxArea / s.minArea >= 20, variant + ': zu gleichfoermige Groessen')
    assert.ok(s.medianArea > s.minArea && s.medianArea < s.maxArea)
    let nonRect = 0
    const vertCounts = new Set()
    for (const p of plan.parcels) {
      vertCounts.add(p.polygon.length)
      if (p.polygon.length !== 4) nonRect++
    }
    assert.ok(vertCounts.size >= 6, variant + ': zu wenig Formenvielfalt')
    // Kern-Reihenparzellen sind geometrisch Rechtecke (Streifenschnitt); der Rest bleibt organisch.
    assert.ok(nonRect / s.parcels >= 0.30, variant + ': zu viele Rechtecke (' + (nonRect / s.parcels).toFixed(2) + ')')
    assert.equal(countKeys(s.parcelsByKind), s.parcels, variant + ': Flaechenarten-Summe')
    assert.equal(countKeys(s.parcelsByZone), s.parcels, variant + ': Zonen-Summe')
    // Zonen mit tatsaechlich erzeugten Grundstuecken muessen im Profil existieren.
    for (const zone of Object.keys(s.parcelsByZone)) {
      assert.ok(PARCEL_ZONES[zone] || ['park', 'green', 'square', 'infrastructure', 'civic'].includes(zone), variant + ': unbekannte Zone ' + zone)
    }
    const hasDowntown = city.districts.some(d => d.type === 'downtown')
    const hasCommercial = city.districts.some(d => d.type === 'commercial')
    const hasIndustrialBlocks = city.blocks.filter(b => b.districtType === 'industrial').length >= 6
    assert.equal(s.parcelsByKind.downtown > 0, hasDowntown, variant + ': Innenstadtgrundstuecke nur mit Innenstadtviertel')
    assert.equal(s.parcelsByKind.industrial > 0, hasIndustrialBlocks, variant + ': Industriegrundstuecke nur in Industrievierteln mit genug Bloecken')
    assert.equal(s.parcelsByKind.commercial > 0, hasCommercial, variant + ': Gewerbegrundstuecke nur mit Geschaeftsviertel')
    for (const kind of ['residential', 'singleFamily', 'commercial', 'logistics', 'park', 'green', 'infrastructure', 'civic', 'retail', 'transport']) {
      assert.ok(s.parcelsByKind[kind] > 0, variant + ': Flaechenart fehlt: ' + kind)
    }
    // Einfamilienhausgebiete liegen in Wohnvierteln am Stadtrand (bzw. Gartenstadt).
    const sf = plan.parcels.filter(p => p.kind === 'singleFamily')
    assert.ok(sf.every(p => p.districtType === 'residential' && p.zone === 'singleFamily' && p.coverage <= 0.35 && p.storeys === 2))
    const res = plan.parcels.filter(p => p.kind === 'residential')
    assert.ok(res.every(p => p.districtType === 'residential' && p.zone === 'residential' && p.storeys >= 2 && p.storeys <= 4))
    const dt = plan.parcels.filter(p => p.kind === 'downtown')
    // Kernprofil 2.5 B: 2-8 Geschosse, Deckung 0,65-0,85 (Reihenparzellen).
    assert.ok(dt.every(p => p.districtType === 'downtown' && p.zone === 'downtownCore' && p.coverage >= 0.6 && p.coverage <= 0.86 && p.storeys >= 2 && p.storeys <= 8))
    if (dt.length) assert.ok(dt.reduce((a, p) => a + p.area, 0) / dt.length < res.reduce((a, p) => a + p.area, 0) / Math.max(1, res.length), variant + ': Innenstadtgrundstuecke muessen kleiner als Wohngrundstuecke sein')
    // Oeffentliche Freiflaechen sind eigene Grundstuecksarten ohne Gebaeudecharakter.
    const parks = plan.parcels.filter(p => p.kind === 'park' || p.kind === 'green' || p.kind === 'square')
    assert.ok(parks.length > 0 && parks.every(p => p.utility === 'open' && p.coverage <= 0.05))
    const infra = plan.parcels.filter(p => p.kind === 'infrastructure')
    assert.ok(infra.length > 0 && infra.every(p => p.utility === 'infrastructure' && p.zone === 'infrastructure' && Array.isArray(p.infrastructureKinds) && p.blockId.startsWith('block-')))
  }
  // Zusammen decken die vier Staedte alle 13 Flaechenarten ab.
  const union = new Set()
  for (const { variant } of DEFAULT_CITIES) for (const k of Object.keys(cityWithPlan(variant).plan.stats.parcelsByKind)) union.add(k)
  assert.deepEqual([...union].sort(), [...PARCEL_KIND_ORDER].sort())
})

test('CityGen 1.2.1 · Grossstadt-Einrichtungen werden gezielt auf geeigneten Grundstuecken reserviert', () => {
  for (const { variant } of DEFAULT_CITIES) {
    const { city, plan } = cityWithPlan(variant)
    const s = plan.stats
    const districts = city.districts
    const residentialDistricts = districts.filter(d => d.type === 'residential')
    const commercialDistricts = districts.filter(d => d.type === 'commercial')
    const hasIndustrialBlocks = city.blocks.filter(b => b.districtType === 'industrial').length >= 6
    const parcelsById = new Map(plan.parcels.map(p => [p.id, p]))
    const blockPlansById = new Map(plan.blocks.map(b => [b.blockId, b]))
    assert.equal(countKeys(s.facilityCounts), plan.facilities.length, variant + ': Einrichtungszaehlung')
    assert.equal(s.facilities, plan.facilities.length)
    assert.equal(Object.keys(s.facilityCounts).length, plan.facilities.length ? [...new Set(plan.facilities.map(f => f.type))].length : 0)
    assert.equal(s.facilityCounts.university, 1, variant + ': genau eine Universitaet')
    assert.ok(s.facilityCounts.hospital >= 1, variant + ': mindestens ein Krankenhaus')
    assert.ok(s.facilityCounts.school >= residentialDistricts.length, variant + ': Schule je Wohnviertel')
    assert.ok(s.facilityCounts.kindergarten >= 1, variant + ': Kindergaerten fehlen')
    assert.equal(s.facilityCounts.station, 2, variant + ': Haupt- und Bezirksbahnhof')
    assert.ok(s.facilityCounts.supermarket >= residentialDistricts.length, variant + ': Supermarkt je Wohnviertel')
    assert.equal(s.facilityCounts.mall, 1, variant + ': ein Einkaufszentrum')
    assert.ok(s.facilityCounts.administration >= 1, variant + ': Verwaltung fehlt')
    assert.ok(s.facilityCounts.logisticsHub >= 1, variant + ': Logistikzentrum fehlt')
    assert.equal(s.facilityCounts.industryPark >= 1, hasIndustrialBlocks, variant + ': Industriepark nur mit Industrievierteln')
    const blockIds = new Set()
    const namesByType = new Map()
    for (const f of plan.facilities) {
      assert.ok(FACILITY_TYPE_ORDER.includes(f.type), 'unbekannter Einrichtungstyp ' + f.type)
      const def = FACILITY_TYPES[f.type]
      assert.ok(!blockIds.has(f.blockId), variant + ': Einrichtungsblock doppelt belegt: ' + f.blockId)
      blockIds.add(f.blockId)
      const p = parcelsById.get(f.parcelId)
      assert.ok(p, variant + ': Einrichtungsparzelle fehlt: ' + f.parcelId)
      assert.equal(p.blockId, f.blockId)
      assert.equal(p.kind, def.kind, f.type + ': falsche Flaechenart')
      assert.equal(p.utility, 'facility')
      assert.equal(p.zone, 'civic')
      assert.ok(p.facility && p.facility.type === f.type && p.facility.name === f.name && p.facility.rank === f.rank)
      assert.ok(typeof f.reason === 'string' && f.reason.length >= 12, 'Eignungsbegruendung fehlt: ' + f.type)
      assert.ok(f.name && f.label === def.label)
      const bp = blockPlansById.get(f.blockId)
      assert.equal(bp.zone, 'facility')
      assert.deepEqual(bp.parcelIds, [p.id], 'Einrichtungsblock ist genau eine reservierte Parzelle')
      assert.equal(bp.facilityType, f.type)
      assert.equal(bp.districtType, f.districtType)
      assert.equal(p.districtType, f.districtType, f.type + ': Viertelbezug')
      assert.equal(p.access.type, 'street')
      assert.ok(f.area >= 800, f.type + ': reserviertes Grundstueck zu klein')
      // Namen je Typ eindeutig.
      if (!namesByType.has(f.type)) namesByType.set(f.type, new Set())
      assert.ok(!namesByType.get(f.type).has(f.name), variant + ': Einrichtungsname doppelt: ' + f.name)
      namesByType.get(f.type).add(f.name)
      const districtName = districts.find(d => d.id === f.districtId).name
      if (f.type === 'station' && f.rank === 0) assert.equal(f.name, 'Hauptbahnhof')
      else if (f.type === 'administration' && f.rank === 0) assert.equal(f.name, 'Rathaus')
      else if (f.type === 'station') assert.ok(f.name.startsWith('Bahnhof ' + districtName), f.name + ': Bahnhofsname mit Viertel')
      else assert.ok(f.name.includes(districtName), f.name + ': Viertelname im Einrichtungsnamen')
      // Gezielte Eignungskriterien je Typ (Lage, Groesse, Anbindung).
      if (f.type === 'university') assert.ok(['downtown', 'commercial', 'residential'].includes(f.districtType) && f.area >= 2600)
      if (f.type === 'hospital') assert.ok(f.districtType !== 'industrial' && f.area >= 2400)
      if (f.type === 'school') assert.ok(['residential', 'commercial'].includes(f.districtType) && f.area >= 1600)
      if (f.type === 'kindergarten') assert.ok(f.districtType === 'residential' && f.area >= 800)
      if (f.type === 'station') assert.ok(f.area >= 1800 && typeof f.roadName === 'string' && f.roadName.length > 0 && /Haupt/.test(f.reason))
      if (f.type === 'station' && f.rank === 0) assert.ok(/Hauptstrasse|Knoten/.test(f.reason))
      if (f.type === 'supermarket') assert.ok(['residential', 'commercial'].includes(f.districtType) && f.area >= 1000)
      if (f.type === 'mall') assert.ok(f.districtType === 'commercial' && f.area >= 2200)
      if (f.type === 'administration' && f.rank === 0) assert.ok(['downtown', 'commercial'].includes(f.districtType) && f.area >= 2000)
      if (f.type === 'administration' && f.rank === 1) assert.ok(['residential', 'commercial', 'downtown'].includes(f.districtType) && f.area >= 1500)
      if (f.type === 'logisticsHub') assert.ok(f.districtType === 'industrial' && f.area >= 4200)
      if (f.type === 'industryPark') assert.ok(f.districtType === 'industrial' && f.area >= 1600)
    }
    // Alle Wohnviertel mit Schule und Supermarkt versorgt; Geschaeftsviertel mit Schule.
    for (const d of residentialDistricts) {
      assert.ok(plan.facilities.some(f => f.type === 'school' && f.districtId === d.id), variant + ': Schule fehlt in ' + d.name)
      assert.ok(plan.facilities.some(f => f.type === 'supermarket' && f.districtId === d.id), variant + ': Supermarkt fehlt in ' + d.name)
    }
    for (const d of commercialDistricts) {
      assert.ok(plan.facilities.some(f => f.type === 'school' && f.districtId === d.id), variant + ': Schule fehlt in ' + d.name)
      assert.ok(plan.facilities.some(f => f.type === 'supermarket' && f.districtId === d.id), variant + ': Supermarkt fehlt in ' + d.name)
    }
    // Bahnhoefe: Hauptbahnhof und Bezirksbahnhof in verschiedenen Vierteln.
    const stations = plan.facilities.filter(f => f.type === 'station')
    assert.notEqual(stations[0].districtId, stations[1].districtId)
    assert.equal(stations.find(f => f.rank === 0).name, 'Hauptbahnhof')
    assert.match(stations.find(f => f.rank === 1).name, /^Bahnhof /)
    // Einrichtungsgrundstuecke sind nicht Teil der regulaeren Aufteilung (eigene Zonen).
    assert.equal(plan.parcels.filter(p => p.facility).length, plan.facilities.length)
    // Alle Einrichtungsgrundstuecke liegen in der Zone 'civic'; ihre Flaechenart folgt dem Einrichtungstyp.
    assert.equal(s.parcelsByZone.civic, plan.facilities.length)
    assert.equal(s.parcelsByKind.civic, plan.facilities.filter(f => f.kind === 'civic').length)
    assert.equal(s.parcelsByKind.transport, 2)
    assert.equal(s.parcelsByKind.retail, plan.facilities.filter(f => f.kind === 'retail').length)
    for (const f of plan.facilities) assert.equal(f.kind, FACILITY_TYPES[f.type].kind)
  }
  // Staedteuebergreifend sind alle 10 Einrichtungstypen vertreten.
  const union = new Set()
  for (const { variant } of DEFAULT_CITIES) for (const t of Object.keys(cityWithPlan(variant).plan.stats.facilityCounts)) union.add(t)
  assert.deepEqual([...union].sort(), [...FACILITY_TYPE_ORDER].sort())
})

test('CityGen 1.2.1 · Vorschau im Startmenue, Kamera-Grundstuecksuebersicht und Viewer-Einbindung', () => {
  const { city, plan } = cityWithPlan('gardenCity')
  const preview = getMapPreview({ kind: 'organic', variant: 'gardenCity', seed: 42017 })
  assert.ok(preview && preview.parcelStats, 'Vorschau braucht Grundstueckskennzahlen')
  assert.equal(preview.parcelStats.version, PARCEL_PLAN_VERSION)
  assert.equal(preview.parcelStats.signature, plan.signature)
  assert.equal(preview.parcelStats.parcels, plan.stats.parcels)
  assert.equal(preview.parcelStats.blocksWithParcels, plan.stats.blocksWithParcels)
  assert.equal(preview.parcelStats.blocks, plan.stats.blocks)
  assert.equal(preview.parcelStats.facilities, plan.facilities.length)
  assert.equal(preview.parcelStats.totalArea, plan.stats.totalArea)
  assert.deepEqual(preview.parcelStats.byKind, plan.stats.parcelsByKind)
  assert.deepEqual(preview.parcelStats.facilityCounts, plan.stats.facilityCounts)
  assert.equal(preview.signature, city.signature, 'Stadtsignatur der Vorschau bleibt die der Stadtgenerierung 1.0.0')
  assert.ok(preview.notes.some(n => n.includes('Grundstuecke')), 'Vorschauhinweis zu Grundstuecken fehlt')
  const legacy = getMapPreview({ kind: 'legacy' })
  assert.ok(legacy && !legacy.parcelStats, 'Legacy-Grid hat keine Grundstuecksplanung')

  // Kamera: Grundstuecksuebersicht steil von oben ueber der Stadtmitte, unabhaengig vom Fokus.
  const center = { x: 12, z: -34 }
  const baseArgs = { activeLayer: 0, mapSize: 1900, center, garages: [], layerMode: LAYER_VIEW_MODE.AUTO }
  const focus = { x: 500, y: 0, z: 400, layer: 0 }
  const normal = cameraTargetForLayer({ ...baseArgs, focusPosition: focus, followCamera: true })
  const overview = cameraTargetForLayer({ ...baseArgs, focusPosition: focus, followCamera: false, overviewCamera: true })
  const parcels = cameraTargetForLayer({ ...baseArgs, focusPosition: focus, followCamera: false, parcelOverview: true })
  assert.equal(normal.x, 500)
  assert.equal(overview.polar, 0.6)
  assert.equal(parcels.x, center.x)
  assert.equal(parcels.z, center.z)
  assert.equal(parcels.polar, 0.3)
  assert.equal(parcels.distance, 1900 * 1.08)
  assert.ok(parcels.distance > overview.distance && parcels.polar < overview.polar, 'Grundstuecksuebersicht ist steiler und weiter als die Stadtuebersicht')
  const both = cameraTargetForLayer({ ...baseArgs, followCamera: false, overviewCamera: true, parcelOverview: true })
  assert.equal(both.polar, 0.3, 'Grundstuecksuebersicht hat Vorrang vor der Stadtuebersicht')
  // Der Umschalter im Viewer beendet die Verfolgerkamera, daher greift die Uebersicht dort.
  const overviewNoFocus = cameraTargetForLayer({ ...baseArgs, mapSize: 40, parcelOverview: true })
  assert.equal(overviewNoFocus.distance, 130, 'Mindestabstand der Uebersicht')
  assert.equal(cameraTargetForLayer({ ...baseArgs, mapSize: 1500, center }).parcelOverview, undefined)
  assert.deepEqual(cameraTargetForLayer({ ...baseArgs, mapSize: 1500, center }), cameraTargetForLayer({ ...baseArgs, mapSize: 1500, center, parcelOverview: false }))

  // Viewer: Einbindung, Umschalter, API und Erhalt der bestehenden Stadtuebersicht.
  const viewer = read('RuhrCity/src/traffic/traffic-viewer.js')
  for (const re of [
    /import \{\s*attachParcelPlan,\s*PARCEL_KINDS,\s*PARCEL_KIND_ORDER,\s*\} from '\.\.\/parcels\/parcel-generator\.js'/,
    /attachParcelPlan\(nextCity\)/,
    /function buildParcelOverlay\(city\)/,
    /ShapeUtils\.triangulateShape/,
    /'Grundstücksübersicht'/,
    /'Grundstücke anzeigen'/,
    /parcelOverview: state\.parcelOverview/,
    /const applyParcelVisuals = \(\) =>/,
    /getParcelState: \(\) =>/,
    /setParcelOverview: flag =>/,
    /setParcelsVisible: visible =>/,
    /toggleParcelOverview: \(\) => state\.onShowParcelOverview\(\)/,
    /isParcelOverview: \(\) => !!state\.parcelOverview/,
    /parcelsVisible: params\.get\('parcels'\) !== '0'/,
    /url\.searchParams\.set\('parcelView', '1'\)/,
    /initialParams\.get\('parcelView'\) === '1'/,
    /showOverview: \(\) => state\.onShowOverview\(\)/,
    /overviewBtn\.classList\.toggle\('active', !!state\.overviewCamera\)/,
    /isOverviewCamera: \(\) => state\.overviewCamera/,
    /initialParams\.get\('play'\) === '1'\) enterPlayMode\(\)/,
    /'Stadtübersicht'/,
    /cityVersion: CITY_GENERATION_VERSION/,
  ]) assert.ok(re.test(viewer), 'Viewer-Muster fehlt: ' + re)
  assert.ok((viewer.match(/applyParcelVisuals\(\)/g) || []).length >= 8, 'Grundstuecksdarstellung muss bei Ansichtswechseln aktualisiert werden')
  const html = read('RuhrCity/traffic-sim.html')
  assert.equal((html.match(/<script type="module" src="src\/traffic\/traffic-viewer\.js">/g) || []).length, 1)
  for (const cls of ['parcel-box', 'parcel-toggle', 'parcel-legend', 'parcel-swatch', 'parcel-facilities']) assert.ok(html.includes('.' + cls), 'Parcel-CSS fehlt: ' + cls)
  const menuUi = read('RuhrCity/src/maps/map-menu-ui.js')
  assert.ok(menuUi.includes('Grundstuecke auf ') && menuUi.includes('reservierte Einrichtungsgrundstuecke') && menuUi.includes('preview.parcelStats.signature'))
  const manager = read('RuhrCity/src/maps/map-manager.js')
  assert.ok(/generateCity\(buildOrganicGenerationInput\(resolved\)\)[\s\S]{0,200}attachParcelPlan\(city\)/.test(manager), 'Vorschau muss den Grundstuecksplan anhängen')
})
