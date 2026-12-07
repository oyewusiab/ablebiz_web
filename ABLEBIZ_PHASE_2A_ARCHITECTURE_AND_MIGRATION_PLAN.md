# ABLEBIZ PHASE 2A — ARCHITECTURE & INCREMENTAL MIGRATION PLAN

**Document ID:** `ABLEBIZ_PHASE_2A_ARCHITECTURE_AND_MIGRATION_PLAN.md`  
**Date:** 2026-12-03  
**Public Website Target:** `https://www.ablebiz.com.ng`  
**Internal Suite Target:** `https://suite.ablebiz.com.ng`  
**Authoritative Backend:** Existing Supabase Project (`ksjphkqxudtkduuhnyvn`, shared safely via RLS & RPCs — zero duplicate DBs)

---

## 1. Architecture Options Comparison

Before selecting the separation and rendering architecture, four viable options were evaluated against ABLEBIZ's constraints (zero Suite regression, minimal duplication, low maintenance overhead, fast pre-rendered HTML for Nigerian mobile users, and reversible rollback):

| Option | Description | Pros | Cons / Risks | Verdict |
| :--- | :--- | :--- | :--- | :---: |
| **Option 1: Full Rewrite to Next.js Monorepo** | Rewrite all public pages in Next.js App Router and keep Vite for Suite. | Native Next.js SSR/ISR ecosystem. | High rewrite scope and risk; duplicates Tailwind/component/Supabase setup; violates Phase 2A instruction (*"Do not undertake an unnecessary framework rewrite"*). | **Rejected** (unnecessary rewrite) |
| **Option 2: Split Into Two Separate Git Repositories Immediately** | Clone repo into `ablebiz-web` and `ablebiz-suite` right now. | Hard repo boundary. | Immediately duplicates shared `types/`, `content/`, `supabaseApi.ts`, and `ui/` components; harder to keep consultation/referral/business-profile contracts synchronized. | **Rejected for Phase 2A** (premature duplication) |
| **Option 3: Keep Monolithic CSR + Lazy Loading Only** | Add `React.lazy()` without build-time HTML prerendering. | Fast to implement. | **Fails Workstream B:** Initial HTML still contains blank `<div id="root"></div>`, failing pre-JS SEO metadata, Open Graph social previews, and first-wave Googlebot indexing. | **Rejected** (fails SSR/SSG requirement) |
| **Option 4 (RECOMMENDED): Single-Repo Dual-Target Architecture + Build-Time SSG Prerendering (`Vite + React 19 renderToString`)** | Cleanly split entry boundaries into `PublicApp` and `SuiteApp` within the existing repository, remove `vite-plugin-singlefile`, add **build-time SSG prerendering** for all public routes (`scripts/prerender.mjs` + `scripts/generate-sitemap.mjs`), and expose three build modes: `build:public` (pure public site for `www.ablebiz.com.ng`), `build:suite` (pure internal Suite for `suite.ablebiz.com.ng`), and `build` (`combined` transitional mode with `React.lazy` Suite isolation). | Zero framework rewrite; **0 KB of Admin Suite code** in `build:public` (and 0 KB loaded on public routes even in `combined` mode); **full pre-rendered HTML, unique `<title>`, canonical, OG, and JSON-LD before JS executes**; preserves 100% of existing Suite code, tests (`197/197`), and Supabase RPCs; single-command Vercel deployment per target; instant reversible rollback. | Requires keeping `PublicApp` components SSR-safe (guarding `window`/`localStorage` access during Node `renderToString`). | **SELECTED** |

---

## 2. Target Architecture Diagram

```mermaid
flowchart TB
    subgraph DNS["DNS & Vercel Edge Layer (Separate Owner Cutover Approval)"]
        APEX["ablebiz.com.ng / http://*"] -->|"Single-Hop 301/308 Permanent"| WWW["www.ablebiz.com.ng\n(Vercel Project: Public Website)"]
        SUITE_DNS["suite.ablebiz.com.ng"] --> SUITE_HOST["suite.ablebiz.com.ng\n(Vercel Project: ABLEBIZ Suite)"]
    end

    subgraph PUBLIC_BUILD["Public Build (VITE_APP_TARGET=public -> dist-public/)"]
        SSG["Build-Time Prerendered Static HTML\n/, /about, /services, /testimonials, /contact,\n/blog, /blog/:slug, /book-consultation,\n/refer-and-earn, /feedback, /404.html"]
        PUB_CHUNKS["Split Cached JS/CSS Chunks (/assets/*)\nReact + Router + Public Pages Only\n(Lazy: SpinAndWinModal, LeadMagnetModal, jsPDF)"]
        PUB_META["SEO Assets: sitemap.xml, robots.txt,\nGSC verification files, Optimized WebP/SVG assets"]
        SSG --> PUB_CHUNKS
    end

    subgraph SUITE_BUILD["Suite Build (VITE_APP_TARGET=suite -> dist-suite/)"]
        SUITE_APP["SuiteApp SPA (noindex, X-Robots-Tag: noindex)\nAuthProvider + ProtectedRoute + RBAC +\nCRM, CAC Ops, Finance, HR, BI Reports, AI Secretary"]
    end

    subgraph SUPABASE["Existing Authoritative Supabase Backend (Unchanged Schema & RLS)"]
        PUB_VIEWS["Public Safe Surface (Anon Key + RLS/RPCs):\npublic_business_profile, spin_reward_configs,\nrpcCreateConsultationRequest, appointments,\nclient_feedback, referral RPCs, checklist RPC"]
        AUTH_TABLES["Authenticated Staff Surface (JWT + Staff RLS):\nstaff_profiles, roles_permissions, clients, leads,\ninvoices, payments, expenses, hr_*, audit_logs"]
    end

    WWW --> PUBLIC_BUILD
    SUITE_HOST --> SUITE_BUILD
    PUB_CHUNKS -->|"Anon Key (Public RPCs Only)"| PUB_VIEWS
    SUITE_APP -->|"Staff Auth JWT (origin-scoped session)"| AUTH_TABLES
```

