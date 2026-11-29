import * as THREE from 'three';
import './harborTram.js';
import {mergeGeometries} from 'three/addons/utils/BufferGeometryUtils.js';
import {createHarborCreature} from './harborCreatures.mjs';
import {createBreakwaterLine} from './breakwaterLine.mjs';

const V=(x,y,z)=>new THREE.Vector3(x,y,z);
const TAU=Math.PI*2;

function seeded(seed) {
  return ()=>{seed=(Math.imul(1664525,seed)+1013904223)>>>0;return seed/4294967296;};
}
function canvasMap(width,height,paint,repeat=true) {
  const canvas=document.createElement('canvas');
  canvas.width=width;canvas.height=height;paint(canvas.getContext('2d'),width,height);
  const texture=new THREE.CanvasTexture(canvas);texture.colorSpace=THREE.SRGBColorSpace;
  if(repeat)texture.wrapS=texture.wrapT=THREE.RepeatWrapping;
  texture.anisotropy=4;return texture;
}
function masonry(floor=false,glaze=false) {
  const rand=seeded(glaze?74:floor?189:381);
  return canvasMap(512,512,(c,w,h)=>{
    c.fillStyle=glaze?'#344f59':floor?'#ac9b81':'#a79579';c.fillRect(0,0,w,h);
    const rows=glaze?12:floor?6:8,rh=h/rows;
    for(let row=0;row<rows;row++){
      const count=glaze?12:floor?4:5,bw=w/count;
      for(let col=-1;col<count;col++){
        const x=(col+(row%2)*.5)*bw,y=row*rh,k=rand();
        c.fillStyle=glaze?'hsl('+Math.round(210+k*8)+' 58% '+(25+k*10)+'%)':
          'hsl('+(36+k*4)+' '+(floor?26:33)+'% '+((floor?69:68)+k*10)+'%)';
        c.fillRect(x+.8,y+.8,bw-1.6,rh-1.8);
        c.fillStyle=glaze?'rgba(191,224,234,.16)':'rgba(255,246,210,.31)';
        c.fillRect(x+1,y+1,bw-2,1.5);
        c.fillStyle='rgba(66,54,42,.12)';c.fillRect(x+1,y+rh-2.6,bw-2,1.3);
      }
    }
    for(let i=0;i<11000;i++){
      c.fillStyle=rand()>.5?'rgba(255,249,222,.095)':'rgba(72,57,38,.073)';
      c.fillRect(rand()*w,rand()*h,rand()*2.4+.3,.4+rand()*1.2);
    }
  });
}
function woodTexture() {
  const r=seeded(810);return canvasMap(256,512,(c,w,h)=>{
    c.fillStyle='#97724b';c.fillRect(0,0,w,h);
    for(let i=0;i<510;i++){
      const x=r()*w,y=r()*h;c.strokeStyle=r()>.4?'rgba(58,40,24,.18)':'rgba(240,213,163,.21)';
      c.lineWidth=r()*1.3+.3;c.beginPath();c.moveTo(x,y);c.quadraticCurveTo(x+4,y+40,x+1,y+70+r()*100);c.stroke();
    }
    for(let i=0;i<7;i++){c.fillStyle='#5e513f';c.fillRect(i*w/7,0,1.5,h);}
  });
}
function bronzeCast() {
  const r=seeded(1936);return canvasMap(512,512,(c,w,h)=>{
    const g=c.createLinearGradient(0,0,0,h);
    for(const [stop,color] of [[0,'#7b754b'],[.12,'#59847b'],[.36,'#47776e'],[.64,'#4d8d83'],[.84,'#566f5c'],[.95,'#957e4e'],[1,'#aa8853']])g.addColorStop(stop,color);
    c.fillStyle=g;c.fillRect(0,0,w,h);
    for(let i=0;i<7000;i++){const x=r()*w,y=r()*h;c.fillStyle=r()>.48?'rgba(173,201,153,.12)':'rgba(40,64,52,.09)';
      c.fillRect(x,y,.3+r()*2,.6+r()*7);}
  });
}
function tideFrieze(){
  return canvasMap(512,64,(c,w,h)=>{
    c.fillStyle='#214f77';c.fillRect(0,0,w,h);c.strokeStyle='#edcd83';c.lineWidth=2;
    for(const y of [4,59]){c.beginPath();c.moveTo(0,y);c.lineTo(w,y);c.stroke();}
    for(let x=0;x<w+32;x+=64){
      c.beginPath();c.moveTo(x-32,35);c.bezierCurveTo(x-8,32,x-12,11,x+1,14);
      c.bezierCurveTo(x+13,17,x+5,31,x,26);c.bezierCurveTo(x+6,39,x+15,46,x+32,35);c.stroke();
      c.beginPath();c.moveTo(x+26,20);c.lineTo(x+30,15);c.lineTo(x+34,20);c.lineTo(x+30,25);c.closePath();c.stroke();
    }
  });
}
// Static objects are assembled in local metres and batched once per material.
// Project texture coordinates in metres so a tall pier keeps its masonry scale.
function builder(group) {
  const buckets=new Map();
  function shape(geo,mat,x,y,z,rotation=null,scale=null,tile=0) {
    const m=new THREE.Matrix4().compose(V(x,y,z),rotation?.isQuaternion?rotation:
      new THREE.Quaternion().setFromEuler(new THREE.Euler(...(rotation||[0,0,0]))),scale||V(1,1,1));
    if(geo.index){const original=geo;geo=geo.toNonIndexed();original.dispose();}
    geo.applyMatrix4(m);
    if(tile&&mat.map) {
      const p=geo.attributes.position,n=geo.attributes.normal,uv=geo.attributes.uv;
      for(let i=0;i<p.count;i++){
        const a=Math.abs(n.getX(i)),b=Math.abs(n.getY(i)),d=Math.abs(n.getZ(i));
        uv.setXY(i,(a>d&&a>b?p.getZ(i):p.getX(i))/tile,(b>=a&&b>=d?p.getZ(i):p.getY(i))/tile);
      }
    }
    if(!mat.map)geo.deleteAttribute('uv');
    if(!mat.vertexColors)geo.deleteAttribute('color');
    if(!buckets.has(mat))buckets.set(mat,[]);buckets.get(mat).push(geo);
  }
  const box=(x,y,z,w,h,d,mat,tile=0,rotation=null)=>shape(new THREE.BoxGeometry(w,h,d),mat,x,y,z,rotation,null,tile);
  const cyl=(x,y,z,rTop,rBase,height,mat,sides=16,rotation=null)=>shape(
    new THREE.CylinderGeometry(rTop,rBase,height,sides),mat,x,y,z,rotation);
  const beam=(a,b,w,d,mat)=>{const dir=b.clone().sub(a),q=new THREE.Quaternion().setFromUnitVectors(V(0,1,0),dir.clone().normalize());
    shape(new THREE.BoxGeometry(w,dir.length(),d),mat,(a.x+b.x)/2,(a.y+b.y)/2,(a.z+b.z)/2,q);};
  function flush() {
    for(const [mat,geos] of buckets){
      const geometry=mergeGeometries(geos);geos.forEach(g=>g.dispose());
      const mesh=new THREE.Mesh(geometry,mat);mesh.castShadow=true;mesh.receiveShadow=true;group.add(mesh);
    }
    buckets.clear();
  }
  return {shape,box,cyl,beam,flush};
}
function masonryArch(b,a,m) {
  const {x,z,spring,rise,span,width,cap,along}=a,R=span/2,alongX=along==='x';
  const place=(shape,mat,depth,offset=0)=>{
    const geo=new THREE.ExtrudeGeometry(shape,{depth,bevelEnabled:false,curveSegments:24});
    geo.translate(0,0,-depth/2);
    b.shape(geo,mat,x+(alongX?0:offset),spring,z+(alongX?offset:0),alongX?null:[0,Math.PI/2,0],null,5);
  };
  const body=new THREE.Shape();body.moveTo(-R,cap-spring);body.lineTo(-R,0);
  for(let i=0;i<=36;i++){const t=Math.PI*(1-i/36);body.lineTo(R*Math.cos(t),rise*Math.sin(t));}
  body.lineTo(R,cap-spring);body.closePath();place(body,m.stone,width);
  const band=Math.min(.6,span*.052);
  for(let i=0;i<17;i++){
    const lo=i*Math.PI/17+.006,hi=(i+1)*Math.PI/17-.006,keystone=i===8?.17:0;
    const s=new THREE.Shape();
    s.moveTo(R*Math.cos(lo),rise*Math.sin(lo));s.lineTo(R*Math.cos(hi),rise*Math.sin(hi));
    s.lineTo((R+band)*Math.cos(hi),(rise+band+keystone)*Math.sin(hi));
    s.lineTo((R+band)*Math.cos(lo),(rise+band+keystone)*Math.sin(lo));s.closePath();
    for(const sign of [-1,1])place(s,i%3===1?m.cap:m.trim,.13,sign*(width/2+.057));
  }
}
function makeBell(parent,rad,height,m,bellProfile,grand=false) {
  const g=new THREE.Group();parent.add(g);
  const outer=bellProfile.map(([r,y])=>new THREE.Vector2(r*rad,y*height));
  const inner=[new THREE.Vector2(.02,height*.9),...bellProfile.slice(0,-4).reverse().map(([r,y])=>new THREE.Vector2((r-.072)*rad,Math.max(0,y*height)))];
  const b=builder(g);
  b.shape(new THREE.LatheGeometry(outer,grand?80:32),m.patina,0,0,0);
  b.shape(new THREE.LatheGeometry(inner,grand?80:32),m.bronzeDark,0,0,0);
  b.shape(new THREE.LatheGeometry([new THREE.Vector2(.888*rad,0),new THREE.Vector2(.96*rad,0)],grand?80:32),m.brass,0,0,0);
  for(const [y,r] of [[.042,1],[.093,.958],[.772,.494],[.814,.474],[.874,.39]]){
    const ring=new THREE.TorusGeometry(r*rad,.012*rad,7,grand?80:32);
    b.shape(ring,m.brass,0,y*height,0,[Math.PI/2,0,0]);
  }
  if(grand){
    // An inlaid compass frieze follows the curvature of the casting.
    for(let i=0;i<32;i++){
      const t=i*TAU/32,near=t-TAU/76,far=t+TAU/76;
      const on=(a,r,h)=>V(Math.sin(a)*r*rad,h*height,Math.cos(a)*r*rad);
      b.beam(on(near,.745,.248),on(t,.69,.312),.07,.07,m.brass);
      b.beam(on(t,.69,.312),on(far,.745,.248),.07,.07,m.brass);
    }
  }
  b.cyl(0,height*1.035,0,rad*.135,rad*.14,height*.1,m.brass);
  b.cyl(0,height*.41,0,rad*.027,rad*.035,height*.93,m.iron);
  b.shape(new THREE.SphereGeometry(rad*.115,20,14),m.brass,0,-height*.055,0);
  b.flush();return g;
}
// Bake the waterline of each connected rock foot. The gap under the arch is
// clear water, and surf follows the actual front, back and tips of both feet.
function bakeShoreline(sections,water) {
  const outlines=[];let run;
  for(let i=1;i<sections.length;i++){
    const a=sections[i-1],b=sections[i];let lo=0,hi=1;
    for(const [left,right] of [[water-a[3],water-b[3]],[a[4]-water,b[4]-water]]){
      if(left<0&&right<0){hi=-1;break;}
      if(left<0)lo=Math.max(lo,-left/(right-left));else if(right<0)hi=Math.min(hi,left/(left-right));
    }
    if(hi<=lo){run=null;continue;}
    const at=t=>[0,1,2].map(j=>a[j]+(b[j]-a[j])*t);
    if(!run){run=[at(lo)];outlines.push(run);}
    run.push(at(hi));if(hi<1)run=null;
  }
  const edges=[],vertices=outlines.flat();
  for(const coast of outlines){
    const loop=[...coast.map(([x,z])=>[x,z]),...coast.map(([x,,z])=>[x,z]).reverse()];
    for(let i=0;i<loop.length;i++){
      const [x,z]=loop[i],[nextX,nextZ]=loop[(i+1)%loop.length],dx=nextX-x,dz=nextZ-z;
      edges.push([x,z,dx,dz,1/(dx*dx+dz*dz||1)]);
    }
  }
  const minX=Math.min(...vertices.map(v=>v[0]),0)-4,minZ=Math.min(...vertices.map(v=>v[1]),sections[0]?.[1]??0)-4;
  const w=Math.max(...vertices.map(v=>v[0]),0)+4-minX,h=Math.max(...vertices.map(v=>v[2]),minZ)+4-minZ;
  const cols=256,rows=64,data=new Uint8Array(cols*rows);
  for(let j=0;j<rows;j++)for(let i=0;i<cols;i++){
    const px=minX+(i+.5)*w/cols,pz=minZ+(j+.5)*h/rows;let squared=9;
    for(const [x,z,dx,dz,inv] of edges){
      const t=Math.max(0,Math.min(1,((px-x)*dx+(pz-z)*dz)*inv));
      squared=Math.min(squared,(px-x-t*dx)**2+(pz-z-t*dz)**2);
    }
    data[j*cols+i]=Math.round(85*Math.sqrt(squared));
  }
  const texture=new THREE.DataTexture(data,cols,rows,THREE.RedFormat);
  texture.minFilter=texture.magFilter=THREE.LinearFilter;texture.needsUpdate=true;
  return {texture,minX,minZ,w,h};
}
function harborWeather(root,waterHeight,reef,textures) {
  const noise=`
    float hash(vec2 p){return fract(sin(dot(p,vec2(127.1,311.7)))*43758.5453);}
    float noise2(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);
      return mix(mix(hash(i),hash(i+vec2(1,0)),f.x),mix(hash(i+vec2(0,1)),hash(i+1.),f.x),f.y);}
    float cloud(vec2 p){return noise2(p)*.55+noise2(p*2.13)*.28+noise2(p*4.73)*.17;}
  `;
  const sky=new THREE.Mesh(new THREE.SphereGeometry(310,32,16),new THREE.ShaderMaterial({
    side:THREE.BackSide,depthWrite:false,vertexShader:
      'varying vec3 dir; void main(){dir=position;gl_Position=projectionMatrix*vec4(mat3(viewMatrix)*position,1.);gl_Position.z=gl_Position.w;}',
    fragmentShader:`varying vec3 dir;${noise}
    void main(){vec3 d=normalize(dir);float y=max(d.y,0.);
      vec3 c=mix(vec3(.79,.89,.89),vec3(.14,.43,.72),smoothstep(.0,.70,y));
      vec2 p=d.xz/max(.035,y+.11)*1.8;float clouds=cloud(p);
      c=mix(c,vec3(.94,.94,.87),smoothstep(.55,.73,clouds)*smoothstep(-.035,.12,d.y)*.87);
      gl_FragColor=vec4(c,1.);
      #include <colorspace_fragment>
    }`}));
  sky.frustumCulled=false;sky.renderOrder=-5;root.add(sky);
  const shore=bakeShoreline(reef,waterHeight);textures.push(shore.texture);
  const sea=new THREE.Mesh(new THREE.PlaneGeometry(840,840,1,1),new THREE.ShaderMaterial({
    uniforms:{t:{value:0},shoreline:{value:shore.texture},shoreBounds:{value:new THREE.Vector4(
      root.position.x+shore.minX,root.position.z+shore.minZ,shore.w,shore.h)}},
    vertexShader:'varying vec3 pos;void main(){pos=(modelMatrix*vec4(position,1.)).xyz;gl_Position=projectionMatrix*viewMatrix*vec4(pos,1.);}',
    fragmentShader:`uniform float t;uniform sampler2D shoreline;uniform vec4 shoreBounds;varying vec3 pos;${noise}
      void main(){vec2 p=pos.xz;float swell=sin(dot(p,vec2(.21,.29))+t*.73);
        float line=sin(p.x*1.5+p.y*2.2+2.3*swell+t*1.8);
        float fine=sin(p.y*4.2-p.x*.5+3.*swell-t*1.3);
        float fade=1.-smoothstep(.25,2.8,length(fwidth(p)));
        float foam=smoothstep(.83,.995,.64*line+.36*fine)*fade;
        vec3 c=mix(vec3(.017,.165,.22),vec3(.038,.32,.36),.22+.48*cloud(p*.075)+.15*swell);
        c+=vec3(.22,.31,.29)*foam;
        float ledge=3.*texture2D(shoreline,(p-shoreBounds.xy)/shoreBounds.zw).r;
        float flecks=cloud(p*1.35+vec2(t*.12,0.));
        float surge=.65+.29*sin(t*1.43+p.x*.28)+.29*swell;
        float breaker=1.-smoothstep(.09,.56,abs(ledge-surge-flecks*.32));
        c=mix(c,vec3(.64,.79,.73),(1.-smoothstep(.1,2.1,ledge))*(.16+breaker*.69)*flecks);
        float farSea=smoothstep(70.,205.,length(cameraPosition.xz-pos.xz));
        gl_FragColor=vec4(mix(c,vec3(.62,.78,.82),farSea*.94),1.);
        #include <colorspace_fragment>
      }`}));
  sea.rotation.x=-Math.PI/2;sea.position.set(60,waterHeight,116);sea.receiveShadow=false;root.add(sea);
  return sea.material.uniforms.t;
}
function backgroundShore(b,m) {
  const rng=seeded(452);
  // A layered low coast brackets the shipping channel, leaving the ferry's
  // route open at the horizon. Facets are baked into two continuous ridges.
  for(const [cx,cz,length,orient] of [[189,-16,100,.32],[222,162,100,-.58],[-63,25,120,1.3]]){
    const pts=[],cols=[],uv=[];const cos=Math.cos(orient),sin=Math.sin(orient);
    const pos=(i,band,h)=>{const u=i*length/24-length/2,v=band;return [cx+u*cos-v*sin,h,cz+u*sin+v*cos];};
    let prev;
    for(let i=0;i<=24;i++){
      const envelope=Math.sin(Math.PI*i/24);const v=[pos(i,0,-2),pos(i,4,(2+rng()*5)*envelope),pos(i,16,(8+rng()*13)*envelope),pos(i,33,(9+rng()*13)*envelope)];
      if(prev)for(let j=0;j<3;j++)for(const tri of [[prev[j],v[j+1],v[j]],[prev[j],prev[j+1],v[j+1]]]){
        const color=new THREE.Color(j===0?'#acbcb1':j===1?'#809a91':'#8fa59c').multiplyScalar(.92+rng()*.12);
        for(const p of tri){pts.push(...p);cols.push(color.r,color.g,color.b);uv.push(0,0);}
      }
      prev=v;
    }
    const geo=new THREE.BufferGeometry();geo.setAttribute('position',new THREE.Float32BufferAttribute(pts,3));
    geo.setAttribute('color',new THREE.Float32BufferAttribute(cols,3));geo.setAttribute('uv',new THREE.Float32BufferAttribute(uv,2));geo.computeVertexNormals();
    b.shape(geo,m.shore,0,0,0);
  }
  // Terraced pilot cottages overlook the shipping lane. Gables, sill heights
  // and eaves follow the same pitched roof section on every house.
  const lime=new THREE.MeshStandardMaterial({color:'#e5cfab',roughness:.93});
  const ochre=new THREE.MeshStandardMaterial({color:'#d7af82',roughness:.91});
  const slate=new THREE.MeshStandardMaterial({color:'#586e72',roughness:.86});
  for(let row=0;row<5;row++){
    const street=3.4+row*2.13,length=row===4?23:96.7,edge=-1.7-row*9,z=8.1+length/2;
    b.box(edge-6.3,(street-3)/2,z,12.6,street+3,length,m.foundation,4.6);
    b.box(edge-6.3,street+.13,z,12.76,.26,length+.16,m.trim);
    if(row===0)for(let j=0;j<8;j++){
      const pz=15+j*11.7;
      b.box(edge+.10,1.03,pz,.32,3.55,.39,m.wood,2);
      b.box(edge+.105,2.29,pz,.34,.15,.43,m.iron);
    }
  }
  function windowAt(x,y,z,side){
    b.box(x,y,z,side?.09:1.03,1.36,side?1.03:.09,m.darkBlue);
    b.box(x+(side?.06:0),y-.05,z+(side?0:.06),side?.04:.068,1.16,side?.068:.04,m.cap);
    b.box(x,y-.72,z,side?.23:1.25,.12,side?1.25:.23,m.trim);
  }
  for(let i=0;i<29;i++){
    const row=Math.floor(i/7),x=-9-row*9+rng()*1.6,z=16+(i%7)*13+rng()*2.4;
    const w=6+rng()*1.4,d=7.5+rng()*1.8,eave=8.1+row*2.25+rng()*2.6,rise=1.6+rng()*.58;
    const facade=[lime,m.distantStone,ochre,lime][i%4],roof=i%6===1?slate:m.terra,street=3.66+row*2.13;
    b.box(x,(eave+street)/2,z,w,eave-street,d,facade);
    const gable=new THREE.Shape();gable.moveTo(-w/2,0);gable.lineTo(w/2,0);gable.lineTo(0,rise);gable.closePath();
    const prism=new THREE.ExtrudeGeometry(gable,{depth:d,bevelEnabled:false});
    b.shape(prism,facade,x,eave,z-d/2);
    const slope=Math.atan2(rise,w/2),panel=Math.hypot(w/2+.25,rise+.12);
    for(const side of [-1,1]){
      b.box(x+side*(w/4+.10),eave+rise*.49,z,panel,.12,d+.54,roof,0,[0,0,-side*slope]);
      b.box(x+side*(w/2+.22),eave-.02,z,.18,.14,d+.50,m.trim);
    }
    b.box(x,eave+rise+.08,z,.17,.16,d+.56,roof);
    if(i%3!==1){b.box(x-.93,eave+rise+.13,z+d*.25,.45,1.55,.53,m.trim);
      b.box(x-.93,eave+rise+.9,z+d*.25,.60,.15,.67,roof);}
    for(const offset of [-d*.24,d*.24])windowAt(x+w/2+.045,eave-1.55,z+offset,true);
    for(const offset of [-w*.23,w*.23])windowAt(x+offset,eave-1.55,z+d/2+.045,false);
    b.box(x+w/2+.062,street+.96,z,.13,1.92,1.06,m.wood,1.6);
    windowAt(x+w*.20,street+1.4,z+d/2+.045,false);
  }
  // The harbor light has a lens room and a daymark painted into its shaft.
  const lx=169,lz=31;b.cyl(lx,1,lz,5.4,8,4,m.distantStone,12);
  b.cyl(lx,8.8,lz,1.8,3.1,12,m.trim,24);b.cyl(lx,12.1,lz,2.03,2.2,2.2,m.terra,24);
  b.cyl(lx,15.1,lz,2.35,2.4,.7,m.iron,20);b.cyl(lx,16.7,lz,1.4,1.5,2.6,m.lamp,12);
  b.cyl(lx,18.8,lz,.12,2.2,1.65,m.blue,16);
}
function ferryModel(m){
  const group=new THREE.Group(),b=builder(group);
  const outline=new THREE.Shape();outline.moveTo(-9,0);outline.quadraticCurveTo(-7,-2.4,-4,-2.6);
  outline.lineTo(5,-2.6);outline.quadraticCurveTo(8,-2.15,10.5,0);outline.quadraticCurveTo(8,2.15,5,2.6);
  outline.lineTo(-4,2.6);outline.quadraticCurveTo(-7,2.4,-9,0);
  const hull=new THREE.ExtrudeGeometry(outline,{depth:1.65,bevelEnabled:true,bevelSize:.23,bevelThickness:.3,bevelSegments:2,curveSegments:12});
  b.shape(hull,m.darkBlue,0,1.4,0,[Math.PI/2,0,0]);
  b.box(-.4,2.05,0,10,1.3,4.1,m.trim);b.box(1.2,3.25,0,5,1.25,3,m.cap);
  for(let i=0;i<7;i++)for(const sign of [-1,1])b.box(-4.5+i*1.35,2.18,sign*2.07,.93,.61,.08,m.blue);
  b.box(1.5,3.43,0,4.6,.65,3.03,m.darkBlue);b.box(.65,4.04,0,6,.22,3.35,m.trim);
  b.cyl(-2.6,4.3,0,.7,.8,3.4,m.terra);b.cyl(-2.6,5.9,0,.74,.74,.5,m.iron);
  b.cyl(4.6,5,0,.045,.09,5.1,m.brass);b.flush();return group;
}
export function createBelsEnvironment(map,walls) {
  const root=new THREE.Group();root.name='the-bels-harbor';root.position.set(-22.5,0,-15);
  const standard=(color,options={})=>new THREE.MeshStandardMaterial({color,roughness:.8,...options});
  const textures=[masonry(),masonry(true),masonry(false,true),woodTexture(),bronzeCast(),tideFrieze()];
  root.userData.ownedTextures=textures;
  const m={
    stone:standard('#fff5de',{map:textures[0]}),pave:standard('#fffaed',{map:textures[1]}),
    blue:standard('#e0efff',{map:textures[2],roughness:.4}),trim:standard('#dfc89f'),cap:standard('#f1dfb9'),
    darkBlue:standard('#184862'),terra:standard('#a65337'),foundation:standard('#a9a38a',{map:textures[0]}),
    wood:standard('#e7c8a6',{map:textures[3]}),iron:standard('#374b50',{metalness:.27}),
    bronzeDark:standard('#494b39',{metalness:.38}),brass:standard('#c49b57',{metalness:.37,roughness:.31}),
    patina:standard('#e7e9c6',{map:textures[4],metalness:.29,roughness:.42}),band:standard('#fff6de',{map:textures[5]}),
    lamp:new THREE.MeshBasicMaterial({color:'#ffe7ab'}),distantStone:standard('#c9c2a9'),
    shore:standard('#ffffff',{vertexColors:true,side:THREE.DoubleSide}),nest:standard('#975954'),shell:standard('#daa383')
  };
  const fixed=builder(root),time=harborWeather(root,map.harbor.waterHeight,map.harbor.tram?.reef||[],textures);
  const bridgeGroup=new THREE.Group();root.add(bridgeGroup);
  const bridge=map.harbor.bridge;bridgeGroup.position.set(0,bridge.pivotHeight,bridge.pivotZ);
  const movable=new THREE.Group();bridgeGroup.add(movable);movable.position.set(0,-bridge.pivotHeight,-bridge.pivotZ);
  const bridgeArt=builder(movable);
  const gate=new THREE.Group();root.add(gate);const gateArt=builder(gate);
  function railing(b,s,x,z,w,d){
    const along=w>d,len=Math.max(w,d),n=Math.max(1,Math.ceil(len/2.4)),h=s.top-s.bottom;
    const at=(u,level)=>V(x+(along?u:w/2),s.bottom+(s.rise||0)*(s.reverse?1-u/len:u/len)+level,z+(along?d/2:u));
    for(const level of [h-.05,.47])b.beam(at(.05,level),at(len-.05,level),.11,.11,level>.5?m.brass:m.iron);
    for(let i=0;i<=n;i++){
      const c=at(.085+(len-.17)*i/n,h/2);b.box(c.x,c.y,c.z,.14,h,.14,m.iron);
    }
  }
  function stairs(b,s,x,z,w,d){
    const along=s.axis==='x',len=along?w:d,step=len/s.steps,rise=(s.top-s.bottom)/s.steps;
    const profile=new THREE.Shape();
    profile.moveTo(0,-s.structureDepth);profile.lineTo(len,s.top-s.bottom-s.structureDepth);
    for(let i=s.steps;i>0;i--){profile.lineTo(i*step,i*rise);profile.lineTo((i-1)*step,i*rise);}
    profile.closePath();
    const geo=new THREE.ExtrudeGeometry(profile,{depth:along?d:w,bevelEnabled:false});
    const yaw=along?(s.reverse?Math.PI:0):(s.reverse?Math.PI/2:-Math.PI/2);
    b.shape(geo,s.finish==='timber'?m.wood:m.pave,x+(along?s.reverse:!s.reverse)*w,s.bottom,
      z+(s.reverse?d:0),[0,yaw,0],null,4);
    for(let i=0;i<s.steps;i++){
      const high=s.bottom+(i+1)*rise,center=(s.reverse?s.steps-i-.5:i+.5)*step;
      const cx=x+(along?center:w/2),cz=z+(along?d/2:center);
      const nose=(s.reverse?1:-1)*(step/2-.043);
      b.box(cx+(along?nose:0),high+.008,cz+(along?0:nose),along?.065:w-.18,.016,along?d-.18:.065,m.brass);
    }
  }
  for(const s of [...map.terrain,...walls]){
    const x=s.x*.05,z=s.y*.05,w=s.width*.05,d=s.height*.05,h=s.top-s.bottom;
    const b=s.dynamicId===bridge.id?bridgeArt:fixed;
    if(['arch-collision','bridge-stop','bell-collision','tram','reef','line-structure'].includes(s.finish))continue;
    if(s.kind==='ramp'){stairs(b,s,x,z,w,d);continue;}
    if(s.finish==='rail'){railing(b,s,x,z,w,d);continue;}
    if(s.finish==='truss'){
      const h=(s.top+s.bottom)/2,low=V(x+w/2,h,s.reverse?z+d:z),high=V(x+w/2,h+s.rise,s.reverse?z:z+d);
      b.beam(low,high,w,.20,m.iron);continue;
    }
    if(s.finish==='bollard'){
      b.cyl(x+w/2,s.bottom+.1,z+d/2,.47,.49,.2,m.iron);
      b.cyl(x+w/2,s.bottom+.46,z+d/2,.23,.33,.67,m.iron);
      b.cyl(x+w/2,s.top-.08,z+d/2,.39,.32,.19,m.brass);
      continue;
    }
    if(s.kind==='strikeDoor'){
      gateArt.box(x+w/2,s.top-.15,z+d/2,w,.3,.32,m.iron);
      gateArt.box(x+w/2,s.bottom+.38,z+d/2,w,.19,.31,m.iron);
      for(let i=0;i<24;i++)gateArt.box(x+(i+.5)*w/24,(s.top+s.bottom)/2,z+d/2,.082,h,.13,m.brass);
      continue;
    }
    if(s.kind==='deck') {
      const timber=['timber','bridge','netting','workbench'].includes(s.finish);
      const edge=timber?m.wood:s.top<10?m.foundation:m.stone,skin=Math.min(.24,h*.35);
      b.box(x+w/2,s.bottom+(h-skin)/2,z+d/2,w,h-skin,d,edge,timber?4:5);
      b.box(x+w/2,s.top-skin/2,z+d/2,w,skin,d,timber?m.wood:m.pave,timber?3.8:5);
      continue;
    }
    if(s.finish==='weight-chase'){
      for(const dx of [.12,w-.12])for(const dz of [.1,d-.1])
        b.box(x+dx,s.bottom+h/2,z+dz,.22,h,.22,m.iron);
      continue;
    }
    const mat=s.finish==='tile'?m.blue:s.finish==='headstock'?m.wood:
      s.finish==='bronze-base'?m.iron:s.finish==='foundation'?m.foundation:s.finish==='roof'?m.cap:m.stone;
    b.box(x+w/2,s.bottom+h/2,z+d/2,w,h,d,mat,5);
    if(['column','tower','sill','bronze-base'].includes(s.finish)){
      b.box(x+w/2,s.top-.23,z+d/2,w+.18,.39,d+.18,s.finish==='bronze-base'?m.brass:m.trim);
    }
  }
  for(const a of map.harbor.arches)masonryArch(fixed,a,m);
  const bell=map.harbor.bell,crown=new THREE.Group();root.add(crown);
  crown.position.set(bell.x,bell.lip+bell.height,bell.z);
  const great=makeBell(crown,bell.radius,bell.height,m,bell.profile,true);great.position.y=-bell.height;
  fixed.cyl(bell.x,37.9,bell.z,1.05,1.15,1.4,m.iron,24);
  for(const z of [55.2,66.8,73.6,76.6,86.5,97.8]){
    fixed.box(81.5,39.35,z,3.66,2.58,.47,m.iron);
    for(const x of [79.6,83.4])fixed.cyl(x,39.35,z,.16,.16,.26,m.brass,10,[0,0,Math.PI/2]);
  }
  // The truss carries two real decks. Narrow cross-bracing leaves sightlines between them.
  for(const x of [99.16,107.8]){
    bridgeArt.beam(V(x,14.52,63),V(x,14.52,87),.24,.4,m.iron);
  }
  for(const z of [63.24,69,75,81,86.76]){
    bridgeArt.box(100,18.64,z,15.85,.22,.27,m.iron);
    bridgeArt.box(100,19.515,z,15.84,.030,.085,m.bronzeDark);
  }
  const weight=new THREE.Group();root.add(weight);const wb=builder(weight);
  for(let i=0;i<6;i++)wb.box(83.3,3.6+i*.52,32,3.85,.48,2.75,i%2?m.bronzeDark:m.iron);
  for(const x of [81.9,84.7]){fixed.cyl(x,12,32.5,.065,.065,22,m.iron,8);
    fixed.cyl(x,22.35,32.5,.97,.97,.37,m.brass,24,[0,0,Math.PI/2]);}
  wb.flush();
  const signalModels=new Map();
  for(const s of map.signalBells){
    if(s.channel)continue;
    const x=s.x*.05,z=s.y*.05,lip=s.height-.46;
    const pivot=new THREE.Group();pivot.position.set(x,lip+.94,z);root.add(pivot);
    const g=makeBell(pivot,s.id==='treble-signal'?.49:.62,.9,m,bell.profile);g.position.y=-.94;
    const striker=new THREE.Group();striker.position.set(x+.80,lip+.71,z);root.add(striker);
    const hammer=builder(striker);
    hammer.beam(V(0,0,0),V(0,-.59,0),.075,.075,m.iron);
    hammer.cyl(0,-.59,0,.102,.102,.22,m.brass,12,[0,0,Math.PI/2]);hammer.flush();
    fixed.beam(V(x,lip+.98,z-.48),V(x+.80,lip+.71,z),.09,.12,m.iron);
    signalModels.set(s.id,{pivot,striker,at:-Infinity});
    // The striker is cantilevered from the frame, above the player's path.
    fixed.box(x,lip+.99,z-.49,.15,.19,1.25,m.brass);
    fixed.box(x,lip-.24,z-.99,.2,2.65,.2,m.iron);
    fixed.box(x,lip-1.46,z-.99,.7,.2,.63,m.trim);
  }
  const nest=new THREE.Group();root.add(nest);const nb=builder(nest);
  const brake=map.harbor.brake;nest.position.set(brake.x*.05,brake.height,brake.y*.05);
  const rand=seeded(907);
  for(let i=0;i<24;i++){
    const a=rand()*TAU,h=(rand()-.5)*1.17,r=.55+.24*rand();
    nb.shape(new THREE.IcosahedronGeometry(.25+.16*rand(),1),i%4?m.nest:m.shell,
      Math.cos(a)*r,h,Math.sin(a)*r,[rand(),rand(),rand()],V(1,.83,1));
  }
  nb.shape(new THREE.IcosahedronGeometry(.82,2),m.nest,0,0,0);nb.flush();
  const f=map.harbor.release,fx=f.x*.05,fz=f.y*.05;
  fixed.box(fx,20.37,fz,.38,1.72,.38,m.iron);
  fixed.cyl(fx,f.height,fz,.59,.59,.46,m.brass,20,[Math.PI/2,0,0]);
  fixed.beam(V(fx,f.height,fz),V(67,22.4,fz),.10,.10,m.iron);
  fixed.beam(V(67,22.4,fz),V(69.18,29.15,77),.065,.065,m.iron);
  const arm=new THREE.Group();root.add(arm);arm.position.set(69.65,28.45,77);
  const strikerArt=builder(arm);
  strikerArt.beam(V(-.48,.75,0),V(1.02,-3.43,0),.25,.3,m.iron);
  strikerArt.cyl(1.03,-3.5,0,.44,.44,.93,m.bronzeDark,24,[0,0,Math.PI/2]);
  strikerArt.cyl(1.47,-3.5,0,.40,.40,.15,m.brass,24,[0,0,Math.PI/2]);strikerArt.flush();
  for(const dz of [-.39,.39]){
    fixed.beam(V(80.1,39.25,77+dz*4),V(69.65,35.93,77+dz),.27,.33,m.iron);
    fixed.beam(V(69.65,35.93,77+dz),V(69.65,28.45,77+dz),.19,.24,m.iron);
  }
  fixed.cyl(69.65,28.45,77,.29,.29,1.08,m.brass,18,[Math.PI/2,0,0]);
  backgroundShore(fixed,m);
  harborDressings(fixed,root,m,textures);
  for(const [x,y,z] of [[49,5.8,38],[87,13,34]]) {
    const light=new THREE.PointLight('#ffe3ac',48,17,2);light.position.set(x,y,z);root.add(light);
  }
  const ferry=ferryModel(m);root.add(ferry);ferry.rotation.y=2.63;
  const restingModel=createHarborCreature('bellEater').group,sleeper=new THREE.Group(),sleepingCast=builder(sleeper);
  restingModel.updateMatrixWorld(true);
  restingModel.traverse(mesh=>{
    if(!mesh.isMesh)return;
    const g=mesh.geometry.clone().applyMatrix4(mesh.matrixWorld);
    sleepingCast.shape(g,mesh.material,0,0,0);mesh.geometry.dispose();
  });
  sleepingCast.flush();
  sleeper.position.set(bell.x,bell.lip+.7,bell.z+.35);sleeper.rotation.set(.28,.25,Math.PI*.64);
  root.add(sleeper);
  const tram=map.harbor.tram?createBreakwaterLine({root,map,b:fixed,build:builder,m,textures,makeBell}):null;
  fixed.flush();bridgeArt.flush();gateArt.flush();
  return {root,occluders:[...great.children,...movable.children,...gate.children,...(tram?.occluders||[])],
    ring(id,at){const s=signalModels.get(id);if(s)s.at=at;tram?.ring(id,at);},
    update(now,state){
      tram?.update(now,state?.tram);
      time.value=(now%3600000)/1000;
      const opened=state?.openedAtById||{},releaseAt=opened[bridge.releaseId];
      const t=releaseAt==null?0:THREE.MathUtils.clamp((now-releaseAt)/bridge.travelMs,0,1),e=t*t*(3-2*t);
      bridgeGroup.rotation.x=-(1-e)*1.24;weight.position.y=e*12.2;nest.visible=releaseAt==null;
      const gateAt=opened['tide-screen'];gate.position.y=gateAt?4.3*THREE.MathUtils.smoothstep(now-gateAt,0,900):0;
      for(const {pivot,striker,at} of signalModels.values()){
        const age=Math.max(0,(now-at)/1000);
        pivot.rotation.z=age<4?-Math.sin(age*16)*.17*Math.exp(-age*1.45):0;
        striker.rotation.z=age<.46?-.48*Math.sin(Math.PI*Math.min(1,age/.46)):0;
      }
      const finalAge=state?.completedAt?Math.max(0,(now-state.completedAt)/1000):0;
      sleeper.visible=!(state?.bossId||state?.bossDefeated||state?.complete);
      arm.rotation.z=finalAge&&finalAge<1.3?.23*Math.sin(Math.min(1,finalAge/.35)*Math.PI/2)*
        (1-THREE.MathUtils.smoothstep(finalAge,.35,1.3)):0;
      crown.rotation.z=finalAge?Math.sin(finalAge*3.7)*.032*Math.exp(-finalAge*.25):0;
      const run=Math.max(0,finalAge-1.65)*2.3;
      ferry.position.x=150+Math.cos(ferry.rotation.y)*run;
      ferry.position.z=88-Math.sin(ferry.rotation.y)*run+Math.sin(time.value*.035)*.8;
      ferry.position.y=.08+Math.sin(time.value*.8)*.11;ferry.rotation.z=Math.sin(time.value*.75)*.009;
    }};
}

