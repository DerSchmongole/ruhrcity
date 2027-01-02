// Reine Ebenen-, Kamera- und Beleuchtungslogik fuer die 3D-Darstellung.
// Ohne Three.js/DOM, damit Ebenenwechsel und Kameraanpassung automatisiert
// testbar sind. Der Viewer nutzt dieselben Regeln wie die Kollisionen:
// obere Ebenen werden ausgeblendet, die aktuelle Ebene voll dargestellt,
// darunterliegende Ebenen gedimmt/transparent gezeigt.
import { layerElevation } from '../map/network-types.js'

export const LAYER_VIEW_MODE = Object.freeze({ AUTO: 'auto', MANUAL: 'manual' })

export const LAYER_RELATION = Object.freeze({
  ABOVE: 'above',
  CURRENT: 'current',
  BELOW: 'below',
})

const DEFAULT_LAYER_NAMES = Object.freeze({
  '-2': '2. UG',
  '-1': 'UG',
  '0': 'EG',
  '1': '1. OG',
  '2': '2. OG',
  '3': '3. OG',
  '4': '4. OG',
})

export function layerLabel(layer) {
  const key = String(layer)
  if (DEFAULT_LAYER_NAMES[key]) return DEFAULT_LAYER_NAMES[key]
  if (layer < 0) return Math.abs(layer) + '. UG'
  return layer + '. OG'
}

export function layerRelation(objectLayer, activeLayer) {
  if (objectLayer > activeLayer) return LAYER_RELATION.ABOVE
  if (objectLayer < activeLayer) return LAYER_RELATION.BELOW
  return LAYER_RELATION.CURRENT
}

// Sichtbarkeitsregel je Ebene relativ zur aktiven Ebene.
export function layerVisualPolicy(objectLayer, activeLayer) {
  const relation = layerRelation(objectLayer, activeLayer)
  if (relation === LAYER_RELATION.ABOVE) {
    return { visible: false, opacity: 0, dimmed: false, relative: relation, layer: objectLayer }
  }
  if (relation === LAYER_RELATION.CURRENT) {
    return { visible: true, opacity: 1, dimmed: false, relative: relation, layer: objectLayer }
  }
  return { visible: true, opacity: 0.32, dimmed: true, relative: relation, layer: objectLayer }
}

export function layerSceneState(activeLayer, availableLayers = []) {
  const set = new Set(availableLayers)
  if (availableLayers.length === 0) {
    for (let l = -2; l <= 2; l++) set.add(l)
  }
  set.add(activeLayer)
  const layers = [...set].sort((a, b) => a - b)
  return layers.map(layer => ({
    layer,
    label: layerLabel(layer),
    elevation: layerElevation(layer),
    current: layer === activeLayer,
    ...layerVisualPolicy(layer, activeLayer),
  }))
}

// Bestimmt die aktive Ebene aus Fokusfahrzeug (auto) oder manueller Wahl.
export function resolveActiveLayer({ mode = LAYER_VIEW_MODE.AUTO, manualLayer = 0, focusLayer = null, availableLayers = [] } = {}) {
  if (mode === LAYER_VIEW_MODE.MANUAL && Number.isInteger(manualLayer)) return manualLayer
  if (Number.isInteger(focusLayer)) return focusLayer
  if (availableLayers.includes(0)) return 0
  return availableLayers.length ? availableLayers[0] : 0
}

function findLevelLighting(activeLayer, garages = []) {
  for (const garage of garages) {
    for (const data of garage.levelData || []) {
      if (data.layer === activeLayer && data.lighting) return data.lighting
    }
    for (const level of garage.levelInfo || []) {
      if (level.layer === activeLayer && level.lighting) return level.lighting
    }
    for (const structure of garage.structures || []) {
      if (structure.layer === activeLayer && structure.kind === 'parkingLevel' && structure.lighting) return structure.lighting
    }
  }
  return null
}

