// Messhilfe zum Aenderungsvorschlag 2027-01-01 (kein Spielcode).
// Aufruf: node docs/plans/2027-01-01-citygen-v1.2.1-gebaeudegrundrisse-messung.mjs [> datei.json]
// Erzeugt die in Abschnitt 2.2 des Vorschlags genannten Naeherungswerte.
import { generateCity } from '../../RuhrCity/src/city/city-generator.js'
import { resolveMapSelection, buildOrganicGenerationInput } from '../../RuhrCity/src/maps/map-manager.js'
import { attachParcelPlan } from '../../RuhrCity/src/parcels/parcel-generator.js'
import { attachBuildingPlan } from '../../RuhrCity/src/buildings/building-generator.js'
import { polygonArea, polygonCentroid, polygonBoundingBox } from '../../RuhrCity/src/city/geometry.js'

const VARIANTS = ['standard', 'metropolis', 'gardenCity', 'industryHub']
const RES = 1.0
const MIN_DIM = 5.5
const ANGLES = []
for (let a = 0; a < 180; a += 5) ANGLES.push(a)

const median = a => {
  if (!a.length) return null
  const s = [...a].sort((x, y) => x - y)
  const m = s.length >> 1
  return +(s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2).toFixed(3)
}
const mean = a => a.length ? +(a.reduce((s, v) => s + v, 0) / a.length).toFixed(3) : null
const share = (a, f) => a.length ? +(a.filter(f).length / a.length).toFixed(3) : null

function rotatePoints(points, center, angleDeg) {
  const t = angleDeg * Math.PI / 180
  const c = Math.cos(t), s = Math.sin(t)
  return points.map(p => {
    const dx = p.x - center.x, dz = p.z - center.z
    return { x: dx * c + dz * s, z: -dx * s + dz * c }
  })
}

// Rastert das Polygon (Zellmittelpunkte) und sucht das groesste Rechteck
// mit Mindestkante; danach werden bis zu drei disjunkte Rechtecke gepackt.
function fitRects(polygon, angleDeg, minDim = MIN_DIM, res = RES, maxRects = 3) {
  const center = polygonCentroid(polygon)
  const pts = rotatePoints(polygon, center, angleDeg)
  const bb = polygonBoundingBox(pts)
  const cols = Math.max(1, Math.floor((bb.maxX - bb.minX) / res))
  const rows = Math.max(1, Math.floor((bb.maxZ - bb.minZ) / res))
  if (cols * rows > 90000) return null
  const mask = new Uint8Array(cols * rows)
  for (let r = 0; r < rows; r++) {
    const z = bb.minZ + (r + 0.5) * res
    const xs = []
    for (let i = 0; i < pts.length; i++) {
      const a = pts[i], b = pts[(i + 1) % pts.length]
      if ((a.z > z) === (b.z > z)) continue
      const t = (z - a.z) / (b.z - a.z)
      xs.push(a.x + (b.x - a.x) * t)
    }
    xs.sort((a, b) => a - b)
    for (let k = 0; k + 1 < xs.length; k += 2) {
      const c0 = Math.max(0, Math.ceil((xs[k] - bb.minX) / res - 0.5))
      const c1 = Math.min(cols - 1, Math.floor((xs[k + 1] - bb.minX) / res - 0.5))
      for (let c = c0; c <= c1; c++) mask[r * cols + c] = 1
    }
  }
  const minCells = Math.ceil(minDim / res - 1e-6)
  const heights = new Int32Array(cols)
  const areas = []
  let prev = 0
  for (let pass = 0; pass < maxRects; pass++) {
    heights.fill(0)
    let best = { area: 0, r0: 0, r1: 0, c0: 0, c1: 0 }
    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) heights[c] = mask[r * cols + c] ? heights[c] + 1 : 0
      const stack = []
      for (let c = 0; c <= cols; c++) {
        const h = c === cols ? 0 : heights[c]
        let start = c
        while (stack.length && stack[stack.length - 1].h > h) {
          const top = stack.pop()
          const w = c - top.start
          if (top.h >= minCells && w >= minCells && top.h * w > best.area) {
            best = { area: top.h * w, r0: r - top.h + 1, r1: r + 1, c0: top.start, c1: c }
          }
          start = top.start
        }
        if (!stack.length || stack[stack.length - 1].h < h) stack.push({ h, start })
      }
    }
    if (!best.area) break
    prev += best.area * res * res
    areas.push(+(best.area * res * res).toFixed(1))
    for (let r = best.r0; r < best.r1; r++) for (let c = best.c0; c < best.c1; c++) mask[r * cols + c] = 0
  }
  return { rects: areas, total: +(prev || 0).toFixed(1) }
}

