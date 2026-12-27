import { cva, type VariantProps } from 'class-variance-authority'
import { Slot } from 'radix-ui'
import type { ComponentProps } from 'react'
import { cn } from '../../lib/utils.ts'

const styles = cva('inline-flex shrink-0 items-center justify-center gap-1.5 rounded-md font-medium whitespace-nowrap transition-colors select-none disabled:pointer-events-none disabled:opacity-40 [&_svg]:size-4 [&_svg]:shrink-0', {
  variants: {
    variant: {
      primary: 'bg-ink text-black hover:bg-white',
      secondary: 'border bg-raised hover:border-line-strong hover:bg-hover',
      ghost: 'text-soft hover:bg-hover hover:text-ink',
      danger: 'border border-danger/40 bg-danger/10 text-danger hover:bg-danger/20'
    },
    size: { md: 'h-9 px-3.5', sm: 'h-8 px-2.5 text-[13px]', icon: 'size-8' }
  },
  defaultVariants: { variant: 'secondary', size: 'md' }
})
export function Button ({ className, variant, size, asChild, ...p }: ComponentProps<'button'> & VariantProps<typeof styles> & { asChild?: boolean }) {
  const C = asChild ? Slot.Root : 'button'
  return <C type={asChild ? undefined : 'button'} className={cn(styles({ variant, size }), className)} {...p} />
}
