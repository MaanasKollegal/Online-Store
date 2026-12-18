import { slugField, type Access, type CollectionConfig } from 'payload'

import { isAdmin } from '@/access'
import { checkRole } from '@/access/checkRole'

/** Admins see every collection; everyone else sees visible ones only. */
const adminOrVisible: Access = ({ req }) =>
  checkRole(['admin'], req.user) || { visible: { equals: true } }

/**
 * Categories: the store's collections, e.g. Clothing, Sauces, Jewelry.
 *
 * Called "Collections" in the admin and on the storefront because that is the
 * word shoppers expect. (In code we keep "categories" to avoid confusion with
 * Payload's own concept of a "collection" = a database table.)
 *
 * Each product belongs to exactly one category (see Products.ts).
 */
export const Categories: CollectionConfig = {
  slug: 'categories',
  labels: { singular: 'Collection', plural: 'Collections' },
  admin: {
    useAsTitle: 'title',
    defaultColumns: ['title', 'sortOrder', 'visible', 'updatedAt'],
    group: 'Catalog',
    description: 'Groups of products shown in the menu and on the home page.',
  },
  access: {
    // Admins see every collection; everyone else only visible ones, the same
    // rule the storefront queries use. (Was public, which listed hidden
    // collections at GET /api/categories, e.g. one not launched yet.)
    read: adminOrVisible,
    create: isAdmin,
    update: isAdmin,
    delete: isAdmin,
  },
  // Default order everywhere (admin list, menus): sortOrder, then title.
  defaultSort: ['sortOrder', 'title'],
  fields: [
    {
      name: 'title',
      type: 'text',
      required: true,
      unique: true,
    },
    // Adds a `slug` field (e.g. "sauces" → /shop/sauces) generated from the title,
    // with a lock toggle in the admin to edit it by hand.
    slugField({ useAsSlug: 'title' }),
    {
      name: 'tagline',
      type: 'text',
      admin: { description: 'One short line shown on the collection card on the home page.' },
    },
    {
      name: 'description',
      type: 'textarea',
      admin: { description: 'Shown at the top of the collection page.' },
    },
    {
      name: 'image',
      label: 'Cover photo',
      type: 'upload',
      relationTo: 'media',
      admin: {
        description: 'Shown on the collection card on the home page. Landscape (4:3) works best.',
      },
    },
    {
      name: 'sortOrder',
      type: 'number',
      defaultValue: 0,
      admin: {
        position: 'sidebar',
        description: 'Lower numbers appear first in the menu and on the home page.',
      },
    },
    {
      name: 'visible',
      label: 'Visible in store',
      type: 'checkbox',
      defaultValue: true,
      admin: {
        position: 'sidebar',
        description: 'Untick to hide the whole collection, and every product in it, from shoppers.',
      },
    },
  ],
}
