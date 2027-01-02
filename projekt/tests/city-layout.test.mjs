import test from 'node:test'
import assert from 'node:assert/strict'
import { generateCity } from '../RuhrCity/src/city/city-generator.js'
import { RoadNetworkManager } from '../RuhrCity/src/map/road-network-manager.js'
import {
  extractBlocks,
  classifyBlockShape,
  generateBlockPlots,
  edgeClearancesForBlock,
  plotContainsPolygon,
} from '../RuhrCity/src/city/block-generator.js'
import {
  DISTRICT_PROFILES,
  DISTRICT_TYPES,
  BUILDING_TYPE_LABELS,
} from '../RuhrCity/src/city/district-generator.js'
import {
  ROAD_STYLE_DEFS,
  ROAD_STYLE_LIST,
  planCityLayout,
} from '../RuhrCity/src/city/organic-road-generator.js'
import {
  MANDATORY_INFRASTRUCTURE_KINDS,
  INFRASTRUCTURE_LABELS,
  OPEN_SPACE_LABELS,
} from '../RuhrCity/src/city/site-planner.js'
import {
  TAU,
  dist,
  lerp,
  polygonArea,
  polygonSignedArea,
  polygonBoundingBox,
  polygonInsideWithClearance,
  polygonsOverlap,
  pointInPolygon,
  pointToPolygonEdgesDistance,
  distancePointToSegment,
  minDistancePointToPolyline,
  segmentDistance,
} from '../RuhrCity/src/city/geometry.js'

const defaultCity = generateCity({})
const metropolis = generateCity({ variant: 'metropolis' })
const gardenCity = generateCity({ variant: 'gardenCity' })

function samplePolygon(polygon, step = 2) {
  const pts = []
  for (let i = 0; i < polygon.length; i++) {
    const a = polygon[i]
    const b = polygon[(i + 1) % polygon.length]
    const n = Math.max(1, Math.ceil(dist(a, b) / step))
    for (let k = 0; k < n; k++) pts.push({ x: lerp(a.x, b.x, k / n), z: lerp(a.z, b.z, k / n) })
  }
  return pts
}

function bboxOverlaps(a, b, margin = 0) {
  return a.minX <= b.maxX + margin && a.maxX >= b.minX - margin && a.minZ <= b.maxZ + margin && a.maxZ >= b.minZ - margin
}

