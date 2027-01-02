// Stadtviertel-Zuweisung: deterministische Farthest-Point-Zentren aus den
// Blockzentroiden, Typisierung (Innenstadt, Geschaeftsviertel, Wohngebiet,
// Industriegebiet, Parkanlage) und Voronoi-Zuordnung der Bloecke.
// Reine Datenlogik ohne Three.js/DOM/Legacy-Bezug.
import { dist } from './geometry.js'

export const DISTRICT_TYPES = Object.freeze({
  DOWNTOWN: 'downtown',
  RESIDENTIAL: 'residential',
  COMMERCIAL: 'commercial',
  INDUSTRIAL: 'industrial',
  PARK: 'park',
})

export const BUILDING_TYPE_LABELS = Object.freeze({
  office: 'Buerogebaeude',
  departmentStore: 'Kaufhaus',
  hotel: 'Hotel',
  mixedUse: 'Mischnutzung',
  apartment: 'Mehrfamilienhaus',
  retail: 'Geschaeftshaus',
  townhouse: 'Reihenhaus',
  house: 'Einfamilienhaus',
  duplex: 'Doppelhaus',
  warehouse: 'Lagerhalle',
  factory: 'Fabrikhalle',
  logistics: 'Logistikhalle',
  workshop: 'Werkstatt',
})

// Viertelprofile steuern Dichte, Hoehen, Grundstuecksgroessen, Baumaterial
// und Gebaeudetypen. Alle Stadtvarianten nutzen dieselben Profile.
export const DISTRICT_PROFILES = Object.freeze({
  downtown: Object.freeze({
    type: 'downtown',
    label: 'Innenstadt',
    color: '#f472b6',
    density: 1.0,
    heightMultiplier: 2.0,
    plotWidthScale: 1.25,
    plotDepthScale: 1.2,
    plotGapScale: 1.1,
    largePlotChance: 0.2,
    greenFactor: 0.05,
    treeDensity: 0.0009,
    description: 'Hohe Dichte, grosse Gebaeude, mehrspurige Hauptachsen, grosse Kreuzungen, Geschaeftsgebaeude.',
    buildingTypes: Object.freeze({ office: 34, departmentStore: 16, hotel: 16, mixedUse: 20, apartment: 14 }),
    shapeWeights: Object.freeze({ tower: 30, stepped: 20, lshape: 16, ushape: 8, rect: 20, round: 6 }),
  }),
  commercial: Object.freeze({
    type: 'commercial',
    label: 'Geschaeftsviertel',
    color: '#60a5fa',
    density: 0.82,
    heightMultiplier: 1.3,
    plotWidthScale: 1.15,
    plotDepthScale: 1.12,
    plotGapScale: 1.0,
    largePlotChance: 0.17,
    greenFactor: 0.08,
    treeDensity: 0.0014,
    description: 'Groessere Gebaeude, breitere Strassen, Parkmoeglichkeiten, hoehere Verkehrsdichte.',
    buildingTypes: Object.freeze({ office: 30, retail: 24, hotel: 12, mixedUse: 22, apartment: 12 }),
    shapeWeights: Object.freeze({ tower: 16, stepped: 18, lshape: 20, ushape: 14, rect: 28, round: 4 }),
  }),
  residential: Object.freeze({
    type: 'residential',
    label: 'Wohngebiet',
    color: '#4ade80',
    density: 0.55,
    heightMultiplier: 0.7,
    plotWidthScale: 0.92,
    plotDepthScale: 0.92,
    plotGapScale: 0.95,
    largePlotChance: 0.08,
    greenFactor: 0.3,
    treeDensity: 0.0034,
    description: 'Kleinere Strassen, unterschiedliche Gebaeudegroessen, geringere Verkehrsdichte, kleine Kreuzungen.',
    buildingTypes: Object.freeze({ apartment: 24, townhouse: 26, house: 30, duplex: 20 }),
    shapeWeights: Object.freeze({ rect: 46, lshape: 24, stepped: 10, ushape: 6, tower: 4, round: 2, gable: 8 }),
  }),
  industrial: Object.freeze({
    type: 'industrial',
    label: 'Industriegebiet',
    color: '#fb923c',
    density: 0.34,
    heightMultiplier: 0.85,
    plotWidthScale: 1.6,
    plotDepthScale: 1.5,
    plotGapScale: 1.2,
    largePlotChance: 0.34,
    greenFactor: 0.07,
    treeDensity: 0.0009,
    description: 'Grosse Grundstuecke, breite Strassen, Zufahrten, groessere Freiflaechen.',
    buildingTypes: Object.freeze({ warehouse: 34, factory: 24, logistics: 26, workshop: 16 }),
    shapeWeights: Object.freeze({ rect: 40, lshape: 24, stepped: 16, ushape: 8, hall: 12 }),
  }),
  park: Object.freeze({
    type: 'park',
    label: 'Parkanlage',
    color: '#22c55e',
    density: 0,
    heightMultiplier: 0,
    plotWidthScale: 0,
    plotDepthScale: 0,
    plotGapScale: 1,
    largePlotChance: 0,
    greenFactor: 1.0,
    treeDensity: 0.0085,
    description: 'Grosse Gruenflaechen, Fusswege, keine Strassenueberbauung.',
    buildingTypes: Object.freeze({}),
    shapeWeights: Object.freeze({}),
  }),
})

