// Organischer Strassennetz-Generator auf Basis des Phase-2-Road-Network-Systems.
// Er erzeugt eine radial-konzentrische, verzerrte Stadtstruktur mit
// Hauptachsen, Nebenstrassen, Kreuzungen, Ausfallstrassen, Zufahrten und
// eigenstaendigen Rampen mit Ebenenverbindung. Reine Datenlogik: kein
// Three.js, kein DOM, kein Legacy-Spiel, keine 38-m-Rasterannahmen.
import { RoadNetworkManager } from '../map/road-network-manager.js'
import { INTERSECTION_TYPES, layerElevation } from '../map/network-types.js'
import { createRng } from '../core/rng.js'
import { deriveSeed } from './city-parameters.js'
import { generateParkingGarage, generateUndergroundGarage } from './parking-garage-generator.js'
import {
  TAU,
  clamp,
  lerp,
  convexHull,
  rectPolygon,
  distancePointToSegment,
  segmentDistance,
  polygonsOverlap,
} from './geometry.js'

const now = () => (typeof performance !== 'undefined' ? performance.now() : Date.now())

// createRng liefert ein Objekt mit next(); intern arbeiten wir mit Funktionen.
function seededRng(seed) {
  const r = createRng(seed)
  return () => r.next()
}

// Strassenstile: Breite, Spuranzahl, Gehwegbreite, Markierungsart und Farbe
// werden gemeinsam definiert, damit Darstellung und Lane-Daten uebereinstimmen.
export const ROAD_STYLE_DEFS = Object.freeze({
  main6: { label: '6-spurige Hauptachse', roadType: 'main', laneCount: 6, width: 21.0, sidewalkWidth: 3.2, marking: 'dualCarriageway', medianWidth: 1.4, speedLimit: 50, color: '#ffb347' },
  main4: { label: '4-spurige Hauptachse', roadType: 'main', laneCount: 4, width: 14.6, sidewalkWidth: 2.8, marking: 'dualCarriageway', medianWidth: 1.0, speedLimit: 50, color: '#ffc56b' },
  innerRing: { label: 'Innenring', roadType: 'main', laneCount: 4, width: 15.2, sidewalkWidth: 3.0, marking: 'dualCarriageway', medianWidth: 1.0, speedLimit: 40, color: '#ffd166' },
  beltRing: { label: 'Mittelring', roadType: 'main', laneCount: 4, width: 14.0, sidewalkWidth: 2.8, marking: 'dualCarriageway', medianWidth: 1.0, speedLimit: 50, color: '#f6c453' },
  arterialOut: { label: 'Ausfallstrasse', roadType: 'main', laneCount: 4, width: 14.6, sidewalkWidth: 2.4, marking: 'dualCarriageway', medianWidth: 1.0, speedLimit: 60, color: '#e8a23a' },
  sideInner: { label: 'Innenstadtstrasse', roadType: 'side', laneCount: 2, width: 8.0, sidewalkWidth: 2.4, marking: 'centerDashed', medianWidth: 0, speedLimit: 30, color: '#7dd3fc' },
  side: { label: 'Nebenstrasse', roadType: 'side', laneCount: 2, width: 7.0, sidewalkWidth: 1.8, marking: 'centerDashed', medianWidth: 0, speedLimit: 40, color: '#93c5fd' },
  ring1: { label: 'Innenstadtring', roadType: 'side', laneCount: 2, width: 8.2, sidewalkWidth: 2.2, marking: 'centerDashed', medianWidth: 0, speedLimit: 40, color: '#67e8f9' },
  residential: { label: 'Wohnstrasse', roadType: 'residential', laneCount: 2, width: 5.8, sidewalkWidth: 1.4, marking: 'none', medianWidth: 0, speedLimit: 30, color: '#86efac' },
  industrial: { label: 'Industriestrasse', roadType: 'industrial', laneCount: 2, width: 9.2, sidewalkWidth: 1.0, marking: 'centerSolid', medianWidth: 0, speedLimit: 40, color: '#fca5a5' },
  outerRing: { label: 'Aussenring', roadType: 'industrial', laneCount: 2, width: 9.0, sidewalkWidth: 1.0, marking: 'centerSolid', medianWidth: 0, speedLimit: 40, color: '#fdba74' },
  access: { label: 'Zufahrt', roadType: 'access', laneCount: 2, width: 5.0, sidewalkWidth: 0.6, marking: 'none', medianWidth: 0, speedLimit: 30, color: '#d6c7a1' },
  ramp: { label: 'Rampe', roadType: 'ramp', laneCount: 2, width: 7.0, sidewalkWidth: 0.4, marking: 'rampEdge', medianWidth: 0, speedLimit: 30, color: '#f472b6' },
  upperDeck: { label: 'Obere Strasse (Bruecke)', roadType: 'parking', laneCount: 2, width: 7.0, sidewalkWidth: 0.5, marking: 'rampEdge', medianWidth: 0, speedLimit: 20, color: '#c084fc' },
  // Phase 6: einspurige Parkhaus-/Tiefgaragen-Schleifen, -Rampen und Ein-/Ausfahrten.
  garageAisle: { label: 'Parkhaus-Aisle (Einbahn)', roadType: 'parking', laneCount: 1, width: 3.0, sidewalkWidth: 0.25, marking: 'rampEdge', medianWidth: 0, speedLimit: 20, color: '#a78bfa' },
  garageUnderground: { label: 'Tiefgaragen-Aisle (Einbahn)', roadType: 'underground', laneCount: 1, width: 3.0, sidewalkWidth: 0.2, marking: 'centerDashed', medianWidth: 0, speedLimit: 15, color: '#64748b' },
  garageRamp: { label: 'Parkhaus-Rampe', roadType: 'ramp', laneCount: 1, width: 3.0, sidewalkWidth: 0.15, marking: 'rampEdge', medianWidth: 0, speedLimit: 20, color: '#f472b6' },
  garageAccessLane: { label: 'Parkhaus-Ein-/Ausfahrt', roadType: 'access', laneCount: 1, width: 3.0, sidewalkWidth: 0.3, marking: 'rampEdge', medianWidth: 0, speedLimit: 20, color: '#94a3b8' },
})

