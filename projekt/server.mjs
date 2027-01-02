// Ruhr City Multiplayer-Server
// Startet auf diesem PC, liefert das Spiel aus und macht es über einen
// öffentlichen Link im Internet erreichbar (auch aus anderen Ländern).
// Start:  Doppelklick auf "Multiplayer starten.wsf" (kein CMD-Fenster)
//         oder: node server.mjs
import http from 'http'
import fs from 'fs'
import path from 'path'
import os from 'os'
import {spawn} from 'child_process'
import {fileURLToPath} from 'url'

const ROOT=path.dirname(fileURLToPath(import.meta.url))
const GAME=path.join(ROOT,'RuhrCity','RuhrCity.html')
const args=process.argv.slice(2)
const argVal=k=>{const i=args.indexOf(k);return i>=0?args[i+1]:null}
const PORT=Number(argVal('--port')||process.env.PORT||8080)
const NO_TUNNEL=args.includes('--no-tunnel')||process.env.NO_TUNNEL==='1'
// Standard: eigener Port auf allen Netzwerkkarten (wie ein Minecraft-Server).
// --local-only: nur dieser PC (127.0.0.1).
const LOCAL_ONLY=args.includes('--local-only')
const HOST=LOCAL_ONLY?'127.0.0.1':'0.0.0.0'
let publicLink=null
let publicIp=null
let shuttingDown=false

function lanIps(){
 const out=[]
 for(const list of Object.values(os.networkInterfaces()))for(const a of list||[])if(a&&(a.family==='IPv4'||a.family===4)&&!a.internal)out.push(a.address)
 return out
}
function refreshPublicIp(){
 if(shuttingDown||publicIp)return
 const urls=['https://api.ipify.org','https://ifconfig.me/ip','https://icanhazip.com']
 const tryNext=i=>{
  if(i>=urls.length||shuttingDown||publicIp)return
  fetch(urls[i],{signal:AbortSignal.timeout(5000)}).then(r=>r.ok?r.text():'').then(t=>{
   t=String(t||'').trim()
   if(/^(?:\d{1,3}\.){3}\d{1,3}$/.test(t)&&!/^(10\.|127\.|192\.168\.|172\.(?:1[6-9]|2\d|3[01])\.)/.test(t)){publicIp=t;printLinks()}
   else tryNext(i+1)
  }).catch(()=>tryNext(i+1))
 }
 tryNext(0)
}

const players=new Map()
let seq=0,nextId=1
const events=[]
const MAX_EVENTS=400
const PLAYER_TIMEOUT=8000

function pushEvent(ev){
 ev.seq=++seq
 events.push(ev)
 if(events.length>MAX_EVENTS)events.splice(0,events.length-MAX_EVENTS)
}
function json(res,obj,code=200){
 const b=JSON.stringify(obj)
 res.writeHead(code,{'content-type':'application/json; charset=utf-8','cache-control':'no-store','content-length':Buffer.byteLength(b)})
 res.end(b)
}
function readBody(req,cb){
 let body=''
 req.on('data',c=>{body+=c;if(body.length>200000)req.destroy()})
 req.on('end',()=>cb(body))
 req.on('error',()=>cb(''))
}
function round2(v){return Math.round(v*100)/100}
function sanitizeMe(me){
 const o={}
 if(!me||typeof me!=='object')return o
 for(const k of ['x','y','z','a'])if(typeof me[k]==='number'&&isFinite(me[k]))o[k]=round2(me[k])
 if(me.v&&typeof me.v==='object'){
  const v={}
  for(const k of ['x','z','a'])if(typeof me.v[k]==='number'&&isFinite(me.v[k]))v[k]=round2(me.v[k])
  if(typeof me.v.t==='string')v.t=me.v.t.slice(0,10)
  if(typeof me.v.c==='number'&&isFinite(me.v.c))v.c=Math.max(0,Math.min(0xffffff,Math.round(me.v.c)))
  o.v=v
 }
 return o
}

