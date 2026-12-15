import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // GLAN is a fully dynamic, single-user app (everything is per-request data),
  // so we keep the classic dynamic rendering model instead of Cache Components.
  serverExternalPackages: ["@libsql/client"],
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
};

export default nextConfig;
