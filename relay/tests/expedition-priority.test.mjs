import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {readFileSync} from 'node:fs';

const scope = vm.createContext({});
for (const name of ['expedition-goals.js', 'expedition-cost.js', 'expedition-priority.js']) {
  vm.runInContext(readFileSync(new URL('../extension/'+name, import.meta.url), 'utf8'), scope);
}
const rules = scope.Cor3ExpeditionPriority;

test('pinning a mercenary does not bypass cost, elite or destination constraints', () => {
  const candidates = [
    {id:'preferred', status:'AVAILABLE', _isElite:true, _locationUnavailable:true},
    {id:'alternate', status:'AVAILABLE'}
  ];
  const quotes = {preferred:{totalCost:150}, alternate:{totalCost:60}};
  assert.equal(rules.selectMercenary(candidates, quotes, {mercenaryId:'preferred'}).id, 'preferred');
  for (const policy of [{applyMercCostLimiter:true,maxMercCost:100},{ignoreEliteMerc:true},{locationConfigId:'site'}]) {
    assert.equal(rules.selectMercenary(candidates, quotes, {...policy,mercenaryId:'preferred'}).id, 'alternate');
  }
  assert.equal(rules.selectMercenary(candidates, quotes, {applyMercCostLimiter:true,maxMercCost:50}).id, null);
  assert.equal(rules.selectExpeditionLocation({locations:[{id:'old'}]}, {locationConfigId:'missing'}, []), null);
});

test('credit floor and full charge wait for confirmed values; chosen missions never silently change', () => {
  assert.equal(rules.shouldPauseForCredits({}, undefined), false);
  assert.equal(rules.shouldPauseForCredits({pauseBelowCredits:true,minCredits:100}, undefined), true);
  assert.equal(rules.shouldPauseForCredits({pauseBelowCredits:true,minCredits:100}, 100), false);
  assert.equal(rules.shouldWaitForFullCharge(undefined, {fullChargeOnly:true}), true);
  assert.equal(rules.shouldWaitForFullCharge({current:50,max:50}, {fullChargeOnly:true}), false);
  const options = {locations:[{id:'a',missions:[{id:'one'},{id:'two'}]}]};
  assert.equal(rules.pickDroneMission(options,{autoChooseLocation:false,locationConfigId:'a',missionId:'two'}).id,'two');
  assert.equal(rules.pickDroneMission(options,{autoChooseLocation:false,locationConfigId:'a',missionId:'gone'}),null);
});

test('ordinary positive balance reserve applies its exact spendable amount and keeps no-floor plans unchanged', () => {
  const policy = {pauseBelowCredits:true,minCredits:5000};
  assert.equal(rules.mercLaunchBudget(policy,undefined).reason,'credit-unknown');
  assert.equal(rules.mercLaunchBudget(policy,4999).reason,'credit-floor');
  assert.equal(rules.mercLaunchBudget(policy,5000).maxTotalCost,0);
  assert.equal(rules.mercLaunchBudget(policy,15000).maxTotalCost,10000);
  assert.equal(rules.mercLaunchBudget({...policy,applyMercCostLimiter:true,maxMercCost:4000},15000).maxTotalCost,4000);
  assert.equal(rules.mercLaunchBudget({...policy,pauseBelowCredits:false},undefined),null);
  assert.equal(rules.mercLaunchBudget({...policy,minCredits:0},undefined),null);
  const mercenaries = ['exact','one-credit-over','estimated','free'].map(id=>({id,status:'AVAILABLE'}));
  const quotes = {exact:{totalCost:1000},'one-credit-over':{totalCost:1001},estimated:{price:0},free:{totalCost:0}};
  const choose = (pin,credits) => rules.selectMercenary(mercenaries,quotes,{...policy,mercenaryId:pin},credits);
  assert.equal(choose('exact',6000).id,'exact');
  assert.equal(choose('one-credit-over',6000).id,'free');
  assert.equal(choose('estimated',6000).id,'free');
  assert.equal(choose('exact',5000).id,'free');
  assert.equal(choose('free',4999).reason,'credit-floor');
  assert.equal(rules.selectMercenary(mercenaries,quotes,{mercenaryId:'estimated',pauseBelowCredits:true,minCredits:0}).id,'estimated');
});

