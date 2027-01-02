// Reines Fahr-, Kollisions- und Kameramodell fuer den spielbaren Fahrmodus
// ("Selbst fahren") der organischen Stadtansicht. Ohne Three.js, DOM oder
// Spielmodule, damit das Modell in Node testbar bleibt.

export const DRIVE_TUNING = Object.freeze({
  maxSpeed: 37.5,            // m/s (~135 km/h)
  maxReverse: 8.5,           // m/s
  accel: 12.5,               // m/s^2
  reverseAccel: 6.5,         // m/s^2
  brake: 24,                 // m/s^2
  handbrakeDecel: 30,        // m/s^2
  drag: 0.045,               // 1/s Luftwiderstand
  rolling: 2.0,              // m/s^2 Roll- und Motorwiderstand beim Ausrollen
  steerMax: 0.6,             // rad maximaler Lenkeinschlag
  steerHighSpeedFactor: 0.4, // weniger Einschlag bei hohem Tempo
  steerRate: 3.4,            // rad/s Einschlaggeschwindigkeit
  steerReturn: 5.5,          // rad/s Rueckstellung
  wheelBase: 2.75,           // m Radstand
  maxLateralAccel: 12.5,     // m/s^2 Querbeschleunigung (begrenzt die Gierrate)
  grip: 8.5,                 // 1/s Quergriff
  handbrakeGrip: 1.3,        // 1/s Quergriff bei angezogener Handbremse
  bodyRadius: 1.15,          // m Kollisionsradius je Achse
  axleOffset: 1.25,          // m Abstand der beiden Kollisionskreise zur Mitte
  bounce: 0.22,              // Rueckprall beim Aufprall (Anteil der Geschwindigkeit)
})

const DRIVE_BUCKET_SPAN = 24 // m Kantenlaenge der Raumaufteilung fuer Kollisionen
const DRIVE_LIMIT_FACTOR = 0.66 // halbe nutzbare Breite relativ zur Kartengroesse

function clamp(value, min, max) {
  return value < min ? min : value > max ? max : value
}

function clamp01(value) {
  const n = Number(value)
  if (!Number.isFinite(n)) return 0
  return n < 0 ? 0 : n > 1 ? 1 : n
}

function approach(current, target, maxDelta) {
  if (current < target) return Math.min(target, current + maxDelta)
  if (current > target) return Math.max(target, current - maxDelta)
  return target
}

// ---------------------------------------------------------------------------
// Fahrzustand und Arcade-Fahrphysik
// ---------------------------------------------------------------------------
export function createDriveState(spawn = {}) {
  const x = Number.isFinite(spawn.x) ? spawn.x : 0
  const z = Number.isFinite(spawn.z) ? spawn.z : 0
  const heading = Number.isFinite(spawn.heading) ? spawn.heading : 0
  return {
    x,
    z,
    heading,
    vx: 0,
    vz: 0,
    speed: 0,      // Vorwaertsgeschwindigkeit in m/s (negativ = rueckwaerts)
    lateral: 0,    // Quergeschwindigkeit in m/s
    steer: 0,      // aktueller Lenkeinschlag in rad (positiv = rechts)
    yawRate: 0,
    odometer: 0,
    collisions: 0,
    spawn: {
      x,
      z,
      heading,
      laneId: spawn.laneId || null,
      roadId: spawn.roadId || null,
      roadName: spawn.roadName || null,
    },
  }
}

