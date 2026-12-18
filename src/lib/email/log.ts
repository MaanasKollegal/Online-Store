/**
 * What happened to an order email, as stored in the Email log
 * (src/collections/OrderEmails.ts). Kept here, apart from the collection, so
 * the sending code and the tests can share it without loading Payload config.
 */
export const EMAIL_RESULTS = [
  { value: 'sent', label: 'Sent' },
  { value: 'failed', label: 'Failed' },
  { value: 'skipped', label: 'Not sent' },
] as const

export type EmailResult = (typeof EMAIL_RESULTS)[number]['value']
