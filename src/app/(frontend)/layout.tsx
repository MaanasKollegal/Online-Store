import type { Metadata } from 'next'
import type { CSSProperties, ReactNode } from 'react'

import { SiteFooter } from '@/components/SiteFooter'
import { SiteHeader } from '@/components/SiteHeader'
import { cartCount } from '@/lib/cart/cart'
import { readCart } from '@/lib/cart/server'
import { getSiteSettings, getVisibleCategories } from '@/lib/queries'

import './styles.css'

/**
 * Render storefront pages on every request instead of at build time, so
 * products and text edited in the admin show up immediately.
 * (A later phase can switch to cached pages that are re-generated when the
 * admin saves, via `revalidatePath` in Payload `afterChange` hooks.)
 */
export const dynamic = 'force-dynamic'

/** <title>/<meta> defaults; pages override `title`, which fills the "%s" in the template. */
export async function generateMetadata(): Promise<Metadata> {
  const settings = await getSiteSettings()
  return {
    metadataBase: new URL(process.env.NEXT_PUBLIC_SERVER_URL || 'http://localhost:3000'),
    title: { default: settings.storeName, template: `%s · ${settings.storeName}` },
    description: settings.tagline ?? undefined,
  }
}

/**
 * Layout shared by every storefront page: header, footer and the brand colour.
 * (The admin panel under /admin has its own layout in app/(payload).)
 */
export default async function StorefrontLayout({ children }: { children: ReactNode }) {
  // The two queries are wrapped in React `cache()`, so pages that call them
  // again during the same request don't hit the database twice. `readCart()`
  // only reads the bag cookie (no database) for the header's item count.
  const [settings, categories, cart] = await Promise.all([
    getSiteSettings(),
    getVisibleCategories(),
    readCart(),
  ])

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
        <SiteHeader settings={settings} categories={categories} cartCount={cartCount(cart)} />
        <main id="main" className="flex-1">
          {children}
        </main>
        <SiteFooter settings={settings} categories={categories} />
      </body>
    </html>
  )
}
