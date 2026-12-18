/**
 * src/lib/security/clientIp.ts: which address a request is counted under.
 * Pure functions, no database or server needed.
 */
import { describe, expect, it } from 'vitest'

import {
  expandIpv6,
  getClientIp,
  normaliseIp,
  parseProxyCount,
  rateLimitKey,
  UNKNOWN_IP,
} from '@/lib/security/clientIp'

const h = (values: Record<string, string>) => new Headers(values)

describe('getClientIp', () => {
  it('uses the right-most X-Forwarded-For entry by default (one trusted proxy)', () => {
    // The client typed 6.6.6.6 itself; our proxy appended the real address.
    expect(getClientIp(h({ 'x-forwarded-for': '6.6.6.6, 203.0.113.7' }), {})).toBe('203.0.113.7')
  })

  it('never trusts the left-most entry, so a forged header cannot pick the bucket', () => {
    const a = getClientIp(h({ 'x-forwarded-for': '1.1.1.1, 203.0.113.7' }), {})
    const b = getClientIp(h({ 'x-forwarded-for': '2.2.2.2, 203.0.113.7' }), {})
    expect(a).toBe(b)
  })

  it('counts TRUSTED_PROXY_COUNT entries from the right', () => {
    const xff = '6.6.6.6, 198.51.100.4, 10.0.0.2'
    expect(getClientIp(h({ 'x-forwarded-for': xff }), { TRUSTED_PROXY_COUNT: '0' })).toBe(
      '10.0.0.2',
    )
    expect(getClientIp(h({ 'x-forwarded-for': xff }), { TRUSTED_PROXY_COUNT: '1' })).toBe(
      '10.0.0.2',
    )
    expect(getClientIp(h({ 'x-forwarded-for': xff }), { TRUSTED_PROXY_COUNT: '2' })).toBe(
      '198.51.100.4',
    )
  })

  it('falls back to the left-most entry when there are fewer entries than proxies', () => {
    expect(getClientIp(h({ 'x-forwarded-for': '203.0.113.7' }), { TRUSTED_PROXY_COUNT: '3' })).toBe(
      '203.0.113.7',
    )
  })

  it('prefers CLIENT_IP_HEADER when configured', () => {
    const headers = h({ 'cf-connecting-ip': '203.0.113.9', 'x-forwarded-for': '10.0.0.1' })
    expect(getClientIp(headers, { CLIENT_IP_HEADER: 'CF-Connecting-IP' })).toBe('203.0.113.9')
  })

  it('ignores CLIENT_IP_HEADER when that header is missing or invalid', () => {
    const headers = h({ 'cf-connecting-ip': 'garbage', 'x-forwarded-for': '203.0.113.7' })
    expect(getClientIp(headers, { CLIENT_IP_HEADER: 'cf-connecting-ip' })).toBe('203.0.113.7')
  })

  it('returns UNKNOWN_IP when nothing usable is present', () => {
    expect(getClientIp(h({}), {})).toBe(UNKNOWN_IP)
    expect(getClientIp(h({ 'x-forwarded-for': 'unknown' }), {})).toBe(UNKNOWN_IP)
  })

  it('unwraps the IPv4-mapped form Node reports on dual-stack sockets', () => {
    expect(getClientIp(h({ 'x-forwarded-for': '::ffff:127.0.0.1' }), {})).toBe('127.0.0.1')
  })
})

describe('normaliseIp', () => {
  it.each([
    ['203.0.113.7', '203.0.113.7'],
    [' 203.0.113.7 ', '203.0.113.7'],
    ['203.0.113.7:51234', '203.0.113.7'],
    ['[2001:DB8::1]:443', '2001:db8::1'],
    ['"2001:db8::1"', '2001:db8::1'],
    ['fe80::1%eth0', 'fe80::1'],
    ['::1', '::1'],
  ])('%s → %s', (raw, expected) => {
    expect(normaliseIp(raw)).toBe(expected)
  })

  it.each(['', 'unknown', '_hidden', '999.1.1.1', '1.2.3', 'a:b:c', '1::2::3', 'x'.repeat(60)])(
    'rejects %s',
    (raw) => {
      expect(normaliseIp(raw)).toBe('')
    },
  )
})

describe('rateLimitKey', () => {
  it('keeps IPv4 addresses as they are', () => {
    expect(rateLimitKey('203.0.113.7')).toBe('203.0.113.7')
  })

  it('groups IPv6 addresses by their /64 network', () => {
    expect(rateLimitKey('2001:db8:1:2:aaaa::1')).toBe('2001:db8:1:2::/64')
    expect(rateLimitKey('2001:db8:1:2:ffff:ffff:ffff:ffff')).toBe('2001:db8:1:2::/64')
    expect(rateLimitKey('2001:db8:1:3::1')).toBe('2001:db8:1:3::/64')
    expect(rateLimitKey('::1')).toBe('0:0:0:0::/64')
  })
})

describe('expandIpv6', () => {
  it('expands :: and embedded IPv4', () => {
    expect(expandIpv6('2001:db8::1')).toEqual([
      '2001',
      '0db8',
      '0000',
      '0000',
      '0000',
      '0000',
      '0000',
      '0001',
    ])
    expect(expandIpv6('::ffff:1.2.3.4')?.slice(-2)).toEqual(['0102', '0304'])
  })

  it('rejects malformed input', () => {
    expect(expandIpv6('1:2:3:4:5:6:7')).toBeNull()
    expect(expandIpv6('1:2:3:4:5:6:7:8:9')).toBeNull()
    expect(expandIpv6('12345::1')).toBeNull()
  })
})

describe('parseProxyCount', () => {
  it('defaults to 1 and rejects nonsense', () => {
    expect(parseProxyCount(undefined)).toBe(1)
    expect(parseProxyCount('')).toBe(1)
    expect(parseProxyCount('-1')).toBe(1)
    expect(parseProxyCount('1.5')).toBe(1)
    expect(parseProxyCount('abc')).toBe(1)
    expect(parseProxyCount('0')).toBe(0)
    expect(parseProxyCount('2')).toBe(2)
  })
})
