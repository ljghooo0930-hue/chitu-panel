import {createHallPatrol,roleRoute,roleTravel,createYorkieTrail,yorkieScale,pilgrimGesture,patrolFrontLimit,courierHandoff,sampleCourier,courierStops,seatErrandPlan,sampleSeatErrand,royalErrandPlan,sampleRoyalErrand,runnerPlan,sampleRunner,RUNNER_DOOR} from "./court-duty-motion.mjs";
import * as eventsLinkage from "./events-linkage.mjs";
import {ZONE,zoneViolation,deskBoxes,createZoneAudit,courtSeats,PILGRIM_PROPS} from "./court-zones.mjs";

import {createPatrolController} from "./court-patrol-motion.mjs";
import {createPerformanceSchedule} from "./court-troupe.mjs";
import {layout,paths,stance,walk,courtClock,profiles,officerPosts,projectGround,calibration,deliveryRoutes} from "./court-motion-geometry.mjs";

import {courtTimeline} from "./court-timeline.mjs";
import {createWorkDanceSchedule} from "./court-work-dance.mjs";

const SMOOTH_LIMIT=.03;
const {speed}=courtTimeline;
const castSpeeds=[speed.emperor,speed.attendant,speed.attendant];
const travelTime=(track,index=0)=>track.length/castSpeeds[index];
const travel=(track,elapsed,index=0)=>walk(track,elapsed,travelTime(track,index),index?"attendant":"emperor");
const stageLimit=(tracks)=>Math.max(...tracks.map(travelTime));
const cues=(()=>{
  const lap=11;
  const seated=lap+travelTime(paths.lap,1);
  const returnFromLap=seated+3;
  const descend=returnFromLap+travelTime(paths.lapReturn,1);
  const dance=descend+stageLimit(paths.dance);
  const approach=dance+10;
  const greet=approach+stageLimit(paths.hug);
  const returnToDais=greet+4;
  return {lap,seated,returnFromLap,descend,dance,approach,greet,returnToDais};
})();
export function createCourtAnimation(atlases) {
  // 2026-12-04 老板令：御座台阶旁两位侍女（左红、右白）先摘除，待新图替换后再恢复绘制。
  // 只停绘制：站位、剧目与交接数据照旧计算，其他人物与数据通路一律不动。
  const ATTENDANTS_REMOVED=true;
  const textures=new Map();
  const spriteCommands=[];
  const measurements={};
  const spriteBoxes=[];
  const poseCounts={officers:2,right:1,embrace:1,lapPair:1,stair:1,stairRight:1,turns:3};
  function getPose(sheet,index=0) {
    const key=sheet+index;
    if(textures.has(key))return textures.get(key);
    const image=atlases[sheet];
    if(!image?.naturalWidth)return null;
    const width=image.naturalWidth/(poseCounts[sheet] || 4),height=image.naturalHeight;
    const frame=document.createElement("canvas");
    frame.width=width;
    frame.height=height;
    const context=frame.getContext("2d",{willReadFrequently:true});
    context.drawImage(image,index*width,0,width,height,0,0,width,height);
    const pixels=context.getImageData(0,0,width,height).data;
    let top=height,bottom=-1;
    for(let y=0;y<height;y++) for(let x=0;x<width;x++) {
      if(pixels[(y*width+x)*4+3]<96) continue;
      top=Math.min(top,y);
      bottom=Math.max(bottom,y);
    }
    if(bottom<0)return null;

    // Ignore stray pixels and anchor the sole to the middle of the lower silhouette.
    const visibleHeight=bottom-top+1;
    const soleStart=bottom-Math.max(2,Math.floor(visibleHeight*.05));
    let min=width,max=-1;
    for(let y=soleStart;y<=bottom;y++) for(let x=0;x<width;x++) {
      if(pixels[(y*width+x)*4+3]<96) continue;
      min=Math.min(min,x);
      max=Math.max(max,x);
    }
    const anchor=(min+max)/2;
    const crop=document.createElement("canvas");
    crop.width=Math.ceil(2*Math.max(anchor,width-anchor));
    crop.height=visibleHeight;
    crop.getContext("2d").drawImage(frame,0,top,width,visibleHeight,crop.width/2-anchor,0,width,visibleHeight);
    const value={canvas:crop,aspect:crop.width/visibleHeight,sheet};
    textures.set(key,value);
    return value;
  }

  const character=()=>({});
  const emperor=character(), minister=character(), discipline=character();
  const women=[character(),character()];
  const seatedTransition=character();
  const embrace=character();
  const lapPair=character();
  const troupe=[character(),character(),character()];
  const workDance=createWorkDanceSchedule();
  const performance=createPerformanceSchedule(Math.floor(Math.random()*2147483646)+1);
  let epoch=null,lastStamp=null;

  function draw(person,frame,anchor,project,height,bend=0,turn=0,opacity=1) {
    if(!frame || opacity<=0)return;
    const ground=projectGround(project,anchor.x,anchor.z);
    const h=height*ground.scale,w=h*frame.aspect;
    const padding=Math.abs(Math.sin(bend))*h+1;
    spriteBoxes.push({left:ground.x-w/2-padding,top:ground.y-h-padding,right:ground.x+w/2+padding,bottom:ground.y+padding});
    if (person===emperor || person===minister || person===discipline || person===women[0]) {
      const name=person===emperor?"emperor":person===minister?"minister":person===discipline?"discipline":"attendant";
      measurements[name]={x:ground.x,y:ground.y,height:h};
    }
    const edge=Math.min(anchor.x-layout.desk.minX,layout.desk.maxX-anchor.x);
    const behind=anchor.z<=layout.desk.back && edge>0;
    spriteCommands.push({
      z:anchor.z,
      paint(surface){
        surface.save();
        surface.globalAlpha*=opacity;
        if(behind){
          const cutoff=project(anchor.x,layout.deskOcclusionZ+Math.abs(anchor.x)*.025).y;
          const mix=Math.min(1,edge/.10);
          const clipY=(ground.y+1)*(1-mix)+cutoff*mix;
          surface.beginPath();
          surface.rect(ground.x-w,0,w*2,Math.max(0,clipY));
          surface.clip();
        }
        surface.translate(ground.x,ground.y);
        if(!behind && opacity>=.99){
          surface.fillStyle="#160b0655";
          surface.beginPath();
          surface.ellipse(0,0,w*.29,h*.035,0,0,Math.PI*2);
          surface.fill();
        }
        surface.rotate(bend);
        const mirror=anchor.direction==="left" || (!anchor.direction && anchor.facing<0);
        surface.scale((mirror?-1:1)*Math.cos(turn),1);
        if(person===emperor && frame.sheet==="emperor")surface.filter="sepia(.13) saturate(.94)";
        surface.drawImage(frame.canvas,-w/2,-h,w,h);
        surface.restore();
      }
    });
  }

  function plan(elapsed) {
    const {beat,inspection}=courtClock(elapsed);
    const home=stance(layout.home),left=stance(layout.attendants[0]),right=stance(layout.attendants[1]);
    if(inspection){
      const outward=travelTime(paths.inspection);
      const depart=1, stop=depart+outward, returnAt=stop+4;
      const seated=returnAt+travelTime(paths.inspectionReturn);
      const royal=beat<depart?home:beat<stop?travel(paths.inspection,beat-depart):
        beat<returnAt?stance(layout.inspection):travel(paths.inspectionReturn,beat-returnAt);
      return {action:"巡视",royal,left,right,standing:beat>=depart && beat<seated};
    }
    if(beat<3)return {action:"端坐",royal:home,left,right};
    if(beat<7)return {action:"喝水",royal:home,left,right,royalPose:1};
    if(beat<cues.lap)return {action:"抽雪茄",royal:home,left,right,royalPose:2};
    if(beat<cues.seated)return {action:"走近",royal:home,left:travel(paths.lap,beat-cues.lap,1),right};
    if(beat<cues.returnFromLap)return {action:"坐膝",royal:home,left:stance(layout.lapSeat),right,seated:true};
    if(beat<cues.descend)return {action:"回到侧边",royal:home,left:travel(paths.lapReturn,beat-cues.returnFromLap,1),right};
    if(beat<cues.dance){
      const [royalTarget,leftTarget,rightTarget]=paths.dance;
      const elapsed=beat-cues.descend;
      return {action:"下台阶",royal:travel(royalTarget,elapsed),left:travel(leftTarget,elapsed,1),
        right:travel(rightTarget,elapsed,2),standing:true};
    }
    if(beat<cues.approach){
      return {action:"跳舞",royal:stance(layout.dance[0]),left:stance(layout.dance[1]),right:stance(layout.dance[2]),
        standing:true,dance:true,step:Math.floor((beat-cues.dance)*2.2)%4};
    }
    if(beat<cues.greet)return {action:"走近",royal:travel(paths.hug[0],beat-cues.approach),left:travel(paths.hug[1],beat-cues.approach,1),
      right:stance(layout.dance[2]),standing:true};
    if(beat<cues.returnToDais)return {action:"拥抱",royal:stance(layout.greeting[0]),left:stance(layout.greeting[1]),
      right:stance(layout.dance[2]),standing:true,together:true};
    const returnElapsed=beat-cues.returnToDais;
    if(returnElapsed>=stageLimit(paths.return)) return {action:"端坐",royal:home,left,right};
    return {action:"回座",royal:travel(paths.return[0],returnElapsed),left:travel(paths.return[1],returnElapsed,1),
      right:travel(paths.return[2],returnElapsed,2),standing:true};
  }

  function render(width,height,points,stamp,animate) {
    if(epoch===null)epoch=stamp;
    if(points.holdCourt && lastStamp!==null)epoch+=Math.max(0,stamp-lastStamp);
    lastStamp=stamp;
    const elapsed=animate?Math.max(0,(stamp-epoch)/1000):0;
    const visit=workDance.at(elapsed,animate?points.working || []:[]);
    // 第 9 条（第二批）：皇帝奉派下阶面谕时，studio 给出这一刻的御驾位置，覆盖自主剧目，
    // 两位侍从留在原位；studio 同时传 holdCourt 冻结自主时钟，面谕完剧目从原拍续走（让路）。
    const royalOverride=points.royalOverride || null;
    const scenePlan=royalOverride ? {
      action:"面谕",royal:royalOverride,standing:true,
      left:stance(layout.attendants[0]),right:stance(layout.attendants[1])
    } : visit.reserved ? {
      action:visit.mode?"工位助兴":"端坐",royal:stance(layout.home),
      left:visit.cast.find(item=>item.index===0)?.pose || stance(layout.attendants[0]),
      right:visit.cast.find(item=>item.index===1)?.pose || stance(layout.attendants[1])
    } : plan(elapsed);
    const {beat}=courtClock(elapsed);
    const {action,royal,left,standing,dance,seated,together,step,dancePhase,royalPose}=scenePlan;
    // 交货时右侧侍从下台阶接奏折、转呈龙案（1090 第 10 条）：由 studio 给出她这一刻的位置，覆盖剧目里的站位。
    const courier=points.attendantOverride || null;
    const right=courier || scenePlan.right;
    const project=points.project;
    for(const name of Object.keys(measurements)) delete measurements[name];
    spriteBoxes.length=0;
    spriteCommands.length=0;
    const stature=points.scaleHeight;
    // The seated atlas includes the lower robe. Its measured crown-to-seat length is .63 of the frame.
    const seatedKing=Math.max(stature(profiles.emperor*profiles.seatedRatio/profiles.artwork.seatedEmperorCrown,royal.z),points.seatedFramingHeight);
    const kingHeight=standing?stature(profiles.emperor,royal.z):seatedKing;
    const breath=index=>1+(animate?.006*Math.sin(elapsed*Math.PI/2+index):0);
    const shift=(index)=>Math.sin(elapsed*1.5+index)*SMOOTH_LIMIT;
    let king=standing ? getPose("walk",royal.frame) : getPose("emperor",royalPose || 0);
    if(standing && royal.stair)king=getPose("royalStairs",(royal.direction==="back"?2:0)+royal.frame) || king;
    else if(standing && royal.direction==="back")king=getPose("royalBack",royal.frame) || king;
    else if(standing && royal.turning)king=getPose("turns",0) || king;
    else if(standing && ["left","right"].includes(royal.direction))king=getPose("royalSide",royal.frame) || king;
    if(dance) king=getPose("dance",step) || king;
    const paired=together && getPose("embrace");
    const sittingTogether=seated && getPose("lapPair");
    const attendantPose=(pose,side)=>{
      const actionSheet=side?"whiteStairs":"redStairs";
      const office=visit.cast.find(item=>item.index===side);
      if(side===1 && courier){
        if(pose.stair || pose.direction==="back"){const f=getPose(actionSheet,(pose.direction==="back"?0:2)+pose.frame%2);if(f)return f;}
        if(pose.walking)return getPose("walkRight",pose.frame);
        return getPose("right");
      }
      if(dance || office?.phase==="跳舞")return getPose(side?"whiteDance":"redDance",office?.step ?? step)
        || getPose(side?"right":"women");
      if(pose.stair || pose.direction==="back"){
        const stepFrame=(pose.direction==="back"?0:2)+pose.frame%2;
        const frame=getPose(actionSheet,stepFrame);
        if(frame)return frame;
      }
      if(pose.walking)return getPose(side?"walkRight":"walkLeft",pose.frame);
      return side?getPose("right"):getPose("women",seated?1:0);
    };
    const first=attendantPose(left,0),second=attendantPose(right,1);
    const switchAt=royalPose===1?3:royalPose===2?7:Infinity;
    const blend=standing || !royalPose ? 1 : Math.min(1,Math.max(0,(beat-switchAt)/.15));
    draw(seatedTransition,blend<1?getPose("emperor",royalPose-1):null,royal,project,kingHeight,0,shift(0),1-blend);
    draw(emperor,paired || sittingTogether?null:king,royal.turning?{...royal,direction:royal.turning<0?"left":"right"}:royal,project,kingHeight,
      dance?shift(0):0,royal.walking?0:shift(0),blend);
    if(!ATTENDANTS_REMOVED){
      draw(women[0],paired || sittingTogether?null:first,left,project,stature(seated?profiles.attendant*profiles.seatedRatio/profiles.artwork.seatedAttendantCrown:profiles.attendant,left.z),dance?shift(1):0,shift(1));
      draw(women[1],second,right,project,stature(profiles.attendant,right.z)*(right.walking?1:breath(2)),dance && !courier?shift(2):0,courier?0:shift(2));
    }
    if(courier?.holding && !ATTENDANTS_REMOVED){
      // 奏折：黄绫封面的折本，捧在胸前。
      const ground=projectGround(project,right.x,right.z);
      const h=stature(profiles.attendant,right.z)*ground.scale;
      spriteCommands.push({z:right.z+.01,paint(surface){
        surface.save();
        surface.translate(ground.x,ground.y-h*.56);
        surface.fillStyle="#e9c86a";surface.strokeStyle="#6b4513";surface.lineWidth=Math.max(.6,h*.006);
        surface.fillRect(-h*.07,-h*.03,h*.14,h*.06);surface.strokeRect(-h*.07,-h*.03,h*.14,h*.06);
        surface.fillStyle="#b5281c";surface.fillRect(-h*.012,-h*.03,h*.024,h*.06);
        surface.restore();
      }});
    }
    draw(embrace,paired,{...stance(layout.greeting[0]),x:-.98},project,stature(profiles.emperor,layout.greeting[0].z),0,0);
    draw(lapPair,sittingTogether,royal,project,seatedKing,0,0);
    const act=performance.at(elapsed);
    for(let index=0;index<troupe.length;index++){
      const performer=act?.dancers[index];
      if(!performer){draw(troupe[index],null,royal,project,0);continue;}
      draw(troupe[index],getPose("troupe",performer.frame),performer,project,stature(1.68,performer.z),
        act.phase==="表演"?Math.sin(elapsed*2.2+index)*.042:0,0,act.opacity);
    }
    return {spriteCommands,elapsed,action,royal,left,right,measurements,spriteBoxes,workDance:visit.mode ? {mode:visit.mode,cast:visit.cast} : null,performance:act?[act.zone.id,act.phase]:null};
  }
  return {render};
}
window.createCourtAnimation=createCourtAnimation;
window.courtBodyProfiles=profiles;
window.courtOfficerPosts=officerPosts;
window.courtProjectGround=projectGround;
window.courtSceneCalibration=calibration;
window.courtWorkerMotion=Object.freeze({deliveryRoutes,walk,createHallPatrol,roleRoute,roleTravel,createYorkieTrail,yorkieScale,pilgrimGesture,patrolFrontLimit,courierHandoff,sampleCourier,courierStops,seatErrandPlan,sampleSeatErrand,royalErrandPlan,sampleRoyalErrand,runnerPlan,sampleRunner,RUNNER_DOOR});
window.courtEventsLinkage=Object.freeze({...eventsLinkage});
window.courtZones=Object.freeze({ZONE,zoneViolation,deskBoxes,createZoneAudit,courtSeats,PILGRIM_PROPS});
window.createPatrolController=createPatrolController;

