// Baut das Release-Manifest RuhrCity/releases/citygen-v1.2.1.json:
// SHA-256-Prüfsummen der Generator- und Integrationsdateien, Node- und
// Chrome-Sollwerte der vier Städte (Stadt, Grundstücke, Gebäude, Morphologie),
// Morphologie-Sollwerte und Schutz-Hashes gegenüber 1.2.0. Building-Plan 1.2.2
// (Gebäudegrundrisse, Layouts, Ladezonen, Flächendeckel) innerhalb von
// Stadtversion 1.2.1.
// Aufruf: node tests/helpers/build-release-manifest.mjs
import fs from 'node:fs'
import path from 'node:path'
import crypto from 'node:crypto'
import http from 'node:http'
import { spawn } from 'node:child_process'
import { fileURLToPath, pathToFileURL } from 'node:url'

const here = path.dirname(fileURLToPath(import.meta.url))
const root = path.resolve(here, '../..')
const ruhr = path.join(root, 'RuhrCity')
const read = rel => fs.readFileSync(path.join(ruhr, rel))
const sha256 = buf => crypto.createHash('sha256').update(buf).digest('hex')
const meta = rel => { const buf = read(rel); return { sha256: sha256(buf), bytes: buf.length } }
const importRel = rel => import(pathToFileURL(path.join(ruhr, rel)).href)

const { generateCity } = await importRel('src/city/city-generator.js')
const { resolveMapSelection, buildOrganicGenerationInput } = await importRel('src/maps/map-manager.js')
const {
  attachParcelPlan, PARCEL_PLAN_VERSION, PARCEL_PLAN_ID, PARCEL_SETTINGS, PARCEL_ZONES,
  PARCEL_KINDS, PARCEL_KIND_ORDER, FACILITY_TYPES, FACILITY_TYPE_ORDER,
} = await importRel('src/parcels/parcel-generator.js')
const {
  attachBuildingPlan, BUILDING_PLAN_VERSION, BUILDING_PLAN_ID, BUILDING_TYPES, BUILDING_TYPE_ORDER,
  PUBLIC_BUILDING_SUBTYPES, TYPE_SPECS, SUBTYPE_SPECS,
} = await importRel('src/buildings/building-generator.js')
const {
  FACILITY_AREA_CAPS, LAYOUT_DEFS, HALL_LAYOUT_ORDER, FACILITY_LAYOUT_ORDER, COMPLEX_LAYOUTS,
} = await importRel('src/buildings/complex-fit.js')
const { MORPHOLOGY_VERSION, ROW_PROFILES, CORE_COMMERCIAL_T_LIMIT } = await importRel('src/morphology/profiles.js')
const {
  CITY_GENERATION_ID, CITY_GENERATION_VERSION, CITY_GENERATION_RELEASED_AT, CITY_GENERATION_BASE,
  CITY_RELEASE_MANIFEST, CITY_GENERATION_CITIES, CITY_GENERATION_HISTORY,
} = await importRel('src/releases/city-release.js')
const { measureMorphology } = await import('./morphology-metrics.mjs')
const { PLAN_TARGETS, unmetTargetsForMetrics } = await import('./morphology-targets.mjs')

const prev = JSON.parse(read('releases/citygen-v1.2.0.json').toString('utf8'))
const citySpecs = CITY_GENERATION_CITIES.map(c => ({ key: c.key, variant: c.variant, label: c.label }))

