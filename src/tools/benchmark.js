// Benchmark- und Belastungs-Runner (Phase 7), ausserhalb der reinen
// Verkehrskernmodule, weil er Stadtgenerierung und Verkehrssimulation verbindet.
// Aufruf: node RuhrCity/src/tools/benchmark.js [--scenario=all] [--loads=50,100,250,500] [--seconds=15]
import { generateCity } from '../city/city-generator.js'
import { TrafficSimulation } from '../traffic/traffic-sim.js'
import { PerformanceProfiler, formatPerformanceReport } from '../traffic/performance.js'
import { analyzeTrafficDeadlocks, formatDeadlockReport } from '../traffic/deadlock-analysis.js'
import { runDiagnostics, formatDiagnosticsReport } from '../traffic/diagnostics.js'
import { DebugSystem } from '../traffic/debug-system.js'

export const BENCHMARK_SCENARIOS = Object.freeze({
  small: {
    label: 'Kleine Stadt',
    // Seed 112: liefert nach Phase 2C-3 WP1 bei 900 m 401 Startspuren
    // (der fruehere Seed 109 erreicht durch die funktional schmaleren
    // Hauptstrassen ohne Template-Verbreiterung nur 289 Startspuren und
    // 347 aktive Fahrzeuge). Die Lastschwelle bleibt unveraendert.
    seed: 112,
    params: { mapSize: 900, mainRoads: 4, sideRoads: 12, districtCount: 6, buildingCount: 180, averageBuildingHeight: 16, roadDensity: 0.7, openSpaceShare: 0.2, infrastructureShare: 0.1 },
  },
  medium: {
    label: 'Mittlere Stadt',
    seed: 202,
    params: { mapSize: 1700, mainRoads: 6, sideRoads: 22, districtCount: 10, buildingCount: 850, averageBuildingHeight: 22, roadDensity: 0.8, openSpaceShare: 0.18, infrastructureShare: 0.12 },
  },
  large: {
    label: 'Grosse Stadt',
    seed: 303,
    params: { mapSize: 2600, mainRoads: 8, sideRoads: 36, districtCount: 14, buildingCount: 1400, averageBuildingHeight: 26, roadDensity: 0.8, openSpaceShare: 0.16, infrastructureShare: 0.12 },
  },
  highDensity: {
    label: 'Hohe Gebaeudedichte',
    seed: 404,
    params: { mapSize: 1900, mainRoads: 7, sideRoads: 28, districtCount: 12, buildingCount: 2800, averageBuildingHeight: 65, roadDensity: 0.85, openSpaceShare: 0.1, infrastructureShare: 0.1 },
  },
  manyIntersections: {
    label: 'Viele Kreuzungen',
    seed: 505,
    params: { mapSize: 2300, mainRoads: 10, sideRoads: 46, districtCount: 14, buildingCount: 600, averageBuildingHeight: 16, roadDensity: 0.95, openSpaceShare: 0.14, infrastructureShare: 0.12 },
  },
  multiLevel: {
    label: 'Mehrstoeckige Infrastruktur',
    seed: 606,
    params: { mapSize: 1400, mainRoads: 5, sideRoads: 18, districtCount: 8, buildingCount: 420, averageBuildingHeight: 24, roadDensity: 0.85, openSpaceShare: 0.14, infrastructureShare: 0.28 },
  },
})

export const DEFAULT_LOADS = Object.freeze([50, 100, 250, 500])

export function parseBenchmarkArgs(argv = []) {
  const out = { scenario: 'all', loads: [...DEFAULT_LOADS], seconds: 15, dt: 0.05, json: null, quiet: false }
  for (const arg of argv) {
    if (arg.startsWith('--scenario=')) out.scenario = arg.slice('--scenario='.length)
    else if (arg.startsWith('--loads=')) out.loads = arg.slice('--loads='.length).split(',').map(Number).filter(n => Number.isFinite(n) && n > 0)
    else if (arg.startsWith('--seconds=')) out.seconds = Number(arg.slice('--seconds='.length))
    else if (arg.startsWith('--dt=')) out.dt = Number(arg.slice('--dt='.length))
    else if (arg.startsWith('--json=')) out.json = arg.slice('--json='.length)
    else if (arg === '--quiet') out.quiet = true
  }
  return out
}

export function createBenchmarkCity(scenarioName) {
  const scenario = typeof scenarioName === 'string' ? BENCHMARK_SCENARIOS[scenarioName] : scenarioName
  if (!scenario) throw new Error('Unbekanntes Benchmark-Szenario: ' + scenarioName)
  const t0 = typeof performance !== 'undefined' ? performance.now() : Date.now()
  const city = generateCity({ ...scenario.params, seed: scenario.seed })
  const t1 = typeof performance !== 'undefined' ? performance.now() : Date.now()
  return { city, scenario, generationMs: t1 - t0 }
}

