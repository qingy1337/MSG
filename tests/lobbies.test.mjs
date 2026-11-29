import { after, test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';

const dataDir = mkdtempSync(join(tmpdir(), 'blocks-lobbies-'));
process.env.DATA_DIR = dataDir;
const { default: lobbyModule } = await import('../game/lobbyServer.js');
const { default: userStore } = await import('../lib/userStore.js');
const { default: { LIFT_TIMING } } = await import('../public/floors.js');
after(() => rmSync(dataDir, { recursive: true, force: true }));

class FakeSocket {
  constructor(id, username) {
    this.id = id;
    this.user = { username, currencies: { Coins: 0 }, skins: { owned: [], equippedByWeapon: {} } };
    this.handlers = new Map();
    this.rooms = new Set([id]);
  }
  on(name, handler) {
    const list = this.handlers.get(name) || [];
    list.push(handler);
    this.handlers.set(name, list);
  }
  off(name, handler) {
    const list = this.handlers.get(name) || [];
    this.handlers.set(name, list.filter(item => item !== handler));
  }
  emit() {}
  join(room) { this.rooms.add(room); }
  leave(room) { this.rooms.delete(room); }
  trigger(name, ...args) {
    for (const handler of this.handlers.get(name) || []) handler(...args);
  }
}

function fakeIo() {
  let connection;
  const events = [];
  const sockets = new Map();
  const channel = target => ({
    emit(name, ...args) { events.push({ target, name, args }); },
    get volatile() { return this; },
  });
  return {
    events,
    sockets: { sockets },
    on(name, handler) { if (name === 'connection') connection = handler; },
    emit(name, ...args) { events.push({ target: null, name, args }); },
    to(target) { return channel(target); },
    connect(socket) { sockets.set(socket.id, socket); connection(socket); },
  };
}

function request(socket, event, payload = {}) {
  let result;
  socket.trigger(event, payload, response => { result = response; });
  return result;
}

test('account colors reach both PvP and PvE player snapshots',t=>{
  t.mock.method(global,'setInterval',()=>1);
  t.mock.method(global,'clearInterval',()=>{});
  for(const mode of ['pvp','pve']) {
    const io=fakeIo(),manager=lobbyModule.createLobbyServer(io);
    const first=new FakeSocket('color-first','color-first'),second=new FakeSocket('color-second','color-second');
    first.user.loadout={playerColor:'#dc8042'};
    second.user.loadout={playerColor:'#8352d9'};
    io.connect(first);io.connect(second);
    try {
      const created=request(first,'lobby:create',{mode});
      assert.equal(request(second,'lobby:join',{lobbyId:created.lobby.id,color:'#000000'}).ok,true);
      first.user.loadout.playerColor='#e078ab';
      assert.equal(request(first,'lobby:loadout',{weapon:'sniper'}).ok,true);
      assert.equal(request(first,'lobby:start').ok,true);
      const snapshot=io.events.find(event=>event.name==='gameStarting').args[0];
      assert.equal(snapshot.players.find(p=>p.id===first.id).color,'#e078ab');
      assert.equal(snapshot.players.find(p=>p.id===second.id).color,'#8352d9');
      if(mode==='pve')assert.equal(snapshot.players.find(p=>p.id===first.id).team,'players');
    } finally {manager.close();}
  }
});

test('players choose teams, keep their choices through loadout changes, and cannot launch an empty opposition',t=>{
  t.mock.method(global,'setInterval',()=>1);t.mock.method(global,'clearInterval',()=>{});
  const io=fakeIo(),manager=lobbyModule.createLobbyServer(io);
  const sockets=Array.from({length:6},(_,i)=>new FakeSocket(`team-${i}`,`team-${i}`));
  sockets.forEach(socket=>io.connect(socket));
  try {
    const created=request(sockets[0],'lobby:create',{mode:'pvp'});
    for(const socket of sockets.slice(1))assert.equal(request(socket,'lobby:join',{lobbyId:created.lobby.id}).ok,true);
    assert.equal(request(sockets[1],'lobby:pvpMode',{pvpMode:'teams'}).ok,false,'only leader chooses the mode');
    assert.equal(request(sockets[0],'lobby:pvpMode',{pvpMode:'teams'}).ok,true);
    const lobby=manager.lobbies.get(created.lobby.id);
    assert.equal(request(sockets[1],'lobby:team',{team:'blue',playerId:sockets[3].id}).ok,true);
    assert.equal(lobby.teamByPlayer.get(sockets[3].id),'red','a supplied player ID cannot move someone else');
    assert.equal(request(sockets[3],'lobby:team',{team:'blue'}).ok,false,'four players per team');
    assert.equal(request(sockets[0],'lobby:loadout',{weapon:'sniper'}).ok,true);
    assert.equal(lobby.teamByPlayer.get(sockets[1].id),'blue');
    assert.equal(request(sockets[0],'lobby:team',{team:'invalid'}).ok,false);
    for(const socket of [sockets[3],sockets[5]])assert.equal(request(socket,'lobby:leave').ok,true);
    assert.equal(request(sockets[0],'lobby:start').ok,false,'all remaining players chose blue');
    assert.equal(request(sockets[1],'lobby:team',{team:'red'}).ok,true);
    assert.equal(request(sockets[0],'lobby:start').ok,true,'intentional 3v1 is allowed');
    assert.equal(lobby.engine.gameMap.pvpMode,'teams');
    assert.equal(lobby.engine.activePlayers.find(p=>p.id===sockets[1].id).team,'red');
    assert.equal(lobby.engine.activePlayers.filter(p=>p.team==='blue').length,3);
    assert.equal(request(sockets[0],'lobby:team',{team:'red'}).ok,false,'teams lock on launch');
    assert.equal(request(sockets[0],'lobby:pvpMode',{pvpMode:'ffa'}).ok,false);
  } finally {manager.close();}
});

test('PvP loadout perks are opt-in, visible before joining, and controlled by the lobby leader',t=>{
  t.mock.method(global,'setInterval',()=>1);
  t.mock.method(Math,'random',()=>29/0x100000000);
  const io=fakeIo(),manager=lobbyModule.createLobbyServer(io);
  const leader=new FakeSocket('perks-leader','perks-leader');
  const guest=new FakeSocket('perks-guest','perks-guest');
  const classic=new FakeSocket('classic-leader','classic-leader');
  const opponent=new FakeSocket('classic-guest','classic-guest');
  [leader,guest,classic,opponent].forEach(socket=>io.connect(socket));
  t.after(()=>manager.close());
  const created=request(leader,'lobby:create',{mode:'pvp',pvpMode:'teams'}).lobby;
  assert.equal(created.pvpPerks,false);
  assert.equal(request(guest,'lobby:join',{lobbyId:created.id}).ok,true);
  assert.equal(request(guest,'lobby:pvpPerks',{pvpPerks:true}).ok,false);
  assert.equal(request(leader,'lobby:pvpPerks',{pvpPerks:'true'}).ok,false);
  assert.equal(request(leader,'lobby:pvpPerks',{pvpPerks:true}).ok,true);
  const list=io.events.filter(event=>event.name==='lobby:list').at(-1).args[0];
  assert.equal(list.find(lobby=>lobby.id===created.id).pvpPerks,true);
  assert.equal(request(leader,'lobby:start').ok,true);
  assert.equal(request(leader,'lobby:pvpPerks',{pvpPerks:false}).ok,false);
  const ordinary=request(classic,'lobby:create',{mode:'pvp'}).lobby;
  assert.equal(request(opponent,'lobby:join',{lobbyId:ordinary.id}).ok,true);
  assert.equal(request(classic,'lobby:start',{pvpPerks:true}).ok,true);
  const maps=io.events.filter(event=>event.name==='gameStarting').map(event=>event.args[0].map);
  assert.deepEqual(maps.map(map=>[map.mode,map.pvpMode,map.pvpPerks]),[['pvp','teams',true],['pvp','ffa',false]]);
});

test('independent fireteams launch isolated PvE matches in parallel', t => {
  t.mock.method(global, 'setInterval', () => 1);
  t.mock.method(global, 'clearInterval', () => {});
  const io = fakeIo();
  const manager = lobbyModule.createLobbyServer(io);
  const alpha = new FakeSocket('a', 'alpha');
  const bravo = new FakeSocket('b', 'bravo');
  io.connect(alpha);
  io.connect(bravo);

  try {
    const first = request(alpha, 'lobby:create', { mode: 'pve', weapon: 'sniper' });
    const second = request(bravo, 'lobby:create', { mode: 'pve', weapon: 'shotgun' });
    assert.equal(first.ok, true);
    assert.equal(second.ok, true);
    assert.notEqual(first.lobby.id, second.lobby.id);
    assert.equal(manager.lobbies.size, 2);

    assert.equal(request(alpha, 'lobby:start').ok, true);
    assert.equal(request(bravo, 'lobby:start').ok, true);
    const matches = [...manager.lobbies.values()];
    assert.ok(matches.every(lobby => lobby.status === 'active'));
    assert.ok(matches.every(lobby => lobby.engine.gameInProgress.status));
    assert.ok(matches.every(lobby => lobby.engine.activePlayers.some(player => !player.isBot)));
    assert.equal(matches[0].engine.activePlayers.some(player => player.accountUsername === 'bravo'), false);
    assert.equal(matches[1].engine.activePlayers.some(player => player.accountUsername === 'alpha'), false);
  } finally {
    manager.close();
  }
});

test('active Endless PvE fireteams accept reinforcements for the next floor only',t=>{
  t.mock.method(global,'setInterval',()=>1);
  t.mock.method(global,'clearInterval',()=>{});
  const io=fakeIo(),manager=lobbyModule.createLobbyServer(io);
  const leader=new FakeSocket('leader','leader'),late=new FakeSocket('late','reinforcement');
  io.connect(leader);io.connect(late);
  try {
    const created=request(leader,'lobby:create',{mode:'pve',weapon:'sniper'});
    assert.equal(request(leader,'lobby:start').ok,true);
    const result=request(late,'lobby:join',{lobbyId:created.lobby.id,weapon:'shotgun'});
    const lobby=manager.lobbies.get(created.lobby.id);
    assert.equal(result.ok,true);
    assert.equal(result.lobby.joinable,true);
    assert.equal(result.lobby.floor,1);
    assert.equal(result.lobby.players.find(player=>player.id==='late').joiningNextFloor,true);
    assert.equal(result.lateJoin.spawnFloor,2);
    assert.equal(result.lateJoin.players.some(player=>player.id==='late'),false,
      'reinforcement is not inserted into the live floor snapshot');
    assert.equal(lobby.engine.activePlayers.some(player=>player.id==='late'),false);
    assert.equal(lobby.engine.waitingPlayers.some(player=>player.id==='late'),true);
    assert.ok(result.lateJoin.players.some(player=>player.id==='leader'&&player.alive),
      'late joiner receives the current run for spectating');
  } finally {manager.close();}
});

test('a wiped PvE fireteam stays together for retry and can leave without trapping the lobby',t=>{
  t.mock.method(global,'setInterval',()=>1);
  t.mock.method(global,'clearInterval',()=>{});
  const io=fakeIo(),manager=lobbyModule.createLobbyServer(io);
  const leader=new FakeSocket('leader','leader'),mate=new FakeSocket('mate','mate');
  const late=new FakeSocket('late','late');
  io.connect(leader);io.connect(mate);io.connect(late);
  try {
    const created=request(leader,'lobby:create',{mode:'pve'});
    assert.equal(request(mate,'lobby:join',{lobbyId:created.lobby.id}).ok,true);
    assert.equal(request(leader,'lobby:start').ok,true);
    const lobby=manager.lobbies.get(created.lobby.id);
    for(const player of lobby.engine.activePlayers)if(!player.isBot){player.alive=false;player.health=0;}
    lobby.engine.runBotsTick();
    assert.equal(lobby.engine.floorState.phase,'wiped');
    assert.equal(manager.lobbies.has(lobby.id),true);
    assert.equal(request(late,'lobby:join',{lobbyId:lobby.id}).ok,false);
    assert.equal(request(mate,'lobby:leave').ok,true);
    assert.equal(manager.lobbies.has(lobby.id),true,'one surviving member can still retry');
    let retry;
    leader.trigger('retryFloor',result=>{retry=result;});
    assert.equal(retry.ok,true);
    assert.equal(lobby.engine.activePlayers.filter(player=>!player.isBot&&player.alive).length,1);
    assert.equal(lobby.engine.gameMap.floor,1);
    const remaining=lobby.engine.activePlayers.find(player=>player.id==='leader');
    remaining.alive=false;remaining.health=0;lobby.engine.runBotsTick();
    assert.equal(request(leader,'lobby:leave').ok,true);
    assert.equal(manager.lobbies.has(lobby.id),false);
    assert.equal(request(leader,'lobby:create',{mode:'pve'}).ok,true,
      'the last member can create a new fireteam after leaving a wipe');
  } finally {manager.close();}
});

test('Speedrun PvE starts privately at floor 1, records cumulative clears, and ends on death', t => {
  let wallTime = 100000;
  let runTime = 100;
  t.mock.method(Date, 'now', () => wallTime);
  t.mock.method(performance, 'now', () => runTime);
  t.mock.method(global, 'setInterval', () => 1);
  t.mock.method(global, 'clearInterval', () => {});
  const io = fakeIo(), manager = lobbyModule.createLobbyServer(io);
  const runner = new FakeSocket('runner', 'qing');
  const other = new FakeSocket('other', 'other');
  userStore.usersByUsername.set(runner.user.username, runner.user);
  t.after(() => {
    manager.close();
    userStore.usersByUsername.delete(runner.user.username);
    userStore.saveUsers();
  });
  io.connect(runner);
  io.connect(other);
  assert.deepEqual(request(runner, 'lobby:create', { mode: 'speedrun', startFloor: 20, debugDouble: true }),
    { ok: true, launched: true });
  const lobby = [...manager.lobbies.values()][0];
  const game = lobby.engine;
  const latest = event => io.events.filter(item => item.target === lobby.roomName && item.name === event).at(-1).args[0];
  const player = game.activePlayers.find(player => player.id === runner.id);
  assert.equal(lobby.status, 'active');
  assert.equal(latest('gameStarting').map.floor, 1);
  assert.equal(game.gameMap.activity, 'speedrun');
  assert.equal(game.activePlayers.filter(player => !player.isBot).length, 1);
  assert.equal(latest('floorState').speedrun.finished, false);
  const regular = request(other, 'lobby:create', { mode: 'pve' }).lobby;
  assert.equal(request(other, 'lobby:start', { speedrun: true }).ok, true, 'regular lobbies can launch in parallel');
  const regularMatch = io.events.find(event => event.target === `match:${regular.id}` && event.name === 'gameStarting');
  assert.equal(regularMatch.args[0].map.activity, undefined, 'a client cannot enable ranking in a regular lobby');
  assert.ok(!io.events.filter(event => event.name === 'lobby:list').flatMap(event => event.args[0])
    .some(entry => entry.id === lobby.id));
  assert.equal(request(other, 'lobby:join', { lobbyId: lobby.id }).ok, false);
  assert.equal(game.queueLatePveJoin(other, {}), null);
  const leaderboard = floor => request(other, 'speedrun:leaderboard', { floor });
  assert.equal(leaderboard(1).ok, false);
  assert.deepEqual(leaderboard(2).entries, []);

  function clearFloor() {
    game.gameWalls.length = 0;
    game.gameMap.terrain.length = 0;
    const [target, ...otherBots] = game.activePlayers.filter(player => player.isBot);
    for (const bot of otherBots) bot.alive = false;
    Object.assign(player, { x: 200, y: 400, height: 0, groundHeight: 0, weapon: 'pistol', lastShotAt: 0 });
    Object.assign(target, { x: 400, y: 400, height: 0, groundHeight: 0, health: 1 });
    runner.trigger('shoot', { angle: 0, pitch: 0 });
    assert.equal(game.floorState.phase, 'ready');
  }

  runTime += 20000;
  wallTime += 15000;
  clearFloor();
  assert.deepEqual(latest('floorState').speedrun.lastSplit, { floor: 2, elapsedMs: 20000, personalBest: true });
  assert.deepEqual(leaderboard(2).entries, [{ username: 'qing', elapsedMs: 20000 }]);
  const exit = game.gameMap.elevator;
  Object.assign(player, { x: exit.x + exit.width / 2, y: exit.y + exit.height / 2 });
  wallTime += LIFT_TIMING.open;
  game.runBotsTick();
  assert.equal(game.floorState.phase, 'riding');
  const travelMs = LIFT_TIMING.close + LIFT_TIMING.travel;
  wallTime += travelMs;
  runTime += travelMs;
  game.runBotsTick();
  assert.equal(game.gameMap.floor, 2);
  assert.equal(game.gameMap.activity, 'speedrun');
  assert.equal(latest('floorStarting').state.speedrun.elapsedMs, 20000 + travelMs);
  wallTime += LIFT_TIMING.open;
  runTime += LIFT_TIMING.open;
  game.runBotsTick();
  runTime = 45700;
  clearFloor();
  assert.deepEqual(leaderboard(3).entries, [{ username: 'qing', elapsedMs: 45600 }]);
  assert.deepEqual(leaderboard(4).entries, []);

  runTime += 1850;
  player.alive = false;
  game.runBotsTick();
  assert.equal(game.floorState.phase, 'wiped');
  assert.deepEqual(latest('floorState').speedrun, {
    elapsedMs: 47450, finished: true, lastSplit: { floor: 3, elapsedMs: 45600, personalBest: true },
  });
  let retry;
  runner.trigger('retryFloor', result => { retry = result; });
  assert.equal(retry.ok, false);
  assert.equal(request(runner, 'lobby:leave').ok, true);
  assert.equal(manager.lobbies.has(lobby.id), false);
  assert.equal(request(runner, 'lobby:create', { mode: 'speedrun' }).launched, true);
  assert.equal(request(runner, 'lobby:leave').ok, true, 'runners may also quit before dying');
  assert.deepEqual(leaderboard(3).entries, [{ username: 'qing', elapsedMs: 45600 }]);
});

test('Speedrun leaderboard keeps the fastest split per account and persists every recorded floor', async t => {
  const { usersByUsername, recordSpeedrunSplit, speedrunLeaderboard, loadUsers } = userStore;
  const names = Array.from({ length: 12 }, (_, index) => `runner-${String(index).padStart(2, '0')}`);
  for (const username of names) usersByUsername.set(username, { username });
  t.after(() => {
    for (const name of names) usersByUsername.delete(name);
  });
  for (const [index, name] of names.entries()) assert.equal(recordSpeedrunSplit(name, 5, 60000 + index), true);
  assert.equal(recordSpeedrunSplit(names[0], 5, 65000), false);
  assert.equal(recordSpeedrunSplit(names[11], 5, 59000), true);
  assert.equal(recordSpeedrunSplit(names[0], 73, 7200000), true);
  assert.equal(recordSpeedrunSplit(names[0], 1, 3000), false);
  assert.equal(recordSpeedrunSplit(names[0], 20, NaN), false);
  assert.deepEqual(speedrunLeaderboard(5).map(row => row.username), [names[11], ...names.slice(0, 9)]);
  await delay(550);
  const saved = JSON.parse(readFileSync(join(dataDir, 'users.json'), 'utf8'));
  assert.deepEqual(saved.find(user => user.username === names[0]).speedrunBestTimes, { 5: 60000, 73: 7200000 });
  for (const name of names) usersByUsername.delete(name);
  loadUsers();
  assert.deepEqual(speedrunLeaderboard(73), [{ username: names[0], elapsedMs: 7200000 }]);
});

test('full waiting fireteams are not advertised as joinable',t=>{
  t.mock.method(global,'setInterval',()=>1);
  t.mock.method(global,'clearInterval',()=>{});
  const io=fakeIo(),manager=lobbyModule.createLobbyServer(io);
  const sockets=Array.from({length:5},(_,index)=>new FakeSocket(`p${index}`,`player-${index}`));
  sockets.forEach(socket=>io.connect(socket));
  try {
    const created=request(sockets[0],'lobby:create',{mode:'pve'});
    let joined;
    for(let index=1;index<4;index++) {
      joined=request(sockets[index],'lobby:join',{lobbyId:created.lobby.id});
      assert.equal(joined.ok,true);
    }
    const fullLobby=joined.lobby;
    assert.equal(fullLobby.players.length,4);
    assert.equal(fullLobby.joinable,false);
    const rejected=request(sockets[4],'lobby:join',{lobbyId:created.lobby.id});
    assert.equal(rejected.ok,false);
    assert.match(rejected.error,/full/i);
  } finally {manager.close();}
});

test('launched PvP activities remain closed to late joining',t=>{
  t.mock.method(global,'setInterval',()=>1);
  t.mock.method(global,'clearInterval',()=>{});
  for(const mode of ['pvp']) {
    const io=fakeIo(),manager=lobbyModule.createLobbyServer(io);
    const leader=new FakeSocket(`${mode}-leader`,`${mode}-leader`);
    const teammate=new FakeSocket(`${mode}-mate`,`${mode}-mate`);
    const late=new FakeSocket(`${mode}-late`,`${mode}-late`);
    io.connect(leader);io.connect(teammate);io.connect(late);
    try {
      const created=request(leader,'lobby:create',{mode,weapon:'autoRifle'});
      if(mode==='pvp')assert.equal(request(teammate,'lobby:join',{lobbyId:created.lobby.id}).ok,true);
      assert.equal(request(leader,'lobby:start').ok,true);
      const result=request(late,'lobby:join',{lobbyId:created.lobby.id});
      assert.equal(result.ok,false);assert.match(result.error,/cannot be joined/i);
    } finally {manager.close();}
  }
});

test('lobbies use the authenticated username and only their leader can launch', t => {
  t.mock.method(global, 'setInterval', () => 1);
  t.mock.method(global, 'clearInterval', () => {});
  const io = fakeIo();
  const manager = lobbyModule.createLobbyServer(io);
  const leader = new FakeSocket('leader', 'fixed-name');
  const member = new FakeSocket('member', 'teammate');
  io.connect(leader);
  io.connect(member);

  try {
    const created = request(leader, 'lobby:create', { mode: 'pvp', weapon: 'autoRifle' });
    assert.equal(request(member, 'lobby:join', { lobbyId: created.lobby.id, weapon: 'sniper' }).ok, true);
    const lobby = manager.lobbies.get(created.lobby.id);
    assert.deepEqual(lobby.engine.waitingPlayers.map(player => player.name).sort(), ['fixed-name', 'teammate']);
    assert.match(request(member, 'lobby:start').error, /leader/i);
    assert.equal(lobby.engine.gameInProgress.status, false);
    assert.equal(request(leader, 'lobby:start').ok, true);
    assert.equal(lobby.engine.gameInProgress.status, true);
  } finally {
    manager.close();
  }
});

test('a disabled strike request leaves the player free to launch Endless PvE', t => {
  t.mock.method(global, 'setInterval', () => 1);
  t.mock.method(global, 'clearInterval', () => {});
  const io = fakeIo();
  const manager = lobbyModule.createLobbyServer(io);
  const leader = new FakeSocket('leader', 'former-strike-lead');
  io.connect(leader);

  try {
    const strikeCreated=request(leader,'lobby:create',{mode:'strike',weapon:'sniper'});
    assert.equal(strikeCreated.ok,false);
    assert.match(strikeCreated.error,/unavailable/i);
    assert.equal(manager.lobbies.size,0);
    assert.equal(request(leader,'lobby:start').ok,false);
    const pveCreated=request(leader,'lobby:create',{mode:'pve',weapon:'autoRifle'});
    assert.equal(pveCreated.ok,true);
    const pveLobby=manager.lobbies.get(pveCreated.lobby.id);
    assert.equal(request(leader,'lobby:start',{strikeId:'the-bels'}).ok,true);
    assert.equal(pveLobby.status,'active');
    assert.equal(pveLobby.engine.gameMap.mode,'pve');
    assert.equal(pveLobby.engine.strikeState,null);
  } finally {
    manager.close();
  }
});
