// Organischer Strassennetz-Generator auf Basis des Phase-2-Road-Network-Systems.
// Phase 2B: Das Netz entsteht aus der geplanten Makroform und den vorab
// festgelegten Vierteln. Die Viertelregionen werden in konvexe Bloecke geteilt;
// gemeinsame Blockkanten werden zu Strassen, deren Stile und Breiten aus den
// Viertelprofilen stammen. Verbindungskorridore, Zufahrten, Ausfallstrassen,
// Rampen und Parkhaeuser werden an das bestehende RoadNetworkManager-System
// angebunden. Reine Datenlogik: kein Three.js, kein DOM, kein Legacy-Spiel.
import { RoadNetworkManager } from '../map/road-network-manager.js'
import { SCHEMA_VERSIONS } from '../map/design-specs.js'
import { INTERSECTION_TYPES, classifyTurn, dot2, layerElevation, normalize2 } from '../map/network-types.js'
import { chooseManeuvers, getTemplate } from '../map/intersection-templates.js'
import {
  capturePlannedTopologyDiagnostics,
  annotatePlannedTopologyDiagnostics,
  applyPlannedTopologySelection,
  capturePostRelaxTopologyDiagnostics,
  captureBuiltTopologyDiagnostics,
  finalizeTopologyDiagnostics,
  classifyNodeTopology,
} from '../map/intersection-topology-diagnostics.js'
import { createRng } from '../core/rng.js'
import { deriveSeed } from './city-parameters.js'
import { generateParkingGarage, generateUndergroundGarage } from './parking-garage-generator.js'
import {
  TAU,
  clamp,
  dist,
  convexHull,
  rectPolygon,
  distancePointToSegment,
  segmentDistance,
  polygonsOverlap,
  pointInPolygon,
  pointToPolygonEdgesDistance,
  convexHull as hullPoints,
  polygonArea,
  polygonCentroid,
} from './geometry.js'
import { extractBlocks } from './block-generator.js'
import { planMacroForm, summarizeMacroForm } from './macro-form.js'
import {
  planDistrictsForMacro,
  subdivideDistrictsIntoBlocks,
} from './district-planner.js'
import {
  collectFaceEdges,
  insertPointOnFaceEdge,
  findBoundaryEdgeForPoint,
  propagateVerticesOnEdges,
  crossSplitFace,
  previewClipSplit,
  splitFaceByLine,
} from './planar-subdivision.js'

const now = () => (typeof performance !== 'undefined' ? performance.now() : Date.now())

function seededRng(seed) {
  const r = createRng(seed)
  return () => r.next()
}

// Strassenstile: Breite, Spuranzahl, Gehwegbreite, Markierungsart und Farbe
// werden gemeinsam definiert, damit Darstellung und Lane-Daten uebereinstimmen.
export const ROAD_STYLE_DEFS = Object.freeze({
  main6: { label: '6-spurige Hauptachse', roadType: 'main', laneCount: 6, width: 21.0, sidewalkWidth: 3.2, marking: 'dualCarriageway', medianWidth: 1.4, speedLimit: 50, color: '#ffb347' },
  main4: { label: '4-spurige Hauptachse', roadType: 'main', laneCount: 4, width: 14.6, sidewalkWidth: 2.8, marking: 'dualCarriageway', medianWidth: 1.0, speedLimit: 50, color: '#ffc56b' },
  main2: { label: 'Hauptstrasse (2-spurig)', roadType: 'main', laneCount: 2, width: 8.2, sidewalkWidth: 2.2, marking: 'centerSolid', medianWidth: 0, speedLimit: 50, color: '#f59e0b' },
  innerRing: { label: 'Innenstadtachse', roadType: 'main', laneCount: 4, width: 15.2, sidewalkWidth: 3.0, marking: 'dualCarriageway', medianWidth: 1.0, speedLimit: 40, color: '#ffd166' },
  beltRing: { label: 'Quartierachse', roadType: 'main', laneCount: 4, width: 14.0, sidewalkWidth: 2.8, marking: 'dualCarriageway', medianWidth: 1.0, speedLimit: 50, color: '#f6c453' },
  arterialOut: { label: 'Ausfallstrasse', roadType: 'main', laneCount: 4, width: 14.6, sidewalkWidth: 2.4, marking: 'dualCarriageway', medianWidth: 1.0, speedLimit: 60, color: '#e8a23a' },
  sideInner: { label: 'Innenstadtstrasse', roadType: 'side', laneCount: 2, width: 8.0, sidewalkWidth: 2.4, marking: 'centerDashed', medianWidth: 0, speedLimit: 30, color: '#7dd3fc' },
  side: { label: 'Nebenstrasse', roadType: 'side', laneCount: 2, width: 7.0, sidewalkWidth: 1.8, marking: 'centerDashed', medianWidth: 0, speedLimit: 40, color: '#93c5fd' },
  collector2: { label: 'Sammelstrasse', roadType: 'side', laneCount: 2, width: 7.2, sidewalkWidth: 1.9, marking: 'centerDashed', medianWidth: 0, speedLimit: 40, color: '#0ea5e9' },
  collector4: { label: '4-spurige Sammelachse', roadType: 'side', laneCount: 4, width: 12.8, sidewalkWidth: 2.2, marking: 'dualCarriageway', medianWidth: 0.6, speedLimit: 50, color: '#38bdf8' },
  ring1: { label: 'Quartiersstrasse', roadType: 'side', laneCount: 2, width: 8.2, sidewalkWidth: 2.2, marking: 'centerDashed', medianWidth: 0, speedLimit: 40, color: '#67e8f9' },
  residential: { label: 'Wohnstrasse', roadType: 'residential', laneCount: 2, width: 5.8, sidewalkWidth: 1.4, marking: 'none', medianWidth: 0, speedLimit: 30, color: '#86efac' },
  woonerf: { label: 'Wohnhof/Spielstrasse', roadType: 'residential', laneCount: 2, width: 4.5, sidewalkWidth: 0.3, marking: 'none', medianWidth: 0, speedLimit: 20, color: '#a7f3d0' },
  industrial: { label: 'Industriestrasse', roadType: 'industrial', laneCount: 2, width: 9.2, sidewalkWidth: 1.0, marking: 'centerSolid', medianWidth: 0, speedLimit: 40, color: '#fca5a5' },
  outerRing: { label: 'Gewerbliche Sammelstrasse', roadType: 'industrial', laneCount: 2, width: 9.0, sidewalkWidth: 1.0, marking: 'centerSolid', medianWidth: 0, speedLimit: 40, color: '#fdba74' },
  access: { label: 'Zufahrt', roadType: 'access', laneCount: 2, width: 5.0, sidewalkWidth: 0.6, marking: 'none', medianWidth: 0, speedLimit: 30, color: '#d6c7a1' },
  ramp: { label: 'Rampe', roadType: 'ramp', laneCount: 2, width: 7.0, sidewalkWidth: 0.4, marking: 'rampEdge', medianWidth: 0, speedLimit: 30, color: '#f472b6' },
  upperDeck: { label: 'Obere Strasse (Bruecke)', roadType: 'parking', laneCount: 2, width: 7.0, sidewalkWidth: 0.5, marking: 'rampEdge', medianWidth: 0, speedLimit: 20, color: '#c084fc' },
  garageAisle: { label: 'Parkhaus-Aisle (Einbahn)', roadType: 'parking', laneCount: 1, width: 3.0, sidewalkWidth: 0.25, marking: 'rampEdge', medianWidth: 0, speedLimit: 20, color: '#a78bfa' },
  garageUnderground: { label: 'Tiefgaragen-Aisle (Einbahn)', roadType: 'underground', laneCount: 1, width: 3.0, sidewalkWidth: 0.2, marking: 'centerDashed', medianWidth: 0, speedLimit: 15, color: '#64748b' },
  garageRamp: { label: 'Parkhaus-Rampe', roadType: 'ramp', laneCount: 1, width: 3.0, sidewalkWidth: 0.15, marking: 'rampEdge', medianWidth: 0, speedLimit: 20, color: '#f472b6' },
  garageAccessLane: { label: 'Parkhaus-Ein-/Ausfahrt', roadType: 'access', laneCount: 1, width: 3.0, sidewalkWidth: 0.3, marking: 'rampEdge', medianWidth: 0, speedLimit: 20, color: '#94a3b8' },
})

export const ROAD_STYLE_LIST = Object.freeze(Object.keys(ROAD_STYLE_DEFS).map(key => ({
  key,
  ...ROAD_STYLE_DEFS[key],
})))

// G1-A2a (WP2-2G-7A): einziger Cross-Section-Writer fuer Stilstrassen. Die
// Referenzbreite ist die Stilbreite inklusive Median; Schultern sind 0, die
// Fahrspuren teilen sich (width - medianWidth) gleichmaessig. Die Reihenfolge
// der Slots folgt dem width-v1-Vertrag (Gegenrichtung absteigend, dann
// Vorwaertsrichtung aufsteigend; Einbahn durchgehend travel 'oneWay').
export function buildStyleCrossSectionSpec(styleKey, options = {}) {
  const style = ROAD_STYLE_DEFS[styleKey]
  if (!style) throw new Error('Unbekannter Strassenstil "' + styleKey + '"')
  const oneWay = options.oneWay !== undefined ? !!options.oneWay : !!style.oneWay
  const laneCount = style.laneCount
  const medianWidth = Number.isFinite(style.medianWidth) && style.medianWidth > 0 ? style.medianWidth : 0
  const laneWidth = (style.width - medianWidth) / laneCount
  const laneSlots = []
  if (oneWay) {
    for (let i = 0; i < laneCount; i++) laneSlots.push({ travel: 'oneWay', index: i, widthM: laneWidth })
  } else {
    if (laneCount % 2 !== 0) {
      throw new Error('Stil "' + styleKey + '": ungerade Spurzahl ist nur einbahnig gueltig')
    }
    const half = laneCount / 2
    for (let i = half - 1; i >= 0; i--) laneSlots.push({ travel: 'reverse', index: i, widthM: laneWidth })
    for (let i = 0; i < half; i++) laneSlots.push({ travel: 'forward', index: i, widthM: laneWidth })
  }
  return {
    version: SCHEMA_VERSIONS.width,
    widthBasis: 'carriageway-incl-median',
    referenceWidthM: style.width,
    median: medianWidth > 0 ? { widthM: medianWidth, type: 'painted' } : { widthM: 0, type: 'none' },
    shoulders: { leftM: 0, rightM: 0 },
    laneSlots,
    source: 'generator',
  }
}

// Phase 2B-3: verbindliche Strassenhierarchie je Stil. main = Hauptstrassen,
// collector = Sammelstrassen, local = Nebenstrassen, access = Erschliessung.
export const ROAD_HIERARCHY_BY_STYLE = Object.freeze({
  main6: 'main',
  main4: 'main',
  main2: 'main',
  innerRing: 'main',
  beltRing: 'main',
  arterialOut: 'main',
  ring1: 'collector',
  sideInner: 'collector',
  outerRing: 'collector',
  collector2: 'collector',
  collector4: 'collector',
  side: 'local',
  residential: 'local',
  industrial: 'local',
  access: 'access',
  woonerf: 'access',
  ramp: 'access',
  upperDeck: 'access',
  garageAisle: 'access',
  garageUnderground: 'access',
  garageRamp: 'access',
  garageAccessLane: 'access',
})

const COLLECTOR_STYLES = Object.freeze(['collector2', 'ring1', 'sideInner', 'outerRing', 'collector4'])
const LOCAL_STYLES = Object.freeze(['side', 'residential', 'industrial', 'access', 'woonerf'])
const MAIN_STYLES = Object.freeze(['main6', 'main4', 'main2', 'innerRing', 'beltRing', 'arterialOut'])

const ARTERIAL_NAMES = [
  'Rheinische Allee', 'Krupp-Allee', 'Hafenstrasse', 'Zechenallee', 'Stahlstrasse',
  'Bergmannstrasse', 'Werksallee', 'Bahnhofsallee', 'Lindenallee', 'Freiheitsstrasse',
  'Ruhrschnellweg', 'Schachtstrasse', 'Handelsstrasse', 'Feldmarkallee', 'Kastanienallee',
  'Hochofenstrasse', 'Kanalstrasse', 'Suedbahnallee', 'Nordsternallee', 'Hüttenweg',
]

const LOCAL_NAMES = [
  'Amselweg', 'Bachstrasse', 'Birkenweg', 'Bruchstrasse', 'Dorfstrasse', 'Eichenweg',
  'Erlenweg', 'Feldstrasse', 'Fichtenweg', 'Gartenstrasse', 'Hauptmannweg', 'Holunderweg',
  'Kiefernweg', 'Kirchstrasse', 'Kleine Gasse', 'Muehlenweg', 'Nelkenweg', 'Parkstrasse',
  'Pappelweg', 'Quellweg', 'Rosenweg', 'Schulstrasse', 'Seilerstrasse', 'Sonnenweg',
  'Talstrasse', 'Teichweg', 'Uferweg', 'Waldstrasse', 'Weidenweg', 'Wiesenstrasse',
  'Zeisigweg', 'Ziegelstrasse', 'Am Anger', 'Auf der Heide', 'Im Winkel', 'Zur Muehle',
  'An der Halde', 'Bogenstrasse', 'Drosselweg', 'Finkenweg', 'Hangweg', 'Kurvenweg',
  'Lerchenweg', 'Marienweg', 'Meisenweg', 'Neue Siedlung', 'Ostpreussenweg', 'Quartiersweg',
  'Ringstrasse', 'Schleifweg', 'Stoppenberg', 'Talblick', 'Vogelherd', 'Weinberg',
  'Winkelweg', 'Zechenweg', 'Am Bahndamm', 'Brunnenstrasse', 'Dahlienweg', 'Eschenweg',
  'Fliederweg', 'Ginsterweg', 'Heideweg', 'Igelweg', 'Jägerweg', 'Kornweg',
]

const RAMP_NAMES = ['Hochstrasse Nord', 'Hochstrasse Ost', 'Hochstrasse Sued', 'Hochstrasse West']

const ACCESS_NAMES = [
  'Zufahrt Logistikpark', 'Zufahrt Gewerbehof', 'Zufahrt Werk Sued', 'Zufahrt Lagerhaus',
  'Zufahrt Betriebshof', 'Zufahrt Kraftwerk', 'Zufahrt Hafenbecken',
]

function shuffle(list, rng) {
  const out = [...list]
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1))
    const tmp = out[i]
    out[i] = out[j]
    out[j] = tmp
  }
  return out
}

function uniqueNames(pool, count, rng, fallbackPrefix) {
  const shuffled = shuffle(pool, rng)
  const out = []
  for (let i = 0; i < count; i++) {
    if (i < shuffled.length) out.push(shuffled[i])
    else out.push(fallbackPrefix + ' ' + (i - shuffled.length + 2))
  }
  return out
}

function dirFromAngle(angle) {
  return { x: Math.cos(angle), z: Math.sin(angle) }
}

function normalizeAngle(angle) {
  let a = angle % TAU
  if (a < 0) a += TAU
  return a
}

// Kompatibilitaets-Einstieg fuer Tests/Tools: liefert die Makroform-Struktur
// inklusive der historischen Planungsfelder nodePositions/columnAngles.
export function planCityLayout(params, options = {}) {
  const variantKey = (options && typeof options === 'object')
    ? (options.variantKey ?? options.variant ?? params?.variant ?? null)
    : (params?.variant ?? null)
  const layout = planMacroForm(params, { variantKey })
  layout.nodePositions = [
    ...layout.cores.map(core => ({ x: core.center.x, z: core.center.z })),
    ...layout.growthZones.map(z => ({ x: z.center.x, z: z.center.z })),
  ]
  layout.columnAngles = (layout.growthDirections || []).map(g => {
    if (typeof g === 'number') return g
    if (Number.isFinite(g?.angle)) return g.angle
    const dx = g?.x ?? g?.dx ?? g?.dir?.x ?? 0
    const dz = g?.z ?? g?.dz ?? g?.dir?.z ?? 0
    return Math.atan2(dz, dx)
  })
  return layout
}

// Kompakte, serialisierbare Zusammenfassung der Grundstruktur.
export function summarizeLayout(layout) {
  const macro = summarizeMacroForm(layout)
  return {
    center: { ...layout.center },
    outerRadius: Math.round(layout.outerRadius * 100) / 100,
    innerRadius: Math.round(layout.innerRadius * 100) / 100,
    macroType: layout.macroType,
    macroLabel: layout.macroLabel,
    coreCount: layout.cores.length,
    growthZoneCount: layout.growthZones.length,
    planningShellCount: layout.planningShells.length,
    extentX: Math.round(layout.extentX),
    extentZ: Math.round(layout.extentZ),
    cores: macro ? macro.cores : [],
    macroRuleKey: layout.macroRuleKey || null,
    macroRuleLabel: layout.macroRuleLabel || null,
    cityBoundary: Array.isArray(layout.cityBoundary) ? layout.cityBoundary.map(p => ({ x: p.x, z: p.z })) : [],
    cityBoundaryArea: layout.cityBoundaryArea ?? 0,
    cityBoundaryHullArea: layout.cityBoundaryHullArea ?? 0,
    cityBoundarySolidity: layout.cityBoundarySolidity ?? 0,
    boundaryHull: Array.isArray(layout.boundaryHull) ? layout.boundaryHull.map(p => ({ x: p.x, z: p.z })) : [],
    growthZones: Array.isArray(layout.growthZones)
      ? layout.growthZones.map(z => ({
        id: z.id,
        index: z.index,
        role: z.role,
        coreId: z.coreId,
        coreRank: z.coreRank,
        center: { ...z.center },
        rx: z.rx,
        rz: z.rz,
        rotation: z.rotation,
        growthAngle: z.growthAngle,
        weight: z.weight,
        area: z.area,
        overlapCount: z.overlapCount,
        polygon: (z.polygon || []).map(p => ({ x: p.x, z: p.z })),
      }))
      : [],
    growthZoneOverlapEdges: Array.isArray(layout.growthZoneOverlapEdges)
      ? layout.growthZoneOverlapEdges.map(e => ({ a: e.a, b: e.b }))
      : [],
    growthZoneOverlapEdgeCount: layout.growthZoneOverlapEdgeCount ?? 0,
    growthZoneComponentCount: layout.growthZoneComponentCount ?? 0,
    planningShellCount: layout.planningShellCount ?? 1,
    planningShells: Array.isArray(layout.planningShells)
      ? layout.planningShells.map(s => ({
        id: s.id,
        index: s.index,
        role: s.role,
        coreId: s.coreId,
        coreRank: s.coreRank,
        center: { ...s.center },
        polygon: (s.polygon || []).map(p => ({ x: p.x, z: p.z })),
        area: s.area,
        centroid: s.centroid ? { ...s.centroid } : null,
      }))
      : [],
    corridors: [],
    corridorCount: 0,
    growthDirections: macro ? macro.growthDirections : [],
    boundary: macro ? macro.boundary : null,
    districtPlan: layout.districtPlan || null,
    rampCount: layout.rampCount ?? 0,
    accessCount: layout.accessCount ?? 0,
  }
}

function createContext(params, layout, districtResult, blockResult, extra = {}) {
  const crossLinks = Array.isArray(extra.crossLinks) ? extra.crossLinks : []
  return {
    params,
    layout,
    part: blockResult.part,
    districts: districtResult.districts,
    districtsByIndex: districtResult.districts,
    districtPlan: districtResult,
    plannedBlocks: blockResult.plannedBlocks,
    blockCrossInfos: blockResult.blockCrossInfos || [],
    crossInfos: districtResult.crossInfos || [],
    crossLinks,
    crossLinkByKey: new Map(crossLinks.map(link => [link.edgeKey, link])),
    mainEdgeSet: new Set(),
    ringStyleByEdgeKey: new Map(),
    mainBackboneInfo: null,
    network: new RoadNetworkManager({ widthMode: extra.widthMode || 'legacy' }),
    roadStyles: {
      styleByRoadId: {},
      styles: ROAD_STYLE_LIST,
    },
    rampSites: [],
    accessStubs: [],
    extensions: [],
    parkingGarages: [],
    templateFallbacks: [],
    styleCounts: {},
    intersectionTypeCounts: {},
    edgeRecords: [],
    nodeDegree: new Map(),
    legacyStubAttachNodeIds: new Set(),
    mainRoadCount: 0,
    sideRoadCount: 0,
    _nodesReady: false,
  }
}

function addStyledRoad(ctx, def) {
  const style = ROAD_STYLE_DEFS[def.styleKey]
  if (!style) throw new Error('Unbekannter Strassenstil "' + def.styleKey + '"')
  const hierarchy = def.hierarchy !== undefined ? def.hierarchy : (ROAD_HIERARCHY_BY_STYLE[def.styleKey] ?? null)
  const isNonSurfaceSpecial = def.styleKey === 'ramp' || def.styleKey === 'upperDeck' ||
    String(def.id || '').startsWith('r-ramp-') || String(def.id || '').startsWith('r-upper-')
  const functionalProvenance = def.functionalProvenance ||
    (isNonSurfaceSpecial ? { category: 'nonSurfaceSpecial', detail: def.purpose || def.styleKey } : null)
  const net = ctx.network
  const fromNode = net.getNode(def.fromNodeId)
  const toNode = net.getNode(def.toNodeId)
  if (!fromNode || !toNode) throw new Error('Strasse ' + def.id + ': Knoten fehlt')
  const road = net.addRoad({
    id: def.id,
    name: def.name,
    start: { x: fromNode.x, z: fromNode.z },
    end: { x: toNode.x, z: toNode.z },
    startNodeId: def.fromNodeId,
    endNodeId: def.toNodeId,
    type: style.roadType,
    laneCount: style.laneCount,
    width: style.width,
    speedLimit: style.speedLimit,
    oneWay: !!def.oneWay,
    layer: def.layer ?? 0,
    hierarchy,
    crossSectionSpec: buildStyleCrossSectionSpec(def.styleKey, { oneWay: !!def.oneWay }),
  })
  const styleInfo = {
    style: def.styleKey,
    label: style.label,
    sidewalkWidth: style.sidewalkWidth,
    marking: style.marking,
    medianWidth: style.medianWidth,
    color: style.color,
    hierarchy,
    purpose: def.purpose || 'street',
  }
  if (def.edgeKind) styleInfo.edgeKind = def.edgeKind
  if (Array.isArray(def.districts)) styleInfo.districts = def.districts.slice()
  if (def.crossLinkId) styleInfo.crossLinkId = def.crossLinkId
  if (functionalProvenance) styleInfo.functionalProvenance = functionalProvenance
  if (def.collector4Reason) styleInfo.collector4Reason = def.collector4Reason
  ctx.roadStyles.styleByRoadId[road.id] = styleInfo
  ctx.styleCounts[def.styleKey] = (ctx.styleCounts[def.styleKey] || 0) + 1
  return road
}

// ---------------------------------------------------------------------------
// Planare Strassenkanten aus den geplanten Vierteln und Bloecken
// ---------------------------------------------------------------------------
function pointKey(a, b) {
  return Math.min(a, b) + '-' + Math.max(a, b)
}

function gatherBoundaryCandidates(part, layout) {
  const edges = collectFaceEdges(part)
  const candidates = []
  for (const edge of edges) {
    if (edge.faces.length !== 1) continue
    const faceInfo = edge.faces[0]
    const face = part.faces.get(faceInfo.faceId)
    if (!face) continue
    const n = face.nodeIds.length
    let edgeIndex = -1
    for (let i = 0; i < n; i++) {
      const a = face.nodeIds[i]
      const b = face.nodeIds[(i + 1) % n]
      if ((a === edge.a && b === edge.b) || (a === edge.b && b === edge.a)) { edgeIndex = i; break }
    }
    if (edgeIndex < 0) continue
    const poly = part.polygonOf(face)
    const a = poly[edgeIndex]
    const b = poly[(edgeIndex + 1) % n]
    const mid = { x: (a.x + b.x) / 2, z: (a.z + b.z) / 2 }
    const clusterIndex = face.clusterIndex
    const cluster = layout.planningShells[clusterIndex]
    let ox = mid.x - cluster.center.x
    let oz = mid.z - cluster.center.z
    const len = Math.hypot(ox, oz) || 1
    ox /= len; oz /= len
    // 2B-2: Bei nicht-konvexer Stadtkontur kann ein radialer Randkandidat
    // wieder in die eigene Kontur hineinzeigen; solche Stellen sind fuer
    // Ausfallstrassen/Rampen ungeeignet (Oberstrasse wuerde ueber die Stadt laufen).
    let reenters = false
    for (let d = 8; d <= 80; d += 8) {
      const probe = { x: mid.x + ox * d, z: mid.z + oz * d }
      if (pointInPolygon(probe, cluster.polygon)) { reenters = true; break }
    }
    if (reenters) continue
    candidates.push({
      faceId: face.id,
      edgeIndex,
      clusterIndex,
      midpoint: mid,
      outward: { x: ox, z: oz },
      length: dist(a, b),
    })
  }
  return candidates
}

function segmentStaysClearOfClusters(layout, ownClusterIndex, from, to, margin = 14) {
  const len = dist(from, to)
  const steps = Math.max(2, Math.ceil(len / 16))
  for (let k = 1; k <= steps; k++) {
    const t = k / steps
    const p = { x: from.x + (to.x - from.x) * t, z: from.z + (to.z - from.z) * t }
    for (let ci = 0; ci < layout.planningShells.length; ci++) {
      if (ci === ownClusterIndex) continue
      const poly = layout.planningShells[ci].polygon
      if (pointInPolygon(p, poly)) return false
      if (pointToPolygonEdgesDistance(p, poly).distance < margin) return false
    }
  }
  return true
}

function roomAlongRay(point, dir, half, margin) {
  let room = Infinity
  if (dir.x > 1e-6) room = Math.min(room, (half - margin - point.x) / dir.x)
  else if (dir.x < -1e-6) room = Math.min(room, (-half + margin - point.x) / dir.x)
  if (dir.z > 1e-6) room = Math.min(room, (half - margin - point.z) / dir.z)
  else if (dir.z < -1e-6) room = Math.min(room, (-half + margin - point.z) / dir.z)
  return Math.max(0, room)
}

function pickOutwardSites(candidates, count, rng, options) {
  const { layout, params, kind } = options
  const mapSize = params.mapSize
  const half = mapSize / 2
  const sep = mapSize * (options.separation ?? 0.05)
  const extended = candidates.map(c => {
    const room = roomAlongRay(c.midpoint, c.outward, half, kind === 'extension' ? 16 : 4)
    const clearLen = kind === 'extension'
      ? Math.min(room, options.clearLength)
      : Math.min(Math.max(room, 20) + options.clearLength * 0.6, options.clearLength)
    const end = { x: c.midpoint.x + c.outward.x * clearLen, z: c.midpoint.z + c.outward.z * clearLen }
    const clear = segmentStaysClearOfClusters(layout, c.clusterIndex, c.midpoint, end, kind === 'extension' ? 14 : 16)
    return { ...c, room, clear, roll: rng() }
  }).filter(c => c.room >= (kind === 'extension' ? options.minRoom : 14) && c.clear)
  const score = c => {
    let s = c.roll * 0.35 + Math.min(1, c.room / options.clearLength) * 0.4
    if (kind === 'extension') s += Math.min(1, c.length / 40) * 0.15
    else s += Math.min(1, c.length / 36) * 0.2
    return s
  }
  extended.sort((a, b) => (score(b) - score(a)) || (a.clusterIndex - b.clusterIndex) || (a.midpoint.x - b.midpoint.x))
  const selected = []
  const usedClusters = new Map()
  for (let pass = 0; pass < 3 && selected.length < count; pass++) {
    for (const c of extended) {
      if (selected.length >= count) break
      if (selected.includes(c)) continue
      if (pass === 0 && (usedClusters.get(c.clusterIndex) || 0) > 0) continue
      if (pass === 1 && (usedClusters.get(c.clusterIndex) || 0) > 1) continue
      if (selected.some(s => dist(s.midpoint, c.midpoint) < sep)) continue
      if (options.avoidPoints && options.avoidPoints.some(p => dist(p, c.midpoint) < mapSize * 0.028)) continue
      selected.push(c)
      usedClusters.set(c.clusterIndex, (usedClusters.get(c.clusterIndex) || 0) + 1)
    }
  }
  // Notfall: Abstand verkleinern, falls zu wenige Kandidaten.
  if (selected.length < count) {
    for (const c of extended) {
      if (selected.length >= count) break
      if (selected.includes(c)) continue
      if (selected.some(s => dist(s.midpoint, c.midpoint) < sep * 0.45)) continue
      selected.push(c)
    }
  }
  return selected
}

function attachPointToClusterBoundary(part, clusterIndex, point) {
  const faces = [...part.faces.values()].filter(f => f.clusterIndex === clusterIndex)
  let best = null
  for (const face of faces) {
    const info = findBoundaryEdgeForPoint(part, face.id, point)
    if (!best || info.distance < best.distance) best = { ...info, faceId: face.id }
  }
  if (!best || best.edgeIndex < 0) throw new Error('Kein Rand fuer Cluster ' + clusterIndex + ' gefunden')
  // Kante in der aktuellen Flaeche erneut suchen (Indizes koennen sich durch fruehere Splits verschoben haben).
  const probe = attachPointToClusterBoundaryRaw(part, clusterIndex, best.projected)
  return probe
}