export const NAME_POOLS = {
  downtown: ['Altstadt', 'Innenstadt', 'Stadtmitte', 'Zentrum', 'Kernstadt'],
  commercial: ['Kontorviertel', 'Handelsviertel', 'Bueroquartier', 'Geschaeftsviertel', 'Einkaufsmeile', 'Messeviertel'],
  residential: [
    'Suedstadt', 'Nordviertel', 'Lindenviertel', 'Gartenvorstadt', 'Bergmannssiedlung',
    'Ruhrtalviertel', 'Sonnenberg', 'Westpark-Siedlung', 'Eichenhof', 'Weidenau',
    'Birkenau', 'Feldmark',
  ],
  industrial: [
    'Hafenviertel', 'Zechenviertel', 'Industriepark', 'Werkviertel', 'Gewerbegebiet Nord',
    'Logistikpark', 'Stahlwerk-Sued', 'Rheinhafen',
  ],
  park: ['Stadtpark', 'Volkspark', 'Ruhrauen', 'Suedflur', 'Tiergarten', 'Luisengarten', 'Auenland'],
}

export function shuffle(list, rng) {
  const out = [...list]
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1))
    const tmp = out[i]
    out[i] = out[j]
    out[j] = tmp
  }
  return out
}

export function uniqueNames(pool, count, rng, fallbackPrefix) {
  const shuffled = shuffle(pool, rng)
  const out = []
  for (let i = 0; i < count; i++) {
    if (i < shuffled.length) out.push(shuffled[i])
    else out.push(fallbackPrefix + ' ' + (i - shuffled.length + 2))
  }
  return out
}

