// WebRTC-Transport: Die Signalisierung laeuft ueber oeffentliche WebTorrent-Tracker
// (WebSocket), die Spieldaten direkt per DataChannel. Zwei unabhaengige Tracker und
// automatische Wiederverbindung halten die Verbindung stabil.
import { EventBus } from '../core/event-bus.js'
import { randomBinaryId, roomInfoHash, encodeMessage, decodeMessage } from './protocol.js'

export const MP_TRACKERS = ['wss://tracker.openwebtorrent.com', 'wss://tracker.novage.com.ua:443/announce']
export const MP_ICE = [{ urls: 'stun:stun.l.google.com:19302' }, { urls: 'stun:stun1.l.google.com:19302' }]
export const MP_OFFERS = 8

export function iceGatheringDone(pc, ms) {
  return new Promise(res => {
    if (pc.iceGatheringState === 'complete' || pc.signalingState === 'closed') { res(); return }
    let done = false
    const fin = () => {
      if (done) return
      done = true
      clearTimeout(t)
      try { pc.removeEventListener('icegatheringstatechange', chk) } catch {}
      res()
    }
    const chk = () => { if (pc.iceGatheringState === 'complete') fin() }
    const t = setTimeout(fin, ms || 1500)
    pc.addEventListener('icegatheringstatechange', chk)
  })
}

// Verbindungsobjekt mit derselben Schnittstelle wie zuvor die PeerJS-DataConnection
// (open, peer, metadata, send, close, on).
export class MpConn extends EventBus {
  constructor(dc, peer, metadata) {
    super()
    this.open = false
    this.peer = peer || ''
    this.metadata = metadata || {}
    this._dc = dc
    this._dead = false
    dc.binaryType = 'arraybuffer'
    dc.onopen = () => {
      if (this._dead) return
      this.open = true
      this.emit('open')
    }
    dc.onmessage = ev => {
      if (this._dead) return
      const d = decodeMessage(ev.data)
      if (d === undefined) return
      this.emit('data', d)
    }
    dc.onclose = () => { this._end() }
    dc.onerror = () => { this.emit('error', { type: 'webrtc' }) }
  }

  send(m) {
    if (!this.open || !this._dc || this._dc.readyState !== 'open') return
    try { this._dc.send(encodeMessage(m)) } catch {}
  }

  close() {
    if (this._dc) {
      try { this._dc.close() } catch {}
    }
    this._end()
  }

  _end() {
    if (this._dead) return
    this._dead = true
    this.open = false
    this.emit('close')
  }
}

// Einzelne WebSocket-Verbindung zu einem WebTorrent-Tracker mit automatischer Wiederverbindung.
export class MpTracker {
  constructor(url, ih, pid, h) {
    this.url = url
    this.ih = ih
    this.pid = pid
    this.h = h
    this.ws = null
    this.open = false
    this.dead = false
    this.retry = 0
    this.timer = 0
    this._connect()
  }

  _connect() {
    if (this.dead) return
    let ws
    try { ws = new WebSocket(this.url) } catch { this._schedule(); return }
    this.ws = ws
    this.open = false
    ws.onopen = () => {
      if (this.dead || this.ws !== ws) { try { ws.close() } catch {}; return }
      this.open = true
      this.retry = 0
      try { this.h.up(this) } catch {}
    }
    ws.onmessage = ev => {
      if (this.dead || this.ws !== ws) return
      const m = decodeMessage(ev.data)
      if (m === undefined) return
      try { this.h.msg(this, m) } catch {}
    }
    ws.onerror = () => {}
    ws.onclose = () => {
      if (this.ws !== ws) return
      this.open = false
      this.ws = null
      if (this.dead) return
      try { this.h.down(this) } catch {}
      this._schedule()
    }
  }

  _schedule() {
    if (this.dead || this.timer) return
    this.timer = setTimeout(() => { this.timer = 0; this._connect() }, Math.min(8000, 800 * Math.pow(2, Math.min(4, this.retry++))))
  }

  reconnect() {
    if (this.dead) return
    if (this.ws && this.ws.readyState <= 1) return
    clearTimeout(this.timer)
    this.timer = 0
    const old = this.ws
    this.ws = null
    if (old) {
      try { old.onopen = null; old.onmessage = null; old.onclose = null; old.close() } catch {}
    }
    this._connect()
  }

  raw(obj) {
    if (!this.ws || !this.open || this.ws.readyState !== 1) return false
    try { this.ws.send(JSON.stringify(obj)); return true } catch { return false }
  }

  announce(extra) {
    const m = Object.assign({ action: 'announce', info_hash: this.ih, peer_id: this.pid, numwant: 0, uploaded: 0, downloaded: 0, left: 1, compact: 1 }, extra || {})
    return this.raw(m)
  }

