import measurements from "./court-sprite-measurements.json" with {type:"json"};

const DEPTH=2/3;
const CRUISE=1.16;
const STEP=measurements.walking.guard.cycleMeters/2;
const FOLLOW=1.05;
const WING=.45;
const BRAKE=.86;
const HOME_CUE=1000;
const WORK_CUE=1320;
const EPSILON=1e-6;
const cap=(value,min,max)=>Math.max(min,Math.min(max,value));
const lerp=(a,b,f)=>a+(b-a)*f;
const point=(x,z)=>({x,z});
const gap=(a,b)=>Math.hypot(b.x-a.x,(b.z-a.z)/DEPTH);
const midway=(a,b,f)=>point(lerp(a.x,b.x,f),lerp(a.z,b.z,f));
function unit(a,b) {
  const length=gap(a,b);
  return length>EPSILON ? {dx:(b.x-a.x)/length,dz:(b.z-a.z)/(length*DEPTH)} : {dx:0,dz:1};
}
function curve(origin,corner,end,t) {
  return midway(midway(origin,corner,t),midway(corner,end,t),t);
}
function rounded(points) {
  const result=[points[0]];
  for(let i=1;i<points.length-1;i++){
    const a=points[i-1],corner=points[i],b=points[i+1];
    const before=gap(a,corner),after=gap(corner,b);
    const u=unit(a,corner),v=unit(corner,b);
    if(before<EPSILON || after<EPSILON)continue;
    if(u.dx*v.dx+u.dz*v.dz>.995){
      result.push(corner);
      continue;
    }
    const radius=Math.min(.65,before*.42,after*.42);
    const inPoint=midway(corner,a,radius/before),outPoint=midway(corner,b,radius/after);
    result.push(inPoint);
    for(let j=1;j<=8;j++)result.push(curve(inPoint,corner,outPoint,j/8));
  }
  result.push(points.at(-1));
  // Even sampling keeps the distance-based speed profile independent of control-point spacing.
  const samples=[result[0]];
  for(let i=1;i<result.length;i++){
    const count=Math.ceil(gap(result[i-1],result[i])/.11);
    for(let j=1;j<=count;j++)samples.push(midway(result[i-1],result[i],j/count));
  }
  return samples;
}
function bracket(items,coordinate,key) {
  let low=1,high=items.length-1;
  while(low<high){
    const mid=(low+high)>>1;
    if(items[mid][key]<coordinate)low=mid+1;
    else high=mid;
  }
  return low;
}
function buildTrack(waypoints) {
  const map=rounded(waypoints).map(position=>({...position,meters:0,ms:0}));
  for(let i=1;i<map.length;i++)map[i].meters=map[i-1].meters+gap(map[i-1],map[i]);
  const metric=map.at(-1).meters;
  const speed=(i)=>{
    const x=map[i].meters;
    const ramp=.24+.76*Math.sin(cap(Math.min(x,metric-x)/BRAKE,0,1)*Math.PI/2);
    const a=unit(map[Math.max(0,i-1)],map[i]),b=unit(map[i],map[Math.min(map.length-1,i+1)]);
    const curvature=cap((1-a.dx*b.dx-a.dz*b.dz)*7,0,.38);
    return CRUISE*ramp*(1-curvature);
  };
  for(let i=1;i<map.length;i++){
    map[i].ms=map[i-1].ms+(map[i].meters-map[i-1].meters)/(speed(i-1)+speed(i))*2000;
  }
  return {map,metric,ms:map.at(-1).ms};
}
function sampleMap(track,coordinate,key){
  const {map}=track;
  const index=bracket(map,coordinate,key);
  const a=map[index-1],b=map[index];
  const t=cap((coordinate-a[key])/(b[key]-a[key]),0,1);
  return {x:lerp(a.x,b.x,t),z:lerp(a.z,b.z,t),meters:lerp(a.meters,b.meters,t)};
}
function retreat(p,heading,meters){
  return point(p.x-heading.dx*meters,p.z-heading.dz*meters*DEPTH);
}
function lateral(p,heading,offset) {
  return point(p.x-heading.dz*offset,p.z+heading.dx*offset*DEPTH);
}
function direction(heading){
  if(Math.abs(heading.dz)>=Math.abs(heading.dx))return heading.dz>0?"front":"back";
  return heading.dx<0?"left":"right";
}

