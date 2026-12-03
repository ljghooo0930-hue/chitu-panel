import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, readFile, unlink, rmdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { createHash } from "node:crypto";
import { parseMemory,parseWaiting,parseRegistryMarkdown,unqualifiedVerdict,readNative } from "./native-sources.mjs";
import { readProbe } from "./deploy/tokyo-probe.mjs";
import { createReader } from "./ledger.mjs";
import { createOperations } from "./operations.mjs";

const doc=(text,updatedAt=new Date().toISOString())=>({lines:text.split("\n"),updatedAt});
const head="| 编号 | 起时 | 等待事项 | 等谁/主人 | 时钟状态 | 备注 |\n|---|---|---|---|---|---|";
const formatMemory=(epoch,bytes,tier)=>[
  "status=ok","measured_at="+new Date(epoch*1000).toISOString().slice(0,19).replace("T"," ")+" UTC",
  "measured_epoch="+epoch,"disk_avail=44485783552","mem_avail="+bytes,"mem_free=195457024","mem_tier="+tier,
  "last_wake=1796204378","last_wake_t2=0","last_wake_t3=0"
].join("\n");

test("现行 UTC 状态文件保留字节、档位和原行",()=>{
  const current=parseMemory(doc(formatMemory(1796205113,1810247680,0)));
  assert.equal(current.updatedAt,"2026-12-02T09:51:53.000Z");
  assert.equal(current.data.availableMiB,1810247680/1048576);
  assert.deepEqual(current.data.ref,{source:"tokyo-memory",line:5});
  assert.throws(()=>parseMemory(doc(formatMemory(1796205113,1810247680,0).replace("09:51:53","09:52:00"))),/对不上/);
});

test("等待未结、白名单与验证后移到已结按实账行分别读取",()=>{
  const parsed=parseWaiting(doc("# 等待登记（安灯板底账）\n## 未结等待\n"+head+
    "\n| W-1 | 2026-12-02 17:00 | 等发布 | 等东京；主人＝纪委 | 非白名单，已升 2 级 | 已报一次 |\n"+
    "| W-2 | 2026-12-02 17:10 | 白名单等待 | 主人＝宰相 | 白名单第 1 条 | 处置中 |\n\n"+
    "## 已结\n"+head+"\n| W-3 | 2026-12-02 16:55 | 已结 | 纪委 | 已结 | 已核 |\n\n"+
    "## 等待事件补登记\n"+head+"\n| W-4 | 2026-12-02 16:55 | 补录 | 纪委 | 已核 | 仅备注 |\n"));
  assert.equal(parsed.data[0].dueAt,"2026-12-02T09:30:00.000Z");
  assert.equal(parsed.data[0].owner,"纪委");
  assert.equal(parsed.data[1].exempt,true);
  assert.equal(parsed.data[1].dueAt,null);
  assert.deepEqual(parsed.data.map(row=>row.id),["W-1","W-2","W-3"]);
  assert.equal(parsed.data[2].resolved,true);
});

test("Markdown 登记按分节读取；有保留的结单不可算终验通过",()=>{
  const rows=parseRegistryMarkdown("# 派单三分钟看守登记\n\n## D12（核查任务，派单 17:20:21）\n接单：已核\n");
  assert.equal(rows[0].sourceLine,3);
  assert.equal(rows[0].at,"17:20:21");
  assert.equal(unqualifiedVerdict(["## 结论：过（行为待实案）","## 未验","暂无"],0),false);
  assert.equal(unqualifiedVerdict(["## 结论：过","## 未验","需真机"],0),false);
  assert.equal(unqualifiedVerdict(["## 结论：过","## 未验","暂无"],0),true);
});

test("底层 pane 仍在时，工作进程退出也能区分于查询失败",()=>{
  const epoch=Math.floor(Date.now()/1000);
  const inventory={"主会话":{tmux:"main",processNames:["worker"]},"槽一":{tmux:"one",processNames:["worker"]}};
  const source=[
    "EPOCH|"+epoch,"MEM|798720","PANES|complete","main|80|0","one|90|0","PROCESS|complete",
    "PROC|80|1|bash","PROC|90|1|bash","PROC|91|90|worker","END|complete"
  ].join("\n");
  const result=readProbe(source,inventory);
  assert.deepEqual(result.sessions.map(row=>row.state),["dead","alive"]);
  assert.deepEqual(readProbe(source.replace("PROCESS|complete","PROCESS|unknown"),inventory).sessions.map(row=>row.state),["unknown","unknown"]);
  assert.deepEqual(readProbe(source.replace("PANES|complete","PANES|unknown"),inventory).sessions.map(row=>row.state),["unknown","unknown"]);
});

