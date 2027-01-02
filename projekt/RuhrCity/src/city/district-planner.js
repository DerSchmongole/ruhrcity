// Phase 2B: Viertelplanung VOR der Strassenplanung.
// Legt Viertelregionen als konvexe Teilflaechen der Makro-Cluster fest,
// bestimmt Typzusammensetzung (Seed, Stadtgroesse, Variante) und Eigenschaften
// (Dichte, Blockgroesse, Strassenbreiten, Wachstumsrichtung, Freiflaeche,
// Parknachfrage). Danach werden die Viertel in Bloecke unterteilt, deren
// gemeinsame Kanten spaeter das Strassennetz bilden.
import {
  TAU,
  clamp,
  dist,
  lerp,
  polygonArea,
  polygonCentroid,
  polygonBoundingBox,
  polygonSignedArea,
  pointInPolygon,
  pointToPolygonEdgesDistance,
} from './geometry.js'
import { deriveSeed } from './city-parameters.js'
import { createRng } from '../core/rng.js'
import {
  DISTRICT_TYPES,
  DISTRICT_PROFILES,
  NAME_POOLS,
  uniqueNames,
} from './district-generator.js'
import {
  createPlanarPartition,
  crossSplitFace,
  partitionFaceByUnits,
  subdivideBlockFace,
} from './planar-subdivision.js'

function mkRng(seed) {
  const r = createRng(seed)
  return () => r.next()
}

function round1(v) { return Math.round(v * 10) / 10 }
function round3(v) { return Math.round(v * 1000) / 1000 }
function normAngle(a) {
  let x = a % TAU
  if (x < 0) x += TAU
  return x
}

const TYPE_ORDER = ['downtown', 'commercial', 'residential', 'industrial', 'park']

// 2B-2: Nachbarschaftsvertraeglichkeit fuer organische Vierteltypenfolgen.
// Hohe Werte = weicher Uebergang, niedrige Werte = harte Nutzungsgrenze.
const TYPE_COMPATIBILITY = {
  downtown: { downtown: 0.85, commercial: 1.0, residential: 0.36, industrial: 0.12, park: 0.78 },
  commercial: { downtown: 1.0, commercial: 0.9, residential: 0.9, industrial: 0.68, park: 0.72 },
  residential: { downtown: 0.36, commercial: 0.9, residential: 0.85, industrial: 0.24, park: 1.0 },
  industrial: { downtown: 0.12, commercial: 0.68, residential: 0.24, industrial: 0.9, park: 0.82 },
  park: { downtown: 0.78, commercial: 0.72, residential: 1.0, industrial: 0.82, park: 1.0 },
}

function typeCompatibility(a, b) {
  return (TYPE_COMPATIBILITY[a] && TYPE_COMPATIBILITY[a][b]) ?? 0.5
}

const LOCAL_STYLE_BY_TYPE = {
  downtown: { style: 'sideInner', width: 8.0 },
  commercial: { style: 'side', width: 7.0 },
  residential: { style: 'residential', width: 5.8 },
  industrial: { style: 'industrial', width: 9.2 },
  park: { style: 'access', width: 5.0 },
}

const COLLECTOR_STYLE_BY_TYPE = {
  downtown: { style: 'sideInner', width: 8.0 },
  commercial: { style: 'sideInner', width: 8.0 },
  residential: { style: 'side', width: 7.0 },
  industrial: { style: 'industrial', width: 9.2 },
  park: { style: 'residential', width: 5.8 },
}

const BLOCK_SIZE_FACTOR = {
  downtown: 0.40,
  commercial: 0.58,
  residential: 1.0,
  industrial: 2.8,
  park: 0.55,
}

const PARKING_DEMAND_FACTOR = {
  downtown: 0.052,
  commercial: 0.060,
  residential: 0.034,
  industrial: 0.028,
  park: 0,
}

