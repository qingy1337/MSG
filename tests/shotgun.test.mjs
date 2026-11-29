import {test} from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import shotgun from '../game/shotgun.js';
import server from '../game/gameServer.js';
import weapons from '../public/weapons.js';
import skins from '../lib/skins.js';
import {createShotgun,poseShotgun,triggerShotgunChamber,shotgunMuzzleStyle,shotgunPelletColor} from '../public/shotgun.mjs';
import {muzzleFlashScaleForWeapon} from '../public/muzzleFlash.mjs';
import {SHOTGUN_SPREAD_RADIANS,shotgunReticleDiameter} from '../public/shotgunCrosshair.mjs';

const shooter={id:'s',x:100,y:250,height:0,alive:true,weapon:'shotgun',weaponSkinKey:'shotgun_bubble_trouble'};
const target={id:'t',x:160,y:250,height:0,alive:true,health:201};
const map={width:1800,height:1200,ceiling:7.5,terrain:[]};
test('shotgun reticle ring projects the authoritative pellet cone at the camera FOV',()=>{
  assert.equal(SHOTGUN_SPREAD_RADIANS,0.085);
  const diameter=shotgunReticleDiameter(900,68);
  assert.ok(diameter>113&&diameter<114);
  assert.equal(shotgunReticleDiameter(450,68),diameter/2,'reticle scales with viewport height');
  assert.equal(shotgunReticleDiameter(0,68),0);
});

test('shotgun pellets spread, respect walls and friendly filtering, and lose damage at range',()=>{
  assert.equal(shotgun.shotgunPelletDamageAtDistance(100),12.5);
  assert.equal(shotgun.shotgunPelletDamageAtDistance(120),12.5);
  assert.equal(shotgun.shotgunPelletDamageAtDistance(185),9.9);
  assert.equal(shotgun.shotgunPelletDamageAtDistance(230),8.1);
  assert.equal(shotgun.shotgunPelletDamageAtDistance(300),5.3);
  assert.equal(shotgun.shotgunPelletDamageAtDistance(395),1.5);
  assert.equal(shotgun.shotgunPelletDamageAtDistance(560),1);
  const fire=(players,walls=[],allow=()=>true)=>shotgun.traceShotgun(shooter,0,0,walls,players,allow,map,()=>0);
  const close=fire([target]);assert.equal(close.pellets.length,8);assert.equal(close.damage.get('t'),100);
  assert.equal(new Set(close.pellets.map(p=>`${p.angle}/${p.pitch}`)).size,8);
  const far=fire([{...target,x:500}]);assert.ok((far.damage.get('t')||0)<30);
  assert.equal(fire([target],[{x:130,y:0,width:10,height:1200,top:7.5}]).damage.size,0);
  assert.equal(fire([target],[],()=>false).damage.size,0);
  const elevated=fire([{...target,height:4}]);assert.equal(elevated.damage.size,0);
  const split=fire([{...target,id:'left',x:240,y:232},{...target,id:'right',x:240,y:268}]);
  assert.equal(split.damage.size,2,'a spread can hit multiple enemies');
});

