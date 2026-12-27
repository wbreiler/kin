import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { defineConfig, loadEnv } from "vite";

// Names private to one machine go in .env.local, which is not checked in.
const { KIN_ALLOWED_HOSTS = "" } = loadEnv("", import.meta.dirname, "KIN_");

export default defineConfig({
  plugins: [react(), tailwindcss()],
  build: {
    outDir: "dist/client",
    emptyOutDir: true,
    rolldownOptions: {
      output: {
        // Libraries change less often than Kin, so they are cached separately.
        codeSplitting: {
          groups: [
            {
              name: "react",
              test: /[\\/]node_modules[\\/](react|react-dom|react-router|react-router-dom|scheduler)[\\/]/,
              priority: 1,
            },
            // pdf.js is large and loads only when a PDF is opened.
            {
              name: "vendor",
              test: /[\\/]node_modules[\\/](?!pdfjs-dist[\\/])/,
            },
          ],
        },
      },
    },
  },
  server: {
    host: "127.0.0.1",
    allowedHosts: [".local", ...KIN_ALLOWED_HOSTS.split(",").filter(Boolean)],
    port: 5173,
    proxy: {
      "/api": {
        target: "http://127.0.0.1:3000",
        // When the API restarts, Vite would leave /api/events open but dead.
        // Closing it makes the browser reconnect.
        configure: (proxy) => {
          proxy.on("proxyRes", (proxyRes, _req, res) => {
            proxyRes.on("close", () => {
              if (!proxyRes.complete) res.destroy();
            });
          });
        },
      },
      "/uploads": "http://127.0.0.1:3000",
    },
  },
});