test('smart mercenary budgets scale the available balance, preserve the reserve, and never exceed a fixed limit', () => {
  const policy={smartBudgetEnabled:true,pauseBelowCredits:true,minCredits:5000};
  assert.equal(rules.mercLaunchBudget({},50000),null);
  assert.equal(rules.mercLaunchBudget(policy,undefined).reason,'credit-unknown');
  assert.equal(rules.mercLaunchBudget(policy,4999).reason,'credit-floor');
  assert.equal(rules.mercLaunchBudget(policy,5000).maxTotalCost,0);
  assert.equal(rules.mercLaunchBudget(policy,15000).maxTotalCost,2800);
  assert.equal(rules.mercLaunchBudget(policy,55000).maxTotalCost,30000);
  assert.equal(rules.mercLaunchBudget(policy,105000).maxTotalCost,100000);
  assert.equal(rules.mercLaunchBudget(policy,205000).maxTotalCost,200000);
  assert.equal(rules.mercLaunchBudget({...policy,applyMercCostLimiter:true,maxMercCost:2000},205000).maxTotalCost,2000);
  assert.equal(rules.mercLaunchBudget({...policy,pauseBelowCredits:false},10000).maxTotalCost,2800);
  assert.equal(rules.hasDispatchConstraints(policy),true);
});

test('smart dispatch chooses a goal inside verified quotes as funds grow and preserves an affordable pin', () => {
  const mercenaries=['affordable','fast','estimate','unknown'].map(id=>({id,status:'AVAILABLE'}));
  const quotes={affordable:{totalCost:2500,durationSeconds:100},fast:{totalCost:10000,durationSeconds:20},
    estimate:{cost:1,durationSeconds:1},unknown:{durationSeconds:2}};
  const policy={smartBudgetEnabled:true,goal:'fast'};
  assert.equal(rules.selectMercenary(mercenaries,quotes,policy).reason,'credit-unknown');
  assert.equal(rules.selectMercenary(mercenaries,quotes,policy,10000).id,'affordable');
  assert.equal(rules.selectMercenary(mercenaries,quotes,policy,50000).id,'fast');
  assert.equal(rules.selectMercenary(mercenaries,quotes,{...policy,mercenaryId:'affordable'},50000).id,'affordable');
  assert.equal(rules.selectMercenary(mercenaries,quotes,{...policy,mercenaryId:'estimate'},50000).id,'fast');
  assert.equal(rules.selectMercenary(mercenaries,quotes,{...policy,applyMercCostLimiter:true,maxMercCost:2000},50000).id,null);
});

test('expedition goals compare verified values, preserve regular ties and require comparable data', () => {
  const goals = scope.Cor3ExpeditionGoals;
  const candidates = [
    { id: 'first', duration: 0, risk: null, cost: false },
    { id: 'second', duration: 5, risk: 0, cost: '0' },
    { id: 'third', duration: 5, risk: 0, cost: 10 },
    { id: 'last', duration: Infinity, risk: NaN, cost: '' },
  ];
  assert.equal(goals.normalize('renown'), 'default');
  assert.equal(goals.select('default', candidates, () => assert.fail('default requires no metrics')), null);
  for (const goal of ['fast', 'low-risk', 'economy']) {
    assert.equal(goals.select(goal, candidates, row => row).id, 'second');
    assert.equal(goals.select(goal, candidates.slice(0, 2), row => row), null);
  }
});

