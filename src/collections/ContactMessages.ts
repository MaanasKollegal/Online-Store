import type { CollectionConfig } from 'payload'

import { isAdmin } from '@/access'
import { CONTACT_LIMITS, CONTACT_STATUSES, CONTACT_TOPICS } from '@/lib/contact'

/**
 * Contact messages: everything sent through the form on /contact.
 *
 * Messages are saved here instead of being emailed (email sending comes in a
 * later phase). The admin panel lists them under Customers → Messages, newest
 * first; reply from your own email app, then set the status to "Replied".
 *
 * Who can do what:
 *   - create: NOBODY through the API or admin (`() => false`). The only way in
 *     is the Contact page's server action, which validates the input, checks
 *     the spam traps and then saves with Payload's Local API (which skips
 *     access control). This keeps `POST /api/contact-messages` closed to bots.
 *   - read / update / delete: admins only. Messages contain personal data.
 *
 * The shopper's own words (name, email, message, ...) are read-only in the
 * admin, so they can't be changed by accident. Only `status` and
 * `internalNotes` are editable.
 */
export const ContactMessages: CollectionConfig = {
  slug: 'contact-messages',
  labels: { singular: 'Message', plural: 'Messages' },
  admin: {
    useAsTitle: 'name',
    defaultColumns: ['name', 'topic', 'email', 'status', 'createdAt'],
    listSearchableFields: ['name', 'email', 'message', 'orderNumber'],
    group: 'Customers',
    description:
      'Messages sent from the Contact page. Reply from your email app, then set the status to "Replied".',
  },
  access: {
    create: () => false,
    read: isAdmin,
    update: isAdmin,
    delete: isAdmin,
  },
  defaultSort: '-createdAt',
  fields: [
    {
      type: 'row',
      fields: [
        {
          name: 'name',
          type: 'text',
          required: true,
          maxLength: CONTACT_LIMITS.name,
          admin: { readOnly: true, width: '50%' },
        },
        {
          name: 'email',
          type: 'email',
          required: true,
          admin: { readOnly: true, width: '50%' },
        },
      ],
    },
    {
      type: 'row',
      fields: [
        {
          name: 'phone',
          type: 'text',
          maxLength: CONTACT_LIMITS.phone,
          admin: { readOnly: true, width: '50%' },
        },
        {
          name: 'topic',
          type: 'select',
          required: true,
          defaultValue: 'other',
          options: CONTACT_TOPICS.map(({ label, value }) => ({ label, value })),
          admin: { readOnly: true, width: '50%' },
        },
      ],
    },
    {
      name: 'orderNumber',
      type: 'text',
      maxLength: CONTACT_LIMITS.orderNumber,
      admin: { readOnly: true, condition: (data) => Boolean(data?.orderNumber) },
    },
    {
      name: 'message',
      type: 'textarea',
      required: true,
      maxLength: CONTACT_LIMITS.message,
      admin: { readOnly: true, rows: 10 },
    },

    // ---- Sidebar: the admin's own workflow fields ----
    {
      name: 'status',
      type: 'select',
      required: true,
      defaultValue: 'new',
      index: true,
      options: CONTACT_STATUSES.map(({ label, value }) => ({ label, value })),
      admin: { position: 'sidebar' },
    },
    {
      name: 'internalNotes',
      type: 'textarea',
      admin: {
        position: 'sidebar',
        description: 'Private notes for yourself. Never shown to the customer.',
      },
    },
  ],
}
