import {test,after} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import wardenCombat from '../game/wardenCombat.js';
import {createBelsMap} from '../game/belsMap.js';
import {NavigationGraph} from '../game/navigation.js';
import {canOccupy,supportHeight} from '../public/arenaMap.js';
import {rayBox} from '../game/hitscan.js';
import armor from '../public/armor.js';
import tramMotion from '../public/harborTram.js';

const strikeData=fs.mkdtempSync(path.join(os.tmpdir(),'blocks-strike-test-'));
process.env.DATA_DIR=strikeData;
const {default:server}=await import('../game/gameServer.js');
const {default:lobbyModule}=await import('../game/lobbyServer.js');
const {usersByUsername}=await import('../lib/userStore.js');
after(()=>fs.rmSync(strikeData,{force:true,recursive:true}));

const harborPoint=(x,z,height,zone)=>({x:x*20,y:z*20,height,zone});

test('the cable car smoothly stops at each dock and a buffered rider stays in carriage coordinates',async()=>{
  const {SnapshotMotion}=await import('../public/snapshotMotion.mjs');
  const {map}=createBelsMap(),line=map.harbor.tram,ride={startedAt:1000,riders:['guest'],signals:[]};
  const departure=ride.startedAt+line.gateMs,docking=departure+line.travelMs;
  const pose=now=>tramMotion.sample(line,ride,now);
  assert.equal(pose(0).rearOpen,1);assert.equal(pose(departure).rearOpen,0);
  assert.deepEqual([pose(departure).z,pose(docking).z],[line.startZ,line.endZ]);
  assert.equal(pose(docking).frontOpen,0);assert.equal(pose(docking+line.gateMs).frontOpen,1);
  tramMotion.updateSolids(map,pose(departure));
  const gate=map.terrain.find(s=>s.id==='tram-front-leaf--1'),gx=gate.x+gate.width/8;
  assert.equal(rayBox(gx,gate.y+10,0,-1,gate,line.startHeight+.86,0),Infinity,'a shot goes through the open lattice');
  assert.ok(Number.isFinite(rayBox(gx,gate.y+10,0,-1,gate,line.startHeight+.63,0)),'the actual diagonal stops the shot');
  assert.ok(Math.abs(pose(departure+50).z-line.startZ)<.001&&Math.abs(pose(docking-50).z-line.endZ)<.001);
  const t=departure+7000,buffer=new SnapshotMotion(75);
  const standing=now=>({id:'guest',alive:true,angle:0,x:line.x*20,y:(pose(now).z+.6)*20,
    height:pose(now).height+.32,groundHeight:pose(now).height,tramAt:now});
  buffer.push([standing(t)],t);buffer.push([standing(t+50)],t+50);
  const [rider]=buffer.sample([standing(t+50)],'local',t+100);
  tramMotion.carry(line,ride,rider,t+100);
  assert.ok(Math.abs(rider.y/20-pose(t+100).z-.6)<.0001);
  assert.ok(Math.abs(rider.height-pose(t+100).height-.32)<.0001);
  rider.x+=1000;tramMotion.confine(line,ride,rider);
  assert.ok(rider.x/20<line.x+line.width/2);
  const revived={...standing(t),tramAt:undefined},before=revived.y;
  tramMotion.carry(line,{...ride,arrived:true},revived,docking+15000);
  assert.equal(revived.y,before,'a later checkpoint revive does not replay the crossing');
});

test('harbor spawns fit their bodies and both bridge decks join the whole traversable route',()=>{
  const {map,walls}=createBelsMap(4),solids=[...walls,...map.terrain];
  assert.equal(armor.effects({health:40,speed:14,airDash:true},map).health,40);
  for(const s of solids)if(s.dynamicId)s.nonSolid=s.kind==='strikeDoor';
  const nav=new NavigationGraph(map,walls);
  assert.deepEqual(nav.invalidLinks,[]);
  const bodies={shellback:[24,1.48],riggingSkate:[21,.85],bellEater:[46,4.15]};
  const spawns=[...map.playerSpawns,...map.strikeEncounters.flatMap(e=>[
    ...e.checkpointSpawns,...e.spawnGroups.flatMap(g=>g.bots)])];
  for(const p of spawns){
    const [radius,height]=bodies[p.botType]||[11,2.2];
    assert.ok(canOccupy(p.x,p.y,p.height,solids,radius,.4,height),JSON.stringify(p));
    assert.ok(Math.abs(supportHeight(p.x,p.y,p.height,solids,.4,-Infinity)-p.height)<.12,JSON.stringify(p));
    assert.notEqual(nav.nearest(p),-1,JSON.stringify(p));
  }
  const path=[map.strikeEncounters[0].checkpointSpawns[0],harborPoint(28,42,1.5,'tide'),harborPoint(68,38,1.5,'tide'),
    harborPoint(75,26,2.28,'pier'),harborPoint(98,27,7.5,'pier'),harborPoint(68,37,13.5,'pier'),
    harborPoint(98,49,19.5,'pier')];
  const house=harborPoint(96,99,19.5,'tuning'),stage=harborPoint(77,76,16,'mouth');
  for(const deck of [harborPoint(97,79,19.5,'span'),harborPoint(104,79,15,'span')]){
    const route=[...path,deck,house,stage];
    for(let i=1;i<route.length;i++)assert.ok(nav.find(route[i-1],route[i]).length,JSON.stringify(route[i]));
  }
  const stair=solids.find(s=>s.id==='well-flight-two');
  assert.equal(rayBox(stair.x+100,stair.y-5,0,1,stair,8,0),Infinity,'line of sight through open headroom beneath a flight');
  assert.ok(Number.isFinite(rayBox(stair.x+100,stair.y-5,0,1,stair,12,0)),'the actual casing blocks a shot');
  const rim=solids.find(s=>s.id==='casting-1-0'),cz=rim.y+rim.height/2;
  assert.ok(rayBox(rim.x+rim.width/2,cz,1,0,rim,rim.bottom+.02,0)>140,'the bell mouth is hollow');
  const line=map.harbor.tram;
  for(const x of [line.x,line.freightX]){
    const rocks=walls.filter(s=>s.section);
    const at=tramMotion.profile(line,(172-line.startZ)/(line.endZ-line.startZ));
    assert.ok(rocks.every(s=>rayBox(x*20,184*20,0,-1,s,at.height+5.9,0)===Infinity),'running gear and cables clear the rock');
    assert.ok(rocks.some(s=>Number.isFinite(rayBox(x*20,184*20,0,-1,s,28.6,0))),'overhead stone stops a shot');
  }
});

