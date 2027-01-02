// Einfache, eigenstaendige Three.js-Visualisierung der Phase-2-Testmap.
// Unabhaengig vom Legacy-Spiel (kein Zugriff auf src/game/* oder main.js).
import THREE from '../../vendor/three.module.js'
import { buildTestMap } from './test-map.js'
import { validateNetwork } from './network-validator.js'
import {
  ROAD_TYPE_INFO,
  INTERSECTION_LABELS,
  layerElevation,
  distance2,
} from './network-types.js'
import { createWidthModel, getLaneSurface, getRoadCrossSection, sampleLaneSurface } from './width-model.js'

const ROAD_COLORS = {
  main: '#63b3ff',
  side: '#a8bdd4',
  residential: '#8ee06c',
  industrial: '#ffb454',
  access: '#d4b98a',
  ramp: '#ff8069',
  parking: '#c48cff',
  underground: '#7c8fa3',
}

const MANEUVER_COLORS = {
  straight: '#facc15',
  left: '#ff9d2e',
  right: '#22d3ee',
  combined: '#e879f9',
  entry: '#34d399',
  exit: '#fb7185',
  ramp: '#ff8069',
  parking: '#c48cff',
}

const INTERSECTION_COLORS = {
  fourWay: '#ffcb32',
  tJunction: '#ff9f43',
  largeIntersection: '#a78bfa',
  turnIntersection: '#f472b6',
  roundabout: '#22d3ee',
  rampJunction: '#34d399',
}

const ARROW_GEO = (() => {
  const shape = new THREE.Shape()
  shape.moveTo(0, 1.1)
  shape.lineTo(-0.56, -0.56)
  shape.lineTo(0, -0.16)
  shape.lineTo(0.56, -0.56)
  shape.closePath()
  const geo = new THREE.ShapeGeometry(shape)
  geo.rotateX(Math.PI / 2)
  return geo
})()

// width darf eine Zahl (Legacy/konstant) oder eine Funktion je Stuetzpunkt
// (Strict-Profilbreite an der jeweiligen Bogenlaenge) sein.
function ribbonGeometry(points, width, y) {
  const positions = []
  const indices = []
  const n = points.length
  const widthAt = typeof width === 'function' ? width : () => width
  for (let i = 0; i < n; i++) {
    const prev = points[Math.max(0, i - 1)]
    const next = points[Math.min(n - 1, i + 1)]
    let tx = next.x - prev.x
    let tz = next.z - prev.z
    const len = Math.hypot(tx, tz)
    if (len > 1e-9) {
      tx /= len
      tz /= len
    } else {
      tx = 1
      tz = 0
    }
    const nx = -tz
    const nz = tx
    const w = widthAt(i)
    if (!Number.isFinite(w) || w <= 0) throw new Error('TestmapViewer: ungueltige Spurbreite am Stuetzpunkt ' + i)
    const hw = w / 2
    positions.push(points[i].x + nx * hw, y, points[i].z + nz * hw)
    positions.push(points[i].x - nx * hw, y, points[i].z - nz * hw)
  }
  for (let i = 0; i < n - 1; i++) {
    const a = i * 2
    const b = a + 1
    const c = a + 2
    const d = a + 3
    indices.push(a, c, b, b, c, d)
  }
  const geo = new THREE.BufferGeometry()
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3))
  geo.setIndex(indices)
  geo.computeVertexNormals()
  return geo
}

function sampleAlong(points, t) {
  if (!points || points.length === 0) return null
  if (points.length === 1) return { x: points[0].x, z: points[0].z, dx: 1, dz: 0 }
  let total = 0
  const segLen = []
  for (let i = 0; i < points.length - 1; i++) {
    const d = distance2(points[i], points[i + 1])
    segLen.push(d)
    total += d
  }
  let target = Math.max(0, Math.min(1, t)) * total
  for (let i = 0; i < segLen.length; i++) {
    const d = segLen[i]
    if (target <= d || i === segLen.length - 1) {
      const a = points[i]
      const b = points[i + 1]
      const f = d > 1e-9 ? Math.max(0, Math.min(1, target / d)) : 0
      let dx = b.x - a.x
      let dz = b.z - a.z
      const len = Math.hypot(dx, dz) || 1
      dx /= len
      dz /= len
      return { x: a.x + (b.x - a.x) * f, z: a.z + (b.z - a.z) * f, dx, dz }
    }
    target -= d
  }
  return null
}