function parkingUsage(sim) {
  const pm = sim.parkingManager
  const stats = pm && pm.getStats ? pm.getStats() : null
  const byGarage = stats?.byGarage || {}
  const garageIds = Object.keys(byGarage)
  const activeGarages = garageIds.filter(id => (byGarage[id].occupied || 0) + (byGarage[id].reserved || 0) > 0)
  return {
    totals: stats ? { total: stats.total, free: stats.free, reserved: stats.reserved, occupied: stats.occupied } : null,
    byGarage,
    garageCount: garageIds.length,
    activeGarages: activeGarages.length,
    activeGarageIds: activeGarages,
    multiGarageActive: activeGarages.length >= 2,
    reservations: sim.stats.parkingReservations ?? 0,
    occupiedEvents: sim.stats.parkingOccupied ?? 0,
    completedParking: sim.stats.parkingManeuvers ?? 0,
  }
}

export function runBenchmark(scenarioName, load, options = {}) {
  const seconds = options.seconds ?? 15
  const dt = options.dt ?? 0.05
  const { city, scenario, generationMs } = createBenchmarkCity(scenarioName)
  const sim = new TrafficSimulation(city, {
    seed: (options.seed ?? scenario.seed) + load,
    initialVehicles: load,
    traffic: { dt, ...(options.traffic || {}) },
    analysisInterval: options.analysisInterval ?? 2.0,
  })
  const baseline = {
    routerRequests: sim.router.stats.requests,
    routerTotalMs: sim.router.stats.totalMs,
    cacheHits: sim.router.stats.cacheHits,
    cacheMisses: sim.router.stats.cacheMisses,
    expansions: sim.router.stats.expansionsTotal,
    checks: sim.stats.collisionChecks,
  }
  const profiler = new PerformanceProfiler({ sampleIntervalMs: options.sampleIntervalMs ?? 500 })
  profiler.reset()
  const steps = Math.max(1, Math.round(seconds / dt))
  const t0 = typeof performance !== 'undefined' ? performance.now() : Date.now()
  for (let i = 0; i < steps; i++) {
    const s = typeof performance !== 'undefined' ? performance.now() : Date.now()
    sim.step(dt)
    const e = typeof performance !== 'undefined' ? performance.now() : Date.now()
    profiler.recordStep(e - s, sim)
  }
  const wallMs = (typeof performance !== 'undefined' ? performance.now() : Date.now()) - t0
  const summary = profiler.summary(sim, { scenario: scenario.label, scenarioId: typeof scenarioName === 'string' ? scenarioName : scenario.id, load })
  summary.wallTimeMs = Math.round(wallMs * 100) / 100
  summary.city = {
    generationMs: Math.round(generationMs * 100) / 100,
    nodeCount: city.stats?.nodes ?? null,
    roadCount: city.stats?.roads ?? null,
    laneCount: city.stats?.lanes ?? null,
    intersectionCount: city.stats?.intersections ?? null,
    buildingCount: city.stats?.buildings ?? scenario.params.buildingCount,
    parkingGarages: city.network?.parking?.garages?.length ?? null,
    parkingSpots: city.network?.parking?.spots?.length ?? null,
    parkingRamps: city.network?.parking?.ramps?.length ?? null,
  }
  if (Array.isArray(city.generationSteps)) {
    summary.generationSteps = Object.fromEntries(city.generationSteps.map(s => [s.key, Math.round(s.durationMs * 100) / 100]))
  }
  const validation = sim.validation || city.validation || null
  summary.validation = validation ? { valid: validation.valid !== false, errors: validation.errors?.length ?? 0, warnings: validation.warnings?.length ?? 0 } : null
  summary.routing.run = {
    requests: sim.router.stats.requests - baseline.routerRequests,
    cacheHits: sim.router.stats.cacheHits - baseline.cacheHits,
    cacheMisses: sim.router.stats.cacheMisses - baseline.cacheMisses,
    expansions: sim.router.stats.expansionsTotal - baseline.expansions,
    totalMs: Math.round((sim.router.stats.totalMs - baseline.routerTotalMs) * 100) / 100,
    averageMs: (sim.router.stats.requests - baseline.routerRequests) > 0
      ? Math.round(((sim.router.stats.totalMs - baseline.routerTotalMs) / (sim.router.stats.requests - baseline.routerRequests)) * 10000) / 10000 : 0,
    initialPopulateMs: Math.round(baseline.routerTotalMs * 100) / 100,
  }
  summary.collisions.runChecks = sim.stats.collisionChecks - baseline.checks
  summary.collisions.runChecksPerSecond = wallMs > 0 ? Math.round(((sim.stats.collisionChecks - baseline.checks) / (wallMs / 1000)) * 10) / 10 : 0
  summary.gameStats = {
    tripsCompleted: sim.stats.tripsCompleted,
    recycled: sim.stats.recycled,
    respawned: sim.stats.respawned,
    deadlocksDetected: sim.stats.deadlocksDetected,
    deadlocksResolved: sim.stats.deadlocksResolved,
    routeLoops: sim.stats.routeLoops,
    collisionWarnings: sim.stats.collisionWarnings,
    safetyClamps: sim.stats.safetyClamps,
    blockedFlagEvents: sim.stats.blockedFlagEvents ?? 0,
  }
  const diagnostics = runDiagnostics(sim, { time: sim.time })
  summary.diagnostics = { ...diagnostics.summary, healthy: diagnostics.healthy, issues: diagnostics.issues.slice(0, 25) }
  const deadlocks = analyzeTrafficDeadlocks(sim, { time: sim.time })
  summary.deadlockAnalysis = deadlocks.summary
  summary.parking = parkingUsage(sim)
  if (options.debugSnapshot) {
    const dbg = new DebugSystem({ enabled: true })
    const t = typeof performance !== 'undefined' ? performance.now() : Date.now()
    const snap = dbg.snapshot(sim, { reuseStatic: true })
    summary.debugSnapshot = {
      captureMs: Math.round(((typeof performance !== 'undefined' ? performance.now() : Date.now()) - t) * 100) / 100,
      counts: snap.counts,
      cachedStatic: true,
    }
  }
  return { summary, sim, city, diagnostics, deadlocks }
}

