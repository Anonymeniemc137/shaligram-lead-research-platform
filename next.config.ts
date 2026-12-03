import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // Next.js 16 defaults. Authenticated UI streams behind <Suspense> boundaries
  // (see src/app/(app)/layout.tsx) because session reads happen at request time.
  cacheComponents: true,
  partialPrefetching: true,
  experimental: {
    serverActions: {
      // Lead imports are sent in batches of 250 rows; 2 MB leaves ample headroom.
      bodySizeLimit: "2mb",
    },
  },
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
};

export default nextConfig;
