// Architecture is laid out in metres. The movement engine uses 20 horizontal
// units per metre and measures heights in metres. Keep that conversion here.
const U = 20;
const rect = (x,z,w,d) => ({ x:x*U, y:z*U, width:w*U, height:d*U });
const point = (x,z,height,zone) => ({ x:x*U, y:z*U, height, zone });
const volume = (x,z,w,d,bottom,top) => ({ ...rect(x,z,w,d), bottom,top });
const BRIDGE_TRAVEL_MS = 2800;
const tramMotion=require('../public/harborTram');

function createBelsMap(partySize=1) {
  const terrain=[], walls=[], bells=[], arches=[];
  const solid=(list,id,kind,sector,box,extra={})=>{
    const s={id,kind,strikeSector:sector,...box,...extra};
    list.push(s);return s;
  };
  const deck=(id,zone,x,z,w,d,h,depth,finish='paving',extra={})=>solid(terrain,id,'deck',zone,
    volume(x,z,w,d,h-depth,h),{walkable:true,platform:true,finish,...extra});
  const wall=(id,zone,x,z,w,d,low,high,finish='limestone',extra={})=>solid(walls,id,'wall',zone,
    volume(x,z,w,d,low,high),{finish,...extra});
  const stair=(id,zone,x,z,w,d,low,high,axis,reverse=false,finish='paving')=>solid(terrain,id,'ramp',zone,
    volume(x,z,w,d,low,high),{axis,reverse,steps:Math.ceil((high-low)/.19),stairs:true,
      structureDepth:.68,walkable:true,finish});
  const rail=(id,zone,x,z,w,d,h,extra={})=>wall(id,zone,x,z,w,d,h,h+1.02,'rail',extra);
  const door=(id,zone,x,z,w,d,low,high,finish='grille')=>solid(walls,id,'strikeDoor',zone,
    volume(x,z,w,d,low,high),{finish,dynamicId:id});
  const arch=(id,zone,x,z,along,span,width,spring,rise,cap,base)=>{
    // Open masonry bays have the same crown clearance for shots and players.
    // Each narrow chord describes the solid stone over the curved opening.
    arches.push({id,x,z,along,span,width,spring,rise,cap,base});
    const count=12;
    for(let i=0;i<count;i++){
      const t=(i+.5)*2/count-1;
      const low=spring+rise*Math.sqrt(Math.max(0,1-t*t));
      const start=-span/2+span*i/count;
      wall(id+'-vault-'+i,zone,x+(along==='x'?start:-width/2),z+(along==='z'?start:-width/2),
        along==='x'?span/count:width,along==='z'?span/count:width,low,cap,'arch-collision');
    }
  };
  const signal=(id,x,z,h,range)=>{bells.push({id,...point(x,z,h),range:range*U,radius:.65});};
  const quay='quay',tide='tide',pier='pier',span='span',tuning='tuning',mouth='mouth';
  const outer='outer-light';
  const tram={x:29.5,startZ:224,endZ:100.7,startHeight:25.5,endHeight:5.5,sag:2.15,
    width:6.2,length:7.4,headroom:3.28,travelMs:19300,gateMs:550,freightX:18.6,signalCount:3};
  const stationEdge=tram.startZ+tram.length/2;
  deck('outer-light-platform',outer,20,stationEdge,19,17.3,tram.startHeight,1.3);
  for(const x of [21.2,35.5])for(const z of [230,240.7])
    wall('outer-pier-'+x+'-'+z,outer,x,z,2.6,2.6,-4,24.2,'foundation');
  for(const x of [20.1,38.6])rail('platform-side-'+x,outer,x,stationEdge+.25,.23,16.6,tram.startHeight);
  rail('platform-left-end',outer,20.2,stationEdge,6.15,.2,tram.startHeight);
  rail('platform-right-end',outer,32.65,stationEdge,6.1,.2,tram.startHeight);
  wall('outer-line-board',outer,24.15,stationEdge+.03,2.12,.14,26.52,27.40,'line-structure');
  wall('outer-station-back',outer,20,244.3,19,.72,25.5,31.2,'tile');
  wall('outer-station-eave',outer,19.55,237.4,19.9,7.8,31.2,31.7,'roof');
  for(const x of [20.6,37.5])wall('outer-canopy-post-'+x,outer,x,237.9,.56,.56,25.5,31.2,'column');
  deck('outer-waiting-bench',outer,21.7,242.3,5.3,.78,26.07,.57,'workbench');

  // Each moving solid has an immutable offset from the carriage floor.
  // visibleModel uses the same floor, panels and sill dimensions.
  function carPart(id,cx,cz,w,d,low,high,gate){
    const local={z:cz-d/2,bottom:low,top:high,...(gate?{gate}:{})};
    return solid(terrain,'tram-'+id,id==='deck'?'deck':'wall',outer,
      volume(tram.x+cx-w/2,tram.startZ+local.z,w,d,tram.startHeight+low,tram.startHeight+high),
      {finish:'tram',tramPart:{...local,id},...(id==='deck'?{walkable:true,platform:true}:{})});
  }
  carPart('deck',0,0,tram.width,tram.length,-.44,0);
  carPart('canopy',0,0,tram.width+.16,tram.length+.12,tram.headroom,tram.headroom+.16);
  for(const side of [-1,1]){
    const x=side*(tram.width/2-.09),z=side*(tram.length/2-.10);
    carPart('side-'+side,x,0,.18,tram.length-.2,.01,.81);
    carPart('handrail-'+side,x,0,.095,tram.length-.15,1.03,1.105);
    for(const end of [-1,1])carPart('post-'+side+'-'+end,x,end*(tram.length/2-.12),.15,.15,.81,tram.headroom);
    const gate=side<0?'front':'rear';
    for(const edge of [-1,1]){
      const leaf=carPart(gate+'-leaf-'+edge,edge*1.025,z,2.05,.15,.02,1.18,gate);
      Object.assign(leaf.tramPart,{side:edge,hingeX:(tram.x+edge*2.05)*U,leafWidth:2.05*U});
      carPart(gate+'-wing-'+edge,edge*2.57,z,1.04,.18,.01,1.12);
    }
  }
  tramMotion.updateSolids({terrain},tramMotion.sample(tram,null,0));
  // Cross-sections of a wave-cut sea arch. The cables and both cars pass through
  // the opening. The rendered rock and shot blockers use these same sections.
  tram.reef=[
    [2,169.7,174,-3,-.3],[4,168.5,175,-3,5.8],[7.4,167.9,176.1,-3,15.9],
    [10,168.1,176.4,-3,23.1],[12.4,168.5,176.2,8,26.4],[15.2,169,175.4,19.1,28.3],
    [19.7,168.8,177.3,25.1,32.5],[21.3,168.3,177.1,25.5,34.2],[22.2,169.2,177.2,26.3,33.4],
    [24.7,169.1,175.6,27.1,32.1],[26.2,169.7,175.1,26.7,31.4],[28.1,169.6,175.4,25.8,31.7],
    [30.7,168.7,176.8,25.1,32.75],[31.85,168.5,176.5,26.8,32.6],[34.4,168.8,175.7,26.7,32],
    [37.9,168.1,176.8,25.7,30.8],[39.5,167.6,176.4,24.75,31.6],[42.8,166.9,177.5,19.5,31.2],
    [45.8,167.3,176,10.2,28.9],[48,166.9,176.3,-3,28.4],[52.5,166.6,176.7,-3,27.7],
    [55.7,167.5,176.3,-3,25],[58.6,168.6,175.2,-3,12.5],[62.4,169.3,174.1,-3,3.6],[65.3,171,173.8,-3,-.4]
  ];
  for(let i=1;i<tram.reef.length;i++){
    const [x0,a,b,lo0,hi0]=tram.reef[i-1],[x1,c,d,lo1,hi1]=tram.reef[i],z=Math.min(a,c);
    wall('tidal-arch-'+i,outer,x0,z,x1-x0,Math.max(b,d)-z,Math.min(lo0,lo1),Math.max(hi0,hi1),
      'reef',{collisionShape:'polygon',collisionPolygon:[[x0,a],[x1,c],[x1,d],[x0,b]].map(([x,z])=>({x:x*U,y:z*U})),
        section:{lo0,lo1,hi0,hi1}});
  }
  for(const [zone,z,h] of [[outer,229.6,tram.startHeight],[quay,94.9,tram.endHeight]]){
    for(const x of [24.8,34.2])wall('cable-gantry-'+x+'-'+z,zone,x-.21,z-.31,.42,.62,h,h+6.55,'line-structure');
  }
  wall('needle-light',outer,48.45,169.95,4.1,4.1,27.8,42.9,'line-structure',{collisionShape:'circle',collisionRadius:2.05*U});

  // The quay drains toward the tide stair. The tower foundation is a real
  // island: the only land between the quay and the pier is the covered gallery.
  deck('pilot-quay',quay,4,59,46,38,5.5,9);
  deck('boat-landing',quay,50,63,7,19,5.5,8,'timber');
  wall('west-seawall',quay,4,59,.8,38,5.5,8);
  wall('pilot-house-back',quay,5,59,18,1,5.5,11.6,'tile');
  wall('pilot-house-west',quay,5,60,1,12,5.5,11.6,'tile');
  wall('pilot-house-east',quay,22,60,1,12,5.5,11.6,'tile');
  wall('pilot-house-return',quay,6,71,5,1,5.5,11.6,'tile');
  wall('pilot-house-pier',quay,19,71,3,1,5.5,11.6,'tile');
  arch('pilot-portal',quay,15,71.5,'x',8,1,8.6,1.95,11.6,5.5);
  wall('pilot-house-roof',quay,4.7,58.7,18.6,13.6,11.6,12.15,'roof');
  wall('quay-north-west',quay,4,58.4,20,.6,5.5,6.4);
  wall('quay-north-east',quay,32,58.4,18,.6,5.5,6.4);
  for(const [i,x,z] of [[0,35,88],[1,45,69],[2,42,81]]) {
    deck('net-bench-'+i,quay,x,z,3.4,1.7,6.48,.98,'netting');
  }
  rail('quay-south-west',quay,6,96.5,20.1,.21,5.5);
  rail('quay-south-east',quay,32.9,96.5,15.1,.21,5.5);
  stair('tide-stair',quay,24,44,8,15,1.5,5.5,'y');
  door('tide-screen',quay,24,58.7,8,.3,5.5,8.7);
  deck('tide-landing',tide,18,30,19,14,1.5,5.8);
  deck('tide-gallery',tide,37,32,32,12,1.5,5.8);
  wall('gallery-north',tide,18,30,19,.9,1.5,7.8,'tile');
  wall('gallery-north-long',tide,37,32,32,.9,1.5,7.8,'tile');
  wall('gallery-west',tide,18,31,1,13,1.5,7.8);
  wall('gallery-stair-cheek',tide,18,43.3,6,.7,1.5,6.2);
  for(let i=0;i<4;i++){
    const x=37+i*8;
    wall('tidal-buttress-'+i,tide,x,43,1.3,1,1.5,7.8);
    arch('tidal-window-'+i,tide,x+4.65,43.5,'x',6.7,1,4.3,2.2,7.8,1.5);
    wall('tidal-sill-'+i,tide,x+1.3,43.15,6.7,.72,1.5,2.65,'sill');
  }
  wall('tide-roof',tide,36.8,31.8,32.2,12.4,7.8,8.55,'roof');
  wall('sluice-west',tide,52.2,33,1.4,2.4,1.5,5,'tile');
  wall('sluice-east',tide,60,39,1.8,2.6,1.5,3.3,'sill');
  signal('pilot-signal',32.5,78.5,7.37,25);
  signal('tide-signal',55,36,3.53,20);

  // The three flights share one well. Each landing turns through 180 degrees
  // around the rope chase; the center stays open up to the sheave house.
  deck('pier-footing',pier,69,18,34,35,1.5,6);
  deck('well-west-landing',pier,64,19,5,13,1.5,6);
  stair('well-flight-one',pier,72,23,23,7,1.5,7.5,'x');
  deck('east-turn',pier,95,22,7,19,7.5,.72);
  stair('well-flight-two',pier,72,34,23,7,7.5,13.5,'x',true);
  deck('west-turn',pier,65,33,7,17,13.5,.8);
  stair('well-flight-three',pier,72,43,23,7,13.5,19.5,'x');
  deck('head-landing',pier,95,39,8,16,19.5,.85);
  deck('north-apron',span,92,55,11,8,19.5,1);
  // Outer faces are built from masonry piers, open arched bays and sills.
  wall('well-back',pier,69,18,34,1.6,1.5,24.8);
  for(const [i,z] of [[0,19.6],[1,30.2],[2,40.8]]) {
    wall('east-pier-'+i,pier,102.4,z,1.4,2.2,1.5,24.8);
    arch('east-bay-'+i,pier,103.1,z+6.4,'z',8.4,1.4,16,5.1,24.8,1.5);
  }
  wall('west-return',pier,64,19.6,1.1,12.4,1.5,23);
  wall('well-tunnel-jamb',pier,69,44,1.1,8.6,1.5,12.1);
  for(const [i,x] of [[0,70],[1,80],[2,90]]){
    wall('seaward-pier-'+i,pier,x,51.3,2,1.5,1.5,24.8);
    arch('well-loggia-'+i,pier,x+6,52.05,'x',8,1.5,i===2?22.1:16.8,i===2?2:4.9,24.8,1.5);
    wall('well-base-sill-'+i,pier,x+2,51.4,8,1.25,1.5,6.4,'sill');
  }
  wall('weight-enclosure',pier,81,30.3,4.6,3.4,1.5,20.8,'weight-chase');
  wall('brake-plinth',pier,100.4,48.6,1.8,2.8,19.5,20.55,'bronze-base');
  signal('well-signal',96.8,29.6,9.45,25);

  // Both levels of the bascule move as one rigid truss. The two fixed stair
  // approaches and their landings remain usable while the span is in the air.
  stair('north-cable-stair',pier,103,47,5,16,15,19.5,'y',true,'timber');
  deck('cable-north-top',pier,95,34.5,13,4.5,19.5,.8);
  deck('cable-north-turn',pier,103,39,5,8,19.5,.8,'timber');
  deck('cable-toe',span,99,61.4,4,1.6,15,.7,'timber');
  const bridge={id:'service-span',releaseId:'bridge-release',travelMs:BRIDGE_TRAVEL_MS,pivotZ:63,pivotHeight:19.5};
  const moving={dynamicId:bridge.id,nonSolid:true,enabled:false};
  deck('bascule-upper',span,92,63,16,24,19.5,.75,'bridge',moving);
  deck('bascule-lower',span,99,63,9,24,15,.65,'bridge',moving);
  door(bridge.id,span,92,62.85,16,.15,14.3,43,'bridge-stop');
  for(const [i,x,h] of [[0,92,19.5],[1,107.75,19.5],[2,99,15],[3,107.75,15]])
    rail('span-rail-'+i,span,x,63.2,.24,23.6,h,moving);
  for(const z of [63.1,86.7])rail('overhang-end-'+z,span,103.1,z,4.7,.19,19.5,moving);
  for(const x of [99.16,107.8])for(let i=0;i<4;i++)for(const reverse of [false,true]){
    const z=63+i*6;
    wall('span-brace-'+x+'-'+i+'-'+Number(reverse),span,x-.11,z,.22,6,14.52,14.79,'truss',
      {...moving,kind:'rail',axis:'y',rise:4.23,reverse});
  }
  deck('south-upper-landing',span,92,87,11,9,19.5,.8,'timber');
  deck('south-lower-landing',span,99,87,10,5,15,.7,'timber');
  stair('south-cable-stair',span,104,92,5,15,15,19.5,'y',false,'timber');
  deck('south-stair-return',tuning,103,107,7,5,19.5,.8);
  for(const s of terrain.filter(s=>s.id.startsWith('well-flight')||s.id.endsWith('cable-stair'))){
    const along=s.axis==='x',len=(along?s.width:s.height)/U,inset=1.2,rise=s.top-s.bottom;
    rail(s.id+'-handrail',s.strikeSector,s.x/U+(along?inset:s.width/U-.2),
      s.y/U+(along?s.height/U-.2:inset),along?len-inset*2:.18,along?.18:len-inset*2,
      s.bottom+rise*inset/len,{kind:'rail',axis:s.axis,reverse:s.reverse,rise:rise*(len-2*inset)/len});
  }

  deck('tuning-floor',tuning,62,96,41,24,19.5,1.4);
  wall('tuning-rear',tuning,62,118.5,41,1.5,19.5,29,'tile');
  for(let i=0;i<3;i++){
    const z=97+i*7.2;
    wall('tuning-west-jamb-'+i,tuning,62,z,1.2,1.2,19.5,29);
    arch('tuning-west-bay-'+i,tuning,62.6,z+4.2,'z',6,1.2,23.5,3.25,29,19.5);
    wall('tuning-west-sill-'+i,tuning,62.1,z+1.2,1,6,19.5,20.63,'sill');
  }
  for(let i=0;i<3;i++){
    const x=64+i*11.5;
    wall('tuning-column-'+i,tuning,x,109,1.5,1.5,19.5,27.7,'column');
    arch('tuning-arcade-'+i,tuning,x+6.5,109.75,'x',10,1.35,23.3,3.15,27.7,19.5);
  }
  wall('tuning-roof',tuning,61.7,109,41.6,11,29,29.8,'roof');
  for(const [i,x,z] of [[0,74,113],[1,90,104],[2,96,115]])
    deck('tuning-workbench-'+i,tuning,x,z,3.7,1.65,20.65,1.15,'workbench');
  signal('treble-signal',69,105,21.5,22);
  signal('tenor-signal',98,100,21.55,24);

  // Four sides of the inspection gallery surround a separate, lower stage.
  // Surface footprints meet edge-to-edge; the central opening looks onto sea.
  deck('ring-north',mouth,58,55,34,7,19.5,1.15);
  deck('ring-west-north',mouth,58,62,8,8,19.5,1.15);
  deck('ring-west-south',mouth,58,82,8,8,19.5,1.15);
  deck('ring-east',mouth,86,62,6,28,19.5,1.15);
  deck('ring-south',mouth,58,90,34,6,19.5,1.15);
  deck('sounding-stage',mouth,66,70,20,12,16,1,'timber');
  stair('ring-flight-south',mouth,69,82,7,8,16,19.5,'y',false,'timber');
  stair('ring-flight-north',mouth,76,62,7,8,16,19.5,'y',true,'timber');
  for(const [i,x,z] of [[0,60.5,67],[1,61.5,83],[2,87.2,72],[3,80,91.4]])
    wall('hook-buttress-'+i,mouth,x,z,2.1,2,19.5,23.3,'column');
  rail('west-ring-rail-north',mouth,58,56,.23,14,19.5);
  rail('west-ring-rail-south',mouth,58,82,.23,12,19.5);
  signal('bass-signal',62.6,85.6,21.4,27);
  signal('alto-signal',88,84,21.4,25);
  for(const [index,x,u,note] of [[1,36.9,.23,294],[2,21.4,.51,370],[3,38,.77,440]]){
    const at=tramMotion.profile(tram,u);
    bells.push({id:'channel-'+index,...point(x,at.z,at.height+2.95,outer),radius:1.05,
      channel:index,note,range:0});
    const mastX=x+(x<tram.x?-1:1)*1.65;
    wall('channel-mast-'+index,outer,mastX-.22,at.z-.22,.44,.44,-2,at.height+4.65,
      'line-structure',{collisionShape:'circle',collisionRadius:.22*U});
  }

  // The headstock spans the channel between two stone bents. The south
  // gallery passes through its arch at player height.
  for(const [side,z,zone] of [['north',53,pier],['south',97,tuning]]) {
    wall(side+'-belfry-plinth',zone,71,z,21,3.1,-5,18,'foundation');
    for(const x of [71,86.4])wall(side+'-belfry-leg-'+x,zone,x,z,5.6,3.1,18,40,'tower');
    arch(side+'-belfry-arch',zone,81.5,z+1.55,'x',9.8,3.1,27.2,6,40,18);
  }
  wall('bell-headstock',mouth,79.8,53.8,3.4,45.5,38.2,40.5,'headstock');
  const bell={x:81,z:75,lip:24.2,radius:9.5,height:12.45,
    profile:[[.96,0],[1,.028],[1,.065],[.965,.085],[.88,.14],[.75,.235],[.64,.37],[.55,.55],
      [.51,.7],[.49,.78],[.46,.83],[.39,.87],[.36,.9],[.25,.94],[.18,.945],[.14,.96],[.13,1]]};
  for(let i=1;i<bell.profile.length;i++){
    const [r0,h0]=bell.profile[i-1],[r1,h1]=bell.profile[i];
    const rings=Math.max(1,Math.ceil(Math.abs(r1-r0)*bell.radius/.25));
    for(let j=0;j<rings;j++){
      const u=(j+.5)/rings,r=(r0+(r1-r0)*u)*bell.radius;
      wall('casting-'+i+'-'+j,mouth,bell.x-r,bell.z-r,r*2,r*2,bell.lip+(h0+(h1-h0)*j/rings)*bell.height,
        bell.lip+(h0+(h1-h0)*(j+1)/rings)*bell.height,'bell-collision',
        {collisionShape:'circle',collisionRadius:r*U,innerRadius:h0>=.90?0:Math.max(0,r-.072*bell.radius)*U});
    }
  }
  const clapperRadius=bell.radius*.115,clapperY=bell.lip-bell.height*.055;
  wall('bell-clapper',mouth,bell.x-clapperRadius,bell.z-clapperRadius,2*clapperRadius,2*clapperRadius,
    clapperY-clapperRadius,clapperY+clapperRadius,'bell-collision',{collisionShape:'circle',collisionRadius:clapperRadius*U});
  // Pilings and arches underneath the inspection ring carry the upper decks.
  for(const [i,x,z] of [[0,60,57],[1,60,85],[2,88,87],[3,100,92]])
    wall('harbor-foot-'+i,mouth,x,z,3.3,3.3,-5,18.35,'foundation');
  for(const x of [64,80,97]){
    for(const z of [105,117])wall('south-house-footing-'+x+'-'+z,tuning,x,z,4,2,-5,18.1,'foundation');
    arch('sound-vault-'+x,tuning,x+2,112,'z',10,4,5,7.7,18.1,-5);
  }
  for(const [i,x,z] of [[0,48.4,91.7],[1,48.4,85.5],[2,53.8,78.6],[3,53.8,66.4],[4,38,94]]){
    wall('mooring-'+i,quay,x-.4,z-.4,.8,.8,5.5,6.4,'bollard',{collisionShape:'circle',collisionRadius:.4*U});
  }

  const strikeSectors=[
    [outer,16,stationEdge-8,25,27,-2,40],
    [quay,3,43,55,55,-1,17],[tide,17,28,53,18,-1,12],[pier,64,17,46,46,-2,35],
    [span,91,54,20,53,12,45],[tuning,61,95,51,26,14,35],[mouth,57,54,36,43,12,46],
  ].map(([id,x,z,w,d,low,high])=>({id,bounds:volume(x,z,w,d,low,high),navCellSize:42}));
  const link=(from,to,a,b)=>({id:from+'-'+to+'-'+a[0],from,to,a:point(...a),b:point(...b)});
  const navLinks=[link(quay,tide,[28,44.2,1.553],[28,43.2,1.5]),
    link(tide,pier,[68.6,39,1.5],[69.6,39,1.5]),
    link(pier,span,[98,54.5,19.5],[98,55.8,19.5]),
    link(pier,span,[105,62.5,15.14],[105,64,15]),
    link(span,tuning,[97,95.3,19.5],[97,96.9,19.5]),
    link(span,tuning,[106,106.5,19.35],[106,108,19.5]),
    link(tuning,mouth,[81.5,97,19.5],[81.5,95,19.5])];

  const team=Math.max(1,Math.min(4,partySize));
  const shell=(x,z,h,zone)=>({...point(x,z,h,zone),botType:'shellback'});
  const skate=(x,z,h,zone)=>({...point(x,z,h,zone),botType:'riggingSkate'});
  // Squads emerge from the next bay as the current pack thins out.
  const pack=(id,roster,extra=[],afterRemaining)=>({id,bots:roster.concat(extra.slice(0,team-1)),
    ...(afterRemaining===undefined?{}:{afterRemaining})});
  const target=(id,x,z,h,size,hp)=>({id,...point(x,z,h),maxHealth:hp,
    hitbox:volume(x-size/2,z-size/2,size,size,h-size/2,h+size/2)});
  const brake={...target('brake-nest',101.1,49.45,21.42,1.64,135+35*(team-1)),label:'Bridge brake'};
  const release={...target('great-release',64.3,86.6,21.25,1.15,1),label:'Great bell striker'};
  const strikeEncounters=[
    {id:'breakwater-line',type:'tram',act:1,title:'Breakwater Line',sectorId:outer,
      objective:'Board the cable car to Pilot Quay',entryPoint:point(tram.x,tram.startZ,tram.startHeight+.12,outer),
      trigger:volume(tram.x-tram.width/2,tram.startZ-tram.length/2,tram.width,tram.length,25.3,27),
      checkpointSpawns:[point(29.5,93.5,5.5,quay),point(32,93.5,5.5,quay)],spawnGroups:[]},
    {id:'pilot-watch',act:1,title:'Pilot quay',sectorId:quay,objective:'Step ashore at Pilot Quay',
      arrivalObjective:'The ferry is waiting offshore. Restore the harbor bell.',
      combatObjective:'Clear the quay · shoot the small bell to open shells',trigger:volume(6,60,45,36,4,8),
      checkpointSpawns:[point(28,62,5.5,quay)],safeArrivalMs:2400,opens:['tide-screen'],
      spawnGroups:[pack('mooring', [shell(37,77,5.5,quay),shell(46,84,5.5,quay),skate(50,73,5.5,quay)],
        [skate(44,65,5.5,quay),shell(33,69,5.5,quay),skate(46,91,5.5,quay)]),
        pack('boatyard',[skate(49,88,5.5,quay),shell(39,65,5.5,quay),shell(32,91,5.5,quay)],
          [shell(47,74,5.5,quay),skate(38,85,5.5,quay)],1),
        pack('tide-stair-watch',[shell(29,62,5.5,quay),skate(35.8,62,5.5,quay)],[skate(40,64,5.5,quay)],1)]},
    {id:'tidal-gallery',act:2,title:'Tide gallery',sectorId:tide,objective:'Descend the tide stair and enter the gallery',
      combatObjective:'Drive the colony out of the tide gallery',trigger:volume(18,30,27,15,0,4.4),
      entryPoint:point(28,43,2,tide),checkpointSpawns:[point(64,37,1.5,tide)],
      spawnGroups:[pack('sluice',[shell(46,38,1.5,tide),skate(54,40,1.5,tide),shell(61,36,1.5,tide)],
        [shell(58,41,1.5,tide),skate(63,39,1.5,tide)]),
        pack('waterline',[skate(66,39,1.5,tide),shell(64.2,41,1.5,tide),shell(51,38,1.5,tide)],
          [skate(48,35,1.5,tide),shell(67,35,1.5,tide)],1),
        pack('sluice-nest',[shell(64.5,35.2,1.5,tide),skate(68.1,39.1,1.5,tide),skate(54.9,41.5,1.5,tide)],
          [shell(59.5,35.4,1.5,tide)],2)]},
    {id:'bridge-brake',act:2,title:'Counterweight well',sectorId:pier,objective:'Enter the counterweight well',
      contestedObjective:true,trigger:volume(68.8,19,34,33,0,23),entryPoint:point(74,37,2,pier),
      checkpointSpawns:[point(98,52,19.5,pier)],safeArrival:false,
      spawnGroups:[pack('well-clutch',[shell(87,26,5.42,pier),skate(98,25,7.5,pier),shell(77,37,12.2,pier),
        skate(97,45.6,19.5,pier)], [shell(68.4,38,13.5,pier),skate(83,46,16.4,pier)])],
      objectiveTrigger:volume(96,46,6,6,18,24),postClearObjective:'Climb the three flights and shoot the nest on the bridge brake',
      destructible:brake,opens:[bridge.releaseId]},
    {id:'two-decks',act:3,title:'Service span',sectorId:span,objective:'Take the upper span or the lower cable gallery',
      contestedObjective:true,requiresOpen:bridge.id,trigger:volume(92,55,16,10,13,23),entryPoint:point(98,59,20,span),safeArrival:false,
      checkpointSpawns:[point(96,100,19.5,tuning)],spawnGroups:[
        pack('rigging',[skate(98,79,19.5,span),shell(97,91,19.5,span),skate(102,89.5,15,span)],
          [shell(102,82,15,span),skate(95,89.5,19.5,span)])],
      objectiveTrigger:volume(92,96,18,17,18.7,23),destination:'Tuning house',
      postClearObjective:'Reach the blue-tiled tuning house on either deck'},
    {id:'quarter-peal',act:3,title:'Tuning house',sectorId:tuning,objective:'Clear the tuning house',
      combatObjective:'Clear the tuning house · use the quarter bells',autoStart:true,safeArrivalMs:1200,
      trigger:volume(65,96,37,23,18.5,24),checkpointSpawns:[point(76.8,94,19.5,mouth)],
      objectives:[
        {id:'call-tenor',signalId:'tenor-signal',label:'Tenor bell',objective:'Shoot the tenor bell to begin the harbor call'},
        {id:'answer-treble',signalId:'treble-signal',label:'Treble bell',objective:'Answer on the smaller treble bell'},
      ],
      spawnGroups:[pack('treble',[shell(76,107,19.5,tuning),skate(71,113,19.5,tuning),shell(82,114,19.5,tuning),
        skate(85,103,19.5,tuning)],[shell(66,115,19.5,tuning),skate(95,108,19.5,tuning)]),
        pack('bass',[shell(69,101,19.5,tuning),skate(83,115,19.5,tuning),shell(93,112,19.5,tuning)],
          [skate(76,103,19.5,tuning),shell(100.4,114,19.5,tuning)],2),
        pack('gallery-watch',[skate(65.5,104,19.5,tuning),shell(84.5,110.6,19.5,tuning),shell(87,116,19.5,tuning)],
          [skate(96,112,19.5,tuning)],1)]},
    {id:'great-bell',act:4,title:'The bell mouth',sectorId:mouth,objective:'Enter the inspection gallery beneath the great bell',
      combatObjective:'Dislodge the Bell Eater · bait its hook behind a pier',trigger:volume(58,55,34,41,14,24),
      entryPoint:point(74,92,19.5,mouth),safeArrivalMs:850,checkpointSpawns:[point(70,92,19.5,mouth)],
      spawnGroups:[pack('clapper',[{...point(77,76,16,mouth),botType:'bellEater',boss:true,name:'Bell Eater',health:1100+420*(team-1)},
        skate(82,78,16,mouth)],[shell(60.5,63,19.5,mouth),skate(81,68,16.875,mouth),shell(88.5,79,19.5,mouth)]),
        {...pack('north-rigging',[skate(67.5,58,19.5,mouth),skate(89,63.5,19.5,mouth)],
          [shell(78,58.7,19.5,mouth)]),afterBossHealth:.7},
        {...pack('south-colony',[shell(66,92.5,19.5,mouth),skate(83,79.5,16,mouth)],
          [skate(89,82.2,19.5,mouth)]),afterBossHealth:.4}],
      objectiveTrigger:volume(62,84,5,6,18.5,24),destructible:release,
      postClearObjective:'Fire the great bell striker to guide the ferry home',
      completionObjective:'The ferry has the channel.',reward:{coins:600,skin:'shotgun_undertone',dropChance:.08}},
  ];
  const playerSpawns=[[28.55,232.3],[30.45,232.3],[28.55,234.7],[30.45,234.7]].map(([x,z])=>
    ({...point(x,z,tram.startHeight,outer),angle:-Math.PI/2}));
  return {walls,map:{id:'the-bels',strikeId:'the-bels',name:'The bels',style:'harbor',activity:'strike',mode:'strike',
    width:116*U,height:250*U,ceiling:48,roof:false,spawnPitch:.015,floorHasGaps:true,floorRects:[],terrain,
    playerSpawns,botSpawn:point(37,77,5.5,quay),strikeEncounters,strikeSectors,navLinks,signalBells:bells,
    harbor:{arches,bridge,brake,release,bell,tram,waterHeight:-1.1},
    palette:{sky:'#9cd7ee',ambient:'#fff4dc',ground:'#94a9ac',sun:'#ffedc9',rim:'#baddeb',
      ambientIntensity:1.68,sunIntensity:2.45,rimIntensity:.46},
    completionObjective:'The ferry has the channel.'}};
}
module.exports={createBelsMap};
