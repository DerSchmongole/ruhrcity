// P2P-Transporttest mit lokaler WebSocket-/WebRTC-Attrappe:
// prueft Tracker-Signalisierung, Offer/Answer, DataChannel, Nachrichten und Close.
import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const transportUrl = pathToFileURL(path.join(root, 'RuhrCity', 'src', 'net', 'transport.js')).href;

const waitFor = async (check, ms = 3000) => {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    if (check()) return;
    await new Promise(r => setTimeout(r, 10));
  }
  throw new Error('waitFor timeout');
};

// --- WebSocket-Tracker-Attrappe -------------------------------------------------
const swarms = new Map();
const sockets = new Set();

function swarmFor(ws, hash) {
  const key = ws.url + '|' + hash;
  let swarm = swarms.get(key);
  if (!swarm) swarms.set(key, swarm = new Map());
  return swarm;
}

function deliver(ws, msg) {
  if (!ws || ws.readyState !== 1) return;
  setTimeout(() => {
    if (ws.readyState === 1 && typeof ws.onmessage === 'function') ws.onmessage({ data: JSON.stringify(msg) });
  }, 0);
}

function trackRoute(ws, m) {
  const swarm = swarmFor(ws, m.info_hash);
  if (m.peer_id) {
    ws._peerId = m.peer_id;
    ws._swarm = swarm;
    let set = swarm.get(m.peer_id);
    if (!set) swarm.set(m.peer_id, set = new Set());
    set.add(ws);
  }
  if (m.answer && m.to_peer_id) {
    const targets = swarm.get(m.to_peer_id);
    if (targets) for (const s of targets) deliver(s, { action: 'announce', info_hash: m.info_hash, peer_id: m.peer_id, answer: m.answer, offer_id: m.offer_id });
    return;
  }
  if (Array.isArray(m.offers)) {
    for (const [pid, set] of swarm) {
      if (pid === m.peer_id) continue;
      for (const s of set) {
        for (const off of m.offers) deliver(s, { action: 'announce', info_hash: m.info_hash, peer_id: m.peer_id, offer_id: off.offer_id, offer: off.offer });
      }
    }
    deliver(ws, { action: 'announce', info_hash: m.info_hash, peer_id: m.peer_id, interval: 0 });
    return;
  }
  if (m.offer && m.to_peer_id) {
    const targets = swarm.get(m.to_peer_id);
    if (targets) for (const s of targets) deliver(s, { action: 'announce', info_hash: m.info_hash, peer_id: m.peer_id, offer_id: m.offer_id, offer: m.offer });
    return;
  }
  // Announce-Antwort des Trackers (oeffnet Host/Gast)
  deliver(ws, { action: 'announce', info_hash: m.info_hash, peer_id: m.peer_id, interval: 0 });
}

class FakeWebSocket {
  constructor(url) {
    this.url = url;
    this.readyState = 0;
    this.onopen = null;
    this.onmessage = null;
    this.onclose = null;
    this.onerror = null;
    sockets.add(this);
    setTimeout(() => {
      if (this.readyState !== 0) return;
      this.readyState = 1;
      if (typeof this.onopen === 'function') this.onopen();
    }, 0);
  }
  send(raw) {
    if (this.readyState !== 1) throw new Error('socket not open');
    trackRoute(this, JSON.parse(raw));
  }
  close() {
    if (this.readyState === 3) return;
    this.readyState = 3;
    sockets.delete(this);
    if (this._swarm && this._peerId) {
      const set = this._swarm.get(this._peerId);
      if (set) {
        set.delete(this);
        if (!set.size) this._swarm.delete(this._peerId);
      }
    }
    setTimeout(() => { if (typeof this.onclose === 'function') this.onclose(); }, 0);
  }
}

// --- RTCPeerConnection-/DataChannel-Attrappe ------------------------------------
const offerPcs = new Map();
const answerPcs = new Map();
let pcSeq = 0;

class FakeDataChannel {
  constructor(label) {
    this.label = label;
    this.readyState = 'connecting';
    this.peer = null;
    this.onopen = null;
    this.onmessage = null;
    this.onclose = null;
    this.onerror = null;
  }
  send(data) {
    if (this.readyState !== 'open') return;
    const target = this.peer;
    setTimeout(() => {
      if (target && target.readyState === 'open' && typeof target.onmessage === 'function') target.onmessage({ data });
    }, 0);
  }
  _open() {
    if (this.readyState === 'open') return;
    this.readyState = 'open';
    setTimeout(() => { if (this.readyState === 'open' && typeof this.onopen === 'function') this.onopen(); }, 0);
  }
  close() {
    if (this.readyState === 'closed') return;
    this.readyState = 'closed';
    const other = this.peer;
    if (other && other.readyState !== 'closed') {
      other.readyState = 'closed';
      setTimeout(() => { if (typeof other.onclose === 'function') other.onclose(); }, 0);
    }
  }
}

