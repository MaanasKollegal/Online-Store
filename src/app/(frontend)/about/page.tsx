import type { Metadata } from 'next'

import { RichText } from '@/components/RichText'
import { getSiteSettings } from '@/lib/queries'
import { whatsappLink } from '@/lib/whatsapp'

export const metadata: Metadata = { title: 'About' }

/**
 * About & contact page. All text comes from Admin → Site settings →
 * "About & contact", so it can be edited without touching code.
 */
export default async function AboutPage() {
  const settings = await getSiteSettings()
  const whatsapp = whatsappLink(settings.whatsappNumber)
  const hasContact = Boolean(whatsapp || settings.contactEmail || settings.instagramUrl)

  return (
    <div className="container-page max-w-3xl py-10 sm:py-14">
      <h1 className="mb-6 text-3xl sm:text-4xl">About {settings.storeName}</h1>

      {settings.about ? (
        <RichText data={settings.about} />
      ) : (
        <p className="text-muted">Our story is coming soon.</p>
      )}

      {hasContact && (
        <section
          className="mt-10 rounded-[10px] bg-surface p-6 shadow-card"
          aria-labelledby="contact-heading"
        >
          <h2 id="contact-heading" className="mb-3 text-xl">
            Get in touch
          </h2>
          <ul className="space-y-2">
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
      )}
    </div>
  )
}
