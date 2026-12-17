/**
 * Placeholders in starter text: square brackets around capital letters, such
 * as `[YOUR CITY]`, `[14 DAYS]` or `[EMAIL ADDRESS]`. The seeded info pages
 * use them for everything only the store owner can fill in.
 *
 * Only capitals, digits, spaces and a little punctuation count, so normal
 * bracketed text like "[sic]" or "(see [1])" is not treated as a placeholder.
 */
export const PLACEHOLDER_PATTERN = /\[[A-Z0-9][A-Z0-9 ,.'’&/$%+–-]*\]/g

export type TextPart = { text: string; placeholder: boolean }

/**
 * Split text into placeholder and non-placeholder parts, in order.
 *
 * @example
 *   splitPlaceholders('Drop-off in [YOUR CITY] on Saturdays')
 *   // [{ text: 'Drop-off in ', placeholder: false },
 *   //  { text: '[YOUR CITY]', placeholder: true },
 *   //  { text: ' on Saturdays', placeholder: false }]
 */
export const splitPlaceholders = (text: string): TextPart[] => {
  const parts: TextPart[] = []
  let last = 0
  for (const match of text.matchAll(PLACEHOLDER_PATTERN)) {
    const index = match.index ?? 0
    if (index > last) parts.push({ text: text.slice(last, index), placeholder: false })
    parts.push({ text: match[0], placeholder: true })
    last = index + match[0].length
  }
  if (last < text.length || parts.length === 0) {
    parts.push({ text: text.slice(last), placeholder: false })
  }
  return parts
}

/** True if the text contains at least one placeholder. */
export const hasPlaceholders = (text: string): boolean => {
  PLACEHOLDER_PATTERN.lastIndex = 0 // the /g flag makes .test() stateful
  return PLACEHOLDER_PATTERN.test(text)
}