// Ein Zeitschritt: Eingaben sind Gas (0..1), Bremse/Rueckwaerts (0..1),
// Lenkung (-1 = links, +1 = rechts) und Handbremse. Die Position wird hier
// frei integriert; Kollisionen prueft resolveDriveMove.
export function stepDriveState(state, input, dt, tuning = DRIVE_TUNING) {
  const h = Math.max(0, Math.min(0.05, Number.isFinite(dt) ? dt : 0))
  if (!state || h <= 0) return state
  const throttle = clamp01(input?.throttle)
  const brake = clamp01(input?.brake)
  const steerIn = clamp(Number(input?.steer) || 0, -1, 1)
  const handbrake = !!input?.handbrake

  const fx = Math.sin(state.heading)
  const fz = Math.cos(state.heading)
  const rx = Math.cos(state.heading)
  const rz = -Math.sin(state.heading)
  let vF = state.vx * fx + state.vz * fz
  let vR = state.vx * rx + state.vz * rz

  // Lenkeinschlag: bei hohem Tempo kleiner, ohne Eingabe zurueck in die Mitte.
  const speedRatio = Math.min(1, Math.abs(vF) / tuning.maxSpeed)
  const limit = tuning.steerMax * (1 - tuning.steerHighSpeedFactor * speedRatio)
  const targetSteer = steerIn * limit
  state.steer = approach(state.steer, targetSteer, (steerIn === 0 ? tuning.steerReturn : tuning.steerRate) * h)

  // Antrieb, Bremse und Rueckwaertsgang.
  if (throttle > 0) {
    if (vF < -0.4) vF = Math.min(0, vF + tuning.brake * throttle * h)
    else vF += tuning.accel * throttle * (1 - Math.max(0, vF) / tuning.maxSpeed) * h
  }
  if (brake > 0) {
    if (vF > 0.4) vF = Math.max(0, vF - tuning.brake * brake * h)
    else vF = Math.max(-tuning.maxReverse, vF - tuning.reverseAccel * brake * h)
  }
  if (handbrake) vF = approach(vF, 0, tuning.handbrakeDecel * h)

  // Fahrwiderstand (Luftwiderstand und Rollwiderstand).
  vF *= Math.exp(-tuning.drag * h)
  if (throttle === 0 || handbrake) vF = approach(vF, 0, tuning.rolling * h)

  // Quergriff: Schraeglauf baut sich ab; mit Handbremse deutlich langsamer.
  vR *= Math.exp(-(handbrake ? tuning.handbrakeGrip : tuning.grip) * h)

  // Gierrate aus Radstand und Lenkwinkel (Fahrradmodell), begrenzt durch die
  // maximale Querbeschleunigung.
  const yawTarget = (vF / tuning.wheelBase) * Math.tan(state.steer)
  const yawLimit = tuning.maxLateralAccel / Math.max(3, Math.abs(vF))
  state.yawRate = clamp(yawTarget, -yawLimit, yawLimit)
  state.heading += state.yawRate * h

  // Geschwindigkeit in Weltkoordinaten zusammensetzen und Position integrieren.
  state.vx = fx * vF + rx * vR
  state.vz = fz * vF + rz * vR
  state.speed = vF
  state.lateral = vR
  state.x += state.vx * h
  state.z += state.vz * h
  state.odometer += Math.hypot(state.vx, state.vz) * h
  return state
}

// ---------------------------------------------------------------------------
// Kollisionsindex (Gebaeude, Parkhaeuser) mit Raumaufteilung
// ---------------------------------------------------------------------------
function polygonBounds(points) {
  let minX = Infinity
  let maxX = -Infinity
  let minZ = Infinity
  let maxZ = -Infinity
  for (const p of points) {
    if (!p || !Number.isFinite(p.x) || !Number.isFinite(p.z)) continue
    if (p.x < minX) minX = p.x
    if (p.x > maxX) maxX = p.x
    if (p.z < minZ) minZ = p.z
    if (p.z > maxZ) maxZ = p.z
  }
  return { minX, maxX, minZ, maxZ }
}

function addCollider(index, points, kind, id) {
  if (!Array.isArray(points) || points.length < 3) return
  const clean = []
  for (const p of points) {
    if (p && Number.isFinite(p.x) && Number.isFinite(p.z)) clean.push({ x: p.x, z: p.z })
  }
  if (clean.length < 3) return
  const b = polygonBounds(clean)
  if (!Number.isFinite(b.minX) || b.maxX < b.minX) return
  index.colliders.push({ kind, id: id || null, points: clean, minX: b.minX, maxX: b.maxX, minZ: b.minZ, maxZ: b.maxZ })
}

