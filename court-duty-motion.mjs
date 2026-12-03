import {route,walk,stance,calibration} from "./court-motion-geometry.mjs";
import {ZONE} from "./court-zones.mjs";

export const patrolHeadcount=active=>active<1?0:active<=5?1:active<=12?2:3;
const P=(x,z)=>({x,z});
const q=(a,b,t)=>a+(b-a)*t;
const cap=(x,min,max)=>Math.max(min,Math.min(max,x));
const middleAisles=Object.freeze({"-1":-9.35,"1":8.68});
const middleAisle=side=>middleAisles[side];
const innerX=2.58;
export const patrolFrontLimit=7.42;
const lower=patrolFrontLimit;
const upper=-3.55;          // 台阶脚前面那条地面横道（侧台阶以下，不上台阶）
const crossZ=ZONE.crossZ;   // 换边只在这里横穿红毯（台阶前横道 z≥-3.2，1008/1012）
const gateZ=-3.35;
const patrolGate=P(middleAisle(1),gateZ);
const speed=1.05;
// 护卫出入场点：左右两侧过道各一处（台阶脚前地面）。减员时走最近的一侧出殿，不必绕到另一侧。
const muster=(index,side=1)=>P(middleAisle(side)+side*index*.46,gateZ+.24);
const nearestMuster=(index,from)=>muster(index,Math.sign(from.x)||1);
const withHeading=(pose,direction="right")=>({...pose,direction:pose.direction || direction,moving:pose.walking});
// 两点之间的巡逻连线。同侧走过道；换边先到本侧内过道，只在台阶前横道（z=crossZ）横穿红毯，
// 不上台阶、不上御台、不从龙案背后过（旧线走 z=-5.87 从龙椅前横穿，1019 实拍坐实，已删）。
function connectPatrol(from,to){
  const sideOf=point=>Math.sign(point.x) || 1;
  const side=sideOf(from),nextSide=sideOf(to);
  const aisle=point=>Math.abs(point.x)<5 ? sideOf(point)*innerX : middleAisle(sideOf(point));
  const lane=aisle(from),nextLane=aisle(to);
  if(side===nextSide){
    if(lane===nextLane) return [P(lane,from.z),P(nextLane,to.z),P(to.x,to.z)];
    // 同侧换过道：前面绕（z=lower）或台阶脚横道（z=upper）都是地面，取近的一条。
    const viaLower=[P(lane,from.z),P(lane,lower),P(nextLane,lower),P(nextLane,to.z),P(to.x,to.z)];
    const viaUpper=[P(lane,from.z),P(lane,upper),P(nextLane,upper),P(nextLane,to.z),P(to.x,to.z)];
    const length=points=>points.slice(1).reduce((sum,p,i)=>sum+Math.hypot(p.x-points[i].x,p.z-points[i].z),0);
    return length(viaUpper)<length(viaLower)?viaUpper:viaLower;
  }
  const paths=[P(lane,from.z)];
  if(lane!==side*innerX)paths.push(P(lane,upper),P(side*innerX,upper));
  paths.push(P(side*innerX,crossZ),P(nextSide*innerX,crossZ));
  if(nextLane!==nextSide*innerX)paths.push(P(nextSide*innerX,upper),P(nextLane,upper));
  paths.push(P(nextLane,to.z),P(to.x,to.z));
  return paths;
}
function pick(items,random){
  return items.length ? items[Math.floor(random()*items.length)] : null;
}

function chooseConversations(stops,random){
  const people=stops.filter(stop=>stop.kind!=="worker");
  const workers=stops.filter(stop=>stop.kind==="worker");
  const guest=pick(people,random);
  const coworker=pick(workers,random);
  const bonus=random()<.38 ? pick(people.filter(stop=>stop!==guest),random) : null;
  return [guest,coworker,bonus].filter(Boolean).map(stop=>({...stop,dwell:3+random()*2.6}));
}

