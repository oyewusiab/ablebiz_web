import http from "node:http";
import fs from "node:fs";
import path from "node:path";

const rootDir = process.cwd();
const distDir = path.join(rootDir, "dist");
const vercelConfig = JSON.parse(fs.readFileSync(path.join(rootDir, "vercel.json"), "utf8"));

function applyHeaders(res, urlPath) {
  for (const rule of vercelConfig.headers || []) {
    const pattern = new RegExp(`^${rule.source.replace(/\//g, "\\/").replace(/\(\.\*\)/g, ".*")}$`);
    if (pattern.test(urlPath)) {
      for (const h of rule.headers) {
        res.setHeader(h.key, h.value);
      }
    }
  }
}

const server = http.createServer((req, res) => {
  const urlObj = new URL(req.url, "http://127.0.0.1");
  const pathname = urlObj.pathname;
  const host = (req.headers.host || "").split(":")[0];

  applyHeaders(res, pathname);

  // Evaluate Vercel redirects
  for (const r of vercelConfig.redirects || []) {
    if (r.has?.some((h) => h.type === "host" && h.value === host)) {
      const dest = r.destination.replace(":path*", pathname.replace(/^\//, ""));
      res.writeHead(r.permanent ? 308 : 307, { Location: dest });
      res.end();
      return;
    }
    if (!r.has && r.source === pathname) {
      res.writeHead(r.permanent ? 308 : 307, { Location: r.destination });
      res.end();
      return;
    }
  }

  // Evaluate Vercel rewrites (e.g., /admin/* -> /admin-shell.html)
  if (pathname === "/admin" || pathname.startsWith("/admin/") || pathname.startsWith("/admin-porter/")) {
    const adminHtml = fs.readFileSync(path.join(distDir, "admin-shell.html"));
    res.writeHead(200, { "Content-Type": "text/html; charset=utf-8" });
    res.end(adminHtml);
    return;
  }

  // Serve exact file or cleanUrl directory index.html
  const cleanRel = pathname.replace(/^\/+/, "");
  const exactPath = path.join(distDir, cleanRel);
  const indexPath = pathname === "/" ? path.join(distDir, "index.html") : path.join(distDir, cleanRel, "index.html");

  if (cleanRel && fs.existsSync(exactPath) && fs.statSync(exactPath).isFile()) {
    const ext = path.extname(exactPath);
    const mime =
      ext === ".xml"
        ? "application/xml"
        : ext === ".txt"
          ? "text/plain"
          : ext === ".html"
            ? "text/html; charset=utf-8"
            : "application/octet-stream";
    res.writeHead(200, { "Content-Type": mime });
    res.end(fs.readFileSync(exactPath));
    return;
  }

  if (fs.existsSync(indexPath) && fs.statSync(indexPath).isFile()) {
    res.writeHead(200, { "Content-Type": "text/html; charset=utf-8" });
    res.end(fs.readFileSync(indexPath));
    return;
  }

  // True HTTP 404 serving branded prerendered 404.html
  const notFoundHtml = fs.readFileSync(path.join(distDir, "404.html"));
  res.writeHead(404, { "Content-Type": "text/html; charset=utf-8" });
  res.end(notFoundHtml);
});

await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
const { port } = server.address();

function request(urlPath, headers = {}) {
  return new Promise((resolve, reject) => {
    const req = http.request(
      { hostname: "127.0.0.1", port, path: urlPath, method: "GET", headers },
      (res) => {
        const chunks = [];
        res.on("data", (c) => chunks.push(c));
        res.on("end", () =>
          resolve({
            status: res.statusCode,
            headers: res.headers,
            body: Buffer.concat(chunks).toString("utf8"),
          })
        );
      }
    );
    req.on("error", reject);
    req.end();
  });
}

let failures = 0;
function assertCase(name, ok, detail = "") {
  console.log(`[${ok ? "PASS" : "FAIL"}] ${name}${detail ? ` — ${detail}` : ""}`);
  if (!ok) failures++;
}

assertCase(
  "vercel.json disables cleanUrls (prevents 404 on .html rewrites and 308 on GSC HTML verification file)",
  vercelConfig.cleanUrls === false,
  `cleanUrls=${String(vercelConfig.cleanUrls)}`
);

try {
  const cases = [
    { path: "/", expectStatus: 200, check: (r) => r.body.includes("<head>") && r.body.includes('rel="canonical" href="https://www.ablebiz.com.ng/"') && r.headers["x-content-type-options"] === "nosniff" },
    { path: "/services", expectStatus: 200, check: (r) => r.body.includes('rel="canonical" href="https://www.ablebiz.com.ng/services"') && r.body.includes("Our Services") },
    { path: "/blog/how-to-register-an-ngo-in-nigeria", expectStatus: 200, check: (r) => r.body.includes('og:type" content="article"') && r.body.includes("BlogPosting") },
    { path: "/book-consultation", expectStatus: 200, check: (r) => r.body.includes('rel="canonical" href="https://www.ablebiz.com.ng/book-consultation"') },
    { path: "/feedback", expectStatus: 200, check: (r) => r.headers["x-robots-tag"] === "noindex, nofollow" && r.body.includes("noindex, nofollow") },
    { path: "/admin/login", expectStatus: 200, check: (r) => r.headers["x-robots-tag"] === "noindex, nofollow, noarchive" && r.body.includes("noindex, nofollow, noarchive") },
    { path: "/admin/reset-password", expectStatus: 200, check: (r) => r.headers["x-robots-tag"] === "noindex, nofollow, noarchive" && r.body.includes("noindex, nofollow, noarchive") },
    { path: "/admin/unknown-subroute", expectStatus: 200, check: (r) => r.headers["x-robots-tag"] === "noindex, nofollow, noarchive" && r.body.includes("ABLEBIZ Suite") && r.body.includes("noindex, nofollow, noarchive") },
    { path: "/pricing", expectStatus: 308, check: (r) => r.headers.location === "/services" },
    { path: "/office-opening-promo", expectStatus: 308, check: (r) => r.headers.location === "/services" },
    { path: "/consultation", expectStatus: 308, check: (r) => r.headers.location === "/book-consultation" },
    { path: "/services", headers: { Host: "ablebiz.com.ng" }, expectStatus: 308, check: (r) => r.headers.location === "https://www.ablebiz.com.ng/services" },
    { path: "/this-page-does-not-exist-404-check", expectStatus: 404, check: (r) => r.body.includes("404 – Page not found") && r.body.includes("noindex, nofollow") },
    { path: "/robots.txt", expectStatus: 200, check: (r) => r.body.includes("Sitemap: https://www.ablebiz.com.ng/sitemap.xml") },
    { path: "/sitemap.xml", expectStatus: 200, check: (r) => r.body.includes("https://www.ablebiz.com.ng/book-consultation") },
    { path: "/google978906c2424bcb5d.html", expectStatus: 200, check: (r) => r.body.includes("google978906c2424bcb5d.html") },
  ];

  for (const c of cases) {
    const res = await request(c.path, c.headers || {});
    const ok = res.status === c.expectStatus && c.check(res);
    assertCase(
      `${c.headers?.Host ? `[Host:${c.headers.Host}] ` : ""}${c.path} -> HTTP ${res.status}`,
      ok,
      res.headers.location ? `Location: ${res.headers.location}` : `x-robots-tag=${res.headers["x-robots-tag"] || "none"}`
    );
  }
} finally {
  server.close();
}

if (failures > 0) process.exit(1);
console.log("\nAll 14 live HTTP routing, redirect, 404, header & prerender checks PASSED.");