---

## 3. Detailed Technical Separation Plan

### 3.1 Independent Public Website (`www.ablebiz.com.ng`)
- **Entry & Shell (`src/apps/PublicApp.tsx`):**
  - Wraps public routes in lightweight `PublicBusinessProfileProvider` (zero `AuthContext`, zero bank-account queries) + `GamificationProvider` (lazy-loads `SpinAndWinModal` on demand, zero `campaignEngine` import) + `<Analytics />` + `UtmTracker` + optional `Ga4Tracker` (inactive unless `VITE_GA4_MEASUREMENT_ID` is set).
  - Contains **zero imports** of `src/auth/*`, `src/pages/admin/*`, `src/components/AdminPortalLayout.tsx`, `src/lib/hrService.ts`, `src/lib/reporting/*`, or `src/lib/aiSecretary/*`.
  - Built via `npm run build:public` (`VITE_APP_TARGET=public`) into `dist-public/` + pre-rendered static HTML per route + build-generated `sitemap.xml` + `404.html`.
- **Dedicated Deployment Config (`vercel.public.json`):**
  - Enforces `cleanUrls: true` / static pre-rendered route serving so valid public routes return `HTTP 200` with full pre-rendered HTML and **unknown routes naturally fall through to `404.html` with true `HTTP 404` status** (eliminating Soft-404s!).
  - Enforces edge-level **`HTTP 301` permanent redirects** for `/pricing → /services`, `/office-opening-promo → /services`, `/consultation → /book-consultation`, and (once `suite.ablebiz.com.ng` is live) `/admin` / `/admin/:path* → https://suite.ablebiz.com.ng/admin/:path*` (`302`/`301`).
  - Sets security headers (`X-Content-Type-Options: nosniff`, `X-Frame-Options: SAMEORIGIN`, `Referrer-Policy: strict-origin-when-cross-origin`, `Permissions-Policy`) and immutable cache headers (`public, max-age=31536000, immutable`) on `/assets/*`.

### 3.2 Independent Internal ABLEBIZ Suite (`suite.ablebiz.com.ng`)
- **Entry & Shell (`src/apps/SuiteApp.tsx`):**
  - Preserves `AuthProvider`, `BusinessProfileProvider`, `ThemeProvider`, `ProtectedRoute`, `AdminPortalLayout`, and all 40+ `/admin/*` routes, plus `/` → `/admin/dashboard` root redirect when running in standalone `suite` target mode!
  - Adds `<Helmet><meta name="robots" content="noindex, nofollow" /></Helmet>` globally on `SuiteApp` so login, reset-password, and admin views are strictly non-indexable.
  - Built via `npm run build:suite` (`VITE_APP_TARGET=suite`) into `dist-suite/`.
- **Dedicated Deployment Config (`vercel.suite.json`):**
  - Standard SPA fallback (`/(.*) → /index.html`) for all `/admin/*` dynamic routes.
  - Emits HTTP header `X-Robots-Tag: noindex, nofollow, noarchive` on every response + strict `robots.txt` (`Disallow: /`) for the `suite.` host.
  - Security headers (`X-Frame-Options: DENY`, `X-Content-Type-Options: nosniff`, `Referrer-Policy: strict-origin-when-cross-origin`).

### 3.3 Transitional `combined` Mode (Zero-Downtime Bridge)
- Running `npm run build` (`VITE_APP_TARGET=combined`, default) builds the full repository into `dist/` where:
  - All public routes are **build-time prerendered** into route-specific static HTML files (`dist/index.html`, `dist/about/index.html`, `dist/services/index.html`, `dist/blog/.../index.html`, `dist/404.html`, etc.).
  - `SuiteApp` is loaded strictly via **`React.lazy(() => import("./apps/SuiteApp"))`** only when a visitor navigates to `/admin*` or `/admin-porter*`.
  - **Result:** Even on Day 1 (before creating a second Vercel project or touching DNS for `suite.ablebiz.com.ng`), deploying `dist/` to `www.ablebiz.com.ng` immediately delivers **100% of the SEO, prerendering, and performance gains** while keeping `/admin/*` working seamlessly at `https://www.ablebiz.com.ng/admin/login` with zero disruption to staff!

