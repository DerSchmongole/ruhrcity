// Debug-Overlay-Renderer fuer den Traffic-Viewer (Phase 7).
// Nutzt Three.js (daher unter src/tools statt in den reinen Kernmodulen) und
// stellt die Snapshots des Debug-Systems als Linien, Punkte und Labels dar.
// LOD: Labels und Detailgeometrie nur im nahen Umfeld des Kameraziels.
import THREE from '../../vendor/three.module.js'
import { layerElevation } from '../map/network-types.js'

const ROAD_COLORS = {
  main: '#f97316', side: '#38bdf8', residential: '#a78bfa', industrial: '#94a3b8',
  access: '#facc15', ramp: '#f472b6', parking: '#c084fc', underground: '#8b5cf6',
}
const LANE_COLORS = {
  forward: '#22d3ee', reverse: '#fb923c', internal: '#c084fc', ramp: '#f472b6',
  parking: '#a3e635', underground: '#8b5cf6', access: '#facc15',
}
const MANEUVER_COLORS = {
  straight: '#facc15', left: '#60a5fa', right: '#34d399', uTurn: '#f472b6', slightLeft: '#38bdf8', slightRight: '#2dd4bf',
}
const SIGNAL_COLORS = { green: '#22c55e', yellow: '#facc15', clearance: '#fb923c', red: '#ef4444', unknown: '#94a3b8' }
const SPOT_COLORS = { free: '#64748b', reserved: '#facc15', occupied: '#ef4444' }

function colorOf(hex) { return new THREE.Color(hex) }

function dist2D(a, b) {
  const dx = (a.x ?? 0) - (b.x ?? 0)
  const dz = (a.z ?? 0) - (b.z ?? 0)
  return Math.sqrt(dx * dx + dz * dz)
}

function lanePoints(lane) {
  if (Array.isArray(lane?.polyline) && lane.polyline.length >= 2) {
    return lane.polyline.map(p => ({ x: p.x, y: p.y ?? lane.startY ?? 0, z: p.z }))
  }
  if (lane?.start && lane?.end) {
    return [
      { x: lane.start.x, y: lane.startY ?? lane.start.y ?? 0, z: lane.start.z },
      { x: lane.end.x, y: lane.endY ?? lane.end.y ?? 0, z: lane.end.z },
    ]
  }
  return []
}

export class DebugOverlayRenderer {
  constructor(scene, options = {}) {
    this.scene = scene
    this.group = new THREE.Group()
    this.group.name = 'debug-overlays'
    this.group.visible = false
    this.groups = {}
    for (const id of ['roads', 'lanes', 'intersections', 'traffic', 'signals', 'parking']) {
      const g = new THREE.Group()
      g.name = 'debug-' + id
      g.visible = false
      this.groups[id] = g
      this.group.add(g)
    }
    this.staticCache = {}
    this.labelCache = new Map()
    this.labelGroup = new THREE.Group()
    this.labelGroup.name = 'debug-labels'
    this.group.add(this.labelGroup)
    this.lineCounts = { roads: 0, lanes: 0, intersections: 0, traffic: 0, signals: 0, parking: 0 }
    this.labelCount = 0
    this.visibleLayers = { roads: true, lanes: true, intersections: true, traffic: true, signals: true, parking: true }
    this.labelRadius = options.labelRadius ?? 160
    this.maxLabels = options.maxLabels ?? 70
    this.routeRadius = options.routeRadius ?? 220
    this.doc = options.document || (typeof document !== 'undefined' ? document : null)
    if (scene) scene.add(this.group)
  }

  dispose() {
    for (const key of Object.keys(this.groups)) this._clearGroup(this.groups[key], true)
    this._clearGroup(this.labelGroup, false)
    for (const item of this.labelCache.values()) {
      item.material.map?.dispose?.()
      item.material.dispose?.()
    }
    this.labelCache.clear()
    this.staticCache = {}
    if (this.scene) this.scene.remove(this.group)
  }

  _clearGroup(group, disposeLines = true) {
    for (let i = group.children.length - 1; i >= 0; i--) {
      const child = group.children[i]
      group.remove(child)
      if (disposeLines && !child.userData?.cached) {
        child.geometry?.dispose?.()
        if (child.material) {
          if (Array.isArray(child.material)) child.material.forEach(m => m.dispose?.())
          else child.material.dispose?.()
        }
      }
    }
  }

