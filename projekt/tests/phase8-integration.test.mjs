// Phase 8: zentrale, reproduzierbare Integrations- und Abnahmetests.
// Feste Seeds, keine Zufallsquellen. Die Browser-Pruefungen (Legacy-Spielstart,
// Startmenue, Viewer-Map-Wechsel) laufen ueber tests/phase8-browser-smoke.mjs
// und werden von tests/phase8-run.mjs in den Gesamtbericht aufgenommen.
import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import crypto from 'node:crypto'
import { fileURLToPath } from 'node:url'
import { generateCity, computeCitySignature } from '../RuhrCity/src/city/city-generator.js'
import { CITY_VARIANTS, DEFAULT_CITY_PARAMETERS, normalizeCityParameters } from '../RuhrCity/src/city/city-parameters.js'
import { validateNetwork } from '../RuhrCity/src/map/network-validator.js'
import { layerElevation } from '../RuhrCity/src/map/network-types.js'
import { buildTestMap } from '../RuhrCity/src/map/test-map.js'
import { TrafficSimulation } from '../RuhrCity/src/traffic/traffic-sim.js'
import { analyzeTrafficDeadlocks } from '../RuhrCity/src/traffic/deadlock-analysis.js'
import { layerSceneLighting } from '../RuhrCity/src/traffic/traffic-camera.js'
import { TRAFFIC_STATES } from '../RuhrCity/src/traffic/traffic-types.js'
import {
  MAP_KINDS,
  LEGACY_MAP,
  ORGANIC_VARIANT_LIST,
  resolveMapSelection,
  updateMapSelection,
  isOrganicPresetParams,
  resolveOrganicFormSelection,
  parseMapSelection,
  applyMapSelectionToParams,
  applyMapSelectionToUrl,
  selectionToSearch,
  buildMapLaunchUrl,
  buildMenuReturnUrl,
  getMapPreview,
  clearMapPreviewCache,
  getMapPreviewCacheSize,
  buildLegacyPreview,
  buildOrganicPreviewFromCity,
  createMapSession,
  describeMapSelection,
} from '../RuhrCity/src/maps/map-manager.js'
import { runSimulation, eventsOfType } from './helpers/traffic-fixtures.mjs'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const gameRoot = path.join(root, 'RuhrCity')
const md5 = file => crypto.createHash('md5').update(fs.readFileSync(file)).digest('hex')

// Feste, reproduzierbare Stadten fuer alle Tests dieser Suite.
const METRO_SEED = 71023
const GARDEN_SEED = 42017
const metroCity = generateCity({ variant: 'metropolis', seed: METRO_SEED })
const gardenCity = generateCity({ variant: 'gardenCity', seed: GARDEN_SEED })

const layerSpots = (garage, layer) => garage.spots.filter(s => s.layer === layer)

function runTrip(networkOrCity, startLaneId, destination, options = {}) {
  const isCity = !!networkOrCity.network
  const sim = new TrafficSimulation(networkOrCity, {
    initialVehicles: 0,
    signals: false,
    seed: options.seed ?? 99,
    parkingDuration: options.parkingDuration ?? 1.5,
    ...(isCity ? { city: networkOrCity } : {}),
  })
  const agent = sim.spawnVehicle({
    laneId: startLaneId,
    s: options.s ?? 2,
    speed: options.speed ?? 4,
    destination,
  })
  assert.ok(agent, 'Fahrzeug konnte nicht gestartet werden: ' + startLaneId)
  const destId = agent.destination.id
  const targetSpotId = agent.destination.parkingSpotId || null
  const plannedRoute = [...agent.route.laneIds]
  let prevY = agent.position.y
  let prevLayer = agent.layer ?? 0
  let maxDy = 0
  let layerChanges = 0
  const layersVisited = [prevLayer]
  let parked = false
  let parkLayer = null
  let parkY = null
  let parkedSpotId = null
  let arrived = false
  let destinationReached = false
  let finalLane = null
  let finalY = null
  let finalLayer = prevLayer
  const events = []
  const maxSteps = options.maxSteps ?? 4000
  for (let i = 0; i < maxSteps; i++) {
    const seqBefore = sim.eventSeq
    sim.step()
    for (const e of sim.events) if (e.seq > seqBefore && e.vehicleId === agent.id) events.push(e)
    const ag = sim.agents.find(a => a.id === agent.id)
    if (ag && ag.destination?.id === destId) {
      if (Number.isFinite(ag.position.y)) {
        maxDy = Math.max(maxDy, Math.abs(ag.position.y - prevY))
        prevY = ag.position.y
        finalY = ag.position.y
      }
      finalLane = ag.laneId
      finalLayer = ag.layer ?? 0
      if (finalLayer !== prevLayer) {
        prevLayer = finalLayer
        layersVisited.push(prevLayer)
        layerChanges++
      }
      if (ag.state === TRAFFIC_STATES.PARKING && !parked) {
        parked = true
        parkY = ag.position.y
        parkLayer = ag.layer
        parkedSpotId = ag.destination.parkingSpotId || null
      }
    }
    for (const e of sim.events) {
      if (e.seq <= seqBefore || e.vehicleId !== agent.id) continue
      if (e.type === 'destinationReached') destinationReached = true
    }
    if (targetSpotId) {
      if (parked) { arrived = true; break }
    } else if (destinationReached) {
      arrived = true
      break
    }
  }
  return {
    sim, agent, destId, targetSpotId, plannedRoute, events, maxDy, layersVisited, layerChanges,
    parked, parkY, parkLayer, parkedSpotId, arrived, destinationReached, finalLane, finalY, finalLayer,
    timeUsed: sim.time,
  }
}

function routeIsValid(sim, route) {
  if (!route || !Array.isArray(route.laneIds) || route.laneIds.length < 2) return false
  return route.laneIds.every(id => !!sim.graph.getLane(id))
}

