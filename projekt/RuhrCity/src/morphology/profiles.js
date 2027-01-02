// CityGen 1.2.1: Reine Morphologie-Profile je Stadtvariante.
// Keine Geometrie, kein DOM, kein Three.js; deterministische Datenbasis fuer
// Parzellen- und Gebaeudegenerator.
export const MORPHOLOGY_VERSION = 'morphology-1.2.1'

export const VARIANT_LABELS = Object.freeze({
  standard: 'Standardstadt',
  metropolis: 'Metropole',
  gardenCity: 'Gartenstadt',
  industryHub: 'Industrie- und Hafenstadt',
})

// Kern-/Blockrandwerte. lotDepth = Grundstueckstiefe ab Strassenfront,
// buildDepth = Nutztiefe des Baufensters (ab 0.4 m Frontabstand),
// rearOpen = verbleibender Garten/Hof hinter dem Baufenster.
export const ROW_PROFILES = Object.freeze({
  // 2.4 A: Zeilentiefe 11-16 m, Front 0,3-0,8 m. lotDepth so gewaehlt, dass
  // die 2.5-B-Deckungsbänder (Standard 0,50-0,64, Gartenstadt 0,52-0,62)
  // trotz Tiefe >= 11 m eingehalten werden koennen; die 2.4-A-Zeile
  // "Deckung 0,65-0,85" widerspricht diesen Baendern (siehe Bericht).
  standard: Object.freeze({ lotDepth: 17.8, buildDepth: 11.2, frontSetback: 0.4, widthMin: 7.0, widthMax: 13.0, cornerMin: 9.0, cornerMax: 15.0, targetStoreys: [3, 6], minStoreys: 3, maxStoreys: 6, lowRiseShare: 0.14, eightShare: 0 }),
  metropolis: Object.freeze({ lotDepth: 18.0, buildDepth: 13.4, frontSetback: 0.4, widthMin: 6.5, widthMax: 12.0, cornerMin: 8.0, cornerMax: 14.0, targetStoreys: [4, 8], minStoreys: 2, maxStoreys: 8, lowRiseShare: 0.12, eightShare: 0.25 }),
  gardenCity: Object.freeze({ lotDepth: 18.5, buildDepth: 11.2, frontSetback: 0.4, widthMin: 8.0, widthMax: 14.0, cornerMin: 10.0, cornerMax: 16.0, targetStoreys: [2, 4], minStoreys: 2, maxStoreys: 4, lowRiseShare: 0.22, eightShare: 0 }),
  industryHub: Object.freeze({ lotDepth: 18.0, buildDepth: 12.3, frontSetback: 0.4, widthMin: 6.5, widthMax: 12.5, cornerMin: 8.0, cornerMax: 14.5, targetStoreys: [3, 6], minStoreys: 3, maxStoreys: 6, lowRiseShare: 0.10, eightShare: 0 }),
})

// Zusatzwerte fuer das zentrale commercial-Gebiet der Standardstadt (t <= 0.4):
// nutzt das Standard-Profil, aber mit kleinerem Kernanteil.
export const CORE_COMMERCIAL_T_LIMIT = 0.4

export function rowProfile(variant) {
  return ROW_PROFILES[variant] || ROW_PROFILES.standard
}

// Kern-Geschosszahl deterministisch aus dem Parzellen-RNG. Die Verteilung
// erfuellt niedrige Altbauten, Regelgeschosse und (nur Metropole) Achtgeschosser.
// lowRiseMode steuert ein deterministisches Kontingent je Stadt (2.5 B):
// true = niedriges Kerngebaeude (<= 3 Geschosse), false = Regelgeschoss (> 3),
// null = freie Verteilung gemaess Profil (Altverhalten).
export function pickRowStoreys(variant, rng, lowRiseMode = null) {
  const p = rowProfile(variant)
  const r = rng()
  const r2 = rng()
  if (lowRiseMode === true) {
    if (variant === 'metropolis') return r2 < 0.55 ? 2 : 3
    if (variant === 'gardenCity') return r < 0.08 ? 2 : 3
    return 3
  }
  if (lowRiseMode === false) {
    if (variant === 'metropolis') {
      if (r < 0.30) return 8
      if (r < 0.60) return 7
      return r2 < 0.55 ? 5 : 6
    }
    if (variant === 'gardenCity') return 4
    if (variant === 'industryHub') return r < 0.60 ? 5 : 6
    return r < 0.42 ? 4 : r < 0.82 ? 5 : 6
  }
  if (variant === 'metropolis') {
    if (r < 0.12) return r2 < 0.55 ? 2 : 3
    if (r < 0.37) return 8
    if (r < 0.62) return 7
    return r2 < 0.55 ? 5 : 6
  }
  if (variant === 'gardenCity') {
    // Niedriger, gruener Kern: ueberwiegend 4 Geschosse, wenige Altbauten.
    if (r < 0.05) return 2
    if (r < 0.26) return 3
    return 4
  }
  if (variant === 'industryHub') {
    if (r < 0.10) return 3
    if (r < 0.25) return 4
    if (r < 0.70) return 5
    return 6
  }
  // Standard
  if (r < 0.14) return 3
  if (r < 0.50) return 4
  if (r < 0.85) return 5
  return 6
}