export function chooseActiveDistrictTypes(params, variantKey, macro, rng) {
  const sizeLarge = params.mapSize >= 2000
  const sizeSmall = params.mapSize < 1300
  const variant = variantKey || null
  const macroType = macro.macroType
  const weights = {
    residential: 1.0,
    commercial: 0.5,
    downtown: 0.5,
    industrial: 0.62,
    park: 0.58,
  }
  if (variant === 'metropolis') {
    weights.commercial = 0.62; weights.downtown = 0.58; weights.industrial = 0.72; weights.park = 0.68
  } else if (variant === 'gardenCity') {
    weights.commercial = 0.56; weights.downtown = 0.26; weights.industrial = 0.14; weights.park = 1.0
  } else if (variant === 'industryHub') {
    weights.commercial = 0.56; weights.downtown = 0.44; weights.industrial = 1.0; weights.park = 0.4
  }
  if (macroType === 'gardenCity') {
    weights.park = Math.min(1.0, weights.park * 1.35)
    weights.industrial *= 0.35
    weights.downtown *= 0.6
  } else if (macroType === 'oldCore') {
    weights.downtown = Math.min(1.0, weights.downtown * 1.25)
    weights.park *= 0.85
  } else if (macroType === 'linear' || macroType === 'linearPolycentric') {
    weights.industrial = Math.min(1.0, weights.industrial * 1.18)
    weights.park *= 0.8
  } else if (macroType === 'polycentric') {
    weights.downtown = Math.min(1.0, weights.downtown * 1.12)
    weights.commercial = Math.min(1.0, weights.commercial * 1.1)
  } else if (macroType === 'coreWithSatellites') {
    weights.commercial = Math.min(1.0, weights.commercial * 1.08)
  }
  if (sizeLarge) {
    weights.park *= 1.08
  }
  if (sizeSmall) {
    weights.industrial *= 0.62
    weights.park *= 0.7
    weights.commercial *= 0.85
  }
  const D = params.districtCount
  let maxTypes = 5
  let minTypes = 3
  if (sizeSmall || D <= 5) { maxTypes = 3; minTypes = 2 }
  else if (D <= 7) { maxTypes = 4; minTypes = 3 }
  else if (D <= 9 && sizeSmall) { maxTypes = 4; minTypes = 3 }
  let desired = minTypes + Math.floor(rng() * (maxTypes - minTypes + 1))
  if (sizeLarge && D >= 10) desired = Math.max(desired, 4)

  // Gewichtete Auswahl ohne Zuruecklegen.
  const pool = Object.entries(weights)
  const chosen = []
  while (chosen.length < desired && pool.length) {
    const total = pool.reduce((s, [, w]) => s + w, 0)
    let roll = rng() * total
    let idx = pool.length - 1
    for (let i = 0; i < pool.length; i++) {
      roll -= pool[i][1]
      if (roll <= 0) { idx = i; break }
    }
    chosen.push(pool[idx][0])
    pool.splice(idx, 1)
  }
  const ensure = type => { if (!chosen.includes(type)) chosen.push(type) }
  ensure('residential')
  const gardenLike = variant === 'gardenCity' || macroType === 'gardenCity'
  if (gardenLike) {
    ensure('park')
    if (chosen.length < Math.min(maxTypes, 4) || rng() < 0.7) ensure('commercial')
    if (!sizeSmall && !chosen.includes('downtown') && rng() < 0.4 && chosen.length < maxTypes) ensure('downtown')
    if (chosen.length > maxTypes) {
      // Optionale Typen streichen, residential/park/commercial bleiben bevorzugt.
      const optionalOrder = ['industrial', 'downtown']
      for (const t of optionalOrder) {
        if (chosen.length <= maxTypes) break
        const idx = chosen.indexOf(t)
        if (idx >= 0) chosen.splice(idx, 1)
      }
    }
  } else if (variant === 'industryHub' || macroType === 'linearPolycentric') {
    // Die uebrigen Typen kommen aus der gewichteten Ziehung ohne Zuruecklegen
    // (Seed, Stadtgroesse, Makroform, Variante). Nur Wohnen ist immer gesetzt;
    // Gartenstadt- und Industrie-/Hafenstadt-Sonderregeln bleiben erhalten.
    if (chosen.length < maxTypes && rng() < 0.65) ensure('industrial')
  }
  if (!gardenLike && variant === 'industryHub' && chosen.length < maxTypes && !chosen.includes('downtown')) ensure('downtown')
  // Eindeutig und in kanonischer Reihenfolge.
  return TYPE_ORDER.filter(t => chosen.includes(t))
}

function allocateClusterSlots(clusters, districtCount, macro, seed) {
  const rng = mkRng(deriveSeed(seed, 'cluster-slots'))
  const slots = clusters.map(() => 1)
  let remaining = Math.max(0, districtCount - clusters.length)
  const totalArea = clusters.reduce((s, c) => s + c.area, 0) || 1
  const roleWeight = c => {
    if (c.role === 'core') return c.coreRank === 0 ? 2.6 : 1.75
    if (c.role === 'garden') return 1.25
    if (c.role === 'expansion') return 1.15
    if (c.role === 'satellite') return 1.05
    if (c.role === 'district') return 1.05
    return 0.9
  }
  const jitter = clusters.map(() => 0.86 + rng() * 0.28)
  while (remaining > 0) {
    let best = 0
    let bestScore = -Infinity
    for (let i = 0; i < clusters.length; i++) {
      const c = clusters[i]
      const areaShare = c.area / totalArea
      const need = roleWeight(c) * Math.sqrt(areaShare) * jitter[i] / Math.pow(slots[i], 0.85)
      if (need > bestScore) { bestScore = need; best = i }
    }
    slots[best]++
    remaining--
  }
  // Hauptkern-Cluster erhaelt fuer die zentrale Kreuzung mindestens 4 Viertel.
  const primaryIdx = clusters.findIndex(c => c.role === 'core' && c.coreRank === 0)
  if (primaryIdx >= 0 && districtCount >= 8 && clusters.length >= 4) {
    let guard = 0
    while (slots[primaryIdx] < 4 && guard++ < 8) {
      let donor = -1
      let donorScore = -Infinity
      for (let i = 0; i < clusters.length; i++) {
        if (i === primaryIdx || slots[i] <= 1) continue
        const score = slots[i] * 100000 + clusters[i].area
        if (score > donorScore) { donorScore = score; donor = i }
      }
      if (donor < 0) break
      slots[donor]--
      slots[primaryIdx]++
    }
  }
  return slots
}

