// missions: aus dem frueheren Monolith extrahiert. Spielzustand kommt ueber ctx.
import { clamp, renderer, V, T, scene, PI } from '../render/core.js'
import { rnd, pick } from '../core/rng.js'
import { $ } from '../ui/dom.js'

export function install(ctx) {

// ===================== MISSIONEN =====================
const MS_MAX_ACTIVE=3
const MISSIONS={active:[],offers:[],done:0,earned:0,seq:0}
let missionsOpen=false
const missionBeacons=[]
const MS_COL={goal:0xffcb32,pick:0x5fd7ff,drop:0xffb347,area:0xff5a4a}
const MS_TGT_TYPES=['kill','head','ko','hitrun','scare','burn','findnpc','tail']
const MS_ALL_TYPES=['kill','head','ko','hitrun','scare','burn','findnpc','tail','stealcar','taxi','package','find','collect','extort','kfc','losecops','ambush','repair','cp','speed','drift','outfit']
const msFmt=s=>{s=Math.max(0,Math.ceil(s));return Math.floor(s/60)+':'+String(Math.floor(s%60)).padStart(2,'0')}
function msTypeLabel(type){
 if(['kill','head','ko','hitrun','burn'].includes(type))return 'Tötungsdelikt'
 if(type==='scare'||type==='extort')return 'Einschüchtern'
 if(type==='tail')return 'Beschattung'
 if(type==='stealcar')return 'Diebstahl'
 if(type==='taxi'||type==='package'||type==='kfc')return 'Transport'
 if(type==='find'||type==='findnpc'||type==='collect')return 'Suche'
 if(type==='losecops'||type==='ambush')return 'Fahndung'
 if(type==='repair')return 'Werkstatt'
 if(type==='cp'||type==='speed'||type==='drift')return 'Fahrt'
 if(type==='outfit')return 'Tarnung'
 return 'Auftrag'
}
// Ortsname wie auf dem Minimap-HUD
function msPlaceName(x,z){
 for(const r of ctx.CUSTOM_ROOMS)if(x>r.x1&&x<r.x2&&z>r.z1&&z<r.z2)return r.name
 for(const b of ctx.shops)if(Math.abs(x-b.X)<5.9&&Math.abs(z-b.Z)<5.9)return b.shopName
 const si=((Math.round(x/38)%5)+5)%5,sj=((Math.round(z/38)%5)+5)%5
 return Math.abs(x-38*Math.round(x/38))<Math.abs(z-38*Math.round(z/38))?['Hafenstrasse','Ringstrasse','Zechenstrasse','Bahnhofstrasse','Stahlstrasse'][si]:['Hafenweg','Nordring','Marktstrasse','Südwall','Parkweg'][sj]
}
function msStreetPoint(minD,maxD,from,spots){
 const base=from||ctx.p
 for(let t=0;t<90;t++){
  const k=pick([-3,-2,-1,0,1,2,3]),along=Math.round((rnd()*2-1)*126),axis=rnd()<.5,off=(rnd()-.5)*3
  const x=axis?38*k+off:along,z=axis?along:38*k+off
  if(Math.abs(x)>140||Math.abs(z)>140)continue
  const d=Math.hypot(x-base.x,z-base.z)
  if(d<minD||d>maxD)continue
  if(spots&&spots.some(s=>Math.hypot(s.x-x,s.z-z)<28))continue
  if(ctx.blocked(x,z,.9,1.9))continue
  return {x,z}
 }
 return {x:clamp(base.x+38*Math.round((rnd()-.5)*2),-132,132),z:clamp(base.z+38*Math.round((rnd()-.5)*2),-132,132)}
}
// --- Zielpersonen & Foto ---
function msPickTarget(){
 const cand=[]
 for(const o of ctx.people){
  if(o.isCop||o.dead||o.down||o.crash||o.crawl||o.burning||o.inVehicle||o.msUse||o.insideShop||o.walkTo||o.calling||o.fight||o.carTask||o.panic>.1)continue
  if(!o.name||!o.look)continue
  const q=o.body.position,d=Math.hypot(q.x-ctx.p.x,q.z-ctx.p.z)
  if(d<10||d>70)continue
  if(Math.abs(q.y-ctx.p.y)>1.5)continue
  cand.push(o)
 }
 if(!cand.length)return null
 return pick(cand)
}
// Echtfoto der Figur: kurze Renderaufnahme mit einer eigenen Kamera vor der Person.
function msPhoto(o){
 const oldT=renderer.getRenderTarget()
 const wasVis=o.body.visible
 try{
  const w=176,h=220
  const q=o.body.position,gy=ctx.ground(q.x,q.z)
  o.body.visible=true;o.rig.updateWorldMatrix(true,true)
  const ry=o.body.rotation.y,fx=-Math.sin(ry),fz=-Math.cos(ry)
  const eye=V(q.x,gy+1.35,q.z)
  let pickd=null
  for(const off of [0,PI*.32,-PI*.32,PI*.6,-PI*.6,PI*.9,-PI*.9,PI]){
   const dx=fx*Math.cos(off)-fz*Math.sin(off),dz=fx*Math.sin(off)+fz*Math.cos(off)
   const free=ctx.clearPath(eye,V(dx,0,dz),2.1,.1)
   const cand={dx,dz,free,dist:Math.max(.8,Math.min(1.95,free-.08))}
   if(!pickd||cand.free>pickd.free)pickd=cand
   if(free>=2.0)break
  }
  const cam=new T.PerspectiveCamera(31,w/h,.05,30)
  cam.position.set(q.x+pickd.dx*pickd.dist,gy+1.52,q.z+pickd.dz*pickd.dist)
  cam.lookAt(q.x,gy+1.4,q.z)
  const rt=new T.WebGLRenderTarget(w,h)
  try{rt.texture.colorSpace=T.SRGBColorSpace}catch{}
  const cc=renderer.getClearColor(new T.Color()),ca=renderer.getClearAlpha()
  renderer.setRenderTarget(rt);renderer.setClearColor(0x252d3a,1);renderer.clear()
  renderer.render(scene,cam)
  const buf=new Uint8Array(w*h*4);renderer.readRenderTargetPixels(rt,0,0,w,h,buf)
  renderer.setRenderTarget(oldT);renderer.setClearColor(cc,ca)
  rt.dispose()
  const cv=document.createElement('canvas');cv.width=w;cv.height=h
  const g2=cv.getContext('2d'),img=g2.createImageData(w,h)
  for(let y=0;y<h;y++){
   const sy=h-1-y
   for(let x=0;x<w;x++){const si=(sy*w+x)*4,di=(y*w+x)*4;img.data[di]=buf[si];img.data[di+1]=buf[si+1];img.data[di+2]=buf[si+2];img.data[di+3]=255}
  }
  g2.putImageData(img,0,0)
  const g=g2.createRadialGradient(w/2,h*.44,h*.22,w/2,h/2,h*.78)
  g.addColorStop(0,'rgba(0,0,0,0)');g.addColorStop(1,'rgba(6,8,14,.6)')
  g2.fillStyle=g;g2.fillRect(0,0,w,h)
  return cv.toDataURL('image/jpeg',.86)
 }catch(e){console.warn('Foto fehlgeschlagen',e)}
 try{o.body.visible=wasVis}catch{}
 try{renderer.setRenderTarget(oldT)}catch{}
 return null
}
// --- Fahrzeuge, Schläger, Laden für Aufträge ---
function msPickStealCar(){
 const out=[]
 for(const c of ctx.cars){
  if(c===ctx.driving||c.police||c.tow||c.wreck||c.aiTraffic||c._scrapped||c.towed||c.msCar||!c.model)continue
  const d=Math.hypot(c.x-ctx.p.x,c.z-ctx.p.z)
  if(d<15||d>100)continue
  out.push(c)
 }
 if(!out.length)return null
 const c=pick(out);c.msCar=true
 return c
}
function msPickRepairCar(){
 const out=[]
 for(const c of ctx.cars){
  if(c===ctx.driving||c.police||c.tow||c.wreck||c.aiTraffic||c._scrapped||c.towed||c.msCar||!c.model)continue
  const d=Math.hypot(c.x-ctx.p.x,c.z-ctx.p.z)
  if(d<25||d>100)continue
  out.push(c)
 }
 if(!out.length)return null
 const c=pick(out);c.msCar=true
 return c
}
function msThugCandidates(){
 const c=[]
 for(const o of ctx.people){
  if(o.isCop||o.netDoll||o.dead||o.down||o.crash||o.crawl||o.burning||o.inVehicle||o.insideShop||o.fight||o.calling||o.carTask||o.msUse||!o.limbHome)continue
  const q=o.body.position,d=Math.hypot(q.x-ctx.p.x,q.z-ctx.p.z)
  if(d<7||d>55)continue
  c.push(o)
 }
 c.sort((a,b)=>Math.hypot(a.body.position.x-ctx.p.x,a.body.position.z-ctx.p.z)-Math.hypot(b.body.position.x-ctx.p.x,b.body.position.z-ctx.p.z))
 return c
}
function msPickThugs(n){
 const c=msThugCandidates()
 if(c.length<n)return []
 const out=c.slice(0,n)
 out.forEach((o,i)=>{
  const ang=ctx.yaw+(i?-.5:.5)
  const s=ctx.separate(ctx.p.x-Math.sin(ang)*8,ctx.p.z-Math.cos(ang)*8,.4,1.9)
  o.body.position.set(s[0],ctx.ground(s[0],s[1]),s[1])
  o.rig.position.set(0,0,0);o.rig.rotation.set(0,0,0);o.down=0;o.crash=null;o.crawl=null
  o.insideShop=null;o.exitPath=null;o.walkTo=null;o.panic=0;o.boxHp=100
  o.weapon=null;if(o.weaponGroup)o.weaponGroup.visible=false
  ctx.startNpcFight(o)
  if(o.fight){o.fight.patience=42;o.fight.threatT=0}
 })
 return out
}
// --- Aufträge bauen ---
function msTargetData(o){
 const t=msPickTarget();if(!t)return null
 t.msUse=true;o.target=t;o.name=t.name
 const q=t.body.position;o.lastSeen={x:q.x,z:q.z};o.place=msPlaceName(q.x,q.z);o.photo=msPhoto(t)
 return t
}
function msBuildOffer(type){
 const o={type,reward:0,title:'',desc:'',short:''}
 switch(type){
  case 'kill':{if(!msTargetData(o))return null;o.title='Auftragsmord';o.reward=380+Math.floor(rnd()*140);o.short='Finde und töte '+o.name;o.desc='Ein Auftraggeber will '+o.name+' tot sehen. Du hast nur ein Foto und den letzten bekannten Aufenthaltsort. Finde die Person und töte sie.';break}
  case 'head':{if(!msTargetData(o))return null;o.title='Kopfgeld: Kopfschuss';o.reward=520+Math.floor(rnd()*140);o.short='Erledige '+o.name+' mit einem Kopfschuss';o.desc=o.name+' muss durch einen Schuss in den Kopf sterben. Ein anderer Treffer zählt nicht.';break}
  case 'ko':{if(!msTargetData(o))return null;o.title='Abrechnung';o.reward=210+Math.floor(rnd()*70);o.short='Schlag '+o.name+' K.O.';o.desc='Schlag '+o.name+' mit den Fäusten K.O. – aber töte die Person nicht, sonst ist der Auftrag geplatzt.';break}
  case 'hitrun':{if(!msTargetData(o))return null;o.title='Unfall';o.reward=300+Math.floor(rnd()*80);o.short='Fahr '+o.name+' mit dem Auto an';o.desc='Fahr '+o.name+' mit einem Fahrzeug an. Ein kräftiger Unfall reicht dem Auftraggeber.';break}
  case 'scare':{if(!msTargetData(o))return null;o.title='Einschüchtern';o.reward=160+Math.floor(rnd()*60);o.short='Versetze '+o.name+' in Panik';o.desc='Mach '+o.name+' Angst: Schieß in die Nähe, zieh die Waffe oder schlag die Person nieder, bis sie flieht.';break}
  case 'burn':{if(!msTargetData(o))return null;o.title='Brandanschlag';o.reward=260+Math.floor(rnd()*70);o.short='Zünde '+o.name+' an';o.desc='Zünde '+o.name+' mit einer geworfenen Zigarette an: Zigarette wählen (E oder Mausrad), mit Rechtsklick werfen und treffen.';break}
  case 'findnpc':{if(!msTargetData(o))return null;o.title='Personensuche';o.reward=130+Math.floor(rnd()*50);o.short='Finde '+o.name+' und sprich mit der Person';o.desc='Ein Angehöriger sucht '+o.name+'. Finde die Person anhand des Fotos und des letzten Aufenthaltsorts und sprich sie an (F in der Nähe).';break}
  case 'tail':{if(!msTargetData(o))return null;o.title='Beschatten';o.reward=280+Math.floor(rnd()*70);o.short='Folge '+o.name+' unauffällig (16 s)';o.desc='Beschatte '+o.name+': Bleib 16 Sekunden lang im Abstand von 4 bis 18 Metern. Komm nicht zu nah heran und lass dich nicht erwischen.';break}
  case 'stealcar':{const c=msPickStealCar();if(!c)return null;o.title='Autoklau';o.reward=300+Math.floor(rnd()*130);o.car=c;o.drop=msStreetPoint(95,235,c);const tn=ctx.TYPE_NAMES[c.type]||'Wagen';o.short='Klau das markierte Fahrzeug ('+ctx.colorName(c.carPaint)+' '+tn+') und bring es zur Übergabe';o.desc='Am markierten Ort steht ein Fahrzeug ('+ctx.colorName(c.carPaint)+' '+tn+'). Klau es und fahr es mit dem Auto zur Übergabe.';break}
  case 'taxi':{o.pick=msStreetPoint(55,150);o.drop=msStreetPoint(70,190,o.pick);o.title='Fahrgast';o.reward=230+Math.floor(rnd()*70);o.short='Hol den Fahrgast ab und bring ihn zum Ziel';o.desc='Ein Fahrgast wartet am markierten Ort. Hol ihn ab und fahr ihn mit dem Auto zum Ziel (du musst dort im Auto sitzen).';break}
  case 'package':{o.pick=msStreetPoint(40,130);o.drop=msStreetPoint(90,230,o.pick);o.title='Paketlieferung';o.reward=200+Math.floor(rnd()*60);o.short='Hol das Paket ab und liefere es aus';o.desc='Hol das Paket am markierten Ort ab und bring es zum Empfänger.';break}
  case 'find':{const ax=38*pick([-3,-2,-1,0,1,2,3]),az=38*pick([-3,-2,-1,0,1,2,3]);const a=rnd()*PI*2,rr=4+rnd()*7;let sx=ax+Math.cos(a)*rr,sz=az+Math.sin(a)*rr;if(ctx.blocked(sx,sz,.5,1.9)){sx=ax;sz=az}o.area={x:ax,z:az,r:16};o.spot={x:sx,z:sz};o.title='Verstecktes Geld';o.reward=170+Math.floor(rnd()*60);o.short='Finde das Versteck im markierten Gebiet';o.desc='Ein Tipp führt zu einem Versteck im markierten Suchgebiet (Karte: M). Geh nah an die Stelle heran, um das Geld zu finden.';break}
  case 'collect':{const spots=[];let prev={x:ctx.p.x,z:ctx.p.z};for(let i=0;i<3;i++){const sp=msStreetPoint(i?45:50,i?150:130,prev,spots);spots.push(sp);prev=sp}o.spots=spots;o.title='Beweise sichern';o.reward=320+Math.floor(rnd()*80);o.short='Sammle 3 Beweise und bring sie zum Treffpunkt';o.desc='Sichere drei Beweise an den markierten Orten und bring sie danach zum Treffpunkt (dein Standort beim Annehmen).';break}
  case 'extort':{const b=pick(ctx.shops),d=b.doors[0];o.shop={name:b.shopName};o.mx=d.x+d.nx*1.7;o.mz=d.z+d.nz*1.7;o.title='Schutzgeld';o.reward=130+Math.floor(rnd()*70);o.short='Kassiere Schutzgeld bei „'+b.shopName+'"';o.desc='Der Laden „'+b.shopName+'" zahlt nicht. Geh zur markierten Tür und fordere das Schutzgeld (F).';break}
  case 'kfc':{o.drop=msStreetPoint(70,200);o.title='Essenslieferung';o.reward=130+Math.floor(rnd()*60);o.short='Bring einen KFC-Bucket zur markierten Adresse';o.desc='Kauf beim KFC einen Bucket (5 $) und liefere ihn an die markierte Adresse.';break}
  case 'losecops':{o.title='Fahndung abschütteln';o.reward=360+Math.floor(rnd()*80);o.short='Lass die Fahndung abklingen – ohne Verhaftung';o.desc='Der Auftraggeber will Aufsehen: Die Polizei wird auf dich aufmerksam. Lass die Fahndung abklingen, ohne erwischt zu werden.';break}
  case 'ambush':{o.title='Hinterhalt';o.reward=300+Math.floor(rnd()*70);o.short='Überlebe 30 Sekunden gegen zwei Schläger';o.desc='Zwei Schläger haben es auf dich abgesehen. Wehr dich mit den Fäusten und überlebe 30 Sekunden (oder strecke beide nieder).';break}
  case 'repair':{const c=msPickRepairCar();if(!c)return null;o.car=c;const tn=ctx.TYPE_NAMES[c.type]||'Wagen';o.title='Werkstatt';o.reward=220+Math.floor(rnd()*60);o.short='Bring das beschädigte Fahrzeug ('+ctx.colorName(c.carPaint)+' '+tn+') zur Werkstatt';o.desc='Am markierten Ort steht ein beschädigtes Fahrzeug ('+ctx.colorName(c.carPaint)+' '+tn+'). Bring es zur Werkstatt und lass es reparieren (Rechnung: 35 $).';break}
  case 'cp':{const cps=[];let prev={x:ctx.p.x,z:ctx.p.z};for(let i=0;i<4;i++){const sp=msStreetPoint(i?45:60,i?130:150,prev,cps);cps.push(sp);prev=sp}o.cps=cps;o.title='Stadtrundfahrt';o.reward=280+Math.floor(rnd()*70);o.short='Fahr die 4 Checkpoints der Reihe nach an';o.desc='Fahr die vier markierten Checkpoints in der vorgegebenen Reihenfolge an – zu Fuß oder mit dem Auto.';break}
  case 'speed':{o.title='Raserei';o.reward=160+Math.floor(rnd()*60);o.short='Fahr 3 Sekunden schneller als 70 km/h';o.desc='Schnapp dir ein Auto und fahr 3 Sekunden am Stück schneller als 70 km/h.';break}
  case 'drift':{o.title='Driftkönig';o.reward=190+Math.floor(rnd()*60);o.short='Drifte insgesamt 5 Sekunden';o.desc='Drifte mit einem Auto insgesamt 5 Sekunden (z. B. mit der Handbremse um Kurven).';break}
  case 'outfit':{o.title='Untertauchen';o.reward=110+Math.floor(rnd()*50);o.short='Ändere im Kleidershop dein Aussehen';o.desc='Die Polizei sucht dich. Ändere beim Kleidershop (Friseur, dort B drücken) dein Outfit oder deine Frisur.';break}
  default:return null
 }
 return o
}
function msMakeOffer(){
 for(let tries=0;tries<18;tries++){
  const used=new Set([...MISSIONS.active,...MISSIONS.offers].map(x=>x.type))
  const pool=MS_ALL_TYPES.filter(t=>!used.has(t))
  const o=msBuildOffer(pick(pool.length?pool:MS_ALL_TYPES))
  if(o){o._oid=++ctx.msOfferSeq;return o}
 }
 return null
}
function refreshOffers(){
 for(let i=MISSIONS.offers.length-1;i>=0;i--){const o=MISSIONS.offers[i];if(o.target&&o.target.dead){o.target.msUse=false;MISSIONS.offers.splice(i,1)}}
 let guard=0
 while(MISSIONS.offers.length<3&&guard++<6){const o=msMakeOffer();if(!o)break;MISSIONS.offers.push(o)}
}
// --- Start, Ende, Aufgabenlogik ---
function msInitMission(m){
 m.markers=[]
 switch(m.type){
  case 'stealcar':m.markers=[{get:()=>[m.car.x,m.car.z],label:'Auto',color:MS_COL.pick},{x:m.drop.x,z:m.drop.z,label:'Übergabe',color:MS_COL.drop}];m.failAt=ctx.time+240;break
  case 'taxi':m.markers=[{x:m.pick.x,z:m.pick.z,label:'Fahrgast',color:MS_COL.pick}];break
  case 'package':m.markers=[{x:m.pick.x,z:m.pick.z,label:'Paket',color:MS_COL.pick}];break
  case 'collect':m.markers=m.spots.map((s,i)=>({get:()=>[s.x,s.z],label:'Beweis '+(i+1),color:MS_COL.pick}));m.back={x:ctx.p.x,z:ctx.p.z};m.failAt=ctx.time+230;break
  case 'extort':m.markers=[{x:m.mx,z:m.mz,label:'Schutzgeld',color:MS_COL.goal}];break
  case 'kfc':m.markers=[{x:m.drop.x,z:m.drop.z,label:'Adresse',color:MS_COL.drop}];break
  case 'repair':{m.markers=[{get:()=>[m.car.x,m.car.z],label:'Auto',color:MS_COL.pick},{x:ctx.WORKSHOP.serviceBay.x,z:ctx.WORKSHOP.serviceBay.z,label:'Werkstatt',color:MS_COL.drop}];const c=m.car;c.damage=Math.max(c.damage||0,2);try{ctx.dentCar(c,V(c.x+(rnd()-.5)*1.4,.85,c.z+(rnd()-.5)*2.0),6)}catch(e){}break}
  case 'cp':m.cpI=0;m.markers=[{x:m.cps[0].x,z:m.cps[0].z,label:'Checkpoint 1',color:MS_COL.goal}];m.failAt=ctx.time+200;break
  case 'outfit':{m.startOutfit=ctx.currentOutfit;m.startHair=ctx.currentHair;m.mpStart={};m.mpStart.host=[ctx.currentOutfit,ctx.currentHair];for(const r of ctx.mpRemotes.values())m.mpStart[r.id]=[r.ap.o,r.ap.h];break}
  case 'ambush':{const th=msPickThugs(2);if(th.length<2){ctx.msg('Keine zwei Schläger in der Nähe – versuch es woanders.');return false}m.attackers=th;m.endAt=ctx.time+30;break}
  case 'losecops':{if(!ctx.policeMode)ctx.setPoliceMode(true);ctx.alertPolice(6,'Auftrag: Fahndung provozieren',ctx.p.x,ctx.p.z);m.escaped=false;break}
  case 'tail':m.tail=0;m.close=0;break
  case 'speed':case 'drift':m.acc=0;break
 }
 return true
}
function msAccept(offer){
 if(msIsGuest()){
  if(!offer||offer._oid===undefined)return false
  if(MISSIONS.active.length>=MS_MAX_ACTIVE||offer.blocked)return false
  ctx.mpSendAct({a:'msAccept',id:offer._oid});return true
 }
 if(!offer||MISSIONS.active.length>=MS_MAX_ACTIVE)return false
 if(!MISSIONS.offers.includes(offer))return false
 const m=Object.assign({},offer)
 m.id=++MISSIONS.seq;m.state='active'
 if(!msInitMission(m))return false
 const i=MISSIONS.offers.indexOf(offer);if(i>=0)MISSIONS.offers.splice(i,1)
 MISSIONS.active.push(m)
 msSyncMarkers(m)
 refreshOffers()
 ctx.msg('Auftrag angenommen: '+m.title);ctx.beep(620,.07);ctx.beep(880,.1,.07)
 return true
}
function msCleanup(m){
 if(m.target){m.target.msUse=false;m.target=null}
 if(m.car){m.car.msCar=false;m.car=null}
 for(const a of m.attackers||[])if(a.fight){a.fight.patience=8.5;a.boxHp=100}
 for(let i=missionBeacons.length-1;i>=0;i--)if(missionBeacons[i].mid===m.id){scene.remove(missionBeacons[i].g);missionBeacons.splice(i,1)}
}
function msComplete(m,extra){
 if(!m||m.state!=='active')return
 m.state='done'
 ctx.cash+=m.reward;MISSIONS.done++;MISSIONS.earned+=m.reward
 ctx.updateInventory();msCleanup(m)
 const i=MISSIONS.active.indexOf(m);if(i>=0)MISSIONS.active.splice(i,1)
 ctx.msg('Mission erfüllt: '+m.title+' · +'+m.reward+' $'+(extra?' · '+extra:''))
 ctx.beep(660,.08);ctx.beep(880,.1,.08);ctx.beep(1180,.16,.17)
 if(typeof ctx.mpMsReward==='function')ctx.mpMsReward(m)
}
function msFail(m,reason){
 if(!m||m.state!=='active')return
 m.state='failed'
 msCleanup(m)
 const i=MISSIONS.active.indexOf(m);if(i>=0)MISSIONS.active.splice(i,1)
 ctx.msg('Mission fehlgeschlagen: '+m.title+(reason?' – '+reason:''))
 ctx.beep(330,.14);ctx.beep(220,.2,.12)
}
function msAbandon(m){
 if(msIsGuest()){if(m&&m.id!==undefined)ctx.mpSendAct({a:'msAbandon',id:m.id});return}
 if(!m||m.state!=='active')return
 m.state='failed'
 msCleanup(m);msRemoveBeacons(m)
 const i=MISSIONS.active.indexOf(m);if(i>=0)MISSIONS.active.splice(i,1)
 ctx.msg('Auftrag aufgegeben: '+m.title)
 ctx.renderMissions()
}
function msRemoveBeacons(m){for(let i=missionBeacons.length-1;i>=0;i--)if(missionBeacons[i].mid===m.id){scene.remove(missionBeacons[i].g);missionBeacons.splice(i,1)}}
function msOnBusted(kind){
 for(const m of [...MISSIONS.active]){
  if(m.type==='losecops'||m.type==='ambush')msFail(m,kind==='wasted'?'Angeschossen':'Verhaftet')
 }
}
function msMarkerPos(mk){return mk.get?mk.get():[mk.x,mk.z]}
function msPlayers(){
 const out=[{x:ctx.p.x,z:ctx.p.z,drv:ctx.driving?{x:ctx.driving.x,z:ctx.driving.z,s:ctx.driveSpeed()}:null,host:true,r:null}]
 for(const r of ctx.mpRemotes.values()){
  const v=r.drive
  out.push({x:v&&typeof v.x==='number'?v.x:r.x,z:v&&typeof v.z==='number'?v.z:r.z,drv:v?{x:+v.x||0,z:+v.z||0,s:(+v.s||0)*3.6}:null,host:false,r})
 }
 return out
}
function msStatusText(m){
 if(m._st!==undefined)return m._st
 switch(m.type){
  case 'tail':return 'Beschattung '+Math.round(Math.min(1,(m.tail||0)/16)*100)+' %'
  case 'collect':{const n=m.spots.filter(s=>s.done).length;return n+'/3 Beweise'+(m.allDone?' · zum Treffpunkt':'')}
  case 'cp':return 'Checkpoint '+Math.min(m.cpI+1,m.cps.length)+'/'+m.cps.length
  case 'speed':return Math.round(Math.min(1,(m.acc||0)/3)*100)+' % über 70 km/h'
  case 'drift':return Math.round(Math.min(1,(m.acc||0)/5)*100)+' % gedriftet'
  case 'losecops':return m.escaped?('Fahndung '+ctx.wanted+'★ – lass sie abklingen'):'Fahndung läuft …'
  case 'ambush':return 'Noch '+Math.max(0,Math.ceil(m.endAt-ctx.time))+' s durchhalten'
  case 'taxi':return m.picked?'Fahrgast an Bord – zum Ziel':'Fahrgast abholen'
  case 'package':return m.picked?'Paket dabei – zum Empfänger':'Paket abholen'
  case 'stealcar':return 'Auto zur Übergabe fahren'
  case 'repair':return 'Reparatur in der Werkstatt (F, 35 $)'
  case 'find':return 'Suchgebiet auf der Karte (M)'
  case 'extort':return 'F an der Ladentür drücken'
  case 'findnpc':return 'F in der Nähe der Person drücken'
  case 'kfc':return ctx.buckets>0?'Bucket liefern':'Bucket beim KFC kaufen (5 $)'
  case 'outfit':return 'Kleidershop (beim Friseur) · B'
  case 'kill':case 'head':case 'ko':case 'hitrun':case 'scare':case 'burn':return 'Zuletzt gesehen: '+(m.place||'?')
  default:return ''
 }
}
function msTickOne(m,dt){
 const t=m.target
 const ps=msPlayers()
 const near=(x,z,rad,mode)=>{for(const q of ps){if(mode==='foot'&&q.drv)continue;if(mode==='drive'&&!q.drv)continue;if(Math.hypot(q.x-x,q.z-z)<rad)return q}return null}
 if(m.failAt&&ctx.time>m.failAt){msFail(m,'Zeit abgelaufen');return}
 switch(m.type){
  case 'kill':if(t&&t.dead)msComplete(m,'Ziel ausgeschaltet');break
  case 'head':
   if(t&&t.dead){if(t.dead==='head')msComplete(m,'Kopfschuss');else msFail(m,'Ziel nicht mit Kopfschuss getötet')}
   break
  case 'ko':
   if(t){
    if(t.dead)msFail(m,'Ziel ist gestorben')
    else if(t.down&&!t.crash)msComplete(m,'Ziel K.O.')
   }
   break
  case 'hitrun':if(t&&t.crash)msComplete(m,'Unfall gebaut');break
  case 'scare':
   if(t&&(t.panic>0.5||t.calling||(t.down&&!t.dead)))msComplete(m,'Respekt verschafft')
   break
  case 'burn':if(t&&t.burning)msComplete(m,'Ziel brennt');break
  case 'findnpc':break
  case 'tail':
   if(t){
    if(t.dead||t.down||t.panic>0.1||t.calling){msFail(m,'Aufgeflogen');break}
    let closeD=false,nearD=false,farD=true
    for(const q of ps){const d=Math.hypot(t.body.position.x-q.x,t.body.position.z-q.z);if(d<2.6)closeD=true;if(d>=4&&d<=18)nearD=true;if(d<=26)farD=false}
    if(closeD){m.close=(m.close||0)+dt;if(m.close>1.1){msFail(m,'Du bist aufgefallen');break}}
    else m.close=Math.max(0,(m.close||0)-dt*.6)
    if(nearD)m.tail=(m.tail||0)+dt
    else if(farD)m.tail=Math.max(0,(m.tail||0)-dt*.5)
    if(m.tail>=16)msComplete(m,'Unbemerkt geblieben')
   }
   break
  case 'stealcar':{
   const c=m.car,taken=c&&c.mpTaken
   if(!c||c._scrapped||c.wreck||(!ctx.cars.includes(c)&&!taken)){msFail(m,'Auto ist weg');break}
   let ok=ctx.driving===c&&Math.hypot(c.x-m.drop.x,c.z-m.drop.z)<5.5
   if(!ok&&taken)for(const q of ps)if(q.r&&q.drv&&q.r.carNet===c.netId&&Math.hypot(q.drv.x-m.drop.x,q.drv.z-m.drop.z)<5.5){ok=true;break}
   if(ok)msComplete(m,'Auto abgeliefert')
   break
  }
  case 'taxi':{
   if(!m.picked){
    if(near(m.pick.x,m.pick.z,3.2,'foot')){m.picked=true;m.failAt=ctx.time+85;m.markers=[{x:m.drop.x,z:m.drop.z,label:'Ziel',color:MS_COL.drop}];msSyncMarkers(m);ctx.msg('Fahrgast eingestiegen – jetzt zum Ziel fahren!');ctx.beep(640,.08)}
   }else if(near(m.drop.x,m.drop.z,5.5,'drive'))msComplete(m,'Fahrgast abgesetzt')
   break
  }
  case 'package':{
   if(!m.picked){
    if(near(m.pick.x,m.pick.z,2.5)){m.picked=true;m.failAt=ctx.time+125;m.markers=[{x:m.drop.x,z:m.drop.z,label:'Abgabe',color:MS_COL.drop}];msSyncMarkers(m);ctx.msg('Paket abgeholt – jetzt ausliefern!');ctx.beep(640,.08)}
   }else if(near(m.drop.x,m.drop.z,2.8))msComplete(m,'Paket zugestellt')
   break
  }
  case 'find':if(near(m.spot.x,m.spot.z,1.9)||near(m.spot.x,m.spot.z,2.8,'drive'))msComplete(m,'Geld gefunden');break
  case 'collect':{
   for(const it of m.spots){
    if(it.done)continue
    if(near(it.x,it.z,2.4)){it.done=true;ctx.beep(720,.07);ctx.msg('Beweis gesichert ('+m.spots.filter(s=>s.done).length+'/3)');msSyncMarkers(m)}
   }
   if(!m.allDone&&m.spots.every(s=>s.done)){
    m.allDone=true;m.markers=[{x:m.back.x,z:m.back.z,label:'Abgabe',color:MS_COL.drop}];msSyncMarkers(m);ctx.msg('Alle Beweise gesichert – jetzt zum Treffpunkt!');ctx.beep(760,.08)
   }else if(m.allDone&&near(m.back.x,m.back.z,2.9))msComplete(m,'Beweise abgeliefert')
   break
  }
  case 'extort':break
  case 'kfc':{
   let done=false
   if(ctx.buckets>0&&Math.hypot(ctx.p.x-m.drop.x,ctx.p.z-m.drop.z)<3.0){ctx.buckets--;ctx.updateInventory();if(!ctx.buckets&&ctx.active===3&&!ctx.fistsMode)ctx.equip(0);done=true}
   else for(const q of ps){if(q.host)continue;const r=q.r;if(r&&r.buckets>0&&Math.hypot(q.x-m.drop.x,q.z-m.drop.z)<3.2){ctx.mpSendRemote(r,{t:'actback',a:'useBucket'});done=true;break}}
   if(done)msComplete(m,'Essen geliefert')
   break
  }
  case 'losecops':{
   if(ctx.bustedState||ctx.jailed){msFail(m,'Erwischt');break}
   const anyW=ps.some(q=>(q.host?ctx.wanted:(q.r&&q.r.wanted))>0)
   if(anyW)m.escaped=true
   if(m.escaped&&!anyW)msComplete(m,'Entkommen')
   break
  }
  case 'ambush':{
   if(ctx.bustedState){msFail(m,'Erwischt');break}
   const alive=(m.attackers||[]).filter(a=>!a.down&&!a.crash)
   if(!alive.length){msComplete(m,'Angreifer abgewehrt');break}
   if(ctx.time>=m.endAt)msComplete(m,'Durchgehalten')
   break
  }
  case 'repair':{
   const c=m.car,taken=c&&c.mpTaken
   if(!c||c._scrapped||(!ctx.cars.includes(c)&&!taken)){msFail(m,'Auto ist weg');break}
   let fixed=(c.damage||0)<=0&&!c.disabled&&!c.tow
   if(!fixed&&taken)for(const q of ps)if(q.r&&q.r.carNet===c.netId&&q.r.carDmg<=0&&!q.r.carDis){fixed=true;break}
   if(fixed)msComplete(m,'Auto repariert')
   break
  }
  case 'cp':{
   const c=m.cps[m.cpI]
   if(!c){msComplete(m);break}
   if(near(c.x,c.z,5.5)){
    m.cpI++;ctx.beep(760,.07)
    if(m.cpI>=m.cps.length)msComplete(m,'Alle Checkpoints erreicht')
    else{const nx=m.cps[m.cpI];ctx.msg('Checkpoint '+m.cpI+'/'+m.cps.length+' erreicht');m.markers=[{x:nx.x,z:nx.z,label:'Checkpoint '+(m.cpI+1),color:MS_COL.goal}];msSyncMarkers(m)}
   }
   break
  }
  case 'speed':if(ps.some(q=>q.drv&&q.drv.s>=70)){m.acc=(m.acc||0)+dt;if(m.acc>=3)msComplete(m,'3 s über 70 km/h')}else m.acc=0;break
  case 'drift':if((ctx.driving&&ctx.isCarDrifting(ctx.driving))||ps.some(q=>q.r&&q.r.drift)){m.acc=(m.acc||0)+dt;if(m.acc>=5)msComplete(m,'Driftprofi')}break
  case 'outfit':{
   const st=m.mpStart||{host:[m.startOutfit,m.startHair]}
   let ch=ctx.currentOutfit!==st.host[0]||ctx.currentHair!==st.host[1]
   if(!ch)for(const r of ctx.mpRemotes.values()){const s=st[r.id];if(s&&(r.ap.o!==s[0]||r.ap.h!==s[1])){ch=true;break}}
   if(ch)msComplete(m,'Neues Aussehen')
   break
  }
 }
}
function missionHint(){
 for(const m of MISSIONS.active){
  if(m.type==='extort'&&!ctx.driving&&m.mx!=null&&Math.hypot(ctx.p.x-m.mx,ctx.p.z-m.mz)<3.2&&ctx.lookingAt(m.mx,m.mz,4.4,.4))return {hint:'F',text:'Schutzgeld fordern (+'+m.reward+' $ Lohn)'}
  if(m.type==='findnpc'&&!ctx.driving){
   if(m.target&&Math.hypot(ctx.p.x-m.target.body.position.x,ctx.p.z-m.target.body.position.z)<3.0&&ctx.lookingAt(m.target.body.position.x,m.target.body.position.z,4.4,.4))return {hint:'F',text:(m.target.name||'Person')+' ansprechen'}
   if(!m.target&&m.tx!=null&&Math.hypot(ctx.p.x-m.tx,ctx.p.z-m.tz)<3.0&&ctx.lookingAt(m.tx,m.tz,4.4,.4))return {hint:'F',text:(m.tname||'Person')+' ansprechen'}
  }
 }
 return null
}
function missionInteract(){
 if(ctx.mpMode&&ctx.mpRole==='guest'){
  for(const m of MISSIONS.active){
   if(m.type==='extort'&&!ctx.driving&&m.mx!=null&&Math.hypot(ctx.p.x-m.mx,ctx.p.z-m.mz)<3.2&&ctx.lookingAt(m.mx,m.mz,4.4,.4)){ctx.mpSendAct({a:'msInteract'});return true}
   if(m.type==='findnpc'&&!ctx.driving&&m.tx!=null&&Math.hypot(ctx.p.x-m.tx,ctx.p.z-m.tz)<3.0&&ctx.lookingAt(m.tx,m.tz,4.4,.4)){ctx.mpSendAct({a:'msInteract'});return true}
  }
  return false
 }
 for(const m of MISSIONS.active){
  if(m.type==='extort'){if(!ctx.driving&&m.mx!=null&&Math.hypot(ctx.p.x-m.mx,ctx.p.z-m.mz)<3.2&&ctx.lookingAt(m.mx,m.mz,4.4,.4)){msComplete(m,'Schutzgeld kassiert');return true}}
  else if(m.type==='findnpc'&&m.target){if(!ctx.driving&&Math.hypot(ctx.p.x-m.target.body.position.x,ctx.p.z-m.target.body.position.z)<3.2&&ctx.lookingAt(m.target.body.position.x,m.target.body.position.z,4.4,.4)){msComplete(m,'Person gefunden');return true}}
 }
 return false
}
function msIsGuest(){return ctx.mpMode&&ctx.mpRole==='guest'}
function msNearName(){
 let best=null,bd=3.4
 for(const o of ctx.people){
  if(o.isCop||o.down||o.crash||!o.name||!o.body.visible)continue
  const q=o.body.position
  if(Math.abs(q.y-ctx.p.y)>1)continue
  const d=Math.hypot(q.x-ctx.p.x,q.z-ctx.p.z)
  if(d<bd){bd=d;best=o}
 }
 if(!best)return ''
 return best.name+(MISSIONS.active.some(m=>m.target===best)?' · Zielperson':'')
}
// --- Leuchtmarker in der Welt ---
function msMakeBeacon(mid,mk){
 const color=mk.color||MS_COL.goal
 const g=new T.Group();const q=msMarkerPos(mk);g.position.set(q[0],0,q[1])
 const beam=new T.Mesh(new T.CylinderGeometry(.075,.075,10,8,1,true),new T.MeshBasicMaterial({color,transparent:true,opacity:.3,depthWrite:false,side:T.DoubleSide}))
 beam.position.y=5;g.add(beam)
 const orb=new T.Mesh(new T.OctahedronGeometry(.3,0),new T.MeshBasicMaterial({color}));orb.position.y=1.6;g.add(orb)
 const ring=new T.Mesh(new T.RingGeometry(.62,.8,22),new T.MeshBasicMaterial({color,transparent:true,opacity:.5,depthWrite:false,side:T.DoubleSide}))
 ring.rotation.x=-PI/2;ring.position.y=.14;g.add(ring)
 const cv=document.createElement('canvas');cv.width=320;cv.height=64
 const tex=new T.CanvasTexture(cv);tex.colorSpace=T.SRGBColorSpace
 const sp=new T.Sprite(new T.SpriteMaterial({map:tex,transparent:true,depthWrite:false,depthTest:false}))
 sp.scale.set(3.4,.68,1);sp.position.y=3.0;sp.renderOrder=11;g.add(sp)
 scene.add(g)
 return {mid,g,beam,orb,ring,cv,ctx:cv.getContext('2d'),tex,sp,mk,key:''}
}
function msSyncMarkers(m){
 msRemoveBeacons(m)
 for(const mk of m.markers||[])missionBeacons.push(msMakeBeacon(m.id,mk))
}
function msTickBeacons(){
 for(const b of missionBeacons){
  const mk=b.mk,q=msMarkerPos(mk)
  b.g.position.x=q[0];b.g.position.z=q[1]
  b.orb.rotation.y=ctx.time*1.7;b.orb.position.y=1.6+Math.sin(ctx.time*2.2+q[0])*.12
  b.ring.scale.setScalar(1+.08*Math.sin(ctx.time*3+q[1]))
  const d=Math.round(Math.hypot(q[0]-ctx.p.x,q[1]-ctx.p.z))
  const key=(mk.label||'')+'|'+d
  if(key===b.key)continue
  b.key=key
  const k=b.ctx,c='#'+(mk.color||MS_COL.goal).toString(16).padStart(6,'0')
  k.clearRect(0,0,320,64)
  k.fillStyle='#0d1016e0';k.beginPath();k.roundRect(4,8,312,48,12);k.fill()
  k.strokeStyle=c;k.lineWidth=3;k.stroke()
  k.fillStyle=c;k.font='bold 24px Arial';k.textAlign='center';k.textBaseline='middle'
  k.fillText(((mk.label||'')+(mk.label?' · ':'')+d+' m').slice(0,22),160,33)
  b.tex.needsUpdate=true
 }
}
// --- HUD, Overlay, Karte ---
let msHudT=-99,msHudSig=''
function msHud(){
 const box=$('missionsHud');if(!box)return
 if(ctx.time-msHudT<.2)return
 msHudT=ctx.time
 let html=''
 for(const m of MISSIONS.active){
  let extra=msStatusText(m)
  let sub2=''
  const rem=msIsGuest()?Math.max(0,m.rem||0):(m.failAt?m.failAt-ctx.time:0)
  if(rem>0)sub2+='<span class="warn">⏱ '+msFmt(rem)+'</span> '
  const mk=(m.markers||[])[0]
  if(mk){const q=msMarkerPos(mk);sub2+=Math.round(Math.hypot(q[0]-ctx.p.x,q[1]-ctx.p.z))+' m'}
  html+='<div class="mhCard"><b>'+m.title+'</b><span>'+m.short+'</span>'+(extra?'<span>'+extra+'</span>':'')+(sub2?'<small>'+sub2+'</small>':'')+'</div>'
 }
 if(!html)html='<div class="mhHint">J · Missionen</div>'
 if(html!==msHudSig){msHudSig=html;box.innerHTML=html}
}
function missionTick(dt){
 msTickBeacons()
 if(!msIsGuest())for(const m of [...MISSIONS.active]){try{msTickOne(m,dt)}catch(e){console.error('mission',e)}}
 msHud()
}
  Object.defineProperties(ctx, {
    "MISSIONS": { configurable: true, enumerable: true, get: () => MISSIONS, set: v => { MISSIONS = v } },
    "MS_ALL_TYPES": { configurable: true, enumerable: true, get: () => MS_ALL_TYPES, set: v => { MS_ALL_TYPES = v } },
    "MS_COL": { configurable: true, enumerable: true, get: () => MS_COL, set: v => { MS_COL = v } },
    "MS_MAX_ACTIVE": { configurable: true, enumerable: true, get: () => MS_MAX_ACTIVE, set: v => { MS_MAX_ACTIVE = v } },
    "MS_TGT_TYPES": { configurable: true, enumerable: true, get: () => MS_TGT_TYPES, set: v => { MS_TGT_TYPES = v } },
    "missionBeacons": { configurable: true, enumerable: true, get: () => missionBeacons, set: v => { missionBeacons = v } },
    "missionHint": { configurable: true, enumerable: true, get: () => missionHint, set: v => { missionHint = v } },
    "missionInteract": { configurable: true, enumerable: true, get: () => missionInteract, set: v => { missionInteract = v } },
    "missionTick": { configurable: true, enumerable: true, get: () => missionTick, set: v => { missionTick = v } },
    "missionsOpen": { configurable: true, enumerable: true, get: () => missionsOpen, set: v => { missionsOpen = v } },
    "msAbandon": { configurable: true, enumerable: true, get: () => msAbandon, set: v => { msAbandon = v } },
    "msAccept": { configurable: true, enumerable: true, get: () => msAccept, set: v => { msAccept = v } },
    "msBuildOffer": { configurable: true, enumerable: true, get: () => msBuildOffer, set: v => { msBuildOffer = v } },
    "msCleanup": { configurable: true, enumerable: true, get: () => msCleanup, set: v => { msCleanup = v } },
    "msComplete": { configurable: true, enumerable: true, get: () => msComplete, set: v => { msComplete = v } },
    "msFail": { configurable: true, enumerable: true, get: () => msFail, set: v => { msFail = v } },
    "msFmt": { configurable: true, enumerable: true, get: () => msFmt, set: v => { msFmt = v } },
    "msHud": { configurable: true, enumerable: true, get: () => msHud, set: v => { msHud = v } },
    "msHudSig": { configurable: true, enumerable: true, get: () => msHudSig, set: v => { msHudSig = v } },
    "msHudT": { configurable: true, enumerable: true, get: () => msHudT, set: v => { msHudT = v } },
    "msInitMission": { configurable: true, enumerable: true, get: () => msInitMission, set: v => { msInitMission = v } },
    "msIsGuest": { configurable: true, enumerable: true, get: () => msIsGuest, set: v => { msIsGuest = v } },
    "msMakeBeacon": { configurable: true, enumerable: true, get: () => msMakeBeacon, set: v => { msMakeBeacon = v } },
    "msMakeOffer": { configurable: true, enumerable: true, get: () => msMakeOffer, set: v => { msMakeOffer = v } },
    "msMarkerPos": { configurable: true, enumerable: true, get: () => msMarkerPos, set: v => { msMarkerPos = v } },
    "msNearName": { configurable: true, enumerable: true, get: () => msNearName, set: v => { msNearName = v } },
    "msOnBusted": { configurable: true, enumerable: true, get: () => msOnBusted, set: v => { msOnBusted = v } },
    "msPhoto": { configurable: true, enumerable: true, get: () => msPhoto, set: v => { msPhoto = v } },
    "msPickRepairCar": { configurable: true, enumerable: true, get: () => msPickRepairCar, set: v => { msPickRepairCar = v } },
    "msPickStealCar": { configurable: true, enumerable: true, get: () => msPickStealCar, set: v => { msPickStealCar = v } },
    "msPickTarget": { configurable: true, enumerable: true, get: () => msPickTarget, set: v => { msPickTarget = v } },
    "msPickThugs": { configurable: true, enumerable: true, get: () => msPickThugs, set: v => { msPickThugs = v } },
    "msPlaceName": { configurable: true, enumerable: true, get: () => msPlaceName, set: v => { msPlaceName = v } },
    "msPlayers": { configurable: true, enumerable: true, get: () => msPlayers, set: v => { msPlayers = v } },
    "msRemoveBeacons": { configurable: true, enumerable: true, get: () => msRemoveBeacons, set: v => { msRemoveBeacons = v } },
    "msStatusText": { configurable: true, enumerable: true, get: () => msStatusText, set: v => { msStatusText = v } },
    "msStreetPoint": { configurable: true, enumerable: true, get: () => msStreetPoint, set: v => { msStreetPoint = v } },
    "msSyncMarkers": { configurable: true, enumerable: true, get: () => msSyncMarkers, set: v => { msSyncMarkers = v } },
    "msTargetData": { configurable: true, enumerable: true, get: () => msTargetData, set: v => { msTargetData = v } },
    "msThugCandidates": { configurable: true, enumerable: true, get: () => msThugCandidates, set: v => { msThugCandidates = v } },
    "msTickBeacons": { configurable: true, enumerable: true, get: () => msTickBeacons, set: v => { msTickBeacons = v } },
    "msTickOne": { configurable: true, enumerable: true, get: () => msTickOne, set: v => { msTickOne = v } },
    "msTypeLabel": { configurable: true, enumerable: true, get: () => msTypeLabel, set: v => { msTypeLabel = v } },
    "refreshOffers": { configurable: true, enumerable: true, get: () => refreshOffers, set: v => { refreshOffers = v } },
  })
}
