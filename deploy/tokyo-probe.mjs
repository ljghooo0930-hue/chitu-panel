import { execFile as run } from "node:child_process";
import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import { dirname } from "node:path";
import { loadWorkbenchConfig } from "../workbench-config.mjs";
import { promisify } from "node:util";
import { fileURLToPath } from "node:url";

const execFile=promisify(run);
const mib=1024*1024;
const sourceCommand=[
  "LC_ALL=C; export LC_ALL",
  "printf 'EPOCH|'; date +%s",
  "awk '/^MemAvailable:/ {print \"MEM|\" $2}' /proc/meminfo",
  "output=$(tmux list-panes -a -F '#{session_name}|#{pane_pid}|#{pane_dead}' 2>&1)",
  "if [ \"$?\" = 0 ]; then printf '%s\\n' 'PANES|complete' \"$output\"",
  "else case \"$output\" in 'no server running on '*|'failed to connect to server: No such file or directory') printf '%s\\n' 'PANES|complete';; *) printf '%s\\n' 'PANES|unknown';; esac; fi",
  "processes=$(ps -eo pid=,ppid=,comm=)",
  "if [ \"$?\" = 0 ] && [ -n \"$processes\" ]; then printf '%s\\n' 'PROCESS|complete'; printf '%s\\n' \"$processes\" | awk 'NF == 3 && $1 ~ /^[0-9]+$/ && $2 ~ /^[0-9]+$/ { print \"PROC|\" $1 \"|\" $2 \"|\" $3 }'; else printf '%s\\n' 'PROCESS|unknown'; fi",
  "printf '%s\\n' 'END|complete'"
].join("\n");

export function readProbe(output,inventory) {
  const lines=output.trim().split(/\r?\n/);
  const epoch=Number(lines.find(line=>line.startsWith("EPOCH|"))?.slice(6));
  const memory=Number(lines.find(line=>line.startsWith("MEM|"))?.slice(4));
  if(!Number.isSafeInteger(epoch) || epoch<=0 || !Number.isSafeInteger(memory) || memory<0 ||
      !lines.includes("END|complete")) throw new Error("东京量测输出不完整");
  const time=new Date(epoch*1000);
  if(Math.abs(Date.now()-time.getTime())>30000) throw new Error("东京量测时钟偏差超过 30 秒");
  const panes=lines.flatMap(line=>{
    const match=/^([\w.-]+)\|([1-9]\d*)\|([01])$/.exec(line);
    return match ? [{session:match[1],pid:Number(match[2]),dead:match[3]==="1"}] : [];
  });
  const children=new Map();
  for(const line of lines) {
    const match=/^PROC\|(\d+)\|(\d+)\|([\w.-]+)$/.exec(line);
    if(!match) continue;
    const parent=Number(match[2]);
    const process={pid:Number(match[1]),name:match[3]};
    if(!children.has(parent)) children.set(parent,[]);
    children.get(parent).push(process);
  }
  const allById=new Map([...children.values()].flat().map(item=>[item.pid,item]));
  function workerFrom(pane,names) {
    const queue=[allById.get(pane.pid)].filter(Boolean);
    for(let i=0;i<queue.length;i++) {
      const item=queue[i];
      if(names.includes(item.name)) return item;
      queue.push(...(children.get(item.pid)||[]).filter(child=>child.pid!==item.pid));
    }
    return null;
  }
  const fullPanes=lines.includes("PANES|complete");
  const sessions=Object.entries(inventory).map(([label,spec])=>{
    const observed=panes.filter(pane=>pane.session===spec.tmux);
    if(!fullPanes) return {label,state:"unknown",reason:"tmux 查询不完整"};
    if(!observed.length) return {label,state:"dead",reason:"完整 tmux 清单无该会话"};
    const livePanes=observed.filter(pane=>!pane.dead);
    if(!livePanes.length) return {label,state:"dead",reason:"对应 pane 已退出"};
    if(!lines.includes("PROCESS|complete")) return {label,state:"unknown",reason:"进程查询不完整"};
    if(livePanes.some(pane=>!allById.has(pane.pid))) return {label,state:"unknown",reason:"进程快照缺对应 pane"};
    const process=livePanes.map(pane=>workerFrom(pane,spec.processNames)).find(Boolean);
    return process ? {label,state:"alive",reason:"命中已配置工作进程 "+process.name+" PID "+process.pid} :
      {label,state:"dead",reason:"pane 尚在，未找到已配置工作进程"};
  });
  const bytes=memory*1024;
  return {sessions,time,epoch,bytes};
}

async function probe() {
  const workbench=await loadWorkbenchConfig();
  const file=process.env.CHITU_TOKYO_CONFIG || workbench.probe.inventory;
  const config=JSON.parse(await readFile(file,"utf8"));
  const inventory=config.sessions;
  if(typeof config.sshTarget!=="string" || !/^(?:[a-zA-Z0-9_-]+@)?[a-zA-Z0-9][a-zA-Z0-9.-]+$/.test(config.sshTarget) ||
      !inventory || typeof inventory!=="object" || Array.isArray(inventory) || Object.keys(inventory).length===0 ||
      !Object.entries(inventory).every(([label,spec])=>label.length<=80 && !/[|\r\n]/.test(label) && spec &&
        /^[\w.-]+$/.test(spec.tmux) && Array.isArray(spec.processNames) && spec.processNames.length &&
        spec.processNames.every(name=>typeof name==="string" && /^[\w.-]+$/.test(name)))) throw new Error("缺现行 SSH 或真实会话进程配置");
  const result=await execFile("ssh",["-o","BatchMode=yes","-o","StrictHostKeyChecking=yes","-o","ConnectTimeout=6",
    "--",config.sshTarget,sourceCommand],{timeout:14000,maxBuffer:1024*1024});
  const sampled=readProbe(result.stdout,inventory);
  async function replace(key,data) {
    const target=workbench.operations.originals[key];
    await mkdir(dirname(target),{recursive:true,mode:0o700});
    const temporary=target+"."+process.pid+".tmp";
    await writeFile(temporary,data,{mode:0o600});
    await rename(temporary,target);
  }
  const stamp=sampled.time.toISOString();
  await replace("tokyo-fast-memory",[
    "status=ok","measured_at="+stamp.slice(0,19).replace("T"," ")+" UTC","measured_epoch="+sampled.epoch,
    "mem_avail="+sampled.bytes,""
  ].join("\n"));
  const rows=sampled.sessions.map(row=>["session",row.label,row.state,stamp,row.reason].join("|"));
  await replace("tokyo-session-probe",["measured_at="+stamp,...rows,""].join("\n"));
}
if(process.argv[1] && fileURLToPath(import.meta.url)===process.argv[1]) {
  probe().catch(error=>{console.error(error.message);process.exitCode=1;});
}

