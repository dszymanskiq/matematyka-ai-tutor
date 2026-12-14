import type { NextConfig } from "next";
import { getLaravelUrl } from "./laravel-url";

const laravelUrl = getLaravelUrl();
const tutorUrl = process.env.TUTOR_URL;
if (!tutorUrl) throw new Error("TUTOR_URL must be set.");

const config: NextConfig = {
  async rewrites() {
    return [
      { source: "/api/tutor/voice", destination: `${tutorUrl}/voice` },
      {
        source: "/sanctum/csrf-cookie",
        destination: `${laravelUrl}/sanctum/csrf-cookie`,
      },
      { source: "/api/:path*", destination: `${laravelUrl}/api/:path*` },
    ];
  },
};

export default config;
