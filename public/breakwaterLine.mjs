import * as THREE from 'three';

const V=(x,y,z)=>new THREE.Vector3(x,y,z);
const TAU=Math.PI*2;
const WHEEL_HEIGHT=5.55;

// An outcrop exposes the same beds on opposite sides of the channel. Lay
// the grain in world height so the strata continue across the hollow.
function cliffMaterial(textures) {
  const size=512,canvas=document.createElement('canvas');canvas.width=canvas.height=size;
  const ctx=canvas.getContext('2d'),pixels=ctx.createImageData(size,size);
  let seed=183527;
  const random=()=>{seed=(Math.imul(seed,1664525)+1013904223)>>>0;return seed/4294967296;};
  const grids=[4,16,64].map(n=>({n,values:Float32Array.from({length:n*n},random)}));
  function noise(grid,x,y){
    const {n,values}=grid,xx=x*n/size,yy=y*n/size,i=Math.floor(xx),j=Math.floor(yy);
    let a=xx-i,b=yy-j;a=a*a*(3-2*a);b=b*b*(3-2*b);
    const at=(x,y)=>values[(x%n)+n*(y%n)];
    return (at(i,j)*(1-a)+at(i+1,j)*a)*(1-b)+(at(i,j+1)*(1-a)+at(i+1,j+1)*a)*b;
  }
  for(let y=0;y<size;y++)for(let x=0;x<size;x++){
    const wide=noise(grids[0],x,y),mid=noise(grids[1],x,y),mineral=noise(grids[2],x,y);
    const bed=y/size+wide*.105+mid*.017;
    const strata=Math.max(0,Math.cos(bed*TAU*8))**9;
    const value=168+wide*31+mid*27+mineral*18+random()*14-strata*(11+18*mid);
    const i=(x+y*size)*4;
    pixels.data[i]=value+2;pixels.data[i+1]=value;pixels.data[i+2]=value-3;pixels.data[i+3]=255;
  }
  ctx.putImageData(pixels,0,0);
  // Discontinuous joint sets break up the siltstone, with a thin sunlit lip.
  for(let i=0;i<25;i++){
    const x=random()*size,y=random()*size,length=22+random()*92,lean=random()*.9-.45;
    const path=[[x,y]];let xx=x,yy=y;
    for(let j=0;j<6;j++){xx+=length*.16*lean+(random()-.5)*8;yy+=length*.16*random();path.push([xx,yy]);}
    for(const dx of [-size,0,size])for(const dy of [-size,0,size]){
      for(const [shift,color] of [[1,'rgba(255,247,220,.23)'],[0,'rgba(45,38,30,.33)']]){
        ctx.beginPath();ctx.moveTo(x+dx+shift,y+dy);for(const [px,py] of path.slice(1))ctx.lineTo(px+dx+shift,py+dy);
        ctx.strokeStyle=color;ctx.lineWidth=.7;ctx.stroke();
      }
    }
  }
  const texture=new THREE.CanvasTexture(canvas);texture.colorSpace=THREE.SRGBColorSpace;
  texture.wrapS=texture.wrapT=THREE.RepeatWrapping;texture.anisotropy=4;textures.push(texture);
  return new THREE.MeshStandardMaterial({color:'#fff8e9',map:texture,roughness:.98,vertexColors:true,side:THREE.DoubleSide});
}