function attachPointToClusterBoundaryRaw(part, clusterIndex, point) {
  const faces = [...part.faces.values()].filter(f => f.clusterIndex === clusterIndex)
  let best = null
  for (const face of faces) {
    const info = findBoundaryEdgeForPoint(part, face.id, point)
    if (!best || info.distance < best.distance) best = { ...info, faceId: face.id }
  }
  if (!best || best.edgeIndex < 0) throw new Error('Kein Rand fuer Cluster ' + clusterIndex + ' gefunden')
  const inserted = insertPointOnFaceEdge(part, best.faceId, best.edgeIndex, best.projected)
  return inserted
}

export function chooseDistrictStreetStyle(district, { kind = 'local', roll = 0.5, scope = 'boundary', historic = false, styleBias = 0 } = {}) {
  const defs = ROAD_STYLE_DEFS
  const type = district?.type || 'residential'
  const local = kind !== 'collector'
  const interior = local && scope === 'interior'
  const widths = Array.isArray(district?.preferredStreetWidths) ? district.preferredStreetWidths : []
  const baseWidth = Number.isFinite(widths[local ? 0 : 1]) ? widths[local ? 0 : 1] : (local ? 7 : 8)
  const density = Number.isFinite(district?.density) ? district.density : 0.55
  const openTarget = Number.isFinite(district?.openSpaceTarget) ? district.openSpaceTarget : 0.25
  const parking = Number.isFinite(district?.parkingDemandPerBlock)
    ? district.parkingDemandPerBlock
    : (Number.isFinite(district?.parkingDemand) ? district.parkingDemand / 8 : 4)
  // Viertel-Eigenschaften verschieben die Zielbreite der Strassenplanung:
  // Dichte und Parknachfrage verbreitern, hoeherer Freiflaechenanteil verschmaelert.
  const targetWidth = baseWidth
    + (density - 0.55) * 1.6
    - (openTarget - 0.25) * 1.5
    + clamp(parking - 4, 0, 10) * 0.14
  const referenceWidths = local
    ? { residential: 5.8, commercial: 7.5, downtown: 8, industrial: 9.2, park: 5 }
    : { residential: 7, commercial: 8, downtown: 8, industrial: 9.2, park: 5.8 }
  const reference = referenceWidths[type] ?? referenceWidths.residential
  const shift = clamp((targetWidth - reference) * 0.045, -0.09, 0.09)
  const preferred = local ? district?.preferredLocalStyle : district?.preferredCollectorStyle
  const pickPreferred = () => (preferred && defs[preferred] && (!local || (LOCAL_STYLES.includes(preferred) && defs[preferred].laneCount <= 2)) ? preferred : null)

  if (!local) {
    // 2B-3: Viertelgrenzen bilden die Sammelstrassen-Ebene. Bevorzugte
    // Sammelstile wirken weiter, fallen aber auf echte Sammelstile zurueck.
    const preferredCollector = preferred && COLLECTOR_STYLES.includes(preferred) && defs[preferred] ? preferred : null
    if (preferredCollector && roll > 0.88) return preferredCollector
    if (type === 'industrial') return roll < 0.72 + shift ? 'outerRing' : 'collector2'
    if (type === 'downtown' || type === 'commercial') {
      return roll < 0.54 + shift ? 'sideInner' : (roll < 0.86 + shift ? 'ring1' : 'collector2')
    }
    if (type === 'park') return roll < 0.48 + shift ? 'collector2' : 'ring1'
    return roll < 0.56 + shift ? 'collector2' : 'ring1'
  }

  if (interior && historic) {
    // 2B-3: Historische Kerne erhalten engere, unregelmaessigere Strassen.
    if (type === 'downtown' || type === 'commercial') {
      return roll < 0.20 ? 'access' : (roll < 0.52 ? 'woonerf' : (roll < 0.86 ? 'residential' : 'side'))
    }
    if (type === 'residential') {
      return roll < 0.24 ? 'woonerf' : (roll < 0.44 ? 'access' : 'residential')
    }
    if (type === 'industrial') return roll < 0.60 ? 'industrial' : 'side'
  }

  if (interior) {
    if (type === 'park') {
      return roll < 0.22 + shift ? 'woonerf' : (roll < 0.42 + shift ? 'access' : (roll < 0.78 + shift ? 'side' : 'residential'))
    }
    const defaults = {
      downtown: 'side', commercial: 'side', residential: 'residential', industrial: 'industrial',
    }
    const base = pickPreferred() || defaults[type] || 'residential'
    if (type === 'downtown' || type === 'commercial') {
      const smallCut = clamp(0.08 + (openTarget - 0.06) * 0.3, 0.04, 0.14)
      if (roll < smallCut) return roll < smallCut * 0.45 ? 'access' : 'woonerf'
    }
    if (type === 'residential') {
      const woonThreshold = clamp(0.08 + (openTarget - 0.25) * 0.25 - shift * 0.5, 0.01, 0.30)
      const sideThreshold = clamp(0.55 - shift * 0.5 + (density - 0.55) * 0.12, 0.30, 0.99)
      if (roll < woonThreshold) return 'woonerf'
      // Der Stadtbias verschiebt nur Wohn- gegen normale Nebenstrassen; der
      // Anteil sehr kleiner Hofstrassen bleibt unveraendert.
      if (clamp(roll + styleBias, woonThreshold, 1) > sideThreshold) return 'side'
    }
    return base
  }

  // Aussenkanten eines Viertels: bisherige organische Verteilung, leicht durch
  // die Zielbreite aus Dichte, Freiflaechenziel und Parknachfrage verschoben.
  if (type === 'downtown' || type === 'commercial') {
    const smallCut = clamp(0.08 + (openTarget - 0.06) * 0.3, 0.04, 0.14)
    if (roll < smallCut) return roll < smallCut * 0.45 ? 'access' : 'woonerf'
    const shifted = clamp(roll + styleBias, smallCut, 1)
    return shifted < 0.62 + shift ? 'side' : 'residential'
  }
  if (type === 'industrial') {
    const shifted = clamp(roll + styleBias, 0, 1)
    return shifted < 0.60 + shift ? 'industrial' : 'side'
  }
  if (type === 'park') {
    const woonCut = 0.28 + 0.14 + shift
    if (roll < 0.28 + shift) return 'access'
    if (roll < woonCut) return 'woonerf'
    const shifted = clamp(roll + styleBias, woonCut, 1)
    return shifted < 0.80 + shift ? 'side' : 'residential'
  }
  if (roll < 0.55 + shift) return 'residential'
  if (roll < 0.62 + shift) return 'woonerf'
  // Zugang und Nebenstrasse verschieben sich mit der Stadtpraegung; das
  // Woonerf-Fenster (sehr kleine Strassen) bleibt unberuehrt.
  const accessCut = clamp(0.97 + shift - styleBias, 0.62 + shift + 0.04, 0.995)
  return roll < accessCut ? 'side' : 'access'
}

// ---------------------------------------------------------------------------
// Phase 2B-3: organische Querverbindungen und redundantes Hauptnetz
// ---------------------------------------------------------------------------
function districtForIndex(districts, index) {
  return districts.find(d => d.index === index) || districts[index] || null
}

function nearestVertexForPoint(part, vertexIds, point) {
  let bestId = null
  let bestDist = Infinity
  for (const id of vertexIds) {
    const v = part.vertices[id]
    if (!v) continue
    const d = Math.hypot(v.x - point.x, v.z - point.z)
    if (d < bestDist) {
      bestDist = d
      bestId = id
    }
  }
  return { id: bestId, distance: bestDist }
}

function pointSegmentDistance(p, a, b) {
  const dx = b.x - a.x
  const dz = b.z - a.z
  const len2 = dx * dx + dz * dz
  if (len2 < 1e-9) return Math.hypot(p.x - a.x, p.z - a.z)
  const t = clamp(((p.x - a.x) * dx + (p.z - a.z) * dz) / len2, 0, 1)
  return Math.hypot(p.x - (a.x + dx * t), p.z - (a.z + dz * t))
}

function trySplitBlockForCrossLink(part, candidate, rng, mapSize, orientationBias) {
  const { face, pts, area, district, maxEdgeLength } = candidate
  const n = pts.length
  if (n < 3) return null
  let longestIndex = 0
  let longestLength = 0
  for (let i = 0; i < n; i++) {
    const a = pts[i]
    const b = pts[(i + 1) % n]
    const len = Math.hypot(b.x - a.x, b.z - a.z)
    if (len > longestLength) {
      longestLength = len
      longestIndex = i
    }
  }
  const la = pts[longestIndex]
  const lb = pts[(longestIndex + 1) % n]
  const baseAngle = Math.atan2(lb.z - la.z, lb.x - la.x)
  const centroid = polygonCentroid(pts)
  let radius = 0
  for (const p of pts) radius = Math.max(radius, Math.hypot(p.x - centroid.x, p.z - centroid.z))
  if (radius < 8) return null
  const minArea = Math.max(980, Math.min(1450, area * 0.30))
  const maxChord = clamp(mapSize * 0.07, 65, 130)
  const previewOptions = {
    minArea,
    minEdge: 7,
    minCutLength: 16,
    minWidth: 19,
    maxOutsideFraction: 0.03,
  }
  const offsets = [0, 0.06, -0.06, 0.12, -0.12]
  let best = null
  for (let attempt = 0; attempt < 18; attempt++) {
    let theta
    if (attempt < 12) theta = baseAngle + orientationBias + (rng() - 0.5) * 1.0
    else theta = rng() * TAU
    const normal = { x: Math.cos(theta), z: Math.sin(theta) }
    const offFrac = offsets[Math.floor(rng() * offsets.length)]
    const origin = {
      x: centroid.x + normal.x * radius * offFrac,
      z: centroid.z + normal.z * radius * offFrac,
    }
    const line = { origin, normal }
    const preview = previewClipSplit(pts, line, previewOptions)
    if (!preview) continue
    if (preview.areaRatio < 0.27 || preview.areaRatio > 0.73) continue
    if (preview.cutLength < 15 || preview.cutLength > maxChord) continue
    const cuts = preview.cutVertices
    if (!cuts || cuts.length < 2) continue
    let nearCorner = false
    for (const c of cuts) {
      for (const p of pts) {
        if (Math.hypot(c.x - p.x, c.z - p.z) < 6.5) { nearCorner = true; break }
      }
      if (nearCorner) break
    }
    if (nearCorner) continue
    const chordDx = cuts[1].x - cuts[0].x
    const chordDz = cuts[1].z - cuts[0].z
    const chordLength = Math.hypot(chordDx, chordDz)
    let tooShallow = false
    for (const c of cuts) {
      let bestEdge = null
      for (let i = 0; i < n; i++) {
        const a = pts[i]
        const b = pts[(i + 1) % n]
        const len = Math.hypot(b.x - a.x, b.z - a.z)
        if (len < 1e-6) continue
        const d = pointSegmentDistance(c, a, b)
        if (!bestEdge || d < bestEdge.distance) bestEdge = { distance: d, dx: b.x - a.x, dz: b.z - a.z, len }
      }
      if (!bestEdge) continue
      const dot = Math.abs(chordDx * bestEdge.dx + chordDz * bestEdge.dz) / Math.max(1e-6, chordLength * bestEdge.len)
      if (dot > 0.82) { tooShallow = true; break }
    }
    if (tooShallow) continue
    const score = -Math.abs(preview.areaRatio - 0.5) * 1.7
      - (preview.cutLength / maxChord) * 0.55
      + clamp(maxEdgeLength / mapSize, 0, 0.2) * 0.8
      + rng() * 0.18
    if (!best || score > best.score) best = { line, preview, score }
  }
  if (!best) return null
  const split = splitFaceByLine(part, face.id, best.line, {
    minArea: Math.min(best.preview.plusArea, best.preview.minusArea) * 0.999,
    minEdge: 1,
    minCutLength: 1,
    maxOutsideFraction: 0.03,
  })
  if (!split) return null
  const plusFace = part.faces.get(split.plusFaceId)
  const minusFace = part.faces.get(split.minusFaceId)
  if (!plusFace || !minusFace) return null
  let ends = best.preview.cutVertices.map(p => part.getOrAddVertex(p))
  const validEnds = ids => ids.length === 2 && ids[0] !== ids[1] &&
    ids.every(id => plusFace.nodeIds.includes(id) && minusFace.nodeIds.includes(id))
  if (!validEnds(ends)) {
    const original = new Set(face.nodeIds)
    const sharedNew = plusFace.nodeIds.filter(id => minusFace.nodeIds.includes(id) && !original.has(id))
    if (sharedNew.length >= 2) ends = [sharedNew[0], sharedNew[1]]
  }
  if (!validEnds(ends)) return null
  const va = part.vertices[ends[0]]
  const vb = part.vertices[ends[1]]
  const length = Math.hypot(vb.x - va.x, vb.z - va.z)
  const edgeKey = pointKey(ends[0], ends[1])
  return {
    edgeKey,
    aVertexId: ends[0],
    bVertexId: ends[1],
    length: Math.round(length * 100) / 100,
    districtIndex: face.districtIndex,
    districtType: district ? district.type : 'residential',
    areaRatio: Math.round(best.preview.areaRatio * 1000) / 1000,
    childFaceIds: [split.plusFaceId, split.minusFaceId],
  }
}

// Fuegt einen Teil der geplanten Blockflaechen als echte Querstrassen hinzu:
// jede Verbindung ist eine neue Kante im planaren Geflecht, teilt den Block
// und wird spaeter als regulaere Strasse mit Spuren und Kreuzungen gebaut.
function addOrganicCrossLinks(part, layout, districts, params) {
  const seed = params.seed
  const mapSize = params.mapSize
  // Jede Stadt erhaelt eine eigene organische Querstrassen-Orientierung
  // (unterschiedliche Netze zwischen Staedten, kein gleichfoermiger Winkel).
  const orientationBias = (seededRng(deriveSeed(seed, 'cross-link-orientation'))() - 0.5) * 1.1
  const districtByIndex = new Map(districts.map(d => [d.index, d]))
  const corePoints = (layout.cores || []).map(c => c.center)
  const corePairs = []
  for (let i = 0; i < corePoints.length; i++) {
    for (let j = i + 1; j < corePoints.length; j++) corePairs.push([corePoints[i], corePoints[j]])
  }
  const corridorBonus = point => {
    if (!corePoints.length) return 0
    if (!corePairs.length) {
      return clamp(1 - Math.hypot(point.x - corePoints[0].x, point.z - corePoints[0].z) / (mapSize * 0.35), 0, 1) * 0.28
    }
    let bestDistance = Infinity
    for (const [a, b] of corePairs) bestDistance = Math.min(bestDistance, pointSegmentDistance(point, a, b))
    return clamp(1 - bestDistance / (mapSize * 0.16), 0, 1) * 0.36
  }
  const initialBlocks = [...part.faces.values()].filter(f => f.kind === 'block' && !(f.meta && f.meta.crossSplit))
  // Die Zahl der Querverbindungen folgt Blockdichte und Kernanzahl und
  // schwankt mit dem Seed, damit Staedte unterschiedlich stark vermascht sind.
  const linkCountRng = seededRng(deriveSeed(seed, 'cross-link-count'))
  const linkScale = clamp(initialBlocks.length / 220, 0.55, 1.15)
  const targetLinks = clamp(Math.round(3.0 + linkCountRng() * 8.5 * linkScale), 4, 12)
  const links = []
  const failedKeys = new Set()
  let guard = 0
  while (links.length < targetLinks && guard < targetLinks * 9 + 14) {
    guard++
    const edges = collectFaceEdges(part)
    const edgeByKey = new Map(edges.map(e => [e.key, e]))
    const faces = [...part.faces.values()].filter(f => f.kind === 'block' && !(f.meta && f.meta.crossSplit))
    const candidates = []
    for (const face of faces) {
      const faceKey = face.nodeIds.slice().sort((a, b) => a - b).join('-')
      if (failedKeys.has(faceKey)) continue
      const pts = part.polygonOf(face)
      if (!pts || pts.length < 3) continue
      const area = polygonArea(pts)
      if (area < 2200) continue
      const district = districtByIndex.get(face.districtIndex) || null
      if (district && district.type === 'park') continue
      let maxEdgeLength = 0
      let longEdgeBonus = 0
      let parkAdjacent = 0
      for (let i = 0; i < face.nodeIds.length; i++) {
        const aId = face.nodeIds[i]
        const bId = face.nodeIds[(i + 1) % face.nodeIds.length]
        const va = part.vertices[aId]
        const vb = part.vertices[bId]
        if (!va || !vb) continue
        const len = Math.hypot(vb.x - va.x, vb.z - va.z)
        if (len > maxEdgeLength) maxEdgeLength = len
        if (len > mapSize * 0.075) longEdgeBonus += 0.32
        else if (len > mapSize * 0.05) longEdgeBonus += 0.14
        const edge = edgeByKey.get(pointKey(aId, bId))
        if (edge) {
          for (const nf of edge.faces) {
            if (nf.faceId === face.id) continue
            const nd = districtByIndex.get(nf.districtIndex)
            if (nd && nd.type === 'park') parkAdjacent++
          }
        }
      }
      const centroid = polygonCentroid(pts)
      const jitter = seededRng(deriveSeed(seed, 'cross-link-face|' + faceKey))()
      const score = clamp(maxEdgeLength / (mapSize * 0.12), 0, 1.8) * 0.9
        + longEdgeBonus
        + clamp(area / 9000, 0, 1.4) * 0.35
        + corridorBonus(centroid)
        - parkAdjacent * 0.55
        + jitter * 0.35
      candidates.push({ face, faceKey, pts, area, district, maxEdgeLength, score })
    }
    candidates.sort((a, b) => (b.score - a.score) || (a.face.id < b.face.id ? -1 : 1))
    let created = null
    for (const cand of candidates.slice(0, 12)) {
      const rng = seededRng(deriveSeed(seed, 'cross-link-split|' + cand.faceKey + '|' + links.length))
      const result = trySplitBlockForCrossLink(part, cand, rng, mapSize, orientationBias)
      if (result) {
        const id = 'cross-' + links.length
        result.id = id
        for (const cid of result.childFaceIds) {
          const cf = part.faces.get(cid)
          if (!cf) continue
          cf.meta = { ...(cf.meta || {}), crossSplit: true, crossLinkId: id }
        }
        created = result
        break
      }
      failedKeys.add(cand.faceKey)
    }
    if (!created) break
    links.push(created)
  }
  return links
}

// Dijkstra auf dem Flaechenkantennetz (Vertex-IDs) fuer das Hauptstrassennetz.
function shortestFacePath(adjacency, startId, target, blockedEdgeKeys) {
  const isTarget = typeof target === 'object' && target && typeof target.has === 'function'
    ? id => target.has(id)
    : id => id === target
  if (!adjacency.has(startId)) return null
  if (isTarget(startId)) return { length: 0, edgeKeys: [], nodeIds: [startId] }
  const distMap = new Map([[startId, 0]])
  const prev = new Map()
  const visited = new Set()
  while (true) {
    let cur = null
    let best = Infinity
    for (const [node, d] of distMap) {
      if (visited.has(node) || d >= best) continue
      best = d
      cur = node
    }
    if (cur === null) break
    if (isTarget(cur)) break
    visited.add(cur)
    for (const e of adjacency.get(cur) || []) {
      if (blockedEdgeKeys && blockedEdgeKeys.has(e.key)) continue
      if (visited.has(e.to) || e.to === cur) continue
      const nd = best + e.weight
      if (nd < (distMap.get(e.to) ?? Infinity) - 1e-9) {
        distMap.set(e.to, nd)
        prev.set(e.to, { from: cur, key: e.key })
      }
    }
  }
  let endId = null
  let endDist = Infinity
  for (const [node, d] of distMap) {
    if (!isTarget(node) || d >= endDist) continue
    endDist = d
    endId = node
  }
  if (endId === null) return null
  const edgeKeys = []
  const nodeIds = [endId]
  let cursor = endId
  while (cursor !== startId) {
    const step = prev.get(cursor)
    if (!step) return null
    edgeKeys.push(step.key)
    cursor = step.from
    nodeIds.push(cursor)
  }
  edgeKeys.reverse()
  nodeIds.reverse()
  return { length: endDist, edgeKeys, nodeIds }
}

// Hauptstrassennetz: verbindet Kerne, zentrale Kreuzungen und Stadtzufahrten
// ueber je zwei kantenunabhaengige Wege zu einem brueckenfreien Rueckgrat.
function selectMainBackboneEdges(ctx, faceEdges) {
  const { part, layout, params } = ctx
  const mapSize = params.mapSize
  const vertices = part.vertices
  const vertexIds = []
  const seenVertices = new Set()
  for (const edge of faceEdges) {
    for (const id of [edge.a, edge.b]) {
      if (!seenVertices.has(id) && vertices[id]) {
        seenVertices.add(id)
        vertexIds.push(id)
      }
    }
  }
  const adjacency = new Map()
  for (const id of vertexIds) adjacency.set(id, [])
  const weightByKey = new Map()
  for (const edge of faceEdges) {
    const va = vertices[edge.a]
    const vb = vertices[edge.b]
    if (!va || !vb) continue
    const len = Math.hypot(vb.x - va.x, vb.z - va.z)
    const boundary = edge.faces.length === 2 && edge.faces[0].districtIndex !== edge.faces[1].districtIndex
    const parkFaces = edge.faces.filter(f => {
      const d = districtForIndex(ctx.districtsByIndex, f.districtIndex)
      return d && d.type === 'park'
    }).length
    let weight = len
    if (boundary) weight *= 0.84
    if (edge.faces.length === 1) weight *= 1.28
    // Hauptstrassen duerfen am Parkrand verlaufen, queren aber kein
    // Parkinnere: Randkanten leicht, Innenkanten deutlich teurer.
    if (edge.faces.length > 0 && parkFaces === edge.faces.length) weight *= 1.9
    else if (parkFaces > 0) weight *= 1.06
    if (len > mapSize * 0.07) weight *= 1.2
    weightByKey.set(edge.key, weight)
    adjacency.get(edge.a).push({ to: edge.b, key: edge.key, weight })
    adjacency.get(edge.b).push({ to: edge.a, key: edge.key, weight })
  }
  const anchors = []
  const addAnchor = (point, kind) => {
    if (!point) return
    const nearest = nearestVertexForPoint(part, vertexIds, point)
    if (nearest.id == null) return
    if (anchors.some(a => a.vertexId === nearest.id)) return
    anchors.push({ vertexId: nearest.id, kind, distance: nearest.distance })
  }
  const coresSorted = [...(layout.cores || [])].sort((a, b) => ((a.rank ?? 0) - (b.rank ?? 0)))
  for (const core of coresSorted) addAnchor(core.center, 'core:' + (core.rank ?? 0))
  for (const info of ctx.blockCrossInfos || []) {
    if (Number.isFinite(info.centerVertexId) && vertices[info.centerVertexId]) {
      anchors.push({ vertexId: info.centerVertexId, kind: 'blockCross', distance: 0 })
    }
  }
  for (const info of ctx.crossInfos || []) {
    if (Number.isFinite(info.centerVertexId) && vertices[info.centerVertexId]) {
      anchors.push({ vertexId: info.centerVertexId, kind: 'coreCross', distance: 0 })
    }
  }
  for (const ext of ctx.extensions || []) {
    if (Number.isFinite(ext.attachVertexId) && vertices[ext.attachVertexId]) {
      anchors.push({ vertexId: ext.attachVertexId, kind: 'extension', distance: 0 })
    }
  }
  // Jeder Stadtteil erhaelt einen Anker im Hauptnetz: Wohn-, Kern- und
  // Industrieviertel im Inneren, Parkviertel am Rand (kein Parkinnere).
  const degreeByVertex = new Map()
  for (const edge of faceEdges) {
    degreeByVertex.set(edge.a, (degreeByVertex.get(edge.a) || 0) + 1)
    degreeByVertex.set(edge.b, (degreeByVertex.get(edge.b) || 0) + 1)
  }
  const facesByDistrict = new Map()
  const nonParkVertices = new Set()
  const parkVertices = new Set()
  for (const face of part.faces.values()) {
    if (face.kind !== 'block') continue
    const d = districtForIndex(ctx.districtsByIndex, face.districtIndex)
    const isPark = !!(d && d.type === 'park')
    if (!facesByDistrict.has(face.districtIndex)) facesByDistrict.set(face.districtIndex, [])
    facesByDistrict.get(face.districtIndex).push(face)
    for (const vid of face.nodeIds) {
      if (isPark) parkVertices.add(vid)
      else nonParkVertices.add(vid)
    }
  }
  const districtsOrdered = [...(ctx.districtsByIndex || [])].sort((a, b) => (a.index ?? 0) - (b.index ?? 0))
  for (const district of districtsOrdered) {
    if (!district || !district.centroid) continue
    const districtFaces = facesByDistrict.get(district.index) || []
    if (!districtFaces.length) continue
    const districtVertexIds = new Set()
    for (const face of districtFaces) for (const vid of face.nodeIds) districtVertexIds.add(vid)
    let pool = [...districtVertexIds].filter(vid => vertices[vid] && seenVertices.has(vid))
    if (district.type === 'park') {
      const boundaryPool = pool.filter(vid => nonParkVertices.has(vid))
      if (boundaryPool.length) pool = boundaryPool
    }
    const withJunction = pool.filter(vid => (degreeByVertex.get(vid) || 0) >= 3)
    if (withJunction.length) pool = withJunction
    if (!pool.length) continue
    const nearest = nearestVertexForPoint(part, pool, district.centroid)
    if (nearest.id == null) continue
    anchors.push({ vertexId: nearest.id, kind: 'district:' + district.index, distance: nearest.distance })
  }
  const uniqueAnchors = []
  const seenAnchorIds = new Set()
  for (const a of anchors) {
    if (seenAnchorIds.has(a.vertexId)) continue
    seenAnchorIds.add(a.vertexId)
    uniqueAnchors.push(a)
  }
  if (!uniqueAnchors.length) {
    const fallback = nearestVertexForPoint(part, vertexIds, layout.center || { x: 0, z: 0 })
    if (fallback.id != null) uniqueAnchors.push({ vertexId: fallback.id, kind: 'center', distance: fallback.distance })
  }
  const edgeKeys = new Set()
  const mainNodes = new Set()
  const missingSecondPath = []
  if (!uniqueAnchors.length) return { edgeKeys, mainNodes, anchors: uniqueAnchors, missingSecondPath }
  const primaryId = uniqueAnchors[0].vertexId
  mainNodes.add(primaryId)
  for (let i = 1; i < uniqueAnchors.length; i++) {
    const anchor = uniqueAnchors[i]
    if (mainNodes.has(anchor.vertexId)) continue
    // Beide Wege enden im bereits brueckenfreien Hauptnetz (nicht auf einem
    // nur von Weg 1 erzeugten Zwischenknoten), damit der Zusammenschluss
    // wieder brueckenfrei ist. So waechst das Netz organisch aus der Naehe.
    const previousMainNodes = new Set(mainNodes)
    const first = shortestFacePath(adjacency, anchor.vertexId, previousMainNodes, null)
    if (!first) continue
    const blocked = new Set(first.edgeKeys)
    const second = shortestFacePath(adjacency, anchor.vertexId, previousMainNodes, blocked)
    for (const key of first.edgeKeys) edgeKeys.add(key)
    for (const id of first.nodeIds) mainNodes.add(id)
    if (second) {
      for (const key of second.edgeKeys) edgeKeys.add(key)
      for (const id of second.nodeIds) mainNodes.add(id)
    } else {
      missingSecondPath.push(anchor.kind)
    }
  }
  return { edgeKeys, mainNodes, anchors: uniqueAnchors, missingSecondPath, primaryVertexId: primaryId }
}

