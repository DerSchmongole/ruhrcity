import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import crypto from 'node:crypto';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const html = fs.readFileSync(path.join(root, 'RuhrCity', 'src', 'game', 'vehicles.js'), 'utf8');
const start = html.indexOf('// <<< CAR PHYSICS');
const end = html.indexOf('// CAR PHYSICS >>>');
assert.ok(start > 0 && end > start, 'Fahrphysik-Block nicht in src/game/vehicles.js gefunden');
const block = html.slice(start, end);
assert.equal(crypto.createHash('md5').update(block).digest('hex'), '88479408b85d6b123c67321edb7d76a6', 'Fahrphysik-Block muss unveraendert bleiben');
const code = block + '\nexport { DRIVE, stepDrive, resolveCarCollision, isCarDrifting };';
const mod = await import('data:text/javascript;base64,' + Buffer.from(code, 'utf8').toString('base64'));
const { DRIVE, stepDrive, resolveCarCollision, isCarDrifting } = mod;

const IDLE = { throttle: 0, brake: 0, steer: 0, handbrake: false };
const newCar = (x = 0, z = 0, angle = 0) => ({ x, z, angle, vx: 0, vz: 0, yawRate: 0, steer: 0, speed: 0, vRight: 0, slip: 0 });
function sim(car, input, seconds, boxes = [], dt = 1 / 120) {
  let impact = 0;
  for (let t = 0; t < seconds; t += dt) impact = Math.max(impact, stepDrive(car, { ...IDLE, ...input }, dt, boxes, DRIVE));
  return { car, impact };
}

test('Gas beschleunigt geradeaus entlang der Fahrzeugfront (-z)', () => {
  const { car } = sim(newCar(), { throttle: 1 }, 1);
  assert.ok(car.speed > 5 && car.speed < 12, 'speed=' + car.speed);
  assert.ok(Math.abs(car.x) < 0.01);
  assert.ok(car.z < -3, 'z=' + car.z);
});

test('Rückwärtsgang und Bremsen funktionieren', () => {
  const car = newCar();
  sim(car, { throttle: 1 }, 2);
  const v = car.speed;
  sim(car, { brake: 1 }, 0.6);
  assert.ok(car.speed < v * 0.3, 'speed=' + car.speed);
  sim(car, { brake: 1 }, 4);
  assert.ok(car.speed < -4 && car.speed >= -DRIVE.maxReverse - 0.01, 'speed=' + car.speed);
});

test('Lenkung dreht bei Fahrt links/rechts und nicht im Stand', () => {
  const still = sim(newCar(), { steer: 1 }, 0.5).car;
  assert.ok(Math.abs(still.angle) < 0.001);
  const right = sim(newCar(), { throttle: 1 }, 1.2).car;
  sim(right, { throttle: 1, steer: -1 }, 0.5);
  const left = sim(newCar(), { throttle: 1 }, 1.2).car;
  sim(left, { throttle: 1, steer: 1 }, 0.5);
  assert.ok(right.angle < -0.1, 'right=' + right.angle);
  assert.ok(left.angle > 0.1, 'left=' + left.angle);
});

test('Normales Fahren bleibt stabil, Vollgas-Lenken driftet kontrolliert', () => {
  const car = newCar(0, 60);
  sim(car, { throttle: 1 }, 4);
  const gentle = { ...car };
  sim(gentle, { throttle: 1, steer: 0.4 }, 1.5);
  assert.ok(gentle.slip < 0.15, 'sanftes Einlenken: slip=' + gentle.slip);
  assert.ok(!isCarDrifting(gentle));

  const before = car.speed;
  sim(car, { throttle: 1, steer: 1 }, 1.5);
  assert.ok(car.slip < 0.6, 'slip=' + car.slip);
  assert.ok(car.speed > before * 0.35, 'speed=' + car.speed);
});

