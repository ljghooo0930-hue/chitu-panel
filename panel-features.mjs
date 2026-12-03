// 赤兔面板六样体验功能的服务端数据源（只读推导，不写任何账）：
//  ①「等你定」专区：安灯板底账 waiting-registry.md「未结等待」里等老板的条目
//     ＋纪委建议旁件 boss-decision-advice.json（建议与按钮定义）。
//  ②大活总进度：成员名单在 bigjob.json（人记的事实），每件的登记处现行
//     状态与合入回执从东京登记处 `jw list` 现拉（120 秒缓存，拉不到用
//     上次的好数据并标 stale）。
//  ④钱表／⑤今日完成带／⑥点人看履历：全部从回音表.md 的 JSON 账推导——
//     完成＝claimed_done 落今天（与面板生成器 parse_done_today 同口径）；
//     实花＝回执标题里写明的「实花 X 元」，只认标题、不猜正文；
//     判不过＝完成件标题带判词标记（判不过/未过线/打回/不通过/还不能上架）。
import { readFile } from "node:fs/promises";
import { execFile } from "node:child_process";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = dirname(fileURLToPath(import.meta.url));
const ECHO_MD = "/home/hatch/workspace/your_files/回音表.md";
const WAITING_MD = "/home/hatch/workspace/goals/hei-hou-hei-mini-program-audit-and-membership-design/hidden_files/waiting-registry.md";
const ADVICE_JSON = "/home/hatch/workspace/dispatch-watch/boss-decision-advice.json";
const PANEL_JSON = "/home/hatch/workspace/dispatch-watch/watchdog-panel.json";
const BIGJOB_JSON = join(ROOT, "bigjob.json");

const cstNow = () => new Date(Date.now() + 8 * 3600 * 1000);
const todayStr = () => cstNow().toISOString().slice(0, 10);
const SLOT_ALIAS = { "work-temp-ruling": "专席" };
const FAIL_RE = /(判不过|未过线|打回|不通过|还不能上架|判未过|不过线)/;
const COST_RE = /实花\s*¥?\s*(\d+(?:\.\d+)?)\s*元?/g;

const cache = new Map();
async function cached(key, ttlMs, fn) {
  const hit = cache.get(key);
  if (hit && Date.now() - hit.at < ttlMs) return hit.value;
  const value = await fn();
  cache.set(key, { at: Date.now(), value });
  return value;
}

// ---------- 回音表 ----------
async function echoRows() {
  return cached("echo", 30000, async () => {
    let text = "";
    try { text = await readFile(ECHO_MD, "utf8"); } catch { return []; }
    const rows = [];
    for (const m of text.matchAll(/```json\s*([\s\S]*?)```/g)) {
      try {
        const data = JSON.parse(m[1]);
        if (Array.isArray(data)) for (const r of data) if (r && typeof r === "object") rows.push(r);
      } catch { /* 坏块跳过 */ }
    }
    return rows;
  });
}

function rowCosts(row) {
  const name = String(row.name || "");
  const out = [];
  for (const m of name.matchAll(COST_RE)) out.push(parseFloat(m[1]));
  return out;
}

function rowRoot(row) {
  const name = String(row.name || "");
  const byReceipt = name.match(/回执[-·]?(\d{3,4})/);
  if (byReceipt) return byReceipt[1];
  const back = name.match(/回\s*(\d{3,4})(?=[-\s]|$)/);
  if (back) return back[1];
  const lead = name.match(/^(\d{3,4})/);
  return lead ? lead[1] : name.slice(0, 24);
}

