// Flaechenplanung: Freiflaechen (Parkanlagen, Zentralplatz, Gruenflaechen) und
// Infrastruktur (Parkhaeuser, Tiefgaragen, Parkplaetze, Versorgung, Betriebshof,
// grosse Kreuzungen, Verkehrsknotenpunkte, Rampen). Die Reservierung erfolgt
// VOR der Gebaeudeplatzierung; Gebaeude werden nur auf freien Grundstuecken
// platziert. Fusswege werden als eigene Daten angelegt.
import {
  TAU,
  clamp,
  lerp,
  dist,
  polygonArea,
  polygonCentroid,
  pointInPolygon,
  pointToPolygonEdgesDistance,
  distancePointToSegment,
  localToWorld,
  rectPolygon,
  polygonBoundingRadius,
  polygonBoundingBox,
} from './geometry.js'
import { pickWeighted, DISTRICT_TYPES } from './district-generator.js'

export const OPEN_SPACE_LABELS = Object.freeze({
  park: 'Parkanlage',
  centralPlaza: 'Zentralplatz',
  green: 'Gruenflaeche',
  square: 'Stadtplatz',
})

export const INFRASTRUCTURE_LABELS = Object.freeze({
  parkingGarage: 'Parkhaus',
  undergroundGarage: 'Tiefgarage',
  parkingLot: 'Parkplatz',
  utility: 'Versorgungsanlage',
  serviceYard: 'Betriebshof',
  largeIntersection: 'Grosse Kreuzung',
  trafficHub: 'Verkehrsknotenpunkt',
  ramp: 'Rampe mit Bruecke',
})

const INFRA_PREFERENCES = {
  parkingGarage: { commercial: 1.0, downtown: 0.95, residential: 0.35, industrial: 0.25 },
  undergroundGarage: { downtown: 1.0, commercial: 0.9, residential: 0.3, industrial: 0.1 },
  parkingLot: { commercial: 1.0, industrial: 0.8, residential: 0.45, downtown: 0.5 },
  utility: { industrial: 1.0, residential: 0.55, commercial: 0.5, downtown: 0.4 },
  serviceYard: { industrial: 1.0, commercial: 0.65, residential: 0.2, downtown: 0.15 },
}

export const MANDATORY_INFRASTRUCTURE_KINDS = Object.freeze([
  'parkingGarage', 'undergroundGarage', 'parkingLot', 'utility', 'serviceYard',
])

function pointInsideWithClearance(p, block, clearances, extra) {
  if (!pointInPolygon(p, block.polygon)) return false
  for (let i = 0; i < block.edges.length; i++) {
    if (distancePointToSegment(p, block.edges[i].a, block.edges[i].b).distance < clearances[i] + extra) return false
  }
  return true
}

function polylineAllowed(points, block, clearances, extra) {
  for (let i = 0; i < points.length - 1; i++) {
    const a = points[i]
    const b = points[i + 1]
    const len = dist(a, b)
    const steps = Math.max(1, Math.ceil(len / 2))
    for (let k = 0; k <= steps; k++) {
      const t = k / steps
      if (!pointInsideWithClearance({ x: lerp(a.x, b.x, t), z: lerp(a.z, b.z, t) }, block, clearances, extra)) return false
    }
  }
  return true
}

