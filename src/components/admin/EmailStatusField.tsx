/**
 * Checkout settings: whether order emails are really sent, and how.
 *
 * A React Server Component, like StripeStatusField: it reads SMTP_* and
 * EMAIL_FROM on the server, and only the one-line summary (never the
 * password) reaches the browser.
 */
import { describeEmailStatus, emailStatus } from '@/lib/email/config'

export function EmailStatusField() {
  const status = emailStatus()
  return (
    <div className="field-type" style={{ marginBottom: 'var(--base)' }}>
      <span className="field-label">Order emails</span>
      <p
        style={{
          margin: 0,
          padding: '10px 12px',
          borderRadius: 'var(--style-radius-s)',
          background: status.sending ? 'var(--theme-success-50)' : 'var(--theme-warning-50)',
          color: status.sending ? 'var(--theme-success-800)' : 'var(--theme-warning-800)',
        }}
      >
        {describeEmailStatus(status)}
      </p>
    </div>
  )
}
