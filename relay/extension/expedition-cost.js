/* Configured-cost precedence adapted from SaltApocalypse v2.0.4-salta; LICENSE.upstream. */
(function(root){'use strict';
 const totalKeys=['totalCost','total_cost','totalPrice','total_price'];
 const estimateKeys=['cost','price'];
 function amount(record,keys){
  for(const key of keys){
   if(!Object.hasOwn(record,key))continue;
   const raw=record[key];
   if(typeof raw!=='number'&&(typeof raw!=='string'||!raw.trim()))continue;
   const value=Number(raw);
   if(Number.isFinite(value)&&value>=0)return value;
  }
  return null;
 }
 function totalCostInfo(value){
  const visited=new Set();
  let remaining=10000,estimate=null;
  function walk(record,depth){
   if(!record||typeof record!=='object'||visited.has(record)||depth>12)return null;
   visited.add(record);
   const explicit=amount(record,totalKeys);
   if(explicit!==null)return explicit;
   estimate??=amount(record,estimateKeys);
   for(const key in record){
    if(!Object.hasOwn(record,key))continue;
    if(remaining<=0)break;
    --remaining;
    const found=walk(record[key],depth+1);
    if(found!==null)return found;
   }
   return null;
  }
  const total=walk(value,0);
  return total===null?{total:estimate,explicit:false}:{total,explicit:true};
 }
 function withinLimit(value,max){const cost=totalCostInfo(value);return cost.explicit&&Number.isFinite(max)&&max>=0&&cost.total<=max;}
 const FULL_BUDGET_AT=100000;
 function smartSpendableLimit(available){
  if(!Number.isSafeInteger(available)||available<0)return null;
  if(available>=FULL_BUDGET_AT)return available;
  return Math.floor(available*(FULL_BUDGET_AT+4*available)/(5*FULL_BUDGET_AT));
 }
 root.Cor3ExpeditionCost=Object.freeze({totalCostInfo,withinLimit,smartSpendableLimit});
})(globalThis);
