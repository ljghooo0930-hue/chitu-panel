import test from "node:test";
import assert from "node:assert/strict";
import {spawn} from "node:child_process";
import {once} from "node:events";
import {mkdtemp,writeFile,rm} from "node:fs/promises";
import {join} from "node:path";
import {tmpdir} from "node:os";

test("服务启动、独立静态资源和两路只读接口", {timeout:10000}, async t=>{
  const dir=await mkdtemp(join(tmpdir(),"chitu-http-"));
  t.after(()=>rm(dir,{recursive:true,force:true}));
  const config=join(dir,"config.json");
  await writeFile(config,JSON.stringify({port:0,refreshSeconds:19,basePath:"/chitu"}));
  const child=spawn(process.execPath,["server.mjs"],{env:{...process.env,CHITU_CONFIG:config}});
  t.after(()=>{ child.kill(); });
  const [data]=await once(child.stdout,"data");
  const address=data.toString().match(/http:\/\/127\.0\.0\.1:\d+\//)[0];
  assert.equal((await fetch(address)).status,404);
  const root=address+"chitu/";
  for(const route of ["","screen","screen/","workbench-contract.js","assets/court-journey-zhu-seated.webp"])
    assert.equal((await fetch(root+route)).status,200,route);
  for(const route of ["api/operations","api/workbench"]){
    const response=await fetch(root+route);
    assert.equal(response.status,200);
    assert.equal((await response.json()).refreshSeconds,19);
  }
  assert.equal((await fetch(root+"assets/missing.webp")).status,404);
  assert.equal((await fetch(root+"config.default.json")).status,404);
  const url=root+"assets/court-journey-zhu-seated.webp";
  const first=await fetch(url);
  const etag=first.headers.get("etag");
  assert.ok(etag);
  assert.equal((await fetch(url,{headers:{"If-None-Match":etag}})).status,304);
});
