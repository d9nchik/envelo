import type { MetadataRoute } from "next";

/**
 * Block all search engines, scrapers, and AI crawlers from indexing this
 * private self-hosted personal finance application.
 */
export default function robots(): MetadataRoute.Robots {
  return {
    rules: [
      {
        userAgent: "*",
        disallow: "/",
      },
    ],
  };
}
