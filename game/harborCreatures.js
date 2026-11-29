// Distances on the plan are in arena units. Heights and visible models use metres.
const SCALE = 0.05;
const CREATURES = Object.freeze({
  shellback: { name: 'Shellback', color: '#e6d3a2', health: 138, bodyRadius: 24, bodyHeight: 1.48,
    eyeHeight: 1.02, speed: 0.92, standoff: 45, turn: 0.12 },
  riggingSkate: { name: 'Rigging Skate', color: '#287e8d', health: 90, bodyRadius: 21, bodyHeight: 0.85,
    hover: 1.9, eyeHeight: 2.33, speed: 1.12, standoff: 100, turn: 0.24 },
  bellEater: { name: 'Bell Eater', color: '#c98153', health: 1120, bodyRadius: 46, bodyHeight: 4.15,
    eyeHeight: 2.45, speed: 0.78, standoff: 135, turn: 0.105 },
});
const wrap = angle => Math.atan2(Math.sin(angle), Math.cos(angle));
const clamp = (n, lo, hi) => Math.max(lo, Math.min(hi, n));

// Local ellipsoids follow the low mantel, broad fins, feeding claws and high
// conch. Empty space under a fin or beside the boss crest is real firing space.
const hitVolumes = {
  shellback: [[0,.85,-.12,1.02,.64,1.16],
    ...[-1,1].flatMap(s=>[[s*.42,.54,-.96,.25,.24,.46],[s*.92,.64,.03,.55,.22,.77]])],
  riggingSkate: [[0,.51,-.08,.38,.29,.95],[0,.43,.83,.16,.14,.50],
    ...[-1,1].map(s=>[s*.74,.47,.02,.72,.25,.56])],
  bellEater: [[0,1.98,-.35,1.79,1.12,1.98],[-.39,2.93,.08,1.76,1.23,1.1],
    ...[-1,1].flatMap(s=>[[s*1.72,1.71,-2.13,.69,.53,.96],[s*1.99,1.62,.18,.94,.39,1.27]])],
};
const openVolumes = {
  shellback:[...hitVolumes.shellback,...[-1,1].flatMap(s=>[
    [s*.58,1.40,-.75,.43,.13,.39],[s*.66,1.57,-.10,.57,.22,.58],
    [s*.56,1.48,.48,.51,.19,.45]])],
  bellEater:[...hitVolumes.bellEater,...[-1,1].flatMap(s=>[
    [s*1.10,2.99,-1.50,.82,.30,.68],[s*1.15,3.19,-.67,.84,.32,.68]])],
};
function creatureHitDistance(shooter, bot, dx, dy, height, slope) {
  const co=Math.cos(bot.angle), si=Math.sin(bot.angle);
  const ox=shooter.x-bot.x, oy=shooter.y-bot.y;
  const x=(oy*co-ox*si)*SCALE, z=-(ox*co+oy*si)*SCALE;
  const y=height-(bot.height||0)-(bot.hoverOffset||0);
  const vx=(dy*co-dx*si)*SCALE,vz=-(dx*co+dy*si)*SCALE;
  let nearest=Infinity;
  const volumes=bot.shellOpenUntil>Date.now()?openVolumes[bot.botType]||hitVolumes[bot.botType]:hitVolumes[bot.botType];
  for(const [cx,cy,cz,rx,ry,rz] of volumes) {
    const nx=(x-cx)/rx, ny=(y-cy)/ry, nz=(z-cz)/rz;
    const tx=vx/rx,ty=slope/ry,tz=vz/rz,a=tx*tx+ty*ty+tz*tz;
    const b=nx*tx+ny*ty+nz*tz,c=nx*nx+ny*ny+nz*nz-1,d=b*b-a*c;
    if(d<0||a<1e-12)continue;
    const root=Math.sqrt(d);
    if(-b+root>=0)nearest=Math.min(nearest,Math.max(0,(-b-root)/a));
  }
  return nearest;
}

