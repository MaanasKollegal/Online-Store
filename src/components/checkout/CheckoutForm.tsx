'use client'

/**
 * The checkout form (Client Component).
 *
 * WHY A CLIENT COMPONENT: the delivery options react to what is typed. As the
 * customer picks a state or enters a ZIP code, options that don't deliver
 * there are greyed out with the reason, the delivery fee and total update,
 * and the address section hides for pickup. Those rules come from the same
 * pure functions the server uses (src/lib/delivery.ts), so what the form
 * shows is what the server will accept.
 *
 * HOW SUBMITTING WORKS
 *   - `useActionState(placeOrderAction, ...)` connects the form to the server
 *     action (src/app/(frontend)/checkout/actions.ts). On success the action
 *     redirects to the order page; on failure it returns messages and the
 *     typed values, which this component shows.
 *   - Before sending, the browser runs the same zod schema the server uses
 *     (src/lib/checkout/schema.ts) for instant feedback. The server checks
 *     everything again regardless.
 *   - Without JavaScript the form is a plain HTML form post: every section
 *     (including the address) is visible, and Next.js re-renders the page
 *     with the action's result.
 *
 * CONTROLLED VS UNCONTROLLED INPUTS
 *   Only the inputs that drive the live rules are "controlled" (their value
 *   lives in React state): the delivery option, state and ZIP code. The rest
 *   are plain inputs with a `defaultValue`. After each failed attempt the
 *   form re-mounts (its `key` is the attempt number), so those defaults are
 *   refilled from what the customer typed.
 */
import Image from 'next/image'
import Link from 'next/link'
import {
  useActionState,
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
  type FormEvent,
  type ReactNode,
} from 'react'

import { placeOrderAction } from '@/app/(frontend)/checkout/actions'
import { serializeCart } from '@/lib/cart/cart'
import {
  CHECKOUT_FIELDS,
  deliveryFieldErrors,
  parseCheckout,
  type CheckoutField,
  type CheckoutInput,
  type FieldErrors,
} from '@/lib/checkout/schema'
import { cn } from '@/lib/cn'
import { checkEligibility, deliveryFee, needsAddress, type Eligibility } from '@/lib/delivery'
import { formatPrice } from '@/lib/money'
import { isZipCode, US_STATES } from '@/lib/us'

import {
  BAG_ERROR_CODES,
  initialCheckoutState,
  type CheckoutDeliveryOption,
  type CheckoutSummaryLine,
} from './shared'

type Props = {
  /** Random ID for this checkout; makes double submits return the same order. */
  checkoutId: string
  /** Items subtotal in cents, priced on the server. */
  subtotal: number
  lines: CheckoutSummaryLine[]
  deliveryOptions: CheckoutDeliveryOption[]
  /** From Checkout settings: how "Pay after ordering" works. */
  paymentInstructions: string
  /**
   * Ways to pay on offer, in display order; the first is preselected.
   * Worked out on the server (Checkout settings + whether Stripe keys exist).
   */
  paymentMethods: PaymentChoice[]
}

type PaymentChoice = 'stripe' | 'manual'

/**
 * `true` in the browser after hydration, `false` during server rendering.
 * (useSyncExternalStore with a different server snapshot is React's
 * recommended way to detect this without a setState-in-effect.)
 */
const noopSubscribe = () => () => {}
const useIsClient = () =>
  useSyncExternalStore(
    noopSubscribe,
    () => true,
    () => false,
  )