function makeLabel(text, { color = '#e2e8f0', height = 3.2, background = 'rgba(7, 14, 26, 0.82)' } = {}) {
  const canvas = document.createElement('canvas')
  const ctx = canvas.getContext('2d')
  const fontPx = 40
  ctx.font = '600 ' + fontPx + 'px system-ui, "Segoe UI", sans-serif'
  const padding = 18
  const textWidth = Math.ceil(ctx.measureText(text).width)
  canvas.width = Math.max(4, textWidth + padding * 2)
  canvas.height = fontPx + padding * 2
  ctx.font = '600 ' + fontPx + 'px system-ui, "Segoe UI", sans-serif'
  ctx.fillStyle = background
  ctx.beginPath()
  ctx.roundRect(1, 1, canvas.width - 2, canvas.height - 2, 18)
  ctx.fill()
  ctx.fillStyle = color
  ctx.textBaseline = 'middle'
  ctx.textAlign = 'center'
  ctx.fillText(text, canvas.width / 2, canvas.height / 2 + 2)
  const texture = new THREE.CanvasTexture(canvas)
  texture.colorSpace = THREE.SRGBColorSpace
  texture.minFilter = THREE.LinearFilter
  const material = new THREE.SpriteMaterial({ map: texture, transparent: true, depthTest: false, depthWrite: false })
  const sprite = new THREE.Sprite(material)
  const worldHeight = height
  sprite.scale.set((canvas.width / canvas.height) * worldHeight, worldHeight, 1)
  sprite.renderOrder = 20
  return sprite
}

// G1-A2b: zentrale Sichtbreiten (Legacy-Altoptik markiert, Strict aus width-v1).
export function testmapViewerRoadWidth(road, widthModel = null) {
  if (!widthModel) return road.width
  const cross = getRoadCrossSection(widthModel, road.id)
  if (!cross) throw new Error('TestmapViewer: WidthModel liefert keinen Querschnitt fuer "' + road.id + '"')
  return cross.referenceWidthM
}

export function testmapViewerLaneWidth(lane, road, widthModel = null, s = null) {
  if (!widthModel) {
    return lane.isInternal
      ? 2.3
      : Math.max(1.0, Math.min(3.4, (road ? road.width : 7) / Math.max(1, road ? road.laneCount : 2) * 0.82))
  }
  const surface = getLaneSurface(widthModel, lane.id)
  if (!surface || !Number.isFinite(surface.maxWidthM)) {
    throw new Error('TestmapViewer: WidthModel liefert keine Spurbreite fuer "' + lane.id + '"')
  }
  // Strict ohne s (Bestandsaufrufer): Maximalbreite. Der Szenenaufbau uebergibt
  // je Stuetzpunkt die lokale Bogenlaenge s fuer Profilbreiten (Taper).
  if (s === null || s === undefined) return surface.maxWidthM
  const maxS = Number.isFinite(lane.length) && lane.length > 0 ? lane.length : 0
  const sample = sampleLaneSurface(widthModel, lane.id, Math.max(0, Math.min(maxS, s)))
  if (!sample || !Number.isFinite(sample.widthM)) {
    throw new Error('TestmapViewer: WidthModel liefert keine Profilbreite fuer "' + lane.id + '"')
  }
  return sample.widthM
}

