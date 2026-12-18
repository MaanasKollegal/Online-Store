/**
 * WhatsApp click-to-chat links: https://faq.whatsapp.com/5913398998672934
 *
 * `number` must be the full international number, digits only (validated in
 * Site settings). Returns null when no number is set, so callers can hide the link.
 */
export const whatsappLink = (
  number: string | null | undefined,
  message?: string,
): string | null => {
  if (!number) return null
  const base = `https://wa.me/${number}`
  return message ? `${base}?text=${encodeURIComponent(message)}` : base
}
