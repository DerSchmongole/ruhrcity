// presentation: aus dem frueheren Monolith extrahiert. Spielzustand kommt ueber ctx.
import { onResize, onSkyTextureReady, V, renderer, resize, realTex, T, scene, REAL_CREDIT, camera, clamp } from '../render/core.js'
import { markActive, $ } from '../ui/dom.js'
import { writeStore } from '../core/storage.js'

export function install(ctx) {
  onSkyTextureReady(realEnvFromSky)
  onResize(sizeMirror)

// Szenenlicht und Renderpfade, mit reduzierbarer Auflösung für schwächere GPUs
const shakeVec=V(),viewDir=V(),flipPoint=V()
let shake=0,frameId=0,shadowStamp=-1,reflectionStamp=-1,prevPX=-999,prevPZ=-999
const presets=['Schnell','Hoch','Ultra']
function chooseGraphics(q){
 ctx.quality=q
 $('qualityText').textContent=presets[q]
 ctx.drawScale=Math.min(devicePixelRatio,[1,1.15,1.3][q],Math.sqrt([880000,1500000,2500000][q]/(innerWidth*innerHeight)))
 ctx.dynScale=1;ctx.mirrorAuto=true;renderer.setPixelRatio(ctx.drawScale)
 resize()
 ctx.reflectAmount.value=q?1:0
 const sh=q===0?1024:q===1?1024:2048
 ctx.sun.shadow.mapSize.set(sh,sh)
 if(ctx.sun.shadow.map){ctx.sun.shadow.map.dispose();ctx.sun.shadow.map=null}
 shadowStamp=-1;reflectionStamp=-1
 writeStore('ruhrcity-quality',q)
}
$('quality').onclick=()=>chooseGraphics((ctx.quality+2)%3)
function sizeMirror(){
 if(!ctx.quality)return
 const ratio=Math.min(ctx.quality===2?.34:.22,900/innerWidth)
 ctx.reflectTarget.setSize(Math.ceil(innerWidth*ratio),Math.ceil(innerHeight*ratio))
}
// Grafikstil umschalten: "Aktuell" (bisheriger Look) oder "Realistisch" (Fotos, Metall-Lack, Umweltlicht).
function realEnvFromSky(){
 if(ctx.realEnvBuilt||!realTex.sky||!realTex.sky.image||!realTex.sky.image.naturalWidth)return
 try{
  const pm=new T.PMREMGenerator(renderer)
  ctx.realEnv=pm.fromEquirectangular(realTex.sky).texture;pm.dispose();ctx.realEnvBuilt=true
  ctx.carPaintReal.envMap=ctx.realEnv;ctx.carPaintReal.needsUpdate=true
  ctx.batchRealMat.envMap=ctx.realEnv;ctx.batchRealMat.needsUpdate=true
  ctx.npcMaterialReal.envMap=ctx.realEnv;ctx.npcMaterialReal.needsUpdate=true
  if(ctx.realistic)scene.environment=ctx.realEnv
 }catch(e){}
}
let lookCredit=null
function applyLook(){
 const R=ctx.realistic
 ctx.sky.material=R?ctx.skyRealMat:ctx.skyOldMat
 scene.fog.color.setHex(R?0xbfb3aa:0xffc399);scene.fog.density=R?.0086:.0124
 ctx.hemi.color.setHex(R?0xe8eefb:0xfff5ff);ctx.hemi.groundColor.setHex(R?0xcbb69e:0xd4adbc);ctx.hemi.intensity=R?1.95:1.52
 ctx.sun.color.setHex(R?0xffdcb8:0xffd294);ctx.sun.intensity=R?4.0:3.8
 ctx.batchRealMat.envMapIntensity=R?1.25:1
 for(const m of ctx.batchGroups)m.material=R?ctx.batchRealMat:m.userData.oldMat
 if(ctx.batchRealMat.userData.shader){ctx.batchRealMat.userData.shader.uniforms.realWallOn.value=R?1:0;ctx.batchRealMat.userData.shader.uniforms.realWallMap.value=realTex.wall}
 for(const m of [ctx.asphaltMat,ctx.stoneMat]){const u=m.userData.shader?.uniforms;if(u){u.realOn.value=R?1:0;u.realMap.value=m===ctx.asphaltMat?realTex.asphalt:realTex.paving}}
 if(ctx.treeMats.leaf){
  const l=ctx.treeMats.leaf
  if(R){l.map=realTex.leaves;l.alphaMap=ctx.treeMats.leafAlpha;l.alphaTest=.42;l.color.setHex(0xffffff);l.emissive.setHex(0x0a0f04)}
  else{l.map=ctx.treeMats.leafy;l.alphaMap=null;l.alphaTest=.24;l.color.setHex(0xffffff);l.emissive.setHex(0x151a05)}
  l.needsUpdate=true
 }
 if(ctx.treeMats.stem){
  const s=ctx.treeMats.stem
  if(R){s.map=realTex.bark;s.vertexColors=false;s.color.setHex(0xffffff)}
  else{s.map=null;s.vertexColors=true;s.color.setHex(0xffffff)}
  s.needsUpdate=true
 }
 for(const c of ctx.cars){if(c.tow||c.police)continue}
 const carSh=ctx.carPaintReal.userData.shader
 if(carSh){
  const u=carSh.uniforms;u.carDetailOn.value=R?1:0
  u.carDetailMap.value=realTex.carpaint;u.carRubberMap.value=realTex.rubber;u.carChromeMap.value=realTex.chrome;u.carPlasticMap.value=realTex.plastic;u.carDirtMap.value=realTex.dirt
 }
 if(R){ctx.npcMaterialReal.map=realTex.fabric;ctx.npcMaterialReal.needsUpdate=true}
 for(const o of ctx.people)o.rig.traverse(m=>{if(m.isMesh&&(m.material===ctx.npcMaterial||m.material===ctx.npcMaterialReal))m.material=R?ctx.npcMaterialReal:ctx.npcMaterial})
 if(ctx.player.leather){
  const lm=ctx.player.leather,lc=ctx.currentOutfit===0?(R?0x7d7276:(ctx.OUTFITS[0]?.jacket??0x292837)):(ctx.OUTFITS[ctx.currentOutfit]?.jacket??0x292837)
  if(R){lm.map=realTex.leather;lm.bumpMap=realTex.leather;lm.bumpScale=.004;lm.color.setHex(lc);lm.shininess=24}
  else{lm.map=null;lm.bumpMap=ctx.grainMap;lm.bumpScale=.0006;lm.color.setHex(lc);lm.shininess=17}
  lm.needsUpdate=true
 }
 scene.environment=R?ctx.realEnv:null
 if(!lookCredit){lookCredit=document.createElement('div');lookCredit.style.cssText='margin-top:-22px;font-size:12px;color:#9d9a91;letter-spacing:.03em';$('menu').appendChild(lookCredit)}
 lookCredit.textContent=R?REAL_CREDIT:''
 if(R&&!ctx.realEnv)realEnvFromSky()
}
function setRealistic(on){
 ctx.realistic=!!on
 markActive('.lookOpt[data-look]','look',ctx.realistic?'1':'0')
 ctx.refreshCarModels()
 applyLook()
 writeStore('ruhrcity-look',ctx.realistic?'real':'old')
}
document.querySelectorAll('.lookOpt[data-look]').forEach(b=>b.onclick=()=>setRealistic(b.dataset.look==='1'))
function lightSetup(){
 scene.traverse(m=>{
  if(!m.isMesh||m===ctx.sky||m===ctx.road||m===ctx.paving||m.geometry===ctx.plane||m.material.transparent||m.material.isMeshBasicMaterial)return
  m.castShadow=true;m.receiveShadow=true
 })
 ctx.player.rig.traverse(m=>{if(m.isMesh&&!m.material.isMeshBasicMaterial)m.receiveShadow=true})
 // Fussgaenger haben eigene Kontaktschatten; keine Shadowmap-Draws fuer ihre vielen Teile.
 for(const o of ctx.people)o.body.traverse(m=>{if(m.isMesh)m.castShadow=false})
 chooseGraphics(ctx.quality)
}
function updateMirrors(){
 camera.getWorldDirection(viewDir)
 ctx.mirror.position.copy(camera.position);ctx.mirror.position.y=-camera.position.y
 viewDir.y*=-1
 ctx.mirror.up.set(0,-1,0)
 ctx.mirror.lookAt(flipPoint.copy(ctx.mirror.position).add(viewDir))
 ctx.mirror.projectionMatrix.copy(camera.projectionMatrix)
 ctx.mirror.updateMatrixWorld()
 ctx.mirrorMatrix.multiplyMatrices(ctx.mirror.projectionMatrix,ctx.mirror.matrixWorldInverse)
 ctx.road.visible=ctx.paving.visible=false
 renderer.setRenderTarget(ctx.reflectTarget)
 renderer.render(scene,ctx.mirror)
 renderer.setRenderTarget(null)
 ctx.road.visible=ctx.paving.visible=true
}
function updateCarLOD(){
 const cx=camera.position.x,cz=camera.position.z
 // Sichtweite folgt dem Nebel: im realistischen Look (duennerer Nebel) bleiben Chunks laenger sichtbar.
 const cut=clamp(1.65/(scene.fog&&scene.fog.density?scene.fog.density:.0124),130,200)
 for(const g of ctx.batchGroups){
  if(g.userData.cx===undefined)continue
  const dx=Math.max(0,Math.abs(g.userData.cx-cx)-(g.userData.hx||20)),dz=Math.max(0,Math.abs(g.userData.cz-cz)-(g.userData.hz||20))
  g.visible=dx*dx+dz*dz<cut*cut
 }
 for(const c of ctx.cars){
  if(!c.model)continue
  const d=Math.hypot(c.x-cx,c.z-cz),near=d<20,mid=d<85
  c.model.visible=mid
  if(c.interior)for(const m of c.interior)m.visible=near
  if(c.decals)for(const m of c.decals)m.visible=d<45
  if(c.shadowMesh)c.shadowMesh.visible=d<70
  // Autos nutzen den Kontaktschatten; die Shadowmap bleibt für Gebaeude/Props frei.
  if(mid)c.model.traverse(m=>{if(m.isMesh)m.castShadow=false})
 }
}
function drawScene(dt){
 if(shake>.004){
  camera.position.y+=Math.sin(ctx.time*81)*shake*.088
  camera.rotation.z+=Math.cos(ctx.time*62)*shake*.018
  camera.updateMatrixWorld()
  shake*=Math.exp(-dt*7)
 }
 if(!renderer.shadowMap){renderer.render(scene,camera);return}
 // Das Schattenraster folgt dem Spieler in diskreten Schritten.
 let x=Math.round(ctx.p.x/4)*4,z=Math.round(ctx.p.z/4)*4
 if(x!==prevPX||z!==prevPZ){
  ctx.sun.target.position.set(x,0,z);ctx.sun.position.copy(ctx.sunDir).multiplyScalar(84).add(ctx.sun.target.position)
  prevPX=x;prevPZ=z;shadowStamp=-1
 }
 if(ctx.time-shadowStamp>=1/(ctx.frameAvg>34?2.5:[5,12,20][ctx.quality])){
  renderer.shadowMap.needsUpdate=true;shadowStamp=ctx.time
 }
 if(ctx.quality&&ctx.mirrorAuto&&ctx.time-reflectionStamp>1/(ctx.quality===2?16:10)){
  updateMirrors();reflectionStamp=ctx.time
 }
 renderer.render(scene,camera)
}
  Object.defineProperties(ctx, {
    "applyLook": { configurable: true, enumerable: true, get: () => applyLook, set: v => { applyLook = v } },
    "chooseGraphics": { configurable: true, enumerable: true, get: () => chooseGraphics, set: v => { chooseGraphics = v } },
    "drawScene": { configurable: true, enumerable: true, get: () => drawScene, set: v => { drawScene = v } },
    "flipPoint": { configurable: true, enumerable: true, get: () => flipPoint, set: v => { flipPoint = v } },
    "frameId": { configurable: true, enumerable: true, get: () => frameId, set: v => { frameId = v } },
    "lightSetup": { configurable: true, enumerable: true, get: () => lightSetup, set: v => { lightSetup = v } },
    "lookCredit": { configurable: true, enumerable: true, get: () => lookCredit, set: v => { lookCredit = v } },
    "presets": { configurable: true, enumerable: true, get: () => presets, set: v => { presets = v } },
    "prevPX": { configurable: true, enumerable: true, get: () => prevPX, set: v => { prevPX = v } },
    "prevPZ": { configurable: true, enumerable: true, get: () => prevPZ, set: v => { prevPZ = v } },
    "realEnvFromSky": { configurable: true, enumerable: true, get: () => realEnvFromSky, set: v => { realEnvFromSky = v } },
    "reflectionStamp": { configurable: true, enumerable: true, get: () => reflectionStamp, set: v => { reflectionStamp = v } },
    "setRealistic": { configurable: true, enumerable: true, get: () => setRealistic, set: v => { setRealistic = v } },
    "shadowStamp": { configurable: true, enumerable: true, get: () => shadowStamp, set: v => { shadowStamp = v } },
    "shake": { configurable: true, enumerable: true, get: () => shake, set: v => { shake = v } },
    "shakeVec": { configurable: true, enumerable: true, get: () => shakeVec, set: v => { shakeVec = v } },
    "sizeMirror": { configurable: true, enumerable: true, get: () => sizeMirror, set: v => { sizeMirror = v } },
    "updateCarLOD": { configurable: true, enumerable: true, get: () => updateCarLOD, set: v => { updateCarLOD = v } },
    "updateMirrors": { configurable: true, enumerable: true, get: () => updateMirrors, set: v => { updateMirrors = v } },
    "viewDir": { configurable: true, enumerable: true, get: () => viewDir, set: v => { viewDir = v } },
  })
}