test('Handbremse bricht das Heck aus, Gas hält den Drift, Loslassen fängt das Auto', () => {
  const car = newCar();
  sim(car, { throttle: 1 }, 2);
  sim(car, { throttle: 1, steer: 1, handbrake: true }, 0.5);
  assert.ok(isCarDrifting(car), 'sollte driften, slip=' + car.slip);
  assert.ok(car.slip > 0.3, 'slip=' + car.slip);

  const held = { ...car };
  sim(held, { throttle: 1, steer: 0.5 }, 0.5);
  assert.ok(isCarDrifting(held), 'Drift sollte mit Gas bleiben: ' + held.slip);

  const released = { ...car };
  sim(released, { throttle: 1 }, 1.5);
  assert.ok(released.slip < 0.1, 'nach Loslassen: slip=' + released.slip);
  assert.ok(!isCarDrifting(released));
});

test('Handbremse geradeaus bremst ohne Ausbrechen', () => {
  const car = newCar();
  sim(car, { throttle: 1 }, 2);
  const v = car.speed;
  sim(car, { handbrake: true }, 1.5);
  assert.ok(car.speed < v * 0.35, 'speed=' + car.speed);
  assert.ok(car.slip < 0.05, 'slip=' + car.slip);
});

test('Kopf-Aufprall stoppt vor dem Hindernis, schräger Aufprall rutscht weiter', () => {
  const wall = { x: 0, z: -20, w: 30, d: 2, h: 3 };
  const head = sim(newCar(), { throttle: 1 }, 3, [wall]);
  assert.ok(head.car.z >= -18 + DRIVE.halfLength - 0.01, 'z=' + head.car.z);
  assert.ok(Math.abs(head.car.speed) < 0.2, 'speed=' + head.car.speed);
  assert.ok(head.impact > 5, 'impact=' + head.impact);

  const glance = sim(newCar(-12, 0, -0.12), { throttle: 1 }, 2.5, [wall]);
  assert.ok(glance.car.x > -10.5, 'sollte entlang rutschen, x=' + glance.car.x);
  assert.ok(glance.car.z >= -18 + DRIVE.halfLength - 0.01, 'z=' + glance.car.z);
  assert.ok(glance.impact < head.impact, 'schräg=' + glance.impact + ' gerade=' + head.impact);
});

test('Dünne Hindernisse werden nicht durchfahren, Weltrand hält', () => {
  const post = { x: 0, z: -30, w: 0.2, d: 0.2, h: 3 };
  const car = newCar();
  car.vz = -DRIVE.maxSpeed;
  for (let i = 0; i < 180; i++) stepDrive(car, { throttle: 1 }, 1 / 60, [post], DRIVE);
  assert.ok(car.z >= -30 + 0.2 + DRIVE.halfLength - 0.01, 'z=' + car.z);

  const edge = newCar();
  edge.vz = -DRIVE.maxSpeed;
  for (let i = 0; i < 400; i++) stepDrive(edge, { throttle: 1 }, 1 / 60, [], DRIVE);
  assert.ok(edge.z >= -(74.775 - DRIVE.halfLength) - 0.01, 'z=' + edge.z);
});

test('Auto fährt bis zur Hauswand (kein Bordstein-Stopp)', () => {
  const building = { type: 'box', x: 13, z: 20, w: 6.01, d: 6.01, angle: 0, h: 20 };
  const car = newCar(0, 20, -Math.PI / 2); // Front zeigt nach +x
  sim(car, { throttle: 1 }, 3, [building]);
  const front = car.x + DRIVE.halfLength;
  assert.ok(Math.abs(front - 6.99) < 0.06, 'front=' + front);
});

test('Kreis-Hindernis (Baumstamm) stoppt exakt an der runden Kante', () => {
  const tree = { type: 'circle', x: 0.4, z: -10, r: 0.18, h: 5 };
  const car = newCar();
  sim(car, { throttle: 1 }, 3, [tree]);
  const front = car.z - DRIVE.halfLength;
  assert.ok(Math.abs(front - (-10 + 0.18)) < 0.06, 'front=' + front);
  assert.ok(Math.abs(car.x) < 0.05, 'x=' + car.x);
});

