// Zielauswahl: verteilt Fahrziele auf erreichbare Spuren.
// Kategorien: zufaellige Strassenpositionen, Stadtviertel, Parkhaeuser,
// Tiefgaragen, Parkplaetze und Infrastrukturpunkte (inkl. Rampen/Oberdeck).
// Alle Ziele liegen auf Spuren, die im Routinggraphen erreichbar sind.

import { sampleLaneInfo } from './lane-geometry.js'

export const DESTINATION_TYPES = Object.freeze({
  ROAD_POSITION: 'roadPosition',
  DISTRICT: 'district',
  PARKING: 'parking',
  INFRASTRUCTURE: 'infrastructure',
})

export const PARKING_KINDS = Object.freeze(['parkingGarage', 'undergroundGarage', 'parkingLot'])

export const DEFAULT_DESTINATION_WEIGHTS = Object.freeze({
  roadPosition: 0.34,
  district: 0.26,
  parkingGarage: 0.11,
  undergroundGarage: 0.08,
  parkingLot: 0.05,
  infrastructure: 0.16,
})

export const INFRASTRUCTURE_LABELS = Object.freeze({
  largeIntersection: 'Grosse Kreuzung',
  trafficHub: 'Verkehrsknotenpunkt',
  ramp: 'Rampe / Oberdeck',
  parkingGarage: 'Parkhaus',
  undergroundGarage: 'Tiefgarage',
  parkingLot: 'Parkplatz',
  utility: 'Versorgungsanlage',
  serviceYard: 'Betriebshof',
})

function clamp(value, min, max) {
  return value < min ? min : value > max ? max : value
}

function distance2D(a, b) {
  return Math.hypot(a.x - b.x, a.z - b.z)
}

function laneMidpoint(info) {
  return sampleLaneInfo(info, info.length * 0.5)
}

export class DestinationCatalog {
  constructor({ network, graph, city = null, options = {} }) {
    if (!graph) throw new Error('DestinationCatalog: RoutingGraph erforderlich')
    this.network = network
    this.graph = graph
    this.city = city
    this.options = options
    this.weights = { ...DEFAULT_DESTINATION_WEIGHTS, ...(options.weights || {}) }

    this.lanes = []
    this.laneRecordById = new Map()
    this.roadPositionLanes = []
    this.districts = []
    this.infrastructure = []
    this.infrastructureById = new Map()
    this.parkingManager = options.parkingManager || null
    this.parkingSpots = []
    this._buildLanes()
    this._buildDistricts()
    this._buildInfrastructure()
    this._buildParkingSpots()
  }

  _buildLanes() {
    const graph = this.graph
    for (const lane of graph.laneById.values()) {
      if (lane.isInternal) continue
      if (!graph.isReachable(lane.id)) continue
      if ((graph.incomingCount.get(lane.id) || 0) === 0) continue
      const info = graph.getLaneInfo(lane.id)
      if (!info || info.length < 12) continue
      const edges = graph.getEdges(lane.id)
      const exitEdges = edges.filter(e => e.kind === 'successor' || e.kind === 'layerTransition')
      const mid = laneMidpoint(info)
      const rec = {
        laneId: lane.id,
        layer: lane.layer,
        length: info.length,
        speedLimit: lane.speedLimit,
        roadType: graph.roadType(lane.id),
        x: mid.x,
        z: mid.z,
        hasExit: exitEdges.length > 0,
        deadEnd: exitEdges.length === 0,
        layerChangeExit: exitEdges.some(e => e.kind === 'layerTransition'),
      }
      this.lanes.push(rec)
      this.laneRecordById.set(lane.id, rec)
      if (info.length >= 16) this.roadPositionLanes.push(rec)
    }
    if (!this.roadPositionLanes.length) this.roadPositionLanes = [...this.lanes]
    this.lanes.sort((a, b) => (a.laneId < b.laneId ? -1 : 1))
    this.roadPositionLanes.sort((a, b) => (a.laneId < b.laneId ? -1 : 1))
    this.allowedLaneSet = new Set(this.lanes.map(r => r.laneId))
  }

