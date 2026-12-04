// 宫门（1008 第二节、1090 第 9 条）：0–1.2 秒宫门闭着、「我们上朝」由暗渐显；1.2–2.2 秒双门向内开、门缝透光；
// 2.2–2.8 秒镜头穿门推进，落到朝堂。点一下或按任意键立刻跳到第三格。减少动态效果时只做淡入淡出。开门声默认关。
(() => {
  const scene=document.querySelector("[data-scene]");
  const left=document.querySelector('[data-leaf="left"]'), right=document.querySelector('[data-leaf="right"]');
  const title=document.querySelector("[data-title]"), beyond=document.querySelector("[data-beyond]");
  const light=document.querySelector("[data-light]"), flash=document.querySelector("[data-flash]");
  const q=new URLSearchParams(location.search);
  const offline=document.documentElement.dataset.offlinePreview;
  const next="./court"+(offline?".html":"");
  const reduced=matchMedia("(prefers-reduced-motion: reduce)").matches;
  const DOOR={x:960,y:788};
  window.chituGate?.write();
  const ease=t=>t<.5?2*t*t:1-Math.pow(-2*t+2,2)/2;
  const seg=(t,a,b)=>Math.min(1,Math.max(0,(t-a)/(b-a)));
  function layout(push){
    const vw=innerWidth,vh=innerHeight;
    const fit=Math.max(vw/1920,vh/1080);
    const s=fit*push;
    const d0x=(vw-1920*fit)/2+DOOR.x*fit, d0y=(vh-1080*fit)/2+DOOR.y*fit;
    const k=(push-1)/2.4;
    const dx=d0x+(vw/2-d0x)*k, dy=d0y+(vh/2-d0y)*k;
    scene.style.transform="translate("+(dx-DOOR.x*s)+"px,"+(dy-DOOR.y*s)+"px) scale("+s+")";
  }
  function frame(t){
    if(reduced){
      title.style.opacity=String(seg(t,0,.8));
      flash.style.opacity=String(seg(t,1.6,2.8));
      layout(1);
      return;
    }
    const a=ease(seg(t,0,1.2)), b=ease(seg(t,1.2,2.2)), c=ease(seg(t,2.2,2.8));
    scene.style.filter="brightness("+(.45+.55*a+.25*c)+")";
    title.style.opacity=String(a*(1-c));
    title.style.transform="translateY("+(12*(1-a))+"px)";
    left.style.transform="rotateY("+(80*b)+"deg)";
    right.style.transform="rotateY("+(-80*b)+"deg)";
    left.style.filter=right.style.filter="brightness("+(1-.45*b)+")";
    light.style.opacity=String(Math.sin(Math.min(1,b*1.4)*Math.PI)*.9);
    light.style.width=(6+380*b)+"px";
    beyond.style.opacity=String(Math.min(1,b*1.3));
    layout(1+2.4*c);
    flash.style.opacity=String(Math.max(0,(c-.55)/.45)*.85);
  }
  const freeze=q.has("t") ? Number(q.get("t")) : null;
  if(freeze!==null){frame(freeze);addEventListener("resize",()=>frame(freeze));return;}
  let start=performance.now(), skipped=false, done=false;
  const soundOn=()=>{try{return localStorage.getItem("chitu.sound")==="on";}catch{return false;}};
  // 开门声上下文恢复兜底（全审线6问题 3/10，与朝堂共用上下文同根）：
  // creak 靠定时器触发、建上下文时没有用户手势，常态被浏览器挂起且
  // 无人恢复＝开关开着也无声。上下文留住复用，首次手势一到就 resume，
  // 已排程的门声随之补响。
  let gateCtx=null;
  function resumeGate(){
    if(gateCtx && gateCtx.state==="suspended"){try{const p=gateCtx.resume();if(p&&p.catch)p.catch(()=>{});}catch{}}
  }
  addEventListener("pointerdown",resumeGate);
  addEventListener("keydown",resumeGate);
  function creak(){
    // 低沉木门声：一段带通噪声＋一声闷响，音量很低。
    try{
      const ctx=gateCtx ||= new AudioContext(), t=ctx.currentTime+.02, len=1.1;
      if(ctx.state==="suspended"){const p=ctx.resume();if(p&&p.catch)p.catch(()=>{});}
      const buffer=ctx.createBuffer(1,ctx.sampleRate*len,ctx.sampleRate), data=buffer.getChannelData(0);
      for(let i=0;i<data.length;i++)data[i]=(Math.random()*2-1)*Math.pow(1-i/data.length,1.5);
      const src=ctx.createBufferSource();src.buffer=buffer;
      const band=ctx.createBiquadFilter();band.type="bandpass";band.frequency.setValueAtTime(220,t);band.frequency.linearRampToValueAtTime(140,t+len);band.Q.value=6;
      const g=ctx.createGain();g.gain.value=.18;src.connect(band).connect(g).connect(ctx.destination);src.start(t);
      const thud=ctx.createOscillator(),tg=ctx.createGain();thud.frequency.value=58;tg.gain.setValueAtTime(.25,t+.95);tg.gain.exponentialRampToValueAtTime(.0001,t+1.6);
      thud.connect(tg).connect(ctx.destination);thud.start(t+.9);thud.stop(t+1.7);
    }catch{}
  }
  if(soundOn())setTimeout(creak,1200);
  function skip(){ if(skipped || done)return; skipped=true; const now=performance.now(); if(now-start<2200)start=now-2200; }
  addEventListener("pointerdown",skip);
  addEventListener("keydown",skip);
  function tick(now){
    const t=(now-start)/1000;
    frame(Math.min(2.8,t));
    if(t>=2.8){
      done=true;
      if(!q.has("stay"))location.replace(next);
      return;
    }
    requestAnimationFrame(tick);
  }
  frame(0);
  requestAnimationFrame(tick);
  addEventListener("resize",()=>frame(Math.min(2.8,(performance.now()-start)/1000)));
})();