test('Strassennetz: organische Struktur, valide Kreuzungen und Stile passend zu den Lane-Daten', () => {
  const city = defaultCity
  const net = city.network
  assert.equal(city.validation.valid, true)
  const roads = net.getAllRoads()
  const styles = city.roadStyles.styleByRoadId
  // Jede Strasse hat einen Stil, der exakt zu Breite und Spuranzahl passt.
  for (const road of roads) {
    const info = styles[road.id]
    assert.ok(info, 'Stil fehlt fuer ' + road.id)
    const def = ROAD_STYLE_DEFS[info.style]
    assert.ok(def, 'unbekannter Stil ' + info.style)
    assert.equal(road.laneCount, def.laneCount, road.id + ': Spuranzahl weicht vom Stil ab')
    assert.equal(road.width, def.width, road.id + ': Breite weicht vom Stil ab')
    assert.equal(road.type, def.roadType)
    assert.ok(info.sidewalkWidth > 0)
    assert.ok(info.marking)
    assert.equal(info.color, def.color)
    // Lane-Daten: Anzahl Strassenspuren = laneCount, Breite je Spur >= 2.25 m
    const lanes = net.getAllLanes().filter(l => l.roadId === road.id && !l.isInternal)
    assert.equal(lanes.length, road.laneCount, road.id + ': Lane-Anzahl passt nicht zur Strasse')
    assert.ok(road.width / road.laneCount >= 2.25)
  }
  // Strassenstile sind visuell unterscheidbar (Breite, Spuren, Gehweg, Markierung)
  const widths = new Set(roads.map(r => r.width))
  const laneCounts = new Set(roads.map(r => r.laneCount))
  const sidewalks = new Set(Object.values(styles).map(s => s.sidewalkWidth))
  const markings = new Set(Object.values(styles).map(s => s.marking))
  assert.ok(widths.size >= 8, 'zu wenige unterschiedliche Strassenbreiten')
  assert.deepEqual([...laneCounts].sort((a, b) => a - b), [1, 2, 4, 6])
  assert.ok(sidewalks.size >= 6, 'zu wenige unterschiedliche Gehwegbreiten')
  assert.ok(markings.size >= 4, 'zu wenige unterschiedliche Markierungsarten')
  assert.ok(widths.has(21) && widths.has(14.6) && widths.has(5.8) && widths.has(9.2) && widths.has(7.0))
  // Hauptachsen innen 6-spurig, aussen 4-spurig; Innenring/Mittelring 4-spurig
  const main6 = roads.filter(r => styles[r.id].style === 'main6')
  const main4 = roads.filter(r => styles[r.id].style === 'main4')
  assert.ok(main6.length > 0 && main4.length > 0)
  assert.ok(main6.every(r => r.type === 'main' && r.laneCount === 6 && r.width === 21))
  assert.ok(main4.every(r => r.type === 'main' && r.laneCount === 4))
  assert.ok(roads.filter(r => styles[r.id].style === 'innerRing').every(r => r.laneCount === 4 && r.width === 15.2))
  assert.ok(roads.filter(r => styles[r.id].style === 'beltRing').every(r => r.laneCount === 4 && r.width === 14.0))
  assert.ok(roads.filter(r => styles[r.id].style === 'residential').every(r => r.laneCount === 2 && r.width === 5.8))
  assert.ok(roads.filter(r => styles[r.id].style === 'industrial').every(r => r.laneCount === 2 && r.width === 9.2))
  // Kreuzungstypen und Groessen aus den Netzdaten. WP1 waehlt large/turn nur
  // noch bei natuerlicher 6-Spur-Eligibility; 0 Exemplare sind zulaessig.
  const ixTypes = city.features.intersectionTypes
  for (const type of ['tJunction', 'roundabout']) {
    assert.ok((ixTypes[type] || 0) > 0, 'Kreuzungstyp fehlt: ' + type)
  }
  assert.equal(ixTypes.largeIntersection || 0, city.features.largeIntersections || 0)
  assert.equal(ixTypes.roundabout || 0, city.features.roundabouts || 0)
  assert.equal(ixTypes.turnIntersection || 0, city.features.turnIntersections || 0)
  assert.equal(ixTypes.fourWay || 0, city.intersections.filter(ix => ix.type === 'fourWay').length)
  const allCities = [defaultCity, metropolis, gardenCity]
  assert.ok(allCities.some(c => (c.features.intersectionTypes.fourWay || 0) > 0), 'normale 4-Wege-Kreuzung kommt in der Stichprobe vor')
  const radii = new Set(city.intersections.map(ix => ix.radius))
  assert.ok(radii.has(7.5), 'T-Kreuzungsradius')
  if ((ixTypes.largeIntersection || 0) > 0) assert.ok(radii.has(13.5), 'Radius grosse Kreuzung')
  if ((ixTypes.turnIntersection || 0) > 0) assert.ok(radii.has(11.0), 'Radius Abbiegekreuzung')
  assert.ok(radii.has(13.0), 'Radius Kreisverkehr')
  for (const ix of net.getAllIntersections()) {
    assert.ok(ix.approaches.length >= 3 && ix.approaches.length <= 4, ix.id + ': unerwartete Armzahl')
    if (ix.type === 'largeIntersection' || ix.type === 'turnIntersection') {
      assert.ok(ix.approaches.every(a => a.incomingLaneIds.length >= 2 && a.outgoingLaneIds.length >= 2), ix.id + ': mehrspurige Arme erwartet')
    }
    if (ix.type === 'roundabout') assert.ok(ix.internalLaneIds.length > 0)
  }
  // Organisch statt Schachbrett: viele verschiedene Strassenrichtungen, keine reine 0/90-Grad-Ausrichtung
  const angles = new Set(roads.map(r => Math.round((Math.atan2(r.end.z - r.start.z, r.end.x - r.start.x) * 180 / Math.PI + 360) % 360)))
  assert.ok(angles.size >= 60, 'zu wenige verschiedene Strassenrichtungen: ' + angles.size)
  const nonAxis = roads.filter(r => {
    const a = ((Math.atan2(r.end.z - r.start.z, r.end.x - r.start.x) * 180 / Math.PI) % 90 + 90) % 90
    return a > 4 && a < 86
  })
  assert.ok(nonAxis.length > roads.length * 0.7, 'Stadt darf nicht ueberwiegend achsenparallel sein')
  // Phase 2B-1: eine gemeinsame Stadtkontur, ueberlappende Wachstumszonen,
  // 1-3 Kerne und Wachstumsrichtungen; keine getrennten Siedlungsinseln/Korridore.
  assert.ok(city.layout.cores.length >= 1 && city.layout.cores.length <= 3)
  assert.ok(Array.isArray(city.layout.cityBoundary) && city.layout.cityBoundary.length >= 24, 'gemeinsame Stadtkontur')
  assert.equal(city.layout.planningShells.length, 1, 'genau eine Planungsflaeche fuer die Stadt')
  assert.equal(city.layout.planningShells[0].role, 'city')
  assert.deepEqual(city.layout.planningShells[0].polygon, city.layout.cityBoundary)
  assert.ok(city.layout.growthZones.length >= 3, 'mehrere Wachstumszonen')
  assert.ok(city.layout.growthZones.every(z => Array.isArray(z.polygon) && z.polygon.length >= 3))
  assert.equal(city.layout.corridors.length, 0, 'keine kuenstlichen Insel-Korridore')
  assert.ok(city.layout.growthDirections.length >= 1)
  assert.equal(city.layout.coreCount, city.layout.cores.length)
  assert.equal(city.layout.planningShellCount, city.layout.planningShells.length)
  assert.equal(city.layout.growthZoneCount, city.layout.growthZones.length)
  assert.equal(city.layout.corridorCount, city.layout.corridors.length)
})

test('Rampen: echte Ebenenverbindung, obere Strasse auf Ebene 1, Flaeche innerhalb der Karte', () => {
  const city = defaultCity
  const net = city.network
  assert.equal(city.rampSites.length, 2)
  assert.equal(city.features.rampLayerConnections, city.rampSites.length)
  const layerLinks = net.getAllConnections().filter(c => c.kind === 'layerTransition')
  // Phase 6 ergaenzt Ebenenverbindungen der Parkhaus-/Tiefgaragenrampen; die
  // eigenstaendigen Hochstrassen-Rampen bleiben unveraendert.
  assert.equal(layerLinks.filter(l => !String(l.id).startsWith('pk-')).length, city.rampSites.length)
  assert.ok(layerLinks.some(l => String(l.id).startsWith('pk-')), 'Garagenrampen besitzen Ebenenverbindungen')
  for (const site of city.rampSites) {
    const ramp = net.getRoad(site.rampRoadId)
    const upper = net.getRoad(site.upperRoadId)
    assert.ok(ramp && upper)
    assert.equal(ramp.layer, 0)
    assert.equal(upper.layer, 1)
    assert.equal(ramp.type, 'ramp')
    assert.equal(city.roadStyles.styleByRoadId[ramp.id].style, 'ramp')
    assert.equal(city.roadStyles.styleByRoadId[upper.id].style, 'upperDeck')
    assert.equal(ramp.laneCount, 2)
    assert.equal(upper.laneCount, 2)
    const link = net.getConnection(site.layerConnectionId)
    assert.equal(link.kind, 'layerTransition')
    assert.equal(link.fromLaneId, ramp.id + ':r0')
    assert.equal(link.toLaneId, upper.id + ':f0')
    assert.equal(link.fromLayer, 0)
    assert.equal(link.toLayer, 1)
    // Rampe liegt ausserhalb der bebauten Blöcke, innerhalb der Kartengrenzen
    assert.equal(city.blocks.some(b => pointInPolygon(site.lowStart, b.polygon)), false, 'Rampe beginnt in einem Block')
    assert.ok(site.extensionRoadId, 'Rampe besitzt eine Ausfallstrasse')
    const half = city.params.mapSize / 2
    for (const p of [site.lowStart, site.lowEnd, site.upperEnd, ...site.footprint]) {
      assert.ok(Math.abs(p.x) <= half && Math.abs(p.z) <= half, 'Rampe verlaesst die Karte')
    }
    // Rampe und obere Strasse kreuzten keine anderen Strassen der Ebene 0
    for (const other of net.getAllRoads()) {
      if (other.layer !== 0 || other.id === ramp.id || other.id === site.extensionRoadId) continue
      const d1 = distancePointToSegment(site.lowStart, other.start, other.end).distance
      const d2 = distancePointToSegment(site.lowEnd, other.start, other.end).distance
      assert.ok(Math.min(d1, d2) > other.width / 2 + 6, 'Rampe liegt zu nah an ' + other.id)
    }
  }
  // Infrastruktur enthaelt Rampenflaechen mit Footprint
  const rampInfra = city.infrastructure.filter(e => e.kind === 'ramp')
  assert.equal(rampInfra.length, city.rampSites.length)
  for (const entry of rampInfra) {
    assert.equal(entry.structural, true)
    assert.ok(entry.footprint && entry.footprint.length >= 4)
    assert.ok(entry.area > 100)
    assert.equal(entry.label, INFRASTRUCTURE_LABELS.ramp)
  }
})