// Fusswege innerhalb einer Freiflaeche: Ringweg + bis zu sechs Zugaenge.
export function generateFootpaths(block, clearances, options = {}) {
  const extra = options.extraClearance ?? 1.2
  const centroid = polygonCentroid(block.polygon)
  const n = block.polygon.length
  let inset = null
  let insetT = 0
  for (const t of [0.26, 0.34, 0.42, 0.5, 0.58]) {
    const pts = block.polygon.map(p => ({ x: lerp(p.x, centroid.x, t), z: lerp(p.z, centroid.z, t) }))
    let ok = true
    for (const p of pts) {
      if (!pointInsideWithClearance(p, block, clearances, extra)) {
        ok = false
        break
      }
    }
    if (ok) {
      for (let i = 0; i < n && ok; i++) {
        const seg = [pts[i], pts[(i + 1) % n]]
        if (!polylineAllowed(seg, block, clearances, extra)) ok = false
      }
    }
    if (ok) {
      inset = pts
      insetT = t
      break
    }
  }
  const paths = []
  const pathWidth = options.width ?? 2.4
  if (!inset) {
    // Fallback fuer schmale/unregelmaessige Bloecke: gueltige Punkte im Block
    // suchen und einen kurzen Weg zwischen ihnen anlegen.
    const valid = []
    const bbox = polygonBoundingBox(block.polygon)
    for (let x = bbox.minX + 1; x <= bbox.maxX - 1 && valid.length < 80; x += 2) {
      for (let z = bbox.minZ + 1; z <= bbox.maxZ - 1 && valid.length < 80; z += 2) {
        const p = { x, z }
        if (pointInsideWithClearance(p, block, clearances, extra - 0.2)) valid.push(p)
      }
    }
    if (valid.length >= 2) {
      let bestPair = null
      let bestD = 0
      for (let i = 0; i < valid.length; i++) {
        for (let j = i + 1; j < valid.length; j++) {
          const d = dist(valid[i], valid[j])
          if (d > bestD && d <= 24) { bestD = d; bestPair = [valid[i], valid[j]] }
        }
      }
      if (bestPair && polylineAllowed(bestPair, block, clearances, extra - 0.2)) {
        paths.push({
          id: block.id + '-path-fallback',
          kind: 'footpath',
          blockId: block.id,
          label: 'Fussweg',
          width: pathWidth,
          points: bestPair,
        })
        return paths
      }
      // Kuerzere Verbindung zwischen zwei nahen gueltigen Punkten versuchen.
      for (let i = 0; i < valid.length; i++) {
        for (let j = i + 1; j < valid.length; j++) {
          const d = dist(valid[i], valid[j])
          if (d < 1.5 || d > 8) continue
          const pair = [valid[i], valid[j]]
          if (polylineAllowed(pair, block, clearances, extra - 0.2)) {
            paths.push({
              id: block.id + '-path-fallback',
              kind: 'footpath',
              blockId: block.id,
              label: 'Fussweg',
              width: pathWidth,
              points: pair,
            })
            return paths
          }
        }
      }
    }
    return paths
  }
  const loopPoints = [...inset, { ...inset[0] }]
  paths.push({
    id: block.id + '-path-loop',
    kind: 'footpath',
    blockId: block.id,
    label: 'Ringweg',
    width: pathWidth,
    points: loopPoints,
  })
  const spokeCount = Math.min(n, options.maxSpokes ?? 6)
  for (let k = 0; k < spokeCount; k++) {
    const idx = Math.round((k * n) / spokeCount) % n
    const vertex = block.polygon[idx]
    const insetPoint = inset[idx]
    const outerT = Math.min(insetT * 0.35, 0.1)
    const outerPoint = { x: lerp(vertex.x, centroid.x, outerT), z: lerp(vertex.z, centroid.z, outerT) }
    const line = [outerPoint, insetPoint]
    if (polylineAllowed(line, block, clearances, extra - 0.2)) {
      paths.push({
        id: block.id + '-path-spoke-' + k,
        kind: 'footpath',
        blockId: block.id,
        label: 'Zugang',
        width: pathWidth * 0.9,
        points: line,
      })
    }
  }
  return paths
}

