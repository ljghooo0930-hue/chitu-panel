import ledgerSchema from "./ledger-schema.json" with {type:"json"};
import {slotModel} from "./slot-model.mjs";
import contract from "./public/workbench-contract.js";
const MiB=1024*1024;
const signedTime=/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d+)?(?:Z|[+-]\d\d:\d\d)$/;
export const {roles} = contract;

export function clockTime(value) {
  if(typeof value!=="string") return null;
  const text=value.trim();
  const normalized=signedTime.test(text)?text :
    /^\d{4}-\d\d-\d\d \d\d:\d\d:\d\d UTC$/.test(text)?text.slice(0,-4).replace(" ","T")+"Z":
      /^\d{4}-\d\d-\d\d \d\d:\d\d(?::\d\d)?$/.test(text)?
        text.replace(" ","T")+(text.length===16?":00":"")+"+08:00":null;
  return normalized && Number.isFinite(Date.parse(normalized))?new Date(normalized).toISOString():null;
}
const locate=(source,index)=>({source,line:index+1});
const proofAt=(entry,source)=>locate(source,Math.max(0,entry.lines.findIndex(line=>line.trim())));
function requireValue(condition,message) { if(!condition) throw new Error(message); }
const object=value=>value && typeof value==="object" && !Array.isArray(value);

export function parseMemory(entry,source="tokyo-memory") {
  const fields=new Map();
  entry.lines.forEach((line,index)=>{
    const pair=/^([a-z_][a-z0-9_]*)=(.+)$/.exec(line);
    if(!pair) return;
    if(fields.has(pair[1])) throw new Error("量测字段重复");
    fields.set(pair[1],{value:pair[2].trim(),index});
  });
  const get=key=>fields.get(key)?.value;
  const measured=clockTime(get("measured_at"));
  const epoch=get("measured_epoch");
  requireValue(measured && /^\d+$/.test(epoch || "") && Date.parse(measured)===Number(epoch)*1000,"UTC 时刻和 epoch 对不上");
  const bytes=get("mem_avail"), tier=get("mem_tier");
  requireValue(/^\d+$/.test(bytes || "") && Number.isSafeInteger(Number(bytes)) && (tier===undefined || /^[0-3]$/.test(tier)),"缺可用内存字节或档位非法");
  return {updatedAt:measured,ref:locate(source,fields.get("measured_at").index),data:{
    availableMiB:Number(bytes)/MiB,tier:tier===undefined?null:Number(tier),updatedAt:measured,ref:locate(source,fields.get("mem_avail").index)
  }};
}

