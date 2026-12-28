import type { NextConfig } from "next";

// The NestJS API runs on its own port. The browser only talks to Next, which forwards /api/* to the API.
// Same origin means the login cookie just works, with no CORS setup.
const API_URL = process.env.API_URL ?? "http://127.0.0.1:3001";

const nextConfig: NextConfig = {
  output: "standalone", // .next/standalone: a small server.js with only the files it needs (see web/Dockerfile)
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
  redirects() {
    return [{ source: "/", destination: "/ar", permanent: false }]; // Arabic is the default language
  },
  rewrites() {
    return [{ source: "/api/:path*", destination: `${API_URL}/:path*` }];
  },
};

export default nextConfig;