test('server enforces 200 ms between shotgun barrels and reloads after the second',t=>{
  let now=100000;
  t.mock.method(global,'setInterval',()=>0);t.mock.method(Date,'now',()=>now);
  let connect;const handlers={},events=[];
  const game=server.createGameServer({on(_,fn){connect=fn;},emit(name,data){events.push({name,data});},to(){return this;}});
  connect({id:'s',on(name,fn){handlers[name]=fn;}});
  try {
    game.gameInProgress.status=true;
    game.activePlayers.push({...shooter},{...target});
    handlers.shoot({angle:0,damage:999,pellets:999});
    assert.equal(game.activePlayers[1].health,101);
    assert.equal(events.filter(e=>e.name==='shotFired').length,1);
    assert.equal(events.find(e=>e.name==='shotFired').data.pellets.length,8);
    assert.equal(events.find(e=>e.name==='shotFired').data.shotgunBarrel,0);
    assert.equal(events.find(e=>e.name==='shotFired').data.weaponSkinKey,'shotgun_bubble_trouble');
    handlers.shoot({angle:0});
    now+=199;handlers.shoot({angle:0});
    assert.equal(events.filter(e=>e.name==='shotFired').length,1);
    assert.equal(game.activePlayers[0].shotgunShotsRemaining,1);
    now++;handlers.shoot({angle:0});
    assert.equal(game.activePlayers[1].health,1,'the second barrel fires at 200 ms');
    assert.equal(events.filter(e=>e.name==='shotFired').at(-1).data.shotgunBarrel,1);
    assert.equal(game.activePlayers[0].shotgunShotsRemaining,0);
    now+=999;
    handlers.shoot({angle:0,shotgunShotsRemaining:2,shotgunReloadUntil:0});
    assert.equal(events.filter(e=>e.name==='shotFired').length,2,'cannot bypass the reload');
    game.gameWalls.push({x:130,y:0,width:10,height:600,top:7.5});
    now++;handlers.shoot({angle:0});assert.equal(game.activePlayers[1].health,1);
    assert.equal(game.activePlayers[0].shotgunShotsRemaining,1);
    now+=200;handlers.shoot({angle:0});
    assert.equal(game.activePlayers[0].shotgunShotsRemaining,0);
    assert.equal(events.filter(e=>e.name==='shotFired').length,4,'next reload gives another two shots');
  } finally {game.close();}
});

