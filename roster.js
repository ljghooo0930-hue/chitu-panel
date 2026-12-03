// 名册（原办公室总览，1019 第五节）：每队一块木牌——衙署名／英文原名／服饰口径（原文照留）；
// 席位只列在跑、卡住、下线的，每行「席位号 · 在干什么 · 多久」；空闲收成一行；点木牌跳到朝堂那一队、镜头拉近。
(() => {
  const L=window.chituLive, C=window.chituContract;
  const boards=document.querySelector("[data-boards]");
  const el=(tag,cls,text)=>{const n=document.createElement(tag);if(cls)n.className=cls;if(text!==undefined)n.textContent=text;return n;};
  const offline=document.documentElement.dataset.offlinePreview;
  function fit(node){
    // 标题单行：放不下就缩字，不换行。
    let size=30;
    node.style.fontSize=size+"px";
    while(node.scrollWidth>node.clientWidth && size>16){size-=1;node.style.fontSize=size+"px";}
  }
  function render(m){
    const up=document.querySelector("[data-updated]");
    up.textContent=(m.failed?"接口暂时读不到 · ":"")+(Number.isFinite(m.updatedAt)?L.clock(m.updatedAt)+" 更新":"更新时间未知");
    up.toggleAttribute("data-bad",m.failed);
    const slots=new Map((m.ledgerRows?.sources?.slots?.state==="ok" ? m.ledgerRows.slots : []).map(row=>[C.seatFor(row.seat || row.id) || row.seat,row]));
    const since=new Map((m.working || []).map(w=>[w.seat,w.since]));
    const known=m.ledgerRows?.sources?.slots?.state==="ok";
    boards.replaceChildren(...C.groups.map(group=>{
      const count=group.rows.reduce((a,b)=>a+b,0);
      const ids=group.liveNames?.length && !count ? group.liveNames : Array.from({length:count},(_,i)=>group.names?.[i] || group.prefix+(i+1));
      const card=el("a","board lacquer");
      card.href="./court"+(offline?".html":"")+"?team="+encodeURIComponent(group.title);
      card.setAttribute("aria-label",(group.office || group.title)+"，到朝堂看这一队");
      const title=el("div","board-title song gilt",group.office || group.title);
      const sub=el("div","board-sub",group.office ? group.engine : "衙署名待定（等分工）");
      if(!group.office) sub.setAttribute("data-pending","");
      const dress=el("div","board-dress",group.dress.slice(1).join(" · "));
      const list=el("ol","seat-rows");
      let idle=0, unknown=0;
      ids.forEach((id,i)=>{
        const row=slots.get(id);
        const tone=row?.tone;
        if(tone==="run" || tone==="wait" || tone==="late"){
          const li=el("li");li.dataset.tone=tone;
          const t=since.get(id);
          li.append(el("span","no",String(i+1).padStart(2,"0")),el("span","what",row.order || (tone==="late"?"会话已下线":"任务未登记")),
            el("span","long",Number.isFinite(t)?L.span(m.now-t):tone==="run"?"开工未登记":""));
          list.append(li);
        } else if(tone==="idle") idle++;
        else unknown++;
      });
      const rest=[idle?"空闲 "+idle+" 席":"",unknown?(known?"未确认 ":"状态暂无 ")+unknown+" 席":""].filter(Boolean).join(" · ");
      card.append(title,sub,dress,list);
      if(!count) card.append(el("p","idle-line","席位待定"+(list.children.length?"":" · 眼下没有在跑")));
      else if(rest) card.append(el("p","idle-line",rest));
      card.append(el("span","board-go","到朝堂看这一队 →"));
      requestAnimationFrame(()=>fit(title));
      return card;
    }));
    let mark=document.querySelector(".demo-mark");
    if(m.demo && !mark){mark=el("div","demo-mark","示例数据");document.body.append(mark);}
  }
  L.subscribe(render);
  addEventListener("resize",()=>document.querySelectorAll(".board-title").forEach(fit));
})();
