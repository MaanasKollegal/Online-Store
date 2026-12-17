import Link from 'next/link'
import type { ReactNode } from 'react'

import type { Category, SiteSetting } from '@/payload-types'
import { pagePath } from '@/lib/pages'
import { getPublishedPages } from '@/lib/queries'
import { whatsappLink } from '@/lib/whatsapp'

/**
 * Site footer, on every storefront page.
 *
 *   ┌───────────────┬──────────────┬───────────────────┬─────────────────┐
 *   │ Store name    │ Shop         │ Help              │ Contact         │
 *   │ tagline       │ collections  │ Delivery, Returns │ email, WhatsApp │
 *   │               │              │ FAQ, Contact      │ Instagram, About│
 *   ├───────────────┴──────────────┴───────────────────┴─────────────────┤
 *   │ © 2026 Store name. Prices in USD.        Privacy policy · Terms    │
 *   └────────────────────────────────────────────────────────────────────┘
 *
 * Phones: one column. Small tablets (sm, 640px+): two. Desktops (lg, 1024px+): four.
 *
 * Where the links come from:
 *   - Shop: visible collections (passed in by the layout, which already loaded
 *     them for the header menu).
 *   - Help and the legal links: published Pages, by their "Show in footer"
 *     setting (Admin → Content → Pages → sidebar), in their "Sort order".
 *     Adding, renaming or unpublishing a page there updates the footer; no
 *     code change needed.
 *   - Contact: Site settings → "About & contact".
 *
 * This is an async Server Component that loads the pages itself, so the
 * layout doesn't need to know about them. `getPublishedPages` is cached per
 * request and selects only the few columns a link needs.
 */
export async function SiteFooter({
  settings,
  categories,
}: {
  settings: SiteSetting
  categories: Category[]
}) {
  const pages = await getPublishedPages()
  const helpPages = pages.filter((page) => page.footerColumn === 'help')
  const legalPages = pages.filter((page) => page.footerColumn === 'legal')
  const whatsapp = whatsappLink(settings.whatsappNumber)

  return (
    <footer className="border-t border-line bg-surface pt-10">
      <div className="container-page grid gap-8 sm:grid-cols-2 lg:grid-cols-[1.4fr_1fr_1fr_1fr]">
        <div>
          <p className="mb-1 font-display text-xl font-semibold">{settings.storeName}</p>
          {settings.tagline && <p className="text-muted">{settings.tagline}</p>}
        </div>

        {categories.length > 0 && (
          <FooterColumn id="footer-shop" title="Shop">
            {categories.map((category) => (
              <li key={category.id}>
                <Link href={`/shop/${category.slug}`}>{category.title}</Link>
              </li>
            ))}
          </FooterColumn>
        )}

        {/* Hidden until at least one page is published (e.g. before `npm run seed`). */}
        {helpPages.length > 0 && (
          <FooterColumn id="footer-help" title="Help">
            {helpPages.map((page) => (
              <li key={page.id}>
                <Link href={pagePath(page.slug)}>{page.title}</Link>
              </li>
            ))}
          </FooterColumn>
        )}

        <FooterColumn id="footer-contact" title="Contact">
          {settings.contactEmail && (
            <li>
              <a href={`mailto:${settings.contactEmail}`} className="break-all">
                {settings.contactEmail}
              </a>
            </li>
          )}
          {whatsapp && (
            <li>
              <a href={whatsapp} target="_blank" rel="noopener noreferrer">
                Chat on WhatsApp
              </a>
            </li>
          )}
          {settings.instagramUrl && (
            <li>
              <a href={settings.instagramUrl} target="_blank" rel="noopener noreferrer">
                Instagram
              </a>
            </li>
          )}
          <li>
            <Link href="/about">About us</Link>
          </li>
        </FooterColumn>
      </div>

      {/* Bottom bar: stacked on phones, one line from small tablets up. */}
      <div className="container-page mt-10 flex flex-col gap-3 border-t border-line py-5 text-sm text-muted sm:flex-row sm:items-center sm:justify-between">
        {/* "Prices in USD" is checked by tests/e2e/frontend.e2e.spec.ts. */}
        <p>
          © {new Date().getFullYear()} {settings.storeName}. Prices in USD.
        </p>
        {legalPages.length > 0 && (
          <ul aria-label="Legal" className="flex flex-wrap gap-x-5 gap-y-1">
            {legalPages.map((page) => (
              <li key={page.id}>
                <Link href={pagePath(page.slug)}>{page.title}</Link>
              </li>
            ))}
          </ul>
        )}
      </div>
    </footer>
  )
}

/**
 * A titled list of links. The title is a styled <p> rather than a heading on
 * purpose: footer headings would add "Shop", "Help" and "Contact" to every
 * page's heading outline (and clash with page headings of the same name).
 * `aria-labelledby` still names the list for screen readers ("Help, list, 4 items").
 */
function FooterColumn({ id, title, children }: { id: string; title: string; children: ReactNode }) {
  return (
    <div>
      <p id={id} className="mb-3 font-semibold">
        {title}
      </p>
      <ul aria-labelledby={id} className="space-y-2 text-muted [&_a]:no-underline">
        {children}
      </ul>
    </div>
  )
}
