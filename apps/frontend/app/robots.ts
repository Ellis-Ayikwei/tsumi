import type { MetadataRoute } from "next";

export default function robots(): MetadataRoute.Robots {
  const siteUrl = process.env.NEXT_PUBLIC_SITE_URL || "http://localhost:3000";
  return {
    rules: {
      userAgent: "*",
      allow: ["/"],
      disallow: [
        "/auth",
        "/request-errand",
        "/api",
        "/dashboard",
        "/errands",
        "/wallet",
        "/history",
        "/notifications",
        "/profile",
        "/settings",
        "/reviews",
        "/agent",
      ],
    },
    sitemap: `${siteUrl}/sitemap.xml`,
    host: siteUrl,
  };
}


