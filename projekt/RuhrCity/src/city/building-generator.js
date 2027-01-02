// Gebaeudeplatzierung auf freien Grundstuecken. Gebaeude variieren in Hoehe,
// Breite, Laenge, Form, Ausrichtung, Abstand und Typ. Die Hoehen werden so
// skaliert, dass der Mittelwert der durchschnittlichen Gebaeudehoehe entspricht.
// Reine Datenlogik ohne Three.js/DOM/Legacy-Bezug.
import {
  clamp,
  polygonArea,
  localToWorld,
  rectPolygon,
} from './geometry.js'
import { plotContainsPolygon } from './block-generator.js'
import {
  DISTRICT_PROFILES,
  BUILDING_TYPE_LABELS,
  pickWeighted,
} from './district-generator.js'

const COLOR_PALETTES = {
  downtown: ['#f9a8d4', '#f472b6', '#e879f9', '#c084fc', '#a78bfa', '#fda4af', '#fbcfe8'],
  commercial: ['#93c5fd', '#60a5fa', '#7dd3fc', '#67e8f9', '#bfdbfe', '#38bdf8', '#bae6fd'],
  residential: ['#fde68a', '#fca5a5', '#fdba74', '#fcd34d', '#d9f99d', '#fef3c7', '#fecdd3'],
  industrial: ['#fdba74', '#fb923c', '#d6d3d1', '#a8a29e', '#f59e0b', '#cbd5e1', '#e7e5e4'],
}

const SHAPE_DIVERSITY_ORDER = ['ushape', 'round', 'tower', 'lshape', 'hall', 'gable', 'stepped', 'rect']
const TYPE_SHAPES = {
  house: ['gable', 'rect', 'lshape'],
  townhouse: ['gable', 'rect', 'lshape'],
  duplex: ['gable', 'rect', 'lshape'],
  apartment: ['rect', 'lshape', 'ushape', 'stepped', 'tower', 'round'],
  office: ['tower', 'stepped', 'lshape', 'rect', 'ushape', 'round'],
  departmentStore: ['rect', 'stepped', 'lshape', 'ushape'],
  hotel: ['tower', 'stepped', 'lshape', 'ushape', 'rect'],
  mixedUse: ['stepped', 'lshape', 'rect', 'ushape', 'tower'],
  retail: ['rect', 'lshape', 'stepped', 'ushape'],
  warehouse: ['rect', 'lshape', 'stepped', 'hall'],
  factory: ['rect', 'lshape', 'stepped', 'hall'],
  logistics: ['rect', 'lshape', 'hall', 'stepped'],
  workshop: ['rect', 'lshape', 'stepped', 'hall'],
}

const TYPE_HEIGHT_MOD = {
  house: 0.82, townhouse: 0.9, duplex: 0.88,
  apartment: 1.0,
  office: 1.18, departmentStore: 0.95, hotel: 1.1, mixedUse: 1.04, retail: 0.86,
  warehouse: 0.72, factory: 0.78, logistics: 0.68, workshop: 0.7,
}

// 2B-2: Dichteneigung der Gebaeudetypen innerhalb des eigenen Viertelprofils.
// Positive Werte reagieren auf hoehere lokale Dichte, negative auf lockerere
// Nachbarschaft; die Gebaeudetypen bleiben im Profil des Viertels.
const TYPE_DENSITY_PREF = {
  residential: { apartment: 0.8, townhouse: 0.25, duplex: -0.5, house: -0.9 },
  commercial: { office: 0.7, hotel: 0.5, departmentStore: 0.2, mixedUse: 0.15, retail: 0.3, apartment: -0.7 },
  downtown: { office: 0.6, departmentStore: 0.3, hotel: 0.6, mixedUse: 0.1, apartment: -0.6 },
  industrial: { logistics: 0.4, warehouse: 0.2, factory: 0.1, workshop: -0.5 },
}

