import { ArrowRight, Calendar, CheckCircle2, Gift, MessageCircle, Sparkles, Users } from "lucide-react";
import { Link } from "react-router-dom";
import { Seo } from "../components/Seo";
import {
  buildLocalBusinessSchema,
  buildOrganizationSchema,
  buildWebSiteSchema,
} from "../lib/seo/structuredData";
import { trackAnalyticsEvent } from "../lib/analytics/ga4";
import { PageHero } from "../components/PageHero";
import { Container } from "../components/ui/Container";
import { Button, ButtonLink } from "../components/ui/Button";
import { useSiteConfig } from "../referrals/siteConfig";
import { useGamification } from "../gamification/GamificationProvider";
import { Card, CardBody } from "../components/ui/Card";
import { ServiceIcon } from "../components/ServiceIcon";
import { AnimateIn } from "../components/AnimateIn";
import { buildWhatsAppLink } from "../content/site";
import { testimonials } from "../content/testimonials";
import { CtaSection } from "../components/CtaSection";
import { TrustBadges } from "../components/TrustBadges";
import { BusinessRegistrationStepsInfographic } from "../components/infographics/BusinessRegistrationSteps";
import { VideoEmbed } from "../components/VideoEmbed";
import { TrustVerificationSection } from "../components/TrustVerificationSection";

