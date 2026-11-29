// The cable, carriage, collisions and passengers all use the same clock.
// The line is laid out in metres. Player XY coordinates use 20 units per metre.
const HarborTram = (() => {
  const units=20;
  const clamp=t=>Math.max(0,Math.min(1,t));
  const partsByMap=new WeakMap();
  const gateBars=[];
  function gateBar(ax,ay,bx,by,z,width,depth,brass=false){
    const length=Math.hypot(bx-ax,by-ay);
    gateBars.push({ax,ay,bx,by,z,width,depth,brass,length,ux:(bx-ax)/length,uy:(by-ay)/length});
  }
  gateBar(0,.13,2.05,.13,0,.095,.12);
  gateBar(0,1.13,2.05,1.13,0,.105,.13,true);
  for(let i=0;i<4;i++){
    const a=i*2.05/4,b=(i+1)*2.05/4;
    gateBar(a,.16,b,1.10,-.027,.045,.045);
    gateBar(a,1.10,b,.16,.027,.045,.045);
  }
  // A passenger collides with the whole gate. A shot can pass through the
  // diamonds. Inverting leaf compression also works while the gate is opening.
  function rayGate(wall,x,y,dx,dy,height,slope,near,far) {
    const local=wall.tramPart,scale=-local.side*wall.width/local.leafWidth;
    const xx=(x-local.hingeX)/(units*scale),vx=dx/(units*scale);
    const yy=height-(wall.bottom-local.bottom),zz=(y-wall.y-wall.height/2)/units;
    let closest=Infinity;
    for(const bar of gateBars){
      const rx=xx-(bar.ax+bar.bx)/2,ry=yy-(bar.ay+bar.by)/2;
      let lo=near,hi=far;
      for(const [pos,rate,half] of [[rx*bar.ux+ry*bar.uy,vx*bar.ux+slope*bar.uy,bar.length/2],
        [-rx*bar.uy+ry*bar.ux,-vx*bar.uy+slope*bar.ux,bar.width/2],[zz-bar.z,dy/units,bar.depth/2]]){
        if(Math.abs(rate)<1e-9){if(Math.abs(pos)>half){lo=Infinity;break;}}
        else{
          const a=(-half-pos)/rate,b=(half-pos)/rate;
          lo=Math.max(lo,Math.min(a,b));hi=Math.min(hi,Math.max(a,b));if(lo>hi)break;
        }
      }
      if(lo<=hi)closest=Math.min(closest,lo);
    }
    return closest;
  }

  function profile(line,u) {
    const z=line.startZ+(line.endZ-line.startZ)*u;
    const height=line.startHeight+(line.endHeight-line.startHeight)*u-4*line.sag*u*(1-u);
    return {z,height};
  }
  // Integrate a raised-cosine velocity ramp. The wheels enter and leave cruise
  // with continuous acceleration and come to rest exactly at each platform.
  function distanceFraction(time) {
    const ramp=.18;
    const ease=t=>(t-ramp/Math.PI*Math.sin(Math.PI*t/ramp))/(2*(1-ramp));
    if(time<ramp)return ease(time);
    if(time>1-ramp)return 1-ease(1-time);
    return (time-ramp/2)/(1-ramp);
  }
  function sample(line,ride,now) {
    const elapsed=Number.isFinite(ride?.startedAt)?now-ride.startedAt:0;
    const time=clamp((elapsed-line.gateMs)/line.travelMs);
    const u=distanceFraction(time);
    const smooth=t=>{const v=clamp(t);return v*v*(3-2*v);};
    return {...profile(line,u),u,rearOpen:1-smooth(elapsed/line.gateMs),
      frontOpen:smooth((elapsed-line.gateMs-line.travelMs)/line.gateMs)};
  }
  function finishAt(line,ride){return ride.startedAt+line.travelMs+line.gateMs*2;}
  function aboard(line,player) {
    return player.alive&&Math.abs(player.x/units-line.x)<=line.width/2-.94&&
      Math.abs(player.y/units-line.startZ)<=line.length/2-.94&&
      Math.abs((player.groundHeight??player.height)-line.startHeight)<.2&&
      player.height>=line.startHeight-.1&&player.height<line.startHeight+1.5;
  }
  function updateSolids(map,pose) {
    let parts=partsByMap.get(map);
    if(!parts){parts=map.terrain.filter(s=>s.tramPart);partsByMap.set(map,parts);}
    for(const s of parts){
      const local=s.tramPart;
      const open=local.gate==='front'?pose.frontOpen:local.gate==='rear'?pose.rearOpen:0;
      s.y=(pose.z+local.z)*units;
      s.bottom=pose.height+local.bottom;s.top=pose.height+local.top;
      if(local.gate){
        s.width=local.leafWidth*(1-.96*open);
        s.x=local.side<0?local.hingeX:local.hingeX-s.width;
      }
    }
  }
  function carry(line,ride,p,now,pose) {
    if(!p?.alive||p.isBot||!ride?.riders.includes(p.id))return;
    if(ride.arrived&&!Number.isFinite(p.tramAt))return;
    const until=Math.min(now,finishAt(line,ride));
    const previous=p.tramAt??ride.startedAt;
    if(previous===until)return;
    const from=sample(line,ride,previous),to=pose||sample(line,ride,until);
    const dy=(to.z-from.z)*units,dh=to.height-from.height;
    const ground=p.groundHeight??p.height;
    p.y+=dy;p.height+=dh;p.groundHeight=ground+dh;
    if(Number.isFinite(p.jumpBase))p.jumpBase+=dh;
    if(until<finishAt(line,ride))p.ceilingHeight=to.height+line.headroom;
    else if(dh&&Number.isFinite(p.ceilingHeight))p.ceilingHeight+=dh;
    p.tramAt=until;
  }
  // While the interlock is engaged players can use the full floor, including
  // jumping at a window. Keep their centre inside the body even during a dash.
  function confine(line,ride,p,pose) {
    if(!ride||ride.arrived||!p?.alive||!ride.riders.includes(p.id))return;
    const center=pose||sample(line,ride,p.tramAt??ride.startedAt);
    const inset=.91,halfX=(line.width/2-inset)*units,halfZ=(line.length/2-inset)*units;
    p.x=Math.max(line.x*units-halfX,Math.min(line.x*units+halfX,p.x));
    p.y=Math.max(center.z*units-halfZ,Math.min(center.z*units+halfZ,p.y));
  }
  return {profile,sample,finishAt,aboard,updateSolids,carry,confine,gateBars,rayGate};
})();
if(typeof module!=='undefined'&&module.exports)module.exports=HarborTram;
else globalThis.HarborTram=HarborTram;
