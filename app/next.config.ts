import type { NextConfig } from "next";

const config: NextConfig = {
  poweredByHeader: false,
  reactStrictMode: true,
  devIndicators: false,
  // next dev otherwise writes AGENTS.md into app/; nothing here reads it.
  agentRules: false,
  // At most 4 build workers (the box's CPU rule).
  // The card route reads its font files at run time; the file tracer can't see that.
  outputFileTracingIncludes: { "/api/card": ["./src/app/fonts/LibreFranklin-*.ttf"] },
  experimental: { agentUpgrade: false, cpus: 4 },
};

export default config;
