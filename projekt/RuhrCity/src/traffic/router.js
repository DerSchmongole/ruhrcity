// A*-Router mit Binary Heap, erweiterbarem Kostenmodell und LRU-Routencache.
// Der Graph liefert nur Kanten; das Kostenmodell bewertet jede Kante mit
// Fahrzeit (Tempolimit, Strassentyp, Spurtyp), Abbiege-/Spurwechsel-/Ebenen-
// zuschlaegen, Sperrungen und optionalen Zusatzkosten.

import { DEFAULT_COST_MODEL } from './routing-graph.js'

const EMPTY_SET = new Set()

function toSet(value) {
  if (!value) return EMPTY_SET
  if (value instanceof Set) return value
  if (Array.isArray(value)) return new Set(value)
  return EMPTY_SET
}

function sortedArray(value) {
  const set = toSet(value)
  return [...set].sort()
}

// Minimaler Binary Heap fuer A* (deterministische Ordnung ueber f, dann ID).
export class MinHeap {
  constructor() {
    this.items = []
  }

  get size() { return this.items.length }

  _less(a, b) {
    if (a.f !== b.f) return a.f < b.f
    if (a.id !== b.id) return a.id < b.id
    return a.seq < b.seq
  }

  push(item) {
    const items = this.items
    items.push(item)
    let i = items.length - 1
    while (i > 0) {
      const p = (i - 1) >> 1
      if (!this._less(items[i], items[p])) break
      const tmp = items[i]
      items[i] = items[p]
      items[p] = tmp
      i = p
    }
  }

  pop() {
    const items = this.items
    if (!items.length) return null
    const top = items[0]
    const last = items.pop()
    if (items.length && last) {
      items[0] = last
      let i = 0
      const n = items.length
      while (true) {
        const l = i * 2 + 1
        const r = l + 1
        let m = i
        if (l < n && this._less(items[l], items[m])) m = l
        if (r < n && this._less(items[r], items[m])) m = r
        if (m === i) break
        const tmp = items[i]
        items[i] = items[m]
        items[m] = tmp
        i = m
      }
    }
    return top
  }
}

// Gemeinsamer skalarer Kostenkern fuer computeEdgeCost, explainEdgeCost und
// den A*-Schnellpfad. Liefert die Basisterme je Kante ohne Strafen/Zusatzkosten.
function computeBaseCostParts(edge, model) {
  if (edge.kind === 'laneChange') {
    return {
      travelTimeCost: 0,
      turnPenalty: 0,
      layerPenalty: 0,
      laneChangePenalty: model.laneChangePenalty,
      baseTimeSeconds: null,
      speedMps: null,
      roadTypeFactor: null,
      hierarchyFactor: null,
      laneTypeFactor: null,
    }
  }
  const speedMps = Math.max(0.5, (edge.targetSpeedLimit / 3.6) * model.speedFactor)
  const baseTimeSeconds = edge.length / speedMps
  const roadTypeFactor = edge.toRoadType ? (model.roadTypeFactors[edge.toRoadType] ?? 1) : 1
  const hierarchyFactor = edge.toRoadHierarchy ? (model.hierarchyFactors?.[edge.toRoadHierarchy] ?? 1) : 1
  const laneTypeFactor = model.laneTypeFactors[edge.toLaneType] ?? 1
  const travelTimeCost = baseTimeSeconds * roadTypeFactor * hierarchyFactor * laneTypeFactor
  let turnPenalty = 0
  if (edge.kind === 'successor' && edge.targetIsInternal && !edge.fromIsInternal) {
    turnPenalty = model.turnPenalties[edge.maneuver] ?? 0.25
  }
  let layerPenalty = 0
  if (edge.kind === 'layerTransition') layerPenalty = model.layerPenalty
  return {
    travelTimeCost,
    turnPenalty,
    layerPenalty,
    laneChangePenalty: 0,
    baseTimeSeconds,
    speedMps,
    roadTypeFactor,
    hierarchyFactor,
    laneTypeFactor,
  }
}

