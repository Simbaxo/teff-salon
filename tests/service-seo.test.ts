import assert from "node:assert/strict";
import { test } from "node:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { getServicePage, servicePages } from "../src/lib/seo/service-pages";
import {
  englishServicePages,
  getEnglishServicePage,
} from "../src/lib/seo/service-pages-en";
import { getServiceMetadata } from "../src/lib/seo/service-metadata";

import sitemap from "../src/app/sitemap";

test("service pages have unique URL-safe slugs", () => {
  const slugs = servicePages.map((service) => service.slug);

  assert.equal(new Set(slugs).size, slugs.length);

  for (const slug of slugs) {
    assert.match(slug, /^[a-z0-9]+(?:-[a-z0-9]+)*$/);
  }
});

test("service pages have unique SEO metadata", () => {
  const titles = servicePages.map((service) => service.title);
  const descriptions = servicePages.map((service) => service.description);

  assert.equal(new Set(titles).size, servicePages.length);
  assert.equal(new Set(descriptions).size, servicePages.length);
});

test("every service page has meaningful content", () => {
  for (const service of servicePages) {
    assert.ok(service.name.trim());
    assert.ok(service.heading.trim());
    assert.ok(service.introduction.trim());
    assert.ok(service.details.trim());
    assert.ok(service.imageAlt.trim());
    assert.ok(service.options.length > 0);
  }
});

test("service images exist and remain lightweight WebP files", () => {
  for (const service of servicePages) {
    assert.match(service.image, /^\/images\/services\/[a-z0-9-]+\.webp$/);

    const image = readFileSync(
      join(process.cwd(), "public", service.image.slice(1)),
    );

    assert.equal(image.toString("ascii", 0, 4), "RIFF");
    assert.equal(image.toString("ascii", 8, 12), "WEBP");

    assert.ok(
      image.length <= 100 * 1024,
      `${service.image} exceeds the 100 KB image budget`,
    );
  }
});

test("all public service pages are included in the sitemap", () => {
  const urls = sitemap().map((entry) => entry.url);

  const expected = [
    "https://teffbeauty.com/",
    "https://teffbeauty.com/book",
    ...servicePages.map(
      (service) => `https://teffbeauty.com/servicios/${service.slug}`,
    ),
    "https://teffbeauty.com/en",
    "https://teffbeauty.com/en/book",
    ...englishServicePages.map(
      (service) => `https://teffbeauty.com/en/services/${service.slug}`,
    ),
  ];

  assert.deepEqual(urls, expected);
  assert.equal(new Set(urls).size, urls.length);
});

test("known service pages resolve correctly", () => {
  for (const service of servicePages) {
    assert.equal(getServicePage(service.slug), service);
  }
});

test("unknown service pages are not recognized", () => {
  assert.equal(getServicePage("unknown-service"), undefined);
});

test("every Spanish service has exactly one English translation", () => {
  assert.equal(servicePages.length, 6);
  assert.equal(englishServicePages.length, servicePages.length);

  for (const service of servicePages) {
    const translations = englishServicePages.filter(
      (item) => item.spanishSlug === service.slug,
    );

    assert.equal(translations.length, 1);
    assert.equal(translations[0].image, service.image);
  }
});

test("English service slugs are unique and URL-safe", () => {
  const slugs = englishServicePages.map((service) => service.slug);

  assert.equal(new Set(slugs).size, slugs.length);

  for (const slug of slugs) {
    assert.match(slug, /^[a-z0-9]+(?:-[a-z0-9]+)*$/);
  }
});

test("all bilingual service pages have unique SEO titles and descriptions", () => {
  const pages = [...servicePages, ...englishServicePages];

  assert.equal(
    new Set(pages.map((service) => service.title)).size,
    pages.length,
  );

  assert.equal(
    new Set(pages.map((service) => service.description)).size,
    pages.length,
  );
});

test("English service pages have meaningful content", () => {
  for (const service of englishServicePages) {
    assert.ok(service.name.trim());
    assert.ok(service.heading.trim());
    assert.ok(service.introduction.trim());
    assert.ok(service.details.trim());
    assert.ok(service.imageAlt.trim());
    assert.ok(service.options.length > 0);
  }
});

test("Spanish and English pages have reciprocal language metadata", () => {
  for (const english of englishServicePages) {
    const spanish = getServicePage(english.spanishSlug);

    assert.ok(spanish);

    const spanishMetadata = getServiceMetadata(
      spanish,
      "es",
      spanish.slug,
      english.slug,
    );

    const englishMetadata = getServiceMetadata(
      english,
      "en",
      spanish.slug,
      english.slug,
    );

    const spanishUrl = `/servicios/${spanish.slug}`;
    const englishUrl = `/en/services/${english.slug}`;

    const expectedLanguages = {
      es: spanishUrl,
      en: englishUrl,
      "x-default": spanishUrl,
    };

    assert.equal(spanishMetadata.alternates?.canonical, spanishUrl);
    assert.equal(englishMetadata.alternates?.canonical, englishUrl);

    assert.deepEqual(spanishMetadata.alternates?.languages, expectedLanguages);

    assert.deepEqual(englishMetadata.alternates?.languages, expectedLanguages);

    assert.deepEqual(spanishMetadata.robots, {
      index: true,
      follow: true,
    });

    assert.deepEqual(englishMetadata.robots, {
      index: true,
      follow: true,
    });

    assert.equal(spanishMetadata.openGraph?.locale, "es_CO");
    assert.equal(englishMetadata.openGraph?.locale, "en_US");
  }
});

test("English service pages resolve correctly", () => {
  for (const service of englishServicePages) {
    assert.equal(getEnglishServicePage(service.slug), service);
  }
});

test("unknown English service pages are not recognized", () => {
  assert.equal(getEnglishServicePage("unknown-service"), undefined);
});

test("bilingual sitemap contains exactly 16 unique public URLs", () => {
  const urls = sitemap().map((entry) => entry.url);

  assert.equal(urls.length, 16);
  assert.equal(new Set(urls).size, 16);
});
