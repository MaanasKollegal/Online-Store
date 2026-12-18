/**
 * Placeholder product photos, drawn as SVG and converted to PNG with sharp
 * (already installed: Payload uses it to resize uploads).
 *
 * Simple shapes only, no text: text in SVG depends on fonts installed on the
 * computer, and shapes look the same on Windows, macOS and Linux.
 * Replace these with real photos in the admin.
 */
import sharp from 'sharp'

export type Motif =
  'dress' | 'top' | 'pants' | 'scarf' | 'bottle' | 'jar' | 'hoops' | 'studs' | 'anklet' | 'drops'

/** One SVG drawing per kind of product, centred in a 400×500 box (scaled up below). */
const motifs: Record<Motif, (ink: string) => string> = {
  dress: (ink) =>
    `<path d="M170 110h60l10 40-20 30 70 200H110l70-200-20-30z" fill="${ink}"/><path d="M180 110l20 30 20-30" stroke="#fff" stroke-opacity=".5" stroke-width="4" fill="none"/>`,
  top: (ink) =>
    `<path d="M150 120l50 15 50-15 60 40-25 45-30-15v170H145V190l-30 15-25-45z" fill="${ink}"/>`,
  pants: (ink) => `<path d="M140 110h120l20 280h-60l-20-200-20 200h-60z" fill="${ink}"/>`,
  scarf: (ink) =>
    // A loop around the neck with two tails hanging down, fringed at the ends.
    `<ellipse cx="200" cy="170" rx="80" ry="42" stroke="${ink}" stroke-width="30" fill="none"/>` +
    `<path d="M180 200l-40 180h46l28-170z" fill="${ink}"/><path d="M214 206l34 164h-46l-14-160z" fill="${ink}" fill-opacity=".85"/>` +
    `<path d="M146 380v18M160 380v18M174 380v18M208 370v18M222 370v18M236 370v18" stroke="${ink}" stroke-width="4"/>`,
  bottle: (ink) =>
    `<rect x="182" y="90" width="36" height="50" rx="6" fill="${ink}"/><path d="M175 140h50l25 60v190a20 20 0 0 1-20 20h-60a20 20 0 0 1-20-20V200z" fill="${ink}"/><rect x="165" y="250" width="70" height="80" rx="8" fill="#fff" fill-opacity=".85"/>`,
  jar: (ink) =>
    `<rect x="140" y="150" width="120" height="30" rx="8" fill="${ink}"/><rect x="130" y="180" width="140" height="190" rx="24" fill="${ink}"/><rect x="150" y="235" width="100" height="70" rx="8" fill="#fff" fill-opacity=".85"/>`,
  hoops: (ink) =>
    `<circle cx="150" cy="260" r="60" stroke="${ink}" stroke-width="12" fill="none"/><circle cx="250" cy="260" r="60" stroke="${ink}" stroke-width="12" fill="none"/>`,
  studs: (ink) =>
    `<circle cx="160" cy="250" r="34" fill="${ink}"/><circle cx="240" cy="250" r="34" fill="${ink}"/><circle cx="150" cy="240" r="10" fill="#fff" fill-opacity=".7"/><circle cx="230" cy="240" r="10" fill="#fff" fill-opacity=".7"/>`,
  anklet: (ink) =>
    `<ellipse cx="200" cy="250" rx="130" ry="70" stroke="${ink}" stroke-width="5" fill="none" stroke-dasharray="2 14" stroke-linecap="round"/>` +
    [0, 60, 120, 180, 240, 300]
      .map((deg) => {
        const rad = (deg * Math.PI) / 180
        return `<circle cx="${200 + 130 * Math.cos(rad)}" cy="${250 + 70 * Math.sin(rad)}" r="9" fill="${ink}"/>`
      })
      .join(''),
  drops: (ink) =>
    `<path d="M150 150v40M250 150v40" stroke="${ink}" stroke-width="6"/><path d="M110 260a40 40 0 0 1 80 0l-40 60z" fill="${ink}"/><path d="M210 260a40 40 0 0 1 80 0l-40 60z" fill="${ink}"/><circle cx="150" cy="200" r="12" fill="${ink}"/><circle cx="250" cy="200" r="12" fill="${ink}"/>`,
}

/**
 * A 1200×1500 (4:5, matching the product card) PNG: soft background, motif in
 * the middle. `variant` shifts the background so a second photo looks different.
 */
export async function placeholderPhoto(
  motif: Motif,
  background: string,
  ink: string,
  variant = 0,
): Promise<Buffer> {
  const angle = variant % 2 === 0 ? '0 0 1 1' : '1 0 0 1'
  const [x1, y1, x2, y2] = angle.split(' ')
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="400" height="500" viewBox="0 0 400 500">
    <defs><linearGradient id="bg" x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}">
      <stop offset="0" stop-color="${background}"/><stop offset="1" stop-color="#ffffff"/>
    </linearGradient></defs>
    <rect width="400" height="500" fill="url(#bg)"/>
    <g transform="${variant ? 'translate(200 250) scale(1.25) translate(-200 -250)' : ''}">${motifs[motif](ink)}</g>
  </svg>`
  return sharp(Buffer.from(svg), { density: 216 }).resize(1200, 1500).png().toBuffer()
}