test('shotgun has a selectable registry entry, free default skin and detailed models at both scales',()=>{
  assert.equal(weapons.WEAPONS.shotgun.automatic,false);
  assert.equal(weapons.WEAPONS.shotgun.cooldownMs,200);
  assert.equal(weapons.WEAPONS.shotgun.reloadMs,1000);
  assert.equal(weapons.WEAPONS.shotgun.description,'Eight-pellet hitscan blast.');
  assert.equal(skins.DEFAULT_SKIN_BY_WEAPON.shotgun,'shotgun_default');
  assert.equal(skins.ALL_SKINS_BY_KEY.shotgun_silverline.price,2000);
  assert.equal(skins.ALL_SKINS_BY_KEY.shotgun_bubble_trouble.price,4000);
  assert.equal(skins.ALL_SKINS_BY_KEY.shotgun_imperial_dragon.price,5000);
  assert.equal(muzzleFlashScaleForWeapon('shotgun'),1.65);
  assert.equal(muzzleFlashScaleForWeapon('sniper'),1.5);
  assert.equal(muzzleFlashScaleForWeapon('pistol'),1);
  for(const skin of skins.WEAPON_SKINS.shotgun) for(const length of [0.68,1.05]) {
      const model=createShotgun(skin.key,length);
      for(const name of ['receiver','pump','ejection-port','muzzle-bore'])assert.ok(model.getObjectByName(name));
      const bounds=new THREE.Box3().setFromObject(model);assert.ok(bounds.min.z<=-length&&bounds.min.z>=-length*1.025);
      model.traverse(m=>{if(m.geometry)assert.ok([...m.geometry.attributes.position.array].every(Number.isFinite));});
      poseShotgun(model,0.43);assert.ok(model.getObjectByName('pump').position.z>0.13);
      poseShotgun(model,0.85);assert.equal(model.getObjectByName('pump').position.z,0);
      if(skin.key==='shotgun_silverline') {
        assert.ok(model.getObjectByName('silver-sight-rib'));
        assert.ok(model.getObjectByName('silver-muzzle-ring'));
        const shroud=model.getObjectByName('barrel-shroud');
        assert.ok(shroud);
        assert.equal(shroud.geometry.type,'ExtrudeGeometry','main shell has flat faces and semicircular side caps');
        const shroudBounds=new THREE.Box3().setFromObject(shroud);
        assert.ok(shroudBounds.max.x-shroudBounds.min.x>length*0.21,'double-barrel body has a wider silhouette');
        assert.equal(model.getObjectByName('barrel'),undefined);
        assert.equal(model.getObjectByName('magazine-tube'),undefined,'stacked tubes are replaced by one enclosed shroud');
        assert.ok(model.getObjectByName('pump-inset'));
        assert.equal(model.getObjectByName('pump-inset').geometry.type,'RoundedBoxGeometry');
        assert.equal(model.getObjectByName('silver-muzzle-ring').geometry.type,'ExtrudeGeometry');
        assert.equal(model.getObjectsByProperty('name','muzzle-bore').length,2,'silver muzzle visibly contains two barrels');
        assert.equal(model.getObjectsByProperty('name','barrel-rim').length,2);
        assert.equal(model.getObjectsByProperty('name','pump-rib').length,0,'silver pump is one smooth inset, not segmented ribs');
        assert.equal(model.getObjectsByProperty('name','stock-rail').length,2);
        const rearHandle=model.getObjectByName('rear-handle');
        const rearLoop=model.getObjectByName('rear-handle-loop');
        assert.ok(rearHandle,'a swept grip breaks up the camera-facing stock end');
        assert.ok(rearLoop,'the formerly blunt rear plate is an open handle loop');
        assert.equal(rearLoop.geometry.type,'ExtrudeGeometry');
        assert.equal(rearLoop.geometry.parameters.shapes.holes.length,1,'the rear loop has visible negative space');
        assert.ok(rearHandle.position.y<rearLoop.position.y);
        assert.ok(rearHandle.position.z>=rearLoop.position.z,'the grip is not hidden behind the rear loop');
        assert.ok(rearHandle.rotation.x<0);
        const finish=model.getObjectByName('receiver').material;
        assert.ok(finish.metalness>=0.6&&finish.metalness<0.75,'silver remains reflective without turning black absent an environment map');
        assert.ok(finish.roughness<0.2);
        assert.ok(finish.color.r>0.25&&finish.color.r<0.5,'finish is mid-silver rather than white');
        assert.ok(finish.emissiveIntensity>0,'dark rooms retain a subtle silver base');
      } else if(skin.key==='shotgun_bubble_trouble') {
        assert.equal(model.getObjectsByProperty('name','bubble-chamber').length,2);
        assert.equal(model.getObjectsByProperty('name','energy-core').length,2);
        assert.equal(model.getObjectsByProperty('name','floating-bubble').length,10);
        assert.equal(model.getObjectsByProperty('name','muzzle-bore').length,2);
        assert.equal(model.getObjectsByProperty('name','reactor-trim').length,2);
        assert.equal(model.getObjectsByProperty('name','chamber-guard').length,4);
        assert.equal(model.getObjectsByProperty('name','chroma-shroud').length,2);
        assert.equal(model.getObjectsByProperty('name','chroma-top-panel').length,0,
          'separate top plates no longer clutter the continuous chamber armor');
        assert.equal(model.getObjectsByProperty('name','receiver-chroma-panel').length,2);
        assert.equal(model.getObjectsByProperty('name','pump-wing').length,2);
        assert.equal(model.getObjectsByProperty('name','status-light').length,2);
        assert.equal(model.getObjectsByProperty('name','reactor-port').length,2);
        assert.equal(model.getObjectsByProperty('name','reactor-interface-collar').length,2);
        assert.equal(model.getObjectsByProperty('name','bubble-dimple').length,6);
        assert.equal(model.getObjectsByProperty('name','bubble-dimple-rim').length,6);
        assert.equal(model.getObjectsByProperty('name','chamber-energy-burst').length,2);
        assert.equal(model.getObjectsByProperty('name','chamber-energy-ring').length,2);
        assert.equal(model.getObjectsByProperty('name','chamber-energy-hot-core').length,2);
        assert.equal(model.getObjectsByProperty('name','chamber-energy-wash').length,2);
        assert.ok(model.getObjectByName('reactor-bridge'));
        const chambers=model.getObjectsByProperty('name','bubble-chamber');
        assert.ok(chambers.every(chamber=>chamber.material.transparent&&!chamber.material.depthWrite));
        assert.deepEqual(chambers.map(chamber=>chamber.material.color.getHexString()),['007d95','58209d']);
        assert.ok(chambers.every(chamber=>chamber.material.opacity>=0.5),'saturated glass resists washed-out room lighting');
        assert.equal(model.getObjectByName('receiver').material.color.getHexString(),'071f30');
        const floating=model.getObjectByName('floating-bubble'),before=floating.position.clone();
        const core=model.getObjectByName('energy-core'),coreRotation=core.rotation.z;
        poseShotgun(model,1,2.1);
        assert.ok(floating.position.distanceTo(before)>0,'bubbles drift inside their chambers');
        assert.equal(core.geometry.type,'TubeGeometry','colored energy cores spiral through the glass');
        assert.notEqual(core.rotation.z,coreRotation,'energy spirals counter-rotate inside the chambers');
        assert.deepEqual(model.getObjectsByProperty('name','chroma-shroud').map(part=>part.material.color.getHexString()),
          ['009cae','7430bb']);
        for(const name of ['chroma-shroud','receiver-chroma-panel']) {
          const panels=model.getObjectsByProperty('name',name);
          assert.ok(panels.every(part=>part.geometry.type==='CylinderGeometry'&&part.userData.molded),
            `${name} follows the round body instead of using flat plates`);
          assert.equal(model.getObjectsByProperty('name',`${name}-end-cap`).length,4,
            `${name} blends into the body with curved end caps`);
        }
        assert.ok(model.getObjectsByProperty('name','chamber-guard').every(part=>part.geometry.type==='CylinderGeometry'),
          'longitudinal chamber guards follow the edges of the molded shrouds');
        assert.deepEqual(shotgunMuzzleStyle(skin.key,0),{barrel:-1,color:'#5ff7ff'});
        assert.deepEqual(shotgunMuzzleStyle(skin.key,1),{barrel:1,color:'#ce70ff'});
      } else if(skin.key==='shotgun_imperial_dragon') {
        assert.equal(model.getObjectsByProperty('name','muzzle-bore').length,2);
        assert.equal(model.getObjectsByProperty('name','dragon-eye').length,0);
        assert.equal(model.getObjectsByProperty('name','dragon-horn').length,2);
        for(const [horn,collar] of model.getObjectsByProperty('name','dragon-horn')
          .map((part,index)=>[part,model.getObjectsByProperty('name','dragon-horn-collar')[index]])) {
          const hornBounds=new THREE.Box3().setFromObject(horn);
          const collarBounds=new THREE.Box3().setFromObject(collar);
          assert.ok(hornBounds.intersectsBox(collarBounds),'each horn is seated in its collar');
          const shellBounds=new THREE.Box3().setFromObject(model.getObjectByName('dragon-forearm'));
          const base=horn.localToWorld(new THREE.Vector3(0,-horn.geometry.parameters.height/2,0));
          assert.ok(base.y<shellBounds.max.y-length*0.01&&
            base.x>shellBounds.min.x&&base.x<shellBounds.max.x&&
            base.z>shellBounds.min.z&&base.z<shellBounds.max.z,
          'the center of each horn base is buried inside the barrel shell');
        }
        assert.equal(model.getObjectsByProperty('name','dragon-cheek').length,0);
        assert.equal(model.getObjectsByProperty('name','dragon-top-filigree').length,2);
        assert.equal(model.getObjectsByProperty('name','dragon-top-branch').length,2);
        assert.equal(model.getObjectsByProperty('name','dragon-scale').length,8);
        assert.ok(model.getObjectByName('dragon-muzzle-rim'));
        const frontWidth=new THREE.Box3().setFromObject(model.getObjectByName('dragon-forearm')).getSize(new THREE.Vector3()).x;
        const receiverWidth=new THREE.Box3().setFromObject(model.getObjectByName('receiver')).getSize(new THREE.Vector3()).x;
        const muzzleWidth=new THREE.Box3().setFromObject(model.getObjectByName('dragon-muzzle-rim')).getSize(new THREE.Vector3()).x;
        assert.ok(frontWidth>receiverWidth,'the front barrel is broader than the receiver');
        assert.ok(muzzleWidth<frontWidth*0.8,'the muzzle retains its narrower original width');
        const handhold=model.getObjectByName('dragon-pump-grip');
        assert.ok(handhold);
        assert.ok(new THREE.Box3().setFromObject(handhold).min.y>-length*0.13,
          'the pump handhold stays tucked close beneath the forearm');
        assert.equal(model.getObjectByName('dragon-spine'),undefined,
          'the top has no broad gold slab');
        assert.equal(model.getObjectByName('stock'),undefined,
          'the receiver and stock form one continuous rear shell');
        assert.equal(model.getObjectsByProperty('name','dragon-shell-well').length,2);
        assert.equal(model.getObjectsByProperty('name','dragon-shell').length,2);
        assert.equal(model.getObjectsByProperty('name','dragon-shell-head').length,2);
        assert.equal(model.getObjectByName('receiver').material.color.getHexString(),'a8171d');
        const rearBlock=new THREE.Box3().setFromObject(model.getObjectByName('receiver'));
        assert.equal(model.getObjectByName('dragon-forearm').geometry.parameters.radius,0.03);
        assert.ok(rearBlock.max.z<length*0.04,
          'the continuous rear shell stops shortly behind the action');
        assert.ok(Math.abs(rearBlock.max.y-length*0.077)<1e-5,
          'the top of the rear block stays at its original height');
        assert.ok(rearBlock.min.y>-length*0.092,
          'the rear block loses height only from its underside');
        const topLines=model.getObjectsByProperty('name','dragon-top-filigree');
        for(const [index,shellName] of ['receiver','dragon-forearm'].entries()) {
          const goldTop=new THREE.Box3().setFromObject(topLines[index]).max.y;
          const shellTop=new THREE.Box3().setFromObject(model.getObjectByName(shellName)).max.y;
          assert.ok(goldTop>shellTop&&goldTop-shellTop<length*0.009,
            'gold top details sit shallowly in the lacquer rather than above it');
        }
        const width=bounds.max.x-bounds.min.x;
        assert.ok(width>length*0.24&&width<length*0.255,
          'the complete dragon shotgun is wider without becoming bulky');
      } else if(skin.key==='shotgun_undertone') {
        assert.equal(model.getObjectsByProperty('name','tuned-bronze-barrel').length,2);
        assert.equal(model.getObjectsByProperty('name','muzzle-bore').length,2);
        assert.ok(model.getObjectByName('pump').getObjectByName('barrel-cradle'));
        assert.notEqual(shotgunMuzzleStyle(skin.key,0).color,shotgunMuzzleStyle(skin.key,1).color);
      } else {
        for(const name of ['barrel','magazine-tube','stock'])assert.ok(model.getObjectByName(name));
      }
      model.traverse(m=>{m.geometry?.dispose();m.material?.dispose();});
    }
});

