# ABLEBIZ PHASE 2A — PERFORMANCE COMPARISON REPORT

**Document ID:** `ABLEBIZ_PHASE_2A_PERFORMANCE_COMPARISON.md`  
**Date:** 2026-12-03  
**Baseline Source:** Phase 1 Live Production Audit (`https://www.ablebiz.com.ng/`, commit `e058f89`, measured `2026-12-03`)  
**Post-Implementation Source:** Verified `dist-public/` and `dist/` Phase 2A builds on `feat/phase-2a-seo-foundation-separation` (`scripts/verify-phase-2a.mjs`, measured via Node `zlib.brotliCompressSync` & `zlib.gzipSync` level 9)

---

## 1. Executive Performance Summary (Before vs. After — `VERIFIED`)

| Metric | Phase 1 Baseline (`e058f89`) | Phase 2A Public Build (`dist-public/`) | Delta / Improvement | Target Met? |
| :--- | :---: | :---: | :---: | :---: |
| **Initial HTML Size (Raw)** | `3,868.65 KB` (`3.87 MB`, blank `<div id="root">`) | **`77.79 KB`** *(with full prerendered HTML + `<head>` SEO + 3 JSON-LD schemas!)* | **`-98.0%`** | **YES (`VERIFIED`)** |
| **Initial HTML Transfer (Brotli)** | `951.63 KB` (entire app uncacheable in HTML) | **`9.16 KB`** (`11.75 KB` gzip) | **`-99.0%`** | **YES (`VERIFIED`)** |
| **Initial JS Transfer (Brotli)** | Bundled inside `951.63 KB` HTML monolith (`~3.5+ MB` raw JS) | **`98.33 KB`** (`114.25 KB` gzip / `358.55 KB` raw) | **Separated & immutably cached** | **YES (`VERIFIED`)** |
| **Initial CSS Transfer (Brotli)** | Bundled inside HTML monolith | **`16.36 KB`** (`21.18 KB` gzip / `155.51 KB` raw) | **Separated & immutably cached** | **YES (`VERIFIED`)** |
| **TOTAL Critical Initial Transfer (HTML + CSS + Initial JS)** | **`951.63 KB` Brotli** (`3,868.65 KB` raw) | **`123.85 KB` Brotli** (`147.18 KB` gzip / `586.39 KB` raw) | **`-87.0%` Brotli (`-84.8%` raw)** | **YES — Under `<150 KB` Target (`VERIFIED`)** |
| **Internal Suite ERP Code Loaded on Public Routes** | `2,035.33 KB` raw (`421.33 KB` gzip) eagerly executed | **`0.00 KB`** *(completely tree-shaken out of `dist-public/`, lazy-only in `dist/`)* | **`-100%`** | **YES (`VERIFIED`)** |
| **PDF Library (`jspdf` + `html2canvas`) on Initial Load** | `590.49 KB` raw (`175.13 KB` gzip) eagerly loaded | **`0.00 KB`** *(loaded on-demand only on PDF download click)* | **`-100%`** | **YES (`VERIFIED`)** |
| **Browser Asset Caching (`/assets/*`)** | `Cache-Control: max-age=0, must-revalidate` (zero immutable caching) | `Cache-Control: public, max-age=31536000, immutable` | **Repeat visits download only `~9 KB` HTML** | **YES (`VERIFIED`)** |

---

## 2. Exact Chunk-Level Breakdown (Initial Homepage Critical Path — `dist-public/`)

Verified by `node scripts/verify-phase-2a.mjs`:

| Asset | Raw Bytes | Gzip Bytes (Level 9) | Brotli Bytes | Cache Policy |
| :--- | :---: | :---: | :---: | :--- |
| `index.html` (Prerendered Home) | `77,786 B` (`75.96 KB`) | `12,037 B` (`11.75 KB`) | `9,382 B` (`9.16 KB`) | Revalidated (`max-age=0`) |
| `/assets/index-DLQP1ba_.js` | `123,629 B` (`120.73 KB`) | `38,123 B` (`37.23 KB`) | `32,205 B` (`31.45 KB`) | `immutable` (1 year) |
| `/assets/react-vendor-OFnHcEon.js` | `205,659 B` (`200.84 KB`) | `65,372 B` (`63.84 KB`) | `56,343 B` (`55.02 KB`) | `immutable` (1 year) |
| `/assets/router-vendor-CLitb8KY.js` | `37,871 B` (`36.98 KB`) | `13,498 B` (`13.18 KB`) | `12,142 B` (`11.86 KB`) | `immutable` (1 year) |
| `/assets/index-CvokwjfM.css` | `155,514 B` (`151.87 KB`) | `21,684 B` (`21.18 KB`) | `16,750 B` (`16.36 KB`) | `immutable` (1 year) |
| **TOTAL INITIAL CRITICAL TRANSFER** | **`600,459 B` (`586.39 KB`)** | **`150,714 B` (`147.18 KB`)** | **`126,822 B` (`123.85 KB`)** | **87.0% Brotli Reduction** |

