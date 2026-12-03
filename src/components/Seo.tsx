import { Helmet } from "react-helmet-async";
import { site } from "../content/site";
import { buildCanonicalUrl, resolveAssetUrl } from "../lib/seo/structuredData";

export function Seo({
  title,
  description,
  path,
  keywords,
  robots = "index, follow",
  ogType = "website",
  ogImage = "/images/ablebiz-logo.png",
  publishedTime,
  schema,
  schemas,
}: {
  title: string;
  description: string;
  path?: string;
  keywords?: string | string[];
  robots?: string;
  ogType?: "website" | "article";
  ogImage?: string;
  publishedTime?: string;
  schema?: Record<string, unknown>;
  schemas?: Array<Record<string, unknown>>;
}) {
  const fullTitle = title.includes("ABLEBIZ") ? title : `${title} | ${site.name}`;
  const isIndexable = !robots.toLowerCase().includes("noindex");
  const canonical = isIndexable && path ? buildCanonicalUrl(path) : undefined;
  const resolvedOgImage = resolveAssetUrl(ogImage);

  const keywordsString = Array.isArray(keywords)
    ? keywords.join(", ")
    : keywords;

  const jsonLdBlocks: Array<Record<string, unknown>> = [];
  if (schema) jsonLdBlocks.push(schema);
  if (schemas?.length) jsonLdBlocks.push(...schemas);

  return (
    <Helmet>
      <title>{fullTitle}</title>
      <meta name="description" content={description} />
      <meta name="robots" content={robots} />
      {keywordsString ? <meta name="keywords" content={keywordsString} /> : null}
      {canonical ? <link rel="canonical" href={canonical} /> : null}

      <meta property="og:site_name" content={site.name} />
      <meta property="og:title" content={fullTitle} />
      <meta property="og:description" content={description} />
      <meta property="og:type" content={ogType} />
      {canonical ? <meta property="og:url" content={canonical} /> : null}
      <meta property="og:image" content={resolvedOgImage} />
      <meta property="og:locale" content="en_NG" />
      {ogType === "article" && publishedTime ? (
        <meta property="article:published_time" content={publishedTime} />
      ) : null}

      <meta name="twitter:card" content="summary_large_image" />
      <meta name="twitter:title" content={fullTitle} />
      <meta name="twitter:description" content={description} />
      <meta name="twitter:image" content={resolvedOgImage} />

      {jsonLdBlocks.map((block, index) => (
        <script key={index} type="application/ld+json">
          {JSON.stringify(block)}
        </script>
      ))}
    </Helmet>
  );
}
