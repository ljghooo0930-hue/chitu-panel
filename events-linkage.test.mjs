import test from "node:test";
import assert from "node:assert/strict";
import {
  parseBeijingTime, beijingDay, isReceiptDone, mapEventSeat,
  createEventIntake, pileTier, pileAgeClass, createUrgentLimiter, createDayCounter
} from "./events-linkage.mjs";

test("parseBeijingTime 按北京时间解析", () => {
  assert.equal(parseBeijingTime("2026-12-04 07:00:00"), Date.parse("2026-12-04T07:00:00+08:00"));
  assert.ok(Number.isNaN(parseBeijingTime("")));
  assert.ok(Number.isNaN(parseBeijingTime(null)));
  assert.equal(beijingDay("2026-12-04 00:30:00"), "2026-12-04");
});

test("isReceiptDone：回执行翻完成不算，原件翻完成才算", () => {
  // 真标题（登记处 1594/1595/1581/1565 号回执行）
  assert.equal(isReceiptDone({ kind: "done", title: "回执-回1578-1581三件已合入main" }), true);
  assert.equal(isReceiptDone({ kind: "done", title: "回执-回1588-1201与1303逐封亲核" }), true);
  assert.equal(isReceiptDone({ kind: "done", title: "落锤回执-回1500-避坑refix4已合入" }), true);
  // 原件标题（1578/1600 号）
  assert.equal(isReceiptDone({ kind: "done", title: "面板玩法第一批底座施工-events数据段" }), false);
  assert.equal(isReceiptDone({ kind: "done", title: "面板三处样式修改-等你定卡片统一风格" }), false);
  assert.equal(isReceiptDone({ kind: "claim", title: "回执-回1578" }), false);
});

test("mapEventSeat：槽名映射、人物直认、对不上返回 null", () => {
  const map = { work4: "work4", CO: "CO#1", work: "主会话" };
  assert.deepEqual(mapEventSeat("work4", map), { type: "seat", name: "work4" });
  assert.deepEqual(mapEventSeat("CO", map), { type: "seat", name: "CO#1" });
  assert.deepEqual(mapEventSeat("宰相", map), { type: "actor", name: "宰相" });
  assert.equal(mapEventSeat("work-temp-ruling", map), null);
  assert.equal(mapEventSeat("主聊天", map), null);
  assert.equal(mapEventSeat(null, map), null);
});

test("intake：首次只立基线不补放，之后只吐新事件且去重", () => {
  const intake = createEventIntake();
  const base = { cursor: 10, recent: [{ key: "chg:9", kind: "done" }, { key: "issue:100", kind: "issue" }], urgent: [{ no: 100, seat: "work4" }], pile: { work4: { count: 2 } } };
  const first = intake.push(base);
  assert.deepEqual(first.fresh, []);
  assert.deepEqual(first.urgentFresh, []);
  assert.deepEqual(first.pile, { work4: { count: 2 } });
  const second = intake.push({ cursor: 11, recent: [{ key: "chg:9", kind: "done" }, { key: "chg:11", kind: "done" }], urgent: [{ no: 100 }, { no: 101, seat: "work5" }] });
  assert.deepEqual(second.fresh.map(e => e.key), ["chg:11"]);
  assert.deepEqual(second.urgentFresh.map(e => e.no), [101]);
  const third = intake.push({ cursor: 11, recent: [{ key: "chg:11", kind: "done" }], urgent: [] });
  assert.deepEqual(third.fresh, []);
  assert.deepEqual(intake.push(null), { fresh: [], urgentFresh: [], pile: null, cursor: null });
});

test("pileTier 四档", () => {
  assert.equal(pileTier(0), 0);
  assert.equal(pileTier(1), 1);
  assert.equal(pileTier(2), 2);
  assert.equal(pileTier(3), 2);
  assert.equal(pileTier(4), 3);
  assert.equal(pileTier(6), 3);
  assert.equal(pileTier(7), 4);
  assert.equal(pileTier(30), 4);
});

test("pileAgeClass：2 小时黄、8 小时红", () => {
  const now = Date.parse("2026-12-04T12:00:00+08:00");
  assert.equal(pileAgeClass("2026-12-04 11:00:00", now), "fresh");
  assert.equal(pileAgeClass("2026-12-04 09:00:00", now), "yellow");
  assert.equal(pileAgeClass("2026-12-04 03:00:00", now), "red");
  assert.equal(pileAgeClass("", now), "fresh");
});

test("urgentLimiter：一分钟 3 趟，余数进匣，窗口空出补跑，同号不重跑", () => {
  let clock = 1000000;
  const limiter = createUrgentLimiter({ now: () => clock });
  assert.equal(limiter.offer(1), "run");
  assert.equal(limiter.offer(2), "run");
  assert.equal(limiter.offer(3), "run");
  assert.equal(limiter.offer(4), "box");
  assert.equal(limiter.offer(5), "box");
  assert.equal(limiter.boxCount(), 2);
  assert.equal(limiter.offer(4), "dup");
  // 同一分钟内跑完一趟也不补（窗口按开始时刻算）
  assert.equal(limiter.release(), null);
  clock += 61000;
  assert.equal(limiter.release(), 4);
  assert.equal(limiter.boxCount(), 1);
  assert.equal(limiter.release(), 5);
  assert.equal(limiter.boxCount(), 0);
  assert.equal(limiter.release(), null);
});

test("dayCounter：按北京日期累计封驳数", () => {
  const counter = createDayCounter();
  assert.equal(counter.hit("2026-12-04 09:00:00"), 1);
  assert.equal(counter.hit("2026-12-04 23:59:00"), 2);
  assert.equal(counter.count("2026-12-04 12:00:00"), 2);
  assert.equal(counter.count("2026-12-05 00:01:00"), 0);
  assert.equal(counter.hit("2026-12-05 00:02:00"), 1);
});
