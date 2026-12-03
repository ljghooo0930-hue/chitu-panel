
import {test} from "node:test";
import assert from "node:assert/strict";
import {createPerformanceSchedule,performanceZones} from "./court-troupe.mjs";
test("one rotating court troupe enters each five-minute interval and exits",()=>{
 const show=createPerformanceSchedule(723);
 assert.equal(show.at(299),null);
 const places=new Set();
 for(let i=1;i<=5;i++){
   const base=i*300;
   assert.equal(show.at(base+2).phase,"入场");
   assert.equal(show.at(base+12).phase,"表演");
   assert.equal(show.at(base+29).phase,"退场");
   assert.equal(show.at(base+35),null);
   places.add(show.at(base+12).zone.id);
   assert.equal(show.at(base+12).dancers.length,3);
 }
 assert.equal(places.size,performanceZones.length);
 assert.notEqual(show.at(5*300+12).zone.id,show.at(6*300+12).zone.id);
});