test('Warden targeted bursts warn before impact, can be dodged, and repeat by phase',()=>{
  const events=[],hits=[];
  const bot={id:'warden',wardenPhase:2,botState:{}},target={id:'player',x:100,y:0,height:0,alive:true};
  const definition={impact:{windupMs:900,intervalMs:350,count:2,cooldownMs:2200,
    radius:80,heightTolerance:5,damage:30,knockback:170}};
  const tick=now=>wardenCombat.tickWardenImpact(bot,target,[target],definition,now,{
    visible:true,canHit:()=>true,impact:(player,damage)=>hits.push({id:player.id,damage}),
    emit:event=>events.push(event)});
  assert.equal(tick(1000).active,true);
  assert.equal(events[0].event,'start');assert.equal(events[0].originX,100);
  target.x=220;
  tick(1899);assert.equal(hits.length,0);
  tick(1900);assert.equal(hits.length,0,'the first locked mark can be dodged');
  assert.equal(events.filter(event=>event.event==='start').length,2);
  assert.equal(events.at(-1).originX,220,'the second mark acquires a fresh position');
  tick(3150);
  assert.deepEqual(hits,[{id:'player',damage:30}]);
  assert.equal(bot.wardenImpact,null);
  assert.equal(bot.botState.wardenImpactReadyAt,5350);
});

function fakeIo() {
  const events=[];
  const channel={emit(name,...args){events.push({name,args});return this;},get volatile(){return this;}};
  return {events,on(){},emit:channel.emit.bind(channel),to(){return channel;},socketsLeave(){},
    get volatile(){return channel;}};
}

function player(id,weapon='sniper') {
  return {id,name:id,displayName:id,accountUsername:null,color:'#49cdb5',weapon,
    primaryWeapon:weapon,secondaryWeapon:'pistol',weaponSkinKey:null};
}

function compactStrike() {
  const door={id:'test-shutter',dynamicId:'test-shutter',kind:'strikeDoor',x:300,y:0,
    width:18,height:180,bottom:0,top:4};
  const encounters=[
    {id:'intake',act:1,sectorId:'west',objective:'Secure intake',
      trigger:{x:60,y:60,width:100,height:100,bottom:0,top:3},
      safeArrival:{x:60,y:60,width:100,height:100,bottom:0,top:3},
      checkpointSpawns:[{x:80,y:80,height:0,zone:'west'},{x:80,y:125,height:0,zone:'west'}],
      spawnGroups:[
        {id:'opening',delayMs:800,bots:[{x:210,y:80,height:0,zone:'west'},
          {x:210,y:130,height:0,zone:'west'}]},
        {id:'reinforcement',afterRemaining:1,bots:[{x:245,y:220,height:0,zone:'west'}]},
      ],
      postClearObjective:'Cycle the intake shutter',objectiveHoldMs:500,
      objectiveTrigger:{x:250,y:260,width:35,height:35,bottom:0,top:3},
      opens:['test-shutter'],machinery:{shutter:'open'},
      stateChanges:{staging:{shutter:'warning'},combat:{shutter:'sealed'},
        cleared:{shutter:'awaiting-cycle'},complete:{shutter:'open'}},
    },
    {id:'warden',act:2,sectorId:'east',objective:'Defeat the Warden',safeArrival:false,
      trigger:{x:340,y:60,width:100,height:100,bottom:0,top:3},
      checkpointSpawns:[{x:350,y:80,height:0,zone:'east'}],
      spawnGroups:[{bots:[{x:500,y:100,height:0,zone:'east',botType:'warden',boss:true,
        name:'DREAD WARDEN',health:200}]}],
      stateChanges:{combat:{core:'shielded'},wardenPhase2:{core:'venting'},
        wardenPhase3:{core:'exposed'},complete:{core:'collapsed'}},
      reward:{coins:0},
    },
  ];
  const map={id:'runtime-fixture',name:'Runtime fixture',mode:'strike',activity:'strike',
    strikeId:'runtime-fixture',width:640,height:360,ceiling:8,
    terrain:[{id:'fixture-deck',kind:'deck',x:0,y:0,width:640,height:360,bottom:-.5,top:0,
      walkable:true,platform:true}],walls:[door],
    worldBounds:{minX:0,minY:0,maxX:640,maxY:360},playerSpawns:[{x:35,y:35,height:0,zone:'west'}],
    botSpawn:{x:210,y:80,height:0,zone:'west'},encounters,strikeSectors:[
      {id:'west',bounds:{x:0,y:0,width:300,height:360,bottom:0,top:8}},
      {id:'east',bounds:{x:318,y:0,width:322,height:360,bottom:0,top:8}},
    ],routeGuides:[
      {id:'intake-route',x:45,y:45,height:0,kind:'arrow',encounterIndex:0,targetId:'intake'},
      {id:'intake-beacon',x:110,y:110,height:0,kind:'beacon',encounterIndex:0,targetId:'intake',label:'INTAKE'},
      {id:'intake-control',x:267.5,y:277.5,height:0,kind:'beacon',encounterIndex:0,
        targetId:'intake:objective',label:'CYCLE SHUTTER'},
      {id:'warden-beacon',x:390,y:110,height:0,kind:'beacon',encounterIndex:1,targetId:'warden',label:'WARDEN'},
    ],dynamicState:{'test-shutter':'closed'}};
  return {map,walls:map.walls};
}