// Baut aus einer erzeugten Stadt einen kompakten Kollisionsindex. Gebaeude
// und Parkhaus-Grundrisse sind Hindernisse; die Raumaufteilung (Buckets)
// liefert Kandidaten in konstanter Zeit.
export function createDriveColliderIndex(city, options = {}) {
  const span = Number.isFinite(options.span) && options.span > 0 ? options.span : DRIVE_BUCKET_SPAN
  const index = { span, buckets: new Map(), colliders: [], bounds: null, count: 0 }
  for (const b of city?.buildings || []) addCollider(index, b?.footprint, 'building', b?.id)
  for (const g of city?.parkingGarages || []) {
    if (Array.isArray(g?.footprint) && g.footprint.length >= 3) {
      addCollider(index, g.footprint, 'garage', g?.id)
    } else if (g?.center && g.width > 0 && g.depth > 0) {
      const hw = g.width / 2
      const hd = g.depth / 2
      addCollider(index, [
        { x: g.center.x - hw, z: g.center.z - hd },
        { x: g.center.x + hw, z: g.center.z - hd },
        { x: g.center.x + hw, z: g.center.z + hd },
        { x: g.center.x - hw, z: g.center.z + hd },
      ], 'garage', g?.id)
    }
  }
  for (let i = 0; i < index.colliders.length; i++) {
    const c = index.colliders[i]
    const x0 = Math.floor(c.minX / span)
    const x1 = Math.floor(c.maxX / span)
    const z0 = Math.floor(c.minZ / span)
    const z1 = Math.floor(c.maxZ / span)
    for (let ix = x0; ix <= x1; ix++) {
      for (let iz = z0; iz <= z1; iz++) {
        const key = ix + ':' + iz
        let list = index.buckets.get(key)
        if (!list) { list = []; index.buckets.set(key, list) }
        list.push(i)
      }
    }
  }
  index.count = index.colliders.length
  const center = city?.layout?.center || { x: 0, z: 0 }
  const mapSize = Number.isFinite(city?.params?.mapSize) ? city.params.mapSize : 1500
  const limit = mapSize * DRIVE_LIMIT_FACTOR
  index.bounds = {
    center: { x: center.x, z: center.z },
    limit,
    minX: center.x - limit,
    maxX: center.x + limit,
    minZ: center.z - limit,
    maxZ: center.z + limit,
  }
  return index
}

function pointInPolygon(x, z, pts) {
  let inside = false
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
    const xi = pts[i].x
    const zi = pts[i].z
    const xj = pts[j].x
    const zj = pts[j].z
    if (((zi > z) !== (zj > z)) && (x < (xj - xi) * (z - zi) / (zj - zi) + xi)) inside = !inside
  }
  return inside
}

function pointSegmentDistSq(px, pz, ax, az, bx, bz) {
  const dx = bx - ax
  const dz = bz - az
  const len2 = dx * dx + dz * dz
  const t = len2 > 1e-9 ? clamp(((px - ax) * dx + (pz - az) * dz) / len2, 0, 1) : 0
  const cx = ax + dx * t
  const cz = az + dz * t
  return (px - cx) * (px - cx) + (pz - cz) * (pz - cz)
}

function circleHitsPolygon(x, z, radius, c) {
  if (x + radius < c.minX || x - radius > c.maxX || z + radius < c.minZ || z - radius > c.maxZ) return false
  if (pointInPolygon(x, z, c.points)) return true
  const r2 = radius * radius
  for (let i = 0, j = c.points.length - 1; i < c.points.length; j = i++) {
    if (pointSegmentDistSq(x, z, c.points[j].x, c.points[j].z, c.points[i].x, c.points[i].z) < r2) return true
  }
  return false
}