test('Geparktes Auto ist ein gedrehtes Rechteck, kein Quadrat', () => {
  const parked = { type: 'box', x: 0, z: -12, w: 1.15, d: 2.15, angle: 0, h: 1.6 };
  const car = newCar();
  sim(car, { throttle: 1 }, 2.5, [parked]);
  const expected = -12 + 2.15 + DRIVE.halfLength;
  assert.ok(Math.abs(car.z - expected) < 0.06, 'z=' + car.z + ' expected=' + expected);
});

test('Laterne und Baum werden bei Tempo umfahren statt zu blockieren', () => {
  const lampProp = { kind: 'lamp', broken: false, breakSpeed: 2 };
  const pole = { type: 'circle', x: 0, z: -10, r: 0.18, h: 5, prop: lampProp };
  const fast = newCar(); fast.vz = -12; fast.speed = 12;
  for (let i = 0; i < 120; i++) stepDrive(fast, { throttle: 1 }, 1 / 60, [pole], DRIVE);
  assert.ok(lampProp.broken, 'Laterne sollte umfallen');
  assert.ok(fast.z < -12, 'Auto fährt durch, z=' + fast.z);
  assert.equal(fast.breaks?.length, 1, 'ein Umfahr-Ereignis');
  assert.ok(fast.speed > 4, 'Auto verliert nur wenig Tempo: ' + fast.speed);

  const treeProp = { kind: 'tree', broken: false, breakSpeed: 2.8 };
  const trunk = { type: 'circle', x: 0, z: -10, r: 0.18, h: 5, prop: treeProp };
  const slow = newCar(0, -7.9, 0); slow.vz = -2; slow.speed = 2;
  for (let i = 0; i < 30; i++) stepDrive(slow, { throttle: 0 }, 1 / 60, [trunk], DRIVE);
  assert.ok(!treeProp.broken, 'Bei Schrittempo bleibt der Baum stehen');
  assert.ok(slow.z >= -10 + 0.18 + DRIVE.halfLength - 0.02, 'z=' + slow.z);
});

test('Parkendes Auto wird bei Aufprall weggeschoben und dreht sich', () => {
  const parked = { x: 0, z: -12, angle: 0, vx: 0, vz: 0, yawRate: 0, bounds: { x: 0, z: -12, w: 1.159, d: 2.157, angle: 0 } };
  const box = { type: 'box', x: 0, z: -12, w: 1.159, d: 2.157, angle: 0, h: 1.5, y0: 0, car: parked };
  const car = newCar(0.5, -7.6, 0); car.vz = -10; car.speed = 10;
  let impact = 0;
  for (let i = 0; i < 60; i++) impact = Math.max(impact, stepDrive(car, { brake: 1 }, 1 / 60, [box], DRIVE));
  assert.ok(parked.loose, 'getroffenes Auto ist jetzt beweglich');
  assert.ok(parked.vz < -1, 'wird in Fahrtrichtung geschoben: ' + parked.vz);
  assert.ok(Math.abs(parked.yawRate) > 0.001, 'seitlicher Treffer dreht das Auto: ' + parked.yawRate);
  assert.ok(car.z > box.z, 'Auto bleibt vor dem geschobenen Auto');
  assert.ok(impact > 3, 'impact=' + impact);
  assert.equal(car.rams?.length, 1, 'ein Aufprall-Ereignis');
});

test('SAT löst Eckenkollision auf und dämpft die Geschwindigkeit', () => {
  const car = newCar();
  car.angle = 0.8; car.vx = 6; car.vz = -6;
  const impact = resolveCarCollision(car, [{ x: 0, z: -1.8, w: 0.7, d: 0.7, h: 1 }], DRIVE);
  assert.ok(impact > 1, 'impact=' + impact);
  assert.ok(Math.hypot(car.vx, car.vz) < 8.4, 'vel=' + Math.hypot(car.vx, car.vz));
});