// Reine Kostenzerlegung. total ist exakt der Rueckgabewert von computeEdgeCost.
// Reihenfolge: travelTimeCost -> turnPenalty -> layerPenalty ->
// laneChangePenalty -> lanePenalty -> extraCost, danach Klemmen auf 0.
// extraCost-Infinity/false hat Vorrang vor der Endlichkeitspruefung der Basis.
export function explainEdgeCost(edge, ctx = {}) {
  const { model, lanePenalties, extraCost } = ctx || {}
  const parts = computeBaseCostParts(edge, model)
  let lanePenalty = 0
  if (lanePenalties && lanePenalties.size) {
    const p = lanePenalties.get(edge.toLaneId)
    if (p) lanePenalty = p
  }
  const rawBaseSum = parts.travelTimeCost + parts.turnPenalty + parts.layerPenalty +
    parts.laneChangePenalty + lanePenalty
  const baseFinite = Number.isFinite(rawBaseSum)
  let extra = 0
  let infiniteByExtra = false
  if (typeof extraCost === 'function') {
    const value = extraCost(edge, ctx)
    if (value === Infinity || value === false) infiniteByExtra = true
    else if (typeof value === 'number' && Number.isFinite(value)) extra = value === 0 ? 0 : value // -0 auf +0 normalisieren
  }
  if (infiniteByExtra) {
    if (!baseFinite) {
      return { total: Infinity, finite: false, infiniteSource: 'extraCost', components: null, factors: null }
    }
    return {
      total: Infinity,
      finite: false,
      infiniteSource: 'extraCost',
      components: {
        travelTimeCost: parts.travelTimeCost,
        turnPenalty: parts.turnPenalty,
        layerPenalty: parts.layerPenalty,
        laneChangePenalty: parts.laneChangePenalty,
        lanePenalty,
        extraCost: Infinity,
        clampAdjustment: 0,
      },
      factors: {
        baseTimeSeconds: parts.baseTimeSeconds,
        speedMps: parts.speedMps,
        roadTypeFactor: parts.roadTypeFactor,
        hierarchyFactor: parts.hierarchyFactor,
        laneTypeFactor: parts.laneTypeFactor,
        rawSum: Infinity,
        clamped: false,
      },
    }
  }
  if (!baseFinite) {
    return { total: Infinity, finite: false, infiniteSource: 'nonFiniteBase', components: null, factors: null }
  }
  const rawSum = rawBaseSum + extra
  if (!Number.isFinite(rawSum)) {
    return { total: Infinity, finite: false, infiniteSource: 'nonFiniteBase', components: null, factors: null }
  }
  const total = Math.max(0, rawSum)
  const clampAdjustment = total - rawSum
  return {
    total,
    finite: true,
    infiniteSource: null,
    components: {
      travelTimeCost: parts.travelTimeCost,
      turnPenalty: parts.turnPenalty,
      layerPenalty: parts.layerPenalty,
      laneChangePenalty: parts.laneChangePenalty,
      lanePenalty,
      extraCost: extra,
      clampAdjustment,
    },
    factors: {
      baseTimeSeconds: parts.baseTimeSeconds,
      speedMps: parts.speedMps,
      roadTypeFactor: parts.roadTypeFactor,
      hierarchyFactor: parts.hierarchyFactor,
      laneTypeFactor: parts.laneTypeFactor,
      rawSum,
      clamped: clampAdjustment > 0,
    },
  }
}

// Standard-Kostenfunktion. ctx: { model, graph, lanePenalties, blocked, extraCost }
export function computeEdgeCost(edge, ctx) {
  return explainEdgeCost(edge, ctx).total
}

function setSignature(prefix, value) {
  const set = toSet(value)
  if (!set.size) return prefix + ':'
  if (set.size === 1) return prefix + ':' + [...set][0]
  return prefix + ':' + sortedArray(set).join(',')
}

