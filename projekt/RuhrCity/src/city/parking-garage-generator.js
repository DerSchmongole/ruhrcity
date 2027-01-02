// Wiederverwendbarer Parkhausgenerator (Phase 6).
// Erzeugt ein mehrstoeckiges Parkhaus oder eine separate Tiefgarage als
// vollstaendigen Teil des Road-/Lane-Netzes: Aisles, Rampen mit
// kontinuierlichem Hoehenverlauf, Parkplaetze, Ein-/Ausfahrten, Beleuchtung,
// Struktur- und Kollisionsdaten. Reine Datenlogik ohne Three.js/DOM.
import { rightOf, isValidLayer } from '../map/network-types.js'
import { SCHEMA_VERSIONS } from '../map/design-specs.js'
import { fitRampCurve, RAMP_LIMITS } from '../map/ramp-system.js'

// G1-A2a: einheitlicher Cross-Section-Writer fuer Garagenstrassen. Aisles,
// Rampen und Zufahrten sind einbahnig; Ein-/Ausfahrten nutzen die reduzierte
// Breite, alle uebrigen Strassen die konfigurierte laneWidth.
function buildGarageCrossSectionSpec(width, laneCount, oneWay, source = 'generator', median = null, shoulders = null) {
  const medianWidth = median && Number.isFinite(median.widthM) ? median.widthM : 0
  const leftM = shoulders && Number.isFinite(shoulders.leftM) ? shoulders.leftM : 0
  const rightM = shoulders && Number.isFinite(shoulders.rightM) ? shoulders.rightM : 0
  const laneWidth = (width - medianWidth - leftM - rightM) / laneCount
  const laneSlots = []
  if (oneWay) {
    for (let i = 0; i < laneCount; i++) laneSlots.push({ travel: 'oneWay', index: i, widthM: laneWidth })
  } else {
    if (laneCount % 2 !== 0) throw new Error('Parkhausgenerator: ungerade Spurzahl fuer bidirektionale Strasse')
    const half = laneCount / 2
    for (let i = half - 1; i >= 0; i--) laneSlots.push({ travel: 'reverse', index: i, widthM: laneWidth })
    for (let i = 0; i < half; i++) laneSlots.push({ travel: 'forward', index: i, widthM: laneWidth })
  }
  return {
    version: SCHEMA_VERSIONS.width,
    widthBasis: 'carriageway-incl-median',
    referenceWidthM: width,
    median: medianWidth > 0 ? { widthM: medianWidth, type: median && median.type ? median.type : 'painted' } : { widthM: 0, type: 'none' },
    shoulders: { leftM, rightM },
    laneSlots,
    source,
  }
}

function roadHasCrossSectionSpec(road) {
  return !!(road && road.crossSectionSpec && typeof road.crossSectionSpec === 'object' &&
    Array.isArray(road.crossSectionSpec.laneSlots))
}

// Connector erbt den Querschnitt der Ankerstrasse (gleiche Breite, Spurzahl,
// Median, Schultern und Slotbreiten). Der Aufrufer stellt ueber das Legacy-Gate
// sicher, dass nur spezifizierte Anker einen Connector mit Spec erhalten;
// fehlt eine gueltige Anker-Spec, wird kein Querschnitt geschrieben.
function buildConnectorCrossSectionSpec(anchorRoad, width, laneCount) {
  const anchorSpec = anchorRoad && anchorRoad.crossSectionSpec
  if (!anchorSpec || typeof anchorSpec !== 'object' || !Array.isArray(anchorSpec.laneSlots) ||
      !Number.isFinite(anchorSpec.referenceWidthM) || Math.abs(anchorSpec.referenceWidthM - width) > 1e-6) {
    return null
  }
  const median = anchorSpec.median && typeof anchorSpec.median === 'object' ? anchorSpec.median : { widthM: 0, type: 'none' }
  const shoulders = anchorSpec.shoulders && typeof anchorSpec.shoulders === 'object' ? anchorSpec.shoulders : { leftM: 0, rightM: 0 }
  const slots = anchorSpec.laneSlots
  const forwardCount = slots.filter(s => s && s.travel === 'forward').length
  const reverseCount = slots.filter(s => s && s.travel === 'reverse').length
  const twoWay = laneCount % 2 === 0 && slots.length === laneCount &&
    forwardCount === laneCount / 2 && reverseCount === laneCount / 2 &&
    slots.every(s => s && (s.travel === 'forward' || s.travel === 'reverse') &&
      Number.isFinite(s.index) && Number.isFinite(s.widthM) && s.widthM > 0)
  if (twoWay && anchorSpec.widthBasis === 'carriageway-incl-median') {
    return {
      version: SCHEMA_VERSIONS.width,
      widthBasis: 'carriageway-incl-median',
      referenceWidthM: width,
      median: { widthM: Number.isFinite(median.widthM) ? median.widthM : 0, type: median.type || 'none' },
      shoulders: { leftM: Number.isFinite(shoulders.leftM) ? shoulders.leftM : 0, rightM: Number.isFinite(shoulders.rightM) ? shoulders.rightM : 0 },
      laneSlots: slots.map(s => ({ ...s })),
      source: ['generator', 'explicit', 'legacy-uniform'].includes(anchorSpec.source) ? anchorSpec.source : 'explicit',
    }
  }
  // Abweichender (z. B. einbahniger) Ankerquerschnitt: Gesamtbreite, Median
  // und Schultern bleiben erhalten, die Spuren werden zweibahnig aufgeteilt.
  return buildGarageCrossSectionSpec(width, laneCount, false, 'explicit', median, shoulders)
}

export const GARAGE_DEFAULTS = Object.freeze({
  levels: Object.freeze([-1, 0, 1]),
  width: 40,             // Laenge der Aisle-Schleife entlang der Ausfahrtrichtung (m)
  depth: 24,             // Breite der Aisle-Schleife quer dazu (m)
  parkingSpaces: 36,     // gewuenschte Gesamtzahl Parkplaetze
  laneWidth: 3.0,
  speedLimit: 20,        // km/h im Parkhaus
  floorHeight: 5.0,      // Hoehe je Obergeschoss (m), passend zu layerElevation(1)
  undergroundHeight: 4.0,// Hoehe je Untergeschoss (m)
  rampCount: null,       // Standard: ein Rampenpaar je Ebenenuebergang
  entranceCount: 1,
  exitCount: 1,
  approach: 10,          // Abstand Vorplatz bis nahe Parkhauskante (m)
  connectorLength: 16,   // Laenge der Anbindung ab Terminalknoten (m)
  bayLength: 5.0,
  bayWidth: 2.5,
  bayDepth: 2.6,
  spotSpacing: 5.8,
  bayMargin: 3.5,
  rampMaxSlope: 0.14,
})

function levelLabel(layer) {
  if (layer === 0) return 'EG'
  if (layer === -1) return 'UG'
  if (layer === -2) return '2. UG'
  if (layer === 1) return '1. OG'
  return layer + '. OG'
}

function computeElevation(layer, options) {
  if (options.levelHeights && Number.isFinite(options.levelHeights[layer])) return options.levelHeights[layer]
  if (options.elevations && Number.isFinite(options.elevations[layer])) return options.elevations[layer]
  if (layer === 0) return 0
  if (layer > 0) return layer * (options.floorHeight ?? GARAGE_DEFAULTS.floorHeight)
  return layer * (options.undergroundHeight ?? GARAGE_DEFAULTS.undergroundHeight)
}

function boundsOf(points) {
  let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity
  for (const p of points) {
    if (p.x < minX) minX = p.x
    if (p.x > maxX) maxX = p.x
    if (p.z < minZ) minZ = p.z
    if (p.z > maxZ) maxZ = p.z
  }
  return { minX, maxX, minZ, maxZ }
}

function addUnique(list, value) {
  if (!list.includes(value)) list.push(value)
}

