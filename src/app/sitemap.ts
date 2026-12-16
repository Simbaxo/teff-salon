import type { MetadataRoute } from "next";
import { servicePages } from "@/lib/seo/service-pages";

export default function sitemap(): MetadataRoute.Sitemap {
  const baseUrl = "https://teffbeauty.com";

  return [
    {
      url: `${baseUrl}/`,
    },
    {
      url: `${baseUrl}/book`,
    },
    ...servicePages.map((service) => ({
      url: `${baseUrl}/servicios/${service.slug}`,
    })),
  ];
}
