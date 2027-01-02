// Phase 2B-1: Makroform als eine gemeinsame, organisch geformte Stadtkontur.
// Die sechs Makroformen sind unterschiedliche Wachstumsregeln: Zentren und
// Aussenviertel werden als ueberlappende Wachstumszonen angeordnet. Aus ihnen
// entsteht genau eine zusammenhaengende Stadtkontur statt getrennter Inseln.
// Reine Geometrie- und Datenlogik, deterministisch ueber Seed-Unterfunktionen.
import {
  TAU,
  clamp,
  convexHull,
  polygonArea,
  polygonCentroid,
  polygonSignedArea,
  polygonsOverlap,
  polygonDistance,
  pointInPolygon,
  segmentsIntersect,
  dist,
} from './geometry.js'
import { deriveSeed } from './city-parameters.js'
import { createRng } from '../core/rng.js'

function mkRng(seed) {
  const r = createRng(seed)
  return () => r.next()
}

export const MACRO_FORM_TYPES = Object.freeze([
  { key: 'polycentric', label: 'Polyzentrische Stadt' },
  { key: 'linear', label: 'Lineare Stadt' },
  { key: 'oldCore', label: 'Alter Stadtkern mit Erweiterungen' },
  { key: 'gardenCity', label: 'Durchgrünte Gartenstadt' },
  { key: 'linearPolycentric', label: 'Lineare Mehrkernstadt' },
  { key: 'coreWithSatellites', label: 'Kernstadt mit Satelliten' },
])

const VARIANT_MACRO_WEIGHTS = {
  metropolis: { polycentric: 0.30, linearPolycentric: 0.18, coreWithSatellites: 0.18, oldCore: 0.16, linear: 0.10, gardenCity: 0.08 },
  gardenCity: { gardenCity: 0.52, polycentric: 0.16, oldCore: 0.12, linear: 0.10, coreWithSatellites: 0.06, linearPolycentric: 0.04 },
  industryHub: { linear: 0.30, linearPolycentric: 0.24, coreWithSatellites: 0.16, polycentric: 0.12, oldCore: 0.10, gardenCity: 0.08 },
  default: { polycentric: 0.20, linear: 0.18, oldCore: 0.17, gardenCity: 0.16, linearPolycentric: 0.15, coreWithSatellites: 0.14 },
}

// Jede Makroform besitzt eine eigene Wachstumsregel. Die Regeln unterscheiden
// sich in Zentrenanordnung, Achsen, Lappenbreite und Konturmodulation.
const MACRO_GROWTH_RULES = Object.freeze({
  polycentric: {
    key: 'polycentric-overlap',
    label: 'Mehrkernige Überlappungszonen mit Dreiecksverflechtung',
    overlap: 0.62,
    irregularity: 0.13,
    contourBays: 2,
    aspectBias: 1.0,
  },
  linear: {
    key: 'linear-chain',
    label: 'Langgestreckte Achse mit überlappenden Kettenzonen und beidseitigen Lappen',
    overlap: 0.62,
    irregularity: 0.13,
    contourBays: 3,
    aspectBias: 1.25,
  },
  oldCore: {
    key: 'old-core-arms',
    label: 'Kompakter historischer Kern mit asymmetrischen, überlappenden Erweiterungsarmen',
    overlap: 0.60,
    irregularity: 0.17,
    contourBays: 3,
    aspectBias: 1.05,
  },
  gardenCity: {
    key: 'garden-lobes',
    label: 'Durchgrünte Gartenlappen mit breiten Überlappungen und grünen Buchten',
    overlap: 0.68,
    irregularity: 0.15,
    contourBays: 4,
    aspectBias: 1.0,
  },
  linearPolycentric: {
    key: 'linear-two-core',
    label: 'Langgestreckte Doppelkernachse mit verbindender Mitte und wechselseitigen Lappen',
    overlap: 0.64,
    irregularity: 0.13,
    contourBays: 3,
    aspectBias: 1.2,
  },
  coreWithSatellites: {
    key: 'core-connected-outer',
    label: 'Starker Kern mit überlappenden Außenvierteln entlang verbundener Wachstumsachsen',
    overlap: 0.66,
    irregularity: 0.14,
    contourBays: 3,
    aspectBias: 1.0,
  },
})

export function chooseMacroType(seed, variantKey) {
  const weights = VARIANT_MACRO_WEIGHTS[variantKey] || VARIANT_MACRO_WEIGHTS.default
  const rng = mkRng(deriveSeed(seed, 'macro-form'))
  const entries = Object.entries(weights)
  const total = entries.reduce((s, [, w]) => s + w, 0)
  let roll = rng() * total
  for (const [key, w] of entries) {
    roll -= w
    if (roll <= 0) return key
  }
  return entries[entries.length - 1][0]
}

function normalizeAngle(angle) {
  let a = angle % TAU
  if (a < 0) a += TAU
  return a
}

function ellipseExtent(rx, rz, angle) {
  return Math.sqrt((rx * Math.cos(angle)) ** 2 + (rz * Math.sin(angle)) ** 2)
}

function makeZone(id, role, center, rx, rz, rot, extra, seed) {
  return {
    id,
    role,
    coreId: extra.coreId ?? null,
    coreRank: extra.coreRank ?? null,
    center: { ...center },
    rx,
    rz,
    rot,
    irregularity: extra.irregularity ?? 0.14,
    growthAngle: extra.growthAngle ?? rot,
    shapeSeed: extra.shapeSeed,
    weight: extra.weight ?? (role === 'core' ? 1.25 : 1.0),
    ellipse: null,
    polygon: null,
  }
}

// Punktwolke einer Wachstumszone (Ellipse mit leichter organischer Modulation).
// Sie dient der Konturberechnung, der Ueberlappungspruefung und der Darstellung.
function buildZoneOutline(zone, steps = 24) {
  const rng = mkRng(deriveSeed(zone.shapeSeed ?? 1, 'zone-outline'))
  const p1 = rng() * TAU
  const p2 = rng() * TAU
  const cosR = Math.cos(zone.rot)
  const sinR = Math.sin(zone.rot)
  const pts = []
  for (let i = 0; i < steps; i++) {
    const a = (i / steps) * TAU
    const mod = 1 + zone.irregularity * (
      0.26 * Math.sin(2 * a + p1) +
      0.18 * Math.sin(3 * a + p2)
    )
    const lx = Math.cos(a) * zone.rx * mod
    const lz = Math.sin(a) * zone.rz * mod
    pts.push({
      x: zone.center.x + lx * cosR - lz * sinR,
      z: zone.center.z + lx * sinR + lz * cosR,
    })
  }
  if (polygonSignedArea(pts) < 0) pts.reverse()
  return pts
}

function refreshZoneGeometry(zone) {
  zone.ellipse = buildZoneOutline(zone, 24)
  return zone.ellipse
}

