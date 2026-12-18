import Image from 'next/image'
import Link from 'next/link'

import { ImagePlaceholder } from '@/components/ImagePlaceholder'
import { ProductGrid } from '@/components/ProductGrid'
import { RichText } from '@/components/RichText'
import { sellingPrice, stockStatus } from '@/lib/catalog'
import { cn } from '@/lib/cn'
import { asMedia, mediaUrl } from '@/lib/media'
import { getHomeProducts, getSiteSettings, getVisibleCategories } from '@/lib/queries'
import { whatsappLink } from '@/lib/whatsapp'

/** Home page: hero, collection cards, featured products, About strip. */
export default async function HomePage() {
  const [settings, categories, { products, isFallback }] = await Promise.all([
    getSiteSettings(),
    getVisibleCategories(),
    getHomeProducts(),
  ])
  const heroImage = asMedia(settings.heroImage)
  const whatsapp = whatsappLink(settings.whatsappNumber)
  // Use the already-visible catalog when the owner hasn't provided a banner.
  // Only promote products with a photo that shoppers can buy.
  const previews = heroImage
    ? []
    : products
        .flatMap((product) => {
          const photo = asMedia(product.gallery?.[0]?.image)
          if (!photo || sellingPrice(product) === null || stockStatus(product) === 'out') return []
          return [{ title: product.title, slug: product.slug, src: mediaUrl(photo, 'card') }]
        })
        .filter((item) => item.src)
        .slice(0, 3)

  return (
    <>
      {/* ---------- Hero ---------- */}
      <section className="relative isolate border-b border-line">
        {heroImage ? (
          <>
            <Image
              src={mediaUrl(heroImage)}
              alt=""
              fill
              fetchPriority="high"
              loading="eager"
              sizes="100vw"
              className="-z-20 object-cover"
            />
            <div className="absolute inset-0 -z-10 bg-black/60" />
          </>
        ) : (
          <div className="absolute inset-0 -z-10 bg-[radial-gradient(1200px_400px_at_10%_0%,color-mix(in_srgb,var(--color-accent)_14%,transparent),transparent)]" />
        )}
        <div
          className={cn(
            'container-page py-9 sm:py-16',
            previews.length
              ? 'grid items-center gap-8 lg:grid-cols-2 lg:gap-12 lg:py-20'
              : 'max-w-3xl sm:py-24',
            heroImage && 'text-white',
          )}
        >
          <div className="min-w-0 [overflow-wrap:anywhere]">
            {settings.tagline && (
              <p className={`eyebrow ${heroImage ? 'text-white' : ''}`}>{settings.tagline}</p>
            )}
            <h1 className="mb-4 text-4xl leading-[1.08] tracking-tight text-balance sm:text-5xl xl:text-[3.5rem]">
              {settings.heroHeading}
            </h1>
            {settings.heroText && (
              <p className={`mb-6 max-w-xl text-lg ${heroImage ? 'text-white' : 'text-muted'}`}>
                {settings.heroText}
              </p>
            )}
            {categories[0] && (
              <Link
                className="btn"
                href={
                  categories.length > 1 ? '#collections-heading' : `/shop/${categories[0].slug}`
                }
              >
                {categories.length > 1 ? 'Shop collections' : `Shop ${categories[0].title}`}
                <span aria-hidden>{categories.length > 1 ? '↓' : '→'}</span>
              </Link>
            )}
          </div>
          {previews.length > 0 && (
            <div className="flex w-full max-w-xl justify-center gap-2.5 justify-self-center sm:gap-4">
              {previews.map((product, index) => (
                <Link
                  key={product.slug}
                  href={`/products/${product.slug}`}
                  aria-label={`View ${product.title}`}
                  className={cn(
                    'group relative aspect-[2/3] min-w-0 flex-1 self-start overflow-hidden rounded-t-[999px] rounded-b-xl bg-placeholder shadow-card ring-1 ring-ink/5',
                    previews.length === 3 && index !== 1 && 'mt-[9%]',
                    previews.length < 3 && 'aspect-[4/5] max-w-[54%]',
                  )}
                >
                  <Image
                    src={product.src}
                    alt=""
                    fill
                    loading="eager"
                    sizes={
                      previews.length === 3
                        ? '(min-width: 640px) 180px, 31vw'
                        : '(min-width: 640px) 310px, 50vw'
                    }
                    className="object-cover motion-safe:transition-transform motion-safe:duration-500 motion-safe:group-hover:scale-105"
                  />
                  <span
                    aria-hidden
                    className="absolute right-2 bottom-2 grid size-7 place-items-center rounded-full bg-surface/95 text-ink shadow-sm group-hover:bg-accent group-hover:text-white sm:size-9"
                  >
                    <svg
                      viewBox="0 0 24 24"
                      width="17"
                      height="17"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="1.8"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                    >
                      <path d="M5 19 19 5M6 5h13v13" />
                    </svg>
                  </span>
                </Link>
              ))}
            </div>
          )}
        </div>
      </section>

      {/* ---------- Collections ---------- */}
      {categories.length > 0 && (
        <section className="container-page py-12 sm:py-16" aria-labelledby="collections-heading">
          <h2
            id="collections-heading"
            tabIndex={-1}
            className="mb-6 scroll-mt-5 text-2xl sm:text-3xl"
          >
            Shop by collection
          </h2>
          <div className="grid gap-4 sm:gap-6 md:grid-cols-3">
            {categories.map((category) => {
              const cover = asMedia(category.image)
              return (
                <Link
                  key={category.id}
                  href={`/shop/${category.slug}`}
                  className="group grid grid-cols-[min(32%,120px)_minmax(0,1fr)] overflow-hidden rounded-[10px] bg-surface no-underline shadow-card [overflow-wrap:anywhere] md:grid-cols-1"
                >
                  <div className="relative min-h-[120px] md:aspect-[4/3]">
                    {cover ? (
                      <Image
                        src={mediaUrl(cover, 'card')}
                        alt=""
                        fill
                        sizes="(min-width: 768px) 33vw, 120px"
                        className="object-cover motion-safe:transition-transform motion-safe:duration-500 motion-safe:group-hover:scale-105"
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
