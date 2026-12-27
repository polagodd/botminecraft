import { X } from 'lucide-react'
import { AlertDialog as RAlert, ContextMenu as RContext, Dialog as RDialog, DropdownMenu as RMenu, Tooltip as RTooltip } from 'radix-ui'
import type { ReactElement, ReactNode } from 'react'
import { create } from 'zustand'
import { cn } from '../../lib/utils.ts'
import { Button } from './button.tsx'

const veil = 'fixed inset-0 z-50 animate-fade bg-black/70'
const box = 'fixed top-1/2 left-1/2 z-50 flex max-h-[calc(100dvh-2rem)] w-[calc(100vw-2rem)] -translate-1/2 animate-pop flex-col rounded-xl border border-line-strong bg-panel shadow-2xl shadow-black'

export function Dialog ({ open, onOpenChange, title, description, children, footer, wide }: { open: boolean; onOpenChange: (o: boolean) => void; title: string; description?: string; children: ReactNode; footer?: ReactNode; wide?: boolean }) {
  return (
    <RDialog.Root open={open} onOpenChange={onOpenChange}>
      <RDialog.Portal>
        <RDialog.Overlay className={veil} />
        <RDialog.Content className={cn(box, wide ? 'max-w-3xl' : 'max-w-lg')} {...(description ? {} : { 'aria-describedby': undefined })}>
          <header className='flex items-start justify-between gap-4 border-b px-5 py-4'>
            <div><RDialog.Title className='text-base font-semibold'>{title}</RDialog.Title>{description && <RDialog.Description className='mt-0.5 text-[13px] text-soft'>{description}</RDialog.Description>}</div>
            <RDialog.Close asChild><Button variant='ghost' size='icon' aria-label='Cerrar'><X /></Button></RDialog.Close>
          </header>
          <div className='min-h-0 flex-1 overflow-y-auto p-5'>{children}</div>
          {footer && <footer className='flex justify-end gap-2 border-t px-5 py-3.5'>{footer}</footer>}
        </RDialog.Content>
      </RDialog.Portal>
    </RDialog.Root>
  )
}

interface ConfirmState { title: string; body: string; action: string; resolve: (v: boolean) => void }
const useConfirm = create<{ current: ConfirmState | null }>(() => ({ current: null }))
export const confirm = (o: Omit<ConfirmState, 'resolve'>) => new Promise<boolean>(resolve => useConfirm.setState({ current: { ...o, resolve } }))
export function ConfirmHost () {
  const c = useConfirm(s => s.current)
  const close = (v: boolean) => { c?.resolve(v); useConfirm.setState({ current: null }) }
  return (
    <RAlert.Root open={!!c} onOpenChange={o => { if (!o) close(false) }}>
      <RAlert.Portal>
        <RAlert.Overlay className={veil} />
        <RAlert.Content className={cn(box, 'max-w-md p-5')}>
          <RAlert.Title className='text-base font-semibold'>{c?.title}</RAlert.Title>
          <RAlert.Description className='mt-1.5 text-soft'>{c?.body}</RAlert.Description>
          <div className='mt-5 flex justify-end gap-2'>
            <RAlert.Cancel asChild><Button>Cancelar</Button></RAlert.Cancel>
            <RAlert.Action asChild><Button variant='danger' onClick={() => close(true)}>{c?.action}</Button></RAlert.Action>
          </div>
        </RAlert.Content>
      </RAlert.Portal>
    </RAlert.Root>
  )
}

export const TooltipProvider = RTooltip.Provider
export function Tooltip ({ text, children, side = 'top' }: { text: ReactNode; children: ReactElement; side?: 'top' | 'right' | 'bottom' | 'left' }) {
  return (
    <RTooltip.Root>
      <RTooltip.Trigger asChild>{children}</RTooltip.Trigger>
      <RTooltip.Portal><RTooltip.Content side={side} sideOffset={6} className='z-[80] max-w-72 animate-fade rounded-md border border-line-strong bg-raised px-2.5 py-1.5 text-xs shadow-xl shadow-black'>{text}</RTooltip.Content></RTooltip.Portal>
    </RTooltip.Root>
  )
}

export type MenuItem = { label: string; icon?: ReactNode; onSelect: () => void; danger?: boolean; disabled?: boolean } | 'separator'
const panel = 'z-[70] min-w-48 animate-pop rounded-lg border border-line-strong bg-raised p-1 shadow-2xl shadow-black'
const row = (d?: boolean) => cn('flex h-8 cursor-pointer items-center gap-2.5 rounded-md px-2.5 text-[13px] outline-none select-none data-disabled:pointer-events-none data-disabled:opacity-40 data-highlighted:bg-hover [&_svg]:size-4', d ? 'text-danger' : '[&_svg]:text-faint')
export function Menu ({ items, children, align = 'end' }: { items: MenuItem[]; children: ReactElement; align?: 'start' | 'end' }) {
  return (
    <RMenu.Root>
      <RMenu.Trigger asChild>{children}</RMenu.Trigger>
      <RMenu.Portal><RMenu.Content align={align} sideOffset={4} className={panel}>
        {items.map((i, n) => i === 'separator' ? <RMenu.Separator key={n} className='my-1 h-px bg-line-strong' /> : <RMenu.Item key={i.label} disabled={i.disabled} onSelect={i.onSelect} className={row(i.danger)}>{i.icon}{i.label}</RMenu.Item>)}
      </RMenu.Content></RMenu.Portal>
    </RMenu.Root>
  )
}
export function ContextMenu ({ items, children }: { items: MenuItem[]; children: ReactElement }) {
  if (!items.length) return children
  return (
    <RContext.Root>
      <RContext.Trigger asChild>{children}</RContext.Trigger>
      <RContext.Portal><RContext.Content className={panel}>
        {items.map((i, n) => i === 'separator' ? <RContext.Separator key={n} className='my-1 h-px bg-line-strong' /> : <RContext.Item key={i.label} disabled={i.disabled} onSelect={i.onSelect} className={row(i.danger)}>{i.icon}{i.label}</RContext.Item>)}
      </RContext.Content></RContext.Portal>
    </RContext.Root>
  )
}