export const ROAD_STYLE_LIST = Object.freeze(Object.keys(ROAD_STYLE_DEFS).map(key => ({
  key,
  ...ROAD_STYLE_DEFS[key],
})))

const ARTERIAL_NAMES = [
  'Rheinische Allee', 'Krupp-Allee', 'Hafenstrasse', 'Zechenallee', 'Stahlstrasse',
  'Bergmannstrasse', 'Werksallee', 'Bahnhofsallee', 'Lindenallee', 'Freiheitsstrasse',
  'Ruhrschnellweg', 'Schachtstrasse', 'Handelsstrasse', 'Feldmarkallee', 'Kastanienallee',
  'Hochofenstrasse', 'Kanalstrasse', 'Suedbahnallee',
]

const LOCAL_NAMES = [
  'Amselweg', 'Bachstrasse', 'Birkenweg', 'Bruchstrasse', 'Dorfstrasse', 'Eichenweg',
  'Erlenweg', 'Feldstrasse', 'Fichtenweg', 'Gartenstrasse', 'Hauptmannweg', 'Holunderweg',
  'Kiefernweg', 'Kirchstrasse', 'Kleine Gasse', 'Muehlenweg', 'Nelkenweg', 'Parkstrasse',
  'Pappelweg', 'Quellweg', 'Rosenweg', 'Schulstrasse', 'Seilerstrasse', 'Sonnenweg',
  'Talstrasse', 'Teichweg', 'Uferweg', 'Waldstrasse', 'Weidenweg', 'Wiesenstrasse',
  'Zeisigweg', 'Ziegelstrasse', 'Am Anger', 'Auf der Heide', 'Im Winkel', 'Zur Muehle',
]

const RING_NAMES = [
  'Zentralring', 'Mittelring', 'Aussenring', 'Nordring', 'Westring', 'Suedring',
  'Ostring', 'Parkring', 'Gartenring', 'Quartiersring', 'Wiesenring', 'Uferring',
]

const ACCESS_NAMES = [
  'Zufahrt Logistikpark', 'Zufahrt Gewerbehof', 'Zufahrt Werk Sued', 'Zufahrt Lagerhaus',
  'Zufahrt Betriebshof', 'Zufahrt Kraftwerk', 'Zufahrt Hafenbecken',
]

const RAMP_NAMES = ['Hochstrasse Nord', 'Hochstrasse Ost', 'Hochstrasse Sued', 'Hochstrasse West']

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

