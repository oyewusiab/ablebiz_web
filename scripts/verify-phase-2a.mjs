import fs from "node:fs";
import path from "node:path";
import zlib from "node:zlib";

const rootDir = process.cwd();

function gzipSize(buf) {
  return zlib.gzipSync(buf, { level: 9 }).length;
}
function brotliSize(buf) {
  return zlib.brotliCompressSync(buf).length;
}

function check(label, condition, detail = "") {
  const status = condition ? "PASS" : "FAIL";
  console.log(`[${status}] ${label}${detail ? ` — ${detail}` : ""}`);
  if (!condition) process.exitCode = 1;
}

console.log("=== 1. MULTI-TARGET BUILD ISOLATION AUDIT ===");
for (const dir of ["dist", "dist-public", "dist-suite"]) {
  check(`Output directory exists: ${dir}`, fs.existsSync(path.join(rootDir, dir)));
}

// Verify ZERO Suite/Admin ERP code exists anywhere in dist-public/assets/
const publicAssetsDir = path.join(rootDir, "dist-public", "assets");
const publicAssetFiles = fs.readdirSync(publicAssetsDir);
const forbiddenSuiteMarkers = [
  "SuiteApp",
  "AdminPortalLayout",
  "HrWorkspace",
  "AiSecretary",
  "BackupRecovery",
  "ExpenseAllocationReport",
  "ReceiptProfitability",
];
let leakedMarkers = [];
for (const f of publicAssetFiles) {
  if (!f.endsWith(".js")) continue;
  const content = fs.readFileSync(path.join(publicAssetsDir, f), "utf8");
  for (const marker of forbiddenSuiteMarkers) {
    if (content.includes(marker)) {
      leakedMarkers.push(`${f}:${marker}`);
    }
  }
}
check(
  "dist-public contains ZERO internal ABLEBIZ Suite ERP/Admin modules",
  leakedMarkers.length === 0,
  leakedMarkers.length ? `Found: ${leakedMarkers.join(", ")}` : `${publicAssetFiles.length} asset chunks inspected`
);

let prodFallbackLeaks = [];
for (const f of publicAssetFiles) {
  if (!f.endsWith(".js")) continue;
  const content = fs.readFileSync(path.join(publicAssetsDir, f), "utf8");
  if (content.includes("ksjphkqxudtkduuhnyvn.supabase.co")) {
    prodFallbackLeaks.push(f);
  }
}
check(
  "Non-production dist-public strips Production Supabase fallback URL (fail-closed Preview isolation)",
  prodFallbackLeaks.length === 0,
  prodFallbackLeaks.length ? `Found in: ${prodFallbackLeaks.join(", ")}` : "0 production URL references in non-prod chunks"
);

// Verify dist-suite allows reading noindex (no Disallow: /), carries meta noindex & X-Robots-Tag config, and omits public sitemap/GSC
const suiteRobots = fs.readFileSync(path.join(rootDir, "dist-suite", "robots.txt"), "utf8");
const suiteHtml = fs.readFileSync(path.join(rootDir, "dist-suite", "index.html"), "utf8");
const vercelSuite = JSON.parse(fs.readFileSync(path.join(rootDir, "vercel.suite.json"), "utf8"));
const suiteHasXRobotsHeader = (vercelSuite.headers || []).some((h) =>
  (h.headers || []).some(
    (kv) => kv.key === "X-Robots-Tag" && kv.value === "noindex, nofollow, noarchive"
  )
);
check(
  "dist-suite/robots.txt allows crawler access to read noindex (no Disallow: / and no Sitemap)",
  suiteRobots.includes("Allow: /") && !suiteRobots.includes("Disallow: /") && !suiteRobots.includes("Sitemap:")
);
check("dist-suite/index.html contains noindex, nofollow, noarchive", suiteHtml.includes("noindex, nofollow, noarchive"));
check("dist-suite/index.html omits public GSC meta tag", !suiteHtml.includes("google-site-verification"));
check("vercel.suite.json enforces X-Robots-Tag: noindex, nofollow, noarchive", suiteHasXRobotsHeader);
check("dist-suite omits public sitemap.xml", !fs.existsSync(path.join(rootDir, "dist-suite", "sitemap.xml")));
check("dist-suite omits public GSC verification file", !fs.existsSync(path.join(rootDir, "dist-suite", "google978906c2424bcb5d.html")));

