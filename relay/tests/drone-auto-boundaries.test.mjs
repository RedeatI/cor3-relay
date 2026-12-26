import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import vm from 'node:vm';

const src = (name) => readFileSync(new URL('../extension/' + name, import.meta.url), 'utf8');
const content = src('content.js');
const runtimeCode = content.slice(content.indexOf('  var autoDroneInProgress'), content.indexOf('  chrome.runtime.onMessage.addListener', content.indexOf('  var autoDroneInProgress')));
const pollStart = content.indexOf('  function pollDroneOptions(');
const pollCode = content.slice(pollStart, content.indexOf('  setTimeout(pollDroneOptions', pollStart));

function fixture({ failCompletedRemove = false } = {}) {
  let now = 1000;
  let scope = { accountId: 'first', documentId: 'page' };
  let sequence = 0;
  let holdOptionsWrite = null, holdCheckRead = null;
  const timers = new Map();
  const sent = [];
  const handlers = [];
  const settingsListeners = [];
  const location = { origin: 'https://cor3.gg' };
  const window = {
    addEventListener(type, listener) { if (type === 'message') handlers.push(listener); },
    postMessage(message) { sent.push(message); }
  };
  const state = { autoDrone: { enabled: true }, droneData: undefined };
  const ctx = vm.createContext({
    window, location, console: { log() {} }, expeditionLog() {},
    networkScope: () => scope, cor3AutomationAllowed: () => true, isContextValid: () => true,
    Date: { now: () => now },
    setTimeout(callback, delay) {
      const id = ++sequence;
      timers.set(id, { callback, at: now + delay });
      return id;
    },
    clearTimeout(id) { timers.delete(id); },
    setInterval() {},
    Cor3CenterStore: {
      onChanged: { addListener(callback) { settingsListeners.push(callback); } },
      get(keys, callback) {
        if (holdCheckRead && Array.isArray(keys) && keys.includes('droneCompleted')) {
          const { resolve, snapshot } = holdCheckRead;
          holdCheckRead = null;
          const captured = snapshot ? structuredClone(state) : null;
          resolve(() => callback(captured ?? state));
          return;
        }
        callback(state);
      },
      async set(obj) {
        if (holdOptionsWrite && Object.hasOwn(obj,'droneData')) {
          const pause = holdOptionsWrite;
          holdOptionsWrite = null;
          await pause;
        }
        Object.assign(state, obj);
      },
      async remove(key) {
        if (failCompletedRemove && key === "droneCompleted") throw Error("cache removal failed");
        delete state[key];
      },
      async update(key, patch) { Object.assign(state[key], patch); }
    }
  });
  vm.runInContext(src('expedition-goals.js'), ctx);
  vm.runInContext(src('expedition-priority.js'), ctx);
  ctx.expeditionRules = ctx.Cor3ExpeditionPriority;
  vm.runInContext(content.slice(content.indexOf('  function optionLoot('),content.indexOf('  // src/content/auto-choose.js')),ctx);
  vm.runInContext(runtimeCode + '\n' + pollCode, ctx);
  async function emit(type, payload, origin = location.origin) {
    for (const handler of handlers) handler({ source: window, origin, data: { type, ...payload } });
    await Promise.resolve();
  }
  return {
    state, sent, ctx, emit, setScope(next) { scope = next; },
    changeSettings(patch) {
      const oldValue = state.autoDrone;
      state.autoDrone = { ...oldValue, ...patch };
      for (const listener of settingsListeners) listener({ autoDrone: { oldValue, newValue: state.autoDrone } }, "local");
    },
    pauseOptionsWrite() {
      let release;
      holdOptionsWrite = new Promise(resolve => { release = resolve; });
      return release;
    },
    pauseAutoCheck(snapshot = false) { return new Promise(resolve => { holdCheckRead = { resolve, snapshot }; }); },
    options: (data) => emit('COR3_WS_DRONE_OPTIONS', { data }),
    advance(ms) {
      const end = now + ms;
      while (true) {
        const next = [...timers.entries()].sort(([, a], [, b]) => a.at - b.at)[0];
        if (!next || next[1].at > end) break;
        timers.delete(next[0]);
        now = next[1].at;
        next[1].callback();
      }
      now = end;
    },
    count(type) { return sent.filter(message => message.type === type).length; }
  };
}

function options() {
  return {
    drone: { id: 'd', durability: 80, maxDurability: 100 },
    activeMissionId: null, battery: { current: 20, max: 100 },
    locations: [{ id: 'site', missions: [{ id: 'm1', batteryCost: 15 }] }]
  };
}

