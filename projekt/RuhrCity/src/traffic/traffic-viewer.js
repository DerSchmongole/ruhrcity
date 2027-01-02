// Eigenstaendige Three.js-Visualisierung der Verkehrs-KI (Phase 5).
// Unabhaengig vom Legacy-Spiel (keine Importe aus src/game oder main.js).
// Strassen, Spuren, Gebaeude und Fahrzeuge werden direkt aus den erzeugten
// Stadt- und Traffic-Daten dargestellt. Der Kern (src/traffic ohne Viewer)
// bleibt frei von Three.js und DOM.
import THREE from '../../vendor/three.module.js'
import { generateCity } from '../city/city-generator.js'
import { TrafficSimulation } from './traffic-sim.js'
import {
  TRAFFIC_STATES,
  TRAFFIC_STATE_LIST,
  TRAFFIC_STATE_LABELS,
} from './traffic-types.js'
import { layerElevation } from '../map/network-types.js'
import { createWidthModel, getLaneStrip } from '../map/width-model.js'
import {
  LAYER_VIEW_MODE,
  layerLabel,
  layerVisualPolicy,
  layerSceneLighting,
  resolveActiveLayer,
  cameraTargetForLayer,
  createCameraViewState,
  stepCameraView,
  pickFocusAgent,
  describeLayerState,
} from './traffic-camera.js'
import { DebugSystem, DEBUG_OVERLAYS } from './debug-system.js'
import { ViewerPerformanceMonitor } from './performance.js'
import { createDebugOverlayRenderer } from '../tools/traffic-debug-overlay.js'
import {
  MAP_KINDS,
  ORGANIC_VARIANT_LIST,
  ORGANIC_PARAM_KEYS,
  parseMapSelection,
  resolveMapSelection,
  resolveOrganicFormSelection,
  applyMapSelectionToParams,
  buildMenuReturnUrl,
  describeMapSelection,
  buildOrganicPreviewFromCity,
  buildOrganicGenerationInput,
  createMapSession,
} from '../maps/map-manager.js'
import { drawMapPreview } from '../maps/map-preview.js'
import {
  DRIVE_TUNING,
  createDriveState,
  stepDriveState,
  createDriveColliderIndex,
  resolveDriveMove,
  driveCameraPose,
  findDriveSpawn,
} from './drive-model.js'
import {
  CITY_GENERATION_ID,
  CITY_GENERATION_VERSION,
  CITY_GENERATION_RELEASED_AT,
} from '../releases/city-release.js'
import {
  attachParcelPlan,
  PARCEL_KINDS,
  PARCEL_KIND_ORDER,
} from '../parcels/parcel-generator.js'
import {
  attachBuildingPlan,
  BUILDING_TYPES,
  BUILDING_TYPE_ORDER,
} from '../buildings/building-generator.js'

const VEHICLE_CAPACITY = 500
const VEHICLE_COUNT_OPTIONS = [10, 50, 100, 250, 500]
// Leicht vergroessert fuer bessere Sichtbarkeit aus der Vogelperspektive.
const VEHICLE_BOX = { width: 2.1, height: 1.6, length: 5.2 }

// Farbe je Fahrzustand fuer die optionale Hervorhebung.
const STATE_COLORS = {
  idle: '#94a3b8',
  driving: null, // Fahrzeugfarbe
  approachingIntersection: '#60a5fa',
  waitingAtTrafficLight: '#f59e0b',
  changingLane: '#22d3ee',
  turning: '#c084fc',
  yielding: '#fb923c',
  enteringRamp: '#34d399',
  leavingRamp: '#2dd4bf',
  parking: '#a3e635',
  blocked: '#ef4444',
}

const DISTRICT_COLORS = {
  downtown: '#93a4c4',
  industrial: '#a89c8c',
  commercial: '#879dd6',
  residential: '#bba184',
  park: '#6e9f82',
}

const stateColorCache = new Map()
function hexColor(hex) {
  let c = stateColorCache.get(hex)
  if (!c) {
    c = new THREE.Color(hex)
    stateColorCache.set(hex, c)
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

function clamp(v, min, max) {
  return v < min ? min : v > max ? max : v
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

function laneColor(lane) {
  if (lane.isInternal) {
    if (lane.maneuver === 'left') return hexColor('#705f9c')
    if (lane.maneuver === 'right') return hexColor('#557c99')
    return hexColor('#4f6d97')
  }
  if (lane.type === 'ramp') return hexColor('#b59a63')
  if (lane.type === 'parking') return hexColor('#9a86b8')
  if (lane.type === 'underground') return hexColor('#7b6fb0')
  if (lane.travel === 'reverse') return hexColor('#5b7796')
  if (lane.layer !== 0) return hexColor('#5c86bd')
  return hexColor('#6f90b8')
}

// Strassen- und Spurribbons aus den echten Lane-Polylinien, getrennt nach
// Ebenen. Die Hoehe folgt startY/endY der Spur, sodass Rampen kontinuierlich
// geneigt dargestellt werden (keine Teleports, keine flachen Rampen).
export function buildLaneMeshes(network) {
  const byLayer = new Map()
  const getBuilder = layer => {
    if (!byLayer.has(layer)) byLayer.set(layer, new MeshBuilder())
    return byLayer.get(layer)
  }
  const widthMode = network?.widthMode === 'strict' ? 'strict' : 'legacy'
  const widthModel = widthMode === 'strict'
    ? (typeof network.getWidthModel === 'function' ? network.getWidthModel() : createWidthModel(network, { mode: 'strict' }))
    : null
  for (const lane of network.getAllLanes()) {
    const road = network.roads && network.roads.get ? network.roads.get(lane.roadId) : null
    const pts = Array.isArray(lane.polyline) && lane.polyline.length >= 2
      ? lane.polyline
      : [lane.start, lane.end]
    // G1-A2b: Strict liefert die Ribbon-Kanten direkt aus getLaneStrip (inkl.
    // Taper/Profil, ohne Clamp). Legacy behaelt die markierte Altoptik.
    if (widthMode === 'strict') {
      const strip = getLaneStrip(widthModel, lane.id, { stepM: 2 })
      const n = strip.left.length
      const baseY = lane.layer === 0 ? 0.03 : 0.06
      const startY = Number.isFinite(lane.startY) ? lane.startY : layerElevation(lane.layer)
      const endY = Number.isFinite(lane.endY) ? lane.endY : layerElevation(lane.layer)
      const layer = lane.layer ?? 0
      const mb = getBuilder(layer)
      const color = laneColor(lane)
      const cum = [0]
      for (let i = 1; i < n; i++) {
        const ax = (strip.left[i - 1].x + strip.right[i - 1].x) / 2
        const az = (strip.left[i - 1].z + strip.right[i - 1].z) / 2
        const bx = (strip.left[i].x + strip.right[i].x) / 2
        const bz = (strip.left[i].z + strip.right[i].z) / 2
        cum.push(cum[i - 1] + Math.hypot(bx - ax, bz - az))
      }
      const total = cum[cum.length - 1] || 1
      const ys = cum.map(c => startY + (endY - startY) * (c / total) + baseY + (lane.isInternal ? 0.015 : 0))
      for (let i = 0; i < n - 1; i++) {
        mb.addQuad(
          { x: strip.left[i].x, y: ys[i], z: strip.left[i].z },
          { x: strip.right[i].x, y: ys[i], z: strip.right[i].z },
          { x: strip.right[i + 1].x, y: ys[i + 1], z: strip.right[i + 1].z },
          { x: strip.left[i + 1].x, y: ys[i + 1], z: strip.left[i + 1].z },
          color,
        )
      }
      continue
    }
    // Legacy-Altoptik (dokumentiert): Clamp 2,2..4,2, intern min(breite, 3,0).
    const laneWidth = clamp((road?.width || 7) / Math.max(1, road?.laneCount || 2), 2.2, 4.2)
    const width = lane.isInternal ? Math.min(laneWidth, 3.0) : laneWidth
    const baseY = lane.layer === 0 ? 0.03 : 0.06
    const startY = Number.isFinite(lane.startY) ? lane.startY : layerElevation(lane.layer)
    const endY = Number.isFinite(lane.endY) ? lane.endY : layerElevation(lane.layer)
    const layer = lane.layer ?? 0
    const mb = getBuilder(layer)
    const color = laneColor(lane)
    const left = []
    const right = []
    const cum = [0]
    for (let i = 1; i < pts.length; i++) {
      cum.push(cum[i - 1] + Math.hypot(pts[i].x - pts[i - 1].x, pts[i].z - pts[i - 1].z))
    }
    const total = cum[cum.length - 1] || 1
    for (let i = 0; i < pts.length; i++) {
      const a = pts[Math.max(0, i - 1)]
      const b = pts[Math.min(pts.length - 1, i + 1)]
      let dx = b.x - a.x
      let dz = b.z - a.z
      const len = Math.hypot(dx, dz) || 1
      dx /= len
      dz /= len
      const nx = -dz
      const nz = dx
      const hw = width / 2
      const t = cum[i] / total
      const y = startY + (endY - startY) * t + baseY + (lane.isInternal ? 0.015 : 0)
      left.push({ x: pts[i].x + nx * hw, y, z: pts[i].z + nz * hw })
      right.push({ x: pts[i].x - nx * hw, y, z: pts[i].z - nz * hw })
    }
    for (let i = 0; i < pts.length - 1; i++) {
      mb.addQuad(left[i], right[i], right[i + 1], left[i + 1], color)
    }
  }
  const group = new THREE.Group()
  group.name = 'lanes'
  const layers = new Map()
  for (const [layer, mb] of [...byLayer.entries()].sort((a, b) => a[0] - b[0])) {
    const material = new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.DoubleSide, transparent: true, opacity: 1 })
    const mesh = new THREE.Mesh(mb.build(), material)
    mesh.name = 'lanes-layer-' + layer
    mesh.renderOrder = 1
    group.add(mesh)
    layers.set(layer, { mesh, material })
  }
  return { group, layers }
}

// Parkhaus-Strukturen (Bodenplatten, Waende, Daecher) je Ebene. Obere
// Ebenen werden bei flacher aktiver Ebene ausgeblendet; Waende bleiben
// transparent, damit Fahrzeuge im Inneren sichtbar sind.
function buildGarageStructureMeshes(city) {
  const builders = new Map()
  const get = layer => {
    if (!builders.has(layer)) builders.set(layer, new MeshBuilder())
    return builders.get(layer)
  }
  const addPolygon = (mb, footprint, y, color) => {
    if (!Array.isArray(footprint) || footprint.length < 3) return
    let cx = 0
    let cz = 0
    for (const p of footprint) { cx += p.x; cz += p.z }
    cx /= footprint.length
    cz /= footprint.length
    const center = { x: cx, y, z: cz }
    for (let i = 0; i < footprint.length; i++) {
      const p = footprint[i]
      const q = footprint[(i + 1) % footprint.length]
      mb.addTriangle(center, { x: p.x, y, z: p.z }, { x: q.x, y, z: q.z }, color)
    }
  }
  for (const garage of city.parkingGarages || []) {
    for (const structure of garage.structures || []) {
      const layer = structure.layer ?? 0
      const mb = get(layer)
      if (structure.kind === 'parkingLevel') {
        const underground = layer < 0
        const floorColor = hexColor(underground ? '#2b3850' : '#37455c')
        addPolygon(mb, structure.footprint, (structure.floorY ?? layerElevation(layer)) + 0.025, floorColor)
      } else if (structure.kind === 'garageRoof' || structure.kind === 'undergroundCap') {
        const roofY = Number.isFinite(structure.y) ? structure.y : (structure.floorY ?? structure.minY ?? layerElevation(layer)) + 0.35
        addPolygon(mb, structure.footprint, roofY, hexColor(structure.kind === 'undergroundCap' ? '#1b2638' : '#55637a'))
      } else if (structure.kind === 'ramp' && Array.isArray(structure.points)) {
        // Rampenoberflaeche als Band entlang der 3D-Punkte.
        const pts = structure.points
        const half = Math.max(1.2, (structure.width || 3) / 2)
        const left = []
        const right = []
        for (let i = 0; i < pts.length; i++) {
          const a = pts[Math.max(0, i - 1)]
          const b = pts[Math.min(pts.length - 1, i + 1)]
          let dx = b.x - a.x
          let dz = b.z - a.z
          const len = Math.hypot(dx, dz) || 1
          dx /= len; dz /= len
          const nx = -dz
          const nz = dx
          left.push({ x: pts[i].x + nx * half, y: pts[i].y + 0.03, z: pts[i].z + nz * half })
          right.push({ x: pts[i].x - nx * half, y: pts[i].y + 0.03, z: pts[i].z - nz * half })
        }
        const rampColor = hexColor(structure.direction === 'down' ? '#5b5270' : '#6d6188')
        for (let i = 0; i < pts.length - 1; i++) mb.addQuad(left[i], right[i], right[i + 1], left[i + 1], rampColor)
      }
    }
    for (const area of garage.collisionAreas || []) {
      if (area.kind !== 'wall') continue
      const layer = area.layer ?? 0
      const mb = get(layer)
      const y0 = area.minY ?? layerElevation(layer)
      const y1 = area.maxY ?? (y0 + 3)
      const a = area.start
      const b = area.end
      if (!a || !b) continue
      const wallColor = hexColor(layer < 0 ? '#3f4d66' : '#59677f')
      mb.addQuad({ x: a.x, y: y0, z: a.z }, { x: b.x, y: y0, z: b.z }, { x: b.x, y: y1, z: b.z }, { x: a.x, y: y1, z: a.z }, wallColor)
    }
  }
  const group = new THREE.Group()
  group.name = 'garage-structures'
  const layers = new Map()
  for (const [layer, mb] of [...builders.entries()].sort((a, b) => a[0] - b[0])) {
    const material = new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.DoubleSide, transparent: true, opacity: 0.72, depthWrite: false })
    const mesh = new THREE.Mesh(mb.build(), material)
    mesh.name = 'garage-structures-layer-' + layer
    mesh.renderOrder = 2
    group.add(mesh)
    layers.set(layer, { mesh, material })
  }
  return { group, layers }
}

// Parkbuchten als farbige Marker je Ebene (frei = gruen, reserviert = gelb,
// belegt = rot). Die Farben werden aus dem ParkingManager aktualisiert.
const SPOT_COLORS = {
  free: hexColor('#22c55e'),
  reserved: hexColor('#f59e0b'),
  occupied: hexColor('#ef4444'),
}
function buildGarageSpotMeshes(city) {
  const group = new THREE.Group()
  group.name = 'parking-spots'
  const layers = new Map()
  const byLayer = new Map()
  for (const garage of city.parkingGarages || []) {
    for (const spot of garage.spots || []) {
      const layer = spot.layer ?? 0
      if (!byLayer.has(layer)) byLayer.set(layer, [])
      byLayer.get(layer).push(spot)
    }
  }
  for (const [layer, spots] of [...byLayer.entries()].sort((a, b) => a[0] - b[0])) {
    const geo = new THREE.BoxGeometry(1, 1, 1)
    const material = new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 1 })
    const mesh = new THREE.InstancedMesh(geo, material, spots.length)
    mesh.frustumCulled = false
    mesh.name = 'parking-spots-layer-' + layer
    mesh.renderOrder = 3
    const dummy = new THREE.Object3D()
    spots.forEach((spot, i) => {
      dummy.position.set(spot.x, (spot.y ?? layerElevation(layer)) + 0.09, spot.z)
      dummy.rotation.set(0, spot.heading ?? spot.angle ?? 0, 0)
      dummy.scale.set(Math.max(1.6, spot.width || 2.5) * 0.9, 0.06, Math.max(3.4, spot.length || 5) * 0.86)
      dummy.updateMatrix()
      mesh.setMatrixAt(i, dummy.matrix)
      mesh.setColorAt(i, SPOT_COLORS.free)
    })
    mesh.instanceMatrix.needsUpdate = true
    if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true
    group.add(mesh)
    layers.set(layer, { mesh, material, spots })
  }
  return { group, layers }
}

// Beleuchtungsmarker der Parkhaeuser/Tiefgaragen: helle Leuchtkoerper und
// Lichtkegel auf dem Boden. In Untergeschossen werden sie sichtbar
// hervorgehoben, waehrend die Szene dunkler und kuehler beleuchtet wird.
function buildGarageFixtureMeshes(city) {
  const group = new THREE.Group()
  group.name = 'garage-fixtures'
  const layers = new Map()
  for (const garage of city.parkingGarages || []) {
    for (const data of garage.levelData || []) {
      const lighting = data.lighting
      if (!lighting || !Array.isArray(lighting.fixtures) || !lighting.fixtures.length) continue
      const layer = data.layer ?? 0
      const mb = new MeshBuilder()
      const floorY = layerElevation(layer)
      for (const f of lighting.fixtures) {
        const color = hexColor(f.color || lighting.fixtureColor || '#dbeafe')
        const fx = f.x
        const fy = Number.isFinite(f.y) ? f.y : floorY + 2.5
        const fz = f.z
        // Leuchtkoerper
        const hw = 0.55
        const h = 0.16
        const hl = 0.28
        mb.addQuad({ x: fx - hw, y: fy - h, z: fz - hl }, { x: fx + hw, y: fy - h, z: fz - hl }, { x: fx + hw, y: fy - h, z: fz + hl }, { x: fx - hw, y: fy - h, z: fz + hl }, color)
        // Lichtkegel auf dem Boden nur in Untergeschossen (dezent).
        if (layer < 0) {
          const r = 2.2
          const y = floorY + 0.085
          mb.addQuad({ x: fx - r, y, z: fz - r }, { x: fx + r, y, z: fz - r }, { x: fx + r, y, z: fz + r }, { x: fx - r, y, z: fz + r }, color)
        }
      }
      let material = new THREE.MeshBasicMaterial({ vertexColors: true, transparent: true, opacity: layer < 0 ? 0.4 : 0.9, blending: layer < 0 ? THREE.AdditiveBlending : THREE.NormalBlending, depthWrite: false, side: THREE.DoubleSide })
      const mesh = new THREE.Mesh(mb.build(), material)
      mesh.renderOrder = 4
      group.add(mesh)
      if (!layers.has(layer)) layers.set(layer, [])
      layers.get(layer).push({ mesh, material, underground: layer < 0 })
    }
  }
  return { group, layers }
}