function distributeTypeCounts(activeTypes, total, macro, params, weightsByType, rng) {
  const counts = {}
  for (const t of activeTypes) counts[t] = 1
  let remaining = total - activeTypes.length
  const caps = {
    downtown: Math.max(1, macro.cores.length),
    commercial: Math.max(1, Math.ceil(total * 0.24)),
    residential: total,
    industrial: Math.max(1, Math.ceil(total * 0.28)),
    park: (params.mapSize >= 1900 || params.openSpaceShare >= 0.24) ? 2 : 1,
  }
  let guard = 0
  while (remaining > 0 && guard++ < 200) {
    const candidates = activeTypes.filter(t => counts[t] < caps[t])
    if (!candidates.length) break
    const totalW = candidates.reduce((s, t) => s + (weightsByType[t] || 0.1), 0)
    let roll = rng() * totalW
    let pick = candidates[candidates.length - 1]
    for (const t of candidates) {
      roll -= (weightsByType[t] || 0.1)
      if (roll <= 0) { pick = t; break }
    }
    counts[pick]++
    remaining--
  }
  // Restlichen Bedarf notfalls an Wohnen geben.
  while (remaining > 0) { counts.residential++; remaining-- }
  return counts
}

function findFaceIdsForCluster(part, clusterIndex) {
  return [...part.faces.values()].filter(f => f.clusterIndex === clusterIndex).map(f => f.id)
}

// 2B-2: Nachbarschaft der Viertelregionen inklusive gemeinsamer Kantenlaenge.
function computeDistrictAdjacency(part, regionRecords) {
  const indexByFaceId = new Map(regionRecords.map(r => [r.faceId, r.index]))
  const edgeMap = new Map()
  for (const f of part.faces.values()) {
    if (f.kind !== 'district') continue
    const idx = indexByFaceId.get(f.id)
    if (!Number.isFinite(idx)) continue
    const n = f.nodeIds.length
    for (let i = 0; i < n; i++) {
      const a = f.nodeIds[i]
      const b = f.nodeIds[(i + 1) % n]
      if (a === b) continue
      const key = Math.min(a, b) + '-' + Math.max(a, b)
      if (!edgeMap.has(key)) edgeMap.set(key, { a, b, faces: [] })
      edgeMap.get(key).faces.push(idx)
    }
  }
  const adjacency = regionRecords.map(() => new Map())
  for (const edge of edgeMap.values()) {
    const faces = [...new Set(edge.faces)]
    if (faces.length !== 2) continue
    const [i, j] = faces
    if (i === j) continue
    const va = part.vertices[edge.a]
    const vb = part.vertices[edge.b]
    if (!va || !vb) continue
    const len = Math.hypot(vb.x - va.x, vb.z - va.z)
    adjacency[i].set(j, (adjacency[i].get(j) || 0) + len)
    adjacency[j].set(i, (adjacency[j].get(i) || 0) + len)
  }
  return adjacency
}

// 2B-2: Tauscht nicht verankerte Vierteltypen (Downtown/Park bleiben gesetzt),
// wenn dadurch harte Typgrenzen abgebaut werden, ohne die Flaechenlogik
// (Industrie aussen, Gewerbe kernnah) oder die Typanzahl zu veraendern.
function refineDistrictTypeArrangement(typeOf, regionRecords, adjacency, params, macro) {
  const coreByRank = macro.cores.slice().sort((a, b) => a.rank - b.rank)
  const coreCenters = coreByRank.map(c => c.center)
  const minCoreDist = c => coreCenters.reduce((m, p) => Math.min(m, dist(c, p)), Infinity)
  const spatial = (type, r) => {
    const d = minCoreDist(r.centroid)
    if (type === 'industrial') return d
    if (type === 'commercial') return -d
    if (type === 'downtown') return -d * 1.5
    if (type === 'park') return -Math.abs(d - 0.17 * params.mapSize) * 0.5
    return 0
  }
  const objective = () => {
    let total = 0
    for (let i = 0; i < regionRecords.length; i++) {
      for (const [j, len] of adjacency[i]) {
        if (j > i) total += len * typeCompatibility(typeOf[i], typeOf[j])
      }
      total += spatial(typeOf[i], regionRecords[i]) * 0.05
    }
    return total
  }
  const mutable = []
  for (let i = 0; i < typeOf.length; i++) {
    if (typeOf[i] !== 'downtown' && typeOf[i] !== 'park') mutable.push(i)
  }
  let current = objective()
  for (let pass = 0; pass < 6; pass++) {
    let best = null
    for (let a = 0; a < mutable.length; a++) {
      for (let b = a + 1; b < mutable.length; b++) {
        const i = mutable[a]
        const j = mutable[b]
        if (typeOf[i] === typeOf[j]) continue
        const ti = typeOf[i]
        const tj = typeOf[j]
        typeOf[i] = tj
        typeOf[j] = ti
        const score = objective()
        typeOf[i] = ti
        typeOf[j] = tj
        if (score > current + 0.5 && (!best || score > best.score)) best = { i, j, score }
      }
    }
    if (!best) break
    const ti = typeOf[best.i]
    typeOf[best.i] = typeOf[best.j]
    typeOf[best.j] = ti
    current = best.score
  }
}

