import { RichText as PayloadRichText } from '@payloadcms/richtext-lexical/react'
import type { SerializedEditorState } from '@payloadcms/richtext-lexical/lexical'

import { cn } from '@/lib/cn'

/**
 * Renders rich text written in the admin's editor (Lexical) as HTML.
 * Payload's converter outputs semantic elements (<p>, <ul>, <a>, ...);
 * the `.rich-text` class in styles.css spaces them out.
 */
export function RichText({ data, className }: { data: unknown; className?: string }) {
  if (!data) return null
  return (
    <PayloadRichText data={data as SerializedEditorState} className={cn('rich-text', className)} />
  )
}
