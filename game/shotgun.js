const {traceShot}=require('./hitscan');

function shotgunPelletDamageAtDistance(distance) {
  // Full damage to 6 m, then lose one damage per pellet every 1.25 m.
  // Eight close pellets total 100 HP. Distant pellets bottom out at 1 HP.
  return Math.max(1,12.5-Math.max(0,distance-120)/25);
}

// Fixed-density disk, rotated per blast. Clients supply aim only, never pellets
// or damage. Each pellet independently tests cover, elevation, and allies.
function traceShotgun(shooter,angle,pitch,walls,players,canHit,map,random=Math.random,intercept) {
  const phase=random()*Math.PI*2,pellets=[],damage=new Map();
  for(let i=0;i<8;i++) {
    const radius=i===0?0:0.085*Math.sqrt(i/7),theta=phase+i*2.399963229728653;
    const shot=traceShot(shooter,angle+Math.cos(theta)*radius,walls,players,canHit,
      Math.max(-1.45,Math.min(1.45,pitch+Math.sin(theta)*radius)),map);
    intercept?.(shot);
    pellets.push(shot);
    if(shot.targetId) {
      const range=Math.hypot(shot.endX-shot.x,shot.endY-shot.y,(shot.endHeight-shot.height)/0.05);
      const amount=shotgunPelletDamageAtDistance(range);
      damage.set(shot.targetId,(damage.get(shot.targetId)||0)+amount);
    }
  }
  return {pellets,damage};
}
module.exports={traceShotgun,shotgunPelletDamageAtDistance};