export function CheckoutForm({
  checkoutId,
  subtotal,
  lines,
  deliveryOptions,
  paymentInstructions,
  paymentMethods,
}: Props) {
  const [state, formAction, pending] = useActionState(placeOrderAction, initialCheckoutState)
  const values = state.values ?? {}
  const isClient = useIsClient()

  // ---- Controlled fields (they drive the live delivery rules) ----
  const [usState, setUsState] = useState<string>(values.state ?? '')
  const [zip, setZip] = useState<string>(values.postalCode ?? '')
  const [methodId, setMethodId] = useState<number | null>(() => {
    if (values.deliveryMethod) return Number(values.deliveryMethod)
    return deliveryOptions.find((option) => checkEligibility(option, { subtotal }).ok)?.id ?? null
  })
  const requested = deliveryOptions.find((option) => option.id === methodId)
  /** Eligibility of every option for the address typed so far. */
  const eligibility = useMemo(() => {
    // Never disable an option based on an address hidden by pickup.
    // With no script the server checks the submitted address on every review.
    const checkAddress = isClient && needsAddress(requested?.type)
    const destination = {
      state: checkAddress && usState ? usState : null,
      // Only judge the ZIP once it is complete, so "941" doesn't flash
      // "outside our area" while the customer is still typing.
      postalCode: checkAddress && isZipCode(zip) ? zip : null,
    }
    return new Map<number, Eligibility>(
      deliveryOptions.map((option) => [
        option.id,
        checkEligibility(option, { subtotal, destination }),
      ]),
    )
  }, [deliveryOptions, subtotal, usState, zip, isClient, requested?.type])

  // Derived, not stored: if the chosen option stops applying (e.g. the state
  // changed to one it doesn't ship to), nothing is selected until the
  // customer picks another one.
  const selected = requested && eligibility.get(requested.id)?.ok ? requested : null
  const fee = selected ? deliveryFee(selected, subtotal) : null
  const total = subtotal + (fee ?? 0)
  const deliveryHint = selected
    ? null
    : deliveryOptions.some((option) => eligibility.get(option.id)?.ok)
      ? 'Choose an available delivery option to see your total.'
      : 'No delivery option is available. Check your address and the requirements above.'

  // ---- Payment ----
  const [requestedPayment, setPayment] = useState<PaymentChoice>(
    (values.paymentMethod as PaymentChoice) || paymentMethods[0] || 'manual',
  )
  const payment = paymentMethods.includes(requestedPayment)
    ? requestedPayment
    : (paymentMethods[0] ?? 'manual')
  const payByCard = payment === 'stripe'
  const needsReview = !isClient && state.code !== 'review'

  // Address: needed for shipping and drop-off. Without JavaScript (and while
  // nothing is selected) it's always shown, so a plain form post can work.
  const showAddress = !isClient || !selected || needsAddress(selected.type)
  const phoneRequired = selected ? selected.type !== 'shipping' : false

  // ---- Errors: instant browser checks first, then the server's ----
  const [clientErrors, setClientErrors] = useState<FieldErrors | null>(null)
  // A new server result replaces any browser-side errors from before it.
  const [seenAttempt, setSeenAttempt] = useState(state.attempt)
  if (seenAttempt !== state.attempt) {
    // Adjusting state while rendering, the React-recommended alternative to
    // an effect: https://react.dev/learn/you-might-not-need-an-effect
    setSeenAttempt(state.attempt)
    setClientErrors(null)
  }
  // Memoised so the focus effect below only runs when a NEW set of errors
  // arrives, not on every re-render (e.g. while typing a ZIP code).
  const errors: FieldErrors = useMemo(
    () => clientErrors ?? state.fieldErrors ?? {},
    [clientErrors, state.fieldErrors],
  )

  const formRef = useRef<HTMLFormElement>(null)
  const summaryRef = useRef<HTMLDivElement>(null)
  const deliveryRef = useRef<HTMLFieldSetElement>(null)

  // After a failed attempt, move keyboard focus to the first problem so
  // screen-reader and keyboard users land on it (sighted users see it too).
  useEffect(() => {
    const first = CHECKOUT_FIELDS.find((field) => errors[field])
    if (first) {
      const field = formRef.current?.querySelector<HTMLElement>(
        `[name="${first}"]:not(:disabled):not([type="hidden"])`,
      )
      const fallback = first === 'deliveryMethod' ? deliveryRef.current : summaryRef.current
      const target = field ?? fallback
      target?.focus()
    } else if (state.message && state.attempt > 0) {
      summaryRef.current?.focus()
    }
    // Run when a new set of errors arrives (server attempt or browser check).
  }, [errors, state.message, state.attempt])

  /** Browser-side check with the shared schema; stops the post if something is missing. */
  const onSubmit = (event: FormEvent<HTMLFormElement>) => {
    // Changing the state or ZIP can invalidate every radio, leaving no
    // focusable input. Take the shopper back to the reasons in that case.
    if (!selected) {
      event.preventDefault()
      const option = deliveryRef.current?.querySelector<HTMLInputElement>('input:enabled')
      const target = option ?? deliveryRef.current
      target?.focus()
      return
    }
    const formData = new FormData(event.currentTarget)
    const parsed = parseCheckout(formData)
    const found: FieldErrors = parsed.success ? {} : { ...parsed.fieldErrors }

    // Which address/phone fields the chosen option requires. Only their
    // presence is checked here, so the raw strings are enough.
    const raw = Object.fromEntries(
      ['phone', 'addressLine1', 'city', 'state', 'postalCode'].map((field) => [
        field,
        (formData.get(field) as string | null)?.trim() || undefined,
      ]),
    ) as Pick<CheckoutInput, 'phone' | 'addressLine1' | 'city' | 'state' | 'postalCode'>
    const missing = deliveryFieldErrors(raw as CheckoutInput, {
      needsAddress: needsAddress(selected.type),
      needsPhone: phoneRequired,
    })
    // Format problems (e.g. a bad ZIP) from the schema win over "missing".
    for (const [field, message] of Object.entries(missing) as [CheckoutField, string][]) {
      found[field] ??= message
    }
    if (Object.keys(found).length > 0) {
      event.preventDefault() // don't send; React won't run the action
      setClientErrors(found)
      return
    }
    setClientErrors(null)
  }

  const showBagLink = BAG_ERROR_CODES.some((code) => code === state.code)

  return (
    <div className="grid grid-cols-1 gap-8 lg:grid-cols-[minmax(0,1fr)_380px] lg:gap-x-14">
      <form
        id="checkout-form"
        key={state.attempt}
        ref={formRef}
        action={formAction}
        onSubmit={onSubmit}
        // Our own messages (shared with the server) replace the browser's
        // built-in bubbles, so every error looks and reads the same way.
        noValidate
        aria-describedby={state.message ? 'checkout-message' : undefined}
        className="min-w-0 space-y-8 [overflow-wrap:anywhere] [&_fieldset]:min-w-0"
      >
        {state.message && (
          <div
            id="checkout-message"
            ref={summaryRef}
            tabIndex={-1}
            role={state.code === 'review' ? 'status' : 'alert'}
            className={cn(
              'rounded-[10px] border p-4',
              state.code === 'review'
                ? 'border-line bg-surface'
                : 'border-danger/30 bg-danger/5 text-danger',
            )}
          >
            <p className="font-semibold">{state.message}</p>
            {state.code === 'review' && (
              <a href="#summary-heading" className="underline">
                Go to order summary
              </a>
            )}
            {showBagLink && (
              <p className="mt-1">
                <Link href="/cart" prefetch={false} className="underline">
                  Review your bag
                </Link>
              </p>
            )}
          </div>
        )}

        {/* ---- Contact ---- */}
        <Section title="Contact" step={1}>
          <TextField
            name="email"
            label="Email"
            type="email"
            autoComplete="email"
            required
            defaultValue={values.email}
            error={errors.email}
            hint="For your order confirmation and any questions about it."
          />
          <TextField
            name="name"
            label="Full name"
            autoComplete="name"
            required
            defaultValue={values.name}
            error={errors.name}
          />
          <TextField
            name="phone"
            label="Phone"
            type="tel"
            autoComplete="tel"
            inputMode="tel"
            required={phoneRequired}
            defaultValue={values.phone}
            error={errors.phone}
            hint={
              phoneRequired
                ? 'Needed so we can arrange the handover with you.'
                : 'Optional for shipping. Needed for local drop-off and pickup.'
            }
          />
        </Section>

        {/* ---- Delivery ---- */}
        <Section title="Delivery" step={2}>
          <fieldset
            ref={deliveryRef}
            tabIndex={-1}
            className="scroll-mt-16 rounded-lg"
            aria-describedby={
              deliveryHint
                ? 'delivery-hint'
                : errors.deliveryMethod
                  ? 'deliveryMethod-error'
                  : undefined
            }
          >
            <legend className="sr-only">Delivery option</legend>
            {deliveryOptions.length === 0 ? (
              <p className="text-muted">
                No delivery options are available right now. Please contact us to arrange your
                order.
              </p>
            ) : (
              <ul className="space-y-3">
                {deliveryOptions.map((option) => (
                  <DeliveryOptionRow
                    key={option.id}
                    option={option}
                    subtotal={subtotal}
                    eligibility={eligibility.get(option.id) ?? { ok: true }}
                    checked={selected?.id === option.id}
                    invalid={Boolean(errors.deliveryMethod)}
                    onSelect={() => setMethodId(option.id)}
                  />
                ))}
              </ul>
            )}
            {deliveryHint ? (
              <p id="delivery-hint" role="status" className="mt-2 text-sm font-medium text-danger">
                {deliveryHint}
              </p>
            ) : (
              <FieldError id="deliveryMethod-error" message={errors.deliveryMethod} />
            )}
          </fieldset>
        </Section>

        {/* ---- Address (hidden, and not sent, for pickup) ---- */}
        <fieldset
          hidden={!showAddress}
          // A disabled fieldset's inputs are not submitted, but keep what was
          // typed in case the customer switches back to shipping.
          disabled={!showAddress}
          className="space-y-4"
        >
          <Section title="Delivery address" step={3} as="div">
            <p className="-mt-2 text-sm text-muted">
              We deliver within the United States only.
              {!isClient &&
                deliveryOptions.some((option) => option.type === 'pickup') &&
                ' Leave this section blank for pickup.'}
            </p>
            <TextField
              name="addressLine1"
              label="Street address"
              required
              autoComplete="address-line1"
              defaultValue={values.addressLine1}
              error={errors.addressLine1}
            />
            <TextField
              name="addressLine2"
              label="Apartment, suite, etc. (optional)"
              autoComplete="address-line2"
              defaultValue={values.addressLine2}
              error={errors.addressLine2}
            />
            <div className="grid gap-4 sm:grid-cols-[1fr_180px_140px]">
              <TextField
                name="city"
                label="City"
                required
                autoComplete="address-level2"
                defaultValue={values.city}
                error={errors.city}
              />
              <Field name="state" label="State" required error={errors.state}>
                {(describedBy) => (
                  <select
                    id="field-state"
                    name="state"
                    autoComplete="address-level1"
                    aria-required="true"
                    value={usState}
                    onChange={(event) => setUsState(event.target.value)}
                    aria-invalid={errors.state ? true : undefined}
                    aria-describedby={describedBy}
                    className={inputClass(Boolean(errors.state))}
                  >
                    <option value="">Choose a state</option>
                    {US_STATES.map(({ label, value }) => (
                      <option key={value} value={value}>
                        {label}
                      </option>
                    ))}
                  </select>
                )}
              </Field>
              <Field name="postalCode" label="ZIP code" required error={errors.postalCode}>
                {(describedBy) => (
                  <input
                    id="field-postalCode"
                    name="postalCode"
                    autoComplete="postal-code"
                    aria-required="true"
                    inputMode="numeric"
                    maxLength={10}
                    value={zip}
                    onChange={(event) => setZip(event.target.value)}
                    aria-invalid={errors.postalCode ? true : undefined}
                    aria-describedby={describedBy}
                    className={inputClass(Boolean(errors.postalCode))}
                  />
                )}
              </Field>
            </div>
          </Section>
        </fieldset>

        {/* ---- Note ---- */}
        <Section title="Note for us (optional)" step={showAddress ? 4 : 3}>
          <Field name="note" label="Anything we should know?" error={errors.note} labelHidden>
            {(describedBy) => (
              <textarea
                id="field-note"
                name="note"
                rows={3}
                maxLength={500}
                defaultValue={values.note}
                placeholder="Gift message, gate code, best time to reach you…"
                aria-invalid={errors.note ? true : undefined}
                aria-describedby={describedBy}
                className={inputClass(Boolean(errors.note))}
              />
            )}
          </Field>
        </Section>

        {/* ---- Payment ---- */}
        <Section title="Payment" step={showAddress ? 5 : 4}>
          {paymentMethods.length > 1 ? (
            <fieldset aria-describedby={errors.paymentMethod ? 'paymentMethod-error' : undefined}>
              <legend className="sr-only">How would you like to pay?</legend>
              <ul className="space-y-3">
                {paymentMethods.map((method) => (
                  <PaymentOptionRow
                    key={method}
                    method={method}
                    checked={payment === method}
                    onSelect={() => setPayment(method)}
                    paymentInstructions={paymentInstructions}
                  />
                ))}
              </ul>
              {errors.paymentMethod && (
                <p id="paymentMethod-error" className="mt-2 text-sm text-danger">
                  {errors.paymentMethod}
                </p>
              )}
            </fieldset>
          ) : (
            <>
              <input type="hidden" name="paymentMethod" value={payment} />
              <div className="rounded-[10px] border border-line bg-page p-4">
                <PaymentOptionText method={payment} paymentInstructions={paymentInstructions} />
              </div>
            </>
          )}
        </Section>

        {/* Compare the displayed items as well as the total with the current bag. */}
        {!isClient && <input type="hidden" name="staticCheckout" value="1" />}
        <input type="hidden" name="expectedCart" value={serializeCart(lines)} />
        <input type="hidden" name="expectedTotal" value={total} />
        <input type="hidden" name="checkoutId" value={checkoutId} />
      </form>

      {/* Keep one live summary, before the final action on small screens.
          Native form association also submits when JavaScript is disabled. */}
      <OrderSummary
        lines={lines}
        subtotal={subtotal}
        fee={needsReview ? null : fee}
        total={total}
        deliveryName={needsReview ? undefined : selected?.name}
        payment={needsReview ? undefined : payment}
      />

      <div className="border-t border-line pt-6">
        <button
          form="checkout-form"
          type="submit"
          className="btn w-full sm:w-auto"
          disabled={pending}
          aria-disabled={pending}
        >
          {needsReview
            ? 'Review order'
            : !selected
              ? 'Review delivery options'
              : payByCard
                ? pending
                  ? 'Opening secure payment…'
                  : `Continue to payment · ${formatPrice(total)}`
                : pending
                  ? 'Placing your order…'
                  : `Place order · ${formatPrice(total)}`}
        </button>
        <p className="mt-3 text-sm text-muted">
          {needsReview
            ? 'Check your delivery fee and total before you place your order.'
            : (deliveryHint ??
              (payByCard
                ? `Your order is saved, then Stripe's secure page opens to take ${formatPrice(total)}. If you leave that page, you can pay later from your order page.`
                : `By placing your order you agree to pay ${formatPrice(total)} as described above.`))}
        </p>
      </div>
    </div>
  )
}

