// Phase 8: reproduzierbarer Simulations-Benchmark (Node, ohne Renderer).
// Feste Seeds, feste Stadt; schreibt docs/reports/phase8-benchmark.json.
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { generateCity } from '../RuhrCity/src/city/city-generator.js'
import { TrafficSimulation } from '../RuhrCity/src/traffic/traffic-sim.js'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const outPath = path.join(root, 'docs', 'reports', 'phase8-benchmark.json')
const METRO_SEED = 71023
const GARDEN_SEED = 42017
const SIM_SEED = 20261219
const LONG_SEED = 424242
const LOADS = [50, 100, 250, 500]
const SECONDS = 10

const memory = () => {
  const m = process.memoryUsage()
  return { heapUsedMb: +(m.heapUsed / 1048576).toFixed(2), rssMb: +(m.rss / 1048576).toFixed(2), externalMb: +(m.external / 1048576).toFixed(2) }
}

function percentile(sorted, p) {
  if (!sorted.length) return 0
  const idx = Math.min(sorted.length - 1, Math.max(0, Math.ceil((p / 100) * sorted.length) - 1))
  return sorted[idx]
}

function runLoad(city, load) {
  const mBefore = memory()
  const tInit0 = performance.now()
  const sim = new TrafficSimulation(city, { seed: SIM_SEED, initialVehicles: load })
  const initMs = performance.now() - tInit0
  const stepsTarget = Math.round(SECONDS / sim.dt)
  const samples = []
  let offNetwork = 0
  const t0 = performance.now()
  for (let i = 0; i < stepsTarget; i++) {
    const s0 = performance.now()
    sim.step()
    samples.push(performance.now() - s0)
    // Stichprobe alle 20 Takte: Fahrzeuge muessen im Netz bleiben.
    if (i % 20 === 0) for (const a of sim.agents) if (!a.laneId || !sim.graph.laneById.has(a.laneId)) offNetwork++
  }
  const elapsedMs = performance.now() - t0
  const sorted = [...samples].sort((a, b) => a - b)
  const sum = samples.reduce((a, b) => a + b, 0)
  const stats = sim.getStats()
  const diag = sim.runDiagnostics()
  const dl = sim.analyzeDeadlocks()
  const mAfter = memory()
  return {
    requestedVehicles: load,
    vehicles: sim.agents.length,
    seconds: +(sim.time).toFixed(2),
    steps: stepsTarget,
    initMs: +initMs.toFixed(2),
    elapsedMs: +elapsedMs.toFixed(2),
    stepMsAvg: +(sum / samples.length).toFixed(3),
    stepMsP50: +percentile(sorted, 50).toFixed(3),
    stepMsP95: +percentile(sorted, 95).toFixed(3),
    stepMsMax: +Math.max(...samples).toFixed(3),
    stepsPerSecond: +(stepsTarget / (elapsedMs / 1000)).toFixed(1),
    avgSpeed: +stats.avgSpeed.toFixed(2),
    tripsCompleted: stats.stats.tripsCompleted,
    parkingStops: stats.stats.parkingStops,
    layerTransitions: stats.stats.layerTransitions,
    laneChangesStarted: stats.stats.laneChangesStarted,
    laneChangesCompleted: stats.stats.laneChangesCompleted,
    reroutes: stats.stats.reroutes,
    blockedEvents: stats.stats.blockedEvents,
    collisionWarnings: stats.stats.collisionWarnings,
    safetyClamps: stats.stats.safetyClamps,
    routeCacheSize: stats.router.cacheSize,
    routeCacheLimit: stats.router.maxCacheEntries ?? null,
    routingAvgMs: stats.router.averageMs ?? null,
    parking: {
      total: stats.parking?.total ?? null,
      free: stats.parking?.free ?? null,
      reserved: stats.parking?.reserved ?? null,
      occupied: stats.parking?.occupied ?? null,
      garages: stats.parking?.garages ?? null,
      activeGarages: Object.values(stats.parking?.byGarage || {}).filter(g => (g.reserved || 0) + (g.occupied || 0) > 0).length,
    },
    diagnostics: { healthy: diag.healthy, errors: diag.summary.errors, warnings: diag.summary.warnings },
    deadlocks: {
      realDeadlocks: dl.summary.realDeadlocks,
      waitCycles: dl.summary.waitCycles,
      routeLoops: dl.summary.routeLoops,
      persistentBlocks: dl.summary.persistentBlocks,
      normalWaiting: dl.summary.normalWaiting,
    },
    offNetworkSamples: offNetwork,
    memoryBefore: mBefore,
    memoryAfter: mAfter,
    heapGrowthMb: +(mAfter.heapUsedMb - mBefore.heapUsedMb).toFixed(2),
    ok: diag.summary.errors === 0 && diag.summary.warnings === 0 && dl.summary.realDeadlocks === 0 &&
      stats.stats.collisionWarnings === 0 && stats.stats.safetyClamps === 0 && offNetwork === 0 && sim.agents.length === load,
  }
}

const tGen0 = performance.now()
const metro = generateCity({ variant: 'metropolis', seed: METRO_SEED })
const generationMs = +(performance.now() - tGen0).toFixed(1)

