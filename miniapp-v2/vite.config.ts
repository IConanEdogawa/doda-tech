import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

// Served by miniapp.py at /v2/. The dev server proxies /api to that process.
export default defineConfig({
  base: "/v2/",
  plugins: [react()],
  server: {
    host: "127.0.0.1",
    port: 5173,
    strictPort: true,
    proxy: {
      "/api": "http://127.0.0.1:8765",
    },
  },
  preview: {
    host: "127.0.0.1",
    port: 4173,
  },
  build: {
    outDir: "dist",
    sourcemap: false,
    emptyOutDir: true,
  },
});