test('equal-risk expeditions favor confirmed shorter runs and equal-time runs favor confirmed lower risk', () => {
  const goals = scope.Cor3ExpeditionGoals;
  const first = { duration: 20, risk: 5, cost: 1 };
  const short = { duration: 10, risk: 5, cost: 2 };
  const safe = { duration: 20, risk: 3, cost: 2 };
  const cheapest = (a, b) => a.cost - b.cost;
  assert.equal(goals.select('low-risk', [first, short], row => row, cheapest), short);
  assert.equal(goals.select('fast', [first, safe], row => row, cheapest), safe);
  assert.equal(goals.select('low-risk', [first, short, { risk: 5, cost: 3 }], row => row, cheapest), first);
  assert.equal(goals.select('fast', [first, safe, { duration: 20, cost: 3 }], row => row, cheapest), first);
  assert.equal(goals.select('economy', [first, safe], row => row, cheapest), first);
  const mercs = [{id:'first',status:'AVAILABLE'}, {id:'second',status:'AVAILABLE'}];
  const quotes = {first:{totalCost:1,riskScore:5,durationSeconds:20},second:{totalCost:2,riskScore:5,durationSeconds:10}};
  assert.equal(rules.selectMercenary(mercs,quotes,{goal:'low-risk'}).id,'second');
});

test('mercenary goals use configured quotes and honor pins, availability, and cost constraints', () => {
  const mercenaries = [
    { id: 'old-preference', status: 'AVAILABLE', _market: 'usol' },
    { id: 'cheap', status: 'AVAILABLE', _market: 'core' },
    { id: 'low-risk', status: 'AVAILABLE', _market: 'core' },
    { id: 'elite', status: 'AVAILABLE', _isElite: true },
    { id: 'wrong-location', status: 'AVAILABLE', _locationUnavailable: true },
    { id: 'expensive', status: 'AVAILABLE' },
    { id: 'resting', status: 'RESTING' },
  ];
  const quotes = {
    'old-preference': { totalCost: 700, riskScore: 8 },
    cheap: { cost: 900, selection: { totalCost: 600 }, riskScore: 12 },
    'low-risk': { totalCost: 800, riskScore: 3 },
    elite: { totalCost: 500, riskScore: 0 },
    'wrong-location': { totalCost: 500, riskScore: 0 },
    expensive: { totalCost: 901, riskScore: 0 },
    resting: { totalCost: 400, riskScore: 0 },
  };
  const constraints = { ignoreEliteMerc: true, locationConfigId: 'loc', applyMercCostLimiter: true, maxMercCost: 900 };
  const choose = (goal, extra) => rules.selectMercenary(mercenaries, quotes, { ...constraints, goal, ...extra });
  assert.equal(choose('default').id, 'old-preference');
  assert.equal(choose('economy').id, 'cheap');
  assert.equal(choose('economy').reason, 'goal-economy');
  assert.equal(choose('low-risk').id, 'low-risk');
  assert.equal(choose('fast').id, 'old-preference');
  assert.equal(choose('fast').reason, 'default');
  assert.equal(choose('low-risk', { mercenaryId: 'cheap' }).reason, 'manual');
  assert.equal(choose('low-risk', { mercenaryId: 'expensive' }).id, 'low-risk');
  assert.equal(rules.hasDispatchConstraints({ goal: 'low-risk' }), true);
  assert.equal(rules.hasDispatchConstraints({ goal: 'unknown' }), false);
});

test('unknown mercenary estimates do not displace explicit comparable launch costs', () => {
  const candidates = [{ id: 'estimate', status: 'AVAILABLE', _market: 'usol' }, { id: 'zero', status: 'AVAILABLE' }, { id: 'other', status: 'AVAILABLE' }];
  const quotes = { estimate: { price: 0 }, zero: { totalCost: 0 }, other: { totalCost: 1 } };
  assert.equal(rules.selectMercenary(candidates, quotes, { goal: 'economy' }).id, 'zero');
  assert.equal(rules.selectMercenary(candidates.slice(0, 2), quotes, { goal: 'economy' }).id, 'estimate');
});