test('a launched request remains pending on timeout, idle reads, or unrelated receipts', async () => {
  const f = fixture();
  await f.options(options());
  assert.equal(f.count('COR3_LAUNCH_DRONE'), 1);
  f.advance(20001);
  assert.equal(f.count('COR3_REQUEST_DRONE_OPTIONS'), 1);
  assert.equal(f.state.droneWarning?.code, 'drone-outcome-unconfirmed');
  await f.options(options());
  assert.ok(f.state.droneDataUpdatedAt > f.state.droneWarning.at);
  assert.equal(f.state.droneWarning?.code, 'drone-outcome-unconfirmed');
  await f.emit('COR3_WS_DRONE_MISSION', { data: { eventId: 'unrelated' } });
  await f.emit('COR3_WS_DRONE_ERROR', { action: 'repair', error: 'Rate limited' });
  await f.emit('COR3_WS_DRONE_OPTIONS', { data: { ...options(), activeMissionId: 'untrusted' } }, 'https://elsewhere.invalid');
  await f.options({ ...options(), activeMissionId: true });
  await f.options(options());
  assert.equal(f.count('COR3_LAUNCH_DRONE'), 1);
  await f.options({ ...options(), activeMission: { id: 'active' } });
  assert.equal(f.state.droneWarning, '');
  assert.equal(f.count('COR3_LAUNCH_DRONE'), 1);
  await f.options(options());
  assert.equal(f.count('COR3_LAUNCH_DRONE'), 2);
});

test('a matching late launch receipt replaces the unconfirmed warning even if options never refresh', async () => {
  const f = fixture();
  await f.options(options());
  const requestId = f.sent.find(message => message.type === 'COR3_LAUNCH_DRONE').requestId;
  f.advance(20001);
  assert.equal(f.state.droneWarning?.code, 'drone-outcome-unconfirmed');
  for (const data of [{}, {activeMission:{id:'another-flight'}},
    { id: 'other-flight', droneId: 'other', missionConfigId: 'm1', locationConfigId: 'site' },
    { id: 'other-flight', droneId: 'd', missionConfigId: 'other', locationConfigId: 'site' },
    { activeMissionId:'outer-flight', activeMission:{id:'inner-flight',missionConfigId:'m1',locationConfigId:'site'} }]) {
    await f.emit('COR3_WS_DRONE_LAUNCHED', { data, requestId });
    assert.equal(f.state.droneWarning?.code, 'drone-outcome-unconfirmed');
    assert.equal(f.state.droneMissionData, undefined);
  }
  const data = { droneId:'d', activeMission: { id:'flight-one', missionConfigId:'m1', locationConfigId:'site', status:'RUNNING' } };
  await f.emit('COR3_WS_DRONE_LAUNCHED', { data, requestId:requestId + 1 });
  assert.equal(f.state.droneWarning?.code, 'drone-outcome-unconfirmed');
  await f.emit('COR3_WS_DRONE_LAUNCHED', { data, requestId });
  assert.equal(f.state.droneWarning?.code, 'drone-launch-confirmed');
  assert.equal(f.state.droneWarning?.documentId, 'page');
  assert.equal(f.state.droneMissionData.id, 'flight-one');
  await f.emit('COR3_WS_DRONE_ERROR', { action: 'get.options', error: 'Rate limited' });
  await f.options({ ...options(), activeMissionId: 'older-flight' });
  await f.options(options());
  assert.equal(f.count('COR3_LAUNCH_DRONE'), 1);
  assert.equal(f.state.droneWarning?.code, 'drone-launch-confirmed');
  await f.options({ ...options(), activeMissionId: 'flight-one' });
  assert.equal(f.state.droneWarning, '');
  assert.equal(f.count('COR3_LAUNCH_DRONE'), 1);
});

test('an abbreviated receipt falls back to a matching flight on the same drone without another launch', async () => {
  const f = fixture();
  await f.options({ ...options(), activeMissionId:'previous-flight' });
  await f.options(options());
  const requestId = f.sent.find(message => message.type === 'COR3_LAUNCH_DRONE').requestId;
  f.advance(20001);
  await f.emit('COR3_WS_DRONE_LAUNCHED', { requestId, data: {id:'previous-flight',missionConfigId:'m1',locationConfigId:'site'} });
  await f.emit('COR3_WS_DRONE_LAUNCHED', { requestId, data: {activeMission:{id:'new-flight'}} });
  await f.emit('COR3_WS_DRONE_ERROR', { action:'launch', requestId:requestId+1, error:'Rate limited' });
  await f.options({ ...options(), activeMission:{id:'previous-flight'} });
  await f.options({ ...options(), activeMission:{id:'wrong-location',missionConfigId:'m1',locationConfigId:'elsewhere'} });
  assert.equal(f.state.droneWarning?.code,'drone-outcome-unconfirmed');
  assert.equal(f.count('COR3_LAUNCH_DRONE'),1);
  await f.options({ ...options(), activeMission:{id:'new-flight',missionConfigId:'m1',locationConfigId:'site'} });
  assert.equal(f.state.droneWarning,'');
  assert.equal(f.count('COR3_LAUNCH_DRONE'),1);
});