console.log("\n=== 2. PRERENDERED HTML, METADATA, CANONICAL & SCHEMA AUDIT (dist-public) ===");
const indexableRoutes = [
  { route: "/", file: "index.html", expectedCanonical: "https://www.ablebiz.com.ng/" },
  { route: "/about", file: "about/index.html", expectedCanonical: "https://www.ablebiz.com.ng/about" },
  { route: "/services", file: "services/index.html", expectedCanonical: "https://www.ablebiz.com.ng/services" },
  { route: "/testimonials", file: "testimonials/index.html", expectedCanonical: "https://www.ablebiz.com.ng/testimonials" },
  { route: "/contact", file: "contact/index.html", expectedCanonical: "https://www.ablebiz.com.ng/contact" },
  { route: "/blog", file: "blog/index.html", expectedCanonical: "https://www.ablebiz.com.ng/blog" },
  { route: "/blog/how-to-register-your-business-in-nigeria-2026", file: "blog/how-to-register-your-business-in-nigeria-2026/index.html", expectedCanonical: "https://www.ablebiz.com.ng/blog/how-to-register-your-business-in-nigeria-2026" },
  { route: "/blog/cac-registration-requirements-in-nigeria-2026", file: "blog/cac-registration-requirements-in-nigeria-2026/index.html", expectedCanonical: "https://www.ablebiz.com.ng/blog/cac-registration-requirements-in-nigeria-2026" },
  { route: "/blog/business-name-vs-company-whats-the-difference", file: "blog/business-name-vs-company-whats-the-difference/index.html", expectedCanonical: "https://www.ablebiz.com.ng/blog/business-name-vs-company-whats-the-difference" },
  { route: "/blog/top-10-mistakes-entrepreneurs-make-in-nigeria", file: "blog/top-10-mistakes-entrepreneurs-make-in-nigeria/index.html", expectedCanonical: "https://www.ablebiz.com.ng/blog/top-10-mistakes-entrepreneurs-make-in-nigeria" },
  { route: "/blog/how-to-register-an-ngo-in-nigeria", file: "blog/how-to-register-an-ngo-in-nigeria/index.html", expectedCanonical: "https://www.ablebiz.com.ng/blog/how-to-register-an-ngo-in-nigeria" },
  { route: "/refer-and-earn", file: "refer-and-earn/index.html", expectedCanonical: "https://www.ablebiz.com.ng/refer-and-earn" },
  { route: "/book-consultation", file: "book-consultation/index.html", expectedCanonical: "https://www.ablebiz.com.ng/book-consultation" },
];

const seenTitles = new Set();
const leakedStrings = ["rank on Google", "Lead magnets", "MVP demo", "2O1V5U6bFzE"];

for (const item of indexableRoutes) {
  const fullPath = path.join(rootDir, "dist-public", item.file);
  const html = fs.readFileSync(fullPath, "utf8");
  const titleMatch = html.match(/<title[^>]*>(.*?)<\/title>/);
  const descMatch = html.match(/<meta[^>]+name="description"[^>]+content="([^"]+)"/);
  const canonMatch = html.match(/<link[^>]+rel="canonical"[^>]+href="([^"]+)"/);
  const h1Match = html.match(/<h1[^>]*>([\s\S]*?)<\/h1>/);
  const gscMatch = html.includes("2sDkunQPB_2IE9eSPdOafJXaufgokeK82bPi2HX8_P8");
  const jsonLdMatches = [...html.matchAll(/<script[^>]+type="application\/ld\+json"[^>]*>([\s\S]*?)<\/script>/g)];

  let schemasValid = true;
  for (const m of jsonLdMatches) {
    try {
      JSON.parse(m[1]);
    } catch {
      schemasValid = false;
    }
  }

  const title = titleMatch ? titleMatch[1] : "";
  seenTitles.add(title);

  const hasLeaked = leakedStrings.some((s) => html.includes(s));

  check(
    `Route ${item.route}`,
    Boolean(title && descMatch && canonMatch?.[1] === item.expectedCanonical && h1Match && gscMatch && schemasValid && !hasLeaked && html.length > 5000),
    `HTML=${html.length}B | Title="${title.slice(0, 48)}..." | Schemas=${jsonLdMatches.length}`
  );
}