async function echoDerived() {
  const rows = await echoRows();
  const today = todayStr();
  const doneToday = [];
  const profiles = new Map();
  const moneyRoots = new Map();
  let todaySpend = 0, todayCosted = 0;
  const addCost = (root, amount, title) => {
    const slot = moneyRoots.get(root) || { root, total: 0, parts: 0, title };
    slot.total += amount;
    slot.parts += 1;
    moneyRoots.set(root, slot);
  };
  // 第一遍只认回执标题写明的实花；第二遍补扫标题没写、办结说明（next）
  // 里写了的行，按该行自己的根号归账，且同根已被标题记过的金额不重记，
  // 防同一笔钱在两行里各算一次。
  const namedAmounts = new Map();
  for (const row of rows) {
    const costs = rowCosts(row);
    if (!costs.length) continue;
    const root = rowRoot(row);
    if (!namedAmounts.has(root)) namedAmounts.set(root, new Set());
    for (const c of costs) { addCost(root, c, String(row.name || "").slice(0, 60)); namedAmounts.get(root).add(c); }
  }
  for (const row of rows) {
    if (rowCosts(row).length) continue;
    const next = String(row.next || "");
    const found = [];
    for (const m of next.matchAll(COST_RE)) found.push(parseFloat(m[1]));
    if (!found.length) continue;
    const root = rowRoot(row);
    const seen = namedAmounts.get(root) || new Set();
    for (const c of found) if (!seen.has(c)) { addCost(root, c, String(row.name || "").slice(0, 60)); seen.add(c); }
    namedAmounts.set(root, seen);
  }
  for (const row of rows) {
    const doneAt = String(row.claimed_done || "");
    if (!doneAt.startsWith(today)) continue;
    const slotRaw = String(row.claimed || "");
    const slot = SLOT_ALIAS[slotRaw] || slotRaw;
    const name = String(row.name || "");
    doneToday.push({ name, time: doneAt, slot });
    const ownCosts = rowCosts(row);
    if (ownCosts.length) { todaySpend += ownCosts.reduce((a, b) => a + b, 0); todayCosted += 1; }
    if (slot) {
      const p = profiles.get(slot) || { slot, done: 0, failed: 0, items: [], failedItems: [] };
      p.done += 1;
      p.items.push(name);
      if (FAIL_RE.test(name)) { p.failed += 1; p.failedItems.push(name); }
      profiles.set(slot, p);
    }
  }
  doneToday.sort((a, b) => (a.time < b.time ? -1 : 1));
  const moneyItems = [...moneyRoots.values()]
    .map(x => ({ ...x, total: Math.round(x.total * 100) / 100, flag: x.total >= 100 ? "over" : x.total >= 80 ? "near" : "" }))
    .sort((a, b) => b.total - a.total)
    .slice(0, 12);
  return {
    doneToday,
    profiles,
    money: {
      today_total: Math.round(todaySpend * 100) / 100,
      today_done_count: doneToday.length,
      today_costed_count: todayCosted,
      items: moneyItems,
      scope: "统计回音表回执里写明的实花（标题优先，标题没写时取办结说明，同根同额不重记）；没写金额的完成件不在内，数字只会少不会多。",
    },
  };
}

// ---------- ① 等你定 ----------
async function decisions() {
  return cached("decisions", 60000, async () => {
    let text = "";
    try { text = await readFile(WAITING_MD, "utf8"); } catch { return { items: [], error: "安灯板底账读不到" }; }
    let advice = {};
    try { advice = JSON.parse(await readFile(ADVICE_JSON, "utf8")); } catch { advice = {}; }
    const start = text.indexOf("## 未结等待");
    if (start < 0) return { items: [], error: "安灯板没有未结等待节" };
    const rest = text.slice(start);
    const end = rest.indexOf("\n## ", 10);
    const section = end > 0 ? rest.slice(0, end) : rest;
    const items = [];
    const now = cstNow();
    for (const line of section.split("\n")) {
      if (!line.startsWith("|")) continue;
      const cells = line.split("|").slice(1, -1).map(c => c.trim());
      if (cells.length < 4 || !/^W-\d+$/.test(cells[0])) continue;
      const [id, startAt, matter, waiter] = cells;
      const bossInWaiter = /等老板|老板授权|老板拍板|老板定/.test(waiter);
      const bossInMatter = /等老板/.test(matter.slice(0, 80));
      if (!bossInWaiter && !bossInMatter) continue;
      let waitedHours = null;
      const dm = startAt.match(/(\d{4})-(\d{2})-(\d{2})(?:\s+(\d{2}):(\d{2}))?/);
      if (dm) {
        const t = new Date(Date.UTC(+dm[1], +dm[2] - 1, +dm[3], +(dm[4] || 0) - 8, +(dm[5] || 0)));
        waitedHours = Math.max(0, Math.round((Date.now() - t.getTime()) / 360000) / 10);
      }
      const adv = advice[id] || null;
      items.push({
        id, start_at: startAt, waiter,
        matter: matter.length > 160 ? matter.slice(0, 160) + "…" : matter,
        waited_hours: waitedHours,
        advice: adv ? adv.advice : null,
        buttons: adv ? adv.buttons : [
          { label: "同意推进", seat: "宰相", message: "老板在赤兔面板「等你定」专区点下：同意推进 " + id + "（" + matter.slice(0, 60) + "…）。请照办，不用再报批。" },
          { label: "先放着", seat: "宰相", message: "老板在赤兔面板「等你定」专区点下：" + id + "（" + matter.slice(0, 60) + "…）先放着，不用催。" },
        ],
      });
    }
    return { items, count: items.length };
  });
}