// -----------------------------------------------------------------------------
// Payment options
// -----------------------------------------------------------------------------

function PaymentOptionText({
  method,
  paymentInstructions,
}: {
  method: PaymentChoice
  paymentInstructions: string
}) {
  if (method === 'stripe') {
    return (
      <>
        <span className="block font-semibold">Pay by card now</span>
        <span className="mt-1 block text-muted">
          Stripe&apos;s secure page opens after this step. Visa, Mastercard, American Express, and
          Apple Pay or Google Pay where your device supports them.
        </span>
        <span className="mt-2 block text-sm text-muted">
          Your card details go to Stripe only; this site never sees them.
        </span>
      </>
    )
  }
  return (
    <>
      <span className="block font-semibold">Pay after ordering</span>
      <span className="mt-1 block text-muted">{paymentInstructions}</span>
      <span className="mt-2 block text-sm text-muted">
        No card details are needed and nothing is charged online.
      </span>
    </>
  )
}

function PaymentOptionRow({
  method,
  checked,
  onSelect,
  paymentInstructions,
}: {
  method: PaymentChoice
  checked: boolean
  onSelect: () => void
  paymentInstructions: string
}) {
  const id = `payment-${method}`
  return (
    <li>
      <label
        htmlFor={id}
        className={cn(
          'flex cursor-pointer gap-3 rounded-[10px] border bg-surface p-4 transition',
          'border-line hover:border-muted has-checked:border-accent has-checked:ring-2 has-checked:ring-accent/30',
        )}
      >
        <input
          id={id}
          type="radio"
          name="paymentMethod"
          value={method}
          checked={checked}
          onChange={onSelect}
          className="mt-1 size-4 accent-accent"
        />
        <span className="flex-1">
          <PaymentOptionText method={method} paymentInstructions={paymentInstructions} />
        </span>
      </label>
    </li>
  )
}

