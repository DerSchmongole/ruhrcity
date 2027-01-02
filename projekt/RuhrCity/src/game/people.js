// people: aus dem frueheren Monolith extrahiert. Spielzustand kommt ueber ctx.
import { T, group, mesh, tube, PI, clamp, cyl, ball, oval, cube, box, leaf, V } from '../render/core.js'
import { rnd, pick, createRng } from '../core/rng.js'
import { $ } from '../ui/dom.js'

export function install(ctx) {

// Die Körperteile sind aus elliptischen Querschnitten aufgebaut. Alle Details
// eines beweglichen Teils teilen sich dieselbe Geometrie und dasselbe Material.
const npcMaterial=new T.MeshLambertMaterial({vertexColors:true})
const npcMaterialReal=new T.MeshStandardMaterial({vertexColors:true,roughness:.84,metalness:.02})
const npcMat=()=>ctx.realistic?npcMaterialReal:npcMaterial
const npcShade=new T.MeshBasicMaterial({color:0x141421,opacity:.27,transparent:true,depthWrite:false})
let npcNetSeq=0
function pedestrian(netSeed){
 const _seed=(netSeed===undefined?(rnd()*4294967296)>>>0:netSeed>>>0);const _rng=createRng(_seed);const _R=()=>_rng.next(),_P=a=>a[Math.floor(_R()*a.length)]
 const body=group(),rig=group(body),torso=group(rig,0,.9,0),head=group(torso,0,.787,-.026)
 const shadow=mesh(body,tube,npcShade,0,.021,0,.61,.004,.48)
 const arms=[],legs=[],forearms=[]
 const trim=(c,f)=>new T.Color(c).multiplyScalar(f)
 const slim=_R()<.46
 const outerRoll=_R(),outer=outerRoll<.33?'jacket':outerRoll<.54?'hoodie':outerRoll<.7?'coat':'shirt'
 const jacket=outer==='jacket',hoodie=outer==='hoodie',short=outer==='shirt',coat=outer==='coat'
 const width=(slim?.89:1.01)+_R()*.14, hip=slim?.105:.101
 const [top,under,pants]=_P([
  [0x426789,0xf6f4e9,0x252c38],[0x944638,0xedd9bc,0x283d58],
  [0x287a74,0xfffcf2,0x252231],[0x343f3c,0xe8b562,0x617491],
  [0xd29941,0x282e37,0x364763],[0xc7a483,0x211c28,0x403b42],
  [0x684967,0xf6e8cd,0x2e2d39],[0x28455c,0x98bdcd,0x978370],
  [0xc75b50,0xf4dbc3,0x30435a],[0xe9dfcc,0x5a3039,0x555b60],
  [0x647044,0x232327,0x242a38],[0x242637,0xc48b7b,0x4c677f],
  [0x3d4f8f,0xf2f0e6,0x1e2129],[0x7a2f4d,0xe9d7bd,0x2e3440],
  [0x1f6b5e,0x33363d,0x22252c],[0xb8b1a2,0x3c2c3f,0x3b4a63]
 ])
 const face=_P([0xf1c4a0,0x935437,0x643824,0xbb7853,0xde9f73,0xeeb38b,0xc18b60,0xf2cfb4,0xd09a72,0x7d4a30,0xa86a45,0xe6b58f])
 const hair=_P([0x39211c,0x211b1a,0x191720,0x473027,0x9b6039,0xba8d55,0x5e3522,0x7b736d,0x0f0e11,0xc9c2b8,0xd8b56e,0x8a3b1f,0x6a2f1c])
 const style=slim?_P(['bob','bun','long','wave','afro','mohawk']):_P(['crop','crop','wave','curl','bald','bald','bald','afro','mohawk'])
 const facial=slim?_P(['none','none','none','mustache']):_P(['none','none','none','stubble','mustache','goatee','full','full'])
 const beard=facial==='full'
 const eyewear=_R()<.26?(_R()<.56?'glasses':'shades'):null,glasses=!!eyewear,shades=eyewear==='shades'
 const bag=_R()<.22
 const hatRoll=_R(),hatStyle=hatRoll<.27?'beanie':hatRoll<.45?'cap':hatRoll<.54?'bucket':null,hat=!!hatStyle
 const hatCol=_P([0x8e2d2e,0x2b3f66,0x1f2026,0x3d5e3a,0xc9a13b,0x5b3a63,0xd9d2c4])
 const shoe=_P([0x212533,0xf0e8d9,0x342422,0x353e4e]),sole=_P([0xe8e4db,0xddcdb7,0x292b31])
 const darkTop=trim(top,.57),seam=trim(pants,.61)
 let pos=[],color=[],index=[],uv=[]
 // Jede Zeile legt Höhe, beide Radien und die Verschiebung in z und x fest.
 function shape(col,rows,n=10){
  const c=new T.Color(col),first=pos.length/3
  for(let j=0;j<rows.length;j++){
   const [y,rx,rz,z=0,x=0]=rows[j]
   for(let i=0;i<n;i++){
    let a=i*PI*2/n
    pos.push(x+rx*Math.sin(a),y,z-rz*Math.cos(a))
    color.push(c.r,c.g,c.b)
    uv.push(i/n*2,y*.9)
    if(j){
     let a=first+(j-1)*n+i,b=first+(j-1)*n+(i+1)%n
     index.push(a,a+n,b,b,a+n,b+n)
    }
   }
  }
  let end=first+n*(rows.length-1)
  for(let i=1;i<n-1;i++)index.push(first,first+i,first+i+1,end,end+i+1,end+i)
 }
 function ell(c,x,y,z,w,h,d,n=8){
  shape(c,[[-1,.05],[-.72,.73],[0,1],[.72,.73],[1,.05]].map(([v,r])=>[y+h*v,w*r,d*r,z,x]),n)
 }
 function finish(part){
  const g=new T.BufferGeometry()
  g.setAttribute('position',new T.Float32BufferAttribute(pos,3))
  g.setAttribute('color',new T.Float32BufferAttribute(color,3))
  g.setAttribute('uv',new T.Float32BufferAttribute(uv,2))
  g.setIndex(index);g.computeVertexNormals()
  part.add(new T.Mesh(g,npcMat()))
  pos=[];color=[];index=[];uv=[]
 }
 // Kopf mit Schläfen, Wangen und Kiefer
 shape(face,[[-.137,.033,.044,-.046],[-.122,.059,.072,-.032],[-.094,.078,.091,-.015],
  [-.034,.095,.108,-.003],[.005,.097,.106],[.05,.098,.111],[.098,.087,.099,.008],
  [.129,.057,.071,.014],[.142,.024,.04,.013]],16)
 shape(face,[[-.055,.012,.009,-.11],[-.047,.021,.014,-.12],[-.036,.018,.02,-.12],
  [-.01,.011,.013,-.109],[.014,.009,.008,-.102]],8)
 const lip=trim(face,.54);lip.g*=.66;lip.b*=.89
 ell(lip,0,-.078,-.107,.032,.005,.005)
 ell(trim(face,.87),0,-.085,-.106,.026,.004,.004)
 for(const s of [-1,1]){
  ell(face,.094*s,-.026,.003,.016,.032,.021)
  ell(trim(face,.66),.105*s,-.024,-.003,.006,.017,.01)
  if(slim)ell(0xefce79,.105*s,-.055,0,.007,.009,.007)
  ell(0xf2e2d0,.04*s,-.007,-.097,.022,.0075,.009)
  ell(0x2b1d18,.039*s,-.007,-.105,.007,.0075,.004)
  ell(trim(hair,.64),.041*s,.012,-.097,.026,.0055,.01)
  if(glasses){
   ell(0x252733,.046*s,-.009,-.114,.042,.026,.009)
   ell(shades?0x11141d:0x414758,.046*s,-.012,-.121,.037,.019,.004)
   ell(0x322b27,.092*s,-.001,-.049,.006,.005,.066)
  }
 }
 if(glasses)ell(0x211d1b,0,-.002,-.117,.019,.004,.004)
 if(beard){
  shape(hair,[[-.153,.038,.05,-.039],[-.138,.065,.076,-.03],[-.111,.078,.095,-.018],[-.09,.081,.093,-.013]],14)
  for(let s of [-1,1]){
   ell(hair,.024*s,-.066,-.108,.023,.009,.008)
   shape(hair,[[-.116,.025,.052,-.049,.055*s],[-.085,.023,.057,-.035,.066*s],
    [-.048,.013,.036,-.017,.084*s],[.042,.011,.019,.005,.091*s]],8)
  }
 }else if(facial==='goatee'){
  ell(hair,0,-.118,-.082,.036,.034,.03)
  ell(hair,0,-.055,-.11,.02,.006,.008)
  for(let s of [-1,1])ell(hair,.028*s,-.058,-.107,.019,.007,.007)
 }else if(facial==='mustache'){
  ell(hair,0,-.057,-.11,.042,.012,.012)
  for(let s of [-1,1])ell(hair,.029*s,-.063,-.106,.017,.007,.007)
 }else if(facial==='stubble'){
  shape(trim(face,.6),[[-.155,.036,.046,-.041],[-.136,.063,.076,-.028],[-.115,.077,.091,-.016]],14)
 }
 if(style==='bald'){
  for(let s of [-1,1])ell(trim(hair,.85),.099*s,.035,.012,.016,.055,.072)
 }else{
  shape(hair,[[.047,.1,.116,0],[.09,.103,.116,.007],[.129,.084,.095,.011],
   [.153,.052,.06,.013],[.161,.018,.024,.007]],14)
  ell(hair,0,.028,.058,.101,.122,.072,12)
  for(let s of [-1,1])ell(hair,.087*s,.055,.008,.02,.067,.065)
  if(style==='bob'||style==='long'){
   let bottom=style==='bob'?-.145:-.278
   shape(hair,[[bottom,.106,.057,.081],[bottom+.041,.12,.074,.074],
    [.029,.114,.081,.057],[.104,.088,.076,.031]],12)
   for(let s of [-1,1])shape(hair,[[bottom+.025,.014,.021,-.045,.11*s],
    [-.083,.028,.057,-.025,.099*s],[.031,.025,.069,-.021,.095*s],[.112,.022,.056,-.008,.062*s]])
  }
  if(style==='bun')ell(hair,0,.114,.114,.074,.076,.069,10)
  if(style==='wave')for(let j=0;j<5;j++)ell(trim(hair,.91+j*.045),j*.031-.059,.117-.022*Math.cos(j),-.062+j*.008,.052,.059,.066)
  if(style==='curl')for(let j=0;j<14;j++)ell(trim(hair,.8+_R()*.4),.079*Math.cos(j*2.4),.093+_R()*.04,.084*Math.sin(j*2.4),.043,.046,.048,6)
  if(style==='afro'){ell(hair,0,.078,.016,.19,.192,.184,12);for(let s of [-1,1])ell(trim(hair,.9),.125*s,.02,.02,.06,.125,.105,8)}
  if(style==='mohawk')shape(trim(hair,.95),[[.015,.028,.1,.025],[.07,.04,.118,.012],[.13,.034,.098,.006],[.172,.02,.045,.002]],8)
 }
 if(hatStyle){
  if(hatStyle==='beanie'){
   shape(trim(hatCol,.66),[[.033,.113,.13],[.068,.12,.134],[.126,.104,.124],[.173,.066,.078],[.187,.014,.02]],12)
   shape(hatCol,[[.034,.119,.138],[.074,.121,.139]],12)
  }else if(hatStyle==='cap'){
   shape(hatCol,[[.038,.114,.126],[.088,.12,.133],[.148,.108,.122],[.18,.074,.088],[.19,.022,.03]],12)
   shape(trim(hatCol,.66),[[.034,.119,.131],[.072,.122,.136]],12)
   ell(trim(hatCol,.8),0,.048,-.164,.088,.019,.1)
   ell(hatCol,0,.194,.008,.024,.016,.024,6)
  }else{
   shape(hatCol,[[.045,.117,.127],[.1,.121,.131],[.158,.102,.112],[.184,.062,.072]],12)
   shape(trim(hatCol,.82),[[.012,.163,.171],[.046,.16,.168]],12)
   shape(trim(hatCol,.66),[[.05,.121,.131],[.074,.122,.133]],12)
  }
 }
 finish(head)
 // Nacken, Oberbekleidung und aufgesetzte Details
 shape(face,[[.55,.087,.072],[.631,.064,.061,-.005],[.718,.059,.059,-.013]])
 shape(top,[[.022,.196*width,.133],[.078,.201*width,.135],[.194,(slim?.157:.184)*width,.12],
  [.34,.196*width,.135,-.01],[.464,.224*width,.146,-.014],[.55,.235*width,.128],
  [.593,.191*width,.104],[.63,.084,.083]],14)
 shape(darkTop,[[.013,.197*width,.132],[.053,.2*width,.137]],14)
 shape(darkTop,[[.602,.14,.105],[.636,.09,.082]],12)
 if(jacket){
  shape(under,[[.016,.062,.016,-.128],[.19,.056,.014,-.117],[.338,.063,.019,-.14],[.46,.071,.022,-.146],
   [.55,.077,.022,-.114],[.619,.05,.016,-.081]],8)
  for(let s of [-1,1]){
   shape(darkTop,[[.029,.008,.008,-.128,s*.062],[.2,.009,.008,-.113,s*.054],
    [.44,.012,.009,-.149,s*.07],[.548,.032,.019,-.108,s*.092],[.638,.02,.016,-.046,s*.089]],6)
   ell(0xc5b6a0,s*.117,.417,-.133,.006,.006,.005,6)
  }
 }else if(hoodie){
  ell(darkTop,0,.523,.111,.179,.131,.099,12)
  ell(top,0,.227,-.111,.139,.079,.026,12)
  for(let s of [-1,1])shape(under,[[.396,.004,.005,-.16,s*.051],[.48,.004,.005,-.158,s*.043],
    [.558,.004,.005,-.124,s*.035],[.613,.004,.005,-.091,s*.036]],5)
 }else if(_R()<.55){
  shape(under,[[.381,.205*width,.144,-.012],[.43,.224*width,.149,-.013]],14)
 }
 if(bag){
  ell(0x393536,0,.339,.176,.176,.224,.113,12)
  ell(0x534b46,0,.274,.246,.142,.123,.082,12)
  for(let s of [-1,1])shape(0x33343a,[[.254,.023,.026,-.066,s*.162*width],
   [.464,.021,.021,-.12,s*.145*width],[.569,.023,.04,-.081,s*.132*width],[.604,.024,.08,.002,s*.126*width]],8)
 }
 finish(torso)
 if(coat){
  shape(top,[[.4,.214,.154,.007],[.55,.208,.149,.005],[.74,.2,.142,.003],[.9,.184,.134]],14)
  shape(darkTop,[[.386,.216,.156,.007],[.42,.216,.156,.007]],14)
 }
 ell(pants,0,.908,.01,.202*width,.127,.14,12);finish(rig)
 for(let s of [-1,1]){
  const arm=group(torso,s*.226*width,.532,0),elbow=group(arm,0,-.303,0)
  const leg=group(rig,hip*s,.9,0),shin=group(leg,0,-.43,0),foot=group(shin,0,-.43,0)
  arms.push(arm);forearms.push(elbow);legs.push({leg,shin,foot})
  // Ärmel, Ellenbogen, Hände und Armbanduhr
  shape(short?face:top,[[-.338,.052,.051],[-.3,.059,.06],[-.21,.066,.074],[-.098,.078,.085],
   [-.009,.08,.084],[.047,.062,.065],[.064,.027,.033]])
  if(short)shape(top,[[-.164,.08,.085],[-.046,.087,.092],[.015,.085,.082],[.056,.058,.056],[.072,.026,.032]])
  finish(arm)
  shape(short?face:top,[[-.273,.045,.044],[-.202,.048,.05],[-.086,.065,.069],[0,.057,.062],[.031,.039,.038]])
  if(!short||s===1)shape(short?0x333641:darkTop,[[-.278,.048,.046],[-.242,.05,.049]])
  shape(face,[[-.396,.021,.03,-.009],[-.374,.032,.045],[-.321,.039,.053],[-.272,.034,.036]])
  ell(face,-s*.023,-.326,-.042,.018,.035,.018)
  finish(elbow)
  // Leichte Verjüngung der Hose, abgesetzte Säume und Sneakers
  const w=slim?.91:1.02
  shape(pants,[[-.464,.067*w,.072],[-.416,.077*w,.08],[-.347,.078*w,.086,-.003],
   [-.19,.092*w,.105],[-.08,.103*w,.12],[.022,.104*w,.114]])
  finish(leg)
  shape(pants,[[-.394,.066*w,.068],[-.31,.063*w,.067],[-.154,.081*w,.087,.011],
   [-.054,.079*w,.085],[.012,.076*w,.078],[.047,.053*w,.056]])
  shape(seam,[[-.405,.067*w,.069],[-.38,.069*w,.073]])
  finish(shin)
  shape(sole,[[-.083,.067,.153,-.067],[-.058,.071,.157,-.065]],12)
  shape(shoe,[[-.058,.069,.154,-.064],[-.029,.069,.151,-.064],[.001,.064,.091,-.015],[.049,.061,.067,.007]],12)
  for(let j=0;j<3;j++)ell(sole,0,.005-j*.01,-.103-j*.018,.036,.004,.005,6)
  finish(foot)
 }
 const limbHome={}
 for(let i=0;i<2;i++){
  limbHome[i?'armR':'armL']={parent:torso,pos:arms[i].position.clone(),quat:arms[i].quaternion.clone()}
  limbHome[i?'legR':'legL']={parent:rig,pos:legs[i].leg.position.clone(),quat:legs[i].leg.quaternion.clone()}
 }
 return {body,rig,torso,head,arms,forearms,legs,shadow,limbHome,phase:_R()*2*PI,gaze:_R()*6,
  look:{skin:face,hair,top,under,pants,outer,style,facial,hat:hatStyle,hatCol,eyewear,bag,slim,shoe,sole},netSeed:_seed,netId:++npcNetSeq}
}

// Standbein und Schwungbein werden über Knie- und Sprunggelenk getrennt
// animiert. In der Standphase läuft der Boden unter dem Fuss exakt mit.
function pedestrianStride(o,step,dt){
 const run=step>2.2,speed=step/o.body.scale.y
 const cycle=run?2.44:1.02+speed*.21,contact=run?.34:.565
 const reach=cycle*contact*.5
 o.phase=(o.phase+dt*speed*2*PI/cycle)%(2*PI)
 const t=o.phase/(2*PI),sway=Math.cos(o.phase),gait=Math.cos(2*o.phase-.46)
 const lift=run?-.057-.05*gait:.006-.017*gait
 o.rig.position.y=lift
 o.torso.rotation.x=run?-.21:-.046
 o.torso.rotation.y=-(run?.17:.111)*sway
 o.torso.rotation.z=.024*Math.sin(o.phase)
 o.head.rotation.x=run?.15:.042+.016*gait
 o.head.rotation.y=-o.torso.rotation.y*.68+.09*Math.sin(o.gaze+o.phase)*Math.sin(o.gaze)
 for(let i=0;i<2;i++){
  let side=i?1:-1,u=(t+(i?0:.5))%1
  let f=clamp(u/contact,0,1),s=clamp((u-contact)/(1-contact),0,1),swing=Math.sin(PI*s)
  let z=reach*(2*f-1-2*s*s*(3-2*s))
  let toe=(run?.1:.18)*Math.max(0,1-f*6)-(run?.64:.39)*Math.max(0,(f-.69)/.31)
  toe+=s*(run?.74:.57)-swing*(run?.65:.27)
  let y=.083+(toe<0?.194:.073)*Math.abs(Math.sin(toe))+swing*(run?.34:.071)*(1.23-.58*s)
  let d=.9+lift-y
  let knee=-Math.acos(clamp((z*z+d*d)/(.43*.43*2)-1,-1,1))
  let hip=Math.atan2(-z,d)-knee*.5
  const sev=o.severed||{}
  const {leg,shin,foot}=o.legs[i]
  if(!sev[i?'legR':'legL']){leg.rotation.x=hip;shin.rotation.x=knee;foot.rotation.x=toe-hip-knee;foot.rotation.y=-side*.074}
  if(!sev[i?'armR':'armL']){
   o.arms[i].rotation.x=-(run?.69:.33)*side*sway-(run?.52:.124)
   o.arms[i].rotation.z=side*(run?.19:.1)
   o.forearms[i].rotation.x=(run?1.19:.31)-side*sway*(run?.23:.095)
  }
 }
}

// Figuren und Ausrüstung
const black=0x1b1b23,gold=0xf4b637,skin=0x79412f
const faceTexture=new T.Texture($('photo'));faceTexture.colorSpace=T.SRGBColorSpace
function portrait(){
 let vertices=[],uv=[],tri=[]
 for(let j=0;j<=24;j++)for(let i=0;i<=28;i++){
 const a=(i/28-.5)*PI,b=(j/24-.5)*PI,xx=Math.sin(a)*Math.cos(b),yy=Math.sin(b)
 vertices.push(xx*.162,yy*.221,-Math.cos(a)*Math.cos(b)*.178-.014)
 uv.push((1350+xx*296)/2700,1-(616-yy*476)/1800)
 if(i<28&&j<24){let n=j*29+i;tri.push(n,n+29,n+1,n+1,n+29,n+30)}
 }
 let geo=new T.BufferGeometry();geo.setAttribute('position',new T.Float32BufferAttribute(vertices,3));geo.setAttribute('uv',new T.Float32BufferAttribute(uv,2));geo.setIndex(tri)
 return new T.Mesh(geo,new T.MeshBasicMaterial({map:faceTexture,side:T.DoubleSide}))
}
// Zwei bewegliche Glieder zwischen jeder Schulter und Hand
function armRig(torso,side,coatMat,goldMat){
 const shoulder=V(side*.328,.512,0),grip=group(torso)
 const cm=coatMat||new T.MeshLambertMaterial({color:0x202027})
 const gm=goldMat||new T.MeshPhongMaterial({color:gold,specular:0x6b5a2a,shininess:22})
 const upper=group(torso),lower=group(torso)
 mesh(upper,ball,cm,0,0,0,.222,.224,.236)
 mesh(upper,tube,cm,0,-.5,0,.212,1,.219)
 mesh(torso,ball,cm,shoulder.x,.53,0,.219,.207,.235)
 mesh(lower,ball,cm,0,0,0,.2,.193,.206)
 mesh(lower,tube,cm,0,-.422,0,.195,.845,.199)
 cyl(lower,black,0,-.818,0,.183,.113,.184)
 mesh(lower,tube,gm,0,-.92,0,.16,.077,.16)
 oval(grip,skin,0,0,0,.137,.147,.159)
 oval(grip,skin,-.054*side,.032,-.008,.057,.08,.109)
 for(let j=0;j<4;j++)oval(grip,skin,side*.012,.042-.027*j,-.044,.112,.033,.079)
 return {shoulder,upper,lower,grip,side}
}
function person(){
 const body=group(),rig=group(body),torso=group(rig,0,.91,0),arms=[],legs=[]
 const coat=0x202027,face=skin,trousers=0x20212b
 // Eigene Materialien, damit Outfits nur die Spielfigur veraendern und keine anderen Figuren.
 const coatMat=new T.MeshLambertMaterial({color:coat})
 const trousersMat=new T.MeshLambertMaterial({color:trousers})
 const goldMat=new T.MeshPhongMaterial({color:gold,specular:0x6b5a2a,shininess:22})
 let shadow=mesh(body,tube,new T.MeshBasicMaterial({color:0x120e20,transparent:true,opacity:.35,depthWrite:false}),0,.02,0,.82,.007,.53)
 cyl(torso,face,0,.64,0,.205,.25,.205)
 const leather=new T.MeshPhongMaterial({color:0x292837,specular:0x50455a,shininess:17,bumpMap:ctx.grainMap,bumpScale:.0006})
 const jacket=new T.CylinderGeometry(.31,.245,.627,28)
 mesh(torso,jacket,leather,0,.29,0,1.13,1,.69)
 for(let j=0;j<5;j++)cyl(torso,black,0,.076+j*.083,0,.592+.019*j,.005,.361+.013*j)
 cyl(torso,0x18171e,0,-.006,0,.573,.066,.363)
 mesh(torso,ball,coatMat,0,.558,0,.735,.24,.397)
 mesh(torso,ball,trousersMat,0,-.015,0,.495,.28,.34)
 const head=group(torso,0,.857,-.01)
 oval(head,face,0,0,0,.32,.43,.35)
 const hairTexture=ctx.grainMap.clone();hairTexture.repeat.set(2,1);hairTexture.needsUpdate=true
 const crop=new T.MeshPhongMaterial({color:0x1e181b,specular:0x493839,shininess:13,bumpMap:hairTexture,bumpScale:.0019})
 const cropMesh=mesh(head,new T.SphereGeometry(.5,36,24),crop,0,.096,.022,.331,.264,.355)
 head.add(portrait())
 oval(head,black,0,-.134,-.045,.27,.179,.211)
 const furMeshes=[]
 for(let i=0;i<24;i++){
  let a=i/24*PI*2
  const fm=new T.MeshLambertMaterial({color:pick([0x282730,0x1a181e,0x36333a,0x242229])})
  let tuft=mesh(torso,leaf,fm,Math.cos(a)*.254,.601+.044*Math.sin(a),Math.sin(a)*.18,.196,.205+rnd()*.081,.18)
  tuft.rotation.z=.6*Math.cos(a)
  furMeshes.push(tuft)
 }
 const fluff=[],tones=[]
 for(let i=0;i<1850;i++){
  const a=i*2.4,off=Math.sin(i*9.9)*.066,dx=Math.cos(a),dz=Math.sin(a)
  const x=dx*(.27+off),y=.68+dz*.038+Math.sin(i*53)*.024,z=dz*(.203+off)
  const tint=.019+.026*Math.sin(i*7.3)**4
  fluff.push(x-.004,y-.04,z+.012,x+.005,y-.04,z-.012,x+dx*.063,y+.042+.048*Math.sin(i*13),z+dz*.05)
  tones.push(.005,.004,.008,.005,.004,.008,tint,tint*.95,tint*1.1)
 }
 const fur=new T.BufferGeometry()
 fur.setAttribute('position',new T.Float32BufferAttribute(fluff,3))
 fur.setAttribute('color',new T.Float32BufferAttribute(tones,3))
 fur.computeVertexNormals()
 const furMesh=mesh(torso,fur,new T.MeshLambertMaterial({vertexColors:true,side:T.DoubleSide}),0,0,0)
 const chainMeshes=[]
 for(let i=-12;i<=12;i++){
  let f=i/12
  chainMeshes.push(mesh(torso,ball,goldMat,f*.188,.207+.36*Math.abs(f)**1.55,-.207+.019*f*f,.032,.04,.03))
 }
 chainMeshes.push(mesh(torso,cube,goldMat,0,.168,-.215,.06,.086,.022))
 for(let i=-1;i<=1;i+=2)box(torso,black,.095*i,.272,.195,.009,.49,.013)
 // Austauschbare Accessoires (werden ueber applyOutfit ein-/ausgeblendet).
 const acc={}
 const capMat=new T.MeshPhongMaterial({color:0x1c2a44,specular:0x333a48,shininess:12})
 const cap=group(head,0,.165,.012)
 cyl(cap,capMat,0,.025,0,.335,.11,.345)
 mesh(cap,cube,capMat,0,0,-.19,.27,.035,.22)
 cap.visible=false;acc.cap=cap;acc.capMat=capMat
 const gl=group(head,0,-.002,-.118)
 for(const s of [-1,1])oval(gl,0x14161c,s*.047,0,0,.088,.035,.014)
 box(gl,0x14161c,0,0,-.004,.036,.008,.012)
 gl.visible=false;acc.glasses=gl
 const hood=mesh(torso,ball,coatMat,0,.92,.08,.66,.68,.5)
 hood.visible=false;acc.hood=hood
 for(let s of [-1,1]){
  oval(head,face,s*.154,-.025,0,.049,.094,.078)
  oval(head,gold,s*.173,-.066,-.012,.026,.03,.03)
  const leg=group(rig,s*.134,.9,0)
  const shin=group(leg,0,-.405,0)
  mesh(leg,tube,trousersMat,0,-.195,0,.24,.432,.26);mesh(leg,ball,trousersMat,0,-.405,0,.235,.23,.25)
  mesh(shin,tube,trousersMat,0,-.19,0,.212,.394,.231);box(shin,0xe8e5da,0,-.417,-.053,.222,.134,.357)
  box(shin,0xf0eadf,0,-.47,-.053,.22,.045,.355)
  arms.push(armRig(torso,s,coatMat,goldMat));legs.push({leg,shin})
 }
 return {body,rig,torso,arms,legs,head,shadow,phase:0,leather,coatMat,trousersMat,goldMat,furMeshes,furMesh,chainMeshes,acc,cropMesh,cropMat:crop}
}
function stride(o,step,dt){
 o.phase+=dt*step*3.44
 let a=Math.sin(o.phase)*Math.min(1,step*.56)
 o.rig.position.y=.035*Math.abs(a)
 o.legs.forEach(({leg,shin},i)=>{
 let swing=(i?1:-1)*a
 leg.rotation.x=swing*.57+.09*Math.abs(a)
 shin.rotation.x=-.58*Math.max(0,(i?1:-1)*Math.cos(o.phase))*Math.min(step,1)

 })
}
const player=person(),p=player.body.position;p.set(.18,.013,14.8)
  Object.defineProperties(ctx, {
    "black": { configurable: true, enumerable: true, get: () => black, set: v => { black = v } },
    "faceTexture": { configurable: true, enumerable: true, get: () => faceTexture, set: v => { faceTexture = v } },
    "gold": { configurable: true, enumerable: true, get: () => gold, set: v => { gold = v } },
    "npcMat": { configurable: true, enumerable: true, get: () => npcMat, set: v => { npcMat = v } },
    "npcMaterial": { configurable: true, enumerable: true, get: () => npcMaterial, set: v => { npcMaterial = v } },
    "npcMaterialReal": { configurable: true, enumerable: true, get: () => npcMaterialReal, set: v => { npcMaterialReal = v } },
    "npcNetSeq": { configurable: true, enumerable: true, get: () => npcNetSeq, set: v => { npcNetSeq = v } },
    "npcShade": { configurable: true, enumerable: true, get: () => npcShade, set: v => { npcShade = v } },
    "p": { configurable: true, enumerable: true, get: () => p, set: v => { p = v } },
    "pedestrian": { configurable: true, enumerable: true, get: () => pedestrian, set: v => { pedestrian = v } },
    "pedestrianStride": { configurable: true, enumerable: true, get: () => pedestrianStride, set: v => { pedestrianStride = v } },
    "person": { configurable: true, enumerable: true, get: () => person, set: v => { person = v } },
    "player": { configurable: true, enumerable: true, get: () => player, set: v => { player = v } },
    "portrait": { configurable: true, enumerable: true, get: () => portrait, set: v => { portrait = v } },
    "skin": { configurable: true, enumerable: true, get: () => skin, set: v => { skin = v } },
    "stride": { configurable: true, enumerable: true, get: () => stride, set: v => { stride = v } },
  })
}