function wardenStrike() {
  const cover={id:'pressure-cover',x:300,y:205,width:20,height:130,bottom:0,top:4};
  const encounter={id:'warden-test',act:1,sectorId:'forge',objective:'Defeat the Warden',
    safeArrival:false,trigger:{x:40,y:40,width:620,height:320,bottom:0,top:4},
    checkpointSpawns:[{x:400,y:140,height:0,zone:'forge'},{x:400,y:270,height:0,zone:'forge'}],
    spawnGroups:[{bots:[{x:200,y:200,height:0,zone:'forge',botType:'warden',boss:true,
      name:'DREAD WARDEN',health:200,bodyRadius:26,bodyHeight:3.15,eyeHeight:2.65}]}],
    wardenPhases:[
      {id:'test-carbine',minHealthRatio:.66,moveScale:1,
        carbine:{chargeMs:240,shotIntervalMs:80,burstShots:3,recoveryMs:350,damage:4},
        stateChanges:{machinery:{core:{state:'guarded'},crown:{state:'tracking'}}}},
      {id:'test-pressure',minHealthRatio:.33,moveScale:1.1,
        carbine:{chargeMs:280,shotIntervalMs:100,burstShots:3,recoveryMs:500,damage:5},
        pressure:{kind:'forgePressureSweep',sourceId:'warden-core',
          crownId:'warden-rotating-crown',entryDelayMs:0,windupMs:100,sweepMs:200,
          cooldownMs:400,radius:300,minRadius:20,arcWidth:1,heightTolerance:5,
          damage:20,knockback:180},
        stateChanges:{machinery:{core:{state:'venting'},crown:{state:'spin'}}}},
      {id:'test-overdrive',minHealthRatio:0,moveScale:1.25,entryDelayMs:0,
        carbine:{chargeMs:240,shotIntervalMs:80,burstShots:4,recoveryMs:350,damage:6},
        pressure:{kind:'forgePressureSweep',sourceId:'warden-core',
          crownId:'warden-rotating-crown',entryDelayMs:500,windupMs:80,sweepMs:160,
          cooldownMs:300,radius:320,minRadius:20,arcWidth:1.1,heightTolerance:5,
          damage:24,knockback:220,direction:-1},
        // Four authored positions deliberately exercise the hard server cap of three.
        reinforcements:{id:'test-redguard',bots:[
          {x:520,y:60,height:0,zone:'forge',botType:'dread'},
          {x:620,y:190,height:0,zone:'forge',botType:'dread'},
          {x:520,y:350,height:0,zone:'forge',botType:'dread'},
          {x:650,y:340,height:0,zone:'forge',botType:'dread'},
        ]},stateChanges:{machinery:{core:{state:'enraged'},crown:{state:'overdrive'}}}},
    ],stateChanges:{combat:{core:'shielded'},complete:{core:'collapsed',crown:'stopped'}},
    reward:{coins:0}};
  const map={id:'warden-runtime-fixture',name:'Warden runtime fixture',mode:'strike',
    activity:'strike',strikeId:'warden-runtime-fixture',width:700,height:400,ceiling:8,
    terrain:[],walls:[cover],worldBounds:{minX:0,minY:0,maxX:700,maxY:400},
    playerSpawns:encounter.checkpointSpawns,botSpawn:encounter.spawnGroups[0].bots[0],
    encounters:[encounter],strikeSectors:[
      {id:'forge',bounds:{x:0,y:0,width:700,height:400,bottom:0,top:8}},
    ],dynamicState:{}};
  return {map,walls:map.walls};
}

function runtimeFixture(t,{humans=2,mapFactory}={}) {
  let now=100_000,tick;
  t.mock.method(Date,'now',()=>now);
  t.mock.method(global,'setInterval',fn=>{tick=fn;return 1;});
  t.mock.method(global,'clearInterval',()=>{});
  const io=fakeIo();
  const game=server.createGameServer(io,{attachConnections:false,
    createStrikeMap:mapFactory||compactStrike});
  for(let index=0;index<humans;index++)game.waitingPlayers.push(player(`p${index+1}`));
  game.handleStartGame({id:'p1',user:{username:'runtime-test'}},
    {enableBots:true,strikeId:'runtime-fixture'});
  const handlers={};
  game.registerSocketHandlers({id:'p1',user:{username:'runtime-test'},on(name,fn){handlers[name]=fn;},
    off(){},emit(){}},{lobby:false,disconnect:false});
  return {game,io,handlers,tick:()=>tick(),now:()=>now,advance(ms){now+=ms;tick();},setNow(value){now=value;}};
}

function centerOf(volume) {
  return {x:volume.x+volume.width/2,y:volume.y+volume.height/2,
    height:Number.isFinite(volume.bottom)?volume.bottom:Number.isFinite(volume.minHeight)?volume.minHeight:0};
}

function moveInto(actor,volume) {
  Object.assign(actor,centerOf(volume),{groundHeight:centerOf(volume).height});
}

function aimAtInteraction(actor,interaction) {
  const dx=interaction.x-actor.x,dy=interaction.y-actor.y,distance=Math.hypot(dx,dy);
  actor.angle=Math.atan2(dy,dx);
  return {angle:actor.angle,pitch:Math.atan2(interaction.height-
    ((actor.height||0)+(actor.eyeHeight||1.84)),Math.max(.001,distance*.05))};
}