// Begrenzte 4-spurige Ringachsen auf dem Hauptnetz (Innenstadt-/Quartiersachse).
// Weitere Hauptstrassen bleiben 2-spurig (main2), damit die Stadt nicht von
// breiten Achsen versiegelt wird.
function selectMainRingStyles(ctx, faceEdges, mainEdgeSet) {
  const { part, layout, params } = ctx
  const mapSize = params.mapSize
  const centers = (layout.cores || []).map(c => c.center)
  if (!centers.length && layout.center) centers.push(layout.center)
  const candidates = []
  for (const edge of faceEdges) {
    if (!mainEdgeSet.has(edge.key)) continue
    const va = part.vertices[edge.a]
    const vb = part.vertices[edge.b]
    if (!va || !vb) continue
    const len = Math.hypot(vb.x - va.x, vb.z - va.z)
    if (len < 20 || len > mapSize * 0.08) continue
    const mid = { x: (va.x + vb.x) / 2, z: (va.z + vb.z) / 2 }
    let minDist = Infinity
    for (const c of centers) minDist = Math.min(minDist, Math.hypot(mid.x - c.x, mid.z - c.z))
    if (!Number.isFinite(minDist)) minDist = 0
    const jitter = seededRng(deriveSeed(params.seed, 'main-ring|' + edge.key))()
    const score = minDist / mapSize + jitter * 0.04 - clamp(len / (mapSize * 0.08), 0, 1) * 0.14
    candidates.push({ key: edge.key, score, minDist, len, mid })
  }
  candidates.sort((a, b) => (a.score - b.score) || (a.key < b.key ? -1 : 1))
  // Ringachsen sollen lang genug fuer echte Spurwechsel und Querverbindungen
  // sein; kurze Kanten direkt an den Kernkreuzungen bleiben zweispurig.
  const minRingLen = mapSize * 0.032
  const compactRingHull = mapSize >= 1600 && Number.isFinite(ctx.layout.cityBoundaryHullArea) && ctx.layout.cityBoundaryHullArea < 600000
  const longCandidates = candidates.filter(c => c.len >= minRingLen)
  const pool = (!compactRingHull && longCandidates.length >= 4) ? longCandidates : candidates
  const result = new Map()
  const maxInner = 2
  const maxBelt = 2
  for (let i = 0; i < Math.min(maxInner, pool.length); i++) {
    result.set(pool[i].key, 'innerRing')
  }
  for (let i = maxInner; i < Math.min(maxInner + maxBelt, pool.length); i++) {
    result.set(pool[i].key, 'beltRing')
  }
  // Zusaetzliche Ringachsen variieren mit dem Seed: manche Staedte besitzen
  // ein dichteres Hauptachsen-Netz, andere ein schlankeres Rueckgrat.
  const extraRng = seededRng(deriveSeed(params.seed, 'main-ring-extra'))
  const maxExtra = Math.min(5, Math.max(0, pool.length - maxInner - maxBelt))
  const extraRings = Math.min(maxExtra, Math.floor(extraRng() * (maxExtra + 1)))
  for (let i = 0; i < extraRings; i++) {
    const cand = pool[maxInner + maxBelt + i]
    result.set(cand.key, extraRng() < 0.45 ? 'innerRing' : 'beltRing')
  }
  return result
}

function classifyEdgeStyle(edge, ctx, edgeSeed) {
  const faces = edge.faces
  const districts = faces.map(f => ctx.districtsByIndex[f.districtIndex]).filter(Boolean)
  const rng = seededRng(edgeSeed)
  const roll = rng()
  // Jede Stadt besitzt eine eigene Sammelstrassen-Praegung (z. B. mehr
  // klassische Quartiersstrassen oder mehr Sammelstrassen); lokale enge
  // Wohnstrassen bleiben davon unberuehrt, damit der Anteil sehr kleiner
  // Strassen und die Hofstrassen-Qualitaet erhalten bleiben.
  const cityStyleBias = (seededRng(deriveSeed(ctx.params.seed, 'street-style-bias'))() - 0.5) * 0.28
  const collectorRoll = r => clamp(r + cityStyleBias * 1.8, 0, 1)

  const crossLink = ctx.crossLinkByKey.get(edge.key) || null
  if (crossLink) {
    const isMain = ctx.mainEdgeSet.has(edge.key)
    const styleKey = isMain
      ? 'main2'
      : (crossLink.districtType === 'industrial'
        ? 'outerRing'
        : (crossLink.districtType === 'downtown' || crossLink.districtType === 'commercial' ? 'sideInner' : 'collector2'))
    return {
      tier: 'main',
      hierarchy: isMain ? 'main' : 'collector',
      styleKey,
      wide: false,
      edgeKind: 'crossLink',
      crossLinkId: crossLink.id,
      placeholderName: !isMain,
    }
  }
  if (ctx.mainEdgeSet.has(edge.key)) {
    const styleKey = ctx.ringStyleByEdgeKey.get(edge.key) || 'main2'
    return {
      tier: 'main', hierarchy: 'main', styleKey,
      wide: styleKey !== 'main2',
      edgeKind: 'mainBackbone', placeholderName: false,
    }
  }
  // Lokale Stile (auch sideInner als Innenstadt-Nebenstrasse) bleiben in der
  // lokalen Ebene; nur echte Hof-/Erschliessungsstile zaehlen als Zugang.
  const localHierarchy = styleKey => (styleKey === 'access' || styleKey === 'woonerf') ? 'access' : 'local'
  const safeLocalStyle = styleKey => (COLLECTOR_STYLES.includes(styleKey) || !LOCAL_STYLES.includes(styleKey)) ? 'side' : styleKey
  if (faces.length === 1) {
    const d = districts[0] || null
    const styleKey = safeLocalStyle(chooseDistrictStreetStyle(d, { kind: 'local', roll, scope: 'boundary', styleBias: cityStyleBias }))
    const hierarchy = localHierarchy(styleKey)
    return { tier: hierarchy === 'access' ? 'access' : 'local', hierarchy, styleKey, edgeKind: 'boundary', placeholderName: true }
  }
  const dA = districts[0]
  const dB = districts[1]
  const sameDistrict = dA && dB && dA.index === dB.index
  if (sameDistrict) {
    const va = ctx.part.vertices[edge.a]
    const vb = ctx.part.vertices[edge.b]
    const mid = va && vb ? { x: (va.x + vb.x) / 2, z: (va.z + vb.z) / 2 } : { x: 0, z: 0 }
    const historic = ctx.layout.macroType === 'oldCore' && dist(mid, ctx.layout.center) < ctx.params.mapSize * 0.18
    const styleKey = safeLocalStyle(chooseDistrictStreetStyle(dA, { kind: 'local', roll: rng(), scope: 'interior', historic, styleBias: cityStyleBias }))
    const hierarchy = localHierarchy(styleKey)
    return {
      tier: hierarchy === 'access' ? 'access' : 'local', hierarchy, styleKey,
      edgeKind: 'interior', placeholderName: true, oneWay: false,
    }
  }
  // Viertelgrenze = Sammelstrasse. Kerne, Wohnen, Industrie und Parkrand
  // nutzen die Sammelstile; Hauptstrassen entstehen nur ueber das Rueckgrat.
  const types = [dA && dA.type, dB && dB.type].filter(Boolean)
  const dominant = ((dA && dA.density) || 0) >= ((dB && dB.density) || 0) ? (dA || dB) : (dB || dA)
  let effectiveType = dominant ? dominant.type : 'residential'
  let propertyDistrict = dominant
  if (types.includes('industrial')) {
    effectiveType = 'industrial'
    propertyDistrict = (dA && dA.type === 'industrial') ? dA : ((dB && dB.type === 'industrial') ? dB : dominant)
  } else if (types.includes('downtown') || types.includes('commercial')) {
    effectiveType = 'commercial'
    propertyDistrict = (dA && (dA.type === 'downtown' || dA.type === 'commercial')) ? dA
      : ((dB && (dB.type === 'downtown' || dB.type === 'commercial')) ? dB : dominant)
  } else if (types.length > 0 && types.every(t => t === 'residential')) {
    effectiveType = 'residential'
    propertyDistrict = (dA && dA.type === 'residential') ? dA : ((dB && dB.type === 'residential') ? dB : dominant)
  } else if (types.includes('park')) {
    effectiveType = 'park'
    propertyDistrict = (dA && dA.type === 'park') ? dA : ((dB && dB.type === 'park') ? dB : dominant)
  }
  const effectiveDistrict = propertyDistrict ? { ...propertyDistrict, type: effectiveType } : null
  let styleKey = chooseDistrictStreetStyle(effectiveDistrict, { kind: 'collector', roll: collectorRoll(roll) })
  if (!COLLECTOR_STYLES.includes(styleKey)) styleKey = effectiveType === 'industrial' ? 'outerRing' : 'collector2'
  return {
    tier: 'main', hierarchy: 'collector', styleKey, wide: false,
    edgeKind: 'districtBoundary', placeholderName: false,
    districts: [dA?.index, dB?.index].filter(Number.isFinite),
  }
}

// Phase 2C-3 WP1: objektive Funktionspruefung fuer collector4. Das Basisnetz
// wird ohne Hierarchiefaktor (reine geometrische Laenge) zwischen Kernen und
// Stadtteilzentren durchsucht; nur Kanten auf tatsaechlichen kuerzesten Wegen
// oder Backbone-/Korridorkanten zwischen zwei Ankern sind Kandidaten.
function computeCollector4BasePathUsage(anchors, faceEdges, edgeLengthByKey) {
  const usage = new Map()
  const anchorIds = [...new Set(anchors.map(a => Number(a.vertexId)).filter(Number.isFinite))].sort((a, b) => a - b)
  const anchorSet = new Set(anchorIds)
  if (anchorIds.length < 2) return { usage, anchorSet }
  const adjacency = new Map()
  const add = (from, to, key, len) => {
    if (!adjacency.has(from)) adjacency.set(from, [])
    adjacency.get(from).push({ to, key, len })
  }
  for (const edge of faceEdges) {
    const length = edgeLengthByKey.get(edge.key) || 0
    if (!(length > 0)) continue
    add(edge.a, edge.b, edge.key, length)
    add(edge.b, edge.a, edge.key, length)
  }
  const heapPush = (heap, item) => {
    heap.push(item)
    let i = heap.length - 1
    while (i > 0) {
      const p = (i - 1) >> 1
      const a = heap[i], b = heap[p]
      if (a.d > b.d || (a.d === b.d && a.v >= b.v)) break
      heap[i] = b; heap[p] = a; i = p
    }
  }
  const heapPop = heap => {
    const top = heap[0]
    const last = heap.pop()
    if (heap.length && last) {
      heap[0] = last
      let i = 0
      while (true) {
        const l = i * 2 + 1, r = l + 1
        let m = i
        if (l < heap.length && (heap[l].d < heap[m].d || (heap[l].d === heap[m].d && heap[l].v < heap[m].v))) m = l
        if (r < heap.length && (heap[r].d < heap[m].d || (heap[r].d === heap[m].d && heap[r].v < heap[m].v))) m = r
        if (m === i) break
        const tmp = heap[i]; heap[i] = heap[m]; heap[m] = tmp; i = m
      }
    }
    return top
  }
  for (let si = 0; si < anchorIds.length; si++) {
    const source = anchorIds[si]
    const dist = new Map([[source, 0]])
    const prev = new Map()
    const heap = []
    heapPush(heap, { v: source, d: 0 })
    while (heap.length) {
      const cur = heapPop(heap)
      if (cur.d > (dist.get(cur.v) ?? Infinity) + 1e-9) continue
      for (const e of adjacency.get(cur.v) || []) {
        const nd = cur.d + e.len
        const old = dist.get(e.to) ?? Infinity
        const oldPrev = prev.get(e.to)
        if (nd < old - 1e-9 || (Math.abs(nd - old) <= 1e-9 && oldPrev && e.key < oldPrev.key)) {
          dist.set(e.to, nd)
          prev.set(e.to, { from: cur.v, key: e.key })
          heapPush(heap, { v: e.to, d: nd })
        }
      }
    }
    for (let ti = si + 1; ti < anchorIds.length; ti++) {
      const target = anchorIds[ti]
      if (!prev.has(target)) continue
      let cur = target
      let guard = 0
      while (cur !== source && prev.has(cur) && guard++ < 10000) {
        const step = prev.get(cur)
        usage.set(step.key, (usage.get(step.key) || 0) + 1)
        cur = step.from
      }
    }
  }
  return { usage, anchorSet }
}

function planCollector4Upgrades(ctx, edgeRecords, options) {
  const { faceEdges, anchors, edgeLengthByKey, recordLength, plannedRoadArea, areaBudget } = options
  const baseUsage = computeCollector4BasePathUsage(anchors || [], faceEdges, edgeLengthByKey)
  const anchorSet = baseUsage.anchorSet
  const collectorRecords = edgeRecords.filter(rec => rec.hierarchy === 'collector' && ['collector2', 'ring1', 'sideInner', 'outerRing'].includes(rec.styleKey))
  const totalCollectorLength = collectorRecords.reduce((sum, rec) => sum + recordLength(rec), 0)
  const minLength = Math.max(48, ctx.params.mapSize * 0.03)
  const candidates = []
  for (const rec of collectorRecords) {
    const len = recordLength(rec)
    if (len < minLength) continue
    const pathCount = rec.faceEdge ? (baseUsage.usage.get(rec.edgeKey) || 0) : 0
    let reason = null
    if (pathCount > 0) reason = 'shortestPathBetweenCenters'
    else if (rec.edgeKind === 'corridor') {
      const a = Number(String(rec.aNodeId || '').replace('n-v-', ''))
      const b = Number(String(rec.bNodeId || '').replace('n-v-', ''))
      if (anchorSet.has(a) && anchorSet.has(b)) reason = 'backboneBetweenAnchors'
    }
    if (!reason) continue
    candidates.push({ rec, len, pathCount, reason })
  }
  candidates.sort((a, b) => (b.pathCount - a.pathCount) || (b.len - a.len) ||
    (String(a.rec.id) < String(b.rec.id) ? -1 : String(a.rec.id) > String(b.rec.id) ? 1 : 0))
  let area = plannedRoadArea
  let upgradedLength = 0
  const maxCollector4Length = totalCollectorLength * 0.35
  const reasons = {}
  let upgraded = 0
  for (const cand of candidates) {
    const oldWidth = ROAD_STYLE_DEFS[cand.rec.styleKey].width
    const cost = Math.max(0, ROAD_STYLE_DEFS.collector4.width - oldWidth) * cand.len
    if (area + cost > areaBudget + 1e-9) continue
    if (upgradedLength + cand.len > maxCollector4Length + 1e-9) continue
    area += cost
    upgradedLength += cand.len
    upgraded++
    reasons[cand.reason] = (reasons[cand.reason] || 0) + 1
    const rec = cand.rec
    rec.styleKey = 'collector4'
    rec.hierarchy = 'collector'
    rec.collector4Reason = cand.reason
    rec.functionalProvenance = { category: 'collector4', detail: cand.reason, reason: cand.reason, pathCount: cand.pathCount }
    rec.styleInfo = {
      ...rec.styleInfo, hierarchy: 'collector', styleKey: 'collector4', wide: true,
      collector4Reason: cand.reason, functionalProvenance: rec.functionalProvenance,
    }
  }
  void upgraded; void reasons
  return area
}

function deriveFunctionalProvenance(rec) {
  if (rec.functionalProvenance) return rec.functionalProvenance
  const ek = rec.extraKind
  if (ek === 'corridor') {
    return {
      category: 'corridor',
      detail: rec.major ? (rec.styleKey === 'main6' ? 'majorCorridorMain6' : 'majorCorridorMain4') : 'collectorCorridor',
    }
  }
  if (ek === 'extension') return { category: 'extension', detail: 'extension' }
  if (ek === 'access') return { category: 'accessStub', detail: 'accessStub' }
  if (ek === 'oneWayLane') return { category: 'oneWayStub', detail: 'oneWayStub' }
  if (rec.edgeKind === 'mainBackbone') {
    return { category: 'backbone', detail: rec.styleKey === 'main2' ? 'mainBackboneMain2' : ('mainBackbone-' + rec.styleKey) }
  }
  if (rec.edgeKind === 'crossLink') return { category: 'anchorConnection', detail: 'crossLink' }
  if (rec.edgeKind === 'districtBoundary') return { category: 'districtBoundary', detail: 'districtBoundary' }
  if (rec.edgeKind === 'boundary' || rec.edgeKind === 'interior') return { category: 'localStreet', detail: rec.edgeKind }
  return { category: 'special', detail: rec.edgeKind || rec.purpose || 'street' }
}

function planStreetGraph(ctx) {
  const { part, layout, params, districtsByIndex } = ctx
  const seed = params.seed
  const mapSize = params.mapSize
  const half = mapSize / 2
  const rng = seededRng(deriveSeed(seed, 'street-graph'))

  // 1) Kandidaten fuer Zufahrten und Ausfallstrassen auf Cluster-Aussenrändern.
  const boundaryCands = gatherBoundaryCandidates(part, layout)
  const extCount = 2
  const desiredAccess = clamp(Math.round(2 + params.roadDensity * 3), 2, 4)
  const desiredRamps = mapSize >= 1200 ? 2 : 1
  const extLenBase = clamp(mapSize * 0.028, 24, 60)
  const rampLenBase = clamp(mapSize * 0.030, 24, 62)
  const upperLenBase = clamp(mapSize * 0.050, 44, 108)
  const accessLenBase = clamp(mapSize * 0.040, 26, 74)
  ctx.rampLenBase = rampLenBase
  ctx.upperLenBase = upperLenBase
  ctx.accessLenBase = accessLenBase
  const corridorPoints = []
  for (const c of layout.corridors) {
    corridorPoints.push(c.from, c.to)
  }
  const siteRng = seededRng(deriveSeed(seed, 'outward-sites'))
  const extensionSites = pickOutwardSites(boundaryCands, extCount, siteRng, {
    layout, params, kind: 'extension',
    clearLength: extLenBase + rampLenBase + 44,
    minRoom: extLenBase + rampLenBase + 8,
    separation: 0.065,
    avoidPoints: corridorPoints,
  })
  const accessSites = pickOutwardSites(boundaryCands, desiredAccess, siteRng, {
    layout, params, kind: 'access',
    clearLength: accessLenBase + 58,
    minRoom: 16,
    separation: 0.042,
    avoidPoints: [...corridorPoints, ...extensionSites.map(s => s.midpoint)],
  })

  // 2) Korridor-Endpunkte an die Cluster-Grenzen anbinden (planare Teilung).
  for (const corridor of layout.corridors) {
    const fromAttach = attachPointToClusterBoundary(part, corridor.fromClusterIndex, corridor.from)
    const toAttach = attachPointToClusterBoundary(part, corridor.toClusterIndex, corridor.to)
    corridor.fromVertexId = fromAttach.vertexId
    corridor.toVertexId = toAttach.vertexId
    corridor.from = { ...fromAttach.point }
    corridor.to = { ...toAttach.point }
    corridor.length = dist(corridor.from, corridor.to)
  }

  // 3) Ausfallstrassen und Zufahrten anlegen (Attach-Punkt + Terminal).
  const extraNodes = []
  const extraEdges = []
  ctx.extensions = []
  ctx.accessStubs = []
  const extNames = uniqueNames(ARTERIAL_NAMES, extensionSites.length, seededRng(deriveSeed(seed, 'ext-names')), 'Ausfallstrasse')
  for (let k = 0; k < extensionSites.length; k++) {
    const site = extensionSites[k]
    const attach = attachPointToClusterBoundary(part, site.clusterIndex, site.midpoint)
    const start = attach.point
    const room = roomAlongRay(start, site.outward, half, 16)
    const extLen = clamp(Math.min(extLenBase, room * 0.42), 16, extLenBase)
    const terminal = { x: start.x + site.outward.x * extLen, z: start.z + site.outward.z * extLen }
    const terminalId = 'n-ext-' + k
    extraNodes.push({ id: terminalId, x: terminal.x, z: terminal.z, layer: 0, kind: 'end' })
    extraEdges.push({
      id: 'r-ext-' + k,
      aNodeId: 'n-v-' + attach.vertexId,
      bNodeId: terminalId,
      styleKey: 'arterialOut',
      step: 'main',
      nameCategory: 'arterial',
      extraKind: 'extension',
      index: k,
    })
    ctx.extensions.push({
      index: k,
      column: k,
      terminalNodeId: terminalId,
      roadId: 'r-ext-' + k,
      length: extLen,
      center: layout.center,
      attachVertexId: attach.vertexId,
      attachPoint: { ...attach.point },
      terminal,
      dir: { x: site.outward.x, z: site.outward.z },
      clusterIndex: site.clusterIndex,
      room,
      name: extNames[k],
    })
  }
  const accessNames = uniqueNames(ACCESS_NAMES, accessSites.length, seededRng(deriveSeed(seed, 'access-names')), 'Zufahrt')
  for (let k = 0; k < accessSites.length; k++) {
    const site = accessSites[k]
    const attach = attachPointToClusterBoundary(part, site.clusterIndex, site.midpoint)
    const start = attach.point
    const room = roomAlongRay(start, site.outward, half, 4)
    const accLen = clamp(Math.min(accessLenBase, Math.max(16, room - 4)), 14, accessLenBase)
    const terminal = { x: start.x + site.outward.x * accLen, z: start.z + site.outward.z * accLen }
    const terminalId = 'n-acc-' + k
    extraNodes.push({ id: terminalId, x: terminal.x, z: terminal.z, layer: 0, kind: 'end' })
    extraEdges.push({
      id: 'r-acc-' + k,
      aNodeId: 'n-v-' + attach.vertexId,
      bNodeId: terminalId,
      styleKey: 'access',
      step: 'local',
      nameCategory: 'access',
      extraKind: 'access',
      index: k,
    })
    ctx.accessStubs.push({
      index: k,
      terminalNodeId: terminalId,
      roadId: 'r-acc-' + k,
      length: accLen,
      center: layout.center,
      attachVertexId: attach.vertexId,
      attachPoint: { ...attach.point },
      terminal,
      dir: { x: site.outward.x, z: site.outward.z },
      clusterIndex: site.clusterIndex,
    })
  }

  // 3b) Oeffentliche Stichwege: kurze zweiseitige Stichstrassen von der
  // Cluster-Aussenkante nach aussen (ehemalige Einbahnstiche, WP2-2E).
  const stubLenBase = clamp(mapSize * 0.024, 16, 42)
  const desiredOneWays = mapSize >= 1200 ? 2 : 1
  const oneWayRng = seededRng(deriveSeed(seed, 'one-way-stubs'))
  const avoidStub = [...corridorPoints, ...extensionSites.map(s => s.midpoint), ...accessSites.map(s => s.midpoint)]
  const stubCandidates = boundaryCands
    .map(c => ({ c, roll: oneWayRng() }))
    .sort((a, b) => a.roll - b.roll)
    .map(x => x.c)
  let oneWayCount = 0
  const chosenStubMid = []
  for (const c of stubCandidates) {
    if (oneWayCount >= desiredOneWays) break
    if (avoidStub.some(p => dist(p, c.midpoint) < mapSize * 0.06)) continue
    if (chosenStubMid.some(p => dist(p, c.midpoint) < mapSize * 0.07)) continue
    const startRoom = roomAlongRay(c.midpoint, c.outward, half, 12)
    if (startRoom < 14) continue
    const probeLen = Math.min(stubLenBase, startRoom - 2)
    const probeEnd = { x: c.midpoint.x + c.outward.x * probeLen, z: c.midpoint.z + c.outward.z * probeLen }
    if (!segmentStaysClearOfClusters(layout, c.clusterIndex, c.midpoint, probeEnd, 6)) continue
    const attach = attachPointToClusterBoundary(part, c.clusterIndex, c.midpoint)
    const start = attach.point
    const room = roomAlongRay(start, c.outward, half, 10)
    if (room < 14) continue
    const len = Math.min(stubLenBase, room - 2)
    const terminal = { x: start.x + c.outward.x * len, z: start.z + c.outward.z * len }
    const terminalId = 'n-ow-' + oneWayCount
    extraNodes.push({ id: terminalId, x: terminal.x, z: terminal.z, layer: 0, kind: 'end' })
    extraEdges.push({
      id: 'r-ow-' + oneWayCount,
      aNodeId: 'n-v-' + attach.vertexId,
      bNodeId: terminalId,
      styleKey: 'woonerf',
      step: 'local',
      nameCategory: 'local',
      extraKind: 'oneWayLane',
      oneWay: false,
      index: oneWayCount,
    })
    ctx.legacyStubAttachNodeIds.add('n-v-' + attach.vertexId)
    chosenStubMid.push(c.midpoint)
    oneWayCount++
  }

  // 4) Finale Flaechenkanten einsammeln und Stile zuordnen.
  // 2B-2: Nach allen Blockteilungen und Rand-Einfuegungen sicherstellen, dass
  // jeder Knoten, der auf einer Kante einer Nachbarflaeche liegt, dort auch
  // eingetragen ist. Sonst entstehen bei fast kollinearen Schnitten
  // ueberlappende Kanten und Knoten mit mehr als vier Strassenarmen.
  const allVertexIds = []
  for (let vid = 0; vid < part.vertices.length; vid++) if (part.vertices[vid]) allVertexIds.push(vid)
  propagateVerticesOnEdges(part, allVertexIds, [])
  const faceEdges = collectFaceEdges(part)
  // 2B-3: brueckenfreies Hauptstrassennetz und begrenzte Ringachsen bestimmen,
  // bevor die Kanten klassifiziert und als Straßen gebaut werden.
  const backbone = selectMainBackboneEdges(ctx, faceEdges)
  ctx.mainEdgeSet = backbone.edgeKeys
  ctx.mainBackboneInfo = backbone
  ctx.ringStyleByEdgeKey = selectMainRingStyles(ctx, faceEdges, ctx.mainEdgeSet)
  let main6Assigned = false
  const edgeRecords = []
  for (const edge of faceEdges) {
    const edgeSeed = deriveSeed(seed, 'edge-style|' + edge.a + '|' + edge.b)
    const style = classifyEdgeStyle(edge, ctx, edgeSeed)
    const upperLevel = style.hierarchy === 'main' || style.hierarchy === 'collector'
    const record = {
      id: 'r-fe-' + edge.a + '-' + edge.b,
      aNodeId: 'n-v-' + edge.a,
      bNodeId: 'n-v-' + edge.b,
      edgeKey: edge.key,
      styleKey: style.styleKey,
      styleInfo: { ...style, hierarchy: style.hierarchy, purpose: 'street' },
      hierarchy: style.hierarchy,
      edgeKind: style.edgeKind,
      purpose: 'street',
      crossLinkId: style.crossLinkId || null,
      districts: style.districts || edge.faces.map(f => f.districtIndex),
      step: upperLevel ? 'main' : 'local',
      nameCategory: upperLevel ? 'arterial' : 'local',
      oneWay: !!style.oneWay,
      faceEdge: true,
      clusterIndex: edge.faces[0].clusterIndex,
      faces: edge.faces,
    }
    edgeRecords.push(record)
  }
  // Korridore: Hauptkorridore mehrspurig, lokale Korridore aus Viertelprofil.
  for (const corridor of layout.corridors) {
    let styleKey = 'side'
    let tier = 'main'
    if (corridor.major) {
      if (!main6Assigned) { styleKey = 'main6'; main6Assigned = true }
      else styleKey = 'main4'
    } else {
      const cA = districtsByIndex.find(d => d.clusterIndex === corridor.fromClusterIndex)
      const cB = districtsByIndex.find(d => d.clusterIndex === corridor.toClusterIndex)
      const types = [cA && cA.type, cB && cB.type]
      if (types.includes('industrial')) styleKey = 'outerRing'
      else if (types.includes('downtown') || types.includes('commercial')) styleKey = 'sideInner'
      else styleKey = 'collector2'
      void tier
    }
    const corridorHierarchy = corridor.major ? 'main' : 'collector'
    edgeRecords.push({
      id: 'r-cor-' + corridor.index,
      aNodeId: 'n-v-' + corridor.fromVertexId,
      bNodeId: 'n-v-' + corridor.toVertexId,
      styleKey,
      hierarchy: corridorHierarchy,
      edgeKind: 'corridor',
      purpose: 'corridor',
      styleInfo: { hierarchy: corridorHierarchy, purpose: 'corridor', edgeKind: 'corridor' },
      step: 'main',
      nameCategory: 'arterial',
      extraKind: 'corridor',
      corridorId: corridor.id,
      corridorIndex: corridor.index,
      clusterIndex: corridor.fromClusterIndex,
      major: !!corridor.major,
    })
  }
  edgeRecords.push(...extraEdges)

  // WP1: Keine rollen- oder templategetriebenen Aufwertungen mehr. Die beiden
  // Block-Kreuz-Splits bleiben Topologie; ihre Arme folgen der normalen
  // funktionalen Klassifikation. main6 entsteht nur aus Korridor/Backbone.
  // Eine durchgehende lange Hauptachse als main6 auszeichnen, damit das
  // mehrspurige Netz nicht nur aus kurzen Armen der Kernkreuzung besteht.
  const edgeLengthByKey = new Map(faceEdges.map(edge => {
    const va = part.vertices[edge.a]
    const vb = part.vertices[edge.b]
    return [edge.key, va && vb ? Math.hypot(vb.x - va.x, vb.z - va.z) : 0]
  }))
  const longMainThreshold = Math.max(64, ctx.params.mapSize * 0.038)
  const compactHull = ctx.params.mapSize >= 1600 && Number.isFinite(layout.cityBoundaryHullArea) && layout.cityBoundaryHullArea < 600000
  const longMainTargets = edgeRecords
    .filter(rec => rec.faceEdge && rec.edgeKind === 'mainBackbone' && rec.hierarchy === 'main' && ctx.mainEdgeSet.has(rec.edgeKey) &&
      ['innerRing', 'beltRing', 'main4', 'main2'].includes(rec.styleKey) &&
      (edgeLengthByKey.get(rec.edgeKey) || 0) >= longMainThreshold)
    .sort((a, b) => ((edgeLengthByKey.get(b.edgeKey) || 0) - (edgeLengthByKey.get(a.edgeKey) || 0)) || (a.edgeKey < b.edgeKey ? -1 : 1))
  if (longMainTargets.length) {
    const pick = longMainTargets[0]
    pick.styleKey = 'main6'
    pick.hierarchy = 'main'
    pick.functionalProvenance = { category: 'backbone', detail: 'backboneLongMainAxisMain6' }
    pick.styleInfo = { ...pick.styleInfo, hierarchy: 'main', styleKey: 'main6', wide: true, functionalProvenance: pick.functionalProvenance }
    main6Assigned = true
  }
  // Weitere lange Hauptstrassen vier-spurig ausbauen, solange der geschaetzte
  // Strassenflaechenanteil im Budget bleibt. Kompakte Staedte mit kleiner
  // Hull-Flaeche erhalten dadurch weniger breite Achsen als weitlaeufige.
  const vertexLength = (aNodeId, bNodeId) => {
    const va = part.vertices[Number(String(aNodeId).replace('n-v-', ''))]
    const vb = part.vertices[Number(String(bNodeId).replace('n-v-', ''))]
    return va && vb ? Math.hypot(vb.x - va.x, vb.z - va.z) : 0
  }
  const recordLength = rec => rec.faceEdge
    ? (edgeLengthByKey.get(rec.edgeKey) || 0)
    : vertexLength(rec.aNodeId, rec.bNodeId)
  const estimateRoadArea = () => edgeRecords.reduce((sum, rec) => {
    const width = ROAD_STYLE_DEFS[rec.styleKey]?.width || 7
    return sum + width * recordLength(rec)
  }, 0)
  const hullArea = Number.isFinite(layout.cityBoundaryHullArea) && layout.cityBoundaryHullArea > 0
    ? layout.cityBoundaryHullArea : 1
  const areaBudget = hullArea * 0.29
  let plannedRoadArea = estimateRoadArea()
  const collectorAnchors = (backbone.anchors || []).filter(a => String(a.kind || '').startsWith('core:') || String(a.kind || '').startsWith('district:'))
  plannedRoadArea = planCollector4Upgrades(ctx, edgeRecords, {
    faceEdges, anchors: collectorAnchors, edgeLengthByKey, recordLength, plannedRoadArea, areaBudget,
  })
  const wideRng = seededRng(deriveSeed(ctx.params.seed, 'main-wide-edges'))
  const wideCandidates = edgeRecords
    .filter(rec => rec.faceEdge && rec.edgeKind === 'mainBackbone' && rec.hierarchy === 'main' && ctx.mainEdgeSet.has(rec.edgeKey) &&
      rec.styleKey === 'main2' && recordLength(rec) >= Math.max(52, ctx.params.mapSize * 0.03))
    .map(rec => {
      const ids = String(rec.edgeKey).split('-')
      const va = part.vertices[Number(ids[0])]
      const vb = part.vertices[Number(ids[1])]
      const mid = va && vb ? { x: (va.x + vb.x) / 2, z: (va.z + vb.z) / 2 } : { x: 0, z: 0 }
      return { rec, len: recordLength(rec), mid, wideScore: wideRng() }
    })
    .sort((a, b) => (a.wideScore - b.wideScore) || (a.rec.edgeKey < b.rec.edgeKey ? -1 : 1))
  const widePicked = []
  const minSpacing = ctx.params.mapSize * 0.075
  const maxWideExtras = compactHull ? 0 : Math.max(0, Math.min(96, wideCandidates.length - 3))
  const tryWide = cand => {
    const cost = (ROAD_STYLE_DEFS.main4.width - ROAD_STYLE_DEFS.main2.width) * cand.len
    if (plannedRoadArea + cost > areaBudget) return false
    plannedRoadArea += cost
    cand.rec.styleKey = 'main4'
    cand.rec.hierarchy = 'main'
    cand.rec.functionalProvenance = { category: 'budget', detail: 'budgetWideningMain4' }
    cand.rec.styleInfo = { ...cand.rec.styleInfo, hierarchy: 'main', styleKey: 'main4', wide: true, functionalProvenance: cand.rec.functionalProvenance }
    widePicked.push(cand)
    return true
  }
  for (const cand of wideCandidates) {
    if (widePicked.length >= maxWideExtras) break
    if (widePicked.every(p => Math.hypot(p.mid.x - cand.mid.x, p.mid.z - cand.mid.z) >= minSpacing)) tryWide(cand)
  }
  for (const cand of wideCandidates) {
    if (widePicked.length >= maxWideExtras) break
    if (!widePicked.includes(cand)) tryWide(cand)
  }

  // 5) Namen deterministisch vergeben.
  let arterialCount = 0
  let localCount = 0
  let accessCount = 0
  for (const rec of edgeRecords) {
    if (rec.nameCategory === 'arterial') arterialCount++
    else if (rec.nameCategory === 'access') accessCount++
    else localCount++
  }
  const arterialNames = uniqueNames(ARTERIAL_NAMES, Math.max(arterialCount, 1), seededRng(deriveSeed(seed, 'road-names-arterial')), 'Hauptstrasse')
  const localNames = uniqueNames(LOCAL_NAMES, Math.max(localCount, 1), seededRng(deriveSeed(seed, 'road-names-local')), 'Strasse')
  let aCursor = 0
  let lCursor = 0
  let accCursor = 0
  for (const rec of edgeRecords) {
    if (rec.extraKind === 'extension' && rec.index != null && extNames[rec.index]) rec.name = extNames[rec.index]
    else if (rec.extraKind === 'access' && rec.index != null && accessNames[rec.index]) rec.name = accessNames[rec.index]
    else if (rec.nameCategory === 'arterial') rec.name = arterialNames[aCursor++]
    else if (rec.nameCategory === 'access') rec.name = accessNames[accCursor++] || ACCESS_NAMES[accCursor % ACCESS_NAMES.length]
    else rec.name = localNames[lCursor++]
  }
  // Funktionale Herkunft jeder Kante festhalten (vor der Template-Auswahl).
  for (const rec of edgeRecords) {
    if (rec.collector4Reason && rec.functionalProvenance?.category !== 'collector4') {
      rec.functionalProvenance = { category: 'collector4', detail: rec.collector4Reason, reason: rec.collector4Reason }
    }
    if (!rec.functionalProvenance) rec.functionalProvenance = deriveFunctionalProvenance(rec)
    rec.styleInfo = { ...rec.styleInfo, functionalProvenance: rec.functionalProvenance }
    if (rec.collector4Reason) rec.styleInfo.collector4Reason = rec.collector4Reason
    if (rec.hierarchy !== ROAD_HIERARCHY_BY_STYLE[rec.styleKey]) {
      rec.hierarchy = ROAD_HIERARCHY_BY_STYLE[rec.styleKey]
      rec.styleInfo.hierarchy = rec.hierarchy
    }
  }
  // Hauptstrassen ohne eigenen Namen aus Korridoren erhalten Arteriennamen.
  ctx.edgeRecords = edgeRecords
  ctx.extraNodes = extraNodes
  ctx.nodeDegree = new Map()
  for (const rec of edgeRecords) {
    ctx.nodeDegree.set(rec.aNodeId, (ctx.nodeDegree.get(rec.aNodeId) || 0) + 1)
    ctx.nodeDegree.set(rec.bNodeId, (ctx.nodeDegree.get(rec.bNodeId) || 0) + 1)
  }
  ctx.primaryCrossNodeIds = new Set(ctx.crossInfos.filter(c => Number.isFinite(c.centerVertexId)).map(c => 'n-v-' + c.centerVertexId))
  ctx.blockCrossNodeIds = new Set(ctx.blockCrossInfos.filter(c => Number.isFinite(c.centerVertexId)).map(c => 'n-v-' + c.centerVertexId))
  // Kantenlisten der geplanten Bloecke nach allen Rand-Einfuegungen aktualisieren,
  // damit die spaetere Face-Extraktion exakt zugeordnet werden kann.
  for (const pb of ctx.plannedBlocks) {
    const f = ctx.part.faces.get(pb.faceId)
    if (!f) continue
    pb.nodeIds = f.nodeIds.map(vid => 'n-v-' + vid)
    pb.area = polygonAreaLocal(ctx.part, f)
  }
}

