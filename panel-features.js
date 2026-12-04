// 赤兔面板六样体验功能页面层（只做功能，数据走 /api/panel-features；纯静态站无接口时
// 兜底读刷新链同源产的 ./panel-features.json，字段口径与接口一致）：
//  ②大活总进度：顶部横幅（总数/已完/当前在办），点开看逐件状态与合入回执。
//  ⑤今日完成带：底部滚动条，今日完成件带完成时刻。
//  ④钱表：右下角今日花费卡，接近单件 ¥100 顶的件标红，点开看逐件。
//  ①「等你定」专区：右侧红标专区，等老板拍板的件带纪委建议＋按钮，
//     点按钮＝老板的决定，经现行派活通道（POST /api/dispatch）真递出。
//  ⑥点人看履历：工位牌里加一行今日履历（完成/判不过/卡住），数出自
//     同一接口，与回音表、面板卡点同源。
// 本脚本失败不许影响面板本体，全部渲染都包在 try 里。
(function () {
  "use strict";
  var features = null;
  var seats = [];

  function el(tag, css, text) {
    var e = document.createElement(tag);
    if (css) e.style.cssText = css;
    if (text != null) e.textContent = text;
    return e;
  }

  function dispatch(seatId, message, statusEl, btn) {
    if (btn) btn.disabled = true;
    statusEl.textContent = "正在提交…";
    fetch("./api/dispatch", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ seat: seatId, message: message }),
    }).then(function (r) { return r.json(); }).then(function (res) {
      if (!res.ok) { statusEl.textContent = "没发出去：" + (res.error || "未知原因"); if (btn) btn.disabled = false; return; }
      statusEl.textContent = res.status_text || "已提交";
      var tries = 0;
      var timer = setInterval(function () {
        tries++;
        fetch("./api/dispatch-status?id=" + encodeURIComponent(res.id), { cache: "no-store" })
          .then(function (r) { return r.json(); })
          .then(function (st) {
            if (st && st.status_text) statusEl.textContent = st.status_text;
            if ((st && (st.status === "sent" || st.status === "failed")) || tries > 30) { clearInterval(timer); if (btn) btn.disabled = false; }
          }).catch(function () { });
      }, 4000);
    }).catch(function () {
      statusEl.textContent = "没发出去：派活通道连不上";
      if (btn) btn.disabled = false;
    });
  }

  var dock = document.querySelector("[data-court-dock]");

  function dockModule(label, content) {
    var module = el("details");
    var head = el("summary", null, label);
    head.className = "dock-head";
    module.appendChild(head);
    module.appendChild(content);
    dock.appendChild(module);
    return module;
  }

  // ---------- ② 大活横幅 ----------
  var banner = null, bannerDetail = null;
  function renderBigjob() {
    try {
      var job = features.bigjob;
      if (!banner) {
        banner = el("div", "position:fixed;top:8px;left:50%;transform:translateX(-50%);z-index:60;background:rgba(38,28,12,.92);color:#f3e2ac;border:1px solid #d8b34a;border-radius:8px;padding:6px 14px;font-size:14px;cursor:pointer;box-shadow:0 2px 10px rgba(0,0,0,.4);white-space:nowrap");
        banner.title = "点开看逐件状态";
        bannerDetail = el("div", "position:fixed;top:46px;left:50%;transform:translateX(-50%);z-index:60;width:min(680px,94vw);max-height:60vh;overflow:auto;background:#fffdf4;color:#33270e;border:1px solid #d8b34a;border-radius:8px;padding:10px 14px;font-size:13px;box-shadow:0 4px 18px rgba(0,0,0,.35)");
        if (dock) {
          bannerDetail.className = "dock-paper";
          dockModule("大活进度", bannerDetail).insertBefore(banner, bannerDetail);
          banner.className = "dock-paper dock-summary";
          banner.removeAttribute("style");
          banner.removeAttribute("title");
          bannerDetail.removeAttribute("style");
        } else {
          bannerDetail.hidden = true;
          banner.addEventListener("click", function () { bannerDetail.hidden = !bannerDetail.hidden; });
          document.body.appendChild(banner);
          document.body.appendChild(bannerDetail);
        }
      }
      if (!job || job.error) { banner.textContent = "大活进度：暂时读不到（" + (job ? job.error : "无数据") + "）"; bannerDetail.innerHTML = ""; return; }
      banner.textContent = "大活 · " + job.title + "：" + job.done + " / " + job.total + " 已完" +
        (job.current ? " · 当前在办：" + job.current.label + "（" + job.current.state + "）" : " · 全部合入，等发布门") +
        (job.stale ? "（登记处拉不到，先看上次数据）" : "");
      bannerDetail.innerHTML = "";
      job.members.forEach(function (m) {
        var row = el("div", "border-top:1px solid #e5d9ae;padding:5px 0");
        var head = el("div", null, (m.done ? "✔ " : "… ") + m.label + "（信 " + m.no + "）· 登记处：" + m.state + (m.claimed_by ? " · 认领 " + m.claimed_by : ""));
        row.appendChild(head);
        if (m.receipt) {
          row.appendChild(el("div", "color:#5b4a1f", "合入回执 " + m.receipt.no + (m.receipt.commit ? " · 提交 " + m.receipt.commit : "")));
        }
        bannerDetail.appendChild(row);
      });
      bannerDetail.appendChild(el("div", "color:#777;margin-top:6px", job.note || ""));
    } catch (e) { /* 横幅失败不许影响面板 */ }
  }

  // ---------- ⑤ 今日完成带 ----------
  var strip = null, stripInner = null;
  function renderDoneStrip() {
    try {
      var items = features.done_today || [];
      if (!strip) {
        if (!dock) {
          var style = document.createElement("style");
          style.textContent = "@keyframes pf-marquee{from{transform:translateX(0)}to{transform:translateX(-50%)}}" +
            ".pf-strip-inner{display:inline-block;white-space:nowrap;animation:pf-marquee 60s linear infinite;padding-left:100%}";
          document.head.appendChild(style);
        }
        strip = el("div", "position:fixed;left:0;right:0;bottom:0;z-index:55;background:rgba(38,28,12,.92);color:#f3e2ac;border-top:1px solid #d8b34a;font-size:13px;line-height:26px;overflow:hidden;height:26px");
        stripInner = el("span");
        if (!dock) stripInner.className = "pf-strip-inner";
        strip.appendChild(stripInner);
        if (dock) {
          strip.className = "dock-paper";
          strip.removeAttribute("style");
          dockModule("今日完成", strip);
        } else {
          document.body.appendChild(strip);
        }
      }
      var text = items.length
        ? "今日完成 " + items.length + " 件：" + items.map(function (x) { return x.time.slice(11, 16) + " " + x.name; }).join("　·　")
        : "今日完成 0 件";
      if (stripInner.textContent !== text) stripInner.textContent = text;
    } catch (e) { /* 同上 */ }
  }

  // ---------- ④ 钱表 ----------
  var moneyCard = null, moneyDetail = null;
  function renderMoney() {
    try {
      var mo = features.money;
      if (!mo && !dock) return;
      if (!moneyCard) {
        moneyCard = el("div", "position:fixed;right:10px;bottom:36px;z-index:60;background:rgba(38,28,12,.92);color:#f3e2ac;border:1px solid #d8b34a;border-radius:8px;padding:6px 12px;font-size:13px;cursor:pointer;box-shadow:0 2px 10px rgba(0,0,0,.4)");
        moneyCard.title = "点开看逐件花费";
        moneyDetail = el("div", "position:fixed;right:10px;bottom:76px;z-index:60;width:min(480px,92vw);max-height:55vh;overflow:auto;background:#fffdf4;color:#33270e;border:1px solid #d8b34a;border-radius:8px;padding:10px 14px;font-size:13px;box-shadow:0 4px 18px rgba(0,0,0,.35)");
        if (dock) {
          moneyDetail.className = "dock-paper";
          dockModule("今日花费", moneyDetail).insertBefore(moneyCard, moneyDetail);
          moneyCard.className = "dock-paper dock-summary";
          moneyCard.removeAttribute("style");
          moneyCard.removeAttribute("title");
          moneyDetail.removeAttribute("style");
        } else {
          moneyDetail.hidden = true;
          moneyCard.addEventListener("click", function () { moneyDetail.hidden = !moneyDetail.hidden; });
          document.body.appendChild(moneyCard);
          document.body.appendChild(moneyDetail);
        }
      }
      if (!mo) {
        moneyCard.textContent = "";
        moneyCard.style.borderColor = "";
        moneyDetail.replaceChildren();
        return;
      }
      var near = mo.items.filter(function (x) { return x.flag; });
      moneyCard.textContent = "今日花费 ¥" + mo.today_total + "（完成 " + mo.today_done_count + " 件、" + mo.today_costed_count + " 件记了金额）" +
        (near.length ? " · ⚠ " + near.length + " 件接近/超过 ¥100 顶" : "");
      var over = near.some(function (x) { return x.flag === "over"; });
      moneyCard.style.borderColor = over ? "#e5484d" : dock ? "" : "#d8b34a";
      moneyDetail.innerHTML = "";
      moneyDetail.appendChild(el("strong", null, "单件累计花费（全账，实花口径）"));
      mo.items.forEach(function (x) {
        var row = el("div", "border-top:1px solid #e5d9ae;padding:5px 0" + (x.flag ? ";background:#fdecec" : ""));
        row.textContent = "¥" + x.total + (x.flag === "over" ? "（已过 ¥100 顶）" : x.flag === "near" ? "（接近 ¥100 顶）" : "") + " · " + x.title;
        moneyDetail.appendChild(row);
      });
      moneyDetail.appendChild(el("div", "color:#777;margin-top:6px", mo.scope || ""));
    } catch (e) { /* 同上 */ }
  }

  // ---------- ① 等你定专区 ----------
  var zone = null, zoneBody = null, zoneBadge = null;
  function renderDecisions() {
    try {
      var dec = features.decisions || { items: [] };
      if (!zone) {
        zone = el("section");
        zone.className = "decision-panel";
        var head = el("button");
        head.type = "button";
        head.className = "decision-head";
        head.setAttribute("aria-expanded", String(!dock));
        head.setAttribute("aria-controls", "decision-body");
        head.appendChild(el("strong", null, "等你定"));
        zoneBadge = el("span", null, "0");
        head.appendChild(zoneBadge);
        zoneBody = el("div");
        zoneBody.id = "decision-body";
        zoneBody.className = "decision-body";
        zoneBody.hidden = Boolean(dock);
        head.addEventListener("click", function () {
          zoneBody.hidden = !zoneBody.hidden;
          head.setAttribute("aria-expanded", String(!zoneBody.hidden));
        });
        zone.appendChild(head);
        zone.appendChild(zoneBody);
        if (dock) {
          // 老板 2026-12-04 点选定版：D 款深漆金字，不再走 ?memorial= 变款。
          zone.dataset.memorial = "D";
          dock.prepend(zone);
        }
        else document.body.appendChild(zone);
      }
      var count = dec.count != null ? dec.count : dec.items.length;
      zoneBadge.textContent = String(count);
      zoneBadge.hidden = Boolean(dock && !(count > 0));
      if (!dock) zone.style.display = dec.items.length ? "" : "none";
      var openDetails = new Set(Array.from(zoneBody.querySelectorAll("details[open]"), function (detail) {
        return detail.dataset.decisionId;
      }));
      zoneBody.innerHTML = "";
      if (dec.error) zoneBody.appendChild(el("div", null, dec.error));
      dec.items.forEach(function (item) {
        var box = el("article");
        var title = el("div");
        title.className = "decision-meta";
        var waited = item.waited_hours != null ? "已等 " + (item.waited_hours >= 48 ? Math.round(item.waited_hours / 24) + " 天" : item.waited_hours + " 小时") : "";
        if (dock) {
          var number = el("span", null, item.id);
          number.className = "memorial-number";
          var waiter = el("span", null, item.waiter);
          waiter.className = "memorial-waiter";
          title.appendChild(number);
          title.appendChild(waiter);
          if (waited) {
            var duration = el("span", null, waited);
            duration.className = "memorial-duration";
            title.appendChild(duration);
          }
        } else {
          title.textContent = item.id + " · " + item.waiter + (waited ? " · " + waited : "");
        }
        box.appendChild(title);
        if (dock) {
          var preview = (item.advice || "").replace(/^纪委建议[：:]\s*/, "").split(/[，,；;。！？!?]/)[0].trim();
          var adviceLine = el("div", null, preview ? "纪委建议 · " + preview : "纪委建议 · 暂无");
          adviceLine.className = "memorial-advice";
          box.appendChild(adviceLine);

          var detail = el("details");
          detail.className = "memorial-detail";
          detail.dataset.decisionId = item.id;
          detail.open = openDetails.has(detail.dataset.decisionId);
          detail.appendChild(el("summary", null, "详情"));
          detail.appendChild(el("p", null, item.matter));
          if (item.advice) detail.appendChild(el("p", null, item.advice));
          box.appendChild(detail);
        } else {
          box.appendChild(el("p", null, item.matter));
          if (item.advice) {
            var adv = el("div", null, item.advice);
            adv.className = "decision-advice";
            box.appendChild(adv);
          }
        }
        var status = el("div");
        status.className = "decision-status";
        var actions = el("div");
        actions.className = "decision-actions";
        (item.buttons || []).forEach(function (b) {
          var btn = el("button", null, b.label);
          btn.type = "button";
          btn.addEventListener("click", function () { dispatch(b.seat, b.message, status, btn); });
          actions.appendChild(btn);
        });
        box.appendChild(actions);
        box.appendChild(status);
        zoneBody.appendChild(box);
      });
    } catch (e) { /* 同上 */ }
  }

  // ---------- 公案（角柱模块，插在等你定之后；0 件隐藏，空状态不占位） ----------
  var gonganModule = null, gonganHead = null, gonganDetail = null;
  function renderGongan() {
    try {
      if (!dock) return;
      var g = features.gongan || { count: 0, oldest_at: null };
      if (!gonganModule) {
        gonganDetail = el("div");
        gonganDetail.className = "dock-paper";
        gonganModule = dockModule("公案", gonganDetail);
        gonganHead = gonganModule.querySelector("summary");
        // 等你定专区是角柱第一块，公案紧随其后（都是「等一个人来处理」的件）。
        if (zone && zone.parentNode === dock) dock.insertBefore(gonganModule, zone.nextSibling);
      }
      var count = g.count || 0;
      gonganModule.hidden = !(count > 0);
      if (gonganHead) gonganHead.textContent = "公案 · " + count + " 件";
      gonganDetail.innerHTML = "";
      gonganDetail.appendChild(el("div", null, "现在堆着 " + count + " 件" + (g.oldest_at ? "，最早一件是 " + g.oldest_at + " 送到的" : "") + "。"));
      gonganDetail.appendChild(el("div", "color:#777;margin-top:6px", "收件人认不出的信，没落到任何席位，先记在公案里，等认出来再分发。"));
    } catch (e) { /* 同上 */ }
  }

  // ---------- 供数过期标记（甲10 口径：generated_at 超 10 分钟即过期） ----------
  // 角柱这些数读 panel-features 静态供数：链一断，页面会静默落回旧数甚至 0，
  // 看不出过期。数字照旧显示，但供数超过 10 分钟没刷新时，相关模块条头必须
  // 挂一个看得见的「数据过期」标记，不许拿旧数装新鲜；数据新鲜时无标记。
  // 只动角柱显示层，不动供数链本身。
  var STALE_AFTER_MS = 10 * 60 * 1000;
  function featuresStale() {
    if (!features || !features.generated_at) return false;
    var m = /^(\d{4})-(\d{2})-(\d{2})[ T](\d{2}):(\d{2}):(\d{2})/.exec(String(features.generated_at));
    if (!m) return false;
    // generated_at 是服务端 CST 墙钟字符串，按本地墙钟解析（同一时区口径）。
    var t = new Date(+m[1], +m[2] - 1, +m[3], +m[4], +m[5], +m[6]).getTime();
    if (isNaN(t)) return false;
    return Date.now() - t > STALE_AFTER_MS;
  }
  function markStaleHead(head, stale) {
    if (!head) return;
    var badge = null;
    for (var i = 0; i < head.children.length; i++) {
      if (head.children[i].className === "pf-stale-badge") { badge = head.children[i]; break; }
    }
    if (!stale) { if (badge) badge.hidden = true; return; }
    if (!badge) {
      badge = el("span", "background:#b3261e;color:#fff;border-radius:4px;padding:0 6px;margin-left:8px;font-size:12px;font-weight:700;white-space:nowrap", "数据过期");
      badge.className = "pf-stale-badge";
      head.appendChild(badge);
    }
    badge.hidden = false;
  }
  function applyStaleMarks() {
    try {
      if (!dock) return; // 只动角柱（dock）显示层
      var stale = featuresStale();
      var heads = dock.querySelectorAll("summary.dock-head");
      for (var i = 0; i < heads.length; i++) markStaleHead(heads[i], stale);
      if (zone) markStaleHead(zone.querySelector(".decision-head"), stale);
    } catch (e) { /* 标记失败不许影响面板 */ }
  }

  // ---------- ⑥ 点人看履历（注入工位牌） ----------
  function stuckSentence(stuck) {
    if (!stuck) return "";
    var parts = [];
    if (stuck.unclaimed != null && stuck.unclaimed > 0) parts.push("有 " + stuck.unclaimed + " 封信没收" + (stuck.oldest_wait_min ? "，最久等了 " + stuck.oldest_wait_min + " 分钟" : ""));
    if (stuck.waiting_text) parts.push(stuck.waiting_text);
    return parts.join("；");
  }

  function profileFor(seat) {
    if (!features || !features.profiles || !seat) return null;
    var keys = [seat.id, seat.target].concat(seat.aliases || []);
    for (var i = 0; i < keys.length; i++) {
      if (keys[i] && features.profiles[keys[i]]) return features.profiles[keys[i]];
    }
    return null;
  }

  function findSeatByText(text) {
    if (!text) return null;
    var best = null;
    for (var i = 0; i < seats.length; i++) {
      var s = seats[i];
      var keys = [s.id, s.label].concat(s.aliases || []);
      for (var j = 0; j < keys.length; j++) {
        var k = keys[j];
        if (k && k.length >= 2 && (text.indexOf(k) >= 0 || k.indexOf(text) >= 0)) {
          if (!best || k.length > best.len) best = { seat: s, len: k.length };
        }
      }
    }
    return best ? best.seat : null;
  }

  function renderProfile() {
    try {
      var tip = document.querySelector("[data-seat-tip]");
      if (!tip || tip.hidden || !features) return;
      var nameEl = tip.querySelector("[data-seat-name]");
      var teamEl = tip.querySelector("[data-seat-team]");
      var text = ((nameEl ? nameEl.textContent : "") + " " + (teamEl ? teamEl.textContent : "")).trim();
      var seat = findSeatByText(text);
      var box = tip.querySelector("[data-pf-profile]");
      if (!box) {
        box = el("div");
        box.setAttribute("data-pf-profile", "");
        box.style.cssText = "border-top:1px solid #937047;margin-top:8px;padding-top:8px";
        tip.appendChild(box);
      }
      var p = profileFor(seat);
      // 防自激循环：本函数被工位牌的 MutationObserver 盯着，自己改 DOM 会再
      // 触发自己。内容签名没变就不许动 DOM（与 panel-dispatch renderTip 同款守卫）。
      var sig = (seat ? seat.id : "noseat") + "|" + (p
        ? [p.done, p.failed, stuckSentence(p.stuck), (p.items || []).join("~"), (p.failedItems || []).join("~")].join("|")
        : "none");
      if (box.dataset.pfSig === sig) return;
      box.dataset.pfSig = sig;
      if (!p) { box.innerHTML = ""; box.appendChild(el("p", "margin:0", "今日履历：回音表里今天没有这个座位的记录")); return; }
      var stuck = stuckSentence(p.stuck);
      box.innerHTML = "";
      box.appendChild(el("p", "margin:0", "今日履历：完成 " + p.done + " 件 · 判不过 " + p.failed + " 件 · 卡住：" + (stuck || "无")));
      (p.items || []).slice(-3).forEach(function (name) {
        box.appendChild(el("p", "margin:2px 0;color:#d8c49a;font-size:12px", "✔ " + name.slice(0, 60)));
      });
      (p.failedItems || []).slice(-2).forEach(function (name) {
        box.appendChild(el("p", "margin:2px 0;color:#eda08e;font-size:12px", "✘ " + name.slice(0, 60)));
      });
    } catch (e) { /* 同上 */ }
  }

  // 等你定件数基线：首轮只立基线不响，之后件数变多才唱报（court-sfx.js）。
  var prevDecisionCount = null;
  function applyFeatures(d) {
    features = d;
    // 等你定新增 → 太监唱报一声。总开关/首次交互/防抖由声效模块把关，
    // 模块不在位就静默跳过，不许影响六样功能本体。
    try {
      var dec = d && d.decisions;
      var dc = dec ? (dec.count != null ? dec.count : (dec.items || []).length) : null;
      if (dc != null) {
        if (prevDecisionCount != null && dc > prevDecisionCount && window.chituSfx) window.chituSfx.play("herald");
        prevDecisionCount = dc;
      }
    } catch (e) { /* 静默 */ }
    renderBigjob(); renderDoneStrip(); renderMoney(); renderDecisions(); renderGongan(); renderProfile();
    applyStaleMarks();
  }
  function load() {
    fetch("./api/panel-features", { cache: "no-store" })
      .then(function (r) { if (!r.ok) throw new Error("api " + r.status); return r.json(); })
      .then(applyFeatures)
      .catch(function () {
        // 纯静态站（如 Pages）没有 /api 接口：读刷新链同路同节奏产的静态
        // panel-features.json（与接口同一份推导、字段口径一致），不许页面自己编数。
        return fetch("./panel-features.json", { cache: "no-store" })
          .then(function (r) { if (!r.ok) throw new Error("json " + r.status); return r.json(); })
          .then(applyFeatures)
          .catch(function () { /* 两路都读不到就静默，下一轮再来 */ });
      });
    fetch("./api/panel-seats", { cache: "no-store" })
      .then(function (r) { return r.json(); })
      .then(function (d) { seats = d.seats || []; })
      .catch(function () { });
  }

  function init() {
    if (dock) {
      features = {};
      renderDecisions();
      renderGongan();
      renderBigjob();
      renderDoneStrip();
      renderMoney();
    }
    load();
    setInterval(load, 60000);
    // 链断时 load 一直失败、applyFeatures 不再跑：过期标记靠这条独立重判
    // 也要能自己冒出来，不能等下一份供数到达才判。
    setInterval(applyStaleMarks, 30000);
    var tip = document.querySelector("[data-seat-tip]");
    if (tip) {
      var obs = new MutationObserver(function () { renderProfile(); });
      obs.observe(tip, { attributes: true, attributeFilter: ["hidden"], childList: true, subtree: true, characterData: true });
    }
  }

  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", init);
  else init();
})();
