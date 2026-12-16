import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  turbopack: {
    root: __dirname,
  },
  // Keep normal development and test servers
  // in separate build directories.
  distDir:
    process.env.TEFF_CASHBOX_TEST === "true"
      ? ".next-cashbox-test"
      : process.env.TEFF_BOOKING_TEST === "true"
        ? ".next-booking-test"
        : process.env.TEFF_PAYROLL_TEST === "true"
          ? ".next-payroll-test"
          : ".next",

  // Include Wallet branding assets in server-side pass generation.
  outputFileTracingIncludes: {
    "/api/wallet/apple/**": [
      "./src/lib/loyalty/apple-wallet/assets/*.png",
      "./public/images/brand/teff-emblem.png",
      "./public/images/brand/teff-emblem-gold.png",
    ],
  },

  images: {
    remotePatterns: [
      {
        protocol: "https",
        hostname: "*.public.blob.vercel-storage.com",
      },
    ],
  },
};

export default nextConfig;