function modelSignature(model) {
  const rf = model.roadTypeFactors
  const lf = model.laneTypeFactors
  const hf = model.hierarchyFactors || {}
  return 'm:' + model.speedFactor + '/' + model.heuristicScale + '/' + model.laneChangePenalty + '/' +
    model.layerPenalty + '/' + model.turnPenalties.left + '/' + model.turnPenalties.right + '/' +
    model.turnPenalties.straight + '/' + model.minLaneChangeLength + '/' +
    model.allowLaneChanges + '/' + model.allowLayerTransitions + '/' + model.maxExpansions +
    '|rf:' + Object.keys(rf).sort().map(k => k + '=' + rf[k]).join(',') +
    '|lf:' + Object.keys(lf).sort().map(k => k + '=' + lf[k]).join(',') +
    '|hf:' + Object.keys(hf).sort().map(k => k + '=' + hf[k]).join(',')
}

function makeSignature(startLaneId, goalLaneId, options, model, modelSig) {
  const parts = [startLaneId, goalLaneId]
  parts.push(setSignature('br', options.blockedRoads))
  parts.push(setSignature('bl', options.blockedLanes))
  parts.push(setSignature('bi', options.blockedIntersections))
  parts.push(setSignature('by', options.blockedLayers))
  parts.push(setSignature('art', options.avoidRoadTypes))
  parts.push(setSignature('frm', options.forbidLaneChangeFrom))
  parts.push('alt:' + options.allowLayerTransitions)
  if (options.lanePenalties) {
    const entries = options.lanePenalties instanceof Map
      ? [...options.lanePenalties.entries()]
      : Object.entries(options.lanePenalties)
    entries.sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0))
    parts.push('lp:' + entries.map(([k, v]) => k + '=' + Math.round(v * 10)).join(','))
  }
  parts.push(modelSig || modelSignature(model))
  return parts.join('|')
}

// Kantenkosten ohne Strafen/Zusatzkosten; pro Modell einmal je Kante gecacht.
// Nutzt denselben skalaren Kostenkern wie explainEdgeCost/computeEdgeCost.
function edgeBaseCost(edge, model, cache) {
  let cost = cache ? cache.get(edge) : undefined
  if (cost !== undefined) return cost
  const parts = computeBaseCostParts(edge, model)
  cost = parts.travelTimeCost + parts.turnPenalty + parts.layerPenalty + parts.laneChangePenalty
  if (!Number.isFinite(cost)) cost = Infinity
  if (cache) cache.set(edge, cost)
  return cost
}

function normalizeLanePenalties(value) {
  if (!value) return null
  if (value instanceof Map) return value
  const map = new Map()
  for (const [k, v] of Object.entries(value)) {
    if (Number.isFinite(v) && v !== 0) map.set(k, v)
  }
  return map.size ? map : null
}

function routeTouchesBlocked(route, blocked) {
  if (!route) return true
  for (const laneId of route.laneIds) {
    if (blocked.lanes.has(laneId)) return true
  }
  return false
}

