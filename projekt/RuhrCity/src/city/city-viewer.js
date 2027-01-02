// Eigenstaendige Three.js-Visualisierung des Organic City Generators.
// Unabhaengig vom Legacy-Spiel (keine Importe aus src/game oder main.js).
// Strassenflaechen, Markierungen und Gehwege werden direkt aus den
// Lane-/Road-Daten abgeleitet (Breite, Spuranzahl, Gehwegbreite, Markierung).
// Gebaeude, Baeume und Laternen nutzen InstancedMesh; entfernte Gebaeude
// werden als grobe Huelle (LOD) dargestellt.
import THREE from '../../vendor/three.module.js'
import { generateCity } from './city-generator.js'
import {
  CITY_VARIANT_LIST,
  CITY_VARIANTS,
  DEFAULT_CITY_PARAMETERS,
  resolveCityParameters,
  describeCityParameters,
  normalizeCityParameters,
} from './city-parameters.js'
import { ROAD_STYLE_DEFS, ROAD_STYLE_LIST } from './organic-road-generator.js'
import { DISTRICT_PROFILES } from './district-generator.js'
import { layerElevation } from '../map/network-types.js'
import { createWidthModel, getLaneSurface, getRoadCrossSection, sampleLaneSurface } from '../map/width-model.js'

const INTERSECTION_COLORS = {
  tJunction: '#fb923c',
  fourWay: '#94a3b8',
  largeIntersection: '#a78bfa',
  turnIntersection: '#f472b6',
  roundabout: '#22d3ee',
  rampJunction: '#34d399',
}

const MARKING_LABELS = {
  dualCarriageway: 'doppelte Mittellinie + gestrichelte Fahrstreifen',
  centerDashed: 'gestrichelte Mittellinie',
  centerSolid: 'durchgezogene Mittellinie + Randlinien',
  rampEdge: 'Randlinien + gestrichelte Mitte',
  none: 'keine Markierung',
}

const LANE_COLORS = {
  straight: '#facc15',
  left: '#fb923c',
  right: '#22d3ee',
  combined: '#e879f9',
  entry: '#34d399',
  exit: '#fb7185',
  ramp: '#f472b6',
  parking: '#c084fc',
}

const colorCache = new Map()
function col(hex) {
  let c = colorCache.get(hex)
  if (!c) {
    c = new THREE.Color(hex)
    colorCache.set(hex, c)
  }
  return c
}

function shadeHex(hex, factor) {
  const n = parseInt(hex.slice(1), 16)
  const r = Math.max(0, Math.min(255, Math.round(((n >> 16) & 255) * factor)))
  const g = Math.max(0, Math.min(255, Math.round(((n >> 8) & 255) * factor)))
  const b = Math.max(0, Math.min(255, Math.round((n & 255) * factor)))
  return '#' + ((1 << 24) | (r << 16) | (g << 8) | b).toString(16).slice(1)
}

function mixHex(a, b, t) {
  const na = parseInt(a.slice(1), 16)
  const nb = parseInt(b.slice(1), 16)
  const ch = shift => Math.round((((na >> shift) & 255) * (1 - t)) + (((nb >> shift) & 255) * t))
  return '#' + ((1 << 24) | (ch(16) << 16) | (ch(8) << 8) | ch(0)).toString(16).slice(1)
}

// ---------------------------------------------------------------------------
// Geometrie-Sammler: viele Flaechen in wenigen Draw Calls
// ---------------------------------------------------------------------------
class MeshBuilder {
  constructor() {
    this.positions = []
    this.colors = []
    this.indices = []
    this.vertexCount = 0
  }

  _vertex(x, y, z, color) {
    this.positions.push(x, y, z)
    this.colors.push(color.r, color.g, color.b)
    return this.vertexCount++
  }

  addQuad(a, b, c, d, color) {
    const i0 = this._vertex(a.x, a.y, a.z, color)
    const i1 = this._vertex(b.x, b.y, b.z, color)
    const i2 = this._vertex(c.x, c.y, c.z, color)
    const i3 = this._vertex(d.x, d.y, d.z, color)
    this.indices.push(i0, i1, i2, i0, i2, i3)
  }

  addTriangle(a, b, c, color) {
    const i0 = this._vertex(a.x, a.y, a.z, color)
    const i1 = this._vertex(b.x, b.y, b.z, color)
    const i2 = this._vertex(c.x, c.y, c.z, color)
    this.indices.push(i0, i1, i2)
  }

  build() {
    const geo = new THREE.BufferGeometry()
    geo.setAttribute('position', new THREE.Float32BufferAttribute(this.positions, 3))
    geo.setAttribute('color', new THREE.Float32BufferAttribute(this.colors, 3))
    geo.setIndex(this.indices)
    geo.computeBoundingSphere()
    return geo
  }
}

function addRibbon(mb, a, b, width, color) {
  const dx = b.x - a.x
  const dz = b.z - a.z
  const len = Math.hypot(dx, dz)
  if (len < 1e-6) return
  const nx = -dz / len
  const nz = dx / len
  const hw = width / 2
  mb.addQuad(
    { x: a.x + nx * hw, y: a.y, z: a.z + nz * hw },
    { x: a.x - nx * hw, y: a.y, z: a.z - nz * hw },
    { x: b.x - nx * hw, y: b.y, z: b.z - nz * hw },
    { x: b.x + nx * hw, y: b.y, z: b.z + nz * hw },
    color,
  )
}

// Linie parallel zur Strasse, optional gestrichelt.
function addOffsetLine(mb, a, b, offset, width, color, opts = {}) {
  const dx = b.x - a.x
  const dz = b.z - a.z
  const len = Math.hypot(dx, dz)
  if (len < 1e-6) return
  const nx = -dz / len
  const nz = dx / len
  const y0 = a.y
  const y1 = b.y
  const pa = { x: a.x + nx * offset, z: a.z + nz * offset }
  const pb = { x: b.x + nx * offset, z: b.z + nz * offset }
  if (!opts.dashed) {
    addRibbon(mb, { x: pa.x, y: y0, z: pa.z }, { x: pb.x, y: y1, z: pb.z }, width, color)
    return
  }
  const on = opts.on ?? 3.0
  const off = opts.off ?? 5.0
  let t = opts.phase ?? 0
  while (t < len) {
    const t2 = Math.min(len, t + on)
    if (t2 - t > 0.2) {
      const f0 = t / len
      const f1 = t2 / len
      addRibbon(mb,
        { x: pa.x + (pb.x - pa.x) * f0, y: y0 + (y1 - y0) * f0, z: pa.z + (pb.z - pa.z) * f0 },
        { x: pa.x + (pb.x - pa.x) * f1, y: y0 + (y1 - y0) * f1, z: pa.z + (pb.z - pa.z) * f1 },
        width, color)
    }
    t += on + off
  }
}

function addDisc(mb, cx, cz, radius, segments, y, color, yInner = y) {
  const center = { x: cx, y: yInner, z: cz }
  for (let i = 0; i < segments; i++) {
    const a0 = (i / segments) * Math.PI * 2
    const a1 = ((i + 1) / segments) * Math.PI * 2
    mb.addTriangle(center,
      { x: cx + Math.cos(a0) * radius, y, z: cz + Math.sin(a0) * radius },
      { x: cx + Math.cos(a1) * radius, y, z: cz + Math.sin(a1) * radius }, color)
  }
}