  _buildDistricts() {
    if (!this.city || !Array.isArray(this.city.districts) || !this.city.districts.length) return
    const buckets = new Map()
    for (const district of this.city.districts) {
      if (!district || !district.id) continue
      buckets.set(district.id, { district, lanes: [] })
    }
    // Jede regulaere Spur wird dem naechstgelegenen Viertel zugeordnet.
    for (const rec of this.lanes) {
      let best = null
      let bestD = Infinity
      for (const bucket of buckets.values()) {
        const c = bucket.district.centroid
        if (!c) continue
        const d = distance2D(rec, c)
        if (d < bestD - 1e-9) { bestD = d; best = bucket }
      }
      if (best) best.lanes.push({ rec, distance: bestD })
    }
    const list = []
    for (const bucket of buckets.values()) {
      const district = bucket.district
      const centroid = district.centroid || { x: 0, z: 0 }
      let entries = bucket.lanes
        .sort((a, b) => a.distance - b.distance || (a.rec.laneId < b.rec.laneId ? -1 : 1))
        .slice(0, 70)
        .map(e => e.rec)
      if (entries.length < 3) {
        // Fallback: Spuren im Umkreis des Viertelzentrums.
        const near = this.graph.lanesWithinRadius(centroid, 240, { allowedLaneIds: this.allowedLaneSet, layer: 0 })
        const ids = new Set(entries.map(e => e.laneId))
        for (const n of near) {
          if (ids.has(n.laneId)) continue
          const rec = this.laneRecordById.get(n.laneId)
          if (rec) { entries.push(rec); ids.add(n.laneId) }
          if (entries.length >= 24) break
        }
      }
      if (!entries.length) continue
      list.push({
        districtId: district.id,
        type: district.type || 'residential',
        name: district.name || district.id,
        centroid: { x: centroid.x, z: centroid.z },
        lanes: entries,
      })
    }
    list.sort((a, b) => (a.districtId < b.districtId ? -1 : 1))
    this.districts = list
  }

  _buildInfrastructure() {
    if (!this.city) return
    const rampSites = new Map()
    for (const site of this.city.rampSites || []) rampSites.set(site.id, site)
    const infra = Array.isArray(this.city.infrastructure) ? this.city.infrastructure : []
    for (const entry of infra) {
      if (!entry || !entry.kind) continue
      const kind = entry.kind
      const center = entry.center || { x: entry.x, z: entry.z }
      if (!center || !Number.isFinite(center.x)) continue
      let target = null
      let mode = 'approach'
      if (kind === 'ramp') {
        const site = rampSites.get(entry.rampSiteId) || null
        const upperPoint = site?.upperEnd || center
        // Oberdeck-Spur auf Ebene 1 suchen (Rampenverbindung fuehrt dorthin).
        const nearUpper = this.graph.findNearestLane(upperPoint, {
          layer: 1,
          allowedLaneIds: this.allowedLaneSet,
          maxDistance: 260,
        })
        if (nearUpper) { target = nearUpper; mode = 'rampUpper' } else {
          const lowPoint = site?.lowEnd || center
          const nearLow = this.graph.findNearestLane(lowPoint, {
            layer: 0,
            allowedLaneIds: this.allowedLaneSet,
            maxDistance: 260,
          })
          if (nearLow) { target = nearLow; mode = 'rampAccess' }
        }
      } else {
        const layer = Number.isFinite(entry.layer) ? entry.layer : 0
        let near = this.graph.findNearestLane(center, { layer, allowedLaneIds: this.allowedLaneSet, maxDistance: 240 })
        if (!near && layer !== 0) {
          near = this.graph.findNearestLane(center, { layer: 0, allowedLaneIds: this.allowedLaneSet, maxDistance: 320 })
        }
        if (near) target = near
      }
      if (!target) continue
      const rec = this.laneRecordById.get(target.laneId)
      if (!rec) continue
      const park = PARKING_KINDS.includes(kind)
      let s
      if (mode === 'rampUpper') s = clamp(rec.length * 0.35, 4, rec.length - 4)
      else if (park) s = clamp(target.s + 4, 5, rec.length - 5)
      else s = clamp(target.s, rec.length * 0.2, rec.length * 0.78)
      s = clamp(s, 2, Math.max(2, rec.length - 2))
      const labelBase = INFRASTRUCTURE_LABELS[kind] || entry.label || kind
      const item = {
        infrastructureId: entry.id || null,
        kind,
        label: entry.districtName ? labelBase + ' (' + entry.districtName + ')' : labelBase,
        subtype: mode === 'rampUpper' ? 'ramp' : kind,
        facilityKind: kind,
        mode,
        laneId: rec.laneId,
        s,
        layer: rec.layer,
        layerChangeTarget: rec.layer !== 0,
        park: park || rec.deadEnd,
        districtId: entry.districtId || null,
        districtType: entry.districtType || null,
        centroid: { x: center.x, z: center.z },
      }
      this.infrastructure.push(item)
      if (item.infrastructureId) this.infrastructureById.set(item.infrastructureId, item)
    }
  }

