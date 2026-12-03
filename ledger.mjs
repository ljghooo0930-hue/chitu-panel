import ledgerSchema from "./ledger-schema.json" with {type:"json"};
import {slotModel} from "./slot-model.mjs";
import { open } from "node:fs/promises";
import { basename } from "node:path";
import { parseRegistryMarkdown } from "./native-sources.mjs";

const minute = 60_000;
const maxBytes = 8 * 1024 * 1024;
const current = /^当前待办(?:[（(].*[）)])?$/;
const phases = [
  [/^(?:在办|在跑|已开工|已交待核)(?:$|[（(\s：:｜])/u, "running"],
  [/^(?:停|停手|暂停|等裁|已退回待接手)(?:$|[（(\s：:｜])/u, "paused"],
  [/^(?:等放行|待放行)(?:$|[（(\s：:｜])/u, "waiting"]
];
const finished = /^(?:作废|已作废|已关|已结|已结单|已销账)(?:$|[（(\s：:｜，,])/u;

const formatter = new Intl.DateTimeFormat("sv-SE", {
  timeZone: "Asia/Shanghai", year: "numeric", month: "2-digit", day: "2-digit",
  hour: "2-digit", minute: "2-digit", hourCycle: "h23"
});

function beijing(time) {
  return formatter.format(time);
}

function record(value) {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function first(value) {
  return typeof value === "string" ? value.trim() : "";
}

function cells(line) {
  if (!line.trim().startsWith("|")) return [];
  return line.trim().replace(/^\||\|$/g, "").split(/(?<!\\)\|/u)
    .map(value => value.trim().replace(/\\\|/g,"|"));
}

const evidenceLine=Symbol("original row");
function withLine(value,index) {
  Object.defineProperty(value,evidenceLine,{value:index});
  return value;
}
function table(lines, schemaKey, offset=0) {
  const {required,anyColumns=[]}=ledgerSchema[schemaKey];
  const start = lines.findIndex(line => required.every(key => cells(line).includes(key)));
  if (start < 0 || !cells(lines[start + 1] || "").every(cell => /^:?-{2,}:?$/.test(cell)) || !cells(lines[start + 1] || "").length) {
    throw new Error(schemaKey+" 缺表头字段 "+required.join("、")+" 或分隔行");
  }
  const fields = cells(lines[start]);
  for(const aliases of anyColumns) if(!aliases.some(name=>fields.includes(name))) throw new Error(schemaKey+" 缺字段 "+aliases.join("／"));
  if (new Set(fields).size!==fields.length) throw new Error("表格有重复列名");
  const records = [];
  for (const [index,line] of lines.slice(start + 2).entries()) {
    if (!line.trim().startsWith("|")) break;
    const row = cells(line);
    if (row.length !== fields.length) throw new Error("表格的列数不一致");
    records.push(withLine(Object.fromEntries(fields.map((field,i) => [field,row[i]])),offset+start+index+3));
  }
  return records;
}

export function parseDispatch(text) {
  const rows = text.split(/\r?\n/);
  const begin = rows.findIndex(line => /^##\s+/.test(line) && current.test(line.replace(/^##\s+/,"").trim()));
  if (begin < 0) throw new Error("台账未提供结构化「当前待办」节，无法按 615 核实待办和在办");
  const following = rows.slice(begin + 1);
  const next = following.findIndex(line => /^#{1,2}\s+/.test(line));
  const section = following.slice(0,next<0 ? undefined : next);
  if (!section.some(line => line.trim().startsWith("|")) && section.some(line => /^(?:暂无|当前待办[:：]\s*0)\s*[。.]?$/.test(line.trim()))) return [];
  const entries = table(section,"dispatch",begin+1);
  const seen = new Set();
  const open = [];
  for (const row of entries) {
    const name = row["单名"] || row["任务"] || "";
    const id = row["单号"] || name;
    const status = row["状态"].replaceAll("**","").trim();
    if (finished.test(status)) continue;
    const phase = phases.find(([pattern]) => pattern.test(status))?.[1];
    if (!id || !name || !phase) throw new Error("「当前待办」存在未识别状态或缺少单名，615 口径待核");
    if (seen.has(id)) throw new Error("「当前待办」有重复单号，无法核实唯一计数");
    seen.add(id);
    open.push(withLine({id,name,status,phase,slot: row["槽号"] || row["槽"] || "", time:row["落行时刻"] || row["派出时刻"] || ""},row[evidenceLine]));
  }
  return open;
}

export function parseEcho(text) {
  const rows = table(text.split(/\r?\n/),"echo");
  const fence = text.match(/^\s*\x60{3}json\s*\r?\n([\s\S]*?)^\s*\x60{3}\s*$/m);
  const parameters = fence ? JSON.parse(fence[1]) : [];
  if (!Array.isArray(parameters)) throw new Error("回音表 JSON 参数不是数组");
  const param = new Map(parameters.filter(record).map(row => [row.name,row]));
  return new Map(rows.map(row => {
    const detail = param.get(row["单名"]) || {};
    const match = row["状态"].match(/进度\s*(\d+)\s*\/\s*(\d+)/);
    return [row["单名"],{
      state:row["状态"],
      progress:match && +match[2]>0 && +match[1]<=+match[2] ? [Number(match[1]),Number(match[2])] : null,
      dispatch:first(detail.dispatch) || row["派出时刻"],
      accepted:row["接单凭据"], started:row["开工凭据"], delivered:row["交货凭据"]
    }];
  }));
}

export function parseAlerts(text, now) {
  const pattern=new RegExp(ledgerSchema.alerts.pattern,"u");
  const rows = [];
  for (const [index,raw] of text.split(/\r?\n/).entries()) {
    const line = raw.trim();
    const match = pattern.exec(line);
    if (!match) {
      if (/^-\s+\d{4}-\d{2}-\d{2}/.test(line)) throw new Error("alerts 行字段不完整："+ledgerSchema.alerts.fields.join("、"));
      continue;
    }
    const [,time,level,name,reason] = match;
    const epoch = Date.parse(time.replace(" ","T")+":00+08:00");
    if (!Number.isFinite(epoch)) throw new Error("超时账时刻无效");
    // 只数真超时行（纪委 2026-12-03 裁）：超时账里混着催动、标记、自动派等事件
    // 流量行，面板 alerts 只收定了一级/二级的行（超时账表头自带分级定义），
    // 计数与清单同源同口径，不许再把 24 小时事件流量当超时数报给老板。
    if (epoch >= now - 24*60*minute && epoch <= now && ["一级","二级"].includes(level.trim()))
      rows.push(withLine({time,level:level.trim(),name:name.trim(),reason},index+1));
  }
  return rows.reverse();
}

function readObject(text) {
  const parsed = JSON.parse(text);
  if (!record(parsed)) throw new Error("JSON 应为对象");
  return parsed;
}

export function parseSlots(text) {
  return slotModel(text).rows.map(({id,seat,order,status,tone})=>({id,seat,order,status,tone}));
}

function parseRegistry(text) {
  const rows = Object.entries(readObject(text));
  if (!rows.every(([,entry])=>record(entry))) throw new Error("机器关登记行格式无效");
  return rows.map(([name,entry])=>({name,line:first(entry.line),kind:first(entry.kind),at:first(entry.at)}));
}

function parseDuplicates(text) {
  return Object.keys(readObject(text)).map(name=>({name}));
}

const parsers = {
  ledger:parseDispatch, echo:parseEcho, alerts:parseAlerts, slots:parseSlots,
  registry:parseRegistry, duplicates:parseDuplicates
};


export function assembleLedgerModel(data){
  const pending=data.ledger.value;
  const replies=data.echo.value;
  const alerts=data.alerts.value;
  const running=pending?.filter(row=>row.phase==="running").map(row=>({
    ...row,echo:replies?.get(row.id) || replies?.get(row.name) || null
  })) ?? null;
  const receipts=Array.from(replies || [],([task,echo])=>({task,receipt:echo.delivered})).filter(row=>row.receipt);
  return {pending,running,alerts,receipts};
}

// 槽位真值覆盖层已退役（纪委 2026-12-03 裁）：槽位账本体已改读一手信号
// （jw 认领面＋outbox START 锚＋东京七席），面板只许照本体显示——本体旧了
// 就如实显示旧，不许再叠巡逻账（slot-progress-ledger）覆盖改判。

export function createReader(paths,{registryMarkdown,freshnessSeconds={echo:900,slots:900}}={}) {
  const lastSeen = new Map();
  async function read(key, now) {
    const file = paths[key];
    const source = {name:basename(file),state:"ok",updatedAt:lastSeen.get(key) || null};
    let handle;
    let markdown=false;
    try {
      try { handle = await open(file,"r"); }
      catch(error) {
        if(key!=="registry" || error.code!=="ENOENT" || !registryMarkdown) throw error;
        source.name=basename(registryMarkdown);
        markdown=true;
        handle=await open(registryMarkdown,"r");
      }
      const stat = await handle.stat();
      source.updatedAt = beijing(stat.mtimeMs);
      lastSeen.set(key,source.updatedAt);
      if (!stat.isFile() || stat.size>maxBytes) throw new Error("文件类型或大小超出支持范围");
      const bytes = await handle.readFile();
      if (bytes.length>maxBytes) throw new Error("文件大小超出支持范围");
      const decoded = new TextDecoder("utf-8",{fatal:true}).decode(bytes);
      const value = markdown ? parseRegistryMarkdown(decoded) : parsers[key](decoded,now);
      if (freshnessSeconds[key]>0 && now-stat.mtimeMs>freshnessSeconds[key]*1000) source.state="stale";
      return {source,value:source.state==="ok" ? value : null,lines:decoded.split(/\r?\n/)};
    } catch (error) {
      if (error.code==="ENOENT" && key==="duplicates") return {source:{...source,state:"absent"},value:[]};
      source.state = error.code ? "missing" : "invalid";
      if (!error.code) source.message = error instanceof SyntaxError ? "JSON 格式无效" : error.message;
      return {source,value:null};
    } finally {
      await handle?.close();
    }
  }

  return async function snapshot(now = Date.now()) {
    const entries = await Promise.all(Object.keys(parsers).map(async key => [key,await read(key,now)]));
    const data = Object.fromEntries(entries);
    const {pending,running,alerts,receipts}=assembleLedgerModel(data);
    const slots = data.slots.value || [];
    const seen = new Map();
    slots.forEach(slot=>{ if (slot.seat) seen.set(slot.seat,(seen.get(slot.seat) || 0)+1); });
    const unpaired = slots.filter(slot=>!slot.seat || seen.get(slot.seat)>1);
    function trace(key,rows,where=row=>row[evidenceLine]) {
      const input=data[key];
      if(!rows || !input.lines) return [];
      const indexes=rows.length ? rows.map(where) : [input.lines.findIndex(line=>line.trim())+1];
      return [...new Set(indexes)].filter(line=>line>0 && input.lines[line-1]!==undefined)
        .map(line=>({source:key,book:input.source.name,line,text:input.lines[line-1]}));
    }
    // 覆盖层已退役（见文件前部注记）：此处只照本体出数。
    return {
      readAt:beijing(now),
      sources:Object.fromEntries(entries.map(([key,capture])=>[key,capture.source])),
      counts:{pending:pending?.length ?? null,running:running?.length ?? null,
        alerts:alerts?.length ?? null,duplicates:data.duplicates.value?.length ?? null},
      countTraces:{pending:trace("ledger",pending),running:trace("ledger",pending?.filter(row=>row.phase==="running")),
        alerts:trace("alerts",alerts),duplicates:trace("duplicates",data.duplicates.value,row=>{
          const name=JSON.stringify(row.name);
          return data.duplicates.lines.findIndex(line=>{const at=line.indexOf(name);return at>=0 && /^\s*:/.test(line.slice(at+name.length));})+1;
        })},
      deliveryReceipts:receipts,
      pending,running,alerts, registry:data.registry.value,duplicates:data.duplicates.value,
      slots:slots.filter(slot=>slot.seat && seen.get(slot.seat)===1),unpaired
    };
  };
}

