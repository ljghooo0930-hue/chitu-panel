import { spawn } from "node:child_process";
import { setTimeout as sleep } from "node:timers/promises";
const port = process.env.PORT || "4173";
const DIR = new URL(".", import.meta.url).pathname;
const chrome = spawn(process.env.CHROME, ["--headless=new", "--remote-debugging-port=9230", "--no-sandbox", "--disable-gpu", "--user-data-dir=" + DIR + "chrome-profile-dbg6", "--window-size=1440,900", "about:blank"], { stdio: "ignore" });
let targets = null;
for (let i = 0; i < 40 && !targets; i++) { try { targets = await (await fetch("http://127.0.0.1:9230/json/list")).json(); } catch { await sleep(700); } }
if (!targets) { console.log("chrome port never came up"); process.exit(1); }
const ws = new WebSocket(targets.find(t => t.type === "page").webSocketDebuggerUrl);
await new Promise(res => ws.onopen = res);
let seq = 0; const pending = new Map();
ws.onmessage = ev => { const m = JSON.parse(ev.data); if (m.id && pending.has(m.id)) { pending.get(m.id)(m); pending.delete(m.id); }
  if (m.method === "Runtime.exceptionThrown") console.log("PAGE EXC:", (m.params.exceptionDetails.exception?.description || "").slice(0, 300)); };
const send = (method, params = {}) => new Promise(res => { const id = ++seq; pending.set(id, res); ws.send(JSON.stringify({ id, method, params })); });
const ev2 = async (expr) => { const r = await send("Runtime.evaluate", { expression: expr, returnByValue: true }); return r.result?.result?.value ?? ("EXC:" + JSON.stringify(r.result?.exceptionDetails || "").slice(0, 200)); };
await send("Page.enable"); await send("Runtime.enable");
await send("Emulation.setDeviceMetricsOverride", { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false });
await send("Page.navigate", { url: `http://127.0.0.1:${port}/court.html` });
let pumping = true;
(async () => { while (pumping) { try { await send("Page.captureScreenshot", { format: "png" }); } catch {} await sleep(900); } })();
await sleep(12000);
console.log("dataset:", await ev2("JSON.stringify({...document.querySelector('#watchdesk').dataset})"));
console.log("liveErr:", await ev2("window.__liveErr||''"));
console.log("procErr:", await ev2("window.__procErr||''"));
pumping = false;
chrome.kill(); process.exit(0);
