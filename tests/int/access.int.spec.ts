/**
 * Access-control tests: who can see and change what.
 *
 * `overrideAccess: false` makes the Local API apply the same rules as the
 * REST API and admin panel; `user` says who is asking (undefined = a
 * logged-out visitor).
 */
import config from '@payload-config'
import { getPayload, type Payload, type RequiredDataFromCollectionSlug } from 'payload'
import { beforeAll, describe, expect, it } from 'vitest'

import type { User } from '@/payload-types'

/**
 * New-account data with no roles, like the admin's "Create first user" screen
 * sends. (`roles` is required in the generated type because it has a default,
 * so the cast tells TypeScript we are leaving it out on purpose.)
 */
const withoutRoles = (email: string) =>
  ({ email, password: 'pw-test-1' }) as unknown as RequiredDataFromCollectionSlug<'users'>

let payload: Payload
let admin: User
let customer: User

beforeAll(async () => {
  payload = await getPayload({ config })
  await payload.delete({ collection: 'users', where: { id: { exists: true } } })
})

describe('users', () => {
  it('makes the first account an admin', async () => {
    admin = await payload.create({ collection: 'users', data: withoutRoles('owner@example.com') })
    expect(admin.roles).toContain('admin')
  })

  it('gives later accounts the customer role only', async () => {
    customer = await payload.create({
      collection: 'users',
      data: withoutRoles('shopper@example.com'),
    })
    expect(customer.roles).toEqual(['customer'])
  })

  it('stops a customer from making themselves an admin', async () => {
    await payload.update({
      collection: 'users',
      id: customer.id,
      data: { roles: ['admin'] },
      overrideAccess: false,
      user: customer,
    })
    const reloaded = await payload.findByID({ collection: 'users', id: customer.id })
    expect(reloaded.roles).toEqual(['customer'])
  })

  it('lets a customer read only their own account', async () => {
    const { docs } = await payload.find({
      collection: 'users',
      overrideAccess: false,
      user: customer,
    })
    expect(docs.map((u) => u.id)).toEqual([customer.id])
  })

  it('hides all accounts from logged-out visitors', async () => {
    await expect(payload.find({ collection: 'users', overrideAccess: false })).rejects.toThrow()
  })
})

describe('catalog', () => {
  let categoryId: number

  beforeAll(async () => {
    // Other test files share this database: start from an empty catalog.
    await payload.delete({ collection: 'products', where: { id: { exists: true } }, trash: true })
    await payload.delete({ collection: 'categories', where: { id: { exists: true } } })

    const category = await payload.create({
      collection: 'categories',
      data: { title: 'Access test', slug: 'access-test' },
    })
    categoryId = category.id
    await payload.create({
      collection: 'products',
      data: {
        title: 'Published item',
        slug: 'published-item',
        category: categoryId,
        _status: 'published',
        priceInUSD: 100,
      },
    })
    await payload.create({
      collection: 'products',
      data: {
        title: 'Draft item',
        slug: 'draft-item',
        category: categoryId,
        _status: 'draft',
        priceInUSD: 100,
      },
    })
  })

  it('shows visitors published products only', async () => {
    const { docs } = await payload.find({ collection: 'products', overrideAccess: false, depth: 0 })
    expect(docs.map((p) => p.slug)).toEqual(['published-item'])
  })

  it('shows admins drafts as well', async () => {
    const { docs } = await payload.find({
      collection: 'products',
      overrideAccess: false,
      user: admin,
      depth: 0,
    })
    expect(docs.map((p) => p.slug).sort()).toEqual(['draft-item', 'published-item'])
  })

  it('lets only admins create products', async () => {
    const data = {
      title: 'Sneaky',
      slug: 'sneaky',
      category: categoryId,
      _status: 'published' as const,
    }
    await expect(
      payload.create({ collection: 'products', data, overrideAccess: false, user: customer }),
    ).rejects.toThrow()
    await expect(
      payload.create({ collection: 'products', data, overrideAccess: false }),
    ).rejects.toThrow()
  })

  it('lets only admins edit site settings', async () => {
    const data = { storeName: 'Hacked' }
    await expect(
      payload.updateGlobal({ slug: 'site-settings', data, overrideAccess: false, user: customer }),
    ).rejects.toThrow()
    const updated = await payload.updateGlobal({
      slug: 'site-settings',
      data: { storeName: 'Test store' },
      overrideAccess: false,
      user: admin,
    })
    expect(updated.storeName).toBe('Test store')
  })

  it('keeps carts and orders private', async () => {
    for (const collection of ['carts', 'orders', 'transactions', 'addresses'] as const) {
      await expect(payload.find({ collection, overrideAccess: false })).rejects.toThrow()
    }
  })
})