test('mercenary sprint favors confirmed low risk, then shorter runs and lower quoted totals', () => {
  const candidates = [
    { id: 'unmatched', _quoteKey: 'core:unmatched', status: 'AVAILABLE' },
    { id: 'estimate', status: 'AVAILABLE' },
    { id: 'unknown-risk', status: 'AVAILABLE' },
    { id: 'short-risky', status: 'AVAILABLE' },
    { id: 'slow-safe', status: 'AVAILABLE' },
    { id: 'expensive-tie', _market: 'usol', status: 'AVAILABLE' },
    { id: 'expected', _quoteKey: 'core:expected', status: 'AVAILABLE' },
  ];
  const quotes = {
    unmatched: { totalCost: 0, riskScore: 0, durationSeconds: 1 },
    estimate: { price: 0, riskScore: 0, durationSeconds: 1 },
    'unknown-risk': { totalCost: 1, durationSeconds: 1 },
    'short-risky': { totalCost: 20, riskScore: 9, durationSeconds: 1 },
    'slow-safe': { totalCost: 30, riskScore: 3, durationSeconds: 30 },
    'expensive-tie': { totalCost: 45, riskScore: 3, durationSeconds: 15 },
    'core:expected': { totalCost: 40, riskScore: 3, durationSeconds: 15 },
  };
  const choose = (list = candidates, policy = {}) => rules.selectMercenary(list, quotes, { ...policy, goal: 'sprint' });
  const winner = choose();
  assert.equal(winner.id, 'expected');
  assert.equal(winner.reason, 'goal-sprint');
  assert.equal(choose(candidates.slice(0, 2)).id, null);
  delete quotes['slow-safe'].durationSeconds;
  assert.equal(choose().id, 'slow-safe', 'missing time in the lowest-risk tier falls back to quoted cost');
  delete quotes['short-risky'].riskScore;
  quotes['unknown-risk'].durationSeconds = 100;
  assert.equal(choose(candidates.slice(2, 4)).id, 'unknown-risk', 'all unknown risks fall back to quoted cost');
  assert.equal(rules.hasDispatchConstraints({ goal: 'sprint' }), true);
});

test('mercenary sprint keeps availability, selected destination, eligible pins and spending limits', () => {
  const candidates = [
    { id: 'at-limit', status: 'AVAILABLE' },
    { id: 'over-limit', status: 'AVAILABLE' },
    { id: 'preferred', status: 'AVAILABLE' },
    { id: 'other-place', status: 'AVAILABLE', _locationUnavailable: true },
    { id: 'resting', status: 'RESTING' },
    { id: 'elite', status: 'AVAILABLE', _isElite: true },
  ];
  const quotes = {
    'at-limit': { totalCost: 100, riskScore: 3 },
    'over-limit': { totalCost: 101, riskScore: 1 },
    preferred: { totalCost: 90, riskScore: 6 },
    'other-place': { totalCost: 20, riskScore: 0 },
    resting: { totalCost: 10, riskScore: 0 },
    elite: { totalCost: 15, riskScore: 0 },
  };
  const policy = { goal: 'sprint', locationConfigId: 'allowed', ignoreEliteMerc: true, pauseBelowCredits: true, minCredits: 900 };
  const choose = (credits, extra = {}) => rules.selectMercenary(candidates, quotes, { ...policy, ...extra }, credits);
  assert.equal(choose(undefined).reason, 'credit-unknown');
  assert.equal(choose(899).reason, 'credit-floor');
  assert.equal(choose(1000).id, 'at-limit');
  assert.equal(choose(1000, { mercenaryId: 'over-limit' }).id, 'at-limit');
  assert.equal(choose(1000, { mercenaryId: 'preferred' }).reason, 'manual');
  assert.equal(choose(1000, { mercenaryId: 'preferred' }).id, 'preferred');
  assert.equal(choose(1100, { applyMercCostLimiter: true, maxMercCost: 99 }).id, 'preferred');
});

