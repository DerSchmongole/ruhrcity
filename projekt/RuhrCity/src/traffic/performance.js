// Performance-Analyse (Phase 7): Profiler fuer Simulationsschritte, Routing,
// Kollisionsabfragen, Speicher/CPU sowie Renderer-FPS-Monitor.
// Reine Datenlogik; Browser-/Node-Umgebung wird nur ueber globalThis abgefragt.

function envNow() {
  const g = typeof globalThis !== 'undefined' ? globalThis : null
  if (g && g.performance && typeof g.performance.now === 'function') return g.performance.now()
  return Date.now()
}

function round(n, digits = 3) {
  if (!Number.isFinite(n)) return 0
  const f = Math.pow(10, digits)
  return Math.round(n * f) / f
}

function memorySnapshot() {
  const g = typeof globalThis !== 'undefined' ? globalThis : null
  const p = g && g.process
  if (p && typeof p.memoryUsage === 'function') {
    try {
      const m = p.memoryUsage()
      return {
        rssMB: round(m.rss / 1048576, 2),
        heapUsedMB: round(m.heapUsed / 1048576, 2),
        heapTotalMB: round(m.heapTotal / 1048576, 2),
        externalMB: round((m.external || 0) / 1048576, 2),
        arrayBuffersMB: round((m.arrayBuffers || 0) / 1048576, 2),
      }
    } catch { /* nicht verfuegbar */ }
  }
  if (g && g.performance && g.performance.memory) {
    const m = g.performance.memory
    return {
      rssMB: null,
      heapUsedMB: round((m.usedJSHeapSize || 0) / 1048576, 2),
      heapTotalMB: round((m.totalJSHeapSize || 0) / 1048576, 2),
      heapLimitMB: round((m.jsHeapSizeLimit || 0) / 1048576, 2),
    }
  }
  return { rssMB: null, heapUsedMB: null, heapTotalMB: null }
}

function cpuSnapshot() {
  const g = typeof globalThis !== 'undefined' ? globalThis : null
  const p = g && g.process
  if (p && typeof p.cpuUsage === 'function') {
    try {
      const c = p.cpuUsage()
      return { userMs: round((c.user || 0) / 1000, 3), systemMs: round((c.system || 0) / 1000, 3) }
    } catch { /* nicht verfuegbar */ }
  }
  return null
}

export class PerformanceProfiler {
  constructor(options = {}) {
    this.sampleIntervalMs = options.sampleIntervalMs ?? 0
    this.maxSamples = options.maxSamples ?? 240
    this.reset()
  }

  reset() {
    this.wallStart = envNow()
    this.lastWall = this.wallStart
    this.lastSimTime = null
    this.lastCollisionChecks = null
    this.lastRouterRequests = null
    this.lastRouterMs = null
    this.steps = 0
    this.stepMsSum = 0
    this.stepMsMax = 0
    this.stepMsSamples = []
    this.samples = []
    this.lastSampleAt = 0
    this.cpuStart = cpuSnapshot()
    return this
  }

  recordStep(stepMs, sim) {
    const t = envNow()
    this.steps++
    this.stepMsSum += stepMs
    if (stepMs > this.stepMsMax) this.stepMsMax = stepMs
    if (this.stepMsSamples.length < this.maxSamples) this.stepMsSamples.push(stepMs)
    this.lastWall = t
    this._updateTotals(sim)
    if (this.sampleIntervalMs > 0 && t - this.lastSampleAt >= this.sampleIntervalMs) {
      this.lastSampleAt = t
      this.samples.push(this._liveMetrics(sim, t))
      if (this.samples.length > this.maxSamples) this.samples.shift()
    }
    return this
  }

  _updateTotals(sim) {
    if (!sim) return
    this.lastCollisionChecks = sim.stats?.collisionChecks ?? 0
    this.lastRouterRequests = sim.router?.stats?.requests ?? 0
    this.lastRouterMs = sim.router?.stats?.totalMs ?? 0
    this.lastSimTime = sim.time ?? this.lastSimTime
  }

