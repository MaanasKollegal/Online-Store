#!/usr/bin/env node
/**
 * Node.js version preflight check.
 *
 * Runs automatically before `npm run dev`, `npm run devsafe`, `npm run build`
 * and `npm start` (the `pre*` scripts in package.json), and by hand with
 * `npm run check:node`.
 *
 * WHY THIS EXISTS
 * ---------------
 * On an older Node.js the dev server starts fine, but every page then fails
 * with a confusing Turbopack error:
 *
 *   Error evaluating Node.js code
 *   Error: require() of ES Module ...\@tailwindcss\node\node_modules\magic-string\dist\index.mjs not supported.
 *
 * The chain is: Tailwind CSS 4's PostCSS plugin -> @tailwindcss/node (published
 * as CommonJS) -> `require("magic-string")`, and magic-string 1.x is published
 * as an ES module only. Loading an ES module with `require()` ("require(esm)")
 * only works on Node.js 20.19+ / 22.12+ (and 23+). On anything older, Node
 * throws ERR_REQUIRE_ESM.
 *
 * package.json already declared the supported range in `engines.node`, but npm
 * treats `engines` as advice: for the project itself `npm install` doesn't even
 * warn, so nothing stopped the dev server from starting on the wrong Node.
 * This script turns that advice into a clear, early failure with instructions.
 * (`engine-strict=true` in .npmrc does the same for `npm install` / `npm ci`.)
 *
 * WHAT IT DOES
 * ------------
 * 1. Reads the supported range from package.json `engines.node`, so there is
 *    one source of truth, and compares it with the running Node.js.
 * 2. If the version is unsupported: prints what is wrong, why, and how to fix
 *    it (Windows first), then exits with code 1 so npm stops before Next.js
 *    starts.
 * 3. With `--dev` (used by `predev`): if the Node.js version changed since the
 *    last `npm run dev`, deletes the `.next` folder. Turbopack's dev cache
 *    lives there and it remembers failed builds, so an error from the old Node
 *    would otherwise keep showing even after upgrading.
 *
 * DESIGN NOTES
 * ------------
 * - CommonJS (`.cjs`) and conservative syntax (no `?.` or `??`) on purpose:
 *   the whole point is to run on Node versions that are too old for the
 *   project, so this file must not itself fail to parse or load there.
 * - No dependencies: `npm run dev` may be tried before `npm install` ever was,
 *   and this runs first. That is why it carries a tiny version-range checker
 *   (cross-checked against npm's own `semver` package) instead of using the
 *   `semver` package. It supports what `engines` fields use in practice
 *   (`^`, `~`, `>=`, `>`, `<=`, `<`, `=`, exact and partial versions, spaces
 *   for "and", `||` for "or"). For anything else it warns and lets you through
 *   rather than blocking on its own limitation.
 * - Escape hatch: set SKIP_NODE_VERSION_CHECK=1 to skip the check (for example
 *   to try a brand-new Node release). Expect the error above if you skip it on
 *   an old Node.
 */
'use strict'

// CommonJS on purpose (see "Design notes" above), so `require` is the right tool
// here; the TypeScript lint rule against it is meant for .ts/.tsx/ESM code.
/* eslint-disable @typescript-eslint/no-require-imports */
const fs = require('fs')
const path = require('path')

/** Project root: this file lives in <root>/scripts/. */
const ROOT = path.resolve(__dirname, '..')

/**
 * Where the "Node version that last ran the dev server" stamp is kept, relative
 * to the project root. It's inside node_modules/.cache (the conventional place
 * for tool caches, and already git-ignored), not inside .next, so it survives
 * `next build` and `npm run devsafe` but is reset by a fresh `npm ci`.
 */
const STAMP_PATH = ['node_modules', '.cache', 'online-store', 'dev-node-version']

/* -------------------------------------------------------------------------- */
/* Version parsing and range matching                                          */
/* -------------------------------------------------------------------------- */

/**
 * Parses "v22.11.0", "22.11.0", "22.11" or "22" into numbers.
 * Missing parts are `null` (so "22" means "any 22.x.y" in a caret/tilde range).
 * Anything after the patch number (e.g. "-pre", "-rc.1", "+build") is ignored:
 * this checker treats pre-release Node builds like the release they precede.
 *
 * @param {string} input
 * @returns {{ major: number, minor: number | null, patch: number | null }}
 */
