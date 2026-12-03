// 离线预览包：五页（首页、朝堂、名册、大屏、宫门）直接双击打开即可看，不需要起服务。
// 数据用示例数据（public/demo-data.js，打开时按「现在」现算），页面右下角标「示例数据」。
// 用法：node build-installed-visual-preview.mjs [输出目录]
import {cp,mkdir,readFile,writeFile,readdir} from "node:fs/promises";
import {dirname,join,resolve} from "node:path";
import {fileURLToPath} from "node:url";
import {createRequire} from "node:module";
const source=dirname(fileURLToPath(import.meta.url));
const output=resolve(process.argv[2] || join(source,"..","实际安装版预览"));
const require=createRequire(import.meta.url);
const pub=file=>join(source,"public",file);
await mkdir(join(output,"assets"),{recursive:true});
const {assets}=require(pub("workbench-contract.js"));
const demo=require(pub("demo-data.js"));

for(const file of await readdir(join(source,"public"))){
  if(/\.(js|css|json)$/.test(file))
    await cp(pub(file),join(output,file));
}
// 朝堂动画要逐像素读取的素材：离线（file://）读不了像素，按原办法内嵌成 data URI。
const webgl=new Set(assets.webgl);
for(const file of await readdir(join(source,"public","assets"))){
  if(webgl.has(file.replace(/(-calibrated)?\.webp$/,"")))continue;
  await cp(join(source,"public","assets",file),join(output,"assets",file));
}
const atlases=Object.fromEntries(await Promise.all(assets.webgl.map(async name=>{
  const file="assets/"+assets.file(name);
  return ["./"+file,"data:image/webp;base64,"+(await readFile(pub(file))).toString("base64")];
})));
await writeFile(join(output,"preview-atlases.js"),"window.chituPreviewAtlases="+JSON.stringify(atlases)+";");

// fetch 垫片：两路接口改由 demo-data.js 现算；原始记录链接指向离线的示例台账页。
const shim=`(()=>{const real=window.fetch;window.fetch=async function(path){const p=String(path);
if(p.includes("/api/operations")||p.includes("/api/workbench")){const d=window.chituDemo.build();
const body=JSON.stringify(p.includes("/api/operations")?d.operations:d.workbench).replaceAll("/demo-ledger#","/示例台账.html#");
return new Response(body,{headers:{"Content-Type":"application/json"}});}
return real?real.apply(this,arguments):Promise.reject(new Error("仅提供本地预览"));};})();`;
await writeFile(join(output,"preview-data.js"),shim);

for(const page of ["home","court","roster","screen","gate"]){
  let html=await readFile(pub(page+".html"),"utf8");
  html=html.replace('<html lang="zh-CN">','<html lang="zh-CN" data-offline-preview="true">')
    .replace("</title>","</title>\n  <script src=\"./preview-data.js\"></script>")
    .replace('<script src="./live.js" defer></script>','<script src="./demo-data.js" defer></script>\n  <script src="./live.js" defer></script>')
    .replace('<script src="./court-animation.js" defer></script>','<script src="./preview-atlases.js" defer></script>\n  <script src="./court-animation.js" defer></script>')
    .replaceAll('href="./court"','href="./court.html"').replaceAll('href="./roster"','href="./roster.html"')
    .replaceAll('href="./screen"','href="./screen.html"').replaceAll('href="./"','href="./home.html"');
  await writeFile(join(output,page+".html"),html);
}
const escape=str=>str.replace(/[&<>]/g,char=>({"&":"&amp;","<":"&lt;",">":"&gt;"})[char]);
const lines=demo.build().ledgerLines;
await writeFile(join(output,"示例台账.html"),'<!doctype html><html lang="zh-CN"><meta charset="utf-8"><title>示例台账</title><h1>示例台账</h1><p>离线预览用的虚构记录，不是真账。</p><ol>'+
  lines.map((line,i)=>'<li id="L'+(i+1)+'">'+escape(line)+"</li>").join("")+"</ol></html>");
await writeFile(join(output,"00-打开赤兔工作台.html"),'<!doctype html><html lang="zh-CN"><meta charset="utf-8"><title>赤兔</title><meta http-equiv="refresh" content="0;url=./home.html"><a href="./home.html">打开赤兔首页</a></html>');
await writeFile(join(output,"预览说明.txt"),[
  "赤兔面板 · 离线预览（示例数据）",
  "双击「00-打开赤兔工作台.html」即可。第一次打开（或隔 4 小时、或当天 5 点后第一次）会先出宫门，开门后进朝堂；其余直接进首页。",
  "想再看一次宫门：打开 gate.html。首页右上「进朝堂」「名册」「大屏」三个入口。",
  "数字全是示例，右下角标着「示例数据」。真账要在 Muse 上按 README 起服务（node server.mjs）后看。",
  "宫门实景照片：Kan Wu（CC BY 2.0）、Francesco Bini（CC BY-SA 4.0），见 THIRD_PARTY_GATE_PHOTOS.txt。"
].join("\r\n"));
await cp(join(source,"THIRD_PARTY_GATE_PHOTOS.txt"),join(output,"THIRD_PARTY_GATE_PHOTOS.txt"));
console.log(output);
