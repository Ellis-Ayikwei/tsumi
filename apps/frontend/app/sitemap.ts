import type { MetadataRoute } from "next";

export default function sitemap(): MetadataRoute.Sitemap {
  const siteUrl = process.env.NEXT_PUBLIC_SITE_URL || "http://localhost:3000";

  const routes = [
    "",
    "about",
    "pricing",
    "faq",
    "trust",
    "contact",
    "support",
    "blog",
    "become-a-runner",
    "terms",
    "privacy",
    "delete-account",
  ];

  const now = new Date();

  return routes.map((route) => ({
    url: `${siteUrl}/${route}`.replace(/\/$/, ""),
    lastModified: now,
    changeFrequency: "weekly",
    priority: route === "" ? 1 : 0.7,
  }));
}
