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
 * or missing signature, 413 for a body over 1 MB, 500 if handling failed so
 * that Stripe retries the event later (for up to three days). The handlers
 * are safe to repeat (fulfill.ts).
 *
 * SECURITY, in the order the checks run:
 *   1. no `Stripe-Signature` header → 400 before reading the body, so junk
 *      requests cost almost nothing;
 *   2. the body is read as raw bytes with a 1 MB cap (Stripe's events are a
 *      few KB), so nobody can make the server buffer a huge upload just to
 *      have it rejected;
 *   3. `constructEvent()` checks the HMAC signature over those exact bytes
 *      and that the timestamp is less than 5 minutes old (Stripe's default
 *      tolerance), which stops replays of old, captured events;
 *   4. the handlers then trust nothing in the event beyond what the
 *      signature proves: the order must be a card order whose saved
 *      Checkout Session matches, in the same live/test mode, and Stripe must
 *      have charged exactly the order's total in USD (fulfill.ts).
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

  const signature = request.headers.get('stripe-signature')
  if (!signature) return Response.json({ error: 'Invalid signature.' }, { status: 400 })

  const body = await readBodyWithLimit(request, MAX_WEBHOOK_BYTES)
  if (!body) return Response.json({ error: 'Request body too large.' }, { status: 413 })

  let event
  try {
    // Raw bytes, not a decoded string: the signature covers the exact bytes.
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

/**
 * Largest webhook body accepted. Stripe's event payloads are a few kilobytes
 * (the objects inside aren't expanded); 1 MB leaves plenty of headroom.
 */
const MAX_WEBHOOK_BYTES = 1024 * 1024

/**
 * The request body as bytes, or null if it is (or claims to be) larger than
 * `limit`. Reads the stream chunk by chunk and stops as soon as the limit is
 * passed, so a client can't make the server hold an unbounded upload, even
 * one that lies about its Content-Length or doesn't send one.
 */
async function readBodyWithLimit(request: Request, limit: number): Promise<Buffer | null> {
  const declared = Number(request.headers.get('content-length'))
  if (Number.isFinite(declared) && declared > limit) return null
  if (!request.body) return Buffer.alloc(0)

  const reader = request.body.getReader()
  const chunks: Uint8Array[] = []
  let size = 0
  for (;;) {
    const { done, value } = await reader.read()
    if (done) break
    size += value.byteLength
    if (size > limit) {
      await reader.cancel()
      return null
    }
    chunks.push(value)
  }
  return Buffer.concat(chunks)
}
