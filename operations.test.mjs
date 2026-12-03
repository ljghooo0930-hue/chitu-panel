import test from "node:test";
import assert from "node:assert/strict";
import {mkdtemp,writeFile,rm} from "node:fs/promises";
import {join} from "node:path";
import {tmpdir} from "node:os";
import {createOperations,roles} from "./operations.mjs";
import contract from "./public/workbench-contract.js";

const updatedAt=new Date(Date.now()-1000).toISOString();
const since=new Date(Date.now()-12000).toISOString();
const dueAt=new Date(Date.now()+100000).toISOString();
const ref={source:"original",line:1};
const samples={
  roles:[{name:roles[0],state:"idle",task:"核对",blocker:null,activityAt:since,updatedAt,ref}],
  sessions:[{name:"work3-new",state:"alive",updatedAt,ref}],
  memory:{availableMiB:1535,updatedAt,ref},
  gates:[{name:"终验",ref}],
  waiting:[{id:"1",title:"等待回执",owner:"史官",since,dueAt,level:0,ref}],
  release:[{id:"1",title:"示例",stage:"排队",ref}]
};

for(const [key,data] of Object.entries(samples)) {
  test(key+" 接受有原文定位的样本，拒绝缺行定位",async t=>{
    const dir=await mkdtemp(join(tmpdir(),"chitu-operations-"));
    t.after(()=>rm(dir,{recursive:true,force:true}));
    const file=join(dir,"original.txt");
    await writeFile(file,"用于定位的台账原文");
    const original={original:file};
    for(const hasRef of [true,false]) {
      const rows=structuredClone(data);
      if(!hasRef) delete (Array.isArray(rows)?rows[0]:rows).ref;
      const monitor=createOperations({originals:original,readNative:section=>section===key?{data:rows,updatedAt,ref}:null});
      const group=(await monitor.read()).sections[key];
      assert.equal(group.state,hasRef?"ok":"invalid");
      if(hasRef) assert.equal((Array.isArray(group.data)?group.data[0]:group.data).ref.line,1);
    }
  });
}
test("席位登记唯一，里昂及历史别名可定位",()=>{
  assert.equal(new Set(contract.roster.map(seat=>seat.id)).size,contract.roster.length);
  for(const {id,keys} of contract.roster)
    for(const key of [id,...keys]) assert.equal(contract.seatFor(key),id);
  assert.equal(contract.seatFor("LEON#6"),"LEON#6");
  assert.equal(contract.seatFor("本地 Codex#6"),"亲妈 6");
  assert.equal(contract.seatFor("LEON#7"),null);
  assert.equal(contract.seatFor("wb#1"),contract.examRoom.seat);
});

test("工位按官服朝代使用固定名臣姓名，全场不重名",()=>{
  const names=[];
  for(const group of contract.groups){
    const dynasty=group.dress[1];
    const ids=group.liveNames || contract.roster.filter(seat=>seat.keys.some(key=>key.startsWith(group.title+"#"))).map(seat=>seat.id);
    assert.ok(ids.length);
    for(const id of ids){
      const name=contract.courtName(id);
      assert.ok(contract.officialsByDynasty[dynasty].includes(name),group.title+" "+id+" "+name);
      names.push(name);
    }
  }
  assert.equal(names.length,contract.roster.length+1);
  assert.equal(new Set(names).size,names.length);
  assert.equal(contract.courtName("主会话"),"房玄龄");
  assert.equal(contract.courtName("亲妈 1"),"张居正");
});

test("每队有独立的朝代、品阶与服装，坐直和休息使用成对素材",()=>{
  const styles=contract.groups.map(group=>group.dress);
  assert.equal(new Set(styles.map(([id])=>id)).size,contract.groups.length);
  assert.deepEqual([...new Set(styles.map(([,dynasty])=>dynasty))].sort(),["唐","宋","明","清"].sort());
  for(const style of styles){
    assert.equal(style.length,4);
    for(const name of contract.dressAssets(style))assert.ok(contract.assets.names.includes(name));
  }
});