function rayZoneExit(origin, dir, zone) {
  const cosR = Math.cos(zone.rot)
  const sinR = Math.sin(zone.rot)
  const dx = origin.x - zone.center.x
  const dz = origin.z - zone.center.z
  const ox = dx * cosR + dz * sinR
  const oz = -dx * sinR + dz * cosR
  const ux = dir.x * cosR + dir.z * sinR
  const uz = -dir.x * sinR + dir.z * cosR
  const rx2 = zone.rx * zone.rx
  const rz2 = zone.rz * zone.rz
  const A = (ux * ux) / rx2 + (uz * uz) / rz2
  if (A <= 1e-12) return -1
  const B = 2 * ((ox * ux) / rx2 + (oz * uz) / rz2)
  const C = (ox * ox) / rx2 + (oz * oz) / rz2 - 1
  const disc = B * B - 4 * A * C
  if (disc < 0) return -1
  const root = Math.sqrt(disc)
  const t1 = (-B - root) / (2 * A)
  const t2 = (-B + root) / (2 * A)
  return Math.max(t1, t2)
}

function zoneOverlapPair(a, b) {
  if (!a.ellipse) refreshZoneGeometry(a)
  if (!b.ellipse) refreshZoneGeometry(b)
  return polygonsOverlap(a.ellipse, b.ellipse)
}

function armDirections(base, arms, rng) {
  const dirs = []
  for (let k = 0; k < arms; k++) dirs.push(normalizeAngle(base + (k / arms) * TAU + (rng() - 0.5) * 0.5))
  return dirs
}

function armSlots(count, arms) {
  const groups = []
  for (let k = 0; k < arms; k++) {
    const n = Math.floor(count / arms) + (k < (count % arms) ? 1 : 0)
    for (let j = 0; j < n; j++) groups.push({ arm: k, slot: j, slots: n })
  }
  return groups
}

function armScaleSet(count, rng) {
  const scales = []
  for (let k = 0; k < count; k++) scales.push(k === 0 ? 1.10 + 0.08 * rng() : k === 1 ? 0.78 + 0.07 * rng() : 0.93 + 0.09 * rng())
  for (let i = scales.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1))
    const tmp = scales[i]; scales[i] = scales[j]; scales[j] = tmp
  }
  return scales
}

// Ueberlappende Platzierung: Abstand deutlich kleiner als die Summe der
// Zonenradien. So wachsen Zentren und Aussenviertel ineinander statt getrennt
// nebeneinander zu stehen.
function armPlacement(parent, armAngle, rx, rz, lateralFactor, overlapFactor = 0.62, mapSize = 1700) {
  const dir = { x: Math.cos(armAngle), z: Math.sin(armAngle) }
  const perp = { x: -dir.z, z: dir.x }
  const parentExtent = ellipseExtent(parent.rx, parent.rz, armAngle)
  const childExtent = ellipseExtent(rx, rz, armAngle + Math.PI)
  const baseDistance = (parentExtent + childExtent) * overlapFactor + mapSize * 0.004
  const perpExtent = ellipseExtent(rx, rz, armAngle + Math.PI / 2)
  const lateral = lateralFactor * perpExtent * 1.20
  return {
    center: {
      x: parent.center.x + dir.x * baseDistance + perp.x * lateral,
      z: parent.center.z + dir.z * baseDistance + perp.z * lateral,
    },
    dir,
  }
}

function buildPolycentric(seed, params, anchor, baseAngle, zoneLimit) {
  const rng = mkRng(deriveSeed(seed, 'macro:polycentric'))
  const mapSize = params.mapSize
  const zones = []
  let shapeSeed = 0
  const coreRx = mapSize * (0.160 + 0.035 * rng())
  const core = makeZone('zone-0', 'core', anchor, coreRx, coreRx * (0.86 + 0.20 * rng()), baseAngle + rng() * TAU, {
    coreId: 'core-0', coreRank: 0, growthAngle: baseAngle, irregularity: 0.12 + 0.05 * rng(), shapeSeed: shapeSeed++,
  }, seed)
  refreshZoneGeometry(core)
  zones.push(core)
  const count = Math.max(2, zoneLimit - 1)
  const sectorBase = baseAngle + rng() * TAU
  const armCount = 3
  const dirs = armDirections(sectorBase, armCount, rng)
  const armScales = armScaleSet(armCount, rng)
  const groups = armSlots(count, armCount)
  for (let i = 0; i < count; i++) {
    const grp = groups[i]
    const armAngle = dirs[grp.arm] + (rng() - 0.5) * 0.10
    const sc = armScales[grp.arm]
    const rx = mapSize * (0.105 + 0.068 * rng()) * sc
    const rz = rx * (0.82 + 0.30 * rng())
    const lateral = grp.slots === 1 ? 0 : (grp.slot - (grp.slots - 1) / 2) * 0.42
    rng() // historischer Abstands-Seedverbrauch bleibt fuer reproduzierbare Folgelage erhalten
    const placed = armPlacement(core, armAngle, rx, rz, lateral, 0.60, mapSize)
    const sat = makeZone('zone-' + zones.length, 'outer', placed.center, rx, rz, armAngle + (rng() - 0.5) * 0.7, {
      coreId: 'core-0', coreRank: null, growthAngle: armAngle, irregularity: 0.12 + 0.06 * rng(), shapeSeed: shapeSeed++,
    }, seed)
    refreshZoneGeometry(sat)
    zones.push(sat)
  }
  // Die beiden am weitesten auseinanderliegenden Aussenviertel werden zu
  // weiteren Zentren der polyzentrischen Stadt.
  const outer = zones.slice(1)
  let bestPair = [0, 1]
  let bestScore = -Infinity
  for (let i = 0; i < outer.length; i++) {
    for (let j = i + 1; j < outer.length; j++) {
      const sep = dist(outer[i].center, outer[j].center)
      const ai = Math.atan2(outer[i].center.z - core.center.z, outer[i].center.x - core.center.x)
      const aj = Math.atan2(outer[j].center.z - core.center.z, outer[j].center.x - core.center.x)
      let da = Math.abs(normalizeAngle(ai - aj)); if (da > Math.PI) da = TAU - da
      const score = sep + (da > 1.4 ? 1e6 : 0)
      if (score > bestScore) { bestScore = score; bestPair = [i, j] }
    }
  }
  const coreZones = [outer[bestPair[0]], outer[bestPair[1]]].filter(Boolean)
  coreZones.forEach((sp, idx) => {
    sp.role = 'core'
    sp.coreId = 'core-' + (idx + 1)
    sp.coreRank = idx + 1
  })
  const coreRefs = [core, ...coreZones]
  for (const sp of outer) {
    if (sp.role === 'core') continue
    let nearest = coreRefs[0]
    let nearestD = Infinity
    for (const cr of coreRefs) {
      const dd = dist(sp.center, cr.center)
      if (dd < nearestD) { nearestD = dd; nearest = cr }
    }
    sp.coreId = nearest.coreId
  }
  return zones
}