function normalizeLevels(levels) {
  const list = [...new Set((Array.isArray(levels) ? levels : GARAGE_DEFAULTS.levels).map(Number))]
  if (!list.length) throw new Error('Parkhausgenerator: mindestens eine Ebene erforderlich')
  for (const l of list) {
    if (!isValidLayer(l)) throw new Error('Parkhausgenerator: ungueltige Ebene ' + l)
  }
  list.sort((a, b) => a - b)
  for (let i = 1; i < list.length; i++) {
    if (list[i] - list[i - 1] !== 1) {
      throw new Error('Parkhausgenerator: Ebenen muessen zusammenhaengend sein (' + list.join(', ') + ')')
    }
  }
  return list
}

// Erzeugt ein Parkhaus/Tiefgarage im uebergebenen Netzwerk.
// options.anchor: { nodeId, roadId? } bindet an einen freien Terminalknoten an.
// Ohne anchor wird das Parkhaus an options.origin/{x,z} + direction freistehend gebaut.
export function generateParkingGarage(network, rawOptions = {}) {
  if (!network || typeof network.addRoad !== 'function') throw new Error('Parkhausgenerator: RoadNetworkManager erforderlich')
  const options = { ...GARAGE_DEFAULTS, ...rawOptions }
  const id = options.id || 'parking-garage'
  const kind = options.kind || 'parkingGarage'
  const levels = normalizeLevels(options.levels)
  if (!levels.includes(0) && levels.some(l => l > 0)) {
    throw new Error('Parkhausgenerator: Ebenenmenge ohne Erdgeschoss (0) darf nur Untergeschosse enthalten (' + levels.join(', ') + ')')
  }
  const width = Math.max(24, Number(options.width) || GARAGE_DEFAULTS.width)
  const depth = Math.max(14, Number(options.depth) || GARAGE_DEFAULTS.depth)
  const laneWidth = Math.max(RAMP_LIMITS.minLaneWidth, Number(options.laneWidth) || GARAGE_DEFAULTS.laneWidth)
  const entranceWidth = Math.min(laneWidth, 3.4)
  const speedLimit = Math.max(8, Number(options.speedLimit) || GARAGE_DEFAULTS.speedLimit)
  const approach = Math.max(6, Number(options.approach) || GARAGE_DEFAULTS.approach)
  const connectorLength = Math.max(8, Number(options.connectorLength) || GARAGE_DEFAULTS.connectorLength)
  const bayLength = Math.max(4.2, Number(options.bayLength) || GARAGE_DEFAULTS.bayLength)
  const bayWidth = Math.max(2.2, Number(options.bayWidth) || GARAGE_DEFAULTS.bayWidth)
  const bayDepth = Math.max(2.2, Number(options.bayDepth) || GARAGE_DEFAULTS.bayDepth)
  const spotSpacing = Math.max(bayLength + 0.3, Number(options.spotSpacing) || GARAGE_DEFAULTS.spotSpacing)
  const bayMargin = Math.max(2.5, Number(options.bayMargin) || GARAGE_DEFAULTS.bayMargin)

  // --- Bezugssystem / Anbindung an das Strassennetz ------------------------
  let origin = null
  let dir = null
  let anchorInfo = null
  if (options.anchor && options.anchor.nodeId) {
    const node = network.getNode(options.anchor.nodeId)
    if (!node) throw new Error('Parkhausgenerator: Ankerknoten "' + options.anchor.nodeId + '" fehlt')
    const road = options.anchor.roadId ? network.getRoad(options.anchor.roadId) : network.getConnectedRoads(node.id)[0]
    if (!road) throw new Error('Parkhausgenerator: Ankerstrasse fuer "' + node.id + '" fehlt')
    const fromNodeId = road.startNodeId === node.id ? road.endNodeId : road.startNodeId
    const fromNode = network.getNode(fromNodeId)
    const dx = node.x - fromNode.x
    const dz = node.z - fromNode.z
    const len = Math.hypot(dx, dz) || 1
    dir = { x: dx / len, z: dz / len }
    anchorInfo = { node, road, fromNodeId }
  } else {
    origin = options.origin || { x: 0, z: 0 }
    const d = options.direction || { x: Math.cos(options.angle ?? 0), z: Math.sin(options.angle ?? 0) }
    const len = Math.hypot(d.x, d.z) || 1
    dir = { x: d.x / len, z: d.z / len }
  }
  // G1-A2a Legacy-Gate: In einem spec-freien Legacy-Netz (Anker ohne
  // crossSectionSpec bzw. bestehende Strassen ohne Specs) bleiben auch die
  // Garagenstrassen spec-frei, damit der 7B-Validator das Netz nicht
  // faelschlich strict prueft. Leere oder vollstaendig spec-behaftete Netze
  // (frische Generatorlaeufe) erhalten vollstaendige Garagen-Specs.
  const existingRoads = typeof network.getAllRoads === 'function' ? network.getAllRoads() : []
  const legacySpecFree = anchorInfo
    ? !roadHasCrossSectionSpec(anchorInfo.road)
    : existingRoads.length > 0 && existingRoads.some(road => !roadHasCrossSectionSpec(road))
  const writeSpecs = !legacySpecFree
  const right = rightOf(dir)
  const angle = Math.atan2(-dir.z, dir.x)

  const localToWorld = (u, v) => ({ x: origin.x + dir.x * u + right.x * v, z: origin.z + dir.z * u + right.z * v })
  const vecToWorld = (u, v) => ({ x: dir.x * u + right.x * v, z: dir.z * u + right.z * v })

  const warnings = []
  const layerElev = new Map()
  for (const layer of levels) layerElev.set(layer, computeElevation(layer, options))

  // Strassen-/Spurknoten anlegen.
  const createdNodes = []
  const addNode = (suffix, x, z, layer, kindName = 'end') => {
    const nodeId = 'pk-' + id + '-' + suffix
    if (network.getNode(nodeId)) throw new Error('Parkhausgenerator: Knoten-ID bereits vergeben: ' + nodeId)
    const node = network.addNode({ id: nodeId, x, z, layer, kind: kindName })
    createdNodes.push(nodeId)
    return node
  }

  let forecourtNode = null
  let connector = null
  let pinLocal = { u: 0, v: 1.25 }
  let poutLocal = { u: 0, v: -1.25 }
  let connectorForwardLanes = []
  let connectorReverseLanes = []

  if (options.anchor && options.anchor.nodeId) {
    const { node, road } = anchorInfo
    // Vorplatz-Knoten und Verbindungsstrasse mit identischem Querschnitt.
    const fPoint = { x: node.x + dir.x * connectorLength, z: node.z + dir.z * connectorLength }
    origin = { x: fPoint.x, z: fPoint.z }
    forecourtNode = addNode('forecourt', fPoint.x, fPoint.z, 0, 'junction')
    const cLaneCount = road.laneCount
    const cWidth = road.width
    const connectorId = 'pk-' + id + '-connector'
    network.addRoad({ garageId: id,
      id: connectorId,
      name: (options.name || 'Parkhaus') + ' Zufahrt',
      start: { x: node.x, z: node.z },
      end: { x: fPoint.x, z: fPoint.z },
      startNodeId: node.id,
      endNodeId: forecourtNode.id,
      type: road.type,
      laneCount: cLaneCount,
      width: cWidth,
      speedLimit: Math.min(30, speedLimit),
      oneWay: false,
      layer: 0,
      ...(writeSpecs ? { crossSectionSpec: buildConnectorCrossSectionSpec(road, cWidth, cLaneCount) } : {}),
    })
    const connectorRoad = network.getRoad(connectorId)
    const anchorLanes = road.laneIds.map(lid => network.getLane(lid)).filter(Boolean)
    const anchorForward = anchorLanes.filter(l => l.travel === 'forward')
    const anchorReverse = anchorLanes.filter(l => l.travel === 'reverse')
    const connForward = connectorRoad.laneIds.map(lid => network.getLane(lid)).filter(l => l && l.travel === 'forward')
    const connReverse = connectorRoad.laneIds.map(lid => network.getLane(lid)).filter(l => l && l.travel === 'reverse')
    // Spuren paarweise in Fahrtrichtung verbinden (gleiche Breite/Spurzahl).
    for (let i = 0; i < Math.min(anchorForward.length, connForward.length); i++) {
      network.addConnection({
        id: 'pk-' + id + '-link-in-' + i,
        fromLaneId: anchorForward[i].id,
        toLaneId: connForward[i].id,
        kind: 'successor',
        maneuver: 'straight',
      })
    }
    for (let i = 0; i < Math.min(anchorReverse.length, connReverse.length); i++) {
      network.addConnection({
        id: 'pk-' + id + '-link-out-' + i,
        fromLaneId: connReverse[i].id,
        toLaneId: anchorReverse[i].id,
        kind: 'successor',
        maneuver: 'straight',
      })
    }
    connectorForwardLanes = connForward.map(l => l.id)
    connectorReverseLanes = connReverse.map(l => l.id)
    connector = {
      roadId: connectorId,
      fromNodeId: node.id,
      forecourtNodeId: forecourtNode.id,
      forwardLaneIds: connectorForwardLanes,
      reverseLaneIds: connectorReverseLanes,
      anchorForwardLaneIds: anchorForward.map(l => l.id),
      anchorReverseLaneIds: anchorReverse.map(l => l.id),
      laneWidth: cWidth / cLaneCount,
    }
    // Ein-/Ausfahrtspunkte liegen auf den Spurenden des Vorplatzes.
    const anyF = connForward[0]
    const anyR = connReverse[0]
    if (anyF) {
      pinLocal = { u: 0, v: ((anyF.start.x - fPoint.x) * right.x + (anyF.start.z - fPoint.z) * right.z) }
    }
    if (anyR) {
      poutLocal = { u: 0, v: ((anyR.start.x - fPoint.x) * right.x + (anyR.start.z - fPoint.z) * right.z) }
    }
  } else {
    pinLocal = { u: 0, v: laneWidth / 2 + 0.1 }
    poutLocal = { u: 0, v: -(laneWidth / 2 + 0.1) }
  }

  // --- Geometrie der Aisle-Schleife ---------------------------------------
  // Lokale Koordinaten: u = Ausfahrtrichtung, v = rechts davon.
  const cornersLocal = {
    p0: { u: approach, v: depth / 2 },          // nahe/rechts
    p1: { u: approach, v: -depth / 2 },         // nahe/links (Rampenstart)
    p2: { u: approach + width, v: -depth / 2 }, // fern/links (Rampenende)
    p3: { u: approach + width, v: depth / 2 },  // fern/rechts
  }
  const cornerNames = ['p0', 'p1', 'p2', 'p3']
  const dirLocal = {
    e0: { u: 0, v: -1 },
    e1: { u: 1, v: 0 },
    e2: { u: 0, v: 1 },
    e3: { u: -1, v: 0 },
  }
  const edgeDefs = [
    { key: 'e0', from: 'p0', to: 'p1' },
    { key: 'e1', from: 'p1', to: 'p2' },
    { key: 'e2', from: 'p2', to: 'p3' },
    { key: 'e3', from: 'p3', to: 'p0' },
  ]
  const cornersWorld = {}
  for (const name of cornerNames) cornersWorld[name] = localToWorld(cornersLocal[name].u, cornersLocal[name].v)
  const centerLocal = { u: approach + width / 2, v: 0 }
  const centerWorld = localToWorld(centerLocal.u, centerLocal.v)
  const shellMargin = laneWidth / 2 + bayDepth + 0.6
  // Rampenkopien schwenken weiter nach aussen (-v); die Bodenplatte muss sie
  // vollstaendig enthalten, damit Darstellung und Kollisionsflaeche passen.
  const groundPresent = levels.includes(0)
  const rampPairsNeeded = groundPresent ? Math.max(1, levels.length - 1) : levels.length
  const rampPairsRequested = options.rampCount === null || options.rampCount === undefined
    ? rampPairsNeeded
    : Math.max(1, Math.round(Number(options.rampCount)))
  const maxCopiesPerTransition = rampPairsRequested > rampPairsNeeded
    ? Math.ceil(rampPairsRequested / rampPairsNeeded)
    : 1
  const maxBaseShift = (maxCopiesPerTransition - 1) * (laneWidth + 1.0)
  const rampSideExtra = maxBaseShift + laneWidth * 1.2
  const slabCornersLocal = [
    { u: approach - shellMargin, v: depth / 2 + shellMargin },
    { u: approach - shellMargin, v: -depth / 2 - shellMargin - rampSideExtra },
    { u: approach + width + shellMargin, v: -depth / 2 - shellMargin - rampSideExtra },
    { u: approach + width + shellMargin, v: depth / 2 + shellMargin },
  ]
  const footprintLocal = slabCornersLocal
  const footprintWorld = footprintLocal.map(p => localToWorld(p.u, p.v))
  const footprintBounds = boundsOf(footprintWorld)

  const levelData = []
  const garages = []
  const spots = []
  const ramps = []
  const structures = []
  const collisionAreas = []
  const structuresById = []

  const isUndergroundKind = kind === 'undergroundGarage'
  const roadTypeForLevel = layer => (isUndergroundKind || layer < 0 ? 'underground' : 'parking')
  const baseSpeed = speedLimit

  // --- Aisle-Schleifen je Ebene --------------------------------------------
  for (const layer of levels) {
    const y = layerElev.get(layer)
    const nodes = {}
    for (const name of cornerNames) {
      const w = cornersWorld[name]
      nodes[name] = addNode('L' + layer + '-' + name, w.x, w.z, layer, 'junction').id
    }
    const lanes = {}
    const roadIds = {}
    for (const def of edgeDefs) {
      const fromW = cornersWorld[def.from]
      const toW = cornersWorld[def.to]
      const roadId = 'pk-' + id + '-L' + layer + '-' + def.key
      network.addRoad({ garageId: id,
        id: roadId,
        name: (options.name || (isUndergroundKind ? 'Tiefgarage' : 'Parkhaus')) + ' ' + levelLabel(layer) + ' ' + def.key.toUpperCase(),
        start: { x: fromW.x, z: fromW.z },
        end: { x: toW.x, z: toW.z },
        startNodeId: nodes[def.from],
        endNodeId: nodes[def.to],
        type: roadTypeForLevel(layer),
        laneCount: 1,
        width: laneWidth,
        speedLimit: baseSpeed,
        oneWay: true,
        layer,
        ...(writeSpecs ? { crossSectionSpec: buildGarageCrossSectionSpec(laneWidth, 1, true) } : {}),
      })
      const laneId = roadId + ':f0'
      const lane = network.getLane(laneId)
      lane.setElevation(y, y)
      lanes[def.key] = laneId
      roadIds[def.key] = roadId
    }
    // Successor-Verbindungen an den vier Ecken (geschlossene Schleife).
    for (let i = 0; i < edgeDefs.length; i++) {
      const aKey = edgeDefs[i].key
      const bKey = edgeDefs[(i + 1) % edgeDefs.length].key
      network.addConnection({
        id: 'pk-' + id + '-L' + layer + '-' + aKey + '-' + bKey,
        fromLaneId: lanes[aKey],
        toLaneId: lanes[bKey],
        kind: 'successor',
        maneuver: 'straight',
      })
    }
    levelData.push({
      layer,
      elevation: y,
      label: levelLabel(layer),
      nodes,
      nodeIds: { ...nodes },
      lanes,
      roadIds,
      cornerPoints: { ...cornersWorld },
      localPoints: { ...cornersLocal },
      spotIds: [],
      lighting: null,
      slab: null,
    })
  }
  const levelByLayer = new Map(levelData.map(l => [l.layer, l]))
  const hasGround = levels.includes(0)
  const groundLevel = hasGround ? levelByLayer.get(0) : null
  const surfaceLevel = levels[levels.length - 1]

  // --- Ein-/Ausfahrten ------------------------------------------------------
  const entrances = []
  const exits = []
  const entranceCount = Math.max(1, Math.min(3, Math.round(Number(options.entranceCount) || 1)))
  const exitCount = Math.max(1, Math.min(3, Math.round(Number(options.exitCount) || 1)))
  const pInW = localToWorld(pinLocal.u, pinLocal.v)
  const pOutW = localToWorld(poutLocal.u, poutLocal.v)

  if (hasGround) {
    const gl = groundLevel
    const e0StartW = cornersWorld.p0
    // Flache Einfahrten vom Vorplatz zum Schleifenbeginn P0.
    for (let k = 0; k < entranceCount; k++) {
      const off = (k - (entranceCount - 1) / 2) * 0.35
      const start = { x: pInW.x + right.x * off, z: pInW.z + right.z * off }
      const end = { x: e0StartW.x, z: e0StartW.z }
      if (Math.hypot(start.x - end.x, start.z - end.z) < 1) throw new Error('Parkhausgenerator: Einfahrt zu kurz (Groesse erhoehen)')
      const startNode = addNode('entry' + k + '-start', start.x, start.z, 0, 'end')
      const endNode = addNode('entry' + k + '-end', end.x, end.z, 0, 'end')
      const roadId = 'pk-' + id + '-entry' + k
      network.addRoad({ garageId: id,
        id: roadId,
        name: 'Einfahrt ' + levelLabel(0),
        start, end,
        startNodeId: startNode.id,
        endNodeId: endNode.id,
        type: 'access',
        laneCount: 1,
        width: entranceWidth,
        speedLimit: Math.min(baseSpeed, 20),
        oneWay: true,
        layer: 0,
        ...(writeSpecs ? { crossSectionSpec: buildGarageCrossSectionSpec(entranceWidth, 1, true) } : {}),
      })
      const lane = network.getLane(roadId + ':f0')
      lane.setGeometry(start, end) // gerade Einfahrt, exakte Endpunkte
      lane.setElevation(layerElev.get(0), layerElev.get(0))
      const fwd = connectorForwardLanes[k % connectorForwardLanes.length]
      if (fwd) {
        network.addConnection({
          id: 'pk-' + id + '-entry' + k + '-in',
          fromLaneId: fwd,
          toLaneId: lane.id,
          kind: 'successor',
          maneuver: 'straight',
        })
      }
      network.addConnection({
        id: 'pk-' + id + '-entry' + k + '-loop',
        fromLaneId: lane.id,
        toLaneId: gl.lanes.e0,
        kind: 'successor',
        maneuver: 'straight',
      })
      entrances.push({
        id: 'entry-' + k,
        garageId: id,
        laneId: lane.id,
        roadId,
        layer: 0,
        start: { ...start },
        end: { ...end },
        toLaneId: gl.lanes.e0,
        kind: 'surfaceFlat',
      })
    }
    // Flache Ausfahrten von P0 (Schleifenende E3) zum Vorplatz.
    for (let k = 0; k < exitCount; k++) {
      const off = (k - (exitCount - 1) / 2) * 0.35
      const start = { x: e0StartW.x, z: e0StartW.z }
      const end = { x: pOutW.x + right.x * off, z: pOutW.z + right.z * off }
      if (Math.hypot(start.x - end.x, start.z - end.z) < 1) throw new Error('Parkhausgenerator: Ausfahrt zu kurz (Groesse erhoehen)')
      const startNode = addNode('exit' + k + '-start', start.x, start.z, 0, 'end')
      const endNode = addNode('exit' + k + '-end', end.x, end.z, 0, 'end')
      const roadId = 'pk-' + id + '-exit' + k
      network.addRoad({ garageId: id,
        id: roadId,
        name: 'Ausfahrt ' + levelLabel(0),
        start, end,
        startNodeId: startNode.id,
        endNodeId: endNode.id,
        type: 'access',
        laneCount: 1,
        width: entranceWidth,
        speedLimit: Math.min(baseSpeed, 20),
        oneWay: true,
        layer: 0,
        ...(writeSpecs ? { crossSectionSpec: buildGarageCrossSectionSpec(entranceWidth, 1, true) } : {}),
      })
      const lane = network.getLane(roadId + ':f0')
      lane.setGeometry(start, end)
      lane.setElevation(layerElev.get(0), layerElev.get(0))
      network.addConnection({
        id: 'pk-' + id + '-exit' + k + '-loop',
        fromLaneId: gl.lanes.e3,
        toLaneId: lane.id,
        kind: 'successor',
        maneuver: 'straight',
      })
      const rev = connectorReverseLanes[k % connectorReverseLanes.length]
      if (rev) {
        network.addConnection({
          id: 'pk-' + id + '-exit' + k + '-out',
          fromLaneId: lane.id,
          toLaneId: rev,
          kind: 'successor',
          maneuver: 'straight',
        })
      }
      exits.push({
        id: 'exit-' + k,
        garageId: id,
        laneId: lane.id,
        roadId,
        layer: 0,
        start: { ...start },
        end: { ...end },
        fromLaneId: gl.lanes.e3,
        kind: 'surfaceFlat',
      })
    }
  }

  // --- Rampen -----------------------------------------------------------------
  const rampMaxSlope = Math.min(0.15, Number(options.rampMaxSlope) || GARAGE_DEFAULTS.rampMaxSlope)
  const addRampPair = (fromLayer, toLayer, mode, copyIndex = 0, shiftIndex = copyIndex) => {
    // mode 'interior': Aisle-Schleife fromLayer -> toLayer (toLayer = fromLayer + 1)
    // mode 'access':   Erdgeschoss 0 -> oberste Untergeschossebene (Einfahrt/Ausfahrt)
    const lower = mode === 'interior' ? fromLayer : toLayer // tiefer gelegene Schleifenebene
    const upper = mode === 'interior' ? toLayer : fromLayer // hoehere Schleifenebene (bei access: 0 = Oberflaeche)
    const lowerLevel = levelByLayer.get(lower)
    const upperLevel = levelByLayer.get(upper)
    if (!lowerLevel) throw new Error('Parkhausgenerator: Rampe ohne Zielebene ' + lower)
    const yLower = layerElev.get(lower)
    const yUpper = mode === 'interior' ? layerElev.get(upper) : 0
    const baseShift = shiftIndex * (laneWidth + 1.0)
    const upBulge = { x: -right.x * (laneWidth * 0.45 + baseShift), z: -right.z * (laneWidth * 0.45 + baseShift) }
    const downBulge = { x: -right.x * (laneWidth * 2.05 + baseShift), z: -right.z * (laneWidth * 2.05 + baseShift) }
    // Richtungen in Weltkoordinaten
    const dirU = { x: dir.x, z: dir.z }
    const dirV = { x: right.x, z: right.z }
    if (mode === 'interior') {
      const p1W = lowerLevel.cornerPoints.p1
      const p2W = upperLevel.cornerPoints.p2
      // Aufwaerts: untere P1 -> obere P2
      const upStart = { ...p1W }
      const upEnd = { ...p2W }
      const pathUp = fitRampCurve({
        start: upStart, end: upEnd, startDir: dirU, endDir: dirV,
        rise: yUpper - yLower, maxSlope: rampMaxSlope,
        minHandle: 7, maxHandle: 46, steps: 12, bulgeDir: { x: -right.x, z: -right.z }, bulge: laneWidth * 0.45 + baseShift,
      })
      const upRoadId = 'pk-' + id + '-ramp-' + lower + '-' + upper + '-up' + copyIndex
      const upStartNode = addNode('ramp-' + lower + '-' + upper + '-up' + copyIndex + '-s', upStart.x, upStart.z, lower, 'end')
      const upEndNode = addNode('ramp-' + lower + '-' + upper + '-up' + copyIndex + '-e', upEnd.x, upEnd.z, lower, 'end')
      network.addRoad({ garageId: id,
        id: upRoadId, name: 'Rampe ' + levelLabel(lower) + ' -> ' + levelLabel(upper),
        start: upStart, end: upEnd, startNodeId: upStartNode.id, endNodeId: upEndNode.id,
        type: 'ramp', laneCount: 1, width: laneWidth, speedLimit: Math.min(baseSpeed, 20), oneWay: true, layer: lower,
        ...(writeSpecs ? { crossSectionSpec: buildGarageCrossSectionSpec(laneWidth, 1, true) } : {}),
      })
      const upLane = network.getLane(upRoadId + ':f0')
      upLane.setGeometry(upStart, upEnd, pathUp.polyline)
      upLane.setElevation(yLower, yUpper)
      network.addConnection({
        id: 'pk-' + id + '-ramp-' + lower + '-' + upper + '-up' + copyIndex + '-from-loop',
        fromLaneId: lowerLevel.lanes.e0, toLaneId: upLane.id, kind: 'successor', maneuver: 'straight',
      })
      const upLink = network.addLayerConnection(upLane.id, upperLevel.lanes.e2, {
        id: 'pk-' + id + '-ramp-' + lower + '-' + upper + '-up' + copyIndex + '-link',
      })
      // Abwaerts: obere P1 -> untere P2
      const downStart = { ...upperLevel.cornerPoints.p1 }
      const downEnd = { ...p2W }
      const pathDown = fitRampCurve({
        start: downStart, end: downEnd, startDir: dirU, endDir: dirV,
        rise: yLower - yUpper, maxSlope: rampMaxSlope,
        minHandle: 7, maxHandle: 46, steps: 12, bulgeDir: { x: -right.x, z: -right.z }, bulge: laneWidth * 2.05 + baseShift,
      })
      const downRoadId = 'pk-' + id + '-ramp-' + upper + '-' + lower + '-down' + copyIndex
      const downStartNode = addNode('ramp-' + upper + '-' + lower + '-down' + copyIndex + '-s', downStart.x, downStart.z, upper, 'end')
      const downEndNode = addNode('ramp-' + upper + '-' + lower + '-down' + copyIndex + '-e', downEnd.x, downEnd.z, upper, 'end')
      network.addRoad({ garageId: id,
        id: downRoadId, name: 'Rampe ' + levelLabel(upper) + ' -> ' + levelLabel(lower),
        start: downStart, end: downEnd, startNodeId: downStartNode.id, endNodeId: downEndNode.id,
        type: 'ramp', laneCount: 1, width: laneWidth, speedLimit: Math.min(baseSpeed, 20), oneWay: true, layer: upper,
        ...(writeSpecs ? { crossSectionSpec: buildGarageCrossSectionSpec(laneWidth, 1, true) } : {}),
      })
      const downLane = network.getLane(downRoadId + ':f0')
      downLane.setGeometry(downStart, downEnd, pathDown.polyline)
      downLane.setElevation(yUpper, yLower)
      network.addConnection({
        id: 'pk-' + id + '-ramp-' + upper + '-' + lower + '-down' + copyIndex + '-from-loop',
        fromLaneId: upperLevel.lanes.e0, toLaneId: downLane.id, kind: 'successor', maneuver: 'straight',
      })
      const downLink = network.addLayerConnection(downLane.id, lowerLevel.lanes.e2, {
        id: 'pk-' + id + '-ramp-' + upper + '-' + lower + '-down' + copyIndex + '-link',
      })
      const baseMetrics = { length: upLane.length, rise: yUpper - yLower, slope: upLane.slope }
      const baseDownMetrics = { length: downLane.length, rise: yLower - yUpper, slope: downLane.slope }
      const rampId = 'pk-' + id + '-ramp-' + lower + '-' + upper + '-' + copyIndex
      const areaUp = {
        id: rampId + '-area',
        kind: 'ramp',
        garageId: id,
        rampId,
        layer: lower,
        fromLayer: lower,
        toLayer: upper,
        direction: 'up',
        laneId: upLane.id,
        connectionId: upLink.id,
        width: laneWidth,
        startY: yLower,
        endY: yUpper,
        minY: Math.min(yLower, yUpper) - 0.2,
        maxY: Math.max(yLower, yUpper) + 0.3,
        slope: upLane.slope,
        polyline: upLane.polyline.map(p => ({ x: p.x, z: p.z })),
        start: { ...upStart },
        end: { ...upEnd },
        bounds: boundsOf(pathUp.polyline),
      }
      const areaDown = {
        id: rampId + '-down-area',
        kind: 'ramp',
        garageId: id,
        rampId: rampId + '-down',
        layer: upper,
        fromLayer: upper,
        toLayer: lower,
        direction: 'down',
        laneId: downLane.id,
        connectionId: downLink.id,
        width: laneWidth,
        startY: yUpper,
        endY: yLower,
        minY: Math.min(yLower, yUpper) - 0.2,
        maxY: Math.max(yLower, yUpper) + 0.3,
        slope: downLane.slope,
        polyline: downLane.polyline.map(p => ({ x: p.x, z: p.z })),
        start: { ...downStart },
        end: { ...downEnd },
        bounds: boundsOf(pathDown.polyline),
      }
      collisionAreas.push(areaUp, areaDown)
      const record = {
        id: rampId,
        garageId: id,
        kind: 'ramp',
        mode: 'interior',
        rampIndex: ramps.length,
        fromLayer: lower,
        toLayer: upper,
        upLaneId: upLane.id,
        downLaneId: downLane.id,
        upRoadId,
        downRoadId,
        width: laneWidth,
        length: upLane.length,
        downLength: downLane.length,
        rise: yUpper - yLower,
        slope: upLane.slope,
        downSlope: downLane.slope,
        direction: { up: levelLabel(lower) + ' -> ' + levelLabel(upper), down: levelLabel(upper) + ' -> ' + levelLabel(lower) },
        polyline: upLane.polyline.map(p => ({ ...p })),
        downPolyline: downLane.polyline.map(p => ({ ...p })),
        start: { ...upStart },
        end: { ...upEnd },
        layerConnectionIds: [upLink.id, downLink.id],
        collisionAreaIds: [areaUp.id, areaDown.id],
        copies: copyIndex,
        tooSteep: !!(pathUp.tooSteep || pathDown.tooSteep),
      }
      if (record.tooSteep) warnings.push('Rampe ' + rampId + ' ist steiler als ' + Math.round(rampMaxSlope * 100) + '% (Geometrie zu kurz).')
      ramps.push(record)
      structures.push({ id: 'pk-' + id + '-struct-' + rampId + '-up', kind: 'ramp', garageId: id, rampId, direction: 'up', fromLayer: lower, toLayer: upper, layer: lower, width: laneWidth, points: upLane.polyline.map((p, i) => ({ x: p.x, y: yLower + (yUpper - yLower) * (i / Math.max(1, upLane.polyline.length - 1)), z: p.z })) })
      structures.push({ id: 'pk-' + id + '-struct-' + rampId + '-down', kind: 'ramp', garageId: id, rampId: rampId + '-down', direction: 'down', fromLayer: upper, toLayer: lower, layer: upper, width: laneWidth, points: downLane.polyline.map((p, i) => ({ x: p.x, y: yUpper + (yLower - yUpper) * (i / Math.max(1, downLane.polyline.length - 1)), z: p.z })) })
      return record
    }
    // --- Zugangsrampen fuer reine Tiefgaragen (Oberflaeche 0 <-> oberste UG-Ebene) ---
    const topLevel = lowerLevel
    const p0W = topLevel.cornerPoints.p0
    // Einfahrtsrampe: Vorplatz -> untere P0 (Ende Richtung E0 = -v)
    const entryStart = { x: pInW.x, z: pInW.z }
    const entryEnd = { ...p0W }
    const entryPath = fitRampCurve({
      start: entryStart, end: entryEnd, startDir: dirU, endDir: { x: -dirV.x, z: -dirV.z },
      rise: yLower - 0, maxSlope: rampMaxSlope,
      minHandle: 8, maxHandle: 46, steps: 12,
      bulgeDir: { x: right.x, z: right.z }, bulge: copyIndex * 2.2,
    })
    const entryRoadId = 'pk-' + id + '-access-ramp-entry' + copyIndex
    const esNode = addNode('access-entry' + copyIndex + '-s', entryStart.x, entryStart.z, 0, 'end')
    const eeNode = addNode('access-entry' + copyIndex + '-e', entryEnd.x, entryEnd.z, 0, 'end')
    network.addRoad({ garageId: id,
      id: entryRoadId, name: 'Einfahrtsrampe Tiefgarage',
      start: entryStart, end: entryEnd, startNodeId: esNode.id, endNodeId: eeNode.id,
      type: 'ramp', laneCount: 1, width: laneWidth, speedLimit: Math.min(baseSpeed, 15), oneWay: true, layer: 0,
      ...(writeSpecs ? { crossSectionSpec: buildGarageCrossSectionSpec(laneWidth, 1, true) } : {}),
    })
    const entryLane = network.getLane(entryRoadId + ':f0')
    entryLane.setGeometry(entryStart, entryEnd, entryPath.polyline)
    entryLane.setElevation(0, yLower)
    const fwd = connectorForwardLanes[copyIndex % Math.max(1, connectorForwardLanes.length)]
    if (fwd) {
      network.addConnection({
        id: 'pk-' + id + '-access-entry' + copyIndex + '-in',
        fromLaneId: fwd, toLaneId: entryLane.id, kind: 'successor', maneuver: 'straight',
      })
    }
    const entryLink = network.addLayerConnection(entryLane.id, topLevel.lanes.e0, {
      id: 'pk-' + id + '-access-entry' + copyIndex + '-link',
    })
    entrances.push({
      id: 'access-entry-' + copyIndex,
      garageId: id,
      laneId: entryLane.id,
      roadId: entryRoadId,
      layer: 0,
      fromLayer: 0,
      toLayer: lower,
      toLaneId: topLevel.lanes.e0,
      connectionId: entryLink.id,
      start: { ...entryStart },
      end: { ...entryEnd },
      kind: 'accessRamp',
      slope: entryLane.slope,
      polyline: entryLane.polyline.map(p => ({ ...p })),
    })
    // Ausfahrtsrampe: hintere rechte Ecke P3 -> Vorplatz (Abfahrt von der
    // Schleife E2 in -u-Richtung). Der getrennte Startpunkt verhindert, dass
    // Ein- und Ausfahrtsrampe am gemeinsamen Knoten P0 kollidieren, wenn
    // gleichzeitig ein- und ausgefahren wird.
    const exitStart = { ...cornersWorld.p3 }
    const exitEnd = { x: pOutW.x, z: pOutW.z }
    const exitPath = fitRampCurve({
      start: exitStart, end: exitEnd, startDir: { x: -dirU.x, z: -dirU.z }, endDir: { x: -dirU.x, z: -dirU.z },
      rise: 0 - yLower, maxSlope: rampMaxSlope,
      minHandle: 8, maxHandle: 52, steps: 12,
      bulgeDir: { x: -right.x, z: -right.z }, bulge: copyIndex * 2.2,
    })
    const exitRoadId = 'pk-' + id + '-access-ramp-exit' + copyIndex
    const xsNode = addNode('access-exit' + copyIndex + '-s', exitStart.x, exitStart.z, lower, 'end')
    const xeNode = addNode('access-exit' + copyIndex + '-e', exitEnd.x, exitEnd.z, lower, 'end')
    network.addRoad({ garageId: id,
      id: exitRoadId, name: 'Ausfahrtsrampe Tiefgarage',
      start: exitStart, end: exitEnd, startNodeId: xsNode.id, endNodeId: xeNode.id,
      type: 'ramp', laneCount: 1, width: laneWidth, speedLimit: Math.min(baseSpeed, 15), oneWay: true, layer: lower,
      ...(writeSpecs ? { crossSectionSpec: buildGarageCrossSectionSpec(laneWidth, 1, true) } : {}),
    })
    const exitLane = network.getLane(exitRoadId + ':f0')
    exitLane.setGeometry(exitStart, exitEnd, exitPath.polyline)
    exitLane.setElevation(yLower, 0)
    network.addConnection({
      id: 'pk-' + id + '-access-exit' + copyIndex + '-from-loop',
      fromLaneId: topLevel.lanes.e2, toLaneId: exitLane.id, kind: 'successor', maneuver: 'straight',
    })
    let exitLink = null
    let surfaceExitLaneId = null
    const rev = connectorReverseLanes[copyIndex % Math.max(1, connectorReverseLanes.length)]
    if (rev) {
      exitLink = network.addLayerConnection(exitLane.id, rev, {
        id: 'pk-' + id + '-access-exit' + copyIndex + '-link',
      })
    } else {
      // Freistehende Tiefgarage: kurze oberirdische Ausfahrtsspur als Ziel.
      const sNode = addNode('access-exit' + copyIndex + '-surface-s', exitEnd.x, exitEnd.z, 0, 'end')
      const endW = localToWorld(-6, poutLocal.v)
      const sEnd = addNode('access-exit' + copyIndex + '-surface-e', endW.x, endW.z, 0, 'end')
      const stubRoadId = 'pk-' + id + '-exit-stub' + copyIndex
      network.addRoad({ garageId: id,
        id: stubRoadId, name: 'Ausfahrt Oberflaeche',
        start: { x: exitEnd.x, z: exitEnd.z }, end: endW,
        startNodeId: sNode.id, endNodeId: sEnd.id,
        type: 'access', laneCount: 1, width: laneWidth, speedLimit: 20, oneWay: true, layer: 0,
        ...(writeSpecs ? { crossSectionSpec: buildGarageCrossSectionSpec(laneWidth, 1, true) } : {}),
      })
      const stubLane = network.getLane(stubRoadId + ':f0')
      stubLane.setElevation(0, 0)
      surfaceExitLaneId = stubLane.id
      exitLink = network.addLayerConnection(exitLane.id, stubLane.id, {
        id: 'pk-' + id + '-access-exit' + copyIndex + '-link',
      })
    }
    exits.push({
      id: 'access-exit-' + copyIndex,
      garageId: id,
      laneId: exitLane.id,
      roadId: exitRoadId,
      layer: lower,
      fromLayer: lower,
      toLayer: 0,
      fromLaneId: topLevel.lanes.e2,
      connectionId: exitLink.id,
      toLaneId: rev || surfaceExitLaneId,
      start: { ...exitStart },
      end: { ...exitEnd },
      kind: 'accessRamp',
      slope: exitLane.slope,
      polyline: exitLane.polyline.map(p => ({ ...p })),
    })
    const rampId = 'pk-' + id + '-access-ramp-' + copyIndex
    const areaEntry = {
      id: rampId + '-entry-area', kind: 'ramp', garageId: id, rampId, layer: 0, fromLayer: 0, toLayer: lower,
      direction: 'down', laneId: entryLane.id, connectionId: entryLink.id, width: laneWidth,
      startY: 0, endY: yLower, minY: Math.min(0, yLower) - 0.2, maxY: Math.max(0, yLower) + 0.3,
      slope: entryLane.slope, polyline: entryLane.polyline.map(p => ({ x: p.x, z: p.z })),
      start: { ...entryStart }, end: { ...entryEnd }, bounds: boundsOf(entryPath.polyline),
    }
    const areaExit = {
      id: rampId + '-exit-area', kind: 'ramp', garageId: id, rampId: rampId + '-exit', layer: lower, fromLayer: lower, toLayer: 0,
      direction: 'up', laneId: exitLane.id, connectionId: exitLink.id, width: laneWidth,
      startY: yLower, endY: 0, minY: Math.min(0, yLower) - 0.2, maxY: Math.max(0, yLower) + 0.3,
      slope: exitLane.slope, polyline: exitLane.polyline.map(p => ({ x: p.x, z: p.z })),
      start: { ...exitStart }, end: { ...exitEnd }, bounds: boundsOf(exitPath.polyline),
    }
    collisionAreas.push(areaEntry, areaExit)
    const record = {
      id: rampId, garageId: id, kind: 'ramp', mode: 'access', rampIndex: ramps.length,
      fromLayer: 0, toLayer: lower, upLaneId: exitLane.id, downLaneId: entryLane.id,
      entryLaneId: entryLane.id, exitLaneId: exitLane.id,
      entryRoadId, exitRoadId,
      width: laneWidth, length: entryLane.length, exitLength: exitLane.length,
      rise: yLower, slope: entryLane.slope, exitSlope: exitLane.slope,
      direction: { down: levelLabel(0) + ' -> ' + levelLabel(lower), up: levelLabel(lower) + ' -> ' + levelLabel(0) },
      polyline: entryLane.polyline.map(p => ({ ...p })), exitPolyline: exitLane.polyline.map(p => ({ ...p })),
      start: { ...entryStart }, end: { ...entryEnd },
      layerConnectionIds: [entryLink.id, exitLink.id], collisionAreaIds: [areaEntry.id, areaExit.id],
      copies: copyIndex, tooSteep: !!(entryPath.tooSteep || exitPath.tooSteep),
      groundEntryLaneId: fwd || null,
    }
    if (record.tooSteep) warnings.push('Zugangsrampe ' + rampId + ' ist steiler als ' + Math.round(rampMaxSlope * 100) + '% (Geometrie zu kurz).')
    ramps.push(record)
    structures.push({ id: 'pk-' + id + '-struct-' + rampId + '-entry', kind: 'ramp', garageId: id, rampId, direction: 'down', fromLayer: 0, toLayer: lower, layer: 0, width: laneWidth, points: entryLane.polyline.map((p, i) => ({ x: p.x, y: yLower * (i / Math.max(1, entryLane.polyline.length - 1)), z: p.z })) })
    structures.push({ id: 'pk-' + id + '-struct-' + rampId + '-exit', kind: 'ramp', garageId: id, rampId: rampId + '-exit', direction: 'up', fromLayer: lower, toLayer: 0, layer: lower, width: laneWidth, points: exitLane.polyline.map((p, i) => ({ x: p.x, y: yLower + (0 - yLower) * (i / Math.max(1, exitLane.polyline.length - 1)), z: p.z })) })
    return record
  }

  // Erforderliche Rampenpaare: je benachbarter Schleifenebene eines, bei
  // fehlender Erdgeschossebene zusaetzlich ein Zugangsrampenpaar.
  const transitions = []
  if (hasGround) {
    for (let i = 0; i < levels.length - 1; i++) transitions.push({ mode: 'interior', from: levels[i], to: levels[i + 1] })
  } else {
    for (let i = 0; i < levels.length - 1; i++) transitions.push({ mode: 'interior', from: levels[i], to: levels[i + 1] })
    transitions.push({ mode: 'access', from: 0, to: surfaceLevel })
  }
  const requiredRampPairs = transitions.length
  let requestedRampPairs = options.rampCount === null || options.rampCount === undefined
    ? requiredRampPairs
    : Math.max(1, Math.round(Number(options.rampCount)))
  if (requestedRampPairs < requiredRampPairs) {
    warnings.push('rampCount ' + requestedRampPairs + ' reicht nicht fuer alle Ebenen; auf ' + requiredRampPairs + ' Rampen erhoeht.')
    requestedRampPairs = requiredRampPairs
  }
  const copiesPerTransition = transitions.map(() => 1)
  let extra = requestedRampPairs - requiredRampPairs
  let round = 0
  while (extra > 0) {
    copiesPerTransition[round % transitions.length]++
    extra--
    round++
  }
  for (let ti = 0; ti < transitions.length; ti++) {
    const tr = transitions[ti]
    const per = transitions.filter(t => t.mode === tr.mode).indexOf(tr)
    const copyOffset = transitions.slice(0, ti).filter(t => t.mode === tr.mode).length
    for (let c = 0; c < copiesPerTransition[ti]; c++) {
      // Kopien eines Uebergangs erhalten fortlaufende Buendel-Indizes.
      const allCopiesBefore = transitions.slice(0, ti).reduce((sum, t, idx) => sum + (t.mode === tr.mode ? copiesPerTransition[idx] : 0), 0)
      const copyIndex = allCopiesBefore + c
      addRampPair(tr.from, tr.to, tr.mode, copyIndex, c)
    }
  }

  // --- Parkplaetze ------------------------------------------------------------
  // Kandidaten gleichmaessig auf E0, E2 und E3 verteilen (E1 bleibt frei fuer Rampen).
  const spotEdgeCap = (len) => Math.max(0, Math.floor((len - 2 * bayMargin) / spotSpacing) + 1)
  const edgesForSpots = [
    { key: 'e0', length: depth, dirLocal: dirLocal.e0, outwardLocal: { u: -1, v: 0 } },
    { key: 'e2', length: depth, dirLocal: dirLocal.e2, outwardLocal: { u: 1, v: 0 } },
    { key: 'e3', length: width, dirLocal: dirLocal.e3, outwardLocal: { u: 0, v: 1 } },
  ]
  const totalCapacityPerLevel = edgesForSpots.reduce((sum, e) => sum + spotEdgeCap(e.length), 0)
  const totalCapacity = totalCapacityPerLevel * levels.length
  const requestedSpots = Math.max(0, Math.round(Number(options.parkingSpaces) || 0))
  const actualSpots = Math.min(requestedSpots, totalCapacity)
  if (actualSpots < requestedSpots) {
    warnings.push('Parkplatzanzahl auf ' + actualSpots + ' begrenzt (Flaeche bietet Platz fuer ' + totalCapacity + ').')
  }
  const perLevel = new Map(levels.map(l => [l, 0]))
  for (let i = 0; i < actualSpots; i++) perLevel.set(levels[i % levels.length], perLevel.get(levels[i % levels.length]) + 1)

  for (const level of levelData) {
    let remaining = perLevel.get(level.layer) || 0
    if (remaining <= 0) continue
    const candidates = []
    for (const edge of edgesForSpots) {
      const cap = spotEdgeCap(edge.length)
      for (let idx = 0; idx < cap; idx++) {
        const usable = edge.length - 2 * bayMargin
        const s = cap === 1 ? edge.length / 2 : bayMargin + (idx * usable) / (cap - 1)
        candidates.push({ edge, idx, cap, s })
      }
    }
    // Deterministisch reihum: E2 (fern), E3 (rechts), E0 (nah) gleichmaessig fuellen.
    const order = []
    const maxCap = Math.max(...edgesForSpots.map(e => spotEdgeCap(e.length)), 0)
    for (let pass = 0; pass < maxCap; pass++) {
      for (const key of ['e2', 'e3', 'e0']) {
        const c = candidates.find(cand => cand.edge.key === key && cand.idx === pass)
        if (c) order.push(c)
      }
    }
    for (const cand of order) {
      if (remaining <= 0) break
      const { edge, idx, cap, s } = cand
      const laneId = level.lanes[edge.key]
      const lane = network.getLane(laneId)
      const infoPoint = samplePointOnLane(lane, s)
      const shift = laneWidth / 2 + bayDepth / 2 + 0.15
      const outW = vecToWorld(edge.outwardLocal.u, edge.outwardLocal.v)
      const bayCenter = { x: infoPoint.x + outW.x * shift, z: infoPoint.z + outW.z * shift }
      const dirW = vecToWorld(edge.dirLocal.u, edge.dirLocal.v)
      const spotIndex = level.spotIds.length
      const spotId = 'pk-' + id + '-L' + level.layer + '-spot-' + String(spotIndex + 1).padStart(2, '0')
      const spot = {
        id: spotId,
        garageId: id,
        garageKind: kind,
        level: level.layer,
        levelLabel: level.label,
        layer: level.layer,
        x: bayCenter.x,
        z: bayCenter.z,
        y: level.elevation,
        laneId,
        lanePoint: { x: infoPoint.x, z: infoPoint.z },
        s,
        bayOffset: shift,
        angle: Math.atan2(dirW.x, dirW.z),
        heading: Math.atan2(dirW.x, dirW.z),
        width: bayWidth,
        length: bayLength,
        size: { width: bayWidth, length: bayLength, depth: bayDepth },
        status: 'free',
        occupied: false,
        reserved: false,
        reservedBy: null,
        occupiedBy: null,
        reservedAt: null,
      }
      spots.push(spot)
      level.spotIds.push(spotId)
      network.parking.spots.push(spot)
      remaining--
    }
  }

  // --- Beleuchtung, Struktur- und Kollisionsbereiche -------------------------
  const sortedLevels = [...levels].sort((a, b) => a - b)
  for (let li = 0; li < levelData.length; li++) {
    const level = levelData[li]
    const layer = level.layer
    const y = level.elevation
    const nextLayer = sortedLevels.find(l => l > layer)
    const nextY = nextLayer !== undefined ? layerElev.get(nextLayer) : y + (options.floorHeight ?? GARAGE_DEFAULTS.floorHeight)
    const ceilingY = nextY - 0.35
    const underground = layer < 0
    const isGroundGarage = hasGround && layer === 0
    const slabThickness = 0.3
    const footprint = footprintWorld.map(p => ({ x: p.x, z: p.z }))
    const bounds = { ...footprintBounds }
    const fixtures = []
    const fixtureCount = Math.max(2, Math.min(6, Math.round(width / 9)))
    for (let f = 0; f < fixtureCount; f++) {
      const u = approach + ((f + 0.5) * width) / fixtureCount
      const wp = localToWorld(u, 0)
      fixtures.push({ x: wp.x, y: ceilingY - 0.15, z: wp.z, intensity: underground ? 1.0 : 0.55, color: underground ? '#dbeafe' : '#fff7e6' })
    }
    level.lighting = {
      level: layer,
      underground,
      ambient: underground ? 0.62 : 0.9,
      ambientColor: underground ? '#9db8d9' : '#e8f1ff',
      fixtureColor: underground ? '#e0ecff' : '#fff4dd',
      fixtures,
    }
    level.slab = {
      id: 'pk-' + id + '-L' + layer + '-slab',
      kind: 'parkingLevel',
      garageId: id,
      layer,
      levelLabel: level.label,
      floorY: y,
      ceilingY,
      slabThickness,
      minY: y - slabThickness,
      maxY: ceilingY + (layer < sortedLevels[sortedLevels.length - 1] ? 0.3 : 0.05),
      footprint,
      bounds,
      laneCount: 4,
      spotCount: level.spotIds.length,
      lighting: level.lighting,
    }
    structures.push(level.slab)
    collisionAreas.push({
      id: 'pk-' + id + '-L' + layer + '-area',
      kind: 'parkingLevel',
      garageId: id,
      layer,
      floorY: y,
      ceilingY,
      minY: y - slabThickness,
      maxY: ceilingY,
      footprint: footprint.map(p => ({ ...p })),
      bounds: { ...bounds },
    })
    // Waende als flache Kollisionsbereiche je Seite (mit Ebenenzuordnung).
    const wallHeight = Math.max(2.2, ceilingY - y)
    for (let wi = 0; wi < 4; wi++) {
      const a = footprintWorld[wi]
      const b = footprintWorld[(wi + 1) % footprintWorld.length]
      collisionAreas.push({
        id: 'pk-' + id + '-L' + layer + '-wall' + wi,
        kind: 'wall',
        garageId: id,
        layer,
        minY: y,
        maxY: y + wallHeight,
        start: { x: a.x, z: a.z },
        end: { x: b.x, z: b.z },
        bounds: boundsOf([a, b]),
        thickness: 0.4,
      })
    }
  }
  // Dachstruktur (nur oberirdisches Parkhaus).
  let roof = null
  if (hasGround) {
    const topLayer = sortedLevels[sortedLevels.length - 1]
    const topY = layerElev.get(topLayer)
    const topCeil = topY + (options.floorHeight ?? GARAGE_DEFAULTS.floorHeight) + 0.2
    roof = {
      id: 'pk-' + id + '-roof',
      kind: 'garageRoof',
      garageId: id,
      layer: topLayer,
      y: topCeil,
      thickness: 0.35,
      footprint: footprintWorld.map(p => ({ x: p.x, z: p.z })),
      bounds: { ...footprintBounds },
    }
    structures.push(roof)
  } else {
    // Oberirdische Abdeckung der Tiefgarage (Bodenplatte).
    const topLayer = sortedLevels[sortedLevels.length - 1]
    const capY = layerElev.get(topLayer) + Math.abs(options.undergroundHeight ?? GARAGE_DEFAULTS.undergroundHeight) - 0.35
    roof = {
      id: 'pk-' + id + '-cap',
      kind: 'undergroundCap',
      garageId: id,
      layer: topLayer,
      y: capY,
      thickness: 0.35,
      footprint: footprintWorld.map(p => ({ x: p.x, z: p.z })),
      bounds: { ...footprintBounds },
    }
    structures.push(roof)
  }

  structuresById.push(...structures.map(s => s.id))
  const collisionAreaIds = collisionAreas.map(a => a.id)

  // Anbindung der Schleife an die Ein-/Ausfahrten ist bereits ueber Successors
  // und LayerTransitions erfolgt; Tiefgaragen-Zugangsrampen enden an E0/E3.

  const entranceIds = entrances.map(e => e.laneId)
  const exitIds = exits.map(e => e.laneId)
  const layerList = levels.map(layer => ({ layer, elevation: layerElev.get(layer), label: levelLabel(layer), ceilingY: levelByLayer.get(layer)?.slab?.ceilingY ?? null }))
  const garage = {
    id,
    kind,
    name: options.name || (isUndergroundKind ? 'Tiefgarage' : 'Parkhaus'),
    layer: hasGround ? 0 : surfaceLevel,
    levels: levels.slice(),
    levelInfo: layerList,
    levelData: levelData.map(l => ({
      layer: l.layer,
      label: l.label,
      elevation: l.elevation,
      lanes: { ...l.lanes },
      roadIds: { ...l.roadIds },
      nodes: { ...l.nodeIds },
      spotIds: [...l.spotIds],
      lighting: l.lighting,
      slabId: l.slab?.id || null,
    })),
    center: { x: centerWorld.x, z: centerWorld.z },
    width,
    depth,
    angle,
    direction: { ...dir },
    right: { ...right },
    footprint: footprintWorld.map(p => ({ x: p.x, z: p.z })),
    bounds: footprintBounds,
    connector,
    forecourtNodeId: forecourtNode?.id || null,
    entrances,
    exits,
    entranceLaneIds: entranceIds,
    exitLaneIds: exitIds,
    rampCount: ramps.length,
    ramps,
    spots: spots.filter(s => s.garageId === id), // spaeter ersetzt
    spotIds: levelData.flatMap(l => l.spotIds),
    parkingSpaces: actualSpots,
    requestedParkingSpaces: requestedSpots,
    requestedRampCount: requestedRampPairs,
    requiredRampPairs,
    capacity: totalCapacity,
    collisionAreas: collisionAreas.filter(a => a.garageId === id),
    collisionAreaIds,
    structures: structures.filter(s => s.garageId === id),
    structureIds: structuresById,
    warnings,
    createdAt: null,
  }
  garage.spots = garage.spotIds.map(sid => spots.find(s => s.id === sid)).filter(Boolean)
  garages.push(garage)
  network.parking.garages.push(garage)
  for (const r of ramps) network.parking.ramps.push(r)
  for (const s of structures) network.parking.structures.push(s)
  for (const a of collisionAreas) network.parking.collisionAreas.push(a)
  return garage
}