test('Block-Generator: Face-Extraktion aus dem Netz, Formen und wiederverwendbare Grundstuecke', () => {
  // Kleines synthetisches Netz: Quadrat mit Stichstrasse -> genau ein Block
  const net = new RoadNetworkManager()
  const corners = [['A', 0, 0], ['B', 100, 0], ['C', 100, 100], ['D', 0, 100], ['E', 160, 0]]
  for (const [id, x, z] of corners) net.addNode({ id, x, z, layer: 0 })
  const addRoad = (id, a, b) => {
    const na = net.getNode(a)
    const nb = net.getNode(b)
    net.addRoad({ id, start: { x: na.x, z: na.z }, end: { x: nb.x, z: nb.z }, startNodeId: a, endNodeId: b, type: 'side', laneCount: 2, layer: 0 })
  }
  addRoad('R1', 'A', 'B')
  addRoad('R2', 'B', 'C')
  addRoad('R3', 'C', 'D')
  addRoad('R4', 'D', 'A')
  addRoad('R5', 'B', 'E')
  const simple = extractBlocks(net)
  assert.equal(simple.blocks.length, 1)
  assert.ok(Math.abs(simple.blocks[0].area - 10000) < 1e-6)
  assert.equal(simple.blocks[0].shape, 'smallRect')
  assert.equal(simple.blocks[0].edgeCount, 4)
  assert.deepEqual([...simple.blocks[0].edgeRoadIds].sort(), ['R1', 'R2', 'R3', 'R4'])
  assert.ok(polygonSignedArea(simple.blocks[0].polygon) > 0)
  // Formklassifikation
  const rect = [{ x: 0, z: 0 }, { x: 100, z: 0 }, { x: 100, z: 60 }, { x: 0, z: 60 }]
  assert.equal(classifyBlockShape(rect, 3000).shape, 'largeRect')
  assert.equal(classifyBlockShape(rect, 10000).shape, 'smallRect')
  const irregular = [{ x: 0, z: 0 }, { x: 100, z: 0 }, { x: 80, z: 50 }, { x: 30, z: 90 }, { x: -10, z: 40 }]
  assert.equal(classifyBlockShape(irregular, 5000).shape, 'irregular')
  assert.equal(classifyBlockShape(irregular, 5000).rectangular, false)

  // Bloecke der generierten Stadt stammen aus dem tatsaechlichen Strassennetz
  const city = defaultCity
  const extracted = extractBlocks(city.network)
  assert.equal(extracted.blocks.length, city.blocks.length)
  assert.ok(city.blocks.length > 100)
  const roads = new Map(city.network.getAllRoads().map(r => [r.id, r]))
  for (const block of city.blocks) {
    assert.ok(block.area > 20)
    assert.ok(polygonSignedArea(block.polygon) > 0)
    assert.ok(Math.abs(polygonArea(block.polygon) - block.area) < 1e-6)
    assert.equal(block.edges.length, block.polygon.length)
    for (const roadId of block.edgeRoadIds) {
      const road = roads.get(roadId)
      assert.ok(road, 'Blockkante verweist auf fehlende Strasse ' + roadId)
      assert.equal(road.layer, 0)
    }
    assert.equal(block.edgeClearances.length, block.edges.length)
    for (let i = 0; i < block.edges.length; i++) {
      const road = roads.get(block.edgeRoadIds[i])
      const style = city.roadStyles.styleByRoadId[road.id]
      assert.ok(Math.abs(block.edgeClearances[i] - (road.width / 2 + style.sidewalkWidth + 1.5)) < 1e-6)
    }
  }
  // Blockformen der organischen Stadt: ueberwiegend unregelmaessig, kleine Rechtecke moeglich
  for (const shape of Object.keys(city.stats.blocksByShape)) {
    assert.ok(['smallRect', 'largeRect', 'irregular'].includes(shape), 'unbekannte Blockform: ' + shape)
  }
  assert.ok(city.stats.blocksByShape.irregular > city.blocks.length * 0.5, 'zu wenige unregelmaessige Bloecke')
  assert.ok(Object.values(city.stats.blocksByShape).reduce((a, b) => a + b, 0) === city.blocks.length)
  // Grosse Rechtecke sind synthetisch klassifiziert (oben) und koennen in Varianten auftreten.
  assert.ok([defaultCity, metropolis, gardenCity].some(c => (c.stats.blocksByShape.largeRect || 0) > 0))
  // Grundstuecke: Eckgrundstuecke, grosse Grundstuecke, keine Ueberlappung
  let cornerPlots = 0
  let largePlots = 0
  const plotsByBlock = new Map()
  for (const plot of city.plots) {
    if (plot.isCorner) cornerPlots++
    if (plot.isLarge) largePlots++
    if (!plotsByBlock.has(plot.blockId)) plotsByBlock.set(plot.blockId, [])
    plotsByBlock.get(plot.blockId).push(plot)
  }
  assert.ok(cornerPlots > 0, 'keine Eckgrundstuecke')
  assert.ok(largePlots > 0, 'keine grossen Grundstuecke')
  for (const [blockId, plots] of plotsByBlock) {
    const block = city.blocks.find(b => b.id === blockId)
    for (let i = 0; i < plots.length; i++) {
      const p = plots[i]
      assert.ok(polygonInsideWithClearance(p.polygon, block.polygon, 0.5, 2), 'Grundstueck ausserhalb des Blocks: ' + p.id)
      for (const corner of p.polygon) {
        for (let e = 0; e < block.edges.length; e++) {
          assert.ok(distancePointToSegment(corner, block.edges[e].a, block.edges[e].b).distance >= block.edgeClearances[e] - 0.01,
            'Grundstueck zu nah an Strasse: ' + p.id)
        }
      }
      for (let j = i + 1; j < plots.length; j++) {
        assert.equal(polygonsOverlap(p.polygon, plots[j].polygon), false, 'Grundstuecke ueberlappen: ' + p.id + ' / ' + plots[j].id)
      }
    }
  }
  // Wiederverwendbarkeit: generateBlockPlots direkt auf einem Block
  const sampleBlock = city.blocks.find(b => b.usage === 'urban' && b.area > 6000)
  const directPlots = generateBlockPlots(sampleBlock, {
    roadsById: roads,
    styleByRoadId: city.roadStyles.styleByRoadId,
    intersections: city.intersections,
    rng: () => 0.42,
  })
  assert.ok(directPlots.length > 0)
  for (const plot of directPlots) {
    assert.ok(plotContainsPolygon(plot, plot.polygon, 0))
    assert.ok(plot.width > 0 && plot.depth > 0 && plot.area > 0)
    assert.ok(['corner', 'largePlot', 'standard'].includes(plot.kind))
  }
  // Planungsfunktion ist deterministisch
  const layoutA = planCityLayout(city.params, () => 0.37)
  const layoutB = planCityLayout(city.params, () => 0.37)
  assert.deepEqual(layoutA.nodePositions, layoutB.nodePositions)
  assert.deepEqual(layoutA.columnAngles, layoutB.columnAngles)
  assert.equal(ROAD_STYLE_LIST.length, Object.keys(ROAD_STYLE_DEFS).length)
})

