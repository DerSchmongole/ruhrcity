// Phase-2-Testmap: kleine, vollstaendig datenbasierte Stadt mit mehreren
// Strassentypen, Spuranzahlen, Einbahnstrasse, T-/4-Wege-/grosser Kreuzung,
// Rampenkreuzung und einer expliziten Verbindung zwischen zwei Ebenen.
// Vollstaendig unabhaengig vom Legacy-Grid und ohne 38-m-Annahmen.
import { RoadNetworkManager } from './road-network-manager.js'
import { layerElevation } from './network-types.js'

export const TESTMAP_ID = 'phase2-testmap'

export function buildTestMap(options = {}) {
  const widthMode = options.widthMode ?? 'legacy'
  const net = new RoadNetworkManager({ widthMode })

  const N = (id, x, z, layer = 0) => net.addNode({ id, x, z, layer })
  const roadBase = (id, start, end, startNodeId, endNodeId, type, laneCount, options = {}) => ({
    id,
    name: options.name || id,
    start: { x: start[0], z: start[1] },
    end: { x: end[0], z: end[1] },
    startNodeId,
    endNodeId,
    type,
    laneCount,
    layer: options.layer ?? 0,
    oneWay: !!options.oneWay,
    width: options.width,
    speedLimit: options.speedLimit,
  })

  // Knoten (gruen = Erdgeschoss, blau = Obergeschoss, grau = Untergeschoss)
  N('J4', 0, 0, 0)
  N('JT', -70, 0, 0)
  N('JL', 90, 0, 0)
  N('JR', 170, 0, 0)
  N('T_SOUTH', 0, 70, 0)
  N('T_NORTH', 0, -70, 0)
  N('T_ACCESS', -70, 60, 0)
  N('T_ONEWAY', -70, -60, 0)
  N('T_LS', 90, 70, 0)
  N('T_LN', 90, -70, 0)
  N('T_RAMP_TOP', 170, -60, 0)
  N('T_PARK_END', 210, 0, 0)
  N('U_START', 170, -60, 1)
  N('U_END', 250, -60, 1)
  N('UG_START', -150, 70, -1)
  N('UG_END', -110, 70, -1)

  // Strassen
  const roads = [
    // T-Kreuzung JT: Osten (Nebenstrasse), Sueden (Zufahrt), Norden (Einbahn-Wohnstrasse)
    roadBase('R_T_E', [-70, 0], [0, 0], 'JT', 'J4', 'side', 2, { name: 'Hafenstrasse', speedLimit: 40 }),
    roadBase('R_T_ACCESS', [-70, 60], [-70, 0], 'T_ACCESS', 'JT', 'access', 2, { name: 'Zufahrt Sued', width: 6, speedLimit: 30 }),
    roadBase('R_ONEWAY', [-70, 0], [-70, -60], 'JT', 'T_ONEWAY', 'residential', 2, { name: 'Wohnweg Nord (Einbahn)', oneWay: true, speedLimit: 30 }),
    // 4-Wege-Kreuzung J4: Sueden, Norden, Osten, Westen (R_T_E endet hier)
    roadBase('R_MAIN_S', [0, 70], [0, 0], 'T_SOUTH', 'J4', 'main', 4, { name: 'Stahlstrasse Sued', speedLimit: 50 }),
    roadBase('R_MAIN_N', [0, 0], [0, -70], 'J4', 'T_NORTH', 'main', 4, { name: 'Stahlstrasse Nord', speedLimit: 50 }),
    roadBase('R_MAIN_E', [0, 0], [90, 0], 'J4', 'JL', 'main', 4, { name: 'Stahlstrasse Ost', speedLimit: 50 }),
    // Grosse Kreuzung JL: Sueden (Industrie), Norden, Westen (R_MAIN_E endet hier), Osten
    roadBase('R_IND_S', [90, 70], [90, 0], 'T_LS', 'JL', 'industrial', 4, { name: 'Zechenstrasse', speedLimit: 40 }),
    roadBase('R_LN', [90, 0], [90, -70], 'JL', 'T_LN', 'main', 4, { name: 'Nordring', speedLimit: 50 }),
    roadBase('R_MAIN_R', [90, 0], [170, 0], 'JL', 'JR', 'main', 4, { name: 'Stahlstrasse West', width: 13.5, speedLimit: 50 }),
    // Rampenkreuzung JR: Westen (R_MAIN_R endet hier), Norden (Rampe), Osten (Parkhausstrasse)
    roadBase('R_RAMP', [170, -60], [170, 0], 'T_RAMP_TOP', 'JR', 'ramp', 2, { name: 'Rampe Nord', width: 7, speedLimit: 30 }),
    roadBase('R_PARKING', [170, 0], [210, 0], 'JR', 'T_PARK_END', 'parking', 2, { name: 'Parkhausstrasse', width: 6, speedLimit: 20 }),
    // Obergeschoss (Ebene 1)
    roadBase('R_UPPER', [170, -60], [250, -60], 'U_START', 'U_END', 'side', 2, { name: 'Obere Strasse', width: 7, speedLimit: 40, layer: 1 }),
    // Untergeschoss (Ebene -1), eigenstaendige unterirdische Strasse
    roadBase('R_UG', [-150, 70], [-110, 70], 'UG_START', 'UG_END', 'underground', 2, { name: 'Tunnelstrasse', speedLimit: 40, layer: -1 }),
  ]
  for (const def of roads) net.addRoad(def)

  // Kreuzungen (Templates erzeugen Spuren und Verbindungen automatisch)
  const intersections = [
    net.addIntersection('J4', 'fourWay', { id: 'IX_J4' }),
    net.addIntersection('JT', 'tJunction', { id: 'IX_JT' }),
    net.addIntersection('JL', 'largeIntersection', { id: 'IX_JL' }),
    net.addIntersection('JR', 'rampJunction', { id: 'IX_JR' }),
  ]

  // Grundlegende Verbindung zwischen zwei Ebenen:
  // Rampe (Ebene 0, Richtung Norden) -> obere Strasse (Ebene 1, Richtung Osten).
  const layerConnection = net.addLayerConnection('R_RAMP:r0', 'R_UPPER:f0', { id: 'LINK_RAMP_UPPER' })

  const layers = [...new Set(net.getAllNodes().map(n => n.layer))].sort((a, b) => a - b)
  const attachments = intersections.map(ix => ({
    id: ix.id,
    type: ix.type,
    x: ix.x,
    z: ix.z,
    layer: ix.layer,
    elevation: layerElevation(ix.layer),
    radius: ix.radius,
  }))

  return {
    id: TESTMAP_ID,
    name: 'Phase-2-Testmap',
    network: net,
    intersections: attachments,
    layers: layers.map(layer => ({ layer, elevation: layerElevation(layer) })),
    layerConnection,
    // Merkmale fuer Anzeige und Tests
    features: {
      roadTypes: [...new Set(net.getAllRoads().map(r => r.type))].sort(),
      laneTypes: [...new Set(net.getAllLanes().map(l => l.type))].sort(),
      intersections: [...new Set(net.getAllIntersections().map(i => i.type))].sort(),
      layerTransitionCount: net.getAllConnections().filter(c => c.kind === 'layerTransition').length,
      oneWayRoads: net.getAllRoads().filter(r => r.oneWay).map(r => r.id),
    },
  }
}

// Kurze textuelle Zusammenfassung fuer Konsole/Debug.
export function describeTestMap(map) {
  const s = map.network.getStats()
  return map.name + ' (' + map.id + '): ' + s.nodes + ' Knoten, ' + s.roads + ' Strassen, ' + s.lanes + ' Spuren (' +
    s.internalLanes + ' intern), ' + s.connections + ' Verbindungen, ' + s.intersections + ' Kreuzungen, Ebenen ' +
    map.layers.map(l => l.layer).join(', ')
}
