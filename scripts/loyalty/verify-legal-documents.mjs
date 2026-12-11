import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

const archive = resolve("src/lib/loyalty/legal-archive");

const manifestPath = resolve(archive, "fingerprints.json");

const documents = {
  "rewards-v1.0": ["Document.tsx", "EnglishRewardsTerms.tsx"],

  "privacy-v1.1": ["Document.tsx", "EnglishPrivacyPolicy.tsx"],

  "privacy-original": ["Document.tsx", "EnglishPrivacyPolicy.tsx"],

  "rewards-v1.0-published": ["Document.tsx", "EnglishRewardsTerms.tsx"],

  "privacy-v1.1-published": ["Document.tsx", "EnglishPrivacyPolicy.tsx"],
  "rewards-v1.1-published": ["Document.tsx", "EnglishRewardsTerms.tsx"],
  "privacy-v1.2-published": ["Document.tsx", "EnglishPrivacyPolicy.tsx"],
};

const actual = {};

for (const [version, files] of Object.entries(documents)) {
  for (const file of files) {
    const relativePath = `${version}/${file}`;

    const content = readFileSync(resolve(archive, relativePath));

    actual[relativePath] = createHash("sha256").update(content).digest("hex");
  }
}

// Generate a draft fingerprint manifest.
// Never overwrite an existing manifest automatically.

if (process.argv.includes("--print")) {
  console.log(JSON.stringify(actual, null, 2));
  process.exit(0);
}

const expected = JSON.parse(readFileSync(manifestPath, "utf8"));

const paths = new Set([...Object.keys(expected), ...Object.keys(actual)]);

let failed = false;

for (const path of paths) {
  if (expected[path] !== actual[path]) {
    console.error(`FAIL: ${path}`);
    failed = true;
    continue;
  }

  console.log(`PASS: ${path}`);
}

if (failed) {
  console.error("\nLegal document integrity verification failed.");

  process.exitCode = 1;
} else {
  console.log("\nAll archived legal document fingerprints match.");
}