  // Phase 6: konkrete Parkplaetze aus Parkhausgenerator/Tiefgarage als Ziele.
  _buildParkingSpots() {
    const city = this.city
    const rawSpots = (city && Array.isArray(city.parkingSpots) && city.parkingSpots) ||
      (this.network && this.network.parking && Array.isArray(this.network.parking.spots) && this.network.parking.spots) || []
    const rawGarages = (city && Array.isArray(city.parkingGarages) && city.parkingGarages) ||
      (this.network && this.network.parking && Array.isArray(this.network.parking.garages) && this.network.parking.garages) || []
    const garageById = new Map(rawGarages.map(g => [g.id, g]))
    this.parkingGarages = rawGarages.map(g => ({ id: g.id, kind: g.kind, name: g.name, levels: [...(g.levels || [])], spotCount: (g.spots || g.spotIds || []).length }))
    for (const spot of rawSpots) {
      if (!spot || !spot.id || !spot.laneId) continue
      const rec = this.laneRecordById.get(spot.laneId)
      if (!rec) continue
      const garage = garageById.get(spot.garageId) || null
      const garageKind = spot.garageKind || (garage ? garage.kind : 'parkingGarage')
      const facilityKind = garageKind === 'undergroundGarage' ? 'undergroundGarage' : 'parkingGarage'
      const s = clamp(spot.s, 2, Math.max(2, rec.length - 2))
      const item = {
        parkingSpotId: spot.id,
        garageId: spot.garageId,
        facilityKind,
        kind: facilityKind,
        subtype: garageKind + 'Spot',
        mode: 'parkingSpot',
        laneId: rec.laneId,
        s,
        layer: rec.layer,
        layerChangeTarget: rec.layer !== 0,
        park: true,
        label: (garage ? garage.name + ' ' : '') + (spot.levelLabel || ('Ebene ' + spot.layer)) + ' · ' + spot.id.split('-').slice(-1)[0],
        districtId: null,
        districtType: null,
        centroid: { x: Number.isFinite(spot.x) ? spot.x : rec.x, z: Number.isFinite(spot.z) ? spot.z : rec.z },
        bayX: spot.x,
        bayY: spot.y,
        bayZ: spot.z,
        spot,
      }
      this.parkingSpots.push(item)
      this.infrastructure.push(item)
      if (!this.infrastructureById.has('garage:' + spot.garageId)) this.infrastructureById.set('garage:' + spot.garageId, item)
    }
  }

  _categoryEntries(category, filters) {
    const exclude = filters.excludeLaneIds instanceof Set ? filters.excludeLaneIds : new Set(filters.excludeLaneIds || [])
    const excludeInfra = filters.excludeInfrastructureIds instanceof Set
      ? filters.excludeInfrastructureIds : new Set(filters.excludeInfrastructureIds || [])
    if (category === 'roadPosition') {
      return this.roadPositionLanes.filter(rec => !exclude.has(rec.laneId) && (filters.layer === undefined || rec.layer === filters.layer))
    }
    if (category === 'district') {
      let districts = this.districts
      if (filters.districtType) districts = districts.filter(d => d.type === filters.districtType)
      if (filters.districtId) districts = districts.filter(d => d.districtId === filters.districtId)
      return districts
    }
    // Infrastruktur-Kategorien filtern.
    let items = this.infrastructure
    if (category === 'parkingGarage' || category === 'undergroundGarage' || category === 'parkingLot') {
      items = items.filter(i => i.facilityKind === category)
    } else if (category === 'parking') {
      items = items.filter(i => PARKING_KINDS.includes(i.facilityKind))
    } else if (category === 'infrastructure') {
      items = items.filter(i => !PARKING_KINDS.includes(i.facilityKind))
    } else if (category === 'ramp') {
      items = items.filter(i => i.facilityKind === 'ramp')
    }
    if (category === 'infrastructure') items = items.filter(i => !i.parkingSpotId)
    if (filters.kind) items = items.filter(i => i.facilityKind === filters.kind)
    if (filters.layer !== undefined) items = items.filter(i => i.layer === filters.layer)
    if (filters.garageId !== undefined) items = items.filter(i => i.garageId === filters.garageId)
    if (this.parkingManager && PARKING_KINDS.includes(category) || (category === 'parking' && this.parkingManager)) {
      items = items.filter(i => {
        if (!i.parkingSpotId) return true
        const spot = this.parkingManager.getSpot(i.parkingSpotId)
        return !!spot && spot.status === 'free'
      })
    }
    return items.filter(i => !exclude.has(i.laneId) && !(i.infrastructureId && excludeInfra.has(i.infrastructureId)))
  }