test('drone sprint estimates the full cycle from time remaining to full, with an affordable low-drain fallback', () => {
  const locations = [
    { id: 'safe', baseRisk: 3, missions: [
      { id: 'quick', batteryCost: 30, durationSeconds: 100 },
      { id: 'frugal', batteryCost: 5, durationSeconds: 180 },
      { id: 'too-much', batteryCost: 61, durationSeconds: 1 },
      { id: 'unknown-cost', durationSeconds: 1 },
    ] },
    { id: 'risky', baseRisk: 8, missions: [{ id: 'risky-fast', batteryCost: 0, durationSeconds: 1 }] },
    { id: 'unknown-risk', missions: [{ id: 'unknown-fast', batteryCost: 0, durationSeconds: 1 }] },
  ];
  const choose = (battery, extra = {}) => rules.pickDroneMission({ locations, battery }, { goal: 'sprint', ...extra });
  assert.equal(choose({ current: 60, max: 100, restoreSeconds: 200 }).id, 'frugal');
  const quickestCycle = choose({ current: 60, max: 100, restoreSeconds: 80 });
  assert.equal(quickestCycle.id, 'quick');
  assert.equal(quickestCycle.selectionGoal, 'sprint');
  assert.equal(choose({ current: 60, max: 100 }).id, 'frugal');
  assert.equal(choose({ current: 100, max: 100, restoreSeconds: 5 }).id, 'frugal');
  assert.equal(choose({ max: 100 }), null, 'missing battery data cannot authorize a choice');
  assert.equal(rules.pickDroneMission({
    battery: { current: 2, max: 100 },
    locations: [{ id: 'safe', baseRisk: 3, missions: locations[0].missions }],
  }, { goal: 'sprint' }), null, 'a choice must currently fit the battery budget');
  assert.equal(choose({ current: 0, max: 100 }, { autoChooseLocation: false, locationConfigId: 'missing' }), null);
  assert.equal(choose({ current: 60, max: 100, restoreSeconds: 80 }, {
    autoChooseLocation: false, locationConfigId: 'safe', missionId: 'frugal',
  }).id, 'frugal');
  locations[0].missions.push({ id: 'frugal-and-short', batteryCost: 5, durationSeconds: 160 });
  assert.equal(choose({ current: 60, max: 100 }).id, 'frugal-and-short');
});

test('drone goals rank payable missions while respecting pins and recharge behavior', () => {
  const options = {
    battery: { current: 50, max: 100 },
    locations: [
      { id: 'first', baseRisk: 9, missions: [{ id: 'quick', batteryCost: 35, durationSeconds: 30 }, { id: 'out-of-charge', batteryCost: 60, durationSeconds: 5 }] },
      { id: 'second', baseRisk: 4, missions: [{ id: 'cheap', batteryCost: 10, durationSeconds: 90 }] },
      { id: 'third', baseRisk: 0, missions: [{ id: 'gentle', batteryCost: 25, durationSeconds: 60 }] },
      { id: 'fourth', missions: [{ id: 'ambiguous', batteryCost: 20 }] },
    ],
  };
  assert.equal(rules.pickDroneMission(options, { goal: 'fast' }).id, 'quick');
  assert.equal(rules.pickDroneMission(options, { goal: 'low-risk' }).id, 'gentle');
  assert.equal(rules.pickDroneMission(options, { goal: 'economy' }).id, 'cheap');
  assert.equal(rules.pickDroneMission(options, { goal: 'economy' }).selectionGoal, 'economy');
  assert.equal(rules.pickDroneMission(options, { goal: 'fast', autoChooseLocation: false, locationConfigId: 'third' }).id, 'gentle');
  assert.equal(rules.pickDroneMission({ ...options, battery: { current: 1 } }, { goal: 'fast' }).id, 'cheap');
  assert.equal(rules.pickDroneMission({ ...options, battery: {} }, { goal: 'fast' }).id, 'cheap');
});