function chainPositions(radii, axis, curve, overlap, mapSize, rng, chain = 3) {
  const positions = [{ x: 0, z: 0 }]
  const localAngles = []
  for (let i = 1; i < chain; i++) {
    const t = i / (chain - 1)
    const a = axis + curve * (t - 0.5)
    localAngles.push(a)
    const prev = positions[i - 1]
    const prevExtent = ellipseExtent(radii[i - 1].rx, radii[i - 1].rz, a)
    const currExtent = ellipseExtent(radii[i].rx, radii[i].rz, a)
    rng() // historischer Abstandsjitter bleibt als Seedfolge erhalten
    const step = (prevExtent + currExtent) * overlap + mapSize * 0.004
    positions.push({ x: prev.x + Math.cos(a) * step, z: prev.z + Math.sin(a) * step })
  }
  return { positions, localAngles }
}

function buildLinear(seed, params, anchor, baseAngle, zoneLimit) {
  const rng = mkRng(deriveSeed(seed, 'macro:linear'))
  const mapSize = params.mapSize
  const axis = baseAngle
  const curve = (rng() - 0.5) * 0.55
  const chain = 3
  const radii = []
  for (let i = 0; i < chain; i++) {
    const baseR = mapSize * (0.145 + 0.045 * rng())
    radii.push({ rx: baseR, rz: baseR * (0.86 + 0.26 * rng()) })
  }
  const coreIndex = 1
  const { positions, localAngles } = chainPositions(radii, axis, curve, 0.62, mapSize, rng, chain)
  const mid = positions[coreIndex]
  const zones = []
  let shapeSeed = 0
  for (let i = 0; i < chain; i++) {
    const isCore = i === coreIndex
    const center = { x: anchor.x + (positions[i].x - mid.x), z: anchor.z + (positions[i].z - mid.z) }
    const angleOut = localAngles[i] ?? axis
    const zone = makeZone('zone-' + i, isCore ? 'core' : 'outer', center, radii[i].rx, radii[i].rz, angleOut + (rng() - 0.5) * 0.7, {
      coreId: 'core-0', coreRank: isCore ? 0 : null,
      growthAngle: i <= coreIndex ? angleOut + Math.PI : angleOut,
      irregularity: 0.13 + 0.07 * rng(), shapeSeed: shapeSeed++,
    }, seed)
    refreshZoneGeometry(zone)
    zones.push(zone)
  }
  // Beidseitige, versetzte Wachstumslappen verbreitern die Achse und machen
  // die lineare Stadt zu einem zusammenhaengenden Band statt einer Kette.
  const sideCount = Math.min(3, Math.max(0, zoneLimit - chain))
  const sideSign = rng() < 0.5 ? 1 : -1
  const perpBase = axis + sideSign * (Math.PI / 2)
  const order = [1, 0, 2]
  for (let k = 0; k < sideCount; k++) {
    const parent = zones[order[k % chain]]
    const sideR = mapSize * (0.135 + 0.045 * rng())
    const sideRz = sideR * (0.86 + 0.26 * rng())
    const spread = sideSign * (k % 2 === 0 ? 1 : -0.72)
    const angle = perpBase + spread * 0.42 + (rng() - 0.5) * 0.26
    rng() // Abstandsjitter
    const parentExtent = ellipseExtent(parent.rx, parent.rz, angle)
    const sideExtent = ellipseExtent(sideR, sideRz, angle + Math.PI)
    const distance = (parentExtent + sideExtent) * 0.54 + mapSize * 0.004
    const center = { x: parent.center.x + Math.cos(angle) * distance, z: parent.center.z + Math.sin(angle) * distance }
    const side = makeZone('zone-' + zones.length, 'outer', center, sideR, sideRz, angle + (rng() - 0.5) * 0.6, {
      coreId: 'core-0', coreRank: null, growthAngle: angle, irregularity: 0.14 + 0.07 * rng(), shapeSeed: shapeSeed++,
    }, seed)
    refreshZoneGeometry(side)
    zones.push(side)
  }
  return zones
}

function buildOldCore(seed, params, anchor, baseAngle, zoneLimit) {
  const rng = mkRng(deriveSeed(seed, 'macro:old-core'))
  const mapSize = params.mapSize
  const zones = []
  let shapeSeed = 0
  const coreRx = mapSize * (0.150 + 0.032 * rng())
  const coreRz = coreRx * (0.88 + 0.18 * rng())
  const core = makeZone('zone-0', 'core', anchor, coreRx, coreRz, baseAngle + rng() * TAU, {
    coreId: 'core-0', coreRank: 0, growthAngle: baseAngle, irregularity: 0.20 + 0.05 * rng(), shapeSeed: shapeSeed++,
  }, seed)
  refreshZoneGeometry(core)
  zones.push(core)
  const expansionCount = Math.max(2, Math.min(zoneLimit - 1, 3 + (rng() < 0.5 ? 1 : 0) + (rng() < 0.5 ? 1 : 0) + (zoneLimit >= 7 && rng() < 0.6 ? 1 : 0)))
  const sectorBase = core.growthAngle + rng() * TAU
  const armCount = 3
  const dirs = armDirections(sectorBase, armCount, rng)
  const groups = armSlots(expansionCount, armCount)
  // Ein bevorzugter Wachstumsarm ist deutlich laenger als die uebrigen:
  // das erzeugt die typische Asymmetrie eines historisch gewachsenen Kerns.
  const dominantArm = Math.floor(rng() * armCount)
  for (let i = 0; i < expansionCount; i++) {
    const grp = groups[i]
    const armAngle = dirs[grp.arm] + (grp.arm === dominantArm ? 0 : (rng() - 0.5) * 0.14)
    const dominant = grp.arm === dominantArm && i === groups.findIndex(g => g.arm === dominantArm)
    const sizeBoost = dominant ? 1.16 : (0.86 + 0.16 * rng())
    const rx = mapSize * (0.100 + 0.060 * rng()) * sizeBoost
    const rz = rx * (0.76 + 0.32 * rng())
    const lateral = grp.slots === 1 ? 0 : (grp.slot - (grp.slots - 1) / 2) * 0.44
    rng() // fruherer Abstands-Seedverbrauch
    const placed = armPlacement(core, armAngle, rx, rz, lateral, dominant ? 0.66 : 0.58, mapSize)
    const expansion = makeZone('zone-' + zones.length, 'expansion', placed.center, rx, rz, armAngle + (rng() - 0.5) * 0.6, {
      coreId: 'core-0', coreRank: null, growthAngle: armAngle, irregularity: 0.16 + 0.08 * rng(), shapeSeed: shapeSeed++,
    }, seed)
    refreshZoneGeometry(expansion)
    zones.push(expansion)
  }
  let guard = 0
  while (zones.length < Math.min(zoneLimit, 7) && guard++ < 8) {
    const parent = zones[zones.length % zones.length]
    const angle = parent.growthAngle + Math.PI + (rng() - 0.5) * 2.0
    const rx = mapSize * (0.090 + 0.030 * rng())
    const rz = rx * (0.84 + 0.28 * rng())
    const parentExtent = ellipseExtent(parent.rx, parent.rz, angle)
    const childExtent = ellipseExtent(rx, rz, angle + Math.PI)
    const distance = (parentExtent + childExtent) * 0.56 + mapSize * 0.004
    const center = { x: parent.center.x + Math.cos(angle) * distance, z: parent.center.z + Math.sin(angle) * distance }
    const lobe = makeZone('zone-' + zones.length, 'lobe', center, rx, rz, angle + (rng() - 0.5) * 0.6, {
      coreId: 'core-0', coreRank: null, growthAngle: angle, shapeSeed: shapeSeed++,
    }, seed)
    refreshZoneGeometry(lobe)
    zones.push(lobe)
  }
  return zones
}

