// world-ground: aus dem frueheren Monolith extrahiert. Spielzustand kommt ueber ctx.
import { T, realTex, mesh, scene, PI, cube } from '../render/core.js'

export function install(ctx) {

const skyRealMat=new T.MeshBasicMaterial({map:realTex.sky,side:T.BackSide,depthWrite:false,fog:false})
const mirror=new T.PerspectiveCamera(),reflectTarget=new T.WebGLRenderTarget(640,350,{depthBuffer:true}),mirrorMatrix=new T.Matrix4()
const reflectAmount={value:1}
function groundFinish(paving=false){
 const mat=new T.MeshPhongMaterial({color:0xffffff,specular:paving?0x222029:0x454451,shininess:38})
 mat.customProgramCacheKey=()=>paving?'sidewalk':'asphalt'
 mat.onBeforeCompile=shader=>{
  mat.userData.shader=shader
  Object.assign(shader.uniforms,{grain:{value:ctx.grainMap},mirrorMat:{value:mirrorMatrix},wetMap:{value:reflectTarget.texture},wetness:reflectAmount,sunDir:{value:ctx.sunDir},realMap:{value:paving?realTex.paving:realTex.asphalt},realOn:{value:ctx.realistic?1:0}})
  shader.vertexShader='varying vec3 streetPt;\n'+shader.vertexShader.replace('#include <project_vertex>',`
   vec4 point=vec4(transformed,1.);
   #ifdef USE_INSTANCING
    point=instanceMatrix*point;
   #endif
   streetPt=(modelMatrix*point).xyz;
   #include <project_vertex>`)
  shader.fragmentShader=`varying vec3 streetPt;
   uniform sampler2D grain,wetMap,realMap;
   uniform mat4 mirrorMat;
   uniform vec3 sunDir;
   uniform float wetness,realOn;
   float mark(float a,float b){return 1.-smoothstep(b-.012,b+.01,abs(a));}
   `+shader.fragmentShader.replace('#include <color_fragment>',`
   vec2 st=streetPt.xz;
   vec2 block=abs(mod(st+19.,38.)-19.);
   float crossline=min(block.x,block.y),along=max(block.x,block.y);
   vec3 grains=texture2D(grain,st*.33).rgb;
   vec3 fine=texture2D(grain,st*1.63).rgb;
   vec3 marbleGrain=texture2D(grain,st*.075).rgb;
   float spots=smoothstep(.48,.603,marbleGrain.b+grains.b*.23-.113);
   float noise=(grains.g-.5)*.8+(grains.r-.5)*.55+(fine.r-.5)*.68+(marbleGrain.g-.5)*.36;
   float border=smoothstep(4.3,4.87,crossline);
   ${paving?`
    vec2 grid=st*vec2(1.7,2.4);grid.x+=floor(grid.y)*.5;
    vec2 edge=abs(fract(grid)-.5);
    float seam=max(edge.x,edge.y);
    float line=smoothstep(.463,.496,seam);
    float tile=fract(sin(dot(mod(floor(grid),71.),vec2(47.453,3.13)))*211.4);
    diffuseColor.rgb=vec3(.412,.393,.372)*(1.+noise*.47+(tile-.5)*.17-line*.37);
    diffuseColor.rgb*=1.-.52*smoothstep(5.77,7.,crossline);
    float gloss=.023+.048*spots;`:`
    float tyre=abs(crossline-1.87);
    float tracks=(1.-smoothstep(.0,.34,abs(tyre-.738)+.06*noise))*smoothstep(4.,8.,along);
    float rough=.88+noise*.89+.7*(marbleGrain.b-.5)-.14*tracks;
    diffuseColor.rgb=vec3(.084,.092,.124)*rough*(1.-border*.64);
    float paint=mark(crossline,.071)*mark(mod(along+1.9,3.8)-1.9,.93)*step(7.,along);
    paint+=mark(along-5.67,.824)*mark(fract(crossline+.5)-.5,.276)*step(crossline,4.46);
    paint+=mark(crossline-4.425,.055)*step(6.96,along);
    paint*=smoothstep(.195,.44,grains.g*.37+fine.b*.2+marbleGrain.g*.43+noise*.2);
    diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.735,.708,.632)*(.92+noise*.52),paint);
    float gloss=.057+spots*.285+border*.095;`}
   if(realOn>.5){
    vec3 photo=texture2D(realMap,st*${paving?'.19':'.155'}).rgb;
    vec3 rc=photo*(${paving?'.9':'.98'}+noise*.17)${paving?'*(1.-line*.22)':'*(1.-border*.42)'};
    rc=mix(rc,rc*vec3(1.1,1.09,1.04),spots*.3);
    ${paving?'':'rc=mix(rc,vec3(.8,.79,.74)*(.9+noise*.2),paint*.86);'}
    diffuseColor.rgb=rc;
   }
   `).replace('#include <opaque_fragment>',`
    vec3 eyeRay=normalize(cameraPosition-streetPt);
    vec3 reflected=vec3(-eyeRay.x,eyeRay.y,-eyeRay.z);
    float glint=length(reflected-sunDir);
    float fres=pow(max(0.,1.-eyeRay.y),3.);
    vec3 refl=vec3(.29,.305,.44);
    if(wetness>.5){
     vec4 coord=mirrorMat*vec4(streetPt,1.);
     vec2 offset=(grains.gr-.5)*vec2(.03,.065)+(marbleGrain.gb-.5)*.031;
     vec2 uv=coord.xy/coord.w*.5+.5+offset*(1.-spots*.72);
     refl=texture2D(wetMap,clamp(uv,.001,.999)).rgb;
    }
    outgoingLight=mix(outgoingLight,refl,min(.68,(1.+fres*1.25)*gloss));
    outgoingLight+=vec3(1.,.43,.123)*(exp(-glint*9.)*.45+exp(-glint*28.)*3.)*gloss*4.*(.83+noise);
    #include <opaque_fragment>`)
 }
 return mat
}
const asphaltMat=groundFinish(),stoneMat=groundFinish(true)
const road=mesh(scene,ctx.plane,asphaltMat,0,0,0,311,311,1)
road.rotation.x=-PI/2;road.receiveShadow=true
const paving=new T.InstancedMesh(cube,stoneMat,64);paving.count=0;scene.add(paving);paving.receiveShadow=true
// Kartenregister: jeder Bauer markiert seine Flaeche/Kante. Verkehr und Nav lesen nur diese Marken.
const MAP={sidewalks:[],crosswalks:[],signals:[],parking:[],garage:null,spawn:null}
function layPavement(x,z){
 const m=new T.Matrix4().makeScale(28.4,.12,28.4).setPosition(x,.04,z)
 paving.setMatrixAt(paving.count++,m)
 MAP.sidewalks.push({x,z,hw:14.2})
}
  Object.defineProperties(ctx, {
    "MAP": { configurable: true, enumerable: true, get: () => MAP, set: v => { MAP = v } },
    "asphaltMat": { configurable: true, enumerable: true, get: () => asphaltMat, set: v => { asphaltMat = v } },
    "groundFinish": { configurable: true, enumerable: true, get: () => groundFinish, set: v => { groundFinish = v } },
    "layPavement": { configurable: true, enumerable: true, get: () => layPavement, set: v => { layPavement = v } },
    "mirror": { configurable: true, enumerable: true, get: () => mirror, set: v => { mirror = v } },
    "mirrorMatrix": { configurable: true, enumerable: true, get: () => mirrorMatrix, set: v => { mirrorMatrix = v } },
    "paving": { configurable: true, enumerable: true, get: () => paving, set: v => { paving = v } },
    "reflectAmount": { configurable: true, enumerable: true, get: () => reflectAmount, set: v => { reflectAmount = v } },
    "reflectTarget": { configurable: true, enumerable: true, get: () => reflectTarget, set: v => { reflectTarget = v } },
    "road": { configurable: true, enumerable: true, get: () => road, set: v => { road = v } },
    "skyRealMat": { configurable: true, enumerable: true, get: () => skyRealMat, set: v => { skyRealMat = v } },
    "stoneMat": { configurable: true, enumerable: true, get: () => stoneMat, set: v => { stoneMat = v } },
  })
}
