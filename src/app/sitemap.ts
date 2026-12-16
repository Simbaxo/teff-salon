import type { MetadataRoute } from "next";

import { servicePages } from "@/lib/seo/service-pages";
import { englishServicePages } from "@/lib/seo/service-pages-en";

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
    {
      url: `${baseUrl}/en`,
    },
    {
      url: `${baseUrl}/en/book`,
    },
    ...englishServicePages.map((service) => ({
      url: `${baseUrl}/en/services/${service.slug}`,
    })),
  ];
}