function addRing(mb, cx, cz, rIn, rOut, segments, y, color) {
  for (let i = 0; i < segments; i++) {
    const a0 = (i / segments) * Math.PI * 2
    const a1 = ((i + 1) / segments) * Math.PI * 2
    mb.addQuad(
      { x: cx + Math.cos(a0) * rIn, y, z: cz + Math.sin(a0) * rIn },
      { x: cx + Math.cos(a0) * rOut, y, z: cz + Math.sin(a0) * rOut },
      { x: cx + Math.cos(a1) * rOut, y, z: cz + Math.sin(a1) * rOut },
      { x: cx + Math.cos(a1) * rIn, y, z: cz + Math.sin(a1) * rIn },
      color,
    )
  }
}

function addPolygonFan(mb, polygon, centroid, y, color) {
  const c = centroid || { x: polygon.reduce((s, p) => s + p.x, 0) / polygon.length, z: polygon.reduce((s, p) => s + p.z, 0) / polygon.length }
  for (let i = 0; i < polygon.length; i++) {
    const a = polygon[i]
    const b = polygon[(i + 1) % polygon.length]
    mb.addTriangle(
      { x: c.x, y, z: c.z },
      { x: a.x, y, z: a.z },
      { x: b.x, y, z: b.z },
      color,
    )
  }
}

function localPoint(center, angle, u, v) {
  const c = Math.cos(angle)
  const s = Math.sin(angle)
  return { x: center.x + u * c + v * s, z: center.z - u * s + v * c }
}

// Hoehe einer Strasse an Punkt p (Rampen steigen von Ebene 0 auf Ebene 1).
function roadSurfaceY(road, styleKey, point, lift = 0) {
  if (styleKey === 'ramp') {
    const dx = road.end.x - road.start.x
    const dz = road.end.z - road.start.z
    const len2 = dx * dx + dz * dz || 1
    const t = Math.max(0, Math.min(1, ((point.x - road.start.x) * dx + (point.z - road.start.z) * dz) / len2))
    return layerElevation(1) * (1 - t) + lift
  }
  return layerElevation(road.layer) + lift
}

function makeLabel(text, { color = '#e2e8f0', height = 10, background = 'rgba(7, 14, 26, 0.82)' } = {}) {
  const canvas = document.createElement('canvas')
  const ctx = canvas.getContext('2d')
  const fontPx = 44
  ctx.font = '700 ' + fontPx + 'px system-ui, "Segoe UI", sans-serif'
  const padding = 22
  const textWidth = Math.ceil(ctx.measureText(text).width)
  canvas.width = Math.max(8, textWidth + padding * 2)
  canvas.height = fontPx + padding * 2
  ctx.font = '700 ' + fontPx + 'px system-ui, "Segoe UI", sans-serif'
  ctx.fillStyle = background
  ctx.beginPath()
  if (typeof ctx.roundRect === 'function') ctx.roundRect(2, 2, canvas.width - 4, canvas.height - 4, 20)
  else ctx.rect(2, 2, canvas.width - 4, canvas.height - 4)
  ctx.fill()
  ctx.strokeStyle = 'rgba(255,255,255,0.18)'
  ctx.lineWidth = 3
  ctx.stroke()
  ctx.fillStyle = color
  ctx.textBaseline = 'middle'
  ctx.textAlign = 'center'
  ctx.fillText(text, canvas.width / 2, canvas.height / 2 + 2)
  const texture = new THREE.CanvasTexture(canvas)
  texture.colorSpace = THREE.SRGBColorSpace
  texture.minFilter = THREE.LinearFilter
  const material = new THREE.SpriteMaterial({ map: texture, transparent: true, depthTest: false, depthWrite: false })
  const sprite = new THREE.Sprite(material)
  sprite.scale.set((canvas.width / canvas.height) * height, height, 1)
  sprite.renderOrder = 30
  return sprite
}

// ---------------------------------------------------------------------------
// Weltaufbau fuer eine Stadt
// ---------------------------------------------------------------------------
// G1-A2b: zentrale Sichtbreiten. Ohne Modell gilt die markierte Legacy-Altoptik;
// mit Strict-Modell kommen Asphaltbreite/Spurbreite unveraendert aus width-v1.
export function cityViewerRoadWidth(road, widthModel = null) {
  if (!widthModel) return road.width
  const cross = getRoadCrossSection(widthModel, road.id)
  if (!cross) throw new Error('CityViewer: WidthModel liefert keinen Querschnitt fuer "' + road.id + '"')
  return cross.referenceWidthM
}

export function cityViewerLaneOverlayWidth(lane, road, widthModel = null, s = null) {
  if (!widthModel) {
    return lane.isInternal
      ? 2.2
      : Math.max(1.1, Math.min(3.3, (road.width / Math.max(1, road.laneCount)) * 0.8))
  }
  const surface = getLaneSurface(widthModel, lane.id)
  if (!surface || !Number.isFinite(surface.maxWidthM)) {
    throw new Error('CityViewer: WidthModel liefert keine Spurbreite fuer "' + lane.id + '"')
  }
  // Strict ohne s (Bestandsaufrufer): Maximalbreite. Der Overlay-Aufbau uebergibt
  // je Polyliniensegment die lokale Bogenlaenge s und erhaelt so die Profilbreite
  // (Taper) statt einer konstanten Maximalbreite.
  if (s === null || s === undefined) return surface.maxWidthM
  const maxS = Number.isFinite(lane.length) && lane.length > 0 ? lane.length : 0
  const sample = sampleLaneSurface(widthModel, lane.id, Math.max(0, Math.min(maxS, s)))
  if (!sample || !Number.isFinite(sample.widthM)) {
    throw new Error('CityViewer: WidthModel liefert keine Profilbreite fuer "' + lane.id + '"')
  }
  return sample.widthM
}

function addRoadMarkings(mb, road, styleInfo, style, y0, y1, widthModel = null) {
  const marking = styleInfo.marking
  let cross = null
  if (widthModel) {
    cross = getRoadCrossSection(widthModel, road.id)
    if (!cross) throw new Error('CityViewer: WidthModel liefert keinen Querschnitt fuer "' + road.id + '"')
  }
  const width = cross ? cross.referenceWidthM : road.width
  const a = { x: road.start.x, y: y0 + 0.032, z: road.start.z }
  const b = { x: road.end.x, y: y1 + 0.032, z: road.end.z }
  const white = col('#e5edf7')
  const yellow = col('#f8c23c')
  const edgeOff = width / 2 - 0.32
  if (marking === 'dualCarriageway') {
    // G1-A2b: Strict nutzt Median/Spurgrenzen aus dem Querschnitt; Legacy
    // behaelt die markierte Altoptik (Median aus styleInfo, uniforme Spuren).
    const medianW = cross ? cross.median.widthM : (styleInfo.medianWidth || 1.0)
    const halfGap = medianW / 2
    addOffsetLine(mb, a, b, halfGap + 0.08, 0.13, yellow)
    addOffsetLine(mb, a, b, -(halfGap + 0.08), 0.13, yellow)
    if (cross) {
      const posLanes = cross.lanes.filter(l => l.centerOffsetM > 0).sort((x, y) => x.index - y.index)
      for (let k = 1; k < posLanes.length; k++) {
        const off = (posLanes[k - 1].centerOffsetM + posLanes[k].centerOffsetM) / 2
        addOffsetLine(mb, a, b, off, 0.12, white, { dashed: true, on: 3.0, off: 5.0 })
        addOffsetLine(mb, a, b, -off, 0.12, white, { dashed: true, on: 3.0, off: 5.0 })
      }
    } else {
      const lanesPerDir = Math.max(1, Math.round(road.laneCount / 2))
      const carriageway = (width - medianW) / 2
      const laneW = carriageway / lanesPerDir
      for (let k = 1; k < lanesPerDir; k++) {
        const off = halfGap + k * laneW
        addOffsetLine(mb, a, b, off, 0.12, white, { dashed: true, on: 3.0, off: 5.0 })
        addOffsetLine(mb, a, b, -off, 0.12, white, { dashed: true, on: 3.0, off: 5.0 })
      }
    }
    addOffsetLine(mb, a, b, edgeOff, 0.12, white)
    addOffsetLine(mb, a, b, -edgeOff, 0.12, white)
  } else if (marking === 'centerDashed') {
    addOffsetLine(mb, a, b, 0, 0.13, white, { dashed: true, on: 2.5, off: 4.5 })
  } else if (marking === 'centerSolid') {
    addOffsetLine(mb, a, b, 0, 0.13, white)
    addOffsetLine(mb, a, b, edgeOff, 0.11, white)
    addOffsetLine(mb, a, b, -edgeOff, 0.11, white)
  } else if (marking === 'rampEdge') {
    addOffsetLine(mb, a, b, 0, 0.12, white, { dashed: true, on: 2.5, off: 4.0 })
    addOffsetLine(mb, a, b, edgeOff, 0.13, white)
    addOffsetLine(mb, a, b, -edgeOff, 0.13, white)
  }
}

