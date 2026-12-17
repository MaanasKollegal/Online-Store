import type { SerializedEditorState } from '@payloadcms/richtext-lexical/lexical'
import {
  RichText as PayloadRichText,
  type JSXConvertersFunction,
} from '@payloadcms/richtext-lexical/react'
import type { ReactNode } from 'react'

import { cn } from '@/lib/cn'
import { splitPlaceholders } from '@/lib/placeholders'

/**
 * Renders rich text written in the admin's editor (Lexical) as HTML.
 * Payload's converter outputs semantic elements (<p>, <ul>, <a>, ...);
 * the `.rich-text` class in styles.css spaces them out.
 *
 * `highlightPlaceholders`: wrap `[PLACEHOLDER]` text in a yellow <mark>, so
 * starter text that still needs editing stands out. Info pages turn this on
 * while their "Contains placeholder text" box is ticked in the admin.
 */
export function RichText({
  data,
  className,
  highlightPlaceholders = false,
}: {
  data: unknown
  className?: string
  highlightPlaceholders?: boolean
}) {
  if (!data) return null
  return (
    <PayloadRichText
      data={data as SerializedEditorState}
      className={cn('rich-text', className)}
      converters={highlightPlaceholders ? placeholderConverters : undefined}
    />
  )
}

/**
 * Payload converts each Lexical node type with a "converter" function. This
 * replaces only the one for text nodes: it runs the default (which applies
 * bold, italic, ...) on each piece of the text, marking the placeholder pieces.
 */
const placeholderConverters: JSXConvertersFunction = ({ defaultConverters }) => ({
  ...defaultConverters,
  text: (args) => {
    const parts = splitPlaceholders(args.node.text)
    if (parts.length === 1 && !parts[0].placeholder) {
      return renderText(defaultConverters.text, args)
    }
    return parts.map((part, index) => {
      const rendered = renderText(defaultConverters.text, {
        ...args,
        node: { ...args.node, text: part.text },
      })
      return part.placeholder ? (
        <mark key={index} className="placeholder-mark">
          {rendered}
        </mark>
      ) : (
        <span key={index}>{rendered}</span>
      )
    })
  },
})

/** Call a converter that may be a function or (per Payload's types) a plain value. */
function renderText<A>(converter: ((args: A) => ReactNode) | ReactNode, args: A): ReactNode {
  return typeof converter === 'function' ? (converter as (args: A) => ReactNode)(args) : converter
}
