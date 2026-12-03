# ABLEBIZ PHASE 2A — PRE-IMPLEMENTATION ASSESSMENT (MANDATORY SAFETY GATE)

**Document ID:** `ABLEBIZ_PHASE_2A_PRE_IMPLEMENTATION_ASSESSMENT.md`  
**Assessment Date:** 2026-12-03  
**Repository:** `c:\Users\FA REGISTRY\Desktop\Ablebizweb`  
**Target Canonical Public Domain:** `https://www.ablebiz.com.ng`  
**Target Internal Suite Domain (Future Migration):** `https://suite.ablebiz.com.ng`  
**Status:** Completed prior to creating the Phase 2A feature branch or modifying any application code.

---

## A. Repository and Deployment Discovery

### A.1 Git State & Baseline Verification
- **Current Branch:** `main` (tracking `origin/main`).
- **HEAD Commit (Verified Production Baseline):** `e058f89b58c7ca40ace0ac6af0ddbf48293dd201` (`2026-12-03 20:05:14 +0100` — *"feat(website): retire Office Opening promo, restore evergreen identity, and revive Spin & Win"*).
- **Previous Recent Commits:**
  - `27999ab` — `fix(finance): correct Receipt Profitability query and harden error states`
  - `439d08b` — `fix(migration): ensure campaigns table existence and add automated staging validation pipeline`
- **Working-Tree Status:** Zero tracked files modified. Untracked files consist solely of prior audit/deployment reports (`PHASE_20_1_PRE_RELEASE_CODE_REVIEW_REPORT.md`, `PHASE_20_2_PRODUCTION_DEPLOYMENT_AND_VERIFICATION_REPORT.md`, and the five `ABLEBIZ_PHASE_1_*.md` audit reports).
- **Baseline Automated Tests:** `npm test` executed on `2026-12-03` — **197 / 197 tests passing** across 40 test suites (`0` failures, `17.2s`).
- **Baseline TypeScript Validation:** `npx tsc --noEmit` executed prior to edits.

### A.2 Deployment & Hosting Configuration
- **Hosting Platform:** Vercel (`Server: Vercel`, observed `lhr1` London edge node). No `.vercel/` project link directory is committed in the repository (`VERIFIED`); Vercel deployment is linked remotely via Git integration on `origin/main` (`INFERRED`).
- **Current Build Configuration (`vite.config.ts`, `package.json`):**
  - `vite` `7.2.4` + `@vitejs/plugin-react` + `@tailwindcss/vite` + **`vite-plugin-singlefile` `2.3.0`**.
  - Build output: `dist/index.html` (`3,868,570` bytes local / `3,868,648` bytes live; `951,634` bytes Brotli-compressed).
- **Current Routing Configuration (`vercel.json`):**
  - `{ "routes": [{ "handle": "filesystem" }, { "src": "/(.*)", "dest": "/index.html" }] }`
  - Consequences: Every non-file path returns `HTTP 200 OK` with the monolithic `index.html` (creating Soft-404s on invalid routes and preventing HTTP `301` legacy redirects).
- **Live Domain & Redirect Behavior (Verified `2026-12-03`):**
  - `https://www.ablebiz.com.ng/` → `HTTP 200 OK`
  - `https://ablebiz.com.ng/` → `HTTP 307 Temporary Redirect` → `https://www.ablebiz.com.ng/` (requires Vercel Domain configuration update to `301`/`308` Permanent).
  - `http://ablebiz.com.ng/` → `HTTP 308` → `https://ablebiz.com.ng/` → `HTTP 307` → `https://www.ablebiz.com.ng/` (2-hop chain).
  - `http://www.ablebiz.com.ng/` → `HTTP 308` → `https://www.ablebiz.com.ng/` (1-hop permanent).

### A.3 Environment Variable Contracts (Names Only — Zero Secret Values Exposed)
- **`.env.local` (Application Client Build Variables):**
  - `VITE_SUPABASE_URL` — Supabase project URL (publicly embedded in client bundle; also has production fallback in `src/lib/supabaseClient.ts`).
  - `VITE_SUPABASE_ANON_KEY` — Supabase publishable anonymous key (RLS-enforced; also has production fallback in `src/lib/supabaseClient.ts`).
  - `VITE_SITE_URL` — Site origin identifier (not currently referenced in `src/`).