export class TrafficRouter {
  constructor(graph, options = {}) {
    if (!graph) throw new Error('TrafficRouter: RoutingGraph erforderlich')
    this.graph = graph
    const baseModelOptions = { ...(options.costModel || {}) }
    if (options.allowLaneChanges !== undefined) baseModelOptions.allowLaneChanges = options.allowLaneChanges
    if (options.allowLayerTransitions !== undefined) baseModelOptions.allowLayerTransitions = options.allowLayerTransitions
    this.baseModel = mergeCostModel(baseModelOptions)
    this.defaults = {
      blockedRoads: toSet(options.blockedRoads),
      blockedLanes: toSet(options.blockedLanes),
      blockedIntersections: toSet(options.blockedIntersections),
      blockedLayers: toSet(options.blockedLayers),
      avoidRoadTypes: toSet(options.avoidRoadTypes),
      lanePenalties: normalizeLanePenalties(options.lanePenalties),
      allowLaneChanges: this.baseModel.allowLaneChanges,
      allowLayerTransitions: this.baseModel.allowLayerTransitions,
      heuristicScale: options.heuristicScale,
    }
    this.maxCacheEntries = options.maxCacheEntries ?? 800
    this.cache = new Map()
    this._baseModelSignature = modelSignature(this.baseModel)
    this._costCaches = new WeakMap()
    this.stats = {
      requests: 0,
      routesFound: 0,
      routesFailed: 0,
      cacheHits: 0,
      cacheMisses: 0,
      expansionsTotal: 0,
      lastExpansions: 0,
      lastCost: 0,
      lastMs: 0,
      totalMs: 0,
      maxMs: 0,
    }
  }

  clearCache() { this.cache.clear() }

  getCacheSize() { return this.cache.size }

  _mergeModel(options) {
    if (!options.model) return this.baseModel
    const turnPenalties = { ...this.baseModel.turnPenalties, ...(options.model.turnPenalties || {}) }
    const roadTypeFactors = { ...this.baseModel.roadTypeFactors, ...(options.model.roadTypeFactors || {}) }
    const laneTypeFactors = { ...this.baseModel.laneTypeFactors, ...(options.model.laneTypeFactors || {}) }
    const hierarchyFactors = { ...this.baseModel.hierarchyFactors, ...(options.model.hierarchyFactors || {}) }
    return { ...this.baseModel, ...options.model, turnPenalties, roadTypeFactors, laneTypeFactors, hierarchyFactors }
  }

  _resolveOptions(options = {}) {
    const model = this._mergeModel(options)
    const resolved = {
      blockedRoads: options.blockedRoads ? toSet(options.blockedRoads) : this.defaults.blockedRoads,
      blockedLanes: options.blockedLanes ? toSet(options.blockedLanes) : this.defaults.blockedLanes,
      blockedIntersections: options.blockedIntersections ? toSet(options.blockedIntersections) : this.defaults.blockedIntersections,
      blockedLayers: options.blockedLayers ? toSet(options.blockedLayers) : this.defaults.blockedLayers,
      avoidRoadTypes: options.avoidRoadTypes ? toSet(options.avoidRoadTypes) : this.defaults.avoidRoadTypes,
      lanePenalties: options.lanePenalties !== undefined ? normalizeLanePenalties(options.lanePenalties) : this.defaults.lanePenalties,
      allowLayerTransitions: options.allowLayerTransitions ?? model.allowLayerTransitions ?? this.defaults.allowLayerTransitions,
      extraCost: typeof options.extraCost === 'function' ? options.extraCost : null,
      forbidLaneChangeFrom: toSet(options.forbidLaneChangeFrom),
      maxExpansions: options.maxExpansions ?? model.maxExpansions,
    }
    const cacheable = !resolved.extraCost
    const modelSig = model === this.baseModel ? this._baseModelSignature : null
    const signature = cacheable ? makeSignature(options.__start, options.__goal, resolved, model, modelSig) : null
    return { model, resolved, cacheable, signature }
  }

  findRoute(startLaneId, goalLaneId, options = {}) {
    const t0 = nowMs()
    const route = this._findRoute(startLaneId, goalLaneId, options)
    const elapsed = nowMs() - t0
    this.stats.totalMs += elapsed
    if (elapsed > this.stats.maxMs) this.stats.maxMs = elapsed
    this.stats.lastMs = elapsed
    return route
  }