export function patrolItinerary(groups,options){
  const stations=groups.map(group=>({
    side:Math.sign(group.x),inner:Math.abs(group.x)<8,
    z:cap(group.z+.67,upper+.3,lower-.5),name:group.title
  }));
  const at=(x,z,name)=>({point:P(x,z),name});
  const random=options?.random;
  const conversations=random ? chooseConversations(options.stops || [],random) : [];
  const sideStops=(sign,inner)=>{
    const x=inner?sign*innerX:middleAisle(sign);
    const waypoints=stations.filter(item=>item.side===sign && item.inner===inner)
      .map(item=>({z:item.z,steps:[at(x,item.z,item.name)]}));
    for(const stop of conversations.filter(item=>item.side===sign && item.inner===inner)){
      const entry=at(x,stop.z);
      const chat={point:P(stop.x,stop.z),chat:stop};
      waypoints.push({z:stop.z,steps:[entry,chat,entry]});
    }
    return waypoints.sort((a,b)=>a.z-b.z);
  };
  const side=(sign,reverse)=>{
    const outer=at(middleAisle(sign),lower),inner=at(sign*innerX,lower);
    const topOuter=at(middleAisle(sign),upper),topInner=at(sign*innerX,upper);
    const outerStops=sideStops(sign,false),innerStops=sideStops(sign,true);
    return reverse ? [inner,...innerStops.reverse().flatMap(item=>item.steps),topInner,topOuter,
      ...outerStops.flatMap(item=>item.steps),outer] : [outer,...outerStops.reverse().flatMap(item=>item.steps),
      topOuter,topInner,...innerStops.flatMap(item=>item.steps),inner];
  };
  const first=random && random()<.5 ? -1 : 1;
  const sides=[side(first,random?random()<.5:false),side(-first,random?random()<.5:false)];
  const home=at(patrolGate.x,patrolGate.z);
  const bridge=(a,b)=>connectPatrol(a.point,b.point).slice(0,-1).map(point=>({point}));
  return [home,...bridge(home,sides[0][0]),...sides[0],...bridge(sides[0].at(-1),sides[1][0]),
    ...sides[1],...bridge(sides[1].at(-1),home),home];
}

function itinerary(origin,groups,stops,random){
  let from=origin,time=0;
  const segments=[];
  for(const {point,name,chat} of patrolItinerary(groups,{stops,random})){
    const track=route([from,point]);
    if(track.length>0 || name || chat){
      const duration=track.length/speed;
      const dwell=chat?.dwell ?? (name?1.1:0);
      const direction=point.x===from.x ? point.z<from.z?"back":"front" : point.x<from.x?"left":"right";
      segments.push({track,start:time,duration,end:time+duration+dwell,name,chat,direction});
      time=segments.at(-1).end;
    }
    from=point;
  }
  return {segments,time};
}
function poseAt(plan,time){
  const span=plan.segments.find(part=>time<part.end) || plan.segments.at(-1);
  const progress=time-span.start;
  const stopped=progress>=span.duration;
  const pose=withHeading(walk(span.track,progress,span.duration,"guard"),stopped?span.chat?.facing || span.direction:span.direction);
  return {...pose,station:stopped?span.name || null:null,chat:stopped?span.chat || null:null};
}
// 护卫踩着主将的脚印跟：沿主将走过的路落后 FOOTSTEP[i] 米，单列，不插值抄近路（1008 第四节）。
const FOOTSTEP=[0,.95,1.75];
function createFootprints(){
  const history=[];
  let meters=0;
  return {
    reset(){history.length=0;meters=0;},
    add(point){
      const last=history.at(-1);
      if(!last){history.push({x:point.x,z:point.z,m:0});return;}
      const d=Math.hypot(point.x-last.x,(point.z-last.z)/(2/3));
      if(d<1e-4)return;
      meters+=d;
      history.push({x:point.x,z:point.z,m:meters});
      while(history.length>2 && history[1].m<meters-80)history.shift();
    },
    get meters(){return meters;},
    at(gap){return this.atMeters(meters-gap);},
    atMeters(target){
      if(!history.length)return null;
      if(target<=history[0].m)return {...history[0],dx:0,dz:0,short:true};
      let i=history.findIndex(item=>item.m>=target);
      if(i<1)i=history.length-1;
      const a=history[i-1],b=history[i];
      const t=b.m>a.m?(target-a.m)/(b.m-a.m):1;
      return {x:q(a.x,b.x,t),z:q(a.z,b.z,t),dx:b.x-a.x,dz:b.z-a.z,short:false};
    }
  };
}
const facing=(dx,dz,fallback)=>Math.abs(dx)<1e-6 && Math.abs(dz)<1e-6 ? fallback :
  Math.abs(dz)/(2/3)>=Math.abs(dx) ? (dz>=0?"front":"back") : (dx>=0?"right":"left");
