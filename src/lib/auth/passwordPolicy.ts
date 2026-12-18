/**
 * Password rules for admin logins.
 *
 * Payload's built-in check only asks for 3 characters, which a script can
 * guess in seconds. This file holds the store's own, stricter rules. They
 * are pure functions with no database access, so the hook in
 * src/lib/auth/hooks.ts, the seed script and the tests all share one copy.
 *
 * ## The rules, and why these ones
 *
 * They follow NIST SP 800-63B, the US government's guidance on passwords,
 * and the OWASP Authentication Cheat Sheet:
 *
 *   1. At least 12 characters. Length matters far more than symbols:
 *      "river-lamp-cactus-42" is much harder to guess than "P@ss1!".
 *   2. At most 128 characters. Long passphrases are welcome; the cap only
 *      stops someone sending a 10 MB "password" to keep the server busy
 *      hashing it.
 *   3. No "must contain a symbol and a capital" rules. NIST advises against
 *      them: people respond with "Password1!", which meets every rule and is
 *      one of the first guesses in any attack.
 *   4. Instead, refuse passwords that are easy to guess even when long:
 *        - built from a very common password, also with letters swapped for
 *          look-alike digits or symbols ("P@ssw0rd2024!" is "password")
 *        - a run along the keyboard or the alphabet ("qwertyuiop12",
 *          "123456789012", "abcdefghijkl")
 *        - only a few different characters ("aaaaaaaaaaaa", "abababababab")
 *        - containing the account's email address, its name before the @,
 *          or the person's name
 *
 * A password manager (1Password, Bitwarden, the one built into your browser)
 * that generates a random password passes all of these. So does a passphrase
 * of four or more random words.
 *
 * ## Where the rules apply
 *
 * See enforcePasswordPolicy in src/lib/auth/hooks.ts: creating the first
 * admin, adding a user, changing a password and resetting a forgotten one,
 * whether in the admin panel or through the REST API. `npm run seed` checks
 * SEED_ADMIN_PASSWORD with the same function before creating your login.
 */

/** Shortest password accepted. */
export const PASSWORD_MIN_LENGTH = 12

/** Longest password accepted (see rule 2 above). */
export const PASSWORD_MAX_LENGTH = 128

/** A password needs at least this many different characters. */
export const PASSWORD_MIN_DISTINCT_CHARACTERS = 5

/** One-line summary for help text in the admin and in error messages. */
export const PASSWORD_RULES_SUMMARY = `Use at least ${PASSWORD_MIN_LENGTH} characters. A passphrase of four random words, or a password from a password manager, works well. Common passwords, keyboard runs and passwords containing your email or name are refused.`

/**
 * Words that make up the most-guessed passwords, as a "core" with digits and
 * symbols removed (see `letterCore`). Taken from the top of public leaked-
 * password rankings (e.g. the NCSC's "100k most common" list), plus words an
 * attacker would try first against an online store's admin.
 *
 * A password is refused when its WHOLE letter core is one of these, so
 * "Password2024!!" and "admin-admin-12" are refused but a passphrase that
 * merely contains one of these words ("dragon-fly-sunset-42") is fine.
 */
