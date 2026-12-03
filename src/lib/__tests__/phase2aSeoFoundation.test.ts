import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  CANONICAL_ORIGIN,
  buildCanonicalUrl,
  resolveAssetUrl,
  buildOrganizationSchema,
  buildWebSiteSchema,
  buildLocalBusinessSchema,
  buildBreadcrumbSchema,
  buildServiceCatalogSchema,
  buildBlogPostingSchema,
} from "../seo/structuredData";
import { getConfiguredGa4MeasurementId } from "../analytics/ga4";

describe("Phase 2A — Canonical Domain, Structured Data & Analytics Foundation", () => {
  it("enforces https://www.ablebiz.com.ng as the single canonical origin", () => {
    assert.equal(CANONICAL_ORIGIN, "https://www.ablebiz.com.ng");
    assert.equal(buildCanonicalUrl("/"), "https://www.ablebiz.com.ng/");
    assert.equal(buildCanonicalUrl("/services"), "https://www.ablebiz.com.ng/services");
    assert.equal(buildCanonicalUrl("about"), "https://www.ablebiz.com.ng/about");
  });

  it("resolves relative and absolute asset URLs cleanly against canonical origin", () => {
    assert.equal(
      resolveAssetUrl("/images/ablebiz-logo.png"),
      "https://www.ablebiz.com.ng/images/ablebiz-logo.png"
    );
    assert.equal(
      resolveAssetUrl("https://cdn.example.com/img.png"),
      "https://cdn.example.com/img.png"
    );
  });

  it("emits truthful Organization, WebSite, and LocalBusiness schemas without invented credentials", () => {
    const org = buildOrganizationSchema();
    const web = buildWebSiteSchema();
    const local = buildLocalBusinessSchema();

    assert.equal(org["@type"], "Organization");
    assert.equal(org.url, "https://www.ablebiz.com.ng/");
    assert.equal("aggregateRating" in local, false);
    assert.equal("award" in local, false);
    assert.equal("taxID" in org, false);
    assert.equal(web["@type"], "WebSite");
    assert.equal(web.url, "https://www.ablebiz.com.ng/");
  });

  it("generates valid BreadcrumbList, Service catalog, and BlogPosting schemas", () => {
    const crumbs = buildBreadcrumbSchema([
      { name: "Home", path: "/" },
      { name: "Services", path: "/services" },
    ]) as any;
    assert.equal(crumbs["@type"], "BreadcrumbList");
    assert.equal(crumbs.itemListElement.length, 2);
    assert.equal(crumbs.itemListElement[1].item, "https://www.ablebiz.com.ng/services");

    const svc = buildServiceCatalogSchema([
      { id: "cac-registration", title: "CAC Business Registration", description: "CAC filing" },
    ]) as any;
    assert.equal(svc["@type"], "Service");
    assert.equal(svc.hasOfferCatalog.itemListElement.length, 1);

    const post = buildBlogPostingSchema({
      slug: "how-to-register-an-ngo-in-nigeria",
      title: "How to Register an NGO in Nigeria",
      excerpt: "Practical guide",
      dateISO: "2026-03-22",
      featuredImage: "/images/blog/register-ngo.png",
      author: { name: "Oyewusi Adebayo Babatunde", title: "Founder" },
    }) as any;
    assert.equal(post["@type"], "BlogPosting");
    assert.equal(
      post.mainEntityOfPage["@id"],
      "https://www.ablebiz.com.ng/blog/how-to-register-an-ngo-in-nigeria"
    );
    assert.equal(post.image, "https://www.ablebiz.com.ng/images/blog/register-ngo.png");
  });

  it("keeps GA4 inactive by default when no owner-authorized measurement ID is configured", () => {
    assert.equal(getConfiguredGa4MeasurementId(), null);
  });
});