test('The bels completes through the brake, the moving bridge, the two-note call and the final striker',t=>{
  const run=runtimeFixture(t,{mapFactory:()=>createBelsMap(2)}),{game,io}=run;
  t.after(()=>game.close());
  const human=game.activePlayers.find(p=>p.id==='p1'),partner=game.activePlayers.find(p=>p.id==='p2');
  const place=(x,z,h,zone)=>Object.assign(human,harborPoint(x,z,h,zone),{groundHeight:h,jumpStartedAt:null});
  const clear=()=>{
    if(game.strikeState.phase==='staging')run.advance(3000);
    for(let i=0;i<9&&game.strikeState.phase==='combat';i++){
      for(const p of game.activePlayers)if(p.isBot)p.alive=false;
      run.advance(400);
    }
  };
  const fire=target=>{
    run.setNow(run.now()+2200);
    run.handlers.shoot(aimAtInteraction(human,target));
  };
  const {bridge,brake,release,tram:line}=game.gameMap.harbor;
  run.tick();
  assert.equal(game.strikeState.encounterId,'breakwater-line');
  place(line.x,line.startZ,line.startHeight,'outer-light');run.tick();run.advance(8000);
  assert.equal(game.strikeState.aboard,1);assert.equal(game.strikeState.crew,2);
  assert.equal(game.strikeState.tram,undefined,'the car waits for the other living passenger');
  Object.assign(partner,harborPoint(line.x+1,line.startZ+1,line.startHeight,'outer-light'),{groundHeight:line.startHeight});
  run.tick();
  assert.equal(game.strikeState.phase,'transit');
  const ride=game.strikeState.tram;
  for(const [i,fraction] of [.19,.43,.68].entries()){
    const at=ride.startedAt+line.gateMs+line.travelMs*fraction;
    run.advance(at-run.now());
    const pose=tramMotion.sample(line,ride,at);
    assert.ok(Math.abs(human.y/20-pose.z)<.001&&Math.abs(partner.y/20-pose.z-1)<.001);
    assert.ok(Math.abs(partner.height-pose.height)<.001);
    assert.ok(Math.abs(supportHeight(human.x,human.y,human.height,game.gameMap.terrain,.4,-Infinity)-pose.height)<.001);
    const bell=game.gameMap.signalBells.find(b=>b.channel===i+1);
    run.handlers.shoot(aimAtInteraction(human,bell));
    assert.deepEqual(game.strikeState.tram.signals,Array.from({length:i+1},(_,j)=>j+1),'a passenger can shoot each channel bell');
  }
  const step=(seq,dx,jump=false)=>run.handlers.playerUpdate({angle:human.angle,inputs:[{seq,dx,dy:0,dt:.04,jump,epoch:human.movementEpoch||0}]});
  const oldX=human.x;step(1,1,true);run.advance(100);step(2,1);
  assert.ok(human.x>oldX&&human.height>human.groundHeight,'walk and jump while descending on the cable');
  run.advance(1100);
  assert.ok(Math.abs(human.height-human.groundHeight)<.001);
  const end=tramMotion.finishAt(line,ride);
  run.advance(end-run.now());
  assert.equal(game.strikeState.tram.arrived,true);assert.equal(game.strikeState.encounterId,'pilot-watch');
  assert.ok(Math.abs(human.y/20-line.endZ)<.001&&partner.alive);
  place(29.5,93.5,5.5,'quay');run.tick();run.advance(2500);
  const firstShell=game.activePlayers.find(p=>p.botType==='shellback'&&p.alive);
  assert.ok(firstShell?.shellOpenUntil>run.now(),'the three channel bells expose the quay defenders on landing');
  clear();
  assert.equal(game.strikeState.encounterId,'tidal-gallery');
  assert.ok(game.strikeState.openedIds.includes('tide-screen'));
  place(28,41,1.5,'tide');run.tick();clear();
  assert.equal(game.strikeState.encounterId,'bridge-brake');
  place(74,38,1.5,'pier');run.tick();
  assert.equal(game.strikeState.objectiveKind,'destructible');
  const defender=game.activePlayers.find(p=>p.alive&&p.strikeEncounterId==='bridge-brake');
  assert.ok(defender);
  place(98,49,19.5,'pier');
  for(let i=0;i<4&&game.strikeState.encounterId==='bridge-brake';i++)fire(brake);
  assert.ok(game.strikeState.openedIds.includes(bridge.releaseId),'a shot physically releases the brake');
  assert.ok(game.activePlayers.includes(defender),'releasing the brake does not make a visible defender vanish');
  const moving=game.gameMap.terrain.filter(s=>s.dynamicId===bridge.id);
  assert.ok(moving.length>=2&&moving.every(s=>s.nonSolid));
  place(97,59,19.5,'span');run.advance(bridge.travelMs-1);
  assert.equal(game.strikeState.phase,'travel');
  run.advance(1);
  assert.ok(moving.every(s=>!s.nonSolid),'both decks become solid on the same tick');
  assert.equal(game.strikeState.encounterId,'two-decks');assert.equal(game.strikeState.phase,'objective');
  place(96,99,19.5,'tuning');run.tick();clear();
  assert.equal(game.strikeState.objectiveId,'call-tenor');
  const bell=id=>game.gameMap.signalBells.find(b=>b.id===id);
  const ring=(b)=>{place(b.x/20-2.3,b.y/20,19.5,'tuning');fire(b);};
  ring(bell('treble-signal'));run.tick();
  assert.equal(game.strikeState.objectiveId,'call-tenor','the high note alone cannot skip the call');
  ring(bell('tenor-signal'));assert.equal(game.strikeState.objectiveId,'answer-treble');
  assert.equal(game.strikeState.objectiveBeacon.x,bell('treble-signal').x);
  ring(bell('treble-signal'));assert.equal(game.strikeState.encounterId,'great-bell');
  place(77,93,19.5,'mouth');run.tick();run.advance(1100);
  const boss=game.activePlayers.find(p=>p.botType==='bellEater'&&p.alive);
  assert.ok(boss);assert.equal(game.strikeState.bossId,boss.id);
  assert.ok(!game.activePlayers.some(p=>p.strikeSpawnGroup==='north-rigging'));
  boss.health=boss.maxHealth*.65;run.tick();
  assert.ok(game.activePlayers.some(p=>p.alive&&p.strikeSpawnGroup==='north-rigging'));
  clear();assert.equal(game.strikeState.objectiveKind,'destructible');
  for(const [actor,owned] of [[human,[]],[partner,['shotgun_undertone']]]){
    actor.accountUsername='harbor-test-'+actor.id;
    usersByUsername.set(actor.accountUsername,{username:actor.accountUsername,currencies:{Coins:80},skins:{owned}});
  }
  t.mock.method(Math,'random',()=>.075);
  place(66.3,88.2,19.5,'mouth');fire(release);
  assert.equal(game.strikeState.phase,'complete');assert.equal(game.strikeState.reward.coins,600);
  fire(release);run.tick();
  const saved=JSON.parse(fs.readFileSync(path.join(strikeData,'users.json'),'utf8'));
  for(const actor of [human,partner]){
    const account=saved.find(u=>u.username===actor.accountUsername);
    assert.equal(account.currencies.Coins,680);
    assert.equal(account.skins.owned.filter(k=>k==='shotgun_undertone').length,1);
    usersByUsername.delete(actor.accountUsername);
  }
  assert.deepEqual(game.strikeState.reward.skinDrops,{p1:'shotgun_undertone'});
  assert.equal(io.events.filter(e=>e.name==='strikeSkinEarned').length,1);
  assert.equal(io.events.filter(e=>e.name==='strikeComplete').length,1);
  assert.ok(partner.alive);
  assert.deepEqual(io.events.filter(e=>e.name==='strikeObjectiveDestroyed').map(e=>e.args[0].id),['brake-nest','great-release']);
});

test('the public activity list excludes strikes',()=>{
  assert.equal(Object.hasOwn(lobbyModule.MODES,'strike'),false);
  assert.equal(lobbyModule.MODES.pve?.id,'pve');
});

test('the match engine rejects direct launches of disabled strikes',t=>{
  t.mock.method(global,'setInterval',()=>1);
  t.mock.method(global,'clearInterval',()=>{});
  const game=server.createGameServer(fakeIo(),{attachConnections:false});
  try {
    game.waitingPlayers.push(player('p1'));
    for(const strikeId of ['the-bels','red-vault']){
      game.handleStartGame({id:'p1',user:{username:'former-strike-lead'}},{enableBots:true,strikeId});
      assert.equal(game.gameInProgress.status,false);
      assert.equal(game.strikeState,null);
      assert.equal(game.waitingPlayers.length,1);
    }
  } finally {game.close();}
});

