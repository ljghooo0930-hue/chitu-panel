// 赤兔调度台 · 面板新账模块（正式切换第 5 步，2026-12-05）。
// 只读 ./panel-feed.json（主账数据，与 live.json 并行产出）：
//   六态计数＋逐单四档（没人领／领了没开工／在干／干到几成）＋依赖加显「在等 X」。
// 口径（合同 v0.4）：
//   - 干到几成只认 progress 真值；没回报只显已干时长，不许编百分比（§6.1/§9.8）。
//   - PENDING_CLAIM 且 depends_on_unmet 非空，加显「在等 <未清编号>」（§6.2 乙9）。
//   - 等你定／今日花费／大活进度不在新账范围，本模块不接（仍走现行来源）。
//   - 席位在干/空闲仍以 live.json 为准（逐线迁移见切换第 8 步），本模块只显单据态，
//     不改席位、不改牌匾、不碰 renderKey/pfSig。
// 本脚本失败不许影响面板本体，全部渲染都包在 try 里。
(function () {
  "use strict";

  var dock = document.querySelector("[data-court-dock]");
  if (!dock) return;

  function el(tag, css, text) {
    var e = document.createElement(tag);
    if (css) e.style.cssText = css;
    if (text != null) e.textContent = text;
    return e;
  }

  function fmtDur(sec) {
    if (sec == null || isNaN(sec) || sec < 0) return "—";
    sec = Math.floor(sec);
    if (sec < 60) return sec + "秒";
    if (sec < 3600) return Math.floor(sec / 60) + "分" + (sec % 60) + "秒";
    return Math.floor(sec / 3600) + "小时" + Math.floor((sec % 3600) / 60) + "分";
  }

  // 钟点一律北京时间（线9审计 S3）：feed 的 as_of／resolve_deadline 是 UTC ISO，
  // 旧写法直截字符串会差 8 小时。走 Intl 按 Asia/Shanghai 格式化，解析不了才回退。
  var clockFmt = null;
  try {
    clockFmt = new Intl.DateTimeFormat("zh-CN", {
      timeZone: "Asia/Shanghai", hour12: false,
      hour: "2-digit", minute: "2-digit", second: "2-digit"
    });
  } catch (e) { clockFmt = null; }
  function fmtClock(iso) {
    if (!iso) return "—";
    var d = new Date(iso);
    if (isNaN(d.getTime())) return "—";
    if (clockFmt) {
      try { return clockFmt.format(d); } catch (e) { /* 落回退 */ }
    }
    try { return d.toISOString().slice(11, 19); } catch (e) { return "—"; }
  }

  var module = null, head = null, body = null;

  function ensureModule() {
    if (module) return;
    module = el("details");
    head = el("summary", null, "调度台 · 新账");
    head.className = "dock-head";
    body = el("div");
    module.appendChild(head);
    freshness = el("div", "position:absolute;left:10px;top:48px;z-index:8;padding:5px 10px;border-radius:4px;background:#402019;color:#ffddba;font-weight:700;pointer-events:none", "数据已过期");
    freshness.setAttribute("role", "status");
    freshness.hidden = true;
    module.appendChild(body);
    dock.parentElement.appendChild(freshness);
    dock.appendChild(module);
  }

  function tierSection(title, items, renderItem) {
    if (!items.length) return;
    var sec = el("div", "border-top:1px solid #e5d9ae;padding:5px 0");
    sec.appendChild(el("div", "font-weight:700", title + "（" + items.length + "）"));
    items.forEach(function (t) {
      var row = el("div", "padding:2px 0");
      if (t.slot) row.dataset.ledgerSlot = t.slot;
      row.dataset.ledgerTicket = t.ticket_no;
      row.addEventListener("mouseenter", function () {
        var canvas = document.querySelector(".studio-canvas");
        var lamp = JSON.parse(canvas?.dataset.ledgerLamps || "{}")[t.slot];
        var linked = lamp && lamp.asOf === body.dataset.ledgerAsOf;
        row.title = [t.slot, linked && (lamp.label + "（" + lamp.seat + "） · 灯" +
          (lamp.lit ? "亮" : "灭"))].filter(Boolean).join(" · ");
      });
      var label = renderItem(t);
      var marks = t.abnormal_reasons || [];
      if (marks.includes("加急 Q1")) label += " · 加急 Q1";
      if (t.abnormal) label += " · ⚠ " + (marks.filter(function (mark) {
        return mark !== "加急 Q1";
      }).join("、") || "异常");
      row.appendChild(el("div", t.abnormal ? "font-weight:700;color:#9a301e" : null, label));
      if (Object.prototype.hasOwnProperty.call(t, "total_seconds")) {
        var details = el("details", "overflow-wrap:anywhere");
        details.appendChild(el("summary", null, "时间账与合入"));
        var basis = t.estimate_basis;
        var samples = basis && basis.samples.map(function (sample) {
          return sample.ticket_no + "（" + fmtDur(sample.total_seconds) + "）";
        }).join("、");
        details.appendChild(el("div", null, "预计完成时间 " +
          (t.estimated_completion_at ? fmtClock(t.estimated_completion_at) + " 北京时间 · 同类实测 " + samples : "—（无同类实测）")));
        var waits = t.wait_seconds || {};
        details.appendChild(el("div", null, "总耗时 " + fmtDur(t.total_seconds) +
          " · 等待 " + ["S1", "S2", "S3", "S4"].map(function (key) {
            return key + " " + fmtDur(waits[key]);
          }).join(" / ") + " · 返工 " + t.rework_rounds + " 轮"));
        if (t.merge_required !== false && (t.merge_required || t.merge_commit)) {
          details.appendChild(el("div", null, t.merge_commit ?
            "已合入 " + (t.merge_line || "") + " " + t.merge_commit : "未合入"));
        }
        row.appendChild(details);
      }
      sec.appendChild(row);
    });
    body.appendChild(sec);
  }

  var freshness = null, expirationTimer = null, counts = null;
  function renderCounts(today) {
    if (!counts) {
      counts = el("div", null);
      counts.className = "dock-paper";
      dock.appendChild(counts);
      // The legacy completion strip uses the echo sheet, not the ledger.
      var style = el("style");
      style.textContent = "[data-court-dock] details:has(> summary[data-legacy-completion]) {display:none}";
      document.head.appendChild(style);
      var hideLegacy = function () {
        Array.from(dock.querySelectorAll("summary")).forEach(function (summary) {
          if (summary.textContent === "今日完成") summary.dataset.legacyCompletion = "";
        });
      };
      new MutationObserver(hideLegacy).observe(dock, {childList:true});
      hideLegacy();
    }
    counts.textContent = today ? "今日完成 " + today.completed + " 件 · 退回 " + today.rejected + " 笔"
      : "今日完成及退回数暂不可用";
  }
  function updateFreshness(feed, meta) {
    clearTimeout(expirationTimer);
    var deadline = meta && meta.as_of === feed.as_of ? Date.parse(meta.expires_at) : NaN;
    if (!Number.isFinite(deadline)) deadline = Date.parse(feed.as_of) + 300000;
    var remaining = deadline - Date.now();
    freshness.hidden = remaining > 0;
    renderCounts(remaining > 0 && meta && meta.as_of === feed.as_of ? meta.today : null);
    if (remaining > 0) expirationTimer = setTimeout(function () {
      freshness.hidden = false;
      publishLamps(null);
      renderCounts(null);
    }, remaining);
  }

  function publishLamps(batch) {
    if (batch) body.dataset.ledgerAsOf = batch.asOf;
    else delete body.dataset.ledgerAsOf;
    window.dispatchEvent(new CustomEvent("chitu:ledger-lamps", {detail: batch}));
  }

  function render(feed, meta) {
    try {
      ensureModule();
      updateFreshness(feed, meta);
      if (meta && meta.as_of === feed.as_of && Date.parse(meta.expires_at) > Date.now()) {
        window.dispatchEvent(new CustomEvent("chitu:ledger-feed", {detail: feed}));
      }
      var tickets = feed.tickets || [];
      var paired = meta && meta.as_of === feed.as_of && Date.parse(meta.expires_at) > Date.now();
      var by = function (state) {
        return tickets.filter(function (t) { return t.main_state === state; });
      };
      var pending = by("PENDING_CLAIM"), claimed = by("CLAIMED_NOT_STARTED"),
        doing = by("IN_PROGRESS"), blocked = by("BLOCKED"),
        verifying = by("PENDING_VERIFY"), verified = by("VERIFIED");
      // 过期只对还在干的单计：已核销/待核销的单心跳本就停了，标过期是噪声（feed 的
      // stale_count 不分状态，模块这里按状态过滤后自计）。
      var stale = tickets.filter(function (t) {
        return t.stale === true && (t.main_state === "IN_PROGRESS" ||
          t.main_state === "CLAIMED_NOT_STARTED" || t.main_state === "BLOCKED");
      }).length;
      head.textContent = "调度台 · 新账：没人领 " + pending.length + " · 领了没开工 " + claimed.length +
        " · 在干 " + doing.length + " · 卡住 " + blocked.length +
        (stale ? " · 过期 " + stale : "");
      body.innerHTML = "";

      tierSection("没人领", pending, function (t) {
        var s = t.ticket_no + (t.wait_seconds && t.wait_seconds.S1 != null ? " · 等了 " + fmtDur(t.wait_seconds.S1) : "");
        if (t.depends_on_unmet && t.depends_on_unmet.length) s += " · 在等 " + t.depends_on_unmet.join("、");
        return s;
      });
      tierSection("领了没开工", claimed, function (t) {
        return t.ticket_no + " · " + (t.claimant || "—") + (t.wait_seconds && t.wait_seconds.S2 != null ? " · 发号起 " + fmtDur(t.wait_seconds.S2) : "");
      });
      tierSection("在干", doing, function (t) {
        var s = t.ticket_no + " · " + (t.claimant || "—") + " · ";
        if (typeof t.progress === "number") s += "干到 " + t.progress + "%";
        else s += "已干 " + fmtDur(t.wait_seconds ? t.wait_seconds.S2 : null);
        if (t.stale === true) s += "（过期未更新）";
        return s;
      });
      tierSection("卡住", blocked, function (t) {
        var s = t.ticket_no + " · " + (t.claimant || "—");
        if (t.block_resolver) s += " · 责任人 " + t.block_resolver;
        if (t.block_reason) s += " · 原因 " + t.block_reason;
        if (t.resolve_deadline) s += " · 处置期限 " + fmtClock(t.resolve_deadline);
        return s;
      });
      tierSection("待核销", verifying, function (t) {
        return t.ticket_no + " · 核销人 " + (t.verify_owner || "—");
      });
      tierSection("已核销", verified, function (t) {
        return t.ticket_no + (t.wait_seconds && t.wait_seconds.S4 != null ? " · 用时 " + fmtDur(t.wait_seconds.S4) : "");
      });
      var staleNote = feed.as_of
        ? ("更新时刻 " + fmtClock(feed.as_of) + (stale ? " · " + stale + " 单过期（10 分钟未更新）" : ""))
        : "更新时刻未知";
      body.appendChild(el("div", "color:#777;margin-top:6px", staleNote + " · 单据状态以主账为准"));
      publishLamps(paired ? {asOf: feed.as_of, tickets: tickets} : null);
    } catch (e) { /* 模块失败不许影响面板 */ }
  }

  var newestBatch = null, newestPaired = false;
  function load() {
    try {
      var batchQuery = "?poll=" + Math.floor(Date.now() / 5000);
      var read = function (url) {
        return fetch(url + batchQuery, { cache: "no-store", signal: AbortSignal.timeout(8000) }).then(function (r) { return r.ok ? r.json() : null; });
      };
      Promise.all([read("./panel-feed.json"), read("./panel-feed-meta.json").catch(function () { return null; })])
        .then(function (batch) {
          if (batch[0]) {
            var stamp = batch[0].as_of;
            var paired = batch[1] && batch[1].as_of === stamp;
            if (newestBatch && (stamp < newestBatch ||
                (stamp === newestBatch && newestPaired && !paired))) return;
            newestBatch = stamp;
            newestPaired = paired;
            render(batch[0], batch[1]);
          }
          else { ensureModule(); head.textContent = "调度台 · 新账：暂时读不到"; }
        })
        .catch(function () { ensureModule(); head.textContent = "调度台 · 新账：暂时读不到"; });
    } catch (e) { /* 同上 */ }
  }

  load();
  setInterval(load, 5000);
})();
