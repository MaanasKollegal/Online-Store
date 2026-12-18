/**
 * Types and small helpers shared by the checkout page (server), its server
 * action and the checkout form (client).
 *
 * Kept out of `checkout/actions.ts` because a 'use server' file may only
 * export async functions, and out of the form component so the server page
 * can use `toCheckoutDeliveryOption()` without importing client code.
 *
 * Pure module: safe on both sides of the server/client boundary.
 */
import type { CheckoutField, FieldErrors } from '@/lib/checkout/schema'
import type { DeliveryRules } from '@/lib/delivery'
import type { PlaceOrderErrorCode } from '@/lib/orders/placeOrder'
import type { DeliveryMethod } from '@/payload-types'

/** What the customer typed, sent back after a failed attempt so nothing is lost. */
export type CheckoutFormValues = Partial<Record<CheckoutField, string>>

/**
 * The checkout form's state, as returned by `placeOrderAction` to
 * `useActionState`. A successful order never returns: the action redirects.
 */
export type CheckoutState = {
  /**
   * Counts failed attempts. The form uses it as its React `key`, so after
   * each attempt the inputs re-mount with `values` as their default values
   * (React 19 resets a form after its action runs; this keeps the input).
   */
  attempt: number
  code?: PlaceOrderErrorCode | 'review'
  /** A summary shown above the form (and announced to screen readers). */
  message?: string
  fieldErrors?: FieldErrors
  values?: CheckoutFormValues
}

export const initialCheckoutState: CheckoutState = { attempt: 0 }

/** Error codes where the fix is in the bag, not the form: offer a link to /cart. */
export const BAG_ERROR_CODES: readonly PlaceOrderErrorCode[] = [
  'cart_changed',
  'empty_cart',
  'out_of_stock',
]

/**
 * What the browser needs to know about a delivery option: the rule fields
 * (for live eligibility and fees, see src/lib/delivery.ts) plus display text.
 * Deliberately excludes `pickupInstructions`, which are only revealed on the
 * order confirmation page, after ordering.
 */
export type CheckoutDeliveryOption = DeliveryRules &
  Pick<DeliveryMethod, 'id' | 'name' | 'description' | 'estimate'>

/** Copy only the fields the form needs, so nothing else reaches the browser. */
export const toCheckoutDeliveryOption = (method: DeliveryMethod): CheckoutDeliveryOption => ({
  id: method.id,
  name: method.name,
  type: method.type,
  description: method.description ?? null,
  estimate: method.estimate ?? null,
  fee: method.fee,
  freeOver: method.freeOver ?? null,
  minimumOrder: method.minimumOrder ?? null,
  allowedStates: method.allowedStates ?? null,
  allowedZipCodes: method.allowedZipCodes ?? null,
  active: method.active ?? true,
})

/** One row of the order summary next to the form (plain data, safe to serialise). */
export type CheckoutSummaryLine = {
  productId: number
  title: string
  slug: string | null
  quantity: number
  unitPrice: number
  lineTotal: number
  image: { url: string; alt: string } | null
}
