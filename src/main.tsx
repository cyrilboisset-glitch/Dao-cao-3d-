import { render } from "preact";
import { App } from "./ui/App";
import { boot, engine, state } from "./app";
import "./styles.css";

render(<App />, document.getElementById("root")!);
void boot();
(window as unknown as { __app: typeof state }).__app = state; // for automated tests and debugging

// Offline support: the service worker is generated at build time (see vite.config.ts).
// It is registered once the 3D engine has loaded, so its precaching never competes with the
// first download of the (large) WASM file.
if ("serviceWorker" in navigator && import.meta.env.PROD) {
  engine.ready
    .then(() => navigator.serviceWorker.register("./sw.js"))
    .catch(() => { /* offline mode unavailable, the app still works online */ });
}
