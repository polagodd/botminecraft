import { Copy, LogOut, Save, Trash2 } from 'lucide-react'
import { useNavigate } from 'react-router-dom'
import type { BotView } from '../../../../shared/types.ts'
import { deleteBot, duplicateBot, isActive } from '../../components/bot.tsx'
import { BotFields, useBotDraft } from '../../components/BotForm.tsx'
import { Button } from '../../components/ui/button.tsx'
import { Panel } from '../../components/ui/layout.tsx'
import { attempt, post } from '../../lib/api.ts'
import { upsertBot } from '../../lib/store.ts'

export default function Configuration ({ bot }: { bot: BotView }) {
  const form = useBotDraft(bot)
  const nav = useNavigate()
  const active = isActive(bot)
  return (
    <div className='mx-auto w-full max-w-3xl space-y-4'>
      <Panel title='Configuración'>
        <form onSubmit={e => { e.preventDefault(); void form.save() }}>
          <BotFields form={form} />
          <div className='mt-6 flex flex-wrap items-center justify-between gap-3 border-t pt-4'><p className='text-[13px] text-faint'>{active ? 'Los cambios de servidor o versión se usan en la próxima conexión.' : ''}</p><Button type='submit' variant='primary' disabled={form.saving}><Save />Guardar cambios</Button></div>
        </form>
      </Panel>
      {bot.auth === 'microsoft' && <Panel title='Cuenta de Microsoft'>
        <div className='flex flex-wrap items-center justify-between gap-3'>
          <p className='text-soft'>{bot.profileName ? <>Sesión iniciada como <span className='text-ink'>{bot.profileName}</span>. Los tokens se guardan cifrados en esta PC.</> : 'Iniciá el bot para recibir el código de acceso de Microsoft.'}</p>
          {bot.profileName && <Button disabled={active} onClick={async () => { const r = await attempt(() => post<BotView>(`/api/bots/${bot.id}/microsoft/signout`), 'Sesión cerrada'); if (r) upsertBot(r) }}><LogOut />Cerrar sesión</Button>}
        </div>
      </Panel>}
      <Panel title='Administrar'>
        <div className='flex flex-wrap gap-2'>
          <Button onClick={async () => { const r = await duplicateBot(bot); if (r) nav(`/bots/${r.id}/configuration`) }}><Copy />Duplicate</Button>
          <Button variant='danger' onClick={async () => { if (await deleteBot(bot)) nav('/') }}><Trash2 />Delete</Button>
        </div>
      </Panel>
    </div>
  )
}
