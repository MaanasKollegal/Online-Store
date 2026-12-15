import type { Field } from 'payload'

/**
 * Walk a Payload field tree (including fields nested in rows, groups, tabs and
 * collapsibles) and let `fn` replace any named field.
 *
 * Used to tweak fields that a plugin generates for us without copying the
 * plugin's whole field definition. Example: give the ecommerce plugin's
 * "Enable USD price" checkbox a default of `true` (see Products.ts).
 */
export const mapFields = (fields: Field[], fn: (field: Field) => Field): Field[] =>
  fields.map((field) => {
    const mapped = fn(field)

    if ('fields' in mapped && Array.isArray(mapped.fields)) {
      return { ...mapped, fields: mapFields(mapped.fields, fn) } as Field
    }
    if (mapped.type === 'tabs') {
      return {
        ...mapped,
        tabs: mapped.tabs.map((tab) => ({ ...tab, fields: mapFields(tab.fields, fn) })),
      }
    }
    return mapped
  })