- **`.env.staging.example` / `.env.staging.local` (Staging Validation Pipeline Variables — Scripts Only):**
  - `STAGING_SUPABASE_PROJECT_REF`, `STAGING_SUPABASE_URL`, `STAGING_SUPABASE_ANON_KEY`, `STAGING_SUPABASE_SERVICE_ROLE_KEY`, `STAGING_DB_HOST`, `STAGING_DB_PORT`, `STAGING_DB_NAME`, `STAGING_DB_USER`, `STAGING_DB_PASSWORD`, `STAGING_ENVIRONMENT_CONFIRMED`.
  - **Security Confirmation (`VERIFIED`):** None of the `STAGING_*` or `SERVICE_ROLE_KEY` variables are prefixed with `VITE_` or imported anywhere in `src/`. They remain strictly excluded from browser bundles.
- **Proposed New Optional Build/Runtime Env Contracts (Additive, Non-Breaking):**
  - `VITE_APP_TARGET` (`"combined"` | `"public"` | `"suite"`, default `"combined"` for backward-compatible dev/staging).
  - `VITE_CANONICAL_ORIGIN` (default `"https://www.ablebiz.com.ng"`).
  - `VITE_SUITE_URL` (default `""` / current origin; set to `"https://suite.ablebiz.com.ng"` once Suite subdomain is live).
  - `VITE_GA4_MEASUREMENT_ID` (unset by default — GA4 remains completely inactive until owner supplies an authorized Measurement ID).

---

## B. Existing Application Architecture & Cross-Boundary Coupling Audit

### B.1 Public Website Routes & Modules (`VERIFIED`)
- **Active Public Routes:** `/`, `/about`, `/services`, `/testimonials`, `/contact`, `/blog`, `/blog/:slug` (5 posts), `/refer-and-earn`, `/book-consultation`, `/feedback`, `*` (`NotFoundPage`).
- **Legacy Client-Side Redirect Routes:** `/pricing` → `/services`, `/office-opening-promo` → `/services`, `/consultation` → `/book-consultation`. (Orphaned `src/pages/Pricing.tsx` remains unused.)
- **Interactive Public Features (Must Be Preserved 100%):**
  - `ConsultationForm` (`rpcCreateConsultationRequest` + WhatsApp fallback)
  - `BookConsultationPage` (`appointments` insert + reference-code lookup)
  - `ClientFeedbackPage` (`client_feedback` insert)
  - `ReferralsPage` (`rpcCreateReferralPartner`, `rpcSubmitReferral`, `rpcRecoverReferralCode`, `rpcGetReferralStats`)
  - `SpinAndWinModal` + `SpinLauncherButton` (`fetchActiveSpinRewardConfigs`, `rpcCreateSpinAndReward`, `downloadAblebizEbookPdf`)
  - `ChecklistCard` + `LeadMagnetModal` (`rpcCreateChecklistDownload`, `downloadChecklistPdf`)
  - `WhatsAppHelpWidget` + `WhatsAppFloatingButton`

### B.2 Internal ABLEBIZ Suite Routes & Modules (`VERIFIED`)
- **Auth Entry Routes:** `/admin/login`, `/admin/reset-password`, `/admin/change-password`, legacy `/admin-porter/*`.
- **Protected Suite Modules (40+ routes under `/admin/*` wrapped in `ProtectedRoute` + `AdminPortalLayout`):**
  - **Dashboard & Executive BI:** `Dashboard`, `ExecutiveDashboard`, `Reports` (`reportEngine.ts` `144 KB`, `reportCatalogue.ts` `107 KB`, `metricRegistry.ts`), `MarketingAttribution`, `ServiceProfitability`, `StaffPerformance`.
  - **CRM & Client Operations:** `Leads`, `Clients`, `Businesses`, `FollowUps`, `Appointments`, `ServiceQuality`, `Communications`, `Referrals`, `Campaigns` (`187 KB`), `Notifications`.
  - **CAC & Operational Delivery:** `ServicesCatalog`, `ServiceRequests`, `CacOperations`, `Tasks`, `SlaSettings`, `Workflows`, `Documents`, `ComplianceCalendar`, `KnowledgeBase`, `Approvals`.
  - **Finance & Accounting:** `Quotations`, `Invoices`, `Payments`, `Expenses`, `Vendors`, `CashFlowForecast`, `ReceiptProfitability`, `ExpenseAllocationReport`.
  - **HR, Governance & AI:** `HrWorkspace` (`223 KB`), `Team` (RBAC), `AiSecretary`, `AuditLogs`, `BackupRecovery`, `Settings`.

