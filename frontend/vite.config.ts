import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";

// The dev server proxies API and uploads to the FastAPI backend so the
// frontend can use same-origin relative URLs in development.
export default defineConfig({
  base: process.env.GITHUB_PAGES === "true" ? "/Harvest_AI/" : "/",
  plugins: [react(), tailwindcss()],
  css: {
    postcss: {
      plugins: [],
    },
  },
  build: {
    rollupOptions: {
      output: {
        manualChunks(id) {
          if (id.includes("node_modules/recharts") || id.includes("node_modules/d3-")) return "charts-vendor";
          if (id.includes("node_modules/leaflet")) return "map-vendor";
          if (id.includes("node_modules/lucide-react")) return "icons-vendor";
          if (id.includes("node_modules/react")) return "react-vendor";
        },
      },
    },
  },
  server: {
    host: true,
    port: 5174,
    allowedHosts: true,
    proxy: {
      "/api": { target: process.env.VITE_API_TARGET || "http://127.0.0.1:8000", changeOrigin: true },
      "/uploads": { target: process.env.VITE_API_TARGET || "http://127.0.0.1:8000", changeOrigin: true },
    },
  },
});
