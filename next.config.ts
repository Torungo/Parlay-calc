import type { NextConfig } from 'next';

// Static export for GitHub Pages. The site lives under /<repository name>/ there.
const base = process.env.NEXT_PUBLIC_BASE ?? '';
const config: NextConfig = { output: 'export', basePath: base || undefined, trailingSlash: true, images: { unoptimized: true } };
export default config;