// ---------------------------------------------------------------------------
// Map-Manager, Map-Auswahl, URL-Serialisierung, Vorschau, Reset
// ---------------------------------------------------------------------------
test('Phase 8 · Map-Manager: Varianten, URL-Roundtrip, Vorschau und Reset-Reihenfolge', () => {
  const legacy = resolveMapSelection({ kind: 'legacy' })
  assert.equal(legacy.kind, MAP_KINDS.LEGACY)
  assert.equal(legacy.name, LEGACY_MAP.name)
  assert.equal(legacy.mapSize, 302)
  assert.equal(buildMapLaunchUrl(legacy), 'RuhrCity.html?map=legacy')

  const organic = resolveMapSelection({ kind: 'organic', variant: 'metropolis', seed: 1234 })
  assert.equal(organic.kind, 'organic')
  assert.equal(organic.variant, 'metropolis')
  assert.equal(organic.seed, 1234)
  assert.equal(organic.params.mapSize, CITY_VARIANTS.metropolis.params.mapSize)
  assert.ok(ORGANIC_VARIANT_LIST.length >= 4, 'Standard + mindestens 3 Varianten')
  for (const key of ['metropolis', 'gardenCity', 'industryHub', 'standard']) {
    const sel = resolveMapSelection({ kind: 'organic', variant: key })
    assert.ok(sel.name && sel.params && sel.mapSize > 0, 'Variante ' + key)
    const params = sel.params
    assert.ok(params.mapSize >= 700 && params.mapSize <= 4000)
  }
  // Normalisierung klemmt ungueltige Eingaben deterministisch.
  const clamped = resolveMapSelection({ kind: 'organic', variant: 'metropolis', params: { mapSize: 10, roadDensity: 9, districtCount: 999, seed: -5 } })
  assert.equal(clamped.params.mapSize, 700)
  assert.equal(clamped.params.roadDensity, 1)
  assert.equal(clamped.params.districtCount, 16)
  assert.equal(clamped.params.seed, 4294967291)
  // Variantenwechsel und Seed-Override
  const updated = updateMapSelection(organic, { seed: 777 })
  assert.equal(updated.variant, 'metropolis')
  assert.equal(updated.seed, 777)
  assert.equal(updated.params.seed, 777)
  const custom = updateMapSelection(organic, { buildingCount: 333 })
  assert.equal(custom.variant, 'custom', 'abweichende Generierungsparameter werden als Benutzerdefiniert erkannt')
  assert.equal(custom.params.buildingCount, 333)
  assert.ok(custom.name.includes('Benutzerdefiniert'))
  const fromForm = resolveOrganicFormSelection({ variant: 'metropolis', params: { seed: 71023, mapSize: 1900, buildingCount: 333 } })
  assert.equal(fromForm.variant, 'custom', 'Startmenue und Viewer klassifizieren dieselben Eingaben gleich')
  const seedOnly = resolveOrganicFormSelection({ variant: 'metropolis', params: { seed: 4242 } })
  assert.equal(seedOnly.variant, 'metropolis', 'reine Seed-Aenderung behaelt das Preset')
  assert.equal(isOrganicPresetParams('metropolis', organic.params), true)
  assert.equal(isOrganicPresetParams('metropolis', { buildingCount: 333 }), false)

  // URL-Roundtrip: Standard-Parameter kurz, abweichende Parameter vollstaendig.
  const query = selectionToSearch(organic)
  assert.match(query, /map=organic/)
  assert.match(query, /variant=metropolis/)
  assert.match(query, /seed=1234/)
  const parsed = parseMapSelection(query, { defaultKind: 'legacy' })
  assert.deepEqual(parsed, organic)
  const customSel = resolveMapSelection({ kind: 'organic', variant: 'gardenCity', seed: 4321, params: { mapSize: 1650, roadDensity: 0.5, buildingCount: 400 } })
  const customQuery = selectionToSearch(customSel)
  assert.match(customQuery, /variant=gardenCity/)
  assert.match(customQuery, /mapSize=1650/)
  assert.match(customQuery, /buildingCount=400/)
  assert.deepEqual(parseMapSelection(customQuery), customSel)
  // Alte Viewer-URL ohne map-Parameter bleibt organisch mit Default-Stadt und uebernommenem Seed.
  const legacyViewerUrl = parseMapSelection('?seed=101&vehicles=10&paused=1', { defaultKind: 'organic' })
  assert.equal(legacyViewerUrl.kind, 'organic')
  assert.equal(legacyViewerUrl.variant, 'standard')
  assert.equal(legacyViewerUrl.seed, 101)
  assert.equal(legacyViewerUrl.params.mapSize, DEFAULT_CITY_PARAMETERS.mapSize)
  // Unbekannte Variante faellt kontrolliert auf benutzerdefiniert zurueck.
  const unknown = parseMapSelection('?map=organic&variant=gibtsNicht&seed=5')
  assert.equal(unknown.kind, 'organic')
  assert.equal(unknown.variant, 'custom')
  // URL-Sync erhaelt fremde Parameter und entfernt alte Map-Parameter.
  const url = applyMapSelectionToUrl('http://localhost/RuhrCity/traffic-sim.html?vehicles=50&paused=1&role=alt', organic)
  assert.equal(url.searchParams.get('vehicles'), '50')
  assert.equal(url.searchParams.get('paused'), '1')
  assert.equal(url.searchParams.get('map'), 'organic')
  assert.equal(url.searchParams.get('variant'), 'metropolis')
  assert.equal(url.searchParams.get('seed'), '1234')
  const url2 = applyMapSelectionToParams(url.searchParams, legacy)
  assert.equal(url2.get('map'), 'legacy')
  assert.equal(url2.get('variant'), null)
  assert.equal(url2.get('vehicles'), '50')
  assert.equal(buildMenuReturnUrl('http://localhost/RuhrCity/traffic-sim.html?x=1'), 'http://localhost/RuhrCity/menu'.replace('/menu', '/RuhrCity.html?mapMenu=1'))
  assert.ok(describeMapSelection(organic).includes('Ruhr-Metropole'))

  // Vorschau: Legacy statisch, organisch deterministisch aus dem Stadtgenerator.
  const legPrev = buildLegacyPreview()
  assert.equal(legPrev.kind, 'legacy')
  assert.ok(legPrev.roads.length >= 16)
  assert.equal(legPrev.roads.length, 20)
  clearMapPreviewCache()
  const p1 = getMapPreview(organic)
  const p2 = getMapPreview(organic)
  assert.equal(p1, p2, 'Vorschau wird gecacht')
  assert.equal(getMapPreviewCacheSize(), 1)
  assert.equal(p1.kind, 'organic')
  assert.equal(p1.seed, 1234)
  assert.ok(p1.roads.length > 100)
  assert.equal(p1.garages.length, 2)
  assert.ok(p1.roads.every(r => r.x1 >= 0 && r.x1 <= 1 && r.z1 >= 0 && r.z1 <= 1 && r.x2 >= 0 && r.x2 <= 1 && r.z2 >= 0 && r.z2 <= 1))
  clearMapPreviewCache()
  const p3 = getMapPreview(organic)
  assert.deepEqual(p3.roads, p1.roads)
  assert.deepEqual(p3.stats, p1.stats)
  assert.equal(p3.signature, p1.signature)
  // Vorschau aus bereits geladener Stadt stimmt mit frischer Generierung ueberein.
  const fromCity = buildOrganicPreviewFromCity(metroCity, resolveMapSelection({ kind: 'organic', variant: 'metropolis', seed: METRO_SEED }))
  assert.equal(fromCity.signature, computeCitySignature(metroCity))
  assert.equal(fromCity.stats.roads, metroCity.stats.roads)
  assert.equal(fromCity.garages.length, 2)
  // Andere Parameter liefern eine andere Vorschau.
  const other = getMapPreview(resolveMapSelection({ kind: 'organic', variant: 'gardenCity', seed: 999 }))
  assert.notEqual(other.signature, p3.signature)
  assert.notEqual(other.key, p3.key)
  clearMapPreviewCache()

  // Map-Session: Reset-Hooks laufen in fester Reihenfolge und leeren alte Daten.
  const state = {
    vehicles: ['alt-1', 'alt-2'],
    graphLanes: new Map([['alt-lane', {}]]),
    signalHeads: new Map([['alt-head', 'green']]),
    debugFocus: { kind: 'lane', id: 'alt-lane' },
    cameraLayer: 1,
  }
  const session = createMapSession()
  const order = []
  const register = (name, fn) => session.registerReset(name, fn)
  register('vehicles', () => { order.push('vehicles'); state.vehicles.length = 0 })
  register('graph', () => { order.push('graph'); state.graphLanes.clear() })
  register('signals', () => { order.push('signals'); state.signalHeads.clear() })
  register('debug', () => { order.push('debug'); state.debugFocus = null })
  register('camera', () => { order.push('camera'); state.cameraLayer = 0 })
  let seenDuringLoad = null
  const first = session.switchTo(legacy, sel => {
    assert.equal(sel.kind, 'legacy')
    seenDuringLoad = { vehicles: [...state.vehicles], lanes: state.graphLanes.size, signals: state.signalHeads.size, focus: state.debugFocus }
    state.vehicles.push('legacy-car')
    return 'legacy-loaded'
  }, { initial: true })
  assert.equal(first.generation, 1)
  assert.equal(first.switchCount, 0)
  assert.equal(first.loaded, 'legacy-loaded')
  assert.deepEqual(seenDuringLoad.vehicles, ['alt-1', 'alt-2'], 'initialer Load ruft keine Reset-Hooks')
  assert.equal(seenDuringLoad.lanes, 1)
  assert.equal(seenDuringLoad.signals, 1)
  assert.ok(seenDuringLoad.focus)
  assert.equal(first.resets.length, 0)
  state.vehicles.push('legacy-car')
  const second = session.switchTo(organic, sel => {
    assert.equal(sel.kind, 'organic')
    seenDuringLoad = { vehicles: [...state.vehicles], lanes: state.graphLanes.size, signals: state.signalHeads.size, focus: state.debugFocus, layer: state.cameraLayer }
    state.vehicles.push('organic-car')
    return 'organic-loaded'
  })
  assert.deepEqual(order, ['vehicles', 'graph', 'signals', 'debug', 'camera'])
  assert.deepEqual(seenDuringLoad, { vehicles: [], lanes: 0, signals: 0, focus: null, layer: 0 })
  assert.equal(second.generation, 2)
  assert.equal(second.switchCount, 1)
  assert.equal(session.getGeneration(), 2)
  assert.equal(session.getSwitchCount(), 1)
  assert.equal(session.getLastResetLog().length, 5)
  assert.throws(() => register('vehicles', () => {}), /bereits registriert/)
  // Fehler in einem Reset-Hook bricht den Wechsel ab, bevor der Loader laeuft.
  const failing = createMapSession(legacy)
  failing.registerReset('kaputt', () => { throw new Error('Reset absichtlich fehlgeschlagen') })
  let loadedAfterError = false
  assert.throws(() => failing.switchTo(organic, () => { loadedAfterError = true }), /Reset fehlgeschlagen/)
  assert.equal(loadedAfterError, false)
  assert.equal(failing.getGeneration(), 1)
  assert.equal(JSON.stringify(failing.getLastResetLog()), '[]')
})