function transitionBuildingWeights(profile, localDensity) {
  const base = profile && profile.buildingTypes ? profile.buildingTypes : {}
  if (!Number.isFinite(localDensity) || !Number.isFinite(profile?.density)) return base
  const delta = clamp(localDensity - profile.density, -0.3, 0.3)
  if (Math.abs(delta) < 0.015) return base
  const prefs = TYPE_DENSITY_PREF[profile.type] || {}
  const weights = {}
  for (const [type, weight] of Object.entries(base)) {
    const pref = prefs[type] ?? 0
    weights[type] = weight * Math.exp(delta * 1.9 * pref)
  }
  return weights
}


function shadeHex(hex, factor) {
  const n = parseInt(hex.slice(1), 16)
  const r = clamp(Math.round(((n >> 16) & 255) * factor), 0, 255)
  const g = clamp(Math.round(((n >> 8) & 255) * factor), 0, 255)
  const b = clamp(Math.round((n & 255) * factor), 0, 255)
  return '#' + ((1 << 24) | (r << 16) | (g << 8) | b).toString(16).slice(1)
}

function localToWorldPoly(plot, points) {
  return points.map(p => localToWorld(plot.center, plot.angle, p.u, p.v))
}

function circlePolygon(center, rx, rz, segments = 16) {
  const pts = []
  for (let i = 0; i < segments; i++) {
    const a = (i / segments) * Math.PI * 2
    pts.push({ x: center.x + Math.cos(a) * rx, z: center.z + Math.sin(a) * rz })
  }
  return pts
}

function makePart(plot, u, v, width, depth, baseY, height, shape, color) {
  const c = localToWorld(plot.center, plot.angle, u, v)
  return {
    shape,
    x: c.x,
    z: c.z,
    u,
    v,
    width,
    depth,
    height,
    baseY,
    rotationY: plot.angle,
    color,
  }
}

function shapeAllowed(shape, plot) {
  const minDim = Math.min(plot.width, plot.depth)
  switch (shape) {
    case 'ushape': return plot.width >= 17 && plot.depth >= 13
    case 'tower': return plot.area >= 120 && plot.width >= 11 && plot.depth >= 11
    case 'round': return minDim >= 9
    case 'lshape': return plot.width >= 12 && plot.depth >= 12
    case 'gable': return minDim >= 9
    case 'hall': return plot.width >= 16 && plot.depth >= 13
    default: return true
  }
}

function chooseShape(type, profile, plot, rng, usedShapes) {
  const allowedByType = TYPE_SHAPES[type] || ['rect']
  const weights = {}
  for (const shape of allowedByType) {
    const w = profile.shapeWeights[shape]
    if (w && shapeAllowed(shape, plot)) weights[shape] = w
  }
  if (!Object.keys(weights).length) {
    return plot.width >= 12 && plot.depth >= 12 && rng() < 0.35 ? 'lshape' : 'rect'
  }
  // Formenvielfalt erhalten: Eine im Stadtbild noch fehlende, fuer Typ und
  // Grundstueck zulaessige Form wird an der ersten Gelegenheit aufgenommen.
  // Die Strassenhierarchie veraendert Grundstueckszuschnitte, ohne dass die
  // vorhandenen Formen zufaellig aus dem Stadtbild verschwinden sollen.
  if (usedShapes) {
    const missing = SHAPE_DIVERSITY_ORDER.find(shape => weights[shape] > 0 && !usedShapes.has(shape))
    if (missing) return missing
  }
  return pickWeighted(weights, rng) || 'rect'
}