function buildGardenCity(seed, params, anchor, baseAngle, zoneLimit) {
  const rng = mkRng(deriveSeed(seed, 'macro:garden-city'))
  const mapSize = params.mapSize
  const zones = []
  let shapeSeed = 0
  const coreRx = mapSize * (0.078 + 0.022 * rng())
  const core = makeZone('zone-0', 'core', anchor, coreRx, coreRx * (0.88 + 0.2 * rng()), baseAngle + rng() * TAU, {
    coreId: 'core-0', coreRank: 0, growthAngle: baseAngle, irregularity: 0.12 + 0.05 * rng(), shapeSeed: shapeSeed++,
  }, seed)
  refreshZoneGeometry(core)
  zones.push(core)
  const outerTarget = Math.min(Math.max(3, zoneLimit - 1), 4 + (rng() < 0.35 ? 1 : 0))
  const sectorBase = baseAngle + rng() * TAU
  const armCount = 3
  const dirs = armDirections(sectorBase, armCount, rng)
  const groups = armSlots(outerTarget, armCount)
  for (let i = 0; i < outerTarget; i++) {
    const grp = groups[i]
    const armAngle = dirs[grp.arm] + (rng() - 0.5) * 0.16
    const rx = mapSize * (0.125 + 0.070 * rng())
    const rz = rx * (0.86 + 0.28 * rng())
    const lateral = grp.slots === 1 ? 0 : (grp.slot - (grp.slots - 1) / 2) * 0.46
    rng() // Abstandsjitter
    const placed = armPlacement(core, armAngle, rx, rz, lateral, 0.68, mapSize)
    const garden = makeZone('zone-' + zones.length, 'garden', placed.center, rx, rz, armAngle + (rng() - 0.5) * 0.7, {
      coreId: 'core-0', coreRank: null, growthAngle: armAngle, irregularity: 0.13 + 0.07 * rng(), shapeSeed: shapeSeed++,
    }, seed)
    refreshZoneGeometry(garden)
    zones.push(garden)
  }
  return zones
}

function buildLinearPolycentric(seed, params, anchor, baseAngle, zoneLimit) {
  const rng = mkRng(deriveSeed(seed, 'macro:linear-polycentric'))
  const mapSize = params.mapSize
  const axis = baseAngle
  const curve = (rng() - 0.5) * 0.60
  const chain = 3
  const radii = []
  for (let i = 0; i < chain; i++) {
    const baseR = mapSize * (0.145 + 0.045 * rng())
    radii.push({ rx: baseR, rz: baseR * (0.86 + 0.26 * rng()) })
  }
  const { positions, localAngles } = chainPositions(radii, axis, curve, 0.64, mapSize, rng, chain)
  const coreA = 0
  const coreB = 2
  const mid = positions[1]
  const zones = []
  let shapeSeed = 0
  const coreRanks = new Map([[coreA, 0], [coreB, 1]])
  for (let i = 0; i < chain; i++) {
    const isCore = coreRanks.has(i)
    const rank = isCore ? coreRanks.get(i) : null
    const nextA = localAngles[i] ?? (axis + curve * 0.5)
    const center = { x: anchor.x + positions[i].x - mid.x, z: anchor.z + positions[i].z - mid.z }
    const zone = makeZone('zone-' + i, isCore ? 'core' : 'outer', center, radii[i].rx, radii[i].rz, nextA + (rng() - 0.5) * 0.7, {
      coreId: isCore ? 'core-' + rank : 'core-1',
      coreRank: rank,
      growthAngle: i <= 1 ? nextA + Math.PI : nextA,
      irregularity: 0.13 + 0.07 * rng(), shapeSeed: shapeSeed++,
    }, seed)
    refreshZoneGeometry(zone)
    zones.push(zone)
  }
  const sideCount = Math.min(3, Math.max(0, zoneLimit - chain))
  const sideSign = rng() < 0.5 ? 1 : -1
  const perpBase = axis + sideSign * (Math.PI / 2)
  const order = [1, 0, 2]
  for (let k = 0; k < sideCount; k++) {
    const parent = zones[order[k % chain]]
    const sideR = mapSize * (0.135 + 0.045 * rng())
    const sideRz = sideR * (0.86 + 0.26 * rng())
    const spread = sideSign * (k % 2 === 0 ? 1 : -0.65)
    const angle = perpBase + spread * 0.40 + (rng() - 0.5) * 0.26
    rng() // Abstandsjitter
    const parentExtent = ellipseExtent(parent.rx, parent.rz, angle)
    const sideExtent = ellipseExtent(sideR, sideRz, angle + Math.PI)
    const distance = (parentExtent + sideExtent) * 0.56 + mapSize * 0.004
    const center = { x: parent.center.x + Math.cos(angle) * distance, z: parent.center.z + Math.sin(angle) * distance }
    const side = makeZone('zone-' + zones.length, 'sideLobe', center, sideR, sideRz, angle + (rng() - 0.5) * 0.6, {
      coreId: parent.coreId, coreRank: null, growthAngle: angle, irregularity: 0.14 + 0.07 * rng(), shapeSeed: shapeSeed++,
    }, seed)
    refreshZoneGeometry(side)
    zones.push(side)
  }
  return zones
}

function buildCoreWithSatellites(seed, params, anchor, baseAngle, zoneLimit) {
  const rng = mkRng(deriveSeed(seed, 'macro:core-satellites'))
  const mapSize = params.mapSize
  const zones = []
  let shapeSeed = 0
  const coreRx = mapSize * (0.165 + 0.030 * rng())
  const core = makeZone('zone-0', 'core', anchor, coreRx, coreRx * (0.88 + 0.18 * rng()), baseAngle + rng() * TAU, {
    coreId: 'core-0', coreRank: 0, growthAngle: baseAngle, irregularity: 0.14 + 0.06 * rng(), shapeSeed: shapeSeed++,
  }, seed)
  refreshZoneGeometry(core)
  zones.push(core)
  const satelliteCount = zoneLimit >= 7 ? Math.min(zoneLimit - 1, 6) : Math.max(2, Math.min(zoneLimit - 1, 4 + (rng() < 0.45 ? 1 : 0)))
  const makeSatelliteCore = rng() < 0.35
  const sectorBase = baseAngle + rng() * TAU
  const armCount = 3
  const dirs = armDirections(sectorBase, armCount, rng)
  const armScales = armScaleSet(armCount, rng)
  const groups = armSlots(satelliteCount, armCount)
  for (let i = 0; i < satelliteCount; i++) {
    const grp = groups[i]
    const armAngle = dirs[grp.arm] + (rng() - 0.5) * 0.10
    const sc = armScales[grp.arm]
    const rx = mapSize * (0.105 + 0.075 * rng()) * sc
    const rz = rx * (0.82 + 0.32 * rng())
    const lateral = grp.slots === 1 ? 0 : (grp.slot - (grp.slots - 1) / 2) * 0.44
    rng() // Abstandsjitter
    // Aussenviertel ueberlappen den Kern und bleiben ueber die gemeinsame
    // Kontur verbunden; die Ueberlappung ist hier etwas schmaler als bei der
    // Gartenstadt, damit die Zentrenbetonung sichtbar bleibt.
    const placed = armPlacement(core, armAngle, rx, rz, lateral, 0.62, mapSize)
    const isSecondCore = makeSatelliteCore && i === satelliteCount - 1
    const sat = makeZone('zone-' + zones.length, isSecondCore ? 'core' : 'outerQuarter', placed.center, rx, rz, armAngle + (rng() - 0.5) * 0.7, {
      coreId: isSecondCore ? 'core-1' : 'core-0',
      coreRank: isSecondCore ? 1 : null,
      growthAngle: armAngle, irregularity: 0.13 + 0.07 * rng(), shapeSeed: shapeSeed++,
    }, seed)
    refreshZoneGeometry(sat)
    zones.push(sat)
  }
  return zones
}

