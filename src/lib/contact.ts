/**
 * Shared definitions for the Contact form: topics and length limits.
 *
 * No server imports here, so the same constants are used by
 *   - the `contact-messages` collection (src/collections/ContactMessages.ts),
 *   - the form in the browser (maxLength attributes, topic dropdown),
 *   - the server action that validates and saves a message.
 */

/** Options for the "What is it about?" dropdown. `value` is what gets stored. */
export const CONTACT_TOPICS = [
  { label: 'An order I placed', value: 'order' },
  { label: 'A product', value: 'product' },
  { label: 'Delivery or pickup', value: 'delivery' },
  { label: 'A return or exchange', value: 'return' },
  { label: 'A custom or bulk order', value: 'custom' },
  { label: 'Something else', value: 'other' },
] as const

export type ContactTopic = (typeof CONTACT_TOPICS)[number]['value']

/** Maximum lengths, enforced in the browser, in the server action and in the database. */
export const CONTACT_LIMITS = {
  name: 100,
  email: 254, // the longest valid email address
  phone: 30,
  orderNumber: 40,
  message: 5000,
  /** Shortest message accepted, to filter out empty "hi" spam. */
  messageMin: 10,
} as const

/** Workflow states an admin can set on a message (sidebar of the message in the admin). */
export const CONTACT_STATUSES = [
  { label: 'New', value: 'new' },
  { label: 'Replied', value: 'replied' },
  { label: 'Closed', value: 'closed' },
] as const
