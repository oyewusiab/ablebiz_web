import path from "path";
import { fileURLToPath } from "url";
import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { defineConfig, loadEnv } from "vite";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PRODUCTION_SUPABASE_REF = "ksjphkqxudtkduuhnyvn";
const appTarget = process.env.VITE_APP_TARGET || "combined";
const deployEnv = (process.env.VERCEL_ENV || process.env.VITE_DEPLOY_ENV || "development").toLowerCase();
const allowProdFallback = deployEnv === "production";
const outDir =
  appTarget === "public"
    ? "dist-public"
    : appTarget === "suite"
      ? "dist-suite"
      : "dist";

function isForbiddenClientKeyOrProdRef(urlVal: string, keyVal: string, isProduction: boolean): boolean {
  if (/^sb_secret_/i.test(keyVal)) return true;
  if (!isProduction && urlVal.toLowerCase().includes(PRODUCTION_SUPABASE_REF)) return true;
  try {
    const parts = keyVal.split(".");
    if (parts.length === 3) {
      const payload = JSON.parse(Buffer.from(parts[1], "base64url").toString("utf8"));
      if (payload?.role === "service_role" || payload?.role === "supabase_admin") return true;
      if (!isProduction && typeof payload?.ref === "string" && payload.ref.toLowerCase() === PRODUCTION_SUPABASE_REF) {
        return true;
      }
    }
  } catch {
    // non-JWT sb_publishable_ key format
  }
  return false;
}

// https://vite.dev/config/
export default defineConfig(({ mode, isSsrBuild }) => {
  const loaded = loadEnv(mode, process.cwd(), "VITE_");
  const effectiveUrl = (process.env.VITE_SUPABASE_URL || loaded.VITE_SUPABASE_URL || "").trim();
  const effectiveKey = (process.env.VITE_SUPABASE_ANON_KEY || loaded.VITE_SUPABASE_ANON_KEY || "").trim();
  const stripForbiddenCreds = isForbiddenClientKeyOrProdRef(effectiveUrl, effectiveKey, allowProdFallback);

  const sanitizedUrl = stripForbiddenCreds ? "" : effectiveUrl;
  const sanitizedKey = stripForbiddenCreds ? "" : effectiveKey;

  if (!isSsrBuild) {
    console.log(
      `[ABLEBIZ Vite Guard] deployEnv=${deployEnv} target=${appTarget} urlSet=${Boolean(effectiveUrl)} keySet=${Boolean(effectiveKey)} stripped=${stripForbiddenCreds}`
    );
  }

  const defineMap: Record<string, string> = {
    "import.meta.env.VITE_APP_TARGET": JSON.stringify(appTarget),
    __ABLEBIZ_DEPLOY_ENV__: JSON.stringify(deployEnv),
    __ABLEBIZ_ALLOW_PROD_FALLBACK__: JSON.stringify(allowProdFallback),
    __ABLEBIZ_SUPABASE_URL__: JSON.stringify(sanitizedUrl),
    __ABLEBIZ_SUPABASE_ANON_KEY__: JSON.stringify(sanitizedKey),
  };

  if (stripForbiddenCreds) {
    // Defense in depth: never bake Production credentials into non-prod bundles or secret keys into any client bundle
    defineMap["import.meta.env.VITE_SUPABASE_URL"] = JSON.stringify("");
    defineMap["import.meta.env.VITE_SUPABASE_ANON_KEY"] = JSON.stringify("");
  }

  return {
  plugins: [react(), tailwindcss()],
  define: defineMap,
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
  };
});
