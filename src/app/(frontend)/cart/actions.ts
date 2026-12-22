'use server'

/**
 * Server Actions for the shopping bag.
 *
 * A Server Action is an async function that runs on the server but can be
 * passed straight to a <form action={...}>. Next.js turns the form submit into
 * a POST request that calls the function with the form's fields as FormData.
 * That gives us two modes for free:
 *
 *   - Without JavaScript: the browser posts the form like any HTML form, the
 *     action runs, and the page is re-rendered in the response.
 *   - With JavaScript: React intercepts the submit, calls the action in the
 *     background, and swaps in the re-rendered page without a full reload.
 *
 * Changing a cookie inside an action makes Next.js re-render the current page
 * (layout included) in the same response, so the header's bag count and the
 * bag page update without any extra code.
 *
 * SECURITY: an action is a public POST endpoint; anyone can call it with any
 * form data. So every action re-checks the input against the database:
 * the product must exist and be visible to shoppers, and quantities are capped
 * at the stock level and the per-item limit from Checkout settings. The cookie
 * only ever holds product IDs and quantities; prices are looked up again on
 * every page (src/lib/cart/pricing.ts), so nothing here can change a price.
 *
 * Docs: node_modules/next/dist/docs/01-app/02-guides/server-actions.md
 */
import { refresh } from 'next/cache'

import { addToCart as addLine, removeFromCart as removeLine, setQuantity } from '@/lib/cart/cart'
import { loadCartProducts, loadPricedCart } from '@/lib/cart/load'
import { readCart, writeCart } from '@/lib/cart/server'
import { sellingPrice } from '@/lib/catalog'
import { getCheckoutSettings, getPayloadClient } from '@/lib/queries'
import type { Product } from '@/payload-types'

/**
 * What the "Add to bag" form shows after a submit (React's `useActionState`
 * keeps it between renders).
 *
 * - `idle`:  nothing submitted yet
 * - `added`: success; `message` says what was added
 * - `error`: nothing changed; `message` says why (sold out, limit reached...)
 */
export type AddToCartState = {
  status: 'idle' | 'added' | 'error'
  message: string
}

/**
 * Read a positive whole number from a form field, or null.
 * Form values are always strings (or files), so "3" → 3, while "", "abc",
 * "-1", "2.5" and missing fields all give null.
 */
const positiveInt = (value: FormDataEntryValue | null): number | null => {
  if (typeof value !== 'string' || !/^\d{1,12}$/.test(value.trim())) return null
  const number = Number(value)
  return Number.isSafeInteger(number) && number > 0 ? number : null
}

/** Like `positiveInt`, but also accepts 0 (used for "set quantity to 0 = remove"). */
const nonNegativeInt = (value: FormDataEntryValue | null): number | null =>
  value === '0' ? 0 : positiveInt(value)

/**
 * Look up one product the way a shopper may see it (published, in a visible
 * collection) and work out the most of it one order may contain right now.
 */
async function shopperProduct(
  productId: number,
): Promise<{ product: Product; maxQuantity: number } | null> {
  const [payload, settings] = await Promise.all([getPayloadClient(), getCheckoutSettings()])
  const [product] = await loadCartProducts(payload, [productId])
  if (!product || sellingPrice(product) === null) return null
  // Same rule as priceCart(): never more than the stock or the owner's cap.
  const stock = Math.max(0, product.inventory ?? 0)
  return { product, maxQuantity: Math.min(stock, settings.maxQuantityPerItem ?? 10) }
}

// -----------------------------------------------------------------------------
// Add to bag (product page)
// -----------------------------------------------------------------------------

/**
 * Add a product to the bag.
 *
 * Signature `(previousState, formData)` because the form uses React's
 * `useActionState`, which passes the last returned state as the first argument.
 *
 * Form fields: `productId` (required), `quantity` (optional, default 1).
 */
export async function addToCart(
  _previous: AddToCartState,
  formData: FormData,
): Promise<AddToCartState> {
  const productId = positiveInt(formData.get('productId'))
  const quantity = positiveInt(formData.get('quantity')) ?? 1
  if (!productId) return { status: 'error', message: 'Sorry, we could not add that item.' }

  const found = await shopperProduct(productId)
  if (!found) {
    // Replace a stale price and purchase controls even though no cookie changed.
    refresh()
    return { status: 'error', message: 'Sorry, this item is no longer available.' }
  }
  const { product, maxQuantity } = found
  if (maxQuantity === 0) return { status: 'error', message: 'Sorry, this item is sold out.' }

  const lines = await readCart()
  const before = lines.find((line) => line.productId === productId)?.quantity ?? 0
  if (before >= maxQuantity) {
    return {
      status: 'error',
      message: `You already have ${before} in your bag, the most we can sell in one order.`,
    }
  }

  // addLine caps the line at maxQuantity, so asking for 5 when 3 are left adds 3.
  const next = addLine(lines, productId, quantity, maxQuantity)
  const after = next.find((line) => line.productId === productId)?.quantity ?? before
  if (after === before) {
    // Only happens when the bag already holds the maximum number of different
    // products (MAX_CART_LINES); see src/lib/cart/cart.ts.
    return {
      status: 'error',
      message: 'Your bag is full. Please check out or remove something first.',
    }
  }
  await writeCart(next)

  const added = after - before
  const limited = added < quantity
  return {
    status: 'added',
    message: limited
      ? `Added ${added} × ${product.title} to your bag (the most available).`
      : `Added ${added} × ${product.title} to your bag.`,
  }
}

// -----------------------------------------------------------------------------
// Bag page controls
// -----------------------------------------------------------------------------

/**
 * Set a bag line's quantity (the − / + buttons on the bag page).
 *
 * Form fields: `productId`, `quantity` (0 removes the line). Used directly as
 * `<form action={updateCartQuantity}>` in a Server Component, so it takes just
 * FormData and returns nothing: the cookie change re-renders the page.
 */
export async function updateCartQuantity(formData: FormData): Promise<void> {
  const productId = positiveInt(formData.get('productId'))
  const quantity = nonNegativeInt(formData.get('quantity'))
  if (!productId || quantity === null) return

  const lines = await readCart()
  if (!lines.some((line) => line.productId === productId)) return

  const found = await shopperProduct(productId)
  // Gone from the shop (or sold out): there is nothing valid to set, so drop it.
  if (!found || found.maxQuantity === 0) {
    await writeCart(removeLine(lines, productId))
    return
  }
  await writeCart(setQuantity(lines, productId, quantity, found.maxQuantity))
}

/** Remove one product from the bag. Form field: `productId`. */
export async function removeFromCart(formData: FormData): Promise<void> {
  const productId = positiveInt(formData.get('productId'))
  if (!productId) return
  const lines = await readCart()
  await writeCart(removeLine(lines, productId))
}

/**
 * "Update my bag": accept every change the shop reported (sold-out or
 * unavailable items removed, quantities lowered to what's in stock), so the
 * bag matches what can actually be bought and checkout is unlocked.
 */
export async function acceptCartChanges(): Promise<void> {
  const [lines, payload, settings] = await Promise.all([
    readCart(),
    getPayloadClient(),
    getCheckoutSettings(),
  ])
  const priced = await loadPricedCart(payload, lines, {
    maxQuantityPerItem: settings.maxQuantityPerItem ?? 10,
  })
  await writeCart(
    priced.lines
      .filter((line) => line.quantity > 0)
      .map((line) => ({ productId: line.productId, quantity: line.quantity })),
  )
}
