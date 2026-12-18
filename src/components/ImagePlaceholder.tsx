/** Shown where a product or collection has no photo yet: its first letter on a soft background. */
export function ImagePlaceholder({ label }: { label: string }) {
  return (
    <div
      aria-hidden
      className="grid h-full w-full place-items-center bg-placeholder font-display text-5xl text-muted"
    >
      {label.slice(0, 1)}
    </div>
  )
}
