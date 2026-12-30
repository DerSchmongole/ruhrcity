// Veroeffentlichungstest Stadtgenerierung 1.0.0: Version, Manifest, Hashes,
// Sollwerte der vier Staedte, Variantendurchreichung in der Vorschau,
// unveraenderte Legacy-Auswahl und Stadtuebersicht der Kamera.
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
  describeCityRelease,
} from '../RuhrCity/src/releases/city-release.js'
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

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const root = path.resolve(__dirname, '..')
const unityRoot = path.join(root, 'RuhrCity')
const readUnity = rel => fs.readFileSync(path.join(unityRoot, rel))
const sha256 = buf => crypto.createHash('sha256').update(buf).digest('hex')

const manifest = JSON.parse(readUnity(CITY_RELEASE_MANIFEST))

test('Stadtversion 1.0.0: Konstanten und Release-Modul sind konsistent', () => {
  assert.equal(CITY_GENERATION_ID, 'ruhrcity-citygen-1.0.0')
  assert.equal(CITY_GENERATION_VERSION, '1.0.0')
  assert.equal(CITY_GENERATION_RELEASED_AT, '2026-12-30')
  assert.equal(CITY_GENERATION_BASE, 'Phase 2C-3 WP2-2G-7H (G1 Variante A)')
  assert.equal(CITY_RELEASE_MANIFEST, 'releases/citygen-v1.0.0.json')
  assert.match(describeCityRelease(), /Stadtversion 1\.0\.0 \(ruhrcity-citygen-1\.0\.0, 2026-12-30\)/)
  assert.equal(CITY_GENERATION_CITIES.length, 4)
  assert.deepEqual(CITY_GENERATION_CITIES.map(c => c.key), ['standard', 'metropolis', 'gardenCity', 'industryHub'])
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
  assert.ok(checked >= 9)
  assert.equal(sha256(readUnity('RuhrCity.html')), manifest.unchangedProtected.ruhrCityHtmlSha256)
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
  assert.match(menu, /Stadtversion ' \+ CITY_GENERATION_VERSION/)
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
