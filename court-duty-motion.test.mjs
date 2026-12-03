import test from "node:test";
import assert from "node:assert/strict";
import contract from "./public/workbench-contract.js";
import {patrolHeadcount,patrolItinerary,createHallPatrol,roleRoute,roleTravel,patrolFrontLimit,createYorkieTrail,yorkieScale,pilgrimGesture,createOfficeChatter,courierHandoff,sampleCourier,courierStops,seatErrandPlan,sampleSeatErrand,royalErrandPlan,sampleRoyalErrand,runnerPlan,sampleRunner,RUNNER_DOOR} from "./court-duty-motion.mjs";
import {ZONE,zoneViolation,deskBoxes,createZoneAudit} from "./court-zones.mjs";
import {calibration,deliveryRoutes} from "./court-motion-geometry.mjs";

test("按在跑线量计算 0、1、2、3 名锦衣卫",()=>{
  assert.deepEqual([0,1,5,6,12,13,52].map(patrolHeadcount),[0,1,1,2,2,3,3]);
});
// 1090 第 2 条：换边改走台阶前横道（z=-3.2），不再从御台上、龙案背后横穿（旧断言要求 z<龙案后沿，正是要删的错线）。
test("巡圈留在殿内，只在台阶前横道换边",()=>{
  const team=[{title:"东队",x:6,z:1},{title:"西队",x:-6,z:3}];
  const path=patrolItinerary(team);
  assert.deepEqual(path.filter(x=>x.name).map(x=>x.name),["东队","西队"]);
  assert.deepEqual(path[0].point,path.at(-1).point);
  assert.ok(path.every(({point})=>point.z<=patrolFrontLimit && Math.abs(point.x)<10));
  for(let i=1;i<path.length;i++){
    const prev=path[i-1].point, next=path[i].point;
    if(prev.x*next.x<0)assert.ok(prev.z===ZONE.crossZ && next.z===prev.z && Math.abs(prev.x)<3 && Math.abs(next.x)<3);
  }
});
test("增席要走入殿，减席要走出殿",()=>{
  const motion=createHallPatrol();
  const team=[{title:"东队",x:6,z:1}];
  motion.set(5,team);
  assert.equal(motion.tick(100).escorts.length,0);
  motion.set(13,team);
  const inFrame=motion.tick(40);
  assert.equal(inFrame.escorts.length,2);
  assert.ok(inFrame.escorts.every(x=>x.phase==="joining" && Math.abs(x.x)<10));
  for(let i=0;i<90;i++)motion.tick(100);
  motion.set(6,team);
  const exit=motion.tick(40);
  assert.equal(exit.escorts.filter(x=>x.phase==="leaving").length,1);
  for(let i=0;i<100;i++)motion.tick(100);
  assert.equal(motion.tick(30).escorts.length,1);
});
test("交货主线走红毯中轴，角色任务往返完整",()=>{
  const paths=deliveryRoutes(5,3);
  assert.ok(paths.out.points.slice(2).every(point=>point.x===0));
  assert.deepEqual(paths.out.points[0],paths.back.points.at(-1));
  const walk=roleRoute({x:3.7,z:-4.6},{x:8.2,z:3.9});
  assert.equal(roleTravel(walk,walk.out.length/1.03+.25).phase,"report");
  assert.equal(roleTravel(walk,1000),null);
});

test("所有编制队区均划入巡圈，包括按状态出现的 Work Buddy",()=>{
  const groups=contract.groups.map(group=>({...group,x:group.x*calibration.legacyFloorXScale}));
  const stops=patrolItinerary(groups).filter(item=>item.name);
  assert.equal(stops.length,9);
  assert.deepEqual(new Set(stops.map(item=>item.name)),new Set(groups.map(group=>group.title)));
});

test("约克夏沿主将的实际行路过弯，到点随停",()=>{
  const following=createYorkieTrail(2.5);
  assert.equal(yorkieScale,10/3);
  assert.equal(following.tick({x:0,z:0},false),null);
  const lead=(x,z,moving=true)=>following.tick({x,z,moving},true);
  assert.equal(lead(5,0).x,7.5);
  assert.equal(lead(3,0).x,5.5);
  assert.equal(lead(1,0).x,3.5);
  const corner=lead(1,-1);
  assert.equal(corner.z,0);
  assert.equal(corner.x,2);
  const after=lead(1,-2);
  assert.equal(after.x,1);
  assert.ok(Math.abs(after.z+1/3)<1e-9);
  const rest=lead(1,-2,false);
  assert.equal(rest.moving,false);
  assert.equal(rest.x,after.x);
  assert.equal(rest.z,after.z);
});

