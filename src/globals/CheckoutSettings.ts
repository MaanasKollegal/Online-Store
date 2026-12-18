import type { GlobalConfig } from 'payload'

import { isAdmin } from '@/access'
import { PAYMENT_OPTION_SETTINGS } from '@/lib/payments/options'

/**
 * Checkout settings: store-wide rules for taking orders.
 *
 * Kept apart from Site settings (branding and page text) so that ordering
 * rules live in one place and the two can change independently.
 *
 * Read on the server with `getCheckoutSettings()` (src/lib/queries.ts).
 */
export const CheckoutSettings: GlobalConfig = {
  slug: 'checkout-settings',
  label: 'Checkout settings',
  admin: {
    group: 'Orders',
    description: 'Rules for taking orders. Delivery prices are set under Delivery options.',
  },
  access: {
    /**
     * Admins only. These settings include private details (the email that
     * gets new-order alerts, payment instructions for pay-later orders) that
     * used to be readable by anyone at GET /api/globals/checkout-settings.
     * The storefront and checkout don't need the API for them: they read
     * the settings on the server with the Local API (getCheckoutSettings()
     * in src/lib/queries.ts, placeOrder, the email code), which skips access
     * rules, and show shoppers only what applies to them.
     */
    read: isAdmin,
    update: isAdmin,
  },
  fields: [
    {
      name: 'acceptingOrders',
      type: 'checkbox',
      defaultValue: true,
      admin: {
        description:
          'Untick to pause new orders (e.g. while travelling). Shoppers can still browse and fill their bag.',
      },
    },
    {
      name: 'pausedMessage',
      type: 'text',
      defaultValue: 'We are not taking new orders right now. Please check back soon!',
      admin: {
        condition: (data) => data?.acceptingOrders === false,
        description: 'Shown on the bag and checkout pages while orders are paused.',
      },
    },
    {
      name: 'paymentOptions',
      label: 'How customers can pay',
      type: 'select',
      required: true,
      defaultValue: 'pay_later',
      options: PAYMENT_OPTION_SETTINGS.map(({ value, label }) => ({ value, label })),
      admin: {
        isClearable: false,
        description:
          'Card payments go through Stripe and need Stripe keys in .env (see below). Without them the shop falls back to "Pay after ordering".',
      },
    },
    {
      // Shows whether Stripe keys are set up (read from .env on the server).
      name: 'stripeStatus',
      type: 'ui',
      admin: {
        condition: (data) => data?.paymentOptions !== 'pay_later',
        components: { Field: '/components/admin/StripeStatusField#StripeStatusField' },
      },
    },
    {
      name: 'paymentInstructions',
      label: 'Pay-after-ordering instructions',
      type: 'textarea',
      required: true,
      defaultValue:
        "No payment is taken online yet. After you order, we'll text or email you to arrange payment by Venmo, Zelle or cash on drop-off.",
      // Always shown, even when only card payments are on. Payload stores a
      // field with an admin `condition` as a nullable column, and changing
      // this NOT NULL column to nullable makes the dev schema push rebuild
      // the checkout_settings table, which fails on a Phase 2 database
      // ("no such column: payment_options"). Keeping it plain lets SQLite
      // just add the new column, so no database reset is needed.
      admin: {
        description:
          'How customers who choose "Pay after ordering" pay you. Shown at checkout and on their order page until you mark the order paid. Not used when "How customers can pay" is "Card only".',
      },
    },
    {
      // Shows whether SMTP is set up (read from .env on the server).
      name: 'emailStatus',
      type: 'ui',
      admin: {
        components: { Field: '/components/admin/EmailStatusField#EmailStatusField' },
      },
    },
    {
      // Optional and without a default or condition, so adding it is a plain
      // ALTER TABLE ... ADD on an existing database (see paymentInstructions).
      name: 'orderNotificationEmail',
      label: 'Send new-order alerts to',
      type: 'email',
      admin: {
        description:
          'You get an email for each new order (pay-after orders when placed, card orders once paid). Empty: uses the contact email from Site settings.',
      },
    },
    {
      name: 'maxQuantityPerItem',
      label: 'Most of one item per order',
      type: 'number',
      required: true,
      defaultValue: 10,
      min: 1,
      max: 99,
      admin: {
        description:
          'Caps how many of a single product one order can include (stock limits still apply).',
      },
    },
    {
      name: 'firstOrderNumber',
      type: 'number',
      required: true,
      defaultValue: 1001,
      min: 1,
      admin: {
        description:
          'Number given to the very first order; later orders count up from the highest existing number.',
      },
    },
  ],
}
