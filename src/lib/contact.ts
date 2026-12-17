/**
 * Shared definitions for the Contact form: topics, length limits, spam-trap
 * settings, the validation rules and the types the form and the server share.
 *
 * No server imports here, so the same code is used by
 *   - the `contact-messages` collection (src/collections/ContactMessages.ts),
 *   - the form in the browser (maxLength attributes, topic dropdown, the
 *     shape of the state it renders),
 *   - the server code that validates and saves a message
 *     (src/lib/contactMessages.ts, called by src/app/(frontend)/contact/actions.ts).
 *
 * Keeping the rules in ONE place means the browser's maxLength, the server's
 * validation and the database's maxLength can never disagree.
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

/**
 * The topic used when none was sent. Same as the collection's `defaultValue`,
 * and the option the dropdown starts on: "Something else" is a safe guess
 * that never mislabels a message as being about an order when it isn't.
 */
export const DEFAULT_CONTACT_TOPIC: ContactTopic = 'other'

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

// -----------------------------------------------------------------------------
// Spam traps
// -----------------------------------------------------------------------------

/**
 * Two cheap, invisible checks that stop most automated spam without making
 * real shoppers solve a CAPTCHA. The form renders the fields; the server
 * (src/lib/contactMessages.ts) checks them.
 *
 * They are speed bumps, not security: a bot written specifically for this
 * store could get past both. They exist to stop the generic bots that crawl
 * the web filling in every form they find, which is nearly all contact-form
 * spam a small store gets.
 */
export const CONTACT_SPAM_TRAPS = {
  /**
   * Honeypot: a text field hidden from people (off screen, hidden from screen
   * readers, skipped by the Tab key). People never fill it in; form-filling
   * bots fill in every field they see in the HTML.
   *
   * Why "website" and not "company": browsers' autofill and password managers
   * recognise "company" / "organization" as an address field and may quietly
   * fill it in for a real shopper, who would then be treated as a bot and lose
   * their message. Nothing autofills a "website" field, but bots still love it.
   */
  honeypotField: 'website',
  /**
   * Hidden field holding the time the form was shown (milliseconds since
   * 1970, from the server's clock). Bots typically submit within a second of
   * loading a page; a person needs longer than this to type a message.
   */
  startedAtField: 'startedAt',
  /** Submissions sent sooner than this after the form was shown are treated as bots. */
  minFillMs: 3_000,
  /**
   * Submissions whose timestamp is older than this are treated as bots too:
   * it catches bots that saved a copy of the form once and keep re-sending it.
   *
   * Deliberately generous (3 days). A trap that trips is reported to the
   * sender as success, so a real shopper caught by it would lose their message
   * without knowing. A tab left open overnight must never count as "absurdly
   * old"; a copy of the page from last month can.
   */
  maxAgeMs: 3 * 24 * 60 * 60 * 1000,
} as const

// -----------------------------------------------------------------------------
// Validation
// -----------------------------------------------------------------------------

/** The fields a shopper fills in, in the order they appear on the form. */
export const CONTACT_FIELDS = ['name', 'email', 'phone', 'topic', 'orderNumber', 'message'] as const

export type ContactField = (typeof CONTACT_FIELDS)[number]

/** A valid message, ready to save: trimmed, with empty optional fields left out. */
export type ContactMessageInput = {
  name: string
  email: string
  phone?: string
  topic: ContactTopic
  orderNumber?: string
  message: string
}

/** What the shopper typed (trimmed), used to refill the form after an error. */
export type ContactFormValues = Record<ContactField, string>

/** One friendly error message per field that needs fixing. */
export type ContactFormErrors = Partial<Record<ContactField, string>>

export type ParsedContactForm =
  | { ok: true; data: ContactMessageInput }
  | { ok: false; errors: ContactFormErrors; values: ContactFormValues }

/**
 * Email check: the SAME pattern Payload uses for `email` fields
 * (node_modules/payload/dist/fields/validations.js). If ours were looser, an
 * address we accepted could be rejected by Payload on save, and the shopper
 * would see a vague "something went wrong" instead of "check your email".
 *
 * It rejects spaces, quotes, double dots and domains without a dot-something
 * ending, which catches the typos people really make ("jane@gmail",
 * "jane@gmail..com", "jane @gmail.com").
 */
