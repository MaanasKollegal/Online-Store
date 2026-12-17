import type { Metadata } from 'next'
import Image from 'next/image'
import Link from 'next/link'

import { ImagePlaceholder } from '@/components/ImagePlaceholder'
import { JsonLd } from '@/components/JsonLd'
import { ProductGrid } from '@/components/ProductGrid'
import { RichText } from '@/components/RichText'
import { asMedia, mediaUrl } from '@/lib/media'
import { getHomeProducts, getSiteSettings, getVisibleCategories } from '@/lib/queries'
import { pageMetadata } from '@/lib/seo'
import { organizationJsonLd, websiteJsonLd } from '@/lib/structuredData'
import { whatsappLink } from '@/lib/whatsapp'

/**
 * Home page metadata: no `title`, so the layout's default (the plain store
 * name) is used rather than "Home · Store". The description and link preview
 * image come from Site settings (SEO tab), and the canonical URL is the bare
 * domain, so links shared with tracking parameters (?fbclid=..., ?utm_...)
 * still count as the home page.
 */
export async function generateMetadata(): Promise<Metadata> {
  const settings = await getSiteSettings()
  return pageMetadata(settings, { path: '/' })
}

/** Home page: hero, collection cards, featured products, About strip. */
export default async function HomePage() {
  const [settings, categories, { products, isFallback }] = await Promise.all([
    getSiteSettings(),
    getVisibleCategories(),
    getHomeProducts(),
  ])
  const heroImage = asMedia(settings.heroImage)
  const whatsapp = whatsappLink(settings.whatsappNumber)

  return (
    <>
      {/*
        Structured data for Google: who the store is (name, logo, contact,
        Instagram, delivery area) and the site's name for search results.
        Only on the home page, as Google recommends. See src/lib/structuredData.ts.
      */}
      <JsonLd data={organizationJsonLd(settings)} />
      <JsonLd data={websiteJsonLd(settings)} />

      {/* ---------- Hero ---------- */}
      <section className="relative isolate border-b border-line py-16 sm:py-28">
        {heroImage ? (
          <>
            <Image
              src={mediaUrl(heroImage)}
              alt=""
              fill
              priority
              sizes="100vw"
              className="-z-20 object-cover"
            />
            <div className="absolute inset-0 -z-10 bg-black/45" />
          </>
        ) : (
          <div className="absolute inset-0 -z-10 bg-[radial-gradient(1200px_400px_at_10%_0%,color-mix(in_srgb,var(--color-accent)_14%,transparent),transparent)]" />
        )}
        <div className={`container-page max-w-3xl ${heroImage ? 'text-white' : ''}`}>
          {settings.tagline && (
            <p className={`eyebrow ${heroImage ? 'text-white' : ''}`}>{settings.tagline}</p>
          )}
          <h1 className="mb-4 text-4xl sm:text-5xl">{settings.heroHeading}</h1>
          {settings.heroText && (
            <p className={`mb-6 max-w-xl text-lg ${heroImage ? 'text-white' : 'text-muted'}`}>
              {settings.heroText}
            </p>
          )}
          {categories[0] && (
            <Link className="btn" href={`/shop/${categories[0].slug}`}>
              Shop {categories[0].title}
            </Link>
          )}
        </div>
      </section>

      {/* ---------- Collections ---------- */}
      {categories.length > 0 && (
        <section className="container-page py-12 sm:py-16" aria-labelledby="collections-heading">
          <h2 id="collections-heading" className="mb-6 text-2xl sm:text-3xl">
            Shop by collection
          </h2>
          <div className="grid gap-4 sm:gap-6 md:grid-cols-3">
            {categories.map((category) => {
              const cover = asMedia(category.image)
              return (
                <Link
                  key={category.id}
                  href={`/shop/${category.slug}`}
                  className="grid grid-cols-[120px_1fr] overflow-hidden rounded-[10px] bg-surface no-underline shadow-card md:grid-cols-1"
                >
                  <div className="relative min-h-[120px] md:aspect-[4/3]">
                    {cover ? (
                      <Image
                        src={mediaUrl(cover, 'card')}
                        alt=""
                        fill
                        sizes="(min-width: 768px) 33vw, 120px"
                        className="object-cover"
                      />
                    ) : (
                      <ImagePlaceholder label={category.title} />
                    )}
                  </div>
                  <div className="px-5 py-4">
                    <h3 className="mb-1 text-lg">{category.title}</h3>
                    {category.tagline && (
                      <p className="mb-1.5 text-[0.95rem] text-muted">{category.tagline}</p>
                    )}
                    <span className="text-[0.95rem] font-semibold text-accent">Browse →</span>
                  </div>
                </Link>
              )
            })}
          </div>
        </section>
      )}

      {/* ---------- Featured / new products ---------- */}
      {products.length > 0 && (
        <section className="container-page pb-16" aria-labelledby="featured-heading">
          <h2 id="featured-heading" className="mb-6 text-2xl sm:text-3xl">
            {isFallback ? 'New arrivals' : 'Featured'}
          </h2>
          <ProductGrid products={products} />
        </section>
      )}

      {/* ---------- About strip ---------- */}
      {settings.about && (
        <section className="border-t border-line bg-surface py-14">
          <div className="container-page max-w-3xl">
            <h2 className="mb-4 text-2xl sm:text-3xl">About us</h2>
            <RichText data={settings.about} className="mb-6" />
            {whatsapp && (
              <a
                className="btn btn-outline"
                href={whatsapp}
                target="_blank"
                rel="noopener noreferrer"
              >
                Message us on WhatsApp
              </a>
            )}
          </div>
        </section>
      )}
    </>
  )
}
