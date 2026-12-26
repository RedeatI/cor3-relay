import assert from 'node:assert/strict';
import test from 'node:test';
import vm from 'node:vm';
import { readFileSync } from 'node:fs';

const c=vm.createContext({});
for(const file of ['expedition-cost','expedition-goals','mercenary-value','expedition-priority']){
 vm.runInContext(readFileSync(new URL('../extension/'+file+'.js', import.meta.url),'utf8'),c);
}
const api=c.Cor3MercenaryValue;
const quote=(total,death=10,survive=10,durationSeconds=1200)=>({totalCost:total,durationSeconds,insuranceCost:0,
 prepaymentAmount:Math.floor(total*.4),isInsuranceAvailable:true,outcomeChances:{deathChance:death,failureSurviveChance:survive}});
const rank=(a,b,settings={},balance=50000)=>c.Cor3ExpeditionPriority.selectMercenary(
 [{id:'first',status:'AVAILABLE',_market:'usol'},{id:'second',status:'AVAILABLE',_market:'core'}],
 {first:a,second:b},{goal:'value',...settings},balance);

test('best value accounts for failed trips, duration and price rather than prioritizing a market',()=>{
 assert.equal(rank(quote(3500,50),quote(5000,1)).id,'second');
 assert.equal(rank(quote(3800,5,10,3600),quote(5000,5,10,1200)).id,'second');
 assert.equal(rank(quote(1500,1),quote(1000,5)).id,'second');
 assert.equal(rank(quote(500,50,50),quote(51000)).id,null);
 assert.equal(rank(quote(900,1),quote(800),{mercenaryId:'first'}).id,'first');
 assert.equal(rank(quote(900,1),quote(800),{mercenaryId:'first',applyMercCostLimiter:true,maxMercCost:850}).id,'second');
 assert.equal(rank(quote(600),quote(2000),{smartBudgetEnabled:true,pauseBelowCredits:true,minCredits:49000}).id,null);
});
test('unknown timing and incomplete chances fall back to comparable evidence and valid totals',()=>{
 const risk=rank({...quote(3000),outcomeChances:null,riskScore:90,duration:10,durationSeconds:null},{...quote(3100),outcomeChances:null,riskScore:5});
 assert.equal(risk.id,'second');assert.equal(risk.method,'risk');assert.equal(risk.durationCompared,false);
 assert.equal(rank({totalCost:100},{selection:{totalCost:70}}).method,'price');
 assert.equal(rank({totalCost:100},{selection:{totalCost:70}}).id,'second');
 for(const bad of [{cost:1},{totalCost:''},{totalCost:1,selection:{totalCost:100}},{totalCost:0.5}]){
  assert.equal(rank(bad,quote(200)).id,'second');
 }
 assert.equal(api.metrics(quote(200,1)).death,1);
 assert.equal(api.metrics(quote(200,90,30)).death,null);
});
test('refund data can only shrink exposure and missing evidence never authorizes a fee',()=>{
 const base=api.baseline(quote(5000,10));
 const insured={...quote(5200),insuranceCost:200,hasInsurance:true};
 assert.equal(api.advise(base,insured,6000).cap,180);
 assert.equal(api.advise(base,{...insured,insuranceRefundAmount:20000},6000).cap,200);
 assert.equal(api.advise(base,{...insured,insuranceRefundAmount:250},6000).cap,25);
 assert.equal(api.advise(base,{...insured,insuranceRefundAmount:2000},5199).reason,'budget');
 for(const bad of [{insuranceCost:1},{isInsuranceAvailable:false},{insurancePrice:0},{hasInsurance:false},{outcomeChances:{}},{insuranceRefundAmount:'-1'}]){
  assert.equal(api.advise(base,{...insured,...bad},6000).cover,false);
 }
 assert.equal(api.baseline({...quote(5000),selection:{insuranceFee:200}}),null);
 assert.equal(api.baseline({...quote(5000),hasInsurance:true}),null);
});

test('one missing or contradictory quote cannot erase known failures for the other candidates',()=>{
 const choice=(...configs)=>api.bestValue(configs.map((config,id)=>({config,id})),()=>0).item.id;
 const bad=quote(3000,45,54),good=quote(4000,1,1);
 assert.equal(choice(bad,good),1);
 assert.equal(choice(bad,good,{totalCost:6000}),1);
 assert.equal(choice(quote(3000,75,30),good),1);
 assert.equal(choice({...quote(3000),outcomeChances:null,riskScore:90,durationSeconds:null},{...quote(3100),riskScore:5}),1);
 const cover={...quote(5100),insuranceCost:100,hasInsurance:true,prepaymentAmount:0};
 assert.equal(api.advise(api.baseline(quote(5000)),cover,6000).cover,false);
 assert.equal(api.advise(api.baseline(quote(5000)),{...cover,prepaymentAmount:500},6000).cap,45);
});
