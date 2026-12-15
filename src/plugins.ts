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
import { ProductsCollection } from '@/collections/Products'

/** Keep a plugin collection out of the admin menu (its API still exists). */
const hiddenUntilLaterPhase: CollectionOverride = ({ defaultCollection }) => ({
  ...defaultCollection,
  admin: { ...defaultCollection.admin, hidden: true },
})

export const plugins: Plugin[] = [
  /**
   * Official ecommerce plugin: https://payloadcms.com/docs/ecommerce/overview
   *
   * Phase 1 (now) uses only the catalog side: the `products` collection with
   * USD prices and inventory. The rest comes online in later phases:
   *
   *   variants      → Phase 2 (sizes, bottle sizes, ring sizes)
   *   carts, orders → Phase 2 (guest carts, order tracking)
   *   addresses     → Phase 2 (delivery addresses, US only)
   *   payments      → Phase 3 (Stripe adapter, test mode)
   *   transactions  → Phase 3 (created by the payment adapter)
   *
   * Carts, orders, addresses and transactions can't be switched off: the
   * plugin's type generator always references them (setting them to `false`
   * makes `payload generate:types` fail with a missing $ref). So they are
   * created now but hidden from the admin menu until their phase.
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
    orders: { ordersCollectionOverride: hiddenUntilLaterPhase },
    addresses: { addressesCollectionOverride: hiddenUntilLaterPhase },
    transactions: { transactionsCollectionOverride: hiddenUntilLaterPhase },
  }),
]