  _labelSprite(text, colorHex = '#e2e8f0', scale = 1) {
    if (!this.doc || !text) return null
    const key = String(text) + '|' + colorHex
    let sprite = this.labelCache.get(key)
    if (!sprite) {
      const canvas = this.doc.createElement('canvas')
      const ctx = canvas.getContext('2d')
      const fontSize = 30
      canvas.width = 512
      canvas.height = 64
      ctx.font = '600 ' + fontSize + 'px system-ui, sans-serif'
      const w = Math.min(500, Math.ceil(ctx.measureText(String(text)).width) + 24)
      canvas.width = Math.max(64, w)
      canvas.height = 48
      const c2 = canvas.getContext('2d')
      c2.font = '600 26px system-ui, sans-serif'
      c2.textBaseline = 'middle'
      c2.fillStyle = 'rgba(6, 12, 24, 0.78)'
      c2.fillRect(0, 0, canvas.width, canvas.height)
      c2.strokeStyle = colorHex
      c2.lineWidth = 2
      c2.strokeRect(1, 1, canvas.width - 2, canvas.height - 2)
      c2.fillStyle = colorHex
      c2.fillText(String(text), 10, canvas.height / 2 + 1)
      const tex = new THREE.CanvasTexture(canvas)
      tex.minFilter = THREE.LinearFilter
      tex.magFilter = THREE.LinearFilter
      tex.generateMipmaps = false
      const mat = new THREE.SpriteMaterial({ map: tex, depthTest: false, depthWrite: false, transparent: true })
      sprite = new THREE.Sprite(mat)
      sprite.userData.cached = true
      sprite.userData.aspect = canvas.width / canvas.height
      if (this.labelCache.size > 900) {
        // Einfache Begrenzung: aeltesten Eintrag entfernen.
        const firstKey = this.labelCache.keys().next().value
        const old = this.labelCache.get(firstKey)
        old?.material?.map?.dispose?.()
        old?.material?.dispose?.()
        this.labelCache.delete(firstKey)
      }
      this.labelCache.set(key, sprite)
    }
    sprite.scale.set(4.2 * scale * (sprite.userData.aspect || 4), 1.2 * scale, 1)
    sprite.renderOrder = 30
    return sprite
  }

  _addLabel(text, x, y, z, colorHex, scale, targetPos, force = false) {
    if (!this.doc || this.labelCount >= this.maxLabels) return
    if (!force && targetPos && dist2D({ x, z }, targetPos) > this.labelRadius) return
    const sprite = this._labelSprite(text, colorHex, scale || 1)
    if (!sprite) return
    // Sprite kann nur in einer Gruppe haengen: Klon fuer Position, Material geteilt.
    const inst = new THREE.Sprite(sprite.material)
    inst.userData.cached = true
    inst.userData.aspect = sprite.userData.aspect
    inst.position.set(x, y + 2.6, z)
    inst.scale.copy(sprite.scale)
    inst.renderOrder = 30
    this.labelGroup.add(inst)
    this.labelCount++
  }

  _lineSegments(points, colors, materialOptions = {}) {
    if (!points.length) return null
    const positions = new Float32Array(points.length * 3)
    const colorArr = new Float32Array(points.length * 3)
    for (let i = 0; i < points.length; i++) {
      positions[i * 3] = points[i].x
      positions[i * 3 + 1] = points[i].y
      positions[i * 3 + 2] = points[i].z
      const c = colors[i]
      colorArr[i * 3] = c.r
      colorArr[i * 3 + 1] = c.g
      colorArr[i * 3 + 2] = c.b
    }
    const geo = new THREE.BufferGeometry()
    geo.setAttribute('position', new THREE.BufferAttribute(positions, 3))
    geo.setAttribute('color', new THREE.BufferAttribute(colorArr, 3))
    const mat = new THREE.LineBasicMaterial({ vertexColors: true, transparent: true, opacity: materialOptions.opacity ?? 0.95, depthTest: materialOptions.depthTest ?? true, depthWrite: false })
    const lines = new THREE.LineSegments(geo, mat)
    lines.frustumCulled = false
    lines.renderOrder = materialOptions.renderOrder ?? 10
    return lines
  }