function zoneComponents(zones) {
  const n = zones.length
  const adj = Array.from({ length: n }, () => [])
  const edges = []
  for (let i = 0; i < n; i++) {
    for (let j = i + 1; j < n; j++) {
      if (zoneOverlapPair(zones[i], zones[j])) {
        adj[i].push(j)
        adj[j].push(i)
        edges.push([i, j])
      }
    }
  }
  const comp = new Array(n).fill(-1)
  const groups = []
  for (let i = 0; i < n; i++) {
    if (comp[i] >= 0) continue
    const id = groups.length
    const list = []
    const queue = [i]
    comp[i] = id
    for (let qi = 0; qi < queue.length; qi++) {
      const cur = queue[qi]
      list.push(cur)
      for (const nxt of adj[cur]) {
        if (comp[nxt] < 0) { comp[nxt] = id; queue.push(nxt) }
      }
    }
    groups.push(list)
  }
  return { comp, groups, edges }
}

// Stellt sicher, dass alle Wachstumszonen ueber echte Ueberlappungen
// zusammenhaengen. Fehlende Uebergaenge werden als organische Brückenzone
// ergaenzt statt die Zonen voneinander zu trennen.
function ensureZoneOverlapGraph(zones, seed, params, anchor) {
  let guard = 0
  while (guard++ < 8) {
    const state = zoneComponents(zones)
    if (state.groups.length <= 1) return state
    let best = null
    for (let a = 0; a < zones.length; a++) {
      for (let b = a + 1; b < zones.length; b++) {
        if (state.comp[a] === state.comp[b]) continue
        const d = polygonDistance(zones[a].ellipse, zones[b].ellipse)
        if (!best || d < best.d) best = { a, b, d }
      }
    }
    if (!best) break
    const A = zones[best.a]
    const B = zones[best.b]
    const d = dist(A.center, B.center)
    const angle = Math.atan2(B.center.z - A.center.z, B.center.x - A.center.x)
    const mx = (A.center.x + B.center.x) / 2
    const mz = (A.center.z + B.center.z) / 2
    const linkRx = Math.max(params.mapSize * 0.032, d * 0.44, A.rx * 0.42, B.rx * 0.42)
    const linkRz = Math.max(params.mapSize * 0.028, linkRx * (0.72 + 0.12 * (guard % 3)))
    const link = makeZone('zone-' + zones.length, 'growthBridge', { x: mx, z: mz }, linkRx, linkRz, angle, {
      coreId: A.coreId || B.coreId || 'core-0', coreRank: null,
      growthAngle: angle, irregularity: 0.12, shapeSeed: zones.length + 50, weight: 0.8,
    }, seed)
    refreshZoneGeometry(link)
    zones.push(link)
  }
  return zoneComponents(zones)
}

function buildCityBoundary(zones, seed, params, anchor, macroType) {
  const rule = MACRO_GROWTH_RULES[macroType] || MACRO_GROWTH_RULES.polycentric
  const rng = mkRng(deriveSeed(seed, 'city-contour:' + macroType))
  const phase1 = rng() * TAU
  const phase2 = rng() * TAU
  const phase3 = rng() * TAU
  const phase4 = rng() * TAU
  const bayCount = rule.contourBays
  const bays = []
  for (let i = 0; i < bayCount; i++) {
    bays.push({
      angle: rng() * TAU,
      width: 0.10 + 0.08 * rng(),
      depth: 0.045 + 0.055 * rng(),
    })
  }
  const rays = 84
  const polygon = []
  for (let i = 0; i < rays; i++) {
    const a = (i / rays) * TAU
    const dir = { x: Math.cos(a), z: Math.sin(a) }
    let reach = 0
    for (const zone of zones) {
      const t = rayZoneExit(anchor, dir, zone)
      if (t > reach) reach = t
    }
    if (reach <= 1e-6) reach = params.mapSize * 0.12
    const harmonics =
      0.34 * Math.sin(2 * a + phase1) +
      0.26 * Math.sin(3 * a + phase2) +
      0.18 * Math.sin(4 * a + phase3) +
      0.10 * Math.sin(5 * a + phase4)
    let wobble = 1 + rule.irregularity * harmonics
    for (const bay of bays) {
      let delta = Math.abs(normalizeAngle(a - bay.angle))
      if (delta > Math.PI) delta = TAU - delta
      wobble -= bay.depth * Math.exp(-0.5 * (delta / bay.width) ** 2)
    }
    wobble = clamp(wobble, 0.80, 1.15)
    const r = reach * wobble
    polygon.push({ x: anchor.x + dir.x * r, z: anchor.z + dir.z * r })
  }
  if (polygonSignedArea(polygon) < 0) polygon.reverse()
  return polygon
}

function boundaryMetricsOfPolygon(polygon) {
  const hull = convexHull(polygon)
  if (hull.length < 3) return { cv: 0, asym: 0, compact: 0, area: 0, solidity: 0 }
  const area = polygonArea(hull)
  const c = polygonCentroid(hull)
  let per = 0
  for (let i = 0; i < hull.length; i++) per += dist(hull[i], hull[(i + 1) % hull.length])
  const compact = per > 1e-9 ? (4 * Math.PI * area) / (per * per) : 0
  const rays = 24
  const profile = []
  for (let k = 0; k < rays; k++) {
    const ang = (k / rays) * TAU
    const dx = Math.cos(ang)
    const dz = Math.sin(ang)
    let best = 0
    for (let i = 0; i < hull.length; i++) {
      const p0 = hull[i]
      const p1 = hull[(i + 1) % hull.length]
      const ex = p1.x - p0.x
      const ez = p1.z - p0.z
      const den = dx * ez - dz * ex
      if (Math.abs(den) < 1e-12) continue
      const ax = p0.x - c.x
      const az = p0.z - c.z
      const t = (ax * ez - az * ex) / den
      const u = (ax * dz - az * dx) / den
      if (t > 0 && u >= -1e-9 && u <= 1 + 1e-9 && t > best) best = t
    }
    profile.push(best)
  }
  const meanP = profile.reduce((sum, v) => sum + v, 0) / rays || 1
  let asymSum = 0
  for (let k = 0; k < rays / 2; k++) asymSum += Math.abs(profile[k] - profile[k + rays / 2])
  const asym = (asymSum / (rays / 2)) / meanP
  const radii = hull.map(p => dist(p, c))
  const rm = radii.reduce((sum, v) => sum + v, 0) / radii.length || 1
  const cvv = Math.sqrt(radii.reduce((sum, v) => sum + (v - rm) ** 2, 0) / radii.length) / rm
  const ownArea = polygonArea(polygon)
  return { cv: cvv, asym, compact, area: ownArea, solidity: area > 1e-9 ? ownArea / area : 0 }
}

