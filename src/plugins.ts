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
   *                 doesn't have, so it stays hidden.
   *   carts         Not used: the cart lives in a cookie (src/lib/cart), so
   *                 browsing never writes to the database. Hidden.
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
   * database but are hidden from the admin menu.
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
    carts: { cartsCollectionOverride: hiddenUntilLaterPhase },
    orders: { ordersCollectionOverride: OrdersCollection },
    addresses: {
      // US-only address fields, used in orders' shippingAddress.
      addressFields: usAddressFields,
      supportedCountries: [{ label: 'United States', value: 'US' }],
      addressesCollectionOverride: hiddenUntilLaterPhase,
    },
    transactions: { transactionsCollectionOverride: hiddenUntilLaterPhase },
  }),
]
