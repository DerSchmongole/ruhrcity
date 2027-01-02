// Tests fuer den spielbaren Fahrmodus der organischen Stadtansicht
// (src/traffic/drive-model.js): Fahrphysik, Kollisionen, Spawn und Kamera.
import test from 'node:test'
import assert from 'node:assert/strict'
import { generateCity } from '../RuhrCity/src/city/city-generator.js'
import {
  DRIVE_TUNING,
  createDriveState,
  stepDriveState,
  createDriveColliderIndex,
  testDriveCollision,
  resolveDriveMove,
  findDriveSpawn,
  driveCameraPose,
} from '../RuhrCity/src/traffic/drive-model.js'

const DT = 1 / 60

function drive(state, input, seconds, tuning = DRIVE_TUNING) {
  for (let t = 0; t < seconds; t += DT) stepDriveState(state, input, DT, tuning)
  return state
}

test('Fahrmodell: Gas, Bremse, Rueckwaertsgang, Lenkung und Tempolimit', () => {
  // Gas: faehrt in Blickrichtung (heading 0 = +Z), kaum Seitwaertsdrift.
  const s = createDriveState({ x: 0, z: 0, heading: 0 })
  drive(s, { throttle: 1 }, 2)
  assert.ok(s.z > 8, 'Nach 2 s Gasstrecke: ' + s.z.toFixed(2) + ' m')
  assert.ok(Math.abs(s.x) < 0.01)
  assert.ok(s.speed > 10, 'Geschwindigkeit nach 2 s: ' + s.speed.toFixed(2) + ' m/s')
  assert.ok(Math.abs(s.odometer - s.z) < 0.05, 'Wegstrecke zaehlt mit')

  // Ausrollen: Roll- und Luftwiderstand bringen das Auto zum Stehen.
  drive(s, {}, 8)
  assert.ok(Math.abs(s.speed) < 0.2, 'Ausrollen: ' + s.speed.toFixed(3))
  const restZ = s.z
  drive(s, {}, 1)
  assert.ok(Math.abs(s.z - restZ) < 0.05, 'Kein Weiterrollen ohne Gas')

  // Bremse aus Fahrt, danach Rueckwaertsgang mit begrenztem Tempo.
  const r = createDriveState({ x: 0, z: 0, heading: 0 })
  drive(r, { throttle: 1 }, 2)
  const fwd = r.z
  drive(r, { brake: 1 }, 0.9)
  assert.ok(r.speed <= 0.01, 'Bremse stoppt das Auto: ' + r.speed.toFixed(2))
  drive(r, { brake: 1 }, 3)
  assert.ok(r.speed < -2, 'Rueckwaertsgang: ' + r.speed.toFixed(2))
  assert.ok(r.z < fwd, 'Rueckwaerts bewegt sich in -Z')
  drive(r, { brake: 1 }, 10)
  assert.ok(r.speed >= -DRIVE_TUNING.maxReverse - 0.01, 'Rueckwaertstempo begrenzt')

  // Lenkung: rechts einschlagen dreht nach rechts (+X), Loslassen zentriert.
  const c = createDriveState({ x: 0, z: 0, heading: 0 })
  drive(c, { throttle: 1, steer: 1 }, 2)
  assert.ok(c.heading > 0.2, 'Heading nach Rechtskurve: ' + c.heading.toFixed(3))
  assert.ok(c.x > 0.5, 'Rechtskurve fuehrt nach +X: ' + c.x.toFixed(2))
  assert.ok(c.steer > 0.05)
  drive(c, { throttle: 1, steer: 0 }, 1.2)
  assert.ok(Math.abs(c.steer) < 0.01, 'Lenkung kehrt in die Mitte zurueck')
  assert.ok(Math.abs(c.yawRate) < 0.01)

  // Linkskurve spiegelt die Rechtskurve.
  const l = createDriveState({ x: 0, z: 0, heading: 0 })
  drive(l, { throttle: 1, steer: -1 }, 2)
  assert.ok(l.heading < -0.2 && l.x < -0.5)

  // Tempolimit: naehert sich maxSpeed an, ueberschreitet es nicht.
  const f = createDriveState({ x: 0, z: 0, heading: 0 })
  drive(f, { throttle: 1 }, 45)
  assert.ok(f.speed <= DRIVE_TUNING.maxSpeed + 0.01, 'Tempolimit: ' + f.speed.toFixed(2))
  assert.ok(f.speed > DRIVE_TUNING.maxSpeed * 0.85, 'Hoechsttempo erreicht: ' + f.speed.toFixed(2))

  // Handbremse verzoegert stark.
  const hb = createDriveState({ x: 0, z: 0, heading: 0 })
  drive(hb, { throttle: 1 }, 3)
  const before = hb.speed
  drive(hb, { handbrake: true }, 2)
  assert.ok(Math.abs(hb.speed) < 0.5, 'Handbremse: ' + hb.speed.toFixed(2) + ' (vorher ' + before.toFixed(2) + ')')

  // Randfaelle: dt 0 aendert nichts, riesiges dt wird begrenzt und bleibt endlich.
  const e = createDriveState({ x: 1, z: 2, heading: 0 })
  stepDriveState(e, { throttle: 1 }, 0)
  assert.equal(e.x, 1)
  assert.equal(e.z, 2)
  stepDriveState(e, { throttle: 1, steer: 1 }, 10)
  assert.ok(Number.isFinite(e.x) && Number.isFinite(e.z) && Number.isFinite(e.heading))
})

