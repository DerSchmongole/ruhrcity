import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import {
  generateCity,
  describeCity,
  computeCitySignature,
  GENERATION_STEP_ORDER,
  GENERATION_STEP_LABELS,
} from '../RuhrCity/src/city/city-generator.js'
import {
  DEFAULT_CITY_PARAMETERS,
  CITY_PARAMETER_LIMITS,
  CITY_VARIANTS,
  CITY_VARIANT_LIST,
  normalizeCityParameters,
  resolveCityParameters,
  describeCityParameters,
  deriveSeed,
} from '../RuhrCity/src/city/city-parameters.js'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const gameRoot = path.join(root, 'RuhrCity')
const cityRoot = path.join(gameRoot, 'src', 'city')

const defaultCity = generateCity({})

test('Stadtparameter: Standardwerte, Grenzen, Varianten und Normalisierung', () => {
  const requiredKeys = [
    'mapSize', 'seed', 'roadDensity', 'districtCount', 'buildingCount', 'averageBuildingHeight',
    'mainRoads', 'sideRoads', 'openSpaceShare', 'infrastructureShare',
  ]
  assert.deepEqual(Object.keys(DEFAULT_CITY_PARAMETERS).sort(), [...requiredKeys].sort())
  assert.deepEqual(Object.keys(CITY_PARAMETER_LIMITS).sort(), [...requiredKeys].sort())
  for (const key of requiredKeys) {
    const [min, max] = CITY_PARAMETER_LIMITS[key]
    assert.ok(min < max, key + ': Grenzen ungueltig')
    assert.ok(DEFAULT_CITY_PARAMETERS[key] >= min && DEFAULT_CITY_PARAMETERS[key] <= max, key + ': Standard ausserhalb der Grenzen')
  }
  // Normalisierung klemmt und rundet deterministisch
  const clamped = normalizeCityParameters({
    mapSize: 10, seed: -1, roadDensity: 5, districtCount: 999, buildingCount: 1,
    averageBuildingHeight: 999, mainRoads: 0, sideRoads: 999, openSpaceShare: 2, infrastructureShare: -3,
  })
  assert.equal(clamped.mapSize, CITY_PARAMETER_LIMITS.mapSize[0])
  assert.equal(clamped.seed, 4294967295)
  assert.equal(clamped.roadDensity, CITY_PARAMETER_LIMITS.roadDensity[1])
  assert.equal(clamped.districtCount, CITY_PARAMETER_LIMITS.districtCount[1])
  assert.equal(clamped.buildingCount, CITY_PARAMETER_LIMITS.buildingCount[0])
  assert.equal(clamped.averageBuildingHeight, CITY_PARAMETER_LIMITS.averageBuildingHeight[1])
  assert.equal(clamped.mainRoads, CITY_PARAMETER_LIMITS.mainRoads[0])
  assert.equal(clamped.sideRoads, CITY_PARAMETER_LIMITS.sideRoads[1])
  assert.equal(clamped.openSpaceShare, CITY_PARAMETER_LIMITS.openSpaceShare[1])
  assert.equal(clamped.infrastructureShare, CITY_PARAMETER_LIMITS.infrastructureShare[0])
  // Strings werden akzeptiert, ungueltige Werte fallen auf Standard zurueck
  assert.equal(normalizeCityParameters({ seed: '12345', mapSize: '1500' }).seed, 12345)
  assert.equal(normalizeCityParameters({ seed: '12345', mapSize: '1500' }).mapSize, 1500)
  assert.equal(normalizeCityParameters({ mapSize: 'abc' }).mapSize, DEFAULT_CITY_PARAMETERS.mapSize)
  assert.deepEqual(normalizeCityParameters({}), { ...DEFAULT_CITY_PARAMETERS })
  // Varianten sind reine Parametersaetze desselben Generators
  assert.ok(CITY_VARIANT_LIST.length >= 2)
  const signatures = new Set()
  for (const variant of CITY_VARIANT_LIST) {
    assert.ok(variant.key && variant.label && variant.params)
    const resolved = resolveCityParameters({ variant: variant.key })
    assert.deepEqual(resolved, normalizeCityParameters(variant.params))
    signatures.add(JSON.stringify(resolved))
  }
  assert.equal(signatures.size, CITY_VARIANT_LIST.length, 'Varianten muessen unterschiedliche Parameter haben')
  assert.throws(() => resolveCityParameters({ variant: 'gibtEsNicht' }), /Unbekannte Stadtvariante/)
  // Overrides ueberschreiben Variantenwerte
  const overridden = resolveCityParameters({ variant: 'gardenCity', seed: 777, buildingCount: 100 })
  assert.equal(overridden.seed, 777)
  assert.equal(overridden.buildingCount, 100)
  assert.equal(overridden.mapSize, CITY_VARIANTS.gardenCity.params.mapSize)
  // deriveSeed ist deterministisch und salzabhaengig
  assert.equal(deriveSeed(42, 'layout'), deriveSeed(42, 'layout'))
  assert.notEqual(deriveSeed(42, 'layout'), deriveSeed(42, 'districts'))
  assert.notEqual(deriveSeed(42, 'layout'), deriveSeed(43, 'layout'))
  assert.match(describeCityParameters(DEFAULT_CITY_PARAMETERS), /1700 m · Seed 20261218/)
})