function buildScene(root, map, options = {}) {
  const net = map.network
  const canvas = root.getElementById('view')
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true })
  renderer.setPixelRatio(Math.min(root.defaultView?.devicePixelRatio || 1, 2))
  renderer.setSize(canvas.clientWidth || 1280, canvas.clientHeight || 720, false)
  renderer.setClearColor(0x0a1220, 1)

  const scene = new THREE.Scene()
  scene.fog = new THREE.Fog(0x0a1220, 420, 900)
  const camera = new THREE.PerspectiveCamera(46, 1, 0.5, 1600)

  scene.add(new THREE.HemisphereLight(0xcfe4ff, 0x1a2436, 1.7))
  const sun = new THREE.DirectionalLight(0xffffff, 1.6)
  sun.position.set(120, 240, 90)
  scene.add(sun)

  const floor = new THREE.Mesh(
    new THREE.PlaneGeometry(760, 520),
    new THREE.MeshBasicMaterial({ color: 0x101a2c })
  )
  floor.rotation.x = -Math.PI / 2
  floor.position.y = -8.7
  scene.add(floor)
  const grid = new THREE.GridHelper(480, 48, 0x3b4f72, 0x22324d)
  grid.position.y = -8.6
  grid.material.transparent = true
  grid.material.opacity = 0.55
  scene.add(grid)

  const layerGroups = new Map()
  const ensureLayerGroup = layer => {
    if (!layerGroups.has(layer)) {
      const g = new THREE.Group()
      g.name = 'layer-' + layer
      scene.add(g)
      layerGroups.set(layer, g)
    }
    return layerGroups.get(layer)
  }
  const addToLayer = (obj, layer) => {
    ensureLayerGroup(layer).add(obj)
    return obj
  }

  const widthMode = options.widthMode ?? (net.widthMode === 'strict' ? 'strict' : 'legacy')
  const widthModel = widthMode === 'strict'
    ? (typeof net.getWidthModel === 'function' ? net.getWidthModel() : createWidthModel(net, { mode: 'strict' }))
    : null
  // Strassenflaechen
  for (const road of net.getAllRoads()) {
    if (!road.start || !road.end) continue
    const y = layerElevation(road.layer) - 0.06
    const roadWidth = testmapViewerRoadWidth(road, widthModel)
    const geo = ribbonGeometry([road.start, road.end], roadWidth, y)
    const mat = new THREE.MeshBasicMaterial({ color: 0x27354b, side: THREE.DoubleSide })
    addToLayer(new THREE.Mesh(geo, mat), road.layer)
    // Einbahnstrassen erhalten eine gelbe Markierung unter der Fahrbahn
    if (road.oneWay) {
      const edgeGeo = ribbonGeometry([road.start, road.end], roadWidth + 1.3, y - 0.05)
      const edgeMat = new THREE.MeshBasicMaterial({ color: 0xffd84a, transparent: true, opacity: 0.65, side: THREE.DoubleSide })
      addToLayer(new THREE.Mesh(edgeGeo, edgeMat), road.layer)
    }
  }

  // Spuren inkl. Pfeilspitzen
  for (const lane of net.getAllLanes()) {
    if (!lane.polyline || lane.polyline.length < 2) continue
    const elev = layerElevation(lane.layer)
    const road = lane.roadId ? net.getRoad(lane.roadId) : null
    const laneW = testmapViewerLaneWidth(lane, road, widthModel)
    let laneWidthArg = laneW
    if (widthModel) {
      const cum = [0]
      for (let i = 1; i < lane.polyline.length; i++) {
        cum.push(cum[i - 1] + distance2(lane.polyline[i], lane.polyline[i - 1]))
      }
      const polyLen = cum[cum.length - 1] || 0
      const sScale = Number.isFinite(lane.length) && lane.length > 0 && polyLen > 0 ? lane.length / polyLen : 1
      laneWidthArg = i => testmapViewerLaneWidth(lane, road, widthModel, cum[i] * sScale)
    }
    const baseColor = lane.isInternal ? (MANEUVER_COLORS[lane.type] || '#fde68a') : (ROAD_COLORS[road?.type] || '#9fb3c8')
    const y = elev + 0.05
    const mat = new THREE.MeshBasicMaterial({ color: baseColor, side: THREE.DoubleSide })
    addToLayer(new THREE.Mesh(ribbonGeometry(lane.polyline, laneWidthArg, y), mat), lane.layer)
    // Einbahn-Hinterlegung fuer alle Spuren der Einbahnstrasse
    if (road && road.oneWay) {
      const glowMat = new THREE.MeshBasicMaterial({ color: 0xffe27a, transparent: true, opacity: 0.22, side: THREE.DoubleSide })
      const glowWidth = widthModel ? (i => laneWidthArg(i) + 1.6) : laneW + 1.6
      addToLayer(new THREE.Mesh(ribbonGeometry(lane.polyline, glowWidth, y - 0.025), glowMat), lane.layer)
    }
    // Pfeilspitzen je Fahrtrichtung
    const arrowMat = new THREE.MeshBasicMaterial({
      color: road && road.oneWay ? 0xfff7cc : 0xffffff,
      transparent: true,
      opacity: 0.92,
      side: THREE.DoubleSide,
      depthWrite: false,
    })
    const positions = lane.length > 45 ? [0.22, 0.5, 0.78] : [0.5]
    for (const t of positions) {
      const s = sampleAlong(lane.polyline, t)
      if (!s) continue
      const arrow = new THREE.Mesh(ARROW_GEO, arrowMat)
      arrow.position.set(s.x, elev + 0.22, s.z)
      arrow.rotation.y = Math.atan2(s.dx, s.dz)
      const sc = road && road.oneWay ? 2.0 : 1.55
      arrow.scale.set(sc, 1, sc)
      arrow.renderOrder = 3
      addToLayer(arrow, lane.layer)
    }
  }

  // Ebenen-Beschriftung und sichtbare Ebenen-Gruppen
  map.layers.forEach((layerInfo, index) => {
    const tag = makeLabel('Ebene ' + (layerInfo.layer > 0 ? '+' : '') + layerInfo.layer + ' · ' + layerInfo.elevation + ' m', {
      color: '#93c5fd',
      height: 4.0,
      background: 'rgba(8, 22, 44, 0.85)',
    })
    tag.position.set(-182 + index * 78, layerInfo.elevation + 3.4, -104)
    addToLayer(tag, layerInfo.layer)
  })

  // Knoten und Kreuzungen
  const nodeGeo = new THREE.CylinderGeometry(0.55, 0.55, 0.6, 12)
  const nodeMat = new THREE.MeshBasicMaterial({ color: 0xdbeafe })
  const ixById = new Map(net.getAllIntersections().map(ix => [ix.id, ix]))
  for (const node of net.getAllNodes()) {
    const elev = layerElevation(node.layer)
    if (!ixById.has(node.id)) {
      const marker = new THREE.Mesh(nodeGeo, nodeMat)
      marker.position.set(node.x, elev + 0.08, node.z)
      addToLayer(marker, node.layer)
      const label = makeLabel(node.id, { color: '#94a3b8', height: 2.1, background: 'rgba(7, 14, 26, 0.6)' })
      label.position.set(node.x, elev + 1.7, node.z)
      addToLayer(label, node.layer)
    }
  }

  for (const ix of net.getAllIntersections()) {
    const elev = layerElevation(ix.layer)
    const color = INTERSECTION_COLORS[ix.type] || '#e2e8f0'
    const disc = new THREE.Mesh(
      new THREE.CylinderGeometry(ix.radius, ix.radius, 0.06, 40),
      new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.2, depthWrite: false })
    )
    disc.position.set(ix.x, elev - 0.015, ix.z)
    addToLayer(disc, ix.layer)
    const ring = new THREE.Mesh(
      new THREE.RingGeometry(Math.max(0.1, ix.radius - 0.45), ix.radius, 48),
      new THREE.MeshBasicMaterial({ color, side: THREE.DoubleSide, transparent: true, opacity: 0.9 })
    )
    ring.rotation.x = -Math.PI / 2
    ring.position.set(ix.x, elev + 0.0, ix.z)
    addToLayer(ring, ix.layer)
    const label = makeLabel(ix.id + ' · ' + (INTERSECTION_LABELS[ix.type] || ix.type), { color, height: 3.1 })
    label.position.set(ix.x, elev + 4.2, ix.z)
    addToLayer(label, ix.layer)
  }

  // Strassennamen (und Einbahn-Hinweis)
  for (const road of net.getAllRoads()) {
    if (!road.start || !road.end) continue
    const elev = layerElevation(road.layer)
    const mid = { x: (road.start.x + road.end.x) / 2, z: (road.start.z + road.end.z) / 2 }
    if (road.oneWay) {
      const label = makeLabel(road.name + ' · EINBAHN', { color: '#1a1400', height: 2.8, background: 'rgba(255, 216, 74, 0.94)' })
      label.position.set(mid.x, elev + 3.0, mid.z)
      addToLayer(label, road.layer)
    } else {
      const label = makeLabel(road.name, { color: '#cbd5e1', height: 2.2, background: 'rgba(7, 14, 26, 0.72)' })
      label.position.set(mid.x, elev + 2.6, mid.z)
      addToLayer(label, road.layer)
    }
  }

  // Ebenenverbindungen (z. B. Rampe -> obere Strasse) als leuchtende Kurve
  const connGroup = new THREE.Group()
  connGroup.name = 'layer-transitions'
  scene.add(connGroup)
  for (const conn of net.getAllConnections()) {
    if (conn.kind !== 'layerTransition') continue
    const from = net.getLane(conn.fromLaneId)
    const to = net.getLane(conn.toLaneId)
    if (!from || !to) continue
    const y0 = layerElevation(from.layer) + 0.25
    const y1 = layerElevation(to.layer) + 0.25
    const p0 = new THREE.Vector3(from.end.x, y0, from.end.z)
    const p2 = new THREE.Vector3(to.start.x, y1, to.start.z)
    const p1 = new THREE.Vector3((p0.x + p2.x) / 2, Math.max(y0, y1) + 3.2, (p0.z + p2.z) / 2)
    const curve = new THREE.QuadraticBezierCurve3(p0, p1, p2)
    const tube = new THREE.Mesh(
      new THREE.TubeGeometry(curve, 32, 0.24, 8, false),
      new THREE.MeshBasicMaterial({ color: 0x22d3ee })
    )
    connGroup.add(tube)
    const endTangent = curve.getTangent(0.97).normalize()
    const tip = new THREE.Mesh(
      new THREE.ConeGeometry(0.7, 2.2, 12),
      new THREE.MeshBasicMaterial({ color: 0x67e8f9 })
    )
    tip.position.copy(curve.getPoint(0.97))
    tip.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), endTangent)
    connGroup.add(tip)
    const label = makeLabel('Ebenenwechsel ' + from.layer + ' → ' + to.layer + ' (' + from.id + ' → ' + to.id + ')', {
      color: '#a5f3fc',
      height: 2.5,
      background: 'rgba(6, 30, 44, 0.9)',
    })
    label.position.copy(curve.getPoint(0.5)).add(new THREE.Vector3(0, 2.0, 0))
    connGroup.add(label)
  }

  // Kamera-Orbit (ohne externe Bibliothek)
  const DEFAULT_VIEW = { azimuth: 0.26, polar: 0.82, distance: 440, targetX: -16, targetZ: -2 }
  const view = {
    target: new THREE.Vector3(DEFAULT_VIEW.targetX, 0, DEFAULT_VIEW.targetZ),
    azimuth: DEFAULT_VIEW.azimuth,
    polar: DEFAULT_VIEW.polar,
    distance: DEFAULT_VIEW.distance,
  }
  const applyCamera = () => {
    const sinP = Math.sin(view.polar)
    camera.position.set(
      view.target.x + view.distance * sinP * Math.sin(view.azimuth),
      view.target.y + view.distance * Math.cos(view.polar),
      view.target.z + view.distance * sinP * Math.cos(view.azimuth)
    )
    camera.lookAt(view.target)
  }
  const resetView = () => {
    view.target.set(DEFAULT_VIEW.targetX, 0, DEFAULT_VIEW.targetZ)
    view.azimuth = DEFAULT_VIEW.azimuth
    view.polar = DEFAULT_VIEW.polar
    view.distance = DEFAULT_VIEW.distance
    applyCamera()
  }

  let drag = null
  canvas.addEventListener('pointerdown', ev => {
    drag = { id: ev.pointerId, x: ev.clientX, y: ev.clientY }
    canvas.setPointerCapture?.(ev.pointerId)
  })
  canvas.addEventListener('pointermove', ev => {
    if (!drag || drag.id !== ev.pointerId) return
    const dx = ev.clientX - drag.x
    const dy = ev.clientY - drag.y
    drag.x = ev.clientX
    drag.y = ev.clientY
    view.azimuth -= dx * 0.006
    view.polar = Math.max(0.14, Math.min(1.45, view.polar - dy * 0.005))
    applyCamera()
  })
  const endDrag = ev => {
    if (drag && drag.id === ev.pointerId) drag = null
  }
  canvas.addEventListener('pointerup', endDrag)
  canvas.addEventListener('pointercancel', endDrag)
  canvas.addEventListener('wheel', ev => {
    ev.preventDefault()
    view.distance = Math.max(70, Math.min(680, view.distance * Math.exp(ev.deltaY * 0.001)))
    applyCamera()
  }, { passive: false })
  canvas.addEventListener('dblclick', resetView)

  const resize = () => {
    const w = canvas.clientWidth || root.defaultView?.innerWidth || 1280
    const h = canvas.clientHeight || root.defaultView?.innerHeight || 720
    renderer.setSize(w, h, false)
    camera.aspect = w / Math.max(1, h)
    camera.updateProjectionMatrix()
  }
  root.defaultView?.addEventListener?.('resize', resize)
  resize()
  applyCamera()

  return { renderer, scene, camera, layerGroups, connGroup, resetView }
}

