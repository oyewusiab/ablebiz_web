import { BadgeCheck, Briefcase, HeartHandshake } from "lucide-react";
import { Seo } from "../components/Seo";
import {
  buildBreadcrumbSchema,
  buildOrganizationSchema,
} from "../lib/seo/structuredData";
import { PageHero } from "../components/PageHero";
import { Container } from "../components/ui/Container";
import { Card, CardBody } from "../components/ui/Card";
import { CtaSection } from "../components/CtaSection";
import { useSiteConfig } from "../referrals/siteConfig";
import { VideoEmbed } from "../components/VideoEmbed";
import { TrustVerificationSection } from "../components/TrustVerificationSection";

export function AboutPage() {
  const { site } = useSiteConfig();
  return (
    <>
      <Seo
        title="About ABLEBIZ Business Services Limited | CAC & Compliance Support"
        description="Learn about ABLEBIZ Business Services Limited — helping Nigerian entrepreneurs, SMEs, and NGOs register and stay compliant nationwide."
        path="/about"
        schemas={[
          buildOrganizationSchema(),
          buildBreadcrumbSchema([
            { name: "Home", path: "/" },
            { name: "About", path: "/about" },
          ]),
        ]}
        keywords={[
          "about ABLEBIZ business services limited",
          "business registration Abeokuta",
          "CAC registration consultant Nigeria",
          "business compliance Ogun State",
          "formalize business Nigeria",
        ]}
      />

      <PageHero
        title="About ABLEBIZ Business Services Limited"
        subtitle="At ABLEBIZ Business Services Limited, we help Nigerian entrepreneurs turn ideas into legally recognized, compliant, and structured businesses."
        badge={site.awardBadge}
      />

      <section>
        <Container className="py-14">
          <div className="grid gap-8 lg:grid-cols-2 lg:items-start">
            <Card>
              <CardBody>
                <h2 className="text-sm font-extrabold text-[color:var(--ablebiz-primary)]">
                  Our Story
                </h2>
                <p className="mt-3 text-sm leading-relaxed text-slate-700 sm:text-base">
                  We understand that many business owners struggle with fear, confusion, and lack of
                  trust when it comes to registration and compliance. That is why we provide a
                  transparent, reliable, and guided process that removes stress and builds confidence.
                </p>
                <p className="mt-3 text-sm leading-relaxed text-slate-700 sm:text-base">
                  Whether you’re registering a business name, incorporating a company, or structuring an
                  NGO, we make the journey clear and professional from our office in Abeokuta for clients across Nigeria.
                </p>
                {/* Corporate credentials section ready for verified RC number once confirmed by owner */}
                <div className="mt-4 rounded-xl bg-slate-50 p-3.5 text-xs text-slate-600 ring-1 ring-slate-200">
                  <strong className="text-slate-900">Corporate Entity:</strong> ABLEBIZ Business Services Limited • Physical office along M.K.O. Abiola Way, Leme, Abeokuta, Ogun State, serving clients digitally across Nigeria.
                </div>
              </CardBody>
            </Card>

            <Card>
              <CardBody>
                <h2 className="text-sm font-extrabold text-[color:var(--ablebiz-primary)]">
                  Founder
                </h2>
                <div className="mt-3 text-base font-extrabold text-slate-900">
                  Oyewusi Adebayo Babatunde
                </div>
                <div className="text-sm font-semibold text-[color:var(--ablebiz-accent)]">
                  Founder, ABLEBIZ Business Services Limited
                </div>

                <ul className="mt-4 grid gap-3 text-sm text-slate-700">
                  <li className="inline-flex items-start gap-2">
                    <BadgeCheck className="mt-0.5 h-5 w-5 text-[color:var(--ablebiz-secondary)]" />
                    Certified CAC Agent
                  </li>
                  <li className="inline-flex items-start gap-2">
                    <Briefcase className="mt-0.5 h-5 w-5 text-[color:var(--ablebiz-secondary)]" />
                    Administrative & Financial Management Background
                  </li>
                  <li className="inline-flex items-start gap-2">
                    <HeartHandshake className="mt-0.5 h-5 w-5 text-[color:var(--ablebiz-secondary)]" />
                    Committed to entrepreneurship & business growth across Nigeria
                  </li>
                </ul>
              </CardBody>
            </Card>
          </div>

          <div className="mt-8 grid gap-8 lg:grid-cols-2 lg:items-center">
            <Card>
              <CardBody>
                <h2 className="text-sm font-extrabold text-[color:var(--ablebiz-primary)]">
                  Core Values
                </h2>
                <div className="mt-4 grid gap-4 sm:grid-cols-2">
                  {[
                    {
                      title: "Integrity",
                      note: "Honest requirements, transparent quotes, and clear separation between statutory fees and professional charges.",
                    },
                    {
                      title: "Excellence",
                      note: "Careful document preparation and thorough pre-filing checks to help avoid preventable delays.",
                    },
                    {
                      title: "Reliability",
                      note: "Consistent communication and proactive progress updates from initial enquiry to document delivery.",
                    },
                    {
                      title: "Customer-Centered Service",
                      note: "Practical, jargon-free guidance tailored to Nigerian entrepreneurs, SMEs, and non-profits.",
                    },
                  ].map((v) => (
                    <div
                      key={v.title}
                      className="rounded-2xl bg-slate-50 p-4 ring-1 ring-slate-200"
                    >
                      <h3 className="inline-flex items-center gap-2 text-sm font-extrabold text-[color:var(--ablebiz-primary)]">
                        <HeartHandshake className="h-5 w-5 text-[color:var(--ablebiz-cta)]" />
                        {v.title}
                      </h3>
                      <p className="mt-2 text-sm text-slate-600">{v.note}</p>
                    </div>
                  ))}
                </div>
              </CardBody>
            </Card>

            <div className="space-y-3">
              <h2 className="text-sm font-extrabold text-[color:var(--ablebiz-primary)]">
                Short Video
              </h2>
              <VideoEmbed
                url="https://www.youtube.com/embed/BZ_CRYPc-9I"
                title="Meet ABLEBIZ"
              />
            </div>
          </div>
        </Container>
      </section>

      <TrustVerificationSection />

      <CtaSection />
    </>
  );
}
