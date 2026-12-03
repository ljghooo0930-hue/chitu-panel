import { createHash } from "node:crypto";
import { createServer } from "node:http";
import { readFile, realpath } from "node:fs/promises";
import { dirname, extname, isAbsolute, join, relative, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { loadWorkbenchConfig } from "./workbench-config.mjs";
import { createReader } from "./ledger.mjs";
import { createOperations, lineReference } from "./operations.mjs";
import { readNative } from "./native-sources.mjs";
import { createRequire } from "node:module";
import { panelSeats, createDispatch, dispatchStatus } from "./panel-dispatch.mjs";
import { panelFeatures } from "./panel-features.mjs";

const root = dirname(fileURLToPath(import.meta.url));
const config=await loadWorkbenchConfig();
const paths=config.sources;
if (!Number.isInteger(config.port) || config.port<0 || config.port>65535 ||
    !Number.isInteger(config.refreshSeconds) || config.refreshSeconds<1 || config.refreshSeconds>3600 ||
    !["127.0.0.1","::1"].includes(config.host)) throw new Error("无效服务配置");
const inputs=config.operations;
const memoryThresholds=inputs.memoryThresholdsMiB;
const waitingEscalationMinutes=inputs.waitingEscalationMinutes;
if(!Array.isArray(memoryThresholds) || memoryThresholds.length!==3 ||
    !memoryThresholds.every((value,index)=>Number.isFinite(value) && value>0 && (!index || value<memoryThresholds[index-1])) ||
    !Array.isArray(waitingEscalationMinutes) || waitingEscalationMinutes.length!==4 ||
    !waitingEscalationMinutes.every(value=>Number.isFinite(value) && value>0)) throw new Error("无效监控阈值");
const basePath=config.basePath || "";
if(typeof basePath!=="string" || (basePath && !/^\/(?:[\w-]+\/)*[\w-]+$/.test(basePath))) throw new Error("无效访问子路径");
const originals={...inputs.originals,slots:paths.slots,
  "legacy-ledger":paths.ledger,"legacy-alerts":paths.alerts,"legacy-duplicates":paths.duplicates};
const reader = createReader(paths,{registryMarkdown:originals["registry-md"],freshnessSeconds:config.freshnessSeconds});
const monitor = createOperations({originals,feeds:inputs.feeds,expiresSeconds:{...config.freshnessSeconds,...inputs.expiresSeconds},refreshSeconds:config.refreshSeconds,memoryThresholdsMiB:memoryThresholds,
  readNative:(key,sources)=>readNative(key,sources,{waitingEscalationMinutes})});
const escape = value=>String(value).replace(/[&<>"']/g,char=>({
  "&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"
})[char]);
const publicRoot=await realpath(join(root,"public"));
// 四页：首页（含宫门判定）、朝堂、名册、宫门。原调度看板并入首页，原办公室总览改为名册。
// 大屏已并入朝堂页（同一页两面：/court?face=screen），/screen 只作旧链接重定向，不再有独立页。
const pageRoutes=new Map([["/","/home.html"],["/court","/court.html"],["/roster","/roster.html"],["/gate","/gate.html"]]);
// 示例模式：CHITU_DEMO=1 或配置 demo:true。只换数据接口，页面上标「示例数据」，真账一行不读。
const demo=process.env.CHITU_DEMO==="1" || config.demo===true;
const demoData=demo ? createRequire(import.meta.url)("./public/demo-data.js") : null;
const mime=new Map([
  [".html","text/html"],[".css","text/css"],[".js","text/javascript"],[".json","application/json"],
  [".webp","image/webp"],[".png","image/png"],[".jpg","image/jpeg"],[".jpeg","image/jpeg"],
  [".svg","image/svg+xml"]
]);

async function publicAsset(route) {
  let pathname;
  try { pathname=decodeURIComponent(pageRoutes.get(route) || route); }
  catch { return null; }
  const segments=pathname.slice(1).split("/");
  if (pathname.includes("\\") || segments.some(segment=>!segment || segment.startsWith("."))) return null;
  const type=mime.get(extname(pathname).toLowerCase());
  if (!type) return null;
  try {
    const path=await realpath(join(publicRoot,...segments));
    const location=relative(publicRoot,path);
    if (!location || location===".." || location.startsWith(".."+sep) || isAbsolute(location)) return null;
    return {type,content:await readFile(path)};
  } catch (error) {
    if (["ENOENT","ENOTDIR","EISDIR"].includes(error.code)) return null;
    throw error;
  }
}

function send(response,status,type,body) {
  response.writeHead(status,{"Content-Type":type.startsWith("image/") ? type : type+"; charset=utf-8",
    "Cache-Control":"no-store","X-Content-Type-Options":"nosniff"});
  response.end(body);
}

