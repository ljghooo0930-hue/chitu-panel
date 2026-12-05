// 赤兔朝堂 · 事件声效小模块（托管 mp3 文件声，非 WebAudio 合成）：
//  完工＝编钟磬一击（court-sfx-complete）／清道夫打扫＝扫帚沙沙（court-sfx-sweep）／
//  新任务到＝木鱼一击（court-sfx-newtask）／失败·封驳上报＝低鼓一记（court-sfx-fail）／
//  等你定新增＝太监唱报（court-voice-herald-new）。
// 口径（定版七项第 6 项）：声效开关的唯一例外是上朝人声（studio.js 的
//  chituCourtVoice）；本模块五声一律受声音总开关管，与 studio.js 同读
//  localStorage 的 chitu.sound（开＝"on"，默认关）。
// 浏览器自动播放限制：用户没跟页面交互过（pointerdown/keydown）之前一律
//  不播；文件缺失/播放被拒一律静默，绝不报错断页。
// 防抖：同一类声效 2500ms 内只响一次；notify() 对一轮新事件每类最多喊
//  一声（完工连发也只一声），双保险。
(function () {
  "use strict";
  var FILES = {
    complete: "./assets/court-sfx-complete.mp3",
    sweep: "./assets/court-sfx-sweep.mp3",
    newtask: "./assets/court-sfx-newtask.mp3",
    fail: "./assets/court-sfx-fail.mp3",
    herald: "./assets/court-voice-herald-new.mp3"
  };
  var DEBOUNCE_MS = 2500;
  var unlocked = false;
  var clips = {}, lastPlayed = {};

  // 完工声互斥（全审线6问题 2）：同一件完工有两条管线会响——本模块的
  // complete 磬声（live.json 事件流）与 studio.js 的编钟 ringBell（台账
  // 「今天干成」计数）。两边共用这枚令牌：短窗口内先 claim 的先响，后到
  // 的 claim 失败、吞掉不响，一件完工只出一声。窗口 2500ms，与本模块
  // 自身防抖同口径（两条供数链的到达差通常在此之内）。studio.js 的
  // ringBell 敲钟前调 chituSfx.claimDone()；本模块 play("complete") 在
  // 真正起播前也先 claim——被开关/未解锁/文件损坏拦下的不 claim，不许
  // 一声没响还把另一条管线堵死。
  var DONE_CLAIM_WINDOW_MS = 2500;
  var doneClaimAt = 0;
  function claimDone() {
    var now = Date.now();
    if (doneClaimAt && now - doneClaimAt < DONE_CLAIM_WINDOW_MS) return false;
    doneClaimAt = now;
    return true;
  }

  function soundOn() {
    try { return localStorage.getItem("chitu.sound") === "on"; } catch (e) { return false; }
  }
  function unlock() { unlocked = true; bgmRefresh(); }
  try {
    window.addEventListener("pointerdown", unlock);
    window.addEventListener("keydown", unlock);
  } catch (e) { /* 监听挂不上就永远静默 */ }

  function clip(name) {
    if (!clips[name]) {
      var a = new Audio(FILES[name]);
      a.preload = "auto";
      a.addEventListener("error", function () { a.dataset.failed = "1"; });
      clips[name] = a;
    }
    return clips[name];
  }

  function play(name) {
    try {
      if (!FILES[name] || !unlocked || !soundOn()) return false;
      var now = Date.now();
      if (lastPlayed[name] && now - lastPlayed[name] < DEBOUNCE_MS) return false;
      var a = clip(name);
      if (a.dataset.failed) return false;
      if (name === "complete" && !claimDone()) return false; // 编钟先响过：吞掉
      lastPlayed[name] = now;
      try { a.currentTime = 0; } catch (e) { }
      var p = a.play();
      if (p && p.catch) p.catch(function () { });
      return true;
    } catch (e) { return false; }
  }

  // 纯分类：一轮新事件（live.json events.recent 的 fresh）→ 该响的声效名。
  // 完工只认原件翻完成（第 4 条口径，与 events-linkage.isReceiptDone 同判）；
  // claim 等其余 kind 不响。
  function classify(fresh, isReceiptDone) {
    var wanted = {};
    if (!Array.isArray(fresh)) return wanted;
    for (var i = 0; i < fresh.length; i++) {
      var e = fresh[i] || {};
      if (e.kind === "done") { if (!(isReceiptDone && isReceiptDone(e))) wanted.complete = true; }
      else if (e.kind === "sweep") wanted.sweep = true;
      else if (e.kind === "issue") wanted.newtask = true;
      else if (e.kind === "reject") wanted.fail = true;
    }
    return wanted;
  }

  function notify(fresh, isReceiptDone) {
    var wanted = classify(fresh, isReceiptDone);
    var played = [];
    Object.keys(wanted).forEach(function (name) { if (play(name)) played.push(name); });
    return played;
  }

  // 新主账不走 live.json 的登记表事件，按同一公开喂数的连续快照判断。
  var previousLedger = null;
  var previousLedgerAt = 0;
  window.addEventListener("chitu:ledger-feed", function (event) {
    var feed = event.detail;
    var at = Date.parse(feed.as_of);
    if (!Number.isFinite(at) || at <= previousLedgerAt || !Array.isArray(feed.tickets)) return;
    var next = new Map();
    var fresh = [];
    var rows = feed.tickets.concat(Array.isArray(feed.history) ? feed.history : []);
    rows.forEach(function (ticket) {
      var id = ticket.ticket_no;
      var previous = previousLedger && previousLedger.get(id);
      var verified = ticket.ledger_status === "VERIFIED";
      var rounds = ticket.rework_rounds || 0;
      next.set(id, {verified: verified, rounds: rounds});
      if (!previousLedger || ticket.ledger_status === "WITHDRAWN") return; // 首批只立基线。
      if (!previous) fresh.push({kind: "issue"});
      if (verified && !(previous && previous.verified)) fresh.push({kind: "done"});
      if (rounds > (previous ? previous.rounds : 0)) fresh.push({kind: "reject"});
    });
    previousLedger = next;
    previousLedgerAt = at;
    notify(fresh);
  });

  window.chituSfx = Object.freeze({
    play: play,
    notify: notify,
    classify: classify,
    soundOn: soundOn,
    claimDone: claimDone,
    ready: function () { return unlocked; }
  });

  // —— 背景音乐（PILOT-001 接线）：上朝（court 场面）播 session、平日／退朝
  // 播 ambient，循环。与事件声效同一把关口径：受同一个声音总开关
  // chitu.sound 管（默认关、不许另立开关）、首次用户交互（unlock）之前
  // 一律不出声；文件缺失/播放被拒一律静默。开关关时两首都停，页面行为
  // 与接线前完全一致。studio.js 在场面开始/结束与声音开关切换时调
  // chituBgm.setScene/refresh，本模块不反向依赖 studio。
  var BGM_FILES = {
    session: "./assets/court-bgm-session.mp3",
    ambient: "./assets/court-bgm-ambient.mp3"
  };
  var bgmClips = {}, bgmFailed = {};
  var bgmScene = "none"; // "court"＝上朝；其余（rest/none）＝平日／退朝

  function bgmTrack() { return bgmScene === "court" ? "session" : "ambient"; }

  function bgmClip(name) {
    if (!bgmClips[name]) {
      var a = new Audio(BGM_FILES[name]);
      a.preload = "auto";
      a.loop = true;
      a.addEventListener("error", function () { bgmFailed[name] = true; });
      bgmClips[name] = a;
    }
    return bgmClips[name];
  }

  function bgmRefresh() {
    try {
      var want = (unlocked && soundOn()) ? bgmTrack() : null;
      Object.keys(BGM_FILES).forEach(function (name) {
        if (name === want) {
          if (bgmFailed[name]) return;
          var a = bgmClip(name);
          if (a.paused) { var p = a.play(); if (p && p.catch) p.catch(function () { }); }
        } else if (bgmClips[name] && !bgmClips[name].paused) {
          bgmClips[name].pause();
        }
      });
      return want;
    } catch (e) { return null; }
  }

  function bgmSetScene(name) {
    bgmScene = name || "none";
    return bgmRefresh();
  }

  // 起播时机并进上面现行 unlock()（首次 pointerdown/keydown 时一并
  // bgmRefresh），不另挂监听；bgmRefresh 为同 IIFE 内的函数声明（提升
  // 可用），真正触发时 BGM 状态早已初始化完毕。

  window.chituBgm = Object.freeze({
    setScene: bgmSetScene,
    refresh: bgmRefresh,
    track: bgmTrack,
    scene: function () { return bgmScene; }
  });
})();