export const EMAIL_PATTERN =
  /^(?!.*\.\.)[\w!#$%&'*+/=?^`{|}~-](?:[\w!#$%&'*+/=?^`{|}~.-]*[\w!#$%&'*+/=?^`{|}~-])?@[a-z0-9](?:[a-z0-9-]*[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]*[a-z0-9])?)*\.[a-z]{2,}$/i

/** True when `value` is one of the CONTACT_TOPICS values. */
export const isContactTopic = (value: string): value is ContactTopic =>
  CONTACT_TOPICS.some((topic) => topic.value === value)

/** Something parseContactForm can read: the browser's FormData, or a plain object (tests, scripts). */
export type ContactFormSource = FormData | Record<string, unknown>

/**
 * Read one field as a string. Anything that isn't a string (a missing field,
 * or a file a bot uploaded under a text field's name) counts as empty.
 *
 * FormData is detected by its `get` method rather than `instanceof FormData`,
 * so this also works with FormData objects created by another copy of the
 * class (Node's undici vs. a test environment's).
 */
export const readFormField = (source: ContactFormSource, name: string): string => {
  const raw =
    typeof (source as FormData).get === 'function'
      ? (source as FormData).get(name)
      : (source as Record<string, unknown>)[name]
  return typeof raw === 'string' ? raw : ''
}

/**
 * Browsers send line breaks in a <textarea> as "\r\n" (CRLF), but count them
 * as ONE character for `maxLength` and in the character counter. Without
 * turning them into "\n" first, a message of 4,990 characters with 20 line
 * breaks would arrive as 5,010 characters and be rejected as too long, even
 * though the form said it fit.
 */
const normaliseLineBreaks = (value: string) => value.replace(/\r\n?/g, '\n')

/** For one-line fields: trim, and squeeze runs of spaces/tabs/newlines into one space. */
const cleanLine = (value: string) => normaliseLineBreaks(value).replace(/\s+/g, ' ').trim()

/** "5000" → "5,000", so limits read naturally in error messages. */
const formatCount = (n: number) => n.toLocaleString('en-US')

/**
 * Validate a submitted contact form.
 *
 * Returns either `{ ok: true, data }`, ready to save, or
 * `{ ok: false, errors, values }`: one message per problem field, written for
 * shoppers (what to do, not what went wrong in code), plus the cleaned-up
 * values so the form can be refilled and nobody has to retype a long message.
 *
 * Pure (no database, no clock): runs the same in tests, on the server and,
 * if ever wanted, in the browser.
 *
 * What it does, field by field:
 *   - trims every field; one-line fields also collapse repeated spaces;
 *   - optional fields (phone, order number) become `undefined` when empty,
 *     so the database stores "nothing" rather than an empty string;
 *   - name, email and message are required; email must look like an address;
 *   - topic must be one of CONTACT_TOPICS (empty means "Something else");
 *   - every CONTACT_LIMITS length is enforced, plus the message's minimum.
 */
export function parseContactForm(source: ContactFormSource): ParsedContactForm {
  const values: ContactFormValues = {
    name: cleanLine(readFormField(source, 'name')),
    email: cleanLine(readFormField(source, 'email')),
    phone: cleanLine(readFormField(source, 'phone')),
    topic: cleanLine(readFormField(source, 'topic')),
    orderNumber: cleanLine(readFormField(source, 'orderNumber')),
    message: normaliseLineBreaks(readFormField(source, 'message')).trim(),
  }
  const errors: ContactFormErrors = {}

  // Name
  if (!values.name) {
    errors.name = 'Please tell us your name.'
  } else if (values.name.length > CONTACT_LIMITS.name) {
    errors.name = `Please shorten your name to ${formatCount(CONTACT_LIMITS.name)} characters or fewer.`
  }

  // Email (length first: a 300-character "address" gets the clearer message)
  if (!values.email) {
    errors.email = 'Please enter your email address, so we can reply to you.'
  } else if (values.email.length > CONTACT_LIMITS.email) {
    errors.email = `That email address is too long. Please check it (${formatCount(CONTACT_LIMITS.email)} characters at most).`
  } else if (!EMAIL_PATTERN.test(values.email)) {
    errors.email =
      'That email address doesn’t look quite right. Please check it, e.g. name@example.com.'
  }

  // Phone (optional)
  if (values.phone.length > CONTACT_LIMITS.phone) {
    errors.phone = `Please shorten the phone number to ${formatCount(CONTACT_LIMITS.phone)} characters or fewer.`
  }

  // Topic: empty falls back to the default (an old copy of the page, or a
  // browser that didn't send it); anything else must be on the list, which
  // also stops arbitrary text reaching the database's select column.
  const topic = values.topic || DEFAULT_CONTACT_TOPIC
  if (!isContactTopic(topic)) {
    errors.topic = 'Please choose a topic from the list.'
  }

  // Order number (optional)
  if (values.orderNumber.length > CONTACT_LIMITS.orderNumber) {
    errors.orderNumber = `Order numbers are at most ${formatCount(CONTACT_LIMITS.orderNumber)} characters. Please check it.`
  }

  // Message
  if (!values.message) {
    errors.message = 'Please write your message.'
  } else if (values.message.length < CONTACT_LIMITS.messageMin) {
    errors.message = `Please tell us a little more (at least ${formatCount(CONTACT_LIMITS.messageMin)} characters), so we can help.`
  } else if (values.message.length > CONTACT_LIMITS.message) {
    errors.message = `Your message is ${formatCount(values.message.length)} characters long. Please shorten it to ${formatCount(CONTACT_LIMITS.message)} or fewer, or send it in two parts.`
  }

  // `isContactTopic(topic)` is repeated so TypeScript knows `topic` is a
  // ContactTopic below (an `errors` check alone doesn't narrow the type).
  if (Object.keys(errors).length > 0 || !isContactTopic(topic)) {
    return { ok: false, errors, values }
  }

  return {
    ok: true,
    data: {
      name: values.name,
      email: values.email,
      phone: values.phone || undefined,
      topic,
      orderNumber: values.orderNumber || undefined,
      message: values.message,
    },
  }
}

/** A valid message as form values (empty strings for missing optional fields), to refill the form. */
export const toContactFormValues = (data: ContactMessageInput): ContactFormValues => ({
  name: data.name,
  email: data.email,
  phone: data.phone ?? '',
  topic: data.topic,
  orderNumber: data.orderNumber ?? '',
  message: data.message,
})

// -----------------------------------------------------------------------------
// What the server tells the form
// -----------------------------------------------------------------------------

/**
 * The result of one submission, as the form receives it from the server
 * action. Only what the page needs to render goes in here: never database
 * records (Next.js serialises the whole object into the response).
 *
 * Every result has a fresh `submissionId`. The form uses it as a React `key`
 * so the fields are re-created with the returned values after each attempt
 * (see src/components/ContactForm.tsx for why that's needed).
 *
 *   success       Saved (or silently dropped as spam, which looks identical).
 *                 `nextStartedAt` is the server time to use as the spam-trap
 *                 timestamp if the shopper chooses "Send another message".
 *   invalid       Some fields need fixing: `errors` per field, `values` to refill.
 *   rate-limited  Too many messages from this address recently; try later.
 *   error         Something broke on our side; the shopper can try again.
 *
 * The failures carry `values` and the submitted `startedAt`, so the form is
 * refilled exactly as it was and the spam-trap clock keeps running from when
 * the page was first shown (a shopper fixing a typo in 2 seconds must not be
 * mistaken for a bot).
 */
export type ContactSubmitResult =
  | {
      status: 'success'
      submissionId: string
      name: string
      email: string
      nextStartedAt: number
    }
  | {
      status: 'invalid'
      submissionId: string
      errors: ContactFormErrors
      values: ContactFormValues
      startedAt: string
    }
  | {
      status: 'rate-limited'
      submissionId: string
      message: string
      retryAfterSeconds: number
      values: ContactFormValues
      startedAt: string
    }
  | {
      status: 'error'
      submissionId: string
      message: string
      values: ContactFormValues
      startedAt: string
    }

/** The form's state: nothing sent yet (`idle`), or the result of the last attempt. */
export type ContactFormState = { status: 'idle' } | ContactSubmitResult
