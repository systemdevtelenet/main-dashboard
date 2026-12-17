import type { NextConfig } from "next";

// Keep the development indicator out of dashboard and login layouts.
const nextConfig: NextConfig = { devIndicators: false };

export default nextConfig;
