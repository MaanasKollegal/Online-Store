/**
 * Which order emails to send, and sending them.
 *
 * Emails follow changes to an order:
 *
 *   change                                   customer gets       owner gets
 *   ─────────────────────────────────────    ─────────────────   ──────────
 *   placed, pay after ordering               confirmation        new_order
 *   card payment confirmed (Stripe)          confirmation*       new_order
 *   pay-after order marked Paid (admin)      payment
 *   status → Ready for pickup / drop-off     ready
 *   status → Shipped                         shipped
 *   status → Cancelled (after confirmation)  cancelled
 *
 *   * says "Paid by card", so no separate payment email follows.
 *
 * An abandoned card checkout (never paid) sends nothing: it was never a real
 * order for the customer, and Stripe's expiry cancels it quietly.
 *
 * Each kind is tried at most once per order. Every email, and every email
 * that was due but not sent (test address, no owner address, covered by
 * another email), gets an entry in the Email log (src/collections/
 * OrderEmails.ts), which the order shows on its "Emails" tab. A kind that is
 * already in the log for an order is not tried again, so a failed email is
 * not retried automatically: the log shows the error for the owner.
 *
 * Sending never blocks or breaks the checkout or an admin save: emails are
 * queued and sent after the change is saved, one order at a time, and a
 * failure is logged instead of thrown. Nothing is written back to the order
 * (see OrderEmails.ts for why).
 *
 * Triggered from the Orders `afterChange` hook (src/collections/Orders/
 * hooks.ts), except for changes made inside a payment transaction (Stripe),
 * which call notifyOrderPaid() after the transaction commits, so an email can
 * never announce a change that was rolled back.
 */
import type { Payload } from 'payload'

import type { Order } from '@/payload-types'
import { releasesStock } from '@/lib/orders/status'
import { queuedWrite } from '@/lib/payments/stripe/transaction'

import type { EmailResult } from './log'
import { type OrderEmailKind, renderOrderEmail } from './templates'

export type DueEmails = {
  /** Emails to send now. */
  send: OrderEmailKind[]
  /** Kinds to log as not needed (covered by another email). */
  covered: OrderEmailKind[]
}

/**
 * The emails a change calls for. `previous` is the order before the change
 * (null when it was just created); `logged` is the kinds already in the
 * Email log for this order (sent, failed or skipped), which are never due again.
 */
export function dueEmails(
  previous: Pick<Order, 'status' | 'paymentStatus'> | null,
  current: Pick<Order, 'status' | 'paymentStatus' | 'paymentMethod'>,
  logged: readonly string[],
): DueEmails {
  const send: OrderEmailKind[] = []
  const covered: OrderEmailKind[] = []
  const confirmed = logged.includes('confirmation')
  const live = !releasesStock(current.status)

  // Placed. Card orders wait for the payment (below).
  if (!previous && current.paymentMethod === 'manual' && live)
    send.push('confirmation', 'new_order')

  // Became paid.
  if (previous && previous.paymentStatus !== 'paid' && current.paymentStatus === 'paid') {
    if (current.paymentMethod === 'stripe' && !confirmed) {
      if (live) {
        send.push('confirmation', 'new_order')
        covered.push('payment')
      }
    } else {
      send.push('payment')
    }
  }

  // Status changes.
  if (previous && previous.status !== current.status) {
    if (current.status === 'ready') send.push('ready')
    if (current.status === 'shipped') send.push('shipped')
    if (current.status === 'cancelled' && confirmed) send.push('cancelled')
  }

  const notYet = (kind: OrderEmailKind) => !logged.includes(kind)
  return { send: send.filter(notYet), covered: covered.filter(notYet) }
}

/**
 * Domains reserved for examples and testing (RFC 2606 / 6761). Mail to them
 * can never be delivered, and the sample data and tests use them, so orders
 * with such a customer address send no emails at all, not even the owner's
 * alert: re-seeding the store won't flood your inbox.
 */
export const isReservedTestAddress = (email: string | null | undefined): boolean => {
  const domain = email?.split('@')[1]?.toLowerCase().trim()
  if (!domain) return true
  return (
    /^example\.(com|net|org)$/.test(domain) ||
    /\.(test|example|invalid|localhost)$/.test(domain) ||
    domain === 'localhost'
  )
}

const serverUrl = (): string =>
  (process.env.NEXT_PUBLIC_SERVER_URL || 'http://localhost:3000').replace(/\/$/, '')

/**
 * One queue per order, so two quick saves can't both send the same email:
 * each run reads the Email log after the previous run has written to it.
 */
const queues = new Map<number, Promise<void>>()

/**
 * Queue the emails for a change and return when they are done. Callers in
 * request paths don't await it; tests await flushOrderEmails().
 */
export function queueOrderEmails(
  payload: Payload,
  previous: Pick<Order, 'status' | 'paymentStatus'> | null,
  current: Order,
): Promise<void> {
  const before = queues.get(current.id) ?? Promise.resolve()
  const run = before
    .then(() => sendDueEmails(payload, previous, current))
    .catch((error: unknown) => {
      payload.logger.error({ err: error, msg: `Order emails for #${current.orderNumber} failed` })
    })
  queues.set(current.id, run)
  void run.finally(() => {
    if (queues.get(current.id) === run) queues.delete(current.id)
  })
  return run
}

