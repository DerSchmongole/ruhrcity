import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { buildTestMap, describeTestMap, TESTMAP_ID } from '../RuhrCity/src/map/test-map.js'
import { validateNetwork, formatValidationReport } from '../RuhrCity/src/map/network-validator.js'
import {
  ROAD_TYPE_LIST,
  INTERSECTION_LABELS,
  layerElevation,
  distance2,
} from '../RuhrCity/src/map/network-types.js'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const gameRoot = path.join(root, 'RuhrCity')
const mapRoot = path.join(gameRoot, 'src', 'map')

test('Testmap deckt alle geforderten Merkmale ab und ist validator-gruen', () => {
  const map = buildTestMap()
  assert.equal(map.id, TESTMAP_ID)
  assert.match(describeTestMap(map), /Phase-2-Testmap/)
  const v = validateNetwork(map.network)
  assert.equal(v.valid, true, formatValidationReport(v))
  const net = map.network

  // Strassentypen: alle 8 Typen vertreten
  assert.deepEqual(map.features.roadTypes, [...ROAD_TYPE_LIST].sort())
  // Unterschiedliche Spuranzahlen
  const laneCounts = [...new Set(net.getAllRoads().map(r => r.laneCount))].sort((a, b) => a - b)
  assert.deepEqual(laneCounts, [2, 4])
  // Einbahnstrasse vorhanden
  assert.deepEqual(map.features.oneWayRoads, ['R_ONEWAY'])
  assert.equal(net.getRoad('R_ONEWAY').oneWay, true)
  // T-, 4-Wege-, grosse Kreuzung und Rampenkreuzung
  assert.deepEqual(map.features.intersections, ['fourWay', 'largeIntersection', 'rampJunction', 'tJunction'])
  assert.deepEqual(net.getAllIntersections().map(ix => ix.id).sort(), ['IX_J4', 'IX_JL', 'IX_JR', 'IX_JT'])
  // Ebenen -1, 0, +1 inkl. Hoehen
  assert.deepEqual(map.layers, [
    { layer: -1, elevation: -4 },
    { layer: 0, elevation: 0 },
    { layer: 1, elevation: 5 },
  ])
  assert.equal(net.getRoad('R_UG').layer, -1)
  assert.equal(net.getRoad('R_UPPER').layer, 1)
  assert.equal(net.getRoad('R_MAIN_S').layer, 0)
  // Kreuzungs-Anhangpunkte fuer die Visualisierung
  assert.equal(map.intersections.length, 4)
  assert.deepEqual(map.intersections.find(a => a.id === 'IX_J4'), {
    id: 'IX_J4', type: 'fourWay', x: 0, z: 0, layer: 0, elevation: 0, radius: net.getIntersection('IX_J4').radius,
  })
  // Unterschiedliche Strassenbreiten
  const widths = new Set(net.getAllRoads().map(r => r.width))
  assert.ok(widths.has(6) && widths.has(7) && widths.has(13.5) && widths.has(14) && widths.has(15))
  // IDs eindeutig
  const ids = [
    ...net.getAllNodes(), ...net.getAllRoads(), ...net.getAllLanes(),
    ...net.getAllConnections(), ...net.getAllIntersections(),
  ].map(e => e.id)
  assert.equal(new Set(ids).size, ids.length)
})