  // Findet eine Route zwischen zwei Spuren. Gibt ein unveraenderliches
  // Routenobjekt zurueck oder null, wenn keine Route existiert.
  _findRoute(startLaneId, goalLaneId, options = {}) {
    this.stats.requests++
    const graph = this.graph
    const startLane = graph.getLane(startLaneId)
    const goalLane = graph.getLane(goalLaneId)
    if (!startLane || !goalLane) {
      this.stats.routesFailed++
      return null
    }
    const query = { ...options, __start: startLaneId, __goal: goalLaneId }
    const { model, resolved, cacheable, signature } = this._resolveOptions(query)
    if (cacheable && this.cache.has(signature)) {
      const cached = this.cache.get(signature)
      // LRU: Treffer ans Ende schieben.
      this.cache.delete(signature)
      this.cache.set(signature, cached)
      this.stats.cacheHits++
      this.stats.routesFound++
      return cached
    }
    if (cacheable) this.stats.cacheMisses++

    const blocked = {
      roads: resolved.blockedRoads,
      lanes: resolved.blockedLanes,
      intersections: resolved.blockedIntersections,
      layers: resolved.blockedLayers,
      avoidRoadTypes: resolved.avoidRoadTypes,
      forbidLaneChangeFrom: resolved.forbidLaneChangeFrom,
    }

    // Zielpruefung: gesperrtes Ziel ist nicht erreichbar.
    const goalBlocked = blocked.lanes.has(goalLaneId) ||
      blocked.layers.has(goalLane.layer) ||
      (!goalLane.isInternal && blocked.roads.has(goalLane.roadId)) ||
      (goalLane.isInternal && blocked.intersections.has(goalLane.intersectionId)) ||
      (!goalLane.isInternal && goalLane.layer !== startLane.layer && !resolved.allowLayerTransitions)
    if (goalBlocked) {
      this.stats.routesFailed++
      return null
    }

    if (startLaneId === goalLaneId) {
      const trivial = freezeRoute({
        startLaneId,
        goalLaneId,
        laneIds: [startLaneId],
        edges: [],
        cost: 0,
        distance: 0,
        laneChanges: 0,
        layerTransitions: 0,
        turns: { straight: 0, left: 0, right: 0 },
        layers: [startLane.layer],
        startLayer: startLane.layer,
        goalLayer: goalLane.layer,
        layerChange: false,
        intersections: [],
        expansions: 0,
        cacheable,
      })
      this._storeCache(signature, cacheable, trivial)
      this.stats.routesFound++
      this.stats.expansionsTotal += 0
      this.stats.lastExpansions = 0
      this.stats.lastCost = 0
      return trivial
    }

    const goalX = goalLane.start.x
    const goalZ = goalLane.start.z
    const maxSpeedMps = Math.max(1, graph.maxSpeedMps || computeMaxSpeed(graph))
    const heuristicScale = model.heuristicScale / maxSpeedMps
    const goalKey = goalLaneId
    const gScore = new Map([[startLaneId, 0]])
    const cameFrom = new Map()
    const closed = new Set()
    const open = new MinHeap()
    let seq = 0
    const heuristic = laneId => {
      const end = graph.laneEnds.get(laneId)
      if (!end) return 0
      const dx = goalX - end.x
      const dz = goalZ - end.z
      return Math.sqrt(dx * dx + dz * dz) * heuristicScale
    }
    let costCache = this._costCaches.get(model)
    if (!costCache) { costCache = new Map(); this._costCaches.set(model, costCache) }
    const lanePenalties = resolved.lanePenalties
    const extraCost = resolved.extraCost
    const hasPenalties = !!(lanePenalties && lanePenalties.size)
    const useFastCost = !extraCost
    open.push({ id: startLaneId, f: heuristic(startLaneId), g: 0, seq: seq++ })
    let expansions = 0
    let found = false
    const maxExpansions = resolved.maxExpansions

    while (open.size) {
      const current = open.pop()
      const curId = current.id
      if (closed.has(curId)) continue
      if (current.g > (gScore.get(curId) ?? Infinity) + 1e-12) continue
      closed.add(curId)
      expansions++
      if (curId === goalKey) {
        found = true
        break
      }
      if (expansions > maxExpansions) break
      const edges = graph.getEdges(curId)
      for (let i = 0; i < edges.length; i++) {
        const edge = edges[i]
        const toId = edge.toLaneId
        if (closed.has(toId)) continue
        if (blocked.lanes.has(toId)) continue
        if (blocked.layers.has(edge.toLayer)) continue
        if (edge.kind === 'laneChange') {
          if (!model.allowLaneChanges) continue
          if (blocked.forbidLaneChangeFrom.has(curId)) continue
        } else if (edge.kind === 'layerTransition') {
          if (!resolved.allowLayerTransitions) continue
        }
        if (edge.kind === 'successor' && edge.fromLayer !== edge.toLayer) continue
        if (!edge.targetIsInternal && blocked.roads.has(edge.toRoadId)) continue
        if (edge.targetIsInternal) {
          if (edge.toIntersectionId && blocked.intersections.has(edge.toIntersectionId)) continue
          // Einbahn-/Richtungspruefung erfolgt bereits beim Graphaufbau.
        }
        if (edge.toRoadType && blocked.avoidRoadTypes.has(edge.toRoadType)) continue
        let step
        if (useFastCost) {
          step = edgeBaseCost(edge, model, costCache)
          if (hasPenalties) {
            const p = lanePenalties.get(toId)
            if (p) step += p
          }
          if (Number.isFinite(step)) step = Math.max(0, step)
        } else {
          step = computeEdgeCost(edge, { model, graph, lanePenalties, extraCost })
        }
        if (!Number.isFinite(step)) continue
        const tentative = current.g + step
        if (tentative + 1e-12 < (gScore.get(toId) ?? Infinity)) {
          gScore.set(toId, tentative)
          cameFrom.set(toId, { prev: curId, edge })
          open.push({ id: toId, f: tentative + heuristic(toId), g: tentative, seq: seq++ })
        }
      }
    }

    this.stats.expansionsTotal += expansions
    this.stats.lastExpansions = expansions
    if (!found) {
      this.stats.routesFailed++
      return null
    }

    const laneIdsRev = [goalKey]
    const edgesRev = []
    let cur = goalKey
    let guard = 0
    while (cur !== startLaneId && guard++ < 100000) {
      const rec = cameFrom.get(cur)
      if (!rec) break
      edgesRev.push(rec.edge)
      laneIdsRev.push(rec.prev)
      cur = rec.prev
    }
    if (cur !== startLaneId) {
      this.stats.routesFailed++
      return null
    }
    laneIdsRev.reverse()
    edgesRev.reverse()
    const route = freezeRoute(buildRouteSummary(startLaneId, goalLaneId, laneIdsRev, edgesRev, graph, gScore.get(goalKey) ?? 0, expansions, cacheable))
    if (routeTouchesBlocked(route, blocked)) {
      // Sicherheitsnetz: eine Route darf nie eine gesperrte Spur enthalten.
      this.stats.routesFailed++
      return null
    }
    this._storeCache(signature, cacheable, route)
    this.stats.routesFound++
    this.stats.lastCost = route.cost
    return route
  }

