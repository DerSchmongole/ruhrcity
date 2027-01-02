// input: aus dem frueheren Monolith extrahiert. Spielzustand kommt ueber ctx.
import { $ } from '../ui/dom.js'
import { canvas, clamp, V, T, camera } from '../render/core.js'

export function install(ctx) {

window.onkeydown=e=>{
 if(ctx.pauseOpen){if(e.code==='Escape'&&!e.repeat){e.preventDefault();ctx.resumeGame()}return}
 if(ctx.bustedState&&!ctx.jailed){if(e.code==='Enter'||e.code==='Space'){e.preventDefault();ctx.respawnBusted()}return}
 if(!ctx.running)return
 if(typeof ctx.arrest!=='undefined'&&ctx.arrest.active){if(e.code==='Escape')ctx.pause();return}
 if(ctx.jailed){if(e.code==='Escape'){ctx.pause();return}if((e.code==='KeyF'||e.code==='KeyE')&&!e.repeat)ctx.serveSentence();return}
 if(ctx.clothOpen){if(!e.repeat&&(e.code==='Escape'||e.code==='KeyB')){e.preventDefault();ctx.closeClothShop()}return}
 if(ctx.bigMapOpen){if(!e.repeat&&(e.code==='Escape'||e.code==='KeyM')){e.preventDefault();ctx.toggleBigMap(false)}return}
 if(typeof ctx.missionsOpen!=='undefined'&&ctx.missionsOpen){if(!e.repeat&&(e.code==='Escape'||e.code==='KeyJ'||e.code==='KeyM')){e.preventDefault();ctx.toggleMissions(false)}return}
 if(e.code==='Space')e.preventDefault()
 ctx.keys[e.code]=true
 if(e.repeat)return
 if(e.code==='Escape'){if(ctx.bigMapOpen){ctx.toggleBigMap(false);return}ctx.pause()}
 if(e.code==='KeyM'){ctx.toggleBigMap();return}
 if(e.code==='KeyJ'){ctx.toggleMissions();return}
 if(e.code==='KeyP'){ctx.localPing();return}
 if(e.code==='KeyF'&&ctx.jump===0&&!ctx.jumpSpeed){ctx.handleMainInteract();return}
 if(e.code==='KeyE'&&ctx.driving){if(ctx.garageDoorAimed())ctx.toggleGarageDoor();return}
 if(ctx.driving||ctx.tankDrive)return
 if(e.code==='KeyQ'){ctx.fistsMode=!ctx.fistsMode;ctx.active=0;ctx.using=0;ctx.playerBlocking=false;ctx.playerPunch=null;ctx.equip(ctx.active);ctx.msg(ctx.fistsMode?'Fäuste · Linksklick schlagen, Rechtsklick blocken':'Pistole bereit');return}
 if(e.code==='Space'&&!ctx.jump&&!ctx.jumpSpeed)ctx.jumpSpeed=6.85
 if(e.code==='KeyB'&&!ctx.jump){if(ctx.atBarber())ctx.openClothShop();else if(ctx.atShop())ctx.buy()}
 if(e.code==='KeyE')ctx.cycleEquipment(1)
 if(e.code==='KeyV'){ctx.front=!ctx.front;ctx.equip(ctx.active);ctx.edgeX=ctx.edgeY=0;ctx.msg('')}
}
window.onkeyup=e=>ctx.keys[e.code]=false
window.addEventListener('wheel',e=>{
 if(!ctx.running||ctx.pauseOpen||ctx.driving||ctx.tankDrive||ctx.bigMapOpen||ctx.clothOpen||ctx.bustedState||(typeof ctx.missionsOpen!=='undefined'&&ctx.missionsOpen))return
 if(!e.target||e.target.id!=='game'&&document.pointerLockElement!==canvas)return
 e.preventDefault();ctx.cycleEquipment(e.deltaY>=0?1:-1)
},{passive:false})
function look(dx,dy){
 ctx.yaw-=dx*.0024;ctx.pitch=clamp(ctx.pitch-dy*.0021,-.96,.66)
}
document.onmousemove=e=>{
 if(!ctx.running||ctx.pauseOpen||ctx.bigMapOpen||ctx.clothOpen||(typeof ctx.missionsOpen!=='undefined'&&ctx.missionsOpen))return
 look(e.movementX,e.movementY)
 ctx.edgeX=ctx.locked?0:e.clientX<6?-1:e.clientX>innerWidth-7?1:0
 ctx.edgeY=ctx.locked?0:e.clientY<6?-1:e.clientY>innerHeight-7?1:0
}
function updateCamera(){
 const aim=V(0,1.54+ctx.jump*.74,0).add(ctx.p),rot=new T.Euler(ctx.pitch,ctx.yaw,0,'YXZ')
 let off=ctx.front?V(0,-.01,-1.66).applyAxisAngle(V(0,1,0),ctx.yaw):V(.72,.27+ctx.sprint*.14,2.5+ctx.sprint*.38).applyEuler(rot)
 let len=off.length();off.normalize()
 let dist=Math.max(.13,ctx.clearPath(aim,off,len,.13)-.045)
 camera.position.copy(aim).addScaledVector(off,dist);camera.position.y=Math.max(.36,camera.position.y)
 ctx.player.body.visible=dist>.88
 if(ctx.front)camera.lookAt(aim.clone().add(V(0,-.16,0)))
 else camera.rotation.copy(rot)
 camera.updateMatrixWorld()
 ctx.sky.position.copy(camera.position)
}
  Object.defineProperties(ctx, {
    "look": { configurable: true, enumerable: true, get: () => look, set: v => { look = v } },
    "updateCamera": { configurable: true, enumerable: true, get: () => updateCamera, set: v => { updateCamera = v } },
  })
}