const server=http.createServer((req,res)=>{
 const u=new URL(req.url,'http://localhost')
 res.setHeader('Access-Control-Allow-Origin','*')
 res.setHeader('Access-Control-Allow-Headers','content-type')
 res.setHeader('Access-Control-Allow-Methods','GET,POST,OPTIONS')
 if(req.method==='OPTIONS'){if(req.headers['access-control-request-private-network']==='true')res.setHeader('Access-Control-Allow-Private-Network','true');res.writeHead(204);res.end();return}

 if(u.pathname==='/mp/info'){
  const now=Date.now()
  let n=0
  for(const p of players.values())if(now-p.last<PLAYER_TIMEOUT)n++
  return json(res,{ok:true,server:true,players:n,link:publicLink,port:PORT,ip:publicIp,lan:lanIps(),direct:publicIp?('http://'+publicIp+':'+PORT):null})
 }

 if(u.pathname==='/mp/shutdown'&&req.method==='POST'){
  const host=String(req.headers.host||'').toLowerCase()
  const port=server.address()&&server.address().port
  const local=host==='127.0.0.1:'+PORT||host==='localhost:'+PORT||host==='[::1]:'+PORT||(port&&(host==='127.0.0.1:'+port||host==='localhost:'+port))
  if(!local)return json(res,{ok:false,error:'Nur auf dem Host-PC'},403)
  json(res,{ok:true})
  setTimeout(shutdown,150)
  return
 }

 if(u.pathname==='/mp/leave'&&req.method==='POST'){
  return readBody(req,body=>{
   try{
    const d=JSON.parse(body||'{}')
    const p=players.get(d.id)
    if(p){players.delete(d.id);pushEvent({type:'leave',id:d.id,name:p.name})}
   }catch{}
   json(res,{ok:true})
  })
 }

 if(u.pathname==='/mp/sync'&&req.method==='POST'){
  return readBody(req,body=>{
   let d={}
   try{d=JSON.parse(body||'{}')}catch{}
   const now=Date.now()
   let id=d.id&&players.has(d.id)?d.id:null
   if(!id)id='p'+(nextId++)+Math.random().toString(36).slice(2,6)
   const name=String(d.name||'Spieler').slice(0,16)
   if(!players.has(id))pushEvent({type:'join',id,name})
   players.set(id,{id,name,me:sanitizeMe(d.me),last:now})
   for(const [pid,p] of [...players])if(pid!==id&&now-p.last>PLAYER_TIMEOUT){players.delete(pid);pushEvent({type:'leave',id:pid,name:p.name})}
   if(Array.isArray(d.ev))for(const ev of d.ev.slice(0,12)){
    if(!ev||typeof ev.type!=='string')continue
    const out={type:ev.type.slice(0,12),from:id,name}
    if(typeof ev.target==='string')out.target=ev.target.slice(0,24)
    for(const k of ['fx','fy','fz','tx','ty','tz','px','py','pz'])if(typeof ev[k]==='number'&&isFinite(ev[k]))out[k]=round2(ev[k])
    if(typeof ev.color==='number'&&isFinite(ev.color))out.color=Math.max(0,Math.min(0xffffff,Math.round(ev.color)))
    pushEvent(out)
   }
   const since=Number(d.since)||0
   const list=[]
   for(const p of players.values())if(p.id!==id)list.push({id:p.id,name:p.name,me:p.me})
   json(res,{ok:true,id,seq,players:list,events:events.filter(e=>e.seq>since)})
  })
 }

 if(u.pathname==='/'||u.pathname==='/RuhrCity.html'||u.pathname==='/RuhrCity/RuhrCity.html'){
  fs.readFile(GAME,(e,d)=>{
   if(e){res.writeHead(500,{'content-type':'text/plain; charset=utf-8'});res.end('RuhrCity.html nicht gefunden');return}
   res.writeHead(200,{'content-type':'text/html; charset=utf-8','cache-control':'no-store'})
   res.end(d)
  })
  return
 }
 if(u.pathname==='/favicon.ico'){res.writeHead(204);res.end();return}
 res.writeHead(302,{location:'/'});res.end()
})

function printLinks(){
 console.log('\n==============================================================')
 console.log('  RUHR CITY MULTIPLAYER-SERVER LAEUFT')
 console.log('  Dieser PC:  http://localhost:'+PORT)
 const lan=lanIps()
 if(lan.length)console.log('  Im WLAN:    http://'+lan[0]+':'+PORT)
 console.log('  Eigener Port:'+(publicIp?'  http://'+publicIp+':'+PORT+'  (im Router TCP '+PORT+' an diesen PC weiterleiten)':'  (Internet-IP wird ermittelt ...)'))
 console.log('  Internet:   '+(publicLink||'(Tunnel-Link wird vorbereitet ...)'))
 console.log('  Link an Freunde weitergeben. Sie oeffnen ihn im Browser.')
 console.log('  Falls eine Sicherheitsseite (Pinggy) erscheint: einmal "Enter site" klicken.')
 console.log('  Der Link bleibt aktiv, solange der Server laeuft (im Spiel: "Server beenden").')
 console.log('==============================================================\n')
}

function shutdown(){
 if(shuttingDown)return
 shuttingDown=true;publicLink=null
 const tp=tunnelProc;tunnelProc=null
 try{if(tp)tp.kill()}catch{}
 try{server.close()}catch{}
 setTimeout(()=>process.exit(0),200)
}
process.on('exit',()=>{try{if(tunnelProc)tunnelProc.kill()}catch{}})

