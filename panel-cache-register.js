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
    .catch(error => console.warn("Panel cache registration failed", error));
}