function samplePointOnLane(lane, s) {
  const pts = lane.polyline
  const total = lane.length
  const clamped = Math.max(0, Math.min(total, s))
  if (!pts || pts.length < 2) return { x: lane.start.x + (lane.end.x - lane.start.x) * (clamped / Math.max(1e-6, total)), z: lane.start.z + (lane.end.z - lane.start.z) * (clamped / Math.max(1e-6, total)) }
  let remaining = clamped
  for (let i = 0; i < pts.length - 1; i++) {
    const a = pts[i]
    const b = pts[i + 1]
    const seg = Math.hypot(b.x - a.x, b.z - a.z)
    if (remaining <= seg || i === pts.length - 2) {
      const t = seg > 1e-9 ? Math.max(0, Math.min(1, remaining / seg)) : 0
      return { x: a.x + (b.x - a.x) * t, z: a.z + (b.z - a.z) * t }
    }
    remaining -= seg
  }
  return { x: lane.end.x, z: lane.end.z }
}

export const PARKING_GARAGE_DEFAULTS = GARAGE_DEFAULTS

export function generateUndergroundGarage(network, rawOptions = {}) {
  return generateParkingGarage(network, {
    id: 'underground-garage',
    kind: 'undergroundGarage',
    name: 'Tiefgarage',
    levels: [-1],
    parkingSpaces: 10,
    rampCount: null,
    ...rawOptions,
  })
}