function buildPanel(root, map, validation, sceneApi) {
  const panel = root.getElementById('panel')
  if (!panel) return
  const net = map.network
  const stats = net.getStats()
  const el = (tag, cls, text) => {
    const node = root.createElement(tag)
    if (cls) node.className = cls
    if (text !== undefined) node.textContent = text
    return node
  }
  const dot = (color, text) => {
    const row = el('div', 'legend-row')
    const sw = el('span', 'swatch')
    sw.style.background = color
    row.append(sw, el('span', '', text))
    return row
  }

  panel.append(el('h1', '', 'Ruhr City · Testmap Phase 2'))
  panel.append(el('p', 'sub', map.name + ' · reines Datennetz, unabhaengig vom Legacy-Raster'))

  const statsBox = el('div', 'stats')
  const stat = (label, value) => {
    const cell = el('div', 'stat')
    cell.append(el('b', '', String(value)), el('span', '', label))
    return cell
  }
  statsBox.append(
    stat('Knoten', stats.nodes),
    stat('Strassen', stats.roads),
    stat('Spuren', stats.lanes),
    stat('davon intern', stats.internalLanes),
    stat('Verbindungen', stats.connections),
    stat('Kreuzungen', stats.intersections),
  )
  panel.append(statsBox)

  const vBox = el('div', 'validation ' + (validation.valid ? 'ok' : 'bad'))
  vBox.append(el('h2', '', validation.valid ? 'Validierung: gueltig' : 'Validierung: ' + validation.errors.length + ' Fehler'))
  vBox.append(el('p', '', validation.valid
    ? '0 Fehler · ' + validation.warnings.length + ' Warnungen · alle Spuren, Einbahnregeln, Manoever und Ebenenverbindungen konsistent.'
    : 'Fehler werden unten aufgefuehrt.'))
  const errList = el('ul', 'errors')
  for (const err of validation.errors.slice(0, 12)) {
    errList.append(el('li', '', '[' + err.code + '] ' + err.message))
  }
  if (errList.childNodes.length) vBox.append(errList)
  panel.append(vBox)

  // Ebenen ein-/ausblenden
  const layerBox = el('div', 'layers')
  layerBox.append(el('h2', '', 'Ebenen'))
  for (const layerInfo of map.layers) {
    const btn = el('button', 'layer-btn active', 'Ebene ' + (layerInfo.layer > 0 ? '+' : '') + layerInfo.layer + ' (' + layerInfo.elevation + ' m)')
    btn.type = 'button'
    btn.addEventListener('click', () => {
      const group = sceneApi.layerGroups.get(layerInfo.layer)
      if (!group) return
      group.visible = !group.visible
      btn.classList.toggle('active', group.visible)
    })
    layerBox.append(btn)
  }
  panel.append(layerBox)

  // Legende
  const legend = el('div', 'legend')
  legend.append(el('h2', '', 'Strassentypen'))
  for (const [type, info] of Object.entries(ROAD_TYPE_INFO)) {
    if (!map.features.roadTypes.includes(type)) continue
    legend.append(dot(ROAD_COLORS[type], info.label + ' (' + type + ')'))
  }
  legend.append(el('h2', '', 'Spuren / Manoever'))
  const laneLegend = [
    [MANEUVER_COLORS.straight, 'Geradeaus'],
    [MANEUVER_COLORS.left, 'Linksabbiegen'],
    [MANEUVER_COLORS.right, 'Rechtsabbiegen'],
    [MANEUVER_COLORS.combined, 'Kombiniert'],
  ]
  const presentInternal = new Set(net.getAllLanes().filter(l => l.isInternal).map(l => l.type))
  for (const [color, label] of laneLegend) legend.append(dot(color, label))
  for (const t of ['entry', 'exit', 'ramp', 'parking']) {
    if (presentInternal.has(t)) legend.append(dot(MANEUVER_COLORS[t], t))
  }
  legend.append(el('h2', '', 'Darstellung'))
  legend.append(dot('#ffd84a', 'Einbahnstrasse (gelb markiert, grosse Pfeile)'))
  legend.append(dot('#ffffff', 'Pfeilspitze = erlaubte Fahrtrichtung der Spur'))
  legend.append(dot('#22d3ee', 'Ebenenverbindung (layerTransition)'))
  panel.append(legend)

  const summary = el('div', 'summary')
  summary.append(el('h2', '', 'Enthaltene Merkmale'))
  const list = el('ul', '')
  const laneCounts = [...new Set(net.getAllRoads().map(r => r.laneCount))].sort((a, b) => a - b)
  list.append(el('li', '', 'Spuranzahlen: ' + laneCounts.join(', ')))
  list.append(el('li', '', 'Kreuzungen: ' + map.intersections.map(ix => ix.id + ' (' + (INTERSECTION_LABELS[ix.type] || ix.type) + ')').join(', ')))
  list.append(el('li', '', 'Einbahn: ' + net.getAllRoads().filter(r => r.oneWay).map(r => r.name).join(', ')))
  list.append(el('li', '', 'Ebenenverbindung: ' + map.layerConnection.fromLaneId + ' (Ebene ' + map.layerConnection.fromLayer + ') → ' + map.layerConnection.toLaneId + ' (Ebene ' + map.layerConnection.toLayer + ')'))
  summary.append(list)
  panel.append(summary)

  const controls = el('div', 'controls')
  controls.append(el('h2', '', 'Steuerung'))
  controls.append(el('p', '', 'Ziehen = drehen · Mausrad = zoomen · Doppelklick = zuruecksetzen'))
  const reset = el('button', 'layer-btn', 'Ansicht zuruecksetzen')
  reset.type = 'button'
  reset.addEventListener('click', () => sceneApi.resetView())
  controls.append(reset)
  controls.append(el('p', 'note', 'Legacy-Spiel unveraendert: RuhrCity.html. Diese Seite nutzt nur die neuen Module aus src/map/. Raster nur als visuelle Orientierung (10-m-Hilfslinien), keine Netzabhaengigkeit.'))
  panel.append(controls)
}

