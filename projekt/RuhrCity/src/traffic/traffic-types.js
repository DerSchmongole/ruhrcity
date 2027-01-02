// Grundtypen, Zustaende und Standardparameter der Verkehrs-KI (Phase 4).
// Reine Datenlogik ohne Three.js, DOM, Spielmodule oder Rasterannahmen.

// Zustaende eines KI-Fahrzeugs (Traffic Agent).
export const TRAFFIC_STATES = Object.freeze({
  IDLE: 'idle',
  DRIVING: 'driving',
  APPROACHING_INTERSECTION: 'approachingIntersection',
  WAITING_AT_TRAFFIC_LIGHT: 'waitingAtTrafficLight',
  CHANGING_LANE: 'changingLane',
  TURNING: 'turning',
  YIELDING: 'yielding',
  ENTERING_RAMP: 'enteringRamp',
  LEAVING_RAMP: 'leavingRamp',
  PARKING: 'parking',
  BLOCKED: 'blocked',
})

export const TRAFFIC_STATE_LIST = Object.freeze(Object.values(TRAFFIC_STATES))

export const TRAFFIC_STATE_LABELS = Object.freeze({
  idle: 'Bereit / ohne Route',
  driving: 'Faehrt',
  approachingIntersection: 'Naehert sich Kreuzung',
  waitingAtTrafficLight: 'Wartet an Ampel',
  changingLane: 'Spurwechsel',
  turning: 'Abbiegen',
  yielding: 'Vorfahrt gewaehren',
  enteringRamp: 'Einfahrt Rampe',
  leavingRamp: 'Ausfahrt Rampe',
  parking: 'Parkt / Ziel erreicht',
  blocked: 'Blockiert',
})

// Gruende fuer einen Blockadezustand.
export const BLOCK_REASONS = Object.freeze({
  LEADER_STOPPED: 'leaderStopped',
  INTERSECTION: 'intersection',
  DOWNSTREAM_BLOCKED: 'downstreamBlocked',
  LANE_CHANGE: 'laneChange',
  LANE_CHANGE_MISSED: 'laneChangeMissed',
  DEAD_END: 'deadEnd',
  NO_ROUTE: 'noRoute',
  SIGNAL: 'signal',
  RAMP_BLOCKED: 'rampBlocked',
  UNKNOWN: 'unknown',
})

// Standard-Fahrzeugparameter (IDM + Sicherheitsabstaende).
export const DEFAULT_AGENT_PARAMS = Object.freeze({
  length: 4.6,
  width: 1.9,
  maxAccel: 2.0,          // m/s^2, komfortable Beschleunigung
  comfortBrake: 2.6,      // m/s^2, komfortable Verzoegerung
  maxBrake: 7.5,          // m/s^2, maximales Bremsen (Notbremse)
  minGap: 2.4,            // m, Mindestabstand zum Vordermann (Stossstange zu Stossstange)
  timeHeadway: 1.35,      // s, Zeitabstand (Reaktions-/Sicherheitszeit)
  idmDelta: 4,            // IDM-Beschleunigungsexponent
  lateralAccelMax: 3.0,   // m/s^2, Komfortgrenze in Kurven
  laneChangeDistance: 14, // m, laterale Wechselstrecke bei mittlerer Geschwindigkeit
  laneChangeMinRemaining: 12, // m, Mindest-Restweg fuer einen Spurwechsel
  laneChangeCooldown: 1.2,    // s, Pause zwischen zwei Spurwechseln
  lookaheadBase: 12,      // m, zusaetzlicher Blick auf die Folgespur
  stopMargin: 0.65,       // m, Abstand der Fahrzeugfront zur Haltelinie
  curveSpeedMargin: 0.95, // Sicherheitsfaktor auf die Kurvengeschwindigkeit
})

// Standardwerte fuer den Fahrzustand (werden von der Simulation gesetzt).
export const DEFAULT_TRAFFIC_OPTIONS = Object.freeze({
  dt: 0.05,
  parkingDuration: 3.0,
  blockedThreshold: 4.0,       // s ohne Bewegung bis Zustand "blocked"
  blockedRecoverSpeed: 1.0,    // m/s, ab dieser Geschwindigkeit gilt ein Fahrzeug als frei
  blockedRerouteCooldown: 3.0, // s zwischen zwei Neuberechnungen im Stau
  blockedMaxReroutes: 3,
  blockedGiveUpTime: 20.0,     // s, danach wird das Fahrzeug fuer eine neue Fahrt recycelt
  deadlockCooldown: 5.0,       // s, Meldeintervall fuer dieselbe Schleife
  routeLoopWindow: 30.0,       // s, Zeitfenster fuer die Erkennung wiederkehrender Spuren
  rampLeaveTime: 1.8,          // s, Zustand "LeavingRamp" nach einem Ebenenwechsel
  spawnMinGap: 18.0,           // m, Mindestabstand beim Erzeugen auf einer Spur
  spawnLengthMin: 14.0,        // m, Mindestlaenge einer Startspur
  destinationTries: 8,         // Versuche fuer eine erreichbare Zielwahl
  destinationMinDistance: 120, // m, bevorzugte Mindestentfernung neuer Ziele
  eventLogLimit: 400,
})

export const LANE_CHANGE_EDGE_KINDS = Object.freeze(['successor', 'laneChange', 'layerTransition'])

export function isTrafficState(value) {
  return TRAFFIC_STATE_LIST.includes(value)
}

export function roundTo(value, decimals = 2) {
  const f = Math.pow(10, decimals)
  return Math.round(value * f) / f
}

export function clampNumber(value, min, max) {
  return value < min ? min : value > max ? max : value
}
