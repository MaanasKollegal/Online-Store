'use client'

/**
 * The Contact form on /contact.
 *
 * A Client Component because it shows the server's answer without a page
 * reload (errors next to each field, "Sending…", the thank-you panel) and
 * moves keyboard focus to that answer. All checking happens on the server, in
 * the `sendContactMessage` server action (src/app/(frontend)/contact/actions.ts
 * → src/lib/contactMessages.ts).
 *
 * ## Works without JavaScript
 *
 * `<form action={serverAction}>` is a real HTML form. If JavaScript hasn't
 * loaded (slow phone connection) or is turned off, the browser posts it
 * normally and Next.js answers with the whole page rendered with the result:
 * same errors, same thank-you panel. With JavaScript, React sends it in the
 * background instead. Either way the server sees the same request.
 *
 * `noValidate` turns off the browser's own pop-up bubbles ("Please fill in
 * this field"), which look different in every browser and can't be styled,
 * so every error comes from the server, worded the same way, with or without
 * JavaScript. `required`, `type="email"` and `maxLength` are still set: they
 * tell screen readers which fields are required, give phones the right
 * keyboard, and stop typing past the limit.
 *
 * ## Keeping what the shopper typed after an error
 *
 * React 19 RESETS a form after its action finishes (like a fresh page), so
 * uncontrolled fields would be emptied even when the server said "please fix
 * your email". The fix used here (the pattern from Next.js's own guide,
 * node_modules/next/dist/docs/01-app/02-guides/interactive-apps.md):
 *   - every result from the server has a new `submissionId`;
 *   - the fields sit inside `<div key={submissionId}>`, so after each attempt
 *     React throws the old inputs away and creates new ones;
 *   - the new inputs start from `defaultValue={values.x}`, the text the
 *     server sent back. When React's reset then runs, it resets each field to
 *     its default value, which IS the shopper's text.
 * (Simply updating `defaultValue` without the key isn't enough: React doesn't
 * update a <select>'s default after it first renders, so the topic would jump
 * back to the first option.)
 *
 * ## Accessibility
 *
 *   - Every field has a visible <label>; hints and errors are linked to the
 *     field with `aria-describedby`, and invalid fields get `aria-invalid`.
 *   - After a failed attempt an error summary appears at the top and receives
 *     focus, so screen-reader and keyboard users hear what went wrong; each
 *     error in it links to its field (the GOV.UK "error summary" pattern).
 *   - The thank-you panel is a `role="status"` region, and its heading
 *     receives focus (the button that had focus no longer exists).
 */
import Link from 'next/link'
import {
  useActionState,
  useEffect,
  useRef,
  useState,
  type MouseEvent,
  type ReactNode,
  type RefObject,
} from 'react'

import { sendContactMessage } from '@/app/(frontend)/contact/actions'
import { cn } from '@/lib/cn'
import {
  CONTACT_FIELDS,
  CONTACT_LIMITS,
  CONTACT_SPAM_TRAPS,
  CONTACT_TOPICS,
  DEFAULT_CONTACT_TOPIC,
  type ContactField,
  type ContactFormErrors,
  type ContactFormState,
  type ContactTopic,
} from '@/lib/contact'

type ContactFormProps = {
  /**
   * Server time (ms) when the page was rendered: the start of the spam-trap
   * clock. Comes from the server so it is on the same clock as the check (a
   * visitor's computer clock may be minutes off).
   */
  startedAt: number
  /** Topic to preselect, e.g. from /contact?topic=order. */
  defaultTopic?: ContactTopic
}

/**
 * The form, plus "Send another message".
 *
 * `useActionState` has no "start over" function, so sending another message
 * mounts a brand-new copy of the form (a new `key`), whose state begins at
 * `idle` again. Its spam-trap clock starts at the server time of the last
 * successful send.
 */
export function ContactForm({ startedAt, defaultTopic = DEFAULT_CONTACT_TOPIC }: ContactFormProps) {
  const [round, setRound] = useState({ id: 0, startedAt })

  return (
    <ContactFormRound
      key={round.id}
      startedAt={round.startedAt}
      defaultTopic={defaultTopic}
      focusFirstField={round.id > 0}
      onSendAnother={(nextStartedAt) =>
        setRound((current) => ({ id: current.id + 1, startedAt: nextStartedAt }))
      }
    />
  )
}