// ---------------------------------------------------------------------------
// Freiflaechen reservieren (vor der Gebaeudeplatzierung)
// ---------------------------------------------------------------------------
export function planOpenSpaceBlocks(blocks, districts, params, rng, options = {}) {
  const center = options.center || { x: 0, z: 0 }
  const outerRadius = options.outerRadius || params.mapSize * 0.34
  const totalBlockArea = blocks.reduce((s, b) => s + b.area, 0)
  const target = params.openSpaceShare * totalBlockArea
  const maxReserve = totalBlockArea * Math.min(0.62, Math.max(params.openSpaceShare, 0.3))
  const chosen = []
  const chosenIds = new Set()
  const add = (block, kind) => {
    if (chosenIds.has(block.id)) return
    chosenIds.add(block.id)
    chosen.push({ id: 'open-' + chosen.length, kind, label: OPEN_SPACE_LABELS[kind], blockId: block.id })
  }

  // 1) Alle Bloecke des Parkviertels.
  const parkDistricts = districts.filter(d => d.type === DISTRICT_TYPES.PARK).map(d => d.id)
  for (const block of blocks) {
    if (parkDistricts.includes(block.districtId)) add(block, 'park')
  }
  // 2) Zentralplatz: der Block, der das Stadtzentrum enthaelt.
  let plazaBlock = null
  for (const block of blocks) {
    if (pointInPolygon(center, block.polygon)) {
      plazaBlock = block
      break
    }
  }
  if (!plazaBlock && blocks.length) {
    let best = blocks[0]
    let bestD = Infinity
    for (const b of blocks) {
      const d = dist(b.centroid, center)
      if (d < bestD) {
        bestD = d
        best = b
      }
    }
    plazaBlock = best
  }
  if (plazaBlock && !chosenIds.has(plazaBlock.id)) add(plazaBlock, 'centralPlaza')
  else if (plazaBlock) {
    const entry = chosen.find(e => e.blockId === plazaBlock.id)
    if (entry && entry.kind === 'park') entry.kind = 'centralPlaza'
  }

  // 3) Weitere Freiflaechen bis zum Zielanteil (bevorzugt grosse, zentrale
  //    oder an bestehende Freiflaechen angrenzende Bloecke).
  let openArea = chosen.reduce((s, e) => s + blocks.find(b => b.id === e.blockId).area, 0)
  const openCentroids = chosen.map(e => blocks.find(b => b.id === e.blockId).centroid)
  // Zaehler, damit kein Viertel (ausser dem Parkviertel) durch zusaetzliche
  // Freiflaechen seine bebaubaren Bloecke verliert.
  const districtTotals = new Map()
  const districtExtraOpen = new Map()
  for (const block of blocks) {
    districtTotals.set(block.districtId, (districtTotals.get(block.districtId) || 0) + 1)
  }
  const parkSet = new Set(parkDistricts)
  const canPickExtraOpen = block => {
    const district = districts.find(d => d.id === block.districtId)
    if (!district || district.type === DISTRICT_TYPES.PARK) return true
    const total = districtTotals.get(block.districtId) || 1
    const already = districtExtraOpen.get(block.districtId) || 0
    const limit = Math.max(0, Math.floor(total * (district.type === DISTRICT_TYPES.INDUSTRIAL ? 0.3 : 0.35)))
    const remainingUrban = total - already - 1
    return already < limit && remainingUrban >= 1
  }
  const pickNextOpen = canPick => {
    let best = null
    let bestScore = -1
    for (const block of blocks) {
      if (chosenIds.has(block.id)) continue
      if (!canPick(block)) continue
      let near = 0
      for (const c of openCentroids) {
        const d = dist(c, block.centroid)
        if (d < outerRadius * 0.28) near = Math.max(near, 1 - d / (outerRadius * 0.28))
      }
      const sizeFactor = clamp(block.area / 9000, 0.2, 1.6)
      const districtBonus = block.districtType === DISTRICT_TYPES.RESIDENTIAL ? 0.2
        : block.districtType === DISTRICT_TYPES.DOWNTOWN ? -0.25
        : block.districtType === DISTRICT_TYPES.INDUSTRIAL ? -0.1 : 0
      const score = sizeFactor * (0.55 + rng() * 0.8) + near * 0.9 + districtBonus
      if (score > bestScore) {
        bestScore = score
        best = block
      }
    }
    return best
  }
  const addExtraOpen = best => {
    const kind = chosen.length % 3 === 0 ? 'green' : 'park'
    chosenIds.add(best.id)
    chosen.push({ id: 'open-' + chosen.length, kind, label: OPEN_SPACE_LABELS[kind], blockId: best.id })
    openCentroids.push(best.centroid)
    openArea += best.area
    if (!parkSet.has(best.districtId)) {
      districtExtraOpen.set(best.districtId, (districtExtraOpen.get(best.districtId) || 0) + 1)
    }
  }
  let guard = 0
  while (openArea < target && openArea < maxReserve && guard++ < blocks.length * 2) {
    const best = pickNextOpen(canPickExtraOpen)
    if (!best) break
    addExtraOpen(best)
  }
  // Zweite Runde ohne Viertel-Obergrenze, falls der Zielanteil noch nicht
  // erreicht ist; jedes Viertel behaelt mindestens einen bebaubaren Block.
  const canPickRelaxedOpen = block => {
    const district = districts.find(d => d.id === block.districtId)
    if (!district || district.type === DISTRICT_TYPES.PARK) return true
    const total = districtTotals.get(block.districtId) || 1
    const already = districtExtraOpen.get(block.districtId) || 0
    return total - already - 1 >= 1
  }
  guard = 0
  while (openArea < target && openArea < maxReserve && guard++ < blocks.length * 2) {
    const best = pickNextOpen(canPickRelaxedOpen)
    if (!best) break
    addExtraOpen(best)
  }

  return {
    openSpaces: chosen,
    openBlockIds: chosenIds,
    openArea,
    openShare: totalBlockArea > 0 ? openArea / totalBlockArea : 0,
    totalBlockArea,
  }
}