  _resolveWeights(filters) {
    const weights = { ...this.weights, ...(filters.weights || {}) }
    if (Array.isArray(filters.types)) {
      const types = new Set(filters.types)
      const categoryType = {
        roadPosition: DESTINATION_TYPES.ROAD_POSITION,
        district: DESTINATION_TYPES.DISTRICT,
        parkingGarage: DESTINATION_TYPES.PARKING,
        undergroundGarage: DESTINATION_TYPES.PARKING,
        parkingLot: DESTINATION_TYPES.PARKING,
        parking: DESTINATION_TYPES.PARKING,
        infrastructure: DESTINATION_TYPES.INFRASTRUCTURE,
        ramp: DESTINATION_TYPES.INFRASTRUCTURE,
      }
      for (const key of Object.keys(weights)) {
        if (!types.has(categoryType[key])) weights[key] = 0
      }
    }
    return weights
  }

  // Waehlt ein Ziel nach Gewichten. filters: types, districtType, districtId,
  // kind, layer, excludeLaneIds, excludeInfrastructureIds, near, far, weights.
  pick(rng, filters = {}) {
    const random = typeof rng === 'function' ? rng : () => rng.next()
    const weights = this._resolveWeights(filters)
    const origin = filters.far && Number.isFinite(filters.far.x) ? filters.far : null
    const minDistance = filters.far?.minDistance ?? 0
    const pools = []
    let total = 0
    for (const [category, weight] of Object.entries(weights)) {
      if (!(weight > 0)) continue
      let entries = this._categoryEntries(category, filters)
      if (!entries.length) continue
      if (filters.near && Number.isFinite(filters.near.x)) {
        const radius = filters.near.radius ?? filters.near.maxDistance ?? 400
        const nearEntries = entries.filter(e => distance2D(category === 'district' ? e.centroid : (e.centroid || e), filters.near) <= radius)
        if (!nearEntries.length) continue
        entries = nearEntries
      }
      if (origin && minDistance > 0) {
        const farEntries = entries.filter(e => distance2D(category === 'district' ? e.centroid : (e.centroid || e), origin) >= minDistance)
        if (farEntries.length) entries = farEntries
      }
      pools.push({ category, weight, entries })
      total += weight
    }
    if (!pools.length || total <= 0) return null
    let r = random() * total
    let chosen = pools[pools.length - 1]
    for (const pool of pools) {
      if (r < pool.weight) { chosen = pool; break }
      r -= pool.weight
    }
    let entry = chosen.entries[Math.min(chosen.entries.length - 1, Math.floor(random() * chosen.entries.length))]
    // Parkplatzziele: bevorzugt nahe freie Parkplaetze (realistische Zielwahl,
    // kuerzere Fahrten und gleichmaessigere Nutzung der Parkhaeuser).
    const isParkingCategory = chosen.category === 'parkingGarage' || chosen.category === 'undergroundGarage' || chosen.category === 'parkingLot'
    const parkingOrigin = filters.origin && Number.isFinite(filters.origin.x) ? filters.origin : null
    if (isParkingCategory && parkingOrigin) {
      const spots = chosen.entries.filter(e => e.parkingSpotId)
      if (spots.length) {
        const scored = spots.map(e => {
          const c = e.centroid || e
          const y = Number.isFinite(e.bayY) ? e.bayY : 0
          const oy = Number.isFinite(parkingOrigin.y) ? parkingOrigin.y : 0
          return { e, score: Math.hypot(c.x - parkingOrigin.x, c.z - parkingOrigin.z) + Math.abs(y - oy) * 12 }
        }).sort((a, b) => a.score - b.score || (a.e.id < b.e.id ? -1 : 1))
        const k = Math.min(scored.length, 10)
        const idx = Math.min(k - 1, Math.floor(random() * random() * k))
        entry = scored[idx].e
      }
    }
    return this._makeDestination(chosen.category, entry, random, filters)
  }