function polar(center, angle, radius) {
  return { x: center.x + Math.cos(angle) * radius, z: center.z + Math.sin(angle) * radius }
}

function dirFromAngle(angle) {
  return { x: Math.cos(angle), z: Math.sin(angle) }
}

// ---------------------------------------------------------------------------
// Schritt 1: Grundstruktur (Raster aus Ringen und Radialen, organisch verzerrt)
// ---------------------------------------------------------------------------
export function planCityLayout(params, rng) {
  const mapSize = params.mapSize
  const halfSize = mapSize / 2
  const center = {
    x: (rng() - 0.5) * 0.04 * mapSize,
    z: (rng() - 0.5) * 0.04 * mapSize,
  }
  const outerRadius = 0.34 * mapSize
  const wantedColumns = params.mainRoads + params.sideRoads
  let columnCount = clamp(wantedColumns, 7, 60)
  // Innenring muss genug Umfang fuer nutzbare Bloecke bieten; bei kleinen
  // Maps werden Nebenstrassen-Spalten reduziert (dokumentierte Begrenzung).
  while (columnCount > 8 && (columnCount * 40) / TAU > 0.34 * outerRadius) columnCount--
  const innerRadius = Math.max((columnCount * 40) / TAU, 0.12 * outerRadius)

  let ringCount = clamp(Math.round(3 + mapSize / 450 + (params.roadDensity - 0.5) * 3), 4, 9)
  const maxSpacingRings = Math.max(3, Math.floor((outerRadius - innerRadius) / 42) + 1)
  ringCount = clamp(Math.min(ringCount, maxSpacingRings), 4, 9)
  const beltRingLevel = ringCount >= 5 ? 2 : 1
  const mainCount = Math.min(params.mainRoads, columnCount - 3)
  const sideCount = columnCount - mainCount

  // Hauptachsen gleichmaessig auf Spalten verteilen.
  const mainColumns = []
  const mainOrdinal = new Map()
  for (let k = 0; k < mainCount; k++) {
    const col = Math.floor(((k + 0.5) * columnCount) / mainCount) % columnCount
    if (!mainColumns.includes(col)) {
      mainOrdinal.set(col, mainColumns.length)
      mainColumns.push(col)
    }
  }
  mainColumns.sort((a, b) => a - b)
  for (let i = 0; i < mainColumns.length; i++) mainOrdinal.set(mainColumns[i], i)
  const mainColumnSet = new Set(mainColumns)
  const localColumns = []
  for (let j = 0; j < columnCount; j++) if (!mainColumnSet.has(j)) localColumns.push(j)

  // Spaltenwinkel: gleichmaessig + sanfte Wellen + Jitter.
  const phase = rng() * TAU
  const p1 = rng() * TAU
  const p2 = rng() * TAU
  const warpA2 = 0.05 + 0.02 * rng()
  const warpA3 = 0.03 + 0.015 * rng()
  const sector = TAU / columnCount
  const columnAngles = []
  for (let j = 0; j < columnCount; j++) {
    const base = phase + j * sector
    const warp = warpA2 * Math.sin(2 * base + p1) + warpA3 * Math.sin(3 * base + p2)
    const jitter = (rng() - 0.5) * 0.26 * sector
    columnAngles.push(base + warp + jitter)
  }

  const q1 = rng() * TAU
  const q2 = rng() * TAU
  const ringWobble = a => 1 + 0.055 * Math.sin(2 * a + q1) + 0.035 * Math.sin(3 * a + q2)
  const baseRingRadii = []
  for (let r = 0; r < ringCount; r++) {
    const t = ringCount === 1 ? 0 : r / (ringCount - 1)
    baseRingRadii.push(lerp(innerRadius, outerRadius, Math.pow(t, 1.04)))
  }
  const nodePositions = []
  for (let j = 0; j < columnCount; j++) {
    const angle = columnAngles[j]
    const wobble = ringWobble(angle)
    const col = []
    for (let r = 0; r < ringCount; r++) {
      const base = baseRingRadii[r] * wobble
      const jitterFactor = 1 + (rng() - 0.5) * 0.03
      const radius = clamp(base * jitterFactor, innerRadius * 0.82, outerRadius * 1.09)
      col.push(polar(center, angle, radius))
    }
    nodePositions.push(col)
  }

  // Zufahrten und Rampen auf getrennten Nebenstrassen-Spalten am Rand.
  const shuffledLocal = shuffle(localColumns, rng)
  const desiredRamps = mapSize >= 1200 ? 2 : 1
  const rampCount = Math.min(desiredRamps, Math.max(1, shuffledLocal.length - 2))
  // Rampenspalten moeglichst mit Abstand >= 2 Spalten waehlen, damit sich die
  // oberen Strassen nicht in die Quere kommen.
  const columnGap = (a, b) => {
    const d = Math.abs(a - b)
    return Math.min(d, columnCount - d)
  }
  const rampColumns = []
  for (const col of shuffledLocal) {
    if (rampColumns.length >= rampCount) break
    if (rampColumns.every(c => columnGap(c, col) >= 2)) rampColumns.push(col)
  }
  for (const col of shuffledLocal) {
    if (rampColumns.length >= rampCount) break
    if (!rampColumns.includes(col)) rampColumns.push(col)
  }
  rampColumns.sort((a, b) => a - b)
  const remainingLocal = shuffledLocal.filter(c => !rampColumns.includes(c))
  const desiredAccess = clamp(Math.round(2 + params.roadDensity * 3), 2, 5)
  const accessCount = Math.min(desiredAccess, Math.max(1, remainingLocal.length - 1))
  const accessColumns = remainingLocal.slice(0, accessCount).sort((a, b) => a - b)

  const mainNames = uniqueNames(ARTERIAL_NAMES, mainCount, rng, 'Hauptachse')
  const localNames = uniqueNames(LOCAL_NAMES, sideCount, rng, 'Nebenstrasse')
  const localNameByColumn = new Map()
  let localIdx = 0
  for (let j = 0; j < columnCount; j++) {
    if (!mainColumnSet.has(j)) localNameByColumn.set(j, localNames[localIdx++])
  }
  const ringNames = new Array(ringCount).fill('')
  ringNames[0] = 'Zentralring'
  ringNames[beltRingLevel] = 'Mittelring'
  ringNames[ringCount - 1] = 'Aussenring'
  const extraRingPool = shuffle(RING_NAMES.filter(n => !['Zentralring', 'Mittelring', 'Aussenring'].includes(n)), rng)
  let extraRingIdx = 0
  for (let r = 0; r < ringCount; r++) {
    if (!ringNames[r]) ringNames[r] = extraRingPool[extraRingIdx++] || 'Ring ' + r
  }
  const accessNames = uniqueNames(ACCESS_NAMES, accessCount, rng, 'Zufahrt')
  const rampNames = uniqueNames(RAMP_NAMES, rampCount, rng, 'Hochstrasse')

  return {
    mapSize,
    halfSize,
    center,
    outerRadius,
    innerRadius,
    columnCount,
    ringCount,
    beltRingLevel,
    mainCount,
    sideCount,
    mainColumns,
    mainOrdinal,
    localColumns,
    columnAngles,
    baseRingRadii,
    nodePositions,
    accessColumns,
    accessCount,
    rampColumns,
    rampCount,
    extensionLength: outerRadius * 0.2,
    accessLength: mapSize * 0.042,
    rampLength: mapSize * 0.045,
    upperLength: Math.min(140, mapSize * 0.065),
    mainNames,
    localNames,
    localNameByColumn,
    ringNames,
    accessNames,
    rampNames,
  }
}

