/** @type {import('next').NextConfig} */
const nextConfig = {
  reactStrictMode: true,
  transpilePackages: ["harness", "sandbox"],
  experimental: {
    // Benchmark YAML is read from disk at runtime (lib/server) — include it
    // in the serverless function bundle when deployed (e.g. Vercel).
    outputFileTracingIncludes: {
      "/*": ["../../benchmarks/**/*"],
    },
  },
};

export default nextConfig;