// Erzeugt Grundriss und Bauteile fuer eine Gebaeudeform innerhalb eines Plots.
export function buildBuildingGeometry(plot, shape, height, color, rng) {
  const roofColor = shadeHex(color, 0.72)
  const accent = shadeHex(color, 0.88)
  const parts = []
  let footprint
  let localW = plot.width
  let localD = plot.depth

  if (shape === 'lshape') {
    const w = plot.width * 0.86
    const d = plot.depth * 0.78
    const notchW = w * (0.32 + 0.14 * rng())
    const notchD = d * (0.32 + 0.14 * rng())
    localW = w
    localD = d
    footprint = localToWorldPoly(plot, [
      { u: -w / 2, v: -d / 2 },
      { u: w / 2, v: -d / 2 },
      { u: w / 2, v: d / 2 - notchD },
      { u: w / 2 - notchW, v: d / 2 - notchD },
      { u: w / 2 - notchW, v: d / 2 },
      { u: -w / 2, v: d / 2 },
    ])
    parts.push(makePart(plot, 0, -notchD / 2, w, d - notchD, 0, height * 0.95, 'box', color))
    parts.push(makePart(plot, -notchW / 2, (d - notchD) / 2, w - notchW, notchD, 0, height * 0.9, 'box', accent))
    parts.push(makePart(plot, 0, -notchD / 2, w * 0.4, (d - notchD) * 0.35, height * 0.95, height * 0.05, 'box', roofColor))
  } else if (shape === 'ushape') {
    const w = plot.width * 0.86
    const d = plot.depth * 0.78
    const nw = w * (0.3 + 0.12 * rng())
    const nd = d * (0.36 + 0.12 * rng())
    localW = w
    localD = d
    footprint = localToWorldPoly(plot, [
      { u: -w / 2, v: -d / 2 },
      { u: w / 2, v: -d / 2 },
      { u: w / 2, v: d / 2 },
      { u: nw / 2, v: d / 2 },
      { u: nw / 2, v: d / 2 - nd },
      { u: -nw / 2, v: d / 2 - nd },
      { u: -nw / 2, v: d / 2 },
      { u: -w / 2, v: d / 2 },
    ])
    const wingW = (w - nw) / 2
    parts.push(makePart(plot, 0, -nd / 2, w, d - nd, 0, height, 'box', color))
    parts.push(makePart(plot, -(nw / 2 + wingW / 2), (d - nd) / 2, wingW, nd, 0, height * 0.93, 'box', accent))
    parts.push(makePart(plot, (nw / 2 + wingW / 2), (d - nd) / 2, wingW, nd, 0, height * 0.93, 'box', accent))
  } else if (shape === 'stepped') {
    const w1 = plot.width * 0.78
    const d1 = plot.depth * 0.74
    const f2 = 0.68 + 0.14 * rng()
    const f3 = 0.55 + 0.15 * rng()
    const w2 = w1 * f2
    const d2 = d1 * f2
    const w3 = w2 * f3
    const d3 = d2 * f3
    localW = w1
    localD = d1
    footprint = rectPolygon(plot.center, w1, d1, plot.angle)
    parts.push(makePart(plot, 0, 0, w1, d1, 0, height * 0.5, 'box', color))
    parts.push(makePart(plot, 0, 0, w2, d2, height * 0.5, height * 0.3, 'box', accent))
    parts.push(makePart(plot, 0, 0, w3, d3, height * 0.8, height * 0.2, 'box', roofColor))
  } else if (shape === 'tower') {
    const baseW = plot.width * 0.76
    const baseD = plot.depth * 0.7
    const shiftU = (rng() - 0.5) * baseW * 0.12
    const shiftV = (rng() - 0.5) * baseD * 0.12
    const towerW = baseW * (0.62 + 0.14 * rng())
    const towerD = baseD * (0.62 + 0.14 * rng())
    const podiumH = height * (0.12 + 0.08 * rng())
    const crownW = towerW * (0.5 + 0.15 * rng())
    const crownD = towerD * (0.5 + 0.15 * rng())
    const shaftH = height * 0.68
    let antennaH = height > 55 && rng() < 0.6 ? Math.min(3 + 4 * rng(), height * 0.1) : 0
    let crownH = height - podiumH - shaftH - antennaH
    if (crownH < 1.0) {
      antennaH = 0
      crownH = Math.max(0.8, height - podiumH - shaftH)
    }
    localW = baseW
    localD = baseD
    footprint = rectPolygon(plot.center, baseW, baseD, plot.angle)
    parts.push(makePart(plot, 0, 0, baseW, baseD, 0, podiumH, 'box', accent))
    parts.push(makePart(plot, shiftU, shiftV, towerW, towerD, podiumH, shaftH, 'box', color))
    parts.push(makePart(plot, shiftU, shiftV, crownW, crownD, podiumH + shaftH, crownH, 'box', roofColor))
    if (antennaH > 0) {
      parts.push(makePart(plot, shiftU, shiftV, 0.7, 0.7, podiumH + shaftH + crownH, antennaH, 'box', '#e2e8f0'))
    }
  } else if (shape === 'round') {
    const radius = Math.min(plot.width, plot.depth) * (0.34 + 0.06 * rng())
    localW = radius * 2
    localD = radius * 2
    footprint = circlePolygon(plot.center, radius, radius, 16)
    parts.push(makePart(plot, 0, 0, radius * 2, radius * 2, 0, height * 0.86, 'cylinder', color))
    parts.push(makePart(plot, 0, 0, radius * 1.3, radius * 1.3, height * 0.86, height * 0.14, 'cylinder', roofColor))
  } else if (shape === 'gable') {
    const w = plot.width * 0.76
    const d = plot.depth * 0.7
    const bodyH = height * 0.62
    const roof1 = height * 0.2
    const roof2 = Math.max(0.8, height - bodyH - roof1)
    localW = w
    localD = d
    footprint = rectPolygon(plot.center, w, d, plot.angle)
    parts.push(makePart(plot, 0, 0, w, d, 0, bodyH, 'box', color))
    parts.push(makePart(plot, 0, 0, w * 0.92, d * 0.9, bodyH, roof1, 'box', roofColor))
    parts.push(makePart(plot, 0, 0, w * 0.58, d * 0.6, bodyH + roof1, roof2, 'box', roofColor))
  } else if (shape === 'hall') {
    const w = plot.width * 0.84
    const d = plot.depth * 0.76
    const mainH = height * 0.68
    localW = w
    localD = d
    footprint = rectPolygon(plot.center, w, d, plot.angle)
    parts.push(makePart(plot, 0, 0, w, d, 0, mainH, 'box', color))
    parts.push(makePart(plot, 0, 0, w * 0.44, d * 0.62, mainH, Math.max(0.6, height - mainH), 'box', roofColor))
    parts.push(makePart(plot, w * 0.32, -d * 0.36, w * 0.2, d * 0.2, 0, mainH * 0.52, 'box', accent))
  } else {
    const w = plot.width * 0.78
    const d = plot.depth * 0.74
    localW = w
    localD = d
    footprint = rectPolygon(plot.center, w, d, plot.angle)
    parts.push(makePart(plot, 0, 0, w, d, 0, height, 'box', color))
    if (height > 14 && rng() < 0.55) {
      const roofH = Math.min(height * 0.08, 3.2)
      parts.push(makePart(plot, (rng() - 0.5) * w * 0.3, (rng() - 0.5) * d * 0.3, w * 0.28, d * 0.24, height - roofH, roofH, 'box', roofColor))
    }
  }

  return { footprint, parts, width: localW, depth: localD, footprintArea: polygonArea(footprint) }
}

