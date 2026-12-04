import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";

const target = process.argv[2];
if (!["public", "suite"].includes(target)) {
  console.error("Usage: node scripts/build-target.mjs <public|suite>");
  process.exit(1);
}

const rootDir = process.cwd();
const outDir = target === "public" ? "dist-public" : "dist-suite";
const env = { ...process.env, VITE_APP_TARGET: target };

function run(cmd, args) {
  const res = spawnSync(cmd, args, {
    cwd: rootDir,
    env,
    stdio: "inherit",
    shell: process.platform === "win32",
  });
  if (res.status !== 0) {
    process.exit(res.status || 1);
  }
}

console.log(`\n[ABLEBIZ Build] Target: ${target} -> ${outDir}/`);
run("npx", ["vite", "build"]);

if (target === "public") {
  run("npx", ["vite", "build", "--ssr", "src/entry-server.tsx", "--outDir", ".ssr-dist"]);
  run("node", ["scripts/prerender.mjs", outDir, "--public-only"]);
  run("node", ["scripts/generate-sitemap.mjs", outDir]);
} else {
  // Suite build: inject strict non-indexable metadata & disallow-all robots.txt
  const indexHtmlPath = path.join(rootDir, outDir, "index.html");
  let html = fs.readFileSync(indexHtmlPath, "utf8");
  const suiteHead = [
    `<title>ABLEBIZ Suite — Internal Operations Portal</title>`,
    `<meta name="robots" content="noindex, nofollow, noarchive" />`,
  ].join("\n    ");
  html = html
    .replace(/<meta\s+name="google-site-verification"[^>]*>\s*/i, "")
    .replace("<!--app-head-->", suiteHead)
    .replace("<!--app-html-->", "");
  fs.writeFileSync(indexHtmlPath, html, "utf8");

  // Allow crawlers to fetch HTTP headers & HTML meta so they obey X-Robots-Tag and meta noindex
  // (do NOT use Disallow: / which can prevent search engines from reading noindex directives)
  fs.writeFileSync(
    path.join(rootDir, outDir, "robots.txt"),
    "User-agent: *\nAllow: /\n",
    "utf8"
  );
  const straySitemap = path.join(rootDir, outDir, "sitemap.xml");
  if (fs.existsSync(straySitemap)) fs.unlinkSync(straySitemap);
  const strayGsc = path.join(rootDir, outDir, "google978906c2424bcb5d.html");
  if (fs.existsSync(strayGsc)) fs.unlinkSync(strayGsc);
  console.log(`[ABLEBIZ Build] Suite build prepared in ${outDir}/ (Allow: / so crawlers read X-Robots-Tag & meta noindex; sitemap & GSC removed)`);
}
