import {fileURLToPath} from "node:url";
import {resolve} from "node:path";
import {readFile,writeFile} from "node:fs/promises";
import {createHash} from "node:crypto";
import {renderPage} from "./templates/site-shell.mjs";

// 防旧缓存：被页面引用的本地脚本/样式，版本号＝public/ 里该文件内容的 SHA-256 前 10 位，构建时现算。
async function assetVersions(url,pages){
  const paths=new Set();
  for(const options of Object.values(pages)){
    for(const path of options.styles||[])paths.add(path);
    for(const path of options.scripts||[])paths.add(path);
    for(const entry of options.blocking||[])paths.add(entry.split("#")[0]);
  }
  const versions={};
  for(const path of paths)versions[path]=createHash("sha256").update(await readFile(url("public/"+path))).digest("hex").slice(0,10);
  return versions;
}

export async function buildSite({check=false}={}) {
  const url=path=>new URL(path,import.meta.url);
  const pages=JSON.parse(await readFile(url("templates/pages.json"),"utf8"));
  const versions=await assetVersions(url,pages);
  for(const [name,options] of Object.entries(pages)){
    const body=await readFile(url("templates/"+(options.template || name)+".body.html"),"utf8");
    const html=renderPage({...options,versions},body);
    const file=url("public/"+name+".html");
    if(check){
      if(await readFile(file,"utf8")!==html)throw new Error("页面生成物过期: "+name);
    }else await writeFile(file,html);
  }
}
if(process.argv[1] && resolve(process.argv[1])===fileURLToPath(import.meta.url)) await buildSite();