const COMMON_PASSWORD_CORES = new Set([
  // Generic top passwords
  'password',
  'passwords',
  'pass',
  'passwd',
  'passw',
  'qwerty',
  'qwertz',
  'azerty',
  'asdf',
  'asdfgh',
  'asdfghjkl',
  'zxcvbn',
  'zxcvbnm',
  'qazwsx',
  'letmein',
  'welcome',
  'iloveyou',
  'abc',
  'abcd',
  'monkey',
  'dragon',
  'master',
  'sunshine',
  'princess',
  'football',
  'baseball',
  'soccer',
  'basketball',
  'superman',
  'batman',
  'shadow',
  'michael',
  'jennifer',
  'jordan',
  'hello',
  'freedom',
  'whatever',
  'trustno',
  'charlie',
  'starwars',
  'pokemon',
  'computer',
  'internet',
  'cheese',
  'chocolate',
  'flower',
  'summer',
  'winter',
  'spring',
  'autumn',
  'secret',
  'changeme',
  'default',
  'test',
  'tester',
  'testing',
  'guest',
  'login',
  'user',
  'root',
  'love',
  'lovely',
  'god',
  'jesus',
  'money',
  'killer',
  'ninja',
  'mustang',
  'access',
  // Words aimed at this kind of site
  'admin',
  'administrator',
  'adminadmin',
  'payload',
  'payloadcms',
  'shop',
  'shopping',
  'store',
  'mystore',
  'onlinestore',
  'myshop',
  'boutique',
  'sauce',
  'sauces',
  'jewelry',
  'jewellery',
  'clothing',
  'clothes',
  'fashion',
  'california',
  'losangeles',
  'sanfrancisco',
])

/**
 * Look-alike characters people swap in for letters ("p@ssw0rd"). Mapped back
 * to the letter before the common-password check, so the swap doesn't help.
 */
const LOOKALIKES: Record<string, string> = {
  '0': 'o',
  '1': 'i',
  '!': 'i',
  '|': 'i',
  '3': 'e',
  '4': 'a',
  '@': 'a',
  '5': 's',
  $: 's',
  '7': 't',
  '+': 't',
  '8': 'b',
  '9': 'g',
}

/**
 * Rows and runs people slide along. A password that is a stretch of any of
 * these (forwards or backwards, wrapping around) is refused.
 */
const RUNS = [
  '0123456789',
  'abcdefghijklmnopqrstuvwxyz',
  'qwertyuiop',
  'asdfghjkl',
  'zxcvbnm',
  'qwertyuiopasdfghjklzxcvbnm',
  '1qaz2wsx3edc4rfv5tgb6yhn7ujm8ik9ol0p',
]

/** Who the password belongs to, for the "don't use your own email or name" rule. */
export type PasswordOwner = {
  email?: string | null
  name?: string | null
}

/**
 * The password in lower case, plus the same with digits and symbols trimmed
 * off the end, the start, and both ends. Digits and symbols at the edges are
 * usually padding ("Summer2024!", "!!password!!"), but can also be a swapped
 * letter ("@dmin2024"). Rather than guess which, the checks below look at
 * every trimming and refuse the password if ANY of them is a weak pattern.
 */
function edgeTrimmings(password: string): string[] {
  const lower = password.toLowerCase()
  return [
    ...new Set([
      lower,
      lower.replace(/[^a-z]+$/, ''), // end only
      lower.replace(/^[^a-z]+/, ''), // start only
      lower.replace(/^[^a-z]+|[^a-z]+$/g, ''), // both ends
    ]),
  ]
}

/**
 * The "letter cores" of a password: each trimming from `edgeTrimmings` with
 * look-alike swaps undone and the remaining digits and symbols dropped. Used
 * to spot common passwords in disguise:
 *
 *   "P@ssw0rd2024!"  trim end   → "p@ssw0rd"    → "password"
 *   "@dmin12345678"  trim end   → "@dmin"       → "admin"
 *   "1password1"     trim both  → "password"
 *   "admin-admin-12" trim both  → "admin-admin" → "adminadmin"
 */
function letterCores(password: string): string[] {
  const cores = edgeTrimmings(password).map((text) =>
    [...text]
      .map((ch) => LOOKALIKES[ch] ?? ch)
      .join('')
      .replace(/[^a-z]/g, ''),
  )
  return [...new Set(cores)]
}

/** True when `core` is a common word, or a common word typed two or more times ("adminadmin"). */
function isCommonCore(core: string): boolean {
  if (COMMON_PASSWORD_CORES.has(core)) return true
  for (const word of COMMON_PASSWORD_CORES) {
    if (core.length > word.length && core.length % word.length === 0) {
      if (core === word.repeat(core.length / word.length)) return true
    }
  }
  return false
}