// Eine einzige Zusammenfassung fuer Node und Chrome (wird per toString()
// in die Browsermessung eingebettet; keine doppelte Pflege mehr).
function summarizeMorphology (m) {
  return {
    core: {
      built: m.core.built, blocks: m.core.blocks, blocksWithCourtOrPlaza: m.core.blocksWithCourtOrPlaza,
      coverageMean: m.core.coverageMean, envelopeUseMean: m.core.envelopeUseMean, maxFootprintUseMean: m.core.maxFootprintUseMean, rowShare: m.core.rowShare,
      rowShareMulti: m.core.rowShareMulti, singleRowBuildings: m.core.singleRowBuildings, multiRowBuildings: m.core.multiRowBuildings,
      attachedShare: m.core.attachedShare, attachedBuildingsShare: m.core.attachedBuildingsShare,
      rowDepthMin: m.core.rowDepthMin, rowDepthMean: m.core.rowDepthMean, rowDepthMax: m.core.rowDepthMax,
      rowCoverageMin: m.core.rowCoverageMin, rowCoverageMean: m.core.rowCoverageMean, rowCoverageMax: m.core.rowCoverageMax,
      minFrontSetback: m.core.minFrontSetback, frontBelow03: m.core.frontBelow03,
      storeysMean: m.core.storeysMean, heightMean: m.core.heightMean,
      heightMax: m.core.heightMax, lowRiseShare: m.core.lowRiseShare, eightShare: m.core.eightShare,
      plazaShare: m.core.plazaShare, plazaCount: m.core.plazas, standaloneCount: m.core.standaloneCount, standaloneShare: m.core.standaloneShare,
    },
    singleFamily: {
      n: m.sfAll.n, parcelMedian: m.sfAll.parcelMedian, share800: m.sfAll.share800,
      bucketMedians: m.sfAll.bucketMedians, large1000BuiltMedian: m.sfAll.large1000BuiltMedian,
      large1000Villas: m.sfAll.large1000Villas, coverageMean: m.sfAll.coverageMean,
      gardenMedian: m.sfAll.gardenMedian, gardenPositive: m.sfAll.gardenPositive,
      smallMinBuilt: m.sfAll.smallMinBuilt, smallUnder70: m.sfAll.smallUnder70,
    },
    residential: { n: m.resAll.n, coverageMean: m.resAll.coverageMean, builtMedians: m.resAll.builtMedians, storeysMean: m.resAll.storeysMean },
    industry: {
      n: m.indAll.n, regularN: m.indAll.regularN, facilityN: m.indAll.facilityN,
      coverageMean: m.indAll.coverageMean, envelopeUseMedian: m.indAll.envelopeUseMedian,
      bucketMedians: m.indAll.bucketMedians, hallN: m.indAll.hallN,
      hallEnvelope60Share: m.indAll.hallEnvelope60Share, hallBelow60: m.indAll.hallBelow60,
      facilityHallN: m.indAll.facilityHallN, facilityHallEnvelope60Share: m.indAll.facilityHallEnvelope60Share,
      hallEnvelope60ShareInclFacilities: m.indAll.hallEnvelope60ShareInclFacilities,
      functionalShareMean: m.indAll.functionalShareMean, functionalMin: m.indAll.functionalMin,
      functionalShare55: m.indAll.functionalShare55, large3000: m.indAll.large3000,
      large3000Under1000: m.indAll.large3000Under1000, large3000Under500: m.indAll.large3000Under500,
      yardRequired: m.indAll.yardRequired, yardRequiredMissing: m.indAll.yardRequiredMissing,
      yardPartCount: m.indAll.yardPartCount, droppedResidualArea: m.overall.droppedResidualArea,
      droppedResidualCells: m.overall.droppedResidualCells, courtyardArea: m.overall.courtyardArea,
    },
    commercial: m.commercial,
    facilities: m.facilities,
    overall: {
      buildings: m.overall.buildings, builtArea: m.overall.builtArea, gfa: m.overall.gfa,
      storeysMean: m.overall.storeysMean, heightMean: m.overall.heightMean,
      villaCount: m.overall.villaCount, villaShareAll: m.overall.villaShareAll, villa3Share: m.overall.villa3Share,
      unplaced: m.overall.unplaced, builtParcels: m.overall.builtParcels, buildableParcels: m.overall.buildableParcels,
      parcels: m.overall.parcels, courtyardArea: m.overall.courtyardArea, courtyardBlocks: m.overall.courtyardBlocks,
      droppedResidualArea: m.overall.droppedResidualArea, droppedResidualCells: m.overall.droppedResidualCells,
      withYard: m.overall.withYard, withGarage: m.overall.withGarage, withTerrace: m.overall.withTerrace, withBalcony: m.overall.withBalcony,
    },
    buildingLayouts: m.buildingLayouts,
    buildingFit: m.buildingFit,
  }
}

function cityValues (city, pp, plan) {
  const spots = (city.parkingGarages || []).reduce((s, g) => s + (g.spots ? g.spots.length : 0), 0)
  const ps = pp.stats
  const bs = plan.stats
  return {
    signature: city.signature,
    valid: city.validation.valid,
    roads: city.stats.roads,
    lanes: city.stats.lanes,
    intersections: city.stats.intersections,
    blocks: city.stats.blocks,
    buildings: city.stats.buildings,
    districts: city.stats.districts,
    garages: (city.parkingGarages || []).length,
    parkingSpots: spots,
    parcel: {
      version: pp.version, signature: pp.signature, parcels: ps.parcels,
      blocksWithParcels: ps.blocksWithParcels, blocksWithoutParcels: ps.blocksWithoutParcels,
      facilities: pp.facilities.length, totalArea: ps.totalArea, envelopeArea: ps.envelopeArea,
      residents: ps.capacity.estimatedResidents, jobs: ps.capacity.estimatedJobs,
      facilityCounts: ps.facilityCounts, byKind: ps.parcelsByKind,
      courtyardArea: ps.courtyardArea, droppedResidualArea: ps.droppedResidualArea,
      droppedResidualCells: ps.droppedResidualCells, coreRowParcels: ps.coreRowParcels,
      corePlazas: ps.corePlazas, coreRowBlocks: ps.coreRowBlocks,
    },
    building: {
      version: plan.version, signature: plan.signature, buildings: bs.buildings,
      builtParcels: bs.builtParcels, buildableParcels: bs.buildableParcels, unplaced: bs.unplacedBuildable,
      builtArea: bs.builtArea, gfa: bs.gfa, withParking: bs.withParking, withDriveway: bs.withDriveway,
      withCourtyard: bs.withCourtyard, withYard: bs.withYard, withGarage: bs.withGarage,
      withTerrace: bs.withTerrace, withBalcony: bs.withBalcony, withRow: bs.withRow,
      parkingSpaces: bs.parkingSpaces, gabledRoofs: bs.gabledRoofs, hipRoofs: bs.hipRoofs,
      flatRoofs: bs.flatRoofs, nonRectangular: bs.nonRectangular, byType: bs.byType,
      byShape: bs.byShape, bySubtype: bs.bySubtype, publicBuildings: bs.publicBuildings,
      byLayout: bs.byLayout, withLoadingZone: bs.withLoadingZone,
      loadingZoneExceptions: bs.loadingZoneExceptions, loadingZoneMissing: bs.loadingZoneMissing,
      multiPartBuildings: bs.multiPartBuildings, rotatedBuildings: bs.rotatedBuildings,
      withServiceBand: bs.withServiceBand, serviceBandFallback: bs.serviceBandFallback,
      complexBuildings: bs.complexBuildings,
    },
  }
}

