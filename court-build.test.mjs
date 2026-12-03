import test from "node:test";
import assert from "node:assert/strict";
import {readFile,access} from "node:fs/promises";
import contract from "./public/workbench-contract.js";
import {courtSourceDigest} from "./court-build-inputs.mjs";
import {courtTimeline,courtClock} from "./court-timeline.mjs";

test("动画产物未落后于源文件，且登记的素材均存在",async ()=>{
  const output=await readFile(new URL("./public/court-animation.js",import.meta.url),"utf8");
  assert.equal(output.split("\n")[0],"// Court source SHA-256 "+await courtSourceDigest());
  assert.equal(new Set(contract.assets.names).size,contract.assets.names.length);
  for(const name of contract.assets.names) await access(new URL("./public/assets/"+name+".webp",import.meta.url));
});

test("五分钟时间轴完整保留巡视与剧目窗口",()=>{
  const {cycle,inspection,scene,procession}=courtTimeline;
  assert.ok(Object.values(procession).reduce((sum,item)=>sum+item,0)<=inspection);
  const runs=Math.floor((cycle-inspection)/scene);
  assert.equal(courtClock(cycle+inspection+runs*scene-1).beat,scene-1);
  assert.equal(courtClock(cycle*2).inspection,true);
});