test("取经团队各自独立播放动作，查阅受任务状态控制",()=>{
  for(const [index,expected] of [[0,"转身听议"],[1,"抠鼻孔"],[2,"捻念珠"],[3,"挠耳四顾"]]){
    const actions=Array.from({length:160},(_,i)=>pilgrimGesture(index,1+i*200,false).action);
    assert.ok(actions.includes(expected));
    assert.ok(!actions.includes("查阅"));
  }
  const idle=Array.from({length:120},(_,i)=>pilgrimGesture(1,1+i*200,false).action);
  assert.ok(idle.includes("拍肚子"));
  assert.ok(Array.from({length:120},(_,i)=>pilgrimGesture(1,1+i*200,true).action).includes("查阅"));
});

const chats=[
  {id:"pilgrims",kind:"pilgrim",side:-1,inner:false,x:-15.25,z:6.64,facing:"right"},
  {id:"historian",kind:"historian",side:-1,inner:true,x:-3.65,z:-2.12,facing:"back"},
  {id:"work4",kind:"worker",side:-1,inner:false,x:-12.88,z:1.0,facing:"back"},
  {id:"CO#2",kind:"worker",side:1,inner:true,x:5.3,z:1.3,facing:"back"}
];

test("同一批站点可走出不同巡查顺序，交谈支路出入同一条过道",()=>{
  const a=patrolItinerary([], {stops:chats,random:()=>.16});
  const b=patrolItinerary([], {stops:chats,random:()=>.81});
  const targets=path=>path.flatMap(step=>step.chat?[step.chat.id]:[]);
  assert.notDeepEqual(targets(a),targets(b));
  assert.ok(targets(a).includes("pilgrims") && targets(b).includes("historian"));
  for(const path of [a,b]){
    assert.equal(new Set(targets(path)).size,targets(path).length);
    for(const [i,item] of path.entries()){
      const prev=path[i-1];
      if(prev?.point.x*item.point.x<0)assert.ok(item.point.z===ZONE.crossZ && prev.point.z===ZONE.crossZ);
      if(item.chat){
        assert.deepEqual(path[i+1].point,prev.point);
        assert.ok(item.chat.dwell>=3 && item.chat.dwell<=5.6);
      }
    }
  }
});

test("锦衣卫实际停下后才交谈，空闲工位不会显示正在交谈",()=>{
  const motion=createHallPatrol(()=>.16);
  motion.set(4,[],chats);
  let seen=new Set(),steps=0;
  while(steps++<1800){
    const frame=motion.tick(100);
    if(!frame.chat)continue;
    seen.add(frame.chat.id);
    assert.equal(frame.lead.moving,false);
    assert.equal(frame.lead.direction,frame.chat.facing);
    if(frame.chat.kind==="worker"){
      motion.set(3,[],chats.filter(chat=>chat.kind!=="worker"));
      assert.equal(motion.tick(50).chat,null);
      break;
    }
  }
  assert.ok(seen.has("work4"));
  assert.ok(seen.has("historian"));
});

test("吐槽按席位随机计时，只会来自在办工位并且有安静间隔",()=>{
  const chatter=createOfficeChatter(()=>.35);
  const seats=Array.from({length:9},(_,i)=>({id:String(i),job:"工作"+i}));
  assert.deepEqual(chatter.tick(0,seats),[]);
  assert.deepEqual(chatter.tick(59999,seats),[]);
  const first=chatter.tick(144000,seats);
  assert.equal(first.length,1);
  assert.deepEqual(chatter.tick(145000,seats),first);
  const others=seats.filter(seat=>seat.id!==first[0].id);
  const second=chatter.tick(148100,others);
  assert.equal(second.length,1);
  assert.notEqual(second[0].id,first[0].id);
  assert.deepEqual(chatter.tick(151000,[]),[]);
});