function clonePolygon(poly) {
  return poly.map(p => ({ x: p.x, z: p.z }))
}

// Einseitige, deterministische Wachstumsverzerrung der gemeinsamen Kontur.
// Sie erhaelt die Ueberlappungen (die Verzerrung ist stetig und eineindeutig)
// und sorgt fuer unregelaessige, asymmetrische Stadtgrenzen.
function applyLopsidedContour(contour, zones, seed, params) {
  if (!contour.length) return { contour, zones, metrics: boundaryMetricsOfPolygon(contour) }
  const rng = mkRng(deriveSeed(seed, 'macro-lopsided-growth'))
  const base = boundaryMetricsOfPolygon(contour)
  let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity
  for (const p of contour) {
    if (p.x < minX) minX = p.x
    if (p.x > maxX) maxX = p.x
    if (p.z < minZ) minZ = p.z
    if (p.z > maxZ) maxZ = p.z
  }
  const center = { x: (minX + maxX) / 2, z: (minZ + maxZ) / 2 }
  const modes = ['expand', 'compress']
  const amps = [0.14, 0.24, 0.34, 0.44, 0.52]
  const angleCount = 20
  const angleOffset = rng() * TAU
  let chosen = null
  let fallback = null
  for (let ai = 0; ai < angleCount; ai++) {
    const ang = angleOffset + (ai / angleCount) * TAU
    const ux = Math.cos(ang)
    const uz = Math.sin(ang)
    for (const mode of modes) {
      for (const amp of amps) {
        if (mode === 'compress' && amp > 0.55) continue
        let H = 0
        for (const p of contour) {
          const d = mode === 'expand'
            ? (p.x - center.x) * ux + (p.z - center.z) * uz
            : -((p.x - center.x) * ux + (p.z - center.z) * uz)
          if (d > H) H = d
        }
        if (H <= 1e-6) continue
        const warp = q => {
          const dx = q.x - center.x
          const dz = q.z - center.z
          const d = mode === 'expand' ? dx * ux + dz * uz : -(dx * ux + dz * uz)
          if (d <= 0) return { x: q.x, z: q.z }
          const f = 1 + (mode === 'expand' ? amp : -amp) * (d / H)
          return { x: center.x + dx * f, z: center.z + dz * f }
        }
        const cand = contour.map(warp)
        const m = boundaryMetricsOfPolygon(cand)
        const retention = base.area > 1e-6 ? m.area / base.area : 1
        const pass = m.cv >= 0.11 && m.asym >= 0.10 && m.compact <= 0.92 && retention >= 0.84
        if (pass) {
          const rank = amp * 1.4 - Math.min(1.6, retention) * 4 + m.compact * 0.01
          if (!chosen || rank < chosen.rank) chosen = { cand, warp, rank, retention }
        } else if (retention >= 0.80) {
          const deficit = Math.max(0, 0.11 - m.cv) + Math.max(0, 0.10 - m.asym) + Math.max(0, m.compact - 0.92)
          if (!fallback || deficit < fallback.deficit) fallback = { cand, warp, deficit }
        }
      }
    }
  }
  const pick = chosen || fallback
  if (!pick) return { contour, zones, metrics: base }
  const warpedContour = pick.cand
  const warpedZones = zones.map(zone => {
    const oldArea = polygonArea(zone.ellipse)
    const outline = zone.ellipse.map(pick.warp)
    if (polygonSignedArea(outline) < 0) outline.reverse()
    const newArea = polygonArea(outline)
    const scale = oldArea > 1e-6 ? Math.sqrt(newArea / oldArea) : 1
    return {
      ...zone,
      center: polygonCentroid(outline),
      rx: zone.rx * scale,
      rz: zone.rz * scale,
      polygon: outline,
      ellipse: outline,
    }
  })
  return { contour: warpedContour, zones: warpedZones, metrics: boundaryMetricsOfPolygon(warpedContour) }
}

function fitContourAndZones(contour, zones, params) {
  const mapSize = params.mapSize
  let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity
  for (const p of contour) {
    if (p.x < minX) minX = p.x
    if (p.x > maxX) maxX = p.x
    if (p.z < minZ) minZ = p.z
    if (p.z > maxZ) maxZ = p.z
  }
  const cx = (minX + maxX) / 2
  const cz = (minZ + maxZ) / 2
  const halfX = (maxX - minX) / 2
  const halfZ = (maxZ - minZ) / 2
  const maxCoord = mapSize * 0.455
  const scale = Math.min(1, maxCoord / Math.max(1, halfX), maxCoord / Math.max(1, halfZ))
  const transform = (p, shiftX, shiftZ) => ({
    x: cx + (p.x - cx) * scale + shiftX,
    z: cz + (p.z - cz) * scale + shiftZ,
  })
  let fitted = contour.map(p => transform(p, 0, 0))
  let fittedZones = zones.map(zone => {
    const outline = (zone.polygon || zone.ellipse).map(p => transform(p, 0, 0))
    if (polygonSignedArea(outline) < 0) outline.reverse()
    return { ...zone, center: polygonCentroid(outline), rx: zone.rx * scale, rz: zone.rz * scale, polygon: outline, ellipse: outline }
  })
  const collect = () => {
    let mnX = Infinity, mxX = -Infinity, mnZ = Infinity, mxZ = -Infinity
    for (const p of fitted) {
      if (p.x < mnX) mnX = p.x
      if (p.x > mxX) mxX = p.x
      if (p.z < mnZ) mnZ = p.z
      if (p.z > mxZ) mxZ = p.z
    }
    return { mnX, mxX, mnZ, mxZ, cx: (mnX + mxX) / 2, cz: (mnZ + mxZ) / 2, halfX: (mxX - mnX) / 2, halfZ: (mxZ - mnZ) / 2 }
  }
  let box = collect()
  const placeRng = mkRng(deriveSeed(params._layoutSeed ?? params.seed, 'layout-offset'))
  const anchorLimit = mapSize * 0.06
  const wantX = (placeRng() - 0.5) * 2 * anchorLimit * 0.9
  const wantZ = (placeRng() - 0.5) * 2 * anchorLimit * 0.9
  const limX = Math.max(0, mapSize * 0.475 - box.halfX)
  const limZ = Math.max(0, mapSize * 0.475 - box.halfZ)
  const targetX = clamp(box.cx + wantX, -limX, limX)
  const targetZ = clamp(box.cz + wantZ, -limZ, limZ)
  const shiftX = targetX - box.cx
  const shiftZ = targetZ - box.cz
  if (Math.abs(shiftX) > 1e-6 || Math.abs(shiftZ) > 1e-6) {
    fitted = fitted.map(p => ({ x: p.x + shiftX, z: p.z + shiftZ }))
    fittedZones = fittedZones.map(zone => {
      const outline = zone.polygon.map(p => ({ x: p.x + shiftX, z: p.z + shiftZ }))
      return { ...zone, center: polygonCentroid(outline), polygon: outline, ellipse: outline }
    })
    box = collect()
  }
  return { contour: fitted, zones: fittedZones, box, scale }
}