  // Komfortfunktion fuer Ziele mit laneId/s; das Ziel liegt auf der Zielspur.
  findRouteTo(startLaneId, destination, options = {}) {
    if (!destination || !destination.laneId) return null
    return this.findRoute(startLaneId, destination.laneId, options)
  }

  _storeCache(signature, cacheable, route) {
    if (!cacheable || !signature) return
    this.cache.set(signature, route)
    while (this.cache.size > this.maxCacheEntries) {
      const oldest = this.cache.keys().next().value
      this.cache.delete(oldest)
    }
  }

  getStats() {
    return {
      ...this.stats,
      cacheSize: this.cache.size,
      maxCacheEntries: this.maxCacheEntries,
      cacheHitRate: this.stats.requests > 0 ? this.stats.cacheHits / this.stats.requests : 0,
      averageExpansions: this.stats.cacheMisses > 0 ? this.stats.expansionsTotal / this.stats.cacheMisses : 0,
      averageMs: this.stats.requests > 0 ? this.stats.totalMs / this.stats.requests : 0,
    }
  }
}

function mergeCostModel(partial) {
  const base = DEFAULT_COST_MODEL
  const turnPenalties = { ...base.turnPenalties, ...(partial.turnPenalties || {}) }
  const roadTypeFactors = { ...base.roadTypeFactors, ...(partial.roadTypeFactors || {}) }
  const laneTypeFactors = { ...base.laneTypeFactors, ...(partial.laneTypeFactors || {}) }
  const hierarchyFactors = { ...base.hierarchyFactors, ...(partial.hierarchyFactors || {}) }
  return { ...base, ...partial, turnPenalties, roadTypeFactors, laneTypeFactors, hierarchyFactors }
}

