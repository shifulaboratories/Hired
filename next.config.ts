import type { NextConfig } from "next";

import { MANUAL_URL } from "./src/lib/links";

const nextConfig: NextConfig = {
  eslint: { ignoreDuringBuilds: true },
  typescript: { ignoreBuildErrors: false },
  // The mail and calendar libraries are Node-only (sockets, TLS) and are
  // reached only from the server side of the accounts layer; leaving them
  // out of the bundle keeps their dynamic requires intact.
  serverExternalPackages: ["@prisma/client", "@modelcontextprotocol/sdk", "imapflow", "mailparser", "tsdav", "ical.js"],
  experimental: {
    serverActions: { bodySizeLimit: "4mb" },
    // How long a screen fetched by hovering its sidebar link stays usable (see
    // useNavIntentPrefetch in shell.tsx). The default is five minutes, which
    // is long enough to show a board that has since changed; thirty seconds is
    // the floor Next allows and comfortably covers hover-then-click. Ordinary
    // navigations are unaffected: `dynamic` stays at its default of zero.
    staleTimes: { static: 30 },
  },
  /**
   * /docs was a page inside the app that listed every tool. It is now written
   * out at docs.hired.tools and generated from the same tools array, so the
   * in-app copy went rather than being kept in step with it. People have the
   * old address bookmarked, so send them to the replacement instead of a 404.
   *
   * Exact match only: /docs/skills/<name> and .zip are still served from here,
   * because they are this instance's own files and no static site can hand
   * somebody a zip built out of them.
   */
  /**
   * The OAuth consent screen must never be framed: a page that hides it in an
   * iframe could trick a signed-in person into clicking Allow.
   */
  async headers() {
    return [
      {
        source: "/oauth/:path*",
        headers: [
          { key: "X-Frame-Options", value: "DENY" },
          { key: "Content-Security-Policy", value: "frame-ancestors 'none'" },
        ],
      },
    ];
  },
  async redirects() {
    return [
      { source: "/docs", destination: MANUAL_URL, permanent: true },
      /**
       * The knowledge base was called the brain and lived at /brain. It is
       * called Me now. People have the old address bookmarked and Claude has
       * been handing out /brain links since the first release, so keep them
       * working rather than 404ing somebody's own history.
       */
      { source: "/brain", destination: "/me", permanent: true },
      { source: "/brain/:path*", destination: "/me/:path*", permanent: true },
      /**
       * The resume grid is a tab on Me now. Only the list moves: the editor
       * at /resumes/<id> is a full-screen document and stays where it is,
       * which is why this matches the bare path and nothing under it. Query
       * strings are carried across, so /resumes?new=1 still opens the dialog.
       */
      { source: "/resumes", destination: "/me?tab=resumes", permanent: true },
    ];
  },
};

export default nextConfig;
