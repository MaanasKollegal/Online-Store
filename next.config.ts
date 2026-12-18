import { withPayload } from '@payloadcms/next/withPayload'
import type { NextConfig } from 'next'
import path from 'path'
import { fileURLToPath } from 'url'

import { PATH_SECURITY_HEADERS, SECURITY_HEADERS } from './src/lib/security/headers'

const __filename = fileURLToPath(import.meta.url)
const dirname = path.dirname(__filename)

const nextConfig: NextConfig = {
  // Don't advertise "X-Powered-By: Next.js" on every response: it tells
  // attackers which framework (and so which known bugs) to try.
  poweredByHeader: false,
  /**
   * Security headers on every response, including the API, images and built
   * JS/CSS that src/proxy.ts skips. Each header is explained in
   * src/lib/security/headers.ts. When two rules set the same header, the
   * later one wins, so the per-path rules come last. The Content Security
   * Policy is per-request (it carries a nonce), so src/proxy.ts sets it.
   */
  async headers() {
    return [{ source: '/:path*', headers: SECURITY_HEADERS }, ...PATH_SECURITY_HEADERS]
  },
  // Lets Turbopack find the admin panel's Sass files on Windows. Payload's own
  // ecommerce template sets this "until Next.js fixes Turbopack Sass
  // resolution" (https://github.com/vercel/next.js/issues/86431). Harmless elsewhere.
  sassOptions: {
    loadPaths: ['./node_modules/@payloadcms/ui/dist/scss/'],
  },
  images: {
    // next/image may only optimise images served by Payload's media endpoint.
    localPatterns: [
      {
        pathname: '/api/media/file/**',
      },
    ],
  },
  webpack: (webpackConfig) => {
    webpackConfig.resolve.extensionAlias = {
      '.cjs': ['.cts', '.cjs'],
      '.js': ['.ts', '.tsx', '.js', '.jsx'],
      '.mjs': ['.mts', '.mjs'],
    }

    return webpackConfig
  },
  turbopack: {
    root: path.resolve(dirname),
  },
}

export default withPayload(nextConfig, { devBundleServerPackages: false })