export function buildPatrol(home,visits) {
  if(!visits.length)return {home,tracks:[],metric:0,ms:0};
  const tracks=[];
  let last=home,elapsed=0,distance=0;
  const to=(points,wait,station=null)=>{
    const track=buildTrack([last,...points]);
    if(!track.metric)return;
    tracks.push({...track,startMs:elapsed,startMeters:distance,wait,station});
    distance+=track.metric;
    elapsed+=track.ms+wait;
    last=points.at(-1);
  };
  let prior=null;
  for(const stop of visits){
    const side=Math.sign(stop.x)||1;
    const lane=stop.z+1.23;
    const stopX=stop.x-side*.42;
    const fromPrior=prior ? [
      point(prior.x+prior.side*.54,prior.z+.35),point(0,prior.z+.35)
    ] : [];
    to([...fromPrior,point(0,lane),point(stopX,lane)],WORK_CUE,stop.name);
    prior={x:stopX,z:lane,side};
  }
  // Arrive at base already facing out along the aisle; the next cycle starts on the same tangent.
  to([point(prior.x+prior.side*.54,prior.z+.35),point(0,prior.z+.35),point(home.x+.55,home.z-1.26),
    point(home.x,home.z-1.26),home],HOME_CUE);
  return {home,tracks,metric:distance,ms:elapsed};
}
function pathPoint(plan,meters){
  if(meters<=0)return retreat(plan.home,{dx:0,dz:1},-meters);
  const track=plan.tracks.find(part=>meters<=part.startMeters+part.metric) || plan.tracks.at(-1);
  return sampleMap(track,cap(meters-track.startMeters,0,track.metric),"meters");
}
function pathDirection(plan,meters){
  return unit(pathPoint(plan,meters-.12),pathPoint(plan,Math.min(plan.metric,meters+.12)));
}
function actor(p,heading,meters,moving){
  const phase=((meters/(STEP*2))%1+1)%1;
  const frame=Math.floor(phase*4);
  return {...p,...heading,frame,phase,moving,direction:direction(heading)};
}
function still(plan) {
  const north={dx:0,dz:1};
  const base=retreat(plan.home,north,FOLLOW);
  return {lead:actor(plan.home,north,0,false),escorts:[-1,1].map(side=>actor(lateral(base,north,side*WING),north,0,false)),station:null};
}
export function samplePatrol(plan,time) {
  if(!plan.tracks.length)return still(plan);
  const t=cap(time,0,plan.ms);
  const track=plan.tracks.find(part=>t<part.startMs+part.ms+part.wait) || plan.tracks.at(-1);
  const local=t-track.startMs;
  const moving=local>EPSILON && local<track.ms;
  const leader=sampleMap(track,cap(local,0,track.ms),"ms");
  const traveled=track.startMeters+leader.meters;
  const head=unit(pathPoint(plan,moving?traveled-.12:Math.max(track.startMeters,traveled-.18)),
    pathPoint(plan,moving?Math.min(plan.metric,traveled+.12):traveled));
  const lead=actor(leader,moving || local>=track.ms?head:pathDirection(plan,traveled),traveled,moving);
  const escorts=[-1,1].map(side=>{
    const trail=traveled-FOLLOW;
    const a=pathPoint(plan,trail-.55),b=pathPoint(plan,trail+.55);
    // Do not normalize this chord for lateral offsets: the outside deputy can take a
    // wider path, while both retain a continuous position even through a short U-turn.
    const tangent={dx:(b.x-a.x)/1.1,dz:(b.z-a.z)/(1.1*DEPTH)};
    const heading=gap(a,b)>.12 ? unit(a,b) : pathDirection(plan,trail);
    return actor(lateral(pathPoint(plan,trail),tangent,side*WING),heading,trail,moving);
  });
  return {lead,escorts,station:moving?null:track.station};
}

export function createPatrolController(home) {
  let current=buildPatrol(home,[]);
  let key="",pending=null,elapsed=0,returning=false;
  const headings=[null,null,null];
  function stabilized(pose,index) {
    const prior=headings[index];
    const wanted=pose.direction;
    if (!prior || prior.pending===wanted) headings[index]={direction:wanted,pending:null};
    else if(prior.direction!==wanted) prior.pending=wanted;
    else prior.pending=null;
    return {...pose,direction:headings[index].direction};
  }
  return {
    setVisits(visits){
      const nextKey=visits.map(seat=>seat.name).join("|");
      if(nextKey===(pending?.key ?? key))return;
      if(nextKey===key && !returning){pending=null;return;}
      pending={key:nextKey,visits};
    },
    tick(delta=0){
      if(pending && (!current.ms || elapsed>=current.ms)){
        current=buildPatrol(home,pending.visits);
        key=pending.key;
        elapsed=0;
        pending=null;
        returning=false;
      }
      if(current.ms) {
        const dt=cap(delta,0,110);
        elapsed=pending ? Math.min(current.ms,elapsed+dt) : (elapsed+dt)%current.ms;
      }
      const checkpoint=pending && !returning && current.tracks.find(track=>
        track.station && elapsed>=track.startMs+track.ms && elapsed<track.startMs+track.ms+track.wait);
      if(checkpoint){
        const end=checkpoint.map.at(-1);
        const side=Math.sign(end.x)||1;
        const homeward=buildTrack([end,point(end.x+side*.54,end.z+.35),point(0,end.z+.35),
          point(home.x+.55,home.z-1.26),point(home.x,home.z-1.26),home]);
        const last={...homeward,startMs:checkpoint.startMs+checkpoint.ms+checkpoint.wait,
          startMeters:checkpoint.startMeters+checkpoint.metric,wait:HOME_CUE,station:null};
        current={home,tracks:[...current.tracks.filter(track=>track.startMs<=checkpoint.startMs),last],
          metric:last.startMeters+last.metric,ms:last.startMs+last.ms+last.wait};
        returning=true;
      }
      const frame=samplePatrol(current,elapsed);
      return {...frame,lead:stabilized(frame.lead,0),escorts:frame.escorts.map((pose,i)=>stabilized(pose,i+1))};
    }
  };
}