test('the launch bridge shares a transport ticket only with its socket and session generation', () => {
  const code = src('content-early.js');
  let generation = 1, abort = 0;
  const packets = [], frames = [], sentSocket = {}, otherSocket = {};
  const box = vm.createContext({
    window: {
      postMessage: message => frames.push(message),
      __cor3MasterGate: { snapshot: () => ({ generation }) }
    },
    location: { origin: 'https://cor3.gg' },
    packetStamp: () => ({generation, abort, at:10}),
    getMarketRefreshAbortId: () => abort,
    wsSend(_message, _onNotSent, _onUnconfirmed, _observe, beforeSend) {
      packets.push(beforeSend);
      return true;
    }
  });
  vm.runInContext(code.slice(code.indexOf('  function droneLaunchRequestId('), code.indexOf('  window.__cor3LaunchDrone =')), box);
  const receive = socket => box.handleDroneMessage('drone-missions', {event:{action:'launch'}, data:{id:'flight'}}, socket);
  box.sendDroneMutation('launch', 'test', 7);
  receive(sentSocket);
  assert.equal(frames.at(-1).requestId,null);
  assert.equal(packets[0](sentSocket),true);
  receive(otherSocket);
  assert.equal(frames.at(-1).requestId,null);
  receive(sentSocket);
  assert.deepEqual(frames.map(x=>x.type),Array(3).fill('COR3_WS_DRONE_LAUNCHED'));
  assert.equal(frames.at(-1).requestId,7);
  box.handleDroneMessage('drone-missions', {event:{action:'launch'},error:'rate limit'},otherSocket);
  assert.equal(frames.at(-1).type,'COR3_WS_DRONE_ERROR');
  assert.equal(frames.at(-1).requestId,null);
  box.handleDroneMessage('drone-missions', {event:{action:'launch'},error:'rate limit'},sentSocket);
  assert.equal(frames.at(-1).requestId,7);
  abort++;
  receive(sentSocket);
  assert.equal(frames.at(-1).requestId,null);
  abort--;
  generation++;
  receive(sentSocket);
  assert.equal(frames.at(-1).requestId,null);
});

test('a proven unsent action recovers using a fresh options read and exact request ID', async () => {
  const f = fixture();
  await f.options(options());
  const requestId = f.sent[0].requestId;
  await f.emit('COR3_WS_DRONE_NOT_SENT', { action: 'launch', requestId: requestId + 1 });
  await f.options(options());
  assert.equal(f.count('COR3_LAUNCH_DRONE'), 1);
  await f.emit('COR3_WS_DRONE_NOT_SENT', { action: 'launch', requestId });
  f.ctx.checkAutoDrone();
  assert.equal(f.count('COR3_LAUNCH_DRONE'), 1);
  f.advance(20000);
  assert.equal(f.count('COR3_REQUEST_DRONE_OPTIONS'), 1);
  await f.options(options());
  assert.equal(f.count('COR3_LAUNCH_DRONE'), 2);
  assert.notEqual(f.sent.at(-1).requestId, requestId);
});

test('late repair feedback for a different drone cannot alter current health or unlock the pending repair', async () => {
  const f = fixture();
  Object.assign(f.state.autoDrone,{ repairEnabled:true, repairDurabilityThreshold:50 });
  const worn = { ...options(), drone: { id:'current',durability:8,maxDurability:100 } };
  const repaired = { ...worn, drone:{ ...worn.drone,durability:100 } };
  await f.options(worn);
  assert.equal(f.count('COR3_REPAIR_DRONE'),1);
  await f.emit('COR3_WS_DRONE_UPDATE',{ data:{droneId:'previous',durability:100,repaired:true} });
  assert.equal(f.state.droneData.drone.durability,8);
  await f.emit('COR3_WS_DRONE_REPAIR',{ data:{...repaired,drone:{...repaired.drone,id:'previous'}} });
  await f.emit('COR3_WS_DRONE_REPAIR',{ data:{...repaired,drone:{...repaired.drone,id:undefined}} });
  await f.options({ ...repaired,drone:{...repaired.drone,id:'previous'} });
  await f.options(worn);
  assert.equal(f.count('COR3_REPAIR_DRONE'),1);
  f.advance(20001);
  assert.equal(f.state.droneWarning?.code,'drone-outcome-unconfirmed');
  await f.emit('COR3_WS_DRONE_REPAIR',{ data:repaired });
  assert.equal(f.state.droneWarning,'');
  assert.equal(f.count('COR3_LAUNCH_DRONE'),0);
  await f.options(repaired);
  assert.equal(f.count('COR3_REPAIR_DRONE'),1);
  assert.equal(f.count('COR3_LAUNCH_DRONE'),1);
});

test('a matching repair update clears the held timeout before the options read returns', async () => {
  const f = fixture();
  Object.assign(f.state.autoDrone,{repairEnabled:true,repairDurabilityThreshold:50});
  const worn = {...options(),drone:{id:'d',durability:8,maxDurability:100}};
  await f.options(worn);
  assert.equal(f.count('COR3_REPAIR_DRONE'),1);
  f.advance(20001);
  assert.equal(f.state.droneWarning?.code,'drone-outcome-unconfirmed');
  await f.emit('COR3_WS_DRONE_UPDATE',{data:{droneId:'unexpected',repaired:true,durability:100}});
  assert.equal(f.state.droneWarning?.code,'drone-outcome-unconfirmed');
  await f.emit('COR3_WS_DRONE_UPDATE',{data:{droneId:'d',repaired:true,durability:100}});
  assert.equal(f.state.droneWarning,'');
  assert.equal(f.count('COR3_REPAIR_DRONE'),1);
  assert.equal(f.count('COR3_LAUNCH_DRONE'),0);
});