// Wohngrundstuecke: Groessenklasse und Villa-Anteil. Villen sind erst ab
// 750 m2 zulaessig; grosse Grundstuecke erhalten ueberwiegend Villen, aber
// nie zu 100 %, damit die Verteilung natuerlich bleibt.
export function gardenLotClass(zone, area) {
  if (zone === 'singleFamily') {
    if (area < 450) return 'small'
    if (area < 800) return 'medium'
    if (area < 1400) return 'large'
    return 'estate'
  }
  if (zone === 'residential') {
    if (area < 450) return 'small'
    if (area < 900) return 'medium'
    return 'large'
  }
  if (zone === 'industrial') {
    if (area < 1800) return 'small'
    if (area < 3500) return 'medium'
    if (area < 6000) return 'large'
    return 'estate'
  }
  if (zone === 'logistics') {
    if (area < 3500) return 'small'
    if (area < 6500) return 'medium'
    if (area < 10000) return 'large'
    return 'estate'
  }
  return null
}

export function chooseSingleFamilySubtype(lotArea, rng) {
  const r = rng()
  if (lotArea < 450) return r < 0.7 ? 'compactHouse' : 'townhouse'
  if (lotArea < 800) return 'house'
  // Ab 800 m2 entscheidet die stadtweite Quote (planBuildings) ueber Villa/Haus.
  return 'house'
}

// Gewuenschte Bauflaeche fuer Einfamilienhaeuser (Villen deutlich groesser).
export function singleFamilyAreaRange(subtype, lotArea) {
  if (subtype === 'compactHouse') return [70, 130]
  if (subtype === 'townhouse') return [85, 155]
  if (subtype === 'villa') {
    if (lotArea >= 1400) return [410, 490]
    return [235, 340]
  }
  if (lotArea >= 1400) return [300, 360]
  if (lotArea >= 800) return [170, 235]
  if (lotArea >= 450) return [120, 200]
  return [75, 140]
}

// Variantenanteile fuer Einfamilienhausbloecke und Zuschnittgrenzen.
export function gardenProfile(variant, zone) {
  const sfShare = variant === 'gardenCity' ? 0.72 : variant === 'metropolis' ? 0.34 : variant === 'industryHub' ? 0.40 : 0.44
  if (zone === 'singleFamily') {
    const maxArea = variant === 'gardenCity' ? 2400 : variant === 'metropolis' ? 1600 : 1900
    return { sfShare, minArea: 280, maxArea, minFrontage: 12, coverage: 0.33, storeys: [2, 2], jitterRad: 0.2, ratioMin: 0.32, ratioMax: 0.68 }
  }
  if (zone === 'residential') {
    const maxArea = variant === 'gardenCity' ? 1700 : 1600
    return { sfShare, minArea: 200, maxArea, minFrontage: 10, coverage: 0.5, storeys: [2, 4], jitterRad: 0.18, ratioMin: 0.3, ratioMax: 0.7 }
  }
  if (zone === 'industrial') {
    // 2.3 C: coverage 0,55-0,65; oberes Ende, damit Hallen >= 60 % Baufenster
    // erreichen koennen (maxFootprintArea = Flaeche x coverage).
    return { sfShare, minArea: 1400, maxArea: 8000, minFrontage: 22, coverage: 0.65, storeys: [1, 2], jitterRad: 0.1, ratioMin: 0.34, ratioMax: 0.66 }
  }
  if (zone === 'logistics') {
    return { sfShare, minArea: 3000, maxArea: 14000, minFrontage: 26, coverage: 0.65, storeys: [1, 1], jitterRad: 0.08, ratioMin: 0.36, ratioMax: 0.64 }
  }
  if (zone === 'commercial') {
    return { sfShare, minArea: 300, maxArea: 1800, minFrontage: 10, coverage: 0.72, storeys: [2, 5], jitterRad: 0.15, ratioMin: 0.32, ratioMax: 0.68 }
  }
  return { sfShare }
}

// Anzahl Garagen/Balkone/Terrassen fuer Villen (deterministisch ueber RNG).
export function villaStyle(variant, rng) {
  const roofRoll = rng()
  const roof = roofRoll < 0.68 ? 'gabled' : roofRoll < 0.84 ? 'hip' : 'flat'
  const shapeRoll = rng()
  const shape = shapeRoll < 0.18 ? 'rect' : shapeRoll < 0.46 ? 'lShape' : shapeRoll < 0.70 ? 'uShape' : shapeRoll < 0.86 ? 'tShape' : 'campus'
  return {
    roof,
    shape,
    garage: rng() < 0.82,
    terrace: rng() < 0.85,
    balconies: rng() < 0.45 ? 2 : rng() < 0.8 ? 1 : 0,
  }
}