  _points(points, colors, size = 8, opacity = 0.95) {
    if (!points.length) return null
    const pos = new Float32Array(points.length * 3)
    const col = new Float32Array(points.length * 3)
    for (let i = 0; i < points.length; i++) {
      pos[i * 3] = points[i].x
      pos[i * 3 + 1] = points[i].y
      pos[i * 3 + 2] = points[i].z
      const c = colors[i]
      col[i * 3] = c.r
      col[i * 3 + 1] = c.g
      col[i * 3 + 2] = c.b
    }
    const geo = new THREE.BufferGeometry()
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3))
    geo.setAttribute('color', new THREE.BufferAttribute(col, 3))
    const mat = new THREE.PointsMaterial({ size, vertexColors: true, sizeAttenuation: true, transparent: true, opacity, depthTest: false, depthWrite: false })
    const pts = new THREE.Points(geo, mat)
    pts.frustumCulled = false
    pts.renderOrder = 20
    return pts
  }

  _ring(cx, cy, cz, radius, colorHex, segments = 20, opacity = 0.9) {
    const pts = []
    const cols = []
    const c = colorOf(colorHex)
    for (let i = 0; i < segments; i++) {
      const a0 = (i / segments) * Math.PI * 2
      const a1 = ((i + 1) / segments) * Math.PI * 2
      pts.push({ x: cx + Math.cos(a0) * radius, y: cy, z: cz + Math.sin(a0) * radius })
      pts.push({ x: cx + Math.cos(a1) * radius, y: cy, z: cz + Math.sin(a1) * radius })
      cols.push(c, c)
    }
    return this._lineSegments(pts, cols, { opacity })
  }

  _chevron(ax, az, bx, bz, y, size, color) {
    const dx = bx - ax
    const dz = bz - az
    const len = Math.hypot(dx, dz) || 1
    const ux = dx / len
    const uz = dz / len
    const px = -uz
    const pz = ux
    const tip = { x: ax + ux * size, y, z: az + uz * size }
    const left = { x: ax - ux * size * 0.4 + px * size * 0.55, y, z: az - uz * size * 0.4 + pz * size * 0.55 }
    const right = { x: ax - ux * size * 0.4 - px * size * 0.55, y, z: az - uz * size * 0.4 - pz * size * 0.55 }
    return { points: [left, tip, right, tip], colors: [color, color, color, color] }
  }

  _ensureStatic(key, snapshotRef, layerGroup, build) {
    const cached = this.staticCache[key]
    if (cached && cached.ref === snapshotRef) {
      if (cached.group.parent !== layerGroup) {
        layerGroup.add(cached.group)
      }
      return
    }
    if (cached) {
      layerGroup.remove(cached.group)
      this._clearGroup(cached.group, true)
    }
    const group = new THREE.Group()
    build(group)
    layerGroup.add(group)
    this.staticCache[key] = { ref: snapshotRef, group }
  }

  setVisibleLayers(layers) {
    for (const id of Object.keys(this.groups)) {
      const vis = layers ? !!layers[id] : true
      this.visibleLayers[id] = vis
      this.groups[id].visible = vis
    }
  }

  _buildRoads(group, roads) {
    const pts = []
    const cols = []
    for (const r of roads) {
      const c = colorOf(ROAD_COLORS[r.type] || '#94a3b8')
      const y = layerElevation(r.layer ?? 0) + 0.45
      pts.push({ x: r.start.x, y, z: r.start.z }, { x: r.end.x, y, z: r.end.z })
      cols.push(c, c)
      // Spuranzahl als parallele Hilfslinien (Breite ~ laneCount).
      const dx = r.end.x - r.start.x
      const dz = r.end.z - r.start.z
      const len = Math.hypot(dx, dz) || 1
      const nx = -dz / len
      const nz = dx / len
      const half = Math.max(1, (r.laneCount || 1) * 1.7)
      const dim = c.clone().multiplyScalar(0.55)
      for (const sign of [-1, 1]) {
        pts.push({ x: r.start.x + nx * half * sign, y: y - 0.05, z: r.start.z + nz * half * sign },
          { x: r.end.x + nx * half * sign, y: y - 0.05, z: r.end.z + nz * half * sign })
        cols.push(dim, dim)
      }
      // Fahrtrichtungspfeile an 35% und 72% der Strasse.
      for (const t of [0.35, 0.72]) {
        const px = r.start.x + dx * t
        const pz = r.start.z + dz * t
        const chev = this._chevron(px - dx * 0.02, pz - dz * 0.02, px + dx * 0.02, pz + dz * 0.02, y + 0.05, Math.min(4.5, Math.max(2, len * 0.03)), colorOf('#ffffff'))
        pts.push(...chev.points)
        cols.push(...chev.colors)
        if (!r.oneWay) {
          const chevR = this._chevron(px + dx * 0.02, pz + dz * 0.02, px - dx * 0.02, pz - dz * 0.02, y + 0.05, Math.min(4.5, Math.max(2, len * 0.03)), colorOf('#fbbf24'))
          pts.push(...chevR.points)
          cols.push(...chevR.colors)
        }
      }
    }
    const lines = this._lineSegments(pts, cols, { opacity: 0.92 })
    if (lines) group.add(lines)
    this.lineCounts.roads = pts.length
  }

  _buildLanes(group, lanes) {
    const pts = []
    const cols = []
    for (const l of lanes) {
      const poly = lanePoints(l)
      if (poly.length < 2) continue
      let hex = LANE_COLORS[l.type] || null
      if (l.isInternal) hex = LANE_COLORS.internal
      if (!hex) hex = l.travel === 'reverse' ? LANE_COLORS.reverse : LANE_COLORS.forward
      const c = colorOf(hex)
      const y = layerElevation(l.layer ?? 0) + (l.isInternal ? 0.55 : 0.35)
      for (let i = 0; i < poly.length - 1; i++) {
        pts.push({ x: poly[i].x, y, z: poly[i].z }, { x: poly[i + 1].x, y, z: poly[i + 1].z })
        cols.push(c, c)
      }
      // Richtungspfeil in der Spurenmitte.
      const mid = poly[Math.floor(poly.length / 2)]
      const prev = poly[Math.max(0, Math.floor(poly.length / 2) - 1)]
      const dx = mid.x - prev.x
      const dz = mid.z - prev.z
      const len = Math.hypot(dx, dz) || 1
      const size = Math.min(2.4, Math.max(1.1, (l.length || 6) * 0.05))
      const arrowCol = colorOf('#ffffff')
      if (len > 0.2) {
        const tip = { x: mid.x + (dx / len) * size, y: y + 0.05, z: mid.z + (dz / len) * size }
        const px = -dz / len
        const pz = dx / len
        const baseL = { x: mid.x - (dx / len) * size * 0.2 + px * size * 0.5, y: y + 0.05, z: mid.z - (dz / len) * size * 0.2 + pz * size * 0.5 }
        const baseR = { x: mid.x - (dx / len) * size * 0.2 - px * size * 0.5, y: y + 0.05, z: mid.z - (dz / len) * size * 0.2 - pz * size * 0.5 }
        pts.push(baseL, tip, baseR, tip)
        cols.push(arrowCol, arrowCol, arrowCol, arrowCol)
      }
    }
    const lines = this._lineSegments(pts, cols, { opacity: 0.9 })
    if (lines) group.add(lines)
    this.lineCounts.lanes = pts.length
  }

  _buildIntersections(group, intersections, laneLookup, widthMode = 'legacy') {
    const pts = []
    const cols = []
    for (const ix of intersections) {
      const y = layerElevation(ix.layer ?? 0) + 0.6
      const radius = Math.max(3, ix.radius || 6)
      const boundaryCol = colorOf('#f8fafc')
      for (let i = 0; i < 24; i++) {
        const a0 = (i / 24) * Math.PI * 2
        const a1 = ((i + 1) / 24) * Math.PI * 2
        pts.push({ x: ix.x + Math.cos(a0) * radius, y, z: ix.z + Math.sin(a0) * radius },
          { x: ix.x + Math.cos(a1) * radius, y, z: ix.z + Math.sin(a1) * radius })
        cols.push(boundaryCol, boundaryCol)
      }
      // Abbiegebewegungen entlang interner Spuren.
      for (const lane of ix.internalLanes || []) {
        const poly = lanePoints(lane)
        if (poly.length < 2) continue
        const man = lane.maneuver || 'straight'
        const c = colorOf(MANEUVER_COLORS[man] || '#facc15')
        for (let i = 0; i < poly.length - 1; i++) {
          pts.push({ x: poly[i].x, y: y + 0.08, z: poly[i].z }, { x: poly[i + 1].x, y: y + 0.08, z: poly[i + 1].z })
          cols.push(c, c)
        }
      }
      // Konfliktpunkte rot markieren (Kreuz).
      for (const cp of ix.conflictPoints || []) {
        const rc = colorOf('#ef4444')
        const s = 1.1
        pts.push({ x: cp.x - s, y: y + 0.2, z: cp.z - s }, { x: cp.x + s, y: y + 0.2, z: cp.z + s })
        pts.push({ x: cp.x - s, y: y + 0.2, z: cp.z + s }, { x: cp.x + s, y: y + 0.2, z: cp.z - s })
        cols.push(rc, rc, rc, rc)
      }
      // Haltepositionen gelb.
      for (const sp of ix.stopPositions || []) {
        const sc = colorOf('#fde047')
        const laneSnap = laneLookup.get(sp.laneId)
        const dir = laneSnap?.direction || { x: 1, z: 0 }
        const px = -dir.z
        const pz = dir.x
        // G1-A2b: Strict nutzt die tatsaechliche Spurbreite aus dem Snapshot;
        // Legacy behaelt die markierte Altoptik-Halbbreite 2,2 m.
        let w
        if (widthMode === 'strict') {
          if (!laneSnap || !Number.isFinite(laneSnap.width) || laneSnap.width <= 0) {
            throw new Error('DebugOverlay: Strict-Snapshot liefert keine Spurbreite fuer Haltelinie "' + sp.laneId + '"')
          }
          w = laneSnap.width / 2
        } else {
          w = 2.2
        }
        pts.push({ x: sp.x - px * w, y: y + 0.15, z: sp.z - pz * w }, { x: sp.x + px * w, y: y + 0.15, z: sp.z + pz * w })
        cols.push(sc, sc)
      }
    }
    const lines = this._lineSegments(pts, cols, { opacity: 0.95 })
    if (lines) group.add(lines)
    this.lineCounts.intersections = pts.length
  }

  _buildTraffic(group, traffic, ctx) {
    const target = ctx.target || { x: 0, z: 0 }
    const sim = ctx.sim
    const focus = ctx.focus || null
    const focusAgent = focus && (focus.kind === 'vehicle' || focus.kind === 'traffic') ? traffic.find(v => v.id === focus.id || v.vehicleId === focus.id) : null
    const stateColors = {
      idle: '#94a3b8', driving: '#e2e8f0', approachingIntersection: '#60a5fa', waitingAtTrafficLight: '#f59e0b',
      changingLane: '#22d3ee', turning: '#c084fc', yielding: '#fb923c', enteringRamp: '#34d399',
      leavingRamp: '#2dd4bf', parking: '#a3e635', blocked: '#ef4444',
    }
    const pointList = []
    const pointCols = []
    for (const v of traffic) {
      if (!v.position) continue
      const col = colorOf(v.blocking?.blocked ? '#ef4444' : (stateColors[v.state] || '#e2e8f0'))
      pointList.push({ x: v.position.x, y: (v.position.y ?? 0) + 3.4, z: v.position.z })
      pointCols.push(col)
    }
    const pts = this._points(pointList, pointCols, 5.5, 0.9)
    if (pts) group.add(pts)

    // Routen: Fokusfahrzeug, blockierte Fahrzeuge und naechste Fahrzeuge.
    if (sim && sim.graph && sim.graph.getLane) {
      const routeCandidates = []
      if (focusAgent) routeCandidates.push({ v: focusAgent, primary: true })
      for (const v of traffic) {
        if (routeCandidates.length >= 24) break
        if (focusAgent && v.id === focusAgent.id) continue
        const near = dist2D(v.position || { x: 0, z: 0 }, target) <= this.routeRadius
        if (v.blocking?.blocked && routeCandidates.length < 16) routeCandidates.push({ v, primary: false })
        else if (near && routeCandidates.length < 14) routeCandidates.push({ v, primary: false })
      }
      const linePts = []
      const lineCols = []
      for (const entry of routeCandidates) {
        const v = entry.v
        const ids = v.routeRemaining && v.routeRemaining.length ? v.routeRemaining : v.routeLaneIds
        if (!Array.isArray(ids) || !ids.length) continue
        let prev = null
        const routeCol = colorOf(entry.primary ? '#fde047' : (v.blocking?.blocked ? '#ef4444' : '#38bdf8'))
        for (const laneId of ids.slice(0, 24)) {
          const lane = sim.graph.getLane(laneId)
          if (!lane) continue
          const poly = lanePoints(lane)
          if (!poly.length) continue
          if (prev && dist2D(prev, poly[0]) > 6) {
            linePts.push({ x: prev.x, y: prev.y + 0.7, z: prev.z }, { x: poly[0].x, y: (poly[0].y ?? 0) + 0.7, z: poly[0].z })
            lineCols.push(routeCol, routeCol)
          }
          for (let i = 0; i < poly.length - 1; i++) {
            linePts.push({ x: poly[i].x, y: (poly[i].y ?? 0) + 0.7, z: poly[i].z }, { x: poly[i + 1].x, y: (poly[i + 1].y ?? 0) + 0.7, z: poly[i + 1].z })
            lineCols.push(routeCol, routeCol)
          }
          prev = poly[poly.length - 1]
        }
        // Zielmarkierung.
        if (v.destination && Number.isFinite(v.destination.x) && Number.isFinite(v.destination.z)) {
          const ring = this._ring(v.destination.x, (v.destination.y ?? 0) + 0.8, v.destination.z, entry.primary ? 3.2 : 2.2, entry.primary ? '#22c55e' : '#38bdf8', 16, 0.95)
          if (ring) group.add(ring)
          const destPts = []
          const destC = colorOf('#22c55e')
          const dy = (v.destination.y ?? 0) + 0.8
          destPts.push({ x: v.destination.x - 1.4, y: dy + 1.4, z: v.destination.z }, { x: v.destination.x, y: dy + 3.8, z: v.destination.z })
          destPts.push({ x: v.destination.x + 1.4, y: dy + 1.4, z: v.destination.z }, { x: v.destination.x, y: dy + 3.8, z: v.destination.z })
          const beacon = this._lineSegments(destPts, [destC, destC, destC, destC], { opacity: 0.95, depthTest: false })
          if (beacon) group.add(beacon)
        }
      }
      const routeLines = this._lineSegments(linePts, lineCols, { opacity: 0.85, depthTest: false, renderOrder: 15 })
      if (routeLines) group.add(routeLines)
    }
    // Blockierte Fahrzeuge mit rotem Ring markieren.
    for (const v of traffic) {
      if (!v.position || !v.blocking?.blocked) continue
      if (dist2D(v.position, target) > this.routeRadius * 1.6) continue
      const ring = this._ring(v.position.x, (v.position.y ?? 0) + 0.7, v.position.z, 3.4, '#ef4444', 16, 0.95)
      if (ring) group.add(ring)
    }
    // Fokusfahrzeug-Label mit Zustand, Geschwindigkeit, Blockierung, Ziel.
    if (focusAgent && focusAgent.position) {
      const b = focusAgent.blocking || {}
      const label = focusAgent.id + ' · ' + (focusAgent.state || '?') + ' · ' + (focusAgent.speedKmh ?? 0).toFixed(0) + ' km/h' +
        (b.reason ? ' · ' + b.reason : '') + (focusAgent.route?.goalLaneId ? ' → ' + focusAgent.route.goalLaneId : '')
      this._addLabel(label, focusAgent.position.x, (focusAgent.position.y ?? 0) + 3, focusAgent.position.z, '#fde047', 1.15, null, true)
      this._addLabel('Spur ' + (focusAgent.laneId || '–'), focusAgent.position.x, (focusAgent.position.y ?? 0) + 1.6, focusAgent.position.z, '#22d3ee', 0.95, null, true)
    } else if (traffic.length) {
      // Naechstes Fahrzeug zum Kameraziel als Standard-Label.
      let best = null
      let bestD = Infinity
      for (const v of traffic) {
        if (!v.position) continue
        const d = dist2D(v.position, target)
        if (d < bestD) { bestD = d; best = v }
      }
      if (best && bestD < 180) {
        this._addLabel(best.id + ' · ' + best.state + ' · ' + (best.speedKmh ?? 0).toFixed(0) + ' km/h', best.position.x, (best.position.y ?? 0) + 3, best.position.z, '#fde047', 1, null, true)
      }
    }
    this.lineCounts.traffic = traffic.length
  }

  _buildSignals(group, signals, ctx) {
    const target = ctx.target || { x: 0, z: 0 }
    const focus = ctx.focus || null
    const points = []
    const colors = []
    const nearbySignals = []
    for (const s of signals) {
      if (!Number.isFinite(s.x) || !Number.isFinite(s.z)) continue
      const interval = s.interval || 'green'
      const hex = SIGNAL_COLORS[interval] || SIGNAL_COLORS.unknown
      const c = colorOf(hex)
      const y = layerElevation(s.layer ?? 0) + 4.2
      points.push({ x: s.x, y, z: s.z })
      colors.push(c)
      const d = dist2D({ x: s.x, z: s.z }, target)
      const isFocus = focus && (focus.kind === 'signal' || focus.kind === 'intersection') && (focus.id === s.intersectionId || focus.id === s.id)
      if (isFocus || d <= 150) nearbySignals.push({ s, d, isFocus, y, c })
    }
    const marker = this._points(points, colors, 11, 0.95)
    if (marker) group.add(marker)
    nearbySignals.sort((a, b) => (b.isFocus ? 1 : 0) - (a.isFocus ? 1 : 0) || a.d - b.d)
    const detailCount = 4
    for (let i = 0; i < nearbySignals.length && i < 30; i++) {
      const { s, isFocus, y, c } = nearbySignals[i]
      const phaseText = (s.phaseName || s.phaseId || 'Ampel') + ' · ' + (s.interval || '?') + ' ' + Math.max(0, s.remaining ?? 0).toFixed(0) + 's'
      this._addLabel(phaseText, s.x, y + 1.8, s.z, isFocus ? '#fde047' : '#94a3b8', isFocus ? 1.05 : 0.8, null, !!isFocus)
    }
    // Freigegebene Bewegungen (gruen) und Konfliktpunkte (rot) fuer nahe/fokussierte Kreuzungen.
    const detailPts = []
    const detailCols = []
    let detailed = 0
    for (const { s, isFocus } of nearbySignals) {
      if (!isFocus && detailed >= detailCount) continue
      if (!isFocus) detailed++
      const baseY = layerElevation(s.layer ?? 0) + 0.7
      for (const m of s.movements || []) {
        if (m.state !== 'green' && m.state !== 'permissive') continue
        const col = colorOf(m.state === 'green' ? '#22c55e' : '#facc15')
        for (const laneId of m.internalLaneIds || []) {
          const lane = ctx.sim?.graph?.getLane?.(laneId)
          const poly = lanePoints(lane)
          for (let k = 0; k < poly.length - 1; k++) {
            detailPts.push({ x: poly[k].x, y: baseY + 0.15, z: poly[k].z }, { x: poly[k + 1].x, y: baseY + 0.15, z: poly[k + 1].z })
            detailCols.push(col, col)
          }
        }
        if (m.stopPosition) {
          const sp = m.stopPosition
          const col2 = colorOf('#fde047')
          const ring = this._ring(sp.x, baseY + 0.3, sp.z, 1.4, '#fde047', 10, 0.9)
          if (ring) group.add(ring)
        }
      }
      for (const cp of s.phase?.greenLanes || []) {
        const lane = ctx.sim?.graph?.getLane?.(cp)
        const poly = lanePoints(lane)
        const col = colorOf('#fbbf24')
        for (let k = 0; k < poly.length - 1; k++) {
          detailPts.push({ x: poly[k].x, y: baseY + 0.1, z: poly[k].z }, { x: poly[k + 1].x, y: baseY + 0.1, z: poly[k + 1].z })
          detailCols.push(col, col)
        }
      }
      for (const pair of s.conflictPairs || []) {
        if (!pair.active && !isFocus) continue
        const mm = pair.movements
        if (!mm || !mm[0] || !mm[1]) continue
        const ma = (s.movements || []).find(m => m.id === mm[0].id)
        const mb = (s.movements || []).find(m => m.id === mm[1].id)
        const pa = ma?.stopPosition
        const pb = mb?.stopPosition
        if (!pa || !pb) continue
        const rc = colorOf(pair.active ? '#ef4444' : '#f97316')
        detailPts.push({ x: pa.x, y: baseY + 0.4, z: pa.z }, { x: pb.x, y: baseY + 0.4, z: pb.z })
        detailCols.push(rc, rc)
      }
    }
    const detail = this._lineSegments(detailPts, detailCols, { opacity: 0.95 })
    if (detail) group.add(detail)
    this.lineCounts.signals = signals.length
  }

  _buildParking(group, parking, ctx) {
    if (!parking) return
    const target = ctx.target || { x: 0, z: 0 }
    const focus = ctx.focus || null
    const pts = []
    const cols = []
    // Garagen-Ebenenrahmen aus Parkplaetzen ableiten.
    for (const g of parking.garages || []) {
      for (const lvl of g.levelInfo || []) {
        const levelSpots = parking.spots.filter(s => s.garageId === g.id && s.layer === lvl.layer)
        if (!levelSpots.length) continue
        let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity
        for (const s of levelSpots) { minX = Math.min(minX, s.x); maxX = Math.max(maxX, s.x); minZ = Math.min(minZ, s.z); maxZ = Math.max(maxZ, s.z) }
        const pad = 5
        const y = layerElevation(lvl.layer) + 0.5
        const c = colorOf(lvl.layer < 0 ? '#8b5cf6' : (lvl.layer > 0 ? '#38bdf8' : '#a3e635'))
        const corners = [
          { x: minX - pad, y, z: minZ - pad }, { x: maxX + pad, y, z: minZ - pad },
          { x: maxX + pad, y, z: maxZ + pad }, { x: minX - pad, y, z: maxZ + pad },
        ]
        for (let i = 0; i < 4; i++) {
          const a = corners[i]
          const b = corners[(i + 1) % 4]
          pts.push(a, b)
          cols.push(c, c)
        }
        const isFocusGarage = focus && focus.kind === 'garage' && focus.id === g.id
        if ((isFocusGarage || dist2D({ x: (minX + maxX) / 2, z: (minZ + maxZ) / 2 }, target) <= 170)) {
          this._addLabel((g.name || g.id) + ' · ' + (lvl.label || lvl.layer), (minX + maxX) / 2, y + 2, (minZ + maxZ) / 2, '#c084fc', 0.9, null, isFocusGarage)
        }
      }
    }
    // Rampenverbindungen.
    for (const r of parking.ramps || []) {
      const c = colorOf('#f472b6')
      const line = (r.polyline && r.polyline.length >= 2) ? r.polyline : []
      if (line.length >= 2) {
        const y = layerElevation(r.fromLayer ?? 0) + 0.8
        for (let i = 0; i < line.length - 1; i++) {
          pts.push({ x: line[i].x, y: y + (i / line.length) * Math.max(1, (r.rise || 4)), z: line[i].z },
            { x: line[i + 1].x, y: y + ((i + 1) / line.length) * Math.max(1, (r.rise || 4)), z: line[i + 1].z })
          cols.push(c, c)
        }
        if (dist2D(line[Math.floor(line.length / 2)], target) <= this.labelRadius) {
          this._addLabel('Rampe ' + (r.fromLayer ?? '?') + '→' + (r.toLayer ?? '?'), line[Math.floor(line.length / 2)].x, y + 4, line[Math.floor(line.length / 2)].z, '#f472b6', 0.85, target)
        }
      }
      const down = (r.downPolyline && r.downPolyline.length >= 2) ? r.downPolyline : []
      if (down.length >= 2) {
        const c2 = colorOf('#fb923c')
        const y = layerElevation(r.toLayer ?? 0) + 0.8
        for (let i = 0; i < down.length - 1; i++) {
          pts.push({ x: down[i].x, y: y + ((down.length - 1 - i) / down.length) * Math.max(1, (r.rise || 4)), z: down[i].z },
            { x: down[i + 1].x, y: y + ((down.length - 2 - i) / down.length) * Math.max(1, (r.rise || 4)), z: down[i + 1].z })
          cols.push(c2, c2)
        }
      }
    }
    const lines = this._lineSegments(pts, cols, { opacity: 0.9 })
    if (lines) group.add(lines)
    // Parkplaetze als farbige Punkte (frei/grau, reserviert/gelb, belegt/rot).
    const spotPts = []
    const spotCols = []
    const vehiclePts = []
    const vehicleCols = []
    for (const s of parking.spots || []) {
      const status = s.occupied ? 'occupied' : (s.reserved || s.status === 'reserved' ? 'reserved' : (s.status === 'free' ? 'free' : s.status))
      const c = colorOf(SPOT_COLORS[status] || '#64748b')
      spotPts.push({ x: s.x, y: layerElevation(s.layer ?? 0) + 0.8, z: s.z })
      spotCols.push(c)
      const isFocus = focus && focus.kind === 'spot' && focus.id === s.id
      if (isFocus || ((status === 'occupied' || status === 'reserved') && dist2D(s, target) <= 120)) {
        this._addLabel((s.levelLabel || ('E' + s.layer)) + ' ' + (s.id.split('-').pop() || s.id) + ' · ' + status + (s.occupiedBy || s.reservedBy ? ' · ' + (s.occupiedBy || s.reservedBy) : ''),
          s.x, layerElevation(s.layer ?? 0) + 1.6, s.z, SPOT_COLORS[status] || '#94a3b8', isFocus ? 1 : 0.75, null, isFocus)
      }
    }
    const spotMarkers = this._points(spotPts, spotCols, 6, 0.9)
    if (spotMarkers) group.add(spotMarkers)
    for (const v of parking.vehicles || []) {
      if (!v.position) continue
      const c = colorOf(v.status === 'parking' ? '#a3e635' : '#38bdf8')
      vehiclePts.push({ x: v.position.x, y: (v.position.y ?? 0) + 2.8, z: v.position.z })
      vehicleCols.push(c)
      const ring = this._ring(v.position.x, (v.position.y ?? 0) + 0.7, v.position.z, 3, v.status === 'parking' ? '#a3e635' : '#38bdf8', 14, 0.9)
      if (ring) group.add(ring)
      this._addLabel(v.vehicleId + (v.spotId ? ' · ' + String(v.spotId).split('-').pop() : ''), v.position.x, (v.position.y ?? 0) + 3.2, v.position.z, '#a3e635', 0.8, target)
    }
    const vMarkers = this._points(vehiclePts, vehicleCols, 7, 0.95)
    if (vMarkers) group.add(vMarkers)
    this.lineCounts.parking = (parking.spots || []).length
  }

  render(snapshot, ctx = {}) {
    if (!snapshot || !snapshot.enabled) {
      this.group.visible = false
      return
    }
    this.group.visible = true
    const layers = snapshot.layers
    const active = new Set(snapshot.activeLayers || [])
    for (const id of Object.keys(this.groups)) {
      this.groups[id].visible = this.visibleLayers[id] !== false && active.has(id)
    }
    const sim = ctx.sim || null
    const laneLookup = new Map()
    for (const lane of layers.lanes || []) laneLookup.set(lane.id, lane)
    // Statische Liniengeometrie nur neu bauen, wenn sich der Snapshot-Ref aendert.
    this._ensureStatic('roads', layers.roads, this.groups.roads, g => this._buildRoads(g, layers.roads || []))
    this._ensureStatic('lanes', layers.lanes, this.groups.lanes, g => this._buildLanes(g, layers.lanes || []))
    this._ensureStatic('intersections', layers.intersections, this.groups.intersections, g => this._buildIntersections(g, layers.intersections || [], laneLookup, snapshot.widthMode || 'legacy'))
    this._clearGroup(this.groups.traffic, true)
    this._buildTraffic(this.groups.traffic, layers.traffic || [], ctx)
    this._clearGroup(this.groups.signals, true)
    this._buildSignals(this.groups.signals, layers.signals || [], { ...ctx, sim })
    this._clearGroup(this.groups.parking, true)
    this._buildParking(this.groups.parking, layers.parking, { ...ctx, sim })

    // Labels (LOD: nur nahes Umfeld + Fokus).
    this._clearGroup(this.labelGroup, false)
    this.labelCount = 0
    const target = ctx.target || { x: 0, z: 0 }
    const focus = snapshot.focus || null
    if (active.has('roads') && this.visibleLayers.roads) {
      let n = 0
      for (const r of layers.roads || []) {
        if (n >= 14) break
        const mid = { x: (r.start.x + r.end.x) / 2, z: (r.start.z + r.end.z) / 2 }
        if (dist2D(mid, target) > this.labelRadius * 0.75) continue
        this._addLabel(r.name + ' · ' + r.type + ' · ' + r.laneCount + ' Spuren' + (r.oneWay ? ' · Einbahn' : ''), mid.x, layerElevation(r.layer ?? 0) + 2.2, mid.z, ROAD_COLORS[r.type] || '#94a3b8', 0.72, target)
        n++
      }
    }
    if (active.has('lanes') && this.visibleLayers.lanes) {
      const near = []
      for (const l of layers.lanes || []) {
        const mid = { x: (l.start.x + l.end.x) / 2, z: (l.start.z + l.end.z) / 2 }
        const d = dist2D(mid, target)
        const isFocus = focus && (focus.kind === 'lane' || focus.kind === 'node') && (focus.id === l.id || focus.id === l.roadId)
        if (isFocus || d <= 95) near.push({ l, d, isFocus })
      }
      near.sort((a, b) => (b.isFocus ? 1 : 0) - (a.isFocus ? 1 : 0) || a.d - b.d)
      for (let i = 0; i < near.length && i < 42; i++) {
        const { l, isFocus } = near[i]
        const mid = { x: (l.start.x + l.end.x) / 2, z: (l.start.z + l.end.z) / 2 }
        const text = l.id + ' · ' + (l.isInternal ? 'intern' : (l.travel || '?')) + ' · ' + l.type + ' · E' + l.layer + (l.isInternal ? '' : ' · V:' + l.predecessors.length + ' N:' + l.successors.length)
        this._addLabel(text, mid.x, layerElevation(l.layer ?? 0) + 2.4, mid.z, l.travel === 'reverse' ? '#fb923c' : '#22d3ee', isFocus ? 0.9 : 0.62, null, !!isFocus)
      }
    }
    if (active.has('intersections') && this.visibleLayers.intersections) {
      let n = 0
      for (const ix of layers.intersections || []) {
        const isFocus = focus && (focus.kind === 'intersection' || focus.kind === 'node') && (focus.id === ix.id || focus.id === ix.nodeId)
        const d = dist2D(ix, target)
        if (!isFocus && (d > 120 || n >= 12)) continue
        this._addLabel(ix.id + ' · ' + ix.type + ' · ' + ix.movements.length + ' Bew. · ' + ix.conflictPoints.length + ' Konfl.', ix.x, layerElevation(ix.layer ?? 0) + 4.5, ix.z, '#f8fafc', isFocus ? 0.95 : 0.7, null, !!isFocus)
        n++
      }
    }
    if (active.has('parking') && this.visibleLayers.parking) {
      // Parkhaus-Labels werden in _buildParking gesetzt; hier Fokus-Zusammenfassung.
      const pk = layers.parking
      if (pk && focus && focus.kind === 'garage') {
        const g = (pk.garages || []).find(x => x.id === focus.id)
        if (g) {
          const spots = (pk.spots || []).filter(s => s.garageId === g.id)
          if (spots.length) {
            const cx = spots.reduce((a, s) => a + s.x, 0) / spots.length
            const cz = spots.reduce((a, s) => a + s.z, 0) / spots.length
            this._addLabel(g.name + ' · ' + g.levels.length + ' Ebenen · ' + pk.occupancy.occupied + '/' + pk.occupancy.total + ' belegt', cx, 12, cz, '#c084fc', 1.05, null, true)
          }
        }
      }
    }
    this.labelGroup.visible = this.visibleLayers.roads || this.visibleLayers.lanes || this.visibleLayers.intersections || this.visibleLayers.traffic || this.visibleLayers.signals || this.visibleLayers.parking
  }
}

export function createDebugOverlayRenderer(scene, options) {
  return new DebugOverlayRenderer(scene, options)
}
