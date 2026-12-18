/**
 * POST /api/stripe/webhook: where Stripe reports payment events.
 *
 * Registered in the Stripe Dashboard (Developers → Webhooks) for the live
 * site, or forwarded locally by the Stripe CLI:
 *
 *     stripe listen --forward-to localhost:3000/api/stripe/webhook
 *
 * Every request is checked against STRIPE_WEBHOOKS_SIGNING_SECRET: Stripe
 * signs the exact request body, so the body is read as raw text and only
 * parsed by `constructEvent()` after the signature matches. Anything else
 * (a forged request, a wrong secret) gets 400 and changes nothing.
 *
 * Responses: 200 once handled (or deliberately ignored), 400 for a bad
 * signature, 500 if handling failed so that Stripe retries the event later
 * (for up to three days). The handlers are safe to repeat (fulfill.ts).
 *
 * This route sits beside Payload's own /api/[...slug] route; Next.js picks
 * the more specific path, so it doesn't clash with Payload's REST API.
 */
import { getStripe } from '@/lib/payments/stripe/client'
import { stripeStatus } from '@/lib/payments/stripe/config'
import { handleStripeEvent } from '@/lib/payments/stripe/fulfill'
import { getPayloadClient } from '@/lib/queries'

export async function POST(request: Request): Promise<Response> {
  const secret = process.env.STRIPE_WEBHOOKS_SIGNING_SECRET?.trim()
  if (!secret || !stripeStatus().ready) {
    return Response.json({ error: 'Stripe webhooks are not set up on this site.' }, { status: 503 })
  }

  const body = await request.text()
  const signature = request.headers.get('stripe-signature') ?? ''

  let event
  try {
    event = getStripe().webhooks.constructEvent(body, signature, secret)
  } catch {
    return Response.json({ error: 'Invalid signature.' }, { status: 400 })
  }

  const payload = await getPayloadClient()
  try {
    const outcome = await handleStripeEvent(payload, event)
    payload.logger.info(`Stripe webhook ${event.type} (${event.id}): ${outcome}`)
    return Response.json({ received: true, outcome })
  } catch (error) {
    payload.logger.error({ err: error, msg: `Stripe webhook ${event.type} (${event.id}) failed` })
    return Response.json({ error: 'Could not process the event.' }, { status: 500 })
  }
}
