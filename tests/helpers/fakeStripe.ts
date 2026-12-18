/**
 * A tiny in-memory stand-in for the Stripe API, for tests.
 *
 * It plugs into the real Stripe SDK through the SDK's own `httpClient`
 * option, so the code under test builds real requests (form-encoded, with
 * the real parameter names) and parses real-shaped responses; only the
 * network is replaced. Nothing ever reaches api.stripe.com and no real key
 * is used.
 *
 * Supports what the store uses: create and retrieve Checkout Sessions. Tests
 * can then mark a session paid or expired and build signed webhook events.
 */
import Stripe from 'stripe'

export const FAKE_SECRET_KEY = 'sk_test_fakeKeyForTestsOnly000'
export const FAKE_WEBHOOK_SECRET = 'whsec_fakeSecretForTestsOnly000'

type FakeSession = {
  id: string
  object: 'checkout.session'
  url: string | null
  status: 'open' | 'complete' | 'expired'
  payment_status: 'unpaid' | 'paid' | 'no_payment_required'
  amount_total: number
  currency: string
  metadata: Record<string, string>
  client_reference_id: string | null
  customer_email: string | null
  payment_intent: string | null
  livemode: boolean
  success_url: string | null
  cancel_url: string | null
  expires_at: number | null
}

export type FakeStripe = {
  stripe: Stripe
  sessions: Map<string, FakeSession>
  /** Every API call: method, path and the decoded form parameters. */
  requests: { method: string; path: string; params: URLSearchParams }[]
  /** Make the next API call fail as if Stripe were down. */
  failNext: () => void
  /** Pretend the customer paid on Stripe's page. */
  pay: (sessionId: string, overrides?: Partial<FakeSession>) => FakeSession
  /** Pretend the payment page timed out. */
  expire: (sessionId: string) => FakeSession
  /** A webhook request body + Stripe-Signature header for an event. */
  signedEvent: (type: string, object: unknown) => { body: string; signature: string }
}

const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } })

// Orders survive between tests, so their session and PaymentIntent IDs must
// stay unique even when the in-memory Stripe client is replaced.
let counter = 0

export function createFakeStripe(): FakeStripe {
  const sessions = new Map<string, FakeSession>()
  const requests: FakeStripe['requests'] = []
  let failNext = false

  const fakeFetch = async (input: string | URL | Request, init?: RequestInit) => {
    const url = new URL(
      typeof input === 'string' ? input : input instanceof URL ? input : input.url,
    )
    const method = (init?.method ?? 'GET').toUpperCase()
    const params = new URLSearchParams(
      method === 'GET' ? url.search : typeof init?.body === 'string' ? init.body : '',
    )
    requests.push({ method, path: url.pathname, params })

    if (failNext) {
      failNext = false
      return json(500, { error: { type: 'api_error', message: 'Fake Stripe is down.' } })
    }

    if (method === 'POST' && url.pathname === '/v1/checkout/sessions') {
      counter += 1
      const id = `cs_test_fake${String(counter).padStart(8, '0')}abcdef`
      // Add up line_items[i][price_data][unit_amount] × line_items[i][quantity].
      let total = 0
      for (let i = 0; params.has(`line_items[${i}][quantity]`); i++) {
        total +=
          Number(params.get(`line_items[${i}][price_data][unit_amount]`)) *
          Number(params.get(`line_items[${i}][quantity]`))
      }
      const session: FakeSession = {
        id,
        object: 'checkout.session',
        url: `https://checkout.stripe.com/c/pay/${id}`,
        status: 'open',
        payment_status: 'unpaid',
        amount_total: total,
        currency: 'usd',
        metadata: {
          orderId: params.get('metadata[orderId]') ?? '',
          orderNumber: params.get('metadata[orderNumber]') ?? '',
        },
        client_reference_id: params.get('client_reference_id'),
        customer_email: params.get('customer_email'),
        payment_intent: null,
        livemode: false,
        success_url: params.get('success_url'),
        cancel_url: params.get('cancel_url'),
        expires_at: Number(params.get('expires_at')) || null,
      }
      sessions.set(id, session)
      return json(200, session)
    }

    const retrieve = /^\/v1\/checkout\/sessions\/([^/]+)$/.exec(url.pathname)
    if (method === 'GET' && retrieve) {
      const session = sessions.get(decodeURIComponent(retrieve[1]))
      return session
        ? json(200, session)
        : json(404, { error: { type: 'invalid_request_error', message: 'No such session' } })
    }

    return json(404, {
      error: { type: 'invalid_request_error', message: `Fake: ${method} ${url.pathname}` },
    })
  }

  const stripe = new Stripe(FAKE_SECRET_KEY, {
    httpClient: Stripe.createFetchHttpClient(fakeFetch as typeof fetch),
    maxNetworkRetries: 0,
  })

  const update = (sessionId: string, changes: Partial<FakeSession>) => {
    const session = sessions.get(sessionId)
    if (!session) throw new Error(`Fake Stripe has no session ${sessionId}`)
    Object.assign(session, changes)
    return session
  }

  return {
    stripe,
    sessions,
    requests,
    failNext: () => {
      failNext = true
    },
    pay: (sessionId, overrides = {}) =>
      update(sessionId, {
        status: 'complete',
        payment_status: 'paid',
        payment_intent: `pi_test_${sessionId.slice(-12)}`,
        url: null,
        ...overrides,
      }),
    expire: (sessionId) => update(sessionId, { status: 'expired', url: null }),
    signedEvent: (type, object) => {
      counter += 1
      const body = JSON.stringify({
        id: `evt_test_fake${counter}`,
        object: 'event',
        type,
        api_version: Stripe.API_VERSION,
        created: Math.floor(Date.now() / 1000),
        livemode: false,
        data: { object },
      })
      const signature = stripe.webhooks.generateTestHeaderString({
        payload: body,
        secret: FAKE_WEBHOOK_SECRET,
      })
      return { body, signature }
    },
  }
}