function geologicalArch(b,sections,material) {
  const xyz=[],rgb=[],uv=[],bands=[0,.14,.30,.48,.65,.83,1];
  const warm=new THREE.Color('#c1ac93'),damp=new THREE.Color('#617b77'),grass=new THREE.Color('#879576');
  const tint=new THREE.Color();
  function triangle(a,c,d,top=false){
    const avgX=(a[0]+c[0]+d[0])/3,end=a[0]===c[0]&&c[0]===d[0];
    for(const v of [a,c,d]){
      const [x,y,z]=v;xyz.push(x,y,z);
      const dampness=1-THREE.MathUtils.smoothstep(y,-.5,4.2);
      const ochre=.92+.06*Math.sin(y*.51+x*.12)+.035*Math.cos(avgX*.44+y*.23);
      tint.copy(warm).lerp(damp,dampness*.95).lerp(grass,top ? .60 : 0).multiplyScalar(ochre);
      rgb.push(tint.r,tint.g,tint.b);
      uv.push((end?z:x+(top?0:z*.21))/6.7,(top?z:y+x*.068)/6.7);
    }
  }
  function vertex(s,back,t){
    const y=s[3]+(s[4]-s[3])*t;
    // Shallow fissures recess into the collision envelope and vanish at its edges.
    const inset=Math.sin(t*Math.PI)*(.035+.085*(.5+.5*Math.sin(s[0]*.63+t*8)));
    return [s[0],y,back?s[2]-inset:s[1]+inset];
  }
  for(let i=1;i<sections.length;i++){
    const a=sections[i-1],c=sections[i];
    for(const side of [0,1])for(let j=1;j<bands.length;j++){
      const p=vertex(a,side,bands[j-1]),q=vertex(c,side,bands[j-1]),r=vertex(c,side,bands[j]),s=vertex(a,side,bands[j]);
      if(side){triangle(p,q,r);triangle(p,r,s);}else{triangle(p,r,q);triangle(p,s,r);}
    }
    for(const t of [0,1]){
      const p=vertex(a,0,t),q=vertex(c,0,t),r=vertex(c,1,t),s=vertex(a,1,t);
      if(t){triangle(p,r,q,true);triangle(p,s,r,true);}else{triangle(p,q,r);triangle(p,r,s);}
    }
  }
  for(const [s,reverse] of [[sections[0],false],[sections.at(-1),true]]){
    const p=vertex(s,0,0),q=vertex(s,1,0),r=vertex(s,1,1),t=vertex(s,0,1);
    if(reverse){triangle(p,r,q);triangle(p,t,r);}else{triangle(p,q,r);triangle(p,r,t);}
  }
  const g=new THREE.BufferGeometry();g.setAttribute('position',new THREE.Float32BufferAttribute(xyz,3));
  g.setAttribute('color',new THREE.Float32BufferAttribute(rgb,3));g.setAttribute('uv',new THREE.Float32BufferAttribute(uv,2));
  g.computeVertexNormals();b.shape(g,material,0,0,0);
}
function enamelSign(b,textures,x,y,z,w,h,angle,main,sub,dark='#174955'){
  const canvas=document.createElement('canvas');canvas.width=768;canvas.height=192;
  const c=canvas.getContext('2d');c.fillStyle=dark;c.fillRect(0,0,768,192);
  c.strokeStyle='#d0b278';c.lineWidth=3;c.strokeRect(7,7,754,178);c.textAlign='center';
  c.fillStyle='#ead7a8';c.font='600 24px sans-serif';c.fillText(sub,384,52);
  c.fillStyle='#ffedc9';c.font='bold 77px Georgia';c.fillText(main,384,138,716);
  for(const px of [19,749])for(const py of [19,173]){c.beginPath();c.arc(px,py,3,0,TAU);c.fill();}
  const texture=new THREE.CanvasTexture(canvas);texture.colorSpace=THREE.SRGBColorSpace;textures.push(texture);
  const mat=new THREE.MeshStandardMaterial({map:texture,roughness:.52,metalness:.08});
  b.shape(new THREE.PlaneGeometry(w,h),mat,x,y,z,[0,angle,0]);
}