function rowCells(text) {
  if(!text.trim().startsWith("|")) return [];
  return text.trim().replace(/^\||\|$/g,"").split(/(?<!\\)\|/u).map(cell=>cell.trim().replace(/\\\|/g,"|"));
}
function markdownTable(lines,heading,headers) {
  const sought=lines.findIndex(line=>heading.test(line.trim()));
  requireValue(sought>=0,"找不到权威数据节");
  const records=[];
  let end=lines.findIndex((line,i)=>i>sought && /^#{1,2}\s+/.test(line.trim()));
  if(end<0) end=lines.length;
  const head=lines.findIndex((line,i)=>i>sought && i<end && headers.every(label=>rowCells(line).includes(label)));
  if(head<0 && lines.slice(sought+1,end).some(line=>/^(?:暂无|无)[。.]?$/.test(line.trim()))) return {heading:sought,rows:[]};
  requireValue(head>=0 && rowCells(lines[head+1] || "").length===rowCells(lines[head]).length &&
    rowCells(lines[head+1] || "").every(cell=>/^:?-{2,}:?$/.test(cell)),"没有匹配的结构化表头");
  const fields=rowCells(lines[head]);
  for(let i=head+2;i<end;i++){
    const cells=rowCells(lines[i]);
    if(!cells.length) break;
    requireValue(cells.length===fields.length,"账本记录列数不一致");
    records.push({index:i,value:Object.fromEntries(fields.map((name,n)=>[name,cells[n]]))});
  }
  return {heading:sought,rows:records};
}

const waitHeaders=ledgerSchema.waiting.required;

export function parseWaiting(entry,escalationMinutes=[5,15,30,30]) {
  const open=markdownTable(entry.lines,/^##\s+未结等待(?:[（(].*[）)])?$/,waitHeaders);
  const archiveHeading=/^##\s+(?:已结|已结等待|已销账)(?:[（(].*[）)])?$/;
  // An archive may use prose; only read explicit rows matching the active table.
  let closed=[];
  if(entry.lines.some(line=>archiveHeading.test(line.trim()))) {
    try { closed=markdownTable(entry.lines,archiveHeading,waitHeaders).rows; }
    catch { /* preserve unresolved entries when an archive cannot prove closure */ }
  }
  const rows=open.rows.map(({value,index})=>{
    const id=value["编号"], since=clockTime(value["起时"]), raw=value["时钟状态"];
    const owner=value["等谁/主人"].match(/主人\s*[＝=:：]\s*([^；;，,]+)/)?.[1]?.trim() || value["等谁/主人"];
    const matched=raw.match(/(?:已升|升至|第)\s*([123一二三])\s*(?:级|档)|(?:^|[，；、\s])([一二三])级/);
    const level=matched ? ({"一":1,"二":2,"三":3}[matched[1] || matched[2]] || Number(matched[1])) : null;
    const exempt=/(?:^|[，；、\s])白名单/.test(raw) && !raw.includes("非白名单");
    const dueAt=since && !exempt?new Date(Date.parse(since)+escalationMinutes[level ?? 0]*60000).toISOString():null;
    return {id,title:value["等待事项"],owner,since,level,exempt,clock:raw,dueAt,ref:locate("waiting-registry",index)};
  });
  const unresolved=new Set(rows.map(row=>row.id));
  for(const {value,index} of closed) {
    if(value["编号"] && !unresolved.has(value["编号"])) rows.push({id:value["编号"],resolved:true,ref:locate("waiting-registry",index)});
  }
  return {updatedAt:entry.updatedAt,ref:locate("waiting-registry",open.heading),data:rows};
}

export function parseRegistryMarkdown(text) {
  const lines=text.split(/\r?\n/);
  requireValue(lines.some(line=>/^#\s+派单三分钟看守登记/.test(line.trim())),"不是派单三分钟看守登记");
  return lines.flatMap((line,index)=>{
    const row=/^##\s+(D\d+)[（(](.+?)[，,]\s*派单\s+(\d{2}:\d{2}:\d{2})[）)]\s*$/.exec(line.trim());
    requireValue(row || !/^##\s+D\d+/.test(line.trim()),"机器关登记行不符合已知格式");
    return row?[{id:row[1],name:row[2].trim(),line:"",kind:"三分钟看守登记",at:row[3],sourceLine:index+1}]:[];
  });
}

export function unqualifiedVerdict(lines,index) {
  if(!/^##\s+结论\s*[:：]\s*(?:过|通过|终验通过)[。.]?$/.test(lines[index]?.trim() || "")) return false;
  const open=lines.findIndex(line=>/^##\s+未验\s*$/.test(line.trim()));
  if(open<0) return false;
  const end=lines.findIndex((line,i)=>i>open && /^##\s+/.test(line.trim()));
  const body=lines.slice(open+1,end<0?undefined:end).map(line=>line.trim()).filter(Boolean);
  return body.length===1 && /^(?:[-*]\s*)?(?:无|暂无|无未验项)[。.]?$/.test(body[0]);
}

function gatesFromRegistry(entry) {
  const {heading,rows}=markdownTable(entry.lines,/^##\s+在跑检查门$/,["门名"]);
  return {updatedAt:entry.updatedAt,ref:locate("registry-md",heading),data:rows.map(({value,index})=>({
    name:value["门名"], ref:locate("registry-md",index)
  }))};
}

function rolesFromSlots(entry) {
  const model=slotModel(entry.lines.join("\n"));
  const found=new Map();
  for(const {role,slot,line,tone} of model.rows) {
    if(!role || !line)continue;
    const at=clockTime(slot.alive_at) || clockTime(slot.assigned_at);
    if(!at)continue;
    const state={late:"blocked",run:"running",idle:"idle"}[tone] || "unknown";
    const item={name:role,state,task:slot.named || slot.order || (state==="idle"?"闲着":"任务未记录"),
      blocker:state==="idle"?null:state==="blocked"?slot.evidence || slot.state:"未确认",
      activityAt:at,updatedAt:at,activityBasis:clockTime(slot.alive_at)?"槽位存活凭据":"槽位分配凭据",ref:{source:"slots",line}};
    const old=found.get(role);
    if(!old || (item.state==="blocked" && old.state!=="blocked") ||
        (item.state===old.state && Date.parse(item.activityAt)>Date.parse(old.activityAt))) found.set(role,item);
  }
  requireValue(found.size>0,"槽位账未给可归属岗位的具名状态");
  return {updatedAt:clockTime(model.updatedAt) || entry.updatedAt,ref:proofAt(entry,"slots"),data:[...found.values()]};
}

export function readNative(key,sources,{waitingEscalationMinutes}={}) {
  if(key==="sessions" && sources["tokyo-session-probe"]) {
    const entry=sources["tokyo-session-probe"];
    const index=entry.lines.findIndex(line=>line.startsWith("measured_at="));
    const measured=clockTime(entry.lines[index]?.slice(12));
    requireValue(measured,"会话观测缺少量测时间");
    const data=entry.lines.flatMap((line,i)=>{
      if(!line.startsWith("session|")) return [];
      const [,name,state,at]=line.split("|");
      requireValue(name && ["alive","dead","unknown"].includes(state) && clockTime(at)===measured,"会话观测行不完整");
      return [{name,state,updatedAt:measured,ref:locate("tokyo-session-probe",i)}];
    });
    return {updatedAt:measured,ref:locate("tokyo-session-probe",index),data};
  }
  if(key==="memory") {
    const candidates=[];
    const errors=[];
    for(const name of ["tokyo-memory","tokyo-fast-memory"]) {
      if(!sources[name]) continue;
      try { candidates.push(parseMemory(sources[name],name)); } catch(error) { errors.push(error); }
    }
    if(candidates.length) return candidates.sort((a,b)=>Date.parse(b.updatedAt)-Date.parse(a.updatedAt))[0];
    if(errors.length) throw errors[0];
  }
  if(key==="waiting" && sources["waiting-registry"]) return parseWaiting(sources["waiting-registry"],waitingEscalationMinutes);
  if(key==="roles" && sources.slots) return rolesFromSlots(sources.slots);
  if(key==="gates" && sources["registry-md"]) {
    if(!sources["registry-md"].lines.some(line=>/^##\s+在跑检查门\s*$/.test(line.trim()))) return null;
    return gatesFromRegistry(sources["registry-md"]);
  }
  return null;
}

