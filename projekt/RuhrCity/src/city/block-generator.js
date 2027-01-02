// Wiederverwendbarer Stadtblock-Generator.
// 1) Leitet Bloecke planar aus dem tatsaechlichen Strassennetz ab (Face-Extraktion).
// 2) Klassifiziert Blockformen (kleine/grosse Rechtecke, unregelmäßige Bloecke).
// 3) Erzeugt Grundstuecke (Plots) inkl. Eckgrundstuecken und grossen Grundstuecken
//    mit Abstand zu Strassen, Gehwegen, Kreuzungen und Blockgrenzen.
// Reine Datenlogik ohne Three.js/DOM/Legacy-Bezug.
import {
  TAU,
  lerp,
  dist,
  polygonSignedArea,
  polygonArea,
  polygonCentroid,
  polygonBoundingBox,
  polygonInteriorAngles,
  polygonLongestEdgeFrame,
  worldToLocal,
  localToWorld,
  rectPolygon,
  pointInPolygon,
  distancePointToSegment,
  pointToPolygonEdgesDistance,
  polygonBoundingRadius,
} from './geometry.js'

// ---------------------------------------------------------------------------
// Planare Face-Extraktion aus den Strassen der Ebene 0
// ---------------------------------------------------------------------------
export function extractBlocks(network, options = {}) {
  const minArea = options.minArea ?? 20
  const roads = network.getAllRoads().filter(r => r.layer === 0 && r.startNodeId && r.endNodeId && !r.garageId && !String(r.id).startsWith('pk-'))
  const adjacency = new Map()
  const addNeighbor = (from, to, roadId) => {
    if (!adjacency.has(from)) adjacency.set(from, [])
    adjacency.get(from).push({ to, roadId })
  }
  for (const road of roads) {
    addNeighbor(road.startNodeId, road.endNodeId, road.id)
    addNeighbor(road.endNodeId, road.startNodeId, road.id)
  }
  const nodePos = new Map()
  for (const node of network.getAllNodes()) nodePos.set(node.id, { x: node.x, z: node.z })
  // Nachbarn je Knoten nach Winkel sortieren (CCW in x/z).
  for (const [nodeId, list] of adjacency) {
    const p = nodePos.get(nodeId)
    list.sort((a, b) => {
      const pa = nodePos.get(a.to)
      const pb = nodePos.get(b.to)
      return Math.atan2(pa.z - p.z, pa.x - p.x) - Math.atan2(pb.z - p.z, pb.x - p.x)
    })
  }
  const neighborIndex = new Map()
  for (const [nodeId, list] of adjacency) {
    const map = new Map()
    list.forEach((entry, idx) => map.set(entry.to, idx))
    neighborIndex.set(nodeId, map)
  }

  const visited = new Set()
  const rawFaces = []
  const halfEdges = []
  for (const road of roads) {
    halfEdges.push({ from: road.startNodeId, to: road.endNodeId, roadId: road.id })
    halfEdges.push({ from: road.endNodeId, to: road.startNodeId, roadId: road.id })
  }
  for (const start of halfEdges) {
    const startKey = start.from + '>' + start.to
    if (visited.has(startKey)) continue
    const loop = []
    const edgeRoadIds = []
    let current = start
    let guard = 0
    let closed = false
    while (guard++ < 20000) {
      const key = current.from + '>' + current.to
      if (visited.has(key)) break
      visited.add(key)
      loop.push(current.from)
      edgeRoadIds.push(current.roadId)
      const list = adjacency.get(current.to)
      if (!list || !list.length) break
      const idx = neighborIndex.get(current.to).get(current.from)
      if (idx === undefined) break
      const nextEntry = list[(idx - 1 + list.length) % list.length]
      current = { from: current.to, to: nextEntry.to, roadId: nextEntry.roadId }
      if (current.from === start.from && current.to === start.to) {
        closed = true
        break
      }
    }
    if (!closed || loop.length < 3) continue
    const polygon = loop.map(id => ({ x: nodePos.get(id).x, z: nodePos.get(id).z }))
    const signedArea = polygonSignedArea(polygon)
    if (signedArea > minArea) {
      rawFaces.push({ polygon, edgeRoadIds, area: signedArea, nodeIds: loop })
    }
  }

  const blocks = rawFaces.map(face => {
    const centroid = polygonCentroid(face.polygon)
    const bbox = polygonBoundingBox(face.polygon)
    const edges = face.polygon.map((a, i) => ({
      a: { x: a.x, z: a.z },
      b: { x: face.polygon[(i + 1) % face.polygon.length].x, z: face.polygon[(i + 1) % face.polygon.length].z },
      roadId: face.edgeRoadIds[i],
    }))
    let perimeter = 0
    for (const e of edges) perimeter += dist(e.a, e.b)
    return {
      polygon: face.polygon,
      area: face.area,
      centroid,
      bbox,
      edges,
      edgeRoadIds: face.edgeRoadIds,
      nodeIds: face.nodeIds.slice(),
      edgeCount: face.polygon.length,
      perimeter,
      radius: polygonBoundingRadius(face.polygon, centroid),
    }
  })
  blocks.sort((a, b) => (b.area - a.area) || (a.centroid.x - b.centroid.x) || (a.centroid.z - b.centroid.z))
  const areas = blocks.map(b => b.area).sort((a, b) => a - b)
  const medianArea = areas.length ? areas[Math.floor(areas.length / 2)] : 0
  blocks.forEach((block, index) => {
    block.index = index
    block.id = 'block-' + index
    const cls = classifyBlockShape(block.polygon, medianArea)
    block.shape = cls.shape
    block.rectangular = cls.rectangular
    block.compactness = cls.compactness
    block.interiorAngleMin = cls.anglesMin
    block.interiorAngleMax = cls.anglesMax
  })
  return { blocks, medianArea, roadCount: roads.length }
}