test('authoritative Strike runtime stages waves, revives checkpoints, operates gates, and completes',t=>{
  const fixture=runtimeFixture(t),{game,io}=fixture;
  try {
    const leader=game.activePlayers.find(value=>value.id==='p1');
    const teammate=game.activePlayers.find(value=>value.id==='p2');
    assert.equal(game.gameMap.activity,'strike');
    assert.equal(game.strikeState.phase,'travel');
    assert.equal(game.activePlayers.some(value=>value.isBot),false);
    assert.equal(game.strikeState.routeTargetId,'intake');
    assert.deepEqual(game.strikeState.activeRouteGuideIds,['intake-route','intake-beacon']);
    assert.equal(game.strikeState.objectiveBeacon?.id,'intake-beacon');
    assert.equal(game.strikeState.objectiveBeacon?.targetId,'intake');

    moveInto(leader,game.gameMap.encounters[0].trigger);fixture.tick();
    assert.equal(game.strikeState.phase,'staging');
    assert.equal(game.strikeState.machineryState.shutter,'warning');
    assert.equal(game.activePlayers.filter(value=>value.isBot&&value.alive).length,0);

    fixture.advance(900);
    assert.equal(game.strikeState.phase,'staging','safe arrival keeps the authored opening wave dormant');
    assert.equal(game.activePlayers.filter(value=>value.isBot&&value.alive).length,2,
      'the threshold reinforcement does not leapfrog its delayed opening wave');
    const added=io.events.find(event=>event.name==='playersAdded');
    assert.equal(added?.args[0]?.length,2,'deferred Strike spawns publish one reliable identity packet');
    assert.ok(added.args[0].every(bot=>bot.botType&&bot.weapon&&bot.bodyHeight),
      'the identity packet carries renderer-critical bot fields');
    assert.ok(game.activePlayers.filter(value=>value.isBot&&value.alive)
      .every(bot=>Math.cos(bot.angle)<0),
    'Strike defenders face the approaching fireteam instead of all facing map east');

    fixture.advance(901);
    assert.equal(game.strikeState.phase,'combat');
    assert.equal(game.strikeState.machineryState.shutter,'sealed');
    let living=game.activePlayers.filter(value=>value.isBot&&value.alive);
    living[0].alive=false;fixture.tick();
    living=game.activePlayers.filter(value=>value.isBot&&value.alive);
    assert.equal(living.length,2,'the reinforcement arrives when one opening-wave enemy remains');

    teammate.alive=false;teammate.health=0;
    for(const bot of game.activePlayers.filter(value=>value.isBot))bot.alive=false;
    fixture.tick();
    assert.equal(game.strikeState.phase,'objective');
    assert.equal(game.strikeState.objective,'Cycle the intake shutter');
    assert.equal(game.strikeState.machineryState.shutter,'awaiting-cycle');
    assert.equal(game.strikeState.routeTargetId,'intake:objective');
    assert.deepEqual(game.strikeState.activeRouteGuideIds,['intake-control']);
    assert.equal(game.strikeState.objectiveBeacon?.targetId,'intake:objective');
    assert.equal(game.strikeState.objectiveBeacon?.kind,'interaction');
    moveInto(leader,game.gameMap.encounters[0].objectiveTrigger);fixture.tick();
    assert.equal(game.strikeState.objectiveProgress,0);
    fixture.advance(500);
    assert.equal(game.strikeState.phase,'travel');
    assert.equal(game.strikeState.encounterId,'warden');
    assert.equal(teammate.alive,true,'an eliminated fireteam member revives at the authored checkpoint');
    assert.ok(game.strikeState.revivedIds.includes(teammate.id));
    assert.equal(game.strikeState.machineryState.shutter,'open');
    assert.ok(game.strikeState.openedIds.includes('test-shutter'));
    assert.equal(game.strikeState.openedAtById['test-shutter'],fixture.now());
    assert.equal(game.strikeState.routeTargetId,'warden');
    assert.deepEqual(game.strikeState.activeRouteGuideIds,['warden-beacon']);
    assert.equal(game.gameWalls.find(value=>value.id==='test-shutter').nonSolid,true);

    moveInto(leader,game.gameMap.encounters[1].trigger);fixture.tick();
    assert.equal(game.strikeState.phase,'combat');
    const boss=game.activePlayers.find(value=>value.botType==='warden');
    assert.ok(boss?.boss);assert.equal(boss.displayName,'DREAD WARDEN');
    assert.equal(game.strikeState.bossCombatPhase,1);
    // Exercise the server-owned boss reaction state directly through hitscan.
    Object.assign(leader,{weapon:'sniper',lastShotAt:0});fixture.setNow(fixture.now()+1_200);
    // A state update is emitted on authoritative damage. Three sniper hits
    // cross both health bands and the final one completes the Strike.
    const handlers={};
    game.registerSocketHandlers({id:leader.id,user:{username:'runtime-test'},on(name,fn){handlers[name]=fn;},
      off(){},emit(){}},{lobby:false,disconnect:false});
    const shootBoss=()=>{
      const current=game.activePlayers.find(value=>value.alive&&value.botType==='warden');
      Object.assign(leader,{x:current.x-80,y:current.y,height:current.height,groundHeight:current.height});
      handlers.shoot({angle:Math.atan2(current.y-leader.y,current.x-leader.x),pitch:0});
    };
    shootBoss();
    assert.equal(game.strikeState.bossCombatPhase,2);
    assert.equal(game.strikeState.machineryState.core.state,'warden-venting');
    fixture.setNow(fixture.now()+1_200);shootBoss();
    assert.equal(game.strikeState.bossCombatPhase,3);
    assert.equal(game.strikeState.machineryState.core.state,'warden-enraged');
    fixture.setNow(fixture.now()+1_200);shootBoss();
    assert.equal(game.strikeState.complete,true);
    assert.equal(game.strikeState.result,'victory');
    assert.equal(game.strikeState.machineryState.core,'collapsed');
    assert.ok(io.events.some(event=>event.name==='strikeComplete'));
    assert.ok(io.events.some(event=>event.name==='gameOver'&&event.args[0]?.strike===true));
  } finally {game.close();}
});

test('Strike falls create a safe-position shell that a teammate revives with a two-second hold',t=>{
  const fixture=runtimeFixture(t),{game,handlers}=fixture;
  try {
    const leader=game.activePlayers.find(value=>value.id==='p1');
    const teammate=game.activePlayers.find(value=>value.id==='p2');
    Object.assign(leader,{x:70,y:35,height:0,groundHeight:0,angle:Math.PI});
    Object.assign(teammate,{x:180,y:180,height:-4,groundHeight:-4,jumpStartedAt:fixture.now()-1000,
      jumpBase:0,jumpVelocity:0});
    fixture.tick();
    assert.equal(teammate.alive,false,'falling several metres below authored support is lethal');
    const beacon=game.strikeState.reviveBeacons.find(value=>value.playerId===teammate.id);
    assert.ok(beacon);assert.deepEqual({x:beacon.x,y:beacon.y,height:beacon.height},{x:35,y:35,height:0});
    const dx=beacon.x-leader.x,dy=beacon.y-leader.y,distance=Math.hypot(dx,dy);
    leader.angle=Math.atan2(dy,dx);
    const aim={kind:'revive',targetId:teammate.id,angle:leader.angle,
      pitch:Math.atan2(beacon.height+1.05-(leader.height+1.84),distance*.05)};
    assert.equal(handlers.strikeInteractStart(aim),true);
    assert.equal(game.strikeState.reviveBeacons[0].reviverId,leader.id);
    fixture.advance(1000);assert.ok(game.strikeState.reviveBeacons[0].progress>=.49);
    assert.equal(teammate.alive,false);
    fixture.advance(1001);
    assert.equal(teammate.alive,true);assert.equal(teammate.health,101);
    assert.equal(game.strikeState.reviveBeacons.length,0);
    assert.ok(fixture.io.events.some(event=>event.name==='playerRevived'&&event.args[0]?.id===teammate.id));
  } finally {game.close();}
});

