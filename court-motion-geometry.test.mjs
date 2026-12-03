
import {test} from "node:test";
import assert from "node:assert/strict";
import {layout,paths,walk,courtClock,profiles,surfaces,groundSurface,officerPosts} from "./court-motion-geometry.mjs";

test("routes avoid the dragon desk and traverse each stair on their assigned lane",()=>{
  const {desk,stairs}=layout;
  for(const track of [...paths.dance,...paths.return,...paths.hug,paths.lap,paths.lapReturn,paths.inspection,paths.inspectionReturn]){
    for(let tick=0;tick<=250;tick++){
      const p=walk(track,tick/10,25);
      assert.ok(!(p.x>desk.minX && p.x<desk.maxX && p.z>desk.back && p.z<desk.front),JSON.stringify(p));
      assert.ok(p.lift>=0 && p.lift<=.035);
    }
  }
  for(const path of [paths.dance[0],paths.dance[1],paths.dance[2],paths.inspection]){
    assert.equal(path.spans.filter(leg=>leg.stair).length,stairs.length-1);
  }
});

test("walking arrives at a grounded, fixed stance and inspection cannot cut a scene in half",()=>{
  assert.deepEqual(walk(paths.dance[0],14,14),{...layout.dance[0],frame:0,walking:false,facing:1,lift:0});
  assert.deepEqual(courtClock(299.9),{beat:0,inspection:false});
  assert.deepEqual(courtClock(300),{beat:0,inspection:true});
  assert.deepEqual(courtClock(360),{beat:0,inspection:false});
  assert.deepEqual(courtClock(599.9),{beat:0,inspection:false});
  assert.deepEqual(courtClock(600),{beat:0,inspection:true});
});

test("stature profiles, seated ratio and tread height order are the documented metric values",()=>{
  assert.deepEqual([profiles.emperor,profiles.minister,profiles.discipline,profiles.guard,profiles.escort,profiles.attendant,profiles.officer,profiles.historian,profiles.salvage],[1.75,1.72,1.72,1.75,1.72,1.71,1.70,1.70,1.70]);
  assert.equal(profiles.seatedRatio,.52);
  assert.ok(profiles.schnauzer>profiles.yorkie*2);
  assert.deepEqual(surfaces.steps.map(step=>groundSurface((step.fromZ+step.toZ)/2).height),[.66,.44,.22,0]);
  assert.ok(paths.dance[0].points.some(p=>p.x>layout.desk.maxX && p.z>layout.desk.back));
});

test("both court officers are stationed on the top tread clear of the desk and processional lane",()=>{
 const {minister,discipline}=officerPosts;
 for(const p of [minister,discipline]){
   assert.equal(groundSurface(p.z),surfaces.steps[0]);
   assert.ok(p.z>layout.desk.front);
   assert.ok(Math.abs(p.x)>3.3);
 }
 assert.equal(minister.z,discipline.z);
});
