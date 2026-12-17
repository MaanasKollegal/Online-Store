/**
 * Address fields for the ecommerce plugin, in US format.
 *
 * The plugin calls this with its default address fields and uses the result
 * wherever it stores an address: each order's `shippingAddress` group (and,
 * from Phase 3, a transaction's billing address). We keep the plugin's field
 * NAMES (firstName, addressLine1, postalCode...) so its Stripe adapter and
 * any future plugin code still understand them, and change only the details:
 *
 *   - `state` becomes a dropdown of US states (stored as "CA", "NV"...)
 *   - `postalCode` is labelled ZIP code and checked as 12345 or 12345-6789
 *   - `country` is always "US"
 *   - `title` and `company` are dropped (not needed for a small shop)
 *
 * Nothing is `required` here on purpose: pickup orders have no address. The
 * checkout's own form schema (src/lib/checkout/schema.ts) decides which parts
 * are required for which delivery option.
 */
import type { Field } from 'payload'

import { US_STATES, ZIP_CODE_PATTERN } from './us'

// The plugin passes `{ defaultFields }`; we replace them entirely.
export const usAddressFields = (_args: { defaultFields: Field[] }): Field[] => {
  const fields: Field[] = [
    {
      type: 'row',
      fields: [
        { name: 'firstName', label: 'First name', type: 'text' },
        { name: 'lastName', label: 'Last name', type: 'text' },
      ],
    },
    { name: 'addressLine1', label: 'Street address', type: 'text' },
    { name: 'addressLine2', label: 'Apartment, suite, etc.', type: 'text' },
    {
      type: 'row',
      fields: [
        { name: 'city', type: 'text' },
        {
          name: 'state',
          type: 'select',
          options: US_STATES.map(({ label, value }) => ({ label, value })),
        },
        {
          name: 'postalCode',
          label: 'ZIP code',
          type: 'text',
          validate: (value: string | null | undefined) =>
            !value || ZIP_CODE_PATTERN.test(value) || 'Enter a 5-digit ZIP code, e.g. 94110.',
        },
      ],
    },
    {
      name: 'country',
      type: 'text',
      defaultValue: 'US',
      admin: { readOnly: true, description: 'This store delivers within the United States only.' },
    },
    { name: 'phone', type: 'text' },
  ]
  return fields
}
