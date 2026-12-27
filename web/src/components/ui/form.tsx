import { Check, ChevronDown } from 'lucide-react'
import { Checkbox as RCheckbox, Select as RSelect, Switch as RSwitch } from 'radix-ui'
import { useId, type ComponentProps, type ReactNode } from 'react'
import { cn } from '../../lib/utils.ts'

const control = 'h-9 w-full rounded-md border bg-canvas px-3 text-ink placeholder:text-faint transition-colors hover:border-line-strong disabled:opacity-50 aria-invalid:border-danger'
export const Input = ({ className, ...p }: ComponentProps<'input'>) => <input className={cn(control, className)} spellCheck={false} autoComplete='off' {...p} />

export function Field ({ label, help, error, children, className }: { label: string; help?: ReactNode; error?: string; className?: string; children: (p: { id: string; 'aria-invalid'?: true; 'aria-describedby'?: string }) => ReactNode }) {
  const id = useId()
  return (
    <div className={cn('flex min-w-0 flex-col gap-1.5', className)}>
      <label htmlFor={id} className='text-[13px] text-soft'>{label}</label>
      {children({ id, 'aria-invalid': error ? true : undefined, 'aria-describedby': error || help ? `${id}-d` : undefined })}
      {(error || help) && <p id={`${id}-d`} className={cn('text-xs', error ? 'text-danger' : 'text-faint')}>{error || help}</p>}
    </div>
  )
}

export function Select ({ value, onChange, options, className, placeholder, ...p }: { value: string; onChange: (v: string) => void; options: { value: string; label: ReactNode }[]; className?: string; placeholder?: string; id?: string; disabled?: boolean; 'aria-label'?: string; 'aria-invalid'?: true }) {
  return (
    <RSelect.Root value={value} onValueChange={onChange} disabled={p.disabled}>
      <RSelect.Trigger {...p} className={cn(control, 'flex items-center justify-between gap-2 text-left data-placeholder:text-faint [&>span]:truncate', className)}>
        <RSelect.Value placeholder={placeholder} /><ChevronDown className='size-4 shrink-0 text-faint' />
      </RSelect.Trigger>
      <RSelect.Portal>
        <RSelect.Content position='popper' sideOffset={4} className='z-[70] max-h-72 min-w-(--radix-select-trigger-width) animate-pop overflow-hidden rounded-lg border border-line-strong bg-raised p-1 shadow-2xl shadow-black'>
          <RSelect.Viewport className='max-h-70'>
            {options.map(o => (
              <RSelect.Item key={o.value} value={o.value} className='flex h-8 cursor-pointer items-center justify-between gap-3 rounded-md px-2.5 outline-none data-highlighted:bg-hover'>
                <RSelect.ItemText>{o.label}</RSelect.ItemText><RSelect.ItemIndicator><Check className='size-3.5' /></RSelect.ItemIndicator>
              </RSelect.Item>
            ))}
          </RSelect.Viewport>
        </RSelect.Content>
      </RSelect.Portal>
    </RSelect.Root>
  )
}

export const Switch = ({ className, ...p }: ComponentProps<typeof RSwitch.Root>) => (
  <RSwitch.Root className={cn('relative h-5 w-9 shrink-0 rounded-full bg-line-strong transition-colors disabled:opacity-40 data-[state=checked]:bg-online', className)} {...p}>
    <RSwitch.Thumb className='block size-4 translate-x-0.5 rounded-full bg-white transition-transform data-[state=checked]:translate-x-[18px]' />
  </RSwitch.Root>
)
export const Checkbox = ({ className, ...p }: ComponentProps<typeof RCheckbox.Root>) => (
  <RCheckbox.Root className={cn('grid size-4 shrink-0 place-items-center rounded border border-line-strong bg-canvas transition-colors data-[state=checked]:border-ink data-[state=checked]:bg-ink data-[state=indeterminate]:border-ink data-[state=indeterminate]:bg-ink', className)} {...p}>
    <RCheckbox.Indicator>{p.checked === 'indeterminate' ? <span className='block h-0.5 w-2 bg-black' /> : <Check className='size-3 text-black' strokeWidth={3} />}</RCheckbox.Indicator>
  </RCheckbox.Root>
)

export function Segmented<T extends string> ({ value, onChange, options, label }: { value: T; onChange: (v: T) => void; options: { value: T; label: ReactNode; title?: string }[]; label: string }) {
  return (
    <div role='radiogroup' aria-label={label} className='flex max-w-full overflow-x-auto rounded-md border bg-canvas p-0.5'>
      {options.map(o => <button key={o.value} type='button' role='radio' aria-checked={o.value === value} aria-label={o.title} onClick={() => onChange(o.value)} className={cn('grid h-7 min-w-7 place-items-center rounded px-2.5 text-[13px] transition-colors [&_svg]:size-4', o.value === value ? 'bg-hover text-ink' : 'text-faint hover:text-ink')}>{o.label}</button>)}
    </div>
  )
}