// Kompakte, serialisierbare Zusammenfassung der Grundstruktur.
export function summarizeLayout(layout) {
  return {
    center: { ...layout.center },
    outerRadius: layout.outerRadius,
    innerRadius: layout.innerRadius,
    columnCount: layout.columnCount,
    ringCount: layout.ringCount,
    beltRingLevel: layout.beltRingLevel,
    mainAxes: layout.mainCount,
    sideAxes: layout.sideCount,
    mainColumns: [...layout.mainColumns],
    ringBaseRadii: layout.baseRingRadii.map(v => Math.round(v * 100) / 100),
    rampCount: layout.rampCount,
    accessCount: layout.accessCount,
  }
}

function gridNodeId(j, r) {
  return 'n-c' + j + '-r' + r
}

function createContext(params, layout) {
  return {
    params,
    layout,
    network: new RoadNetworkManager(),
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
    _gridNodesReady: false,
  }
}

function addStyledRoad(ctx, def) {
  const style = ROAD_STYLE_DEFS[def.styleKey]
  if (!style) throw new Error('Unbekannter Strassenstil "' + def.styleKey + '"')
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
    oneWay: false,
    layer: def.layer ?? 0,
  })
  ctx.roadStyles.styleByRoadId[road.id] = {
    style: def.styleKey,
    label: style.label,
    sidewalkWidth: style.sidewalkWidth,
    marking: style.marking,
    medianWidth: style.medianWidth,
    color: style.color,
  }
  ctx.styleCounts[def.styleKey] = (ctx.styleCounts[def.styleKey] || 0) + 1
  return road
}

