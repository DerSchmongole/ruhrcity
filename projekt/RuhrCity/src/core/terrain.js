// Gemeinsame Gelaendehoehe: Gehwegflaechen liegen 0.11 m hoeher als Strassen.
export function terrainHeight(x, z) {
  return Math.abs(x - Math.round(x / 38) * 38) > 4.8 && Math.abs(z - Math.round(z / 38) * 38) > 4.8 ? 0.11 : 0.013
}
