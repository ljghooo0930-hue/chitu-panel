import test from "node:test";
import assert from "node:assert/strict";
import {createHash} from "node:crypto";
import {readFile} from "node:fs/promises";
import measured from "./court-sprite-measurements.json" with {type:"json"};
import contract from "./workbench-contract.js";

test("已准入图集逐帧满足高度、底边、脚位门槛并核对内容指纹",async ()=>{
  for(const [name,atlas] of Object.entries(measured.atlases)){
    assert.equal(contract.assets.file(name),atlas.file);
    const bytes=await readFile(new URL("./assets/"+atlas.file,import.meta.url));
    assert.equal(createHash("sha256").update(bytes).digest("hex"),atlas.sha256,name);
    assert.equal(atlas.poses.length,atlas.cells);
    const range=key=>{const xs=atlas.poses.map(p=>p[key]);return Math.max(...xs)-Math.min(...xs);};
    assert.ok(range("height")/Math.min(...atlas.poses.map(p=>p.height))<=.03,name);
    assert.ok(range("bottomGap")<=2,name);
    assert.ok(range("footX")/atlas.cellWidth<=.05,name);
  }
});
test("步幅源于侧向触地帧的鞋底跨距",()=>{
  for(const record of Object.values(measured.walking)){
    const order=record.contactMeters.slice().sort((a,b)=>a-b);
    const lo=order[Math.floor((order.length-1)/2)],hi=order[Math.floor(order.length/2)];
    assert.ok(order.length>0 && record.frameFeet.length===4);
    assert.equal(record.cycleMeters,Math.round((lo+hi)*1e4)/1e4);
  }
});
test("单帧校准逐帧满足目标高、脚底贴地并核对内容指纹",async ()=>{
  for(const [name,frame] of Object.entries(measured.frames ?? {})){
    assert.equal(contract.assets.file(name),frame.file);
    const bytes=await readFile(new URL("./assets/"+frame.file,import.meta.url));
    assert.equal(createHash("sha256").update(bytes).digest("hex"),frame.sha256,name);
    assert.equal(frame.poses.length,1,name);
    const [pose]=frame.poses;
    assert.ok(pose.bottomGap>=3 && pose.bottomGap<=5,name);
    if(frame.kind==="pose"){
      assert.ok(pose.height>=100 && pose.height<=390,name);
    }else{
      assert.ok(Math.abs(pose.height-frame.target)<=1,name);
    }
  }
});