function overlapPairsOfZones(zones) {
  const pairs = []
  for (let i = 0; i < zones.length; i++) {
    for (let j = i + 1; j < zones.length; j++) {
      if (polygonsOverlap(zones[i].polygon, zones[j].polygon)) {
        pairs.push({ a: zones[i].id, b: zones[j].id, aIndex: i, bIndex: j })
      }
    }
  }
  return pairs
}

function buildGrowthDirections(zones, cores) {
  const directions = []
  const primary = cores[0]
  for (const core of cores) {
    const c = zones.find(s => s.id === core.zoneId)
    if (!c) continue
    for (const other of zones) {
      if (other.id === c.id) continue
      const angle = Math.atan2(other.center.z - c.center.z, other.center.x - c.center.x)
      directions.push({
        angle,
        weight: other.role === 'core' ? 1.2 : 0.8,
        source: 'core',
        zoneId: other.id,
        coreId: core.id,
      })
    }
  }
  if (!directions.length) {
    directions.push({ angle: primary.growthAngle, weight: 1, source: 'core', zoneId: primary.zoneId, coreId: primary.id })
    directions.push({ angle: primary.growthAngle + Math.PI, weight: 0.8, source: 'core', zoneId: primary.zoneId, coreId: primary.id })
  }
  const sectors = 6
  const buckets = new Map()
  for (const d of directions) {
    const key = Math.floor(normalizeAngle(d.angle) / (TAU / sectors)) % sectors
    const prev = buckets.get(key) || { sx: 0, sz: 0, weight: 0 }
    prev.sx += Math.cos(d.angle) * d.weight
    prev.sz += Math.sin(d.angle) * d.weight
    prev.weight += d.weight
    buckets.set(key, prev)
  }
  const out = []
  for (const [key, b] of [...buckets.entries()].sort((a, b2) => a[0] - b2[0])) {
    if (Math.hypot(b.sx, b.sz) < 1e-6) continue
    out.push({
      angle: Math.atan2(b.sz, b.sx),
      weight: Math.round(b.weight * 100) / 100,
      source: 'aggregate',
      sector: key,
    })
  }
  // Zusaetzlich die geplanten Wachstumsachsen der Zonen buendeln, damit die
  // unterschiedlichen Wachstumsrichtungen sichtbar und messbar bleiben.
  for (const zone of zones) {
    if (zone.role === 'growthBridge') continue
    out.push({
      angle: normalizeAngle(zone.growthAngle),
      weight: zone.role === 'core' ? 0.9 : 0.55,
      source: 'zone',
      zoneId: zone.id,
    })
  }
  return out
}

