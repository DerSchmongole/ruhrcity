// Dekoration: Baeume, Buesche und Banke in Freiflaechen und auf freien
// Restflaechen zwischen Gebaeuden. Vermeidet Strassen, Gehwege, Grundstuecke
// mit Gebaeuden, Infrastrukturflaechen und Fusswege. Reine Datenlogik.
import {
  clamp,
  dist,
  pointInPolygon,
  pointToPolygonEdgesDistance,
  distancePointToSegment,
  minDistancePointToPolyline,
  polygonBoundingBox,
} from './geometry.js'

const TREE_COLORS = {
  park: ['#16a34a', '#15803d', '#22c55e', '#4d7c0f', '#65a30d', '#0f766e'],
  green: ['#16a34a', '#22c55e', '#4d7c0f', '#65a30d'],
  street: ['#22c55e', '#16a34a', '#3f6212', '#4d7c0f', '#65a30d', '#166534'],
  bush: ['#4d7c0f', '#3f6212', '#65a30d', '#166534', '#6b7280'],
}

function pointInsideBlock(p, block, clearances, extra) {
  if (!pointInPolygon(p, block.polygon)) return false
  for (let i = 0; i < block.edges.length; i++) {
    if (distancePointToSegment(p, block.edges[i].a, block.edges[i].b).distance < clearances[i] + extra) return false
  }
  return true
}

function outsidePolygons(p, polygons, margin) {
  if (!polygons || !polygons.length) return true
  for (const poly of polygons) {
    if (pointInPolygon(p, poly)) return false
    if (pointToPolygonEdgesDistance(p, poly).distance < margin) return false
  }
  return true
}

