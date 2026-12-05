(() => {
  const controls = document.querySelector("[data-panel-controls]");
  if (!controls) return;
  const toggle = controls.querySelector("[data-controls-toggle]");
  const tools = document.getElementById(toggle.getAttribute("aria-controls"));

  function setOpen(open) {
    if (!open && tools.contains(document.activeElement)) toggle.focus();
    tools.hidden = !open;
    toggle.setAttribute("aria-expanded", String(open));
    toggle.textContent = open ? "收起" : "展开";
  }

  toggle.addEventListener("click", () => setOpen(tools.hidden));
  controls.addEventListener("keydown", event => {
    if (event.key !== "Escape" || tools.hidden) return;
    setOpen(false);
    event.stopPropagation();
  });

  const fullscreen = controls.querySelector("[data-home-fullscreen]");
  if (!fullscreen) return;
  const target = document.documentElement;
  fullscreen.addEventListener("click", async () => {
    try {
      if (document.fullscreenElement) await document.exitFullscreen();
      else await target.requestFullscreen();
    } catch {
      fullscreen.title = "此浏览器暂无法进入网页全屏";
    }
  });
  document.addEventListener("fullscreenchange", () => {
    const active = document.fullscreenElement === target;
    fullscreen.setAttribute("aria-pressed", String(active));
    fullscreen.setAttribute("aria-label", active ? "退出全屏" : "全屏");
  });
})();
