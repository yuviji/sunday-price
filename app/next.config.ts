import type { NextConfig } from "next";

const config: NextConfig = {
  poweredByHeader: false,
  reactStrictMode: true,
  devIndicators: false,
  // next dev otherwise writes AGENTS.md into app/; nothing here reads it.
  agentRules: false,
  experimental: { agentUpgrade: false },
};

export default config;