// Clip the actual pellet/round against the bell's resonating body. Its bracket and
// intervening actors have already clipped this segment in the ordinary shot trace.
function struckBell(shot, bells) {
  const dx = (shot.endX - shot.x) * SCALE;
  const dy = shot.endHeight - shot.height;
  const dz = (shot.endY - shot.y) * SCALE;
  const length = Math.hypot(dx, dy, dz);
  if (length < 0.000001) return null;
  const ux = dx / length, uy = dy / length, uz = dz / length;
  let nearest = length, hit = null;
  for (const bell of bells) {
    const x = (bell.x - shot.x) * SCALE, y = bell.height - shot.height, z = (bell.y - shot.y) * SCALE;
    const projection = x * ux + y * uy + z * uz;
    const discriminant = (bell.radius ?? 0.55) ** 2 - (x * x + y * y + z * z - projection ** 2);
    if (discriminant < 0) continue;
    const half = Math.sqrt(discriminant), entry = Math.max(0, projection - half);
    if (projection + half < 0 || entry > nearest) continue;
    nearest = entry;
    hit = { bell, distance: Math.hypot(ux, uz) * entry / SCALE,
      x: shot.x + ux * entry / SCALE, y: shot.y + uz * entry / SCALE, height: shot.height + uy * entry };
  }
  return hit;
}

function resonate(bell, bots, now) {
  for (const bot of bots) {
    if (!bot.alive || (bot.botType !== 'shellback' && bot.botType !== 'bellEater')) continue;
    const middle = bot.height + bot.bodyHeight / 2;
    if (Math.hypot(bell.x - bot.x, bell.y - bot.y, (bell.height - middle) / SCALE) > (bell.range ?? 360)) continue;
    bot.shellOpenUntil = Math.max(bot.shellOpenUntil || 0, now + (bot.boss ? 2700 : 3600));
    bot.harborAttack = null;
    bot.botState.harborReadyAt = Math.max(bot.botState.harborReadyAt || 0, now + 1100);
  }
}

function plateDamageScale(bot, source, now, kind) {
  if (!source || !CREATURES[bot.botType]) return 1;
  if (bot.shellOpenUntil > now) return bot.botType === 'bellEater' ? 1.6 : 1.35;
  if (bot.botType !== 'shellback' || kind === 'grenade' || kind === 'lightning') return 1;
  const bearing = Math.atan2(source.y - bot.y, source.x - bot.x);
  return Math.abs(wrap(bearing - bot.angle)) < Math.PI * 0.36 ? 0.34 : 1;
}

function face(angle) { return { moveX: 0, moveY: 0, speed: 0, aimAngle: angle, shoot: false }; }

function startAttack(bot, target, now, reachUntilWall) {
  const distance = Math.hypot(target.x - bot.x, target.y - bot.y);
  const difference = Math.abs(target.height - bot.height);
  const angle = Math.atan2(target.y - bot.y, target.x - bot.x);
  if (Math.abs(wrap(angle - bot.angle)) > 0.45) return null;
  let kind, windup, duration, reach;
  if (bot.botType === 'shellback') {
    if (distance > 78 || difference > 1.35) return null;
    kind = 'snap'; windup = 560; duration = 260; reach = 82;
  } else if (bot.botType === 'riggingSkate') {
    if (distance > 245 || difference > 2.6) return null;
    kind = 'dive'; windup = 820; duration = clamp(230 + distance * 1.9, 420, 680); reach = distance + 24;
  } else {
    if (distance > 430 || difference > 5.5) return null;
    // A short rake covers a broad arc. The longer hook commits to a narrow fixed line.
    kind = distance < 157 && difference < 1.45 && bot.botState.lastHarborAttack !== 'sweep' ? 'sweep' : 'hook';
    const enraged = bot.health < bot.maxHealth * 0.4;
    windup = (kind === 'sweep' ? 1130 : 1010) - (enraged ? 170 : 0);
    duration = kind === 'sweep' ? 720 : 530;
    reach = kind === 'sweep' ? 160 : Math.min(455, distance + 64);
  }
  const attack = { kind, start: now, windup, duration, angle, reach };
  if (kind === 'hook') {
    // The barb travels at the marked height, including when someone steps behind a pier.
    attack.slope = (target.height + 1.2 - bot.height - 1.8) / Math.max(1, distance);
    const limit = reachUntilWall(angle, reach, 1.8, attack.slope);
    attack.snag = limit + 0.5 < reach;
    attack.reach = limit;
  }
  bot.botState.lastHarborAttack = kind;
  bot.botState.harborOrigin = { x: bot.x, y: bot.y, hover: bot.hoverOffset || 0 };
  bot.botState.harborHits = new Set();
  bot.botState.harborPreviousSweep = 0;
  bot.harborAttack = attack;
  return attack;
}

