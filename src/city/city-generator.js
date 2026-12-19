// Organic City Generator: orchestriert die zehn Generierungsschritte und
// liefert ein vollstaendiges, deterministisches Stadtdatenmodell auf Basis
// des Phase-2-Road-Network-Systems. Keine Three.js-/DOM-/Legacy-Abhaengigkeit.
import { resolveCityParameters, CITY_VARIANTS, deriveSeed, describeCityParameters } from './city-parameters.js'
import { createRng } from '../core/rng.js'
import {
  generateOrganicRoadNetwork,
  summarizeLayout,
  ROAD_STYLE_LIST,
} from './organic-road-generator.js'
import {
  extractBlocks,
  generateBlockPlots,
  edgeClearancesForBlock,
} from './block-generator.js'
import {
  assignDistricts,
  DISTRICT_PROFILES,
} from './district-generator.js'
import {
  planOpenSpaceBlocks,
  planInfrastructure,
  materializeOpenSpaces,
} from './site-planner.js'
import { placeBuildings } from './building-generator.js'
import { generateDecorations } from './decoration-generator.js'
import {
  clamp,
  dist,
} from './geometry.js'

const now = () => (typeof performance !== 'undefined' ? performance.now() : Date.now())

function mkRng(seed) {
  const r = createRng(seed)
  return () => r.next()
}

function roundMs(v) {
  return Math.round(v * 10) / 10
}

function fnv1a(text, hash = 0x811c9dc5) {
  let h = hash >>> 0
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i)
    h = Math.imul(h, 16777619) >>> 0
  }
  return h >>> 0
}

function hexSignature(hash) {
  return 'city-' + (hash >>> 0).toString(16).padStart(8, '0')
}

export const GENERATION_STEP_LABELS = Object.freeze({
  structure: 'Grundstruktur der Stadt festlegen',
  mainAxes: 'Hauptverkehrsachsen generieren',
  sideStreets: 'Nebenstraßen generieren',
  intersections: 'Kreuzungen erzeugen',
  validation: 'Straßennetz validieren',
  blocks: 'Stadtblöcke aus dem Straßennetz ableiten',
  districts: 'Stadtviertel zuweisen',
  buildings: 'Gebäude platzieren',
  sites: 'Freiflächen und Infrastruktur ergänzen',
  decorations: 'Dekoration platzieren',
})

export const GENERATION_STEP_ORDER = Object.freeze([
  'structure', 'mainAxes', 'sideStreets', 'intersections', 'validation',
  'blocks', 'districts', 'buildings', 'sites', 'decorations',
])