test('a solo Strike fall ends the run instead of leaving the player on implicit ground',t=>{
  const fixture=runtimeFixture(t,{humans:1}),{game,io}=fixture;
  try {
    const player=game.activePlayers.find(value=>!value.isBot);
    Object.assign(player,{x:180,y:180,height:-4,groundHeight:-4,jumpStartedAt:fixture.now()-1000,
      jumpBase:0,jumpVelocity:0});
    fixture.tick();
    assert.equal(player.alive,false);assert.equal(game.strikeState.reviveBeacons.length,0);
    assert.ok(io.events.some(event=>event.name==='gameOver'&&event.args[0]?.team==='bots'));
  } finally {game.close();}
});

test('a Strike hostile that falls off authored support is recovered instead of becoming a phantom count',t=>{
  const mapFactory=()=>{
    const layout=compactStrike(),encounter=layout.map.encounters[0];
    encounter.safeArrival=false;
    encounter.spawnGroups=[{bots:[{x:210,y:80,height:0,zone:'west'}]}];
    layout.map.encounters=[encounter];
    return layout;
  };
  const fixture=runtimeFixture(t,{humans:1,mapFactory}),{game}=fixture;
  try {
    const human=game.activePlayers.find(value=>!value.isBot);
    moveInto(human,game.gameMap.encounters[0].trigger);fixture.tick();
    assert.equal(game.strikeState.phase,'combat');
    fixture.advance(1_201);
    const hostile=game.activePlayers.find(value=>value.alive&&value.isBot);
    assert.ok(hostile?.strikeLastValidPosition);
    const valid={...hostile.strikeLastValidPosition};
    Object.assign(hostile,{x:180,y:180,height:-4,groundHeight:-4,jumpStartedAt:null});
    fixture.tick();
    assert.equal(hostile.alive,true,'a transient bad sample is not killed immediately');
    fixture.advance(501);
    assert.equal(hostile.alive,true,'a recoverable defender remains part of the encounter');
    assert.ok(Math.hypot(hostile.x-valid.x,hostile.y-valid.y)<95&&Math.abs(hostile.height-valid.height)<.1,
      'the defender returns to its most recent valid authored layer');
    assert.equal(game.strikeState.activeEnemyCount,1);
    assert.equal(game.strikeState.objectiveBeacon?.kind,'hostile');
    assert.equal(game.strikeState.objectiveBeacon?.label,'LAST HOSTILE');
    assert.ok(Math.hypot(game.strikeState.objectiveBeacon.x-hostile.x,
      game.strikeState.objectiveBeacon.y-hostile.y)<10,'the final-hostile locator follows the recovered body');
  } finally {game.close();}
});