test('Stadtviertel: erlaubte Typen, plausibles Zentrum, Namen und Gebaeudetypen je Viertel', () => {
  for (const city of [defaultCity, metropolis, gardenCity]) {
    const districts = city.districts
    const counts = {}
    for (const d of districts) counts[d.type] = (counts[d.type] || 0) + 1
    // Nach der Vierteltyp-Korrektur ist nicht jede Stadt mit Downtown gesegnet;
    // mindestens ein Zentrumsviertel (Downtown oder Gewerbe) bleibt sinnvoll gesetzt.
    assert.ok((counts.downtown || 0) + (counts.commercial || 0) >= 1, 'mindestens ein Zentrumsviertel erwartet')
    assert.ok((counts.residential || 0) >= 1, 'mindestens ein Wohnviertel erwartet')
    assert.equal(districts.length, city.params.districtCount)
    const knownTypes = new Set(['downtown', 'residential', 'commercial', 'industrial', 'park'])
    for (const d of districts) assert.ok(knownTypes.has(d.type), 'unbekannter Vierteltyp: ' + d.type)
    const names = new Set(districts.map(d => d.name))
    assert.equal(names.size, districts.length, 'Viertelnamen muessen eindeutig sein')
    const blockIds = new Set(city.blocks.map(b => b.id))
    for (const d of districts) {
      const profile = DISTRICT_PROFILES[d.type]
      assert.ok(profile, 'Profil fehlt: ' + d.type)
      assert.equal(d.label, profile.label)
      assert.equal(d.profile, profile)
      assert.ok(d.blockCount > 0 && d.blockIds.length === d.blockCount)
      assert.ok(d.area > 0)
      for (const id of d.blockIds) assert.ok(blockIds.has(id))
    }
    // Jeder Block ist genau einem Viertel zugeordnet
    for (const block of city.blocks) {
      const district = districts.find(d => d.id === block.districtId)
      assert.ok(district, 'Block ohne Viertel: ' + block.id)
      assert.equal(block.districtType, district.type)
      assert.ok(district.blockIds.includes(block.id))
    }
    // Kernviertel liegen nahe der Kerne; Industrie liegt im Schnitt weiter aussen als Geschaeftsviertel
    const center = city.layout.center
    const avgDist = type => {
      const list = districts.filter(d => d.type === type)
      if (!list.length) return NaN
      return list.reduce((s, d) => s + dist(d.centroid, center), 0) / list.length
    }
    const centerDistrict = districts.find(d => d.type === 'downtown') || districts.find(d => d.type === 'commercial')
    assert.ok(centerDistrict, 'Zentrumsviertel fehlt')
    const coreZones = city.layout.growthZones.filter(z => z.role === 'core')
    assert.ok(coreZones.length >= 1, 'Kern-Wachstumszone fehlt')
    assert.ok(coreZones.some(z => pointInPolygon(centerDistrict.centroid, z.polygon)), 'Zentrumsviertel muss in einer Kern-Wachstumszone liegen')
    if (Number.isFinite(avgDist('industrial')) && Number.isFinite(avgDist('commercial'))) {
      assert.ok(avgDist('industrial') > avgDist('commercial'), 'Industrie sollte weiter aussen liegen als Geschaeftsviertel')
    }
    // Gebaeudetypen passen zum Viertelprofil
    for (const b of city.buildings) {
      const profile = DISTRICT_PROFILES[b.districtType]
      assert.ok(Object.prototype.hasOwnProperty.call(profile.buildingTypes, b.type), b.id + ': Typ ' + b.type + ' passt nicht zu ' + b.districtType)
      assert.equal(b.typeLabel, BUILDING_TYPE_LABELS[b.type])
      assert.equal(b.districtLabel, profile.label)
    }
    // Parkanlagen enthalten keine Gebaeude
    for (const block of city.blocks) {
      if (block.districtType === DISTRICT_TYPES.PARK) {
        assert.equal(block.usage, 'openSpace')
        assert.equal(city.buildings.some(b => b.blockId === block.id), false)
      }
    }
  }
})

