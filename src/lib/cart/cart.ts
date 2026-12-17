/**
 * The shopping bag ("cart" in code), as plain data.
 *
 * The cart is stored in a cookie, not the database:
 *
 *   - browsing and adding to the bag never write to the database;
 *   - the server can read it while rendering, so the bag page, the header
 *     count and the checkout are server-rendered and work without JavaScript;
 *   - it only holds product IDs and quantities. Names, prices and stock are
 *     always looked up fresh (src/lib/cart/pricing.ts), so editing the cookie
 *     by hand can't change a price.
 *
 * Cookie format: "<productId>*<quantity>" pairs joined by ".", e.g.
 * "12*2.15*1" = two of product 12 and one of product 15. These characters
 * survive cookie encoding unchanged, so the value is readable in the browser's
 * dev tools.
 *
 * Every function here is pure and returns a NEW array (never mutates its
 * input), which keeps them trivially testable (tests/int/cart.int.spec.ts).
 */

export type CartLine = {
  productId: number
  quantity: number
}

export const CART_COOKIE = 'cart'

/** Keep the cookie for 30 days after the last change. */
export const CART_COOKIE_MAX_AGE = 60 * 60 * 24 * 30

/**
 * Hard limits that keep the cookie small (browsers cap cookies at ~4 KB) and
 * stop absurd values. The store-wide per-item limit the owner sets in
 * Checkout settings (default 10) is applied on top, when the cart is priced.
 */
export const MAX_CART_LINES = 50
export const MAX_LINE_QUANTITY = 99

const clampQuantity = (quantity: number, max = MAX_LINE_QUANTITY): number =>
  Math.min(Math.max(Math.trunc(quantity), 0), Math.min(max, MAX_LINE_QUANTITY))

const isPositiveInt = (value: number): boolean => Number.isSafeInteger(value) && value > 0

/**
 * Parse the cookie value. Never throws: anything malformed is skipped, so a
 * corrupted cookie means a (partly) empty bag rather than a broken page.
 * Duplicate products are merged.
 */
export const parseCart = (raw: string | null | undefined): CartLine[] => {
  if (!raw) return []
  let lines: CartLine[] = []
  for (const pair of raw.split('.')) {
    const match = /^(\d{1,12})\*(\d{1,3})$/.exec(pair)
    if (!match) continue
    const productId = Number(match[1])
    const quantity = Number(match[2])
    if (!isPositiveInt(productId) || !isPositiveInt(quantity)) continue
    lines = addToCart(lines, productId, quantity)
  }
  return lines
}

/** Inverse of `parseCart`. */
export const serializeCart = (lines: CartLine[]): string =>
  lines.map(({ productId, quantity }) => `${productId}*${quantity}`).join('.')

/**
 * Add `quantity` of a product (merging with an existing line).
 * `max` caps the line's total quantity, e.g. at the stock level.
 * New products go to the end, like a real bag. Adding beyond MAX_CART_LINES
 * different products is ignored.
 */
export const addToCart = (
  lines: CartLine[],
  productId: number,
  quantity = 1,
  max = MAX_LINE_QUANTITY,
): CartLine[] => {
  if (!isPositiveInt(productId) || !(quantity > 0)) return lines
  const existing = lines.find((line) => line.productId === productId)
  if (existing) {
    return lines.map((line) =>
      line.productId === productId
        ? { productId, quantity: clampQuantity(line.quantity + quantity, max) || line.quantity }
        : line,
    )
  }
  if (lines.length >= MAX_CART_LINES) return lines
  const clamped = clampQuantity(quantity, max)
  return clamped > 0 ? [...lines, { productId, quantity: clamped }] : lines
}

/** Set a line's quantity exactly. 0 (or less) removes it. */
export const setQuantity = (
  lines: CartLine[],
  productId: number,
  quantity: number,
  max = MAX_LINE_QUANTITY,
): CartLine[] => {
  const clamped = clampQuantity(quantity, max)
  if (clamped <= 0) return removeFromCart(lines, productId)
  return lines.map((line) =>
    line.productId === productId ? { productId, quantity: clamped } : line,
  )
}

export const removeFromCart = (lines: CartLine[], productId: number): CartLine[] =>
  lines.filter((line) => line.productId !== productId)

/** Total number of items, e.g. for the header badge (2 shirts + 1 sauce = 3). */
export const cartCount = (lines: CartLine[]): number =>
  lines.reduce((sum, line) => sum + line.quantity, 0)