test('unconfirmed battery or mission price blocks dispatch and a true zero still works', async () => {
  const f = fixture();
  const data = options();
  for (const battery of [{ current: 0, max: 100 }, {}, null, { current: true }, { current: '' }, { current: -1 }, { current: 30, max: 20 }]) {
    await f.options({ ...data, battery });
  }
  assert.equal(f.count('COR3_LAUNCH_DRONE'), 0);
  data.battery = { current: 0, max: 100 };
  data.locations[0].missions = [{ id: 'no-price' }, { id: 'empty', batteryCost: '' }, { id: 'free', batteryCost: 0 }];
  await f.options(data);
  assert.equal(f.count('COR3_LAUNCH_DRONE'), 1);
  assert.equal(f.sent.at(-1).missionConfigId, 'free');
});

test('active drone selection uses the replenishment data from the same fresh options',async()=>{
  const f=fixture();
  f.state.autoDrone.goal='sprint';
  await f.options({...options(),battery:{current:40,max:100,restoreSeconds:600},locations:[
    {id:'site',baseRisk:1,missions:[
      {id:'short',batteryCost:20,durationSeconds:50},
      {id:'economy',batteryCost:10,durationSeconds:300}
    ]}
  ]});
  assert.equal(f.sent.find(event=>event.type==='COR3_LAUNCH_DRONE')?.missionConfigId,'short');
});

test('claiming does not require drone options and respects an explicit opt-out', async () => {
  const f = fixture();
  const data = { missionId: 'reward', loot: [{ claimed: false }] };
  f.state.autoDrone.autoClaim = false;
  await f.emit('COR3_WS_DRONE_COMPLETED', { data });
  assert.equal(f.count('COR3_CHECK_MAIL'), 0);
  delete f.state.autoDrone.autoClaim;
  f.ctx.checkAutoDrone();
  await f.emit('COR3_WS_DRONE_COMPLETED', { data });
  assert.equal(f.count('COR3_CHECK_MAIL'), 1);
  await f.emit('COR3_MAIL_CLAIMED', { source: 'DRONE_MISSION', sourceId: 'another-reward' });
  assert.equal(f.state.droneCompleted.missionId, 'reward');
  await f.emit('COR3_MAIL_CLAIMED', { source: 'DRONE_MISSION', sourceId: 'reward' });
  await f.emit('COR3_WS_DRONE_COMPLETED', { data });
  assert.equal(f.state.droneCompleted, undefined);
  assert.equal(f.count('COR3_CHECK_MAIL'), 1);
  f.setScope({ accountId: 'second', documentId: 'other' });
  await f.emit('COR3_WS_DRONE_COMPLETED', { data });
  assert.equal(f.count('COR3_CHECK_MAIL'), 2);
});

test('a confirmed drone reward no longer blocks the next eligible flight if cache removal fails', async () => {
  const f = fixture({ failCompletedRemove: true });
  await f.emit('COR3_WS_DRONE_COMPLETED', { data: { missionId: 'reward', loot: [{ claimed: false }] } });
  assert.equal(f.count('COR3_CHECK_MAIL'), 1);
  await f.emit('COR3_MAIL_CLAIMED', { source: 'DRONE_MISSION', sourceId: 'reward', assumed: false });
  assert.equal(f.state.droneCompleted.missionId, 'reward');
  assert.equal(f.count('COR3_LAUNCH_DRONE'), 0);
  await f.options(options());
  assert.equal(f.count('COR3_LAUNCH_DRONE'), 1);
  assert.equal(f.count('COR3_CHECK_MAIL'), 1);

  const next = fixture({ failCompletedRemove: true });
  await next.emit('COR3_WS_DRONE_COMPLETED', { data: { missionId: 'reward', loot: [{ claimed: false }] } });
  await next.emit('COR3_MAIL_CLAIMED', { source: 'DRONE_MISSION', sourceId: 'reward', assumed: false });
  await next.emit('COR3_WS_DRONE_COMPLETED', { data: { missionId: 'other', loot: [{ claimed: false }] } });
  await next.options(options());
  assert.equal(next.count('COR3_LAUNCH_DRONE'), 0);
  assert.equal(next.count('COR3_CHECK_MAIL'), 2);
});

test('successful reads do not cancel mutation rate backoff or turn off auto-drone', async () => {
  const f = fixture();
  await f.options(options());
  await f.emit('COR3_WS_DRONE_ERROR', { action: 'launch', requestId:f.sent.at(-1).requestId, error: 'Too many requests' });
  await f.options(options());
  assert.equal(f.count('COR3_LAUNCH_DRONE'), 1);
  f.advance(20000);
  await f.options(options());
  assert.equal(f.count('COR3_LAUNCH_DRONE'), 2);
  await f.emit('COR3_WS_DRONE_ERROR', { action: 'launch', requestId:f.sent.at(-1).requestId, error: 'Too many requests' });
  f.advance(20000);
  await f.options(options());
  assert.equal(f.count('COR3_LAUNCH_DRONE'), 2);
  f.advance(20000);
  await f.options(options());
  assert.equal(f.count('COR3_LAUNCH_DRONE'), 3);
  assert.equal(f.state.autoDrone.enabled, true);
});