test('Gebaeude: innerhalb der Grundstuecke, Abstand zu Strassen/Kreuzungen, keine Ueberlappung, grosse Vielfalt', () => {
  const city = defaultCity
  const net = city.network
  const roads = new Map(net.getAllRoads().map(r => [r.id, r]))
  const blocks = new Map(city.blocks.map(b => [b.id, b]))
  const plots = new Map(city.plots.map(p => [p.id, p]))
  const intersections = city.intersections
  assert.equal(city.buildings.length, city.params.buildingCount)
  assert.equal(city.stats.buildingsRequested, city.params.buildingCount)

  const heights = []
  const shapes = new Set()
  const types = new Set()
  const angles = new Set()
  const signatures = new Set()
  for (const b of city.buildings) {
    const plot = plots.get(b.plotId)
    const block = blocks.get(b.blockId)
    assert.ok(plot && block, b.id + ': Grundstueck/Block fehlt')
    assert.equal(plot.buildingId, b.id)
    assert.equal(plot.blockId, b.blockId)
    assert.equal(plot.reservedFor, null, b.id + ': Gebaeude auf reserviertem Grundstueck')
    assert.equal(block.usage, 'urban')
    assert.ok(b.height >= 4 && b.height <= 300, b.id + ': unplausible Hoehe')
    assert.equal(b.floors, Math.max(1, Math.round(b.height / 3.4)))
    assert.ok(b.footprintArea <= plot.area + 0.01, b.id + ': Grundriss groesser als Grundstueck')
    assert.ok(polygonInsideWithClearance(b.footprint, plot.polygon, 0.2, 1.5), b.id + ': Grundriss nicht vollstaendig im Grundstueck')
    assert.ok(polygonInsideWithClearance(b.footprint, block.polygon, 1.0, 2), b.id + ': Grundriss nicht im Block')
    // Abstand zu Strassen: Grundstueck haelt Strassenbreite/2 + Gehweg + Setback ein
    const samples = [...samplePolygon(b.footprint, 2.5), b.center]
    for (const roadId of block.edgeRoadIds) {
      const road = roads.get(roadId)
      for (const s of samples) {
        const d = distancePointToSegment(s, road.start, road.end).distance
        assert.ok(d >= road.width / 2 + 0.5, b.id + ': zu nah an Strasse ' + road.id + ' (' + d.toFixed(2) + ' m)')
      }
    }
    // Abstand zu Kreuzungen (Kreuzungsradius aus Netzdaten)
    const bbox = polygonBoundingBox(b.footprint)
    for (const ix of intersections) {
      if (ix.x < bbox.minX - 20 || ix.x > bbox.maxX + 20 || ix.z < bbox.minZ - 20 || ix.z > bbox.maxZ + 20) continue
      for (const s of samples) {
        assert.ok(Math.hypot(s.x - ix.x, s.z - ix.z) >= ix.radius, b.id + ': im Kreuzungsbereich ' + ix.id)
      }
    }
    // Bauteile passen zur Hoehe und liegen im Grundstueck
    assert.ok(b.parts.length >= 1)
    let top = 0
    for (const part of b.parts) {
      assert.ok(part.height > 0 && part.width > 0 && part.depth > 0)
      assert.ok(['box', 'cylinder'].includes(part.shape))
      top = Math.max(top, part.baseY + part.height)
      assert.ok(part.baseY >= 0)
    }
    assert.ok(Math.abs(top - b.height) <= Math.max(1.2, b.height * 0.12), b.id + ': Bauteile passen nicht zur Gebaeudehoehe')
    heights.push(b.height)
    shapes.add(b.shape)
    types.add(b.type)
    angles.add(Math.round(b.angle * 1000))
    signatures.add([b.type, b.shape, Math.round(b.height * 10), Math.round(b.width * 10), Math.round(b.depth * 10), b.parts.length].join('|'))
  }
  // Keine ungewollten Ueberlappungen zwischen Gebaeuden
  const sorted = [...city.buildings].sort((a, b) => a.center.x - b.center.x)
  const bboxes = new Map(sorted.map(b => [b.id, polygonBoundingBox(b.footprint)]))
  for (let i = 0; i < sorted.length; i++) {
    const a = sorted[i]
    const ba = bboxes.get(a.id)
    for (let j = i + 1; j < sorted.length; j++) {
      const b = sorted[j]
      const bb = bboxes.get(b.id)
      if (bb.minX > ba.maxX) break
      if (!bboxOverlaps(ba, bb)) continue
      assert.equal(polygonsOverlap(a.footprint, b.footprint), false, 'Gebaeude ueberlappen: ' + a.id + ' / ' + b.id)
    }
  }
  // Durchschnittshoehe
  const avg = heights.reduce((s, h) => s + h, 0) / heights.length
  assert.ok(Math.abs(avg - city.params.averageBuildingHeight) < city.params.averageBuildingHeight * 0.02, 'Durchschnittshoehe weicht ab: ' + avg)
  // Vielfalt: Hoehe, Breite, Laenge, Form, Ausrichtung, Typ; keine identischen Wiederholungen
  const widths = new Set(city.buildings.map(b => Math.round(b.width * 10)))
  const depths = new Set(city.buildings.map(b => Math.round(b.depth * 10)))
  assert.ok(shapes.size >= 7, 'zu wenige Gebaeudeformen: ' + [...shapes].join(','))
  assert.ok(types.size >= 10, 'zu wenige Gebaeudetypen: ' + types.size)
  assert.ok(angles.size >= 30, 'zu wenige Ausrichtungen: ' + angles.size)
  assert.ok(widths.size >= 30 && depths.size >= 30, 'zu wenig Variationsbreite bei Breite/Laenge')
  assert.ok(Math.max(...heights) / Math.min(...heights) >= 3, 'zu geringe Hoehenvarianz')
  assert.ok(signatures.size / city.buildings.length >= 0.95, 'zu viele identische Gebaeudewiederholungen')
  // Innenstadt: hoeher als Wohngebiet; Geschaeftsviertel dazwischen
  const avgByType = type => {
    const list = city.buildings.filter(b => b.districtType === type)
    return list.reduce((s, b) => s + b.height, 0) / list.length
  }
  if (city.buildings.some(b => b.districtType === 'downtown')) {
    assert.ok(avgByType('downtown') > avgByType('commercial'))
  }
  assert.ok(avgByType('commercial') > avgByType('residential'))
  // Metropole: noch mehr Gebaeude und im Durchschnitt hoehere Gebaeude
  assert.equal(metropolis.buildings.length, metropolis.params.buildingCount)
  const avgHeight = list => list.reduce((s, b) => s + b.height, 0) / list.length
  assert.ok(avgHeight(metropolis.buildings) > avgHeight(city.buildings),
    'Metropole sollte im Durchschnitt hoeher sein: ' + avgHeight(metropolis.buildings).toFixed(2) + ' vs ' + avgHeight(city.buildings).toFixed(2))
})

