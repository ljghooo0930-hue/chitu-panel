// 赤兔面板「点人派活」页面层（只做功能，不做美化）：
//  1) 座位有 stuck（卡点）时，在人物头顶冒气泡显示现成人话；点开工位牌时卡点写在栏内最上面。
//     气泡只显示数据里现成的状态，页面不自己推断。
//  2) 点开工位牌（对话栏）后可直接给这个人派活：写清派给谁、他现在什么状态；
//     发送后只报「已发出」那一步的真状态，认领/开工靠面板对账显形，不冒充。
//  3) 左下角另有一个「点人派活」兜底入口（座位清单），工位牌匹配不上的座位也能派。
// 每个人物仍是朝堂原有的独立工位元素（可单独选中），本脚本只往工位牌里加内容，不动画面结构。
(function () {
  "use strict";
  var seats = [];
  var seatsAt = 0;

  function stuckText(stuck) {
    if (!stuck) return "";
    if (typeof stuck === "string") return stuck;
    if (typeof stuck !== "object") return "";
    // 生成器现行字段（watchdog-panel.json 实测）：waiting_text / unclaimed / oldest_wait_min
    var sentence = stuck.waiting_text || stuck.text || stuck.sentence || stuck.label || stuck.note || stuck.reason || "";
    var n = stuck.unclaimed != null ? stuck.unclaimed
      : stuck.unreceived != null ? stuck.unreceived
      : stuck.letters != null ? stuck.letters
      : stuck.count != null ? stuck.count
      : stuck.pending != null ? stuck.pending : null;
    var m = stuck.oldest_wait_min != null ? stuck.oldest_wait_min
      : stuck.wait_min != null ? stuck.wait_min
      : stuck.longest_wait_min != null ? stuck.longest_wait_min
      : stuck.waited_min != null ? stuck.waited_min
      : stuck.minutes != null ? stuck.minutes : null;
    var parts = [];
    if (n != null && n > 0) parts.push("有 " + n + " 封信没收");
    if (m != null && n != null && n > 0) parts.push("等了 " + m + " 分钟");
    var built = parts.join(" · ");
    if (sentence && built) return sentence + "（" + built + "）";
    return sentence || built || "";
  }

  // 派活提交成功后广播一声（第二批第 9 条：朝堂页皇帝走位听这个本地信号下阶面谕）。
  // 只报「提交成功」这一步，不冒充认领/开工；催办不走这个广播。
  function announceDispatch(seat) {
    try {
      window.dispatchEvent(new CustomEvent("chitu:dispatch-sent", {
        detail: { seat: seat.id, label: seat.label, target: seat.target }
      }));
    } catch (e) { /* 广播失败不许影响派活本身 */ }
  }

  function loadSeats() {
    return fetch("./api/panel-seats", { cache: "no-store" })
      .then(function (r) { return r.json(); })
      .then(function (d) { seats = d.seats || []; seatsAt = Date.now(); syncBubbles(); })
      .catch(function () { /* 读不到座位表就静默，面板本体不受影响 */ });
  }

  function findSeat(text) {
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

  // ---------- 头顶气泡 ----------
  var bubbleLayer = null;
  function bubbleAliases(seat) {
    var values = [seat.id, seat.label].concat(seat.aliases || []);
    var contract = window.chituContract;
    if (contract) {
      [seat.id, seat.target].concat(seat.aliases || []).forEach(function (value) {
        if (!value) return;
        var rosterId = contract.seatFor ? contract.seatFor(value) : value;
        var courtName = contract.courtName ? contract.courtName(rosterId || value) : null;
        if (courtName) values.push(courtName);
      });
    }
    var seen = {};
    return values.filter(function (value) {
      if (!value || seen[value]) return false;
      seen[value] = true;
      return true;
    });
  }
  function syncBubbles() {
    try {
      var layer = document.querySelector(".office-hotspots");
      if (!layer) return;
      if (!bubbleLayer) {
        bubbleLayer = document.createElement("div");
        bubbleLayer.className = "pd-bubbles";
        bubbleLayer.style.cssText = "position:absolute;inset:0;pointer-events:none;overflow:hidden;z-index:5";
        layer.appendChild(bubbleLayer);
      }
      var wanted = {};
      seats.forEach(function (s) {
        var t = stuckText(s.stuck);
        if (t) wanted[s.id] = { seat: s, text: t };
      });
      var existing = {};
      Array.prototype.forEach.call(bubbleLayer.children, function (el) {
        existing[el.getAttribute("data-pd-seat")] = el;
      });
      Object.keys(existing).forEach(function (id) {
        if (!wanted[id]) existing[id].remove();
      });
      Object.keys(wanted).forEach(function (id) {
        var el = existing[id];
        if (!el) {
          el = document.createElement("div");
          el.setAttribute("data-pd-seat", id);
          el.style.cssText = "position:absolute;transform:translate(-50%,-100%);background:#fff8e6;color:#5b4a1f;border:1px solid #d8b34a;border-radius:8px;padding:2px 8px;font-size:12px;line-height:1.5;white-space:nowrap;box-shadow:0 1px 4px rgba(0,0,0,.25)";
          bubbleLayer.appendChild(el);
        }
        if (el.textContent !== wanted[id].text) el.textContent = wanted[id].text;
        el.setAttribute("data-pd-aliases", JSON.stringify(bubbleAliases(wanted[id].seat)));
      });
      positionBubbles();
    } catch (e) { /* 气泡失败不许影响面板 */ }
  }

  function positionBubbles() {
    try {
      if (!bubbleLayer) return;
      var layer = bubbleLayer.parentElement;
      var buttons = layer.querySelectorAll("button");
      Array.prototype.forEach.call(bubbleLayer.children, function (el) {
        var aliases = [];
        try { aliases = JSON.parse(el.getAttribute("data-pd-aliases") || "[]"); } catch (e) { }
        var btn = null;
        Array.prototype.forEach.call(buttons, function (b) {
          if (btn || b.hidden) return;
          var label = b.getAttribute("aria-label") || "";
          for (var i = 0; i < aliases.length; i++) {
            if (aliases[i] && label.indexOf(aliases[i]) >= 0) { btn = b; break; }
          }
        });
        if (!btn || !btn.style.left) { el.style.display = "none"; return; }
        el.style.display = "";
        el.style.left = (btn.offsetLeft + btn.offsetWidth / 2) + "px";
        el.style.top = (btn.offsetTop - 6) + "px";
      });
    } catch (e) { /* 同上 */ }
  }

  // ---------- 工位牌（对话栏）注入 ----------
  var tipState = { seatId: null, polling: null };
  function renderTip() {
    try {
      var tip = document.querySelector("[data-seat-tip]");
      if (!tip || tip.hidden) return;
      var nameEl = tip.querySelector("[data-seat-name]");
      var teamEl = tip.querySelector("[data-seat-team]");
      var text = ((nameEl ? nameEl.textContent : "") + " " + (teamEl ? teamEl.textContent : "")).trim();
      var seat = findSeat(text);
      var stuckBox = tip.querySelector("[data-pd-stuck]");
      if (!stuckBox) {
        stuckBox = document.createElement("p");
        stuckBox.setAttribute("data-pd-stuck", "");
        stuckBox.style.cssText = "background:#fff8e6;border:1px solid #d8b34a;border-radius:6px;padding:4px 8px;color:#5b4a1f";
        var header = tip.querySelector("header");
        if (header && header.nextSibling) tip.insertBefore(stuckBox, header.nextSibling);
        else tip.insertBefore(stuckBox, tip.firstChild);
      }
      var st = seat ? stuckText(seat.stuck) : "";
      if (stuckBox.hidden !== !st) stuckBox.hidden = !st;
      if (st && stuckBox.textContent !== "卡点：" + st) stuckBox.textContent = "卡点：" + st;

      // ③催办键：卡点框旁一个按钮，点下经现行派活通道给这个座位递一封
      // 催办信（东京槽走正道发号落收件夹，对话席走转达），状态照派活口径报。
      var nudgeRow = tip.querySelector("[data-pd-nudge]");
      if (!nudgeRow) {
        nudgeRow = document.createElement("div");
        nudgeRow.setAttribute("data-pd-nudge", "");
        nudgeRow.style.cssText = "margin:4px 0";
        var nudgeBtn = document.createElement("button");
        nudgeBtn.type = "button";
        nudgeBtn.textContent = "催办";
        var nudgeStatus = document.createElement("span");
        nudgeStatus.style.cssText = "margin-left:8px;color:#5b4a1f";
        nudgeRow.appendChild(nudgeBtn);
        nudgeRow.appendChild(nudgeStatus);
        nudgeBtn.addEventListener("click", function () {
          var cur = nudgeRow._pdSeat, curStuck = nudgeRow._pdStuck;
          if (!cur || !curStuck) return;
          var msg = "【面板催办】老板在赤兔面板点了催办。你这边卡着：" + curStuck + "。请先回话说清卡在哪、需要谁配合，能办的直接办掉。";
          nudgeBtn.disabled = true;
          nudgeStatus.textContent = "正在提交…";
          fetch("./api/dispatch", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ seat: cur.id, message: msg }),
          }).then(function (r) { return r.json(); }).then(function (res) {
            if (!res.ok) { nudgeStatus.textContent = "没发出去：" + (res.error || "未知原因"); nudgeBtn.disabled = false; return; }
            nudgeStatus.textContent = res.status_text || "已提交";
            pollStatus(res.id, nudgeStatus, function () { nudgeBtn.disabled = false; });
          }).catch(function () {
            nudgeStatus.textContent = "没发出去：派活通道连不上";
            nudgeBtn.disabled = false;
          });
        });
        if (stuckBox.nextSibling) tip.insertBefore(nudgeRow, stuckBox.nextSibling);
        else tip.appendChild(nudgeRow);
      }
      nudgeRow._pdSeat = seat;
      nudgeRow._pdStuck = st;
      // 防自激循环：本函数被工位牌的 MutationObserver 盯着，无条件写 hidden
      // 属性（同值也算一次 mutation）会再触发自己、把页面冻死。值变了才写。
      // （2026-12-04 纪委施工线第8项验收实测定位并修复：拦截 A/B 对照验过。）
      var nudgeHidden = !(seat && seat.channel && st);
      if (nudgeRow.hidden !== nudgeHidden) nudgeRow.hidden = nudgeHidden;

      var box = tip.querySelector("[data-pd-box]");
      if (!box) {
        box = document.createElement("div");
        box.setAttribute("data-pd-box", "");
        box.style.cssText = "border-top:1px solid #ccc;margin-top:8px;padding-top:8px";
        tip.appendChild(box);
      }
      var seatId = seat ? seat.id : "__none__";
      // 防自激循环（续）：无通道座位渲染结果没有 textarea，原早退关只认
      // textarea，同座位每次被 MutationObserver 唤起都无条件 innerHTML
      // 重写 → 观察者再触发 → 微任务死循环冻页（2026-12-04 修眼线实测：
      // 点空地正常、点这类工位主线程堵死 >10s）。同座位同内容一律早退。
      var renderKey = seatId + "|" + (seat ? [seat.label || "", seat.state || "", seat.order || "", seat.channel || "", seat.unavailable || ""].join("|") : "");
      if (tipState.seatId === seatId && (box.querySelector("textarea") || (box.dataset.pdKey === renderKey && box.childNodes.length))) return;
      tipState.seatId = seatId;
      box.dataset.pdKey = renderKey;
      if (tipState.polling) { clearInterval(tipState.polling); tipState.polling = null; }
      box.innerHTML = "";
      if (!seat) return;
      var head = document.createElement("p");
      if (!seat.channel) {
        head.textContent = "派给：" + seat.label + " —— " + (seat.unavailable || "暂不可派");
        box.appendChild(head);
        return;
      }
      head.textContent = "派给：" + seat.label + " · 现在：" + (seat.state || "—") + (seat.order ? " · 在办 " + seat.order : "");
      box.appendChild(head);
      var ta = document.createElement("textarea");
      ta.rows = 3;
      ta.placeholder = "写下要派的活，点发送就走正式通道派下去";
      ta.style.cssText = "width:100%;box-sizing:border-box";
      box.appendChild(ta);
      var row = document.createElement("div");
      var btn = document.createElement("button");
      btn.type = "button";
      btn.textContent = "发送派活";
      var status = document.createElement("p");
      status.style.cssText = "margin:6px 0 0";
      row.appendChild(btn);
      box.appendChild(row);
      box.appendChild(status);
      btn.addEventListener("click", function () {
        var msg = ta.value.trim();
        if (!msg) { status.textContent = "先写下要派的活再发送"; return; }
        btn.disabled = true;
        status.textContent = "正在提交…";
        fetch("./api/dispatch", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ seat: seat.id, message: msg }),
        }).then(function (r) { return r.json(); }).then(function (res) {
          if (!res.ok) { status.textContent = "没发出去：" + (res.error || "未知原因"); btn.disabled = false; return; }
          status.textContent = res.status_text || "已提交";
          announceDispatch(seat);
          pollStatus(res.id, status, function () { btn.disabled = false; });
        }).catch(function () {
          status.textContent = "没发出去：派活通道连不上";
          btn.disabled = false;
        });
      });
    } catch (e) { /* 注入失败不许影响面板 */ }
  }

  function pollStatus(id, statusEl, done) {
    var tries = 0;
    if (tipState.polling) clearInterval(tipState.polling);
    tipState.polling = setInterval(function () {
      tries++;
      fetch("./api/dispatch-status?id=" + encodeURIComponent(id), { cache: "no-store" })
        .then(function (r) { return r.json(); })
        .then(function (st) {
          if (st && st.status_text) statusEl.textContent = st.status_text;
          if ((st && (st.status === "sent" || st.status === "failed")) || tries > 30) {
            clearInterval(tipState.polling); tipState.polling = null;
            if (done) done();
          }
        })
        .catch(function () { /* 下一轮再查 */ });
    }, 4000);
  }

  // ---------- 兜底座位清单 ----------
  function buildPicker() {
    var btn = document.createElement("button");
    btn.type = "button";
    btn.textContent = "点人派活";
    btn.style.cssText = "position:fixed;left:10px;bottom:10px;z-index:50;padding:8px 14px";
    var actions = document.querySelector(".court-view .panel-tools") || document.querySelector(".court-view .office-camera");
    if (actions) {
      btn.removeAttribute("style");
      btn.className = "court-tool";
      actions.appendChild(btn);
    } else document.body.appendChild(btn);
    var modal = document.createElement("div");
    modal.hidden = true;
    modal.setAttribute("data-dispatch-picker", "");
    modal.style.cssText = "position:fixed;left:10px;bottom:56px;z-index:50;width:min(430px,92vw);max-height:70vh;overflow:auto;background:#fff;color:#222;border:1px solid #999;border-radius:8px;padding:12px;box-shadow:0 4px 18px rgba(0,0,0,.3)";
    document.body.appendChild(modal);
    btn.addEventListener("click", function () {
      modal.hidden = !modal.hidden;
      if (!modal.hidden) {
        btn.closest("details")?.removeAttribute("open");
        renderPicker(modal);
      }
    });
  }

  function renderPicker(modal) {
    modal.innerHTML = "";
    var title = document.createElement("strong");
    title.textContent = "点一个人派活（状态为面板现行对账）";
    modal.appendChild(title);
    seats.forEach(function (s) {
      var row = document.createElement("div");
      row.style.cssText = "border-top:1px solid #ddd;padding:8px 0";
      var head = document.createElement("div");
      head.textContent = s.label + " · " + (s.state || "—") + (s.order ? " · 在办 " + s.order : "");
      row.appendChild(head);
      var st = stuckText(s.stuck);
      if (st) {
        var sb = document.createElement("div");
        sb.textContent = "卡点：" + st;
        sb.style.cssText = "background:#fff8e6;border:1px solid #d8b34a;border-radius:6px;padding:2px 8px;margin:4px 0;color:#5b4a1f";
        row.appendChild(sb);
        if (s.channel) {
          var nb = document.createElement("button");
          nb.type = "button";
          nb.textContent = "催办";
          var nstatus = document.createElement("span");
          nstatus.style.cssText = "margin-left:8px;color:#5b4a1f";
          nb.addEventListener("click", function () {
            var msg = "【面板催办】老板在赤兔面板点了催办。你这边卡着：" + st + "。请先回话说清卡在哪、需要谁配合，能办的直接办掉。";
            nb.disabled = true;
            nstatus.textContent = "正在提交…";
            fetch("./api/dispatch", {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({ seat: s.id, message: msg }),
            }).then(function (r) { return r.json(); }).then(function (res) {
              if (!res.ok) { nstatus.textContent = "没发出去：" + (res.error || "未知原因"); nb.disabled = false; return; }
              nstatus.textContent = res.status_text || "已提交";
              var tries = 0;
              var timer = setInterval(function () {
                tries++;
                fetch("./api/dispatch-status?id=" + encodeURIComponent(res.id), { cache: "no-store" })
                  .then(function (r) { return r.json(); })
                  .then(function (st2) {
                    if (st2 && st2.status_text) nstatus.textContent = st2.status_text;
                    if ((st2 && (st2.status === "sent" || st2.status === "failed")) || tries > 30) { clearInterval(timer); nb.disabled = false; }
                  }).catch(function () { });
              }, 4000);
            }).catch(function () { nstatus.textContent = "没发出去：派活通道连不上"; nb.disabled = false; });
          });
          var nrow = document.createElement("div");
          nrow.appendChild(nb);
          nrow.appendChild(nstatus);
          row.appendChild(nrow);
        }
      }
      if (!s.channel) {
        var no = document.createElement("div");
        no.textContent = s.unavailable || "暂不可派";
        row.appendChild(no);
      } else {
        var ta = document.createElement("textarea");
        ta.rows = 2;
        ta.placeholder = "写下要派的活";
        ta.style.cssText = "width:100%;box-sizing:border-box";
        var b = document.createElement("button");
        b.type = "button";
        b.textContent = "发送";
        var status = document.createElement("div");
        b.addEventListener("click", function () {
          var msg = ta.value.trim();
          if (!msg) { status.textContent = "先写下要派的活再发送"; return; }
          b.disabled = true;
          status.textContent = "正在提交…";
          fetch("./api/dispatch", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ seat: s.id, message: msg }),
          }).then(function (r) { return r.json(); }).then(function (res) {
            if (!res.ok) { status.textContent = "没发出去：" + (res.error || "未知原因"); b.disabled = false; return; }
            status.textContent = res.status_text || "已提交";
            announceDispatch(s);
            var tries = 0;
            var timer = setInterval(function () {
              tries++;
              fetch("./api/dispatch-status?id=" + encodeURIComponent(res.id), { cache: "no-store" })
                .then(function (r) { return r.json(); })
                .then(function (st2) {
                  if (st2 && st2.status_text) status.textContent = st2.status_text;
                  if ((st2 && (st2.status === "sent" || st2.status === "failed")) || tries > 30) { clearInterval(timer); b.disabled = false; }
                }).catch(function () { });
            }, 4000);
          }).catch(function () { status.textContent = "没发出去：派活通道连不上"; b.disabled = false; });
        });
        row.appendChild(ta);
        row.appendChild(b);
        row.appendChild(status);
      }
      modal.appendChild(row);
    });
  }

  function init() {
    if (!document.querySelector("[data-seat-tip]") && !document.querySelector(".office-hotspots")) return;
    loadSeats();
    setInterval(loadSeats, 30000);
    setInterval(positionBubbles, 1500);
    var tip = document.querySelector("[data-seat-tip]");
    if (tip) {
      var obs = new MutationObserver(function () { renderTip(); });
      obs.observe(tip, { attributes: true, attributeFilter: ["hidden"], childList: true, subtree: true, characterData: true });
    }
    buildPicker();
  }

  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", init);
  else init();
})();