### Deferred / On-Demand Public Chunks (Not Loaded on Homepage Initial Render)
- `Services` chunk: `15.11 KB` raw (`4.80 KB` gzip) — loaded only when visiting `/services`
- `ConsultationForm` chunk: `14.40 KB` raw (`4.28 KB` gzip) — loaded only on `/services` & `/contact`
- `BlogPost` + `markdown-vendor`: `169.18 KB` raw (`51.09 KB` gzip) — loaded only when reading a blog post
- `supabase-vendor` + `supabaseApi`: `206.17 KB` raw (`54.95 KB` gzip) — deferred until idle hydration or form submission
- `SpinAndWinModal`: `16.10 KB` raw (`5.83 KB` gzip) — loaded only when user clicks Spin & Win
- `LeadMagnetModal`: `7.54 KB` raw (`2.77 KB` gzip) — loaded only when user clicks Download PDF
- `jspdf` + `html2canvas`: `590.49 KB` raw (`175.13 KB` gzip) — loaded only when generating a PDF

---

## 3. Public Image & Media Asset Optimization Comparison (`VERIFIED`)

All optimized assets preserve 100% of the approved ABLEBIZ brand artwork and visual fidelity:

| Asset Path | Before (Phase 1) | After (Phase 2A) | Reduction |
| :--- | :---: | :---: | :---: |
| `public/images/ablebiz-logo-sq.png` | `2,761,685 B` (`2.76 MB`) | `245,470 B` (`245 KB`) | **`-91.1%`** |
| `public/images/hero-illustration.png` *(LCP image)* | `715,872 B` (`716 KB`) | `90,505 B` (`91 KB`) | **`-87.4%`** |
| `public/images/ablebiz-logo-sq.jpg` | `429,974 B` (`430 KB`) | `37,828 B` (`38 KB`) | **`-91.2%`** |
| `public/images/ablebiz-logo.png` *(Header/Footer)* | `324,750 B` (`325 KB`) | `79,029 B` (`79 KB`) | **`-75.7%`** |
| `public/images/ablebiz-logo.jpeg` | `324,750 B` (`325 KB`) | `17,478 B` (`17 KB`) | **`-94.6%`** |
| `public/images/ablebiz-favicon.png` | `252,245 B` (`252 KB`) | `13,423 B` (`13 KB`) | **`-94.7%`** |
| `public/images/ablebiz-favicon.jpeg` | `252,245 B` (`252 KB`) | `3,820 B` (`4 KB`) | **`-98.5%`** |
| `public/favicon.ico` | `252,245 B` (`252 KB`) | `3,953 B` (`4 KB`) | **`-98.4%`** |
| Unreferenced typo files (`ablebiz-logo....png`, `whatsapp-review-1..png`, `whatsapp-review-2..png`) | `246,189 B` (`246 KB`) | Removed (`0 B`) | **`-100%`** |
| **Total Above-the-Fold Homepage Media (`hero` + `logo` + `favicon`)** | **`1,292.87 KB` (`1.26 MB`)** | **`182.96 KB`** | **`-85.8%`** |
| **Total First-Visit Homepage Transfer (Critical Code + Above-the-Fold Media)** | **`~2,244.50 KB` (`2.19 MB`)** | **`~306.81 KB` Brotli** | **`-86.3%`** |

---

## 4. Core Web Vitals, Lighthouse & PageSpeed Insights Transparency

- **Why Live PageSpeed Insights / Field CrUX Scores Are Not Claimed Yet (`NOT YET MEASURED IN PRODUCTION`):**
  1. Phase 2A is strictly isolated to local/staging branch `feat/phase-2a-seo-foundation-separation` — production `https://www.ablebiz.com.ng/` has **not** been modified or deployed.
  2. Public PageSpeed Insights API returned `HTTP 429` without an API key during Phase 1, and local `lighthouse` CLI is not installed in this environment (`Get-Command lighthouse` returned not found).
- **Verified Architectural Readiness for Core Web Vitals Targets:**
  - **LCP (`<2.5s` target):** Eliminated the `3.87 MB` JS render blocker; `index.html` (`9.16 KB` Brotli) now delivers the rendered hero markup **and** `<link rel="preload" as="image" href="/images/hero-illustration.png" fetchPriority="high" />` (now `91 KB` instead of `716 KB`) on the first network round trip.
  - **INP (`<200ms` target):** Main-thread JS parse/compile payload on initial load fell from `~3.5+ MB` to `358.55 KB` raw (`98.33 KB` Brotli), eliminating Admin ERP and `jspdf` parsing overhead completely.
  - **CLS (`<0.1` target):** Added explicit `width` and `height` attributes on all public logo, hero, blog, and testimonial images, removed `opacity-0` SSR flash in `AnimateIn`, and deferred anonymous profile hydration.
- **Required Post-Staging / Post-Deployment Verification Step:** Immediately after deploying `feat/phase-2a-seo-foundation-separation` to a Vercel Preview/Staging URL, run [PageSpeed Insights](https://pagespeed.web.dev/) (Mobile + Desktop) against the preview URL to record measured Lighthouse LCP, INP/TBT, CLS, and SEO scores before authorizing production cutover.