export function createHallPatrol(random=Math.random){
  let count=0,elapsed=0,plan=null,nextGroups=[],nextStops=[];
  let lead=withHeading(stance(patrolGate));
  const prints=createFootprints();
  const members=[1,2].map(index=>({index,pose:withHeading(stance(muster(index))),want:false,phase:"away",start:0}));
  function change(member,phase,target){
    member.phase=phase;
    member.start=elapsed;
    const origin=member.pose;
    const routeTarget=P(target.x,Math.min(target.z,lower));
    const steps=[origin,...connectPatrol(origin,routeTarget)];
    member.track=route(steps);
    member.duration=Math.max(.25,member.track.length/1.40);
  }
  return {
    set(active,teams,stops=[]){
      count=patrolHeadcount(active);
      nextGroups=teams;
      nextStops=stops;
      if(!plan && count>0){plan=itinerary(lead,nextGroups,nextStops,random);elapsed=0;}
    },
    tick(delta){
      const dt=cap(delta,0,110)/1000;
      elapsed+=dt;
      const visible=Boolean(plan);
      if(plan){
        const time=Math.min(elapsed,plan.time);
        lead=poseAt(plan,time);
        if(elapsed>=plan.time){
          const cycleTime=plan.time;
          const reset=elapsed-cycleTime;
          if(count===0){
            const track=route([lead,patrolGate]);
            if(track.length>0)plan={segments:[{track,start:0,duration:track.length/speed,end:track.length/speed,direction:"right"}],time:track.length/speed};
            else {plan=null;lead=withHeading(stance(patrolGate));}
          }
          else plan=itinerary(lead,nextGroups,nextStops,random);
          for(const person of members)person.start-=cycleTime;
          elapsed=reset;
        }
        prints.add(lead);
      } else prints.reset();
      for(const member of members){
        const wanted=member.index<count && visible;
        if(wanted!==member.want){
          member.want=wanted;
          const joinAt=prints.at(FOOTSTEP[member.index]) || lead;
          member.trailM=prints.meters-FOOTSTEP[member.index];
          change(member,wanted?"joining":"leaving",wanted?joinAt:nearestMuster(member.index,member.pose));
        }
        if(member.phase==="joining" || member.phase==="leaving"){
          const age=elapsed-member.start;
          member.pose=withHeading(walk(member.track,age,member.duration,"guard"));
          if(age>=member.duration)member.phase=member.want?"closing":"away";
        }
        if(member.phase==="closing" || member.phase==="on"){
          // 入列后只踩脚印：从入列那一点起，沿主将走过的同一条路追上来（每秒最多 1.6 米），追上后就站在自己的脚印位上。
          // 不走直线抄近路，所以不会斜穿桌子（10 分钟模拟抓到过一次直线追赶穿桌，已改）。
          const goal=prints.meters-FOOTSTEP[member.index];
          const before=member.trailM;
          member.trailM=member.phase==="closing" ? Math.min(goal,member.trailM+1.6*dt) : goal;
          if(member.trailM>=goal-1e-3)member.phase="on";
          const print=prints.atMeters(member.trailM);
          if(!print)continue;
          const moved=member.trailM-before>1e-4;
          member.pose={...lead,x:print.x,z:print.z,walking:moved,moving:moved,
            direction:moved?facing(print.dx,print.dz,member.pose.direction):lead.direction,frame:moved?Math.floor(member.trailM/.39*2)%4:0};
        }
      }
      return {lead,visible:visible && Boolean(plan),escorts:members.filter(x=>x.phase!=="away").map(x=>({...x.pose,phase:x.phase})),station:lead.station,chat:lead.chat?.kind!=="worker" || nextStops.some(stop=>stop.id===lead.chat?.id)?lead.chat:null,desired:count};
    }
  };
}

