// Einzige Quelle fuer die verbindlichen Morphologie-Zielwerte aus
// docs/plans/2026-12-31-citygen-v1.2.1-stadtmorphologie.md (2.4 A, 2.5 B-F).
// Verwendet von tests/city-morphology.test.mjs und
// tests/helpers/build-release-manifest.mjs; der Bericht nennt dieselben Werte.
// PLAN_TARGETS ist die einzige Quelle der Zielwerte; CORE_TARGETS wird daraus
// abgeleitet (keine doppelten Literale).
export const PLAN_TARGETS = Object.freeze({
  core: Object.freeze({
    standard: Object.freeze({ coverage: [0.50, 0.64], envelopeUse: 0.72, rowShare: 0.60, attachedShare: 0.50, storeys: [4.0, 5.2], heightMean: 13.5, heightMax: 26, lowRise: [0.08, 0.20], eight: [0, 0] }),
    metropolis: Object.freeze({ coverage: [0.64, 0.78], envelopeUse: 0.82, rowShare: 0.80, attachedShare: 0.70, storeys: [5.8, Infinity], heightMean: 19.0, heightMax: 36, lowRise: [0.05, 0.15], eight: [0.15, 0.40] }),
    gardenCity: Object.freeze({ coverage: [0.52, 0.62], envelopeUse: 0.72, rowShare: 0.65, attachedShare: 0.55, storeys: [3.0, 4.2], heightMean: [10.5, 16.0], heightMax: 21, lowRise: [0.15, 0.30], eight: [0, 0] }),
    industryHub: Object.freeze({ coverage: [0.58, 0.70], envelopeUse: 0.78, rowShare: 0.75, attachedShare: 0.60, storeys: [4.5, 5.8], heightMean: [16.5, 22.0], heightMax: 30, lowRise: [0.08, 0.20], eight: [0, 0] }),
    plazaShare: Object.freeze([0.04, 0.08]),
    blocksWithCourtOrPlaza: 0.60,
    standaloneShareMax: 0.10,
  }),
  coreRowTable: Object.freeze({ depth: Object.freeze([11.0, 16.0]), coverage: Object.freeze([0.65, 0.85]), front: Object.freeze([0.3, 0.8]), smallSfBuilt: Object.freeze([70, 130]) }),
  singleFamily: Object.freeze({ smallMedian: [70, 130], mediumMedian: [120, 200], largeMedianMin: 200, largeVillaShare: [0.60, 0.85], largeRatioMin: 0.17, estateMedianMin: 280, estateVillaShare: [0.70, 0.90], estateRatioMin: 0.18, estateMinBuilt: 170, large1000MedianMin: 230, large1000Under180MaxShare: 0.15, villaShareMax: 0.25, villa3ShareMax: 0.30, coverageMeanMax: 0.28, gardenPositive: true, frontSetbackMin: 3.0 }),
  residential: Object.freeze({ coverage: [0.28, 0.38], stepGrowth: 0.20, apartmentBlockOver900: 'ueberwiegend', apartmentBlockMinArea: 450 }),
  industry: Object.freeze({ coverageMin: 0.30, envelopeUseMedianMin: 0.62, functionalShareMeanMin: 0.55, yardRequiredOver2500: true, regularHallEnvelope60ShareMin: 0.80, facilitiesEnvelopeUseMeanMin: 0.55, commercialCoverageMin: 0.34, commercialEnvelope60ShareMin: 0.70, large3000Under1000MaxShare: 0.10, large3000Under500MaxShare: 0.03 }),
  diversity: Object.freeze({ coreTypesMin: 2, coreSubtypesMin: 2, sfSubtypesMin: 2, shapesMin: 5, mainTypeShareMax: 0.65 }),
})

// Kernziele 2.5 B als Sicht auf PLAN_TARGETS.core (alte Feldnamen fuer
// tests/city-morphology.test.mjs).
export const CORE_TARGETS = Object.freeze(Object.fromEntries(
  Object.entries(PLAN_TARGETS.core).filter(([k]) => !['plazaShare', 'blocksWithCourtOrPlaza', 'standaloneShareMax'].includes(k)).map(([variant, t]) => [variant, Object.freeze({
    cov: t.coverage, envelopeUse: t.envelopeUse, row: t.rowShare, att: t.attachedShare, st: t.storeys, h: Array.isArray(t.heightMean) ? t.heightMean : [t.heightMean, Infinity], hmax: t.heightMax, low: t.lowRise, eight: t.eight,
  })])
))