test('an incoming drone snapshot invalidates the old proof before its storage write finishes', async () => {
  const f = fixture();
  f.state.autoDrone.enabled = false;
  await f.options(options());
  f.state.autoDrone.enabled = true;
  const releaseWrite = f.pauseOptionsWrite();
  await f.options({ ...options(), activeMissionId: 'in-progress' });
  f.ctx.checkAutoDrone();
  assert.equal(f.count('COR3_LAUNCH_DRONE'),0);
  releaseWrite();
  await Promise.resolve();
  await Promise.resolve();
  f.ctx.checkAutoDrone();
  assert.equal(f.count('COR3_LAUNCH_DRONE'),0);
  await f.options(options());
  assert.equal(f.count('COR3_LAUNCH_DRONE'),1);
});

test('a delayed drone settings callback cannot authorize with a different options snapshot', async () => {
  const f = fixture();
  f.state.autoDrone.enabled = false;
  await f.options(options());
  f.state.autoDrone.enabled = true;
  const paused = f.pauseAutoCheck();
  f.ctx.checkAutoDrone();
  const releaseCheck = await paused;
  await f.options(options());
  releaseCheck();
  assert.equal(f.count('COR3_LAUNCH_DRONE'),0);
  f.ctx.checkAutoDrone();
  assert.equal(f.count('COR3_LAUNCH_DRONE'),1);
});

test('destroyed drones stop dispatch until restored without changing user preferences', async () => {
  const f = fixture();
  const data = options();
  data.drone.isDestroyed = true;
  await f.options(data);
  assert.equal(f.count('COR3_LAUNCH_DRONE'), 0);
  assert.equal(f.state.droneWarning?.code, 'drone-destroyed');
  assert.equal(f.state.autoDrone.paused, undefined);
  data.drone.isDestroyed = false;
  await f.options(data);
  assert.equal(f.count('COR3_LAUNCH_DRONE'), 1);
  assert.equal(f.state.droneWarning, undefined);
});

test('a settings change cancels a queued automatic drone mutation but leaves a possibly sent request pending', async () => {
  const f = fixture();
  await f.options(options());
  const requestId = f.sent.find(message => message.type === 'COR3_LAUNCH_DRONE').requestId;
  f.changeSettings({ paused: true });
  const revoked = f.sent.find(message => message.type === 'COR3_CANCEL_UNSENT_DRONE_MUTATION');
  assert.equal(revoked?.requestId, requestId);
  f.changeSettings({ paused: false });
  await f.options(options());
  assert.equal(f.count('COR3_LAUNCH_DRONE'), 1);
  await f.emit('COR3_WS_DRONE_NOT_SENT', { action: 'launch', requestId });
  await f.options(options());
  assert.equal(f.count('COR3_LAUNCH_DRONE'), 2);
});

test('revoking an automatic request is specific to its transport ticket and excludes manual actions', () => {
  const code = src('content-early.js');
  const messages = [], queue = [];
  const box = vm.createContext({
    window: { postMessage: message => messages.push(message) },
    location: { origin: 'https://cor3.gg' },
    wsSend(message, onNotSent, _onUnconfirmed, _observe, beforeSend) {
      queue.push({ message, onNotSent, beforeSend });
      return true;
    }
  });
  vm.runInContext(code.slice(code.indexOf('  function sendDroneMutation('), code.indexOf('  window.__cor3LaunchDrone =')), box);
  box.sendDroneMutation('launch', 'manual-launch');
  box.sendDroneMutation('repair', 'queued-repair', 1);
  box.cancelUnsentDroneMutation(2);
  assert.ok(queue[1].beforeSend());
  box.cancelUnsentDroneMutation(1);
  assert.equal(messages.length, 0);
  box.sendDroneMutation('launch', 'queued-launch', 3);
  box.cancelUnsentDroneMutation(3);
  assert.equal(queue[0].beforeSend, undefined);
  assert.equal(queue[2].beforeSend(), false);
  queue[2].onNotSent();
  queue[2].onNotSent();
  assert.deepEqual(messages.map(({ action, requestId }) => [action, requestId]), [['launch', 3]]);
});

test('the main-world transport reports only a definitely unsent mutation, once', () => {
  const code = src('content-early.js');
  const messages = [];
  let behavior;
  let queued;
  const box = vm.createContext({
    window: { postMessage: (message) => messages.push(message) },
    location: { origin: 'https://cor3.gg' },
    wsSend(_message, onNotSent, onUnconfirmed) {
      if (behavior === 'connection-lost') {
        onNotSent();
        return false;
      }
      if (behavior === 'uncertain') {
        onUnconfirmed();
        return false;
      }
      if (behavior === 'queued') {
        queued = onNotSent;
        return true;
      }
      return false;
    }
  });
  vm.runInContext(code.slice(code.indexOf('  function sendDroneMutation('), code.indexOf('  window.__cor3LaunchDrone =')), box);
  behavior = 'connection-lost';
  box.sendDroneMutation('launch', 'mutation', 1);
  behavior = 'uncertain';
  box.sendDroneMutation('launch', 'mutation', 2);
  behavior = 'queued';
  box.sendDroneMutation('repair', 'mutation', 3);
  queued();
  queued();
  behavior = 'rejected';
  box.sendDroneMutation('launch', 'mutation', 4);
  assert.deepEqual(messages.map(({ action, requestId }) => [action, requestId]), [['launch', 1], ['repair', 3], ['launch', 4]]);
});

