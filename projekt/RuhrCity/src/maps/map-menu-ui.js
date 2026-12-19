// Startmenue-Karte: Map-Auswahl (Legacy-Grid / Organische Grossstadt),
// Vorschau, Name, Groesse, Seed und Generierungsparameter. Die UI verwendet
// ausschliesslich den zentralen Map-Manager.
import {
  MAP_KINDS,
  ORGANIC_VARIANT_LIST,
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

  let selection = parseMapSelection(win?.location?.search || '', { defaultKind: 'legacy' })
  let organicMemory = null
  if (selection.kind === MAP_KINDS.ORGANIC) organicMemory = selection
  let preview = null
  let previewTimer = 0
  let startReady = false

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
        organicSub.textContent = organicMemory.name + ' · ' + organicMemory.mapSize + ' × ' + organicMemory.mapSize + ' m · Seed ' + organicMemory.seed
      } else {
        organicSub.textContent = 'Metropole · 1900 × 1900 m · Seed 71023'
      }
    }
    if (statsEl) {
      if (isOrganic && preview && preview.kind === MAP_KINDS.ORGANIC) {
        const s = preview.stats
        statsEl.textContent = preview.name + ' · ' + preview.sizeLabel + ' · Seed ' + preview.seed +
          ' · Signatur ' + (preview.signature || '–') + '\n' +
          s.roads + ' Strassen · ' + s.lanes + ' Spuren · ' + s.intersections + ' Kreuzungen · ' +
          s.buildings + ' Gebaeude · ' + s.parkingGarages + ' Parkhaeuser/Tiefgaragen (' + s.parkingSpots + ' Plaetze) · ' +
          s.oneWayRoads + ' Einbahnstrassen\n' + describeMapSelection(selection)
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
          : 'Vorschau aus dem erzeugten Strassennetz · ' + preview.stats.roads + ' Strassen · ' + preview.stats.intersections + ' Kreuzungen · ' + preview.garages.length + ' Parkhaeuser'
      } else {
        noteEl.textContent = ''
      }
    }
    if (startBtn && startReady) refreshStartLabel()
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
    startBtn.textContent = selection.kind === MAP_KINDS.ORGANIC ? 'ORGANISCHE STADT STARTEN' : 'SPIEL STARTEN'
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
        const next = organicMemory || resolveMapSelection({ kind: 'organic', variant: 'metropolis' })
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

  const launch = (extras = { vehicles: 100 }) => {
    if (selection.kind !== MAP_KINDS.ORGANIC) return false
    if (!win || !win.location) return false
    win.location.href = buildMapLaunchUrl(selection, extras)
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
    markReady: () => {
      startReady = true
      refreshStartLabel()
      if (selection.kind === MAP_KINDS.ORGANIC && !preview) schedulePreview(0)
    },
  }

  if (ctx) ctx.mapMenu = api
  if (win) win.__RUHR_MAP__ = api
  writeControls()
  writeSummary()
  schedulePreview(selection.kind === MAP_KINDS.ORGANIC ? 0 : 0)
  return api
}