function purposeForRecord(rec) {
  if (rec.extraKind === 'extension') return 'extension'
  if (rec.extraKind === 'access') return 'accessStub'
  if (rec.extraKind === 'oneWayLane') return 'oneWayStub'
  if (rec.extraKind === 'corridor') return 'corridor'
  return rec.purpose || 'street'
}

function ensureNodes(ctx) {
  if (ctx._nodesReady) return
  const net = ctx.network
  const used = new Set()
  for (const rec of ctx.edgeRecords) {
    used.add(rec.aNodeId)
    used.add(rec.bNodeId)
  }
  const verts = ctx.part.vertices
  const vertexIds = []
  for (const nodeId of used) {
    if (!nodeId.startsWith('n-v-')) continue
    const vid = Number(nodeId.slice(4))
    if (Number.isFinite(vid)) vertexIds.push(vid)
  }
  vertexIds.sort((a, b) => a - b)
  for (const vid of vertexIds) {
    const v = verts[vid]
    if (!v) continue
    const degree = ctx.nodeDegree.get('n-v-' + vid) || 0
    net.addNode({ id: 'n-v-' + vid, x: v.x, z: v.z, layer: 0, kind: 'junction' })
    if (degree <= 0) continue
  }
  for (const n of ctx.extraNodes || []) {
    if (net.getNode(n.id)) continue
    net.addNode({ id: n.id, x: n.x, z: n.z, layer: n.layer, kind: n.kind })
  }
  ctx._nodesReady = true
}

// ---------------------------------------------------------------------------
// Schritt 2: Hauptachsen / Korridore / Viertel-Sammelstrassen
// ---------------------------------------------------------------------------
export function generateMainAxes(ctx) {
  ensureNodes(ctx)
  const records = ctx.edgeRecords.filter(r => r.step === 'main' && !r._added)
  for (const rec of records) {
    addStyledRoad(ctx, {
      id: rec.id,
      name: rec.name,
      fromNodeId: rec.aNodeId,
      toNodeId: rec.bNodeId,
      styleKey: rec.styleKey,
      oneWay: !!rec.oneWay,
      layer: 0,
      hierarchy: rec.hierarchy || ROAD_HIERARCHY_BY_STYLE[rec.styleKey] || 'local',
      purpose: rec.purpose || purposeForRecord(rec),
      edgeKind: rec.edgeKind || null,
      districts: rec.districts || null,
      crossLinkId: rec.crossLinkId || null,
      functionalProvenance: rec.functionalProvenance || null,
      collector4Reason: rec.collector4Reason || null,
    })
    rec._added = true
    ctx.mainRoadCount++
  }
}

// ---------------------------------------------------------------------------
// Schritt 3: Nebenstrassen (Blockkanten) und Zufahrten
// ---------------------------------------------------------------------------
export function generateSideStreets(ctx) {
  ensureNodes(ctx)
  const records = ctx.edgeRecords.filter(r => r.step === 'local' && !r._added)
  for (const rec of records) {
    addStyledRoad(ctx, {
      id: rec.id,
      name: rec.name,
      fromNodeId: rec.aNodeId,
      toNodeId: rec.bNodeId,
      styleKey: rec.styleKey,
      oneWay: !!rec.oneWay,
      layer: 0,
      hierarchy: rec.hierarchy || ROAD_HIERARCHY_BY_STYLE[rec.styleKey] || 'local',
      purpose: rec.purpose || purposeForRecord(rec),
      edgeKind: rec.edgeKind || null,
      districts: rec.districts || null,
      crossLinkId: rec.crossLinkId || null,
      functionalProvenance: rec.functionalProvenance || null,
      collector4Reason: rec.collector4Reason || null,
    })
    rec._added = true
    ctx.sideRoadCount++
  }
}

// ---------------------------------------------------------------------------
// Schritt 4: Kreuzungen (Templates nach Grad/Spuranzahl), Rampen, Parkhaeuser
// ---------------------------------------------------------------------------
function armAngles(net, nodeId) {
  const node = net.getNode(nodeId)
  const arms = []
  for (const road of net.getConnectedRoads(nodeId)) {
    const other = road.startNodeId === nodeId ? road.end : road.start
    const angle = Math.atan2(other.z - node.z, other.x - node.x)
    arms.push({ road, angle: angle < 0 ? angle + TAU : angle })
  }
  arms.sort((a, b) => a.angle - b.angle)
  return arms
}

function roundaboutArmsOk(net, nodeId, radius = 13.0) {
  const arms = armAngles(net, nodeId)
  if (arms.length < 3 || arms.length > 6) return false
  // Sehr kurze Arme wuerden Nachbarknoten und Ausfahrten im Kreisverkehrsradius
  // platzieren; dort entstehen enge Schleifen mit extrem niedriger Kurvengeschwindigkeit.
  for (const arm of arms) {
    const roadLen = Math.hypot(arm.road.end.x - arm.road.start.x, arm.road.end.z - arm.road.start.z)
    if (roadLen < radius + 4.0) return false
  }
  const deltas = arms.map(a => Math.max(0.2, (a.road.width / 2 + 1.0) / radius))
  for (let i = 0; i < arms.length; i++) {
    const next = (i + 1) % arms.length
    let gap = arms[next].angle - arms[i].angle
    if (gap <= 0) gap += TAU
    if (gap - deltas[i] - deltas[next] <= 0.12) return false
  }
  return true
}

function addIntersectionSafe(ctx, nodeId, requested, fallback, extraOptions = null) {
  const net = ctx.network
  const options = { id: 'ix-' + nodeId, ...(extraOptions || {}) }
  try {
    const ix = net.addIntersection(nodeId, requested, options)
    ctx.intersectionTypeCounts[ix.type] = (ctx.intersectionTypeCounts[ix.type] || 0) + 1
    return ix
  } catch (err) {
    if (requested === fallback) throw err
    ctx.templateFallbacks.push({ nodeId, requested, used: fallback, reason: err.message })
    const ix = net.addIntersection(nodeId, fallback, options)
    ctx.intersectionTypeCounts[ix.type] = (ctx.intersectionTypeCounts[ix.type] || 0) + 1
    return ix
  }
}

// Phase 2C-2: Kreuzungstypen einmalig vor der Geometrieentspannung
// festlegen. Die Auswahlregeln entsprechen exakt der bisherigen Reihenfolge
// (breite Grad-4, Kreisverkehre, T-Kreuzungen, hohe Grade, uebrige Grad-4).
function planIntersectionTypes(ctx) {
  const { network: net, params } = ctx
  const seed = params.seed
  const plan = []
  const candidates = []
  for (const node of net.getAllNodes()) {
    if (node.layer !== 0) continue
    const roads = net.getConnectedRoads(node.id)
    if (roads.length >= 3) candidates.push({ node, roads })
  }
  candidates.sort((a, b) => (a.node.id < b.node.id ? -1 : a.node.id > b.node.id ? 1 : 0))

  // WP2-2B/2C: Klassifizierung vor der Planung (ohne RNG-Wirkung).
  capturePlannedTopologyDiagnostics(ctx, candidates)
  const plannedDiagnosticByNode = new Map()
  for (const record of ctx.topologyDiagnostics.plan || []) {
    if (record && record.nodeId !== null && record.nodeId !== undefined) plannedDiagnosticByNode.set(String(record.nodeId), record)
  }
  // WP2-2C: Die Klassifizierung wird bei jeder kanonischen Typauswahl
  // beruecksichtigt. Ungueltige Kandidaten fallen nur auf ein strukturell
  // kompatibles Template zurueck und werden nicht still umbenannt.
  const pushPlanEntry = entry => {
    const record = plannedDiagnosticByNode.get(String(entry.nodeId)) || null
    plan.push(applyPlannedTopologySelection(entry, record))
  }

  // 1) Grad-4-Knoten: Template folgt der tatsaechlichen Spurkonfiguration.
  // Nur natürliche 6-Spur-X (alle vier Arme >= 6 Spuren) sind fuer large/turn
  // geeignet; 4-spurige und gemischte Knoten werden regulaer fourWay. Keine
  // Rollen-, Seed- oder Quotensteuerung.
  let naturalSixCounter = 0
  for (const c of candidates.filter(c => c.roads.length === 4)) {
    let type = INTERSECTION_TYPES.FOUR_WAY
    if (c.roads.every(r => (r.laneCount || 0) >= 6)) {
      type = naturalSixCounter % 2 === 0 ? INTERSECTION_TYPES.LARGE : INTERSECTION_TYPES.MULTI_TURN
      naturalSixCounter++
    }
    pushPlanEntry({ nodeId: c.node.id, requested: type, fallback: INTERSECTION_TYPES.FOUR_WAY })
  }

  // 2) Grad-3-Knoten: einige Kreisverkehre, Rest T-Kreuzungen.
  const threeWay = candidates.filter(c => c.roads.length === 3)
  const rngRb = seededRng(deriveSeed(seed, 'roundabouts'))
  const rbTarget = clamp(Math.round((ctx.plannedBlocks.length || 100) / 62), 1, 3)
  const hasOneWay = c => c.roads.some(r => r.oneWay)
  const legacyStubAttachNodeIds = ctx.legacyStubAttachNodeIds || new Set()
  const rbCandidates = threeWay.filter(c => !hasOneWay(c) && !legacyStubAttachNodeIds.has(c.node.id) && roundaboutArmsOk(net, c.node.id, 13.0))
  const shuffledRb = shuffle(rbCandidates, rngRb)
  const roundaboutNodes = new Set()
  for (const c of shuffledRb) {
    if (roundaboutNodes.size >= rbTarget) break
    pushPlanEntry({ nodeId: c.node.id, requested: INTERSECTION_TYPES.ROUNDABOUT, fallback: INTERSECTION_TYPES.T_JUNCTION })
    roundaboutNodes.add(c.node.id)
  }
  if (roundaboutNodes.size === 0 && threeWay.length) {
    const fallbackCandidates = shuffle(threeWay.filter(c => !hasOneWay(c) && !legacyStubAttachNodeIds.has(c.node.id)), rngRb).slice(0, 8)
    for (const c of fallbackCandidates) {
      if (roundaboutNodes.size >= 1) break
      pushPlanEntry({ nodeId: c.node.id, requested: INTERSECTION_TYPES.ROUNDABOUT, fallback: INTERSECTION_TYPES.T_JUNCTION })
      roundaboutNodes.add(c.node.id)
    }
  }
  for (const c of threeWay) {
    if (roundaboutNodes.has(c.node.id)) continue
    pushPlanEntry({ nodeId: c.node.id, requested: INTERSECTION_TYPES.T_JUNCTION, fallback: INTERSECTION_TYPES.T_JUNCTION })
  }
  for (const c of candidates) {
    const deg = c.roads.length
    if (deg <= 4 || hasOneWay(c)) continue
    if (!roundaboutArmsOk(net, c.node.id, 13.0)) {
      pushPlanEntry({
        nodeId: c.node.id,
        requested: INTERSECTION_TYPES.MULTI_WAY,
        fallback: INTERSECTION_TYPES.MULTI_WAY,
        preFallback: { requested: INTERSECTION_TYPES.ROUNDABOUT, used: INTERSECTION_TYPES.MULTI_WAY, reason: 'Arme zu nah fuer Kreisverkehr' },
      })
      continue
    }
    pushPlanEntry({ nodeId: c.node.id, requested: INTERSECTION_TYPES.ROUNDABOUT, fallback: INTERSECTION_TYPES.ROUNDABOUT })
  }
  annotatePlannedTopologyDiagnostics(ctx, plan)
  return plan
}

function segmentsCrossStrict(a, b, c, d) {
  const cross = (p, q, r) => (q.x - p.x) * (r.z - p.z) - (q.z - p.z) * (r.x - p.x)
  const eps = 1e-7
  const o1 = cross(a, b, c)
  const o2 = cross(a, b, d)
  const o3 = cross(c, d, a)
  const o4 = cross(c, d, b)
  if (((o1 > eps && o2 < -eps) || (o1 < -eps && o2 > eps)) &&
      ((o3 > eps && o4 < -eps) || (o3 < -eps && o4 > eps))) return true
  const onSeg = (p, q, r) => {
    const minX = Math.min(p.x, q.x) - eps
    const maxX = Math.max(p.x, q.x) + eps
    const minZ = Math.min(p.z, q.z) - eps
    const maxZ = Math.max(p.z, q.z) + eps
    return r.x >= minX && r.x <= maxX && r.z >= minZ && r.z <= maxZ && Math.abs(cross(p, q, r)) <= eps
  }
  return onSeg(a, b, c) || onSeg(a, b, d) || onSeg(c, d, a) || onSeg(c, d, b)
}

