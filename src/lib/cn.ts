import { clsx, type ClassValue } from 'clsx'
import { twMerge } from 'tailwind-merge'

/**
 * Join class names conditionally and resolve Tailwind conflicts
 * (the last one wins: cn('p-2', isBig && 'p-4') → 'p-4').
 */
export const cn = (...inputs: ClassValue[]) => twMerge(clsx(inputs))
