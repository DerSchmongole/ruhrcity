// Startbildschirm und Kartenauswahl (Legacy-Grid / Organische Grossstadt),
// Vorschau, Name, Groesse, Seed und Generierungsparameter. Die UI verwendet
// ausschliesslich den zentralen Map-Manager.
//
// Ablauf des Starts (Aufbau in diesem Modul, RuhrCity.html bleibt unveraendert):
//   1. Hauptmenue: Singleplayer / Multiplayer / Einstellungen
//   2. Einrichtung: Karte (Standard ist die Organische Stadt 1.0.0), Modus,
//      Spieleranzahl und "Spiel starten"
//   3. Einstellungen: Grafikqualitaet, Grafikstil und Ton
import {
  MAP_KINDS,
  ORGANIC_VARIANT_LIST,
  ORGANIC_PARAM_KEYS,
  resolveMapSelection,
  updateMapSelection,
  parseMapSelection,
  applyMapSelectionToParams,
  buildMapLaunchUrl,
  buildMenuReturnUrl,
  getMapPreview,
  describeMapSelection,
  resolveOrganicFormSelection,
} from './map-manager.js'
import { drawMapPreview } from './map-preview.js'
import { markActive } from '../ui/dom.js'
import { CITY_GENERATION_VERSION } from '../releases/city-release.js'

const PARAM_FIELDS = [
  { key: 'roadDensity', label: 'Strassendichte', step: '0.01' },
  { key: 'districtCount', label: 'Viertel', step: '1' },
  { key: 'buildingCount', label: 'Gebaeude', step: '10' },
  { key: 'averageBuildingHeight', label: 'Ø Gebaeudehoehe (m)', step: '1' },
  { key: 'mainRoads', label: 'Hauptachsen', step: '1' },
  { key: 'sideRoads', label: 'Nebenachsen', step: '1' },
  { key: 'openSpaceShare', label: 'Freiflaechenanteil', step: '0.01' },
  { key: 'infrastructureShare', label: 'Infrastrukturanteil', step: '0.01' },
]

// Standard-Karte beim frischen Start: die aktuelle organische Stadt.
const DEFAULT_ORGANIC_START = Object.freeze({ kind: 'organic', variant: 'metropolis' })

