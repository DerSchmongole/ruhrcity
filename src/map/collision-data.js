// Kollisionsdaten-Schicht fuer das datenbasierte Strassennetz.
// Leitet aus dem Netz (RoadNetworkManager oder Snapshot) eigenstaendige,
// abfragbare Kollisionsdaten ab. Keine Three.js-, DOM-, Spiel- oder
// Rasterabhaengigkeiten; die Fahrzeugkollision nutzt spaeter diese Schnittstelle.
import {
  CONNECTION_KINDS,
  distance2,
  dot2,
  normalize2,
  projectOnPolyline,
  layerElevation,
} from './network-types.js'
import { createWidthModel, getLaneSurface, sampleLaneSurface } from './width-model.js'

function asList(source, getter) {
  if (source instanceof Map) return [...source.values()]
  if (Array.isArray(source)) return source
  if (source && typeof source[getter] === 'function') return source[getter]()
  return []
}

function getCollections(network) {
  return {
    nodes: asList(network?.nodes, 'getAllNodes'),
    roads: asList(network?.roads, 'getAllRoads'),
    lanes: asList(network?.lanes, 'getAllLanes'),
    connections: asList(network?.connections, 'getAllConnections'),
    intersections: asList(network?.intersections, 'getAllIntersections'),
  }
}

