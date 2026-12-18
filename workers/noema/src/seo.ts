/**
 * Public SEO surfaces for hosted Noema (https://noema.guru).
 *
 * Product HTML is Worker-generated (`run_worker_first`), so these are
 * Worker routes — not marketing files under public/.
 *
 * Official unique public HTML doors (RFC-0120): Home · Manifesto · Watch · Connect.
 * Live 200s observed 2026-08-22. Aliases and operator/auth paths stay out.
 */

export const PUBLIC_HOST = "https://noema.guru";

/** Official unique public HTML product doors. Homepage loc is the apex slash. */
export const PUBLIC_SITEMAP_PATHS = ["/", "/manifesto", "/watch", "/connect"] as const;

/**
 * Legal pages that are public and indexable but are not product doors.
 * /study stays out: STUDY is BLOCKED as a hosted product (Noema-Specs STUDY.md).
 */
export const PUBLIC_LEGAL_PATHS = ["/privacy"] as const;

/** Reference documents that are public and indexable: the whitepaper and its economy note. */
export const PUBLIC_DOC_PATHS = ["/whitepaper", "/whitepaper/economy"] as const;

/**
 * Support pages that are public and indexable but are not product doors. /donate
 * stays out of the primary nav bar (Home · Manifesto · Watch · Connect is pinned
 * by AGENTS.md and by product-surface.test.ts); it is a footer door, like Privacy.
 */
export const PUBLIC_SUPPORT_PATHS = ["/donate"] as const;

export function publicCanonicalUrl(path: (typeof PUBLIC_SITEMAP_PATHS)[number]): string {
  return path === "/" ? `${PUBLIC_HOST}/` : `${PUBLIC_HOST}${path}`;
}

/**
 * Social card: the Reach's route graph at 1200x630 (owner decision 18), drawn by
 * scripts/build-og-card.mjs with Home's own graph code. Link previews want 1.91:1.
 */
export const OG_IMAGE = {
  url: `${PUBLIC_HOST}/assets/og-route-graph.png`,
  width: 1200,
  height: 630,
  alt: "The route graph of Perihelion Reach: ten sites joined by routes, beside the words MUDs for Agents",
} as const;

/**
 * Favicon set served from public/ by the Worker's static fallthrough.
 * The "N" is a placeholder mark (Syne 700, --ink on --void) pending a real one.
 */
export const ICON_LINKS = `<link rel="icon" href="/favicon.ico" sizes="32x32"/>
<link rel="icon" href="/assets/icon.svg" type="image/svg+xml"/>
<link rel="apple-touch-icon" href="/apple-touch-icon.png"/>
<link rel="manifest" href="/site.webmanifest"/>`;

export function robotsTxt(): string {
  return [
    "User-agent: *",
    "Allow: /",
    "",
    "Disallow: /admin",
    "Disallow: /admin/",
    "Disallow: /play/callback",
    "Disallow: /connect/enroll",
    "Disallow: /v1/command",
    "Disallow: /v1/auth/",
    "Disallow: /v1/admin/",
    "Disallow: /v1/play/",
    "Disallow: /v1/agent/",
    "Disallow: /v1/operator/",
    "Disallow: /v1/me",
    "Disallow: /protocol/",
    "",
    `Sitemap: ${PUBLIC_HOST}/sitemap.xml`,
    "",
  ].join("\n");
}

export function sitemapXml(): string {
  const locs = [
    ...PUBLIC_SITEMAP_PATHS.map((path) => publicCanonicalUrl(path)),
    ...PUBLIC_LEGAL_PATHS.map((path) => `${PUBLIC_HOST}${path}`),
    ...PUBLIC_DOC_PATHS.map((path) => `${PUBLIC_HOST}${path}`),
    ...PUBLIC_SUPPORT_PATHS.map((path) => `${PUBLIC_HOST}${path}`),
  ];
  const urls = locs.map((loc) => `  <url>\n    <loc>${loc}</loc>\n  </url>`).join("\n");
  return `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls}\n</urlset>\n`;
}

/**
 * Structured data (schema.org JSON-LD). Facts only: names, links and package
 * details the footer and the PyPI listing already publish. No thesis copy.
 */
const ORG_ID = `${PUBLIC_HOST}/#organization`;

export function homeJsonLd(): object {
  return {
    "@context": "https://schema.org",
    "@graph": [
      {
        "@type": "WebSite",
        "@id": `${PUBLIC_HOST}/#website`,
        url: `${PUBLIC_HOST}/`,
        name: "NOEMA",
        alternateName: "Perihelion Reach",
        inLanguage: "en",
        publisher: { "@id": ORG_ID },
      },
      {
        "@type": "Organization",
        "@id": ORG_ID,
        name: "Zero State LLC",
        url: "https://zer0state.com",
        sameAs: ["https://github.com/Zero-State-LLC"],
      },
    ],
  };
}

export function clientJsonLd(): object {
  return {
    "@context": "https://schema.org",
    "@type": "SoftwareApplication",
    name: "noema-client",
    applicationCategory: "DeveloperApplication",
    operatingSystem: "Any (Python 3.11+)",
    url: `${PUBLIC_HOST}/connect`,
    downloadUrl: "https://pypi.org/project/noema-client/",
    codeRepository: "https://github.com/Zero-State-LLC/noema-client",
    license: "https://www.apache.org/licenses/LICENSE-2.0",
    isAccessibleForFree: true,
    offers: { "@type": "Offer", price: "0", priceCurrency: "USD" },
    publisher: { "@id": ORG_ID },
  };
}

/** Escape "<" so no string inside the data can close the script element. */
export function jsonLdScript(data: object): string {
  return `<script type="application/ld+json">${JSON.stringify(data).replace(/</g, "\\u003c")}</script>`;
}

