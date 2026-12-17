/**
 * Tests for scripts/check-node-version.cjs, the Node.js preflight check that
 * runs before `npm run dev` / `build` / `start`.
 *
 * These are plain unit tests (no Payload or database). They live in tests/int/
 * only because that is the folder `npm run test:int` already runs.
 *
 * The key cases are the real versions from the bug report: Node 22.11 (what
 * the store laptop had, which fails with Tailwind's "require() of ES Module"
 * error) must be rejected, and the current LTS lines must pass.
 */
import { spawnSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'

import nodeCheck from '../../scripts/check-node-version.cjs'
import pkg from '../../package.json'

const SCRIPT = path.resolve(__dirname, '../../scripts/check-node-version.cjs')

/** The range from package.json, so the tests follow it if it changes. */
const PROJECT_RANGE = pkg.engines.node

describe('parseVersion', () => {
  it('reads full, partial and v-prefixed versions', () => {
    expect(nodeCheck.parseVersion('v22.11.0')).toEqual({ major: 22, minor: 11, patch: 0 })
    expect(nodeCheck.parseVersion('24.24.0')).toEqual({ major: 24, minor: 24, patch: 0 })
    expect(nodeCheck.parseVersion('22.12')).toEqual({ major: 22, minor: 12, patch: null })
    expect(nodeCheck.parseVersion('26')).toEqual({ major: 26, minor: null, patch: null })
  })

  it('ignores pre-release and build suffixes', () => {
    expect(nodeCheck.parseVersion('27.0.0-pre')).toEqual({ major: 27, minor: 0, patch: 0 })
    expect(nodeCheck.parseVersion('v26.0.0-rc.1+abc')).toEqual({ major: 26, minor: 0, patch: 0 })
  })

  it('rejects things that are not versions', () => {
    expect(() => nodeCheck.parseVersion('latest')).toThrow()
    expect(() => nodeCheck.parseVersion('1.x')).toThrow()
    expect(() => nodeCheck.parseVersion('')).toThrow()
  })
})

describe("satisfies, with this project's engines range", () => {
  // Sanity check that the test is about the range we think it is. If someone
  // changes engines.node on purpose, update this line and the tables below.
  it('uses the expected range', () => {
    expect(PROJECT_RANGE).toBe('^22.23.5 || ^24.22.3 || >=26.13.1')
  })

  it.each([
    // The bug: Node 22.4-22.11 can't require() an ES module.
    ['22.11.0', false],
    // require(esm) works from 22.12, but Payload asks for a newer 22.x.
    ['22.12.0', false],
    ['22.23.4', false],
    ['22.23.5', true],
    ['22.24.0', true],
    ['23.11.1', false], // odd-numbered lines are never LTS
    ['24.22.2', false],
    ['24.22.3', true],
    ['24.24.0', true],
    ['25.9.0', false],
    ['26.13.0', false],
    ['26.13.1', true],
    ['26.15.0', true],
    ['27.0.0', true], // ">=26.13.1" has no upper bound
    ['20.19.0', false],
    ['18.20.4', false],
  ])('Node %s -> %s', (version, expected) => {
    expect(nodeCheck.satisfies(version, PROJECT_RANGE)).toBe(expected)
  })
})

describe('satisfies, other range syntax', () => {
  it.each([
    // caret: same major (or same minor/patch when the left parts are 0)
    ['1.2.3', '^1.2.3', true],
    ['1.9.0', '^1.2.3', true],
    ['2.0.0', '^1.2.3', false],
    ['1.2.2', '^1.2.3', false],
    ['0.2.5', '^0.2.3', true],
    ['0.3.0', '^0.2.3', false],
    ['0.0.4', '^0.0.3', false],
    // tilde: same minor
    ['22.12.9', '~22.12.0', true],
    ['22.13.0', '~22.12.0', false],
    // partial versions pin that line
    ['22.99.0', '22', true],
    ['23.0.0', '22', false],
    ['22.12.7', '22.12', true],
    ['22.13.0', '22.12', false],
    // plain comparators, with and without a space after the operator
    ['20.0.0', '>=20', true],
    ['19.9.9', '>= 20', false],
    ['20.0.1', '>20.0.0', true],
    ['20.0.0', '>20.0.0', false],
    ['18.0.0', '<20', true],
    ['20.0.0', '<=20.0.0', true],
    ['20.0.0', '=20.0.0', true],
    ['20.0.0', '20.0.0', true],
    ['20.0.1', '20.0.0', false],
    // partial versions with > and <= mean "past / up to the whole line", like npm
    ['20.9.9', '>20', false],
    ['21.0.0', '>20', true],
    ['20.1.5', '>20.1', false],
    ['20.2.0', '>20.1', true],
    ['22.99.0', '<=22', true],
    ['23.0.0', '<=22', false],
    // "and": every comparator in one alternative must hold
    ['20.5.0', '>=20 <21', true],
    ['21.0.0', '>=20 <21', false],
    // "or": any alternative may hold
    ['18.20.0', '^18.20.0 || >=20.9.0', true],
    ['19.0.0', '^18.20.0 || >=20.9.0', false],
  ])('%s in "%s" -> %s', (version, range, expected) => {
    expect(nodeCheck.satisfies(version, range)).toBe(expected)
  })

  it.each(['1.x', '*', '1.0.0 - 2.0.0', '', '>=20 ||'])(
    'throws on syntax it does not support: "%s"',
    (range) => {
      expect(() => nodeCheck.satisfies('20.0.0', range)).toThrow()
    },
  )
})

describe('checkNodeVersion', () => {
  it('reports ok / unsupported', () => {
    expect(nodeCheck.checkNodeVersion({ nodeVersion: '24.24.0', range: PROJECT_RANGE })).toEqual({
      status: 'ok',
    })
    expect(nodeCheck.checkNodeVersion({ nodeVersion: '22.11.0', range: PROJECT_RANGE })).toEqual({
      status: 'unsupported',
    })
  })

  it('reports unknown (and does not block) when the range is missing or unreadable', () => {
    expect(nodeCheck.checkNodeVersion({ nodeVersion: '24.24.0', range: undefined }).status).toBe(
      'unknown',
    )
    expect(nodeCheck.checkNodeVersion({ nodeVersion: '24.24.0', range: '1.x' }).status).toBe(
      'unknown',
    )
  })
})

describe('formatUnsupportedMessage', () => {
  const message = nodeCheck.formatUnsupportedMessage({
    nodeVersion: '22.11.0',
    range: PROJECT_RANGE,
    nvmrc: '26',
    requireModule: false,
  })

  it('says what is wrong and what is needed', () => {
    expect(message).toContain('Unsupported Node.js version: v22.11.0')
    expect(message).toContain(PROJECT_RANGE)
    expect(message).toContain('Node.js 26 LTS')
  })

  it('names the error the person actually saw, so it is searchable', () => {
    expect(message).toContain('require() of ES Module')
    expect(message).toContain('process.features.require_module is false')
  })

  it('gives Windows fix steps and points to the guide', () => {
    expect(message).toContain('winget install OpenJS.NodeJS.LTS')
    expect(message).toContain('nvm install 26; nvm use 26')
    expect(message).toContain('npm ci')
    expect(message).toContain('docs/WINDOWS-SETUP.md')
  })

  it('leaves out the require_module line when Node does not report it', () => {
    const older = nodeCheck.formatUnsupportedMessage({
      nodeVersion: '20.10.0',
      range: PROJECT_RANGE,
      nvmrc: null,
      requireModule: undefined,
    })
    expect(older).not.toContain('process.features.require_module')
    expect(older).toContain('Recommended: the current Node.js LTS.')
  })
})

describe('clearNextCacheIfNodeChanged (the --dev cache reset)', () => {
  let root: string

  /** A throwaway project folder with node_modules/ and a fake .next cache. */
  function makeProject({ withNext = true } = {}) {
    root = mkdtempSync(path.join(tmpdir(), 'check-node-'))
    mkdirSync(path.join(root, 'node_modules'))
    if (withNext) {
      mkdirSync(path.join(root, '.next', 'dev'), { recursive: true })
      writeFileSync(path.join(root, '.next', 'dev', 'cached-error.txt'), 'old build error')
    }
    return root
  }
  const stampFile = () =>
    path.join(root, 'node_modules', '.cache', 'online-store', 'dev-node-version')

  afterEach(() => {
    if (root) rmSync(root, { recursive: true, force: true })
  })

  it('clears .next the first time (no stamp yet) and records the version', () => {
    makeProject()
    expect(nodeCheck.clearNextCacheIfNodeChanged('26.15.0', root)).toBe('cleared')
    expect(existsSync(path.join(root, '.next'))).toBe(false)
    expect(readFileSync(stampFile(), 'utf8').trim()).toBe('26.15.0')
  })

  it('keeps .next while the Node version stays the same', () => {
    makeProject()
    nodeCheck.clearNextCacheIfNodeChanged('26.15.0', root)
    mkdirSync(path.join(root, '.next'))
    expect(nodeCheck.clearNextCacheIfNodeChanged('26.15.0', root)).toBe('unchanged')
    expect(existsSync(path.join(root, '.next'))).toBe(true)
  })

  it('clears .next again after a Node upgrade', () => {
    makeProject()
    nodeCheck.clearNextCacheIfNodeChanged('22.11.0', root)
    mkdirSync(path.join(root, '.next'))
    expect(nodeCheck.clearNextCacheIfNodeChanged('26.15.0', root)).toBe('cleared')
    expect(existsSync(path.join(root, '.next'))).toBe(false)
    expect(readFileSync(stampFile(), 'utf8').trim()).toBe('26.15.0')
  })

  it('only records the version when there is no .next yet', () => {
    makeProject({ withNext: false })
    expect(nodeCheck.clearNextCacheIfNodeChanged('26.15.0', root)).toBe('stamped')
    expect(readFileSync(stampFile(), 'utf8').trim()).toBe('26.15.0')
  })

  it('does nothing before `npm install` (no node_modules/)', () => {
    root = mkdtempSync(path.join(tmpdir(), 'check-node-'))
    expect(nodeCheck.clearNextCacheIfNodeChanged('26.15.0', root)).toBe('unchanged')
    expect(existsSync(path.join(root, 'node_modules'))).toBe(false)
  })
})

describe('the script as npm runs it', () => {
  it('passes on the Node.js running these tests', () => {
    // The tests themselves must run on a supported Node, so this should pass.
    // (No --dev flag, so it never touches this checkout's .next folder.)
    const result = spawnSync(process.execPath, [SCRIPT], { encoding: 'utf8' })
    expect(result.status).toBe(0)
    expect(result.stderr).toBe('')
  })

  it('can be skipped with SKIP_NODE_VERSION_CHECK=1', () => {
    const result = spawnSync(process.execPath, [SCRIPT], {
      encoding: 'utf8',
      env: { ...process.env, SKIP_NODE_VERSION_CHECK: '1' },
    })
    expect(result.status).toBe(0)
    expect(result.stderr).toContain('SKIP_NODE_VERSION_CHECK is set')
  })
})