function harborDressings(b,root,m,textures) {
  const trim=(x,y,z,w,h,d)=>b.box(x,y,z,w,h,d,m.trim);
  function cable(a,mid,end,r,mat=m.iron) {
    const curve=new THREE.QuadraticBezierCurve3(a,mid,end);
    b.shape(new THREE.TubeGeometry(curve,18,r,7,false),mat,0,0,0);
  }
  function wheel(x,y,z,r,axis='x') {
    const spin=axis==='x'?[0,Math.PI/2,0]:[0,0,0];
    b.shape(new THREE.TorusGeometry(r,.11*r,8,40),m.iron,x,y,z,spin);
    b.shape(new THREE.TorusGeometry(r*.84,.04*r,5,40),m.brass,x,y,z,spin);
    const center=V(x,y,z);
    for(let i=0;i<8;i++){
      const a=i*TAU/8;
      b.beam(center,V(x+(axis==='x'?0:Math.sin(a)*r),y+Math.cos(a)*r,z+(axis==='x'?Math.sin(a)*r:0)),
        r*.1,r*.12,m.bronzeDark);
    }
  }
  function plaque(x,y,z,w,h,rotation,title,small) {
    const tex=canvasMap(768,224,(c,W,H)=>{
      c.fillStyle='#174e69';c.fillRect(0,0,W,H);c.strokeStyle='#dbbf85';c.lineWidth=5;c.strokeRect(8,8,W-16,H-16);
      c.lineWidth=1.6;c.strokeRect(16,16,W-32,H-32);c.textAlign='center';c.fillStyle='#efe1ba';
      c.font='600 29px Georgia';c.fillText(small,W/2,68);
      c.font='bold 67px Georgia';c.fillText(title,W/2,151,W-80);
      for(const px of [28,W-28])for(const py of [28,H-28]){c.beginPath();c.arc(px,py,4,0,TAU);c.fill();}
    },false);textures.push(tex);
    const mat=new THREE.MeshStandardMaterial({map:tex,roughness:.48,metalness:.07});
    b.shape(new THREE.PlaneGeometry(w,h),mat,x,y,z,[0,rotation,0]);
  }
  function lamp(x,y,z){
    b.cyl(x,y+.34,z,.13,.37,.23,m.iron,8);
    b.cyl(x,y,z,.29,.19,.50,m.lamp,8);
    b.cyl(x,y-.30,z,.23,.12,.14,m.brass,8);
    for(let i=0;i<4;i++) {
      const a=TAU*i/4;b.beam(V(x+Math.cos(a)*.285,y+.24,z+Math.sin(a)*.285),
        V(x+Math.cos(a)*.19,y-.23,z+Math.sin(a)*.19),.035,.035,m.iron);
    }
  }
  const cloth=canvasMap(256,512,(c,w,h)=>{
    c.fillStyle='#23577c';c.fillRect(0,0,w,h);c.strokeStyle='#d6b475';c.lineWidth=4;
    for(const x of [11,19,237,245]){c.beginPath();c.moveTo(x,0);c.lineTo(x,h);c.stroke();}
    c.translate(128,214);
    for(const r of [61,68]){c.beginPath();c.arc(0,0,r,0,TAU);c.stroke();}
    for(let i=0;i<8;i++){c.save();c.rotate(i*TAU/8);c.beginPath();c.moveTo(0,-(i%2?56:83));c.lineTo(9,-15);
      c.lineTo(0,-4);c.lineTo(-8,-15);c.closePath();c.fillStyle=i%2?'#d2ae69':'#f3d599';c.fill();c.restore();}
    for(let i=0;i<3;i++){c.beginPath();for(let j=0;j<=100;j++){const x=-83+j*1.66,y=108+i*11+7*Math.sin(x*.053);if(j)c.lineTo(x,y);else c.moveTo(x,y);}c.stroke();}
  },false);textures.push(cloth);
  const bannerMat=new THREE.MeshStandardMaterial({map:cloth,side:THREE.DoubleSide,roughness:.9});
  function banner(x,y,z,w,h,rotation) {
    const geo=new THREE.PlaneGeometry(w,h,8,8),p=geo.attributes.position;
    for(let i=0;i<p.count;i++){
      const u=p.getX(i)/w+.5,v=.5-p.getY(i)/h;
      p.setXYZ(i,p.getX(i),p.getY(i)+(v>.99?(1-Math.abs(2*u-1))*h*.14:0),.1*Math.sin(u*11+v)*(.2+v)+v*.14);
    }geo.computeVertexNormals();b.shape(geo,bannerMat,x,y-h/2,z,[0,rotation,0]);
    const dx=Math.cos(rotation)*(w/2+.15),dz=-Math.sin(rotation)*(w/2+.15);
    b.beam(V(x-dx,y+.04,z-dz),V(x+dx,y+.04,z+dz),.1,.1,m.brass);
  }
  // Two complete architectural orders. The broad stepped bases cut the water;
  // the lantern rooms above the headstock are open, roofed lookout posts.
  for(const z of [54.55,98.55]){
    for(const x of [73.8,89.2]){
      for(const [y,w,d,h] of [[17.9,6.25,3.6,.5],[19,6.0,3.44,.44],[26.95,6.4,3.8,.53],
        [27.4,6.05,3.55,.24],[38.55,6.05,3.6,.46],[39.75,6.55,4.1,.5],[40.17,6.9,4.35,.32]])trim(x,y,z,w,h,d);
      for(const dx of [-2.15,2.15])for(const dz of [-1.25,1.25])b.box(x+dx,41.73,z+dz,.52,3,.52,m.trim);
      b.box(x,43.2,z,6.35,.34,3.93,m.darkBlue);
      const roof=new THREE.ConeGeometry(1,2.3,4).rotateY(Math.PI/4);
      b.shape(roof,m.blue,x,44.45,z,null,V(4.85,1,3.05));
      b.cyl(x,46,z,.04,.12,1.35,m.brass,8);
    }
    for(const y of [18.2,38.55,40.03])trim(81.5,y,z,20.8,.27,3.52);
    banner(70.91,36.9,z,2.45,7.8,-Math.PI/2);
    banner(89.2,36.65,z+(z<80?1.62:-1.62),2.05,6.9,z<80?0:Math.PI);
    // Steel knees distribute the headstock load into masonry sockets.
    for(const side of [-1,1]){
      const dir=z<80?1:-1;
      b.beam(V(81.5+side*1.15,33.1,z),V(81.5+side*1.15,38.3,z+dir*5.5),.45,.59,m.iron);
    }
  }
  for(const z of [57,85])for(const y of [.4,1.03,16.8,17.76])
    trim(61.65,y,z+1.65,3.65,.36,3.65);
  for(const z of [62,88])for(const x of [66.8,85.1]){
    b.beam(V(x,15.05,z===62?70:82),V(x,19.05,z),.26,.3,m.iron);
  }
  for(const x of [68,84]) {
    for(const z of [70.7,81.3]){
      b.beam(V(x,15.44,z),V(81.4,38.4,z),.10,.10,m.bronzeDark);
      b.box(x,15.23,z,2.65,.46,.43,m.iron);
    }
  }
  // Pressed-blue pilasters, a tide-pattern frieze and two harbor lanterns
  // distinguish the pilot office from the much larger masonry above it.
  for(const x of [5.6,10.5,19.65,22.3]){
    trim(x,5.8,71.8,.8,.6,1.05);trim(x,10.79,71.85,.75,.22,1.03);
  }
  trim(14,11.55,65.5,18.5,.43,13.4);b.box(14,12.28,65.5,19,.19,14,m.darkBlue);
  plaque(15,10.85,72.12,7.1,1.17,0,'PILOT OFFICE','H A R B O R   A U T H O R I T Y');
  for(const x of [10.2,19.8]){b.beam(V(x,9.05,71.8),V(x,9.32,72.85),.10,.1,m.iron);lamp(x,8.83,72.76);}
  // A log book bench, tide chart and folded signal flags furnish the office.
  b.box(12,6.31,61.45,8.3,.16,1.2,m.wood,4);
  for(const x of [8.4,15.6])b.box(x,5.91,61.45,.26,.81,.75,m.iron);
  b.box(12.3,6.43,61.48,1.2,.10,.63,m.cap);
  for(const [i,x] of [[0,8.9],[1,9.8],[2,10.7]])b.box(x,6.5,61.2,.81,.25,.54,[m.terra,m.blue,m.brass][i]);
  plaque(15.8,8.45,60.07,5.4,2,0,'SOUNDINGS','P I L O T   S T A T I O N');
  // The tide stair's portal frames the route even when its grille is raised.
  for(const x of [23.55,32.46]){
    b.box(x,7.65,58.69,.72,4.4,1.05,m.trim);b.box(x,9.75,58.69,1.02,.24,1.23,m.cap);
  }
  b.box(28,10.02,58.69,9.7,.45,1.07,m.trim);
  plaque(28,9.7,59.26,5.2,.95,0,'TIDE GALLERY','W A T E R L I N E');
  for(const x of [38.2,46.2,54.2,62.2,68.2]){
    b.box(x,7.44,38, .34,.56,10.7,m.wood,4);
    b.box(x,4.95,32.98,.24,4.95,.32,m.trim);
    b.beam(V(x,6.18,32.99),V(x,7.2,34.05),.17,.22,m.brass);
    b.beam(V(x,5.67,32.97),V(x,5.86,33.84),.09,.09,m.iron);lamp(x,5.39,33.73);
  }
  for(const [x,z] of [[20,40],[69.6,34.8],[98,31.5],[68.3,46]]){
    b.cyl(x,z===46?15.4:3.53,z,.075,.09,2.65,m.iron,10);lamp(x,z===46?16.95:5.1,z);
  }
  // Tidal graduations are enamelled into the window pier and continue below the water line.
  for(const x of [37.67,53.67,61.67]){
    b.box(x,3.86,44.025,.47,7.4,.06,m.darkBlue);
    for(let i=0;i<19;i++)b.box(x+(i%4===0?0:.08),.42+i*.38,44.068,i%4===0?.37:.21,.045,.038,m.cap);
  }
  for(let i=0;i<3;i++){
    const x=70.9+i*10;
    trim(x,16.62,52.08,2.5,.58,1.98);
    trim(x,24.7,52.05,2.63,.41,2.12);
  }
  // A fired ceramic wave runs along the tuning house cornice.
  for(let i=0;i<6;i++)b.box(65.05+i*6.85,28.56,118.43,6.84,.47,.085,m.band);
  for(const [x,z,direction] of [[62,57,1],[62,86,1],[89.5,87,-1]]){
    b.beam(V(x,12.6,z),V(x+direction*5.2,18.32,z),.8,1.0,m.trim);
  }
  // A guarded rope chase leads from the counterweight to the brake drum.
  for(const xx of [81.15,85.45])for(let i=0;i<7;i++)
    b.beam(V(xx,1.8+i*2.68,30.46),V(xx,4.2+i*2.68,33.54),.10,.10,m.iron);
  wheel(84.6,22.25,32.55,1.43);wheel(100.95,22.1,50.4,1.36);
  b.cyl(101.1,21.55,50.25,.85,.85,2.06,m.iron,24,[0,0,Math.PI/2]);
  for(const z of [31.98,33.02])cable(V(83.5,22.8,z),V(93,24.2,41),V(101.3,22.9,50.1),.049);
  plaque(82.4,10.9,19.26,6.8,1.35,0,'WEST WINCH','C O U N T E R W E I G H T   W E L L');
  // Quarter bells are tuned on timber beds; each bed carries a different
  // unfinished casting, a mallet or a coil of line.
  for(const [x,z,r] of [[76,113.8,.51],[91.7,104.8,.46],[97.85,115.82,.56]]){
    b.cyl(x,20.94,z,r*.52,r,.63,m.bronzeDark,24);b.cyl(x,21.29,z,r*.35,r*.54,.14,m.brass,24);
    b.beam(V(x-1.1,20.77,z-.3),V(x-.38,20.78,z+.2),.085,.085,m.wood);
    b.cyl(x-.4,20.80,z+.19,.11,.11,.34,m.brass,12,[.6,0,.6]);
  }
  plaque(81.7,25.9,118.47,8,1.85,Math.PI,'TUNING HOUSE','B E L L   F O U N D E R S');
  for(const x of [69.75,81.25,92.75]){banner(x,27.4,110.54,1.65,2.55,0);lamp(x,24.3,117.89);}
  for(const [x,z] of [[36.1,88.8],[46.5,69.8],[44.0,81.8]]){
    for(let i=0;i<4;i++){const r=.64-i*.085;b.shape(new THREE.TorusGeometry(r,.045,6,22),m.brass,x,6.53,z,[Math.PI/2,0,0]);}
    for(const offset of [-.88,.92])b.box(x+offset,6.0,z,.11,.94,1.76,m.iron);
  }
  // A local pilot boat is tied to the quay. Mooring lines land on actual bollards.
  const cutter=ferryModel(m);cutter.scale.setScalar(.58);cutter.rotation.y=Math.PI/2;
  cutter.position.set(59.1,-.75,72.1);root.add(cutter);
  cable(V(53.8,6.18,66.4),V(55.5,1.25,65.9),V(59.1,.1,66.8),.068,m.bronzeDark);
  cable(V(53.8,6.18,78.6),V(56.6,1.4,78.8),V(59.1,.15,77.1),.068,m.bronzeDark);
  // Timber fenders sit between hull and quay at the actual tide line.
  for(const z of [64,68,72,76,80]){
    b.box(57.14,1.9,z,.36,6.5,.55,m.wood,3);
    b.shape(new THREE.TorusGeometry(.51,.18,8,18),m.iron,57.38,1.05,z,[0,Math.PI/2,0]);
  }
}