// Phase 2C-2: entspannt Knotenpunkte vor dem Bau der Kreuzungen so, dass
// jede Strasse an einer Kreuzung genug Laenge fuer Trim, Haltelinie und
// Mindestabstand behaelt. Die Topologie (Knoten, Kanten, Flaechen, IDs) bleibt
// unveraendert; nur Koordinaten werden verschoben. Kreuzungen werden nicht
// ueberfahren (Kantenschnittpruefung).
function relaxJunctionSpacing(ctx, plan) {
  const net = ctx.network
  const reqByNode = new Map()
  const radiusByNode = new Map()
  for (const entry of plan) {
    const template = getTemplate(entry.requested)
    if (!template) continue
    const radius = template.radius
    const stopOffset = Number.isFinite(entry.stopOffset) ? entry.stopOffset : template.stopOffset
    radiusByNode.set(entry.nodeId, radius)
    reqByNode.set(entry.nodeId, radius + stopOffset)
  }
  const roads = net.getAllRoads().filter(r => r.layer === 0)
  const margin = 0.9
  const pairConstraints = []
  const junctionNodes = plan.map(e => e.nodeId).filter(id => reqByNode.has(id))
  for (let i = 0; i < junctionNodes.length; i++) {
    const idA = junctionNodes[i]
    const nA = net.getNode(idA)
    if (!nA) continue
    const rA = radiusByNode.get(idA) || 0
    for (let j = i + 1; j < junctionNodes.length; j++) {
      const idB = junctionNodes[j]
      const nB = net.getNode(idB)
      if (!nB) continue
      const rB = radiusByNode.get(idB) || 0
      const d0 = Math.hypot(nB.x - nA.x, nB.z - nA.z)
      // Auch Paare aufnehmen, die erst durch die Entspannung (max. 24 m je
      // Knoten) nahe zusammenruecken koennen; sonst entstehen neue
      // Ueberlappungen zwischen nicht direkt verbundenen Kreuzungen.
      if (d0 < rA + rB + 52) {
        pairConstraints.push({ a: idA, b: idB, minLen: rA + rB + 1.0 })
      }
    }
  }
  const pairsByNode = new Map()
  for (const pc of pairConstraints) {
    for (const [id, other] of [[pc.a, pc.b], [pc.b, pc.a]]) {
      let list = pairsByNode.get(id)
      if (!list) { list = []; pairsByNode.set(id, list) }
      list.push({ other, minLen: pc.minLen })
    }
  }
  const edges = []
  for (const road of roads) {
    const reqA = reqByNode.get(road.startNodeId) || 0
    const reqB = reqByNode.get(road.endNodeId) || 0
    let needExact = 6.0
    let constrained = false
    if (reqA > 0 || reqB > 0) {
      needExact = 2 * Math.max(reqA, reqB) + 8
      constrained = true
      if (reqA > 0 && reqB > 0) {
        const rA = radiusByNode.get(road.startNodeId) || 0
        const rB = radiusByNode.get(road.endNodeId) || 0
        needExact = Math.max(needExact, 25, rA + rB + 8)
      }
    }
    const minLen = needExact + (constrained ? margin : 0)
    edges.push({ road, a: road.startNodeId, b: road.endNodeId, minLen, needExact, constrained })
  }
  const pos = new Map()
  const origin = new Map()
  for (const node of net.getAllNodes()) {
    const p = { x: node.x, z: node.z }
    pos.set(node.id, p)
    origin.set(node.id, { x: node.x, z: node.z })
  }
  const nodeById = new Map([...net.getAllNodes()].map(n => [n.id, n]))
  // Ursprungs-Huelle der geplanten Bloecke: Knoten duerfen sich nur innerhalb
  // dieser Huelle bewegen, damit der organische Stadtfussabdruck (Hull-
  // Radialprofil) nicht durch ausbeulende Randknoten verwaschen wird.
  const hullOfBlocks = (map) => {
    const idByKey = new Map()
    const pts = []
    for (const pb of ctx.plannedBlocks || []) {
      for (const id of pb.nodeIds || []) {
        const p = map.get(id)
        if (!p) continue
        const key = p.x.toFixed(4) + ',' + p.z.toFixed(4)
        if (!idByKey.has(key)) { idByKey.set(key, id); pts.push({ id, x: p.x, z: p.z }) }
      }
    }
    if (pts.length < 3) return []
    pts.sort((a, b) => (a.x - b.x) || (a.z - b.z) || (a.id < b.id ? -1 : 1))
    const cross = (o, a, b) => (a.x - o.x) * (b.z - o.z) - (a.z - o.z) * (b.x - o.x)
    const lower = []
    for (const p of pts) {
      while (lower.length >= 2 && cross(lower[lower.length - 2], lower[lower.length - 1], p) <= 1e-9) lower.pop()
      lower.push(p)
    }
    const upper = []
    for (let i = pts.length - 1; i >= 0; i--) {
      const p = pts[i]
      while (upper.length >= 2 && cross(upper[upper.length - 2], upper[upper.length - 1], p) <= 1e-9) upper.pop()
      upper.push(p)
    }
    return [...lower.slice(0, -1), ...upper.slice(0, -1)]
  }
  const hullBefore = hullOfBlocks(origin)
  let hullPoly = hullBefore.map(p => ({ x: p.x, z: p.z }))
  {
    let area2 = 0
    for (let i = 0; i < hullPoly.length; i++) {
      const a = hullPoly[i]
      const b = hullPoly[(i + 1) % hullPoly.length]
      area2 += a.x * b.z - b.x * a.z
    }
    if (area2 < 0) hullPoly = hullPoly.reverse()
  }
  const insideHull = (p) => {
    if (hullPoly.length < 3) return true
    for (let i = 0; i < hullPoly.length; i++) {
      const a = hullPoly[i]
      const b = hullPoly[(i + 1) % hullPoly.length]
      if ((b.x - a.x) * (p.z - a.z) - (b.z - a.z) * (p.x - a.x) < -1e-5) return false
    }
    return true
  }
  // Flaechen der geplanten Bloecke waehrend der Entspannung mitfuehren:
  // der spaetere Flaechen-Polish stellt die urspruengliche Flaechenverteilung
  // (Gini/Streuung) im Rahmen der zulaessigen Mindestabstaende wieder her.
  const faceAreaByNode = new Map()
  const faceAreas = []
  for (const pb of ctx.plannedBlocks || []) {
    const partLocal = ctx.part
    const f = partLocal?.faces?.get(pb.faceId)
    if (!f) continue
    const pts = partLocal.polygonOf(f)
    let signed = 0
    for (let i = 0; i < pts.length; i++) {
      const a = pts[i]
      const b = pts[(i + 1) % pts.length]
      signed += a.x * b.z - b.x * a.z
    }
    signed /= 2
    const baseAbs = Math.abs(signed)
    if (baseAbs <= 1e-6) continue
    const ids = f.nodeIds.map(v => 'n-v-' + v)
    const rec = { ids, signed, baseAbs }
    faceAreas.push(rec)
    for (const id of ids) {
      let list = faceAreaByNode.get(id)
      if (!list) { list = []; faceAreaByNode.set(id, list) }
      list.push({ rec, idx: ids.indexOf(id) })
    }
  }
  const vertexDelta = (prev, cur, next, cand) => 0.5 * (
    prev.x * (cand.z - cur.z) - (cand.x - cur.x) * prev.z + (cand.x - cur.x) * next.z - next.x * (cand.z - cur.z)
  )
  const applyMove = (id, cand) => {
    const cur = pointOf(id)
    if (!cur) { pos.set(id, cand); return }
    const list = faceAreaByNode.get(id)
    if (list) {
      for (const entry of list) {
        const { rec, idx } = entry
        const n = rec.ids.length
        const prev = pointOf(rec.ids[(idx - 1 + n) % n])
        const next = pointOf(rec.ids[(idx + 1) % n])
        if (!prev || !next) continue
        rec.signed += vertexDelta(prev, cur, next, cand)
      }
    }
    pos.set(id, cand)
    for (const road of roadsByNode.get(id) || []) refreshRoadBuckets(road)
  }
  const roadsByNode = new Map()
  for (const road of roads) {
    for (const id of [road.startNodeId, road.endNodeId]) {
      if (!id) continue
      let list = roadsByNode.get(id)
      if (!list) { list = []; roadsByNode.set(id, list) }
      list.push(road)
    }
  }
  const armNeighborsByNode = new Map()
  for (const [id, list] of roadsByNode) {
    const neighbors = []
    for (const road of list) neighbors.push(road.startNodeId === id ? road.endNodeId : road.startNodeId)
    armNeighborsByNode.set(id, neighbors)
  }
  const isExtraNode = id => !String(id).startsWith('n-v-')
  const pointOf = id => pos.get(id) || nodeById.get(id)
  const CELL = 36
  let roadBuckets = new Map()
  let roadCells = new Map()
  const cellsOfRoad = (road) => {
    const a = pointOf(road.startNodeId)
    const b = pointOf(road.endNodeId)
    if (!a || !b) return []
    const keys = []
    const x0 = Math.floor(Math.min(a.x, b.x) / CELL)
    const x1 = Math.floor(Math.max(a.x, b.x) / CELL)
    const z0 = Math.floor(Math.min(a.z, b.z) / CELL)
    const z1 = Math.floor(Math.max(a.z, b.z) / CELL)
    for (let cx = x0; cx <= x1; cx++) {
      for (let cz = z0; cz <= z1; cz++) keys.push(cx + ',' + cz)
    }
    return keys
  }
  const refreshRoadBuckets = (road) => {
    const old = roadCells.get(road.id) || []
    for (const key of old) {
      const list = roadBuckets.get(key)
      if (!list) continue
      const idx = list.lastIndexOf(road)
      if (idx >= 0) list.splice(idx, 1)
      if (!list.length) roadBuckets.delete(key)
    }
    const keys = cellsOfRoad(road)
    roadCells.set(road.id, keys)
    for (const key of keys) {
      let list = roadBuckets.get(key)
      if (!list) { list = []; roadBuckets.set(key, list) }
      list.push(road)
    }
  }
  const rebuildGrid = () => {
    roadBuckets = new Map()
    roadCells = new Map()
    for (const road of roads) {
      const keys = cellsOfRoad(road)
      roadCells.set(road.id, keys)
      for (const key of keys) {
        let list = roadBuckets.get(key)
        if (!list) { list = []; roadBuckets.set(key, list) }
        list.push(road)
      }
    }
  }
  const armAngles = []
  const angleAsc = (a, b) => a - b
  const armStatsAt = (id, p, overrideId = null, overridePos = null) => {
    armAngles.length = 0
    for (const otherId of armNeighborsByNode.get(id) || []) {
      const other = otherId === overrideId && overridePos ? overridePos : pointOf(otherId)
      if (!other) continue
      const dx = other.x - p.x
      const dz = other.z - p.z
      if (dx * dx + dz * dz < 1) continue
      let a = Math.atan2(dz, dx)
      if (a < 0) a += TAU
      armAngles.push(a)
    }
    const n = armAngles.length
    if (n < 3) return null
    armAngles.sort(angleAsc)
    let minGap = Infinity
    let maxGap = -Infinity
    for (let i = 0; i < n; i++) {
      const next = i + 1 < n ? armAngles[i + 1] : armAngles[0] + TAU
      const gap = next - armAngles[i]
      if (gap < minGap) minGap = gap
      if (gap > maxGap) maxGap = gap
    }
    let noExit = 0
    for (let i = 0; i < n; i++) {
      let hasExit = false
      for (let j = 0; j < n; j++) {
        if (i === j) continue
        let diff = Math.abs(armAngles[i] - armAngles[j])
        if (diff > Math.PI) diff = TAU - diff
        if (diff > 0.80) { hasExit = true; break }
      }
      if (!hasExit) noExit++
    }
    return { armCount: n, minGap, maxGap, noExit }
  }
  let strictFork = false
  const angleStatsOk = (orig, next) => {
    if (!orig || !next) return false
    // Jeder Arm muss eine zulaessige Ausfahrt behalten (nicht nur Wende);
    // extrem kollabierende Winkel werden vermieden, bestehende enge Winkel
    // duerfen sich bewegen. In der ersten Phase bleibt zusaetzlich der
    // Gabelungsschutz aktiv; spaeter darf die Entspannung Gabelungen
    // voruebergehend zulassen, die der Winkel-Reparaturpass zuruecknimmt.
    if (next.minGap < Math.min(orig.minGap, 0.05) - 0.02) return false
    if (next.noExit > 0) return false
    if (strictFork && orig.armCount === 3 && next.maxGap > Math.max(orig.maxGap, 3.60) + 0.02) return false
    return true
  }
  const origAngleStats = new Map()
  for (const id of junctionNodes) {
    const n = nodeById.get(id)
    if (!n) continue
    const stats = armStatsAt(id, { x: n.x, z: n.z })
    if (stats) origAngleStats.set(id, stats)
  }
  const angleOk = (id, cand) => {
    if (!reqByNode.has(id)) return true
    const orig = origAngleStats.get(id)
    if (!orig) return true
    return angleStatsOk(orig, armStatsAt(id, cand))
  }
  const crossingOk = (id, cand) => {
    const incident = roadsByNode.get(id) || []
    for (const r1 of incident) {
      const a1 = r1.startNodeId === id ? cand : pointOf(r1.startNodeId)
      const b1 = r1.endNodeId === id ? cand : pointOf(r1.endNodeId)
      if (!a1 || !b1) continue
      if (Math.hypot(b1.x - a1.x, b1.z - a1.z) < 0.05) return false
      const minX1 = Math.min(a1.x, b1.x) - 0.02
      const maxX1 = Math.max(a1.x, b1.x) + 0.02
      const minZ1 = Math.min(a1.z, b1.z) - 0.02
      const maxZ1 = Math.max(a1.z, b1.z) + 0.02
      const cx0 = Math.floor((minX1 - 5) / CELL)
      const cx1 = Math.floor((maxX1 + 5) / CELL)
      const cz0 = Math.floor((minZ1 - 5) / CELL)
      const cz1 = Math.floor((maxZ1 + 5) / CELL)
      const nearby = new Set()
      for (let cx = cx0; cx <= cx1; cx++) {
        for (let cz = cz0; cz <= cz1; cz++) {
          const list = roadBuckets.get(cx + ',' + cz)
          if (list) for (const r of list) nearby.add(r)
        }
      }
      for (const r2 of nearby) {
        if (r2 === r1) continue
        if (r2.startNodeId === r1.startNodeId || r2.startNodeId === r1.endNodeId ||
            r2.endNodeId === r1.startNodeId || r2.endNodeId === r1.endNodeId) continue
        const a2 = pointOf(r2.startNodeId)
        const b2 = pointOf(r2.endNodeId)
        if (!a2 || !b2) continue
        if (Math.max(a2.x, b2.x) < minX1 || Math.min(a2.x, b2.x) > maxX1) continue
        if (Math.max(a2.z, b2.z) < minZ1 || Math.min(a2.z, b2.z) > maxZ1) continue
        if (segmentsCrossStrict(a1, b1, a2, b2)) return false
      }
    }
    return true
  }
  const moveVerdict = (id, cand) => {
    if (!insideHull(cand)) return 'cross'
    if (!angleOk(id, cand)) return 'angle'
    for (const r1 of roadsByNode.get(id) || []) {
      const otherId = r1.startNodeId === id ? r1.endNodeId : r1.startNodeId
      if (reqByNode.has(otherId)) {
        const origOther = origAngleStats.get(otherId)
        const otherPos = pointOf(otherId)
        if (origOther && otherPos) {
          const nextOther = armStatsAt(otherId, otherPos, id, cand)
          if (!angleStatsOk(origOther, nextOther)) return 'angle'
        }
      }
    }
    return crossingOk(id, cand) ? 'ok' : 'cross'
  }
  const edgeByRoad = new Map(edges.map(e => [e.road.id, e]))
  const armWarningScore = (stats, orig) => {
    if (!stats) return 1000
    let score = 0
    if (stats.noExit > 0) score += 10000
    if (orig && orig.armCount === 3) {
      const forkOver = Math.max(0, stats.maxGap - 3.665)
      if (forkOver > 0) score += 80 + forkOver * 300
      if (orig.maxGap <= 3.665) score += Math.max(0, stats.maxGap - orig.maxGap) * 20
    }
    if (stats.minGap < 0.3491) score += 45 + (0.3491 - stats.minGap) * 160
    else if (stats.minGap < 0.5236) score += 15 + (0.5236 - stats.minGap) * 70
    if (orig) score += Math.max(0, orig.minGap - stats.minGap) * 8
    return score
  }
  const blocked = { angle: 0, cross: 0, fallback: 0 }
  const MAX_ITERS = 320
  let iterations = 0
  let lastMaxDeficit = Infinity
  rebuildGrid()
  for (let iter = 0; iter < MAX_ITERS; iter++) {
    iterations = iter + 1
    strictFork = iter < 90
    const corr = new Map()
    let maxDeficit = 0
    const addPush = (a, b, deficit) => {
      const pa = pointOf(a)
      const pb = pointOf(b)
      if (!pa || !pb) return
      const dx = pb.x - pa.x
      const dz = pb.z - pa.z
      const d = Math.hypot(dx, dz)
      const ux = d > 1e-6 ? dx / d : 1
      const uz = d > 1e-6 ? dz / d : 0
      const half = deficit * 0.55 / 2
      const ca = corr.get(a) || { x: 0, z: 0 }
      ca.x -= ux * half; ca.z -= uz * half
      corr.set(a, ca)
      const cb = corr.get(b) || { x: 0, z: 0 }
      cb.x += ux * half; cb.z += uz * half
      corr.set(b, cb)
    }
    for (const e of edges) {
      if (e.minLen <= 0) continue
      const pa = pointOf(e.a)
      const pb = pointOf(e.b)
      if (!pa || !pb) continue
      const d = Math.hypot(pb.x - pa.x, pb.z - pa.z)
      const deficit = e.minLen - d
      if (deficit <= 1e-3) continue
      if (deficit > maxDeficit) maxDeficit = deficit
      addPush(e.a, e.b, deficit)
    }
    for (const pc of pairConstraints) {
      const pa = pointOf(pc.a)
      const pb = pointOf(pc.b)
      if (!pa || !pb) continue
      const d = Math.hypot(pb.x - pa.x, pb.z - pa.z)
      const deficit = Math.min(pc.minLen - d, 60)
      if (deficit <= 1e-3) continue
      addPush(pc.a, pc.b, deficit)
    }
    // Alle Pflichtkanten liegen mindestens 0,10 m ueber der exakten
    // Mindestlaenge: Ziel erreicht (der Rest des Margenpuffers wird vom
    // Winkel-Reparaturpass genutzt).
    if (maxDeficit <= 0.80) {
      lastMaxDeficit = maxDeficit
      break
    }
    lastMaxDeficit = maxDeficit
    if (!corr.size) break
    for (const [id, delta] of corr) {
      const cur = pos.get(id)
      const org = origin.get(id)
      if (!cur || !org) continue
      // Sehr leichte Rueckstellkraft erhaelt die organische Ausgangsform, ohne
      // kleine Restdefizite zu blockieren.
      let mx = delta.x * 0.9 + (org.x - cur.x) * 0.001
      let mz = delta.z * 0.9 + (org.z - cur.z) * 0.001
      const m = Math.hypot(mx, mz)
      const maxStep = 1.8
      if (m > maxStep) { mx = mx / m * maxStep; mz = mz / m * maxStep }
      let cand = { x: cur.x + mx, z: cur.z + mz }
      const maxMove = isExtraNode(id) ? 16 : 24
      const od = Math.hypot(cand.x - org.x, cand.z - org.z)
      if (od > maxMove) {
        cand = {
          x: org.x + (cand.x - org.x) / od * maxMove,
          z: org.z + (cand.z - org.z) / od * maxMove,
        }
      }
      const verdict = moveVerdict(id, cand)
      if (verdict === 'ok') applyMove(id, cand)
      else {
        const halfCand = { x: cur.x + mx * 0.35, z: cur.z + mz * 0.35 }
        const verdictHalf = moveVerdict(id, halfCand)
        if (verdictHalf === 'ok') { applyMove(id, halfCand); blocked.fallback++ }
        else if (strictFork) {
          blocked[verdict]++
        } else {
          // Lokale Ausweichsuche: Wenn die direkte Richtung an einem
          // Winkel- oder Kreuzungsschutz scheitert, pruefe acht Richtungen
          // rundherum und waehle diejenige, die den kleinsten Abstand aller
          // angrenzenden Pflichtkanten am meisten verbessert.
          const incident = []
          for (const r of roadsByNode.get(id) || []) {
            const e = edgeByRoad.get(r.id)
            if (e && e.constrained) incident.push(e)
          }
          const slackAt = (posId, p) => {
            let minSlack = Infinity
            for (const e of incident) {
              const pa = e.a === id ? p : pointOf(e.a)
              const pb = e.b === id ? p : pointOf(e.b)
              if (!pa || !pb) continue
              const slack = Math.hypot(pb.x - pa.x, pb.z - pa.z) - e.minLen
              if (slack < minSlack) minSlack = slack
            }
            for (const pc of pairsByNode.get(id) || []) {
              const o = pointOf(pc.other)
              if (!o) continue
              const slack = Math.hypot(o.x - p.x, o.z - p.z) - pc.minLen
              if (slack < minSlack) minSlack = slack
            }
            return minSlack
          }
          let curMinSlack = slackAt(id, cur)
          const hasDeficit = curMinSlack < -0.05
          let bestAlt = null
          let bestSlack = curMinSlack + 0.04
          if (hasDeficit) {
            const baseAngle = Math.atan2(mz, mx)
            for (let k = 1; k < 12; k++) {
              const a = baseAngle + k * TAU / 12
              for (const step of [0.5, 1.0, 1.6]) {
                let alt = { x: cur.x + Math.cos(a) * step, z: cur.z + Math.sin(a) * step }
                const od = Math.hypot(alt.x - org.x, alt.z - org.z)
                if (od > maxMove) {
                  alt = { x: org.x + (alt.x - org.x) / od * maxMove, z: org.z + (alt.z - org.z) / od * maxMove }
                }
                if (moveVerdict(id, alt) !== 'ok') continue
                const minSlack = slackAt(id, alt)
                if (minSlack > bestSlack) { bestSlack = minSlack; bestAlt = alt }
              }
            }
          }
          if (bestAlt) { applyMove(id, bestAlt); blocked.fallback++ }
          else blocked[verdict]++
        }
      }
    }
  }
  // Phase 2C-2c: Flaechenpolish. Knoten mit freiem Spielraum werden so weit
  // zur Ausgangslage zurueckgefuehrt, wie alle Mindestlaengen, Paarabstaende,
  // Winkel- und Planaritaetsschutz es zulassen. Das erhaelt die urspruengliche
  // Blockflaechenverteilung ohne eine Pflichtkante zu verletzen.
  const areaErrorFor = (id, cand) => {
    const list = faceAreaByNode.get(id)
    if (!list) return 0
    const cur = pointOf(id)
    if (!cur) return 0
    let sum = 0
    for (const entry of list) {
      const { rec, idx } = entry
      const n = rec.ids.length
      const prev = pointOf(rec.ids[(idx - 1 + n) % n])
      const next = pointOf(rec.ids[(idx + 1) % n])
      if (!prev || !next) continue
      const signed = rec.signed + vertexDelta(prev, cur, next, cand)
      const dev = (Math.abs(signed) - rec.baseAbs) / rec.baseAbs
      sum += dev * dev
    }
    return sum
  }
  const areaGradient = (id) => {
    const list = faceAreaByNode.get(id)
    if (!list) return { x: 0, z: 0 }
    const cur = pointOf(id)
    if (!cur) return { x: 0, z: 0 }
    let gx = 0
    let gz = 0
    for (const entry of list) {
      const { rec, idx } = entry
      const n = rec.ids.length
      const prev = pointOf(rec.ids[(idx - 1 + n) % n])
      const next = pointOf(rec.ids[(idx + 1) % n])
      if (!prev || !next) continue
      const abs = Math.abs(rec.signed)
      const dev = (abs - rec.baseAbs) / rec.baseAbs
      const dEdS = Math.sign(rec.signed || 1) * dev / rec.baseAbs
      gx += dEdS * 0.5 * (next.z - prev.z)
      gz += dEdS * 0.5 * (prev.x - next.x)
    }
    return { x: gx, z: gz }
  }
  const polishNodes = [...origAngleStats.keys()]
  let polishMoves = 0
  // Zwei Flaechenpolish-Passes stellen die Blockflaechenverteilung wieder her,
  // ohne die organische Formvielfalt zwischen den Seeds zu stark anzugleichen.
  for (let pass = 0; pass < 2; pass++) {
    let acceptedInPass = 0
    for (const id of polishNodes) {
      const cur = pointOf(id)
      if (!cur) continue
      const curErr = areaErrorFor(id, cur)
      if (curErr <= 1e-9) continue
      const grad = areaGradient(id)
      const gm = Math.hypot(grad.x, grad.z)
      if (gm <= 1e-9) continue
      let best = null
      let bestErr = curErr - 1e-6
      for (const step of [0.25, 0.6, 1.2]) {
        const cand = { x: cur.x - grad.x / gm * step, z: cur.z - grad.z / gm * step }
        let valid = true
        for (const r of roadsByNode.get(id) || []) {
          const e = edgeByRoad.get(r.id)
          const a = r.startNodeId === id ? cand : pointOf(r.startNodeId)
          const b = r.endNodeId === id ? cand : pointOf(r.endNodeId)
          if (!a || !b) { valid = false; break }
          const dlen = Math.hypot(b.x - a.x, b.z - a.z)
          if (e && e.constrained) {
            if (dlen < e.needExact + 0.04) { valid = false; break }
          } else if (dlen < 6.04) { valid = false; break }
        }
        if (!valid) continue
        for (const pc of pairsByNode.get(id) || []) {
          const op = pointOf(pc.other)
          if (op && Math.hypot(op.x - cand.x, op.z - cand.z) < pc.minLen - 0.04) { valid = false; break }
        }
        if (!valid) continue
        const err = areaErrorFor(id, cand)
        if (err >= bestErr) continue
        if (moveVerdict(id, cand) !== 'ok') continue
        bestErr = err
        best = cand
      }
      if (best) {
        applyMove(id, best)
        acceptedInPass++
        polishMoves++
      }
    }
    if (!acceptedInPass) break
  }
  // Phase 2C-2d: Flaechenverteilung stabilisieren. Nur wenn die Gini-Verteilung
  // der Blockflaechen gegenueber dem Ausgangszustand gleichmaessiger geworden
  // ist, werden zulaessige Knotenverschiebungen entlang des Varianzgradienten
  // geprueft, bis die urspruengliche Verteilung wiederhergestellt ist.
  const giniOfAreas = (values) => {
    if (!values.length) return 0
    const sorted = [...values].sort((a, b) => a - b)
    let sum = 0
    for (const v of sorted) sum += v
    if (sum <= 0) return 0
    let acc = 0
    for (let i = 0; i < sorted.length; i++) acc += (2 * i - sorted.length + 1) * sorted[i]
    return acc / (sorted.length * sum)
  }
  const baseGini = giniOfAreas(faceAreas.map(r => r.baseAbs))
  let varianceMoves = 0
  const currentAreas = () => faceAreas.map(r => Math.abs(r.signed))
  if (faceAreas.length >= 8 && giniOfAreas(currentAreas()) < baseGini - 0.0005) {
    for (let pass = 0; pass < 5; pass++) {
      if (giniOfAreas(currentAreas()) >= baseGini - 0.0002) break
      const areas = currentAreas()
      const n = areas.length
      let totalArea = 0
      let totalSq = 0
      for (const a of areas) { totalArea += a; totalSq += a * a }
      let acceptedInPass = 0
      for (const id of polishNodes) {
        const cur = pointOf(id)
        const list = faceAreaByNode.get(id)
        if (!cur || !list) continue
        const mean = totalArea / n
        let gx = 0
        let gz = 0
        for (const entry of list) {
          const { rec, idx } = entry
          const len = rec.ids.length
          const prev = pointOf(rec.ids[(idx - 1 + len) % len])
          const next = pointOf(rec.ids[(idx + 1) % len])
          if (!prev || !next) continue
          const signed = rec.signed
          const area = Math.abs(signed)
          const sign = signed >= 0 ? 1 : -1
          const weight = 2 * (area - mean) * sign
          gx += weight * 0.5 * (next.z - prev.z)
          gz += weight * 0.5 * (prev.x - next.x)
        }
        const gm = Math.hypot(gx, gz)
        if (gm <= 1e-9) continue
        let best = null
        let bestVar = totalSq / n - mean * mean
        for (const step of [0.2, 0.5, 1.0]) {
          const cand = { x: cur.x + gx / gm * step, z: cur.z + gz / gm * step }
          let valid = true
          const newAreas = []
          for (const entry of list) {
            const { rec, idx } = entry
            const len = rec.ids.length
            const prev = pointOf(rec.ids[(idx - 1 + len) % len])
            const next = pointOf(rec.ids[(idx + 1) % len])
            if (!prev || !next) { valid = false; break }
            const signed = rec.signed + vertexDelta(prev, cur, next, cand)
            newAreas.push({ rec, oldArea: Math.abs(rec.signed), newArea: Math.abs(signed) })
          }
          if (!valid) continue
          for (const r of roadsByNode.get(id) || []) {
            const e = edgeByRoad.get(r.id)
            const a = r.startNodeId === id ? cand : pointOf(r.startNodeId)
            const b = r.endNodeId === id ? cand : pointOf(r.endNodeId)
            if (!a || !b) { valid = false; break }
            const dlen = Math.hypot(b.x - a.x, b.z - a.z)
            if (e && e.constrained) {
              if (dlen < e.needExact + 0.04) { valid = false; break }
            } else if (dlen < 6.04) { valid = false; break }
          }
          if (!valid) continue
          for (const pc of pairsByNode.get(id) || []) {
            const op = pointOf(pc.other)
            if (op && Math.hypot(op.x - cand.x, op.z - cand.z) < pc.minLen - 0.04) { valid = false; break }
          }
          if (!valid) continue
          let deltaArea = 0
          let deltaSq = 0
          for (const ch of newAreas) {
            deltaArea += ch.newArea - ch.oldArea
            deltaSq += ch.newArea * ch.newArea - ch.oldArea * ch.oldArea
          }
          const nm = (totalArea + deltaArea) / n
          const nv = (totalSq + deltaSq) / n - nm * nm
          if (nv <= bestVar + 1e-4) continue
          if (moveVerdict(id, cand) !== 'ok') continue
          bestVar = nv
          best = { cand, deltaArea, deltaSq }
        }
        if (best) {
          applyMove(id, best.cand)
          totalArea += best.deltaArea
          totalSq += best.deltaSq
          acceptedInPass++
          varianceMoves++
        }
      }
      if (!acceptedInPass) break
    }
  }
  // Phase 2C-3 WP1: Positionspolish. Nach Flaechen- und Winkelkorrekturen
  // werden Knoten so weit wie zulaessig an ihre geplante Ausgangslage
  // zurueckgefuehrt. So bleibt die organische Blockgeometrie unabhaengig von
  // der spaeteren Kreuzungstyp-Wahl erhalten.
  let positionMoves = 0
  // Nur Nicht-Knotenpunkte (Grad < 3) zurueckfuehren: die 2C-2-Entspannung
  // der Kreuzungsknoten und ihre Winkelqualitaet bleibt unangetastet.
  // Knoten, die ueber eine lokale/erschliessende Strasse direkt an einer
  // Kreuzung liegen, bewegen sich hoechstens 1,15 m je Durchlauf, damit sich
  // die Armlaenge und der Anschluss der schmalen Strasse an der Kreuzung
  // nicht sprunghaft veraendern. Haupt-/Sammelstrassen sowie reine
  // Blockinnenknoten werden weiterhin bis zur geplanten Lage zurueckgefuehrt.
  const LOCAL_JUNCTION_STEP_LIMIT = 1.15
  const isLocalJunctionAdjacent = id => (roadsByNode.get(id) || []).some(
    r => !(r.hierarchy === 'main' || r.hierarchy === 'collector') &&
      origAngleStats.has(r.startNodeId === id ? r.endNodeId : r.startNodeId))
  const positionNodes = [...origin.keys()].filter(id => !origAngleStats.has(id))
  for (let pass = 0; pass < 6; pass++) {
    let acceptedInPass = 0
    for (const id of positionNodes) {
      const cur = pointOf(id)
      const org = origin.get(id)
      if (!cur || !org) continue
      const dx = org.x - cur.x
      const dz = org.z - cur.z
      const dist = Math.hypot(dx, dz)
      if (dist <= 0.02) continue
      const ux = dx / dist
      const uz = dz / dist
      let best = null
      let bestDist = dist - 0.02
      for (const step of [0.5, 1.0, 1.15, 1.2, 2.5, 5.0, 9.0]) {
        const use = Math.min(step, dist)
        if (isLocalJunctionAdjacent(id) && use > LOCAL_JUNCTION_STEP_LIMIT + 1e-9) continue
        const cand = { x: cur.x + ux * use, z: cur.z + uz * use }
        let valid = true
        for (const r of roadsByNode.get(id) || []) {
          const e = edgeByRoad.get(r.id)
          const a = r.startNodeId === id ? cand : pointOf(r.startNodeId)
          const b = r.endNodeId === id ? cand : pointOf(r.endNodeId)
          if (!a || !b) { valid = false; break }
          const dlen = Math.hypot(b.x - a.x, b.z - a.z)
          if (e && e.constrained) {
            if (dlen < e.needExact + 0.04) { valid = false; break }
          } else if (dlen < 6.04) { valid = false; break }
        }
        if (!valid) continue
        for (const pc of pairsByNode.get(id) || []) {
          const op = pointOf(pc.other)
          if (op && Math.hypot(op.x - cand.x, op.z - cand.z) < pc.minLen - 0.04) { valid = false; break }
        }
        if (!valid) continue
        if (moveVerdict(id, cand) !== 'ok') continue
        const candDist = Math.hypot(org.x - cand.x, org.z - cand.z)
        if (candDist < bestDist) {
          bestDist = candDist
          best = cand
        }
      }
      if (best) {
        applyMove(id, best)
        acceptedInPass++
        positionMoves++
      }
    }
    if (!acceptedInPass) break
  }
  // Phase 2C-2b: Winkelbegradigung. Die Entspannung darf organische Winkel
  // veraendern; dieser Pass setzt neue oder verschaerfte spitze/parallele Arme
  // und Gabelungen zurueck, solange alle Mindestlaengen und die Planaritaet
  // erhalten bleiben.
  const repairStats = { accepted: 0, improvedNodes: 0 }
  let preRepairArm = 0
  for (const id of origAngleStats.keys()) preRepairArm += armWarningScore(armStatsAt(id, pos.get(id)), origAngleStats.get(id))
  const repairNodes = [...origAngleStats.keys()]
  const repairPasses = 8
  for (let pass = 0; pass < repairPasses; pass++) {
    let acceptedInPass = 0
    for (const id of repairNodes) {
      const cur = pos.get(id)
      const orig = origAngleStats.get(id)
      if (!cur || !orig) continue
      const curStats = armStatsAt(id, cur)
      const curScore = armWarningScore(curStats, orig)
      const origScore = armWarningScore(orig, orig)
      if (curScore <= origScore + 0.05) continue
      const neighborCur = new Map()
      for (const r of roadsByNode.get(id) || []) {
        const otherId = r.startNodeId === id ? r.endNodeId : r.startNodeId
        if (!reqByNode.has(otherId) || !origAngleStats.has(otherId)) continue
        const op = pointOf(otherId)
        if (!op) continue
        neighborCur.set(otherId, armWarningScore(armStatsAt(otherId, op), origAngleStats.get(otherId)))
      }
      const org = origin.get(id)
      const candidates = []
      for (const f of [0.15, 0.3, 0.5, 0.75]) {
        candidates.push({ x: cur.x + (org.x - cur.x) * f, z: cur.z + (org.z - cur.z) * f })
      }
      for (const rad of [0.4, 0.9, 1.6, 2.6, 4.0, 6.0, 8.0]) {
        for (let d = 0; d < 24; d++) {
          const a = d * TAU / 24
          candidates.push({ x: cur.x + Math.cos(a) * rad, z: cur.z + Math.sin(a) * rad })
        }
      }
      let best = null
      let bestTotal = 0
      for (const cand of candidates) {
        const move = Math.hypot(cand.x - org.x, cand.z - org.z)
        if (move > (isExtraNode(id) ? 16 : 24)) continue
        if (!insideHull(cand)) continue
        let valid = true
        for (const r of roadsByNode.get(id) || []) {
          const e = edgeByRoad.get(r.id)
          const a = r.startNodeId === id ? cand : pointOf(r.startNodeId)
          const b = r.endNodeId === id ? cand : pointOf(r.endNodeId)
          if (!a || !b) { valid = false; break }
          const dlen = Math.hypot(b.x - a.x, b.z - a.z)
          if (e && e.constrained) {
            if (dlen < e.needExact + 0.04) { valid = false; break }
          } else if (dlen < 6.04) { valid = false; break }
        }
        if (!valid) continue
        let pairValid = true
        for (const pc of pairsByNode.get(id) || []) {
          const op = pointOf(pc.other)
          if (op && Math.hypot(op.x - cand.x, op.z - cand.z) < pc.minLen - 0.04) { pairValid = false; break }
        }
        if (!pairValid) continue
        const candStats = armStatsAt(id, cand)
        const candScore = armWarningScore(candStats, orig)
        if (candScore >= curScore - 0.03) continue
        let neighborDelta = 0
        for (const [otherId, before] of neighborCur) {
          const op = pointOf(otherId)
          const after = armWarningScore(armStatsAt(otherId, op, id, cand), origAngleStats.get(otherId))
          neighborDelta += after - before
        }
        // Nur verschieben, wenn der Gesamt-Warnwert aller beteiligten Knoten sinkt.
        if (candScore - curScore + neighborDelta >= -0.05) continue
        if (!crossingOk(id, cand)) continue
        const total = candScore + neighborDelta
        if (best === null || total < bestTotal) { best = cand; bestTotal = total }
      }
      if (best) {
        applyMove(id, best)
        acceptedInPass++
        repairStats.accepted++
      }
    }
    if (!acceptedInPass) break
  }
  // Zweiter Positionspolish nach der Winkelbegradigung: nur Bewegungen, die
  // weder die Winkelwarnwerte des Knotens noch die seiner Nachbarn erhoehen.
  for (let pass = 0; pass < 4; pass++) {
    let acceptedInPass = 0
    for (const id of positionNodes) {
      const cur = pointOf(id)
      const org = origin.get(id)
      if (!cur || !org) continue
      const dx = org.x - cur.x
      const dz = org.z - cur.z
      const dist = Math.hypot(dx, dz)
      if (dist <= 0.02) continue
      const ux = dx / dist
      const uz = dz / dist
      const ownOrig = origAngleStats.get(id)
      const curScore = ownOrig ? armWarningScore(armStatsAt(id, cur), ownOrig) : 0
      const neighborBefore = new Map()
      for (const r of roadsByNode.get(id) || []) {
        const otherId = r.startNodeId === id ? r.endNodeId : r.startNodeId
        if (!reqByNode.has(otherId) || !origAngleStats.has(otherId)) continue
        const op = pointOf(otherId)
        if (op) neighborBefore.set(otherId, armWarningScore(armStatsAt(otherId, op, id, cur), origAngleStats.get(otherId)))
      }
      let best = null
      let bestDist = dist - 0.02
      for (const step of [0.3, 0.8, 1.15, 1.6, 3.0, 5.5, 9.0]) {
        const use = Math.min(step, dist)
        if (isLocalJunctionAdjacent(id) && use > LOCAL_JUNCTION_STEP_LIMIT + 1e-9) continue
        const cand = { x: cur.x + ux * use, z: cur.z + uz * use }
        let valid = true
        for (const r of roadsByNode.get(id) || []) {
          const e = edgeByRoad.get(r.id)
          const a = r.startNodeId === id ? cand : pointOf(r.startNodeId)
          const b = r.endNodeId === id ? cand : pointOf(r.endNodeId)
          if (!a || !b) { valid = false; break }
          const dlen = Math.hypot(b.x - a.x, b.z - a.z)
          if (e && e.constrained) {
            if (dlen < e.needExact + 0.04) { valid = false; break }
          } else if (dlen < 6.04) { valid = false; break }
        }
        if (!valid) continue
        for (const pc of pairsByNode.get(id) || []) {
          const op = pointOf(pc.other)
          if (op && Math.hypot(op.x - cand.x, op.z - cand.z) < pc.minLen - 0.04) { valid = false; break }
        }
        if (!valid) continue
        if (moveVerdict(id, cand) !== 'ok') continue
        const candScore = ownOrig ? armWarningScore(armStatsAt(id, cand), ownOrig) : 0
        if (candScore > curScore + 0.02) continue
        let worse = false
        for (const [otherId, before] of neighborBefore) {
          const op = pointOf(otherId)
          const after = armWarningScore(armStatsAt(otherId, op, id, cand), origAngleStats.get(otherId))
          if (after > before + 0.02) { worse = true; break }
        }
        if (worse) continue
        const candDist = Math.hypot(org.x - cand.x, org.z - cand.z)
        if (candDist < bestDist) {
          bestDist = candDist
          best = cand
        }
      }
      if (best) {
        applyMove(id, best)
        acceptedInPass++
        positionMoves++
      }
    }
    if (!acceptedInPass) break
  }

  // WP2-2G: gezielte Reparatur von Kollisionen nicht direkt verbundener
  // Kreuzungen. Aufgeloest werden nur die dokumentierten Kollisionsarten:
  // Strassensegment (Start-Ende) oder externer Spur-Endpunkt im Radius einer
  // nicht direkt verbundenen Nachbarkreuzung (Kandidaten: freier Abstand
  // < 8 m). Die Topologie bleibt unveraendert; nur Knoten, die an einem
  // tatsaechlichen Konflikt beteiligt sind, werden lokal und deterministisch
  // verschoben. Seeds ohne solchen Konflikt bleiben bitgleich.
  let junctionIntrusionRepair = null
  {
    const REPAIR_MARGIN = 0.25
    const NEAR_PAIR_GAP = 8.0
    const MAX_ITER = 320
    const MAX_MOVE_FROM_START = 16
    const r4 = v => (Number.isFinite(v) ? Math.round(v * 1e4) / 1e4 : null)
    const repairStart = new Map()
    for (const [id, p] of pos) repairStart.set(id, { x: p.x, z: p.z })
    const junctionIds = [...new Set(plan.map(e => e.nodeId))]
      .filter(id => radiusByNode.has(id) && pointOf(id) && nodeById.get(id))
      .sort()
    const junctionSet = new Set(junctionIds)
    const groundRoads = roads
    const segDistInfo = (p, a, b) => {
      const dx = b.x - a.x
      const dz = b.z - a.z
      const l2 = dx * dx + dz * dz
      let t = l2 > 1e-18 ? ((p.x - a.x) * dx + (p.z - a.z) * dz) / l2 : 0
      if (t < 0) t = 0
      else if (t > 1) t = 1
      const q = { x: a.x + dx * t, z: a.z + dz * t }
      return { dist: Math.hypot(q.x - p.x, q.z - p.z), q, t }
    }
    const directPairs = new Set()
    for (const r of groundRoads) {
      if (!r.startNodeId || !r.endNodeId) continue
      if (!junctionSet.has(r.startNodeId) || !junctionSet.has(r.endNodeId)) continue
      directPairs.add(r.startNodeId < r.endNodeId ? r.startNodeId + '|' + r.endNodeId : r.endNodeId + '|' + r.startNodeId)
    }
    // Prognostizierte externe Spur-Endpunkte am Knoten (Basis-Trim ohne
    // Zusatz-Rueckbau; exakt dieselbe Geometrie wie LaneManager). G1-A2b:
    // Offsets kommen aus dem WidthModel-Querschnitt, keine eigene Breitenformel.
    const laneOffsetPoints = (nodeId, road) => {
      const p = pointOf(nodeId)
      const otherId = road.startNodeId === nodeId ? road.endNodeId : road.startNodeId
      const o = pointOf(otherId)
      const rs = pointOf(road.startNodeId)
      const re = pointOf(road.endNodeId)
      if (!p || !o || !rs || !re) return []
      const udx = o.x - p.x
      const udz = o.z - p.z
      const ulen = Math.hypot(udx, udz)
      const ddx = re.x - rs.x
      const ddz = re.z - rs.z
      const rlen = Math.hypot(ddx, ddz)
      if (ulen < 1e-6 || rlen < 1e-6) return []
      const ux = udx / ulen
      const uz = udz / ulen
      const dirx = ddx / rlen
      const dirz = ddz / rlen
      const rx = -dirz
      const rz = dirx
      const cross = net.getRoadCrossSection(road.id)
      if (!cross) throw new Error('Generator-Planung: WidthModel liefert keinen Querschnitt fuer "' + road.id + '"')
      const trim = Math.min(reqByNode.get(nodeId) || 0, Math.max(0, (rlen - 6) / 2))
      const atStart = nodeId === road.startNodeId
      const out = []
      for (const lane of cross.lanes) {
        const isReverse = lane.travel === 'reverse'
        const kind = isReverse ? (atStart ? 'inEnd' : 'outStart') : (atStart ? 'outStart' : 'inEnd')
        const off = lane.centerOffsetM
        out.push({ laneId: lane.laneId, roadId: road.id, kind, x: p.x + rx * off + ux * trim, z: p.z + rz * off + uz * trim })
      }
      return out
    }
    // Einmal als Konflikt erkannte Paare bleiben bis zur vollstaendigen
    // Klaerung aktiv, auch wenn der freie Abstand der Kreuzungszentren
    // waehrend der Verschiebung die 8-m-Kandidatengrenze ueberschreitet.
    const trackedPairs = new Set()
    const evaluate = () => {
      const jp = new Map()
      for (const id of junctionIds) {
        const p = pointOf(id)
        jp.set(id, { x: p.x, z: p.z, r: radiusByNode.get(id) || 0, layer: nodeById.get(id).layer ?? 0 })
      }
      let score = 0
      const hits = []
      // Vollstaendige externe Spurpolylinien je Strasse: Segment zwischen den
      // Basis-Trim-Endpunkten an beiden Knoten (LaneManager schneidet davon nur
      // weitere Teilstuecke ab, nie laengere). Wird pro evaluate() einmal
      // bestimmt und fuer alle Paare wiederverwendet.
      const laneSegmentsByRoad = new Map()
      const getLaneSegments = road => {
        if (laneSegmentsByRoad.has(road.id)) return laneSegmentsByRoad.get(road.id)
        const segs = []
        if (road.startNodeId && road.endNodeId) {
          const sPts = laneOffsetPoints(road.startNodeId, road)
          const ePts = laneOffsetPoints(road.endNodeId, road)
          if (sPts.length && ePts.length) {
            const eMap = new Map(ePts.map(p => [p.laneId, p]))
            for (const sp of sPts) {
              const ep = eMap.get(sp.laneId)
              if (!ep) continue
              segs.push({ laneId: sp.laneId, ax: sp.x, az: sp.z, bx: ep.x, bz: ep.z })
            }
          }
        }
        laneSegmentsByRoad.set(road.id, segs)
        return segs
      }
      for (let i = 0; i < junctionIds.length; i++) {
        const idA = junctionIds[i]
        const A = jp.get(idA)
        for (let j = i + 1; j < junctionIds.length; j++) {
          const idB = junctionIds[j]
          const B = jp.get(idB)
          if (A.layer !== B.layer) continue
          const pk = idA < idB ? idA + '|' + idB : idB + '|' + idA
          if (directPairs.has(pk)) continue
          const dist = Math.hypot(A.x - B.x, A.z - B.z)
          if (!(dist - A.r - B.r < NEAR_PAIR_GAP) && !trackedPairs.has(pk)) continue
          const addRoad = (sourceId, targetId, T) => {
            for (const road of roadsByNode.get(sourceId) || []) {
              if (road.startNodeId === targetId || road.endNodeId === targetId) continue
              const a = pointOf(road.startNodeId)
              const b = pointOf(road.endNodeId)
              if (!a || !b) continue
              const sd = segDistInfo(T, a, b)
              const deficit = T.r + REPAIR_MARGIN - sd.dist
              if (deficit > 1e-9) {
                score += deficit * deficit
                hits.push({ type: 'road', targetId, sourceId, roadId: road.id, dist: sd.dist, deficit, closest: sd.q, t: sd.t, pairKey: pk })
              }
            }
          }
          addRoad(idA, idB, B)
          addRoad(idB, idA, A)
          const addEndpoints = (sourceId, targetId, T) => {
            for (const road of roadsByNode.get(sourceId) || []) {
              if (road.startNodeId === targetId || road.endNodeId === targetId) continue
              for (const e of laneOffsetPoints(sourceId, road)) {
                const d = Math.hypot(e.x - T.x, e.z - T.z)
                const deficit = T.r + REPAIR_MARGIN - d
                if (deficit > 1e-9) {
                  score += deficit * deficit
                  hits.push({ type: 'endpoint', targetId, sourceId, roadId: road.id, laneId: e.laneId, kind: e.kind, ex: e.x, ez: e.z, dist: d, deficit, pairKey: pk })
                }
              }
            }
          }
          addEndpoints(idA, idB, B)
          addEndpoints(idB, idA, A)
          const addLanePolylines = (sourceId, targetId, T) => {
            for (const road of roadsByNode.get(sourceId) || []) {
              if (road.startNodeId === targetId || road.endNodeId === targetId) continue
              for (const seg of getLaneSegments(road)) {
                const sd = segDistInfo(T, { x: seg.ax, z: seg.az }, { x: seg.bx, z: seg.bz })
                const deficit = T.r + REPAIR_MARGIN - sd.dist
                if (deficit > 1e-9) {
                  score += deficit * deficit
                  hits.push({ type: 'lanePolyline', targetId, sourceId, roadId: road.id, laneId: seg.laneId, dist: sd.dist, deficit, closest: sd.q, t: sd.t, pairKey: pk })
                }
              }
            }
          }
          addLanePolylines(idA, idB, B)
          addLanePolylines(idB, idA, A)
        }
      }
      hits.sort((x, y) => (x.pairKey.localeCompare(y.pairKey)) || (x.type.localeCompare(y.type)) || (String(x.roadId).localeCompare(String(y.roadId))) || (String(x.laneId || '').localeCompare(String(y.laneId || ''))))
      return { score, hits }
    }
    const unit = (x, z) => {
      const m = Math.hypot(x, z)
      return m > 1e-9 ? { x: x / m, z: z / m } : null
    }
    const feasible = (id, cand) => {
      const org = origin.get(id)
      if (!org) return false
      if (Math.hypot(cand.x - org.x, cand.z - org.z) > (isExtraNode(id) ? 16 : 24)) return false
      const rs = repairStart.get(id) || org
      if (Math.hypot(cand.x - rs.x, cand.z - rs.z) > MAX_MOVE_FROM_START) return false
      if (!insideHull(cand)) return false
      for (const r of roadsByNode.get(id) || []) {
        const e = edgeByRoad.get(r.id)
        const a = r.startNodeId === id ? cand : pointOf(r.startNodeId)
        const b = r.endNodeId === id ? cand : pointOf(r.endNodeId)
        if (!a || !b) return false
        const dlen = Math.hypot(b.x - a.x, b.z - a.z)
        if (e && e.constrained) {
          // Lokales Laengenbudget: eine Kante darf hoechstens 2 m unter ihre
          // Entspannungs-Mindestlaenge sinken, solange Trim, Haltelinie und
          // 6-m-Restspur weiter passen. Die Kantenwiederherstellung im
          // Reparaturlauf zieht sie wieder auf die volle Mindestlaenge.
          const reqEdge = Math.max(reqByNode.get(r.startNodeId) || 0, reqByNode.get(r.endNodeId) || 0)
          const minAllowed = Math.max(e.needExact - 2.0, 2 * reqEdge + 6.05)
          if (dlen < minAllowed) return false
        } else if (dlen < 6.04) return false
      }
      for (const pc of pairsByNode.get(id) || []) {
        const op = pointOf(pc.other)
        if (op && Math.hypot(op.x - cand.x, op.z - cand.z) < pc.minLen - 0.04) return false
      }
      if (moveVerdict(id, cand) !== 'ok') return false
      return true
    }
    const moveNodes = new Map()
    let current = evaluate()
    const initialHits = current.hits.filter(h => h.deficit > 0.02).length
    for (const h of current.hits) trackedPairs.add(h.pairKey)
    const initialScore = current.score
    let iterations = 0
    let acceptedMoves = 0
    let edgeDeficitMax = 0
    const significantHits = hits => {
      let n = 0
      for (const h of hits) if (h.deficit > 0.02) n++
      return n
    }
    // Nur bei tatsaechlichen Kollisionen in den Endzustand eingreifen:
    // Die bestehenden Kanten-, Paar-, Winkel- und Planaritaetsregeln bleiben
    // als weiche Rueckstellkraefte aktiv, sodass beteiligte Knoten gemeinsam
    // ausweichen koennen, ohne die Entspannungsziele zu verletzen.
    if (initialHits > 0) {
      // Ausgangslaengen festhalten: Nur Verkuerzungen gegenueber dem
      // Baseline-Zustand werden zurueckgestellt, damit unbeteiligte Kanten
      // und Knoten nicht bewegt werden.
      const baselineEdgeLen = new Map()
      for (const e of edges) {
        if (!e.constrained) continue
        const pa = pointOf(e.a)
        const pb = pointOf(e.b)
        if (!pa || !pb) continue
        baselineEdgeLen.set(e.road.id, Math.hypot(pb.x - pa.x, pb.z - pa.z))
      }
      const baselinePairLen = new Map()
      for (let i = 0; i < pairConstraints.length; i++) {
        const pc = pairConstraints[i]
        const pa = pointOf(pc.a)
        const pb = pointOf(pc.b)
        if (!pa || !pb) continue
        baselinePairLen.set(i, Math.hypot(pb.x - pa.x, pb.z - pa.z))
      }
      const addCorr = (corr, id, dx, dz) => {
        if (!pos.has(id)) return
        const c = corr.get(id) || { x: 0, z: 0 }
        c.x += dx
        c.z += dz
        corr.set(id, c)
      }
      const measureRestore = () => {
        let edgeMax = 0
        let pairMax = 0
        let edgeScore = 0
        let pairScore = 0
        for (const e of edges) {
          if (!e.constrained) continue
          const pa = pointOf(e.a)
          const pb = pointOf(e.b)
          if (!pa || !pb) continue
          const baseLen = baselineEdgeLen.get(e.road.id)
          if (baseLen === undefined) continue
          const targetLen = Math.min(baseLen, e.needExact + 0.08)
          const d = Math.hypot(pb.x - pa.x, pb.z - pa.z)
          const deficit = targetLen - d
          if (deficit > 0) { edgeScore += deficit * deficit; if (deficit > edgeMax) edgeMax = deficit }
        }
        for (let i = 0; i < pairConstraints.length; i++) {
          const pc = pairConstraints[i]
          const pa = pointOf(pc.a)
          const pb = pointOf(pc.b)
          if (!pa || !pb) continue
          const baseLen = baselinePairLen.get(i)
          if (baseLen === undefined) continue
          const targetLen = Math.min(baseLen, pc.minLen + 0.05)
          const d = Math.hypot(pb.x - pa.x, pb.z - pa.z)
          const deficit = targetLen - d
          if (deficit > 0) { pairScore += deficit * deficit; if (deficit > pairMax) pairMax = deficit }
        }
        return { edgeMax, pairMax, edgeScore, pairScore }
      }
      for (let iter = 0; iter < MAX_ITER; iter++) {
        const restoreState = measureRestore()
        if (significantHits(current.hits) === 0 && restoreState.edgeMax <= 0.01 && restoreState.pairMax <= 0.01) break
        iterations++
        const corr = new Map()
        for (const h of current.hits) {
          const deficit = h.deficit
          if (!(deficit > 0.02)) continue
          if (h.type === 'road') {
            const pJ = pointOf(h.targetId)
            const u = unit(pJ.x - h.closest.x, pJ.z - h.closest.z)
            if (!u) continue
            addCorr(corr, h.targetId, u.x * deficit * 0.4, u.z * deficit * 0.4)
            const road = groundRoads.find(r => r.id === h.roadId)
            if (!road) continue
            // Nur der naeher am Konfliktpunkt liegende Strassenendpunkt wird
            // gegenlaeufig bewegt; der ferne Endpunkt wird nicht aufgezogen.
            const nearEndId = h.t <= 0.5 ? road.startNodeId : road.endNodeId
            if (junctionSet.has(nearEndId)) {
              addCorr(corr, nearEndId, -u.x * deficit * 0.35, -u.z * deficit * 0.35)
            }
          } else {
            const pJ = pointOf(h.targetId)
            let u = null
            if (h.type === 'lanePolyline') {
              if (h.closest) u = unit(pJ.x - h.closest.x, pJ.z - h.closest.z)
              if (!u) {
                const pS = pointOf(h.sourceId)
                if (pS) u = unit(pJ.x - pS.x, pJ.z - pS.z)
              }
            } else {
              u = unit(pJ.x - h.ex, pJ.z - h.ez)
            }
            if (!u) continue
            addCorr(corr, h.targetId, u.x * deficit * 0.4, u.z * deficit * 0.4)
            addCorr(corr, h.sourceId, -u.x * deficit * 0.4, -u.z * deficit * 0.4)
          }
        }
        // Kantenrueckstellung: nur Verkuerzungen gegenueber der Baseline
        // ausgleichen; Ziel ist die Baseline-Laenge bzw. needExact + 0.08.
        for (const e of edges) {
          if (!e.constrained) continue
          const pa = pointOf(e.a)
          const pb = pointOf(e.b)
          if (!pa || !pb) continue
          const d = Math.hypot(pb.x - pa.x, pb.z - pa.z)
          const baseLen = baselineEdgeLen.get(e.road.id)
          if (baseLen === undefined) continue
          const targetLen = Math.min(baseLen, e.needExact + 0.08)
          const deficit = targetLen - d
          if (deficit <= 0.001 || d < 1e-6) continue
          const ux = (pb.x - pa.x) / d
          const uz = (pb.z - pa.z) / d
          const push = deficit * 0.4
          addCorr(corr, e.a, -ux * push, -uz * push)
          addCorr(corr, e.b, ux * push, uz * push)
        }
        // Paarabstand-Rueckstellung (nur gegenueber der Baseline verkuerzte)
        for (let i = 0; i < pairConstraints.length; i++) {
          const pc = pairConstraints[i]
          const pa = pointOf(pc.a)
          const pb = pointOf(pc.b)
          if (!pa || !pb) continue
          const d = Math.hypot(pb.x - pa.x, pb.z - pa.z)
          const baseLen = baselinePairLen.get(i)
          if (baseLen === undefined) continue
          const targetLen = Math.min(baseLen, pc.minLen + 0.05)
          const deficit = targetLen - d
          if (deficit <= 0.001 || d < 1e-6) continue
          const ux = (pb.x - pa.x) / d
          const uz = (pb.z - pa.z) / d
          const push = deficit * 0.4
          addCorr(corr, pc.a, -ux * push, -uz * push)
          addCorr(corr, pc.b, ux * push, uz * push)
        }
        let applied = 0
        const ids = [...corr.keys()].sort()
        for (const id of ids) {
          const delta = corr.get(id)
          let dm = Math.hypot(delta.x, delta.z)
          if (dm < 1e-6) continue
          const stepMax = 1.4
          let mx = delta.x
          let mz = delta.z
          if (dm > stepMax) { mx = mx / dm * stepMax; mz = mz / dm * stepMax }
          const cur = pos.get(id)
          const org = origin.get(id)
          if (!cur || !org) continue
          let cand = { x: cur.x + mx, z: cur.z + mz }
          const od = Math.hypot(cand.x - org.x, cand.z - org.z)
          const maxMove = isExtraNode(id) ? 16 : 24
          if (od > maxMove) {
            cand = { x: org.x + (cand.x - org.x) / od * maxMove, z: org.z + (cand.z - org.z) / od * maxMove }
          }
          let ok = feasible(id, cand)
          if (!ok) {
            const half = { x: cur.x + mx * 0.35, z: cur.z + mz * 0.35 }
            if (feasible(id, half)) { cand = half; ok = true }
          }
          if (!ok) {
            // Lokale Ausweichsuche: Wenn die direkte Rueckstellung durch
            // Winkel-, Paar- oder Laengenschutz blockiert ist, pruefe
            // benachbarte Richtungen und waehle die beste zulaessige
            // Verbesserung von Konflikt- und Rueckstellmass.
            const baseAngle = Math.atan2(mz, mx)
            const step = Math.min(Math.max(dm, 0.25), 0.9)
            const curObj = current.score + restoreState.edgeScore + restoreState.pairScore
            let bestAlt = null
            let bestObj = curObj - 1e-9
            for (const da of [0.5, -0.5, 1.0, -1.0, 1.6, -1.6, 2.4, -2.4, Math.PI]) {
              for (const scale of [0.45, 1]) {
                const variant = { x: cur.x + Math.cos(baseAngle + da) * step * scale, z: cur.z + Math.sin(baseAngle + da) * step * scale }
                if (!feasible(id, variant)) continue
                const prev = pos.get(id)
                pos.set(id, variant)
                const ev = evaluate()
                const rsAfter = measureRestore()
                pos.set(id, prev)
                const obj = ev.score + rsAfter.edgeScore + rsAfter.pairScore
                if (obj < bestObj) { bestObj = obj; bestAlt = variant }
              }
            }
            if (bestAlt) { cand = bestAlt; ok = true } else continue
          }
          applyMove(id, cand)
          applied++
          acceptedMoves++
          const rec = moveNodes.get(id) || { nodeId: id, applications: 0 }
          rec.applications++
          moveNodes.set(id, rec)
        }
        if (!applied) break
        current = evaluate()
      }
      for (const e of edges) {
        if (!e.constrained) continue
        const pa = pointOf(e.a)
        const pb = pointOf(e.b)
        if (!pa || !pb) continue
        const d = Math.hypot(pb.x - pa.x, pb.z - pa.z)
        const baseLen = baselineEdgeLen.get(e.road.id)
        if (baseLen === undefined || Math.abs(baseLen - d) < 1e-9) continue
        edgeDeficitMax = Math.max(edgeDeficitMax, e.needExact - d)
      }
    }
    const moves = [...moveNodes.values()].map(rec => {
      const rs = repairStart.get(rec.nodeId) || origin.get(rec.nodeId)
      const p = pointOf(rec.nodeId)
      return {
        nodeId: rec.nodeId,
        from: { x: r4(rs.x), z: r4(rs.z) },
        to: { x: r4(p.x), z: r4(p.z) },
        move: r4(Math.hypot(p.x - rs.x, p.z - rs.z)),
        applications: rec.applications,
      }
    }).sort((a, b) => a.nodeId.localeCompare(b.nodeId))
    junctionIntrusionRepair = {
      margin: REPAIR_MARGIN,
      nearPairGap: NEAR_PAIR_GAP,
      iterations,
      acceptedMoves,
      initialHits,
      remainingHits: significantHits(current.hits),
      initialScore: r4(initialScore),
      remainingScore: r4(current.score),
      edgeDeficitMax: r4(Math.max(0, edgeDeficitMax)),
      movedNodes: moves.length,
      moves,
    }
  }
  let beforeArm = 0
  let afterArm = 0
  for (const id of repairNodes) {
    const o = origAngleStats.get(id)
    beforeArm += armWarningScore(o, o)
    afterArm += armWarningScore(armStatsAt(id, pos.get(id)), o)
  }
  repairStats.improvedNodes = repairNodes.filter(id => {
    const o = origAngleStats.get(id)
    return armWarningScore(armStatsAt(id, pos.get(id)), o) < armWarningScore(o, o) - 0.05
  }).length
  repairStats.armScoreBefore = Math.round(beforeArm * 10) / 10
  repairStats.armScorePreRepair = Math.round(preRepairArm * 10) / 10
  repairStats.armScoreAfter = Math.round(afterArm * 10) / 10
  // Restdefizite nach dem Lauf festhalten (nur Diagnose/Tests).
  let residual = 0
  let residualMax = 0
  const residualTop = []
  const pushResidual = item => {
    let i = residualTop.length
    while (i > 0 && residualTop[i - 1].deficit < item.deficit) i--
    residualTop.splice(i, 0, item)
    if (residualTop.length > 5) residualTop.length = 5
  }
  let totalMove = 0
  let movedNodes = 0
  for (const e of edges) {
    if (e.minLen <= 0) continue
    const pa = pointOf(e.a)
    const pb = pointOf(e.b)
    if (!pa || !pb) continue
    const d = Math.hypot(pb.x - pa.x, pb.z - pa.z)
    if (e.constrained && d < e.minLen - 1e-3) {
      residual++
      residualMax = Math.max(residualMax, e.minLen - d)
      const oa = origin.get(e.a), ob = origin.get(e.b)
      pushResidual({
        roadId: e.road.id, deficit: Math.round((e.minLen - d) * 100) / 100, minLen: e.minLen,
        a: e.a, b: e.b, length: Math.round(d * 100) / 100,
        moveA: oa ? Math.round(Math.hypot(pa.x - oa.x, pa.z - oa.z) * 100) / 100 : null,
        moveB: ob ? Math.round(Math.hypot(pb.x - ob.x, pb.z - ob.z) * 100) / 100 : null,
      })
    }
  }
  let atCap = 0
  const moveTop = []
  for (const [id, p] of pos) {
    const id2 = id
    const org = origin.get(id2)
    const d = Math.hypot(p.x - org.x, p.z - org.z)
    if (d >= (isExtraNode(id2) ? 15.9 : 23.9)) atCap++
    if (d > 1) {
      moveTop.push({ id: id2, move: Math.round(d * 100) / 100 })
      moveTop.sort((a, b) => b.move - a.move)
      if (moveTop.length > 5) moveTop.length = 5
    }
  }
  const movedIds = new Set()
  for (const [id, p] of pos) {
    const org = origin.get(id)
    const d = Math.hypot(p.x - org.x, p.z - org.z)
    if (d < 1e-6) continue
    movedNodes++
    totalMove += d
    movedIds.add(id)
    const node = nodeById.get(id)
    node.x = p.x
    node.z = p.z
  }
  const part = ctx.part
  if (part && Array.isArray(part.vertices)) {
    for (const id of movedIds) {
      if (!String(id).startsWith('n-v-')) continue
      const vid = Number(String(id).slice(4))
      const v = part.vertices[vid]
      const node = nodeById.get(id)
      if (v && node) { v.x = node.x; v.z = node.z }
    }
  }
  for (const en of ctx.extraNodes || []) {
    const node = nodeById.get(en.id)
    if (node) { en.x = node.x; en.z = node.z }
  }
  const movedRoads = []
  for (const road of roads) {
    const startMoved = movedIds.has(road.startNodeId)
    const endMoved = movedIds.has(road.endNodeId)
    if (!startMoved && !endMoved) continue
    const a = nodeById.get(road.startNodeId)
    const b = nodeById.get(road.endNodeId)
    if (a) road.start = { x: a.x, z: a.z }
    if (b) road.end = { x: b.x, z: b.z }
    const dx = road.end.x - road.start.x
    const dz = road.end.z - road.start.z
    road.length = Math.hypot(dx, dz)
    const dir = normalize2(dx, dz)
    if (dir) road.direction = dir
    movedRoads.push(road)
  }
  for (const ext of ctx.extensions || []) {
    const a = nodeById.get('n-v-' + ext.attachVertexId)
    const t = nodeById.get(ext.terminalNodeId)
    if (!a || !t) continue
    ext.attachPoint = { x: a.x, z: a.z }
    ext.terminal = { x: t.x, z: t.z }
    const dir = normalize2(t.x - a.x, t.z - a.z)
    if (dir) ext.dir = dir
    ext.length = Math.hypot(t.x - a.x, t.z - a.z)
  }
  for (const stub of ctx.accessStubs || []) {
    const a = nodeById.get('n-v-' + stub.attachVertexId)
    const t = nodeById.get(stub.terminalNodeId)
    if (!a || !t) continue
    stub.attachPoint = { x: a.x, z: a.z }
    stub.terminal = { x: t.x, z: t.z }
    stub.length = Math.hypot(t.x - a.x, t.z - a.z)
  }
  for (const corridor of ctx.layout?.corridors || []) {
    if (Number.isFinite(corridor.fromVertexId)) {
      const n = nodeById.get('n-v-' + corridor.fromVertexId)
      if (n) corridor.from = { x: n.x, z: n.z }
    }
    if (Number.isFinite(corridor.toVertexId)) {
      const n = nodeById.get('n-v-' + corridor.toVertexId)
      if (n) corridor.to = { x: n.x, z: n.z }
    }
    if (corridor.from && corridor.to) corridor.length = dist(corridor.from, corridor.to)
  }
  for (const pb of ctx.plannedBlocks || []) {
    const f = part?.faces?.get(pb.faceId)
    if (f) pb.area = polygonAreaLocal(part, f)
  }
  // Spuren der verschobenen Strassen mit identischen IDs neu aufbauen.
  for (const road of movedRoads) net.laneManager.buildRoadLanes(road)
  for (const road of movedRoads) net.laneManager.syncLaneChanges(road.id)
  ctx.geometryRepair = {
    areaPolishMoves: polishMoves,
    positionMoves,
    varianceMoves,
    iterations,
    residualConstrainedEdges: residual,
    residualMaxDeficit: Math.round(residualMax * 100) / 100,
    movedNodes,
    meanMove: movedNodes ? Math.round((totalMove / movedNodes) * 100) / 100 : 0,
    maxDeficitAtEnd: Math.round(lastMaxDeficit * 100) / 100,
    blocked: { ...blocked },
    angleRepair: repairStats,
    atMoveCap: atCap,
    mostMoved: moveTop,
    residualExamples: residualTop,
    junctionIntrusionRepair,
  }
}

