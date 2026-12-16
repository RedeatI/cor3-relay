/* Alarm wakeups only target the already verified tab/document. Never find another tab. */
(function(root){'use strict';
 function create({api=root.chrome||root.browser,binding=root.Cor3CenterBinding,store=root.Cor3CenterStore,now=()=>Date.now()}={}){
  const validTime=at=>Number.isFinite(at)&&at>0;
  const name=b=>'cor3DailyCheck:'+b.accountId+':'+b.documentId;let revision=0,tail=Promise.resolve();
  const commit=fn=>{const next=tail.then(fn,fn);tail=next.catch(()=>{});return next;};
  async function sync(){const version=++revision,b=binding.snapshot();if(!b)return;
   try{const data=await store.get(['autoDailyHackEnabled','dailyHackNextCheckAt','helperMode']);if(version!==revision||!binding.isCurrent(b))return;
    await commit(async()=>{if(version!==revision||!binding.isCurrent(b))return;
     if(data.autoDailyHackEnabled!==true||data.helperMode||!validTime(data.dailyHackNextCheckAt)){await api.alarms.clear(name(b));return;}
     await api.alarms.create(name(b),{when:Math.max(now()+1000,data.dailyHackNextCheckAt)});
    });
   }catch{}
  }
  async function wake(alarm){
   const version=revision,b=binding.snapshot();
   if(!b||alarm.name!==name(b))return;
   const admitted=()=>version===revision&&binding.isCurrent(b)&&root.Cor3Automation?.allowed();
   try{
    const data=await store.get(['autoDailyHackEnabled','dailyHackNextCheckAt','helperMode']);
    if(!admitted()||data.autoDailyHackEnabled!==true||data.helperMode)return;
    if(!validTime(data.dailyHackNextCheckAt)||data.dailyHackNextCheckAt>now()){await sync();return;}
    await binding.guard(b.tabId,()=>{
     if(!admitted()||data.dailyHackNextCheckAt>now())return;
     return api.tabs.sendMessage(b.tabId,{type:'cor3-daily-wake',documentId:b.documentId},{frameId:0});
    },b);
   }catch{}
  }
  api.alarms.onAlarm.addListener(wake);
  api.storage.onChanged.addListener((changes,area)=>{if(area!=='local')return;const b=binding.snapshot(),prefix=b?'center:'+b.accountId+':':'';
   if(changes.helperMode||(b&&['autoDailyHackEnabled','dailyHackNextCheckAt'].some(k=>changes[prefix+k])))void sync();
  });
  binding.onBound(()=>void sync());binding.onRevoke(old=>{revision++;if(old)void commit(()=>api.alarms.clear(name(old)));});
  return Object.freeze({sync,wake});
 }
 root.Cor3DailyBackgroundFactory=Object.freeze({create});
 if((root.chrome||root.browser)?.alarms&&root.Cor3CenterBinding&&root.Cor3CenterStore)root.Cor3DailyBackground=create();
})(globalThis);

// Target only the original document, even across MV3 worker restarts.
(function(root){
 'use strict';
 function create({api=root.browser||root.chrome,binding=root.Cor3CenterBinding,now=Date.now}={}){
  const key=b=>'cor3MarketPulse:'+b.tabId+':'+b.documentId;
  let tail=Promise.resolve();
  const pending=new Set();
  function schedule(fn){tail=tail.then(fn).catch(()=>{});return tail;}
  binding.onBound(b=>schedule(async()=>{
   if(!binding.isCurrent(b)||await api.alarms.get(key(b)))return;
   if(binding.isCurrent(b))await api.alarms.create(key(b),{delayInMinutes:1,periodInMinutes:1});
  }));
  binding.onRevoke(old=>{if(old)return schedule(()=>api.alarms.clear(key(old)));});
  async function pulse({name}){
   const match=/^cor3MarketPulse:(\d+):([a-f0-9]{32})$/.exec(name);
   if(!match||pending.has(name))return;
   const id=Number(match[1]),documentId=match[2];
   pending.add(name);
   let timer;
   try{
    const tab=await api.tabs.get(id);
    const b=binding.snapshot();
    if((b&&key(b)!==name)||!/^https:\/\/(?:os\.)?cor3\.gg(?:\/|$)/i.test(tab.url||'')){
     await api.alarms.clear(name);return;
    }
    if(tab.frozen||tab.discarded||tab.status==='loading')return;
    if(b&&(!binding.isCurrent(b)||!root.Cor3Automation?.allowed()))return;
    const message=b?{type:'cor3-market-pulse',accountId:b.accountId,documentId,at:now()}:
     {type:'cor3-market-rebind',documentId,at:now()};
    const result=await Promise.race([api.tabs.sendMessage(id,message,{frameId:0}),
     new Promise(resolve=>{timer=setTimeout(resolve,10000);})]);
    if(result?.obsolete)await api.alarms.clear(name);
   }catch(error){
    if(/no tab with id|invalid tab id/i.test(error.message))await api.alarms.clear(name).catch(()=>{});
   }finally{clearTimeout(timer);pending.delete(name);}
  }
  api.alarms.onAlarm.addListener(pulse);
  return Object.freeze({pulse});
 }
 root.Cor3MarketPulseFactory=Object.freeze({create});
 if((root.browser||root.chrome)?.alarms?.get&&root.Cor3CenterBinding)root.Cor3MarketPulse=create();
})(globalThis);
