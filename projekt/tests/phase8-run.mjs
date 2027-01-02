// Phase 8: zentrale, reproduzierbare Testsuite.
// Fuehrt alle Node-Tests, einen zweiten Integrationslauf (Reproduzierbarkeit)
// und den Browser-Smoke aus; schreibt docs/reports/phase8-testreport.json.
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { generateCity } from '../RuhrCity/src/city/city-generator.js'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const testsDir = path.join(root, 'tests')
const reportsDir = path.join(root, 'docs', 'reports')
const outPath = path.join(reportsDir, 'phase8-testreport.json')
const browserReportPath = path.join(reportsDir, 'phase8-browser-smoke.json')
const benchmarkPath = path.join(reportsDir, 'phase8-benchmark.json')
const integrationFile = 'tests/phase8-integration.test.mjs'

const stripAnsi = s => String(s || '').replace(/\x1b\[[0-9;]*m/g, '')

function parseSpec(stdout) {
  const lines = stripAnsi(stdout).split(/\r?\n/)
  const tests = []
  const reTest = /^\s*([✔✖﹣⊘])\s+(.+?)\s+\(([\d.]+)ms\)\s*$/
  for (const line of lines) {
    const m = line.match(reTest)
    if (!m) continue
    const status = m[1] === '✔' ? 'passed' : m[1] === '✖' ? 'failed' : 'skipped'
    tests.push({ status, name: m[2], durationMs: +m[3] })
  }
  const summary = {}
  for (const line of lines) {
    const m = line.match(/^ℹ\s+(tests|suites|pass|fail|cancelled|skipped|todo|duration_ms)\s+([\d.]+)\s*$/)
    if (m) summary[m[1]] = Number(m[2])
  }
  const failIdx = lines.findIndex(l => l.trim() === '✖ failing tests:')
  const failureDetails = failIdx >= 0
    ? lines.slice(failIdx + 1).map(l => l.replace(/\s+$/, '')).filter(Boolean).slice(0, 80).join('\n').slice(0, 6000)
    : ''
  const langMatch = stripAnsi(stdout).match(/LANGZEIT (\{[^\n]*\})/)
  let langzeit = null
  if (langMatch) { try { langzeit = JSON.parse(langMatch[1]) } catch { langzeit = null } }
  return { tests, summary, failureDetails, langzeit }
}

function failText(r) {
  const out = []
  if (r.error) out.push('spawn error: ' + r.error.message)
  if (r.stderr) out.push('stderr: ' + String(r.stderr).slice(0, 2000))
  return out.join('\n')
}

const testsDirEntries = fs.readdirSync(testsDir).filter(f => f.endsWith('.test.mjs')).sort()
const testFiles = testsDirEntries.map(f => 'tests/' + f)
const startedAt = new Date().toISOString()
const totalT0 = performance.now()

// 1) Vollstaendige Node-Testsuite
const suiteT0 = performance.now()
// Die Testdateien laufen parallel, aber hoechstens sechs gleichzeitig: Die
// schweren Stadttests sollen nicht um CPU-Zeit konkurrieren, damit die
// bestehenden Laufzeitpruefungen die Generatorleistung messen und nicht die
// Maschinenauslastung.
const testConcurrency = Math.max(1, Math.min(6, os.availableParallelism?.() || 4))
const suiteArgs = ['--test', '--test-concurrency=' + testConcurrency, ...testFiles]
const suiteRes = spawnSync(process.execPath, suiteArgs, {
  cwd: root, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024, timeout: 1200000,
  env: { ...process.env, NO_COLOR: '1' },
})
const suiteWallMs = +(performance.now() - suiteT0).toFixed(1)
const suiteParsed = parseSpec(suiteRes.stdout)
const suiteFailedTests = suiteParsed.tests.filter(t => t.status === 'failed').map(t => t.name)
const suiteExitCode = suiteRes.status
const nodeSuite = {
  command: 'node --test --test-concurrency=' + testConcurrency + ' ' + testFiles.join(' '),
  fileCount: testFiles.length,
  files: testFiles,
  exitCode: suiteExitCode,
  wallMs: suiteWallMs,
  durationMs: suiteParsed.summary.duration_ms ?? null,
  total: suiteParsed.summary.tests ?? suiteParsed.tests.length,
  passed: suiteParsed.summary.pass ?? suiteParsed.tests.filter(t => t.status === 'passed').length,
  failed: suiteParsed.summary.fail ?? suiteFailedTests.length,
  cancelled: suiteParsed.summary.cancelled ?? 0,
  skipped: suiteParsed.summary.skipped ?? 0,
  todo: suiteParsed.summary.todo ?? 0,
  passRatePct: null,
  failedTests: suiteFailedTests,
  failureDetails: suiteParsed.failureDetails,
  spawnFailure: failText(suiteRes),
  tests: suiteParsed.tests,
  langzeit: suiteParsed.langzeit,
}
nodeSuite.passRatePct = nodeSuite.total ? +(100 * nodeSuite.passed / nodeSuite.total).toFixed(2) : 0
console.log('[Suite] ' + nodeSuite.passed + '/' + nodeSuite.total + ' bestanden, ' + nodeSuite.failed + ' fehlgeschlagen (' + (nodeSuite.durationMs ?? suiteWallMs) + ' ms)')

// 2) Reproduzierbarkeit: Integrationssuite ein zweites Mal mit denselben Seeds.
const reproT0 = performance.now()
const reproRes = spawnSync(process.execPath, ['--test', integrationFile], {
  cwd: root, encoding: 'utf8', maxBuffer: 32 * 1024 * 1024, timeout: 300000,
  env: { ...process.env, NO_COLOR: '1' },
})
const reproWallMs = +(performance.now() - reproT0).toFixed(1)
const reproParsed = parseSpec(reproRes.stdout)
const deterministicFields = ['seconds', 'steps', 'vehicles', 'tripsCompleted', 'layerTransitions', 'parkingStops', 'blockedEvents', 'reroutes', 'routeLoops', 'realDeadlocks', 'persistentBlocks', 'normalWaiting', 'diagnosticsErrors', 'warnings', 'collisionWarnings', 'safetyClamps', 'graphLanes']
const firstLang = suiteParsed.langzeit
const secondLang = reproParsed.langzeit
const reproMismatches = []
if (!firstLang || !secondLang) reproMismatches.push('LANGZEIT-Diagnose fehlt in einem Lauf')
else {
  for (const f of deterministicFields) {
    if (JSON.stringify(firstLang[f]) !== JSON.stringify(secondLang[f])) {
      reproMismatches.push(f + ': ' + JSON.stringify(firstLang[f]) + ' != ' + JSON.stringify(secondLang[f]))
    }
  }
}
const firstIntegration = suiteParsed.tests.filter(t => t.name.startsWith('Phase 8 ·'))
const secondIntegration = reproParsed.tests.filter(t => t.name.startsWith('Phase 8 ·'))
if (firstIntegration.length !== secondIntegration.length || firstIntegration.length !== 10) {
  reproMismatches.push('Integrationstests: ' + firstIntegration.length + ' vs. ' + secondIntegration.length + ' (erwartet 10)')
}
if (reproRes.status !== 0 || (reproParsed.summary.fail ?? 0) !== 0) {
  reproMismatches.push('zweiter Integrationslauf fehlgeschlagen (exit ' + reproRes.status + ', fail ' + (reproParsed.summary.fail ?? '?') + ')')
}
if (reproParsed.failureDetails) reproMismatches.push('zweiter Lauf: ' + reproParsed.failureDetails.slice(0, 500))
const reproducibility = {
  ok: reproMismatches.length === 0,
  method: 'Zweiter Lauf von ' + integrationFile + ' mit identischen festen Seeds; Vergleich der Integrationsergebnisse und der deterministischen Langzeit-Kennzahlen (ohne Zeit-/Speicher-Messwerte).',
  seeds: { metropolis: 71023, gardenCity: 42017, simulation: 20261219, longRun: 424242 },
  firstRun: { passed: firstIntegration.filter(t => t.status === 'passed').length, failed: firstIntegration.filter(t => t.status === 'failed').length, langzeit: firstLang },
  secondRun: { exitCode: reproRes.status, passed: reproParsed.summary.pass ?? null, failed: reproParsed.summary.fail ?? null, durationMs: reproParsed.summary.duration_ms ?? null, langzeit: secondLang, wallMs: reproWallMs },
  comparedFields: deterministicFields,
  mismatches: reproMismatches,
  spawnFailure: failText(reproRes),
}
console.log('[Reproduzierbarkeit] ' + (reproducibility.ok ? 'identisch' : 'ABWEICHUNG: ' + reproMismatches.join('; ')))

// 3) Browser-Smoke (Legacy-Start, Startmenue, organische Karte, Map-Wechsel, UI, Seed-Neustart, Messungen).
const defaultChromium = process.platform === 'win32'
  ? 'C:/Program Files/Google/Chrome/Application/chrome.exe'
  : '/tmp/pw-browsers/chromium_headless_shell-1260/chrome-headless-shell-linux64/chrome-headless-shell'
const chromiumPath = process.env.CHROME || defaultChromium
let browserSmoke = { ok: false, skipped: false, exitCode: null, wallMs: 0, spawnFailure: '', report: null }
if (fs.existsSync(chromiumPath)) {
  const browserT0 = performance.now()
  const env = { ...process.env, CHROME: chromiumPath }
  const libDir = '/tmp/sysroot/root/usr/lib/x86_64-linux-gnu'
  const libDir2 = '/tmp/sysroot/root/lib/x86_64-linux-gnu'
  if (fs.existsSync(libDir) || fs.existsSync(libDir2)) env.LD_LIBRARY_PATH = [libDir, libDir2, process.env.LD_LIBRARY_PATH || ''].filter(Boolean).join(':')
  if (fs.existsSync('/tmp/sysroot/fonts.conf')) env.FONTCONFIG_FILE = '/tmp/sysroot/fonts.conf'
  const bRes = spawnSync(process.execPath, ['tests/phase8-browser-smoke.mjs'], {
    cwd: root, encoding: 'utf8', maxBuffer: 32 * 1024 * 1024, timeout: 300000, env,
  })
  const bWall = +(performance.now() - browserT0).toFixed(1)
  let report = null
  try { report = JSON.parse(fs.readFileSync(browserReportPath, 'utf8')) } catch { report = null }
  const checks = report?.checks || {}
  browserSmoke = {
    ok: bRes.status === 0 && !!report?.ok,
    skipped: false,
    exitCode: bRes.status,
    wallMs: bWall,
    spawnFailure: failText(bRes),
    reportPath: 'docs/reports/phase8-browser-smoke.json',
    startedAt: report?.startedAt ?? null,
    finishedAt: report?.finishedAt ?? null,
    errors: report?.errors ?? [],
    checks: {
      legacyMenu: checks.legacyMenu ? {
        selection: checks.legacyMenu.selection, previewKind: checks.legacyMenu.previewKind, previewRoads: checks.legacyMenu.previewRoads,
        previewData: checks.legacyMenu.previewData, buttons: checks.legacyMenu.buttons, summary: checks.legacyMenu.summary,
        startText: checks.legacyMenu.startText, renderProbe: checks.legacyMenu.renderProbe,
      } : null,
      legacyGame: checks.legacyGame ?? null,
      returnToMenu: checks.returnToMenu ?? null,
      organicMenu: checks.organicMenu ? {
        selection: checks.organicMenu.selection, preview: checks.organicMenu.preview, summary: checks.organicMenu.summary,
        statsText: checks.organicMenu.statsText, inputCount: checks.organicMenu.inputCount, search: checks.organicMenu.search,
        startText: checks.organicMenu.startText, afterVariant: checks.organicMenu.afterVariant,
      } : null,
      viewerInitial: checks.viewerInitial ? {
        ready: checks.viewerInitial.ready, map: checks.viewerInitial.map, vehicles: checks.viewerInitial.vehicles,
        cityValid: checks.viewerInitial.cityValid, roads: checks.viewerInitial.roads, lanes: checks.viewerInitial.lanes,
        intersections: checks.viewerInitial.intersections, parkingSpots: checks.viewerInitial.parkingSpots,
        garages: checks.viewerInitial.garages, signals: checks.viewerInitial.signals,
        fps: checks.viewerInitial.fps, stepMsAvg: checks.viewerInitial.stepMsAvg, stepMsMax: checks.viewerInitial.stepMsMax,
        render: checks.viewerInitial.render, diagnostics: checks.viewerInitial.diagnostics,
        deadlocks: checks.viewerInitial.deadlocks, errors: checks.viewerInitial.errors,
      } : null,
      viewerSwitch: checks.viewerSwitch ? {
        ok: checks.viewerSwitch.ok, newSignature: checks.viewerSwitch.newSignature, oldSignature: checks.viewerSwitch.oldSignature,
        simReplaced: checks.viewerSwitch.simReplaced, cityReplaced: checks.viewerSwitch.cityReplaced,
        graphReplaced: checks.viewerSwitch.graphReplaced, signalsReplaced: checks.viewerSwitch.signalsReplaced,
        parkingReplaced: checks.viewerSwitch.parkingReplaced, vehicles: checks.viewerSwitch.vehicles,
        graphLanes: checks.viewerSwitch.graphLanes, signalHeads: checks.viewerSwitch.signalHeads,
        previewChanged: checks.viewerSwitch.previewChanged, cleanFocus: checks.viewerSwitch.cleanFocus,
        noOldLaneFocus: checks.viewerSwitch.noOldLaneFocus, runtimeOk: checks.viewerSwitch.runtimeOk,
        errors: checks.viewerSwitch.errors,
      } : null,
      viewerUiSwitch: checks.viewerUiSwitch ? {
        map: checks.viewerUiSwitch.map, vehicles: checks.viewerUiSwitch.vehicles, cityRoads: checks.viewerUiSwitch.cityRoads,
        graphLanes: checks.viewerUiSwitch.graphLanes, previewBefore: checks.viewerUiSwitch.previewBefore,
        previewAfter: checks.viewerUiSwitch.previewAfter, errors: checks.viewerUiSwitch.errors,
      } : null,
      viewerSeedRestart: checks.viewerSeedRestart ? {
        map: checks.viewerSeedRestart.map, oldSig: checks.viewerSeedRestart.oldSig, newSig: checks.viewerSeedRestart.newSig,
        cityReplaced: checks.viewerSeedRestart.cityReplaced, citySeed: checks.viewerSeedRestart.citySeed,
        simSeed: checks.viewerSeedRestart.simSeed, agents: checks.viewerSeedRestart.agents, valid: checks.viewerSeedRestart.valid,
        errors: checks.viewerSeedRestart.errors,
      } : null,
    },
    measurements: report?.measurements ?? null,
    rawCheckKeys: Object.keys(checks),
  }
} else {
  browserSmoke = { ok: false, skipped: true, reason: 'Chromium-Binary nicht gefunden: ' + chromiumPath, exitCode: null, wallMs: 0, report: null }
}
console.log('[Browser-Smoke] ' + (browserSmoke.ok ? 'ok' : 'FEHLGESCHLAGEN') + (browserSmoke.wallMs ? ' (' + browserSmoke.wallMs + ' ms)' : ''))

// 4) Benchmark-Bericht (separat erzeugt) referenzieren.
let benchmark = { available: false, path: 'docs/reports/phase8-benchmark.json' }
const benchmarkCitySignature = generateCity({ variant: 'metropolis', seed: 71023 }).signature
if (fs.existsSync(benchmarkPath)) {
  try {
    const b = JSON.parse(fs.readFileSync(benchmarkPath, 'utf8'))
    const signatureMatches = b.city?.signature === benchmarkCitySignature
    benchmark = {
      available: true, path: 'docs/reports/phase8-benchmark.json', ok: !!b.ok && signatureMatches, generatedAt: b.generatedAt,
      signatureMatches, expectedCitySignature: benchmarkCitySignature,
      city: b.city, seeds: b.seeds,
      loads: (b.loads?.results || []).map(r => ({
        vehicles: r.vehicles, stepMsAvg: r.stepMsAvg, stepMsP95: r.stepMsP95, stepMsMax: r.stepMsMax,
        diagnosticsErrors: r.diagnostics?.errors, diagnosticsWarnings: r.diagnostics?.warnings,
        realDeadlocks: r.deadlocks?.realDeadlocks, collisionWarnings: r.collisionWarnings, safetyClamps: r.safetyClamps,
        heapUsedMb: r.memoryAfter?.heapUsedMb, rssMb: r.memoryAfter?.rssMb, ok: r.ok,
      })),
      longTest: b.longTest ? {
        seconds: b.longTest.seconds, vehicles: b.longTest.vehicles, stepMsAvg: b.longTest.stepMsAvg,
        tripsCompleted: b.longTest.tripsCompleted, realDeadlocks: b.longTest.deadlocks?.realDeadlocks,
        routeLoops: b.longTest.deadlocks?.routeLoops, persistentBlocks: b.longTest.deadlocks?.persistentBlocks,
        collisionWarnings: b.longTest.collisionWarnings, safetyClamps: b.longTest.safetyClamps,
        heapGrowthMb: b.longTest.heapGrowthMb, ok: b.longTest.ok,
      } : null,
    }
  } catch (err) {
    benchmark = { available: false, path: 'docs/reports/phase8-benchmark.json', error: String(err?.message || err) }
  }
}

const failures = []
if (nodeSuite.exitCode !== 0) failures.push('Node-Testsuite exit ' + nodeSuite.exitCode + (nodeSuite.spawnFailure ? ' ' + nodeSuite.spawnFailure : ''))
if (nodeSuite.failureDetails) failures.push(nodeSuite.failureDetails)
if (!reproducibility.ok) failures.push('Reproduzierbarkeit: ' + reproMismatches.join('; '))
if (!browserSmoke.ok) failures.push('Browser-Smoke: ' + (browserSmoke.skipped ? browserSmoke.reason : (browserSmoke.spawnFailure || JSON.stringify(browserSmoke.errors || []))))
if (!benchmark.available || !benchmark.ok) failures.push('Benchmark: ' + (!benchmark.available ? 'Bericht fehlt' : (!benchmark.signatureMatches ? 'veraltete Stadtsignatur ' + benchmark.city?.signature + ' statt ' + benchmark.expectedCitySignature : 'nicht ok')))
const ok = failures.length === 0
const totalMs = +(performance.now() - totalT0).toFixed(1)
const report = {
  phase: 8,
  generatedAt: new Date().toISOString(),
  startedAt,
  finishedAt: new Date().toISOString(),
  ok,
  status: ok ? 'passed' : 'failed',
  environment: {
    node: process.version,
    platform: process.platform + ' ' + process.arch,
    cpu: os.cpus()?.[0]?.model ?? 'unbekannt',
    cpuCount: os.cpus()?.length ?? null,
    totalMemoryMb: Math.round(os.totalmem() / 1048576),
  },
  seeds: { metropolis: 71023, gardenCity: 42017, simulation: 20261219, longRun: 424242 },
  duration: {
    totalMs,
    nodeSuiteMs: nodeSuite.durationMs,
    nodeSuiteWallMs: suiteWallMs,
    reproducibilityRunMs: reproWallMs,
    browserSmokeMs: browserSmoke.wallMs,
  },
  nodeSuite,
  reproducibility,
  browserSmoke,
  benchmark,
  failures,
}
fs.mkdirSync(reportsDir, { recursive: true })
fs.writeFileSync(outPath, JSON.stringify(report, null, 2) + '\n')
console.log('[Gesamt] ' + (ok ? 'GRUEN' : 'ROT') + ' in ' + (totalMs / 1000).toFixed(1) + ' s; Bericht: ' + path.relative(root, outPath))
if (!ok) { console.error(failures.join('\n').slice(0, 4000)) }
process.exit(ok ? 0 : 1)