function instancedMesh(geometry, material, items) {
  const mesh = new THREE.InstancedMesh(geometry, material, items.length)
  const dummy = new THREE.Object3D()
  for (let i = 0; i < items.length; i++) {
    const it = items[i]
    dummy.position.set(it.x, it.y, it.z)
    dummy.rotation.set(0, it.rotationY || 0, 0)
    dummy.scale.set(it.sx, it.sy, it.sz)
    dummy.updateMatrix()
    mesh.setMatrixAt(i, dummy.matrix)
    mesh.setColorAt(i, col(it.color || '#cbd5e1'))
  }
  mesh.instanceMatrix.needsUpdate = true
  if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true
  mesh.computeBoundingSphere?.()
  return mesh
}

function buildCityWorld(root, city) {
  const world = new THREE.Group()
  world.name = 'city-world'
  const net = city.network
  const mapSize = city.params.mapSize
  const styleByRoadId = city.roadStyles.styleByRoadId
  const plotById = new Map(city.plots.map(p => [p.id, p]))
  const districtColors = {}
  for (const [type, profile] of Object.entries(DISTRICT_PROFILES)) districtColors[type] = profile.color

  // --- Boden -------------------------------------------------------------
  const ground = new THREE.Mesh(
    new THREE.PlaneGeometry(mapSize * 1.5, mapSize * 1.5),
    new THREE.MeshBasicMaterial({ color: 0x0c1524 }),
  )
  ground.rotation.x = -Math.PI / 2
  ground.position.set(city.layout.center.x, -0.08, city.layout.center.z)
  world.add(ground)

  // --- Blockflaechen (nach Nutzung/Viertel eingefaerbt) -------------------
  const blockBuilder = new MeshBuilder()
  for (const block of city.blocks) {
    let hex
    if (block.usage === 'openSpace') hex = '#123f27'
    else if (block.usage === 'infrastructure') hex = '#343941'
    else {
      const base = districtColors[block.districtType] || '#64748b'
      hex = shadeHex(base, 0.34)
    }
    addPolygonFan(blockBuilder, block.polygon, block.centroid, 0.012, col(hex))
  }
  const blockMesh = new THREE.Mesh(blockBuilder.build(), new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.DoubleSide }))
  world.add(blockMesh)

  // --- Freiflaechen, Fusswege, Infrastruktur-Grundflaechen -----------------
  const openBuilder = new MeshBuilder()
  for (const space of city.openSpaces) {
    const hex = space.kind === 'centralPlaza' ? '#565b63' : space.kind === 'green' ? '#17603a' : '#1a6b3d'
    addPolygonFan(openBuilder, space.polygon, space.centroid, 0.02, col(hex))
  }
  world.add(new THREE.Mesh(openBuilder.build(), new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.DoubleSide })))

  const pathBuilder = new MeshBuilder()
  const pathColor = col('#d6c7a1')
  for (const path of city.paths) {
    for (let i = 0; i < path.points.length - 1; i++) {
      const a = path.points[i]
      const b = path.points[i + 1]
      addRibbon(pathBuilder, { x: a.x, y: 0.032, z: a.z }, { x: b.x, y: 0.032, z: b.z }, path.width, pathColor)
    }
  }
  const pathMesh = new THREE.Mesh(pathBuilder.build(), new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.DoubleSide }))
  world.add(pathMesh)

  const infraGroundBuilder = new MeshBuilder()
  const stallColor = col('#cbd5e1')
  for (const site of city.infrastructure) {
    if (site.structural) continue
    const hex = site.kind === 'parkingLot' ? '#3d4859' : site.kind === 'serviceYard' ? '#494540' : site.kind === 'utility' ? '#3a4149' : '#333e4d'
    for (const plotId of site.plotIds || []) {
      const plot = plotById.get(plotId)
      if (!plot) continue
      addPolygonFan(infraGroundBuilder, plot.polygon, plot.center, 0.027, col(hex))
      if (site.kind === 'parkingLot') {
        // Parkplatzmarkierung aus Grundstuecksdaten
        const stripes = Math.max(3, Math.floor(plot.width / 3))
        for (let k = 1; k < stripes; k++) {
          const u = -plot.width / 2 + (k / stripes) * plot.width
          const p0 = localPoint(plot.center, plot.angle, u, -plot.depth * 0.34)
          const p1 = localPoint(plot.center, plot.angle, u, plot.depth * 0.34)
          addRibbon(infraGroundBuilder, { x: p0.x, y: 0.034, z: p0.z }, { x: p1.x, y: 0.034, z: p1.z }, 0.14, stallColor)
        }
      }
    }
  }
  world.add(new THREE.Mesh(infraGroundBuilder.build(), new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.DoubleSide })))

  // --- Strassen, Gehwege, Markierungen ------------------------------------
  const roadBuilder = new MeshBuilder()
  const sidewalkBuilder = new MeshBuilder()
  const markingBuilder = new MeshBuilder()
  const roads = net.getAllRoads()
  const widthMode = net.widthMode === 'strict' ? 'strict' : 'legacy'
  const widthModel = widthMode === 'strict'
    ? (typeof net.getWidthModel === 'function' ? net.getWidthModel() : createWidthModel(net, { mode: 'strict' }))
    : null
  // Phase 6: Strassenhoehen aus den Spurhoehen (Rampen startY/endY), damit
  // Parkhaus- und Tiefgaragenrampen geneigt statt flach gezeichnet werden.
  const laneYByRoad = new Map()
  for (const lane of net.getAllLanes()) {
    if (lane.isInternal || laneYByRoad.has(lane.roadId)) continue
    laneYByRoad.set(lane.roadId, { startY: lane.startY, endY: lane.endY })
  }
  for (const road of roads) {
    const styleInfo = styleByRoadId[road.id]
    const styleKey = styleInfo ? styleInfo.style : null
    const style = styleKey ? ROAD_STYLE_DEFS[styleKey] : null
    const laneY = laneYByRoad.get(road.id)
    const hasLaneY = laneY && Number.isFinite(laneY.startY) && Number.isFinite(laneY.endY)
    const yStart = (hasLaneY ? laneY.startY : (styleKey === 'ramp' ? layerElevation(1) : layerElevation(road.layer))) + 0.05
    const yEnd = (hasLaneY ? laneY.endY : (styleKey === 'ramp' ? layerElevation(0) : layerElevation(road.layer))) + 0.05
    const a = { x: road.start.x, y: yStart, z: road.start.z }
    const b = { x: road.end.x, y: yEnd, z: road.end.z }
    const asphaltHex = styleInfo ? mixHex('#243044', styleInfo.color, 0.22) : '#243044'
    const roadWidth = cityViewerRoadWidth(road, widthModel)
    addRibbon(roadBuilder, a, b, roadWidth, col(asphaltHex))
    const sidewalk = styleInfo ? styleInfo.sidewalkWidth : 1.5
    if (sidewalk > 0.08) {
      const sidewalkColor = col(styleKey === 'residential' ? '#64705f' : '#5f6b7c')
      const sideA = { x: a.x, y: a.y + 0.028, z: a.z }
      const sideB = { x: b.x, y: b.y + 0.028, z: b.z }
      const off = roadWidth / 2 + sidewalk / 2
      addOffsetLine(sidewalkBuilder, sideA, sideB, off, sidewalk, sidewalkColor)
      addOffsetLine(sidewalkBuilder, sideA, sideB, -off, sidewalk, sidewalkColor)
    }
    if (styleInfo) addRoadMarkings(markingBuilder, road, styleInfo, style || {}, yStart, yEnd, widthModel)
  }
  const roadMesh = new THREE.Mesh(roadBuilder.build(), new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.DoubleSide }))
  const sidewalkMesh = new THREE.Mesh(sidewalkBuilder.build(), new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.DoubleSide }))
  const markingMesh = new THREE.Mesh(markingBuilder.build(), new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.DoubleSide }))
  world.add(sidewalkMesh, roadMesh, markingMesh)

  // --- Kreuzungen (Groesse und Typ aus den Netzdaten) ----------------------
  const ixBuilder = new MeshBuilder()
  const asphaltIx = col('#2b384b')
  for (const ix of city.intersections) {
    const y = layerElevation(ix.layer) + 0.072
    addDisc(ixBuilder, ix.x, ix.z, ix.radius, 30, y, asphaltIx)
    if (ix.type === 'roundabout') {
      addDisc(ixBuilder, ix.x, ix.z, Math.max(2.2, ix.radius - 4.4), 24, y + 0.006, col('#3e5a43'))
    }
    addRing(ixBuilder, ix.x, ix.z, Math.max(0.5, ix.radius - 0.75), ix.radius, 40, y + 0.014, col(INTERSECTION_COLORS[ix.type] || '#e2e8f0'))
  }
  for (const site of city.infrastructure) {
    if (site.kind === 'trafficHub' && site.radius) {
      addRing(ixBuilder, site.x, site.z, site.radius - 0.5, site.radius, 44, layerElevation(site.layer || 0) + 0.095, col('#22d3ee'))
    }
  }
  world.add(new THREE.Mesh(ixBuilder.build(), new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.DoubleSide })))

  // --- Phase 6: Parkhaus-/Tiefgaragen-Strukturen und Parkplaetze -----------
  const garageBuilder = new MeshBuilder()
  const addPoly = (mb, footprint, y, color) => {
    if (!Array.isArray(footprint) || footprint.length < 3) return
    let cx = 0
    let cz = 0
    for (const p of footprint) { cx += p.x; cz += p.z }
    cx /= footprint.length
    cz /= footprint.length
    const center = { x: cx, y, z: cz }
    for (let i = 0; i < footprint.length; i++) {
      const a = footprint[i]
      const b = footprint[(i + 1) % footprint.length]
      mb.addTriangle(center, { x: a.x, y, z: a.z }, { x: b.x, y, z: b.z }, color)
    }
  }
  for (const garage of city.parkingGarages || []) {
    for (const structure of garage.structures || []) {
      const layer = structure.layer ?? 0
      if (structure.kind === 'parkingLevel') {
        addPoly(garageBuilder, structure.footprint, (structure.floorY ?? layerElevation(layer)) + 0.06, col(layer < 0 ? '#2b3850' : '#37455c'))
      } else if (structure.kind === 'garageRoof' || structure.kind === 'undergroundCap') {
        const y = Number.isFinite(structure.y) ? structure.y : layerElevation(layer) + 0.35
        addPoly(garageBuilder, structure.footprint, y, col(structure.kind === 'undergroundCap' ? '#1b2638' : '#55637a'))
      } else if (structure.kind === 'ramp' && Array.isArray(structure.points)) {
        addRibbon(garageBuilder, structure.points[0], structure.points[structure.points.length - 1], structure.width || 3, col('#6d6188'))
      }
    }
    for (const area of garage.collisionAreas || []) {
      if (area.kind !== 'wall' || !area.start || !area.end) continue
      const y0 = area.minY ?? layerElevation(area.layer ?? 0)
      const y1 = area.maxY ?? (y0 + 3)
      garageBuilder.addQuad(
        { x: area.start.x, y: y0, z: area.start.z },
        { x: area.end.x, y: y0, z: area.end.z },
        { x: area.end.x, y: y1, z: area.end.z },
        { x: area.start.x, y: y1, z: area.start.z },
        col((area.layer ?? 0) < 0 ? '#3f4d66' : '#59677f'),
      )
    }
    for (const spot of garage.spots || []) {
      const y = (spot.y ?? layerElevation(spot.layer ?? 0)) + 0.11
      const w = (spot.width || 2.5) * 0.45
      const l = (spot.length || 5) * 0.43
      const a = spot.heading ?? spot.angle ?? 0
      const c = Math.cos(a)
      const sa = Math.sin(a)
      const pt = (u, v) => ({ x: spot.x + u * c + v * sa, y, z: spot.z - u * sa + v * c })
      garageBuilder.addQuad(pt(-w, -l), pt(w, -l), pt(w, l), pt(-w, l), col('#22c55e'))
    }
  }
  world.add(new THREE.Mesh(garageBuilder.build(), new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.DoubleSide, transparent: true, opacity: 0.78 })))

  // --- Gebaeude als InstancedMesh je Viertel (raeumliche Gruppierung) ------
  const buildingMaterial = new THREE.MeshLambertMaterial({ color: 0xffffff })
  const boxGeo = new THREE.BoxGeometry(1, 1, 1)
  const cylGeo = new THREE.CylinderGeometry(0.5, 0.5, 1, 12)
  const districtGroups = []
  for (const district of city.districts) {
    const districtBuildings = city.buildings.filter(b => b.districtId === district.id)
    const boxItems = []
    const cylItems = []
    const coarseItems = []
    for (const b of districtBuildings) {
      for (const part of b.parts) {
        const item = {
          x: part.x,
          y: part.baseY + part.height / 2,
          z: part.z,
          sx: part.width,
          sy: Math.max(0.2, part.height),
          sz: part.depth,
          rotationY: part.rotationY,
          color: part.color,
        }
        if (part.shape === 'cylinder') cylItems.push(item)
        else boxItems.push(item)
      }
      coarseItems.push({
        x: b.center.x,
        y: b.height / 2,
        z: b.center.z,
        sx: b.width,
        sy: b.height,
        sz: b.depth,
        rotationY: b.angle,
        color: b.color,
      })
    }
    const group = { districtId: district.id, centroid: district.centroid, detail: [], coarse: null }
    if (boxItems.length) {
      const mesh = instancedMesh(boxGeo, buildingMaterial, boxItems)
      world.add(mesh)
      group.detail.push(mesh)
    }
    if (cylItems.length) {
      const mesh = instancedMesh(cylGeo, buildingMaterial, cylItems)
      world.add(mesh)
      group.detail.push(mesh)
    }
    if (coarseItems.length) {
      const mesh = instancedMesh(boxGeo, buildingMaterial, coarseItems)
      mesh.visible = false
      world.add(mesh)
      group.coarse = mesh
    }
    districtGroups.push(group)
  }

  // --- Infrastruktur-Bauteile (Parkhaeuser, Tiefgaragen, Versorgung) ------
  const infraBox = []
  const infraCyl = []
  for (const site of city.infrastructure) {
    for (const part of site.parts || []) {
      const item = {
        x: part.x,
        y: part.baseY + part.height / 2,
        z: part.z,
        sx: part.width,
        sy: part.height,
        sz: part.depth,
        rotationY: part.rotationY,
        color: part.color,
      }
      if (part.shape === 'cylinder') infraCyl.push(item)
      else infraBox.push(item)
    }
  }
  if (infraBox.length) world.add(instancedMesh(boxGeo, buildingMaterial, infraBox))
  if (infraCyl.length) world.add(instancedMesh(cylGeo, buildingMaterial, infraCyl))

  // --- Rampenpfeiler / Brueckenstuetzen -----------------------------------
  const pillarItems = []
  for (const road of roads) {
    const styleInfo = styleByRoadId[road.id]
    if (!styleInfo) continue
    if (styleInfo.style === 'upperDeck' || styleInfo.style === 'ramp') {
      const steps = 4
      for (let k = 1; k <= steps; k++) {
        const t = k / (steps + 1)
        const x = road.start.x + (road.end.x - road.start.x) * t
        const z = road.start.z + (road.end.z - road.start.z) * t
        const height = roadSurfaceY(road, styleInfo.style, { x, z }, 0) - 0.05
        if (height < 0.5) continue
        pillarItems.push({ x, y: height / 2, z, sx: 1.2, sy: height, sz: 1.2, rotationY: 0, color: '#526072' })
      }
    }
  }
  if (pillarItems.length) world.add(instancedMesh(boxGeo, new THREE.MeshLambertMaterial({ color: 0xffffff }), pillarItems))

  // --- Dekoration: Baeume, Buesche, Banke (InstancedMesh) -----------------
  const crownGeo = new THREE.IcosahedronGeometry(1, 0)
  const trunkGeo = new THREE.CylinderGeometry(0.28, 0.4, 1, 6)
  const decoMaterial = new THREE.MeshLambertMaterial({ color: 0xffffff })
  const crownItems = []
  const trunkItems = []
  for (const t of city.decorations.trees) {
    const s = t.scale || 1
    if (t.kind === 'tree') {
      const crownR = (2.3 + 1.5 * (s - 0.85)) * (s > 1 ? 1.05 : 1)
      const trunkH = 2.1 + 1.0 * s
      trunkItems.push({ x: t.x, y: trunkH / 2, z: t.z, sx: 1, sy: trunkH, sz: 1, rotationY: 0, color: '#5b4636' })
      crownItems.push({ x: t.x, y: trunkH + crownR * 0.72, z: t.z, sx: crownR, sy: crownR * (0.9 + 0.12 * t.variant), sz: crownR, rotationY: t.variant * 0.7, color: t.color })
    } else {
      const r = 1.15 + 0.85 * s
      crownItems.push({ x: t.x, y: r * 0.55, z: t.z, sx: r, sy: r * 0.72, sz: r, rotationY: t.variant * 0.9, color: t.color })
    }
  }
  const treeGroup = new THREE.Group()
  treeGroup.name = 'decorations'
  if (trunkItems.length) treeGroup.add(instancedMesh(trunkGeo, decoMaterial, trunkItems))
  if (crownItems.length) treeGroup.add(instancedMesh(crownGeo, decoMaterial, crownItems))
  const benchItems = city.decorations.benches.map(b => ({ x: b.x, y: 0.3, z: b.z, sx: 1.9, sy: 0.5, sz: 0.6, rotationY: b.angle, color: '#8a5a2b' }))
  if (benchItems.length) treeGroup.add(instancedMesh(boxGeo, decoMaterial, benchItems))
  world.add(treeGroup)

  // --- Viertelnamen ------------------------------------------------------
  const labelsGroup = new THREE.Group()
  labelsGroup.name = 'district-labels'
  const labelHeight = Math.max(8, mapSize * 0.013)
  for (const district of city.districts) {
    const profile = DISTRICT_PROFILES[district.type]
    const sprite = makeLabel(profile.label + ' · ' + district.name, {
      color: profile.color,
      height: labelHeight,
      background: 'rgba(7, 14, 26, 0.86)',
    })
    sprite.position.set(district.centroid.x, labelHeight * 2.4, district.centroid.z)
    labelsGroup.add(sprite)
  }
  for (const site of city.rampSites) {
    const sprite = makeLabel('Rampe · Hochstraße (Ebene 0 → 1)', {
      color: '#f9a8d4',
      height: labelHeight * 0.85,
      background: 'rgba(40, 12, 32, 0.86)',
    })
    sprite.position.set(site.lowStart.x, 15, site.lowStart.z)
    labelsGroup.add(sprite)
  }
  world.add(labelsGroup)

  // --- optionales Fahrspur-Overlay (aus echten Lane-Daten) ---------------
  let laneOverlay = null
  const buildLaneOverlay = () => {
    if (laneOverlay) return laneOverlay
    const lb = new MeshBuilder()
    const roadById = new Map(roads.map(r => [r.id, r]))
    for (const lane of net.getAllLanes()) {
      if (!lane.polyline || lane.polyline.length < 2) continue
      const road = roadById.get(lane.roadId)
      const styleInfo = road ? styleByRoadId[road.id] : null
      const styleKey = styleInfo ? styleInfo.style : null
      const cum = [0]
      for (let i = 1; i < lane.polyline.length; i++) {
        cum.push(cum[i - 1] + Math.hypot(lane.polyline[i].x - lane.polyline[i - 1].x, lane.polyline[i].z - lane.polyline[i - 1].z))
      }
      const polyLen = cum[cum.length - 1] || 0
      const sScale = Number.isFinite(lane.length) && lane.length > 0 && polyLen > 0 ? lane.length / polyLen : 1
      const hex = lane.isInternal ? (LANE_COLORS[lane.type] || '#fde68a') : (lane.travel === 'forward' ? '#38bdf8' : '#fb923c')
      const c = col(hex)
      const lift = 0.14
      for (let i = 0; i < lane.polyline.length - 1; i++) {
        const p = lane.polyline[i]
        const q = lane.polyline[i + 1]
        const laneStartY = Number.isFinite(lane.startY) ? lane.startY : null
        const laneEndY = Number.isFinite(lane.endY) ? lane.endY : null
        const useLaneY = laneStartY !== null && laneEndY !== null && (lane.type === 'ramp' || styleKey === 'garageRamp' || lane.layer !== 0)
        const t0 = lane.polyline.length > 1 ? i / (lane.polyline.length - 1) : 0
        const t1 = lane.polyline.length > 1 ? (i + 1) / (lane.polyline.length - 1) : 1
        const y0 = useLaneY ? laneStartY + (laneEndY - laneStartY) * t0 + lift : (road ? roadSurfaceY(road, styleKey, p, lift) : layerElevation(lane.layer) + lift)
        const y1 = useLaneY ? laneStartY + (laneEndY - laneStartY) * t1 + lift : (road ? roadSurfaceY(road, styleKey, q, lift) : layerElevation(lane.layer) + lift)
        const sMid = ((cum[i] + cum[i + 1]) / 2) * sScale
        const laneW = cityViewerLaneOverlayWidth(lane, road, widthModel, sMid)
        addRibbon(lb, { x: p.x, y: y0, z: p.z }, { x: q.x, y: y1, z: q.z }, laneW, c)
      }
    }
    const mesh = new THREE.Mesh(lb.build(), new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.DoubleSide, transparent: true, opacity: 0.82, depthWrite: false }))
    mesh.visible = false
    mesh.renderOrder = 5
    laneOverlay = mesh
    return mesh
  }

  return {
    world,
    districtGroups,
    labelsGroup,
    treeGroup,
    laneOverlay,
    buildLaneOverlay,
    lodDistance: mapSize * 1.45,
  }
}

