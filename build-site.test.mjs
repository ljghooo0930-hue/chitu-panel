import test from "node:test";
import assert from "node:assert/strict";
import {readFile} from "node:fs/promises";
import {buildSite} from "./build-site.mjs";
import contract from "./public/workbench-contract.js";

test("部署页由参数化骨架生成且岗位别名一致",async()=>{
  await buildSite({check:true});
  assert.equal(contract.roleFor("幕僚"),"主聊天（幕僚）");
  const data=JSON.parse(await readFile(new URL("./public/roles.json",import.meta.url),"utf8"));
  const generated=await readFile(new URL("./public/role-registry.js",import.meta.url),"utf8");
  assert.ok(generated.includes(JSON.stringify(data)));
});