test('Generierungsreihenfolge: zehn Schritte in fester Reihenfolge, Netz gueltig', () => {
  const city = defaultCity
  assert.equal(city.generationSteps.length, 10)
  assert.deepEqual(city.generationSteps.map(s => s.key), [...GENERATION_STEP_ORDER])
  assert.deepEqual(city.generationSteps.map(s => s.step), [1, 2, 3, 4, 5, 6, 7, 8, 9, 10])
  for (const step of city.generationSteps) {
    assert.equal(step.label, GENERATION_STEP_LABELS[step.key])
    assert.equal(step.status, 'ok')
    assert.ok(step.summary.length > 5)
    assert.ok(step.durationMs >= 0)
  }
  assert.equal(city.validation.valid, true)
  assert.equal(city.validation.errors.length, 0)
  assert.equal(city.validation.stats.errors, 0)
  assert.equal(city.network.validate().valid, true)
  assert.match(describeCity(city), /Organische Stadt/)
  assert.match(city.signature, /^city-[0-9a-f]{8}$/)
  assert.equal(city.signature, computeCitySignature(city))
  // Pipeline 2B: Struktur/Viertel -> Strassennetz -> Validierung -> Bloecke -> Gebaeude -> Freianlagen/Deko.
  const stepSummary = Object.fromEntries(city.generationSteps.map(s => [s.key, s.summary]))
  assert.match(stepSummary.structure, /Kerne|Wachstumszonen|Stadtkontur/)
  assert.match(stepSummary.districts, /Viertel/)
  assert.match(stepSummary.intersections, /Kreuzungen/)
  assert.match(stepSummary.validation, /gueltig/)
  assert.match(stepSummary.blocks, /Blöcke/)
  assert.match(stepSummary.buildings, /Gebäude platziert/)
  assert.match(stepSummary.sites, /Freiflächen/)
  assert.match(stepSummary.decorations, /Bäume/)
  // Kennzahlen stimmen mit den Datenlisten ueberein
  const s = city.stats
  assert.equal(s.blocks, city.blocks.length)
  assert.equal(s.districts, city.districts.length)
  assert.equal(s.buildings, city.buildings.length)
  assert.equal(s.plots, city.plots.length)
  assert.equal(s.openSpaces, city.openSpaces.length)
  assert.equal(s.infrastructure, city.infrastructure.length)
  assert.equal(s.roads, city.network.getAllRoads().length)
  assert.equal(s.intersections, city.network.getAllIntersections().length)
  assert.equal(s.paths, city.paths.length)
  assert.equal(s.trees + s.bushes, city.decorations.trees.length)
  assert.equal(s.benches, city.decorations.benches.length)
  assert.equal(s.buildings, s.buildingsRequested)
  assert.equal(s.averageBuildingHeightRequested, city.params.averageBuildingHeight)
})