test('Bubble Trouble surges only the chamber corresponding to each fired barrel',()=>{
  const model=createShotgun('shotgun_bubble_trouble',0.68);
  const bursts=model.getObjectsByProperty('name','chamber-energy-burst');
  assert.deepEqual(bursts.map(effect=>effect.visible),[false,false]);
  assert.equal(triggerShotgunChamber(model,0,2),true);
  poseShotgun(model,0.04,2.04);
  assert.equal(bursts[0].visible,true);assert.equal(bursts[1].visible,false);
  assert.equal(bursts[0].material.color.getHexString(),'2fffff');
  const hotCores=model.getObjectsByProperty('name','chamber-energy-hot-core');
  const washes=model.getObjectsByProperty('name','chamber-energy-wash');
  assert.equal(hotCores[0].visible,true);assert.ok(hotCores[0].material.opacity>0.8);
  assert.equal(washes[0].visible,true);assert.ok(washes[0].material.opacity>0.2);
  const firstZ=bursts[0].position.z;
  poseShotgun(model,0.12,2.12);
  assert.ok(bursts[0].position.z<firstZ,'energy travels forward through the chamber');
  assert.ok(model.getObjectsByProperty('name','bubble-chamber')[0].material.emissiveIntensity>0.13,
    'the fired chamber glass flashes with the moving energy');
  const litChamber=model.getObjectsByProperty('name','bubble-chamber')[0];
  assert.ok(litChamber.material.emissiveIntensity>5,'the entire fired chamber becomes a strong light source');
  assert.ok(litChamber.material.emissive.g>0.8&&litChamber.material.emissive.b>0.8,
    'the cyan chamber reaches a saturated cyan-white flash');
  assert.equal(triggerShotgunChamber(model,1,2.12),true);
  poseShotgun(model,0.02,2.14);
  assert.equal(bursts[1].visible,true);assert.equal(bursts[1].material.color.getHexString(),'d23fff');
  poseShotgun(model,0.4,2.5);
  assert.deepEqual(bursts.map(effect=>effect.visible),[false,false]);
  model.traverse(object=>{object.geometry?.dispose();object.material?.dispose();});
});