// -----------------------------------------------------------------------------
// Delivery option row
// -----------------------------------------------------------------------------

function DeliveryOptionRow({
  option,
  subtotal,
  eligibility,
  checked,
  invalid,
  onSelect,
}: {
  option: CheckoutDeliveryOption
  subtotal: number
  eligibility: Eligibility
  checked: boolean
  invalid: boolean
  onSelect: () => void
}) {
  const id = `delivery-${option.id}`
  const fee = deliveryFee(option, subtotal)
  const disabled = !eligibility.ok
  // How far the customer is from free delivery, if this option has a threshold.
  const freeOverHint =
    option.freeOver && fee > 0 ? `Free on orders over ${formatPrice(option.freeOver)}` : null

  return (
    <li>
      <label
        htmlFor={id}
        className={cn(
          'flex cursor-pointer gap-3 rounded-[10px] border bg-surface p-4 transition',
          'border-line hover:border-muted has-checked:border-accent has-checked:ring-2 has-checked:ring-accent/30',
          // No option chosen yet and the form was submitted: outline them all.
          invalid && !checked && 'border-danger',
          disabled && 'cursor-not-allowed opacity-60 hover:border-line',
        )}
      >
        <input
          id={id}
          type="radio"
          name="deliveryMethod"
          value={option.id}
          checked={checked}
          disabled={disabled}
          onChange={onSelect}
          aria-describedby={`${id}-details`}
          className="mt-1 size-4 accent-accent"
        />
        <span className="flex-1">
          <span className="flex flex-wrap items-baseline justify-between gap-x-3">
            <span className="font-semibold">{option.name}</span>
            <span className="font-semibold">{fee === 0 ? 'Free' : formatPrice(fee)}</span>
          </span>
          <span id={`${id}-details`} className="mt-0.5 block text-sm text-muted">
            {[option.estimate, option.description].filter(Boolean).join(' · ')}
            {freeOverHint && <span className="block">{freeOverHint}</span>}
            {!eligibility.ok && (
              <span className="mt-1 block font-medium text-danger">{eligibility.message}</span>
            )}
          </span>
        </span>
      </label>
    </li>
  )
}

