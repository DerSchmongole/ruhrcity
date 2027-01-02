// Rauchtest fuer den kompletten P2P-Lobby-/Sync-Weg im Browser mit lokaler
// WebSocket-/WebRTC-Attrappe (kein externer Tracker noetig): Host erstellt Raum,
// Gast tritt bei, Host startet, Zustand wird synchronisiert, Gast verlaesst den Raum.
// Aufruf: node tests/ruhrcity-p2p-smoke.mjs [Pfad/zur/RuhrCity.html]
// Chrome-Pfad ueber CHROME setzen (wie bei den anderen Smoke-Tests).
import http from 'node:http'
import fs from 'node:fs'
import path from 'node:path'
import { spawn } from 'node:child_process'
import { fileURLToPath } from 'node:url'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const target = process.argv[2] ? path.resolve(process.argv[2]) : path.join(root, 'RuhrCity', 'RuhrCity.html')
const dir = path.dirname(target), file = path.basename(target)
const gameUrl = file === 'RuhrCity.html' && dir === path.join(root, 'RuhrCity') ? '/RuhrCity/RuhrCity.html' : '/' + file
const serveRoot = file === 'RuhrCity.html' && dir === path.join(root, 'RuhrCity') ? root : dir
const port = 8774, cdpPort = 9354
const chrome = process.env.CHROME || 'C:/Program Files/Google/Chrome/Application/chrome.exe'
const prof = path.join(process.env.TEMP || '/tmp', 'ruhr-p2p-smoke-profile')
fs.rmSync(prof, { recursive: true, force: true })
const types = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.png': 'image/png', '.jpg': 'image/jpeg', '.webp': 'image/webp' }

const srv = http.createServer((req, res) => {
  let u = decodeURIComponent((req.url || '/').split('?')[0])
  if (u === '/__p2p.html') { res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' }); res.end(harnessHtml()); return }
  const f = path.join(serveRoot, u)
  if (!f.startsWith(serveRoot)) { res.writeHead(403); res.end(); return }
  fs.readFile(f, (e, d) => {
    if (e) { res.writeHead(404); res.end('nf'); return }
    res.writeHead(200, { 'Content-Type': types[path.extname(f)] || 'application/octet-stream', 'Cache-Control': 'no-store' }); res.end(d)
  })
}).listen(port, '127.0.0.1')

const sleep = ms => new Promise(r => setTimeout(r, ms))
const ps = spawn(chrome, [
  '--headless=new', '--remote-debugging-port=' + cdpPort, '--user-data-dir=' + prof,
  '--no-sandbox', '--disable-dev-shm-usage', '--enable-unsafe-swiftshader', '--use-gl=angle', '--use-angle=swiftshader',
  '--no-first-run', '--no-default-browser-check', '--autoplay-policy=no-user-gesture-required', '--window-size=1280,720',
  'about:blank',
], { stdio: 'ignore' })

let code = 1
try {
  let wsUrl = null
  for (let i = 0; i < 60 && !wsUrl; i++) {
    try {
      const l = await (await fetch('http://127.0.0.1:' + cdpPort + '/json/list')).json()
      const t = l.find(x => x.type === 'page')
      if (t) wsUrl = t.webSocketDebuggerUrl
    } catch {}
    if (!wsUrl) await sleep(250)
  }
  if (!wsUrl) throw Error('Chrome-CDP nicht erreichbar')
  const ws = new WebSocket(wsUrl)
  await new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej })
  let id = 0
  const pend = new Map()
  ws.onmessage = ev => { const m = JSON.parse(ev.data); if (m.id && pend.has(m.id)) { pend.get(m.id)(m); pend.delete(m.id) } }
  const send = (method, params = {}) => new Promise(res => { const i = ++id; pend.set(i, res); ws.send(JSON.stringify({ id: i, method, params })) })
  await send('Page.enable')
  await send('Runtime.enable')
  await send('Page.addScriptToEvaluateOnNewDocument', { source: `if(window!==window.top&&window.top.FakeWebSocket){window.WebSocket=window.top.FakeWebSocket;window.RTCPeerConnection=window.top.FakeRTCPeerConnection;}` })
  await send('Page.navigate', { url: 'http://127.0.0.1:' + port + '/__p2p.html' })
  await sleep(800)
  const r = await send('Runtime.evaluate', { expression: 'runTest()', awaitPromise: true, returnByValue: true, timeout: 90000 })
  if (r.result && r.result.exceptionDetails) throw Error('Seitenfehler: ' + JSON.stringify(r.result.exceptionDetails).slice(0, 800))
  const out = r.result && r.result.result ? r.result.result.value : null
  console.log(JSON.stringify(out, null, 1))
  code = out && out.ok === true ? 0 : 1
  try { ws.close() } catch {}
} catch (e) { console.log('SMOKE FEHLER: ' + e.message) }
try { ps.kill() } catch {}
try { srv.close() } catch {}
await sleep(400)
try { fs.rmSync(prof, { recursive: true, force: true }) } catch {}
process.exit(code)

