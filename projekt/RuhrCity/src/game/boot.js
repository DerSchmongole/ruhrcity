// Frueher Boot-Schritt: Fehleranzeige und Offline-Download vorbereiten.
import { prepareOfflineDownload } from '../ui/offline.js'

window.onerror = m => {
  const info = document.getElementById('info')
  if (info) info.textContent = 'Spiel konnte nicht geladen werden. Bitte in einem Browser mit WebGL öffnen. ' + m
}

prepareOfflineDownload()