// 宰相、纪委出巡：从自己站位沿那一级踏面走到中线台阶边，走中线台阶下来，再沿台阶脚的地面横道去过道。
// 不走侧台阶（1012/1019：侧台阶全员禁走）。取经团队、打捞队呈报：沿过道到台阶脚的横道，停在台阶口。
export function roleRoute(start,destination,kind="officer"){
  const side=Math.sign((kind==="pilgrim" || kind==="salvage")?start.x || destination.x:destination.x || start.x) || 1;
  const lane=x=>Math.abs(x)<8 ? Math.sign(x||side)*innerX : middleAisle(Math.sign(x)||side);
  const officeEdge=-3.47;
  let points;
  if(kind==="pilgrim" || kind==="salvage"){
    const aisle=middleAisle(side);
    points=[start,P(aisle,start.z),P(aisle,officeEdge),P(destination.x,officeEdge),destination];
  } else if(start.z<ZONE.stairFoot){
    const sx=Math.sign(start.x)||1;
    const stairX=sx*(ZONE.centerStairHalf-.3);
    const aisle=lane(destination.x);
    points=[start,P(stairX,start.z),P(stairX,upper),P(aisle,upper),P(aisle,destination.z),destination];
  } else {
    const aisle=lane(destination.x);
    points=[start,P(lane(start.x),start.z),P(lane(start.x),upper),P(aisle,upper),P(aisle,destination.z),destination];
  }
  return {out:route(points),back:route(points.slice().reverse())};
}
export function roleTravel(routes,elapsed,speed=1.03){
  const out=routes.out.length/speed;
  const back=routes.back.length/speed;
  if(elapsed<out)return {...walk(routes.out,elapsed,out,"guard"),phase:"out"};
  if(elapsed<out+1.8)return {...stance(routes.out.points.at(-1)),phase:"report"};
  if(elapsed<out+1.8+back)return {...walk(routes.back,elapsed-out-1.8,back,"guard"),phase:"back"};
  return null;
}

export const yorkieScale=10/3;

export function createYorkieTrail(gap=2.5){
  const history=[];
  let meters=0;
  let current=null;
  return {
    tick(lead,visible){
      if(!visible){
        history.length=0;
        meters=0;
        current=null;
        return null;
      }
      const last=history.at(-1);
      if(!last){
        history.push({x:lead.x+gap,z:lead.z,meters:-gap});
        history.push({x:lead.x,z:lead.z,meters:0});
      }else{
        const distance=Math.hypot(lead.x-last.x,(lead.z-last.z)/(2/3));
        if(distance>0){
          meters+=distance;
          history.push({x:lead.x,z:lead.z,meters});
        }
      }
      const target=meters-gap;
      while(history.length>2 && history[1].meters<=target)history.shift();
      const [from,to]=history;
      const progress=cap((target-from.meters)/(to.meters-from.meters),0,1);
      const x=q(from.x,to.x,progress),z=q(from.z,to.z,progress);
      const dx=current?x-current.x:to.x-from.x;
      const dz=current?z-current.z:to.z-from.z;
      const moving=Boolean(lead.moving && Math.hypot(dx,dz)>.0001);
      const direction=moving || !current
        ? Math.abs(dx)>=Math.abs(dz)/(2/3) ? dx<=0?"left":"right" : dz<0?"back":"front"
        : current.direction;
      current={x,z,direction,moving,frame:Math.floor(meters/.78*4)%4,distanceMeters:Math.max(0,target)};
      return current;
    }
  };
}

const gestures=[
  {offset:700,period:9500,actions:["转身听议","抬手说明"]},
  {offset:2600,period:11400,actions:["抠鼻孔","拍肚子"]},
  {offset:4900,period:12300,actions:["捻念珠","翻阅卷宗"]},
  {offset:6600,period:8900,actions:["挠耳四顾","蹲身瞭望"]}
];
export function pilgrimGesture(index,time,busy){
  if(!time)return {pose:"ready",action:"待命",sway:0};
  const {offset,period,actions}=gestures[index];
  const local=(time+offset)%period;
  if(local>=2300 && local<5150){
    const variant=Number(local>=3830);
    const doing=local<3550 || variant;
    if(doing){
      const phase=local-(variant?3830:2300);
      const cycle=index===1 && variant ? 345 : 660;
      const sway=Math.sin(phase/cycle*2*Math.PI)*Math.sin(Math.min(1,phase/240)*Math.PI/2)*(index===1?.027:.014);
      return {pose:"gesture-"+variant,action:actions[variant],sway};
    }
  }
  return busy && local>=5150 ? {pose:"read",action:"查阅",sway:0} : {pose:"ready",action:busy?"研讨":"待命",sway:0};
}

const officeRemarks=Object.freeze([
  "这活今晚估计干不完了",
  "这活我熟悉啊",
  "这机器可别这会儿掉链子",
  "快收尾了，再查一遍",
  "这点问题，给我两分钟",
  "刚理顺，怎么又冒出一个",
  "等这单过了，我得喝口水",
  "先把最难的啃下来",
  "手上这段再对一遍"
]);