  _makeDestination(category, entry, random, filters = {}) {
    const graph = this.graph
    if (category === 'roadPosition') {
      const info = graph.getLaneInfo(entry.laneId)
      const s = clamp(info.length * (0.18 + 0.62 * random()), 2, Math.max(2, info.length - 2))
      const point = sampleLaneInfo(info, s)
      return {
        id: 'dest-road-' + entry.laneId + '-' + Math.round(s * 10),
        type: DESTINATION_TYPES.ROAD_POSITION,
        subtype: 'street',
        label: 'Strassenposition',
        laneId: entry.laneId,
        s,
        x: point.x,
        z: point.z,
        layer: entry.layer,
        park: entry.deadEnd,
        deadEnd: entry.deadEnd,
        roadId: graph.getLane(entry.laneId).roadId,
        districtId: null,
        districtType: null,
        infrastructureId: null,
        kind: null,
      }
    }
    if (category === 'district') {
      const lanes = entry.lanes
      // Schwerpunkt nahe Viertelzentrum, aber alle Spuren bleiben erreichbar.
      const idx = Math.min(lanes.length - 1, Math.floor(Math.pow(random(), 1.35) * lanes.length))
      const rec = lanes[idx]
      const info = graph.getLaneInfo(rec.laneId)
      const s = clamp(info.length * (0.2 + 0.6 * random()), 2, Math.max(2, info.length - 2))
      const point = sampleLaneInfo(info, s)
      return {
        id: 'dest-district-' + entry.districtId + '-' + rec.laneId + '-' + Math.round(s * 10),
        type: DESTINATION_TYPES.DISTRICT,
        subtype: entry.type,
        label: entry.name,
        laneId: rec.laneId,
        s,
        x: point.x,
        z: point.z,
        layer: rec.layer,
        park: rec.deadEnd,
        deadEnd: rec.deadEnd,
        roadId: graph.getLane(rec.laneId).roadId,
        districtId: entry.districtId,
        districtType: entry.type,
        infrastructureId: null,
        kind: null,
      }
    }
    // Infrastruktur / Parken / Rampe
    const info = graph.getLaneInfo(entry.laneId)
    const isSpot = !!entry.parkingSpotId
    const jitter = isSpot ? 0 : (entry.park ? 8 : Math.min(14, info.length * 0.15))
    const s = isSpot ? clamp(entry.s, 3, Math.max(3, info.length - 3)) : clamp(entry.s + (random() - 0.5) * jitter, 3, Math.max(3, info.length - 3))
    const point = sampleLaneInfo(info, s)
    const isParking = PARKING_KINDS.includes(entry.facilityKind)
    return {
      id: isSpot ? 'dest-spot-' + entry.parkingSpotId : 'dest-infra-' + (entry.infrastructureId || entry.facilityKind) + '-' + Math.round(s * 10),
      type: isParking ? DESTINATION_TYPES.PARKING : DESTINATION_TYPES.INFRASTRUCTURE,
      subtype: entry.subtype,
      label: entry.label,
      laneId: entry.laneId,
      s,
      x: point.x,
      z: point.z,
      layer: entry.layer,
      park: entry.park,
      deadEnd: !!this.laneRecordById.get(entry.laneId)?.deadEnd,
      roadId: graph.getLane(entry.laneId).roadId,
      districtId: entry.districtId,
      districtType: entry.districtType,
      infrastructureId: entry.infrastructureId,
      kind: entry.facilityKind,
      layerChangeTarget: entry.layerChangeTarget,
      parkingSpotId: entry.parkingSpotId || null,
      garageId: entry.garageId || null,
      bayX: entry.bayX ?? null,
      bayY: entry.bayY ?? null,
      bayZ: entry.bayZ ?? null,
    }
  }

