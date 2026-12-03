// 1578 场面调度骨架单测。跑法：node --test tests/scene-director.test.cjs
const test=require("node:test");
const assert=require("node:assert/strict");
const fs=require("node:fs");
const path=require("node:path");
const {createSceneDirector,SCENES,DEFAULT_MS}=require("../scene-director.js");

function clock(){let t=0;return {now:()=>t,go:ms=>{t+=ms;}};}

test("只认四态；none 与非法名不受理",()=>{
  assert.deepEqual(SCENES,["none","rest","court","show"]);
  const d=createSceneDirector();
  assert.equal(d.state(),"none");
  assert.equal(d.request("none"),"ignored");
  assert.equal(d.request("dance"),"ignored");
  assert.equal(d.state(),"none");
});

test("同一时刻只一个场面；后到的排队，同名不重复排，结束后依次开始",()=>{
  const d=createSceneDirector();
  const seen=[];
  d.on("enter",e=>seen.push("enter:"+e.name));
  d.on("exit",e=>seen.push("exit:"+e.name));
  assert.equal(d.request("rest"),"started");
  assert.equal(d.request("rest"),"ignored");
  assert.equal(d.request("court"),"queued");
  assert.equal(d.request("court"),"ignored");
  assert.equal(d.request("show"),"queued");
  assert.deepEqual(d.snapshot(),{scene:"rest",queued:["court","show"],held:0});
  assert.deepEqual(d.end(),{ended:"rest",next:"court",released:0});
  assert.deepEqual(d.end(),{ended:"court",next:"show",released:0});
  assert.deepEqual(d.end(),{ended:"show",next:null,released:0});
  assert.equal(d.state(),"none");
  assert.deepEqual(seen,["enter:rest","exit:rest","enter:court","exit:court","enter:show","exit:show"]);
  assert.deepEqual(d.end(),{ended:null,next:null,released:0});
});

test("场面中派遣被扣下；全部场面结束回到 none 才按原顺序补放",()=>{
  const d=createSceneDirector();
  const released=[];
  d.on("release",item=>released.push(item));
  assert.equal(d.gate("a"),true,"none 时照常放行");
  d.request("rest");d.request("court");
  assert.equal(d.gate("b"),false);
  assert.equal(d.gate("c"),false);
  d.end();
  assert.deepEqual(released,[],"转到下一个场面时不补放");
  assert.equal(d.gate("d"),false);
  assert.equal(d.end().released,3);
  assert.deepEqual(released,["b","c","d"]);
  assert.equal(d.snapshot().held,0);
});

test("到时长自动结束（tick）；可自定时长，默认按场面",()=>{
  const c=clock();
  const d=createSceneDirector({now:c.now});
  d.request("court");
  c.go(DEFAULT_MS.court-1);
  assert.equal(d.tick(),null);
  c.go(1);
  assert.equal(d.tick().ended,"court");
  d.request("show",{ms:1000});
  c.go(999);assert.equal(d.state(),"show");d.tick();assert.equal(d.state(),"show");
  c.go(1);d.tick();assert.equal(d.state(),"none");
});

test("exit 先于下一个场面的 enter：退出回调里派遣不被扣（回位能走）",()=>{
  const d=createSceneDirector();
  const log=[];
  d.on("exit",()=>log.push(d.gate("home")?"home-ran":"home-held"));
  d.request("rest");d.request("court");
  d.end();
  assert.deepEqual(log,["home-ran"]);
});

// 用 studio.js 里真实的 sendDuty/moveDuty/resumeDuty 源码（原样截出）跑一遍接线。
function studioDuty(director){
  const src=fs.readFileSync(path.join(__dirname,"..","studio.js"),"utf8");
  const from=src.indexOf("  function sendDuty(");
  const to=src.indexOf("  let deliveriesReady");
  assert.ok(from>0 && to>from,"studio.js 里找得到 sendDuty…resumeDuty");
  const routes=[];
  const env={roleMoves:new Map(),dutyQueue:new Map(),routes,
    roleRoute:(actor,target,kind)=>{routes.push([actor.name,target.x,kind]);return [actor.name,target.x];},
    roleTravel:()=>null,performance:{now:()=>0}};
  const make=new Function("sceneDirector","roleMoves","dutyQueue","roleRoute","roleTravel","performance",
    src.slice(from,to)+"\nreturn {sendDuty,moveDuty,resumeDuty};");
  return {...make(director,env.roleMoves,env.dutyQueue,env.roleRoute,env.roleTravel,env.performance),...env};
}

test("studio.js 接线：场面中 sendDuty 不动人，结束后补放成真走位",()=>{
  const d=createSceneDirector();
  const s=studioDuty(d);
  d.on("release",item=>s.sendDuty(item.actor,item.target,item.kind,item.urgent));
  s.sendDuty({name:"宰相"},{x:1},"officer",true);
  assert.equal(s.routes.length,1,"none 时照常出发");
  s.roleMoves.clear();
  d.request("court");
  s.sendDuty({name:"锦衣卫"},{x:2},"officer",true);
  s.sendDuty({name:"纪委"},{x:3});
  assert.equal(s.routes.length,1,"场面中不出发");
  assert.equal(s.roleMoves.size,0);
  d.end();
  assert.deepEqual(s.routes.slice(1),[["锦衣卫",2,"officer"],["纪委",3,"officer"]]);
});

test("studio.js 接线：没有调度器（脚本没加载）时行为与原来一致",()=>{
  const s=studioDuty(null);
  s.sendDuty({name:"宰相"},{x:1});
  s.sendDuty({name:"宰相"},{x:2},"officer",true);
  assert.equal(s.routes.length,1);
  assert.equal(s.dutyQueue.get("宰相").length,1);
});

test("页面先加载 scene-director.js 再加载 studio.js；studio.js 建调度器并挂 window.courtScene",()=>{
  for(const page of ["court.html","screen.html"]){
    const html=fs.readFileSync(path.join(__dirname,"..",page),"utf8");
    const a=html.indexOf("./scene-director.js?v="),b=html.indexOf("./studio.js?v=");
    assert.ok(a>0 && b>a,page);
  }
  const src=fs.readFileSync(path.join(__dirname,"..","studio.js"),"utf8");
  assert.match(src,/window\.courtSceneDirector\?\.createSceneDirector\(\)/);
  assert.match(src,/window\.courtScene=sceneDirector;/);
});
