import { execSync } from "node:child_process";
import type { NextConfig } from "next";

function resolveBuildId(): string {
  const fromEnv =
    process.env.APP_BUILD_ID?.trim() ||
    process.env.GITHUB_SHA?.trim() ||
    process.env.__ENVELO_BUILD_ID?.trim();
  if (fromEnv) {
    return fromEnv.slice(0, 16);
  }

  try {
    const sha = execSync("git rev-parse --short=12 HEAD", {
      stdio: ["ignore", "pipe", "ignore"],
    })
      .toString()
      .trim();
    if (sha) {
      process.env.__ENVELO_BUILD_ID = sha;
      return sha;
    }
  } catch {
    // No .git metadata available (e.g. Docker build without build-arg)
  }

  const fallback = Date.now().toString(36);
  process.env.__ENVELO_BUILD_ID = fallback;
  return fallback;
}

const APP_BUILD_ID = resolveBuildId();

const nextConfig: NextConfig = {
  output: "standalone",
  env: {
    NEXT_PUBLIC_APP_BUILD_ID: APP_BUILD_ID,
  },
  serverExternalPackages: ["@node-rs/argon2", "pg", "web-push"],
  async headers() {
    return [
      {
        source: "/:path*",
        headers: [
          {
            key: "X-Robots-Tag",
            value: "noindex, nofollow, noarchive, nosnippet",
          },
          { key: "X-Frame-Options", value: "DENY" },
          { key: "X-Content-Type-Options", value: "nosniff" },
          {
            key: "Referrer-Policy",
            value: "strict-origin-when-cross-origin",
          },
          {
            key: "Permissions-Policy",
            value: "camera=(), microphone=(), geolocation=()",
          },
        ],
      },
    ];
  },
};

export default nextConfig;