function partitionClusterFaces(part, cluster, units, macro, optional, seed) {
  const rng = mkRng(deriveSeed(seed, 'district-partition:' + cluster.id))
  const initial = [...part.faces.values()].find(f => f.kind === 'cluster' && f.clusterIndex === cluster.index)
  if (!initial) return 0
  // 2B-2: acht etwas versetzte Schnittrichtungen statt nur zwei orthogonaler
  // Achsen; so entstehen weniger keilfoermige, gleichfoermige Viertel.
  const angleShift = (rng() - 0.5) * 0.32
  const preferredAngles = [0, 1, 2, 3, 4, 5, 6, 7].map(k => cluster.growthAngle + angleShift + k * Math.PI / 4)
  const isPrimary = cluster.role === 'core' && cluster.coreRank === 0
  let crossInfo = null
  let currentCount = 1
  if (isPrimary && units >= 4) {
    crossInfo = crossSplitFace(part, initial.id, {
      rng,
      minChildArea: optional.crossMinChildArea ?? 700,
      angle: cluster.growthAngle + 0.35,
      skew: 0.14,
    })
    if (crossInfo) {
      currentCount = 4
      optional.crossInfo = crossInfo
    }
  }
  if (!crossInfo) {
    const leaves = partitionFaceByUnits(part, initial.id, units, {
      rng,
      preferredAngles,
      angleJitter: 1.05,
      sizeSkew: 0.12,
      minArea: optional.minArea ?? 620,
      minEdge: 7,
      minCutLength: 8,
      minPerUnitArea: optional.minPerUnitArea ?? 520,
      attempts: 26,
    })
    currentCount = leaves.length
  } else {
    let guard = 0
    while (currentCount < units && guard++ < 12) {
      const faces = [...part.faces.values()].filter(f => f.clusterIndex === cluster.index)
      const largest = faces
        .map(f => ({ f, area: polygonArea(part.polygonOf(f)) }))
        .sort((a, b) => (b.area - a.area) || (a.f.id < b.f.id ? -1 : 1))[0]
      if (!largest) break
      const before = faces.length
      partitionFaceByUnits(part, largest.f.id, 2, {
        rng,
        preferredAngles,
        angleJitter: 1.1,
        sizeSkew: 0.12,
        minArea: optional.minArea ?? 620,
        minEdge: 6,
        minCutLength: 7,
        minPerUnitArea: optional.minPerUnitArea ?? 500,
        attempts: 18,
      })
      const after = [...part.faces.values()].filter(f => f.clusterIndex === cluster.index).length
      if (after <= before) break
      currentCount = after
      // Zwischenstand: neue Flaechen als 'cluster' weiterfuehren, bis alle fertig sind.
    }
  }
  return currentCount
}

