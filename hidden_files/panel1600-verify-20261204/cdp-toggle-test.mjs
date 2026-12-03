// 验证卡住收纳：打开详情页，点卡住标题展开，再点收起，两次截图。
import { writeFile } from "node:fs/promises";
import { execFile } from "node:child_process";
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const chrome = execFile("/home/hatch/.cache/ms-playwright/chromium-1200/chrome-linux64/chrome",
  ["--headless=new","--no-sandbox","--disable-gpu","--remote-debugging-port=9334","--window-size=1440,900","about:blank"], () => {});
const waitFor = async (fn, timeout = 30000) => {
  const t0 = Date.now();
  for (;;) { try { const v = await fn(); if (v) return v; } catch {} if (Date.now()-t0 > timeout) throw new Error("timeout"); await sleep(300); }
};
const targets = await waitFor(async () => {
  const r = await fetch("http://127.0.0.1:9334/json"); const list = await r.json();
  return list.find((t) => t.type === "page") || null;
});
const ws = new WebSocket(targets.webSocketDebuggerUrl);
await new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej; });
let id = 0; const pending = new Map();
ws.onmessage = (m) => { const d = JSON.parse(m.data); if (d.id && pending.has(d.id)) { pending.get(d.id)(d); pending.delete(d.id); } };
const send = (method, params = {}) => new Promise((res) => { const i = ++id; pending.set(i, res); ws.send(JSON.stringify({ id: i, method, params })); });
await send("Page.enable");
await send("Emulation.setDeviceMetricsOverride", { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false });
await send("Page.navigate", { url: "http://127.0.0.1:4173/court.html" });
await sleep(9000);
const evalJs = async (expr) => (await send("Runtime.evaluate", { expression: expr, returnByValue: true })).result?.result?.value;
console.log("tablet click:", await evalJs("document.querySelector('[data-tablet]').click(); 'ok'"));
await sleep(1200);
console.log("collapsed initially:", await evalJs("(()=>{const h=document.querySelector('h3[data-collapsible]');const b=h.parentElement.querySelector('div');return h.getAttribute('aria-expanded')+'|bodyHidden='+b.hidden+'|arrow='+h.textContent.slice(0,2);})()"));
console.log("click header:", await evalJs("(()=>{document.querySelector('h3[data-collapsible]').click();return 'ok';})()"));
await sleep(500);
console.log("after expand:", await evalJs("(()=>{const h=document.querySelector('h3[data-collapsible]');const b=h.parentElement.querySelector('div');return h.getAttribute('aria-expanded')+'|bodyHidden='+b.hidden+'|bodyText='+b.textContent;})()"));
const shot1 = await send("Page.captureScreenshot", { format: "png" });
await writeFile("after-detail-expanded.png", Buffer.from(shot1.result.data, "base64"));
console.log("click again:", await evalJs("(()=>{document.querySelector('h3[data-collapsible]').click();return 'ok';})()"));
await sleep(500);
console.log("after collapse:", await evalJs("(()=>{const h=document.querySelector('h3[data-collapsible]');const b=h.parentElement.querySelector('div');return h.getAttribute('aria-expanded')+'|bodyHidden='+b.hidden;})()"));
// 等你定卡片收起/展开是否仍可用（只点标题，不点任何决定按钮）
console.log("decisions collapse:", await evalJs("(()=>{const z=document.querySelector('.pf-decisions');const b=z.querySelector('.pf-dec-body');const before=b.hidden;z.querySelector('.pf-dec-head').click();return before+'->'+b.hidden;})()"));
console.log("decisions buttons:", await evalJs("document.querySelectorAll('.pf-decisions .pf-dec-btn').length"));
ws.close(); chrome.kill(); process.exit(0);
