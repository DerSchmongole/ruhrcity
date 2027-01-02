// Wiederverwendbarer Object-Pool mit Schluessel-Buckets (z. B. fuer Speichenplaetze
// unterschiedlicher Radanzahl). Elemente werden in FIFO-Reihenfolge wiederverwendet.
export class ObjectPool {
  constructor({ create = null, reset = null } = {}) {
    this._free = new Map()
    this._create = create
    this._reset = reset
  }

  acquire(key = 'default') {
    const list = this._free.get(key)
    if (list && list.length) {
      const item = list.shift()
      if (!list.length) this._free.delete(key)
      return item
    }
    return this._create ? this._create(key) : undefined
  }

  release(key, item) {
    if (this._reset) this._reset(item)
    let list = this._free.get(key)
    if (!list) this._free.set(key, list = [])
    list.push(item)
    return item
  }

  size(key) {
    const list = this._free.get(key)
    return list ? list.length : 0
  }

  clear() {
    this._free.clear()
  }
}
