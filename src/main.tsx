import { render } from "preact";
import { App } from "./ui/App";
import { boot } from "./app";
import "./styles.css";

render(<App />, document.getElementById("root")!);
void boot();

// Offline support: the service worker is generated at build time (see vite.config.ts).
if ("serviceWorker" in navigator && import.meta.env.PROD) {
  addEventListener("load", () => {
    navigator.serviceWorker.register("./sw.js").catch(() => { /* offline mode unavailable, the app still works online */ });
  });
}