test('mercenary budget, fallback and goal ranking share one configured quote read per candidate per selection', () => {
  const isolated = vm.createContext({});
  const read = name => readFileSync(new URL('../extension/' + name, import.meta.url), 'utf8');
  for (const name of ['expedition-goals.js', 'expedition-cost.js']) vm.runInContext(read(name), isolated);
  const realCost = isolated.Cor3ExpeditionCost;
  const reads = [];
  isolated.Cor3ExpeditionCost = {
    totalCostInfo(config) {
      reads.push(config.quoteId);
      return realCost.totalCostInfo(config);
    },
  };
  vm.runInContext(read('expedition-priority.js'), isolated);

  const candidates = Array.from({length: 40}, (_, index) => ({
    id: 'merc-' + index, status: 'AVAILABLE', _market: index === 3 ? 'usol' : 'core',
  }));
  const quotes = Object.fromEntries(candidates.map((merc, index) => [merc.id, {
    quoteId: merc.id, selection: { totalCost: 30 + (index * 13) % 23 },
  }]));
  quotes['merc-3'].selection.totalCost = 0;
  quotes['merc-6'].selection.totalCost = 0;
  const choose = () => isolated.Cor3ExpeditionPriority.selectMercenary(candidates, quotes, {
    goal: 'economy', applyMercCostLimiter: true, maxMercCost: 100,
  });
  assert.equal(choose().id, 'merc-3', 'legacy USOL preference breaks a tied known metric');
  assert.deepEqual(reads.splice(0), candidates.map(merc => merc.id));
  quotes['merc-3'].selection.totalCost = 10;
  assert.equal(choose().id, 'merc-6', 'each selection uses its own snapshot of configured quotes');
  assert.deepEqual(reads, candidates.map(merc => merc.id));
});

test('an unknown legacy quote is not a zero price in automatic fallback', () => {
  const candidates = [{ id: 'unknown', status: 'AVAILABLE' }, { id: 'known', status: 'AVAILABLE' }];
  const quotes = { unknown: { totalCost: null }, known: { totalCost: 20 } };
  assert.equal(rules.selectMercenary(candidates, quotes, { goal: 'fast' }).id, 'known');
  quotes.unknown.totalCost = 0;
  assert.equal(rules.selectMercenary(candidates, quotes, { goal: 'fast' }).id, 'unknown');
});

test('unknown drone costs do not become a free mission when the battery is known', () => {
  const missions = [
    { id: 'missing', durationSeconds: 1 },
    { id: 'blank', batteryCost: '  ', durationSeconds: 2 },
    { id: 'over-charge', batteryCost: 12, durationSeconds: 8 },
    { id: 'recharge-first', batteryCost: 9, durationSeconds: 15 },
  ];
  const options = { battery: { current: 5 }, locations: [{ id: 'a', baseRisk: 0, missions }] };
  assert.equal(rules.pickDroneMission(options, { goal: 'fast' }).id, 'recharge-first');
  assert.equal(rules.pickDroneMission({ ...options, battery: { current: '5' } }, { goal: 'fast' }), null);
  assert.equal(rules.pickDroneMission({
    ...options, locations: [{ id: 'a', missions: missions.slice(0, 2) }],
  }, { goal: 'economy' }), null);
  missions.push({ id: 'verified-free', batteryCost: 0, durationSeconds: 10 });
  assert.equal(rules.pickDroneMission(options, { goal: 'economy' }).id, 'verified-free');
});