// Plant Viertelregionen und Eigenschaften vor der Strassenplanung.
export function planDistrictsForMacro(macro, params, options = {}) {
  const seed = params.seed
  const variantKey = options.variantKey || macro.variantKey || null
  const typeRng = mkRng(deriveSeed(seed, 'district-types'))
  const activeTypes = chooseActiveDistrictTypes(params, variantKey, macro, typeRng)
  const part = createPlanarPartition(macro.planningShells)
  const slots = allocateClusterSlots(macro.planningShells, params.districtCount, macro, seed)
  const splitRng = mkRng(deriveSeed(seed, 'district-partition-global'))
  const crossInfos = []
  for (let ci = 0; ci < macro.planningShells.length; ci++) {
    const cluster = macro.planningShells[ci]
    const optional = {}
    partitionClusterFaces(part, cluster, slots[ci], macro, optional, seed)
    if (optional.crossInfo) crossInfos.push({ clusterIndex: ci, ...optional.crossInfo })
  }
  // Finale Viertelflaechen einsammeln und in stabile Reihenfolge bringen.
  const districtFaces = [...part.faces.values()].filter(f => f.kind === 'cluster')
  const regionRecords = districtFaces.map(f => {
    const polygon = part.polygonOf(f)
    const centroid = polygonCentroid(polygon)
    return {
      faceId: f.id,
      clusterIndex: f.clusterIndex,
      polygon,
      centroid,
      area: polygonArea(polygon),
      bbox: polygonBoundingBox(polygon),
    }
  })
  regionRecords.sort((a, b) => (a.clusterIndex - b.clusterIndex) || (b.area - a.area) || (a.centroid.x - b.centroid.x) || (a.centroid.z - b.centroid.z))
  const M = regionRecords.length
  for (let i = 0; i < M; i++) {
    const r = regionRecords[i]
    r.index = i
    const f = part.faces.get(r.faceId)
    f.kind = 'district'
    f.districtIndex = i
    f.meta = { clusterIndex: r.clusterIndex, districtIndex: i }
  }
  // Typanzahl an tatsaechliche Viertelzahl anpassen (falls Teilung weniger ergab).
  let types = activeTypes.slice()
  while (types.length > M) {
    const removable = ['park', 'industrial', 'downtown', 'commercial'].find(t => types.includes(t) && t !== 'residential')
    if (!removable) break
    types = types.filter(t => t !== removable)
  }
  const countWeights = {
    residential: 0.34, commercial: 0.22, downtown: 0.13, industrial: 0.20, park: 0.11,
  }
  if (variantKey === 'gardenCity') { countWeights.park = 0.17; countWeights.industrial = 0.10; countWeights.residential = 0.375 }
  if (variantKey === 'industryHub') { countWeights.industrial = 0.30; countWeights.residential = 0.27; countWeights.park = 0.10 }
  if (macro.macroType === 'polycentric') countWeights.downtown = 0.16
  if (macro.macroType === 'linear') { countWeights.residential = 0.375; countWeights.industrial = 0.24; countWeights.park = 0.09 }
  if (macro.macroType === 'gardenCity') { countWeights.park = 0.17; countWeights.industrial *= 0.4 }
  const countRng = mkRng(deriveSeed(seed, 'district-counts'))
  const typeCounts = distributeTypeCounts(types, M, macro, params, countWeights, countRng)
  // Sicherstellen, dass jede aktive Typanzahl >=1 und Summe = M.
  const typeOf = new Array(M).fill(null)
  const used = new Set()
  const coreByRank = macro.cores.slice().sort((a, b) => a.rank - b.rank)
  const coreCenters = coreByRank.map(c => c.center)
  const minCoreDist = c => coreCenters.reduce((m, p) => Math.min(m, dist(c, p)), Infinity)
  const regionJitter = regionRecords.map(() => 0.5 - countRng())
  const clusterHasType = {}
  const markCluster = (ci, type) => {
    if (!clusterHasType[type]) clusterHasType[type] = new Set()
    clusterHasType[type].add(ci)
  }
  const pickBest = (candidates, scoreFn) => {
    let best = -1
    let bestScore = -Infinity
    for (const idx of candidates) {
      const s = scoreFn(idx)
      if (s > bestScore) { bestScore = s; best = idx }
    }
    return best
  }
  // 1) Innenstadtviertel: je Kern das zentrumsnaechste Viertel im Kern-Cluster.
  let downtownLeft = typeCounts.downtown || 0
  for (let r = 0; r < coreByRank.length && downtownLeft > 0; r++) {
    const coreClusterIndex = coreByRank[r].clusterIndex
    const cands = regionRecords.filter(x => x.clusterIndex === coreClusterIndex && !used.has(x.index)).map(x => x.index)
    if (!cands.length) continue
    const best = pickBest(cands, idx => -dist(regionRecords[idx].centroid, coreByRank[r].center))
    typeOf[best] = 'downtown'
    used.add(best)
    markCluster(regionRecords[best].clusterIndex, 'downtown')
    downtownLeft--
  }
  // Falls weniger Kernviertel als Downtown-Slots: Restlichen Kern-Clustern zuordnen.
  while (downtownLeft > 0) {
    const cands = regionRecords.filter(x => !used.has(x.index) && x.clusterIndex >= 0 && macro.planningShells[x.clusterIndex].role === 'core').map(x => x.index)
    if (!cands.length) break
    const best = pickBest(cands, idx => -minCoreDist(regionRecords[idx].centroid))
    typeOf[best] = 'downtown'
    used.add(best)
    markCluster(regionRecords[best].clusterIndex, 'downtown')
    downtownLeft--
  }
  // 2) Industrie: bevorzugt aussen liegende Viertel in verschiedenen Clustern.
  const assignSpread = (type, count, scoreFn) => {
    let left = count
    while (left > 0) {
      const cands = regionRecords.filter(x => !used.has(x.index)).map(x => x.index)
      if (!cands.length) break
      const best = pickBest(cands, idx => {
        const r = regionRecords[idx]
        const spreadBonus = clusterHasType[type] && clusterHasType[type].has(r.clusterIndex) ? -0.10 * params.mapSize : 0
        return scoreFn(r) + spreadBonus + regionJitter[idx] * 0.03 * params.mapSize
      })
      typeOf[best] = type
      used.add(best)
      markCluster(regionRecords[best].clusterIndex, type)
      left--
    }
  }
  if (typeCounts.industrial) {
    assignSpread('industrial', typeCounts.industrial, r => {
      const role = macro.planningShells[r.clusterIndex].role
      const roleBonus = role === 'core' ? -0.05 * params.mapSize : 0.04 * params.mapSize
      return minCoreDist(r.centroid) + roleBonus
    })
  }
  if (typeCounts.commercial) {
    assignSpread('commercial', typeCounts.commercial, r => {
      const cluster = macro.planningShells[r.clusterIndex]
      const coreBonus = cluster.role === 'core' ? 0.07 * params.mapSize : 0
      return -minCoreDist(r.centroid) + coreBonus
    })
  }
  if (typeCounts.park) {
    const totalArea = regionRecords.reduce((s, r) => s + r.area, 0) || 1
    assignSpread('park', typeCounts.park, r => {
      const cluster = macro.planningShells[r.clusterIndex]
      const gardenBonus = cluster.role === 'garden' ? 0.22 * params.mapSize : cluster.role === 'lobe' ? 0.06 * params.mapSize : 0
      const corePenalty = cluster.role === 'core' ? -0.12 * params.mapSize : 0
      const distPref = -Math.abs(minCoreDist(r.centroid) - 0.17 * params.mapSize) * 0.4
      const sizePref = -(r.area / totalArea) * params.mapSize * 0.45
      return gardenBonus + corePenalty + distPref + sizePref
    })
  }
  for (let i = 0; i < M; i++) {
    if (typeOf[i]) continue
    typeOf[i] = 'residential'
    used.add(i)
  }
  // Sicherstellen, dass aktive Typen mit Counts > 0 auch vorkommen.
  for (const t of types) {
    const want = typeCounts[t] || 0
    let have = typeOf.filter(x => x === t).length
    if (have >= want) continue
    // Fehlende Slots von Wohnen oder ueberzaehligen Typen uebernehmen.
    const donors = regionRecords
      .filter(r => typeOf[r.index] === 'residential' || (typeOf[r.index] !== t && (typeOf.filter(x => x === typeOf[r.index]).length) > (typeCounts[typeOf[r.index]] || 0)))
      .map(r => r.index)
    for (const idx of donors) {
      if (have >= want) break
      const old = typeOf[idx]
      if (old === 'downtown' && typeCounts.downtown <= 1) continue
      typeOf[idx] = t
      have++
    }
  }

  // 2B-2: Nachbarschaften berechnen und Typfolge nachbearbeiten, bevor die
  // Vierteleigenschaften und Namen entstehen. Typanzahl und Anker bleiben gleich.
  const adjacency = computeDistrictAdjacency(part, regionRecords)
  refineDistrictTypeArrangement(typeOf, regionRecords, adjacency, params, macro)

  // Viertel-Objekte mit Eigenschaften erzeugen.
  const totalArea = regionRecords.reduce((s, r) => s + r.area, 0) || 1
  const desiredBlockArea = clamp(3900 * (0.85 + params.roadDensity * 0.35) * Math.pow(params.mapSize / 1700, 0.35), 2800, 7600)
  const targetBlockCount = clamp(Math.round(totalArea / desiredBlockArea), 24, 480)
  const baseBlockArea = totalArea / targetBlockCount
  const maxDistrictBlocks = Math.max(4, Math.ceil(targetBlockCount * 0.22))
  // 2B-2: seedabhaengige Koernung der Blockteilung (feine vs. grobere
  // Stadtviertel), damit sich Seeds auch in Blockgroesse und Netzstruktur
  // deutlicher unterscheiden.
  const blockGrainRng = mkRng(deriveSeed(seed, 'block-grain'))
  const blockGrain = 1.0 + blockGrainRng() * 0.28
  const nameRng = mkRng(deriveSeed(seed, 'district-names'))
  const namesByType = {}
  for (const t of TYPE_ORDER) {
    const count = typeOf.filter(x => x === t).length
    if (!count) continue
    namesByType[t] = uniqueNames(NAME_POOLS[t], count, nameRng, DISTRICT_PROFILES[t].label)
  }
  const nameCursor = {}
  const districts = []
  const districtsByFaceId = new Map()
  for (let i = 0; i < M; i++) {
    const r = regionRecords[i]
    const type = typeOf[i]
    const profile = DISTRICT_PROFILES[type]
    const cluster = macro.planningShells[r.clusterIndex]
    const propRng = mkRng(deriveSeed(seed, 'district-props:' + i))
    const cursor = nameCursor[type] || 0
    const name = namesByType[type][cursor] || (profile.label + ' ' + (cursor + 1))
    nameCursor[type] = cursor + 1
    const density = type === 'park' ? 0 : round3(clamp(profile.density * (0.9 + propRng() * 0.2), 0.15, 1.15))
    const factor = BLOCK_SIZE_FACTOR[type] * (0.56 + propRng() * 0.88)
    const cappedFactorArea = Math.max(baseBlockArea * factor, r.area / maxDistrictBlocks)
    const desiredBlockSize = Math.round(clamp(cappedFactorArea * blockGrain, 800, 12000))
    const localBase = LOCAL_STYLE_BY_TYPE[type]
    const collectorBase = COLLECTOR_STYLE_BY_TYPE[type]
    let localStyle = localBase.style
    let localWidth = localBase.width
    let collectorStyle = collectorBase.style
    let collectorWidth = collectorBase.width
    // Leichte Variation der bevorzugten Strassenbreite innerhalb des Typs.
    if (type === 'residential' && propRng() < 0.28) { localStyle = 'access'; localWidth = 5.0 }
    if (type === 'commercial' && propRng() < 0.35) { collectorStyle = 'ring1'; collectorWidth = 8.2 }
    if (type === 'downtown' && propRng() < 0.3) { localStyle = 'side'; localWidth = 7.0 }
    if (type === 'industrial' && propRng() < 0.3) { localStyle = 'outerRing'; collectorStyle = 'industrial'; collectorWidth = 9.2 }
    const coreForCluster = macro.cores.find(c => c.clusterIndex === r.clusterIndex)
    const refPoint = coreForCluster ? coreForCluster.center : cluster.center
    const dRef = dist(refPoint, r.centroid)
    const growthDirection = normAngle(dRef > 8 ? Math.atan2(r.centroid.z - refPoint.z, r.centroid.x - refPoint.x) : cluster.growthAngle)
    const openBase = type === 'park' ? 1.0
      : clamp(profile.greenFactor + (params.openSpaceShare - 0.16) * 0.45 + (propRng() - 0.5) * 0.05, 0.025, 0.5)
    const parkingFactor = PARKING_DEMAND_FACTOR[type]
    const parkingSpots = Math.max(0, Math.round(r.area * density * parkingFactor / 26 * (0.85 + propRng() * 0.3)))
    const neighborDistricts = [...adjacency[i].entries()]
      .sort((a, b) => (b[1] - a[1]) || (a[0] - b[0]))
      .map(([j, len]) => ({
        index: j,
        id: 'district-' + j,
        type: typeOf[j],
        sharedBoundary: round1(len),
      }))
    const district = {
      id: 'district-' + i,
      index: i,
      name,
      label: profile.label,
      type,
      color: profile.color,
      profile,
      centroid: { ...r.centroid },
      seedCentroid: { ...r.centroid },
      area: Math.round(r.area),
      regionFaceId: r.faceId,
      regionPolygon: r.polygon.map(p => ({ x: p.x, z: p.z })),
      regionBBox: r.bbox,
      clusterId: cluster.id,
      clusterIndex: r.clusterIndex,
      clusterRole: cluster.role,
      neighbors: neighborDistricts,
      coreId: coreForCluster ? coreForCluster.id : cluster.coreId,
      coreRank: coreForCluster ? coreForCluster.rank : null,
      blockIds: [],
      blockCount: 0,
      // Eigenschaften fuer die folgende Strassen- und Gebietsplanung:
      density,
      desiredBlockSize,
      desiredBlockSizeRange: [Math.round(desiredBlockSize * 0.7), Math.round(desiredBlockSize * 1.4)],
      preferredStreetWidths: [round1(localWidth), round1(collectorWidth)],
      preferredLocalStyle: localStyle,
      preferredCollectorStyle: collectorStyle,
      growthDirection: round3(growthDirection),
      openSpaceTarget: round3(openBase),
      parkingDemand: parkingSpots,
      parkingDemandPerBlock: Math.max(0, Math.round(parkingSpots / Math.max(1, Math.round(r.area / desiredBlockSize)))),
      centerDistance: round1(dist(r.centroid, macro.center)),
    }
    districts.push(district)
    districtsByFaceId.set(r.faceId, district)
  }
  macro.districtPlan = {
    districtCount: districts.length,
    activeTypes: types.slice(),
    typeCounts: { ...typeCounts },
    clusterSlots: slots.slice(),
    crossNodes: crossInfos.map(c => ({ clusterIndex: c.clusterIndex, center: c.center, centerVertexId: c.centerVertexId })),
    districts: districts.map(d => ({
      id: d.id,
      index: d.index,
      type: d.type,
      name: d.name,
      clusterIndex: d.clusterIndex,
      coreRank: d.coreRank,
      area: d.area,
      centroid: { x: round1(d.centroid.x), z: round1(d.centroid.z) },
      desiredBlockSize: d.desiredBlockSize,
      desiredBlockSizeRange: d.desiredBlockSizeRange,
      preferredStreetWidths: d.preferredStreetWidths,
      preferredLocalStyle: d.preferredLocalStyle,
      preferredCollectorStyle: d.preferredCollectorStyle,
      growthDirection: d.growthDirection,
      openSpaceTarget: d.openSpaceTarget,
      parkingDemand: d.parkingDemand,
      density: d.density,
      transitionNeighbors: (d.neighbors || []).filter(n => n.type !== d.type).map(n => ({
        id: n.id, type: n.type, sharedBoundary: n.sharedBoundary,
      })),
    })),
  }
  return {
    part,
    districts,
    districtsByFaceId,
    regions: regionRecords,
    activeTypes: types,
    typeCounts,
    slots,
    crossInfos,
  }
}

