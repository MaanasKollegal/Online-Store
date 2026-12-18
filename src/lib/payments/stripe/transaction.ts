import { beginTransaction } from '@payloadcms/drizzle'
import {
  commitTransaction,
  createLocalReq,
  killTransaction,
  type Payload,
  type PayloadRequest,
} from 'payload'

// SQLite has one writer. Queue the short read/check/write sections locally
// so a second synchronous SQLite lock wait cannot block the first commit.
// The database transaction protects against other processes and rolls back
// the inventory hook as well as the order if a write fails.
let pending: Promise<void> = Promise.resolve()

/** Run only database work here. Never wait for Stripe while holding the write lock. */
export function paymentTransaction<T>(
  payload: Payload,
  work: (req: PayloadRequest) => Promise<T>,
): Promise<T> {
  const result = pending.then(async () => {
    const req = await createLocalReq({ context: { actor: 'Stripe' } }, payload)
    // The store normally runs without transactions. Use the SQLite adapter's
    // Drizzle transaction implementation for payment transitions only.
    const id = await beginTransaction.call(payload.db, { behavior: 'immediate' })
    if (id == null) throw new Error('Could not start a payment transaction')
    req.transactionID = id
    try {
      const value = await work(req)
      await commitTransaction(req)
      return value
    } catch (error) {
      await killTransaction(req)
      throw error
    }
  })
  pending = result.then(
    () => undefined,
    () => undefined,
  )
  return result
}

/**
 * Run a background database write (outside any transaction) in the same
 * queue, so it never starts while a payment transaction holds SQLite's write
 * lock. Without this, such a write fails at once with SQLITE_BUSY: the
 * transaction took over the adapter's connection, and the fresh connection
 * the adapter opens for everything else has no busy timeout.
 *
 * Used by the order emails (src/lib/email/notifications.ts), which write
 * their log entries while a Stripe webhook may be paying another order. Keep
 * `work` to database calls only: the queue waits for it.
 */
export function queuedWrite<T>(work: () => Promise<T>): Promise<T> {
  const result = pending.then(work)
  pending = result.then(
    () => undefined,
    () => undefined,
  )
  return result
}
