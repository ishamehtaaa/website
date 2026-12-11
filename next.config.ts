import type { NextConfig } from "next";

const config: NextConfig = {
  // a self-contained server in .next/standalone, which is what the Docker image runs
  output: "standalone",
  poweredByHeader: false,
  serverExternalPackages: ["better-sqlite3"],
  // the database lives in a volume; never copy a local one into the build
  outputFileTracingExcludes: { "*": ["data/**"] },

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

  // deals.ishamehta.ca is the flights page's own address: its root shows
  // /flights (the page still needs a login or the friend link). utils.ishamehta.ca
  // serves /utils and its tools at its root: / and /speed.
  async rewrites() {
    const utils = [{ type: "host" as const, value: "utils.ishamehta.ca" }];
    return {
      beforeFiles: [
        { source: "/", has: [{ type: "host", value: "deals.ishamehta.ca" }], destination: "/flights" },
        { source: "/", has: utils, destination: "/utils" },
        { source: "/:tool(speed)", has: utils, destination: "/utils/:tool" },
      ],
      afterFiles: [],
      fallback: [],
    };
  },

  async redirects() {
    return [
      // boards used to live at /scrapbook?board=slug
      {
        source: "/scrapbook",
        has: [{ type: "query", key: "board", value: "(?<slug>.+)" }],
        destination: "/scrapbook/:slug",
        permanent: true,
      },
    ];
  },
};

export default config;