test('the Warden runs authored carbine, LOS pressure, and bounded overdrive phases',t=>{
  // A centered random stream removes aim spread and makes every authoritative
  // shot/telegraph assertion independent of test-run ordering.
  t.mock.method(Math,'random',()=>.5);
  const fixture=runtimeFixture(t,{humans:2,mapFactory:wardenStrike}),{game,io}=fixture;
  try {
    const leader=game.activePlayers.find(value=>value.id==='p1');
    const covered=game.activePlayers.find(value=>value.id==='p2');
    Object.assign(leader,{x:400,y:140,height:0,groundHeight:0});
    Object.assign(covered,{x:400,y:270,height:0,groundHeight:0});
    fixture.tick();
    assert.equal(game.strikeState.phase,'combat');
    const boss=game.activePlayers.find(value=>value.botType==='warden');
    assert.ok(boss?.boss);assert.equal(boss.wardenPhase,1);
    assert.ok(boss.spawnReadyAt>fixture.now(),'Strike enemies announce a materialization window');
    const announced=io.events.filter(event=>event.name==='playersAdded').flatMap(event=>event.args[0]||[])
      .find(value=>value.id===boss.id);
    assert.equal(announced?.spawnReadyAt,boss.spawnReadyAt,
      'the reliable identity packet carries the authoritative reveal timestamp');
    const arrivalPosition={x:boss.x,y:boss.y};
    fixture.tick();
    assert.equal(boss.dreadAttack,null,'a materializing enemy cannot begin an attack');
    assert.deepEqual({x:boss.x,y:boss.y},arrivalPosition,'a materializing enemy remains stationary');
    fixture.setNow(boss.spawnReadyAt+1);

    // Phase one has a distinct three-round carbine cadence and authored damage.
    boss.angle=Math.atan2(leader.y-boss.y,leader.x-boss.x);
    boss.botState.dreadReadyAt=0;boss.dreadAttack=null;
    const shotsBefore=io.events.length;
    fixture.tick();
    assert.equal(boss.dreadAttack?.phase,'charge');
    assert.equal(boss.dreadAttack?.burstShots,3);
    const healthBefore=leader.health;
    fixture.advance(240);fixture.advance(80);fixture.advance(80);
    const carbineShots=io.events.slice(shotsBefore).flatMap(event=>
      event.name==='shotFired'?[event.args[0]]:
      event.name==='shotsFired'?event.args[0]:[]).filter(shot=>shot?.playerId===boss.id);
    assert.equal(carbineShots.length,3,'phase one fires exactly its authored three-round burst');
    assert.equal(boss.dreadAttack,null);
    assert.ok(healthBefore-leader.health>11&&healthBefore-leader.health<12,
      'three authored 4-damage hits land, with only bounded PvE regeneration between them');

    const handlers={};
    game.registerSocketHandlers({id:leader.id,user:{username:'warden-test'},
      on(name,fn){handlers[name]=fn;},off(){},emit(){}},{lobby:false,disconnect:false});
    const shootBoss=()=>{
      Object.assign(leader,{weapon:'sniper',lastShotAt:0,x:boss.x+75,y:boss.y,
        height:boss.height,groundHeight:boss.height,knockback:null});
      handlers.shoot({angle:Math.atan2(boss.y-leader.y,boss.x-leader.x),pitch:0});
    };

    fixture.setNow(fixture.now()+1_200);shootBoss();
    assert.equal(boss.health,110);assert.equal(boss.wardenPhase,2);
    assert.equal(game.strikeState.bossCombatPhase,2);
    assert.equal(game.strikeState.machineryState.core.state,'warden-venting');

    // Both players are inside the initial sweep arc, but only one has real
    // geometry LOS. The wall-shielded player must never take pressure damage.
    Object.assign(boss,{x:200,y:200,height:0,groundHeight:0,knockback:null});
    Object.assign(leader,{x:400,y:140,height:0,groundHeight:0,health:101,knockback:null});
    Object.assign(covered,{x:400,y:270,height:0,groundHeight:0,health:101,knockback:null});
    boss.angle=Math.atan2(leader.y-boss.y,leader.x-boss.x);
    Object.assign(boss.botState,{fear:null,fearAttackUntil:0});
    fixture.tick();
    assert.equal(boss.wardenAttack?.phase,'charge');
    assert.equal(leader.health,101,'the telegraph windup is safe');
    const startEvent=io.events.find(event=>event.name==='wardenAttack'&&event.args[0]?.event==='start');
    assert.deepEqual({sourceId:startEvent?.args[0]?.sourceId,crownId:startEvent?.args[0]?.crownId,
      attackPhase:startEvent?.args[0]?.attackPhase},
    {sourceId:'warden-core',crownId:'warden-rotating-crown',attackPhase:'charge'});
    assert.equal(game.strikeState.bossAttack?.event,'start');

    fixture.advance(100);
    assert.equal(boss.wardenAttack?.phase,'sweep');
    assert.equal(leader.health,81,'the authoritative pressure hit applies its exact authored damage');
    assert.equal(covered.health,101,'real wall geometry blocks pressure damage');
    assert.ok(Math.abs(Math.hypot(leader.knockback?.vx||0,leader.knockback?.vy||0)-180)<1e-6,
      'the exposed player receives the authored residual impulse');
    const movementEpoch=leader.movementEpoch,impactHealth=leader.health;
    fixture.tick();
    assert.equal(leader.health,impactHealth,'one sweep cannot damage the same player twice');
    assert.equal(leader.movementEpoch,movementEpoch,'one sweep cannot stack duplicate impulses');
    const liveFrame=io.events.filter(event=>event.name==='gameState').at(-1)?.args[0]
      ?.find(actor=>actor.id===boss.id);
    assert.equal(liveFrame?.wardenAttack?.phase,'sweep',
      'ordinary frames carry authoritative live sweep angle/progress');

    fixture.advance(200);
    assert.ok(leader.health>=impactHealth&&leader.health<=impactHealth+1.001,
      'the completed sweep adds no second damage hit');
    assert.equal(covered.health,101);
    assert.equal(boss.wardenAttack,null);assert.equal(game.strikeState.bossAttack,null);
    const endEvent=io.events.find(event=>event.name==='wardenAttack'&&event.args[0]?.event==='end');
    assert.equal(endEvent?.args[0]?.hitCount,1);
    const endedFrame=io.events.filter(event=>event.name==='gameState').at(-1)?.args[0]
      ?.find(actor=>actor.id===boss.id);
    assert.ok(Object.hasOwn(endedFrame,'wardenAttack'));
    assert.equal(endedFrame.wardenAttack,null,'compact frames explicitly clear the finished sweep');

    fixture.setNow(fixture.now()+1_200);shootBoss();
    assert.equal(boss.health,20);assert.equal(boss.wardenPhase,3);
    assert.equal(game.strikeState.bossCombatPhase,3);
    assert.equal(game.strikeState.machineryState.core.state,'warden-enraged');
    assert.equal(game.strikeState.machineryState.crown.state,'overdrive');
    assert.ok(Math.abs(boss.moveScale-1.4)<1e-9);
    const redguard=game.activePlayers.filter(value=>value.alive&&value.botType==='dread');
    assert.equal(redguard.length,3,'phase-three reinforcements obey the hard cap');
    assert.equal(game.strikeState.wardenReinforcementCount,3);
    assert.equal(game.strikeState.phaseEnemyTotal,4);
    assert.equal(io.events.filter(event=>event.name==='wardenReinforcements').length,1);

    Object.assign(boss,{knockback:null,angle:Math.atan2(leader.y-boss.y,leader.x-boss.x)});
    Object.assign(boss.botState,{fear:null,fearAttackUntil:0,dreadReadyAt:0});
    boss.dreadAttack=null;fixture.tick();
    assert.equal(boss.dreadAttack?.burstShots,4,'overdrive switches to its faster four-round carbine');
    fixture.tick();
    assert.equal(game.activePlayers.filter(value=>value.alive&&value.botType==='dread').length,3);
    assert.equal(io.events.filter(event=>event.name==='wardenReinforcements').length,1,
      'ordinary ticks never duplicate the bounded reinforcement cycle');
  } finally {game.close();}
});

test('starting Endless PvE still owns floor state and never creates Strike state',t=>{
  let tick;
  t.mock.method(global,'setInterval',fn=>{tick=fn;return 1;});
  t.mock.method(global,'clearInterval',()=>{});
  const game=server.createGameServer(fakeIo(),{attachConnections:false});
  try {
    game.waitingPlayers.push(player('p1','pistol'));
    game.handleStartGame({id:'p1',user:{username:'endless-test'}},{enableBots:true});
    assert.equal(game.gameMap.mode,'pve');
    assert.equal(game.strikeState,null);
    assert.equal(game.floorState.floor,1);
    assert.ok(game.activePlayers.some(value=>value.isBot));
    tick();assert.notEqual(game.floorState.phase,undefined);
  } finally {game.close();}
});

test('a real quay signal intercepts rounds, exposes nearby shells and rearms independently', async t=>{
  const {createBelsMap}=await import('../game/belsMap.js');
  const {plateDamageScale}=await import('../game/harborCreatures.js');
  const fixture=runtimeFixture(t,{humans:1,mapFactory:()=>createBelsMap()});
  const {game,handlers,io}=fixture;
  try {
    const leader=game.activePlayers[0];
    const line=game.gameMap.harbor.tram;
    Object.assign(leader,harborPoint(line.x,line.startZ,line.startHeight,'outer-light'),{groundHeight:line.startHeight});
    fixture.tick();fixture.advance(line.travelMs+2*line.gateMs);
    Object.assign(leader,harborPoint(line.x,93.5,line.endHeight,'quay'),{groundHeight:line.endHeight});
    fixture.tick();fixture.advance(2500);
    const shell=game.activePlayers.find(p=>p.botType==='shellback');
    assert.ok(shell,'the authored quay has a Shellback');
    const bell=game.gameMap.signalBells.find(b=>b.id==='pilot-signal');
    Object.assign(leader,{x:bell.x-25,y:bell.y,height:5.5,groundHeight:5.5,weapon:'pistol'});
    const aim=aimAtInteraction(leader,bell);
    const frontal={x:shell.x+20*Math.cos(shell.angle),y:shell.y+20*Math.sin(shell.angle)};
    assert.equal(plateDamageScale(shell,frontal,fixture.now()),.34);
    assert.equal(plateDamageScale(shell,{x:2*shell.x-frontal.x,y:2*shell.y-frontal.y},fixture.now()),1);
    const ring=()=>handlers.shoot(aim);
    ring();
    assert.equal(plateDamageScale(shell,frontal,fixture.now()),1.35);
    const shots=io.events.filter(e=>e.name==='shotFired');
    assert.equal(shots.at(-1).args[0].hit,'wall');
    assert.ok(Math.hypot(shots.at(-1).args[0].endX-bell.x,shots.at(-1).args[0].endY-bell.y)<14);
    fixture.setNow(fixture.now()+650);ring();
    assert.equal(io.events.filter(e=>e.name==='harborBell').length,1);
    fixture.setNow(fixture.now()+6000);ring();
    assert.equal(io.events.filter(e=>e.name==='harborBell').length,2);
  } finally {game.close();}
});

