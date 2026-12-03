// 赤兔面板六样体验功能页面层（只做功能，数据全走 /api/panel-features）：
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

  // ---------- ② 大活横幅 ----------
  var banner = null, bannerDetail = null;
  function renderBigjob() {
    try {
      var job = features.bigjob;
      if (!banner) {
        banner = el("div", "position:fixed;top:8px;left:50%;transform:translateX(-50%);z-index:60;background:rgba(38,28,12,.92);color:#f3e2ac;border:1px solid #d8b34a;border-radius:8px;padding:6px 14px;font-size:14px;cursor:pointer;box-shadow:0 2px 10px rgba(0,0,0,.4);white-space:nowrap");
        banner.title = "点开看逐件状态";
        bannerDetail = el("div", "position:fixed;top:46px;left:50%;transform:translateX(-50%);z-index:60;width:min(680px,94vw);max-height:60vh;overflow:auto;background:#fffdf4;color:#33270e;border:1px solid #d8b34a;border-radius:8px;padding:10px 14px;font-size:13px;box-shadow:0 4px 18px rgba(0,0,0,.35)");
        bannerDetail.hidden = true;
        banner.addEventListener("click", function () { bannerDetail.hidden = !bannerDetail.hidden; });
        document.body.appendChild(banner);
        document.body.appendChild(bannerDetail);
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
        var style = document.createElement("style");
        style.textContent = "@keyframes pf-marquee{from{transform:translateX(0)}to{transform:translateX(-50%)}}" +
          ".pf-strip-inner{display:inline-block;white-space:nowrap;animation:pf-marquee 60s linear infinite;padding-left:100%}";
        document.head.appendChild(style);
        strip = el("div", "position:fixed;left:0;right:0;bottom:0;z-index:55;background:rgba(38,28,12,.92);color:#f3e2ac;border-top:1px solid #d8b34a;font-size:13px;line-height:26px;overflow:hidden;height:26px");
        stripInner = el("span");
        stripInner.className = "pf-strip-inner";
        strip.appendChild(stripInner);
        document.body.appendChild(strip);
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
      if (!mo) return;
      if (!moneyCard) {
        moneyCard = el("div", "position:fixed;right:10px;bottom:36px;z-index:60;background:rgba(38,28,12,.92);color:#f3e2ac;border:1px solid #d8b34a;border-radius:8px;padding:6px 12px;font-size:13px;cursor:pointer;box-shadow:0 2px 10px rgba(0,0,0,.4)");
        moneyCard.title = "点开看逐件花费";
        moneyDetail = el("div", "position:fixed;right:10px;bottom:76px;z-index:60;width:min(480px,92vw);max-height:55vh;overflow:auto;background:#fffdf4;color:#33270e;border:1px solid #d8b34a;border-radius:8px;padding:10px 14px;font-size:13px;box-shadow:0 4px 18px rgba(0,0,0,.35)");
        moneyDetail.hidden = true;
        moneyCard.addEventListener("click", function () { moneyDetail.hidden = !moneyDetail.hidden; });
        document.body.appendChild(moneyCard);
        document.body.appendChild(moneyDetail);
      }
      var near = mo.items.filter(function (x) { return x.flag; });
      moneyCard.textContent = "今日花费 ¥" + mo.today_total + "（完成 " + mo.today_done_count + " 件、" + mo.today_costed_count + " 件记了金额）" +
        (near.length ? " · ⚠ " + near.length + " 件接近/超过 ¥100 顶" : "");
      moneyCard.style.borderColor = near.some(function (x) { return x.flag === "over"; }) ? "#e5484d" : "#d8b34a";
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
        zone = el("div", "position:fixed;right:10px;top:8px;z-index:61;width:min(430px,94vw);background:#fffdf4;color:#33270e;border:2px solid #e5484d;border-radius:8px;box-shadow:0 4px 18px rgba(0,0,0,.35)");
        var head = el("div", "display:flex;align-items:center;gap:8px;padding:8px 12px;cursor:pointer;background:#fdecec;border-radius:6px 6px 0 0");
        head.appendChild(el("strong", "font-size:15px", "等你定"));
        zoneBadge = el("span", "background:#e5484d;color:#fff;border-radius:10px;padding:0 8px;font-size:13px;line-height:20px", "0");
        head.appendChild(zoneBadge);
        head.appendChild(el("span", "color:#777;font-size:12px", "点标题收起/展开"));
        zoneBody = el("div", "max-height:62vh;overflow:auto;padding:6px 12px");
        head.addEventListener("click", function () { zoneBody.hidden = !zoneBody.hidden; });
        zone.appendChild(head);
        zone.appendChild(zoneBody);
        document.body.appendChild(zone);
      }
      zoneBadge.textContent = String(dec.count != null ? dec.count : dec.items.length);
      zone.style.display = dec.items.length ? "" : "none";
      zoneBody.innerHTML = "";
      if (dec.error) zoneBody.appendChild(el("div", null, dec.error));
      dec.items.forEach(function (item) {
        var box = el("div", "border-top:1px solid #e5d9ae;padding:8px 0");
        var title = el("div", null, item.id + " · " + item.waiter + (item.waited_hours != null ? " · 已等 " + (item.waited_hours >= 48 ? Math.round(item.waited_hours / 24) + " 天" : item.waited_hours + " 小时") : ""));
        title.style.fontWeight = "bold";
        box.appendChild(title);
        box.appendChild(el("div", "margin:4px 0", item.matter));
        if (item.advice) {
          var adv = el("div", "background:#fff8e6;border:1px solid #d8b34a;border-radius:6px;padding:4px 8px;margin:4px 0;color:#5b4a1f", item.advice);
          box.appendChild(adv);
        }
        var status = el("div", "margin-top:4px;color:#5b4a1f");
        (item.buttons || []).forEach(function (b) {
          var btn = el("button", "margin:4px 6px 0 0;padding:5px 12px;cursor:pointer", b.label);
          btn.type = "button";
          btn.addEventListener("click", function () { dispatch(b.seat, b.message, status, btn); });
          box.appendChild(btn);
        });
        box.appendChild(status);
        zoneBody.appendChild(box);
      });
    } catch (e) { /* 同上 */ }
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
        box.style.cssText = "border-top:1px solid #ccc;margin-top:8px;padding-top:8px";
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
        box.appendChild(el("p", "margin:2px 0;color:#555;font-size:12px", "✔ " + name.slice(0, 60)));
      });
      (p.failedItems || []).slice(-2).forEach(function (name) {
        box.appendChild(el("p", "margin:2px 0;color:#b03030;font-size:12px", "✘ " + name.slice(0, 60)));
      });
    } catch (e) { /* 同上 */ }
  }

  function load() {
    fetch("./api/panel-features", { cache: "no-store" })
      .then(function (r) { return r.json(); })
      .then(function (d) { features = d; renderBigjob(); renderDoneStrip(); renderMoney(); renderDecisions(); renderProfile(); })
      .catch(function () { /* 读不到就静默，下一轮再来 */ });
    fetch("./api/panel-seats", { cache: "no-store" })
      .then(function (r) { return r.json(); })
      .then(function (d) { seats = d.seats || []; })
      .catch(function () { });
  }

  function init() {
    load();
    setInterval(load, 60000);
    var tip = document.querySelector("[data-seat-tip]");
    if (tip) {
      var obs = new MutationObserver(function () { renderProfile(); });
      obs.observe(tip, { attributes: true, attributeFilter: ["hidden"], childList: true, subtree: true, characterData: true });
    }
  }

  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", init);
  else init();
})();
