// 首页：老板天天用的那一页。只回答三件事：在干什么、今天干成多少、卡在哪。
(() => {
  const L=window.chituLive;
  const $=sel=>document.querySelector(sel);
  const el=(tag,cls,text)=>{const n=document.createElement(tag);if(cls)n.className=cls;if(text!==undefined)n.textContent=text;return n;};
  const href=ref=>ref?.url ? (ref.url.startsWith("/")?"."+ref.url:ref.url) : null;
  function linked(tag,cls,ref){
    const url=href(ref);
    const node=el(url?"a":tag,cls);
    if(url){node.href=url;node.target="_blank";node.rel="noopener";node.title=ref.book+" · 第 "+ref.line+" 行";}
    return node;
  }
  const week=["日","一","二","三","四","五","六"];
  const dayText=now=>{
    const [y,m,d]=new Intl.DateTimeFormat("sv-SE",{timeZone:"Asia/Shanghai",year:"numeric",month:"2-digit",day:"2-digit"}).format(now).split("-");
    const w=new Date(Date.parse(y+"-"+m+"-"+d+"T12:00:00+08:00")).getUTCDay();
    return Number(m)+" 月 "+Number(d)+" 日 · 周"+week[w];
  };
  const records=$("[data-records]");
  let current=null;
  function openRecords(kind){
    if(!current) return;
    const titles={working:"在干 · 原始记录",done:"今天干成 · 原始记录",stuck:"卡住 · 原始记录"};
    $("[data-records-title]").textContent=titles[kind];
    const list=$("[data-records-list]");
    const items=kind==="working"?(current.working || []).map(w=>({text:w.who+"（"+(w.team || w.seat)+"）· "+w.job+" · "+w.step+" · 已干 "+L.span(current.now-w.since),ref:w.ref}))
      : kind==="done"?(current.doneToday || []).map(d=>({text:L.clock(d.at)+" · "+d.title,ref:d.ref}))
      : (current.stuck || []).map(s=>({text:s.where+" · "+s.who+" · "+(Number.isFinite(s.since)?"卡了 "+L.span(current.now-s.since):"时长未登记")+(s.level!==null && s.level!==undefined?" · "+s.level+(typeof s.level==="number"?" 级":""):""),ref:s.ref}));
    list.replaceChildren(...(items.length?items:[{text:"暂无记录"}]).map(item=>{
      const li=el("li");
      const a=linked("span","",item.ref);a.textContent=item.text+(item.ref?"":"（无原始记录指针）");
      li.append(a);return li;
    }));
    records.showModal?.();
  }
  document.querySelectorAll("[data-big]").forEach(button=>button.addEventListener("click",()=>openRecords(button.dataset.big)));
  $("[data-close]").addEventListener("click",()=>records.close());

  function bigs(m){
    const set=(kind,num,note,attrs={})=>{
      const card=$('[data-big="'+kind+'"]');
      card.querySelector("[data-num]").textContent=num;
      card.querySelector("[data-note]").textContent=note;
      for(const [k,v] of Object.entries(attrs)) card.toggleAttribute(k,v);
    };
    if(m.working){
      const lines=new Set(m.working.map(w=>w.groupTitle).filter(Boolean)).size;
      set("working",String(m.working.length),"件 · "+lines+" 队在跑");
    } else set("working","暂无","派单台账或槽位账读不到");
    if(m.doneToday){
      const diff=m.doneYesterday===null?null:m.doneToday.length-m.doneYesterday;
      set("done",String(m.doneToday.length),"件 · "+(diff===null?"昨天同时刻：发布链里没有昨天的记录":"比昨天同时刻 "+(diff>=0?"+":"−")+Math.abs(diff)));
    } else set("done","暂无","发布链读不到");
    if(m.stuck){
      const longest=m.stuck.find(s=>Number.isFinite(s.since));
      set("stuck",String(m.stuck.length),m.stuck.length?"件 · 最久 "+(longest?L.span(m.now-longest.since)+"（"+longest.who+"）":"时长未登记"):"件",{"data-calm":!m.stuck.length});
    } else set("stuck","暂无","等待登记与岗位台账读不到");
  }
  function ledger(m){
    const grid=$("[data-ledger-grid]");
    const c=m.ledger;
    const items=[["pending","待办"],["running","在办"],["alerts","近 24 小时超时报警"],["duplicates","重复待裁"]];
    grid.replaceChildren(...items.map(([key,label])=>{
      const node=linked("div","",m.ledgerAudits?.[key]);
      node.append(el("b","",c && c[key]!==null && c[key]!==undefined?String(c[key]):"暂无"),el("small","",label));
      return node;
    }));
    $("[data-ledger-hint]").textContent=c?"待办 "+(c.pending ?? "暂无")+" · 在办 "+(c.running ?? "暂无")+" · 近 24 小时超时报警 "+(c.alerts ?? "暂无")+" · 重复待裁 "+(c.duplicates ?? "暂无"):"台账读不到";
  }
  function workRow(m,w){
    const li=el("li","work-row");
    const left=linked("div","",w.ref);
    const who=el("div","who");who.append(el("strong","",w.who),el("span","",[w.seat!==w.who?w.seat:"",w.team].filter(Boolean).join(" · ")));
    left.append(who,el("span","job",w.job));
    const prog=el("div","progress");
    const bar=el("div","bar");const fill=el("i");
    fill.style.width=w.progress?Math.round(w.progress[0]/w.progress[1]*100)+"%":"0%";
    bar.append(fill);prog.append(bar,el("small","",w.step));
    li.append(left,prog,el("div","age",Number.isFinite(w.since)?L.span(m.now-w.since):"开工未登记"));
    return li;
  }
  function working(m){
    const list=$("[data-working]"), rest=$("[data-working-rest]"), more=$("[data-working-more]");
    if(!m.working){list.replaceChildren(Object.assign(el("p","empty","派单台账、槽位账都读不到，在干的活暂无"),{}));list.firstChild.setAttribute("data-bad","");more.hidden=true;return;}
    if(!m.working.length){list.replaceChildren(el("p","empty","眼下没有在干的活"));more.hidden=true;return;}
    // 按开工先后；版面放得下几行就展开几行（按实际行高量），其余收进「其余 N 件」。
    const panel=list.parentElement;
    list.replaceChildren(...m.working.map(w=>workRow(m,w)));
    more.hidden=true;
    const header=panel.querySelector("header");
    const avail=panel.clientHeight-header.offsetHeight-28;
    const rows=[...list.children];
    let fit=rows.length;
    const bottomOf=i=>rows[i].offsetTop+rows[i].offsetHeight-list.offsetTop;
    if(bottomOf(rows.length-1)>avail){
      const moreH=34;
      fit=rows.findIndex((_,i)=>bottomOf(i)>avail-moreH);
      fit=Math.max(3,fit);
    }
    const hidden=m.working.slice(fit);
    rows.slice(fit).forEach(row=>row.remove());
    more.hidden=!hidden.length;
    if(hidden.length){more.querySelector("summary").textContent="其余 "+hidden.length+" 件 ▾";rest.replaceChildren(...hidden.map(w=>workRow(m,w)));}
  }
  function stuck(m){
    const box=$("[data-stuck]");
    const alerts=$("[data-alerts]");
    alerts.hidden=!m.alerts.length;
    alerts.replaceChildren(...m.alerts.map(a=>{
      const node=linked("div","alert",a.ref);
      node.append(el("b","",a.where),el("span","","警报 · "+(Number.isFinite(a.since)?L.span(m.now-a.since)+"前":"")));
      return node;
    }));
    if(!m.stuck){box.replaceChildren(Object.assign(el("p","empty","等待登记、岗位台账读不到，卡住的事暂无")));box.firstChild.setAttribute("data-bad","");return;}
    if(!m.stuck.length){box.replaceChildren(el("p","empty","眼下没有卡住的事"));return;}
    box.replaceChildren(...m.stuck.map(s=>{
      const ms=m.now-s.since;
      const slip=linked("div","slip paper",s.ref);
      const dur=el("span","dur",Number.isFinite(ms)?L.span(ms):"时长未登记");
      if(ms>=30*60000) dur.setAttribute("data-hot","");
      if(ms>=2*3600000) slip.setAttribute("data-long","");
      const level=s.level===null||s.level===undefined?"":typeof s.level==="number"?" · "+s.level+" 级":" · "+s.level;
      slip.append(el("b","",s.where),dur,el("span","meta","等谁：" +s.who+level+(Number.isFinite(s.since)?" · 起卡 "+L.clock(s.since):"")+(s.fromAlert?" · 警报超过 2 小时转入":"")));
      return slip;
    }));
  }
  function timeline(m){
    const axis=$("[data-axis]");
    const note=$("[data-axis-note]");
    if(!m.doneToday){axis.replaceChildren(el("p","empty","发布链读不到，今天干成暂无"));note.textContent="";return;}
    const start=m.today, end=Math.max(m.now,start+3600000);
    const pos=t=>((t-start)/(end-start)*100).toFixed(2)+"%";
    const nodes=[el("div","rule")];
    const hours=Math.ceil((end-start)/3600000);
    const step=hours<=6?1:hours<=12?2:3;
    for(let h=0;h<=hours;h+=step){
      if((h*3600000)/(end-start)>.96 && h>0)continue; // 贴着右边的刻度不画，免得出框
      const t=el("span","tick",String(h).padStart(2,"0")+":00");t.style.left=pos(start+h*3600000);nodes.push(t);
    }
    const now=el("span","now");now.style.left=pos(m.now);now.title="此刻";nodes.push(now);
    m.doneToday.forEach((d,i)=>{
      const dot=linked("span","dot",d.ref);dot.style.left=pos(d.at);
      if(i%2)dot.setAttribute("data-low","");
      dot.append(el("span","",L.clock(d.at)+" "+d.title));
      dot.setAttribute("aria-label",L.clock(d.at)+" 终验通过："+d.title);
      nodes.push(dot);
    });
    axis.replaceChildren(...nodes);
    note.textContent="北京时间 0 点起 · 以终验通过为准"+(m.doneToday.length?"":" · 今天还没有");
  }
  function machine(m){
    const x=m.machine;
    const panel=$("[data-machine]");
    const line=$("[data-machine-line]");
    const parts=[];
    const dot=bad=>{const i=el("i");if(bad)i.setAttribute("data-bad","");return i;};
    line.replaceChildren();
    line.append(dot(!x.sessions || x.dead.length),x.sessions?"东京 "+x.alive+"/"+x.sessions.length+" 会话在线":"会话暂无",
      dot(!x.memory || x.memoryTier),x.memory?"可用内存 "+(x.memory.availableMiB/1024).toFixed(1)+" G":"内存暂无",
      dot(!x.gates),x.gates?"在跑检查门 "+x.gates.length+" 道":"检查门暂无");
    const alarm=Boolean(x.memoryTier) || x.dead.length>0;
    panel.toggleAttribute("data-alarm",alarm);
    const detail=$("[data-machine-detail]");
    detail.hidden=!x.abnormal;
    if(x.abnormal){
      const rows=[];
      if(x.memoryTier) rows.push(["可用内存"+x.memoryTier+" · "+Math.round(x.memory.availableMiB)+" MB（档位 "+x.thresholds.join(" / ")+" MB）",true]);
      for(const d of x.dead) rows.push([d.name+" 会话下线 · "+L.span(m.now-Date.parse(d.updatedAt))+"前",true]);
      if(!x.sessions) rows.push(["会话数据读不到",true]);
      if(!x.memory) rows.push(["内存量数读不到",true]);
      if(!x.gates) rows.push(["检查门登记读不到",true]);
      detail.replaceChildren(...rows.map(([text,bad])=>{const p=el("p","",text);if(bad)p.setAttribute("data-bad","");return p;}));
    }
  }
  L.subscribe(m=>{
    current=m;
    $("[data-today]").textContent=dayText(m.now);
    const up=$("[data-updated]");
    up.textContent=(m.failed?"接口暂时读不到 · 保留最后记录 · ":"")+(Number.isFinite(m.updatedAt)?L.clock(m.updatedAt)+" 更新":"更新时间未知")+(m.gaps.length?" · 部分缺源":"");
    up.toggleAttribute("data-bad",m.failed || m.gaps.length>0);
    bigs(m);ledger(m);working(m);stuck(m);timeline(m);machine(m);
    let mark=document.querySelector(".demo-mark");
    if(m.demo && !mark){mark=el("div","demo-mark","示例数据");document.body.append(mark);}
    if(!m.demo && mark) mark.remove();
  });
  addEventListener("resize",()=>{ if(current) working(current); });
})();