  _liveMetrics(sim, t) {
    const wallElapsed = t - this.wallStart
    const simTime = sim?.time ?? 0
    const checks = sim?.stats?.collisionChecks ?? 0
    const reqs = sim?.router?.stats?.requests ?? 0
    const routerMs = sim?.router?.stats?.totalMs ?? 0
    return {
      wallTime: t,
      simTime,
      steps: this.steps,
      stepMsAvg: this.steps ? round(this.stepMsSum / this.steps) : 0,
      stepMsMax: round(this.stepMsMax),
      checksPerSec: wallElapsed > 0 ? round(checks / (wallElapsed / 1000), 1) : 0,
      checksPerSimSec: simTime > 0 ? round(checks / simTime, 1) : 0,
      routerRequests: reqs,
      routerMsAvgPerSec: wallElapsed > 0 ? round(routerMs / (wallElapsed / 1000), 2) : 0,
      memory: memorySnapshot(),
    }
  }

  summary(sim, extra = {}) {
    const t = envNow()
    const elapsedWallMs = t - this.wallStart
    const simTime = sim?.time ?? 0
    const gameStats = sim?.getStats ? sim.getStats() : {}
    const graphStats = sim?.graph?.getStats ? sim.graph.getStats() : {}
    const routerStats = sim?.router?.getStats ? sim.router.getStats() : (sim?.router?.stats || {})
    const checks = sim?.stats?.collisionChecks ?? 0
    const cpuNow = cpuSnapshot()
    let cpu = null
    if (cpuNow && this.cpuStart) {
      const user = cpuNow.userMs - this.cpuStart.userMs
      const system = cpuNow.systemMs - this.cpuStart.systemMs
      cpu = {
        processUserMs: round(user),
        processSystemMs: round(system),
        processCpuMsPerWallSec: elapsedWallMs > 0 ? round((user + system) / (elapsedWallMs / 1000), 2) : 0,
        processCpuUtilizationPct: elapsedWallMs > 0 ? round(((user + system) / elapsedWallMs) * 100, 1) : 0,
        note: 'Prozess-CPU (Node); bei Browser-Lauf ueber FPS/Frame-Zeiten zu bewerten',
      }
    }
    const sortedSteps = [...this.stepMsSamples].sort((a, b) => a - b)
    const p = q => sortedSteps.length ? round(sortedSteps[Math.min(sortedSteps.length - 1, Math.floor(q * sortedSteps.length))]) : 0
    const memory = memorySnapshot()
    const avgStepMs = this.steps ? this.stepMsSum / this.steps : 0
    return {
      timestamp: new Date().toISOString(),
      wallTimeMs: round(elapsedWallMs, 2),
      simTime: round(simTime, 3),
      steps: this.steps,
      simSpeedFactor: elapsedWallMs > 0 ? round(simTime / (elapsedWallMs / 1000), 2) : 0,
      stepMs: {
        avg: round(avgStepMs),
        max: round(this.stepMsMax),
        p50: p(0.5),
        p95: p(0.95),
        p99: p(0.99),
        stepsPerSecond: elapsedWallMs > 0 ? round(this.steps / (elapsedWallMs / 1000), 1) : 0,
        fpsEquivalent: avgStepMs > 0 ? round(1000 / avgStepMs, 1) : 0,
      },
      agents: {
        active: (sim?.agents || []).filter(a => a && !a._recycleNow).length,
        parked: (sim?.agents || []).filter(a => a && (a.state === 'parking' || a.parkingTimer > 0)).length,
        tripsCompleted: gameStats.tripsCompleted ?? 0,
        recycled: gameStats.recycled ?? 0,
        spawned: gameStats.spawned ?? 0,
      },
      network: {
        graphNodes: (sim?.network?.nodes instanceof Map ? sim.network.nodes.size : (Array.isArray(sim?.network?.nodes) ? sim.network.nodes.length : null)) ?? graphStats.nodes ?? graphStats.nodeCount ?? null,
        graphEdges: graphStats.edges ?? graphStats.edgeCount ?? null,
        lanes: graphStats.lanes ?? gameStats.graphLanes ?? (sim?.graph?.laneById?.size ?? null),
        roads: (sim?.network?.roads instanceof Map ? sim.network.roads.size : (Array.isArray(sim?.network?.roads) ? sim.network.roads.length : null)) ?? graphStats.roads ?? null,
        intersections: (sim?.network?.intersections instanceof Map ? sim.network.intersections.size : (Array.isArray(sim?.network?.intersections) ? sim.network.intersections.length : null)) ?? graphStats.intersections ?? null,
        reachableLanes: graphStats.reachableLanes ?? null,
        spatialBuckets: graphStats.spatialBuckets ?? graphStats.buckets ?? null,
        spawnableLanes: graphStats.spawnableLanes ?? null,
        successorEdges: graphStats.successorEdges ?? null,
        laneChangeEdges: graphStats.laneChangeEdges ?? null,
        layerTransitionEdges: graphStats.layerTransitionEdges ?? null,
        networkNodes: sim?.network?.nodes instanceof Map ? sim.network.nodes.size : (Array.isArray(sim?.network?.nodes) ? sim.network.nodes.length : null),
        networkLanes: sim?.network?.lanes instanceof Map ? sim.network.lanes.size : (Array.isArray(sim?.network?.lanes) ? sim.network.lanes.length : null),
      },
      routing: {
        requests: routerStats.requests ?? 0,
        routesFound: routerStats.routesFound ?? 0,
        routesFailed: routerStats.routesFailed ?? 0,
        cacheHits: routerStats.cacheHits ?? 0,
        cacheMisses: routerStats.cacheMisses ?? 0,
        cacheHitRate: round(routerStats.cacheHitRate ?? 0, 3),
        averageExpansions: round(routerStats.averageExpansions ?? 0, 1),
        lastExpansions: routerStats.lastExpansions ?? 0,
        lastMs: round(routerStats.lastMs ?? 0),
        averageMs: round(routerStats.averageMs ?? 0, 4),
        totalMs: round(routerStats.totalMs ?? 0, 2),
        maxMs: round(routerStats.maxMs ?? 0, 3),
        perSimSecondMs: simTime > 0 ? round((routerStats.totalMs ?? 0) / simTime, 3) : 0,
        perWallSecondMs: elapsedWallMs > 0 ? round((routerStats.totalMs ?? 0) / (elapsedWallMs / 1000), 2) : 0,
      },
      collisions: {
        checksTotal: checks,
        checksPerSecond: elapsedWallMs > 0 ? round(checks / (elapsedWallMs / 1000), 1) : 0,
        checksPerSimSecond: simTime > 0 ? round(checks / simTime, 1) : 0,
        warnings: gameStats.collisionWarnings ?? 0,
        safetyClamps: gameStats.safetyClamps ?? 0,
      },
      deadlocks: {
        detected: gameStats.deadlocksDetected ?? 0,
        resolved: gameStats.deadlocksResolved ?? 0,
        routeLoops: gameStats.routeLoops ?? 0,
        analysisMs: round(sim?._deadlockAnalysisWallMs ?? 0, 3),
      },
      diagnosticsMs: round(sim?._diagnosticsWallMs ?? 0, 3),
      cpu,
      memory,
      ...extra,
    }
  }
}

