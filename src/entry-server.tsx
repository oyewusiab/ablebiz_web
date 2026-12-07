import { renderToString } from "react-dom/server";
import { StaticRouter, Route, Routes } from "react-router-dom";
import { HelmetProvider } from "react-helmet-async";
import { Layout } from "./components/Layout";
import { PublicBusinessProfileProvider } from "./lib/publicBusinessProfileContext";
import { GamificationProvider } from "./gamification/GamificationProvider";
import { HomePage } from "./pages/Home";
import { AboutPage } from "./pages/About";
import { ServicesPage } from "./pages/Services";
import { TestimonialsPage } from "./pages/Testimonials";
import { ContactPage } from "./pages/Contact";
import { BlogIndexPage } from "./pages/BlogIndex";
import { BlogPostPage } from "./pages/BlogPost";
import { ReferralsPage } from "./pages/Referrals";
import { BookConsultationPage } from "./pages/BookConsultation";
import { ClientFeedbackPage } from "./pages/ClientFeedback";
import { NotFoundPage } from "./pages/NotFound";

/**
 * Build-time SSG prerender entry (Node only).
 * Renders complete semantic HTML and route-specific <head> metadata synchronously
 * before client-side JavaScript executes.
 */
export function renderRoute(url: string): { html: string; head: string } {
  const helmetContext: { helmet?: any } = {};

  const html = renderToString(
    <HelmetProvider context={helmetContext}>
      <StaticRouter location={url}>
        <PublicBusinessProfileProvider>
          <GamificationProvider>
            <Routes>
              <Route element={<Layout />}>
                <Route index element={<HomePage />} />
                <Route path="/about" element={<AboutPage />} />
                <Route path="/services" element={<ServicesPage />} />
                <Route path="/testimonials" element={<TestimonialsPage />} />
                <Route path="/contact" element={<ContactPage />} />
                <Route path="/blog" element={<BlogIndexPage />} />
                <Route path="/blog/:slug" element={<BlogPostPage />} />
                <Route path="/refer-and-earn" element={<ReferralsPage />} />
                <Route path="/book-consultation" element={<BookConsultationPage />} />
                <Route path="/feedback" element={<ClientFeedbackPage />} />
                <Route path="*" element={<NotFoundPage />} />
              </Route>
            </Routes>
          </GamificationProvider>
        </PublicBusinessProfileProvider>
      </StaticRouter>
    </HelmetProvider>
  );

  const helmet = helmetContext.helmet;
  const headParts = [
    helmet?.title?.toString() || "",
    helmet?.priority?.toString() || "",
    helmet?.meta?.toString() || "",
    helmet?.link?.toString() || "",
    helmet?.script?.toString() || "",
  ]
    .filter(Boolean)
    .join("\n    ");

  return { html, head: headParts };
}