test('completed drone rewards request mail regardless of dispatch and retry read-only after a minute',async()=>{
  const f=fixture();
  f.state.autoDrone.enabled=false;
  await f.emit('COR3_WS_DRONE_COMPLETED',{data:{missionId:'reward',loot:[{claimed:false}]}});
  assert.equal(f.count('COR3_CHECK_MAIL'),1);
  f.ctx.checkAutoDrone();
  assert.equal(f.count('COR3_CHECK_MAIL'),1);
  await f.emit('COR3_MAIL_CLAIMED',{source:'DRONE_MISSION',sourceId:'reward',assumed:true});
  assert.equal(f.state.droneCompleted.missionId,'reward');
  f.advance(60000);
  assert.equal(f.count('COR3_CHECK_MAIL'),2);
  f.ctx.checkAutoDrone();
  assert.equal(f.count('COR3_CHECK_MAIL'),2);
  assert.equal(f.count('COR3_LAUNCH_DRONE'),0);
  await f.emit('COR3_MAIL_CLAIMED',{source:'DRONE_MISSION',sourceId:'reward',assumed:false});
  assert.equal(f.state.droneCompleted,undefined);
  f.advance(120000);
  assert.equal(f.count('COR3_CHECK_MAIL'),2);
  assert.equal(f.count('COR3_REQUEST_DRONE_OPTIONS'),0);
});

test('a completion arriving during an older drone check wakes a reward-only reread',async()=>{
  const f=fixture();
  f.state.autoDrone.enabled=false;
  const paused=f.pauseAutoCheck(true);
  f.ctx.checkAutoDrone();
  const release=await paused;
  await f.emit('COR3_WS_DRONE_COMPLETED',{data:{missionId:'new-reward',loot:[{claimed:false}]}});
  assert.equal(f.count('COR3_CHECK_MAIL'),0);
  release();
  assert.equal(f.count('COR3_CHECK_MAIL'),1);
  assert.equal(f.sent.find(x=>x.type==='COR3_CHECK_MAIL').sourceId,'new-reward');
  f.changeSettings({autoClaim:false});
  f.advance(60000);
  assert.equal(f.count('COR3_CHECK_MAIL'),1);
  assert.equal(f.count('COR3_LAUNCH_DRONE'),0);
});
test('Edge: unchanged low battery readings after already-full rejection never replay repair',async()=>{
 const f=fixture(), data=options();
 Object.assign(f.state.autoDrone,{repairEnabled:true,repairOnLowBattery:true,lowBatteryThreshold:30,repairDurabilityThreshold:60,pauseOnRepairFail:true});
 data.battery.current=0;
 await f.options(data);
 assert.equal(f.count('COR3_REPAIR_DRONE'),1);
 await f.emit('COR3_WS_DRONE_ERROR',{action:'repair',error:'Drone durability is already at maximum'});
 for(let i=0;i<8;i++){f.advance(5000);await f.options(data);}
 assert.equal(f.count('COR3_REPAIR_DRONE'),1);
 assert.ok(!f.state.autoDrone.paused);
 await f.options({...data,drone:{...data.drone,durability:55}});
 assert.equal(f.count('COR3_REPAIR_DRONE'),2);
});
test('full or above target never triggers repair, even at low battery or reduced maximum',async()=>{
 for(const [durability,maxDurability] of [[60,60],[100,120],['100','120'],['60','60']]){
  const f=fixture(),data=options();
  Object.assign(f.state.autoDrone,{repairEnabled:true,repairOnLowBattery:true,lowBatteryThreshold:30,repairDurabilityThreshold:60});
  await f.options({...data,drone:{id:'d',durability,maxDurability}});
  assert.equal(f.count('COR3_REPAIR_DRONE'),0);
  assert.equal(f.count('COR3_LAUNCH_DRONE'),1);
 }
});
test('already full still allows normal dispatch after charge',async()=>{
 const f=fixture(),data=options();
 Object.assign(f.state.autoDrone,{repairEnabled:true,repairOnLowBattery:true,lowBatteryThreshold:30,repairDurabilityThreshold:60});
 data.drone.durability=58;
 await f.options(data);
 await f.emit('COR3_WS_DRONE_ERROR',{action:'repair',error:{message:'Drone durability is already full'}});
 await f.options({...data,battery:{current:100,max:100}});
 assert.equal(f.count('COR3_REPAIR_DRONE'),1);
 assert.equal(f.count('COR3_LAUNCH_DRONE'),1);
});