// ---------------------------------------------------------------------------
// Kamera (eigener Orbit-Controller, keine externe Bibliothek)
// ---------------------------------------------------------------------------
function createCameraRig(root, canvas, camera) {
  const view = {
    target: new THREE.Vector3(0, 0, 0),
    azimuth: 0.62,
    polar: 0.84,
    distance: 1500,
  }
  const defaults = { targetX: 0, targetZ: 0, azimuth: 0.62, polar: 0.84, distance: 1500 }
  let mapSize = 1700
  let center = { x: 0, z: 0 }
  let minDistance = 272
  let maxDistance = 4080
  const apply = () => {
    const sinP = Math.sin(view.polar)
    camera.position.set(
      view.target.x + view.distance * sinP * Math.sin(view.azimuth),
      view.target.y + view.distance * Math.cos(view.polar),
      view.target.z + view.distance * sinP * Math.cos(view.azimuth),
    )
    camera.lookAt(view.target)
  }
  const reset = () => {
    view.target.set(defaults.targetX, 0, defaults.targetZ)
    view.azimuth = defaults.azimuth
    view.polar = defaults.polar
    view.distance = defaults.distance
    apply()
  }
  const setCity = (city, options = {}) => {
    mapSize = city.params.mapSize
    center = { x: city.layout.center.x, z: city.layout.center.z }
    const azimuth = Number.isFinite(options.azimuth) ? options.azimuth : 0.62
    const polar = Number.isFinite(options.polar) ? options.polar : 0.84
    const zoom = Number.isFinite(options.zoom) ? Math.max(0.18, Math.min(2.2, options.zoom)) : 1
    // Stadt leicht nach rechts ruecken, damit das HUD sie nicht verdeckt.
    const shift = mapSize * 0.125
    defaults.targetX = center.x - Math.cos(azimuth) * shift
    defaults.targetZ = center.z + Math.sin(azimuth) * shift
    defaults.azimuth = azimuth
    defaults.polar = polar
    defaults.distance = mapSize * 0.92 * zoom
    minDistance = mapSize * 0.12
    maxDistance = mapSize * 2.4
    reset()
  }
  let drag = null
  canvas.addEventListener('pointerdown', ev => {
    drag = { id: ev.pointerId, x: ev.clientX, y: ev.clientY, pan: ev.button === 2 || ev.shiftKey }
    canvas.setPointerCapture?.(ev.pointerId)
  })
  canvas.addEventListener('pointermove', ev => {
    if (!drag || drag.id !== ev.pointerId) return
    const dx = ev.clientX - drag.x
    const dy = ev.clientY - drag.y
    drag.x = ev.clientX
    drag.y = ev.clientY
    if (drag.pan) {
      const scale = view.distance * 0.0012
      const cosA = Math.cos(view.azimuth)
      const sinA = Math.sin(view.azimuth)
      view.target.x -= (dx * cosA - dy * sinA) * scale
      view.target.z -= (-dx * sinA - dy * cosA) * scale
      const limit = mapSize * 0.6
      view.target.x = Math.max(center.x - limit, Math.min(center.x + limit, view.target.x))
      view.target.z = Math.max(center.z - limit, Math.min(center.z + limit, view.target.z))
    } else {
      view.azimuth -= dx * 0.006
      view.polar = Math.max(0.12, Math.min(1.44, view.polar - dy * 0.005))
    }
    apply()
  })
  const endDrag = ev => {
    if (drag && drag.id === ev.pointerId) drag = null
  }
  canvas.addEventListener('pointerup', endDrag)
  canvas.addEventListener('pointercancel', endDrag)
  canvas.addEventListener('contextmenu', ev => ev.preventDefault())
  canvas.addEventListener('wheel', ev => {
    ev.preventDefault()
    view.distance = Math.max(minDistance, Math.min(maxDistance, view.distance * Math.exp(ev.deltaY * 0.001)))
    apply()
  }, { passive: false })
  canvas.addEventListener('dblclick', reset)
  return { view, apply, reset, setCity, defaults }
}