// Leichtgewichtiger Renderer-Monitor fuer den Viewer: FPS, Frame-Zeiten und
// sichtbare/gerenderte Fahrzeuge. Nutzt ausschliesslich Zeitstempel.
export class ViewerPerformanceMonitor {
  constructor(options = {}) {
    this.windowSize = options.windowSize ?? 60
    this.enabled = options.enabled ?? true
    this.reset()
  }

  reset() {
    this.frameTimes = []
    this.frameMsSamples = []
    this.lastFrameAt = null
    this.fps = 0
    this.frameMsAvg = 0
    this.frameMsMax = 0
    this.frameCount = 0
    this.visibleVehicles = 0
    this.totalVehicles = 0
    this.sprites = 0
    this.drawCalls = null
    this.textureUpdates = 0
    this.debugSnapshotMs = 0
    this.quality = 'high'
    this.lodCounts = { near: 0, mid: 0, far: 0, hidden: 0 }
  }

  frame(timestamp, info = {}) {
    if (!this.enabled) return this.fps
    const dt = this.lastFrameAt === null ? 0 : Math.max(0, timestamp - this.lastFrameAt)
    this.lastFrameAt = timestamp
    this.frameCount++
    if (dt > 0) {
      this.frameMsSamples.push(dt)
      if (this.frameMsSamples.length > this.windowSize) this.frameMsSamples.shift()
      this.frameTimes.push(timestamp)
      while (this.frameTimes.length > this.windowSize) this.frameTimes.shift()
      if (this.frameTimes.length >= 2) {
        const span = this.frameTimes[this.frameTimes.length - 1] - this.frameTimes[0]
        this.fps = span > 0 ? ((this.frameTimes.length - 1) * 1000) / span : 0
      }
      let sum = 0
      let max = 0
      for (const v of this.frameMsSamples) { sum += v; if (v > max) max = v }
      this.frameMsAvg = sum / this.frameMsSamples.length
      this.frameMsMax = max
    }
    if (info.visibleVehicles !== undefined) this.visibleVehicles = info.visibleVehicles
    if (info.totalVehicles !== undefined) this.totalVehicles = info.totalVehicles
    if (info.sprites !== undefined) this.sprites = info.sprites
    if (info.drawCalls !== undefined) this.drawCalls = info.drawCalls
    if (info.textureUpdates !== undefined) this.textureUpdates = info.textureUpdates
    if (info.debugSnapshotMs !== undefined) this.debugSnapshotMs = info.debugSnapshotMs
    if (info.quality !== undefined) this.quality = info.quality
    if (info.lodCounts) this.lodCounts = info.lodCounts
    return this.fps
  }

