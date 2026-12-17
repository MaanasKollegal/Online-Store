/**
 * A visible warning on an info page whose "Contains placeholder text" box is
 * ticked in the admin (Pages → the page → sidebar).
 *
 * Why show it to shoppers at all: the starter Delivery, Returns, Privacy and
 * Terms pages are sample wording with [PLACEHOLDERS]. If the store went live
 * before they were rewritten, this notice makes it obvious they are not final,
 * instead of quietly presenting made-up policies as real ones. Unticking the
 * box removes the notice and the yellow highlights.
 */
export function PlaceholderNotice() {
  return (
    <div
      role="note"
      className="mb-8 rounded-[10px] border border-warning/30 bg-warning/5 p-4 text-sm text-ink"
    >
      <p className="font-semibold text-warning">Draft text</p>
      <p className="mt-1">
        This page still contains sample wording that the store hasn’t finalised yet.{' '}
        <mark className="placeholder-mark">[Highlighted]</mark> parts will be replaced with the
        store’s own details.
      </p>
    </div>
  )
}