function planMacroFormInternal(params, options = {}) {
  const seed = params.seed
  const mapSize = params.mapSize
  const anchorRng = mkRng(deriveSeed(seed, 'macro-anchor'))
  const anchor = {
    x: (anchorRng() * 2 - 1) * 0.085 * mapSize,
    z: (anchorRng() * 2 - 1) * 0.085 * mapSize,
  }
  const baseAngle = anchorRng() * TAU
  const macroType = options.variantKey
    ? chooseMacroType(seed, options.variantKey)
    : chooseMacroType(seed, null)
  const macroDef = MACRO_FORM_TYPES.find(m => m.key === macroType) || MACRO_FORM_TYPES[0]
  const rule = MACRO_GROWTH_RULES[macroType] || MACRO_GROWTH_RULES.polycentric
  const zoneLimit = params.districtCount >= 12 ? 7 : (params.districtCount >= 10 ? 6 : 5)
  let zones
  if (macroType === 'polycentric') zones = buildPolycentric(seed, params, anchor, baseAngle, zoneLimit)
  else if (macroType === 'linear') zones = buildLinear(seed, params, anchor, baseAngle, Math.min(zoneLimit, 6))
  else if (macroType === 'oldCore') zones = buildOldCore(seed, params, anchor, baseAngle, zoneLimit)
  else if (macroType === 'gardenCity') zones = buildGardenCity(seed, params, anchor, baseAngle, Math.min(zoneLimit, 5))
  else if (macroType === 'linearPolycentric') zones = buildLinearPolycentric(seed, params, anchor, baseAngle, Math.min(zoneLimit, 6))
  else zones = buildCoreWithSatellites(seed, params, anchor, baseAngle, zoneLimit)

  // Ueberlappungsgraph absichern: keine isolierte Wachstumszone.
  ensureZoneOverlapGraph(zones, seed, params, anchor)

  // Kerne stabil durchnummerieren, bevor die Kontur gebaut wird.
  const coreZonesInitial = zones.filter(z => z.role === 'core').sort((a, b) => (a.coreRank ?? 0) - (b.coreRank ?? 0))
  coreZonesInitial.forEach((z, rank) => {
    z.coreId = 'core-' + rank
    z.coreRank = rank
  })

  let contour = buildCityBoundary(zones, seed, params, anchor, macroType)
  const lopsided = applyLopsidedContour(contour, zones, seed, params)
  contour = lopsided.contour
  zones = lopsided.zones

  params._layoutSeed = seed
  const fitted = fitContourAndZones(contour, zones, params)
  delete params._layoutSeed
  contour = fitted.contour
  zones = fitted.zones

  // Letzte Absicherung: Zonen muessen nach der Kartenpassung weiterhin
  // ueberlappen. Falls eine Kante verloren ging, wird die beteiligte Zone leicht
  // vergroessert (Zentren bleiben unveraendert).
  let overlapPairs = overlapPairsOfZones(zones)
  let repairGuard = 0
  while (repairGuard++ < 4) {
    const state = zoneComponents(zones)
    if (state.groups.length <= 1) break
    for (const zone of zones) {
      if (zone.role === 'growthBridge') continue
      zone.rx *= 1.04
      zone.rz *= 1.04
      const outline = buildZoneOutline(zone, 24)
      zone.polygon = outline
      zone.ellipse = outline
    }
    overlapPairs = overlapPairsOfZones(zones)
  }
  overlapPairs = overlapPairsOfZones(zones)

  const zonesFinal = zones.map((z, index) => {
    const outline = z.polygon || buildZoneOutline(z, 24)
    const centroid = polygonCentroid(outline)
    return {
      id: z.id,
      index,
      role: z.role,
      coreId: z.coreId,
      coreRank: z.coreRank,
      center: { ...centroid },
      rx: z.rx,
      rz: z.rz,
      rotation: normalizeAngle(z.rot),
      irregularity: z.irregularity,
      growthAngle: normalizeAngle(z.growthAngle),
      weight: z.weight,
      area: polygonArea(outline),
      overlapCount: overlapPairs.filter(p => p.a === z.id || p.b === z.id).length,
      polygon: outline.map(p => ({ x: p.x, z: p.z })),
      ellipse: outline.map(p => ({ x: p.x, z: p.z })),
    }
  })

  const cores = zonesFinal
    .filter(z => z.role === 'core')
    .sort((a, b) => (a.coreRank ?? 0) - (b.coreRank ?? 0))
    .map((z, rank) => ({
      id: 'core-' + rank,
      rank,
      zoneId: z.id,
      zoneIndex: z.index,
      clusterId: 'city-shell-0',
      clusterIndex: 0,
      center: { ...z.center },
      radius: Math.sqrt(z.rx * z.rz),
      growthAngle: z.growthAngle,
      growthDirections: [],
      weight: 1 + (rank === 0 ? 0.5 : 0.2),
    }))
  for (const core of cores) core.id = core.id

  const growthDirections = buildGrowthDirections(zonesFinal, cores)
  const boundaryHull = convexHull(contour)
  const box = fitted.box
  const center = { x: box.cx, z: box.cz }
  let outerRadius = 0
  let innerRadius = Infinity
  for (const p of contour) {
    const d = dist(center, p)
    if (d > outerRadius) outerRadius = d
    if (d < innerRadius) innerRadius = d
  }
  if (!Number.isFinite(innerRadius)) innerRadius = outerRadius * 0.25
  const boundaryArea = polygonArea(contour)
  const hullArea = polygonArea(boundaryHull)
  const shell = {
    id: 'city-shell-0',
    index: 0,
    role: 'city',
    coreId: cores[0]?.id || 'core-0',
    coreRank: 0,
    center: { ...polygonCentroid(contour) },
    rx: box.halfX,
    rz: box.halfZ,
    rotation: 0,
    irregularity: rule.irregularity,
    growthAngle: normalizeAngle(baseAngle),
    polygon: contour.map(p => ({ x: p.x, z: p.z })),
    area: boundaryArea,
    centroid: polygonCentroid(contour),
  }
  const primaryCore = cores[0]
  const overlapEdges = overlapPairs.map(p => ({ a: p.a, b: p.b }))
  const zoneGraph = zoneComponents(zonesFinal)
  return {
    macroType,
    macroLabel: macroDef.label,
    macroRuleKey: rule.key,
    macroRuleLabel: rule.label,
    variantKey: options.variantKey || null,
    mapSize,
    halfSize: mapSize / 2,
    center,
    anchor,
    outerRadius,
    innerRadius,
    extentX: box.halfX * 2,
    extentZ: box.halfZ * 2,
    cityBoundary: contour.map(p => ({ x: p.x, z: p.z })),
    cityBoundaryArea: boundaryArea,
    cityBoundaryHullArea: hullArea,
    cityBoundarySolidity: hullArea > 1e-9 ? boundaryArea / hullArea : 0,
    growthZones: zonesFinal,
    growthZoneCount: zonesFinal.length,
    growthZoneOverlapEdges: overlapEdges,
    growthZoneOverlapEdgeCount: overlapEdges.length,
    growthZoneComponentCount: zoneGraph.groups.length,
    growthRule: {
      key: rule.key,
      label: rule.label,
      overlap: rule.overlap,
      irregularity: rule.irregularity,
    },
    planningShells: [shell],
    planningShellCount: 1,
    // Kompatibilitaetsfelder fuer die noch nicht umgestellte Viertel- und
    // Strassenplanung (Phase 2B-2/2B-3). Es gibt keine getrennten Korridore mehr.
    corridors: [],
    cores,
    primaryCore,
    coreCount: cores.length,
    growthDirections,
    boundaryHull,
    boundaryPolygons: [contour.map(p => ({ ...p }))],
    seedPoints: cores.map(c => ({ ...c.center })),
    districtPlan: null,
  }
}

export function planMacroForm(params, options = {}) {
  const layout = planMacroFormInternal(params, options)
  if (Array.isArray(layout.growthZones) && layout.growthZones.length > 1) {
    if (layout.growthZoneComponentCount !== 1) {
      throw new Error('Makroform besitzt getrennte Wachstumszonen-Komponenten: ' + layout.growthZoneComponentCount)
    }
    if (layout.growthZoneOverlapEdges.length < 1) {
      throw new Error('Makroform besitzt keine ueberlappenden Wachstumszonen')
    }
  }
  return layout
}

export function summarizeMacroForm(layout) {
  if (!layout || !layout.macroType) return null
  return {
    macroType: layout.macroType,
    macroLabel: layout.macroLabel,
    macroRuleKey: layout.macroRuleKey,
    macroRuleLabel: layout.macroRuleLabel,
    coreCount: layout.cores.length,
    growthZoneCount: layout.growthZones.length,
    growthZoneOverlapEdgeCount: layout.growthZoneOverlapEdges.length,
    growthZoneComponentCount: layout.growthZoneComponentCount,
    planningShellCount: layout.planningShells.length,
    cores: layout.cores.map(c => ({
      id: c.id,
      rank: c.rank,
      zoneId: c.zoneId,
      center: { x: Math.round(c.center.x * 10) / 10, z: Math.round(c.center.z * 10) / 10 },
      radius: Math.round(c.radius * 10) / 10,
      growthAngle: Math.round(c.growthAngle * 1000) / 1000,
    })),
    growthZones: layout.growthZones.map(z => ({
      id: z.id,
      role: z.role,
      coreId: z.coreId,
      center: { x: Math.round(z.center.x * 10) / 10, z: Math.round(z.center.z * 10) / 10 },
      area: Math.round(z.area),
      overlapCount: z.overlapCount,
      vertexCount: z.polygon.length,
      growthAngle: Math.round(z.growthAngle * 1000) / 1000,
    })),
    growthDirections: layout.growthDirections.map(d => ({
      angle: Math.round(d.angle * 1000) / 1000,
      weight: d.weight,
      source: d.source,
    })),
    boundary: {
      hullVertexCount: layout.boundaryHull.length,
      cityBoundaryVertexCount: layout.cityBoundary.length,
      extentX: Math.round(layout.extentX),
      extentZ: Math.round(layout.extentZ),
      area: Math.round(layout.cityBoundaryArea),
      solidity: Math.round(layout.cityBoundarySolidity * 1000) / 1000,
    },
  }
}

// Hilfsfunktion fuer Analyse/Tests: Selbstueberschneidungen der Stadtkontur.
export function countBoundarySelfIntersections(polygon) {
  if (!Array.isArray(polygon) || polygon.length < 4) return 0
  let count = 0
  const n = polygon.length
  for (let i = 0; i < n; i++) {
    const a1 = polygon[i]
    const a2 = polygon[(i + 1) % n]
    for (let j = i + 2; j < n; j++) {
      if (i === 0 && j === n - 1) continue
      const b1 = polygon[j]
      const b2 = polygon[(j + 1) % n]
      if (segmentsIntersect(a1, a2, b1, b2)) count++
    }
  }
  return count
}
