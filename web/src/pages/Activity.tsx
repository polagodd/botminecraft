import { Link } from 'react-router-dom'
import { EventLog } from '../components/EventLog.tsx'
import { PageHeader } from '../components/ui/layout.tsx'
import { useStore } from '../lib/store.ts'

export default function Activity () {
  const bots = useStore(s => s.bots)
  return (
    <div className='mx-auto flex h-full max-w-[1600px] flex-col gap-6 p-4 md:p-6'>
      <PageHeader title='Activity' description='Conexiones, muertes, reapariciones, errores y plugins de todos los bots.' />
      <EventLog showDate categories={['connection', 'error', 'death', 'respawn', 'plugin', 'action']} className='min-h-80 flex-1'
        names={id => <Link to={`/bots/${id}/logs`} className='w-32 shrink-0 truncate hover:underline'>{bots[id]?.name ?? 'Eliminado'}</Link>} />
    </div>
  )
}
