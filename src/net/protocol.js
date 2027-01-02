// P2P-Protokoll: Nachrichtentypen, Raum-IDs, Tracker-Kennung und JSON-Serialisierung.
// Die Kodierung bleibt exakt kompatibel zum bisherigen Wire-Format (JSON-Objekte).

export const MSG = Object.freeze({
  HELLO: 'hello',
  STATE: 'state',
  ACT: 'act',
  START_REQ: 'start-req',
  LEAVE: 'leave',
  WELCOME: 'welcome',
  START: 'start',
  ACTBACK: 'actback',
  WORLD: 'world',
  GONE: 'gone',
})

const ROOM_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'

export function newRoomId() {
  let s = ''
  for (let i = 0; i < 6; i++) s += ROOM_ALPHABET[Math.floor(Math.random() * ROOM_ALPHABET.length)]
  return 'RC-' + s
}

export function normalizeRoomId(value) {
  return String(value || '').trim().toUpperCase().replace(/\s+/g, '')
}

export function randomBinaryId(length) {
  const bytes = new Uint8Array(length)
  try {
    crypto.getRandomValues(bytes)
  } catch {
    for (let i = 0; i < length; i++) bytes[i] = Math.floor(Math.random() * 256)
  }
  let s = ''
  for (let i = 0; i < length; i++) s += String.fromCharCode(bytes[i])
  return s
}

// 20-Byte-Kennung des Raums, deterministisch aus der Raum-ID (gleiche ID = gleicher Schwarm).
export function roomInfoHash(code) {
  let h = 2166136261 >>> 0
  const s = 'ruhrcity-mp:' + code
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i)
    h = Math.imul(h, 16777619) >>> 0
  }
  let out = ''
  for (let i = 0; i < 20; i++) {
    h ^= h << 13
    h >>>= 0
    h ^= h >>> 17
    h ^= h << 5
    h >>>= 0
    out += String.fromCharCode(h & 255)
  }
  return out
}

// DataChannel-Nutzlast: Strings bleiben unveraendert, Objekte werden als JSON kodiert.
export function encodeMessage(message) {
  return typeof message === 'string' ? message : JSON.stringify(message)
}

export function decodeMessage(raw) {
  try {
    return JSON.parse(raw)
  } catch {
    return undefined
  }
}
