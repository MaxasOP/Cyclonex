import { defineConfig, type Connect } from "vite";
import react from "@vitejs/plugin-react";

// Mirror the public page rewrites in vercel.json when developing or previewing.
const publicPages: Connect.NextHandleFunction = (req, _res, next) => {
  const request = req as { url?: string };
  request.url = request.url?.replace(/^\/(app|docs)\/?(?=\?|$)/, "/$1/index.html");
  next();
};

export default defineConfig({
  plugins: [react(), {
    name: "public-page-routes",
    configureServer(server) { server.middlewares.use(publicPages); },
    configurePreviewServer(server) { server.middlewares.use(publicPages); },
  }],
  build: {
    chunkSizeWarningLimit: 600,
    rollupOptions: {
      input: ["index.html", "app/index.html", "docs/index.html"],
      output: {
        manualChunks: {
          // Split vendor libraries into separate chunks
          "three": ["three"],
          "leaflet": ["leaflet", "react-leaflet"],
          "google-maps": ["@vis.gl/react-google-maps"],
        }
      }
    }
  }
});