/**
 * Is `password` (or most of it) a stretch of one of the keyboard/alphabet
 * runs, like "qwertyuiop12", "123456789012" or "Abcdefgh2024"?
 *
 * Each run is repeated three times (so a stretch that wraps from the end
 * back to the start, like "7890123456789", still matches) and checked in
 * both directions. The padding trims from `edgeTrimmings` are checked too,
 * but only when the run is at least 6 characters and at least half of the
 * password, so a password that merely starts with "abc" isn't refused.
 */
function isKeyboardOrAlphabetRun(password: string): boolean {
  const minRunLength = Math.max(6, Math.ceil(password.length / 2))
  return edgeTrimmings(password)
    .filter((text) => text.length >= minRunLength)
    .some((text) =>
      RUNS.some((run) => {
        const forwards = run.repeat(3)
        const backwards = [...forwards].reverse().join('')
        return forwards.includes(text) || backwards.includes(text)
      }),
    )
}

/**
 * Pieces of the owner's identity that must not appear in their password:
 * the full email, the part before the @, and each word of their name, as
 * long as the piece is 4+ characters (shorter ones, like "Al", would refuse
 * too many unrelated passwords).
 */
function identityPieces({ email, name }: PasswordOwner): string[] {
  const pieces = new Set<string>()
  const normalizedEmail = email?.trim().toLowerCase()
  if (normalizedEmail) {
    pieces.add(normalizedEmail)
    const local = normalizedEmail.split('@')[0]
    if (local) {
      pieces.add(local)
      // "maria.lopez" or "maria_lopez" → also "maria" and "lopez".
      for (const part of local.split(/[^a-z0-9]+/)) pieces.add(part)
    }
  }
  for (const part of name?.toLowerCase().split(/\s+/) ?? []) pieces.add(part)
  return [...pieces].filter((piece) => piece.length >= 4)
}

/**
 * Check a password against the rules above.
 *
 * @returns `null` when the password is acceptable, otherwise one sentence
 *   saying what is wrong and how to fix it, ready to show in the admin.
 *
 * @example
 *   checkPassword('river-lamp-cactus-42', { email: 'me@shop.com' }) // null
 *   checkPassword('Password2024!', {})                              // "…too common…"
 */
export function checkPassword(password: unknown, owner: PasswordOwner = {}): string | null {
  if (typeof password !== 'string' || password.length === 0) {
    return 'Please enter a password.'
  }

  // Count characters the way people see them: an emoji is one, not two.
  const length = [...password].length
  if (length < PASSWORD_MIN_LENGTH) {
    return `Use at least ${PASSWORD_MIN_LENGTH} characters (this one has ${length}). A passphrase of four random words is easy to remember and much harder to guess.`
  }
  if (length > PASSWORD_MAX_LENGTH) {
    return `Use at most ${PASSWORD_MAX_LENGTH} characters.`
  }

  if (new Set(password.toLowerCase()).size < PASSWORD_MIN_DISTINCT_CHARACTERS) {
    return 'This password repeats the same few characters. Use a mix of at least 5 different characters.'
  }

  if (isKeyboardOrAlphabetRun(password)) {
    return 'This password is a run of keys or letters (like "qwerty" or "123456"), which is one of the first things attackers try.'
  }

  // No letters at all ("839201746583", "2024-12-18-!!"): usually a date,
  // phone number or PIN, which are guessed early.
  if (!/\p{L}/u.test(password)) {
    return 'Include some letters: passwords made only of numbers and symbols are often dates or phone numbers, which are guessed early.'
  }

  if (letterCores(password).some(isCommonCore)) {
    return 'This password is too common: it is built from a word on lists of leaked passwords. Try a passphrase of four random words instead.'
  }

  const lower = password.toLowerCase()
  if (identityPieces(owner).some((piece) => lower.includes(piece))) {
    return 'This password contains your email address or name, which makes it easier to guess. Choose one that has nothing to do with you.'
  }

  return null
}
