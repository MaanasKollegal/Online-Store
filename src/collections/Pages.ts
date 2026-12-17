import {
  slugField,
  type CollectionConfig,
  type Field,
  type TextFieldSingleValidation,
} from 'payload'

import { adminOrPublishedStatus, isAdmin } from '@/access'
import { FOOTER_COLUMNS, validatePageSlug } from '@/lib/pages'

/**
 * Pages: the store's info pages, written and edited in the admin.
 *
 * Delivery, Returns, FAQ, Privacy, Terms (and the intro of the Contact page)
 * are all documents in this collection. Each one is served at `/<slug>` by
 * `src/app/(frontend)/[slug]/page.tsx`, and linked from the footer according
 * to its "Show in footer" setting.
 *
 * Drafts are enabled, like products: "Save draft" keeps your edits private,
 * "Publish" puts them live. Shoppers (and the REST API) only ever see the
 * published version.
 *
 * `npm run seed` creates the six starter pages with placeholder text (see
 * src/seed/pages.ts). They are marked "Contains placeholder text" until you
 * rewrite them.
 */

/** The `slug` text field with page-specific validation added. */
const withSlugRules = (row: Extract<Field, { type: 'row' }>) => ({
  ...row,
  fields: row.fields.map((field) =>
    'name' in field && field.name === 'slug'
      ? ({
          ...field,
          // Replaces Payload's default text validation, so `validatePageSlug`
          // also checks that the slug is present.
          validate: ((value) => validatePageSlug(value)) as TextFieldSingleValidation,
          admin: {
            ...field.admin,
            description:
              'The page address: "delivery" → yoursite.com/delivery. Changing it breaks old links.',
          },
        } as Field)
      : field,
  ),
})

export const Pages: CollectionConfig = {
  slug: 'pages',
  labels: { singular: 'Page', plural: 'Pages' },
  admin: {
    useAsTitle: 'title',
    defaultColumns: ['title', 'slug', 'footerColumn', 'hasPlaceholderText', '_status'],
    group: 'Content',
    description:
      'Info pages such as Delivery, Returns, FAQ, Privacy and Terms. Save a draft while you edit; click Publish to update the store.',
  },
  access: {
    // Shoppers see published pages only; admins see drafts too.
    read: adminOrPublishedStatus,
    create: isAdmin,
    update: isAdmin,
    delete: isAdmin,
  },
  // Drafts + version history (each publish is kept, so you can restore an
  // older wording from the "Versions" tab).
  versions: {
    drafts: true,
    maxPerDoc: 25,
  },
  defaultSort: ['sortOrder', 'title'],
  fields: [
    {
      name: 'title',
      type: 'text',
      required: true,
      maxLength: 120,
    },
    {
      type: 'tabs',
      tabs: [
        {
          label: 'Content',
          fields: [
            {
              name: 'summary',
              type: 'textarea',
              maxLength: 300,
              admin: {
                description:
                  'One or two sentences shown under the title. Also used as the description in Google results and link previews.',
              },
            },
            {
              name: 'content',
              type: 'richText',
              admin: {
                description:
                  'The page text. Use headings (H2) to split it into sections. On the Contact page, the form and your contact details are added below this text automatically.',
              },
            },
          ],
        },
        {
          label: 'Questions & answers',
          fields: [
            {
              name: 'faqs',
              label: 'Questions & answers',
              type: 'array',
              labels: { singular: 'Question', plural: 'Questions' },
              admin: {
                description:
                  'Optional. Shown below the page text as questions shoppers can click to open. Drag rows to reorder.',
                initCollapsed: true,
              },
              fields: [
                { name: 'question', type: 'text', required: true, maxLength: 200 },
                { name: 'answer', type: 'richText', required: true },
              ],
            },
          ],
        },
      ],
    },

    // ---- Sidebar ----
    slugField({ useAsSlug: 'title', overrides: withSlugRules }),
    {
      name: 'footerColumn',
      label: 'Show in footer',
      type: 'select',
      required: true,
      defaultValue: 'help',
      options: FOOTER_COLUMNS.map(({ label, value }) => ({ label, value })),
      admin: { position: 'sidebar' },
    },
    {
      name: 'sortOrder',
      type: 'number',
      defaultValue: 0,
      admin: {
        position: 'sidebar',
        description: 'Lower numbers come first in the footer.',
      },
    },
    {
      name: 'lastUpdated',
      type: 'date',
      admin: {
        position: 'sidebar',
        date: { pickerAppearance: 'dayOnly', displayFormat: 'MMM d, yyyy' },
        description:
          'Optional. Shown as "Last updated" under the title. Change it when you make a real change to a policy.',
      },
    },
    {
      name: 'hasPlaceholderText',
      label: 'Contains placeholder text',
      type: 'checkbox',
      defaultValue: false,
      admin: {
        position: 'sidebar',
        description:
          'Ticked on the starter pages. While ticked, shoppers see a notice that the text is a draft, and [PLACEHOLDERS] are highlighted. Untick once the text is yours.',
      },
    },
  ],
}
