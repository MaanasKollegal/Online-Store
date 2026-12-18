import type { CollectionConfig, FieldHook } from 'payload'

import { adminOnlyFieldAccess, adminOrSelf, isAdmin } from '@/access'
import { checkRole, type Role } from '@/access/checkRole'

/**
 * The very first account created on a fresh database becomes an admin.
 *
 * Payload shows a "Create your first user" screen at /admin on an empty
 * database. Without this hook that user would get the default `customer`
 * role and be locked out of the admin panel.
 */
const ensureFirstUserIsAdmin: FieldHook = async ({ operation, req, value }) => {
  if (operation !== 'create') return value

  const { totalDocs } = await req.payload.count({ collection: 'users' })
  const roles: Role[] = Array.isArray(value) ? value : []
  if (totalDocs === 0 && !roles.includes('admin')) return [...roles, 'admin']
  return value
}

/**
 * Users: people who can log in.
 *
 * Phase 1 only needs admin accounts (the store owner). The `customer` role is
 * defined now because the ecommerce plugin uses this same collection for
 * shopper accounts and order history in later phases.
 */
export const Users: CollectionConfig = {
  slug: 'users',
  admin: {
    useAsTitle: 'email',
    defaultColumns: ['email', 'name', 'roles'],
    group: 'Settings',
  },
  auth: {
    // Stay logged in to the admin for two weeks (seconds).
    tokenExpiration: 60 * 60 * 24 * 14,
  },
  access: {
    // Who may open the admin panel at /admin at all.
    admin: ({ req }) => checkRole(['admin'], req.user),
    create: isAdmin,
    read: adminOrSelf,
    update: adminOrSelf,
    delete: isAdmin,
    unlock: isAdmin,
  },
  fields: [
    // `email` and `password` are added automatically by `auth: true`.
    {
      name: 'name',
      type: 'text',
    },
    {
      name: 'roles',
      type: 'select',
      hasMany: true,
      defaultValue: ['customer'],
      required: true,
      options: [
        { label: 'Admin', value: 'admin' },
        { label: 'Customer', value: 'customer' },
      ],
      // Only admins can see or change roles, so nobody can promote themselves.
      access: {
        create: adminOnlyFieldAccess,
        read: adminOnlyFieldAccess,
        update: adminOnlyFieldAccess,
      },
      hooks: {
        beforeChange: [ensureFirstUserIsAdmin],
      },
      admin: {
        description: 'Admins can use this admin panel. Customers can only shop.',
      },
    },
  ],
}
