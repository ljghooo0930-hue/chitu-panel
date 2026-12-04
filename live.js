// 赤兔 · 统一读数层。五页共用一个口径：在干、今天干成、卡住、警报（2 小时内）、台账四数、机房。
// 两路只读接口：/api/operations（岗位、会话、内存、门、等待、发布链）与 /api/workbench（派单、回音、槽位）。
// 缺源的数给 null（页面显示「暂无」），不拿 0 顶替；过期的数照显但逐条打 stale 标，
// 页面挂「数据过期」标记，不许吞掉显空冒充平安（2026-12-05 线7审计 S1 修复）。
(() => {
  const contract=window.chituContract;
  const MIN=60000, HOUR=60*MIN;
  const ALERT_WINDOW=2*HOUR;
  const fmt=new Intl.DateTimeFormat("sv-SE",{timeZone:"Asia/Shanghai",year:"numeric",month:"2-digit",day:"2-digit",
    hour:"2-digit",minute:"2-digit",second:"2-digit",hourCycle:"h23"});
  const parts=ms=>fmt.format(ms).split(" ");
  const clock=ms=>Number.isFinite(ms)?parts(ms)[1].slice(0,5):"—";
  function dayStart(ms){return Date.parse(parts(ms)[0]+"T00:00:00+08:00");}
  function span(ms){
    if(!Number.isFinite(ms) || ms<0) return "—";
    const m=Math.floor(ms/MIN);
    if(m<1) return "不到 1 分钟";
    if(m<60) return m+" 分钟";
    const h=Math.floor(m/60), r=m%60;
    return h+" 小时"+(r?" "+r+" 分":"");
  }
  function stamp(value){
    if(typeof value!=="string") return NaN;
    const mark=value.match(/\d{4}-\d{2}-\d{2}[ T]\d{2}:\d{2}(?::\d{2})?(?:\.\d+)?(?:Z|[+-]\d{2}:\d{2})?/);
    if(!mark) return NaN;
    const text=mark[0].replace(" ","T");
    return Date.parse(/(?:Z|[+-]\d{2}:\d{2})$/.test(text)?text:text+"+08:00");
  }
  const groupOf=new Map();
  for(const group of contract.groups){
    const count=group.liveNames?.length || group.rows.reduce((a,b)=>a+b,0);
    for(let i=0;i<count;i++) groupOf.set(group.liveNames?.[i] || group.names?.[i] || group.prefix+(i+1),{group,ordinal:i+1});
  }
  const teamName=group=>group ? (group.office || group.title) : "";
  function seatInfo(slot){
    const id=contract.seatFor(slot) || slot;
    const hit=groupOf.get(id);
    return {id,name:hit?contract.courtName(id) || id:id,group:hit?.group || null,ordinal:hit?.ordinal || null};
  }

  let operations=null, workbench=null, failedOps=false, failedBench=false, offset=0;
  const listeners=new Set();
  function health(group,now,at=group?.updatedAt){
    if(!group) return "缺源";
    if(group.state==="missing" || group.state==="invalid") return group.message || "数据读不到";
    if(failedOps || group.state==="stale" || now-Date.parse(at)>group.maxAge*1000) return "数据过期";
    return "";
  }

  function compute(){
    const now=Date.now()+offset;
    const sections=operations?.sections || {};
    const ok=key=>!health(sections[key],now);
    // 有数但过期 ≠ 没数（2026-12-05 线7审计 S1 修复）：过期节的数据照常进模型，
    // 逐条打 stale 标、节名进 staleSections，页面挂「数据过期」标记照显（同角柱
    // panel-features 口径）；只有真缺源（missing/invalid/无数据）才给 null 显示「暂无」，
    // 不许再把 22 条未结等待整批吞掉报假平安。
    const has=key=>{const g=sections[key];return Boolean(g) && g.data!==null && g.data!==undefined;};
    const staleOf=key=>has(key) && !ok(key);
    const benchOk=Boolean(workbench) && !failedBench;
    const sources=workbench?.sources || {};
    const srcOk=key=>benchOk && sources[key]?.state==="ok";

    // 在干：按活列。来源是派单台账「在办」＋回音表进度；槽位账在跑但台账没登记的，也列上，标「任务未登记」。
    const working=[];
    const seen=new Set();
    if(srcOk("ledger")){
      for(const row of workbench.running || []){
        const seat=seatInfo(row.slot);
        const started=stamp(row.echo?.started) || stamp(row.echo?.accepted) || stamp(row.echo?.dispatch);
        const progress=Array.isArray(row.echo?.progress)?row.echo.progress:null;
        working.push({key:row.id || row.name,seat:seat.id,who:seat.name,team:teamName(seat.group),groupTitle:seat.group?.title || "",
          job:row.name,progress,step:progress?"第 "+progress[0]+"/"+progress[1]+" 步":row.echo?.state || row.status || "进度未登记",
          since:started,ref:workbench.countAudits?.running || null});
        seen.add(seat.id);
      }
    }
    if(srcOk("slots")){
      for(const slot of workbench.slots || []){
        if(slot.tone!=="run") continue;
        const seat=seatInfo(slot.seat || slot.id);
        if(seen.has(seat.id)) continue;
        working.push({key:"slot:"+seat.id,seat:seat.id,who:seat.name,team:teamName(seat.group),groupTitle:seat.group?.title || "",
          job:slot.order || "任务未登记",progress:null,step:"进度未登记",since:NaN,ref:null});
      }
    }
    working.sort((a,b)=>(Number.isFinite(a.since)?a.since:Infinity)-(Number.isFinite(b.since)?b.since:Infinity));
    const workingKnown=srcOk("ledger") || srcOk("slots");

    // 警报与卡住。警报只挂 2 小时内的；超过 2 小时还没解决的挪进「卡住」，标卡了多久。
    const alerts=[], stuck=[];
    const place=(item)=>{ if(now-item.since>ALERT_WINDOW) stuck.push({...item,fromAlert:true}); else alerts.push(item); };
    if(has("sessions")) for(const row of sections.sessions.data || []){
      if(row.state==="dead") place({where:row.name+" 会话下线",who:"东京机房",since:Date.parse(row.updatedAt),level:null,ref:row.ref,kind:"session",stale:staleOf("sessions")});
    }
    const thresholds=operations?.memoryThresholdsMiB || [1536,800,400];
    const memory=has("memory") ? sections.memory.data : null;
    const memoryStale=memory ? staleOf("memory") || Boolean(health(sections.memory,now,memory.updatedAt)) : false;
    if(memory && memory.availableMiB<thresholds[0])
      alerts.push({where:"可用内存 "+Math.round(memory.availableMiB)+" MB",who:"东京机房",since:Date.parse(memory.updatedAt),level:null,ref:memory.ref,kind:"memory",stale:memoryStale});
    if(has("waiting")) for(const row of sections.waiting.data || []){
      if(row.resolved) continue;
      const due=Date.parse(row.dueAt);
      stuck.push({where:row.title,who:row.owner,since:Date.parse(row.since),level:row.exempt?"白名单":row.level===null?null:row.level,
        overdue:Number.isFinite(due) && due<=now,ref:row.ref,kind:"waiting",stale:staleOf("waiting")});
    }
    if(has("roles")) for(const row of sections.roles.data || []){
      if(row.state!=="blocked") continue;
      stuck.push({where:row.blocker || row.task || "原因未登记",who:row.name,since:Date.parse(row.activityAt),level:null,ref:row.ref,kind:"role",
        stale:staleOf("roles") || Boolean(health(sections.roles,now,row.updatedAt))});
    }
    if(srcOk("slots")) for(const slot of workbench.slots || []){
      if(slot.tone!=="wait") continue;
      const seat=seatInfo(slot.seat || slot.id);
      stuck.push({where:slot.order || "卡住",who:seat.name+(seat.group?" · "+teamName(seat.group):""),since:NaN,level:null,ref:null,kind:"seat"});
    }
    // 同一件事两处都登了（岗位卡住＋等待事件同名），只留一条。
    const unique=[];
    for(const item of stuck){
      if(unique.some(other=>other.where===item.where && (other.who===item.who || other.kind!==item.kind && item.kind==="role"))) continue;
      unique.push(item);
    }
    unique.sort((a,b)=>(Number.isFinite(a.since)?a.since:Infinity)-(Number.isFinite(b.since)?b.since:Infinity));
    alerts.sort((a,b)=>b.since-a.since);
    const stuckKnown=has("waiting") || has("roles");

    // 今天干成：发布链终验通过且 finalAt 在北京时间今天；跟昨天同时刻比。
    const today=dayStart(now);
    let doneToday=null, doneYesterday=null, yesterdayKnown=false;
    if(has("release")){
      const accepted=(sections.release.data || []).filter(row=>row.accepted && Number.isFinite(Date.parse(row.finalAt)));
      doneToday=accepted.filter(row=>Date.parse(row.finalAt)>=today && Date.parse(row.finalAt)<=now)
        .map(row=>({title:row.title,at:Date.parse(row.finalAt),ref:row.finalRef || row.ref}))
        .sort((a,b)=>a.at-b.at);
      const prior=accepted.filter(row=>Date.parse(row.finalAt)<today);
      yesterdayKnown=prior.length>0;
      doneYesterday=yesterdayKnown ? accepted.filter(row=>{const t=Date.parse(row.finalAt);return t>=today-86400000 && t<=now-86400000;}).length : null;
    }

    const sessions=has("sessions") ? sections.sessions.data : null;
    const gates=has("gates") ? sections.gates.data : null;
    const memoryTier=memory ? memory.availableMiB<thresholds[2]?"危急":memory.availableMiB<thresholds[1]?"严重":memory.availableMiB<thresholds[0]?"偏低":"" : null;
    const deadSessions=(sessions || []).filter(row=>row.state==="dead" && now-Date.parse(row.updatedAt)<=ALERT_WINDOW);
    const machine={sessions,alive:sessions?sessions.filter(row=>row.state==="alive").length:null,dead:deadSessions,
      memory,memoryTier,gates,thresholds,
      stale:{sessions:staleOf("sessions"),memory:memoryStale,gates:staleOf("gates")},
      abnormal:Boolean(memoryTier) || deadSessions.length>0 || !sessions || !memory || !gates};
    const gaps=["roles","sessions","memory","gates","waiting","release"].filter(key=>!ok(key));
    const sectionKeys=["roles","sessions","memory","gates","waiting","release"];
    const staleSections=sectionKeys.filter(staleOf);
    const sectionAt=Object.fromEntries(sectionKeys.filter(has).map(key=>[key,Date.parse(sections[key].updatedAt)]));
    const stamps=Object.values(sections).map(group=>Date.parse(group?.updatedAt)).filter(Number.isFinite);
    const model={now,demo:Boolean(operations?.demo || workbench?.demo),readAt:operations?Date.parse(operations.readAt):NaN,
      updatedAt:stamps.length?Math.min(...stamps):NaN,failed:failedOps || failedBench,gaps,staleSections,sectionAt,
      working:workingKnown?working:null,stuck:stuckKnown?unique:null,alerts,doneToday,doneYesterday,yesterdayKnown,
      ledger:benchOk?workbench.counts:null,ledgerAudits:workbench?.countAudits || {},ledgerRows:workbench||null,
      machine,today};
    return model;
  }

  function emit(){
    const model=compute();
    window.chituLiveModel=model;
    for(const fn of listeners) try{fn(model);}catch(error){console.error(error);}
    window.dispatchEvent(new CustomEvent("chitu:live",{detail:model}));
    // 朝堂（studio.js）照旧吃这两路事件，口径与原 panel.js / ops.js 一致。
    if(workbench && !failedBench){
      const s=workbench.sources;
      const receipt=value=>value && !["—","无","未记","未定"].includes(String(value).trim());
      window.dispatchEvent(new CustomEvent(contract.events.office,{detail:{
        slots:workbench.slots,unpaired:workbench.unpaired,source:s.slots,
        assignments:s.ledger.state==="ok"?workbench.pending:null,
        receipts:s.echo.state==="ok"?(workbench.deliveryReceipts || []).filter(row=>receipt(row.receipt)):null,
        running:s.ledger.state==="ok" && s.echo.state==="ok"?workbench.running:null}}));
    }
    if(operations){
      const now=model.now;
      const roles=operations.sections.roles;
      const wording={running:"在干活",idle:"闲着",blocked:"卡住",unknown:"未确认"};
      const rows=(roles?.data || []).map(row=>{
        const stale=health(roles,now,row.updatedAt);
        return {name:row.name,status:stale || wording[row.state],tone:stale?"unknown":({running:"run",idle:"idle",blocked:"wait"})[row.state] || "unknown",
          task:stale?"":row.blocker || row.task};
      });
      window.dispatchEvent(new CustomEvent(contract.events.officeRoles,{detail:rows}));
    }
  }

  async function load(path){
    const response=await fetch(path,{cache:"no-store",signal:AbortSignal.timeout(8000)});
    if(!response.ok) throw new Error(path);
    return response.json();
  }
  let delay=30;
  async function refresh(){
    const [ops,bench]=await Promise.allSettled([load("./api/operations"),load("./api/workbench")]);
    failedOps=ops.status!=="fulfilled";
    failedBench=bench.status!=="fulfilled";
    if(!failedOps){operations=ops.value;offset=Date.parse(operations.readAt)-Date.now();delay=operations.refreshSeconds || delay;}
    if(!failedBench) workbench=bench.value;
    emit();
    setTimeout(refresh,delay*1000);
  }
  window.chituLive={
    subscribe(fn){listeners.add(fn);if(window.chituLiveModel)fn(window.chituLiveModel);return()=>listeners.delete(fn);},
    span,clock,stamp,dayStart,teamName,seatInfo,
    now:()=>Date.now()+offset
  };
  refresh();
  // 每 30 秒按本地时钟重算一次时长类文字（卡了多久、已干多久），不重新读账。
  setInterval(()=>{ if(operations || workbench) { const model=compute(); window.chituLiveModel=model; for(const fn of listeners) try{fn(model);}catch{} } },30000);
})();
