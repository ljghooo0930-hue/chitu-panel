import test from "node:test";
import assert from "node:assert/strict";
import {createWorkDanceSchedule} from "./court-work-dance.mjs";
import {layout} from "./court-motion-geometry.mjs";

const workers=[
  {id:"east",x:6,z:.5,groupX:5},
  {id:"west",x:-6,z:1.4,groupX:-5},
  {id:"too-far",x:12,z:9,groupX:10}
];

test("在办工位助兴轮换单人、双人同跳和分开跳，巡视期间让路",()=>{
  const schedule=createWorkDanceSchedule(()=>.05);
  const seen=new Map();
  const starts=new Set();
  for(let tick=0;tick<3200;tick++){
    const elapsed=tick/4;
    const current=schedule.at(elapsed,workers);
    const phase=elapsed%300;
    if(elapsed>=300 && phase<60)assert.equal(current.reserved,false);
    if(!current.mode)continue;
    assert.ok(current.cast.every(dancer=>Math.abs(dancer.pose.x)<15 && dancer.pose.z<=7.42));
    assert.ok(current.cast.every(dancer=>dancer.id!=="too-far"));
    if(current.cast.every(person=>person.phase==="跳舞"))seen.set(current.mode,current.cast);
    if(current.cast.every(person=>Math.abs(person.pose.x-layout.attendants[person.index].x)<1e-8 &&
      Math.abs(person.pose.z-layout.attendants[person.index].z)<1e-8))starts.add(current.mode);
  }
  assert.equal(seen.get("单人").length,1);
  assert.equal(new Set(seen.get("双人同跳").map(item=>item.id)).size,1);
  assert.equal(new Set(seen.get("分开跳").map(item=>item.id)).size,2);
  assert.equal(starts.size,3);
});

test("闲置工位没有演出，离席回位仍走连续路径",()=>{
  const schedule=createWorkDanceSchedule(()=>0);
  assert.equal(schedule.at(5,[]).reserved,false);
  schedule.at(6,[workers[0]]);
  for(let i=25;i<240;i++){
    const t=i/4;
    const state=schedule.at(t,[]);
    assert.ok(state.cast.every(performer=>performer.phase!=="跳舞"));
  }
});
