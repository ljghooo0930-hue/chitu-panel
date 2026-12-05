if ("serviceWorker" in navigator) {
  const wasControlled = Boolean(navigator.serviceWorker.controller);
  let reloading = false;
  navigator.serviceWorker.addEventListener("controllerchange", () => {
    if (wasControlled && !reloading) {
      reloading = true;
      location.reload();
    }
  });
  navigator.serviceWorker.register("./panel-sw.js", {updateViaCache: "none"})
    .then(() => navigator.serviceWorker.ready)
    .then(registration => {
      if (wasControlled) return;
      const sent = new Set();
      let pending = [];
      let timer;
      const observer = new PerformanceObserver(list => {
        for (const entry of list.getEntries()) {
          const url = new URL(entry.name);
          if (url.origin !== location.origin || sent.has(url.href)) continue;
          sent.add(url.href);
          pending.push(url.href);
        }
        if (!pending.length || timer) return;
        timer = setTimeout(() => {
          registration.active.postMessage({urls: pending});
          pending = [];
          timer = undefined;
        }, 300);
      });
      observer.observe({type: "resource", buffered: true});
      window.addEventListener("pagehide", () => {
        observer.disconnect();
        if (pending.length) registration.active.postMessage({urls: pending});
      }, {once: true});
    })
    .catch(error => console.warn("Panel cache registration failed", error));
}
