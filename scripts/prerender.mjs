import fs from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";

const rootDir = process.cwd();
const outDirName = process.argv[2] || "dist";
const isPublicOnly = process.argv.includes("--public-only");
const outDir = path.join(rootDir, outDirName);
const ssrEntryPath = path.join(rootDir, ".ssr-dist", "entry-server.js");

if (!fs.existsSync(ssrEntryPath)) {
  console.error(`[Prerender] Missing SSR bundle at ${ssrEntryPath}. Run "vite build --ssr" first.`);
  process.exit(1);
}

// Extract blog slugs dynamically from src/content/blogPosts.ts so prerender stays in sync automatically
const blogPostsSource = fs.readFileSync(path.join(rootDir, "src", "content", "blogPosts.ts"), "utf8");
const blogSlugs = [...blogPostsSource.matchAll(/slug:\s*["']([^"']+)["']/g)].map((m) => m[1]);

const publicRoutes = [
  "/",
  "/about",
  "/services",
  "/testimonials",
  "/contact",
  "/blog",
  ...blogSlugs.map((slug) => `/blog/${slug}`),
  "/refer-and-earn",
  "/book-consultation",
  "/feedback",
];

const templateHtml = fs.readFileSync(path.join(outDir, "index.html"), "utf8");
const { renderRoute } = await import(pathToFileURL(ssrEntryPath).href);

/**
 * React 19 + react-helmet-async v3 emits hoisted <title>, <meta>, <link>, and JSON-LD
 * tags inside the renderToString fragment. Extract and move them into <head> so
 * crawlers and social scrapers receive 100% standards-compliant HTML5 <head> metadata.
 */
function hoistHeadTags(rawHtml, existingHead) {
  const hoisted = [];
  if (existingHead) hoisted.push(existingHead);

  let cleanedHtml = rawHtml;
  const patterns = [
    /<title[^>]*>[\s\S]*?<\/title>/gi,
    /<meta\b[^>]*\/?>/gi,
    /<link\b[^>]*rel="(?:canonical|preload)"[^>]*\/?>/gi,
    /<script\b[^>]*type="application\/ld\+json"[^>]*>[\s\S]*?<\/script>/gi,
  ];

  for (const regex of patterns) {
    cleanedHtml = cleanedHtml.replace(regex, (match) => {
      hoisted.push(match);
      return "";
    });
  }

  return {
    head: hoisted.join("\n    "),
    html: cleanedHtml,
  };
}

function writeRenderedRoute(routePath, targetFilePath) {
  const raw = renderRoute(routePath);
  const { head, html } = hoistHeadTags(raw.html, raw.head);
  const rendered = templateHtml
    .replace("<!--app-head-->", head)
    .replace("<!--app-html-->", html);

  fs.mkdirSync(path.dirname(targetFilePath), { recursive: true });
  fs.writeFileSync(targetFilePath, rendered, "utf8");
}

for (const route of publicRoutes) {
  const destFile =
    route === "/"
      ? path.join(outDir, "index.html")
      : path.join(outDir, route.replace(/^\//, ""), "index.html");
  writeRenderedRoute(route, destFile);
}

// Render dedicated branded 404.html (returns true HTTP 404 on Vercel static hosting + noindex meta)
writeRenderedRoute("/__ablebiz_404__", path.join(outDir, "404.html"));

// For combined transitional builds, emit a clean non-indexable shell for /admin/* rewrites
if (!isPublicOnly) {
  const adminHead = [
    `<title>ABLEBIZ Suite — Internal Operations Portal</title>`,
    `<meta name="robots" content="noindex, nofollow, noarchive" />`,
  ].join("\n    ");
  const adminShell = templateHtml
    .replace("<!--app-head-->", adminHead)
    .replace("<!--app-html-->", "");
  fs.writeFileSync(path.join(outDir, "admin-shell.html"), adminShell, "utf8");
}

console.log(
  `[Prerender] Successfully prerendered ${publicRoutes.length} public routes + 404.html` +
    (isPublicOnly ? "" : " + admin-shell.html") +
    ` into ${outDirName}/`
);