test('Fahrmodell: Gebaeudekollision, Gleiten und Weltgrenze', () => {
  const city = {
    layout: { center: { x: 0, z: 0 } },
    params: { mapSize: 100 },
    buildings: [{ id: 'b1', footprint: [{ x: 0, z: 0 }, { x: 10, z: 0 }, { x: 10, z: 10 }, { x: 0, z: 10 }], height: 12 }],
    parkingGarages: [{ id: 'g1', center: { x: 40, z: 40 }, width: 10, depth: 8, footprint: [{ x: 35, z: 36 }, { x: 45, z: 36 }, { x: 45, z: 44 }, { x: 35, z: 44 }] }],
  }
  const index = createDriveColliderIndex(city)
  assert.equal(index.count, 2, 'Gebaeude und Parkhaus sind Hindernisse')
  assert.equal(testDriveCollision(index, 5, 5, 0.5)?.id, 'b1')
  assert.equal(testDriveCollision(index, 40, 40, 0.5)?.id, 'g1')
  assert.equal(testDriveCollision(index, -5, 5, 1.0), null)
  assert.equal(testDriveCollision(index, -0.5, 5, 1.0)?.id, 'b1', 'Kollisionskreis naehert sich der Wand')
  assert.equal(testDriveCollision(index, -1.2, 5, 1.0), null, 'Kollisionskreis ausserhalb der Wand')
  assert.ok(index.bounds.maxX === 66 && index.bounds.minZ === -66, 'Weltgrenze folgt der Kartengroesse')

  // Fahrt gegen die Gebaeudewand (heading pi/2 = +X): Das Auto stoppt davor.
  const s = createDriveState({ x: -8, z: 5, heading: Math.PI / 2 })
  for (let i = 0; i < 300; i++) {
    const prev = { x: s.x, z: s.z }
    stepDriveState(s, { throttle: 1 }, DT)
    resolveDriveMove(index, prev, { x: s.x, z: s.z }, s)
  }
  assert.ok(s.x < -2.2, 'Stoppt vor der Wand: x=' + s.x.toFixed(2))
  assert.ok(s.x > -4, 'Faehrt bis an die Wand heran: x=' + s.x.toFixed(2))
  assert.ok(s.collisions > 0, 'Kollision wird gezaehlt')
  assert.ok(Math.abs(s.speed) < 3, 'Aufprall bremst das Auto: ' + s.speed.toFixed(2))

  // Gleiten: diagonale Bewegung an der Wand entlang behaelt die freie Achse.
  const g = createDriveState({ x: -2.5, z: -2, heading: 0 })
  g.vx = 30
  g.vz = 30
  const slide = resolveDriveMove(index, { x: -2.5, z: -2 }, { x: -1.0, z: 0 }, g)
  assert.equal(slide.blocked, true)
  assert.ok(Math.abs(g.x - (-1.0)) < 1e-9, 'X-Bewegung gleitet weiter: ' + g.x)
  assert.ok(Math.abs(g.z - (-2)) < 1e-9, 'Z-Bewegung wird gestoppt: ' + g.z)
  assert.equal(g.collisions, 1)

  // Freie Fahrt aendert nichts.
  const free = createDriveState({ x: -20, z: -20, heading: 0 })
  free.vx = 0
  free.vz = 10
  const res = resolveDriveMove(index, { x: -20, z: -20 }, { x: -20, z: -19.5 }, free)
  assert.equal(res.blocked, false)
  assert.equal(free.x, -20)
  assert.equal(free.z, -19.5)
  assert.equal(free.collisions, 0)

  // Weltgrenze: Position wird geklemmt, Geschwindigkeit in der Richtung genullt.
  const b = createDriveState({ x: 60, z: 0, heading: Math.PI / 2 })
  b.vx = 20
  b.speed = 20
  const edge = resolveDriveMove(index, { x: 60, z: 0 }, { x: 500, z: 0 }, b)
  assert.equal(edge.hitBounds, true)
  assert.equal(b.x, 66)
  assert.equal(b.vx, 0)
  assert.equal(b.speed, 0)
})