class FakeRTCPeerConnection {
  constructor() {
    this.iceGatheringState = 'new';
    this.signalingState = 'stable';
    this.connectionState = 'new';
    this.localDescription = null;
    this.remoteDescription = null;
    this.ondatachannel = null;
    this.onconnectionstatechange = null;
    this._listeners = new Map();
    this._dc = null;
    this._hostDc = null;
  }
  addEventListener(type, fn) {
    let list = this._listeners.get(type);
    if (!list) this._listeners.set(type, list = []);
    list.push(fn);
  }
  removeEventListener(type, fn) {
    const list = this._listeners.get(type);
    if (!list) return;
    const i = list.indexOf(fn);
    if (i >= 0) list.splice(i, 1);
  }
  _iceComplete() {
    this.iceGatheringState = 'complete';
    const list = this._listeners.get('icegatheringstatechange') || [];
    for (const fn of list.slice()) {
      try { fn(); } catch {}
    }
  }
  createDataChannel(label) {
    this._dc = new FakeDataChannel(label);
    return this._dc;
  }
  async createOffer() {
    const id = 'pc' + (++pcSeq);
    this._offerId = id;
    return { type: 'offer', sdp: 'offer:' + id };
  }
  async createAnswer() {
    return { type: 'answer', sdp: 'answer:' + this._offerId };
  }
  async setLocalDescription(desc) {
    this.localDescription = desc;
    this.signalingState = desc.type === 'offer' ? 'have-local-offer' : 'stable';
    if (desc.type === 'offer') offerPcs.set(this._offerId, this);
    else answerPcs.set(this._offerId, this);
    this._iceComplete();
  }
  async setRemoteDescription(desc) {
    if (desc.type === 'offer') {
      const id = String(desc.sdp || '').split(':')[1];
      this._offerId = id;
      this.signalingState = 'have-remote-offer';
      const offerPc = offerPcs.get(id);
      if (!offerPc) throw new Error('unknown offer ' + id);
      this._offerPc = offerPc;
      offerPc._answerPc = this;
      const guestDc = offerPc._dc;
      const hostDc = this._hostDc = new FakeDataChannel('rc');
      if (guestDc) { guestDc.peer = hostDc; hostDc.peer = guestDc; }
      setTimeout(() => { if (typeof this.ondatachannel === 'function') this.ondatachannel({ channel: hostDc }); }, 0);
    } else if (desc.type === 'answer') {
      const id = String(desc.sdp || '').split(':')[1];
      const hostPc = answerPcs.get(id);
      if (!hostPc) throw new Error('unknown answer ' + id);
      this._answerPc = hostPc;
      this.connectionState = hostPc.connectionState = 'connected';
      this.signalingState = 'stable';
      if (this._dc) this._dc._open();
      if (hostPc._hostDc) hostPc._hostDc._open();
      if (typeof this.onconnectionstatechange === 'function') this.onconnectionstatechange();
      if (typeof hostPc.onconnectionstatechange === 'function') hostPc.onconnectionstatechange();
    }
  }
  close() {
    if (this.signalingState === 'closed') return;
    this.signalingState = 'closed';
    this.connectionState = 'closed';
    if (this._dc) this._dc.close();
    if (this._hostDc) this._hostDc.close();
    this._dc = null;
    this._hostDc = null;
  }
}

globalThis.WebSocket = FakeWebSocket;
globalThis.RTCPeerConnection = FakeRTCPeerConnection;

test('MpHost und MpGuest bauen ueber Tracker eine Verbindung auf und tauschen Daten aus', async () => {
  const { MpHost, MpGuest } = await import(transportUrl);
  const host = new MpHost('RC-TEST42');
  let guest = null;
  try {
    let hostOpen = false;
    host.on('open', () => { hostOpen = true; });
    await waitFor(() => hostOpen);

    guest = new MpGuest('RC-TEST42', 'Gast');
    let guestStarted = false;
    guest.on('open', () => {
      if (guestStarted) return;
      guestStarted = true;
      guest.connect();
    });

    let hostConn = null;
    let guestConn = null;
    const hostMsgs = [];
    const guestMsgs = [];
    host.on('connection', conn => {
      hostConn = conn;
      conn.on('open', () => conn.send({ t: 'welcome', id: 'RC-TEST42', name: 'Host' }));
      conn.on('data', d => hostMsgs.push(d));
    });
    guest.on('connection', conn => {
      guestConn = conn;
      conn.on('open', () => {
        conn.send({ t: 'hello', name: 'Gast' });
        conn.send({ t: 'act', a: 'test' });
      });
      conn.on('data', d => guestMsgs.push(d));
    });

    await waitFor(() => hostConn && guestConn && hostConn.open && guestConn.open);
    await waitFor(() => hostMsgs.length >= 2 && guestMsgs.length >= 1);
    assert.equal(hostMsgs[0].t, 'hello');
    assert.equal(hostMsgs[1].a, 'test');
    assert.equal(guestMsgs[0].t, 'welcome');
    assert.equal(guestConn.peer, host._pid);
    assert.equal(hostConn.peer, guest._pid);

    guestConn.send({ t: 'start-req' });
    await waitFor(() => hostMsgs.some(d => d.t === 'start-req'));

    guestConn.close();
    await waitFor(() => !hostConn.open);
  } finally {
    host.destroy();
    if (guest) guest.destroy();
  }
  assert.equal(host.destroyed, true);
  assert.equal(guest.destroyed, true);
});

test('MpTracker verbindet sich nach einem Socket-Verlust automatisch neu', async () => {
  const { MpTracker } = await import(transportUrl);
  let ups = 0;
  let downs = 0;
  const tracker = new MpTracker('wss://tracker.test', 'info-hash', 'peer-id', {
    up: () => { ups++; },
    down: () => { downs++; },
    msg: () => {},
  });
  await waitFor(() => ups >= 1);
  assert.ok(tracker.ws);
  tracker.ws.close();
  await waitFor(() => downs >= 1);
  await waitFor(() => ups >= 2, 3000);
  tracker.close();
  assert.equal(tracker.dead, true);
});
