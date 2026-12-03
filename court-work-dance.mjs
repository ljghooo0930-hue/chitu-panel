import {layout,paths,route,stance,walk} from "./court-motion-geometry.mjs";
import {courtTimeline} from "./court-timeline.mjs";

const {cycle,inspection,scene,speed}=courtTimeline;
const modes=["单人","双人同跳","分开跳"];
const point=(x,z)=>({x,z});
const duration=7.5;
const strip=-3.48;

function performer(index,seat,xOffset){
  const approach=paths.dance[index+1].points.slice(0,9);
  const side=Math.sign(seat.groupX);
  const aisle=Math.abs(seat.groupX)<8?side*2.65:side<0?-9.35:8.68;
  const target=point(seat.x+xOffset,seat.z+1.28);
  const track=route([...approach,point(aisle,strip),point(aisle,target.z),target]);
  return {index,target,seat:seat.id,track,back:route(track.points.slice().reverse()),seconds:track.length/speed.attendant};
}

function chooseVisit(mode,seats,remaining,random,solo){
  const rotation=Math.floor(random()*seats.length);
  const candidates=[...seats.slice(rotation),...seats.slice(0,rotation)];
  for(const seat of candidates){
    const other=mode==="分开跳" && (candidates.find(option=>option.groupX*seat.groupX<0) ||
      candidates.find(option=>Math.hypot(option.x-seat.x,option.z-seat.z)>2.5));
    const cast=mode==="单人"?[performer(solo,seat,0)]:
      mode==="双人同跳"?[performer(0,seat,-.54),performer(1,seat,.54)]:
      other?[performer(0,seat,0),performer(1,other,0)]:[];
    if(!cast.length)continue;
    const arrival=Math.max(...cast.map(person=>person.seconds));
    if(arrival*2+duration+2<=remaining)return {mode,cast,arrival};
  }
  return null;
}

export function createWorkDanceSchedule(random=Math.random){
  let act=null,reservedUntil=0,next=0,modeIndex=0,solo=0;
  return {
    at(elapsed,working){
      const start=elapsed<cycle?0:Math.floor(elapsed/cycle)*cycle+inspection;
      const windowEnd=start+scene;
      const eligible=working.filter(seat=>seat.z+1.28<=7.42 && Math.abs(seat.x)<15.4);
      if(act && elapsed>=act.end){next=act.end+5;act=null;}
      if(!act && eligible.length && elapsed>=start+5 && elapsed>=next &&
        (elapsed<start+10 || elapsed<reservedUntil)){
        const preferred=modes[modeIndex%modes.length];
        const visit=chooseVisit(preferred,eligible,windowEnd-elapsed,random,solo) ||
          (preferred==="分开跳" && eligible.length<2?chooseVisit("单人",eligible,windowEnd-elapsed,random,solo):null);
        if(visit){
          modeIndex++;
          if(visit.mode==="单人")solo=1-solo;
          reservedUntil=windowEnd;
          act={...visit,start:elapsed,end:elapsed+visit.arrival*2+duration};
        }
      }
      if(!act)return {reserved:elapsed<reservedUntil,mode:null,cast:[]};
      const now=elapsed-act.start;
      const dancing=now>=act.arrival && now<act.arrival+duration;
      const returning=now>=act.arrival+duration;
      const cast=act.cast.map(person=>{
        const stillWorking=working.some(seat=>seat.id===person.seat);
        const pose=returning?walk(person.back,now-act.arrival-duration,person.seconds,"attendant"):
          now<person.seconds?walk(person.track,now,person.seconds,"attendant"):stance(person.target);
        const phase=returning?"回位":dancing && stillWorking?"跳舞":now<person.seconds?"赴工位":"等候";
        return {index:person.index,id:person.seat,phase,pose,step:Math.floor((now-act.arrival)*2.2+person.index)%4};
      });
      return {reserved:true,mode:act.mode,cast};
    }
  };
}