test('Infrastruktur und Freiflaechen: reserviert vor Gebaeudeplatzierung, Pflichtarten, Fusswege, Dekoration', () => {
  const city = defaultCity
  const blocks = new Map(city.blocks.map(b => [b.id, b]))
  const plots = new Map(city.plots.map(p => [p.id, p]))
  const roads = new Map(city.network.getAllRoads().map(r => [r.id, r]))
  const s = city.stats

  // Freiflaechen: Parkviertel komplett, Zentralplatz vorhanden, Anteil erreicht
  const parkDistrictIds = city.districts.filter(d => d.type === 'park').map(d => d.id)
  for (const block of city.blocks) {
    if (parkDistrictIds.includes(block.districtId)) {
      assert.equal(block.usage, 'openSpace')
      assert.ok(city.openSpaces.some(o => o.blockId === block.id))
    }
  }
  assert.ok(city.openSpaces.some(o => o.kind === 'centralPlaza'))
  assert.ok(pointInPolygon(city.layout.center, city.openSpaces.find(o => o.kind === 'centralPlaza').polygon))
  assert.ok(s.openSpaceShare >= city.params.openSpaceShare - 0.005, 'Freiflaechenanteil zu klein: ' + s.openSpaceShare)
  for (const space of city.openSpaces) {
    assert.ok(OPEN_SPACE_LABELS[space.kind])
    assert.equal(space.area, blocks.get(space.blockId).area)
    assert.ok(Array.isArray(space.pathIds))
    assert.equal(space.paths, undefined, 'Fusswege nicht doppelt in Freiflaechen speichern')
    assert.equal(city.buildings.some(b => b.blockId === space.blockId), false, 'Gebaeude in Freiflaeche: ' + space.blockId)
  }

  // Infrastruktur: alle Pflichtarten + strukturelle Eintraege
  const kinds = city.features.infrastructureKinds
  for (const kind of MANDATORY_INFRASTRUCTURE_KINDS) {
    assert.ok((kinds[kind] || 0) > 0, 'Pflicht-Infrastruktur fehlt: ' + kind)
  }
  for (const kind of ['trafficHub', 'ramp']) {
    assert.ok((kinds[kind] || 0) > 0, 'strukturelle Infrastruktur fehlt: ' + kind)
  }
  assert.ok(s.infrastructureShare >= city.params.infrastructureShare - 0.002, 'Infrastrukturanteil zu klein: ' + s.infrastructureShare)
  assert.ok(s.infrastructureShare <= 0.6, 'zu viel Flaeche fuer Infrastruktur reserviert')
  const largeIx = city.intersections.filter(ix => ix.type === 'largeIntersection' || ix.type === 'turnIntersection')
  // Strukturelle Infrastruktur largeIntersection nur bei tatsaechlich vorhandenen Knoten.
  assert.equal(kinds.largeIntersection || 0, largeIx.length)
  if (largeIx.length > 0) assert.ok((kinds.largeIntersection || 0) > 0, 'strukturelle Infrastruktur largeIntersection')
  for (const entry of city.infrastructure) {
    assert.ok(INFRASTRUCTURE_LABELS[entry.kind], 'Label fehlt: ' + entry.kind)
    if (entry.structural) {
      if (entry.kind === 'largeIntersection' || entry.kind === 'trafficHub') {
        const ix = city.intersections.find(i => i.id === entry.intersectionId)
        assert.ok(ix, 'Kreuzung fehlt: ' + entry.intersectionId)
        assert.ok(entry.radius > ix.radius, 'Reservierungsradius muss groesser als Kreuzungsradius sein')
        assert.ok(entry.area > 0)
      }
      continue
    }
    // Blockbasierte Infrastruktur: ganzer Block reserviert, keine Gebaeude, Grundstuecke markiert
    const block = blocks.get(entry.blockId)
    assert.ok(block, 'Infrastrukturblock fehlt: ' + entry.blockId)
    assert.equal(block.usage, 'infrastructure')
    assert.equal(entry.blockReserved, true)
    assert.ok(block.infrastructureIds.includes(entry.id))
    assert.equal(city.buildings.some(b => b.blockId === block.id), false, 'Gebaeude in Infrastrukturblock: ' + block.id)
    assert.ok(entry.plotIds.length > 0)
    for (const plotId of entry.plotIds) {
      const plot = plots.get(plotId)
      assert.ok(plot, 'Infrastruktur-Grundstueck fehlt: ' + plotId)
      assert.equal(plot.reservedFor, entry.id)
      assert.equal(plot.buildingId, null)
      assert.ok(polygonInsideWithClearance(plot.polygon, block.polygon, 0.5, 2))
    }
    assert.ok(entry.footprints.length === entry.plotIds.length)
    for (const part of entry.parts || []) {
      assert.ok(part.height > 0 && part.width > 0 && part.depth > 0)
      assert.ok(['box', 'cylinder'].includes(part.shape))
    }
    if (entry.kind === 'parkingGarage') assert.ok(entry.parts.length >= 1 && entry.height >= 8)
    if (entry.kind === 'undergroundGarage') assert.ok(entry.parts.length >= 1 && entry.height <= 4)
    if (entry.kind === 'parkingLot') assert.equal(entry.parts.length, 0)
  }
  // Jedes reservierte Grundstueck gehoert zu einer Infrastrukturflaeche
  const infraIds = new Set(city.infrastructure.map(e => e.id))
  for (const plot of city.plots) {
    if (plot.reservedFor) {
      assert.ok(infraIds.has(plot.reservedFor), 'reserviertes Grundstueck ohne Infrastruktur: ' + plot.id)
      assert.equal(plot.buildingId, null)
    }
  }

  // Fusswege: nur in Freiflaechen, sicher innerhalb des Blocks mit Strassenabstand
  assert.ok(city.paths.length > 0, 'keine Fusswege')
  const openBlockIds = new Set(city.openSpaces.map(o => o.blockId))
  for (const path of city.paths) {
    assert.equal(path.kind, 'footpath')
    assert.ok(openBlockIds.has(path.blockId), 'Fussweg ausserhalb einer Freiflaeche: ' + path.id)
    const block = blocks.get(path.blockId)
    assert.ok(block.edgeClearances)
    for (let i = 0; i < path.points.length - 1; i++) {
      const a = path.points[i]
      const b = path.points[i + 1]
      const n = Math.max(2, Math.ceil(dist(a, b) / 2))
      for (let k = 0; k <= n; k++) {
        const p = { x: lerp(a.x, b.x, k / n), z: lerp(a.z, b.z, k / n) }
        assert.ok(pointInPolygon(p, block.polygon), 'Fussweg verlaesst Block: ' + path.id)
        for (let e = 0; e < block.edges.length; e++) {
          const d = distancePointToSegment(p, block.edges[e].a, block.edges[e].b).distance
          assert.ok(d >= block.edgeClearances[e] - 0.01, 'Fussweg zu nah an Strasse: ' + path.id)
        }
      }
    }
  }
  for (const space of city.openSpaces) {
    for (const id of space.pathIds) assert.ok(city.paths.some(p => p.id === id && p.blockId === space.blockId))
  }

  // Dekoration: Baeume/Buesche innerhalb der Bloecke, nicht auf Strassen, Wegen, Gebaeuden oder reservierten Grundstuecken
  assert.ok(city.decorations.trees.length > 100)
  assert.ok(city.decorations.benches.length > 0)
  const treesByBlock = new Map()
  for (const t of city.decorations.trees) {
    assert.ok(['tree', 'bush'].includes(t.kind))
    assert.ok(t.scale > 0 && t.color.startsWith('#'))
    const block = blocks.get(t.blockId)
    assert.ok(block, 'Baum ohne Block: ' + t.id)
    assert.ok(pointInPolygon(t, block.polygon), 'Baum ausserhalb des Blocks: ' + t.id)
    for (let e = 0; e < block.edges.length; e++) {
      const road = roads.get(block.edgeRoadIds[e])
      const d = distancePointToSegment(t, block.edges[e].a, block.edges[e].b).distance
      assert.ok(d >= road.width / 2 + 0.5, 'Baum auf Strasse: ' + t.id)
    }
    if (!treesByBlock.has(t.blockId)) treesByBlock.set(t.blockId, [])
    treesByBlock.get(t.blockId).push(t)
  }
  for (const b of city.buildings) {
    for (const t of treesByBlock.get(b.blockId) || []) {
      assert.equal(pointInPolygon(t, b.footprint), false, 'Baum in Gebaeude: ' + t.id + ' / ' + b.id)
    }
  }
  for (const t of city.decorations.trees) {
    for (const path of city.paths) {
      if (path.blockId !== t.blockId) continue
      assert.ok(minDistancePointToPolyline(t, path.points) >= path.width / 2, 'Baum auf Fussweg: ' + t.id)
    }
    for (const plot of city.plots) {
      if (plot.blockId !== t.blockId || !plot.reservedFor) continue
      assert.equal(pointInPolygon(t, plot.polygon), false, 'Baum auf reserviertem Grundstueck: ' + t.id)
    }
  }
  for (const bench of city.decorations.benches) {
    const block = blocks.get(bench.blockId)
    assert.ok(block && openBlockIds.has(bench.blockId), 'Bank ausserhalb einer Freiflaeche')
    assert.ok(pointInPolygon(bench, block.polygon))
    for (const path of city.paths) {
      if (path.blockId !== bench.blockId) continue
      assert.ok(minDistancePointToPolyline(bench, path.points) >= path.width / 2 + 0.3, 'Bank auf Fussweg: ' + bench.id)
    }
  }
})

