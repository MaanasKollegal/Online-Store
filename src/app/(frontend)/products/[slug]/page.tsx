import type { Metadata } from 'next'
import Link from 'next/link'
import { notFound } from 'next/navigation'

import { JsonLd } from '@/components/JsonLd'
import { Price } from '@/components/Price'
import { ProductGallery } from '@/components/ProductGallery'
import { ProductGrid } from '@/components/ProductGrid'
import { RichText } from '@/components/RichText'
import { StockStatus } from '@/components/StockStatus'
import type { Category } from '@/payload-types'
import { stockStatus } from '@/lib/catalog'
import { formatPrice } from '@/lib/money'
import { getProductBySlug, getRelatedProducts, getSiteSettings } from '@/lib/queries'
import { absoluteUrl, galleryImages, mediaShareImage, pageMetadata } from '@/lib/seo'
import { breadcrumbJsonLd, productJsonLd } from '@/lib/structuredData'
import { whatsappLink } from '@/lib/whatsapp'

type Props = { params: Promise<{ slug: string }> }

/**
 * Title, description and link preview for a product.
 *
 * This is what people see when the owner pastes a product link into WhatsApp:
 * the first gallery photo, the product name and "$24.00 · short description".
 * The price leads the description because it is the first thing a buyer asks.
 *
 * Both functions call getProductBySlug(slug) and getSiteSettings(); React
 * `cache()` makes the page reuse these results instead of querying twice.
 */
export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { slug } = await params
  const [product, settings] = await Promise.all([getProductBySlug(slug), getSiteSettings()])
  // Unknown or hidden product: the page itself calls notFound(), which
  // renders the 404 page (with the layout's default metadata).
  if (!product) return {}

  const description =
    [formatPrice(product.priceInUSD), product.shortDescription].filter(Boolean).join(' · ') ||
    undefined

  return pageMetadata(settings, {
    title: product.title,
    description,
    path: `/products/${product.slug}`,
    // Up to 4 photos: WhatsApp and iMessage show the first; Facebook lets the
    // sharer pick one. More would only bloat the <head>. With no photos,
    // pageMetadata falls back to the store-wide share image.
    images: galleryImages(product)
      .slice(0, 4)
      .flatMap((media) => mediaShareImage(media) ?? []),
  })
}

/**
 * Product detail page (/products/<slug>): photos, price, stock, description,
 * a WhatsApp "ask about this" link and other products from the same collection.
 *
 * Drafts, unpublished products and products in hidden collections 404, because
 * getProductBySlug applies the storefront visibility rule.
 */
export default async function ProductPage({ params }: Props) {
  const { slug } = await params
  const [product, settings] = await Promise.all([getProductBySlug(slug), getSiteSettings()])
  if (!product) notFound()

  const related = await getRelatedProducts(product)

  // depth: 1 populated these relationships; the type guards narrow away the
  // "just an ID" case for TypeScript.
  const category = typeof product.category === 'object' ? (product.category as Category) : null
  const images = galleryImages(product)
  const soldOut = stockStatus(product) === 'out'

  const productUrl = absoluteUrl(`/products/${product.slug}`)
  const whatsapp = whatsappLink(
    settings.whatsappNumber,
    `Hi! I'm interested in "${product.title}": ${productUrl}`,
  )

  return (
    <div className="container-page py-8 sm:py-12">
      {/*
        Structured data for Google (invisible to shoppers): price, currency,
        stock and photos for rich results, plus the same breadcrumb trail as
        the <nav> below. Built in src/lib/structuredData.ts.
      */}
      <JsonLd data={productJsonLd(product, settings)} />
      <JsonLd
        data={breadcrumbJsonLd([
          { name: 'Home', path: '/' },
          ...(category ? [{ name: category.title, path: `/shop/${category.slug}` }] : []),
          { name: product.title, path: `/products/${product.slug}` },
        ])}
      />
      <nav aria-label="Breadcrumb" className="mb-6 text-sm text-muted">
        <Link href="/">Home</Link>
        {category && (
          <>
            {' '}
            <span aria-hidden="true">/</span>{' '}
            <Link href={`/shop/${category.slug}`}>{category.title}</Link>
          </>
        )}{' '}
        <span aria-hidden="true">/</span> <span>{product.title}</span>
      </nav>

      <div className="grid gap-8 lg:grid-cols-2 lg:gap-14">
        <ProductGallery images={images} title={product.title} />

        <div>
          {category && <p className="eyebrow">{category.title}</p>}
          <h1 className="mb-3 text-3xl sm:text-4xl">{product.title}</h1>
          <Price product={product} size="lg" className="mb-2" />
          <StockStatus product={product} />

          {product.shortDescription && (
            <p className="mt-5 text-lg text-muted">{product.shortDescription}</p>
          )}

          <div className="mt-6 flex flex-wrap gap-3">
            {/*
              Phase 2 replaces this with a working "Add to cart" button (a Client
              Component using the ecommerce plugin's cart hooks). It is shown,
              disabled, so the page layout is final.
            */}
            <button
              type="button"
              className="btn"
              disabled
              title="The cart arrives in the next phase"
            >
              {soldOut ? 'Sold out' : 'Add to cart (coming soon)'}
            </button>
            {whatsapp && (
              <a
                className="btn btn-outline"
                href={whatsapp}
                target="_blank"
                rel="noopener noreferrer"
              >
                Ask on WhatsApp
              </a>
            )}
          </div>

          {product.description && (
            <section className="mt-10 border-t border-line pt-6" aria-labelledby="details-heading">
              <h2 id="details-heading" className="mb-3 text-xl">
                Details
              </h2>
              <RichText data={product.description} />
            </section>
          )}
        </div>
      </div>

      {related.length > 0 && (
        <section className="mt-16 border-t border-line pt-10" aria-labelledby="related-heading">
          <h2 id="related-heading" className="mb-6 text-2xl">
            You may also like
          </h2>
          <ProductGrid products={related} />
        </section>
      )}
    </div>
  )
}
