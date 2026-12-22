'use client'

/**
 * Admin sidebar field on a card (Stripe) order: a link to the payment in the
 * Stripe Dashboard, where refunds and disputes are handled.
 *
 * Reads the hidden Stripe fields from the edit form, like CustomerLinkField.
 */
import { useFormFields } from '@payloadcms/ui'

export function StripePaymentLink() {
  const paymentIntent = useFormFields(([fields]) => fields.stripePaymentIntentId?.value)
  const livemode = useFormFields(([fields]) => fields.stripeLivemode?.value) === true

  const base = `https://dashboard.stripe.com/${livemode ? '' : 'test/'}payments`
  return (
    <div className="field-type" style={{ marginBottom: 'var(--base)' }}>
      <span className="field-label">Card payment (Stripe)</span>
      {typeof paymentIntent === 'string' && paymentIntent ? (
        <>
          {/* A block of its own: the label is an inline span. */}
          <div>
            <a href={`${base}/${paymentIntent}`} target="_blank" rel="noopener noreferrer">
              View in Stripe{livemode ? '' : ' (test mode)'}
            </a>
          </div>
          <p className="field-description" style={{ marginTop: 4 }}>
            Refund from Stripe; this order then shows the payment as refunded.
          </p>
        </>
      ) : (
        <p className="field-description" style={{ marginTop: 0 }}>
          Not paid yet. The customer can pay from their order page; this order is marked paid
          automatically when Stripe confirms.
        </p>
      )}
    </div>
  )
}