test('Reproduzierbarkeit: gleicher Seed + gleiche Parameter ergeben dieselbe Stadt, anderer Seed eine andere', () => {
  const input = { seed: 4711, mapSize: 1400, buildingCount: 320, districtCount: 8, mainRoads: 5, sideRoads: 16 }
  const a = generateCity(input)
  const b = generateCity(input)
  assert.equal(a.signature, b.signature)
  assert.deepEqual(a.params, b.params)
  assert.deepEqual(a.layout, b.layout)
  assert.deepEqual(a.blocks, b.blocks)
  assert.deepEqual(a.districts, b.districts)
  assert.deepEqual(a.plots, b.plots)
  assert.deepEqual(a.buildings, b.buildings)
  assert.deepEqual(a.openSpaces, b.openSpaces)
  assert.deepEqual(a.infrastructure, b.infrastructure)
  assert.deepEqual(a.paths, b.paths)
  assert.deepEqual(a.decorations, b.decorations)
  assert.deepEqual(a.intersections, b.intersections)
  assert.deepEqual(a.features, b.features)
  assert.deepEqual(a.stats.blocksByShape, b.stats.blocksByShape)
  assert.deepEqual(a.network.getAllRoads().map(r => [r.id, r.start, r.end, r.width, r.laneCount]), b.network.getAllRoads().map(r => [r.id, r.start, r.end, r.width, r.laneCount]))
  assert.deepEqual(a.network.getAllIntersections().map(ix => [ix.id, ix.type, ix.x, ix.z, ix.radius]), b.network.getAllIntersections().map(ix => [ix.id, ix.type, ix.x, ix.z, ix.radius]))

  const c = generateCity({ ...input, seed: 4712 })
  assert.notEqual(a.signature, c.signature)
  assert.notDeepEqual(a.blocks.map(x => x.polygon), c.blocks.map(x => x.polygon))
  assert.notDeepEqual(a.buildings.map(x => x.center), c.buildings.map(x => x.center))
  assert.notDeepEqual(a.network.getAllRoads().map(r => r.start), c.network.getAllRoads().map(r => r.start))
  assert.notDeepEqual(a.districts.map(d => d.name), c.districts.map(d => d.name))
  assert.equal(c.validation.valid, true)
  // Parameteraenderung bei gleichem Seed aendert die Stadt ebenfalls
  const d = generateCity({ ...input, buildingCount: 200 })
  assert.notEqual(a.signature, d.signature)
  assert.equal(d.buildings.length, 200)
  assert.deepEqual(d.blocks.map(x => x.polygon), a.blocks.map(x => x.polygon), 'Blockstruktur bleibt bei reiner Gebaeudezahl-Aenderung gleich')
})

