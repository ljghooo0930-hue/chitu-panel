/*
 * 模特队上场接线（wb/model-wire-20261204）
 *
 * 只做接线：帧素材、标定数值、图片本体一律不碰；声音文件只在集成树 public/assets/
 * 落位，本文件只写路径引用。受现行声音总开关 chitu.sound 管，首次交互前不播、失败静默。
 *
 * 姿态映射（按帧义自定）：
 *   kneel  = 跪坐陪站，标准工位（默认）
 *   crawl  = 伏低陪站，低矮/桌案下工位
 *   本接线不读取工位几何，按 workerId 稳定哈希分流：偶 → kneel，奇 → crawl；
 *   同一工位始终同一姿态，且两种既有帧都用上。
 *
 * 帧链：leave-line → approach → (kneel|crawl) 陪站 → rise → return → 回队
 */
(function (root, factory) {
  const api = factory();
  if (typeof module === "object" && module.exports) module.exports = api;
  else root.chituModelWire = api;
})(typeof globalThis !== "undefined" ? globalThis : this, function () {
  "use strict";

  const MODEL_IDS = Object.freeze([
    "qipao", "black-high-slit", "burgundy-velvet", "flight-attendant", "maid",
    "nurse", "ol", "satsuki-nao", "yang-mi", "boyfriend-shirt"
  ]);

  const SOUND = Object.freeze({
    walk: "./assets/court-sfx-model-walk.mp3",
    arrive: "./assets/court-sfx-model-arrive.mp3",
    kneel: "./assets/court-sfx-model-kneel.mp3",
    moans: Object.freeze([
      "./assets/court-sfx-model-moan.mp3",     // v1
      "./assets/court-sfx-model-moan-v2.mp3",
      "./assets/court-sfx-model-moan-v3.mp3",
      "./assets/court-sfx-model-moan-v4.mp3",
      "./assets/court-sfx-model-moan-v5.mp3",
      "./assets/court-sfx-model-moan-v6.mp3"
    ]),
    leave: "./assets/court-sfx-model-leave.mp3"
  });

  const PHASES = Object.freeze(["leave-line", "approach", "standby", "rise", "return"]);
  const DEFAULT_DURATIONS = Object.freeze({
    "leave-line": 600, approach: 600, rise: 400, "return": 600
  });

  const defaultStorage = {
    getItem(key) {
      try { return globalThis.localStorage?.getItem(key) ?? null; } catch { return null; }
    }
  };

  function defaultAudioFactory(path, loop) {
    try {
      const audio = new Audio(path);
      if (loop) audio.loop = true;
      return {
        play() {
          try {
            const pending = audio.play();
            if (pending && typeof pending.catch === "function") pending.catch(() => {});
          } catch {}
        },
        stop() {
          try { audio.pause(); audio.currentTime = 0; } catch {}
        }
      };
    } catch {
      return { play() {}, stop() {} };
    }
  }

  // 稳定哈希：偶 → kneel，奇 → crawl。
  function standbyFrameFor(workerId) {
    let sum = 0;
    const id = String(workerId);
    for (let i = 0; i < id.length; i++) sum += id.charCodeAt(i);
    return sum % 2 === 0 ? "kneel" : "crawl";
  }

  const defaultAssetFile = (modelId, frame) =>
    "court-model-" + modelId + "-" + frame + "-calibrated.webp";

  /**
   * @param {object}  [o]
   * @param {object}  [o.storage]             读取 chitu.sound 的存储（默认 localStorage）
   * @param {function}[o.audioFactory]        (path, loop) => {play(), stop()}
   * @param {function}[o.assetFile]           (modelId, frame) => 图片文件名（默认走 -calibrated.webp 口径）
   * @param {function}[o.stationFor]          (workerId) => {x,z} 工位坐标
   * @param {function}[o.now]                 毫秒时钟
   * @param {function}[o.rng]                 [0,1) 随机源，用于六版呻吟抽取
   * @param {object}  [o.durations]           各移动帧时长
   * @param {function}[o.onRender]            每次状态变化回调
   */
  function createModelWire(o = {}) {
    const storage = o.storage || defaultStorage;
    const audioFactory = o.audioFactory || defaultAudioFactory;
    const assetFile = o.assetFile || defaultAssetFile;
    const stationFor = o.stationFor || (() => ({ x: 0, z: 0 }));
    const now = o.now || (() => Date.now());
    const rng = o.rng || Math.random;
    const durations = Object.assign({}, DEFAULT_DURATIONS, o.durations || {});
    const onRender = typeof o.onRender === "function" ? o.onRender : () => {};

    let enabled = false;   // 老板专属开关，默认关
    let unlocked = false;  // 首次交互前不播
    // 浏览器里自行接管首次交互解锁；Node 下由验证脚本显式 unlock()。
    if (typeof document !== "undefined" && typeof document.addEventListener === "function") {
      const onFirst = () => {
        unlocked = true;
        document.removeEventListener("pointerdown", onFirst, true);
        document.removeEventListener("keydown", onFirst, true);
      };
      document.addEventListener("pointerdown", onFirst, true);
      document.addEventListener("keydown", onFirst, true);
    }

    let assignments = new Map();   // workerId -> assignment
    let queue = [];                // 等待中的 workerId（先开工在前）
    let working = [];              // 当前「正在干活」的席位，按开工先后
    let pendingCompletes = new Set();
    let lastEvents = [];           // 本次 advance 真正播放的声音
    let lastAttempts = [];         // 本次 advance 尝试播放的声音（含被门禁拦下的）
    let walkHandles = new Map();   // assignment -> walk audio handle

    const soundOn = () => { try { return storage.getItem("chitu.sound") === "on"; } catch { return false; } };
    const canPlay = () => enabled && unlocked && soundOn();

    function play(kind, path, loop, assignment) {
      lastAttempts.push({ kind, path });
      if (!canPlay()) return null;
      const handle = audioFactory(path, !!loop);
      handle.play();
      lastEvents.push({ kind, path });
      return handle;
    }

    function stopWalk(assignment) {
      const handle = walkHandles.get(assignment);
      if (handle) { handle.stop(); walkHandles.delete(assignment); }
    }

    function enterPhase(a, phase, time) {
      stopWalk(a);
      a.phase = phase;
      a.phaseStart = time;
      if (phase === "leave-line" || phase === "approach") {
        const handle = play("walk", SOUND.walk, true, a);
        if (handle) walkHandles.set(a, handle);
      } else if (phase === "standby") {
        play("arrive", SOUND.arrive, false, a);
        play("kneel", SOUND.kneel, false, a);
        const index = Math.min(SOUND.moans.length - 1, Math.max(0, Math.floor(rng() * SOUND.moans.length)));
        play("moan", SOUND.moans[index], false, a);
      } else if (phase === "rise") {
        play("leave", SOUND.leave, false, a);
      }
    }

    function release(a) {
      stopWalk(a);
      assignments.delete(a.workerId);
    }

    function refill(time) {
      const busy = new Set([...assignments.values()].map(a => a.modelId));
      for (const workerId of queue.slice()) {
        const free = MODEL_IDS.find(id => !busy.has(id));
        if (!free) break;
        queue.shift();
        busy.add(free);
        const a = {
          workerId,
          modelId: free,
          phase: "leave-line",
          phaseStart: time,
          standbyFrame: standbyFrameFor(workerId)
        };
        assignments.set(workerId, a);
        enterPhase(a, "leave-line", time);
      }
    }

    function render() {
      const models = [...assignments.values()].map(a => {
        const frame = a.phase === "standby" ? a.standbyFrame : a.phase;
        const station = stationFor(a.workerId);
        return {
          workerId: a.workerId,
          modelId: a.modelId,
          frame,
          phase: a.phase,
          asset: assetFile(a.modelId, frame),
          x: station.x,
          z: station.z
        };
      });
      const state = Object.freeze({
        enabled,
        unlocked,
        queued: Object.freeze(queue.slice()),
        models: Object.freeze(models)
      });
      onRender(state);
      return state;
    }

    // 唯一的状态推进入口：所有声音事件都在同一次 advance 内累积。
    function advance(time) {
      lastEvents = [];
      lastAttempts = [];
      if (!enabled) {
        for (const a of assignments.values()) stopWalk(a);
        assignments = new Map();
        queue = [];
        working = [];
        pendingCompletes.clear();
        walkHandles.clear();
        return render();
      }

      // 显式完工信号
      for (const id of pendingCompletes) {
        const a = assignments.get(id);
        if (a && a.phase !== "rise" && a.phase !== "return") enterPhase(a, "rise", time);
      }
      pendingCompletes.clear();

      // 不再干活的席位：起身回队
      for (const a of [...assignments.values()]) {
        if (!working.includes(a.workerId) && a.phase !== "rise" && a.phase !== "return") {
          enterPhase(a, "rise", time);
        }
      }

      // 帧链推进：时间跳过多个阶段时按各阶段实际起点连续推进，不丢帧
      for (const a of [...assignments.values()]) {
        for (let guard = 0; guard <= PHASES.length; guard++) {
          const span = durations[a.phase];
          if (span === undefined) break; // 陪站期间无声，等完工信号
          if (time - a.phaseStart < span) break;
          const at = a.phaseStart + span;
          if (a.phase === "leave-line") enterPhase(a, "approach", at);
          else if (a.phase === "approach") enterPhase(a, "standby", at);
          else if (a.phase === "rise") enterPhase(a, "return", at);
          else if (a.phase === "return") { release(a); break; }
        }
      }

      refill(time);
      return render();
    }

    return {
      /** 老板专属开关。关闭时立刻清空全部模特，不留残影。 */
      setEnabled(flag, time = now()) {
        enabled = !!flag;
        if (!enabled) {
          for (const a of assignments.values()) stopWalk(a);
          assignments = new Map();
          queue = [];
          working = [];
          pendingCompletes.clear();
          walkHandles.clear();
        }
        return advance(time);
      },
      isEnabled: () => enabled,

      /** 首次用户交互时调用；模块在浏览器里也会自己挂一次性监听。 */
      unlock() { unlocked = true; return this; },
      isUnlocked: () => unlocked,

      /**
       * 同步「正在干活」的席位，数组按开工先后排序。
       * 只有这些席位会配模特；多出的排队；同一席位只配一位。
       */
      sync(workingIds, time = now()) {
        const ids = [];
        for (const id of (workingIds || [])) {
          if (id != null && !ids.includes(id)) ids.push(id);
        }
        working = ids;
        queue = queue.filter(id => ids.includes(id));
        for (const id of ids) {
          if (!assignments.has(id) && !queue.includes(id)) queue.push(id);
        }
        return advance(time); // 关闭态由 advance 统一清空，不留残影
      },

      /** 那件活完工：模特起身走回队列，席位不再算「正在干活」。 */
      complete(workerId, time = now()) {
        working = working.filter(id => id !== workerId);
        pendingCompletes.add(workerId);
        return advance(time);
      },

      tick(time = now()) { return advance(time); },

      snapshot() {
        return {
          enabled, unlocked,
          assistants: [...assignments.values()].map(a => ({ ...a })),
          queue: queue.slice(),
          working: working.slice(),
          lastEvents: lastEvents.slice(),
          lastAttempts: lastAttempts.slice()
        };
      },
      /** 供验证脚本读取的路径常量（只引用，不内嵌图片内容或哈希） */
      constants: Object.freeze({
        MODEL_IDS, SOUND, PHASES, DURATIONS: Object.freeze(durations)
      })
    };
  }

  const publicApi = Object.freeze({ MODEL_IDS, SOUND, PHASES, createModelWire, standbyFrameFor });

  // 浏览器全局桥：对齐 studio.js:1018 与 prompts.md:115 的页面接口约定。
  // 老板权限层调 setModelTeamEnabled；页面把 { id, tone, started } 工位喂给 setModelTeamSeats。
  if (typeof window !== "undefined") {
    const instance = createModelWire();
    window.chituModelWire = publicApi;
    window.chituModelWireInstance = instance;
    window.setModelTeamEnabled = enabled => instance.setEnabled(enabled);
    window.setModelTeamSeats = seats => {
      const rows = (seats || []).map(s => (typeof s === "string" ? { id: s } : s));
      // 只按正在干活的工位一对一分配；睡觉、等信等非 run 工位不派。
      const working = rows
        .filter(s => s && s.id != null && s.tone === "run")
        .sort((a, b) => (Number(a.started) || 0) - (Number(b.started) || 0));
      return instance.sync(working.map(s => s.id));
    };
    window.setModelTeamComplete = workerId => instance.complete(workerId);
  }

  return publicApi;
});
