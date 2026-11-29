// The hum, prime and tierce decay separately, like a cast bell. Oscillators
// stop themselves after their envelopes; the harbor has no looping audio bed.
export function createHarborAudio(){
  let context,winch;
  async function unlock(){
    const Audio=window.AudioContext||window.webkitAudioContext;
    if(!Audio)return;
    context||=new Audio();
    if(context.state==='suspended')await context.resume().catch(()=>{});
  }
  function tone(hz,when,seconds,level,attack=.009,wave='sine'){
    if(!context||context.state!=='running')return;
    const osc=context.createOscillator(),gain=context.createGain(),start=context.currentTime+when;
    osc.type=wave;osc.frequency.value=hz;
    gain.gain.setValueAtTime(.0001,start);gain.gain.exponentialRampToValueAtTime(level,start+attack);
    gain.gain.exponentialRampToValueAtTime(.0001,start+seconds);
    osc.connect(gain);gain.connect(context.destination);osc.start(start);osc.stop(start+seconds+.02);
    osc.onended=()=>{osc.disconnect();gain.disconnect();};
  }
  function ring(hz,volume=1,decay=1){
    for(const [ratio,amp,length] of [[.5,.095,2.5],[1,.14,1.95],[1.19,.062,1.65],[1.5,.055,1.35],[2.02,.052,.77],[2.76,.027,.42],[4.1,.014,.22]])
      tone(hz*ratio,0,length*decay,Math.max(.001,amp*volume));
  }
  function ferry(delay=0){
    for(const offset of [delay,delay+1.15]){
      tone(109,offset,.83,.047,.18,'triangle');tone(143,offset+.035,.88,.026,.20);
    }
  }
  function stopLine(){
    if(!winch)return;
    const {motor,wind,gain}=winch;winch=null;
    const now=context.currentTime;
    gain.gain.cancelScheduledValues(now);
    gain.gain.setTargetAtTime(.0001,now,.025);
    motor.stop(now+.15);wind.stop(now+.15);
  }
  function depart(line){
    tone(587,.04,.34,.064);tone(784,.29,.55,.047);
    if(context?.state!=='running')return;
    stopLine();
    const t=context.currentTime+line.gateMs/1000,duration=line.travelMs/1000,ramp=duration*.18;
    const motor=context.createOscillator(),wind=context.createBufferSource();
    const buffer=context.createBuffer(1,Math.floor(context.sampleRate*.85),context.sampleRate);
    const noise=buffer.getChannelData(0);for(let i=0;i<noise.length;i++)noise[i]=Math.random()*2-1;
    const filter=context.createBiquadFilter(),gain=context.createGain();
    filter.type='bandpass';filter.frequency.value=510;filter.Q.value=.65;
    motor.type='triangle';wind.buffer=buffer;wind.loop=true;
    wind.connect(filter);filter.connect(gain);motor.connect(gain);gain.connect(context.destination);
    for(const [fraction,pitch,level] of [[0,39,.0001],[ramp,73,.026],[duration-ramp,73,.026],[duration,39,.0001]]){
      motor.frequency.linearRampToValueAtTime(pitch,t+fraction);
      gain.gain.exponentialRampToValueAtTime(level,t+fraction);
    }
    const lineSound={motor,wind,gain};winch=lineSound;
    motor.onended=()=>{motor.disconnect();wind.disconnect();filter.disconnect();gain.disconnect();if(winch===lineSound)winch=null;};
    motor.start(t);wind.start(t);motor.stop(t+duration+.03);wind.stop(t+duration+.03);
  }
  function dock(answered){
    tone(78,0,.57,.040,.07,'triangle');tone(392,.24,.65,.049);
    if(answered)ferry(.8);
  }
  return {unlock,ring,ferry,depart,dock,stopLine};
}