/** Wait for every queued email (tests, scripts). */
export async function flushOrderEmails(): Promise<void> {
  while (queues.size) await Promise.all([...queues.values()])
}

/**
 * After a Stripe payment transaction commits (src/lib/payments/stripe/
 * fulfill.ts): the hook skipped it because it ran inside the transaction.
 */
export async function notifyOrderPaid(payload: Payload, orderId: number): Promise<void> {
  // Never fails the caller: the payment is already recorded, and a webhook
  // answered with an error would be retried by Stripe as "already paid".
  try {
    const order = await payload.findByID({ collection: 'orders', id: orderId, depth: 0 })
    void queueOrderEmails(payload, { status: order.status, paymentStatus: 'unpaid' }, order)
  } catch (error) {
    payload.logger.error({
      err: error,
      msg: `Order emails after payment of order ${orderId} failed`,
    })
  }
}

/** The kinds of email already in the Email log for an order. */
export async function loggedEmailKinds(payload: Payload, orderId: number): Promise<string[]> {
  const { docs } = await payload.find({
    collection: 'order-emails',
    where: { order: { equals: orderId } },
    depth: 0,
    pagination: false,
    select: { kind: true },
  })
  return docs.map((doc) => doc.kind)
}

async function sendDueEmails(
  payload: Payload,
  previous: Pick<Order, 'status' | 'paymentStatus'> | null,
  changed: Order,
): Promise<void> {
  const due = dueEmails(previous, changed, await loggedEmailKinds(payload, changed.id))
  if (!due.send.length && !due.covered.length) return

  // The latest saved version, for the content (e.g. a tracking number added
  // in a later save while this email waited in the queue).
  const [order, site, settings] = await Promise.all([
    payload.findByID({ collection: 'orders', id: changed.id, depth: 0 }),
    payload.findGlobal({ slug: 'site-settings', depth: 0 }),
    payload.findGlobal({ slug: 'checkout-settings', depth: 0 }),
  ])
  // A refund can overtake a queued payment. Keep explicit status changes
  // (such as a cancellation), but don't announce the superseded payment.
  if (order.paymentStatus === 'refunded') {
    due.send = due.send.filter(
      (kind) => kind !== 'confirmation' && kind !== 'new_order' && kind !== 'payment',
    )
    due.covered = []
    if (!due.send.length) return
  }
  const ownerAddress = settings.orderNotificationEmail || site.contactEmail || null
  const addressFor = (kind: OrderEmailKind) =>
    kind === 'new_order' ? ownerAddress : order.customerEmail

  const log = (
    kind: OrderEmailKind,
    result: EmailResult,
    fields: { to?: string | null; subject?: string; detail?: string } = {},
  ) =>
    // In the payment queue: see queuedWrite() for why.
    queuedWrite(() =>
      payload.create({
        collection: 'order-emails',
        data: { order: order.id, kind, result, ...fields },
        depth: 0,
      }),
    )

  for (const kind of due.covered) {
    await log(kind, 'skipped', {
      detail: 'Not needed: the order confirmation already says the order is paid.',
    })
  }

  if (isReservedTestAddress(order.customerEmail)) {
    payload.logger.info(
      `Order #${order.orderNumber}: not emailing ${order.customerEmail} (a reserved test address); would have sent ${due.send.join(', ')}.`,
    )
    for (const kind of due.send) {
      await log(kind, 'skipped', {
        to: addressFor(kind),
        detail: `The customer's address (${order.customerEmail}) is a reserved test address, so this order sends no emails. See docs/EMAIL.md.`,
      })
    }
    return
  }

  const context = {
    order,
    store: {
      name: site.storeName || 'Our store',
      contactEmail: site.contactEmail,
      accentColor: site.accentColor,
    },
    orderUrl: `${serverUrl()}/orders/${order.accessToken}`,
    adminUrl: `${serverUrl()}/admin/collections/orders/${order.id}`,
    paymentInstructions: settings.paymentInstructions,
  }

  for (const kind of due.send) {
    const to = addressFor(kind)
    if (!to) {
      payload.logger.info(
        `Order #${order.orderNumber}: no address for the new-order alert (set one in Checkout settings).`,
      )
      await log(kind, 'skipped', {
        detail:
          'No address to send it to. Fill in Checkout settings → "Send new-order alerts to" or Site settings → Contact email.',
      })
      continue
    }
    const email = renderOrderEmail(kind, context)
    try {
      await payload.sendEmail({
        to,
        subject: email.subject,
        html: email.html,
        text: email.text,
        // Customers reply to the store; the owner replies to the customer.
        replyTo: kind === 'new_order' ? order.customerEmail : site.contactEmail || undefined,
      })
      await log(kind, 'sent', { to, subject: email.subject })
    } catch (error) {
      payload.logger.error({
        err: error,
        msg: `Could not send the ${kind} email for order #${order.orderNumber}`,
      })
      const message = error instanceof Error ? error.message : String(error)
      await log(kind, 'failed', {
        to,
        subject: email.subject,
        detail: `${message.slice(0, 500)}\nCheck the SMTP settings (docs/EMAIL.md), then contact the customer yourself.`,
      })
    }
  }
}