// CityGen 1.2.1: Gebaeude aus dem Gebaeudeplan (organische Platzierung).
// Waende mit Sockelband, Fensterbaender je Geschoss (Hallen: Lichtband),
// Giebel-, Walm- oder Flachdach; zusaetzlich Zufahrt, Parken, Yard-Teile,
// Terrasse, Garage und Balkone.
function buildPlacedBuildingMesh(plan) {
  const mb = new MeshBuilder()
  const buildings = (plan && plan.buildings) || []
  for (const b of buildings) {
    const wallHex = b.colors && b.colors.wall ? b.colors.wall : '#c9b79c'
    const roofHex = b.colors && b.colors.roof ? b.colors.roof : '#55504b'
    const glassHex = b.colors && b.colors.glass ? b.colors.glass : '#3d4d5c'
    const wall = hexColor(wallHex)
    const wallLow = hexColor(shadeHex(wallHex, 0.84))
    const roofC = hexColor(roofHex)
    const glass = hexColor(glassHex)
    const H = Math.max(2.4, b.height || 6)
    const storeys = Math.max(1, b.storeys || Math.floor(H / 3))
    const sh = H / storeys
    const hall = b.category === 'industrial' || b.category === 'logistics' || b.type === 'supermarket'
    const bandH = Math.min(H, hall ? 2.8 : 3.3)
    // Bodenflaechen und Nebengebaeude als duenne Platten bzw. Quader.
    const addSlab = (poly, y0, y1, topC, sideC) => {
      if (!Array.isArray(poly) || poly.length < 3) return
      let sx = 0, sz = 0
      for (const p of poly) { sx += p.x; sz += p.z }
      sx /= poly.length; sz /= poly.length
      for (let i = 0; i < poly.length; i++) {
        const p = poly[i], q = poly[(i + 1) % poly.length]
        mb.addQuad({ x: p.x, y: y0, z: p.z }, { x: q.x, y: y0, z: q.z }, { x: q.x, y: y1, z: q.z }, { x: p.x, y: y1, z: p.z }, sideC)
        mb.addTriangle({ x: sx, y: y1, z: sz }, { x: p.x, y: y1, z: p.z }, { x: q.x, y: y1, z: q.z }, topC)
      }
    }
    const driveC = hexColor('#4b5563')
    const parkC = hexColor('#7b8794')
    const yardC = hexColor('#9aa39c')
    const terraceC = hexColor('#b08a62')
    const balcC = hexColor('#d6d3d1')
    if (b.driveway && b.driveway.polygon) addSlab(b.driveway.polygon, 0.02, 0.05, driveC, driveC)
    if (b.parking && b.parking.polygon) addSlab(b.parking.polygon, 0.02, 0.06, parkC, parkC)
    const yardPolys = (b.yardParts && b.yardParts.length) ? b.yardParts.map(y => y.polygon) : (b.yard ? [b.yard.polygon] : [])
    for (const yp of yardPolys) addSlab(yp, 0.02, 0.07, yardC, yardC)
    if (b.terrace && b.terrace.polygon) addSlab(b.terrace.polygon, 0.02, 0.12, terraceC, terraceC)
    if (b.garage && b.garage.polygon) addSlab(b.garage.polygon, 0, Math.min(2.6, (b.garage && b.garage.height) || 2.6), roofC, hexColor(shadeHex(wallHex, 0.8)))
    for (const bal of b.balconies || []) {
      const by = Math.max(0.4, bal.y || 3)
      addSlab(bal.polygon, Math.max(0.2, by - 0.16), by, balcC, hexColor(shadeHex('#d6d3d1', 0.82)))
    }
    for (const part of b.parts || []) {
      const n = part.length
      if (n < 3) continue
      let cx = 0
      let cz = 0
      for (const p of part) { cx += p.x; cz += p.z }
      cx /= n
      cz /= n
      for (let i = 0; i < n; i++) {
        const p = part[i]
        const q = part[(i + 1) % n]
        const len = Math.hypot(q.x - p.x, q.z - p.z)
        if (len < 0.2) continue
        mb.addQuad({ x: p.x, y: 0, z: p.z }, { x: q.x, y: 0, z: q.z }, { x: q.x, y: bandH, z: q.z }, { x: p.x, y: bandH, z: p.z }, wallLow)
        if (H > bandH + 0.05) mb.addQuad({ x: p.x, y: bandH, z: p.z }, { x: q.x, y: bandH, z: q.z }, { x: q.x, y: H, z: q.z }, { x: p.x, y: H, z: p.z }, wall)
        const ex = (q.x - p.x) / len
        const ez = (q.z - p.z) / len
        let nx = -ez
        let nz = ex
        const mx = (p.x + q.x) / 2
        const mz = (p.z + q.z) / 2
        if ((mx - cx) * nx + (mz - cz) * nz < 0) { nx = -nx; nz = -nz }
        const off = 0.035
        const inU = Math.min(0.9, len * 0.14)
        if (len - 2 * inU < 1.0) continue
        const ax = p.x + ex * inU + nx * off
        const az = p.z + ez * inU + nz * off
        const bx = q.x - ex * inU + nx * off
        const bz = q.z - ez * inU + nz * off
        if (hall) {
          const y0 = Math.min(H - 1.3, Math.max(bandH + 0.4, H * 0.6))
          mb.addQuad({ x: ax, y: y0, z: az }, { x: bx, y: y0, z: bz }, { x: bx, y: y0 + 1.0, z: bz }, { x: ax, y: y0 + 1.0, z: az }, glass)
        } else {
          for (let k = 1; k < storeys; k++) {
            const y0 = k * sh + sh * 0.3
            const wh = Math.min(1.25, sh * 0.42)
            if (y0 + wh > H - 0.15) continue
            mb.addQuad({ x: ax, y: y0, z: az }, { x: bx, y: y0, z: bz }, { x: bx, y: y0 + wh, z: bz }, { x: ax, y: y0 + wh, z: az }, glass)
          }
        }
      }
      const roofType = b.roof && b.roof.type
      const gable = roofType === 'gabled' && n === 4
      const hip = roofType === 'hip' && n === 4
      if (gable) {
        const d01 = Math.hypot(part[1].x - part[0].x, part[1].z - part[0].z)
        const d12 = Math.hypot(part[2].x - part[1].x, part[2].z - part[1].z)
        const l0a = d01 >= d12 ? part[0] : part[1]
        const l0b = d01 >= d12 ? part[1] : part[2]
        const l1a = d01 >= d12 ? part[3] : part[0]
        const l1b = d01 >= d12 ? part[2] : part[3]
        const rA = { x: (l0a.x + l1a.x) / 2, z: (l0a.z + l1a.z) / 2 }
        const rB = { x: (l0b.x + l1b.x) / 2, z: (l0b.z + l1b.z) / 2 }
        const rh = Math.min(3.4, Math.max(1.2, (b.roof && b.roof.height) || 2.2))
        mb.addQuad({ x: l0a.x, y: H, z: l0a.z }, { x: l0b.x, y: H, z: l0b.z }, { x: rB.x, y: H + rh, z: rB.z }, { x: rA.x, y: H + rh, z: rA.z }, roofC)
        mb.addQuad({ x: l1b.x, y: H, z: l1b.z }, { x: l1a.x, y: H, z: l1a.z }, { x: rA.x, y: H + rh, z: rA.z }, { x: rB.x, y: H + rh, z: rB.z }, roofC)
        mb.addTriangle({ x: l0a.x, y: H, z: l0a.z }, { x: l1a.x, y: H, z: l1a.z }, { x: rA.x, y: H + rh, z: rA.z }, wall)
        mb.addTriangle({ x: l1b.x, y: H, z: l1b.z }, { x: l0b.x, y: H, z: l0b.z }, { x: rB.x, y: H + rh, z: rB.z }, wall)
      } else if (hip) {
        const rh = Math.min(3.4, Math.max(1.2, (b.roof && b.roof.height) || 2.2))
        for (let i = 0; i < n; i++) {
          const p = part[i]
          const q = part[(i + 1) % n]
          mb.addTriangle({ x: p.x, y: H, z: p.z }, { x: q.x, y: H, z: q.z }, { x: cx, y: H + rh, z: cz }, roofC)
        }
      } else {
        const ry = H + 0.03
        for (let i = 0; i < n; i++) {
          const p = part[i]
          const q = part[(i + 1) % n]
          mb.addTriangle({ x: cx, y: ry, z: cz }, { x: p.x, y: ry, z: p.z }, { x: q.x, y: ry, z: q.z }, roofC)
        }
      }
    }
  }
  return mb.build()
}

// Gebaeude als einfache Huelle (Waende + Dach) aus den Fussabdruck-Polygonen.
function buildBuildingMesh(city) {
  const mb = new MeshBuilder()
  for (const bld of city.buildings || []) {
    const fp = bld.footprint
    if (!Array.isArray(fp) || fp.length < 3) continue
    const baseHex = DISTRICT_COLORS[bld.districtType] || '#718096'
    const roof = hexColor(shadeHex(baseHex, 1.12))
    // Hoehere Gebaeude etwas heller, damit die Stadtsilhouette lesbar bleibt.
    const heightFactor = 0.82 + Math.min(0.22, (bld.height || 6) / 160)
    const wall = hexColor(shadeHex(baseHex, heightFactor))
    let h = Math.max(2, bld.height || 6)
    if (!Number.isFinite(h)) h = 6
    let cx = 0
    let cz = 0
    for (const p of fp) { cx += p.x; cz += p.z }
    cx /= fp.length
    cz /= fp.length
    for (let i = 0; i < fp.length; i++) {
      const p = fp[i]
      const q = fp[(i + 1) % fp.length]
      mb.addQuad(
        { x: p.x, y: 0, z: p.z },
        { x: q.x, y: 0, z: q.z },
        { x: q.x, y: h, z: q.z },
        { x: p.x, y: h, z: p.z },
        wall,
      )
      mb.addTriangle(
        { x: cx, y: h, z: cz },
        { x: p.x, y: h, z: p.z },
        { x: q.x, y: h, z: q.z },
        roof,
      )
    }
  }
  return mb.build()
}

// ---------------------------------------------------------------------------
// Grundstuecks-Overlay (CityGen 1.1): Parzellenflaechen, Grenzen, Baufenster
// ---------------------------------------------------------------------------
const PARCEL_Y = 0.045
const PARCEL_EDGE_Y = 0.072
const PARCEL_THICK_EDGE_Y = 0.076
const PARCEL_ENVELOPE_Y = 0.08

function buildParcelOverlay(city) {
  const plan = city && city.parcelPlan ? city.parcelPlan : null
  const group = new THREE.Group()
  group.name = 'parcels'
  const empty = {
    group, count: 0, fillMesh: null, edgeMesh: null, thickEdgeMesh: null, envelopeMesh: null,
    fillMaterial: null, edgeMaterial: null, thickEdgeMaterial: null, envelopeMaterial: null,
  }
  if (!plan || !Array.isArray(plan.parcels) || !plan.parcels.length) return empty
  const fillPos = []
  const fillCol = []
  const fillIdx = []
  const edgePos = []
  const edgeCol = []
  const edgeIdx = []
  const thickPos = []
  const thickCol = []
  const thickIdx = []
  const envPos = []
  const envIdx = []
  const addRibbon = (pos, col, idx, a, b, width, y, color) => {
    const dx = b.x - a.x
    const dz = b.z - a.z
    const len = Math.hypot(dx, dz)
    if (len < 0.05) return
    const nx = (-dz / len) * width / 2
    const nz = (dx / len) * width / 2
    const base = pos.length / 3
    pos.push(
      a.x + nx, y, a.z + nz,
      a.x - nx, y, a.z - nz,
      b.x - nx, y, b.z - nz,
      b.x + nx, y, b.z + nz,
    )
    if (col && color) for (let k = 0; k < 4; k++) col.push(color.r, color.g, color.b)
    idx.push(base, base + 1, base + 2, base, base + 2, base + 3)
  }
  for (const parcel of plan.parcels) {
    const def = PARCEL_KINDS[parcel.kind] || PARCEL_KINDS.commercial
    const color = hexColor(def.color)
    const edgeColor = hexColor(shadeHex(def.color, 0.78))
    const poly = parcel.polygon
    const base = fillPos.length / 3
    for (const p of poly) {
      fillPos.push(p.x, PARCEL_Y, p.z)
      fillCol.push(color.r, color.g, color.b)
    }
    let tris = []
    try {
      tris = THREE.ShapeUtils.triangulateShape(poly.map(p => new THREE.Vector2(p.x, p.z)), [])
    } catch { tris = [] }
    if (tris && tris.length) {
      for (const t of tris) fillIdx.push(base + t[0], base + t[1], base + t[2])
    } else {
      // Notfall-Faecherung, falls die Triangulierung fehlschlaegt.
      let cx = 0
      let cz = 0
      for (const p of poly) { cx += p.x; cz += p.z }
      cx /= poly.length
      cz /= poly.length
      const cIdx = fillPos.length / 3
      fillPos.push(cx, PARCEL_Y, cz)
      fillCol.push(color.r, color.g, color.b)
      for (let i = 0; i < poly.length; i++) fillIdx.push(cIdx, base + i, base + ((i + 1) % poly.length))
    }
    for (let i = 0; i < poly.length; i++) {
      const a = poly[i]
      const b = poly[(i + 1) % poly.length]
      addRibbon(edgePos, edgeCol, edgeIdx, a, b, 0.35, PARCEL_EDGE_Y, edgeColor)
      addRibbon(thickPos, thickCol, thickIdx, a, b, 1.05, PARCEL_THICK_EDGE_Y, edgeColor)
    }
    const env = parcel.envelope && parcel.envelope.polygon
    if (env && env.length >= 3) {
      for (let i = 0; i < env.length; i++) addRibbon(envPos, null, envIdx, env[i], env[(i + 1) % env.length], 0.3, PARCEL_ENVELOPE_Y, null)
    }
  }
  const makeMesh = (pos, col, idx, material, name) => {
    if (!idx.length) return null
    const geo = new THREE.BufferGeometry()
    geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3))
    if (col && col.length) geo.setAttribute('color', new THREE.Float32BufferAttribute(col, 3))
    geo.setIndex(idx)
    const mesh = new THREE.Mesh(geo, material)
    mesh.name = name
    mesh.frustumCulled = false
    return mesh
  }
  const fillMaterial = new THREE.MeshBasicMaterial({ vertexColors: true, transparent: true, opacity: 0.26, depthWrite: false, side: THREE.DoubleSide })
  const edgeMaterial = new THREE.MeshBasicMaterial({ vertexColors: true, transparent: true, opacity: 0.78, depthWrite: false, side: THREE.DoubleSide })
  const thickEdgeMaterial = new THREE.MeshBasicMaterial({ vertexColors: true, transparent: true, opacity: 0.95, depthWrite: false, side: THREE.DoubleSide })
  const envelopeMaterial = new THREE.MeshBasicMaterial({ color: 0xe2e8f0, transparent: true, opacity: 0.8, depthWrite: false, side: THREE.DoubleSide })
  const fillMesh = makeMesh(fillPos, fillCol, fillIdx, fillMaterial, 'parcel-fills')
  const edgeMesh = makeMesh(edgePos, edgeCol, edgeIdx, edgeMaterial, 'parcel-edges')
  const thickEdgeMesh = makeMesh(thickPos, thickCol, thickIdx, thickEdgeMaterial, 'parcel-thick-edges')
  const envelopeMesh = makeMesh(envPos, null, envIdx, envelopeMaterial, 'parcel-envelopes')
  if (fillMesh) { fillMesh.renderOrder = 2; group.add(fillMesh) }
  if (edgeMesh) { edgeMesh.renderOrder = 3; group.add(edgeMesh) }
  if (thickEdgeMesh) { thickEdgeMesh.visible = false; thickEdgeMesh.renderOrder = 4; group.add(thickEdgeMesh) }
  if (envelopeMesh) { envelopeMesh.visible = false; envelopeMesh.renderOrder = 5; group.add(envelopeMesh) }
  return {
    group, count: plan.parcels.length,
    fillMesh, fillMaterial, edgeMesh, edgeMaterial, thickEdgeMesh, thickEdgeMaterial, envelopeMesh, envelopeMaterial,
  }
}

function buildWorld(city) {
  const group = new THREE.Group()
  const network = city.network
  const mapSize = city.params.mapSize
  const center = city.layout.center

  const groundMaterial = new THREE.MeshBasicMaterial({ color: 0x0d1c30, transparent: true, opacity: 1 })
  const ground = new THREE.Mesh(
    new THREE.PlaneGeometry(mapSize * 2.2, mapSize * 2.2),
    groundMaterial,
  )
  ground.rotation.x = -Math.PI / 2
  ground.position.set(center.x, -0.4, center.z)
  group.add(ground)

  const lanes = buildLaneMeshes(network)
  group.add(lanes.group)

  const buildingsMaterial = new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.DoubleSide, transparent: true, opacity: 1 })
  // CityGen 1.2.1: Der Gebaeudeplan ersetzt die sichtbare Gebaeudehuelle der
  // Stadtgenerierung 1.0.0 (die Daten city.buildings bleiben unveraendert).
  const buildingPlan = city && city.buildingPlan ? city.buildingPlan : null
  const placedBuildings = !!(buildingPlan && Array.isArray(buildingPlan.buildings) && buildingPlan.buildings.length)
  const buildingsGeo = placedBuildings ? buildPlacedBuildingMesh(buildingPlan) : buildBuildingMesh(city)
  const buildingsMesh = new THREE.Mesh(buildingsGeo, buildingsMaterial)
  buildingsMesh.name = placedBuildings ? 'placed-buildings' : 'buildings'
  group.add(buildingsMesh)

  // Grundstuecke liegen direkt auf dem Boden (unter den Gebaeuden).
  const parcelOverlay = buildParcelOverlay(city)
  if (parcelOverlay.group) group.add(parcelOverlay.group)

  const structures = buildGarageStructureMeshes(city)
  group.add(structures.group)
  const spots = buildGarageSpotMeshes(city)
  group.add(spots.group)
  const fixtures = buildGarageFixtureMeshes(city)
  group.add(fixtures.group)

  return { group, lanes, lanesMesh: null, buildingsMesh, buildingsMaterial, ground, groundMaterial, structures, spots, fixtures, parcelOverlay, mapSize, center }
}

// Sichtbare Ampeln: ein Gehaeusekopf je Zufahrtsspur an der Halteposition.
// Die Lampenfarben werden in jedem Frame direkt aus dem logischen
// Signalzustand (SignalSystem.getHeadStates) gesetzt: Rot/Gelb/Gruen.
const SIGNAL_LAMP_ON = {
  red: hexColor('#ef4444'),
  yellow: hexColor('#facc15'),
  green: hexColor('#22c55e'),
}
const SIGNAL_LAMP_OFF = {
  red: hexColor('#3b1616'),
  yellow: hexColor('#3b3314'),
  green: hexColor('#12361f'),
}
const SIGNAL_LAMP_LAYOUT = [
  { state: 'red', y: 0.92 },
  { state: 'yellow', y: 0 },
  { state: 'green', y: -0.92 },
]

export function buildSignalVisuals(signalSystem) {
  const heads = signalSystem && typeof signalSystem.getSignalHeads === 'function'
    ? signalSystem.getSignalHeads()
    : []
  const group = new THREE.Group()
  group.name = 'signals'
  const counts = { green: 0, yellow: 0, red: 0 }
  if (!heads.length) {
    return { group, heads, counts, update() { return counts }, dispose() {} }
  }
  const lampGeo = new THREE.SphereGeometry(0.4, 8, 6)
  const housingGeo = new THREE.BoxGeometry(1.05, 3.0, 0.55)
  const poleGeo = new THREE.CylinderGeometry(0.12, 0.15, 3.6, 6)
  // Zusaetzliche Leuchtmarke ueber dem Kopf: aus der Vogelperspektive der
  // gesamten Stadt bleiben die Ampelzustaende so klar sichtbar.
  const haloGeo = new THREE.SphereGeometry(1.35, 8, 6)
  const lampMat = new THREE.MeshBasicMaterial({ color: 0xffffff })
  const housingMat = new THREE.MeshBasicMaterial({ color: 0x0b1220 })
  const poleMat = new THREE.MeshBasicMaterial({ color: 0x64748b })
  const haloMat = new THREE.MeshBasicMaterial({ color: 0xffffff })
  const lampMesh = new THREE.InstancedMesh(lampGeo, lampMat, heads.length * 3)
  const housingMesh = new THREE.InstancedMesh(housingGeo, housingMat, heads.length)
  const poleMesh = new THREE.InstancedMesh(poleGeo, poleMat, heads.length)
  const haloMesh = new THREE.InstancedMesh(haloGeo, haloMat, heads.length)
  lampMesh.frustumCulled = false
  housingMesh.frustumCulled = false
  poleMesh.frustumCulled = false
  haloMesh.frustumCulled = false
  const dummy = new THREE.Object3D()
  for (let i = 0; i < heads.length; i++) {
    const head = heads[i]
    const dir = head.direction || { x: 0, z: -1 }
    const stop = head.stopPosition || { x: 0, z: 0 }
    const baseY = layerElevation(head.layer ?? 0) + 0.06
    // Rechts neben der Spur an der Haltelinie (Rechtsvektor = (-dz, dx)).
    let headLaneWidth = head.laneWidth
    if (!Number.isFinite(headLaneWidth)) {
      if (signalSystem && signalSystem.widthMode === 'strict') {
        throw new Error('SignalVisuals: Strict-Ampelkopf "' + head.id + '" hat keine Spurbreite')
      }
      headLaneWidth = 3.25 // markierte Legacy-Altoptik
    }
    const offset = headLaneWidth / 2 + 0.9
    const px = stop.x + (-dir.z) * offset - dir.x * 0.4
    const pz = stop.z + dir.x * offset - dir.z * 0.4
    const heading = head.heading ?? Math.atan2(dir.x, dir.z)
    dummy.rotation.set(0, heading, 0)
    dummy.scale.set(1, 1, 1)
    dummy.position.set(px, baseY + 2.3, pz)
    dummy.updateMatrix()
    housingMesh.setMatrixAt(i, dummy.matrix)
    dummy.position.set(px, baseY + 1.8, pz)
    dummy.updateMatrix()
    poleMesh.setMatrixAt(i, dummy.matrix)
    dummy.rotation.set(0, 0, 0)
    for (let k = 0; k < 3; k++) {
      const layout = SIGNAL_LAMP_LAYOUT[k]
      dummy.position.set(px + dir.x * 0.34, baseY + 2.3 + layout.y, pz + dir.z * 0.34)
      dummy.updateMatrix()
      const idx = i * 3 + k
      lampMesh.setMatrixAt(idx, dummy.matrix)
      lampMesh.setColorAt(idx, SIGNAL_LAMP_OFF[layout.state])
    }
    dummy.position.set(px, baseY + 4.7, pz)
    dummy.updateMatrix()
    haloMesh.setMatrixAt(i, dummy.matrix)
    haloMesh.setColorAt(i, SIGNAL_LAMP_ON.green)
  }
  lampMesh.instanceMatrix.needsUpdate = true
  housingMesh.instanceMatrix.needsUpdate = true
  poleMesh.instanceMatrix.needsUpdate = true
  haloMesh.instanceMatrix.needsUpdate = true
  if (lampMesh.instanceColor) lampMesh.instanceColor.needsUpdate = true
  if (haloMesh.instanceColor) haloMesh.instanceColor.needsUpdate = true
  group.add(poleMesh, housingMesh, lampMesh, haloMesh)
  const lastStates = new Array(heads.length).fill(null)

  const update = time => {
    const states = signalSystem.getHeadStates(time)
    let changed = false
    counts.green = 0
    counts.yellow = 0
    counts.red = 0
    for (let i = 0; i < heads.length; i++) {
      const st = states[i] || 'green'
      counts[st] = (counts[st] || 0) + 1
      if (lastStates[i] === st) continue
      lastStates[i] = st
      changed = true
      for (let k = 0; k < 3; k++) {
        const lampState = SIGNAL_LAMP_LAYOUT[k].state
        lampMesh.setColorAt(i * 3 + k, lampState === st ? SIGNAL_LAMP_ON[lampState] : SIGNAL_LAMP_OFF[lampState])
      }
      haloMesh.setColorAt(i, SIGNAL_LAMP_ON[st])
    }
    if (changed && lampMesh.instanceColor) lampMesh.instanceColor.needsUpdate = true
    if (changed && haloMesh.instanceColor) haloMesh.instanceColor.needsUpdate = true
    return counts
  }
  update(0)
  const dispose = () => {
    lampGeo.dispose()
    housingGeo.dispose()
    poleGeo.dispose()
    haloGeo.dispose()
    lampMat.dispose()
    housingMat.dispose()
    poleMat.dispose()
    haloMat.dispose()
  }
  return { group, heads, counts, update, dispose }
}

