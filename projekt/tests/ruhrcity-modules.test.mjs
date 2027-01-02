import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const gameRoot = path.join(root, 'RuhrCity');
const srcRoot = path.join(gameRoot, 'src');

function listJs(dir) {
  const out = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, entry.name);
    if (entry.isDirectory()) out.push(...listJs(p));
    else if (entry.name.endsWith('.js')) out.push(p);
  }
  return out;
}

const files = listJs(srcRoot);
const modules = new Map();
for (const file of files) {
  const source = fs.readFileSync(file, 'utf8');
  const imports = [];
  const re = /(?:import|export)\s+(?:[^'"]*?\s+from\s+)?['"]([^'"]+)['"]/gs;
  let m;
  while ((m = re.exec(source))) {
    if (!m[1].startsWith('.')) continue;
    const target = path.resolve(path.dirname(file), m[1]);
    imports.push({ specifier: m[1], target });
  }
  modules.set(path.resolve(file), { source, imports });
}

test('alle relativen Modul-Imports existieren', () => {
  for (const [file, mod] of modules) {
    for (const imp of mod.imports) {
      assert.ok(fs.existsSync(imp.target), path.relative(root, file) + ' -> ' + imp.specifier);
    }
  }
});

test('Modulgraph ist zyklenfrei', () => {
  const state = new Map();
  const cycles = [];
  const visit = (node, stack) => {
    if (state.get(node) === 2) return;
    if (state.get(node) === 1) {
      cycles.push([...stack.slice(stack.indexOf(node)), node].map(p => path.relative(root, p)));
      return;
    }
    state.set(node, 1);
    for (const imp of modules.get(node).imports) {
      if (modules.has(imp.target)) visit(imp.target, [...stack, node]);
    }
    state.set(node, 2);
  };
  for (const node of modules.keys()) visit(node, []);
  assert.deepEqual(cycles, []);
});

test('Kernmodule sind unabhaengig von Spielmodulen, Spielmodule importieren einander nicht direkt', () => {
  for (const [file, mod] of modules) {
    const rel = path.relative(srcRoot, file);
    const isMain = rel === 'main.js';
    const isGame = rel.startsWith('game' + path.sep);
    for (const imp of mod.imports) {
      const targetRel = path.relative(srcRoot, imp.target);
      const targetGame = targetRel.startsWith('game' + path.sep);
      if (isMain) continue;
      if (isGame) assert.ok(!targetGame, rel + ' darf kein Spielmodul importieren: ' + imp.specifier);
      else assert.ok(!targetGame, rel + ' (Kern) darf nicht auf Spielmodule zugreifen: ' + imp.specifier);
    }
  }
});

test('main.js installiert alle 32 Domaenenmodule in fester Reihenfolge', () => {
  const main = fs.readFileSync(path.join(srcRoot, 'main.js'), 'utf8');
  const installs = [...main.matchAll(/import \{ install as install(\w+) \} from '\.\/game\/([\w-]+)\.js'/g)];
  assert.equal(installs.length, 32);
  const moduleFiles = fs.readdirSync(path.join(srcRoot, 'game')).filter(f => f.endsWith('.js') && !['boot.js', 'context.js'].includes(f));
  assert.equal(moduleFiles.length, 32);
  assert.deepEqual(new Set(installs.map(m => m[2] + '.js')), new Set(moduleFiles));
  const block = main.slice(main.indexOf('const modules = ['), main.indexOf(']', main.indexOf('const modules = [')));
  const calls = [...block.matchAll(/install\w+/g)].map(m => m[0]);
  assert.deepEqual(calls, installs.map(m => 'install' + m[1]));
});

test('HTML-Shell verweist auf externe Dateien und enthaelt kein Inline-Spielskript', () => {
  const html = fs.readFileSync(path.join(gameRoot, 'RuhrCity.html'), 'utf8');
  assert.ok(html.includes('<script type="module" src="src/main.js"></script>'));
  assert.ok(html.includes('<link rel="stylesheet" href="styles/main.css">'));
  assert.ok(html.includes('<link rel="stylesheet" href="styles/pause.css">'));
  for (const asset of ['textures', 'cars', 'tank', 'carpack']) {
    assert.ok(html.includes('<script src="assets/' + asset + '.js"></script>'));
    assert.ok(fs.existsSync(path.join(gameRoot, 'assets', asset + '.js')));
  }
  assert.ok(!html.includes('// <<< CAR PHYSICS'), 'Fahrphysik darf nicht mehr im HTML stehen');
  assert.ok(!html.includes("'use strict';"), 'kein alter Inline-Spielcode im HTML');
  assert.ok(html.includes('id="offline"'));
  assert.ok(fs.existsSync(path.join(gameRoot, 'styles', 'main.css')));
  assert.ok(fs.existsSync(path.join(gameRoot, 'styles', 'pause.css')));
  assert.ok(fs.existsSync(path.join(gameRoot, 'vendor', 'three.module.js')));
});

test('Protokoll: Nachrichtentypen und Wire-Format bleiben kompatibel', async () => {
  const proto = await import(pathToFileURL(path.join(srcRoot, 'net', 'protocol.js')).href);
  assert.deepEqual({ ...proto.MSG }, {
    HELLO: 'hello', STATE: 'state', ACT: 'act', START_REQ: 'start-req', LEAVE: 'leave',
    WELCOME: 'welcome', START: 'start', ACTBACK: 'actback', WORLD: 'world', GONE: 'gone',
  });
  const msg = { t: proto.MSG.STATE, id: 'RC-ABC234', me: { x: 1.5, z: -2 }, ev: [] };
  assert.equal(proto.encodeMessage(msg), JSON.stringify(msg));
  assert.deepEqual(proto.decodeMessage(proto.encodeMessage(msg)), msg);
  assert.equal(proto.encodeMessage('ping'), 'ping');
  assert.equal(proto.decodeMessage('kein json'), undefined);
  assert.match(proto.newRoomId(), /^RC-[ABCDEFGHJKLMNPQRSTUVWXYZ23456789]{6}$/);
  assert.equal(proto.normalizeRoomId(' rc-abc 234 '), 'RC-ABC234');
  assert.equal(proto.randomBinaryId(20).length, 20);
  assert.equal(proto.roomInfoHash('RC-ABC234').length, 20);
  assert.equal(proto.roomInfoHash('RC-ABC234'), proto.roomInfoHash('RC-ABC234'));
});

test('MpConn nutzt Protokollkodierung und EventBus fuer DataChannel-Ereignisse', async () => {
  const { MpConn } = await import(pathToFileURL(path.join(srcRoot, 'net', 'transport.js')).href);
  const dc = { binaryType: '', readyState: 'connecting', sent: [], send(v) { this.sent.push(v); }, close() { this.readyState = 'closed'; } };
  const conn = new MpConn(dc, 'guest-1', { name: 'Test' });
  const events = [];
  conn.on('open', () => events.push('open'));
  conn.on('data', d => events.push(d.t));
  conn.on('close', () => events.push('close'));
  conn.send({ t: 'hello' });
  assert.equal(dc.sent.length, 0, 'vor open wird nichts gesendet');
  dc.readyState = 'open';
  dc.onopen();
  conn.send({ t: 'hello', name: 'A' });
  assert.equal(dc.sent[0], '{"t":"hello","name":"A"}');
  dc.onmessage({ data: '{"t":"state","me":{"x":1}}' });
  dc.onmessage({ data: 'ungueltig' });
  conn.close();
  assert.deepEqual(events, ['open', 'state', 'close']);
});

test('EventBus isoliert Listener-Fehler und unterstuetzt off', async () => {
  const { EventBus } = await import(pathToFileURL(path.join(srcRoot, 'core', 'event-bus.js')).href);
  const bus = new EventBus();
  const seen = [];
  const bad = () => { throw new Error('ignore'); };
  const good = v => seen.push(v);
  bus.on('x', bad).on('x', good);
  bus.emit('x', 1);
  bus.off('x', bad);
  bus.emit('x', 2, 3);
  assert.deepEqual(seen, [1, 2]);
});

test('ObjectPool gibt Elemente je Schluessel in FIFO-Reihenfolge zurueck', async () => {
  const { ObjectPool } = await import(pathToFileURL(path.join(srcRoot, 'core', 'object-pool.js')).href);
  const pool = new ObjectPool();
  pool.release(6, { i: 0 });
  pool.release(6, { i: 12 });
  assert.deepEqual(pool.acquire(6), { i: 0 });
  assert.equal(pool.size(6), 1);
  assert.equal(pool.acquire(4), undefined);
  assert.deepEqual(pool.acquire(6), { i: 12 });
  assert.equal(pool.acquire(6), undefined);
});

test('Storage-Helfer fallen bei Fehlern sicher zurueck', async () => {
  const store = await import(pathToFileURL(path.join(srcRoot, 'core', 'storage.js')).href);
  const data = new Map();
  globalThis.localStorage = {
    getItem: k => (data.has(k) ? data.get(k) : null),
    setItem: (k, v) => data.set(k, String(v)),
  };
  assert.equal(store.readStore('fehlt'), null);
  assert.equal(store.readStore('fehlt', 'x'), 'x');
  store.writeStore('k', 7);
  assert.equal(store.readStore('k'), '7');
  globalThis.localStorage = { getItem() { throw new Error('blocked'); }, setItem() { throw new Error('blocked'); } };
  assert.equal(store.readStore('k', 'fallback'), 'fallback');
  assert.doesNotThrow(() => store.writeStore('k', 1));
  delete globalThis.localStorage;
});