export class NetworkCollisionData {
  constructor(network, options = {}) {
    const { nodes, roads, lanes, connections, intersections } = getCollections(network)
    // G1-A2b fail-closed: Netz-, Options- und Modellmodus duerfen sich nicht
    // widersprechen (insbesondere kein stiller Legacy-Downgrade eines
    // Strict-Netzes durch ein uebergebenes Legacy-Modell).
    const netMode = network?.widthMode
    if (netMode !== undefined && netMode !== 'legacy' && netMode !== 'strict') {
      throw new TypeError('NetworkCollisionData: unbekannter widthMode "' + String(netMode) + '"')
    }
    if (options.widthMode !== undefined && options.widthMode !== 'legacy' && options.widthMode !== 'strict') {
      throw new TypeError('NetworkCollisionData: unbekannter widthMode "' + String(options.widthMode) + '"')
    }
    if (options.widthModel && options.widthModel.mode !== 'legacy' && options.widthModel.mode !== 'strict') {
      throw new TypeError('NetworkCollisionData: unbekannter widthMode "' + String(options.widthModel.mode) + '"')
    }
    const modes = [netMode, options.widthMode, options.widthModel?.mode].filter(mode => mode !== undefined)
    if (new Set(modes).size > 1) {
      throw new Error('NetworkCollisionData: widthMode-Quellen widersprechen sich (' + modes.join(' vs. ') + ')')
    }
    const widthMode = modes[0] ?? 'legacy'
    if (options.widthModel) {
      this._widthModel = options.widthModel
    } else {
      this._widthModel = createWidthModel(network, { mode: widthMode })
    }
    this.widthMode = widthMode
    const roadById = new Map(roads.map(r => [r.id, r]))
    const laneList = []
    const laneById = new Map()
    const layerSet = new Set()

    for (const lane of lanes) {
      const road = roadById.get(lane.roadId)
      const surface = getLaneSurface(this._widthModel, lane.id)
      if (!surface) throw new Error('NetworkCollisionData: WidthModel liefert keine Spuroberflaeche fuer "' + lane.id + '"')
      const entry = {
        laneId: lane.id,
        roadId: lane.roadId,
        layer: lane.layer,
        travel: lane.travel ?? null,
        type: lane.type,
        isInternal: !!lane.intersectionId,
        intersectionId: lane.intersectionId ?? null,
        oneWay: !!(road && road.oneWay),
        roadType: road ? road.type : null,
        speedLimit: lane.speedLimit,
        // G1-A2b: Breite kommt aus dem WidthModel-Profil. width bleibt als
        // Broad-Phase-Maximalbreite erhalten; die Narrow-Phase sampelt an s.
        width: surface.maxWidthM,
        minWidth: surface.minWidthM,
        maxWidth: surface.maxWidthM,
        resolved: surface.resolved,
        role: surface.role,
        provenance: surface.provenance,
        length: lane.length,
        direction: lane.direction ? { x: lane.direction.x, z: lane.direction.z } : { x: 0, z: 1 },
        centerline: Array.isArray(lane.polyline) ? lane.polyline.map(p => ({ x: p.x, z: p.z })) : [],
        start: lane.start ? { x: lane.start.x, z: lane.start.z } : null,
        end: lane.end ? { x: lane.end.x, z: lane.end.z } : null,
        startY: Number.isFinite(lane.startY) ? lane.startY : layerElevation(lane.layer),
        endY: Number.isFinite(lane.endY) ? lane.endY : (Number.isFinite(lane.startY) ? lane.startY : layerElevation(lane.layer)),
        slope: Math.abs((Number.isFinite(lane.endY) ? lane.endY : 0) - (Number.isFinite(lane.startY) ? lane.startY : 0)) / Math.max(1e-6, lane.length || 1),
        sloped: Math.abs((lane.endY ?? lane.startY ?? 0) - (lane.startY ?? 0)) > 0.01,
        minY: Math.min(Number.isFinite(lane.startY) ? lane.startY : layerElevation(lane.layer), Number.isFinite(lane.endY) ? lane.endY : (Number.isFinite(lane.startY) ? lane.startY : layerElevation(lane.layer))),
        maxY: Math.max(Number.isFinite(lane.startY) ? lane.startY : layerElevation(lane.layer), Number.isFinite(lane.endY) ? lane.endY : (Number.isFinite(lane.startY) ? lane.startY : layerElevation(lane.layer))),
      }
      laneList.push(entry)
      laneById.set(entry.laneId, entry)
      layerSet.add(entry.layer)
    }

    const intersectionList = intersections.map(ix => {
      layerSet.add(ix.layer)
      return {
        id: ix.id,
        nodeId: ix.nodeId ?? null,
        type: ix.type,
        layer: ix.layer,
        x: ix.x,
        z: ix.z,
        radius: ix.radius,
      }
    })

    const layerTransitions = []
    for (const conn of connections) {
      if (conn.kind !== CONNECTION_KINDS.LAYER_TRANSITION) continue
      const from = laneById.get(conn.fromLaneId)
      const to = laneById.get(conn.toLaneId)
      if (!from || !to) continue
      layerTransitions.push({
        id: conn.id,
        fromLaneId: conn.fromLaneId,
        toLaneId: conn.toLaneId,
        fromLayer: from.layer,
        toLayer: to.layer,
        from: from.end ? { x: from.end.x, z: from.end.z } : null,
        to: to.start ? { x: to.start.x, z: to.start.z } : null,
        fromY: from.endY,
        toY: to.startY,
        heightDelta: to.startY - from.endY,
      })
    }

    for (const node of nodes) layerSet.add(node.layer)

    this.layers = [...layerSet].sort((a, b) => a - b)
    this.lanes = laneList
    this._laneById = laneById
    const rawAreas = network?.parkingCollisionAreas || network?.parking?.collisionAreas || []
    this.areas = Array.isArray(rawAreas) ? rawAreas.map(a => ({ ...a, footprint: Array.isArray(a.footprint) ? a.footprint.map(pt => ({ x: pt.x, z: pt.z })) : undefined })) : []
    for (const a of this.areas) if (Number.isInteger(a.layer)) layerSet.add(a.layer)
    this.layers = [...layerSet].sort((a, b) => a - b)
    this.intersections = intersectionList
    this.layerTransitions = layerTransitions
  }

  getLayers() {
    return [...this.layers]
  }

  getLane(laneId) {
    return this._laneById.get(laneId) || null
  }

  _widthAt(lane, s) {
    const len = Math.max(0, Number.isFinite(lane.length) ? lane.length : 0)
    const clamped = Math.max(0, Math.min(len, Number.isFinite(s) ? s : 0))
    return sampleLaneSurface(this._widthModel, lane.laneId, clamped).widthM
  }

