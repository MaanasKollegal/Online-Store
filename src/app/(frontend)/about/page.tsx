import type { Metadata } from 'next'
import Link from 'next/link'

import { RichText } from '@/components/RichText'
import { getSiteSettings } from '@/lib/queries'
import { pageMetadata } from '@/lib/seo'
import { whatsappLink } from '@/lib/whatsapp'

/**
 * "About · Store" with the store description and share image from Site
 * settings, and /about as the canonical URL.
 */
export async function generateMetadata(): Promise<Metadata> {
  const settings = await getSiteSettings()
  return pageMetadata(settings, { title: 'About', path: '/about' })
}

/**
 * About & contact page. All text comes from Admin → Site settings →
 * "About & contact", so it can be edited without touching code.
 */
export default async function AboutPage() {
  const settings = await getSiteSettings()
  const whatsapp = whatsappLink(settings.whatsappNumber)

  return (
    <div className="container-page max-w-3xl py-10 sm:py-14">
      <h1 className="mb-6 text-3xl sm:text-4xl">About {settings.storeName}</h1>

      {settings.about ? (
        <RichText data={settings.about} />
      ) : (
        <p className="text-muted">Our story is coming soon.</p>
      )}

      {/*
        Always shown: the contact form at /contact is always available, even
        when no WhatsApp number, email or Instagram is set in Site settings.
      */}
      <section
        className="mt-10 rounded-[10px] bg-surface p-6 shadow-card"
        aria-labelledby="contact-heading"
      >
        <h2 id="contact-heading" className="mb-3 text-xl">
          Get in touch
        </h2>
        <ul className="space-y-2">
          <li>
            <Link href="/contact">Send us a message</Link>
          </li>
          {whatsapp && (
            <li>
              <a href={whatsapp} target="_blank" rel="noopener noreferrer">
                WhatsApp: +{settings.whatsappNumber}
              </a>
            </li>
          )}
          {settings.contactEmail && (
            <li>
              <a href={`mailto:${settings.contactEmail}`}>Email: {settings.contactEmail}</a>
            </li>
          )}
          {settings.instagramUrl && (
            <li>
              <a href={settings.instagramUrl} target="_blank" rel="noopener noreferrer">
                Instagram
              </a>
            </li>
          )}
        </ul>
      </section>
    </div>
  )
}