// Beleuchtung und Atmosphaere: Untergeschosse dunkler mit kuehlem Kunstlicht,
// EG/OG mit Tageslicht. Liefert zugleich die Fixture-Marker fuer den Viewer.
export function layerSceneLighting(activeLayer, garages = []) {
  const underground = activeLayer < 0
  const info = findLevelLighting(activeLayer, garages)
  const fixtures = []
  for (const garage of garages) {
    for (const data of garage.levelData || []) {
      if (data.layer !== activeLayer || !data.lighting) continue
      for (const f of data.lighting.fixtures || []) {
        fixtures.push({ x: f.x, y: f.y, z: f.z, color: f.color || data.lighting.fixtureColor || '#dbeafe', intensity: f.intensity ?? (underground ? 1 : 0.55), garageId: garage.id, layer: activeLayer })
      }
    }
  }
  if (underground) {
    return {
      layer: activeLayer,
      underground: true,
      cutaway: true,
      ambient: info?.ambient ?? 0.6,
      ambientColor: info?.ambientColor || '#9db8d9',
      fixtureColor: info?.fixtureColor || '#dbeafe',
      hemisphereIntensity: 0.52 + (info?.ambient ?? 0.6) * 0.22,
      sunIntensity: 0.12,
      fogColor: '#050b14',
      clearColor: '#050b14',
      background: '#050b14',
      fixtureGlow: true,
      fixtures,
      hideGround: true,
      dilateBuildings: true,
      buildingOpacity: 0.16,
      groundOpacity: 0.14,
    }
  }
  return {
    layer: activeLayer,
    underground: false,
    cutaway: false,
    ambient: info?.ambient ?? 0.9,
    ambientColor: info?.ambientColor || '#e8f1ff',
    fixtureColor: info?.fixtureColor || '#fff4dd',
    hemisphereIntensity: 1.55,
    sunIntensity: 1.3,
    fogColor: '#0a1220',
    clearColor: '#0a1220',
    background: '#0a1220',
    fixtureGlow: false,
    fixtures,
    hideGround: false,
    dilateBuildings: false,
    buildingOpacity: 1,
    groundOpacity: 1,
  }
}

// Kamera-Ziel fuer eine Ebene: entweder Fokusfahrzeug (Auto-Modus) oder
// Schwerpunkt des Parkhauses, das diese Ebene besitzt (manuelle Wahl).
export function cameraTargetForLayer({
  activeLayer = 0,
  focusPosition = null,
  layerMode = LAYER_VIEW_MODE.AUTO,
  garages = [],
  mapSize = 1700,
  center = { x: 0, z: 0 },
  followCamera = true,
  overviewCamera = false,
  parcelOverview = false,
} = {}) {
  const elevation = layerElevation(activeLayer)
  const focusLayerOk = focusPosition && (layerMode === LAYER_VIEW_MODE.AUTO || Math.abs((focusPosition.layer ?? activeLayer) - activeLayer) < 1e-6)
  if (focusPosition && followCamera && focusLayerOk) {
    const fy = Number.isFinite(focusPosition.y) ? focusPosition.y : elevation
    return {
      x: focusPosition.x,
      y: fy + 1.4,
      z: focusPosition.z,
      layer: activeLayer,
      elevation: fy,
      layerElevation: elevation,
      distance: activeLayer < 0 ? 62 : 115,
      polar: activeLayer < 0 ? 0.98 : 0.86,
      cutaway: activeLayer < 0,
    }
  }
  const garage = layerMode === LAYER_VIEW_MODE.MANUAL
    ? (garages.find(g => (g.levels || []).includes(activeLayer)) || null)
    : null
  if (garage) {
    const gx = garage.center?.x ?? center.x
    const gz = garage.center?.z ?? center.z
    const dim = Math.max(garage.width || 30, garage.depth || 20)
    return {
      x: gx,
      y: elevation + 1.4,
      z: gz,
      layer: activeLayer,
      elevation,
      layerElevation: elevation,
      distance: Math.min(230, Math.max(46, dim * 2.15)),
      polar: activeLayer < 0 ? 0.98 : 0.88,
      cutaway: activeLayer < 0,
    }
  }
  if (parcelOverview) {
    // Grundstuecksuebersicht (CityGen 1.1): ganze Stadt steil von oben, damit
    // Grundstuecksgrenzen, Flaechenarten und Baufenster lesbar sind.
    return {
      x: center.x,
      y: elevation + 1.4,
      z: center.z,
      layer: activeLayer,
      elevation,
      layerElevation: elevation,
      distance: Math.max(mapSize * 1.08, 130),
      polar: activeLayer < 0 ? 0.98 : 0.3,
      cutaway: activeLayer < 0,
    }
  }
  if (overviewCamera) {
    // Stadtuebersicht: ganze Stadt von schraeg oben, unabhaengig vom Fokus.
    return {
      x: center.x,
      y: elevation + 1.4,
      z: center.z,
      layer: activeLayer,
      elevation,
      layerElevation: elevation,
      distance: Math.max(mapSize * 1.02, 120),
      polar: activeLayer < 0 ? 0.98 : 0.6,
      cutaway: activeLayer < 0,
    }
  }
  const baseDistance = activeLayer < 0 ? Math.min(260, mapSize * 0.18) : mapSize * 0.42
  return {
    x: center.x,
    y: elevation + 1.4,
    z: center.z,
    layer: activeLayer,
    elevation,
    layerElevation: elevation,
    distance: baseDistance,
    polar: activeLayer < 0 ? 0.98 : 0.86,
    cutaway: activeLayer < 0,
  }
}