// ---------------------------------------------------------------------------
// Schritt 2: Hauptverkehrsachsen (Hauptradiale innen 6-spurig, aussen 4-spurig,
// Innenring, Mittelring, Ausfallstrassen)
// ---------------------------------------------------------------------------
export function generateMainAxes(ctx, rng) {
  const { layout, network: net } = ctx
  const { columnCount, ringCount, beltRingLevel, mainColumns, nodePositions } = layout
  if (!ctx._gridNodesReady) {
    for (let j = 0; j < columnCount; j++) {
      for (let r = 0; r < ringCount; r++) {
        const p = nodePositions[j][r]
        net.addNode({ id: gridNodeId(j, r), x: p.x, z: p.z, layer: 0, kind: 'junction' })
      }
    }
    ctx._gridNodesReady = true
  }

  for (const j of mainColumns) {
    const ordinal = layout.mainOrdinal.get(j)
    const name = layout.mainNames[ordinal]
    for (let r = 0; r < ringCount - 1; r++) {
      const styleKey = r < beltRingLevel ? 'main6' : 'main4'
      addStyledRoad(ctx, {
        id: 'r-main-' + j + '-' + r,
        name,
        fromNodeId: gridNodeId(j, r),
        toNodeId: gridNodeId(j, r + 1),
        styleKey,
      })
    }
  }

  for (let j = 0; j < columnCount; j++) {
    const jNext = (j + 1) % columnCount
    addStyledRoad(ctx, {
      id: 'r-innerring-' + j,
      name: layout.ringNames[0],
      fromNodeId: gridNodeId(j, 0),
      toNodeId: gridNodeId(jNext, 0),
      styleKey: 'innerRing',
    })
  }
  for (let j = 0; j < columnCount; j++) {
    const jNext = (j + 1) % columnCount
    addStyledRoad(ctx, {
      id: 'r-belt-' + j,
      name: layout.ringNames[beltRingLevel],
      fromNodeId: gridNodeId(j, beltRingLevel),
      toNodeId: gridNodeId(jNext, beltRingLevel),
      styleKey: 'beltRing',
    })
  }

  // Ausfallstrassen an jeder Hauptachse bis zum freien Stadtrand.
  for (const j of mainColumns) {
    const outer = nodePositions[j][ringCount - 1]
    const dx = outer.x - layout.center.x
    const dz = outer.z - layout.center.z
    const len = Math.hypot(dx, dz) || 1
    const length = layout.extensionLength * (0.85 + 0.3 * rng())
    const end = { x: outer.x + (dx / len) * length, z: outer.z + (dz / len) * length }
    const terminalId = 'n-ext-' + j
    net.addNode({ id: terminalId, x: end.x, z: end.z, layer: 0, kind: 'end' })
    const ordinal = layout.mainOrdinal.get(j)
    addStyledRoad(ctx, {
      id: 'r-ext-' + j,
      name: layout.mainNames[ordinal],
      fromNodeId: gridNodeId(j, ringCount - 1),
      toNodeId: terminalId,
      styleKey: 'arterialOut',
    })
    ctx.extensions.push({ column: j, terminalNodeId: terminalId, roadId: 'r-ext-' + j, length })
  }
}