export function HomePage() {
  const { site, services } = useSiteConfig();
  const { openSpin, activeRewards } = useGamification();

  const heroWhatsApp = buildWhatsAppLink(
    "Hello ABLEBIZ, I would like to speak with someone about your business registration and support services."
  );

  return (
    <>
      <Seo
        title="CAC Business Registration & Compliance Services in Nigeria | ABLEBIZ"
        description="CAC Business Name & Company Registration, NGOs, SCUML, Annual Returns, Bookkeeping & Web Design across Nigeria. Physical office in Abeokuta."
        path="/"
        ogImage="/images/hero-illustration.png"
        schemas={[
          buildOrganizationSchema(),
          buildWebSiteSchema(),
          buildLocalBusinessSchema(),
        ]}
        keywords={[
          "ABLEBIZ Business Services Limited",
          "CAC business registration Nigeria",
          "register business in Nigeria",
          "company registration Nigeria",
          "CAC annual returns filing",
          "SCUML registration Nigeria",
          "NGO registration Nigeria",
          "bookkeeping and business support Nigeria",
          "web development and graphic design Nigeria",
          "CAC agent in Abeokuta",
        ]}
      />

      <PageHero
        badge="ABLEBIZ BUSINESS SERVICES LIMITED"
        title="Building Businesses, Revealing Possibilities."
        subtitle="From CAC business registration, annual returns, and SCUML compliance to bookkeeping, business advisory, and web & graphic design — ABLEBIZ helps you formalize your business and grow with confidence."
        actions={
          <>
            <ButtonLink
              to="/contact#consultation"
              className="h-13 px-7 rounded-2xl bg-[#0A2558] hover:bg-[#061738] text-white font-bold text-base border-0 shadow-lg shadow-blue-950/15 hover:shadow-xl hover:scale-[1.01] active:scale-[0.98] transition-all inline-flex items-center gap-2"
            >
              Start Your Registration
              <ArrowRight className="h-4 w-4 text-amber-400" />
            </ButtonLink>
            <ButtonLink
              to="/services"
              variant="secondary"
              className="h-13 px-6 rounded-2xl text-base font-bold bg-white text-slate-800 ring-1 ring-slate-200 hover:bg-slate-50 transition-all shadow-xs inline-flex items-center gap-2"
            >
              Explore Our Services
            </ButtonLink>
            <ButtonLink
              to={heroWhatsApp}
              external
              aria-label="WhatsApp ABLEBIZ for business registration and support"
              className="h-13 px-6 rounded-2xl bg-emerald-700 hover:bg-emerald-800 text-white font-bold text-base border-0 shadow-md transition-all inline-flex items-center gap-2"
            >
              <MessageCircle className="h-5 w-5" />
              WhatsApp Us
            </ButtonLink>
          </>
        }
        right={
          <div className="space-y-4">
            <Card className="overflow-hidden transition-all duration-500 hover:shadow-2xl hover:-translate-y-1 group border border-slate-200 bg-white">
              <div className="aspect-[16/11] w-full bg-slate-100 overflow-hidden">
                <img
                  src="/images/hero-illustration.png"
                  alt="ABLEBIZ Business Services Limited helps Nigerian entrepreneurs register and grow their businesses"
                  width={800}
                  height={800}
                  fetchPriority="high"
                  decoding="async"
                  className="h-full w-full object-cover transition-transform duration-700 ease-out group-hover:scale-[1.03]"
                  loading="eager"
                />
              </div>
              <CardBody className="p-6">
                <div className="text-base font-extrabold text-[color:var(--ablebiz-primary)]">
                  Registered Business Services Agent • Abeokuta, Ogun State
                </div>
                <p className="mt-2 text-sm text-slate-600 leading-relaxed">
                  Clear guidance, transparent quotes, real-time updates, and nationwide digital delivery across Nigeria.
                </p>
                <div className="mt-4">
                  <TrustBadges />
                </div>
              </CardBody>
            </Card>
          </div>
        }
      />

      <section aria-label="Quick contact and resources">
        <Container className="py-8">
          <AnimateIn>
            <div className="grid gap-6 rounded-3xl bg-white p-7 sm:p-8 shadow-sm ring-1 ring-slate-200 md:grid-cols-[1fr_auto] md:items-center">
              <div>
                <div className="text-xl font-extrabold text-[color:var(--ablebiz-primary)]">
                  Quick Help (WhatsApp, Consultation or Call)
                </div>
                <p className="mt-1 text-sm sm:text-base text-slate-600">
                  Have questions about CAC registration, compliance, or growing your business? Connect directly with our team.
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-3">
                <ButtonLink
                  to={heroWhatsApp}
                  external
                  aria-label="Chat with ABLEBIZ on WhatsApp for quick help"
                  className="h-12 px-6 rounded-xl bg-gradient-to-r from-amber-500 to-amber-600 hover:from-amber-600 hover:to-amber-700 text-slate-950 font-bold border-0 shadow-md inline-flex items-center gap-2"
                >
                  <MessageCircle className="h-4 w-4 text-slate-950" />
                  Chat on WhatsApp
                </ButtonLink>
                <ButtonLink to="/book-consultation" variant="secondary" className="h-12 px-5 rounded-xl">
                  <Calendar className="h-4 w-4 text-[color:var(--ablebiz-cta)]" />
                  Book Consultation
                </ButtonLink>
                <ButtonLink to="/services#checklists" variant="secondary" className="h-12 px-5 rounded-xl">
                  Free Checklists
                </ButtonLink>
                <ButtonLink to={`tel:${site.phone}`} external variant="secondary" className="h-12 px-5 rounded-xl">
                  Call {site.phoneDisplay}
                </ButtonLink>
              </div>
            </div>
          </AnimateIn>
        </Container>
      </section>

      <section id="services">
        <Container className="py-14 sm:py-16">
          <AnimateIn>
            <div className="flex items-end justify-between gap-6">
              <div>
                <h2 className="text-2xl sm:text-3xl font-extrabold text-[color:var(--ablebiz-primary)]">
                  What We Do
                </h2>
                <p className="mt-2 text-sm text-slate-600 sm:text-base max-w-2xl">
                  End-to-end support to register your business, stay compliant with CAC and regulatory bodies, organize your operations, and build a credible brand online.
                </p>
              </div>
              <Link
                to="/services"
                className="hidden text-sm font-bold text-[color:var(--ablebiz-primary)] hover:underline md:inline shrink-0"
              >
                View all services →
              </Link>
            </div>

            <div className="mt-8 grid gap-6 md:grid-cols-2 lg:grid-cols-3">
              {services.map((s, idx) => (
                <AnimateIn key={s.id} delayMs={idx * 70}>
                  <div className="flex flex-col justify-between rounded-2xl bg-white p-6 shadow-xs ring-1 ring-slate-200 transition-all hover:shadow-lg hover:ring-slate-300 h-full">
                    <div>
                      <div className="flex items-start gap-4">
                        <div className="grid h-12 w-12 place-items-center rounded-2xl bg-blue-50 ring-1 ring-blue-100 shrink-0">
                          <ServiceIcon
                            icon={s.icon}
                            className="h-6 w-6 text-[color:var(--ablebiz-cta)]"
                          />
                        </div>
                        <div className="flex-1">
                          <div className="text-base font-extrabold text-[color:var(--ablebiz-primary)]">
                            {s.title}
                          </div>
                          <p className="mt-1 text-sm text-slate-600 leading-relaxed">
                            {s.short}
                          </p>
                        </div>
                      </div>

                      {s.bullets?.length ? (
                        <ul className="mt-4 grid gap-1.5 text-xs text-slate-600">
                          {s.bullets.slice(0, 4).map((b) => (
                            <li key={b} className="flex items-center gap-2">
                              <span className="h-1.5 w-1.5 rounded-full bg-amber-500 shrink-0" />
                              <span>{b}</span>
                            </li>
                          ))}
                        </ul>
                      ) : null}
                    </div>

                    <div className="mt-5 pt-4 border-t border-slate-100 flex flex-wrap items-center justify-between gap-3">
                      <div className="flex items-center gap-3">
                        <Link
                          to={`/services#${s.id}`}
                          aria-label={`Learn more about ${s.title}`}
                          className="text-xs font-bold text-[color:var(--ablebiz-primary)] hover:underline"
                        >
                          Learn More →
                        </Link>
                        <Link
                          to={`/services?service=${encodeURIComponent(s.id)}#consultation`}
                          aria-label={`Request consultation for ${s.title}`}
                          className="text-xs font-bold text-slate-700 hover:text-slate-950"
                        >
                          Consultation
                        </Link>
                      </div>

                      <a
                        href={buildWhatsAppLink(
                          s.whatsappMessage ||
                            `Hello ABLEBIZ, I would like to inquire about: ${s.title}.\n\nPlease let me know the requirements and next steps.`
                        )}
                        target="_blank"
                        rel="noreferrer"
                        aria-label={`Inquire on WhatsApp about ${s.title}`}
                        onClick={() =>
                          trackAnalyticsEvent("whatsapp_click", {
                            service_name: s.title,
                            cta_location: "home_service_card",
                          })
                        }
                        className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs font-bold text-slate-700 hover:bg-slate-100"
                      >
                        <MessageCircle className="h-3.5 w-3.5 text-emerald-700" />
                        WhatsApp
                      </a>
                    </div>
                  </div>
                </AnimateIn>
              ))}
            </div>
          </AnimateIn>
        </Container>
      </section>

      {/* The ABLEBIZ Process: Clear 6-Step Journey */}
      <section id="process">
        <Container className="py-14 sm:py-16">
          <AnimateIn>
            <div className="mb-8">
              <h2 className="text-2xl sm:text-3xl font-extrabold text-[color:var(--ablebiz-primary)]">
                How It Works: The ABLEBIZ Process
              </h2>
              <p className="mt-2 text-sm text-slate-600 sm:text-base">
                A simple, predictable, and transparent process designed to give you peace of mind at every stage.
              </p>
            </div>
            <BusinessRegistrationStepsInfographic />
          </AnimateIn>
        </Container>
      </section>

      {/* Evergreen Customer Engagement: Spin & Win + Refer & Earn */}
      <section id="spin-and-win" aria-label="ABLEBIZ Spin and Win Customer Rewards">
        <Container className="py-8">
          <AnimateIn>
            <div className="relative overflow-hidden rounded-3xl bg-gradient-to-br from-[#061738] via-[#0A2558] to-[#081E48] p-7 sm:p-10 text-white shadow-xl ring-1 ring-blue-900/60">
              <div className="pointer-events-none absolute -top-20 -right-20 h-64 w-64 rounded-full bg-amber-400/10 blur-3xl" />
              <div className="relative grid gap-8 lg:grid-cols-12 lg:items-center">
                <div className="lg:col-span-7 space-y-4">
                  <div className="inline-flex items-center gap-1.5 rounded-full bg-amber-400/15 px-3 py-1 text-xs font-bold uppercase tracking-wider text-amber-300 ring-1 ring-amber-400/30">
                    <Sparkles className="h-3.5 w-3.5" /> Customer Rewards & Engagement
                  </div>
                  <h2 className="text-2xl sm:text-3xl font-extrabold tracking-tight text-white">
                    Try ABLEBIZ Spin & Win — Unlock an Instant Business Bonus
                  </h2>
                  <p className="text-sm sm:text-base text-slate-200/90 leading-relaxed max-w-2xl">
                    Ready to formalize or grow your business? Spin our interactive reward wheel to unlock an instant verified bonus for your next registration or advisory session — one spin per contact, securely recorded for seamless redemption.
                  </p>
                  <div className="flex flex-wrap items-center gap-3 pt-1">
                    <Button
                      type="button"
                      onClick={() => openSpin("homepage_section")}
                      className="h-12 px-6 rounded-xl bg-gradient-to-r from-amber-500 to-amber-600 hover:from-amber-600 hover:to-amber-700 text-slate-950 font-extrabold border-0 shadow-md"
                    >
                      <Gift className="h-4 w-4 text-slate-950" />
                      Spin the Wheel Now
                    </Button>
                    <ButtonLink
                      to="/refer-and-earn"
                      variant="secondary"
                      className="h-12 px-5 rounded-xl bg-white/10 text-white border-white/20 hover:bg-white/20 hover:text-white"
                    >
                      <Users className="h-4 w-4 text-amber-300" />
                      Explore Refer & Earn
                    </ButtonLink>
                  </div>
                </div>

                <div className="lg:col-span-5">
                  <div className="rounded-2xl bg-white/10 p-5 ring-1 ring-white/15 backdrop-blur-xs">
                    <div className="text-xs font-extrabold uppercase tracking-wider text-amber-300 mb-3">
                      Approved Instant Rewards
                    </div>
                    <div className="grid gap-2.5 sm:grid-cols-2">
                      {activeRewards.slice(0, 4).map((r) => (
                        <div
                          key={r.type}
                          className="rounded-xl bg-white/10 px-3.5 py-2.5 ring-1 ring-white/10"
                        >
                          <div className="text-xs font-extrabold text-white">{r.title}</div>
                          <div className="mt-0.5 text-[11px] text-slate-300 leading-snug">
                            {r.short}
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                </div>
              </div>
            </div>
          </AnimateIn>
        </Container>
      </section>

      <section>
        <Container className="py-14">
          <AnimateIn>
            <div className="grid gap-10 lg:grid-cols-2 lg:items-center">
              <div>
                <h2 className="text-2xl font-extrabold text-[color:var(--ablebiz-primary)]">
                  Why Clients Trust ABLEBIZ
                </h2>
                <p className="mt-2 text-sm text-slate-700 sm:text-base">
                  We are built for clarity, speed, and professionalism — so you can focus on building your enterprise.
                </p>

                <ul className="mt-6 grid gap-3 text-sm text-slate-700 sm:grid-cols-2">
                  {[
                    "Registered Business Services Agent",
                    "Transparent Pricing (No Hidden Charges)",
                    "Fast & Monitored Turnaround",
                    "Real-Time Application Updates",
                    "Physical Office in Abeokuta",
                    "Digital Delivery Across Nigeria",
                  ].map((t) => (
                    <li key={t} className="inline-flex items-start gap-2">
                      <CheckCircle2 className="mt-0.5 h-5 w-5 text-[color:var(--ablebiz-secondary)] shrink-0" />
                      <span>{t}</span>
                    </li>
                  ))}
                </ul>
              </div>

              <div className="rounded-3xl bg-blue-50/60 p-6 ring-1 ring-blue-100">
                <div className="text-base font-extrabold text-[color:var(--ablebiz-primary)]">
                  Our Commitment to You
                </div>
                <p className="mt-2 text-sm text-slate-700 leading-relaxed">
                  We do not believe in surprise charges or prolonged waiting periods without communication. From the moment you send your enquiry, we confirm document readiness upfront, quote clearly, and keep you informed until your official certificates and compliance documents are in your hands.
                </p>
                <div className="mt-4">
                  <TrustBadges />
                </div>
              </div>
            </div>
          </AnimateIn>
        </Container>
      </section>

      <TrustVerificationSection />

      <section>
        <Container className="py-14">
          <AnimateIn>
            <div className="grid gap-8 lg:grid-cols-2 lg:items-center">
              <div>
                <h2 className="text-2xl font-extrabold text-[color:var(--ablebiz-primary)]">
                  Watch: How ABLEBIZ Works
                </h2>
                <p className="mt-2 text-sm text-slate-700 sm:text-base">
                  A short walkthrough of our process — from your first message to document delivery.
                </p>
                <p className="mt-4 text-sm font-semibold text-[color:var(--ablebiz-accent)]">
                  Tip: Prefer WhatsApp? We reply quickly.
                </p>
              </div>
              <VideoEmbed
                url="https://www.youtube.com/embed/BZ_CRYPc-9I"
                title="ABLEBIZ Intro Video"
              />
            </div>
          </AnimateIn>
        </Container>
      </section>

      <section id="testimonials">
        <Container className="py-14">
          <AnimateIn>
            <div className="flex items-end justify-between gap-6">
              <div>
                <h2 className="text-2xl font-extrabold text-[color:var(--ablebiz-primary)]">
                  Testimonials
                </h2>
                <p className="mt-2 text-sm text-slate-700 sm:text-base">
                  Real words from clients who wanted a smooth, trustworthy process.
                </p>
              </div>
              <Link
                to="/testimonials"
                aria-label="View all client testimonials"
                className="hidden text-sm font-semibold text-[color:var(--ablebiz-accent)] underline md:inline"
              >
                View all
              </Link>
            </div>

            <div className="mt-8 grid gap-4 md:grid-cols-3">
              {testimonials.slice(0, 3).map((t, idx) => (
                <AnimateIn key={t.id} delayMs={idx * 80}>
                  <Card>
                    <CardBody>
                      <p className="text-sm leading-relaxed text-slate-700">“{t.quote}”</p>
                      <div className="mt-4 text-xs font-semibold text-slate-600">
                        {t.name} • {t.roleOrBusiness}
                      </div>
                    </CardBody>
                  </Card>
                </AnimateIn>
              ))}
            </div>
          </AnimateIn>
        </Container>
      </section>

      <CtaSection />
    </>
  );
}