test('Einbahnstrasse der Testmap: nur Vorwaertsspuren, erlaubtes Routing, kein Rueckwaertsweg', () => {
  const { network: net } = buildTestMap()
  const road = net.getRoad('R_ONEWAY')
  assert.equal(road.type, 'residential')
  assert.equal(road.oneWay, true)
  assert.equal(road.laneCount, 2)
  const lanes = net.getAllLanes().filter(l => l.roadId === 'R_ONEWAY' && !l.isInternal)
  assert.equal(lanes.length, 2)
  assert.ok(lanes.every(l => l.travel === 'forward'))
  assert.ok(lanes.every(l => l.maneuvers.includes('straight')))
  assert.equal(net.getAllLanes().filter(l => l.roadId === 'R_ONEWAY' && l.travel === 'reverse').length, 0)

  // Von der Zufahrt ueber die T-Kreuzung in die Einbahn (Rechtsabbiegen) moeglich
  const pathIn = net.laneManager.findPath('R_T_ACCESS:f0', 'R_ONEWAY:f0')
  assert.ok(pathIn, 'Weg in die Einbahn muss existieren')
  assert.equal(pathIn[0], 'R_T_ACCESS:f0')
  assert.equal(pathIn[pathIn.length - 1], 'R_ONEWAY:f0')
  // Der Weg verlaesst die Einbahn nicht in Gegenrichtung
  assert.ok(pathIn.indexOf('R_ONEWAY:f1') < pathIn.indexOf('R_ONEWAY:f0'))
  // Kein Weg entgegen der Einbahnrichtung zurueck zur Kreuzung
  assert.equal(net.laneManager.findPath('R_ONEWAY:f0', 'R_T_ACCESS:f0'), null)
  assert.equal(net.laneManager.findPath('R_ONEWAY:f1', 'R_T_E:r0'), null)
  // Direkt hintereinanderliegende Einbahnspuren duerfen per Spurwechsel verbunden sein
  const laneChange = net.getAllConnections().find(c => c.kind === 'laneChange' && c.id.startsWith('R_ONEWAY:lc:') && c.fromLaneId === 'R_ONEWAY:f1')
  assert.ok(laneChange, 'Spurwechsel zwischen den beiden Einbahnspuren muss existieren')
  assert.equal(laneChange.toLaneId, 'R_ONEWAY:f0')
  assert.equal(laneChange.layer, 0)
  assert.ok(net.getAllConnections().every(c => c.fromLaneId === 'R_ONEWAY:f0' || c.fromLaneId === 'R_ONEWAY:f1' ? c.layer === 0 : true))
})

test('Ebenenverbindung der Testmap verbindet Rampe (0) mit oberer Strasse (1)', () => {
  const map = buildTestMap()
  const net = map.network
  const link = map.layerConnection
  assert.equal(link.kind, 'layerTransition')
  assert.equal(link.maneuver, 'layerTransition')
  assert.equal(link.fromLayer, 0)
  assert.equal(link.toLayer, 1)
  assert.equal(link.layer, 0)
  assert.equal(link.fromLaneId, 'R_RAMP:r0')
  assert.equal(link.toLaneId, 'R_UPPER:f0')
  const from = net.getLane(link.fromLaneId)
  const to = net.getLane(link.toLaneId)
  assert.equal(from.layer, 0)
  assert.equal(to.layer, 1)
  assert.ok(distance2(from.end, to.start) < 5, 'Spurenden muessen nah beieinander liegen')
  assert.ok(from.maneuvers.includes('layerTransition'))
  assert.ok(to.predecessors.includes(from.id))
  assert.ok(from.successors.includes(to.id))
  assert.equal(layerElevation(to.layer) - layerElevation(from.layer), 5)
  // Routing ueber die Ebenenverbindung, aber nicht zurueck
  assert.deepEqual(net.laneManager.findPath('R_RAMP:r0', 'R_UPPER:f0'), ['R_RAMP:r0', 'R_UPPER:f0'])
  assert.equal(net.laneManager.findPath('R_UPPER:f0', 'R_RAMP:r0'), null)
  // Die obere Strasse liegt vollstaendig auf Ebene 1
  assert.ok(net.getAllLanes().filter(l => l.roadId === 'R_UPPER').every(l => l.layer === 1))
  // Die unterirdische Strasse ist eine eigenstaendige Ebene -1 ohne Verbindung zur Oberflaeche
  assert.ok(net.getAllLanes().filter(l => l.roadId === 'R_UG').every(l => l.layer === -1))
  assert.equal(map.features.layerTransitionCount, 1)
})