// Prueft einen Kreis (Fahrzeugachse) gegen alle Hindernisse. Liefert das
// getroffene Hindernis oder null.
export function testDriveCollision(index, x, z, radius = 0) {
  if (!index || !index.buckets) return null
  const span = index.span
  const r = Math.max(0, Number(radius) || 0)
  const x0 = Math.floor((x - r) / span)
  const x1 = Math.floor((x + r) / span)
  const z0 = Math.floor((z - r) / span)
  const z1 = Math.floor((z + r) / span)
  for (let ix = x0; ix <= x1; ix++) {
    for (let iz = z0; iz <= z1; iz++) {
      const list = index.buckets.get(ix + ':' + iz)
      if (!list) continue
      for (const ci of list) {
        const c = index.colliders[ci]
        if (circleHitsPolygon(x, z, r, c)) return c
      }
    }
  }
  return null
}

// Bewegt den Fahrzeugzustand von previous nach next und loest Kollisionen
// auf: Gleiten entlang der Hindernisachse, begrenzter Rueckprall, Weltgrenze.
export function resolveDriveMove(index, previous, next, state, tuning = DRIVE_TUNING) {
  if (!state) return { blocked: false, hitBounds: false }
  const wantX = Number.isFinite(next?.x) ? next.x : state.x
  const wantZ = Number.isFinite(next?.z) ? next.z : state.z
  const startX = Number.isFinite(previous?.x) ? previous.x : state.x
  const startZ = Number.isFinite(previous?.z) ? previous.z : state.z
  if (!index || !index.buckets || !index.bounds) {
    state.x = wantX
    state.z = wantZ
    return { blocked: false, hitBounds: false }
  }
  const b = index.bounds
  let nx = clamp(wantX, b.minX, b.maxX)
  let nz = clamp(wantZ, b.minZ, b.maxZ)
  const hitBoundsX = nx !== wantX
  const hitBoundsZ = nz !== wantZ
  const offX = Math.sin(state.heading) * tuning.axleOffset
  const offZ = Math.cos(state.heading) * tuning.axleOffset
  const bodyBlocked = (x, z) => {
    if (testDriveCollision(index, x + offX, z + offZ, tuning.bodyRadius)) return true
    if (testDriveCollision(index, x - offX, z - offZ, tuning.bodyRadius)) return true
    return false
  }
  let hitCollider = false
  let finalX = nx
  let finalZ = nz
  if (bodyBlocked(nx, nz)) {
    hitCollider = true
    const startFree = !bodyBlocked(startX, startZ)
    if (nx !== startX && startFree && !bodyBlocked(nx, startZ)) {
      finalX = nx
      finalZ = startZ
    } else if (nz !== startZ && startFree && !bodyBlocked(startX, nz)) {
      finalX = startX
      finalZ = nz
    } else {
      finalX = startX
      finalZ = startZ
    }
  }
  state.x = finalX
  state.z = finalZ
  if (hitBoundsX) state.vx = 0
  if (hitBoundsZ) state.vz = 0
  if (hitBoundsX || hitBoundsZ) {
    const fx = Math.sin(state.heading)
    const fz = Math.cos(state.heading)
    state.speed = state.vx * fx + state.vz * fz
    state.lateral = state.vx * Math.cos(state.heading) - state.vz * Math.sin(state.heading)
  }
  if (hitCollider) {
    state.collisions++
    state.vx = -state.vx * tuning.bounce
    state.vz = -state.vz * tuning.bounce
    state.speed = -state.speed * tuning.bounce
    state.lateral *= tuning.bounce
  }
  return { blocked: hitCollider || hitBoundsX || hitBoundsZ, hitBounds: hitBoundsX || hitBoundsZ, hitCollider }
}

