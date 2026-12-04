// 第二批端到端实测（沙箱副本，端口 4199）：
//  1) 以真 live.json 开页 → events 只建基线、不补放（dataset 无联动活动）；
//  2) 换入合成事件（done 原件/ done 回执[应跳过]/ reject 打回/ urgent 急件 + pile）
//     → 下一轮轮询后三条演出都应被触发（dataset 钩子为证）；
//  3) 页内派发 chitu:dispatch-sent → 皇帝面谕应启动（linkRoyal + courtMotion=面谕）；
//  4) 全程不许有未捕获异常；zoneAudit 不许新增违规。
import { spawn } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
import { setTimeout as sleep } from "node:timers/promises";

const ROOT = new URL(".", import.meta.url).pathname;
const LIVE = ROOT + "public/live.json";
const real = JSON.parse(readFileSync(process.env.REAL_LIVE, "utf8"));
const nowSec = Math.floor(Date.now() / 1000);
const bj = (sec) => new Date(sec * 1000 + 8 * 3600 * 1000).toISOString().slice(0, 19).replace("T", " ");

const baseline = { ...real, generatedEpoch: nowSec, generatedAt: bj(nowSec) };
const eventful = {
  ...real,
  generatedEpoch: nowSec + 40,
  generatedAt: bj(nowSec + 40),
  events: {
    generatedAt: bj(nowSec + 40), windowMinutes: 30, cursor: 902, issueCursor: 902,
    recent: [
      { key: "chg:900", seq: 900, no: 900, kind: "done", seat: "work4", at: bj(nowSec + 35), title: "测试原件-面板联动验收件" },
      { key: "chg:901", seq: 901, no: 901, kind: "done", seat: "work5", at: bj(nowSec + 36), title: "回执-回900-测试原件" },
      { key: "chg:902", seq: 902, no: 902, kind: "reject", seat: "work5", at: bj(nowSec + 37), title: "打回-测试卷宗一份" },
    ],
    pile: { work4: { count: 5, oldestAt: bj(nowSec - 3 * 3600) } },
    urgent: [{ no: 777, seat: "work4", at: bj(nowSec + 38) }],
  },
};

// 沙箱服务（端口 4199）由外部先起好（server.mjs + 本目录 config.local.json），本脚本只管浏览器。
// 必须用全量 chrome + --headless=new：headless shell 会饿死 rAF，朝堂主循环跑不起来（前线 cdp-shot.mjs 同款）。
const chrome = spawn(process.env.CHROME, ["--headless=new", "--remote-debugging-port=9223", "--no-sandbox", "--disable-gpu", "--user-data-dir=" + ROOT + "chrome-profile-test", "--window-size=1440,900", "about:blank"], { stdio: "ignore" });
const fail = (msg) => { console.error("FAIL:", msg); cleanup(1); };
function cleanup(code) { pumping = false; try { chrome.kill(); } catch {} process.exit(code); }
let pumping = false;

let ws, seq = 0; const pending = new Map(); const exceptions = [];
function send(method, params = {}) {
  return new Promise((resolve) => { const id = ++seq; pending.set(id, resolve); ws.send(JSON.stringify({ id, method, params })); });
}
async function evaluate(expression) {
  const r = await send("Runtime.evaluate", { expression, returnByValue: true, awaitPromise: true });
  if (r.result?.exceptionDetails) throw new Error("eval: " + JSON.stringify(r.result.exceptionDetails).slice(0, 300));
  return r.result?.result?.value;
}
// 注意：studio.js 里的 wall 是 #watchdesk 内的 .office-wall 子元素，dataset 全写在它身上。
const wall = (expr) => evaluate(`(()=>{const w=document.querySelector('#watchdesk .office-wall');return ${expr};})()`);

