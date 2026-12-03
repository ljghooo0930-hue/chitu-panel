// 赤兔面板「点人派活」服务端：座位表、派活请求落队、状态查询。
// 只做功能：请求先落盘进 panel-dispatch/inbox，壳通道由 panel_dispatch_exec.py 执行，
// 对话通道由 panel-dispatch-chat-relay 定时任务转达。状态只报已亲手做到的那一步。
import { readFile, writeFile, readdir, mkdir } from "node:fs/promises";
import { spawn, execFile } from "node:child_process";
import { randomUUID } from "node:crypto";
import { join } from "node:path";

const QDIR = "/home/hatch/workspace/dispatch-watch/panel-dispatch";
const INBOX = join(QDIR, "inbox");
const QFILE = join(QDIR, "requests.jsonl");
const PANEL_JSON = "/home/hatch/workspace/dispatch-watch/watchdog-panel.json";
const EXEC_PY = "/home/hatch/workspace/tools/panel_dispatch_exec.py";
const ZAIXIANG_CHAT = "c4ce0dd5-c6b6-47f6-8ab9-341f48e0f814";
const JIWEI_CHAT = "ed0fcaf6-e1f1-4164-ac66-50cf77386fbd";

const cst = () => new Date(Date.now() + 8 * 3600 * 1000).toISOString().replace("T", " ").slice(0, 19);

