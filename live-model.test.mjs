import test from "node:test";
import assert from "node:assert/strict";
import vm from "node:vm";
import {readFile} from "node:fs/promises";
import {createRequire} from "node:module";
const require=createRequire(import.meta.url);
const contract=require("./public/workbench-contract.js");
const demo=require("./public/demo-data.js");
const source=await readFile(new URL("./public/live.js",import.meta.url),"utf8");

// 在一个假的浏览器环境里跑 live.js，喂给它两路接口的数据，取它算出来的模型。
async function model(operations,workbench){
  const listeners=[];
  const window={chituContract:contract,dispatchEvent(){},addEventListener(){}};
  const sandbox={window,console,Intl,Date,Math,Number,String,JSON,Map,Set,Array,Object,Promise,
    CustomEvent:class{constructor(type,init){this.type=type;this.detail=init?.detail;}},
    AbortSignal:{timeout:()=>undefined},setTimeout:()=>0,setInterval:()=>0,
    fetch:async path=>{
      const body=path.includes("operations")?operations:workbench;
      if(!body)return {ok:false,json:async()=>({})};
      return {ok:true,json:async()=>structuredClone(body)};
    }};
  vm.createContext(sandbox);
  vm.runInContext(source,sandbox);
  await new Promise(resolve=>setImmediate(resolve));
  await new Promise(resolve=>setImmediate(resolve));
  return window.chituLiveModel;
}

test("首页口径：今天干成按北京时间 0 点起算、跟昨天同时刻比；警报只挂 2 小时内",async()=>{
  const {operations,workbench}=demo.build();
  const m=await model(operations,workbench);
  assert.equal(m.doneToday.length,operations.sections.release.data.filter(row=>row.accepted && Date.parse(row.finalAt)>=m.today).length);
  assert.ok(m.doneToday.every(row=>row.at>=m.today && row.at<=m.now));
  const yesterday=operations.sections.release.data.filter(row=>row.accepted && Date.parse(row.finalAt)>=m.today-86400000 && Date.parse(row.finalAt)<=m.now-86400000).length;
  assert.equal(m.doneYesterday,yesterday);
  // 示例里「会话下线」25 分钟前 → 警报；「等老板二选一」2 小时 43 分 → 卡住，且排最前（卡得最久的在上）。
  assert.equal(JSON.stringify(m.alerts.map(a=>a.kind)),JSON.stringify(["session"]));
  assert.equal(m.stuck[0].who,"老板");
  assert.equal(m.working.length,workbench.running.length);
  assert.ok(m.working.every(w=>w.step.startsWith("第 ")));
});

test("缺源不拿 0 顶替：发布链读不到时「今天干成」为空，不是 0",async()=>{
  const {operations,workbench}=demo.build();
  operations.sections.release={state:"missing",updatedAt:null,maxAge:60,data:null,message:"缺完整发布队列及逐单终验证据"};
  const m=await model(operations,workbench);
  assert.equal(m.doneToday,null);
  assert.equal(m.doneYesterday,null);
  assert.ok(m.gaps.includes("release"));
});

test("超过 2 小时的会话下线从警报挪进卡住，标明卡了多久",async()=>{
  const {operations,workbench}=demo.build();
  const dead=operations.sections.sessions.data.find(row=>row.state==="dead");
  dead.updatedAt=new Date(Date.now()-3*3600000).toISOString();
  const m=await model(operations,workbench);
  assert.equal(m.alerts.length,0);
  const moved=m.stuck.find(item=>item.fromAlert);
  assert.ok(moved && moved.where.includes("会话下线"));
  assert.ok(m.now-moved.since>2*3600000);
});

test("两路接口都读不到：在干、卡住、今天干成全为空，页面显示暂无",async()=>{
  const m=await model(null,null);
  assert.equal(m.working,null);
  assert.equal(m.stuck,null);
  assert.equal(m.doneToday,null);
  assert.equal(m.failed,true);
});