export function placeBuildings(ctx) {
  const {
    blocks, plotsByBlock, params, rng,
  } = ctx
  const requested = params.buildingCount
  const candidates = []
  for (const block of blocks) {
    const district = block.district
    if (!district) continue
    const profile = DISTRICT_PROFILES[district.type] || DISTRICT_PROFILES.residential
    if (!profile || profile.density <= 0) continue
    const plots = plotsByBlock.get(block.id) || []
    for (const plot of plots) {
      if (plot.reservedFor) continue
      if (plot.area < 16 || Math.min(plot.width, plot.depth) < 4.5) continue
      // 2B-2: lokale Dichte aus dem Uebergangsfeld statt harter Viertelstufe.
      const localDensity = block.transitionLocal?.density ?? district.density ?? profile.density
      const densityWeight = Math.pow(clamp(localDensity, 0.05, 1.2), 1.55)
      const sizeFactor = 0.8 + 0.4 * clamp(plot.area / 230, 0, 1.6)
      const kindFactor = plot.kind === 'largePlot' ? 1.22 : plot.kind === 'corner' ? 1.04 : 1
      const weight = Math.max(0.05, densityWeight * sizeFactor * kindFactor)
      const u = rng()
      const key = -Math.log(Math.max(1e-9, 1 - u * 0.999999)) / weight
      candidates.push({ block, district, profile, plot, key, localDensity })
    }
  }
  candidates.sort((a, b) => (a.key - b.key) ||
    (a.block.index - b.block.index) || (a.plot.index - b.plot.index))
  const selected = candidates.slice(0, Math.min(requested, candidates.length))
  // Jedes Viertel mit verfuegbaren Grundstuecken erhaelt mindestens ein Gebaeude.
  const bestByDistrict = new Map()
  for (const cand of candidates) {
    if (!bestByDistrict.has(cand.district.id)) bestByDistrict.set(cand.district.id, cand)
  }
  const selectedByDistrict = new Map()
  for (const entry of selected) selectedByDistrict.set(entry.district.id, (selectedByDistrict.get(entry.district.id) || 0) + 1)
  for (const [districtId, best] of bestByDistrict) {
    if (selectedByDistrict.get(districtId)) continue
    if (selected.length < requested) {
      selected.push(best)
      selectedByDistrict.set(districtId, 1)
      continue
    }
    let replaceIdx = -1
    for (let i = selected.length - 1; i >= 0; i--) {
      if ((selectedByDistrict.get(selected[i].district.id) || 0) > 1) { replaceIdx = i; break }
    }
    if (replaceIdx >= 0) {
      const old = selected[replaceIdx]
      selectedByDistrict.set(old.district.id, selectedByDistrict.get(old.district.id) - 1)
      selected[replaceIdx] = best
      selectedByDistrict.set(districtId, 1)
    }
  }
  // 2B-2: jeder urbane Block mit bebaubaren Grundstuecken erhaelt mindestens
  // ein Gebaeude; ueberzaehlige Gebaeude werden aus stark besetzten Bloecken
  // abgezogen. So bleiben keine ungenutzten Baubloecke im Stadtgefuege.
  const selectedByBlock = new Map()
  for (const entry of selected) {
    selectedByBlock.set(entry.block.id, (selectedByBlock.get(entry.block.id) || 0) + 1)
  }
  const bestByBlock = new Map()
  for (const cand of candidates) {
    if (!bestByBlock.has(cand.block.id)) bestByBlock.set(cand.block.id, cand)
  }
  for (const [blockId, best] of bestByBlock) {
    if (selectedByBlock.get(blockId)) continue
    if (selected.length < requested) {
      selected.push(best)
      selectedByBlock.set(blockId, 1)
      continue
    }
    let replaceIdx = -1
    for (let i = selected.length - 1; i >= 0; i--) {
      const oldBlockId = selected[i].block.id
      if ((selectedByBlock.get(oldBlockId) || 0) > 1) { replaceIdx = i; break }
    }
    if (replaceIdx < 0) break
    const old = selected[replaceIdx]
    selectedByBlock.set(old.block.id, selectedByBlock.get(old.block.id) - 1)
    selected[replaceIdx] = best
    selectedByBlock.set(blockId, 1)
  }
  // Raeumliche Reihenfolge fuer stabile IDs.
  selected.sort((a, b) => (a.block.index - b.block.index) || (a.plot.index - b.plot.index))

  const usedShapes = new Set()
  const drafts = selected.map(entry => {
    const { block, district, profile, plot } = entry
    const type = pickWeighted(transitionBuildingWeights(profile, entry.localDensity), rng) || 'apartment'
    const shape = chooseShape(type, profile, plot, rng, usedShapes)
    usedShapes.add(shape)
    const baseVar = 0.55 + rng() * 0.95
    const shapeMod = shape === 'tower' ? 1.14 : shape === 'hall' ? 0.7 : shape === 'gable' ? 0.88 : 1
    const largeMod = plot.kind === 'largePlot' ? 1.08 : 1
    const heightMultiplier = block.transitionLocal?.heightMultiplier ?? profile.heightMultiplier
    const rawHeight = Math.max(3.5, params.averageBuildingHeight * heightMultiplier * (TYPE_HEIGHT_MOD[type] || 1) * shapeMod * largeMod * baseVar)
    const palette = COLOR_PALETTES[district.type] || COLOR_PALETTES.residential
    const color = palette[Math.floor(rng() * palette.length) % palette.length]
    return { block, district, profile, plot, type, shape, rawHeight, color }
  })

  // Globale Hoehenskalierung auf die durchschnittliche Gebaeudehoehe.
  const meanRaw = drafts.length ? drafts.reduce((s, d) => s + d.rawHeight, 0) / drafts.length : 0
  const scale = meanRaw > 0 ? params.averageBuildingHeight / meanRaw : 1
  const minHeight = Math.min(4, params.averageBuildingHeight * 0.6)
  for (const d of drafts) {
    d.height = Math.max(minHeight, Math.round(d.rawHeight * scale * 10) / 10)
  }
  // Nach dem Klemmen erneut leicht nachskalieren, damit der Mittelwert passt.
  if (drafts.length) {
    const mean = drafts.reduce((s, d) => s + d.height, 0) / drafts.length
    if (mean > 0 && Math.abs(mean - params.averageBuildingHeight) > 0.05) {
      const factor = params.averageBuildingHeight / mean
      for (const d of drafts) d.height = Math.max(minHeight, Math.round(d.height * factor * 10) / 10)
    }
  }

  const buildings = drafts.map((d, index) => {
    const { block, district, profile, plot, type, shape, color } = d
    // Leichte Ausrichtungsvariation je Gebaeude; faellt auf die Grundstuecks-
    // ausrichtung zurueck, wenn der Grundriss sonst nicht sicher passt.
    const angleDelta = (rng() - 0.5) * 0.12
    let geomPlot = { ...plot, angle: plot.angle + angleDelta }
    let geom = buildBuildingGeometry(geomPlot, shape, d.height, color, rng)
    if (!plotContainsPolygon(plot, geom.footprint, 0.2)) {
      geomPlot = plot
      geom = buildBuildingGeometry(geomPlot, shape, d.height, color, rng)
    }
    const id = 'bld-' + String(index).padStart(4, '0')
    plot.buildingId = id
    return {
      id,
      index,
      layer: 0,
      blockId: block.id,
      plotId: plot.id,
      districtId: district.id,
      districtType: district.type,
      districtName: district.name,
      type,
      typeLabel: BUILDING_TYPE_LABELS[type] || type,
      shape,
      height: d.height,
      floors: Math.max(1, Math.round(d.height / 3.4)),
      width: Math.round(geom.width * 100) / 100,
      depth: Math.round(geom.depth * 100) / 100,
      angle: geomPlot.angle,
      center: { x: plot.center.x, z: plot.center.z },
      footprint: geom.footprint,
      footprintArea: geom.footprintArea,
      plotArea: plot.area,
      parts: geom.parts,
      color,
      districtLabel: profile.label,
    }
  })

  return {
    buildings,
    requested,
    placed: buildings.length,
    capacity: candidates.length,
    plotsAvailable: candidates.length,
    heightScale: scale,
  }
}