  // Waehlt ein Ziel, fuer das ab startLaneId tatsaechlich eine Route existiert.
  // Nicht erreichbare Kandidaten werden uebersprungen; danach systematische Suche.
  pickRoutable(rng, options = {}) {
    const router = options.router
    const startLaneId = options.startLaneId
    if (!router || !startLaneId) return null
    const random = typeof rng === 'function' ? rng : () => rng.next()
    const routeOptions = options.routeOptions || {}
    const tries = options.tries ?? 10
    const excluded = new Set(options.excludeLaneIds || [])
    excluded.add(startLaneId)
    const startInfo = this.graph.getLaneInfo(startLaneId)
    const origin = startInfo ? sampleLaneInfo(startInfo, startInfo.length * 0.5) : null
    const baseFilters = { ...options }
    delete baseFilters.router
    delete baseFilters.startLaneId
    delete baseFilters.routeOptions
    delete baseFilters.tries
    delete baseFilters.excludeLaneIds
    for (let i = 0; i < tries; i++) {
      const dest = this.pick(random, { ...baseFilters, excludeLaneIds: excluded, origin })
      if (!dest) break
      const route = router.findRoute(startLaneId, dest.laneId, routeOptions)
      if (route) return { destination: dest, route }
      excluded.add(dest.laneId)
    }
    // Systematische Suche ueber alle regulaeren Strassenspuren.
    for (const rec of this.roadPositionLanes) {
      if (excluded.has(rec.laneId)) continue
      const info = this.graph.getLaneInfo(rec.laneId)
      const s = clamp(info.length * 0.5, 2, Math.max(2, info.length - 2))
      const probe = { laneId: rec.laneId, s }
      const route = router.findRoute(startLaneId, probe.laneId, routeOptions)
      if (!route) { excluded.add(rec.laneId); continue }
      const point = sampleLaneInfo(info, s)
      return {
        destination: {
          id: 'dest-fallback-' + rec.laneId,
          type: DESTINATION_TYPES.ROAD_POSITION,
          subtype: 'street',
          label: 'Strassenposition',
          laneId: rec.laneId,
          s,
          x: point.x,
          z: point.z,
          layer: rec.layer,
          park: rec.deadEnd,
          deadEnd: rec.deadEnd,
          roadId: this.graph.getLane(rec.laneId).roadId,
          districtId: null,
          districtType: null,
          infrastructureId: null,
          kind: null,
        },
        route,
      }
    }
    return null
  }

  // Zufaellige Startspur (nicht intern, erreichbar, ausreichend lang).
  pickStartLane(rng, filters = {}) {
    const random = typeof rng === 'function' ? rng : () => rng.next()
    const list = this.graph.getSpawnableLaneIds()
    if (!list.length) return null
    const excluded = filters.excludeLaneIds instanceof Set ? filters.excludeLaneIds : new Set(filters.excludeLaneIds || [])
    let pool = list.filter(id => !excluded.has(id) && (filters.layer === undefined || this.graph.getLane(id).layer === filters.layer))
    if (!pool.length) pool = list
    return pool[Math.min(pool.length - 1, Math.floor(random() * pool.length))]
  }

  getStats() {
    const byDistrictType = {}
    let districtLanes = 0
    for (const d of this.districts) {
      byDistrictType[d.type] = (byDistrictType[d.type] || 0) + 1
      districtLanes += d.lanes.length
    }
    const byFacility = {}
    for (const i of this.infrastructure) byFacility[i.facilityKind] = (byFacility[i.facilityKind] || 0) + 1
    return {
      lanes: this.lanes.length,
      roadPositionLanes: this.roadPositionLanes.length,
      districts: this.districts.length,
      districtsByType: byDistrictType,
      districtLanes,
      infrastructure: this.infrastructure.length,
      infrastructureByKind: byFacility,
      parking: this.infrastructure.filter(i => i.park && PARKING_KINDS.includes(i.facilityKind)).length,
      garageTargets: this.infrastructure.filter(i => i.facilityKind === 'parkingGarage').length,
      undergroundTargets: this.infrastructure.filter(i => i.facilityKind === 'undergroundGarage').length,
      ramps: this.infrastructure.filter(i => i.facilityKind === 'ramp').length,
      layerTargets: this.infrastructure.filter(i => i.layer !== 0).length,
      parkingSpots: this.parkingSpots.length,
      parkingGarages: this.parkingGarages.length,
      weights: { ...this.weights },
    }
  }
}

export function createDestinationCatalog(options) {
  return new DestinationCatalog(options)
}