check("All 13 indexable routes have unique <title> tags", seenTitles.size === indexableRoutes.length, `${seenTitles.size}/${indexableRoutes.length}`);

// Non-indexable routes verification
for (const nonIdx of [
  { label: "dist-public/feedback/index.html", file: "dist-public/feedback/index.html" },
  { label: "dist-public/404.html", file: "dist-public/404.html" },
  { label: "dist/admin-shell.html", file: "dist/admin-shell.html" },
]) {
  const html = fs.readFileSync(path.join(rootDir, nonIdx.file), "utf8");
  check(`${nonIdx.label} has noindex & omits canonical`, html.includes("noindex") && !html.includes('rel="canonical"'));
}

// GSC file & sitemap verification
check("GSC HTML verification file preserved in dist-public", fs.existsSync(path.join(rootDir, "dist-public", "google978906c2424bcb5d.html")));
const sitemap = fs.readFileSync(path.join(rootDir, "dist-public", "sitemap.xml"), "utf8");
const locCount = (sitemap.match(/<loc>/g) || []).length;
check("sitemap.xml contains 13 canonical www URLs and excludes /feedback & /admin", locCount === 13 && !sitemap.includes("/feedback") && !sitemap.includes("/admin") && !sitemap.includes("https://ablebiz.com.ng/"));

console.log("\n=== 3. EXACT INITIAL HOMEPAGE PAYLOAD MEASUREMENT (dist-public/index.html) ===");
const homeHtmlBuf = fs.readFileSync(path.join(rootDir, "dist-public", "index.html"));
const homeHtml = homeHtmlBuf.toString("utf8");
const referencedAssets = new Set();
for (const m of homeHtml.matchAll(/(?:src|href)="(\/assets\/[^"]+)"/g)) {
  referencedAssets.add(m[1]);
}

let totalRaw = homeHtmlBuf.length;
let totalGzip = gzipSize(homeHtmlBuf);
let totalBrotli = brotliSize(homeHtmlBuf);
let jsRaw = 0, jsGzip = 0, jsBrotli = 0;

console.log(`- index.html: raw=${homeHtmlBuf.length}B | gzip=${gzipSize(homeHtmlBuf)}B | br=${brotliSize(homeHtmlBuf)}B`);
for (const rel of referencedAssets) {
  const buf = fs.readFileSync(path.join(rootDir, "dist-public", rel.replace(/^\//, "")));
  const gz = gzipSize(buf);
  const br = brotliSize(buf);
  totalRaw += buf.length;
  totalGzip += gz;
  totalBrotli += br;
  if (rel.endsWith(".js")) {
    jsRaw += buf.length;
    jsGzip += gz;
    jsBrotli += br;
  }
  console.log(`- ${rel}: raw=${buf.length}B | gzip=${gz}B | br=${br}B`);
}

console.log(`\nINITIAL CRITICAL HOMEPAGE TRANSFER SUMMARY (HTML + CSS + Initial JS):`);
console.log(`  Initial JS Only : raw=${(jsRaw/1024).toFixed(2)} KB | gzip=${(jsGzip/1024).toFixed(2)} KB | br=${(jsBrotli/1024).toFixed(2)} KB`);
console.log(`  Total Initial   : raw=${(totalRaw/1024).toFixed(2)} KB | gzip=${(totalGzip/1024).toFixed(2)} KB | br=${(totalBrotli/1024).toFixed(2)} KB`);
check("Initial compressed (Brotli) Homepage transfer is under 150 KB target", totalBrotli < 150 * 1024, `${(totalBrotli/1024).toFixed(2)} KB Brotli`);
