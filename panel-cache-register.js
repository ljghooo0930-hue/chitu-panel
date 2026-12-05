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
      const warm = () => registration.active.postMessage({
        urls: performance.getEntriesByType("resource").map(entry => entry.name)
      });
      if (document.readyState === "complete") warm();
      else window.addEventListener("load", warm, {once: true});
    })
    .catch(error => console.warn("Panel cache registration failed", error));
}