function harnessHtml() {
  return `<!doctype html><html><body>
<iframe name="host" style="width:640px;height:360px"></iframe>
<iframe name="guest" style="width:640px;height:360px"></iframe>
<script>
const GAME_URL=${JSON.stringify(gameUrl)};
const swarms=new Map(), pcs=new Map(), answers=new Map(); let pcSeq=0;
const deliver=(ws,msg)=>{ if(!ws||ws.readyState!==1)return; setTimeout(()=>{ if(ws.readyState===1&&typeof ws.onmessage==='function') ws.onmessage({data:JSON.stringify(msg)}); },0); };
const swarmFor=(ws,hash)=>{ const key=ws.url+'|'+hash; let sw=swarms.get(key); if(!sw) swarms.set(key,sw=new Map()); return sw; };
class FakeWebSocket {
  constructor(url){ this.url=url; this.readyState=0; this.onopen=null; this.onmessage=null; this.onclose=null; this.onerror=null; setTimeout(()=>{ if(this.readyState!==0)return; this.readyState=1; if(typeof this.onopen==='function') this.onopen(); },0); }
  send(raw){ if(this.readyState!==1) throw new Error('socket not open'); const m=JSON.parse(raw); const sw=swarmFor(this,m.info_hash);
    if(m.peer_id){ this._peerId=m.peer_id; this._swarm=sw; let set=sw.get(m.peer_id); if(!set) sw.set(m.peer_id,set=new Set()); set.add(this); }
    if(m.answer&&m.to_peer_id){ const t=sw.get(m.to_peer_id); if(t) for(const s of t) deliver(s,{action:'announce',info_hash:m.info_hash,peer_id:m.peer_id,answer:m.answer,offer_id:m.offer_id}); return; }
    if(Array.isArray(m.offers)){ for(const [pid,set] of sw){ if(pid===m.peer_id)continue; for(const s of set) for(const off of m.offers) deliver(s,{action:'announce',info_hash:m.info_hash,peer_id:m.peer_id,offer_id:off.offer_id,offer:off.offer}); } deliver(this,{action:'announce',info_hash:m.info_hash,peer_id:m.peer_id,interval:0}); return; }
    deliver(this,{action:'announce',info_hash:m.info_hash,peer_id:m.peer_id,interval:0});
  }
  close(){ if(this.readyState===3)return; this.readyState=3; if(this._swarm&&this._peerId){ const set=this._swarm.get(this._peerId); if(set){ set.delete(this); if(!set.size) this._swarm.delete(this._peerId); } } setTimeout(()=>{ if(typeof this.onclose==='function') this.onclose(); },0); }
}
class FakeDC {
  constructor(label){ this.label=label; this.readyState='connecting'; this.peer=null; this.onopen=null; this.onmessage=null; this.onclose=null; this.onerror=null; }
  send(data){ if(this.readyState!=='open')return; const t=this.peer; setTimeout(()=>{ if(t&&t.readyState==='open'&&typeof t.onmessage==='function') t.onmessage({data}); },0); }
  _open(){ if(this.readyState==='open')return; this.readyState='open'; setTimeout(()=>{ if(this.readyState==='open'&&typeof this.onopen==='function') this.onopen(); },0); }
  close(){ if(this.readyState==='closed')return; this.readyState='closed'; const o=this.peer; if(o&&o.readyState!=='closed'){ o.readyState='closed'; setTimeout(()=>{ if(typeof o.onclose==='function') o.onclose(); },0); } }
}
class FakeRTCPeerConnection {
  constructor(){ this.iceGatheringState='new'; this.signalingState='stable'; this.connectionState='new'; this.localDescription=null; this.remoteDescription=null; this.ondatachannel=null; this.onconnectionstatechange=null; this._listeners=new Map(); this._dc=null; this._hostDc=null; }
  addEventListener(t,fn){ let l=this._listeners.get(t); if(!l) this._listeners.set(t,l=[]); l.push(fn); }
  removeEventListener(t,fn){ const l=this._listeners.get(t); if(!l)return; const i=l.indexOf(fn); if(i>=0)l.splice(i,1); }
  _iceComplete(){ this.iceGatheringState='complete'; for(const fn of (this._listeners.get('icegatheringstatechange')||[]).slice()){ try{fn()}catch{} } }
  createDataChannel(label){ this._dc=new FakeDC(label); return this._dc; }
  async createOffer(){ const id='pc'+(++pcSeq); this._offerId=id; return {type:'offer',sdp:'offer:'+id}; }
  async createAnswer(){ return {type:'answer',sdp:'answer:'+this._offerId}; }
  async setLocalDescription(desc){ this.localDescription=desc; this.signalingState=desc.type==='offer'?'have-local-offer':'stable'; if(desc.type==='offer') pcs.set(this._offerId,this); else answers.set(this._offerId,this); this._iceComplete(); }
  async setRemoteDescription(desc){
    if(desc.type==='offer'){ const id=String(desc.sdp||'').split(':')[1]; this._offerId=id; this.signalingState='have-remote-offer'; const offerPc=pcs.get(id); if(!offerPc) throw new Error('unknown offer '+id); if(offerPc._answerPc&&offerPc._answerPc!==this){ try{offerPc._answerPc.close()}catch{} } offerPc._answerPc=this; const guestDc=offerPc._dc, hostDc=this._hostDc=new FakeDC('rc'); if(guestDc){ guestDc.peer=hostDc; hostDc.peer=guestDc; } setTimeout(()=>{ if(typeof this.ondatachannel==='function') this.ondatachannel({channel:hostDc}); },0); }
    else if(desc.type==='answer'){ const id=String(desc.sdp||'').split(':')[1]; const hostPc=answers.get(id); if(!hostPc) throw new Error('unknown answer '+id); this._answerPc=hostPc; this.connectionState=hostPc.connectionState='connected'; this.signalingState='stable'; if(this._dc) this._dc._open(); if(hostPc._hostDc) hostPc._hostDc._open(); if(typeof this.onconnectionstatechange==='function') this.onconnectionstatechange(); if(typeof hostPc.onconnectionstatechange==='function') hostPc.onconnectionstatechange(); }
  }
  close(){ if(this.signalingState==='closed')return; this.signalingState='closed'; this.connectionState='closed'; if(this._dc) this._dc.close(); if(this._hostDc) this._hostDc.close(); this._dc=null; this._hostDc=null; }
}
window.FakeWebSocket=FakeWebSocket; window.FakeRTCPeerConnection=FakeRTCPeerConnection;
window.__p2pErrs=[];
window.runTest=async()=>{
  const sleep=ms=>new Promise(r=>setTimeout(r,ms));
  const wait=async(fn,ms=8000,label='Bedingung')=>{ const end=performance.now()+ms; while(performance.now()<end){ try{ if(fn()) return true; }catch{} await sleep(30); } throw new Error('Timeout: '+label); };
  const out={ok:false, errs:window.__p2pErrs};
  try{
    const host=document.querySelector('iframe[name=host]'), guest=document.querySelector('iframe[name=guest]');
    host.src=GAME_URL; guest.src=GAME_URL;
    const hw=()=>host.contentWindow, gw=()=>guest.contentWindow;
    const hookErrs=w=>{ w.addEventListener('error',e=>window.__p2pErrs.push(String(e.message)+' @'+(e.filename||'').split('/').pop()+':'+e.lineno)); w.addEventListener('unhandledrejection',e=>window.__p2pErrs.push('unhandled: '+e.reason)); };
    await wait(()=>hw().__ruhrDebug && hw().document.getElementById('start').textContent.includes('STARTEN'),60000,'Host geladen');
    await wait(()=>gw().__ruhrDebug && gw().document.getElementById('start').textContent.includes('STARTEN'),60000,'Gast geladen');
    hookErrs(hw()); hookErrs(gw());
    hw().renderer.render=()=>{}; gw().renderer.render=()=>{};
    hw().setNetMode(true); hw().document.getElementById('mpName').value='Host'; hw().mpCreateRoom(false);
    await wait(()=>hw().mpHostReady && hw().document.getElementById('mpRoomId').value.startsWith('RC-'),8000,'Raumerstellung');
    const code=hw().document.getElementById('mpRoomId').value; out.room=code;
    gw().setNetMode(true); gw().document.getElementById('mpName').value='Gast'; gw().document.getElementById('mpJoinId').value=code; gw().mpJoinRoom();
    await wait(()=>gw().mpConnected && gw().mpHostConn && gw().mpHostConn.open,8000,'Gast verbunden');
    await wait(()=>hw().mpConnected && hw().mpHostGuests().length===1,8000,'Host verbunden');
    out.lobby={hostStatus:hw().document.getElementById('mpHostWait').textContent,guestInfo:gw().document.getElementById('mpJoinInfo').textContent};
    out.lobbyOk=out.lobby.hostStatus.includes('Verbunden mit Gast') && out.lobby.guestInfo.includes('Klicke auf Start');
    hw().document.getElementById('mpStartGame').click();
    await wait(()=>hw().mpMode===true && hw().running===true,9000,'Host gestartet');
    await wait(()=>gw().mpMode===true && gw().running===true,9000,'Gast gestartet');
    await wait(()=>hw().mpRemotes.size===1 && gw().mpRemotes.size===1,6000,'Remote-Spieler');
    const remote=(w)=>[...w.mpRemotes.values()].map(r=>({name:r.name,tx:+r.tx.toFixed(2),tz:+r.tz.toFixed(2)}));
    gw().p.x=5.25; gw().p.z=10.5; hw().p.x=-3.5; hw().p.z=8.25;
    await wait(()=>{ const h=remote(hw())[0], g=remote(gw())[0]; return !!h&&!!g&&Math.abs(h.tx-5.25)<.05&&Math.abs(h.tz-10.5)<.05&&Math.abs(g.tx+3.5)<.05&&Math.abs(g.tz-8.25)<.05; },6000,'Zustandssync');
    out.sync={host:remote(hw()),guest:remote(gw())};
    const hr=out.sync.host[0], gr=out.sync.guest[0];
    out.syncOk=!!hr&&!!gr&&hr.name==='Gast'&&gr.name==='Host'&&Math.abs(hr.tx-5.25)<.05&&Math.abs(hr.tz-10.5)<.05&&Math.abs(gr.tx+3.5)<.05&&Math.abs(gr.tz-8.25)<.05;
    gw().mpLeaveRoom();
    await wait(()=>hw().mpConnected===false,6000,'Host bemerkt Verlassen');
    await wait(()=>gw().mpRole===null && !gw().mpPeer,6000,'Gast hat Raum verlassen');
    out.leave={hostConnected:hw().mpConnected,hostStatus:hw().document.getElementById('mpStatus').textContent,guestConnected:gw().mpConnected,guestStatus:gw().document.getElementById('mpStatus').textContent,guestRole:gw().mpRole};
    out.leaveOk=out.leave.hostConnected===false && out.leave.guestRole===null;
    out.errors=[...window.__p2pErrs];
    out.ok=out.lobbyOk&&out.syncOk&&out.leaveOk&&out.errors.length===0;
  }catch(e){ out.fail=e.message; out.errors=[...window.__p2pErrs]; }
  return out;
};
</script></body></html>`;
}