test('Grosse Karte: performante Generierung, valide Daten und skalierende Kennzahlen', () => {
  const input = {
    mapSize: 2600, seed: 31337, roadDensity: 0.7, districtCount: 12, buildingCount: 1400,
    averageBuildingHeight: 26, mainRoads: 8, sideRoads: 28, openSpaceShare: 0.15, infrastructureShare: 0.12,
  }
  const t0 = performance.now()
  const city = generateCity(input)
  const elapsed = performance.now() - t0
  assert.ok(elapsed < 15000, 'Generierung zu langsam: ' + Math.round(elapsed) + ' ms')
  assert.equal(city.validation.valid, true)
  assert.equal(city.generationSteps.length, 10)
  assert.ok(city.generationSteps.every(s => s.status === 'ok'))
  assert.equal(city.buildings.length, 1400)
  assert.ok(city.stats.blocks > 250, 'grosse Karte sollte viele Bloecke haben: ' + city.stats.blocks)
  assert.ok(city.stats.roads > 500)
  assert.ok(city.stats.intersections > 250)
  // Die gemeinsame organische Stadtkontur besitzt etwas weniger Freiflaeche
  // als die frueheren Einzel-Cluster; 1400 Baeume belegen weiterhin die
  // deutlich skalierende Begruenung der grossen Karte.
  assert.ok(city.stats.trees > 1400, 'grosse Karte sollte reich begruent sein: ' + city.stats.trees)
  assert.equal(city.districts.length, 12)
  assert.ok(city.stats.openSpaceShare >= input.openSpaceShare - 0.005)
  assert.ok(city.stats.infrastructureShare >= input.infrastructureShare - 0.002)
  assert.ok(Math.abs(city.stats.averageBuildingHeightActual - input.averageBuildingHeight) < 1)
  // Raeumliche Gruppierung: jedes Gebaeude kennt Block und Viertel, jede Freiflaeche ihre Wege
  for (const b of city.buildings) {
    assert.ok(b.blockId && b.districtId && b.districtType)
  }
  // Keine redundanten Objekte: Grundstuecke und Gebaeude 1:1 verknuepft, keine doppelten IDs
  const ids = [
    ...city.blocks.map(b => b.id), ...city.districts.map(d => d.id), ...city.plots.map(p => p.id),
    ...city.buildings.map(b => b.id), ...city.openSpaces.map(o => o.id), ...city.infrastructure.map(i => i.id),
    ...city.paths.map(p => p.id), ...city.decorations.trees.map(t => t.id), ...city.decorations.benches.map(b => b.id),
  ]
  assert.equal(new Set(ids).size, ids.length, 'IDs muessen eindeutig sein')
  assert.equal(city.plots.filter(p => p.buildingId).length, city.buildings.length)
  assert.equal(city.plots.filter(p => p.reservedFor).length, city.stats.plotsReserved)
  // Reproduzierbar auch bei grosser Karte
  const again = generateCity(input)
  assert.equal(again.signature, city.signature)
})