// Klassifiziert eine Blockform anhand Innenwinkeln, Kompaktheit und Flaeche.
export function classifyBlockShape(polygon, referenceArea = 0) {
  const angles = polygonInteriorAngles(polygon)
  const anglesMin = Math.min(...angles)
  const anglesMax = Math.max(...angles)
  const area = polygonArea(polygon)
  let perimeter = 0
  for (let i = 0; i < polygon.length; i++) perimeter += dist(polygon[i], polygon[(i + 1) % polygon.length])
  const compactness = perimeter > 1e-9 ? (4 * Math.PI * area) / (perimeter * perimeter) : 0
  const rectTol = (12 * Math.PI) / 180
  const rectangular = polygon.length === 4 &&
    anglesMin >= Math.PI / 2 - rectTol && anglesMax <= Math.PI / 2 + rectTol
  let shape = 'irregular'
  if (rectangular) shape = referenceArea > 0 && area >= referenceArea * 1.35 ? 'largeRect' : 'smallRect'
  return { shape, rectangular, compactness, anglesMin, anglesMax, area }
}

// ---------------------------------------------------------------------------
// Grundstuecksplanung innerhalb eines Blocks
// ---------------------------------------------------------------------------
function lookup(map, key) {
  if (!map) return undefined
  if (map instanceof Map) return map.get(key)
  return map[key]
}

// Abstand jeder Blockkante zur Strasse: halbe Strassenbreite + Gehweg + Setback.
export function edgeClearancesForBlock(block, options = {}) {
  const roadsById = options.roadsById
  const styleByRoadId = options.styleByRoadId
  const setback = options.setback ?? 1.5
  const defaultSidewalk = options.defaultSidewalk ?? 1.8
  const defaultRoadWidth = options.defaultRoadWidth ?? 7.0
  return block.edgeRoadIds.map(roadId => {
    const road = lookup(roadsById, roadId)
    const style = lookup(styleByRoadId, roadId)
    const width = road && Number.isFinite(road.width) ? road.width : (options.edgeRoadWidths ? options.edgeRoadWidths[roadId] : defaultRoadWidth)
    const sidewalk = style && Number.isFinite(style.sidewalkWidth) ? style.sidewalkWidth : defaultSidewalk
    return width / 2 + sidewalk + setback
  })
}

function samplePolygonBoundary(polygon, step) {
  const samples = []
  for (let i = 0; i < polygon.length; i++) {
    const a = polygon[i]
    const b = polygon[(i + 1) % polygon.length]
    const len = dist(a, b)
    const n = Math.max(1, Math.ceil(len / step))
    for (let k = 0; k < n; k++) {
      const t = k / n
      samples.push({ x: lerp(a.x, b.x, t), z: lerp(a.z, b.z, t) })
    }
  }
  return samples
}

