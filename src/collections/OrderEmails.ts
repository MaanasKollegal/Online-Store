import type { CollectionConfig } from 'payload'

import { isAdmin } from '@/access'
import { EMAIL_RESULTS } from '@/lib/email/log'
import { ORDER_EMAIL_KINDS } from '@/lib/email/templates'

/**
 * Email log: one document per order email the shop sent, tried to send, or
 * decided not to send. Written only by src/lib/email/notifications.ts.
 *
 * Why a separate collection instead of a field on the order: the emails go
 * out in the background, after the save that triggered them. Writing the
 * result back onto the order would mean saving the whole order again, and if
 * the owner saved a new status in the meantime, that background save could
 * put the old status back. Creating a log entry never touches the order.
 *
 * Each order shows its own entries on its "Emails" tab (a `join` field in
 * src/collections/Orders/index.ts); this list shows all of them, newest first.
 *
 * The log also stops repeats: each kind of email is tried at most once per
 * order, so once a kind is in the log for an order, it isn't sent again.
 * Deleting an entry allows that kind to go out again on the next matching
 * change (e.g. the next time the status is set to Shipped).
 */
export const OrderEmails: CollectionConfig = {
  slug: 'order-emails',
  labels: { singular: 'Order email', plural: 'Email log' },
  admin: {
    group: 'Orders',
    useAsTitle: 'subject',
    defaultColumns: ['createdAt', 'order', 'kind', 'result', 'to'],
    description:
      'Every email about an order: sent, failed, or not sent (and why). Filled in automatically.',
    pagination: { defaultLimit: 50 },
  },
  access: {
    read: isAdmin,
    // Only the shop writes entries (Local API, which skips access checks).
    create: () => false,
    update: () => false,
    delete: isAdmin,
  },
  defaultSort: '-createdAt',
  fields: [
    {
      name: 'order',
      type: 'relationship',
      relationTo: 'orders',
      index: true,
      // Not `required`: the database column must allow empty, so that deleting
      // an order leaves its log entries behind instead of failing.
      admin: { readOnly: true },
    },
    {
      type: 'row',
      fields: [
        {
          name: 'kind',
          label: 'Email',
          type: 'select',
          required: true,
          options: ORDER_EMAIL_KINDS.map(({ value, label }) => ({ value, label })),
          admin: { readOnly: true },
        },
        {
          name: 'result',
          type: 'select',
          required: true,
          options: EMAIL_RESULTS.map(({ value, label }) => ({ value, label })),
          admin: { readOnly: true },
        },
      ],
    },
    { name: 'to', type: 'text', admin: { readOnly: true } },
    { name: 'subject', type: 'text', admin: { readOnly: true } },
    {
      name: 'detail',
      type: 'textarea',
      admin: {
        readOnly: true,
        description: 'Why it was not sent, or the error from the mail server.',
      },
    },
  ],
}