test('Robustheit: Parameter-Grenzen, Rampen ohne Ueberschneidung, keine leeren urbanen Bloecke/Viertel', () => {
  // Kleine Spaltenzahlen (Doku-Grenzen) muessen ein valides Netz liefern.
  for (const combo of [{ mainRoads: 3, sideRoads: 4 }, { mainRoads: 4, sideRoads: 4 }, { mainRoads: 3, sideRoads: 4, mapSize: 700 }]) {
    for (let seed = 1; seed <= 6; seed++) {
      const c = generateCity({ ...combo, seed })
      assert.equal(c.validation.valid, true, 'ungueltiges Netz fuer ' + JSON.stringify(combo) + ' Seed ' + seed)
    }
  }
  // Rampen-Oberstrassen duerfen sich auf Ebene 1 nicht kreuzen (fruehere Problem-Seeds).
  for (const seed of [23, 27, 55, 56, 75, 108, 116]) {
    const c = generateCity({ seed })
    assert.equal(c.rampSites.length, 2, 'Seed ' + seed + ': zwei Rampen erwartet')
    const [a, b] = c.rampSites
    const upperDistance = segmentDistance(a.lowStart, a.upperEnd, b.lowStart, b.upperEnd)
    assert.ok(upperDistance >= 12, 'Seed ' + seed + ': obere Strassen zu nah (' + upperDistance.toFixed(2) + ' m)')
    assert.equal(polygonsOverlap(a.footprint, b.footprint), false, 'Seed ' + seed + ': Rampenflaechen ueberlappen')
    assert.ok(segmentDistance(a.lowStart, a.upperEnd, b.lowStart, b.lowEnd) >= 10)
  }
  // Jeder urbane Block hat Grundstuecke, jedes Nicht-Park-Viertel Gebaeude, jeder Parkblock Fusswege.
  for (const input of [{}, { variant: 'metropolis' }, { variant: 'gardenCity' }, { variant: 'industryHub' }, { districtCount: 16, mapSize: 2200, buildingCount: 1200 }]) {
    const c = generateCity(input)
    const plotsByBlock = new Map()
    for (const pl of c.plots) plotsByBlock.set(pl.blockId, (plotsByBlock.get(pl.blockId) || 0) + 1)
    for (const block of c.blocks) {
      if (block.usage === 'urban') assert.ok(plotsByBlock.get(block.id) > 0, 'urbaner Block ohne Grundstuecke: ' + block.id)
      if (block.districtType === 'park') assert.ok(c.paths.some(p => p.blockId === block.id), 'Parkblock ohne Fussweg: ' + block.id)
    }
    for (const d of c.districts) {
      if (d.type === 'park') continue
      assert.ok(c.buildings.some(b => b.districtId === d.id), 'Viertel ohne Gebaeude: ' + d.type + ' ' + d.name)
    }
  }
  // Anteilsgrenzen: hohe Ziele werden erreicht, niedrige Ziele loesen eine Warnung aus.
  const high = generateCity({ mapSize: 4000, districtCount: 16, openSpaceShare: 0.45, infrastructureShare: 0.35, buildingCount: 3200 })
  assert.ok(high.stats.openSpaceShare >= 0.44, 'openSpaceShare 45 % nicht erreicht: ' + high.stats.openSpaceShare)
  assert.ok(high.stats.infrastructureShare >= 0.34, 'infrastructureShare 35 % nicht erreicht: ' + high.stats.infrastructureShare)
  assert.equal(high.validation.valid, true)
  // Referenzstadt mit Parkviertel, damit das niedrige Ziel nachweisbar ueberschritten wird.
  const low = generateCity({ openSpaceShare: 0.04, seed: 1 })
  assert.ok(low.stats.openSpaceShare > 0.05)
  assert.ok(low.warnings.some(w => w.includes('Freiflächenanteil')), 'Warnung bei ueberschrittenem Freiflaechenziel fehlt')
  // Ausrichtung variiert auch innerhalb eines Blocks.
  const anglesByBlock = new Map()
  for (const b of defaultCity.buildings) {
    if (!anglesByBlock.has(b.blockId)) anglesByBlock.set(b.blockId, new Set())
    anglesByBlock.get(b.blockId).add(Math.round(b.angle * 1000))
  }
  const mixedBlocks = [...anglesByBlock.values()].filter(set => set.size > 1).length
  assert.ok(mixedBlocks > 0, 'keine Ausrichtungsvariation innerhalb von Bloecken')
})