// ---------------------------------------------------------------------------
// Spawn-Suche: gerade, befahrene Spur auf Ebene 0 moeglichst nahe der Mitte
// ---------------------------------------------------------------------------
export function findDriveSpawn(city, options = {}) {
  const center = city?.layout?.center || { x: 0, z: 0 }
  const lanes = typeof city?.network?.getAllLanes === 'function' ? city.network.getAllLanes() : []
  const roads = typeof city?.network?.getAllRoads === 'function' ? city.network.getAllRoads() : []
  const roadNames = new Map()
  for (const r of roads) if (r && r.id) roadNames.set(r.id, r.name || null)
  const minLength = Number.isFinite(options.minLength) ? options.minLength : 24
  const preferredSpeed = Number.isFinite(options.preferredSpeed) ? options.preferredSpeed : 50
  let best = null
  for (const lane of lanes) {
    if (!lane || (lane.layer ?? 0) !== 0 || lane.isInternal) continue
    if (lane.type !== 'straight') continue
    const pts = Array.isArray(lane.polyline) && lane.polyline.length >= 2
      ? lane.polyline
      : (lane.start && lane.end ? [lane.start, lane.end] : null)
    if (!pts) continue
    let total = 0
    for (let i = 0; i < pts.length - 1; i++) {
      const a = pts[i]
      const b = pts[i + 1]
      if (!a || !b) continue
      total += Math.hypot(b.x - a.x, b.z - a.z)
    }
    if (total < minLength) continue
    const half = total / 2
    let acc = 0
    let midX = pts[0].x
    let midZ = pts[0].z
    let dirX = 0
    let dirZ = 1
    for (let i = 0; i < pts.length - 1; i++) {
      const a = pts[i]
      const b = pts[i + 1]
      if (!a || !b) continue
      const seg = Math.hypot(b.x - a.x, b.z - a.z)
      if (seg <= 1e-6) continue
      if (acc + seg >= half) {
        const t = (half - acc) / seg
        midX = a.x + (b.x - a.x) * t
        midZ = a.z + (b.z - a.z) * t
        dirX = (b.x - a.x) / seg
        dirZ = (b.z - a.z) / seg
        break
      }
      acc += seg
    }
    const distToCenter = Math.hypot(midX - center.x, midZ - center.z)
    const score = distToCenter - ((lane.speedLimit || 0) >= preferredSpeed ? 40 : 0)
    if (!best || score < best.score) {
      best = {
        score,
        x: midX,
        z: midZ,
        heading: Math.atan2(dirX, dirZ),
        laneId: lane.id || null,
        roadId: lane.roadId || null,
        roadName: lane.roadId ? (roadNames.get(lane.roadId) || null) : null,
      }
    }
  }
  if (!best) {
    return { x: center.x, z: center.z, heading: 0, laneId: null, roadId: null, roadName: null }
  }
  return { x: best.x, z: best.z, heading: best.heading, laneId: best.laneId, roadId: best.roadId, roadName: best.roadName }
}

// ---------------------------------------------------------------------------
// Verfolgerkamera: hinter dem Fahrzeug, Blick leicht voraus
// ---------------------------------------------------------------------------
export function driveCameraPose(state, options = {}) {
  const speed = Math.max(0, Number(state?.speed) || 0)
  const heading = Number(state?.heading) || 0
  const fx = Math.sin(heading)
  const fz = Math.cos(heading)
  const distance = (Number.isFinite(options.distance) ? options.distance : 15.5) + speed * 0.16
  const height = (Number.isFinite(options.height) ? options.height : 7.2) + speed * 0.035
  const lookAhead = (Number.isFinite(options.lookAhead) ? options.lookAhead : 6) + speed * 0.14
  const baseFov = Number.isFinite(options.baseFov) ? options.baseFov : 60
  const maxFov = Number.isFinite(options.maxFov) ? options.maxFov : 78
  return {
    position: {
      x: (state?.x || 0) - fx * distance,
      y: (Number.isFinite(options.baseHeight) ? options.baseHeight : 1.4) + height,
      z: (state?.z || 0) - fz * distance,
    },
    target: {
      x: (state?.x || 0) + fx * lookAhead,
      y: 1.1,
      z: (state?.z || 0) + fz * lookAhead,
    },
    fov: Math.min(maxFov, baseFov + speed * 0.3),
    distance,
    height,
    lookAhead,
  }
}
