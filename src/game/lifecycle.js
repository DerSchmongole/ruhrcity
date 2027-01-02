// lifecycle: aus dem frueheren Monolith extrahiert. Spielzustand kommt ueber ctx.
import { readStore } from '../core/storage.js'
import { $ } from '../ui/dom.js'
import { rnd } from '../core/rng.js'
import { clamp, renderer, scene, camera, resize } from '../render/core.js'
import { installMapMenu } from '../maps/map-menu-ui.js'

export function install(ctx) {

const mapMenu=installMapMenu(ctx)

let savedQuality=Number(readStore('ruhrcity-quality'))
if(Number.isInteger(savedQuality)&&savedQuality>=0&&savedQuality<=2)ctx.quality=savedQuality
ctx.lightSetup()
let savedLook=readStore('ruhrcity-look')
if(savedLook==='real')ctx.setRealistic(true);else ctx.applyLook()
let savedMode=readStore('ruhrcity-mode')
document.querySelectorAll('.modeOpt').forEach(b=>b.onclick=()=>ctx.setPoliceMode(b.dataset.mode==='1'))
ctx.setPoliceMode(savedMode==='police')
document.querySelectorAll('.netOpt').forEach(b=>b.onclick=()=>ctx.setNetMode(b.dataset.net==='1'))
$('mpName').value=readStore('ruhrcity-name','')||''
if(!$('mpName').value)$('mpName').value='Spieler'+Math.floor(10+rnd()*90)
$('mpCreateBtn').onclick=()=>ctx.mpCreateRoom(false)
$('mpJoinBtn').onclick=ctx.mpJoinRoom
$('mpJoinId').addEventListener('keydown',e=>{if(e.key==='Enter'){e.preventDefault();ctx.mpJoinRoom()}})
$('mpCopyId').onclick=()=>{
 const id=ctx.mpRoomCode||$('mpRoomId').value;if(!id)return
 const inp=$('mpRoomId');inp.value=id
 const ok=()=>ctx.mpSetStatus('Raum-ID kopiert! Jetzt an deine Mitspieler schicken (bis zu 7).')
 if(navigator.clipboard&&navigator.clipboard.writeText)navigator.clipboard.writeText(id).then(ok).catch(()=>{inp.select();try{document.execCommand('copy')}catch{};ok()})
 else{inp.select();try{document.execCommand('copy')}catch{};ok()}
}
$('mpStartGame').onclick=ctx.mpLobbyStartClick
$('mpLeaveBtn').onclick=ctx.mpLeaveRoom
let savedNet=readStore('ruhrcity-net')
if(savedNet==='mp')ctx.setNetMode(true)
window.addEventListener('pagehide',()=>{if(ctx.mpMode||ctx.mpRole)ctx.mpEndSession(true)})


let prev=performance.now(),frameAvg=16,frameCount=0,dynT=0,dynCooldown=0,dbgOn=false,dbgT=0
const dbg=document.createElement('div');dbg.style.cssText='position:fixed;left:8px;top:8px;z-index:99;background:#000a;color:#9f9;font:12px monospace;padding:6px;display:none;white-space:pre;pointer-events:none';document.body.appendChild(dbg)
window.addEventListener('keydown',e=>{if(e.code==='F3'){dbgOn=!dbgOn;dbg.style.display=dbgOn?'block':'none'}})
function frame(t){
 if(!ctx.running)return
 const raw=Math.max(.001,(t-prev)/1000);prev=t
 let dt=clamp(raw,.001,.05)
 frameAvg=frameAvg*.94+Math.min(raw,.25)*1000*.06;frameCount++
 if(!ctx.pauseOpen)ctx.tick(dt)
 else{ctx.mpTick(dt);renderer.render(scene,camera)}
 dynT+=raw;dynCooldown=Math.max(0,dynCooldown-raw)
 if(dynT>.7&&dynCooldown<=0){
  dynT=0
  if(frameAvg>30&&ctx.mirrorAuto&&ctx.quality>0){ctx.mirrorAuto=false;dynCooldown=1.2}
  else if(frameAvg>23&&ctx.dynScale>.56){ctx.dynScale=Math.max(.55,ctx.dynScale-.08);renderer.setPixelRatio(ctx.drawScale*ctx.dynScale);resize();dynCooldown=.8}
  else if(frameAvg<12.5&&ctx.dynScale<.999){ctx.dynScale=Math.min(1,ctx.dynScale+.04);renderer.setPixelRatio(ctx.drawScale*ctx.dynScale);resize();dynCooldown=2.5}
  else if(frameAvg<12&&!ctx.mirrorAuto&&ctx.quality>0){ctx.mirrorAuto=true;dynCooldown=2.5}
 }
 if(dbgOn){dbgT+=dt;if(dbgT>.25){dbgT=0;dbg.textContent='FPS '+(1000/frameAvg).toFixed(0)+'  frame '+frameAvg.toFixed(1)+' ms\ncalls '+renderer.info.render.calls+'  tris '+renderer.info.render.triangles+'\ncars '+ctx.cars.length+'  people '+ctx.people.length+'  units '+ctx.policeUnits.length+'  nodes '+(ctx.TRAFFIC?ctx.TRAFFIC.nodes.length:0)}}
 ctx.frameId=requestAnimationFrame(frame)
}
function ready(){
 $('offline').hidden=location.protocol==='file:'
 ctx.faceTexture.needsUpdate=true
 $('avatar').style.backgroundImage='url('+$('photo').src+')'
 $('start').disabled=false;$('start').textContent='SPIEL STARTEN';if(mapMenu&&mapMenu.markReady)mapMenu.markReady()
 window.__ruhrDebug={get cars(){return ctx.cars},get people(){return ctx.people},get cops(){return ctx.cops},get corpses(){return ctx.corpses},get policeUnits(){return ctx.policeUnits},get towQueue(){return ctx.towQueue},get towTrucks(){return ctx.towTrucks},get traffic(){return ctx.TRAFFIC},get patrolRoute(){return ctx.PATROL_ROUTE},get cityExits(){return ctx.CITY_EXITS},get map(){return ctx.MAP},get obstacles(){return ctx.obstacles},get running(){return ctx.running},get audio(){return ctx.audio},get activeAudio(){return ctx.activeAudio.size},get siren(){return !!ctx.siren},get motor(){return !!ctx.motor},get renderer(){return renderer},get frameAvg(){return frameAvg},get realGeoCache(){return ctx.realGeoCache},get frameCount(){return frameCount},signalState: ctx.signalState,roadAt: ctx.roadAt,trafficNodePath: ctx.trafficNodePath,nearestTrafficNode: ctx.nearestTrafficNode,buildRealGeo: ctx.buildRealGeo,spawnPolice: ctx.spawnPolice,pause: ctx.pause,start: ctx.start,clearPolice: ctx.clearPolice,setPoliceMode: ctx.setPoliceMode,markCopDead: ctx.markCopDead,corpseTick: ctx.corpseTick,scrapCar: ctx.scrapCar,requestTow: ctx.requestTow,towTick: ctx.towTick,damageCar: ctx.damageCar,updateCamera: ctx.updateCamera,setView(x,z,y,pit){ctx.p.set(x,ctx.ground(x,z),z);ctx.yaw=y;ctx.pitch=pit;ctx.updateCamera()},get playerPos(){return ctx.p},get yaw(){return ctx.yaw},get driving(){return ctx.driving},get missions(){return ctx.MISSIONS},toggleMissions: ctx.toggleMissions,msAccept: ctx.msAccept,msRefresh:ctx.refreshOffers,msPhoto: ctx.msPhoto,get missionBeacons(){return ctx.missionBeacons}}
}
if($('photo').complete)ready();else $('photo').onload=ready
  Object.defineProperties(ctx, {
    "dbg": { configurable: true, enumerable: true, get: () => dbg, set: v => { dbg = v } },
    "dbgOn": { configurable: true, enumerable: true, get: () => dbgOn, set: v => { dbgOn = v } },
    "dbgT": { configurable: true, enumerable: true, get: () => dbgT, set: v => { dbgT = v } },
    "dynCooldown": { configurable: true, enumerable: true, get: () => dynCooldown, set: v => { dynCooldown = v } },
    "dynT": { configurable: true, enumerable: true, get: () => dynT, set: v => { dynT = v } },
    "frame": { configurable: true, enumerable: true, get: () => frame, set: v => { frame = v } },
    "frameAvg": { configurable: true, enumerable: true, get: () => frameAvg, set: v => { frameAvg = v } },
    "frameCount": { configurable: true, enumerable: true, get: () => frameCount, set: v => { frameCount = v } },
    "prev": { configurable: true, enumerable: true, get: () => prev, set: v => { prev = v } },
    "ready": { configurable: true, enumerable: true, get: () => ready, set: v => { ready = v } },
    "savedLook": { configurable: true, enumerable: true, get: () => savedLook, set: v => { savedLook = v } },
    "savedMode": { configurable: true, enumerable: true, get: () => savedMode, set: v => { savedMode = v } },
    "savedNet": { configurable: true, enumerable: true, get: () => savedNet, set: v => { savedNet = v } },
    "savedQuality": { configurable: true, enumerable: true, get: () => savedQuality, set: v => { savedQuality = v } },
  })
}