export function assignDistricts(blocks, params, rng, options = {}) {
  if (!blocks.length) return { districts: [], byBlockId: new Map() }
  const center = options.center || { x: 0, z: 0 }
  const districtCount = Math.min(params.districtCount, blocks.length)
  const industrialCount = Math.max(1, Math.round(districtCount * 0.15))
  const parkCount = 1
  const downtownCount = 1
  const commercialCount = Math.max(1, Math.round(districtCount * 0.22))

  // Farthest-Point-Sampling: erst zentralster Block, dann jeweils der Block
  // mit groesster Distanz zu allen bereits gewaehlten Zentren.
  const centroids = blocks.map(b => b.centroid)
  const chosen = []
  let first = 0
  let firstDist = Infinity
  for (let i = 0; i < blocks.length; i++) {
    const d = dist(centroids[i], center)
    if (d < firstDist - 1e-9) {
      firstDist = d
      first = i
    }
  }
  chosen.push(first)
  const minDist = centroids.map(c => dist(c, centroids[first]))
  while (chosen.length < districtCount) {
    let best = -1
    let bestD = -1
    for (let i = 0; i < blocks.length; i++) {
      if (chosen.includes(i)) continue
      if (minDist[i] > bestD + 1e-9) {
        bestD = minDist[i]
        best = i
      }
    }
    if (best < 0) break
    chosen.push(best)
    for (let i = 0; i < blocks.length; i++) {
      const d = dist(centroids[i], centroids[best])
      if (d < minDist[i]) minDist[i] = d
    }
  }

  // Typzuweisung: Zentrum = Innenstadt; aeusserste Zentren = Industrie;
  // zentrumsnahe uebrige = Geschaeftsviertel; ein mittleres = Park; Rest Wohnen.
  const rest = chosen.slice(1).map(blockIndex => ({ blockIndex, d: dist(centroids[blockIndex], center) }))
  const byOuter = [...rest].sort((a, b) => (b.d - a.d) || (a.blockIndex - b.blockIndex))
  const seedType = new Map()
  seedType.set(chosen[0], DISTRICT_TYPES.DOWNTOWN)
  const industrialSeeds = byOuter.slice(0, industrialCount)
  for (const s of industrialSeeds) seedType.set(s.blockIndex, DISTRICT_TYPES.INDUSTRIAL)
  const remaining = byOuter.slice(industrialCount)
  const commercialSeeds = remaining.slice(0, commercialCount)
  for (const s of commercialSeeds) seedType.set(s.blockIndex, DISTRICT_TYPES.COMMERCIAL)
  const middle = remaining.slice(commercialCount)
  if (middle.length > 0) {
    const parkPick = middle[Math.min(middle.length - 1, Math.floor(rng() * middle.length))]
    seedType.set(parkPick.blockIndex, DISTRICT_TYPES.PARK)
  }
  for (const s of middle) {
    if (!seedType.has(s.blockIndex)) seedType.set(s.blockIndex, DISTRICT_TYPES.RESIDENTIAL)
  }
  // Sicherheitsnetz, falls Restgruppen leer sind: Wohnen auffuellen.
  for (const blockIndex of chosen) {
    if (!seedType.has(blockIndex)) seedType.set(blockIndex, DISTRICT_TYPES.RESIDENTIAL)
  }

  const districts = chosen.map((blockIndex, index) => ({
    id: 'district-' + index,
    index,
    blockIndex,
    seedCentroid: { ...centroids[blockIndex] },
    type: seedType.get(blockIndex),
    centroid: { ...centroids[blockIndex] },
    blockIds: [],
    blockCount: 0,
    area: 0,
  }))

  // Namen je Typ ohne Wiederholung.
  const namesByType = {}
  for (const type of Object.values(DISTRICT_TYPES)) {
    const count = districts.filter(d => d.type === type).length
    namesByType[type] = uniqueNames(NAME_POOLS[type], count, rng, DISTRICT_PROFILES[type].label)
  }
  const nameCursor = {}
  for (const district of districts) {
    const cursor = nameCursor[district.type] || 0
    district.name = namesByType[district.type][cursor]
    nameCursor[district.type] = cursor + 1
    district.label = DISTRICT_PROFILES[district.type].label
    district.profile = DISTRICT_PROFILES[district.type]
  }

  // Voronoi: jeder Block gehoert zum naechsten Zentrum.
  const byBlockId = new Map()
  for (let i = 0; i < blocks.length; i++) {
    const block = blocks[i]
    let best = 0
    let bestD = Infinity
    for (let k = 0; k < districts.length; k++) {
      const d = dist(block.centroid, districts[k].seedCentroid)
      // Kleiner Zentrumsbonus fuer die Innenstadt, damit das Zentrum kompakt bleibt.
      const weighted = districts[k].type === DISTRICT_TYPES.DOWNTOWN ? d * 0.92 : d
      if (weighted < bestD - 1e-9) {
        bestD = weighted
        best = k
      }
    }
    const district = districts[best]
    district.blockIds.push(block.id)
    district.blockCount++
    district.area += block.area
    block.districtId = district.id
    block.districtType = district.type
    block.districtIndex = district.index
    byBlockId.set(block.id, district)
  }

  // Schwerpunkte aus zugeordneten Bloecken neu berechnen.
  for (const district of districts) {
    let sx = 0
    let sz = 0
    let sa = 0
    for (const blockId of district.blockIds) {
      const block = blocks.find(b => b.id === blockId)
      if (!block) continue
      sx += block.centroid.x * block.area
      sz += block.centroid.z * block.area
      sa += block.area
    }
    if (sa > 0) district.centroid = { x: sx / sa, z: sz / sa }
    district.centerDistance = dist(district.centroid, center)
  }

  for (const block of blocks) block.district = byBlockId.get(block.id)
  return { districts, byBlockId }
}

// Waehlt einen Eintrag aus einem Gewichtsobjekt deterministisch per rng.
export function pickWeighted(weights, rng) {
  const entries = Object.entries(weights)
  let total = 0
  for (const [, w] of entries) total += w
  if (total <= 0) return null
  let roll = rng() * total
  for (const [key, w] of entries) {
    roll -= w
    if (roll <= 0) return key
  }
  return entries[entries.length - 1][0]
}
