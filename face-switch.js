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
})();
