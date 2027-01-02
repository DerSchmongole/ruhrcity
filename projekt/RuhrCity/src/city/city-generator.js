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
  countOpenSpaceComponents,
  OPEN_SPACE_LABELS,
} from './site-planner.js'
import { placeBuildings } from './building-generator.js'
import { applyBlockTransitions } from './district-planner.js'
import { generateDecorations } from './decoration-generator.js'
import {
  clamp,
  dist,
  pointInPolygon,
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

// WP2-2F: stabile Block-/Siedlungsplanung bei lokaler Strassenverlagerung.
// Die alte Blockaufteilung bleibt als Planungsgrundlage fuer alle unberuehrten
// Bloecke erhalten; nur die tatsaechlich geteilten/verschmolzenen Bloecke
// werden in der Ausgabe auf die neue Geometrie abgebildet.
function cloneDistrictsForPlanning(districts) {
  return districts.map(d => ({
    ...d,
    centroid: d.centroid ? { ...d.centroid } : d.centroid,
    blockIds: [],
    blockCount: 0,
    area: 0,
  }))
}

function prepareBlockLayer(blocks, districts, ctx) {
  const {
    roadsById, styleByRoadId, plannedByNodeKey, params, macroCenter,
    primaryClusterIndex, fallbackCenter,
  } = ctx
  for (const block of blocks) {
    block.edgeClearances = edgeClearancesForBlock(block, { roadsById, styleByRoadId, setback: 1.5 })
  }
  for (const d of districts) {
    d.blockIds = []
    d.blockCount = 0
    d.area = 0
  }
  let unmatchedBlocks = 0
  for (const block of blocks) {
    const key = block.nodeIds.slice().sort().join(',')
    const pb = plannedByNodeKey.get(key) || null
    let district = pb ? districts[pb.districtIndex] : null
    if (!district) {
      let best = districts.find(d => Array.isArray(d.regionPolygon) && pointInPolygon(block.centroid, d.regionPolygon)) || null
      if (!best) {
        let bestD = Infinity
        for (const d of districts) {
          const dd = dist(block.centroid, d.centroid)
          if (dd < bestD) { bestD = dd; best = d }
        }
      }
      district = best
      unmatchedBlocks++
    }
    block.plannedBlockId = pb ? pb.faceId : null
    block.clusterIndex = district ? district.clusterIndex : 0
    block.district = district || null
    block.districtId = district ? district.id : null
    block.districtType = district ? district.type : null
    block.districtIndex = district ? district.index : null
    if (district) {
      district.blockIds.push(block.id)
      district.blockCount++
      district.area += block.area
    }
  }
  for (const d of districts) {
    let sx = 0
    let sz = 0
    let sa = 0
    for (const block of blocks) {
      if (block.districtId !== d.id) continue
      sx += block.centroid.x * block.area
      sz += block.centroid.z * block.area
      sa += block.area
    }
    if (sa > 0) d.centroid = { x: sx / sa, z: sz / sa }
    d.area = Math.round(d.area)
    d.centerDistance = Math.round(dist(d.centroid, macroCenter) * 10) / 10
  }
  applyBlockTransitions(blocks, districts, params)
  let centerBlock = null
  for (const block of blocks) {
    if (primaryClusterIndex >= 0 && block.clusterIndex !== primaryClusterIndex) continue
    if (!centerBlock || dist(block.centroid, macroCenter) < dist(centerBlock.centroid, macroCenter)) centerBlock = block
  }
  if (!centerBlock && blocks.length) {
    centerBlock = blocks.reduce((best, b) => (!best || dist(b.centroid, macroCenter) < dist(best.centroid, macroCenter) ? b : best), null)
  }
  const center = centerBlock ? { ...centerBlock.centroid } : null
  const refCenter = center || fallbackCenter
  let outerRadius = 0
  for (const block of blocks) {
    for (const p of block.polygon) outerRadius = Math.max(outerRadius, dist(block.centroid, p) + dist(block.centroid, refCenter))
  }
  return { unmatchedBlocks, centerBlock, center, outerRadius }
}

function blockNodeKey(block) {
  return block.nodeIds.slice().sort().join(',')
}

export function buildRelocationBlockMap(oldBlocks, newBlocks) {
  const oldByKey = new Map(oldBlocks.map(block => [blockNodeKey(block), block]))
  const newByKey = new Map(newBlocks.map(block => [blockNodeKey(block), block]))
  const oldToNew = new Map()
  const newToOld = new Map()
  const matchedOld = new Set()
  const matchedNew = new Set()
  // 1:1 unveraenderte Bloecke zuerst.
  for (const oldBlock of oldBlocks) {
    const next = newByKey.get(blockNodeKey(oldBlock))
    if (!next || matchedNew.has(next)) continue
    oldToNew.set(oldBlock.id, next)
    newToOld.set(next, [oldBlock])
    matchedOld.add(oldBlock)
    matchedNew.add(next)
  }
  const remainingOld = oldBlocks.filter(block => !matchedOld.has(block)).sort((a, b) => a.index - b.index)
  const remainingNew = newBlocks.filter(block => !matchedNew.has(block)).sort((a, b) => String(a.id).localeCompare(String(b.id)))
  // Teilung: ein alter Block enthaelt mehrere neue Bloecke.
  for (const oldBlock of remainingOld) {
    if (matchedOld.has(oldBlock)) continue
    const oldNodes = new Set(oldBlock.nodeIds)
    const children = remainingNew.filter(next => !matchedNew.has(next) &&
      next.nodeIds.every(id => oldNodes.has(id)) && pointInPolygon(next.centroid, oldBlock.polygon))
    if (children.length < 2) continue
    const areaSum = children.reduce((sum, child) => sum + child.area, 0)
    if (Math.abs(areaSum - oldBlock.area) > Math.max(1, oldBlock.area * 0.005)) continue
    children.sort((a, b) => (b.area - a.area) || (a.centroid.x - b.centroid.x) || (a.centroid.z - b.centroid.z))
    oldToNew.set(oldBlock.id, children)
    for (const child of children) {
      newToOld.set(child, [oldBlock])
      matchedNew.add(child)
    }
    matchedOld.add(oldBlock)
  }
  // Verschmelzung: ein neuer Block enthaelt mehrere alte Bloecke.
  for (const next of remainingNew) {
    if (matchedNew.has(next)) continue
    const nextNodes = new Set(next.nodeIds)
    const parents = remainingOld.filter(oldBlock => !matchedOld.has(oldBlock) &&
      oldBlock.nodeIds.every(id => nextNodes.has(id)) && pointInPolygon(oldBlock.centroid, next.polygon))
    if (parents.length < 2) continue
    const areaSum = parents.reduce((sum, parent) => sum + parent.area, 0)
    if (Math.abs(areaSum - next.area) > Math.max(1, next.area * 0.005)) continue
    parents.sort((a, b) => a.index - b.index)
    for (const parent of parents) {
      oldToNew.set(parent.id, next)
      matchedOld.add(parent)
    }
    newToOld.set(next, parents)
    matchedNew.add(next)
  }
  if (matchedOld.size !== oldBlocks.length || matchedNew.size !== newBlocks.length) return null
  const maxOldIndex = oldBlocks.reduce((max, block) => Math.max(max, Number.isFinite(block.index) ? block.index : 0), -1)
  let nextBlockIndex = maxOldIndex + 1
  const usedIds = new Set()
  for (const oldBlock of oldBlocks) {
    if (Array.isArray(oldToNew.get(oldBlock.id))) usedIds.add(oldBlock.id)
  }
  for (const next of newBlocks) usedIds.add(next.id)
  const idForNew = new Map()
  for (const oldBlock of [...oldBlocks].sort((a, b) => a.index - b.index)) {
    const mapped = oldToNew.get(oldBlock.id)
    if (Array.isArray(mapped)) {
      mapped.forEach((child, childIndex) => {
        let id = oldBlock.id
        if (childIndex > 0) {
          while (usedIds.has('block-' + nextBlockIndex)) nextBlockIndex++
          id = 'block-' + nextBlockIndex++
          usedIds.add(id)
        }
        idForNew.set(child, id)
      })
    } else if (mapped) {
      const parents = newToOld.get(mapped) || []
      const primary = parents[0] || oldBlock
      if (primary === oldBlock) idForNew.set(mapped, oldBlock.id)
    }
  }
  const outputBlocks = []
  const pushed = new Set()
  for (const oldBlock of [...oldBlocks].sort((a, b) => a.index - b.index)) {
    const mapped = oldToNew.get(oldBlock.id)
    if (!mapped) return null
    const list = Array.isArray(mapped) ? mapped : [mapped]
    for (const next of list) {
      if (pushed.has(next)) continue
      pushed.add(next)
      const id = idForNew.get(next)
      if (!id) return null
      next.id = id
      outputBlocks.push(next)
    }
  }
  if (outputBlocks.length !== newBlocks.length) return null
  outputBlocks.forEach((block, index) => { block.index = index })
  const finalOldToNew = new Map()
  for (const oldBlock of oldBlocks) {
    const mapped = oldToNew.get(oldBlock.id)
    if (!mapped) return null
    const list = Array.isArray(mapped) ? mapped : [mapped]
    finalOldToNew.set(oldBlock.id, list.map(next => next.id))
  }
  return {
    outputBlocks,
    oldToFinal: finalOldToNew,
    splitOldIds: [...oldToNew.entries()].filter(([, value]) => Array.isArray(value)).map(([id]) => id),
    mergedOldIds: [...newToOld.entries()].filter(([, parents]) => parents.length > 1).flatMap(([, parents]) => parents.map(parent => parent.id)),
  }
}

// Eine Stabilisierung mit alten Bloecken ist nur dann zulaessig, wenn keiner
// der geteilten/verschmolzenen Altbloecke bebaubare Inhalte traegt. Sonst
// wuerden Plots/Gebaeude/Infrastruktur auf nicht mehr passende Altblock-IDs
// zeigen; die Stadtplanung wird dann auf den finalen Bloecken wiederholt.
export function relocationAffectsBuiltBlocks(relocationMap, {
  openBlockIds = null,
  plotsByBlock = null,
  buildings = [],
  reservedBlockIds = null,
} = {}) {
  if (!relocationMap) return false
  const affectedOldIds = new Set([
    ...(relocationMap.splitOldIds || []),
    ...(relocationMap.mergedOldIds || []),
  ])
  for (const id of affectedOldIds) {
    if (openBlockIds && openBlockIds.has(id)) continue
    if (plotsByBlock && ((plotsByBlock.get(id) || []).length > 0)) return true
    if (reservedBlockIds && reservedBlockIds.has(id)) return true
    if (buildings.some(building => building.blockId === id)) return true
  }
  return false
}

function mapOpenDraftsForRelocation(drafts, relocationMap) {
  let maxOpenId = 0
  for (const draft of drafts) {
    const match = /^open-(\d+)$/.exec(String(draft.id))
    if (match) maxOpenId = Math.max(maxOpenId, Number(match[1]))
  }
  let nextOpenId = maxOpenId + 1
  const emitted = new Map()
  const usedIds = new Set(drafts.map(draft => draft.id))
  const out = []
  for (const draft of drafts) {
    const targets = relocationMap.oldToFinal.get(draft.blockId) || [draft.blockId]
    for (let i = 0; i < targets.length; i++) {
      const targetId = targets[i]
      if (emitted.has(targetId)) continue
      let id = draft.id
      if (usedIds.has(id) && i > 0) {
        while (usedIds.has('open-' + nextOpenId)) nextOpenId++
        id = 'open-' + nextOpenId++
      }
      usedIds.add(id)
      const mapped = { ...draft, id, blockId: targetId }
      out.push(mapped)
      emitted.set(targetId, id)
    }
  }
  return out
}

export const GENERATION_STEP_LABELS = Object.freeze({
  structure: 'Makroform der Stadt festlegen',
  districts: 'Stadtviertel vor der Straßenplanung festlegen',
  mainAxes: 'Hauptverkehrsachsen und Korridore generieren',
  sideStreets: 'Nebenstraßen aus Viertel- und Blockkanten generieren',
  intersections: 'Kreuzungen erzeugen',
  validation: 'Straßennetz validieren',
  blocks: 'Stadtblöcke aus dem Straßennetz ableiten',
  buildings: 'Gebäude platzieren',
  sites: 'Freiflächen und Infrastruktur ergänzen',
  decorations: 'Dekoration platzieren',
})

export const GENERATION_STEP_ORDER = Object.freeze([
  'structure', 'districts', 'mainAxes', 'sideStreets', 'intersections', 'validation',
  'blocks', 'buildings', 'sites', 'decorations',
])

export function generateCity(input = {}) {
  const params = resolveCityParameters(input)
  const widthMode = input && typeof input === 'object' && input.widthMode !== undefined ? input.widthMode : 'legacy'
  if (widthMode !== 'legacy' && widthMode !== 'strict') {
    throw new TypeError('generateCity: unbekannter widthMode "' + String(widthMode) + '"')
  }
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

  // Schritte 1-6: Makroform, Viertel (vor Strassen), Hauptachsen/Korridore,
  // Nebenstrassen, Kreuzungen/Rampen, Validierung.
  const stepKeys = ['structure', 'districts', 'mainAxes', 'sideStreets', 'intersections', 'validation']
  let stepCursor = 0
  const roadResult = generateOrganicRoadNetwork(params, {
    variantKey,
    widthMode,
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
  const macroCenter = { ...layout.center }
  const roadsById = new Map(net.getAllRoads().map(r => [r.id, r]))
  const styleByRoadId = roadResult.roadStyles.styleByRoadId
  const intersections = roadResult.intersections
  const plannedBlocks = roadResult.plannedBlocks
  const plannedByNodeKey = new Map()
  for (const pb of plannedBlocks) {
    const key = pb.nodeIds.slice().sort().join(',')
    plannedByNodeKey.set(key, pb)
  }

  // Schritt 7: Bloecke aus dem tatsaechlichen Strassennetz ableiten und den
  // vorab geplanten Vierteln/Blöcken zuordnen. Bei der WP2-2F-Armverlagerung
  // bleibt die alte Blockaufteilung Planungsgrundlage fuer alle unberuehrten
  // Bloecke; die Ausgabe verwendet die neue Blockgeometrie.
  let t = now()
  const primaryCore = layout.cores && layout.cores.length ? [...layout.cores].sort((a, b) => a.rank - b.rank)[0] : null
  const primaryClusterIndex = primaryCore ? primaryCore.clusterIndex : -1
  const stability = roadResult.relocationStability || null
  const rawDistricts = roadResult.districts
  const extractedBlocks = extractBlocks(net).blocks
  let blocks = extractedBlocks
  let districts = rawDistricts
  let siteBlocks = blocks
  let siteDistricts = districts
  let relocationMap = null
  let relocationFinalDistricts = null
  let relocationFinalInfo = null
  let sitePlanUsesOldBlocks = false
  let siteCenter = layout.center
  let siteOuterRadius = layout.outerRadius
  const layerContext = {
    roadsById,
    styleByRoadId,
    plannedByNodeKey,
    params,
    macroCenter,
    primaryClusterIndex,
    fallbackCenter: layout.center,
  }
  if (stability && Array.isArray(stability.oldBlocks) && stability.oldBlocks.length) {
    const map = buildRelocationBlockMap(stability.oldBlocks, extractedBlocks)
    if (map) {
      relocationMap = map
      sitePlanUsesOldBlocks = true
      const planningDistricts = cloneDistrictsForPlanning(rawDistricts)
      const finalDistricts = cloneDistrictsForPlanning(rawDistricts)
      const planningInfo = prepareBlockLayer(stability.oldBlocks, planningDistricts, layerContext)
      const finalInfo = prepareBlockLayer(map.outputBlocks, finalDistricts, layerContext)
      relocationFinalDistricts = finalDistricts
      relocationFinalInfo = finalInfo
      siteBlocks = stability.oldBlocks
      siteDistricts = planningDistricts
      blocks = map.outputBlocks
      districts = finalDistricts
      siteCenter = planningInfo.center || layout.center
      siteOuterRadius = planningInfo.outerRadius > 0 ? planningInfo.outerRadius : layout.outerRadius
      layout.macroCenter = macroCenter
      if (finalInfo.center) layout.center = finalInfo.center
      layout.outerRadius = finalInfo.outerRadius > 0 ? finalInfo.outerRadius : layout.outerRadius
      if (finalInfo.unmatchedBlocks > 0) {
        warnings.push('Blockzuordnung: ' + finalInfo.unmatchedBlocks + ' Blöcke konnten nicht exakt einer geplanten Viertelfläche zugeordnet werden.')
      }
    }
  }
  if (!relocationMap) {
    siteBlocks = blocks
    siteDistricts = districts
    const info = prepareBlockLayer(blocks, districts, layerContext)
    siteCenter = info.center || layout.center
    siteOuterRadius = info.outerRadius > 0 ? info.outerRadius : layout.outerRadius
    layout.macroCenter = macroCenter
    if (info.center) layout.center = info.center
    layout.outerRadius = info.outerRadius > 0 ? info.outerRadius : layout.outerRadius
    if (info.unmatchedBlocks > 0) {
      warnings.push('Blockzuordnung: ' + info.unmatchedBlocks + ' Blöcke konnten nicht exakt einer geplanten Viertelfläche zugeordnet werden.')
    }
  }
  const shapeCounts = { smallRect: 0, largeRect: 0, irregular: 0 }
  for (const b of blocks) shapeCounts[b.shape] = (shapeCounts[b.shape] || 0) + 1
  pushStep('blocks', blocks.length + ' Blöcke (' + shapeCounts.smallRect + ' kleine Rechtecke, ' + shapeCounts.largeRect +
    ' große Rechtecke, ' + shapeCounts.irregular + ' unregelmäßig), ' + plannedBlocks.length + ' geplante Blöcke', now() - t)

  // Viertelzusammenfassung (die Viertel selbst wurden vor der Strassenplanung festgelegt).
  const districtTypeCounts = {}
  for (const d of districts) districtTypeCounts[d.type] = (districtTypeCounts[d.type] || 0) + 1

  // Vorab-Reservierung von Freiflaechen und Infrastruktur (vor Gebaeuden).
  // Bei der Armverlagerung werden fuer die Bestandsbloecke die frueheren
  // Kreuzungsradien verwendet, damit deren Grundstuecke unveraendert bleiben.
  const buildSitePlan = (blocksIn, districtsIn, centerIn, outerIn, useOldRadii) => {
    const planningIntersections = relocationMap && useOldRadii && stability && stability.oldIntersectionRadii
      ? intersections.map(ix => {
        const oldRadius = stability.oldIntersectionRadii[ix.nodeId]
        return Number.isFinite(oldRadius) && Math.abs(oldRadius - ix.radius) > 1e-9
          ? { ...ix, radius: oldRadius }
          : ix
      })
      : intersections
    const roundaboutsNearCenter = planningIntersections
      .filter(ix => ix.type === 'roundabout')
      .sort((a, b) => (dist(a, centerIn) - dist(b, centerIn)) || (a.id < b.id ? -1 : 1))
    const hubCircles = roundaboutsNearCenter.slice(0, 2).map(ix => ({
      id: ix.id,
      x: ix.x,
      z: ix.z,
      radius: ix.radius + 2.0,
    }))
    const clearanceCircles = [
      ...planningIntersections.map(ix => ({ x: ix.x, z: ix.z, radius: ix.radius })),
      ...hubCircles.map(h => ({ x: h.x, z: h.z, radius: h.radius + 0.55 })),
    ]
    const plotCache = new Map()
    const getPlots = (block, district) => {
      if (plotCache.has(block.id)) return plotCache.get(block.id)
      const d = district || block.district
      const type = d ? d.type : (block.districtType || 'residential')
      const profile = DISTRICT_PROFILES[type] || DISTRICT_PROFILES.residential
      const plotRng = mkRng(deriveSeed(seed, 'plots:' + block.id))
      const localWidthScale = block.transitionLocal?.plotWidthScale ?? (profile.plotWidthScale || 1)
      const localDepthScale = block.transitionLocal?.plotDepthScale ?? (profile.plotDepthScale || 1)
      const plots = generateBlockPlots(block, {
        roadsById,
        styleByRoadId,
        edgeClearances: block.edgeClearances,
        setback: 1.5,
        widthScale: localWidthScale * 0.70,
        depthScale: localDepthScale * 0.68,
        plotGap: 2.2 * (profile.plotGapScale || 1) * 0.52,
        rowGap: 2.4 * (profile.plotGapScale || 1) * 0.52,
        largePlotChance: profile.largePlotChance ?? 0.14,
        clearanceCircles,
        rng: plotRng,
      })
      plotCache.set(block.id, plots)
      return plots
    }

    const openPlan = planOpenSpaceBlocks(blocksIn, districtsIn, params, mkRng(deriveSeed(seed, 'open-space')), {
      center: centerIn,
      outerRadius: outerIn,
    })
    // Nicht bebaubare Reststreifen (z. B. sehr schmale Grenzbloecke) werden als
    // schmale Gruenflaeche reserviert, damit kein urbaner Block ohne Grundstueck bleibt.
    for (const block of blocksIn) {
      if (openPlan.openBlockIds.has(block.id)) continue
      if (getPlots(block).length > 0) continue
      openPlan.openBlockIds.add(block.id)
      openPlan.openSpaces.push({
        id: 'open-' + openPlan.openSpaces.length,
        kind: 'green',
        label: OPEN_SPACE_LABELS.green,
        blockId: block.id,
        residualGreen: true,
      })
      openPlan.openArea += block.area
    }
    // Je Nicht-Park-Viertel einen bebaubaren Block fuer Gebaeude sichern.
    const protectedBlockIds = new Set()
    const isBuildablePlot = p => !p.reservedFor && p.area >= 16 && Math.min(p.width, p.depth) >= 4.5
    for (const district of districtsIn) {
      if (district.type === 'park') continue
      let best = null
      for (const block of blocksIn) {
        if (block.districtId !== district.id || openPlan.openBlockIds.has(block.id)) continue
        const usable = getPlots(block).filter(isBuildablePlot)
        if (!usable.length) continue
        const usableArea = usable.reduce((sum, p) => sum + p.area, 0)
        const score = usable.length * 1000 + usableArea
        if (!best || score > best.score) best = { block, score }
      }
      if (best) protectedBlockIds.add(best.block.id)
    }
    const infraPlan = planInfrastructure({
      blocks: blocksIn,
      districts: districtsIn,
      openBlockIds: openPlan.openBlockIds,
      protectedBlockIds,
      params,
      totalBlockArea: openPlan.totalBlockArea,
      roadResult,
      getPlots,
      rng: mkRng(deriveSeed(seed, 'infrastructure')),
      center: centerIn,
    })

    // Schritt 8: Grundstuecke reservieren und Gebaeude platzieren.
    // 2B-2: Bloecke ohne bebaubares Grundstueck (nur zu schmale/kleine oder
    // vollstaendig reservierte Restparzellen) werden zu kleinen Gruenflaechen,
    // statt als leere urbane Bloecke stehen zu bleiben.
    for (const block of blocksIn) {
      if (openPlan.openBlockIds.has(block.id) || infraPlan.reservedBlockIds.has(block.id)) continue
      const usable = getPlots(block).some(isBuildablePlot)
      if (usable) continue
      openPlan.openBlockIds.add(block.id)
      openPlan.openSpaces.push({
        id: 'open-' + openPlan.openSpaces.length,
        kind: 'green',
        label: OPEN_SPACE_LABELS.green,
        blockId: block.id,
        residualGreen: true,
      })
      openPlan.openArea += block.area
    }
    const plotsByBlock = new Map()
    for (const block of blocksIn) {
      if (openPlan.openBlockIds.has(block.id)) continue
      plotsByBlock.set(block.id, getPlots(block))
    }
    const buildingResult = placeBuildings({
      blocks: blocksIn,
      plotsByBlock,
      params,
      rng: mkRng(deriveSeed(seed, 'buildings')),
    })
    return { openPlan, infraPlan, plotsByBlock, buildingResult, plotCache }
  }

  t = now()
  let sitePlan = buildSitePlan(siteBlocks, siteDistricts, siteCenter, siteOuterRadius, !!relocationMap)
  if (relocationAffectsBuiltBlocks(relocationMap, {
    openBlockIds: sitePlan.openPlan.openBlockIds,
    plotsByBlock: sitePlan.plotsByBlock,
    buildings: sitePlan.buildingResult.buildings,
    reservedBlockIds: sitePlan.infraPlan.reservedBlockIds,
  })) {
    // Generic fallback: geteilte/verschmolzene Altbloecke mit bebauten Inhalten
    // duerfen nicht auf alte Block-IDs abgebildet werden. Die Stadtplanung
    // laeuft dann vollstaendig auf der finalen Blockgeometrie.
    sitePlanUsesOldBlocks = false
    siteBlocks = relocationMap.outputBlocks
    siteDistricts = relocationFinalDistricts
    siteCenter = (relocationFinalInfo && relocationFinalInfo.center) || layout.center
    siteOuterRadius = relocationFinalInfo && relocationFinalInfo.outerRadius > 0
      ? relocationFinalInfo.outerRadius
      : layout.outerRadius
    sitePlan = buildSitePlan(siteBlocks, siteDistricts, siteCenter, siteOuterRadius, false)
  }
  const { openPlan, infraPlan, plotsByBlock, buildingResult, plotCache } = sitePlan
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
  if (relocationMap) blocks = relocationMap.outputBlocks
  const openDraftsOutput = relocationMap && sitePlanUsesOldBlocks
    ? mapOpenDraftsForRelocation(openPlan.openSpaces, relocationMap)
    : openPlan.openSpaces
  const finalOpenBlockIds = relocationMap && sitePlanUsesOldBlocks
    ? new Set(openDraftsOutput.map(draft => draft.blockId))
    : openPlan.openBlockIds
  const corridorBlockIds = relocationMap && sitePlanUsesOldBlocks
    ? [...new Set(openPlan.corridorBlockIds.flatMap(id => relocationMap.oldToFinal.get(id) || [id]))]
    : openPlan.corridorBlockIds
  const greenCorridorCount = corridorBlockIds.length
  const openResult = materializeOpenSpaces(openDraftsOutput, blocks, districts, mkRng(deriveSeed(seed, 'open-paths')))
  const openSpacesInternal = openResult.openSpaces
  const paths = openResult.paths
  const infrastructure = infraPlan.infrastructure
  // Oeffentliches Gruennetz ohne winzige Restgruenstreifen zaehlen; diese
  // Restflaechen werden separat als residualGreenBlocks ausgewiesen.
  const publicOpenIds = new Set(openSpacesInternal.filter(o => !o.residualGreen).map(o => o.blockId))
  const openConnectivity = countOpenSpaceComponents(publicOpenIds, blocks)
  const residualGreenBlocks = openSpacesInternal.filter(o => o.residualGreen).length
  const openSpaceArea = openSpacesInternal.reduce((s, o) => s + o.area, 0)
  const totalBlockArea = relocationMap
    ? blocks.reduce((sum, block) => sum + block.area, 0)
    : openPlan.totalBlockArea
  const openSpaceShare = totalBlockArea > 0 ? openSpaceArea / totalBlockArea : 0
  const infraBlockShare = totalBlockArea > 0 ? infraPlan.reservedArea / totalBlockArea : 0
  if (openSpaceShare > params.openSpaceShare + 0.02) {
    warnings.push('Freiflächenanteil ' + (openSpaceShare * 100).toFixed(1) + '% liegt über dem Zielwert ' +
      (params.openSpaceShare * 100).toFixed(1) + '% (Parkviertel und Zentralplatz sind Pflicht).')
  } else if (openSpaceShare < params.openSpaceShare - 0.01) {
    warnings.push('Freiflächenanteil ' + (openSpaceShare * 100).toFixed(1) + '% bleibt unter dem Zielwert ' +
      (params.openSpaceShare * 100).toFixed(1) + '% (zu wenige freie Blöcke).')
  }
  if (infraBlockShare < params.infrastructureShare - 0.01) {
    warnings.push('Infrastrukturanteil ' + (infraBlockShare * 100).toFixed(1) + '% bleibt unter dem Zielwert ' +
      (params.infrastructureShare * 100).toFixed(1) + '% (jedes Viertel behält mindestens einen bebaubaren Block).')
  } else if (infraBlockShare > params.infrastructureShare + 0.02) {
    warnings.push('Infrastrukturanteil ' + (infraBlockShare * 100).toFixed(1) + '% liegt über dem Zielwert ' +
      (params.infrastructureShare * 100).toFixed(1) + '% (Pflichtarten und ganze Blöcke).')
  }
  pushStep('sites', openSpacesInternal.length + ' Freiflächen (' + (openSpaceShare * 100).toFixed(1) + '% der Blockfläche, ' +
    greenCorridorCount + ' Grünzugblöcke, ' + openConnectivity.components + ' Komponenten), ' +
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
  const openById = new Map(openSpacesInternal.map(o => [o.blockId, o.id]))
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
    if (finalOpenBlockIds.has(block.id)) {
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
  const plotsByShape = {}
  const plotSourceBlocks = relocationMap ? siteBlocks : blocks
  for (const block of plotSourceBlocks) {
    const plots = plotCache.get(block.id)
    if (!plots) continue
    for (const plot of plots) {
      allPlots.push(plot)
      const shapeKey = plot.shape || 'standard'
      plotsByShape[shapeKey] = (plotsByShape[shapeKey] || 0) + 1
    }
  }
  const corridorArea = openSpacesInternal
    .filter(o => corridorBlockIds.includes(o.blockId))
    .reduce((s, o) => s + o.area, 0)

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
    plotsByShape,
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
    openSpaceComponents: openConnectivity.components,
    greenCorridorBlocks: greenCorridorCount,
    greenCorridorArea: Math.round(corridorArea),
    residualGreenBlocks,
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
    crossLinks: roadResult.features.crossLinkCount,
    mainRoads: roadResult.features.hierarchyRoadCounts.main,
    collectorRoads: roadResult.features.hierarchyRoadCounts.collector,
    localRoads: roadResult.features.hierarchyRoadCounts.local,
    accessRoads: roadResult.features.hierarchyRoadCounts.access,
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
    plotShapes: plotsByShape,
    greenCorridorBlocks: greenCorridorCount,
    infrastructureKinds,
    layers: roadResult.layers.map(l => l.layer),
    rampLayerConnections: roadResult.features.rampLayerConnections,
    parkingLayerConnections: roadResult.features.layerConnections - roadResult.features.rampLayerConnections,
    macroType: layout.macroType,
    macroLabel: layout.macroLabel,
    coreCount: layout.cores.length,
    growthZoneCount: layout.growthZones.length,
    planningShellCount: layout.planningShells.length,
    mainAxes: roadResult.features.mainAxes,
    sideAxes: roadResult.features.sideAxes,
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
    hierarchyRoadCounts: roadResult.features.hierarchyRoadCounts,
    crossLinks: roadResult.features.crossLinks,
    crossLinkCount: roadResult.features.crossLinkCount,
    mainBackbone: roadResult.features.mainBackbone,
    geometryRepair: roadResult.features.geometryRepair || null,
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
    widthMode,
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
  feed(city.districts.map(d => [d.id, d.type, d.name, d.blockIds, d.clusterIndex, d.coreId, Math.round(d.area || 0)]))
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
