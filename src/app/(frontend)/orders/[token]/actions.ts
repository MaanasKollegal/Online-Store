'use server'

/**
 * "Pay now" on a card order's page: (re)open Stripe's payment page.
 *
 * Used when the customer left the payment page ("Back" on Stripe, closed the
 * tab) or it couldn't be opened. The token in the form is the same secret as
 * in the page URL, so only someone who can see the order can use it; the
 * order must still be an unpaid, open card order.
 */
import { redirect } from 'next/navigation'

import { looksLikeAccessToken } from '@/lib/orders/token'
import { startPaymentFor } from '@/lib/payments'
import { getPayloadClient } from '@/lib/queries'

export async function payNow(formData: FormData): Promise<void> {
  const token = formData.get('token')
  if (typeof token !== 'string' || !looksLikeAccessToken(token)) redirect('/')

  const payload = await getPayloadClient()
  const { docs } = await payload.find({
    collection: 'orders',
    where: { accessToken: { equals: token } },
    limit: 1,
    depth: 0,
    pagination: false,
  })
  const order = docs[0]
  if (!order) redirect('/')

  if (order.paymentMethod === 'stripe') {
    const payment = await startPaymentFor(payload, order)
    if (payment.kind === 'redirect') redirect(payment.url)
    if (payment.kind === 'failed') redirect(`/orders/${token}?payment=failed`)
  }
  redirect(`/orders/${token}`)
}