test('drone options and pushes share one decision per mission even without resolvable flag',async()=>{
 const f=fixture(),event={eventId:'storm',options:[{id:'bad',available:false,lootDelta:100},{id:'safe'}]};
 await f.options({...options(),activeMissionId:'m1',event});
 await f.emit('COR3_WS_DRONE_EVENT',{data:{missionId:'m1',event}});
 await f.options({...options(),activeMission:{missionId:'m2',events:[event]}});
 await f.emit('COR3_WS_DRONE_EVENT',{data:{missionId:'m3',event}});
 await f.options({...options(),activeMissionId:'m3',decision:event});
 assert.deepEqual(f.sent.filter(m=>m.type==='COR3_RESOLVE_DRONE_EVENT').map(m=>[m.missionId,m.optionId]),
 [['m1','safe'],['m2','safe'],['m3','safe']]);
 assert.equal(f.count('COR3_LAUNCH_DRONE'),0);
});
test('invalid, resolved, conflicting and opted-out drone decisions stay inert',async()=>{
 const f=fixture(),event={eventId:'storm',options:[{id:'safe'}]};
 for(const fields of [{isResolvable:false},{isResolved:true},{missionId:'other'},{eventId:''},{options:[{}]}])
  await f.options({...options(),activeMissionId:'m1',event:{...event,...fields}});
 f.changeSettings({autoDecide:false});
 await f.emit('COR3_WS_DRONE_EVENT',{data:{missionId:'m1',event}});
 await f.options({...options(),activeMissionId:'m1',event});
 assert.equal(f.count('COR3_RESOLVE_DRONE_EVENT'),0);
});
test('a transient repair error schedules verification without pausing or repeating repair',async()=>{
 const f=fixture(),data=options();data.drone.durability=15;
 Object.assign(f.state.autoDrone,{repairEnabled:true,repairDurabilityThreshold:50,pauseOnRepairFail:true});
 await f.options(data);
 await f.emit('COR3_WS_DRONE_ERROR',{action:'repair',error:{code:'GAME_TIMEOUT',message:'Transport'}});
 f.advance(2500);assert.equal(f.count('COR3_REQUEST_DRONE_OPTIONS'),1);
 await f.options(data);
 assert.equal(f.count('COR3_REPAIR_DRONE'),1);assert.notEqual(f.state.autoDrone.paused,true);
 assert.equal(f.state.droneWarning?.code,'drone-outcome-unconfirmed');
});
test('room membership follows the active socket, including disconnection',()=>{
 const s=src('content-early.js'),c=vm.createContext({joinedRooms:new Set()});
 vm.runInContext(s.slice(s.indexOf('  var _activeSocket'),s.indexOf('  var _capturedBearerToken')),c);
 const socket={};c.setActiveSocket(socket);c.joinedRooms.add('a');c.setActiveSocket(socket);
 assert.equal(c.joinedRooms.size,1);c.setActiveSocket({});assert.equal(c.joinedRooms.size,0);
 c.joinedRooms.add('a');c.setActiveSocket(null);assert.equal(c.joinedRooms.size,0);
});

test('delayed push or delayed options write cannot submit stale drone decisions',async()=>{
 const f=fixture(),event={eventId:'storm',options:[{id:'safe'}]};
 const release=f.pauseOptionsWrite();
 await f.options({...options(),activeMissionId:'m1',event});
 f.advance(20000);release();await Promise.resolve();await Promise.resolve();
 await f.emit('COR3_WS_DRONE_EVENT',{data:{missionId:'m2',event},at:1000});
 assert.equal(f.count('COR3_RESOLVE_DRONE_EVENT'),0);
 await f.emit('COR3_WS_DRONE_EVENT',{data:{missionId:'m2',event},at:21000});
 assert.equal(f.count('COR3_RESOLVE_DRONE_EVENT'),1);
});
test('late drone observations from the previous socket do not replace live state',()=>{
 const s=src('content-early.js'),sent=[],socket={},c=vm.createContext({getActiveSocket:()=>socket,window:{postMessage:m=>sent.push(m)},Date:{now:()=>3000}});
 vm.runInContext(s.slice(s.indexOf('  function handleDroneMessage'),s.indexOf('  window.__cor3RequestDroneOptions')),c);
 for(const action of ['event','get.options']){
  const payload={event:{action},data:{}};
  c.handleDroneMessage('drone-missions',payload,{});
  c.handleDroneMessage('drone-missions',payload,socket);
 }
 assert.deepEqual(sent.map(m=>m.at),[3000,3000]);
});

test('automatic repair targets honor the saved setting and actual drone cap, with no repeat at target',async()=>{
 for(const [threshold,target,maximum,durability,want] of [
  [60,78,100,60,78],[60,78,100,77,78],[60,78,100,78,null],[60,78,100,94,null],
  [60,90,70,53,70],[60,90,70,70,null],[60,40,100,58,61],[60,undefined,100,14,100],
  [99,100,50,35,50],[70,80,75,75,null]
 ]){
  const f=fixture();
  Object.assign(f.state.autoDrone,{repairEnabled:true,repairOnLowBattery:true,lowBatteryThreshold:30,repairDurabilityThreshold:threshold,repairTarget:target});
  const data={...options(),battery:{current:20,max:100},drone:{id:'current',durability,maxDurability:maximum}};
  await f.options(data);await f.options(data);
  const repairs=f.sent.filter(m=>m.type==='COR3_REPAIR_DRONE');
  assert.deepEqual(repairs.map(m=>m.targetDurability),want?[want]:[],JSON.stringify({target,maximum,durability}));
 }
});
test('target by itself does not enable repairs or override a battery preference',async()=>{
 for(const enabled of [false,true]){
  const f=fixture();
  Object.assign(f.state.autoDrone,{repairEnabled:enabled,repairOnLowBattery:false,repairDurabilityThreshold:30,repairTarget:85});
  await f.options({...options(),battery:{current:15,max:100},drone:{id:'current',durability:enabled?60:1,maxDurability:100}});
  assert.equal(f.count('COR3_REPAIR_DRONE'),0);
 }
});