function showError(root, message) {
  const panel = root.getElementById('panel')
  if (!panel) return
  const box = root.createElement('div')
  box.className = 'validation bad'
  box.textContent = 'Darstellung nicht moeglich: ' + message
  panel.append(box)
}

export function startTestmapViewer(root, options = {}) {
  let map
  try {
    const rawParams = new URLSearchParams(root.defaultView?.location?.search || '')
    const widthMode = options.widthMode ?? (rawParams.get('widthMode') === 'strict' ? 'strict' : 'legacy')
    map = buildTestMap({ widthMode })
    const validation = validateNetwork(map.network)
    const api = buildScene(root, map, { widthMode })
    buildPanel(root, map, validation, api)
    let frames = 0
    const loop = () => {
      api.renderer.render(api.scene, api.camera)
      if (frames++ === 1) {
        root.defaultView.__RUHR_TESTMAP__ = {
          ready: true,
          valid: validation.valid,
          errors: validation.errors.length,
          stats: map.network.getStats(),
          features: map.features,
          layerTransition: map.layerConnection.id,
          layers: map.layers.map(l => l.layer),
        }
      }
      root.defaultView.requestAnimationFrame(loop)
    }
    loop()
    return { map, validation, api }
  } catch (err) {
    showError(root, err && err.message ? err.message : String(err))
    if (root.defaultView) {
      root.defaultView.__RUHR_TESTMAP__ = { ready: false, error: err && err.message ? err.message : String(err) }
    }
    return null
  }
}

if (typeof document !== 'undefined' && document.getElementById('view') && document.getElementById('panel')) {
  startTestmapViewer(document)
}
