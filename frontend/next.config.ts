import type { NextConfig } from "next";

const laravelUrl = process.env.LARAVEL_URL ?? "http://127.0.0.1:8000";

const config: NextConfig = {
  async rewrites() {
    return [
      {
        source: "/sanctum/csrf-cookie",
        destination: `${laravelUrl}/sanctum/csrf-cookie`,
      },
      { source: "/api/:path*", destination: `${laravelUrl}/api/:path*` },
    ];
  },
};

export default config;