export function runLoadTests({ scenario = 'medium', loads = DEFAULT_LOADS, seconds = 15, dt = 0.05, includeSnapshot = true } = {}) {
  const results = []
  for (const load of loads) {
    const { summary } = runBenchmark(scenario, load, { seconds, dt, debugSnapshot: includeSnapshot })
    results.push(summary)
  }
  return results
}

export function formatBenchmarkTable(results) {
  const lines = ['Szenario | Fahrzeuge | Graph-Knoten | Spuren | Schritt avg/p95/max ms | Routing avg ms | Kollisionen/s | Speicher Heap/RSS MB | Deadlocks (erkannt/geloest) | Diagnose | Parkhaeuser aktiv']
  for (const r of results) {
    lines.push([
      r.scenarioId || r.scenario,
      r.agents.active,
      r.network.graphNodes ?? '?',
      r.network.lanes ?? '?',
      r.stepMs.avg + '/' + r.stepMs.p95 + '/' + r.stepMs.max,
      r.routing.averageMs,
      r.collisions.checksPerSecond,
      (r.memory.heapUsedMB ?? '?') + '/' + (r.memory.rssMB ?? '?'),
      (r.deadlocks.detected ?? 0) + '/' + (r.deadlocks.resolved ?? 0),
      r.diagnostics.errors + ' Fehler, ' + r.diagnostics.warnings + ' Warnungen',
      (r.parking?.activeGarages ?? 0) + '/' + (r.parking?.garageCount ?? 0),
    ].join(' | '))
  }
  return lines.join('\n')
}

export async function main(argv = process.argv.slice(2)) {
  const args = parseBenchmarkArgs(argv)
  const names = args.scenario === 'all' ? Object.keys(BENCHMARK_SCENARIOS) : args.scenario.split(',').map(s => s.trim()).filter(Boolean)
  for (const name of names) if (!BENCHMARK_SCENARIOS[name]) throw new Error('Unbekanntes Szenario: ' + name)
  const results = []
  for (const name of names) {
    for (const load of args.loads) {
      const { summary } = runBenchmark(name, load, { seconds: args.seconds, dt: args.dt, debugSnapshot: load === args.loads[args.loads.length - 1] })
      results.push(summary)
      if (!args.quiet) {
        console.log(formatPerformanceReport(summary))
        console.log('  Diagnose: ' + summary.diagnostics.errors + ' Fehler, ' + summary.diagnostics.warnings + ' Warnungen; Deadlock-Analyse: ' +
          summary.deadlockAnalysis.realDeadlocks + ' echte, ' + summary.deadlockAnalysis.normalWaiting + ' normale Wartende; Parkhaeuser aktiv: ' +
          summary.parking.activeGarages + '/' + summary.parking.garageCount + '; Stadtgenerierung: ' + summary.city.generationMs + ' ms')
        console.log('')
      }
    }
  }
  if (!args.quiet) console.log(formatBenchmarkTable(results))
  if (args.json) {
    const fs = await import('node:fs')
    fs.writeFileSync(args.json, JSON.stringify({ generatedAt: new Date().toISOString(), seconds: args.seconds, dt: args.dt, results }, null, 2))
  }
  return results
}

const isCli = typeof process !== 'undefined' && process.argv && process.argv[1] && process.argv[1].endsWith('benchmark.js')
if (isCli) {
  main().catch(err => { console.error(err); process.exitCode = 1 })
}