function computeMaxSpeed(graph) {
  let max = 0
  for (const lane of graph.laneById.values()) max = Math.max(max, lane.speedLimit / 3.6)
  return max || 1
}

function nowMs() {
  return typeof performance !== 'undefined' && performance.now ? performance.now() : Date.now()
}

function buildRouteSummary(startLaneId, goalLaneId, laneIds, edges, graph, cost, expansions, cacheable) {
  const turns = { straight: 0, left: 0, right: 0 }
  let laneChanges = 0
  let layerTransitions = 0
  let distance = 0
  const layers = []
  const layerSeen = new Set()
  const intersections = []
  const intersectionSeen = new Set()
  const startLayer = graph.getLane(startLaneId).layer
  if (!layerSeen.has(startLayer)) { layerSeen.add(startLayer); layers.push(startLayer) }
  for (const edge of edges) {
    distance += edge.distance
    if (edge.kind === 'laneChange') {
      laneChanges++
    } else if (edge.kind === 'layerTransition') {
      layerTransitions++
    } else if (edge.kind === 'successor' && edge.targetIsInternal && !edge.fromIsInternal && edge.maneuver) {
      if (turns[edge.maneuver] !== undefined) turns[edge.maneuver]++
    }
    if (!layerSeen.has(edge.toLayer)) { layerSeen.add(edge.toLayer); layers.push(edge.toLayer) }
    if (edge.targetIsInternal && edge.intersectionId && !intersectionSeen.has(edge.intersectionId)) {
      intersectionSeen.add(edge.intersectionId)
      intersections.push(edge.intersectionId)
    }
  }
  const goalLayer = graph.getLane(goalLaneId).layer
  return {
    startLaneId,
    goalLaneId,
    laneIds,
    edges,
    cost,
    distance,
    laneChanges,
    layerTransitions,
    turns,
    layers,
    startLayer,
    goalLayer,
    layerChange: startLayer !== goalLayer,
    intersections,
    expansions,
    cacheable,
  }
}

function freezeRoute(route) {
  route.laneIds = Object.freeze(route.laneIds)
  route.edges = Object.freeze(route.edges)
  route.layers = Object.freeze(route.layers)
  route.intersections = Object.freeze(route.intersections)
  route.turns = Object.freeze(route.turns)
  return Object.freeze(route)
}

// Vergleich zweier Routen ab der aktuellen Spur (fuer Reroute-Entscheidungen).
export function remainingRouteSignature(route, fromLaneId) {
  if (!route) return ''
  const idx = route.laneIds.indexOf(fromLaneId)
  if (idx < 0) return route.laneIds.join('>')
  const lanePart = route.laneIds.slice(idx).join('>')
  const edgePart = route.edges.slice(idx).map(e => e.kind === 'laneChange' ? 'lc' : e.kind === 'layerTransition' ? 'lt' : (e.maneuver || 's')).join(',')
  return lanePart + '|' + edgePart
}

export function createTrafficRouter(graph, options = {}) {
  return new TrafficRouter(graph, options)
}