// ---------------------------------------------------------------------------
// Infrastruktur reservieren und materialisieren
// ---------------------------------------------------------------------------
function makePart(plot, widthFactor, depthFactor, height, shape, baseY, color) {
  return {
    shape,
    x: plot.center.x,
    z: plot.center.z,
    width: plot.width * widthFactor,
    depth: plot.depth * depthFactor,
    height,
    baseY: baseY ?? 0,
    rotationY: plot.angle,
    color,
  }
}

function buildBlockSite(kind, block, district, plots, index, rng) {
  const id = 'infra-' + kind + '-' + index
  const sortedPlots = [...plots].sort((a, b) => (b.area - a.area) || (a.index - b.index))
  for (const plot of plots) plot.reservedFor = id
  const parts = []
  let primaryFootprint = null
  let height = 0
  const mainPlot = sortedPlots[0] || null
  if (kind === 'parkingGarage' && mainPlot) {
    height = 11 + Math.round(rng() * 7)
    const fw = 0.84
    const fd = 0.8
    primaryFootprint = rectPolygon(mainPlot.center, mainPlot.width * fw, mainPlot.depth * fd, mainPlot.angle)
    parts.push(makePart(mainPlot, fw, fd, height, 'box', 0, '#94a3b8'))
    parts.push(makePart(mainPlot, fw * 0.86, fd * 0.86, 0.45, 'box', height, '#cbd5e1'))
    if (sortedPlots[1]) {
      const p2 = sortedPlots[1]
      parts.push(makePart(p2, 0.5, 0.4, 3.0, 'box', 0, '#64748b'))
    }
  } else if (kind === 'undergroundGarage' && mainPlot) {
    height = 2.6
    primaryFootprint = rectPolygon(mainPlot.center, mainPlot.width * 0.56, mainPlot.depth * 0.46, mainPlot.angle)
    parts.push(makePart(mainPlot, 0.42, 0.34, 2.4, 'box', 0, '#475569'))
    parts.push(makePart(mainPlot, 0.12, 0.3, 0.6, 'box', 0, '#334155'))
    // Ueberdachte Zufahrtsrampe zur Tiefgarage
    const rampPlot = sortedPlots[1] || mainPlot
    parts.push(makePart(rampPlot, 0.36, 0.22, 1.1, 'box', 0, '#64748b'))
  } else if (kind === 'parkingLot') {
    height = 0
    primaryFootprint = mainPlot ? { ...mainPlot.polygon } : null
  } else if (kind === 'utility' && mainPlot) {
    height = 5 + Math.round(rng() * 5)
    primaryFootprint = rectPolygon(mainPlot.center, mainPlot.width * 0.52, mainPlot.depth * 0.46, mainPlot.angle)
    parts.push(makePart(mainPlot, 0.5, 0.44, height, 'box', 0, '#a8a29e'))
    parts.push(makePart(mainPlot, 0.16, 0.16, height + 2.5, 'cylinder', 0, '#d6d3d1'))
    if (sortedPlots[1]) {
      const p2 = sortedPlots[1]
      parts.push(makePart(p2, 0.34, 0.34, 4.2, 'cylinder', 0, '#cbd5e1'))
    }
  } else if (kind === 'serviceYard' && mainPlot) {
    height = 4.2
    primaryFootprint = rectPolygon(mainPlot.center, mainPlot.width * 0.42, mainPlot.depth * 0.36, mainPlot.angle)
    parts.push(makePart(mainPlot, 0.4, 0.34, 4.0, 'box', 0, '#78716c'))
    if (sortedPlots[1]) {
      const p2 = sortedPlots[1]
      parts.push(makePart(p2, 0.3, 0.24, 3.0, 'box', 0, '#a8a29e'))
    }
  }
  return {
    id,
    kind,
    label: INFRASTRUCTURE_LABELS[kind],
    structural: false,
    blockId: block.id,
    districtId: district ? district.id : null,
    districtType: district ? district.type : null,
    plotIds: plots.map(p => p.id),
    footprints: plots.map(p => p.polygon),
    footprint: primaryFootprint || (plots[0] ? plots[0].polygon : null),
    parts,
    height,
    center: { ...block.centroid },
    area: block.area,
    blockReserved: true,
    districtName: district ? district.name : null,
  }
}

