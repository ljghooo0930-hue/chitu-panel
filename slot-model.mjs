import contract from "./public/workbench-contract.js";

const isRecord=value=>value && typeof value==="object" && !Array.isArray(value);
const clean=value=>typeof value==="string"?value.trim():"";
let cached;
export function slotModel(text) {
  if(cached?.text===text)return cached.result;
  const parsed=JSON.parse(text);
  const {slots}=parsed;
  if(!isRecord(slots) || !Object.values(slots).every(isRecord))throw new Error("槽位账缺少 slots 对象");
  const lines=text.split(/\r?\n/);
  const rows=Object.entries(slots).map(([id,slot])=>{
    const state=clean(slot.state);
    const tone=["占用","在跑"].includes(state)?"run":state==="空闲"?"idle":
      /停滞|超时|下线/.test(state)?"late":state==="待开考"?"wait":"unknown";
    const quoted=JSON.stringify(id);
    const index=lines.findIndex(line=>{
      const start=line.indexOf(quoted);
      return start>=0 && /^\s*:\s*\{/.test(line.slice(start+quoted.length));
    });
    return {id,slot,role:contract.roleFor(slot.line),seat:contract.seatFor(id),line:index+1,
      order:clean(slot.order),status:tone==="run"?"在跑":state || "暂无",tone};
  });
  const result={updatedAt:parsed.updated_at,rows};
  cached={text,result};
  return result;
}
