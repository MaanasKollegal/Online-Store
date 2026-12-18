'use server'

/**
 * Checkout server action: the "Place order" button posts here.
 *
 * A Server Action is a server function that the browser calls with a POST
 * request (Next.js wires this up from `<form action={...}>`). Anyone can send
 * that POST directly, without our form, so this function trusts nothing it
 * receives: all the real checks happen in `placeOrder()`
 * (src/lib/orders/placeOrder.ts), which re-reads prices, stock and delivery
 * rules from the database. This file is the thin web layer around it:
 *
 *   1. read the bag from the cookie (never from the form),
 *   2. call placeOrder() with the submitted form,
 *   3. on success: empty the bag and go to the order page, or to Stripe's
 *      payment page for card orders,
 *   4. on failure: hand the messages and the typed values back to the form.
 *
 * Works with and without JavaScript: with JS the form shows the returned
 * state in place; without JS Next.js re-renders the checkout page with it.
 */
import { refresh } from 'next/cache'
import { redirect } from 'next/navigation'

import { CHECKOUT_FIELDS } from '@/lib/checkout/schema'
import { readCart, writeCart } from '@/lib/cart/server'
import { placeOrder } from '@/lib/orders/placeOrder'
import { getPayloadClient } from '@/lib/queries'
import type { CheckoutFormValues, CheckoutState } from '@/components/checkout/shared'

/**
 * Fields echoed back after a failed attempt. `expectedTotal` and `checkoutId`
 * are left out: the form always renders those from fresh data.
 */
const ECHOED_FIELDS = CHECKOUT_FIELDS.filter(
  (field) => field !== 'expectedTotal' && field !== 'checkoutId',
)

/** Copy the customer's own input (strings only, length-capped) so the form can show it again. */
const echoValues = (formData: FormData): CheckoutFormValues => {
  const values: CheckoutFormValues = {}
  for (const field of ECHOED_FIELDS) {
    const value = formData.get(field)
    if (typeof value === 'string') values[field] = value.slice(0, 500)
  }
  return values
}

export async function placeOrderAction(
  previous: CheckoutState,
  formData: FormData,
): Promise<CheckoutState> {
  const [payload, cart] = await Promise.all([getPayloadClient(), readCart()])
  // Plain HTML cannot update the fee or payment button as the shopper changes
  // options. Show the new choices once before accepting a final submission.
  const reviewOnly =
    formData.has('staticCheckout') &&
    (previous.code !== 'review' ||
      previous.values?.deliveryMethod !== formData.get('deliveryMethod') ||
      previous.values?.paymentMethod !== formData.get('paymentMethod'))
  const result = await placeOrder(payload, { cart, form: formData, reviewOnly })

  if (result.ok) {
    // A retry may arrive after the shopper has started another bag.
    if (result.created) await writeCart([])

    // `redirect()` works by throwing a special error, so it must not sit
    // inside a try/catch. In a Server Action it becomes a client-side
    // navigation (or a 303 redirect for a no-JavaScript form post).
    if (result.payment.kind === 'redirect') redirect(result.payment.url)
    // Card payment page couldn't be opened: the order is saved, and its page
    // explains and offers "Pay now".
    if (result.payment.kind === 'failed') {
      redirect(`/orders/${result.order.accessToken}?placed=1&payment=failed`)
    }
    redirect(`/orders/${result.order.accessToken}?placed=1`)
  }

  // Reload changed options and prices. The next submit still validates them.
  if (
    result.code === 'total_changed' ||
    result.fieldErrors?.deliveryMethod ||
    result.fieldErrors?.paymentMethod
  ) {
    refresh()
  }

  return {
    attempt: previous.attempt + 1,
    code: result.code,
    message: result.fieldErrors?.paymentMethod
      ? 'Payment options changed. Review how you’ll pay before continuing.'
      : result.message,
    fieldErrors: result.fieldErrors,
    values: echoValues(formData),
  }
}
