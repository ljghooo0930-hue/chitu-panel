// 赤兔 · 朝堂场面调度（1578，照施工图 1506 柱 2，只落程序骨架）。
// 场面只认四态：none / rest（全体休息）/ court（上朝）/ show（出场大戏）。
// - 同一时刻只一个场面；场面中再请别的场面 → 排队（同名不重复排），当前场面结束后依次开始。
// - 场面中新派遣（sendDuty）不执行，先扣下（hold），场面全部结束回到 none 时按原顺序补放（onRelease）。
// - 场面结束时通知 onExit（studio.js 在这里让离座的人沿现成 roleRoute 回位）。
// - 只管画面编排，不写任何账；真状态数据照常更新，不经这里。
// 具体的休息/上朝动画与素材不在本单。浏览器挂 window.courtScene，node 用 module.exports（单测）。
(function(root){
  const SCENES=Object.freeze(["none","rest","court","show"]);
  const DEFAULT_MS=Object.freeze({rest:60000,court:40000,show:30000});

  function createSceneDirector(options={}){
    const now=options.now || (()=>Date.now());
    const listeners={enter:[],exit:[],release:[]};
    const queue=[];          // 排队的场面请求 [{name,ms}]
    let held=[];             // 场面中扣下的派遣 [任意载荷]
    let current=null;        // {name,start,ms}

    function emit(type,payload){for(const fn of listeners[type])fn(payload);}
    function begin(request){
      current={name:request.name,start:now(),ms:request.ms};
      emit("enter",{name:current.name,ms:current.ms});
    }
    function state(){return current?current.name:"none";}

    // 请一个场面：started（立即开始）/ queued（排队）/ ignored（非法名、与当前同名、或已在队里）。
    function request(name,opts={}){
      if(!SCENES.includes(name) || name==="none")return "ignored";
      const ms=Number.isFinite(opts.ms) && opts.ms>0 ? opts.ms : DEFAULT_MS[name];
      if(!current){begin({name,ms});return "started";}
      if(current.name===name || queue.some(item=>item.name===name))return "ignored";
      queue.push({name,ms});
      return "queued";
    }

    // 结束当前场面：通知 exit；队里有下一个就接着开始，否则回到 none 并补放扣下的派遣。
    function end(){
      if(!current)return {ended:null,next:null,released:0};
      const ended=current.name;
      current=null;
      emit("exit",{name:ended});
      const next=queue.shift();
      if(next){begin(next);return {ended,next:next.name,released:0};}
      const release=held;
      held=[];
      for(const item of release)emit("release",item);
      return {ended,next:null,released:release.length};
    }

    // 每帧或定时调用：到时长自动结束。
    function tick(){
      if(current && now()-current.start>=current.ms)return end();
      return null;
    }

    // 派遣闸门：场面中扣下返回 false（调用方不执行）；none 时返回 true（照常执行）。
    function gate(payload){
      if(!current)return true;
      held.push(payload);
      return false;
    }

    function on(type,fn){if(listeners[type])listeners[type].push(fn);return ()=>{listeners[type]=listeners[type].filter(item=>item!==fn);};}
    function snapshot(){return {scene:state(),queued:queue.map(item=>item.name),held:held.length};}

    return {state,request,end,tick,gate,on,snapshot};
  }

  const api={SCENES,DEFAULT_MS,createSceneDirector};
  if(typeof module==="object" && module.exports)module.exports=api;
  else root.courtSceneDirector=api;
})(typeof window!=="undefined"?window:globalThis);
