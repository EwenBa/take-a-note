import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // Image Docker légère : Next.js produit un serveur autonome dans .next/standalone.
  output: "standalone",
  cacheComponents: true,
  partialPrefetching: true,
  poweredByHeader: false,
};

export default nextConfig;