  close() {
    this.dead = true
    clearTimeout(this.timer)
    this.timer = 0
    this.open = false
    const w = this.ws
    this.ws = null
    if (w) { try { w.onopen = null; w.onmessage = null; w.onclose = null; w.close() } catch {} }
  }
}

// Host: ist im Tracker-Schwarm der Raum-ID angemeldet und beantwortet eingehende WebRTC-Angebote der Gaeste.
export class MpHost extends EventBus {
  constructor(code) {
    super()
    this.id = code
    this.open = false
    this.disconnected = false
    this.destroyed = false
    this._ih = roomInfoHash(code)
    this._pid = randomBinaryId(20)
    this._dead = false
    this._trs = []
    this._pend = new Map()
    this._pcs = []
    for (const url of MP_TRACKERS) {
      this._trs.push(new MpTracker(url, this._ih, this._pid, {
        up: tr => this._trUp(tr),
        down: tr => this._trDown(tr),
        msg: (tr, m) => this._trMsg(tr, m),
      }))
    }
    this._reTimer = setInterval(() => {
      if (this._dead) return
      for (const tr of this._trs) if (tr.open) tr.announce()
    }, 30000)
  }

  _anyOpen() { return this._trs.some(t => t.open) }
  _trUp(tr) { tr.announce() }

  _trDown() {
    if (this._dead || this._anyOpen()) return
    if (this.open || !this.disconnected) {
      this.open = false
      this.disconnected = true
      this.emit('disconnected')
    }
  }

  _trMsg(tr, m) {
    if (this._dead || !m) return
    if (m.offer) { this._onOffer(tr, m); return }
    if (m['failure reason']) return
    if (m.action === 'announce' && !m.answer) {
      if (!this.open) {
        this.open = true
        this.disconnected = false
        this.emit('open', this.id)
      }
    }
  }

  _dropPend(guest, rec) {
    if (!rec) return
    rec.dead = true
    if (this._pend.get(guest) === rec) this._pend.delete(guest)
    const i = this._pcs.indexOf(rec)
    if (i >= 0) this._pcs.splice(i, 1)
    try { rec.pc.close() } catch {}
  }

  _onOffer(tr, m) {
    if (this._dead) return
    const guest = m.peer_id, oid = m.offer_id, off = m.offer
    const sdp = off && typeof off.sdp === 'string' ? off.sdp : ''
    if (!guest || !oid || !sdp) return
    const now = Date.now()
    const old = this._pend.get(guest)
    if (old && !old.dead && now - old.ts < 6000) return
    if (old) this._dropPend(guest, old)
    let pc
    try { pc = new RTCPeerConnection({ iceServers: MP_ICE }) } catch { return }
    const rec = { pc, ts: now, dead: false, conn: null }
    this._pend.set(guest, rec)
    this._pcs.push(rec)
    pc.onconnectionstatechange = () => {
      if (pc.connectionState === 'failed' || pc.connectionState === 'closed') {
        rec.dead = true
        if (this._pend.get(guest) === rec) this._pend.delete(guest)
        const i = this._pcs.indexOf(rec)
        if (i >= 0 && pc.connectionState === 'closed') this._pcs.splice(i, 1)
      }
    }
    pc.ondatachannel = ev => {
      if (this._dead || rec.dead) return
      const conn = new MpConn(ev.channel, guest, { name: 'Spieler' })
      rec.conn = conn
      conn.on('open', () => { if (this._pend.get(guest) === rec) this._pend.delete(guest) })
      conn.on('close', () => {
        if (this._pend.get(guest) === rec) {
          rec.dead = true
          this._pend.delete(guest)
          try { pc.close() } catch {}
        }
      })
      this.emit('connection', conn)
    }
    ;(async () => {
      try {
        await pc.setRemoteDescription({ type: 'offer', sdp })
        const ans = await pc.createAnswer()
        await pc.setLocalDescription(ans)
        await iceGatheringDone(pc, 1500)
        if (this._dead || rec.dead || pc.signalingState === 'closed' || !pc.localDescription || pc.localDescription.type !== 'answer') return
        const sent = tr.raw({ action: 'announce', info_hash: this._ih, peer_id: this._pid, to_peer_id: guest, answer: { type: 'answer', sdp: pc.localDescription.sdp }, offer_id: oid })
        if (!sent) this._dropPend(guest, rec)
      } catch {
        this._dropPend(guest, rec)
      }
    })()
  }

  reconnect() {
    if (this._dead) return
    for (const tr of this._trs) if (!tr.open) tr.reconnect()
  }

