/*
 * 模特队上场接线（wb/model-wire-20261204）
 *
 * 只做接线：帧素材、标定数值、图片本体一律不碰；声音文件只在集成树 public/assets/
 * 落位，本文件只写路径引用。受现行声音总开关 chitu.sound 管，首次交互前不播、失败静默。
 *
 * 姿态映射（按工位几何分，2026-12-05 线5审计问题 2 定版）：
 *   kneel  = 跪坐陪站，高位/标准工位
 *   crawl  = 伏低陪站，低位工位
 *   工位档位只从席位数据推导：席位所属组在合同里的 depth（工位进深，与全场
 *   桌宽/桌距分档同一刀，见 studio.js deskZones）<5 ＝低位 → crawl；≥5 ＝
 *   标准 → kneel。数据来源两条：sync 名单行自带 depth/low，或 stationFor
 *   回调返回的工位对象带 depth。不许再按 workerId 哈希分派——同一工位的
 *   姿态必须能从它的席位数据当场算出来。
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

  // 工位档位推导：入参可以是 sync 名单行、stationFor 返回的工位对象，或
  // 直接的 depth 数值/"low"|"standard" 字串。认不出档位时按标准位算。
  function stationClassOf(info) {
    if (info == null) return "standard";
    if (typeof info === "string") return info === "low" ? "low" : "standard";
    if (typeof info === "number") return info < 5 ? "low" : "standard";
    if (typeof info === "boolean") return info ? "low" : "standard";
    if (typeof info.low === "boolean") return info.low ? "low" : "standard";
    if (typeof info.stationClass === "string") return info.stationClass === "low" ? "low" : "standard";
    if (typeof info.depth === "number") return info.depth < 5 ? "low" : "standard";
    if (info.group && typeof info.group.depth === "number") return info.group.depth < 5 ? "low" : "standard";
    return "standard";
  }

  // 陪站姿态只看工位档位：低位 crawl、标准 kneel。workerId 本身不参与计算。
  function standbyFrameFor(workerId, info) {
    return stationClassOf(info) === "low" ? "crawl" : "kneel";
  }

  const defaultAssetFile = (modelId, frame) =>
    "court-model-" + modelId + "-" + frame + "-calibrated.webp";

  /**
   * @param {object}  [o]
   * @param {object}  [o.storage]             读取 chitu.sound 的存储（默认 localStorage）
   * @param {function}[o.audioFactory]        (path, loop) => {play(), stop()}
   * @param {function}[o.assetFile]           (modelId, frame) => 图片文件名（默认走 -calibrated.webp 口径）
   * @param {function}[o.stationFor]          (workerId) => {x,z,depth?} 工位坐标；带 depth 时兼作姿态档位来源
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
    const performers=o.performers || MODEL_IDS;
    const canAssign=o.canAssign || (()=>true);
    const durationFor=o.durationFor || (()=>undefined);
    const serviceMode=Boolean(o.performers);
    const serviced=new Set();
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
    let stationClasses = new Map(); // workerId -> "low"|"standard"，由 sync 名单行携带的工位几何推导
    let pendingCompletes = new Set();
    let lastEvents = [];           // 本次 advance 真正播放的声音
    let lastAttempts = [];         // 本次 advance 尝试播放的声音（含被门禁拦下的）
    let walkHandles = new Map();   // assignment -> walk audio handle
    let pendingSounds = [];        // 错峰排程中的声音 {at, kind, path, loop, assignment}

    // 跪下三声错峰（口径：先衣料声、到达声与呻吟紧随；全审线6问题 5）。
    const STANDBY_STAGGER = Object.freeze({ kneel: 0, arrive: 150, moan: 400 });
    // 行走循环错峰与上限（全审线6问题 8）：同刻多条循环错开起播、同时
    // 最多三条，超出的静默走位，不许叠到爆音。
    const WALK_STAGGER_MS = 130;
    const MAX_WALK_LOOPS = 3;
    const WALK_PHASES = Object.freeze(["leave-line", "approach", "return"]);

    const soundOn = () => { try { return storage.getItem("chitu.sound") === "on"; } catch { return false; } };
    const canPlay = () => enabled && unlocked && soundOn();

    function attemptPlay(kind, path, loop, assignment) {
      lastAttempts.push({ kind, path });
      if (!canPlay()) return null;
      const handle = audioFactory(path, !!loop);
      handle.play();
      lastEvents.push({ kind, path });
      return handle;
    }

    // 延时起播：delay<=0 立即响；否则排进 pendingSounds，由 advance 到点冲刷。
    function scheduleSound(kind, path, loop, assignment, delayMs, time) {
      if (!(delayMs > 0)) {
        const handle = attemptPlay(kind, path, loop, assignment);
        if (handle && loop) walkHandles.set(assignment, handle);
        return handle;
      }
      pendingSounds.push({ at: time + delayMs, kind, path, loop: !!loop, assignment });
      return null;
    }

    function dropPending(assignment) {
      if (assignment) pendingSounds = pendingSounds.filter(p => p.assignment !== assignment);
      else pendingSounds = [];
    }

    function flushPending(time) {
      if (!pendingSounds.length) return;
      const due = [];
      pendingSounds = pendingSounds.filter(p => {
        if (p.at <= time) { due.push(p); return false; }
        return true;
      });
      for (const p of due) {
        if (p.assignment && assignments.get(p.assignment.workerId) !== p.assignment) continue; // 人已回队
        const handle = attemptPlay(p.kind, p.path, p.loop, p.assignment);
        if (handle && p.loop) walkHandles.set(p.assignment, handle);
      }
    }

    function activeWalkCount() {
      let n = walkHandles.size;
      for (const p of pendingSounds) if (p.loop) n++;
      return n;
    }

    function stopWalk(assignment) {
      const handle = walkHandles.get(assignment);
      if (handle) { handle.stop(); walkHandles.delete(assignment); }
    }

    // 起一条行走循环：已在响/已排程的不重起；到上限不再叠；起播时刻按
    // 当前在响＋排程中的循环数错开。
    function startWalk(a, time) {
      if (walkHandles.get(a)) return;
      if (pendingSounds.some(p => p.loop && p.assignment === a)) return;
      const count = activeWalkCount();
      if (count >= MAX_WALK_LOOPS) return;
      scheduleSound("walk", SOUND.walk, true, a, count * WALK_STAGGER_MS, time);
    }

    function enterPhase(a, phase, time) {
      stopWalk(a);
      dropPending(a);
      a.phase = phase;
      a.phaseStart = time;
      a.span=durationFor(a,phase) ?? durations[phase];
      if (WALK_PHASES.includes(phase)) {
        startWalk(a, time); // 去程与回程同口径：行走中循环（全审线6问题 4）
      } else if (phase === "standby") {
        scheduleSound("kneel", SOUND.kneel, false, a, STANDBY_STAGGER.kneel, time);
        scheduleSound("arrive", SOUND.arrive, false, a, STANDBY_STAGGER.arrive, time);
        const index = Math.min(SOUND.moans.length - 1, Math.max(0, Math.floor(rng() * SOUND.moans.length)));
        if(!serviceMode)scheduleSound("moan", SOUND.moans[index], false, a, STANDBY_STAGGER.moan, time);
      } else if (phase === "rise") {
        attemptPlay("leave", SOUND.leave, false, a);
      }
    }

    function release(a) {
      stopWalk(a);
      dropPending(a);
      if(serviceMode && working.includes(a.workerId))serviced.add(a.workerId);
      assignments.delete(a.workerId);
    }

    // 声音门禁对齐（全审线6问题 7）：总开关关掉时行走循环立即停，不等
    // 相位切换；重新打开时正在走位的补起循环。advance 每轮对齐一次，
    // 开关一切换下一轮即生效；refresh() 是同一对齐的显式入口。
    function enforceSoundGate(time) {
      if (!canPlay()) {
        for (const a of assignments.values()) stopWalk(a);
        return;
      }
      for (const a of assignments.values()) {
        if (WALK_PHASES.includes(a.phase)) startWalk(a, time);
      }
    }

    function refill(time) {
      const busy = new Set([...assignments.values()].map(a => a.modelId));
      for (const workerId of queue.slice()) {
        const available=performers.filter(id=>!busy.has(id) && canAssign(id));
        const candidate=o.randomAssignment?Math.min(available.length-1,Math.floor(rng()*available.length)):0;
        const free=available[candidate];
        if (!free) break;
        queue.shift();
        busy.add(free);
        const a = {
          workerId,
          modelId: free,
          phase: "leave-line",
          phaseStart: time,
          service:performers.indexOf(free)%2===0?"理线":"擦鞋",
          // 姿态档位：名单行带了几何就用名单的，否则问 stationFor 要工位对象推导。
          standbyFrame: standbyFrameFor(workerId,
            stationClasses.has(workerId) ? stationClasses.get(workerId) : stationFor(workerId))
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
          service:a.service,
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
        serviced.clear();
        for (const a of assignments.values()) stopWalk(a);
        assignments = new Map();
        queue = [];
        working = [];
        pendingCompletes.clear();
        walkHandles.clear();
        pendingSounds = [];
        return render();
      }

      flushPending(time);

      // 显式完工信号
      for (const id of pendingCompletes) {
        const a = assignments.get(id);
        if (a && a.phase !== "rise" && a.phase !== "return") enterPhase(a, "rise", time);
      }
      pendingCompletes.clear();

      // 不再干活的席位：起身回队
      for (const a of [...assignments.values()]) {
        if (!working.includes(a.workerId) && a.phase !== "rise" && a.phase !== "return") {
          if(serviceMode && ["leave-line","approach"].includes(a.phase)){
            a.returnFromApproach=a.phase==="approach"?Math.min(a.span ?? 0,Math.max(0,time-a.phaseStart)):0;
            enterPhase(a,"return",time);
          }else enterPhase(a, "rise", time);
        }
      }

      // 帧链推进：时间跳过多个阶段时按各阶段实际起点连续推进，不丢帧
      for (const a of [...assignments.values()]) {
        for (let guard = 0; guard <= PHASES.length; guard++) {
          const span = a.span;
          if (span === undefined) break; // 陪站期间无声，等完工信号
          if (time - a.phaseStart < span) break;
          const at = a.phaseStart + span;
          if (a.phase === "leave-line") enterPhase(a, "approach", at);
          else if (a.phase === "approach") enterPhase(a, "standby", at);
          else if (a.phase === "standby") enterPhase(a,"rise",at);
          else if (a.phase === "rise") enterPhase(a, "return", at);
          else if (a.phase === "return") { release(a); break; }
        }
      }

      refill(time);
      enforceSoundGate(time);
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
          pendingSounds = [];
        }
        return advance(time);
      },

      /** 声音总开关切换时调（与 chituBgm.refresh 同口径）：关→行走循环
       * 立即停；开→正在走位的补起循环。 */
      refresh(time = now()) {
        lastEvents = [];
        lastAttempts = [];
        if (enabled) enforceSoundGate(time);
        return render();
      },
      isEnabled: () => enabled,

      /** 首次用户交互时调用；模块在浏览器里也会自己挂一次性监听。 */
      unlock() { unlocked = true; return this; },
      isUnlocked: () => unlocked,

      /**
       * 同步「正在干活」的席位，数组按开工先后排序。
       * 只有这些席位会配模特；多出的排队；同一席位只配一位。
       * 条目可以是席位 id 字串，或 {id, depth|low|stationClass}——带工位几何
       * 时姿态档位随名单一起进来（低位 crawl、标准 kneel），不带则回退到
       * stationFor 的工位对象推导。
       */
      sync(workingIds, time = now()) {
        const ids = [];
        for (const entry of (workingIds || [])) {
          const id = entry != null && typeof entry === "object" ? entry.id : entry;
          if (id == null || ids.includes(id)) continue;
          ids.push(id);
          if (entry != null && typeof entry === "object") stationClasses.set(id, stationClassOf(entry));
        }
        working = ids;
        for(const id of serviced)if(!ids.includes(id))serviced.delete(id);
        queue = queue.filter(id => ids.includes(id));
        for (const id of ids) {
          if (!assignments.has(id) && !queue.includes(id) && !serviced.has(id)) queue.push(id);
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

  const publicApi = Object.freeze({ MODEL_IDS, SOUND, PHASES, createModelWire, standbyFrameFor, stationClassOf });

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
      // 工位几何（depth/low）随名单透传，姿态档位由接线层从席位数据推导。
      const working = rows
        .filter(s => s && s.id != null && s.tone === "run")
        .sort((a, b) => (Number(a.started) || 0) - (Number(b.started) || 0));
      return instance.sync(working.map(s => ({ id: s.id, depth: s.depth, low: s.low })));
    };
    window.setModelTeamComplete = workerId => instance.complete(workerId);
  }

  return publicApi;
});