test('the Bell Eater reaches a solo player on the elevated inspection gallery; its locked hook can be dodged',async t=>{
  const {createBelsMap}=await import('../game/belsMap.js');
  const fixture=runtimeFixture(t,{humans:1,mapFactory:()=>{
    const layout=createBelsMap(1), bossRoom=layout.map.strikeEncounters.at(-1);
    layout.map.strikeEncounters=[bossRoom];
    layout.map.playerSpawns=[{x:77*20,y:94*20,height:19.5,zone:'mouth'}];
    bossRoom.safeArrival=false;
    return layout;
  }});
  const {game}=fixture;
  try {
    const human=game.activePlayers[0];
    fixture.tick();fixture.advance(1250);
    const boss=game.activePlayers.find(p=>p.botType==='bellEater');
    assert.ok(boss?.boss);
    assert.equal(game.strikeState.bossId,boss.id);
    assert.equal(boss.harborAttack?.kind,'hook');
    const initialHealth=human.health,attack=boss.harborAttack;
    fixture.advance(attack.windup+attack.duration);
    assert.ok(human.health<initialHealth,'hook connects from the lower sounding stage to the upper gallery');
    assert.ok(boss.shellOpenUntil>fixture.now());
    human.knockback=null;
    Object.assign(human,{x:77*20,y:94*20});
    fixture.advance(1800);
    assert.equal(boss.harborAttack?.kind,'hook');
    const second=boss.harborAttack;
    human.x+=70;
    const beforeDodge=human.health;
    fixture.advance(second.windup+second.duration);
    assert.ok(human.health>=beforeDodge,'leaving the warned line avoids the hook');
  } finally {game.close();}
});

test('Rigging Skate dives toward its observed spot, damages once and clears its networked attack',async()=>{
  const {tickHarborCreature}=await import('../game/harborCreatures.js');
  const {playerFrame}=await import('../game/snapshots.js');
  const bot={id:'skate',botType:'riggingSkate',x:0,y:0,height:0,hoverOffset:1.9,angle:0,botState:{}};
  const player={id:'runner',alive:true,x:110,y:0,height:0};
  const impacts=[], actions={
    reachUntilWall:(_,d)=>d, canHit:()=>true,
    flyTo:(x,y,hover)=>{Object.assign(bot,{x,y,hoverOffset:hover});return true;},
    hit:p=>impacts.push(p.id),
  };
  tickHarborCreature(bot,player,[player],1000,actions);
  const attack=playerFrame(bot).harborAttack;
  assert.equal(attack.kind,'dive');
  tickHarborCreature(bot,player,[player],1000+attack.windup-5,actions);
  assert.equal(bot.x,0);
  for(let i=1;i<=10;i++)
    tickHarborCreature(bot,player,[player],1000+attack.windup+attack.duration*i/10,actions);
  assert.deepEqual(impacts,['runner']);
  assert.equal(playerFrame(bot).harborAttack,null);
  assert.ok(playerFrame(bot).hoverOffset<1.89);
});

test('first-person shots at the visible eyes and shoulders hit every harbor species on its authored floor',async()=>{
  const THREE=await import('three');
  const {createBelsMap}=await import('../game/belsMap.js');
  const {createHarborCreature,poseHarborCreature}=await import('../public/harborCreatures.mjs');
  const {traceShot}=await import('../game/hitscan.js');
  const {map,walls}=createBelsMap(1);
  const cases=[
    {type:'shellback',floor:5.5,x:37,z:77,from:[42,81],eye:[.36,.84,-1.07],shoulder:[-.64,1.04,-.49]},
    {type:'riggingSkate',floor:5.5,x:46,z:84,hover:1.9,from:[50,87],eye:[.215,.55,-.60],shoulder:[-.597,.6696,-.0606]},
    {type:'bellEater',floor:16,x:77,z:76,from:[82,80],eye:[.68,2.10,-2.02],shoulder:[-1.2,2.22,-.80]},
  ];
  for(const {type,floor,x,z,from,eye,shoulder,hover=0} of cases) {
    const viewer={id:'runner',x:from[0]*20,y:from[1]*20,height:floor};
    const bot={id:type,botType:type,alive:true,x:x*20,y:z*20,height:floor,hoverOffset:hover,
      angle:Math.atan2(from[1]-z,from[0]-x)};
    const presentation=createHarborCreature(type);
    presentation.group.position.set(x,floor+hover,z);
    presentation.group.rotation.y=-bot.angle-Math.PI/2;
    presentation.group.updateMatrixWorld(true);
    const origin=new THREE.Vector3(from[0],floor+1.84,from[1]);
    const landmarks=[eye,shoulder];
    if(presentation.plates.length)landmarks.push('open valve');
    for(const location of landmarks) {
      let landmark=location;
      if(location==='open valve') {
        const now=Date.now();bot.shellOpenUntil=now+3600;
        for(let i=0;i<25;i++)poseHarborCreature(presentation,bot,now,0,0,.05,0);
        presentation.group.updateMatrixWorld(true);
        const plate=presentation.plates[2].hinge.children[0];
        const point=new THREE.Vector3().fromBufferAttribute(plate.geometry.attributes.position,5*15+12);
        landmark=presentation.group.worldToLocal(plate.localToWorld(point)).toArray();
      }
      const target=presentation.group.localToWorld(new THREE.Vector3(...landmark));
      const ray=target.sub(origin).normalize();
      const visual=new THREE.Raycaster(origin,ray).intersectObject(presentation.body);
      assert.ok(visual.length,type+' sightline passes through the visible mesh at '+landmark.join(','));
      const shot=traceShot(viewer,Math.atan2(ray.z,ray.x),walls,[bot],undefined,Math.asin(ray.y),map);
      assert.equal(shot.targetId,type);
      const distance=Math.hypot((shot.endX-viewer.x)*.05,(shot.endY-viewer.y)*.05,shot.endHeight-shot.height);
      assert.ok(Math.abs(visual[0].distance-distance)<.72,type+' damage starts at its visible shell');
    }
  }
});
