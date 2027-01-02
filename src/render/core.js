// Gemeinsamer Rendering-Kern: THREE-Setup, Szene, Kamera, Renderer, Texturen,
// Basisgeometrien und Mesh-Helfer. Alle Spielmodule nutzen diese Instanzen.
import THREE from '../../vendor/three.module.js'

export const T = THREE
export const PI = Math.PI
export const V = (x = 0, y = 0, z = 0) => new T.Vector3(x, y, z)
export const clamp = T.MathUtils.clamp

export const canvas = document.getElementById('game')
export const scene = new T.Scene()
export const camera = new T.PerspectiveCamera(62, 1, .04, 420)
export const renderer = new T.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' })
renderer.setPixelRatio(Math.min(devicePixelRatio, 1.45))

// Heruntergeladene, freie Grafiken (CC0, Poly Haven) fuer den Stil "Realistisch".
// Sie liegen als Daten-URLs in den Assets, damit das Spiel offline bleibt.
export const realTex = {}
export const realTexInfo = {}
export const realSource = globalThis.__RUHR_TEX || {}
const skyReadyHooks = []
const resizeHooks = []

export function onSkyTextureReady(hook) {
  skyReadyHooks.push(hook)
}

export function onResize(hook) {
  resizeHooks.push(hook)
}

for (const k of Object.keys(realSource)) {
  const img = new Image(), t = new T.Texture(img)
  t.wrapS = t.wrapT = T.RepeatWrapping
  t.anisotropy = 4
  t.colorSpace = T.SRGBColorSpace
  if (k === 'sky') t.mapping = T.EquirectangularReflectionMapping
  img.onload = () => {
    t.needsUpdate = true
    if (k === 'sky') for (const hook of skyReadyHooks) hook()
  }
  img.src = realSource[k]
  realTex[k] = t
}

export const REAL_CREDIT = 'Grafiken: Poly Haven, ambientCG (CC0) · Auto-Texturen (echte Fotos): StockSnap, StockyPics (CC0), Jbobby (CC BY-SA 3.0)'

export function resize() {
  renderer.setSize(innerWidth, innerHeight, false)
  camera.aspect = innerWidth / innerHeight
  camera.updateProjectionMatrix()
  for (const hook of resizeHooks) hook()
}
window.onresize = resize

export function group(parent = scene, x = 0, y = 0, z = 0) {
  const g = new T.Group()
  parent.add(g)
  g.position.set(x, y, z)
  return g
}

export const cube = new T.BoxGeometry()
export const ball = new T.SphereGeometry(.5, 14, 10)
export const tube = new T.CylinderGeometry(.5, .5, 1, 12)
export const leaf = new T.DodecahedronGeometry(.52)
export const mats = {}

export function mesh(g, geo, c, x, y, z, w = 1, h = 1, d = 1) {
  const m = new T.Mesh(geo, c.isMaterial ? c : (mats[c] ??= new T.MeshLambertMaterial({ color: c, flatShading: true })))
  m.position.set(x, y, z)
  m.scale.set(w, h, d)
  g.add(m)
  return m
}

export const box = (g, c, ...v) => mesh(g, cube, c, ...v)
export const oval = (g, c, ...v) => mesh(g, ball, c, ...v)
export const cyl = (g, c, ...v) => mesh(g, tube, c, ...v)