export function createOfficeChatter(random=Math.random){
  const seats=new Map();
  let nextOpening=0;
  const interval=()=>60000+random()*240000;
  return {
    tick(time,working){
      const live=new Map(working.map(({id,job})=>[id,job]));
      for(const id of seats.keys())if(!live.has(id))seats.delete(id);
      for(const [id,job] of live){
        if(seats.get(id)?.job!==job)seats.set(id,{id,job,next:time+interval(),until:0,text:""});
      }
      const visible=[...seats.values()].filter(seat=>seat.until>time);
      const limit=working.length>=8 ? 2 : 1;
      if(visible.length<limit && time>=nextOpening){
        const candidate=[...seats.values()].filter(seat=>seat.next<=time && seat.until<=time)
          .sort((a,b)=>a.next-b.next)[0];
        if(candidate){
          const choices=officeRemarks.filter(text=>text!==candidate.text);
          candidate.text=pick(choices,random);
          candidate.until=time+3900+random()*1800;
          candidate.next=time+interval();
          nextOpening=time+(limit===2?2600:6500)+random()*3200;
          visible.push(candidate);
        }
      }
      return visible.slice(0,limit).map(({id,text})=>({id,text}));
    }
  };
}

// —— 第二批真状态联动（1506 第 4/6/9/11 条）共用动线 ——
// 工位上的人办差：从桌前一步出发，沿现成呈报动线（roleRoute 的 salvage 路：
// 过道→台阶脚横道→目标点）走到目标点前，停留交接/呈卷，再原路回桌前。
// 第 4 条目标＝宰相站位正下方台阶脚；第 6 条目标＝海瑞案前。去程捧卷、回程空手。
export function seatErrandPlan(seat, target, { speed = 1.03, dwell = 1.8, via = "officeEdge" } = {}) {
  const start = P(seat.x, seat.z + 1.27);
  let routes;
  if (via === "aisle") {
    // 案前型（如海瑞案在地面上）：先进本侧内过道，沿过道到目标那一横，再横到目标点南侧，
    // 不从案后（台阶脚横道）绕，避免穿案桌。
    const aisleX = Math.abs(seat.x) < 8 ? (Math.sign(seat.x) || 1) * innerX : middleAisle(Math.sign(seat.x) || 1);
    const points = [start, P(aisleX, start.z), P(aisleX, target.z), target];
    routes = { out: route(points), back: route(points.slice().reverse()) };
  } else {
    routes = roleRoute(start, target, "salvage");
  }
  const out = routes.out.length / speed, back = routes.back.length / speed;
  return { start, target, routes, speed, dwell, out, back, total: out + dwell + back };
}
export function sampleSeatErrand(plan, elapsed) {
  if (!plan || elapsed < 0 || elapsed >= plan.total) return null;
  if (elapsed < plan.out) return { pose: { ...walk(plan.routes.out, elapsed, plan.out, "guard"), carrying: true }, phase: "out" };
  if (elapsed < plan.out + plan.dwell) return { pose: { ...stance(plan.target), direction: "back", carrying: true }, phase: "dwell" };
  return { pose: { ...walk(plan.routes.back, elapsed - plan.out - plan.dwell, plan.back, "guard"), carrying: false }, phase: "back" };
}

// 第 9 条：皇帝下阶面谕。从御座沿中线台阶（layout.stairs 逐级）下到台阶脚，
// 走台阶前横道进过道，再到收件人桌前停留说话，原路回座。路线点逐级列出，
// walk() 才会把台阶腿按踏面走（onStairs 判法）。
export function royalErrandPlan(target) {
  const home = calibration.layout.home;
  const side = Math.sign(target.x) || 1;
  const aisleX = Math.abs(target.x) < 8 ? side * innerX : middleAisle(side);
  // 下台走现成御驾动线（calibration.paths.dance 御驾那条的前半）：先到龙案后沿御台
  // 绕到案侧，再到中线台阶东/西侧（x=±1.3）逐级下——不许直穿龙案。
  const stairX = side * 1.3;
  const points = [P(home.x, home.z), P(0, -5.81), P(side * 2.55, -5.81), P(side * 4.61, -5.79),
    P(side * 4.87, -5.37), P(side * 4.36, -4.87), P(stairX, -4.87),
    ...calibration.layout.stairs.map(z => P(stairX, z)),
    P(stairX, crossZ), P(aisleX, crossZ), P(aisleX, target.z), P(target.x, target.z)];
  const out = route(points), back = route(points.slice().reverse());
  return { home, target, out, back };
}
export function sampleRoyalErrand(plan, elapsed, { speed = 1.0, dwell = 2.6 } = {}) {
  if (!plan) return null;
  const out = plan.out.length / speed, back = plan.back.length / speed, total = out + dwell + back;
  if (elapsed < 0 || elapsed >= total) return null;
  if (elapsed < out) return { pose: walk(plan.out, elapsed, out, "emperor"), phase: "out", total };
  if (elapsed < out + dwell) return { pose: { ...stance(plan.target), direction: "front" }, phase: "speak", total };
  return { pose: walk(plan.back, elapsed - out - dwell, back, "emperor"), phase: "back", total };
}

