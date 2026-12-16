import assert from "node:assert/strict";
import { test } from "node:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";

import { getServicePage, servicePages } from "../src/lib/seo/service-pages";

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
