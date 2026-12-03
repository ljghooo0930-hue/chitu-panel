// 赤兔 · 第二批「真状态联动」纯逻辑（1506 第二批：第 4/10/11/6/9 条共用）。
// 只做判断与记账，不碰画面、不写任何账：吃 live.json 的 events 段，吐「这一轮新出的、
// 该演的」事件。studio.js 是唯一的调用方；这里全部可单测。
//
// events 段口径（柱 1，registry_events.py 已上线）：
//   {generatedAt, windowMinutes, cursor, issueCursor,
//    recent:[{key, seq, no, kind, seat, at, title}],   kind ∈ done/claim/issue/reject
//    pile:{<槽名>:{count, oldestAt}}, urgent:[{no, seat, at}]}
// 时间一律北京时间字符串 "YYYY-MM-DD HH:MM:SS"。

export function parseBeijingTime(value) {
  if (typeof value !== "string") return NaN;
  const mark = value.match(/\d{4}-\d{2}-\d{2}[ T]\d{2}:\d{2}(?::\d{2})?/);
  if (!mark) return NaN;
  const text = mark[0].replace(" ", "T");
  return Date.parse(/(?:Z|[+-]\d{2}:\d{2})$/.test(text) ? text : text + "+08:00");
}

export const beijingDay = value => {
  const ms = typeof value === "number" ? value : parseBeijingTime(value);
  if (!Number.isFinite(ms)) return "";
  return new Intl.DateTimeFormat("sv-SE", { timeZone: "Asia/Shanghai", year: "numeric", month: "2-digit", day: "2-digit" }).format(ms);
};

// 第 4 条口径：回执行翻完成不算完成，只认原件翻完成。
// 现行登记处的做法是「收讫/关账」把回执行本身翻完成（状态变更挂在回执号上，
// seat 是关账人），这类 done 事件的标题就是回执标题。页面只能按标题认：
// 回执/落锤回执/收讫开头、或纪委裁定/审结类关账件，一律不触发交接。
// （根治要数据段给 done 事件加「原件号/是否回执行」标记，已在回执里报纪委。）
const RECEIPT_DONE = /^(回执|落锤回执|收讫)/;
export function isReceiptDone(event) {
  if (!event || event.kind !== "done") return false;
  const title = String(event.title || "");
  return RECEIPT_DONE.test(title) || title.includes("纪委裁定") || title.includes("审结");
}

// 事件 seat（认领槽/收件槽名）→ 朝堂落点。slotMap 是 live.json 席位名→朝堂工位名
// （studio.js 的 liveSeatMap）；宰相、纪委是常驻人物（actors），其余对不上就不演。
export function mapEventSeat(seat, slotMap = {}, actorNames = ["宰相", "纪委"]) {
  if (!seat || typeof seat !== "string") return null;
  if (actorNames.includes(seat)) return { type: "actor", name: seat };
  const name = slotMap[seat];
  if (name) return { type: "seat", name };
  return null;
}

// 游标 intake：首次喂入只立基线（开页不补放历史，统筹口径第 3 条）；
// 之后按 key 去重，只吐没见过的新事件。urgent 没有 key，按号去重（基线同样吞掉）。
export function createEventIntake() {
  const seenKeys = new Set();
  const seenUrgent = new Set();
  let baselined = false;
  return {
    push(events) {
      if (!events || typeof events !== "object") return { fresh: [], urgentFresh: [], pile: null, cursor: null };
      const fresh = [];
      for (const event of events.recent || []) {
        if (!event || !event.key || seenKeys.has(event.key)) continue;
        seenKeys.add(event.key);
        if (baselined) fresh.push(event);
      }
      const urgentFresh = [];
      for (const item of events.urgent || []) {
        if (!item || !Number.isFinite(item.no) || seenUrgent.has(item.no)) continue;
        seenUrgent.add(item.no);
        if (baselined) urgentFresh.push(item);
      }
      if (seenKeys.size > 1024) {
        const keep = [...seenKeys].slice(-512);
        seenKeys.clear();
        for (const key of keep) seenKeys.add(key);
      }
      baselined = true;
      return { fresh, urgentFresh, pile: events.pile || null, cursor: events.cursor ?? null };
    },
    get baselined() { return baselined; }
  };
}

// 第 10 条：信堆四档高度（层数）。0 件不画。
export function pileTier(count) {
  if (!Number.isFinite(count) || count <= 0) return 0;
  if (count === 1) return 1;
  if (count <= 3) return 2;
  if (count <= 6) return 3;
  return 4;
}

// 第 10 条：最老一封的年龄档：>2 小时纸变黄，>8 小时再加红色压条。
export function pileAgeClass(oldestAt, nowMs) {
  const at = parseBeijingTime(oldestAt);
  if (!Number.isFinite(at) || !Number.isFinite(nowMs)) return "fresh";
  const age = nowMs - at;
  if (age > 8 * 3600 * 1000) return "red";
  if (age > 2 * 3600 * 1000) return "yellow";
  return "fresh";
}

// 第 11 条：一分钟最多跑 3 趟，其余进殿门口「急递匣」排队（匣数＝在等件数）；
// 窗口一空出来，匣里按先来后到补跑。一封只跑一次：offer 过的号再来直接忽略。
export function createUrgentLimiter({ limit = 3, windowMs = 60000, now = () => Date.now() } = {}) {
  const starts = [];
  const queue = [];
  const offered = new Set();
  const prune = () => {
    const floor = now() - windowMs;
    while (starts.length && starts[0] <= floor) starts.shift();
  };
  return {
    offer(no) {
      if (!Number.isFinite(no) || offered.has(no)) return "dup";
      offered.add(no);
      prune();
      if (starts.length < limit) {
        starts.push(now());
        return "run";
      }
      queue.push(no);
      return "box";
    },
    // 有一趟跑完时调：窗口有空位就放匣里队首那件出来跑，没有返回 null。
    release() {
      prune();
      if (queue.length && starts.length < limit) {
        starts.push(now());
        return queue.shift();
      }
      return null;
    },
    boxCount() { return queue.length; },
    runningCount() { prune(); return starts.length; }
  };
}

// 第 6 条：案前「今日封驳 N 件」。events 只有近 30 分钟窗口，给不出全天总数，
// 页面只能按本页开着期间亲见的 reject 事件累计（按北京日期分桶，跨日自动清零）。
// 与当天真数对齐要数据段补 rejectToday 计数，已在回执里报纪委。
export function createDayCounter() {
  const days = new Map();
  return {
    hit(at) {
      const day = beijingDay(at);
      if (!day) return 0;
      const next = (days.get(day) || 0) + 1;
      days.set(day, next);
      return next;
    },
    count(at) { return days.get(beijingDay(at)) || 0; }
  };
}