test('Kreuzungen der Testmap nutzen die richtigen Templates und Arme', () => {
  const { network: net } = buildTestMap()
  const j4 = net.getIntersection('IX_J4')
  assert.equal(j4.nodeId, 'J4')
  assert.equal(j4.type, 'fourWay')
  assert.equal(j4.approaches.length, 4)
  const jt = net.getIntersection('IX_JT')
  assert.equal(jt.nodeId, 'JT')
  assert.equal(jt.type, 'tJunction')
  assert.equal(jt.approaches.length, 3)
  assert.deepEqual(jt.approaches.map(a => a.roadId).sort(), ['R_ONEWAY', 'R_T_ACCESS', 'R_T_E'])
  const jl = net.getIntersection('IX_JL')
  assert.equal(jl.nodeId, 'JL')
  assert.equal(jl.type, 'largeIntersection')
  assert.equal(jl.approaches.length, 4)
  assert.ok(jl.approaches.every(a => a.incomingLaneIds.length >= 2 && a.outgoingLaneIds.length >= 2))
  assert.ok(jl.approaches.every(a => a.roadId !== 'R_IND_S' || a.incomingLaneIds.length === 2))
  const jr = net.getIntersection('IX_JR')
  assert.equal(jr.nodeId, 'JR')
  assert.equal(jr.type, 'rampJunction')
  assert.equal(jr.approaches.length, 3)
  assert.deepEqual(jr.approaches.map(a => a.roadId).sort(), ['R_MAIN_R', 'R_PARKING', 'R_RAMP'])

  for (const ix of [j4, jt, jl, jr]) {
    assert.ok(INTERSECTION_LABELS[ix.type])
    assert.ok(ix.internalLaneIds.length > 0, ix.id + ' braucht interne Abbiegespuren')
    assert.ok(ix.connectionIds.length > 0, ix.id + ' braucht Verbindungen')
    for (const laneId of ix.internalLaneIds) {
      const lane = net.getLane(laneId)
      assert.ok(lane && lane.isInternal)
      assert.equal(lane.intersectionId, ix.id)
    }
    for (const approach of ix.approaches) {
      assert.ok(approach.outgoingLaneIds.length >= 1, ix.id + '/' + approach.roadId + ' ohne Ausfahrt')
      const road = net.getRoad(approach.roadId)
      if (road.oneWay) {
        // Einbahn-Arm beginnt an der Kreuzung: nur Ausfahrt, keine Einfahrt
        assert.equal(approach.incomingLaneIds.length, 0, ix.id + '/' + approach.roadId + ' darf keine Einfahrt haben')
      } else {
        assert.ok(approach.incomingLaneIds.length >= 1, ix.id + '/' + approach.roadId + ' ohne Einfahrt')
      }
    }
  }
})

test('Neue Kernmodule bleiben frei von 38-m-Raster, Three.js und Spielabhaengigkeiten', () => {
  const files = fs.readdirSync(mapRoot).filter(f => f.endsWith('.js') && f !== 'testmap-viewer.js')
  assert.ok(files.length >= 10)
  for (const file of files) {
    const raw = fs.readFileSync(path.join(mapRoot, file), 'utf8')
    // Kommentare entfernen, damit blosse Hinweise auf das Legacy-Raster nicht zaehlen
    const code = raw.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, '')
    assert.ok(!/\b(grid|Grid|GRID|cellSize|GRID_SIZE|CELL_SIZE|gridSpacing)\b/.test(code), file + ' enthaelt Rasterbegriffe')
    assert.ok(!/\b38\b/.test(code), file + ' enthaelt die Zahl 38 (Legacy-Raster)')
    assert.ok(!/from\s+['"][^'"]*three[^'"]*['"]/.test(code), file + ' darf kein Three.js importieren')
    assert.ok(!/from\s+['"][^'"]*\/game\//.test(code), file + ' darf kein Spielmodul importieren')
    const imports = [...code.matchAll(/from\s+['"]([^'"]+)['"]/g)].map(m => m[1])
    assert.ok(imports.every(s => s.startsWith('./')), file + ' darf nur lokale Map-Module importieren: ' + imports.join(', '))
  }
  // Nur der optionale Betrachter darf Three.js nutzen
  const viewer = fs.readFileSync(path.join(mapRoot, 'testmap-viewer.js'), 'utf8')
  assert.ok(viewer.includes("../../vendor/three.module.js"))
  assert.ok(!viewer.includes("src/main.js"))
  assert.ok(!/from\s+['"][^'"]*\/game\//.test(viewer))
})

test('Testmap-Seite und Viewer sind eigenstaendig und laden ohne das Legacy-Spiel', async () => {
  const html = fs.readFileSync(path.join(gameRoot, 'network-testmap.html'), 'utf8')
  assert.ok(html.includes('<canvas id="view"'))
  assert.ok(html.includes('<aside id="panel"'))
  assert.ok(html.includes('<script type="module" src="src/map/testmap-viewer.js"></script>'))
  assert.equal((html.match(/<script\b/g) || []).length, 1, 'kein Inline-Skript in der Testmap-Seite')
  assert.ok(!html.includes('src/main.js'))
  assert.ok(!html.includes('RuhrCity.html'))
  assert.ok(html.includes('src/map/testmap-viewer.js'))
  // Viewer exportiert den Start und ist in Node ohne DOM importierbar
  const mod = await import(pathToFileURL(path.join(mapRoot, 'testmap-viewer.js')).href)
  assert.equal(typeof mod.startTestmapViewer, 'function')
})
