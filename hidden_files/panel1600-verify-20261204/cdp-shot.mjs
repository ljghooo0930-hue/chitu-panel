// 一次性抓图脚本：经 CDP 打开朝堂页，可选点开主牌详情，再截图。
// 用法: node cdp-shot.mjs <out.png> [clickTablet:0|1] [width] [height]
import { writeFile } from "node:fs/promises";
import { execFile } from "node:child_process";

const out = process.argv[2];
const clickTablet = process.argv[3] === "1";
const width = Number(process.argv[4] || 1440);
const height = Number(process.argv[5] || 900);
const CHROME = "/home/hatch/.cache/ms-playwright/chromium-1200/chrome-linux64/chrome";
const PORT = 9333;

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const chrome = execFile(CHROME, [
  "--headless=new", "--no-sandbox", "--disable-gpu",
  `--remote-debugging-port=${PORT}`, `--window-size=${width},${height}`,
  "about:blank",
], () => {});
const waitFor = async (fn, timeout = 30000) => {
  const t0 = Date.now();
  for (;;) {
    try { const v = await fn(); if (v) return v; } catch {}
    if (Date.now() - t0 > timeout) throw new Error("timeout");
    await sleep(300);
  }
};
const targets = await waitFor(async () => {
  const r = await fetch(`http://127.0.0.1:${PORT}/json`);
  const list = await r.json();
  return list.find((t) => t.type === "page") || null;
});
const ws = new WebSocket(targets.webSocketDebuggerUrl);
await new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej; });
let id = 0;
const pending = new Map();
const events = [];
ws.onmessage = (m) => {
  const d = JSON.parse(m.data);
  if (d.id && pending.has(d.id)) { pending.get(d.id)(d); pending.delete(d.id); }
  else if (d.method) events.push(d);
};
const send = (method, params = {}) => new Promise((res) => {
  const i = ++id; pending.set(i, res);
  ws.send(JSON.stringify({ id: i, method, params }));
});
await send("Page.enable");
await send("Emulation.setDeviceMetricsOverride", { width, height, deviceScaleFactor: 1, mobile: false });
await send("Page.navigate", { url: "http://127.0.0.1:4173/court.html" });
await sleep(9000);
if (clickTablet) {
  await send("Runtime.evaluate", { expression: "document.querySelector('[data-tablet]').click(); 'ok'" });
  await sleep(1500);
}
const shot = await send("Page.captureScreenshot", { format: "png" });
await writeFile(out, Buffer.from(shot.result.data, "base64"));
console.log("wrote", out);
ws.close();
chrome.kill();
process.exit(0);
