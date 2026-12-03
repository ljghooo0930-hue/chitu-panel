import contract from "./public/workbench-contract.js";
import { readFile, stat } from "node:fs/promises";
import { basename } from "node:path";
import { createHash } from "node:crypto";
import { unqualifiedVerdict } from "./native-sources.mjs";

export const {roles} = contract;
import defaults from "./config.default.json" with {type:"json"};
const limits=defaults.freshnessSeconds;
const states = new Set(["running","idle","blocked","unknown"]);
const stages = new Set(["排队","预合","跑门","已合","发布门","已部署"]);
const hash = value => createHash("sha256").update(value).digest("hex");
export function lineReference(source,book,line,text) {
  return {book,line,url:"/record?source="+encodeURIComponent(source)+"&line="+line+"&sha="+hash(text)};
}
const keyPattern = /^[a-zA-Z0-9_-]{1,60}$/;
const validTime = value => typeof value==="string" &&
  /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d+)?(?:Z|[+-]\d\d:\d\d)$/.test(value) && Number.isFinite(Date.parse(value));
const record = value => value && typeof value === "object" && !Array.isArray(value);
const short = value => typeof value==="string" && value.trim() && value.length<=240;
function check(test) {
  if (!test) throw new Error("记录格式或原文定位不完整");
}
async function readLines(path) {
  const text = await readFile(path,"utf8");
  if (Buffer.byteLength(text)>16_000_000) throw new Error("来源超出读取范围");
  return text.replace(/^\uFEFF/, "").split(/\r?\n/);
}

