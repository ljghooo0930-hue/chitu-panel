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

  function soundOn() {
    try { return localStorage.getItem("chitu.sound") === "on"; } catch (e) { return false; }
  }
  function unlock() { unlocked = true; }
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

  window.chituSfx = Object.freeze({
    play: play,
    notify: notify,
    classify: classify,
    soundOn: soundOn,
    ready: function () { return unlocked; }
  });
})();