function parseVersion(input) {
  const match = /^\s*v?(\d+)(?:\.(\d+))?(?:\.(\d+))?(?:[-+].*)?\s*$/.exec(String(input))
  if (!match) {
    throw new Error('Unrecognised version: "' + input + '"')
  }
  return {
    major: Number(match[1]),
    minor: match[2] === undefined ? null : Number(match[2]),
    patch: match[3] === undefined ? null : Number(match[3]),
  }
}

/**
 * Compares two versions part by part (missing parts count as 0).
 * @returns {number} negative if a < b, 0 if equal, positive if a > b
 */
function compareVersions(a, b) {
  return a.major - b.major || (a.minor || 0) - (b.minor || 0) || (a.patch || 0) - (b.patch || 0)
}

/**
 * Turns one comparator ("^22.23.5", ">=26.13.1", "24", ...) into a list of
 * simple { op, version } bounds that must all hold. Follows npm's semver rules:
 *
 *   ^22.23.5  ->  >=22.23.5  <23.0.0    (same major)
 *   ~22.23.5  ->  >=22.23.5  <22.24.0   (same minor)
 *   22        ->  >=22.0.0   <23.0.0    (partial version = that whole line)
 *   22.12     ->  >=22.12.0  <22.13.0
 *   >22       ->  >=23.0.0               (greater than the whole 22 line)
 *   <=22      ->  <23.0.0                (up to and including any 22.x)
 *
 * @param {string} comparator
 * @returns {Array<{ op: string, version: ReturnType<typeof parseVersion> }>}
 */
function comparatorToBounds(comparator) {
  const match = /^(\^|~|>=|<=|>|<|=)?\s*(.+)$/.exec(comparator)
  if (!match) {
    throw new Error('Unsupported version range part: "' + comparator + '"')
  }
  const op = match[1] || ''
  const v = parseVersion(match[2]) // throws on "x" wildcards, "*", hyphen ranges, ...
  const lower = { major: v.major, minor: v.minor || 0, patch: v.patch || 0 }

  if (op === '^') {
    // Upper bound: bump the left-most non-zero part (npm semver caret rules).
    let upper
    if (v.major > 0 || v.minor === null) upper = { major: v.major + 1, minor: 0, patch: 0 }
    else if (v.minor > 0 || v.patch === null) upper = { major: 0, minor: v.minor + 1, patch: 0 }
    else upper = { major: 0, minor: 0, patch: v.patch + 1 }
    return [
      { op: '>=', version: lower },
      { op: '<', version: upper },
    ]
  }

  // The first version after the line a partial/tilde version names:
  // "22" -> 23.0.0, "22.12" or "~22.12.3" -> 22.13.0.
  const isPartial = v.minor === null || v.patch === null
  const nextLine =
    v.minor === null
      ? { major: v.major + 1, minor: 0, patch: 0 }
      : { major: v.major, minor: v.minor + 1, patch: 0 }

  if (op === '~' || (isPartial && (op === '' || op === '='))) {
    // "~22.12.3" and bare partial versions such as "22" or "22.12" pin the line.
    return [
      { op: '>=', version: lower },
      { op: '<', version: nextLine },
    ]
  }
  if (isPartial && op === '>') return [{ op: '>=', version: nextLine }] // ">22" = 23.0.0 and up
  if (isPartial && op === '<=') return [{ op: '<', version: nextLine }] // "<=22" = any 22.x

  return [{ op: op || '=', version: lower }]
}

/** Checks a version against one simple bound. */
function meetsBound(version, bound) {
  const cmp = compareVersions(version, bound.version)
  switch (bound.op) {
    case '>=':
      return cmp >= 0
    case '>':
      return cmp > 0
    case '<=':
      return cmp <= 0
    case '<':
      return cmp < 0
    default:
      return cmp === 0
  }
}

/**
 * Parses an npm-style range into alternatives ("or"), each a list of bounds
 * that must all hold ("and"). The WHOLE range is parsed before anything is
 * evaluated, so unsupported syntax anywhere in it always throws, instead of
 * being silently skipped (or misread) when an earlier part already decided.
 *
 * @param {string} range
 * @returns {Array<Array<{ op: string, version: ReturnType<typeof parseVersion> }>>}
 */
