// Ampelschnittstelle fuer Phase 5. Phase 4 nutzt standardmaessig einen
// statischen Provider (alle Ampeln gruen) und unterstuetzt bereits Rot/Gelb
// ueber denselben Vertrag:
//
//   provider.getState(intersectionId, laneId, time) -> 'green' | 'yellow' | 'red'
//
// Phase 5 kann einen eigenen Provider (z. B. mit Umlaufzeiten, Gruenphasen und
// Nachfragesteuerung) einsetzen, ohne die Verkehrs-KI zu aendern. Optionale
// Hooks: provider.prepare(world), provider.onVehicleWaiting(...),
// provider.onVehiclePassed(...), provider.reset().

export const SIGNAL_STATES = Object.freeze({
  GREEN: 'green',
  YELLOW: 'yellow',
  RED: 'red',
  UNKNOWN: 'unknown',
})

export function normalizeSignalState(value) {
  if (value === SIGNAL_STATES.GREEN || value === 'gruen' || value === 'green') return SIGNAL_STATES.GREEN
  if (value === SIGNAL_STATES.YELLOW || value === 'gelb' || value === 'yellow') return SIGNAL_STATES.YELLOW
  if (value === SIGNAL_STATES.RED || value === 'rot' || value === 'red') return SIGNAL_STATES.RED
  return SIGNAL_STATES.UNKNOWN
}

export class TrafficSignalProvider {
  constructor(options = {}) {
    this.options = { ...options }
    this.name = options.name || 'base'
  }

  // Liefert den Ampelzustand fuer eine Zufahrt (laneId) an einer Kreuzung.
  getState(intersectionId, laneId, time) {
    return SIGNAL_STATES.GREEN
  }

  // Optionaler Hook: wird einmal mit der Simulationsumgebung aufgerufen.
  prepare(world) {}

  // Optionaler Hook: ein Fahrzeug wartet an der Haltelinie.
  onVehicleWaiting(vehicleId, intersectionId, laneId, time) {}

  // Optionaler Hook: ein Fahrzeug hat die Kreuzung verlassen.
  onVehiclePassed(vehicleId, intersectionId, laneId, time) {}

  reset() {}

  describe() {
    return { name: this.name, type: 'green-default' }
  }
}

// Statischer Provider fuer Tests und manuelle Szenarien.
// setState(intersectionId, laneId, state) setzt eine Zufahrt oder mit '*'
// die gesamte Kreuzung.
export class StaticSignalProvider extends TrafficSignalProvider {
  constructor(initial = {}, options = {}) {
    super({ ...options, name: options.name || 'static' })
    this.entries = new Map()
    this.defaultState = normalizeSignalState(options.defaultState || SIGNAL_STATES.GREEN)
    this.states = new Map()
    if (Array.isArray(initial)) {
      for (const item of initial) this.setState(item.intersectionId, item.laneId ?? '*', item.state)
    } else if (initial && typeof initial === 'object') {
      for (const [intersectionId, value] of Object.entries(initial)) {
        if (value && typeof value === 'object') {
          for (const [laneId, state] of Object.entries(value)) this.setState(intersectionId, laneId, state)
        } else {
          this.setState(intersectionId, '*', value)
        }
      }
    }
  }

  setState(intersectionId, laneId, state) {
    const normalized = normalizeSignalState(state)
    const key = intersectionId + '|' + laneId
    if (normalized === this.defaultState) this.states.delete(key)
    else this.states.set(key, normalized)
    return this
  }

  clear(intersectionId = null) {
    if (intersectionId === null) { this.states.clear(); return this }
    for (const key of [...this.states.keys()]) {
      if (key.startsWith(intersectionId + '|')) this.states.delete(key)
    }
    return this
  }

  getState(intersectionId, laneId, time) {
    const exact = this.states.get(intersectionId + '|' + laneId)
    if (exact) return exact
    const wildcard = this.states.get(intersectionId + '|*')
    if (wildcard) return wildcard
    return this.defaultState
  }

  describe() {
    return { name: this.name, type: 'static', overrides: this.states.size, defaultState: this.defaultState }
  }
}

export function createDefaultSignalProvider() {
  return new TrafficSignalProvider()
}

export function createStaticSignalProvider(initial, options) {
  return new StaticSignalProvider(initial, options)
}
