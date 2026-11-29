import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  /* config options here */
  cacheComponents: true,
  // Booking pages carry a private token in the URL (?t=...). Never leak it
  // to other sites through the Referer header when a link is clicked.
  async headers() {
    return [{ source: "/b/:path*", headers: [{ key: "Referrer-Policy", value: "no-referrer" }] }];
  },
  partialPrefetching: true,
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