// 2B-2: Leitet fuer jeden Block ein weiches Uebergangsfeld aus den Nachbar-
// vierteln ab (Dichte, Gebaeudehoehe, Grundstuecksmassstab, Freiflaechenziel).
// Die harten Viertelgrenzen werden dadurch im Randbereich geglaettet.
export function applyBlockTransitions(blocks, districts, params) {
  const districtById = new Map(districts.map(d => [d.id, d]))
  const falloff = clamp(params.mapSize * 0.045, 55, 95)
  const districtList = districts
  for (const block of blocks) {
    const own = districtById.get(block.districtId)
    if (!own) continue
    let totalW = 0
    let mixSum = 0
    let densityDelta = 0
    let openDelta = 0
    let heightSum = 0
    let widthSum = 0
    let widthDen = 0
    let depthSum = 0
    let depthDen = 0
    let bestNeighbor = null
    let bestW = 0
    for (const other of districtList) {
      if (other.id === own.id) continue
      const d = pointInPolygon(block.centroid, other.regionPolygon)
        ? 0
        : pointToPolygonEdgesDistance(block.centroid, other.regionPolygon).distance
      if (!Number.isFinite(d) || d > falloff * 3.2) continue
      const w = Math.exp(-d / falloff)
      if (w < 0.035) continue
      const contrast = other.type === own.type ? 0.4 : 1
      const eff = w * contrast * (other.type === 'park' ? 0.8 : 1)
      totalW += eff
      mixSum += w * contrast
      densityDelta += eff * (other.density - own.density)
      openDelta += eff * ((other.openSpaceTarget ?? 0) - (own.openSpaceTarget ?? 0))
      heightSum += eff * Math.max(0.55, other.profile.heightMultiplier)
      if (other.profile.plotWidthScale > 0) {
        widthSum += eff * other.profile.plotWidthScale
        widthDen += eff
      }
      if (other.profile.plotDepthScale > 0) {
        depthSum += eff * other.profile.plotDepthScale
        depthDen += eff
      }
      if (w > bestW) { bestW = w; bestNeighbor = other }
    }
    let density = own.density
    let heightMultiplier = own.profile.heightMultiplier
    let openTarget = own.openSpaceTarget ?? params.openSpaceShare
    let widthScale = own.profile.plotWidthScale || 1
    let depthScale = own.profile.plotDepthScale || 1
    if (totalW > 0.001) {
      const strength = Math.min(0.5, 0.5 * clamp(mixSum * 0.85, 0, 1))
      if (own.type !== 'park' && own.density > 0) {
        density = clamp(own.density + (densityDelta / totalW) * strength, 0.12, 1.15)
      }
      heightMultiplier = lerp(own.profile.heightMultiplier, heightSum / totalW, strength)
      openTarget = clamp(openTarget + (openDelta / totalW) * strength, 0.02, 0.9)
      if (widthDen > 0.001) widthScale = clamp(lerp(own.profile.plotWidthScale || 1, widthSum / widthDen, strength * 0.8), 0.72, 1.7)
      if (depthDen > 0.001) depthScale = clamp(lerp(own.profile.plotDepthScale || 1, depthSum / depthDen, strength * 0.8), 0.72, 1.6)
    }
    block.transitionLocal = {
      density: round3(density),
      heightMultiplier: round3(heightMultiplier),
      openTarget: round3(openTarget),
      plotWidthScale: round3(widthScale),
      plotDepthScale: round3(depthScale),
      mix: round3(clamp(mixSum, 0, 1)),
      neighborType: bestNeighbor ? bestNeighbor.type : null,
    }
  }
  return blocks
}