function seatFromSlot(groupLine, slot) {
  const name = slot.slot;
  if (name === "work-laoban" || name === "老板专席") return null; // 老板自己的位子，永不入可派名单
  const base = {
    id: name,
    state: slot.state || "",
    stateRaw: slot.state_raw || "",
    order: slot.order || null,
    aliveAt: slot.alive_at || null,
    stuck: slot.stuck ?? null,
  };
  if (name === "亲爹") return { ...base, label: "亲爹（work 主会话）", channel: "tokyo", target: "work", aliases: ["亲爹", "work", "主会话"] };
  if (name === "专席") return { ...base, label: "专席（work-temp-ruling）", channel: "tokyo", target: "work-temp-ruling", aliases: ["专席", "work-temp-ruling"] };
  if (/^work/.test(name)) return { ...base, label: name, channel: "tokyo", target: name, aliases: [name] };
  if (/^CO#\d+$/.test(name)) return { ...base, label: name + "（老板电脑 Codex 线）", channel: "pc-codex", target: "CO", aliases: [name, "CO"] };
  if (/^WB#\d+$/.test(name)) return { ...base, label: name + "（老板电脑 WorkBuddy 线）", channel: "pc-wb", target: "WB", aliases: [name, "WB"] };
  if (/^ZZ#/.test(name)) return { ...base, label: name + "（亲妈桌面 Codex）", channel: null, target: null, aliases: [name, "ZZ", "亲妈"], unavailable: "亲妈桌面 Codex 走 zz-tasks 人工通道，面板还没接通，暂不可派" };
  if (/^助理线/.test(name)) return { ...base, label: name + "（Muse 助理线）", channel: "chat-jiwei", target: JIWEI_CHAT, aliases: [name, "助理线"] };
  return { ...base, label: name, channel: null, target: null, aliases: [name], unavailable: "这个座位还没接通派活通道，暂不可派" };
}

export async function panelSeats() {
  let panel = null;
  try { panel = JSON.parse(await readFile(PANEL_JSON, "utf8")); } catch { panel = null; }
  const seats = [];
  if (panel && Array.isArray(panel.slot_groups)) {
    for (const g of panel.slot_groups) for (const s of g.slots || []) {
      const seat = seatFromSlot(g.line, s);
      if (seat) seats.push(seat);
    }
  }
  seats.push({ id: "宰相", label: "宰相", channel: "chat-zaixiang", target: ZAIXIANG_CHAT, aliases: ["宰相", "丞相"], state: "对话席", stateRaw: "", order: null, aliveAt: null, stuck: null });
  seats.push({ id: "纪委", label: "纪委", channel: "chat-jiwei", target: JIWEI_CHAT, aliases: ["纪委"], state: "对话席", stateRaw: "", order: null, aliveAt: null, stuck: null });
  return { generated_at: panel ? panel.generated_at : null, seats };
}

async function findSeat(seatId) {
  const { seats } = await panelSeats();
  return seats.find(s => s.id === seatId) || null;
}

export async function createDispatch(body) {
  const seatId = String(body.seat || "").trim();
  const message = String(body.message || "").trim();
  if (!seatId || !message) return { ok: false, error: "座位和内容都不能为空" };
  if (message.length > 4000) return { ok: false, error: "内容太长（上限 4000 字）" };
  const seat = await findSeat(seatId);
  if (!seat) return { ok: false, error: "不认识这个座位：" + seatId };
  if (!seat.channel) return { ok: false, error: seat.unavailable || "暂不可派" };
  const req = {
    id: "pd-" + Date.now() + "-" + randomUUID().slice(0, 8),
    ts: cst(),
    seat: seat.id,
    label: seat.label,
    channel: seat.channel,
    target: seat.target,
    message,
    status: "queued",
    status_text: seat.channel.startsWith("chat-")
      ? "已提交：排队等转达（1 分钟内），还没送进对话"
      : "已提交：执行器正在走派活通道",
    updated_at: cst(),
  };
  await mkdir(INBOX, { recursive: true });
  await writeFile(join(INBOX, req.id + ".json"), JSON.stringify(req), "utf8");
  if (!seat.channel.startsWith("chat-")) {
    const child = spawn("python3", [EXEC_PY, "process"], { detached: true, stdio: "ignore" });
    child.unref();
  }
  return { ok: true, id: req.id, status: req.status, status_text: req.status_text };
}

async function readQueue() {
  const rows = new Map();
  try {
    const text = await readFile(QFILE, "utf8");
    for (const line of text.split("\n")) {
      const t = line.trim();
      if (t) { try { const r = JSON.parse(t); rows.set(r.id, r); } catch { /* 跳过坏行 */ } }
    }
  } catch { /* 还没有主队列文件 */ }
  try {
    for (const f of await readdir(INBOX)) {
      if (!f.endsWith(".json")) continue;
      try {
        const r = JSON.parse(await readFile(join(INBOX, f), "utf8"));
        if (!rows.has(r.id)) rows.set(r.id, r);
      } catch { /* 跳过坏文件 */ }
    }
  } catch { /* 还没有 inbox */ }
  return rows;
}

let jwCache = { at: 0, text: "" };
function jwShow(no) {
  return new Promise(resolve => {
    execFile("python3", [EXEC_PY, "jw-show", String(no)], { timeout: 40000 }, (err, stdout) => {
      resolve(err ? "" : String(stdout || "").trim());
    });
  });
}

export async function dispatchStatus(id) {
  const rows = await readQueue();
  const r = rows.get(id);
  if (!r) return { ok: false, error: "查不到这个请求号" };
  const out = { ok: true, id: r.id, seat: r.seat, label: r.label, channel: r.channel, status: r.status, status_text: r.status_text || "", d_number: r.d_number || null, jw_number: r.jw_number || null, letter: r.letter || null, pc_file: r.pc_file || null, submission: r.submission || null, updated_at: r.updated_at || r.ts };
  if (r.channel === "tokyo" && r.jw_number) {
    // 活查登记处：认领/开工只认 jw show 的现行状态，不凭本地记录猜
    if (Date.now() - jwCache.at > 15000 || jwCache.no !== r.jw_number) {
      const text = await jwShow(r.jw_number);
      jwCache = { at: Date.now(), no: r.jw_number, text };
    }
    if (jwCache.text) {
      const cols = jwCache.text.split("\t");
      // jw show 列：号 标题 发件 象限 状态 认领槽 截止 停放条件 凭据指针 文件名 发号时刻 认领时刻 回
      out.registry_state = cols[4] || "";
      out.claimed_by = cols[5] || "";
      out.receipt = "";
      if (cols[8] && cols[8].indexOf("path") >= 0) {
        try { const pj = JSON.parse(cols[8]); const base = String(pj.path || "").split("/").pop(); if (base) out.receipt = base; } catch { out.receipt = ""; }
      }
      if (out.registry_state && out.registry_state !== "已发号") {
        out.status_text = "登记处现行状态：" + out.registry_state + (out.claimed_by ? "（认领槽 " + out.claimed_by + "）" : "") + (out.receipt ? "；回执 " + out.receipt : "") + "。原始状态：已发出（信 " + r.jw_number + " 已落收件夹）";
      }
    }
  }
  return out;
}