console.error('Node-Messung ...')
const nodeValues = {}
const rawMorphology = {}
for (const c of citySpecs) {
  const city = generateCity(buildOrganicGenerationInput(resolveMapSelection({ kind: 'organic', variant: c.variant })))
  const pp = attachParcelPlan(city)
  const plan = attachBuildingPlan(city)
  const raw = measureMorphology(pp, plan)
  rawMorphology[c.key] = raw
  nodeValues[c.key] = { ...cityValues(city, pp, plan), morphology: summarizeMorphology(raw) }
  console.error('  node', c.key, nodeValues[c.key].parcel.signature, nodeValues[c.key].building.signature)
}
// Offene Ziele werden aus den Node-Rohwerten berechnet (keine doppelten Zahlen).
const knownUnmetTargets = citySpecs.flatMap(c =>
  unmetTargetsForMetrics(c.variant, rawMorphology[c.key]).map(f => ({ variant: c.variant, source: 'node', ...f }))
)

// --- Chrome headless (CDP) fuer die Browser-Messreihe -----------------------
function freePort () {
  return new Promise((resolve, reject) => {
    const s = http.createServer()
    s.on('error', reject)
    s.listen(0, '127.0.0.1', () => { const p = s.address().port; s.close(() => resolve(p)) })
  })
}
const types = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8', '.json': 'application/json', '.css': 'text/css; charset=utf-8' }
const srv = http.createServer((req, res) => {
  const u = decodeURIComponent((req.url || '/').split('?')[0])
  if (u === '/__blank') { res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' }); res.end('<!doctype html><meta charset="utf-8"><title>measure</title>'); return }
  const f = path.join(root, u)
  if (!f.startsWith(root)) { res.writeHead(403); res.end(); return }
  fs.readFile(f, (e, d) => {
    if (e) { res.writeHead(404); res.end('nf'); return }
    res.writeHead(200, { 'Content-Type': types[path.extname(f)] || 'application/octet-stream', 'Cache-Control': 'no-store' })
    res.end(d)
  })
})
const httpPort = await freePort()
await new Promise((resolve, reject) => { srv.once('error', reject); srv.listen(httpPort, '127.0.0.1', resolve) })
const dbgPort = await freePort()
const chromePath = process.env.CHROME || (fs.existsSync('/tmp/pw-browsers/chromium_headless_shell-1260/chrome-headless-shell-linux64/chrome-headless-shell')
  ? '/tmp/pw-browsers/chromium_headless_shell-1260/chrome-headless-shell-linux64/chrome-headless-shell'
  : 'C:/Program Files/Google/Chrome/Application/chrome.exe')
const prof = path.join(process.env.TEMP || '/tmp', 'ruhr-citygen121-manifest-profile')
fs.rmSync(prof, { recursive: true, force: true })
const chrome = spawn(chromePath, [
  '--headless=new', '--remote-debugging-port=' + dbgPort, '--user-data-dir=' + prof,
  '--no-sandbox', '--disable-dev-shm-usage', '--enable-unsafe-swiftshader', '--use-gl=angle', '--use-angle=swiftshader',
  '--ignore-gpu-blocklist', '--no-first-run', '--no-default-browser-check', '--window-size=1280,860', 'about:blank',
], { stdio: 'ignore' })
const sleep = ms => new Promise(r => setTimeout(r, ms))

const browserExpr = `(async () => {
  const { generateCity } = await import('/RuhrCity/src/city/city-generator.js');
  const { resolveMapSelection, buildOrganicGenerationInput } = await import('/RuhrCity/src/maps/map-manager.js');
  const { attachParcelPlan } = await import('/RuhrCity/src/parcels/parcel-generator.js');
  const { attachBuildingPlan } = await import('/RuhrCity/src/buildings/building-generator.js');
  const { measureMorphology } = await import('/tests/helpers/morphology-metrics.mjs');
  const summarize = ${summarizeMorphology.toString()};
  // Dieselbe Feldliste wie in Node (cityValues), per toString() eingebettet.
  const cityValues = ${cityValues.toString()};
  const out = {};
  for (const c of ${JSON.stringify(citySpecs)}) {
    const city = generateCity(buildOrganicGenerationInput(resolveMapSelection({ kind: 'organic', variant: c.variant })));
    const pp = attachParcelPlan(city);
    const plan = attachBuildingPlan(city);
    out[c.key] = { ...cityValues(city, pp, plan), morphology: summarize(measureMorphology(pp, plan)) };
  }
  return out;
})()`

let browserValues = null
let browserUa = ''
try {
  let wsUrl = null
  for (let i = 0; i < 100 && !wsUrl; i++) {
    try {
      const l = await (await fetch('http://127.0.0.1:' + dbgPort + '/json/list')).json()
      const t = l.find(x => x.type === 'page')
      if (t) wsUrl = t.webSocketDebuggerUrl
    } catch {}
    if (!wsUrl) await sleep(250)
  }
  if (!wsUrl) throw new Error('Chrome-CDP nicht erreichbar')
  const ws = new WebSocket(wsUrl)
  await new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej })
  let id = 0
  const pend = new Map()
  ws.onmessage = ev => {
    const m = JSON.parse(ev.data)
    if (m.id && pend.has(m.id)) { pend.get(m.id)(m); pend.delete(m.id) }
  }
  const send = (method, params = {}) => new Promise(res => { const i = ++id; pend.set(i, res); ws.send(JSON.stringify({ id: i, method, params })) })
  await send('Page.enable')
  await send('Runtime.enable')
  await send('Page.navigate', { url: 'http://127.0.0.1:' + httpPort + '/__blank' })
  for (let i = 0; i < 100; i++) {
    const r = await send('Runtime.evaluate', { expression: 'document.readyState', returnByValue: true })
    if (r.result && r.result.result && r.result.result.value === 'complete') break
    await sleep(150)
  }
  const ua = await send('Runtime.evaluate', { expression: 'navigator.userAgent', returnByValue: true })
  browserUa = (ua.result && ua.result.result && ua.result.result.value) || ''
  console.error('Chrome-Messung ...')
  const r = await send('Runtime.evaluate', { expression: browserExpr, awaitPromise: true, returnByValue: true, timeout: 900000 })
  if (r.result && r.result.exceptionDetails) throw new Error('Browser-Messung: ' + JSON.stringify(r.result.exceptionDetails.exception || r.result.exceptionDetails))
  browserValues = r.result && r.result.result ? r.result.result.value : null
  if (!browserValues) throw new Error('Browser-Messung lieferte keine Werte')
  console.error('  browser ok', Object.keys(browserValues).join(','))
  try { ws.close() } catch {}
} finally {
  try { chrome.kill() } catch {}
  try { srv.close() } catch {}
  await sleep(250)
  try { fs.rmSync(prof, { recursive: true, force: true }) } catch {}
}