function rectClearanceOk(rectPoly, block, edgeClearances, circles, bigPolygon) {
  const samples = samplePolygonBoundary(rectPoly, 2.5)
  let cx = 0
  let cz = 0
  for (const p of rectPoly) {
    cx += p.x
    cz += p.z
  }
  samples.push({ x: cx / rectPoly.length, z: cz / rectPoly.length })
  for (const p of samples) {
    if (bigPolygon && !pointInPolygon(p, bigPolygon)) return false
    for (let i = 0; i < block.edges.length; i++) {
      const e = block.edges[i]
      if (distancePointToSegment(p, e.a, e.b).distance < edgeClearances[i] - 1e-6) return false
    }
    for (const c of circles) {
      if (Math.hypot(p.x - c.x, p.z - c.z) < c.radius) return false
    }
  }
  return true
}

export function generateBlockPlots(block, options = {}) {
  const rng = typeof options.rng === 'function' ? options.rng : () => 0.5
  const setback = options.setback ?? 1.5
  const widthScale = options.widthScale ?? 1
  const depthScale = options.depthScale ?? 1
  const minPlotWidth = (options.minPlotWidth ?? 10) * widthScale
  const maxPlotWidth = (options.maxPlotWidth ?? 20) * widthScale
  const minPlotDepth = (options.minPlotDepth ?? 10) * depthScale
  const maxPlotDepth = (options.maxPlotDepth ?? 16) * depthScale
  const plotGap = (options.plotGap ?? 2.2) * widthScale
  const rowGap = (options.rowGap ?? 2.4) * depthScale
  const minPlotArea = options.minPlotArea ?? 48
  const largePlotChance = options.largePlotChance ?? 0.14
  const largePlotWidthFactor = options.largePlotWidthFactor ?? 1.45
  const largePlotDepthFactor = options.largePlotDepthFactor ?? 1.25
  const cornerMaxDistance = options.cornerMaxDistance ?? 26
  const maxPlots = options.maxPlots ?? 48
  const edgeClearances = options.edgeClearances || block.edgeClearances || edgeClearancesForBlock(block, { ...options, setback })
  const bbox = block.bbox
  const margin = 40
  const circles = []
  for (const circle of options.clearanceCircles || options.intersections || []) {
    if (!circle || !Number.isFinite(circle.x) || !Number.isFinite(circle.z)) continue
    const r = (circle.radius ?? 0) + (options.circleMargin ?? 0.75)
    if (circle.x + r < bbox.minX - margin || circle.x - r > bbox.maxX + margin ||
        circle.z + r < bbox.minZ - margin || circle.z - r > bbox.maxZ + margin) continue
    circles.push({ x: circle.x, z: circle.z, radius: r })
  }

  const frame = polygonLongestEdgeFrame(block.polygon)
  const origin = frame.origin
  const angle = frame.angle
  const localPoly = block.polygon.map(p => worldToLocal(origin, angle, p))
  let uMin = Infinity
  let uMax = -Infinity
  let vMin = Infinity
  let vMax = -Infinity
  for (const p of localPoly) {
    if (p.u < uMin) uMin = p.u
    if (p.u > uMax) uMax = p.u
    if (p.v < vMin) vMin = p.v
    if (p.v > vMax) vMax = p.v
  }

  // Punktpruefung: innerhalb des Blocks, ausserhalb aller Schutzabstaende.
  // Wird sowohl fuer die Band-Vermessung als auch fuer die Endkontrolle genutzt.
  const innerTol = 0.06
  const pointAllowed = p => {
    if (!pointInPolygon(p, block.polygon)) return false
    for (let i = 0; i < block.edges.length; i++) {
      const e = block.edges[i]
      if (distancePointToSegment(p, e.a, e.b).distance < edgeClearances[i] + innerTol) return false
    }
    for (const c of circles) {
      if (Math.hypot(p.x - c.x, p.z - c.z) < c.radius + innerTol) return false
    }
    return true
  }

  // Zeilenweise Vermessung im lokalen Frame: fuer jedes Band wird der nutzbare
  // U-Bereich abgetastet und anschliessend mit variablen Grundstuecksbreiten
  // gefuellt. So werden schraege/gekruemmte Blockraender ausgenutzt.
  const uStep = 1.25
  const candidates = []
  const localRectToWorld = (cu, cv, w, d) => rectPolygon(localToWorld(origin, angle, cu, cv), w, d, angle)
  const vFactors = [-0.5, -0.25, 0, 0.25, 0.5]
  const runBands = cfg => {
    let v = vMin + rng() * 1.2
    let guardRows = 0
    while (v + cfg.minDepth * 0.75 <= vMax + 0.01 && guardRows++ < cfg.maxRows && candidates.length < maxPlots) {
      const isLargeDepth = rng() < largePlotChance
      // 2B-2: leicht staerkere Tiefen- und Breitenvariation, damit Grundstuecke
      // nicht wie ein gleichfoermiges Raster wirken (schmale, breite, tiefe
      // und grosse Parzellen wechseln sich ab).
      const depth = isLargeDepth
        ? Math.min(cfg.maxDepth * largePlotDepthFactor, Math.max(cfg.minDepth, cfg.maxDepth) * (0.95 + 0.2 * rng()))
        : lerp(cfg.minDepth, cfg.maxDepth, Math.pow(rng(), 0.9))
      const vc = v + depth / 2
      const intervals = []
      let startU = null
      let lastOkU = null
      // Abtastung an den tatsaechlichen Rechteckraendern (vc +/- depth/2),
      // damit die Bandvermessung exakt zur Endkontrolle rectClearanceOk passt.
      for (let u = uMin; u <= uMax + uStep * 0.5; u += uStep) {
        let ok = true
        const edgeU = Math.min(u, uMax)
        for (const f of vFactors) {
          const p = localToWorld(origin, angle, edgeU, vc + f * depth)
          if (!pointAllowed(p)) {
            ok = false
            break
          }
        }
        if (ok) {
          if (startU === null) startU = edgeU
          lastOkU = edgeU
        } else if (startU !== null) {
          intervals.push([startU, lastOkU])
          startU = null
          lastOkU = null
        }
      }
      if (startU !== null) intervals.push([startU, lastOkU])

      for (const [rawA, rawB] of intervals) {
        const a = rawA + 0.7
        const b = rawB - 0.7
        if (b - a < cfg.minWidth * 0.8) continue
        let u = a
        let guardCols = 0
        while (u + cfg.minWidth * 0.8 <= b && guardCols++ < 30 && candidates.length < maxPlots) {
          const wantLarge = rng() < largePlotChance * 0.9
          const baseWidth = lerp(cfg.minWidth, cfg.maxWidth, rng())
          const narrowPlot = !wantLarge && rng() < 0.16
          let width = wantLarge ? baseWidth * largePlotWidthFactor : baseWidth * (narrowPlot ? 0.82 : 1)
          if (u + width > b) width = b - u
          if (width < cfg.minWidth * 0.8) break
          const area = width * depth
          if (area >= cfg.minArea) {
            const poly = localRectToWorld(u + width / 2, vc, width, depth)
            if (rectClearanceOk(poly, block, edgeClearances, circles, block.polygon)) {
              candidates.push({ u: u + width / 2, v: vc, width, depth, polygon: poly, area })
            }
          }
          u += width + cfg.plotGap * (0.65 + 0.7 * rng())
        }
      }
      v += depth + cfg.rowGap * (0.7 + 0.6 * rng())
    }
  }
  runBands({
    minWidth: minPlotWidth, maxWidth: maxPlotWidth,
    minDepth: minPlotDepth, maxDepth: maxPlotDepth,
    plotGap, rowGap, minArea: minPlotArea, maxRows: 30,
  })
  // Nachfassen mit kleineren Grundstuecken, falls die regulaere Vermessung
  // (z. B. bei schmalen oder schraegen Bloecken) keine Kandidaten findet.
  if (!candidates.length) {
    runBands({
      minWidth: minPlotWidth * 0.65, maxWidth: maxPlotWidth * 0.75,
      minDepth: minPlotDepth * 0.65, maxDepth: maxPlotDepth * 0.75,
      plotGap: plotGap * 0.6, rowGap: rowGap * 0.6,
      minArea: Math.min(minPlotArea, 16), maxRows: 40,
    })
  }
  if (!candidates.length) {
    runBands({
      minWidth: minPlotWidth * 0.45, maxWidth: maxPlotWidth * 0.55,
      minDepth: minPlotDepth * 0.45, maxDepth: maxPlotDepth * 0.55,
      plotGap: plotGap * 0.4, rowGap: rowGap * 0.4,
      minArea: Math.min(minPlotArea, 10), maxRows: 50,
    })
  }

  // Letzte Absicherung: sehr schmale oder stark zugeschnittene urbane
  // Bloecke erhalten ein kleines Restgrundstueck im nutzbaren Innenbereich.
  if (!candidates.length) {
    const sizes = [...new Set([
      Math.min(4, minPlotWidth * 0.45), 3, 2.2, 1.6, 1.1, 0.75,
    ].map(v => Math.round(v * 10) / 10).filter(v => v >= 0.6))].sort((a, b) => b - a)
    for (const size of sizes) {
      let found = null
      const step = Math.max(0.55, size * 0.4)
      for (let v = vMin; v <= vMax + 1e-6 && !found; v += step) {
        for (let u = uMin; u <= uMax + 1e-6; u += step) {
          const poly = localRectToWorld(u, v, size, size)
          let ok = true
          const c0 = poly[0]
          const c2 = poly[2]
          const samples = [...poly, { x: (c0.x + c2.x) / 2, z: (c0.z + c2.z) / 2 }]
          for (const pt of samples) { if (!pointAllowed(pt)) { ok = false; break } }
          if (!ok) continue
          if (!rectClearanceOk(poly, block, edgeClearances, circles, block.polygon)) continue
          found = { u, v, width: size, depth: size, polygon: poly, area: size * size }
          break
        }
      }
      if (found) { candidates.push(found); break }
    }
  }

  // Eckgrundstuecke: jede Blockecke markiert das naechste noch nicht
  // zugeordnete Grundstueck (hoechstens eines pro Ecke).
  const cornerPlotIdx = new Set()
  for (const vertex of block.polygon) {
    let best = -1
    let bestDist = Infinity
    for (let i = 0; i < candidates.length; i++) {
      if (cornerPlotIdx.has(i)) continue
      const poly = candidates[i].polygon
      const d = pointInPolygon(vertex, poly) ? 0 : pointToPolygonEdgesDistance(vertex, poly).distance
      if (d < bestDist) {
        bestDist = d
        best = i
      }
    }
    if (best >= 0 && bestDist <= cornerMaxDistance) cornerPlotIdx.add(best)
  }

  const largeThreshold = options.largePlotArea ?? Math.max(320, ((minPlotWidth + maxPlotWidth) / 2) * ((minPlotDepth + maxPlotDepth) / 2) * 1.6)
  const plots = candidates.map((cand, idx) => {
    const center = localToWorld(origin, angle, cand.u, cand.v)
    const isCorner = cornerPlotIdx.has(idx)
    const isLarge = cand.area >= largeThreshold || cand.width > maxPlotWidth * 1.25
    const kind = isCorner ? 'corner' : isLarge ? 'largePlot' : 'standard'
    const aspect = cand.width / Math.max(0.1, cand.depth)
    let shape = 'standard'
    if (isLarge) shape = 'large'
    else if (aspect <= 0.76) shape = 'narrow'
    else if (aspect >= 1.5) shape = 'longFront'
    else if (aspect >= 1.22) shape = 'wide'
    if (isCorner) shape = 'corner'
    return {
      id: block.id + '-plot-' + idx,
      blockId: block.id,
      index: idx,
      center,
      angle,
      width: cand.width,
      depth: cand.depth,
      area: cand.area,
      aspect: Math.round(aspect * 100) / 100,
      shape,
      polygon: cand.polygon,
      kind,
      isCorner,
      isLarge,
      reservedFor: null,
      buildingId: null,
    }
  })
  return plots
}

// Prueft, ob ein Polygon sicher innerhalb eines Grundstuecks liegt.
export function plotContainsPolygon(plot, polygon, clearance = 0.25) {
  for (const p of polygon) {
    if (!pointInPolygon(p, plot.polygon)) return false
    if (pointToPolygonEdgesDistance(p, plot.polygon).distance < clearance - 1e-6) return false
  }
  for (let i = 0; i < polygon.length; i++) {
    const a = polygon[i]
    const b = polygon[(i + 1) % polygon.length]
    const len = dist(a, b)
    const steps = Math.max(1, Math.ceil(len / 2))
    for (let k = 1; k < steps; k++) {
      const p = { x: lerp(a.x, b.x, k / steps), z: lerp(a.z, b.z, k / steps) }
      if (!pointInPolygon(p, plot.polygon)) return false
      if (pointToPolygonEdgesDistance(p, plot.polygon).distance < clearance - 1e-6) return false
    }
  }
  return true
}

export { TAU }