// ---------------------------------------------------------------------------
// Kamera (eigener Orbit-Controller, keine externe Bibliothek)
// ---------------------------------------------------------------------------
function createCameraRig(canvas, camera) {
  const view = { target: new THREE.Vector3(), azimuth: 0.62, polar: 0.84, distance: 1200 }
  let center = { x: 0, z: 0 }
  let mapSize = 1700
  let minDistance = 120
  let maxDistance = 4200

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
    const shift = mapSize * 0.11
    view.target.set(center.x - Math.cos(0.62) * shift, 0, center.z + Math.sin(0.62) * shift)
    view.azimuth = 0.62
    view.polar = 0.84
    view.distance = mapSize * 0.64
    apply()
  }
  const setCity = city => {
    mapSize = city.params.mapSize
    center = { x: city.layout.center.x, z: city.layout.center.z }
    minDistance = mapSize * 0.06
    maxDistance = mapSize * 2.2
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
      const limit = mapSize * 0.65
      view.target.x = clamp(view.target.x, center.x - limit, center.x + limit)
      view.target.z = clamp(view.target.z, center.z - limit, center.z + limit)
    } else {
      view.azimuth -= dx * 0.006
      view.polar = clamp(view.polar - dy * 0.005, 0.12, 1.44)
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
    view.distance = clamp(view.distance * Math.exp(ev.deltaY * 0.001), minDistance, maxDistance)
    apply()
  }, { passive: false })
  canvas.addEventListener('dblclick', reset)
  return { view, apply, reset, setCity }
}

// Ziel-URL des Links "Zum Startmenü": haelt die aktuelle Kartenauswahl fest,
// damit das Startmenue mit derselben Karte wieder oeffnet.
function buildViewerMenuUrl(root, selection, playMode) {
  const href = root.defaultView?.location?.href || 'http://localhost/'
  try {
    const url = new URL(buildMenuReturnUrl(href))
    if (selection) applyMapSelectionToParams(url.searchParams, selection)
    if (playMode) url.searchParams.delete('play')
    return url.toString()
  } catch {
    return buildMenuReturnUrl(href)
  }
}

// Spielerfahrzeug fuer den Fahrmodus: kompakte, goldene Karosserie im Stil der
// uebrigen Stadtansicht (Box-Geometrien, Grundmaterial). Lokale +Z-Richtung
// ist vorn; die Gruppe wird mit rotation.y = heading ausgerichtet.
function buildPlayerCar() {
  const car = new THREE.Group()
  const mat = color => new THREE.MeshBasicMaterial({ color })
  const add = (geo, material, x, y, z, rx = 0, ry = 0, rz = 0, parent = car) => {
    const mesh = new THREE.Mesh(geo, material)
    mesh.position.set(x, y, z)
    mesh.rotation.set(rx, ry, rz)
    parent.add(mesh)
    return mesh
  }
  add(new THREE.BoxGeometry(2.05, 0.5, 4.5), mat(0xffcb32), 0, 0.62, 0)
  add(new THREE.BoxGeometry(1.72, 0.5, 2.05), mat(0x18202c), 0, 1.08, -0.25)
  add(new THREE.BoxGeometry(1.6, 0.1, 1.75), mat(0xffcb32), 0, 1.36, -0.3)
  add(new THREE.BoxGeometry(2.06, 0.16, 0.24), mat(0x14181f), 0, 0.42, 2.2)
  add(new THREE.BoxGeometry(2.06, 0.16, 0.24), mat(0x14181f), 0, 0.42, -2.2)
  const lampMat = mat(0xfff3b0)
  const tailMat = mat(0xff3b3b)
  add(new THREE.BoxGeometry(0.42, 0.14, 0.08), lampMat, 0.62, 0.68, 2.27)
  add(new THREE.BoxGeometry(0.42, 0.14, 0.08), lampMat, -0.62, 0.68, 2.27)
  add(new THREE.BoxGeometry(0.46, 0.14, 0.08), tailMat, 0.6, 0.7, -2.27)
  add(new THREE.BoxGeometry(0.46, 0.14, 0.08), tailMat, -0.6, 0.7, -2.27)
  const wheelGeo = new THREE.CylinderGeometry(0.38, 0.38, 0.28, 16)
  wheelGeo.rotateZ(Math.PI / 2)
  const hubGeo = new THREE.CylinderGeometry(0.17, 0.17, 0.3, 10)
  hubGeo.rotateZ(Math.PI / 2)
  const wheelMat = mat(0x0f1318)
  const hubMat = mat(0xd7dde6)
  const wheels = []
  const frontWheels = []
  for (const [wx, wz, front] of [[-0.95, 1.42, true], [0.95, 1.42, true], [-0.95, -1.45, false], [0.95, -1.45, false]]) {
    const holder = new THREE.Group()
    holder.position.set(wx, 0.38, wz)
    const wheel = new THREE.Mesh(wheelGeo, wheelMat)
    wheel.add(new THREE.Mesh(hubGeo, hubMat))
    holder.add(wheel)
    car.add(holder)
    wheels.push(wheel)
    if (front) frontWheels.push(holder)
  }
  // Goldener Pfeil ueber dem Fahrzeug: markiert das Spielerauto in der Stadt.
  add(new THREE.ConeGeometry(0.55, 1.0, 4), mat(0xffcb32), 0, 4.1, 0, Math.PI, Math.PI / 4, 0)
  car.userData.wheels = wheels
  car.userData.frontWheels = frontWheels
  return car
}

// ---------------------------------------------------------------------------
// HUD
// ---------------------------------------------------------------------------
// HUD des Fahrmodus ("Selbst fahren"): Titel, Tempo, Gang, Steuerungshinweis.
// Liegt im Body, damit es unabhaengig vom Panel-Layout sichtbar bleibt.
function buildDriveHud(root) {
  const make = (tagName, className, text) => {
    const el = root.createElement(tagName)
    el.className = className
    if (text !== undefined) el.textContent = text
    return el
  }
  const hud = make('div', 'drive-hud')
  hud.hidden = true
  const titleEl = make('div', 'drive-title', 'Selbst fahren')
  const speedEl = make('b', 'drive-speed', '0')
  const unitEl = make('span', 'drive-unit', 'km/h')
  const gearEl = make('span', 'drive-gear', 'D')
  const hintEl = make('div', 'drive-hint', 'W/S Gas & Bremse · A/D lenken · Leertaste Handbremse · R zurücksetzen · Esc beendet den Fahrmodus')
  hud.append(titleEl, speedEl, unitEl, gearEl, hintEl)
  root.body?.append(hud)
  return { hud, titleEl, speedEl, gearEl }
}

