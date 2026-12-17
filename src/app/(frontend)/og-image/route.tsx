import { ImageResponse } from 'next/og'

import { getSiteSettings, getVisibleCategories } from '@/lib/queries'
import {
  collectionsLine,
  DARK_TEXT_COLOR,
  readableTextColor,
  safeHexColor,
  shareCardText,
} from '@/lib/seo'

/**
 * GET /og-image: the generated link preview card (1200 × 630 PNG).
 *
 * When a link to the store is pasted into WhatsApp, iMessage, Instagram or
 * Facebook, their servers fetch the page, read its `og:image` tag and show
 * that picture. Pages with their own photo (products, collections with a
 * cover) use it. Everything else falls back to Site settings → "Link preview
 * image", then the home page hero photo, and finally this card, so a shared
 * link never shows up as a bare grey box (see `defaultShareImage()` in
 * src/lib/seo.ts, which points here via GENERATED_SHARE_IMAGE_PATH).
 *
 * The card is drawn from Site settings: store name, tagline, accent colour,
 * plus a "Clothing · Sauces · Jewelry" line from the visible collections. So
 * it follows edits in the admin with no image to design or upload.
 *
 * It is a plain route handler (not an `opengraph-image.tsx` file) because one
 * shared card is linked from many pages by an explicit URL, and because the
 * route sets its own Cache-Control header (below).
 *
 * How it is drawn: `ImageResponse` turns this JSX into a PNG with Satori.
 * Only a subset of CSS works (flexbox, no grid), and every element with more
 * than one child needs `display: 'flex'`.
 * Docs: node_modules/next/dist/docs/01-app/03-api-reference/04-functions/image-response.md
 * Supported CSS: https://github.com/vercel/satori#css
 *
 * Fonts: only the font bundled with Next.js (Geist Regular) is used. Loading
 * another font means bundling the file or fetching it from the network on
 * every cold start; one regular weight at large sizes looks clean enough.
 *
 * Lives in (frontend) next to the pages it serves; route handlers don't
 * render the layout, so the group only organises the files. The static
 * segment `og-image` wins over the catch-all `[...unknown]` page, and
 * "og-image" is a reserved page slug (src/lib/pages.ts).
 */

/**
 * Read the database on every request. GET route handlers are not cached by
 * default in Next.js 16, but saying so explicitly guarantees the card is
 * never frozen at build time.
 */
export const dynamic = 'force-dynamic'

/**
 * How long browsers and CDNs may reuse the image: one hour.
 *
 * Why set it at all: in production, Next.js's ImageResponse sends
 * "public, max-age=0, must-revalidate" (verified in
 * node_modules/next/dist/server/og/image-response.js), which makes every view
 * of a preview re-render the PNG (~100 ms of CPU). The underlying @vercel/og
 * library would instead send "immutable, max-age=31536000" (a year), and an
 * image cached for a year would ignore new settings. One hour is the middle
 * ground: cheap to serve, and a new store name or colour shows within an hour.
 *
 * Note that WhatsApp and Facebook also keep their own copy of a link preview
 * for days or weeks regardless of this header; Facebook's Sharing Debugger
 * (https://developers.facebook.com/tools/debug/) can force a refresh.
 */
const CACHE_CONTROL = 'public, max-age=3600'

const WIDTH = 1200
const HEIGHT = 630

/**
 * Font size for the store name, shrinking as the name gets longer so it fits
 * on one or two lines (the card is 1200px wide minus the padding).
 */
const nameFontSize = (name: string): number => {
  const length = Array.from(name).length
  if (length <= 12) return 128
  if (length <= 20) return 104
  if (length <= 30) return 84
  return 68
}

export async function GET() {
  const [settings, categories] = await Promise.all([
    getSiteSettings(),
    // The collections line is a nice extra: if this query fails, draw the card without it.
    getVisibleCategories().catch(() => []),
  ])

  const background = safeHexColor(settings.accentColor)
  const text = readableTextColor(background)
  // A faint frame in the text colour: visible on any accent without competing with the name.
  const frame = text === DARK_TEXT_COLOR ? 'rgba(31, 27, 22, 0.28)' : 'rgba(255, 255, 255, 0.38)'

  const storeName = shareCardText(settings.storeName, 48) || 'Online store'
  const tagline = shareCardText(settings.tagline, 90)
  const collections = shareCardText(collectionsLine(categories.map((c) => c.title)), 70)

  return new ImageResponse(
    <div
      style={{
        display: 'flex',
        width: '100%',
        height: '100%',
        padding: 36,
        backgroundColor: background,
        color: text,
      }}
    >
      {/*
          Everything is centred: WhatsApp often shows the preview as a small
          square thumbnail cropped from the middle of the image, so the
          centre is the part that is always visible.
        */}
      <div
        style={{
          display: 'flex',
          flexDirection: 'column',
          alignItems: 'center',
          justifyContent: 'center',
          flex: 1,
          padding: '40px 72px',
          border: `2px solid ${frame}`,
          borderRadius: 28,
          textAlign: 'center',
        }}
      >
        <div
          style={{
            fontSize: nameFontSize(storeName),
            lineHeight: 1.05,
            letterSpacing: '-0.02em',
          }}
        >
          {storeName}
        </div>
        {tagline && (
          <div style={{ marginTop: 28, fontSize: 40, lineHeight: 1.3, opacity: 0.9 }}>
            {tagline}
          </div>
        )}
        {collections && (
          <div
            style={{
              marginTop: 52,
              fontSize: 28,
              letterSpacing: '0.12em',
              textTransform: 'uppercase',
              opacity: 0.8,
            }}
          >
            {collections}
          </div>
        )}
      </div>
    </div>,
    {
      width: WIDTH,
      height: HEIGHT,
      headers: { 'Cache-Control': CACHE_CONTROL },
    },
  )
}
