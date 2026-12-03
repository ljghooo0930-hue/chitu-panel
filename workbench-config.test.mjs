import assert from "node:assert/strict";
import test from "node:test";
import {mkdtemp,rm,writeFile} from "node:fs/promises";
import {join,dirname,isAbsolute} from "node:path";
import {tmpdir} from "node:os";
import {loadWorkbenchConfig} from "./workbench-config.mjs";

test("服务与探针共用配置路径并相对现场配置解析",async t=>{
  const dir=await mkdtemp(join(tmpdir(),"chitu-shared-paths-"));
  t.after(()=>rm(dir,{recursive:true,force:true}));
  const path=join(dir,"example.json");
  await writeFile(path,JSON.stringify({
    sources:{ledger:"fixtures/dispatch.md"},
    operations:{originals:{"tokyo-fast-memory":"probe/bytes.log","tokyo-session-probe":"other/sessions.log"}},
    probe:{inventory:"fixtures/inventory.json"}
  }));
  const cfg=await loadWorkbenchConfig(path);
  assert.equal(cfg.sources.ledger,join(dir,"fixtures","dispatch.md"));
  assert.equal(cfg.probe.inventory,join(dir,"fixtures","inventory.json"));
  assert.equal(dirname(cfg.operations.originals["tokyo-fast-memory"]),join(dir,"probe"));
  assert.equal(dirname(cfg.operations.originals["tokyo-session-probe"]),join(dir,"other"));
  assert.ok(Object.values(cfg.sources).every(isAbsolute));
});
