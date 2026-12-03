import test from "node:test";
import assert from "node:assert/strict";
import contract from "./public/workbench-contract.js";
import {calibration} from "./court-motion-geometry.mjs";
import {createHallPatrol,roleRoute,roleTravel,createYorkieTrail,courierHandoff,sampleCourier,patrolFrontLimit} from "./court-duty-motion.mjs";
import {ZONE,zoneViolation,deskBoxes,courtSeats,createZoneAudit} from "./court-zones.mjs";

// 可复现的伪随机，让 10 分钟模拟每次跑出同一条线路。
function seeded(seed){let s=seed>>>0;return()=>((s=(s*1664525+1013904223)>>>0)/4294967296);}
const floorX=calibration.legacyFloorXScale;
const seats=courtSeats(contract.groups,floorX);
const desks=deskBoxes(seats,seat=>seat.group.depth<5?calibration.workstation.narrow:calibration.workstation.wide);
const posts=calibration.officerPosts;
const pilgrimsHome={x:-11.55,z:-3.35};
const salvageHome={x:-6.75,z:-3.26};

test("区域表：御座区、御台、侧台阶、中线台阶、红毯、龙案逐条判得出",()=>{
  assert.equal(zoneViolation("guard",0,-6.2),"进御座区");
  assert.equal(zoneViolation("escort",4,-5.2),"上御台");
  assert.equal(zoneViolation("emperor",0,-6.2),null);
  assert.equal(zoneViolation("attendant",.36,-3.95),null);
  assert.equal(zoneViolation("guard",5,-4.2),"走侧台阶");
  assert.equal(zoneViolation("minister",-5,-4.2),"走侧台阶");
  assert.equal(zoneViolation("minister",posts.minister.x,posts.minister.z),null,"宰相站位不挪");
  assert.equal(zoneViolation("discipline",posts.discipline.x,posts.discipline.z),null,"纪委站位不挪");
  assert.equal(zoneViolation("guard",1,-4.3),"上中线台阶");
  assert.equal(zoneViolation("courier",0,-4.3),null);
  assert.equal(zoneViolation("yorkie",0,0,{still:true}),"狗停在红毯上");
  assert.equal(zoneViolation("guard",0,0,{along:true}),"沿红毯走");
  assert.equal(zoneViolation("guard",0,ZONE.crossZ),null,"横穿可以");
  assert.equal(zoneViolation("courier",0,-5.3),"上御台");
});

// 1090 第 2 条验收：10 分钟模拟逐帧查越界，必须 0 次。
test("10 分钟模拟：所有人物、狗逐帧查脚点，越界 0 次",t=>{
  const random=seeded(20261203);
  const audit=createZoneAudit();
  const dt=1000/30, frames=10*60*30;
  const patrol=createHallPatrol(random);
  const yorkie=createYorkieTrail();
  const groups=contract.groups.map(group=>({...group,x:group.x*floorX}));
  // 在跑工位：每队都取到，外加云端 Work Buddy 的调度助理（它的横道会被小老婆队挡住，专门验绕行）。
  const working=seats.filter((seat,i)=>i%4===1 || seat.group.liveNames);
  const stops=[
    {id:"pilgrims",kind:"pilgrim",label:"取经团队",side:-1,inner:false,x:-9.55,z:-1.55,facing:"left"},
    {id:"historian",kind:"historian",label:"史官",side:-1,inner:true,x:posts.minister.x,z:-2.12,facing:"back"},
    ...working.filter(seat=>seat.z+1.32<=patrolFrontLimit-.12).map(seat=>({id:seat.name,kind:"worker",label:seat.name,
      side:Math.sign(seat.group.x),inner:Math.abs(seat.group.x)<8,x:seat.x,z:seat.z+1.32,facing:"back"}))
  ];
  // 人数按在跑线量变化：9 条（2 名）→ 14 条（3 名封顶按 2 名副手）→ 4 条（1 名），检查入场、出场动线也不越界。
  const schedule=[[0,9],[3*60*30,14],[6*60*30,4],[8*60*30,9]];
  const officers=[{id:"宰相",role:"minister",home:posts.minister,trip:null,next:2000},
    {id:"纪委",role:"discipline",home:posts.discipline,trip:null,next:9000},
    {id:"取经团队",role:"pilgrim",home:pilgrimsHome,trip:null,next:40000,kind:"pilgrim",target:{x:4.5,z:-3.54}},
    {id:"打捞队",role:"salvage",home:salvageHome,trip:null,next:70000,kind:"salvage",target:{x:3.75,z:-3.57}}];
  let courier=null, courierSeat=0, nextCourier=5000;
  let deliveries=0, trips=0;
  for(let f=0;f<frames;f++){
    const now=f*dt;
    for(const [at,count] of schedule) if(f===at) patrol.set(count,groups,stops);
    audit.frame();
    const frame=patrol.tick(dt);
    if(frame.visible) audit.check("锦衣卫","guard",frame.lead.x,frame.lead.z,{desks});
    frame.escorts.forEach((pose,i)=>audit.check("护卫"+(i+1),"escort",pose.x,pose.z,{desks}));
    const dog=yorkie.tick(frame.lead,frame.visible);
    if(dog) audit.check("约克夏","yorkie",dog.x,dog.z,{desks});
    for(const actor of officers){
      if(!actor.trip && now>=actor.next){
        const target=actor.target || (()=>{const seat=working[Math.floor(random()*working.length)];return {x:seat.x,z:seat.z+(actor.role==="minister"?1.48:1.25)};})();
        actor.trip={routes:roleRoute(actor.home,target,actor.kind || "officer"),start:now};
        trips++;
      }
      if(actor.trip){
        const pose=roleTravel(actor.trip.routes,(now-actor.trip.start)/1000);
        if(!pose){actor.trip=null;actor.next=now+(actor.kind?60000:12000+random()*9000);continue;}
        audit.check(actor.id,actor.role,pose.x,pose.z,{desks});
      }
    }
    if(!courier && now>=nextCourier){
      const seat=working[courierSeat++%working.length];
      courier={plan:courierHandoff(seat,undefined,desks),start:now,seat};
    }
    if(courier){
      const pose=sampleCourier(courier.plan,(now-courier.start)/1000);
      if(!pose){courier=null;nextCourier=now+4000;deliveries++;}
      else{
        const own=desks.filter(box=>box.name!=="工位桌 "+courier.seat.name);
        if(pose.worker) audit.check("交货人","courier",pose.worker.x,pose.worker.z,{desks:own});
        if(pose.attendant) audit.check("右侍从","attendant",pose.attendant.x,pose.attendant.z,{desks});
      }
    }
  }
  const report=audit.report();
  assert.equal(report.frames,frames);
  assert.ok(deliveries>=5,"交货演了 "+deliveries+" 趟");
  assert.ok(trips>=20,"出巡 "+trips+" 趟");
  t.diagnostic("模拟 "+frames/30+" 秒，"+report.frames+" 帧，交货 "+deliveries+" 趟，出巡 "+trips+" 趟，越界 "+report.violations+" 次");
  assert.equal(report.violations,0,JSON.stringify(report.samples.slice(0,8)));
});