  summary() {
    return {
      fps: round(this.fps, 1),
      frameMsAvg: round(this.frameMsAvg, 2),
      frameMsMax: round(this.frameMsMax, 2),
      frameCount: this.frameCount,
      visibleVehicles: this.visibleVehicles,
      totalVehicles: this.totalVehicles,
      sprites: this.sprites,
      drawCalls: this.drawCalls,
      textureUpdates: this.textureUpdates,
      debugSnapshotMs: round(this.debugSnapshotMs, 2),
      quality: this.quality,
      lodCounts: { ...this.lodCounts },
    }
  }
}

export function formatPerformanceReport(summary) {
  if (!summary) return 'Keine Performance-Daten vorhanden.'
  const s = summary
  const lines = [
    'Performance-Bericht (' + (s.scenario || 'Simulation') + '): ' +
      (s.agents?.active ?? 0) + ' Fahrzeuge, ' + (s.network?.graphNodes ?? '?') + ' Graph-Knoten, ' +
      (s.network?.lanes ?? '?') + ' Fahrspuren.',
    'Schritt: avg ' + s.stepMs.avg + ' ms, p95 ' + s.stepMs.p95 + ' ms, max ' + s.stepMs.max + ' ms (' + s.stepMs.stepsPerSecond + ' Schritte/s, ~' + s.stepMs.fpsEquivalent + ' FPS-aequivalent).',
    'Routing: ' + s.routing.requests + ' Anfragen, Cache-Trefferquote ' + (s.routing.cacheHitRate * 100).toFixed(1) + '%, avg ' + s.routing.averageMs + ' ms, total ' + s.routing.totalMs + ' ms (' + s.routing.perSimSecondMs + ' ms/s).',
    'Kollisionen: ' + s.collisions.checksTotal + ' Pruefungen (' + s.collisions.checksPerSecond + '/s, ' + s.collisions.checksPerSimSecond + '/Sim-s), ' + s.collisions.warnings + ' Warnungen, ' + s.collisions.safetyClamps + ' Clamps.',
    'Speicher: Heap ' + (s.memory.heapUsedMB ?? '?') + ' MB / RSS ' + (s.memory.rssMB ?? '?') + ' MB.' + (s.cpu ? ' CPU (Prozess): ' + s.cpu.processCpuUtilizationPct + '%.' : ''),
  ]
  return lines.join('\n')
}
