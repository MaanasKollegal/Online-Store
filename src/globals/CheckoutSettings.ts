import type { GlobalConfig } from 'payload'

import { isAdmin, publicAccess } from '@/access'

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
    read: publicAccess,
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
      name: 'paymentInstructions',
      type: 'textarea',
      required: true,
      defaultValue:
        "No payment is taken online yet. After you order, we'll text or email you to arrange payment by Venmo, Zelle or cash on drop-off.",
      admin: {
        description:
          'How customers pay until card payments are switched on. Shown at checkout and on the order confirmation.',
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
