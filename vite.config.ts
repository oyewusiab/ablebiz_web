import path from "path";
import { fileURLToPath } from "url";
import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const appTarget = process.env.VITE_APP_TARGET || "combined";
const outDir =
  appTarget === "public"
    ? "dist-public"
    : appTarget === "suite"
      ? "dist-suite"
      : "dist";

// https://vite.dev/config/
export default defineConfig(({ isSsrBuild }) => ({
  plugins: [react(), tailwindcss()],
  define: {
    "import.meta.env.VITE_APP_TARGET": JSON.stringify(appTarget),
  },
  resolve: {
    alias: {
      "@": path.resolve(__dirname, "src"),
    },
  },
  build: isSsrBuild
    ? {
        ssr: "src/entry-server.tsx",
        outDir: ".ssr-dist",
        emptyOutDir: true,
      }
    : {
        outDir,
        emptyOutDir: true,
        sourcemap: false,
        rollupOptions: {
          output: {
            manualChunks(id) {
              if (id.includes("node_modules")) {
                if (id.includes("react-dom") || id.includes("react/") || id.includes("scheduler")) {
                  return "react-vendor";
                }
                if (id.includes("react-router")) {
                  return "router-vendor";
                }
                if (id.includes("@supabase")) {
                  return "supabase-vendor";
                }
                if (id.includes("react-markdown") || id.includes("remark") || id.includes("unified") || id.includes("mdast") || id.includes("micromark")) {
                  return "markdown-vendor";
                }
                if (id.includes("lucide-react")) {
                  return "icons-vendor";
                }
              }
              return undefined;
            },
          },
        },
      },
  ssr: {
    // Bundle react-helmet-async in SSR build to avoid CJS/ESM interop quirks in Node
    noExternal: ["react-helmet-async"],
  },
}));