export function createBreakwaterLine({root,map,b,build,m,textures,makeBell}) {
  const line=map.harbor.tram,motion=globalThis.HarborTram;
  const enamel=new THREE.MeshStandardMaterial({color:'#aa4536',roughness:.39,metalness:.24});
  const cream=new THREE.MeshStandardMaterial({color:'#f2dcad',roughness:.49,metalness:.15});
  const under=new THREE.MeshStandardMaterial({color:'#23464b',roughness:.44,metalness:.32});
  const glass=new THREE.MeshStandardMaterial({color:'#a2d9df',transparent:true,opacity:.21,depthWrite:false,
    roughness:.21,metalness:.12,side:THREE.DoubleSide});
  const car=new THREE.Group(),freight=new THREE.Group();root.add(car,freight);
  const leaves=[],bogies=[],wheels=[],signals=[],indicators=[];
  const width=line.width,length=line.length,h=line.headroom;
  const carriage=build(car);
  carriage.box(0,-.24,0,width,.40,length,under);
  carriage.box(0,-.032,0,width-.03,.064,length-.03,m.wood,3.2);
  for(const x of [-2.38,2.38])carriage.box(x,-.53,0,.22,.28,length-.3,m.iron);
  for(const side of [-1,1]){
    const x=side*(width/2-.09),z=side*(length/2-.1);
    carriage.box(x,.415,0,.18,.79,length-.2,enamel);
    carriage.box(x,.78,0,.202,.07,length-.2,cream);
    carriage.box(x,.12,0,.194,.07,length-.2,under);
    carriage.beam(V(x,1.067,-3.56),V(x,1.067,3.56),.086,.086,m.brass);
    for(const zz of [-3.58,3.58]){
      carriage.box(x,(h+.81)/2,zz,.15,h-.81,.15,under);
      carriage.box(x,1.13,zz,.175,.22,.175,m.brass);
    }
    for(const zz of [-2.3,0,2.3]){
      carriage.box(x,.93,zz,.055,.21,.09,m.brass);
      // Raised swages are on the outside of the painted coachwork.
      carriage.box(x+side*.099,.44,zz,.026,.46,1.53,enamel);
      carriage.box(x+side*.119,.45,zz,.018,.027,1.24,m.brass);
    }
    for(const edge of [-1,1]){
      carriage.box(edge*2.57,.565,z,1.04,1.11,.18,enamel);
      carriage.box(edge*2.57,1.12,z,1.09,.068,.208,m.brass);
      const hinge=new THREE.Group();hinge.position.set(edge*2.05,0,z);car.add(hinge);
      const gate=build(hinge),inward=-edge;
      for(const bar of motion.gateBars){
        gate.beam(V(inward*bar.ax,bar.ay,bar.z),V(inward*bar.bx,bar.by,bar.z),
          bar.width,bar.depth,bar.brass?m.brass:under);
      }
      gate.flush();leaves.push({group:hinge,rear:side>0});
    }
    carriage.box(0,h+.08,z,width+.16,.16,.32,cream);
    carriage.box(x,h+.08,0,.38,.16,length+.12,cream);
    carriage.box(x+side*.19,h+.075,0,.015,.055,length+.08,enamel);
  }
  for(const x of [-.62,.62])carriage.box(x,h+.085,0,.09,.14,length,cream);
  for(const [x,span] of [[-1.81,2.23],[0,1.12],[1.81,2.23]])carriage.box(x,h+.10,0,span,.035,length-.5,glass);
  for(const z of [-2.18,0,2.18])carriage.box(0,h+.04,z,width-.22,.075,.095,cream);
  // A three-lamp repeater sits on the right windshield pillar, clear of the view ahead.
  carriage.box(2.56,1.30,-3.57,.95,.23,.16,under);
  for(let i=0;i<3;i++){
    const mat=new THREE.MeshStandardMaterial({color:'#145b58',emissive:'#74ffcf',emissiveIntensity:0,roughness:.22});
    carriage.cyl(2.27+i*.29,1.30,-3.474,.075,.075,.033,mat,18,[Math.PI/2,0,0]);indicators.push(mat);
  }
  carriage.flush();

  function runningGear(group,floorHeight){
    const frame=build(group);
    for(const x of [-.62,.62]){
      frame.beam(V(x,floorHeight,1.7),V(x,WHEEL_HEIGHT-.20,.12),.11,.16,under);
      frame.beam(V(x,floorHeight,-1.7),V(x,WHEEL_HEIGHT-.20,-.12),.11,.16,under);
    }
    frame.cyl(0,WHEEL_HEIGHT-.20,0,.23,.23,1.65,m.brass,20,[0,0,Math.PI/2]);frame.flush();
    const truck=new THREE.Group();truck.position.y=WHEEL_HEIGHT;group.add(truck);bogies.push(truck);
    const hardware=build(truck);
    for(const x of [-.66,.66])hardware.box(x,.24,0,.12,.24,3.48,under);
    for(const z of [-1.42,1.42]){
      hardware.cyl(0,.24,z,.10,.10,1.57,m.brass,16,[0,0,Math.PI/2]);
      const axle=new THREE.Group();axle.position.set(0,.24,z);truck.add(axle);
      const wheel=build(axle);
      for(const x of [-.48,.48]){
        wheel.cyl(x,0,0,.24,.24,.17,m.iron,24,[0,0,Math.PI/2]);
        for(const dx of [-.095,.095])wheel.cyl(x+dx,0,0,.285,.285,.032,under,24,[0,0,Math.PI/2]);
        wheel.box(x+Math.sign(x)*.118,0,0,.018,.043,.36,m.brass);
      }
      wheel.flush();wheels.push({axle,freight:group===freight});
    }
    hardware.flush();
  }
  runningGear(car,h+.16);
  const wagon=build(freight);
  wagon.box(0,-.15,0,3.55,.31,4.5,under);
  for(const x of [-1.4,1.4])for(const z of [-1.86,1.86]){
    wagon.beam(V(x,0,z),V(x*.5,2.5,z*.8),.10,.12,under);
  }
  for(const z of [-1.4,0,1.4]){
    wagon.box(0,.6,z,2.58,1.15,1.24,m.wood,2.5);
    for(const x of [-.88,.88])wagon.box(x,1.19,z,.10,.05,1.28,m.iron);
  }
  for(const x of [-1.67,1.67])wagon.box(x,.65,0,.14,.25,4.38,enamel);
  wagon.flush();runningGear(freight,1.45);

  // The same sagged profile locates both wheelsets and the continuous ropes.
  for(const center of [line.x,line.freightX])for(const dx of [-.48,.48]){
    const curve=new THREE.Curve();
    curve.getPoint=(t,out=new THREE.Vector3())=>{
      const p=motion.profile(line,-.048+t*1.098);return out.set(center+dx,p.height+WHEEL_HEIGHT,p.z);
    };
    b.shape(new THREE.TubeGeometry(curve,50,.063,6,false),m.iron,0,0,0);
  }
  for(const [z,height] of [[229.6,line.startHeight],[94.9,line.endHeight]]){
    const top=height+6.55;
    for(const x of [24.8,34.2]){
      b.box(x,height+3.27,z,.42,6.55,.62,under);
      b.box(x,height+.18,z,.7,.34,.86,m.trim);
      b.beam(V(x,height+4.7,z),V(x+(x<29?1.45:-1.45),top-.13,z),.22,.26,under);
    }
    b.box(26.5,top,z,16.4,.36,.69,under);
    for(const x of [27.8,31.2])b.cyl(x,height+5.72,z,.034,.034,1.57,m.brass,9);
    b.beam(V(24.8,height+3.55,z),V(19.0,top-.05,z),.22,.27,under);
    const at=motion.profile(line,(z-line.startZ)/(line.endZ-line.startZ)).height+WHEEL_HEIGHT;
    for(const x of [line.x,line.freightX])for(const offset of [-.48,.48]){
      b.cyl(x+offset,at+.36,z,.36,.36,.22,m.brass,22,[0,0,Math.PI/2]);
      b.box(x+offset,top-.28,z,.15,Math.max(.3,Math.abs(top-at)),.17,m.iron);
    }
  }
  enamelSign(b,textures,29.5,30.21,229.97,5.6,.92,0,'PILOT QUAY','B R E A K W A T E R   L I N E');
  const boardZ=line.startZ+length/2+.10;
  b.box(25.21,26.96,boardZ,2.12,.88,.14,under);
  for(const x of [24.44,25.98])b.box(x,26.45,boardZ,.09,.65,.085,m.brass);
  enamelSign(b,textures,25.21,26.96,boardZ+.075,2.07,.83,0,'Pilot Quay','VIA NEEDLE ROCK');
  enamelSign(b,textures,29.5,29.0,244.23,8.1,1.45,Math.PI,'OUTER LIGHT','H A R B O R   R A I L W A Y');
  enamelSign(b,textures,29.5,10.29,95.27,5.6,.92,0,'PILOT QUAY','H A R B O R   R A I L W A Y');
  // Rounded pier fenders, platform nosings and ropes mark the two boarding edges.
  for(const [z,height] of [[line.startZ+length/2,line.startHeight],[line.endZ-length/2,line.endHeight]]){
    const inwards=z>150?1:-1;
    b.box(line.x,height+.012,z+inwards*.16,6.25,.024,.22,m.brass);
    for(const x of [26.05,32.95])b.box(x,height-.47,z,.39,.77,.29,m.wood,2.1);
  }
  for(const x of [22.5,36.5]){
    b.beam(V(x,24.2,229),V(x,18,233),.5,.7,m.trim);
    b.beam(V(x,24.2,238),V(x,15.9,232),.5,.7,m.trim);
  }
  geologicalArch(b,line.reef,cliffMaterial(textures));
  // This lantern stands on the lee shoulder of the arch the train actually enters.
  const lx=50.5,lz=172;
  b.cyl(lx,28.5,lz,2.45,2.85,1.7,m.trim,32);
  const towerBottom=29.35;
  for(let i=0;i<5;i++)b.cyl(lx,towerBottom+1.08+i*2.16,lz,2.08-(i+1)*.13,2.08-i*.13,2.16,i%2?enamel:cream,28);
  b.cyl(lx,40.32,lz,2.09,1.65,.39,under,28);
  for(let i=0;i<16;i++){
    const a=i*TAU/16,next=(i+1)*TAU/16;
    const x=lx+1.91*Math.cos(a),z=lz+1.91*Math.sin(a);
    b.cyl(x,40.85,z,.035,.040,.70,cream,8);
    b.beam(V(x,41.18,z),V(lx+1.91*Math.cos(next),41.18,lz+1.91*Math.sin(next)),.054,.054,cream);
  }
  b.cyl(lx,41.32,lz,1.28,1.31,1.6,glass,24);
  for(let i=0;i<10;i++){
    const a=i*TAU/10;b.box(lx+1.34*Math.cos(a),41.31,lz+1.34*Math.sin(a),.09,1.67,.09,under);
  }
  b.cyl(lx,42.55,lz,.16,1.78,.93,enamel,24);b.cyl(lx,43.38,lz,.045,.09,.95,m.brass,12);
  const lens=new THREE.Group();root.add(lens);lens.position.set(lx,41.34,lz);const optics=build(lens);
  optics.cyl(0,0,0,.43,.44,1.08,m.lamp,24);
  for(const side of [-1,1])optics.box(side*.49,0,0,.12,1.16,.87,m.brass);
  optics.flush();

  for(const bell of map.signalBells.filter(s=>s.channel)){
    const x=bell.x/20,z=bell.y/20,y=bell.height,side=x<line.x?-1:1,mast=x+side*1.65;
    b.cyl(mast,.08,z,1.5,2.08,3.1,m.foundation,12);
    b.cyl(mast,(y+2)/2,z,.18,.27,y+1.56,under,16);
    for(const hh of [2.1,3.05,4.0])b.cyl(mast,hh,z,.27,.29,.38,cream,16);
    b.beam(V(mast,y+1.7,z),V(x-.18*side,y+1.7,z),.17,.18,m.brass);
    b.beam(V(mast,y+.32,z),V(x,y+1.63,z),.11,.13,under);
    const pivot=new THREE.Group();root.add(pivot);pivot.position.set(x,y+1.62,z);
    const casting=makeBell(pivot,.99,1.58,m,map.harbor.bell.profile);casting.position.y=-2.02;
    b.box(mast,y-1.17,z,1.43,1.4,.14,cream,0,[0,0,Math.PI/4]);
    b.box(mast,y-1.17,z+.083,1.25,1.25,.04,enamel,0,[0,0,Math.PI/4]);
    for(let j=0;j<bell.channel;j++)b.box(mast+(j-(bell.channel-1)/2)*.29,y-1.17,z+.124,.12,.58,.043,cream);
    const arm=new THREE.Group();arm.position.set(mast,y+.26,z+.27);root.add(arm);const blade=build(arm);
    blade.box(side*.72,0,0,1.44,.23,.12,enamel);
    blade.box(side*1.04,0,.072,.28,.23,.038,cream);blade.flush();
    signals.push({bell,pivot,arm,side,at:-Infinity});
  }
  // A small flock banks across the wake as the carriage clears the rock.
  const birds=[];
  const birdMat=new THREE.MeshStandardMaterial({color:'#f1e4ca',side:THREE.DoubleSide,roughness:.86});
  const tipMat=new THREE.MeshStandardMaterial({color:'#435251',side:THREE.DoubleSide});
  for(let i=0;i<5;i++){
    const bird=new THREE.Group();root.add(bird);const body=build(bird);
    body.shape(new THREE.SphereGeometry(1,10,6),birdMat,0,0,0,null,V(.09,.092,.34));body.flush();
    const wings=[];
    for(const side of [-1,1]){
      const wing=new THREE.Group();bird.add(wing);const wingArt=build(wing);
      const triangle=(coords,mat)=>{
        const geo=new THREE.BufferGeometry();geo.setAttribute('position',new THREE.Float32BufferAttribute(coords,3));
        geo.computeVertexNormals();wingArt.shape(geo,mat,0,0,0);
      };
      triangle([0,.02,-.17,side*.67,.16,-.06,side*.40,-.02,.19],birdMat);
      triangle([side*.40,-.02,.19,side*.67,.16,-.06,side*1.03,.09,.28],tipMat);
      wingArt.flush();wings.push(wing);
    }
    birds.push({bird,wings});
  }
  return {occluders:[...car.children.filter(c=>c.isMesh),...leaves.flatMap(l=>l.group.children)],
    ring(id,at){const target=signals.find(s=>s.bell.id===id);if(target)target.at=at;},
    update(now,ride){
      const p=motion.sample(line,ride,now),q=motion.profile(line,1-p.u);
      car.position.set(line.x,p.height,p.z);freight.position.set(line.freightX,q.height,q.z);
      for(const [i,u] of [p.u,1-p.u].entries()){
        const slope=(line.endHeight-line.startHeight-4*line.sag*(1-2*u))/(line.endZ-line.startZ);
        bogies[i].rotation.x=-Math.atan(slope);
      }
      for(const w of wheels)w.axle.rotation.x=(w.freight?-1:1)*p.u*(line.startZ-line.endZ)/.24;
      for(const leaf of leaves)leaf.group.scale.x=1-.96*(leaf.rear?p.rearOpen:p.frontOpen);
      lens.rotation.y=(now%12000)/12000*TAU;
      for(let i=0;i<signals.length;i++){
        const s=signals[i],elapsed=(now-s.at)/1000;
        const marked=ride?.signals.includes(s.bell.channel);
        s.pivot.rotation.z=elapsed>=0&&elapsed<3?Math.sin(elapsed*10)*.14*Math.exp(-elapsed*1.6):0;
        const lift=marked?(Number.isFinite(s.at)?THREE.MathUtils.smoothstep(elapsed,0,.48):1):0;
        s.arm.rotation.z=s.side*(-1.28+lift*1.49);indicators[i].emissiveIntensity=marked?1.05:0;
      }
      const time=(now%24000)/1000;
      for(let i=0;i<birds.length;i++){
        const a=time/24*TAU+i*.21,{bird,wings}=birds[i];
        bird.position.set(42+Math.sin(a)*11+i*.6,8.6+i*.47+Math.sin(2*a+i)*.52,147+Math.cos(a)*8+i*1.15);
        bird.rotation.y=Math.atan2(-11*Math.cos(a),8*Math.sin(a));bird.rotation.z=.12*Math.sin(a);
        const flap=.14+Math.sin(time*4+i)*.18;wings[0].rotation.z=-flap;wings[1].rotation.z=flap;
      }
    }};
}