// ---------------------------------------------------------------------------
// Schritt 3: Nebenstrassen (lokale Radiale, Zwischenringe, Aussenring, Zufahrten)
// ---------------------------------------------------------------------------
export function generateSideStreets(ctx, rng) {
  const { layout, network: net } = ctx
  const { columnCount, ringCount, beltRingLevel, mainColumns, nodePositions } = layout
  const mainSet = new Set(mainColumns)
  const localStyleFor = r => {
    if (r === ringCount - 2) return 'industrial'
    if (r === 0) return 'sideInner'
    if (r < beltRingLevel) return 'side'
    return 'residential'
  }
  const ringStyleFor = r => {
    if (r === 1) return 'ring1'
    if (r === ringCount - 1) return 'outerRing'
    if (r < beltRingLevel) return 'side'
    return 'residential'
  }

  for (let j = 0; j < columnCount; j++) {
    if (mainSet.has(j)) continue
    const name = layout.localNameByColumn.get(j)
    for (let r = 0; r < ringCount - 1; r++) {
      addStyledRoad(ctx, {
        id: 'r-local-' + j + '-' + r,
        name,
        fromNodeId: gridNodeId(j, r),
        toNodeId: gridNodeId(j, r + 1),
        styleKey: localStyleFor(r),
      })
    }
  }

  for (let r = 1; r < ringCount; r++) {
    if (r === beltRingLevel) continue
    const styleKey = ringStyleFor(r)
    for (let j = 0; j < columnCount; j++) {
      const jNext = (j + 1) % columnCount
      addStyledRoad(ctx, {
        id: 'r-ring-' + r + '-' + j,
        name: layout.ringNames[r],
        fromNodeId: gridNodeId(j, r),
        toNodeId: gridNodeId(jNext, r),
        styleKey,
      })
    }
  }

  // Zufahrten zu Gewerbe-/Industrieflaechen am Aussenring.
  for (let k = 0; k < layout.accessCount; k++) {
    const j = layout.accessColumns[k]
    const outer = nodePositions[j][ringCount - 1]
    const dx = outer.x - layout.center.x
    const dz = outer.z - layout.center.z
    const len = Math.hypot(dx, dz) || 1
    const length = layout.accessLength * (0.85 + 0.3 * rng())
    const end = { x: outer.x + (dx / len) * length, z: outer.z + (dz / len) * length }
    const terminalId = 'n-acc-' + k
    net.addNode({ id: terminalId, x: end.x, z: end.z, layer: 0, kind: 'end' })
    addStyledRoad(ctx, {
      id: 'r-acc-' + k,
      name: layout.accessNames[k],
      fromNodeId: gridNodeId(j, ringCount - 1),
      toNodeId: terminalId,
      styleKey: 'access',
    })
    ctx.accessStubs.push({ index: k, column: j, terminalNodeId: terminalId, roadId: 'r-acc-' + k, length, center: layout.center })
  }
}

// ---------------------------------------------------------------------------
// Schritt 4: Kreuzungen (Templates nach Armen/Spuranzahl) und Rampen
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
  const deltas = arms.map(a => Math.max(0.2, (a.road.width / 2 + 1.0) / radius))
  for (let i = 0; i < arms.length; i++) {
    const next = (i + 1) % arms.length
    let gap = arms[next].angle - arms[i].angle
    if (gap <= 0) gap += TAU
    if (gap - deltas[i] - deltas[next] <= 0.12) return false
  }
  return true
}

export function chooseIntersectionType(ctx, j, r, rng) {
  const { layout, network: net } = ctx
  const nodeId = gridNodeId(j, r)
  const arms = armAngles(net, nodeId)
  const count = arms.length
  if (count === 3) {
    return { type: INTERSECTION_TYPES.T_JUNCTION, fallback: INTERSECTION_TYPES.T_JUNCTION }
  }
  if (count !== 4) {
    throw new Error('Knoten ' + nodeId + ': unerwarteter Grad ' + count)
  }
  const minLanes = Math.min(...arms.map(a => a.road.laneCount))
  const isMainCol = layout.mainColumns.includes(j)
  if (minLanes >= 4) {
    const ordinal = layout.mainOrdinal.get(j) ?? 0
    const type = ordinal % 2 === 0 ? INTERSECTION_TYPES.LARGE : INTERSECTION_TYPES.MULTI_TURN
    return { type, fallback: INTERSECTION_TYPES.FOUR_WAY }
  }
  if (r === 1 && !isMainCol && rng() < 0.34 && roundaboutArmsOk(net, nodeId)) {
    return { type: INTERSECTION_TYPES.ROUNDABOUT, fallback: INTERSECTION_TYPES.FOUR_WAY }
  }
  return { type: INTERSECTION_TYPES.FOUR_WAY, fallback: INTERSECTION_TYPES.FOUR_WAY }
}

