// Messhelfer fuer CityGen 1.2.1: erzeugt je Stadt die Morphologie-Kennzahlen
// (Kern, Aussenwohnen, Industrie, Gewerbe, Villen, Varianten).
import {
  polygonArea,
  pointInPolygon,
  pointToPolygonEdgesDistance,
} from '../../RuhrCity/src/city/geometry.js'
import { FACILITY_AREA_CAPS, LAYOUT_DEFS } from '../../RuhrCity/src/buildings/complex-fit.js'

export const SF_BUCKETS = [
  ['small', 0, 450],
  ['medium', 450, 800],
  ['large', 800, 1400],
  ['estate', 1400, Infinity],
]

export const RES_BUCKETS = [
  ['small', 0, 450],
  ['medium', 450, 900],
  ['large', 900, Infinity],
]

export const IND_BUCKETS = [
  ['small', 0, 1800],
  ['medium', 1800, 3500],
  ['large', 3500, 6000],
  ['estate', 6000, Infinity],
]

export function median(values) {
  const arr = [...values].filter(Number.isFinite).sort((a, b) => a - b)
  if (!arr.length) return null
  const m = Math.floor(arr.length / 2)
  return arr.length % 2 ? arr[m] : (arr[m - 1] + arr[m]) / 2
}

export function mean(values) {
  const arr = values.filter(Number.isFinite)
  return arr.length ? arr.reduce((s, x) => s + x, 0) / arr.length : null
}

export const r3 = x => (x == null || !Number.isFinite(x) ? null : Math.round(x * 1000) / 1000)

export function polygonGap(a, b) {
  if (!a || !b) return Infinity
  let best = Infinity
  for (const p of a) {
    const d = pointToPolygonEdgesDistance(p, b).distance
    if (d < best) best = d
    if (pointInPolygon(p, b)) return 0
  }
  for (const p of b) {
    const d = pointToPolygonEdgesDistance(p, a).distance
    if (d < best) best = d
    if (pointInPolygon(p, a)) return 0
  }
  return best
}

function bucketStats(bs, parcelById, buckets, extra = null) {
  const out = {}
  for (const [name, lo, hi] of buckets) {
    const arr = bs.filter(b => {
      const area = parcelById.get(b.parcelId).area
      return area >= lo && area < hi
    })
    out[name] = {
      n: arr.length,
      parcelMedian: r3(median(arr.map(b => parcelById.get(b.parcelId).area))),
      builtMedian: r3(median(arr.map(b => b.builtArea))),
      ratioMedian: r3(median(arr.map(b => b.builtArea / parcelById.get(b.parcelId).area))),
      ...(extra ? extra(arr) : {}),
    }
  }
  return out
}

