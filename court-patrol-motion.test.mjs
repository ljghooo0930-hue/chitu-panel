
import {test} from "node:test";
import assert from "node:assert/strict";
import {buildPatrol,samplePatrol,createPatrolController} from "./court-patrol-motion.mjs";
const home={x:0,z:-2.4};
const visits=[{name:"work4",x:-13.4,z:-.5},{name:"云端 Codex 02",x:6.6,z:-2.92}];
const dist=(a,b)=>Math.hypot(a.x-b.x,(a.z-b.z)/(2/3));

test("turning slows the entire formation and escorts never jump to the new heading",()=>{
 const run=buildPatrol(home,visits);
 let previous=samplePatrol(run,0);
 const headings=new Set();
 let peak=0,turns=0;
 for(let t=50;t<run.ms;t+=50) {
   const next=samplePatrol(run,t);
   for(const [i,person] of [next.lead,...next.escorts].entries()) {
     const speed=dist(person,[previous.lead,...previous.escorts][i])/.05;
     peak=Math.max(peak,speed);
   }
   if(next.lead.direction!==previous.lead.direction)turns++;
   headings.add(next.lead.direction);
   previous=next;
 }
 assert.ok(turns>=4);
 assert.ok(headings.has("front")&&headings.has("back")&&headings.has("left")&&headings.has("right"));
 assert.ok(peak<2.6,"guard formation peak "+peak);
});

test("arrived squad holds a stable pose at the work station",()=>{
 const run=buildPatrol(home,visits);
 const stop=run.tracks[0].ms;
 const a=samplePatrol(run,stop+220),b=samplePatrol(run,stop+1100);
 assert.equal(a.station,"work4");
 assert.equal(a.lead.moving,false);
 assert.deepEqual(a,b);
 assert.ok(a.escorts.every(escort=>Math.abs(escort.z-a.lead.z)>.16));
});

test("changing source while traveling does not reset the current position",()=>{
 const controller=createPatrolController(home);
 controller.setVisits(visits);
 let before;
 for(let i=0;i<45;i++)before=controller.tick(65);
 controller.setVisits(visits.slice(1));
 const after=controller.tick(65);
 assert.ok(dist(before.lead,after.lead)<.10);
 assert.ok(dist(home,after.lead)>1);
 assert.deepEqual(controller.tick(0),after);
});


test("replans at the next stop and skips obsolete visits without moving anyone offscreen",()=>{
 const c=createPatrolController(home);
 c.setVisits(visits);
 for(let i=0;i<33;i++)c.tick(100);
 c.setVisits([{name:"新工位",x:5.4,z:2.5}]);
 let recent=c.tick(),stopNames=new Set();
 for(let i=0;i<650;i++){
   const current=c.tick(100);
   assert.ok(dist(recent.lead,current.lead)<.125);
   assert.ok(current.escorts.every((actor,index)=>dist(actor,recent.escorts[index])<.28));
   if(current.station)stopNames.add(current.station);
   if(stopNames.has("新工位"))break;
   recent=current;
 }
 assert.ok(stopNames.has("work4"));
 assert.ok(stopNames.has("新工位"));
 assert.equal(stopNames.has("云端 Codex 02"),false);
});
