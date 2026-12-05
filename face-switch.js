// 合并页两面切换：朝堂面（默认）／大屏面（?face=screen）。
// 本脚本必须排在 studio.js 之前执行：studio 在加载时读 body 的 screen-page
// 类决定大屏行为（纯展示、底部木牌），所以大屏面要在它之前把类和木牌设好，
// 与原 screen 页（body 写死 screen-page 类＋screen.js 显示木牌）逐项等价。
// 切换走带参重载，保证 studio 按目标面重新初始化，不做运行时半吊子切换。
(function () {
  "use strict";
  var params = new URLSearchParams(location.search);
  var isScreen = params.get("face") === "screen";
  if (isScreen) {
    document.body.classList.add("screen-page");
    var strip = document.querySelector("[data-screen-strip]");
    if (strip) strip.removeAttribute("hidden");
    document.title = "赤兔 · 大屏";
  }
  function targetUrl(toScreen) {
    var p = new URLSearchParams(location.search);
    if (toScreen) p.set("face", "screen"); else p.delete("face");
    var q = p.toString();
    return location.pathname + (q ? "?" + q : "") + location.hash;
  }
  function mountButton() {
    if (document.querySelector("[data-face-switch]")) return;
    var btn = document.createElement("button");
    btn.type = "button";
    btn.setAttribute("data-face-switch", "");
    btn.textContent = isScreen ? "回朝堂面" : "大屏面";
    btn.title = isScreen ? "切回朝堂面（可点人派活）" : "切到大屏面（纯展示＋底部木牌）";
    btn.style.cssText = "position:fixed;right:10px;bottom:" + (isScreen ? "52px" : "10px") +
      ";z-index:80;background:rgba(38,28,12,.92);color:#f3e2ac;border:1px solid #d8b34a;" +
      "border-radius:8px;padding:6px 12px;font-size:13px;cursor:pointer;box-shadow:0 2px 10px rgba(0,0,0,.4)";
    btn.addEventListener("click", function () { location.href = targetUrl(!isScreen); });
    var actions = document.querySelector(".court-view .panel-tools") || document.querySelector(".court-view .office-camera");
    if (!isScreen && actions) {
      btn.removeAttribute("style");
      btn.className = "court-tool";
      actions.appendChild(btn);
    } else document.body.appendChild(btn);
  }
  if (document.body) mountButton();
  else document.addEventListener("DOMContentLoaded", mountButton);
})();
