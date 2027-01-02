// Sicherer Zugriff auf localStorage (z. B. im privaten Modus oder bei file://).
export function readStore(key, fallback = null) {
  try {
    const value = localStorage.getItem(key)
    return value === null ? fallback : value
  } catch {
    return fallback
  }
}

export function writeStore(key, value) {
  try {
    localStorage.setItem(key, String(value))
  } catch {}
}