// Unterteilt die Viertelflaechen in Bloecke. Die gemeinsamen Kanten der
// Bloecke werden anschliessend zu Strassen (Stile aus den Viertelprofilen).
export function subdivideDistrictsIntoBlocks(plan, params, options = {}) {
  const { part, districts } = plan
  const seed = params.seed
  const plannedBlocks = []
  const transitionFalloff = clamp(params.mapSize * 0.045, 55, 95)
  // Zentrale Kreuzungen (Grad 4) im Kerncluster nicht durch Blockschnitt zerstoeren:
  // Die vier Viertel bleiben als Viertelgrenzen erhalten; Blockteilung erfolgt
  // innerhalb der Viertel und nutzt bevorzugte Richtungen aus dem Profil.
  for (const district of districts) {
    const face = part.faces.get(district.regionFaceId)
    if (!face) continue
    const rng = mkRng(deriveSeed(seed, 'blocks:' + district.id))
    const target = district.desiredBlockSize
    const neighborDistricts = (district.neighbors || [])
      .map(n => districts[n.index])
      .filter(d => d && d.type !== district.type)
    const targetAreaFor = neighborDistricts.length
      ? (pts, centroid) => {
          let wSum = 0
          let val = 0
          for (const n of neighborDistricts) {
            const d = pointInPolygon(centroid, n.regionPolygon)
              ? 0
              : pointToPolygonEdgesDistance(centroid, n.regionPolygon).distance
            if (!Number.isFinite(d) || d > transitionFalloff * 3) continue
            const w = Math.exp(-d / transitionFalloff)
            if (w < 0.04) continue
            wSum += w
            val += w * n.desiredBlockSize
          }
          if (wSum <= 0) return target
          const mix = 0.4 * Math.min(1, wSum)
          return lerp(target, val / wSum, mix)
        }
      : null
    const angleShift = (rng() - 0.5) * 0.34
    const preferredAngles = [0, 1, 2, 3, 4, 5, 6, 7].map(k => district.growthDirection + angleShift + k * Math.PI / 4)
    const leaves = subdivideBlockFace(part, district.regionFaceId, {
      rng,
      targetArea: target,
      targetAreaFor,
      maxFactor: 1.6,
      minFactor: 0.2,
      minArea: Math.max(1100, target * 0.42),
      maxAspectEdge: district.type === 'industrial' ? 2.5 : 2.7,
      preferredAngles,
      angleJitter: 0.3,
      attempts: 20,
      spreadFactor: plan.blockSpreadFactor ?? 1.6,
      minWidth: district.type === 'park' ? 18 : 0,
    })
    const sorted = leaves
      .map(fid => {
        const f = part.faces.get(fid)
        const polygon = part.polygonOf(f)
        return { fid, area: polygonArea(polygon), centroid: polygonCentroid(polygon) }
      })
      .sort((a, b) => (b.area - a.area) || (a.centroid.x - b.centroid.x) || (a.centroid.z - b.centroid.z))
    for (const leaf of sorted) {
      const f = part.faces.get(leaf.fid)
      f.kind = 'block'
      f.districtIndex = district.index
      f.meta = { districtIndex: district.index, clusterIndex: district.clusterIndex }
      plannedBlocks.push({
        faceId: leaf.fid,
        districtIndex: district.index,
        districtId: district.id,
        clusterIndex: district.clusterIndex,
        face: f,
      })
    }
  }
  return { plannedBlocks }
}
