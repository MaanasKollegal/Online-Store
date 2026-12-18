import { amountField, USD } from '@payloadcms/plugin-ecommerce'
import type { CollectionOverride } from '@payloadcms/plugin-ecommerce/types'
import type { Field, Tab } from 'payload'

import { adminOnlyFieldAccess, isAdmin } from '@/access'
import { DELIVERY_TYPES, needsAddress } from '@/lib/delivery'
import { mapFields } from '@/lib/fields'
import {
  DEFAULT_ORDER_STATUS,
  ORDER_STATUSES,
  PAYMENT_METHODS,
  PAYMENT_STATUSES,
} from '@/lib/orders/status'

import {
  assignOrderIdentifiers,
  recordStatusHistory,
  releaseStockOnCancel,
  sendOrderEmails,
} from './hooks'

const currenciesConfig = { defaultCurrency: 'USD', supportedCurrencies: [USD] }

/**
 * Nobody may change this field after the order is created, not even an admin
 * through the API. (The checkout writes it through the Local API, which
 * skips access checks.) The admin shows such fields as read-only.
 *
 * How it works: Payload checks field access in the `beforeValidate` field
 * step. On an update a denied field is dropped from the submitted data and
 * refilled with the stored value. The collection hooks (hooks.ts) run after
 * that step, so they can still set `statusHistory`, `paidAt` and
 * `stockReserved` themselves.
 */
const locked = { update: () => false }

/** A locked money field (cents, shown as "$12.34"), like the plugin's own `amount`. */
const money = (name: string, label: string, overrides: Record<string, unknown> = {}): Field =>
  amountField({
    currenciesConfig,
    currency: USD,
    overrides: { name, label, access: locked, admin: { readOnly: true }, ...overrides } as never,
  })

const named = (field: Field, name: string): boolean => 'name' in field && field.name === name

/** Which of the plugin's tabs holds a field called `name`? */
const tabHas = (tab: Tab, name: string): boolean => tab.fields.some((f) => named(f, name))

/**
 * Orders: one document per checkout.
 *
 * The collection comes from the ecommerce plugin (items, shippingAddress,
 * customer, customerEmail, transactions, status, amount, currency). This
 * override shows it in the admin and adds what a guest-checkout store needs:
 *
 *   - `orderNumber`  #1001, #1002... for talking to customers
 *   - `accessToken`  secret for the customer's confirmation link (never shown)
 *   - contact details, the chosen delivery option, and a copy ("snapshot") of
 *     each item's name and price at the time of the order, so later product
 *     edits never change what an old order says
 *   - totals: items subtotal + delivery fee + tax = `amount` (the plugin's
 *     total field, which Stripe will charge in Phase 3)
 *   - payment and fulfilment status, tracking, private notes and a history
 *
 * Orders are created only by the checkout (src/lib/orders/placeOrder.ts),
 * which uses the Local API. Nobody can create one through the admin or REST
 * API: totals and stock must always come from the checkout's own checks.
 */