test('automatic dispatch waits for confirmed health while preserving repair, claims and the enabled preference', () => {
  const content = readFileSync(new URL('../extension/content.js',import.meta.url),'utf8');
  const code = content.slice(content.indexOf('  var autoDroneInProgress'), content.indexOf('  window.addEventListener("message"',content.indexOf('  function handleDroneError')));
  const messages = [];
  const cfg = {enabled:true, autoChooseLocation:true};
  const options = {drone:{id:'alpha',durability:0,maxDurability:100}, locations:[{id:'site',missions:[{id:'flight',batteryCost:1}]}], battery:{current:100,max:100}};
  const state = {autoDrone:cfg,droneData:options};
  let identity = {accountId:'one',documentId:'doc'}, requestId;
  const box = vm.createContext({
    window:{postMessage:m=>{messages.push(m.type);if(m.type==='COR3_LAUNCH_DRONE')requestId=m.requestId;}}, console:{log(){}}, expeditionLog(){},
    Date:{now:()=>100}, location:{origin:'https://cor3.gg'}, setTimeout:()=>1, clearTimeout(){},
    networkScope:()=>identity, cor3AutomationAllowed:()=>true, expeditionRules:rules,
    Cor3CenterStore:{get:(keys,cb)=>cb(state),set:obj=>Object.assign(state,obj),remove:key=>{delete state[key];},update(){assert.fail('unexpected preference change');}}
  });
  vm.runInContext(code,box);
  box.lastDroneOptionsRead = {...identity, at:100, data:options, stored:true};
  for(const hp of [0,0,'0',null,undefined,'',NaN,-1]){options.drone.durability=hp;box.checkAutoDrone();}
  assert.deepEqual(messages,[]);
  assert.equal(state.droneWarning?.code,'drone-health-waiting');
  state.droneCompleted={missionId:'reward',loot:[{claimed:false}]};box.checkAutoDrone();
  assert.deepEqual(messages.splice(0),['COR3_CHECK_MAIL']);delete state.droneCompleted;
  options.drone.durability=0;cfg.repairEnabled=true;box.checkAutoDrone();box.checkAutoDrone();
  assert.deepEqual(messages.splice(0),['COR3_REPAIR_DRONE']);
  box._clearDronePending();options.drone.isRepairing=true;box.checkAutoDrone();
  assert.deepEqual(messages,[]);
  options.drone.isRepairing=false;cfg.repairEnabled=false;options.drone.durability=85;
  box.checkAutoDrone();box.checkAutoDrone();assert.deepEqual(messages.splice(0),['COR3_LAUNCH_DRONE']);
  box.handleDroneError('launch',{message:'Drone is inoperable (durability)'},requestId);box.checkAutoDrone();box.checkAutoDrone();
  assert.deepEqual(messages,[]);
  options.drone.durability=0;box.checkAutoDrone();options.drone.durability=85;box.checkAutoDrone();
  assert.deepEqual(messages.splice(0),['COR3_LAUNCH_DRONE']);
  box.handleDroneError('launch',{message:'Drone is inoperable'},requestId);identity={accountId:'two',documentId:'other'};
  box.lastDroneOptionsRead = {...identity, at:100, data:options, stored:true};
  options.activeMissionId='existing';box.checkAutoDrone();assert.deepEqual(messages,[]);
  options.activeMissionId=null;options.drone.isOperable=false;box.checkAutoDrone();assert.deepEqual(messages,[]);
  options.drone.isOperable=true;box.checkAutoDrone();assert.deepEqual(messages,['COR3_LAUNCH_DRONE']);
  assert.equal(cfg.enabled,true);
});

test('historical roster values cannot supply inherited quotes or malformed drone missions',()=>{
 const phantom={id:'constructor',status:'AVAILABLE'};
 assert.equal(rules.selectMercenary([phantom],{},{}).id,null);
 const options={locations:[null,{id:'bad-locations',missions:{invalid:true}}, {id:'valid',missions:[null,{}, {id:'real-mission',batteryCost:12}]}]};
 assert.equal(rules.pickDroneMission(options,{}).id,'real-mission');
 assert.equal(rules.pickDroneMission(options,{autoChooseLocation:false,locationConfigId:'valid'}).id,'real-mission');
});

test('highest strategy follows market priority, excludes elites and missing prices, and preserves the budget',()=>{
 const candidates=['a','b','c','d','e','f'].map((id,i)=>({id,status:'AVAILABLE',_market:i===0?'core':'usol',_isElite:i===3}));
 const quotes={a:{totalCost:120},b:{totalCost:90},c:{totalCost:100},d:{totalCost:115},e:{totalCost:160},f:{}};
 const policy={goal:'market-highest',autoChooseUsolFirst:true,applyMercCostLimiter:true,maxMercCost:120};
 const choose=extra=>rules.selectMercenary(candidates,quotes,{...policy,...extra});
 assert.equal(choose({}).id,'c');
 assert.equal(choose({}).quotedTotal,100);
 assert.equal(choose({autoChooseUsolFirst:false}).id,'a');
 assert.equal(choose({mercenaryId:'d'}).id,'c');
 assert.equal(choose({maxMercCost:80}).id,null);
 assert.equal(rules.normalizeDronePriority(policy).goal,'default');
});
