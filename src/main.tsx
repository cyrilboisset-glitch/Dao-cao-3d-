import { render } from "preact";
import { App } from "./ui/App";
import { boot, engine, saveNow, set, state } from "./app";
import { setRegistration } from "./update";
import "./styles.css";

render(<App />, document.getElementById("root")!);
void boot();
(window as unknown as { __app: typeof state }).__app = state; // for automated tests and debugging
(window as unknown as { __saveNow: typeof saveNow }).__saveNow = saveNow;

// Offline support: the service worker is generated at build time (see vite.config.ts).
// It is registered once the 3D engine has loaded, so its precaching never competes with the
// first download of the (large) WASM file.
if ("serviceWorker" in navigator && import.meta.env.PROD && location.protocol !== "file:") {
  engine.ready
    .then(() => navigator.serviceWorker.register("./sw.js"))
    .then((reg) => {
      setRegistration(reg);
      // a new worker installing while an old one controls the page = a newer version has been published
      reg.addEventListener("updatefound", () => {
        const w = reg.installing;
        w?.addEventListener("statechange", () => {
          if ((w.state === "installed" || w.state === "activated") && navigator.serviceWorker.controller) set({ updateReady: true });
        });
      });
      const check = () => { reg.update().catch(() => { /* offline: nothing to check */ }); };
      document.addEventListener("visibilitychange", () => { if (document.visibilityState === "visible") check(); });
      setInterval(check, 30 * 60 * 1000);
      window.addEventListener("online", check);
      (window as unknown as { __checkUpdate: () => void }).__checkUpdate = check; // for automated tests
    })
    .catch(() => { /* offline mode unavailable, the app still works online */ });
}