test('Mindestens zwei Stadtvarianten nutzen denselben Generator und unterscheiden sich klar', () => {
  assert.ok(CITY_VARIANT_LIST.length >= 2)
  const cities = [defaultCity, ...CITY_VARIANT_LIST.map(v => generateCity({ variant: v.key }))]
  const signatures = new Set(cities.map(c => c.signature))
  assert.equal(signatures.size, cities.length, 'alle Varianten muessen unterschiedliche Strukturen erzeugen')
  for (const variant of CITY_VARIANT_LIST) {
    const city = cities.find(c => c.variant === variant.key)
    assert.ok(city, 'Variante fehlt: ' + variant.key)
    assert.equal(city.name, variant.label)
    assert.equal(city.id, 'organic-city-' + variant.key)
    assert.deepEqual(city.params, normalizeCityParameters(variant.params))
    assert.equal(city.validation.valid, true)
    assert.equal(city.generationSteps.length, 10)
    assert.ok(city.generationSteps.every(s => s.status === 'ok'))
    assert.equal(city.buildings.length, city.params.buildingCount)
    assert.equal(city.districts.length, city.params.districtCount)
    const districtTypes = new Set(city.districts.map(d => d.type))
    assert.ok(districtTypes.size >= 2, variant.key + ': zu wenige Vierteltypen')
    assert.ok(districtTypes.has('downtown') && districtTypes.has('residential'), variant.key + ': Kern- und Wohnviertel erwartet')
    assert.ok(city.stats.openSpaceShare >= city.params.openSpaceShare - 0.005, variant.key + ': Freiflaechenanteil zu klein')
    assert.ok(city.stats.infrastructureShare >= city.params.infrastructureShare - 0.002, variant.key + ': Infrastrukturanteil zu klein')
    assert.ok(city.stats.averageBuildingHeightActual >= city.params.averageBuildingHeight * 0.97 &&
      city.stats.averageBuildingHeightActual <= city.params.averageBuildingHeight * 1.03, variant.key + ': Durchschnittshoehe passt nicht')
    assert.ok(city.buildings.some(b => b.districtType === 'industrial'), variant.key + ': Industriegebiet ohne Gebaeude')
    assert.ok(city.buildings.some(b => b.districtType === 'downtown'), variant.key + ': Innenstadt ohne Gebaeude')
    assert.ok(city.buildings.some(b => b.districtType === 'residential'), variant.key + ': Wohngebiet ohne Gebaeude')
    assert.ok(city.buildings.some(b => b.districtType === 'commercial'), variant.key + ': Geschaeftsviertel ohne Gebaeude')
  }
  const allDistrictTypes = new Set(cities.flatMap(c => c.districts.map(d => d.type)))
  for (const type of ['downtown', 'residential', 'commercial', 'industrial', 'park']) {
    assert.ok(allDistrictTypes.has(type), 'Vierteltyp fehlt in der Sammlung: ' + type)
  }
  const metropolis = cities.find(c => c.variant === 'metropolis')
  const garden = cities.find(c => c.variant === 'gardenCity')
  assert.ok(metropolis.stats.blocks > garden.stats.blocks)
  assert.ok(metropolis.stats.buildings > garden.stats.buildings)
  assert.ok(garden.stats.openSpaceShare > metropolis.stats.openSpaceShare)
  assert.ok(metropolis.stats.averageBuildingHeightActual > garden.stats.averageBuildingHeightActual)
  // Keine hartcodierten Staedte: dieselbe Variante mit anderem Seed ergibt andere Stadt
  const metropolis2 = generateCity({ variant: 'metropolis', seed: 123456 })
  assert.notEqual(metropolis2.signature, metropolis.signature)
  assert.equal(metropolis2.variant, 'metropolis')
  assert.equal(metropolis2.validation.valid, true)
})

test('Parameter steuern die Stadt: Gebaeudezahl, Hoehe, Freiflaechen- und Infrastrukturanteil', () => {
  const base = {
    seed: 99, mapSize: 1300, mainRoads: 5, sideRoads: 14, districtCount: 7,
    roadDensity: 0.55, buildingCount: 150, averageBuildingHeight: 10,
    openSpaceShare: 0.08, infrastructureShare: 0.05,
  }
  const a = generateCity(base)
  const b = generateCity({ ...base, buildingCount: 350, averageBuildingHeight: 30, openSpaceShare: 0.28, infrastructureShare: 0.16 })
  assert.equal(a.buildings.length, 150)
  assert.equal(b.buildings.length, 350)
  assert.ok(Math.abs(a.stats.averageBuildingHeightActual - 10) < 0.3)
  assert.ok(Math.abs(b.stats.averageBuildingHeightActual - 30) < 0.9)
  assert.ok(b.stats.openSpaceShare > a.stats.openSpaceShare + 0.1)
  assert.ok(b.stats.infrastructureShare > a.stats.infrastructureShare + 0.05)
  assert.deepEqual(a.blocks.map(x => x.polygon), b.blocks.map(x => x.polygon), 'Grundstruktur haengt nur von Seed/Karte/Dichte ab')
  assert.equal(a.validation.valid, true)
  assert.equal(b.validation.valid, true)
  // Deutlich groessere Karte erzeugt mehr Bloecke
  const big = generateCity({ ...base, mapSize: 2100, buildingCount: 400 })
  assert.ok(big.stats.blocks > a.stats.blocks * 1.2)
  assert.equal(big.validation.valid, true)
})