export function planInfrastructure(ctx) {
  const {
    blocks, districts, openBlockIds, params, totalBlockArea, roadResult, getPlots, rng,
    center,
  } = ctx
  const byBlockId = new Map(blocks.map(b => [b.id, b]))
  const districtById = new Map(districts.map(d => [d.id, d]))
  const infrastructure = []

  // 1) Strukturelle Reservierungen aus dem Strassennetz
  const intersections = roadResult.intersections
  for (const ix of intersections) {
    if (ix.type === 'largeIntersection' || ix.type === 'turnIntersection') {
      infrastructure.push({
        id: 'infra-ix-' + ix.id,
        kind: 'largeIntersection',
        label: INFRASTRUCTURE_LABELS.largeIntersection,
        structural: true,
        intersectionId: ix.id,
        x: ix.x,
        z: ix.z,
        center: { x: ix.x, z: ix.z },
        radius: ix.radius + 1.0,
        area: Math.PI * Math.pow(ix.radius + 1.0, 2),
        layer: 0,
      })
    }
  }
  const roundabouts = intersections
    .filter(ix => ix.type === 'roundabout')
    .sort((a, b) => (dist(a, center) - dist(b, center)) || (a.id < b.id ? -1 : 1))
  for (const ix of roundabouts.slice(0, 2)) {
    const radius = ix.radius + 2.0
    infrastructure.push({
      id: 'infra-hub-' + ix.id,
      kind: 'trafficHub',
      label: INFRASTRUCTURE_LABELS.trafficHub,
      structural: true,
      intersectionId: ix.id,
      x: ix.x,
      z: ix.z,
      center: { x: ix.x, z: ix.z },
      radius,
      area: Math.PI * radius * radius,
      layer: 0,
    })
  }
  for (const site of roadResult.rampSites) {
    infrastructure.push({
      id: 'infra-' + site.id,
      kind: 'ramp',
      label: INFRASTRUCTURE_LABELS.ramp,
      structural: true,
      rampSiteId: site.id,
      x: site.lowStart.x,
      z: site.lowStart.z,
      center: { ...site.lowStart },
      footprint: site.footprint,
      footprints: [site.footprint],
      area: polygonArea(site.footprint),
      layer: 1,
    })
  }

  // 2) Blockbasierte Infrastruktur mit ganzen reservierten Bloecken
  const target = params.infrastructureShare * totalBlockArea
  const usedBlockIds = new Set()
  const skippedBlockIds = new Set()
  const blockSites = []
  let reservedArea = 0
  // Jedes Viertel behaelt mindestens einen bebaubaren Block.
  const availableByDistrict = () => {
    const counts = new Map()
    for (const block of blocks) {
      if (openBlockIds.has(block.id) || usedBlockIds.has(block.id)) continue
      counts.set(block.districtId, (counts.get(block.districtId) || 0) + 1)
    }
    return counts
  }
  const candidateBlocks = () => {
    const available = availableByDistrict()
    return blocks.filter(b => !openBlockIds.has(b.id) && !usedBlockIds.has(b.id) && !skippedBlockIds.has(b.id) &&
      (available.get(b.districtId) || 0) > 1)
  }

  const pickBlockForKind = kind => {
    const prefs = INFRA_PREFERENCES[kind] || {}
    let best = null
    let bestScore = -Infinity
    for (const block of candidateBlocks()) {
      const pref = prefs[block.districtType] ?? 0.3
      const sizeFactor = clamp(block.area / 16000, 0.15, 1.0)
      const score = pref * 2 + rng() * 0.9 + sizeFactor * 0.35
      if (score > bestScore) {
        bestScore = score
        best = block
      }
    }
    return best
  }

  const addBlockSite = (kind, block) => {
    const district = districtById.get(block.districtId) || null
    let plots = getPlots(block, district)
    if (!plots || !plots.length) return false
    // Zu kleine Bloecke fuer eine eigenstaendige Infrastrukturflaeche meiden.
    const site = buildBlockSite(kind, block, district, plots, blockSites.length, rng)
    blockSites.push(site)
    infrastructure.push(site)
    usedBlockIds.add(block.id)
    reservedArea += block.area
    return true
  }

  // Pflichtarten zuerst (auch wenn der Flaechenanteil dadurch ueberschritten wird).
  for (const kind of MANDATORY_INFRASTRUCTURE_KINDS) {
    for (let attempt = 0; attempt < 6; attempt++) {
      const block = pickBlockForKind(kind)
      if (!block) break
      if (addBlockSite(kind, block)) break
      skippedBlockIds.add(block.id)
    }
  }
  // Weitere Infrastruktur bis zum Zielanteil.
  const extraWeights = { parkingLot: 30, serviceYard: 20, parkingGarage: 16, utility: 14, undergroundGarage: 10 }
  let guard = 0
  let stalled = 0
  while (reservedArea < target && guard++ < 5000) {
    const kind = pickWeighted(extraWeights, rng)
    let placed = false
    for (let attempt = 0; attempt < 6 && !placed; attempt++) {
      const block = pickBlockForKind(kind)
      if (!block) break
      placed = addBlockSite(kind, block)
      if (!placed) skippedBlockIds.add(block.id)
    }
    if (placed) {
      stalled = 0
    } else {
      stalled++
      if (stalled >= 8 || !candidateBlocks().length) break
    }
  }

  const infraBlockArea = reservedArea
  const structuralArea = infrastructure.filter(e => e.structural).reduce((s, e) => s + (e.area || 0), 0)
  const openBlockArea = [...openBlockIds].reduce((s, id) => s + (byBlockId.get(id)?.area || 0), 0)
  return {
    infrastructure,
    blockSites,
    structuralSites: infrastructure.filter(e => e.structural),
    reservedBlockIds: new Set(usedBlockIds),
    reservedArea: infraBlockArea,
    openBlockArea,
    totalBlockArea,
    infraShare: totalBlockArea > 0 ? infraBlockArea / totalBlockArea : 0,
    structuralArea,
    targetArea: target,
  }
}