function parseRange(range) {
  return String(range)
    .split('||')
    .map(function (alternative) {
      // ">= 22" (space after the operator) is allowed, so glue those first;
      // then spaces separate comparators that must ALL hold.
      const comparators = alternative
        .trim()
        .replace(/(\^|~|>=|<=|>|<|=)\s+/g, '$1')
        .split(/\s+/)
        .filter(Boolean)
      if (comparators.length === 0) {
        throw new Error('Empty version range alternative in "' + range + '"')
      }
      return comparators.reduce(function (bounds, comparator) {
        return bounds.concat(comparatorToBounds(comparator))
      }, [])
    })
}

/**
 * Does `version` satisfy the npm-style `range`?
 *
 *   satisfies('22.11.0', '^22.23.5 || ^24.22.3 || >=26.13.1')  // false
 *   satisfies('24.24.0', '^22.23.5 || ^24.22.3 || >=26.13.1')  // true
 *
 * Throws if the range uses syntax this small checker doesn't support.
 *
 * @param {string} version
 * @param {string} range
 * @returns {boolean}
 */
function satisfies(version, range) {
  const v = parseVersion(version)
  return parseRange(range).some(function (bounds) {
    return bounds.every(function (bound) {
      return meetsBound(v, bound)
    })
  })
}

/* -------------------------------------------------------------------------- */
/* The check itself                                                            */
/* -------------------------------------------------------------------------- */

/**
 * Compares a Node.js version with the range from package.json.
 * Pure (no I/O), so the tests can call it with any version.
 *
 * @param {{ nodeVersion: string, range: string | undefined }} input
 * @returns {{ status: 'ok' | 'unsupported' | 'unknown', reason?: string }}
 *   'unknown' means the range couldn't be read or parsed (the caller warns
 *   and continues rather than blocking).
 */
function checkNodeVersion(input) {
  if (!input.range) {
    return { status: 'unknown', reason: 'package.json has no "engines.node" range' }
  }
  try {
    return { status: satisfies(input.nodeVersion, input.range) ? 'ok' : 'unsupported' }
  } catch (error) {
    return { status: 'unknown', reason: error.message }
  }
}

/** Reads `engines.node` from the project's package.json (undefined if absent). */
function readEnginesRange() {
  const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8'))
  return pkg.engines && pkg.engines.node
}

/** Reads the one-line version from .nvmrc, for the help text. */
function readNvmrc() {
  try {
    return fs.readFileSync(path.join(ROOT, '.nvmrc'), 'utf8').trim()
  } catch (_error) {
    return null
  }
}

/**
 * The message shown when the Node.js version is unsupported.
 * Exported so the tests can check it mentions the important bits.
 *
 * @param {{ nodeVersion: string, range: string, nvmrc: string | null, requireModule: boolean | undefined }} info
 * @returns {string}
 */
function formatUnsupportedMessage(info) {
  // .nvmrc holds a major version such as "26"; fall back to generic wording.
  const nvmrc = info.nvmrc || 'lts'
  const lines = [
    '',
    '------------------------------------------------------------------------------',
    ' Unsupported Node.js version: v' + info.nodeVersion.replace(/^v/, ''),
    '------------------------------------------------------------------------------',
    '',
    ' This project needs Node.js ' + info.range,
    ' (package.json "engines.node": the versions Payload CMS 3 supports).',
    info.nvmrc
      ? ' Recommended: Node.js ' + info.nvmrc + ' LTS (the version in .nvmrc).'
      : ' Recommended: the current Node.js LTS.',
    '',
    ' Why it matters: on older versions every page fails with',
    '   "Error evaluating Node.js code ... require() of ES Module ... not supported"',
    ' because Tailwind CSS 4 needs Node to load an ES module with require(),',
    ' which Node only supports from 22.12 / 20.19 onwards.',
  ]
  if (info.requireModule === false) {
    // Direct evidence: Node 22.10+ exposes whether require(esm) is available.
    lines.push(' Your Node confirms it: process.features.require_module is false.')
  }
  lines.push(
    '',
    ' How to fix it on Windows (PowerShell):',
    '   1. Install the LTS: download it from https://nodejs.org and run the installer',
    '      (it replaces the old version), or run:',
    '        winget install OpenJS.NodeJS.LTS',
    '      With a version manager instead:  fnm install; fnm use   (reads .nvmrc)',
    '                                   or  nvm install ' + nvmrc + '; nvm use ' + nvmrc,
    '   2. Close and reopen the terminal AND VS Code, then check: node -v',
    '   3. In this folder, reinstall and start again:',
    '        npm ci',
    '        npm run dev',
    '',
    ' macOS / Linux: install the LTS from https://nodejs.org, or run `fnm install` /',
    ' `nvm install` in this folder (both read .nvmrc), then `npm ci` and `npm run dev`.',
    '',
    ' Step-by-step guide: docs/WINDOWS-SETUP.md',
    ' To skip this check anyway: set SKIP_NODE_VERSION_CHECK=1 (not recommended).',
    '------------------------------------------------------------------------------',
    '',
  )
  return lines.join('\n')
}