const INITIAL_STATE: ContactFormState = { status: 'idle' }

/** Element ids. Fixed (not `useId`) so the error summary's `#contact-email` links are readable; there is one form per page. */
const fieldId = (field: ContactField) => `contact-${field}`
const hintId = (field: ContactField) => `contact-${field}-hint`
const errorId = (field: ContactField) => `contact-${field}-error`

function ContactFormRound({
  startedAt,
  defaultTopic,
  focusFirstField,
  onSendAnother,
}: {
  startedAt: number
  defaultTopic: ContactTopic
  focusFirstField: boolean
  onSendAnother: (nextStartedAt: number) => void
}) {
  // `pending` is true while the server action runs (JavaScript only).
  const [state, formAction, pending] = useActionState(sendContactMessage, INITIAL_STATE)

  const summaryRef = useRef<HTMLDivElement>(null)
  const successHeadingRef = useRef<HTMLHeadingElement>(null)
  const nameRef = useRef<HTMLInputElement>(null)

  // Move focus to the server's answer. Runs after every result (each is a new
  // object), and also on first load when the page was rendered with a result
  // after a no-JavaScript submission.
  useEffect(() => {
    if (state.status === 'success') successHeadingRef.current?.focus()
    else if (state.status !== 'idle') summaryRef.current?.focus()
  }, [state])

  // After "Send another message", put the cursor in the first field: the
  // shopper just asked to write again.
  useEffect(() => {
    if (focusFirstField) nameRef.current?.focus()
  }, [focusFirstField])

  if (state.status === 'success') {
    return (
      <SuccessPanel
        name={state.name}
        email={state.email}
        headingRef={successHeadingRef}
        onSendAnother={() => onSendAnother(state.nextStartedAt)}
      />
    )
  }

  // What to show in the fields: the shopper's own text after a failed
  // attempt, otherwise empty (and the preselected topic).
  const values = state.status === 'idle' ? undefined : state.values
  const errors: ContactFormErrors = state.status === 'invalid' ? state.errors : {}
  // Keep the ORIGINAL spam-trap timestamp across attempts (see ContactSubmitResult).
  const startedAtValue = state.status === 'idle' ? String(startedAt) : state.startedAt
  const fieldsKey = state.status === 'idle' ? 'initial' : state.submissionId

  /** Props every visible field shares: name, id, and the error/hint wiring. */
  const fieldProps = (
    field: ContactField,
    { hasHint = false, className }: { hasHint?: boolean; className?: string } = {},
  ) => {
    const describedBy = [hasHint && hintId(field), errors[field] && errorId(field)]
      .filter(Boolean)
      .join(' ')
    return {
      id: fieldId(field),
      name: field,
      'aria-invalid': errors[field] ? true : undefined,
      'aria-describedby': describedBy || undefined,
      className: cn(inputClass, errors[field] && 'border-danger', className),
    }
  }

  return (
    <form action={formAction} noValidate className="space-y-6">
      {state.status !== 'idle' && <ProblemSummary state={state} summaryRef={summaryRef} />}

      <div key={fieldsKey} className="space-y-5">
        <div className="grid gap-5 sm:grid-cols-2">
          <Field field="name" label="Name" error={errors.name}>
            <input
              {...fieldProps('name')}
              ref={nameRef}
              type="text"
              autoComplete="name"
              required
              maxLength={CONTACT_LIMITS.name}
              defaultValue={values?.name ?? ''}
            />
          </Field>

          <Field field="email" label="Email" error={errors.email}>
            <input
              {...fieldProps('email', { hasHint: true })}
              type="email"
              inputMode="email"
              autoComplete="email"
              spellCheck={false}
              required
              maxLength={CONTACT_LIMITS.email}
              defaultValue={values?.email ?? ''}
            />
          </Field>
        </div>

        <div className="grid gap-5 sm:grid-cols-2">
          <Field field="phone" label="Phone" optional error={errors.phone}>
            <input
              {...fieldProps('phone', { hasHint: true })}
              type="tel"
              autoComplete="tel"
              maxLength={CONTACT_LIMITS.phone}
              defaultValue={values?.phone ?? ''}
            />
          </Field>

          <Field field="topic" label="What is it about?" error={errors.topic}>
            <select {...fieldProps('topic')} defaultValue={values?.topic || defaultTopic}>
              {CONTACT_TOPICS.map((topic) => (
                <option key={topic.value} value={topic.value}>
                  {topic.label}
                </option>
              ))}
            </select>
          </Field>
        </div>

        <Field field="orderNumber" label="Order number" optional error={errors.orderNumber}>
          <input
            {...fieldProps('orderNumber', { hasHint: true, className: 'sm:max-w-xs' })}
            type="text"
            autoComplete="off"
            spellCheck={false}
            maxLength={CONTACT_LIMITS.orderNumber}
            defaultValue={values?.orderNumber ?? ''}
          />
        </Field>

        <Field field="message" label="Message" error={errors.message}>
          <MessageBox
            {...fieldProps('message', { hasHint: true })}
            defaultValue={values?.message ?? ''}
          />
        </Field>

        {/* Spam trap 1: when the form was shown (server time). */}
        <input type="hidden" name={CONTACT_SPAM_TRAPS.startedAtField} value={startedAtValue} />

        {/*
          Spam trap 2, the honeypot: a field people never see or reach, so only
          bots fill it in.
            - Moved off screen rather than `display: none`, because some bots
              skip fields that are obviously hidden.
            - `aria-hidden` keeps screen readers from announcing it, and
              `tabIndex={-1}` keeps the Tab key from landing in it.
            - autoComplete="off" and the password-manager opt-outs
              (1Password: data-1p-ignore, LastPass: data-lpignore) stop tools
              from filling it in on a real shopper's behalf.
          The label still says what to do, just in case someone reaches it.
        */}
        <div aria-hidden="true" className="absolute -left-[9999px] h-px w-px overflow-hidden">
          <label htmlFor="contact-website">Leave this field empty</label>
          <input
            id="contact-website"
            type="text"
            name={CONTACT_SPAM_TRAPS.honeypotField}
            tabIndex={-1}
            autoComplete="off"
            data-1p-ignore=""
            data-lpignore="true"
            defaultValue=""
          />
        </div>
      </div>

      <div className="space-y-3">
        {/* Disabled while sending so a double click can't send the message twice. */}
        <button type="submit" className="btn w-full sm:w-auto" disabled={pending}>
          {pending ? 'Sending…' : 'Send message'}
        </button>
        <p className="text-sm text-muted">
          We only use your details to reply to you. See our{' '}
          <Link href="/privacy" className="underline">
            privacy policy
          </Link>
          .
        </p>
      </div>
    </form>
  )
}