export function generateCity(input = {}) {
  const params = resolveCityParameters(input)
  const variantKey = input && typeof input === 'object' && input.variant && CITY_VARIANTS[input.variant]
    ? input.variant
    : null
  const variantDef = variantKey ? CITY_VARIANTS[variantKey] : null
  const seed = params.seed
  const tStart = now()
  const steps = []
  const warnings = []

  const pushStep = (key, summary, durationMs, status = 'ok') => {
    const step = { step: steps.length + 1, key, label: GENERATION_STEP_LABELS[key], summary, status, durationMs: roundMs(durationMs) }
    steps.push(step)
    return step
  }

  // Schritte 1-5: Strassennetz (Grundstruktur, Hauptachsen, Nebenstrassen,
  // Kreuzungen/Rampen, Validierung).
  const stepKeys = ['structure', 'mainAxes', 'sideStreets', 'intersections', 'validation']
  let stepCursor = 0
  const roadResult = generateOrganicRoadNetwork(params, {
    onStep(info) {
      const key = stepKeys[stepCursor++]
      if (key === 'validation' && info.valid === false) {
        pushStep(key, info.summary, info.durationMs, 'failed')
      } else {
        pushStep(key, info.summary, info.durationMs)
      }
    },
  })
  if (!roadResult.validation.valid) {
    const first = roadResult.validation.errors.slice(0, 5).map(e => '[' + e.code + '] ' + e.message).join(' | ')
    const err = new Error('Stadtgenerierung abgebrochen: Strassennetz ungueltig (' + roadResult.validation.errors.length + ' Fehler): ' + first)
    err.validation = roadResult.validation
    throw err
  }
  const net = roadResult.network
  const layout = roadResult.layout
  if (layout.mainCount !== params.mainRoads || layout.sideCount !== params.sideRoads) {
    warnings.push('Spaltenzahl angepasst: ' + layout.mainCount + ' Hauptachsen und ' + layout.sideCount + ' Nebenachsen statt ' +
      params.mainRoads + '/' + params.sideRoads + ' (Kartengroesse ' + params.mapSize + ' m).')
  }
  const roadsById = new Map(net.getAllRoads().map(r => [r.id, r]))
  const styleByRoadId = roadResult.roadStyles.styleByRoadId
  const intersections = roadResult.intersections

  // Schritt 6: Bloecke aus dem tatsaechlichen Strassennetz ableiten.
  let t = now()
  const blockResult = extractBlocks(net)
  const blocks = blockResult.blocks
  for (const block of blocks) {
    block.edgeClearances = edgeClearancesForBlock(block, { roadsById, styleByRoadId, setback: 1.5 })
  }
  const shapeCounts = { smallRect: 0, largeRect: 0, irregular: 0 }
  for (const b of blocks) shapeCounts[b.shape] = (shapeCounts[b.shape] || 0) + 1
  pushStep('blocks', blocks.length + ' Blöcke (' + shapeCounts.smallRect + ' kleine Rechtecke, ' + shapeCounts.largeRect +
    ' große Rechtecke, ' + shapeCounts.irregular + ' unregelmäßig)', now() - t)

  // Schritt 7: Stadtviertel zuweisen.
  t = now()
  const districtResult = assignDistricts(blocks, params, mkRng(deriveSeed(seed, 'districts')), { center: layout.center })
  const districts = districtResult.districts
  const districtTypeCounts = {}
  for (const d of districts) districtTypeCounts[d.type] = (districtTypeCounts[d.type] || 0) + 1
  pushStep('districts', districts.length + ' Viertel (' + Object.entries(districtTypeCounts).map(([k, v]) => v + '× ' + DISTRICT_PROFILES[k].label).join(', ') + ')', now() - t)

  // Vorab-Reservierung von Freiflaechen und Infrastruktur (vor Gebaeuden).
  const roundaboutsNearCenter = intersections
    .filter(ix => ix.type === 'roundabout')
    .sort((a, b) => (dist(a, layout.center) - dist(b, layout.center)) || (a.id < b.id ? -1 : 1))
  const hubCircles = roundaboutsNearCenter.slice(0, 2).map(ix => ({
    id: ix.id,
    x: ix.x,
    z: ix.z,
    radius: ix.radius + 2.0,
  }))
  const clearanceCircles = [
    ...intersections.map(ix => ({ x: ix.x, z: ix.z, radius: ix.radius })),
    ...hubCircles.map(h => ({ x: h.x, z: h.z, radius: h.radius + 0.55 })),
  ]
  const plotCache = new Map()
  const getPlots = (block, district) => {
    if (plotCache.has(block.id)) return plotCache.get(block.id)
    const d = district || block.district
    const type = d ? d.type : (block.districtType || 'residential')
    const profile = DISTRICT_PROFILES[type] || DISTRICT_PROFILES.residential
    const plotRng = mkRng(deriveSeed(seed, 'plots:' + block.id))
    const plots = generateBlockPlots(block, {
      roadsById,
      styleByRoadId,
      edgeClearances: block.edgeClearances,
      setback: 1.5,
      widthScale: profile.plotWidthScale || 1,
      depthScale: profile.plotDepthScale || 1,
      plotGap: 2.2 * (profile.plotGapScale || 1),
      rowGap: 2.4 * (profile.plotGapScale || 1),
      largePlotChance: profile.largePlotChance ?? 0.14,
      clearanceCircles,
      rng: plotRng,
    })
    plotCache.set(block.id, plots)
    return plots
  }

  const openPlan = planOpenSpaceBlocks(blocks, districts, params, mkRng(deriveSeed(seed, 'open-space')), {
    center: layout.center,
    outerRadius: layout.outerRadius,
  })
  const infraPlan = planInfrastructure({
    blocks,
    districts,
    openBlockIds: openPlan.openBlockIds,
    params,
    totalBlockArea: openPlan.totalBlockArea,
    roadResult,
    getPlots,
    rng: mkRng(deriveSeed(seed, 'infrastructure')),
    center: layout.center,
  })

  // Schritt 8: Grundstuecke reservieren und Gebaeude platzieren.
  t = now()
  const plotsByBlock = new Map()
  for (const block of blocks) {
    if (openPlan.openBlockIds.has(block.id)) continue
    plotsByBlock.set(block.id, getPlots(block))
  }
  const buildingResult = placeBuildings({
    blocks,
    plotsByBlock,
    params,
    rng: mkRng(deriveSeed(seed, 'buildings')),
  })
  const buildings = buildingResult.buildings
  if (buildingResult.placed < params.buildingCount) {
    warnings.push('Gebäudeanzahl begrenzt: ' + buildingResult.placed + ' von ' + params.buildingCount +
      ' angefragten Gebäuden platziert (verfügbare Grundstücke: ' + buildingResult.capacity + ').')
  }
  pushStep('buildings', buildingResult.placed + ' Gebäude platziert (angefragt ' + params.buildingCount +
    ', Grundstücke ' + buildingResult.capacity + '); vorab reserviert: ' + openPlan.openSpaces.length +
    ' Freiflächen, ' + infraPlan.infrastructure.length + ' Infrastrukturstandorte', now() - t)

  // Schritt 9: Freiflaechen und Infrastruktur materialisieren (Fusswege).
  t = now()
  const openResult = materializeOpenSpaces(openPlan.openSpaces, blocks, districts, mkRng(deriveSeed(seed, 'open-paths')))
  const openSpacesInternal = openResult.openSpaces
  const paths = openResult.paths
  const infrastructure = infraPlan.infrastructure
  const openSpaceArea = openSpacesInternal.reduce((s, o) => s + o.area, 0)
  const totalBlockArea = openPlan.totalBlockArea
  const openSpaceShare = totalBlockArea > 0 ? openSpaceArea / totalBlockArea : 0
  const infraBlockShare = totalBlockArea > 0 ? infraPlan.reservedArea / totalBlockArea : 0
  if (openSpaceShare > params.openSpaceShare + 0.05) {
    warnings.push('Freiflächenanteil ' + (openSpaceShare * 100).toFixed(1) + '% liegt über dem Zielwert ' +
      (params.openSpaceShare * 100).toFixed(1) + '% (Parkviertel und Zentralplatz sind Pflicht).')
  } else if (openSpaceShare < params.openSpaceShare - 0.01) {
    warnings.push('Freiflächenanteil ' + (openSpaceShare * 100).toFixed(1) + '% bleibt unter dem Zielwert ' +
      (params.openSpaceShare * 100).toFixed(1) + '% (zu wenige freie Blöcke).')
  }
  if (infraBlockShare < params.infrastructureShare - 0.01) {
    warnings.push('Infrastrukturanteil ' + (infraBlockShare * 100).toFixed(1) + '% bleibt unter dem Zielwert ' +
      (params.infrastructureShare * 100).toFixed(1) + '% (jedes Viertel behält mindestens einen bebaubaren Block).')
  } else if (infraBlockShare > params.infrastructureShare + 0.05) {
    warnings.push('Infrastrukturanteil ' + (infraBlockShare * 100).toFixed(1) + '% liegt über dem Zielwert ' +
      (params.infrastructureShare * 100).toFixed(1) + '% (Pflichtarten und ganze Blöcke).')
  }
  pushStep('sites', openSpacesInternal.length + ' Freiflächen (' + (openSpaceShare * 100).toFixed(1) + '% der Blockfläche), ' +
    infrastructure.length + ' Infrastrukturflächen (' + (infraBlockShare * 100).toFixed(1) + '% der Blockfläche, davon ' +
    infraPlan.structuralSites.length + ' strukturell), ' + paths.length + ' Fußwege', now() - t)

  // Schritt 10: Dekoration.
  t = now()
  const decorations = generateDecorations({
    blocks,
    openSpaces: openSpacesInternal,
    buildings,
    plotsByBlock,
    params,
    rng: mkRng(deriveSeed(seed, 'decorations')),
  })
  pushStep('decorations', decorations.counts.trees + ' Bäume, ' + decorations.counts.bushes + ' Büsche, ' + decorations.counts.benches + ' Bänke', now() - t)

  // Blocknutzung und Referenzen fuer die Ausgabe aufraeumen.
  const openById = new Map(openPlan.openSpaces.map(o => [o.blockId, o.id]))
  const infraByBlock = new Map()
  for (const entry of infraPlan.blockSites) {
    if (entry.blockId) {
      if (!infraByBlock.has(entry.blockId)) infraByBlock.set(entry.blockId, [])
      infraByBlock.get(entry.blockId).push(entry.id)
    }
  }
  const buildingCountByBlock = new Map()
  for (const b of buildings) buildingCountByBlock.set(b.blockId, (buildingCountByBlock.get(b.blockId) || 0) + 1)
  for (const block of blocks) {
    delete block.district
    if (openPlan.openBlockIds.has(block.id)) {
      block.usage = 'openSpace'
      block.openSpaceId = openById.get(block.id) || null
    } else if (infraPlan.reservedBlockIds.has(block.id)) {
      block.usage = 'infrastructure'
      block.infrastructureIds = infraByBlock.get(block.id) || []
    } else {
      block.usage = 'urban'
    }
    block.buildingCount = buildingCountByBlock.get(block.id) || 0
  }
  // Pfade nicht doppelt in Freiflaechen und globaler Liste halten.
  const openSpaces = openSpacesInternal.map(space => {
    const { paths: spacePaths, ...rest } = space
    return { ...rest, pathIds: spacePaths.map(p => p.id) }
  })
  const allPlots = []
  for (const block of blocks) {
    const plots = plotCache.get(block.id)
    if (!plots) continue
    for (const plot of plots) allPlots.push(plot)
  }

  // Kennzahlen
  const netStats = net.getStats()
  const buildingTypes = {}
  const buildingShapes = {}
  const buildingsByDistrictType = {}
  let heightSum = 0
  for (const b of buildings) {
    buildingTypes[b.type] = (buildingTypes[b.type] || 0) + 1
    buildingShapes[b.shape] = (buildingShapes[b.shape] || 0) + 1
    buildingsByDistrictType[b.districtType] = (buildingsByDistrictType[b.districtType] || 0) + 1
    heightSum += b.height
  }
  const roadTypes = {}
  for (const road of net.getAllRoads()) roadTypes[road.type] = (roadTypes[road.type] || 0) + 1
  const laneTypes = {}
  for (const lane of net.getAllLanes()) laneTypes[lane.type] = (laneTypes[lane.type] || 0) + 1
  const infrastructureKinds = {}
  for (const entry of infrastructure) infrastructureKinds[entry.kind] = (infrastructureKinds[entry.kind] || 0) + 1
  const reservedPlots = allPlots.filter(p => p.reservedFor).length
  const stats = {
    nodes: netStats.nodes,
    roads: netStats.roads,
    lanes: netStats.lanes,
    roadLanes: netStats.roadLanes,
    internalLanes: netStats.internalLanes,
    connections: netStats.connections,
    intersections: netStats.intersections,
    layerConnections: netStats.layerConnections,
    blocks: blocks.length,
    blocksByShape: shapeCounts,
    districts: districts.length,
    plots: allPlots.length,
    plotsReserved: reservedPlots,
    plotsWithBuildings: buildings.length,
    plotsAvailable: buildingResult.capacity,
    buildings: buildings.length,
    buildingsRequested: params.buildingCount,
    buildingsByDistrictType,
    averageBuildingHeightRequested: params.averageBuildingHeight,
    averageBuildingHeightActual: buildings.length ? Math.round((heightSum / buildings.length) * 100) / 100 : 0,
    openSpaces: openSpaces.length,
    openSpaceArea: Math.round(openSpaceArea),
    openSpaceShare: Math.round(openSpaceShare * 1000) / 1000,
    infrastructure: infrastructure.length,
    infrastructureBlockSites: infraPlan.blockSites.length,
    infrastructureStructural: infraPlan.structuralSites.length,
    infrastructureBlockArea: Math.round(infraPlan.reservedArea),
    infrastructureShare: Math.round(infraBlockShare * 1000) / 1000,
    infrastructureStructuralArea: Math.round(infraPlan.structuralArea),
    paths: paths.length,
    trees: decorations.counts.trees,
    bushes: decorations.counts.bushes,
    benches: decorations.counts.benches,
    ramps: roadResult.rampSites.length,
    parkingGarages: roadResult.parkingGarages.length,
    parkingSpots: roadResult.parkingSpots.length,
    parkingRamps: roadResult.parkingRamps.length,
    parkingLevels: [...new Set(roadResult.parkingSpots.map(s => s.level))].sort((a, b) => a - b),
    totalBlockArea: Math.round(totalBlockArea),
    generationMs: 0,
  }

  const features = {
    roadTypes,
    laneTypes,
    roadStyles: ROAD_STYLE_LIST.map(s => s.key),
    intersectionTypes: roadResult.features.intersectionTypeCounts,
    districtTypes: districtTypeCounts,
    buildingTypes,
    buildingShapes,
    blockShapes: shapeCounts,
    infrastructureKinds,
    layers: roadResult.layers.map(l => l.layer),
    rampLayerConnections: roadResult.features.rampLayerConnections,
    parkingLayerConnections: roadResult.features.layerConnections - roadResult.features.rampLayerConnections,
    columns: layout.columnCount,
    rings: layout.ringCount,
    beltRingLevel: layout.beltRingLevel,
    mainAxes: layout.mainCount,
    sideAxes: layout.sideCount,
    roundabouts: roadResult.features.roundabouts,
    largeIntersections: roadResult.features.largeIntersections,
    turnIntersections: roadResult.features.turnIntersections,
    rampSites: roadResult.features.rampSites,
    parkingGarages: roadResult.features.parkingGarages,
    parkingSpots: roadResult.features.parkingSpots,
    garageRamps: roadResult.features.garageRamps,
    totalLayerConnections: roadResult.features.layerConnections,
    accessStubs: roadResult.features.accessStubs,
    extensions: roadResult.features.extensions,
  }

  if (steps.length !== GENERATION_STEP_ORDER.length) {
    throw new Error('Interne Schrittfolge unvollstaendig: ' + steps.length + ' statt ' + GENERATION_STEP_ORDER.length)
  }
  steps.forEach((s, i) => {
    if (s.key !== GENERATION_STEP_ORDER[i]) throw new Error('Schrittfolge verletzt: ' + s.key + ' an Position ' + (i + 1))
  })

  const generationMs = roundMs(now() - tStart)
  stats.generationMs = generationMs

  const city = {
    id: variantKey ? 'organic-city-' + variantKey : 'organic-city',
    name: variantDef ? variantDef.label : 'Organische Stadt',
    description: variantDef ? variantDef.description : describeCityParameters(params),
    variant: variantKey,
    params,
    layout: summarizeLayout(layout),
    network: net,
    validation: roadResult.validation,
    roadStyles: roadResult.roadStyles,
    intersections,
    layers: roadResult.layers,
    rampSites: roadResult.rampSites,
    parkingGarages: roadResult.parkingGarages,
    parkingSpots: roadResult.parkingSpots,
    parkingRamps: roadResult.parkingRamps,
    parkingStructures: roadResult.parkingStructures,
    parkingCollisionAreas: roadResult.parkingCollisionAreas,
    blocks,
    districts,
    plots: allPlots,
    buildings,
    openSpaces,
    infrastructure,
    paths,
    decorations: { trees: decorations.trees, benches: decorations.benches },
    features,
    stats,
    warnings,
    generationSteps: steps,
    signature: '',
  }
  city.signature = computeCitySignature(city)
  return city
}