/**
 * `--dev` only: delete `.next` when the Node.js version changed since the last
 * `npm run dev`, so Turbopack can't replay an error cached by the old version.
 * Best effort: any problem here is reported but never stops the dev server.
 *
 * @param {string} nodeVersion e.g. "24.24.0"
 * @param {string} [root] project root (the tests pass a temporary folder)
 * @returns {'unchanged' | 'cleared' | 'stamped' | 'failed'} what happened:
 *   'stamped' = version changed (or first run) but there was no .next to clear
 */
function clearNextCacheIfNodeChanged(nodeVersion, root) {
  root = root || ROOT
  const stampFile = path.join(root, ...STAMP_PATH)

  // Nothing installed yet: `next` will fail with its own message anyway, and
  // we don't want to create node_modules/ just to hold the stamp.
  if (!fs.existsSync(path.join(root, 'node_modules'))) return 'unchanged'

  let previous = null
  try {
    previous = fs.readFileSync(stampFile, 'utf8').trim()
  } catch (_error) {
    // No stamp yet: first dev run with this script, or right after `npm ci`.
  }
  if (previous === nodeVersion) return 'unchanged'

  const nextDir = path.join(root, '.next')
  try {
    const hadCache = fs.existsSync(nextDir)
    if (hadCache) {
      fs.rmSync(nextDir, { recursive: true, force: true })
      console.log(
        '[check-node] Cleared the Next.js cache (.next): it was last used with ' +
          (previous ? 'Node.js v' + previous : 'an unknown Node.js version') +
          ' and you are now on v' +
          nodeVersion +
          '.\n[check-node] Turbopack keeps build errors in that cache, so an error from the old' +
          ' version could otherwise keep showing. The first page load will be a little slower.',
      )
    }
    fs.mkdirSync(path.dirname(stampFile), { recursive: true })
    fs.writeFileSync(stampFile, nodeVersion + '\n')
    return hadCache ? 'cleared' : 'stamped'
  } catch (error) {
    // Typical on Windows: another `npm run dev` still has files in .next open.
    console.warn(
      '[check-node] Could not clear the .next cache (' +
        error.message +
        ').\n[check-node] If you see an old build error, stop every running dev server and run `npm run devsafe`.',
    )
    return 'failed'
  }
}

/** Command-line entry point. Returns the process exit code. */
function main(argv) {
  const nodeVersion = process.versions.node

  if (process.env.SKIP_NODE_VERSION_CHECK && process.env.SKIP_NODE_VERSION_CHECK !== '0') {
    console.warn(
      '[check-node] SKIP_NODE_VERSION_CHECK is set: not checking Node.js v' + nodeVersion + '.',
    )
    return 0
  }

  let range
  try {
    range = readEnginesRange()
  } catch (error) {
    console.warn('[check-node] Could not read package.json (' + error.message + '); skipping.')
    return 0
  }

  const result = checkNodeVersion({ nodeVersion: nodeVersion, range: range })

  if (result.status === 'unsupported') {
    console.error(
      formatUnsupportedMessage({
        nodeVersion: nodeVersion,
        range: range,
        nvmrc: readNvmrc(),
        requireModule: process.features && process.features.require_module,
      }),
    )
    return 1
  }

  if (result.status === 'unknown') {
    console.warn(
      '[check-node] Could not check the Node.js version (' + result.reason + '); continuing.',
    )
  }

  if (argv.indexOf('--dev') !== -1) {
    clearNextCacheIfNodeChanged(nodeVersion)
  }
  return 0
}

module.exports = {
  parseVersion: parseVersion,
  satisfies: satisfies,
  checkNodeVersion: checkNodeVersion,
  formatUnsupportedMessage: formatUnsupportedMessage,
  clearNextCacheIfNodeChanged: clearNextCacheIfNodeChanged,
  main: main,
}

// Run only when executed directly (`node scripts/check-node-version.cjs`),
// not when the tests import this file.
if (require.main === module) {
  process.exitCode = main(process.argv.slice(2))
}