// 第 11 条：跑腿从殿门（殿内正下方中点）跑到收件桌前递信，再跑回殿门。
// 走过道，不穿桌的口径同巡逻连线：先进本侧过道，沿过道到桌前那一横，再到桌前。
export const RUNNER_DOOR = Object.freeze(P(0, 8.6));
export function runnerPlan(seat) {
  const front = P(seat.x, seat.z + 1.27);
  const aisleX = Math.abs(seat.x) < 8 ? (Math.sign(seat.x) || 1) * innerX : middleAisle(Math.sign(seat.x) || 1);
  const points = [RUNNER_DOOR, P(aisleX, RUNNER_DOOR.z), P(aisleX, front.z), front];
  const out = route(points), back = route(points.slice().reverse());
  return { door: RUNNER_DOOR, front, out, back };
}
export function sampleRunner(plan, elapsed, { speed = 2.3, dwell = 1.2 } = {}) {
  if (!plan) return null;
  const out = plan.out.length / speed, back = plan.back.length / speed, total = out + dwell + back;
  if (elapsed < 0 || elapsed >= total) return null;
  if (elapsed < out) return { pose: { ...walk(plan.out, elapsed, out, "guard"), carrying: true }, phase: "out", total };
  if (elapsed < out + dwell) return { pose: { ...stance(plan.front), direction: "back", carrying: true }, phase: "deliver", total };
  return { pose: { ...walk(plan.back, elapsed - out - dwell, back, "guard"), carrying: false }, phase: "back", total };
}