// ---------------------------------------------------------------------------
// Freiflaechen materialisieren (Fusswege, Kennwerte)
// ---------------------------------------------------------------------------
export function materializeOpenSpaces(openDrafts, blocks, districts, rng) {
  const blockById = new Map(blocks.map(b => [b.id, b]))
  const districtById = new Map(districts.map(d => [d.id, d]))
  const openSpaces = []
  const paths = []
  for (const draft of openDrafts) {
    const block = blockById.get(draft.blockId)
    if (!block) continue
    const district = districtById.get(block.districtId) || null
    let clearances = block.edgeClearances
    if (!clearances) {
      clearances = block.edges.map(() => 8)
    }
    const entryPaths = draft.kind === 'green' ? generateFootpaths(block, clearances, { maxSpokes: 2, width: 2.0 }) : generateFootpaths(block, clearances, { maxSpokes: draft.kind === 'centralPlaza' ? 8 : 6 })
    for (const path of entryPaths) paths.push(path)
    openSpaces.push({
      id: draft.id,
      kind: draft.kind,
      label: draft.kind === 'park' && district && district.type === DISTRICT_TYPES.PARK ? district.name : draft.label,
      blockId: block.id,
      districtId: district ? district.id : null,
      districtType: district ? district.type : null,
      polygon: block.polygon,
      area: block.area,
      centroid: { ...block.centroid },
      centroidBlock: { ...block.centroid },
      radius: polygonBoundingRadius(block.polygon, block.centroid),
      paths: entryPaths,
      edgeClearances: [...clearances],
      treeDensity: draft.kind === 'centralPlaza' ? 0.0018 : draft.kind === 'green' ? 0.0035 : (district && district.type === DISTRICT_TYPES.PARK ? 0.0085 : 0.0055),
    })
  }
  return { openSpaces, paths }
}

export { TAU, localToWorld }