test('Fahrmodell: Startpunkt, Kollisionsindex und Kamera in der erzeugten Stadt', () => {
  for (const variant of ['gardenCity', 'metropolis']) {
    const city = generateCity({ variant })
    const spawn = findDriveSpawn(city)
    assert.ok(spawn.laneId, variant + ': Startspur vorhanden')
    assert.ok(spawn.roadName, variant + ': Strassenname vorhanden')
    assert.ok(Number.isFinite(spawn.heading))
    const center = city.layout.center
    const dist = Math.hypot(spawn.x - center.x, spawn.z - center.z)
    assert.ok(dist < city.params.mapSize * 0.3, variant + ': Startpunkt nahe der Stadtmitte (' + dist.toFixed(0) + ' m)')

    // Startspur ist eine gerade, oeffentliche Spur auf Ebene 0.
    const lane = city.network.getAllLanes().find(l => l.id === spawn.laneId)
    assert.ok(lane, variant + ': Startspur existiert')
    assert.equal(lane.type, 'straight')
    assert.equal(lane.layer, 0)
    assert.equal(lane.isInternal, false)
    assert.ok(lane.length >= 24)
    // Startpunkt liegt auf der Spur, heading zeigt in Fahrtrichtung.
    let best = Infinity
    let dir = null
    for (let i = 0; i < lane.polyline.length - 1; i++) {
      const a = lane.polyline[i]
      const b = lane.polyline[i + 1]
      const dx = b.x - a.x
      const dz = b.z - a.z
      const len2 = Math.max(1e-9, dx * dx + dz * dz)
      const t = Math.max(0, Math.min(1, ((spawn.x - a.x) * dx + (spawn.z - a.z) * dz) / len2))
      const px = a.x + dx * t
      const pz = a.z + dz * t
      const d = Math.hypot(spawn.x - px, spawn.z - pz)
      if (d < best) {
        best = d
        const seg = Math.sqrt(len2)
        dir = { x: dx / seg, z: dz / seg }
      }
    }
    assert.ok(best < 0.05, variant + ': Startpunkt liegt auf der Spur (' + best.toFixed(3) + ' m)')
    assert.ok(Math.abs(Math.sin(spawn.heading) - dir.x) < 0.02 && Math.abs(Math.cos(spawn.heading) - dir.z) < 0.02, variant + ': Blickrichtung folgt der Spur')

    // Kollisionsindex deckt Gebaeude und Parkhaeuser ab; der Startpunkt ist frei.
    const index = createDriveColliderIndex(city)
    const garagesWithFootprint = city.parkingGarages.filter(g => Array.isArray(g.footprint) && g.footprint.length >= 3).length
    assert.equal(index.count, city.buildings.length + garagesWithFootprint, variant + ': Hindernisanzahl')
    const offX = Math.sin(spawn.heading) * DRIVE_TUNING.axleOffset
    const offZ = Math.cos(spawn.heading) * DRIVE_TUNING.axleOffset
    assert.equal(testDriveCollision(index, spawn.x + offX, spawn.z + offZ, DRIVE_TUNING.bodyRadius), null, variant + ': Vorderachse frei')
    assert.equal(testDriveCollision(index, spawn.x - offX, spawn.z - offZ, DRIVE_TUNING.bodyRadius), null, variant + ': Hinterachse frei')
  }
})

test('Fahrmodell: Verfolgerkamera liegt hinter dem Auto und reagiert auf Tempo', () => {
  const slow = { x: 10, z: 20, heading: 0, speed: 0 }
  const p0 = driveCameraPose(slow)
  assert.ok(p0.position.z < 20, 'Kamera hinter dem Fahrzeug')
  assert.ok(Math.abs(p0.position.x - 10) < 1e-9)
  assert.ok(p0.position.y > 5, 'Kamera ueber dem Fahrzeug')
  assert.ok(p0.target.z > 20, 'Blickziel vor dem Fahrzeug')
  assert.ok(p0.fov >= 60 && p0.fov <= 78)

  // Heading pi/2 (+X): Kamera liegt auf der -X-Seite.
  const east = driveCameraPose({ x: 0, z: 0, heading: Math.PI / 2, speed: 0 })
  assert.ok(east.position.x < 0 && Math.abs(east.position.z) < 1e-6)

  // Schneller: groesserer Abstand, hoehere Kamera, weiteres Blickfeld (begrenzt).
  const fast = driveCameraPose({ x: 10, z: 20, heading: 0, speed: 30 })
  assert.ok(fast.distance > p0.distance)
  assert.ok(fast.position.y > p0.position.y)
  assert.ok(fast.fov > p0.fov)
  const maxed = driveCameraPose({ x: 0, z: 0, heading: 0, speed: 200 })
  assert.ok(maxed.fov <= 78, 'Sichtfeld bleibt begrenzt')
})