// Deterministische Signatur ueber alle inhaltlichen Stadtdaten (ohne Timings).
export function computeCitySignature(city) {
  let h = 0x811c9dc5
  const feed = value => {
    h = fnv1a(JSON.stringify(value), h)
  }
  // Alle Gleitkommawerte gerundet einspeisen, damit die Signatur nicht von
  // den letzten Bits der Trigonometrie-Funktionen der JS-Engine abhaengt
  // (Node und Browser liefern fuer denselben Seed dieselbe Signatur).
  const r2 = v => Math.round(v * 100) / 100
  const r3 = v => Math.round(v * 1000) / 1000
  const layout = city.layout || {}
  const layoutSafe = {
    ...layout,
    ...(layout.center ? { center: { x: r2(layout.center.x), z: r2(layout.center.z) } } : {}),
    ...(Number.isFinite(layout.innerRadius) ? { innerRadius: r2(layout.innerRadius) } : {}),
    ...(Number.isFinite(layout.outerRadius) ? { outerRadius: r2(layout.outerRadius) } : {}),
    ...(Array.isArray(layout.ringBaseRadii) ? { ringBaseRadii: layout.ringBaseRadii.map(r2) } : {}),
  }
  feed(city.params)
  feed(layoutSafe)
  feed(city.blocks.map(b => [b.id, b.shape, r2(b.area), b.districtId, b.usage, r2(b.centroid.x), r2(b.centroid.z)]))
  feed(city.districts.map(d => [d.id, d.type, d.name, d.blockIds]))
  feed(city.network.getAllRoads().map(r => [r.id, r.name, r.type, r.width, r.laneCount, r.layer, r2(r.start.x), r2(r.start.z), r2(r.end.x), r2(r.end.z)]))
  feed(city.intersections.map(ix => [ix.id, ix.type, r2(ix.radius)]))
  feed((city.parkingGarages || []).map(g => [g.id, g.kind, g.levels, r2(g.center.x), r2(g.center.z), g.spots.length, g.ramps.length]))
  feed((city.parkingSpots || []).map(sp => [sp.id, sp.garageId, sp.level, r2(sp.x), r2(sp.z), r2(sp.s)]))
  feed(city.plots.map(p => [p.id, p.kind, Math.round(p.area * 10) / 10, p.reservedFor, p.buildingId]))
  feed(city.buildings.map(b => [b.id, b.blockId, b.type, b.shape, b.height, Math.round(b.width * 10) / 10, Math.round(b.depth * 10) / 10, r3(b.angle), r2(b.center.x), r2(b.center.z)]))
  feed(city.openSpaces.map(o => [o.id, o.kind, o.blockId, r2(o.area)]))
  feed(city.infrastructure.map(i => [i.id, i.kind, i.blockId || i.intersectionId || i.rampSiteId || null, Math.round(i.area || 0)]))
  feed(city.paths.map(p => [p.id, p.points.map(pt => [Math.round(pt.x * 10) / 10, Math.round(pt.z * 10) / 10])]))
  feed(city.decorations.trees.map(t => [t.kind, r2(t.x), r2(t.z), r2(t.scale), t.color]))
  feed(city.decorations.benches.map(b => [r2(b.x), r2(b.z), r3(b.angle)]))
  return hexSignature(h)
}

// Kompakte textuelle Zusammenfassung fuer Konsole/Debug.
export function describeCity(city) {
  const s = city.stats
  return city.name + ' (' + city.id + ', Signatur ' + city.signature + '): ' + s.blocks + ' Bloecke, ' + s.districts + ' Viertel, ' +
    s.buildings + ' Gebaeude, ' + s.roads + ' Strassen, ' + s.intersections + ' Kreuzungen, ' +
    s.openSpaces + ' Freiflaechen, ' + s.infrastructure + ' Infrastrukturflaechen, ' +
    s.trees + ' Baeume.'
}

export { clamp }
