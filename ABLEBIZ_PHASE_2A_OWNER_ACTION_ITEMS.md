# ABLEBIZ PHASE 2A — OWNER ACTION ITEMS & PRE-CUTOVER CHECKLIST

**Document ID:** `ABLEBIZ_PHASE_2A_OWNER_ACTION_ITEMS.md`  
**Date:** 2026-12-03  
**Scope:** Actions requiring direct owner account access or explicit separate production authorization.  
**Security Guarantee:** Never share passwords or private keys. All actions below are performed directly by the owner inside their own authorized dashboards.

---

## Status Classification Key

- **PENDING OWNER ACTION:** Requires owner account inspection or external dashboard configuration.
- **REQUIRES SEPARATE AUTHORIZATION:** Production deployment, DNS edits, Vercel domain changes, or Supabase auth URL changes not authorized in Phase 2A.

---

## 1. Google Search Console (GSC) Inspection & Domain Verification — `PENDING OWNER ACTION`

### 1.1 Preserved Existing Verification Tokens (Do Not Delete Yet)
Phase 2A preserved **both** verification artifacts discovered in Phase 1:
1. **HTML Meta Tag (`index.html`):** `<meta name="google-site-verification" content="2sDkunQPB_2IE9eSPdOafJXaufgokeK82bPi2HX8_P8" />`
2. **HTML File (`public/google978906c2424bcb5d.html`):** `google-site-verification: google978906c2424bcb5d.html`

Live DNS lookup confirmed **no DNS TXT Domain Property verification record** currently exists on `ablebiz.com.ng`.

