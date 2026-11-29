import * as THREE from 'three';

const PI = Math.PI;
const clamp = value => Math.max(0, Math.min(1, value));
const up = new THREE.Vector3(0, 1, 0);
const end = new THREE.Vector3(), direction = new THREE.Vector3();
const hangingOrientation = new THREE.Quaternion().setFromEuler(new THREE.Euler(.28,.25,Math.PI*.64));
const landingOrientation = new THREE.Quaternion();

function geometry(positions, indices, colors) {
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  if (colors) geo.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

function mesh(parent, geometry, material, x = 0, y = 0, z = 0) {
  const object = new THREE.Mesh(geometry, material);
  object.position.set(x, y, z);
  object.castShadow = true;
  object.receiveShadow = true;
  parent.add(object);
  return object;
}

function joint(parent, x, y, z) {
  const object = new THREE.Group();
  object.position.set(x, y, z);
  parent.add(object);
  return object;
}

// Oval cross-sections along the spine create a continuous jaw, thorax and tapered abdomen.
function bodyLoft(sections, segments = 20) {
  const vertices = [], indices = [];
  sections.forEach(([z, width, low, high], row) => {
    for (let i = 0; i < segments; i++) {
      const a = i * 2 * PI / segments;
      vertices.push(width * Math.sin(a), (high+low)/2 + (high-low)*Math.cos(a)/2, z);
      if (row) {
        const a = (row-1)*segments+i, b = (row-1)*segments+(i+1)%segments;
        indices.push(a, a+segments, b, b, a+segments, b+segments);
      }
    }
  });
  const last = (sections.length-1)*segments;
  for (let i = 1; i < segments-1; i++) indices.push(0, i, i+1, last, last+i+1, last+i);
  return geometry(vertices, indices);
}

// A faceted, tapered limb grown along a bent centreline. Rings share vertices
// across the joints so the knees and barbs read as a single shell.
function limbPath(path, segments = 9) {
  const curve = new THREE.CatmullRomCurve3(path.map(p => new THREE.Vector3(...p.slice(0, 3))));
  const points = curve.getPoints((path.length-1)*3);
  const vertices = [], indices = [];
  let previousNormal;
  points.forEach((p, i) => {
    const tangent = points[Math.min(i+1, points.length-1)].clone().sub(points[Math.max(i-1, 0)]).normalize();
    let normal = previousNormal?.clone() || (Math.abs(tangent.y) < .85 ? up.clone() : new THREE.Vector3(0,0,1));
    normal.addScaledVector(tangent,-normal.dot(tangent)).normalize();
    const binormal = new THREE.Vector3().crossVectors(tangent, normal).normalize();
    previousNormal = normal;
    const k=Math.min(path.length-2,Math.floor(i/3)), blend=i/3-k;
    const r=THREE.MathUtils.lerp(path[k][3],path[k+1][3],blend);
    const w=THREE.MathUtils.lerp(path[k][4]??path[k][3],path[k+1][4]??path[k+1][3],blend);
    for (let j=0;j<segments;j++) {
      const a = 2*PI*j/segments;
      const v = p.clone().addScaledVector(normal,r*Math.cos(a)).addScaledVector(binormal,w*Math.sin(a));
      vertices.push(v.x,v.y,v.z);
      if (i) {
        const lo=(i-1)*segments+j, next=(i-1)*segments+(j+1)%segments;
        indices.push(lo,next,lo+segments,next,next+segments,lo+segments);
      }
    }
  });
  return geometry(vertices, indices);
}

// A folded sheet with its own underside and bevel, hinged along the animal's
// spine. The gold growth lines follow the curvature in the vertex colours.
function valve(side, width, depth, drop, boss) {
  const vertices=[], colors=[], indices=[], across=14, along=10;
  const pearl=new THREE.Color(boss?'#dbcfbd':'#ede7d8'), edge=new THREE.Color('#a99161');
  const band=new THREE.Color(boss?'#aa6841':'#bf9e64'), lining=new THREE.Color('#764d43');
  for(let layer=0;layer<2;layer++) for(let j=0;j<=along;j++) for(let i=0;i<=across;i++) {
    const u=i/across, v=j/along, arc=u*1.45, ridge=Math.sin(v*PI);
    const x=side*width*(.025+Math.sin(arc)*(.84+.16*ridge))*(layer?.958:1);
    const y=drop*(Math.cos(arc)-1)+ridge*.09*width - layer*.075*width;
    const z=depth*(v-.5+.24*u*u)-.10*width*Math.sin(u*PI);
    vertices.push(x,y,z);
    const color=layer?lining:(j===along||i===across?edge:j===7||boss&&j===4?band:pearl);
    const shade=(1-.12*u)*(1-.045*Math.sin(u*PI*7)**4);
    colors.push(color.r*shade,color.g*shade,color.b*shade);
  }
  const columns=across+1, layerSize=columns*(along+1);
  function quad(a,b,c,d,reverse){ if(reverse)indices.push(a,c,b,a,d,c);else indices.push(a,b,c,a,c,d); }
  for(let j=0;j<along;j++)for(let i=0;i<across;i++) {
    const a=j*columns+i,b=a+1,d=a+columns,c=d+1;
    quad(a,d,c,b,side<0);quad(a+layerSize,b+layerSize,c+layerSize,d+layerSize,side<0);
  }
  for(let i=0;i<across;i++) {const a=along*columns+i;
    quad(i,i+1,i+1+layerSize,i+layerSize,side<0);
    quad(a+1,a,a+layerSize,a+1+layerSize,side<0);}
  for(let j=0;j<along;j++){const a=j*columns,b=a+across;
    quad(a+columns,a,a+layerSize,a+columns+layerSize,side<0);
    quad(b,b+columns,b+columns+layerSize,b+layerSize,side<0);}
  return geometry(vertices,indices,colors);
}

function fin(side) {
  const vertices=[], colors=[], indices=[], spans=16, chords=12;
  const outer=new THREE.Color('#258b9c'), inner=new THREE.Color('#18485f'), pearl=new THREE.Color('#a3d8c4');
  const coral=new THREE.Color('#dd8853'), color=new THREE.Color();
  for(let i=0;i<=spans;i++)for(let j=0;j<=chords;j++) {
    const u=i/spans,v=j/chords,lead=-.70+.77*u+.17*Math.sin(u*PI);
    const chord=1.35*(1-.94*u)+.21*Math.sin(u*PI);
    vertices.push(side*(.04+1.28*u),.44+.22*Math.sin(u*PI)-.29*u*u+.19*Math.sin(v*PI)*(1-u),
      lead+v*chord+.18*u*u);
    color.copy(inner).lerp(outer,.75*Math.sin(u*PI)+.15*v);
    const stripe=Math.abs(v-(.29+.24*Math.sin(u*PI)));
    if(stripe<.052&&u>.15&&u<.85)color.lerp(pearl,.8);
    if(v<.11&&u>.52)color.lerp(coral,(u-.52)*1.65);
    if(v>.88)color.lerp(inner,.72);
    colors.push(color.r,color.g,color.b);
    if(i&&j){const d=i*(chords+1)+j,c=d-1,a=d-chords-2,b=d-chords-1;
      if(side>0)indices.push(a,b,c,b,d,c);else indices.push(a,c,b,b,c,d);}
  }
  return geometry(vertices,indices,colors);
}

// The Bell Eater carries a chambered conch. Each turn grows from the same
// logarithmic spiral, widening continuously into a fluted, hollow mouth.
function spiralShell() {
  const vertices=[], colors=[], indices=[], turns=78, sides=24;
  const bone=new THREE.Color('#e7d5aa'), patina=new THREE.Color('#346c64');
  const umber=new THREE.Color('#855844'), coral=new THREE.Color('#b45039'), color=new THREE.Color();
  for(let i=0;i<=turns;i++) {
    const t=i/turns,a=-.81+(t-1)*PI*3.35;
    const growth=Math.exp((t-1)*2.78),radius=.70*growth+.015;
    const x=radius*Math.cos(a),y=radius*Math.sin(a);
    for(let j=0;j<sides;j++) {
      const b=2*PI*j/sides;
      const ribs=(.5+.5*Math.cos(t*PI*31))**5;
      const thick=(.040+.54*growth)*(1+.065*ribs);
      const outer=thick*Math.cos(b);
      vertices.push(x+outer*Math.cos(a),y+outer*Math.sin(a),
        -.32*(1-growth)+(.10+.45*growth)*Math.sin(b)*(.95+.05*ribs)-.22*growth);
      color.copy(bone).lerp(patina,.22+.53*(.5+.5*Math.sin(a+.6))**2);
      color.lerp(umber,.70*ribs);
      if(i>turns-3)color.lerp(bone,.75);
      colors.push(color.r,color.g,color.b);
    }
  }
  for(let i=0;i<turns;i++)for(let j=0;j<sides;j++) {
    const a=i*sides+j,b=i*sides+(j+1)%sides;
    indices.push(a,a+sides,b,b,a+sides,b+sides);
  }
  // Recess the aperture towards the previous chamber so it reads as a dark
  // cavity, with a rolled mother-of-pearl lip even at grazing angles.
  const rim=turns*sides;
  for(let i=1;i<=4;i++)for(let j=0;j<sides;j++) {
    const a=-.81,b=2*PI*j/sides,shrink=1-i*.185;
    vertices.push(.715*Math.cos(a)+.58*shrink*Math.cos(b)*Math.cos(a)+Math.sin(a)*i*.052,
      .715*Math.sin(a)+.58*shrink*Math.cos(b)*Math.sin(a)-Math.cos(a)*i*.052,
      -.22+.55*shrink*Math.sin(b));
    color.copy(coral).multiplyScalar(1.05-i*.20);colors.push(color.r,color.g,color.b);
  }
  for(let i=0;i<4;i++)for(let j=0;j<sides;j++) {
    const a=rim+i*sides+j,b=rim+i*sides+(j+1)%sides;
    indices.push(a,a+sides,b,b,a+sides,b+sides);
  }
  for(let j=1;j<sides-1;j++)indices.push(rim+4*sides,rim+4*sides+j+1,rim+4*sides+j);
  return geometry(vertices,indices,colors);
}

function standard(color, roughness=.48, metalness=.16) {
  return new THREE.MeshStandardMaterial({color,roughness,metalness});
}
function oval(parent, mat, x,y,z,rx,ry,rz) {
  const o=mesh(parent,new THREE.SphereGeometry(1,14,10),mat,x,y,z);o.scale.set(rx,ry,rz);return o;
}
function eyes(parent, mats, x, y, z, size) {
  for(const side of [-1,1]) {
    const socket=joint(parent,side*x,y,z);
    socket.rotation.z=side*.19;socket.rotation.y=side*-.24;
    oval(socket,mats.pupil,0,0,0,size*1.92,size*.73,size*.86);
    oval(socket,mats.eye,0,0,-size*.60,size*1.55,size*.37,size*.42);
    oval(socket,mats.pupil,side*size*.22,-size*.03,-size*.94,size*.18,size*.30,size*.15);
  }
}

function buildSkate(model, mats) {
  const {body}=model;
  mesh(body,bodyLoft([[-.98,.04,.32,.43],[-.78,.18,.27,.59],[-.38,.34,.24,.78],[.04,.30,.24,.76],
    [.42,.19,.27,.63],[.78,.12,.31,.54],[1.06,.025,.40,.45]]),mats.skin);
  eyes(body,mats,.215,.55,-.60,.070);
  for(const side of [-1,1]) {
    const wing=joint(body,side*.13,0,0);mesh(wing,fin(side),mats.membrane);model.wings.push(wing);
    mesh(body,limbPath([[side*.08,.42,.61,.10],[side*.13,.45,.98,.065],
      [side*.20,.54,1.25,.039],[side*.31,.67,1.42,.007]]),mats.tip);
    mesh(body,limbPath([[side*.09,.44,-.37,.08],[side*.15,.4,-.73,.065],
      [side*.22,.47,-.96,.035],[side*.23,.57,-1.16,.006]]),mats.tip);
  }
}

function buildCrustacean(model, mats, boss) {
  const {body}=model;
  const size=boss?1.89:1;
  body.scale.setScalar(size);
  const h=boss?.27:0;
  mesh(body,bodyLoft([[-1.19,.05,.53+h,.65+h],[-1.07,.40,.40+h,.94+h],
    [-.72,.73,.34+h,1.12+h],[-.25,.81,.29+h,1.24+h],[.28,.78,.32+h,1.20+h],
    [.68,.56,.38+h,1.05+h],[.98,.26,.46+h,.86+h],[1.08,.03,.57+h,.66+h]]),mats.skin);
  eyes(body,mats,.36,.84+h,-1.07,boss?.092:.079);
  // A heavy brow shields the eyes even when the dorsal valves lift.
  mesh(body,bodyLoft([[-1.25,.05,.79+h,.84+h],[-1.12,.41,.82+h,.96+h],[-.87,.61,.89+h,1.09+h],
    [-.66,.55,.91+h,1.17+h],[-.48,.34,.95+h,1.15+h]]),mats.tip);
  const rows=boss?[[-.68,.87,.48,1.13],[-.21,.95,.47,1.16]]:
    [[-.70,.76,.48,1.26],[-.31,.98,.54,1.38],[.09,.99,.55,1.35],[.48,.84,.55,1.26],[.78,.55,.40,1.08]];
  for(const [z,w,d,top] of rows)for(const side of [-1,1]) {
    const hinge=joint(body,side*.011,top+h,z);
    mesh(hinge,valve(side,w,d,top-.59,boss),mats.pearl);
    model.plates.push({hinge,side});
    mesh(body,limbPath([[side*.15,top+h-.15,z-.09,.09],[side*w*.59,top+h-.22,z+.01,.10],
      [side*w*.85,.67+h,z+.11,.055],[side*w*.71,.49+h,z+.15,.012]]),mats.gill);
  }
  // Three pairs of load-bearing feet. The boss's front pair grows a hooked
  // claw with a tendon socket; the rear two pairs brace its raised forebody.
  for(const side of [-1,1])for(let i=0;i<3;i++) {
    const fore=i===0, z=-.56+i*.49, mountY=.59+h;
    const leg=joint(body,.56*side,mountY,z);
    const extent=fore&&boss?.88:.75, lean=fore?-.66:i===1?.02:.50;
    const kneeY=fore&&boss?.34:.12;
    mesh(leg,limbPath([[0,0,0,.15],[side*.31,.06,lean*.2,.19],[side*extent,kneeY,lean*.55,.12],
      [side*(extent+.09),-.04,lean*.65,.088],[side*(extent+.16),-mountY+.17,lean,.052],
      [side*(extent+.22),-mountY+.04,lean-.15,.019],[side*(extent+.18),-mountY+.055,lean-.26,.004]],10),mats.limb);
    mesh(leg,limbPath([[side*.24,.085,lean*.14,.08],[side*.46,.15,lean*.3,.126],
      [side*(extent-.012),kneeY+.035,lean*.53,.096],[side*(extent+.065),kneeY-.022,lean*.64,.016]],10),mats.tip);
    model.feet.push({leg,side,index:i});
  }
  for(const side of [-1,1]) {
    const claw=joint(body,side*(boss?.62:.32),.55+h,-.64);
    if(boss) {
      mesh(claw,limbPath([[0,0,0,.21],[side*.25,.05,-.13,.23],[side*.45,.05,-.34,.20],
        [side*.47,.14,-.67,.15],[side*.30,.25,-.88,.105],[side*.02,.28,-.99,.049],
        [-side*.10,.22,-.96,.009]],12),mats.tip);
      mesh(claw,limbPath([[side*.07,.02,-.08,.14],[side*.10,-.05,-.39,.145],
        [side*.13,.045,-.67,.091],[side*.24,.14,-.80,.019]],10),mats.limb);
    } else {
      mesh(claw,limbPath([[0,0,0,.13],[side*.16,-.10,-.27,.13],[side*.28,-.11,-.44,.12],
        [side*.28,-.06,-.60,.079],[side*.15,.025,-.72,.042],[side*.06,.08,-.72,.007]]),mats.tip);
      mesh(claw,limbPath([[side*.10,-.07,-.18,.081],[side*.055,-.06,-.40,.075],
        [side*.09,-.02,-.54,.04],[side*.16,.03,-.59,.006]]),mats.limb);
    }
    model.jaws.push({claw,side});
  }
  if(boss) {
    const conch=mesh(body,spiralShell(),mats.conch,-.27,1.57,-.02);
    conch.scale.set(1.76,1.28,1.15);conch.rotation.set(-.05,.35,.32);
    for(let i=0;i<7;i++) {
      const t=(i-3)/3;
      mesh(body,limbPath([[t*.32,.64+h,-1.02,.055],[t*.29,.51+h,-1.10,.048],
        [t*.25,.34+h+Math.abs(t)*.10,-1.14,.026],[t*.18,.24+h+Math.abs(t)*.17,-1.19,.005]]),mats.gill);
    }
    const rig=joint(model.group,0,0,0);rig.visible=false;
    model.tendon=mesh(rig,new THREE.CylinderGeometry(.073,.106,1,8),mats.gill);
    model.hook=mesh(rig,limbPath([[0,0,.20,.08],[0,0,0,.19],[-.13,-.07,-.24,.16],
      [-.29,-.06,-.38,.11],[-.38,.08,-.43,.07],[-.36,.23,-.39,.016]]),mats.tip);
    model.rig=rig;
  }
}

export function createHarborCreature(type) {
  if(type!=='shellback'&&type!=='riggingSkate'&&type!=='bellEater')return null;
  const boss=type==='bellEater', skate=type==='riggingSkate';
  const group=new THREE.Group();group.name=type;
  const body=joint(group,0,0,0);
  const model={group,body,type,plates:[],feet:[],jaws:[],wings:[],openness:0};
  const tip=standard(boss?'#d3b487':skate?'#d3a472':'#ceb990',.35,.22);
  const mats={skin:standard(skate?'#153e52':boss?'#47343f':'#28494c'),tip,
    eye:standard('#dcac65',.24,.25),pupil:standard('#112c31',.13,.25)};
  if(skate){
    mats.membrane=new THREE.MeshStandardMaterial({vertexColors:true,side:THREE.DoubleSide,roughness:.42,metalness:.16});
    buildSkate(model,mats);
  } else {
    mats.gill=standard(boss?'#e96f43':'#d58b50',.42,.05);
    mats.limb=standard(boss?'#78616b':'#596d6a',.49,.10);
    mats.pearl=new THREE.MeshStandardMaterial({vertexColors:true,roughness:.47,metalness:.16});
    if(boss)mats.conch=new THREE.MeshStandardMaterial({vertexColors:true,roughness:.39,metalness:.24,side:THREE.DoubleSide});
    buildCrustacean(model,mats,boss);
  }
  return model;
}

// The dormant boss hangs sideways from the great bell. During its protected
// appearance, hand that exact model pose to the live actor and follow the fall.
export function poseClapperDrop(group, start, left) {
  if(left<=0)return;
  const elapsed=1-clamp(left/1200),drop=elapsed*elapsed;
  const settle=THREE.MathUtils.smoothstep(elapsed,.72,1);
  group.position.lerp(start,1-drop);
  landingOrientation.copy(group.quaternion);
  group.quaternion.slerpQuaternions(hangingOrientation,landingOrientation,elapsed*(2-elapsed));
  group.scale.y=1-.10*Math.sin(settle*PI);
}

export function poseHarborCreature(model, player, now, time, gait, dt, stridePhase) {
  const attack=player.harborAttack;
  const charge=attack?clamp((now-attack.start)/attack.windup):0;
  const release=attack?clamp((now-attack.start-attack.windup)/attack.duration):0;
  const recoil=release?Math.sin(PI*release):0;
  const breath=Math.sin(time*2.3), body=model.body;
  const arriving=THREE.MathUtils.smoothstep((player.spawnReadyAt||0)-now,0,1200);
  if(model.type==='riggingSkate') {
    const flared=charge*(1-recoil);
    model.wings.forEach((wing,i)=>{
      const side=i?1:-1;
      wing.rotation.z=side*(.10+Math.sin(time*3.6)*.11+flared*.52-recoil*.43+arriving*.93);
      wing.rotation.y=side*(.035-flared*.18+recoil*.64+arriving*.45);
    });
    body.position.y=.045*breath+arriving*1.45;
    body.position.z=arriving*1.15;
    body.rotation.x=.028*breath-.19*charge+.53*recoil+arriving*.27;
    return;
  }
  const open=player.shellOpenUntil>now?1:0;
  model.openness+=(open-model.openness)*(1-Math.exp(-dt*(open?13:7)));
  const aperture=model.openness;
  const braced=model.type==='shellback'?arriving:0;
  body.position.y=.014*breath+aperture*.055-braced*.23;
  body.rotation.x=-.08*charge+.12*recoil-.11*aperture;
  for(const {hinge,side} of model.plates)hinge.rotation.z=side*(aperture*.73+.012*breath);
  for(const {claw,side} of model.jaws){claw.rotation.y=-side*(charge*.42-recoil*.50+.06);claw.rotation.x=-.38*charge+.55*recoil;}
  for(const {leg,side,index} of model.feet){
    const phase=stridePhase+(index+(side>0?1:0))*PI;
    leg.rotation.y=side*(Math.sin(phase)*Math.min(1,gait/80)*.25+braced*.34*(1-index));
    leg.rotation.z=side*(Math.max(0,Math.cos(phase))*Math.min(1,gait/80)*.15+charge*(index===0?.20:-.045)+braced*.15);
  }
  if(!model.rig)return;
  model.rig.visible=!!attack;
  if(!attack)return;
  const length=attack.reach*.05;
  const sweep=attack.kind==='sweep';
  const extension=sweep?.40+.60*charge:release?Math.min(1,release*2.4,(1-release)*4.5):.05+.10*charge;
  const relative=sweep?-1.52+release*3.04:0;
  const reach=Math.max(1.5,length*extension);
  end.set(Math.sin(relative)*reach,1.8+(attack.slope||0)*reach/.05,-Math.cos(relative)*reach);
  const socketX=sweep?-.55:.55, socketY=1.79, socketZ=-1.4;
  direction.set(end.x-socketX,end.y-socketY,end.z-socketZ);
  model.tendon.position.set((socketX+end.x)/2,(socketY+end.y)/2,(socketZ+end.z)/2);
  model.tendon.scale.y=direction.length();model.tendon.quaternion.setFromUnitVectors(up,direction.normalize());
  model.hook.position.copy(end);model.hook.rotation.y=-relative;
}
