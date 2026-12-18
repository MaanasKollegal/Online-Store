import { amountField, USD } from '@payloadcms/plugin-ecommerce'
import type { CollectionOverride } from '@payloadcms/plugin-ecommerce/types'
import { slugField, type Access, type Where } from 'payload'

import { isAdmin } from '@/access'
import { checkRole } from '@/access/checkRole'
import { mapFields } from '@/lib/fields'

/**
 * Who can read products through the REST API: admins see everything;
 * everyone else sees only what the storefront shows, i.e. PUBLISHED products
 * in a VISIBLE collection (the same rule as visibleProductsWhere() in
 * src/lib/queries.ts).
 *
 * The plugin's default (`adminOrPublishedStatus`) only checked "published",
 * so GET /api/products listed published products in hidden collections
 * too, e.g. a collection you're preparing but haven't launched.
 */
const adminOrPublishedAndVisible: Access = ({ req }) => {
  if (checkRole(['admin'], req.user)) return true
  const published: Where = { _status: { equals: 'published' } }
  const inVisibleCollection: Where = { 'category.visible': { equals: true } }
  return { and: [published, inVisibleCollection] }
}

/**
 * Products: everything for sale.
 *
 * The `products` collection itself is created by the ecommerce plugin
 * (@payloadcms/plugin-ecommerce, configured in src/plugins.ts). The plugin
 * owns the commerce fields that carts, orders and Stripe will rely on later:
 *
 *   - `priceInUSDEnabled` / `priceInUSD`  price, stored in CENTS (2400 = $24.00)
 *   - `inventory`                          stock count, decremented on each order
 *   - drafts (`_status`)                   only *published* products are public
 *   - `variants` (Phase 2)                 sizes / options with their own stock
 *
 * This override adds the store-specific fields around them: title, slug,
 * collection, descriptions, photos, sale price and the "featured" flag.
 *
 * Docs: https://payloadcms.com/docs/ecommerce/plugin#products
 */
export const ProductsCollection: CollectionOverride = ({ defaultCollection }) => {
  // The plugin generates the price field behind an "Enable USD price" checkbox
  // (it supports several currencies). This store sells in USD only, so tick it
  // by default to save a click on every new product.
  const pluginFields = mapFields(defaultCollection.fields, (field) =>
    'name' in field && field.name === 'priceInUSDEnabled'
      ? ({ ...field, defaultValue: true } as typeof field)
      : field,
  )

  return {
    ...defaultCollection,
    /**
     * Spelled out in full (not spread from the plugin's defaults) so a plugin
     * upgrade can't quietly widen access.
     *
     * readVersions: Payload's default lets ANY logged-in user read a
     * product's version history, which includes unpublished drafts. There
     * are no customer logins today, but this keeps drafts admin-only if
     * there ever are.
     */
    access: {
      create: isAdmin,
      read: adminOrPublishedAndVisible,
      readVersions: isAdmin,
      update: isAdmin,
      delete: isAdmin,
    },
    admin: {
      ...defaultCollection.admin,
      useAsTitle: 'title',
      defaultColumns: ['title', 'category', 'priceInUSD', 'inventory', 'featured', '_status'],
      group: 'Catalog',
      description:
        'Everything for sale. Save as draft while you work; click Publish to show it in the store.',
    },
    // Fields returned when a product is referenced from another document
    // (e.g. a cart item in Phase 2), so those queries stay small.
    defaultPopulate: {
      ...defaultCollection.defaultPopulate,
      title: true,
      slug: true,
      gallery: true,
      priceInUSD: true,
      inventory: true,
    },
    fields: [
      { name: 'title', type: 'text', required: true },
      {
        type: 'tabs',
        tabs: [
          {
            label: 'Details',
            fields: [
              {
                name: 'shortDescription',
                type: 'textarea',
                maxLength: 200,
                admin: {
                  description: 'One or two lines shown under the name on the product page.',
                },
              },
              {
                name: 'description',
                type: 'richText',
                admin: { description: 'Full details: materials, ingredients, care, sizing.' },
              },
              {
                name: 'gallery',
                label: 'Photos',
                type: 'array',
                labels: { singular: 'Photo', plural: 'Photos' },
                admin: {
                  description: 'The first photo is the main one. Drag rows to reorder.',
                  initCollapsed: false,
                },
                fields: [{ name: 'image', type: 'upload', relationTo: 'media', required: true }],
              },
            ],
          },
          {
            label: 'Price & stock',
            fields: [
              // Price + stock fields from the ecommerce plugin.
              ...pluginFields,
              // Optional "was" price for showing items on sale. Uses the plugin's
              // amount field so it gets the same money input and is stored in
              // cents like `priceInUSD`.
              amountField({
                currenciesConfig: { defaultCurrency: 'USD', supportedCurrencies: [USD] },
                currency: USD,
                overrides: {
                  name: 'compareAtPriceInUSD',
                  label: 'Original price (USD)',
                  admin: {
                    description:
                      'Optional. Fill in to show this item as on sale: the original price is shown crossed out.',
                  },
                  validate: (
                    value: number | null | undefined,
                    { siblingData }: { siblingData: Record<string, unknown> },
                  ) => {
                    const price = siblingData?.priceInUSD
                    if (value == null || typeof price !== 'number') return true
                    return (
                      value > price ||
                      'The original price must be higher than the price, or left empty.'
                    )
                  },
                } as never,
              }),
            ],
          },
        ],
      },
      // ---- Sidebar ----
      slugField({ useAsSlug: 'title' }),
      {
        name: 'category',
        label: 'Collection',
        type: 'relationship',
        relationTo: 'categories',
        required: true,
        index: true,
        admin: { position: 'sidebar' },
      },
      {
        name: 'featured',
        label: 'Featured on home page',
        type: 'checkbox',
        defaultValue: false,
        index: true,
        admin: { position: 'sidebar' },
      },
    ],
  }
}