// 1090 第 10 条：奏折不许飞，交货人捧着奏折沿红毯走到台阶口，侍从接过、转呈龙案（替换原「丞相走到工位接件」）。
test("交货人捧折沿红毯走到台阶口，侍从下台阶接过、转呈龙案",()=>{
  const seat={x:8,z:2,group:{x:6}};
  const plan=courierHandoff(seat);
  const start=sampleCourier(plan,.2);
  assert.equal(start.phase,"起身");
  assert.ok(start.worker.stance>.62 && start.worker.stance<1 && start.worker.carrying);
  const carpet=plan.going.points.slice(2);
  assert.ok(carpet.every(point=>point.x===courierStops.foot.x),"上了红毯就沿中线走");
  const meet=sampleCourier(plan,plan.meet+.3);
  assert.equal(meet.phase,"台阶口交接");
  assert.deepEqual([meet.worker.x,meet.worker.z],[courierStops.foot.x,courierStops.foot.z]);
  assert.equal(meet.attendant.walking,false);
  assert.ok(meet.attendant.z<ZONE.stairFoot && meet.attendant.z>ZONE.daisFront,"侍从站在台阶上");
  assert.equal(sampleCourier(plan,plan.handed+.2).attendant.holding,true);
  const present=sampleCourier(plan,plan.presentAt+.2);
  assert.equal(present.phase,"朱批");
  assert.equal(present.onDesk,true);
  for(let t=0;t<plan.total;t+=.05){
    const frame=sampleCourier(plan,t);
    if(frame.worker)assert.equal(zoneViolation("courier",frame.worker.x,frame.worker.z),null,"交货人 t="+t);
    if(frame.attendant)assert.equal(zoneViolation("attendant",frame.attendant.x,frame.attendant.z),null,"侍从 t="+t);
  }
  assert.equal(sampleCourier(plan,plan.total),null);
});

test("第二批·工位办差：去程捧卷、案前停留、回程空手，终点回到桌前",()=>{
  const seat={x:-6,z:2};
  const plan=seatErrandPlan(seat,{x:-3.65,z:-3.47});
  assert.ok(plan.total>plan.out && plan.out>0);
  const start=sampleSeatErrand(plan,0.01);
  assert.equal(start.phase,"out");
  const dwell=sampleSeatErrand(plan,plan.out+0.2);
  assert.equal(dwell.phase,"dwell");
  assert.equal(dwell.pose.carrying,true);
  assert.deepEqual({x:dwell.pose.x,z:dwell.pose.z},{x:-3.65,z:-3.47});
  const back=sampleSeatErrand(plan,plan.out+plan.dwell+0.2);
  assert.equal(back.phase,"back");
  assert.equal(back.pose.carrying,false);
  assert.equal(sampleSeatErrand(plan,plan.total+1),null);
});

test("第二批·工位办差 aisle 路不穿海瑞案（案占地 x 3.0..4.3, z -3.22..-2.9）",()=>{
  const plan=seatErrandPlan({x:9,z:3},{x:3.65,z:-2.55},{via:"aisle"});
  const pts=plan.routes.out.points;
  for(let i=1;i<pts.length;i++){
    const a=pts[i-1],b=pts[i],n=Math.max(2,Math.ceil(Math.hypot(b.x-a.x,b.z-a.z)/.05));
    for(let k=0;k<=n;k++){
      const x=a.x+(b.x-a.x)*k/n, z=a.z+(b.z-a.z)*k/n;
      assert.ok(!(x>3.0 && x<4.3 && z>-3.22 && z<-2.9),`穿案 ${x},${z}`);
    }
  }
});

test("第二批·皇帝走位：经中线台阶逐级下到台阶脚，再到桌前，说完原路回",()=>{
  const plan=royalErrandPlan({x:-6,z:3.3});
  const onStair=plan.out.points.filter(p=>Math.abs(p.x)===1.3).map(p=>p.z);
  for(const z of [-4.84,-4.57,-4.31,-4.04,-3.79])assert.ok(onStair.includes(z),`缺台阶 ${z}`);
  assert.deepEqual(plan.out.points[0],{x:0,z:-6.39});
  assert.deepEqual(plan.out.points.at(-1),{x:-6,z:3.3});
  const mid=sampleRoyalErrand(plan,0.5);
  assert.equal(mid.phase,"out");
  const speak=sampleRoyalErrand(plan,plan.out.length/1.0+0.3,{speed:1.0});
  assert.equal(speak.phase,"speak");
  assert.equal(sampleRoyalErrand(plan,999),null);
  // 全程不违规（皇帝走中线台阶、横道、过道）
  let t=0; const audit=createZoneAudit();
  while(true){const s=sampleRoyalErrand(plan,t); if(!s)break; audit.check("皇帝","emperor",s.pose.x,s.pose.z,{desks:deskBoxes([{name:"t",x:-6,z:2.65}])}); t+=0.2;}
  assert.equal(audit.report().violations,0,JSON.stringify(audit.report().samples));
});

test("第二批·跑腿：从殿门出发到桌前递信再回殿门",()=>{
  const plan=runnerPlan({x:5,z:2});
  assert.deepEqual(plan.out.points[0],{x:0,z:8.6});
  assert.deepEqual(plan.out.points.at(-1),{x:5,z:3.27});
  const s=sampleRunner(plan,0.3);
  assert.equal(s.phase,"out");
  assert.equal(s.pose.carrying,true);
  const d=sampleRunner(plan,plan.out.length/2.3+0.2);
  assert.equal(d.phase,"deliver");
  assert.equal(sampleRunner(plan,999),null);
});