// -----------------------------------------------------------------------------
// Pieces
// -----------------------------------------------------------------------------

const inputClass =
  'block w-full rounded-[10px] border border-line bg-surface px-4 py-3 text-base text-ink shadow-sm transition placeholder:text-muted focus:border-accent'

/** Hint text under each label, for the fields that have one. */
const HINTS: Partial<Record<ContactField, string>> = {
  email: 'We’ll reply to this address.',
  phone: 'Only if you’d like us to call or text you back.',
  orderNumber: 'If it’s about an order. You’ll find it in your order confirmation.',
  message: `At least ${CONTACT_LIMITS.messageMin} characters.`,
}

/**
 * Label, hint, error message and the field itself, in the order screen
 * readers and eyes expect: the error sits between the label and the field,
 * right where the shopper is looking.
 */
function Field({
  field,
  label,
  optional = false,
  error,
  children,
}: {
  field: ContactField
  label: string
  optional?: boolean
  error?: string
  children: ReactNode
}) {
  const hint = HINTS[field]
  return (
    <div>
      <label htmlFor={fieldId(field)} className="mb-1 block font-semibold">
        {label}
        {optional && <span className="font-normal text-muted"> (optional)</span>}
      </label>
      {hint && (
        <p id={hintId(field)} className="mb-1.5 text-sm text-muted">
          {hint}
        </p>
      )}
      {error && (
        <p id={errorId(field)} className="mb-1.5 text-sm font-semibold text-danger">
          <span className="sr-only">Error: </span>
          {error}
        </p>
      )}
      {children}
    </div>
  )
}

/**
 * The message box with a character counter.
 *
 * The <textarea> stays uncontrolled (React doesn't own its value, see "Keeping
 * what the shopper typed" above); `onChange` only updates the count. The
 * counter is `aria-hidden` because a screen reader would otherwise read it
 * after every keystroke; `maxLength` already stops typing at the limit.
 */