export function generateDecorations(ctx) {
  const {
    blocks, openSpaces, buildings, plotsByBlock, params, rng,
  } = ctx
  const trees = []
  const benches = []
  const blockById = new Map(blocks.map(b => [b.id, b]))
  const buildingsByBlock = new Map()
  for (const building of buildings) {
    if (!buildingsByBlock.has(building.blockId)) buildingsByBlock.set(building.blockId, [])
    buildingsByBlock.get(building.blockId).push(building)
  }
  const openByBlock = new Map(openSpaces.map(o => [o.blockId, o]))
  const maxTrees = clamp(Math.round(params.mapSize * 1.9), 500, 6000)
  let treeId = 0
  let benchId = 0

  const addTree = (x, z, kind, variant, scale, color, blockId, districtType, zone) => {
    if (trees.length >= maxTrees) return
    trees.push({
      id: 'tree-' + String(treeId++).padStart(4, '0'),
      x,
      z,
      kind,
      variant,
      scale,
      color,
      blockId,
      districtType,
      zone,
    })
  }

  // 1) Freiflaechen: Baeume/Buesche abseits der Fusswege.
  for (const space of openSpaces) {
    const block = blockById.get(space.blockId)
    if (!block) continue
    const clearances = block.edgeClearances || block.edges.map(() => 8)
    const density = space.treeDensity || 0.005
    const targets = Math.max(3, Math.round(block.area * density))
    const bbox = polygonBoundingBox(block.polygon)
    const step = Math.max(4.2, Math.sqrt(block.area / targets) * 0.95)
    for (let z = bbox.minZ + step * 0.4; z <= bbox.maxZ; z += step) {
      for (let x = bbox.minX + step * 0.4; x <= bbox.maxX; x += step) {
        const p = { x: x + (rng() - 0.5) * step * 0.75, z: z + (rng() - 0.5) * step * 0.75 }
        if (!pointInsideBlock(p, block, clearances, 0.8)) continue
        let onPath = false
        for (const path of space.paths) {
          if (minDistancePointToPolyline(p, path.points) < path.width / 2 + 0.9) {
            onPath = true
            break
          }
        }
        if (onPath) continue
        if (rng() < 0.26) {
          const color = TREE_COLORS.bush[Math.floor(rng() * TREE_COLORS.bush.length) % TREE_COLORS.bush.length]
          addTree(p.x, p.z, 'bush', Math.floor(rng() * 3), 0.7 + rng() * 0.7, color, block.id, block.districtType, space.kind)
        } else {
          const palette = space.kind === 'park' ? TREE_COLORS.park : TREE_COLORS.green
          const color = palette[Math.floor(rng() * palette.length) % palette.length]
          addTree(p.x, p.z, 'tree', Math.floor(rng() * 3), 0.85 + rng() * 0.85, color, block.id, block.districtType, space.kind)
        }
      }
    }
    // Banke entlang der Fusswege (leicht seitlich versetzt).
    for (const path of space.paths) {
      if (path.label !== 'Ringweg') continue
      const pts = path.points
      const count = Math.min(4, Math.max(2, Math.floor(pts.length / 4)))
      for (let k = 0; k < count; k++) {
        const segIdx = Math.floor(((k + 0.5) / count) * (pts.length - 1)) % (pts.length - 1)
        const a = pts[segIdx]
        const b = pts[segIdx + 1]
        const len = dist(a, b) || 1
        const mx = (a.x + b.x) / 2
        const mz = (a.z + b.z) / 2
        const nx = -(b.z - a.z) / len
        const nz = (b.x - a.x) / len
        const side = (block.centroid.x - mx) * nx + (block.centroid.z - mz) * nz >= 0 ? 1 : -1
        const offset = path.width / 2 + 1.2
        const p = { x: mx + nx * offset * side, z: mz + nz * offset * side }
        if (!pointInsideBlock(p, block, clearances, 1.0)) continue
        // 2B-2: enge Ringwege in kleinen Gruenflaechen koennen sich an Ecken
        // naehern; Bank nur setzen, wenn sie zu allen Wegen des Blocks Abstand haelt.
        let clearOfPaths = true
        for (const other of space.paths) {
          if (minDistancePointToPolyline(p, other.points) < other.width / 2 + 0.5) { clearOfPaths = false; break }
        }
        if (!clearOfPaths) continue
        benches.push({
          id: 'bench-' + String(benchId++).padStart(3, '0'),
          x: p.x,
          z: p.z,
          angle: Math.atan2(-(b.z - a.z), b.x - a.x),
          blockId: block.id,
          openSpaceId: space.id,
          districtType: block.districtType,
        })
      }
    }
  }

  // 2) Restgruen zwischen Gebaeuden (nur auf nicht reservierten Grundstuecken
  //    bzw. in den Zwischenraeumen; nie in Gebaeuden oder auf Infrastruktur).
  for (const block of blocks) {
    if (block.districtType === 'park') continue
    const space = openByBlock.get(block.id)
    const profile = block.district ? block.district.profile : null
    if (!profile || profile.density <= 0) continue
    const clearances = block.edgeClearances || block.edges.map(() => 8)
    const blockBuildings = buildingsByBlock.get(block.id) || []
    const plots = plotsByBlock.get(block.id) || []
    const reservedPolys = []
    for (const plot of plots) {
      if (!plot.reservedFor) continue
      reservedPolys.push(plot.polygon)
    }
    const density = profile.treeDensity * (params.openSpaceShare >= 0.25 ? 1.15 : 1)
    const targets = space ? 0 : Math.round(block.area * density)
    if (targets < 1) continue
    const bbox = polygonBoundingBox(block.polygon)
    const step = Math.max(5.5, Math.sqrt(block.area / targets) * 0.9)
    const buildingPolys = blockBuildings.map(b => b.footprint)
    for (let z = bbox.minZ + step * 0.5; z <= bbox.maxZ; z += step) {
      for (let x = bbox.minX + step * 0.5; x <= bbox.maxX; x += step) {
        if (trees.length >= maxTrees) break
        if (rng() > 0.82) continue
        const p = { x: x + (rng() - 0.5) * step * 0.8, z: z + (rng() - 0.5) * step * 0.8 }
        if (!pointInsideBlock(p, block, clearances, 1.3)) continue
        if (reservedPolys.length && !outsidePolygons(p, reservedPolys, 0.8)) continue
        if (buildingPolys.length && !outsidePolygons(p, buildingPolys, 2.0)) continue
        const isBush = rng() < 0.34
        const palette = TREE_COLORS.street
        if (isBush) {
          const color = TREE_COLORS.bush[Math.floor(rng() * TREE_COLORS.bush.length) % TREE_COLORS.bush.length]
          addTree(p.x, p.z, 'bush', Math.floor(rng() * 3), 0.6 + rng() * 0.6, color, block.id, block.districtType, 'yard')
        } else {
          const color = palette[Math.floor(rng() * palette.length) % palette.length]
          addTree(p.x, p.z, 'tree', Math.floor(rng() * 3), 0.75 + rng() * 0.8, color, block.id, block.districtType, 'yard')
        }
      }
    }
  }

  return {
    trees,
    benches,
    counts: {
      trees: trees.filter(t => t.kind === 'tree').length,
      bushes: trees.filter(t => t.kind === 'bush').length,
      benches: benches.length,
    },
  }
}
