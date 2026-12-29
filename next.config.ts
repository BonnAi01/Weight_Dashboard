import type { NextConfig } from 'next';

const nextConfig: NextConfig = {
  serverExternalPackages: ['mssql'], // the database driver runs as a normal Node.js package
  devIndicators: false, // the developer badge covered the last table in the list; errors still show
  turbopack: { root: import.meta.dirname }, // this folder, even if a parent folder has its own package-lock.json
};

export default nextConfig;
