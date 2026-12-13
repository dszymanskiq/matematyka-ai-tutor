import type { NextConfig } from "next";
import { getLaravelUrl } from "./laravel-url";

const laravelUrl = getLaravelUrl();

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
