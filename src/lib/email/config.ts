/**
 * Email settings from the environment (`.env`), and the Payload email adapter
 * built from them.
 *
 *   SMTP_HOST        e.g. smtp.gmail.com, smtp.resend.com, smtp.sendgrid.net
 *   SMTP_PORT        587 (STARTTLS, the default) or 465 (TLS from the start)
 *   SMTP_USER        the SMTP login (for many providers, your email address
 *                    or a fixed name such as "resend" or "apikey")
 *   SMTP_PASS        the SMTP password, app password or API key
 *   EMAIL_FROM       the sender customers see, e.g.
 *                    "Sample Store <orders@example.com>"
 *   EMAIL_REDIRECT_TO  optional, for testing: send every email to this
 *                    address instead of the real recipient
 *
 * Without SMTP_HOST, Payload's built-in console adapter is used: emails are
 * printed in the terminal running the server instead of being sent. That is
 * the development default, so nothing reaches a real inbox by accident.
 *
 * See docs/EMAIL.md for provider-by-provider setup.
 */
import { nodemailerAdapter } from '@payloadcms/email-nodemailer'
import type { EmailAdapter } from 'payload'

/** Environment variables, as a plain map so tests can pass `{}`. */
export type EmailEnv = Record<string, string | undefined>

export type EmailStatus =
  | { sending: true; host: string; from: string; redirectTo?: string }
  | { sending: false; reason: 'not_configured' | 'missing_from' }

/** "Sample Store <orders@example.com>" → name and address. */
export function parseFrom(from: string): { name: string; address: string } | null {
  const match = /^\s*(?:"?([^"<]*?)"?\s*)?<([^<>\s@]+@[^<>\s@]+)>\s*$/.exec(from)
  if (match) return { name: match[1]?.trim() ?? '', address: match[2] }
  const bare = from.trim()
  return /^[^<>\s@]+@[^<>\s@]+$/.test(bare) ? { name: '', address: bare } : null
}

export function emailStatus(env: EmailEnv = process.env): EmailStatus {
  const host = env.SMTP_HOST?.trim()
  if (!host) return { sending: false, reason: 'not_configured' }
  const from = env.EMAIL_FROM?.trim()
  if (!from || !parseFrom(from)) return { sending: false, reason: 'missing_from' }
  const redirectTo = env.EMAIL_REDIRECT_TO?.trim() || undefined
  return { sending: true, host, from, ...(redirectTo && { redirectTo }) }
}

/** Human-readable explanation for the admin (Checkout settings). */
export function describeEmailStatus(status: EmailStatus): string {
  if (status.sending) {
    return status.redirectTo
      ? `Sending through ${status.host} as ${status.from}, but every email goes to ${status.redirectTo} (EMAIL_REDIRECT_TO is set for testing).`
      : `Sending through ${status.host} as ${status.from}.`
  }
  return status.reason === 'missing_from'
    ? 'SMTP_HOST is set but EMAIL_FROM is missing or invalid (e.g. "Sample Store <orders@example.com>"). Emails are only printed in the server terminal.'
    : 'Not set up: emails are only printed in the server terminal. Add SMTP settings to .env to send them (see docs/EMAIL.md).'
}

/**
 * The adapter for payload.config.ts, or undefined (Payload then uses its
 * console adapter). Returning undefined rather than calling
 * nodemailerAdapter() without options matters: with no options it creates a
 * throwaway "Ethereal" test account over the network on every start.
 */
export function emailAdapter(env: EmailEnv = process.env): Promise<EmailAdapter> | undefined {
  const status = emailStatus(env)
  if (!status.sending) return undefined
  const from = parseFrom(status.from)!
  const port = Number(env.SMTP_PORT) || 587
  return nodemailerAdapter({
    defaultFromAddress: from.address,
    defaultFromName: from.name || from.address,
    overrideRecipientAddress: status.redirectTo,
    // Don't contact the SMTP server at startup: a wrong password should not
    // stop the store from starting. Failures show up in the log per email.
    skipVerify: true,
    transportOptions: {
      host: status.host,
      port,
      // 465 speaks TLS from the first byte; 587 and 25 upgrade with STARTTLS.
      secure: port === 465,
      auth: env.SMTP_USER ? { user: env.SMTP_USER, pass: env.SMTP_PASS ?? '' } : undefined,
      // A customer is never waiting on an email (they are sent after the
      // response), but don't let a dead server hold connections forever.
      connectionTimeout: 15_000,
      greetingTimeout: 15_000,
      socketTimeout: 30_000,
    },
  })
}
