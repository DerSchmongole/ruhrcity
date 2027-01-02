// audio-sfx: aus dem frueheren Monolith extrahiert. Spielzustand kommt ueber ctx.
import { gameAudio } from '../audio/engine.js'
import { PI } from '../render/core.js'

export function install(ctx) {
  Object.defineProperties(ctx, {
    audio: { configurable: true, enumerable: true, get: () => gameAudio.context, set: v => { gameAudio.context = v } },
    audioMaster: { configurable: true, enumerable: true, get: () => gameAudio.master, set: v => { gameAudio.master = v } },
    activeAudio: { configurable: true, enumerable: true, get: () => gameAudio.tracked, set: v => { gameAudio.tracked = v } },
  })

let motor=null

function audioOut(){return gameAudio.out()}
function trackAudio(src){return gameAudio.track(src)}
function stopAllAudio(){
 try{ctx.stopSiren()}catch{}
 try{if(motor){motor.g.gain.value=0;motor.tone.stop();}}catch{}
 motor=null
 for(const s of ctx.activeAudio){try{s.stop()}catch{};try{s.disconnect()}catch{}}
 ctx.activeAudio.clear()
 gameAudio.close()
}
function beep(freq,length,delay=0){
 if(!ctx.running||!ctx.sound||!ctx.audio)return
 const o=ctx.audio.createOscillator(),g=ctx.audio.createGain(),start=ctx.audio.currentTime+delay
 o.type='sine';o.frequency.value=freq;o.frequency.exponentialRampToValueAtTime(freq*.88,start+length)
 g.gain.setValueAtTime(.001,start);g.gain.exponentialRampToValueAtTime(.08,start+.009);g.gain.exponentialRampToValueAtTime(.0001,start+length)
 o.connect(g);g.connect(audioOut());o.start(start);o.stop(start+length);trackAudio(o)
}
function breath(delay,len,crunch){
 if(!ctx.running||!ctx.sound||!ctx.audio)return
 const b=ctx.audio.createBuffer(1,Math.ceil(ctx.audio.sampleRate*len),ctx.audio.sampleRate),v=b.getChannelData(0)
 for(let j=1;j<v.length;j++){
  let f=j/v.length,amp=crunch?Math.abs(Math.sin(f*19))**7*.119:.025*Math.sin(PI*f)
  v[j]=.6*v[j-1]+(Math.random()-.5)*amp
 }
 const source=ctx.audio.createBufferSource();source.buffer=b;source.connect(audioOut());source.start(ctx.audio.currentTime+delay);trackAudio(source)
}
function engineAudio(){
 if(!ctx.running||!ctx.sound||!ctx.audio){if(motor){try{motor.g.gain.value=0;motor.tone.stop()}catch{};motor=null}return}
 if(!motor&&ctx.driving&&ctx.running){
  const tone=ctx.audio.createOscillator(),g=ctx.audio.createGain()
  tone.type='triangle';g.gain.value=0;tone.connect(g);g.connect(audioOut());tone.start();motor={tone,g}
 }
 if(!motor)return
 if(!ctx.driving||!ctx.sound||!ctx.running){
  motor.g.gain.setTargetAtTime(0,ctx.audio.currentTime,.032)
  motor.tone.stop(ctx.audio.currentTime+.17);motor=null;return
 }
 motor.tone.frequency.setTargetAtTime(45+1.72*ctx.driveSpeed(),ctx.audio.currentTime,.07)
 motor.g.gain.setTargetAtTime((ctx.keys.KeyW||ctx.keys.KeyS) ? .105 : .047,ctx.audio.currentTime,.06)
}
function crashSound(force){
 if(!ctx.running||!ctx.sound||!ctx.audio)return
 const t=ctx.audio.currentTime,g=ctx.audio.createGain(),thud=ctx.audio.createOscillator()
 thud.type='triangle'
 thud.frequency.setValueAtTime(110+90*force,t);thud.frequency.exponentialRampToValueAtTime(34,t+.17)
 g.gain.setValueAtTime(.001,t);g.gain.linearRampToValueAtTime(.28*force,t+.008)
 g.gain.exponentialRampToValueAtTime(.0001,t+.28)
 thud.connect(g);g.connect(audioOut());thud.start(t);thud.stop(t+.29);trackAudio(thud)
}
// Schmerzens- und Feuerschrei (mit Stimme, Vibrato und Rauschen).
function scream(freq=420,dur=.5){
 if(!ctx.running||!ctx.sound||!ctx.audio)return
 const t=ctx.audio.currentTime,sr=ctx.audio.sampleRate
 const o=ctx.audio.createOscillator(),g=ctx.audio.createGain(),f=ctx.audio.createBiquadFilter()
 o.type='sawtooth'
 o.frequency.setValueAtTime(freq*1.4,t);o.frequency.exponentialRampToValueAtTime(freq*1.08,t+dur*.18);o.frequency.exponentialRampToValueAtTime(freq*.7,t+dur)
 const vib=ctx.audio.createOscillator(),vg=ctx.audio.createGain();vib.frequency.value=27;vg.gain.setValueAtTime(freq*.035,t);vg.gain.linearRampToValueAtTime(freq*.075,t+dur*.5);vib.connect(vg);vg.connect(o.frequency)
 f.type='bandpass';f.frequency.setValueAtTime(1050,t);f.frequency.linearRampToValueAtTime(1900,t+dur*.3);f.Q.value=1.5
 g.gain.setValueAtTime(.0001,t);g.gain.exponentialRampToValueAtTime(.14,t+.03);g.gain.setValueAtTime(.14,t+dur*.72);g.gain.exponentialRampToValueAtTime(.0001,t+dur)
 o.connect(f);f.connect(g);g.connect(audioOut());o.start(t);o.stop(t+dur+.03);trackAudio(o);vib.start(t);vib.stop(t+dur+.03);trackAudio(vib)
 const b=ctx.audio.createBuffer(1,Math.ceil(sr*dur),sr),v=b.getChannelData(0)
 for(let j=0;j<v.length;j++)v[j]=(Math.random()*2-1)*(1-j/v.length)*.32
 const n=ctx.audio.createBufferSource(),ng=ctx.audio.createGain(),nf=ctx.audio.createBiquadFilter();n.buffer=b;nf.type='bandpass';nf.frequency.value=1500;nf.Q.value=.9;ng.gain.value=.18;n.connect(nf);nf.connect(ng);ng.connect(audioOut());n.start(t);trackAudio(n)
}
  Object.defineProperties(ctx, {
    "audioOut": { configurable: true, enumerable: true, get: () => audioOut, set: v => { audioOut = v } },
    "beep": { configurable: true, enumerable: true, get: () => beep, set: v => { beep = v } },
    "breath": { configurable: true, enumerable: true, get: () => breath, set: v => { breath = v } },
    "crashSound": { configurable: true, enumerable: true, get: () => crashSound, set: v => { crashSound = v } },
    "engineAudio": { configurable: true, enumerable: true, get: () => engineAudio, set: v => { engineAudio = v } },
    "motor": { configurable: true, enumerable: true, get: () => motor, set: v => { motor = v } },
    "scream": { configurable: true, enumerable: true, get: () => scream, set: v => { scream = v } },
    "stopAllAudio": { configurable: true, enumerable: true, get: () => stopAllAudio, set: v => { stopAllAudio = v } },
    "trackAudio": { configurable: true, enumerable: true, get: () => trackAudio, set: v => { trackAudio = v } },
  })
}
