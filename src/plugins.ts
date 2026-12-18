/**
 * Payload plugins used by the store.
 *
 * Kept in its own file so payload.config.ts stays short and so each phase's
 * changes to the commerce setup are easy to see in one diff.
 */
import { ecommercePlugin, USD } from '@payloadcms/plugin-ecommerce'
import type { CollectionOverride } from '@payloadcms/plugin-ecommerce/types'
import type { Plugin } from 'payload'

import { adminOnlyFieldAccess, adminOrPublishedStatus, isAdmin, isDocumentOwner } from '@/access'
import { OrdersCollection } from '@/collections/Orders'
import { ProductsCollection } from '@/collections/Products'
import { usAddressFields } from '@/lib/addressFields'

/** Keep a plugin collection out of the admin menu (its API still exists, with the plugin's access rules). */
const hiddenUntilLaterPhase: CollectionOverride = ({ defaultCollection }) => ({
  ...defaultCollection,
  admin: { ...defaultCollection.admin, hidden: true },
})

/**
 * Hide an UNUSED plugin collection and close its API to everyone but admins.
 *
 * SECURITY. The store never uses the plugin's `carts` (the bag is a cookie,
 * src/lib/cart) or `addresses` (guest checkout copies the address into the
 * order). But the collections still exist (see the note below), and the
 * plugin's default rules leave them writable from the outside:
 *
 *   carts      create: anyone, even logged out (`allowGuestCarts` defaults to
 *              true), so `POST /api/carts` let a script fill the database
 *              with junk rows. The cart's computed `subtotal` also revealed
 *              the price of unpublished (draft) products.
 *   addresses  create: any logged-in user.
 *
 * Admin-only for every operation removes that surface. The plugin's own cart
 * endpoints (/api/carts/:id/add-item, ...) run with `overrideAccess: false`,
 * so they are closed by the same rules. If customer accounts or plugin carts
 * are ever used, replace this with rules that fit that feature.
 * Tests: tests/int/checkout-security.int.spec.ts ("unused plugin collections").
 */
const lockedUnused: CollectionOverride = ({ defaultCollection }) => ({
  ...defaultCollection,
  admin: { ...defaultCollection.admin, hidden: true },
  access: {
    ...defaultCollection.access,
    create: isAdmin,
    read: isAdmin,
    update: isAdmin,
    delete: isAdmin,
  },
})

export const plugins: Plugin[] = [
  /**
   * Official ecommerce plugin: https://payloadcms.com/docs/ecommerce/overview
   *
   * What the store uses from it, by phase:
   *
   *   products      Phase 1: USD prices (in cents) and inventory.
   *   orders        Phase 2: shown in the admin and extended with order
   *                 numbers, contact details, delivery and status tracking
   *                 (src/collections/Orders). Created by our own checkout
   *                 (src/lib/orders/placeOrder.ts), not the plugin's payment
   *                 endpoints, because those charge the cart subtotal only and
   *                 know nothing about delivery fees.
   *   addresses     Phase 2: only its address *fields* (US format, below),
   *                 which the plugin copies into each order's
   *                 `shippingAddress`. The collection itself stores saved
   *                 addresses for customer accounts, which guest checkout
   *                 doesn't have, so it stays hidden and admin-only.
   *   carts         Not used: the cart lives in a cookie (src/lib/cart), so
   *                 browsing never writes to the database. Hidden,
   *                 guest carts off, admin-only API (`lockedUnused`).
   *   payments,     Not used. Phase 3 card payments go through our own
   *   transactions  Stripe Checkout code (src/lib/payments/stripe) instead
   *                 of the plugin's Stripe adapter, because the adapter
   *                 charges the cart subtotal and we need to charge the
   *                 order total (items + delivery fee + tax). Stripe is
   *                 the record of each charge; the order keeps the
   *                 Checkout Session and PaymentIntent ids. Hidden.
   *   variants      Later, if products need sizes with separate stock.
   *
   * Carts, addresses and transactions can't be switched off: the plugin's
   * type generator always references them (setting them to `false` makes
   * `payload generate:types` fail with a missing $ref). So they exist in the
   * database but are hidden from the admin menu (and carts/addresses are
   * closed to non-admins: see `lockedUnused`).
   */
  ecommercePlugin({
    access: {
      adminOnlyFieldAccess,
      adminOrPublishedStatus,
      isAdmin,
      isDocumentOwner,
    },
    customers: { slug: 'users' },
    currencies: {
      defaultCurrency: 'USD',
      supportedCurrencies: [USD],
    },
    products: {
      productsCollectionOverride: ProductsCollection,
      variants: false,
    },
    inventory: true,
    // Guest carts off + admin-only access: see `lockedUnused` above.
    carts: { allowGuestCarts: false, cartsCollectionOverride: lockedUnused },
    orders: { ordersCollectionOverride: OrdersCollection },
    addresses: {
      // US-only address fields, used in orders' shippingAddress.
      addressFields: usAddressFields,
      supportedCountries: [{ label: 'United States', value: 'US' }],
      addressesCollectionOverride: lockedUnused,
    },
    transactions: { transactionsCollectionOverride: hiddenUntilLaterPhase },
  }),
]
