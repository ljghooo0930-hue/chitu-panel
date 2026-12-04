// 第 9 条专项：基线立住后，页内派发 chitu:dispatch-sent（模拟老板在本页点人派活成功）
// → 皇帝面谕应启动：dataset.linkRoyal 出现且 courtMotion 出现「面谕」。
import { spawn } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
import { setTimeout as sleep } from "node:timers/promises";

const ROOT = new URL(".", import.meta.url).pathname;
const LIVE = ROOT + "public/live.json";
const real = JSON.parse(readFileSync(process.env.REAL_LIVE, "utf8"));
const nowSec = Math.floor(Date.now() / 1000);
writeFileSync(LIVE, JSON.stringify({ ...real, generatedEpoch: nowSec }));

const chrome = spawn(process.env.CHROME, ["--headless=new", "--remote-debugging-port=9231", "--no-sandbox", "--disable-gpu", "--user-data-dir=" + ROOT + "chrome-profile-royal", "--window-size=880,540", "about:blank"], { stdio: "ignore" });
const done = (code, msg) => { console.log(msg); try { chrome.kill(); } catch {} process.exit(code); };
let ws, seq = 0; const pending = new Map(); const exceptions = [];
const send = (method, params = {}) => new Promise((resolve) => { const id = ++seq; pending.set(id, resolve); ws.send(JSON.stringify({ id, method, params })); });
const evaluate = async (expression) => { const r = await send("Runtime.evaluate", { expression, returnByValue: true, awaitPromise: true }); return r.result?.result?.value; };
const wall = (expr) => evaluate(`(()=>{const w=document.querySelector('#watchdesk .office-wall');return ${expr};})()`);

let targets = null;
for (let i = 0; i < 40 && !targets; i++) { try { targets = await (await fetch("http://127.0.0.1:9231/json/list")).json(); } catch { await sleep(700); } }
if (!targets) done(1, "FAIL: chrome 调试端口没起来");
ws = new WebSocket(targets.find(t => t.type === "page").webSocketDebuggerUrl);
await new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej; });
ws.onmessage = (ev) => { const m = JSON.parse(ev.data); if (m.id && pending.has(m.id)) { pending.get(m.id)(m); pending.delete(m.id); } if (m.method === "Runtime.exceptionThrown") exceptions.push(JSON.stringify(m.params.exceptionDetails).slice(0, 200)); };
await send("Page.enable"); await send("Runtime.enable");
await send("Emulation.setDeviceMetricsOverride", { width: 880, height: 540, deviceScaleFactor: 1, mobile: false });
await send("Page.navigate", { url: "http://127.0.0.1:4199/court.html" });
let pumping = true;
(async () => { while (pumping) { try { await send("Page.captureScreenshot", { format: "png" }); } catch {} await sleep(4000); } })();

// 第 9 条走本地广播、不吃 live.json：只等主循环活起来（linkState 出现）即可，不等取数基线。
let state = "";
for (let i = 0; i < 70 && !state; i++) { await sleep(3000); state = await wall("w.dataset.linkState||''"); }
console.log("linkState:", state);
if (!state) done(1, "FAIL: 主循环没活起来（linkState 没出现）");

await evaluate(`window.dispatchEvent(new CustomEvent("chitu:dispatch-sent",{detail:{seat:"work4",label:"work4",target:"work4"}}))`);
let royal = {};
for (let i = 0; i < 45; i++) {
  await sleep(2500);
  royal = await wall("({royal:w.dataset.linkRoyal||'', motion:w.dataset.courtMotion||'', state:w.dataset.linkState||''})");
  if (royal.royal) break;
}
console.log("royal:", JSON.stringify(royal));
pumping = false;
// linkRoyal 存的是朝堂席位名（work4 → 魏徵），courtMotion 须为「面谕」。
if (!royal.royal || royal.motion !== "面谕") done(1, "FAIL: 第9条皇帝面谕没触发");
if (exceptions.length) done(1, "FAIL: 页面未捕获异常: " + exceptions.join(" | "));
done(0, "ROYAL PASS");