// Phase 2C-2: ermittelt je Zufahrt einen zusaetzlichen Trim-Rueckbau, wenn
// die Spurlagen an spitzen/breiten Ecken sonst nur mit sehr kleinem Radius
// verbunden werden koennen. Der Rueckbau wird auf das verfuegbare Laengen-
// budget der Strasse begrenzt (mindestens 6 m Restspur bleiben erhalten).
function computeApproachSetbacks(ctx, plan) {
  const net = ctx.network
  const templateByNode = new Map()
  const baseTrimByNode = new Map()
  const planNodeIds = new Set(plan.map(e => e.nodeId))
  for (const entry of plan) {
    const template = getTemplate(entry.requested)
    if (!template) continue
    const stopOffset = Number.isFinite(entry.stopOffset) ? entry.stopOffset : template.stopOffset
    templateByNode.set(entry.nodeId, template)
    baseTrimByNode.set(entry.nodeId, template.radius + stopOffset)
  }
  const R_MIN = 1.25
  const MAX_EXTRA = 8.0
  // WP2-2G-7H (G1 Variante A): Strict verlangt zusaetzlich die l0/l1-Untergrenze
  // von turnCurveQuality: 0,1 m + 1 mm Rundungsmarge = 0,101 m. Legacy bleibt
  // unveraendert.
  const MIN_L0L1_TANGENT = 0.101
  // WP2-2G-7F (Option 1b): Die Korrekturen F1-F3 wirken ausschliesslich im
  // Strict-Modus. Legacy behaelt Formel, Schwellen, Totband und Rundung
  // unveraendert (G0-P2-Paritaet).
  const strictGuardrail = net.widthMode === 'strict'
  const EXTRA_THRESHOLD = strictGuardrail ? 0 : 0.02
  const TURN_GATE = strictGuardrail ? 0.04 : 0.08
  const CROSS_GATE = strictGuardrail ? 1e-4 : 0.1
  const ceilMm = strictGuardrail
    ? (value => Math.max(0.001, Math.ceil(value * 1000 - 1e-6) / 1000))
    : null
  const rawExtraByNode = new Map()
  for (const entry of plan) {
    const template = templateByNode.get(entry.nodeId)
    if (!template) continue
    const node = net.getNode(entry.nodeId)
    if (!node) continue
    const trim = baseTrimByNode.get(entry.nodeId)
    const arms = []
    for (const road of net.getConnectedRoads(entry.nodeId)) {
      if (road.layer !== node.layer) continue
      const atStart = road.startNodeId === entry.nodeId
      const endKey = atStart ? 'start' : 'end'
      const other = atStart ? road.end : road.start
      const armDir = normalize2(other.x - node.x, other.z - node.z)
      if (!armDir) continue
      const dir = normalize2(road.direction.x, road.direction.z) || armDir
      const right = { x: -dir.z, z: dir.x }
      const cross = net.getRoadCrossSection(road.id)
      if (!cross) throw new Error('Generator-Planung: WidthModel liefert keinen Querschnitt fuer "' + road.id + '"')
      const offsetByLaneId = new Map(cross.lanes.map(entry => [entry.laneId, entry.centerOffsetM]))
      const incoming = []
      const outgoing = []
      for (const lane of net.laneManager.getLanesForRoad(road.id)) {
        if (lane.layer !== node.layer) continue
        const offset = offsetByLaneId.get(lane.id)
        if (!Number.isFinite(offset)) throw new Error('Generator-Planung: WidthModel liefert keinen Offset fuer "' + lane.id + '"')
        const baseStart = { x: road.start.x + right.x * offset, z: road.start.z + right.z * offset }
        const baseEnd = { x: road.end.x + right.x * offset, z: road.end.z + right.z * offset }
        const atStartLane = lane.travel === 'forward' ? atStart : !atStart
        if (atStartLane) {
          // outgoing lane starts at this node end
          const start = endKey === 'start'
            ? { x: baseStart.x + dir.x * trim, z: baseStart.z + dir.z * trim }
            : { x: baseEnd.x - dir.x * trim, z: baseEnd.z - dir.z * trim }
          const d = lane.travel === 'forward' ? dir : { x: -dir.x, z: -dir.z }
          outgoing.push({ lane, index: lane.index, start, dir: d })
        } else {
          // WP2-2G-7F F1: Incoming-Spuren enden am Knotenende (wie
          // LaneManager._trimAtNode). Nur Strict nutzt den korrigierten
          // Endpunkt; Legacy behaelt die bisherige Formel fuer die Paritaet.
          const end = strictGuardrail
            ? (endKey === 'start'
                ? { x: baseStart.x + dir.x * trim, z: baseStart.z + dir.z * trim }
                : { x: baseEnd.x - dir.x * trim, z: baseEnd.z - dir.z * trim })
            : (endKey === 'start'
                ? { x: baseEnd.x - dir.x * trim, z: baseEnd.z - dir.z * trim }
                : { x: baseStart.x + dir.x * trim, z: baseStart.z + dir.z * trim })
          const d = lane.travel === 'forward' ? dir : { x: -dir.x, z: -dir.z }
          incoming.push({ lane, index: lane.index, end, dir: d })
        }
      }
      incoming.sort((a, b) => a.index - b.index)
      outgoing.sort((a, b) => a.index - b.index)
      arms.push({ roadId: road.id, road, armDir, angle: Math.atan2(armDir.z, armDir.x), incoming, outgoing })
    }
    arms.sort((a, b) => a.angle - b.angle)
    const extra = {}
    const addExtra = (roadId, val) => {
      if (!Number.isFinite(val) || val <= EXTRA_THRESHOLD) return
      // F2: Strict rundet positive Bedarfe vor der Budgetbegrenzung auf
      // Millimeter auf; Legacy rundet weiterhin erst in der Bereinigung.
      const normalized = ceilMm ? ceilMm(val) : val
      extra[roadId] = Math.min(MAX_EXTRA, Math.max(extra[roadId] || 0, normalized))
    }
    for (const src of arms) {
      if (!src.incoming.length) continue
      const travelDir = { x: -src.armDir.x, z: -src.armDir.z }
      const options = new Map()
      for (const dst of arms) {
        if (dst === src || !dst.outgoing.length) continue
        if (dot2(dst.armDir, src.armDir) > 0.7) continue
        const turn = classifyTurn(travelDir, dst.armDir)
        const list = options.get(turn)
        if (list) list.push(dst)
        else options.set(turn, [dst])
      }
      const available = [...options.keys()]
      if (!available.length) continue
      for (let pos = 0; pos < src.incoming.length; pos++) {
        const inLane = src.incoming[pos]
        let maneuvers = []
        try {
          maneuvers = chooseManeuvers(pos, src.incoming.length, available, template.policy)
        } catch { maneuvers = available }
        for (const maneuver of maneuvers) {
          for (const dst of options.get(maneuver) || []) {
            for (const outLane of dst.outgoing) {
              const ex = outLane.start.x - inLane.end.x
              const ez = outLane.start.z - inLane.end.z
              const d0 = inLane.dir
              const d1 = outLane.dir
              const dot = Math.max(-1, Math.min(1, d0.x * d1.x + d0.z * d1.z))
              const turnAngle = Math.acos(dot)
              const cross = d0.x * d1.z - d0.z * d1.x
              if (turnAngle < TURN_GATE || Math.abs(cross) < CROSS_GATE) continue
              const l0 = (ex * d1.z - ez * d1.x) / cross
              const l1 = -(ex * d0.z - ez * d0.x) / cross
              // F3: Strict erfasst auch flache Paare ab 0,04 rad / 1e-4, die
              // turnCurveQuality bewertet; deren Schwellen (1,25 m / 2,05 m,
              // l0/l1 > 0,1) bleiben unveraendert.
              // WP2-2G-7H (Variante A): Strict verlangt zusaetzlich
              // reqTangent = max(1,25 * tan(min(turn, pi - 0,02) / 2), 0,101 m).
              // Die 0,101 m sind die l0/l1-Untergrenze (0,1 m + 1 mm Marge).
              const baseReqTangent = R_MIN * Math.tan(Math.min(turnAngle, Math.PI - 0.02) / 2)
              const reqTangent = strictGuardrail
                ? Math.max(baseReqTangent, MIN_L0L1_TANGENT)
                : baseReqTangent
              const needIn = Math.max(0, reqTangent - l0)
              const needOut = Math.max(0, reqTangent - l1)
              if (needIn > EXTRA_THRESHOLD) addExtra(src.roadId, needIn)
              if (needOut > EXTRA_THRESHOLD) addExtra(dst.roadId, needOut)
            }
          }
        }
      }
    }
    rawExtraByNode.set(entry.nodeId, extra)
  }
  // Auf das Laengenbudget jeder Strasse begrenzen (6 m Restspur bleiben).
  const pairsByRoad = new Map()
  for (const entry of plan) {
    const extra = rawExtraByNode.get(entry.nodeId) || {}
    for (const road of net.getConnectedRoads(entry.nodeId)) {
      if (!(road.id in extra)) continue
      let rec = pairsByRoad.get(road.id)
      if (!rec) { rec = { road, ends: [] }; pairsByRoad.set(road.id, rec) }
      rec.ends.push({ nodeId: entry.nodeId, extra: extra[road.id] })
    }
  }
  for (const { road } of pairsByRoad.values()) {
    const trimA = planNodeIds.has(road.startNodeId) ? (baseTrimByNode.get(road.startNodeId) || 0) : 0
    const trimB = planNodeIds.has(road.endNodeId) ? (baseTrimByNode.get(road.endNodeId) || 0) : 0
    // Pro Strassenende gilt derselbe symmetrische Deckel wie in LaneManager:
    // maximal (L-6)/2 Trim, damit Spurenden unabhaengig von der Bau-Reihenfolge
    // stabil bleiben.
    const maxTrim = Math.max(0, (road.length - 6) / 2)
    const capA = Math.max(0, maxTrim - trimA)
    const capB = Math.max(0, maxTrim - trimB)
    for (const [nodeId, cap] of [[road.startNodeId, capA], [road.endNodeId, capB]]) {
      const map = rawExtraByNode.get(nodeId)
      if (map && map[road.id] > cap) map[road.id] = cap
    }
  }
  // WP2-2G: Zusatz-Trim nicht so weit zurueckbauen, dass ein externer
  // Spur-Endpunkt in den Radius einer nicht direkt verbundenen Nachbar-
  // kreuzung eintaucht (Kandidatenpaare mit freiem Abstand < 8 m). Der
  // Trim wird nur so weit reduziert, wie es die Kollisionsfreiheit verlangt.
  {
    const MARGIN = 0.25
    const NEAR_GAP = 8.0
    const planNodes = []
    for (const entry of plan) {
      const tpl = templateByNode.get(entry.nodeId)
      const n = net.getNode(entry.nodeId)
      if (!tpl || !n) continue
      planNodes.push({ nodeId: entry.nodeId, x: n.x, z: n.z, r: tpl.radius, layer: n.layer ?? 0 })
    }
    const connectedPairs = new Set()
    for (const road of net.getAllRoads()) {
      if (road.layer !== 0 || !road.startNodeId || !road.endNodeId) continue
      const k = road.startNodeId < road.endNodeId ? road.startNodeId + '|' + road.endNodeId : road.endNodeId + '|' + road.startNodeId
      connectedPairs.add(k)
    }
    for (const road of net.getAllRoads()) {
      if (road.layer !== 0) continue
      const rs = road.start
      const re = road.end
      if (!rs || !re) continue
      const ddx = re.x - rs.x
      const ddz = re.z - rs.z
      const rlen = Math.hypot(ddx, ddz)
      if (rlen < 1e-6) continue
      const dirx = ddx / rlen
      const dirz = ddz / rlen
      const rightX = -dirz
      const rightZ = dirx
      const cross = net.getRoadCrossSection(road.id)
      if (!cross) throw new Error('Generator-Planung: WidthModel liefert keinen Querschnitt fuer "' + road.id + '"')
      const offsets = cross.lanes.map(entry => entry.centerOffsetM)
      const maxTrim = Math.max(0, (rlen - 6) / 2)
      for (const endKey of ['start', 'end']) {
        const nodeId = endKey === 'start' ? road.startNodeId : road.endNodeId
        if (!planNodeIds.has(nodeId)) continue
        const extraMap = rawExtraByNode.get(nodeId)
        const curExtra = extraMap ? extraMap[road.id] : 0
        if (!(curExtra > EXTRA_THRESHOLD)) continue
        const baseTrim = baseTrimByNode.get(nodeId) || 0
        const n = net.getNode(nodeId)
        if (!n) continue
        const layer = n.layer ?? 0
        const A = planNodes.find(p => p.nodeId === nodeId)
        if (!A) continue
        // Richtung vom Knoten in die Strasse hinein
        const ux = endKey === 'start' ? dirx : -dirx
        const uz = endKey === 'start' ? dirz : -dirz
        let tMaxAllowed = baseTrim + curExtra
        const candidates = []
        for (const B of planNodes) {
          if (B.nodeId === nodeId || B.layer !== layer) continue
          const pk = nodeId < B.nodeId ? nodeId + '|' + B.nodeId : B.nodeId + '|' + nodeId
          if (connectedPairs.has(pk)) continue
          const dab = Math.hypot(B.x - A.x, B.z - A.z)
          if (!(dab - A.r - B.r < NEAR_GAP)) continue
          candidates.push(B)
        }
        if (!candidates.length) continue
        for (const B of candidates) {
          const R = B.r + MARGIN
          for (const off of offsets) {
            const bx = n.x + rightX * off
            const bz = n.z + rightZ * off
            const wx = bx - B.x
            const wz = bz - B.z
            const wu = wx * ux + wz * uz
            const D = wu * wu - (wx * wx + wz * wz - R * R)
            if (D <= 0) continue
            const sqrtD = Math.sqrt(D)
            const tEnter = -wu - sqrtD
            if (tEnter > baseTrim) {
              const allowed = tEnter - 0.001
              if (allowed < tMaxAllowed) tMaxAllowed = allowed
            } else if (baseTrim < -wu + sqrtD) {
              tMaxAllowed = Math.min(tMaxAllowed, baseTrim)
            }
          }
        }
        const allowedExtra = Math.max(0, Math.min(tMaxAllowed, maxTrim) - baseTrim)
        if (allowedExtra < curExtra) extraMap[road.id] = allowedExtra
      }
    }
  }
  for (const entry of plan) {
    const extra = rawExtraByNode.get(entry.nodeId)
    if (!extra) continue
    const cleaned = {}
    for (const [roadId, val] of Object.entries(extra)) {
      if (val > EXTRA_THRESHOLD) {
        // Strict: addExtra hat bereits auf Millimeter aufgerundet; spaetere
        // Budget-/Kollisionsdeckel bleiben als exakte Obergrenze erhalten.
        cleaned[roadId] = strictGuardrail ? val : Math.round(val * 1000) / 1000
      }
    }
    if (Object.keys(cleaned).length) entry.trimExtraByRoad = cleaned
  }
  return rawExtraByNode
}

