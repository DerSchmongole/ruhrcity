// Zentraler Spielkontext. Die Domaenenmodule importieren einander nicht; sie
// stellen ihre oeffentliche Schnittstelle als Eigenschaften auf ctx bereit.
export function createGameContext() {
  return {}
}

// Spiegelt Kontext- und Kernwerte fuer bestehende Debug-/Smoke-Tests auf window.
// Das aendert nichts am Spielablauf, haelt aber die bisherigen globalen Namen verfuegbar.
export function exposeGlobals(ctx, extra = {}) {
  for (const key of Object.keys(extra)) {
    try {
      Object.defineProperty(window, key, { configurable: true, enumerable: false, get: () => extra[key] })
    } catch {}
  }
  for (const key of Object.keys(ctx)) {
    if (key === 'ctx' || key === 'window' || key === 'document' || key === 'location') continue
    try {
      Object.defineProperty(window, key, {
        configurable: true,
        enumerable: false,
        get: () => ctx[key],
        set: value => { ctx[key] = value },
      })
    } catch {}
  }
}
