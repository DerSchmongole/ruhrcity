// ParkingManager: verwaltet Parkplaetze mehrerer Parkhaeuser und Tiefgaragen.
// Jeder Parkplatz hat eine eindeutige ID, Position, Ebene, Groesse, Status
// (frei/reserviert/belegt) und Parkhauszuordnung. Eine Reservierung ist
// exklusiv: zwei Fahrzeuge koennen denselben Platz nie gleichzeitig
// reservieren oder belegen. Reine Datenlogik ohne Three.js/DOM.

function asSpotList(input) {
  if (!input) return []
  if (Array.isArray(input)) return input
  if (Array.isArray(input.spots)) return input.spots
  if (input.network?.parking?.spots) return input.network.parking.spots
  if (Array.isArray(input.parkingSpots)) return input.parkingSpots
  if (Array.isArray(input.parking?.spots)) return input.parking.spots
  return []
}

function asGarageList(input) {
  if (!input) return []
  if (Array.isArray(input.garages)) return input.garages
  if (input.network?.parking?.garages) return input.network.parking.garages
  if (Array.isArray(input.parkingGarages)) return input.parkingGarages
  if (Array.isArray(input.parking?.garages)) return input.parking.garages
  return []
}

export class ParkingManager {
  constructor(input = {}) {
    this._spots = new Map()
    this._byGarage = new Map()
    this._byVehicle = new Map()
    this._garages = new Map()
    const garages = asGarageList(input)
    for (const g of garages) {
      if (g && g.id) this._garages.set(g.id, { id: g.id, kind: g.kind || 'parkingGarage', name: g.name || g.id, levels: Array.isArray(g.levels) ? [...g.levels] : [] })
    }
    const spots = asSpotList(input)
    for (const spot of spots) this.addSpot(spot)
  }

  addSpot(spot) {
    if (!spot || typeof spot.id !== 'string' || !spot.id.trim()) throw new Error('ParkingManager: Parkplatz-ID erforderlich')
    if (this._spots.has(spot.id)) throw new Error('ParkingManager: Parkplatz-ID doppelt: ' + spot.id)
    if (typeof spot.garageId !== 'string' || !spot.garageId.trim()) throw new Error('ParkingManager: Parkhauszuordnung fehlt fuer ' + spot.id)
    if (!Number.isInteger(spot.layer)) throw new Error('ParkingManager: Ebene fehlt fuer ' + spot.id)
    if (!Number.isFinite(spot.x) || !Number.isFinite(spot.z)) throw new Error('ParkingManager: Position fehlt fuer ' + spot.id)
    const width = Number.isFinite(spot.width) ? spot.width : (spot.size?.width ?? 2.5)
    const length = Number.isFinite(spot.length) ? spot.length : (spot.size?.length ?? 5.0)
    if (!(width > 0) || !(length > 0)) throw new Error('ParkingManager: ungueltige Groesse fuer ' + spot.id)
    const entry = {
      ...spot,
      size: { width, length, depth: spot.size?.depth ?? spot.bayOffset ?? 0 },
      width,
      length,
      status: 'free',
      occupied: false,
      reserved: false,
      reservedBy: null,
      occupiedBy: null,
      reservedAt: null,
      occupiedAt: null,
    }
    this._spots.set(entry.id, entry)
    if (!this._byGarage.has(entry.garageId)) this._byGarage.set(entry.garageId, new Set())
    this._byGarage.get(entry.garageId).add(entry.id)
    return entry
  }

  getSpot(spotId) { return this._spots.get(spotId) || null }
  hasSpot(spotId) { return this._spots.has(spotId) }
  getGarageIds() { return [...this._byGarage.keys()].sort() }
  getLevels(garageId = null) {
    const out = new Set()
    for (const spot of this._spots.values()) {
      if (garageId !== null && spot.garageId !== garageId) continue
      out.add(spot.layer)
    }
    return [...out].sort((a, b) => a - b)
  }