export function createIntersectionsAndRamps(ctx, rng) {
  const { layout, network: net } = ctx
  const { columnCount, ringCount } = layout
  const nodesWithIntersections = []

  for (let r = 0; r < ringCount; r++) {
    for (let j = 0; j < columnCount; j++) {
      const nodeId = gridNodeId(j, r)
      const node = net.getNode(nodeId)
      if (!node) continue
      const choice = chooseIntersectionType(ctx, j, r, rng)
      let ix
      try {
        ix = net.addIntersection(nodeId, choice.type, { id: 'ix-' + nodeId })
      } catch (err) {
        if (choice.type === choice.fallback) throw err
        ctx.templateFallbacks.push({ nodeId, requested: choice.type, used: choice.fallback, reason: err.message })
        ix = net.addIntersection(nodeId, choice.fallback, { id: 'ix-' + nodeId })
      }
      ctx.intersectionTypeCounts[ix.type] = (ctx.intersectionTypeCounts[ix.type] || 0) + 1
      nodesWithIntersections.push(ix)
    }
  }

  // Eigenstaendige Rampen ausserhalb des Aussenrings mit oberer Strasse.
  // Kandidaten werden so gewaehlt, dass sich obere Strassen und Rampenflaechen
  // nicht mit bereits platzierten Rampen ueberschneiden.
  const rampOffsets = [1.28, -1.28, 1.9, -1.9, 2.4, -2.4, 0.8, -0.8]
  const rampLengthFactors = [1, 0.85, 0.7]
  for (let k = 0; k < layout.rampCount; k++) {
    const col = layout.rampColumns[k]
    const angle = layout.columnAngles[col]
    const dir = dirFromAngle(angle)
    const p0 = polar(layout.center, angle, layout.outerRadius * 1.17)
    const rampLength = layout.rampLength
    const p1 = { x: p0.x + dir.x * rampLength, z: p0.z + dir.z * rampLength }
    const upperLength = layout.upperLength
    const limit = layout.halfSize - 18
    const rampRect = rectPolygon(
      { x: (p0.x + p1.x) / 2, z: (p0.z + p1.z) / 2 },
      rampLength + 18,
      18,
      -angle,
    )
    const preferred = k % 2 === 0 ? rampOffsets : [...rampOffsets.slice(1), rampOffsets[0]]
    let chosen = null
    for (const factor of rampLengthFactors) {
      for (const offset of preferred) {
        const a = angle + offset
        const len = upperLength * factor
        const p2 = { x: p0.x + Math.cos(a) * len, z: p0.z + Math.sin(a) * len }
        if (Math.abs(p2.x - layout.center.x) > limit || Math.abs(p2.z - layout.center.z) > limit) continue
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
        chosen = { upperAngle: a, p2, upperLength: len, footprint }
        break
      }
      if (chosen) break
    }
    if (!chosen) continue
    const { upperAngle, p2, upperLength: chosenUpperLength, footprint } = chosen

    const lowStartId = 'n-ramp-' + k + '-low'
    const lowEndId = 'n-ramp-' + k + '-low-end'
    const upStartId = 'n-ramp-' + k + '-up'
    const upEndId = 'n-ramp-' + k + '-up-end'
    net.addNode({ id: lowStartId, x: p0.x, z: p0.z, layer: 0, kind: 'end' })
    net.addNode({ id: lowEndId, x: p1.x, z: p1.z, layer: 0, kind: 'end' })
    net.addNode({ id: upStartId, x: p0.x, z: p0.z, layer: 1, kind: 'end' })
    net.addNode({ id: upEndId, x: p2.x, z: p2.z, layer: 1, kind: 'end' })
    const rampRoad = addStyledRoad(ctx, {
      id: 'r-ramp-' + k,
      name: layout.rampNames[k],
      fromNodeId: lowStartId,
      toNodeId: lowEndId,
      styleKey: 'ramp',
    })
    const upperRoad = addStyledRoad(ctx, {
      id: 'r-upper-' + k,
      name: layout.rampNames[k] + ' (Bruecke)',
      fromNodeId: upStartId,
      toNodeId: upEndId,
      styleKey: 'upperDeck',
      layer: 1,
    })
    const link = net.addLayerConnection(rampRoad.id + ':r0', upperRoad.id + ':f0', { id: 'layerlink-ramp-' + k })
    ctx.rampSites.push({
      id: 'ramp-' + k,
      index: k,
      angle,
      upperAngle,
      rampRoadId: rampRoad.id,
      upperRoadId: upperRoad.id,
      layerConnectionId: link.id,
      lowStart: p0,
      lowEnd: p1,
      upperEnd: p2,
      length: rampLength,
      upperLength: chosenUpperLength,
      footprint,
    })
  }
  layout.rampCount = ctx.rampSites.length
  buildCityParkingGarages(ctx)
  return nodesWithIntersections
}

