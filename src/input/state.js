// Gemeinsamer Eingabezustand fuer Tastatur und Mausblick.
export function createInputState() {
  return {
    keys: {},
    edgeX: 0,
    edgeY: 0,
    clearKeys() {
      this.keys = {}
    },
    resetEdges() {
      this.edgeX = 0
      this.edgeY = 0
    },
  }
}