// ---------------------------------------------------------------------------
// HUD
// ---------------------------------------------------------------------------
function buildPanel(root, city, state) {
  const panel = root.getElementById('panel')
  if (!panel) return
  panel.innerHTML = ''
  const el = (tag, cls, text) => {
    const node = root.createElement(tag)
    if (cls) node.className = cls
    if (text !== undefined) node.textContent = text
    return node
  }
  const dotRow = (color, text) => {
    const row = el('div', 'legend-row')
    const sw = el('span', 'swatch')
    sw.style.background = color
    row.append(sw, el('span', '', text))
    return row
  }
  const stats = city.stats
  const validation = city.validation

  panel.append(el('h1', '', 'Ruhr City · Organische Stadtgenerierung'))
  panel.append(el('p', 'sub', city.name + (city.variant ? ' · Variante "' + city.variant + '"' : ' · Standardparameter') + ' · Signatur ' + city.signature))
  panel.append(el('p', 'params', describeCityParameters(city.params)))

  // Varianten & Seed
  const controls = el('div', 'variant-box')
  controls.append(el('h2', '', 'Stadtvariante (gleicher Generator)'))
  const btnRow = el('div', 'variant-row')
  const variantOptions = [{ key: null, label: 'Standard' }, ...CITY_VARIANT_LIST.map(v => ({ key: v.key, label: v.label }))]
  for (const opt of variantOptions) {
    const btn = el('button', 'variant-btn' + (state.variantKey === opt.key ? ' active' : ''), opt.label)
    btn.type = 'button'
    btn.dataset.variant = opt.key || 'default'
    btn.addEventListener('click', () => state.onSelectVariant(opt.key))
    btnRow.append(btn)
  }
  controls.append(btnRow)
  const seedRow = el('div', 'seed-row')
  const seedInput = el('input', 'seed-input')
  seedInput.type = 'number'
  seedInput.min = '0'
  seedInput.max = '4294967295'
  seedInput.value = String(city.params.seed)
  seedInput.setAttribute('aria-label', 'Seed')
  const genBtn = el('button', 'variant-btn', 'Mit Seed generieren')
  genBtn.type = 'button'
  genBtn.addEventListener('click', () => {
    const value = Number(seedInput.value)
    state.onSelectVariant(state.variantKey, Number.isFinite(value) ? value : city.params.seed)
  })
  seedRow.append(el('span', 'seed-label', 'Seed'), seedInput, genBtn)
  controls.append(seedRow)
  panel.append(controls)

  // Kennzahlen
  const statsBox = el('div', 'stats')
  const stat = (label, value) => {
    const cell = el('div', 'stat')
    cell.append(el('b', '', String(value)), el('span', '', label))
    return cell
  }
  statsBox.append(
    stat('Blöcke', stats.blocks),
    stat('Viertel', stats.districts),
    stat('Gebäude', stats.buildings + ' / ' + stats.buildingsRequested),
    stat('Straßen', stats.roads),
    stat('Kreuzungen', stats.intersections),
    stat('Grundstücke', stats.plots),
    stat('Ø Höhe', stats.averageBuildingHeightActual + ' m'),
    stat('Freiflächen', Math.round(stats.openSpaceShare * 100) + '%'),
    stat('Infrastruktur', Math.round(stats.infrastructureShare * 100) + '%'),
    stat('Bäume', stats.trees),
    stat('Büsche', stats.bushes),
    stat('Generierung', Math.round(stats.generationMs) + ' ms'),
  )
  panel.append(statsBox)

  const vBox = el('div', 'validation ' + (validation.valid ? 'ok' : 'bad'))
  vBox.append(el('h2', '', validation.valid ? 'Validierung: gültig' : 'Validierung: ' + validation.errors.length + ' Fehler'))
  vBox.append(el('p', '', '0 Fehler · ' + validation.warnings.length + ' Warnungen · ' + validation.stats.nodes + ' Knoten, ' +
    validation.stats.roads + ' Straßen, ' + validation.stats.lanes + ' Spuren (' + validation.stats.internalLanes + ' intern), ' +
    validation.stats.intersections + ' Kreuzungen, ' + stats.layerConnections + ' Ebenenverbindungen'))
  if (!validation.valid) {
    const list = el('ul', 'errors')
    for (const err of validation.errors.slice(0, 10)) list.append(el('li', '', '[' + err.code + '] ' + err.message))
    vBox.append(list)
  }
  panel.append(vBox)

  if (city.warnings && city.warnings.length) {
    const warnBox = el('div', 'warnings')
    warnBox.append(el('h2', '', 'Hinweise'))
    for (const w of city.warnings) warnBox.append(el('p', '', w))
    panel.append(warnBox)
  }

  // Anzeige-Optionen
  const display = el('div', 'display-box')
  display.append(el('h2', '', 'Anzeige'))
  const laneLabel = el('label', 'toggle')
  const laneCheck = el('input')
  laneCheck.type = 'checkbox'
  laneCheck.checked = !!state.initialLanes
  laneCheck.addEventListener('change', () => state.onToggleLanes(laneCheck.checked))
  laneLabel.append(laneCheck, el('span', '', 'Fahrspur-Overlay (echte Lane-Daten, blau = vorwärts, orange = rückwärts, innen = Abbiegemanöver)'))
  display.append(laneLabel)
  const labelLabel = el('label', 'toggle')
  const labelCheck = el('input')
  labelCheck.type = 'checkbox'
  labelCheck.checked = true
  labelCheck.addEventListener('change', () => state.onToggleLabels(labelCheck.checked))
  labelLabel.append(labelCheck, el('span', '', 'Viertelnamen anzeigen'))
  display.append(labelLabel)
  panel.append(display)

  // Generierungsschritte
  const stepsBox = el('div', 'steps')
  stepsBox.append(el('h2', '', 'Generierungsreihenfolge'))
  const ol = el('ol', 'step-list')
  for (const step of city.generationSteps) {
    ol.append(el('li', '', step.label + ' — ' + step.summary + ' (' + step.durationMs + ' ms)'))
  }
  stepsBox.append(ol)
  panel.append(stepsBox)

  // Viertel
  const districtBox = el('div', 'districts')
  districtBox.append(el('h2', '', 'Stadtviertel'))
  for (const district of city.districts) {
    const profile = DISTRICT_PROFILES[district.type]
    const count = city.buildings.filter(b => b.districtId === district.id).length
    const row = dotRow(profile.color, profile.label + ': ' + district.name + ' · ' + district.blockCount + ' Blöcke · ' + count + ' Gebäude')
    row.title = profile.description
    districtBox.append(row)
  }
  districtBox.append(el('h2', '', 'Flächen & Infrastruktur'))
  const kinds = city.features.infrastructureKinds
  districtBox.append(el('p', 'note', Object.entries(kinds).map(([k, v]) => v + '× ' + k).join(' · ')))
  districtBox.append(el('p', 'note', city.openSpaces.length + ' Freiflächen (' + city.stats.paths + ' Fußwege), ' +
    city.rampSites.length + ' Rampen mit Ebenenverbindung (Ebene 0 → 1)'))
  panel.append(districtBox)

  // Legende Strassenstile
  const legend = el('div', 'legend')
  legend.append(el('h2', '', 'Straßenstile (Breite · Spuren · Gehweg · Markierung)'))
  for (const style of ROAD_STYLE_LIST) {
    if (!city.features.roadStyles.includes(style.key)) continue
    legend.append(dotRow(style.color, style.label + ': ' + style.laneCount + ' Spuren · ' + style.width.toFixed(1) + ' m · Gehweg ' +
      style.sidewalkWidth.toFixed(1) + ' m · ' + (MARKING_LABELS[style.marking] || style.marking)))
  }
  legend.append(el('h2', '', 'Kreuzungen'))
  for (const [type, count] of Object.entries(city.features.intersectionTypes)) {
    legend.append(dotRow(INTERSECTION_COLORS[type] || '#e2e8f0', type + ' (' + count + '×)'))
  }
  legend.append(el('h2', '', 'Viertelfarben'))
  for (const [type, profile] of Object.entries(DISTRICT_PROFILES)) {
    legend.append(dotRow(profile.color, profile.label))
  }
  panel.append(legend)

  const help = el('div', 'controls')
  help.append(el('h2', '', 'Steuerung'))
  help.append(el('p', '', 'Linke Maustaste ziehen = drehen · Mausrad = zoomen · Shift+Ziehen oder rechte Maustaste = verschieben · Doppelklick = zurücksetzen'))
  help.append(el('p', 'note', 'Entfernte Viertel werden als grobe Gebäudehüllen dargestellt (LOD). Alle Straßenbreiten, Markierungen, Gehwege und Kreuzungsradien stammen aus den erzeugten Netz- und Lane-Daten. Das Legacy-Grid bleibt unverändert unter RuhrCity.html erreichbar.'))
  panel.append(help)
}