// WP2-2F: Geometrie-Hilfsmittel fuer die deterministische Armverlagerung.
function relocationArmStats(center, armPoints) {
  const arms = []
  for (const item of armPoints) {
    const dx = item.point.x - center.x
    const dz = item.point.z - center.z
    const len = Math.hypot(dx, dz)
    if (len < 1e-6) continue
    const dir = { x: dx / len, z: dz / len }
    arms.push({ id: item.id, dir, angle: Math.atan2(dz, dx) })
  }
  if (arms.length < 3) return null
  arms.sort((a, b) => (a.angle - b.angle) || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0))
  const gaps = []
  for (let i = 0; i < arms.length; i++) {
    const next = arms[(i + 1) % arms.length]
    let gap = next.angle - arms[i].angle
    if (gap <= 0) gap += TAU
    gaps.push(gap * 180 / Math.PI)
  }
  let minPairAngleDeg = 180
  let uturnPairs = 0
  for (let i = 0; i < arms.length; i++) {
    for (let j = i + 1; j < arms.length; j++) {
      const dot = Math.max(-1, Math.min(1, dot2(arms[i].dir, arms[j].dir)))
      const angleDeg = Math.acos(dot) * 180 / Math.PI
      if (angleDeg < minPairAngleDeg) minPairAngleDeg = angleDeg
      if (dot > 0.7) uturnPairs++
    }
  }
  return {
    arms,
    minGapDeg: Math.min(...gaps),
    maxGapDeg: Math.max(...gaps),
    minPairAngleDeg,
    uturnPairs,
  }
}

function planMultiWayArmRelocation(ctx, plan) {
  const net = ctx.network
  const planByNode = new Map(plan.map(entry => [entry.nodeId, entry]))
  const nodes = net.getAllNodes()
    .filter(node => node.layer === 0 && node.kind === 'junction')
    .sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0))
  for (const sourceNode of nodes) {
    const roads = net.getConnectedRoads(sourceNode.id)
    if (roads.length !== 5) continue
    if (!planByNode.has(sourceNode.id)) continue
    if (roads.some(road => road.layer !== 0 || road.oneWay || road.laneCount % 2 !== 0 || road.garageId)) continue
    const classification = classifyNodeTopology(net, sourceNode.id)
    if (classification.topologyClass !== 'multiWay' || classification.eligible) continue
    if (!classification.arms.some(arm => arm.hierarchy === 'local')) continue
    const armCandidates = []
    for (const road of roads) {
      const sourceEndKey = road.startNodeId === sourceNode.id ? 'start' : 'end'
      const otherNodeId = sourceEndKey === 'start' ? road.endNodeId : road.startNodeId
      const otherNode = otherNodeId ? net.getNode(otherNodeId) : null
      if (!otherNode || otherNode.layer !== 0) continue
      if (road.hierarchy !== 'local') continue
      const otherRoads = net.getConnectedRoads(otherNodeId)
      if (otherRoads.length !== 4) continue
      const otherArms = otherRoads.filter(r => r.id !== road.id)
      if (otherArms.some(r => r.layer !== 0 || r.oneWay || r.laneCount % 2 !== 0 || r.garageId)) continue
      const remaining = roads.filter(r => r.id !== road.id)
      const sourceAfter = relocationArmStats(sourceNode, remaining.map(r => {
        const other = r.startNodeId === sourceNode.id ? r.end : r.start
        return { id: r.id, point: { x: other.x, z: other.z } }
      }))
      if (!sourceAfter || sourceAfter.minPairAngleDeg < 30 - 1e-6 || sourceAfter.uturnPairs !== 0) continue
      armCandidates.push({ road, sourceEndKey, otherNodeId, otherNode, otherArms, sourceAfter })
    }
    armCandidates.sort((a, b) => (a.road.id < b.road.id ? -1 : a.road.id > b.road.id ? 1 : 0))
    for (const arm of armCandidates) {
      const targetCandidates = []
      for (const target of nodes) {
        if (target.id === sourceNode.id || target.id === arm.otherNodeId) continue
        const targetRoads = net.getConnectedRoads(target.id)
        if (targetRoads.length !== 3) continue
        if (targetRoads.some(r => r.layer !== 0 || r.oneWay || r.laneCount % 2 !== 0 || r.garageId)) continue
        const targetPlan = planByNode.get(target.id)
        if (!targetPlan || targetPlan.requested !== INTERSECTION_TYPES.T_JUNCTION ||
            targetPlan.fallback !== INTERSECTION_TYPES.T_JUNCTION) continue
        if (targetRoads.some(r => r.startNodeId === arm.otherNodeId || r.endNodeId === arm.otherNodeId)) continue
        const targetStats = relocationArmStats(target, [
          ...targetRoads.map(r => {
            const other = r.startNodeId === target.id ? r.end : r.start
            return { id: r.id, point: { x: other.x, z: other.z } }
          }),
          { id: arm.road.id, point: { x: arm.otherNode.x, z: arm.otherNode.z } },
        ])
        if (!targetStats || targetStats.minPairAngleDeg < 30 - 1e-6) continue
        const otherStats = relocationArmStats(arm.otherNode, [
          ...arm.otherArms.map(r => {
            const other = r.startNodeId === arm.otherNodeId ? r.end : r.start
            return { id: r.id, point: { x: other.x, z: other.z } }
          }),
          { id: arm.road.id, point: { x: target.x, z: target.z } },
        ])
        if (!otherStats || otherStats.minPairAngleDeg < 30 - 1e-6 || otherStats.uturnPairs !== 0) continue
        let conflict = false
        for (const otherRoad of net.getAllRoads()) {
          if (otherRoad.layer !== 0 || otherRoad.id === arm.road.id) continue
          if (otherRoad.startNodeId === arm.otherNodeId || otherRoad.endNodeId === arm.otherNodeId ||
              otherRoad.startNodeId === target.id || otherRoad.endNodeId === target.id) continue
          if (segmentsCrossStrict(arm.otherNode, target, otherRoad.start, otherRoad.end)) {
            conflict = true
            break
          }
          const clearance = segmentDistance(arm.otherNode, target, otherRoad.start, otherRoad.end) -
            (otherRoad.width + arm.road.width) / 2
          if (clearance < 1.0) { conflict = true; break }
        }
        if (conflict) continue
        const length = Math.hypot(target.x - arm.otherNode.x, target.z - arm.otherNode.z)
        targetCandidates.push({ target, length })
      }
      if (!targetCandidates.length) continue
      targetCandidates.sort((a, b) => (a.length - b.length) ||
        (a.target.id < b.target.id ? -1 : a.target.id > b.target.id ? 1 : 0))
      const chosen = targetCandidates[0]
      return { sourceNode, arm, target: chosen.target }
    }
  }
  return null
}

function applyMultiWayArmRelocation(ctx, plan) {
  if (ctx.disableTemplatePlanning) return null
  const net = ctx.network
  const selected = planMultiWayArmRelocation(ctx, plan)
  if (!selected) return null
  const { sourceNode, arm, target } = selected
  const road = arm.road
  // Vor der Graph-Aenderung die bisherige Blockaufteilung sichern. Sie dient
  // der Stadtgenerierung als stabile Planungsgrundlage fuer alle unberuehrten
  // Bloecke, Grundstuecke und Gebaeude.
  const oldBlocks = extractBlocks(net).blocks
  const affectedIds = new Set([sourceNode.id, target.id, arm.otherNodeId])
  const oldIntersectionRadii = {}
  for (const entry of plan) {
    if (!affectedIds.has(entry.nodeId)) continue
    const template = getTemplate(entry.requested)
    if (template) oldIntersectionRadii[entry.nodeId] = template.radius
  }
  const oldLength = road.length
  const data = road.toJSON()
  const targetPoint = { x: target.x, z: target.z }
  net.removeRoad(road.id)
  if (arm.sourceEndKey === 'end') {
    data.end = targetPoint
    data.endNodeId = target.id
  } else {
    data.start = targetPoint
    data.startNodeId = target.id
  }
  const relocatedRoad = net.addRoad(data)
  const recordByNode = new Map(((ctx.topologyDiagnostics && ctx.topologyDiagnostics.plan) || [])
    .map(record => [String(record.nodeId), record]))
  for (let i = 0; i < plan.length; i++) {
    const entry = plan[i]
    if (!affectedIds.has(entry.nodeId)) continue
    let next = entry
    if (entry.nodeId === sourceNode.id || entry.nodeId === target.id) {
      next = { ...entry, requested: INTERSECTION_TYPES.FOUR_WAY, fallback: INTERSECTION_TYPES.FOUR_WAY }
      delete next.preFallback
    }
    const classification = classifyNodeTopology(net, next.nodeId)
    const record = recordByNode.get(String(next.nodeId)) || null
    if (record) {
      record.classification = classification
      record.diagnosticError = null
    }
    plan[i] = applyPlannedTopologySelection(next, { classification, arms: classification.arms })
  }
  annotatePlannedTopologyDiagnostics(ctx, plan)
  ctx.relocationStability = {
    roadId: road.id,
    roadName: road.name,
    sourceNodeId: sourceNode.id,
    targetNodeId: target.id,
    armOtherNodeId: arm.otherNodeId,
    sourceEndKey: arm.sourceEndKey,
    oldLength,
    newLength: relocatedRoad.length,
    oldBlocks,
    oldIntersectionRadii,
  }
  return ctx.relocationStability
}

