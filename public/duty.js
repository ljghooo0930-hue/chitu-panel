// 赤兔 · 实时值班表。只读同源 live.json（生成器每分钟一算），每 30 秒重拉一次。
(() => {
  const $ = id => document.getElementById(id);
  const esc = s => String(s ?? "").replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;");
  function ago(epoch, nowEpoch) {
    if (!epoch) return "";
    const m = Math.max(0, Math.floor((nowEpoch - epoch) / 60));
    if (m < 1) return "刚刚";
    if (m < 60) return m + " 分钟前";
    const h = Math.floor(m / 60);
    return h + " 小时" + (m % 60 ? " " + (m % 60) + " 分" : "") + "前";
  }
  function render(data) {
    const nowEpoch = Math.floor(Date.now() / 1000);
    $("genAt").textContent = data.generatedAt || "—";
    $("genAgo").textContent = data.generatedEpoch ? "（" + ago(data.generatedEpoch, nowEpoch) + "）" : "";
    const sample = data.pc3SampleEpoch;
    const bridgeStatus = Number.isFinite(sample) && sample > 0
      ? " · 桥下行样本 " + data.pc3SampleAt + (nowEpoch - sample >= 600 ? "（已过期）" : "")
      : " · 桥下行样本时间未知";
    const pull = data.pc3PullEpoch;
    const pullStatus = Number.isFinite(pull) && pull > 0
      ? " · 桥上次成功拉取 " + data.pc3PullAt + (nowEpoch - pull >= 600 ? "（已过期）" : "")
      : " · 桥上次成功拉取时间未知";
    const local = data.localBridgeEpoch;
    const localStatus = Number.isFinite(local) && local > 0
      ? " ? ?????? OK " + data.localBridgeAt + (nowEpoch - local >= 600 ? "?????" : "")
      : " ? ?????? OK ????";
    $("genAgo").textContent += bridgeStatus + pullStatus + localStatus;
    const groups = [];
    for (const seat of data.seats || []) {
      let g = groups.find(x => x.name === seat.group);
      if (!g) { g = { name: seat.group, rows: [] }; groups.push(g); }
      g.rows.push(seat);
    }
    $("liveGroups").innerHTML = groups.map(g =>
      '<h2 class="live-group">' + esc(g.name) + "</h2>" +
      '<table class="live-table"><tbody>' + g.rows.map(s => {
        const cls = s.status === "在干" ? "on" : s.status === "空闲" ? "off" : "unknown";
        const last = s.lastActive ? esc(s.lastActive.slice(11)) + "（" + ago(s.lastActiveEpoch, nowEpoch) + "）" : "—";
        return '<tr class="st-' + cls + '"><td class="c-dot"><span class="dot dot-' + cls + '"></span></td>' +
          '<td class="c-name">' + esc(s.name) + '</td>' +
          '<td class="c-status">' + esc(s.status) + '</td>' +
          '<td class="c-task" title="' + esc(s.plain && s.plain !== s.task ? (s.task || "") : "") + '">' + esc(s.plain || s.task || "") + '</td>' +
          '<td class="c-last">最后动静 ' + last + "</td></tr>";
      }).join("") + "</tbody></table>"
    ).join("");
    $("liveNote").textContent = data.probeError
      ? "注意：东京信号这一轮没取到，东京各席显示的是「未知」，不是真没人干活。"
      : "";
  }
  async function tick() {
    try {
      const r = await fetch("./live.json", { cache: "no-store" });
      if (!r.ok) throw new Error(r.status);
      render(await r.json());
    } catch (e) {
      $("liveNote").textContent = "这一轮没拉到最新数据，30 秒后自动再试。";
    }
  }
  tick();
  setInterval(tick, 30000);
})();
