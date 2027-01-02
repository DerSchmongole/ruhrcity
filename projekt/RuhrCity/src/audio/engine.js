// Gemeinsame Audio-Engine: verwaltet genau einen AudioContext, den Master-Gain,
// die Liste laufender Quellen und das Ein-/Ausschalten der Spielsounds.
export class AudioEngine {
  constructor() {
    this.context = null
    this.master = null
    this.tracked = new Set()
  }

  ensure(enabled = true) {
    if (!this.context || this.context.state === 'closed') {
      this.context = new AudioContext()
      this.master = this.context.createGain()
      this.master.gain.value = enabled ? 1 : 0
      this.master.connect(this.context.destination)
    }
    if (this.context.state === 'suspended') this.context.resume()
  }

  out() {
    return this.master || (this.context && this.context.destination)
  }

  track(source) {
    this.tracked.add(source)
    source.onended = () => this.tracked.delete(source)
    return source
  }

  setEnabled(enabled) {
    if (this.master) this.master.gain.value = enabled ? 1 : 0
  }

  close() {
    if (this.context) {
      try {
        this.context.close()
      } catch {}
    }
    this.context = null
    this.master = null
    this.tracked.clear()
  }
}

export const gameAudio = new AudioEngine()
