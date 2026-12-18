/**
 * Hooks for the `orders` collection.
 *
 * Payload runs collection hooks for every write, whether it comes from the
 * checkout (Local API), the admin panel or the REST API, so rules that must
 * always hold live here rather than in the checkout code:
 *
 *   - every order gets a human-friendly number and a secret link token;
 *   - status changes are recorded in the order's history;
 *   - cancelling or refunding an order puts its items back in stock (once);
 *   - the customer (and the owner) get the emails a change calls for.
 *
 * Docs: https://payloadcms.com/docs/hooks/collections
 */
import type {
  CollectionAfterChangeHook,
  CollectionBeforeChangeHook,
  CollectionBeforeValidateHook,
  PayloadRequest,
} from 'payload'

import type { Order } from '@/payload-types'
import { queueOrderEmails } from '@/lib/email/notifications'
import { generateAccessToken } from '@/lib/orders/token'
import { orderStatusInfo, paymentStatusInfo, releasesStock } from '@/lib/orders/status'

type HistoryEntry = NonNullable<Order['statusHistory']>[number]

/**
 * Who made a change, for the history: the logged-in admin's email; otherwise
 * the name server code passes in `context.actor` (the Stripe webhook says
 * "Stripe"); otherwise "Checkout" when a shopper places the order, and
 * "System" for other changes made by code without a user (e.g. the seed).
 */
const actor = (req: PayloadRequest, operation: 'create' | 'update'): string =>
  req.user?.email ??
  // Server code can name itself, e.g. the Stripe webhook passes
  // `context: { actor: 'Stripe' }` to payload.update().
  (typeof req.context?.actor === 'string' ? req.context.actor : undefined) ??
  (operation === 'create' ? 'Checkout' : 'System')

/**
 * The next order number: one more than the highest so far, or the
 * "First order number" from Checkout settings for the very first order.
 *
 * Two orders placed in the same instant could compute the same number; the
 * unique index on `orderNumber` rejects the second, and the order service
 * retries (see src/lib/orders/placeOrder.ts).
 */
export const nextOrderNumber = async (req: PayloadRequest): Promise<number> => {
  const { docs } = await req.payload.find({
    collection: 'orders',
    sort: '-orderNumber',
    limit: 1,
    depth: 0,
    pagination: false,
    select: { orderNumber: true },
    req,
  })
  const highest = docs[0]?.orderNumber
  if (typeof highest === 'number') return highest + 1

  const settings = await req.payload.findGlobal({ slug: 'checkout-settings', depth: 0, req })
  return settings.firstOrderNumber ?? 1001
}

/**
 * Runs before validation on create, so the `required`/`unique` checks see the
 * generated values. Callers may pass their own (tests do); they are kept.
 */
export const assignOrderIdentifiers: CollectionBeforeValidateHook<Order> = async ({
  data,
  operation,
  req,
}) => {
  if (operation !== 'create' || !data) return data
  if (data.orderNumber == null) data.orderNumber = await nextOrderNumber(req)
  if (!data.accessToken) data.accessToken = generateAccessToken()
  return data
}

/**
 * Keep a history of status and payment changes: who, what and when.
 * Shown read-only on the order's "History" tab.
 */
export const recordStatusHistory: CollectionBeforeChangeHook<Order> = ({
  data,
  operation,
  originalDoc,
  req,
}) => {
  const now = new Date().toISOString()
  const entries: HistoryEntry[] = []

  if (operation === 'create') {
    entries.push({
      status: data.status ?? 'pending',
      note: 'Order placed',
      changedAt: now,
      changedBy: actor(req, 'create'),
    })
  } else {
    if (data.status && data.status !== originalDoc?.status) {
      entries.push({
        status: data.status,
        note: `Status: ${orderStatusInfo(originalDoc?.status).label} → ${orderStatusInfo(data.status).label}`,
        changedAt: now,
        changedBy: actor(req, 'update'),
      })
    }
    if (data.paymentStatus && data.paymentStatus !== originalDoc?.paymentStatus) {
      entries.push({
        status: data.status ?? originalDoc?.status ?? 'pending',
        note: `Payment: ${paymentStatusInfo(originalDoc?.paymentStatus).label} → ${paymentStatusInfo(data.paymentStatus).label}`,
        changedAt: now,
        changedBy: actor(req, 'update'),
      })
    }
  }

  // Stamp the payment date the first time an order is marked as paid.
  if (data.paymentStatus === 'paid' && !data.paidAt && !originalDoc?.paidAt) data.paidAt = now

  if (entries.length > 0) {
    // The admin form sends the history back unchanged (it's read-only), so
    // append to what was stored rather than trusting the submitted array.
    const previous = (originalDoc?.statusHistory ?? []).map(({ id: _id, ...rest }) => rest)
    data.statusHistory = [...previous, ...entries]
  }
  return data
}

/**
 * Put stock back when an order is cancelled or refunded.
 *
 * `stockReserved` is true while the order's items are deducted from
 * inventory (the checkout sets it after deducting). The first move into a
 * releasing status adds the quantities back and clears the flag, so saving
 * a cancelled order again, or moving it from Cancelled to Refunded, never
 * restocks twice.
 *
 * Re-opening a cancelled order does NOT deduct stock again (it might no
 * longer be available); the admin guide says to adjust inventory by hand.
 *
 * The increment is a single atomic SQL `UPDATE ... SET inventory = inventory + n`,
 * so it can't lose a concurrent sale's decrement.
 */
export const releaseStockOnCancel: CollectionBeforeChangeHook<Order> = async ({
  data,
  operation,
  originalDoc,
  req,
}) => {
  if (operation !== 'update' || !originalDoc) return data
  if (!releasesStock(data.status) || releasesStock(originalDoc.status)) return data
  if (!originalDoc.stockReserved) return data

  for (const item of originalDoc.items ?? []) {
    const productId = typeof item.product === 'object' ? item.product?.id : item.product
    if (productId == null || !item.quantity) continue
    // Returns null if the product was deleted since; nothing to restock then.
    await req.payload.db.updateOne({
      collection: 'products',
      id: productId,
      data: { inventory: { $inc: item.quantity } },
      req,
    })
  }
  data.stockReserved = false
  return data
}

/**
 * Queue the order emails a change calls for (src/lib/email/notifications.ts
 * decides which). Not awaited: the checkout and admin saves don't wait for
 * the mail server.
 *
 * Skipped for writes inside a database transaction (the Stripe payment code):
 * the change could still be rolled back, so that code calls notifyOrderPaid()
 * itself after committing.
 */
export const sendOrderEmails: CollectionAfterChangeHook<Order> = ({
  doc,
  previousDoc,
  operation,
  req,
}) => {
  if (inTransaction(req)) return doc
  void queueOrderEmails(req.payload, operation === 'create' ? null : previousDoc, doc)
  return doc
}

/**
 * Whether this write runs inside a real database transaction. Payload sets
 * `req.transactionID` to a Promise while it tries to start one, and when the
 * adapter has transactions off (this store, outside the payment code) that
 * resolved Promise stays there, so "truthy" is not enough. A real transaction
 * has a string or number id. (Checked with typeof rather than
 * `instanceof Promise`, which fails for Promises from another realm, as in
 * the test runner.)
 */
const inTransaction = (req: PayloadRequest): boolean =>
  typeof req.transactionID === 'string' || typeof req.transactionID === 'number'
