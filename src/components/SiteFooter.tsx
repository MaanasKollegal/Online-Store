import Link from 'next/link'
import type { ReactNode } from 'react'

import type { Category, SiteSetting } from '@/payload-types'
import { whatsappLink } from '@/lib/whatsapp'

/** Footer: store name, collection links and contact details from Site settings. */
export function SiteFooter({
  settings,
  categories,
}: {
  settings: SiteSetting
  categories: Category[]
}) {
  const whatsapp = whatsappLink(settings.whatsappNumber)

  return (
    <footer className="border-t border-line bg-surface pt-10">
      <div className="container-page grid gap-6 md:grid-cols-[2fr_1fr_1fr]">
        <div>
          <p className="mb-1 font-display text-xl font-semibold">{settings.storeName}</p>
          {settings.tagline && <p className="text-muted">{settings.tagline}</p>}
        </div>
        <FooterColumn title="Shop">
          {categories.map((category) => (
            <li key={category.id}>
              <Link href={`/shop/${category.slug}`}>{category.title}</Link>
            </li>
          ))}
        </FooterColumn>
        <FooterColumn title="Contact">
          {settings.contactEmail && (
            <li>
              <a href={`mailto:${settings.contactEmail}`}>{settings.contactEmail}</a>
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
      <div className="container-page mt-8 border-t border-line py-4 text-sm text-muted">
        © {new Date().getFullYear()} {settings.storeName}. Prices in USD.
      </div>
    </footer>
  )
}

function FooterColumn({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div>
      <p className="mb-2 font-semibold">{title}</p>
      <ul className="space-y-1.5 text-muted [&_a]:no-underline">{children}</ul>
    </div>
  )
}
