'use client'

import Link from 'next/link'
import { useActionState, useId } from 'react'

import { addToCart, type AddToCartState } from '@/app/(frontend)/cart/actions'
import { cn } from '@/lib/cn'

type Props = {
  productId: number
  /**
   * How many more of this product can go in the bag right now:
   * min(stock, per-item limit) minus what is already in the bag.
   * Worked out on the server by <AddToCart>; the action re-checks it anyway.
   */
  maxAddable: number
}

const initialState: AddToCartState = { status: 'idle', message: '' }

/**
 * "Add to bag" form on the product page: a quantity picker and a button.
 *
 * A Client Component only for the niceties: the button shows "Adding…" while
 * the request runs, and a confirmation with a "View bag" link appears without
 * a page reload. `useActionState` wires that up: it calls the `addToCart`
 * Server Action with the form data and keeps whatever the action returns as
 * `state`.
 *
 * Without JavaScript the same <form> still posts to the action and the page
 * re-renders, so adding to the bag never depends on scripts loading.
 */
export function AddToCartForm({ productId, maxAddable }: Props) {
  const [state, formAction, pending] = useActionState(addToCart, initialState)
  const quantityId = useId()

  // One option per allowed quantity, so nobody can pick more than is available.
  const quantities = Array.from({ length: maxAddable }, (_, i) => i + 1)

  return (
    <form action={formAction} className="flex flex-col gap-3">
      <input type="hidden" name="productId" value={productId} />

      <div className="flex flex-wrap items-end gap-3">
        <div className="flex flex-col gap-1">
          <label htmlFor={quantityId} className="text-sm text-muted">
            Quantity
          </label>
          <select
            id={quantityId}
            name="quantity"
            defaultValue={1}
            disabled={pending}
            className="h-[50px] min-w-20 rounded-full border border-line bg-surface px-4"
          >
            {quantities.map((n) => (
              <option key={n} value={n}>
                {n}
              </option>
            ))}
          </select>
        </div>

        <button type="submit" className="btn" disabled={pending} aria-disabled={pending}>
          {pending ? 'Adding…' : 'Add to bag'}
        </button>
      </div>

      {/*
        aria-live="polite": screen readers announce the message when it
        changes, without interrupting what they are reading.
      */}
      <p
        aria-live="polite"
        className={cn(
          'min-h-6 text-sm',
          state.status === 'added' && 'text-success',
          state.status === 'error' && 'text-danger',
        )}
      >
        {state.message}
        {state.status === 'added' && (
          <>
            {' '}
            <Link href="/cart" className="font-semibold text-ink underline">
              View bag
            </Link>
          </>
        )}
      </p>
    </form>
  )
}