function MessageBox({
  defaultValue,
  className,
  ...props
}: {
  id: string
  name: string
  defaultValue: string
  className: string
  'aria-invalid'?: boolean
  'aria-describedby'?: string
}) {
  const [length, setLength] = useState(defaultValue.length)
  const nearLimit = length > CONTACT_LIMITS.message * 0.9

  return (
    <>
      <textarea
        {...props}
        required
        rows={7}
        maxLength={CONTACT_LIMITS.message}
        defaultValue={defaultValue}
        onChange={(event) => setLength(event.currentTarget.value.length)}
        className={cn(className, 'min-h-40 resize-y')}
      />
      <p
        aria-hidden="true"
        className={cn('mt-1 text-right text-xs text-muted', nearLimit && 'text-warning')}
      >
        {length.toLocaleString('en-US')} / {CONTACT_LIMITS.message.toLocaleString('en-US')}
      </p>
    </>
  )
}

/**
 * Shown above the fields after a failed attempt, and focused (see the
 * effect in ContactFormRound) so it's announced and the page scrolls to it.
 *
 * Deliberately NOT `role="alert"`: moving focus to it already makes screen
 * readers read it, and doing both makes some read it twice (GOV.UK dropped
 * `role="alert"` from its error summary for this reason).
 */
function ProblemSummary({
  state,
  summaryRef,
}: {
  state: Exclude<ContactFormState, { status: 'idle' } | { status: 'success' }>
  summaryRef: RefObject<HTMLDivElement | null>
}) {
  const isInvalid = state.status === 'invalid'
  const heading = isInvalid ? 'Please check your message' : 'Your message wasn’t sent'

  return (
    <div
      ref={summaryRef}
      id="contact-form-problem"
      tabIndex={-1}
      aria-labelledby="contact-form-problem-heading"
      className="rounded-[10px] border-2 border-danger bg-danger/5 p-4"
    >
      <h2 id="contact-form-problem-heading" className="mb-2 text-lg text-danger">
        {heading}
      </h2>
      {isInvalid ? (
        <ul className="list-disc space-y-1 pl-5">
          {CONTACT_FIELDS.filter((field) => state.errors[field]).map((field) => (
            <li key={field}>
              <a
                href={`#${fieldId(field)}`}
                onClick={focusField}
                className="font-semibold text-danger underline"
              >
                {state.errors[field]}
              </a>
            </li>
          ))}
        </ul>
      ) : (
        <p>{state.message}</p>
      )}
    </div>
  )
}

/**
 * Clicking an error in the summary: jump to the field AND put the cursor in
 * it. A plain `#id` link only scrolls (and leaves the label off screen), so
 * this centres the field and focuses it. Without JavaScript the link still
 * scrolls to the field.
 */
function focusField(event: MouseEvent<HTMLAnchorElement>) {
  const id = event.currentTarget.hash.slice(1)
  const target = document.getElementById(id)
  if (!target) return
  event.preventDefault()
  target.scrollIntoView({ block: 'center' })
  target.focus({ preventScroll: true })
}

/**
 * Replaces the form once the message is sent.
 *
 * "Send another message" is a button in a tiny GET form pointing at
 * /contact: with JavaScript, `onSubmit` swaps in a fresh form without a
 * reload; without JavaScript, the browser simply loads /contact again.
 */
function SuccessPanel({
  name,
  email,
  headingRef,
  onSendAnother,
}: {
  name: string
  email: string
  headingRef: RefObject<HTMLHeadingElement | null>
  onSendAnother: () => void
}) {
  return (
    <div role="status" className="rounded-[10px] border border-success/30 bg-success/5 p-6">
      <h2
        ref={headingRef}
        tabIndex={-1}
        className="mb-2 text-2xl text-success"
      >
        Message sent
      </h2>
      <p className="mb-2">
        Thanks, {name}! We’ll reply to <strong className="break-all">{email}</strong> as soon as we
        can.
      </p>
      <p className="mb-5 text-sm text-muted">
        Spotted a mistake in your email address? Just send another message with the right one.
      </p>
      <form
        action="/contact"
        method="get"
        onSubmit={(event) => {
          event.preventDefault()
          onSendAnother()
        }}
      >
        <button type="submit" className="btn btn-outline">
          Send another message
        </button>
      </form>
    </div>
  )
}
