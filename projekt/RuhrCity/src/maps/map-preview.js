// Zeichnet die normalisierten Vorschaudaten des Map-Managers auf ein Canvas.
// Nur fuer Browser/Viewer; der Map-Manager selbst bleibt frei von DOM-Code.

const ROAD_COLORS = {
  main: '#f8b84e',
  side: '#9fc3e8',
  residential: '#7f9fbe',
  access: '#8aa0b8',
  upper: '#8b7ff0',
  underground: '#b48cff',
  ring: '#f8b84e',
}

export function drawMapPreview(canvas, preview, options = {}) {
  if (!canvas || typeof canvas.getContext !== 'function') return false
  const ctx = canvas.getContext('2d')
  if (!ctx) return false
  const width = options.width || canvas.width || 480
  const height = options.height || canvas.height || 240
  if (canvas.width !== width) canvas.width = width
  if (canvas.height !== height) canvas.height = height
  const pad = Math.max(8, Math.round(Math.min(width, height) * 0.05))
  const size = Math.min(width - pad * 2, height - pad * 2)
  const offsetX = (width - size) / 2
  const offsetY = (height - size) / 2
  const X = nx => offsetX + nx * size
  const Y = nz => offsetY + nz * size

  ctx.clearRect(0, 0, width, height)
  const bg = ctx.createLinearGradient(0, 0, 0, height)
  bg.addColorStop(0, '#0c1a2d')
  bg.addColorStop(1, '#070f1b')
  ctx.fillStyle = bg
  ctx.fillRect(0, 0, width, height)

  // Dezentes Raster nur als Vorschau-Hintergrund.
  ctx.strokeStyle = 'rgba(125, 163, 204, 0.09)'
  ctx.lineWidth = 1
  for (let i = 1; i < 4; i++) {
    const t = i / 4
    ctx.beginPath()
    ctx.moveTo(offsetX, offsetY + size * t)
    ctx.lineTo(offsetX + size, offsetY + size * t)
    ctx.moveTo(offsetX + size * t, offsetY)
    ctx.lineTo(offsetX + size * t, offsetY + size)
    ctx.stroke()
  }

  if (!preview) {
    ctx.fillStyle = '#94a3b8'
    ctx.font = '600 13px system-ui, sans-serif'
    ctx.textAlign = 'center'
    ctx.fillText('Keine Vorschau verfuegbar', width / 2, height / 2)
    return true
  }

  for (const road of preview.roads || []) {
    if ((road.layer ?? 0) < 0) continue
    ctx.strokeStyle = ROAD_COLORS[road.kind] || '#7f9fbe'
    ctx.globalAlpha = road.kind === 'main' ? 0.95 : 0.72
    ctx.lineWidth = Math.max(1, (road.width || 0.01) * size)
    ctx.lineCap = 'round'
    ctx.beginPath()
    ctx.moveTo(X(road.x1), Y(road.z1))
    ctx.lineTo(X(road.x2), Y(road.z2))
    ctx.stroke()
  }
  for (const road of preview.roads || []) {
    if ((road.layer ?? 0) >= 0) continue
    ctx.strokeStyle = ROAD_COLORS[road.kind] || '#b48cff'
    ctx.globalAlpha = 0.85
    ctx.lineWidth = Math.max(1, (road.width || 0.01) * size * 1.15)
    ctx.setLineDash([4, 3])
    ctx.beginPath()
    ctx.moveTo(X(road.x1), Y(road.z1))
    ctx.lineTo(X(road.x2), Y(road.z2))
    ctx.stroke()
  }
  ctx.setLineDash([])
  ctx.globalAlpha = 1

  for (const garage of preview.garages || []) {
    const gx = X(garage.x)
    const gy = Y(garage.z)
    ctx.fillStyle = garage.kind === 'undergroundGarage' ? '#c084fc' : '#34d399'
    ctx.strokeStyle = '#061019'
    ctx.lineWidth = 2
    ctx.beginPath()
    ctx.arc(gx, gy, Math.max(4, size * 0.018), 0, Math.PI * 2)
    ctx.fill()
    ctx.stroke()
    ctx.fillStyle = '#e2e8f0'
    ctx.font = '600 10px system-ui, sans-serif'
    ctx.textAlign = 'left'
    ctx.fillText(garage.kind === 'undergroundGarage' ? 'TG' : 'PH', gx + 7, gy + 3)
  }

  ctx.strokeStyle = 'rgba(148, 190, 235, 0.45)'
  ctx.lineWidth = 1
  ctx.strokeRect(offsetX + 0.5, offsetY + 0.5, size - 1, size - 1)
  ctx.fillStyle = '#94a3b8'
  ctx.font = '600 10px system-ui, sans-serif'
  ctx.textAlign = 'left'
  ctx.fillText(preview.sizeLabel || '', offsetX + 6, offsetY + size - 7)
  ctx.textAlign = 'right'
  ctx.fillText(preview.seed !== null && preview.seed !== undefined ? 'Seed ' + preview.seed : 'Legacy', offsetX + size - 6, offsetY + size - 7)
  return true
}