// 交货（1012 写实定调、1090 第 10 条）：奏折不许飞。交货人从工位起身，捧着奏折沿过道走到红毯中线，
// 沿红毯走到台阶口停下；右侧侍从从御台沿中线台阶下到最后一级接过，回身上台阶，在龙案前转呈；交货人原路回座。
const COURIER_SPEED=1.15, ATTENDANT_SPEED=.95, HAND=2.4, PRESENT=2.2;
export const courierStops=Object.freeze({
  foot:P(0,ZONE.stairFoot+.22),              // 交货人停在台阶口（台阶脚前，红毯中线）
  tread:P(.36,ZONE.stairFoot-.16),           // 侍从下到最后一级
  deskFront:P(.95,layout().desk.front+.045)  // 侍从在龙案前沿转呈
});
function layout(){return calibration.layout;}
// desks：工位桌占地（court-zones.deskBoxes），用来挑一条不穿桌的横道。
function clearPath(points,desks){
  for(let i=1;i<points.length;i++){
    const a=points[i-1],b=points[i];
    const n=Math.max(1,Math.ceil(Math.hypot(b.x-a.x,b.z-a.z)/.05));
    for(let k=0;k<=n;k++){
      const x=q(a.x,b.x,k/n),z=q(a.z,b.z,k/n);
      if(desks.some(box=>x>box.minX && x<box.maxX && z>box.minZ && z<box.maxZ))return false;
    }
  }
  return true;
}
export function courierHandoff(seat,attendantHome,desks=[]){
  const side=seat.group.x<0 ? -1 : 1;
  // 起身 → 桌前一步 → 沿两排工位之间的空当横走到红毯中线 → 沿红毯中线走到台阶口。
  // 这条横道被别队的桌子挡住时，先进本队过道，沿过道找最近一条不穿桌的空当再横过去。
  const desk=P(seat.x,seat.z+.68), front=P(seat.x,seat.z+1.27);
  const others=desks.filter(box=>!(seat.x>box.minX && seat.x<box.maxX && seat.z+.3>box.minZ && seat.z+.3<box.maxZ));
  const lineX=courierStops.foot.x;
  let walkway=[desk,front,P(lineX,front.z),courierStops.foot];
  if(!clearPath(walkway.slice(1),others)){
    const aisleX=Math.abs(seat.group.x)<8 ? side*innerX : middleAisle(side);
    const candidates=[];
    for(let d=0;d<=12;d+=.1) candidates.push(front.z-d,front.z+d);
    const gapZ=candidates.find(z=>z>ZONE.stairFoot+.3 && z<lower && clearPath([P(aisleX,front.z),P(aisleX,z),P(lineX,z),courierStops.foot],others)
      && clearPath([front,P(aisleX,front.z)],others));
    if(gapZ!==undefined) walkway=[desk,front,P(aisleX,front.z),P(aisleX,gapZ),P(lineX,gapZ),courierStops.foot];
  }
  const going=route(walkway);
  const coming=route(going.points.slice().reverse());
  const top=P(courierStops.tread.x,ZONE.daisFront-.03);
  const home=attendantHome || P(calibration.layout.attendants[1].x,calibration.layout.attendants[1].z);
  const ledge=P(home.x,ZONE.daisFront-.03);
  const down=route([home,ledge,top,courierStops.tread]);
  const up=route([courierStops.tread,top,courierStops.deskFront]);
  const back=route([courierStops.deskFront,ledge,home]);
  const t={walk:going.length/COURIER_SPEED,down:down.length/ATTENDANT_SPEED,up:up.length/ATTENDANT_SPEED,back:back.length/ATTENDANT_SPEED};
  // 侍从提前出发，跟交货人同时到台阶口。
  const meet=Math.max(t.walk,t.down)+.9;
  const handed=meet+HAND;
  return {going,coming,down,up,back,side,t,meet,handed,attendantStart:meet-t.down,
    presentAt:handed+t.up,approved:handed+t.up+PRESENT,total:Math.max(handed+t.walk,handed+t.up+PRESENT+t.back)+.4};
}
export function sampleCourier(plan,elapsed){
  if(elapsed>=plan.total || elapsed<0)return null;
  const rise=cap(elapsed/.7,0,1);
  let worker,phase;
  if(elapsed<.7){worker={...stance(plan.going.points[0]),stance:q(.62,1,rise),carrying:true};phase="起身";}
  else if(elapsed<plan.meet){
    const local=elapsed-.7, dur=plan.t.walk;
    worker={...walk(plan.going,local,dur,"guard"),stance:1,carrying:true};
    if(local>=dur)worker={...stance(courierStops.foot),direction:"back",stance:1,carrying:true};
    phase="捧折上殿";
  } else if(elapsed<plan.handed){worker={...stance(courierStops.foot),direction:"back",stance:1,carrying:elapsed<plan.meet+HAND*.55};phase="台阶口交接";}
  else {
    const local=elapsed-plan.handed;
    worker=local<plan.t.walk?{...walk(plan.coming,local,plan.t.walk,"guard"),stance:1,carrying:false}:null;
    phase=elapsed<plan.presentAt?"侍从转呈":elapsed<plan.approved?"朱批":"回座";
  }
  let attendant=null;
  const a=elapsed-plan.attendantStart;
  if(a>=0){
    if(elapsed<plan.meet)attendant={...walk(plan.down,a,plan.t.down,"attendant"),holding:false};
    if(elapsed>=plan.meet-.9 && elapsed<plan.handed)attendant={...stance(courierStops.tread),direction:"front",holding:elapsed>=plan.meet+HAND*.55};
    if(elapsed>=plan.handed && elapsed<plan.presentAt)attendant={...walk(plan.up,elapsed-plan.handed,plan.t.up,"attendant"),holding:true};
    if(elapsed>=plan.presentAt && elapsed<plan.approved)attendant={...stance(courierStops.deskFront),direction:"back",holding:false};
    if(elapsed>=plan.approved){
      const b=elapsed-plan.approved;
      attendant=b<plan.t.back?{...walk(plan.back,b,plan.t.back,"attendant"),holding:false}:null;
    }
  }
  return {phase,worker,attendant,onDesk:elapsed>=plan.presentAt,approved:elapsed>=plan.approved+.6};
}
