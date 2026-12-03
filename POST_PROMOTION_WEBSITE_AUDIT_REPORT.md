# ABLEBIZ WEBSITE — POST-PROMOTION INITIAL AUDIT REPORT

**Project:** ABLEBIZ BUSINESS SERVICES LIMITED (`https://ablebiz.com.ng`)  
**Scope:** Public Website Post-Campaign Cleanup, Evergreen Restoration & Spin & Win Revival  
**Audit Date:** December 3, 2026  
**Repository Branch:** `main` (synced with `origin/main` at commit `27999ab`)  
**Status:** Step 1 Audit Complete — Awaiting Review & Authorization Before Step 2 Implementation

---

## 1. Executive Summary

The **ABLEBIZ Office Opening Special Promo & Referral Rewards Campaign** ran from **November 5, 2026 (00:00 WAT)** to **November 20, 2026 (23:59 WAT)** and has officially ended.

A complete forensic audit of the codebase, Git history, assets, routing, and Supabase SQL specifications confirms:

1. **Why Expired Promotional Content Still Renders Publicly:** Several public components either hardcode Office Opening Promo copy/options (`Footer.tsx`, `ConsultationForm.tsx`, `Referrals.tsx`) or evaluate `configured_status === "active"` / `is_publicly_visible === true` instead of checking whether the campaign window has ended (`effective_status === "completed"`). As a result, the top announcement strip, `"Office Promo"` navigation link, `"Claim Promo"` CTA button, `/office-opening-promo` landing page, discounted promo options in the consultation form, and ₦35,000 campaign milestone banners/trackers remain live on the public site.
2. **Why Spin & Win Remains Paused:** `GamificationProvider.tsx` locks `isSpinPaused = true` whenever `spin_and_win_paused` is `true` OR `configured_status === "active"`, and `SpinAndWinModal.tsx` independently blocks spin submission whenever `bundle.campaign.spin_and_win_paused` is `true` (which remains `true` in both the policy baseline and the `public.campaigns` table).
3. **Complete Original Spin & Win Architecture Exists Intact:** The approved Spin & Win wheel UI, 4 approved rewards (`₦1,000 Discount`, `Free Consultation`, `Free Name Search`, `Free Business E-book`), server-side weighted selection, anti-abuse deduplication, and production 11-parameter Supabase RPC (`public.ablebiz_create_spin_and_reward`) remain intact in the codebase and backend specifications. No prizes, probabilities, or eligibility rules need to be invented.
4. **Strict Suite & Database Isolation Confirmed:** `src/lib/campaignEngine.ts`, `/admin/campaigns`, BI reporting (`src/lib/reporting/reportEngine.ts`), and all historical campaign/financial/referral tables in Supabase can be preserved **100% untouched** while cleanly decoupling and restoring the public website.
5. **Baseline Health:** TypeScript static type-checking passes cleanly (`npx tsc --noEmit`, exit code 0) and all **197/197 automated unit tests** pass (`npm test`, 40 suites, 0 failures).

---

## 2. Git Repository & Historical Baseline Audit

### 2.1 Current Working Tree
- **Branch:** `main` (up to date with `origin/main` at `27999ab`)
- **Tracked Modifications:** None (clean tracked working tree)
- **Untracked Files Present:**
  - `PHASE_20_1_PRE_RELEASE_CODE_REVIEW_REPORT.md`
  - `PHASE_20_2_PRODUCTION_DEPLOYMENT_AND_VERIFICATION_REPORT.md`

### 2.2 Key Historical Commits Identified
| Commit SHA | Date | Summary | Audit Relevance |
| :--- | :--- | :--- | :--- |
| `b964d88` | Pre-campaign | Relocated Spin & Win to Services and Refer & Earn to `/refer-and-earn` | Establishes permanent feature placement |
| `7d9e2c2` / `ad47172` | Pre-campaign | Integrated Spin & Win with Supabase RPC & honest error reporting | Canonical Spin & Win backend integration |
| `92197ff` / `f18b5b2` | Oct 2026 | Hardened RBAC/RLS while preserving working Spin RPC | Confirms production 11-param Spin RPC contract |
| **`1b524d9`** | **Pre-campaign baseline** | **`refactor: complete brand cleanup and light-theme visual refinement`** | **Exact pre-campaign evergreen website state** |
| `528806e` | Nov 4, 2026 | `feat(campaign): implement Office Opening Special Promo & Referral Rewards system` | Introduced all public promo UI, `/office-opening-promo`, and Spin pause |
| `ef143a7` | Nov 5, 2026 | `fix(campaign): resolve invoices PGRST201, add celebratory popup, pause spin & win...` | Added `CampaignPromoModal`, `office_opening_promo.png`, and `FIX_PRODUCTION_CAMPAIGN_AND_INVOICES.sql` |
| `c9c9bb5` | Nov 5, 2026 | `fix(brand): align promo hero and promotional banners to authoritative ABLEBIZ midnight navy (#061738) and gold palette` | Confirmed Navy & Gold brand palette alignment |

