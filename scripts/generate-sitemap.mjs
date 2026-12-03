import fs from "node:fs";
import path from "node:path";

const CANONICAL_ORIGIN = "https://www.ablebiz.com.ng";
const rootDir = process.cwd();
const outDirName = process.argv[2] || "dist";
const outDir = path.join(rootDir, outDirName);
const todayISO = new Date().toISOString().slice(0, 10);

// Extract blog slugs and publish dates directly from src/content/blogPosts.ts
const blogPostsSource = fs.readFileSync(path.join(rootDir, "src", "content", "blogPosts.ts"), "utf8");
const blogEntries = [];
const blockRegex = /slug:\s*["']([^"']+)["'][\s\S]*?dateISO:\s*["'](\d{4}-\d{2}-\d{2})["']/g;
for (const match of blogPostsSource.matchAll(blockRegex)) {
  blogEntries.push({
    path: `/blog/${match[1]}`,
    lastmod: match[2],
  });
}

// Indexable canonical public routes ONLY (excludes /feedback, /admin/*, /404, and legacy redirects)
const staticRoutes = [
  { path: "/", lastmod: todayISO },
  { path: "/services", lastmod: todayISO },
  { path: "/about", lastmod: todayISO },
  { path: "/contact", lastmod: todayISO },
  { path: "/book-consultation", lastmod: todayISO },
  { path: "/testimonials", lastmod: todayISO },
  { path: "/refer-and-earn", lastmod: todayISO },
  { path: "/blog", lastmod: blogEntries[blogEntries.length - 1]?.lastmod || todayISO },
];

const allUrls = [...staticRoutes, ...blogEntries];

const xmlLines = [
  `<?xml version="1.0" encoding="UTF-8"?>`,
  `<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">`,
  ...allUrls.map((entry) => {
    const loc = entry.path === "/" ? `${CANONICAL_ORIGIN}/` : `${CANONICAL_ORIGIN}${entry.path}`;
    return [
      `  <url>`,
      `    <loc>${loc}</loc>`,
      `    <lastmod>${entry.lastmod}</lastmod>`,
      `  </url>`,
    ].join("\n");
  }),
  `</urlset>`,
  ``,
];

const xml = xmlLines.join("\n");

// Write to build output dir and keep public/sitemap.xml synchronized
fs.mkdirSync(outDir, { recursive: true });
fs.writeFileSync(path.join(outDir, "sitemap.xml"), xml, "utf8");
fs.writeFileSync(path.join(rootDir, "public", "sitemap.xml"), xml, "utf8");

console.log(`[Sitemap] Generated ${allUrls.length} canonical URLs -> ${outDirName}/sitemap.xml & public/sitemap.xml`);
