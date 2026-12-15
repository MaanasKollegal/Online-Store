import type { Metadata } from 'next'
import Link from 'next/link'
import { notFound } from 'next/navigation'

import { Price } from '@/components/Price'
import { ProductGallery } from '@/components/ProductGallery'
import { ProductGrid } from '@/components/ProductGrid'
import { RichText } from '@/components/RichText'
import { StockStatus } from '@/components/StockStatus'
import type { Category, Media } from '@/payload-types'
import { stockStatus } from '@/lib/catalog'
import { asMedia, mediaUrl } from '@/lib/media'
import { getProductBySlug, getRelatedProducts, getSiteSettings } from '@/lib/queries'
import { whatsappLink } from '@/lib/whatsapp'

type Props = { params: Promise<{ slug: string }> }

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { slug } = await params
  const product = await getProductBySlug(slug)
  if (!product) return {}

  const image = asMedia(product.gallery?.[0]?.image)
  return {
    title: product.title,
    description: product.shortDescription ?? undefined,
    // Link previews (WhatsApp, iMessage, Instagram) show this photo.
    openGraph: image ? { images: [{ url: mediaUrl(image, 'large'), alt: image.alt }] } : undefined,
  }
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
  const images = (product.gallery ?? [])
    .map((item) => asMedia(item.image))
    .filter((m): m is Media => m !== null)
  const soldOut = stockStatus(product) === 'out'

  const productUrl = new URL(
    `/products/${product.slug}`,
    process.env.NEXT_PUBLIC_SERVER_URL || 'http://localhost:3000',
  )
  const whatsapp = whatsappLink(
    settings.whatsappNumber,
    `Hi! I'm interested in "${product.title}": ${productUrl}`,
  )

  return (
    <div className="container-page py-8 sm:py-12">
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