// Phase 6: erzeugt ein mehrstoeckiges Parkhaus und eine separate Tiefgarage
// ueber den wiederverwendbaren Generator und bindet beide an freie
// Zufahrts-/Ausfallstrassen-Endknoten an.
export function buildCityParkingGarages(ctx) {
  const { layout, network: net, params } = ctx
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
    // Strassenstile fuer alle Garagenstrassen registrieren (Stadt-Viewer und
    // Konsistenzpruefungen erwarten fuer jede Strasse einen passenden Stil).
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
        garageId: road.garageId,
      }
      ctx.styleCounts[styleKey] = (ctx.styleCounts[styleKey] || 0) + 1
    }
  } catch (err) {
    ctx.parkingGarageError = err.message
  }
  return ctx.parkingGarages
}

// ---------------------------------------------------------------------------
// Schritt 5: Validierung + Zusammenfassung
// ---------------------------------------------------------------------------
export function finalizeRoadNetwork(ctx) {
  const net = ctx.network
  const validation = net.validate()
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
  const features = {
    columns: ctx.layout.columnCount,
    rings: ctx.layout.ringCount,
    beltRingLevel: ctx.layout.beltRingLevel,
    mainAxes: ctx.layout.mainCount,
    sideAxes: ctx.layout.sideCount,
    mainRadials: ctx.layout.mainCount,
    sideRadials: ctx.layout.sideCount,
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
    roadTypeCounts,
    styleCounts: { ...ctx.styleCounts },
    intersectionTypeCounts: ixCounts,
    templateFallbacks: ctx.templateFallbacks.length,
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
    features,
  }
}

// Gesamter Strassennetz-Aufbau (Schritte 1-5) mit optionalem Step-Callback.
export function generateOrganicRoadNetwork(params, options = {}) {
  const emit = typeof options.onStep === 'function' ? options.onStep : () => {}
  const seed = params.seed
  const tStart = now()

  let t = now()
  const layout = planCityLayout(params, seededRng(deriveSeed(seed, 'layout')))
  emit({ key: 'structure', summary: layout.columnCount + ' Radialspalten, ' + layout.ringCount + ' Ringe, ' + layout.mainCount + ' Hauptachsen', durationMs: now() - t })

  const ctx = createContext(params, layout)

  t = now()
  generateMainAxes(ctx, seededRng(deriveSeed(seed, 'main-axes')))
  if (!ctx.validation && ctx.network.getStats().roads === 0) throw new Error('Hauptachsen wurden nicht erzeugt')
  const mainRoadCount = ctx.network.getStats().roads
  emit({ key: 'mainAxes', summary: mainRoadCount + ' Strassen (Hauptradiale, Innenring, Mittelring, Ausfallstrassen)', durationMs: now() - t })

  t = now()
  const beforeSide = ctx.network.getStats().roads
  generateSideStreets(ctx, seededRng(deriveSeed(seed, 'side-streets')))
  emit({ key: 'sideStreets', summary: (ctx.network.getStats().roads - beforeSide) + ' Strassen (Nebenstrassen, Zwischenringe, Zufahrten)', durationMs: now() - t })

  t = now()
  createIntersectionsAndRamps(ctx, seededRng(deriveSeed(seed, 'intersections')))
  const ixCount = ctx.network.getStats().intersections
  emit({ key: 'intersections', summary: ixCount + ' Kreuzungen, ' + ctx.rampSites.length + ' Rampen mit Ebenenverbindung', durationMs: now() - t })

  t = now()
  const result = finalizeRoadNetwork(ctx)
  const s = result.network.getStats()
  emit({ key: 'validation', summary: (result.validation.valid ? 'gueltig' : 'ungueltig (' + result.validation.errors.length + ' Fehler)') + ': ' + s.nodes + ' Knoten, ' + s.roads + ' Strassen, ' + s.lanes + ' Spuren, ' + s.intersections + ' Kreuzungen', durationMs: now() - t, valid: result.validation.valid })
  result.timings = { totalMs: now() - tStart }
  return result
}