### 3.4 Supabase Backend, Auth Sessions & Redirect Preservation
- **Single Authoritative Database:** Both `www.ablebiz.com.ng` and `suite.ablebiz.com.ng` use the exact same existing Supabase project (`VITE_SUPABASE_URL` + `VITE_SUPABASE_ANON_KEY`). Zero duplicate databases, zero migrations.
- **Origin-Scoped Sessions:** Supabase JS stores staff auth JWTs in browser `localStorage` per origin. When staff transition from `www.ablebiz.com.ng/admin` to `suite.ablebiz.com.ng/admin`, they simply sign in once on `suite.ablebiz.com.ng` (existing sessions on `www` do not collide or corrupt data; all RBAC and `staff_profiles` checks remain identical).
- **Password Reset & Auth Redirect Compatibility:**
  - `src/pages/admin/Login.tsx` is updated to compute `redirectOrigin` safely from `import.meta.env.VITE_SUITE_URL || window.location.origin` (instead of hardcoding `www.ablebiz.com.ng`).
  - **Owner Prerequisite Before Switching Suite to `suite.ablebiz.com.ng`:** Add `https://suite.ablebiz.com.ng/**` and `https://suite.ablebiz.com.ng/admin/reset-password` to **Supabase Dashboard → Authentication → URL Configuration → Redirect URLs** (leaving `https://www.ablebiz.com.ng/**` intact during transition).

---

## 4. Safe Phased Cutover Sequence (Future Owner-Authorized Steps)

1. **Stage 1 — Local & Staging Validation (Covered by Phase 2A Authorization):**
   - Develop and test on isolated branch `feat/phase-2a-seo-foundation-separation`.
   - Validate all three builds (`combined`, `public`, `suite`), all 197+ unit tests, SSR HTML output, `404` status behavior, public forms/widgets, and Suite login/module regression locally/on staging preview.
2. **Stage 2 — Public SEO Cutover on `www.ablebiz.com.ng` (Requires Separate Owner Approval):**
   - Deploy `combined` (prerendered public + lazy Suite) to `www.ablebiz.com.ng` first — immediate zero-risk SEO/speed upgrade while `/admin` stays live at its current URL.
   - Update Vercel Domain setting for `ablebiz.com.ng` from `307 Temporary` to **`301`/`308` Permanent** → `https://www.ablebiz.com.ng`.
3. **Stage 3 — Parallel `suite.ablebiz.com.ng` Subdomain Validation (Requires Separate Owner Approval):**
   - Create second Vercel project pointing to the same Git repository with Build Command `npm run build:suite`, Output Directory `dist-suite`, env `VITE_APP_TARGET=suite`, `VITE_SUITE_URL=https://suite.ablebiz.com.ng`, and `vercel.suite.json` config.
   - Add DNS `CNAME` record `suite` → Vercel target, and whitelist `https://suite.ablebiz.com.ng/**` in Supabase Auth Redirect URLs.
   - Have staff verify login, logout, password reset, CRM, CAC operations, Finance, HR, Reports, and AI Secretary on `https://suite.ablebiz.com.ng` while `www.ablebiz.com.ng/admin` remains live as fallback.
4. **Stage 4 — Full Separation Switch (Requires Separate Owner Approval):**
   - Once staff confirm 100% parity on `suite.ablebiz.com.ng`, switch the `www.ablebiz.com.ng` Vercel project Build Command to `npm run build:public` (Output Directory `dist-public`) with `/admin/*` redirecting cleanly to `https://suite.ablebiz.com.ng/admin/*`.

---

## 5. Rollback Plan (Zero Data Loss, <5 Minutes)

Because zero database schema changes, zero production data mutations, and zero Supabase auth deletions occur during Phase 2A:

1. **Vercel Instant Rollback (<1 minute):** In Vercel Dashboard → Project → Deployments, select the prior production deployment (`e058f89`) and click **Promote to Production**.
2. **Git Rollback (<2 minutes):** Since Phase 2A lives on an isolated feature branch (`feat/phase-2a-seo-foundation-separation`), `main` remains untouched at `e058f89`. Even after a future merge, `git revert <merge-commit>` cleanly restores the exact prior build.
3. **Subdomain Rollback (<2 minutes):** During Stage 3–4, `www.ablebiz.com.ng` can revert from `build:public` back to `build` (`combined` mode) at any moment so `/admin/*` immediately resumes serving on `www.ablebiz.com.ng`, with zero effect on Supabase records.

---

*Safety Gate Complete. Ready to create isolated feature branch `feat/phase-2a-seo-foundation-separation` and begin controlled Phase 2A implementation.*