test('late drone completion can settle a lost launch only with matching target and fresh start',async()=>{
 for(const mode of ['exact','wrong-site','earlier','unknown-clock','wrong-drone']){
  const f=fixture();
  await f.options(options());
  f.advance(20001);
  assert.equal(f.state.droneWarning?.code,'drone-outcome-unconfirmed');
  const data={missionId:'flight-new',droneId:mode==='wrong-drone'?'other':'d',missionConfigId:'m1',
   locationConfigId:mode==='wrong-site'?'other':'site',startedAt:mode==='earlier'?500:mode==='unknown-clock'?null:1100};
  await f.emit('COR3_WS_DRONE_COMPLETED',{data});
  if(mode==='exact')assert.equal(f.state.droneWarning,'');
  else assert.equal(f.state.droneWarning?.code,'drone-outcome-unconfirmed');
  assert.equal(f.count('COR3_LAUNCH_DRONE'),1);
 }
});

test('options sampled before the pending repair cannot confirm it or start a second repair',async()=>{
 const f=fixture(),data=options();data.drone.durability=15;
 Object.assign(f.state.autoDrone,{repairEnabled:true,repairDurabilityThreshold:50});
 await f.options(data);f.advance(20001);
 await f.emit('COR3_WS_DRONE_OPTIONS',{at:900,data:options()});
 assert.equal(f.state.droneWarning?.code,'drone-outcome-unconfirmed');
 const anonymous=options();delete anonymous.drone.id;
 await f.options(anonymous);
 assert.equal(f.state.droneWarning?.code,'drone-outcome-unconfirmed');
 assert.equal(f.count('COR3_REPAIR_DRONE'),1);
});

test('manual sorties opt in only to event decisions, never launch or repair',async()=>{
 const f=fixture(),event={eventId:'storm',options:[{id:'safe'}]};
 f.changeSettings({enabled:false,autoDecide:true,decideWhenManual:false});
 await f.options({...options(),activeMissionId:'m',event});
 assert.equal(f.count('COR3_RESOLVE_DRONE_EVENT'),0);
 f.changeSettings({decideWhenManual:true});
 await f.options({...options(),activeMissionId:'m',event});
 await f.emit('COR3_WS_DRONE_EVENT',{data:{missionId:'m',event}});
 f.changeSettings({paused:true});
 await f.emit('COR3_WS_DRONE_EVENT',{data:{missionId:'m',event:{...event,eventId:'other'}}});
 assert.equal(f.count('COR3_RESOLVE_DRONE_EVENT'),1);
 assert.equal(f.count('COR3_LAUNCH_DRONE'),0);
 assert.equal(f.count('COR3_REPAIR_DRONE'),0);
});
test('manual mercenary events use explicit settings, fresh event identity and current scope',()=>{
 const src=content.slice(content.indexOf('  var contentAutoChosenDecisions'),content.indexOf('  // src/content/index.js',content.indexOf('  var contentAutoChosenDecisions')));
 const calls=[],scope={accountId:'FREEL_FF000009-0009',documentId:'doc'},settings={enabled:false,autoDecide:true};
 let active=scope,answer;
 const c=vm.createContext({networkScope:()=>active,cor3AutomationAllowed:()=>true,sameRecoveryScope:(a,b)=>a===b,
  Cor3CenterStore:{get:(keys,fn)=>answer=fn},expeditionRules:{resolveDecisionOverrides:()=>({})},
  pickBestOption:options=>options[0],expeditionLog(){},decisionRisk(){},window:{postMessage:msg=>calls.push(msg)}});
 vm.runInContext(src,c);
 const decide=(patch={},at=Date.now())=>c.checkAutoChooseFromContent([{messageId:'event',expeditionId:'e',decisionOptions:[{id:'no',disabled:true},{id:'yes'}],...patch}],at);
 const reply=()=>answer({autoSendMerc:settings});
 decide();reply();
 settings.decideWhenManual=true;
 decide();active=null;reply();active=scope;
 decide({isResolved:true});reply();decide({expeditionStatus:'COMPLETED'});reply();
 decide({decisionDeadline:'invalid'});reply();decide({},Date.now()-20000);reply();
 assert.equal(calls.length,0);
 decide();reply();decide();reply();
 assert.equal(calls.length,1);assert.equal(calls[0].selectedOption,'yes');
 settings.autoDecide=false;
 decide({messageId:'event2'});reply();assert.equal(calls.length,1);
});
