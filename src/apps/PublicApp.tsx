import { lazy, Suspense, useEffect, type ReactNode } from "react";
import { Navigate, Route, Routes, useLocation } from "react-router-dom";
import { Analytics } from "@vercel/analytics/react";
import { Layout } from "../components/Layout";
import { PublicBusinessProfileProvider } from "../lib/publicBusinessProfileContext";
import { GamificationProvider } from "../gamification/GamificationProvider";
import { useReferralUrl } from "../referrals/useReferralUrl";
import { captureSessionAttribution } from "../lib/analytics/utm";
import { initGa4IfAuthorized, trackPageView } from "../lib/analytics/ga4";
import { HomePage } from "../pages/Home";

// Route-level code splitting for non-home public routes (keeps initial Homepage JS minimal!)
const AboutPage = lazy(() => import("../pages/About").then((m) => ({ default: m.AboutPage })));
const ServicesPage = lazy(() => import("../pages/Services").then((m) => ({ default: m.ServicesPage })));
const TestimonialsPage = lazy(() => import("../pages/Testimonials").then((m) => ({ default: m.TestimonialsPage })));
const ContactPage = lazy(() => import("../pages/Contact").then((m) => ({ default: m.ContactPage })));
const BlogIndexPage = lazy(() => import("../pages/BlogIndex").then((m) => ({ default: m.BlogIndexPage })));
const BlogPostPage = lazy(() => import("../pages/BlogPost").then((m) => ({ default: m.BlogPostPage })));
const ReferralsPage = lazy(() => import("../pages/Referrals").then((m) => ({ default: m.ReferralsPage })));
const BookConsultationPage = lazy(() =>
  import("../pages/BookConsultation").then((m) => ({ default: m.BookConsultationPage }))
);
const ClientFeedbackPage = lazy(() =>
  import("../pages/ClientFeedback").then((m) => ({ default: m.ClientFeedbackPage }))
);
const NotFoundPage = lazy(() => import("../pages/NotFound").then((m) => ({ default: m.NotFoundPage })));

const SUITE_URL = (import.meta.env?.VITE_SUITE_URL as string | undefined)?.replace(/\/+$/, "") || "";

function PublicTelemetryBootstrap() {
  const location = useLocation();
  useReferralUrl();

  useEffect(() => {
    captureSessionAttribution(location.pathname, location.search);
    initGa4IfAuthorized();
    trackPageView(`${location.pathname}${location.search}`);
  }, [location.pathname, location.search]);

  return typeof window !== "undefined" ? <Analytics /> : null;
}

function PageFallback() {
  return (
    <div className="flex min-h-[50vh] items-center justify-center p-8">
      <div className="h-8 w-8 animate-spin rounded-full border-4 border-[#0A2558] border-t-amber-500" />
    </div>
  );
}

function SuiteRedirectNotice() {
  useEffect(() => {
    if (typeof window !== "undefined" && SUITE_URL) {
      window.location.replace(`${SUITE_URL}${window.location.pathname}${window.location.search}`);
    }
  }, []);

  return (
    <div className="flex min-h-dvh items-center justify-center bg-[#061738] p-6 text-white">
      <div className="max-w-md rounded-2xl border border-white/10 bg-white/5 p-8 text-center">
        <h1 className="text-xl font-extrabold">ABLEBIZ Suite</h1>
        <p className="mt-2 text-sm text-slate-300">
          {SUITE_URL
            ? "Redirecting to ABLEBIZ Suite..."
            : "Internal ABLEBIZ Suite is hosted separately on its authorized workspace domain."}
        </p>
        {SUITE_URL ? (
          <a
            href={`${SUITE_URL}/admin/login`}
            className="mt-5 inline-flex rounded-xl bg-amber-500 px-5 py-2.5 text-sm font-bold text-slate-950 no-underline hover:bg-amber-400"
          >
            Continue to ABLEBIZ Suite
          </a>
        ) : null}
      </div>
    </div>
  );
}

/**
 * Pure Public Website Application.
 * Contains ZERO imports of AuthContext, AdminPortalLayout, Suite pages, HR, Finance, or BI modules.
 */
export function PublicApp({ adminSlot }: { adminSlot?: ReactNode }) {
  return (
    <PublicBusinessProfileProvider>
      <GamificationProvider>
        <PublicTelemetryBootstrap />
        <Suspense fallback={<PageFallback />}>
          <Routes>
            <Route element={<Layout />}>
              <Route index element={<HomePage />} />
              <Route path="/about" element={<AboutPage />} />
              <Route path="/services" element={<ServicesPage />} />
              <Route path="/office-opening-promo" element={<Navigate to="/services" replace />} />
              <Route path="/pricing" element={<Navigate to="/services" replace />} />
              <Route path="/testimonials" element={<TestimonialsPage />} />
              <Route path="/contact" element={<ContactPage />} />
              <Route path="/blog" element={<BlogIndexPage />} />
              <Route path="/blog/:slug" element={<BlogPostPage />} />
              <Route path="/refer-and-earn" element={<ReferralsPage />} />
              <Route path="/book-consultation" element={<BookConsultationPage />} />
              <Route path="/consultation" element={<Navigate to="/book-consultation" replace />} />
              <Route path="/feedback" element={<ClientFeedbackPage />} />
              {!adminSlot && (
                <>
                  <Route path="/admin/*" element={<SuiteRedirectNotice />} />
                  <Route path="/admin-porter/*" element={<SuiteRedirectNotice />} />
                </>
              )}
              <Route path="*" element={<NotFoundPage />} />
            </Route>

            {adminSlot ? (
              <>
                <Route path="/admin/*" element={adminSlot} />
                <Route path="/admin-porter/*" element={<Navigate to="/admin" replace />} />
              </>
            ) : null}
          </Routes>
        </Suspense>
      </GamificationProvider>
    </PublicBusinessProfileProvider>
  );
}

export default PublicApp;
