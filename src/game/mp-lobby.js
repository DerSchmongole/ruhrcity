// mp-lobby: aus dem frueheren Monolith extrahiert. Spielzustand kommt ueber ctx.
import { newRoomId as mpNewRoomId, normalizeRoomId as mpNormId, MSG } from '../net/protocol.js'
import { MpHost, MpGuest } from '../net/transport.js'
import { markActive, $ } from '../ui/dom.js'
import { writeStore } from '../core/storage.js'
import { rnd } from '../core/rng.js'

export function install(ctx) {

// --- Multiplayer: Peer-to-Peer über WebRTC (Raum erstellen oder mit Raum-ID beitreten) ---
let mpSelected=false,mpMode=false,mpId=null,mpName='',mpConnected=false,mpLastSent=-1,mpOutbox=[]
let mpPeer=null,mpRole=null,mpRoomCode='',mpGuestConns=[],mpHostConn=null,mpPeerName='',mpStarting=false,mpStartTimer=0,mpStartInterval=0,mpConnTimer=0,mpCreateTries=0,mpHostReady=false,mpReconnectTimer=0,mpReconnectTries=0,mpJoinRetryTimer=0,mpJoinTries=0,mpJoinConns=[]
const MP_MAX_PLAYERS=8
const mpRemotes=new Map()
function mpHostGuests(){return mpGuestConns.filter(g=>g.conn&&g.conn.open)}
function mpGuestNames(){return mpGuestConns.map(g=>g.name).filter(Boolean)}
function mpBroadcastGuest(msg,except){for(const g of mpGuestConns)if(g.conn&&g.conn.open&&g.conn!==except){try{g.conn.send(msg)}catch{}}}
function mpSetStatus(t,err){const s=$('mpStatus');if(!s)return;s.textContent=t;s.classList.toggle('err',!!err)}
function mpReadName(){
 const el=$('mpName');mpName=((el&&el.value)||'Spieler').trim().slice(0,16)||'Spieler'
 writeStore('ruhrcity-name',mpName)
 return mpName
}
function mpUi(){
 const inRoom=!!mpRole,showStart=mpConnected&&!mpMode&&!mpStarting
 $('mpChooseBox').hidden=inRoom
 $('mpHostBox').hidden=mpRole!=='host'
 $('mpJoinedBox').hidden=mpRole!=='guest'
 $('mpLeaveRow').hidden=!inRoom
 $('mpStartGame').hidden=!showStart;$('mpStartGame').disabled=!showStart
 $('mpStartGame').textContent=mpStarting?'Startet …':'Start'
 for(const id of ['mpCreateBtn','mpJoinBtn','mpJoinId','mpName']){const el=$(id);if(el)el.disabled=inRoom}
 $('mpLeaveBtn').disabled=false
 const names=mpGuestNames(),total=1+names.length
 const connInfo=mpConnected?(mpMode?('Pausiert · '+total+' Spieler verbunden. Klicke auf WEITERSPIELEN.'):mpStarting?'Startet …':(names.length?'Verbunden mit '+names.join(', ')+'. Klicke auf Start.':'Klicke auf Start.')):null
 if(mpRole==='host'){$('mpRoomId').value=mpHostReady?mpRoomCode:'';$('mpCopyId').disabled=!mpHostReady;$('mpHostWait').textContent=!mpHostReady?'Raum wird erstellt …':(connInfo||(mpStarting?'Startet …':'Warte auf Spieler … (bis zu '+(MP_MAX_PLAYERS-1)+' Mitspieler)'))}
 if(mpRole==='guest')$('mpJoinInfo').textContent=connInfo||(mpStarting?'Startet …':('Verbinde mit Raum '+mpRoomCode+' …'))
}

function mpCleanupPeer(){
 clearTimeout(mpConnTimer);clearTimeout(mpStartTimer);clearInterval(mpStartInterval);clearTimeout(mpReconnectTimer);clearTimeout(mpJoinRetryTimer);clearInterval(mpJoinRetryTimer);mpConnTimer=0;mpStartTimer=0;mpStartInterval=0;mpReconnectTimer=0;mpJoinRetryTimer=0;mpHostReady=false;mpReconnectTries=0;mpJoinTries=0
 for(const g of mpGuestConns){try{g.conn.close()}catch{}}
 mpGuestConns=[]
 for(const c of mpJoinConns){try{c.close()}catch{}}
 mpJoinConns=[]
 if(mpHostConn){const c=mpHostConn;mpHostConn=null;try{c.close()}catch{}}
 if(mpPeer){const p=mpPeer;mpPeer=null;try{p.destroy()}catch{}}
 mpConnected=false;mpStarting=false;mpPeerName='';mpRoomCode='';mpRole=null;mpId=null;mpLastSent=-1;mpOutbox=[]
 for(const r of mpRemotes.values())ctx.mpRemoveRemote(r)
 mpRemotes.clear()
 ctx.mpResetWorldSync()
 for(let i=ctx.policeExtraCases.length-1;i>=0;i--)ctx.policeDropCase(ctx.policeExtraCases[i])
}

function mpPeerErr(err){
 const ty=err&&err.type
 let t='Verbindung fehlgeschlagen.'
 if(ty==='peer-unavailable')t='Raum nicht gefunden. ID prüfen.'
 else if(ty==='unavailable-id')t='Raum-ID ist bereits vergeben.'
 else if(ty==='browser-incompatible')t='Dieser Browser unterstützt kein Peer-to-Peer (WebRTC).'
 else if(ty==='network'||ty==='server-error'||ty==='socket-error'||ty==='socket-closed')t='Verbindungsserver nicht erreichbar. Internetverbindung prüfen.'
 else if(err&&err.message)t+=' '+err.message
 if(mpConnected||mpMode){mpSetStatus(t,true);return}
 clearTimeout(mpConnTimer);mpCleanupPeer();mpSetStatus(t,true);mpUi()
}
function mpHostGuestLeft(conn){
 if(mpRole!=='host')return
 const idx=mpGuestConns.findIndex(g=>g.conn===conn)
 let leftName=''
 if(idx>=0){leftName=mpGuestConns[idx].name;mpGuestConns.splice(idx,1)}
 const rid=conn&&conn.peer
 if(rid){const r=mpRemotes.get(rid);if(r){ctx.mpRemoveRemote(r);mpRemotes.delete(rid)};if(mpRole==='host')mpBroadcastGuest({t:MSG.GONE,id:rid});for(const [id,c] of [...ctx.mpTakenCars])if(c.mpOwner===rid){ctx.mpHostCarExit({id,ang:c.angle})}}
 const any=mpGuestConns.some(g=>g.conn&&g.conn.open)
 mpPeerName=mpGuestNames().join(', ')
 if(!any){
  mpConnected=false;mpPeerName=''
  if(mpStarting){clearTimeout(mpStartTimer);clearInterval(mpStartInterval);mpStartTimer=0;mpStartInterval=0;mpStarting=false}
  if(mpMode){mpMode=false;mpSetStatus('Verbindung zu allen Spielern verloren.',true);if(typeof ctx.msg==='function')ctx.msg('Multiplayer-Verbindung verloren.');mpUi();return}
  mpSetStatus('Alle Spieler haben den Raum verlassen. Warte auf Beitritt …')
  mpUi();return
 }
 mpConnected=true
 if(mpMode&&typeof ctx.msg==='function'&&leftName)ctx.msg(leftName+' hat den Raum verlassen.')
 mpUi()
}

function mpHostGone(){
 if(mpStarting){clearTimeout(mpStartTimer);clearInterval(mpStartInterval);mpStartTimer=0;mpStartInterval=0;mpStarting=false}
 const wasMode=mpMode;mpMode=false
 if(mpRole!=='guest'&&!wasMode)return
 mpCleanupPeer()
 if(wasMode){mpSetStatus('Verbindung zum Host verloren.',true);if(typeof ctx.msg==='function')ctx.msg('Multiplayer-Verbindung verloren.')}
 else mpSetStatus('Verbindung getrennt. Raum-ID prüfen oder erneut beitreten.',true)
 mpUi()
}

function mpCreateRoom(retry){
 if(!window.RTCPeerConnection||!window.WebSocket){mpSetStatus('Dieser Browser unterstützt kein Peer-to-Peer (WebRTC).',true);return}
 mpSelected=true;mpName=mpReadName();mpCleanupPeer();mpRole='host';mpRoomCode=mpNewRoomId();mpUi();mpSetStatus('Raum wird erstellt …')
 let peer
 try{peer=new MpHost(mpRoomCode)}catch(e){mpCleanupPeer();mpSetStatus('Verbindung konnte nicht gestartet werden.',true);mpUi();return}
 mpPeer=peer;mpId=mpRoomCode
 clearTimeout(mpConnTimer)
 mpConnTimer=setTimeout(()=>{
  if(mpPeer!==peer||mpHostReady)return
  mpCleanupPeer();mpSetStatus('Verbindungsserver nicht erreichbar. Internetverbindung prüfen und erneut versuchen.',true);mpUi()
 },15000)
 peer.on('open',pid=>{
  if(mpPeer!==peer)return
  clearTimeout(mpConnTimer);mpConnTimer=0;clearTimeout(mpReconnectTimer);mpReconnectTimer=0
  const again=mpHostReady
  mpId=mpRoomCode;mpHostReady=true;mpReconnectTries=0
  mpSetStatus(again?'Verbindung wiederhergestellt. Raum-ID gilt weiter.':'Raum erstellt. Gib die ID an deine Mitspieler weiter (bis zu 7).')
  mpUi();if(!again)ctx.beep(720,.08)
 })
 peer.on('connection',conn=>{if(mpPeer===peer)mpHostAccept(conn)})
 peer.on('error',err=>{if(mpPeer!==peer)return;mpPeerErr(err)})
 peer.on('disconnected',()=>{if(mpPeer===peer&&!peer.destroyed&&mpHostReady)mpHostReconnect(peer)})
}
function mpHostReconnect(peer){
 if(mpPeer!==peer||mpRole!=='host'||mpReconnectTimer)return
 mpSetStatus('Verbindung wird wiederhergestellt …',true)
 const step=()=>{
  mpReconnectTimer=0
  if(mpPeer!==peer||mpRole!=='host'||peer.open)return
  if(peer.destroyed){mpCleanupPeer();mpSetStatus('Verbindung zum Server verloren. Bitte Raum neu erstellen.',true);mpUi();return}
  mpReconnectTries++
  try{if(peer.disconnected)peer.reconnect()}catch{}
  if(mpReconnectTries<25)mpReconnectTimer=setTimeout(step,2000)
  else{mpCleanupPeer();mpSetStatus('Verbindung zum Server verloren. Bitte Raum neu erstellen.',true);mpUi()}
 }
 mpReconnectTimer=setTimeout(step,250)
}
document.addEventListener('visibilitychange',()=>{if(!document.hidden&&mpRole==='host'&&mpHostReady&&mpPeer&&!mpPeer.open&&!mpPeer.destroyed)mpHostReconnect(mpPeer)})
function mpHostAccept(conn){
 conn.on('open',()=>{
  if(mpPeer===null||mpRole!=='host'){try{conn.close()}catch{};return}
  if(mpGuestConns.some(g=>g.conn.peer===conn.peer&&g.conn!==conn)){try{conn.close()}catch{};return}
  if(mpGuestConns.length>=MP_MAX_PLAYERS-1){try{conn.close()}catch{};mpSetStatus('Raum ist voll ('+MP_MAX_PLAYERS+' Spieler).',true);return}
  const nm=String((conn.metadata&&conn.metadata.name)||'Spieler').slice(0,16)||'Spieler'
  const entry={conn,name:nm,id:conn.peer||('g'+Math.floor(rnd()*1e9))}
  mpGuestConns.push(entry)
  mpPeerName=mpGuestNames().join(', ')
  mpConnected=true
  try{conn.send({t:MSG.WELCOME,id:mpId,name:mpName,players:1+mpGuestConns.length,max:MP_MAX_PLAYERS})}catch{}
  if(mpMode){try{conn.send({t:MSG.START,delay:1200})}catch{}}
  mpSetStatus((mpMode?'Spieler beigetreten: ':'Verbunden mit ')+nm+(mpMode?'':' · '+mpGuestConns.length+'/'+(MP_MAX_PLAYERS-1)+' Plätze belegt')+'.')
  ctx.beep(660,.08);ctx.beep(880,.12,.06)
  mpUi()
 })
 conn.on('data',d=>{if(mpGuestConns.some(g=>g.conn===conn))mpHostData(conn,d)})
 conn.on('close',()=>{if(!mpGuestConns.some(g=>g.conn===conn))return;mpHostGuestLeft(conn)})
 conn.on('error',()=>{})
}

function mpHostData(conn,d){
 if(!d||typeof d!=='object')return
 const g=mpGuestConns.find(x=>x.conn===conn);if(!g)return
 if(d.t===MSG.HELLO){
  const nm=String(d.name||'').slice(0,16)||'Spieler'
  if(nm!==g.name){
   g.name=nm;mpPeerName=mpGuestNames().join(', ');const r=mpRemotes.get(conn.peer);if(r)r.name=nm
   if(mpMode||mpStarting)mpSetStatus('Spieler beigetreten: '+mpGuestNames().join(', ')+'.')
   else mpSetStatus('Verbunden mit '+mpGuestNames().join(', ')+' · '+mpGuestConns.length+'/'+(MP_MAX_PLAYERS-1)+' Plätze belegt.')
   mpUi()
  }
 }else if(d.t===MSG.STATE){
  const rid=conn.peer||d.id
  if(rid&&rid!==mpId){
   const msg={t:MSG.STATE,id:rid,name:d.name||g.name,me:d.me,ev:d.ev}
   ctx.mpApplyRemote(rid,msg)
   mpBroadcastGuest(msg,conn)
  }
 }else if(d.t===MSG.ACT){ctx.mpHostApplyAct(g,d)}
 else if(d.t===MSG.START_REQ)mpHostStart()
 else if(d.t===MSG.LEAVE){try{conn.close()}catch{};if(mpGuestConns.some(g=>g.conn===conn))mpHostGuestLeft(conn)}
}

function mpJoinTimeout(peer,ms){
 clearTimeout(mpConnTimer)
 mpConnTimer=setTimeout(()=>{if(mpPeer===peer&&!mpConnected){const t=peer&&peer.open?'Raum nicht gefunden. ID prüfen.':'Verbindungsserver nicht erreichbar. Internetverbindung prüfen.';mpCleanupPeer();mpSetStatus(t,true);mpUi()}},ms)
}
function mpBindGuestConn(conn,peer){
 mpJoinConns.push(conn)
 if(!mpHostConn||!mpHostConn.open)mpHostConn=conn
 conn.on('open',()=>{
  if(mpPeer!==peer)return
  if(mpConnected){if(mpHostConn!==conn){try{conn.close()}catch{}};return}
  if(!mpHostConn||!mpHostConn.open)mpHostConn=conn
  mpJoinTimeout(peer,8000)
  try{conn.send({t:MSG.HELLO,name:mpName})}catch{}
 })
 conn.on('data',d=>{if(mpPeer===peer&&(mpHostConn===conn||!mpConnected))mpGuestData(d,conn)})
 conn.on('close',()=>{
  if(mpPeer!==peer)return
  const i=mpJoinConns.indexOf(conn);if(i>=0)mpJoinConns.splice(i,1)
  if(mpHostConn!==conn)return
  mpHostConn=mpJoinConns.find(c=>c.open)||null
  if(mpConnected)mpHostGone()
 })
 conn.on('error',()=>{if(mpPeer===peer&&mpHostConn===conn&&!mpConnected&&!mpMode)mpSetStatus('Verbindung fehlgeschlagen. Raum-ID prüfen.',true)})
}
function mpGuestData(d,conn){
 if(!d||typeof d!=='object')return
 if(d.t===MSG.WELCOME){
  if(mpConnected||mpMode)return
  clearTimeout(mpConnTimer);clearInterval(mpJoinRetryTimer);mpJoinRetryTimer=0
  if(conn){mpHostConn=conn;for(const c of mpJoinConns.slice()){if(c!==conn){try{c.close()}catch{}}}}
  mpPeerName=String(d.name||'Spieler').slice(0,16)||'Spieler'
  if(d.id)mpRoomCode=String(d.id)
  mpConnected=true
  mpSetStatus('Verbunden mit '+mpPeerName+(d.max?' · Raum für bis zu '+d.max+' Spieler':'')+'.')
  ctx.beep(660,.08);ctx.beep(880,.12,.06)
  mpUi()
 }else if(d.t===MSG.STATE)ctx.mpApplyRemote(d.id||mpRoomCode,d)
 else if(d.t===MSG.START)mpStartCountdown(Math.max(0,Math.min(10000,+d.delay||1800)))
 else if(d.t===MSG.LEAVE){mpHostConn=null;mpHostGone()}
 else if(d.t===MSG.ACTBACK)ctx.mpGuestActBack(d)
 else if(d.t===MSG.WORLD)ctx.mpApplyWorld(d)
 else if(d.t===MSG.GONE){const r=mpRemotes.get(d.id);if(r){ctx.mpRemoveRemote(r);mpRemotes.delete(d.id)}}
}
function mpJoinRoom(){
 if(!window.RTCPeerConnection||!window.WebSocket){mpSetStatus('Dieser Browser unterstützt kein Peer-to-Peer (WebRTC).',true);return}
 const code=mpNormId($('mpJoinId').value)
 if(!code){mpSetStatus('Bitte Raum-ID eingeben.',true);return}
 mpSelected=true;mpName=mpReadName();mpCleanupPeer();mpRole='guest';mpRoomCode=code;mpJoinTries=0;mpUi();mpSetStatus('Verbinde mit Raum '+code+' …')
 let peer
 try{peer=new MpGuest(code,mpName)}catch(e){mpCleanupPeer();mpSetStatus('Verbindung konnte nicht gestartet werden.',true);mpUi();return}
 mpPeer=peer
 mpJoinTimeout(peer,15000)
 peer.on('open',pid=>{
  if(mpPeer!==peer)return
  mpId=pid
  peer.connect()
  clearInterval(mpJoinRetryTimer)
  mpJoinRetryTimer=setInterval(()=>{
   if(mpPeer!==peer||mpRole!=='guest'||mpConnected){clearInterval(mpJoinRetryTimer);mpJoinRetryTimer=0;return}
   mpJoinTries++
   if(mpJoinTries===1)mpSetStatus('Raum wird gesucht …')
   peer.connect()
  },1500)
 })
 peer.on('connection',conn=>{if(mpPeer===peer)mpBindGuestConn(conn,peer)})
 peer.on('error',err=>{if(mpPeer!==peer)return;mpPeerErr(err)})
}
function mpHostStart(){
 if(mpRole!=='host'||!mpConnected||mpStarting||mpMode)return
 const guests=mpHostGuests();if(!guests.length)return
 mpStarting=true;mpUi()
 const delay=1800
 for(const g of guests){try{g.conn.send({t:MSG.START,delay})}catch{}}
 mpSetStatus('Spiel startet …')
 mpStartCountdown(delay,true)
}

function mpLobbyStartClick(){
 if(!mpConnected||mpRole==null||mpStarting||mpMode)return
 if(mpRole==='host')mpHostStart()
 else{try{if(mpHostConn&&mpHostConn.open)mpHostConn.send({t:MSG.START_REQ})}catch{};mpSetStatus('Start wird vorbereitet …')}
}
function mpStartCountdown(ms,alreadyUi){
 if(mpStartTimer||mpStartInterval||(mpStarting&&!alreadyUi))return
 mpStarting=true;clearTimeout(mpStartTimer);clearInterval(mpStartInterval)
 mpSetStatus('Spiel startet …')
 if(!alreadyUi)mpUi()
 const t0=performance.now()
 mpStartInterval=setInterval(()=>{const s=Math.max(0,Math.ceil((ms-(performance.now()-t0))/1000));if(mpStarting)mpSetStatus('Spiel startet in '+s+' s …')},100)
 mpStartTimer=setTimeout(()=>{
  clearInterval(mpStartInterval);mpStartInterval=0;mpStartTimer=0;mpStarting=false
  if(!mpConnected||!mpPeer){mpMode=false;mpSetStatus('Verbindung verloren. Start abgebrochen.',true);mpUi();return}
  mpMode=true;mpOutbox=[];mpLastSent=-1
  mpSetStatus('Multiplayer verbunden als '+mpName)
  if(!ctx.running)ctx.start()
  else ctx.msg('Multiplayer gestartet')
 },Math.max(0,ms))
}
function mpLeaveRoom(){
 if(!mpRole&&!mpPeer)return
 const wasMode=mpMode;mpMode=false
 const leave={t:MSG.LEAVE}
 if(mpRole==='host'){for(const g of mpHostGuests()){try{g.conn.send(leave)}catch{}}}
 else if(mpHostConn&&mpHostConn.open){try{mpHostConn.send(leave)}catch{}}
 mpCleanupPeer()
 mpSetStatus(wasMode?'Multiplayer beendet.':'Raum verlassen.')
 mpUi()
}

function setNetMode(on){
 mpSelected=!!on
 markActive('.netOpt','net',mpSelected?'1':'0')
 $('mpPanel').hidden=!mpSelected
 if(mpSelected){
  if(mpMode)return
  mpUi()
  if(!mpRole)mpSetStatus('Raum erstellen oder mit einer Raum-ID beitreten.')
 }else{
  if(mpMode||mpRole||mpPeer)mpLeaveRoom()
  mpSetStatus('Multiplayer aus.')
 }
 writeStore('ruhrcity-net',mpSelected?'mp':'single')
}
  Object.defineProperties(ctx, {
    "MP_MAX_PLAYERS": { configurable: true, enumerable: true, get: () => MP_MAX_PLAYERS, set: v => { MP_MAX_PLAYERS = v } },
    "mpBindGuestConn": { configurable: true, enumerable: true, get: () => mpBindGuestConn, set: v => { mpBindGuestConn = v } },
    "mpBroadcastGuest": { configurable: true, enumerable: true, get: () => mpBroadcastGuest, set: v => { mpBroadcastGuest = v } },
    "mpCleanupPeer": { configurable: true, enumerable: true, get: () => mpCleanupPeer, set: v => { mpCleanupPeer = v } },
    "mpConnTimer": { configurable: true, enumerable: true, get: () => mpConnTimer, set: v => { mpConnTimer = v } },
    "mpConnected": { configurable: true, enumerable: true, get: () => mpConnected, set: v => { mpConnected = v } },
    "mpCreateRoom": { configurable: true, enumerable: true, get: () => mpCreateRoom, set: v => { mpCreateRoom = v } },
    "mpCreateTries": { configurable: true, enumerable: true, get: () => mpCreateTries, set: v => { mpCreateTries = v } },
    "mpGuestConns": { configurable: true, enumerable: true, get: () => mpGuestConns, set: v => { mpGuestConns = v } },
    "mpGuestData": { configurable: true, enumerable: true, get: () => mpGuestData, set: v => { mpGuestData = v } },
    "mpGuestNames": { configurable: true, enumerable: true, get: () => mpGuestNames, set: v => { mpGuestNames = v } },
    "mpHostAccept": { configurable: true, enumerable: true, get: () => mpHostAccept, set: v => { mpHostAccept = v } },
    "mpHostConn": { configurable: true, enumerable: true, get: () => mpHostConn, set: v => { mpHostConn = v } },
    "mpHostData": { configurable: true, enumerable: true, get: () => mpHostData, set: v => { mpHostData = v } },
    "mpHostGone": { configurable: true, enumerable: true, get: () => mpHostGone, set: v => { mpHostGone = v } },
    "mpHostGuestLeft": { configurable: true, enumerable: true, get: () => mpHostGuestLeft, set: v => { mpHostGuestLeft = v } },
    "mpHostGuests": { configurable: true, enumerable: true, get: () => mpHostGuests, set: v => { mpHostGuests = v } },
    "mpHostReady": { configurable: true, enumerable: true, get: () => mpHostReady, set: v => { mpHostReady = v } },
    "mpHostReconnect": { configurable: true, enumerable: true, get: () => mpHostReconnect, set: v => { mpHostReconnect = v } },
    "mpHostStart": { configurable: true, enumerable: true, get: () => mpHostStart, set: v => { mpHostStart = v } },
    "mpId": { configurable: true, enumerable: true, get: () => mpId, set: v => { mpId = v } },
    "mpJoinConns": { configurable: true, enumerable: true, get: () => mpJoinConns, set: v => { mpJoinConns = v } },
    "mpJoinRetryTimer": { configurable: true, enumerable: true, get: () => mpJoinRetryTimer, set: v => { mpJoinRetryTimer = v } },
    "mpJoinRoom": { configurable: true, enumerable: true, get: () => mpJoinRoom, set: v => { mpJoinRoom = v } },
    "mpJoinTimeout": { configurable: true, enumerable: true, get: () => mpJoinTimeout, set: v => { mpJoinTimeout = v } },
    "mpJoinTries": { configurable: true, enumerable: true, get: () => mpJoinTries, set: v => { mpJoinTries = v } },
    "mpLastSent": { configurable: true, enumerable: true, get: () => mpLastSent, set: v => { mpLastSent = v } },
    "mpLeaveRoom": { configurable: true, enumerable: true, get: () => mpLeaveRoom, set: v => { mpLeaveRoom = v } },
    "mpLobbyStartClick": { configurable: true, enumerable: true, get: () => mpLobbyStartClick, set: v => { mpLobbyStartClick = v } },
    "mpMode": { configurable: true, enumerable: true, get: () => mpMode, set: v => { mpMode = v } },
    "mpName": { configurable: true, enumerable: true, get: () => mpName, set: v => { mpName = v } },
    "mpOutbox": { configurable: true, enumerable: true, get: () => mpOutbox, set: v => { mpOutbox = v } },
    "mpPeer": { configurable: true, enumerable: true, get: () => mpPeer, set: v => { mpPeer = v } },
    "mpPeerErr": { configurable: true, enumerable: true, get: () => mpPeerErr, set: v => { mpPeerErr = v } },
    "mpPeerName": { configurable: true, enumerable: true, get: () => mpPeerName, set: v => { mpPeerName = v } },
    "mpReadName": { configurable: true, enumerable: true, get: () => mpReadName, set: v => { mpReadName = v } },
    "mpReconnectTimer": { configurable: true, enumerable: true, get: () => mpReconnectTimer, set: v => { mpReconnectTimer = v } },
    "mpReconnectTries": { configurable: true, enumerable: true, get: () => mpReconnectTries, set: v => { mpReconnectTries = v } },
    "mpRemotes": { configurable: true, enumerable: true, get: () => mpRemotes, set: v => { mpRemotes = v } },
    "mpRole": { configurable: true, enumerable: true, get: () => mpRole, set: v => { mpRole = v } },
    "mpRoomCode": { configurable: true, enumerable: true, get: () => mpRoomCode, set: v => { mpRoomCode = v } },
    "mpSelected": { configurable: true, enumerable: true, get: () => mpSelected, set: v => { mpSelected = v } },
    "mpSetStatus": { configurable: true, enumerable: true, get: () => mpSetStatus, set: v => { mpSetStatus = v } },
    "mpStartCountdown": { configurable: true, enumerable: true, get: () => mpStartCountdown, set: v => { mpStartCountdown = v } },
    "mpStartInterval": { configurable: true, enumerable: true, get: () => mpStartInterval, set: v => { mpStartInterval = v } },
    "mpStartTimer": { configurable: true, enumerable: true, get: () => mpStartTimer, set: v => { mpStartTimer = v } },
    "mpStarting": { configurable: true, enumerable: true, get: () => mpStarting, set: v => { mpStarting = v } },
    "mpUi": { configurable: true, enumerable: true, get: () => mpUi, set: v => { mpUi = v } },
    "setNetMode": { configurable: true, enumerable: true, get: () => setNetMode, set: v => { setNetMode = v } },
  })
}
