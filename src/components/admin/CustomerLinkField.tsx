'use client'

/**
 * Admin sidebar field on an order: the customer's private order link.
 *
 * Guests have no account; this link (/orders/<token>) is how they see their
 * order and its status. Until order emails arrive (Phase 4), the owner can
 * copy it here and text or email it to the customer.
 *
 * A Payload "ui" field: it stores nothing, it only renders. It reads the
 * order's hidden `accessToken` from the edit form's state with
 * `useFormFields` (hidden fields are still part of the form).
 */
import { CopyToClipboard, useFormFields } from '@payloadcms/ui'

export function CustomerLinkField() {
  const token = useFormFields(([fields]) => fields.accessToken?.value)
  if (typeof token !== 'string' || !token) return null

  // NEXT_PUBLIC_ variables are inlined into the browser bundle at build time.
  const base = process.env.NEXT_PUBLIC_SERVER_URL || ''
  const url = `${base}/orders/${token}`

  return (
    <div className="field-type" style={{ marginBottom: 'var(--base)' }}>
      <span className="field-label">Customer&apos;s order link</span>
      <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
        <a href={url} target="_blank" rel="noopener noreferrer">
          Open order page
        </a>
        <CopyToClipboard value={url} defaultMessage="Copy link" successMessage="Copied" />
      </div>
      <p className="field-description" style={{ marginTop: 4 }}>
        Private to this customer: send it to them so they can check their order. Anyone with the
        link can see the order.
      </p>
    </div>
  )
}