### 1.2 Step-by-Step Owner Inspection (Read-Only First — Do Not Create Duplicates Yet)
1. Open [https://search.google.com/search-console](https://search.google.com/search-console) signed into your primary ABLEBIZ Google account.
2. Open the **Property selector** (top-left) and list all existing properties matching `ablebiz.com.ng` (note whether `https://www.ablebiz.com.ng/`, `https://ablebiz.com.ng/`, or `ablebiz.com.ng` Domain property exists).
3. Under **Settings → Users and permissions** and **Settings → Ownership verification**, confirm you are a **Verified Owner** and verify no unauthorized users have access.
4. Under **Indexing → Sitemaps**, verify whether `https://www.ablebiz.com.ng/sitemap.xml` is submitted and check its status/discovered count.
5. Under **Indexing → Pages**, screenshot the **Indexed vs. Not indexed** summary and every exclusion reason.
6. Under **Performance → Search results** (Last 12 months), click **Export** (CSV) to capture branded vs. non-branded queries and landing pages.
7. Under **Security & Manual Actions**, verify both tabs show *"No issues detected."*

### 1.3 Adding a Unified Domain Property (`ablebiz.com.ng`) — `REQUIRES SEPARATE AUTHORIZATION`
*(Execute ONLY after completing Section 1.2 and confirming no Domain Property already exists.)*
1. In Google Search Console, click **Add Property → Domain** (left-hand card) and enter `ablebiz.com.ng` (without `https://` or `www`).
2. Google will generate a unique verification token in the exact format:
   ```text
   Host / Name: @   (or ablebiz.com.ng)
   Type:        TXT
   Value:       google-site-verification=<EXACT_TOKEN_GENERATED_BY_YOUR_GSC_ACCOUNT>
   TTL:         Auto / 300
   ```
   *(Note: Google generates a unique cryptographic token per Google account — do not copy any placeholder string; use the exact token displayed in your GSC verification modal.)*
3. Add that single TXT record inside your domain DNS manager (currently authoritative on `nsone.net` / Vercel DNS) **without touching** existing `zoho-verification`, `brevo-code`, or `v=spf1` TXT records.
4. Wait 5–15 minutes, click **Verify** in GSC, and once verified, submit `https://www.ablebiz.com.ng/sitemap.xml` under **Indexing → Sitemaps**.

---

## 2. Google Analytics 4 (GA4) Account Setup — `PENDING OWNER ACTION`

Phase 2A built the privacy-safe GA4 event architecture (`src/lib/analytics/ga4.ts` + `src/lib/analytics/utm.ts`) with **zero invented or placeholder Measurement IDs**. GA4 remains completely inactive until authorized.

### Pre-Wired Conversion Events (Ready on Activation — Zero PII Transmitted)
- `whatsapp_click` (`service_name`, `cta_location`, `landing_page`, `utm_*`)
- `phone_click` (`cta_location`, `landing_page`, `utm_*`)
- `consultation_submit` (`service_name`, `preferred_contact`, `cta_location`, `landing_page`, `utm_*`)
- `booking_complete` (`service_name`, `meeting_location`, `landing_page`, `utm_*`)
- `checklist_download` (`checklist_id`, `service_name`, `landing_page`, `utm_*`)

### Owner Steps to Activate GA4
1. Visit [https://analytics.google.com](https://analytics.google.com) and check whether an ABLEBIZ GA4 property already exists (do not create a duplicate if one already exists).
2. If none exists, create one GA4 Property (**ABLEBIZ Business Services Limited**, Reporting Time Zone: `Nigeria (GMT+1)`, Currency: `NGN`) and one Web Data Stream for `https://www.ablebiz.com.ng`.
3. Copy the resulting **Measurement ID** (`G-XXXXXXXXXX`) and authorize adding `VITE_GA4_MEASUREMENT_ID=G-XXXXXXXXXX` to Vercel Production environment variables.
4. Inside GA4 **Admin → Events**, mark `consultation_submit`, `booking_complete`, `whatsapp_click`, `phone_click`, and `checklist_download` as **Key Events (Conversions)**.

---

## 3. Production Canonical Redirect (`307 → 301/308`) — `REQUIRES SEPARATE AUTHORIZATION`

In addition to the edge redirect rules added in `vercel.json` and `vercel.public.json`, Vercel's Domain Dashboard controls the primary apex redirect before `vercel.json` runs:
1. Open **Vercel Dashboard → Ablebizweb Project → Settings → Domains**.
2. Locate **`ablebiz.com.ng`** (apex domain) — currently issuing **`307 Temporary Redirect`** to `https://www.ablebiz.com.ng`.
3. Click **Edit** on `ablebiz.com.ng`, select **"Redirect to `www.ablebiz.com.ng`"**, and set Status Code to **`308 Permanent Redirect`** (or **`301 Moved Permanently`**).
4. Confirm `www.ablebiz.com.ng` is set as the primary production domain with valid HTTPS.

---

## 4. Internal ABLEBIZ Suite Subdomain Cutover (`suite.ablebiz.com.ng`) — `REQUIRES SEPARATE AUTHORIZATION`

Do **not** execute until Phase 2A staging validation is approved. Recommended zero-downtime sequence:

### Step A — Stage 1 Transitional Cutover (Lowest Risk, Immediate SEO Benefit)
- Merge approved `feat/phase-2a-seo-foundation-separation` branch to `main` and deploy `combined` mode (`npm run build` → `dist/`) to `www.ablebiz.com.ng`.
- Immediately delivers prerendered HTML, `<150 KB` initial public transfer, true `404` status, security headers, and `ConsultationForm` fix — while `/admin/*` continues operating identically on `www.ablebiz.com.ng` via lazy loading.

### Step B — Provision & Test `suite.ablebiz.com.ng` in Parallel
1. **Supabase Auth Whitelist (Required Before Testing Suite Subdomain):**
   - Go to **Supabase Dashboard → Authentication → URL Configuration → Redirect URLs**.
   - Add (do **not** remove existing `www.ablebiz.com.ng` URLs):
     - `https://suite.ablebiz.com.ng/**`
     - `https://suite.ablebiz.com.ng/admin/reset-password`
2. **Create Dedicated Suite Vercel Project:**
   - Connect the same Git repository as a new Vercel project (e.g., `ablebiz-suite`).
   - Build Command: `npm run build:suite`
   - Output Directory: `dist-suite`
   - Environment Variables: `VITE_APP_TARGET=suite`, `VITE_SUITE_URL=https://suite.ablebiz.com.ng`, `VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY` (exact same production Supabase project — **never** add service-role keys to `VITE_*`!).
   - Attach custom domain `suite.ablebiz.com.ng` and add the DNS `CNAME` record Vercel provides.
3. **Staff Parallel Verification:** Verify login, logout, password reset email link, RBAC, CRM, CAC Operations, Finance, HR, Reports, and AI Secretary on `https://suite.ablebiz.com.ng`.

### Step C — Final Public-Only Switch on `www.ablebiz.com.ng`
- Once staff approve `suite.ablebiz.com.ng`, update the `www.ablebiz.com.ng` Vercel project:
  - Build Command: `npm run build:public`
  - Output Directory: `dist-public`
  - Environment Variable: `VITE_APP_TARGET=public`, `VITE_SUITE_URL=https://suite.ablebiz.com.ng`
  - Apply `vercel.public.json` rules so `/admin/*` redirects cleanly to `https://suite.ablebiz.com.ng/admin/*`.

---

## 5. Verified Company Credentials & Trust Inputs (For Phase 2B) — `PENDING OWNER ACTION`

Phase 2A intentionally omitted unconfirmed credentials to avoid inventing facts. Please confirm in writing before Phase 2B:
- [ ] Official **CAC RC Number** for `ABLEBIZ BUSINESS SERVICES LIMITED` (to publish in Footer, `/about`, and `Organization` schema).
- [ ] Exact approved phrasing for CAC agent accreditation status.
- [ ] Confirmed **Google Business Profile** physical address (`Along M.K.O. Abiola Way, Leme, Abeokuta` vs legacy `1 Asero, Estate` listed on `maptons.com`), verified GBP Place ID for `/contact` map embed, and official Google Review short link.
- [ ] Approved statutory-vs-service fee guide ranges and permissioned client testimonials/portfolio samples for Phase 2B dedicated service pages.