test("实际 JSON 缺失才改读 Markdown，直读受控来源且保持哈希",async t=>{
  const folder=await mkdtemp(join(tmpdir(),"chitu-installed-"));
  const records={};
  async function write(key,body) {
    const file=records[key]||join(folder,key);
    records[key]=file;
    await writeFile(file,body);
    return file;
  }
  t.after(async()=>{for(const file of Object.values(records)) await unlink(file).catch(()=>{});await rmdir(folder);});
  const folderMissing=join(folder,"not-present");
  const registry=await write("registry.md","# 派单三分钟看守登记\n## D1（核查，派单 17:20:00）\n");
  const paths=Object.fromEntries(["ledger","echo","alerts","slots","registry","duplicates"].map(key=>[key,folderMissing]));
  const reader=createReader(paths,{registryMarkdown:registry});
  assert.equal((await reader()).registry[0].name,"核查");
  paths.registry=await write("inactive.json","{bad");
  assert.equal((await reader()).sources.registry.state,"invalid");
  await write("inactive.json",'{"JSON 首选":{"at":"17:21:00"}}');
  assert.equal((await reader()).registry[0].name,"JSON 首选");

  const epoch=Math.floor(Date.now()/1000);
  const memory=await write("tokyo-host-metrics.state",formatMemory(epoch,780*1048576,2));
  const valid=await write("tokyo-sessions.log","measured_at="+new Date(epoch*1000).toISOString()+
    "\nsession|主会话|dead|"+new Date(epoch*1000).toISOString()+"|进程已退出\n");
  const config={originals:{"tokyo-memory":memory,"tokyo-session-probe":valid,"registry-md":registry},readNative};
  const hash=async()=>Promise.all([memory,valid,registry].map(async file=>createHash("sha256").update(await readFile(file)).digest("hex")));
  const before=await hash();
  const operations=createOperations(config);
  const snapshot=await operations.read();
  assert.equal(snapshot.sections.memory.data.availableMiB,780);
  assert.equal(snapshot.sections.sessions.data[0].state,"dead");
  assert.equal(snapshot.sections.gates.state,"missing");
  assert.equal(snapshot.sections.release.state,"missing");
  const origin=new URL(snapshot.sections.memory.data.ref.url,"http://localhost/");
  const raw=await operations.evidence(...["source","line","sha"].map(key=>origin.searchParams.get(key)));
  assert.match(raw.text,/mem_avail=/);
  assert.deepEqual(await hash(),before);
});

test("有结论也须四类证据齐，否则留待终验",async t=>{
  const folder=await mkdtemp(join(tmpdir(),"chitu-final-"));
  const source=join(folder,"发布终验.md"),feed=join(folder,"发布队列.json");
  t.after(async()=>{await unlink(source);await unlink(feed);await rmdir(folder);});
  await writeFile(source,["# 发布验结单","## 结论：过","## 未验","暂无","## 逐项核对",
    "合入收据 abc","全量门完成","发布门完成","部署与上传完成"].join("\n"));
  const proof=line=>({source:"final",line});
  const at=new Date().toISOString();
  const final={result:"passed",at,ref:proof(2)};
  const evidence={merge:proof(6),fullGate:proof(7),releaseGate:proof(8),deployment:proof(9)};
  await writeFile(feed,JSON.stringify({updatedAt:at,ref:proof(1),data:[
    {id:"A",title:"候选 A",stage:"已部署",ref:proof(1),final,evidence},
    {id:"B",title:"候选 B",stage:"已部署",ref:proof(1),final,evidence:{...evidence,deployment:null}}
  ]}));
  const monitor=createOperations({feeds:{release:feed},originals:{final:source}});
  const {sections}=await monitor.read();
  assert.deepEqual(sections.release.data.map(row=>[row.accepted,row.awaiting]),[[true,false],[false,true]]);
});