export function measureMorphology(pp, plan) {
  const parBy = new Map(pp.parcels.map(p => [p.id, p]))
  const bs = plan.buildings
  const builtParcel = b => {
    const p = parBy.get(b.parcelId)
    return p && p.utility === 'building'
  }
  const coreBuilt = bs.filter(b => ['coreRow', 'coreStandalone'].includes(b.morphology) && builtParcel(b))
  const coreRowsAll = pp.parcels.filter(p => ['coreRow', 'coreStandalone'].includes(p.morphology) && p.utility === 'building')
  const corePlazas = pp.parcels.filter(p => p.morphology === 'corePlaza')
  const coreAll = coreBuilt.length + corePlazas.length
  const rowB = coreBuilt.filter(b => b.row)

  const rowGroups = new Map()
  for (const b of bs.filter(x => x.row)) {
    const key = b.row.groupId
    if (!rowGroups.has(key)) rowGroups.set(key, [])
    rowGroups.get(key).push(b)
  }
  let pairs = 0
  let attached = 0
  const rowGaps = []
  for (const arr of rowGroups.values()) {
    arr.sort((a, b) => a.row.position - b.row.position)
    for (let i = 1; i < arr.length; i++) {
      if (arr[i].row.position !== arr[i - 1].row.position + 1) continue
      pairs++
      const gap = polygonGap(arr[i].footprint, arr[i - 1].footprint)
      rowGaps.push(gap)
      if (gap <= 0.15) attached++
    }
  }
  // Freistehend laut Plan 2.5 B: > 1,5 m Abstand zu allen Nachbarn im Block
  // (nicht: "nicht in einer Zeile"). Zeilen mit nur einem Gebaeude sind
  // geometrisch freistehend und werden separat gezaehlt.
  const blockBuildings = new Map()
  for (const b of bs) {
    const p = parBy.get(b.parcelId)
    if (!p) continue
    if (!blockBuildings.has(p.blockId)) blockBuildings.set(p.blockId, [])
    blockBuildings.get(p.blockId).push(b)
  }
  let standaloneCount = 0
  let attachedBuildings = 0
  for (const b of coreBuilt) {
    const blockId = parBy.get(b.parcelId).blockId
    let minGap = Infinity
    for (const o of blockBuildings.get(blockId) || []) {
      if (o === b) continue
      const g = polygonGap(b.footprint, o.footprint)
      if (g < minGap) minGap = g
    }
    if (minGap > 1.5) standaloneCount++
    else attachedBuildings++
  }
  const rowGroupArr = [...rowGroups.values()]
  const singleRowBuildings = rowGroupArr.filter(a => a.length === 1).reduce((s, a) => s + a.length, 0)
  const multiRowBuildings = rowGroupArr.filter(a => a.length >= 2).reduce((s, a) => s + a.length, 0)
  const envAreaOf = b => {
    const p = parBy.get(b.parcelId)
    return (p && p.envelope && p.envelope.area) || 0
  }
  const rowDepths = rowB.map(b => b.row.depth)
  const rowCovs = rowB.map(b => b.builtArea / parBy.get(b.parcelId).area)
  const rowFronts = rowB.map(b => b.setbacks.front)
  const core = {
    built: coreBuilt.length,
    parcels: coreRowsAll.length,
    plazas: corePlazas.length,
    plazaShare: r3(corePlazas.length / Math.max(1, coreAll)),
    coverageMean: r3(mean(coreBuilt.map(b => b.coverage))),
    envelopeUseMean: r3(mean(coreBuilt.map(b => b.builtArea / b.maxFootprintArea))),
    maxFootprintUseMean: r3(mean(coreBuilt.map(b => b.builtArea / b.maxFootprintArea))),
    rowShare: r3(rowB.length / Math.max(1, coreBuilt.length)),
    rowShareMulti: r3(multiRowBuildings / Math.max(1, coreBuilt.length)),
    singleRowBuildings,
    multiRowBuildings,
    standaloneCount,
    standaloneShare: r3(standaloneCount / Math.max(1, coreBuilt.length)),
    attachedBuildingsShare: r3(attachedBuildings / Math.max(1, coreBuilt.length)),
    rowDepthMin: rowDepths.length ? r3(Math.min(...rowDepths)) : null,
    rowDepthMean: r3(mean(rowDepths)),
    rowDepthMax: rowDepths.length ? r3(Math.max(...rowDepths)) : null,
    rowCoverageMin: rowCovs.length ? r3(Math.min(...rowCovs)) : null,
    rowCoverageMean: r3(mean(rowCovs)),
    rowCoverageMax: rowCovs.length ? r3(Math.max(...rowCovs)) : null,
    minFrontSetback: rowFronts.length ? r3(Math.min(...rowFronts)) : null,
    frontBelow03: rowFronts.filter(x => x < 0.3).length,
    pairs,
    attachedPairs: attached,
    attachedShare: r3(attached / Math.max(1, pairs)),
    maxRowGap: rowGaps.length ? r3(Math.max(...rowGaps.filter(g => g > 0.15))) : 0,
    storeysMean: r3(mean(coreBuilt.map(b => b.storeys))),
    storeysMin: coreBuilt.length ? Math.min(...coreBuilt.map(b => b.storeys)) : 0,
    storeysMax: coreBuilt.length ? Math.max(...coreBuilt.map(b => b.storeys)) : 0,
    heightMean: r3(mean(coreBuilt.map(b => b.height))),
    heightMax: r3(coreBuilt.length ? Math.max(...coreBuilt.map(b => b.height)) : 0),
    lowRiseShare: r3(coreBuilt.filter(b => b.storeys <= 3).length / Math.max(1, coreBuilt.length)),
    eightShare: r3(coreBuilt.filter(b => b.storeys === 8).length / Math.max(1, coreBuilt.length)),
    types: [...new Set(coreBuilt.map(b => b.type))].sort(),
    subtypes: [...new Set(coreBuilt.map(b => b.subtype))].sort(),
    blocks: pp.blocks.filter(bp => bp.coreRow).length,
    blocksWithCourtOrPlaza: pp.blocks.filter(bp => bp.coreRow && ((bp.courtyards && bp.courtyards.length) || (bp.parcelIds || []).some(id => parBy.get(id)?.morphology === 'corePlaza'))).length,
  }

  const sf = bs.filter(b => b.zone === 'singleFamily')
  const sfBuckets = bucketStats(sf, parBy, SF_BUCKETS, arr => ({
    villaShare: r3(arr.filter(b => b.subtype === 'villa').length / Math.max(1, arr.length)),
    minBuilt: arr.length ? r3(Math.min(...arr.map(b => b.builtArea))) : null,
    gardenMedian: r3(median(arr.map(b => b.gardenArea || 0))),
  }))
  const largeSF = sf.filter(b => parBy.get(b.parcelId).area >= 1000)
  const sfAll = {
    n: sf.length,
    parcelMedian: r3(median(sf.map(b => parBy.get(b.parcelId).area))),
    share800: r3(sf.filter(b => parBy.get(b.parcelId).area >= 800).length / Math.max(1, sf.length)),
    coverageMean: r3(mean(sf.map(b => b.coverage))),
    ratioMedian: r3(median(sf.map(b => b.builtArea / parBy.get(b.parcelId).area))),
    large1000: largeSF.length,
    large1000BuiltMedian: r3(median(largeSF.map(b => b.builtArea))),
    large1000RatioMedian: r3(median(largeSF.map(b => b.builtArea / parBy.get(b.parcelId).area))),
    large1000Under180: largeSF.filter(b => b.builtArea < 180).length,
    large1000Villas: largeSF.filter(b => b.subtype === 'villa').length,
    gardenMedian: r3(median(sf.map(b => b.gardenArea || 0))),
    gardenPositive: sf.every(b => (b.gardenArea || 0) > 0),
    smallMinBuilt: sf.some(b => parBy.get(b.parcelId).area < 450) ? r3(Math.min(...sf.filter(b => parBy.get(b.parcelId).area < 450).map(b => b.builtArea))) : null,
    smallUnder70: sf.filter(b => parBy.get(b.parcelId).area < 450 && b.builtArea < 70).length,
    bucketMedians: SF_BUCKETS.map(([n]) => sfBuckets[n].builtMedian),
  }

  const res = bs.filter(b => b.zone === 'residential')
  const resBuckets = bucketStats(res, parBy, RES_BUCKETS)
  const resAll = {
    n: res.length,
    coverageMean: r3(mean(res.map(b => b.coverage))),
    storeysMean: r3(mean(res.map(b => b.storeys))),
    builtMedians: RES_BUCKETS.map(([n]) => resBuckets[n].builtMedian),
  }

  // Regulaere Industrie-/Logistikgebaeude (Parzellen der Zonen industrial und
  // logistics) getrennt von Einrichtungsgebaeuden (civic, u. a. logisticsHub
  // und industryPark) auswerten. Hallenstatistik nur auf den regulaeren
  // Hallen; Einrichtungs-Hallen werden separat und zusaetzlich gesamt gezeigt.
  const isHall = b => b.type === 'industrialHall' || b.type === 'warehouse'
  const isIndFacility = b => !!(b.facility && ['logisticsHub', 'industryPark'].includes(b.facility.type))
  const indRegular = bs.filter(b => ['industrial', 'logistics'].includes(b.zone))
  const indFacility = bs.filter(isIndFacility)
  const ind = bs.filter(b => ['industrial', 'logistics'].includes(b.zone) || isIndFacility(b))
  const indBuckets = bucketStats(indRegular, parBy, IND_BUCKETS)
  const indBucketsAll = bucketStats(ind, parBy, IND_BUCKETS)
  const yardReq = indRegular.filter(b => parBy.get(b.parcelId).area > 2500)
  const yardAreaOf = b => (b.yardParts && b.yardParts.length) ? b.yardParts.reduce((s, p) => s + p.area, 0) : (b.yard ? b.yard.area : 0)
  const hasYard = b => !!(b.yard || (b.yardParts && b.yardParts.length))
  const functional = indRegular.map(b => {
    const open = b.openSpaceArea
    const yard = yardAreaOf(b)
    const park = b.parking ? b.parking.area : 0
    const drive = b.driveway ? b.driveway.area : 0
    return open > 0 ? (yard + park + drive) / open : 0
  })
  const big = indRegular.filter(b => parBy.get(b.parcelId).area >= 3000)
  const regularHalls = indRegular.filter(isHall)
  const facilityHalls = indFacility.filter(isHall)
  // Plan 2.5 E: Hallen "Bauflaeche >= 60 % ihres Baufensters" (parcel.envelope),
  // nicht maxFootprintArea. Die Ausnutzung von maxFootprintArea ist eine
  // eigene Kennzahl (envelopeUseMedian, Plan-Ziel >= 0,62).
  const hallShare60 = arr => arr.length ? r3(arr.filter(b => b.builtArea >= 0.6 * envAreaOf(b)).length / arr.length) : null
  const indAll = {
    n: ind.length,
    regularN: indRegular.length,
    facilityN: indFacility.length,
    coverageMean: r3(mean(indRegular.map(b => b.coverage))),
    coverageMeanAll: r3(mean(ind.map(b => b.coverage))),
    envelopeUseMedian: r3(median(indRegular.map(b => b.builtArea / b.maxFootprintArea))),
    envelopeUseMedianAll: r3(median(ind.map(b => b.builtArea / b.maxFootprintArea))),
    bucketMedians: IND_BUCKETS.map(([n]) => indBuckets[n].builtMedian),
    bucketMediansAll: IND_BUCKETS.map(([n]) => indBucketsAll[n].builtMedian),
    large3000: big.length,
    large3000Under1000: big.filter(b => b.builtArea < 1000).length,
    large3000Under500: big.filter(b => b.builtArea < 500).length,
    functionalShareMean: r3(mean(functional)),
    functionalMin: functional.length ? r3(Math.min(...functional)) : null,
    functionalShare55: r3(functional.filter(v => v >= 0.55).length / Math.max(1, functional.length)),
    yardCount: indRegular.filter(hasYard).length,
    yardCountFacility: indFacility.filter(hasYard).length,
    yardPartCount: indRegular.reduce((s, b) => s + (b.yardParts ? b.yardParts.length : (b.yard ? 1 : 0)), 0),
    yardRequired: yardReq.length,
    yardRequiredMissing: yardReq.filter(b => !hasYard(b)).length,
    hallN: regularHalls.length,
    hallBelow60: regularHalls.filter(b => b.builtArea < 0.6 * envAreaOf(b)).map(b => ({ id: b.id, builtArea: b.builtArea, envelopeArea: r3(envAreaOf(b)), maxFootprintArea: b.maxFootprintArea, share: r3(b.builtArea / Math.max(1, envAreaOf(b))) })),
    hallEnvelope60Share: hallShare60(regularHalls),
    facilityHallN: facilityHalls.length,
    facilityHallEnvelope60Share: hallShare60(facilityHalls),
    hallEnvelope60ShareInclFacilities: hallShare60([...regularHalls, ...facilityHalls]),
  }

  const comm = bs.filter(b => b.zone === 'commercial')
  const commercial = {
    n: comm.length,
    coverageMean: r3(mean(comm.map(b => b.coverage))),
    envelope60Share: r3(comm.filter(b => b.builtArea >= 0.6 * envAreaOf(b)).length / Math.max(1, comm.length)),
    envelopeUseMean: r3(mean(comm.map(b => b.builtArea / Math.max(1, envAreaOf(b))))),
  }
  const fac = bs.filter(b => b.facility)
  const facilities = {
    n: fac.length,
    // Plan 2.5 E: mittlere Baufenster-Ausnutzung >= 0,55 (parcel.envelope).
    envelopeUseMean: r3(mean(fac.map(b => b.builtArea / Math.max(1, envAreaOf(b))))),
    maxFootprintUseMean: r3(mean(fac.map(b => b.builtArea / b.maxFootprintArea))),
  }
  // --- Building-Plan 1.2.2: additive Grundriss-Kennzahlen -------------------
  // Bestehende Kennzahlen oben bleiben unveraendert; dieser Block ergaenzt
  // Layouts, Ladezonen, Hof-Flaechen und die funktionalen Obergrenzen.
  const layoutOf = b => b.layout || b.shape
  const layoutCounts = arr => {
    const o = {}
    for (const b of arr) { const k = layoutOf(b); o[k] = (o[k] || 0) + 1 }
    return o
  }
  const shapeCounts = arr => {
    const o = {}
    for (const b of arr) o[b.shape] = (o[b.shape] || 0) + 1
    return o
  }
  const fitStats = arr => ({
    n: arr.length,
    builtAreaMean: r3(mean(arr.map(b => b.builtArea))),
    builtAreaMedian: r3(median(arr.map(b => b.builtArea))),
    envelopeUseMean: r3(mean(arr.map(b => b.builtArea / Math.max(1, envAreaOf(b))))),
    envelopeUseMedian: r3(median(arr.map(b => b.builtArea / Math.max(1, envAreaOf(b))))),
    envelope60Share: hallShare60(arr),
    multiPart: arr.filter(b => b.parts && b.parts.length > 1).length,
    rotated: arr.filter(b => b.frame && b.frame.axisKind && b.frame.axisKind !== 'frontage').length,
    layouts: layoutCounts(arr),
    shapes: shapeCounts(arr),
  })
  const facilitiesOnly = bs.filter(b => b.facility)
  const yardBiz = indRegular.concat(bs.filter(b => b.facility && ['logisticsHub', 'industryPark'].includes(b.facility.type)))
  const yardPartsOf = b => (b.yardParts && b.yardParts.length) ? b.yardParts : (b.yard ? [b.yard] : [])
  const loadingParts = arr => arr.flatMap(b => yardPartsOf(b).filter(y => y.use === 'ladezone'))
  const useArea = (arr, use) => r3(arr.reduce((s, b) => s + yardPartsOf(b).filter(y => y.use === use).reduce((x, y) => x + (y.area || 0), 0), 0))
  const facilityByType = {}
  for (const type of Object.keys(FACILITY_AREA_CAPS)) {
    const arr = facilitiesOnly.filter(b => b.facility.type === type)
    const cap = FACILITY_AREA_CAPS[type]
    facilityByType[type] = {
      n: arr.length,
      cap,
      builtAreaMean: r3(mean(arr.map(b => b.builtArea))),
      builtAreaMedian: r3(median(arr.map(b => b.builtArea))),
      builtAreaMax: arr.length ? r3(Math.max(...arr.map(b => b.builtArea))) : null,
      envelopeUseMean: r3(mean(arr.map(b => b.builtArea / Math.max(1, envAreaOf(b))))),
      overCap: arr.filter(b => b.builtArea > cap + 0.15).length,
      multiPart: arr.filter(b => b.parts && b.parts.length > 1).length,
      layouts: layoutCounts(arr),
    }
  }
  const courtyardBuildings = bs.filter(b => b.courtyard)
  const facilityCourtyards = courtyardBuildings.filter(b => b.facility)
  const buildingFit = {
    halls: fitStats(regularHalls),
    facilityHalls: fitStats(facilityHalls),
    allHalls: fitStats([...regularHalls, ...facilityHalls]),
    facilities: {
      ...fitStats(facilitiesOnly),
      overCap: facilitiesOnly.filter(b => FACILITY_AREA_CAPS[b.facility.type] !== undefined && b.builtArea > FACILITY_AREA_CAPS[b.facility.type] + 0.15).length,
      withCourtyard: facilitiesOnly.filter(b => b.courtyard).length,
      courtyardArea: r3(facilitiesOnly.reduce((s, b) => s + (b.courtyardArea || 0), 0)),
      byType: facilityByType,
    },
    layouts: {
      byLayout: layoutCounts(bs),
      known: Object.keys(LAYOUT_DEFS),
      complex: bs.filter(b => !['rect', 'lShape', 'tShape', 'uShape', 'courtyard', 'campus'].includes(layoutOf(b))).length,
      sumByLayout: bs.length,
    },
    courtyards: {
      buildings: courtyardBuildings.length,
      area: r3(courtyardBuildings.reduce((s, b) => s + (b.courtyardArea || 0), 0)),
      facilityBuildings: facilityCourtyards.length,
      facilityArea: r3(facilityCourtyards.reduce((s, b) => s + (b.courtyardArea || 0), 0)),
    },
    loading: {
      hallYardBuildings: yardBiz.filter(hasYard).length,
      hallWithLoadingZone: yardBiz.filter(b => yardPartsOf(b).some(y => y.use === 'ladezone')).length,
      loadingZoneParts: loadingParts(yardBiz).length,
      loadingZoneArea: useArea(yardBiz, 'ladezone'),
      rangierenArea: useArea(yardBiz, 'rangieren'),
      lagerArea: useArea(yardBiz, 'lager'),
      yardArea: r3(yardBiz.reduce((s, b) => s + yardPartsOf(b).reduce((x, y) => x + (y.area || 0), 0), 0)),
      loadingZoneExceptions: yardBiz.filter(b => b.loadingZoneException).length,
      loadingZoneMissing: yardBiz.filter(b => b.loadingZoneMissing).length,
    },
  }
  const villas = bs.filter(b => b.subtype === 'villa')
  const overall = {
    buildings: bs.length,
    builtArea: plan.stats.builtArea,
    gfa: plan.stats.gfa,
    storeysMean: r3(mean(bs.map(b => b.storeys))),
    heightMean: r3(mean(bs.map(b => b.height))),
    villaShareAll: r3(villas.length / Math.max(1, bs.length)),
    villaCount: villas.length,
    villa3Share: r3(villas.filter(b => b.storeys === 3).length / Math.max(1, villas.length)),
    sfShareOfResidential: r3(sf.length / Math.max(1, sf.length + res.length)),
    villaGarageShare: r3(villas.filter(b => b.garage).length / Math.max(1, villas.length)),
    villaTerraceShare: r3(villas.filter(b => b.terrace).length / Math.max(1, villas.length)),
    villaBalconyShare: r3(villas.filter(b => b.balconies && b.balconies.length).length / Math.max(1, villas.length)),
    villaShapes: [...new Set(villas.map(b => b.shape))].sort(),
    villaRoofs: [...new Set(villas.map(b => b.roof.type))].sort(),
    withYard: bs.filter(hasYard).length,
    withGarage: bs.filter(b => b.garage).length,
    withTerrace: bs.filter(b => b.terrace).length,
    withBalcony: bs.filter(b => b.balconies && b.balconies.length).length,
    unplaced: plan.stats.unplacedBuildable,
    unplacedByReason: plan.stats.unplacedByReason,
    parcels: pp.stats.parcels,
    builtParcels: plan.stats.buildings,
    buildableParcels: plan.stats.buildableParcels,
    droppedResidualArea: pp.stats.droppedResidualArea,
    droppedResidualCells: pp.stats.droppedResidualCells,
    courtyardArea: pp.stats.courtyardArea,
    courtyardBlocks: pp.blocks.filter(bp => bp.courtyardArea > 0).length,
  }
  return {
    variant: plan.variant,
    parcelSignature: pp.signature,
    buildingSignature: plan.signature,
    core, sfBuckets, sfAll, resBuckets, resAll, indBuckets, indAll, commercial, facilities, overall,
    uses: {
      residential: bs.filter(b => b.category === 'residential').length,
      commercial: bs.filter(b => ['commercial', 'retail'].includes(b.category)).length,
      industrial: bs.filter(b => ['industrial', 'logistics'].includes(b.category)).length,
      public: bs.filter(b => b.category === 'public').length,
    },
    buildingTypes: plan.stats.byType,
    buildingShapes: plan.stats.byShape,
    buildingLayouts: plan.stats.byLayout || {},
    buildingFit,
    rawAreaCheck: r3(bs.reduce((s, b) => s + polygonArea(b.footprint), 0)),
  }
}
