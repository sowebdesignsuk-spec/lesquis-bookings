import type { NextConfig } from "next";

/**
 * Sites allowed to embed the booking widget in an iframe.
 * Override with WIDGET_FRAME_ANCESTORS (space-separated), e.g. to add a staging site.
 */
const widgetAncestors =
  process.env.WIDGET_FRAME_ANCESTORS?.trim() || "https://www.lesquis.com https://lesquis.com";

const nextConfig: NextConfig = {
  poweredByHeader: false,
  async headers() {
    return [
      {
        // The public widget: embeddable on lesquis.com only.
        source: "/widget",
        headers: [{ key: "Content-Security-Policy", value: `frame-ancestors 'self' ${widgetAncestors}` }],
      },
      {
        // Everything else (staff app, sign-in): never embeddable (clickjacking protection).
        source: "/((?!widget$|embed\\.js$).*)",
        headers: [
          { key: "X-Frame-Options", value: "DENY" },
          { key: "Content-Security-Policy", value: "frame-ancestors 'none'" },
          { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
          { key: "X-Content-Type-Options", value: "nosniff" },
        ],
      },
      {
        source: "/embed.js",
        headers: [
          { key: "Cache-Control", value: "public, max-age=300, stale-while-revalidate=86400" },
          { key: "Access-Control-Allow-Origin", value: "*" },
        ],
      },
    ];
  },
};

export default nextConfig;
