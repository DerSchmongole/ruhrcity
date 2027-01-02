// session: aus dem frueheren Monolith extrahiert. Spielzustand kommt ueber ctx.
import { createInputState } from '../input/state.js'
import { readStore, writeStore } from '../core/storage.js'
import { gameAudio } from '../audio/engine.js'
import { $ } from '../ui/dom.js'
import { canvas } from '../render/core.js'

export function install(ctx) {
  const inputState = createInputState()
  Object.defineProperties(ctx, {
    keys: { configurable: true, enumerable: true, get: () => inputState.keys, set: v => { inputState.keys = v } },
    edgeX: { configurable: true, enumerable: true, get: () => inputState.edgeX, set: v => { inputState.edgeX = v } },
    edgeY: { configurable: true, enumerable: true, get: () => inputState.edgeY, set: v => { inputState.edgeY = v } },
  })

let running=false,front=false,locked=false,yaw=-.54,pitch=-.101,active=0,time=0,last=-1,hit=-1,sound=true,msgTimer,fx=[],nextSmoke=0

function msg(t){$('msg').textContent=t;clearTimeout(msgTimer);msgTimer=setTimeout(()=>$('msg').textContent='',2200)}
let hsTimer
function headshotBanner(){
 if(!running)return
 const el=$('hs');el.classList.remove('show');void el.offsetWidth;el.classList.add('show')
 clearTimeout(hsTimer);hsTimer=setTimeout(()=>el.classList.remove('show'),1950)
 if(sound){try{ctx.beep(784,.07);ctx.beep(1175,.1,.06);ctx.beep(1568,.18,.12)}catch{}}
}
function equip(n){
 if(n!==active){ctx.using=0;ctx.bite.visible=false}
 active=n===3&&!ctx.buckets?0:n
 if(active===3&&n===3)ctx.fistsMode=false
 if(ctx.fistsMode)ctx.using=0
 ;[ctx.gun,ctx.cig,ctx.bottle,ctx.bucket].forEach((obj,i)=>obj.visible=!ctx.fistsMode&&i===active)
 const idx=ctx.fistsMode?0:(active===0?1:active===1?2:active===2?3:4)
 document.querySelectorAll('#slots .slot').forEach((s,i)=>s.classList.toggle('active',i===idx))
 $('name').textContent=ctx.fistsMode?'Fäuste':['Pistole','Zigarette','Schnaps','KFC Bucket'][active]
 $('reticle').hidden=front||ctx.fistsMode||(active!==0&&active!==2)||!!ctx.driving||ctx.tankDrive
 ctx.updateInventory()
}
function cycleEquipment(dir=1){
 const cur=ctx.fistsMode?0:(active===0?1:active===1?2:active===2?3:4)
 const list=[0,1,2,3];if(ctx.buckets>0)list.push(4)
 let i=list.indexOf(cur);if(i<0)i=0
 const next=list[(i+(dir>=0?1:-1)+list.length)%list.length]
 if(next===0){ctx.fistsMode=true;active=0}else{ctx.fistsMode=false;active=[0,1,2,3][next-1]}
 ctx.using=0;ctx.playerBlocking=false;ctx.playerPunch=null;equip(active)
 const names=['Fäuste · Linksklick schlagen, Rechtsklick blocken','Pistole','Zigarette','Schnapsflasche','KFC Bucket']
 msg(names[next])
}
Object.defineProperty(ctx,'time',{configurable:true,enumerable:true,get:()=>time,set:v=>{time=v}})
ctx.initCarOwners()
ctx.initNpcTraffic()
ctx.fistsMode=true;equip(0)
function start(){
 if(running)return
 if(ctx.mapMenu&&ctx.mapMenu.getSelection&&ctx.mapMenu.getSelection().kind==='organic'){ctx.mapMenu.launch();return}
 if(ctx.mpSelected&&!ctx.mpMode&&!ctx.mpConnected){
  if(ctx.mpRole==='host'&&ctx.mpHostReady){ctx.mpMode=true;ctx.mpOutbox=[];ctx.mpLastSent=-1;ctx.mpSetStatus('Multiplayer verbunden als '+ctx.mpName)}
  else if(ctx.mpRole==='host'){ctx.mpSetStatus('Raum wird noch erstellt. Bitte warten …',true);return}
  else if(ctx.mpRole==='guest'){ctx.mpSetStatus('Noch nicht mit dem Raum verbunden. Bitte warten …',true);return}
  else{ctx.mpSetStatus('Multiplayer: erst Raum erstellen oder mit einer Raum-ID beitreten.',true);return}
 }
 if(ctx.mpSelected&&!ctx.mpMode&&ctx.mpConnected){ctx.mpLobbyStartClick();return}
 running=true;front=false;equip(active);ctx.updateVitalHud()
 $('screen').hidden=true;$('hud').hidden=false
 pauseOpen=false;$('pauseMenu').hidden=true
 if(sound)ctx.enableAudio()
 ctx.prev=performance.now();cancelAnimationFrame(ctx.frameId);ctx.frameId=requestAnimationFrame(ctx.frame)
 try{if(!canvas.requestPointerLock)throw Error();canvas.requestPointerLock()?.catch(fallback)}catch{fallback()}
}
function fallback(){if(running)msg('Maus zum Bildschirmrand bewegen, um weiterzudrehen.')}
let pauseOpen=false,pauseOnBlur=false,menuUnlock=false,everLocked=false,relockOnFocus=false
pauseOnBlur=readStore('ruhrcity-pauseblur')==='1'
const PM_CONTROLS=[
 ['W A S D','Laufen'],
 ['Maus','Umsehen und zielen'],
 ['Shift','Sprinten'],
 ['Leertaste','Springen'],
 ['Linksklick','Benutzen: schießen, schlagen oder trinken (je nach Item)'],
 ['Rechtsklick','Blocken mit Fäusten oder Item werfen'],
 ['F','Interagieren mit dem Element, das du anschaust und das nah genug ist: einsteigen, aussteigen, Garagentor, reparieren, kaufen, Kleidershop · verschlossene Autos aufknacken (F halten) · in der Garage den Besitzer umschreiben'],
 ['E','Item wechseln · im Garagenhof 5 s halten zum Reparieren · Garagentor (im Auto)'],
 ['Q','Fäuste oder Pistole'],
 ['Mausrad','Item wechseln'],
 ['B','Kleidershop beim Friseur'],
 ['J','Missionen'],
 ['M','Karte'],
 ['P','Ping setzen'],
 ['V','Kamera vorn/hinten'],
 ['F3','Debug-Anzeige'],
 ['Esc','Pause']
]
function pause(){
 if(!running||pauseOpen||ctx.bustedState&&!ctx.jailed)return
 if(ctx.bigMapOpen)ctx.toggleBigMap(false)
 if(typeof ctx.missionsOpen!=='undefined'&&ctx.missionsOpen)ctx.toggleMissions(false)
 if(ctx.clothOpen)ctx.closeClothShop()
 pauseOpen=true;inputState.clearKeys();inputState.resetEdges();ctx.playerBlocking=false;ctx.playerPunch=null;ctx.using=0
 ctx.throwPending=false;ctx.throwStart=-10
 if(ctx.motor){try{ctx.motor.g.gain.setTargetAtTime(0,ctx.audio.currentTime,.03)}catch{}}
 if(ctx.siren){try{ctx.siren.g.gain.setTargetAtTime(0,ctx.audio.currentTime,.03)}catch{}}
 clearTimeout(msgTimer);$('msg').textContent=''
 clearTimeout(hsTimer);$('hs').classList.remove('show')
 $('pauseMenu').hidden=false;$('hud').hidden=true
 $('pmOptions').hidden=true;$('pmControlsBox').hidden=true
 $('pmSettings').classList.remove('active');$('pmControls').classList.remove('active')
 if(document.pointerLockElement){menuUnlock=true;document.exitPointerLock()}
}
function resumeGame(){
 if(!pauseOpen)return
 pauseOpen=false;$('pauseMenu').hidden=true;$('hud').hidden=false
 ctx.prev=performance.now()
 try{canvas.requestPointerLock?.()?.catch(fallback)}catch{fallback()}
}
function leaveGame(){
 running=false;pauseOpen=false;inputState.clearKeys();inputState.resetEdges()
 try{ctx.setNetMode(false)}catch{}
 try{ctx.stopAllAudio()}catch{}
 try{if(document.pointerLockElement)document.exitPointerLock()}catch{}
 location.reload()
}
function switchMap(){
 running=false;pauseOpen=false;inputState.clearKeys();inputState.resetEdges()
 try{ctx.setNetMode(false)}catch{}
 try{ctx.stopAllAudio()}catch{}
 try{if(document.pointerLockElement)document.exitPointerLock()}catch{}
 if(ctx.mapMenu&&ctx.mapMenu.returnToMenu){ctx.mapMenu.returnToMenu()}else{location.reload()}
}
$('pmResume').onclick=resumeGame
function pmFillControls(){
 const b=$('pmControlsBox');if(!b)return
 let html='<table>'
 for(const r of PM_CONTROLS)html+='<tr><td><kbd>'+r[0]+'</kbd></td><td>'+r[1]+'</td></tr>'
 b.innerHTML=html+'</table>'
}
function pmFillOptions(){
 const b=$('pmOptions');if(!b)return
 b.innerHTML='<div class="pmRow"><span>Grafikqualität</span><div class="pmSeg" id="pmQuality">'+ctx.presets.map((n,i)=>'<button type="button" data-q="'+i+'"'+(i===ctx.quality?' class="active"':'')+'>'+n+'</button>').join('')+'</div></div>'
 b.innerHTML+='<div class="pmRow"><span>Grafikstil</span><div class="pmSeg" id="pmLook"><button type="button" data-look="0"'+(ctx.realistic?'':' class="active"')+'>Aktuell</button><button type="button" data-look="1"'+(ctx.realistic?' class="active"':'')+'>Realistisch</button></div></div>'
 b.innerHTML+='<label class="pmSet"><span>Pause bei Fokusverlust (z. B. Alt-Tab)</span><input type="checkbox" id="pmBlurChk"'+(pauseOnBlur?' checked':'')+'></label>'
 b.innerHTML+='<label class="pmSet"><span>Ton an</span><input type="checkbox" id="pmSoundChk"'+(sound?' checked':'')+'></label>'
 b.querySelectorAll('#pmQuality button').forEach(btn=>btn.onclick=()=>{ctx.chooseGraphics(+btn.dataset.q);pmFillOptions()})
 b.querySelectorAll('#pmLook button').forEach(btn=>btn.onclick=()=>{ctx.setRealistic(btn.dataset.look==='1');pmFillOptions()})
 $('pmBlurChk').onchange=e=>{pauseOnBlur=!!e.target.checked;writeStore('ruhrcity-pauseblur',pauseOnBlur?'1':'0')}
 $('pmSoundChk').onchange=e=>{if(!!e.target.checked!==sound)$('sound').click()}
}
$('pmControls').onclick=()=>{const b=$('pmControlsBox');const show=b.hidden;if(show)pmFillControls();b.hidden=!show;$('pmOptions').hidden=true;$('pmSettings').classList.remove('active');$('pmControls').classList.toggle('active',show)}
$('pmSettings').onclick=()=>{const b=$('pmOptions');const show=b.hidden;if(show)pmFillOptions();b.hidden=!show;$('pmControlsBox').hidden=true;$('pmControls').classList.remove('active');$('pmSettings').classList.toggle('active',show)}
$('pmLeave').onclick=()=>leaveGame()
$('pmMap').onclick=()=>switchMap()
$('start').onclick=start
$('bustedBtn').onclick=ctx.respawnBusted
$('sound').onclick=()=>{
 sound=!sound;$('sound').classList.toggle('off',!sound)
 $('sound').title=sound?'Ton ausschalten':'Ton einschalten';$('sound').setAttribute('aria-label',$('sound').title)
 gameAudio.setEnabled(sound)
 if(!sound){ctx.stopSiren();if(ctx.motor){try{ctx.motor.g.gain.value=0;ctx.motor.tone.stop()}catch{};ctx.motor=null}}
 else if(running)ctx.enableAudio()
}
let mapUnlock=false,missionsUnlock=false
document.onpointerlockchange=()=>{
 const was=locked;locked=document.pointerLockElement===canvas
 if(locked)everLocked=true
 if(was&&!locked&&!mapUnlock&&!missionsUnlock&&!menuUnlock&&!pauseOpen){
  if(document.hasFocus()||pauseOnBlur)pause()
  else if(!pauseOnBlur)relockOnFocus=true
 }
 mapUnlock=false;missionsUnlock=false;menuUnlock=false
 if(locked&&pauseOpen)document.exitPointerLock()
}
document.onpointerlockerror=fallback
window.onblur=()=>{if(pauseOnBlur)pause()}
window.addEventListener('focus',()=>{if(relockOnFocus){relockOnFocus=false;if(running&&!pauseOpen){try{canvas.requestPointerLock?.()?.catch(fallback)}catch{fallback()}}}})
document.onvisibilitychange=()=>{if(document.hidden&&pauseOnBlur)pause()}
  Object.defineProperties(ctx, {
    "PM_CONTROLS": { configurable: true, enumerable: true, get: () => PM_CONTROLS, set: v => { PM_CONTROLS = v } },
    "active": { configurable: true, enumerable: true, get: () => active, set: v => { active = v } },
    "cycleEquipment": { configurable: true, enumerable: true, get: () => cycleEquipment, set: v => { cycleEquipment = v } },
    "equip": { configurable: true, enumerable: true, get: () => equip, set: v => { equip = v } },
    "everLocked": { configurable: true, enumerable: true, get: () => everLocked, set: v => { everLocked = v } },
    "fallback": { configurable: true, enumerable: true, get: () => fallback, set: v => { fallback = v } },
    "front": { configurable: true, enumerable: true, get: () => front, set: v => { front = v } },
    "fx": { configurable: true, enumerable: true, get: () => fx, set: v => { fx = v } },
    "headshotBanner": { configurable: true, enumerable: true, get: () => headshotBanner, set: v => { headshotBanner = v } },
    "hit": { configurable: true, enumerable: true, get: () => hit, set: v => { hit = v } },
    "hsTimer": { configurable: true, enumerable: true, get: () => hsTimer, set: v => { hsTimer = v } },
    "last": { configurable: true, enumerable: true, get: () => last, set: v => { last = v } },
    "leaveGame": { configurable: true, enumerable: true, get: () => leaveGame, set: v => { leaveGame = v } },
    "switchMap": { configurable: true, enumerable: true, get: () => switchMap, set: v => { switchMap = v } },
    "locked": { configurable: true, enumerable: true, get: () => locked, set: v => { locked = v } },
    "mapUnlock": { configurable: true, enumerable: true, get: () => mapUnlock, set: v => { mapUnlock = v } },
    "menuUnlock": { configurable: true, enumerable: true, get: () => menuUnlock, set: v => { menuUnlock = v } },
    "missionsUnlock": { configurable: true, enumerable: true, get: () => missionsUnlock, set: v => { missionsUnlock = v } },
    "msg": { configurable: true, enumerable: true, get: () => msg, set: v => { msg = v } },
    "msgTimer": { configurable: true, enumerable: true, get: () => msgTimer, set: v => { msgTimer = v } },
    "nextSmoke": { configurable: true, enumerable: true, get: () => nextSmoke, set: v => { nextSmoke = v } },
    "pause": { configurable: true, enumerable: true, get: () => pause, set: v => { pause = v } },
    "pauseOnBlur": { configurable: true, enumerable: true, get: () => pauseOnBlur, set: v => { pauseOnBlur = v } },
    "pauseOpen": { configurable: true, enumerable: true, get: () => pauseOpen, set: v => { pauseOpen = v } },
    "pitch": { configurable: true, enumerable: true, get: () => pitch, set: v => { pitch = v } },
    "pmFillControls": { configurable: true, enumerable: true, get: () => pmFillControls, set: v => { pmFillControls = v } },
    "pmFillOptions": { configurable: true, enumerable: true, get: () => pmFillOptions, set: v => { pmFillOptions = v } },
    "relockOnFocus": { configurable: true, enumerable: true, get: () => relockOnFocus, set: v => { relockOnFocus = v } },
    "resumeGame": { configurable: true, enumerable: true, get: () => resumeGame, set: v => { resumeGame = v } },
    "running": { configurable: true, enumerable: true, get: () => running, set: v => { running = v } },
    "sound": { configurable: true, enumerable: true, get: () => sound, set: v => { sound = v } },
    "start": { configurable: true, enumerable: true, get: () => start, set: v => { start = v } },
    "time": { configurable: true, enumerable: true, get: () => time, set: v => { time = v } },
    "yaw": { configurable: true, enumerable: true, get: () => yaw, set: v => { yaw = v } },
  })
}
