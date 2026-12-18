/**
 * Order and payment statuses: values, admin labels and what customers see.
 *
 * One list drives the admin select, the confirmation page badge and the
 * stock rules, so adding a status is a one-line change here.
 *
 * Pure module: safe to import from client components.
 *
 * Lifecycle (the admin moves an order along by changing its status):
 *
 *     pending ──► processing ──► ready ───► completed
 *        │             │      └► shipped ─┘
 *        └─────────────┴──► cancelled        (stock is put back)
 *                      completed ──► refunded (stock is put back)
 */

export const ORDER_STATUSES = [
  {
    value: 'pending',
    label: 'New',
    customerLabel: 'Received',
    customerText: "We've received your order and will be in touch shortly.",
  },
  {
    value: 'processing',
    label: 'Preparing',
    customerLabel: 'Being prepared',
    customerText: "We're getting your order ready.",
  },
  {
    value: 'ready',
    label: 'Ready for pickup / drop-off',
    customerLabel: 'Ready',
    customerText: 'Your order is ready. We will contact you to arrange the handover.',
  },
  {
    value: 'shipped',
    label: 'Shipped',
    customerLabel: 'Shipped',
    customerText: 'Your order is on its way.',
  },
  {
    value: 'completed',
    label: 'Completed',
    customerLabel: 'Delivered',
    customerText: 'Your order has been delivered. Enjoy!',
  },
  {
    value: 'cancelled',
    label: 'Cancelled',
    customerLabel: 'Cancelled',
    customerText: 'This order was cancelled.',
  },
  {
    value: 'refunded',
    label: 'Refunded',
    customerLabel: 'Refunded',
    customerText: 'This order was refunded.',
  },
] as const

export type OrderStatusValue = (typeof ORDER_STATUSES)[number]['value']

export const DEFAULT_ORDER_STATUS: OrderStatusValue = 'pending'

/**
 * Statuses that hand the order's items back to stock. Moving an order into
 * one of these (from any other status) increments each product's inventory
 * once; see `releaseStockOnCancel` in src/collections/Orders/hooks.ts.
 */
export const STOCK_RELEASING_STATUSES: readonly OrderStatusValue[] = ['cancelled', 'refunded']

export const releasesStock = (status: string | null | undefined): boolean =>
  STOCK_RELEASING_STATUSES.includes(status as OrderStatusValue)

export const orderStatusInfo = (status: string | null | undefined) =>
  ORDER_STATUSES.find((s) => s.value === status) ?? ORDER_STATUSES[0]

export const PAYMENT_STATUSES = [
  { value: 'unpaid', label: 'Not paid yet', customerLabel: 'Awaiting payment' },
  { value: 'paid', label: 'Paid', customerLabel: 'Paid' },
  { value: 'refunded', label: 'Refunded', customerLabel: 'Refunded' },
] as const

export type PaymentStatusValue = (typeof PAYMENT_STATUSES)[number]['value']

export const paymentStatusInfo = (status: string | null | undefined) =>
  PAYMENT_STATUSES.find((s) => s.value === status) ?? PAYMENT_STATUSES[0]

/**
 * How the customer pays. Phase 2 only has `manual` (arranged after ordering:
 * Venmo, Zelle, cash). Phase 3 adds `stripe`. See src/lib/payments.
 */
export const PAYMENT_METHODS = [
  { value: 'manual', label: 'Arranged after ordering' },
  { value: 'stripe', label: 'Card (Stripe)' },
] as const

export type PaymentMethodValue = (typeof PAYMENT_METHODS)[number]['value']
