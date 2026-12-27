import { motion } from 'framer-motion'
import { ExternalLink, OctagonAlert } from 'lucide-react'
import { lazy, Suspense } from 'react'
import { Link, useParams } from 'react-router-dom'
import type { BotView } from '../../../shared/types.ts'
import { BotControls, BotHead, displayUsername, StatusBadge } from '../components/bot.tsx'
import { EventLog } from '../components/EventLog.tsx'
import { Button } from '../components/ui/button.tsx'
import { EVENT_CATEGORIES } from '../../../shared/types.ts'
import { useNow, useWatchBot } from '../lib/hooks.ts'
import { useStore } from '../lib/store.ts'
import { attempt } from '../lib/api.ts'
import { cn, duration } from '../lib/utils.ts'
import { Overview } from './bot/Overview.tsx'

const Inventory = lazy(() => import('./bot/Inventory.tsx'))
const Movement = lazy(() => import('./bot/Movement.tsx'))
const ServerSelector = lazy(() => import('./bot/ServerSelector.tsx'))
const Plugins = lazy(() => import('./bot/Plugins.tsx'))
const Statistics = lazy(() => import('./bot/Statistics.tsx'))
const Configuration = lazy(() => import('./bot/Configuration.tsx'))
const TABS = ['overview', 'console', 'chat', 'inventory', 'movement', 'server-selector', 'plugins', 'statistics', 'configuration', 'logs'] as const
const FILL = new Set<string>(['console', 'chat', 'logs'])

function MicrosoftPrompt ({ bot }: { bot: BotView }) {
  const now = useNow()
  const m = bot.live.microsoft
  if (!m) return null
  const safe = /^https:\/\/([\w-]+\.)*(microsoft|live)\.com(\/|$)/.test(m.verificationUri)
  return (
    <div className='flex flex-wrap items-center gap-x-6 gap-y-3 rounded-lg border border-wait/40 bg-wait/10 p-4'>
      <div className='min-w-60 flex-1'><p className='font-medium'>Iniciá sesión en Microsoft</p><p className='text-soft'>Abrí la página oficial e ingresá este código. El bot continúa solo. {m.expiresAt > now ? `Vence en ${duration(m.expiresAt - now)}.` : 'El código venció: reiniciá el bot para pedir otro.'}</p></div>
      <button type='button' className='rounded-md border border-line-strong bg-canvas px-4 py-2 font-mono text-xl tracking-widest select-all' title='Copiar código' onClick={() => attempt(() => navigator.clipboard.writeText(m.userCode), 'Código copiado')}>{m.userCode}</button>
      {safe && <Button asChild variant='primary'><a href={m.verificationUri} target='_blank' rel='noreferrer noopener'>Abrir Microsoft<ExternalLink /></a></Button>}
    </div>
  )
}

export default function BotPage () {
  const { id = '', tab = 'overview' } = useParams()
  const bot = useStore(s => s.bots[id])
  useWatchBot(id)
  if (!bot) return <div className='p-10 text-center text-soft'>Este bot no existe o fue eliminado. <Link className='text-ink underline' to='/'>Volver al Dashboard</Link></div>
  const l = bot.live
  return (
    <div className='flex min-h-full flex-col md:h-full'>
      <header className='sticky top-0 z-20 border-b bg-panel'>
        <div className='flex flex-wrap items-center gap-x-4 gap-y-3 px-4 pt-4 pb-3 md:px-6'>
          <BotHead bot={bot} size={48} />
          <div className='min-w-0 flex-1'>
            <div className='flex flex-wrap items-baseline gap-x-3'><h1 className='truncate text-lg font-semibold tracking-tight'>{bot.name}</h1><StatusBadge bot={bot} /></div>
            <p className='truncate text-soft'>{displayUsername(bot)} en {bot.target.serverName ? `${bot.target.serverName} (${bot.target.host}:${bot.target.port})` : `${bot.target.host}:${bot.target.port}`}</p>
          </div>
          <BotControls bot={bot} />
        </div>
        <nav aria-label='Secciones del bot' className='flex overflow-x-auto px-2 md:px-4'>
          {TABS.map(t => <Link key={t} to={`/bots/${id}/${t}`} replace aria-current={t === tab ? 'page' : undefined} className={cn('relative px-3 py-2.5 whitespace-nowrap capitalize transition-colors hover:text-ink', t === tab ? 'text-ink' : 'text-faint')}>{t.replace('-', ' ')}{t === tab && <motion.span layoutId='bot-tab' transition={{ duration: 0.18 }} className='absolute inset-x-2 bottom-0 h-0.5 rounded-full bg-ink' />}</Link>)}
        </nav>
      </header>
      <div className={cn('flex min-h-0 flex-1 flex-col gap-4 p-4 md:p-6', !FILL.has(tab) && 'md:overflow-y-auto')}>
        <MicrosoftPrompt bot={bot} />
        {l.error && l.status !== 'online' && <div role='alert' className='flex items-start gap-3 rounded-lg border border-danger/40 bg-danger/10 p-4'><OctagonAlert className='mt-0.5 size-4 shrink-0 text-danger' /><div><p>{l.error.message}</p>{l.error.hint && <p className='mt-0.5 text-soft'>{l.error.hint}</p>}</div></div>}
        <Suspense>
          {tab === 'overview' && <Overview bot={bot} />}
          {tab === 'console' && <EventLog key={id} bot={bot} input categories={[...EVENT_CATEGORIES]} className='h-[70dvh] md:h-auto md:flex-1' />}
          {tab === 'chat' && <EventLog key={id} bot={bot} input categories={['chat', 'server', 'command']} className='h-[70dvh] md:h-auto md:flex-1' />}
          {tab === 'inventory' && <Inventory key={id} bot={bot} />}
          {tab === 'movement' && <Movement key={id} bot={bot} />}
          {tab === 'server-selector' && <ServerSelector key={id} bot={bot} />}
          {tab === 'plugins' && <Plugins key={id} bot={bot} />}
          {tab === 'statistics' && <Statistics bot={bot} />}
          {tab === 'configuration' && <Configuration key={id} bot={bot} />}
          {tab === 'logs' && <EventLog key={id} bot={bot} persistentClear showDate categories={['connection', 'error', 'death', 'respawn', 'plugin', 'action', 'command']} className='h-[70dvh] md:h-auto md:flex-1' />}
        </Suspense>
      </div>
    </div>
  )
}