function buildPanel(root, state) {
  const panel = root.getElementById('panel')
  if (!panel) return { refresh() {} }
  panel.innerHTML = ''
  const el = (tag, cls, text) => {
    const node = root.createElement(tag)
    if (cls) node.className = cls
    if (text !== undefined) node.textContent = text
    return node
  }
  const stat = (label) => {
    const cell = el('div', 'stat')
    const value = el('b', '', '–')
    cell.append(value, el('span', '', label))
    return { cell, value }
  }

  panel.append(el('h1', '', 'Ruhr City · Stadtansicht'))
  panel.append(el('p', 'sub', 'Organisch generierte Stadt · Stadtversion ' + CITY_GENERATION_VERSION + ' · 3D-Ansicht mit Live-Verkehr, Parkhäusern und Ebenen'))
  const info = el('p', 'params', '')
  panel.append(info)

  // Karte & Map-Auswahl (Phase 8, zentraler Map-Manager)
  const mapBox = el('div', 'control-box map-box')
  mapBox.append(el('h2', '', 'Karte'))
  const mapStatus = el('p', 'params', state.mapSelection ? describeMapSelection(state.mapSelection) : '')
  const mapPreviewCanvas = el('canvas', 'map-preview')
  mapPreviewCanvas.width = 480
  mapPreviewCanvas.height = 240
  mapPreviewCanvas.setAttribute('aria-label', 'Kartenvorschau')
  mapBox.append(mapStatus, el('p', 'note', 'Stadtversion ' + CITY_GENERATION_VERSION + ' · Release ' + CITY_GENERATION_ID + ' · Vorschau und 3D-Ansicht nutzen denselben Generator.'), mapPreviewCanvas)

  const mapVariantRow = el('div', 'seed-row')
  mapVariantRow.append(el('span', 'btn-label', 'Variante'))
  const mapVariantSelect = el('select', 'seed-input debug-select map-variant')
  mapVariantSelect.setAttribute('aria-label', 'Stadtvariante')
  for (const v of ORGANIC_VARIANT_LIST) {
    const opt = el('option', '', v.label)
    opt.value = v.key
    mapVariantSelect.append(opt)
  }
  const mapCustomOpt = el('option', '', 'Benutzerdefiniert')
  mapCustomOpt.value = 'custom'
  mapVariantSelect.append(mapCustomOpt)
  mapVariantRow.append(mapVariantSelect)
  mapBox.append(mapVariantRow)

  const mapLoadRow = el('div', 'seed-row')
  mapLoadRow.append(el('span', 'btn-label', 'Seed'))
  const mapSeedInput = el('input', 'seed-input')
  mapSeedInput.type = 'number'
  mapSeedInput.min = '0'
  mapSeedInput.max = '4294967295'
  mapSeedInput.setAttribute('aria-label', 'Karten-Seed')
  mapLoadRow.append(mapSeedInput)
  mapLoadRow.append(el('span', 'btn-label', 'Groesse'))
  const mapSizeInput = el('input', 'seed-input')
  mapSizeInput.type = 'number'
  mapSizeInput.min = '700'
  mapSizeInput.max = '4000'
  mapSizeInput.step = '50'
  mapSizeInput.setAttribute('aria-label', 'Kartengroesse')
  mapLoadRow.append(mapSizeInput)
  const mapLoadBtn = el('button', 'ctrl-btn primary', 'Karte laden')
  mapLoadBtn.type = 'button'
  mapLoadBtn.addEventListener('click', () => {
    const params = { seed: mapSeedInput.value, mapSize: mapSizeInput.value }
    for (const key of ORGANIC_PARAM_KEYS) if (mapParamInputs[key]) params[key] = mapParamInputs[key].value
    const next = resolveOrganicFormSelection({ variant: mapVariantSelect.value, params })
    state.onLoadMap(next)
  })
  mapLoadRow.append(mapLoadBtn)
  mapBox.append(mapLoadRow)

  const mapAdvanced = el('details', 'map-advanced')
  mapAdvanced.append(el('summary', '', 'Generierungsparameter'))
  const mapParamGrid = el('div', 'map-param-grid')
  const MAP_PARAM_LABELS = {
    roadDensity: 'Strassendichte',
    districtCount: 'Viertel',
    buildingCount: 'Gebaeude',
    averageBuildingHeight: 'Ø Hoehe (m)',
    mainRoads: 'Hauptachsen',
    sideRoads: 'Nebenachsen',
    openSpaceShare: 'Freiflaeche',
    infrastructureShare: 'Infrastruktur',
  }
  const mapParamInputs = {}
  for (const key of ORGANIC_PARAM_KEYS) {
    const lbl = el('label', '', MAP_PARAM_LABELS[key] || key)
    const input = el('input', 'seed-input')
    input.type = 'number'
    input.step = key === 'roadDensity' || key === 'openSpaceShare' || key === 'infrastructureShare' ? '0.01' : '1'
    input.setAttribute('aria-label', MAP_PARAM_LABELS[key] || key)
    mapParamInputs[key] = input
    lbl.append(input)
    mapParamGrid.append(lbl)
  }
  mapAdvanced.append(mapParamGrid)
  mapBox.append(mapAdvanced)
  const mapLink = el('a', 'map-link', 'Zum Startmenü / Karte wechseln')
  mapLink.href = buildMenuReturnUrl(root.defaultView?.location?.href || 'http://localhost/')
  mapBox.append(mapLink)
  panel.append(mapBox)

  const fillMapControls = selection => {
    if (!selection || selection.kind !== 'organic') return
    mapVariantSelect.value = selection.variant
    mapSeedInput.value = String(selection.params.seed)
    mapSizeInput.value = String(selection.params.mapSize)
    for (const key of ORGANIC_PARAM_KEYS) if (mapParamInputs[key]) mapParamInputs[key].value = String(selection.params[key])
  }
  mapVariantSelect.addEventListener('change', () => {
    const v = mapVariantSelect.value
    if (v === 'custom') return
    fillMapControls(resolveMapSelection({ kind: 'organic', variant: v }))
  })
  fillMapControls(state.mapSelection)

  // Simulation steuern
  const simBox = el('div', 'control-box')
  simBox.append(el('h2', '', 'Simulation'))
  const countRow = el('div', 'btn-row')
  countRow.append(el('span', 'btn-label', 'Fahrzeuge'))
  const countButtons = []
  for (const n of VEHICLE_COUNT_OPTIONS) {
    const btn = el('button', 'ctrl-btn', String(n))
    btn.type = 'button'
    btn.addEventListener('click', () => state.onSetCount(n))
    countButtons.push({ n, btn })
    countRow.append(btn)
  }
  simBox.append(countRow)

  const runRow = el('div', 'btn-row')
  const playBtn = el('button', 'ctrl-btn primary', 'Pause')
  playBtn.type = 'button'
  playBtn.addEventListener('click', () => state.onTogglePause())
  runRow.append(playBtn)
  const speedButtons = []
  for (const sp of [1, 2, 4]) {
    const btn = el('button', 'ctrl-btn', sp + '×')
    btn.type = 'button'
    btn.addEventListener('click', () => state.onSetSpeed(sp))
    speedButtons.push({ sp, btn })
    runRow.append(btn)
  }
  simBox.append(runRow)

  const seedRow = el('div', 'seed-row')
  seedRow.append(el('span', 'btn-label', 'Seed'))
  const seedInput = el('input', 'seed-input')
  seedInput.type = 'number'
  seedInput.min = '0'
  seedInput.max = '4294967295'
  seedInput.setAttribute('aria-label', 'Seed')
  const seedBtn = el('button', 'ctrl-btn', 'Neu starten')
  seedBtn.type = 'button'
  seedBtn.addEventListener('click', () => {
    const v = Number(seedInput.value)
    state.onRestart(Number.isFinite(v) ? v : state.seed)
  })
  seedRow.append(seedInput, seedBtn)
  simBox.append(seedRow)

  const toggleRow = el('label', 'toggle')
  const toggleCheck = el('input')
  toggleCheck.type = 'checkbox'
  toggleCheck.checked = state.highlightStates
  toggleCheck.addEventListener('change', () => state.onToggleHighlight(toggleCheck.checked))
  toggleRow.append(toggleCheck, el('span', '', 'Fahrzustände farblich hervorheben'))
  simBox.append(toggleRow)
  panel.append(simBox)

  // Ebenen- und Kameraansicht (Phase 6)
  const layerBox = el('div', 'control-box layer-box')
  layerBox.append(el('h2', '', 'Ebene & Kamera'))
  const layerNow = el('div', 'layer-now', 'Ebene: –')
  layerBox.append(layerNow)
  const layerRow = el('div', 'btn-row')
  const layerButtons = []
  const addLayerBtn = (label, mode, layer) => {
    const btn = el('button', 'ctrl-btn layer-btn', label)
    btn.type = 'button'
    btn.addEventListener('click', () => state.onSetLayerMode(mode, layer))
    layerButtons.push({ btn, mode, layer })
    layerRow.append(btn)
  }
  addLayerBtn('Auto', LAYER_VIEW_MODE.AUTO, null)
  for (const l of [-2, -1, 0, 1, 2]) addLayerBtn(layerLabel(l), LAYER_VIEW_MODE.MANUAL, l)
  layerBox.append(layerRow)
  const layerInfo = el('p', 'note', '')
  layerBox.append(layerInfo)
  const focusRow = el('div', 'btn-row')
  const driveBtn = el('button', 'ctrl-btn primary drive-btn', 'Selbst fahren')
  driveBtn.type = 'button'
  driveBtn.title = 'Selbst mit W/A/S/D durch die Stadt fahren'
  driveBtn.addEventListener('click', () => state.onTogglePlay())
  focusRow.append(driveBtn)
  const overviewBtn = el('button', 'ctrl-btn', 'Stadtübersicht')
  overviewBtn.type = 'button'
  overviewBtn.title = 'Ganze Stadt von oben anzeigen'
  overviewBtn.addEventListener('click', () => state.onShowOverview())
  focusRow.append(overviewBtn)
  const followLabel = el('label', 'toggle follow-toggle')
  const followCheck = el('input')
  followCheck.type = 'checkbox'
  followCheck.checked = state.followCamera
  followCheck.addEventListener('change', () => state.onToggleFollow(followCheck.checked))
  followLabel.append(followCheck, el('span', '', 'Kamera folgt Fokusfahrzeug'))
  focusRow.append(followLabel)
  const focusNextBtn = el('button', 'ctrl-btn', 'Fokus wechseln')
  focusNextBtn.type = 'button'
  focusNextBtn.addEventListener('click', () => state.onFocusNext())
  focusRow.append(focusNextBtn)
  layerBox.append(focusRow)
  const focusText = el('p', 'note', '')
  layerBox.append(focusText)
  panel.append(layerBox)

  // Grundstuecke (CityGen 1.1): Sichtbarkeit, Uebersicht, Legende, Einrichtungen.
  const parcelBox = el('div', 'control-box parcel-box')
  parcelBox.append(el('h2', '', 'Grundstücke'))
  const parcelRow = el('div', 'btn-row')
  const parcelsLabel = el('label', 'toggle parcel-toggle')
  const parcelsCheck = el('input')
  parcelsCheck.type = 'checkbox'
  parcelsCheck.checked = state.parcelsVisible !== false
  parcelsCheck.addEventListener('change', () => state.onToggleParcels(parcelsCheck.checked))
  parcelsLabel.append(parcelsCheck, el('span', '', 'Grundstücke anzeigen'))
  parcelRow.append(parcelsLabel)
  const parcelOverviewBtn = el('button', 'ctrl-btn parcel-overview-btn', 'Grundstücksübersicht')
  parcelOverviewBtn.type = 'button'
  parcelOverviewBtn.title = 'Grundstücksgrenzen, Flächenarten und Baufenster der ganzen Stadt von oben anzeigen'
  parcelOverviewBtn.addEventListener('click', () => state.onShowParcelOverview())
  parcelRow.append(parcelOverviewBtn)
  parcelBox.append(parcelRow)
  const parcelInfo = el('p', 'params', 'Grundstücksplan wird geladen …')
  parcelBox.append(parcelInfo)
  const parcelLegend = el('div', 'parcel-legend')
  parcelBox.append(parcelLegend)
  const parcelFacilities = el('p', 'note parcel-facilities', '')
  parcelBox.append(parcelFacilities)
  panel.append(parcelBox)

  // Kennzahlen
  const statsBox = el('div', 'stats')
  const fields = {
    time: stat('Simulationszeit'),
    vehicles: stat('Fahrzeuge'),
    speed: stat('Ø Geschwindigkeit'),
    trips: stat('Abgeschlossene Fahrten'),
    laneChanges: stat('Spurwechsel'),
    reroutes: stat('Neuberechnungen'),
    blocked: stat('Blockade-Meldungen'),
    deadlocks: stat('Deadlocks erkannt/gelöst'),
    signals: stat('Ampeln Grün / Gelb / Rot'),
    layerTransitions: stat('Ebenenwechsel (Rampen)'),
    warnings: stat('Sicherheitswarnungen'),
    parking: stat('Parkvorgänge'),
    parkingFree: stat('Parkplätze frei'),
    parkingOccupied: stat('Parkplätze belegt'),
    parkingReserved: stat('Parkplätze reserviert'),
    activeLayer: stat('Aktive Ebene'),
    layerTransitionsGarage: stat('Ebenenwechsel Kamera'),
    stepMs: stat('Rechenzeit je Takt'),
  }
  for (const f of Object.values(fields)) statsBox.append(f.cell)
  panel.append(statsBox)

  // Zustände
  const stateBox = el('div', 'state-box')
  stateBox.append(el('h2', '', 'Fahrzustände'))
  const stateGrid = el('div', 'state-grid')
  const stateFields = {}
  for (const s of TRAFFIC_STATE_LIST) {
    const row = el('div', 'state-row')
    const sw = el('span', 'swatch')
    sw.style.background = STATE_COLORS[s] || '#94a3b8'
    const value = el('b', '', '0')
    row.append(sw, el('span', 'state-name', TRAFFIC_STATE_LABELS[s] || s), value)
    stateFields[s] = value
    stateGrid.append(row)
  }
  stateBox.append(stateGrid)
  panel.append(stateBox)

  // Debug-System & Analyse (Phase 7)
  const debugBox = el('div', 'control-box debug-box')
  debugBox.append(el('h2', '', 'Debug & Analyse'))
  const debugToggleRow = el('label', 'toggle')
  const debugCheck = el('input')
  debugCheck.type = 'checkbox'
  debugCheck.checked = !!state.debugEnabled
  debugCheck.addEventListener('change', () => state.onToggleDebug(debugCheck.checked))
  debugToggleRow.append(debugCheck, el('span', '', 'Debug-Overlays einblenden'))
  debugBox.append(debugToggleRow)
  const debugLayerRow = el('div', 'debug-layer-grid')
  const debugLayerChecks = {}
  for (const overlay of DEBUG_OVERLAYS) {
    const lbl = el('label', 'toggle debug-layer-toggle')
    const cb = el('input')
    cb.type = 'checkbox'
    cb.checked = state.debugLayers ? !!state.debugLayers[overlay.id] : true
    cb.title = overlay.description
    cb.addEventListener('change', () => state.onToggleDebugLayer(overlay.id, cb.checked))
    debugLayerChecks[overlay.id] = cb
    lbl.title = overlay.description
    lbl.append(cb, el('span', '', overlay.label))
    debugLayerRow.append(lbl)
  }
  debugBox.append(debugLayerRow)
  const debugCtrlRow = el('div', 'debug-ctrl-row')
  const debugLayerSelect = el('select', 'seed-input debug-select')
  debugLayerSelect.setAttribute('aria-label', 'Debug-Ebenenfilter')
  for (const [value, label] of [['', 'Alle Ebenen'], ['-2', 'Ebene -2'], ['-1', 'Ebene -1'], ['0', 'Ebene 0'], ['1', 'Ebene 1'], ['2', 'Ebene 2']]) {
    const opt = el('option', '', label)
    opt.value = value
    debugLayerSelect.append(opt)
  }
  if (state.debugLayerFilter !== null && state.debugLayerFilter !== undefined) debugLayerSelect.value = String(state.debugLayerFilter)
  debugLayerSelect.addEventListener('change', () => state.onSetDebugLayerFilter(debugLayerSelect.value === '' ? null : Number(debugLayerSelect.value)))
  const debugFocusKind = el('select', 'seed-input debug-select')
  debugFocusKind.setAttribute('aria-label', 'Fokusart')
  for (const [value, label] of [['vehicle', 'Fahrzeug'], ['lane', 'Spur'], ['road', 'Strasse'], ['intersection', 'Kreuzung'], ['signal', 'Ampel'], ['garage', 'Parkhaus'], ['spot', 'Parkplatz']]) {
    const opt = el('option', '', label)
    opt.value = value
    debugFocusKind.append(opt)
  }
  const debugFocusInput = el('input', 'seed-input debug-focus-input')
  debugFocusInput.type = 'text'
  debugFocusInput.placeholder = 'ID (z. B. veh-1)'
  debugFocusInput.setAttribute('aria-label', 'Fokus-ID')
  const debugSetFocusBtn = el('button', 'ctrl-btn', 'Fokus setzen')
  debugSetFocusBtn.type = 'button'
  debugSetFocusBtn.addEventListener('click', () => state.onDebugSelect(debugFocusKind.value, debugFocusInput.value.trim()))
  const debugClearFocusBtn = el('button', 'ctrl-btn', 'Fokus löschen')
  debugClearFocusBtn.type = 'button'
  debugClearFocusBtn.addEventListener('click', () => state.onDebugSelect(null, null))
  const debugDiagBtn = el('button', 'ctrl-btn', 'Diagnose aktualisieren')
  debugDiagBtn.type = 'button'
  debugDiagBtn.addEventListener('click', () => state.onDebugDiagnose())
  debugCtrlRow.append(debugLayerSelect, debugFocusKind, debugFocusInput, debugSetFocusBtn, debugClearFocusBtn, debugDiagBtn)
  debugBox.append(debugCtrlRow)
  const debugHint = el('p', 'note', 'Klick in die 3D-Ansicht waehlt Fahrzeug, Kreuzung, Parkplatz oder Spur. Overlays: Strassen (orange/blau + Richtungspfeile), Spuren (cyan/orange, IDs), Kreuzungen (Bewegungen, rote Konfliktpunkte, gelbe Haltepositionen), Verkehrs-KI (gelbe Fokusroute, gruenes Ziel, rote Blockaden), Ampeln (Phasenlabel, gruene Bewegungen, Konfliktlinien), Parkhaus (Ebenenrahmen, Rampen, Plaetze, Fahrzeuge).')
  debugBox.append(debugHint)
  const debugInfo = el('pre', 'debug-info', 'Debug aus. Diagnose, Deadlock-Analyse und Performance werden trotzdem angezeigt.')
  debugBox.append(debugInfo)
  panel.append(debugBox)

  // Legende
  const legend = el('div', 'legend-box')
  legend.append(el('h2', '', 'Hervorgehobene Zustände'))
  legend.append(el('p', 'note', 'Blockiert = rot · Ampel = gelb · Spurwechsel = cyan · Vorfahrt = orange · Abbiegen = violett · Rampe = türkis · Parken = grün. Ohne Hervorhebung trägt jedes Fahrzeug seine eigene Farbe. Die Ampeln an den Haltelinien zeigen Rot, Gelb oder Grün exakt nach dem logischen Signalzustand.'))
  panel.append(legend)

  const help = el('div', 'controls')
  help.append(el('h2', '', 'Steuerung'))
  help.append(el('p', '', 'Linke Maustaste ziehen = drehen · Mausrad = zoomen · Shift+Ziehen oder rechte Maustaste = verschieben · Doppelklick = zurücksetzen · „Stadtübersicht“ = ganze Stadt von oben · „Fokus wechseln“ wählt ein anderes Fahrzeug'))
  help.append(el('p', '', '„Selbst fahren“: mit W/S (oder Pfeil hoch/runter) Gas und Bremse, mit A/D (oder Pfeil links/rechts) lenken, Leertaste = Handbremse, R = an den Startpunkt zurücksetzen, Esc = Fahrmodus beenden. Gebäude, Parkhäuser und Fahrzeuge sind feste Hindernisse.'))
  help.append(el('p', '', '„Grundstücke“: Die farbigen Flächen sind Grundstücke (Parzellen), die Linien ihre Grenzen. „Grundstücksübersicht“ zeigt die ganze Stadt steil von oben, blendet die Gebäude aus und markiert zusätzlich die Baufenster (mögliche Gebäudeflächen). „Grundstücke anzeigen“ blendet die Grundstücke in der normalen Stadtansicht ein oder aus. „Stadtübersicht“ bleibt die normale Gesamtansicht mit Gebäuden.'))
  help.append(el('p', 'note', 'Stadtversion ' + CITY_GENERATION_VERSION + ' · Grundlage sind der organische Stadtgenerator, das Road-/Lane-System, die Verkehrs-KI, Parkhaus, Tiefgarage und Ebenensystem sowie Debug-System, Diagnose, Deadlock-Analyse und Performance-Monitor. Bei hoher Last werden Fahrzeuge per Sichtbarkeitspruefung und LOD vereinfacht dargestellt; Debug-Snapshots und Labels sind gedrosselt.'))
  panel.append(help)

  const renderInfo = el('p', 'render-info', 'Draw Calls: … · Dreiecke: …')
  panel.append(renderInfo)

  return {
    refresh(sim, fps) {
      const summary = sim.getSummary()
      const st = sim.stats
      const perf = sim.getStats().performance
      info.textContent = 'Stadtversion ' + CITY_GENERATION_VERSION + ' · ' + (state.mapSelection ? state.mapSelection.name + ' · ' : '') + 'Seed ' + sim.seed + ' · ' + formatTime(summary.time) + ' · ' + sim.graph.laneById.size +
        ' Spuren · ' + sim.graph.getStats().edges + ' Graphkanten · FPS ' + fps.toFixed(0)
      seedInput.value = String(sim.seed)
      for (const b of countButtons) b.btn.classList.toggle('active', b.n === state.targetCount)
      playBtn.textContent = state.paused ? 'Weiter' : 'Pause'
      for (const b of speedButtons) b.btn.classList.toggle('active', b.sp === state.speed)
      fields.time.value.textContent = formatTime(summary.time)
      fields.vehicles.value.textContent = String(summary.vehicles)
      fields.speed.value.textContent = (summary.avgSpeed * 3.6).toFixed(1) + ' km/h'
      fields.trips.value.textContent = String(st.tripsCompleted)
      fields.laneChanges.value.textContent = st.laneChangesCompleted + ' / ' + st.laneChangesStarted
      fields.reroutes.value.textContent = String(st.reroutes)
      fields.blocked.value.textContent = String(st.blockedEvents)
      fields.deadlocks.value.textContent = st.deadlocksDetected + ' / ' + st.deadlocksResolved
      if (sim.signalSystem) {
        const counts = sim.signalSystem.countHeadStates(sim.time)
        const heads = sim.signalSystem.getSignalHeads().length
        fields.signals.value.textContent = counts.green + ' / ' + counts.yellow + ' / ' + counts.red
        fields.signals.value.title = heads + ' Ampelköpfe an ' + sim.signalSystem.getSignalControllers().length + ' Kreuzungen'
      } else {
        fields.signals.value.textContent = 'aus'
      }
      fields.layerTransitions.value.textContent = String(st.layerTransitions)
      fields.warnings.value.textContent = String(st.collisionWarnings)
      fields.parking.value.textContent = String(st.parkingStops)
      const full = sim.getStats()
      const parking = full.parking || null
      const layerInfoNow = state.lastLayerInfo || { activeLayer: 0, label: 'EG', lighting: null, layers: [] }
      fields.activeLayer.value.textContent = layerInfoNow.label + ' (' + (layerInfoNow.activeLayer > 0 ? '+' : '') + layerInfoNow.activeLayer + ')'
      layerNow.textContent = 'Aktive Ebene: ' + layerInfoNow.label + ' · Höhe ' + (layerInfoNow.elevation ?? 0).toFixed(1) + ' m' +
        (layerInfoNow.lighting?.underground ? ' · Untergeschoss (Kunstlicht)' : '') +
        (state.overviewCamera ? ' · Stadtübersicht' : '') +
        (state.parcelOverview ? ' · Grundstücksübersicht' : '') +
        (state.playMode ? ' · Selbst fahren' : '')
      if (parking) {
        fields.parkingFree.value.textContent = parking.free + ' / ' + parking.total
        fields.parkingOccupied.value.textContent = String(parking.occupied)
        fields.parkingReserved.value.textContent = String(parking.reserved)
      } else {
        fields.parkingFree.value.textContent = '–'
        fields.parkingOccupied.value.textContent = '–'
        fields.parkingReserved.value.textContent = '–'
      }
      fields.layerTransitionsGarage.value.textContent = String(state.layerSwitchCount || 0)
      for (const b of layerButtons) {
        const active = b.mode === LAYER_VIEW_MODE.AUTO
          ? state.layerMode === LAYER_VIEW_MODE.AUTO
          : state.layerMode === LAYER_VIEW_MODE.MANUAL && state.manualLayer === b.layer
        b.btn.classList.toggle('active', active)
      }
      followCheck.checked = !!state.followCamera
      overviewBtn.classList.toggle('active', !!state.overviewCamera)
      parcelsCheck.checked = state.parcelsVisible !== false
      parcelOverviewBtn.classList.toggle('active', !!state.parcelOverview)
      driveBtn.classList.toggle('active', !!state.playMode)
      driveBtn.textContent = state.playMode ? 'Fahren beenden' : 'Selbst fahren'
      mapLink.href = buildViewerMenuUrl(root, state.mapSelection, state.playMode)
      const upper = (layerInfoNow.layers || []).filter(l => l.relative === 'above').map(l => l.label)
      const lower = (layerInfoNow.layers || []).filter(l => l.relative === 'below').map(l => l.label)
      layerInfo.textContent = 'Sichtbar: ' + layerInfoNow.label + ' voll' +
        (lower.length ? ' · darunter gedimmt: ' + lower.join(', ') : '') +
        (upper.length ? ' · darüber ausgeblendet: ' + upper.join(', ') : '') +
        (layerInfoNow.lighting?.underground ? ' · Untergeschoss-Beleuchtung aktiv' : '')
      focusText.textContent = state.playMode
        ? 'Selbst fahren aktiv · Spielerfahrzeug' + (state.playerInfo ? ' · Start auf ' + state.playerInfo : '') + ' · Esc beendet den Fahrmodus'
        : (state.parcelOverview
          ? 'Grundstücksübersicht aktiv · ' + (state.parcelsVisible ? 'Grenzen, Flächenarten und Baufenster sichtbar' : 'Grundstücke ausgeblendet')
          : (state.overviewCamera
            ? 'Stadtübersicht aktiv · Fokus: ' + (state.activeFocusId || '–')
            : (state.activeFocusId
              ? 'Fokusfahrzeug: ' + state.activeFocusId + ' (Ebene ' + layerLabel(layerInfoNow.focusLayer ?? 0) + ')'
              : 'Kein Fokusfahrzeug aktiv')))
      fields.stepMs.value.textContent = perf.avgStepMs.toFixed(2) + ' ms'
      for (const s of TRAFFIC_STATE_LIST) stateFields[s].textContent = String(summary.states[s] || 0)
      state.lastSummary = summary
    },
    setRenderInfo(render) {
      renderInfo.textContent = 'Draw Calls: ' + render.calls + ' · Dreiecke: ' + Math.round(render.triangles).toLocaleString('de-DE')
    },
    setDebugInfo(info) {
      if (!info) return
      debugCheck.checked = !!info.enabled
      if (info.layers) {
        for (const overlay of DEBUG_OVERLAYS) {
          if (debugLayerChecks[overlay.id]) debugLayerChecks[overlay.id].checked = !!info.layers[overlay.id]
        }
      }
      if (root.activeElement !== debugLayerSelect) {
        debugLayerSelect.value = info.layerFilter === null || info.layerFilter === undefined ? '' : String(info.layerFilter)
      }
      if (info.focus && root.activeElement !== debugFocusInput) {
        debugFocusKind.value = info.focus.kind || 'vehicle'
        debugFocusInput.value = info.focus.id || ''
      } else if (!info.focus && root.activeElement !== debugFocusInput) {
        debugFocusInput.value = ''
      }
      debugInfo.textContent = info.text || ''
      debugCtrlRow.style.opacity = '1'
    },
    setMapSelection(selection, loadedCity) {
      if (!selection) return
      state.mapSelection = selection
      fillMapControls(selection)
      mapLink.href = buildViewerMenuUrl(root, selection, state.playMode)
      const preview = loadedCity ? buildOrganicPreviewFromCity(loadedCity, selection) : null
      drawMapPreview(mapPreviewCanvas, preview, { width: 480, height: 240 })
      let text = describeMapSelection(selection)
      if (preview) {
        const s = preview.stats
        text += '\n' + s.roads + ' Strassen · ' + s.lanes + ' Spuren · ' + s.intersections + ' Kreuzungen · ' + s.parkingGarages +
          ' Parkhaeuser/Tiefgaragen (' + s.parkingSpots + ' Plaetze) · Signatur ' + (preview.signature || '-')
      }
      const mapBuildingPlan = loadedCity ? loadedCity.buildingPlan : null
      if (mapBuildingPlan) {
        const bs = mapBuildingPlan.stats
        const typeSummary = BUILDING_TYPE_ORDER.filter(k => bs.byType[k] > 0).map(k => BUILDING_TYPES[k].label + ' ' + bs.byType[k]).join(', ')
        text += '\nGebäude (CityGen 1.2.1): ' + bs.buildings + ' auf ' + bs.builtParcels + ' von ' + bs.buildableParcels + ' bebaubaren Grundstücken (' + bs.unplacedBuildable + ' ohne passende Form) · ' + typeSummary + ' · ' + bs.withRow + ' Reihenhäuser, ' + ((bs.bySubtype && bs.bySubtype.villa) || 0) + ' Villen, ' + bs.withYard + ' mit Yard, ' + bs.hipRoofs + ' Walmdächer · Signatur ' + mapBuildingPlan.signature + ' (' + mapBuildingPlan.version + ')'
      }
      mapStatus.textContent = text
      const plan = loadedCity ? loadedCity.parcelPlan : null
      if (plan) {
        const ps = plan.stats
        parcelInfo.textContent = 'Grundstücke: ' + ps.parcels + ' auf ' + ps.blocksWithParcels + ' von ' + ps.blocks + ' Blöcken · ' +
          Math.round(ps.totalArea).toLocaleString('de-DE') + ' m² Grundstücksfläche · ' + plan.facilities.length + ' reservierte Einrichtungen · Signatur ' + plan.signature + ' (' + plan.version + ')'
        parcelLegend.innerHTML = ''
        for (const kind of PARCEL_KIND_ORDER) {
          const count = ps.parcelsByKind[kind] || 0
          if (!count) continue
          const def = PARCEL_KINDS[kind]
          const row = el('div', 'parcel-legend-row')
          const sw = el('span', 'parcel-swatch')
          sw.style.background = def.color
          row.title = def.area
          row.append(sw, el('span', 'parcel-kind', def.label), el('b', '', String(count)))
          parcelLegend.append(row)
        }
        const names = (plan.facilities || []).map(f => f.name + ' (' + f.label + ', ' + Math.round(f.area).toLocaleString('de-DE') + ' m²)')
        parcelFacilities.textContent = names.length ? 'Reservierte Einrichtungen: ' + names.join(' · ') : 'Keine Einrichtungen reserviert.'
      }
      const bplanInfo = loadedCity ? loadedCity.buildingPlan : null
      if (bplanInfo) {
        parcelInfo.textContent += ' · Gebäude: ' + bplanInfo.stats.buildings + ' auf ' + bplanInfo.stats.builtParcels + ' bebaubaren Grundstücken · ' +
          Math.round(bplanInfo.stats.builtArea).toLocaleString('de-DE') + ' m² Baufläche · Signatur ' + bplanInfo.signature + ' (' + bplanInfo.version + ')'
      }
      if (!plan) {
        parcelInfo.textContent = 'Kein Grundstücksplan geladen.'
        parcelLegend.innerHTML = ''
        parcelFacilities.textContent = ''
      }
    },
  }
}

function formatTime(sec) {
  const s = Math.max(0, Math.floor(sec))
  const m = Math.floor(s / 60)
  const r = s % 60
  return m + ':' + String(r).padStart(2, '0')
}