export const OrdersCollection: CollectionOverride = ({ defaultCollection }) => {
  // ---- Adjust the plugin's own fields ----
  const pluginFields = mapFields(defaultCollection.fields, (field) => {
    // Order lines: add the name/price snapshot and lock them in the admin.
    if (named(field, 'items') && field.type === 'array') {
      return {
        ...field,
        access: locked,
        admin: {
          ...field.admin,
          initCollapsed: false,
          readOnly: true,
          components: { RowLabel: '/components/admin/OrderItemRowLabel#OrderItemRowLabel' },
        },
        labels: { singular: 'Item', plural: 'Items' },
        fields: [
          ...field.fields.map((f) =>
            named(f, 'currency') ? { ...f, admin: { ...f.admin, hidden: true } } : f,
          ),
          {
            type: 'row',
            fields: [
              {
                name: 'title',
                label: 'Name at time of order',
                type: 'text',
                admin: { readOnly: true },
              },
              money('unitPrice', 'Unit price'),
              money('lineTotal', 'Line total'),
            ],
          },
        ],
      } as Field
    }

    // Our own lifecycle (see src/lib/orders/status.ts) instead of the plugin's
    // processing/completed/cancelled/refunded. `processing` keeps its meaning.
    if (named(field, 'status') && field.type === 'select') {
      return {
        ...field,
        defaultValue: DEFAULT_ORDER_STATUS,
        required: true, // an order always has a status
        index: true,
        options: ORDER_STATUSES.map(({ value, label }) => ({ value, label })),
        admin: {
          ...field.admin,
          isClearable: false, // no "×" button in the admin
          description:
            'Customers see this on their order page. Cancelling puts the items back in stock.',
        },
      } as Field
    }

    if (named(field, 'amount')) {
      return {
        ...field,
        label: 'Total (USD)',
        access: locked,
        admin: { ...field.admin, readOnly: true },
      } as Field
    }
    if (named(field, 'currency')) {
      return { ...field, admin: { ...field.admin, hidden: true } } as Field
    }
    if (named(field, 'customerEmail')) {
      return { ...field, required: true, index: true, label: 'Email' } as Field
    }
    // Customer accounts aren't used (guest checkout): only show the field if set.
    if (named(field, 'customer')) {
      return {
        ...field,
        admin: { ...field.admin, condition: (data) => Boolean(data?.customer) },
      } as Field
    }
    // Phase 3 (Stripe) links payment records here; hide until there are some.
    if (named(field, 'transactions')) {
      return {
        ...field,
        admin: {
          ...field.admin,
          condition: (data) => Array.isArray(data?.transactions) && data.transactions.length > 0,
        },
      } as Field
    }
    // Pickup orders have no address: hide the empty group for them.
    if (named(field, 'shippingAddress')) {
      return {
        ...field,
        label: 'Delivery address',
        admin: {
          ...field.admin,
          condition: (data) => needsAddress(data?.delivery?.type),
        },
      } as Field
    }
    return field
  })

  // ---- Lay the plugin's two tabs out as "Items & totals" and "Customer & delivery" ----
  const fields = pluginFields.map((field): Field => {
    if (field.type !== 'tabs') return field
    return {
      ...field,
      tabs: [
        ...field.tabs.map((tab): Tab => {
          if (tabHas(tab, 'items')) {
            return {
              ...tab,
              label: 'Items & totals',
              fields: [
                ...tab.fields,
                {
                  type: 'row',
                  fields: [
                    money('subtotal', 'Items subtotal'),
                    money('deliveryFee', 'Delivery fee'),
                    money('tax', 'Sales tax', {
                      admin: {
                        readOnly: true,
                        description: 'Not charged yet (see docs/phases/PHASE-2.md).',
                      },
                    }),
                  ],
                },
                {
                  name: 'customerNote',
                  label: 'Note from the customer',
                  type: 'textarea',
                  access: locked,
                  admin: { readOnly: true },
                },
              ],
            }
          }
          if (tabHas(tab, 'shippingAddress')) {
            return {
              ...tab,
              label: 'Customer & delivery',
              fields: [
                {
                  type: 'row',
                  fields: [
                    { name: 'customerName', label: 'Name', type: 'text', required: true },
                    {
                      name: 'customerPhone',
                      label: 'Phone',
                      type: 'text',
                      admin: { description: 'US number, digits only.' },
                    },
                  ],
                },
                {
                  name: 'delivery',
                  type: 'group',
                  admin: {
                    description:
                      'Copied from the delivery option when the order was placed. Editing the option later does not change this order.',
                  },
                  fields: [
                    {
                      type: 'row',
                      fields: [
                        {
                          name: 'method',
                          label: 'Delivery option',
                          type: 'relationship',
                          relationTo: 'delivery-methods',
                          admin: { readOnly: true },
                        },
                        {
                          name: 'name',
                          label: 'Name shown to customer',
                          type: 'text',
                          admin: { readOnly: true },
                        },
                        {
                          name: 'type',
                          type: 'select',
                          options: DELIVERY_TYPES.map(({ value, label }) => ({ value, label })),
                          admin: { readOnly: true },
                        },
                      ],
                    },
                    {
                      name: 'estimate',
                      label: 'Delivery time',
                      type: 'text',
                      admin: { readOnly: true },
                    },
                    {
                      name: 'pickupInstructions',
                      type: 'textarea',
                      admin: {
                        readOnly: true,
                        condition: (_, siblingData) => siblingData?.type === 'pickup',
                      },
                    },
                  ],
                },
                ...tab.fields,
              ],
            }
          }
          return tab
        }),
        {
          label: 'Fulfilment',
          fields: [
            {
              type: 'row',
              fields: [
                {
                  name: 'trackingNumber',
                  type: 'text',
                  admin: { description: 'For shipped orders. Shown to the customer.' },
                },
                {
                  name: 'trackingUrl',
                  label: 'Tracking link',
                  type: 'text',
                  validate: (value: string | null | undefined) =>
                    !value ||
                    /^https:\/\/\S+$/.test(value) ||
                    'Enter a full link starting with https://',
                  admin: { description: "The carrier's tracking page. Shown to the customer." },
                },
              ],
            },
            {
              name: 'internalNotes',
              label: 'Private notes',
              type: 'textarea',
              admin: { description: 'Only visible here, never to the customer.' },
            },
          ],
        },
        {
          label: 'History',
          fields: [
            {
              name: 'statusHistory',
              label: 'Changes',
              type: 'array',
              // Only the hooks write the history (they run after access checks).
              access: locked,
              admin: {
                readOnly: true,
                // Collapsed rows still read "date · note (by)" (HistoryRowLabel).
                initCollapsed: true,
                description:
                  'Filled in automatically whenever the status or payment status changes.',
                components: { RowLabel: '/components/admin/HistoryRowLabel#HistoryRowLabel' },
              },
              fields: [
                {
                  type: 'row',
                  fields: [
                    {
                      name: 'changedAt',
                      label: 'When',
                      type: 'date',
                      admin: { date: { pickerAppearance: 'dayAndTime' } },
                    },
                    { name: 'changedBy', label: 'By', type: 'text' },
                    {
                      name: 'status',
                      type: 'select',
                      options: ORDER_STATUSES.map(({ value, label }) => ({ value, label })),
                    },
                  ],
                },
                { name: 'note', type: 'text' },
              ],
            },
          ],
        },
        {
          label: 'Emails',
          fields: [
            {
              // Virtual: lists the Email log entries that point at this order
              // (src/collections/OrderEmails.ts). Nothing is stored on the order.
              name: 'emails',
              label: 'Emails about this order',
              type: 'join',
              collection: 'order-emails',
              on: 'order',
              defaultSort: '-createdAt',
              defaultLimit: 20,
              admin: {
                defaultColumns: ['createdAt', 'kind', 'result', 'to', 'detail'],
                allowCreate: false,
                description:
                  'Sent automatically when the order is placed, paid, ready, shipped or cancelled. See docs/EMAIL.md.',
              },
            },
          ],
        },
      ],
    }
  })

  return {
    ...defaultCollection,
    admin: {
      ...defaultCollection.admin,
      hidden: false,
      group: 'Orders',
      useAsTitle: 'orderNumber',
      defaultColumns: [
        'orderNumber',
        'customerName',
        'status',
        'paymentStatus',
        'delivery.name',
        'amount',
        'createdAt',
      ],
      listSearchableFields: ['customerName', 'customerEmail', 'customerPhone'],
      description:
        'Orders placed in the shop, newest first. Open one to update its status, payment or tracking.',
      pagination: { defaultLimit: 25 },
    },
    defaultSort: '-createdAt',
    /**
     * Who can do what with orders through the admin and the REST API.
     * Spelled out in full instead of spreading the plugin's defaults, so a
     * plugin upgrade can't quietly widen access.
     *
     *   - create: nobody. Only the checkout creates orders (placeOrder, via
     *     the Local API, which bypasses access), so totals and stock always
     *     come from the checkout's own checks.
     *   - read: admins only. The plugin's default also let a logged-in
     *     customer read orders linked to their account. The store has guest
     *     checkout only (shoppers see their order through its private
     *     /orders/<token> link, rendered on the server), so that rule had no
     *     use and would expose orders if customer logins were ever switched on
     *     without a review. Revisit it if customer accounts are added.
     *   - update / delete: admins only (as the plugin had them).
     */
    access: {
      create: () => false,
      read: isAdmin,
      update: isAdmin,
      delete: isAdmin,
    },
    hooks: {
      ...defaultCollection.hooks,
      beforeValidate: [...(defaultCollection.hooks?.beforeValidate ?? []), assignOrderIdentifiers],
      beforeChange: [
        ...(defaultCollection.hooks?.beforeChange ?? []),
        releaseStockOnCancel,
        recordStatusHistory,
      ],
      afterChange: [...(defaultCollection.hooks?.afterChange ?? []), sendOrderEmails],
    },
    fields: [
      // Sidebar, top: the number customers quote.
      {
        name: 'orderNumber',
        type: 'number',
        required: true,
        unique: true,
        index: true,
        access: locked,
        admin: { position: 'sidebar', readOnly: true },
      },
      ...fields,
      // ---- Sidebar, below the plugin's status and total ----
      {
        // Shows the customer's private order link with a copy button.
        name: 'customerLink',
        type: 'ui',
        admin: {
          position: 'sidebar',
          components: { Field: '/components/admin/CustomerLinkField#CustomerLinkField' },
        },
      },
      {
        name: 'paymentStatus',
        type: 'select',
        required: true,
        defaultValue: 'unpaid',
        index: true,
        options: PAYMENT_STATUSES.map(({ value, label }) => ({ value, label })),
        admin: {
          position: 'sidebar',
          isClearable: false,
          description: 'Mark as paid once you have received the money.',
        },
      },
      {
        name: 'paymentMethod',
        type: 'select',
        required: true,
        defaultValue: 'manual',
        access: locked,
        options: PAYMENT_METHODS.map(({ value, label }) => ({ value, label })),
        admin: { position: 'sidebar', readOnly: true },
      },
      // ---- Stripe (Phase 3): filled in by src/lib/payments/stripe ----
      {
        // "View in Stripe" link for card orders.
        name: 'stripeLink',
        type: 'ui',
        admin: {
          position: 'sidebar',
          condition: (data) => data?.paymentMethod === 'stripe',
          components: { Field: '/components/admin/StripePaymentLink#StripePaymentLink' },
        },
      },
      {
        name: 'stripeCheckoutSessionId',
        label: 'Stripe Checkout session',
        type: 'text',
        index: true,
        access: locked,
        admin: {
          position: 'sidebar',
          readOnly: true,
          condition: (data) => data?.paymentMethod === 'stripe',
        },
      },
      {
        name: 'stripePaymentIntentId',
        label: 'Stripe payment',
        type: 'text',
        index: true,
        access: locked,
        admin: {
          position: 'sidebar',
          readOnly: true,
          condition: (data) => Boolean(data?.stripePaymentIntentId),
        },
      },
      {
        // Whether the Stripe payment was in live mode, for the Dashboard link.
        name: 'stripeLivemode',
        type: 'checkbox',
        defaultValue: false,
        access: locked,
        admin: { hidden: true },
      },
      {
        name: 'paidAt',
        type: 'date',
        access: locked, // stamped by recordStatusHistory
        admin: {
          position: 'sidebar',
          readOnly: true,
          date: { pickerAppearance: 'dayAndTime' },
          condition: (data) => Boolean(data?.paidAt),
        },
      },
      {
        name: 'stockReserved',
        label: 'Items deducted from stock',
        type: 'checkbox',
        defaultValue: false,
        access: locked, // cleared by releaseStockOnCancel
        admin: {
          position: 'sidebar',
          readOnly: true,
          description: 'Set by the checkout. Cleared when a cancel or refund puts the items back.',
        },
      },
      {
        // Idempotency key from the checkout form: one order per checkout,
        // however many times "Place order" is pressed (see placeOrder.ts).
        name: 'checkoutId',
        type: 'text',
        unique: true,
        index: true,
        access: { read: adminOnlyFieldAccess, update: () => false },
        admin: { hidden: true },
      },
      {
        // The secret in the customer's confirmation link. Never shown in the
        // admin, and only admins can read it through the API.
        name: 'accessToken',
        type: 'text',
        required: true,
        unique: true,
        index: true,
        access: { read: adminOnlyFieldAccess, update: () => false },
        admin: { hidden: true },
      },
    ],
  }
}