### B.3 Authentication, RBAC & Supabase Architecture (`VERIFIED`)
- **Supabase Client (`src/lib/supabaseClient.ts`):** Uses `persistSession: true`, `autoRefreshToken: true`, `detectSessionInUrl: true` (browser `localStorage` session scoped per origin).
- **AuthContext (`src/auth/AuthContext.tsx`):** Resolves active `staff_profiles` row via `auth_uid` (never by email alone), enforces 30-minute inactivity timeout + 2-minute `InactivityWarningModal` (`sessionManager.ts`), cross-tab broadcast sync, and `roles_permissions` RBAC matrix across 8 canonical staff roles (`super_admin`, `admin`, `operations_manager`, `registration_officer`, `accounts_officer`, `client_service_officer`, `marketing_officer`, `viewer`).
- **Password Reset Redirect (`src/pages/admin/Login.tsx` line 113):** Currently hardcodes `"https://www.ablebiz.com.ng"` for non-localhost environments (`redirectTo = "${redirectOrigin}/admin/reset-password"`). **Must be updated to respect `VITE_SUITE_URL` or `window.location.origin`** so password reset works seamlessly on both staging previews and `suite.ablebiz.com.ng` once authorized in Supabase Auth Redirect URLs.

### B.4 Critical Hidden Couplings Identified (Why Public Site Was Bloated)

Direct dependency tracing uncovered **four exact coupling points** causing public visitors to download Admin ERP and heavy PDF libraries on initial load:

| # | Coupling Point | Exact Code Location | Impact on Public Bundle | Safe Decoupling Fix |
| :-: | :--- | :--- | :--- | :--- |
| **1** | **Eager Admin Imports in `App.tsx`** | `src/App.tsx` lines 17–63 | Imports all 40+ Admin ERP pages, `HrWorkspace`, `Reports`, `Campaigns`, `AiSecretary`, etc. directly into the root bundle. | Split into `src/apps/PublicApp.tsx` and `src/apps/SuiteApp.tsx`; support target-isolated builds (`public` / `suite`) AND `React.lazy()` loading of `SuiteApp` in `combined` mode. |
| **2** | **`BusinessProfileProvider` imports `AuthContext`** | `src/lib/businessProfileContext.tsx` line 3 | Forces `AuthContext` (`30 KB`), `InactivityWarningModal`, `sessionManager`, and Supabase auth initialization into every public page. | Create a lightweight, auth-free `PublicBusinessProfileProvider` (reads only `public_business_profile` view) for `PublicApp`; keep `BusinessProfileProvider` unchanged for `SuiteApp`. |
| **3** | **`GamificationProvider` eagerly imports `campaignEngine` & `SpinAndWinModal` (`jspdf`)** | `src/gamification/GamificationProvider.tsx` lines 14–15 & `SpinAndWinModal.tsx` line 12 | Pulls `campaignEngine.ts` (`50 KB` admin engine) and `jspdf` (`~350+ KB`) into the initial public JS bundle even when the user never clicks Spin & Win! | Remove unused admin `campaignEngine` import from public provider; lazy-load `SpinAndWinModal` only when `isSpinOpen` becomes `true`; dynamically `import()` `jspdf` only when a user actually clicks Download PDF! |
| **4** | **`LeadMagnetModal` eagerly imports `jspdf` & `ServicesPage` / `HomePage` bundle heavy widgets** | `src/components/checklists/LeadMagnetModal.tsx` line 5 & `vite.config.ts` line 13 | `vite-plugin-singlefile` inlines 100% of JS/CSS into uncacheable `index.html`, and `LeadMagnetModal` eagerly pulls `jspdf`. | Remove `vite-plugin-singlefile`; lazy-load `LeadMagnetModal` & dynamic-import `jspdf` on PDF download; lazy-load non-home public routes (`BlogPost`, `Referrals`, `BookConsultation`, `ClientFeedback`) while prerendering full static HTML at build time! |

---

## C. Safety Gate Verdict

- **Can Phase 2A proceed safely without risking production or ABLEBIZ Suite functionality?** **YES.**
- Zero database schema changes, zero RLS changes, zero Supabase project changes, and zero production deployments are required to build, prerender, separate, and thoroughly verify both the public website and ABLEBIZ Suite on an isolated feature branch (`feat/phase-2a-seo-foundation-separation`).
- All production cutover actions (DNS TXT GSC verification, `suite.ablebiz.com.ng` DNS/Vercel project creation, Supabase Auth Redirect URL whitelisting for `suite.ablebiz.com.ng`, Vercel `307 → 301` redirect setting, and production deployment) remain strictly gated behind separate explicit owner approval.

---

*Next Document: `ABLEBIZ_PHASE_2A_ARCHITECTURE_AND_MIGRATION_PLAN.md`*