export function createIntersectionsAndRamps(ctx) {
  const { layout, network: net, params } = ctx
  const seed = params.seed
  const mapSize = params.mapSize
  const nodesWithIntersections = []
  if (!ctx.disableTemplatePlanning) {
    const plan = planIntersectionTypes(ctx)
    relaxJunctionSpacing(ctx, plan)
    // WP2-2F: ungeeigneten Arm eines ungueltigen multiWay-Knotens vor dem
    // Kreuzungsbau deterministisch auf einen bestehenden fourWay-Kandidaten
    // verlagern. Die Knotenkoordinaten bleiben unveraendert; die bestehende
    // Strassen-ID und alle Metadaten bleiben erhalten.
    applyMultiWayArmRelocation(ctx, plan)
    // WP2-2B: Schattenlauf nach der Knotenentspannung, vor Setbacks/Bau.
    capturePostRelaxTopologyDiagnostics(ctx, plan)
    computeApproachSetbacks(ctx, plan)
    for (const entry of plan) {
      if (entry.preFallback) ctx.templateFallbacks.push({ nodeId: entry.nodeId, ...entry.preFallback })
      const extraOptions = entry.trimExtraByRoad ? { trimExtraByRoad: entry.trimExtraByRoad } : null
      const ix = addIntersectionSafe(ctx, entry.nodeId, entry.requested, entry.fallback, extraOptions)
      nodesWithIntersections.push(ix)
    }
  }

  // 3) Rampen an den Endknoten der Ausfallstrassen (ausserhalb der Cluster).
  const rampOffsets = [1.28, -1.28, 1.9, -1.9, 2.4, -2.4, 0.8, -0.8]
  const rampLengthFactors = [1, 0.85, 0.7]
  const limit = mapSize / 2 - 16
  const rampLenBase = ctx.rampLenBase || clamp(mapSize * 0.030, 24, 62)
  const upperLenBase = ctx.upperLenBase || clamp(mapSize * 0.050, 44, 108)
  const rampNames = shuffle(RAMP_NAMES, seededRng(deriveSeed(seed, 'ramp-names')))
  const desiredRamps = Math.min(mapSize >= 1200 ? 2 : 1, ctx.extensions.length)
  for (let k = 0; k < desiredRamps; k++) {
    const ext = ctx.extensions[k]
    if (!ext) continue
    const p0 = { ...ext.terminal }
    const outAngle = Math.atan2(ext.dir.z, ext.dir.x)
    const room = roomAlongRay(p0, ext.dir, mapSize / 2, 16)
    const rampLength = clamp(Math.min(rampLenBase, room * 0.44), 14, rampLenBase)
    const p1 = { x: p0.x + ext.dir.x * rampLength, z: p0.z + ext.dir.z * rampLength }
    if (Math.abs(p1.x) > limit || Math.abs(p1.z) > limit) continue
    const rampRect = rectPolygon(
      { x: (p0.x + p1.x) / 2, z: (p0.z + p1.z) / 2 },
      rampLength + 18,
      18,
      -outAngle,
    )
    const upperBase = clamp(Math.min(upperLenBase, Math.max(36, room * 0.62)), 26, upperLenBase)
    const preferred = k % 2 === 0 ? rampOffsets : [...rampOffsets.slice(1), rampOffsets[0]]
    let chosen = null
    for (const factor of rampLengthFactors) {
      for (const offset of preferred) {
        const a = outAngle + offset
        const len = upperBase * factor
        const p2 = { x: p0.x + Math.cos(a) * len, z: p0.z + Math.sin(a) * len }
        if (Math.abs(p2.x) > limit || Math.abs(p2.z) > limit) continue
        // Obere Strasse darf nicht ueber Cluster/Stadtgebiet laufen.
        let inCity = false
        for (let t = 0.08; t <= 1.0001; t += 0.08) {
          const probe = { x: p0.x + (p2.x - p0.x) * t, z: p0.z + (p2.z - p0.z) * t }
          for (let ci = 0; ci < layout.planningShells.length; ci++) {
            const poly = layout.planningShells[ci].polygon
            if (pointInPolygon(probe, poly) || pointToPolygonEdgesDistance(probe, poly).distance < 7) { inCity = true; break }
          }
          if (inCity) break
        }
        if (inCity) continue
        const upperRect = rectPolygon(
          { x: (p0.x + p2.x) / 2, z: (p0.z + p2.z) / 2 },
          len + 18,
          16,
          -a,
        )
        const footprint = convexHull([...rampRect, ...upperRect])
        let conflict = false
        for (const site of ctx.rampSites) {
          if (segmentDistance(p0, p2, site.lowStart, site.upperEnd) < 12) { conflict = true; break }
          if (segmentDistance(p0, p2, site.lowStart, site.lowEnd) < 10) { conflict = true; break }
          if (polygonsOverlap(footprint, site.footprint)) { conflict = true; break }
        }
        if (conflict) continue
        // Auch Abstand zu anderen Ausfall-/Zufahrtsstrassen halten.
        for (const other of ctx.extensions) {
          if (other.index === ext.index) continue
          if (segmentDistance(p0, p2, other.attachPoint, other.terminal) < 10) { conflict = true; break }
        }
        if (conflict) continue
        for (const stub of ctx.accessStubs) {
          if (segmentDistance(p0, p2, stub.attachPoint, stub.terminal) < 10) { conflict = true; break }
        }
        if (conflict) continue
        chosen = { upperAngle: a, p2, upperLength: len, footprint }
        break
      }
      if (chosen) break
    }
    if (!chosen) continue
    const { upperAngle: chosenUpperAngle, p2, upperLength: chosenUpperLength, footprint } = chosen
    const lowEndId = 'n-ramp-' + k + '-low-end'
    const upStartId = 'n-ramp-' + k + '-up'
    const upEndId = 'n-ramp-' + k + '-up-end'
    net.addNode({ id: lowEndId, x: p1.x, z: p1.z, layer: 0, kind: 'end' })
    net.addNode({ id: upStartId, x: p0.x, z: p0.z, layer: 1, kind: 'end' })
    net.addNode({ id: upEndId, x: p2.x, z: p2.z, layer: 1, kind: 'end' })
    const rampName = rampNames[k % rampNames.length] || ('Hochstrasse ' + (k + 1))
    const rampRoad = addStyledRoad(ctx, {
      id: 'r-ramp-' + k,
      name: rampName,
      fromNodeId: ext.terminalNodeId,
      toNodeId: lowEndId,
      styleKey: 'ramp',
      layer: 0,
      purpose: 'ramp',
      edgeKind: 'ramp',
    })
    const upperRoad = addStyledRoad(ctx, {
      id: 'r-upper-' + k,
      name: rampName + ' (Bruecke)',
      fromNodeId: upStartId,
      toNodeId: upEndId,
      styleKey: 'upperDeck',
      layer: 1,
      purpose: 'ramp',
      edgeKind: 'ramp',
    })
    const link = net.addLayerConnection(rampRoad.id + ':r0', upperRoad.id + ':f0', { id: 'layerlink-ramp-' + k })
    ctx.rampSites.push({
      id: 'ramp-' + k,
      index: k,
      angle: outAngle,
      upperAngle: chosenUpperAngle,
      rampRoadId: rampRoad.id,
      upperRoadId: upperRoad.id,
      layerConnectionId: link.id,
      lowStart: p0,
      lowEnd: p1,
      upperEnd: p2,
      length: rampLength,
      upperLength: chosenUpperLength,
      footprint,
      extensionRoadId: ext.roadId,
      extensionNodeId: ext.terminalNodeId,
    })
  }
  layout.rampCount = ctx.rampSites.length
  buildCityParkingGarages(ctx)
  return nodesWithIntersections
}

// Erzeugt ein mehrstoeckiges Parkhaus und eine separate Tiefgarage ueber den
// wiederverwendbaren Generator und bindet beide an freie Zufahrtsterminals an.
export function buildCityParkingGarages(ctx) {
  const { network: net, params } = ctx
  const anchors = []
  for (const stub of ctx.accessStubs) {
    anchors.push({ nodeId: stub.terminalNodeId, roadId: stub.roadId, kind: 'access' })
  }
  for (const ext of ctx.extensions) {
    anchors.push({ nodeId: ext.terminalNodeId, roadId: ext.roadId, kind: 'extension' })
  }
  if (anchors.length < 2) return ctx.parkingGarages
  const mapSize = params.mapSize || 1700
  const width = Math.round(Math.min(40, Math.max(26, mapSize * 0.024)) * 10) / 10
  const depth = Math.round(Math.min(24, Math.max(17, mapSize * 0.0145)) * 10) / 10
  const laneWidth = 3.0
  const connectorLength = Math.round(Math.min(16, Math.max(9, mapSize * 0.0095)) * 10) / 10
  const approach = Math.round(Math.min(10, Math.max(6, mapSize * 0.006)) * 10) / 10
  const requestedSpaces = mapSize >= 1200 ? 36 : 24
  try {
    const garage = generateParkingGarage(net, {
      id: 'parking-garage-1',
      kind: 'parkingGarage',
      name: 'Parkhaus Zentrum',
      anchor: { nodeId: anchors[0].nodeId, roadId: anchors[0].roadId },
      levels: [-1, 0, 1],
      width,
      depth,
      laneWidth,
      parkingSpaces: requestedSpaces,
      rampCount: 2,
      entranceCount: 1,
      exitCount: 1,
      connectorLength,
      approach,
      floorHeight: 5.0,
      undergroundHeight: 4.0,
      speedLimit: 20,
    })
    ctx.parkingGarages.push(garage)
    const ug = generateUndergroundGarage(net, {
      id: 'underground-garage-1',
      name: 'Tiefgarage Zentrum',
      anchor: { nodeId: anchors[1].nodeId, roadId: anchors[1].roadId },
      levels: [-1],
      width: Math.max(24, width - 4),
      depth: Math.max(16, depth - 2),
      laneWidth,
      parkingSpaces: mapSize >= 1200 ? 10 : 8,
      rampCount: null,
      connectorLength,
      approach,
      undergroundHeight: 4.0,
      speedLimit: 15,
    })
    ctx.parkingGarages.push(ug)
    for (const road of net.getAllRoads()) {
      if (!road.garageId) continue
      let styleKey = null
      if (road.type === 'ramp') styleKey = 'garageRamp'
      else if (road.type === 'parking') styleKey = 'garageAisle'
      else if (road.type === 'underground') styleKey = 'garageUnderground'
      else if (road.type === 'access') styleKey = road.laneCount === 1 ? 'garageAccessLane' : 'access'
      else if (road.type === 'main' && road.laneCount === 4 && road.width === ROAD_STYLE_DEFS.arterialOut.width) styleKey = 'arterialOut'
      if (!styleKey) continue
      const style = ROAD_STYLE_DEFS[styleKey]
      ctx.roadStyles.styleByRoadId[road.id] = {
        style: styleKey,
        label: style.label,
        sidewalkWidth: style.sidewalkWidth,
        marking: style.marking,
        medianWidth: style.medianWidth,
        color: style.color,
        hierarchy: null,
        purpose: 'garage',
        edgeKind: 'garage',
        garageId: road.garageId,
      }
      ctx.styleCounts[styleKey] = (ctx.styleCounts[styleKey] || 0) + 1
    }
  } catch (err) {
    ctx.parkingGarageError = err.message
  }
  return ctx.parkingGarages
}

// Grosse mehrspurige Kreuzungen bekommen je Zufahrt eine dedizierte
// Rechtsabbiegerspur: Die aeusserste einfahrende Spur erlaubt nur noch rechts.
// Die gradeaus fuehrende Innen-/Mittelspur bleibt erhalten; ueberzaehlige
// Geradeaus-Spuren entfallen.
function dedicateLargeRightLanes(net) {
  for (const ix of net.getAllIntersections()) {
    if (ix.type !== INTERSECTION_TYPES.LARGE) continue
    for (const approach of ix.approaches || []) {
      const incoming = (approach.incomingLaneIds || [])
        .map(id => net.getLane(id))
        .filter(Boolean)
        .sort((a, b) => a.index - b.index)
      if (incoming.length < 2) continue
      const rightLane = incoming[incoming.length - 1]
      if (!(rightLane.maneuvers || []).includes('right')) continue
      if ((rightLane.maneuvers || []).includes('left')) continue
      const turnLanes = net.getAllLanes().filter(l => l.intersectionId === ix.id && l.fromLaneId === rightLane.id && l.maneuver && l.maneuver !== 'right')
      for (const turnLane of turnLanes) net.removeLane(turnLane.id)
      approach.maneuverLanes = (approach.maneuverLanes || []).filter(e => e.incomingLaneId !== rightLane.id || e.maneuver === 'right')
      rightLane.maneuvers = ['right']
      rightLane.type = 'right'
      if (approach.maneuvers) approach.maneuvers[rightLane.id] = ['right']
    }
  }
}

// Phase 2C-2: Fehlende Abbiegespuren werden ueber die regulaere
// IntersectionManager-Logik ergaenzt (gekruemmte Geometrie, passendes
// Manoever, konsistente Verbindungen). Der fruehere 2-Punkt-Fallback mit
// geratener Manoeverklasse entfaellt vollstaendig.
function connectOrphanLanes(net) {
  let added = 0
  for (const ix of net.getAllIntersections()) {
    added += net.intersectionManager.ensureOutgoingCoverage(ix)
  }
  return added
}

// Verbindet Spuren an Grad-2-Knoten (z. B. Knicke entlang von Blockkanten oder
// das Ende einer Ausfallstrasse am Rampenbeginn), damit Fahrtrichtungen ueber
// reine Strassenknoten hinweg durchgehend erreichbar bleiben.
function connectDegreeTwoNodes(net) {
  const allLanes = net.getAllLanes()
  const lanesByRoad = new Map()
  for (const lane of allLanes) {
    if (lane.isInternal) continue
    if (!lanesByRoad.has(lane.roadId)) lanesByRoad.set(lane.roadId, [])
    lanesByRoad.get(lane.roadId).push(lane)
  }
  for (const node of net.getAllNodes()) {
    const roads = net.getConnectedRoads(node.id)
    if (roads.length !== 2) continue
    const ends = roads.map(road => {
      const atStart = road.startNodeId === node.id
      const incoming = []
      const outgoing = []
      for (const lane of lanesByRoad.get(road.id) || []) {
        if (lane.layer !== node.layer) continue
        const forward = lane.travel !== 'reverse'
        const leavesNode = forward ? atStart : !atStart
        if (leavesNode) outgoing.push(lane)
        else incoming.push(lane)
      }
      const byIndex = (a, b) => (a.index - b.index) || (a.id < b.id ? -1 : 1)
      incoming.sort(byIndex)
      outgoing.sort(byIndex)
      return { incoming, outgoing }
    })
    // Alle Spurenden laufen exakt am Knotenpunkt zusammen; die Fahrtrichtung
    // bleibt die der Strasse, damit die Geometrie konsistent bleibt.
    for (const end of ends) {
      for (const lane of [...end.incoming, ...end.outgoing]) {
        const savedDir = { ...lane.direction }
        const incoming = end.incoming.includes(lane)
        if (incoming) lane.setGeometry(lane.start, { x: node.x, z: node.z })
        else lane.setGeometry({ x: node.x, z: node.z }, lane.end)
        lane.direction = savedDir
        lane.setStopPosition(lane.end)
      }
    }
    const link = (fromList, toList) => {
      if (!fromList.length || !toList.length) return
      const sameCount = fromList.length === toList.length
      for (let i = 0; i < fromList.length; i++) {
        for (let j = 0; j < toList.length; j++) {
          if (sameCount && i !== j) continue
          const from = fromList[i]
          const target = toList[j]
          if (from.id === target.id) continue
          if (Math.abs((from.endY ?? 0) - (target.startY ?? 0)) > 0.75) continue
          if (from.successors.includes(target.id) || target.predecessors.includes(from.id)) continue
          net.addConnection({
            id: 'deg2-' + node.id + '-' + from.id + '-' + target.id,
            fromLaneId: from.id,
            toLaneId: target.id,
            kind: 'successor',
            maneuver: 'straight',
            layer: node.layer,
          })
        }
      }
    }
    link(ends[0].incoming, ends[1].outgoing)
    link(ends[1].incoming, ends[0].outgoing)
  }
}

// ---------------------------------------------------------------------------
// Schritt 5: Validierung + Zusammenfassung
// ---------------------------------------------------------------------------
export function finalizeRoadNetwork(ctx) {
  const net = ctx.network
  dedicateLargeRightLanes(net)
  connectOrphanLanes(net)
  connectDegreeTwoNodes(net)
  const validation = net.validate()
  // WP2-2B: Diagnose der tatsaechlich gebauten Intersection-Ansichten.
  captureBuiltTopologyDiagnostics(ctx, net)
  const topologyDiagnostics = finalizeTopologyDiagnostics(ctx)
  const intersections = net.getAllIntersections()
    .map(ix => ({
      id: ix.id,
      nodeId: ix.nodeId,
      type: ix.type,
      x: ix.x,
      z: ix.z,
      layer: ix.layer,
      elevation: layerElevation(ix.layer),
      radius: ix.radius,
    }))
    .sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0))
  const layerSet = new Set(net.getAllNodes().map(n => n.layer))
  const layers = [...layerSet].sort((a, b) => a - b).map(layer => ({ layer, elevation: layerElevation(layer) }))
  const roadTypeCounts = {}
  for (const road of net.getAllRoads()) roadTypeCounts[road.type] = (roadTypeCounts[road.type] || 0) + 1
  const ixCounts = {}
  for (const ix of intersections) ixCounts[ix.type] = (ixCounts[ix.type] || 0) + 1
  const publicRoads = net.getAllRoads().filter(r => !r.garageId && !String(r.id).startsWith('pk-'))
  const hierarchyRoadCounts = { main: 0, collector: 0, local: 0, access: 0 }
  for (const road of publicRoads) {
    const info = ctx.roadStyles.styleByRoadId[road.id]
    const hierarchy = (info && info.hierarchy) || ROAD_HIERARCHY_BY_STYLE[info && info.style] || 'local'
    if (hierarchyRoadCounts[hierarchy] == null) hierarchyRoadCounts[hierarchy] = 0
    hierarchyRoadCounts[hierarchy]++
  }
  const crossLinks = (ctx.crossLinks || []).map(link => ({
    ...link,
    roadId: 'r-fe-' + Math.min(link.aVertexId, link.bVertexId) + '-' + Math.max(link.aVertexId, link.bVertexId),
  }))
  const mainBackbone = {
    anchorCount: (ctx.mainBackboneInfo && ctx.mainBackboneInfo.anchors ? ctx.mainBackboneInfo.anchors.length : 0),
    mainEdgeCount: ctx.mainEdgeSet ? ctx.mainEdgeSet.size : 0,
    missingSecondPath: ctx.mainBackboneInfo ? [...(ctx.mainBackboneInfo.missingSecondPath || [])] : [],
    ringAxes: ctx.ringStyleByEdgeKey ? [...ctx.ringStyleByEdgeKey.values()] : [],
  }
  const features = {
    macroType: ctx.layout.macroType,
    macroLabel: ctx.layout.macroLabel,
    coreCount: ctx.layout.cores.length,
    growthZoneCount: ctx.layout.growthZones.length,
    planningShellCount: ctx.layout.planningShells.length,
    cityBoundaryVertexCount: ctx.layout.cityBoundary.length,
    mainAxes: ctx.mainRoadCount,
    sideAxes: ctx.sideRoadCount,
    mainRadials: ctx.mainRoadCount,
    sideRadials: ctx.sideRoadCount,
    roundabouts: ixCounts[INTERSECTION_TYPES.ROUNDABOUT] || 0,
    largeIntersections: ixCounts[INTERSECTION_TYPES.LARGE] || 0,
    turnIntersections: ixCounts[INTERSECTION_TYPES.MULTI_TURN] || 0,
    fourWayIntersections: ixCounts[INTERSECTION_TYPES.FOUR_WAY] || 0,
    tJunctions: ixCounts[INTERSECTION_TYPES.T_JUNCTION] || 0,
    rampSites: ctx.rampSites.length,
    accessStubs: ctx.accessStubs.length,
    extensions: ctx.extensions.length,
    layerConnections: net.getAllConnections().filter(c => c.kind === 'layerTransition').length,
    rampLayerConnections: ctx.rampSites.length,
    garageRamps: ctx.parkingGarages.reduce((sum, g) => sum + g.ramps.length, 0),
    parkingGarages: ctx.parkingGarages.length,
    parkingSpots: ctx.parkingGarages.reduce((sum, g) => sum + g.spots.length, 0),
    publicRoadCount: publicRoads.length,
    roadTypeCounts,
    styleCounts: { ...ctx.styleCounts },
    hierarchyRoadCounts,
    crossLinks,
    crossLinkCount: crossLinks.length,
    mainBackbone,
    intersectionTypeCounts: ixCounts,
    templateFallbacks: ctx.templateFallbacks.length,
    geometryRepair: ctx.geometryRepair ? { ...ctx.geometryRepair } : null,
  }
  return {
    network: net,
    layout: ctx.layout,
    roadStyles: ctx.roadStyles,
    rampSites: ctx.rampSites,
    accessStubs: ctx.accessStubs,
    extensions: ctx.extensions,
    parkingGarages: ctx.parkingGarages,
    parkingSpots: net.parking.spots,
    parkingRamps: net.parking.ramps,
    parkingCollisionAreas: net.parking.collisionAreas,
    parkingStructures: net.parking.structures,
    intersections,
    layers,
    validation,
    templateFallbacks: ctx.templateFallbacks,
    topologyDiagnostics,
    relocationStability: ctx.relocationStability || null,
    features,
    districts: ctx.districts,
    plannedBlocks: ctx.plannedBlocks,
    part: ctx.part,
    crossInfos: ctx.crossInfos,
    blockCrossInfos: ctx.blockCrossInfos,
    nodeDegree: ctx.nodeDegree,
  }
}

// Gesamter Strassennetz-Aufbau (Schritte 1-5) mit optionalem Step-Callback.
export function generateOrganicRoadNetwork(params, options = {}) {
  const emit = typeof options.onStep === 'function' ? options.onStep : () => {}
  const seed = params.seed
  const tStart = now()

  // Schritt 1a: Makroform planen.
  let t = now()
  const layout = planMacroForm(params, { variantKey: options.variantKey || null })
  emit({
    key: 'structure',
    summary: layout.macroLabel + ': ' + layout.cores.length + ' Kerne, ' + layout.growthZones.length + ' Wachstumszonen, ' +
      layout.planningShells.length + ' Stadtkontur, ' + layout.growthDirections.length + ' Wachstumsrichtungen',
    durationMs: now() - t,
  })

  // Schritt 1b: Viertel VOR der Strassenplanung festlegen.
  t = now()
  const districtResult = planDistrictsForMacro(layout, params, { variantKey: options.variantKey || null })
  const blockResult = subdivideDistrictsIntoBlocks(districtResult, params)
  // Zwei Kreuz-Splits grosser Bloecke liefern zwei mehrspurige
  // Grad-4-Kreuzungen (grosse Kreuzung + Abbiegekreuzung) als Schnittstelle
  // fuer Phase 2C. Die gemeinsame Stadtflaeche besitzt keinen separaten
  // Kern-Cluster-Kreuz mehr, daher werden beide hier organisch angelegt.
  const blockCrossInfos = []
  const part = districtResult.part
  const primaryClusterIndex = 0
  const districtTypeByIndex = new Map(districtResult.districts.map(d => [d.index, d.type]))
  const candidateFaces = [...part.faces.values()]
    .filter(f => f.kind === 'block')
    .map(f => ({ f, area: polygonAreaLocal(part, f), clusterIndex: f.clusterIndex }))
    .filter(c => c.area >= 4200 && districtTypeByIndex.get(c.f.districtIndex) !== 'park')
  // Bevorzugt mittelgrosse Bloecke (nicht die groessten): die zusaetzlichen
  // Hauptstrassen kosten so wenig Flaeche, Grundstuecke und Begruenung wie
  // moeglich, liefern aber zwei vollwertige mehrspurige Grad-4-Knoten.
  const moderateFirst = c => (c.area <= 7600 ? 0 : 1)
  const orderedCrossCandidates = candidateFaces.sort((a, b) => {
    const ma = moderateFirst(a)
    const mb = moderateFirst(b)
    if (ma !== mb) return ma - mb
    if (ma === 0 && a.area !== b.area) return a.area - b.area
    if (ma === 1 && a.area !== b.area) return a.area - b.area
    const pa = a.clusterIndex === primaryClusterIndex ? 0 : 1
    const pb = b.clusterIndex === primaryClusterIndex ? 0 : 1
    if (pa !== pb) return pa - pb
    return a.f.id < b.f.id ? -1 : 1
  })
  const crossRng = seededRng(deriveSeed(seed, 'block-cross'))
  let crossBudget = 2
  let triedCross = 0
  const crossFailed = new Set()
  for (const cand of orderedCrossCandidates) {
    if (crossBudget <= 0 || triedCross >= 30) break
    triedCross++
    const district = districtResult.districts.find(d => d.index === cand.f.districtIndex)
    const angle = (district ? district.growthDirection : layout.cores[0].growthAngle) + 0.4 + crossRng() * 0.6
    const res = crossSplitFace(part, cand.f.id, {
      rng: crossRng,
      minChildArea: 700,
      angle,
    })
    if (res) {
      crossBudget--
      blockCrossInfos.push({ ...res, centerVertexId: res.centerVertexId, faceIds: res.faceIds, clusterIndex: cand.clusterIndex, districtIndex: cand.f.districtIndex })
    } else {
      crossFailed.add(cand.f.id)
    }
  }
  // 2B-3: Organische Querverbindungen durch Teilung grosser, parkferner
  // Bloecke. Jede Kante wird spaeter als regulaere Strasse gebaut und ist
  // damit im Graphen, in den Spuren, Kreuzungen und im Routing enthalten.
  const crossLinks = addOrganicCrossLinks(part, layout, districtResult.districts, params)
  // Geplante Bloecke nach Kreuz-Splits und Querverbindungen neu einsammeln.
  const blockFaces = [...part.faces.values()].filter(f => f.kind === 'block')
  const plannedBlocks = blockFaces.map(f => {
    const poly = part.polygonOf(f)
    let area = 0
    for (let i = 0; i < poly.length; i++) {
      const a = poly[i]
      const b = poly[(i + 1) % poly.length]
      area += a.x * b.z - b.x * a.z
    }
    return {
      faceId: f.id,
      districtIndex: f.districtIndex,
      clusterIndex: f.clusterIndex,
      face: f,
      nodeIds: f.nodeIds.map(vid => 'n-v-' + vid),
      area: Math.abs(area / 2),
    }
  }).sort((a, b) => (a.clusterIndex - b.clusterIndex) || (a.districtIndex - b.districtIndex) || (b.area - a.area) || (a.faceId < b.faceId ? -1 : 1))
  const finalBlockResult = { part, plannedBlocks, blockCrossInfos, crossLinks }
  const typeCounts = {}
  for (const d of districtResult.districts) typeCounts[d.type] = (typeCounts[d.type] || 0) + 1
  emit({
    key: 'districts',
    summary: districtResult.districts.length + ' Viertel (' +
      Object.entries(typeCounts).map(([k, v]) => v + '× ' + (districtResult.districts.find(d => d.type === k)?.label || k)).join(', ') +
      '), ' + plannedBlocks.length + ' geplante Blöcke, ' + crossLinks.length + ' Querverbindungen',
    durationMs: now() - t,
  })

  // Schritt 2-4: Strassengraph aus Vierteln/Blockkanten planen und anlegen.
  const ctx = createContext(params, layout, districtResult, finalBlockResult, {
    crossLinks,
    widthMode: options.widthMode || 'legacy',
  })
  ctx.disableTemplatePlanning = options.disableTemplatePlanning === true || options.templatePlanning === false
  t = now()
  planStreetGraph(ctx)
  generateMainAxes(ctx)
  emit({
    key: 'mainAxes',
    summary: ctx.mainRoadCount + ' Haupt-/Sammelstrassen und ' + ctx.extensions.length + ' Ausfallstrassen',
    durationMs: now() - t,
  })

  t = now()
  const beforeSide = ctx.network.getStats().roads
  generateSideStreets(ctx)
  emit({
    key: 'sideStreets',
    summary: (ctx.network.getStats().roads - beforeSide) + ' Nebenstrassen und Zufahrten aus Blockkanten',
    durationMs: now() - t,
  })

  t = now()
  createIntersectionsAndRamps(ctx)
  const ixCount = ctx.network.getStats().intersections
  emit({
    key: 'intersections',
    summary: ixCount + ' Kreuzungen, ' + ctx.rampSites.length + ' Rampen mit Ebenenverbindung, ' +
      ctx.parkingGarages.length + ' Parkanlagen',
    durationMs: now() - t,
  })

  t = now()
  const result = finalizeRoadNetwork(ctx)
  const s = result.network.getStats()
  emit({
    key: 'validation',
    summary: (result.validation.valid ? 'gueltig' : 'ungueltig (' + result.validation.errors.length + ' Fehler)') + ': ' +
      s.nodes + ' Knoten, ' + s.roads + ' Strassen, ' + s.lanes + ' Spuren, ' + s.intersections + ' Kreuzungen',
    durationMs: now() - t,
    valid: result.validation.valid,
  })
  result.timings = { totalMs: now() - tStart }
  return result
}

function polygonAreaLocal(part, face) {
  const pts = part.polygonOf(face)
  let sum = 0
  for (let i = 0; i < pts.length; i++) {
    const a = pts[i]
    const b = pts[(i + 1) % pts.length]
    sum += a.x * b.z - b.x * a.z
  }
  return Math.abs(sum / 2)
}