const loads = []
for (const load of LOADS) {
  process.stdout.write('Benchmark Last ' + load + ' ... ')
  const res = runLoad(metro, load)
  loads.push(res)
  console.log('avg ' + res.stepMsAvg + ' ms, p95 ' + res.stepMsP95 + ' ms, Diagnose ' + res.diagnostics.errors + '/' + res.diagnostics.warnings + ', Deadlocks ' + res.deadlocks.realDeadlocks + ', ok=' + res.ok)
}

// Langzeittest (identisch zu Phase-8-Test H, hier mit Speicherwerten).
const garden = generateCity({ variant: 'gardenCity', seed: GARDEN_SEED })
const longSim = new TrafficSimulation(garden, { seed: LONG_SEED, initialVehicles: 60 })
const longMem0 = memory()
const longBlockedSince = new Map()
let longMaxBlocked = 0
let longSum = 0
let longMax = 0
let longSteps = 0
const longTotal = Math.round(120 / longSim.dt)
for (let i = 0; i < longTotal; i++) {
  const s0 = performance.now()
  longSim.step()
  const ms = performance.now() - s0
  longSum += ms
  if (ms > longMax) longMax = ms
  longSteps++
  for (const a of longSim.agents) {
    if (a.blockedFlag) {
      if (!longBlockedSince.has(a.id)) longBlockedSince.set(a.id, longSim.time)
      longMaxBlocked = Math.max(longMaxBlocked, longSim.time - longBlockedSince.get(a.id))
    } else {
      longBlockedSince.delete(a.id)
    }
  }
}
const longMem1 = memory()
const longDl = longSim.analyzeDeadlocks()
const longDiag = longSim.runDiagnostics({ deadlockAnalysis: longDl })
const longTest = {
  city: 'gardenCity', seed: LONG_SEED, seconds: 120, vehicles: longSim.agents.length, steps: longSteps,
  stepMsAvg: +(longSum / longSteps).toFixed(3), stepMsMax: +longMax.toFixed(3),
  tripsCompleted: longSim.stats.tripsCompleted, layerTransitions: longSim.stats.layerTransitions,
  parkingStops: longSim.stats.parkingStops, blockedEvents: longSim.stats.blockedEvents, reroutes: longSim.stats.reroutes,
  maxBlockedContinuous: +longMaxBlocked.toFixed(2),
  deadlocks: { realDeadlocks: longDl.summary.realDeadlocks, routeLoops: longDl.summary.routeLoops, persistentBlocks: longDl.summary.persistentBlocks, normalWaiting: longDl.summary.normalWaiting },
  diagnostics: { healthy: longDiag.healthy, errors: longDiag.summary.errors, warnings: longDiag.summary.warnings },
  collisionWarnings: longSim.stats.collisionWarnings, safetyClamps: longSim.stats.safetyClamps,
  memoryBefore: longMem0, memoryAfter: longMem1,
  heapGrowthMb: +(longMem1.heapUsedMb - longMem0.heapUsedMb).toFixed(2),
  graphLanes: longSim.graph.laneById.size,
  ok: longDiag.summary.errors === 0 && longDl.summary.realDeadlocks === 0 && longDl.summary.persistentBlocks === 0 &&
    longDl.summary.routeLoops === 0 && longSim.stats.collisionWarnings === 0 && longSim.stats.safetyClamps === 0,
}

const report = {
  phase: 8,
  generatedAt: new Date().toISOString(),
  environment: {
    node: process.version,
    platform: process.platform + ' ' + process.arch,
    cpu: os.cpus()?.[0]?.model ?? 'unbekannt',
    cpuCount: os.cpus()?.length ?? null,
    totalMemoryMb: Math.round(os.totalmem() / 1048576),
  },
  seeds: { metropolis: METRO_SEED, gardenCity: GARDEN_SEED, simulation: SIM_SEED, longRun: LONG_SEED },
  city: {
    variant: 'metropolis', seed: METRO_SEED, signature: metro.signature, generationMs,
    nodes: metro.stats.nodes, roads: metro.stats.roads, lanes: metro.stats.lanes,
    intersections: metro.stats.intersections, parkingSpots: metro.stats.parkingSpots,
  },
  loads: { secondsPerLoad: SECONDS, dt: 0.05, results: loads },
  longTest,
  browserReference: {
    report: 'docs/reports/phase8-browser-smoke.json',
    note: 'Browser-FPS stammen aus Headless-Chromium mit SwiftShader-Software-Renderer und sind keine Hardware-FPS.',
  },
  ok: loads.every(l => l.ok) && longTest.ok,
}
fs.mkdirSync(path.dirname(outPath), { recursive: true })
fs.writeFileSync(outPath, JSON.stringify(report, null, 2) + '\n')
console.log('Langzeittest 120 s: avg ' + longTest.stepMsAvg + ' ms, Deadlocks ' + longTest.deadlocks.realDeadlocks + ', ok=' + longTest.ok)
console.log('Benchmark-Bericht: ' + path.relative(root, outPath) + ' (ok=' + report.ok + ')')
process.exit(report.ok ? 0 : 1)