  destroy() {
    if (this.destroyed) return
    this.destroyed = true
    this._dead = true
    this.open = false
    clearInterval(this._reTimer)
    this._reTimer = 0
    for (const tr of this._trs) tr.close()
    this._trs = []
    for (const rec of this._pcs) { try { rec.pc.close() } catch {} }
    this._pcs = []
    this._pend.clear()
    this.clear()
  }
}

// Gast: sucht den Host im Tracker-Schwarm der Raum-ID und verbindet sich per WebRTC-DataChannel.
export class MpGuest extends EventBus {
  constructor(code, name) {
    super()
    this.id = ''
    this.open = false
    this.disconnected = false
    this.destroyed = false
    this._ih = roomInfoHash(code)
    this._pid = randomBinaryId(20)
    this._name = name || 'Spieler'
    this._dead = false
    this._att = null
    this._trs = []
    for (const url of MP_TRACKERS) {
      this._trs.push(new MpTracker(url, this._ih, this._pid, {
        up: tr => this._trUp(tr),
        down: tr => this._trDown(tr),
        msg: (tr, m) => this._trMsg(tr, m),
      }))
    }
  }

  _trUp(tr) { tr.announce() }

  _trDown() {
    if (this._dead) return
    if (this._trs.some(t => t.open)) return
    if (this.open) {
      this.open = false
      this.disconnected = true
      this.emit('disconnected')
    }
  }

  _trMsg(tr, m) {
    if (this._dead || !m) return
    if (m.answer && m.answer.type === 'answer' && typeof m.answer.sdp === 'string') {
      const att = this._att
      if (!att || !att.ids.has(m.offer_id) || att.applied || att.dead) return
      att.applied = true
      if (m.peer_id && att.conn) att.conn.peer = m.peer_id
      try {
        att.pc.setRemoteDescription({ type: 'answer', sdp: m.answer.sdp }).catch(() => { if (this._att === att) att.applied = false })
      } catch { att.applied = false }
      return
    }
    if (m['failure reason'] || m.offer) return
    if (m.action === 'announce') {
      if (!this.open) {
        this.open = true
        this.disconnected = false
        this.emit('open', this._pid)
      }
    }
  }

  connect() {
    if (this._dead) return
    const now = Date.now()
    let att = this._att
    if (att && (att.dead || att.closed || now - att.t0 > 10000)) {
      this._closeAtt(att)
      att = this._att = null
    }
    if (!att) {
      att = { pc: null, dc: null, conn: null, sdp: '', ready: false, applied: false, connected: false, t0: now, ids: new Set(), closed: false, dead: false }
      this._att = att
      this._buildAtt(att)
    }
    if (att.ready && !att.applied && !att.connected) this._offers(att)
  }

  _closeAtt(att) {
    if (!att || att.closed) return
    att.closed = true
    if (att.conn) { try { att.conn.close() } catch {} }
    try { att.pc && att.pc.close() } catch {}
  }

  async _buildAtt(att) {
    let pc
    try {
      pc = att.pc = new RTCPeerConnection({ iceServers: MP_ICE })
      pc.onconnectionstatechange = () => {
        if (pc.connectionState === 'failed' || pc.connectionState === 'closed') att.dead = true
      }
      const dc = att.dc = pc.createDataChannel('rc', { ordered: true })
      const conn = att.conn = new MpConn(dc, '', { name: 'Host' })
      conn.on('open', () => { if (this._dead || att.closed) return; att.connected = true })
      this.emit('connection', conn)
      const offer = await pc.createOffer()
      await pc.setLocalDescription(offer)
      await iceGatheringDone(pc, 2000)
      if (this._dead || att.closed || att.dead || pc.signalingState === 'closed') return
      att.sdp = (pc.localDescription && pc.localDescription.sdp) || ''
      if (!att.sdp) { att.dead = true; return }
      att.ready = true
      if (this._att === att && this.open && !att.applied && !att.connected) this._offers(att)
    } catch {
      att.dead = true
      try { pc && pc.close() } catch {}
    }
  }

  _offers(att) {
    if (this._dead || att.closed || att.dead || !att.ready || att.applied) return
    const offers = []
    for (let i = 0; i < MP_OFFERS; i++) {
      const oid = randomBinaryId(20)
      att.ids.add(oid)
      offers.push({ offer_id: oid, offer: { type: 'offer', sdp: att.sdp } })
    }
    for (const tr of this._trs) if (tr.open) tr.announce({ numwant: MP_OFFERS, offers })
  }

  destroy() {
    if (this.destroyed) return
    this.destroyed = true
    this._dead = true
    this.open = false
    for (const tr of this._trs) tr.close()
    this._trs = []
    this._closeAtt(this._att)
    this._att = null
    this.clear()
  }
}
