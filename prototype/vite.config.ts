import { defineConfig } from "vite";

// Relative base so the build works from any sub-path (GitHub Pages, local file server...).
export default defineConfig({
  base: "./",
  build: {
    target: "es2022",
    assetsInlineLimit: 0, // never inline the WASM binary
    chunkSizeWarningLimit: 2000,
  },
  worker: { format: "es" },
});
