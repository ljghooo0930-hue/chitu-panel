import measurements from "./court-sprite-measurements.json" with {type:"json"};
import calibration from "./public/assets/court-hall-hd.calibration.json" with {type:"json"};
export {calibration};

const point=(x,z)=>({x,z});
export const profiles=Object.freeze({
  emperor:1.75, minister:1.72, discipline:1.72, guard:1.75, escort:1.72,
  attendant:1.71, officer:1.70, historian:1.70, salvage:1.70,
  schnauzer:.45, yorkie:.22, seatedRatio:.52,
  artwork:{seatedEmperorCrown:.63,seatedAttendantCrown:.60}
});
// Heights are in meters relative to the floor. Horizontal bounds use the calibrated photo plane.
export const surfaces=Object.freeze(calibration.surfaces);
export const officerPosts=Object.freeze(calibration.officerPosts);
export function groundSurface(z) {
  return surfaces.steps.find(item=>z>=item.fromZ && z<item.toZ) ||
    (z<-4.84?surfaces.dais:surfaces.tiles);
}
export function surfaceAt(x,z) {
  if(Math.abs(x)>calibration.stairHalfWidth && z>=surfaces.dais.fromZ && z<surfaces.steps[0].toZ) return surfaces.dais;
  return groundSurface(z);
}
export function projectGround(project,x,z) {
  const point=project(x,z);
  const first=surfaces.steps[0],last=surfaces.steps.at(-1);
  if(Math.abs(x)<=calibration.stairHalfWidth && z>=first.fromZ && z<=last.toZ){
    const {footSourceY,sourceHeight}=calibration.photoTreads;
    const targets=surfaces.steps.map((step,index)=>{
      const center=(step.fromZ+step.toZ)/2;
      const nominal=(center/(calibration.size.depth*calibration.depthProjection)+.5)*sourceHeight;
      return {z:center,delta:footSourceY[index]-nominal};
    });
    const anchors=[{z:first.fromZ,delta:0},...targets,{z:last.toZ,delta:0}];
    const index=anchors.findIndex((marker,index)=>index>0 && z<=marker.z);
    const from=anchors[index-1],to=anchors[index];
    const fraction=(z-from.z)/(to.z-from.z);
    const delta=from.delta+(to.delta-from.delta)*fraction;
    return {...point,y:point.y+delta*point.scale*calibration.size.depth/sourceHeight};
  }
  const slope=Math.min(1,Math.max(0,(z-(first.fromZ+first.toZ)/2)/((last.fromZ+last.toZ-first.fromZ-first.toZ)/2)));
  const paintedHeight=groundSurface(z)===surfaces.dais ? surfaces.dais.height :
    z>=first.fromZ && z<last.toZ ? first.height*(1-slope) : 0;
  return {...point,y:point.y-(surfaceAt(x,z).height-paintedHeight)*point.scale};
}
export const layout=Object.freeze(calibration.layout);
const DEPTH=calibration.depthProjection;
const distance=(a,b)=>Math.hypot(b.x-a.x,(b.z-a.z)/DEPTH);
const blend=(a,b,t)=>a+(b-a)*t;
const onStairs=(a,b)=>a.x===b.x && layout.stairs.includes(a.z) && layout.stairs.includes(b.z);
const cap=(value,min,max)=>Math.min(max,Math.max(min,value));

export function route(points) {
  let length=0;
  const spans=[];
  for(let i=1;i<points.length;i++) {
    const from=points[i-1],to=points[i];
    const meters=distance(from,to);
    if(!meters)continue;
    const stair=onStairs(from,to);
    spans.push({from,to,meters,start:length,stair});
    length+=meters;
  }
  return {points,spans,length};
}

export function deliveryRoutes(x,z) {
  const {laneX,deskFootOffset,aisleOffset,footOfStairsZ,recipientZ}=calibration.delivery;
  const lane=0;
  const approach=[point(x,z+deskFootOffset),point(x,z+aisleOffset),point(lane,z+aisleOffset),point(lane,footOfStairsZ),
    ...layout.stairs.slice().reverse().map(depth=>point(lane,depth)),point(lane,recipientZ)];
  return {out:route(approach),back:route(approach.slice().reverse())};
}

export function stance(p) {
  return {...p,frame:0,walking:false,facing:1,lift:0};
}

export function walk(track,elapsed,duration,profile="emperor") {
  if(!track.length || elapsed<=0)return stance(track.points[0]);
  if(elapsed>=duration)return stance(track.points.at(-1));
  const meters=track.length*cap(elapsed/duration,0,1);
  const leg=track.spans.find(segment=>meters<segment.start+segment.meters) || track.spans.at(-1);
  const progress=(meters-leg.start)/leg.meters;
  // Each stair tread advances the leading foot once. The planted stance is held at each stop.
  const stairIndex=leg.stair?layout.stairs.indexOf(leg.to.z):-1;
  const step=meters/measurements.walking[profile].cycleMeters;
  const facing=leg.to.x===leg.from.x ? (leg.to.z<leg.from.z?-1:1) : Math.sign(leg.to.x-leg.from.x);
  const planted=leg.stair ? progress<.43 ? progress/.86 : progress>.57 ? .5+(progress-.57)/.86 : .5 : progress;
  const supportZ=blend(leg.from.z,leg.to.z,planted);
  const next=track.spans[track.spans.indexOf(leg)+1];
  const turning=!leg.stair && next && !next.stair && next.to.x!==next.from.x &&
    leg.to.x===leg.from.x && (leg.meters*(1-progress)<.18) ? Math.sign(next.to.x-next.from.x):0;
  return {x:blend(leg.from.x,leg.to.x,progress),z:supportZ,
    direction:Math.abs(leg.to.z-leg.from.z)/DEPTH >= Math.abs(leg.to.x-leg.from.x) ? (leg.to.z>=leg.from.z?"front":"back") : (leg.to.x>=leg.from.x?"right":"left"),
    turning,frame:leg.stair?(Math.abs(stairIndex)+Number(progress>=.5))%2:Math.floor(step*4)%4,facing,walking:true,lift:0,stair:leg.stair,
    tread:stairIndex,nextTread:leg.stair?leg.to.z:null,treadHeight:surfaceAt(blend(leg.from.x,leg.to.x,progress),supportZ).height};
}

const {dance,return:walkBack,hug,lap,lapReturn,inspection,inspectionReturn}=calibration.paths;
export const paths={
  dance:dance.map(route), return:walkBack.map(route), hug:hug.map(route), lap:route(lap),
  lapReturn:route(lapReturn), inspection:route(inspection), inspectionReturn:route(inspectionReturn)
};

export {courtClock} from "./court-timeline.mjs";