test('Kernmodule bleiben frei von Three.js, DOM, Spielmodulen und 38-m-Raster', async () => {
  const files = fs.readdirSync(cityRoot).filter(f => f.endsWith('.js'))
  assert.ok(files.length >= 8, 'Stadtmodule fehlen')
  for (const file of files) {
    if (file === 'city-viewer.js') continue
    const raw = fs.readFileSync(path.join(cityRoot, file), 'utf8')
    const code = raw.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, '')
    assert.ok(!/from\s+['"][^'"]*three[^'"]*['"]/.test(code), file + ' darf kein Three.js importieren')
    assert.ok(!/from\s+['"][^'"]*\/game\//.test(code), file + ' darf kein Spielmodul importieren')
    assert.ok(!/\b(document|window|HTMLElement|localStorage|requestAnimationFrame)\b/.test(code), file + ' darf kein DOM nutzen')
    assert.ok(!/\b(grid|Grid|GRID|cellSize|GRID_SIZE|CELL_SIZE|gridSpacing)\b/.test(code), file + ' enthaelt Rasterbegriffe')
    assert.ok(!/\b38\b/.test(code), file + ' enthaelt die Zahl 38 (Legacy-Raster)')
    const imports = [...code.matchAll(/from\s+['"]([^'"]+)['"]/g)].map(m => m[1])
    for (const spec of imports) {
      assert.ok(spec.startsWith('./') || spec.startsWith('../map/') || spec === '../core/rng.js',
        file + ': unerlaubter Import ' + spec)
    }
  }
  // Nur der optionale Betrachter nutzt Three.js (Vendor-Datei) und kein Spielmodul.
  const viewer = fs.readFileSync(path.join(cityRoot, 'city-viewer.js'), 'utf8')
  assert.ok(viewer.includes("../../vendor/three.module.js"))
  assert.ok(!/from\s+['"][^'"]*\/game\//.test(viewer))
  assert.ok(!viewer.includes('src/main.js'))
  const mod = await import(pathToFileURL(path.join(cityRoot, 'city-viewer.js')).href)
  assert.equal(typeof mod.startCityViewer, 'function')
})

test('Stadtseite ist eigenstaendig, nutzt nur den neuen Generator und laesst das Legacy-Spiel unberuehrt', () => {
  const html = fs.readFileSync(path.join(gameRoot, 'organic-city.html'), 'utf8')
  assert.ok(html.includes('<canvas id="view"'))
  assert.ok(html.includes('<aside id="panel"'))
  assert.ok(html.includes('<script type="module" src="src/city/city-viewer.js"></script>'))
  assert.equal((html.match(/<script\b/g) || []).length, 1, 'kein Inline-Skript in der Stadtseite')
  assert.ok(!html.includes('src/main.js'))
  assert.ok(!html.includes('RuhrCity.html'))
  // Legacy-Grid bleibt vorhanden und unveraendert eingebunden
  const legacy = fs.readFileSync(path.join(gameRoot, 'RuhrCity.html'), 'utf8')
  assert.ok(legacy.includes('<script type="module" src="src/main.js"></script>'))
  assert.ok(fs.existsSync(path.join(gameRoot, 'src', 'main.js')))
  assert.ok(fs.existsSync(path.join(gameRoot, 'src', 'game')))
  // Keine der neuen Stadtdateien liegt im Legacy-Spielordner
  const cityFiles = fs.readdirSync(cityRoot)
  assert.ok(cityFiles.includes('city-generator.js'))
  assert.ok(cityFiles.includes('city-viewer.js'))
})