---

## 3. Phase A — Complete Inventory of Expired Promotional Components

### 3.1 Public Website Files & Visible Promotional Elements

| File | Lines | Expired Campaign Element Identified | Root Cause / Why Still Active | Proposed Treatment |
| :--- | :--- | :--- | :--- | :--- |
| `src/components/Header.tsx` | L13, L27–36, L42–48, L52–74, L94–96, L120–129, L155–157, L179–188 | • Top announcement strip (`Office Opening Special`, `UP TO 30% OFF SELECTED SERVICES • EARN UP TO ₦35,000`, `Nov 5 – Nov 20, 2026`)<br>• `"Office Promo"` nav item (desktop & mobile)<br>• `"Claim Promo"` CTA button & `/office-opening-promo` redirect | `showCampaignPromo` checks `configured_status === "active"` (ignoring `effective_status === "completed"`), and `nav` filter only checks `is_publicly_visible`. | Remove announcement strip, `"Office Promo"` nav link, `"Claim Promo"` text, and `campaignBundle` coupling. Restore clean 7-link evergreen nav + `"Get Started"` CTA. |
| `src/components/Footer.tsx` | L37–39, L46–48 | • Hardcoded link: `Office Opening Promo (Up to 30% Off)` → `/office-opening-promo`<br>• Hardcoded label: `Refer & Earn (Up to ₦35,000)` | Hardcoded unconditionally in JSX without any status check. | Remove `/office-opening-promo` link; restore evergreen `Refer & Earn` link label (matching `1b524d9`). |
| `src/components/Layout.tsx` | L7, L28 | • Mounts `<CampaignPromoModal />` globally across all public pages | Mounted unconditionally on public `Layout`. | Remove `<CampaignPromoModal />` import and JSX mount. |
| `src/components/CampaignPromoModal.tsx` | L1–215 | • Celebratory `"Grand Office Opening"` popup (`Nov 5 – Nov 20, 2026`, `Up to 30% Off`, `Earn up to ₦35,000`, CTA to `/office-opening-promo`) | Dead campaign component; no other imports outside `Layout.tsx`. | Delete unused file (zero Suite dependencies). |
| `src/pages/Home.tsx` | L1, L8, L22–26, L32–34, L107–202 | • `"ABLEBIZ OFFICE OPENING SPECIAL"` hero-adjacent promo banner with discounted fees (₦30,000 / ₦45,500 / ₦144,000 / ₦32,000)<br>• `promoWhatsApp` link advertising 30% off & ₦35,000<br>• Links to `/office-opening-promo` | Campaign promo block & `campaignBundle` hooks remain wired into Homepage. | Remove entire expired campaign block, `promoWhatsApp`, and unused imports. Restore clean evergreen Homepage and add evergreen brand positioning + unobtrusive Spin & Win engagement section. |
| `src/pages/Services.tsx` | L3, L21, L24–27, L70–99 | • Conditional `"ABLEBIZ Office Opening Special (Nov 5 – Nov 20, 2026)"` banner displayed when `isSpinPaused` is true | Rendered instead of the Spin & Win banner while `isSpinPaused` is locked. | Remove Office Opening Special banner branch; restore the evergreen Spin & Win banner on `/services`. |
| `src/pages/Pricing.tsx` | L1, L13, L15–18, L48–72 | • Legacy unrouted file (`/pricing` redirects to `/services` in `App.tsx` L84) still containing the Office Opening Special banner | Unrouted legacy file still holds campaign promo JSX. | Remove Office Opening Special banner branch so no dead promo references remain in `src/pages/`. |
| `src/pages/Referrals.tsx` | L36–38, L52–62, L302–338, L356–401, L998–1109 | • Top banner: `"Office Opening Referral Rewards Campaign (Nov 5 – Nov 20, 2026)"` + ₦2,000 / ₦7,500 / ₦15,000 / ₦35,000 cumulative cash milestones<br>• Unconditional `"Office Opening Campaign Milestone Tracker"` card in Tab 3 (My Dashboard)<br>• Unconditional `"Designated Bank Account for Campaign Reward Payout"` form calling `ablebiz_submit_referrer_bank_details` | Banner checks `campaign.is_publicly_visible` (ignoring expiry); Dashboard milestone tracker & bank payout form are rendered unconditionally. | Remove expired campaign banner, milestone tracker, and campaign-specific bank payout form from the public Refer & Earn page. **Preserve 100%** of the permanent Refer & Earn 3-tab workflow (Join & Get Link, Refer Someone, My Dashboard with permanent points & tiers). |
| `src/components/ConsultationForm.tsx` | L189–191, L280–287 | • Hardcoded `<optgroup label="Office Opening Promo Eligible Services (Nov 5 – Nov 20, 2026)">` listing discounted prices (`₦30,000 • 25% Off`, `₦45,500 • 30% Off`, etc.)<br>• `office-opening-promo` UTM fallback | Hardcoded unconditionally in the service `<select>` across `/contact` and `/services`. | Remove promo `<optgroup>` and `office-opening-promo` pathname UTM fallback; restore clean evergreen service options list (`services` + `Custom / Not sure`). |
| `src/App.tsx` | L13, L83 | • Active route `<Route path="/office-opening-promo" element={<OfficeOpeningPromoPage />} />` | Route still publicly accessible; page still exposes promo WhatsApp copy (`Up to 30% Off / ₦35,000`) and consultation form. | Replace `/office-opening-promo` with `<Navigate to="/services" replace />` (or a brief "Promotion Ended" notice page — see Section 8 Decision #3) and remove `OfficeOpeningPromoPage` import. |
| `src/pages/OfficeOpeningPromo.tsx` | L1–861 | • Dedicated campaign landing page (861 lines) with promo pricing table, milestone calculator, and promo WhatsApp CTAs | Only imported by `src/App.tsx` L13. | Delete if redirecting `/office-opening-promo` → `/services`, or replace with lightweight expired-notice view if preferred. |
| `src/gamification/GamificationProvider.tsx` | L11–17, L30–32, L45–90, L104–166 | • `isSpinPaused` lock tied to `spin_and_win_paused`, `configured_status`, and Nov 5–20 window<br>• Fetches `fetchAuthoritativeCampaignBundle` on every public page load | `spin_and_win_paused` and `configured_status === "active"` remain `true`, keeping Spin & Win permanently disabled. | Remove Office Opening campaign pause lock and unnecessary campaign bundle network call from public `GamificationProvider`. Restore clean Spin & Win state management. |
| `src/gamification/SpinAndWinModal.tsx` | L21, L143–154 | • Pre-spin block displaying: `"Spin & Win is temporarily paused during the ABLEBIZ Office Opening Special Promo. Please visit our Office Opening Promo page for up to 30% off selected services!"` | Hard-blocks spin submission whenever `bundle.campaign.spin_and_win_paused` is `true` in DB/baseline, regardless of expiry. | Remove Office Opening campaign pause check from `SpinAndWinModal.tsx`. |
| `public/images/office_opening_promo.png` | Asset (2.22 MB) | • Unused celebratory promo graphic added in `ef143a7` | Large 2.22 MB binary sitting in `public/images/` (not referenced anywhere in active JSX). | Remove unused asset to keep public bundle/deployment clean. |

### 3.2 Shared Modules, ABLEBIZ Suite & Historical Records (STRICTLY PRESERVED UNTOUCHED)

Per Section 2 and Section 9 boundaries, the following components are **NOT** modified or deleted:
- **`src/lib/campaignEngine.ts`** — Shared business logic used by ABLEBIZ Suite (`/admin/campaigns`), BI Reporting (`src/lib/reporting/reportEngine.ts`), and automated test suites (`campaignPromo.test.ts`, `reporting.test.ts`). **Preserved untouched.**
- **`src/pages/admin/Campaigns.tsx`** & **`src/components/AdminPortalLayout.tsx`** — Internal ABLEBIZ Suite workspace for viewing historical campaign performance, verifying referrals, and completing post-campaign payout audits. **Preserved untouched.**
- **`src/pages/admin/Reports.tsx`** & **`src/pages/admin/Invoices.tsx`** — Suite reporting and financial workflows. **Preserved untouched.**
- **All Supabase production tables, migrations, historical leads, referral events, invoices, payments, and payout ledgers** (`campaigns`, `campaign_service_prices`, `campaign_referral_milestones`, `campaign_referral_payouts`, `referral_events`, `leads`, `quotations`, `invoices`, `payments`). **Preserved untouched.**

---

## 4. Phase C — Spin & Win Forensic Audit & Revival Assessment

### 4.1 Original Design & Approved Configuration
The original Spin & Win experience is fully present in the repository (`src/gamification/SpinAndWinModal.tsx`, `src/gamification/GamificationProvider.tsx`, `src/gamification/storage.ts`, `src/content/gamification.ts`, `src/lib/supabaseApi.ts`, and `implementation/SUPABASE_BACKEND.sql`):

- **UI Mechanics:** Interactive modal with a responsive CSS `conic-gradient` spinning wheel (5.0s cubic-bezier deceleration, 8+ full rotations), contact capture form (Full Name, Email, WhatsApp Phone), optional auto-WhatsApp redemption toggle, instant reward code display with copy-to-clipboard, automatic PDF download if `free_ebook` is won, and direct `"Redeem on WhatsApp"` CTA.
- **Approved Reward Catalogue** (verified from `implementation/SUPABASE_BACKEND.sql` L1615–1622 & `src/content/gamification.ts` L14–39):
  1. `discount_1000` — **₦1,000 Discount** (DB seed weight: `30`)
  2. `free_consultation` — **Free Consultation** (DB seed weight: `25`)
  3. `free_name_search` — **Free Name Search** (DB seed weight: `25`)
  4. `free_ebook` — **Free Business E-book** (DB seed weight: `20`)
- **Live Configurability:** Active prizes and weights are stored in `public.spin_reward_configs`, which has public `SELECT` privileges for `anon` and `authenticated` (`MIGRATION_RECONCILE_SPIN_AND_SUITE_PERMISSIONS.sql` L258) and is administered in Suite Settings via `ablebiz_admin_sync_spin_rewards()`.

### 4.2 Backend RPC, Security & Anti-Abuse Audit
- **Production RPC Called by Frontend (`src/lib/supabaseApi.ts` L37–72):**
  - Invokes the **11-parameter** `SECURITY DEFINER` function: `public.ablebiz_create_spin_and_reward(p_name, p_email, p_phone, p_referred_by, p_consent_marketing, p_page_path, p_utm_source, p_utm_medium, p_utm_campaign, p_utm_term, p_utm_content)`.
  - **Server-Side Determination:** Selects the prize strictly on the PostgreSQL server using `public.ablebiz_secure_random_int(v_total_weight)` over active rows in `public.spin_reward_configs`.
  - **Anti-Abuse Enforcement:** Normalizes email and phone (`ablebiz_normalize_email`, `ablebiz_normalize_phone`) and enforces unique spin per contact; repeat attempts return `{ note: 'existing_spin', ... }` with the previously awarded prize and grant **0 duplicate referral points** (previously verified live in `docs/ABLEBIZ-SPIN-REFERRAL-SUITE-INTEGRATION-REPORT.md`).
  - **Credential Hygiene:** Client uses only the public Supabase `anon` key (`src/lib/supabaseClient.ts`); zero `service_role` keys or privileged credentials exist in client code.
- **Important SQL Overload Finding:**
  - `MIGRATION_OFFICE_OPENING_CAMPAIGN.sql` and `FIX_PRODUCTION_CAMPAIGN_AND_INVOICES.sql` created a separate **6-parameter** overload of `ablebiz_create_spin_and_reward(text, text, text, text, text, jsonb)` rather than modifying the **11-parameter** production RPC called by `supabaseApi.ts`.
  - Moreover, `public.ablebiz_is_spin_and_win_paused()` checks `now() <= c.end_date` (`2026-11-20 23:59:59+01`), so even on the server it evaluates to `false` now that November 20, 2026 has passed.
  - **Result:** No database schema migration is required to restore Spin & Win functionality!

### 4.3 Defects & Hardening Opportunities Found in Existing Spin & Win Frontend
1. **Stale Campaign Pause Block:** `GamificationProvider.tsx` (L77–84) and `SpinAndWinModal.tsx` (L143–154) must be decoupled from the expired campaign pause flag.
2. **Client-Side Fallback Risk (`SpinAndWinModal.tsx` L156–196):** Currently, if `supabaseEnabled` were ever false, the modal would silently default `chosenRewardType = "discount_1000"` and mint a client-only code via `storage.ts`. **Fix:** Enforce fail-closed server validation — if Supabase is unavailable or the RPC does not return a valid `reward_type` and `reward_code`, display a clear error message and never fabricate a client-side reward.
3. **Server Prize Synchronization:** `SpinAndWinModal.tsx` currently displays static `src/content/gamification.ts` titles instead of reading live active rows from `public.spin_reward_configs`, and `SpinRpcResult` in `supabaseApi.ts` omits `reward_title`. **Fix:** Fetch active display labels from `public.spin_reward_configs` (read-only, anon-permitted, falling back to `src/content/gamification.ts` for UI display only) and prioritize `res.reward_title` from the server RPC response so the displayed prize always matches the authoritative database award.
4. **Intrusive 20-Second Auto-Popup (`GamificationProvider.tsx` L103–142):** Originally triggered automatically after 20 seconds on every non-contact page. Per Phase C UX guidance (*"Do not make it intrusive or repeatedly interrupt visitors"*), recommend disabling the unsolicited auto-popup and offering clean user-initiated entry points (Services page banner + Homepage engagement card + unobtrusive floating launcher or Header button).
5. **Accessibility Gaps:** `SpinAndWinModal.tsx` lacks an `Escape` key handler, `aria-labelledby`, `aria-live="polite"` status announcements, and visible copy confirmation feedback for the reward code copy button (`justCopied` state exists at L56 but is never rendered in JSX!).

---

## 5. Phase D — Permanent Engagement Features Audit

All permanent business & customer-engagement features were verified intact:

| Permanent Feature | Location | Status | Action Required |
| :--- | :--- | :--- | :--- |
| **Refer & Earn Programme** | `src/pages/Referrals.tsx`, `src/referrals/useReferralUrl.ts`, `src/lib/supabaseApi.ts` | Active, but visually overshadowed by expired ₦35,000 campaign banner & tracker | Remove expired campaign blocks; retain 100% of 3-tab partner registration, direct referral submission, code recovery, live dashboard, 50 pts/referral, and permanent tiers (3/5/10/20 referrals). |
| **WhatsApp Integration** | `WhatsAppFloatingButton.tsx`, `WhatsAppHelpWidget.tsx`, `buildWhatsAppLink()` | Active and clean (no promo text) | Preserve intact. |
| **Consultation Enquiry Form** | `src/components/ConsultationForm.tsx` (`/contact`, `/services`) | Polluted with hardcoded expired promo `<optgroup>` | Remove promo `<optgroup>` & UTM fallback; preserve Supabase `rpcCreateConsultationRequest`, referral code auto-fill, compliance reminders, and WhatsApp follow-up. |
| **Appointment Booking** | `src/pages/BookConsultation.tsx` (`/book-consultation`, `/consultation`) | Active and clean | Preserve intact; optionally surface a clear link/CTA from Contact or Homepage. |
| **Client Feedback Survey** | `src/pages/ClientFeedback.tsx` (`/feedback`) | Active and clean | Preserve intact. |
| **Free PDF Checklists** | `src/components/checklists/ChecklistCard.tsx`, `LeadMagnetModal.tsx` | Active and clean (`rpcCreateChecklistDownload` + PDF export) | Preserve intact. |
| **Testimonials & Reviews** | `src/pages/Testimonials.tsx`, `src/content/testimonials.ts` | Active and clean (including WhatsApp screenshots) | Preserve intact. |
| **Blog & SEO Articles** | `src/pages/BlogIndex.tsx`, `BlogPost.tsx`, `src/content/blogPosts.ts` | Active and clean (5 articles, zero promo text) | Preserve intact. |
| **YouTube Video & Trust Sections** | `VideoEmbed.tsx`, `TrustVerificationSection.tsx`, `BusinessRegistrationSteps.tsx` | Active and clean | Preserve intact. |
| **Analytics & SEO** | `@vercel/analytics`, `Seo.tsx`, `index.html` JSON-LD, `public/sitemap.xml`, `public/robots.txt` | Clean (`index.html` & `sitemap.xml` have zero expired promo metadata!) | Update `sitemap.xml` `lastmod` dates and refresh Homepage title/description/OG copy to reflect evergreen ABLEBIZ BUSINESS SERVICES LIMITED identity. |

---

## 6. Critical Brand & Content Observations (Decisions Needed Before Step 2)

During the audit, **four important alignment points** were identified where the current codebase/history and the prompt's wording benefit from explicit confirmation before editing:

### Decision 1: Brand Colour Palette (Navy & Gold vs. Green & Black)
- **What the live repository & logo actually use:** `public/images/ablebiz-logo.png` is a **Deep Navy (`#0A2558`) & Gold (`#E5A00D`)** logo. In commits `1b524d9` and `c9c9bb5` (documented in `docs/ABLEBIZ-UI-UX-BRAND-REFINEMENT-REPORT.md`), ABLEBIZ explicitly established **Deep Navy (`#0A2558` / `#061738`), Enterprise Gold/Amber (`#D97706` / `#F59E0B`), and clean White/Slate neutrals** as the official corporate identity, deliberately replacing earlier generic green overuse and reserving emerald green strictly for WhatsApp / semantic success badges.
- **What the prompt noted:** Section 4 mentions *"Primary brand colours: green, black and appropriate supporting neutral colours. Preserve the existing ABLEBIZ logo and its proportions. Avoid excessive use of green..."*
- **Recommendation:** **Preserve the established Deep Navy (`#0A2558`), Gold/Amber (`#D97706`/`#F59E0B`), Black/Charcoal (`#0F172A`), and White/Slate palette** that harmonizes natively with `public/images/ablebiz-logo.png`, using crisp green accents strictly for WhatsApp and positive trust/status indicators (unless you specifically want us to introduce green/black as the primary public website accent palette).

### Decision 2: Homepage Company Name, Tagline & Services Scope
- **Current state:** `src/content/site.ts` and `src/types/businessProfile.ts` use `"ABLEBIZ Business Services"`, while the Homepage hero uses `"Build Your Business With Confidence."` and showcases 4 services (`CAC Business Registration`, `NGO & Association Registration`, `Compliance & Post-Incorporation Services`, `Business Support Services`).
- **Prompt direction:** Communicate **ABLEBIZ BUSINESS SERVICES LIMITED**, tagline **"Building Businesses, Revealing Possibilities."**, and focus on CAC registration, business compliance & annual returns, SCUML registration, business support & advisory, bookkeeping & administrative support (plus web development & graphic design *"where currently offered"* — note: web development & graphic design are **not** currently listed in `src/content/services.ts`).
- **Recommendation:**
  - Feature **ABLEBIZ BUSINESS SERVICES LIMITED** and **"Building Businesses, Revealing Possibilities."** prominently in the evergreen Homepage hero and SEO metadata.
  - Keep the 4 verified, currently offered core service pillars in `src/content/services.ts` (which already cover CAC Registration, NGOs, Compliance/Annual Returns/SCUML/TIN, and Business Support/Bookkeeping/Admin) without inventing unoffered Web Development/Graphic Design packages unless you confirm you want them added.

### Decision 3: Treatment of `/office-opening-promo` Route
- **Option A (Recommended):** Redirect `/office-opening-promo` cleanly to `/services` via `<Navigate to="/services" replace />` (matching how `/pricing` already redirects to `/services`) and remove `src/pages/OfficeOpeningPromo.tsx`. Prevents 404s for bookmarked/shared promo links while guiding visitors immediately to active services.
- **Option B:** Retain `/office-opening-promo` as a minimal, clean `"This promotion ended on November 20, 2026"` notice card (with `noindex` meta tag) linking to `/services`, `/refer-and-earn`, and `/contact`.

### Decision 4: Spin & Win Permanent Entry Points & Header `"Get Started"` Behaviour
- **Original pre-campaign behaviour (`1b524d9`):** Header `"Get Started"` opened Spin & Win; Services page showed the Spin & Win banner; an automatic 20-second timer opened Spin & Win once per session.
- **Recommendation (Non-intrusive, conversion-focused):**
  1. **Disable the 20-second unsolicited auto-popup** so visitors are never interrupted unexpectedly.
  2. **Restore the Spin & Win banner on `/services`** (original placement).
  3. **Add a clean, evergreen Spin & Win engagement section on the Homepage** (below Services/Process, clearly presenting the 4 approved rewards and a `"Spin the Wheel"` button) plus a subtle, dismissible or compact bottom-left `"Spin & Win"` launcher pill (keeping bottom-right clear for the WhatsApp widgets).
  4. **Header `"Get Started"` CTA:** Point Header `"Get Started"` to `/contact#consultation` (or `/book-consultation`) as a clean evergreen business CTA — OR keep it opening Spin & Win if you prefer the exact `1b524d9` Header trigger.

---

## 7. Recommended Step 2 Implementation Plan (Upon Approval)

1. **Retire Expired Campaign UI & Assets:**
   - Clean `src/components/Header.tsx` (remove announcement strip, `"Office Promo"` nav item, `"Claim Promo"` CTA; restore clean 7-item nav: `Home`, `About`, `Services`, `Testimonials`, `Contacts`, `Blog`, `Refer & Earn`).
   - Clean `src/components/Footer.tsx` (remove promo link and `Up to ₦35,000` suffix).
   - Remove `<CampaignPromoModal />` from `src/components/Layout.tsx` and delete `src/components/CampaignPromoModal.tsx`.
   - Clean `src/components/ConsultationForm.tsx` (remove hardcoded promo `<optgroup>` and `office-opening-promo` UTM fallback).
   - Clean `src/pages/Home.tsx`, `src/pages/Services.tsx`, `src/pages/Pricing.tsx`, and `src/pages/Referrals.tsx` (remove all Office Opening Promo banners, discounted promo tables, and campaign milestone/bank payout UI while preserving 100% of permanent Refer & Earn).
   - Update `src/App.tsx` to redirect `/office-opening-promo` per Decision 3 and remove `public/images/office_opening_promo.png`.
2. **Enhance Evergreen Homepage & SEO:**
   - Highlight **ABLEBIZ BUSINESS SERVICES LIMITED** and **"Building Businesses, Revealing Possibilities."** on the Homepage with crisp evergreen CTAs (`Start Your Registration` / `Explore Our Services` / `WhatsApp ABLEBIZ` / `Book a Consultation`).
   - Update `Seo` metadata on Homepage and `public/sitemap.xml` `lastmod` dates.
3. **Revive & Harden Spin & Win:**
   - Decouple `src/gamification/GamificationProvider.tsx` and `src/gamification/SpinAndWinModal.tsx` from the expired campaign pause flags.
   - Enforce strict server-side reward validation via `rpcCreateSpinAndReward` (no client-side random reward fallback).
   - Load live active display prizes from `public.spin_reward_configs` (anon read-only) and respect server-returned `reward_title`.
   - Disable intrusive 20-second auto-timer; wire clean permanent entry points (Services page banner + Homepage Spin & Win section + subtle non-intrusive launcher).
   - Add Escape key close, `aria-labelledby`, `aria-live="polite"`, and visible `"Copied!"` toast feedback.
4. **Optional Post-Review Admin Housekeeping (NOT executed automatically):**
   - No production Supabase changes will be made by code edits. Once reviewed, an ABLEBIZ Super Admin/Admin may optionally mark `office-opening-promo-2026` as `completed` (`is_publicly_visible = false`, `spin_and_win_paused = false`) in ABLEBIZ Suite `/admin/campaigns` while retaining all historical records.
5. **Phase F Verification & Deliverables:**
   - Run TypeScript check (`npx tsc --noEmit`), full test suite (`npm test`), production build (`npm run build`), live local browser verification (desktop & mobile screenshots, navigation, consultation form, Refer & Earn, Spin & Win UI/RPC behavior, console/network check).
   - Produce `POST_PROMOTION_WEBSITE_RESTORATION_REPORT.md` and `POST_PROMOTION_WEBSITE_QA_REPORT.md`.
   - Hold all changes locally — **no push to `main` and no production deployment** until explicit authorization.
