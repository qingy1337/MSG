// Explicit wire contract. Never serialize bot brains, account identifiers, or paths.
const FIELDS=['id','name','displayName','color','weapon','weaponSkinKey','primaryWeapon','primaryWeaponSkinKey','secondaryWeapon','secondaryWeaponSkinKey','weaponSwapUntil','spawnShieldUntil','x','y','angle','alive','health','maxHealth',
  'isBot','team','botType','botRank','strikeEncounterId','wardenPhase','spawnReadyAt','bodyHeight','hoverOffset','height','groundHeight','ceilingHeight','jumpStartedAt','jumpBase','jumpVelocity','jumpInputSeq','jumpPlatformId','groundPlatformId','platformId','lastProcessedInput','movementEpoch','shotgunShotsRemaining','shotgunReloadUntil','grenades','ashCharge','ashUntil',
  'armorAppearance','armorStats'];
// Static identity/loadout data is sent by gameStarting/floorStarting. At 20 Hz,
// repeating names, colors, teams and both loadout slots for every bot wastes a
// large fraction of later-floor bandwidth.
const FRAME_FIELDS=['id','x','y','angle','alive','health','isBot',
  'wardenPhase','height','groundHeight','ceilingHeight','jumpStartedAt','jumpBase','jumpVelocity','jumpInputSeq',
  'jumpPlatformId','groundPlatformId','platformId','lastProcessedInput','movementEpoch',
  'shotgunShotsRemaining','shotgunReloadUntil','grenades','ashCharge','ashUntil'];
const DASH_FIELDS=['dashRemaining','dashCoastRemaining','dashX','dashY','dashReadyAt','dashUsedInAir'];
function copyState(player,fields){const result={};for(const key of fields)if(player[key]!==undefined)result[key]=player[key];
  if(Number.isFinite(player.tramAt))result.tramAt=player.tramAt;
  // Only an equipped, active exotic needs transient ability state. Keep armor
  // inventory, stat rolls, and ordinary PvP frames off this 20 Hz path.
  if(player.armorStats?.airDash)for(const key of DASH_FIELDS)result[key]=player[key]??(key==='dashUsedInAir'?false:0);
  if(player.armorStats?.grenadeRefill)result.grenadeRefillAt=player.grenadeRefillAt??0;
  // Frames are merged client-side, so the end of residual impact motion must
  // be explicit or an old velocity can be resurrected by retained state.
  if(player.knockback!==undefined)result.knockback=player.knockback?{...player.knockback}:null;
  // Send an explicit null after an Ogre attack ends. Compact frames are merged
  // into the previous client state, so omitting this field would leave the old
  // beam rendered while the Ogre walks away from its final traced endpoint.
  if(player.ogreAttack!==undefined)result.ogreAttack=player.ogreAttack?
    {...player.ogreAttack,beam:player.ogreAttack.beam?{...player.ogreAttack.beam}:undefined}:null;
  if(player.dreadAttack!==undefined)result.dreadAttack=player.dreadAttack?{...player.dreadAttack}:null;
  if(player.wardenAttack!==undefined)result.wardenAttack=player.wardenAttack?{...player.wardenAttack}:null;
  if(player.guardianAttack!==undefined)result.guardianAttack=player.guardianAttack?{...player.guardianAttack}:null;
  if(player.harborAttack!==undefined)result.harborAttack=player.harborAttack?{...player.harborAttack}:null;
  if(player.shellOpenUntil!==undefined)result.shellOpenUntil=player.shellOpenUntil;
  if(player.botType==='riggingSkate')result.hoverOffset=player.hoverOffset;
  return result;
}
function playerSnapshot(player){return copyState(player,FIELDS);}
function playerFrame(player){return copyState(player,FRAME_FIELDS);}
module.exports={playerSnapshot,playerFrame};