function finishAttack(bot, attack, now) {
  bot.harborAttack = null;
  const boss = bot.botType === 'bellEater';
  const cooldown = boss ? (attack.snag ? 3450 : 1650) : attack.kind === 'dive' ? 2150 : 1000;
  bot.botState.harborReadyAt = now + cooldown;
  if (boss) bot.shellOpenUntil = Math.max(bot.shellOpenUntil || 0, now + cooldown);
}

function tickHarborCreature(bot, target, humans, now, { reachUntilWall, canHit, flyTo, hit }) {
  const state = bot.botState;
  let attack = bot.harborAttack;
  if (!attack && bot.botType === 'riggingSkate') {
    const height = state.perchHover ?? CREATURES.riggingSkate.hover;
    if (bot.hoverOffset < height) flyTo(bot.x, bot.y, Math.min(height, bot.hoverOffset + 0.095));
  }
  if (!attack && target && now >= (state.harborReadyAt || 0) && now >= (state.fearAttackUntil || 0))
    attack = startAttack(bot, target, now, reachUntilWall);
  if (!attack) return null;
  state.velocityX = state.velocityY = 0;
  const p = clamp((now - attack.start - attack.windup) / attack.duration, 0, 1);
  if (p === 0) return face(attack.angle);
  const dx = Math.cos(attack.angle), dy = Math.sin(attack.angle);
  if (attack.kind === 'dive') {
    const origin = state.harborOrigin;
    const ease = p * p * (3 - 2 * p), travel = attack.reach * ease;
    const hover = origin.hover + (Math.min(0.55, origin.hover) - origin.hover) * Math.sin(p * Math.PI * 0.6);
    if (!flyTo(origin.x + dx * travel, origin.y + dy * travel, hover)) {
      finishAttack(bot, attack, now);
      return face(attack.angle);
    }
  }
  for (const player of humans) {
    if (!player.alive || state.harborHits.has(player.id)) continue;
    const x = player.x - bot.x, y = player.y - bot.y;
    const along = x * dx + y * dy, across = Math.abs(x * dy - y * dx);
    const bearing = wrap(Math.atan2(y, x) - attack.angle);
    const radius = Math.hypot(x, y);
    let contact, amount;
    if (attack.kind === 'hook') {
      const z = bot.height + 1.8 + attack.slope * along;
      contact = along >= 0 && along <= attack.reach * Math.min(1, p * 2.4) && across < 18 &&
        z >= player.height && z <= player.height + (player.bodyHeight || 2.2);
      amount = 37;
    } else if (attack.kind === 'sweep') {
      // Cover the entire angular interval since the last server step, including a delayed tick.
      const start = -1.52 + 3.04 * (state.harborPreviousSweep || 0), end = -1.52 + 3.04 * p;
      contact = radius <= attack.reach && bearing >= start - 0.22 && bearing <= end + 0.22 &&
        Math.abs(player.height + 1 - (bot.height + 1.05)) < 1.1;
      amount = 29;
    } else if (attack.kind === 'dive') {
      contact = radius < 43 && Math.abs(player.height + 1.1 - (bot.height + bot.hoverOffset + 0.45)) < 1.25;
      amount = 19;
    } else {
      contact = radius <= attack.reach && Math.abs(bearing) <= 0.72 &&
        Math.abs(player.height - bot.height) < 1.35;
      amount = 17;
    }
    if (contact && canHit(player)) {
      state.harborHits.add(player.id);
      if(attack.kind==='hook') {
        attack.snag=false;
        attack.reach=Math.min(attack.reach,Math.max(1,along)+4);
      }
      hit(player, amount, attack.kind);
    }
  }
  state.harborPreviousSweep = p === 1 ? 0 : p;
  if (p === 1) finishAttack(bot, attack, now);
  return face(attack.angle);
}

module.exports = { CREATURES, struckBell, resonate, plateDamageScale, tickHarborCreature, creatureHitDistance };