let tunnelProc=null
function probe(url,ms){
 return new Promise(resolve=>{
  const end=Date.now()+ms
  const attempt=()=>{
   fetch(url+'/mp/info',{signal:AbortSignal.timeout(6000)}).then(r=>r.json()).then(d=>{
    if(d&&d.server)resolve(true)
    else retry()
   }).catch(retry)
  }
  const retry=()=>{if(Date.now()<end)setTimeout(attempt,1200);else resolve(false)}
  attempt()
 })
}
function ensureCloudflared(bin){
 return new Promise((resolve,reject)=>{
  if(fs.existsSync(bin))return resolve()
  console.log('Lade Tunnel-Programm cloudflared herunter (einmalig, ca. 55 MB) ...')
  fs.mkdirSync(path.dirname(bin),{recursive:true})
  const name=process.platform==='win32'?'cloudflared-windows-amd64.exe':'cloudflared-linux-amd64'
  fetch('https://github.com/cloudflare/cloudflared/releases/latest/download/'+name).then(async r=>{
   if(!r.ok)throw Error('HTTP '+r.status)
   const buf=Buffer.from(await r.arrayBuffer())
   if(buf.length<1000000)throw Error('Download zu klein')
   fs.writeFileSync(bin,buf)
   if(process.platform!=='win32')fs.chmodSync(bin,0o755)
   console.log('cloudflared bereit ('+(buf.length/1048576).toFixed(1)+' MB).')
   resolve()
  }).catch(reject)
 })
}
function startTunnel(){
 if(NO_TUNNEL){console.log('Tunnel aus (--no-tunnel). Nur lokal erreichbar.');return}
 if(shuttingDown)return
 tryCloudflared()
}
function tryCloudflared(){
 const bin=path.join(ROOT,'tools',process.platform==='win32'?'cloudflared.exe':'cloudflared')
 ensureCloudflared(bin).then(()=>{
  const cp=spawn(bin,['tunnel','--url','http://127.0.0.1:'+PORT,'--no-autoupdate'],{stdio:['ignore','pipe','pipe']})
  tunnelProc=cp
  let buf='',cand=null,done=false
  const fail=()=>{
   if(tunnelProc!==cp)return
   tunnelProc=null
   try{cp.kill()}catch{}
   if(!done){console.log('Cloudflare-Tunnel nicht erreichbar. Versuche Pinggy ...');fallbackPinggy()}
  }
  const onData=d=>{
   buf+=d.toString()
   const m=buf.match(/https:\/\/[a-z0-9-]+\.trycloudflare\.com/i)
   if(m&&!cand){
    cand=m[0];buf=''
    probe(cand,9000).then(ok=>{
     if(tunnelProc!==cp)return
     if(ok){done=true;publicLink=cand;printLinks()}
     else fail()
    })
   }
   if(buf.length>20000)buf=buf.slice(-4000)
  }
  cp.stdout.on('data',onData);cp.stderr.on('data',onData)
  cp.on('error',fail)
  cp.on('exit',()=>{
   if(tunnelProc!==cp)return
   tunnelProc=null
   if(done&&publicLink===cand){console.log('\nTunnel beendet.');publicLink=null;setTimeout(fallbackPinggy,2000)}
  })
  setTimeout(()=>{if(!done&&tunnelProc===cp)fail()},9000)
 }).catch(e=>{console.log('cloudflared nicht verfuegbar:',e.message);fallbackPinggy()})
}
function fallbackPinggy(){
 if(NO_TUNNEL||tunnelProc||shuttingDown)return
 const cp=spawn('ssh',['-p','443','-o','StrictHostKeyChecking=no','-o','UserKnownHostsFile='+path.join(os.tmpdir(),'ruhrcity_known_hosts'),'-o','ServerAliveInterval=30','-T','-R0:127.0.0.1:'+PORT,'a.pinggy.io'],{stdio:['ignore','pipe','pipe']})
 tunnelProc=cp
 let buf='',cand=null,done=false
 const onData=d=>{
  buf+=d.toString()
  const all=buf.match(/https:\/\/[a-z0-9.-]+\.(?:free\.pinggy\.net|run\.pinggy-free\.link)/ig)
  const pick=all&&(all.find(u=>/free\.pinggy\.net/i.test(u))||all[0])
  if(pick&&!cand){
   cand=pick;buf=''
   probe(cand,12000).then(ok=>{
    if(tunnelProc!==cp)return
    if(ok){done=true;publicLink=cand;printLinks()}
    else{console.log('Pinggy-Link nicht erreichbar.');tunnelProc=null;try{cp.kill()}catch{};setTimeout(fallbackPinggy,5000)}
   })
  }
  if(buf.length>20000)buf=buf.slice(-4000)
 }
 cp.stdout.on('data',onData);cp.stderr.on('data',onData)
 cp.on('error',e=>{
  if(tunnelProc===cp){tunnelProc=null;console.log('Tunnel-Fehler:',e.message)}
 })
 cp.on('exit',()=>{
  if(tunnelProc!==cp)return
  tunnelProc=null
  if(publicLink===cand)publicLink=null
  if(done)console.log('\nTunnel beendet. Neuer Link folgt in wenigen Sekunden ...')
  setTimeout(fallbackPinggy,1500)
 })
 setTimeout(()=>{
  if(!cand&&tunnelProc===cp){console.log('Tunnel antwortet nicht.');tunnelProc=null;try{cp.kill()}catch{}}
 },20000)
}

server.on('error',e=>{
 if(e.code==='EADDRINUSE')console.log('Port '+PORT+' ist belegt. Anderen Port waehlen: node server.mjs --port 8081')
 else console.log('Serverfehler:',e.message)
 process.exit(1)
})
server.listen(PORT,HOST,()=>{
 printLinks();refreshPublicIp()
 setInterval(()=>{if(!publicIp)refreshPublicIp()},30000).unref()
 startTunnel()
})