// --- Manifest zusammenstellen ------------------------------------------------
const genFiles = [
  'src/city/city-generator.js', 'src/city/city-parameters.js', 'src/city/organic-road-generator.js',
  'src/parcels/parcel-generator.js', 'src/buildings/building-generator.js',
  'src/buildings/complex-fit.js', 'src/morphology/profiles.js',
]
const intFiles = [
  'src/releases/city-release.js', 'src/maps/map-manager.js', 'src/maps/map-menu-ui.js', 'src/maps/map-preview.js',
  'src/traffic/drive-model.js', 'src/traffic/traffic-viewer.js', 'src/traffic/traffic-camera.js', 'traffic-sim.html',
]
const files = {
  generator: Object.fromEntries(genFiles.map(f => [f, meta(f)])),
  integration: Object.fromEntries(intFiles.map(f => [f, meta(f)])),
}

const siteFiles = []
const walk = dir => {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, e.name)
    if (e.isDirectory()) walk(full)
    else siteFiles.push(path.relative(root, full).split(path.sep).join('/'))
  }
}
walk(path.join(root, 'site'))
const protectedFiles = {
  'src/traffic/drive-model.js': files.integration['src/traffic/drive-model.js'],
  'src/maps/map-preview.js': files.integration['src/maps/map-preview.js'],
  'src/traffic/traffic-camera.js': files.integration['src/traffic/traffic-camera.js'],
  'traffic-sim.html': files.integration['traffic-sim.html'],
  'server.mjs': { sha256: sha256(fs.readFileSync(path.join(root, 'server.mjs'))), bytes: fs.statSync(path.join(root, 'server.mjs')).size },
}
for (const rel of siteFiles.sort()) {
  const buf = fs.readFileSync(path.join(root, rel))
  protectedFiles[rel] = { sha256: sha256(buf), bytes: buf.length }
}
const historicalManifests = {}
for (const h of CITY_GENERATION_HISTORY) {
  const buf = read(h.manifest)
  historicalManifests[h.manifest] = { version: h.version, sha256: sha256(buf), bytes: buf.length }
}
const ruhrCityHtmlSha = sha256(fs.readFileSync(path.join(ruhr, 'RuhrCity.html')))
const chromeVersion = (browserUa.match(/Chrome\/([0-9.]+)/) || [])[1] || 'unbekannt'