  getSpots(filters = {}) {
    const out = []
    for (const spot of this._spots.values()) {
      if (filters.garageId !== undefined && spot.garageId !== filters.garageId) continue
      if (filters.layer !== undefined && spot.layer !== filters.layer) continue
      if (filters.level !== undefined && spot.layer !== filters.level) continue
      if (filters.kind !== undefined && spot.garageKind !== filters.kind) continue
      if (filters.status !== undefined && spot.status !== filters.status) continue
      out.push(spot)
    }
    out.sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0))
    return out
  }

  getFreeSpots(filters = {}) {
    return this.getSpots(filters).filter(s => s.status === 'free' && !s.reserved && !s.occupied)
  }

  isFree(spotId) {
    const s = this._spots.get(spotId)
    return !!s && s.status === 'free' && !s.reserved && !s.occupied
  }

  isReservedBy(spotId, vehicleId) {
    const s = this._spots.get(spotId)
    return !!s && s.reservedBy === vehicleId && (s.status === 'reserved' || s.status === 'occupied')
  }

  getSpotForVehicle(vehicleId) {
    const id = this._byVehicle.get(vehicleId)
    return id ? this._spots.get(id) || null : null
  }

  reserve(spotId, vehicleId, time = 0) {
    const spot = this._spots.get(spotId)
    if (!spot) return { ok: false, reason: 'notFound', spot: null }
    if (typeof vehicleId !== 'string' || !vehicleId) return { ok: false, reason: 'invalidVehicle', spot }
    if (spot.reservedBy === vehicleId || spot.occupiedBy === vehicleId) {
      if (spot.occupiedBy === vehicleId) return { ok: false, reason: 'occupied', spot }
      return { ok: true, alreadyReserved: true, spot }
    }
    if (spot.occupied || spot.status === 'occupied') return { ok: false, reason: 'occupied', reservedBy: spot.occupiedBy, spot }
    if (spot.reserved || spot.status === 'reserved') return { ok: false, reason: 'reserved', reservedBy: spot.reservedBy, spot }
    // Ein Fahrzeug besitzt hoechstens einen Platz: auch ein zuvor belegter
    // Platz wird beim Wechsel freigegeben, damit kein verwaister Status bleibt.
    const previousId = this._byVehicle.get(vehicleId)
    if (previousId && previousId !== spotId) {
      const prev = this._spots.get(previousId)
      if (prev && (prev.reservedBy === vehicleId || prev.occupiedBy === vehicleId)) this.release(previousId, vehicleId, time)
    }
    spot.status = 'reserved'
    spot.reserved = true
    spot.reservedBy = vehicleId
    spot.reservedAt = time
    this._byVehicle.set(vehicleId, spotId)
    return { ok: true, spot }
  }

  occupy(spotId, vehicleId, time = 0) {
    const spot = this._spots.get(spotId)
    if (!spot) return { ok: false, reason: 'notFound', spot: null }
    if (typeof vehicleId !== 'string' || !vehicleId) return { ok: false, reason: 'invalidVehicle', spot }
    if (spot.occupiedBy === vehicleId) return { ok: true, alreadyOccupied: true, spot }
    if (spot.occupied || spot.status === 'occupied') return { ok: false, reason: 'occupied', reservedBy: spot.occupiedBy, spot }
    if (spot.reserved && spot.reservedBy !== vehicleId) return { ok: false, reason: 'reserved', reservedBy: spot.reservedBy, spot }
    const previousId = this._byVehicle.get(vehicleId)
    if (previousId && previousId !== spotId) {
      const prev = this._spots.get(previousId)
      if (prev && (prev.reservedBy === vehicleId || prev.occupiedBy === vehicleId)) this.release(previousId, vehicleId, time)
    }
    spot.status = 'occupied'
    spot.occupied = true
    spot.reserved = true
    spot.reservedBy = vehicleId
    spot.occupiedBy = vehicleId
    spot.occupiedAt = time
    if (spot.reservedAt === null) spot.reservedAt = time
    this._byVehicle.set(vehicleId, spotId)
    return { ok: true, spot }
  }

  release(spotId, vehicleId = null, time = 0) {
    const spot = this._spots.get(spotId)
    if (!spot) return { ok: false, reason: 'notFound', spot: null }
    if (vehicleId !== null && spot.reservedBy !== vehicleId && spot.occupiedBy !== vehicleId) {
      return { ok: false, reason: 'notOwner', spot }
    }
    const wasOccupied = spot.occupied
    const previousOwner = spot.occupiedBy || spot.reservedBy
    spot.status = 'free'
    spot.occupied = false
    spot.reserved = false
    spot.reservedBy = null
    spot.occupiedBy = null
    spot.reservedAt = null
    spot.occupiedAt = null
    if (previousOwner && this._byVehicle.get(previousOwner) === spotId) this._byVehicle.delete(previousOwner)
    return { ok: true, released: wasOccupied ? 'occupied' : 'reserved', previousOwner, spot, time }
  }

  releaseByVehicle(vehicleId, time = 0) {
    const spotId = this._byVehicle.get(vehicleId)
    if (!spotId) return { ok: false, reason: 'noSpot', spot: null }
    return this.release(spotId, vehicleId, time)
  }

  // Waehlt deterministisch den naechsten freien Parkplatz (3D-naeher bei
  // gleicher Ebene bevorzugt) und reserviert ihn fuer vehicleId.
  reserveNear(vehicleId, from, filters = {}, time = 0) {
    const candidates = this.getFreeSpots(filters)
    if (!candidates.length) return { ok: false, reason: 'noFreeSpot', spot: null }
    const fx = Number.isFinite(from?.x) ? from.x : 0
    const fy = Number.isFinite(from?.y) ? from.y : null
    const fz = Number.isFinite(from?.z) ? from.z : 0
    const layer = Number.isInteger(filters.layer) ? filters.layer : (Number.isInteger(from?.layer) ? from.layer : null)
    let best = null
    let bestScore = Infinity
    for (const spot of candidates) {
      const planar = Math.hypot(spot.x - fx, spot.z - fz)
      let score = planar
      if (fy !== null && Number.isFinite(spot.y)) score += Math.abs(spot.y - fy) * 2.0
      if (layer !== null && spot.layer !== layer) score += 60 + Math.abs(spot.layer - layer) * 20
      if (score < bestScore - 1e-9 || (Math.abs(score - bestScore) <= 1e-9 && best && spot.id < best.id)) {
        bestScore = score
        best = spot
      }
    }
    if (!best) return { ok: false, reason: 'noFreeSpot', spot: null }
    const res = this.reserve(best.id, vehicleId, time)
    return res.ok ? { ...res, score: bestScore } : res
  }

  getStats() {
    const byGarage = {}
    const byLayer = {}
    const byGarageAndLayer = {}
    let free = 0
    let reserved = 0
    let occupied = 0
    for (const spot of this._spots.values()) {
      if (spot.status === 'free') free++
      else if (spot.status === 'reserved') reserved++
      else if (spot.status === 'occupied') occupied++
      if (!byGarage[spot.garageId]) byGarage[spot.garageId] = { total: 0, free: 0, reserved: 0, occupied: 0 }
      if (!byLayer[spot.layer]) byLayer[spot.layer] = { total: 0, free: 0, reserved: 0, occupied: 0 }
      const key = spot.garageId + ':' + spot.layer
      if (!byGarageAndLayer[key]) byGarageAndLayer[key] = { total: 0, free: 0, reserved: 0, occupied: 0 }
      for (const bucket of [byGarage[spot.garageId], byLayer[spot.layer], byGarageAndLayer[key]]) {
        bucket.total++
        if (spot.status === 'free') bucket.free++
        else if (spot.status === 'reserved') bucket.reserved++
        else if (spot.status === 'occupied') bucket.occupied++
      }
    }
    return {
      total: this._spots.size,
      free,
      reserved,
      occupied,
      garages: this._byGarage.size,
      garageIds: this.getGarageIds(),
      layers: this.getLevels(),
      byGarage,
      byLayer,
      byGarageAndLayer,
      activeReservations: this._byVehicle.size,
    }
  }

  getAllSpots() { return this.getSpots() }

  toJSON() {
    return {
      kind: 'parking-manager',
      version: 1,
      spots: this.getSpots().map(s => ({
        id: s.id, garageId: s.garageId, garageKind: s.garageKind, layer: s.layer, x: s.x, y: s.y, z: s.z,
        width: s.width, length: s.length, status: s.status, reserved: s.reserved, occupied: s.occupied,
        reservedBy: s.reservedBy, occupiedBy: s.occupiedBy,
      })),
      stats: this.getStats(),
    }
  }
}

export function createParkingManager(input) {
  return new ParkingManager(input)
}
