import type { NextConfig } from "next";
import path from 'node:path';

const root = path.resolve(__dirname);

const nextConfig: NextConfig = {
  output: 'standalone',
  outputFileTracingRoot: root,
  turbopack: { root },
  // Keep the development indicator from covering the sidebar's refresh button.
  devIndicators: { position: 'bottom-right' },
};

export default nextConfig;
