export const CANONICAL_ORIGIN = "https://www.ablebiz.com.ng";

export function buildCanonicalUrl(path = "/"): string {
  const normalized = path.startsWith("/") ? path : `/${path}`;
  return normalized === "/" ? `${CANONICAL_ORIGIN}/` : `${CANONICAL_ORIGIN}${normalized}`;
}

export function resolveAssetUrl(pathOrUrl: string): string {
  if (/^https?:\/\//i.test(pathOrUrl)) return pathOrUrl;
  const normalized = pathOrUrl.startsWith("/") ? pathOrUrl : `/${pathOrUrl}`;
  return `${CANONICAL_ORIGIN}${normalized}`;
}

export function buildOrganizationSchema(): Record<string, unknown> {
  return {
    "@context": "https://schema.org",
    "@type": "Organization",
    "@id": `${CANONICAL_ORIGIN}/#organization`,
    name: "ABLEBIZ Business Services Limited",
    slogan: "Building Businesses, Revealing Possibilities.",
    url: `${CANONICAL_ORIGIN}/`,
    logo: {
      "@type": "ImageObject",
      url: `${CANONICAL_ORIGIN}/images/ablebiz-logo.png`,
    },
    email: "hello@ablebiz.com.ng",
    telephone: "+2348160486023",
    address: {
      "@type": "PostalAddress",
      streetAddress: "Along M.K.O. Abiola Way, Leme",
      addressLocality: "Abeokuta",
      addressRegion: "Ogun State",
      postalCode: "110121",
      addressCountry: "NG",
    },
    areaServed: {
      "@type": "Country",
      name: "Nigeria",
    },
  };
}

export function buildWebSiteSchema(): Record<string, unknown> {
  return {
    "@context": "https://schema.org",
    "@type": "WebSite",
    "@id": `${CANONICAL_ORIGIN}/#website`,
    url: `${CANONICAL_ORIGIN}/`,
    name: "ABLEBIZ Business Services Limited",
    description:
      "CAC business name and company registration, NGO registration, SCUML, CAC annual returns, business compliance, bookkeeping, and web & graphic design across Nigeria.",
    publisher: {
      "@id": `${CANONICAL_ORIGIN}/#organization`,
    },
    inLanguage: "en-NG",
  };
}

export function buildLocalBusinessSchema(): Record<string, unknown> {
  return {
    "@context": "https://schema.org",
    "@type": ["LocalBusiness", "ProfessionalService"],
    "@id": `${CANONICAL_ORIGIN}/#localbusiness`,
    name: "ABLEBIZ Business Services Limited",
    slogan: "Building Businesses, Revealing Possibilities.",
    description:
      "ABLEBIZ Business Services Limited provides CAC Business Name & Company Registration, NGO / Incorporated Trustees Registration, SCUML, CAC Annual Returns, Business Compliance, Bookkeeping & Business Support, and Website Development & Graphic Design across Nigeria, with a physical office in Abeokuta, Ogun State.",
    url: `${CANONICAL_ORIGIN}/`,
    telephone: "+2348160486023",
    email: "hello@ablebiz.com.ng",
    image: `${CANONICAL_ORIGIN}/images/ablebiz-logo.png`,
    logo: `${CANONICAL_ORIGIN}/images/ablebiz-logo.png`,
    address: {
      "@type": "PostalAddress",
      streetAddress: "Along M.K.O. Abiola Way, Leme",
      addressLocality: "Abeokuta",
      addressRegion: "Ogun State",
      postalCode: "110121",
      addressCountry: "NG",
    },
    openingHoursSpecification: [
      {
        "@type": "OpeningHoursSpecification",
        dayOfWeek: ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday"],
        opens: "08:30",
        closes: "17:00",
      },
    ],
    areaServed: [
      { "@type": "City", name: "Abeokuta" },
      { "@type": "AdministrativeArea", name: "Ogun State" },
      { "@type": "Country", name: "Nigeria" },
    ],
    parentOrganization: {
      "@id": `${CANONICAL_ORIGIN}/#organization`,
    },
  };
}

export function buildBreadcrumbSchema(
  items: Array<{ name: string; path: string }>
): Record<string, unknown> {
  return {
    "@context": "https://schema.org",
    "@type": "BreadcrumbList",
    itemListElement: items.map((item, idx) => ({
      "@type": "ListItem",
      position: idx + 1,
      name: item.name,
      item: buildCanonicalUrl(item.path),
    })),
  };
}

export function buildServiceCatalogSchema(
  services: Array<{ id: string; title: string; description: string }>
): Record<string, unknown> {
  return {
    "@context": "https://schema.org",
    "@type": "Service",
    serviceType: "Business Registration, Compliance & Corporate Support Services",
    provider: {
      "@id": `${CANONICAL_ORIGIN}/#organization`,
    },
    areaServed: {
      "@type": "Country",
      name: "Nigeria",
    },
    hasOfferCatalog: {
      "@type": "OfferCatalog",
      name: "ABLEBIZ Business Services",
      itemListElement: services.map((s) => ({
        "@type": "Offer",
        itemOffered: {
          "@type": "Service",
          name: s.title,
          description: s.description,
          url: `${CANONICAL_ORIGIN}/services#${s.id}`,
        },
      })),
    },
  };
}

export function buildBlogPostingSchema(post: {
  slug: string;
  title: string;
  excerpt: string;
  dateISO: string;
  featuredImage: string;
  author: { name: string; title: string };
}): Record<string, unknown> {
  const url = buildCanonicalUrl(`/blog/${post.slug}`);
  return {
    "@context": "https://schema.org",
    "@type": "BlogPosting",
    mainEntityOfPage: {
      "@type": "WebPage",
      "@id": url,
    },
    headline: post.title,
    description: post.excerpt,
    image: resolveAssetUrl(post.featuredImage),
    datePublished: post.dateISO,
    dateModified: post.dateISO,
    author: {
      "@type": "Person",
      name: post.author.name,
      jobTitle: post.author.title,
    },
    publisher: {
      "@id": `${CANONICAL_ORIGIN}/#organization`,
    },
    inLanguage: "en-NG",
  };
}