// ---------------------------------------------------------------------------
// Start
// ---------------------------------------------------------------------------
export function startTrafficViewer(root) {
  const canvas = root.getElementById('view')
  const panel = root.getElementById('panel')
  if (!canvas) return null
  const initialParams = new URLSearchParams(root.defaultView?.location?.search || '')
  const initialSelection = parseMapSelection(initialParams, { defaultKind: 'organic' })
  if (initialSelection.kind === MAP_KINDS.LEGACY) {
    try {
      const target = new URL('RuhrCity.html?map=legacy', root.defaultView.location.href)
      root.defaultView.location.replace(target.toString())
    } catch {}
    return null
  }
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true })
  renderer.setPixelRatio(Math.min(root.defaultView?.devicePixelRatio || 1, 1.6))
  renderer.setSize(canvas.clientWidth || 1280, canvas.clientHeight || 720, false)
  renderer.setClearColor(0x0a1220, 1)

  const scene = new THREE.Scene()
  const hemiLight = new THREE.HemisphereLight(0xcfe4ff, 0x1a2436, 1.6)
  scene.add(hemiLight)
  const sun = new THREE.DirectionalLight(0xffffff, 1.35)
  sun.position.set(400, 700, 250)
  scene.add(sun)
  const camera = new THREE.PerspectiveCamera(48, 1, 0.5, 12000)
  const rig = createCameraRig(canvas, camera)

  const params = new URLSearchParams(root.defaultView?.location?.search || '')
  const widthMode = params.get('widthMode') === 'strict' ? 'strict' : 'legacy'
  const initialSeed = initialSelection.seed
  const rawVehicles = Number(params.get('vehicles'))
  const initialCount = VEHICLE_COUNT_OPTIONS.includes(rawVehicles) ? Math.min(rawVehicles, VEHICLE_CAPACITY) : 10
  const rawDebugLayer = params.get('debugLayer')
  const debugLayerFilterParam = rawDebugLayer === null || rawDebugLayer === '' ? null : Number(rawDebugLayer)
  const debugSystem = new DebugSystem({
    enabled: params.get('debug') === '1',
    layerFilter: Number.isFinite(debugLayerFilterParam) ? debugLayerFilterParam : null,
  })
  const rawDebugLayers = params.get('debugLayers')
  if (rawDebugLayers !== null && rawDebugLayers !== '') {
    const wanted = new Set(rawDebugLayers.split(',').map(s => s.trim()).filter(Boolean))
    for (const overlay of DEBUG_OVERLAYS) debugSystem.setLayer(overlay.id, wanted.has(overlay.id))
  }
  const rawDebugFocus = params.get('debugFocus')
  if (rawDebugFocus && rawDebugFocus.includes(':')) {
    const idx = rawDebugFocus.indexOf(':')
    debugSystem.setFocus(rawDebugFocus.slice(0, idx), rawDebugFocus.slice(idx + 1))
  }

  const rawLayerParam = params.get('layer')
  const layerParam = rawLayerParam === null || rawLayerParam === '' || rawLayerParam === 'auto' ? 'auto' : Number(rawLayerParam)
  const initialManualLayer = Number.isInteger(layerParam) ? layerParam : 0
  const state = {
    seed: initialSeed,
    widthMode,
    mapSelection: initialSelection,
    targetCount: initialCount,
    paused: params.get('paused') === '1',
    speed: [1, 2, 4].includes(Number(params.get('speed'))) ? Number(params.get('speed')) : 1,
    highlightStates: params.get('highlight') !== '0',
    layerMode: rawLayerParam !== null && rawLayerParam !== 'auto' && Number.isInteger(layerParam) ? LAYER_VIEW_MODE.MANUAL : LAYER_VIEW_MODE.AUTO,
    manualLayer: initialManualLayer,
    followCamera: params.get('follow') !== '0',
    overviewCamera: false,
    parcelsVisible: params.get('parcels') !== '0',
    parcelOverview: false,
    playMode: false,
    playerInfo: null,
    focusId: params.get('focus') || (debugSystem.focus?.kind === 'vehicle' ? debugSystem.focus.id : null),
    debugEnabled: debugSystem.enabled,
    debugLayers: { ...debugSystem.layers },
    debugLayerFilter: debugSystem.layerFilter,
    activeLayer: 0,
    activeFocusId: null,
    layerSwitchCount: 0,
    lastLayerInfo: null,
    lighting: null,
    cameraTransitionUntil: 0,
    lastSummary: null,
    onSetCount() {},
    onTogglePause() {},
    onSetSpeed() {},
    onRestart() {},
    onLoadMap() {},
    onToggleHighlight() {},
    onSetLayerMode() {},
    onFocusNext() {},
    onShowOverview() {},
    onToggleFollow() {},
    onToggleParcels() {},
    onShowParcelOverview() {},
    onTogglePlay() {},
    onToggleDebug() {},
    onToggleDebugLayer() {},
    onSetDebugLayerFilter() {},
    onDebugSelect() {},
    onDebugDiagnose() {},
  }

  let city = null
  let world = null
  let sim = null
  let mapSelection = initialSelection
  const mapSession = createMapSession()
  let frameHandle = 0
  let frames = 0
  let lastTime = 0
  let accumulator = 0
  let fps = 60
  let lastPanelUpdate = 0
  let disposedGeometries = []
  let signalVisuals = null
  let signalCounts = { green: 0, yellow: 0, red: 0 }
  let camView = null
  let lastVisualLayer = null
  let debugOverlay = null
  let lastDebugSnapshot = null
  let lastDebugSnapshotAt = 0
  let lastDebugSnapshotMs = 0
  let debugDirty = true
  let lastSignalVisualUpdate = 0
  let lastParkingSpotUpdate = 0
  let parkingStatusCache = new Map()
  let lastVisibleAgents = []
  let vehicleColorKeys = []
  let vehicleColorCache = new Map()
  let lastExpertSim = null
  let lastExpertSimTime = -1
  let lastExpert = null
  const viewerPerf = new ViewerPerformanceMonitor({ windowSize: 60 })
  const debugLodCounts = { near: 0, mid: 0, far: 0, hidden: 0 }
  const frustum = new THREE.Frustum()
  const projScreenMatrix = new THREE.Matrix4()
  const tempSphere = new THREE.Sphere(new THREE.Vector3(), 3.4)
  const pickRaycaster = new THREE.Raycaster()
  const pickPointer = new THREE.Vector2()
  let pointerDownPos = null

  // Debug-Overlay-Renderer und Analyse-Helfer (Phase 7).
  try { debugOverlay = createDebugOverlayRenderer(scene) } catch { debugOverlay = null }

  const getExpert = (force = false) => {
    if (!sim) return null
    const now = typeof performance !== 'undefined' ? performance.now() : Date.now()
    if (!force && lastExpert && lastExpertSim === sim && lastExpertSimTime === sim.time && now - (lastExpert.at || 0) < 1000) return lastExpert
    if (!force && lastExpert && lastExpertSim === sim && lastExpertSimTime === sim.time) return lastExpert
    const exp = sim.getExpertAnalysis ? sim.getExpertAnalysis() : {}
    let deadlocks = exp.deadlocks || null
    let diagnostics = exp.diagnostics || null
    if (!deadlocks || force) deadlocks = sim.analyzeDeadlocks ? sim.analyzeDeadlocks() : null
    if (!diagnostics || force) diagnostics = sim.runDiagnostics ? sim.runDiagnostics({ deadlockAnalysis: deadlocks }) : null
    lastExpert = {
      deadlocks,
      diagnostics,
      analysisMs: exp.deadlockAnalysisMs ?? sim._deadlockAnalysisWallMs ?? 0,
      diagnosticsMs: exp.diagnosticsMs ?? sim._diagnosticsWallMs ?? 0,
      at: now,
    }
    lastExpertSim = sim
    lastExpertSimTime = sim.time
    return lastExpert
  }

  const handleDebugPick = ev => {
    if (!sim || !state.debugEnabled) return
    const rect = canvas.getBoundingClientRect()
    if (!rect.width || !rect.height) return
    pickPointer.x = ((ev.clientX - rect.left) / rect.width) * 2 - 1
    pickPointer.y = -((ev.clientY - rect.top) / rect.height) * 2 + 1
    camera.updateMatrixWorld()
    pickRaycaster.setFromCamera(pickPointer, camera)
    const vehicleHits = pickRaycaster.intersectObject(vehiclesMesh, false)
    if (vehicleHits.length && vehicleHits[0].instanceId !== undefined) {
      const agent = lastVisibleAgents[vehicleHits[0].instanceId]
      if (agent) {
        state.focusId = agent.id
        state.onDebugSelect('vehicle', agent.id)
        return
      }
    }
    const planeY = layerElevation(state.activeLayer ?? 0)
    const dirY = pickRaycaster.ray.direction.y
    if (Math.abs(dirY) < 1e-6) return
    const t = (planeY - pickRaycaster.ray.origin.y) / dirY
    if (!Number.isFinite(t) || t <= 0) return
    const gx = pickRaycaster.ray.origin.x + pickRaycaster.ray.direction.x * t
    const gz = pickRaycaster.ray.origin.z + pickRaycaster.ray.direction.z * t
    const ix = [...(city?.network?.intersections?.values?.() || [])]
      .filter(i => (i.layer ?? 0) === (state.activeLayer ?? 0))
      .map(i => ({ i, d: Math.hypot(gx - i.x, gz - i.z) }))
      .filter(e => e.d <= Math.max(8, (e.i.radius || 6) + 5))
      .sort((a, b) => a.d - b.d)[0]
    if (ix) { state.onDebugSelect('intersection', ix.i.id); return }
    const pm = sim.parkingManager
    if (pm && pm._spots instanceof Map) {
      let bestSpot = null
      for (const spot of pm._spots.values()) {
        if ((spot.layer ?? 0) !== (state.activeLayer ?? 0)) continue
        const d = Math.hypot(gx - spot.x, gz - spot.z)
        if (d <= 5 && (!bestSpot || d < bestSpot.d)) bestSpot = { spot, d }
      }
      if (bestSpot) { state.onDebugSelect('spot', bestSpot.spot.id); return }
    }
    const lanes = [...(sim.graph?.laneById?.values?.() || [])]
      .filter(l => (l.layer ?? 0) === (state.activeLayer ?? 0))
    let bestLane = null
    for (const lane of lanes) {
      if (lane.isInternal) continue
      const poly = Array.isArray(lane.polyline) && lane.polyline.length >= 2 ? lane.polyline : [lane.start, lane.end]
      for (let i = 0; i < poly.length - 1; i++) {
        const a = poly[i]
        const b = poly[i + 1]
        const dx = b.x - a.x
        const dz = b.z - a.z
        const len2 = Math.max(1e-6, dx * dx + dz * dz)
        const tt = Math.max(0, Math.min(1, ((gx - a.x) * dx + (gz - a.z) * dz) / len2))
        const d = Math.hypot(gx - (a.x + dx * tt), gz - (a.z + dz * tt))
        if (d <= 4 && (!bestLane || d < bestLane.d)) bestLane = { lane, d }
      }
    }
    if (bestLane) state.onDebugSelect('lane', bestLane.lane.id)
  }

  canvas.addEventListener('pointerdown', ev => { pointerDownPos = { x: ev.clientX, y: ev.clientY } })
  canvas.addEventListener('pointerup', ev => {
    if (!pointerDownPos) return
    const moved = Math.hypot(ev.clientX - pointerDownPos.x, ev.clientY - pointerDownPos.y)
    pointerDownPos = null
    if (moved > 5) return
    handleDebugPick(ev)
  })

  const vehicleGeo = new THREE.BoxGeometry(VEHICLE_BOX.width, VEHICLE_BOX.height, VEHICLE_BOX.length)
  const vehicleMat = new THREE.MeshBasicMaterial({ color: 0xffffff })
  const vehiclesMesh = new THREE.InstancedMesh(vehicleGeo, vehicleMat, VEHICLE_CAPACITY)
  vehiclesMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage)
  vehiclesMesh.frustumCulled = false
  scene.add(vehiclesMesh)
  const dummy = new THREE.Object3D()
  for (let i = 0; i < VEHICLE_CAPACITY; i++) {
    vehiclesMesh.setColorAt(i, hexColor('#cbd5e1'))
    dummy.position.set(0, -100, 0)
    dummy.updateMatrix()
    vehiclesMesh.setMatrixAt(i, dummy.matrix)
  }
  vehiclesMesh.instanceColor.needsUpdate = true

  const resize = () => {
    const w = canvas.clientWidth || root.defaultView?.innerWidth || 1280
    const h = canvas.clientHeight || root.defaultView?.innerHeight || 720
    renderer.setSize(w, h, false)
    camera.aspect = w / Math.max(1, h)
    camera.updateProjectionMatrix()
  }
  root.defaultView?.addEventListener?.('resize', resize)

  // -------------------------------------------------------------------------
  // Spielbarer Fahrmodus ("Selbst fahren"): eigenes Fahrzeug in der Stadt
  // -------------------------------------------------------------------------
  const driveKeys = { forward: false, back: false, left: false, right: false, handbrake: false }
  let driveCar = null
  const driveCarGroup = buildPlayerCar()
  driveCarGroup.visible = false
  scene.add(driveCarGroup)
  const { hud: driveHud, titleEl: driveTitleEl, speedEl: driveSpeedEl, gearEl: driveGearEl } = buildDriveHud(root)
  let driveHudLast = { speed: -1, gear: '' }

  const isDriving = () => !!(state.playMode && driveCar)

  const syncDriveUi = () => {
    if (driveHud) driveHud.hidden = !state.playMode
    if (driveCarGroup) driveCarGroup.visible = !!state.playMode
    if (root.body?.classList) root.body.classList.toggle('driving', !!state.playMode)
  }

  const placeDriveCar = () => {
    if (!driveCar || !driveCarGroup) return
    driveCarGroup.position.set(driveCar.state.x, 0.02, driveCar.state.z)
    driveCarGroup.rotation.y = driveCar.state.heading
  }

  const resetDriveCar = () => {
    if (!city) return null
    const nowMs = typeof performance !== 'undefined' ? performance.now() : Date.now()
    if (!driveCar || driveCar.city !== city) {
      const spawn = findDriveSpawn(city)
      // Kollisionen im Fahrmodus: Bei CityGen 1.2.1 sind die Baukoerper des
      // Gebaeudeplans die Hindernisse (Innenhoefe bleiben befahrbar); die
      // Fahrphysik selbst (drive-model.js) bleibt unveraendert.
      const colliderCity = city && city.buildingPlan && Array.isArray(city.buildingPlan.buildings) && city.buildingPlan.buildings.length
        ? (() => {
            const footprints = []
            for (const b of city.buildingPlan.buildings) {
              (b.parts || []).forEach((poly, i) => footprints.push({ id: b.id + ':' + i, footprint: poly }))
            }
            return { ...city, buildings: footprints }
          })()
        : city
      driveCar = {
        city,
        index: createDriveColliderIndex(colliderCity),
        state: createDriveState(spawn),
        camPos: new THREE.Vector3(),
        camLook: new THREE.Vector3(),
        camFov: 60,
        startedAt: nowMs,
      }
    } else {
      // R / Neustart: zurueck an den Startpunkt auf derselben Karte.
      driveCar.state = createDriveState(driveCar.state.spawn)
      driveCar.startedAt = nowMs
    }
    const pose = driveCameraPose(driveCar.state)
    driveCar.camPos.set(pose.position.x, pose.position.y, pose.position.z)
    driveCar.camLook.set(pose.target.x, pose.target.y, pose.target.z)
    driveCar.camFov = pose.fov
    const spawn = driveCar.state.spawn
    state.playerInfo = spawn.roadName || spawn.laneId || null
    driveTitleEl.textContent = 'Selbst fahren' + (spawn.roadName ? ' · ' + spawn.roadName : '') + ' · ' + (state.mapSelection?.name || 'Stadt')
    driveHudLast = { speed: -1, gear: '' }
    placeDriveCar()
    return driveCar
  }

  const enterPlayMode = () => {
    if (!city || !sim) return false
    state.playMode = true
    state.overviewCamera = false
    state.parcelOverview = false
    state.followCamera = true
    state.layerMode = LAYER_VIEW_MODE.AUTO
    state.manualLayer = 0
    state.focusId = null
    driveKeys.forward = driveKeys.back = driveKeys.left = driveKeys.right = driveKeys.handbrake = false
    camView = null
    lastVisualLayer = null
    resetDriveCar()
    syncDriveUi()
    applyParcelVisuals()
    // Tastaturfokus loesen, damit Leertaste die Handbremse und nicht einen
    // zuletzt geklickten Knopf ausloest.
    try { root.activeElement?.blur?.() } catch {}
    syncUrl()
    refreshHud(true)
    return true
  }

  const exitPlayMode = () => {
    if (!state.playMode) return false
    state.playMode = false
    driveKeys.forward = driveKeys.back = driveKeys.left = driveKeys.right = driveKeys.handbrake = false
    syncDriveUi()
    camera.fov = 48
    camera.updateProjectionMatrix()
    if (driveCar) {
      const ds = driveCar.state
      rig.view.target.set(ds.x, 0.8, ds.z)
      rig.view.distance = 95
      rig.view.polar = 0.95
      rig.view.azimuth = ds.heading + Math.PI
    }
    camView = null
    lastVisualLayer = null
    state.cameraTransitionUntil = 0
    applyParcelVisuals()
    syncUrl()
    refreshHud(true)
    return true
  }

  // Ein Schritt des Spielerfahrzeugs: Arcade-Physik, Kollision mit Gebaeuden
  // und Parkhaeusern (drive-model), sanfte Kollision mit dem KI-Verkehr und
  // Verfolgerkamera.
  const updateDrive = dt => {
    if (!isDriving()) return
    const ds = driveCar.state
    const input = {
      throttle: driveKeys.forward ? 1 : 0,
      brake: driveKeys.back ? 1 : 0,
      steer: (driveKeys.right ? 1 : 0) - (driveKeys.left ? 1 : 0),
      handbrake: driveKeys.handbrake,
    }
    const stepDt = Math.min(0.1, Math.max(0.001, dt))
    // Bei niedriger Bildrate in kleinen Teilschritten rechnen, damit sich das
    // Fahrzeug in Echtzeit bewegt (auch mit Software-Renderer).
    let remaining = stepDt
    while (remaining > 1e-4) {
      const h = Math.min(0.034, remaining)
      remaining -= h
      const prev = { x: ds.x, z: ds.z }
      stepDriveState(ds, input, h, DRIVE_TUNING)
      resolveDriveMove(driveCar.index, prev, { x: ds.x, z: ds.z }, ds, DRIVE_TUNING)
      if (sim && sim.agents.length) {
        const minDist = 3.2
        let pushX = 0
        let pushZ = 0
        let hitAgent = false
        for (const agent of sim.agents) {
          if (!agent || !agent.position || (agent.layer ?? 0) !== 0) continue
          const dx = ds.x - agent.position.x
          const dz = ds.z - agent.position.z
          const d2 = dx * dx + dz * dz
          if (d2 >= minDist * minDist) continue
          const d = Math.sqrt(d2)
          if (d < 0.001) { pushZ += minDist; hitAgent = true; continue }
          pushX += (dx / d) * (minDist - d) * 0.6
          pushZ += (dz / d) * (minDist - d) * 0.6
          hitAgent = true
        }
        if (hitAgent) {
          resolveDriveMove(driveCar.index, { x: ds.x, z: ds.z }, { x: ds.x + pushX, z: ds.z + pushZ }, ds, DRIVE_TUNING)
          ds.collisions++
          ds.vx *= 0.3
          ds.vz *= 0.3
          ds.speed = ds.vx * Math.sin(ds.heading) + ds.vz * Math.cos(ds.heading)
          ds.lateral = ds.vx * Math.cos(ds.heading) - ds.vz * Math.sin(ds.heading)
        }
      }
    }
    placeDriveCar()
    if (driveCarGroup) {
      const spin = ds.odometer / 0.38
      for (const w of driveCarGroup.userData.wheels) w.rotation.x = spin
      for (const h of driveCarGroup.userData.frontWheels) h.rotation.y = -ds.steer * 0.9
    }
    // Verfolgerkamera: weich nachziehen, Blick leicht voraus, FOV nach Tempo.
    const pose = driveCameraPose(ds)
    const k = 1 - Math.exp(-stepDt * 7)
    driveCar.camPos.x += (pose.position.x - driveCar.camPos.x) * k
    driveCar.camPos.y += (pose.position.y - driveCar.camPos.y) * k
    driveCar.camPos.z += (pose.position.z - driveCar.camPos.z) * k
    driveCar.camLook.x += (pose.target.x - driveCar.camLook.x) * k
    driveCar.camLook.y += (pose.target.y - driveCar.camLook.y) * k
    driveCar.camLook.z += (pose.target.z - driveCar.camLook.z) * k
    camera.position.copy(driveCar.camPos)
    camera.lookAt(driveCar.camLook)
    driveCar.camFov += (pose.fov - driveCar.camFov) * Math.min(1, stepDt * 5)
    if (Math.abs(camera.fov - driveCar.camFov) > 0.01) {
      camera.fov = driveCar.camFov
      camera.updateProjectionMatrix()
    }
    // LOD und Sichtbarkeitspruefung der KI-Fahrzeuge beziehen sich auf den Spieler.
    rig.view.target.set(ds.x, 0, ds.z)
    const kmh = Math.abs(ds.speed) * 3.6
    const gear = ds.speed < -0.4 ? 'R' : 'D'
    if (Math.abs(kmh - driveHudLast.speed) >= 0.5 || gear !== driveHudLast.gear) {
      driveHudLast.speed = kmh
      driveHudLast.gear = gear
      driveSpeedEl.textContent = String(Math.round(kmh))
      driveGearEl.textContent = gear
    }
  }

  const driveKeyMap = {
    KeyW: 'forward', ArrowUp: 'forward',
    KeyS: 'back', ArrowDown: 'back',
    KeyA: 'left', ArrowLeft: 'left',
    KeyD: 'right', ArrowRight: 'right',
    Space: 'handbrake',
  }
  const isFieldEvent = ev => {
    const tag = ev.target && ev.target.tagName ? String(ev.target.tagName).toUpperCase() : ''
    return tag === 'INPUT' || tag === 'SELECT' || tag === 'TEXTAREA'
  }
  const onDriveKey = (ev, down) => {
    if (!state.playMode) return
    const key = driveKeyMap[ev.code]
    // Loslassen immer verarbeiten: wechselt der Fokus waehrend des Haltens in
    // ein Eingabefeld, bleibt sonst Gas oder Lenkung dauerhaft gedrueckt.
    if (key && !down) {
      driveKeys[key] = false
      ev.preventDefault()
      return
    }
    if (isFieldEvent(ev)) return
    if (down && ev.code === 'KeyR') {
      resetDriveCar()
      ev.preventDefault()
      return
    }
    if (down && ev.code === 'Escape') { exitPlayMode(); return }
    if (key) {
      driveKeys[key] = true
      ev.preventDefault()
    }
  }
  const onDriveKeyDown = ev => onDriveKey(ev, true)
  const onDriveKeyUp = ev => onDriveKey(ev, false)
  const onDriveBlur = () => {
    driveKeys.forward = driveKeys.back = driveKeys.left = driveKeys.right = driveKeys.handbrake = false
  }
  // Fokus in ein Eingabefeld (z. B. Seed): gedrueckte Fahrtasten loesen.
  const onDriveFocusIn = ev => { if (isFieldEvent(ev)) onDriveBlur() }
  root.defaultView?.addEventListener?.('keydown', onDriveKeyDown)
  root.defaultView?.addEventListener?.('keyup', onDriveKeyUp)
  root.defaultView?.addEventListener?.('blur', onDriveBlur)
  root.addEventListener?.('focusin', onDriveFocusIn)

  const disposeWorld = () => {
    if (!world) return
    scene.remove(world.group)
    // Geometrien und Materialien der alten Karte vollstaendig freigeben,
    // damit beim Map-Wechsel weder GPU-Ressourcen noch Referenzen bleiben.
    world.group.traverse(obj => {
      if (obj.geometry && typeof obj.geometry.dispose === 'function') obj.geometry.dispose()
      if (obj.material) {
        const mats = Array.isArray(obj.material) ? obj.material : [obj.material]
        for (const mat of mats) {
          if (!mat) continue
          for (const key of ['map', 'alphaMap', 'emissiveMap']) {
            if (mat[key] && typeof mat[key].dispose === 'function') mat[key].dispose()
          }
          if (typeof mat.dispose === 'function') mat.dispose()
        }
      }
    })
    disposedGeometries = []
    world = null
  }

  const collectWorldGeometries = w => {
    const list = [w.buildingsMesh?.geometry]
    const po = w.parcelOverlay
    if (po) for (const m of [po.fillMesh, po.edgeMesh, po.thickEdgeMesh, po.envelopeMesh]) if (m) list.push(m.geometry)
    for (const e of w.lanes.layers.values()) list.push(e.mesh.geometry)
    for (const e of w.structures.layers.values()) list.push(e.mesh.geometry)
    for (const e of w.spots.layers.values()) list.push(e.mesh.geometry)
    for (const entries of w.fixtures.layers.values()) for (const e of entries) list.push(e.mesh.geometry)
    return list.filter(Boolean)
  }

  // Grundstuecks-Darstellung: normale Ansicht (dezente Flaechen, duenne
  // Grenzen) oder Grundstuecksuebersicht (steiler Blick, Gebaeude aus, kraeftige
  // Flaechen und Grenzen, Baufenster sichtbar).
  const applyParcelVisuals = () => {
    if (!world || !city) return
    if (world.buildingsMesh) world.buildingsMesh.visible = !state.parcelOverview
    const overlay = world.parcelOverlay
    if (!overlay || !overlay.group) return
    const visible = !!state.parcelsVisible
    // Ohne sichtbare Grundstuecke ist auch die Uebersicht aus; Unter-Meshes und
    // Deckkraft folgen dem, damit der Zustand nie "dicke Grenzen sichtbar" meldet,
    // obwohl die Gruppe ausgeblendet ist.
    const overview = !!state.parcelOverview && visible
    overlay.group.visible = visible
    const underground = !!(state.lighting && state.lighting.underground)
    const dim = underground ? 0.55 : 1
    if (overlay.fillMaterial) overlay.fillMaterial.opacity = (overview ? 0.62 : 0.26) * dim
    if (overlay.edgeMaterial) overlay.edgeMaterial.opacity = (overview ? 0.95 : 0.78) * dim
    if (overlay.thickEdgeMaterial) overlay.thickEdgeMaterial.opacity = 0.95 * dim
    if (overlay.thickEdgeMesh) overlay.thickEdgeMesh.visible = overview
    if (overlay.envelopeMesh) overlay.envelopeMesh.visible = overview
  }

  const applyLayerVisuals = activeLayer => {
    if (!world || !city) return
    const lighting = layerSceneLighting(activeLayer, city.parkingGarages || [])
    for (const [layer, entry] of world.lanes.layers) {
      const pol = layerVisualPolicy(layer, activeLayer)
      entry.mesh.visible = pol.visible
      entry.material.opacity = pol.opacity
      entry.material.depthWrite = pol.opacity >= 0.99
    }
    for (const [layer, entry] of world.structures.layers) {
      const pol = layerVisualPolicy(layer, activeLayer)
      entry.mesh.visible = pol.visible
      entry.material.opacity = 0.74 * pol.opacity
    }
    for (const [layer, entry] of world.spots.layers) {
      const pol = layerVisualPolicy(layer, activeLayer)
      entry.mesh.visible = pol.visible
      entry.material.opacity = pol.opacity
    }
    for (const [layer, entries] of world.fixtures.layers) {
      const pol = layerVisualPolicy(layer, activeLayer)
      for (const entry of entries) {
        entry.mesh.visible = pol.visible && (layer >= 0 || lighting.underground || layer === activeLayer)
        entry.material.opacity = (entry.underground ? 0.4 : 0.9) * Math.max(0.35, pol.opacity)
      }
    }
    world.buildingsMaterial.transparent = lighting.buildingOpacity < 1
    world.buildingsMaterial.opacity = lighting.buildingOpacity
    world.buildingsMaterial.depthWrite = lighting.buildingOpacity >= 1
    world.groundMaterial.transparent = true
    world.groundMaterial.opacity = lighting.groundOpacity
    world.groundMaterial.depthWrite = lighting.groundOpacity >= 0.9
    world.groundMaterial.color.set(lighting.underground ? '#081120' : '#0d1c30')
    renderer.setClearColor(lighting.clearColor, 1)
    if (scene.fog) scene.fog.color.set(lighting.fogColor)
    hemiLight.intensity = lighting.hemisphereIntensity
    hemiLight.color.set(lighting.ambientColor)
    sun.intensity = lighting.sunIntensity
    state.lighting = lighting
    lastVisualLayer = activeLayer
    applyParcelVisuals()
  }

  const updateParkingSpots = force => {
    if (!sim || !world || !world.spots) return
    const now = typeof performance !== 'undefined' ? performance.now() : Date.now()
    if (!force && now - lastParkingSpotUpdate < 250) return
    lastParkingSpotUpdate = now
    const pm = sim.parkingManager
    let anyChanged = false
    for (const entry of world.spots.layers.values()) {
      let entryChanged = false
      entry.spots.forEach((spot, i) => {
        const live = pm ? pm.getSpot(spot.id) : null
        const status = live ? live.status : 'free'
        if (parkingStatusCache.get(spot.id) === status) return
        parkingStatusCache.set(spot.id, status)
        entry.mesh.setColorAt(i, SPOT_COLORS[status] || SPOT_COLORS.free)
        entryChanged = true
      })
      if (entryChanged) {
        anyChanged = true
        if (entry.mesh.instanceColor) entry.mesh.instanceColor.needsUpdate = true
      }
    }
    if (anyChanged) viewerPerf.textureUpdates++
  }

  const loadCity = selection => {
    state.seed = selection.params.seed
    // Erst die neue Stadt erzeugen; erst danach die alte Welt freigeben.
    const nextCity = generateCity(buildOrganicGenerationInput(selection, { widthMode: state.widthMode }))
    attachParcelPlan(nextCity)
    attachBuildingPlan(nextCity)
    disposeWorld()
    city = nextCity
    world = buildWorld(city)
    scene.add(world.group)
    disposedGeometries = collectWorldGeometries(world)
    lastVisualLayer = null
    camView = null
    const mapSize = city.params.mapSize
    scene.fog = new THREE.Fog(0x0a1220, mapSize * 1.15, mapSize * 2.8)
    camera.near = 0.5
    camera.far = mapSize * 4.5
    camera.updateProjectionMatrix()
    sun.position.set(city.layout.center.x + mapSize * 0.35, mapSize * 0.8, city.layout.center.z + mapSize * 0.25)
    rig.setCity(city)
    resize()
    rig.apply()
    applyParcelVisuals()
    return city
  }

  const startSim = count => {
    state.targetCount = count
    sim = new TrafficSimulation(city, { seed: state.seed, initialVehicles: count, city })
    state.focusId = null
    state.overviewCamera = false
    state.parcelOverview = false
    applyParcelVisuals()
    state.activeLayer = 0
    state.activeFocusId = null
    state.lastLayerInfo = null
    state.lighting = null
    state.layerSwitchCount = 0
    state.cameraTransitionUntil = (typeof performance !== 'undefined' ? performance.now() : Date.now()) + 1600
    camView = null
    lastDebugSnapshot = null
    lastDebugSnapshotAt = 0
    debugDirty = true
    lastSignalVisualUpdate = 0
    lastParkingSpotUpdate = 0
    lastPanelUpdate = 0
    parkingStatusCache = new Map()
    lastVisibleAgents = []
    vehicleColorKeys = []
    signalCounts = { green: 0, yellow: 0, red: 0 }
    lastExpert = null
    lastExpertSim = null
    lastExpertSimTime = -1
    viewerPerf.reset()
    if (debugOverlay) { debugOverlay.setVisibleLayers(debugSystem.layers); debugOverlay.group.visible = false }
    if (debugSystem.focus && debugSystem.focus.kind === 'vehicle') state.focusId = debugSystem.focus.id
    if (debugSystem.enabled && !debugSystem.focus && sim.agents.length) {
      debugSystem.setFocus('vehicle', sim.agents[0].id)
      state.focusId = sim.agents[0].id
    }
    if (debugOverlay) { debugOverlay.setVisibleLayers(debugSystem.layers); debugOverlay.group.visible = false }
    if (signalVisuals) {
      scene.remove(signalVisuals.group)
      signalVisuals.dispose()
      signalVisuals = null
    }
    signalVisuals = buildSignalVisuals(sim.signalSystem)
    if (signalVisuals.heads.length) scene.add(signalVisuals.group)
    signalCounts = signalVisuals.update(sim.time)
    lastSignalVisualUpdate = typeof performance !== 'undefined' ? performance.now() : Date.now()
    accumulator = 0
    lastTime = 0
    if (state.playMode) resetDriveCar()
    getExpert(true)
    return sim
  }

  // Map-Wechsel: alle Reset-Hooks laufen vor dem Laden der neuen Karte.
  mapSession.registerReset('signals', () => {
    if (signalVisuals) {
      scene.remove(signalVisuals.group)
      signalVisuals.dispose()
      signalVisuals = null
    }
    signalCounts = { green: 0, yellow: 0, red: 0 }
    lastSignalVisualUpdate = 0
  })
  mapSession.registerReset('debug', () => {
    debugSystem.clearFocus()
    debugSystem.setLayerFilter(null)
    state.debugLayerFilter = debugSystem.layerFilter
    lastDebugSnapshot = null
    lastDebugSnapshotAt = 0
    lastDebugSnapshotMs = 0
    debugDirty = true
    if (debugOverlay) { debugOverlay.setVisibleLayers(debugSystem.layers); debugOverlay.group.visible = false }
  })
  mapSession.registerReset('vehicles', () => {
    sim = null
    lastVisibleAgents = []
    vehicleColorKeys = []
    vehiclesMesh.count = 0
    parkingStatusCache = new Map()
    lastExpert = null
    lastExpertSim = null
    lastExpertSimTime = -1
    viewerPerf.reset()
  })
  mapSession.registerReset('world', () => {
    disposeWorld()
    city = null
    camView = null
    lastVisualLayer = null
    accumulator = 0
    lastTime = 0
    lastPanelUpdate = 0
    lastParkingSpotUpdate = 0
  })
  mapSession.registerReset('camera', () => {
    state.focusId = null
    state.activeLayer = 0
    state.activeFocusId = null
    state.layerSwitchCount = 0
    state.lastLayerInfo = null
    state.lighting = null
    state.layerMode = LAYER_VIEW_MODE.AUTO
    state.manualLayer = 0
    state.cameraTransitionUntil = (typeof performance !== 'undefined' ? performance.now() : Date.now()) + 1400
  })

  const loadMapSelection = (input, options = {}) => {
    const selection = resolveMapSelection(input)
    const initial = !!options.initial
    const count = options.count !== undefined ? clamp(Math.floor(Number(options.count) || 1), 1, VEHICLE_CAPACITY) : (state.targetCount || initialCount)
    const result = mapSession.switchTo(selection, sel => {
      mapSelection = sel
      const loadedCity = loadCity(sel)
      startSim(count)
      if (options.paused !== undefined) state.paused = !!options.paused
      return loadedCity
    }, { initial })
    if (panelApi && panelApi.setMapSelection) panelApi.setMapSelection(result.selection, result.loaded)
    syncUrl()
    refreshHud(true)
    return result.loaded
  }

  const syncUrl = () => {
    const vw = root.defaultView
    if (!vw || !vw.location || !vw.history?.replaceState) return
    try {
      const url = new URL(vw.location.href)
      if (mapSelection) applyMapSelectionToParams(url.searchParams, mapSelection)
      url.searchParams.delete('mapMenu')
      url.searchParams.set('seed', String(state.seed))
      url.searchParams.set('vehicles', String(state.targetCount))
      if (state.paused) url.searchParams.set('paused', '1')
      else url.searchParams.delete('paused')
      if (state.widthMode === 'strict') url.searchParams.set('widthMode', 'strict')
      else url.searchParams.delete('widthMode')
      if (state.layerMode === LAYER_VIEW_MODE.MANUAL) url.searchParams.set('layer', String(state.manualLayer))
      else url.searchParams.set('layer', 'auto')
      url.searchParams.set('follow', state.followCamera ? '1' : '0')
      if (state.parcelsVisible) url.searchParams.delete('parcels')
      else url.searchParams.set('parcels', '0')
      if (state.parcelOverview) url.searchParams.set('parcelView', '1')
      else url.searchParams.delete('parcelView')
      if (state.playMode) url.searchParams.set('play', '1')
      else url.searchParams.delete('play')
      if (debugSystem.enabled) {
        url.searchParams.set('debug', '1')
        url.searchParams.set('debugLayers', debugSystem.getActiveLayers().join(','))
      } else {
        url.searchParams.delete('debug')
        url.searchParams.delete('debugLayers')
      }
      if (debugSystem.layerFilter !== null && debugSystem.layerFilter !== undefined) url.searchParams.set('debugLayer', String(debugSystem.layerFilter))
      else url.searchParams.delete('debugLayer')
      if (debugSystem.focus) url.searchParams.set('debugFocus', debugSystem.focus.kind + ':' + debugSystem.focus.id)
      else url.searchParams.delete('debugFocus')
      vw.history.replaceState(null, '', url.toString())
    } catch {
      // URL-Synchronisierung ist optional (z. B. bei file://).
    }
  }

  // Steuer-Callbacks fuer das HUD
  state.onSetCount = n => {
    if (!sim) return
    state.targetCount = n
    sim.setAgentCount(n)
    syncUrl()
    refreshHud(true)
  }
  state.onTogglePause = () => {
    state.paused = !state.paused
    syncUrl()
    refreshHud(true)
  }
  state.onSetSpeed = sp => {
    state.speed = sp
    refreshHud(true)
  }
  state.onRestart = seed => {
    const next = resolveMapSelection({
      kind: 'organic',
      variant: mapSelection ? mapSelection.variant : 'standard',
      params: { ...(mapSelection ? mapSelection.params : {}), seed: seed >>> 0 },
    })
    loadMapSelection(next, { count: state.targetCount })
  }
  state.onLoadMap = input => {
    try {
      loadMapSelection(input, { count: state.targetCount })
      return true
    } catch (err) {
      showError(err)
      return false
    }
  }
  state.onToggleHighlight = checked => {
    state.highlightStates = checked
  }
  state.onTogglePlay = () => {
    if (state.playMode) exitPlayMode()
    else enterPlayMode()
  }
  state.onSetLayerMode = (mode, layer) => {
    if (state.playMode) exitPlayMode()
    if (mode === LAYER_VIEW_MODE.MANUAL && Number.isInteger(layer)) {
      state.layerMode = LAYER_VIEW_MODE.MANUAL
      state.manualLayer = layer
      state.overviewCamera = false
      state.parcelOverview = false
    } else {
      state.layerMode = LAYER_VIEW_MODE.AUTO
    }
    applyParcelVisuals()
    state.cameraTransitionUntil = (typeof performance !== 'undefined' ? performance.now() : Date.now()) + 1400
    syncUrl()
    refreshHud(true)
  }
  state.onFocusNext = () => {
    if (state.playMode) exitPlayMode()
    if (!sim || !sim.agents.length) return
    const idx = sim.agents.findIndex(a => a.id === state.focusId)
    const next = sim.agents[(idx + 1) % sim.agents.length]
    state.focusId = next ? next.id : null
    if (state.overviewCamera) {
      state.overviewCamera = false
      state.followCamera = true
    }
    if (state.parcelOverview) {
      state.parcelOverview = false
      applyParcelVisuals()
    }
    state.layerMode = LAYER_VIEW_MODE.AUTO
    state.cameraTransitionUntil = (typeof performance !== 'undefined' ? performance.now() : Date.now()) + 1400
    refreshHud(true)
  }
  state.onShowOverview = () => {
    if (state.playMode) exitPlayMode()
    state.overviewCamera = true
    state.parcelOverview = false
    state.followCamera = false
    state.layerMode = LAYER_VIEW_MODE.AUTO
    const now = typeof performance !== 'undefined' ? performance.now() : Date.now()
    if (camView) camView.transitioning = true
    state.cameraTransitionUntil = now + 1400
    applyParcelVisuals()
    syncUrl()
    refreshHud(true)
  }
  state.onToggleParcels = checked => {
    state.parcelsVisible = !!checked
    if (!state.parcelsVisible) state.parcelOverview = false
    applyParcelVisuals()
    syncUrl()
    refreshHud(true)
  }
  state.onShowParcelOverview = () => {
    if (state.playMode) exitPlayMode()
    state.parcelOverview = !state.parcelOverview
    if (state.parcelOverview) {
      state.parcelsVisible = true
      state.overviewCamera = false
      state.followCamera = false
      state.layerMode = LAYER_VIEW_MODE.AUTO
      const now = typeof performance !== 'undefined' ? performance.now() : Date.now()
      if (camView) camView.transitioning = true
      state.cameraTransitionUntil = now + 1400
    }
    applyParcelVisuals()
    syncUrl()
    refreshHud(true)
  }
  state.onToggleFollow = checked => {
    if (state.playMode) exitPlayMode()
    state.followCamera = checked
    if (checked) {
      state.overviewCamera = false
      state.parcelOverview = false
      state.layerMode = LAYER_VIEW_MODE.AUTO
    }
    applyParcelVisuals()
    state.cameraTransitionUntil = (typeof performance !== 'undefined' ? performance.now() : Date.now()) + 1200
    syncUrl()
    refreshHud(true)
  }
  state.onToggleDebug = checked => {
    debugSystem.setEnabled(!!checked)
    state.debugEnabled = debugSystem.enabled
    if (debugSystem.enabled && sim && !debugSystem.focus && sim.agents.length) {
      debugSystem.setFocus('vehicle', sim.agents[0].id)
      state.focusId = sim.agents[0].id
    }
    if (debugOverlay) { debugOverlay.setVisibleLayers(debugSystem.layers); if (!debugSystem.enabled) debugOverlay.group.visible = false }
    debugDirty = true
    syncUrl()
    refreshHud(true)
  }
  state.onToggleDebugLayer = (id, checked) => {
    debugSystem.setLayer(id, !!checked)
    state.debugLayers = { ...debugSystem.layers }
    if (debugOverlay) debugOverlay.setVisibleLayers(debugSystem.layers)
    debugDirty = true
    syncUrl()
    refreshHud(true)
  }
  state.onSetDebugLayerFilter = layer => {
    debugSystem.setLayerFilter(layer)
    state.debugLayerFilter = debugSystem.layerFilter
    debugDirty = true
    syncUrl()
    refreshHud(true)
  }
  state.onDebugSelect = (kind, id) => {
    if (!kind || id === null || id === undefined || id === '') {
      debugSystem.clearFocus()
    } else {
      debugSystem.setFocus(kind, id)
      if ((kind === 'vehicle' || kind === 'traffic') && sim) {
        const a = sim.agentById.get(id)
        if (a) {
          state.focusId = a.id
          state.layerMode = LAYER_VIEW_MODE.AUTO
          state.cameraTransitionUntil = (typeof performance !== 'undefined' ? performance.now() : Date.now()) + 1400
        }
      }
    }
    debugDirty = true
    syncUrl()
    refreshHud(true)
  }
  state.onDebugDiagnose = () => {
    getExpert(true)
    debugDirty = true
    refreshHud(true)
  }

  const buildDebugInfoText = () => {
    if (!sim) return 'Keine Simulation geladen.'
    const lines = []
    const activeLayers = debugSystem.getActiveLayers()
    lines.push('DEBUG: ' + (debugSystem.enabled ? 'AN' : 'AUS') + ' · Ebenenfilter: ' + (debugSystem.layerFilter === null || debugSystem.layerFilter === undefined ? 'alle' : debugSystem.layerFilter) +
      ' · Overlays: ' + (activeLayers.length ? activeLayers.join(', ') : 'keine') + ' · Snapshot: ' + lastDebugSnapshotMs.toFixed(1) + ' ms')
    if (lastDebugSnapshot) {
      const c = lastDebugSnapshot.counts
      lines.push('Snapshot: ' + c.roads + ' Strassen, ' + c.lanes + ' Spuren, ' + c.intersections + ' Kreuzungen, ' + c.traffic + ' Fahrzeuge, ' + c.signals + ' Ampeln, ' +
        c.parkingGarages + ' Parkhaeuser/' + c.parkingSpots + ' Plaetze/' + c.parkingRamps + ' Rampen/' + c.parkingVehicles + ' Parkfahrzeuge')
    }
    const expert = getExpert(false)
    if (expert?.diagnostics) {
      const d = expert.diagnostics
      const s = d.summary || {}
      lines.push('')
      lines.push('DIAGNOSE (' + (expert.diagnosticsMs || 0).toFixed(2) + ' ms): ' + (d.healthy ? 'gesund' : 'FEHLER') + ' · ' + (s.total || 0) + ' Befunde (' + (s.errors || 0) + ' Fehler, ' + (s.warnings || 0) + ' Warnungen)')
      for (const issue of (d.issues || []).slice(0, 5)) lines.push('  [' + issue.severity + '] ' + issue.code + ' ' + (issue.vehicleId ? 'Fzg ' + issue.vehicleId + ' ' : '') + (issue.laneId ? 'Spur ' + issue.laneId + ' ' : '') + (issue.nodeId ? 'Knoten ' + issue.nodeId + ' ' : '') + '– ' + issue.message)
    }
    if (expert?.deadlocks) {
      const dl = expert.deadlocks
      const s = dl.summary || {}
      lines.push('')
      lines.push('DEADLOCKS (' + (expert.analysisMs || 0).toFixed(2) + ' ms): ' + (s.realDeadlocks || 0) + ' echte, ' + (s.normalWaiting || 0) + ' normales Warten')
      lines.push('  Zyklen ' + (s.waitCycles || 0) + ' · Schleifen ' + (s.routeLoops || 0) + ' · unerreichbar ' + (s.unreachableWaits || 0) + ' · Rampen ' + (s.rampBlocks || 0) + ' · Kreuzungen ' + (s.intersectionBacklogs || 0) + ' · Dauernblockade ' + (s.persistentBlocks || 0))
      const normalText = Object.entries(s.normalByReason || {}).map(([k, v]) => k + '=' + v).join(', ')
      if (normalText) lines.push('  Normales Warten: ' + normalText)
      for (const d of (dl.realDeadlocks || []).slice(0, 4)) lines.push('  [' + d.type + '] ' + d.reason)
    }
    const vp = viewerPerf.summary()
    const stats = sim.getStats()
    const perf = stats.performance || {}
    const router = sim.router?.getStats ? sim.router.getStats() : (sim.router?.stats || {})
    const checksTotal = sim.stats.collisionChecks || 0
    const elapsedWall = Math.max(0.001, (typeof performance !== 'undefined' ? performance.now() : Date.now()) - (viewerPerf.wallStart || 0))
    const graphStats = sim.graph?.getStats ? sim.graph.getStats() : {}
    const mem = (typeof performance !== 'undefined' && performance.memory) ? ' · Heap ' + ((performance.memory.usedJSHeapSize || 0) / 1048576).toFixed(1) + ' MB' : ''
    lines.push('')
    lines.push('PERFORMANCE: ' + vp.fps.toFixed(1) + ' FPS · Frame ' + vp.frameMsAvg.toFixed(1) + '/' + vp.frameMsMax.toFixed(1) + ' ms · Schritt avg/max ' + (perf.avgStepMs || 0).toFixed(2) + '/' + (perf.maxStepMs || 0).toFixed(2) + ' ms' + mem)
    lines.push('  Fahrzeuge aktiv ' + stats.vehicles + ' (gerendert ' + vp.visibleVehicles + ', LOD nah/mittel/fern/aus ' + debugLodCounts.near + '/' + debugLodCounts.mid + '/' + debugLodCounts.far + '/' + debugLodCounts.hidden + ') · Graph-Knoten ' + (graphStats.nodes ?? sim.network?.nodes?.size ?? '?') + ' · Spuren ' + (graphStats.lanes ?? sim.graph.laneById.size) + ' · Draw Calls ' + (vp.drawCalls ?? '?'))
    lines.push('  Routing: ' + (router.requests || 0) + ' Anfragen · Cache ' + ((router.cacheHitRate || 0) * 100).toFixed(1) + '% · avg ' + (router.averageMs || 0).toFixed(3) + ' ms · total ' + (router.totalMs || 0).toFixed(1) + ' ms')
    lines.push('  Kollisionen: ' + checksTotal + ' Pruefungen (' + (checksTotal / (elapsedWall / 1000)).toFixed(0) + '/s) · Warnungen ' + sim.stats.collisionWarnings + ' · Clamps ' + sim.stats.safetyClamps)
    const selected = lastDebugSnapshot?.selected
    const focus = debugSystem.focus
    if (selected) {
      lines.push('')
      lines.push('AUSWAHL (' + selected.kind + '):')
      if (selected.kind === 'vehicle') {
        const b = selected.blocking || {}
        lines.push('  ' + selected.id + ' · Zustand ' + selected.state + ' · ' + (selected.speedKmh ?? 0).toFixed(1) + ' km/h · Spur ' + (selected.laneId || '–') + ' (Ebene ' + selected.layer + ', Typ ' + (selected.laneType || '–') + ')')
        lines.push('  Position (' + (selected.position?.x ?? 0).toFixed(1) + ', ' + (selected.position?.y ?? 0).toFixed(1) + ', ' + (selected.position?.z ?? 0).toFixed(1) + ') · Routenindex ' + selected.routeIndex + '/' + (selected.routeLaneIds?.length || 0))
        lines.push('  Route: ' + (selected.routeRemaining?.slice(0, 7).join(' → ') || '–') + ((selected.routeRemaining?.length || 0) > 7 ? ' …' : ''))
        if (selected.destination) lines.push('  Ziel: ' + (selected.destination.laneId || '–') + ' @(' + (selected.destination.x ?? 0).toFixed(1) + ', ' + (selected.destination.z ?? 0).toFixed(1) + ')' + (selected.destination.parkingSpotId ? ' · Parkplatz ' + selected.destination.parkingSpotId + ' (' + selected.destination.garageId + ', Ebene ' + selected.destination.layer + ')' : ''))
        lines.push('  Blockierung: ' + (b.blocked ? 'JA' : 'nein') + (b.reason ? ' · Grund ' + b.reason : '') + (b.blockedBy?.length ? ' · blockiert von ' + b.blockedBy.join(', ') : '') + (b.waitingFor?.length ? ' · wartet auf ' + b.waitingFor.join(', ') : '') + (b.waitTime ? ' · ' + b.waitTime.toFixed(1) + ' s' : ''))
      } else if (selected.kind === 'lane') {
        lines.push('  ' + selected.id + ' · Strasse ' + (selected.roadId || '–') + ' · Typ ' + selected.type + ' · Richtung ' + (selected.travel || (selected.isInternal ? 'intern' : '–')) + ' · Ebene ' + selected.layer + (selected.isInternal ? ' · Kreuzung ' + (selected.intersectionId || '–') : ''))
        lines.push('  Laenge ' + (selected.length ?? 0).toFixed(1) + ' m · Tempolimit ' + (selected.speedLimit ?? '–') + ' · Manoever ' + ((selected.maneuvers || []).join(', ') || '–'))
        lines.push('  Vorgaenger: ' + ((selected.predecessors || []).join(', ') || '–') + ' · Nachfolger: ' + ((selected.successors || []).join(', ') || '–'))
        lines.push('  Start (' + selected.start.x.toFixed(1) + ', ' + selected.start.y.toFixed(1) + ', ' + selected.start.z.toFixed(1) + ') → Ende (' + selected.end.x.toFixed(1) + ', ' + selected.end.y.toFixed(1) + ', ' + selected.end.z.toFixed(1) + ') · Halteposition ' + (selected.stopPosition ? '(' + selected.stopPosition.x.toFixed(1) + ', ' + selected.stopPosition.z.toFixed(1) + ')' : '–'))
      } else if (selected.kind === 'road') {
        lines.push('  ' + selected.id + ' · "' + selected.name + '" · Typ ' + selected.type + ' · ' + selected.laneCount + ' Spuren' + (selected.oneWay ? ' · Einbahn' : ' · bidirektional') + ' · Ebene ' + selected.layer)
        lines.push('  Laenge ' + (selected.length ?? 0).toFixed(1) + ' m · Tempolimit ' + (selected.speedLimit ?? '–') + ' · Knoten ' + (selected.startNodeId || '?') + ' → ' + (selected.endNodeId || '?') + ' · Fahrtrichtung ' + (selected.heading * 180 / Math.PI).toFixed(0) + '°')
        lines.push('  Spuren: ' + ((selected.laneIds || []).join(', ') || '–'))
      } else if (selected.kind === 'intersection') {
        lines.push('  ' + selected.id + ' · Knoten ' + (selected.nodeId || '–') + ' · Typ ' + selected.type + ' · Ebene ' + selected.layer + ' · Radius ' + (selected.radius ?? '–') + ' · Position (' + selected.x.toFixed(1) + ', ' + selected.z.toFixed(1) + ')')
        lines.push('  Zufahrten ' + (selected.approaches?.length || 0) + ' · Bewegungen ' + (selected.movements?.length || 0) + ' · Konfliktpunkte ' + (selected.conflictPoints?.length || 0) + ' · Haltepositionen ' + (selected.stopPositions?.length || 0) + ' · interne Spuren ' + (selected.internalLaneIds?.length || 0))
        for (const m of (selected.movements || []).slice(0, 6)) lines.push('  Bewegung ' + m.fromLaneId + ' → ' + m.toLaneId + ' · ' + (m.maneuver || []).join('/') + ' · Konflikte ' + (m.conflictPoints?.length || 0))
        if (selected.conflictPoints?.length) lines.push('  Konfliktpunkte: ' + selected.conflictPoints.slice(0, 6).map(p => '(' + p.x.toFixed(1) + ', ' + p.z.toFixed(1) + ' ' + p.type + ')').join(' '))
        if (selected.stopPositions?.length) lines.push('  Haltepositionen: ' + selected.stopPositions.slice(0, 6).map(p => p.laneId + '@(' + p.x.toFixed(1) + ', ' + p.z.toFixed(1) + ')').join(' '))
      } else if (selected.kind === 'signal') {
        const cp = selected.conflictPairs || []
        lines.push('  Ampel ' + selected.intersectionId + ' · Knoten ' + (selected.nodeId || '–') + ' · Typ ' + (selected.type || '–') + ' · Ebene ' + selected.layer)
        lines.push('  Phase: ' + (selected.phaseName || selected.phaseId || '–') + ' (' + (selected.phaseKind || '–') + ') · Intervall ' + (selected.interval || '–') + ' · Rest ' + (selected.remaining ?? 0).toFixed(1) + ' s · Umlauf ' + (selected.cycleLength ?? 0).toFixed(1) + ' s')
        lines.push('  Spuren (' + (selected.lanes?.length || 0) + '): ' + ((selected.lanes || []).slice(0, 8).join(', ') || '–') + ((selected.lanes?.length || 0) > 8 ? ' …' : '') + ' · Gruen: ' + ((selected.greenLanes || []).join(', ') || '–'))
        lines.push('  Freigegeben: ' + ((selected.protectedMovements || []).join(', ') || '–') + ' · Nachgiebig: ' + ((selected.permissiveMovements || []).join(', ') || '–'))
        lines.push('  Konfliktbewegungen: ' + cp.length + ' Paare (' + cp.filter(p => p.active).length + ' gleichzeitig aktiv)' + (cp.length ? ' · z. B. ' + cp.slice(0, 4).map(p => p.movementIds.join('×') + ' [' + p.states.join('/') + ']').join(', ') : ''))
        for (const h of (selected.heads || []).slice(0, 6)) lines.push('  Kopf ' + (h.laneId || h.id) + ': ' + h.state + ' @(' + (h.stopPosition?.x ?? 0).toFixed(1) + ', ' + (h.stopPosition?.z ?? 0).toFixed(1) + ')')
      } else if (selected.kind === 'garage') {
        lines.push('  ' + selected.id + ' · "' + selected.name + '" · ' + selected.kind + ' · Ebenen ' + selected.levels.length)
        for (const lv of selected.levelInfo || []) lines.push('  Ebene ' + lv.label + ' (' + lv.layer + ', y=' + lv.elevation + '): ' + lv.spotCount + ' Plaetze · frei ' + lv.free + ' · reserviert ' + lv.reserved + ' · belegt ' + lv.occupied)
        const pk = lastDebugSnapshot.layers.parking
        if (pk) {
          const ramps = pk.ramps.filter(r => r.garageId === selected.id)
          lines.push('  Rampen: ' + (ramps.map(r => r.id + ' (' + r.fromLayer + '→' + r.toLayer + ', ' + (r.upLaneId ? 'auf ' + r.upLaneId : '') + (r.downLaneId ? ' / ab ' + r.downLaneId : '') + ')').join('; ') || '–'))
          lines.push('  Belegung: ' + pk.occupancy.free + ' frei / ' + pk.occupancy.reserved + ' reserviert / ' + pk.occupancy.occupied + ' belegt · Parkfahrzeuge: ' + (pk.vehicles.filter(v => v.garageId === selected.id).map(v => v.vehicleId + '→' + (v.spotId ? v.spotId.split('-').pop() : '?')).join(', ') || '–'))
        }
      } else if (selected.kind === 'spot') {
        lines.push('  ' + selected.id + ' · Parkhaus ' + (selected.garageId || '–') + ' · Ebene ' + selected.layer + ' (' + (selected.levelLabel || '–') + ') · Status ' + selected.status)
        lines.push('  reserviert von ' + (selected.reservedBy || '–') + ' · belegt von ' + (selected.occupiedBy || '–') + ' · Position (' + selected.x.toFixed(1) + ', ' + selected.y.toFixed(1) + ', ' + selected.z.toFixed(1) + ')')
      }
    } else if (focus) {
      lines.push('')
      lines.push('AUSWAHL: ' + focus.kind + ':' + focus.id + (debugSystem.enabled ? ' (nicht im aktuellen Snapshot/Filter enthalten)' : ' (Debug-Overlays aktivieren, um Details zu laden)'))
    } else {
      lines.push('')
      lines.push('AUSWAHL: keine – im Debug-Modus in die 3D-Ansicht klicken oder Fokus-ID setzen.')
    }
    return lines.join('\n')
  }

  const panelApi = buildPanel(root, state)
  if (panel && !panel.querySelector('.control-box')) {
    // buildPanel liefert immer ein Refresh-Objekt; falls das Panel fehlt, bleibt es leer.
  }

  function refreshHud(force = false) {
    if (!sim) return
    const now = typeof performance !== 'undefined' ? performance.now() : Date.now()
    if (!force && now - lastPanelUpdate < 250) return
    lastPanelUpdate = now
    panelApi.refresh(sim, fps)
    if (panelApi.setRenderInfo) {
      const info = renderer.info.render
      panelApi.setRenderInfo({ calls: info.calls, triangles: info.triangles })
    }
    if (panelApi.setDebugInfo) {
      panelApi.setDebugInfo({
        enabled: debugSystem.enabled,
        layers: debugSystem.layers,
        layerFilter: debugSystem.layerFilter,
        focus: debugSystem.focus,
        text: buildDebugInfoText(),
      })
    }
    const vw = root.defaultView
    if (vw) {
      const summary = sim.getSummary()
      const st = sim.stats
      const expertNow = lastExpert
      const viewerSummary = viewerPerf.summary()
      vw.__RUHR_TRAFFIC__ = {
        ready: true,
        map: {
          kind: mapSelection.kind,
          name: mapSelection.name,
          variant: mapSelection.variant,
          mapSize: mapSelection.mapSize,
          seed: mapSelection.params.seed,
          signature: city?.signature || null,
          generation: mapSession.getGeneration(),
          switches: mapSession.getSwitchCount(),
          cityVersion: CITY_GENERATION_VERSION,
          cityReleaseId: CITY_GENERATION_ID,
          cityReleaseDate: CITY_GENERATION_RELEASED_AT,
        },
        seed: sim.seed,
        time: summary.time,
        paused: state.paused,
        speed: state.speed,
        targetVehicles: state.targetCount,
        vehicles: summary.vehicles,
        states: summary.states,
        stats: {
          tripsCompleted: st.tripsCompleted,
          laneChangesStarted: st.laneChangesStarted,
          laneChangesCompleted: st.laneChangesCompleted,
          layerTransitions: st.layerTransitions,
          blockedEvents: st.blockedEvents,
          deadlocksDetected: st.deadlocksDetected,
          deadlocksResolved: st.deadlocksResolved,
          reroutes: st.reroutes,
          collisionWarnings: st.collisionWarnings,
          parkingStops: st.parkingStops,
          parkingReservations: st.parkingReservations,
          parkingOccupied: st.parkingOccupied,
          parkingReleased: st.parkingReleased,
          parkingManeuvers: st.parkingManeuvers,
          avgSpeed: summary.avgSpeed,
          avgStepMs: sim.getStats().performance.avgStepMs,
          intersectionEntries: st.intersectionEntries,
        },
        activeLayer: state.activeLayer,
        layerLabel: layerLabel(state.activeLayer),
        layerMode: state.layerMode,
        manualLayer: state.manualLayer,
        followCamera: state.followCamera,
        playMode: !!state.playMode,
        parcelsVisible: !!state.parcelsVisible,
        parcelOverview: !!state.parcelOverview,
        parcelPlan: city?.parcelPlan ? { version: city.parcelPlan.version, signature: city.parcelPlan.signature, parcels: city.parcelPlan.stats.parcels, blocksWithParcels: city.parcelPlan.stats.blocksWithParcels, facilities: city.parcelPlan.facilities.length } : null,
        buildingPlan: city?.buildingPlan ? { version: city.buildingPlan.version, signature: city.buildingPlan.signature, buildings: city.buildingPlan.stats.buildings, builtParcels: city.buildingPlan.stats.builtParcels, buildableParcels: city.buildingPlan.stats.buildableParcels, unplacedBuildable: city.buildingPlan.stats.unplacedBuildable } : null,
        player: driveCar ? {
          x: driveCar.state.x,
          z: driveCar.state.z,
          heading: driveCar.state.heading,
          speedKmh: Math.abs(driveCar.state.speed) * 3.6,
          speed: driveCar.state.speed,
          steer: driveCar.state.steer,
          odometer: driveCar.state.odometer,
          collisions: driveCar.state.collisions,
          laneId: driveCar.state.spawn.laneId,
          roadName: driveCar.state.spawn.roadName,
          spawn: { ...driveCar.state.spawn },
          camera: { x: camera.position.x, y: camera.position.y, z: camera.position.z, fov: camera.fov },
        } : null,
        focusVehicleId: state.activeFocusId,
        focusLayer: state.lastLayerInfo?.focusLayer ?? null,
        layerSwitchCount: state.layerSwitchCount,
        lighting: state.lighting ? {
          underground: state.lighting.underground,
          ambient: state.lighting.ambient,
          ambientColor: state.lighting.ambientColor,
          hemisphereIntensity: state.lighting.hemisphereIntensity,
          fixtureCount: state.lighting.fixtures.length,
          cutaway: state.lighting.cutaway,
        } : null,
        layerVisibility: (state.lastLayerInfo?.layers || []).map(l => ({ layer: l.layer, label: l.label, visible: l.visible, opacity: l.opacity, relative: l.relative })),
        garages: (city.parkingGarages || []).map(g => ({ id: g.id, kind: g.kind, levels: g.levels, spots: g.spots.length, ramps: g.ramps.length })),
        parking: sim.getStats().parking,
        signals: sim.signalSystem ? { ...sim.signalSystem.describe(), lampStates: { ...signalCounts } } : null,
        graph: sim.graph.getStats(),
        render: { calls: renderer.info.render.calls, triangles: renderer.info.render.triangles },
        debug: {
          enabled: debugSystem.enabled,
          layers: { ...debugSystem.layers },
          layerFilter: debugSystem.layerFilter,
          focus: debugSystem.focus ? { ...debugSystem.focus } : null,
          snapshotMs: lastDebugSnapshotMs,
          counts: lastDebugSnapshot ? lastDebugSnapshot.counts : null,
          overlayLines: debugOverlay ? { ...debugOverlay.lineCounts } : null,
        },
        diagnostics: expertNow?.diagnostics ? { healthy: expertNow.diagnostics.healthy, summary: expertNow.diagnostics.summary, issues: expertNow.diagnostics.issues.slice(0, 25) } : null,
        deadlockAnalysis: expertNow?.deadlocks ? { summary: expertNow.deadlocks.summary, realDeadlocks: expertNow.deadlocks.realDeadlocks.slice(0, 25) } : null,
        performance: {
          viewer: viewerSummary,
          stepMsAvg: sim.getStats().performance.avgStepMs,
          stepMsMax: sim.getStats().performance.maxStepMs || 0,
          routing: sim.router?.getStats ? sim.router.getStats() : null,
          collisionChecks: sim.stats.collisionChecks,
          graphics: { quality: viewerSummary.quality, lodCounts: { ...debugLodCounts }, visibleVehicles: viewerSummary.visibleVehicles, totalVehicles: viewerSummary.totalVehicles },
        },
      }
    }
  }

  const getVehicleColor = key => {
    let color = vehicleColorCache.get(key)
    if (!color) {
      color = hexColor(key)
      if (vehicleColorCache.size > 256) vehicleColorCache.clear()
      vehicleColorCache.set(key, color)
    }
    return color
  }

  // Fahrzeug-Rendering mit Sichtbarkeitspruefung (Frustum), LOD nach Distanz
  // und gepackten sichtbaren Instanzen. Farben werden nur bei Aenderung gesetzt.
  const updateVehicles = (now = 0) => {
    if (!sim) return
    const agents = sim.agents
    camera.updateMatrixWorld()
    projScreenMatrix.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse)
    frustum.setFromProjectionMatrix(projScreenMatrix)
    const target = rig.view.target
    const visible = []
    const counts = { near: 0, mid: 0, far: 0, hidden: 0 }
    for (const a of agents) {
      if (!a || !a.position) continue
      const aLayer = a.layer ?? 0
      const policy = layerVisualPolicy(aLayer, state.activeLayer)
      if (!policy.visible) { counts.hidden++; continue }
      const groundY = Number.isFinite(a.position.y) ? a.position.y : layerElevation(aLayer)
      const y = groundY + VEHICLE_BOX.height / 2 + 0.12
      tempSphere.center.set(a.position.x, y, a.position.z)
      tempSphere.radius = 3.4
      if (!frustum.intersectsSphere(tempSphere)) { counts.hidden++; continue }
      const dx = a.position.x - target.x
      const dz = a.position.z - target.z
      const d2 = dx * dx + dz * dz
      let scale = 1
      let lod
      if (d2 <= 180 * 180) { lod = 'near'; counts.near++; scale = 1 }
      else if (d2 <= 480 * 480) { lod = 'mid'; counts.mid++; scale = 0.85 }
      else { lod = 'far'; counts.far++; scale = 0.62 }
      visible.push({ a, y, scale, dimmed: policy.dimmed })
      if (visible.length >= VEHICLE_CAPACITY) break
    }
    lastVisibleAgents = visible.map(v => v.a)
    debugLodCounts.near = counts.near; debugLodCounts.mid = counts.mid; debugLodCounts.far = counts.far; debugLodCounts.hidden = counts.hidden
    let colorDirty = false
    for (let i = 0; i < visible.length; i++) {
      const { a, y, scale, dimmed } = visible[i]
      dummy.position.set(a.position.x, y, a.position.z)
      dummy.rotation.set(0, a.heading || 0, 0)
      dummy.scale.set(scale, scale, scale)
      dummy.updateMatrix()
      vehiclesMesh.setMatrixAt(i, dummy.matrix)
      const stateHex = state.highlightStates ? STATE_COLORS[a.state] : null
      const baseHex = stateHex || a.color || '#e2e8f0'
      const key = baseHex + (dimmed ? '|dim' : '|lit')
      if (vehicleColorKeys[i] !== key) {
        vehicleColorKeys[i] = key
        let col = getVehicleColor(baseHex)
        if (dimmed) col = col.clone().multiplyScalar(0.62)
        vehiclesMesh.setColorAt(i, col)
        colorDirty = true
      }
    }
    vehiclesMesh.count = visible.length
    vehiclesMesh.instanceMatrix.needsUpdate = true
    if (colorDirty && vehiclesMesh.instanceColor) vehiclesMesh.instanceColor.needsUpdate = true
    viewerPerf.visibleVehicles = visible.length
    viewerPerf.totalVehicles = agents.length
    viewerPerf.lodCounts = counts
  }

  const loop = () => {
    frameHandle = root.defaultView?.requestAnimationFrame?.(loop) || setTimeout(loop, 16)
    const now = typeof performance !== 'undefined' ? performance.now() : Date.now()
    if (!lastTime) lastTime = now
    const realDt = Math.min(0.1, Math.max(0, (now - lastTime) / 1000))
    lastTime = now
    if (realDt > 0) fps = fps * 0.9 + (1 / realDt) * 0.1
    if (sim && !state.paused) {
      accumulator += realDt * state.speed
      let steps = 0
      const maxSteps = 12
      while (accumulator >= sim.dt && steps < maxSteps) {
        sim.step()
        accumulator -= sim.dt
        steps++
      }
      if (accumulator > sim.dt * maxSteps) accumulator = 0
    }
    if (sim && signalVisuals) {
      if (now - lastSignalVisualUpdate >= 100) {
        signalCounts = signalVisuals.update(sim.time)
        lastSignalVisualUpdate = now
      }
    }
    if (sim && city && world) {
      const playing = !!(state.playMode && driveCar)
      if (state.focusId && !sim.agents.some(a => a.id === state.focusId)) state.focusId = null
      const focus = playing ? null : pickFocusAgent(sim.agents, state.focusId)
      const focusLayer = playing ? 0 : (focus ? (focus.layer ?? 0) : 0)
      const availableLayers = new Set([0])
      for (const g of city.parkingGarages || []) for (const l of g.levels || []) availableLayers.add(l)
      const activeLayer = playing ? 0 : resolveActiveLayer({
        mode: state.layerMode,
        manualLayer: state.manualLayer,
        focusLayer,
        availableLayers: [...availableLayers],
      })
      const focusPosition = focus ? {
        x: focus.position.x,
        y: Number.isFinite(focus.position.y) ? focus.position.y : layerElevation(focus.layer ?? 0),
        z: focus.position.z,
        layer: focus.layer ?? 0,
      } : null
      // Im Fahrmodus setzt updateDrive Kamera und Blickziel selbst.
      const desired = !playing && cameraTargetForLayer({
        activeLayer,
        focusPosition,
        layerMode: state.layerMode,
        garages: city.parkingGarages || [],
        mapSize: city.params.mapSize,
        center: city.layout.center,
        followCamera: state.followCamera,
        overviewCamera: state.overviewCamera,
        parcelOverview: state.parcelOverview,
      })
      if (desired) {
        if (!camView) {
          camView = createCameraViewState({ activeLayer, target: desired, distance: rig.view.distance, polar: rig.view.polar })
          camView.layer = activeLayer
          state.cameraTransitionUntil = now + 1200
        }
        const beforeLayer = camView.layer
        const dtCam = realDt > 0 ? realDt : 0.016
        const stepped = stepCameraView(camView, desired, dtCam, { time: sim.time })
        if (stepped.layerChanged || beforeLayer !== activeLayer) {
          state.layerSwitchCount++
          state.cameraTransitionUntil = now + Math.max(1300, 900 / Math.max(0.5, state.speed))
        }
        camView = { ...stepped, layer: activeLayer }
        // Kamera-Ziel folgt Fokusfahrzeug bzw. gewaehlter Parkhausebene.
        rig.view.target.set(camView.target.x, camView.target.y, camView.target.z)
        if (now < state.cameraTransitionUntil) {
          rig.view.distance = camView.distance
          rig.view.polar = camView.polar
        }
        rig.apply()
      } else {
        camView = null
      }
      state.activeLayer = activeLayer
      state.activeFocusId = playing ? 'player' : (focus ? focus.id : null)
      const layerInfo = describeLayerState(activeLayer, city.parkingGarages || [])
      layerInfo.focusLayer = focusLayer
      state.lastLayerInfo = layerInfo
      if (lastVisualLayer !== activeLayer) applyLayerVisuals(activeLayer)
      updateParkingSpots(frames <= 1)
      if (debugSystem.enabled) {
        // Fokusfahrzeug recycelt? Dann auf das erste Fahrzeug wechseln.
        if (debugSystem.focus && debugSystem.focus.kind === 'vehicle' && !sim.agentById.has(debugSystem.focus.id)) {
          const first = sim.agents[0]
          if (first) { debugSystem.setFocus('vehicle', first.id); state.focusId = first.id }
          debugDirty = true
        }
        if (debugDirty || now - lastDebugSnapshotAt >= 400) {
          lastDebugSnapshot = debugSystem.snapshot(sim, { reuseStatic: true })
          lastDebugSnapshotMs = debugSystem.lastSnapshotMs
          lastDebugSnapshotAt = now
          debugDirty = false
          if (debugOverlay) {
            debugOverlay.setVisibleLayers(debugSystem.layers)
            debugOverlay.render(lastDebugSnapshot, {
              sim,
              target: rig.view.target,
              activeLayer: state.activeLayer,
              focus: debugSystem.focus,
            })
          }
        }
      } else if (debugOverlay && debugOverlay.group.visible) {
        debugOverlay.group.visible = false
      }
    }
    updateVehicles(now)
    if (state.playMode && driveCar && sim && city && world) {
      updateDrive(realDt > 0 ? realDt : 0.016)
    }
    renderer.render(scene, camera)
    frames++
    viewerPerf.frame(now, {
      visibleVehicles: lastVisibleAgents.length,
      totalVehicles: sim ? sim.agents.length : 0,
      sprites: debugOverlay ? debugOverlay.labelCount : 0,
      drawCalls: renderer.info.render.calls,
      debugSnapshotMs: lastDebugSnapshotMs,
      lodCounts: debugLodCounts,
      quality: (sim && sim.agents.length > 300) ? 'high-load' : 'standard',
    })
    refreshHud(frames <= 2)
  }

  const showError = err => {
    const message = err && err.message ? err.message : String(err)
    if (panel) {
      const box = root.createElement('div')
      box.className = 'error-box'
      box.textContent = 'Verkehrssimulation konnte nicht gestartet werden: ' + message
      panel.append(box)
    }
    if (root.defaultView) root.defaultView.__RUHR_TRAFFIC__ = { ready: false, error: message }
  }

  try {
    loadMapSelection(initialSelection, { initial: true, count: initialCount })
    if (initialParams.get('parcelView') === '1' && state.parcelsVisible) state.onShowParcelOverview()
    // Direkt im Fahrmodus starten (z. B. aus dem Startmenue mit play=1).
    if (initialParams.get('play') === '1') enterPlayMode()
    loop()
    const api = {
      getCity: () => city,
      getSimulation: () => sim,
      getMapSelection: () => mapSelection,
      getMapInfo: () => ({ selection: mapSelection, name: mapSelection.name, variant: mapSelection.variant, mapSize: mapSelection.mapSize, seed: mapSelection.seed, widthMode: state.widthMode, signature: city?.signature || null, mapGeneration: mapSession.getGeneration(), mapSwitches: mapSession.getSwitchCount(), cityVersion: CITY_GENERATION_VERSION, cityReleaseId: CITY_GENERATION_ID, cityReleaseDate: CITY_GENERATION_RELEASED_AT, parcelPlan: city?.parcelPlan ? { version: city.parcelPlan.version, signature: city.parcelPlan.signature, parcels: city.parcelPlan.stats.parcels, blocksWithParcels: city.parcelPlan.stats.blocksWithParcels, facilities: city.parcelPlan.facilities.length } : null, buildingPlan: city?.buildingPlan ? { version: city.buildingPlan.version, signature: city.buildingPlan.signature, buildings: city.buildingPlan.stats.buildings, builtParcels: city.buildingPlan.stats.builtParcels, buildableParcels: city.buildingPlan.stats.buildableParcels, publicBuildings: city.buildingPlan.stats.publicBuildings, byType: { ...city.buildingPlan.stats.byType } } : null }),
      getWidthMode: () => state.widthMode,
      getMapSession: () => mapSession,
      loadMap: input => state.onLoadMap(input),
      returnToMenu: () => {
        const vw = root.defaultView
        if (vw && vw.location) vw.location.href = buildMenuReturnUrl(vw.location.href)
      },
      setVehicleCount: n => state.onSetCount(clamp(Math.floor(n), 1, VEHICLE_CAPACITY)),
      setLayer: (mode, layer) => state.onSetLayerMode(mode, layer),
      focusNextVehicle: () => state.onFocusNext(),
      setFollow: checked => state.onToggleFollow(!!checked),
      showOverview: () => state.onShowOverview(),
      isOverviewCamera: () => state.overviewCamera,
      setParcelsVisible: visible => state.onToggleParcels(!!visible),
      areParcelsVisible: () => !!state.parcelsVisible,
      toggleParcelOverview: () => state.onShowParcelOverview(),
      setParcelOverview: flag => {
        if (!!flag !== !!state.parcelOverview) state.onShowParcelOverview()
        return !!state.parcelOverview
      },
      isParcelOverview: () => !!state.parcelOverview,
      getParcelState: () => {
        const plan = city && city.parcelPlan ? city.parcelPlan : null
        const overlay = world && world.parcelOverlay ? world.parcelOverlay : null
        return {
          visible: !!state.parcelsVisible,
          overview: !!state.parcelOverview,
          buildingsHidden: !!(world && world.buildingsMesh && !world.buildingsMesh.visible),
          fillOpacity: overlay && overlay.fillMaterial ? overlay.fillMaterial.opacity : 0,
          thickEdgesVisible: !!(overlay && overlay.thickEdgeMesh && overlay.thickEdgeMesh.visible),
          envelopesVisible: !!(overlay && overlay.envelopeMesh && overlay.envelopeMesh.visible),
          rendered: overlay ? overlay.count : 0,
          version: plan ? plan.version : null,
          signature: plan ? plan.signature : null,
          count: plan ? plan.stats.parcels : 0,
          blocks: plan ? plan.stats.blocks : 0,
          blocksWithParcels: plan ? plan.stats.blocksWithParcels : 0,
          totalArea: plan ? plan.stats.totalArea : 0,
          envelopeArea: plan ? plan.stats.envelopeArea : 0,
          facilities: plan ? plan.facilities.length : 0,
          byKind: plan ? { ...plan.stats.parcelsByKind } : {},
          facilityCounts: plan ? { ...plan.stats.facilityCounts } : {},
          facilityNames: plan ? plan.facilities.map(f => f.name) : [],
        }
      },
      getBuildingState: () => {
        const bp = city && city.buildingPlan ? city.buildingPlan : null
        const mesh = world && world.buildingsMesh ? world.buildingsMesh : null
        return {
          version: bp ? bp.version : null,
          signature: bp ? bp.signature : null,
          rendered: bp ? bp.stats.buildings : 0,
          count: bp ? bp.stats.buildings : 0,
          builtParcels: bp ? bp.stats.builtParcels : 0,
          buildableParcels: bp ? bp.stats.buildableParcels : 0,
          unplacedBuildable: bp ? bp.stats.unplacedBuildable : 0,
          byType: bp ? { ...bp.stats.byType } : {},
          byShape: bp ? { ...bp.stats.byShape } : {},
          publicBuildings: bp ? { ...bp.stats.publicBuildings } : {},
          builtArea: bp ? bp.stats.builtArea : 0,
          gfa: bp ? bp.stats.gfa : 0,
          withParking: bp ? bp.stats.withParking : 0,
          withDriveway: bp ? bp.stats.withDriveway : 0,
          withCourtyard: bp ? bp.stats.withCourtyard : 0,
          parkingSpaces: bp ? bp.stats.parkingSpaces : 0,
          gabledRoofs: bp ? bp.stats.gabledRoofs : 0,
          nonRectangular: bp ? bp.stats.nonRectangular : 0,
          meshName: mesh ? mesh.name : null,
          visible: !!(mesh && mesh.visible),
          buildingsHidden: !!(mesh && !mesh.visible),
          triangles: mesh && mesh.geometry && mesh.geometry.index ? mesh.geometry.index.count / 3 : 0,
        }
      },
      toggleDriving: () => state.onTogglePlay(),
      startDriving: () => enterPlayMode(),
      stopDriving: () => exitPlayMode(),
      isDriving: () => !!state.playMode,
      resetPlayerCar: () => {
        const car = resetDriveCar()
        return car ? { ...car.state.spawn } : null
      },
      getPlayerState: () => driveCar ? {
        playing: !!state.playMode,
        x: driveCar.state.x,
        z: driveCar.state.z,
        heading: driveCar.state.heading,
        speed: driveCar.state.speed,
        speedKmh: Math.abs(driveCar.state.speed) * 3.6,
        steer: driveCar.state.steer,
        odometer: driveCar.state.odometer,
        collisions: driveCar.state.collisions,
        spawn: { ...driveCar.state.spawn },
        camera: { x: camera.position.x, y: camera.position.y, z: camera.position.z, fov: camera.fov },
      } : null,
      getLayerState: () => state.lastLayerInfo,
      getCameraState: () => {
        if (state.playMode && driveCar) {
          const ds = driveCar.state
          const dx = driveCar.camPos.x - ds.x
          const dy = driveCar.camPos.y
          const dz = driveCar.camPos.z - ds.z
          return {
            playMode: true, chase: true, overviewCamera: false, parcelOverview: false, layer: 0, transitioning: false, cutaway: false,
            target: { x: driveCar.camLook.x, y: driveCar.camLook.y, z: driveCar.camLook.z },
            distance: Math.hypot(dx, dy, dz),
            polar: Math.atan2(Math.hypot(dx, dz), Math.max(0.001, dy)),
            fov: camera.fov,
          }
        }
        return camView ? { ...camView, overviewCamera: state.overviewCamera, parcelOverview: !!state.parcelOverview, playMode: false } : camView
      },
      getLighting: () => state.lighting,
      getDebugSystem: () => debugSystem,
      setDebugEnabled: enabled => {
        if (debugSystem.enabled !== !!enabled) state.onToggleDebug(!!enabled)
        return debugSystem.enabled
      },
      toggleDebug: () => { state.onToggleDebug(!debugSystem.enabled); return debugSystem.enabled },
      setDebugLayer: (id, enabled) => {
        const value = state.onToggleDebugLayer(id, enabled === undefined ? !debugSystem.layers[id] : enabled)
        return debugSystem.layers[id]
      },
      setDebugLayerFilter: layer => { state.onSetDebugLayerFilter(layer); return debugSystem.layerFilter },
      setDebugFocus: (kind, id) => { state.onDebugSelect(kind, id); return debugSystem.focus },
      clearDebugFocus: () => { state.onDebugSelect(null, null); return null },
      refreshDiagnostics: () => { state.onDebugDiagnose(); return lastExpert },
      getDiagnostics: (force = false) => getExpert(force)?.diagnostics || null,
      getDeadlockAnalysis: (force = false) => getExpert(force)?.deadlocks || null,
      getDebugSnapshot: (options = null) => {
        if (!sim) return null
        if (options) return debugSystem.snapshot(sim, options)
        return lastDebugSnapshot || debugSystem.snapshot(sim, { reuseStatic: true })
      },
      getPerformance: () => ({
        viewer: viewerPerf.summary(),
        sim: sim ? {
          time: sim.time,
          vehicles: sim.agents.length,
          stepMsAvg: sim.getStats().performance.avgStepMs,
          stepMsMax: sim.getStats().performance.maxStepMs || 0,
          routing: sim.router?.getStats ? sim.router.getStats() : null,
          collisionChecks: sim.stats.collisionChecks,
          graph: sim.graph?.getStats ? sim.graph.getStats() : null,
        } : null,
        debugSnapshotMs: lastDebugSnapshotMs,
        overlayLines: debugOverlay ? { ...debugOverlay.lineCounts } : null,
        lodCounts: { ...debugLodCounts },
      }),
    }
    if (root.defaultView) root.defaultView.__RUHR_VIEWER__ = api
    return api
  } catch (err) {
    showError(err)
    return null
  }
}

if (typeof document !== 'undefined' && document.getElementById('view') && document.getElementById('panel')) {
  startTrafficViewer(document)
}
