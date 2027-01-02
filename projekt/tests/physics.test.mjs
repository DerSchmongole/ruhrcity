import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
const start = html.indexOf('// <<< PHYSICS');
const end = html.indexOf('// PHYSICS >>>');
assert.ok(start > 0 && end > start, 'Physik-Block nicht in index.html gefunden');
const code = html.slice(start, end);
const mod = await import('data:text/javascript;base64,' + Buffer.from(code, 'utf8').toString('base64'));
const { CAR, createCarState, stepCar, isDrifting, driftAngle, clampToArena, applySlopeGravity } = mod;

const IDLE = { throttle: 0, brake: 0, steer: 0, handbrake: false };
function sim(state, input, seconds) {
  const dt = 1 / 120;
  for (let t = 0; t < seconds; t += dt) stepCar(state, { ...IDLE, ...input }, dt, CAR);
  return state;
}

test('Gas beschleunigt geradeaus', () => {
  const s = sim(createCarState(), { throttle: 1 }, 1);
  assert.ok(s.speed > 5 && s.speed < 20, 'speed=' + s.speed);
  assert.ok(Math.abs(s.x) < 0.01, 'x=' + s.x);
  assert.ok(s.z > 3, 'z=' + s.z);
});

test('Höchsttempo wird begrenzt', () => {
  const s = sim(createCarState(), { throttle: 1 }, 15);
  assert.ok(s.speed <= CAR.maxSpeed + 0.2, 'speed=' + s.speed);
  assert.ok(s.speed > CAR.maxSpeed * 0.85, 'speed=' + s.speed);
});

test('Bremsen führt zum Rückwärtsfahren', () => {
  const s = sim(createCarState(), { throttle: 1 }, 2);
  sim(s, { brake: 1 }, 4);
  assert.ok(s.vForward < -1, 'vForward=' + s.vForward);
  assert.ok(s.vForward >= -CAR.maxReverse - 0.1);
});

test('Lenken dreht nach rechts (heading sinkt) und links (heading steigt)', () => {
  const r = sim(sim(createCarState(), { throttle: 1 }, 1.2), { throttle: 1, steer: 1 }, 0.5);
  const l = sim(sim(createCarState(), { throttle: 1 }, 1.2), { throttle: 1, steer: -1 }, 0.5);
  assert.ok(r.heading < -0.1, 'r=' + r.heading);
  assert.ok(l.heading > 0.1, 'l=' + l.heading);
});

test('Im Stand dreht das Auto nicht', () => {
  const s = sim(createCarState(), { steer: 1 }, 1);
  assert.equal(s.heading, 0);
});

test('Handbremse erzeugt deutlich mehr Drift als normales Lenken', () => {
  const a = sim(sim(createCarState(), { throttle: 1 }, 1.5), { throttle: 1, steer: 1, handbrake: true }, 0.7);
  const b = sim(sim(createCarState(), { throttle: 1 }, 1.5), { throttle: 1, steer: 1 }, 0.7);
  assert.ok(isDrifting(a, CAR), 'Handbremse sollte driften, Winkel=' + driftAngle(a));
  assert.ok(driftAngle(a) > driftAngle(b) + 0.15, 'a=' + driftAngle(a) + ' b=' + driftAngle(b));
});

test('Im Drift hält Gas den Winkel, Gas wegnehmen fängt das Auto wieder', () => {
  const held = sim(sim(createCarState(), { throttle: 1 }, 1.5), { throttle: 1, steer: 1, handbrake: true }, 0.7);
  const angleAfterHandbrake = driftAngle(held);
  sim(held, { throttle: 1, steer: 0.6 }, 0.6);
  assert.ok(driftAngle(held) > 0.15, 'Mit Gas sollte der Drift bleiben: ' + driftAngle(held));

  const released = sim(sim(createCarState(), { throttle: 1 }, 1.5), { throttle: 1, steer: 1, handbrake: true }, 0.7);
  sim(released, { throttle: 1 }, 1.6);
  assert.ok(driftAngle(released) < 0.1, 'Nach Loslassen sollte das Auto sich fangen: ' + driftAngle(released));
  assert.ok(angleAfterHandbrake > driftAngle(released));
});

test('Starkes Lenken bei hohem Tempo dreht nicht unkontrolliert', () => {
  const s = sim(createCarState(), { throttle: 1 }, 12);
  sim(s, { throttle: 1, steer: 1 }, 2);
  // Auto muss noch fahren und darf sich nicht wie ein Kreisel überschlagen haben
  assert.ok(s.speed > 8, 'speed=' + s.speed);
  assert.ok(Math.abs(s.yawRate) <= CAR.maxYawRate + 0.01, 'yawRate=' + s.yawRate);
});

test('Steigung bremst bergauf und beschleunigt bergab', () => {
  const up = createCarState(0, 0, 0);
  up.vz = 10; up.speed = 10;
  applySlopeGravity(up, 0.1, 1);
  assert.ok(up.vz < 10, 'bergauf: vz=' + up.vz);
  const down = createCarState(0, 0, Math.PI);
  down.vz = -10; down.speed = 10;
  applySlopeGravity(down, -0.1, 1);
  assert.ok(down.vz < -10, 'bergab: vz=' + down.vz);
  assert.ok(Math.abs(down.speed - Math.hypot(down.vx, down.vz)) < 1e-9);
});

test('clampToArena hält das Auto in der Fläche', () => {
  const s = createCarState(60, -60, 0);
  s.vx = 10; s.vz = -10;
  clampToArena(s, 55, 1.4);
  assert.equal(s.x, 53.6);
  assert.equal(s.z, -53.6);
  assert.ok(s.vx <= 0 && s.vz >= 0);
});