// Ziele, die mit dem Planwortlaut (geometrisch freistehend, Zeilen mit >= 2
// Gebaeuden, Baufenster = parcel.envelope) noch nicht erreicht sind. Wird vom
// Todo-Test und fuer manifest.morphology.targets.knownUnmetTargets genutzt
// (dort mit source: 'node'), damit keine Zahlen doppelt gepflegt werden.
export function unmetTargetsForMetrics (variant, m) {
  const t = CORE_TARGETS[variant]
  const row = PLAN_TARGETS.coreRowTable
  const fail = []
  const c = m.core
  if (c.standaloneShare > PLAN_TARGETS.core.standaloneShareMax + 1e-9) fail.push({ target: '2.5 B freistehende Kerngebaeude', actual: c.standaloneShare, limit: PLAN_TARGETS.core.standaloneShareMax, note: 'Anteil Kerngebaeude mit > 1,5 m Abstand zu allen Nachbarn' })
  if (c.rowShareMulti < t.row) fail.push({ target: '2.5 B Reihenanteil ohne Einzelzeilen', actual: c.rowShareMulti, limit: t.row, note: 'Anteil Kerngebaeude in Zeilen mit >= 2 Gebaeuden' })
  if (c.rowDepthMin !== null && c.rowDepthMin < row.depth[0]) fail.push({ target: '2.4 A Zeilentiefe', actual: c.rowDepthMin, limit: row.depth, note: 'minimale Zeilentiefe in m' })
  if (c.rowDepthMax !== null && c.rowDepthMax > row.depth[1]) fail.push({ target: '2.4 A Zeilentiefe', actual: c.rowDepthMax, limit: row.depth, note: 'maximale Zeilentiefe in m' })
  if (c.rowCoverageMin !== null && c.rowCoverageMin < row.coverage[0]) fail.push({ target: '2.4 A Zeilendeckung', actual: c.rowCoverageMin, limit: row.coverage, note: 'minimale Zeilendeckung; 0,65-0,85 widerspricht dem 2.5-B-Deckungsband fuer Standard/Gartenstadt' })
  if (c.rowCoverageMax !== null && c.rowCoverageMax > row.coverage[1]) fail.push({ target: '2.4 A Zeilendeckung', actual: c.rowCoverageMax, limit: row.coverage, note: 'maximale Zeilendeckung' })
  if (c.frontBelow03 > 0) fail.push({ target: '2.4 A Frontabstand', actual: c.minFrontSetback, limit: row.front, note: c.frontBelow03 + ' Zeilen unter 0,3 m' })
  if (m.sfAll.smallUnder70 > 0) fail.push({ target: '2.4 A kleine Einfamilienhaeuser', actual: m.sfAll.smallMinBuilt, limit: row.smallSfBuilt, note: m.sfAll.smallUnder70 + ' Haeuser < 70 m2' })
  if (m.indAll.hallN > 0 && m.indAll.hallEnvelope60Share < PLAN_TARGETS.industry.regularHallEnvelope60ShareMin) fail.push({ target: '2.5 E Hallen >= 60 % Baufenster', actual: m.indAll.hallEnvelope60Share, limit: PLAN_TARGETS.industry.regularHallEnvelope60ShareMin, note: 'regulaere Hallen, builtArea / parcel.envelope.area' })
  if (m.facilities.envelopeUseMean < PLAN_TARGETS.industry.facilitiesEnvelopeUseMeanMin) fail.push({ target: '2.5 E Einrichtungen Baufensterausnutzung', actual: m.facilities.envelopeUseMean, limit: PLAN_TARGETS.industry.facilitiesEnvelopeUseMeanMin, note: 'Mittel builtArea / parcel.envelope.area' })
  if (m.commercial.envelope60Share < PLAN_TARGETS.industry.commercialEnvelope60ShareMin) fail.push({ target: '2.5 E Gewerbe >= 60 % Baufenster', actual: m.commercial.envelope60Share, limit: PLAN_TARGETS.industry.commercialEnvelope60ShareMin, note: 'Anteil Gewerbegebaeude mit builtArea >= 0,60 * parcel.envelope.area' })
  return fail
}