function bestFit(polygon, localAngle) {
  let bestLocal = 0, bestLocal2 = 0, bestLocal3 = 0
  let bestFree = 0, bestFree3 = 0, bestAngle = localAngle
  const angles = [...new Set([localAngle, ...ANGLES])]
  for (const a of angles) {
    const f = fitRects(polygon, a)
    if (!f) continue
    const r1 = f.rects[0] || 0
    const r2 = r1 + (f.rects[1] || 0)
    const r3 = f.rects.reduce((s, v) => s + v, 0)
    if (Math.abs(a - localAngle) < 1e-6 || localAngle === null) {
      bestLocal = r1; bestLocal2 = r2; bestLocal3 = r3
    }
    if (r1 > bestFree) { bestFree = r1; bestAngle = a }
    if (r3 > bestFree3) bestFree3 = r3
  }
  return { bestLocal, bestLocal2, bestLocal3, bestFree, bestFree3, bestAngle }
}

function summarize(rows) {
  return {
    n: rows.length,
    envelopeMedian: median(rows.map(r => r.envelopeArea)),
    currentMedian: median(rows.map(r => r.ratio)),
    currentMean: mean(rows.map(r => r.ratio)),
    current60: share(rows, r => r.ratio >= 0.6),
    current55: share(rows, r => r.ratio >= 0.55),
    rectLocalMedian: median(rows.map(r => r.rectLocal / r.envelopeArea)),
    rectLocal60: share(rows, r => r.rectLocal / r.envelopeArea >= 0.6),
    rectFreeMedian: median(rows.map(r => r.rectFree / r.envelopeArea)),
    rectFree60: share(rows, r => r.rectFree / r.envelopeArea >= 0.6),
    pack2LocalMedian: median(rows.map(r => r.pack2Local / r.envelopeArea)),
    pack2Local60: share(rows, r => r.pack2Local / r.envelopeArea >= 0.6),
    pack3LocalMedian: median(rows.map(r => r.pack3Local / r.envelopeArea)),
    pack3Local60: share(rows, r => r.pack3Local / r.envelopeArea >= 0.6),
    pack3FreeMedian: median(rows.map(r => r.pack3Free / r.envelopeArea)),
    pack3Free60: share(rows, r => r.pack3Free / r.envelopeArea >= 0.6),
    pack3Local55: share(rows, r => r.pack3Local / r.envelopeArea >= 0.55),
    pack3Free55: share(rows, r => r.pack3Free / r.envelopeArea >= 0.55),
  }
}

const out = {}
for (const variant of VARIANTS) {
  const t0 = Date.now()
  const city = generateCity(buildOrganicGenerationInput(resolveMapSelection({ kind: 'organic', variant })))
  const pp = attachParcelPlan(city)
  const plan = attachBuildingPlan(city)
  const parBy = new Map(pp.parcels.map(p => [p.id, p]))
  const halls = []
  const facilities = []
  for (const b of plan.buildings) {
    const p = parBy.get(b.parcelId)
    if (!p || !p.envelope) continue
    const envArea = polygonArea(p.envelope.polygon)
    if (!(envArea > 1)) continue
    const isRegularHall = ['industrial', 'logistics'].includes(b.zone) && !b.facility && ['industrialHall', 'warehouse'].includes(b.type)
    const isFacility = !!b.facility
    if (!isRegularHall && !isFacility) continue
    const f = bestFit(p.envelope.polygon, b.frame.angle * 180 / Math.PI)
    const row = {
      id: b.id, parcelId: p.id, parcelArea: p.area, envelopeArea: +envArea.toFixed(1),
      builtArea: b.builtArea, ratio: +(b.builtArea / envArea).toFixed(3),
      shape: b.shape, type: b.type, subtype: b.subtype, facilityType: b.facility ? b.facility.type : null,
      rectLocal: f.bestLocal, pack2Local: f.bestLocal2, pack3Local: f.bestLocal3,
      rectFree: f.bestFree, pack3Free: f.bestFree3, bestAngle: f.bestAngle,
    }
    if (isRegularHall) halls.push(row)
    if (isFacility) facilities.push(row)
  }
  const facByType = {}
  for (const r of facilities) {
    if (!facByType[r.facilityType]) facByType[r.facilityType] = []
    facByType[r.facilityType].push(r)
  }
  out[variant] = {
    halls: { summary: summarize(halls), rows: halls },
    facilities: { summary: summarize(facilities), byType: Object.fromEntries(Object.entries(facByType).map(([k, v]) => [k, summarize(v)])), rows: facilities },
    elapsedMs: Date.now() - t0,
  }
}
console.log(JSON.stringify(out, null, 2))
