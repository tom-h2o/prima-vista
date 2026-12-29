import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  serverExternalPackages: ["@electric-sql/pglite"],
  async redirects() {
    // Alte Lesezeichen aus der Zeit des App-Passworts
    return [{ source: "/login", destination: "/", permanent: false }];
  },
  async headers() {
    return [
      {
        source: "/samples/:file*",
        headers: [{ key: "Cache-Control", value: "public, max-age=31536000, immutable" }],
      },
    ];
  },
};

export default nextConfig;