export function installMapMenu(ctx, root = document) {
  const doc = root
  const win = doc.defaultView || (typeof window !== 'undefined' ? window : null)
  const byId = id => doc.getElementById(id)
  const select = byId('mapSelect')
  const startBtn = byId('start')
  if (!select) return null
  if (win && win.__RUHR_MAP__ && win.__RUHR_MAP__.installed) return win.__RUHR_MAP__

  const mapButtons = [...doc.querySelectorAll('.mapOpt')]
  const variantSelect = byId('mapVariant')
  const seedInput = byId('mapSeed')
  const sizeInput = byId('mapSize')
  const paramInputs = {}
  for (const field of PARAM_FIELDS) paramInputs[field.key] = byId('map_' + field.key)
  const summaryEl = byId('mapSummary')
  const organicSub = byId('mapOrganicSub')
  const paramsBox = byId('mapParams')
  const statsEl = byId('mapStats')
  const noteEl = byId('mapPreviewNote')
  const canvas = byId('mapPreview')
  const previewWrap = byId('mapPreviewWrap')
  const previewBox = byId('mapPreviewBox')
  const errorEl = byId('mapError')

  const menu = byId('menu')
  const header = menu && menu.firstElementChild ? menu.firstElementChild : null
  const lookRow = byId('look')
  const modeRow = byId('mode')
  const netRow = byId('net')
  const mpPanel = byId('mpPanel')
  const keysBox = byId('keys')
  const soundBtn = byId('sound')
  const qualityBtn = byId('quality')
  const netButtons = [...doc.querySelectorAll('.netOpt')]
  const presets = Array.isArray(ctx && ctx.presets) && ctx.presets.length ? ctx.presets : ['Schnell', 'Hoch', 'Ultra']

  const search = win?.location?.search || ''
  const query = new URLSearchParams(search)
  const fromPauseMenu = query.get('mapMenu') === '1'
  const hasMapParams = query.has('map') || query.has('variant') || query.has('seed') || query.has('mapSize') ||
    ORGANIC_PARAM_KEYS.some(key => query.has(key))
  // Frischer Start ohne Kartenparameter: Organische Stadt 1.0.0 (Ruhr-Metropole)
  // ist vorgewaehlt. Aus dem Pausenmenue ("Karte wechseln", ?mapMenu=1) bleibt
  // das Legacy-Grid vorgewaehlt, solange die URL keine andere Karte verlangt.
  let selection = hasMapParams
    ? parseMapSelection(query, { defaultKind: 'legacy' })
    : (fromPauseMenu ? resolveMapSelection({ kind: 'legacy' }) : resolveMapSelection(DEFAULT_ORGANIC_START))
  let organicMemory = null
  if (selection.kind === MAP_KINDS.ORGANIC) organicMemory = selection
  let preview = null
  let previewTimer = 0
  let netTimer = 0
  let startReady = false
  let step = 'home'

  if (variantSelect) {
    variantSelect.innerHTML = ''
    for (const v of ORGANIC_VARIANT_LIST) {
      const opt = doc.createElement('option')
      opt.value = v.key
      opt.textContent = v.label
      variantSelect.append(opt)
    }
    const custom = doc.createElement('option')
    custom.value = 'custom'
    custom.textContent = 'Benutzerdefiniert'
    variantSelect.append(custom)
  }

  // -------------------------------------------------------------------------
  // Startbildschirm in drei Schritten aufbauen
  // -------------------------------------------------------------------------
  const make = (tag, cls, text) => {
    const node = doc.createElement(tag)
    if (cls) node.className = cls
    if (text !== undefined) node.textContent = text
    return node
  }
  let startHome = null
  let startSetup = null
  let startSettings = null
  let setupTitle = null
  let setupNote = null
  let setupBackBtn = null
  let settingsBackBtn = null
  let setSoundBtn = null
  const setQualityButtons = []

  if (menu) {
    // Schritt 1: Hauptmenue mit Singleplayer, Multiplayer und Einstellungen.
    startHome = make('div', 'startHome')
    startHome.id = 'startHome'
    startHome.setAttribute('role', 'group')
    startHome.setAttribute('aria-label', 'Hauptmenü')
    startHome.append(make('div', 'homeVersion', 'Stadtgenerierung ' + CITY_GENERATION_VERSION + ' · RuhrCity'))
    const mkHomeBtn = (id, title, sub, primary) => {
      const b = make('button', 'homeBtn' + (primary ? ' primary' : ''))
      b.type = 'button'
      b.id = id
      b.append(make('b', '', title), make('small', '', sub))
      return b
    }
    const homeSolo = mkHomeBtn('homeSolo', 'Singleplayer', 'Organische Stadt ' + CITY_GENERATION_VERSION + ' spielen oder Legacy-Grid wählen', true)
    const homeMulti = mkHomeBtn('homeMulti', 'Multiplayer', 'Raum erstellen oder per Raum-ID beitreten (Legacy-Grid)')
    const homeSettings = mkHomeBtn('homeSettings', 'Einstellungen', 'Grafikqualität, Grafikstil und Ton')
    startHome.append(homeSolo, homeMulti, homeSettings)

    // Schritt 2: Einrichtung mit Kartenwahl links und Start/Optionen rechts.
    startSetup = make('div', 'startSetup')
    startSetup.id = 'startSetup'
    startSetup.hidden = true
    const setupTop = make('div', 'setupTop')
    setupBackBtn = make('button', 'backBtn', '← Hauptmenü')
    setupBackBtn.type = 'button'
    setupBackBtn.id = 'setupBack'
    setupTitle = make('span', 'setupTitle', 'Singleplayer · Stadt wählen')
    setupTitle.id = 'setupTitle'
    setupTop.append(setupBackBtn, setupTitle)
    const setupGrid = make('div', 'setupGrid')
    setupGrid.append(select)
    const setupSide = make('div', 'setupSide')
    if (startBtn) setupSide.append(startBtn)
    if (modeRow) setupSide.append(modeRow)
    if (netRow) setupSide.append(netRow)
    if (mpPanel) setupSide.append(mpPanel)
    setupNote = make('p', 'setupNote')
    setupNote.id = 'setupNote'
    setupSide.append(setupNote)
    if (keysBox) {
      const keyHelp = make('details', 'keyHelp')
      keyHelp.id = 'keyHelp'
      keyHelp.append(make('summary', '', 'Steuerung Legacy-Grid'))
      keyHelp.append(keysBox)
      setupSide.append(keyHelp)
    }
    setupGrid.append(setupSide)
    startSetup.append(setupTop, setupGrid)

    // Schritt 3: Einstellungen (Grafikqualitaet, Grafikstil, Ton).
    startSettings = make('div', 'startSettings')
    startSettings.id = 'startSettings'
    startSettings.hidden = true
    const setTop = make('div', 'setupTop')
    settingsBackBtn = make('button', 'backBtn', '← Hauptmenü')
    settingsBackBtn.type = 'button'
    settingsBackBtn.id = 'settingsBack'
    setTop.append(settingsBackBtn, make('span', 'setupTitle', 'Einstellungen'))
    const qualityRow = make('div', 'setRow')
    qualityRow.append(make('span', 'setLabel', 'Grafikqualität'))
    const qualityOpts = make('div', 'setOpts')
    presets.forEach((label, i) => {
      const b = make('button', 'setOpt', String(label))
      b.type = 'button'
      b.dataset.q = String(i)
      b.addEventListener('click', () => {
        applyQuality(i)
        refreshSettings()
      })
      setQualityButtons.push(b)
      qualityOpts.append(b)
    })
    qualityRow.append(qualityOpts)
    startSettings.append(setTop, qualityRow)
    if (lookRow) startSettings.append(lookRow)
    const soundRow = make('div', 'setRow')
    soundRow.append(make('span', 'setLabel', 'Ton'))
    setSoundBtn = make('button', 'setOpt', 'Ton: An')
    setSoundBtn.type = 'button'
    setSoundBtn.id = 'startSoundBtn'
    setSoundBtn.addEventListener('click', () => {
      if (soundBtn) soundBtn.click()
      refreshSettings()
    })
    soundRow.append(setSoundBtn)
    startSettings.append(soundRow)
    startSettings.append(make('p', 'setHint', 'Änderungen werden sofort übernommen und gespeichert. Im Legacy-Spiel sind dieselben Optionen auch über ESC → Einstellungen erreichbar.'))

    // Reihenfolge im Menue: Kopf, Hauptmenue, Einrichtung, Einstellungen.
    const insertAfter = (node, anchor) => {
      if (anchor && anchor.parentNode === menu) menu.insertBefore(node, anchor.nextSibling)
      else menu.append(node)
    }
    insertAfter(startHome, header)
    insertAfter(startSetup, startHome)
    insertAfter(startSettings, startSetup)
    if (menu.dataset) menu.dataset.step = step

    if (homeSolo) homeSolo.addEventListener('click', () => { setMultiplayer(false); showStep('setup') })
    if (homeMulti) homeMulti.addEventListener('click', () => { setMultiplayer(true); showStep('setup') })
    if (homeSettings) homeSettings.addEventListener('click', () => showStep('settings'))
    if (setupBackBtn) setupBackBtn.addEventListener('click', () => showStep('home'))
    if (settingsBackBtn) settingsBackBtn.addEventListener('click', () => showStep('home'))
  }
  for (const b of netButtons) {
    b.addEventListener('click', () => {
      clearTimeout(netTimer)
      netTimer = setTimeout(() => refreshSetupTexts(), 0)
    })
  }
  qualityBtn?.addEventListener('click', () => { if (step === 'settings') refreshSettings() })
  soundBtn?.addEventListener('click', () => { if (step === 'settings') refreshSettings() })

  function showStep(next) {
    step = next === 'setup' || next === 'settings' ? next : 'home'
    if (startHome) startHome.hidden = step !== 'home'
    if (startSetup) startSetup.hidden = step !== 'setup'
    if (startSettings) startSettings.hidden = step !== 'settings'
    if (menu && menu.dataset) menu.dataset.step = step
    if (step === 'setup') {
      refreshSetupTexts()
      if (selection.kind === MAP_KINDS.ORGANIC && !preview) schedulePreview(0)
    }
    if (step === 'settings') refreshSettings()
  }

  function isMultiplayer() {
    const mp = netButtons.find(b => b.dataset.net === '1')
    if (mp && mp.classList) return mp.classList.contains('active')
    return !!(mpPanel && !mpPanel.hidden)
  }

  function setMultiplayer(on) {
    const btn = netButtons.find(b => b.dataset.net === (on ? '1' : '0'))
    if (btn) {
      const active = btn.classList && btn.classList.contains('active')
      if (!active) {
        if (typeof btn.onclick === 'function') btn.click()
        else {
          for (const b of netButtons) b.classList.toggle('active', b === btn)
          if (mpPanel) mpPanel.hidden = !on
        }
      }
    } else if (mpPanel) {
      mpPanel.hidden = !on
    }
    refreshSetupTexts()
  }

  function applyQuality(q) {
    if (ctx && typeof ctx.chooseGraphics === 'function') {
      try { ctx.chooseGraphics(q) } catch {}
      return
    }
    if (!qualityBtn) return
    for (let i = 0; i < 4 && ctx && ctx.quality !== q; i++) qualityBtn.click()
  }

  function refreshSettings() {
    const current = ctx && Number.isInteger(ctx.quality) ? ctx.quality : 0
    for (const b of setQualityButtons) b.classList.toggle('active', Number(b.dataset.q) === current)
    markActive('.lookOpt[data-look]', 'look', ctx && ctx.realistic ? '1' : '0')
    if (setSoundBtn) {
      const off = soundBtn ? soundBtn.classList.contains('off') : false
      setSoundBtn.textContent = off ? 'Ton: Aus' : 'Ton: An'
      setSoundBtn.classList.toggle('active', !off)
    }
  }

  function setupNoteText() {
    const isOrganic = selection.kind === MAP_KINDS.ORGANIC
    const mp = isMultiplayer()
    if (isOrganic && mp) {
      return {
        text: 'Multiplayer ist derzeit nur mit dem Legacy-Grid verfügbar. Wähle das Legacy-Grid oder stelle auf Singleplayer um.',
        error: true,
      }
    }
    if (isOrganic) {
      return {
        text: 'Organische Stadt ' + CITY_GENERATION_VERSION + ': Du fährst selbst mit W/A/S/D durch die 3D-Stadt. Leertaste = Handbremse, R = zurücksetzen, Esc = Ansicht. Der Live-Verkehr fährt mit; Gebäude, Parkhäuser und Fahrzeuge sind Hindernisse.',
        error: false,
      }
    }
    if (mp) {
      return {
        text: 'Multiplayer (Legacy-Grid): Raum erstellen oder mit einer Raum-ID beitreten. Mitspieler treten demselben Raum bei.',
        error: false,
      }
    }
    return {
      text: 'Legacy-Grid: das bisherige Ruhr City mit Fuß- und Fahrspiel. Die Karte bleibt unverändert wählbar.',
      error: false,
    }
  }

  function refreshSetupTexts() {
    const mp = isMultiplayer()
    if (setupTitle) setupTitle.textContent = (mp ? 'Multiplayer' : 'Singleplayer') + ' · Stadt wählen'
    if (setupNote) {
      const info = setupNoteText()
      if (setupNote.textContent !== info.text) setupNote.textContent = info.text
      setupNote.classList.toggle('err', info.error)
    }
    if (startBtn && startReady) refreshStartLabel()
  }

  function showError(message) {
    if (!errorEl) return
    errorEl.hidden = !message
    errorEl.textContent = message || ''
  }

  function writeControls() {
    const isOrganic = selection.kind === MAP_KINDS.ORGANIC
    for (const btn of mapButtons) {
      const active = btn.dataset.map === (isOrganic ? 'organic' : 'legacy')
      btn.classList.toggle('active', active)
      btn.setAttribute('aria-checked', active ? 'true' : 'false')
    }
    if (paramsBox) paramsBox.hidden = !isOrganic
    if (previewBox) previewBox.hidden = false
    if (isOrganic && selection.params) {
      if (variantSelect) variantSelect.value = selection.variant
      if (seedInput) seedInput.value = String(selection.params.seed)
      if (sizeInput) sizeInput.value = String(selection.params.mapSize)
      for (const field of PARAM_FIELDS) {
        const input = paramInputs[field.key]
        if (input) input.value = String(selection.params[field.key])
      }
    }
  }

  function writeSummary() {
    const isOrganic = selection.kind === MAP_KINDS.ORGANIC
    if (summaryEl) summaryEl.textContent = isOrganic
      ? selection.name + ' · ' + selection.mapSize + ' × ' + selection.mapSize + ' m · Seed ' + selection.seed
      : selection.name + ' · 302 × 302 m'
    if (organicSub) {
      if (organicMemory && organicMemory.kind === MAP_KINDS.ORGANIC) {
        organicSub.textContent = organicMemory.name + ' · ' + organicMemory.mapSize + ' × ' + organicMemory.mapSize + ' m · Seed ' + organicMemory.seed + ' · Stadtversion ' + CITY_GENERATION_VERSION
      } else {
        organicSub.textContent = 'Metropole · 1900 × 1900 m · Seed 71023 · Stadtversion ' + CITY_GENERATION_VERSION
      }
    }
    if (statsEl) {
      if (isOrganic && preview && preview.kind === MAP_KINDS.ORGANIC) {
        const s = preview.stats
        statsEl.textContent = 'Stadtversion ' + CITY_GENERATION_VERSION + ' · ' + preview.name + ' · ' + preview.sizeLabel + ' · Seed ' + preview.seed +
          ' · Signatur ' + (preview.signature || '–') + '\n' +
          s.roads + ' Strassen · ' + s.lanes + ' Spuren · ' + s.intersections + ' Kreuzungen · ' +
          s.buildings + ' Gebaeude · ' + s.parkingGarages + ' Parkhaeuser/Tiefgaragen (' + s.parkingSpots + ' Plaetze) · ' +
          s.oneWayRoads + ' Einbahnstrassen' +
          (preview.parcelStats
            ? '\n' + preview.parcelStats.parcels + ' Grundstuecke auf ' + preview.parcelStats.blocksWithParcels + ' von ' + preview.parcelStats.blocks + ' Bloecken · ' +
              preview.parcelStats.facilities + ' reservierte Einrichtungsgrundstuecke · Grundstuecksplan ' + preview.parcelStats.version + ' (' + preview.parcelStats.signature + ')'
            : '') +
          (preview.buildingStats
            ? '\n' + preview.buildingStats.buildings + ' Gebaeude auf ' + preview.buildingStats.builtParcels + ' von ' + preview.buildingStats.buildableParcels + ' bebaubaren Grundstuecken · ' +
              Math.round(preview.buildingStats.builtArea).toLocaleString('de-DE') + ' m² Bauflaeche · Gebaeudeplan ' + preview.buildingStats.version + ' (' + preview.buildingStats.signature + ')'
            : '') +
          '\n' + describeMapSelection(selection)
      } else if (!isOrganic) {
        statsEl.textContent = 'Legacy-Grid: 302 × 302 m · 38-m-Raster · bestehendes Strassennetz mit Fuss- und Fahrspiel · ' +
          'keine Generierungsparameter noetig.'
      } else {
        statsEl.textContent = 'Vorschau wird erzeugt …'
      }
    }
    if (noteEl) {
      if (preview) {
        noteEl.textContent = preview.kind === MAP_KINDS.LEGACY
          ? 'Schematische Vorschau · 38-m-Raster · 302 × 302 m'
          : 'Stadtversion ' + CITY_GENERATION_VERSION + ' · spielbare 3D-Stadt (Selbst fahren) mit Live-Verkehr · Vorschau aus dem erzeugten Strassennetz · ' + preview.stats.roads + ' Strassen · ' + preview.stats.intersections + ' Kreuzungen · ' + preview.garages.length + ' Parkhaeuser' +
            (preview.parcelStats ? ' · ' + preview.parcelStats.parcels + ' Grundstuecke' : '') +
            (preview.buildingStats ? ' · ' + preview.buildingStats.buildings + ' Gebaeude' : '')
      } else {
        noteEl.textContent = ''
      }
    }
    refreshSetupTexts()
  }



  function renderPreview() {
    try {
      preview = getMapPreview(selection)
      showError('')
    } catch (err) {
      preview = null
      showError('Karte konnte nicht erzeugt werden: ' + (err && err.message ? err.message : String(err)))
    }
    if (canvas) drawMapPreview(canvas, preview, { width: 480, height: 240 })
    writeSummary()
    if (win && win.__RUHR_MAP__ && win.__RUHR_MAP__.installed) win.__RUHR_MAP__.preview = preview
  }

  function schedulePreview(delay = 0) {
    clearTimeout(previewTimer)
    previewTimer = setTimeout(renderPreview, delay)
  }

  function syncUrl() {
    if (!win || !win.location || !win.history?.replaceState) return
    try {
      const url = new URL(win.location.href)
      url.searchParams.delete('mapMenu')
      applyMapSelectionToParams(url.searchParams, selection)
      win.history.replaceState(null, '', url.toString())
    } catch {
      // URL-Synchronisierung ist optional (z. B. bei file://).
    }
  }

  function applySelection(next, options = {}) {
    selection = resolveMapSelection(next)
    if (selection.kind === MAP_KINDS.ORGANIC) organicMemory = selection
    writeControls()
    writeSummary()
    if (options.url !== false) syncUrl()
    if (options.preview !== false) schedulePreview(options.delay ?? 0)
    return selection
  }

  function refreshStartLabel() {
    if (!startBtn) return
    if (startBtn.disabled) return
    startBtn.textContent = selection.kind === MAP_KINDS.ORGANIC
      ? 'ORGANISCHE STADT SPIELEN'
      : 'SPIEL STARTEN'
  }

  function readOrganicInputs() {
    const params = {}
    if (seedInput) params.seed = seedInput.value
    if (sizeInput) params.mapSize = sizeInput.value
    for (const field of PARAM_FIELDS) {
      const input = paramInputs[field.key]
      if (input) params[field.key] = input.value
    }
    const variantValue = variantSelect ? variantSelect.value : 'standard'
    return resolveOrganicFormSelection({ variant: variantValue, params })
  }

  for (const btn of mapButtons) {
    btn.addEventListener('click', () => {
      if (btn.dataset.map === 'organic') {
        const next = organicMemory || resolveMapSelection(DEFAULT_ORGANIC_START)
        applySelection(next)
      } else {
        applySelection({ kind: 'legacy' })
      }
    })
  }

  if (variantSelect) {
    variantSelect.addEventListener('change', () => {
      const v = variantSelect.value
      if (v === 'custom') return
      const preset = resolveMapSelection({ kind: 'organic', variant: v })
      applySelection(preset)
    })
  }

  const onOrganicInput = () => {
    if (selection.kind !== MAP_KINDS.ORGANIC) return
    applySelection(readOrganicInputs(), { delay: 180 })
  }
  for (const input of [seedInput, sizeInput, ...Object.values(paramInputs)]) {
    if (!input) continue
    input.addEventListener('change', onOrganicInput)
    input.addEventListener('input', onOrganicInput)
  }

  // Start der organischen Stadt: 3D-Ansicht mit Spielerfahrzeug (play=1).
  // Der Fahrmodus ist Einzelspieler; Multiplayer laeuft im Legacy-Spiel.
  const launch = (extras = { vehicles: 100, play: 1 }) => {
    if (selection.kind !== MAP_KINDS.ORGANIC) return false
    // Multiplayer nur mit dem Legacy-Grid: showStep('setup') zeigt den
    // Fehlerhinweis aus setupNoteText() und bricht den Start ab.
    if (isMultiplayer()) {
      showStep('setup')
      return false
    }
    if (!win || !win.location) return false
    win.location.href = buildMapLaunchUrl(selection, { vehicles: 100, play: 1, ...extras })
    return true
  }

  const returnToMenu = () => {
    if (!win || !win.location) return
    win.location.href = buildMenuReturnUrl(win.location.href)
  }

  const api = {
    installed: true,
    preview: null,
    getSelection: () => selection,
    getPreview: () => preview,
    setSelection: input => applySelection(input),
    refreshPreview: () => { clearTimeout(previewTimer); renderPreview(); return preview },
    launch,
    returnToMenu,
    handleStart: () => {
      if (selection.kind === MAP_KINDS.ORGANIC) return launch()
      return false
    },
    refreshStartLabel,
    showStep,
    getStep: () => step,
    refreshSettings,
    isMultiplayer,
    setMultiplayer,
    markReady: () => {
      startReady = true
      refreshStartLabel()
      refreshSetupTexts()
      if (selection.kind === MAP_KINDS.ORGANIC && !preview) schedulePreview(0)
      if (step === 'settings') refreshSettings()
    },
  }

  if (ctx) ctx.mapMenu = api
  if (win) win.__RUHR_MAP__ = api
  writeControls()
  writeSummary()
  if (step === 'home') {
    if (startHome) startHome.hidden = false
    if (startSetup) startSetup.hidden = true
    if (startSettings) startSettings.hidden = true
  }
  schedulePreview(0)
  return api
}
