import assert from "node:assert/strict";
import { test } from "node:test";
import { mkdtemp, readFile, rename, rmdir, unlink, utimes, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createHash } from "node:crypto";
import { createReader,parseDispatch } from "./ledger.mjs";

const open = "## 当前待办\n| 单号 | 单名 | 状态 | 槽号 |\n|---|---|---|---|\n| A1 | 核查任务 | 在办 | CO#2 |\n| A2 | 等裁任务 | 暂停 | — |\n| A3 | 关闭任务 | 已结 | — |\n| A4 | 作废任务 | 作废 | — |";
const echo = "| 单名 | 通道 | 派出时刻 | 接单凭据 | 开工凭据 | 交货凭据 | 状态 |\n|---|---|---|---|---|---|---|\n| A1 | CO | 01:00 | 01:02 | 01:05 | 无 | 在跑｜进度 4/10 |";
const now = Date.parse("2026-12-02T01:44:00+08:00");

test("615 structured section uses the named ledger and rejects ambiguous narratives",()=>{
  assert.equal(parseDispatch(open).length,2);
  assert.throws(()=>parseDispatch(open.replace("暂停","等派")),/615/);
  assert.throws(()=>parseDispatch("## 待派登记\n| 随意 | 一笔 | 在办 |"),/615/);
  assert.throws(()=>parseDispatch(open.replace("| A2 |","| A1 |")),/重复单号/);
  assert.deepEqual(parseDispatch("## 当前待办\n\n暂无。"),[]);
});

test("one read keeps source ownership, reports outages, and leaves all hashes unchanged",async t=>{
  const dir=await mkdtemp(join(tmpdir(),"chitu-batch1-"));
  const names=["ledger","echo","alerts","slots","registry","duplicates"];
  const paths=Object.fromEntries(names.map(key=>[key,join(dir,key+".txt")]));
  const backup=join(dir,"hidden-ledger.txt");
  t.after(async()=>{
    for(const file of [...Object.values(paths),backup]) await unlink(file).catch(()=>{});
    await rmdir(dir);
  });
  const values={
    ledger:open,echo,
    alerts:"- 2026-12-01 01:43｜一级｜已出窗口｜旧\n- 2026-12-01 01:44｜一级｜窗口边界｜在内\n- 2026-12-02 01:40｜催动｜A1｜催动落账",
    slots:JSON.stringify({slots:{"CO#2":{state:"占用",order:"A1"},"T1":{state:"占用",order:"另一个未进台账的槽位单"},"CO#1":{state:"空闲"}}}),
    registry:JSON.stringify({"A1":{line:"CO",kind:"task",at:"2026-12-02 01:00:00"}}),
    duplicates:JSON.stringify({"A1-duplicate":{}})
  };
  for(const key of names) {
    await writeFile(paths[key],values[key]);
    await utimes(paths[key],new Date(now-5000),new Date(now-5000));
  }
  const hashes=()=>Promise.all(names.map(async key=>createHash("sha256").update(await readFile(paths[key])).digest("hex")));
  const before=await hashes();
  const reader=createReader(paths);
  const good=await reader(now);
  assert.deepEqual(good.counts,{pending:2,running:1,alerts:1,duplicates:1}); // alerts 只数一级/二级真超时行，夹具里催动行不计（纪委 2026-12-03 口径）
  assert.deepEqual(good.running[0].echo.progress,[4,10]);
  assert.equal(good.running[0].echo.started,"01:05");
  assert.equal(good.slots.length,3);
  assert.equal(good.registry[0].name,"A1");
  assert.deepEqual(await hashes(),before);

  await rename(paths.ledger,backup);
  const missing=await reader(now);
  assert.equal(missing.sources.ledger.state,"missing");
  assert.equal(missing.sources.ledger.updatedAt,good.sources.ledger.updatedAt);
  assert.equal(missing.counts.pending,null);
  assert.equal(missing.counts.running,null);
  assert.equal(missing.counts.alerts,1); // 同上：一级/二级口径
  await rename(backup,paths.ledger);
  await unlink(paths.duplicates);
  const stale=await reader(now+20*60*1000);
  assert.equal(stale.sources.duplicates.state,"absent");
  assert.equal(stale.counts.duplicates,0);
  assert.equal(stale.sources.echo.state,"stale");
  assert.equal(stale.sources.slots.state,"stale");
  assert.equal(stale.sources.ledger.state,"ok");
  assert.equal(stale.running[0].echo,null);
  assert.deepEqual(stale.slots,[]);
});