// ---------------------------------------------------------------------------
// Start
// ---------------------------------------------------------------------------
export function startCityViewer(root) {
  const canvas = root.getElementById('view')
  const panel = root.getElementById('panel')
  if (!canvas) return null
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true })
  renderer.setPixelRatio(Math.min(root.defaultView?.devicePixelRatio || 1, 1.6))
  renderer.setSize(canvas.clientWidth || 1280, canvas.clientHeight || 720, false)
  renderer.setClearColor(0x0a1220, 1)

  const scene = new THREE.Scene()
  scene.add(new THREE.HemisphereLight(0xcfe4ff, 0x1a2436, 1.55))
  const sun = new THREE.DirectionalLight(0xffffff, 1.45)
  sun.position.set(400, 700, 250)
  scene.add(sun)
  const camera = new THREE.PerspectiveCamera(48, 1, 0.5, 12000)

  let currentCity = null
  let rig = null
  let frameHandle = 0
  let frames = 0
  let dynamic = null
  let variantKey = null
  let viewOptions = {}
  const rigController = createCameraRig(root, canvas, camera)

  const disposeWorld = () => {
    if (!dynamic) return
    scene.remove(dynamic.world)
    dynamic.world.traverse(obj => {
      if (obj.geometry && obj.geometry !== undefined) obj.geometry.dispose?.()
      if (obj.material) {
        const mats = Array.isArray(obj.material) ? obj.material : [obj.material]
        for (const mat of mats) {
          if (mat.map) mat.map.dispose?.()
          mat.dispose?.()
        }
      }
    })
    dynamic = null
  }

  const resize = () => {
    const w = canvas.clientWidth || root.defaultView?.innerWidth || 1280
    const h = canvas.clientHeight || root.defaultView?.innerHeight || 720
    renderer.setSize(w, h, false)
    camera.aspect = w / Math.max(1, h)
    camera.updateProjectionMatrix()
  }
  root.defaultView?.addEventListener?.('resize', resize)

  const updateLod = () => {
    if (!dynamic || !currentCity) return
    const threshold = dynamic.lodDistance
    for (const group of dynamic.districtGroups) {
      const dx = camera.position.x - group.centroid.x
      const dy = camera.position.y
      const dz = camera.position.z - group.centroid.z
      const dist = Math.hypot(dx, dy, dz)
      const far = dist > threshold
      for (const mesh of group.detail) mesh.visible = !far
      if (group.coarse) group.coarse.visible = far
    }
  }

  const applyThemeForCity = city => {
    const mapSize = city.params.mapSize
    scene.fog = new THREE.Fog(0x0a1220, mapSize * 1.15, mapSize * 2.6)
    camera.near = 0.5
    camera.far = mapSize * 4
    camera.updateProjectionMatrix()
    sun.position.set(city.layout.center.x + mapSize * 0.35, mapSize * 0.8, city.layout.center.z + mapSize * 0.25)
  }

  const loop = () => {
    frameHandle = root.defaultView?.requestAnimationFrame?.(loop) || setTimeout(loop, 16)
    if (!dynamic || !currentCity) return
    updateLod()
    renderer.render(scene, camera)
    frames++
    const info = renderer.info.render
    const perfNode = panel?.querySelector?.('#render-info')
    if (perfNode && frames % 30 === 0) {
      perfNode.textContent = 'Draw Calls: ' + info.calls + ' · Dreiecke: ' + Math.round(info.triangles).toLocaleString('de-DE')
    }
    if (frames === 2) {
      const vw = root.defaultView
      if (vw) {
        vw.__RUHR_CITY__ = {
          ready: true,
          signature: currentCity.signature,
          variant: currentCity.variant,
          widthMode: currentCity.widthMode,
          params: currentCity.params,
          valid: currentCity.validation.valid,
          errors: currentCity.validation.errors.length,
          stats: currentCity.stats,
          features: currentCity.features,
          generationSteps: currentCity.generationSteps.map(s => ({ step: s.step, key: s.key, status: s.status, durationMs: s.durationMs })),
          render: { calls: info.calls, triangles: info.triangles },
        }
      }
      if (perfNode) {
        perfNode.textContent = 'Draw Calls: ' + info.calls + ' · Dreiecke: ' + Math.round(info.triangles).toLocaleString('de-DE')
      }
    }
  }

  const loadCity = (input, requestedVariantKey) => {
    const city = generateCity({ ...(input || {}), widthMode: viewOptions.widthMode })
    currentCity = city
    variantKey = requestedVariantKey
    disposeWorld()
    frames = 0
    dynamic = buildCityWorld(root, city)
    scene.add(dynamic.world)
    applyThemeForCity(city)
    rig = rigController
    rig.setCity(city, viewOptions)
    resize()
    rig.apply()
    renderer.render(scene, camera)

    const state = {
      variantKey,
      initialLanes: !!viewOptions.lanes,
      onSelectVariant: (key, seedOverride) => {
        const baseParams = key === null ? DEFAULT_CITY_PARAMETERS : CITY_VARIANTS[key].params
        const next = { ...baseParams }
        if (seedOverride !== undefined) next.seed = seedOverride
        const input = key === null ? normalizeCityParameters(next) : { variant: key, seed: next.seed }
        syncUrl(key, next.seed)
        try {
          loadCity(input, key)
        } catch (err) {
          showError(root, err)
        }
      },
      onToggleLanes: checked => {
        if (!dynamic) return
        if (checked) {
          const overlay = dynamic.buildLaneOverlay()
          if (!overlay.parent) dynamic.world.add(overlay)
          overlay.visible = true
        } else if (dynamic.laneOverlay) {
          dynamic.laneOverlay.visible = false
        }
      },
      onToggleLabels: checked => {
        if (dynamic) dynamic.labelsGroup.visible = checked
      },
    }
    buildPanel(root, city, state)
    if (viewOptions.lanes) {
      const overlay = dynamic.buildLaneOverlay()
      if (!overlay.parent) dynamic.world.add(overlay)
      overlay.visible = true
    }
    const renderInfo = root.createElement('p')
    renderInfo.id = 'render-info'
    renderInfo.className = 'render-info'
    renderInfo.textContent = 'Draw Calls: … · Dreiecke: …'
    root.getElementById('panel')?.append(renderInfo)
    if (root.defaultView?.__RUHR_CITY__) {
      root.defaultView.__RUHR_CITY__.ready = false
    }
    return city
  }

  const syncUrl = (key, seed) => {
    const vw = root.defaultView
    if (!vw || !vw.location || !vw.history?.replaceState) return
    try {
      const url = new URL(vw.location.href)
      url.searchParams.delete('variant')
      url.searchParams.delete('seed')
      if (key) url.searchParams.set('variant', key)
      const base = key ? CITY_VARIANTS[key].params.seed : DEFAULT_CITY_PARAMETERS.seed
      if (seed !== undefined && seed !== base) url.searchParams.set('seed', String(seed))
      vw.history.replaceState(null, '', url.toString())
    } catch {
      // URL-Synchronisierung ist optional (z. B. bei file://).
    }
  }

  try {
    const params = new URLSearchParams(root.defaultView?.location?.search || '')
    const rawVariant = params.get('variant')
    const rawSeed = params.get('seed')
    const seed = rawSeed !== null && rawSeed !== '' && Number.isFinite(Number(rawSeed)) ? Number(rawSeed) : undefined
    const num = (name, min, max) => {
      const raw = params.get(name)
      if (raw === null || raw === '') return undefined
      const v = Number(raw)
      if (!Number.isFinite(v)) return undefined
      return Math.max(min, Math.min(max, v))
    }
    viewOptions = {
      zoom: num('zoom', 0.18, 2.2),
      azimuth: num('azimuth', -20, 20),
      polar: num('polar', 0.12, 1.44),
      lanes: params.get('lanes') === '1',
      widthMode: params.get('widthMode') === 'strict' ? 'strict' : 'legacy',
    }
    let input
    let key = null
    if (rawVariant && CITY_VARIANTS[rawVariant]) {
      key = rawVariant
      input = { variant: rawVariant }
      if (seed !== undefined) input.seed = seed
    } else {
      input = seed !== undefined ? normalizeCityParameters({ ...DEFAULT_CITY_PARAMETERS, seed }) : normalizeCityParameters({})
    }
    loadCity(input, key)
    loop()
    return { getCity: () => currentCity }
  } catch (err) {
    showError(root, err)
    return null
  }
}

function showError(root, err) {
  const panel = root.getElementById('panel')
  const message = err && err.message ? err.message : String(err)
  if (panel) {
    const box = root.createElement('div')
    box.className = 'validation bad'
    box.textContent = 'Stadt konnte nicht generiert werden: ' + message
    panel.append(box)
  }
  if (root.defaultView) root.defaultView.__RUHR_CITY__ = { ready: false, error: message }
}

if (typeof document !== 'undefined' && document.getElementById('view') && document.getElementById('panel')) {
  startCityViewer(document)
}