// -----------------------------------------------------------------------------
// Order summary (right column on desktop, above the submit button on phones)
// -----------------------------------------------------------------------------

function OrderSummary({
  lines,
  subtotal,
  fee,
  total,
  deliveryName,
  payment,
}: {
  lines: CheckoutSummaryLine[]
  subtotal: number
  fee: number | null
  total: number
  deliveryName?: string
  payment?: PaymentChoice
}) {
  return (
    <aside
      aria-labelledby="summary-heading"
      className="h-fit min-w-0 rounded-[10px] bg-surface p-5 shadow-card lg:sticky lg:top-6 lg:col-start-2 lg:row-span-2 lg:row-start-1"
    >
      <div className="mb-4 flex items-baseline justify-between">
        <h2 id="summary-heading" tabIndex={-1} className="text-xl">
          Order summary
        </h2>
        <Link href="/cart" className="text-sm">
          Edit bag
        </Link>
      </div>

      <ul className="divide-y divide-line">
        {lines.map((line) => (
          <li key={line.productId} className="flex gap-3 py-3">
            <div className="relative size-16 shrink-0 overflow-hidden rounded-md bg-placeholder">
              {line.image ? (
                <Image
                  src={line.image.url}
                  alt={line.image.alt}
                  fill
                  sizes="64px"
                  className="object-cover"
                />
              ) : null}
              <span className="absolute -top-0 -right-0 grid size-5 place-items-center rounded-bl-md bg-ink text-xs font-semibold text-white">
                <span className="sr-only">Quantity </span>
                {line.quantity}
              </span>
            </div>
            <div className="flex min-w-0 flex-1 flex-wrap justify-between gap-x-3 gap-y-1 [overflow-wrap:anywhere]">
              <div>
                <p className="font-medium leading-snug">{line.title}</p>
                <p className="text-sm text-muted">
                  {line.quantity} × {formatPrice(line.unitPrice)}
                </p>
              </div>
              <p className="font-medium">{formatPrice(line.lineTotal)}</p>
            </div>
          </li>
        ))}
      </ul>

      <dl className="mt-4 space-y-2 border-t border-line pt-4">
        <div className="flex justify-between">
          <dt className="text-muted">Subtotal</dt>
          <dd>{formatPrice(subtotal)}</dd>
        </div>
        <div className="flex justify-between gap-3">
          <dt className="text-muted [overflow-wrap:anywhere]">{deliveryName ?? 'Delivery'}</dt>
          <dd>{fee == null ? 'Pending' : fee === 0 ? 'Free' : formatPrice(fee)}</dd>
        </div>
        {payment && (
          <div className="flex justify-between gap-3">
            <dt className="text-muted">Payment</dt>
            <dd className="text-right">{payment === 'stripe' ? 'Card' : 'After ordering'}</dd>
          </div>
        )}
        <div
          className="flex justify-between border-t border-line pt-3 text-lg font-semibold"
          // Announce total changes (e.g. after picking a delivery option).
          aria-live="polite"
        >
          <dt>Total</dt>
          <dd>{fee == null ? 'Pending' : formatPrice(total)}</dd>
        </div>
      </dl>
      <p className="mt-3 text-xs text-muted">Prices in USD. Sales tax is not charged.</p>
    </aside>
  )
}