test('Imperial Dragon cycles only the cartridge corresponding to the fired barrel',()=>{
  const model=createShotgun('shotgun_imperial_dragon',0.68);
  const shells=model.getObjectsByProperty('name','dragon-shell');
  const start=shells.map(shell=>shell.position.z);
  assert.equal(triggerShotgunChamber(model,0,2),true);
  poseShotgun(model,0.24,2.24);
  assert.ok(shells[0].position.z>start[0]);
  assert.equal(shells[1].position.z,start[1]);
  poseShotgun(model,0.5,2.5);
  assert.equal(shells[0].position.z,start[0]);
  model.traverse(part=>{part.geometry?.dispose();part.material?.dispose();});
});

test('the themed shotguns use their own alternating muzzle colors',()=>{
  assert.equal(shotgunMuzzleStyle('shotgun_default',0),null);
  assert.equal(shotgunMuzzleStyle('shotgun_silverline',1),null);
  assert.deepEqual(shotgunMuzzleStyle('shotgun_bubble_trouble',2),{barrel:-1,color:'#5ff7ff'});
  assert.equal(shotgunPelletColor('shotgun_bubble_trouble',0,false),'#5ff7ff');
  assert.equal(shotgunPelletColor('shotgun_bubble_trouble',1,true),'#ce70ff');
  assert.deepEqual(shotgunMuzzleStyle('shotgun_imperial_dragon',0),{barrel:-1,color:'#ff9d2e'});
  assert.deepEqual(shotgunMuzzleStyle('shotgun_imperial_dragon',1),{barrel:1,color:'#ff9d2e'});
  assert.equal(shotgunPelletColor('shotgun_imperial_dragon',0,false),'#ff9d2e');
  assert.equal(shotgunPelletColor('shotgun_default',0,false),'#9dfff3');
  assert.equal(shotgunPelletColor('shotgun_default',0,true),'#ffce8c');
});

test('joining with the shotgun preserves the selection and assigns its default skin',t=>{
  t.mock.method(global,'setInterval',()=>0);
  let connect;const handlers={};
  const game=server.createGameServer({on(_,fn){connect=fn;},emit(){},to(){return this;}});
  connect({id:'s',user:{username:'shotgun-test'},on(name,fn){handlers[name]=fn;},join(){}});
  try {
    handlers.join({displayName:'Tester',weapon:'shotgun'});
    assert.equal(game.waitingPlayers[0].weapon,'shotgun');
    assert.equal(game.waitingPlayers[0].weaponSkinKey,'shotgun_default');
    assert.equal(game.waitingPlayers[0].primaryWeapon,'shotgun');
    assert.equal(game.waitingPlayers[0].primaryWeaponSkinKey,'shotgun_default');
    assert.equal(game.waitingPlayers[0].secondaryWeapon,'pistol');
    assert.equal(game.waitingPlayers[0].secondaryWeaponSkinKey,'pistol_default');
  } finally {game.close();}
});