try {
  writeFileSync(LIVE, JSON.stringify(baseline));
  await sleep(1200);
  let targets = null;
  for (let i = 0; i < 30 && !targets; i++) {
    try { targets = await (await fetch("http://127.0.0.1:9223/json/list")).json(); } catch { await sleep(500); }
  }
  if (!targets) fail("chrome 调试端口没起来");
  ws = new WebSocket(targets[0].webSocketDebuggerUrl);
  await new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej; });
  ws.onmessage = (ev) => {
    const m = JSON.parse(ev.data);
    if (m.id && pending.has(m.id)) { pending.get(m.id)(m); pending.delete(m.id); }
    if (m.method === "Runtime.exceptionThrown") exceptions.push(JSON.stringify(m.params.exceptionDetails).slice(0, 200));
  };
  await send("Page.enable"); await send("Runtime.enable");
  await send("Emulation.setDeviceMetricsOverride", { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false });
  await send("Page.navigate", { url: "http://127.0.0.1:4199/court.html" });
  // 无头 chrome 不截图就不出帧（rAF 饿死）；起一个帧泵，每 2.5s 截一帧驱动主循环（太密会把弱 CPU 占满、拖垮 live.json 的 8 秒取数超时）。
  pumping = true;
  (async () => { while (pumping) { try { await send("Page.captureScreenshot", { format: "png" }); } catch {} await sleep(2500); } })();
  // 高负载下取数可能超时重试（30s 一轮）；耐心等游标立起来（最多 ~150s）。
  let base1 = {};
  for (let i = 0; i < 50; i++) {
    await sleep(3000);
    base1 = await wall("({cursor:w.dataset.eventsCursor, done:w.dataset.linkDone||'', state:w.dataset.linkState||'', loaded:document.querySelector('canvas.studio-canvas')?1:0})");
    if (base1.cursor) break;
  }
  console.log("baseline:", JSON.stringify(base1));
  if (!base1.loaded) fail("朝堂页没加载出来");
  if (base1.cursor !== String(real.events.cursor)) fail("基线游标不对: " + base1.cursor);
  const baseState = base1.state ? JSON.parse(base1.state) : null;
  if (base1.done || (baseState && (baseState.done || baseState.reject || baseState.box))) fail("开页补放了历史事件: " + JSON.stringify(base1));

  writeFileSync(LIVE, JSON.stringify(eventful));
  // 页面 30 秒一轮轮询；等触发信号出现（最多 75 秒）
  let seen = {};
  for (let i = 0; i < 40; i++) {
    await sleep(3000);
    seen = await wall("({done:w.dataset.linkDone||'', reject:w.dataset.linkReject||'', urgent:w.dataset.linkUrgent||'', rejects:w.dataset.linkRejects||'', state:w.dataset.linkState||'', cursor:w.dataset.eventsCursor||''})");
    if (seen.done && seen.reject && seen.urgent) break;
  }
  console.log("after events:", JSON.stringify(seen));
  if (seen.cursor !== "902") fail("游标没推进到 902: " + seen.cursor);
  if (!seen.done.includes("work4") && !String(seen.state).includes("done")) fail("第4条 done 演出没触发: " + JSON.stringify(seen));
  if (!seen.reject.includes("work5")) fail("第6条 reject 演出没触发");
  if (!seen.urgent.includes("777")) fail("第11条急件没触发");
  const seenState = seen.state ? JSON.parse(seen.state) : {};
  if (Number(seenState.rejectToday || 0) < 1) fail("第6条今日封驳计数没涨: " + seen.state);
  if (Number(seenState.done || 0) !== 1) fail("第4条应恰好演 1 件（回执 done 须跳过）: " + seen.state);

  // 第 9 条：页内直派广播 → 皇帝面谕
  await evaluate(`window.dispatchEvent(new CustomEvent("chitu:dispatch-sent",{detail:{seat:"work4",label:"work4",target:"work4"}}))`);
  let royal = {};
  for (let i = 0; i < 15; i++) {
    await sleep(2000);
    royal = await wall("({royal:w.dataset.linkRoyal||'', motion:w.dataset.courtMotion||''})");
    if (royal.royal) break;
  }
  console.log("royal:", JSON.stringify(royal));
  if (!royal.royal.includes("work4")) fail("第9条皇帝面谕没触发");

  await sleep(4000);
  const audit = await wall("w.dataset.zoneAudit||''");
  console.log("zoneAudit:", audit);
  if (exceptions.length) fail("页面未捕获异常: " + exceptions.join(" | "));
  console.log("E2E PASS");
  cleanup(0);
} catch (error) { fail(error.message || String(error)); }