  getLanesOnLayer(layer) {
    return this.lanes.filter(l => l.layer === layer)
  }

  // Liefert alle Spuren der Ebene, deren lateraler Abstand zum Mittelpunkt
  // hoechstens halbe Spurbreite plus margin betraegt.
  queryLanesAt(point, layer, margin = 0) {
    const out = []
    for (const lane of this.lanes) {
      if (lane.layer !== layer || lane.centerline.length === 0) continue
      const proj = projectOnPolyline(point, lane.centerline)
      if (!proj || proj.distance > lane.width / 2 + margin) continue
      if (proj.distance <= this._widthAt(lane, proj.s) / 2 + margin) out.push(lane)
    }
    return out
  }

  getIntersectionsOnLayer(layer) {
    return this.intersections.filter(ix => ix.layer === layer)
  }

  findIntersectionAt(point, layer, margin = 0) {
    return this.intersections.find(ix => ix.layer === layer && distance2(point, ix) <= ix.radius + margin) || null
  }

  // Kontinuierliche Spurhoehe an Bogenlaenge s (inkl. Rampenprofil).
  getLaneElevationAt(laneId, s) {
    const lane = this._laneById.get(laneId)
    if (!lane) return null
    const len = Math.max(1e-6, lane.length || 1)
    const t = Math.max(0, Math.min(1, s / len))
    return lane.startY + (lane.endY - lane.startY) * t
  }

  sampleLanePosition(laneId, s) {
    const lane = this._laneById.get(laneId)
    if (!lane) return null
    const len = Math.max(1e-6, lane.length || 1)
    const clamped = Math.max(0, Math.min(len, s))
    const poly = lane.centerline
    let bestX = lane.start?.x ?? 0
    let bestZ = lane.start?.z ?? 0
    if (poly.length >= 2) {
      let remaining = clamped
      for (let i = 0; i < poly.length - 1; i++) {
        const a = poly[i]
        const b = poly[i + 1]
        const seg = distance2(a, b)
        if (remaining <= seg || i === poly.length - 2) {
          const t = seg > 1e-9 ? Math.max(0, Math.min(1, remaining / seg)) : 0
          bestX = a.x + (b.x - a.x) * t
          bestZ = a.z + (b.z - a.z) * t
          break
        }
        remaining -= seg
      }
    }
    return { x: bestX, y: this.getLaneElevationAt(laneId, clamped), z: bestZ, layer: lane.layer, laneId }
  }

  // 3D-Abfrage: Spur auf der Ebene und in der tatsaechlichen Hoehe am Punkt.
  queryLanesAt3D(point, layer = null, options = {}) {
    const margin = options.margin ?? 0
    const verticalTolerance = options.verticalTolerance ?? 1.5
    const yGiven = Number.isFinite(point?.y)
    const out = []
    for (const lane of this.lanes) {
      if (layer !== null && lane.layer !== layer) continue
      if (lane.centerline.length === 0) continue
      const proj = projectOnPolyline(point, lane.centerline)
      if (!proj || proj.distance > lane.width / 2 + margin) continue
      if (proj.distance > this._widthAt(lane, proj.s) / 2 + margin) continue
      const laneY = this.getLaneElevationAt(lane.laneId, proj.s)
      if (yGiven && Math.abs(point.y - laneY) > verticalTolerance) continue
      out.push({ ...lane, laneY, verticalDistance: yGiven ? Math.abs(point.y - laneY) : 0, projectedS: proj.s })
    }
    return out
  }

  getCollisionAreas(layer = null) {
    if (layer === null || layer === undefined) return [...this.areas]
    return this.areas.filter(a => a.layer === layer)
  }

  getAreasOnLayer(layer) {
    return this.areas.filter(a => a.layer === layer || a.fromLayer === layer || a.toLayer === layer)
  }

