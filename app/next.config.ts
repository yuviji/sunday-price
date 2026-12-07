import type { NextConfig } from "next";

const config: NextConfig = {
  poweredByHeader: false,
  reactStrictMode: true,
  devIndicators: false,
  // next dev otherwise writes AGENTS.md into app/; nothing here reads it.
  agentRules: false,
  // At most 4 build workers (the box's CPU rule).
  experimental: { agentUpgrade: false, cpus: 4 },
};

export default config;