const server = createServer(async (request,response)=>{
  // 唯一写入口：面板点人派活（POST /api/dispatch）。其余一律只读，口径不变。
  if (request.method==="POST") {
    try {
      const url = new URL(request.url,"http://localhost");
      const route = basePath ? url.pathname.slice(basePath.length) : url.pathname;
      if (route!=="/api/dispatch") return send(response,404,"text/plain","页面不存在");
      let size=0; const chunks=[];
      for await (const chunk of request) { size+=chunk.length; if (size>65536) return send(response,413,"text/plain","内容太长"); chunks.push(chunk); }
      let body; try { body=JSON.parse(Buffer.concat(chunks).toString("utf8")); } catch { return send(response,400,"application/json",JSON.stringify({ok:false,error:"请求格式不对"})); }
      const result=await createDispatch(body);
      return send(response,result.ok?200:400,"application/json",JSON.stringify(result));
    } catch (error) { console.error(error.name); return send(response,503,"text/plain","派活通道暂时不可用"); }
  }
  if (request.method!=="GET") return send(response,405,"text/plain","只读入口");
  try {
    const url = new URL(request.url,"http://localhost");
    if(basePath && url.pathname===basePath) {
      response.writeHead(308,{Location:basePath+"/"});
      return response.end();
    }
    if(basePath && !url.pathname.startsWith(basePath+"/")) return send(response,404,"text/plain","页面不存在");
    const route=url.pathname.slice(basePath.length);
    if (route==="/screen/") {
      response.writeHead(308,{Location:"../court?face=screen"});
      return response.end();
    }
    if (route==="/screen") {
      response.writeHead(308,{Location:"court?face=screen"});
      return response.end();
    }
    if (route==="/healthz") return send(response,200,"text/plain","chitu-workbench");
    if (demo && route==="/api/operations") return send(response,200,"application/json",JSON.stringify({...demoData.build().operations,refreshSeconds:config.refreshSeconds}));
    if (demo && route==="/api/workbench") return send(response,200,"application/json",JSON.stringify({...demoData.build().workbench,refreshSeconds:config.refreshSeconds}));
    if (demo && route==="/demo-ledger") {
      const rows=demoData.build().ledgerLines.map((line,i)=>'<li id="L'+(i+1)+'">'+escape(line)+"</li>").join("");
      return send(response,200,"text/html",'<!doctype html><html lang="zh-CN"><meta charset="utf-8"><title>示例台账</title><h1>示例台账</h1><p>示例模式下的虚构记录，不是真账。</p><ol>'+rows+"</ol></html>");
    }
    if (route==="/api/operations") return send(response,200,"application/json",JSON.stringify(await monitor.read()));
    if (route==="/audit") {
      const audit=monitor.audit(url.searchParams.get("at"),url.searchParams.get("section"));
      if(!audit) return send(response,404,"text/plain","该快照的出处清单已过期，请刷新原页面。");
      const links=audit.proofs.map(ref=>'<li><a href="'+escape('.'+ref.url)+'">'+escape(ref.book)+" · 第 "+ref.line+" 行</a></li>").join("");
      return send(response,200,"text/html",'<!doctype html><html lang="zh-CN"><meta charset="utf-8"><title>统计出处</title><h1>统计出处</h1><ol>'+links+'</ol></html>');
    }
    if (route==="/record") {
      const evidence=await monitor.evidence(url.searchParams.get("source"),url.searchParams.get("line"),url.searchParams.get("sha"));
      return evidence ? send(response,200,"text/plain",evidence.book+" · 第 "+evidence.line+" 行\n\n"+evidence.text)
        : send(response,404,"text/plain","原记录已变动或无法读取，请刷新面板后重试。");
    }
    if (route==="/api/panel-seats") return send(response,200,"application/json",JSON.stringify(await panelSeats()));
    if (route==="/api/panel-features") return send(response,200,"application/json",JSON.stringify(await panelFeatures()));
    if (route==="/api/dispatch-status") {
      const st=await dispatchStatus(url.searchParams.get("id") || "");
      return send(response,st.ok?200:404,"application/json",JSON.stringify(st));
    }
    if (route==="/api/workbench") {
      const {countTraces,...result}=await reader();
      const stamp=new Date().toISOString();
      const countAudits=Object.fromEntries(Object.entries(countTraces).map(([key,rows])=>[
        key,monitor.registerAudit("legacy-"+key,stamp,rows.map(ref=>lineReference("legacy-"+ref.source,ref.book,ref.line,ref.text)))
      ]));
      return send(response,200,"application/json",JSON.stringify({...result,countAudits,refreshSeconds:config.refreshSeconds}));
    }
    const asset=await publicAsset(route);
    if (!asset) return send(response,404,"text/plain","页面不存在");
    if (asset.type.startsWith("image/")) {
      const etag='"'+createHash("sha256").update(asset.content).digest("hex")+'"';
      const headers={"Cache-Control":"public, no-cache",ETag:etag,"X-Content-Type-Options":"nosniff"};
      if (request.headers["if-none-match"]===etag) {
        response.writeHead(304,headers);
        return response.end();
      }
      response.writeHead(200,{...headers,"Content-Type":asset.type});
      return response.end(asset.content);
    }
    return send(response,200,asset.type,asset.content);
  } catch (error) {
    console.error(error.name);
    return send(response,503,"text/plain","数据读不到");
  }
});

server.listen(config.port,config.host,()=>{
  const host=config.host.includes(":") ? "["+config.host+"]" : config.host;
  console.log("赤兔看门狗 http://"+host+":"+server.address().port+"/"+(demo?" （示例数据模式）":""));
});

