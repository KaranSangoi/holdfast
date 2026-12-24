import type { NextConfig } from "next";

const config: NextConfig = {
  serverExternalPackages: ["pg"],
  poweredByHeader: false,
  headers: async () => [
    {
      source: "/(.*)",
      headers: [
        { key: "X-Frame-Options", value: "DENY" },
        { key: "X-Content-Type-Options", value: "nosniff" },
        // The link to someone's space is a secret, so other sites never get to see it.
        { key: "Referrer-Policy", value: "same-origin" },
      ],
    },
  ],
};

export default config;