const cities = CITY_GENERATION_CITIES.map(c => {
  const sel = resolveMapSelection({ kind: 'organic', variant: c.variant })
  return {
    key: c.key,
    variant: c.variant,
    name: c.label,
    seed: sel.seed,
    params: { ...sel.params },
    node: nodeValues[c.key],
    browser: browserValues[c.key],
  }
})

const manifest = {
  schema: 'ruhrcity.citygen.release/1',
  id: CITY_GENERATION_ID,
  version: CITY_GENERATION_VERSION,
  releasedAt: CITY_GENERATION_RELEASED_AT,
  base: CITY_GENERATION_BASE,
  supersedes: 'ruhrcity-citygen-1.2.0',
  description: 'Versionierte, organisch generierte Stadt fuer RuhrCity mit organischer Grundstuecks- und Bauflaechengenerierung (CityGen 1.1), organischer Gebaeudeplatzierung (CityGen 1.2) und Stadtmorphologie und Gebaeudeproportionen (CityGen 1.2.1). Die vier benannten Staedte entstehen unveraendert aus der Stadtgenerierung 1.0.0 (Strassen, Bloecke, Altgebaeude, Kennzahlen und Stadtsignaturen bleiben gleich). CityGen 1.2.1 ist eine additive Planungsschicht: Parcel-Plan 1.2 erzeugt Kern-Reihenparzellen entlang von Strassenstreifen mit Blockhoefen und Platzparzellen sowie groessere Garten-, Industrie- und Gewerbegrundstuecke; Building-Plan 1.2.1 platziert Reihenhaeuser, Villen mit Garage/Terrasse/Balkon, groessere Hallen mit funktionalen Yard-Flaechen und getrennte Einrichtungsgebaeude; Building-Plan 1.2.2 ergaenzt gedrehte Gebaeudeausrichtungen, mehrteilige verbundene Hallen- und Einrichtungsgrundrisse mit additiven Layouts, feste funktionale Ladezonen mit Rangier- und Lagerflaeche, Dienstbaender und Flaechendeckel je Einrichtungsart. Grundstuecksflaeche, Baufenster und Gebaeudeflaeche bleiben getrennte Daten; Schutz-Hashes belegen die unveraenderte Stadt 1.0.0 und die geschuetzten Fahrzeug- und Seitendateien.',
  entryPoints: {
    menu: 'RuhrCity.html',
    viewer: 'traffic-sim.html',
    legacy: 'RuhrCity.html (Legacy-Grid, unveraendert auswaehlbar)',
    startFlow: 'RuhrCity.html: Hauptmenue (Singleplayer / Multiplayer / Einstellungen) -> Stadt waehlen (Standard: Organische Stadt 1.2.1) -> Spiel starten',
    viewerQueryExample: 'traffic-sim.html?vehicles=100&map=organic&variant=metropolis&seed=71023&layer=auto&follow=1&play=1',
    parcelOverviewQuery: 'traffic-sim.html?map=organic&variant=metropolis&seed=71023&parcelView=1',
    parcelsHiddenQuery: 'traffic-sim.html?map=organic&variant=metropolis&seed=71023&parcels=0',
  },
  viewerFeatures: [
    'Startbildschirm in drei Schritten: Hauptmenue (Singleplayer / Multiplayer / Einstellungen), Stadt waehlen mit 2D-Vorschau aus demselben Generator wie die 3D-Ansicht, Einstellungen (Grafikqualitaet, Grafikstil, Ton)',
    'Organische Stadt 1.2.1 ist beim frischen Start vorgewaehlt; Legacy-Grid bleibt unveraendert waehlbar; Multiplayer bleibt dem Legacy-Grid vorbehalten (Hinweis im Startmenue)',
    '3D-Stadtansicht mit Strassen, platzierten Gebaeuden (CityGen 1.2.1), Ampeln, Parkhaeusern, Ebenen und Live-Verkehr',
    'Platzierte Gebaeude in der 3D-Ansicht: neun Gebaeudetypen, sechs vorkommende Formen (Rechteck, L, T, U, Innenhof, Campus), Reihenhaeuser mit Parteiwaenden, Villen, Giebel-, Walm- und Flachdaecher, Fassaden- und Fensterbaender, Garagen, Terrassen, Balkone, Parkflaechen, Zufahrten, Yard-Teile (Lager, Ladezone, Rangieren) und Innenhoefe; die Kollision im Fahrmodus nutzt die einzelnen Baukoerper der Gebaeude (src/traffic/drive-model.js unveraendert)',
    'Spielbarer Fahrmodus Selbst fahren (play=1): eigenes Fahrzeug mit W/A/S/D, Leertaste Handbremse, R zuruecksetzen, Esc beenden; Verfolgerkamera, HUD und Kollision mit Gebaeuden, Parkhaeusern und KI-Fahrzeugen',
    'Button Stadtuebersicht: ganze Stadt von schraeg oben mit sichtbaren Gebaeuden, unabhaengig vom Fokusfahrzeug (erhalten)',
    'Grundstuecke direkt in der 3D-Ansicht: farbige Grundstuecksflaechen (Flaechenart), duenne Grenzlinien; Umschalter Grundstuecke anzeigen (parcels=0 blendet aus)',
    'Button Grundstuecksuebersicht (parcelView=1): ganze Stadt steil von oben, Gebaeude ausgeblendet, kraeftige Grundstuecksflaechen und -grenzen, zusaetzlich Baufenster (mogliche Gebaeudeflaechen) und Einrichtungsnamen; Legende der Flaechenarten und Liste der reservierten Einrichtungen im Panel',
    'Varianten-, Seed- und Parameterwechsel direkt in der 3D-Ansicht (Karte laden / Neu starten); der Fahrmodus bleibt dabei aktiv; neuer Seed erzeugt einen neuen Grundstuecks- und Gebaeudeplan',
    'Vorschau im Startmenue zeigt Grundstuecks- und Gebaeudekennzahlen (Anzahl Gebaeude, Typen, bebaute Grundstuecke, Gebaeudeplan-Version und -Signatur)',
    'Anzeige der Stadtversion 1.2.1, des Grundstuecksplans (parcel-plan-1.2), des Gebaeudeplans (building-plan-1.2.2) und der Morphologie (morphology-1.2.1) in Menue, Panel, Diagnose-API und URL-Parametern (map/variant/seed/play/parcelView/parcels)',
  ],
  cityVersion: {
    id: CITY_GENERATION_ID,
    version: CITY_GENERATION_VERSION,
    releaseDate: CITY_GENERATION_RELEASED_AT,
    module: 'src/releases/city-release.js',
    manifest: CITY_RELEASE_MANIFEST,
    history: CITY_GENERATION_HISTORY.map(h => ({ version: h.version, id: h.id, manifest: h.manifest })),
    parcelPlan: { id: PARCEL_PLAN_ID, version: PARCEL_PLAN_VERSION, module: 'src/parcels/parcel-generator.js' },
    buildingPlan: { id: BUILDING_PLAN_ID, version: BUILDING_PLAN_VERSION, module: 'src/buildings/building-generator.js' },
    morphology: { id: MORPHOLOGY_VERSION, version: MORPHOLOGY_VERSION, module: 'src/morphology/profiles.js' },
  },
  files,
  unchangedProtected: {
    note: 'Legacy-Spielmodule, Fahrzeugphysik (src/traffic/drive-model.js), Kartendarstellung (src/maps/map-preview.js), Kamera (src/traffic/traffic-camera.js), traffic-sim.html, server.mjs, site/* und die historischen Manifeste 1.0.0/1.1.0/1.2.0 wurden fuer diese Veroeffentlichung nicht geaendert. Stadtkern (src/city/*) und RuhrCity.html sind bytegleich zu 1.2.0 (und 1.0.0). Parcel-Plan 1.2 und Building-Plan 1.2.2 sind additive Weiterentwicklungen der Planungsschichten; city.buildings, city.signature, Strassen und Bloecke bleiben unveraendert.',
    ruhrCityHtmlSha256: ruhrCityHtmlSha,
    cityCoreFilesUnchanged: true,
    cityCoreHashesUnchangedFrom: 'ruhrcity-citygen-1.0.0',
    driveModelSha256UnchangedFrom: 'ruhrcity-citygen-1.1.0',
    parcelPlanChangedFrom: 'ruhrcity-citygen-1.2.0',
    buildingPlanChangedFrom: 'ruhrcity-citygen-1.2.0',
    protectedFiles,
    historicalManifests,
  },
  generationEnvironments: {
    note: 'Der Generator ist deterministisch je JavaScript-Engine, aber nicht engine-uebergreifend byteidentisch (unterschiedliche Math.sin/cos-Ergebnisse in V8-Builds). Beide Messreihen sind daher getrennt aufgefuehrt; die Signatur ist ein Engine-Sollwert, kein engine-uebergreifender Schluessel.',
    node: { runtime: 'Node.js ' + process.version, v8: process.versions.v8 },
    browser: { runtime: 'Chrome ' + chromeVersion + ' (Headless, SwiftShader)', v8: 'siehe Browser-Messung', userAgent: browserUa },
  },
  parcelPlan: {
    version: PARCEL_PLAN_VERSION,
    id: PARCEL_PLAN_ID,
    description: 'Organische Grundstuecks- und Bauflaechenplanung als additive, reine Schicht auf dem bestehenden Stadtmodell (Stadtgenerierung 1.0.0). CityGen 1.2.1: Kernbloecke werden ueber Strassenfronten in Randstreifen geschnitten und senkrecht zur Referenzlinie in Reihenparzellen (coreRow, volle Breite bis zur Parte iwand) geteilt; Ecken reichen bis zur Winkelhalbierenden, die verbleibende Blockinnenflaeche wird als Blockhof (courtyards, courtyardArea) gefuehrt, 4-8 % der Kernparzellen sind Platz-/Gruenparzellen (corePlaza); einzelne Kernparzellen bleiben freistehend (coreStandalone). Garten-, Industrie-, Logistik- und Gewerbegrundstuecke folgen Groessenklassen (lotClass) und Variantenprofilen; Zuschnitt und Baufenster bleiben organisch, jede Parzelle hat direkten Strassenzugang. Additive Felder: morphology, lotClass, partyWallEdges, rowGroup; Blockplan courtyards/courtyardArea. Die Stadtgenerierung selbst (Strassen, Bloecke, Gebaeude, Signaturen) bleibt unveraendert.',
    settings: PARCEL_SETTINGS,
    zones: PARCEL_ZONES,
    kinds: PARCEL_KIND_ORDER.map(k => ({ key: k, ...PARCEL_KINDS[k] })),
    facilityTypes: FACILITY_TYPE_ORDER.map(k => ({ key: k, ...FACILITY_TYPES[k] })),
    determinism: 'Je Seed deterministisch: gleicher Seed -> gleiche Parzellen, Einrichtungen und Signatur; verschiedene Seeds -> andere Aufteilung. Signatur je JavaScript-Engine (Node/Chrome) getrennt aufgefuehrt (Gleitkomma in V8-Builds), wie bei der Stadtsignatur.',
  },
  buildingPlan: {
    version: BUILDING_PLAN_VERSION,
    id: BUILDING_PLAN_ID,
    module: 'src/buildings/building-generator.js',
    complexFitModule: 'src/buildings/complex-fit.js',
    description: 'Organische Gebaeudeplatzierung als additive, reine Schicht auf Stadtgenerierung 1.0.0 und Parcel-Plan 1.2. Je bebaubarem Grundstueck wird hoechstens ein Gebaeude geplant. CityGen 1.2.1 ergaenzt Reihenhaeuser im Kern (rowHouse, townhouse, urbanBlock, rowShop) mit voller Breite bis zur Parte iwand, gemeinsamer Frontlinie und Tiefe sowie row.partyWalls, die neuen Untertypen compactHouse, house, villa und rowShop, groessenabhaengige Flaechenziele, Villen mit Garage, Terrasse und Balkonen, groessere Industrie- und Logistikhallen mit funktionalen Yard-Flaechen (yardParts, outdoorUse: Lager, Ladezone, Rangieren) und getrennt ausgewiesene Einrichtungsgebaeude. Building-Plan 1.2.2 (innerhalb von CityGen 1.2.1) ergaenzt: gedrehte Gebaeudeausrichtung im Grundstuecksrahmen (frame.axisKind), mehrteilige physisch verbundene Hallen- und Einrichtungsgrundrisse (Hauptteil >= 12 m, Anbauteile >= 80 m2, gemeinsame Wand >= 6 m oder Verbindungsgang 4-10 m breit, >= 8 m tief, >= 80 m2), additive Layouts (komplex-fit.js: hallRect/hallL/hallT/hallU/hallStepped/hallTwin/hallComplex, lWing/tWing/uWing/stepped/twin/complex/campusWing/campusBasic/campusTwin/courtyard), funktionale Ladezone je Halle (Regellaenge 12 m, Ausnahme >= 6 m bei kuerzerer Wand, Tiefe 2,5-4 m) mit garantierter Rangier- und Lagerflaeche, Dienstband in Industrie- und Logistikzonen, harte Flaechenobergrenzen je Einrichtungsart ohne kuenstliche Aufblaehung sowie unveraenderte sechs Formnamen. Parken, Zufahrt, Yard und Nebengebaeude ueberlappen nicht mit Gebaeuden und bleiben im Grundstueck; Einfamilienhaeuser mit Parken haben eine freie Zufahrt. Keine Aenderung an city.buildings (Altgebaeude 1.0.0), city.parcels, city.parcelPlan oder city.signature.',
    types: BUILDING_TYPE_ORDER.map(k => ({ key: k, ...BUILDING_TYPES[k] })),
    publicSubtypes: Object.entries(PUBLIC_BUILDING_SUBTYPES).map(([key, label]) => ({ key, label })),
    shapes: [{ key: 'rect', label: 'Rechteck' }, { key: 'lShape', label: 'L-Form' }, { key: 'tShape', label: 'T-Form' }, { key: 'uShape', label: 'U-Form' }, { key: 'courtyard', label: 'Innenhof' }, { key: 'campus', label: 'Campus' }],
    layouts: LAYOUT_DEFS,
    complexLayouts: COMPLEX_LAYOUTS,
    hallLayoutOrder: HALL_LAYOUT_ORDER,
    facilityLayoutOrder: FACILITY_LAYOUT_ORDER,
    facilityAreaCaps: FACILITY_AREA_CAPS,
    loadingZoneRule: { standardLength: 12, exceptionMinLength: 6, exceptionWhen: 'Hallenwand kuerzer als 12 m', depthRange: [2.5, 4], gapRange: [0.2, 0.95], uses: ['ladezone', 'rangieren', 'lager'], rangierenGuaranteed: true, lagerGuaranteed: true },
    facilityTypeMapping: { university: 'publicBuilding/university', hospital: 'publicBuilding/hospital', school: 'publicBuilding/school', kindergarten: 'publicBuilding/kindergarten', station: 'publicBuilding/station', administration: 'publicBuilding/administration', supermarket: 'supermarket', mall: 'shop/mall', logisticsHub: 'warehouse', industryPark: 'industrialHall' },
    zoneRules: { singleFamily: ['singleFamilyHouse'], residential: ['apartmentHouse', 'apartmentBlock'], downtownCore: ['officeBuilding', 'apartmentBlock', 'shop'], commercial: ['officeBuilding', 'shop', 'apartmentHouse', 'supermarket'], industrial: ['industrialHall', 'warehouse'], logistics: ['warehouse', 'industrialHall'] },
    specs: TYPE_SPECS,
    subtypeSpecs: SUBTYPE_SPECS,
    limit: 'Nicht jedes bebaubare Grundstueck erhaelt ein Gebaeude: sehr schmale oder keilfoermige Baufenster, in denen keine der sechs Formen mit Mindestgroesse und Abstaenden gueltig passt, bleiben unbebaut (unplacedBuildable, Grund "keine passende Form im Baufenster"). Alle Einrichtungsgrundstuecke werden bebaut. Die Kennzahlen je Stadt stehen unter cities[node|browser].building; die Abweichung zwischen Node und Chrome bleibt wie bei Stadt/Grundstuecken auf Gleitkomma-Grenzfaelle beschraenkt.',
  },
  morphology: {
    version: MORPHOLOGY_VERSION,
    module: 'src/morphology/profiles.js',
    description: 'Reine Morphologie-Profile fuer Stadtvarianten (2.5 A-F des Plans): Reihenprofile (Geschosse, Frontabstand, Bautiefe, Parzellenbreite), Garten-/Villenprofile und Kern-Gewerbegrenze. Gemessen mit tests/measure-morphology.mjs; geprueft mit tests/city-morphology.test.mjs.',
    rowProfiles: ROW_PROFILES,
    coreCommercialTLimit: CORE_COMMERCIAL_T_LIMIT,
    targets: { ...PLAN_TARGETS, knownUnmetTargets },
    measuredBy: 'tests/measure-morphology.mjs',
    verifiedBy: 'tests/city-morphology.test.mjs',
  },
  cities,
  verification: {
    nodeTests: ['tests/city-release.test.mjs', 'tests/city-morphology.test.mjs', 'tests/building-plan.test.mjs', 'tests/parcel-plan.test.mjs', 'tests/drive-model.test.mjs', 'tests/phase8-integration.test.mjs', 'tests/city-phase2a.test.mjs', 'tests/ruhrcity-modules.test.mjs', 'tests/traffic-routing.test.mjs', 'tests/ruhrcity-physics.test.mjs'],
    measurementScript: 'tests/measure-morphology.mjs',
    hallFitMeasurementScript: 'tests/measure-hall-fit.mjs',
    browserSmoke: 'tests/phase8-browser-smoke.mjs',
    buildingFloorplansReport: 'docs/reports/phase-citygen-v1.2.1-gebaeudegrundrisse.md',
    visualReview: 'docs/reports/phase-citygen-v1.2.1-gebaeudegrundrisse.md',
    screenshots: 'docs/reports/phase-citygen-v1.2.1/',
    browserMeasurements: 'docs/reports/phase-citygen-v1.2.1-gebaeudegrundrisse.md',
  },
}

fs.writeFileSync(path.join(ruhr, CITY_RELEASE_MANIFEST), JSON.stringify(manifest, null, 2) + '\n')
console.error('Manifest geschrieben:', CITY_RELEASE_MANIFEST, 'node', process.version, 'chrome', chromeVersion)
