import type { Metadata } from 'next'
import type { CSSProperties, ReactNode } from 'react'

import { SiteFooter } from '@/components/SiteFooter'
import { SiteHeader } from '@/components/SiteHeader'
import { getSiteSettings, getVisibleCategories } from '@/lib/queries'
import {
  allowIndexing,
  defaultDescription,
  defaultShareImage,
  NO_INDEXING_ROBOTS,
  siteUrl,
} from '@/lib/seo'

import './styles.css'

/**
 * Render storefront pages on every request instead of at build time, so
 * products and text edited in the admin show up immediately.
 * (A later phase can switch to cached pages that are re-generated when the
 * admin saves, via `revalidatePath` in Payload `afterChange` hooks.)
 */
export const dynamic = 'force-dynamic'

/**
 * Store-wide <head> defaults for every storefront page.
 *
 * Pages refine these with `pageMetadata()` (src/lib/seo.ts), which also
 * returns complete `openGraph`/`twitter` objects: Next.js merges layout and
 * page metadata shallowly, so a page that sets `openGraph` replaces this one
 * entirely. The defaults below matter for pages that set no metadata of
 * their own (e.g. the 404 page) and for fields pages don't set
 * (`metadataBase`, the title template, `applicationName`).
 *
 * Deliberately NOT set here: `alternates.canonical`. Pages inherit layout
 * fields they don't override, so a canonical URL here would tell Google that
 * every page without its own is a duplicate of the home page.
 */
export async function generateMetadata(): Promise<Metadata> {
  const settings = await getSiteSettings()
  const description = defaultDescription(settings)
  const shareImage = defaultShareImage(settings)

  return {
    // Lets metadata URLs be written as paths ("/products/x"); Next.js turns
    // them into absolute URLs on the store's domain, which link previews need.
    metadataBase: new URL(`${siteUrl()}/`),
    // Pages set `title: 'About'`; the template turns it into "About · Store".
    // The home page sets no title and gets the plain store name (`default`).
    title: { default: settings.storeName, template: `%s · ${settings.storeName}` },
    description,
    // Name shown by browsers and phones when the site is saved to the home screen.
    applicationName: settings.storeName,
    // Link preview defaults (WhatsApp, iMessage, Facebook, Instagram, X).
    openGraph: {
      type: 'website',
      siteName: settings.storeName,
      locale: 'en_US',
      title: settings.storeName,
      description,
      images: [shareImage],
    },
    twitter: {
      card: 'summary_large_image',
      title: settings.storeName,
      description,
      images: [shareImage.url],
    },
    // Test/staging server (ALLOW_SEARCH_INDEXING=false): "noindex, nofollow"
    // on every page, in addition to the Disallow in robots.txt.
    ...(allowIndexing() ? {} : { robots: { ...NO_INDEXING_ROBOTS } }),
  }
}

/**
 * Layout shared by every storefront page: header, footer and the brand colour.
 * (The admin panel under /admin has its own layout in app/(payload).)
 */
export default async function StorefrontLayout({ children }: { children: ReactNode }) {
  // Both calls are wrapped in React `cache()`, so pages that call them again
  // during the same request don't hit the database twice.
  const [settings, categories] = await Promise.all([getSiteSettings(), getVisibleCategories()])

  // The accent colour from Site settings becomes a CSS variable that Tailwind's
  // `accent` colour reads (see styles.css). It is validated as #RRGGBB on save.
  const brandStyle = { '--brand-accent': settings.accentColor } as CSSProperties

  return (
    <html lang="en" style={brandStyle}>
      <body className="flex min-h-screen flex-col font-sans leading-relaxed antialiased">
        <a
          href="#main"
          className="sr-only focus:not-sr-only focus:absolute focus:top-2 focus:left-2 focus:bg-surface focus:p-2"
        >
          Skip to content
        </a>
        <SiteHeader settings={settings} categories={categories} />
        <main id="main" className="flex-1">
          {children}
        </main>
        <SiteFooter settings={settings} categories={categories} />
      </body>
    </html>
  )
}