// ---------- ② 大活（jw list 现拉，缓存＋保底） ----------
let jwListCache = { at: 0, rows: null, inflight: null };
function pullJwList() {
  if (jwListCache.inflight) return jwListCache.inflight;
  jwListCache.inflight = new Promise(resolve => {
    execFile("ssh", ["-i", "/home/hatch/.ssh/id_ed25519", "-o", "IdentitiesOnly=yes",
      "-o", "UserKnownHostsFile=/home/hatch/.ssh/known_hosts",
      "-o", "ProxyCommand=python3 /home/hatch/workspace/tools/ts_connect.py %h %p",
      "root@100.125.180.82", "cd /root/handover/登记处 && ./jw list 2>/dev/null"],
      { timeout: 45000, maxBuffer: 8 * 1024 * 1024 }, (err, stdout) => {
        jwListCache.inflight = null;
        if (err || !stdout) return resolve(null);
        const rows = [];
        const lines = String(stdout).split("\n");
        for (const line of lines.slice(1)) {
          const cols = line.split("\t");
          if (cols.length >= 6) rows.push({ no: cols[0], title: cols[1] || "", state: cols[4] || "", claimed_by: cols[5] || "" });
        }
        if (rows.length) { jwListCache = { at: Date.now(), rows, inflight: null }; resolve(rows); }
        else resolve(null);
      });
  });
  return jwListCache.inflight;
}

async function bigjob() {
  let cfg = null;
  try { cfg = JSON.parse(await readFile(BIGJOB_JSON, "utf8")); } catch { return { error: "大活成员表读不到" }; }
  let rows = jwListCache.rows;
  let stale = false;
  if (!rows || Date.now() - jwListCache.at > 120000) {
    const fresh = await pullJwList();
    if (fresh) rows = fresh; else stale = true;
    if (!rows) return { title: cfg.title, error: "登记处暂时拉不到", members: [] };
    if (fresh && Date.now() - jwListCache.at > 120000) stale = true;
  }
  const byNo = new Map(rows.map(r => [String(r.no), r]));
  const members = cfg.members.map(m => {
    const row = byNo.get(String(m.no));
    let receipt = null;
    for (const r of rows) {
      if (r.title.includes("回" + m.no + "-") && r.title.includes("已合入")) {
        const cm = r.title.match(/合入提交[^\d]*?([0-9a-f]{8,40})/) || r.title.match(/远端尖\s*([0-9a-f]{8,40})/) || r.title.match(/已合入\s*([0-9a-f]{8,40})/);
        receipt = { no: r.no, title: r.title, commit: cm ? cm[1] : null };
        break;
      }
    }
    const state = row ? row.state : "查不到";
    return {
      no: m.no, label: m.label, title: row ? row.title : "",
      state, claimed_by: row ? row.claimed_by : "",
      receipt, done: state === "完成" || !!receipt,
    };
  });
  const done = members.filter(m => m.done).length;
  const current = members.find(m => !m.done) || null;
  return {
    title: cfg.title, total: members.length, done,
    current: current ? { no: current.no, label: current.label, state: current.state } : null,
    members, stale,
    note: "状态＝登记处现行状态；合入回执落盘也算完（两处有一处记完即算），逐件可对账。",
  };
}

// ---------- 汇总出口 ----------
export async function panelFeatures() {
  const [dec, job, echo] = await Promise.all([decisions(), bigjob(), echoDerived()]);
  let panel = null;
  try { panel = JSON.parse(await readFile(PANEL_JSON, "utf8")); } catch { panel = null; }
  const stuckBySlot = new Map();
  if (panel && Array.isArray(panel.slot_groups)) {
    for (const g of panel.slot_groups) for (const s of g.slots || []) {
      stuckBySlot.set(s.slot, s.stuck || null);
    }
  }
  const profiles = {};
  for (const [slot, p] of echo.profiles) {
    profiles[slot] = { ...p, stuck: stuckBySlot.get(slot) || null };
  }
  // 回音表里认领槽记的是 work（主会话），面板席名是「亲爹」，折成一本。
  if (profiles["work"] && profiles["亲爹"]) {
    const w = profiles["work"], q = profiles["亲爹"];
    q.done += w.done; q.failed += w.failed;
    q.items = w.items.concat(q.items); q.failedItems = w.failedItems.concat(q.failedItems);
    delete profiles["work"];
  } else if (profiles["work"] && !profiles["亲爹"]) {
    profiles["亲爹"] = { ...profiles["work"], stuck: stuckBySlot.get("亲爹") || null };
    delete profiles["work"];
  }
  for (const [slot, stuck] of stuckBySlot) {
    if (!profiles[slot]) profiles[slot] = { slot, done: 0, failed: 0, items: [], failedItems: [], stuck };
  }
  return {
    generated_at: cstNow().toISOString().replace("T", " ").slice(0, 19),
    decisions: dec,
    bigjob: job,
    money: echo.money,
    done_today: echo.doneToday,
    profiles,
  };
}