  findAreaAt(point, layer = null, options = {}) {
    const y = Number.isFinite(point?.y) ? point.y : null
    return this.areas.find(a => {
      if (layer !== null && a.layer !== layer) return false
      if (!a.bounds) return false
      if (point.x < a.bounds.minX || point.x > a.bounds.maxX || point.z < a.bounds.minZ || point.z > a.bounds.maxZ) return false
      if (y !== null && Number.isFinite(a.minY) && Number.isFinite(a.maxY)) {
        if (y < a.minY - (options.tolerance ?? 0) || y > a.maxY + (options.tolerance ?? 0)) return false
      }
      return true
    }) || null
  }

  getLayerTransitions(layer = null) {
    if (layer === null) return [...this.layerTransitions]
    return this.layerTransitions.filter(t => t.fromLayer === layer || t.toLayer === layer)
  }

  // Kollisions-/Fahrverhaltensregel fuer Einbahnstrassen: eine Spur ist nur in
  // ihrer erlaubten Fahrtrichtung befahrbar; Rueckwaertsspuren von Einbahnen
  // sind gesperrt.
  canUseLane(laneId, direction) {
    const lane = this._laneById.get(laneId)
    if (!lane) return false
    if (lane.oneWay && lane.travel === 'reverse') return false
    const d = normalize2(direction?.x, direction?.z)
    if (!d) return false
    return dot2(d, lane.direction) > 0.5
  }

  toJSON() {
    return {
      kind: 'network-collision-data',
      version: 1,
      layers: [...this.layers],
      lanes: this.lanes.map(l => ({ ...l, direction: { ...l.direction }, centerline: l.centerline.map(p => ({ ...p })) })),
      intersections: this.intersections.map(ix => ({ ...ix })),
      layerTransitions: this.layerTransitions.map(t => ({ ...t })),
      areas: this.areas.map(a => ({ ...a, footprint: Array.isArray(a.footprint) ? a.footprint.map(p => ({ ...p })) : undefined })),
    }
  }
}

// 3D-Ueberlappung zweier Fahrzeug-/Objektvolumen. Getrennte Hoehenbereiche
// (z. B. UG und EG) kollidieren nie, auch wenn die Grundrisse sich decken.
export function overlap3D(a, b, options = {}) {
  const tolerance = options.tolerance ?? 0
  const ax = a.x ?? a.position?.x ?? 0
  const az = a.z ?? a.position?.z ?? 0
  const bx = b.x ?? b.position?.x ?? 0
  const bz = b.z ?? b.position?.z ?? 0
  const ay = a.y ?? a.position?.y ?? layerElevation(a.layer ?? 0)
  const by = b.y ?? b.position?.y ?? layerElevation(b.layer ?? 0)
  const ah = a.height ?? 1.5
  const bh = b.height ?? 1.5
  const aBottom = ay - ah / 2
  const aTop = ay + ah / 2
  const bBottom = by - bh / 2
  const bTop = by + bh / 2
  const verticalOverlap = Math.min(aTop, bTop) - Math.max(aBottom, bBottom)
  if (verticalOverlap <= -tolerance) return { collide: false, verticalOverlap, horizontalOverlap: false, reason: 'verticalSeparated' }
  const ar = a.radius ?? Math.max(a.halfWidth ?? (a.width ?? 1.9) / 2, a.halfLength ?? (a.length ?? 4.6) / 2)
  const br = b.radius ?? Math.max(b.halfWidth ?? (b.width ?? 1.9) / 2, b.halfLength ?? (b.length ?? 4.6) / 2)
  const dist = Math.hypot(ax - bx, az - bz)
  const horizontalOverlap = ar + br - dist > tolerance
  return {
    collide: horizontalOverlap && verticalOverlap > -tolerance,
    verticalOverlap,
    horizontalOverlap,
    distance: dist,
    reason: horizontalOverlap ? 'overlap' : 'horizontalSeparated',
  }
}

export function buildCollisionData(network, options = {}) {
  return new NetworkCollisionData(network, options)
}