test('Phase 8 · Integration: Startmenue, Viewer-Schnittstellen, Legacy-Schutz und Purity', () => {
  const html = fs.readFileSync(path.join(gameRoot, 'RuhrCity.html'), 'utf8')
  assert.ok(html.includes('id="mapSelect"'))
  assert.ok(html.includes('data-map="legacy"'))
  assert.ok(html.includes('data-map="organic"'))
  assert.ok(html.includes('id="mapPreview"'))
  assert.ok(html.includes('id="mapVariant"'))
  assert.ok(html.includes('id="mapSeed"'))
  assert.ok(html.includes('id="mapSize"'))
  for (const key of ['roadDensity', 'districtCount', 'buildingCount', 'averageBuildingHeight', 'mainRoads', 'sideRoads', 'openSpaceShare', 'infrastructureShare']) {
    assert.ok(html.includes('id="map_' + key + '"'), 'Parameterfeld ' + key)
  }
  assert.ok(html.includes('id="pmMap"'))
  assert.ok(html.includes('<script type="module" src="src/main.js"></script>'))
  assert.equal((html.match(/<script\b/g) || []).length, 5, '4 Asset-Skripte + ein Modulscript, kein Inline-Skript')

  const main = fs.readFileSync(path.join(gameRoot, 'src', 'main.js'), 'utf8')
  const installs = [...main.matchAll(/import \{ install as install(\w+) \} from '\.\/game\/([\w-]+)\.js'/g)]
  assert.equal(installs.length, 32, 'Legacy-Spielmodule bleiben unveraendert 32')
  const gameFiles = fs.readdirSync(path.join(gameRoot, 'src', 'game')).filter(f => f.endsWith('.js') && !['boot.js', 'context.js'].includes(f))
  assert.equal(gameFiles.length, 32)
  assert.ok(!gameFiles.some(f => ['map-manager.js', 'map-preview.js', 'map-menu-ui.js'].includes(f)))

  const session = fs.readFileSync(path.join(gameRoot, 'src', 'game', 'session.js'), 'utf8')
  assert.ok(session.includes("ctx.mapMenu.getSelection().kind==='organic'"))
  assert.ok(session.includes('ctx.mapMenu.launch()'))
  assert.ok(session.includes("$('pmMap').onclick"))
  const lifecycle = fs.readFileSync(path.join(gameRoot, 'src', 'game', 'lifecycle.js'), 'utf8')
  assert.ok(lifecycle.includes("import { installMapMenu } from '../maps/map-menu-ui.js'"))
  assert.ok(lifecycle.includes('const mapMenu=installMapMenu(ctx)'))
  assert.ok(lifecycle.includes('mapMenu.markReady()'))
  const menuUi = fs.readFileSync(path.join(gameRoot, 'src', 'maps', 'map-menu-ui.js'), 'utf8')
  assert.ok(menuUi.includes('getMapPreview(selection)'))
  assert.ok(menuUi.includes('drawMapPreview(canvas'))
  assert.ok(menuUi.includes('buildMapLaunchUrl(selection'))
  assert.ok(menuUi.includes('applyMapSelectionToParams'))
  assert.ok(menuUi.includes('returnToMenu'))
  assert.ok(menuUi.includes('markReady'))

  const viewer = fs.readFileSync(path.join(gameRoot, 'src', 'traffic', 'traffic-viewer.js'), 'utf8')
  for (const needle of [
    "from '../maps/map-manager.js'", 'createMapSession()', "registerReset('signals'", "registerReset('debug'",
    "registerReset('vehicles'", "registerReset('world'", "registerReset('camera'", 'loadMapSelection(',
    'getMapSelection:', 'loadMap:', 'returnToMenu:', 'applyMapSelectionToParams', '__RUHR_TRAFFIC__',
    'Karte laden', 'map-preview', 'buildMenuReturnUrl', 'disposeWorld()',
  ]) {
    assert.ok(viewer.includes(needle), 'Viewer enthaelt: ' + needle)
  }
  const simHtml = fs.readFileSync(path.join(gameRoot, 'traffic-sim.html'), 'utf8')
  assert.ok(simHtml.includes('src/traffic/traffic-viewer.js'))
  assert.equal((simHtml.match(/<script\b/g) || []).length, 1)
  assert.ok(simHtml.includes('.map-preview'))
  assert.ok(!simHtml.includes('src/main.js'))

  // Kernmodule bleiben frei von Spiel-/DOM-/Three-Abhaengigkeiten; UI-Helfer importieren kein Spiel.
  const mapsRoot = path.join(gameRoot, 'src', 'maps')
  const mapFiles = fs.readdirSync(mapsRoot).filter(f => f.endsWith('.js'))
  assert.deepEqual(mapFiles.sort(), ['map-manager.js', 'map-menu-ui.js', 'map-preview.js'])
  for (const file of mapFiles) {
    const raw = fs.readFileSync(path.join(mapsRoot, file), 'utf8')
    assert.ok(!/from\s+['"][^'"]*three[^'"]*['"]/.test(raw), file + ' darf kein Three.js importieren')
    assert.ok(!/from\s+['"][^'"]*\/game\//.test(raw), file + ' darf kein Spielmodul importieren')
  }
  const managerCode = fs.readFileSync(path.join(mapsRoot, 'map-manager.js'), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, '')
  assert.ok(!/\b(document|window|HTMLElement|localStorage|requestAnimationFrame)\b/.test(managerCode), 'Map-Manager bleibt DOM-frei')
  assert.ok(!/\b(GRID_SIZE|CELL_SIZE|gridSpacing\s*=|buildGrid|generateGrid)\b/.test(managerCode), 'Map-Manager enthaelt keine Rastergenerierung')
  assert.ok(managerCode.includes("from '../city/city-generator.js'"), 'organische Karte nutzt den City-Generator')
  assert.ok(managerCode.includes('LEGACY_MAP'), 'Legacy-Metadaten bleiben zentral')
  const legacyNet = fs.readFileSync(path.join(gameRoot, 'src', 'game', 'traffic-network.js'), 'utf8')
  const legacyAi = fs.readFileSync(path.join(gameRoot, 'src', 'game', 'traffic-ai.js'), 'utf8')
  assert.ok(!legacyNet.includes('../traffic/') && !legacyAi.includes('../traffic/'), 'Legacy nutzt weiterhin sein eigenes Verkehrsnetz')

  // Unveraenderliche Legacy-Dateien (Fahrphysik und Gesamt-Hash).
  assert.equal(md5(path.join(gameRoot, 'src', 'game', 'vehicles.js')), '4c868a694c9c077144320bc443c3883b')
  const vehiclesSrc = fs.readFileSync(path.join(gameRoot, 'src', 'game', 'vehicles.js'), 'utf8')
  const blockStart = vehiclesSrc.indexOf('// <<< CAR PHYSICS')
  const blockEnd = vehiclesSrc.indexOf('// CAR PHYSICS >>>')
  assert.ok(blockStart > 0 && blockEnd > blockStart)
  assert.equal(crypto.createHash('md5').update(vehiclesSrc.slice(blockStart, blockEnd)).digest('hex'), '88479408b85d6b123c67321edb7d76a6')
  assert.ok(fs.existsSync(path.join(gameRoot, 'src', 'game', 'tick.js')))
  assert.ok(fs.existsSync(path.join(gameRoot, 'src', 'game', 'player.js')))
  // Save/Load: kein eigenes Spielstand-System vorhanden; Einstellungen bleiben in localStorage,
  // Viewer-Zustand wird ueber URL-Parameter reproduzierbar gespeichert/geladen.
  const storage = fs.readFileSync(path.join(gameRoot, 'src', 'core', 'storage.js'), 'utf8')
  assert.ok(storage.includes('localStorage'))
})

// ---------------------------------------------------------------------------
// Test A: Legacy-Grid (Node-Anteil; vollstaendiger Spielstart im Browser-Smoke)
// ---------------------------------------------------------------------------
test('Phase 8 · Test A: Legacy-Grid bleibt als eigene Variante vollstaendig erhalten', () => {
  const legacy = resolveMapSelection({ kind: 'legacy' })
  assert.equal(legacy.mapId, 'legacy-grid')
  assert.equal(legacy.mapSize, 302)
  assert.equal(legacy.seed, null)
  assert.equal(legacy.params, null)
  const prev = buildLegacyPreview()
  assert.equal(prev.signature, 'legacy-302-38')
  assert.equal(prev.stats.roads, prev.roads.length, 'Vorschau-Statistik passt zur gezeichneten Strassenliste')
  assert.equal(prev.stats.roads, 20)
  assert.equal(prev.stats.intersections, 64)
  assert.ok(prev.notes.some(n => n.includes('38-m-Raster')))
  assert.equal(describeMapSelection(legacy).includes('302 × 302 m'), true)
  // Legacy-Module sind vorhanden und nicht durch neue Traffic-Module ersetzt.
  for (const file of ['traffic-network.js', 'traffic-ai.js', 'vehicles.js', 'navigation.js', 'tick.js', 'player.js', 'session.js', 'lifecycle.js']) {
    assert.ok(fs.existsSync(path.join(gameRoot, 'src', 'game', file)), 'Legacy-Modul ' + file)
  }
  // Der Legacy-Startpfad ist der bisherige: Main installiert 32 Module, Session startet das Spiel
  // nur bei organischer Auswahl ueber den Map-Manager; sonst bleibt der bestehende Startcode aktiv.
  const session = fs.readFileSync(path.join(gameRoot, 'src', 'game', 'session.js'), 'utf8')
  const startFn = session.slice(session.indexOf('function start(){'), session.indexOf('function fallback()'))
  assert.ok(startFn.includes("kind==='organic'"))
  assert.ok(startFn.includes('ctx.updateVitalHud()'))
  assert.ok(startFn.includes('requestAnimationFrame(ctx.frame)'))
  assert.ok(startFn.indexOf("kind==='organic'") < startFn.indexOf('ctx.updateVitalHud()'))
})

// ---------------------------------------------------------------------------
// Test B: Organische Grossstadt
// ---------------------------------------------------------------------------
test('Phase 8 · Test B: Organische Grossstadt – Strassen, Fahrzeuge, Navigation, Diagnose, Determinismus', () => {
  const fixed = generateCity({ variant: 'metropolis', seed: METRO_SEED })
  const again = generateCity({ variant: 'metropolis', seed: METRO_SEED })
  assert.equal(fixed.signature, metroCity.signature)
  assert.equal(again.signature, metroCity.signature)
  const withoutTiming = stats => { const { generationMs, ...rest } = stats; return rest }
  assert.deepEqual(withoutTiming(again.stats), withoutTiming(metroCity.stats))
  assert.equal(fixed.params.mapSize, 1900)
  assert.equal(fixed.network.getAllLanes().length, metroCity.stats.lanes)
  assert.ok(metroCity.stats.nodes > 200 && metroCity.stats.roads > 400 && metroCity.stats.lanes > 3000)
  assert.ok(metroCity.stats.intersections > 150)
  assert.ok(metroCity.stats.layerConnections >= 8)
  const metroLargeCount = metroCity.network.getAllIntersections().filter(ix => ix.type === 'largeIntersection').length
  assert.equal(metroCity.features.intersectionTypes.largeIntersection || 0, metroLargeCount)
  const metroTurnCount = metroCity.network.getAllIntersections().filter(ix => ix.type === 'turnIntersection').length
  assert.equal(metroCity.features.intersectionTypes.turnIntersection || 0, metroTurnCount)
  assert.ok(metroCity.network.getAllRoads().filter(r => r.oneWay).length > 0, 'Einbahnstrassen vorhanden')
  const validation = validateNetwork(metroCity.network)
  assert.equal(validation.valid, true, JSON.stringify(validation.errors?.slice(0, 3)))
  assert.equal(metroCity.validation.valid, true)
  assert.equal(metroCity.parkingGarages.length, 2)
  assert.equal(metroCity.parkingSpots.length, 46)
  assert.deepEqual(metroCity.parkingGarages[0].levels, [-1, 0, 1])
  assert.deepEqual(metroCity.parkingGarages[1].levels, [-1])
  // Andere Variante/Seed erzeugt eine andere Stadt.
  const variantCity = generateCity({ variant: 'gardenCity', seed: GARDEN_SEED })
  assert.notEqual(variantCity.signature, metroCity.signature)
  assert.equal(variantCity.validation.valid, true)

  const sim = new TrafficSimulation(metroCity, { seed: METRO_SEED, initialVehicles: 30 })
  assert.equal(sim.agents.length, 30)
  const signalStats = sim.signalSystem.describe()
  assert.ok(signalStats.heads > 0 && signalStats.intersections > 100)
  // WP1: Geschuetzte Linksabbiegerphasen entstehen aus tatsaechlichen
  // Linksabbiegespuren (auch an fourWay), nicht nur an largeIntersection.
  const leftPhaseControllers = sim.signalSystem.getSignalControllers().filter(ctrl => ctrl.phases.some(p => p.kind === 'left'))
  const expectedLeftPhases = leftPhaseControllers.reduce((sum, ctrl) => sum + ctrl.phases.filter(p => p.kind === 'left').length, 0)
  assert.equal(signalStats.leftPhases, expectedLeftPhases)
  if (leftPhaseControllers.length > 0) assert.ok(signalStats.leftPhases > 0, 'geschuetzte Linksabbiegerphasen vorhanden')
  else assert.equal(signalStats.leftPhases, 0)
  assert.equal(signalStats.protectedConflicts, 0)
  assert.equal(signalStats.laneStateViolations, 0)
  for (const a of sim.agents) {
    assert.ok(a.route && a.route.laneIds.length >= 2, 'Route fuer ' + a.id)
    assert.ok(routeIsValid(sim, a.route), 'Route nutzt nur existierende Spuren: ' + a.id)
    assert.equal(a.destination && !!sim.graph.getLane(a.destination.laneId), true, 'Ziel erreichbar: ' + a.id)
    assert.ok(a.route.laneIds.every(id => {
      const l = sim.graph.getLane(id)
      return l && sim.graph.laneById.has(id)
    }))
  }
  // Alle Parkhaus-/Tiefgaragenplaetze sind von der jeweiligen Zufahrt erreichbar und wieder angebunden.
  for (const garage of metroCity.parkingGarages) {
    const entry = garage.connector.anchorForwardLaneIds[0] || garage.entranceLaneIds[0]
    const exit = garage.connector.anchorReverseLaneIds[0] || garage.exitLaneIds[0]
    assert.ok(sim.graph.getLane(entry), garage.id + ': Zufahrtsspur vorhanden')
    assert.ok(sim.graph.getLane(exit), garage.id + ': Ausfahrtsspur vorhanden')
    for (const spot of garage.spots) {
      assert.ok(sim.graph.getLane(spot.laneId), garage.id + ': Parkplatzspur ' + spot.id)
      const inRoute = sim.router.findRoute(entry, spot.laneId)
      assert.ok(routeIsValid(sim, inRoute), garage.id + ': Route zur Zufahrt ' + spot.id + ' fehlt')
      assert.ok(inRoute.laneIds.includes(spot.laneId), garage.id + ': Route endet am Platz ' + spot.id)
      assert.ok(inRoute.laneIds.some(id => sim.graph.getLane(id).layer === spot.layer), garage.id + ': Ebene ' + spot.layer + ' erreichbar')
      const outRoute = sim.router.findRoute(spot.laneId, exit)
      assert.ok(routeIsValid(sim, outRoute), garage.id + ': Ausfahrt von ' + spot.id + ' fehlt')
      assert.ok(outRoute.laneIds.includes(exit))
    }
  }
  const navRoutes = []
  const lanes = [...sim.graph.laneById.keys()].filter(id => !sim.graph.getLane(id).isInternal)
  for (let i = 0; i < 12; i++) {
    const from = lanes[(i * 211) % lanes.length]
    const to = lanes[(i * 307 + 53) % lanes.length]
    if (from === to) continue
    const r = sim.router.findRoute(from, to)
    if (r) {
      assert.ok(routeIsValid(sim, r))
      navRoutes.push(r)
    }
  }
  assert.ok(navRoutes.length >= 8, 'Navigationsrouten zwischen Strassen gefunden')

  // Feste Simulation: gleiche Eingaben => gleiche Ergebnisse (Reproduzierbarkeit).
  const runOnce = () => {
    const s = new TrafficSimulation(metroCity, { seed: 20261219, initialVehicles: 24 })
    const seen = new Set()
    const { steps } = runSimulation(s, 8, st => {
      for (const a of st.agents) seen.add(a.state)
    })
    return {
      steps,
      time: s.time,
      summary: s.getSummary(),
      stats: {
        tripsCompleted: s.stats.tripsCompleted,
        laneChangesStarted: s.stats.laneChangesStarted,
        laneChangesCompleted: s.stats.laneChangesCompleted,
        reroutes: s.stats.reroutes,
        blockedEvents: s.stats.blockedEvents,
        collisionWarnings: s.stats.collisionWarnings,
        safetyClamps: s.stats.safetyClamps,
        layerTransitions: s.stats.layerTransitions,
        parkingStops: s.stats.parkingStops,
        intersectionEntries: s.stats.intersectionEntries,
      },
      agents: s.agents.map(a => ({ id: a.id, laneId: a.laneId, s: Math.round(a.s * 1000), speed: Math.round(a.speed * 1000), state: a.state })),
      states: [...seen].sort(),
      routeCount: s.agents.length,
    }
  }
  const r1 = runOnce()
  const r2 = runOnce()
  assert.deepEqual(r2, r1, 'Simulation ist bei festem Seed reproduzierbar')
  assert.equal(r1.summary.vehicles, 24)
  assert.ok(r1.routeCount === 24)
  assert.ok(r1.stats.collisionWarnings === 0, 'keine Kollisionswarnungen: ' + r1.stats.collisionWarnings)
  assert.ok(r1.stats.safetyClamps === 0)
  const diag = sim.runDiagnostics()
  assert.equal(diag.healthy, true, JSON.stringify(diag.issues?.slice(0, 3)))
  assert.equal(diag.summary.errors, 0)
  const dl = sim.analyzeDeadlocks()
  assert.equal(dl.summary.realDeadlocks, 0, JSON.stringify(dl.realDeadlocks?.slice(0, 2)))
  // Nach 8 s muessen Fahrzeuge gefahren sein; Zustaende wie Fahren/Spurwechsel/Ampel sind beobachtbar.
  assert.ok(r1.states.includes(TRAFFIC_STATES.DRIVING))
  assert.ok(r1.stats.intersectionEntries > 0, 'Fahrzeuge fahren durch Kreuzungen: ' + r1.stats.intersectionEntries)
})

// ---------------------------------------------------------------------------
// Test C: Einbahnstrassen
// ---------------------------------------------------------------------------
test('Phase 8 · Test C: Einbahnstrassen – Fahrtrichtung und Routing', () => {
  const testMap = buildTestMap()
  const sim = new TrafficSimulation(testMap, { seed: 8, initialVehicles: 0 })
  const agent = sim.spawnVehicle({ laneId: 'R_MAIN_S:f0', s: 8, destination: { laneId: 'R_ONEWAY:f1', s: 20 }, speed: 5 })
  assert.ok(agent)
  const route = agent.route
  assert.equal(route.laneIds[route.laneIds.length - 1], 'R_ONEWAY:f1')
  const oneWayLaneIds = route.laneIds.filter(id => sim.graph.getLane(id).roadId === 'R_ONEWAY')
  assert.ok(oneWayLaneIds.length >= 1)
  assert.ok(oneWayLaneIds.every(id => sim.graph.getLane(id).travel === 'forward'))
  assert.ok(route.laneIds.every(id => !/^R_ONEWAY:r/.test(id)))
  let reachedOneWay = false
  let wrongWay = false
  const { events } = runSimulation(sim, 45, s => {
    const a = s.getVehicle(agent.id)
    if (!a) return
    if (a.laneId.startsWith('R_ONEWAY:')) {
      reachedOneWay = true
      if (!/^R_ONEWAY:f[01]$/.test(a.laneId)) wrongWay = true
    }
  })
  assert.ok(reachedOneWay, 'Fahrzeug befaehrt die Einbahn in erlaubter Richtung')
  assert.equal(wrongWay, false)
  assert.ok(eventsOfType(events, 'destinationReached', agent.id).some(e => e.destination.laneId === 'R_ONEWAY:f1'))
  assert.equal(sim.stats.collisionWarnings, 0)
  const wrong = new TrafficSimulation(testMap, { seed: 8, initialVehicles: 0 })
  assert.equal(wrong.spawnVehicle({ laneId: 'R_ONEWAY:f0', s: 8, destination: { laneId: 'R_MAIN_S:f0', s: 20 } }), null, 'kein Rueckweg entgegen der Einbahn')
  assert.equal(wrong.spawnVehicle({ laneId: 'R_MAIN_S:f0', s: 8, destination: { laneId: 'R_ONEWAY:r0', s: 10 } }), null, 'keine Rueckwaertsspur')

  // Organische Grossstadt: alle Einbahnstrassen haben ausschliesslich Vorwaertsspuren und keine Rueckwaertsspur.
  const city = metroCity
  const oneWays = city.network.getAllRoads().filter(r => r.oneWay)
  assert.ok(oneWays.length >= 10)
  const organicSim = new TrafficSimulation(city, { seed: 71023, initialVehicles: 0 })
  for (const road of oneWays) {
    assert.equal(road.reverseLaneCount ?? 0, 0, road.id + ': Einbahn ohne Rueckwaertsspur')
    for (const laneId of road.laneIds) {
      const lane = organicSim.graph.getLane(laneId)
      assert.ok(lane, road.id + ': Graphspur ' + laneId)
      assert.equal(lane.travel, 'forward', road.id + ': nur Vorwaertsrichtung')
      assert.ok(!/:r\d+$/.test(laneId), road.id + ': keine Rueckwaertsspur-ID')
    }
  }
  // Route ueber eine Einbahn der organischen Stadt: keine unerlaubte Richtung, nur existierende Spuren.
  let organicRoute = null
  let organicStart = null
  let organicGoal = null
  for (const road of oneWays) {
    const startLane = road.laneIds.find(id => organicSim.graph.getLane(id).travel === 'forward' && !organicSim.graph.getLane(id).isInternal)
    if (!startLane) continue
    for (const cand of city.network.getAllRoads().filter(r => !r.oneWay && r.layer === 0).slice(0, 12)) {
      const goalLane = cand.laneIds.find(id => organicSim.graph.getLane(id).travel === 'forward')
      if (!goalLane || goalLane === startLane) continue
      const r = organicSim.router.findRoute(startLane, goalLane)
      if (r && r.laneIds.length >= 3) { organicRoute = r; organicStart = startLane; organicGoal = goalLane; break }
    }
    if (organicRoute) break
  }
  assert.ok(organicRoute, 'Route von einer Einbahn in die organische Stadt gefunden')
  for (const id of organicRoute.laneIds) {
    const lane = organicSim.graph.getLane(id)
    assert.ok(lane, 'Route nutzt existierende Spur ' + id)
    if (city.network.getRoad(lane.roadId)?.oneWay) assert.equal(lane.travel, 'forward', 'Einbahn nur vorwaerts: ' + id)
  }
  // Fahrzeug auf der Einbahn faehrt nur vorwaerts; kein Wechsel auf Rueckwaertsspuren.
  const car = organicSim.spawnVehicle({ laneId: organicStart, s: 3, destination: { laneId: organicGoal, s: 15 }, speed: 5 })
  assert.ok(car)
  let organicWrongWay = false
  let organicOnOneWay = 0
  runSimulation(organicSim, 10, s => {
    const a = s.getVehicle(car.id)
    if (!a) return
    const lane = s.graph.getLane(a.laneId)
    if (lane && city.network.getRoad(lane.roadId)?.oneWay) {
      organicOnOneWay++
      if (lane.travel !== 'forward') organicWrongWay = true
    }
  })
  assert.ok(organicOnOneWay > 0, 'Fahrzeug befaehrt die organische Einbahn (' + organicOnOneWay + ' Schritte)')
  assert.equal(organicWrongWay, false, 'kein Geisterfahrer auf Einbahnstrassen')
  assert.equal(organicSim.stats.collisionWarnings, 0)
})

// ---------------------------------------------------------------------------
// Test D: Grosse Kreuzungen
// ---------------------------------------------------------------------------
test('Phase 8 · Test D: Grosse Kreuzungen – Abbiegespuren, Ampelphasen, Raeumung', () => {
  const testMap = buildTestMap()
  const net = testMap.network
  const ix = net.getIntersection('IX_JL')
  assert.ok(ix && ix.type === 'largeIntersection')
  assert.ok(ix.internalLaneIds.length >= 8)
  const internal = ix.internalLaneIds.map(id => net.getLane(id))
  assert.ok(internal.some(l => (l.maneuvers || []).includes('left')), 'Linksabbiegespur an grosser Kreuzung')
  assert.ok(internal.some(l => (l.maneuvers || []).includes('right')), 'Rechtsabbiegespur an grosser Kreuzung')
  assert.ok(internal.some(l => (l.maneuvers || []).includes('straight')))

  const sim = new TrafficSimulation(testMap, { seed: 77, initialVehicles: 0 })
  const ctrl = sim.signalSystem.getController('IX_JL')
  assert.ok(ctrl)
  assert.ok(ctrl.movements.length >= 8)
  const maneuvers = new Set(ctrl.movements.map(m => m.maneuver))
  assert.ok(maneuvers.has('left') && maneuvers.has('right') && maneuvers.has('straight'))
  assert.ok(ctrl.phases.length >= 2, 'mehrere Ampelphasen')
  assert.equal(ctrl.protectedConflictViolations, 0, 'keine widerspruechlichen geschuetzten Freigaben')
  assert.equal(ctrl.laneStateViolations, 0, 'Spur- und Bewegungskonsistenz')
  for (const phase of ctrl.phases) {
    for (let i = 0; i < phase.protectedMovements.length; i++) {
      for (let j = i + 1; j < phase.protectedMovements.length; j++) {
        assert.equal(ctrl.conflictsWith(phase.protectedMovements[i], phase.protectedMovements[j]), false,
          'konfliktfreie Phase: ' + phase.id)
      }
    }
  }
  // Permissive Linksabbieger muessen geschuetzten Verkehr durchlassen.
  let sawPermissiveYield = false
  for (const phase of ctrl.phases) {
    const start = ctrl.greenStart ? ctrl.greenStart[ctrl.phases.indexOf(phase)] : null
    if (!phase.permissiveMovements.length) continue
    const ev = ctrl.evaluate((start ?? 0) + 0.05)
    for (const m of phase.permissiveMovements) {
      const info = ctrl.getMovementInfo(m, (start ?? 0) + 0.05)
      if (info.state === 'green' && info.protection === 'permissive' && info.yieldTo.length > 0) sawPermissiveYield = true
    }
    if (sawPermissiveYield) break
  }
  assert.ok(sawPermissiveYield, 'ungeschuetzte Abbieger haben Vorfahrt zu beachten')
  assert.equal(sim.signalSystem.describe().protectedConflicts, 0)
  assert.equal(sim.signalSystem.describe().laneStateViolations, 0)

  // Mehrere Fahrzeuge gleichzeitig aus allen vier Zufahrten anfahren lassen.
  const approaches = ix.approaches
  assert.equal(approaches.length, 4)
  const spawned = []
  for (let ai = 0; ai < approaches.length; ai++) {
    const app = approaches[ai]
    const nextApp = approaches[(ai + 1) % approaches.length]
    for (let li = 0; li < Math.min(2, app.incomingLaneIds.length); li++) {
      const startLane = app.incomingLaneIds[li]
      const laneInfo = sim.graph.getLaneInfo(startLane)
      if (!laneInfo) continue
      let destLane = null
      let route = null
      const candidates = [...nextApp.outgoingLaneIds, ...approaches[(ai + 2) % approaches.length].outgoingLaneIds]
      for (const cand of candidates) {
        if (!sim.graph.getLane(cand)) continue
        const r = sim.router.findRoute(startLane, cand)
        if (r && r.laneIds.some(id => id.startsWith('IX_JL:'))) {
          route = r
          destLane = cand
          if (r.laneIds.some(id => sim.graph.getLane(id).maneuver === 'left')) break
        }
      }
      if (!route) continue
      const sStart = Math.max(2, laneInfo.length - 16 - li * 16)
      const agent = sim.spawnVehicle({
        laneId: startLane, s: sStart, speed: 5,
        destination: { laneId: destLane, s: Math.max(2, sim.graph.getLaneInfo(destLane).length * 0.5) },
      })
      if (agent) spawned.push(agent.id)
    }
  }
  assert.ok(spawned.length >= 6, 'mehrere Fahrzeuge an der grossen Kreuzung gestartet: ' + spawned.length)
  const enteredIds = new Set()
  const exitedIds = new Set()
  let sawTurning = false
  let maxInJunction = 0
  const phasesSeen = new Set()
  const intervalsSeen = new Set()
  const { events } = runSimulation(sim, 45, s => {
    const ev = ctrl.evaluate(s.time)
    phasesSeen.add(ev.phaseIndex)
    intervalsSeen.add(ev.interval)
    let inJ = 0
    for (const a of s.agents) {
      if (spawned.includes(a.id) && (a.laneId || '').startsWith('IX_JL:')) inJ++
      if (spawned.includes(a.id) && a.state === TRAFFIC_STATES.TURNING) sawTurning = true
    }
    maxInJunction = Math.max(maxInJunction, inJ)
  })
  for (const e of events) {
    if (e.intersectionId !== 'IX_JL') continue
    if (e.type === 'intersectionEntered') enteredIds.add(e.vehicleId)
    if (e.type === 'intersectionExited') exitedIds.add(e.vehicleId)
  }
  const entered = enteredIds.size
  const exited = exitedIds.size
  assert.ok(entered >= 5, 'mehrere Einfahrten in die grosse Kreuzung: ' + entered)
  assert.ok(exited >= 4, 'Kreuzung wird geraeumt: ' + exited + ' Ausfahrten')
  for (const id of enteredIds) assert.ok(exitedIds.has(id), 'jedes eingefahrene Fahrzeug hat die Kreuzung wieder verlassen: ' + id)
  assert.equal(exited, entered, 'keine dauerhaft steckenden Fahrzeuge: ' + entered + ' rein / ' + exited + ' raus')
  assert.ok(phasesSeen.size >= 2, 'Ampelphasen wechseln')
  assert.ok(intervalsSeen.has('green') && (intervalsSeen.has('yellow') || intervalsSeen.has('clearance')), 'Gruen/Gelb/Raeumung durchlaufen')
  assert.ok(maxInJunction >= 1)
  const stillInside = sim.agents.filter(a => spawned.includes(a.id) && (a.laneId || '').startsWith('IX_JL:'))
  assert.equal(stillInside.length, 0, 'am Ende kein gestartetes Fahrzeug mehr auf einer internen Kreuzungsspur')
  const occupiedInternal = sim.agents.filter(a => spawned.includes(a.id) && (a.laneId || '').startsWith('IX_JL:') && (a.stuckTime || 0) > 30)
  assert.equal(occupiedInternal.length, 0, 'kein Fahrzeug dauerhaft in der Kreuzung')
  const dl = sim.analyzeDeadlocks()
  assert.equal(dl.summary.realDeadlocks, 0, JSON.stringify(dl.realDeadlocks?.slice(0, 2)))
  const diag = sim.runDiagnostics()
  assert.equal(diag.summary.errors, 0, JSON.stringify(diag.issues?.slice(0, 2)))
  // Auch die organische Stadt erzeugt geschuetzte Linksabbiegerphasen ohne Konflikte.
  const organicSignals = new TrafficSimulation(metroCity, { seed: 71023, initialVehicles: 0, signals: true }).signalSystem.describe()
  assert.ok(organicSignals.leftPhases >= 1)
  assert.equal(organicSignals.protectedConflicts, 0)
  assert.equal(organicSignals.laneStateViolations, 0)
})

// ---------------------------------------------------------------------------
// Test E: Parkhaus (UG/EG/OG)
// ---------------------------------------------------------------------------
test('Phase 8 · Test E: Parkhaus – UG/OG, Ebenenwechsel, Parkplaetze, kontinuierliche Hoehe', () => {
  const city = metroCity
  const garage = city.parkingGarages.find(g => g.kind === 'parkingGarage')
  assert.ok(garage, 'Parkhaus vorhanden')
  assert.deepEqual(garage.levels, [-1, 0, 1])
  assert.equal(layerSpots(garage, -1).length, 12)
  assert.equal(layerSpots(garage, 1).length, 12)
  assert.ok(garage.ramps.some(r => r.fromLayer === -1 && r.toLayer === 0))
  assert.ok(garage.ramps.some(r => r.fromLayer === 0 && r.toLayer === 1))
  const entrance = garage.entranceLaneIds[0]
  assert.ok(entrance)

  // EG -> UG
  const spotUg = layerSpots(garage, -1)[1]
  const tripUg = runTrip(city, entrance, { parkingSpotId: spotUg.id }, { seed: 41, maxSteps: 5000 })
  assert.equal(tripUg.arrived, true, 'Fahrt ins UG kommt an')
  assert.equal(tripUg.parked, true)
  assert.equal(tripUg.parkedSpotId, spotUg.id)
  assert.equal(tripUg.parkLayer, -1)
  assert.ok(tripUg.layersVisited.includes(-1) && tripUg.layersVisited[0] === 0)
  assert.ok(tripUg.layerChanges >= 1)
  assert.ok(tripUg.plannedRoute.some(id => city.network.getLane(id)?.type === 'ramp'), 'Route nutzt eine Rampe')
  assert.ok(Math.abs(tripUg.parkY - layerElevation(-1)) < 0.6, 'Fahrzeug steht auf UG-Hoehe: ' + tripUg.parkY)
  assert.ok(tripUg.maxDy < 0.25, 'keine abrupte Hoehenaenderung: ' + tripUg.maxDy)
  assert.equal(tripUg.sim.stats.collisionWarnings, 0)
  assert.equal(tripUg.sim.stats.safetyClamps, 0)
  assert.ok(tripUg.events.some(e => e.type === 'layerTransition'))
  const liveUg = tripUg.sim.parkingManager.getSpot(spotUg.id)
  assert.equal(liveUg.status, 'occupied')
  assert.equal(liveUg.occupiedBy, tripUg.agent.id)

  // EG -> OG
  const spotOg = layerSpots(garage, 1)[1]
  const tripOg = runTrip(city, entrance, { parkingSpotId: spotOg.id }, { seed: 42, maxSteps: 5000 })
  assert.equal(tripOg.arrived, true, 'Fahrt ins OG kommt an')
  assert.equal(tripOg.parked, true)
  assert.equal(tripOg.parkedSpotId, spotOg.id)
  assert.equal(tripOg.parkLayer, 1)
  assert.ok(tripOg.layersVisited.includes(1))
  assert.ok(tripOg.layerChanges >= 1)
  assert.ok(Math.abs(tripOg.parkY - layerElevation(1)) < 0.6)
  assert.ok(tripOg.maxDy < 0.25)
  assert.equal(tripOg.sim.stats.collisionWarnings, 0)
  assert.equal(tripOg.sim.stats.safetyClamps, 0)

  // UG -> OG (zwei Ebenenwechsel ueber Rampen)
  const spotOg2 = layerSpots(garage, 1)[2]
  const startUg = layerSpots(garage, -1)[2].laneId
  const tripU2O = runTrip(city, startUg, { parkingSpotId: spotOg2.id }, { seed: 43, maxSteps: 5000 })
  assert.equal(tripU2O.arrived, true)
  assert.equal(tripU2O.parked, true)
  assert.equal(tripU2O.parkLayer, 1)
  assert.ok(tripU2O.layersVisited.includes(-1) && tripU2O.layersVisited.includes(0) && tripU2O.layersVisited.includes(1))
  assert.ok(tripU2O.layerChanges >= 2, 'UG -> EG -> OG: ' + tripU2O.layerChanges)
  assert.ok(Math.abs(tripU2O.parkY - layerElevation(1)) < 0.6)
  assert.ok(tripU2O.maxDy < 0.25)
  assert.equal(tripU2O.sim.stats.collisionWarnings, 0)
  assert.equal(tripU2O.sim.stats.safetyClamps, 0)
  // Rampen sind kontinuierlich geneigt und nicht zu steil.
  for (const ramp of garage.ramps) {
    for (const laneId of [ramp.upLaneId, ramp.downLaneId].filter(Boolean)) {
      const info = new TrafficSimulation(city, { initialVehicles: 0, signals: false }).graph.getLaneInfo(laneId)
      assert.ok(info)
      const slope = Math.abs(info.endY - info.startY) / Math.max(0.1, info.length)
      assert.ok(slope > 0 && slope < 0.3, 'Rampengefaelle plausibel: ' + slope)
    }
  }
  const pm = new TrafficSimulation(city, { initialVehicles: 0 }).parkingManager
  assert.equal(pm.getStats().total, 46)
  assert.deepEqual(pm.getStats().layers, [-1, 0, 1])
})

// ---------------------------------------------------------------------------
// Test F: Tiefgarage
// ---------------------------------------------------------------------------
test('Phase 8 · Test F: Tiefgarage – Zufahrt, Parkplatz, Ausfahrt, Straßenanbindung', () => {
  const city = metroCity
  const garage = city.parkingGarages.find(g => g.kind === 'parkingGarage')
  const underground = city.parkingGarages.find(g => g.kind === 'undergroundGarage')
  assert.ok(underground, 'Tiefgarage vorhanden')
  assert.equal(underground.kind, 'undergroundGarage')
  assert.deepEqual(underground.levels, [-1])
  assert.notEqual(underground.connector.roadId, garage.connector.roadId, 'eigene Zufahrt')
  const connectorRoad = city.network.getRoad(underground.connector.roadId)
  assert.ok(connectorRoad, 'Tiefgaragen-Zufahrtsstrasse im Netz')
  assert.equal(validateNetwork(city.network).valid, true)
  const entryStreetLane = underground.connector.anchorForwardLaneIds[0]
  const exitStreetLane = underground.connector.anchorReverseLaneIds[0]
  assert.ok(city.network.getLane(entryStreetLane), 'Zufahrt ist an das Strassennetz angebunden')
  assert.ok(city.network.getLane(exitStreetLane), 'Ausfahrt ist an das Strassennetz angebunden')
  const spots = layerSpots(underground, -1)
  assert.equal(spots.length, 10)
  const spot = spots[4]
  const probe = new TrafficSimulation(city, { initialVehicles: 0, signals: false })
  const entryRoute = probe.router.findRoute(entryStreetLane, spot.laneId)
  const exitRoute = probe.router.findRoute(spot.laneId, exitStreetLane)
  assert.ok(routeIsValid(probe, entryRoute), 'Zufahrtsroute zur Tiefgarage')
  assert.ok(entryRoute.laneIds.some(id => id.includes('pk-underground-garage-1-access-ramp-entry0')))
  assert.ok(entryRoute.laneIds.some(id => id.startsWith('pk-underground-garage-1-L-1-e')))
  assert.ok(exitRoute && routeIsValid(probe, exitRoute), 'Ausfahrtsroute aus der Tiefgarage')
  assert.ok(exitRoute.laneIds.some(id => id.includes('pk-underground-garage-1-access-ramp-exit0')))
  assert.ok(exitRoute.laneIds.includes('pk-underground-garage-1-connector:r0'))
  assert.equal(exitRoute.laneIds[exitRoute.laneIds.length - 1], exitStreetLane)

  // Zufahrt und Parken im UG
  const entryTrip = runTrip(city, entryStreetLane, { parkingSpotId: spot.id }, { seed: 51, maxSteps: 5000 })
  assert.equal(entryTrip.arrived, true, 'Fahrzeug erreicht Tiefgarage')
  assert.equal(entryTrip.parked, true)
  assert.equal(entryTrip.parkedSpotId, spot.id)
  assert.equal(entryTrip.parkLayer, -1)
  assert.ok(entryTrip.layersVisited.includes(-1))
  assert.ok(entryTrip.layerChanges >= 1)
  assert.ok(entryTrip.maxDy < 0.25, 'kontinuierliche Einfahrt: ' + entryTrip.maxDy)
  assert.ok(Math.abs(entryTrip.parkY - layerElevation(-1)) < 0.6)
  assert.equal(entryTrip.sim.stats.collisionWarnings, 0)
  assert.equal(entryTrip.sim.stats.safetyClamps, 0)
  assert.ok(entryTrip.events.some(e => e.type === 'layerTransition' && e.toLayer === -1))

  // Ausfahrt aus dem UG auf die Strasse
  const exitTrip = runTrip(city, spot.laneId, exitStreetLane, { seed: 52, maxSteps: 4000 })
  assert.equal(exitTrip.arrived, true, 'Fahrzeug verlaesst die Tiefgarage')
  assert.ok(exitTrip.plannedRoute.includes('pk-underground-garage-1-access-ramp-exit0:f0'))
  assert.ok(exitTrip.plannedRoute.includes('pk-underground-garage-1-connector:r0'))
  assert.ok(exitTrip.layersVisited.includes(-1) && exitTrip.layersVisited.includes(0))
  assert.ok(exitTrip.layerChanges >= 1)
  assert.equal(exitTrip.finalLayer, 0)
  assert.ok(exitTrip.finalY !== null && Math.abs(exitTrip.finalY) < 0.6, 'Fahrzeug ist auf Strassenniveau: ' + exitTrip.finalY)
  assert.ok(exitTrip.maxDy < 0.25)
  assert.equal(exitTrip.sim.stats.collisionWarnings, 0)
  assert.equal(exitTrip.sim.stats.safetyClamps, 0)

  // Beleuchtung, Ebenen und Zielkatalog
  const light = layerSceneLighting(-1, city.parkingGarages)
  assert.equal(light.underground, true)
  assert.ok(light.fixtures.length >= 8, 'Leuchtkoerper im Untergeschoss')
  const sim = new TrafficSimulation(city, { initialVehicles: 0 })
  const catStats = sim.catalog.getStats()
  assert.ok(catStats.parkingSpots >= city.parkingSpots.length, 'alle Parkplaetze im Zielkatalog')
  assert.ok(catStats.parkingGarages >= city.parkingGarages.length)
  assert.ok(catStats.garageTargets >= 10 && catStats.undergroundTargets >= 1)
  assert.ok(catStats.parking >= catStats.parkingSpots)
  for (const s of underground.spots) {
    assert.ok(sim.router.findRoute(entryStreetLane, s.laneId), 'Tiefgaragenplatz erreichbar: ' + s.id)
    assert.ok(sim.router.findRoute(s.laneId, exitStreetLane), 'Ausfahrt von Platz ' + s.id)
  }
})

// ---------------------------------------------------------------------------
// Test G: Stausituationen
// ---------------------------------------------------------------------------
test('Phase 8 · Test G: Stausituationen – hoher Verkehr, Rueckstau, Deadlock-Erkennung, Blockierte', () => {
  // Deadlock-Erkennung an einem synthetischen Wartezyklus (auf Basis der echten Stadtgraphdaten).
  const baseSim = new TrafficSimulation(gardenCity, { seed: GARDEN_SEED, initialVehicles: 0, signals: false })
  const sampleLane = [...baseSim.graph.laneById.keys()].find(id => !baseSim.graph.getLane(id).isInternal)
  const a = baseSim.spawnVehicle({ laneId: sampleLane, s: 4, destination: { laneId: sampleLane, s: 6 }, speed: 0 })
  const synthetic = {
    graph: baseSim.graph,
    time: 50,
    options: { blockedThreshold: 4 },
    agents: [
      { ...a, id: 'DL-A', laneId: sampleLane, speed: 0, state: TRAFFIC_STATES.BLOCKED, blockedFlag: true, blockedTime: 12, stuckTime: 12, waitingFor: ['DL-B'], blockedBy: ['DL-B'] },
      { ...a, id: 'DL-B', laneId: sampleLane, speed: 0, state: TRAFFIC_STATES.BLOCKED, blockedFlag: true, blockedTime: 12, stuckTime: 12, waitingFor: ['DL-A'], blockedBy: ['DL-A'] },
    ],
  }
  const detected = analyzeTrafficDeadlocks(synthetic)
  assert.equal(detected.summary.waitCycles, 1, 'Wartezyklus wird erkannt')
  assert.ok(detected.realDeadlocks.some(d => d.type === 'waitCycle' && d.vehicleIds.length === 2))

  // Hoher Verkehr auf der Gartenstadt mit festem Seed.
  const sim = new TrafficSimulation(gardenCity, {
    seed: 20261219,
    initialVehicles: 120,
    traffic: { blockedThreshold: 2, blockedRerouteCooldown: 1, blockedGiveUpTime: 12 },
  })
  assert.ok(sim.agents.length >= 100, 'hohe Verkehrslast aktiv: ' + sim.agents.length)
  // Rueckstau: stehendes Fuehrungsfahrzeug auf einer Hauptstrassenspur, Verfolger dahinter.
  let leaderLane = null
  let leaderInfo = null
  const laneIds = [...sim.graph.laneById.keys()].filter(id => {
    const lane = sim.graph.getLane(id)
    const road = gardenCity.network.getRoad(lane.roadId)
    return lane.layer === 0 && !lane.isInternal && lane.travel === 'forward' && lane.type !== 'ramp' && lane.type !== 'parking' && lane.type !== 'underground' &&
      road && !road.oneWay && road.type === 'main' && sim.graph.getLaneInfo(id).length > 45
  })
  for (const id of laneIds) {
    const info = sim.graph.getLaneInfo(id)
    const busy = sim.agents.some(ag => ag.laneId === id && ag.s > info.length - 70)
    if (!busy) { leaderLane = id; leaderInfo = info; break }
  }
  assert.ok(leaderLane, 'freie Hauptspur fuer Stau-Szenario gefunden')
  const destinationLane = leaderLane
  const destS = Math.max(10, leaderInfo.length - 3)
  const leader = sim.spawnVehicle({ laneId: leaderLane, s: Math.max(10, leaderInfo.length - 40), speed: 0, destination: { laneId: destinationLane, s: destS } })
  assert.ok(leader, 'stehendes Fuehrungsfahrzeug')
  let follower = null
  for (const sTry of [Math.max(4, leaderInfo.length - 65), Math.max(4, leaderInfo.length - 75), Math.max(4, leaderInfo.length - 55)]) {
    follower = sim.spawnVehicle({ laneId: leaderLane, s: sTry, speed: 0, destination: { laneId: destinationLane, s: destS } })
    if (follower) break
  }
  assert.ok(follower, 'Verfolgerfahrzeug im Rueckstau')
  leader.parkingTimer = 80
  let sawBlockedState = false
  let maxQueueBehind = 0
  let followerRemovedReason = null
  let followerRecovered = false
  const { seenStates, events } = runSimulation(sim, 26, s => {
    if (s.agents.some(ag => ag.blockedFlag) || s.getVehicle(follower.id)?.state === TRAFFIC_STATES.BLOCKED) sawBlockedState = true
    const countBehind = s.agents.filter(ag => ag.laneId === leaderLane && ag.s < leader.s && ag.id !== leader.id && !ag._recycleNow).length
    maxQueueBehind = Math.max(maxQueueBehind, countBehind)
  })
  for (const e of events) {
    if (e.vehicleId === follower.id && e.type === 'vehicleRemoved') followerRemovedReason = e.reason
    if (e.vehicleId === follower.id && (e.type === 'blockedRecovered' || e.type === 'reroute')) followerRecovered = true
  }
  const blockedEvents = events.filter(e => e.type === 'vehicleBlocked').length
  assert.ok(blockedEvents >= 1, 'Blockade wird gemeldet')
  assert.ok(sawBlockedState || seenStates.has(TRAFFIC_STATES.BLOCKED), 'Zustand Blocked wird angenommen')
  assert.ok(maxQueueBehind >= 1, 'Rueckstau hinter dem stehenden Fahrzeug beobachtet')
  assert.ok(followerRecovered || followerRemovedReason === 'blockedTimeout' || sim.getVehicle(follower.id) === null,
    'blockiertes Fahrzeug wird umgeleitet oder ersetzt (Grund: ' + followerRemovedReason + ')')
  const remainingFlagged = sim.agents.filter(ag => ag.blockedFlag && (ag.blockedTime || 0) > 30)
  assert.equal(remainingFlagged.length, 0, 'keine dauerhaft blockierten Fahrzeuge')
  const dl = sim.analyzeDeadlocks()
  assert.equal(dl.summary.realDeadlocks, 0, 'keine ungeloesten Deadlocks: ' + JSON.stringify(dl.realDeadlocks?.slice(0, 2)))
  assert.equal(dl.summary.persistentBlocks, 0)
  const diag = sim.runDiagnostics()
  assert.equal(diag.summary.errors, 0, JSON.stringify(diag.issues?.slice(0, 3)))
  assert.ok(sim.agents.length >= 100, 'Fahrzeugzahl bleibt stabil: ' + sim.agents.length)
  assert.ok(sim.stats.collisionWarnings === 0, 'keine Kollisionswarnungen im Stau: ' + sim.stats.collisionWarnings)
  assert.ok(sim.stats.safetyClamps <= 0, 'keine Sicherheitsklemmen: ' + sim.stats.safetyClamps)
})

// ---------------------------------------------------------------------------
// Test H: Langzeittest
// ---------------------------------------------------------------------------
test('Phase 8 · Test H: Langzeittest – 120 s, keine Dauerblockaden/Routenschleifen, Speicher/Performance', (t) => {
  const sim = new TrafficSimulation(gardenCity, { seed: 424242, initialVehicles: 60 })
  assert.equal(sim.agents.length, 60)
  const memBefore = process.memoryUsage().heapUsed
  const blockedSince = new Map()
  let maxBlockedContinuous = 0
  let sawBlocked = false
  let offNetwork = 0
  let sumStepMs = 0
  let maxStepMs = 0
  let steps = 0
  const seconds = 120
  const totalSteps = Math.round(seconds / sim.dt)
  for (let i = 0; i < totalSteps; i++) {
    sim.step()
    steps++
    const stepMs = sim.lastStepMs
    if (Number.isFinite(stepMs)) { sumStepMs += stepMs; if (stepMs > maxStepMs) maxStepMs = stepMs }
    for (const a of sim.agents) {
      if (!a.laneId || !sim.graph.laneById.has(a.laneId)) offNetwork++
      const isBlocked = !!a.blockedFlag
      if (isBlocked) {
        sawBlocked = true
        if (!blockedSince.has(a.id)) blockedSince.set(a.id, sim.time)
        maxBlockedContinuous = Math.max(maxBlockedContinuous, sim.time - blockedSince.get(a.id))
      } else {
        blockedSince.delete(a.id)
      }
    }
  }
  const memAfter = process.memoryUsage().heapUsed
  const heapDeltaMb = (memAfter - memBefore) / 1048576
  const avgStepMs = sumStepMs / Math.max(1, steps)
  const dl = sim.analyzeDeadlocks()
  const diag = sim.runDiagnostics({ deadlockAnalysis: dl })
  const loops = dl.summary.routeLoops || 0
  const stats = sim.getStats()
  const summary = {
    seconds, steps, vehicles: sim.agents.length, avgStepMs: +avgStepMs.toFixed(3), maxStepMs: +maxStepMs.toFixed(3),
    heapBeforeMb: +(memBefore / 1048576).toFixed(2), heapAfterMb: +(memAfter / 1048576).toFixed(2), heapDeltaMb: +heapDeltaMb.toFixed(2),
    tripsCompleted: sim.stats.tripsCompleted, layerTransitions: sim.stats.layerTransitions, parkingStops: sim.stats.parkingStops,
    blockedEvents: sim.stats.blockedEvents, reroutes: sim.stats.reroutes,
    maxBlockedContinuous: +maxBlockedContinuous.toFixed(2), routeLoops: loops, realDeadlocks: dl.summary.realDeadlocks,
    persistentBlocks: dl.summary.persistentBlocks, normalWaiting: dl.summary.normalWaiting,
    diagnosticsErrors: diag.summary.errors, warnings: diag.summary.warnings,
    collisionWarnings: sim.stats.collisionWarnings, safetyClamps: sim.stats.safetyClamps,
    offNetworkSteps: offNetwork, graphLanes: sim.graph.laneById.size,
  }
  t.diagnostic('LANGZEIT ' + JSON.stringify(summary))
  assert.equal(offNetwork, 0, 'kein Fahrzeug verlaesst das Netz')
  assert.equal(loops, 0, 'keine Routenschleifen: ' + JSON.stringify(dl.realDeadlocks?.filter(d => d.type === 'routeLoop').slice(0, 2)))
  assert.equal(dl.summary.realDeadlocks, 0, 'keine echten Deadlocks: ' + JSON.stringify(dl.realDeadlocks?.slice(0, 2)))
  assert.equal(dl.summary.persistentBlocks, 0, 'keine dauerhaft blockierten Fahrzeuge')
  assert.ok(maxBlockedContinuous < 45, 'keine lang anhaltende Einzelblockade: ' + maxBlockedContinuous.toFixed(1) + ' s')
  assert.equal(diag.summary.errors, 0, 'Diagnose ohne Fehler: ' + JSON.stringify(diag.issues?.slice(0, 3)))
  assert.ok(sim.stats.collisionWarnings === 0, 'keine Kollisionswarnungen: ' + sim.stats.collisionWarnings)
  assert.ok(sim.stats.safetyClamps === 0, 'keine Sicherheitsklemmen: ' + sim.stats.safetyClamps)
  assert.ok(sim.agents.length === 60, 'Fahrzeugzahl stabil: ' + sim.agents.length)
  assert.ok(sim.stats.tripsCompleted > 0, 'Fahrten werden abgeschlossen: ' + sim.stats.tripsCompleted)
  assert.ok(sim.graph.laneById.size === gardenCity.stats.lanes, 'Graph bleibt unveraendert')
  assert.ok(avgStepMs < 50, 'Rechenzeit je Takt im Rahmen: ' + avgStepMs.toFixed(2) + ' ms')
  assert.ok(heapDeltaMb < 150, 'kein unkontrolliertes Speicherwachstum: ' + heapDeltaMb.toFixed(1) + ' MB')
  assert.ok(stats.performance.steps >= totalSteps)
})
