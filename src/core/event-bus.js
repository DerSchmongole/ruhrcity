// Kleiner synchroner Event-Bus. Listener laufen in einer Kopie der Liste;
// Fehler einzelner Listener werden isoliert, damit der Sender weiterlaeuft.
export class EventBus {
  constructor() {
    this._handlers = new Map()
  }

  on(type, listener) {
    let list = this._handlers.get(type)
    if (!list) this._handlers.set(type, list = [])
    list.push(listener)
    return this
  }

  off(type, listener) {
    const list = this._handlers.get(type)
    if (!list) return this
    const index = list.indexOf(listener)
    if (index >= 0) list.splice(index, 1)
    if (!list.length) this._handlers.delete(type)
    return this
  }

  emit(type, a, b) {
    const list = this._handlers.get(type)
    if (!list) return
    for (const listener of list.slice()) {
      try {
        listener(a, b)
      } catch {}
    }
  }

  clear() {
    this._handlers.clear()
  }
}