export function createOperations({feeds = {}, originals = {}, expiresSeconds = {}, refreshSeconds = 30, memoryThresholdsMiB, readNative} = {}) {
  const pending = new Map();
  const settled = new Set();
  const lastUpdated = new Map();
  const auditSnapshots = new Map();
  let lastWaiting = 0;
  let lastSessions;
  let lastSnapshot;
  let load;

  function registerAudit(key,readAt,proofs) {
    if (!proofs.length) return null;
    auditSnapshots.set(readAt+"|"+key,{key,readAt,proofs});
    while(auditSnapshots.size>360) auditSnapshots.delete(auditSnapshots.keys().next().value);
    return {book:proofs[0].book,line:proofs[0].line,url:"/audit?at="+encodeURIComponent(readAt)+"&section="+key};
  }

  async function snapshot(now) {
    const sources = Object.fromEntries(await Promise.all(Object.entries(originals).map(async ([key,path])=>{
      try { return [key,{name:basename(path),lines:await readLines(path),updatedAt:(await stat(path)).mtime.toISOString()}]; }
      catch { return [key,null]; }
    })));
    function ref(value) {
      check(record(value) && typeof value.source==="string" && keyPattern.test(value.source) &&
        Object.hasOwn(sources,value.source) && Number.isSafeInteger(value.line) && value.line>=1);
      const entry=sources[value.source];
      const line=entry?.lines[value.line-1];
      check(short(line?.slice(0,240)));
      const digest=hash(line);
      if (value.sha256!==undefined) check(value.sha256===digest);
      return lineReference(value.source,entry.name,value.line,line);
    }

    function location(row) {
      check(record(row));
      return ref(row.ref);
    }
    function timed(row) {
      check(validTime(row.updatedAt) && Date.parse(row.updatedAt)<=now);
      return row.updatedAt;
    }
    function unique(rows,key) {
      check(new Set(rows.map(row=>row[key])).size===rows.length);
      return rows;
    }
    function list(rows,parse,key) {
      check(Array.isArray(rows));
      return unique(rows.map(parse),key);
    }
    const parsers = {
      roles: rows=>list(rows,row=>{
        const proof=location(row);
        const name=contract.roleFor(row.name);
        check(name && states.has(row.state) && short(row.task) &&
          (row.blocker===null || short(row.blocker)) && validTime(row.activityAt) && Date.parse(row.activityAt)<=now &&
          (row.state!=="blocked" || !!row.blocker));
        return {name,state:row.state,task:row.task,blocker:row.blocker,activityAt:row.activityAt,
          activityBasis:short(row.activityBasis)?row.activityBasis:null,updatedAt:timed(row),ref:proof};
      },"name"),
      sessions: rows=>{
        const parsed=list(rows,row=>{
          const proof=location(row);
          check(short(row.name) && ["alive","dead","unknown"].includes(row.state));
          return {name:row.name,state:row.state,updatedAt:timed(row),ref:proof};
        },"name");
        check(parsed.length>0);
        return parsed;
      },
      memory: row=>{
        const proof=location(row);
        check(Number.isFinite(row.availableMiB) && row.availableMiB>=0);
        return {availableMiB:row.availableMiB,tier:Number.isInteger(row.tier) ? row.tier : null,updatedAt:timed(row),ref:proof};
      },
      gates: rows=>list(rows,row=>{
        const proof=location(row);
        check(short(row.name));
        return {name:row.name,ref:proof};
      },"name"),
      waiting: rows=>list(rows,row=>{
        const proof=location(row);
        if (row.resolved===true && row.ref?.source==="waiting-registry") {
          check(short(row.id));
          return {id:row.id,resolved:true,ref:proof,resolution:proof};
        }
        check(short(row.id) && short(row.title) && short(row.owner) && validTime(row.since) &&
          Date.parse(row.since)<=now &&
          ((row.exempt===true && row.dueAt===null) || (validTime(row.dueAt) && Date.parse(row.dueAt)>Date.parse(row.since))) &&
          (row.level===null || (Number.isSafeInteger(row.level) && row.level>=0 && row.level<=3)));
        const resolved = row.resolvedAt!==null && row.resolvedAt!==undefined;
        const resolution = resolved ? ref(row.resolutionRef || row.ref) : null;
        if (resolved) check(validTime(row.resolvedAt) && Date.parse(row.resolvedAt)>=Date.parse(row.since) && Date.parse(row.resolvedAt)<=now);
        return {id:row.id,title:row.title,owner:row.owner,since:row.since,dueAt:row.dueAt,level:row.level,ref:proof,
          resolved, resolution,exempt:row.exempt===true,clock:row.clock || ""};
      },"id"),
      release: rows=>list(rows,row=>{
        const proof=location(row);
        check(short(row.id) && short(row.title) && stages.has(row.stage));
        const final = row.final;
        const evidence={};
        for(const key of ["merge","fullGate","releaseGate","deployment"]) {
          if (row.evidence?.[key]) evidence[key]=ref(row.evidence[key]);
        }
        let accepted=false;
        let finalRef=null;
        if (final?.result==="passed") {
          check(validTime(final.at) && Date.parse(final.at)<=now);
          finalRef=ref(final.ref);
          accepted=Object.keys(evidence).length===4 &&
            unqualifiedVerdict(sources[final.ref.source].lines,final.ref.line-1);
        }
        return {id:row.id,title:row.title,stage:row.stage,accepted,finalRef,evidence,
          finalAt:accepted ? final.at : null,
          awaiting:!accepted && (row.executionDone===true || row.stage==="已部署" || final?.result==="passed"),ref:proof};
      },"id")
    };
    const pairs=await Promise.all(Object.entries(parsers).map(async ([key,parse])=>{
      const requested=expiresSeconds?.[key];
      const maxAge=Number.isFinite(requested) && requested>0 ? Math.min(limits[key],requested) : limits[key];
      let updatedAt=lastUpdated.get(key) || null;
      try {
        const raw=feeds[key] ? JSON.parse((await readLines(feeds[key])).join("\n")) : readNative?.(key,sources);
        const message={roles:"暂无可归属岗位的数据源",sessions:"巡逻尚未输出独立会话状态",
          gates:"机器关登记没有当前在跑检查门清单",release:"缺完整发布队列及逐单终验证据"};
        if (!raw) return [key,{state:"missing",updatedAt,maxAge,data:null,message:message[key] || "数据读不到"}];
        check(record(raw) && validTime(raw.updatedAt) && Date.parse(raw.updatedAt)<=now);
        updatedAt=raw.updatedAt;
        const data=parse(raw.data);
        const state=now-Date.parse(updatedAt)>maxAge*1000 ? "stale" : "ok";
        const origin=ref(raw.ref);
        lastUpdated.set(key,updatedAt);
        return [key,{state,updatedAt,maxAge,data,ref:origin}];
      } catch(error) {
        return [key,{state:error.code ? "missing" : "invalid",updatedAt,maxAge,data:null,
          message:error.code ? "数据读不到" : "记录格式或原文定位不完整"}];
      }
    }));
    const sections=Object.fromEntries(pairs);
    if (sections.sessions.data) lastSessions=sections.sessions;
    else if (lastSessions) sections.sessions={...sections.sessions,updatedAt:lastSessions.updatedAt,data:lastSessions.data};
    const waiting=sections.waiting;
    const time=Date.parse(waiting.updatedAt);
    if (waiting.state==="ok" && time>=lastWaiting) {
      for(const event of waiting.data) {
        if(event.resolved) {
          pending.delete(event.id);
          settled.add(event.id);
        } else if (!settled.has(event.id)) pending.set(event.id,event);
      }
      lastWaiting=time;
    }
    if (waiting.state==="ok" && time<lastWaiting) {
      waiting.state="stale";
      waiting.message="等待源更新时间倒退";
    }
    if (lastWaiting || waiting.state==="ok") waiting.data=[...pending.values()];
    else if (waiting.data) waiting.data=waiting.data.filter(row=>!row.resolved);
    const readAt=new Date(now).toISOString();
    for (const [key,group] of Object.entries(sections)) {
      if (group.state!=="ok" || !group.ref) continue;
      const rows=Array.isArray(group.data)?group.data:[group.data];
      const proofs=[group.ref,...rows.flatMap(row=>[row.ref,row.finalRef,...Object.values(row.evidence || {})].filter(Boolean))];
      group.audit=registerAudit(key,readAt,proofs);
    }
    return {readAt,roles,sections,refreshSeconds,memoryThresholdsMiB};
  }

  return {
    registerAudit,
    audit(at,section) { return auditSnapshots.get(at+"|"+section) || null; },
    async read() {
      const now=Date.now();
      if(lastSnapshot && now-lastSnapshot.at<1000) return lastSnapshot.data;
      load ||= snapshot(now).then(data=>{lastSnapshot={at:now,data};return data;}).finally(()=>{load=undefined;});
      return load;
    },
    async evidence(source,line,digest) {
      if (!source || !Object.hasOwn(originals,source) || !/^[1-9]\d{0,7}$/.test(line || "") ||
          !/^[a-f0-9]{64}$/.test(digest || "")) return null;
      const path=originals[source];
      try {
        const text=(await readLines(path))[Number(line)-1];
        return text!==undefined && hash(text)===digest ? {book:basename(path),line:Number(line),text} : null;
      } catch { return null; }
    }
  };
}

