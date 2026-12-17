'use client'

import type { ComponentProps, ReactNode } from 'react'
import { useFormStatus } from 'react-dom'

type Props = Omit<ComponentProps<'button'>, 'type'> & {
  /** Shown instead of `children` while the form is submitting, e.g. "Removing…". */
  pendingLabel?: ReactNode
}

/**
 * A submit button that disables itself while its form is being submitted.
 *
 * `useFormStatus()` reads the status of the nearest parent <form>, so this
 * works inside forms rendered by Server Components (the bag page's − / + and
 * Remove forms) without turning the whole form into a Client Component. It
 * stops double clicks from sending the same change twice.
 *
 * Without JavaScript it is just a normal submit button.
 */
export function PendingButton({ children, pendingLabel, disabled, ...rest }: Props) {
  const { pending } = useFormStatus()
  return (
    <button
      type="submit"
      disabled={disabled || pending}
      aria-disabled={disabled || pending}
      {...rest}
    >
      {pending && pendingLabel ? pendingLabel : children}
    </button>
  )
}
