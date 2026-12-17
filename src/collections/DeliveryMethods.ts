import { amountField, USD } from '@payloadcms/plugin-ecommerce'
import type { Access, CollectionConfig, Field } from 'payload'

import { isAdmin } from '@/access'
import { checkRole } from '@/access/checkRole'
import { DELIVERY_TYPES } from '@/lib/delivery'
import { US_STATES } from '@/lib/us'

/**
 * Same money input and cents storage as product prices (see Products.ts).
 * `amountField` gives the admin a "$" input and stores integers in cents.
 */
const money = (name: string, label: string, overrides: Record<string, unknown> = {}): Field =>
  amountField({
    currenciesConfig: { defaultCurrency: 'USD', supportedCurrencies: [USD] },
    currency: USD,
    overrides: { name, label, ...overrides } as never,
  })

/** Admins see every option; shoppers (and the REST API) only active ones. */
const adminOrActive: Access = ({ req }) => {
  if (checkRole(['admin'], req.user)) return true
  return { active: { equals: true } }
}

/**
 * Delivery options: how an order gets to the customer, and what it costs.
 *
 * The store owner manages these in the admin (Orders → Delivery options).
 * Checkout lists the active ones in `sortOrder`, filters them by the
 * customer's address with `checkEligibility()` (src/lib/delivery.ts), and
 * copies the chosen option's name and fee onto the order, so editing an
 * option later never changes past orders.
 *
 * Three kinds:
 *
 *   shipping        Sent by carrier (USPS, UPS...). Needs an address. Limited
 *                   to the ticked US states (California by default).
 *   local_delivery  The owner drops the order off. Needs an address. Limited
 *                   to the ticked states, and optionally to a list of ZIP
 *                   codes or ZIP prefixes.
 *   pickup          The customer collects it. No address needed; the pickup
 *                   instructions are shown after ordering.
 */
export const DeliveryMethods: CollectionConfig = {
  slug: 'delivery-methods',
  labels: { singular: 'Delivery option', plural: 'Delivery options' },
  admin: {
    useAsTitle: 'name',
    defaultColumns: ['name', 'type', 'fee', 'freeOver', 'active', 'sortOrder'],
    group: 'Orders',
    description:
      'Ways customers can receive their order, shown at checkout. Untick "Active" to hide one without deleting it.',
  },
  access: {
    read: adminOrActive,
    create: isAdmin,
    update: isAdmin,
    delete: isAdmin,
  },
  defaultSort: ['sortOrder', 'name'],
  fields: [
    {
      name: 'name',
      type: 'text',
      required: true,
      admin: { description: 'Shown to customers, e.g. "California shipping" or "Local drop-off".' },
    },
    {
      name: 'type',
      type: 'select',
      required: true,
      defaultValue: 'shipping',
      options: DELIVERY_TYPES.map(({ value, label }) => ({ value, label })),
      admin: {
        isClearable: false,
        description:
          'Shipping and local drop-off ask for an address; pickup does not. Each type has its own rules below.',
      },
    },
    {
      name: 'description',
      type: 'textarea',
      maxLength: 300,
      admin: {
        description:
          'One or two lines under the name at checkout, e.g. "Tracked USPS Priority Mail."',
      },
    },
    {
      name: 'estimate',
      label: 'Delivery time',
      type: 'text',
      admin: {
        description: 'Shown next to the price, e.g. "2–4 business days" or "Within 48 hours".',
      },
    },
    {
      type: 'row',
      fields: [
        money('fee', 'Fee (USD)', {
          required: true,
          defaultValue: 0,
          min: 0,
          admin: { description: '0 for free.', width: '33%' },
        }),
        money('freeOver', 'Free for orders over (USD)', {
          min: 0,
          admin: {
            description: 'Optional. Orders whose items total at least this much pay no fee.',
            width: '33%',
          },
        }),
        money('minimumOrder', 'Minimum order (USD)', {
          min: 0,
          admin: {
            description: 'Optional. Hidden at checkout until the items total at least this much.',
            width: '33%',
          },
        }),
      ],
    },

    // ---- Rules that depend on the type ----
    {
      name: 'allowedStates',
      label: 'Delivers to these states',
      type: 'select',
      hasMany: true,
      defaultValue: ['CA'],
      options: US_STATES.map(({ label, value }) => ({ label, value })),
      admin: {
        condition: (_, siblingData) => siblingData?.type !== 'pickup',
        description:
          'Customers with an address in another state will not see this option. Leave empty to allow every US state.',
      },
    },
    {
      name: 'allowedZipCodes',
      label: 'Delivery area (ZIP codes)',
      type: 'textarea',
      admin: {
        condition: (_, siblingData) => siblingData?.type === 'local_delivery',
        description:
          'ZIP codes you drop off in, separated by commas or new lines. End with * to match a prefix (940* matches 94010–94099). Leave empty to accept any address in the states above.',
      },
      validate: (value: string | null | undefined) => {
        if (!value) return true
        // Same parser the checkout uses (src/lib/delivery.ts), so what saves is what applies.
        const bad = value
          .split(/[\s,;]+/)
          .filter(Boolean)
          .filter((entry) => !/^\d{5}$/.test(entry) && !/^\d{1,4}\*$/.test(entry))
        return bad.length === 0
          ? true
          : `Not a ZIP code or prefix: ${bad.slice(0, 5).join(', ')}. Use 5 digits (94110) or a prefix with * (941*).`
      },
    },
    {
      name: 'pickupInstructions',
      type: 'textarea',
      admin: {
        condition: (_, siblingData) => siblingData?.type === 'pickup',
        description:
          'Where and when to collect. Shown on the order confirmation page only, never before ordering.',
      },
    },

    // ---- Sidebar ----
    {
      name: 'active',
      type: 'checkbox',
      defaultValue: true,
      index: true,
      admin: { position: 'sidebar', description: 'Offered at checkout.' },
    },
    {
      name: 'sortOrder',
      label: 'Order at checkout',
      type: 'number',
      defaultValue: 10,
      admin: { position: 'sidebar', description: 'Lower numbers are listed first.' },
    },
  ],
}
