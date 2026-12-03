import {readFile} from "node:fs/promises";
import {homedir} from "node:os";
import {dirname,isAbsolute,join,resolve} from "node:path";
import {fileURLToPath} from "node:url";

const root=dirname(fileURLToPath(import.meta.url));
const readJSON=async path=>JSON.parse(await readFile(path,"utf8"));

export async function loadWorkbenchConfig(file=process.env.CHITU_CONFIG) {
  const defaults=await readJSON(join(root,"config.default.json"));
  const custom=file?await readJSON(file):{};
  const base=file?dirname(resolve(file)):root;
  function locate(value) {
    if(typeof value!=="string" || !value.trim()) throw new Error("配置路径须为非空字符串");
    return value.startsWith("~/")?join(homedir(),value.slice(2)):isAbsolute(value)?value:resolve(base,value);
  }
  const table=(entries)=>Object.fromEntries(Object.entries(entries).map(([key,value])=>[key,locate(value)]));
  const operations={
    ...defaults.operations,...custom.operations,
    originals:table({...defaults.operations.originals,...custom.operations?.originals}),
    feeds:table({...defaults.operations.feeds,...custom.operations?.feeds})
  };
  const sources=table({...defaults.sources,...custom.sources});
  const probe={...defaults.probe,...custom.probe};
  return {...defaults,...custom,freshnessSeconds:{...defaults.freshnessSeconds,...custom.freshnessSeconds},sources,operations,probe:{inventory:locate(probe.inventory)}};
}
