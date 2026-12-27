import type { LucideIcon } from 'lucide-react'
import type { ReactNode } from 'react'
import { cn } from '../../lib/utils.ts'

export const Panel = ({ title, actions, children, className, flush }: { title?: ReactNode; actions?: ReactNode; children: ReactNode; className?: string; flush?: boolean }) => (
  <section className={cn('flex min-w-0 flex-col rounded-lg border bg-panel', className)}>
    {title && <header className='flex min-h-12 flex-wrap items-center justify-between gap-2 border-b px-4 py-2'><h2 className='font-medium'>{title}</h2>{actions}</header>}
    <div className={cn('min-h-0 flex-1', !flush && 'p-4')}>{children}</div>
  </section>
)
export const PageHeader = ({ title, description, actions }: { title: string; description?: string; actions?: ReactNode }) => (
  <header className='flex flex-wrap items-end justify-between gap-3'>
    <div><h1 className='text-xl font-semibold tracking-tight'>{title}</h1>{description && <p className='mt-0.5 text-soft'>{description}</p>}</div>
    {actions && <div className='flex flex-wrap items-center gap-2'>{actions}</div>}
  </header>
)
export const Empty = ({ icon: Icon, title, body, action }: { icon: LucideIcon; title: string; body: string; action?: ReactNode }) => (
  <div className='flex flex-col items-center gap-3 rounded-lg border border-dashed border-line-strong px-6 py-14 text-center'>
    <Icon className='size-7 text-faint' strokeWidth={1.5} />
    <div><p className='font-medium'>{title}</p><p className='mt-1 max-w-md text-soft'>{body}</p></div>{action}
  </div>
)
export const Data = ({ label, children, mono }: { label: string; children: ReactNode; mono?: boolean }) => (
  <div className='flex min-w-0 items-baseline justify-between gap-3 py-1.5'><dt className='shrink-0 text-[13px] text-faint'>{label}</dt><dd className={cn('nums min-w-0 truncate text-right', mono && 'font-mono text-[13px]')}>{children}</dd></div>
)
