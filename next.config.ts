import { apps } from "./src/lib/site.ts";
import type { NextConfig } from "next";

const config: NextConfig = {
  // a self-contained server in .next/standalone, which is what the Docker image runs
  output: "standalone",
  poweredByHeader: false,
  serverExternalPackages: ["better-sqlite3"],
  // the database lives in a volume; never copy a local one into the build
  outputFileTracingExcludes: { "*": ["data/**"] },
  // the homes page reads its street map and timetable from disk
  outputFileTracingIncludes: { "/homes": ["src/features/homes/maps/*"] },

  async headers() {
    return [
      {
        source: "/:path*",
        headers: [
          // user-supplied bytes (scrapbook photos) must only render as what we label them
          { key: "X-Content-Type-Options", value: "nosniff" },
          { key: "X-Frame-Options", value: "SAMEORIGIN" },
          { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
        ],
      },
    ];
  },

  // Each app with its own host also lives at that host's root.
  async rewrites() {
    const onHost = (value: string) => [{ type: "host" as const, value }];
    return {
      beforeFiles: [
        ...Object.values(apps).flatMap(({ host, path }) =>
          host ? [{ source: "/", has: onHost(host), destination: path }] : [],
        ),
        { source: "/:tool(speed)", has: onHost(apps.utils.host), destination: `${apps.utils.path}/:tool` },
      ],
    };
  },
};

export default config;
