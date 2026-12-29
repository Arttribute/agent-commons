import { resolve } from "node:path";

const desktopBundle = process.env.COMMONS_DESKTOP_BUNDLE_APP === "1";

/** @type {import('next').NextConfig} */
const nextConfig = {
  outputFileTracingRoot: resolve(process.cwd(), "../.."),
  ...(desktopBundle ? { output: "standalone" as const } : {}),
  async redirects() {
    return [{ source: "/logs", destination: "/developers/logs", permanent: true }];
  },
  transpilePackages: ["@agent-commons/ui"],
  images: {
    remotePatterns: [
      {
        protocol: "https",
        hostname: "**.ipfs.w3s.link",
      },
      {
        protocol: "https",
        hostname: "images.unsplash.com",
      },
      {
        protocol: "https",
        hostname: "github.com",
      },
      {
        protocol: "https",
        hostname: "api.astria.ai",
      },
      {
        protocol: "https",
        hostname: "res.cloudinary.com",
      },
      {
        protocol: "https",
        hostname: "cdn1.iconfinder.com",
      },
      {
        protocol: "https",
        hostname: "lh3.googleusercontent.com", // Added domain for Google user images
      },
      {
        protocol: "https",
        hostname: "edenartlab-stage-data.s3.us-east-1.amazonaws.com",
        port: "",
        pathname: "/**",
      },
      {
        protocol: "https",
        hostname: "lh3.googleusercontent.com", // Added domain for Google user images
      },
      {
        protocol: "https",
        hostname: "edenartlab-stage-data.s3.amazonaws.com",
      },
      {
        protocol: "https",
        hostname: "ipfs.io",
      },
    ],
  },
  experimental: {},
  // Ensure the brand lockup is bundled with the social-embed image route so
  // `readFile` resolves in production even if the route is ever server-rendered.
  outputFileTracingIncludes: {
    "/og": ["./public/og-lockup.png"],
  },
  eslint: {
    ignoreDuringBuilds: true,
  },
};

export default nextConfig;