export function createCameraViewState(initial = {}) {
  const activeLayer = Number.isInteger(initial.activeLayer) ? initial.activeLayer : 0
  const target = initial.target || { x: 0, y: layerElevation(activeLayer) + 1.4, z: 0 }
  return {
    layer: activeLayer,
    target: { x: target.x, y: target.y, z: target.z },
    distance: initial.distance ?? 160,
    polar: initial.polar ?? 0.86,
    cutaway: activeLayer < 0,
    layerSwitches: 0,
    lastSwitchTime: null,
    transitioning: false,
  }
}

// Weiche Kameraanpassung: Zielpunkt, Distanz und Polarwinkel folgen dem
// Ebenen-/Fahrzeugziel ohne Sprung. Ein Ebenenwechsel wird gezaehlt, sobald
// die Ziel-Ebene wechselt; die Kamera faehrt anschliessend kontinuierlich.
export function stepCameraView(current, target, dt, options = {}) {
  const rate = options.rate ?? 4.2
  const distanceRate = options.distanceRate ?? 3.0
  const clampedDt = Math.max(0, Math.min(0.25, dt))
  const k = 1 - Math.exp(-rate * clampedDt)
  const kd = 1 - Math.exp(-distanceRate * clampedDt)
  const from = current || createCameraViewState({ activeLayer: target?.layer ?? 0 })
  const nextTarget = target || from
  const layer = Number.isInteger(nextTarget.layer) ? nextTarget.layer : from.layer
  const layerChanged = layer !== from.layer
  const tx = Number.isFinite(nextTarget.x) ? nextTarget.x : from.target.x
  const ty = Number.isFinite(nextTarget.y) ? nextTarget.y : from.target.y
  const tz = Number.isFinite(nextTarget.z) ? nextTarget.z : from.target.z
  const next = {
    layer,
    target: {
      x: from.target.x + (tx - from.target.x) * k,
      y: from.target.y + (ty - from.target.y) * k,
      z: from.target.z + (tz - from.target.z) * k,
    },
    distance: from.distance + ((nextTarget.distance ?? from.distance) - from.distance) * kd,
    polar: from.polar + ((nextTarget.polar ?? from.polar) - from.polar) * kd,
    cutaway: layer < 0,
    layerSwitches: from.layerSwitches + (layerChanged ? 1 : 0),
    lastSwitchTime: layerChanged ? (options.time ?? null) : from.lastSwitchTime,
    transitioning: layerChanged || Math.hypot(tx - from.target.x, ty - from.target.y, tz - from.target.z) > 0.05,
    layerChanged,
    fromLayer: from.layer,
  }
  return next
}

// Waehlt ein Fokusfahrzeug deterministisch (z. B. Index im Agenten-Array).
export function pickFocusAgent(agents = [], focusId = null) {
  if (!agents.length) return null
  if (focusId) {
    const found = agents.find(a => a.id === focusId)
    if (found) return found
  }
  return agents[0] || null
}

export function describeLayerState(activeLayer, garages = []) {
  const available = new Set()
  for (const g of garages || []) for (const l of g.levels || []) available.add(l)
  available.add(0)
  return {
    activeLayer,
    label: layerLabel(activeLayer),
    elevation: layerElevation(activeLayer),
    lighting: layerSceneLighting(activeLayer, garages),
    layers: layerSceneState(activeLayer, [...available]),
  }
}
