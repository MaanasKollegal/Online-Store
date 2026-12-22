/**
 * Checkout settings: "Stripe: connected in test mode" (or what's missing).
 *
 * A React Server Component (no 'use client'): Payload renders it on the
 * server, so it can read STRIPE_* from the environment without the keys ever
 * reaching the browser. Only the yes/no summary is sent.
 */
import { describeStripeStatus, stripeStatus } from '@/lib/payments/stripe/config'

export function StripeStatusField() {
  const status = stripeStatus()
  const ok = status.ready && status.webhookSecret
  return (
    <div className="field-type" style={{ marginBottom: 'var(--base)' }}>
      <span className="field-label">Stripe</span>
      <p
        style={{
          margin: 0,
          padding: '10px 12px',
          borderRadius: 'var(--style-radius-s)',
          background: ok ? 'var(--theme-success-50)' : 'var(--theme-warning-50)',
          color: ok ? 'var(--theme-success-800)' : 'var(--theme-warning-800)',
        }}
      >
        {describeStripeStatus(status)}
      </p>
    </div>
  )
}
