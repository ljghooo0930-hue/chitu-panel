// 宫门触发规则（照 1008 写死）：
//   距上次打开满 4 小时，或当天第一次打开（北京时间 5 点为一天之始），才出宫门；其余直接进。
//   「上次打开」记在浏览器本地，每次进入或回到本标签页时更新。
// 出宫门 → 开门后进朝堂；不出宫门 → 直接进首页（1019）。
(() => {
  const KEY="chitu.lastOpen";
  const GAP=4*3600*1000;
  const read=()=>{try{const v=Number(localStorage.getItem(KEY));return Number.isFinite(v)&&v>0?v:null;}catch{return null;}};
  const write=(ms=Date.now())=>{try{localStorage.setItem(KEY,String(ms));}catch{}};
  // 北京时间的「今天 5 点」：今天 5 点之前打开，算前一天。
  function dayBoundary(now){
    const [date,time]=new Intl.DateTimeFormat("sv-SE",{timeZone:"Asia/Shanghai",year:"numeric",month:"2-digit",day:"2-digit",
      hour:"2-digit",minute:"2-digit",hourCycle:"h23"}).format(now).split(" ");
    const five=Date.parse(date+"T05:00:00+08:00");
    return Number(time.slice(0,2))<5 ? five-86400000 : five;
  }
  function shouldGate(now=Date.now(),last=read()){
    if(last===null) return true;
    if(now-last>=GAP) return true;
    return last<dayBoundary(now);
  }
  window.chituGate={KEY,GAP,read,write,shouldGate,dayBoundary};
  const role=document.currentScript?.dataset.gate;
  if(role==="entry"){
    const q=new URLSearchParams(location.search);
    if(q.has("gate") || (!q.has("nogate") && shouldGate())){
      location.replace("./gate"+(document.documentElement.dataset.offlinePreview?".html":""));
      return;
    }
  }
  if(role==="entry" || role==="visit"){
    write();
    document.addEventListener("visibilitychange",()=>{
      if(document.visibilityState!=="visible") return;
      // 首页标签页隔了 4 小时以上再切回来，算再次打开，照规则出宫门。
      if(role==="entry" && shouldGate()){ location.replace("./gate"+(document.documentElement.dataset.offlinePreview?".html":"")); return; }
      write();
    });
  }
})();