// -----------------------------------------------------------------------------
// Form building blocks
// -----------------------------------------------------------------------------

/** A titled, numbered block of the form. */
function Section({
  title,
  step,
  children,
  as: Tag = 'section',
}: {
  title: string
  step: number
  children: ReactNode
  as?: 'section' | 'div'
}) {
  const headingId = `section-${title.toLowerCase().replace(/\W+/g, '-')}`
  return (
    <Tag aria-labelledby={headingId} className="space-y-4">
      <h2 id={headingId} className="flex items-center gap-3 text-xl">
        <span
          aria-hidden
          className="grid size-7 place-items-center rounded-full bg-accent font-sans text-sm text-white"
        >
          {step}
        </span>
        {title}
      </h2>
      {children}
    </Tag>
  )
}

const inputClass = (invalid: boolean) =>
  cn(
    'w-full min-w-0 rounded-md border bg-surface px-3 py-2.5 text-base',
    'focus:outline-3 focus:outline-offset-0 focus:outline-accent',
    invalid ? 'border-danger' : 'border-line',
  )

/**
 * Label + control + hint + error, wired up for screen readers:
 * the control gets `aria-describedby` pointing at the hint and the error.
 * `children` receives that id list and renders the actual control.
 */
function Field({
  name,
  label,
  hint,
  error,
  required,
  labelHidden,
  children,
}: {
  name: CheckoutField
  label: string
  hint?: string
  error?: string
  required?: boolean
  labelHidden?: boolean
  children: (describedBy: string | undefined) => ReactNode
}) {
  const hintId = hint ? `${name}-hint` : undefined
  const errorId = error ? `${name}-error` : undefined
  const describedBy = [errorId, hintId].filter(Boolean).join(' ') || undefined
  return (
    <div>
      <label
        htmlFor={`field-${name}`}
        className={cn('mb-1.5 block font-medium', labelHidden && 'sr-only')}
      >
        {label}
        {required && (
          <span className="text-danger" aria-hidden>
            {' '}
            *
          </span>
        )}
      </label>
      {children(describedBy)}
      {hint && (
        <p id={hintId} className="mt-1 text-sm text-muted">
          {hint}
        </p>
      )}
      <FieldError id={`${name}-error`} message={error} />
    </div>
  )
}

function FieldError({ id, message }: { id: string; message?: string }) {
  if (!message) return null
  return (
    <p id={id} className="mt-1 text-sm font-medium text-danger">
      {message}
    </p>
  )
}

/** A plain text-like input with its label, hint and error. */
function TextField({
  name,
  label,
  type = 'text',
  autoComplete,
  inputMode,
  required,
  defaultValue,
  hint,
  error,
}: {
  name: CheckoutField
  label: string
  type?: 'text' | 'email' | 'tel'
  autoComplete?: string
  inputMode?: 'text' | 'email' | 'tel' | 'numeric'
  required?: boolean
  defaultValue?: string
  hint?: string
  error?: string
}) {
  return (
    <Field name={name} label={label} hint={hint} error={error} required={required}>
      {(describedBy) => (
        <input
          id={`field-${name}`}
          name={name}
          type={type}
          autoComplete={autoComplete}
          inputMode={inputMode}
          aria-required={required || undefined}
          defaultValue={defaultValue}
          aria-invalid={error ? true : undefined}
          aria-describedby={describedBy}
          className={inputClass(Boolean(error))}
        />
      )}
    </Field>
  )
}
